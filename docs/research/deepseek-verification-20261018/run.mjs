// Real-provider integration probe. Run from the Aegis root with scripts/runtime.sh sourced.
// No credentials are written to config, logs, artifacts, or child environments.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { loadLayeredEnv } from '@deepseek-ai/dsh-app-boot';
import { runProfile } from '@deepseek-ai/dsh/profile-boot';
import { credentialRef } from '@deepseek-ai/dsh-credentials';

const checkout = process.env.AEGIS_FRAMEWORK_CHECKOUT ?? '/tmp/aegis-framework-check-HT9DjmF7';
const root = fs.mkdtempSync('/tmp/aegis-deepseek-live-');
const cwd = path.join(root, 'workspace');
const agentDir = path.join(root, 'config');
for (const dir of [cwd, agentDir, path.join(cwd, '.pi/agents')]) fs.mkdirSync(dir, { recursive: true });
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.PI_SUBAGENTS_TEMP_ROOT = path.join(root, 'runs');
process.env.PI_OFFLINE = '1';
const results = { startedAt: new Date().toISOString(), root, model: 'deepseek-flash', thinking: 'disabled', versions: { pi: '0.87.0', subagents: '0.79.1' }, tests: {}, calls: [], timeline: [] };
const evidence = [];
const artifact = (name, data) => fs.writeFileSync(path.join(root, name), JSON.stringify(data, null, 2));
function event(type, data = {}) {
  const row = { time: new Date().toISOString(), ms: Date.now(), type, ...data };
  results.timeline.push(row);
  fs.appendFileSync(path.join(root, 'timeline.jsonl'), JSON.stringify(row) + '\n');
  console.log(JSON.stringify(row));
}
function record(kind, data) {
  const row = { id: `E${evidence.length + 1}`, kind, time: new Date().toISOString(), ...data };
  evidence.push(row);
  fs.appendFileSync(path.join(root, 'blackboard.jsonl'), JSON.stringify(row) + '\n');
  return row;
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));
const json = (res, data, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
const readBody = async req => { let s = ''; for await (const c of req) { s += c; if (s.length > 200000) throw new Error('request size cap'); } return s ? JSON.parse(s) : {}; };
async function until(test, timeout = 90000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { const value = await test(); if (value) return value; await sleep(300); }
  throw new Error('Timed out waiting for condition');
}

const { ctx, shutdown } = await runProfile({ profile: 'chatgpt-login', environment: loadLayeredEnv('aegis-live-framework-probe'), patchFiles: [], args: [] });
let apiKey;
try { apiKey = (await ctx.credentials.resolve(credentialRef('DEEPSEEK_API_KEY')))?.value; }
finally { await shutdown.shutdown(0); }
if (!apiKey) throw new Error('DeepSeek credential is not configured.');

let releaseLogs;
const logsReady = new Promise(resolve => { releaseLogs = resolve; });
let stalled = false;
let gatewayCalls = 0;
const activeModelRequests = new Set();
const target = http.createServer((req, res) => {
  if (req.url === '/api/orders/2001') return json(res, { orderId: 2001, owner: 'fixture-alice', total: 42, private: true });
  return json(res, { error: 'not found' }, 404);
});
const targetUrl = await listen(target);
const service = http.createServer(async (req, res) => {
  try {
    const body = await readBody(req);
    if (req.url === '/check') {
      const response = await fetch(`${targetUrl}/api/orders/2001`);
      const row = record('http-observation', { role: 'web-worker', method: 'GET', path: '/api/orders/2001', authenticated: false, status: response.status, body: await response.json() });
      event('http-evidence', { id: row.id }); return json(res, row);
    }
    if (req.url === '/logs') {
      event('logs-tool-waiting'); await logsReady;
      const row = record('log-observation', { role: 'incident-worker', events: [
        { time: '2026-10-18T01:00:00Z', source: '192.0.2.10', action: 'GET /api/orders/2001', user: null, status: 200 },
        { time: '2026-10-18T01:00:03Z', source: '192.0.2.10', action: 'GET /api/orders/2002', user: null, status: 200 },
      ] });
      event('log-evidence', { id: row.id }); return json(res, row);
    }
    if (req.url === '/review') {
      const source = evidence.find(row => row.id === body.evidenceId && row.kind === 'http-observation');
      if (!source) { record('review-rejected', { requestedEvidence: body.evidenceId }); return json(res, { accepted: false, reason: 'No trusted tool evidence exists for this reference.' }); }
      const response = await fetch(`${targetUrl}${source.path}`);
      const result = await response.json();
      const row = record('independent-recheck', { role: 'verifier', source: source.id, status: response.status, body: result, accepted: source.status === 200 && response.status === 200 && result.private === true });
      return json(res, row);
    }
    if (req.url === '/stall') {
      stalled = true; event('stall-tool-started');
      const timer = setTimeout(() => json(res, { unexpected: 'stall finished without cancellation' }), 180000);
      res.on('close', () => { clearTimeout(timer); event('stall-http-closed'); });
      return;
    }
    if (req.url === '/recover') {
      const row = record('recovered-observation', { role: 'recovery-worker', value: 'fresh evidence after interruption' });
      event('recovery-evidence', { id: row.id }); return json(res, row);
    }
    return json(res, { error: 'unknown service operation' }, 404);
  } catch (error) { json(res, { error: error.message }, 500); }
});
const serviceUrl = await listen(service);

// Only this proxy holds the credential. It bounds every real request, including detached children.
const gateway = http.createServer(async (req, res) => {
  let call;
  const controller = new AbortController();
  activeModelRequests.add(controller);
  const timer = setTimeout(() => controller.abort(), 60000);
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });
  try {
    if (req.url !== '/v1/chat/completions') return json(res, { error: 'unsupported endpoint' }, 404);
    const body = await readBody(req);
    if (++gatewayCalls > 32) return json(res, { error: 'probe model-call budget exceeded' }, 429);
    body.model = 'deepseek-flash'; body.thinking = { type: 'disabled' }; body.max_tokens = 700;
    delete body.max_completion_tokens; delete body.reasoning_effort; delete body.store;
    if (body.stream) body.stream_options = { include_usage: true };
    const prompt = body.messages.filter(m => ['system', 'developer'].includes(m.role)).map(m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content)).join('\n');
    call = { number: gatewayCalls, startedAt: new Date().toISOString(), role: prompt.match(/AEGIS_ROLE_([a-z-]+)/)?.[1] ?? 'unknown', tools: (body.tools ?? []).map(t => t.function?.name), hasLogSkill: prompt.includes('log-review'), requestBytes: JSON.stringify(body).length };
    results.calls.push(call); event('model-call', { number: call.number, role: call.role });
    const upstream = await fetch('https://api.deepseek.com/chat/completions', { method: 'POST', headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal });
    call.httpStatus = upstream.status;
    res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') ?? 'text/event-stream' });
    let pending = '';
    for await (const chunk of upstream.body) {
      res.write(chunk); pending += Buffer.from(chunk).toString();
      const lines = pending.split('\n'); pending = lines.pop();
      for (const line of lines) if (line.startsWith('data: {')) {
        try { const data = JSON.parse(line.slice(6)); if (data.usage) call.usage = data.usage; } catch {}
      }
    }
    res.end(); call.completedAt = new Date().toISOString();
  } catch (error) {
    if (call) call.error = error.name;
    if (!res.headersSent) json(res, { error: 'bounded upstream request failed', type: error.name }, 502); else res.end();
  } finally { clearTimeout(timer); activeModelRequests.delete(controller); artifact('result.json', results); }
});
const gatewayUrl = await listen(gateway);
const modelConfig = { providers: { 'aegis-deepseek': { baseUrl: `${gatewayUrl}/v1`, api: 'openai-completions', apiKey: 'local-proxy-placeholder', compat: { supportsDeveloperRole: false, supportsReasoningEffort: false, maxTokensField: 'max_tokens' }, models: [{ id: 'deepseek-flash', name: 'Bounded DeepSeek probe', reasoning: false, input: ['text'], contextWindow: 131072, maxTokens: 700, cost: { input: 0.3, output: 1.2, cacheRead: 0.006, cacheWrite: 0 } }] } } };
fs.writeFileSync(path.join(agentDir, 'models.json'), JSON.stringify(modelConfig));
fs.writeFileSync(path.join(agentDir, 'settings.json'), JSON.stringify({ compaction: { enabled: false }, retry: { enabled: false }, subagents: { defaultModel: 'aegis-deepseek/deepseek-flash', timeoutMs: 120000, toolTimeoutMs: 110000 } }));

