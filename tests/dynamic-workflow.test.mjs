import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRuntimeActions } from '../plugins/aegis-orchestrator/workflow.mjs';
import { AegisStateStore } from '../src/state/store.mjs';

function createMockHarnessContext() {
  const agents = new Map();
  const tasks = new Map();
  let taskSeq = 0;

  return {
    tasks,
    agents: {
      create: async ({ sessionId }) => {
        const agent = {
          id: sessionId || 'lead-agent',
          followup: () => {},
          whenIdle: async () => {},
        };
        agents.set(agent.id, agent);
        return { agent };
      },
      get: (id) => agents.get(id) || { id, whenIdle: async () => {} },
    },
    agentTeams: {
      createTask: async (lead, { subject, description, blockedBy = [] }) => {
        const id = `ht-${++taskSeq}`;
        const task = { id, subject, description, blockedBy, revision: 1, owner: null, status: 'pending' };
        tasks.set(id, task);
        return task;
      },
      getTask: (lead, taskId) => tasks.get(taskId),
      updateTask: async (lead, { taskId, expectedRevision, action, owner }) => {
        const task = tasks.get(taskId);
        if (task) {
          task.revision = (expectedRevision || task.revision) + 1;
          if (action === 'reassign') task.owner = owner;
          if (action === 'complete') task.status = 'completed';
        }
        return task;
      },
      spawnTeammate: async (lead, { name, prompt }) => {
        const memberId = `member-${name}-${Date.now()}`;
        const agent = { id: memberId, whenIdle: async () => {} };
        agents.set(memberId, agent);
        // 模拟真实工兵：领受意图后落盘一条 E# 实证
        if (globalThis.__AEGIS_TEST_SPAWN_HOOK__) {
          await globalThis.__AEGIS_TEST_SPAWN_HOOK__({ name, prompt, agent });
        }
        return { member: { id: memberId, name } };
      },
    },
    get: (key) => {
      if (key === 'workspaceRegistry') {
        return { resolveByPath: async () => ({ attachSession: async () => {} }) };
      }
      return null;
    },
  };
}

