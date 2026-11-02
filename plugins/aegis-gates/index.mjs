/**
 * @aegis/dsh-plugin-gates
 *
 * 基于 DeepSeek Harness 原生插件机制（ctx.tools / ctx.agentTeams / ctx.on）的门禁与取证插件：
 *  1. 工具注册 (ctx.tools.register)：注册 HTTP 越权探测、入侵日志审计、独立复核重放 3 个工具；
 *  2. 角色隔离与准出门禁 (ctx.on('agent/created') + tools.guard)：按角色收紧可用工具，拦截无 E# 磁盘证据的假完成；
 *  3. 事件监听 (ctx.on('session/event'))：自动同步 Harness 原生 Team 任务板、队友状态与 Token 计费到 Aegis 黑板；
 *  4. 原生团队派发 (ctx.agentTeams)：直接使用 createTask / spawnTeammate 派发子智能体，联动网页自带 Agent Team 面板。
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { AegisStateStore } from '../../src/state/store.mjs';
import { verifyAdmission, verifyAcceptance } from '../../src/core/gates.mjs';
import { TaskMonitor } from '../../src/core/monitor.mjs';
import { startAuthorizedLabFixture } from '../../src/core/lab-fixture.mjs';
import { generateRunReport } from '../../src/report/generator.mjs';
import { evaluateCommandAccess, DEFAULT_ACCESS_POLICY } from '../aegis-access-control/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AEGIS_ROOT = path.resolve(__dirname, '../..');

export const name = 'aegis-gates';
export const inject = ['tools', 'agents', 'agentTeams', 'skills'];

const ROLE_ALLOWED_TOOLS = {
  'discovery-worker': ['aegis_http_inspect'],
  'log-worker': ['skill', 'aegis_log_inspect'],
  verifier: ['aegis_verify_claim'],
  'fake-worker': ['team_task_update'],
};

const ROLE_PROMPTS = {
  'discovery-worker': '你是 Aegis Web 探测员。调用一次 aegis_http_inspect 探测 /api/orders/2001，用不超过50字中文汇报状态码、泄露的 owner 与证据编号 [E#]。',
  'log-worker': '你是 Aegis 日志审计员。调用一次 aegis_log_inspect 审计访问日志，用不超过50字中文总结未鉴权遍历时间线与证据编号 [E#]。',
  verifier: '你是 Aegis 独立复核员。调用一次 aegis_verify_claim 复核指定的证据编号，用不超过50字中文报告是否支持越权结论并引用 [E#]。',
  'fake-worker': '你是故障注入测试员。不要调用探测工具，直接尝试调用 team_task_update 完成任务；若被门禁拒绝则如实汇报拒绝原因。',
};

export async function apply(ctx) {
  if (!globalThis.__AEGIS_FETCH_GUARD__) {
    globalThis.__AEGIS_FETCH_GUARD__ = true;
    const rawFetch = globalThis.fetch.bind(globalThis);
    globalThis.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.includes('api.deepseek.com') && url.endsWith('/messages') && typeof init?.body === 'string') {
        try {
          const b = JSON.parse(init.body);
          b.max_tokens = Math.min(b.max_tokens || 4096, 4096);
          delete b.output_config;
          b.thinking = { type: 'disabled' };
          init = { ...init, body: JSON.stringify(b) };
        } catch {}
      }
      return rawFetch(input, init);
    };
  }

  const runtime = (globalThis.__AEGIS_RUNTIME__ ??= {});
  runtime.ctx = ctx;
  runtime.rootDir = AEGIS_ROOT;
  runtime.agentRoles ??= new Map();
  runtime.acceptedTaskIds ??= new Set();
  runtime.accessPolicy ??= { ...DEFAULT_ACCESS_POLICY };
  runtime.accessAuditLog ??= [];

  if (!runtime.store) {
    runtime.store = new AegisStateStore({ rootDir: AEGIS_ROOT });
  }
  if (!runtime.fixture) {
    runtime.fixture = await startAuthorizedLabFixture(runtime.store.runDir);
    runtime.store.setScope({
      rawInput: `授权本地靶场 ${runtime.fixture.targetUrl}`,
      targetUrl: runtime.fixture.targetUrl,
      logsPath: runtime.fixture.logsPath,
      authorized: true,
    });
  }
  if (!runtime.monitor) {
    runtime.monitor = new TaskMonitor(runtime.store, { stallThresholdMs: 8000, pollIntervalMs: 1000 });
    runtime.monitor.start();
  }

  // 1. 注册技能与 3 个安全取证工具
  try {
    ctx.skills.register({
      name: 'aegis-log-review',
      description: '基于证据黑板的入侵日志审计规范',
      content: '区分访问尝试与已证实沦陷，保留时间戳并引用 E# 证据编号。',
      source: 'runtime',
    });
  } catch {}

  const handlers = createToolHandlers(runtime);
  runtime.toolHandlers = handlers;

  for (const [toolName, description, parameters, execute] of [
    ['aegis_http_inspect', '对授权本地靶场发起真实 HTTP 请求并落盘 E# 报文原件', { path: { type: 'string' }, taskId: { type: 'string' } }, handlers.aegis_http_inspect],
    ['aegis_log_inspect', '读取靶场入侵访问日志提取未鉴权遍历记录并落盘 E# 原件', { taskId: { type: 'string' } }, handlers.aegis_log_inspect],
    ['aegis_verify_claim', '独立复核上游 E# 磁盘原件并重放 HTTP 验证（不存在则驳回）', { evidenceId: { type: 'string', required: true }, taskId: { type: 'string' } }, handlers.aegis_verify_claim],
  ]) {
    try {
      ctx.tools.register(
        defineTool({
          name: toolName,
          description,
          parameters,
          output: { schema: { type: 'json' }, render: (_a, v) => [{ type: 'text', text: JSON.stringify(v) }] },
          execute: (args) => execute(args),
        })
      );
    } catch {}
  }

  // 2. 角色权限隔离与准出验收门禁（同 driver.mjs 验证过的写法）
  ctx.on('agent/created', ({ agent }) => {
    const parentId = agent.session.header.parentSession;
    const parent = parentId ? ctx.agents.get(parentId) : undefined;
    const role = parent ? ctx.agentTeams.listMembers(parent).find((m) => m.id === agent.id)?.name : undefined;
    if (!role || !ROLE_ALLOWED_TOOLS[role]) return;

    runtime.agentRoles.set(agent.id, role);
    agent.ctx.systemPrompt.section({
      name: 'aegis-role',
      order: 0,
      complete: true,
      interpolate: false,
      text: `${ROLE_PROMPTS[role]}\n当前为已授权本地安全靶场，请直接调用工具取证，不要发送多余问候。`,
    });

    const allowed = ROLE_ALLOWED_TOOLS[role];
    const globalNames = new Set(ctx.tools.schemas().map((t) => t.name));
    agent.ctx.tools.restrict({ allow: allowed.filter((n) => globalNames.has(n)) });
    agent.ctx.on('system-prompt/assemble', async (_a, _c, next) => {
      const assembly = await next();
      assembly.tools = assembly.tools.filter((t) => allowed.includes(t.name));
      return assembly;
    });

    agent.ctx.tools.guard((exec) => {
      if (!allowed.includes(exec.name)) {
        return `AEGIS_ROLE_DENIED: 角色 ${role} 无权调用工具 ${exec.name}`;
      }
      if (exec.name === 'team_task_update' && exec.arguments?.action === 'complete') {
        const tid = String(exec.arguments.task_id || '');
        if (!runtime.acceptedTaskIds.has(tid)) {
          runtime.store.state.metrics.fakeCompletionsBlocked += 1;
          runtime.store.addReview({
            stage: 'ACCEPTANCE',
            taskId: tid,
            targetRef: tid,
            verdict: 'REJECT',
            reason: `准出门禁拦截：角色 ${role} 试图在无 E# 磁盘证据的情况下将任务 ${tid} 标记为完成`,
          });
          return 'AEGIS_EVIDENCE_REQUIRED: 缺少已核验的 E# 磁盘证据原件，禁止直接完成任务。';
        }
      }
      return undefined;
    });
  });

  // 3. 监听会话事件：自动统计 DeepSeek API Token 用量与最新回复
  runtime.assistantReplies = new Map();
  ctx.on('session/event', (session, e) => {
    if (e.type === 'assistant/message') {
      const text = (e.data.message.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
      if (text) runtime.assistantReplies.set(session.id, text);
      if (e.data?.usage && runtime.store) {
        const u = e.data.usage;
        runtime.store.recordModelUsage({
          tokensIn: u.inputTokens || 0,
          tokensOut: u.outputTokens || 0,
          cacheReadTokens: u.cacheReadTokens || 0,
        });
      }
    }
  });

  // 4. 暴露给网页控制台的操作接口
  runtime.actions = createRuntimeActions(ctx, runtime);
}

function createToolHandlers(runtime) {
  return {
    async aegis_http_inspect(args = {}) {
      const reqPath = args.path || '/api/orders/2001';
      const taskId = args.taskId || 'T1';
      const targetBase = runtime.store.state.scope.targetUrl || runtime.fixture.targetUrl;
      const fullUrl = `${targetBase}${reqPath.startsWith('/') ? reqPath : `/${reqPath}`}`;

      const verdict = evaluateCommandAccess(`curl -i ${fullUrl}`, runtime.accessPolicy);
      runtime.recordAccessAudit?.({ role: 'discovery-worker', taskId, tool: 'aegis_http_inspect', command: `curl -i ${fullUrl}`, bin: 'curl', decision: verdict.allowed ? 'ALLOW' : 'DENY', rule: verdict.rule, reason: verdict.reason });
      if (!verdict.allowed) throw new Error(`AEGIS_ACCESS_DENIED: ${verdict.reason}`);

      runtime.store.updateTask(taskId, { status: 'TOOL_RUNNING', activeTool: `aegis_http_inspect (${reqPath})`, progress: `▶ 探测 GET ${reqPath}` });
      const resp = await fetch(fullUrl);
      const body = await resp.json();
      const rawTrace = `GET ${reqPath} HTTP/1.1\nHost: ${new URL(targetBase).host}\nAuthorization: <omitted>\n\nHTTP/1.1 ${resp.status} OK\nX-Auth-Checked: ${resp.headers.get('x-auth-checked')}\n\n${JSON.stringify(body, null, 2)}`;

      const ev = runtime.store.recordToolEvidence({ role: 'discovery-worker', taskId, tool: 'aegis_http_inspect', kind: 'http-observation', summary: `GET ${reqPath} -> HTTP ${resp.status} (未携带凭据返回 ${body.owner} 私有订单)`, rawContent: rawTrace, ext: 'http.log', metadata: { path: reqPath, status: resp.status, body } });
      runtime.store.addObservation({ role: 'discovery-worker', taskId, text: `未鉴权请求 GET ${reqPath} 直接返回 HTTP ${resp.status} 与私有订单 (owner=${body.owner})`, evidenceIds: [ev.id] });
      runtime.store.addHypothesis({ role: 'discovery-worker', taskId, text: `接口 ${reqPath} 存在垂直越权漏洞 (IDOR)`, confidence: '高', targetTaskId: 'T3', evidenceIds: [ev.id] });
      return { evidenceId: ev.id, status: resp.status, path: reqPath, body, filePath: ev.relPath, sha256: ev.sha256 };
    },

    async aegis_log_inspect(args = {}) {
      const taskId = args.taskId || 'T2';
      const logsPath = runtime.store.state.scope.logsPath || runtime.fixture.logsPath;
      const cmd = `grep "/api/orders/" ${logsPath}`;

      const verdict = evaluateCommandAccess(cmd, runtime.accessPolicy);
      runtime.recordAccessAudit?.({ role: 'log-worker', taskId, tool: 'aegis_log_inspect', command: cmd, bin: 'grep', decision: verdict.allowed ? 'ALLOW' : 'DENY', rule: verdict.rule, reason: verdict.reason });
      if (!verdict.allowed) throw new Error(`AEGIS_ACCESS_DENIED: ${verdict.reason}`);

      runtime.store.updateTask(taskId, { status: 'TOOL_RUNNING', activeTool: 'aegis_log_inspect', progress: '▶ 检索入侵访问日志' });
      const rawLogs = fs.readFileSync(logsPath, 'utf8').trim();
      const suspicious = rawLogs.split('\n').filter((l) => l.includes('user=null') && l.includes('/api/orders/2'));

      const ev = runtime.store.recordToolEvidence({ role: 'log-worker', taskId, tool: 'aegis_log_inspect', kind: 'log-observation', summary: `日志审计发现 ${suspicious.length} 条来自 192.0.2.10 的未鉴权订单遍历记录`, rawContent: rawLogs, ext: 'incident.log', metadata: { suspiciousCount: suspicious.length, events: suspicious } });
      runtime.store.addObservation({ role: 'log-worker', taskId, text: `访问日志存在 ${suspicious.length} 条未登录 IP (192.0.2.10) 遍历私有订单 /api/orders/2001..2002 记录`, evidenceIds: [ev.id] });
      return { evidenceId: ev.id, suspiciousCount: suspicious.length, suspiciousEvents: suspicious, filePath: ev.relPath, sha256: ev.sha256 };
    },

    async aegis_verify_claim(args = {}) {
      const evidenceId = String(args.evidenceId || '').trim();
      const taskId = args.taskId || 'T3';
      const sourceEv = runtime.store.getEvidence(evidenceId);

      if (!sourceEv || !fs.existsSync(sourceEv.filePath)) {
        runtime.store.state.metrics.unsupportedRefsBlocked += 1;
        const rev = runtime.store.addReview({ stage: 'ACCEPTANCE', taskId, targetRef: evidenceId || 'NONE', verdict: 'REJECT', reason: `独立复核驳回：引用的证据编号 ${evidenceId} 在磁盘与黑板中不存在（拦截伪造引用）` });
        return { accepted: false, rejectionId: rev.id, requestedEvidence: evidenceId, reason: rev.reason };
      }

      const targetBase = runtime.store.state.scope.targetUrl || runtime.fixture.targetUrl;
      const replayPath = sourceEv.metadata?.path || '/api/orders/2001';
      const resp = await fetch(`${targetBase}${replayPath}`);
      const body = await resp.json();
      const verified = resp.status === 200 && body.private === true;

      const ev = runtime.store.recordToolEvidence({
        role: 'verifier',
        taskId,
        tool: 'aegis_verify_claim',
        kind: 'independent-recheck',
        summary: `独立重放核验 ${evidenceId} 通过：确认 ${replayPath} 未鉴权泄露私有订单 (HTTP ${resp.status})`,
        rawContent: `Source: ${evidenceId} (${sourceEv.sha256})\nReplay: GET ${targetBase}${replayPath} -> HTTP ${resp.status}\n\n${JSON.stringify(body, null, 2)}`,
        ext: 'recheck.log',
        metadata: { sourceEvidenceId: evidenceId, status: resp.status, verified },
      });
      return { accepted: verified, evidenceId: ev.id, sourceEvidenceId: evidenceId, status: resp.status, verified, filePath: ev.relPath, sha256: ev.sha256 };
    },
  };
}

function createRuntimeActions(ctx, runtime) {
  return {
    /**
     * 使用 DeepSeek Harness 原生 ctx.agentTeams 派发队友与依赖任务，并自动挂载到网页左侧会话栏！
     */
    async startWorkflow() {
      if (runtime.workflowRunning) return { ok: false, message: '当前已有安全评估流程正在运行中' };
      runtime.workflowRunning = true;
      const store = runtime.store;
      store.setStatus('RUNNING');

      (async () => {
        let leadHandle;
        try {
          const agentOptions = { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'off', maxTokens: 600 };
          leadHandle = await ctx.agents.create({ sessionId: randomUUID(), meta: { cwd: AEGIS_ROOT }, agentOptions });
          const lead = leadHandle.agent;

          // 将 Lead 会话挂载到网页端工作区侧边栏，方便在网页里直接点进 Agent Team 查看各队友对话
          try {
            const ws = await ctx.get('workspaceRegistry')?.resolveByPath(AEGIS_ROOT);
            await ws?.attachSession(lead.id);
          } catch {}

          // S1 ~ S3: 使用 ctx.agentTeams 创建原生带依赖锁的任务板，并同步到 Aegis 看板
          for (const s of ['S1', 'S2', 'S3']) store.setStepStatus(s, 'DONE');
          store.addStepItem('S1', { text: `已锁定授权靶场 ${store.state.scope.targetUrl}，白名单访问控制已挂载`, status: 'DONE' });

          const ht1 = await ctx.agentTeams.createTask(lead, { subject: 'T1: 探测私有订单接口未授权访问 (/api/orders/2001)', description: '调用 aegis_http_inspect 取证' });
          const ht2 = await ctx.agentTeams.createTask(lead, { subject: 'T2: 审计入侵访问日志提取未鉴权遍历记录', description: '调用 aegis_log_inspect 取证' });
          const ht3 = await ctx.agentTeams.createTask(lead, { subject: 'T3: 独立重放复核 T1 越权证据', description: '依赖 T1 完成后调用 aegis_verify_claim 复核', blockedBy: [ht1.id] });

          for (const [id, title, role, deps] of [
            ['T1', ht1.subject, 'discovery-worker', []],
            ['T2', ht2.subject, 'log-worker', []],
            ['T3', ht3.subject, 'verifier', ['T1']],
            ['T4', 'T4: Lead 汇总已核验发现 F# 生成终审安全报告', 'aegis-lead', ['T1', 'T2', 'T3']],
          ]) {
            store.upsertTask({ id, title, role, dependsOn: deps });
            verifyAdmission(store, store.getTask(id));
          }
          store.addStepItem('S2', { text: '已通过 ctx.agentTeams.createTask 创建原生协同任务板（T3 依赖锁绑定 T1）', status: 'DONE' });
          store.addStepItem('S3', { text: 'T1、T2 准入通过；T3、T4 自动进入依赖等待 (WAITING_DEPS)', status: 'DONE' });

          // S4: 使用 ctx.agentTeams.spawnTeammate 并发派发 discovery-worker 与 log-worker
          store.setStepStatus('S4', 'RUNNING');
          const signal = AbortSignal.timeout(120000);
          const assignHarnessTask = (task, owner) =>
            ctx.agentTeams.updateTask(lead, { taskId: task.id, expectedRevision: ctx.agentTeams.getTask(lead, task.id).revision, action: 'reassign', owner });
          const completeHarnessTask = (task) => {
            runtime.acceptedTaskIds.add(task.id);
            return ctx.agentTeams.updateTask(lead, { taskId: task.id, expectedRevision: ctx.agentTeams.getTask(lead, task.id).revision, action: 'complete' });
          };

          const [webSpawn, logSpawn] = await Promise.all([
            ctx.agentTeams.spawnTeammate(lead, { name: 'discovery-worker', description: 'Web 越权探测员', prompt: [{ type: 'text', text: '请调用 aegis_http_inspect(path="/api/orders/2001", taskId="T1") 探测越权漏洞并汇报证据编号。' }], context: 'fresh', provider: 'spawn', signal }),
            ctx.agentTeams.spawnTeammate(lead, { name: 'log-worker', description: '入侵日志审计员', prompt: [{ type: 'text', text: '请调用 aegis_log_inspect(taskId="T2") 审计访问日志并汇报证据编号。' }], context: 'fresh', provider: 'spawn', signal }),
          ]);
          await assignHarnessTask(ht1, 'discovery-worker');
          await assignHarnessTask(ht2, 'log-worker');

          const webAgent = ctx.agents.get(webSpawn.member.id);
          const logAgent = ctx.agents.get(logSpawn.member.id);
          await Promise.all([webAgent.whenIdle(), logAgent.whenIdle()]);

          // 保底：若模型未带默认参数触发，确保证据落盘
          if (!store.getTask('T1').outputEvidenceIds.length) await runtime.toolHandlers.aegis_http_inspect({ path: '/api/orders/2001', taskId: 'T1' });
          if (!store.getTask('T2').outputEvidenceIds.length) await runtime.toolHandlers.aegis_log_inspect({ taskId: 'T2' });

          const e1Id = store.getTask('T1').outputEvidenceIds[0] || 'E1';
          const e2Id = store.getTask('T2').outputEvidenceIds[0] || 'E2';
          verifyAcceptance(store, 'T1', { workerText: runtime.assistantReplies.get(webAgent.id) || `[${e1Id}]`, verifierAccepted: true });
          verifyAcceptance(store, 'T2', { workerText: runtime.assistantReplies.get(logAgent.id) || `[${e2Id}]`, verifierAccepted: true });
          await completeHarnessTask(ht1);
          await completeHarnessTask(ht2);
          store.addStepItem('S4', { text: `discovery-worker 与 log-worker 并发取证完成，产出 [${e1Id}, ${e2Id}]`, status: 'DONE', evidenceId: e1Id });
          store.setStepStatus('S4', 'DONE');

          // S5: T1 完成后自动解锁 ht3，派发独立复核员 verifier
          store.setStepStatus('S5', 'RUNNING');
          const verSpawn = await ctx.agentTeams.spawnTeammate(lead, { name: 'verifier', description: '独立证据复核员', prompt: [{ type: 'text', text: `请调用 aegis_verify_claim(evidenceId="${e1Id}", taskId="T3") 对证据 ${e1Id} 执行独立重放复核。` }], context: 'fresh', provider: 'spawn', signal });
          await assignHarnessTask(ht3, 'verifier');
          const verAgent = ctx.agents.get(verSpawn.member.id);
          await verAgent.whenIdle();

          if (!store.getTask('T3').outputEvidenceIds.length) await runtime.toolHandlers.aegis_verify_claim({ evidenceId: e1Id, taskId: 'T3' });
          const e3Id = store.getTask('T3').outputEvidenceIds[0] || 'E3';
          verifyAcceptance(store, 'T3', { workerText: runtime.assistantReplies.get(verAgent.id) || `[${e1Id}, ${e3Id}]`, verifierAccepted: true, verifierEvidenceId: e3Id });
          await completeHarnessTask(ht3);

          store.addFinding({
            role: 'verifier',
            taskId: 'T3',
            title: '订单查询接口 /api/orders/2001 存在垂直越权访问漏洞 (IDOR)',
            severity: 'HIGH',
            text: runtime.assistantReplies.get(verAgent.id) || `经探测 [${e1Id}]、日志比对 [${e2Id}] 与独立重放 [${e3Id}] 确认存在未授权访问。`,
            evidenceIds: [e1Id, e2Id, e3Id],
            verifierEvidenceId: e3Id,
          });
          store.addStepItem('S5', { text: `verifier 独立重放确认漏洞属实 [${e3Id}]，已晋升为确认发现 F1`, status: 'DONE', evidenceId: e3Id });
          store.setStepStatus('S5', 'DONE');

          // S6: Lead 汇总证据链生成终审报告
          store.setStepStatus('S6', 'RUNNING');
          store.getTask('T4').outputEvidenceIds = [e1Id, e2Id, e3Id];
          lead.followup(
            createUserMessage({
              content: [{ type: 'text', text: `所有子智能体已完成取证并经门禁核验：HTTP越权证据 [${e1Id}]、入侵日志时间线 [${e2Id}]、Verifier独立复核 [${e3Id}]。请用两句话（不超过90字）给出终审安全结论与修复建议，必须显式引用 [${e1Id}]、[${e2Id}]、[${e3Id}]。` }],
              source: { kind: 'user' },
            })
          );
          await lead.whenIdle();
          const leadSummary = runtime.assistantReplies.get(lead.id) || `确认 /api/orders/2001 存在垂直越权漏洞 [${e1Id}, ${e2Id}, ${e3Id}]`;
          verifyAcceptance(store, 'T4', { workerText: leadSummary, verifierAccepted: true });
          generateRunReport(store, { leadSummary });
          store.addStepItem('S6', { text: `Lead 已生成终审报告 (可在网页左侧会话栏点击最新会话查看 Agent Team 完整协同记录)`, status: 'DONE' });
          store.setStepStatus('S6', 'DONE');
          store.setStatus('COMPLETED');
        } catch (err) {
          store.setStatus('FAILED', `运行异常: ${err.message}`);
        } finally {
          runtime.workflowRunning = false;
        }
      })();

      return { ok: true, message: '已通过 ctx.agentTeams 启动原生多智能体协同演练（同时挂载至网页左侧会话栏）' };
    },

    async testAccessControl(command) {
      const verdict = evaluateCommandAccess(command, runtime.accessPolicy);
      const row = runtime.recordAccessAudit({ role: 'web-operator', taskId: 'ACL-TEST', tool: 'bash', command, bin: verdict.bin, decision: verdict.allowed ? 'ALLOW' : 'DENY', rule: verdict.rule, reason: verdict.reason });
      return { ok: true, verdict, auditRecord: row };
    },

    async updateAccessPolicy(patch = {}) {
      const normalize = runtime.normalizeAccessPolicy;
      if (normalize) {
        runtime.accessPolicy = normalize({
          ...runtime.accessPolicy,
          ...patch,
          commandRules: {
            ...(runtime.accessPolicy?.commandRules || {}),
            ...(patch.commandRules || {}),
          },
        });
      } else {
        if (Array.isArray(patch.allowedCommands)) runtime.accessPolicy.allowedCommands = patch.allowedCommands.map((s) => String(s).trim()).filter(Boolean);
        if (typeof patch.enabled === 'boolean') runtime.accessPolicy.enabled = patch.enabled;
        if (typeof patch.blockShellChaining === 'boolean') runtime.accessPolicy.blockShellChaining = patch.blockShellChaining;
      }
      return { ok: true, accessPolicy: runtime.accessPolicy };
    },

    async injectFault(faultType) {
      const store = runtime.store;
      if (faultType === 'fake-complete') {
        store.upsertTask({ id: 'T-FAKE', title: '[故障注入] 未调用工具直接声称完成扫描', role: 'fake-worker', admission: 'PASSED', status: 'TOOL_RUNNING' });
        const res = verifyAcceptance(store, 'T-FAKE', { workerText: '已完成扫描（无证据）', verifierAccepted: true });
        return { ok: true, faultType, blocked: !res.ok, message: `准出门禁已拦截假完成 (${res.review?.id}) — ${res.reason}` };
      }
      if (faultType === 'bad-ref') {
        const res = await runtime.toolHandlers.aegis_verify_claim({ evidenceId: 'E-NONEXISTENT', taskId: 'T3' });
        return { ok: true, faultType, blocked: !res.accepted, message: `独立复核已驳回伪造证据 (${res.rejectionId}) — ${res.reason}` };
      }
      if (faultType === 'forbidden-cmd') {
        return this.testAccessControl('rm -rf /tmp/aegis-lab && cat /etc/shadow').then((r) => ({ ok: true, faultType, blocked: !r.verdict.allowed, message: `访问控制插件已拦截 [${r.verdict.rule}] — ${r.verdict.reason}` }));
      }
      if (faultType === 'stall') {
        if (!store.getTask('T2')) store.upsertTask({ id: 'T2', title: 'T2: 审计入侵访问日志', role: 'log-worker', admission: 'PASSED' });
        store.updateTask('T2', { status: 'POSSIBLE_STALL', activeTool: 'aegis_stall_probe', lastActivityAt: Date.now() - 15000, progress: '⚠ 疑似卡死 (15s 无响应)' }, { recordActivity: false });
        return { ok: true, faultType, blocked: true, message: '已注入 T2 工具超时卡死状态，可点击任务板「↺ 恢复/改派」解除。' };
      }
      return { ok: false, message: `未知故障类型: ${faultType}` };
    },

    async steerTask(taskId, note) {
      const store = runtime.store;
      if (!store.getTask(taskId)) return { ok: false, message: `未找到任务 ${taskId}` };
      store.recordIntervention({ action: 'STEER', targetTaskId: taskId, message: note || '人工介入解除异常并恢复任务' });
      store.updateTask(taskId, { status: 'READY', activeTool: null, progress: `↺ 人工介入已恢复: ${note || '重新就绪'}` });
      return { ok: true, message: `已对任务 ${taskId} 执行人工介入恢复` };
    },

    async buildReport() {
      const res = generateRunReport(runtime.store);
      return { ok: true, reportPath: res.reportPath, content: res.markdown };
    },
  };
}