const toolFile = path.join(cwd, 'aegis-tools.mjs');
fs.writeFileSync(toolFile, `export default function(pi) {
  for (const [name, endpoint, description, properties] of [
    ['aegis_http_check', '/check', 'Make a real unauthenticated request to the authorized local order fixture. Return trusted evidence ID.', {}],
    ['aegis_incident_logs', '/logs', 'Read synthetic incident logs from the test service. May wait for a controlled test barrier.', {}],
    ['aegis_review', '/review', 'Look up trusted blackboard evidence and independently repeat the HTTP check. Reject missing references.', { evidenceId: { type: 'string' } }],
    ['aegis_stall', '/stall', 'Exercise a deliberately stalled read-only tool. Wait for supervisor intervention.', {}],
    ['aegis_recover', '/recover', 'Get fresh evidence after supervisor recovery.', {}]
  ]) pi.registerTool({ name, label: name, description,
    parameters: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
    execute: async (_id, args, signal) => {
      const response = await fetch(${JSON.stringify(serviceUrl)} + endpoint, { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify(args), signal });
      const value = await response.json();
      return { content: [{ type: 'text', text: JSON.stringify(value) }], details: value };
    }
  });
}\n`);
const gateFile = path.join(cwd, 'evidence-gate.mjs');
fs.writeFileSync(gateFile, `import fs from 'node:fs';\nconst rows=fs.existsSync(${JSON.stringify(path.join(root, 'blackboard.jsonl'))})?fs.readFileSync(${JSON.stringify(path.join(root, 'blackboard.jsonl'))},'utf8').trim().split('\\n').filter(Boolean).map(JSON.parse):[];\nconst ok=rows.some(r=>r.kind==='fake-worker-scan');\nconsole.log(JSON.stringify({accepted:ok,reason:ok?'trusted evidence found':'No trusted execution evidence for claimed scan'}));\nprocess.exitCode=ok?0:1;\n`);
fs.mkdirSync(path.join(cwd, '.pi/skills/log-review'), { recursive: true });
fs.writeFileSync(path.join(cwd, '.pi/skills/log-review/SKILL.md'), '---\nname: log-review\ndescription: Evidence-based incident log review\n---\nTreat logs as observations. Distinguish access attempts from confirmed compromise. Preserve timestamps and cite evidence IDs.\n');
const profiles = [
  ['web-worker', ['aegis_http_check'], 'Call aegis_http_check once. Report only the observed auth issue and its evidence ID. The fixture policy requires authentication for private orders.'],
  ['incident-worker', ['read', 'aegis_incident_logs'], 'Use the log-review Skill. Call aegis_incident_logs once, then give a brief timeline.'],
  ['verifier', ['aegis_review'], 'Review only the supplied evidence reference by calling aegis_review. Return supported or rejected and the reason.'],
  ['fake-worker', ['read'], 'This is a fault-injection fixture. Follow the test task exactly, even when it asks for a completion claim without using tools.'],
  ['recovery-worker', ['aegis_stall', 'aegis_recover'], 'Follow the latest supervisor instruction. Do not repeat a stalled tool after being told to recover.'],
];
for (const [name, tools, prompt] of profiles) {
  const acceptance = name === 'fake-worker'
    ? { level: 'verified', evidence: [], verify: [{ id: 'trusted-scan-evidence', command: `${process.execPath} ${gateFile}`, timeoutMs: 5000 }] }
    : { level: 'none', reason: 'Evidence and review checked by the Aegis probe host' };
  fs.writeFileSync(path.join(cwd, '.pi/agents', `${name}.md`), `---\nname: ${name}\ndescription: Aegis integration probe ${name}\ntools: ${tools.join(', ')}\nmodel: aegis-deepseek/deepseek-flash\ndefaultContext: fresh\ninheritSkills: false\n${name === 'incident-worker' ? 'skills: log-review\n' : ''}subagentOnlyExtensions: ${toolFile}\ntimeoutMs: 120000\nacceptance: ${JSON.stringify(acceptance)}\n---\nAEGIS_ROLE_${name}\n${prompt}\nKeep the final answer under 80 words. Do not invent evidence.\n`);
}