test('Dynamic Workflow: Mock lab execution with SQLite dual-graph and blackboard projection', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-workflow-test-'));
  t.after(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {}
  });

  const store = new AegisStateStore({ rootDir: tmpRoot });
  store.setScope({ targetUrl: 'http://127.0.0.1:18080', authorized: true });

  const runtime = {
    store,
    rootDir: tmpRoot,
    acceptedTaskIds: new Set(),
    assistantReplies: new Map(),
    toolHandlers: {
      aegis_http_inspect: async ({ path, taskId }) => {
        store.recordToolEvidence({
          role: 'discovery-worker',
          taskId,
          tool: 'aegis_http_inspect',
          summary: `HTTP GET ${path} 200 OK`,
          rawContent: '{"orderId": 2001, "private": true}',
        });
      },
      aegis_log_inspect: async ({ taskId }) => {
        store.recordToolEvidence({
          role: 'log-worker',
          taskId,
          tool: 'aegis_log_inspect',
          summary: 'Log inspect output',
          rawContent: 'GET /api/orders/2001 200 OK',
        });
      },
      aegis_verify_claim: async ({ evidenceId, taskId }) => {
        store.recordToolEvidence({
          role: 'verifier',
          taskId,
          tool: 'aegis_verify_claim',
          summary: `Verify ${evidenceId} pass`,
          rawContent: 'Replay: 200 OK',
          metadata: { accepted: true },
        });
        // 复核必须给出结论：产品侧只认真实返回值，不再预置"已通过"
        return { verified: true, accepted: true, reason: '独立重放通过', evidenceId };
      },
    },
  };

  // 模拟工兵真实产出：按任务编号落盘一条 E# 证据并显式认领完成
  globalThis.__AEGIS_TEST_SPAWN_HOOK__ = async ({ prompt }) => {
    const taskId = prompt[0].text.match(/\[T\d+\]/)?.[0].slice(1, -1);
    if (taskId) {
      const ev = store.recordToolEvidence({
        role: 'worker',
        taskId,
        tool: 'aegis_exec',
        summary: `${taskId} 取证输出`,
        rawContent: `observed ${taskId} raw output`,
      });
      store.updateTask(taskId, { claimedEvidenceId: ev.id, claimExplanation: `${taskId} 探透完成` });
    }
  };
  t.after(() => { delete globalThis.__AEGIS_TEST_SPAWN_HOOK__; });

  const mockCtx = createMockHarnessContext();
  const actions = createRuntimeActions(mockCtx, runtime, { AEGIS_ROOT: tmpRoot });

  // 无任务图时拒绝派发或收口：调度器不自行编造任务拓扑
  assert.equal(actions.settleRunIfComplete(store, { finalize: true }), false, '双图为空时不得误标收口');
  await assert.rejects(() => actions.dispatchTaskWave('T1'), /不存在于双图中/);

  // 由 Lead 侧规划写入 SQLite 双图 (唯一真相源)
  store.upsertTask({ id: 'T1', title: '探测目标开放服务与首页响应', role: 'discovery-worker', dependsOn: [] });
  store.upsertTask({ id: 'T2', title: '审计入侵访问日志', role: 'log-worker', dependsOn: [] });
  store.upsertTask({ id: 'T3', title: '独立复核上游证据', role: 'verifier', dependsOn: ['T1', 'T2'] });
  store.graphDB._resolveDependencies();

  // 第 1 波：并发执行就绪节点 T1、T2；第 2 波：依赖满足后派发 T3，最终收口
  await Promise.all([actions.dispatchTaskWave('T1'), actions.dispatchTaskWave('T2')]);
  assert.equal(store.getTask('T3').status, 'READY', '上游全部 VERIFIED 后下游必须自动解锁为 READY');
  await actions.dispatchTaskWave('T3');
  assert.equal(actions.settleRunIfComplete(store, { finalize: true }), true);

  assert.equal(store.state.status, 'COMPLETED', `工作流应当完整推进到 COMPLETED, 实际 ${store.state.status} / ${store.state.statusDetail || ''}`);

  // 验证 SQLite 双图引擎中任务与依赖状态
  const tasksInDb = store.graphDB.getTasks();
  assert.equal(tasksInDb.length, 3, 'SQLite graph.db 中必须只注册 Lead 规划的 3 个任务（调度器不得自行补任务）');
  for (const t of tasksInDb) {
    assert.equal(t.status, 'VERIFIED', `任务 ${t.id} 应当最终闭环为 VERIFIED`);
  }
  assert.equal(mockCtx.tasks.size, 3, 'Harness 任务板的任务数量必须精准与双图任务一致 (3 个)，按需挂载不得重复创建');

  // 验证 blackboard.md 和 graph.db 实体
  const bbPath = path.join(store.runDir, 'blackboard.md');
  assert.ok(fs.existsSync(bbPath), '必须生成 blackboard.md');
  const bbContent = fs.readFileSync(bbPath, 'utf8');
  assert.ok(bbContent.includes('战场全局态势看板'));

  // 验证终审报告
  const reportPath = path.join(store.runDir, 'report.md');
  assert.ok(fs.existsSync(reportPath), '必须生成 report.md');
});

