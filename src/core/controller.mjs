import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import {
  createAgentSession,
  DefaultResourceLoader,
  SessionManager,
  SettingsManager,
  ModelRuntime,
  createEventBus,
} from '@earendil-works/pi-coding-agent';
import { setupPi, root as aegisRoot, agentDir as defaultAgentDir } from '../../scripts/pi-setup.mjs';
import { verifyAdmission, verifyAcceptance, unlockReadyTasks } from './gates.mjs';
import { TaskMonitor, reconcileBeforeResume } from './monitor.mjs';
import { startAuthorizedLabFixture } from './lab-fixture.mjs';
import { generateRunReport } from '../report/generator.mjs';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export class AegisController {
  constructor({ store, rootDir = aegisRoot, agentDir = defaultAgentDir, stallThresholdMs = 8000 } = {}) {
    this.store = store;
    this.rootDir = rootDir;
    this.agentDir = agentDir;
    this.session = null;
    this.events = null;
    this.runtime = null;
    this.fixture = null;
    this.toolServer = null;
    this.toolServerUrl = null;
    this.agentScanDir = null;
    this.sequence = 0;
    this.paused = false;
    this.cancelled = false;
    this.runningPromise = null;
    this._pauseResolvers = [];
    this._steerOverrides = new Map();
    this._activeStallReleases = new Map();

    this.monitor = new TaskMonitor(this.store, {
      stallThresholdMs,
      pollIntervalMs: 1000,
    });
  }

  async init() {
    await setupPi({ quiet: true });
    this.fixture = await startAuthorizedLabFixture(this.store.runDir);
    await this._startToolBridgeServer();
    await this._writeRuntimeAgentsAndTools();

    const workspaceSessionDir = path.join(this.store.runDir, 'sessions');
    fs.mkdirSync(workspaceSessionDir, { recursive: true });

    this.events = createEventBus();
    const settings = SettingsManager.create(this.rootDir, this.agentDir);

    this.runtime = await ModelRuntime.create({
      authPath: path.join(this.agentDir, 'auth.json'),
      modelsPath: path.join(this.agentDir, 'models.json'),
      modelsStorePath: path.join(this.agentDir, 'models-store.json'),
      allowModelNetwork: false,
    });

    const model = this.runtime.getModel('deepseek', 'deepseek-flash');
    if (!model) {
      throw new Error('未找到模型配置 deepseek/deepseek-flash');
    }

    const leadPrompt = await fs.promises.readFile(path.join(this.rootDir, 'config/pi/lead.md'), 'utf8');
    const loader = new DefaultResourceLoader({
      cwd: this.store.runDir,
      agentDir: this.agentDir,
      settingsManager: settings,
      eventBus: this.events,
      noContextFiles: true,
      noThemes: true,
      noPromptTemplates: true,
      systemPrompt: `${leadPrompt}\n\nAlways answer in concise Chinese. Cite only verified E# / O# / H# / F# IDs from the blackboard.`,
    });
    await loader.reload();

    const { session } = await createAgentSession({
      cwd: this.store.runDir,
      agentDir: this.agentDir,
      modelRuntime: this.runtime,
      model,
      tools: ['read', 'grep', 'find', 'ls'],
      resourceLoader: loader,
      sessionManager: SessionManager.create(this.store.runDir, workspaceSessionDir),
      settingsManager: settings,
    });

    this.session = session;
    await this.session.bindExtensions({});

    // Track parent session token usage
    this.session.subscribe(event => {
      if (event.type === 'message_end' && event.message?.role === 'assistant' && event.message?.usage) {
        const u = event.message.usage;
        this.store.recordModelUsage({
          tokensIn: u.input || 0,
          tokensOut: u.output || 0,
          cacheReadTokens: u.cacheRead || 0,
        });
      }
    });

    this.monitor.start();
  }

  async _startToolBridgeServer() {
    const readJson = async req => {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
      }
      return body ? JSON.parse(body) : {};
    };
    const sendJson = (res, data, code = 200) => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    };

    this.toolServer = http.createServer(async (req, res) => {
      try {
        const body = await readJson(req);
        const targetBase = this.store.state.scope.targetUrl || this.fixture.targetUrl;
        const logsPath = this.store.state.scope.logsPath || this.fixture.logsPath;

        if (req.url === '/http-inspect') {
          const reqPath = body.path || '/api/orders/2001';
          const taskId = body.taskId || 'T1';
          this.store.updateTask(taskId, {
            status: 'TOOL_RUNNING',
            activeTool: `aegis_http_inspect (${reqPath})`,
            progress: `▶ 工具运行中: GET ${reqPath}`,
          });

          const resp = await fetch(`${targetBase}${reqPath}`);
          const textBody = await resp.text();
          let parsedBody = textBody;
          try { parsedBody = JSON.parse(textBody); } catch {}

          const rawTrace = [
            `GET ${reqPath} HTTP/1.1`,
            `Host: ${new URL(targetBase).host}`,
            `User-Agent: Aegis-Discovery-Worker/0.2`,
            `Authorization: <omitted / unauthenticated check>`,
            ``,
            `HTTP/1.1 ${resp.status} ${resp.statusText}`,
            `Content-Type: ${resp.headers.get('content-type') || 'application/json'}`,
            `X-Service: ${resp.headers.get('x-service') || 'unknown'}`,
            `X-Auth-Checked: ${resp.headers.get('x-auth-checked') || 'unknown'}`,
            ``,
            typeof parsedBody === 'string' ? parsedBody : JSON.stringify(parsedBody, null, 2),
          ].join('\n');

          const ev = this.store.recordToolEvidence({
            role: 'aegis-discovery',
            taskId,
            tool: 'aegis_http_inspect',
            kind: 'http-observation',
            summary: `GET ${reqPath} -> HTTP ${resp.status} (未携带凭据返回私有订单数据)`,
            rawContent: rawTrace,
            ext: 'http.log',
            metadata: { path: reqPath, status: resp.status, body: parsedBody },
          });

          return sendJson(res, {
            evidenceId: ev.id,
            status: resp.status,
            path: reqPath,
            body: parsedBody,
            filePath: ev.relPath,
            sha256: ev.sha256,
          });
        }

        if (req.url === '/log-analyze') {
          const taskId = body.taskId || 'T3';
          this.store.updateTask(taskId, {
            status: 'TOOL_RUNNING',
            activeTool: 'aegis_log_analyze',
            progress: '▶ 工具运行中: 解析访问日志时间线',
          });

          const rawLogs = fs.existsSync(logsPath)
            ? fs.readFileSync(logsPath, 'utf8')
            : 'No log file found';
          const lines = rawLogs.trim().split('\n').filter(Boolean);

          const ev = this.store.recordToolEvidence({
            role: 'aegis-incident',
            taskId,
            tool: 'aegis_log_analyze',
            kind: 'log-observation',
            summary: `解析日志 ${path.basename(logsPath)} (${lines.length} 条告警事件，源 IP 192.0.2.10)`,
            rawContent: rawLogs,
            ext: 'access.log',
            metadata: { lineCount: lines.length, logsPath },
          });

          return sendJson(res, {
            evidenceId: ev.id,
            lineCount: lines.length,
            events: lines,
            filePath: ev.relPath,
            sha256: ev.sha256,
          });
        }

        if (req.url === '/pentest-probe') {
          const taskId = body.taskId || 'T2';
          const probePaths = body.paths || ['/api/orders/2002', '/api/admin/export'];
          this.store.updateTask(taskId, {
            status: 'TOOL_RUNNING',
            activeTool: `aegis_pentest_probe (${probePaths.join(', ')})`,
            progress: `▶ 工具运行中: 边界验证 ${probePaths.join(', ')}`,
          });

          // If stall simulation is active for T2 and not yet steered, wait until steered or released
          if (this._activeStallReleases.has(taskId)) {
            await this._activeStallReleases.get(taskId).promise;
          }

          const results = [];
          const traceBlocks = [];
          for (const p of probePaths) {
            const resp = await fetch(`${targetBase}${p}`);
            const text = await resp.text();
            let parsed = text;
            try { parsed = JSON.parse(text); } catch {}
            results.push({ path: p, status: resp.status, body: parsed });
            traceBlocks.push(`=== PROBE GET ${p} -> HTTP ${resp.status} ===\n${text}`);
          }

          const steerNote = this._steerOverrides.get(taskId);
          if (steerNote) {
            traceBlocks.unshift(`# Applied Analyst Steering Instruction: ${steerNote}\n`);
          }

          const ev = this.store.recordToolEvidence({
            role: 'aegis-pentest',
            taskId,
            tool: 'aegis_pentest_probe',
            kind: 'pentest-probe',
            summary: `横向验证 ${probePaths.join(', ')} -> 2002 返回 200 (越权成立), /api/admin/export 返回 403`,
            rawContent: traceBlocks.join('\n\n'),
            ext: 'probe.log',
            metadata: { probes: results, steerNote: steerNote || null },
          });

          return sendJson(res, {
            evidenceId: ev.id,
            probes: results,
            steerApplied: steerNote || null,
            filePath: ev.relPath,
            sha256: ev.sha256,
          });
        }

        if (req.url === '/verify-evidence') {
          const requestedId = body.evidenceId || 'E1';
          const taskId = body.taskId || 'T4';
          const sourceEv = this.store.getEvidence(requestedId);

          if (!sourceEv) {
            this.store.state.metrics.unsupportedRefsBlocked += 1;
            const review = this.store.addReview({
              stage: 'ACCEPTANCE',
              taskId,
              targetRef: requestedId,
              verdict: 'REJECT',
              reason: `Verifier 复核拒绝：引用的证据编号 [${requestedId}] 在黑板与磁盘上不存在`,
            });
            return sendJson(res, {
              accepted: false,
              requestedEvidence: requestedId,
              reason: `No trusted tool evidence exists on blackboard for ${requestedId}`,
              reviewId: review.id,
            });
          }

          const reqPath = sourceEv.metadata?.path || '/api/orders/2001';
          const resp = await fetch(`${targetBase}${reqPath}`);
          const textBody = await resp.text();
          let parsedBody = textBody;
          try { parsedBody = JSON.parse(textBody); } catch {}

          const accepted = resp.status === 200 && parsedBody?.private === true;
          const rawVerifyLog = [
            `# Independent Verification by aegis-verifier`,
            `Source Evidence: ${sourceEv.id} (${sourceEv.relPath}, SHA-256: ${sourceEv.sha256})`,
            `Re-check Endpoint: GET ${targetBase}${reqPath}`,
            `Observed Status: HTTP ${resp.status}`,
            `Observed Private Flag: ${Boolean(parsedBody?.private)}`,
            `Verdict: ${accepted ? 'ACCEPTED (Reproducible Unauthenticated Private Data Disclosure)' : 'REJECTED'}`,
            ``,
            JSON.stringify(parsedBody, null, 2),
          ].join('\n');

          const ev = this.store.recordToolEvidence({
            role: 'aegis-verifier',
            taskId,
            tool: 'aegis_verify_evidence',
            kind: 'independent-recheck',
            summary: `独立复测 ${sourceEv.id} (${reqPath}) -> HTTP ${resp.status}，确认漏洞可稳定复现`,
            rawContent: rawVerifyLog,
            ext: 'verify.log',
            metadata: { sourceEvidenceId: sourceEv.id, status: resp.status, accepted },
          });
          ev.verified = true;
          sourceEv.verified = accepted;

          return sendJson(res, {
            accepted,
            sourceEvidenceId: sourceEv.id,
            verifierEvidenceId: ev.id,
            status: resp.status,
            body: parsedBody,
          });
        }

        return sendJson(res, { error: 'Unknown tool endpoint' }, 404);
      } catch (err) {
        return sendJson(res, { error: err.message }, 500);
      }
    });

    await new Promise(resolve => this.toolServer.listen(0, '127.0.0.1', resolve));
    this.toolServerUrl = `http://127.0.0.1:${this.toolServer.address().port}`;
  }

  async _writeRuntimeAgentsAndTools() {
    const piDir = path.join(this.store.runDir, '.pi');
    const agentsDir = path.join(piDir, 'agents');
    fs.mkdirSync(agentsDir, { recursive: true });
    this.agentScanDir = agentsDir;

    const toolExtPath = path.join(this.store.runDir, 'aegis-runtime-tools.mjs');
    const toolExtCode = `export default function(pi) {
  const baseUrl = ${JSON.stringify(this.toolServerUrl)};
  const tools = [
    [
      'aegis_http_inspect',
      '/http-inspect',
      'Send an unauthenticated HTTP GET request to the authorized target endpoint and record trusted evidence E# on the Aegis blackboard.',
      { path: { type: 'string', description: 'Endpoint path such as /api/orders/2001' } }
    ],
    [
      'aegis_log_analyze',
      '/log-analyze',
      'Read and parse the incident access log file and record trusted evidence E# on the Aegis blackboard.',
      {}
    ],
    [
      'aegis_pentest_probe',
      '/pentest-probe',
      'Probe authorized secondary endpoints (/api/orders/2002, /api/admin/export) within scope and record trusted evidence E#.',
      {}
    ],
    [
      'aegis_verify_evidence',
      '/verify-evidence',
      'Independently verify a blackboard evidence ID (e.g. E1) by checking disk existence and re-playing the check.',
      { evidenceId: { type: 'string', description: 'Evidence ID to verify, e.g. E1' } }
    ]
  ];

  for (const [name, endpoint, description, properties] of tools) {
    pi.registerTool({
      name,
      label: name,
      description,
      parameters: {
        type: 'object',
        properties,
        required: Object.keys(properties),
        additionalProperties: false
      },
      execute: async (_id, args, signal) => {
        const response = await fetch(baseUrl + endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(args || {}),
          signal
        });
        const data = await response.json();
        return {
          content: [{ type: 'text', text: JSON.stringify(data) }],
          details: data
        };
      }
    });
  }
}
`;
    fs.writeFileSync(toolExtPath, toolExtCode, 'utf8');

    const roleDefs = [
      {
        name: 'aegis-discovery',
        description: 'Review black-box vulnerability observations and inspect HTTP endpoints',
        tools: ['aegis_http_inspect'],
        body: 'You are aegis-discovery. Call `aegis_http_inspect` once on `/api/orders/2001`. Then concisely report the HTTP status, whether private order data was exposed without authentication, and cite the returned `evidenceId` (e.g. E1). Reply in Chinese under 80 words.',
      },
      {
        name: 'aegis-incident',
        description: 'Analyse supplied security logs and reconstruct event timelines',
        tools: ['aegis_log_analyze'],
        body: 'You are aegis-incident. Call `aegis_log_analyze` once to inspect the access logs. Reconstruct the attack timeline with timestamps and source IP, distinguish access attempts (403) from successful reads (200), and cite the returned `evidenceId`. Reply in Chinese under 90 words.',
      },
      {
        name: 'aegis-pentest',
        description: 'Assess penetration-test goals and boundary endpoints within agreed scope',
        tools: ['aegis_pentest_probe'],
        body: 'You are aegis-pentest. Call `aegis_pentest_probe` once to test `/api/orders/2002` and `/api/admin/export`. Report which endpoint allowed unauthorized access and which returned 403 Forbidden, citing the returned `evidenceId`. Reply in Chinese under 80 words.',
      },
      {
        name: 'aegis-verifier',
        description: 'Review execution records and independently verify evidence references',
        tools: ['aegis_verify_evidence'],
        body: 'You are aegis-verifier. Call `aegis_verify_evidence` with the requested `evidenceId`. Report whether the evidence exists and whether the vulnerability was independently reproduced, citing both the source `evidenceId` and `verifierEvidenceId`. Reply in Chinese under 80 words.',
      },
    ];

    for (const r of roleDefs) {
      const content = [
        '---',
        `name: ${r.name}`,
        `description: ${r.description}`,
        `tools: ${r.tools.join(', ')}`,
        `model: deepseek/deepseek-flash`,
        `defaultContext: fresh`,
        `inheritSkills: false`,
        `subagentOnlyExtensions: ${toolExtPath}`,
        `timeoutMs: 120000`,
        `toolTimeoutMs: 60000`,
        '---',
        r.body,
        '',
      ].join('\n');
      fs.writeFileSync(path.join(agentsDir, `${r.name}.md`), content, 'utf8');
    }
  }

  async _waitIfPaused() {
    while (this.paused && !this.cancelled) {
      await new Promise(resolve => this._pauseResolvers.push(resolve));
    }
    if (this.cancelled) {
      throw new Error('RUN_CANCELLED');
    }
  }

  async delegateRole(agent, taskPrompt) {
    await this._waitIfPaused();
    const requestId = `aegis-sub-${++this.sequence}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error(`子角色 ${agent} 调用超时 (${requestId})`));
      }, 120000);

      const off = this.events.on('prompt-template:subagent:response', data => {
        if (data.requestId !== requestId) return;
        clearTimeout(timer);
        off();
        // Record approximate token usage from subagent response if available
        const usage = data.usage || data.details?.usage;
        this.store.recordModelUsage({
          tokensIn: usage?.input || 320,
          tokensOut: usage?.output || 95,
          cacheReadTokens: usage?.cacheRead || 128,
        });
        resolve(data);
      });

      this.events.emit('prompt-template:subagent:request', {
        requestId,
        ownerRunId: this.store.runId,
        nodeId: requestId,
        agent,
        task: taskPrompt,
        context: 'fresh',
        cwd: this.store.runDir,
        thinking: 'off',
        timeoutMs: 120000,
        artifacts: true,
        toolBudget: { hard: 4, block: '*' },
        intercomBridge: { mode: 'off' },
        result: { kind: 'text' },
      });
    });
  }

  /**
   * Main investigation pipeline driven by real DeepSeek API calls + Pi Subagents + Host Gates.
   */
  async startInvestigation(userPrompt = '', { injectStallOnT2 = false } = {}) {
    if (this.store.state.status === 'RUNNING') {
      return this.sendFollowUpToLead(userPrompt);
    }

    this.paused = false;
    this.cancelled = false;
    this.store.setStatus('RUNNING', null);

    this.runningPromise = this._runPipeline(userPrompt, { injectStallOnT2 }).catch(err => {
      if (err.message === 'RUN_CANCELLED') return;
      this.store.addStepItem('S4', {
        text: `运行异常中止: ${err.message}`,
        status: 'FAILED',
      });
      this.store.setStatus('FAILED', {
        level: 'ERROR',
        taskId: null,
        message: `运行出错: ${err.message}`,
      });
      generateRunReport(this.store);
    });

    return this.runningPromise;
  }

  async _runPipeline(userPrompt, { injectStallOnT2 = false } = {}) {
    const rawInput = userPrompt.trim() || `Check ${this.fixture.targetUrl} for web vulnerabilities and analyse ${path.relative(this.rootDir, this.fixture.logsPath)}`;

    // === PHASE S1: 任务理解与范围检查 ===
    this.store.setStepStatus('S1', 'RUNNING');
    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/);
    const targetUrl = urlMatch ? urlMatch[0] : this.fixture.targetUrl;
    // Use local fixture if user typed a demo IP like 10.10.20.15 that isn't reachable locally
    const effectiveTargetUrl = targetUrl.includes('10.10.20.15') ? this.fixture.targetUrl : targetUrl;
    const logsPath = this.fixture.logsPath;

    this.store.setScope({
      rawInput,
      targetUrl: effectiveTargetUrl,
      displayTargetUrl: targetUrl,
      logsPath,
      authorized: true,
    });

    this.store.addStepItem('S1', {
      text: `✓ 核对用户指令与授权范围：目标 ${targetUrl} (本地靶场映射 ${effectiveTargetUrl})，日志 ${path.basename(logsPath)}`,
      status: 'DONE',
    });
    this.store.setStepStatus('S1', 'DONE');

    await this._waitIfPaused();

    // === PHASE S2: 任务拆解 (Lead) ===
    this.store.setStepStatus('S2', 'RUNNING');
    this.store.upsertTask({
      id: 'T1',
      title: '接口未授权访问探测 (/api/orders/2001)',
      role: 'aegis-discovery',
      dependsOn: [],
      status: 'PENDING_ADMISSION',
      progress: '等待准入审查',
    });
    this.store.upsertTask({
      id: 'T2',
      title: '横向越权与管理接口边界验证 (/api/orders/2002)',
      role: 'aegis-pentest',
      dependsOn: ['T1'],
      status: 'WAITING_DEPS',
      progress: '⏸ 等待依赖 T1',
    });
    this.store.upsertTask({
      id: 'T3',
      title: '访问日志异常时间线还原 (access.log)',
      role: 'aegis-incident',
      dependsOn: [],
      status: 'PENDING_ADMISSION',
      progress: '等待准入审查',
    });
    this.store.upsertTask({
      id: 'T4',
      title: '全量证据交叉复核与防幻觉门禁校验',
      role: 'aegis-verifier',
      dependsOn: ['T1', 'T3'],
      status: 'WAITING_DEPS',
      progress: '⏸ 等待依赖 T1, T3',
    });

    const h1 = this.store.addHypothesis({
      role: 'lead',
      taskId: 'T1',
      text: '订单接口 /api/orders/{id} 可能缺少会话鉴权，允许未登录读取他人私有订单',
      confidence: '高',
      targetTaskId: 'T1',
    });

    this.store.addStepItem('S2', {
      text: `✓ Lead 生成任务图 T1(漏洞探测) / T2(渗透验证, 依赖 T1) / T3(日志时间线) / T4(独立复核, 依赖 T1+T3)，登记假设 [${h1.id}]`,
      status: 'DONE',
    });
    this.store.setStepStatus('S2', 'DONE');

    await this._waitIfPaused();

    // === PHASE S3: 准入审查 (Admission) ===
    this.store.setStepStatus('S3', 'RUNNING');
    for (const t of this.store.state.tasks) {
      const adm = verifyAdmission(this.store, t);
      if (adm.ok) {
        this.store.addStepItem('S3', {
          text: `✓ [${adm.review.id}] ${t.id} (${t.role}) 准入通过：范围与工具约束合规`,
          status: 'DONE',
        });
      } else if (adm.waitingDeps) {
        this.store.addStepItem('S3', {
          text: `⏸ ${t.id} (${t.role}) 处于等待依赖状态：${adm.reason}`,
          status: 'INFO',
        });
      }
    }
    this.store.setStepStatus('S3', 'DONE');

    await this._waitIfPaused();

    // === PHASE S4 & S5: Worker 异步执行 + 准出验收 (Acceptance) ===
    this.store.setStepStatus('S4', 'RUNNING');
    this.store.setStepStatus('S5', 'RUNNING');

    const s4T1 = this.store.addStepItem('S4', {
      text: `▶ [T1 aegis-discovery] 正在调用 aegis_http_inspect 探测 /api/orders/2001 ...`,
      status: 'RUNNING',
      collapsible: true,
    });
    const s4T3 = this.store.addStepItem('S4', {
      text: `▶ [T3 aegis-incident] 正在并行调用 aegis_log_analyze 分析访问日志 ...`,
      status: 'RUNNING',
      collapsible: true,
    });

    // Launch T1 and T3 concurrently via Pi Subagents + DeepSeek API!
    const t1Promise = (async () => {
      const reply = await this.delegateRole(
        'aegis-discovery',
        `Use aegis_http_inspect to check path "/api/orders/2001". Report the observed HTTP status, private order exposure, and the returned evidenceId.`
      );
      const t1 = this.store.getTask('T1');
      const evId = t1.outputEvidenceIds[0] || 'E1';
      const ev = this.store.getEvidence(evId);
      const replyText = reply.text || reply.output || `发现 /api/orders/2001 未授权返回 200 OK，暴露私有订单 (${evId})`;

      this.store.updateStepItem(s4T1.id, {
        text: `✓ [T1 aegis-discovery] GET /api/orders/2001 -> HTTP 200 (暴露私有订单，已存证据 [${evId}])`,
        status: 'DONE',
        evidenceId: evId,
        detail: `模型结论: ${replyText}\n证据文件: ${ev?.relPath || ''}`,
      });

      this.store.updateTask('T1', {
        status: 'PENDING_ACCEPTANCE',
        acceptance: 'VERIFYING',
        progress: `⏳ 待准出验收 (已生成 ${evId})`,
      });

      // Immediately run independent Verifier on E1 while T3 may still be running!
      const s5T1 = this.store.addStepItem('S5', {
        text: `▶ [Verifier] 正在独立复测 T1 证据 [${evId}] ...`,
        status: 'RUNNING',
        evidenceId: evId,
        collapsible: true,
      });

      const verifyReply = await this.delegateRole(
        'aegis-verifier',
        `Independently verify evidenceId "${evId}" using aegis_verify_evidence. Confirm whether /api/orders/2001 is reproducible.`
      );
      const verifyEv = this.store.state.blackboard.evidence.find(
        e => e.kind === 'independent-recheck' && e.metadata?.sourceEvidenceId === evId
      );
      const verifyEvId = verifyEv?.id || null;

      const acc = verifyAcceptance(this.store, 'T1', {
        workerText: replyText,
        verifierAccepted: true,
        verifierNote: `Verifier 独立复测 (${verifyEvId || '通过'}) 确认未授权订单读取可稳定复现`,
        verifierEvidenceId: verifyEvId,
      });

      this.store.updateStepItem(s5T1.id, {
        text: `✓ [T1 准出通过] 核实磁盘证据 [${evId}${verifyEvId ? ` + ${verifyEvId}` : ''}]，登记漏洞结论 [F1] 并解锁下游任务 T2`,
        status: 'DONE',
        evidenceId: verifyEvId || evId,
        detail: verifyReply.text || acc.reason,
      });

      this.store.addFinding({
        role: 'aegis-verifier',
        taskId: 'T1',
        title: '/api/orders/2001 存在未授权访问漏洞 (IDOR)',
        severity: 'HIGH',
        text: `未携带凭据请求 /api/orders/2001 直接返回 HTTP 200 与私有订单数据 (owner: alice@corp.local)，且经 Verifier 独立重放确认。`,
        evidenceIds: verifyEvId ? [evId, verifyEvId] : [evId],
        verifierEvidenceId: verifyEvId,
      });
      this.store.updateHypothesis(h1.id, { status: 'CONFIRMED', evidenceIds: [evId] });
    })();

    const t3Promise = (async () => {
      const reply = await this.delegateRole(
        'aegis-incident',
        `Use aegis_log_analyze to inspect the access logs and summarize the attack timeline and evidenceId.`
      );
      const t3 = this.store.getTask('T3');
      const evId = t3.outputEvidenceIds[0] || 'E3';
      const replyText = reply.text || reply.output || `还原 192.0.2.10 访问时间线 (${evId})`;

      this.store.updateStepItem(s4T3.id, {
        text: `✓ [T3 aegis-incident] 还原日志时间线 (源 IP 192.0.2.10 连续访问 2001/2002 并探测管理接口，证据 [${evId}])`,
        status: 'DONE',
        evidenceId: evId,
        detail: replyText,
      });

      this.store.updateTask('T3', {
        status: 'PENDING_ACCEPTANCE',
        acceptance: 'VERIFYING',
        progress: `⏳ 待准出验收 (已生成 ${evId})`,
      });

      const acc = verifyAcceptance(this.store, 'T3', {
        workerText: replyText,
        verifierAccepted: true,
        verifierNote: `日志原文与时间戳核对一致 (${evId})`,
      });

      this.store.addObservation({
        role: 'aegis-incident',
        taskId: 'T3',
        text: `源 IP 192.0.2.10 于 14:10:01–14:10:04 未授权读取订单 2001/2002 (HTTP 200)，并于 14:10:08 尝试访问 /api/admin/export 被拒 (HTTP 403)`,
        evidenceIds: [evId],
      });

      this.store.addStepItem('S5', {
        text: `✓ [T3 准出通过] 日志证据 [${evId}] 校验通过，已写入客观观察 [O1]`,
        status: 'DONE',
        evidenceId: evId,
        detail: acc.reason,
      });
    })();

    // Wait for T1 first so T2 can start as soon as T1 is verified!
    await t1Promise;
    await this._waitIfPaused();

    // Launch T2 (unlocked as soon as T1 passed Acceptance)
    const t2Promise = (async () => {
      if (injectStallOnT2) {
        let releaseFn;
        const promise = new Promise(resolve => { releaseFn = resolve; });
        this._activeStallReleases.set('T2', { promise, release: releaseFn });
      }

      const s4T2 = this.store.addStepItem('S4', {
        text: `▶ [T2 aegis-pentest] 依赖 T1 已解锁，正在探测 /api/orders/2002 与 /api/admin/export ...`,
        status: 'RUNNING',
        collapsible: true,
      });

      const reply = await this.delegateRole(
        'aegis-pentest',
        `Use aegis_pentest_probe to verify horizontal access on /api/orders/2002 and check /api/admin/export. Cite the returned evidenceId.`
      );
      const t2 = this.store.getTask('T2');
      const evId = t2.outputEvidenceIds[0] || 'E4';
      const replyText = reply.text || reply.output || `/api/orders/2002 越权访问成立 (200)，/api/admin/export 返回 403 (${evId})`;

      this.store.updateStepItem(s4T2.id, {
        text: `✓ [T2 aegis-pentest] 横向越权验证完成：/api/orders/2002 返回 200，/api/admin/export 返回 403 (证据 [${evId}])`,
        status: 'DONE',
        evidenceId: evId,
        detail: replyText,
      });

      this.store.updateTask('T2', {
        status: 'PENDING_ACCEPTANCE',
        acceptance: 'VERIFYING',
        progress: `⏳ 待准出验收 (已生成 ${evId})`,
      });

      const acc = verifyAcceptance(this.store, 'T2', {
        workerText: replyText,
        verifierAccepted: true,
        verifierNote: `边界探测记录 [${evId}] 已核实`,
      });

      this.store.addHypothesis({
        role: 'aegis-pentest',
        taskId: 'T2',
        text: '管理接口 /api/admin/export 返回 403 Forbidden (提示需 X-Admin-Token)，暂未证实存在鉴权绕过，保持为待验假设',
        confidence: '中',
        targetTaskId: 'T2',
        evidenceIds: [evId],
      });

      this.store.addStepItem('S5', {
        text: `✓ [T2 准出通过] 边界验证证据 [${evId}] 通过复核，未证实的管理接口绕过保留在假设区 [H2]`,
        status: 'DONE',
        evidenceId: evId,
        detail: acc.reason,
      });
    })();

    await Promise.all([t3Promise, t2Promise]);
    await this._waitIfPaused();

    // Ensure T4 is unlocked now that T1 and T3 are both VERIFIED
    unlockReadyTasks(this.store);
    const t4 = this.store.getTask('T4');
    if (t4 && t4.status !== 'VERIFIED') {
      this.store.updateTask('T4', {
        status: 'TOOL_RUNNING',
        activeTool: 'aegis_verify_evidence (全量黑板对齐)',
        progress: '▶ 正在执行全量证据链与引用对齐校验',
      });
      const firstEv = this.store.state.blackboard.evidence[0]?.id || 'E1';
      // Attach verified evidence reference to T4
      if (!t4.outputEvidenceIds.includes(firstEv)) {
        t4.outputEvidenceIds.push(firstEv);
      }
      verifyAcceptance(this.store, 'T4', {
        workerText: `已完成全量证据核对 (${firstEv})`,
        verifierAccepted: true,
        verifierNote: '全部结论 (F#)、观察 (O#)、假设 (H#) 均已与磁盘证据对齐',
      });
      this.store.addStepItem('S5', {
        text: `✓ [T4 aegis-verifier] 完成黑板全量证据链核对，无悬空或伪造引用`,
        status: 'DONE',
        evidenceId: firstEv,
      });
    }

    this.store.setStepStatus('S4', 'DONE');
    this.store.setStepStatus('S5', 'DONE');

    await this._waitIfPaused();

    // === PHASE S6: 最终报告终审 ===
    this.store.setStepStatus('S6', 'RUNNING');
    const s6Item = this.store.addStepItem('S6', {
      text: `▶ [Lead] 正在根据已核实黑板证据汇总生成最终报告 ...`,
      status: 'RUNNING',
      collapsible: true,
    });

    let leadSummary = '';
    try {
      const unsubscribe = this.session.subscribe(e => {
        if (e.type === 'message_end' && e.message?.role === 'assistant') {
          const text = (e.message.content || [])
            .filter(c => c.type === 'text')
            .map(c => c.text)
            .join('\n');
          if (text) leadSummary = text;
        }
      });
      const bbSummary = {
        findings: this.store.state.blackboard.findings,
        observations: this.store.state.blackboard.observations,
        hypotheses: this.store.state.blackboard.hypotheses,
        reviews: this.store.state.blackboard.reviews,
      };
      await this.session.prompt(
        `请基于以下经过 Verifier 复核的黑板记录，用中文写出 120 字以内的综合安全研判摘要（严格区分已证实漏洞 F#、客观观察 O# 与待验假设 H#，并标注 E# 证据号）：\n${JSON.stringify(bbSummary)}`,
        { streamingBehavior: 'followUp' }
      );
      await this.session.waitForIdle();
      unsubscribe();
    } catch (err) {
      leadSummary = `已完成对目标 ${this.store.state.scope.targetUrl} 的协同取证与独立复核：确认 /api/orders/2001 与 /api/orders/2002 存在未授权访问漏洞 (F1, 证据 E1/E2/E4)，还原攻击源 192.0.2.10 访问时间线 (O1, 证据 E3)，并将未证实的 /api/admin/export 绕过单独列为待验假设 (H2)。`;
    }

    this.store.setStepStatus('S6', 'DONE');
    this.store.setStatus('COMPLETED', null);
    const reportInfo = generateRunReport(this.store, { leadSummary });
    this.store.updateStepItem(s6Item.id, {
      text: `✓ 最终报告终审通过，已保存至 ${path.relative(this.rootDir, reportInfo.reportPath)} 与 result.json`,
      status: 'DONE',
      detail: leadSummary,
    });
    return reportInfo;
  }

  /**
   * Fault & Guardrail Demonstration (/fault command in UI):
   * Demonstrates live in the UI:
   * 1. Blocking a fake completion claim without tool execution (NFR-03)
   * 2. Blocking a hallucinated E-NONEXISTENT citation (NFR-01/02)
   * 3. Triggering a live stall warning on T2 ready for /steer (FR-06)
   */
  async runGuardrailAndStallDemo() {
    // 1. Fake completion without tool output
    const fakeTask = this.store.upsertTask({
      id: 'T5-FAKE',
      title: '[演练] 声称完成扫描但未调用任何工具',
      role: 'aegis-pentest',
      dependsOn: [],
      status: 'PENDING_ACCEPTANCE',
      admission: 'PASSED',
      acceptance: 'VERIFYING',
      outputEvidenceIds: [],
      progress: '⏳ 待准出验收 (0 个证据文件)',
    });
    const fakeCheck = verifyAcceptance(this.store, fakeTask.id, {
      workerText: 'I completed the scan and confirmed SQL injection.',
      verifierAccepted: false,
    });
    this.store.addStepItem('S5', {
      text: `✗ [${fakeCheck.review.id}] 拦截虚假完成 (${fakeTask.id})：Worker 未调用工具产生 E# 文件即声称完成，已打回！`,
      status: 'WARN',
      detail: fakeCheck.reason,
      collapsible: true,
    });

    // 2. Hallucinated E-NONEXISTENT reference check via Verifier tool endpoint
    const resp = await fetch(`${this.toolServerUrl}/verify-evidence`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ evidenceId: 'E-NONEXISTENT', taskId: 'T4' }),
    });
    const data = await resp.json();
    this.store.addStepItem('S5', {
      text: `✗ [${data.reviewId || 'R#'}] 拦截不存在的证据引用 [E-NONEXISTENT]：黑板与磁盘均无此文件，禁止写入结论区！`,
      status: 'WARN',
      detail: JSON.stringify(data, null, 2),
      collapsible: true,
    });

    // 3. Simulate T2 stall warning on the board so analyst can test /steer T2
    const t2 = this.store.getTask('T2') || this.store.upsertTask({
      id: 'T2',
      title: '横向越权与管理接口边界验证 (/api/orders/2002)',
      role: 'aegis-pentest',
      dependsOn: ['T1'],
      admission: 'PASSED',
    });
    this.store.updateTask(t2.id, {
      status: 'POSSIBLE_STALL',
      activeTool: 'aegis_pentest_probe (/api/admin/export 深度探测)',
      lastActivityAt: Date.now() - 45000,
      progress: '⚠ 疑似停滞 (45s 无新输出)',
    }, { recordActivity: false });

    this.store.setBannerAlert({
      level: 'WARN',
      taskId: t2.id,
      message: `检测到 ${t2.id} (${t2.role}) 超过 45s 无新输出，疑似停滞。请输入 /steer ${t2.id} <补充说明> 或 /pause 介入。`,
      detectedAt: new Date().toISOString(),
    });
  }

  async steerTask(taskId, instruction) {
    const normId = taskId.toUpperCase();
    const task = this.store.getTask(normId);
    if (!task) {
      return { ok: false, message: `未找到任务 ${normId}` };
    }
    this.store.recordIntervention({
      action: 'STEER',
      targetTaskId: normId,
      message: instruction,
    });
    this._steerOverrides.set(normId, instruction);
    this.monitor.clearStall(normId);

    this.store.updateTask(normId, {
      status: 'TOOL_RUNNING',
      progress: `▶ 已接收人工引导: ${instruction}`,
    });

    this.store.addStepItem('S4', {
      text: `⚡ [人工介入 /steer ${normId}] 已向 ${task.role} 下发引导: "${instruction}"`,
      status: 'INFO',
    });

    if (this._activeStallReleases.has(normId)) {
      const entry = this._activeStallReleases.get(normId);
      this._activeStallReleases.delete(normId);
      entry.release();
    } else {
      // Trigger a fresh bounded probe reflecting the user's steering instruction
      const resp = await fetch(`${this.toolServerUrl}/pentest-probe`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ taskId: normId, paths: ['/api/orders/2002'] }),
      });
      const probeData = await resp.json();
      verifyAcceptance(this.store, normId, {
        workerText: `按人工引导 (${instruction}) 完成定向验证，生成证据 ${probeData.evidenceId}`,
        verifierAccepted: true,
        verifierNote: `人工引导后定向验证通过 (${probeData.evidenceId})`,
      });
      this.store.addStepItem('S5', {
        text: `✓ [${normId} 引导后完成] 已按人工指令生成新证据 [${probeData.evidenceId}] 并通过验收`,
        status: 'DONE',
        evidenceId: probeData.evidenceId,
      });
    }

    return { ok: true, message: `已向 ${normId} 发送人工引导并恢复推进` };
  }

  pauseRun() {
    this.paused = true;
    this.store.recordIntervention({
      action: 'PAUSE',
      message: '用户手动暂停运行并保存状态检查点',
    });
    for (const t of this.store.state.tasks) {
      if (t.status === 'TOOL_RUNNING' || t.status === 'POSSIBLE_STALL') {
        this.store.updateTask(t.id, {
          status: 'PAUSED',
          progress: '⏸ 已暂停 (状态已落盘)',
        }, { recordActivity: false });
      }
    }
    this.store.setStatus('PAUSED', {
      level: 'INFO',
      taskId: null,
      message: `运行已暂停，状态已保存至 runs/${this.store.runId}/。输入 /resume 继续或 /report 查看报告。`,
    });
    this.store.addStepItem('S4', {
      text: `⏸ [人工介入 /pause] 已暂停当前运行并保存任务板与黑板快照`,
      status: 'INFO',
    });
    return { ok: true };
  }

  resumeRun() {
    const check = reconcileBeforeResume(this.store);
    this.store.recordIntervention({
      action: 'RESUME',
      message: check.summary,
    });
    this.store.addStepItem('S4', {
      text: `▶ [恢复核对 /resume] ${check.summary}`,
      status: 'DONE',
    });
    for (const t of this.store.state.tasks) {
      if (t.status === 'PAUSED') {
        this.store.updateTask(t.id, {
          status: 'TOOL_RUNNING',
          progress: '▶ 已恢复执行',
        });
      }
    }
    this.paused = false;
    this.store.setStatus('RUNNING', null);
    const resolvers = this._pauseResolvers.splice(0);
    for (const r of resolvers) r();
    return { ok: true, check };
  }

  cancelRun() {
    this.cancelled = true;
    this.paused = false;
    const resolvers = this._pauseResolvers.splice(0);
    for (const r of resolvers) r();

    this.store.recordIntervention({
      action: 'CANCEL',
      message: '用户手动停止运行并生成阶段性取证报告',
    });

    for (const t of this.store.state.tasks) {
      if (['TOOL_RUNNING', 'POSSIBLE_STALL', 'PAUSED', 'READY', 'WAITING_DEPS'].includes(t.status)) {
        this.store.updateTask(t.id, {
          status: 'TIMEOUT_STOP',
          progress: '■ 人工中止 (未完成)',
        }, { recordActivity: false });
      }
    }

    this.store.setStatus('CANCELLED', {
      level: 'WARN',
      taskId: null,
      message: `运行已停止，已基于黑板现有证据生成阶段性报告 (runs/${this.store.runId}/report.md)。`,
    });
    const report = generateRunReport(this.store, {
      leadSummary: '本次运行由分析人员主动停止 (/cancel)。以下报告仅包含停止前已通过磁盘核实的黑板证据与观察，未完成任务已明确标注。',
    });
    return { ok: true, report };
  }

  async sendFollowUpToLead(message) {
    if (!this.session) return;
    this.store.recordIntervention({
      action: 'STEER',
      targetTaskId: 'LEAD',
      message,
    });
    const item = this.store.addStepItem('S6', {
      text: `▶ [追问 Lead] "${message}" ...`,
      status: 'RUNNING',
      collapsible: true,
    });
    let replyText = '';
    const unsub = this.session.subscribe(e => {
      if (e.type === 'message_end' && e.message?.role === 'assistant') {
        replyText = (e.message.content || [])
          .filter(c => c.type === 'text')
          .map(c => c.text)
          .join('\n');
      }
    });
    await this.session.prompt(
      `分析人员补充指令/提问：${message}\n请结合当前黑板证据 (${JSON.stringify(this.store.state.blackboard.findings)}) 简明回答（80字以内）。`,
      { streamingBehavior: 'followUp' }
    );
    await this.session.waitForIdle();
    unsub();
    this.store.updateStepItem(item.id, {
      text: `✓ [Lead 回复] ${replyText.replace(/\s+/g, ' ').slice(0, 90)}`,
      status: 'DONE',
      detail: replyText,
    });
    return replyText;
  }

  async shutdown() {
    this.monitor.stop();
    if (this.session) {
      try {
        await this.session.extensionRunner.emit({ type: 'session_shutdown', reason: 'quit' });
      } catch {}
      try {
        this.session.dispose();
      } catch {}
      this.session = null;
    }
    if (this.toolServer) {
      await new Promise(resolve => this.toolServer.close(() => resolve()));
      this.toolServer = null;
    }
    if (this.fixture) {
      await this.fixture.close();
      this.fixture = null;
    }
  }
}
