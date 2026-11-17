import { SEALED_TASK_STATUS } from '../state/store.mjs';

/**
 * 单一准出验收裁决：5 状态机终态收口为 VERIFIED / UNVERIFIED
 * 依赖检测与级联解锁统一委托 SQLite (upsertTask + _resolveDependencies)。
 */
export function verifyAcceptance(store, taskId, { workerText = '', claimedEvidenceId = null, claimExplanation = null, stopReason = 'COMPLETED' } = {}) {
  const task = store.getTask(taskId);
  if (!task) return { ok: false, reason: `未找到任务 ${taskId}` };
  if (SEALED_TASK_STATUS.includes(task.status)) {
    return { ok: task.status === 'VERIFIED', alreadySealed: true, reason: `任务 ${task.id} 已定稿 (${task.status})` };
  }
  const unmet = (task.dependsOn || []).filter((id) => store.getTask(id)?.status !== 'VERIFIED');
  if (unmet.length > 0) {
    return { ok: false, waitingDeps: true, reason: `前置依赖 [${unmet.join(', ')}] 尚未闭环` };
  }

  const producedIds = task.outputEvidenceIds || [];
  if (producedIds.length === 0) {
    store.incrementMetric?.('fakeCompletionsBlocked');
    const reason = `准出打回 (${task.id})：未产出任何实证 E# (拦截空头完成)`;
    store.updateTask(task.id, {
      status: 'UNVERIFIED',
      stopReason,
      claimExplanation: claimExplanation || null,
      progress: '✗ 失败 (未产出有效实证)',
      resultSummary: reason,
    });
    const review = store.addReview({
      stage: 'ACCEPTANCE',
      content: `审查任务：${task.title || taskId}。待核查结果：${workerText || '未提供'}。`,
      taskId: task.id,
      targetRef: task.id,
      verdict: 'REJECT',
      reason,
      evidenceIds: [],
    });
    return { ok: false, fakeCompletion: true, reason, review };
  }

  for (const eid of producedIds) store.markEvidenceVerified?.(eid);
  const allEvidence = claimedEvidenceId && !producedIds.includes(claimedEvidenceId)
    ? [...producedIds, claimedEvidenceId]
    : producedIds;
  const unverified = stopReason === 'INTERRUPTED' || stopReason === 'UNVERIFIED' || !claimedEvidenceId;
  const reason = unverified
    ? `现场已封存 (${task.id})：${!claimedEvidenceId ? '未调用停机工具即退出' : '未完成即中断'}，保留阶段实证 [${allEvidence.join(', ')}]`
    : `准出通过 (${task.id})：已核实磁盘证据 [${allEvidence.join(', ')}]`;

  store.updateTask(task.id, {
    status: unverified ? 'UNVERIFIED' : 'VERIFIED',
    stopReason,
    claimedEvidenceId: claimedEvidenceId || null,
    claimExplanation: claimExplanation || null,
    progress: unverified ? `⚠ 未核验封存 (${allEvidence.join(', ')})` : `✓ 已完成 (${allEvidence.join(', ')})`,
    resultSummary: (workerText || '').trim() || reason,
  });
  const review = store.addReview({
    stage: 'ACCEPTANCE',
    content: `审查任务：${task.title || taskId}。摘要：${workerText || '未提供'}`,
    taskId: task.id,
    targetRef: allEvidence.join(', '),
    verdict: unverified ? 'HOLD' : 'PASS',
    reason,
    evidenceIds: allEvidence,
  });
  return { ok: !unverified, interrupted: unverified, reason, review, evidenceIds: allEvidence };
}
