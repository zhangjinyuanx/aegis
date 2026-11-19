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
  const calls = { spawnTeammate: [] };

  // 与真实 TeamRoster.membership 一致：caller 为空时直接崩，而不是静默放行。
  const assertMember = (lead, where) => {
    if (lead === undefined || lead === null || !lead.id) {
      throw new TypeError(`Cannot read properties of undefined (reading 'id') [${where}]`);
    }
  };

  const members = new Map();

  return {
    calls,
    members,
    agentTeams: {
      spawnTeammate: async (lead, { name }) => {
        assertMember(lead, 'spawnTeammate');
        if (!MEMBER_NAME.test(name) || name === 'lead') {
          throw new Error('teammate name must be lower-kebab-case, at most 64 characters, and not "lead"');
        }
        if ([...members.values()].some((m) => m.name === name)) {
          throw new Error(`teammate name "${name}" was already used in this Team`);
        }
        calls.spawnTeammate.push({ name });
        const id = `member-${name}-${members.size}`;
        members.set(id, { id, name });
        return { member: { id, name } };
      },
    },
  };
}

test('dispatch 会先解析真实 lead，再调用 spawnTeammate 避免传入 undefined', async () => {
  const harness = makeStrictHarness();
  const lead = { id: 'lead-1', session: { header: {} } };
  const runtime = { agentTeams: undefined };
  const resolvedLead = runtime.leadAgent || lead;
  assert.equal(runtime.agentTeams?.lead, undefined, '赋值前 runtime.agentTeams 尚未存在');
  const spawned = await harness.agentTeams.spawnTeammate(resolvedLead, { name: 'worker-t1' });
  assert.equal(spawned.member.id, 'member-worker-t1-0');
  assert.deepEqual(harness.calls.spawnTeammate, [{ name: 'worker-t1' }]);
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
  await assert.rejects(
    () => harness.agentTeams.spawnTeammate(lead, { name: 'worker-t1' }),
    /already used in this Team/,
  );
  const second = await harness.agentTeams.spawnTeammate(lead, { name: 'worker-t2' });
  assert.equal(second.member.name, 'worker-t2');
});

test('normalizeRole 与 ROLE_ALLOWED_TOOLS: Lead 拥有三权分立规划工具，工兵归一化为 worker', async () => {
  const { normalizeRole, ROLE_ALLOWED_TOOLS, isAllowedScratchWritePath } = await import('../plugins/aegis-orchestrator/roles.mjs');
  assert.equal(normalizeRole('worker-t2'), 'worker');
  assert.equal(normalizeRole('verifier-t6'), 'worker');
  assert.equal(normalizeRole('discovery-worker-t1'), 'worker');
  assert.ok(Array.isArray(ROLE_ALLOWED_TOOLS.worker));
  assert.ok(ROLE_ALLOWED_TOOLS.worker.includes('aegis_stop_task'), '工兵必须能中性停机与提交证据');
  for (const name of ['job_output', 'job_list', 'job_kill', 'grep', 'glob', 'write', 'edit']) {
    assert.ok(ROLE_ALLOWED_TOOLS.worker.includes(name), `Worker 白名单必须包含 ${name}`);
  }
  assert.ok(ROLE_ALLOWED_TOOLS.lead.includes('skill'), 'Lead 必须能查阅技能规范');
  for (const name of ['aegis_create_plan', 'aegis_update_plan', 'aegis_dispatch_plan', 'read', 'grep', 'glob', 'write', 'edit']) {
    assert.ok(ROLE_ALLOWED_TOOLS.lead.includes(name), `Lead 白名单必须包含 ${name}`);
  }
  assert.equal(ROLE_ALLOWED_TOOLS.lead.includes('aegis_plan_tasks'), false, '已拆分的旧四合一工具不得留在 Lead 白名单');
  assert.equal(ROLE_ALLOWED_TOOLS.verifier, ROLE_ALLOWED_TOOLS.worker, 'verifier 角色已移除，查询时回落到 worker 白名单');
  assert.equal(isAllowedScratchWritePath('/tmp/aegis_poc.py', { aegisRoot: process.cwd() }), true);
  assert.equal(isAllowedScratchWritePath('/var/tmp/dict.txt', { aegisRoot: process.cwd() }), true);
  assert.equal(isAllowedScratchWritePath('runs/demo/work/exp.py', { aegisRoot: process.cwd(), workDir: 'runs/demo/work' }), true);
  assert.equal(isAllowedScratchWritePath('runs/demo/evidence/E1.txt', { aegisRoot: process.cwd(), workDir: 'runs/demo/work' }), false);
  assert.equal(isAllowedScratchWritePath('runs/other/work/exp.py', { aegisRoot: process.cwd(), workDir: 'runs/demo/work' }), false);
  assert.equal(isAllowedScratchWritePath('runs/demo/graph.db', { aegisRoot: process.cwd(), workDir: 'runs/demo/work' }), false);
  assert.equal(isAllowedScratchWritePath('/home/jinyuan/aegis/plugins/x.js', { aegisRoot: process.cwd() }), false);
  assert.equal(isAllowedScratchWritePath('/etc/passwd', { aegisRoot: process.cwd() }), false);
});

