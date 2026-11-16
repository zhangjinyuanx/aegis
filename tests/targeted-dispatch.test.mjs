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

test('aegis_plan_tasks: 单一图编排四合一（精准发车、依赖改绑、只读终态保护、废止旧枝）', async (t) => {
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
      createTask: async (_caller, req) => ({ id: `ht-${req.subject}`, status: 'pending', revision: 1 }),
      getTask: () => ({ status: 'in_progress' }),
      updateTask: async () => ({ status: 'completed' }),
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
    acceptedTaskIds: new Set(),
  };

  const handlers = createToolHandlers(runtime, { AEGIS_ROOT });
  runtime.toolHandlers = handlers;
  runtime.actions = createRuntimeActions(mockCtx, runtime, { AEGIS_ROOT });
  const mockExec = { agent: leadAgent };

  // 1. 初始规划 T1 (READY), T2 (deps: ['T1'], WAITING_DEPS), T3 (READY) —— autoDispatch=false 暂不发车
  const plan = await handlers.aegis_plan_tasks({
    targetUrl: 'http://127.0.0.1:45678',
    goalSummary: '测试单一工具编排与精准发车',
    autoDispatch: false,
    tasksJson: [
      { id: 'T1', title: '端口扫描与基础资产排查', role: 'worker', dependsOn: [], guidance: '优先探测 45678 端口' },
      { id: 'T2', title: '敏感接口鉴权绕过', role: 'worker', dependsOn: ['T1'], guidance: '重点查看 Authorization 请求头' },
      { id: 'T3', title: '备选旁路旧链', role: 'worker', dependsOn: [] },
    ],
  }, mockExec);
  assert.equal(plan.ok, true);
  assert.equal(spawnedPayloads.length, 0);

  // 2. 仅点名更新并派发 T1：T3 虽为 READY 但未被点名，绝不盲扫连带拉起
  const step1 = await handlers.aegis_plan_tasks({
    tasksJson: [{ id: 'T1', guidance: '更新指引：探测 45678 并保存原始 curl 报文' }],
  }, mockExec);
  assert.deepEqual(step1.autoDispatched.map((d) => d.id), ['T1'], '只允许派发本次显式点名的 READY 节点 T1');
  await runtime.actions.drainActiveDispatches();
  assert.equal(spawnedPayloads.length, 1);
  assert.equal(spawnedPayloads[0].name, 'worker-t1');
  assert.match(spawnedPayloads[0].prompt[0].text, /更新指引：探测 45678 并保存原始 curl 报文/);
  // mock T1 无 E# 退出 -> 收口为只读 UNVERIFIED
  assert.equal(store.getTask('T1').status, 'UNVERIFIED');
  assert.equal(store.getTask('T2').status, 'WAITING_DEPS');
  assert.equal(store.getTask('T3').status, 'READY', '未点名的 T3 必须仍处于 READY');

  // 3. T1 已是不可变历史终态：禁止原地改写/重跑（返回 skipped）；改为新建 T1B 并将 T2 改绑为依赖 T1B
  const rewire = await handlers.aegis_plan_tasks({
    autoDispatch: false,
    tasksJson: [
      { id: 'T1', guidance: '企图覆盖已结束节点' },
      { id: 'T1B', title: '换路探测 45678 HTTP 服务', dependsOn: [] },
      { id: 'T2', dependsOn: ['T1B'], guidance: '等待 T1B 实证后再携带 Bearer admin_token' },
    ],
  }, mockExec);
  assert.equal(rewire.skipped?.[0]?.id, 'T1', '已结束节点 T1 必须受只读保护被跳过');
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

  // 4. 点名已解锁的 T2 注入指引并发车，同时将旧链 T3 废止为 UNVERIFIED
  const step2 = await handlers.aegis_plan_tasks({
    tasksJson: [
      { id: 'T2', guidance: '按 E1 响应尝试注入 Bearer admin_token' },
      { id: 'T3', status: 'UNVERIFIED', guidance: '主控废止旧链' },
    ],
  }, mockExec);
  await runtime.actions.drainActiveDispatches();
  assert.deepEqual(step2.autoDispatched.map((d) => d.id), ['T2']);
  assert.equal(store.getTask('T3').status, 'UNVERIFIED', '废止的 T3 必须立即转为 UNVERIFIED');
  assert.equal(spawnedPayloads.length, 2, 'T3 不得被派发');
  const promptT2 = spawnedPayloads[1].prompt[0].text;
  assert.match(promptT2, /Target Intent\): \[T2\] 敏感接口鉴权绕过/);
  assert.match(promptT2, /按 E1 响应尝试注入 Bearer admin_token/);
  assert.match(promptT2, /前置已核验实证与可复用脚本原语/);
  assert.match(promptT2, /E1/);
});

test('aegis_plan_tasks: autoDispatch=true 规划即自动并发派发首波就绪工兵', async (t) => {
  let spawnedCount = 0;
  const mockCtx = {
    agents: {
      get: () => ({ id: 'worker-id', whenIdle: async () => {}, followup: () => {} }),
      create: async () => ({ agent: { id: 'lead-id' } }),
    },
    agentTeams: {
      createTask: async (_caller, req) => ({ id: `ht-${req.subject}`, status: 'pending', revision: 1 }),
      getTask: () => ({ status: 'in_progress' }),
      updateTask: async () => ({ status: 'completed' }),
      spawnTeammate: async () => {
        spawnedCount += 1;
        return { member: { id: `worker-auto-${spawnedCount}` } };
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
    assistantReplies: new Map(),
    acceptedTaskIds: new Set(),
  };

  const handlers = createToolHandlers(runtime, { AEGIS_ROOT });
  runtime.toolHandlers = handlers;
  runtime.actions = createRuntimeActions(mockCtx, runtime, { AEGIS_ROOT });

  const plan = await handlers.aegis_plan_tasks({
    targetUrl: 'http://127.0.0.1:45678',
    goalSummary: '测试规划即自动出动',
    autoDispatch: true,
    tasksJson: [
      { id: 'T1', title: '网络测绘', role: 'worker', dependsOn: [] },
      { id: 'T2', title: '日志排查', role: 'worker', dependsOn: [] },
      { id: 'T3', title: '越权攻坚', role: 'worker', dependsOn: ['T1', 'T2'] },
    ],
  }, { agent: leadAgent });

  assert.equal(plan.ok, true);
  // 等待后台并发派发的工兵完成
  await runtime.actions.drainActiveDispatches();
  // T1 与 T2 均无依赖，首波自动并发派发 2 个工兵
  assert.equal(spawnedCount, 2, 'autoDispatch 应并发自动拉起全部 READY 节点');
  assert.equal(plan.autoDispatched.length, 2);
  assert.match(plan.nextAction, /自动派发/);
});

