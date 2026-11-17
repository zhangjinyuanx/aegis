import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Context } from '@deepseek-ai/cordis';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { apply as applyOrchestrator } from '../plugins/aegis-orchestrator/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AEGIS_ROOT = path.resolve(__dirname, '..');

function makeAgentCtx() {
  const actx = new Context();
  actx.systemPrompt = { section: () => {} };
  actx.tools = { guard: () => {} };
  return actx;
}

test('Run Lifecycle & ID-based Query: 0 boot dirs, no path bloat in context, DB-backed aegis_read_evidence & F# parity', async (t) => {
  delete globalThis.__AEGIS_RUNTIME__;
  const ctx = new Context();
  const createdRunDirs = [];
  const registeredTools = new Map();
  const agents = new Map();
  const sentMessages = [];
  const spawnPrompts = new Map();
  let seq = 0;
  const rootSessId = `root-sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  ctx.tools = {
    register: (tool) => registeredTools.set(tool.name, tool),
    guard: () => {},
  };
  ctx.skills = { register: () => {} };
  ctx.agents = {
    get: (id) => agents.get(id) || [...agents.values()].find((a) => a.session?.id === id),
    create: async () => ({ agent: agents.get('lead-agent-id') }),
  };
  ctx.subagents = null;
  ctx.agentTeams = {
    listMembers: () => [...agents.values()]
      .filter((a) => a.id.startsWith('worker-'))
      .map((a) => ({ id: a.id, name: a.id.replace(/^worker-/, '') })),
    createTask: async (_lead, { subject }) => ({ id: `ht-${++seq}`, subject, revision: 1, status: 'pending' }),
    getTask: () => ({ status: 'in_progress', revision: 1 }),
    updateTask: async () => ({ status: 'completed', revision: 2 }),
    spawnTeammate: async (_lead, { name, prompt }) => {
      spawnPrompts.set(name, prompt?.[0]?.text || '');
      const workerSession = { id: `worker-sess-${seq}`, header: { parentSession: rootSessId } };
      let resolveIdle;
      const idlePromise = new Promise((r) => { resolveIdle = r; });
      const worker = {
        id: `worker-${name}`,
        session: workerSession,
        ctx: makeAgentCtx(),
        followup: () => {},
        whenIdle: () => idlePromise,
        finish: () => resolveIdle?.(),
      };
      agents.set(worker.id, worker);
      await ctx.parallel('agent/created', { agent: worker });
      return { member: { id: worker.id, name } };
    },
    sendMessage: async (_caller, req) => {
      sentMessages.push(req);
      return { messageId: `msg-${++seq}`, status: 'accepted' };
    },
  };

  applyOrchestrator(ctx);
  const runtime = globalThis.__AEGIS_RUNTIME__;
  t.after(async () => {
    try { await runtime.actions?.abortAllDispatches?.('TEST_CLEANUP'); } catch {}
    try { await runtime.actions?.drainActiveDispatches?.(); } catch {}
    for (const s of runtime.runsBySession?.values?.() || []) {
      try { s.close?.(); } catch {}
    }
    for (const d of createdRunDirs) {
      try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
    }
  });

  // 1. 启动后 runtime.store 必须为 null（未发首轮 user 消息前绝不建目录）
  assert.equal(runtime.store, null, '插件加载阶段 runtime.store 必须为 null');

  // 2. 构建 Lead Agent (Root Session) 并验证仅真实 user pre-step 才建 Run
  const leadSession = { id: rootSessId, header: {} };
  const lead = {
    id: 'lead-agent-id',
    session: leadSession,
    ctx: makeAgentCtx(),
    followup: () => {},
    whenIdle: async () => {},
  };
  agents.set(lead.id, lead);
  await ctx.parallel('agent/created', { agent: lead });
  assert.equal(runtime.store, null, '仅打开空会话尚无用户消息时不得建库');

  // 触发非 user 消息 (例如 system/plugin) 不得建 Run
  const emptyDecision = await lead.ctx.waterfall(
    'agent/pre-step',
    { messages: [], signal: new AbortController().signal },
    () => Promise.resolve({ kind: 'enter', messages: [] })
  );
  assert.equal(emptyDecision.kind, 'enter');
  assert.equal(runtime.store, null, '无 user 消息的 pre-step 不得建库');

  // 触发第 1 轮真实用户消息 (source.kind === 'user') -> 创建唯一 Run 并注入路径上下文
  const firstUserMsg = createUserMessage({
    content: [{ type: 'text', text: '测试目标 127.0.0.1:8080' }],
    source: { kind: 'user' },
  });
  const turn1Decision = await lead.ctx.waterfall(
    'agent/pre-step',
    { messages: [firstUserMsg], signal: new AbortController().signal },
    () => Promise.resolve({ kind: 'enter', messages: [firstUserMsg] })
  );
  assert.ok(runtime.store, 'Root 首条 user 消息到达 pre-step 后必须创建唯一 Run');
  const store = runtime.store;
  createdRunDirs.push(store.runDir);

  assert.ok(fs.existsSync(path.join(store.runDir, 'blackboard.md')), '建 Run 当刻必须生成初始 blackboard.md');
  assert.ok(fs.existsSync(path.join(store.runDir, 'session.link')), '建 Run 当刻必须生成 session.link');
  assert.ok(fs.existsSync(path.join(store.runDir, 'graph.db')), '必须存在单一真相源 graph.db');
  assert.ok(!fs.existsSync(path.join(store.runDir, 'state.json')), '不再写入冗余 state.json');
  assert.ok(!fs.existsSync(path.join(store.runDir, 'blackboard.jsonl')), '不再生成冗余的 blackboard.jsonl');
  const contextText = turn1Decision.messages.map((m) => (m.content || []).map((c) => c.text).join('\n')).join('\n');
  assert.ok(!contextText.includes(`runs/${store.runId}/blackboard.md`), '不再把 blackboardPath 塞进上下文');
  assert.ok(!contextText.includes(`runs/${store.runId}/evidence/`), '不再把 evidenceDir 塞进上下文');

  // 保留 transcript.jsonl：主从事件写入同一份 transcript.jsonl，且 session.link 锁定 Root
  ctx.emit('session/event', leadSession, { type: 'user/message', data: firstUserMsg });
  const trFile = path.join(store.runDir, 'transcript.jsonl');
  assert.ok(fs.existsSync(trFile), '必须保留写入 transcript.jsonl');

  // 3. 连续多波调用 create / update / dispatch 均复用同一个 runId，绝不新建第二个目录
  const plan1 = await runtime.toolHandlers.aegis_create_plan({
    targetUrl: 'http://127.0.0.1:8080',
    tasks: [{ id: 'T1', title: '端口服务确认', role: 'worker', dependsOn: [] }],
  }, { agent: lead });
  assert.equal(plan1.runId, store.runId);
  await runtime.toolHandlers.aegis_dispatch_plan({ taskIds: ['T1'] }, { agent: lead });
  await new Promise((r) => setImmediate(r));

  const worker = [...agents.values()].find((a) => a.id.startsWith('worker-'));
  assert.ok(worker, 'T1 工兵必须已启动');

  // 子工兵会话消息进入 transcript.jsonl，但不得覆盖 Root 的 session.link
  ctx.emit('session/event', worker.session, {
    type: 'assistant/message',
    data: { message: { content: [{ type: 'text', text: '准备测试' }] } },
  });
  const linkContent = fs.readFileSync(path.join(store.runDir, 'session.link'), 'utf8');
  assert.ok(linkContent.includes(`sessionId: ${rootSessId}`), 'session.link 不得被子工兵 sessionId 覆盖');
  const trLines = fs.readFileSync(trFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(trLines.some((l) => l.sessionId === worker.session.id), 'transcript.jsonl 必须保留子工兵真实 sessionId 记录');

  // 子工兵执行 bash 自动采集证据 -> 再调用 aegis_stop_task(INTERRUPTED)
  await ctx.waterfall(
    'tools/post-execute',
    { name: 'bash', arguments: { command: 'nc -vn -w 2 127.0.0.1 8080' }, agent: worker },
    { isError: false, value: { stdout: { text: 'Connection refused' } } },
    () => Promise.resolve({ kind: 'accept' })
  );
  const stopRes = await runtime.toolHandlers.aegis_stop_task({
    taskId: 'T1',
    status: 'INTERRUPTED',
    evidenceId: 'E1',
    summary: '首次连接被拒绝，但超时前未完成窗口重连验证',
    hypothesis: '窗口开放期可能仅持续数秒，需高频轮询复测',
  }, { agent: worker });
  assert.equal(stopRes.ok, true);

  await runtime.actions.drainActiveDispatches();

  // 4. 断言发给 Lead 的完整战报邮件 & blackboard.md 只传递编号与摘要，不泄路径
  assert.equal(sentMessages.length, 1);
  const mailText = sentMessages[0].content[0].text;
  assert.match(mailText, /停机形态:.*INTERRUPTED/);
  assert.match(mailText, /工兵总结: 首次连接被拒绝，但超时前未完成窗口重连验证/);
  assert.match(mailText, /尝试步骤与实证编号/);
  assert.match(mailText, /\[E1\] .*8080/);
  assert.ok(!mailText.includes(`runs/${store.runId}/evidence/E1-bash.log`), '战报不得拼入实证文件路径');
  assert.ok(!mailText.includes(`runs/${store.runId}/blackboard.md`), '战报不得拼入黑板文件路径');

  const bbContent = fs.readFileSync(path.join(store.runDir, 'blackboard.md'), 'utf8');
  assert.match(bbContent, /\*\*\[T1\]\*\*.*\*\*\[UNVERIFIED\]\*\*/);
  assert.equal(runtime.store.getTask('T1').status, 'UNVERIFIED');

  // 5. Lead 与 Worker 均可通过 aegis_read_evidence 按编号直接查 E# / T# / O# / H# / R# / BLACKBOARD
  const evRead = await runtime.toolHandlers.aegis_read_evidence({ id: 'E1', offset: -1, limit: 5 }, { agent: worker });
  assert.equal(evRead.ok, true);
  assert.match(evRead.content, /Connection refused/);

  const evFiltered = await runtime.toolHandlers.aegis_read_evidence({ id: 'E1', query: 'refused' }, { agent: lead });
  assert.equal(evFiltered.ok, true);
  assert.equal(evFiltered.matchedLines, 1);
  assert.match(evFiltered.content, /^\d+: Connection refused$/);

  const evList = await runtime.toolHandlers.aegis_read_evidence({ id: 'E' }, { agent: lead });
  assert.equal(evList.ok, true);
  assert.equal(evList.category, 'E');
  assert.equal(evList.items.length, 1);
  assert.equal(evList.items[0].filePath, undefined, 'E 清单不得暴露磁盘路径');

  const taskRead = await runtime.toolHandlers.aegis_read_evidence({ id: 'T1' }, { agent: lead });
  assert.equal(taskRead.ok, true);
  assert.equal(taskRead.evidenceCount, 1);
  assert.equal(taskRead.evidence[0].id, 'E1');

  await runtime.toolHandlers.aegis_record_asset({ host: '127.0.0.1', port: 8080, service: 'http' }, { agent: worker });
  await runtime.toolHandlers.aegis_record_credential({ username: 'admin', password: 'secret', usableOn: 'http' }, { agent: worker });
  const assetList = await runtime.toolHandlers.aegis_read_evidence({ id: 'A', query: '8080' }, { agent: lead });
  assert.equal(assetList.ok, true);
  assert.equal(assetList.count, 1);
  const credList = await runtime.toolHandlers.aegis_read_evidence({ id: 'C' }, { agent: lead });
  assert.equal(credList.ok, true);
  assert.equal(credList.count, 1);
  const credItem = await runtime.toolHandlers.aegis_read_evidence({ id: 'CRED-1' }, { agent: worker });
  assert.equal(credItem.ok, true);
  assert.equal(credItem.item.username, 'admin');

  const revPage = await runtime.toolHandlers.aegis_read_evidence({ id: 'R', limit: 1, offset: -1 }, { agent: lead });
  assert.equal(revPage.ok, true);
  assert.equal(revPage.returned, 1);
  assert.equal(revPage.total, 1, '单次停机仅应写 1 条 ACCEPTANCE 审查，不得生成双份重复 R#');

  const hypList = await runtime.toolHandlers.aegis_read_evidence({ id: 'H' }, { agent: lead });
  assert.equal(hypList.ok, true);
  assert.equal(hypList.count, 1);
  const hypItem = await runtime.toolHandlers.aegis_read_evidence({ id: 'H1' }, { agent: worker });
  assert.equal(hypItem.ok, true);
  assert.match(hypItem.item.text, /窗口开放期/);

  const obsItem = await runtime.toolHandlers.aegis_read_evidence({ id: 'O1' }, { agent: lead });
  assert.equal(obsItem.ok, true);
  const revItem = await runtime.toolHandlers.aegis_read_evidence({ id: 'R1' }, { agent: lead });
  assert.equal(revItem.ok, true);

  const bbRead = await runtime.toolHandlers.aegis_read_evidence({ id: 'BLACKBOARD' }, { agent: worker });
  assert.equal(bbRead.ok, true);
  assert.match(bbRead.content, /黑板附加记录: 观测 O\(1\) \| 假设 H\(1\) \| 门禁审查 R\(\d+\)/);

  // 第 2 次增量扩图 T2：通过 aegis_update_plan 扩图并保留首次 scope.rawInput 不被覆盖
  const initialGoal = store.state.scope.rawInput;
  const plan2 = await runtime.toolHandlers.aegis_update_plan({
    tasks: [{ id: 'T2', title: '窗口期复测', role: 'worker', dependsOn: ['T1'] }],
  }, { agent: lead });
  assert.equal(plan2.runId, store.runId, '第 2 次规划不得新建 runId');
  assert.equal(store.state.scope.rawInput, initialGoal, '增量扩图绝不得覆写首次建图设定的 scope.rawInput');
  assert.deepEqual(plan2.waiting, ['T2'], '上游处于 UNVERIFIED 时下游 T2 必须保持 WAITING_DEPS 不解锁');

  // 主控自跑 bash -> 必须独立记入 role=lead, taskId=LEAD，可通过 aegis_read_evidence({ id: "LEAD" }) 查阅
  await ctx.waterfall(
    'tools/post-execute',
    { name: 'bash', arguments: { command: 'cat > /tmp/sh_final.py <<EOF\nprint("ok")\nEOF' }, agent: lead },
    { isError: false, value: { stdout: { text: 'wrote /tmp/sh_final.py' } } },
    () => Promise.resolve({ kind: 'accept' })
  );
  const leadRead = await runtime.toolHandlers.aegis_read_evidence({ id: 'LEAD' }, { agent: lead });
  assert.equal(leadRead.ok, true);
  assert.equal(leadRead.evidenceCount, 1);
  assert.equal(leadRead.evidence[0].id, 'E2');
  const bbWithLead = fs.readFileSync(path.join(store.runDir, 'blackboard.md'), 'utf8');
  assert.match(bbWithLead, /\*\*\[LEAD\]\*\*.*\[E2\]/);

  // 禁止重跑 UNVERIFIED 历史节点 T1；主控在单次 aegis_update_plan 内新建 T1B 并改绑 T2 依赖为 T1B，再显式派发 T1B
  await runtime.toolHandlers.aegis_update_plan({
    tasks: [
      { id: 'T1B', title: '换用高并发窗口探针连通 8080', role: 'worker', dependsOn: [] },
      { id: 'T2', dependsOn: ['T1B'] },
    ],
  }, { agent: lead });
  await runtime.toolHandlers.aegis_dispatch_plan({
    taskIds: ['T1B'],
  }, { agent: lead });
  await new Promise((r) => setImmediate(r));
  const t1bWorker = agents.get('worker-worker-t1b');
  assert.ok(t1bWorker);
  await ctx.waterfall(
    'tools/post-execute',
    { name: 'bash', arguments: { command: 'nc -vn -w 2 127.0.0.1 8080' }, agent: t1bWorker },
    { isError: false, value: { stdout: { text: '8080 OPEN' } } },
    () => Promise.resolve({ kind: 'accept' })
  );
  await runtime.toolHandlers.aegis_stop_task({
    taskId: 'T1B',
    status: 'COMPLETED',
    evidenceId: 'E3',
    explanation: 'nc 探测 8080 端口连通性',
    summary: 'E3 证实 8080 端口开放',
  }, { agent: t1bWorker });
  await runtime.actions.drainActiveDispatches();
  assert.equal(store.getTask('T1').status, 'UNVERIFIED', '历史节点 T1 必须保持只读 UNVERIFIED');
  assert.equal(store.getTask('T1B').status, 'VERIFIED');
  const branchTaskRead = await runtime.toolHandlers.aegis_read_evidence({ id: 'T1B' }, { agent: lead });
  assert.equal(branchTaskRead.ok, true, '分支任务编号 T1B 也必须能通过 aegis_read_evidence 查询');
  assert.equal(branchTaskRead.evidence[0].summary, 'nc 探测 8080 端口连通性');
  assert.equal(store.graphDB.getExchange('E3').summary, 'nc 探测 8080 端口连通性', 'explanation 必须同步更新进 exchanges.summary');
  const bbAfterT1B = fs.readFileSync(path.join(store.runDir, 'blackboard.md'), 'utf8');
  assert.ok(bbAfterT1B.includes('**[T1B]** 换用高并发窗口探针连通 8080 —— **[VERIFIED]** | 实证: [E3] (nc 探测 8080 端口连通性) | summary: E3 证实 8080 端口开放'));
  assert.ok(!bbAfterT1B.includes('nc -vn -w 2 127.0.0.1 8080'), 'blackboard.md 任务节点不得贴入原始命令行');
  assert.equal(store.getTask('T2').status, 'READY', '仅当 T1B 变为 VERIFIED 后 T2 才自动解锁为 READY');

  // 通过 aegis_update_plan 点名更新指引并调 aegis_dispatch_plan 派发 T2：首帧 prompt 必须使用 SQL 上游切片而非整张黑板，且不泄露命令原文
  await runtime.toolHandlers.aegis_update_plan({
    tasks: [{ id: 'T2', guidance: '结合 E1 失败教训提取 /flag' }],
  }, { agent: lead });
  await runtime.toolHandlers.aegis_dispatch_plan({
    taskIds: ['T2'],
  }, { agent: lead });
  await new Promise((r) => setImmediate(r));
  const promptT2 = spawnPrompts.get('worker-t2') || '';
  assert.ok(promptT2.includes('**[T1B]** 换用高并发窗口探针连通 8080 —— **[VERIFIED]** | 实证: [E3] (nc 探测 8080 端口连通性) | summary: E3 证实 8080 端口开放'));
  assert.match(promptT2, /\[E3\] \(T1B\): nc 探测 8080 端口连通性/);
  assert.match(promptT2, /\[E1\] \(指引引用\)/);
  assert.match(promptT2, /\[E2\] \(主控实证 LEAD\)/);
  assert.ok(!promptT2.includes('战场全局态势看板'), '工兵首帧 Prompt 不应再注入整张 blackboard.md');
  assert.ok(!promptT2.includes('**[T1]**'), '无关未依赖兄弟节点不应挤占工兵上下文');

  const t2Worker = agents.get('worker-worker-t2');
  assert.ok(t2Worker);
  await ctx.waterfall(
    'tools/post-execute',
    { name: 'bash', arguments: { command: 'curl -s http://127.0.0.1:8080/flag' }, agent: t2Worker },
    { isError: false, value: { stdout: { text: 'flag{db_unified}' } } },
    () => Promise.resolve({ kind: 'accept' })
  );
  const stop2 = await runtime.toolHandlers.aegis_stop_task({
    taskId: 'T2',
    status: 'COMPLETED',
    evidenceId: 'E4',
    summary: '拿到 flag',
    findingTitle: '未授权接口泄露 Flag',
    severity: 'HIGH',
    reproductionCommand: 'curl -s http://127.0.0.1:8080/flag',
  }, { agent: t2Worker });
  assert.equal(stop2.ok, true);
  await runtime.actions.drainActiveDispatches();

  const finalRevPage = await runtime.toolHandlers.aegis_read_evidence({ id: 'R', limit: 1, offset: -1 }, { agent: lead });
  assert.equal(finalRevPage.total, 3);
  assert.equal(finalRevPage.truncated, true);

  assert.equal(store.state.blackboard.findings.length, 1);
  assert.equal(store.graphDB.getFindings().length, 1, 'graph.db 不得出现重复 F2 错位');
  const f1Read = await runtime.toolHandlers.aegis_read_evidence({ id: 'F1' }, { agent: lead });
  assert.equal(f1Read.ok, true);
  assert.equal(f1Read.item.reproductionCommand, 'curl -s http://127.0.0.1:8080/flag');

  // 通过 loadFromRunDir(readonly: true) 从 graph.db 完整无损还原状态（验证无 state.json 时依然可读）
  const { AegisStateStore } = await import('../src/state/store.mjs');
  const { loadStoreState } = await import('../scripts/eval-runner.mjs');
  const reloaded = AegisStateStore.loadFromRunDir(store.runDir, { readonly: true });
  try {
    assert.equal(reloaded.state.tasks.length, 3);
    assert.equal(reloaded.state.blackboard.findings.length, 1);
    assert.equal(reloaded.state.blackboard.hypotheses.length, 1);
    assert.equal(reloaded.state.blackboard.observations.length, 3);
    assert.equal(reloaded.state.blackboard.reviews.length, 3, '每轮停机仅写 1 条 ACCEPTANCE 审查记录，杜绝双份重复');
    const evalSnap = loadStoreState(store.runDir);
    assert.equal(evalSnap.tasks.find((t) => t.id === 'T2')?.status, 'VERIFIED');
  } finally {
    reloaded.close();
  }

  // 按 sessionId 精确匹配恢复（绝不跨 sessionId 误匹配）
  const tmpResumeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-resume-'));
  t.after(() => fs.rmSync(tmpResumeRoot, { recursive: true, force: true }));
  const origStore = new AegisStateStore({ rootDir: tmpResumeRoot });
  origStore.setSessionId('sess-exact-123');
  origStore.upsertTask({ id: 'T1', title: '完成项', status: 'VERIFIED' });
  origStore.upsertTask({ id: 'T2', title: '遗留运行项', status: 'RUNNING' });
  origStore.recordToolEvidence({ role: 'worker', taskId: 'T1', tool: 'bash', summary: 'ok', rawContent: 'out' });
  origStore.close();

  const missed = AegisStateStore.findBySessionId(tmpResumeRoot, 'sess-other-999');
  assert.equal(missed, null, '不同 sessionId 即使时间最新也绝不得误匹配');

  const recovered = AegisStateStore.findBySessionId(tmpResumeRoot, 'sess-exact-123');
  try {
    assert.ok(recovered, '同 sessionId 必须精确恢复原 runDir');
    assert.equal(recovered.runId, origStore.runId);
    assert.equal(recovered.state.tasks.length, 2);
    const nextEv = recovered.recordToolEvidence({ role: 'worker', taskId: 'T2', tool: 'bash', summary: 'next', rawContent: 'x' });
    assert.equal(nextEv.id, 'E2', '恢复后 E# 序号必须紧接原库 E1 继续递增');
  } finally {
    recovered?.close();
  }
});

test('Token Cutoff Guard: worker exiting with E# without calling aegis_stop_task lands in UNVERIFIED and triggers wrapup', async (t) => {
  delete globalThis.__AEGIS_RUNTIME__;
  const ctx = new Context();
  const agents = new Map();
  const sentMessages = [];
  let wrapupTriggered = 0;

  ctx.tools = { register: () => {}, guard: () => {} };
  ctx.skills = { register: () => {} };
  ctx.agents = {
    get: (id) => agents.get(id) || [...agents.values()].find((a) => a.session?.id === id),
    create: async () => ({ agent: agents.get('lead-cutoff') }),
  };
  ctx.agentTeams = {
    listMembers: () => [],
    createTask: async (_l, { subject }) => ({ id: 'ht-c1', subject, revision: 1, status: 'pending' }),
    getTask: () => ({ status: 'in_progress', revision: 1 }),
    updateTask: async () => ({ status: 'completed', revision: 2 }),
    spawnTeammate: async (_lead, { name }) => {
      const w = {
        id: `worker-${name}`,
        session: { id: `sess-${name}`, header: { parentSession: 'root-cutoff' } },
        ctx: makeAgentCtx(),
        followup: () => { wrapupTriggered += 1; },
        whenIdle: async () => {},
      };
      agents.set(w.id, w);
      await ctx.parallel('agent/created', { agent: w });
      return { member: { id: w.id, name } };
    },
    sendMessage: async (_caller, req) => { sentMessages.push(req); return { messageId: 'm1' }; },
  };

  applyOrchestrator(ctx);
  const runtime = globalThis.__AEGIS_RUNTIME__;
  const lead = { id: 'lead-cutoff', session: { id: 'root-cutoff', header: {} }, ctx: makeAgentCtx() };
  agents.set(lead.id, lead);
  await ctx.parallel('agent/created', { agent: lead });
  const store = runtime.ensureRunForSession(lead.session.id, { forceNew: true });
  t.after(() => { try { fs.rmSync(store.runDir, { recursive: true, force: true }); } catch {} });

  store.upsertTask({ id: 'T1', title: '模拟截断前产出 E1 但未停机', role: 'worker', dependsOn: [] });
  store.upsertTask({ id: 'T2', title: '依赖 T1 的下游任务', role: 'worker', dependsOn: ['T1'] });
  store.recordToolEvidence({ role: 'worker', taskId: 'T1', tool: 'bash', summary: 'probe', rawContent: 'partial output' });

  const res = await runtime.actions.dispatchTaskWave('T1');
  assert.equal(res.accepted, false);
  assert.equal(wrapupTriggered, 1, '即使已有 E1，只要未调用 aegis_stop_task 也必须触发一次收尾提醒');
  assert.equal(store.getTask('T1').status, 'UNVERIFIED', '未调停机工具退出严禁冒充 VERIFIED');
  assert.equal(store.getTask('T2').status, 'WAITING_DEPS', 'T1 UNVERIFIED 时下游 T2 不得提前解锁');
  assert.match(sentMessages[0].content[0].text, /UNSTOPPED/);

  // 含有效 E# 的 UNVERIFIED 节点仍允许记录前半程已证实的 Finding
  const added = store.addFinding({
    taskId: 'T1',
    title: '半程已证实漏洞',
    severity: 'HIGH',
    evidenceIds: ['E1'],
  });
  assert.equal(added.ok, true);
});


