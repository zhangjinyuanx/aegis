import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createToolHandlers } from '../plugins/aegis-orchestrator/tools/handlers.mjs';
import { createRuntimeActions } from '../plugins/aegis-orchestrator/workflow.mjs';
import { AegisStateStore } from '../src/state/store.mjs';

function createAsyncMockHarness() {
  const spawned = [];
  const sentMessages = [];
  const interrupted = [];
  const agents = new Map();
  const subagentActivations = new Map();
  let seq = 0;

  return {
    spawned,
    sentMessages,
    interrupted,
    subagentActivations,
    ctx: {
      subagents: {
        continuations: {
          activations: {
            get: (id) => subagentActivations.get(id),
            resident: subagentActivations,
          },
        },
      },
      agents: {
        create: async ({ sessionId }) => {
          const agent = { id: sessionId || 'lead', followup: () => {}, whenIdle: async () => {} };
          agents.set(agent.id, agent);
          return { agent };
        },
        get: (id) => agents.get(id) || { id, followup: () => {}, whenIdle: async () => {} },
      },
      agentTeams: {
        createTask: async (_lead, { subject }) => ({ id: `ht-${++seq}`, subject, revision: 1, owner: null, status: 'pending' }),
        getTask: (_lead, id) => ({ id, revision: 1, status: 'in_progress' }),
        updateTask: async (_lead, { taskId }) => ({ id: taskId, revision: 2 }),
        spawnTeammate: async (_lead, { name }) => {
          const id = `member-${name}-${seq++}`;
          let resolveIdle;
          const idlePromise = new Promise((r) => { resolveIdle = r; });
          agents.set(id, { id, followup: () => {}, whenIdle: () => idlePromise, resolveIdle });
          // 模拟 DSH 内部 spawn 时 activation.announced 初始化为 true
          const activation = { childId: id, announced: true };
          subagentActivations.set(id, activation);
          spawned.push({ name, id });
          return { member: { id, name } };
        },
        sendMessage: async (_caller, req) => {
          sentMessages.push(req);
          return { messageId: `msg-${++seq}`, status: 'accepted' };
        },
        interrupt: async (_lead, memberName) => {
          interrupted.push(memberName);
          return { ok: true };
        },
      },
      get: () => null,
    },
  };
}

