// Isolated real-provider Harness test; keeps the real credential only in this process.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { loadLayeredEnv } from '@deepseek-ai/dsh-app-boot';
import { runProfile } from '@deepseek-ai/dsh/profile-boot';
import { credentialRef } from '@deepseek-ai/dsh-credentials';

const root = fs.mkdtempSync('/tmp/aegis-harness-live-');
const sourceDir = path.dirname(fileURLToPath(import.meta.url));
const results = { root, startedAt: new Date().toISOString(), harness: '0.2.0-rc.2', model: 'deepseek-flash', protocol: 'native DeepSeek Messages', thinking: 'disabled', calls: [], phases: [] };
const save = () => fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify(results, null, 2));
function event(type, data = {}) {
  const row = { time: new Date().toISOString(), ms: Date.now(), type, ...data };
  fs.appendFileSync(path.join(root, 'timeline.jsonl'), JSON.stringify(row) + '\n');
  console.log(JSON.stringify(row));
}
const evidence = [];
function record(kind, data) {
  const row = { id: `E${evidence.length + 1}`, kind, time: new Date().toISOString(), ...data };
  evidence.push(row); fs.appendFileSync(path.join(root, 'blackboard.jsonl'), JSON.stringify(row) + '\n'); return row;
}
const json = (res, data, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));
async function bodyOf(req) {
  let value = ''; for await (const chunk of req) { value += chunk; if (value.length > 200000) throw new Error('request size cap'); }
  return value ? JSON.parse(value) : {};
}
const authRuntime = await runProfile({ profile: 'chatgpt-login', environment: loadLayeredEnv('aegis-harness-credential-read'), patchFiles: [], args: [] });
let apiKey;
try { apiKey = (await authRuntime.ctx.credentials.resolve(credentialRef('DEEPSEEK_API_KEY')))?.value; }
finally { await authRuntime.shutdown.shutdown(0); }
if (!apiKey) throw new Error('DeepSeek credential is not configured.');

const target = http.createServer((req, res) => {
  if (req.url === '/api/orders/2001') return json(res, { orderId: 2001, owner: 'fixture-alice', total: 42, private: true });
  json(res, { error: 'not found' }, 404);
});
const targetUrl = await listen(target);
let releaseLogs;
const logsReady = new Promise(resolve => { releaseLogs = resolve; });
let stallStarts = 0;
let stallCloses = 0;
let activePhase = 'initial';
const service = http.createServer(async (req, res) => {
  try {
    const body = await bodyOf(req);
    if (req.url === '/state') return json(res, { evidence, stallStarts, stallCloses });
    if (req.url === '/release-logs') { releaseLogs(); return json(res, { released: true }); }
    if (req.url === '/check') {
      const response = await fetch(`${targetUrl}/api/orders/2001`);
      const row = record('http-observation', { role: 'web-worker', status: response.status, authenticated: false, path: '/api/orders/2001', body: await response.json() });
      event('http-evidence', { id: row.id }); return json(res, row);
    }
    if (req.url === '/logs') {
      event('logs-tool-waiting'); await logsReady;
      const row = record('log-observation', { role: 'incident-worker', events: [
        { time: '2026-10-18T01:00:00Z', source: '192.0.2.10', action: 'GET /api/orders/2001', user: null, status: 200 },
        { time: '2026-10-18T01:00:03Z', source: '192.0.2.10', action: 'GET /api/orders/2002', user: null, status: 200 },
      ] }); return json(res, row);
    }
    if (req.url === '/review') {
      const source = evidence.find(row => row.id === body.evidenceId && row.kind === 'http-observation');
      if (!source) { record('review-rejected', { requestedEvidence: body.evidenceId }); return json(res, { accepted: false, reason: 'No trusted tool evidence exists for this reference.' }); }
      const response = await fetch(`${targetUrl}${source.path}`);
      const result = await response.json();
      return json(res, record('independent-recheck', { role: 'verifier', source: source.id, status: response.status, body: result, accepted: source.status === 200 && response.status === 200 && result.private === true }));
    }
    if (req.url === '/stall') {
      stallStarts++; event('stall-tool-started', { number: stallStarts });
      const timer = setTimeout(() => json(res, { unexpected: 'stall ended without cancellation' }), 180000);
      res.on('close', () => { clearTimeout(timer); stallCloses++; event('stall-http-closed', { number: stallCloses }); }); return;
    }
    if (req.url === '/recover') {
      const recoveryStage = activePhase === 'restart' ? 'harness-process-restart' : 'turn-interruption';
      const row = record('recovered-observation', { role: 'recovery-worker', recoveryStage, value: `fresh evidence after ${recoveryStage}` });
      event('recovery-evidence', { id: row.id }); return json(res, row);
    }
    json(res, { error: 'unknown endpoint' }, 404);
  } catch (error) { if (!res.headersSent) json(res, { error: error.message }, 500); }
});
const serviceUrl = await listen(service);
let calls = 0;
const controllers = new Set();
const gateway = http.createServer(async (req, res) => {
  let call;
  const controller = new AbortController(); controllers.add(controller);
  const timer = setTimeout(() => controller.abort(), 60000);
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });
  try {
    if (req.url !== '/v1/messages') return json(res, { error: 'unsupported endpoint' }, 404);
    const body = await bodyOf(req);
    if (++calls > 36) return json(res, { error: 'probe call budget exceeded' }, 429);
    body.model = 'deepseek-flash'; body.thinking = { type: 'disabled' }; body.max_tokens = 700;
    delete body.output_config;
    const prompt = typeof body.system === 'string' ? body.system : (body.system ?? []).map(c => c.text ?? '').join('\n');
    call = { number: calls, role: prompt.match(/AEGIS_ROLE_([a-z-]+)/)?.[1] ?? 'unknown', tools: (body.tools ?? []).map(t => t.name), startedAt: new Date().toISOString(), requestBytes: JSON.stringify(body).length, hasLogSkill: JSON.stringify(body).includes('log-review') };
    results.calls.push(call); event('model-call', { number: calls, role: call.role });
    const headers = { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': req.headers['anthropic-version'] ?? '2023-06-01' };
    if (req.headers['anthropic-beta']) headers['anthropic-beta'] = req.headers['anthropic-beta'];
    const upstream = await fetch('https://api.deepseek.com/anthropic/v1/messages', { method: 'POST', headers, body: JSON.stringify(body), signal: controller.signal });
    call.httpStatus = upstream.status;
    res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') ?? 'text/event-stream' });
    let pending = '';
    for await (const chunk of upstream.body) {
      res.write(chunk); pending += Buffer.from(chunk).toString();
      const lines = pending.split('\n'); pending = lines.pop();
      for (const line of lines) if (line.startsWith('data: {')) {
        try { const data = JSON.parse(line.slice(6)); const usage = data.message?.usage ?? data.usage; if (usage) call.usage = { ...call.usage, ...usage }; } catch {}
      }
    }
    res.end(); call.completedAt = new Date().toISOString();
  } catch (error) {
    if (call) call.error = error.name;
    if (!res.headersSent) json(res, { error: 'bounded upstream request failed', type: error.name }, 502); else res.end();
  } finally { clearTimeout(timer); controllers.delete(controller); save(); }
});
const gatewayUrl = await listen(gateway);
fs.writeFileSync(path.join(root, 'fixture.json'), JSON.stringify({ serviceUrl, gatewayUrl }));
event('ready', { root });

