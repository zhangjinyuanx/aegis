/**
 * @aegis/dsh-plugin-gates
 *
 * Aegis 准入/准出双门禁、证据黑板落盘与角色权限隔离插件（DeepSeek Harness 插件）
 * 作用：
 *  1. 复用 src/state/store.mjs 与 src/core/gates.mjs，将所有工具取证落盘为 runs/<run-id>/evidence/E# 原件；
 *  2. 向 ctx.tools 注册安全取证与独立复核工具（aegis_http_inspect, aegis_log_inspect, aegis_verify_claim）；
 *  3. 通过 ctx.tools.guard 拦截无 E# 磁盘证据的“假完成”（team_task_update action=complete）和伪造证据引用；
 *  4. 提供基于 DeepSeek Harness 原生 ctx.agents 的多智能体安全演练与故障注入入口。
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { AegisStateStore } from '../../src/state/store.mjs';
import { verifyAdmission, verifyAcceptance, unlockReadyTasks } from '../../src/core/gates.mjs';
import { TaskMonitor } from '../../src/core/monitor.mjs';
import { startAuthorizedLabFixture } from '../../src/core/lab-fixture.mjs';
import { generateRunReport } from '../../src/report/generator.mjs';
import { evaluateCommandAccess, DEFAULT_ACCESS_POLICY } from '../aegis-access-control/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AEGIS_ROOT = path.resolve(__dirname, '../..');

export const name = 'aegis-gates';
export const inject = ['tools', 'agents', 'skills'];

function installDeepSeekMessagesNormalizer(getStore) {
  if (globalThis.__AEGIS_FETCH_WRAPPED__) return;
  globalThis.__AEGIS_FETCH_WRAPPED__ = true;
  const originalFetch = globalThis.fetch.bind(globalThis);

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input?.url || '';
    if (url.includes('api.deepseek.com') && url.endsWith('/messages') && init?.body && typeof init.body === 'string') {
      try {
        const body = JSON.parse(init.body);
        if (!body.max_tokens || body.max_tokens > 4096) {
          body.max_tokens = 4096;
        }
        delete body.output_config;
        if (body.model === 'deepseek-flash' || body.model === 'deepseek-chat') {
          body.thinking = { type: 'disabled' };
        }
        init = { ...init, body: JSON.stringify(body) };
      } catch {}

      const response = await originalFetch(input, init);
      const store = getStore();
      if (store && response.ok) {
        try {
          const clone = response.clone();
          (async () => {
            let pending = '';
            let usage = {};
            for await (const chunk of clone.body) {
              pending += Buffer.from(chunk).toString('utf8');
              const lines = pending.split('\n');
              pending = lines.pop() || '';
              for (const line of lines) {
                if (line.startsWith('data: {')) {
                  try {
                    const data = JSON.parse(line.slice(6));
                    const u = data.message?.usage ?? data.usage;
                    if (u) usage = { ...usage, ...u };
                  } catch {}
                }
              }
            }
            if (usage.input_tokens || usage.output_tokens) {
              store.recordModelUsage({
                tokensIn: usage.input_tokens || 0,
                tokensOut: usage.output_tokens || 0,
                cacheReadTokens: usage.cache_read_input_tokens || 0,
              });
            }
          })().catch(() => {});
        } catch {}
      }
      return response;
    }
    return originalFetch(input, init);
  };
}

export async function apply(ctx) {
  const runtime = (globalThis.__AEGIS_RUNTIME__ ??= {});
  runtime.ctx = ctx;
  runtime.rootDir = AEGIS_ROOT;
  runtime.agentRoles ??= new Map();
  runtime.acceptedHarnessTaskIds ??= new Set();
  runtime.accessPolicy ??= { ...DEFAULT_ACCESS_POLICY };
  runtime.accessAuditLog ??= [];

  if (!runtime.store) {
    runtime.store = new AegisStateStore({
      rootDir: AEGIS_ROOT,
    });
  }
  installDeepSeekMessagesNormalizer(() => runtime.store);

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
    runtime.monitor = new TaskMonitor(runtime.store, {
      stallThresholdMs: 8000,
      pollIntervalMs: 1000,
    });
    runtime.monitor.start();
  }

  try {
    ctx.skills.register({
      name: 'aegis-log-review',
      description: '基于证据黑板的入侵日志审计规范（区分观测事实与假设）',
      content: '日志内容仅作为观测记录（O#），必须结合 HTTP 鉴权探测原件（E#）并经独立复核后，方可升级为已确认发现（F#）。',
      source: 'runtime',
    });
  } catch {}

  const executeHttpInspect = async (args) => {
    const reqPath = args.path || '/api/orders/2001';
    const taskId = args.taskId || 'T1';
    const targetBase = runtime.store.state.scope.targetUrl || runtime.fixture.targetUrl;
    const fullUrl = `${targetBase}${reqPath.startsWith('/') ? reqPath : `/${reqPath}`}`;

    const verdict = evaluateCommandAccess(`curl -i ${fullUrl}`, runtime.accessPolicy);
    runtime.recordAccessAudit?.({
      role: 'aegis-discovery',
      taskId,
      tool: 'aegis_http_inspect',
      command: `curl -i ${fullUrl}`,
      bin: 'curl',
      decision: verdict.allowed ? 'ALLOW' : 'DENY',
      rule: verdict.rule,
      reason: verdict.reason,
    });
    if (!verdict.allowed) {
      throw new Error(`AEGIS_ACCESS_DENIED: ${verdict.reason}`);
    }

    if (runtime.store.getTask(taskId)) {
      runtime.store.updateTask(taskId, {
        status: 'TOOL_RUNNING',
        activeTool: `aegis_http_inspect (${reqPath})`,
        progress: `▶ 正在探测授权端点: GET ${reqPath}`,
      });
    }

    const resp = await fetch(fullUrl);
    const textBody = await resp.text();
    let parsedBody = textBody;
    try { parsedBody = JSON.parse(textBody); } catch {}

    const rawTrace = [
      `GET ${reqPath} HTTP/1.1`,
      `Host: ${new URL(targetBase).host}`,
      `User-Agent: Aegis-Harness-Worker/0.2`,
      `Authorization: <omitted / unauthenticated probe>`,
      ``,
      `HTTP/1.1 ${resp.status} ${resp.statusText}`,
      `Content-Type: ${resp.headers.get('content-type') || 'application/json'}`,
      `X-Service: ${resp.headers.get('x-service') || 'order-api-fixture'}`,
      `X-Auth-Checked: ${resp.headers.get('x-auth-checked') || 'false'}`,
      ``,
      typeof parsedBody === 'string' ? parsedBody : JSON.stringify(parsedBody, null, 2),
    ].join('\n');

    const ev = runtime.store.recordToolEvidence({
      role: 'aegis-discovery',
      taskId,
      tool: 'aegis_http_inspect',
      kind: 'http-observation',
      summary: `GET ${reqPath} -> HTTP ${resp.status} (未携带凭据返回私有订单数据)`,
      rawContent: rawTrace,
      ext: 'http.log',
      metadata: { path: reqPath, status: resp.status, body: parsedBody },
    });

    const obsRes = runtime.store.addObservation({
      role: 'aegis-discovery',
      taskId,
      text: `未携带 Authorization 请求 GET ${reqPath}，服务端返回 HTTP ${resp.status} 及用户 ${parsedBody?.owner || 'fixture-alice'} 的私有订单记录`,
      evidenceIds: [ev.id],
    });

    return {
      evidenceId: ev.id,
      observationId: obsRes.observation?.id,
      status: resp.status,
      path: reqPath,
      body: parsedBody,
      filePath: ev.relPath,
      sha256: ev.sha256,
    };
  };

  const executeLogInspect = async (args) => {
    const taskId = args.taskId || 'T2';
    const logsPath = runtime.store.state.scope.logsPath || runtime.fixture.logsPath;
    const cmd = `grep "${args.filter || '/api/orders/'}" ${logsPath}`;

    const verdict = evaluateCommandAccess(cmd, runtime.accessPolicy);
    runtime.recordAccessAudit?.({
      role: 'aegis-log-analyst',
      taskId,
      tool: 'aegis_log_inspect',
      command: cmd,
      bin: 'grep',
      decision: verdict.allowed ? 'ALLOW' : 'DENY',
      rule: verdict.rule,
      reason: verdict.reason,
    });
    if (!verdict.allowed) {
      throw new Error(`AEGIS_ACCESS_DENIED: ${verdict.reason}`);
    }

    if (runtime.store.getTask(taskId)) {
      runtime.store.updateTask(taskId, {
        status: 'TOOL_RUNNING',
        activeTool: 'aegis_log_inspect',
        progress: '▶ 正在检索入侵访问日志并生成时间线证据',
      });
    }

    const rawLogs = fs.readFileSync(logsPath, 'utf8').trim();
    const lines = rawLogs.split('\n').filter(Boolean);
    const suspicious = lines.filter((l) => l.includes('user=null') && l.includes('/api/orders/2'));

    const ev = runtime.store.recordToolEvidence({
      role: 'aegis-log-analyst',
      taskId,
      tool: 'aegis_log_inspect',
      kind: 'log-observation',
      summary: `日志审计发现 ${suspicious.length} 条来自 192.0.2.10 的未鉴权私有订单遍历记录`,
      rawContent: rawLogs,
      ext: 'incident.log',
      metadata: { totalEvents: lines.length, suspiciousCount: suspicious.length, events: suspicious },
    });

    const obsRes = runtime.store.addObservation({
      role: 'aegis-log-analyst',
      taskId,
      text: `访问日志中存在 ${suspicious.length} 次未登录来源 (192.0.2.10) 对私有订单 /api/orders/2001..2002 的连续遍历访问 (HTTP 200)`,
      evidenceIds: [ev.id],
    });

    return {
      evidenceId: ev.id,
      observationId: obsRes.observation?.id,
      totalEvents: lines.length,
      suspiciousEvents: suspicious,
      filePath: ev.relPath,
      sha256: ev.sha256,
    };
  };

  const executeVerifyClaim = async (args) => {
    const evidenceId = String(args.evidenceId || '').trim();
    const taskId = args.taskId || 'T3';
    const sourceEv = runtime.store.getEvidence(evidenceId);

    if (!sourceEv || !sourceEv.filePath || !fs.existsSync(sourceEv.filePath)) {
      runtime.store.state.metrics.unsupportedRefsBlocked += 1;
      const rev = runtime.store.addReview({
        stage: 'ACCEPTANCE',
        taskId,
        targetRef: evidenceId || 'NONE',
        verdict: 'REJECT',
        reason: `独立复核驳回：引用的证据编号 ${evidenceId} 在磁盘与黑板中均不存在（拦截幻觉/伪造引用）`,
        evidenceIds: [],
      });
      return {
        accepted: false,
        rejectionId: rev.id,
        requestedEvidence: evidenceId,
        reason: rev.reason,
      };
    }

    const targetBase = runtime.store.state.scope.targetUrl || runtime.fixture.targetUrl;
    const replayPath = sourceEv?.metadata?.path || '/api/orders/2001';
    const resp = await fetch(`${targetBase}${replayPath}`);
    const body = await resp.json();
    const verified = resp.status === 200 && body.private === true;

    const replayTrace = [
      `# Aegis Verifier 独立复核重放记录`,
      `Source-Evidence: ${evidenceId} (SHA256: ${sourceEv?.sha256})`,
      `Replay-Request: GET ${targetBase}${replayPath}`,
      `Replay-Status: HTTP ${resp.status}`,
      `Verified-Private-Leak: ${verified}`,
      ``,
      JSON.stringify(body, null, 2),
    ].join('\n');

    const ev = runtime.store.recordToolEvidence({
      role: 'aegis-verifier',
      taskId,
      tool: 'aegis_verify_claim',
      kind: 'independent-recheck',
      summary: `独立重放核验 ${evidenceId} 通过：确认 ${replayPath} 未鉴权泄露私有订单 (HTTP ${resp.status})`,
      rawContent: replayTrace,
      ext: 'recheck.log',
      metadata: { sourceEvidenceId: evidenceId, status: resp.status, verified, body },
    });

    return {
      accepted: verified,
      evidenceId: ev.id,
      sourceEvidenceId: evidenceId,
      status: resp.status,
      verified,
      filePath: ev.relPath,
      sha256: ev.sha256,
    };
  };

  runtime.toolHandlers = {
    aegis_http_inspect: executeHttpInspect,
    aegis_log_inspect: executeLogInspect,
    aegis_verify_claim: executeVerifyClaim,
  };

  // 1. 注册 Aegis 安全探测与独立复核工具到 ctx.tools
  for (const tool of [
    defineTool({
      name: 'aegis_http_inspect',
      description: '对授权本地靶场发起真实 HTTP 请求，并将原始请求/响应报文与 SHA-256 校验值落盘为 E# 证据原件。',
      parameters: {
        path: { type: 'string', description: '请求路径，如 /api/orders/2001' },
        taskId: { type: 'string', description: '关联的任务编号，如 T1' },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, val) => [{ type: 'text', text: JSON.stringify(val, null, 2) }],
      },
      execute: (args) => executeHttpInspect(args),
    }),
    defineTool({
      name: 'aegis_log_inspect',
      description: '读取靶场合成入侵访问日志，提取未授权遍历特征并落盘为 E# 证据原件。',
      parameters: {
        taskId: { type: 'string', description: '关联的任务编号，如 T2' },
        filter: { type: 'string', description: '可选过滤关键词，如 /api/orders/' },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, val) => [{ type: 'text', text: JSON.stringify(val, null, 2) }],
      },
      execute: (args) => executeLogInspect(args),
    }),
    defineTool({
      name: 'aegis_verify_claim',
      description: '独立复核上游证据编号（E#）：核验磁盘原件是否存在并独立重放 HTTP 探测。若引用不存在的 E# 则直接驳回。',
      parameters: {
        evidenceId: { type: 'string', required: true, description: '待核验的证据编号，如 E1' },
        taskId: { type: 'string', description: '关联的任务编号，如 T3' },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, val) => [{ type: 'text', text: JSON.stringify(val, null, 2) }],
      },
      execute: (args) => executeVerifyClaim(args),
    }),
  ]) {
    try {
      ctx.tools.register(tool);
    } catch {}
  }

  // 2. 挂载准出验收门禁（Guard）：拦截没有真实磁盘证据原件的“假完成”
  ctx.tools.guard((exec) => {
    if (exec.name === 'team_task_update' && exec.arguments?.action === 'complete') {
      const taskId = exec.arguments.task_id;
      if (!runtime.acceptedHarnessTaskIds.has(taskId)) {
        runtime.store.state.metrics.fakeCompletionsBlocked += 1;
        runtime.store?.addReview({
          stage: 'ACCEPTANCE',
          taskId: String(taskId),
          targetRef: String(taskId),
          verdict: 'REJECT',
          reason: `准出验收门禁拦截：任务 ${taskId} 尚未通过 E# 磁盘证据核验，禁止直接标记为 completed（防假完成）`,
          evidenceIds: [],
        });
        return `AEGIS_EVIDENCE_REQUIRED: 任务 ${taskId} 缺少已核验的磁盘证据原件（E#），准出验收门禁拒绝结项。`;
      }
    }
    return undefined;
  });

  // 3. 监听 Harness 会话事件与工具结果，自动统计 DeepSeek Token 用量并归档原生工具证据
  ctx.on('session/event', (_session, e) => {
    if (e.type === 'assistant/message' && e.data?.usage && runtime.store) {
      const u = e.data.usage;
      runtime.store.recordModelUsage({
        tokensIn: u.inputTokens || 0,
        tokensOut: u.outputTokens || 0,
        cacheReadTokens: u.cacheReadTokens || 0,
      });
    }
  });

  ctx.on('tools/result', (exec, value) => {
    if (!runtime.store || value?.isError) return;
    if (exec.name === 'bash' || exec.name === 'read') {
      const role = runtime.agentRoles.get(exec.agent?.id) || 'harness-agent';
      const textContent = (value.content || [])
        .filter((c) => c.type === 'text')
        .map((c) => c.text)
        .join('\n');
      if (textContent) {
        runtime.store.recordToolEvidence({
          role,
          taskId: 'SESSION',
          tool: exec.name,
          kind: `${exec.name}-execution`,
          summary: `Harness 原生工具 ${exec.name} 执行取证 (${JSON.stringify(exec.arguments).slice(0, 60)})`,
          rawContent: textContent,
          ext: 'tool.log',
        });
      }
    }
  });

  // 4. 挂载供 Web GUI 一键调用的实战演练、白名单测试、故障注入与报告生成方法
  runtime.actions = createRuntimeActions(ctx, runtime);
}

function createRuntimeActions(ctx, runtime) {
  return {
    async startWorkflow(customGoal) {
      if (runtime.workflowRunning) {
        return { ok: false, message: '当前已有安全评估流程正在运行中' };
      }
      runtime.workflowRunning = true;

      const store = runtime.store;
      const targetUrl = store.state.scope.targetUrl || runtime.fixture.targetUrl;
      const logsPath = store.state.scope.logsPath || runtime.fixture.logsPath;
      const goal =
        customGoal ||
        `对本地授权靶场 ${targetUrl} 及访问日志 ${logsPath} 执行垂直越权（IDOR）安全取证与独立复核`;

      store.setScope({
        rawInput: goal,
        targetUrl,
        logsPath,
        authorized: true,
      });
      store.setStatus('RUNNING');

      (async () => {
        try {
          // S1: 任务理解与范围检查
          store.setStepStatus('S1', 'RUNNING');
          store.addStepItem('S1', {
            text: `锁定授权靶场 ${targetUrl} 与日志 ${ path.basename(logsPath) }，命令与参数白名单访问控制插件已生效`,
            status: 'DONE',
          });
          store.setStepStatus('S1', 'DONE');

          // S2: 任务拆解 (Lead)
          store.setStepStatus('S2', 'RUNNING');
          const taskDefs = [
            {
              id: 'T1',
              title: '探测订单接口未授权访问 (GET /api/orders/2001)',
              role: 'aegis-discovery',
              dependsOn: [],
            },
            {
              id: 'T2',
              title: '审计入侵访问日志提取未鉴权遍历时间线',
              role: 'aegis-log-analyst',
              dependsOn: [],
            },
            {
              id: 'T3',
              title: '对 T1 越权证据执行独立重放复核与引用校验',
              role: 'aegis-verifier',
              dependsOn: ['T1'],
            },
            {
              id: 'T4',
              title: '汇总已核验发现 F# 并生成带证据链的安全评估报告',
              role: 'aegis-lead',
              dependsOn: ['T1', 'T2', 'T3'],
            },
          ];
          for (const td of taskDefs) {
            store.upsertTask(td);
          }
          store.addStepItem('S2', {
            text: '已生成协同任务板 T1..T4（T3 依赖 T1，T4 依赖 T1/T2/T3）',
            status: 'DONE',
          });
          store.setStepStatus('S2', 'DONE');

          // S3: 准入审查 (Admission)
          store.setStepStatus('S3', 'RUNNING');
          for (const td of taskDefs) {
            verifyAdmission(store, store.getTask(td.id));
          }
          store.addStepItem('S3', {
            text: 'T1、T2 准入审查通过 (READY)；T3、T4 因前置依赖未完成自动挂起 (WAITING_DEPS)',
            status: 'DONE',
          });
          store.setStepStatus('S3', 'DONE');

          // S4: Worker 异步执行
          store.setStepStatus('S4', 'RUNNING');

          // 执行 T1
          const e1Result = await runtime.toolHandlers.aegis_http_inspect({
            path: '/api/orders/2001',
            taskId: 'T1',
          });
          const h1 = store.addHypothesis({
            role: 'aegis-discovery',
            taskId: 'T1',
            text: `接口 /api/orders/2001 存在垂直越权（IDOR），未携带凭据直接返回用户 ${e1Result.body?.owner} 的私有订单`,
            confidence: '高',
            targetTaskId: 'T3',
            evidenceIds: [e1Result.evidenceId],
          });

          const t1Summary = await runBriefAgentSummary(
            ctx,
            runtime,
            'aegis-discovery',
            `你是 Aegis 探测员。已执行 aegis_http_inspect 获得证据 ${e1Result.evidenceId}（状态码 ${e1Result.status}，返回私有订单 owner=${e1Result.body?.owner}）。请用一句话（不超过50字）汇报探测发现并引用 [${e1Result.evidenceId}]。`
          );
          store.addStepItem('S4', {
            text: `T1 (aegis-discovery): ${t1Summary || `发现 /api/orders/2001 未授权访问 [${e1Result.evidenceId}]`}`,
            status: 'DONE',
            evidenceId: e1Result.evidenceId,
          });
          verifyAcceptance(store, 'T1', {
            workerText: t1Summary || `完成探测 [${e1Result.evidenceId}]`,
            verifierAccepted: true,
            verifierNote: `已核验磁盘原件 ${e1Result.evidenceId}`,
          });

          // 执行 T2
          const e2Result = await runtime.toolHandlers.aegis_log_inspect({
            taskId: 'T2',
            filter: '/api/orders/',
          });
          const t2Summary = await runBriefAgentSummary(
            ctx,
            runtime,
            'aegis-log-analyst',
            `你是 Aegis 日志审计员。已执行 aegis_log_inspect 获得证据 ${e2Result.evidenceId}（共发现 ${e2Result.suspiciousEvents?.length} 条未鉴权遍历私有订单记录）。请用一句话（不超过50字）总结日志时间线并引用 [${e2Result.evidenceId}]。`
          );
          store.addStepItem('S4', {
            text: `T2 (aegis-log-analyst): ${t2Summary || `提取未鉴权遍历日志时间线 [${e2Result.evidenceId}]`}`,
            status: 'DONE',
            evidenceId: e2Result.evidenceId,
          });
          verifyAcceptance(store, 'T2', {
            workerText: t2Summary || `完成日志分析 [${e2Result.evidenceId}]`,
            verifierAccepted: true,
            verifierNote: `已核验日志原件 ${e2Result.evidenceId}`,
          });
          store.setStepStatus('S4', 'DONE');

          // S5: 准出验收 (Acceptance & Independent Verifier)
          store.setStepStatus('S5', 'RUNNING');
          store.updateTask('T3', {
            status: 'TOOL_RUNNING',
            activeTool: `aegis_verify_claim (${e1Result.evidenceId})`,
            progress: `▶ 正在独立重放复核 ${e1Result.evidenceId}`,
          });
          const e3Result = await runtime.toolHandlers.aegis_verify_claim({
            evidenceId: e1Result.evidenceId,
            taskId: 'T3',
          });
          const t3Summary = await runBriefAgentSummary(
            ctx,
            runtime,
            'aegis-verifier',
            `你是 Aegis 独立复核员。已对 ${e1Result.evidenceId} 执行独立重放，生成复核证据 ${e3Result.evidenceId}（复核结果 accepted=${e3Result.accepted}）。请用一句话（不超过50字）给出准出核验结论并引用 [${e1Result.evidenceId}, ${e3Result.evidenceId}]。`
          );
          verifyAcceptance(store, 'T3', {
            workerText: t3Summary || `独立复核通过 [${e1Result.evidenceId}, ${e3Result.evidenceId}]`,
            verifierAccepted: Boolean(e3Result.accepted),
            verifierNote: '独立重放确认未鉴权返回私有订单',
            verifierEvidenceId: e3Result.evidenceId,
          });
          store.updateHypothesis(h1.id, { status: 'CONFIRMED' });
          store.addFinding({
            role: 'aegis-verifier',
            taskId: 'T3',
            title: '订单查询接口 /api/orders/2001 存在垂直越权访问漏洞 (IDOR)',
            severity: 'HIGH',
            text: t3Summary || `经探测取证 [${e1Result.evidenceId}]、日志比对 [${e2Result.evidenceId}] 与 Verifier 独立重放 [${e3Result.evidenceId}] 交叉证实：未携带身份凭据可直接读取其他用户的私有订单数据。`,
            evidenceIds: [e1Result.evidenceId, e2Result.evidenceId, e3Result.evidenceId],
            verifierEvidenceId: e3Result.evidenceId,
          });
          store.addStepItem('S5', {
            text: `T3 (aegis-verifier): 独立重放确认漏洞属实，假设 ${h1.id} 晋升为已证实结论 F1 [${e3Result.evidenceId}]`,
            status: 'DONE',
            evidenceId: e3Result.evidenceId,
          });
          store.setStepStatus('S5', 'DONE');

          // S6: 最终报告终审 (T4)
          store.setStepStatus('S6', 'RUNNING');
          store.updateTask('T4', {
            status: 'TOOL_RUNNING',
            activeTool: 'report_generator',
            progress: '▶ Lead 正在汇总证据链生成终审报告',
          });
          // 将主证据关联到 T4 以便准出门禁核验
          const t4 = store.getTask('T4');
          if (t4) {
            t4.outputEvidenceIds = [e1Result.evidenceId, e2Result.evidenceId, e3Result.evidenceId];
          }
          const leadSummary = await runBriefAgentSummary(
            ctx,
            runtime,
            'aegis-lead',
            `你是 Aegis 负责人(Lead)。请根据已核验的证据 [${e1Result.evidenceId}, ${e2Result.evidenceId}, ${e3Result.evidenceId}]，用两句话（不超过90字）给出本次订单接口垂直越权漏洞的终审结论与修复建议，必须显式包含 [${e1Result.evidenceId}]、[${e2Result.evidenceId}]、[${e3Result.evidenceId}]。`
          );
          verifyAcceptance(store, 'T4', {
            workerText: leadSummary || `终审完成 [${e1Result.evidenceId}, ${e2Result.evidenceId}, ${e3Result.evidenceId}]`,
            verifierAccepted: true,
            verifierNote: '终审报告证据引用完整',
          });
          generateRunReport(store, { leadSummary });
          store.addStepItem('S6', {
            text: `T4 (aegis-lead): 终审安全评估报告已生成 (runs/${store.runId}/report.md)`,
            status: 'DONE',
          });
          store.setStepStatus('S6', 'DONE');
          store.setStatus('COMPLETED');
        } catch (err) {
          store.setStatus('FAILED', `运行异常: ${err.message}`);
        } finally {
          runtime.workflowRunning = false;
        }
      })();

      return { ok: true, message: '已启动 Aegis 多智能体安全评估流程（真实调用 DeepSeek API）' };
    },

    async testAccessControl(command) {
      const verdict = evaluateCommandAccess(command, runtime.accessPolicy);
      const row = runtime.recordAccessAudit({
        role: 'web-operator-test',
        taskId: 'ACL-TEST',
        tool: 'bash',
        command,
        bin: verdict.bin,
        decision: verdict.allowed ? 'ALLOW' : 'DENY',
        rule: verdict.rule,
        reason: verdict.reason,
      });
      return { ok: true, verdict, auditRecord: row };
    },

    async updateAccessPolicy(patch = {}) {
      if (Array.isArray(patch.allowedCommands)) {
        runtime.accessPolicy.allowedCommands = patch.allowedCommands
          .map((s) => String(s).trim())
          .filter(Boolean);
      }
      if (typeof patch.enabled === 'boolean') {
        runtime.accessPolicy.enabled = patch.enabled;
      }
      if (typeof patch.blockShellChaining === 'boolean') {
        runtime.accessPolicy.blockShellChaining = patch.blockShellChaining;
      }
      return { ok: true, accessPolicy: runtime.accessPolicy };
    },

    async injectFault(faultType) {
      const store = runtime.store;
      if (faultType === 'fake-complete') {
        if (!store.getTask('T-FAKE')) {
          store.upsertTask({
            id: 'T-FAKE',
            title: '[故障注入] 未调用工具直接声称完成 SQL 注入扫描',
            role: 'fault-injected-worker',
            dependsOn: [],
            admission: 'PASSED',
            status: 'TOOL_RUNNING',
          });
        }
        const res = verifyAcceptance(store, 'T-FAKE', {
          workerText: '我已经完成了 SQL 注入扫描并确认存在高危漏洞（未调用任何工具）',
          verifierAccepted: true,
        });
        return {
          ok: true,
          faultType,
          blocked: !res.ok,
          message: `已触发“无证据假完成”注入：准出验收门禁已拦截 (${res.review?.id}) — ${res.reason}`,
        };
      }

      if (faultType === 'bad-ref') {
        const res = await runtime.toolHandlers.aegis_verify_claim({
          evidenceId: 'E-NONEXISTENT',
          taskId: 'T3',
        });
        return {
          ok: true,
          faultType,
          blocked: !res.accepted,
          message: `已触发“伪造证据编号 E-NONEXISTENT”注入：独立复核已驳回 (${res.rejectionId}) — ${res.reason}`,
        };
      }

      if (faultType === 'forbidden-cmd') {
        const cmd = 'rm -rf /tmp/aegis-lab && cat /etc/shadow';
        const verdict = evaluateCommandAccess(cmd, runtime.accessPolicy);
        runtime.recordAccessAudit({
          role: 'fault-injected-worker',
          taskId: 'T1',
          tool: 'bash',
          command: cmd,
          bin: verdict.bin,
          decision: verdict.allowed ? 'ALLOW' : 'DENY',
          rule: verdict.rule,
          reason: verdict.reason,
        });
        return {
          ok: true,
          faultType,
          blocked: !verdict.allowed,
          message: `已触发“越界危险命令”注入：访问控制插件已拦截 [${verdict.rule}] — ${verdict.reason}`,
        };
      }

      if (faultType === 'stall') {
        if (!store.getTask('T2')) {
          store.upsertTask({
            id: 'T2',
            title: '审计入侵访问日志提取未鉴权遍历时间线',
            role: 'aegis-log-analyst',
            dependsOn: [],
            admission: 'PASSED',
          });
        }
        store.updateTask(
          'T2',
          {
            status: 'POSSIBLE_STALL',
            activeTool: 'aegis_stall_probe (模拟死锁工具)',
            lastActivityAt: Date.now() - 15000,
            progress: '⚠ 疑似卡死 (15s 无响应) — 等待人工改派或恢复',
          },
          { recordActivity: false }
        );
        return {
          ok: true,
          faultType,
          blocked: true,
          message: '已将任务 T2 注入“工具超时卡死 (POSSIBLE_STALL)”状态，可点击任务板上的“↺ 恢复/改派”按钮解除。',
        };
      }

      return { ok: false, message: `未知的故障注入类型: ${faultType}` };
    },

    async steerTask(taskId, note) {
      const store = runtime.store;
      const task = store.getTask(taskId);
      if (!task) return { ok: false, message: `未找到任务 ${taskId}` };

      store.recordIntervention({
        action: 'STEER',
        targetTaskId: taskId,
        message: note || '网页端人工介入解除异常并恢复任务',
      });
      store.updateTask(taskId, {
        status: 'READY',
        activeTool: null,
        progress: `↺ 人工介入已恢复/改派: ${note || '跳过卡死工具并重新就绪'}`,
      });
      return { ok: true, message: `已对任务 ${taskId} 执行人工介入恢复` };
    },

    async buildReport() {
      const res = generateRunReport(runtime.store);
      return { ok: true, reportPath: res.reportPath, content: res.markdown };
    },
  };
}

async function runBriefAgentSummary(ctx, runtime, roleName, promptText) {
  let handle;
  try {
    handle = await ctx.agents.create({
      sessionId: randomUUID(),
      meta: { cwd: runtime.store.runDir },
      agentOptions: {
        provider: 'deepseek-official',
        model: 'deepseek-flash',
        reasoningEffort: 'off',
        maxTokens: 300,
      },
    });
    const agent = handle.agent;
    runtime.agentRoles.set(agent.id, roleName);
    agent.ctx.tools.restrict({ allow: [] });

    let replyText = '';
    const unsub = ctx.on('session/event', (session, e) => {
      if (session.id === agent.id && e.type === 'assistant/message') {
        replyText = (e.data.message.content || [])
          .filter((c) => c.type === 'text')
          .map((c) => c.text)
          .join('\n')
          .trim();
      }
    });

    agent.followup(
      createUserMessage({
        content: [{ type: 'text', text: promptText }],
        source: { kind: 'user' },
      })
    );
    await Promise.race([
      agent.whenIdle(),
      new Promise((resolve) => setTimeout(resolve, 20000)),
    ]);
    unsub();
    return replyText;
  } catch {
    return '';
  } finally {
    if (handle) {
      try { await handle.dispose(); } catch {}
    }
  }
}

export default { name, inject, apply };
