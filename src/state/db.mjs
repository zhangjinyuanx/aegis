import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * 已定稿：VERIFIED 与 UNVERIFIED 均为不可变历史终态，禁止原地重跑或迟到回写拨回运行态。
 */
export const SEALED_TASK_STATUS = ['VERIFIED', 'UNVERIFIED'];

/**
 * 扫描当前 run 的 work/poc_*.py 实时落盘列表（与 verify-pocs.py 同口径）。
 */
export function listWorkPocFiles(runDir) {
  if (!runDir) return [];
  const workDir = path.join(runDir, 'work');
  try {
    if (!fs.existsSync(workDir)) return [];
    return fs.readdirSync(workDir)
      .filter((name) => /^poc_.*\.py$/i.test(name))
      .sort();
  } catch {
    return [];
  }
}

export function defaultMetrics() {
  return {
    modelCalls: 0,
    tokensIn: 0,
    tokensOut: 0,
    cacheReadTokens: 0,
    costUsd: 0,
    toolCalls: 0,
    fakeCompletionsBlocked: 0,
    unsupportedRefsBlocked: 0,
  };
}

function safeJsonParse(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * Aegis 单库真相源 SQLite 引擎 (graph.db)
 * 1. Global Asset Graph: assets, asset_endpoints, credentials
 * 2. Exploration & Blackboard: runs, tasks, task_dependencies, exchanges, findings, observations, hypotheses, reviews
 * 3. 确定性只读态势投影: blackboard.md & exportSnapshot()
 */
export class AegisGraphDB {
  constructor(dbPath, { runDir = null, readonly = false } = {}) {
    this.dbPath = dbPath;
    this.runDir = runDir || (dbPath !== ':memory:' ? path.dirname(dbPath) : null);
    this.readonly = Boolean(readonly);
    this.db = new DatabaseSync(dbPath, this.readonly ? { readOnly: true } : {});

    if (!this.readonly) {
      if (dbPath !== ':memory:') {
        this.db.exec('PRAGMA journal_mode = WAL;');
        this.db.exec('PRAGMA busy_timeout = 3000;');
      }
      this.db.exec('PRAGMA foreign_keys = ON;');
      this._initSchema();
    }
  }

  _initSchema() {
    this.db.exec(`
      -- 1. 全局资产图表
      CREATE TABLE IF NOT EXISTS assets (
        id TEXT PRIMARY KEY,
        host TEXT NOT NULL,
        port INTEGER,
        protocol TEXT DEFAULT 'tcp',
        service TEXT,
        banner TEXT,
        state TEXT DEFAULT 'DISCOVERED',
        tags TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      -- 细化 Web/API 端点能力面 (对标 ARTEX asset_type='endpoint')
      CREATE TABLE IF NOT EXISTS asset_endpoints (
        id TEXT PRIMARY KEY,
        asset_id TEXT NOT NULL,
        method TEXT NOT NULL DEFAULT 'GET',
        path TEXT NOT NULL,
        status_code INTEGER,
        content_type TEXT,
        summary TEXT,
        sample_evidence_id TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(asset_id) REFERENCES assets(id) ON DELETE CASCADE,
        UNIQUE(asset_id, method, path)
      );

      CREATE TABLE IF NOT EXISTS credentials (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        password TEXT,
        credential_type TEXT DEFAULT 'PASSWORD',
        source_asset_id TEXT,
        usable_pattern TEXT,
        status TEXT DEFAULT 'VALID',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      -- 物理命令与流量交换索引 (对标 ARTEX exchanges 结构，<=256KB 正文直存库)
      CREATE TABLE IF NOT EXISTS exchanges (
        id TEXT PRIMARY KEY,
        task_id TEXT,
        role TEXT DEFAULT 'worker',
        tool TEXT NOT NULL,
        command TEXT,
        file_path TEXT NOT NULL,
        byte_size INTEGER DEFAULT 0,
        method TEXT,
        url_path TEXT,
        status_code INTEGER,
        summary TEXT,
        content TEXT NOT NULL DEFAULT '',
        kind TEXT DEFAULT 'tool-output',
        verified INTEGER DEFAULT 0,
        metadata_json TEXT DEFAULT '{}',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_exchanges_task ON exchanges(task_id);

      -- 2. 任务探索图表 (5 个正交主状态: WAITING_DEPS/READY/RUNNING/VERIFIED/UNVERIFIED)
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        subject TEXT NOT NULL,
        role TEXT NOT NULL,
        target_asset_id TEXT,
        status TEXT DEFAULT 'WAITING_DEPS',
        stop_reason TEXT DEFAULT '',
        claimed_evidence_id TEXT,
        claim_explanation TEXT,
        result_summary TEXT,
        guidance TEXT DEFAULT '',
        progress TEXT DEFAULT '',
        last_activity_at INTEGER,
        output_evidence_ids_json TEXT DEFAULT '[]',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS task_dependencies (
        task_id TEXT NOT NULL,
        blocked_by TEXT NOT NULL,
        PRIMARY KEY (task_id, blocked_by)
      );

      CREATE TABLE IF NOT EXISTS findings (
        id TEXT PRIMARY KEY,
        task_id TEXT,
        asset_id TEXT,
        endpoint_id TEXT,
        role TEXT DEFAULT 'worker',
        vuln_title TEXT NOT NULL,
        severity TEXT DEFAULT 'HIGH',
        evidence_id TEXT NOT NULL,
        evidence_ids_json TEXT DEFAULT '[]',
        verifier_evidence_id TEXT,
        explanation TEXT,
        verified INTEGER DEFAULT 0,
        reproduction_command TEXT,
        oracle_assert TEXT,
        status TEXT DEFAULT 'CONFIRMED',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      -- 3. 运行元信息与黑板记录表 (替代 state.json 与 blackboard.jsonl)
      CREATE TABLE IF NOT EXISTS runs (
        run_id TEXT PRIMARY KEY,
        session_id TEXT,
        status TEXT DEFAULT 'IDLE',
        model_label TEXT DEFAULT '',
        scope_json TEXT DEFAULT '{}',
        metrics_json TEXT DEFAULT '{}',
        distilled_playbook_json TEXT,
        report_markdown TEXT DEFAULT '',
        started_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS observations (
        id TEXT PRIMARY KEY,
        role TEXT DEFAULT 'worker',
        task_id TEXT,
        text TEXT NOT NULL,
        evidence_ids_json TEXT DEFAULT '[]',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS hypotheses (
        id TEXT PRIMARY KEY,
        role TEXT DEFAULT 'worker',
        task_id TEXT,
        text TEXT NOT NULL,
        confidence TEXT DEFAULT '中',
        target_task_id TEXT,
        status TEXT DEFAULT 'OPEN',
        evidence_ids_json TEXT DEFAULT '[]',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS reviews (
        id TEXT PRIMARY KEY,
        stage TEXT NOT NULL,
        task_id TEXT,
        target_ref TEXT,
        verdict TEXT NOT NULL,
        reason TEXT,
        content TEXT,
        evidence_ids_json TEXT DEFAULT '[]',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS scripts (
        name TEXT PRIMARY KEY,
        purpose TEXT NOT NULL,
        usage TEXT NOT NULL,
        task_id TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);

    const migrations = [
      "ALTER TABLE exchanges ADD COLUMN content TEXT NOT NULL DEFAULT '';",
      "ALTER TABLE exchanges ADD COLUMN kind TEXT DEFAULT 'tool-output';",
      "ALTER TABLE exchanges ADD COLUMN verified INTEGER DEFAULT 0;",
      "ALTER TABLE exchanges ADD COLUMN metadata_json TEXT DEFAULT '{}';",
      "ALTER TABLE tasks ADD COLUMN guidance TEXT DEFAULT '';",
      "ALTER TABLE tasks ADD COLUMN progress TEXT DEFAULT '';",
      "ALTER TABLE tasks ADD COLUMN last_activity_at INTEGER;",
      "ALTER TABLE tasks ADD COLUMN output_evidence_ids_json TEXT DEFAULT '[]';",
      "ALTER TABLE tasks ADD COLUMN timeout_minutes INTEGER;",
      "ALTER TABLE findings ADD COLUMN role TEXT DEFAULT 'worker';",
      "ALTER TABLE findings ADD COLUMN verifier_evidence_id TEXT;",
      "ALTER TABLE findings ADD COLUMN evidence_ids_json TEXT DEFAULT '[]';",
      "ALTER TABLE findings ADD COLUMN status TEXT DEFAULT 'CONFIRMED';",
      "ALTER TABLE runs ADD COLUMN completed_at TEXT;",
    ];
    for (const sql of migrations) {
      try { this.db.exec(sql); } catch {}
    }
  }

  initRun({
    runId,
    sessionId = null,
    status = 'IDLE',
    modelLabel = 'deepseek/deepseek-flash (thinking: low)',
    scope = { rawInput: '', targetUrl: '', logsPath: '', authorized: false, checkedAt: null },
    metrics = defaultMetrics(),
    distilledPlaybook = null,
    reportMarkdown = '',
    startedAt = new Date().toISOString(),
  } = {}) {
    if (!runId) return null;
    this.db.prepare(`
      INSERT OR IGNORE INTO runs (
        run_id, session_id, status, model_label, scope_json, metrics_json,
        distilled_playbook_json, report_markdown, started_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      runId,
      sessionId,
      status,
      modelLabel,
      JSON.stringify(scope),
      JSON.stringify(metrics),
      distilledPlaybook ? JSON.stringify(distilledPlaybook) : null,
      reportMarkdown,
      startedAt,
      startedAt
    );
    return this.getRunRow(runId);
  }

  getRunRow(runId = null) {
    if (runId) {
      return this.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(runId) || null;
    }
    return this.db.prepare('SELECT * FROM runs ORDER BY rowid ASC LIMIT 1').get() || null;
  }

  patchRun(runId, patch = {}) {
    const row = this.getRunRow(runId);
    if (!row) return null;
    const now = new Date().toISOString();
    const sets = ['updated_at = ?'];
    const vals = [now];
    const mapCol = [
      ['sessionId', 'session_id', (v) => v],
      ['status', 'status', (v) => v],
      ['modelLabel', 'model_label', (v) => v],
      ['scope', 'scope_json', (v) => JSON.stringify(v)],
      ['metrics', 'metrics_json', (v) => JSON.stringify(v)],
      ['distilledPlaybook', 'distilled_playbook_json', (v) => (v ? JSON.stringify(v) : null)],
      ['reportMarkdown', 'report_markdown', (v) => String(v ?? '')],
      ['completedAt', 'completed_at', (v) => (v ? String(v) : null)],
    ];
    for (const [prop, col, encode] of mapCol) {
      if (prop in patch && patch[prop] !== undefined) {
        sets.push(`${col} = ?`);
        vals.push(encode(patch[prop]));
      }
    }
    vals.push(row.run_id);
    this.db.prepare(`UPDATE runs SET ${sets.join(', ')} WHERE run_id = ?`).run(...vals);
    return this.getRunRow(row.run_id);
  }

  incrementMetric(runId, key, delta = 1) {
    const row = this.getRunRow(runId);
    if (!row || !key) return null;
    const metrics = { ...defaultMetrics(), ...safeJsonParse(row.metrics_json, {}) };
    metrics[key] = (Number(metrics[key]) || 0) + delta;
    this.patchRun(row.run_id, { metrics });
    return metrics[key];
  }

  /**
   * 记录/更新资产节点
   */
  recordAsset({ host, port = null, protocol = 'tcp', service = null, banner = null, state = 'DISCOVERED', tags = '' }) {
    const id = port ? `${host}:${port}` : host;
    const stmt = this.db.prepare(`
      INSERT INTO assets (id, host, port, protocol, service, banner, state, tags)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        service = COALESCE(excluded.service, assets.service),
        banner = COALESCE(excluded.banner, assets.banner),
        state = COALESCE(excluded.state, assets.state),
        tags = COALESCE(excluded.tags, assets.tags),
        updated_at = CURRENT_TIMESTAMP;
    `);
    stmt.run(id, host, port, protocol, service, banner, state, tags);

    const asset = this.db.prepare('SELECT * FROM assets WHERE id = ?').get(id);
    this.compileBlackboardMarkdown();
    return asset;
  }

  /**
   * 记录捕获凭据
   */
  recordCredential({ id = null, username, password = null, credentialType = 'PASSWORD', sourceAssetId = null, usablePattern = null, status = 'VALID' }) {
    if (!id) {
      const count = this.db.prepare('SELECT COUNT(*) as cnt FROM credentials').get().cnt;
      id = `CRED-${count + 1}`;
    }

    const stmt = this.db.prepare(`
      INSERT INTO credentials (id, username, password, credential_type, source_asset_id, usable_pattern, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        password = COALESCE(excluded.password, credentials.password),
        status = COALESCE(excluded.status, credentials.status);
    `);
    stmt.run(id, username, password, credentialType, sourceAssetId, usablePattern, status);

    const cred = this.db.prepare('SELECT * FROM credentials WHERE id = ?').get(id);
    this.compileBlackboardMarkdown();
    return cred;
  }

  /**
   * 创建/更新任务节点，并绑定依赖关系
   */
  upsertTask({
    id,
    subject = '',
    title = '',
    role = null,
    targetAssetId = null,
    status = null,
    dependsOn = undefined,
    guidance = '',
    resultSummary = '',
    timeoutMinutes = undefined,
  }) {
    const existing = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    // 已进入 RUNNING 或已定稿终态的历史节点严格只读，禁止通过 upsertTask 原地重写
    if (existing && (existing.status === 'RUNNING' || SEALED_TASK_STATUS.includes(existing.status))) {
      return this.getTask(id);
    }

    const subj = title || subject || existing?.subject || id;
    const nextRole = role || existing?.role || 'worker';
    let initStatus = status;
    if (!initStatus) {
      if (existing) {
        initStatus = existing.status;
      } else {
        initStatus = (Array.isArray(dependsOn) && dependsOn.length > 0) ? 'WAITING_DEPS' : 'READY';
      }
    }
    const nextProgress = initStatus === 'UNVERIFIED'
      ? '✗ 主控已废止'
      : (existing?.progress || (initStatus === 'READY' ? '就绪待派发' : '等待前序任务'));
    const nextSummary = resultSummary || (initStatus === 'UNVERIFIED' ? (guidance || '主控废止/改道') : (existing?.result_summary || ''));
    const parsedTimeout = timeoutMinutes !== undefined && timeoutMinutes !== null && Number.isFinite(Number(timeoutMinutes))
      ? Math.min(30, Math.max(2, Math.round(Number(timeoutMinutes))))
      : (existing?.timeout_minutes ?? null);

    this.db.prepare(`
      INSERT INTO tasks (
        id, subject, role, target_asset_id, status, guidance, result_summary,
        progress, last_activity_at, timeout_minutes
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        subject = excluded.subject,
        role = excluded.role,
        target_asset_id = COALESCE(excluded.target_asset_id, tasks.target_asset_id),
        status = excluded.status,
        guidance = COALESCE(NULLIF(excluded.guidance, ''), tasks.guidance),
        result_summary = COALESCE(NULLIF(excluded.result_summary, ''), tasks.result_summary),
        progress = COALESCE(NULLIF(excluded.progress, ''), tasks.progress),
        last_activity_at = COALESCE(excluded.last_activity_at, tasks.last_activity_at),
        timeout_minutes = COALESCE(excluded.timeout_minutes, tasks.timeout_minutes),
        updated_at = CURRENT_TIMESTAMP;
    `).run(
      id,
      subj,
      nextRole,
      targetAssetId,
      initStatus,
      guidance,
      nextSummary,
      nextProgress,
      Date.now(),
      parsedTimeout
    );

    if (Array.isArray(dependsOn)) {
      this.db.prepare('DELETE FROM task_dependencies WHERE task_id = ?').run(id);
      if (dependsOn.length > 0) {
        const depStmt = this.db.prepare('INSERT OR IGNORE INTO task_dependencies (task_id, blocked_by) VALUES (?, ?);');
        for (const parentId of dependsOn) {
          depStmt.run(id, parentId);
        }
      }
      if (initStatus !== 'UNVERIFIED') {
        const nextGateStatus = dependsOn.length === 0 ? 'READY' : 'WAITING_DEPS';
        this.db.prepare('UPDATE tasks SET status = ? WHERE id = ?').run(nextGateStatus, id);
      }
    }

    this._resolveDependencies();
    this.compileBlackboardMarkdown();
    return this.getTask(id);
  }

  updateTask(taskId, patch = {}, { recordActivity = true } = {}) {
    const existing = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
    if (!existing) return null;

    const sets = ['updated_at = CURRENT_TIMESTAMP'];
    const vals = [];
    const nextStatus = patch.status;
    const fields = [
      ['title', 'subject', (v) => v],
      ['subject', 'subject', (v) => v],
      ['role', 'role', (v) => v],
      ['targetAssetId', 'target_asset_id', (v) => v],
      ['guidance', 'guidance', (v) => v],
      ['progress', 'progress', (v) => v],
      ['stopReason', 'stop_reason', (v) => v],
      ['claimedEvidenceId', 'claimed_evidence_id', (v) => v],
      ['claimExplanation', 'claim_explanation', (v) => v],
      ['resultSummary', 'result_summary', (v) => v],
      ['outputEvidenceIds', 'output_evidence_ids_json', (v) => JSON.stringify(v || [])],
      ['timeoutMinutes', 'timeout_minutes', (v) => (v !== null && Number.isFinite(Number(v)) ? Math.min(30, Math.max(2, Math.round(Number(v)))) : null)],
    ];
    for (const [prop, col, encode] of fields) {
      if (prop in patch && patch[prop] !== undefined) {
        sets.push(`${col} = ?`);
        vals.push(encode(patch[prop]));
      }
    }
    if (nextStatus !== undefined) {
      sets.push('status = ?');
      vals.push(nextStatus);
    }
    if (recordActivity) {
      sets.push('last_activity_at = ?');
      vals.push(Date.now());
    }
    vals.push(taskId);
    this.db.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`).run(...vals);

    if (nextStatus === 'VERIFIED') {
      this._resolveDependencies();
    }
    if ('status' in patch || 'claimedEvidenceId' in patch || 'title' in patch) {
      this.compileBlackboardMarkdown();
    }
    return this.getTask(taskId);
  }

  appendTaskEvidence(taskId, evidenceId) {
    if (!taskId || !evidenceId) return;
    const row = this.db.prepare('SELECT output_evidence_ids_json FROM tasks WHERE id = ?').get(taskId);
    if (!row) return;
    const arr = safeJsonParse(row.output_evidence_ids_json, []);
    if (!arr.includes(evidenceId)) {
      arr.push(evidenceId);
      this.db.prepare('UPDATE tasks SET output_evidence_ids_json = ?, last_activity_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
        .run(JSON.stringify(arr), Date.now(), taskId);
    }
  }

  /**
   * 解算任务依赖：当所有 parent 任务均为 VERIFIED 时，将 WAITING_DEPS 任务提升为 READY
   */
  _resolveDependencies() {
    this.db.exec(`
      UPDATE tasks
      SET status = 'READY', updated_at = CURRENT_TIMESTAMP
      WHERE status = 'WAITING_DEPS'
        AND id NOT IN (
          SELECT td.task_id
          FROM task_dependencies td
          LEFT JOIN tasks parent ON td.blocked_by = parent.id
          WHERE parent.id IS NULL OR parent.status != 'VERIFIED'
        );
    `);
  }

  /**
   * 记录已探明的 Web/API 端点能力面 (对标 ARTEX asset_endpoints)
   */
  recordEndpoint({ id = null, assetId, method = 'GET', path: reqPath, statusCode = null, contentType = null, summary = '', sampleEvidenceId = null }) {
    if (!id) {
      const count = this.db.prepare('SELECT COUNT(*) as cnt FROM asset_endpoints').get().cnt;
      id = `EP-${count + 1}`;
    }
    const stmt = this.db.prepare(`
      INSERT INTO asset_endpoints (id, asset_id, method, path, status_code, content_type, summary, sample_evidence_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(asset_id, method, path) DO UPDATE SET
        status_code = COALESCE(excluded.status_code, asset_endpoints.status_code),
        content_type = COALESCE(excluded.content_type, asset_endpoints.content_type),
        summary = COALESCE(excluded.summary, asset_endpoints.summary),
        sample_evidence_id = COALESCE(excluded.sample_evidence_id, asset_endpoints.sample_evidence_id);
    `);
    stmt.run(id, assetId, method, reqPath, statusCode, contentType, summary, sampleEvidenceId);
    this.compileBlackboardMarkdown();
    return this.db.prepare('SELECT * FROM asset_endpoints WHERE id = ?').get(id);
  }

  /**
   * 记录底层物理命令与流量交换索引 (对标 ARTEX exchanges，<=256KB 正文直接内联入库)
   */
  recordExchange({ id = null, taskId = null, role = 'worker', kind = 'tool-output', tool, command = '', filePath = '', byteSize = 0, method = null, urlPath = null, statusCode = null, summary = '', content = '', verified = 0, metadata = {} }) {
    if (!id) {
      const count = this.db.prepare('SELECT COUNT(*) as cnt FROM exchanges').get().cnt;
      id = `E${count + 1}`;
    } else {
      id = String(id);
    }

    const inlineContent = typeof content === 'string' && Buffer.byteLength(content, 'utf8') <= 262144 ? content : '';

    this.db.prepare(`
      INSERT INTO exchanges (id, task_id, role, kind, tool, command, file_path, byte_size, method, url_path, status_code, summary, content, verified, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        file_path = COALESCE(NULLIF(excluded.file_path, ''), exchanges.file_path),
        byte_size = excluded.byte_size,
        summary = excluded.summary,
        content = COALESCE(NULLIF(excluded.content, ''), exchanges.content),
        metadata_json = COALESCE(NULLIF(excluded.metadata_json, '{}'), exchanges.metadata_json);
    `).run(id, taskId, role, kind, tool, command, filePath, byteSize, method, urlPath, statusCode, summary, inlineContent, verified ? 1 : 0, JSON.stringify(metadata || {}));

    if (taskId) {
      this.appendTaskEvidence(taskId, id);
    }

    const ex = this.db.prepare('SELECT * FROM exchanges WHERE id = ?').get(id);
    this.compileBlackboardMarkdown();
    return ex;
  }

  getExchange(id) {
    if (!id) return null;
    return this.db.prepare('SELECT * FROM exchanges WHERE id = ?').get(String(id)) || null;
  }

  markEvidenceVerified(id) {
    if (!id) return;
    this.db.prepare('UPDATE exchanges SET verified = 1 WHERE id = ?').run(String(id));
  }

  updateExchangeSummary(id, summary) {
    if (!id || !summary) return;
    this.db.prepare('UPDATE exchanges SET summary = ? WHERE id = ?').run(String(summary).trim(), String(id));
  }

  nextExchangeId() {
    const count = this.db.prepare('SELECT COUNT(*) as cnt FROM exchanges').get().cnt;
    return `E${count + 1}`;
  }

  /**
   * 记录战果发现
   */
  recordFinding({ id = null, taskId = null, assetId = null, endpointId = null, role = 'worker', vulnTitle, severity = 'HIGH', evidenceId = '', evidenceIds = [], verifierEvidenceId = null, explanation = '', verified = 1, reproductionCommand = '', oracleAssert = '', status = 'CONFIRMED' }) {
    if (!id) {
      const count = this.db.prepare('SELECT COUNT(*) as cnt FROM findings').get().cnt;
      id = `F${count + 1}`;
    }
    const evList = evidenceIds.length ? evidenceIds : (evidenceId ? [evidenceId] : []);
    const primaryEid = evidenceId || evList[0] || '';

    this.db.prepare(`
      INSERT INTO findings (id, task_id, asset_id, endpoint_id, role, vuln_title, severity, evidence_id, evidence_ids_json, verifier_evidence_id, explanation, verified, reproduction_command, oracle_assert, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        severity = excluded.severity,
        explanation = COALESCE(excluded.explanation, findings.explanation),
        verified = excluded.verified,
        evidence_ids_json = COALESCE(NULLIF(excluded.evidence_ids_json, '[]'), findings.evidence_ids_json),
        verifier_evidence_id = COALESCE(excluded.verifier_evidence_id, findings.verifier_evidence_id),
        reproduction_command = COALESCE(NULLIF(excluded.reproduction_command, ''), findings.reproduction_command);
    `).run(id, taskId, assetId, endpointId, role, vulnTitle, severity, primaryEid, JSON.stringify(evList), verifierEvidenceId, explanation, verified ? 1 : 0, reproductionCommand, oracleAssert, status);

    const finding = this.db.prepare('SELECT * FROM findings WHERE id = ?').get(id);
    this.compileBlackboardMarkdown();
    return finding;
  }

  addObservation({ role = 'worker', taskId = null, text, evidenceIds = [] }) {
    const count = this.db.prepare('SELECT COUNT(*) as cnt FROM observations').get().cnt;
    const id = `O${count + 1}`;
    this.db.prepare('INSERT INTO observations (id, role, task_id, text, evidence_ids_json) VALUES (?, ?, ?, ?, ?)')
      .run(id, role, taskId, text, JSON.stringify(evidenceIds || []));
    const row = this.db.prepare('SELECT * FROM observations WHERE id = ?').get(id);
    return this._rowToObs(row);
  }

  addHypothesis({ role = 'worker', taskId = null, text, confidence = '中', targetTaskId = null, evidenceIds = [] }) {
    const count = this.db.prepare('SELECT COUNT(*) as cnt FROM hypotheses').get().cnt;
    const id = `H${count + 1}`;
    this.db.prepare('INSERT INTO hypotheses (id, role, task_id, text, confidence, target_task_id, status, evidence_ids_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, role, taskId, text, confidence, targetTaskId, 'OPEN', JSON.stringify(evidenceIds || []));
    const row = this.db.prepare('SELECT * FROM hypotheses WHERE id = ?').get(id);
    return this._rowToHyp(row);
  }

  addReview({ stage = 'ACCEPTANCE', taskId = null, targetRef = '', verdict = 'PASS', reason = '', evidenceIds = [], content = '' }) {
    const count = this.db.prepare('SELECT COUNT(*) as cnt FROM reviews').get().cnt;
    const id = `R${count + 1}`;
    this.db.prepare('INSERT INTO reviews (id, stage, task_id, target_ref, verdict, reason, content, evidence_ids_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, stage, taskId, targetRef, verdict, reason, content, JSON.stringify(evidenceIds || []));
    return this._rowToReview(this.db.prepare('SELECT * FROM reviews WHERE id = ?').get(id));
  }

  getAssets() {
    return this.db.prepare('SELECT * FROM assets ORDER BY id ASC').all();
  }

  getCredentials() {
    return this.db.prepare('SELECT * FROM credentials ORDER BY id ASC').all();
  }

  _rowToTask(row) {
    if (!row) return null;
    const deps = row.blocked_by_list
      ? row.blocked_by_list.split(',').map((s) => s.trim()).filter(Boolean)
      : this.db.prepare('SELECT blocked_by FROM task_dependencies WHERE task_id = ? ORDER BY rowid ASC').all(row.id).map((r) => r.blocked_by);
    return {
      id: row.id,
      title: row.subject,
      subject: row.subject,
      role: row.role,
      guidance: row.guidance || '',
      dependsOn: deps,
      targetAssetId: row.target_asset_id || null,
      status: row.status,
      stopReason: row.stop_reason || '',
      progress: row.progress || '',
      lastActivityAt: row.last_activity_at || Date.now(),
      claimedEvidenceId: row.claimed_evidence_id || null,
      claimExplanation: row.claim_explanation || null,
      resultSummary: row.result_summary || '',
      outputEvidenceIds: safeJsonParse(row.output_evidence_ids_json, []),
      timeoutMinutes: row.timeout_minutes ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  _rowToEvidence(ex) {
    if (!ex) return null;
    const baseRoot = this.runDir ? path.resolve(this.runDir, '..', '..') : process.cwd();
    const absPath = ex.file_path && !path.isAbsolute(ex.file_path)
      ? path.resolve(baseRoot, ex.file_path)
      : (ex.file_path || '');
    const relPath = absPath && this.runDir ? path.relative(baseRoot, absPath) : (ex.file_path || '');
    return {
      id: ex.id,
      kind: ex.kind || 'tool-output',
      role: ex.role,
      taskId: ex.task_id,
      tool: ex.tool,
      summary: ex.summary,
      filePath: absPath,
      relPath,
      bytes: ex.byte_size || 0,
      metadata: safeJsonParse(ex.metadata_json, ex.command ? { command: ex.command } : {}),
      verified: Boolean(ex.verified),
      createdAt: ex.created_at,
    };
  }

  _rowToFinding(f) {
    return {
      id: f.id,
      role: f.role || 'worker',
      taskId: f.task_id,
      assetId: f.asset_id,
      title: f.vuln_title,
      severity: f.severity || 'HIGH',
      text: f.explanation || f.vuln_title,
      evidenceIds: safeJsonParse(f.evidence_ids_json, f.evidence_id ? [f.evidence_id] : []),
      verifierEvidenceId: f.verifier_evidence_id || null,
      reproductionCommand: f.reproduction_command || '',
      status: f.status || 'CONFIRMED',
      verified: Boolean(f.verified),
      createdAt: f.created_at,
    };
  }

  _rowToObs(o) {
    return {
      id: o.id,
      role: o.role,
      taskId: o.task_id,
      text: o.text,
      evidenceIds: safeJsonParse(o.evidence_ids_json, []),
      createdAt: o.created_at,
    };
  }

  _rowToHyp(h) {
    return {
      id: h.id,
      role: h.role,
      taskId: h.task_id,
      text: h.text,
      confidence: h.confidence || '中',
      targetTaskId: h.target_task_id || null,
      status: h.status || 'OPEN',
      evidenceIds: safeJsonParse(h.evidence_ids_json, []),
      createdAt: h.created_at,
    };
  }

  _rowToReview(r) {
    return {
      id: r.id,
      content: r.content || '',
      stage: r.stage,
      taskId: r.task_id,
      targetRef: r.target_ref || '',
      verdict: r.verdict,
      reason: r.reason || '',
      evidenceIds: safeJsonParse(r.evidence_ids_json, []),
      createdAt: r.created_at,
    };
  }

  getTask(taskId) {
    if (!taskId) return null;
    const row = this.db.prepare(`
      SELECT t.*, (SELECT GROUP_CONCAT(td.blocked_by, ', ') FROM task_dependencies td WHERE td.task_id = t.id) as blocked_by_list
      FROM tasks t WHERE t.id = ?
    `).get(String(taskId));
    return this._rowToTask(row);
  }

  getTasks() {
    const rows = this.db.prepare(`
      SELECT t.*, (SELECT GROUP_CONCAT(td.blocked_by, ', ') FROM task_dependencies td WHERE td.task_id = t.id) as blocked_by_list
      FROM tasks t ORDER BY t.rowid ASC
    `).all();
    return rows.map((r) => this._rowToTask(r));
  }

  exportSnapshot() {
    const runRow = this.getRunRow();
    const runId = runRow?.run_id || (this.runDir ? path.basename(this.runDir) : 'default');
    const now = new Date().toISOString();
    const metrics = { ...defaultMetrics(), ...safeJsonParse(runRow?.metrics_json, {}) };
    const scope = { rawInput: '', targetUrl: '', logsPath: '', authorized: false, checkedAt: null, ...safeJsonParse(runRow?.scope_json, {}) };
    const distilledPlaybook = safeJsonParse(runRow?.distilled_playbook_json, null);

    return {
      runId,
      sessionId: runRow?.session_id || null,
      runDir: this.runDir,
      startedAt: runRow?.started_at || now,
      updatedAt: runRow?.updated_at || now,
      completedAt: runRow?.completed_at || null,
      status: runRow?.status || 'IDLE',
      modelLabel: runRow?.model_label || 'deepseek/deepseek-flash (thinking: low)',
      scope,
      metrics,
      tasks: this.getTasks(),
      blackboard: {
        evidence: this.getExchanges().map((ex) => this._rowToEvidence(ex)),
        observations: this.db.prepare('SELECT * FROM observations ORDER BY rowid ASC').all().map((o) => this._rowToObs(o)),
        hypotheses: this.db.prepare('SELECT * FROM hypotheses ORDER BY rowid ASC').all().map((h) => this._rowToHyp(h)),
        findings: this.getFindings().map((f) => this._rowToFinding(f)),
        scripts: this.getScripts(),
        reviews: this.db.prepare('SELECT * FROM reviews ORDER BY rowid ASC').all().map((r) => this._rowToReview(r)),
        ...(distilledPlaybook ? { distilledPlaybook } : {}),
      },
      reportMarkdown: runRow?.report_markdown || '',
    };
  }

  upsertScript({ name, purpose = '', usage = '', taskId = null }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) return null;
    const existing = this.getScript(cleanName);
    const nextPurpose = String(purpose || '').trim() || existing?.purpose || '';
    const nextUsage = String(usage || '').trim() || existing?.usage || '';
    if (!nextPurpose || !nextUsage) return null;

    this.db.prepare(`
      INSERT INTO scripts (name, purpose, usage, task_id)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET
        purpose = excluded.purpose,
        usage = excluded.usage,
        task_id = COALESCE(excluded.task_id, scripts.task_id)
    `).run(cleanName, nextPurpose, nextUsage, taskId);
    return this.getScript(cleanName);
  }

  getScript(name) {
    const cleanName = String(name || '').trim();
    if (!cleanName) return null;
    try {
      return this.db.prepare('SELECT * FROM scripts WHERE name = ?').get(cleanName) || null;
    } catch {
      return null;
    }
  }

  deleteScript(name) {
    const cleanName = String(name || '').trim();
    if (!cleanName) return { deleted: false, name: '' };
    try {
      const info = this.db.prepare('DELETE FROM scripts WHERE name = ?').run(cleanName);
      return { deleted: info.changes > 0, name: cleanName };
    } catch {
      return { deleted: false, name: cleanName };
    }
  }

  getScripts() {
    try {
      return this.db.prepare('SELECT * FROM scripts ORDER BY rowid ASC').all();
    } catch {
      return [];
    }
  }

  getFindings() {
    return this.db.prepare('SELECT * FROM findings ORDER BY rowid ASC').all();
  }

  getEndpoints(assetId = null) {
    if (assetId) {
      return this.db.prepare('SELECT * FROM asset_endpoints WHERE asset_id = ? ORDER BY path ASC').all(assetId);
    }
    return this.db.prepare('SELECT * FROM asset_endpoints ORDER BY path ASC').all();
  }

  getExchanges(taskId = null) {
    if (taskId) {
      return this.db.prepare('SELECT * FROM exchanges WHERE task_id = ? ORDER BY rowid ASC').all(taskId);
    }
    return this.db.prepare('SELECT * FROM exchanges ORDER BY rowid ASC').all();
  }

  _formatTaskLine(t) {
    const keyEid = t.claimed_evidence_id || t.claimedEvidenceId || (safeJsonParse(t.output_evidence_ids_json, t.outputEvidenceIds || []).slice(-1)[0] || null);
    const expRaw = (t.claim_explanation || t.claimExplanation || '').replace(/\s+/g, ' ').trim();
    const shortExp = expRaw.length > 50 ? expRaw.slice(0, 50) + '...' : expRaw;
    const evPart = keyEid ? ` | 实证: [${keyEid}]${shortExp ? ` (${shortExp})` : ''}` : '';
    const rawSummary = (t.result_summary || t.resultSummary || '').replace(/\s+/g, ' ').trim();
    const shortSummary = rawSummary.length > 120 ? rawSummary.slice(0, 120) + '...' : rawSummary;
    const summaryPart = shortSummary ? ` | summary: ${shortSummary}` : '';
    const deps = t.blocked_by_list || '';
    const depPart = deps && t.status === 'WAITING_DEPS' ? ` (依赖: ${deps})` : '';
    return `- **[${t.id}]** ${t.subject} —— **[${t.status}]**${depPart}${evPart}${summaryPart}`;
  }

  /**
   * 为子工兵拼接精准上游状态切片（不塞入整张 blackboard.md 与无关分支，也不放命令原文）
   */
  getUpstreamContext(taskId, guidance = '') {
    const depIds = this.db.prepare('SELECT blocked_by FROM task_dependencies WHERE task_id = ? ORDER BY rowid ASC').all(String(taskId)).map((r) => r.blocked_by);
    const guidanceTaskRefs = (guidance || '').match(/\bT\d+[A-Z]*\b/gi) || [];
    const targetTaskIds = [];
    const seenTasks = new Set([String(taskId).toUpperCase()]);
    for (const rawTid of [...depIds, ...guidanceTaskRefs]) {
      const tid = String(rawTid).toUpperCase();
      if (seenTasks.has(tid)) continue;
      seenTasks.add(tid);
      targetTaskIds.push(tid);
    }

    const upstreamRows = [];
    for (const tid of targetTaskIds) {
      const row = this.db.prepare(`
        SELECT t.*, (SELECT GROUP_CONCAT(td.blocked_by, ', ') FROM task_dependencies td WHERE td.task_id = t.id) as blocked_by_list
        FROM tasks t WHERE t.id = ?
      `).get(tid);
      if (row) upstreamRows.push(row);
    }

    const evLines = [];
    const seenEids = new Set();
    const pushRefEvidence = (eid, sourceTag) => {
      if (!eid || seenEids.has(eid)) return;
      const ex = this.getExchange(eid);
      if (!ex) return;
      seenEids.add(eid);
      const rawSum = (ex.summary || '').trim();
      const note = rawSum && !rawSum.startsWith('bash:') ? `: ${rawSum}` : ` (${ex.tool || 'bash'})`;
      evLines.push(`- [${eid}] (${sourceTag})${note}`);
    };
    for (const row of upstreamRows) {
      for (const eid of safeJsonParse(row.output_evidence_ids_json, [])) {
        pushRefEvidence(eid, row.id);
      }
    }
    for (const rawRef of ((guidance || '').match(/\bE\d+\b/gi) || [])) {
      pushRefEvidence(rawRef.toUpperCase(), '指引引用');
    }
    for (const leadEx of this.getExchanges('LEAD').slice(-8)) {
      pushRefEvidence(leadEx.id, '主控实证 LEAD');
    }

    const sections = [];
    if (upstreamRows.length > 0) {
      sections.push('### 前置/关联任务状态', ...upstreamRows.map((r) => this._formatTaskLine(r)), '');
    }
    if (evLines.length > 0) {
      sections.push('### 可查阅实证编号 (调用 aegis_read_evidence({ id: "E#" }) 读取原文)', ...evLines, '');
    }

    let endpoints = [];
    try { endpoints = this.db.prepare('SELECT * FROM asset_endpoints ORDER BY path ASC LIMIT 20').all(); } catch {}
    if (endpoints.length > 0) {
      sections.push(
        '### 已探明端点',
        ...endpoints.map((ep) => `- \`${ep.method} ${ep.path}\` [${ep.status_code || '-'}]${ep.sample_evidence_id ? ` (实证: ${ep.sample_evidence_id})` : ''}`),
        ''
      );
    }

    const creds = this.getCredentials();
    if (creds.length > 0) {
      sections.push(
        '### 已捕获凭据',
        ...creds.map((c) => `- [${c.id}] \`${c.username}\` : ${c.password ? `\`${c.password}\`` : '*(empty/token)*'}${c.usable_pattern ? ` [${c.usable_pattern}]` : ''}`),
        ''
      );
    }

    const scripts = this.getScripts();
    if (scripts.length > 0) {
      sections.push(
        '### 可复用脚本 (work/)',
        ...scripts.map((s) => `- **\`${s.name}\`** (${s.task_id || '-'}): ${s.purpose} | 用法: \`${s.usage}\``),
        ''
      );
    }
    return sections.join('\n').trim();
  }

  /**
   * 编译只读 Markdown 态势黑板 (专供 Lead 与人类查看)
   */
  compileBlackboardMarkdown(targetPath = null) {
    const assets = this.getAssets();
    const creds = this.getCredentials();
    const findings = this.getFindings();
    let endpoints = [];
    try {
      endpoints = this.db.prepare('SELECT * FROM asset_endpoints ORDER BY path ASC').all();
    } catch {}

    // 联合查询任务及其依赖 DAG 拓扑关系
    const tasksWithDeps = this.db.prepare(`
      SELECT
        t.*,
        (SELECT GROUP_CONCAT(td.blocked_by, ', ') FROM task_dependencies td WHERE td.task_id = t.id) as blocked_by_list,
        (SELECT GROUP_CONCAT(td2.task_id, ', ') FROM task_dependencies td2 WHERE td2.blocked_by = t.id) as blocks_list
      FROM tasks t
      ORDER BY t.rowid ASC
    `).all();

    const lines = [
      '# 战场全局态势看板 (Battlefield Blackboard)',
      `> 自动同步时间: ${new Date().toISOString()} | 存储底座: SQLite (graph.db)`,
      '',
      '## 1. 资产与端口利用进度 (Asset Graph)',
    ];

    if (assets.length === 0) {
      lines.push('*暂未探测到明确资产与端口*');
    } else {
      lines.push('| 端点 (Host:Port) | 协议/服务 | Banner 指纹 | 当前状态 | 标签 |');
      lines.push('| :--- | :--- | :--- | :--- | :--- |');
      for (const a of assets) {
        lines.push(`| \`${a.id}\` | ${a.protocol}/${a.service || 'unknown'} | ${a.banner || '-'} | **${a.state}** | ${a.tags || '-'} |`);
      }

      if (endpoints.length > 0) {
        lines.push('');
        lines.push('### 1.1 已探明 Web 端点与能力面');
        for (const ep of endpoints) {
          const evRef = ep.sample_evidence_id ? ` (实证: \`${ep.sample_evidence_id}\`)` : '';
          lines.push(`- **\`${ep.method} ${ep.path}\`** —— [${ep.status_code || '-'}] ${ep.summary || ''}${evRef}`);
        }
      }
    }

    lines.push('');
    lines.push('## 2. 捕获凭据池 (Credentials Pool - 横向移动可用钥匙)');
    if (creds.length === 0) {
      lines.push('*当前凭据池为空*');
    } else {
      for (const c of creds) {
        const passText = c.password ? `\`${c.password}\`` : '*(empty/token)*';
        const srcText = c.source_asset_id ? ` (来源: ${c.source_asset_id})` : '';
        const patternText = c.usable_pattern ? ` [推荐利用: ${c.usable_pattern}]` : '';
        lines.push(`- **[${c.id}]** \`${c.username}\` : ${passText}${srcText}${patternText}`);
      }
    }

    const leadExchanges = this.getExchanges('LEAD');
    lines.push('');
    lines.push('## 3. 任务拓扑与因果依赖 (Exploration Graph DAG)');
    if (leadExchanges.length > 0) {
      const leadIds = leadExchanges.map((ex) => ex.id);
      lines.push(`- **[LEAD]** 主控直采实证 (${leadIds.length} 条): ${leadIds.slice(-8).map((id) => `[${id}]`).join(', ')}${leadIds.length > 8 ? ' ...' : ''}`);
    }
    if (tasksWithDeps.length === 0 && leadExchanges.length === 0) {
      lines.push('*当前暂无已登记任务*');
    } else {
      for (const t of tasksWithDeps) {
        lines.push(this._formatTaskLine(t));
      }
    }

    lines.push('');
    lines.push('## 4. 已确认实战战果 (Confirmed Findings)');
    if (findings.length === 0) {
      lines.push('*暂无已确认战果*');
    } else {
      for (const f of findings) {
        const verStatus = f.verified ? '✅ 已复核 (Verified)' : '⏳ 待复核';
        const pocText = f.reproduction_command ? ` | PoC: \`${f.reproduction_command}\`` : '';
        lines.push(`- **[${f.id}]** [${f.severity || 'HIGH'}] **${f.vuln_title}** (实证: \`[${f.evidence_id}]\`)${pocText} —— ${verStatus}`);
      }
    }

    const scripts = this.getScripts();
    if (scripts.length > 0) {
      lines.push('');
      lines.push('## 5. 可复用脚本与工具 (Reusable Scripts - work/)');
      for (const s of scripts) {
        const taskTag = s.task_id ? ` [${s.task_id}]` : '';
        lines.push(`- **\`${s.name}\`**${taskTag} — ${s.purpose} | 用法: \`${s.usage}\``);
      }
    }

    const pocFiles = listWorkPocFiles(this.runDir);
    if (pocFiles.length > 0) {
      lines.push('');
      lines.push(`## 6. 当前已落盘 PoC 脚本 (work/poc_*.py，共 ${pocFiles.length} 份)`);
      lines.push(`- ${pocFiles.map((f) => `\`work/${f}\``).join('、')}`);
    }

    lines.push('');
    const content = lines.join('\n');

    if (!this.readonly) {
      const dest = targetPath || (this.runDir ? path.join(this.runDir, 'blackboard.md') : null);
      if (dest) {
        try {
          fs.writeFileSync(dest, content, 'utf8');
        } catch {}
      }
    }

    return content;
  }

  close() {
    try {
      this.db.close();
    } catch {}
  }
}

