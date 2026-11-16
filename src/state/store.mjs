import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { AegisGraphDB, STEP_PHASES, defaultMetrics, defaultSteps } from './db.mjs';

export { STEP_PHASES };

/**
 * 已定稿：VERIFIED 与 UNVERIFIED 均为不可变历史终态，禁止原地重跑或迟到回写拨回运行态。
 */
export const SEALED_TASK_STATUS = ['VERIFIED', 'UNVERIFIED'];

function extractHttpMeta(command = '', raw = '') {
  let method = null;
  let urlPath = null;
  let statusCode = null;
  const methodMatch = command.match(/\b(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\b/i) || raw.match(/^(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+/i);
  if (methodMatch) method = methodMatch[1].toUpperCase();
  // 跳过含 $ 的 shell 变量模板（如 http://.../$p），避免把字面 '/$p' 写进 graph.db 索引
  for (const m of command.matchAll(/https?:\/\/[^\s'"`)<>;|]+/g)) {
    if (m[0].includes('$')) continue;
    try {
      const u = new URL(m[0]);
      urlPath = `${u.pathname}${u.search}`;
      break;
    } catch {}
  }
  if (!urlPath) {
    const relMatch = command.match(/(?:GET|POST|PUT|DELETE|PATCH|HEAD)\s+(\/[^$\s'"`)<>;|]*)/i);
    if (relMatch) urlPath = relMatch[1];
  }
  const statusMatch = raw.match(/HTTP\/[0-9.]+\s+([0-9]{3})/i);
  if (statusMatch) statusCode = Number(statusMatch[1]);
  return { method, urlPath, statusCode };
}

export class AegisStateStore extends EventEmitter {
  constructor({ rootDir, runId, skipInitialSave = false } = {}) {
    super();
    this.rootDir = rootDir || process.cwd();
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const randomSuffix = Math.random().toString(36).slice(2, 6);
    const defaultId = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-${randomSuffix}-aegis`;
    this.runId = runId || defaultId;
    this.runDir = path.join(this.rootDir, 'runs', this.runId);
    this.evidenceDir = path.join(this.runDir, 'evidence');
    fs.mkdirSync(this.evidenceDir, { recursive: true });

    this.dbPath = path.join(this.runDir, 'graph.db');
    this.graphDB = new AegisGraphDB(this.dbPath, { runDir: this.runDir });
    this._itemSeq = 0;
    this._cachedSnapshot = null;
    this._legacyState = null;

    this.graphDB.initRun({
      runId: this.runId,
      startedAt: now.toISOString(),
      metrics: defaultMetrics(),
      steps: defaultSteps(),
    });

    if (!skipInitialSave) {
      this.graphDB.compileBlackboardMarkdown();
    }
  }

  static loadFromRunDir(runDir, { readonly = false } = {}) {
    const resolved = path.resolve(runDir);
    const dbPath = path.join(resolved, 'graph.db');
    if (fs.existsSync(dbPath)) {
      const db = new AegisGraphDB(dbPath, { runDir: resolved, readonly });
      const runRow = db.getRunRow();
      if (runRow || !fs.existsSync(path.join(resolved, 'state.json'))) {
        const store = Object.create(AegisStateStore.prototype);
        EventEmitter.call(store);
        store.rootDir = path.resolve(resolved, '..', '..');
        store.runId = runRow?.run_id || path.basename(resolved);
        store.runDir = resolved;
        store.evidenceDir = path.join(resolved, 'evidence');
        store.dbPath = dbPath;
        store.graphDB = db;
        store._itemSeq = 0;
        store._cachedSnapshot = null;
        store._legacyState = null;
        return store;
      }
      db.close();
    }

    const stateFile = path.join(resolved, 'state.json');
    if (!fs.existsSync(stateFile)) {
      throw new Error(`未找到运行库或状态文件: ${dbPath}`);
    }
    const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    const store = new AegisStateStore({ rootDir: path.resolve(resolved, '..', '..'), runId: saved.runId, skipInitialSave: true });
    store._legacyState = saved;
    return store;
  }

  get state() {
    if (this._legacyState) return this._legacyState;
    if (!this._cachedSnapshot) {
      this._cachedSnapshot = this.graphDB.exportSnapshot();
    }
    return this._cachedSnapshot;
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
    const patch = { status };
    if (bannerAlert !== undefined) patch.bannerAlert = bannerAlert;
    this.graphDB.patchRun(this.runId, patch);
    this._touch();
    if (status === 'COMPLETED') {
      this.emit('completed', this.state);
    }
  }

  setSessionId(sessionId) {
    if (!sessionId) return;
    this.graphDB.patchRun(this.runId, { sessionId });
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
    this.graphDB.patchRun(this.runId, { bannerAlert: alert });
    this._touch();
  }

  setScope(scope) {
    const currentScope = this.state.scope || {};
    this.graphDB.patchRun(this.runId, {
      scope: {
        ...currentScope,
        ...scope,
        checkedAt: new Date().toISOString(),
      },
    });
    this._touch();
  }

  recordModelUsage({ tokensIn = 0, tokensOut = 0, cacheReadTokens = 0 } = {}) {
    const m = { ...(this.state.metrics || defaultMetrics()) };
    m.modelCalls += 1;
    m.tokensIn += tokensIn;
    m.tokensOut += tokensOut;
    m.cacheReadTokens += cacheReadTokens;
    const uncachedIn = Math.max(0, tokensIn - cacheReadTokens);
    const deltaCost = (uncachedIn * 0.3 + cacheReadTokens * 0.006 + tokensOut * 1.2) / 1_000_000;
    m.costUsd = Number((m.costUsd + deltaCost).toFixed(6));
    this.graphDB.patchRun(this.runId, { metrics: m });
    this._touch();
  }

  incrementMetric(key, delta = 1) {
    this.graphDB.incrementMetric(this.runId, key, delta);
    this._touch();
  }

  markEvidenceVerified(evidenceId) {
    this.graphDB.markEvidenceVerified(evidenceId);
    this._touch();
  }

  setDistilledPlaybook(distilledPlaybook) {
    this.graphDB.patchRun(this.runId, { distilledPlaybook });
    this._touch();
  }

  setReportMarkdown(reportMarkdown) {
    this.graphDB.patchRun(this.runId, { reportMarkdown });
    this._touch();
  }

  setStepStatus(stepId, status) {
    const steps = structuredClone(this.state.steps || defaultSteps());
    const step = steps.find((s) => s.id === stepId);
    if (!step) return;
    step.status = status;
    this.graphDB.patchRun(this.runId, { steps });
    this._touch();
  }

  addStepItem(stepId, { text, status = 'DONE', evidenceId = null, detail = null, collapsible = false, expanded = false } = {}) {
    const steps = structuredClone(this.state.steps || defaultSteps());
    const step = steps.find((s) => s.id === stepId);
    if (!step) return null;
    if (step.status === 'PENDING') {
      step.status = 'RUNNING';
    }
    const item = {
      id: `ITEM-${++this._itemSeq}`,
      stepId,
      text,
      status,
      evidenceId,
      detail,
      collapsible: Boolean(collapsible || detail || evidenceId),
      expanded: Boolean(expanded),
      timestamp: new Date().toISOString(),
    };
    step.items.push(item);
    this.graphDB.patchRun(this.runId, { steps });
    this._touch();
    return item;
  }

  updateStepItem(itemId, patch) {
    const steps = structuredClone(this.state.steps || defaultSteps());
    for (const step of steps) {
      const item = step.items.find((i) => i.id === itemId);
      if (item) {
        Object.assign(item, patch);
        this.graphDB.patchRun(this.runId, { steps });
        this._touch();
        return item;
      }
    }
    return null;
  }

  upsertTask(taskDef) {
    const task = this.graphDB.upsertTask(taskDef);
    this._touch();
    return task;
  }

  /**
   * 更新任务（唯一真相源在 graph.db；定稿守卫防止迟到回写退回运行态）
   */
  updateTask(taskId, patch, { recordActivity = true, allowRevert = false } = {}) {
    const existing = this.graphDB.getTask(taskId);
    if (!existing) return null;
    if (!allowRevert && SEALED_TASK_STATUS.includes(existing.status) && patch.status && patch.status !== existing.status) {
      return null;
    }
    const task = this.graphDB.updateTask(taskId, patch, { recordActivity });
    this._touch();
    return task;
  }

  recordAsset(params) {
    const res = this.graphDB.recordAsset(params);
    this._touch();
    return res;
  }

  recordCredential(params) {
    const res = this.graphDB.recordCredential(params);
    this._touch();
    return res;
  }

  getTask(taskId) {
    return this.graphDB.getTask(taskId);
  }

  getEvidence(evidenceId) {
    const row = this.graphDB.getExchange(evidenceId);
    return row ? this.graphDB._rowToEvidence(row) : null;
  }

  /**
   * NFR-01 / NFR-02: DB-first 写 graph.db (exchanges)，拿到权威编号后同步镜像 .log 到磁盘。
   */
  recordToolEvidence({ role, taskId, tool, kind = 'tool-output', summary, rawContent, ext = 'log', metadata = {} }) {
    const id = this.graphDB.nextExchangeId();
    const filename = `${id}-${tool.replace(/[^a-zA-Z0-9_-]/g, '_')}.${ext}`;
    const filePath = path.join(this.evidenceDir, filename);
    const relPath = path.relative(this.rootDir, filePath);
    const serialized = typeof rawContent === 'string'
      ? rawContent
      : JSON.stringify(rawContent, null, 2) + '\n';
    const bytes = Buffer.byteLength(serialized, 'utf8');
    const command = String(metadata?.command || '');
    const httpMeta = extractHttpMeta(command, serialized);

    this.graphDB.recordExchange({
      id,
      taskId: taskId || null,
      role: role || 'worker',
      kind,
      tool,
      command,
      filePath: relPath || filePath,
      byteSize: bytes,
      ...httpMeta,
      summary: summary || `${tool} output (${bytes} bytes)`,
      content: serialized,
      metadata,
    });

    fs.writeFileSync(filePath, serialized, 'utf8');
    this.graphDB.incrementMetric(this.runId, 'toolCalls', 1);
    this._touch();
    return this.getEvidence(id);
  }

  addObservation({ role, taskId, text, evidenceIds = [] }) {
    const validIds = evidenceIds.filter((id) => Boolean(this.getEvidence(id)));
    if (validIds.length !== evidenceIds.length || !validIds.length) {
      this.graphDB.incrementMetric(this.runId, 'unsupportedRefsBlocked', 1);
      const review = this.addReview({
        stage: 'ACCEPTANCE',
        taskId,
        targetRef: evidenceIds.join(', ') || 'NONE',
        verdict: 'REJECT',
        reason: `拒绝写入客观观察：引用的证据编号 (${evidenceIds.join(', ') || '空'}) 在黑板中不存在`,
      });
      return { ok: false, error: review.reason, review };
    }
    const observation = this.graphDB.addObservation({ role, taskId, text, evidenceIds: validIds });
    this._touch();
    return { ok: true, observation };
  }

  addHypothesis({ role, taskId, text, confidence = '中', targetTaskId = null, evidenceIds = [] }) {
    const validIds = evidenceIds.filter((eid) => Boolean(this.getEvidence(eid)));
    const hyp = this.graphDB.addHypothesis({ role, taskId, text, confidence, targetTaskId, evidenceIds: validIds });
    this._touch();
    return hyp;
  }

  updateHypothesis(hypId, patch) {
    const hyp = this.graphDB.updateHypothesis(hypId, patch);
    if (hyp) this._touch();
    return hyp;
  }

  addFinding({ id = null, role = 'aegis-verifier', taskId, assetId = null, title, severity = 'HIGH', text, evidenceIds = [], verifierEvidenceId = null, reproductionCommand = '' }) {
    const validIds = evidenceIds.filter((eid) => Boolean(this.getEvidence(eid)));
    const task = this.getTask(taskId);
    const taskDone = task && SEALED_TASK_STATUS.includes(task.status);
    if (validIds.length !== evidenceIds.length || !validIds.length || !taskDone) {
      this.graphDB.incrementMetric(this.runId, 'unsupportedRefsBlocked', 1);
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
      this.graphDB.markEvidenceVerified(eid);
    }
    const resolvedAssetId = assetId || task?.targetAssetId || this.state.scope?.targetUrl || '127.0.0.1';
    const row = this.graphDB.recordFinding({
      id,
      taskId,
      assetId: resolvedAssetId,
      role,
      vulnTitle: title || text || '未命名发现',
      severity,
      evidenceId: validIds[0] || '',
      evidenceIds: validIds,
      verifierEvidenceId,
      explanation: text || '',
      reproductionCommand,
      verified: 1,
      status: 'CONFIRMED',
    });
    this._touch();
    return { ok: true, finding: this.graphDB._rowToFinding(row) };
  }

  addReview({ stage = 'ACCEPTANCE', taskId = null, targetRef = '', verdict = 'PASS', reason = '', evidenceIds = [], content = '' }) {
    const task = taskId ? this.getTask(taskId) : null;
    const resolvedContent = content || `${stage === 'ADMISSION' ? '核对授权范围与任务依赖' : stage === 'FINAL' ? '核对最终报告与证据引用' : '核对任务结果、原始证据与独立复核'}：${task?.title || targetRef || taskId || '未指定对象'}。关联证据：${evidenceIds.join('、') || '无'}。`;
    const review = this.graphDB.addReview({ stage, taskId, targetRef, verdict, reason, evidenceIds, content: resolvedContent });
    this._touch();
    return review;
  }

  recordIntervention({ action, targetTaskId = null, message = '' }) {
    this.graphDB.incrementMetric(this.runId, 'humanInterventions', 1);
    const entry = this.graphDB.recordIntervention({ action, targetTaskId, message });
    this._touch();
    return entry;
  }

  readEvidenceContent(evidenceId) {
    const dbRow = this.graphDB?.getExchange?.(evidenceId) || null;
    if (!dbRow) return null;
    const ev = this.graphDB._rowToEvidence(dbRow);
    if (dbRow.content) {
      return { ...ev, raw: dbRow.content };
    }
    try {
      const raw = fs.readFileSync(ev.filePath, 'utf8');
      return { ...ev, raw };
    } catch (error) {
      return { ...ev, raw: `无法读取证据文件 ${ev.filePath}: ${error.message}` };
    }
  }

  close() {
    this.graphDB?.close?.();
  }

  _touch() {
    this._cachedSnapshot = null;
    this.emit('change', this.state);
  }
}
