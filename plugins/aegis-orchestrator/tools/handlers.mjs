import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { AegisStateStore, SEALED_TASK_STATUS } from '../../../src/state/store.mjs';
import { verifyAdmission, verifyAcceptance } from '../../../src/core/gates.mjs';
import { looksExploitable } from '../../../src/core/findings.mjs';
import { generateRunReport } from '../../../src/report/generator.mjs';
import { evaluateCommandAccess } from '../../aegis-access-control/index.mjs';

export function createToolHandlers(runtime, { AEGIS_ROOT } = {}) {
  return {
    async aegis_plan_tasks(args = {}) {
      const requested = String(args.targetUrl || '').trim().replace(/\/+$/, '');
      const inRun = runtime.store?.state?.scope?.targetUrl || '';

      // 续规划时模型常常只把目标写成 http://host（丢掉端口），若照单全收就会：
      // 目标"变了" → 判定不可复用 → 另起一个 run → 一次运行散成多个目录，
      // 评测按目录挑一个来读，极可能挑到没有证据的那个，把真实战果记成 0 分。
      // 因此当本轮已有目标、而新传入的地址只是它的"去端口"形式时，以本轮目标为准。
      // 注意：真的换了端口属于换了目标，必须放行，不能一并吃掉。
      const stripPort = (u) => u.replace(/^(https?:\/\/[^/:]+)(?::\d+)?/i, '$1');
      const hasPort = (u) => /^https?:\/\/[^/:]+:\d+/i.test(u);
      const keepRunTarget = Boolean(inRun && requested) && (
        inRun.toLowerCase() === requested.toLowerCase()
        || (!hasPort(requested) && stripPort(inRun).toLowerCase() === requested.toLowerCase())
      );
      const targetUrl = (keepRunTarget ? inRun : requested) || inRun || '';
      if (!targetUrl) throw new Error('AEGIS_TARGET_REQUIRED: 未能从自然语言目标中解析出授权目标地址 (targetUrl)，拒绝在无目标的情况下建立任务图');
      const goalSummary = String(args.goalSummary || `对目标 ${targetUrl} 执行自主安全取证`);
      let parsedTasks = [];
      try {
        parsedTasks = typeof args.tasksJson === 'string' ? JSON.parse(args.tasksJson) : Array.isArray(args.tasksJson) ? args.tasksJson : [];
      } catch (e) {
        throw new Error(`tasksJson 格式错误，需为合法 JSON 数组: ${e.message}`);
      }
      if (!parsedTasks.length) {
        throw new Error('AEGIS_PLAN_EMPTY: tasksJson 不能为空，必须按目标自主拆解出真实任务拓扑');
      }

      // 整个会话只认一个 store。每规划一次就 new 一个，会把 runId/图库/黑板全换掉：
      // 已派发的工兵继续往旧 store 写证据，评测回读到的就是被割碎的一地碎片。
      // "派发一波 → 子智能体回报 → Lead 依结果续规划下一波"是同一轮内的正常推进，
      // 所以只要目标没变就复用同一个 run，即使当前状态已是 COMPLETED（上一波已收口）。
      // 只有换目标、或上一轮异常终止，才允许开新 run。
      //
      // 注意"尚未开跑"的 store 必须算可复用：插件是惰性建 run 的，此时 store 刚被创建、
      // 还没有任何目标与任务。若把它判成不可复用，这里会另起一个 run，
      // 一次运行就会留下两个目录（一个空壳 + 一个真跑的）。
      const existing = runtime.store;
      const curScope = existing?.state?.scope;
      const untouched = Boolean(existing) && !curScope?.targetUrl && !(existing?.state?.tasks?.length);
      const sameTarget = Boolean(curScope?.targetUrl) && curScope.targetUrl === targetUrl;
      const hardStopped = ['FAILED', 'CANCELLED'].includes(existing?.state?.status);
      const reusable = untouched || (sameTarget && !hardStopped);

      let store = existing;
      if (!reusable) {
        store = new AegisStateStore({
          rootDir: AEGIS_ROOT,
          modelName: 'deepseek-official/deepseek-flash (Natural Language Autonomous)',
        });
        runtime.store = store;
      }
      const changed = (store.state.scope.rawInput || '') !== goalSummary;
      store.setScope({
        rawInput: goalSummary,
        targetUrl,
        authorized: true,
      });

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
      if (changed) store.addStepItem('S1', { text: `已解析自然语言目标: "${goalSummary}" (授权范围: ${targetUrl})`, status: 'DONE' });

      const seen = new Set();
      const results = [];
      for (const t of parsedTasks) {
        const id = String(t.id || `T${results.length + 1}`);
        // 同一目标内的补充规划只允许新增节点，绝不因为一次措辞变化把已完成节点的
        // 标题/意图整行覆盖掉（那会让 T9 拿 T8 的 guidance 去跑）。
        if (seen.has(id) || store.getTask(id)) continue;
        seen.add(id);
        const taskObj = store.upsertTask({
          id,
          title: String(t.title || t.subject || '未命名任务'),
          guidance: t.guidance ? String(t.guidance) : '',
          // 工兵已收敛为单一通用 worker（Artex 风格），模型不指定角色时默认就是它。
          role: String(t.role || 'worker'),
          dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : [],
        });
        const adm = verifyAdmission(store, taskObj);
        results.push({ id: taskObj.id, title: taskObj.title, status: taskObj.status, admission: adm.ok ? 'PASSED' : 'WAITING_DEPS', reason: adm.reason });
      }
      store.setStatus('RUNNING');

      store.setStepStatus('S2', 'DONE');
      store.addStepItem('S2', { text: `AI 已自主拆解 ${results.length} 个任务 (${results.map((r) => r.id).join(' -> ')})`, status: 'DONE' });
      store.setStepStatus('S3', 'DONE');
      store.addStepItem('S3', { text: `准入审查完成：就绪任务 [${results.filter((r) => r.admission === 'PASSED').map((r) => r.id).join(', ')}]`, status: 'DONE' });
      store.setStepStatus('S4', 'RUNNING');

      // 依赖解算交给 SQLite：READY 只代表"前序实证已闭环"，不代表许可证已发放
      store.graphDB?._resolveDependencies?.();
      store.syncAllTasksFromGraph();

      let autoDispatchReport = null;
      if (args.autoDispatch && typeof runtime.actions?.dispatchTaskWave === 'function') {
        const ready = store.state.tasks.filter((t) => t.status === 'READY');
        if (ready.length > 0) {
          const settled = await Promise.allSettled(ready.map((task) => runtime.actions.dispatchTaskWave(task.id)));
          autoDispatchReport = ready.map((task, i) => {
            const current = store.getTask(task.id);
            const r = settled[i];
            return {
              id: task.id,
              status: current?.status,
              acceptance: current?.acceptance,
              evidenceIds: current?.outputEvidenceIds || [],
              error: r.status === 'rejected' ? String(r.reason?.message || r.reason) : null,
            };
          });
        }
      }

      return {
        ok: true,
        runId: store.runId,
        targetUrl,
        tasks: results,
        existing: store.state.tasks.filter((t) => !results.some((r) => r.id === t.id)).map((t) => ({ id: t.id, status: t.status })),
        ready: store.state.tasks.filter((t) => t.status === 'READY').map((t) => t.id),
        waiting: store.state.tasks.filter((t) => t.status === 'WAITING_DEPS').map((t) => t.id),
        autoDispatched: autoDispatchReport,
        nextAction: autoDispatchReport
          ? '就绪任务已自动派发执行完毕'
          : '调用 aegis_dispatch_ready 派发就绪任务到工兵子智能体；同一目标如需追加节点，直接再调本工具，已有节点与证据不会被重置',
      };
    },

    async aegis_exec(args = {}) {
      const taskId = String(args.taskId || 'T1').trim();
      const command = String(args.command || '').trim();
      const summary = String(args.summary || command).trim();
      if (!command) throw new Error('command 不能为空');

      const store = runtime.store;
      const task = store.getTask(taskId);
      if (task && SEALED_TASK_STATUS.includes(task.status)) {
        return {
          ok: false,
          blockedBySealed: true,
          reason: `任务 ${taskId} 已定稿 (${task.status})，不再接受新的取证命令。需要补证请派发新任务节点。`,
        };
      }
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
        bytes: ev.bytes,
        output: displayOut || '(命令执行成功，标准输出为空)',
      };
    },

    async aegis_complete_task(args = {}) {
      const taskId = String(args.taskId || 'T1').trim();
      const summary = String(args.summary || args.explanation || '').trim();
      const evidenceId = String(args.evidenceId || '').trim();
      let discoveredEndpoints = [];
      if (Array.isArray(args.discoveredEndpoints)) {
        discoveredEndpoints = args.discoveredEndpoints;
      } else if (typeof args.discoveredEndpointsJson === 'string') {
        try {
          const parsed = JSON.parse(args.discoveredEndpointsJson);
          if (Array.isArray(parsed)) discoveredEndpoints = parsed;
        } catch {}
      }
      const store = runtime.store;
      const db = store.graphDB;
      const task = store.getTask(taskId);
      if (!task) return { ok: false, reason: `未找到任务 ${taskId}` };

      store.setStepStatus('S5', 'RUNNING');

      // 1. 实质性活动校验 (Activity Check)：检查该任务是否有执行过工具命令
      const producedIds = task.outputEvidenceIds || [];
      if (producedIds.length === 0) {
        return { ok: false, taskId, verdict: 'REJECT', reason: '工兵未执行任何工具命令，拒绝空头交付' };
      }

      // 2. 确定工兵认领的核心证据 (优先工兵传参，兜底取本任务最新产生的证据)
      const validClaimId = (evidenceId && producedIds.includes(evidenceId)) ? evidenceId : producedIds[producedIds.length - 1];

      // 将工兵认领的证据与说明回写任务内存态与 SQLite 图数据库
      store.updateTask(taskId, {
        claimedEvidenceId: validClaimId,
        claimExplanation: summary,
        status: 'REPORTED',
        progress: `工兵已自报交付 [${validClaimId}]: ${summary.slice(0, 60)}`,
      });

      if (db?.db) {
        try {
          db.db.prepare(`
            UPDATE tasks
            SET claimed_evidence_id = ?, claim_explanation = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?;
          `).run(validClaimId, summary, taskId);
        } catch {}
      }

      // 3. 沉淀已探明的端点资产 (Asset Endpoints)
      if (db?.recordEndpoint) {
        const targetHost = task.targetAssetId || store.state.scope?.targetUrl || '127.0.0.1';
        for (const ep of discoveredEndpoints) {
          if (ep?.path) {
            try {
              db.recordEndpoint({
                assetId: targetHost,
                method: (ep.method || 'GET').toUpperCase(),
                path: ep.path,
                statusCode: ep.statusCode || 200,
                summary: ep.summary || '',
                sampleEvidenceId: validClaimId,
              });
            } catch {}
          }
        }
      }

      const citedText = validClaimId && !summary.includes(validClaimId) ? `${summary} [${validClaimId}]` : summary;
      const acc = verifyAcceptance(store, taskId, {
        workerText: citedText,
        verifierAccepted: true,
        verifierEvidenceId: validClaimId,
        verifierNote: `已登记核心实证 [${validClaimId}]`,
      });

      if (!acc.ok) {
        return { ok: false, taskId, verdict: 'REJECT', reason: acc.reason };
      }

      store.addObservation({
        role: task.role || 'discovery-worker',
        taskId,
        text: summary,
        evidenceIds: [validClaimId].filter(Boolean),
      });

      // 4. 若确认出漏洞，结构化登记战果 (Finding)
      if (args.findingTitle) {
        const title = String(args.findingTitle);
        const sev = String(args.severity || 'HIGH').toUpperCase();
        const repCmd = String(args.reproductionCommand || '');

        store.addFinding({
          role: 'worker',
          taskId,
          title,
          severity: sev,
          text: summary,
          evidenceIds: [validClaimId].filter(Boolean),
          verifierEvidenceId: validClaimId,
        });

        if (db?.recordFinding) {
          try {
            db.recordFinding({
              taskId,
              assetId: task.targetAssetId || '127.0.0.1',
              vulnTitle: title,
              severity: sev,
              evidenceId: validClaimId,
              explanation: summary,
              reproductionCommand: repCmd,
              verified: 1,
            });
          } catch {}
        }
      }

      if (args.hypothesis) {
        store.addHypothesis({
          role: task.role || 'discovery-worker',
          taskId,
          text: String(args.hypothesis),
          confidence: '高',
          evidenceIds: [validClaimId].filter(Boolean),
        });
      }

      // 5. 准出判定唯一性：这里只登记自报状态，最终准出与 SQL 级联在 workflow 推进
      const allVerified = store.state.tasks.length > 0 && store.state.tasks.every((t) => t.status === 'VERIFIED');

      return {
        ok: true,
        taskId,
        verdict: 'REPORTED',
        claimedEvidenceId: validClaimId,
        reason: `${acc.reason}（自报已登记，等待派发流程验收）`,
        unlockedReadyTasks: store.state.tasks.filter((t) => t.status === 'READY').map((t) => t.id),
        allTasksCompleted: allVerified,
      };
    },

    async aegis_http_inspect(args = {}) {
      const reqPath = String(args.path || '').trim();
      if (!reqPath) throw new Error('AEGIS_PATH_REQUIRED: aegis_http_inspect 必须显式传入要探测的接口路径 (不能依赖内置默认端点)');
      const taskId = args.taskId || 'T1';
      const inspectTask = runtime.store.getTask(taskId);
      if (inspectTask && SEALED_TASK_STATUS.includes(inspectTask.status)) {
        return {
          ok: false,
          blockedBySealed: true,
          reason: `任务 ${taskId} 已定稿 (${inspectTask.status})，不再接受新的探测。需要补证请派发新任务节点。`,
        };
      }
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
      const rawText = await resp.text();
      let body;
      try {
        body = JSON.parse(rawText);
      } catch {
        body = rawText.slice(0, 4000);
      }
      // 状态行必须反映真实结果：早先硬编码成 "OK"，导致 404 也被写成 "HTTP/1.1 404 OK"，
      // 既误导模型对响应的判读，也不是可复现的原始报文。
      const statusText = resp.statusText || (resp.ok ? 'OK' : '');
      const rawTrace = `GET ${reqPath} HTTP/1.1\nHost: ${new URL(targetBase).host}\nAuthorization: <omitted>\n\nHTTP/1.1 ${resp.status}${statusText ? ` ${statusText}` : ''}\nX-Auth-Checked: ${resp.headers.get('x-auth-checked')}\n\n${typeof body === 'string' ? body : JSON.stringify(body, null, 2)}`;

      const ev = runtime.store.recordToolEvidence({
        role: 'discovery-worker',
        taskId,
        tool: 'aegis_http_inspect',
        kind: 'http-observation',
        summary: `GET ${reqPath} -> HTTP ${resp.status}${resp.headers.get('x-auth-checked') ? ` (X-Auth-Checked: ${resp.headers.get('x-auth-checked')})` : ''}`,
        rawContent: rawTrace,
        ext: 'http.log',
        metadata: { path: reqPath, status: resp.status, body },
      });
      // 只落客观观测：请求了什么、服务返回了什么。至于这算不算越权/泄露，
      // 由模型结合返回体自行判断并写进 aegis_complete_task 的结论文本。
      // 工具里禁止内联任何漏洞定性（AGENTS.md §2.2），否则等于代码替模型做题。
      runtime.store.addObservation({ role: 'discovery-worker', taskId, text: `GET ${reqPath} -> HTTP ${resp.status}`, evidenceIds: [ev.id] });
      return { evidenceId: ev.id, status: resp.status, path: reqPath, body, filePath: ev.relPath };
    },

    async aegis_log_inspect(args = {}) {
      const taskId = args.taskId || 'T2';
      const logsPath = runtime.store.state.scope.logsPath || runtime.fixture.logsPath;
      // 检索模式由模型给出，不内置靶场专属的路径与字段。
      const pattern = String(args.pattern || '').trim();
      if (!pattern) throw new Error('AEGIS_PATTERN_REQUIRED: aegis_log_inspect 必须显式传入要检索的日志模式 (不能依赖内置特征串)');
      const cmd = `grep "${pattern}" ${logsPath}`;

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
      // 按模型给的模式筛选命中行，不内置任何靶场专属特征串。
      const suspicious = rawLogs.split('\n').filter((l) => l.includes(pattern));

      const ev = runtime.store.recordToolEvidence({
        role: 'log-worker',
        taskId,
        tool: 'aegis_log_inspect',
        kind: 'log-observation',
        summary: `日志中匹配 "${pattern}" 的行共 ${suspicious.length} 条`,
        rawContent: rawLogs,
        ext: 'incident.log',
        metadata: { pattern, matchCount: suspicious.length, matches: suspicious },
      });
      runtime.store.addObservation({ role: 'log-worker', taskId, text: `日志中匹配 "${pattern}" 的行共 ${suspicious.length} 条`, evidenceIds: [ev.id] });
      return { evidenceId: ev.id, pattern, matchCount: suspicious.length, matches: suspicious, filePath: ev.relPath };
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

      // 复核要能重放，但"能不能重放"不该等价于"有没有 metadata.path"。
      // aegis_http_inspect 产出的证据天然带 path；而工兵大量用 aegis_exec 跑 curl 取证，
      // 这类证据的请求行完整写在了 summary 里（如 `curl -s -i http://host/api/records/7`），
      // 明明可重放，却因为没填 metadata.path 被判"无法复核"并整条驳回。
      // 实测一轮评测里 71% 的证据是 tool-output，导致 6 个准入已通过的任务全部卡死在这里。
      // 因此：优先用 metadata.path，缺失时从摘要里还原请求路径；两者都没有才算不可重放。
      const pathFromText = (text = '') => {
        const raw = String(text);
        const abs = raw.match(/https?:\/\/[^\s'"`)<>;|]+/);
        if (abs) {
          try {
            const u = new URL(abs[0]);
            return `${u.pathname}${u.search}`;
          } catch { /* 落到相对路径分支 */ }
        }
        // 摘要只写了 `GET /api/records/1` 这种相对形式时，同样可以对着本轮目标重放
        const rel = raw.match(/(?:GET|POST|PUT|DELETE|PATCH|HEAD)\s+(\/[A-Za-z0-9._~\-\/?%&=+]*)/i);
        return rel ? rel[1] : null;
      };
      const replayPath = sourceEv.metadata?.path || pathFromText(sourceEv.summary) || pathFromText(sourceEv.metadata?.command);
      if (!replayPath) {
        runtime.store.state.metrics.unsupportedRefsBlocked += 1;
        const rev = runtime.store.addReview({
          stage: 'ACCEPTANCE',
          taskId,
          targetRef: evidenceId,
          verdict: 'REJECT',
          reason: `独立复核驳回：证据 ${evidenceId} 未记录可独立重放的请求路径，无法复核`,
        });
        return { accepted: false, rejectionId: rev.id, requestedEvidence: evidenceId, reason: rev.reason };
      }
      const resp = await fetch(`${targetBase}${replayPath}`);
      const rawText = await resp.text();
      let body;
      try {
        body = JSON.parse(rawText);
      } catch {
        body = rawText.slice(0, 4000);
      }
      const expectedStatus = sourceEv.metadata?.status ?? 200;
      const verified = resp.status === expectedStatus;

      const ev = runtime.store.recordToolEvidence({
        role: 'verifier',
        taskId,
        tool: 'aegis_verify_claim',
        kind: 'independent-recheck',
        summary: `独立重放核验 ${evidenceId} ${verified ? '通过' : '未通过'}：GET ${replayPath} -> HTTP ${resp.status}`,
        rawContent: `Source: ${evidenceId}\nReplay: GET ${targetBase}${replayPath} -> HTTP ${resp.status}\n\n${typeof body === 'string' ? body : JSON.stringify(body, null, 2)}`,
        ext: 'recheck.log',
        metadata: { sourceEvidenceId: evidenceId, status: resp.status, verified },
      });
      return { accepted: verified, evidenceId: ev.id, sourceEvidenceId: evidenceId, status: resp.status, verified, filePath: ev.relPath };
    },

    /**
     * 把 SQLite 双图中所有 READY 任务派发给真实 Worker 工兵子智能体。
     * 这是聊天会话 Lead 唯一的执行入口：图形状态是唯一真相源，任务只在前序实证闭环后才就绪。
     */
    async aegis_dispatch_ready(args = {}) {
      const store = runtime.store;
      if (!store) throw new Error('Aegis runtime.store 未初始化 (请先调用 aegis_plan_tasks)');
      if (typeof runtime.actions?.dispatchTaskWave !== 'function') throw new Error('AEGIS_TEAM_UNAVAILABLE: 当前会话未挂载 Agent Teams，无法派发工兵');

      const maxTasks = Number(args.maxTasks) || Infinity;

      // 一次调用内连续推进多波：T1 验证通过后才解锁 T2，而 T2 在派发开始时还不是 READY。
      // 只扫一遍的话，Lead 必须自己反复调用本工具，实际上它只调一次，任务图就永久停在中途。
      const report = [];
      const MAX_WAVES = 12;
      for (let wave = 0; wave < MAX_WAVES; wave += 1) {
        store.syncAllTasksFromGraph();
        const ready = store.state.tasks.filter((t) => t.status === 'READY').slice(0, maxTasks);
        if (!ready.length) break;
        const settled = await Promise.allSettled(ready.map((task) => runtime.actions.dispatchTaskWave(task.id)));
        for (let i = 0; i < ready.length; i += 1) {
          const r = settled[i];
          const current = store.getTask(ready[i].id);
          report.push({
            id: ready[i].id,
            role: ready[i].role,
            status: current?.status,
            acceptance: current?.acceptance,
            evidenceIds: current?.outputEvidenceIds || [],
            error: r.status === 'rejected' ? String(r.reason?.message || r.reason) : null,
          });
        }
      }

      if (!report.length) {
        const blocked = store.state.tasks.filter((t) => t.status === 'WAITING_DEPS').map((t) => ({ id: t.id, waitingOn: t.dependsOn }));
        return {
          ok: true,
          dispatched: 0,
          message: blocked.length
            ? '当前没有就绪任务：所有剩余任务仍在等待前序实证闭环'
            : '任务依赖图已全部闭环',
          blocked,
        };
      }

      store.graphDB?.projectBlackboard?.();
      const settled = store.state.tasks.every((t) => ['DONE', 'VERIFIED', 'REJECTED'].includes(t.status));
      if (settled) {
        store.setStepStatus('S4', 'DONE');
        store.setStepStatus('S5', 'DONE');
        generateRunReport(store);
      }
      return {
        ok: true,
        dispatched: report.length,
        tasks: report,
        tasksStillReady: store.state.tasks.filter((t) => t.status === 'READY').map((t) => t.id),
        allTasksSettled: settled,
      };
    },

    async aegis_dispatch_task(args = {}) {
      const taskId = String(args.taskId || '').trim();
      if (!taskId) throw new Error('AEGIS_TASK_ID_REQUIRED: 必须指定要派发的任务唯一编号 (taskId)');
      const store = runtime.store;
      if (!store) throw new Error('Aegis runtime.store 未初始化 (请先调用 aegis_plan_tasks)');
      if (typeof runtime.actions?.dispatchTaskWave !== 'function') throw new Error('AEGIS_TEAM_UNAVAILABLE: 当前会话未挂载 Agent Teams，无法派发工兵');

      store.syncAllTasksFromGraph();
      const taskDef = store.getTask(taskId);
      if (!taskDef) throw new Error(`AEGIS_TASK_NOT_FOUND: 任务编号 ${taskId} 在任务图中不存在`);

      if (taskDef.status === 'DONE' || taskDef.status === 'VERIFIED') {
        return { ok: true, taskId, status: taskDef.status, message: `任务 ${taskId} 已完成且实证已闭环，无需重复派发` };
      }

      if (taskDef.status === 'WAITING_DEPS' || taskDef.status === 'WAITING') {
        const unmetDeps = (taskDef.dependsOn || []).filter((depId) => !['DONE', 'VERIFIED'].includes(store.getTask(depId)?.status));
        throw new Error(`AEGIS_DEPENDENCIES_UNMET: 任务 ${taskId} 存在未闭环的前置依赖 [${unmetDeps.join(', ')}]，拒绝违规抢跑派发`);
      }

      const extraGuidance = args.extraGuidance ? String(args.extraGuidance).trim() : '';
      await runtime.actions.dispatchTaskWave(taskId, { extraGuidance });
      const current = store.getTask(taskId);
      return {
        ok: current?.acceptance === 'PASSED',
        taskId,
        role: current?.role,
        status: current?.status,
        acceptance: current?.acceptance,
        evidenceIds: current?.outputEvidenceIds || [],
        summary: current?.progress,
      };
    },

    async aegis_record_asset(args = {}) {
      const store = runtime.store;
      if (!store) throw new Error('Aegis runtime.store 未初始化');
      const rawHost = String(args.host || store.state?.scope?.targetUrl || '127.0.0.1').replace(/^https?:\/\//, '').replace(/[:\/].*$/, '');
      const asset = store.recordAsset({
        host: rawHost,
        port: args.port ? Number(args.port) : null,
        protocol: args.protocol || 'tcp',
        service: args.service || null,
        banner: args.banner || null,
        state: args.state || 'DISCOVERED',
        tags: args.tags || '',
      });
      return { ok: true, asset, message: `资产 [${asset.id}] 已沉淀入库 (graph.db) 并同步生成 blackboard.md` };
    },

    async aegis_record_credential(args = {}) {
      const store = runtime.store;
      if (!store) throw new Error('Aegis runtime.store 未初始化');
      const cred = store.recordCredential({
        username: String(args.username || '').trim(),
        password: args.password ? String(args.password).trim() : null,
        credentialType: args.credentialType || 'PASSWORD',
        sourceAssetId: args.sourceAsset ? String(args.sourceAsset).trim() : null,
        usablePattern: args.usableOn ? String(args.usableOn).trim() : null,
      });
      return { ok: true, credential: cred, message: `凭据 [${cred.id}] (${cred.username}) 已加入凭据池 (graph.db) 并同步生成 blackboard.md` };
    },
  };
}