test('Dynamic Workflow: dispatchTaskWave is graph-authoritative and never fabricates a task topology', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-workflow-graph-first-'));
  t.after(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {}
  });

  const store = new AegisStateStore({ rootDir: tmpRoot });
  const runtime = { store, rootDir: tmpRoot, acceptedTaskIds: new Set(), assistantReplies: new Map(), toolHandlers: {} };
  const actions = createRuntimeActions(createMockHarnessContext(), runtime, { AEGIS_ROOT: tmpRoot });

  // 图中无任务 -> 拒绝派发且不得创建任何任务节点
  const customGoal = '对 http://192.168.98.130 开展全端口扫描与漏洞识别';
  store.setScope({ rawInput: customGoal, targetUrl: customGoal, authorized: true });
  await assert.rejects(() => actions.dispatchTaskWave('T1'), /不存在于双图中/);
  assert.equal(store.state.tasks.length, 0, '调度器严禁自行编造任务拓扑');
  assert.equal(store.state.scope.targetUrl, customGoal, '演练意图应直接完整记录为用户输入');

  // 由 Lead 规划后才可运行；无实证退出落入 UNVERIFIED，不得解锁 T2 或凭空补出 T3
  store.upsertTask({ id: 'T1', title: '全端口与服务指纹探测', role: 'discovery-worker', dependsOn: [] });
  store.upsertTask({ id: 'T2', title: '针对已发现服务开展漏洞攻坚', role: 'aegis-pentest', dependsOn: ['T1'] });
  store.graphDB._resolveDependencies();

  const t1Before = store.getTask('T1');
  const t2 = store.getTask('T2');
  assert.equal(t1Before.role, 'discovery-worker');
  assert.deepEqual(t1Before.dependsOn, []);
  assert.equal(t2.role, 'aegis-pentest');
  assert.deepEqual(t2.dependsOn, ['T1']);
  assert.equal(store.getTask('T3'), null, '严禁自动补出未被规划的任务');

  const wave1 = await actions.dispatchTaskWave('T1');
  assert.equal(wave1.accepted, false);
  assert.equal(store.getTask('T1').status, 'UNVERIFIED');
  assert.equal(store.getTask('T2').status, 'WAITING_DEPS');
  assert.equal(store.getTask('T3'), null, '调度过程不得自行扩展未规划节点');
});

test('Dynamic Workflow: Worker timeout/wrapup triggers settleWrapUpPrompt and projects blackboard.md', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-wrapup-test-'));
  t.after(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {}
  });

  const store = new AegisStateStore({ rootDir: tmpRoot });
  store.setScope({ targetUrl: 'http://127.0.0.1:18080', authorized: true });

  const wrapupMessages = [];
  const ctx = createMockHarnessContext();

  // 重写 spawnTeammate，让 Worker agent 记录 followup 消息
  const originalSpawn = ctx.agentTeams.spawnTeammate;
  ctx.agentTeams.spawnTeammate = async (lead, { name, prompt }) => {
    const res = await originalSpawn(lead, { name, prompt });
    const agent = ctx.agents.get(res.member.id);
    agent.followup = (msg) => {
      wrapupMessages.push({ role: name, msg });
      // 收尾提示词生效后，工兵补齐本任务证据并显式认领
      const taskId = wrapupMessages.length && store.state.tasks.find((tk) => tk.status === 'RUNNING')?.id;
      if (taskId) {
        const ev = store.recordToolEvidence({
          role: name,
          taskId,
          tool: 'aegis_exec',
          summary: `${taskId} 收尾取证输出`,
          rawContent: `observed ${taskId} raw output after wrapup`,
        });
        store.updateTask(taskId, { claimedEvidenceId: ev.id, claimExplanation: `${taskId} 收尾补齐实证` });
      }
    };
    return res;
  };

  const runtime = {
    store,
    rootDir: tmpRoot,
    acceptedTaskIds: new Set(),
    assistantReplies: new Map(),
    toolHandlers: {
      aegis_http_inspect: async ({ path: p, taskId }) => {
        store.recordToolEvidence({
          role: 'worker',
          taskId,
          tool: 'aegis_http_inspect',
          summary: `GET ${p} 200 OK`,
          rawContent: '{"orderId": 2001, "admin": true}',
        });
      },
      aegis_log_inspect: async ({ taskId }) => {
        store.recordToolEvidence({
          role: 'worker',
          taskId,
          tool: 'aegis_log_inspect',
          summary: 'Log inspect',
          rawContent: 'GET /api/orders/2001 200 OK',
        });
      },
      aegis_verify_claim: async ({ evidenceId, taskId }) => {
        store.recordToolEvidence({
          role: 'verifier',
          taskId,
          tool: 'aegis_verify_claim',
          summary: `Verify ${evidenceId} OK`,
          rawContent: 'HTTP 200 OK match confirmed',
        });
        return { verified: true, accepted: true, reason: '独立重放通过', evidenceId };
      },
    },
  };

  const actions = createRuntimeActions(ctx, runtime, {
    AEGIS_ROOT: tmpRoot,
    TASK_SOFT_TIMEOUT_MS: 10,
    TASK_WRAPUP_GRACE_MS: 30,
  });

  // 工兵首轮空手返回 -> 触发收尾注入；收尾后落盘证据以通过准出验收
  globalThis.__AEGIS_TEST_SPAWN_HOOK__ = async () => {};
  t.after(() => { delete globalThis.__AEGIS_TEST_SPAWN_HOOK__; });

  store.upsertTask({ id: 'T1', title: '探测目标首页 HTTP 响应', role: 'discovery-worker', dependsOn: [] });
  store.graphDB._resolveDependencies();

  await actions.dispatchTaskWave('T1');
  assert.equal(actions.settleRunIfComplete(store, { finalize: true }), true);

  assert.equal(store.state.status, 'COMPLETED', `实际状态 ${store.state.status}`);
  // 确认收尾提示词至少被调用注入过
  assert.ok(wrapupMessages.length > 0, '必须触发 settleWrapUpPrompt 收尾注入');
  const firstWrapup = wrapupMessages[0].msg.content[0].text;
  assert.ok(firstWrapup.includes('收尾') || firstWrapup.includes('耗尽') || firstWrapup.includes('aegis_record_asset'));

  // 确认 blackboard.md 在磁盘已成功投影
  const bbPath = path.join(store.runDir, 'blackboard.md');
  assert.ok(fs.existsSync(bbPath), '必须生成 blackboard.md 态势投影');
  const bbContent = fs.readFileSync(bbPath, 'utf8');
  assert.ok(bbContent.includes('战场全局态势看板') || bbContent.includes('Battlefield Blackboard'));
});

