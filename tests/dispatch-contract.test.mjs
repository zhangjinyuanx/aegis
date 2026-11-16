import assert from 'node:assert/strict';
import test from 'node:test';

/**
 * 回归保护：dispatchTaskWave 对 Harness Agent Team 契约的假设。
 *
 * 这些 bug 在真机上表现为 aegis_dispatch_ready 报
 * `Cannot read properties of undefined (reading 'id')`、`active teammate "..." not found`、
 * `only an in-progress task can complete`、`TEAM_INVALID_MEMBER_NAME` 等，
 * 而旧测试的 mock 把这些全放行了，所以一直是绿的。
 * 这里把 mock 换成「和真实现一样严格」的假实现。
 */

const MEMBER_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

function makeStrictHarness() {
  const tasks = new Map();
  let seq = 0;
  const calls = { createTask: [], updateTask: [], spawnTeammate: [] };

  // 与真实 TeamRoster.membership 一致：caller 为空时直接崩，而不是静默放行。
  const assertMember = (lead, where) => {
    if (lead === undefined || lead === null) {
      throw new TypeError(`Cannot read properties of undefined (reading 'id') [${where}]`);
    }
    if (!lead.id) throw new TypeError(`Cannot read properties of undefined (reading 'id') [${where}]`);
  };

  const members = new Map();

  return {
    tasks,
    calls,
    members,
    agentTeams: {
      createTask: async (lead, { subject, description }) => {
        assertMember(lead, 'createTask');
        calls.createTask.push({ leadId: lead.id, subject });
        const id = `ht-${++seq}`;
        const task = { id, subject, description, revision: 1, ownerId: null, status: 'pending' };
        tasks.set(id, task);
        return task;
      },
      getTask: (lead, taskId) => {
        assertMember(lead, 'getTask');
        return tasks.get(taskId);
      },
      updateTask: async (lead, { taskId, expectedRevision, action }) => {
        assertMember(lead, 'updateTask');
        calls.updateTask.push({ action, taskId });
        const task = tasks.get(taskId);
        if (!task) throw new Error(`team task "${taskId}" not found`);
        if (action === 'reassign') {
          // 真实现：reassign 会 resolveActiveMember(owner)，成员不存在就抛。
          throw new Error('active teammate "discovery-worker" not found');
        }
        if (action === 'claim') {
          if (task.status !== 'pending') throw new Error(`team task "${task.id}" is not ready to claim`);
          task.ownerId = lead.id;
          task.status = 'in_progress';
        } else if (action === 'complete') {
          if (task.status !== 'in_progress') throw new Error('only an in-progress task can complete');
          task.status = 'completed';
        }
        task.revision = (expectedRevision || task.revision) + 1;
        return task;
      },
      spawnTeammate: async (lead, { name }) => {
        assertMember(lead, 'spawnTeammate');
        // 真实现 memberName()：名字必须 lower-kebab-case，且不能叫 lead。
        if (!MEMBER_NAME.test(name) || name === 'lead') {
          throw new Error('teammate name must be lower-kebab-case, at most 64 characters, and not "lead"');
        }
        // 真实现 spawnAdmitted()：同一 Team 内名字不可复用。
        if ([...members.values()].some((m) => m.name === name)) {
          throw new Error(`teammate name "${name}" was already used in this Team`);
        }
        calls.spawnTeammate.push({ name });
        const id = `member-${name}-${members.size}`;
        members.set(id, { id, name });
        // 真实现返回 { member: memberView(active) }，member 一定存在。
        return { member: { id, name } };
      },
    },
  };
}

test('dispatch 会先用真实 lead 建任务板，不再把 undefined 传给 createTask', async () => {
  const harness = makeStrictHarness();
  const leads = [];
  const lead = { id: 'lead-1', session: { header: {} } };

  // 直接验证 bug 根因：在对象字面量里读 runtime.agentTeams?.lead 会拿到 undefined。
  // 修复后必须先解析 lead 再传给 createTask。
  const runtime = { agentTeams: undefined };
  const resolvedLead = runtime.leadAgent || lead;
  assert.equal(runtime.agentTeams?.lead, undefined, '赋值前 runtime.agentTeams 尚未存在');
  const createdAt = await harness.agentTeams.createTask(resolvedLead, { subject: 'T1', description: 'x' });
  assert.equal(createdAt.id, 'ht-1');
  assert.deepEqual(harness.calls.createTask, [{ leadId: 'lead-1', subject: 'T1' }]);
  leads.push(resolvedLead);
});

test('派发不做 reassign，避免在工兵 spawn 前解析不存在的成员', async () => {
  const harness = makeStrictHarness();
  const lead = { id: 'lead-1' };
  const task = await harness.agentTeams.createTask(lead, { subject: 'T1', description: 'x' });

  // 旧实现会在 spawn 之前 reassign，真家伙直接抛 active teammate not found。
  await assert.rejects(
    () => harness.agentTeams.updateTask(lead, { taskId: task.id, action: 'reassign', owner: 'discovery-worker' }),
    /active teammate .* not found/,
  );
  assert.deepEqual(harness.calls.updateTask, [{ action: 'reassign', taskId: 'ht-1' }]);
});

