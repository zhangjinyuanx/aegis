import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const STEP_PHASES = [
  { id: 'S1', index: 1, title: '1. 任务理解与范围检查' },
  { id: 'S2', index: 2, title: '2. 任务拆解 (Lead)' },
  { id: 'S3', index: 3, title: '3. 准入审查 (Admission)' },
  { id: 'S4', index: 4, title: '4. Worker 异步执行' },
  { id: 'S5', index: 5, title: '5. 准出验收 (Acceptance)' },
  { id: 'S6', index: 6, title: '6. 最终报告终审' },
];

export function defaultMetrics() {
  return {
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
  };
}

export function defaultSteps() {
  return STEP_PHASES.map((p) => ({ ...p, status: 'PENDING', items: [] }));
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
 * 2. Exploration & Blackboard: runs, tasks, task_dependencies, exchanges, findings, observations, hypotheses, reviews, interventions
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
        budget_rounds INTEGER DEFAULT 6,
        current_rounds INTEGER DEFAULT 0,
        claimed_evidence_id TEXT,
        claim_explanation TEXT,
        result_summary TEXT,
        guidance TEXT DEFAULT '',
        admission TEXT DEFAULT 'PENDING',
        admission_note TEXT DEFAULT '',
        acceptance TEXT DEFAULT 'PENDING',
        acceptance_note TEXT DEFAULT '',
        progress TEXT DEFAULT '',
        active_tool TEXT,
        last_activity_at INTEGER,
        output_evidence_ids_json TEXT DEFAULT '[]',
        subagent_run_id TEXT,
        async_dir TEXT,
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
        steps_json TEXT DEFAULT '[]',
        banner_alert_json TEXT,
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

      CREATE TABLE IF NOT EXISTS interventions (
        id TEXT PRIMARY KEY,
        action TEXT NOT NULL,
        target_task_id TEXT,
        message TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);

    const migrations = [
      "ALTER TABLE exchanges ADD COLUMN content TEXT NOT NULL DEFAULT '';",
      "ALTER TABLE exchanges ADD COLUMN kind TEXT DEFAULT 'tool-output';",
      "ALTER TABLE exchanges ADD COLUMN verified INTEGER DEFAULT 0;",
      "ALTER TABLE exchanges ADD COLUMN metadata_json TEXT DEFAULT '{}';",
      "ALTER TABLE tasks ADD COLUMN guidance TEXT DEFAULT '';",
      "ALTER TABLE tasks ADD COLUMN admission TEXT DEFAULT 'PENDING';",
      "ALTER TABLE tasks ADD COLUMN admission_note TEXT DEFAULT '';",
      "ALTER TABLE tasks ADD COLUMN acceptance TEXT DEFAULT 'PENDING';",
      "ALTER TABLE tasks ADD COLUMN acceptance_note TEXT DEFAULT '';",
      "ALTER TABLE tasks ADD COLUMN progress TEXT DEFAULT '';",
      "ALTER TABLE tasks ADD COLUMN active_tool TEXT;",
      "ALTER TABLE tasks ADD COLUMN last_activity_at INTEGER;",
      "ALTER TABLE tasks ADD COLUMN output_evidence_ids_json TEXT DEFAULT '[]';",
      "ALTER TABLE tasks ADD COLUMN subagent_run_id TEXT;",
      "ALTER TABLE tasks ADD COLUMN async_dir TEXT;",
      "ALTER TABLE findings ADD COLUMN role TEXT DEFAULT 'worker';",
      "ALTER TABLE findings ADD COLUMN verifier_evidence_id TEXT;",
      "ALTER TABLE findings ADD COLUMN evidence_ids_json TEXT DEFAULT '[]';",
      "ALTER TABLE findings ADD COLUMN status TEXT DEFAULT 'CONFIRMED';",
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
    steps = defaultSteps(),
    bannerAlert = null,
    distilledPlaybook = null,
    reportMarkdown = '',
    startedAt = new Date().toISOString(),
  } = {}) {
    if (!runId) return null;
    this.db.prepare(`
      INSERT OR IGNORE INTO runs (
        run_id, session_id, status, model_label, scope_json, metrics_json, steps_json,
        banner_alert_json, distilled_playbook_json, report_markdown, started_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      runId,
      sessionId,
      status,
      modelLabel,
      JSON.stringify(scope),
      JSON.stringify(metrics),
      JSON.stringify(steps),
      bannerAlert ? JSON.stringify(bannerAlert) : null,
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
      ['steps', 'steps_json', (v) => JSON.stringify(v)],
      ['bannerAlert', 'banner_alert_json', (v) => (v ? JSON.stringify(v) : null)],
      ['distilledPlaybook', 'distilled_playbook_json', (v) => (v ? JSON.stringify(v) : null)],
      ['reportMarkdown', 'report_markdown', (v) => String(v ?? '')],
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
    budgetRounds = 6,
    dependsOn = undefined,
    guidance = '',
    resultSummary = '',
    admission = 'PENDING',
    admissionNote = '',
    acceptance = 'PENDING',
    acceptanceNote = '',
    progress = '',
    activeTool = null,
    lastActivityAt = Date.now(),
    outputEvidenceIds = [],
    subagentRunId = null,
    asyncDir = null,
  }) {
    const existing = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    // 已进入 RUNNING / VERIFIED / UNVERIFIED 的历史节点严格只读，禁止通过 upsertTask 原地重写
    if (existing && ['RUNNING', 'VERIFIED', 'UNVERIFIED'].includes(existing.status)) {
      return this.getTask(id);
    }

    const subj = title || subject || existing?.subject || id;
    const nextRole = role || existing?.role || 'worker';
    let initStatus = status === 'WAITING' ? 'WAITING_DEPS' : status;
    if (!initStatus) {
      if (existing) {
        initStatus = existing.status;
      } else {
        initStatus = (Array.isArray(dependsOn) && dependsOn.length > 0) ? 'WAITING_DEPS' : 'READY';
      }
    }
    const nextProgress = progress || (initStatus === 'UNVERIFIED'
      ? '✗ 主控已废止'
      : (existing?.progress || (initStatus === 'READY' ? '就绪待派发' : '等待前序任务')));
    const nextSummary = resultSummary || (initStatus === 'UNVERIFIED' ? (guidance || '主控废止/改道') : (existing?.result_summary || ''));

    this.db.prepare(`
      INSERT INTO tasks (
        id, subject, role, target_asset_id, status, budget_rounds,
        guidance, result_summary, admission, admission_note, acceptance, acceptance_note,
        progress, active_tool, last_activity_at, output_evidence_ids_json,
        subagent_run_id, async_dir
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        subject = excluded.subject,
        role = excluded.role,
        target_asset_id = COALESCE(excluded.target_asset_id, tasks.target_asset_id),
        status = excluded.status,
        guidance = COALESCE(NULLIF(excluded.guidance, ''), tasks.guidance),
        result_summary = COALESCE(NULLIF(excluded.result_summary, ''), tasks.result_summary),
        progress = COALESCE(NULLIF(excluded.progress, ''), tasks.progress),
        active_tool = COALESCE(excluded.active_tool, tasks.active_tool),
        last_activity_at = COALESCE(excluded.last_activity_at, tasks.last_activity_at),
        updated_at = CURRENT_TIMESTAMP;
    `).run(
      id,
      subj,
      nextRole,
      targetAssetId,
      initStatus,
      budgetRounds,
      guidance,
      nextSummary,
      admission,
      admissionNote,
      acceptance,
      acceptanceNote,
      nextProgress,
      activeTool,
      lastActivityAt,
      JSON.stringify(outputEvidenceIds || []),
      subagentRunId,
      asyncDir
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
    const nextStatus = patch.status === 'WAITING' ? 'WAITING_DEPS' : patch.status;
    const fields = [
      ['title', 'subject', (v) => v],
      ['subject', 'subject', (v) => v],
      ['role', 'role', (v) => v],
      ['targetAssetId', 'target_asset_id', (v) => v],
      ['guidance', 'guidance', (v) => v],
      ['admission', 'admission', (v) => v],
      ['admissionNote', 'admission_note', (v) => v],
      ['acceptance', 'acceptance', (v) => v],
      ['acceptanceNote', 'acceptance_note', (v) => v],
      ['progress', 'progress', (v) => v],
      ['activeTool', 'active_tool', (v) => v],
      ['stopReason', 'stop_reason', (v) => v],
      ['claimedEvidenceId', 'claimed_evidence_id', (v) => v],
      ['claimExplanation', 'claim_explanation', (v) => v],
      ['resultSummary', 'result_summary', (v) => v],
      ['outputEvidenceIds', 'output_evidence_ids_json', (v) => JSON.stringify(v || [])],
      ['subagentRunId', 'subagent_run_id', (v) => v],
      ['asyncDir', 'async_dir', (v) => v],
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
    if ('status' in patch || 'claimedEvidenceId' in patch || 'acceptance' in patch || 'admission' in patch || 'title' in patch) {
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
   * 标记任务完成，并利用 SQL 级联自动解算后续任务
   */
  completeTask(taskId, { resultSummary = '', status = 'VERIFIED', stopReason = 'COMPLETED', claimedEvidenceId = null, claimExplanation = null } = {}) {
    this.db.prepare(`
      UPDATE tasks
      SET status = ?,
          stop_reason = ?,
          result_summary = ?,
          claimed_evidence_id = COALESCE(?, claimed_evidence_id),
          claim_explanation = COALESCE(?, claim_explanation),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?;
    `).run(status, stopReason, resultSummary, claimedEvidenceId, claimExplanation, taskId);

    // 核心：仅 VERIFIED 自动解除下游依赖锁
    if (status === 'VERIFIED') this._resolveDependencies();
    this.compileBlackboardMarkdown();
    return this.getTask(taskId);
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

  updateHypothesis(hypId, patch = {}) {
    const existing = this.db.prepare('SELECT * FROM hypotheses WHERE id = ?').get(hypId);
    if (!existing) return null;
    const sets = [];
    const vals = [];
    if ('text' in patch) { sets.push('text = ?'); vals.push(patch.text); }
    if ('confidence' in patch) { sets.push('confidence = ?'); vals.push(patch.confidence); }
    if ('status' in patch) { sets.push('status = ?'); vals.push(patch.status); }
    if ('targetTaskId' in patch) { sets.push('target_task_id = ?'); vals.push(patch.targetTaskId); }
    if ('evidenceIds' in patch) { sets.push('evidence_ids_json = ?'); vals.push(JSON.stringify(patch.evidenceIds || [])); }
    if (sets.length > 0) {
      vals.push(hypId);
      this.db.prepare(`UPDATE hypotheses SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
    }
    return this._rowToHyp(this.db.prepare('SELECT * FROM hypotheses WHERE id = ?').get(hypId));
  }

  addReview({ stage = 'ACCEPTANCE', taskId = null, targetRef = '', verdict = 'PASS', reason = '', evidenceIds = [], content = '' }) {
    const count = this.db.prepare('SELECT COUNT(*) as cnt FROM reviews').get().cnt;
    const id = `R${count + 1}`;
    this.db.prepare('INSERT INTO reviews (id, stage, task_id, target_ref, verdict, reason, content, evidence_ids_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, stage, taskId, targetRef, verdict, reason, content, JSON.stringify(evidenceIds || []));
    return this._rowToReview(this.db.prepare('SELECT * FROM reviews WHERE id = ?').get(id));
  }

  recordIntervention({ action, targetTaskId = null, message = '' }) {
    const count = this.db.prepare('SELECT COUNT(*) as cnt FROM interventions').get().cnt;
    const id = `INT-${count + 1}`;
    this.db.prepare('INSERT INTO interventions (id, action, target_task_id, message) VALUES (?, ?, ?, ?)')
      .run(id, action, targetTaskId, message);
    return this._rowToIntervention(this.db.prepare('SELECT * FROM interventions WHERE id = ?').get(id));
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
      admission: row.admission || 'PENDING',
      admissionNote: row.admission_note || '',
      acceptance: row.acceptance || 'PENDING',
      acceptanceNote: row.acceptance_note || '',
      progress: row.progress || '',
      activeTool: row.active_tool || null,
      lastActivityAt: row.last_activity_at || Date.now(),
      budgetRounds: row.budget_rounds ?? 6,
      currentRounds: row.current_rounds ?? 0,
      claimedEvidenceId: row.claimed_evidence_id || null,
      claimExplanation: row.claim_explanation || null,
      resultSummary: row.result_summary || '',
      outputEvidenceIds: safeJsonParse(row.output_evidence_ids_json, []),
      subagentRunId: row.subagent_run_id || null,
      asyncDir: row.async_dir || null,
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

  _rowToIntervention(i) {
    return {
      id: i.id,
      action: i.action,
      targetTaskId: i.target_task_id || null,
      message: i.message || '',
      createdAt: i.created_at,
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
    const steps = safeJsonParse(runRow?.steps_json, null) || defaultSteps();
    const distilledPlaybook = safeJsonParse(runRow?.distilled_playbook_json, null);

    return {
      runId,
      sessionId: runRow?.session_id || null,
      runDir: this.runDir,
      startedAt: runRow?.started_at || now,
      updatedAt: runRow?.updated_at || now,
      status: runRow?.status || 'IDLE',
      modelLabel: runRow?.model_label || 'deepseek/deepseek-flash (thinking: low)',
      scope,
      metrics,
      steps,
      tasks: this.getTasks(),
      blackboard: {
        evidence: this.getExchanges().map((ex) => this._rowToEvidence(ex)),
        observations: this.db.prepare('SELECT * FROM observations ORDER BY rowid ASC').all().map((o) => this._rowToObs(o)),
        hypotheses: this.db.prepare('SELECT * FROM hypotheses ORDER BY rowid ASC').all().map((h) => this._rowToHyp(h)),
        findings: this.getFindings().map((f) => this._rowToFinding(f)),
        reviews: this.db.prepare('SELECT * FROM reviews ORDER BY rowid ASC').all().map((r) => this._rowToReview(r)),
        interventions: this.db.prepare('SELECT * FROM interventions ORDER BY rowid ASC').all().map((i) => this._rowToIntervention(i)),
        ...(distilledPlaybook ? { distilledPlaybook } : {}),
      },
      bannerAlert: safeJsonParse(runRow?.banner_alert_json, null),
      reportMarkdown: runRow?.report_markdown || '',
    };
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

  /**
   * 编译只读 Markdown 态势黑板 (专供 LLM 和人类查看，零 Token 损耗)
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
      lines.push(`- **[LEAD]** (lead) 主控自跑先期/中场直采实证 —— 共 ${leadIds.length} 条 (${leadIds.slice(-8).map((id) => `[${id}]`).join(', ')}${leadIds.length > 8 ? ' ...可用 aegis_read_evidence({ id: "LEAD" }) 翻页' : ''})`);
    }
    if (tasksWithDeps.length === 0 && leadExchanges.length === 0) {
      lines.push('*当前暂无已登记任务*');
    } else {
      for (const t of tasksWithDeps) {
        const targetText = t.target_asset_id ? ` -> ${t.target_asset_id}` : '';
        const statusTag = t.status;
        let line = `- **[${t.id}]** (${t.role}) ${t.subject}${targetText} —— **[${statusTag}]**`;

        if (t.claimed_evidence_id) {
          line += ` (实证认领: [${t.claimed_evidence_id}]${t.claim_explanation ? ` - ${t.claim_explanation}` : ''})`;
        } else {
          // 提取已交付的 E# 实证编号
          const evMatches = t.result_summary ? (t.result_summary.match(/E\d+/g) || []) : [];
          const uniqueEvs = [...new Set(evMatches)];
          if (uniqueEvs.length > 0) {
            line += ` (实证: ${uniqueEvs.slice(0, 5).join(', ')}${uniqueEvs.length > 5 ? '...' : ''})`;
          }
        }

        lines.push(line);

        // 拓扑依赖展示
        if (t.blocked_by_list && t.status === 'WAITING_DEPS') {
          lines.push(`  └── ⏸ 前置依赖: **[${t.blocked_by_list}]** (等待解锁)`);
        }
        if (t.blocks_list && t.status !== 'VERIFIED') {
          lines.push(`  └── 🔒 阻塞下游: **[${t.blocks_list}]**`);
        }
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
        if (f.explanation) {
          lines.push(`  > 说明: ${f.explanation}`);
        }
      }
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

