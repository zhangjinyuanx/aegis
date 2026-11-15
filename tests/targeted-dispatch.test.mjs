import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createToolHandlers } from '../plugins/aegis-orchestrator/tools/handlers.mjs';
import { createRuntimeActions } from '../plugins/aegis-orchestrator/workflow.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AEGIS_ROOT = path.resolve(__dirname, '..');

test('aegis_dispatch_task: 定向编号派发、未就绪依赖拦截与指引动态融合', async () => {
  let spawnedPayload = null;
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
        spawnedPayload = req;
        return { member: { id: 'worker-mock-id' } };
      },
    },
  };

  const runtime = {
    assistantReplies: new Map([['worker-mock-id', '已执行取证并闭环 [E1]']]),
    acceptedTaskIds: new Set(),
  };

  const handlers = createToolHandlers(runtime, { AEGIS_ROOT });
  runtime.toolHandlers = handlers;
  runtime.actions = createRuntimeActions(mockCtx, runtime, { AEGIS_ROOT });

  // 1. 规划任务 T1 (就绪) 与 T2 (依赖 T1)
  const plan = await handlers.aegis_plan_tasks({
    targetUrl: 'http://127.0.0.1:45678',
    goalSummary: '测试定向编号派发机制',
    tasksJson: [
      { id: 'T1', title: '端口扫描与基础资产排查', role: 'worker', dependsOn: [], guidance: '优先探测 45678 端口' },
      { id: 'T2', title: '敏感接口鉴权绕过', role: 'worker', dependsOn: ['T1'], guidance: '重点查看 Authorization 请求头' },
    ],
  });
  assert.equal(plan.ok, true);

  // 2. 尝试派发不存在的任务 -> 必须拦截
  await assert.rejects(
    async () => handlers.aegis_dispatch_task({ taskId: 'T999' }),
    /AEGIS_TASK_NOT_FOUND/
  );

  // 3. 尝试违规抢跑未就绪的 T2 (依赖 T1) -> 必须被门禁拦截
  await assert.rejects(
    async () => handlers.aegis_dispatch_task({ taskId: 'T2' }),
    /AEGIS_DEPENDENCIES_UNMET/
  );

  // 4. 定向派发就绪任务 T1，附带即时指令
  const resT1 = await handlers.aegis_dispatch_task({
    taskId: 'T1',
    extraGuidance: '注意保存原始 curl 报文',
  });

  // 验证工兵收到的 Prompt 中融合了规划期指引与即时指令
  assert.ok(spawnedPayload);
  assert.equal(spawnedPayload.name, 'worker-t1');
  const promptText = spawnedPayload.prompt[0].text;
  assert.match(promptText, /Target Intent\): \[T1\] 端口扫描与基础资产排查/);
  assert.match(promptText, /规划期战略提示: 优先探测 45678 端口/);
  assert.match(promptText, /派发期即时指令: 注意保存原始 curl 报文/);

  // 模拟 T1 产出证据落盘
  const store = runtime.store;
  store.recordToolEvidence({
    role: 'worker',
    taskId: 'T1',
    tool: 'aegis_http_inspect',
    summary: '探测到端口 45678 正常响应',
    rawContent: 'HTTP/1.1 200 OK',
  });
  store.updateTask('T1', { status: 'DONE', outputEvidenceIds: ['E1'] });
  store.graphDB._resolveDependencies();
  store.syncAllTasksFromGraph();

  // 5. T1 闭环后，T2 自动解锁，定向派发 T2
  const resT2 = await handlers.aegis_dispatch_task({
    taskId: 'T2',
    extraGuidance: '尝试注入 Bearer admin_token',
  });
  assert.equal(resT2.taskId, 'T2');
  const promptT2 = spawnedPayload.prompt[0].text;
  assert.match(promptT2, /Target Intent\): \[T2\] 敏感接口鉴权绕过/);
  assert.match(promptT2, /规划期战略提示: 重点查看 Authorization 请求头/);
  assert.match(promptT2, /派发期即时指令: 尝试注入 Bearer admin_token/);
  assert.match(promptT2, /前置依赖任务已核验实证/);
  assert.match(promptT2, /E1/);
});

test('aegis_plan_tasks: autoDispatch=true 规划即自动并发派发首波就绪工兵', async () => {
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

  const runtime = {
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
  });

  assert.equal(plan.ok, true);
  // 等待后台并发派发的工兵完成
  await runtime.actions.drainActiveDispatches();
  // T1 与 T2 均无依赖，首波自动并发派发 2 个工兵
  assert.equal(spawnedCount, 2, 'autoDispatch 应并发自动拉起全部 READY 节点');
  assert.equal(plan.autoDispatched.length, 2);
  assert.match(plan.nextAction, /自动派发/);
});