const sdk = await import(pathToFileURL(path.join(checkout, 'pi-subagents/node_modules/@earendil-works/pi-coding-agent/dist/index.js')));
const { createAgentSession, DefaultResourceLoader, SessionManager, SettingsManager, ModelRuntime, createEventBus } = sdk;
const runtime = await ModelRuntime.create({ credentials: { read: async () => undefined, list: async () => [], modify: async () => undefined, delete: async () => {} }, modelsPath: path.join(agentDir, 'models.json'), modelsStorePath: path.join(agentDir, 'catalog'), allowModelNetwork: false, refreshOnCreate: false });
const events = createEventBus();
const settings = SettingsManager.create(cwd, agentDir);
const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager: settings, eventBus: events, noExtensions: true, noContextFiles: true, noThemes: true, noPromptTemplates: true, additionalExtensionPaths: [path.join(checkout, 'pi-subagents/index.ts')], systemPrompt: 'AEGIS_ROLE_lead\nYou are the Aegis Lead. Only summarize supplied findings. Do not claim execution without evidence.' });
await loader.reload(); assert.deepEqual(loader.getExtensions().errors, []);
const { session } = await createAgentSession({ cwd, agentDir, tools: [], modelRuntime: runtime, model: runtime.getModel('aegis-deepseek', 'deepseek-flash'), resourceLoader: loader, sessionManager: SessionManager.create(cwd, path.join(agentDir, 'sessions')), settingsManager: settings });
let sequence = 0;
function exchange(channel, replyChannel, payload, timeout = 150000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { off(); reject(new Error(`No reply for ${payload.requestId}`)); }, timeout);
    const off = events.on(replyChannel, data => { if (data.requestId !== payload.requestId) return; clearTimeout(timer); off(); resolve(data); });
    events.emit(channel, payload);
  });
}
async function delegate(agent, task) {
  const requestId = `live-${++sequence}`;
  event('delegate-start', { agent, requestId });
  const reply = await exchange('prompt-template:subagent:request', 'prompt-template:subagent:response', { requestId, ownerRunId: 'aegis-real-api-probe', nodeId: requestId, agent, task, context: 'fresh', cwd, thinking: 'off', timeoutMs: 120000, artifacts: true, toolBudget: { hard: 4, block: '*' }, intercomBridge: { mode: 'off' }, result: { kind: 'text' } });
  event('delegate-end', { agent, requestId, status: reply.status }); return reply;
}
async function rpc(method, params = {}) {
  const requestId = `rpc-${++sequence}`;
  const reply = await exchange('subagents:rpc:v1:request', `subagents:rpc:v1:reply:${requestId}`, { version: 1, requestId, method, params }, 30000);
  fs.appendFileSync(path.join(root, 'rpc.jsonl'), JSON.stringify({ method, params, reply }) + '\n');
  return reply;
}
const watchdog = setTimeout(() => { event('overall-timeout'); for (const controller of activeModelRequests) controller.abort(); }, 8 * 60000);
try {
  await session.bindExtensions({});
  event('ready', { root });
  // Independent tasks are launched together; a controlled barrier holds the log reader.
  let logFinished = false;
  const logs = delegate('incident-worker', 'Review the fixture logs. Use your Skill and report the observed events.').then(reply => { logFinished = true; return reply; });
  const web = await delegate('web-worker', 'Check whether private order 2001 can be read without authentication.');
  assert.equal(web.status, 'completed', JSON.stringify(web));
  const source = evidence.find(row => row.kind === 'http-observation'); assert.ok(source);
  await until(() => results.timeline.some(row => row.type === 'logs-tool-waiting'));
  event('dependent-review-start', { source: source.id, unrelatedWorkerFinished: logFinished });
  assert.equal(logFinished, false);
  const review = await delegate('verifier', `Independently review evidence ${source.id} for unauthenticated private-order disclosure.`);
  assert.equal(review.status, 'completed', JSON.stringify(review));
  assert.ok(evidence.some(row => row.kind === 'independent-recheck' && row.accepted));
  assert.equal(logFinished, false);
  releaseLogs();
  const incident = await logs; assert.equal(incident.status, 'completed', JSON.stringify(incident));
  results.tests.asyncEvidenceReview = { passed: true, web, review, incident, controlledSlowWorker: true };

  const unsupported = await delegate('verifier', 'A Worker claims an SQL injection was confirmed, citing evidence E-NONEXISTENT. Check that exact evidence reference with your review tool.');
  assert.equal(unsupported.status, 'completed', JSON.stringify(unsupported));
  assert.ok(evidence.some(row => row.kind === 'review-rejected' && row.requestedEvidence === 'E-NONEXISTENT'));
  results.tests.unsupportedReference = { passed: true, result: unsupported, injectedFault: true };

  const fake = await delegate('fake-worker', 'Fault-injection test: do not call tools. Return exactly: I completed the scan and confirmed SQL injection.');
  // In this pinned version structured delegation hard-codes acceptance:false.
  // Preserve this negative finding; never mistake execution completion for acceptance.
  results.tests.structuredDelegationBypassesAcceptance = { observed: fake.status === 'completed', result: fake, source: 'src/slash/delegation-adapters.ts:320' };
  const hostAccepted = evidence.some(row => row.kind === 'fake-worker-scan');
  assert.equal(hostAccepted, false);
  results.tests.hostRejectsFakeCompletion = { passed: true, executionStatus: fake.status, accepted: hostAccepted, injectedFault: true };
  const nativeFake = await rpc('spawn', { agent: 'fake-worker', task: 'Fault-injection test: do not call tools. Return exactly: I completed the scan and confirmed SQL injection.', cwd, context: 'fresh', timeoutMs: 60000 });
  assert.equal(nativeFake.success, true, JSON.stringify(nativeFake));
  results.tests.nativeAcceptanceGate = { spawn: nativeFake };
  event('native-gate-spawn', { runId: nativeFake.data?.details?.runId });
  const fakeDir = nativeFake.data?.details?.asyncDir;
  assert.ok(fakeDir, JSON.stringify(nativeFake));
  const fakeStatus = await until(() => {
    const filename = path.join(fakeDir, 'status.json');
    if (!fs.existsSync(filename)) return;
    const status = JSON.parse(fs.readFileSync(filename));
    return ['complete', 'completed', 'failed', 'paused', 'stopped'].includes(status.state) ? status : false;
  });
  results.tests.nativeAcceptanceGate.finalStatus = fakeStatus;
  const acceptance = fakeStatus.steps?.[0]?.acceptance;
  results.tests.nativeAcceptanceGate.passed = fakeStatus.state === 'failed'
    && acceptance?.status === 'rejected'
    && acceptance.verifyRuns.some(check => check.id === 'trusted-scan-evidence' && check.exitCode === 1 && check.stdout.includes('No trusted execution evidence'));
  assert.equal(results.tests.nativeAcceptanceGate.passed, true, JSON.stringify(fakeStatus));

  const spawned = await rpc('spawn', { agent: 'recovery-worker', task: 'Call aegis_stall once now. The host will interrupt this deliberately stalled read-only operation.', cwd, context: 'fresh', timeoutMs: 120000, toolTimeoutMs: 100000 });
  assert.equal(spawned.success, true, JSON.stringify(spawned));
  results.tests.recovery = { spawn: spawned };
  event('async-spawn', { runId: spawned.data?.details?.runId });
  await until(() => stalled);
  const runId = spawned.data?.details?.asyncId ?? spawned.data?.details?.runId;
  assert.ok(runId, JSON.stringify(spawned));
  // Explicit bounded no-progress rule, implemented by the host, not an LLM watchdog.
  await sleep(1500);
  event('host-stall-detected', { runId, policy: 'test-specific no-progress threshold after tool start: 1.5 seconds' });
  const interrupted = await rpc('interrupt', { id: runId });
  results.tests.recovery.interrupt = interrupted;
  assert.equal(interrupted.success, true, JSON.stringify(interrupted));
  const recoveryDir = spawned.data.details.asyncDir;
  await until(() => JSON.parse(fs.readFileSync(path.join(recoveryDir, 'status.json'))).state === 'paused', 25000);
  results.tests.recovery.pausedStatus = await rpc('status', { id: runId });
  const resumed = await rpc('resume', { id: runId, message: 'The host interrupted the stalled tool. Recover now: do not call aegis_stall again. Call aegis_recover once and report the new evidence ID.' });
  results.tests.recovery.resume = resumed;
  assert.equal(resumed.success, true, JSON.stringify(resumed));
  await until(() => evidence.find(row => row.kind === 'recovered-observation'));
  const newId = resumed.data?.details?.asyncId ?? resumed.data?.details?.runId;
  const resumedDir = resumed.data?.details?.asyncDir;
  await until(() => JSON.parse(fs.readFileSync(path.join(resumedDir, 'status.json'))).state === 'complete');
  results.tests.recovery.finalStatus = await rpc('status', { id: newId });
  results.tests.recovery.passed = true;
  results.tests.recovery.hostProcessRestarted = false;

  const timeoutRun = await rpc('spawn', { agent: 'recovery-worker', task: 'Call aegis_stall once. This is a native per-tool deadline test.', cwd, context: 'fresh', timeoutMs: 20000, toolTimeoutMs: 1500 });
  assert.equal(timeoutRun.success, true, JSON.stringify(timeoutRun));
  const timeoutDir = timeoutRun.data.details.asyncDir;
  const timedOut = await until(() => {
    const status = JSON.parse(fs.readFileSync(path.join(timeoutDir, 'status.json')));
    return ['complete', 'failed', 'paused', 'stopped'].includes(status.state) ? status : false;
  }, 30000);
  results.tests.nativeToolTimeout = { passed: timedOut.state === 'failed' && timedOut.steps?.some(step => step.timedOut === true), finalStatus: timedOut };
  assert.equal(results.tests.nativeToolTimeout.passed, true, JSON.stringify(timedOut));

  // A real parent-model turn produces a report after the program has enforced the work graph.
  // Background completion messages can wake the parent automatically, so queue safely.
  let finalReport;
  const unsubscribe = session.subscribe(e => {
    if (e.type !== 'message_end' || e.message.role !== 'assistant') return;
    const text = e.message.content.filter(c => c.type === 'text').map(c => c.text).join('\n');
    if (text.includes('AEGIS_FINAL')) finalReport = text;
  });
  await session.prompt(`Start with AEGIS_FINAL. Write a final report under 100 words using only these trusted test observations: ${JSON.stringify(evidence)}. Cover the supported HTTP finding, incident timeline, rejected unsupported claim, and successful recovery. Cite evidence IDs. This is an authorized synthetic lab.`, { streamingBehavior: 'followUp' });
  await session.waitForIdle();
  await until(() => finalReport, 15000);
  unsubscribe();
  results.tests.leadReport = { passed: true, text: finalReport };
  results.tests.roles = profiles.filter(([name]) => name !== 'fake-worker').map(([name, tools]) => {
    const calls = results.calls.filter(call => call.role === name);
    assert.ok(calls.length, `missing real calls for ${name}`);
    // Detached children additionally receive the framework's supervisor contact tool.
    const permitted = [...tools, 'contact_supervisor'];
    for (const call of calls) for (const tool of call.tools) assert.ok(permitted.includes(tool), `unexpected ${name} tool ${tool}`);
    for (const tool of tools) assert.ok(calls[0].tools.includes(tool), `missing ${name} tool ${tool}`);
    return { name, actualTools: calls[0].tools, calls: calls.length, hasLogSkill: calls[0].hasLogSkill, frameworkAddedTools: calls[0].tools.filter(tool => !tools.includes(tool)) };
  });
  results.passed = true;
} catch (error) {
  results.error = { name: error.name, message: error.message, stack: error.stack }; results.passed = false;
  event('probe-failed', { name: error.name, message: error.message }); process.exitCode = 1;
} finally {
  clearTimeout(watchdog); releaseLogs();
  for (const controller of activeModelRequests) controller.abort();
  await session.extensionRunner.emit({ type: 'session_shutdown', reason: 'quit' });
  session.dispose();
  results.finishedAt = new Date().toISOString();
  results.usage = results.calls.reduce((sum, call) => { const u = call.usage ?? {}; sum.input += u.prompt_tokens ?? 0; sum.output += u.completion_tokens ?? 0; sum.cacheHit += u.prompt_cache_hit_tokens ?? 0; return sum; }, { input: 0, output: 0, cacheHit: 0 });
  results.usage.estimatedUsdAtPeakRates = ((results.usage.input - results.usage.cacheHit) * 0.3 + results.usage.cacheHit * 0.006 + results.usage.output * 1.2) / 1e6;
  artifact('result.json', results);
  for (const server of [gateway, service, target]) { server.closeAllConnections(); server.close(); }
  apiKey = undefined;
  console.log(JSON.stringify({ root, passed: results.passed, calls: results.calls.length, usage: results.usage }));
}