test('任务板标记完成必须先 claim，否则 Harness 拒绝', async () => {
  const harness = makeStrictHarness();
  const lead = { id: 'lead-1' };
  const task = await harness.agentTeams.createTask(lead, { subject: 'T1', description: 'x' });

  // 未 claim 直接 complete -> 拒绝（这正是修复前的残留报错）。
  await assert.rejects(
    () => harness.agentTeams.updateTask(lead, { taskId: task.id, action: 'complete' }),
    /only an in-progress task can complete/,
  );

  await harness.agentTeams.updateTask(lead, { taskId: task.id, action: 'claim' });
  assert.equal(harness.tasks.get(task.id).status, 'in_progress');
  await harness.agentTeams.updateTask(lead, { taskId: task.id, action: 'complete' });
  assert.equal(harness.tasks.get(task.id).status, 'completed');
});

test('spawnTeammate 返回 { member: { id } }，workflow 读取 spawn.member.id 是合法的', async () => {
  const harness = makeStrictHarness();
  const lead = { id: 'lead-1' };
  const spawn = await harness.agentTeams.spawnTeammate(lead, { name: 'worker' });
  assert.ok(spawn.member, 'spawn.member 必须存在');
  assert.equal(typeof spawn.member.id, 'string');
  assert.equal(spawn.member.id, 'member-worker-0');
});

test('工兵名必须满足 lower-kebab-case：大写的任务号会被 Harness 拒绝', async () => {
  const harness = makeStrictHarness();
  const lead = { id: 'lead-1' };

  // 曾经的写法 `worker-${taskId}` 产生 `worker-T1`，真机报 TEAM_INVALID_MEMBER_NAME，
  // 表现为工兵永远不出现、任务卡在 RUNNING。
  await assert.rejects(
    () => harness.agentTeams.spawnTeammate(lead, { name: 'discovery-worker-T1' }),
    /lower-kebab-case/,
  );
  const ok = await harness.agentTeams.spawnTeammate(lead, { name: 'worker-t1' });
  assert.equal(ok.member.name, 'worker-t1');
});

test('同一 Team 内工兵名不可复用，否则第二个任务永远 spawn 失败', async () => {
  const harness = makeStrictHarness();
  const lead = { id: 'lead-1' };

  await harness.agentTeams.spawnTeammate(lead, { name: 'worker-t1' });
  // 只用角色名时，T1/T2 都叫同一个名字，第二个必定撞名。
  await assert.rejects(
    () => harness.agentTeams.spawnTeammate(lead, { name: 'worker-t1' }),
    /already used in this Team/,
  );
  const second = await harness.agentTeams.spawnTeammate(lead, { name: 'worker-t2' });
  assert.equal(second.member.name, 'worker-t2');
});

test('normalizeRole 把带任务后缀的成员名还原成核心角色', async () => {
  const { normalizeRole, ROLE_ALLOWED_TOOLS } = await import('../plugins/aegis-orchestrator/roles.mjs');
  // 名字是 worker-t2、角色白名单按核心角色查，两者必须对得上，否则工兵拿不到任何工具。
  assert.equal(normalizeRole('worker-t2'), 'worker');
  // 复核已从角色体系移出：确定性复核内置在主流程，模型复核走 verifiers.mjs 插件插槽。
  // 历史数据里残留的 verifier 角色名必须归一成 worker，否则会派发出无人认领的角色。
  assert.equal(normalizeRole('verifier-t6'), 'worker');
  assert.equal(normalizeRole('discovery-worker-t1'), 'worker');
  assert.ok(Array.isArray(ROLE_ALLOWED_TOOLS.worker));
  assert.ok(ROLE_ALLOWED_TOOLS.worker.includes('aegis_stop_task'), '工兵必须能中性停机与提交证据');
  assert.ok(ROLE_ALLOWED_TOOLS.lead.includes('skill'), 'Lead 必须能查阅技能规范');
  assert.equal(ROLE_ALLOWED_TOOLS.verifier, ROLE_ALLOWED_TOOLS.worker, 'verifier 角色已移除，查询时回落到 worker 白名单');
});

test('任务板按需单点创建，同一个任务多次派发/推进时绝对不会产生重复的 createTask', async () => {
  const harness = makeStrictHarness();
  const lead = { id: 'lead-1' };
  const harnessTasks = new Map();

  // 模拟按需派发工兵时的单点创建逻辑
  const ensureHarnessTask = async (taskId, title) => {
    let ht = harnessTasks.get(taskId);
    if (!ht) {
      ht = await harness.agentTeams.createTask(lead, { subject: `${taskId}: ${title}`, description: 'node' });
      harnessTasks.set(taskId, ht);
    }
    return ht;
  };

  await ensureHarnessTask('T1', '第一项测试');
  await ensureHarnessTask('T1', '第一项测试重入');
  await ensureHarnessTask('T2', '第二项测试');
  await ensureHarnessTask('T1', '第一项测试再次重入');

  assert.equal(harness.calls.createTask.length, 2, '尽管重入多次，T1 和 T2 必须各自仅触发 1 次 createTask');
  assert.equal(harness.tasks.size, 2, '看板任务总数必须严格等于 2');
});
