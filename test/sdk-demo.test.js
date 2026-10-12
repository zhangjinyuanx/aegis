import test from 'node:test';
import assert from 'node:assert/strict';
import { runDemoTask } from '../sdk/demo-task.js';

function fixture(action, inspect = async () => ({ ok: true, status: 200, body: '<title>Aegis Demo Service</title>' })) {
  const events = [];
  let listener;
  let disposed = false;
  let disabled = false;
  const session = {
    subscribe(fn) { listener = fn; return () => { listener = undefined; }; },
    prompt: async () => action({ tool, emit: (event) => listener?.(event) }),
    getLastAssistantText: () => 'HTTP 200，标题 Aegis Demo Service',
    setActiveToolsByName(names) { disabled = names.length === 0; },
    abort: async () => {},
    dispose() { disposed = true; },
  };
  let tool;
  return {
    events, session,
    options: { createSession: async (t) => { tool = t; return session; }, inspect,
      record: (type, fields) => events.push({ type, ...fields }) },
    disposed: () => disposed, disabled: () => disabled,
  };
}

test('SDK task requires real tool evidence before completion and disposes session', async () => {
  const f = fixture(async ({ tool }) => tool.execute('1', {}));
  const result = await runDemoTask(f.options);
  assert.equal(result.status, 'completed');
  assert.deepEqual(f.events.map((e) => e.type), ['start', 'session', 'tool_request', 'tool_result', 'summary', 'end']);
  assert.ok(f.disabled());
  assert.ok(f.disposed());
});

test('a fluent model reply without executing the tool is not success', async () => {
  const f = fixture(async () => {});
  assert.equal((await runDemoTask(f.options)).status, 'failed');
});

test('HTTP failure remains failure even if Pi consumes the tool error', async () => {
  const f = fixture(async ({ tool }) => { try { await tool.execute('1', {}); } catch {} },
    async () => ({ ok: false, error: 'Connection refused' }));
  const result = await runDemoTask(f.options);
  assert.equal(result.status, 'failed');
  assert.equal(result.reason, 'Connection refused');
});

test('parallel duplicate calls issue at most one HTTP request', async () => {
  let requests = 0;
  const f = fixture(async ({ tool }) => Promise.allSettled([tool.execute('1', {}), tool.execute('2', {})]),
    async () => { requests++; await new Promise((resolve) => setTimeout(resolve, 5)); return { ok: true }; });
  assert.equal((await runDemoTask(f.options)).status, 'failed');
  assert.equal(requests, 1);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(f.events.at(-1).type, 'end');
});

test('timeout bounds a stalled model prompt and releases the session', async () => {
  const f = fixture(() => new Promise(() => {}));
  const result = await runDemoTask({ ...f.options, timeoutMs: 15 });
  assert.equal(result.status, 'failed');
  assert.match(result.reason, /time limit/);
  assert.ok(f.disposed());
});

test('user cancellation is distinct from failure', async () => {
  const controller = new AbortController();
  const f = fixture(async () => { controller.abort(); });
  assert.equal((await runDemoTask({ ...f.options, signal: controller.signal })).status, 'cancelled');
  assert.ok(f.disposed());
});

test('model error and excessive turns cannot report completion', async () => {
  for (const action of [
    async ({ tool, emit }) => { await tool.execute('1', {}); emit({ type: 'message_end', message: { role: 'assistant', stopReason: 'error' } }); },
    async ({ emit }) => { for (let i = 0; i < 3; i++) emit({ type: 'turn_start' }); },
  ]) {
    const f = fixture(action);
    assert.equal((await runDemoTask(f.options)).status, 'failed');
  }
});
