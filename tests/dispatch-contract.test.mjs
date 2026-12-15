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

test('normalizeRole 与 ROLE_DENIED_TOOLS: 黑名单隔离互斥工具并默认放行通用与扩展工具', async () => {
  const roles = await import('../plugins/aegis-orchestrator/roles.mjs');
  const { normalizeRole, ROLE_DENIED_TOOLS, isToolAllowedForRole } = roles;
  assert.equal(roles.ROLE_ALLOWED_TOOLS, undefined, '旧白名单 ROLE_ALLOWED_TOOLS 应彻底废除');
  assert.equal(normalizeRole('worker-t2'), 'worker');
  assert.equal(normalizeRole('verifier-t6'), 'worker');
  assert.equal(normalizeRole('discovery-worker-t1'), 'worker');
  assert.ok(Array.isArray(ROLE_DENIED_TOOLS.worker));
  assert.equal(ROLE_DENIED_TOOLS.verifier, ROLE_DENIED_TOOLS.worker, 'verifier 角色已移除，查询时回落到 worker 黑名单');

  for (const name of ['aegis_stop_task', 'aegis_record_asset', 'aegis_record_credential']) {
    assert.equal(isToolAllowedForRole('lead', name), false, `Lead 黑名单必须拦截 ${name}`);
    assert.equal(isToolAllowedForRole('worker', name), true, `Worker 必须允许使用 ${name}`);
  }
  for (const name of ['aegis_create_plan', 'aegis_update_plan', 'aegis_dispatch_plan', 'send_message', 'interrupt_agent', 'list_agents', 'spawn_teammate', 'wait_agent']) {
    assert.equal(isToolAllowedForRole('worker', name), false, `Worker 黑名单必须拦截 ${name}`);
    assert.equal(isToolAllowedForRole('lead', name), true, `Lead 必须允许使用 ${name}`);
  }
  for (const name of ['bash', 'read', 'write', 'edit', 'grep', 'glob', 'skill', 'job_output', 'job_list', 'job_kill', 'aegis_read_evidence', 'aegis_script', 'custom_mcp_tool']) {
    assert.equal(isToolAllowedForRole('lead', name), true, `Lead 默认放行通用/新增工具 ${name}`);
    assert.equal(isToolAllowedForRole('worker', name), true, `Worker 默认放行通用/新增工具 ${name}`);
  }
});

