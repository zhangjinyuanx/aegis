import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Context } from '@deepseek-ai/cordis';
import { apply as applyGates } from '../plugins/aegis-orchestrator/index.mjs';
import { AegisStateStore } from '../src/state/store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AEGIS_ROOT = path.resolve(__dirname, '..');

test('Auto Evidence Capture: intercepts bash output and records E# evidence', async () => {
  const ctx = new Context();

  // Mock dependencies required by gates plugin
  ctx.tools = {
    schemas: () => [],
    register: () => {},
    guard: () => {},
    restrict: () => {},
  };
  ctx.agents = {
    get: () => null,
  };
  ctx.skills = {
    register: () => {},
  };

  // Apply gates plugin
  applyGates(ctx);

  const runtime = globalThis.__AEGIS_RUNTIME__;
  assert.ok(runtime);

  const testStore = new AegisStateStore({ rootDir: AEGIS_ROOT });
  runtime.store = testStore;

  // Initialize a mock task T1 via store.upsertTask
  testStore.setScope({ targetUrl: 'http://127.0.0.1:8080' });
  testStore.upsertTask({
    id: 'T1',
    title: 'Web 探测与漏洞排查',
    role: 'worker',
    dependsOn: [],
  });

  // Set up mock agent and task mapping
  const mockAgentId = 'agent-worker-1';
  runtime.agentRoles.set(mockAgentId, 'worker');
  runtime.agentTasks.set(mockAgentId, 'T1');

  // Trigger tools/post-execute waterfall for bash
  const exec = {
    name: 'bash',
    arguments: { command: 'curl -i http://127.0.0.1:8080/api/records/1' },
    agent: { id: mockAgentId },
  };
  const result = {
    isError: false,
    value: {
      stdout: { text: 'HTTP/1.1 200 OK\nContent-Type: application/json\n\n{"id":1,"secret":"topsecret"}' }
    },
    content: [{ type: 'text', text: 'HTTP/1.1 200 OK\nContent-Type: application/json\n\n{"id":1,"secret":"topsecret"}' }]
  };

  const decision = await ctx.waterfall(
    'tools/post-execute',
    exec,
    result,
    () => Promise.resolve({ kind: 'accept' })
  );

  // 1. Verify decision has content with notice
  assert.equal(decision.kind, 'accept');
  assert.ok(Array.isArray(decision.content));
  const fullText = decision.content.map(c => c.text).join('\n');
  assert.match(fullText, /\[Aegis 实证库: 已自动收录为证据 E\d+\]/);

  // 2. Extract evidence ID
  const match = fullText.match(/\[Aegis 实证库: 已自动收录为证据 (E\d+)\]/);
  assert.ok(match, 'Notice must contain valid E#');
  const evId = match[1];

  // 3. Verify evidence record in store
  const ev = testStore.getEvidence(evId);
  assert.ok(ev, 'Evidence must exist in store');
  assert.equal(ev.taskId, 'T1');
  assert.equal(ev.role, 'worker');
  assert.equal(ev.tool, 'bash');
  assert.ok(fs.existsSync(ev.filePath), 'Evidence file must be written to disk');
  const diskContent = fs.readFileSync(ev.filePath, 'utf8');
  assert.match(diskContent, /Command: curl -i http:\/\/127.0.0.1:8080\/api\/records\/1/);
  assert.match(diskContent, /"secret":"topsecret"/);

  // 4. Verify task T1 outputEvidenceIds is automatically updated
  const task = testStore.getTask('T1');
  assert.ok(task.outputEvidenceIds.includes(evId));

  // Clean up test run directory
  try {
    fs.rmSync(testStore.runDir, { recursive: true, force: true });
  } catch {}
});

test('Auto Evidence Capture: skips empty outputs or errors', async () => {
  const ctx = new Context();
  ctx.tools = { schemas: () => [], register: () => {}, guard: () => {}, restrict: () => {} };
  ctx.agents = { get: () => null };
  ctx.skills = { register: () => {} };

  applyGates(ctx);
  const runtime = globalThis.__AEGIS_RUNTIME__;
  const testStore = new AegisStateStore({ rootDir: AEGIS_ROOT });
  runtime.store = testStore;

  const initialEvCount = testStore.state.blackboard.evidence.length;

  // 1. Test error result
  const errorExec = { name: 'bash', arguments: { command: 'ls /nonexistent' } };
  const errorResult = { isError: true, content: [{ type: 'text', text: 'No such file' }] };
  const errorDecision = await ctx.waterfall(
    'tools/post-execute',
    errorExec,
    errorResult,
    () => Promise.resolve({ kind: 'accept' })
  );
  assert.equal(testStore.state.blackboard.evidence.length, initialEvCount);

  // 2. Test empty output
  const emptyExec = { name: 'bash', arguments: { command: 'true' } };
  const emptyResult = { isError: false, value: { stdout: { text: '' } }, content: [] };
  const emptyDecision = await ctx.waterfall(
    'tools/post-execute',
    emptyExec,
    emptyResult,
    () => Promise.resolve({ kind: 'accept' })
  );
  assert.equal(testStore.state.blackboard.evidence.length, initialEvCount);

  try {
    fs.rmSync(testStore.runDir, { recursive: true, force: true });
  } catch {}
});
