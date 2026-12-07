import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createToolHandlers } from '../plugins/aegis-orchestrator/tools/handlers.mjs';
import { createRuntimeActions } from '../plugins/aegis-orchestrator/workflow.mjs';
import { AegisStateStore } from '../src/state/store.mjs';

/**
 * 复现"聊天会话 Lead"路径：三权分立工具（create 写库不发车 -> dispatch 显式派发）。
 * 没有任何代码执行工具。断言：图真的落库、工兵仅在 dispatch 后被派出。
 */
function createRootSessionMock() {
  const spawned = [];
  const sentMessages = [];
  const agents = new Map();
  let seq = 0;
  return {
    spawned,
    sentMessages,
    ctx: {
      agents: {
        create: async ({ sessionId }) => {
          const agent = { id: sessionId || 'lead', followup: () => {}, whenIdle: async () => {} };
          agents.set(agent.id, agent);
          return { agent };
        },
        get: (id) => agents.get(id) || { id, whenIdle: async () => {} },
      },
      agentTeams: {
        createTask: async (_lead, { subject }) => ({ id: `ht-${++seq}`, subject, revision: 1, owner: null, status: 'pending' }),
        getTask: (_lead, id) => ({ id, revision: 1 }),
        updateTask: async (_lead, { taskId }) => ({ id: taskId, revision: 2 }),
        spawnTeammate: async (_lead, { name }) => {
          const id = `member-${name}-${seq++}`;
          agents.set(id, { id, whenIdle: async () => {} });
          spawned.push({ name, id });
          return { member: { id, name } };
        },
        sendMessage: async (_caller, req) => {
          sentMessages.push(req);
          return { messageId: `msg-${++seq}`, status: 'accepted' };
        },
      },
      get: () => null,
    },
  };
}

test('Root session: plan writes graph.db rows and dispatch spawns real teammates', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-root-session-'));
  t.after(() => {
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  });

  const { ctx, spawned, sentMessages } = createRootSessionMock();
  const leadAgent = { id: 'root-lead', session: { id: 'root-session-1' }, followup: () => {}, whenIdle: async () => {} };
  const runtime = { rootDir: tmpRoot, store: null, leadAgent, assistantReplies: new Map(), toolHandlers: {} };
  const actions = createRuntimeActions(ctx, runtime, { AEGIS_ROOT: tmpRoot });
  const handlers = createToolHandlers(runtime, { AEGIS_ROOT: tmpRoot });
  Object.assign(runtime.toolHandlers, handlers);
  runtime.actions = actions;

  // 0) 未经过用户首轮消息初始化 Run 时禁止任何工具建库
  await assert.rejects(
    () => handlers.aegis_create_plan({ targetUrl: 'http://127.0.0.1:9', tasks: [{ id: 'T1', title: 'x', role: 'worker' }] }, { agent: leadAgent }),
    /AEGIS_RUN_NOT_INITIALIZED/
  );

  // 模拟 Root 首轮消息创建唯一 Run
  const store = new AegisStateStore({ rootDir: tmpRoot });
  store.setSessionId(leadAgent.session.id);
  runtime.store = store;
  runtime.getRunStore = () => store;

  // 1) 无目标时拒绝规划（不产生幻影目标）
  await assert.rejects(
    () => handlers.aegis_create_plan({ tasks: [{ id: 'T1', title: 'x', role: 'discovery-worker' }] }, { agent: leadAgent }),
    /AEGIS_TARGET_REQUIRED/
  );

  // 2) 空拓扑拒绝规划
  await assert.rejects(
    () => handlers.aegis_create_plan({ targetUrl: 'http://127.0.0.1:9', tasks: [] }, { agent: leadAgent }),
    /AEGIS_PLAN_EMPTY/
  );

  // 3) 建图（只写库，绝不自动派发）
  const plan = await handlers.aegis_create_plan({
    targetUrl: 'http://127.0.0.1:9',
    goalSummary: '对本地授权靶场开展服务探测与接口审计',
    tasks: [
      { id: 'T1', title: '端口与服务探测', role: 'discovery-worker', dependsOn: [] },
      { id: 'T2', title: '接口越权测试', role: 'discovery-worker', dependsOn: ['T1'] },
      { id: 'T3', title: '独立复核', role: 'verifier', dependsOn: ['T2'] },
    ],
  }, { agent: leadAgent });
  assert.equal(plan.ok, true);
  assert.equal(plan.runId, store.runId, '必须复用首轮消息已创建的唯一 runId');
  assert.equal(spawned.length, 0, 'aegis_create_plan 只建图，绝不自动派发工兵');

  // 图真的落库：SQLite 中必须查到 3 个节点
  const dbPath = path.join(runtime.store.runDir, 'graph.db');
  assert.ok(fs.existsSync(dbPath), '必须生成 graph.db');

  const rows = runtime.store.graphDB.getTasks();
  assert.equal(rows.length, 3, 'graph.db 中必须落 3 个任务节点');

  // 依赖关系确实写入 task_dependencies
  const deps = runtime.store.graphDB.db.prepare('SELECT task_id, blocked_by FROM task_dependencies ORDER BY task_id').all();
  assert.deepEqual(deps.map((d) => `${d.task_id}->${d.blocked_by}`), ['T2->T1', 'T3->T2']);

  // 4) 显式点名派发（传 T1 和尚未满足依赖的 T2）：只派发 READY 的 T1，拒绝 WAITING_DEPS 的 T2
  const dispatched = await handlers.aegis_dispatch_plan({
    taskIds: ['T1', 'T2'],
  }, { agent: leadAgent });
  const agentFor = (id) => ctx.agents.get(id);
  assert.equal(dispatched.ok, true);
  assert.equal(dispatched.dispatched.length, 1, '只能派发就绪的 T1');
  assert.equal(dispatched.dispatched[0].status, 'DISPATCHED_ASYNC', '工兵必须是异步派发到后台');
  assert.equal(dispatched.rejected?.[0]?.id, 'T2');
  assert.equal(dispatched.rejected?.[0]?.status, 'WAITING_DEPS');
  assert.equal(spawned.length, 1, '必须真的 spawn 出一个工兵子智能体');
  assert.equal(spawned[0].name, 'worker-t1', '工兵名由归一化角色 + 任务号组成，保证 Team 内唯一');
  assert.ok(agentFor(spawned[0].id), 'spawn 出的成员必须是真实会话');

  // 等待后台工兵执行完毕并排空异步队列
  await runtime.actions.drainActiveDispatches();

  // T1 未拿到 E# 证据，准出必然被驳回 -> 收口为 UNVERIFIED，下游不得解锁
  assert.equal(runtime.store.getTask('T1').status, 'UNVERIFIED');
  assert.equal(runtime.store.getTask('T2').status, 'WAITING_DEPS', '上游未过门禁时下游不得就绪');

  // 验证工兵结案后确实向 Lead 的信箱推送了战报（另 1 条为发给工兵的收尾提醒）
  const leadMessages = sentMessages.filter((m) => m.target === 'lead');
  assert.equal(leadMessages.length, 1, '工兵结案后必须通过信箱向主控汇报一次');
  assert.match(leadMessages[0].content[0].text, /准出打回/);

  // 无就绪任务时点名 dispatch 不得凭空派发或切换 runId
  const blocked = await handlers.aegis_dispatch_plan({ taskIds: ['T2'] }, { agent: leadAgent });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.runId, store.runId);
  assert.equal(blocked.dispatched.length, 0, '无就绪任务时不得凭空派发');
});
