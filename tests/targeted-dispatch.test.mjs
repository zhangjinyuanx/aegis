import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createToolHandlers } from '../plugins/aegis-orchestrator/tools/handlers.mjs';
import { createRuntimeActions } from '../plugins/aegis-orchestrator/workflow.mjs';
import { AegisStateStore } from '../src/state/store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AEGIS_ROOT = path.resolve(__dirname, '..');

test('三权分立编排：create_plan / update_plan / dispatch_plan 零自动触发与只读护栏', async (t) => {
  const spawnedPayloads = [];
  const mockAgent = {
    id: 'worker-mock-id',
    whenIdle: async () => {},
    followup: () => {},
  };

  const mockCtx = {
    agents: {
      get: () => mockAgent,
      create: async () => ({ agent: { id: 'lead-mock-id' } }),
    },
    agentTeams: {
      spawnTeammate: async (_lead, req) => {
        spawnedPayloads.push(req);
        return { member: { id: 'worker-mock-id' } };
      },
    },
  };

  const store = new AegisStateStore({ rootDir: AEGIS_ROOT });
  const leadAgent = { id: 'lead-mock-id', session: { id: 'session-targeted-1' } };
  store.setSessionId(leadAgent.session.id);
  t.after(async () => {
    try { await runtime.actions?.drainActiveDispatches?.(); } catch {}
    try { fs.rmSync(store.runDir, { recursive: true, force: true }); } catch {}
  });

  const runtime = {
    store,
    getRunStore: () => store,
    assistantReplies: new Map([['worker-mock-id', '已执行取证并闭环 [E1]']]),
  };

  const handlers = createToolHandlers(runtime, { AEGIS_ROOT });
  runtime.toolHandlers = handlers;
  runtime.actions = createRuntimeActions(mockCtx, runtime, { AEGIS_ROOT });
  const mockExec = { agent: leadAgent };

  // 1. aegis_create_plan 写入 T1 (READY), T2 (deps: ['T1'], WAITING_DEPS), T3 (READY) —— 绝不自动发车
  const plan = await handlers.aegis_create_plan({
    targetUrl: 'http://127.0.0.1:45678',
    goalSummary: '测试三权分立编排与显式点名发车',
    tasks: [
      { id: 'T1', title: '端口扫描与基础资产排查', role: 'worker', dependsOn: [], guidance: '优先探测 45678 端口' },
      { id: 'T2', title: '敏感接口鉴权绕过', role: 'worker', dependsOn: ['T1'], guidance: '重点查看 Authorization 请求头' },
      { id: 'T3', title: '备选旁路旧链', role: 'worker', dependsOn: [] },
    ],
  }, mockExec);
  assert.equal(plan.ok, true);
  assert.equal(spawnedPayloads.length, 0, 'create 只落库不发车');

  // 1.1 已建图后禁止再次调用 aegis_create_plan（应改用 aegis_update_plan）
  await assert.rejects(
    () => handlers.aegis_create_plan({ targetUrl: 'http://127.0.0.1:45678', tasks: [{ id: 'T4', title: '重复建图应拒绝' }] }, mockExec),
    /AEGIS_PLAN_ALREADY_EXISTS/,
  );

  // 2. aegis_update_plan 更新 T1 指引仍绝不自动发车，随后 aegis_dispatch_plan 点名 T1
  const upd1 = await handlers.aegis_update_plan({
    tasks: [{ id: 'T1', guidance: '更新指引：探测 45678 并保存原始 curl 报文' }],
  }, mockExec);
  assert.equal(upd1.updated?.[0]?.id, 'T1');
  assert.equal(spawnedPayloads.length, 0, 'update 只改库不触发发车');

  const step1 = await handlers.aegis_dispatch_plan({
    taskIds: ['T1'],
  }, mockExec);
  assert.deepEqual(step1.dispatched.map((d) => d.id), ['T1'], '只允许派发本次显式点名的 READY 节点 T1');
  await runtime.actions.drainActiveDispatches();
  assert.equal(spawnedPayloads.length, 1);
  assert.equal(spawnedPayloads[0].name, 'worker-t1');
  assert.match(spawnedPayloads[0].prompt[0].text, /更新指引：探测 45678 并保存原始 curl 报文/);
  // mock T1 无 E# 退出 -> 收口为只读 UNVERIFIED
  assert.equal(store.getTask('T1').status, 'UNVERIFIED');
  assert.equal(store.getTask('T2').status, 'WAITING_DEPS');
  assert.equal(store.getTask('T3').status, 'READY', '未点名的 T3 必须仍处于 READY');

  // 3. T1 已是不可变历史终态：在一次 update_plan 调用中同时完成"新建分支 T1B + 改绑下游 T2 + 跳过终态 T1 + 拦截无 title 新节点"
  const rewire = await handlers.aegis_update_plan({
    tasks: [
      { id: 'T1', guidance: '企图覆盖已结束节点' },
      { id: 'T1B', title: '换路探测 45678 HTTP 服务', dependsOn: [] },
      { id: 'T2', dependsOn: ['T1B'], guidance: '等待 T1B 实证后再携带 Bearer admin_token' },
      { id: 'T_NO_TITLE', guidance: '缺 title 不得作为新节点创建' },
    ],
  }, mockExec);
  assert.deepEqual(rewire.created.map((c) => c.id), ['T1B'], 'update_plan 必须支持单次调用内增量新建分支 T1B');
  assert.deepEqual(rewire.updated.map((u) => u.id), ['T2']);
  assert.deepEqual(rewire.skipped.map((s) => s.id), ['T1', 'T_NO_TITLE'], '终态节点与缺 title 新节点均必须被 update_plan 跳过');
  assert.deepEqual(store.getTask('T2').dependsOn, ['T1B'], '未启动的 T2 必须成功改绑依赖为 T1B');
  assert.equal(store.getTask('T2').status, 'WAITING_DEPS');

  // 模拟 T1B 落盘实证并完成闭环 VERIFIED -> 解锁 T2
  store.recordToolEvidence({
    role: 'worker',
    taskId: 'T1B',
    tool: 'aegis_http_inspect',
    summary: '探测到端口 45678 正常响应',
    rawContent: 'HTTP/1.1 200 OK',
  });
  store.updateTask('T1B', { status: 'VERIFIED', outputEvidenceIds: ['E1'] });
  store.graphDB._resolveDependencies();
  assert.equal(store.getTask('T2').status, 'READY', 'T1B 完成后改绑的下游 T2 必须解锁为 READY');

  // 4. update_plan 更新 T2 指引并废止 T3（不发车），再由 dispatch_plan 点名 ['T2', 'T3']（仅 T2 发车，T3 被拒绝）
  await handlers.aegis_update_plan({
    tasks: [
      { id: 'T2', guidance: '按 E1 响应尝试注入 Bearer admin_token' },
      { id: 'T3', status: 'UNVERIFIED', guidance: '主控废止旧链' },
    ],
  }, mockExec);
  assert.equal(store.getTask('T3').status, 'UNVERIFIED', '废止的 T3 必须立即转为 UNVERIFIED');
  assert.equal(spawnedPayloads.length, 1, 'update 期间绝对不能触发新 spawn');

  const step2 = await handlers.aegis_dispatch_plan({
    taskIds: ['T2', 'T3'],
  }, mockExec);
  await runtime.actions.drainActiveDispatches();
  assert.deepEqual(step2.dispatched.map((d) => d.id), ['T2']);
  assert.equal(step2.rejected?.[0]?.id, 'T3');
  assert.equal(step2.rejected?.[0]?.status, 'UNVERIFIED');
  assert.equal(spawnedPayloads.length, 2, 'T3 不得被派发');
  const promptT2 = spawnedPayloads[1].prompt[0].text;
  assert.match(promptT2, /Target Intent\): \[T2\] 敏感接口鉴权绕过/);
  assert.match(promptT2, /按 E1 响应尝试注入 Bearer admin_token/);
  assert.match(promptT2, /上游任务状态切片与前置已核验实证/);
  assert.match(promptT2, /E1/);
});

