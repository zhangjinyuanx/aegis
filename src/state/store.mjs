import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { AegisGraphDB, SEALED_TASK_STATUS, defaultMetrics } from './db.mjs';

export { SEALED_TASK_STATUS };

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
    this.workDir = path.join(this.runDir, 'work');
    fs.mkdirSync(this.evidenceDir, { recursive: true });
    fs.mkdirSync(this.workDir, { recursive: true });

    this.dbPath = path.join(this.runDir, 'graph.db');
    this.graphDB = new AegisGraphDB(this.dbPath, { runDir: this.runDir });
    this._cachedSnapshot = null;
    this._legacyState = null;

    this.graphDB.initRun({
      runId: this.runId,
      startedAt: now.toISOString(),
      metrics: defaultMetrics(),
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
        store.workDir = path.join(resolved, 'work');
        if (!readonly) {
          fs.mkdirSync(store.workDir, { recursive: true });
        }
        store.dbPath = dbPath;
        store.graphDB = db;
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

  /** 按 sessionId 精确匹配历史运行目录（绝不跨会话按时间兜底）并还原状态库 */
  static findBySessionId(rootDir, sessionId) {
    if (!rootDir || !sessionId) return null;
    const runsDir = path.join(rootDir, 'runs');
    if (!fs.existsSync(runsDir)) return null;
    const dirs = fs.readdirSync(runsDir).filter((d) => !d.startsWith('.')).sort().reverse();
    for (const dir of dirs) {
      const linkPath = path.join(runsDir, dir, 'session.link');
      if (!fs.existsSync(linkPath)) continue;
      try {
        const text = fs.readFileSync(linkPath, 'utf8');
        const m = text.match(/^sessionId:\s*(.+)$/m);
        if (m && m[1].trim() === sessionId) {
          return AegisStateStore.loadFromRunDir(path.join(runsDir, dir));
        }
      } catch {}
    }
    return null;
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
    const end = this.state.completedAt ? new Date(this.state.completedAt).getTime() : Date.now();
    return Math.max(0, Math.floor((end - start) / 1000));
  }

  formatElapsed() {
    const total = this.getElapsedSeconds();
    const mins = String(Math.floor(total / 60)).padStart(2, '0');
    const secs = String(total % 60).padStart(2, '0');
    return `${mins}:${secs}`;
  }

  setStatus(status) {
    const patch = { status };
    if (status === 'COMPLETED' && !this.state.completedAt) {
      patch.completedAt = new Date().toISOString();
    }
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

  addFinding({ id = null, role = 'worker', taskId, assetId = null, title, severity = 'HIGH', text, evidenceIds = [], verifierEvidenceId = null, reproductionCommand = '' }) {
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
    const resolvedContent = content || `${stage === 'FINAL' ? '核对最终报告与证据引用' : '核对任务结果与原始磁盘证据'}：${task?.title || targetRef || taskId || '未指定对象'}。关联证据：${evidenceIds.join('、') || '无'}。`;
    const review = this.graphDB.addReview({ stage, taskId, targetRef, verdict, reason, evidenceIds, content: resolvedContent });
    this._touch();
    return review;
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
