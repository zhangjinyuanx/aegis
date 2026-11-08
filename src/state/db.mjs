import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Aegis 双图驱动 SQLite 引擎 (对标 ARTEX 核心双图逻辑)
 * 1. Global Asset Graph: assets, credentials, asset_edges
 * 2. Task Exploration Graph: tasks, task_dependencies, findings
 * 3. 确定性只读态势投影: blackboard.md
 */
export class AegisGraphDB {
  constructor(dbPath, { runDir = null } = {}) {
    this.dbPath = dbPath;
    this.runDir = runDir || (dbPath !== ':memory:' ? path.dirname(dbPath) : null);
    this.db = new DatabaseSync(dbPath);

    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.db.exec('PRAGMA foreign_keys = ON;');

    this._initSchema();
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

      -- 物理命令与流量交换索引 (对标 ARTEX exchanges 结构)
      CREATE TABLE IF NOT EXISTS exchanges (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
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
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_exchanges_task ON exchanges(task_id);

      -- 2. 任务探索图表
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        subject TEXT NOT NULL,
        role TEXT NOT NULL,
        target_asset_id TEXT,
        status TEXT DEFAULT 'WAITING',
        budget_rounds INTEGER DEFAULT 6,
        current_rounds INTEGER DEFAULT 0,
        claimed_evidence_id TEXT,
        claim_explanation TEXT,
        result_summary TEXT,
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
        vuln_title TEXT NOT NULL,
        severity TEXT DEFAULT 'HIGH',
        evidence_id TEXT NOT NULL,
        explanation TEXT,
        verified INTEGER DEFAULT 0,
        reproduction_command TEXT,
        oracle_assert TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);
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
  upsertTask({ id, subject, role, targetAssetId = null, status = null, budgetRounds = 6, dependsOn = [] }) {
    const existing = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    
    // 若未显式传入状态：无依赖则 READY，有依赖则 WAITING
    let initStatus = status;
    if (!initStatus) {
      if (existing) {
        initStatus = existing.status;
      } else {
        initStatus = (!dependsOn || dependsOn.length === 0) ? 'READY' : 'WAITING';
      }
    }

    const taskStmt = this.db.prepare(`
      INSERT INTO tasks (id, subject, role, target_asset_id, status, budget_rounds)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        subject = excluded.subject,
        role = excluded.role,
        target_asset_id = COALESCE(excluded.target_asset_id, tasks.target_asset_id),
        status = COALESCE(excluded.status, tasks.status),
        updated_at = CURRENT_TIMESTAMP;
    `);
    taskStmt.run(id, subject, role, targetAssetId, initStatus, budgetRounds);

    if (Array.isArray(dependsOn) && dependsOn.length > 0) {
      const depStmt = this.db.prepare(`
        INSERT OR IGNORE INTO task_dependencies (task_id, blocked_by)
        VALUES (?, ?);
      `);
      for (const parentId of dependsOn) {
        depStmt.run(id, parentId);
      }
    }

    // 自动解算一次当前是否已满足就绪条件
    this._resolveDependencies();
    this.compileBlackboardMarkdown();

    return this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  }

  /**
   * 标记任务完成，并利用 SQL 级联自动解算后续任务
   */
  completeTask(taskId, { resultSummary = '', status = 'DONE', claimedEvidenceId = null, claimExplanation = null } = {}) {
    this.db.prepare(`
      UPDATE tasks
      SET status = ?,
          result_summary = ?,
          claimed_evidence_id = COALESCE(?, claimed_evidence_id),
          claim_explanation = COALESCE(?, claim_explanation),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?;
    `).run(status, resultSummary, claimedEvidenceId, claimExplanation, taskId);

    // 核心：SQL 自动解除依赖锁
    this._resolveDependencies();
    this.compileBlackboardMarkdown();

    return this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  }

  /**
   * 解算任务依赖：当所有 parent 任务均为 DONE 或 COMPLETED 时，将 WAITING 任务提升为 READY
   */
  _resolveDependencies() {
    this.db.exec(`
      UPDATE tasks
      SET status = 'READY', updated_at = CURRENT_TIMESTAMP
      WHERE status = 'WAITING'
        AND id NOT IN (
          SELECT td.task_id
          FROM task_dependencies td
          JOIN tasks parent ON td.blocked_by = parent.id
          WHERE parent.status NOT IN ('DONE', 'COMPLETED')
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
   * 记录底层物理命令与流量交换索引 (对标 ARTEX exchanges)
   */
  recordExchange({ id = null, taskId = null, role = 'worker', tool, command = '', filePath = '', byteSize = 0, method = null, urlPath = null, statusCode = null, summary = '' }) {
    if (id != null) {
      const stmt = this.db.prepare(`
        INSERT INTO exchanges (id, task_id, role, tool, command, file_path, byte_size, method, url_path, status_code, summary)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          byte_size = excluded.byte_size,
          summary = excluded.summary;
      `);
      stmt.run(id, taskId, role, tool, command, filePath, byteSize, method, urlPath, statusCode, summary);
      return this.db.prepare('SELECT * FROM exchanges WHERE id = ?').get(id);
    } else {
      const stmt = this.db.prepare(`
        INSERT INTO exchanges (task_id, role, tool, command, file_path, byte_size, method, url_path, status_code, summary)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
      `);
      const info = stmt.run(taskId, role, tool, command, filePath, byteSize, method, urlPath, statusCode, summary);
      return this.db.prepare('SELECT * FROM exchanges WHERE id = ?').get(info.lastInsertRowid);
    }
  }

  /**
   * 记录战果发现
   */
  recordFinding({ id = null, taskId = null, assetId = null, endpointId = null, vulnTitle, severity = 'HIGH', evidenceId, explanation = '', verified = 1, reproductionCommand = '', oracleAssert = '' }) {
    if (!id) {
      const count = this.db.prepare('SELECT COUNT(*) as cnt FROM findings').get().cnt;
      id = `F${count + 1}`;
    }

    this.db.prepare(`
      INSERT INTO findings (id, task_id, asset_id, endpoint_id, vuln_title, severity, evidence_id, explanation, verified, reproduction_command, oracle_assert)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        severity = excluded.severity,
        explanation = COALESCE(excluded.explanation, findings.explanation),
        verified = excluded.verified,
        reproduction_command = COALESCE(excluded.reproduction_command, findings.reproduction_command);
    `).run(id, taskId, assetId, endpointId, vulnTitle, severity, evidenceId, explanation, verified ? 1 : 0, reproductionCommand, oracleAssert);

    const finding = this.db.prepare('SELECT * FROM findings WHERE id = ?').get(id);
    this.compileBlackboardMarkdown();
    return finding;
  }

  getAssets() {
    return this.db.prepare('SELECT * FROM assets ORDER BY id ASC').all();
  }

  getCredentials() {
    return this.db.prepare('SELECT * FROM credentials ORDER BY id ASC').all();
  }

  getTasks() {
    return this.db.prepare(`
      SELECT
        id, subject, role, target_asset_id as targetAssetId,
        status, budget_rounds as budgetRounds, current_rounds as currentRounds,
        claimed_evidence_id as claimedEvidenceId, claim_explanation as claimExplanation,
        result_summary as resultSummary, created_at, updated_at
      FROM tasks
      ORDER BY id ASC
    `).all();
  }

  getFindings() {
    return this.db.prepare('SELECT * FROM findings ORDER BY id ASC').all();
  }

  getEndpoints(assetId = null) {
    if (assetId) {
      return this.db.prepare('SELECT * FROM asset_endpoints WHERE asset_id = ? ORDER BY path ASC').all(assetId);
    }
    return this.db.prepare('SELECT * FROM asset_endpoints ORDER BY path ASC').all();
  }

  getExchanges(taskId = null) {
    if (taskId) {
      return this.db.prepare('SELECT * FROM exchanges WHERE task_id = ? ORDER BY id ASC').all(taskId);
    }
    return this.db.prepare('SELECT * FROM exchanges ORDER BY id ASC').all();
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
      ORDER BY t.id ASC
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

    lines.push('');
    lines.push('## 3. 任务拓扑与因果依赖 (Exploration Graph DAG)');
    if (tasksWithDeps.length === 0) {
      lines.push('*当前暂无已登记任务*');
    } else {
      for (const t of tasksWithDeps) {
        const targetText = t.target_asset_id ? ` -> ${t.target_asset_id}` : '';
        let line = `- **[${t.id}]** (${t.role}) ${t.subject}${targetText} —— **[${t.status}]**`;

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
        if (t.blocked_by_list) {
          lines.push(`  └── ⏸ 前置依赖: **[${t.blocked_by_list}]** (等待解锁)`);
        }
        if (t.blocks_list && t.status !== 'DONE' && t.status !== 'COMPLETED') {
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
        lines.push(`- **[${f.id}]** [${f.severity || 'HIGH'}] **${f.vuln_title}** (实证原件: \`evidence/${f.evidence_id}.log\`)${pocText} —— ${verStatus}`);
        if (f.explanation) {
          lines.push(`  > 说明: ${f.explanation}`);
        }
      }
    }

    lines.push('');
    const content = lines.join('\n');

    const dest = targetPath || (this.runDir ? path.join(this.runDir, 'blackboard.md') : null);
    if (dest) {
      try {
        fs.writeFileSync(dest, content, 'utf8');
      } catch {}
    }

    return content;
  }

  close() {
    try {
      this.db.close();
    } catch {}
  }
}

