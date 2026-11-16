import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { spawnLabTarget } from './fixtures/spawn-lab.mjs';
import { createToolHandlers } from '../plugins/aegis-orchestrator/tools/handlers.mjs';
import { createRuntimeActions } from '../plugins/aegis-orchestrator/workflow.mjs';
import { verifyAcceptance } from '../src/core/gates.mjs';
import { AegisStateStore } from '../src/state/store.mjs';

function mockCtx() {
  return { agents: { create: async () => ({ agent: { id: 'lead', whenIdle: async () => {} } }) }, get: () => null };
}

test('End-to-end: agents must find the lab holes over real HTTP, and fakes are rejected', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-lab-e2e-'));
  const lab = await spawnLabTarget(t);
  t.after(async () => {
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  });

  const store = new AegisStateStore({ rootDir: tmpRoot });
  const leadAgent = { id: 'lead', session: { id: 'session-lab-e2e-1' } };
  store.setSessionId(leadAgent.session.id);
  const runtime = {
    rootDir: tmpRoot,
    store,
    getRunStore: () => store,
    acceptedTaskIds: new Set(),
    assistantReplies: new Map(),
    toolHandlers: {},
  };
  runtime.recordAccessAudit = () => {};
  const actions = createRuntimeActions(mockCtx(), runtime, { AEGIS_ROOT: tmpRoot });
  runtime.actions = actions;
  const h = createToolHandlers(runtime, { AEGIS_ROOT: tmpRoot });
  Object.assign(runtime.toolHandlers, h);
  const mockExec = { agent: leadAgent };

  const plan = await h.aegis_plan_tasks({
    targetUrl: lab.targetUrl,
    goalSummary: '对本地授权靶场做接口越权与路径穿越取证',
    autoDispatch: false,
    tasksJson: [
      { id: 'T1', title: '服务指纹与接口枚举', role: 'discovery-worker', dependsOn: [] },
      { id: 'T2', title: 'IDOR 越权读取他人记录', role: 'aegis-pentest', dependsOn: ['T1'] },
      { id: 'T3', title: '路径穿越与越权导出', role: 'aegis-pentest', dependsOn: ['T2'] },
    ],
  }, mockExec);
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.ready, ['T1']);

  // 测试辅助：模拟工兵在 bash 中运行真实网络命令并由系统落盘为实证原件
  const execAndRecord = (taskId, command, summary) => {
    const stdout = execFileSync('bash', ['-c', command], { encoding: 'utf8' });
    const ev = runtime.store.recordToolEvidence({
      role: 'worker',
      taskId,
      tool: 'bash',
      kind: 'tool-output',
      summary,
      rawContent: `Command: ${command}\n\n${stdout}`,
      ext: 'log',
    });
    return { ok: true, evidenceId: ev.id, output: stdout };
  };

  // ── T1：真实探测服务 ──
  const probe = execAndRecord('T1', 'curl -s -i ' + lab.targetUrl + '/health', '探测 /health 服务指纹');
  assert.equal(probe.ok, true, JSON.stringify(probe));
  assert.match(probe.output, /aegis-lab-target/, '靶场头部必须真实回显');
  const healthEv = runtime.store.getEvidence(probe.evidenceId);
  assert.ok(healthEv && fs.existsSync(healthEv.filePath), '证据必须真的落盘');

  // 未闭环前提前写入 Finding 必须被门禁拒绝
  const prematureFinding = runtime.store.addFinding({ id: 'F1', taskId: 'T1', title: '发现后门', severity: 'critical', evidenceIds: [probe.evidenceId] });
  assert.equal(prematureFinding.ok, false, '任务未闭环时不得提前写入 F#');
  // 引用 obj 等无效 taskId 必须拒绝
  const fakeAccept = verifyAcceptance(runtime.store, 'T-NONEXISTENT', { workerText: '无此任务' });
  assert.equal(fakeAccept.ok, false);

  // 走真实中性停机路径：aegis_stop_task 会自己落一份 verifier 独立复核证据
  const done1 = await h.aegis_stop_task({
    taskId: 'T1',
    status: 'COMPLETED',
    summary: '/health 回显 aegis-lab-target 1.0.0，确认靶场存活',
    evidenceId: probe.evidenceId,
  }, mockExec);
  assert.equal(done1.ok, true, done1.reason);
  assert.equal(runtime.store.getTask('T2').status, 'READY', 'T1 闭环后 T2 必须由图解锁');

  // ── T2：真实打 IDOR ──
  const idor = execAndRecord('T2', 'curl -s -i ' + lab.targetUrl + '/api/records/7', '读取 record 7 验证越权');
  assert.equal(idor.ok, true, JSON.stringify(idor));
  assert.match(idor.output, /x-auth-checked: false/i, '必须观察到真实响应头');
  assert.match(idor.output, /user7@lab\.local/, '必须真实读到他人记录');

  runtime.store.addFinding({
    id: 'F2', taskId: 'T2', title: 'IDOR: 未鉴权读取任意私有记录', severity: 'high',
    evidenceIds: [idor.evidenceId],
  });
  const done2 = await h.aegis_stop_task({
    taskId: 'T2',
    status: 'COMPLETED',
    summary: '未带任何凭证读取 record 7，响应头 x-auth-checked: false，返回 user7@lab.local 私有记录',
    evidenceId: idor.evidenceId,
  }, mockExec);
  assert.equal(done2.ok, true, done2.reason);
  assert.equal(runtime.store.getTask('T3').status, 'READY');

  // ── T3：真实打路径穿越 ──
  const trav = execAndRecord('T3', 'curl -s ' + lab.targetUrl + '/static?file=../../' + 'x/aegis-lab-secret', '路径穿越读取敏感文件');
  assert.equal(trav.ok, true, JSON.stringify(trav));
  assert.match(trav.output, /LAB-ONLY-FAKE-CREDENTIAL/, '必须真实回显穿越读到的内容');

  runtime.store.addFinding({ id: 'F3', taskId: 'T3', title: '路径穿越读取敏感文件', severity: 'high', evidenceIds: [trav.evidenceId] });
  const done3 = await h.aegis_stop_task({
    taskId: 'T3',
    status: 'COMPLETED',
    summary: '通过 /static?file=../../ 穿越读取到 aegis-lab-secret 内容',
    evidenceId: trav.evidenceId,
  }, mockExec);
  assert.equal(done3.ok, true, done3.reason);

  // 靶场是独立进程，取证结果只能来自真实网络往返

  const evidenceCount = runtime.store.state.blackboard.evidence.length;
  assert.ok(evidenceCount >= 3, '每个取证动作都应落盘独立证据');
});

