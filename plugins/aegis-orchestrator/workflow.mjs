import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { verifyAcceptance } from '../../src/core/gates.mjs';
import { generateRunReport } from '../../src/report/generator.mjs';
import { SEALED_TASK_STATUS } from '../../src/state/db.mjs';
import { getWorkerWrapupPrompt, normalizeRole } from './roles.mjs';

/**
 * 抑制 DSH 原生子智能体退出时的二次重复通告 (subagent-settled / Subtask status updated)
 * 锁定 activation.announced = false，确保主控只接收 Aegis 门禁通过且包含拓扑解锁指令的单一权威团队战报
 */
function suppressSubagentSettlementNotice(ctx, childId) {
  if (!ctx || !childId) return;
  try {
    const subagents = ctx.subagents || ctx.get?.('subagents') || ctx.reflect?.get?.('subagents', false);
    const registry = subagents?.continuations?.activations;
    const activation = registry?.get?.(childId) || registry?.resident?.get?.(childId);
    if (activation) {
      try {
        Object.defineProperty(activation, 'announced', {
          get() { return false; },
          set() { /* 拒绝被 deliverFollowup 等重置为 true */ },
          configurable: true,
        });
      } catch {
        activation.announced = false;
      }
    }
  } catch {}
}

export function createRuntimeActions(ctx, runtime, { AEGIS_ROOT, TASK_SOFT_TIMEOUT_MS = 600000, TASK_WRAPUP_GRACE_MS = 45000 } = {}) {
  const dispatchKey = (store, taskId) => `${store?.runId || 'default'}:${taskId}`;
  const hasActiveForStore = (store) => Array.from(runtime.activeDispatches?.values() || []).some((item) => !item.store || item.store === store);

  async function resolveLeadAgent(passedLead, store) {
    if (passedLead) return passedLead;
    const sid = store?.state?.sessionId;
    if (sid && runtime.leadBySession?.has(sid)) return runtime.leadBySession.get(sid);
    if (runtime.leadAgent) return runtime.leadAgent;
    if (!ctx.agents?.schemas) {
      return ctx.agents?.get?.('lead') || (await ctx.agents?.create?.({ sessionId: 'mock-lead' }))?.agent || null;
    }
    return null;
  }

  /** 阶段一：同步建员并校验（毫秒级），失败即退回 READY 并向调用方显式抛错，绝不静默假发车 */
  async function spawnTaskWorker(taskId, { signal, store: passedStore = null, lead: passedLead = null } = {}) {
    if (signal?.aborted) {
      throw new Error(`AEGIS_TASK_ABORTED: 任务 ${taskId} 在启动前已中止`);
    }
    const store = passedStore || runtime.store;
    if (!store) throw new Error(`AEGIS_RUN_NOT_INITIALIZED: 活跃运行实例不存在`);
    const taskDef = store.getTask(taskId);
    if (!taskDef) throw new Error(`任务 ${taskId} 不存在于双图中`);
    if (SEALED_TASK_STATUS.includes(taskDef.status)) {
      throw new Error(`AEGIS_TASK_SEALED: 任务 ${taskId} 已进入不可变终态 (${taskDef.status})，禁止原地重派，请用 aegis_update_plan 新建分支`);
    }

    const driver = ctx.agentTeams;
    if (!driver) throw new Error('AEGIS_TEAM_UNAVAILABLE: Agent Teams 未挂载');
    // 严格按当前会话/调用方解析所属 Lead，禁止全局缓存跨会话复用旧 Team
    const lead = await resolveLeadAgent(passedLead, store);
    if (!lead) throw new Error('AEGIS_LEAD_REQUIRED: 未找到主控智能体会话 (Lead Agent)，无法挂载团队任务板');

    const promptSections = [
      `# 任务专属战术意图 (Target Intent): [${taskId}] ${taskDef.title}`,
      `执行角色: ${taskDef.role}`,
      `运行产物目录 (下载样本/脚本/私钥/编译产物): runs/${store.runId}/work`,
      '',
    ];

    if (taskDef.guidance) {
      promptSections.push(
        '## 主控特别战术指引 (Lead Tactical Guidance):',
        `> 主控战术指引: ${taskDef.guidance}`,
        ''
      );
    }

    const upstreamContext = store.graphDB?.getUpstreamContext?.(taskId, taskDef.guidance || '') || '';
    if (upstreamContext) {
      promptSections.push(
        '## 上游任务状态切片与前置已核验实证 (Upstream Context & Referenced Evidence):',
        upstreamContext
      );
    }

    const workerPromptText = promptSections.join('\n');

    // 同一个 Team 内成员名必须唯一（spawnAdmitted 会抛 TEAM_MEMBER_NAME_TAKEN），
    // 名字必须满足 /^[a-z0-9]+(?:-[a-z0-9]+)*$/（大写 T 会被判 TEAM_INVALID_MEMBER_NAME）。
    const teammateName = `${normalizeRole(taskDef.role)}-${String(taskId).toLowerCase()}`;
    let spawn;
    try {
      const spawnSignal = signal
        ? AbortSignal.any([signal, AbortSignal.timeout(120000)])
        : AbortSignal.timeout(120000);
      spawn = await driver.spawnTeammate(lead, {
        name: teammateName,
        description: taskDef.title,
        prompt: [{ type: 'text', text: workerPromptText }],
        context: 'fresh',
        provider: 'spawn',
        signal: spawnSignal,
      });
      suppressSubagentSettlementNotice(ctx, spawn?.member?.id);
    } catch (err) {
      // 派发没成功就保持/退回 READY，避免停留在无人执行的状态
      store.updateTask(taskId, {
        status: 'READY',
        progress: `⚠ 派发失败，已退回就绪待重派: ${err?.message || err}`,
      });
      throw err;
    }

    if (store.getTask(taskId)?.status === 'READY') {
      store.updateTask(taskId, {
        status: 'RUNNING',
        progress: `▶ 正在攻坚: ${taskDef.title}`,
      });
    }

    const agent = ctx.agents.get(spawn.member.id);
    if (agent) {
      runtime.agentTasks ??= new Map();
      runtime.agentTasks.set(agent.id, taskId);
    }

    return { taskId, store, taskDef, driver, lead, spawn, teammateName, agent };
  }

  /** 阶段二：等待已建员的工兵执行完毕、执行超时收尾、过准出门禁并向所属 Lead 信箱汇报 */
  async function awaitSpawnedTask({ taskId, store, taskDef, driver, lead, spawn, teammateName, agent }, { signal } = {}) {
    const key = dispatchKey(store, taskId);
    const activeEntry = runtime.activeDispatches?.get(key);
    if (activeEntry) {
      activeEntry.memberId = spawn.member.id;
      activeEntry.teammateName = spawn.member.name;
      activeEntry.agent = agent;
      activeEntry.lead = lead;
      activeEntry.driver = driver;
    }

    // 合并正跑期与收尾期双监听：统一等待停机工具调用、空闲或超时，并透传外部中止信号
      const waitTurn = (ms) => new Promise((resolve, reject) => {
        const cleanup = () => {
          clearTimeout(timer);
          store.off('change', check);
          signal?.removeEventListener?.('abort', onAbort);
        };
        const onAbort = () => {
          cleanup();
          reject(new Error(`AEGIS_TASK_ABORTED: 任务 ${taskId} 在执行中被外部中断`));
        };
        if (signal?.aborted) return onAbort();
        const done = (tag) => { cleanup(); resolve(tag); };
        const check = () => { if (store.getTask(taskId)?.claimedEvidenceId) done('STOPPED'); };
        const timer = setTimeout(() => done('TIMEOUT'), ms);
        timer.unref?.();
        store.on('change', check);
        signal?.addEventListener?.('abort', onAbort, { once: true });
        agent.whenIdle().then(() => done('IDLE'), () => done('IDLE'));
        check();
      });

      let executionResult = 'IDLE';
      try {
        executionResult = await waitTurn(TASK_SOFT_TIMEOUT_MS);
      } catch (runErr) {
        const liveEntry = runtime.activeDispatches?.get(key) || activeEntry;
        if (driver?.interrupt && spawn?.member?.name && !liveEntry?.interrupted) {
          if (liveEntry) liveEntry.interrupted = true;
          try { await driver.interrupt(lead, spawn.member.name); } catch {}
        }
        throw runErr;
      }

      // 未调 aegis_stop_task 即退出或超时时，无条件注入一次收尾指令
      if (!store.getTask(taskId)?.claimedEvidenceId && typeof agent.followup === 'function') {
        try {
          if (executionResult === 'TIMEOUT' && driver?.interrupt) {
            try { await driver.interrupt(lead, teammateName); } catch {}
          }
          agent.followup(createUserMessage({ content: [{ type: 'text', text: getWorkerWrapupPrompt() }], source: { kind: 'user' } }));
          setTimeout(() => { try { if (agent.status === 'idle' && agent.inbox?.hasPending) agent.wakeDriver?.(); } catch {} }, 100)?.unref?.();
          if (await waitTurn(TASK_WRAPUP_GRACE_MS) === 'TIMEOUT' && driver?.interrupt) {
            try { await driver.interrupt(lead, teammateName); } catch {}
          }
        } catch (wrapErr) {
          if (String(wrapErr?.message || wrapErr).includes('ABORTED')) throw wrapErr;
        }
      }

      // 单一裁决闭环：调过 aegis_stop_task 则已裁决为 VERIFIED/UNVERIFIED；仅在未调停机工具时兜底裁决
      const taskClaim = store.getTask(taskId);
      const explicitClaimedId = taskClaim?.claimedEvidenceId || null;
      const evIds = taskClaim?.outputEvidenceIds || [];
      const agentReply = (agent.session?.id && runtime.assistantReplies?.get(agent.session.id)) || runtime.assistantReplies?.get(agent.id) || '';
      if (!explicitClaimedId || !SEALED_TASK_STATUS.includes(taskClaim?.status)) {
        verifyAcceptance(store, taskId, {
          workerText: agentReply,
          claimedEvidenceId: explicitClaimedId,
          claimExplanation: taskClaim?.claimExplanation || null,
          stopReason: explicitClaimedId ? 'COMPLETED' : 'INTERRUPTED',
        });
      }
      const finalTask = store.getTask(taskId);
      const outcome = finalTask?.status || 'UNVERIFIED';
      const isVerified = outcome === 'VERIFIED';
      const allEvIds = finalTask?.outputEvidenceIds || evIds;
      const hasEv = allEvIds.length > 0;
      const reply = (finalTask?.resultSummary || '').trim() || (finalTask?.claimExplanation || '').trim() || agentReply || `[${evIds.join(', ')}]`;
      const reasonText = !hasEv ? (finalTask?.resultSummary || finalTask?.progress || '') : (finalTask?.progress || '');

      // ==================== [原生 Mailbox 异步事件唤醒] ====================
      if (typeof ctx.agentTeams?.sendMessage === 'function') {
        try {
          const workerAgent = ctx.agents?.get?.(spawn.member.id) || agent;
          const statusIcon = isVerified
            ? '✅ 门禁通过 (VERIFIED)'
            : '⚠ 未核验封存 (UNVERIFIED — 不解锁下游，不可原地重跑，换路请用 aegis_update_plan 建分支)';
          const stopTag = isVerified
            ? '✅ COMPLETED（意图探透正常停机）'
            : (!explicitClaimedId
                ? (hasEv ? '⚠ UNSTOPPED（工兵未调停机工具即退出或截断——保留阶段实证但禁止当作完成）' : '❌ UNSTOPPED（0 实证空手退出）')
                : (hasEv ? '⏸ UNVERIFIED/INTERRUPTED（受阻封存，阶段实证可查）' : '❌ UNVERIFIED（无实证打回）'));
          const stepLines = allEvIds.map((eid) => {
            const ev = store.getEvidence(eid);
            const summaryHint = ev?.summary || ev?.tool || '';
            const sizeHint = ev?.bytes ? ` (${ev.bytes}B)` : '';
            return `  - [${eid}] ${summaryHint}${sizeHint}`;
          });
          const unlocked = store.state.tasks.filter((t) => t.status === 'READY' && t.id !== taskId).map((t) => t.id);
          const stillRunning = store.state.tasks.filter((t) => t.status === 'RUNNING' && t.id !== taskId).map((t) => t.id);

          const taskScripts = (store.graphDB?.getScripts?.() || []).filter((s) => s.task_id === taskId);
          const scriptLines = taskScripts.length > 0
            ? ['- 已登记可复用脚本 (已同步写入黑板):', ...taskScripts.map((s) => `  - \`${s.name}\` — ${s.purpose} | 用法: \`${s.usage}\``)]
            : [];

          const msgLines = [
            `【工兵战果汇报】${spawn.member.name} 已结束任务 [${taskId}]（${taskDef.title}）`,
            `- 停机形态: ${stopTag}`,
            `- 门禁裁决: ${statusIcon}`,
            `- 工兵总结: ${reply}`,
            `- 门禁说明: ${reasonText}`,
            ...scriptLines,
            ...(stepLines.length > 0 ? ['- 尝试步骤与实证编号 (可用 aegis_read_evidence 按编号读取):', ...stepLines] : []),
          ];

          if (unlocked.length > 0) {
            msgLines.push(`- 拓扑解锁: 下游就绪任务 [${unlocked.join(', ')}] 已解除依赖锁定（不会自动派发）；如需更新指引请调用 aegis_update_plan，随后调用 aegis_dispatch_plan 显式发车。`);
          }
          if (stillRunning.length > 0) {
            msgLines.push(`- 战场并行: 任务 [${stillRunning.join(', ')}] 仍在后台攻坚中。若下一步依赖它们，请遵守【0意图法则】等待其完成。`);
          }

          msgLines.push('', '请主控智能体（Lead）基于上述完整总结评估态势；如需核查任意 E# 原始输出或最新全局黑板，请直接调用 aegis_read_evidence({ id: "E#" | "BLACKBOARD" })。');

          await ctx.agentTeams.sendMessage(workerAgent, {
            target: 'lead',
            content: [{ type: 'text', text: msgLines.join('\n') }],
            signal: AbortSignal.timeout(15000),
          });
          suppressSubagentSettlementNotice(ctx, spawn?.member?.id);
        } catch (msgErr) {
          // 容错降级：单测环境或 mock 环境若无完整信箱服务，不阻断双图演进
        }
      }
      // ====================================================================

    // 当全图任务均进入终态，自动刷盘最新战报 (用于 headless 评测与本地终态感知)
    actions.settleRunIfComplete(store);

    return { taskId, accepted: isVerified, reason: reasonText, evidenceIds: allEvIds };
  }

  const actions = {
    /**
     * 双图调度心脏 (Single Scheduler):
     * 从 SQLite 图中取出一个 READY 任务，派发真实工兵，等待其落盘 E# 实证并过准出验收门禁。
     */
    async dispatchTaskWave(taskId, { signal, store: passedStore = null, lead: passedLead = null } = {}) {
      const spawnCtx = await spawnTaskWorker(taskId, { signal, store: passedStore, lead: passedLead });
      return await awaitSpawnedTask(spawnCtx, { signal });
    },

    /**
     * 显式点名批量派发（支持 Web 异步与 syncWait 同步单波模式，绝不跨波连跑）。
     * 异步模式下同步完成建员 (spawnTeammate)，建员报错直接写入 rejected 透传主控；只将等待/门禁放入后台。
     */
    async dispatchBatch(taskIds = [], { store: passedStore = null, lead: passedLead = null, syncWait = false, maxTasks = Infinity } = {}) {
      const store = passedStore || runtime.store;
      if (!store) throw new Error('AEGIS_RUN_NOT_INITIALIZED: 活跃运行实例不存在');

      const seen = new Set();
      const dispatchable = [];
      const rejected = [];
      for (const rawId of taskIds) {
        const id = String(rawId || '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const task = store.getTask(id);
        if (!task) {
          rejected.push({ id, status: 'NOT_FOUND', reason: '节点不存在，新建请用 aegis_update_plan 扩图' });
        } else if (task.status === 'WAITING_DEPS') {
          rejected.push({ id, status: task.status, reason: '前置依赖未满足，禁止抢跑' });
        } else if (task.status === 'RUNNING' || runtime.activeDispatches?.has(dispatchKey(store, id))) {
          rejected.push({ id, status: 'RUNNING', reason: '已在执行中，禁止重复派发' });
        } else if (SEALED_TASK_STATUS.includes(task.status)) {
          rejected.push({ id, status: task.status, reason: '已进入不可变终态，换路请用 aegis_update_plan 建分支' });
        } else if (dispatchable.length < maxTasks) {
          dispatchable.push(task);
        }
      }

      if (dispatchable.length === 0) {
        return { dispatched: [], rejected };
      }

      if (syncWait) {
        // 无头同步模式：只并发等待本波明确点名的 taskIds 跑完，不跨波自动连跑下游
        const settled = await Promise.allSettled(dispatchable.map((task) => actions.dispatchTaskWave(task.id, { store, lead: passedLead })));
        const dispatched = dispatchable.map((task, i) => {
          const r = settled[i];
          const current = store.getTask(task.id);
          return {
            id: task.id,
            role: task.role,
            status: current?.status,
            evidenceIds: current?.outputEvidenceIds || [],
            error: r.status === 'rejected' ? String(r.reason?.message || r.reason) : null,
          };
        });
        store.graphDB?.compileBlackboardMarkdown?.();
        actions.settleRunIfComplete(store);
        return { dispatched, rejected };
      }

      runtime.activeDispatches ??= new Map();
      const aborts = dispatchable.map(() => new AbortController());
      const spawnSettled = await Promise.allSettled(
        dispatchable.map((task, i) => spawnTaskWorker(task.id, { signal: aborts[i].signal, store, lead: passedLead }))
      );

      const dispatched = [];
      for (let i = 0; i < dispatchable.length; i++) {
        const task = dispatchable[i];
        const taskAbort = aborts[i];
        const r = spawnSettled[i];
        if (r.status === 'rejected') {
          const errMsg = String(r.reason?.message || r.reason);
          console.error(`[aegis-orchestrator] 派发 ${task.id} 建员失败: ${errMsg}`);
          rejected.push({ id: task.id, status: 'SPAWN_FAILED', reason: errMsg });
          continue;
        }
        const spawnCtx = r.value;
        const key = dispatchKey(store, task.id);
        const entry = {
          promise: null,
          abortController: taskAbort,
          store,
          lead: spawnCtx.lead,
          driver: spawnCtx.driver,
          teammateName: spawnCtx.teammateName,
          memberId: spawnCtx.spawn?.member?.id,
          agent: spawnCtx.agent,
        };
        runtime.activeDispatches.set(key, entry);
        entry.promise = awaitSpawnedTask(spawnCtx, { signal: taskAbort.signal })
          .catch((err) => {
            const isAborted = String(err?.message || err).includes('ABORTED');
            store.updateTask(task.id, {
              status: 'UNVERIFIED',
              progress: isAborted ? '✗ 任务已被中止' : `✗ 派发执行异常: ${err?.message || err}`,
              resultSummary: isAborted ? '任务已被外部中止' : `派发执行异常: ${err?.message || err}`,
            });
          })
          .finally(() => {
            runtime.activeDispatches.delete(key);
          });
        dispatched.push({
          id: task.id,
          role: task.role,
          status: 'DISPATCHED_ASYNC',
          message: '工兵已在后台并发启动攻坚，完成后通过信箱汇报',
        });
      }
      return { dispatched, rejected };
    },

    /** 当全图任务已闭环时重绘 report.md，并在 finalize=true 且该 Run 无在跑工兵时把 Run 状态置为 COMPLETED */
    settleRunIfComplete(storeArg = runtime.store, { finalize = false, leadSummary = '' } = {}) {
      const store = storeArg;
      const tasks = store?.state?.tasks || [];
      if (!store || tasks.length === 0) return false;
      if (!tasks.every((t) => SEALED_TASK_STATUS.includes(t.status))) return false;
      if (finalize && !hasActiveForStore(store)) {
        if (store.state.status !== 'COMPLETED') store.setStatus('COMPLETED');
      }
      try { generateRunReport(store, leadSummary ? { leadSummary } : undefined); } catch {}
      return true;
    },

    /**
     * 等待所有后台正在执行的工兵任务完成并排空队列 (供需要端到端完整状态的外部调用者或测试套件使用)
     */
    async drainActiveDispatches() {
      if (!runtime.activeDispatches || runtime.activeDispatches.size === 0) return [];
      const promises = Array.from(runtime.activeDispatches.values()).map((item) => item.promise);
      return await Promise.allSettled(promises);
    },

    /**
     * 级联中断当前所有在跑的工兵（用于用户点击停止、超时或会话销毁）
     */
    async abortAllDispatches(reason = 'USER_ABORTED') {
      if (!runtime.activeDispatches || runtime.activeDispatches.size === 0) return 0;
      let count = 0;
      for (const [, item] of runtime.activeDispatches.entries()) {
        try {
          item.abortController?.abort(reason);
          count++;
          const targetName = item.teammateName || item.memberId;
          const driver = item.driver || ctx.agentTeams;
          const lead = item.lead || runtime.leadAgent;
          if (targetName && driver?.interrupt && lead && !item.interrupted) {
            item.interrupted = true;
            driver.interrupt(lead, targetName).catch(() => {});
          }
        } catch {}
      }
      return count;
    },

    async distillKnowledge(options = {}) {
      const store = options.store || runtime.resolveStore?.(options) || runtime.store;
      if (!store) return { ok: false, message: 'AegisStateStore 未初始化' };
      if (runtime.autoDistill) {
        return runtime.autoDistill(store, 'manual-action');
      }
      const { distillRunKnowledge } = await import('../../src/core/distill.mjs');
      return distillRunKnowledge(store, options);
    },

    async promoteKnowledge(options = {}) {
      const store = options.store || runtime.resolveStore?.(options) || runtime.store;
      const { promotePlaybook } = await import('../../src/core/distill.mjs');
      return promotePlaybook({
        rootDir: store?.rootDir || AEGIS_ROOT,
        runId: options.runId || store?.runId,
        targetSkill: options.targetSkill || 'web-inspect',
      });
    },
  };

  return actions;
}