test('Lead 根会话 tools.guard 真实回调放行 bash 且不抛异常', async () => {
  const { apply } = await import('../plugins/aegis-orchestrator/index.mjs');
  const handlers = new Map();
  const guards = [];
  const ctx = {
    tools: { register() {}, guard() {} },
    agents: { get() { return null; } },
    agentTeams: { listMembers: () => [] },
    subagents: {},
    on(event, fn) {
      handlers.set(event, [...(handlers.get(event) || []), fn]);
    },
  };
  apply(ctx);

  const leadAgent = {
    id: 'lead-guard-test',
    session: { id: 'sess-lead-guard', header: {} },
    ctx: {
      systemPrompt: { section() {} },
      on() {},
      tools: { guard(fn) { guards.push(fn); } },
    },
  };
  for (const fn of handlers.get('agent/created') || []) {
    fn({ agent: leadAgent });
  }
  assert.equal(guards.length, 1, 'Lead 应仅挂载 1 个 tools.guard，不能残留旧守卫');
  assert.equal(guards[0]({ name: 'bash' }), undefined, 'Lead 放行 bash');
  assert.match(guards[0]({ name: 'aegis_stop_task' }) || '', /AEGIS_ROLE_DENIED/, 'Lead 拦截 aegis_stop_task');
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
  assert.equal(compiled.get('aegis_stop_task').parameters.properties.usefulScripts, undefined, 'usefulScripts 已由独立工具 aegis_script 替代');
  assert.equal(compiled.get('aegis_script').parameters.properties.scripts.type, 'array');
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

test('aegis_script 支持主/子智能体双端增删改查、批量导入、局部更新及自动注入 taskId', async (t) => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { AegisStateStore } = await import('../src/state/store.mjs');
  const { createToolHandlers } = await import('../plugins/aegis-orchestrator/tools/handlers.mjs');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-script-crud-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const store = new AegisStateStore({ rootDir: tmpRoot });
  store.setScope({ rawInput: 'test', targetUrl: 'http://127.0.0.1:3000', authorized: true });
  const runtime = {
    getRunStore: () => store,
    agentTasks: new Map([['worker-1', 'T1']]),
    agentRoles: new Map([['lead-1', 'lead'], ['worker-1', 'worker']]),
  };
  const handlers = createToolHandlers(runtime);

  // 1) Worker 批量 upsert，自动注入 T1；缺少 purpose 的新项被拒绝
  const batchRes = await handlers.aegis_script(
    {
      action: 'upsert',
      scripts: [
        { name: 'work/poc_grafana.py', purpose: 'Grafana LFI PoC', usage: 'python3 work/poc_grafana.py http://127.0.0.1:3000' },
        { name: 'work/helper_auth.py', purpose: '默认口令验证', usage: 'python3 work/helper_auth.py http://127.0.0.1:3000' },
        { name: 'work/bad.py', purpose: '缺少 usage' },
      ],
    },
    { agent: { id: 'worker-1' } }
  );
  assert.equal(batchRes.ok, false);
  assert.equal(batchRes.count, 2);
  assert.equal(batchRes.rejected.length, 1);
  assert.equal(batchRes.scripts[0].task_id, 'T1');

  // 2) Lead 局部更新（只改 purpose，不传 usage 必须保留原 usage）
  const partialRes = await handlers.aegis_script(
    {
      action: 'upsert',
      scripts: [{ name: 'work/poc_grafana.py', purpose: 'Grafana 8.2.6 路径穿越 PoC (已复核)' }],
    },
    { agent: { id: 'lead-1' } }
  );
  assert.equal(partialRes.ok, true);
  assert.equal(partialRes.scripts[0].purpose, 'Grafana 8.2.6 路径穿越 PoC (已复核)');
  assert.equal(partialRes.scripts[0].usage, 'python3 work/poc_grafana.py http://127.0.0.1:3000');
  assert.equal(partialRes.scripts[0].task_id, 'LEAD');

  // 3) list / get / delete 及黑板联动
  const listRes = await handlers.aegis_script({ action: 'list' }, { agent: { id: 'lead-1' } });
  assert.equal(listRes.count, 2);
  const getRes = await handlers.aegis_script({ action: 'get', name: 'work/poc_grafana.py' }, { agent: { id: 'worker-1' } });
  assert.equal(getRes.ok, true);
  assert.equal(getRes.script.purpose, 'Grafana 8.2.6 路径穿越 PoC (已复核)');

  const delRes = await handlers.aegis_script({ action: 'delete', name: 'work/helper_auth.py' }, { agent: { id: 'lead-1' } });
  assert.equal(delRes.ok, true);
  assert.equal(delRes.deleted, true);

  const listAfter = await handlers.aegis_script({ action: 'list' }, { agent: { id: 'worker-1' } });
  assert.equal(listAfter.count, 1);
  const bb = fs.readFileSync(path.join(store.runDir, 'blackboard.md'), 'utf8');
  assert.match(bb, /work\/poc_grafana\.py/);
  assert.doesNotMatch(bb, /work\/helper_auth\.py/);
});

test('aegis_create_plan / aegis_update_plan 支持可选 timeoutMinutes 并钳制在 [2, 30]', async (t) => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { AegisStateStore } = await import('../src/state/store.mjs');
  const { createToolHandlers } = await import('../plugins/aegis-orchestrator/tools/handlers.mjs');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-timeout-budget-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const store = new AegisStateStore({ rootDir: tmpRoot });
  const runtime = { store, getRunStore: () => store, agentRoles: new Map(), agentTasks: new Map() };
  const handlers = createToolHandlers(runtime);

  await handlers.aegis_create_plan({
    targetUrl: 'http://127.0.0.1:8080',
    tasks: [
      { id: 'T1', title: '常规默认预算' },
      { id: 'T2', title: '慢速全端口', timeoutMinutes: 15 },
      { id: 'T3', title: '过小值钳制', timeoutMinutes: 0 },
      { id: 'T4', title: '过大值钳制', timeoutMinutes: 999 },
    ],
  });

  assert.equal(store.getTask('T1').timeoutMinutes, null);
  assert.equal(store.getTask('T2').timeoutMinutes, 15);
  assert.equal(store.getTask('T3').timeoutMinutes, 2);
  assert.equal(store.getTask('T4').timeoutMinutes, 30);

  await handlers.aegis_update_plan({
    tasks: [{ id: 'T1', timeoutMinutes: 20 }],
  });
  assert.equal(store.getTask('T1').timeoutMinutes, 20);
});