async function runPhase(phase) {
  activePhase = phase;
  const child = spawn(process.execPath, [path.join(sourceDir, 'driver.mjs'), root, phase], { cwd: process.cwd(), env: { ...process.env, DSH_HOME: path.join(root, 'home'), AEGIS_HARNESS_PROBE_KEY: 'local-proxy-placeholder' }, stdio: ['ignore', 'pipe', 'pipe'] });
  const stdout = fs.createWriteStream(path.join(root, `${phase}.stdout.log`));
  const stderr = fs.createWriteStream(path.join(root, `${phase}.stderr.log`));
  child.stdout.on('data', data => { stdout.write(data); process.stdout.write(data); });
  child.stderr.on('data', data => { stderr.write(data); process.stderr.write(data); });
  const timer = setTimeout(() => child.kill('SIGTERM'), 240000);
  const code = await new Promise((resolve, reject) => { child.on('error', reject); child.on('exit', resolve); });
  clearTimeout(timer); stdout.end(); stderr.end();
  const filename = path.join(root, `${phase}.json`);
  results.phases.push({ phase, exitCode: code, ...(fs.existsSync(filename) ? { result: JSON.parse(fs.readFileSync(filename)) } : {}) });
  save(); return code;
}
try {
  if (await runPhase('initial') !== 0) throw new Error('Initial Harness phase failed.');
  if (await runPhase('restart') !== 0) throw new Error('Fresh-process restoration phase failed.');
  results.passed = true;
} catch (error) { results.passed = false; results.error = error.message; process.exitCode = 1; }
finally {
  releaseLogs(); for (const controller of controllers) controller.abort();
  results.finishedAt = new Date().toISOString();
  results.usage = results.calls.reduce((sum, call) => { const u = call.usage ?? {}; sum.uncachedInput += u.input_tokens ?? 0; sum.cacheRead += u.cache_read_input_tokens ?? 0; sum.cacheWrite += u.cache_creation_input_tokens ?? 0; sum.output += u.output_tokens ?? 0; return sum; }, { uncachedInput: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
  results.usage.estimatedUsdAtPeakRates = ((results.usage.uncachedInput + results.usage.cacheWrite) * 0.3 + results.usage.cacheRead * 0.006 + results.usage.output * 1.2) / 1e6;
  save(); for (const server of [gateway, service, target]) { server.closeAllConnections(); server.close(); }
  apiKey = undefined; console.log(JSON.stringify({ root, passed: results.passed, calls: results.calls.length, usage: results.usage }));
}
