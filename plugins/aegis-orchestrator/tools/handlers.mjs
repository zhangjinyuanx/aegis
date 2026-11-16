import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { AegisStateStore, SEALED_TASK_STATUS } from '../../../src/state/store.mjs';
import { verifyAdmission, verifyAcceptance } from '../../../src/core/gates.mjs';
import { looksExploitable } from '../../../src/core/findings.mjs';
import { generateRunReport } from '../../../src/report/generator.mjs';

export function createToolHandlers(runtime, { AEGIS_ROOT } = {}) {
  return {
    async aegis_plan_tasks(args = {}) {
      const requested = String(args.targetUrl || '').trim().replace(/\/+$/, '');
      const inRun = runtime.store?.state?.scope?.targetUrl || '';
      const targetUrl = requested || inRun;
      if (!targetUrl) throw new Error('AEGIS_TARGET_REQUIRED: 未能从自然语言目标中指定目标地址 (targetUrl)，拒绝在无目标的情况下建立任务图');
      const goalSummary = String(args.goalSummary || `对目标 ${targetUrl} 执行自主安全取证`);
      let parsedTasks = [];
      try {
        parsedTasks = typeof args.tasksJson === 'string' ? JSON.parse(args.tasksJson) : Array.isArray(args.tasksJson) ? args.tasksJson : [];
      } catch (e) {
        throw new Error(`tasksJson 格式错误，需为合法 JSON 数组: ${e.message}`);
      }
      if (!parsedTasks.length && !(runtime.store?.state?.tasks?.length)) {
        throw new Error('AEGIS_PLAN_EMPTY: tasksJson 不能为空，必须按目标自主拆解出真实任务拓扑');
      }

      // 仅在当前演练尚未开跑（空壳），或当前演练正在进行中（RUNNING）时复用 store（支持同轮增量扩图）。
      // 一旦上一轮已收口完成 (COMPLETED) 或异常终止，坚决开辟新 run，严禁跨会话绑架已完成的历史任务图。
      const existing = runtime.store;
      const curScope = existing?.state?.scope;
      const untouched = Boolean(existing) && !curScope?.targetUrl && !(existing?.state?.tasks?.length);
      const isRunningSame = Boolean(existing) && existing.state?.status === 'RUNNING' && (!targetUrl || curScope?.targetUrl === targetUrl);
      const reusable = untouched || isRunningSame;

      let store = existing;
      if (!reusable) {
        store = new AegisStateStore({
          rootDir: AEGIS_ROOT,
          modelName: 'deepseek-official/deepseek-flash (Natural Language Autonomous)',
        });
        runtime.store = store;
        if (runtime.agentTeams) {
          runtime.agentTeams.harnessTasks = new Map();
        }
      }
      const changed = (store.state.scope.rawInput || '') !== goalSummary;
      store.setScope({
        rawInput: goalSummary,
        targetUrl: targetUrl || '',
        authorized: true,
      });

      store.setStepStatus('S1', 'DONE');
      if (changed) store.addStepItem('S1', { text: `已解析自然语言目标: "${goalSummary}"${targetUrl ? ` (目标: ${targetUrl})` : ''}`, status: 'DONE' });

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
      const shouldAutoDispatch = args.autoDispatch !== false;
      const syncWait = Boolean(args.syncWait || process.env.AEGIS_SYNC_WAIT);
      if (shouldAutoDispatch && typeof runtime.actions?.dispatchTaskWave === 'function') {
        const maxTasks = Number(args.maxTasks) || Infinity;
        store.syncAllTasksFromGraph();

        if (syncWait) {
          // 【同步批处理模式】：用于 CLI 无头盲测与批处理，持续调度直到所有就绪节点及其下游级联拓扑结算
          const report = [];
          const MAX_WAVES = 16;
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
          if (report.length > 0) {
            autoDispatchReport = report;
            store.graphDB?.projectBlackboard?.();
            const allSettled = store.state.tasks.every((t) => ['DONE', 'VERIFIED', 'REJECTED'].includes(t.status));
            if (allSettled) {
              store.setStepStatus('S4', 'DONE');
              store.setStepStatus('S5', 'DONE');
              try { generateRunReport(store); } catch {}
            }
          }
        } else {
          // 【异步事件驱动模式】：用于 Web 实时持久会话
          const ready = store.state.tasks.filter((t) => t.status === 'READY').slice(0, maxTasks);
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
              const p = runtime.actions.dispatchTaskWave(task.id, { signal: taskAbort.signal })
                .catch((err) => {
                  const isAborted = String(err?.message || err).includes('ABORTED');
                  store.updateTask(task.id, {
                    status: isAborted ? 'CANCELLED' : 'FAILED',
                    progress: isAborted ? '任务已被中止' : `派发执行异常: ${err?.message || err}`,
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
          ? (syncWait
              ? '就绪任务及其下游级联拓扑已全量派发执行完毕；如需针对新发现追加后续任务，直接再次调用本工具（aegis_plan_tasks）扩图即可。'
              : '首波就绪工兵已自动派发至后台；主控请进入待命状态，工兵交卷并通过门禁后会通过 Agent Teams 原生信箱主动向您汇报。')
          : '同一目标如需追加节点，直接再调本工具，已有节点与证据不会被重置',
      };
    },

    async aegis_stop_task(args = {}) {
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
      const store = runtime.store;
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
        stopReason: status,
        status: 'REPORTED',
        progress: stopProgress,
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
      runtime.activeDispatches ??= new Map();
      const taskAbort = new AbortController();
      const p = runtime.actions.dispatchTaskWave(taskId, { extraGuidance, signal: taskAbort.signal })
        .catch((err) => {
          const isAborted = String(err?.message || err).includes('ABORTED');
          store.updateTask(taskId, {
            status: isAborted ? 'CANCELLED' : 'FAILED',
            progress: isAborted ? '任务已被中止' : `派发执行异常: ${err?.message || err}`,
          });
        })
        .finally(() => {
          runtime.activeDispatches.delete(taskId);
        });
      runtime.activeDispatches.set(taskId, { promise: p, abortController: taskAbort });

      return {
        ok: true,
        taskId,
        role: taskDef.role,
        status: 'DISPATCHED_ASYNC',
        message: '工兵已在后台异步启动，完成后将通过团队信箱主动向您汇报',
        nextAction: '请进入待命状态，等待工兵完成战报',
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

