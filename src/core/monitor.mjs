import fs from 'node:fs';
import {createHash} from 'node:crypto';

/**
 * Three-State Progress & Stall Monitor (FR-06, M-05):
 * Explicitly distinguishes:
 *  1. WAITING_DEPS   — Waiting on upstream task Acceptance (normal)
 *  2. TOOL_RUNNING   — Actively executing tool with recent output (normal)
 *  3. POSSIBLE_STALL — Exceeded no-progress threshold without new output (warning)
 */
export class TaskMonitor {
  constructor(store, { stallThresholdMs = 8000, pollIntervalMs = 1000, onStallDetected = null } = {}) {
    this.store = store;
    this.stallThresholdMs = stallThresholdMs;
    this.pollIntervalMs = pollIntervalMs;
    this.onStallDetected = onStallDetected;
    this._timer = null;
    this._notifiedTaskIds = new Set();
  }

  start() {
    if (this._timer) return;
    this._timer = setInterval(() => this.tick(), this.pollIntervalMs);
    if (this._timer.unref) this._timer.unref();
  }

  stop() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  tick() {
    if (this.store.state.status !== 'RUNNING') return;
    const now = Date.now();
    for (const task of this.store.state.tasks) {
      if (task.status === 'WAITING_DEPS') {
        continue;
      }
      if (task.status === 'TOOL_RUNNING') {
        const idleMs = now - (task.lastActivityAt || now);
        const secs = Math.floor(idleMs / 1000);
        if (idleMs >= this.stallThresholdMs) {
          this.store.updateTask(task.id, {
            status: 'POSSIBLE_STALL',
            progress: `⚠ 疑似停滞 (${secs}s 无新输出)`,
          }, { recordActivity: false });

          const alertMsg = `检测到 ${task.id} (${task.role}) 超过 ${secs}s 无新输出，疑似停滞。可用 /steer ${task.id} <指令> 引导或 /pause 暂停。`;
          this.store.setBannerAlert({
            level: 'WARN',
            taskId: task.id,
            message: alertMsg,
            detectedAt: new Date().toISOString(),
          });

          if (!this._notifiedTaskIds.has(task.id)) {
            this._notifiedTaskIds.add(task.id);
            this.store.addStepItem('S4', {
              text: `[!] 异常预警：${task.id} (${task.role}) 连续 ${secs}s 无新输出，标记为 [⚠ 疑似停滞]`,
              status: 'WARN',
            });
            if (this.onStallDetected) {
              this.onStallDetected(task, secs);
            }
          }
        }
      } else if (task.status === 'POSSIBLE_STALL') {
        const idleMs = now - (task.lastActivityAt || now);
        const secs = Math.floor(idleMs / 1000);
        task.progress = `⚠ 疑似停滞 (${secs}s 无新输出)`;
        this.store.emit('change', this.store.state);
      }
    }
  }

  clearStall(taskId) {
    this._notifiedTaskIds.delete(taskId);
    if (this.store.state.bannerAlert?.taskId === taskId) {
      this.store.setBannerAlert(null);
    }
  }
}

/**
 * Resume Reconciliation Check (FR-06):
 * Verifies existing E# files on disk and prevents re-running already verified tasks.
 */
export function reconcileBeforeResume(store) {
  const verifiedEvidence = [];
  const missingEvidence = [];

  for (const ev of store.state.blackboard.evidence) {
    if (ev.filePath && fs.existsSync(ev.filePath) && createHash('sha256').update(fs.readFileSync(ev.filePath)).digest('hex') === ev.sha256) {
      verifiedEvidence.push(ev.id);
    } else {
      missingEvidence.push(ev.id);
    }
  }

  const completedTasks = store.state.tasks
    .filter(t => t.status === 'VERIFIED')
    .map(t => t.id);

  const resumableTasks = store.state.tasks
    .filter(t => ['PAUSED', 'POSSIBLE_STALL', 'TOOL_RUNNING', 'READY', 'WAITING_DEPS'].includes(t.status))
    .map(t => t.id);

  return {
    verifiedEvidence,
    missingEvidence,
    completedTasks,
    resumableTasks,
    summary: `已核对磁盘证据 [${verifiedEvidence.join(', ') || '无'}]，已完成任务 [${completedTasks.join(', ') || '无'}] 无需重跑；待续接任务 [${resumableTasks.join(', ') || '无'}]`,
  };
}