test('Async Mailbox Event: 异步派发、工兵信箱汇报与级联中断生命周期', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-async-mailbox-'));

  const { ctx, spawned, sentMessages, interrupted, subagentActivations } = createAsyncMockHarness();
  const leadAgent = { id: 'lead-planner', session: { id: 'lead-session-async' }, followup: () => {}, whenIdle: async () => {} };
  const store = new AegisStateStore({ rootDir: tmpRoot });
  store.setSessionId(leadAgent.session.id);
  const runtime = {
    rootDir: tmpRoot,
    store,
    getRunStore: () => store,
    leadAgent,
    assistantReplies: new Map(),
    toolHandlers: {},
  };

  t.after(async () => {
    try { await runtime.actions?.drainActiveDispatches?.(); } catch {}
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  });

  const actions = createRuntimeActions(ctx, runtime, { AEGIS_ROOT: tmpRoot });
  const handlers = createToolHandlers(runtime, { AEGIS_ROOT: tmpRoot });
  Object.assign(runtime.toolHandlers, handlers);
  runtime.actions = actions;

  // 1. 建图不发车 -> 显式调用 aegis_dispatch_plan 异步派发 T1（立即返回 DISPATCHED_ASYNC）
  const plan = await handlers.aegis_create_plan({
    targetUrl: 'http://127.0.0.1:8080',
    goalSummary: '测试异步信箱汇报与主控事件唤醒',
    tasks: [
      { id: 'T1', title: '服务连通性探测', role: 'worker', dependsOn: [] },
      { id: 'T2', title: '深入漏洞利用', role: 'worker', dependsOn: ['T1'] },
    ],
  }, { agent: leadAgent });
  assert.equal(plan.ok, true);
  assert.equal(spawned.length, 0, 'create_plan 只建图不派发');

  const dispatchT1 = await handlers.aegis_dispatch_plan({
    taskIds: ['T1'],
  }, { agent: leadAgent });

  assert.equal(dispatchT1.ok, true);
  assert.equal(dispatchT1.dispatched.length, 1);
  assert.equal(dispatchT1.dispatched[0].id, 'T1');
  assert.equal(dispatchT1.dispatched[0].status, 'DISPATCHED_ASYNC');
  assert.match(dispatchT1.nextAction, /主控请进入待命状态/);

  // 此时后台任务正在排队/运行，主动记录真实落盘实证并显式调用停机工具交卷
  runtime.store.recordToolEvidence({
    role: 'worker',
    taskId: 'T1',
    tool: 'bash',
    summary: '服务指纹探测成功',
    rawContent: 'HTTP/1.1 200 OK\nServer: TestService/1.0',
  });

  // 模拟工兵回复引用了实证并调用 aegis_stop_task(COMPLETED)
  const workerAgentId = spawned[0]?.id;
  if (workerAgentId) {
    runtime.assistantReplies.set(workerAgentId, '已探测到服务指纹 [E1]');
  }
  await handlers.aegis_stop_task({
    taskId: 'T1',
    status: 'COMPLETED',
    evidenceId: 'E1',
    summary: '已探测到服务指纹 TestService/1.0',
  }, { agent: leadAgent });

  // 等待后台异步队列完全结案排空
  await runtime.actions.drainActiveDispatches();

  // 2. 核验门禁通过与图谱级联解锁
  const t1 = runtime.store.getTask('T1');
  assert.equal(t1.status, 'VERIFIED', '有真证据且显式停机通过门禁后状态必须为 VERIFIED');

  const t2 = runtime.store.getTask('T2');
  assert.equal(t2.status, 'READY', 'T1 DONE 后下游 T2 必须被 SQL 级联解算为 READY');

  // 3. 核验 Harness 原生 Mailbox 战报投递
  assert.equal(sentMessages.length, 1, '工兵结案后必须且只能向 Lead 信箱投递一次战报');
  const msg = sentMessages[0];
  assert.equal(msg.target, 'lead');
  assert.match(msg.content[0].text, /【工兵战果汇报】/);
  assert.match(msg.content[0].text, /门禁通过/);
  assert.match(msg.content[0].text, /E1/);
  assert.match(msg.content[0].text, /拓扑解锁: 下游就绪任务 \[T2\]/);

  // 3.1 验证 DSH 原生子智能体二次重复唤醒抑制机制 (Subtask status updated / subagent-settled)
  const act = subagentActivations.get(workerAgentId);
  assert.ok(act, '工兵 activation 记录必须存在于激活表中');
  assert.equal(act.announced, false, '工兵结案时 activation.announced 必须被抑制为 false');
  // 验证防篡改锁：尝试重置为 true 仍保持 false
  act.announced = true;
  assert.equal(act.announced, false, 'activation.announced 必须被锁定为 false，杜绝 DSH 触发二次唤醒');

  // 4. 验证级联中断机制 (abortAllDispatches)
  // 派发就绪的 T2
  let t2IdleResolve;
  const t2Agent = {
    id: 'member-worker-t2',
    followup: () => {},
    whenIdle: () => new Promise((resolve) => { t2IdleResolve = resolve; }),
  };
  ctx.agents.get = () => t2Agent;

  // 通过 aegis_update_plan 更新指引（不自动发车），再调 aegis_dispatch_plan 显式派发刚解锁的 T2
  await handlers.aegis_update_plan({
    tasks: [{ id: 'T2', guidance: '深入验证越权载荷' }],
  }, { agent: leadAgent });
  assert.equal(spawned.length, 1, 'T1 VERIFIED 解锁 T2 且 update_plan 更新指引后均不得自动派发 T2');

  const dispatchResult = await handlers.aegis_dispatch_plan({
    taskIds: ['T2'],
  }, { agent: leadAgent });
  assert.equal(dispatchResult.dispatched?.[0]?.status, 'DISPATCHED_ASYNC');
  assert.equal(runtime.activeDispatches.size, 1, '后台应有 1 个在跑任务');

  // 主控触发级联中断
  const abortedCount = await runtime.actions.abortAllDispatches('测试用户主动取消');
  assert.equal(abortedCount, 1, '应成功中止 1 个工兵');

  if (t2IdleResolve) t2IdleResolve();
  await runtime.actions.drainActiveDispatches();

  assert.equal(interrupted.length, 1, '必须调用 Harness agentTeams.interrupt 打断工兵');
  assert.equal(runtime.store.getTask('T2').status, 'UNVERIFIED', '被中断未闭环的任务状态应收口为 UNVERIFIED');
});

