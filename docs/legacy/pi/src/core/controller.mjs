import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { randomUUID, createHash } from 'node:crypto';
import { parseReview } from './review.mjs';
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
import { verifyAdmission, verifyAcceptance, unlockReadyTasks } from '../../../../../src/core/gates.mjs';
import { TaskMonitor, reconcileBeforeResume } from '../../../../../src/core/monitor.mjs';
import { startAuthorizedLabFixture } from '../../../../../src/core/lab-fixture.mjs';
import { generateRunReport } from '../../../../../src/report/generator.mjs';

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
    this.toolToken = randomUUID();
    this.toolCapabilities = new Map();
    this.pendingDelegates = new Set();
    this.runAbort = new AbortController();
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
        const capability = this.toolCapabilities.get((req.headers.authorization || '').replace(/^Bearer /,''));
        if (req.method !== 'POST' || !capability) return sendJson(res, {error:'Unauthorized'}, 401);
        if (!capability.endpoints.includes(req.url)) return sendJson(res, {error:'Role tool denied'}, 403);
        if (this.cancelled || this.store.state.status !== 'RUNNING') return sendJson(res, {error:'Run inactive'}, 409);
        await this._waitIfPaused();
        const body = await readJson(req);
        if (body.taskId && body.taskId !== capability.taskId) return sendJson(res,{error:'Task mismatch'},403);
        body.taskId = capability.taskId;
        const allowedPaths = new Set(['/api/orders/2001', '/api/orders/2002', '/api/admin/export']);
        if (body.path && !allowedPaths.has(body.path)) return sendJson(res, {error:'Endpoint outside demo scope'}, 403);
        if (body.paths && (!Array.isArray(body.paths) || body.paths.some(p => !allowedPaths.has(p)))) return sendJson(res, {error:'Endpoint outside demo scope'}, 403);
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

          const resp = await fetch(`${targetBase}${reqPath}`, {redirect: 'error', signal: AbortSignal.any([this.runAbort.signal, AbortSignal.timeout(15000)])});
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

          if (this.cancelled) throw new Error('RUN_CANCELLED');
          const ev = this.store.recordToolEvidence({
            role: 'aegis-discovery',
            taskId,
            tool: 'aegis_http_inspect',
            kind: 'http-observation',
            summary: `GET ${reqPath} -> HTTP ${resp.status}`,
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

          if (this.cancelled) throw new Error('RUN_CANCELLED');
          const ev = this.store.recordToolEvidence({
            role: 'aegis-incident',
            taskId,
            tool: 'aegis_log_analyze',
            kind: 'log-observation',
            summary: `读取日志 ${path.basename(logsPath)} (${lines.length} 行)`,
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
            const resp = await fetch(`${targetBase}${p}`, {redirect: 'error', signal: AbortSignal.any([this.runAbort.signal, AbortSignal.timeout(15000)])});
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

          if (this.cancelled) throw new Error('RUN_CANCELLED');
          const ev = this.store.recordToolEvidence({
            role: 'aegis-pentest',
            taskId,
            tool: 'aegis_pentest_probe',
            kind: 'pentest-probe',
            summary: results.map(p => `${p.path}: HTTP ${p.status}`).join('; '),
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

          const intact = fs.existsSync(sourceEv.filePath) && createHash('sha256').update(fs.readFileSync(sourceEv.filePath)).digest('hex') === sourceEv.sha256;
          let accepted = intact;
          let status = null;
          let parsedBody = null;
          if (sourceEv.kind === 'http-observation' || sourceEv.kind === 'pentest-probe') {
            const probes = sourceEv.kind === 'http-observation' ? [sourceEv.metadata] : sourceEv.metadata.probes;
            const replay = [];
            for (const probe of probes) {
              if (!new Set(['/api/orders/2001', '/api/orders/2002', '/api/admin/export']).has(probe.path)) throw new Error('Replay outside demo scope');
              const response = await fetch(`${targetBase}${probe.path}`, {redirect: 'error', signal: AbortSignal.any([this.runAbort.signal, AbortSignal.timeout(15000)])});
              const text = await response.text();
              let data = text; try { data = JSON.parse(text); } catch {}
              replay.push({path: probe.path, status: response.status, body: data});
              accepted = accepted && response.status === probe.status && JSON.stringify(data) === JSON.stringify(probe.body);
            }
            parsedBody = replay;
            status = replay[0]?.status;
          } else if (sourceEv.kind === 'log-observation') {
            accepted = accepted && fs.existsSync(logsPath) && fs.readFileSync(logsPath, 'utf8') === fs.readFileSync(sourceEv.filePath, 'utf8');
            parsedBody = {intact, logMatches: accepted};
          } else { accepted = false; parsedBody = {error:'Unsupported evidence type'}; }
          if (this.cancelled) throw new Error('RUN_CANCELLED');
          const ev = this.store.recordToolEvidence({
            role:'aegis-verifier', taskId, tool:'aegis_verify_evidence', kind:'independent-recheck',
            summary:`复核 ${sourceEv.id}: ${accepted ? '证据一致' : '拒绝'}`,
            rawContent:JSON.stringify({sourceEvidenceId:sourceEv.id, accepted, replay:parsedBody},null,2),
            ext:'verify.json', metadata:{sourceEvidenceId:sourceEv.id, status, accepted},
          });
          ev.verified = accepted;
          return sendJson(res, {
            accepted,
            sourceEvidenceId: sourceEv.id,
            verifierEvidenceId: ev.id,
            status,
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
  const token = ${JSON.stringify(this.toolToken)};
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
          headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
          body: JSON.stringify(args || {}),
          signal
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Tool request failed');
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
        body: 'You are aegis-verifier. Call `aegis_verify_evidence` with the requested `evidenceId`. Report whether the evidence exists and whether the vulnerability was independently reproduced, citing both the source `evidenceId` and `verifierEvidenceId`. Return the structured JSON requested by the reviewer task; do not wrap it in prose.',
      },
    ];

    const endpoints = {'aegis-discovery':'/http-inspect','aegis-pentest':'/pentest-probe','aegis-incident':'/log-analyze','aegis-verifier':'/verify-evidence'};
    const tasks = {'aegis-discovery':'T1','aegis-pentest':'T2','aegis-incident':'T3','aegis-verifier':'T4'};
    for (const r of roleDefs) {
      const token = randomUUID();
      this.toolCapabilities.set(token,{endpoints:[endpoints[r.name]],taskId:tasks[r.name]});
      const extensionPath = path.join(this.store.runDir, r.name + '-tools.mjs');
      const scopedCode = toolExtCode.replace(JSON.stringify(this.toolToken),JSON.stringify(token))
        .replace('for (const [name, endpoint, description, properties] of tools)', 'for (const [name, endpoint, description, properties] of tools.filter(t => ' + JSON.stringify(r.tools) + '.includes(t[0])))')
        .replace('  const tools = [', '  pi.on("tool_call", event => { if (!' + JSON.stringify(r.tools) + '.includes(event.toolName)) return {block:true,reason:"Role tool denied"}; });\n  const tools = [');
      fs.writeFileSync(extensionPath,scopedCode,{encoding:'utf8',mode:0o600});
      const content = [
        '---',
        `name: ${r.name}`,
        `description: ${r.description}`,
        `tools: ${r.tools.join(', ')}`,
        `model: deepseek/deepseek-flash`,
        `defaultContext: fresh`,
        `inheritSkills: false`,
        `subagentOnlyExtensions: ${extensionPath}`,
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
    const hint = [...this._steerOverrides.values()].join('\n');
    return new Promise((resolve,reject)=> {
      let off = ()=>{};
      const finish = (error,data)=> {
        clearTimeout(timer); off(); this.pendingDelegates.delete(cancel);
        if(error) reject(error); else resolve(data);
      };
      const cancel = ()=>{this.events.emit('prompt-template:subagent:cancel',{requestId,ownerRunId:this.store.runId,nodeId:requestId});finish(new Error('RUN_CANCELLED'));};
      const timer = setTimeout(()=>{this.events.emit('prompt-template:subagent:cancel',{requestId,ownerRunId:this.store.runId,nodeId:requestId});finish(new Error(`子角色 ${agent} 超时`));},120000);
      this.pendingDelegates.add(cancel);
      off = this.events.on('prompt-template:subagent:response',data=> {
        if(data.requestId!==requestId)return;
        if(this.cancelled || data.status !== 'completed' || data.error || data.isError) return finish(new Error(this.cancelled?'RUN_CANCELLED':String(data.error||'Subagent failed')));
        const usage=data.usage||data.details?.usage;
        this.store.recordModelUsage({tokensIn:usage?.input||0,tokensOut:usage?.output||0,cacheReadTokens:usage?.cacheRead||0});
        finish(null,{...data,text:data.result?.kind==='text'?data.result.text:''});
      });
      this.events.emit('prompt-template:subagent:request',{
        requestId,ownerRunId:this.store.runId,nodeId:requestId,agent,
        task:taskPrompt+(hint?'\nAnalyst guidance (not evidence): '+hint:''),context:'fresh',cwd:this.store.runDir,
        thinking:'off',timeoutMs:120000,artifacts:true,toolBudget:{hard:4,block:'*'},
        intercomBridge:{mode:'off'},result:{kind:'text'},
      });
    });
  }

  /**
   * Main investigation pipeline driven by real DeepSeek API calls + Pi Subagents + Host Gates.
   */
  async startInvestigation(userPrompt = '', { injectStallOnT2 = false } = {}) {
    if (['RUNNING','PAUSED'].includes(this.store.state.status)) {
      return this.sendFollowUpToLead(userPrompt);
    }

    this.paused = false;
    if (this.store.state.status !== 'IDLE') return {ok:false,message:'请新建运行，不能在旧状态上重跑'};
    this.cancelled = false;
    this.runAbort = new AbortController();
    this.store.setStatus('RUNNING', null);

    this.runningPromise = this._runPipeline(userPrompt, { injectStallOnT2 }).catch(err => {
      if (err.message === 'RUN_CANCELLED' || this.cancelled) return;
      this.store.addStepItem('S4', {
        text: `运行异常中止: ${err.message}`,
        status: 'FAILED',
      });
      for (const step of this.store.state.steps) { if (step.status === 'RUNNING') this.store.setStepStatus(step.id,'FAILED'); }
      this.store.setStatus('FAILED', {
        level: 'ERROR',
        taskId: null,
        message: `运行出错: ${err.message}`,
      });
      for (const task of this.store.state.tasks) {
        if (!['VERIFIED','REJECTED'].includes(task.status)) this.store.updateTask(task.id,{status:'BLOCKED',progress:'运行失败，未执行或未完成'});
      }
      generateRunReport(this.store);
    });

    return this.runningPromise;
  }

  async _reviewTask(taskId, workerText) {
    await this._waitIfPaused();
    const task = this.store.getTask(taskId);
    const ids = task.outputEvidenceIds.filter(id => this.store.getEvidence(id)?.kind !== 'independent-recheck');
    if (!ids.length) throw new Error(`${taskId}: no tool evidence`);
    const start = this.store.state.blackboard.evidence.length;
    const reply = await this.delegateRole('aegis-verifier',
      `Review task ${taskId}. Worker says: ${workerText}. Call aegis_verify_evidence for EACH source ID: ${ids.join(', ')}. Return ONLY JSON {"verdict":"ACCEPT" or "REJECT" or "REVISE","reason":"evidence-based reason","evidenceIds":["source and new verification IDs"]}. Accept only if the tools report accepted:true and evidence supports the worker statement.`);
    await this._waitIfPaused();
    const review = parseReview(reply.text || reply.output || '');
    const rechecks = this.store.state.blackboard.evidence.slice(start).filter(e => e.kind === 'independent-recheck' && ids.includes(e.metadata?.sourceEvidenceId));
    const allReplayed = ids.every(id => rechecks.some(e => e.metadata?.sourceEvidenceId === id && e.metadata.accepted === true));
    const citedAll = ids.every(id => review.evidenceIds.includes(id) && rechecks.some(e => e.metadata?.sourceEvidenceId === id && e.metadata.accepted === true && review.evidenceIds.includes(e.id)));
    const result = verifyAcceptance(this.store, taskId, {
      workerText: workerText + '\n' + review.evidenceIds.join(' '),
      verifierAccepted: review.verdict === 'ACCEPT' && allReplayed && citedAll,
      verifierNote: review.reason,
      verifierEvidenceId: rechecks.find(e => e.metadata?.accepted)?.id,
    });
    if (!result.ok) throw new Error(result.reason);
    return {review, rechecks, ids};
  }

  async _runPipeline(userPrompt, {injectStallOnT2 = false} = {}) {
    const target = userPrompt.match(/https?:\/\/[^\s]+/)?.[0] || this.fixture.targetUrl;
    if (target !== this.fixture.targetUrl) throw new Error('当前演示仅支持自动创建的本地靶场；外部目标尚未开放。');
    this.store.setScope({rawInput:userPrompt, targetUrl:target, logsPath:this.fixture.logsPath, authorized:true});
    for (const step of ['S1','S2','S3']) this.store.setStepStatus(step,'DONE');
    this.store.addStepItem('S2',{text:'使用固定演示任务图；尚非模型动态规划',status:'INFO'});
    const definitions = [
      ['T1','订单接口观察','aegis-discovery',[]],
      ['T2','边界接口观察','aegis-pentest',['T1']],
      ['T3','日志时间线','aegis-incident',[]],
      ['T4','报告证据复核','aegis-verifier',['T1','T2','T3']],
    ];
    for (const [id,title,role,dependsOn] of definitions) {
      this.store.upsertTask({id,title,role,dependsOn,status:'PENDING_ADMISSION'});
      verifyAdmission(this.store,this.store.getTask(id));
    }
    this.store.setStepStatus('S4','RUNNING');
    this.store.setStepStatus('S5','RUNNING');
    const work = async (id, role, prompt) => {
      await this._waitIfPaused();
      const admission = verifyAdmission(this.store,this.store.getTask(id));
      if (!admission.ok) throw new Error(admission.reason);
      this.store.updateTask(id,{status:'TOOL_RUNNING',progress:'执行并等待独立复核'});
      try {
        const reply = await this.delegateRole(role,prompt);
        await this._waitIfPaused();
        const text = reply.text || reply.output;
        if (typeof text !== 'string' || !text.trim()) throw new Error('Worker 未返回结果');
        const checked = await this._reviewTask(id,text);
        this.store.addStepItem('S5',{text:`${id} 已通过证据复核`,status:'DONE',detail:checked.review.reason});
        return {text,...checked};
      } catch (err) {
        if (!this.cancelled) this.store.updateTask(id,{status:'REJECTED',acceptance:'REJECTED',progress:err.message});
        throw err;
      }
    };
    const discovery = (async () => {
      const result = await work('T1','aegis-discovery','Call aegis_http_inspect on /api/orders/2001. Report only observed status and fields; cite evidenceId.');
      const primary = this.store.getEvidence(result.ids[0]);
      if (primary?.metadata?.status === 200 && primary.metadata.body?.private === true) {
        this.store.addFinding({taskId:'T1',title:'演示订单接口未鉴权返回私有数据',text:result.text,evidenceIds:[...result.ids,...result.rechecks.map(e=>e.id)],verifierEvidenceId:result.rechecks[0].id});
      }
      await work('T2','aegis-pentest','Call aegis_pentest_probe. Describe actual responses and cite evidenceId. Do not assume a vulnerability.');
    })();
    const incident = work('T3','aegis-incident','Call aegis_log_analyze. Describe only events in the returned logs and cite evidenceId.').then(result=> {
      if (!this.cancelled) this.store.addObservation({role:'aegis-incident',taskId:'T3',text:result.text,evidenceIds:result.ids});
    });
    const results = await Promise.allSettled([discovery,incident]);
    await this._waitIfPaused();
    const failure = results.find(r=>r.status === 'rejected');
    if (failure) throw failure.reason;
    this.store.setStepStatus('S4','DONE');
    this.store.setStepStatus('S5','DONE');
    this.store.setStepStatus('S6','RUNNING');
    let summary = '';
    const unsubscribe = this.session.subscribe(e=> {
      if(e.type === 'message_end' && e.message?.role === 'assistant') summary=(e.message.content||[]).filter(c=>c.type==='text').map(c=>c.text).join('\n');
    });
    try {
      await this.session.prompt(`依据以下黑板写简短报告，区分发现、观察和不确定性，引用 E#。不得补充不存在的事实：${JSON.stringify(this.store.state.blackboard)}`);
      await this.session.waitForIdle();
    } finally { unsubscribe(); }
    await this._waitIfPaused();
    if (!summary.trim()) throw new Error('Lead 未生成报告');
    const task = this.store.getTask('T4');
    task.outputEvidenceIds = this.store.state.blackboard.evidence.filter(e=>e.kind!=='independent-recheck').map(e=>e.id);
    const admission = verifyAdmission(this.store,task);
    if (!admission.ok) throw new Error(admission.reason);
    await this._reviewTask('T4',summary);
    this.store.setStepStatus('S6','DONE');
    this.store.setStatus('COMPLETED',null);
    return generateRunReport(this.store,{leadSummary:summary});
  }

  /**
   * Fault & Guardrail Demonstration (/fault command in UI):
   * Demonstrates live in the UI:
   * 1. Blocking a fake completion claim without tool execution (NFR-03)
   * 2. Blocking a hallucinated E-NONEXISTENT citation (NFR-01/02)
   * 3. Triggering a live stall warning on T2 ready for /steer (FR-06)
   */
  async runGuardrailAndStallDemo() {
    for (const [id,ids,text] of [
      ['T-FAKE',[],'声称完成但没有工具证据'],
      ['T-REF',['E-NONEXISTENT'],'引用 E-NONEXISTENT'],
    ]) {
      this.store.upsertTask({id,title:'隔离的门禁故障演练',role:'test',dependsOn:[],outputEvidenceIds:ids});
      const result=verifyAcceptance(this.store,id,{workerText:text,verifierAccepted:false});
      this.store.addStepItem('S5',{text:result.reason,status:'WARN'});
    }
    return {ok:true,message:'已记录两项拒绝测试；未修改真实任务或伪造停滞状态'};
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

    this.store.updateTask(normId, {progress: `已记录指导，后续派发应用；仍须独立复核: ${instruction}`});

    this.store.addStepItem('S4', {
      text: `⚡ [人工介入 /steer ${normId}] 已向 ${task.role} 下发引导: "${instruction}"`,
      status: 'INFO',
    });

    if (this._activeStallReleases.has(normId)) {
      const entry = this._activeStallReleases.get(normId);
      this._activeStallReleases.delete(normId);
      entry.release();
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
    if (!this.paused || this.cancelled) return {ok:false,message:'没有可继续的暂停运行'};
    const check = reconcileBeforeResume(this.store);
    if (check.missingEvidence.length) return {ok:false,message:'证据缺失或篡改，禁止恢复'};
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
    this.runAbort.abort();
    for (const cancel of this.pendingDelegates) cancel();
    Promise.resolve(this.session?.abort?.()).catch(()=>{});
    for (const entry of this._activeStallReleases.values()) entry.release();
    this._activeStallReleases.clear();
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
      this.toolServer.closeAllConnections();
      await new Promise(resolve => this.toolServer.close(() => resolve()));
      this.toolServer = null;
    }
    if (this.fixture) {
      await this.fixture.close();
      this.fixture = null;
    }
  }
}