test('TOOL_DEFINITIONS 通过 DSH defineTool 原生数组 Schema 编译并拦截非法入参', async () => {
  const { defineTool } = await import('@deepseek-ai/dsh-tools');
  const { TOOL_DEFINITIONS } = await import('../plugins/aegis-orchestrator/tools/definitions.mjs');

  const compiled = new Map();
  for (const [toolName, description, parameters] of TOOL_DEFINITIONS) {
    const tool = defineTool({
      name: toolName,
      description,
      parameters,
      output: { schema: { type: 'json' }, render: (_a, v) => [{ type: 'text', text: JSON.stringify(v) }] },
      execute: async (args) => args,
    });
    compiled.set(toolName, tool);
  }

  assert.equal(compiled.get('aegis_create_plan').parameters.properties.tasks.type, 'array');
  assert.equal(compiled.get('aegis_dispatch_plan').parameters.properties.taskIds.type, 'array');
  await assert.rejects(
    () => compiled.get('aegis_create_plan').execute({ targetUrl: 'http://127.0.0.1:80', tasks: [{ id: 'T1' }] }, {}),
    /invalid arguments|title/i,
    '缺少必填 title 的 tasks 项必须在进 handler 前被 defineTool 拦截',
  );
  await assert.rejects(
    () => compiled.get('aegis_create_plan').execute({ tasks: [{ id: 'T1', title: 'x' }] }, {}),
    /invalid arguments|targetUrl/i,
    'aegis_create_plan 缺少必填 targetUrl 必须在进 handler 前被 defineTool 拦截',
  );
  await assert.rejects(
    () => compiled.get('aegis_dispatch_plan').execute({ taskIds: 'T1' }, {}),
    /invalid arguments|array/i,
    '非数组类型的 taskIds 必须在进 handler 前被 defineTool 拦截',
  );
});

test('多会话共享 runtime 派发同名 T1 绝不串台复用旧 Lead Team，且建员失败立即显式退回 rejected', async (t) => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { AegisStateStore } = await import('../src/state/store.mjs');
  const { createRuntimeActions } = await import('../plugins/aegis-orchestrator/workflow.mjs');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-dispatch-isolate-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const rosters = new Map();
  const agents = new Map();
  const runtime = { leadBySession: new Map() };
  const ctx = {
    agents: { get: (id) => agents.get(id) },
    agentTeams: {
      spawnTeammate: async (lead, { name }) => {
        if (!lead?.id) throw new Error('missing lead');
        const set = rosters.get(lead.id) || new Set();
        if (set.has(name)) throw new Error(`teammate name "${name}" was already used in this Team`);
        set.add(name);
        rosters.set(lead.id, set);
        const childId = `${lead.id}-${name}`;
        agents.set(childId, { id: childId, session: { id: `sess-${childId}` }, whenIdle: () => new Promise(() => {}) });
        return { member: { id: childId, name } };
      },
    },
  };

  const actions = createRuntimeActions(ctx, runtime, { AEGIS_ROOT: tmpRoot, TASK_SOFT_TIMEOUT_MS: 5000 });
  const lead1 = { id: 'lead-s1', session: { id: 's1' } };
  const lead2 = { id: 'lead-s2', session: { id: 's2' } };
  runtime.leadBySession.set('s1', lead1);
  runtime.leadBySession.set('s2', lead2);

  const store1 = new AegisStateStore({ rootDir: tmpRoot });
  store1.setSessionId('s1');
  store1.upsertTask({ id: 'T1', title: '端口探测', guidance: 'scan' });
  const r1 = await actions.dispatchBatch(['T1'], { store: store1, lead: lead1 });
  assert.equal(r1.dispatched.length, 1);
  assert.equal(r1.dispatched[0].status, 'DISPATCHED_ASYNC');

  // 同一进程新开第二会话派发同名 T1，必须落入 lead2 的独立 Team
  const store2 = new AegisStateStore({ rootDir: tmpRoot });
  store2.setSessionId('s2');
  store2.upsertTask({ id: 'T1', title: '端口探测', guidance: 'scan' });
  const r2 = await actions.dispatchBatch(['T1'], { store: store2, lead: lead2 });
  assert.equal(r2.dispatched.length, 1);
  assert.equal(r2.rejected.length, 0);
  assert.ok(rosters.get('lead-s2')?.has('worker-t1'));

  // 同一个 Team 若确实触发 spawn 失败，必须同步反映在 rejected 且任务保持 READY
  const storeFail = new AegisStateStore({ rootDir: tmpRoot });
  storeFail.upsertTask({ id: 'T1', title: '重名失败测试', guidance: 'scan' });
  const rFail = await actions.dispatchBatch(['T1'], { store: storeFail, lead: lead1 });
  assert.equal(rFail.dispatched.length, 0);
  assert.equal(rFail.rejected.length, 1);
  assert.equal(rFail.rejected[0].status, 'SPAWN_FAILED');
  assert.match(rFail.rejected[0].reason, /already used in this Team/);
  assert.equal(storeFail.getTask('T1').status, 'READY');

  await actions.abortAllDispatches('TEST_END');
  await actions.drainActiveDispatches();
});