test('aegis_dispatch_plan (syncWait): 仅同步跑完本波显式点名任务，绝不跨波自动连跑下游', async (t) => {
  let spawnedCount = 0;
  const mockCtx = {
    agents: {
      get: () => ({ id: 'worker-id', whenIdle: async () => {}, followup: () => {} }),
      create: async () => ({ agent: { id: 'lead-id' } }),
    },
    agentTeams: {
      spawnTeammate: async (_lead, { name }) => {
        spawnedCount += 1;
        const tid = name.replace(/^worker-/, '').toUpperCase();
        const eid = `E${spawnedCount}`;
        await handlers.aegis_stop_task({
          taskId: tid,
          status: 'COMPLETED',
          evidenceId: eid,
          explanation: `${tid} 完成取证`,
          summary: `${eid} 确认 ${tid} 完成`,
        }, { agent: leadAgent });
        return { member: { id: `worker-auto-${spawnedCount}`, name } };
      },
    },
  };

  const store = new AegisStateStore({ rootDir: AEGIS_ROOT });
  const leadAgent = { id: 'lead-id', session: { id: 'session-targeted-2' } };
  store.setSessionId(leadAgent.session.id);
  t.after(() => { try { fs.rmSync(store.runDir, { recursive: true, force: true }); } catch {} });

  const runtime = {
    store,
    getRunStore: () => store,
    assistantReplies: new Map([
      ['worker-auto-1', '[E1] 完成 T1'],
      ['worker-auto-2', '[E2] 完成 T2'],
    ]),
  };

  const handlers = createToolHandlers(runtime, { AEGIS_ROOT });
  runtime.toolHandlers = handlers;
  runtime.actions = createRuntimeActions(mockCtx, runtime, { AEGIS_ROOT });

  const plan = await handlers.aegis_create_plan({
    targetUrl: 'http://127.0.0.1:45678',
    goalSummary: '测试同步模式只执行显式点名批次',
    tasks: [
      { id: 'T1', title: '网络测绘', role: 'worker', dependsOn: [] },
      { id: 'T2', title: '日志排查', role: 'worker', dependsOn: [] },
      { id: 'T3', title: '越权攻坚', role: 'worker', dependsOn: ['T1', 'T2'] },
    ],
  }, { agent: leadAgent });

  assert.equal(plan.ok, true);
  assert.equal(spawnedCount, 0, 'create_plan 不得派发任何工兵');

  store.recordToolEvidence({ role: 'worker', taskId: 'T1', tool: 'bash', summary: 'probe1', rawContent: 'ok1' });
  store.recordToolEvidence({ role: 'worker', taskId: 'T2', tool: 'bash', summary: 'probe2', rawContent: 'ok2' });
  const dispatchRes = await handlers.aegis_dispatch_plan({
    taskIds: ['T1', 'T2'],
    syncWait: true,
  }, { agent: leadAgent });

  assert.equal(dispatchRes.ok, true);
  assert.equal(spawnedCount, 2, 'syncWait 只并发跑本次显式传入的 T1/T2，绝不跨波连跑下游');
  assert.equal(dispatchRes.dispatched.length, 2);
  assert.deepEqual(dispatchRes.ready, ['T3'], 'T1/T2 VERIFIED 后 T3 应解锁为 READY 等待 Lead 显式决定是否继续');
  assert.equal(store.getTask('T3').status, 'READY');
});