test('Dynamic Workflow: Preemptive interrupt unblocks stuck worker and awaits aegis_stop_task claim', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-interrupt-test-'));
  t.after(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {}
  });

  const store = new AegisStateStore({ rootDir: tmpRoot });
  store.setScope({ targetUrl: 'http://127.0.0.1:18080', authorized: true });

  const ctx = createMockHarnessContext();
  let interruptCalledWith = null;

  ctx.agentTeams.interrupt = async (lead, targetName) => {
    interruptCalledWith = targetName;
  };

  const originalSpawn = ctx.agentTeams.spawnTeammate;
  ctx.agentTeams.spawnTeammate = async (lead, { name, prompt }) => {
    const res = await originalSpawn(lead, { name, prompt });
    const agent = ctx.agents.get(res.member.id);

    // 模拟工兵卡在耗时命令中：whenIdle 永远挂起
    let idleResolve;
    agent.whenIdle = () => new Promise((resolve) => { idleResolve = resolve; });

    // 收到收尾 followup 消息后，工兵自报完成
    agent.followup = async (msg) => {
      // 产生一条实证并显式自报
      const ev = store.recordToolEvidence({
        role: name,
        taskId: 'T1',
        tool: 'bash',
        summary: '探测到敏感文件 /backup.zip',
        rawContent: 'HTTP 200 OK Content-Length: 1048576',
      });
      store.updateTask('T1', {
        claimedEvidenceId: ev.id,
        claimExplanation: '成功自报核心实证',
      });
      if (idleResolve) idleResolve();
    };

    return res;
  };

  const runtime = {
    store,
    rootDir: tmpRoot,
    acceptedTaskIds: new Set(),
    assistantReplies: new Map(),
    toolHandlers: {},
  };

  const actions = createRuntimeActions(ctx, runtime, {
    AEGIS_ROOT: tmpRoot,
    TASK_SOFT_TIMEOUT_MS: 15, // 15ms 快速触发软超时
    TASK_WRAPUP_GRACE_MS: 100,
  });

  store.upsertTask({ id: 'T1', title: '执行耗时探测并自报战果', role: 'discovery-worker', dependsOn: [] });
  store.graphDB._resolveDependencies();

  await actions.dispatchTaskWave('T1');
  assert.equal(actions.settleRunIfComplete(store, { finalize: true }), true);

  assert.equal(store.state.status, 'COMPLETED');
  assert.equal(interruptCalledWith, 'worker-t1', '必须在超时后立即对工兵发起抢占式打断');
  const t1 = store.getTask('T1');
  assert.equal(t1.status, 'VERIFIED', '工兵自报后任务必须通过准出核验');
  assert.equal(t1.claimedEvidenceId, 'E1', '准出必须精确对齐工兵认领的实证 E1');
});