test('Async Mailbox Event: UNVERIFIED 结案与黑板自动透出 work/poc_*.py 清单与防盲目补分支提示', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-poc-visibility-'));
  const { ctx, spawned, sentMessages } = createAsyncMockHarness();
  const leadAgent = { id: 'lead-poc', session: { id: 'lead-session-poc' }, followup: () => {}, whenIdle: async () => {} };
  const store = new AegisStateStore({ rootDir: tmpRoot });
  store.setSessionId(leadAgent.session.id);
  const runtime = {
    rootDir: tmpRoot,
    store,
    getRunStore: () => store,
    leadAgent,
    assistantReplies: new Map(),
    toolHandlers: {},
  };

  t.after(async () => {
    try { await runtime.actions?.drainActiveDispatches?.(); } catch {}
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  });

  const actions = createRuntimeActions(ctx, runtime, { AEGIS_ROOT: tmpRoot });
  const handlers = createToolHandlers(runtime, { AEGIS_ROOT: tmpRoot });
  Object.assign(runtime.toolHandlers, handlers);
  runtime.actions = actions;

  // 在 work/ 下放入 2 份有效命名 poc_*.py 及 2 份非 poc_ 前缀脚本（应被排除）
  fs.writeFileSync(path.join(store.workDir, 'poc_sqli.py'), 'print("ok")\n', 'utf8');
  fs.writeFileSync(path.join(store.workDir, 'poc_rce.py'), 'print("ok")\n', 'utf8');
  fs.writeFileSync(path.join(store.workDir, 'fail_poc_ssrf.py'), 'print("fail")\n', 'utf8');
  fs.writeFileSync(path.join(store.workDir, 'dup_poc_sqli2.py'), 'print("dup")\n', 'utf8');

  await handlers.aegis_create_plan({
    targetUrl: 'http://127.0.0.1:8080',
    goalSummary: '验证 PoC 实时透出',
    tasks: [{ id: 'T1', title: '注入探测', role: 'worker', dependsOn: [] }],
  }, { agent: leadAgent });

  const bb = store.graphDB.compileBlackboardMarkdown();
  assert.match(bb, /当前已落盘 PoC 脚本 \(work\/poc_\*\.py，共 2 份\)/);
  assert.match(bb, /`work\/poc_rce\.py`、`work\/poc_sqli\.py`/);
  assert.doesNotMatch(bb, /fail_poc_ssrf|dup_poc_sqli2/);

  await handlers.aegis_dispatch_plan({ taskIds: ['T1'] }, { agent: leadAgent });
  const worker = ctx.agents.get(spawned[0].id);
  // 模拟工兵未调 aegis_stop_task 即退出（落入 UNVERIFIED）
  worker.resolveIdle();
  await runtime.actions.drainActiveDispatches();

  assert.equal(store.getTask('T1').status, 'UNVERIFIED');
  const leadMsgs = sentMessages.filter((m) => m.target === 'lead');
  assert.equal(leadMsgs.length, 1);
  const text = leadMsgs[0].content[0].text;
  assert.match(text, /当前已落盘 PoC \(work\/poc_\*\.py，共 2 份\): poc_rce\.py, poc_sqli\.py/);
  assert.match(text, /收尾提示: 即使 \[T1\] 为 UNVERIFIED，work\/ 已有 2 份 PoC/);
  assert.match(text, /勿盲目追加补分支/);
});
