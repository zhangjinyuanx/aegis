import { verifyAcceptance } from '../../../src/core/gates.mjs';

function resolveWindow(total, offset = 1, limit, defaultLimit = 150, maxLimit = 500) {
  const maxItems = Math.min(Math.max(Math.trunc(Number(limit) || defaultLimit), 1), maxLimit);
  const rawOffset = Math.trunc(Number(offset));
  const startIdx = Number.isFinite(rawOffset) && rawOffset < 0
    ? Math.max(0, total + rawOffset)
    : Math.max(0, (Number.isFinite(rawOffset) && rawOffset > 0 ? rawOffset : 1) - 1);
  return { startIdx, endLimit: Math.min(total, startIdx + maxItems) };
}

function sliceLines(raw, offset = 1, limit = 150, maxChars = 12000, query = '') {
  const rawLines = String(raw ?? '').replace(/\r?\n$/, '').split(/\r?\n/);
  const q = String(query || '').trim().toLowerCase();
  const entries = rawLines
    .map((line, i) => [i + 1, line])
    .filter(([, line]) => !q || line.toLowerCase().includes(q));
  const { startIdx, endLimit } = resolveWindow(entries.length, offset, limit, 150, 500);
  const out = [];
  let charCount = 0;
  let endIdx = startIdx;
  let charTruncated = false;
  for (let i = startIdx; i < endLimit; i++) {
    const [lineNo, text] = entries[i];
    const formatted = `${lineNo}: ${text}`;
    if (charCount + formatted.length > maxChars) {
      if (out.length === 0) {
        out.push(`${formatted.slice(0, maxChars)}... [单行过长已按 ${maxChars} 字符截断]`);
        endIdx = i + 1;
      }
      charTruncated = true;
      break;
    }
    out.push(formatted);
    charCount += formatted.length + 1;
    endIdx = i + 1;
  }
  return {
    totalLines: rawLines.length,
    ...(q ? { matchedLines: entries.length } : {}),
    startLine: entries.length === 0 ? 0 : startIdx + 1,
    endLine: endIdx,
    truncated: charTruncated || endIdx < entries.length || startIdx > 0,
    content: out.join('\n'),
  };
}

function paginateItems(items, offset = 1, limit = 50, query = '') {
  const q = String(query || '').trim().toLowerCase();
  const filtered = q ? items.filter((item) => JSON.stringify(item).toLowerCase().includes(q)) : items;
  const { startIdx, endLimit } = resolveWindow(filtered.length, offset, limit, 50, 200);
  const sliced = filtered.slice(startIdx, endLimit);
  return {
    count: filtered.length,
    total: filtered.length,
    offset: filtered.length === 0 ? 0 : startIdx + 1,
    returned: sliced.length,
    truncated: endLimit < filtered.length || startIdx > 0,
    items: sliced,
  };
}

