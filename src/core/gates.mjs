import fs from 'node:fs';
import {createHash} from 'node:crypto';

/**
 * Two-stage verification & anti-hallucination gate (FR-03, FR-07, NFR-01, NFR-02, NFR-03).
 * Combines deterministic host checks (file existence, SHA-256, dependency & scope checks)
 * with independent Verifier role review.
 */

export function verifyAdmission(store, task) {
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
 */
export function verifyAcceptance(store, taskId, { workerText = '', verifierAccepted = false, verifierNote = '', verifierEvidenceId = null } = {}) {
  const task = store.getTask(taskId);
  if (!task) {
    return { ok: false, reason: `未找到任务 ${taskId}` };
  }

  const admission = verifyAdmission(store, task);
  if (!admission.ok) return admission;
  const required = [...new Set([...(task.outputEvidenceIds || []), ...extractCitedEvidenceIds(workerText), ...(verifierEvidenceId ? [verifierEvidenceId] : [])])];
  for (const id of required) {
    const ev = store.getEvidence(id);
    if (!ev || !ev.filePath || !fs.existsSync(ev.filePath) || createHash('sha256').update(fs.readFileSync(ev.filePath)).digest('hex') !== ev.sha256) {
      store.updateTask(taskId,{status:'REJECTED',acceptance:'REJECTED',progress:`证据缺失或已篡改: ${id}`});
      return {ok:false,reason:`证据缺失或已篡改: ${id}`};
    }
  }
  // 1. NFR-03: Check that the task produced at least one non-empty evidence file on disk
  const producedIds = task.outputEvidenceIds || [];
  const validFiles = producedIds.filter(eid => {
    const ev = store.getEvidence(eid);
    return ev && ev.filePath && fs.existsSync(ev.filePath) && ev.bytes > 0;
  });

  if (validFiles.length === 0) {
    store.state.metrics.fakeCompletionsBlocked += 1;
    const reason = `准出打回 (${task.id})：Worker 声称完成但未产生任何真实工具证据文件 (拦截虚假完成)`;
    store.updateTask(task.id, {
      acceptance: 'REJECTED',
      acceptanceNote: '✗ 打回 (无工具证据)',
      status: 'REJECTED',
      progress: '✗ 失败 (声称完成但无 E# 证据)',
    });
    const review = store.addReview({
      stage: taskId === 'T4' ? 'FINAL' : 'ACCEPTANCE',
      content: `审查任务：${task.title || taskId}。待核查结果：${workerText || '未提供'}。检查证据文件与哈希、引用及独立复核结论。`,
      taskId: task.id,
      targetRef: task.id,
      verdict: 'REJECT',
      reason,
      evidenceIds: [],
    });
    return { ok: false, fakeCompletion: true, reason, review };
  }

  // 2. NFR-01 / NFR-02: Verify all cited E# references in workerText actually exist in Blackboard
  const citedIds = extractCitedEvidenceIds(workerText);
  const missingCitations = citedIds.filter(eid => !store.getEvidence(eid));
  if (missingCitations.length > 0) {
    store.state.metrics.unsupportedRefsBlocked += 1;
    const reason = `准出打回 (${task.id})：引用的证据编号 [${missingCitations.join(', ')}] 在黑板与磁盘上不存在`;
    store.updateTask(task.id, {
      acceptance: 'REJECTED',
      acceptanceNote: `✗ 拦截伪造引用 ${missingCitations.join(',')}`,
      status: 'REJECTED',
      progress: `✗ 拦截不存在的证据引用 ${missingCitations.join(',')}`,
    });
    const review = store.addReview({
      stage: taskId === 'T4' ? 'FINAL' : 'ACCEPTANCE',
      content: `审查任务：${task.title || taskId}。待核查结果：${workerText || '未提供'}。检查证据文件与哈希、引用及独立复核结论。`,
      taskId: task.id,
      targetRef: missingCitations.join(', '),
      verdict: 'REJECT',
      reason,
      evidenceIds: validFiles,
    });
    return { ok: false, unsupportedReference: true, missingCitations, reason, review };
  }

  // 3. Independent Verifier verdict check
  if (!verifierAccepted) {
    const reason = `准出打回 (${task.id})：Verifier 独立复核未通过 — ${verifierNote || '证据不足以支持主张'}`;
    store.updateTask(task.id, {
      acceptance: 'REJECTED',
      acceptanceNote: '✗ Verifier 复核打回',
      status: 'REJECTED',
      progress: `✗ 复核未通过 (${verifierNote || '证据不足'})`,
    });
    const review = store.addReview({
      stage: taskId === 'T4' ? 'FINAL' : 'ACCEPTANCE',
      content: `审查任务：${task.title || taskId}。待核查结果：${workerText || '未提供'}。检查证据文件与哈希、引用及独立复核结论。`,
      taskId: task.id,
      targetRef: validFiles.join(', '),
      verdict: 'REJECT',
      reason,
      evidenceIds: verifierEvidenceId ? [...validFiles, verifierEvidenceId] : validFiles,
    });
    return { ok: false, verifierRejected: true, reason, review };
  }

  // 4. Passed both host file check and Verifier review!
  for (const eid of validFiles) {
    const ev = store.getEvidence(eid);
    if (ev) ev.verified = true;
  }
  const allEvidence = verifierEvidenceId && !validFiles.includes(verifierEvidenceId)
    ? [...validFiles, verifierEvidenceId]
    : validFiles;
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
      content: `审查任务：${task.title || taskId}。待核查结果：${workerText || '未提供'}。检查证据文件与哈希、引用及独立复核结论。`,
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

