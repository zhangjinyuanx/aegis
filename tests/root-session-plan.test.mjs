import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createToolHandlers } from '../plugins/aegis-orchestrator/tools/handlers.mjs';
import { createRuntimeActions } from '../plugins/aegis-orchestrator/workflow.mjs';

/**
 * 复现"聊天会话 Lead"路径：只拥有 aegis_plan_tasks + aegis_dispatch_ready，
 * 没有任何代码执行工具。断言：图真的落库、工兵真的被派出。
 */
function createRootSessionMock() {
  const spawned = [];
  const agents = new Map();
  let seq = 0;
  return {
    spawned,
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

  const { ctx, spawned } = createRootSessionMock();
  const leadAgent = { id: 'root-lead', followup: () => {}, whenIdle: async () => {} };
  const runtime = { rootDir: tmpRoot, leadAgent, acceptedTaskIds: new Set(), assistantReplies: new Map(), toolHandlers: {} };
  const actions = createRuntimeActions(ctx, runtime, { AEGIS_ROOT: tmpRoot });
  const handlers = createToolHandlers(runtime, { AEGIS_ROOT: tmpRoot });
  Object.assign(runtime.toolHandlers, handlers);
  runtime.actions = actions;

  // 1) 无目标时拒绝规划（不产生幻影目标）
  await assert.rejects(
    () => handlers.aegis_plan_tasks({ tasksJson: [{ id: 'T1', title: 'x', role: 'discovery-worker' }] }),
    /AEGIS_TARGET_REQUIRED/
  );

  // 2) 空拓扑拒绝规划
  await assert.rejects(
    () => handlers.aegis_plan_tasks({ targetUrl: 'http://127.0.0.1:9', tasksJson: [] }),
    /AEGIS_PLAN_EMPTY/
  );

  // 3) 正常规划
  const plan = await handlers.aegis_plan_tasks({
    targetUrl: 'http://127.0.0.1:9',
    goalSummary: '对本地授权靶场开展服务探测与接口审计',
    tasksJson: [
      { id: 'T1', title: '端口与服务探测', role: 'discovery-worker', dependsOn: [] },
      { id: 'T2', title: '接口越权测试', role: 'discovery-worker', dependsOn: ['T1'] },
      { id: 'T3', title: '独立复核', role: 'verifier', dependsOn: ['T2'] },
    ],
  });
  assert.equal(plan.ok, true);

  // 图真的落库：SQLite 中必须查到 3 个节点，且只有无依赖的 T1 就绪
  const dbPath = path.join(runtime.store.runDir, 'graph.db');
  assert.ok(fs.existsSync(dbPath), '必须生成 graph.db');

  const rows = runtime.store.graphDB.getTasks();
  assert.equal(rows.length, 3, 'graph.db 中必须落 3 个任务节点');
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(byId.T1.status, 'READY', '无依赖任务应就绪');
  assert.equal(byId.T2.status, 'WAITING', '下游任务必须被依赖锁住');
  assert.deepEqual(plan.ready, ['T1']);
  assert.deepEqual(plan.waiting.sort(), ['T2', 'T3']);

  // 依赖关系确实写入 task_dependencies
  const deps = runtime.store.graphDB.db.prepare('SELECT task_id, blocked_by FROM task_dependencies ORDER BY task_id').all();
  assert.deepEqual(deps.map((d) => `${d.task_id}->${d.blocked_by}`), ['T2->T1', 'T3->T2']);

  // 4) 派发：只派发就绪的那一个，绝不能一次吐出全部三个
  const agentFor = (id) => ctx.agents.get(id);
  const dispatch = await handlers.aegis_dispatch_ready({});
  assert.equal(dispatch.ok, true);
  assert.equal(dispatch.dispatched, 1, '首轮只能派发就绪的 T1');
  assert.equal(spawned.length, 1, '必须真的 spawn 出一个工兵子智能体');
  // 成员名 = <归一化角色>-<小写任务号>：Team 内成员名必须唯一且满足 lower-kebab-case。
  // 图节点仍带 discovery-worker 这类细分角色，但工兵已是单一通用 worker（Artex 风格），
  // 所以 spawn 名统一落到 worker-<task>，细分角色只在图/日志里保留可读性。
  assert.equal(spawned[0].name, 'worker-t1', '工兵名由归一化角色 + 任务号组成，保证 Team 内唯一');
  assert.ok(agentFor(spawned[0].id), 'spawn 出的成员必须是真实会话');

  // T1 未拿到 E# 证据，准出必然被驳回 -> 下游不得解锁
  assert.equal(runtime.store.getTask('T1').status, 'REJECTED');
  assert.equal(runtime.store.getTask('T2').status, 'WAITING_DEPS', '上游未过门禁时下游不得就绪');

  const blocked = await handlers.aegis_dispatch_ready({});
  assert.equal(blocked.dispatched, 0, '无就绪任务时不得凭空派发');
});
