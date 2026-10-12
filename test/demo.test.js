import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspectDemoService, inspectHttpService, DEMO_URL } from '../extensions/demo-tool.js';
import { normalizeTarget } from '../sdk/target.js';
import extension, { TOOL } from '../extensions/aegis-demo.js';

test('operator target is validated and redirects never leave the selected URL', async () => {
  for (const value of ['file:///etc/passwd', 'http://user:secret@example.com/', 'http://example.com/#fragment']) {
    assert.throws(() => normalizeTarget(value));
  }
  const url = normalizeTarget('http://192.168.98.129');
  const result = await inspectHttpService(url, undefined, { fetchImpl: async (requested, options) => {
    assert.equal(requested, 'http://192.168.98.129/');
    assert.equal(options.redirect, 'manual');
    return new Response('', { status: 302, headers: { location: 'http://other.example/', 'set-cookie': 'clue=value' } });
  } });
  assert.equal(result.ok, false);
  assert.equal(result.headers['set-cookie'], 'clue=value');
});

test('fixed URL, no redirect following and bounded output', async () => {
  const result = await inspectDemoService(undefined, { maxBytes: 8, fetchImpl: async (url, options) => {
    assert.equal(url, DEMO_URL);
    assert.equal(options.redirect, 'manual');
    return new Response('0123456789', { headers: { 'content-type': 'text/html' } });
  } });
  assert.equal(result.body, '01234567');
  assert.equal(result.truncated, true);
  assert.equal(result.ok, true);
});

test('connection errors and HTTP errors are explicit failures', async () => {
  const connection = await inspectDemoService(undefined, { fetchImpl: async () => { throw new Error('connection refused'); } });
  assert.equal(connection.ok, false);
  assert.match(connection.error, /refused/);
  const redirect = await inspectDemoService(undefined, { fetchImpl: async () => new Response('', { status: 302 }) });
  assert.equal(redirect.ok, false);
  assert.equal(redirect.status, 302);
});

test('timeout aborts the request', async () => {
  const keepAlive = setTimeout(() => {}, 1000);
  try {
    const result = await inspectDemoService(undefined, { timeoutMs: 10, fetchImpl: async (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }) });
    assert.equal(result.ok, false);
    assert.match(result.error, /timed out/);
  } finally { clearTimeout(keepAlive); }
});

function harness(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'aegis-test-'));
  const handlers = new Map();
  let tool;
  const ctx = { cwd, model: { id: 'test-model' }, abort() { ctx.aborted = true; } };
  extension({ registerTool(value) { tool = value; }, on(name, handler) { handlers.set(name, handler); }, setActiveTools() {} });
  const emit = (name, data = {}) => handlers.get(name)?.(data, ctx);
  emit('before_agent_start', { prompt: 'Inspect demo' });
  t.after(() => { emit('session_shutdown'); rmSync(cwd, { recursive: true, force: true }); });
  return { emit, tool, ctx, events: () => readFileSync(join(cwd, 'runs', readdirSync(join(cwd, 'runs'))[0]), 'utf8').trim().split('\n').map(JSON.parse) };
}

test('model-only answer cannot mark a run complete', (t) => {
  const h = harness(t);
  h.emit('message_end', { message: { role: 'assistant', content: [{ type: 'text', text: 'Success!' }] } });
  h.emit('agent_settled');
  assert.equal(h.events().at(-1).status, 'failed');
});

test('a successful tool and summary are recorded; duplicate execution blocked', async (t) => {
  const h = harness(t);
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('<title>Aegis Demo Service</title>');
  t.after(() => { globalThis.fetch = original; });
  await h.tool.execute('1', {}, undefined, undefined, h.ctx);
  const blocked = h.emit('tool_call', { toolName: TOOL, input: {} });
  assert.equal(blocked.block, true);
  assert.equal(h.events().filter((e) => e.type === 'tool_request').length, 1);
  assert.equal(h.events().at(-1).status, 'failed');
});

test('valid complete lifecycle and cancellation have different terminal states', async (t) => {
  const h = harness(t);
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('<title>Aegis Demo Service</title>');
  t.after(() => { globalThis.fetch = original; });
  await h.tool.execute('1', {}, undefined, undefined, h.ctx);
  h.emit('message_end', { message: { role: 'assistant', content: [{ type: 'text', text: 'HTTP 200; Aegis Demo Service' }] } });
  h.emit('agent_settled');
  assert.equal(h.events().at(-1).status, 'completed');
  const cancelled = harness(t);
  cancelled.emit('agent_before_settle', { outcome: 'aborted' });
  cancelled.emit('agent_settled');
  assert.equal(cancelled.events().at(-1).status, 'cancelled');
});