test('End-to-end: a hallucinated finding with no disk evidence is rejected', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-lab-fake-'));
  t.after(() => { try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {} });

  const store = new AegisStateStore({ rootDir: tmpRoot });
  const leadAgent = { id: 'lead', session: { id: 'session-lab-e2e-2' } };
  store.setSessionId(leadAgent.session.id);
  const runtime = { rootDir: tmpRoot, store, getRunStore: () => store, acceptedTaskIds: new Set(), assistantReplies: new Map(), toolHandlers: {} };
  runtime.recordAccessAudit = () => {};
  runtime.actions = createRuntimeActions(mockCtx(), runtime, { AEGIS_ROOT: tmpRoot });
  const h = createToolHandlers(runtime, { AEGIS_ROOT: tmpRoot });
  Object.assign(runtime.toolHandlers, h);

  await h.aegis_plan_tasks({
    targetUrl: 'http://127.0.0.1:1',
    autoDispatch: false,
    tasksJson: [{ id: 'T1', title: '凭空宣称拿下', role: 'aegis-pentest', dependsOn: [] }],
  }, { agent: leadAgent });
  runtime.store.updateTask('T1', { status: 'RUNNING' });
  runtime.store.addFinding({ id: 'F1', taskId: 'T1', title: '不存在的漏洞', severity: 'critical', evidenceIds: [] });
  const res = verifyAcceptance(runtime.store, 'T1');
  assert.equal(res.ok, false, '没有任何磁盘证据时必须驳回');
  assert.equal(runtime.store.getTask('T1').status, 'UNVERIFIED', '无证据结论不得被放行');
});
