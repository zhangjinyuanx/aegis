import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Context } from '@deepseek-ai/cordis';
import { apply as applyGates } from '../plugins/aegis-orchestrator/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AEGIS_ROOT = path.resolve(__dirname, '..');

test('Auto Evidence Capture: intercepts bash output and records E# evidence', async () => {
  delete globalThis.__AEGIS_RUNTIME__;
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
  assert.equal(runtime.store, null, '插件挂载但未收到首轮用户消息前不得创建 Run');

  const testSessionId = 'auto-ev-session-' + Date.now();
  const testStore = runtime.ensureRunForSession(testSessionId, { forceNew: true });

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
    agent: { id: mockAgentId, session: { id: testSessionId } },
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

  // 3. Verify evidence record in store & relPath in notice
  const ev = testStore.getEvidence(evId);
  assert.ok(ev, 'Evidence must exist in store');
  assert.ok(!fullText.includes(ev.relPath), 'Tool notice must only cite E# ID, not leak file path into context');
  assert.equal(ev.taskId, 'T1');
  assert.equal(ev.role, 'worker');
  assert.equal(ev.tool, 'bash');
  assert.ok(fs.existsSync(ev.filePath), 'Evidence file must be written to disk');
  const diskContent = fs.readFileSync(ev.filePath, 'utf8');
  assert.match(diskContent, /Command: curl -i http:\/\/127.0.0.1:8080\/api\/records\/1/);
  assert.match(diskContent, /"secret":"topsecret"/);

  // 4. Verify task T1 outputEvidenceIds and SQLite exchanges index are updated
  const task = testStore.getTask('T1');
  assert.ok(task.outputEvidenceIds.includes(evId));
  const exchanges = testStore.graphDB.getExchanges('T1');
  assert.equal(exchanges.length, 1, 'exchanges 表必须真实收录带 E# 主键的实证索引与正文');
  assert.equal(exchanges[0].id, evId);
  assert.equal(exchanges[0].file_path, ev.relPath);
  assert.match(exchanges[0].content, /"secret":"topsecret"/);
  assert.equal(testStore.readEvidenceContent(evId)?.raw, exchanges[0].content, 'readEvidenceContent 必须优先直读 graph.db 正文');
  const bb = fs.readFileSync(path.join(testStore.runDir, 'blackboard.md'), 'utf8');
  assert.ok(!bb.includes('## 5. 实证原件索引'), 'blackboard.md 不再内联全量路径索引表');
  assert.ok(!bb.includes(ev.relPath), 'blackboard.md 不应膨胀拼接实证路径');

  // Clean up test run directory
  try {
    fs.rmSync(testStore.runDir, { recursive: true, force: true });
  } catch {}
});

test('Auto Evidence Capture: skips empty outputs or errors', async () => {
  delete globalThis.__AEGIS_RUNTIME__;
  const ctx = new Context();
  ctx.tools = { schemas: () => [], register: () => {}, guard: () => {}, restrict: () => {} };
  ctx.agents = { get: () => null };
  ctx.skills = { register: () => {} };

  applyGates(ctx);
  const runtime = globalThis.__AEGIS_RUNTIME__;
  const skipSessionId = 'auto-ev-skip-' + Date.now();
  const testStore = runtime.ensureRunForSession(skipSessionId, { forceNew: true });

  const initialEvCount = testStore.state.blackboard.evidence.length;

  // 1. Test error result
  const errorExec = { name: 'bash', arguments: { command: 'ls /nonexistent' }, agent: { session: { id: skipSessionId } } };
  const errorResult = { isError: true, content: [{ type: 'text', text: 'No such file' }] };
  const errorDecision = await ctx.waterfall(
    'tools/post-execute',
    errorExec,
    errorResult,
    () => Promise.resolve({ kind: 'accept' })
  );
  assert.equal(testStore.state.blackboard.evidence.length, initialEvCount);

  // 2. Test empty output
  const emptyExec = { name: 'bash', arguments: { command: 'true' }, agent: { session: { id: skipSessionId } } };
  const emptyResult = { isError: false, value: { stdout: { text: '' } }, content: [] };
  const emptyDecision = await ctx.waterfall(
    'tools/post-execute',
    emptyExec,
    emptyResult,
    () => Promise.resolve({ kind: 'accept' })
  );
  assert.equal(testStore.state.blackboard.evidence.length, initialEvCount);

  // 3. Test shell loop template $p does not pollute url_path, and Lead idle does not auto-finalize prematurely
  testStore.upsertTask({ id: 'T1', title: '模板与收口测试', role: 'worker', dependsOn: [] });
  const loopExec = {
    name: 'bash',
    arguments: { command: 'for p in admin health; do curl -s "http://127.0.0.1:8080/%2e%2e/$p"; done' },
    agent: { session: { id: skipSessionId } },
  };
  const loopResult = { isError: false, content: [{ type: 'text', text: '=== /%2e%2e/health -> 200' }] };
  await ctx.waterfall('tools/post-execute', loopExec, loopResult, () => Promise.resolve({ kind: 'accept' }));
  const exRow = testStore.graphDB.getExchanges('T1').pop();
  assert.equal(exRow.url_path, null, 'shell 变量模板 URL 不得将字面 "/$p" 写入 graph.db url_path');

  // 4. Test worker elapsed/budget hint appended when agentBudgets has an active entry
  globalThis.__AEGIS_RUNTIME__.agentBudgets.set('worker-budget-1', {
    startedAtMs: Date.now() - 120000,
    budgetMs: 15 * 60000,
  });
  const timedExec = {
    name: 'bash',
    arguments: { command: 'echo timer-check' },
    agent: { id: 'worker-budget-1', session: { id: skipSessionId } },
  };
  const timedDecision = await ctx.waterfall(
    'tools/post-execute',
    timedExec,
    { isError: false, content: [{ type: 'text', text: 'timer-check' }] },
    () => Promise.resolve({ kind: 'accept' })
  );
  globalThis.__AEGIS_RUNTIME__.agentBudgets.delete('worker-budget-1');
  const timedNotice = timedDecision.content[timedDecision.content.length - 1]?.text || '';
  assert.match(timedNotice, /已用时 \d+\.\d+\/15min/, '工兵存证回显末尾必须附带 已用时 X.X/XXmin');

  testStore.updateTask('T1', { status: 'VERIFIED' }, { recordActivity: false });
  ctx.emit('agent/status', { agent: { session: { id: skipSessionId, header: {} } }, status: 'idle' });
  assert.notEqual(testStore.state.status, 'COMPLETED', 'Lead idle 不应抢跑自动停表，应由 aegis_finish_run 显式收尾');

  try {
    fs.rmSync(testStore.runDir, { recursive: true, force: true });
  } catch {}
});
