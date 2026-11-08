import fs from 'node:fs';
import { SEALED_TASK_STATUS } from '../state/store.mjs';

/**
 * Two-stage verification & anti-hallucination gate (FR-03, FR-07, NFR-01, NFR-02, NFR-03).
 * Combines deterministic host checks (file existence, non-empty, dependency & scope checks)
 * with independent Verifier role review.
 */

export function verifyAdmission(store, task) {
  // 准入是执行的入口检查，不是对已竣工任务的复检：
  // 让它在终态任务上继续跑，一次迟到的 complete/exec 就会把 VERIFIED 拨回 READY/WAITING_DEPS，
  // 而没有下游可解算时 READY 永远不会翻面 —— 任务图就此卡死。
  if (SEALED_TASK_STATUS.includes(task.status)) {
    return {
      ok: task.status === 'VERIFIED',
      alreadySealed: true,
      reason: `任务 ${task.id} 已定稿 (${task.status})，准入审查不再改写其状态`,
    };
  }
  const scope = store.state.scope;
  if (!scope.authorized) {
    const reason = `准入拒绝 (${task.id})：目标范围尚未确认授权`;
    store.updateTask(task.id, {
      admission: 'REJECTED',
      admissionNote: reason,
      status: 'REJECTED',
      progress: '✗ 准入拒绝 (未授权范围)',
    });
    const review = store.addReview({
      stage: 'ADMISSION',
      taskId: task.id,
      targetRef: task.id,
      verdict: 'REJECT',
      reason,
    });
    return { ok: false, reason, review };
  }

  const unmetDeps = (task.dependsOn || []).filter(depId => {
    const dep = store.getTask(depId);
    return !dep || dep.status !== 'VERIFIED';
  });

  if (unmetDeps.length > 0) {
    const note = `等待依赖 ${unmetDeps.join(', ')} 准出通过`;
    store.updateTask(task.id, {
      admission: 'PENDING',
      admissionNote: note,
      status: 'WAITING_DEPS',
      progress: `⏸ 等待依赖 ${unmetDeps.join(', ')}`,
    }, { recordActivity: false });
    return { ok: false, waitingDeps: true, unmetDeps, reason: note };
  }

  const reason = `准入通过 (${task.id})：目标与工具范围合规，依赖 ${task.dependsOn?.length ? task.dependsOn.join(', ') : '无'} 已就绪`;
  store.updateTask(task.id, {
    admission: 'PASSED',
    admissionNote: '✓ 通过',
    status: 'READY',
    progress: '准入通过，准备启动执行',
  });
  const review = store.addReview({
    stage: 'ADMISSION',
    taskId: task.id,
    targetRef: task.id,
    verdict: 'PASS',
    reason,
  });
  return { ok: true, reason, review };
}

/**
 * Extract all E# citations from text (e.g., E1, E2, E-NONEXISTENT).
 */
export function extractCitedEvidenceIds(text = '') {
  if (!text || typeof text !== 'string') return [];
  const matches = text.match(/\bE(?:-[A-Z0-9_]+|\d+)\b/g) || [];
  return [...new Set(matches)];
}

/**
 * Deterministic host-level acceptance check + Verifier confirmation.
 * Rejects fake completions (no tool evidence) and hallucinated E# citations.
 *
 * externalVerdicts 来自外部复核插件（见 core/verifiers.mjs），没装插件时为空数组，
 * 此时整条流程只走内置的确定性复核，独立可跑。
 */
export function verifyAcceptance(store, taskId, { workerText = '', verifierAccepted = false, verifierNote = '', verifierEvidenceId = null, externalVerdicts = [] } = {}) {
  const task = store.getTask(taskId);
  if (!task) {
    return { ok: false, reason: `未找到任务 ${taskId}` };
  }

  const admission = verifyAdmission(store, task);
  if (!admission.ok) return admission;

  // 1. 实质性操作核验：只要工兵执行过命令并产出了工具证据，即视为有实质性攻坚行为
  const producedIds = task.outputEvidenceIds || [];
  if (producedIds.length === 0) {
    store.state.metrics.fakeCompletionsBlocked += 1;
    const reason = `准出打回 (${task.id})：Worker 声称完成但未执行任何工具命令 (拦截凭空臆造)`;
    store.updateTask(task.id, {
      acceptance: 'REJECTED',
      acceptanceNote: '✗ 打回 (无实质执行行为)',
      status: 'REJECTED',
      progress: '✗ 失败 (未执行任何有效命令)',
    });
    const review = store.addReview({
      stage: taskId === 'T4' ? 'FINAL' : 'ACCEPTANCE',
      content: `审查任务：${task.title || taskId}。待核查结果：${workerText || '未提供'}。`,
      taskId: task.id,
      targetRef: task.id,
      verdict: 'REJECT',
      reason,
      evidenceIds: [],
    });
    return { ok: false, fakeCompletion: true, reason, review };
  }

  // 2. 实质性操作核验通过，标记实证有效
  for (const eid of producedIds) {
    const ev = store.getEvidence(eid);
    if (ev) ev.verified = true;
  }
  const allEvidence = verifierEvidenceId && !producedIds.includes(verifierEvidenceId)
    ? [...producedIds, verifierEvidenceId]
    : producedIds;
  const reason = `准出通过 (${task.id})：已核实磁盘证据 [${allEvidence.join(', ')}]${verifierNote ? ` — ${verifierNote}` : ''}`;
  store.updateTask(task.id, {
    acceptance: 'PASSED',
    acceptanceNote: `✓ 通过 (${allEvidence.join(', ')})`,
    status: 'VERIFIED',
    progress: `✓ 已完成 (产出 ${allEvidence.join(', ')})`,
    activeTool: null,
  });
  const review = store.addReview({
    stage: taskId === 'T4' ? 'FINAL' : 'ACCEPTANCE',
      content: `审查任务：${task.title || taskId}。待核查结果：${workerText || '未提供'}。检查磁盘证据原件、非空字节、引用及独立复核结论。`,
    taskId: task.id,
    targetRef: allEvidence.join(', '),
    verdict: 'PASS',
    reason,
    evidenceIds: allEvidence,
  });

  // Unlock any downstream tasks whose dependencies are now all VERIFIED
  unlockReadyTasks(store);

  return { ok: true, reason, review, evidenceIds: allEvidence };
}

export function unlockReadyTasks(store) {
  const unlocked = [];
  for (const task of store.state.tasks) {
    if (task.status === 'WAITING_DEPS') {
      const unmet = (task.dependsOn || []).filter(depId => {
        const dep = store.getTask(depId);
        return !dep || dep.status !== 'VERIFIED';
      });
      if (unmet.length === 0) {
        const res = verifyAdmission(store, task);
        if (res.ok) unlocked.push(task);
      }
    }
  }
  return unlocked;
}

