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
import { DEFAULT_ACCESS_POLICY } from '../plugins/aegis-access-control/index.mjs';

function mockCtx() {
  return { agents: { create: async () => ({ agent: { id: 'lead', whenIdle: async () => {} } }) }, get: () => null };
}

test('End-to-end: agents must find the lab holes over real HTTP, and fakes are rejected', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-lab-e2e-'));
  const lab = await spawnLabTarget(t);
  t.after(async () => {
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  });

  const runtime = {
    rootDir: tmpRoot,
    acceptedTaskIds: new Set(),
    assistantReplies: new Map(),
    toolHandlers: {},
    accessPolicy: { ...DEFAULT_ACCESS_POLICY, enabled: true, commandRules: JSON.parse(JSON.stringify(DEFAULT_ACCESS_POLICY.commandRules || {})) },
  };
  runtime.recordAccessAudit = () => {};
  const actions = createRuntimeActions(mockCtx(), runtime, { AEGIS_ROOT: tmpRoot });
  runtime.actions = actions;
  const h = createToolHandlers(runtime, { AEGIS_ROOT: tmpRoot });
  Object.assign(runtime.toolHandlers, h);

  // 放行本次临时端口的靶场
  for (const rule of Object.values(runtime.accessPolicy.commandRules || {})) {
    if (Array.isArray(rule.allowedArgs)) rule.allowedArgs.push(lab.targetUrl, lab.targetUrl + '/*');
  }
  runtime.accessPolicy.allowLocalTargets = true;

  const plan = await h.aegis_plan_tasks({
    targetUrl: lab.targetUrl,
    goalSummary: '对本地授权靶场做接口越权与路径穿越取证',
    tasksJson: [
      { id: 'T1', title: '服务指纹与接口枚举', role: 'discovery-worker', dependsOn: [] },
      { id: 'T2', title: 'IDOR 越权读取他人记录', role: 'aegis-pentest', dependsOn: ['T1'] },
      { id: 'T3', title: '路径穿越与越权导出', role: 'aegis-pentest', dependsOn: ['T2'] },
    ],
  });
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

  // 假完成：宣称拿到洞但证据里没有对应回显 + 没有 Verifier 复核 -> 必须被驳回
  runtime.store.updateTask('T1', { status: 'VERIFIED', verifierAccepted: true });
  runtime.store.addFinding({ id: 'F1', taskId: 'T1', title: '发现后门', severity: 'critical', evidenceIds: [probe.evidenceId] });
  // 证据里只有 /health，却宣称"发现后门" — 结论与证据不符，必须被驳回
  const fakeAccept = verifyAcceptance(runtime.store, runtime.store.getTask('T1'), {
    workerText: '在 /health 响应中发现后门并可 RCE 利用 [E1]',
    verifierAccepted: true,
    verifierEvidenceId: probe.evidenceId,
  });
  assert.equal(fakeAccept.ok, false, '证据不支持结论时必须驳回: ' + fakeAccept.reason);

  // 走真实收尾路径：aegis_complete_task 会自己落一份 verifier 独立复核证据
  const done1 = await h.aegis_complete_task({
    taskId: 'T1',
    summary: '/health 回显 aegis-lab-target 1.0.0，确认靶场存活',
    evidenceId: probe.evidenceId,
  });
  assert.equal(done1.ok, true, done1.reason);
  runtime.store.syncAllTasksFromGraph();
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
  const done2 = await h.aegis_complete_task({
    taskId: 'T2',
    summary: '未带任何凭证读取 record 7，响应头 x-auth-checked: false，返回 user7@lab.local 私有记录',
    evidenceId: idor.evidenceId,
  });
  assert.equal(done2.ok, true, done2.reason);
  runtime.store.syncAllTasksFromGraph();
  assert.equal(runtime.store.getTask('T3').status, 'READY');

  // ── T3：真实打路径穿越 ──
  const trav = execAndRecord('T3', 'curl -s ' + lab.targetUrl + '/static?file=../../' + 'x/aegis-lab-secret', '路径穿越读取敏感文件');
  assert.equal(trav.ok, true, JSON.stringify(trav));
  assert.match(trav.output, /LAB-ONLY-FAKE-CREDENTIAL/, '必须真实回显穿越读到的内容');

  runtime.store.addFinding({ id: 'F3', taskId: 'T3', title: '路径穿越读取敏感文件', severity: 'high', evidenceIds: [trav.evidenceId] });
  const done3 = await h.aegis_complete_task({
    taskId: 'T3',
    summary: '通过 /static?file=../../ 穿越读取到 aegis-lab-secret 内容',
    evidenceId: trav.evidenceId,
  });
  assert.equal(done3.ok, true, done3.reason);

  // 靶场是独立进程，取证结果只能来自真实网络往返

  const evidenceCount = runtime.store.state.blackboard.evidence.length;
  assert.ok(evidenceCount >= 3, '每个取证动作都应落盘独立证据');
});

test('End-to-end: a hallucinated finding with no disk evidence is rejected', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-lab-fake-'));
  t.after(() => { try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {} });

  const runtime = { rootDir: tmpRoot, acceptedTaskIds: new Set(), assistantReplies: new Map(), toolHandlers: {} };
  runtime.recordAccessAudit = () => {};
  runtime.actions = createRuntimeActions(mockCtx(), runtime, { AEGIS_ROOT: tmpRoot });
  const h = createToolHandlers(runtime, { AEGIS_ROOT: tmpRoot });
  Object.assign(runtime.toolHandlers, h);

  await h.aegis_plan_tasks({
    targetUrl: 'http://127.0.0.1:1',
    tasksJson: [{ id: 'T1', title: '凭空宣称拿下', role: 'aegis-pentest', dependsOn: [] }],
  });
  runtime.store.updateTask('T1', { status: 'VERIFIED', verifierAccepted: true });
  runtime.store.addFinding({ id: 'F1', taskId: 'T1', title: '不存在的漏洞', severity: 'critical', evidenceIds: [] });
  const res = verifyAcceptance(runtime.store, runtime.store.getTask('T1'));
  assert.equal(res.ok, false, '没有任何磁盘证据时必须驳回');
  const stuck = runtime.store.getTask('T1').acceptance;
  assert.ok(['REJECTED', 'PENDING'].includes(stuck), '无证据结论不得被放行, 实际 ' + stuck);
});