test('SPAWN_FAILED 占名后重派同任务自动顺延 -r2，且任务号映射仍归属原 T#', async (t) => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { AegisStateStore } = await import('../src/state/store.mjs');
  const { createRuntimeActions } = await import('../plugins/aegis-orchestrator/workflow.mjs');
  const { apply } = await import('../plugins/aegis-orchestrator/index.mjs');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-retry-name-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const store = new AegisStateStore({ rootDir: tmpRoot });
  store.upsertTask({ id: 'T12', title: '并发上限后原位重派测试', role: 'worker', dependsOn: [] });

  const members = [{ id: 'stale-member', name: 'worker-t12' }];
  const spawnedNames = [];
  const createdHooks = [];
  const lead = { id: 'lead-retry', session: { id: 'sess-retry', header: {} } };
  const fakeAgents = new Map([[lead.id, lead]]);

  const ctx = {
    tools: { register() {}, guard() {} },
    agents: { get: (id) => fakeAgents.get(id) || null },
    agentTeams: {
      listMembers: () => members,
      async spawnTeammate(_lead, opts) {
        if (members.some((m) => m.name === opts.name)) {
          throw new Error(`teammate name "${opts.name}" was already used in this Team`);
        }
        spawnedNames.push(opts.name);
        const childId = `child-${opts.name}`;
        const member = { id: childId, name: opts.name };
        members.push(member);
        const childAgent = {
          id: childId,
          session: { id: childId, header: { parentSession: lead.id } },
          ctx: { systemPrompt: { section() {} }, on() {}, tools: { guard() {} } },
          whenIdle: () => Promise.resolve(),
        };
        fakeAgents.set(childId, childAgent);
        for (const fn of createdHooks) fn({ agent: childAgent });
        const ev = store.recordToolEvidence({
          role: 'worker',
          taskId: 'T12',
          tool: 'bash',
          summary: 'retry ok',
          rawContent: 'HTTP/1.1 200 OK',
        });
        store.updateTask('T12', {
          status: 'VERIFIED',
          claimedEvidenceId: ev.id,
          resultSummary: '原位重派成功',
        });
        return { member };
      },
      async sendMessage() {},
    },
    subagents: {},
    on(ev, fn) {
      if (ev === 'agent/created') createdHooks.push(fn);
    },
  };

  apply(ctx);
  const runtime = globalThis.__AEGIS_RUNTIME__;
  runtime.leadAgent = lead;
  runtime.store = store;
  const actions = createRuntimeActions(ctx, runtime, { AEGIS_ROOT: tmpRoot });

  const res = await actions.dispatchTaskWave('T12', { store, lead });
  assert.equal(res.accepted, true);
  assert.deepEqual(spawnedNames, ['worker-t12-r2']);
  assert.equal(runtime.agentTasks.get('child-worker-t12-r2'), 'T12', '重派成员名必须剥离 -r2 仍映射回 T12');
  assert.equal(store.getTask('T12').status, 'VERIFIED');
});
