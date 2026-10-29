import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAgentSession, DefaultResourceLoader, SessionManager, SettingsManager, ModelRuntime, createEventBus } from './pi-subagents/node_modules/@earendil-works/pi-coding-agent/dist/index.js';
import { createAssistantMessageEventStream } from './pi-subagents/node_modules/@earendil-works/pi-ai/dist/index.js';
import { resolveSubagentLaunchContract } from './pi-subagents/src/api/preflight.ts';

const root = path.dirname(fileURLToPath(import.meta.url));
const cwd = path.join(root, 'probe-workspace');
const agentDir = path.join(root, 'probe-config');
fs.mkdirSync(path.join(cwd, '.pi/agents'), { recursive: true });
fs.mkdirSync(agentDir, { recursive: true });
fs.mkdirSync(path.join(cwd, '.pi/skills/log-review'), { recursive: true });
fs.writeFileSync(path.join(cwd, '.pi/skills/log-review/SKILL.md'), '---\nname: log-review\ndescription: Review fixture logs\n---\nUse saved evidence.\n');
const childToolPath = path.join(cwd, 'evidence-extension.mjs');
fs.writeFileSync(childToolPath, `export default function(pi) { pi.registerTool({ name: 'aegis_evidence', label: 'Evidence', description: 'Read fixture evidence.', parameters: { type: 'object', properties: {}, required: [] }, execute: async () => ({ content: [{ type: 'text', text: 'fixture evidence' }], details: {} }) }); }\n`);
for (const [name, tools, skills] of [['incident-worker', 'read, grep, aegis_evidence', `skills: log-review\nsubagentOnlyExtensions: ${childToolPath}\n`], ['verifier', 'read', '']]) {
  fs.writeFileSync(path.join(cwd, '.pi/agents', `${name}.md`), `---\nname: ${name}\ndescription: Aegis ${name}\ntools: ${tools}\nmodel: aegis-fake/probe\ndefaultContext: fresh\ninheritSkills: false\n${skills}timeoutMs: 10000\nacceptance: { level: none, reason: local runtime probe }\n---\nAEGIS_ROLE_${name}\nReturn a short finding based only on provided evidence.\n`);
}
const captures = [];
const runtime = await ModelRuntime.create({
  credentials: { read: async () => undefined, list: async () => [], modify: async () => undefined, delete: async () => {} },
  modelsPath: null, modelsStorePath: path.join(agentDir, 'catalog'), allowModelNetwork: false, refreshOnCreate: false,
});
runtime.registerProvider('aegis-fake', {
  baseUrl: 'http://invalid.local', apiKey: 'local-fixture-only', api: 'aegis-fake-api',
  models: [{ id: 'probe', name: 'Local fixture', reasoning: false, input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 100000, maxTokens: 1000 }],
  streamSimple(model, context) {
    const systemMessages = context.messages.filter(m => m.role === 'system');
    captures.push({ systemPrompt: systemMessages.map(m => m.content).join('\n'), tools: systemMessages.flatMap(m => m.toolsAdded ?? []).map(t => t.name) });
    const stream = createAssistantMessageEventStream();
    const message = { role: 'assistant', content: [{ type: 'text', text: 'LOCAL_PROBE_OK' }], api: model.api, provider: model.provider, model: model.id, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: 'stop', timestamp: Date.now() };
    queueMicrotask(() => { stream.push({ type: 'done', reason: 'stop', message }); stream.end(); });
    return stream;
  },
});
const events = createEventBus();
const settings = SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } });
const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager: settings, eventBus: events, noExtensions: true, noContextFiles: true, noThemes: true, noPromptTemplates: true, additionalExtensionPaths: [path.join(root, 'pi-subagents/index.ts')], systemPrompt: 'You are the Aegis Lead. Coordinate work.' });
await loader.reload();
assert.deepEqual(loader.getExtensions().errors, []);
const { session } = await createAgentSession({ cwd, agentDir, modelRuntime: runtime, model: runtime.getModel('aegis-fake', 'probe'), resourceLoader: loader, sessionManager: SessionManager.create(cwd, path.join(agentDir, 'sessions')), settingsManager: settings });
const results = {};
function exchange(channel, replyChannel, payload) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { off(); reject(new Error(`Timed out: ${channel}`)); }, 20000);
    const off = events.on(replyChannel, data => { if (data.requestId !== payload.requestId) return; clearTimeout(timer); off(); resolve(data); });
    events.emit(channel, payload);
  });
}
try {
  await session.bindExtensions({});
  assert.match(session.systemPrompt, /Aegis Lead/);
  results.sdkEntry = 'created and bound without a parent model call';
  const ping = await exchange('subagents:rpc:v1:request', 'subagents:rpc:v1:reply:probe-ping', { version: 1, requestId: 'probe-ping', method: 'ping' });
  assert.equal(ping.success, true);
  results.rpc = { success: ping.success, methods: ping.data.methods };
  results.roles = [];
  for (const name of ['incident-worker', 'verifier']) {
    const contract = await resolveSubagentLaunchContract({ agent: name, cwd, parentSessionId: session.sessionManager.getSessionId(), availableModels: [runtime.getModel('aegis-fake', 'probe')] });
    assert.equal(contract.ok, true, JSON.stringify(contract));
    const reply = await exchange('prompt-template:subagent:request', 'prompt-template:subagent:response', { requestId: `probe-${name}`, ownerRunId: 'aegis-probe', nodeId: name, agent: name, task: 'Return LOCAL_PROBE_OK.', context: 'fresh', cwd, model: 'aegis-fake/probe', timeoutMs: 10000, artifacts: true, intercomBridge: { mode: 'off' }, result: { kind: 'text' } });
    assert.equal(reply.status, 'completed', JSON.stringify(reply));
    assert.match(reply.result.text, /LOCAL_PROBE_OK/);
    fs.writeFileSync(path.join(root, 'sdk-probe-captures.json'), JSON.stringify(captures, null, 2));
    const capture = captures.find(c => c.systemPrompt?.includes(`AEGIS_ROLE_${name}`));
    assert.ok(capture, `missing prompt for ${name}`);
    assert.ok(capture.tools.includes('read'));
    assert.ok(!capture.tools.includes('bash'));
    assert.equal(capture.tools.includes('grep'), name === 'incident-worker');
    assert.equal(capture.tools.includes('aegis_evidence'), name === 'incident-worker');
    results.roles.push({ name, status: reply.status, tools: capture.tools, ownPrompt: true, skillPresent: capture.systemPrompt.includes('log-review') });
  }
  assert.equal(captures.length, 2, 'parent must not choose to delegate');
  results.realModelCalls = 0;
  results.fakeModelCalls = captures.length;
  fs.writeFileSync(path.join(root, 'sdk-probe-result.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
} finally {
  await session.extensionRunner.emit({ type: 'session_shutdown', reason: 'quit' });
  session.dispose();
}