export function createToolHandlers(runtime, { AEGIS_ROOT } = {}) {
  const requireStore = (exec) => {
    const store = runtime.getRunStore?.(exec?.agent) ?? null;
    if (!store) {
      throw new Error('AEGIS_RUN_NOT_INITIALIZED: 活跃运行实例不存在，请先通过主控首轮用户消息触发创建');
    }
    return store;
  };

  return {
    async aegis_plan_tasks(args = {}, exec = null) {
      const store = requireStore(exec);
      const requested = String(args.targetUrl || '').trim().replace(/\/+$/, '');
      const inRun = store.state?.scope?.targetUrl || '';
      const targetUrl = requested || inRun;
      if (!targetUrl) throw new Error('AEGIS_TARGET_REQUIRED: 未能从自然语言目标中指定目标地址 (targetUrl)，拒绝在无目标的情况下建立任务图');
      const goalSummary = String(args.goalSummary || `对目标 ${targetUrl} 执行自主安全取证`);
      let parsedTasks = [];
      try {
        parsedTasks = typeof args.tasksJson === 'string' ? JSON.parse(args.tasksJson) : Array.isArray(args.tasksJson) ? args.tasksJson : [];
      } catch (e) {
        throw new Error(`tasksJson 格式错误，需为合法 JSON 数组: ${e.message}`);
      }
      if (!parsedTasks.length && !(store.state?.tasks?.length)) {
        throw new Error('AEGIS_PLAN_EMPTY: tasksJson 不能为空，必须按目标自主拆解出真实任务拓扑');
      }

      const changed = (store.state.scope.rawInput || '') !== goalSummary;
      store.setScope({
        rawInput: goalSummary,
        targetUrl: targetUrl || '',
        authorized: true,
      });

      if (store.state.status === 'COMPLETED') {
        store.setStatus('RUNNING');
      }
      store.setStepStatus('S1', 'DONE');
      if (changed) store.addStepItem('S1', { text: `已解析自然语言目标: "${goalSummary}"${targetUrl ? ` (目标: ${targetUrl})` : ''}`, status: 'DONE' });

      const touchedIds = new Set();
      const results = [];
      const skipped = [];
      for (const t of parsedTasks) {
        const id = String(t.id || `T${results.length + skipped.length + 1}`);
        if (touchedIds.has(id)) continue;
        const existing = store.getTask(id);
        if (existing && ['RUNNING', 'VERIFIED', 'UNVERIFIED'].includes(existing.status)) {
          skipped.push({ id, status: existing.status, reason: '节点已执行或进入只读终态，禁止原地覆盖；如需换路请新建节点（如 T#B）' });
          continue;
        }
        touchedIds.add(id);
        const retire = String(t.status || '').toUpperCase() === 'UNVERIFIED';
        const taskObj = store.upsertTask({
          id,
          title: t.title || t.subject || existing?.title || '未命名任务',
          guidance: t.guidance !== undefined ? String(t.guidance) : (existing?.guidance || ''),
          role: t.role ? String(t.role) : (existing?.role || 'worker'),
          ...(retire ? { status: 'UNVERIFIED', progress: '✗ 主控已废止', resultSummary: String(t.guidance || t.reason || '主控废止/改道') } : {}),
          dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : undefined,
        });
        results.push({ id: taskObj.id, title: taskObj.title, status: taskObj.status, updated: Boolean(existing) });
      }
      store.setStatus('RUNNING');

      store.setStepStatus('S2', 'DONE');
      if (results.length > 0) {
        store.addStepItem('S2', { text: `AI 已自主编排 ${results.length} 个任务 (${results.map((r) => r.id).join(' -> ')})`, status: 'DONE' });
      }
      store.setStepStatus('S3', 'DONE');
      store.addStepItem('S3', { text: `依赖审查完成：就绪任务 [${results.filter((r) => r.status === 'READY').map((r) => r.id).join(', ')}]`, status: 'DONE' });
      store.setStepStatus('S4', 'RUNNING');

      // 依赖解算交给 SQLite
      store.graphDB?._resolveDependencies?.();

      let autoDispatchReport = null;
      const shouldAutoDispatch = args.autoDispatch !== false;
      const syncWait = Boolean(args.syncWait || process.env.AEGIS_SYNC_WAIT);
      if (shouldAutoDispatch && typeof runtime.actions?.dispatchTaskWave === 'function') {
        const maxTasks = Number(args.maxTasks) || Infinity;

        if (syncWait) {
          // 【同步批处理模式】：用于 CLI 无头盲测与批处理，持续调度直到所有就绪节点及其下游级联拓扑结算
          const report = [];
          const MAX_WAVES = 16;
          for (let wave = 0; wave < MAX_WAVES; wave += 1) {
            const ready = store.state.tasks.filter((t) => t.status === 'READY' && !runtime.activeDispatches?.has(t.id)).slice(0, maxTasks);
            if (!ready.length) break;
            const settled = await Promise.allSettled(ready.map((task) => runtime.actions.dispatchTaskWave(task.id, { store })));
            for (let i = 0; i < ready.length; i += 1) {
              const r = settled[i];
              const current = store.getTask(ready[i].id);
              report.push({
                id: ready[i].id,
                role: ready[i].role,
                status: current?.status,
                evidenceIds: current?.outputEvidenceIds || [],
                error: r.status === 'rejected' ? String(r.reason?.message || r.reason) : null,
              });
            }
          }
          if (report.length > 0) {
            autoDispatchReport = report;
            store.graphDB?.compileBlackboardMarkdown?.();
            runtime.actions?.settleRunIfComplete?.(store);
          }
        } else {
          // 【异步事件驱动模式】：精准派发本次显式提交/更新且处于 READY 的任务，绝不盲扫误拉未点名旧节点
          const ready = store.state.tasks
            .filter((t) => t.status === 'READY' && touchedIds.has(t.id) && !runtime.activeDispatches?.has(t.id))
            .slice(0, maxTasks);
          if (ready.length > 0) {
            runtime.activeDispatches ??= new Map();
            autoDispatchReport = ready.map((task) => ({
              id: task.id,
              role: task.role,
              status: 'DISPATCHED_ASYNC',
              message: '工兵已在后台并发启动攻坚，完成后通过信箱汇报',
            }));

            for (const task of ready) {
              const taskAbort = new AbortController();
              const p = runtime.actions.dispatchTaskWave(task.id, { signal: taskAbort.signal, store })
                .catch((err) => {
                  const isAborted = String(err?.message || err).includes('ABORTED');
                  store.updateTask(task.id, {
                    status: 'UNVERIFIED',
                    progress: isAborted ? '✗ 任务已被中止' : `✗ 派发执行异常: ${err?.message || err}`,
                    resultSummary: isAborted ? '任务已被外部中止' : `派发执行异常: ${err?.message || err}`,
                  });
                })
                .finally(() => {
                  runtime.activeDispatches.delete(task.id);
                });
              runtime.activeDispatches.set(task.id, { promise: p, abortController: taskAbort });
            }
          }
        }
      }

      if ((runtime.activeDispatches?.size || 0) === 0) {
        runtime.actions?.settleRunIfComplete?.(store);
      }

      return {
        ok: true,
        runId: store.runId,
        targetUrl,
        tasks: results,
        ...(skipped.length > 0 ? { skipped } : {}),
        existing: store.state.tasks.filter((t) => !results.some((r) => r.id === t.id)).map((t) => ({ id: t.id, status: t.status })),
        ready: store.state.tasks.filter((t) => t.status === 'READY').map((t) => t.id),
        waiting: store.state.tasks.filter((t) => t.status === 'WAITING_DEPS').map((t) => t.id),
        autoDispatched: autoDispatchReport,
        nextAction: autoDispatchReport
          ? (syncWait
              ? '就绪任务及其下游级联拓扑已全量派发执行完毕；如需针对新发现追加后续任务，直接再次调用本工具（aegis_plan_tasks）扩图即可。'
              : '本次点名的就绪工兵已自动派发至后台；主控请进入待命状态，工兵交卷并通过门禁后会通过 Agent Teams 原生信箱主动向您汇报。')
          : '如需启动下游已就绪节点或改绑/废止未运行分支，直接调用 aegis_plan_tasks 提交对应节点 id 即可',
      };
    },

    async aegis_stop_task(args = {}, exec = null) {
      const taskId = String(args.taskId || 'T1').trim();
      const status = String(args.status || 'COMPLETED').toUpperCase();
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
      const store = requireStore(exec);
      const db = store.graphDB;
      const task = store.getTask(taskId);
      if (!task) return { ok: false, reason: `未找到任务 ${taskId}` };

      store.setStepStatus('S5', 'RUNNING');

      // 1. 实质性活动校验 (Activity Check)：检查该任务是否有执行过工具命令
      const producedIds = task.outputEvidenceIds || [];
      if (producedIds.length === 0) {
        return { ok: false, taskId, verdict: 'REJECT', reason: '工兵未执行任何工具命令，拒绝空头停机' };
      }

      // 2. 确定工兵认领的核心证据 (优先工兵传参，兜底取本任务最新产生的证据)
      const validClaimId = (evidenceId && producedIds.includes(evidenceId)) ? evidenceId : producedIds[producedIds.length - 1];

      // 将工兵认领的证据、说明与停机类型回写任务内存态与 SQLite 图数据库
      const stopProgress = status === 'INTERRUPTED'
        ? `工兵已中断封存 [${validClaimId}]: ${summary.slice(0, 60)}`
        : `工兵已停机交付 [${validClaimId}]: ${summary.slice(0, 60)}`;

      store.updateTask(taskId, {
        claimedEvidenceId: validClaimId,
        claimExplanation: summary,
        progress: stopProgress,
      });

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

      const acc = verifyAcceptance(store, taskId, {
        workerText: summary,
        claimedEvidenceId: validClaimId,
        stopReason: status,
      });

      if (!acc.ok && !acc.interrupted) {
        return { ok: false, taskId, verdict: 'REJECT', reason: acc.reason };
      }

      store.addObservation({
        role: task.role || 'discovery-worker',
        taskId,
        text: summary,
        evidenceIds: [validClaimId].filter(Boolean),
      });

      // 4. 若确认出漏洞，结构化登记战果 (Finding，由 store.addFinding 单口落盘 graph.db + state)
      if (args.findingTitle) {
        const title = String(args.findingTitle);
        const sev = String(args.severity || 'HIGH').toUpperCase();
        const repCmd = String(args.reproductionCommand || '');

        store.addFinding({
          role: 'worker',
          taskId,
          assetId: task.targetAssetId || '127.0.0.1',
          title,
          severity: sev,
          text: summary,
          evidenceIds: [validClaimId].filter(Boolean),
          verifierEvidenceId: validClaimId,
          reproductionCommand: repCmd,
        });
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

      const allVerified = store.state.tasks.length > 0 && store.state.tasks.every((t) => t.status === 'VERIFIED');

      return {
        ok: true,
        taskId,
        verdict: acc.ok ? 'VERIFIED' : 'UNVERIFIED',
        claimedEvidenceId: validClaimId,
        reason: acc.reason,
        unlockedReadyTasks: store.state.tasks.filter((t) => t.status === 'READY').map((t) => t.id),
        allTasksCompleted: allVerified,
      };
    },

    async aegis_record_asset(args = {}, exec = null) {
      const store = requireStore(exec);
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

    async aegis_record_credential(args = {}, exec = null) {
      const store = requireStore(exec);
      const cred = store.recordCredential({
        username: String(args.username || '').trim(),
        password: args.password ? String(args.password).trim() : null,
        credentialType: args.credentialType || 'PASSWORD',
        sourceAssetId: args.sourceAsset ? String(args.sourceAsset).trim() : null,
        usablePattern: args.usableOn ? String(args.usableOn).trim() : null,
      });
      return { ok: true, credential: cred, message: `凭据 [${cred.id}] (${cred.username}) 已加入凭据池 (graph.db) 并同步生成 blackboard.md` };
    },

    async aegis_read_evidence(args = {}, exec = null) {
      const store = requireStore(exec);
      const rawId = String(args.id || '').trim().replace(/^\[|\]$/g, '').toUpperCase();
      if (!rawId) throw new Error('AEGIS_EVIDENCE_ID_REQUIRED: 请传入编号（如 E137、T10、F1/O2/H1/R3/CRED-1、清单 E/F/O/H/R/A/C 或 BLACKBOARD）');
      const query = String(args.query || '').trim();

      if (rawId === 'BLACKBOARD' || rawId === 'BB') {
        const bb = store.state?.blackboard || {};
        const md = store.graphDB?.compileBlackboardMarkdown?.() || '';
        const countsNote = `\n> 黑板附加记录: 观测 O(${bb.observations?.length || 0}) | 假设 H(${bb.hypotheses?.length || 0}) | 门禁审查 R(${bb.reviews?.length || 0}) | 实证 E(${bb.evidence?.length || 0}) —— 可传 "E"/"O"/"H"/"R"/"A"/"C" 或具体编号/query 查询\n`;
        return { ok: true, id: 'BLACKBOARD', ...sliceLines(md + countsNote, args.offset, args.limit, 12000, query) };
      }

      const bb = store.state?.blackboard || {};
      const listLoaders = {
        E: () => (bb.evidence || []).map((ev) => ({
          id: ev.id,
          taskId: ev.taskId || null,
          role: ev.role || 'worker',
          tool: ev.tool || 'bash',
          bytes: ev.bytes || 0,
          summary: ev.summary || '',
        })),
        F: () => bb.findings || [],
        O: () => bb.observations || [],
        H: () => bb.hypotheses || [],
        R: () => bb.reviews || [],
        A: () => store.graphDB?.getAssets?.() || [],
        ASSETS: () => store.graphDB?.getAssets?.() || [],
        C: () => store.graphDB?.getCredentials?.() || [],
        CREDS: () => store.graphDB?.getCredentials?.() || [],
        CREDENTIALS: () => store.graphDB?.getCredentials?.() || [],
      };

      if (listLoaders[rawId]) {
        const category = { ASSETS: 'A', CREDS: 'C', CREDENTIALS: 'C' }[rawId] || rawId;
        return { ok: true, category, ...paginateItems(listLoaders[rawId](), args.offset, args.limit, query) };
      }

      const itemMatch = rawId.match(/^(?:([FOHR])(\d+)|CRED-(\d+))$/);
      if (itemMatch) {
        const cat = itemMatch[1] || 'C';
        const item = listLoaders[cat]().find((x) => String(x.id).toUpperCase() === rawId);
        return item ? { ok: true, item } : { ok: false, error: `未找到记录 ${rawId}` };
      }

      if (rawId === 'LEAD') {
        const items = (store.graphDB?.getExchanges?.('LEAD') || []).map((ex) => {
          const cmd = ex.command ? ex.command.replace(/\s+/g, ' ').slice(0, 100) : (ex.summary || '');
          return { id: ex.id, tool: ex.tool || 'bash', bytes: ex.byte_size || 0, summary: cmd };
        });
        const page = paginateItems(items, args.offset, args.limit, query);
        return {
          ok: true,
          id: 'LEAD',
          title: '主控 (Lead) 自跑直采实证',
          status: 'LEAD',
          stopReason: null,
          summary: `共收录主控自跑实证 ${page.total} 条`,
          evidenceCount: page.total,
          truncated: page.truncated,
          evidence: page.items,
        };
      }

      if (/^T\d+$/.test(rawId)) {
        const task = store.getTask(rawId);
        if (!task) return { ok: false, error: `未找到任务 ${rawId}` };
        const items = (task.outputEvidenceIds || []).map((eid) => {
          const ev = store.getEvidence(eid);
          const cmd = ev?.metadata?.command ? ev.metadata.command.replace(/\s+/g, ' ').slice(0, 100) : (ev?.summary || '');
          return { id: eid, tool: ev?.tool || 'bash', bytes: ev?.bytes || 0, summary: cmd };
        });
        const page = paginateItems(items, args.offset, args.limit, query);
        return {
          ok: true,
          id: rawId,
          title: task.title,
          status: task.status,
          stopReason: task.stopReason || null,
          summary: task.resultSummary || task.progress || '',
          evidenceCount: page.total,
          truncated: page.truncated,
          evidence: page.items,
        };
      }

      const ev = store.readEvidenceContent(rawId);
      if (!ev) return { ok: false, error: `未找到实证 ${rawId}` };
      return {
        ok: true,
        id: ev.id,
        taskId: ev.taskId || null,
        tool: ev.tool,
        command: ev.metadata?.command || '',
        bytes: ev.bytes || 0,
        ...sliceLines(ev.raw, args.offset, args.limit, 12000, query),
      };
    },
  };
}

