import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createAgentSession, DefaultResourceLoader, SessionManager, SettingsManager,
  ModelRuntime, createEventBus } from '@earendil-works/pi-coding-agent';
import { resolveSubagentLaunchContract } from 'pi-subagents/preflight';
import { root, agentDir } from './pi-setup.mjs';

// Offline integration check: real SDK, extension, roles, and RPC; no model calls.
const settings = SettingsManager.create(root, agentDir);
const workspace = await mkdtemp(join(tmpdir(), 'aegis-pi-entry-check-'));
const events = createEventBus();
const runtime = await ModelRuntime.create({
  credentials: { read: async () => undefined, list: async () => [], modify: async () => undefined, delete: async () => {} },
  modelsPath: join(agentDir, 'models.json'), modelsStorePath: join(workspace, 'models'),
  allowModelNetwork: false, refreshOnCreate: false,
});
assert.equal(runtime.getError(), undefined);
const defaultProvider = settings.getDefaultProvider();
const defaultModel = settings.getDefaultModel();
const model = runtime.getModel(defaultProvider, defaultModel);
assert.ok(model, `Configured model missing: ${defaultProvider}/${defaultModel}`);
assert.ok(runtime.getModel('deepseek', 'deepseek-flash'));
const loader = new DefaultResourceLoader({ cwd: root, agentDir, settingsManager: settings,
  eventBus: events, noContextFiles: true, noThemes: true, noPromptTemplates: true,
  systemPrompt: await readFile(join(root, 'config/pi/lead.md'), 'utf8') });
await loader.reload();
assert.deepEqual(loader.getExtensions().errors, []);
const extensionPath = fileURLToPath(import.meta.resolve('pi-subagents'));
assert.ok(loader.getExtensions().extensions.some(x => x.path === extensionPath), 'Pinned extension not loaded');
const { session } = await createAgentSession({ cwd: root, agentDir, modelRuntime: runtime, model,
  tools: ['read', 'grep', 'find', 'ls'], resourceLoader: loader,
  sessionManager: SessionManager.create(root, join(workspace, 'sessions')), settingsManager: settings });
try {
  await session.bindExtensions({});
  const ping = await new Promise((resolve, reject) => {
    const id = 'aegis-entry-check';
    const timer = setTimeout(() => { off(); reject(new Error('RPC ping timed out')); }, 10000);
    const off = events.on(`subagents:rpc:v1:reply:${id}`, reply => {
      clearTimeout(timer); off(); resolve(reply);
    });
    events.emit('subagents:rpc:v1:request', { version: 1, requestId: id, method: 'ping' });
  });
  assert.equal(ping.success, true);
  const roles = [];
  for (const name of ['aegis-discovery', 'aegis-pentest', 'aegis-incident', 'aegis-verifier']) {
    const contract = await resolveSubagentLaunchContract({ agent: name, cwd: root,
      parentSessionId: session.sessionManager.getSessionId(), availableModels: [model] });
    assert.equal(contract.ok, true, `Role ${name}: ${JSON.stringify(contract)}`);
    roles.push(name);
  }
  const result = { passed: true, checkedAt: new Date().toISOString(), modelCalls: 0,
    defaultModel: `${defaultProvider}/${defaultModel}`, roles,
    extensionLoaded: true, rpc: ping.data.methods, configErrors: [] };
  await writeFile(join(root, '.runtime/pi-entry-check.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally {
  await session.extensionRunner.emit({ type: 'session_shutdown', reason: 'quit' });
  session.dispose();
}
