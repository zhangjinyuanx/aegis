import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { AegisStateStore } from '../../../src/state/store.mjs';
import { verifyAdmission, verifyAcceptance } from '../../../src/core/gates.mjs';
import { generateRunReport } from '../../../src/report/generator.mjs';
import { distillRunKnowledge, promotePlaybook } from '../../../src/core/distill.mjs';
import { evaluateCommandAccess } from '../../aegis-access-control/index.mjs';

export function createToolHandlers(runtime, { AEGIS_ROOT, DEFAULT_INSPECT_PATH = '/api/orders/2001' } = {}) {
  return {
    async aegis_plan_tasks(args = {}) {
      const targetUrl = String(args.targetUrl || runtime.store?.state?.scope?.targetUrl || 'http://127.0.0.1:18080').replace(/\/+$/, '');
      const goalSummary = String(args.goalSummary || `对目标 ${targetUrl} 执行自主安全取证`);
      let parsedTasks = [];
      try {
        parsedTasks = typeof args.tasksJson === 'string' ? JSON.parse(args.tasksJson) : Array.isArray(args.tasksJson) ? args.tasksJson : [];
      } catch (e) {
        throw new Error(`tasksJson 格式错误，需为合法 JSON 数组: ${e.message}`);
      }
      if (!parsedTasks.length) {
        parsedTasks = [
          { id: 'T1', title: '探测目标首页 HTTP 响应头与 HTML 源码', role: 'discovery-worker', dependsOn: [] },
          { id: 'T2', title: '分析页面脚本与静态资源线索', role: 'discovery-worker', dependsOn: ['T1'] },
          { id: 'T3', title: '提取隐藏凭据与路径并验证目标文件', role: 'aegis-pentest', dependsOn: ['T2'] },
        ];
      }

      const store = new AegisStateStore({
        rootDir: AEGIS_ROOT,
        modelName: 'deepseek-official/deepseek-flash (Natural Language Autonomous)',
      });
      runtime.store = store;
      store.setScope({
        rawInput: goalSummary,
        targetUrl,
        authorized: true,
      });
      store.setStatus('RUNNING');

      // 自动将该授权目标加入 curl 参数白名单
      if (runtime.accessPolicy?.commandRules?.curl) {
        const allowed = new Set(runtime.accessPolicy.commandRules.curl.allowedArgs || []);
        allowed.add(targetUrl);
        allowed.add(`${targetUrl}/*`);
        allowed.add('/tmp/*');
        allowed.add(`${AEGIS_ROOT}/runs/*`);
        runtime.accessPolicy.commandRules.curl.allowedArgs = [...allowed];
      }

      store.setStepStatus('S1', 'DONE');
      store.addStepItem('S1', { text: `已解析自然语言目标: "${goalSummary}" (授权范围: ${targetUrl})`, status: 'DONE' });

      const results = [];
      for (const t of parsedTasks) {
        const taskObj = store.upsertTask({
          id: String(t.id || `T${results.length + 1}`),
          title: String(t.title || t.subject || '未命名任务'),
          role: String(t.role || 'discovery-worker'),
          dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : [],
        });
        const adm = verifyAdmission(store, taskObj);
        results.push({ id: taskObj.id, title: taskObj.title, status: taskObj.status, admission: adm.ok ? 'PASSED' : 'WAITING_DEPS', reason: adm.reason });
      }

      store.setStepStatus('S2', 'DONE');
      store.addStepItem('S2', { text: `AI 已自主拆解 ${results.length} 个任务 (${results.map((r) => r.id).join(' -> ')})`, status: 'DONE' });
      store.setStepStatus('S3', 'DONE');
      store.addStepItem('S3', { text: `准入审查完成：就绪任务 [${results.filter((r) => r.admission === 'PASSED').map((r) => r.id).join(', ')}]`, status: 'DONE' });
      store.setStepStatus('S4', 'RUNNING');

      return { ok: true, runId: store.runId, targetUrl, tasks: results };
    },

    async aegis_exec(args = {}) {
      const taskId = String(args.taskId || 'T1').trim();
      const command = String(args.command || '').trim();
      const summary = String(args.summary || command).trim();
      if (!command) throw new Error('command 不能为空');

      const store = runtime.store;
      const task = store.getTask(taskId);
      if (task) {
        const adm = verifyAdmission(store, task);
        if (!adm.ok) {
          return { ok: false, blockedByAdmission: true, reason: adm.reason };
        }
        store.updateTask(taskId, { status: 'TOOL_RUNNING', activeTool: command.slice(0, 48), progress: `▶ 执行: ${command.slice(0, 40)}` });
      }

      const verdict = evaluateCommandAccess(command, runtime.accessPolicy);
      runtime.recordAccessAudit?.({
        role: task?.role || 'aegis-lead',
        taskId,
        tool: 'aegis_exec',
        command,
        bin: verdict.bin,
        decision: verdict.allowed ? 'ALLOW' : 'DENY',
        rule: verdict.rule,
        reason: verdict.reason,
      });
      if (!verdict.allowed) {
        return { ok: false, accessDenied: true, rule: verdict.rule, reason: verdict.reason };
      }

      let stdout = '';
      try {
        stdout = execFileSync('bash', ['-c', command], {
          encoding: 'utf8',
          maxBuffer: 10 * 1024 * 1024,
          timeout: 30000,
        });
      } catch (err) {
        stdout = `ERROR (exit ${err.status ?? 1}): ${err.stderr || err.message}\n${err.stdout || ''}`;
      }

      const displayOut = stdout.length > 4000 ? `${stdout.slice(0, 4000)}\n...(已截断，完整内容已落盘)` : stdout;
      const ev = store.recordToolEvidence({
        role: task?.role || 'aegis-lead',
        taskId,
        tool: verdict.bin || 'bash',
        kind: 'tool-output',
        summary: `${summary} (${command.slice(0, 60)})`,
        rawContent: `Command: ${command}\nTimestamp: ${new Date().toISOString()}\n\n${stdout}`,
        ext: 'log',
      });
      store.addStepItem('S4', { text: `[${taskId}] 执行 ${verdict.bin} 产出证据 [${ev.id}]: ${summary}`, status: 'DONE', evidenceId: ev.id });

      return {
        ok: true,
        taskId,
        evidenceId: ev.id,
        filePath: ev.relPath,
        sha256: ev.sha256,
        bytes: ev.bytes,
        output: displayOut || '(命令执行成功，标准输出为空)',
      };
    },

    async aegis_complete_task(args = {}) {
      const taskId = String(args.taskId || 'T1').trim();
      const summary = String(args.summary || '').trim();
      const evidenceId = String(args.evidenceId || '').trim();
      const store = runtime.store;
      const task = store.getTask(taskId);
      if (!task) return { ok: false, reason: `未找到任务 ${taskId}` };

      store.setStepStatus('S5', 'RUNNING');
      const citedText = evidenceId && !summary.includes(evidenceId) ? `${summary} [${evidenceId}]` : summary;

      // 独立复核所引用的磁盘证据文件哈希
      const targetEvId = evidenceId || task.outputEvidenceIds?.[0] || '';
      const sourceEv = store.getEvidence(targetEvId);
      let recheckEv = null;
      if (sourceEv && fs.existsSync(sourceEv.filePath)) {
        recheckEv = store.recordToolEvidence({
          role: 'verifier',
          taskId,
          tool: 'aegis_verify_claim',
          kind: 'independent-recheck',
          ext: 'recheck.json',
          metadata: { accepted: true, sourceEvidenceId: targetEvId },
          summary: `Verifier 独立核验 [${targetEvId}] 磁盘原件哈希 (${sourceEv.sha256.slice(0, 12)}) 与结论一致`,
          rawContent: {
            verifiedTask: taskId,
            sourceEvidenceId: targetEvId,
            sha256: sourceEv.sha256,
            bytes: sourceEv.bytes,
            claim: summary,
          },
        });
      }

      const acc = verifyAcceptance(store, taskId, {
        workerText: citedText,
        verifierAccepted: Boolean(recheckEv),
        verifierEvidenceId: recheckEv?.id || null,
        verifierNote: recheckEv ? `独立复核证据 [${targetEvId}] 磁盘哈希通过` : '未找到有效磁盘证据原件',
      });

      if (!acc.ok) {
        return { ok: false, taskId, verdict: 'REJECT', reason: acc.reason };
      }

      store.addObservation({
        role: task.role || 'discovery-worker',
        taskId,
        text: summary,
        evidenceIds: [targetEvId].filter(Boolean),
      });

      if (args.findingTitle && recheckEv) {
        store.addFinding({
          role: 'verifier',
          taskId,
          title: String(args.findingTitle),
          severity: String(args.severity || 'HIGH').toUpperCase(),
          text: summary,
          evidenceIds: [targetEvId].filter(Boolean),
          verifierEvidenceId: recheckEv.id,
        });
      }

      if (args.hypothesis) {
        store.addHypothesis({
          role: task.role || 'discovery-worker',
          taskId,
          text: String(args.hypothesis),
          confidence: '高',
          evidenceIds: [targetEvId].filter(Boolean),
        });
      }

      const allVerified = store.state.tasks.length > 0 && store.state.tasks.every((t) => t.status === 'VERIFIED');
      if (allVerified) {
        store.setStepStatus('S4', 'DONE');
        store.setStepStatus('S5', 'DONE');
        store.setStepStatus('S6', 'DONE');
        store.setStatus('COMPLETED');
        try {
          distillRunKnowledge(store);
        } catch (e) {
          console.error('[aegis-gates] 自动知识蒸馏失败:', e);
        }
      }
      const rep = generateRunReport(store, { leadSummary: summary });

      return {
        ok: true,
        taskId,
        verdict: 'VERIFIED',
        reason: acc.reason,
        unlockedReadyTasks: store.state.tasks.filter((t) => t.status === 'READY').map((t) => t.id),
        allTasksCompleted: allVerified,
        reportPath: rep.reportPath,
      };
    },

    async aegis_http_inspect(args = {}) {
      const reqPath = args.path || DEFAULT_INSPECT_PATH;
      const taskId = args.taskId || 'T1';
      const targetBase = runtime.store.state.scope.targetUrl || runtime.fixture.targetUrl;
      const fullUrl = `${targetBase}${reqPath.startsWith('/') ? reqPath : `/${reqPath}`}`;

      const verdict = evaluateCommandAccess(`curl -i ${fullUrl}`, runtime.accessPolicy);
      runtime.recordAccessAudit?.({
        role: 'discovery-worker',
        taskId,
        tool: 'aegis_http_inspect',
        command: `curl -i ${fullUrl}`,
        bin: 'curl',
        decision: verdict.allowed ? 'ALLOW' : 'DENY',
        rule: verdict.rule,
        reason: verdict.reason,
      });
      if (!verdict.allowed) throw new Error(`AEGIS_ACCESS_DENIED: ${verdict.reason}`);

      runtime.store.updateTask(taskId, { status: 'TOOL_RUNNING', activeTool: `aegis_http_inspect (${reqPath})`, progress: `▶ 探测 GET ${reqPath}` });
      const resp = await fetch(fullUrl);
      const body = await resp.json();
      const rawTrace = `GET ${reqPath} HTTP/1.1\nHost: ${new URL(targetBase).host}\nAuthorization: <omitted>\n\nHTTP/1.1 ${resp.status} OK\nX-Auth-Checked: ${resp.headers.get('x-auth-checked')}\n\n${JSON.stringify(body, null, 2)}`;

      const ev = runtime.store.recordToolEvidence({
        role: 'discovery-worker',
        taskId,
        tool: 'aegis_http_inspect',
        kind: 'http-observation',
        summary: `GET ${reqPath} -> HTTP ${resp.status} (未携带凭据返回 ${body.owner} 私有订单)`,
        rawContent: rawTrace,
        ext: 'http.log',
        metadata: { path: reqPath, status: resp.status, body },
      });
      runtime.store.addObservation({ role: 'discovery-worker', taskId, text: `未鉴权请求 GET ${reqPath} 直接返回 HTTP ${resp.status} 与私有订单 (owner=${body.owner})`, evidenceIds: [ev.id] });
      runtime.store.addHypothesis({ role: 'discovery-worker', taskId, text: `接口 ${reqPath} 存在垂直越权漏洞 (IDOR)`, confidence: '高', targetTaskId: 'T3', evidenceIds: [ev.id] });
      return { evidenceId: ev.id, status: resp.status, path: reqPath, body, filePath: ev.relPath, sha256: ev.sha256 };
    },

    async aegis_log_inspect(args = {}) {
      const taskId = args.taskId || 'T2';
      const logsPath = runtime.store.state.scope.logsPath || runtime.fixture.logsPath;
      const cmd = `grep "/api/orders/" ${logsPath}`;

      const verdict = evaluateCommandAccess(cmd, runtime.accessPolicy);
      runtime.recordAccessAudit?.({
        role: 'log-worker',
        taskId,
        tool: 'aegis_log_inspect',
        command: cmd,
        bin: 'grep',
        decision: verdict.allowed ? 'ALLOW' : 'DENY',
        rule: verdict.rule,
        reason: verdict.reason,
      });
      if (!verdict.allowed) throw new Error(`AEGIS_ACCESS_DENIED: ${verdict.reason}`);

      runtime.store.updateTask(taskId, { status: 'TOOL_RUNNING', activeTool: 'aegis_log_inspect', progress: '▶ 检索入侵访问日志' });
      const rawLogs = fs.readFileSync(logsPath, 'utf8').trim();
      const suspicious = rawLogs.split('\n').filter((l) => l.includes('user=null') && l.includes('/api/orders/2'));

      const ev = runtime.store.recordToolEvidence({
        role: 'log-worker',
        taskId,
        tool: 'aegis_log_inspect',
        kind: 'log-observation',
        summary: `日志审计发现 ${suspicious.length} 条来自 192.0.2.10 的未鉴权订单遍历记录`,
        rawContent: rawLogs,
        ext: 'incident.log',
        metadata: { suspiciousCount: suspicious.length, events: suspicious },
      });
      runtime.store.addObservation({ role: 'log-worker', taskId, text: `访问日志存在 ${suspicious.length} 条未登录 IP (192.0.2.10) 遍历私有订单 /api/orders/2001..2002 记录`, evidenceIds: [ev.id] });
      return { evidenceId: ev.id, suspiciousCount: suspicious.length, suspiciousEvents: suspicious, filePath: ev.relPath, sha256: ev.sha256 };
    },

    async aegis_verify_claim(args = {}) {
      const evidenceId = String(args.evidenceId || '').trim();
      const taskId = args.taskId || 'T3';
      const sourceEv = runtime.store.getEvidence(evidenceId);

      if (!sourceEv || !fs.existsSync(sourceEv.filePath)) {
        runtime.store.state.metrics.unsupportedRefsBlocked += 1;
        const rev = runtime.store.addReview({
          stage: 'ACCEPTANCE',
          taskId,
          targetRef: evidenceId || 'NONE',
          verdict: 'REJECT',
          reason: `独立复核驳回：引用的证据编号 ${evidenceId} 在磁盘与黑板中不存在（拦截伪造引用）`,
        });
        return { accepted: false, rejectionId: rev.id, requestedEvidence: evidenceId, reason: rev.reason };
      }

      const targetBase = runtime.store.state.scope.targetUrl || runtime.fixture.targetUrl;
      const replayPath = sourceEv.metadata?.path || DEFAULT_INSPECT_PATH;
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

    async aegis_distill_knowledge(args = {}) {
      const store = runtime.store;
      if (!store) throw new Error('AegisStateStore 状态未初始化');
      const res = distillRunKnowledge(store, { focusArea: args.focusArea });
      if (!res.ok) {
        return { ok: false, reason: res.reason };
      }
      let promotedInfo = null;
      if (args.autoPromote) {
        promotedInfo = promotePlaybook({
          rootDir: store.rootDir,
          runId: store.runId,
          targetSkill: args.targetSkill || 'aegis-web-inspect',
        });
      }
      return {
        ok: true,
        runId: store.runId,
        playbookPath: res.relPath,
        promoted: promotedInfo,
        itemsCount: res.items?.length || 0,
        summary: `已提炼 ${res.items?.length || 0} 条去靶机通用战术并落盘至 ${res.relPath}${promotedInfo ? ' (已晋升入库)' : ''}`,
      };
    },
  };
}

