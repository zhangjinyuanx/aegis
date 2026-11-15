import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { AegisGraphDB } from './db.mjs';

/**
 * 已定稿：准出已核验通过并被图引擎记为 DONE，工兵迟到的工具调用不许把它拨回运行态。
 * 注意 REJECTED 不在此列 —— 打回表示"这次尝试失败"，重试是正常路径，锁死它只会让下游永远等不到闭环。
 */
export const SEALED_TASK_STATUS = ['VERIFIED', 'DONE', 'COMPLETED'];

export const STEP_PHASES = [
  { id: 'S1', index: 1, title: '1. 任务理解与范围检查' },
  { id: 'S2', index: 2, title: '2. 任务拆解 (Lead)' },
  { id: 'S3', index: 3, title: '3. 准入审查 (Admission)' },
  { id: 'S4', index: 4, title: '4. Worker 异步执行' },
  { id: 'S5', index: 5, title: '5. 准出验收 (Acceptance)' },
  { id: 'S6', index: 6, title: '6. 最终报告终审' },
];

export class AegisStateStore extends EventEmitter {
  constructor({ rootDir, runId, skipInitialSave = false } = {}) {
    super();
    this.rootDir = rootDir || process.cwd();
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const randomSuffix = Math.random().toString(36).slice(2, 6);
    const defaultId = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-${randomSuffix}-aegis`;
    this.runId = runId || defaultId;
    this.runDir = path.join(this.rootDir, 'runs', this.runId);
    this.evidenceDir = path.join(this.runDir, 'evidence');
    fs.mkdirSync(this.evidenceDir, { recursive: true });

    this.dbPath = path.join(this.runDir, 'graph.db');
    this.graphDB = new AegisGraphDB(this.dbPath, { runDir: this.runDir });

    this.state = {
      runId: this.runId,
      sessionId: null,
      runDir: this.runDir,
      startedAt: now.toISOString(),
      updatedAt: now.toISOString(),
      status: 'IDLE', // IDLE | RUNNING | PAUSED | COMPLETED | CANCELLED | FAILED
      modelLabel: 'deepseek/deepseek-flash (thinking: off)',
      scope: {
        rawInput: '',
        targetUrl: '',
        logsPath: '',
        authorized: false,
        checkedAt: null,
      },
      metrics: {
        modelCalls: 0,
        tokensIn: 0,
        tokensOut: 0,
        cacheReadTokens: 0,
        costUsd: 0,
        toolCalls: 0,
        humanInterventions: 0,
        fakeCompletionsBlocked: 0,
        unsupportedRefsBlocked: 0,
        unclaimedFindings: 0,
      },
      steps: STEP_PHASES.map(p => ({
        ...p,
        status: 'PENDING', // PENDING | RUNNING | DONE | WARN | FAILED
        items: [],
      })),
      tasks: [],
      blackboard: {
        evidence: [],      // E1..En (trusted tool output files only)
        observations: [],  // O1..On (must cite valid E#)
        hypotheses: [],    // H1..Hn (unverified hypotheses, isolated from findings)
        findings: [],      // F1..Fn (verified findings, require Worker E# + Verifier check)
        reviews: [],       // R1..Rn (admission, acceptance, and final review records)
        interventions: [], // User /steer, /pause, /resume, /cancel actions
      },
      bannerAlert: null,   // Active warning/stall alert displayed in UI
      reportMarkdown: '',
    };

    this._itemSeq = 0;
    if (!skipInitialSave) {
      this._saveState();
    }
  }

  static loadFromRunDir(runDir) {
    const resolved = path.resolve(runDir);
    const stateFile = path.join(resolved, 'state.json');
    if (!fs.existsSync(stateFile)) {
      throw new Error(`未找到运行状态文件: ${stateFile}`);
    }
    const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    const rootDir = path.resolve(resolved, '..', '..');
    const store = new AegisStateStore({ rootDir, runId: saved.runId, skipInitialSave: true });
    store.state = saved;
    store.runDir = resolved;
    store.evidenceDir = path.join(resolved, 'evidence');
    fs.mkdirSync(store.evidenceDir, { recursive: true });
    return store;
  }

  getElapsedSeconds() {
    const start = new Date(this.state.startedAt).getTime();
    return Math.max(0, Math.floor((Date.now() - start) / 1000));
  }

  formatElapsed() {
    const total = this.getElapsedSeconds();
    const mins = String(Math.floor(total / 60)).padStart(2, '0');
    const secs = String(total % 60).padStart(2, '0');
    return `${mins}:${secs}`;
  }

  setStatus(status, bannerAlert = undefined) {
    this.state.status = status;
    if (bannerAlert !== undefined) {
      this.state.bannerAlert = bannerAlert;
    }
    this._appendBlackboardRow({ type: 'run-status', status, bannerAlert: this.state.bannerAlert });
    this._touch();
    if (status === 'COMPLETED') {
      this.emit('completed', this.state);
    }
  }

  setSessionId(sessionId) {
    if (!sessionId) return;
    this.state.sessionId = sessionId;
    const sessionLinkPath = path.join(this.runDir, 'session.link');
    try {
      const linkInfo = [
        `sessionId: ${sessionId}`,
        `runId: ${this.runId}`,
        `createdAt: ${new Date().toISOString()}`,
        `dshSessionPattern: .dsh/sessions/*/${sessionId}/session.*`,
      ].join('\n') + '\n';
      fs.writeFileSync(sessionLinkPath, linkInfo, 'utf8');
    } catch {}
    this._touch();
  }

  appendTranscript(entry) {
    if (!entry) return;
    const transcriptPath = path.join(this.runDir, 'transcript.jsonl');
    try {
      const payload = {
        time: new Date().toISOString(),
        runId: this.runId,
        sessionId: this.state.sessionId || null,
        ...entry,
      };
      fs.appendFileSync(transcriptPath, JSON.stringify(payload) + '\n', 'utf8');
    } catch {}
  }

  setBannerAlert(alert) {
    this.state.bannerAlert = alert;
    this._touch();
  }

  setScope(scope) {
    this.state.scope = {
      ...this.state.scope,
      ...scope,
      checkedAt: new Date().toISOString(),
    };
    this._appendBlackboardRow({ type: 'scope-updated', scope: this.state.scope });
    this._touch();
  }

  recordModelUsage({ tokensIn = 0, tokensOut = 0, cacheReadTokens = 0 } = {}) {
    const m = this.state.metrics;
    m.modelCalls += 1;
    m.tokensIn += tokensIn;
    m.tokensOut += tokensOut;
    m.cacheReadTokens += cacheReadTokens;
    const uncachedIn = Math.max(0, tokensIn - cacheReadTokens);
    // DeepSeek pricing: $0.30/1M input miss, $0.006/1M cache hit, $1.20/1M output
    const deltaCost = (uncachedIn * 0.3 + cacheReadTokens * 0.006 + tokensOut * 1.2) / 1_000_000;
    m.costUsd = Number((m.costUsd + deltaCost).toFixed(6));
    this._touch();
  }

  setStepStatus(stepId, status) {
    const step = this.state.steps.find(s => s.id === stepId);
    if (!step) return;
    step.status = status;
    this._touch();
  }

  addStepItem(stepId, { text, status = 'DONE', evidenceId = null, detail = null, collapsible = false, expanded = false } = {}) {
    const step = this.state.steps.find(s => s.id === stepId);
    if (!step) return null;
    if (step.status === 'PENDING') {
      step.status = 'RUNNING';
    }
    const item = {
      id: `ITEM-${++this._itemSeq}`,
      stepId,
      text,
      status, // RUNNING | DONE | WARN | FAILED | INFO
      evidenceId,
      detail,
      collapsible: Boolean(collapsible || detail || evidenceId),
      expanded: Boolean(expanded),
      timestamp: new Date().toISOString(),
    };
    step.items.push(item);
    this._touch();
    return item;
  }

  updateStepItem(itemId, patch) {
    for (const step of this.state.steps) {
      const item = step.items.find(i => i.id === itemId);
      if (item) {
        Object.assign(item, patch);
        this._touch();
        return item;
      }
    }
    return null;
  }

  upsertTask(taskDef) {
    const existing = this.state.tasks.find(t => t.id === taskDef.id);
    const now = new Date().toISOString();
    if (existing) {
      Object.assign(existing, taskDef, { updatedAt: now });
      this._touch();
      return existing;
    }
    const task = {
      id: taskDef.id,
      title: taskDef.title || taskDef.id,
      role: taskDef.role || 'aegis-discovery',
      guidance: taskDef.guidance || '',
      dependsOn: taskDef.dependsOn || [],
      status: taskDef.status || 'WAITING_DEPS',
      admission: taskDef.admission || 'PENDING',
      admissionNote: taskDef.admissionNote || '',
      acceptance: taskDef.acceptance || 'PENDING',
      acceptanceNote: taskDef.acceptanceNote || '',
      progress: taskDef.progress || '等待前序任务',
      activeTool: taskDef.activeTool || null,
      lastActivityAt: Date.now(),
      outputEvidenceIds: taskDef.outputEvidenceIds || [],
      subagentRunId: null,
      asyncDir: null,
      createdAt: now,
      updatedAt: now,
    };
    this.state.tasks.push(task);
    this._appendBlackboardRow({ type: 'task-created', task });
    try {
      this.graphDB.upsertTask({
        id: task.id,
        subject: task.title,
        role: task.role,
        status: task.status === 'WAITING_DEPS' ? 'WAITING' : task.status,
        dependsOn: task.dependsOn,
      });
    } catch {}
    this._touch();
    return task;
  }

  /**
   * 更新任务。已定稿状态 (VERIFIED/DONE/COMPLETED) 是门禁给出的结论，不是工作状态：
   * 迟到一步的工具调用、重复的准入审查、上一轮残留的工兵都不许把它拨回去，
   * 否则任务会在 VERIFIED 与 RUNNING 之间来回弹，直到永远收不了口。
   * REJECTED 不锁：打回只表示"这次尝试失败"，重试是正常路径，锁死只会让下游永远等不到闭环。
   * 确有正当理由推翻已定稿状态时（如换目标重规划）显式传 allowRevert: true。
   * @returns {object|null} 已更新的任务；被定稿守卫拦下时返回 null。
   */
  updateTask(taskId, patch, { recordActivity = true, allowRevert = false } = {}) {
    const task = this.state.tasks.find(t => t.id === taskId);
    if (!task) return null;
    if (!allowRevert && SEALED_TASK_STATUS.includes(task.status) && patch.status && patch.status !== task.status) {
      return null;
    }
    Object.assign(task, patch, {
      updatedAt: new Date().toISOString(),
      ...(recordActivity ? { lastActivityAt: Date.now() } : {}),
    });
    this._appendBlackboardRow({
      type: 'task-updated',
      taskId,
      status: task.status,
      admission: task.admission,
      acceptance: task.acceptance,
      progress: task.progress,
    });
    try {
      if (patch.status === 'DONE' || patch.status === 'COMPLETED' || patch.status === 'VERIFIED') {
        this.graphDB.completeTask(taskId, { resultSummary: task.progress || patch.acceptanceNote || '' });
      } else if (patch.status) {
        this.graphDB.upsertTask({
          id: task.id,
          subject: task.title,
          role: task.role,
          status: patch.status === 'WAITING_DEPS' ? 'WAITING' : patch.status,
        });
      }
    } catch {}
    this._touch();
    return task;
  }

  recordAsset(params) {
    return this.graphDB.recordAsset(params);
  }

  recordCredential(params) {
    return this.graphDB.recordCredential(params);
  }

  /**
   * 图即单一真相源：任务状态一律以 SQLite 为准，内存态与 state.json 只做跟随投影。
   *
   * 早期的映射表只有 WAITING/READY 两条，且把 VERIFIED/REJECTED 列为"跳过覆盖"，
   * 于是图里写 DONE/REJECTED 之后内存态永远停在旧值——同一轮里 blackboard.md（读图）
   * 和 state.json（读内存）会给出互相矛盾的结论，谁都不报错。现在四个终态全部双向对齐。
   */
  syncAllTasksFromGraph() {
    if (!this.graphDB) return;
    const rows = this.graphDB.db.prepare('SELECT id, status, result_summary FROM tasks').all();
    const map = {
      WAITING: 'WAITING_DEPS',
      READY: 'READY',
      DONE: 'VERIFIED',
      COMPLETED: 'VERIFIED',
      REJECTED: 'REJECTED',
    };
    // 正在执行中的任务由图里尚未落定的状态驱动，不能被旧值覆盖回去
    const inFlight = ['RUNNING', 'IN_PROGRESS', 'TOOL_RUNNING'];
    let changed = false;
    for (const row of rows) {
      const task = this.getTask(row.id);
      if (!task) continue;
      if (inFlight.includes(task.status)) continue;
      const next = map[row.status];
      if (!next || next === task.status) continue;
      this.updateTask(row.id, {
        status: next,
        ...(next === 'READY' ? { progress: '◷ 前序实证已闭环，等待派发' } : {}),
        ...(next === 'REJECTED' && row.result_summary ? { progress: `✗ ${row.result_summary}`.slice(0, 200) } : {}),
      // 图是唯一事实源，图刚给出的结论必须能落进内存态；
      // 定稿守卫只约束"人为改状态"，不约束这次跟随投影，否则两边又会分叉。
      }, { allowRevert: true, recordActivity: false });
      changed = true;
    }
    if (changed) this._saveState();
  }

  getTask(taskId) {
    return this.state.tasks.find(t => t.id === taskId) || null;
  }

  getEvidence(evidenceId) {
    return this.state.blackboard.evidence.find(e => e.id === evidenceId) || null;
  }

  /**
   * NFR-01 / NFR-02: Only trusted tool execution wrappers call this method.
   * Writes raw output to runs/<run-id>/evidence/E#.log (.json) and tracks non-empty byte size.
   */
  recordToolEvidence({ role, taskId, tool, kind = 'tool-output', summary, rawContent, ext = 'log', metadata = {} }) {
    const id = `E${this.state.blackboard.evidence.length + 1}`;
    const filename = `${id}-${tool.replace(/[^a-zA-Z0-9_-]/g, '_')}.${ext}`;
    const filePath = path.join(this.evidenceDir, filename);
    const relPath = path.relative(this.rootDir, filePath);
    const serialized = typeof rawContent === 'string'
      ? rawContent
      : JSON.stringify(rawContent, null, 2) + '\n';
    fs.writeFileSync(filePath, serialized, 'utf8');
    const bytes = Buffer.byteLength(serialized, 'utf8');

    const record = {
      id,
      kind,
      role,
      taskId,
      tool,
      summary: summary || `${tool} output (${bytes} bytes)`,
      filePath,
      relPath,
      bytes,
      metadata,
      verified: false,
      createdAt: new Date().toISOString(),
    };
    this.state.blackboard.evidence.push(record);
    this.state.metrics.toolCalls += 1;

    if (taskId) {
      const task = this.getTask(taskId);
      if (task && !task.outputEvidenceIds.includes(id)) {
        task.outputEvidenceIds.push(id);
        task.lastActivityAt = Date.now();
      }
    }

    this._appendBlackboardRow({ type: 'evidence', record });
    this._touch();
    return record;
  }

  /**
   * Record an objective observation O# bound to at least one existing E#.
   */
  addObservation({ role, taskId, text, evidenceIds = [] }) {
    const validIds = evidenceIds.filter(id => Boolean(this.getEvidence(id)));
    if (validIds.length !== evidenceIds.length || !validIds.length) {
      this.state.metrics.unsupportedRefsBlocked += 1;
      const review = this.addReview({
        stage: 'ACCEPTANCE',
        taskId,
        targetRef: evidenceIds.join(', ') || 'NONE',
        verdict: 'REJECT',
        reason: `拒绝写入客观观察：引用的证据编号 (${evidenceIds.join(', ') || '空'}) 在黑板中不存在`,
      });
      return { ok: false, error: review.reason, review };
    }
    const id = `O${this.state.blackboard.observations.length + 1}`;
    const obs = {
      id,
      role,
      taskId,
      text,
      evidenceIds: validIds,
      createdAt: new Date().toISOString(),
    };
    this.state.blackboard.observations.push(obs);
    this._appendBlackboardRow({ type: 'observation', obs });
    this._touch();
    return { ok: true, observation: obs };
  }

  /**
   * Record an unverified hypothesis H# (kept strictly separated from confirmed findings).
   */
  addHypothesis({ role, taskId, text, confidence = '中', targetTaskId = null, evidenceIds = [] }) {
    const id = `H${this.state.blackboard.hypotheses.length + 1}`;
    const hyp = {
      id,
      role,
      taskId,
      text,
      confidence,
      targetTaskId,
      status: 'OPEN', // OPEN | CONFIRMED | REFUTED
      evidenceIds: evidenceIds.filter(eid => Boolean(this.getEvidence(eid))),
      createdAt: new Date().toISOString(),
    };
    this.state.blackboard.hypotheses.push(hyp);
    this._appendBlackboardRow({ type: 'hypothesis', hyp });
    this._touch();
    return hyp;
  }

  updateHypothesis(hypId, patch) {
    const hyp = this.state.blackboard.hypotheses.find(h => h.id === hypId);
    if (!hyp) return null;
    Object.assign(hyp, patch);
    this._touch();
    return hyp;
  }

  /**
   * Record a verified security finding F#.
   * Requires both primary Worker evidence E# and Verifier independent evidence/review.
   */
  addFinding({ role = 'aegis-verifier', taskId, title, severity = 'HIGH', text, evidenceIds = [], verifierEvidenceId = null }) {
    const validIds = evidenceIds.filter(id => Boolean(this.getEvidence(id)));
    const task = this.getTask(taskId);
    const taskDone = task && ['DONE', 'VERIFIED', 'COMPLETED'].includes(task.status);
    if (validIds.length !== evidenceIds.length || !validIds.length || !taskDone) {
      this.state.metrics.unsupportedRefsBlocked += 1;
      const review = this.addReview({
        stage: 'ACCEPTANCE',
        taskId,
        targetRef: evidenceIds.join(', ') || 'NONE',
        verdict: 'REJECT',
        reason: `拒绝晋升为已证实结论 (F#)：缺少真实黑板证据文件引用或任务尚未闭环`,
      });
      return { ok: false, error: review.reason, review };
    }
    for (const eid of validIds) {
      const ev = this.getEvidence(eid);
      if (ev) ev.verified = true;
    }
    const id = `F${this.state.blackboard.findings.length + 1}`;
    const finding = {
      id,
      role,
      taskId,
      title,
      severity,
      text,
      evidenceIds: validIds,
      verifierEvidenceId,
      status: 'CONFIRMED',
      createdAt: new Date().toISOString(),
    };
    this.state.blackboard.findings.push(finding);
    this._appendBlackboardRow({ type: 'finding', finding });
    try {
      this.graphDB.recordFinding({
        id: finding.id,
        taskId: finding.taskId,
        vulnTitle: finding.title || finding.text,
        evidenceId: validIds[0] || '',
        verified: 1,
      });
    } catch {}
    this._touch();
    return { ok: true, finding };
  }

  /**
   * Record an Admission, Acceptance, or Final Report review note R#.
   */
  addReview({ stage = 'ACCEPTANCE', taskId = null, targetRef = '', verdict = 'PASS', reason = '', evidenceIds = [], content = '' }) {
    const id = `R${this.state.blackboard.reviews.length + 1}`;
    const review = {
      id,
      content: content || `${stage === 'ADMISSION' ? '核对授权范围与任务依赖' : stage === 'FINAL' ? '核对最终报告与证据引用' : '核对任务结果、原始证据与独立复核'}：${this.getTask(taskId)?.title || targetRef || taskId || '未指定对象'}。关联证据：${evidenceIds.join('、') || '无'}。`,
      stage, // ADMISSION | ACCEPTANCE | FINAL
      taskId,
      targetRef,
      verdict, // PASS | REJECT | WARN
      reason,
      evidenceIds,
      createdAt: new Date().toISOString(),
    };
    this.state.blackboard.reviews.push(review);
    this._appendBlackboardRow({ type: 'review', review });
    this._touch();
    return review;
  }

  recordIntervention({ action, targetTaskId = null, message = '' }) {
    this.state.metrics.humanInterventions += 1;
    const entry = {
      id: `INT-${this.state.metrics.humanInterventions}`,
      action, // STEER | PAUSE | RESUME | CANCEL
      targetTaskId,
      message,
      createdAt: new Date().toISOString(),
    };
    this.state.blackboard.interventions.push(entry);
    this._appendBlackboardRow({ type: 'intervention', entry });
    this._touch();
    return entry;
  }

  readEvidenceContent(evidenceId) {
    const ev = this.getEvidence(evidenceId);
    if (!ev) return null;
    try {
      const raw = fs.readFileSync(ev.filePath, 'utf8');
      return { ...ev, raw };
    } catch (error) {
      return { ...ev, raw: `无法读取证据文件 ${ev.filePath}: ${error.message}` };
    }
  }

  _appendBlackboardRow(row) {
    const payload = {
      time: new Date().toISOString(),
      runId: this.runId,
      ...row,
    };
    fs.appendFileSync(path.join(this.runDir, 'blackboard.jsonl'), JSON.stringify(payload) + '\n', 'utf8');
  }

  _saveState() {
    this.state.updatedAt = new Date().toISOString();
    fs.writeFileSync(path.join(this.runDir, 'state.json'), JSON.stringify(this.state, null, 2) + '\n', 'utf8');
  }

  _touch() {
    this._saveState();
    this.emit('change', this.state);
  }
}

