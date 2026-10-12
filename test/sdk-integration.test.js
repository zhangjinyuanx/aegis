import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAgentSession, DefaultResourceLoader, ModelRuntime, SessionManager, SettingsManager } from '@earendil-works/pi-coding-agent';
import { runDemoTask, SYSTEM_PROMPT, TOOL } from '../sdk/demo-task.js';

test('installed Pi SDK runs the real tool loop with a simulated model transport', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'aegis-sdk-test-'));
  try {
    const runtime = await ModelRuntime.create({ authPath: join(directory, 'auth.json'), modelsPath: null, refreshOnCreate: false });
    const model = runtime.getModel('openai-codex', 'gpt-6-sol');
    assert.ok(model);
    let requests = 0;
    runtime.getAuth = async () => ({ auth: { apiKey: 'simulated-test-key' } });
    runtime.hasConfiguredAuth = () => true;
    // Simulate only the model transport. Session, schema validation, events and
    // tool execution use the installed SDK, with no login or API request.
    runtime.streamSimple = async (_model, context) => {
      requests++;
      if (requests === 2) assert.ok(context.messages.some((message) => message.role === 'toolResult'));
      const message = {
        role: 'assistant', api: model.api, provider: model.provider, model: model.id,
        timestamp: Date.now(), stopReason: requests === 1 ? 'toolUse' : 'stop',
        content: requests === 1 ? [{ type: 'toolCall', id: 'demo-1', name: TOOL, arguments: {} }]
          : [{ type: 'text', text: 'HTTP 200，标题 Aegis Demo Service' }],
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
      };
      return {
        async *[Symbol.asyncIterator]() { yield { type: 'start', partial: message }; yield { type: 'done', reason: message.stopReason, message }; },
        result: async () => message,
      };
    };
    const settingsManager = SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } });
    const loader = new DefaultResourceLoader({ cwd: directory, agentDir: directory, settingsManager,
      systemPrompt: SYSTEM_PROMPT, noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true });
    await loader.reload();
    const events = [];
    const result = await runDemoTask({
      createSession: async (tool) => {
        const { session } = await createAgentSession({ cwd: directory, agentDir: directory, model, modelRuntime: runtime,
          settingsManager, resourceLoader: loader, sessionManager: SessionManager.inMemory(directory),
          tools: [TOOL], customTools: [tool], thinkingLevel: 'off' });
        assert.deepEqual(session.getActiveToolNames(), [TOOL]);
        return session;
      },
      inspect: async () => ({ ok: true, status: 200, body: '<title>Aegis Demo Service</title>' }),
      record: (type, fields) => events.push({ type, ...fields }),
    });
    assert.equal(result.status, 'completed', result.reason);
    assert.equal(requests, 2);
    assert.equal(result.calls, 1);
    assert.equal(events.at(-1).status, 'completed');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
