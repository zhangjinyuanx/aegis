# 基于 ARTEX 源码架构的 Aegis 证据与双图状态机全面重构实施方案

> **权威对标依据**：参考本地已解压的业界标杆开源项目 **ARTEX (`references/ARTEX/`)** 核心实现：
> - 数据库结构：[`references/ARTEX/db/schema.sql`](file:///home/jinyuan/aegis/references/ARTEX/db/schema.sql)（双图解耦与锚点绑定）；
> - 流量与证据抓取：[`references/ARTEX/traffic/traffic.go`](file:///home/jinyuan/aegis/references/ARTEX/traffic/traffic.go)（冷数据物理存证与 SQLite 索引索引）；
> - 漏洞战果与图联动：`exploration_nodes`、`exploration_edges`、`exploration_anchors`、`findings`。

---

## 一、系统总体架构与数据流图 (Architecture Mermaid)

```mermaid
flowchart TD
    subgraph TargetEnv ["测试目标与终端交互 (Target Environment)"]
        TargetHost["Web / API 靶机目标\n(http://<target>:<port>)"]
        WorkerBash["工兵终端命令行\n(bash: curl, nmap, ffuf, etc.)"]
    end

    subgraph TrafficLayer ["底层证据与流量存储层 (Raw Evidence Storage)"]
        RawLogDir["物理原件池 (只写冷数据)\nruns/<runId>/evidence/E#.log"]
        TrafficIndex[("证据与流量索引表 (exchanges)\nSQLite: id, method, url, status, bytes, path")]
    end

    subgraph StateGraph ["双图认知状态机引擎 (Dual-Graph State Engine)"]
        subgraph AssetGraph ["1. 全局资产图 (Asset Graph)"]
            AssetsTab[("assets 表\n(id, host, port, protocol, service, banner, state)")]
            EndpointsTab[("asset_endpoints 表\n(id, asset_id, method, path, status, sample_evidence_id)")]
        end

        subgraph ExplorationGraph ["2. 动态探索图 (Exploration Graph DAG)"]
            TasksTab[("tasks 表 (Intents)\n(id, subject, role, status, claimed_evidence_id, explanation)")]
            TaskDepsTab[("task_dependencies 表\n(task_id, blocked_by)")]
            FindingsTab[("findings 表 (战果事实)\n(id, task_id, asset_id, endpoint_id, title, severity, evidence_id, explanation, oracle_cmd)")]
        end
    end

    subgraph Coordination ["调度与呈现层 (Orchestrator & Projection)"]
        BlackboardProj["态势大盘投影 blackboard.md\n(因果树 DAG + 端点能力面 + 凭据池 + 战果)"]
        LeadAgent["Lead 规划大脑\n(aegis_plan_tasks / 增量扩图)"]
        Scheduler["波次派发心脏 (Wave Dispatcher)\n(SQL 级联解算 WAITING -> READY -> 并发执行)"]
        FinalReport["终审安全报告 report.md\n(S6 收官阶段统一落盘)"]
    end

    %% 交互时序流
    WorkerBash -->|"1. 执行工具命令"| TargetHost
    WorkerBash -.->|"2. 旁路自动捕获"| RawLogDir
    RawLogDir -->|"3. 建立结构化索引"| TrafficIndex

    WorkerBash -->|"4. 提交法定完成 (aegis_complete_task)"| TasksTab
    TasksTab -->|"绑定认领证据与说明"| TrafficIndex
    TasksTab -.->|"若发现漏洞，登记战果"| FindingsTab

    FindingsTab -->|"锚定资产端点"| EndpointsTab
    EndpointsTab -->|"归属主机资产"| AssetsTab

    TasksTab -->|"触发依赖解算"| TaskDepsTab
    TaskDepsTab -->|"解算完成"| Scheduler
    
    StateGraph -->|"双图只读投影"| BlackboardProj
    BlackboardProj -->|"态势感知"| LeadAgent
    LeadAgent -->|"规划新任务节点"| TasksTab
    Scheduler -->|"派发就绪工兵"| WorkerBash
    LeadAgent -->|"演练闭环终审"| FinalReport
```

---

## 二、SQLite 双图与证据数据库完整 SQL 规约 (`src/state/db.mjs`)

对标 ARTEX 的 `db/schema.sql`，将 Aegis 运行底座升级为**双图解耦、带语义证据关联的完整 Schema**：

```sql
-- =====================================================================
-- 1. 资产图 (Asset Graph)：主机、端口与已验证端点树
-- =====================================================================

-- 主机与根网络服务资产
CREATE TABLE IF NOT EXISTS assets (
  id              TEXT PRIMARY KEY,              -- '127.0.0.1:45137'
  host            TEXT NOT NULL,                 -- '127.0.0.1'
  port            INTEGER,                       -- 45137
  protocol        TEXT DEFAULT 'tcp',            -- 'tcp' / 'udp'
  service         TEXT,                          -- 'http', 'ssh'
  banner          TEXT,                          -- 服务版本指纹
  state           TEXT DEFAULT 'DISCOVERED',     -- 'DISCOVERED', 'TESTING', 'COMPROMISED'
  tags            TEXT DEFAULT '',               -- 'web,api,nodejs'
  created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 资产下辖的具体 Web/API 端点能力面 (对标 ARTEX asset_type='endpoint')
CREATE TABLE IF NOT EXISTS asset_endpoints (
  id                  TEXT PRIMARY KEY,          -- 'EP1', 'EP2'
  asset_id            TEXT NOT NULL,             -- 外键关联 assets(id)
  method              TEXT NOT NULL DEFAULT 'GET',-- 'GET', 'POST', 'ALL'
  path                TEXT NOT NULL,             -- '/health', '/api/records'
  status_code         INTEGER,                   -- 200, 404, 403
  content_type        TEXT,                      -- 'application/json'
  summary             TEXT,                      -- 接口用途说明
  sample_evidence_id  TEXT,                      -- 首次发现该端点的物理证据编号 (如 'E24')
  created_at          DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(asset_id) REFERENCES assets(id) ON DELETE CASCADE,
  UNIQUE(asset_id, method, path)
);

-- 凭据钥匙池 (横向移动与提权可用钥匙)
CREATE TABLE IF NOT EXISTS credentials (
  id              TEXT PRIMARY KEY,              -- 'CRED-1'
  username        TEXT NOT NULL,                 -- 'admin'
  password        TEXT,                          -- 'secret123'
  credential_type TEXT DEFAULT 'PASSWORD',       -- 'PASSWORD', 'TOKEN', 'COOKIE', 'KEY'
  source_asset_id TEXT,                          -- 来源资产 (外键 assets.id)
  usable_pattern  TEXT,                          -- 推荐使用方式 (如 'Authorization: Bearer <token>')
  status          TEXT DEFAULT 'VALID',          -- 'VALID', 'EXPIRED'
  created_at      DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- =====================================================================
-- 2. 证据与流量索引层 (Traffic & Evidence Index)
-- =====================================================================

-- 物理命令与流量交换索引 (对标 ARTEX exchanges 结构)
CREATE TABLE IF NOT EXISTS exchanges (
  id              TEXT PRIMARY KEY,              -- 'E1', 'E2'
  task_id         TEXT,                          -- 归属子任务
  role            TEXT DEFAULT 'worker',         -- 产生角色
  tool            TEXT NOT NULL,                 -- 'bash', 'curl', 'nmap'
  command         TEXT,                          -- 完整执行的命令行
  file_path       TEXT NOT NULL,                 -- 磁盘物理原件相对路径 (runs/<runId>/evidence/E1-bash.log)
  byte_size       INTEGER DEFAULT 0,             -- 文件物理字节大小
  method          TEXT,                          -- 提取到的 HTTP 方法 (GET/POST)
  url_path        TEXT,                          -- 提取到的目标路径 (/health)
  status_code     INTEGER,                       -- 响应状态码 (200, 404)
  summary         TEXT,                          -- 命令与结果摘要
  created_at      DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_exchanges_task ON exchanges(task_id);

-- =====================================================================
-- 3. 探索图 (Exploration Graph)：任务拓扑、因果依赖与战果
-- =====================================================================

-- 任务节点 (对标 ARTEX exploration_nodes kind='intent')
CREATE TABLE IF NOT EXISTS tasks (
  id                  TEXT PRIMARY KEY,          -- 'T1', 'T2'
  subject             TEXT NOT NULL,             -- 任务意图标题
  role                TEXT NOT NULL,             -- 'worker', 'verifier'
  target_asset_id     TEXT,                      -- 攻坚目标资产
  status              TEXT DEFAULT 'WAITING',    -- 'WAITING', 'READY', 'RUNNING', 'DONE', 'REJECTED'
  budget_rounds       INTEGER DEFAULT 6,         -- 交互轮次上限
  current_rounds      INTEGER DEFAULT 0,         -- 已执行轮次
  claimed_evidence_id TEXT,                      -- 工兵显式认领的核心实证编号 (如 'E99')
  claim_explanation   TEXT,                      -- 工兵对该证据的语义解释与战果主张
  result_summary      TEXT,                      -- 准出结论摘要
  created_at          DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 任务 DAG 因果依赖关系表
CREATE TABLE IF NOT EXISTS task_dependencies (
  task_id         TEXT NOT NULL,                 -- 下游任务
  blocked_by      TEXT NOT NULL,                 -- 上游前置任务
  PRIMARY KEY (task_id, blocked_by),
  FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  FOREIGN KEY(blocked_by) REFERENCES tasks(id) ON DELETE CASCADE
);

-- 确认漏洞战果事实 (对标 ARTEX findings 与 proves 边)
CREATE TABLE IF NOT EXISTS findings (
  id                    TEXT PRIMARY KEY,        -- 'F1', 'F2'
  task_id               TEXT,                    -- 来源任务 (derived_from)
  asset_id              TEXT,                    -- 归属主机资产 (anchors)
  endpoint_id           TEXT,                    -- 归属端点 (anchors)
  vuln_title            TEXT NOT NULL,           -- 漏洞分类标题 (如 '越权查看他人订单 (IDOR)')
  severity              TEXT DEFAULT 'HIGH',     -- 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'
  evidence_id           TEXT NOT NULL,           -- 证明该漏洞的核心实证 (proves: E#)
  explanation           TEXT NOT NULL,           -- 漏洞成因、危害与复现关键数据说明
  reproduction_command  TEXT,                    -- 确定性复现命令行 (PoC/Oracle)
  verified              INTEGER DEFAULT 1,       -- 复核状态 (0: 待核, 1: 已核实)
  created_at            DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE SET NULL,
  FOREIGN KEY(asset_id) REFERENCES assets(id) ON DELETE SET NULL,
  FOREIGN KEY(evidence_id) REFERENCES exchanges(id) ON DELETE RESTRICT
);
```

---

## 三、双图态势看板编译算法代码 (`src/state/db.mjs`)

将 SQLite 底层双图编译为对标 ARTEX 态势面板的只读 Markdown 看板：

```javascript
compileBlackboardMarkdown(targetPath = null) {
  const assets = this.getAssets();
  const endpoints = this.db.prepare('SELECT * FROM asset_endpoints ORDER BY path ASC').all();
  const creds = this.getCredentials();
  const findings = this.db.prepare('SELECT * FROM findings ORDER BY id ASC').all();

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
    '## 1. 资产与端点拓扑 (Asset Graph)',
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
        line += ` (核心实证: **${t.claimed_evidence_id}**${t.claim_explanation ? ` - ${t.claim_explanation}` : ''})`;
      }
      lines.push(line);

      // 拓扑因果展示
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
      const pocText = f.reproduction_command ? ` | PoC: \`${f.reproduction_command}\`` : '';
      lines.push(`- **[${f.id}]** [${f.severity}] **${f.vuln_title}** (实证原件: \`${f.evidence_id}\`)${pocText}`);
      if (f.explanation) {
        lines.push(`  > 说明: ${f.explanation}`);
      }
    }
  }

  lines.push('');
  const content = lines.join('\n');
  const dest = targetPath || (this.runDir ? path.join(this.runDir, 'blackboard.md') : null);
  if (dest) {
    try { fs.writeFileSync(dest, content, 'utf8'); } catch {}
  }
  return content;
}
```

---

## 四、工兵唯一交付工具接口实现代码 (`plugins/aegis-orchestrator/tools/handlers.mjs`)

工兵完成任务时，调用 `aegis_complete_task`，必须把**“证据说明、端点资产、认领证据与战果”**显式结构化固化至双图中：

```javascript
async aegis_complete_task(args = {}) {
  const taskId = String(args.taskId || '').trim();
  const evidenceId = String(args.evidenceId || '').trim();       // 工兵认领的核心证据编号
  const explanation = String(args.explanation || args.summary || '').trim(); // 证据说明与结论
  const discoveredEndpoints = Array.isArray(args.discoveredEndpoints) ? args.discoveredEndpoints : [];

  const store = runtime.store;
  const db = store.graphDB;
  const task = store.getTask(taskId);
  if (!task) return { ok: false, reason: `未找到任务 ${taskId}` };

  // 1. 实质性活动校验 (Activity Check)：检查该任务是否有执行过工具命令
  const producedIds = task.outputEvidenceIds || [];
  if (producedIds.length === 0) {
    return { ok: false, taskId, verdict: 'REJECT', reason: '工兵未执行任何工具命令，拒绝空头交付' };
  }

  // 2. 将工兵亲手认领的证据及说明，原子回写进 tasks 表
  const validClaimId = (evidenceId && producedIds.includes(evidenceId)) ? evidenceId : producedIds[producedIds.length - 1];
  db.db.prepare(`
    UPDATE tasks
    SET claimed_evidence_id = ?, claim_explanation = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?;
  `).run(validClaimId, explanation, taskId);

  // 3. 沉淀已探明的端点资产 (Asset Endpoints)
  for (const ep of discoveredEndpoints) {
    if (ep.path) {
      db.recordEndpoint({
        assetId: task.targetAssetId || store.state.scope?.targetUrl || '127.0.0.1',
        method: (ep.method || 'GET').toUpperCase(),
        path: ep.path,
        statusCode: ep.statusCode || 200,
        summary: ep.summary || '',
        sampleEvidenceId: validClaimId,
      });
    }
  }

  // 4. 若确认出漏洞，结构化登记战果 (Finding)
  if (args.findingTitle) {
    db.recordFinding({
      taskId,
      assetId: task.targetAssetId || '127.0.0.1',
      vulnTitle: String(args.findingTitle),
      severity: String(args.severity || 'HIGH').toUpperCase(),
      evidenceId: validClaimId,
      explanation,
      reproductionCommand: args.reproductionCommand || '',
      verified: 1,
    });
  }

  // 5. 调用 SQL 级联完成任务并解锁下游就绪任务
  db.completeTask(taskId, {
    status: 'DONE',
    resultSummary: `已交付实证 [${validClaimId}]: ${explanation}`,
  });
  store.syncAllTasksFromGraph();

  return {
    ok: true,
    taskId,
    verdict: 'DONE',
    claimedEvidenceId: validClaimId,
    unlockedReadyTasks: store.state.tasks.filter((t) => t.status === 'READY').map((t) => t.id),
  };
}
```

---

## 五、实施路径与工程落地细则

| 步骤 | 改造文件 | 具体改动内容 | 验证依据 |
| :--- | :--- | :--- | :--- |
| **步骤 1** | `src/state/db.mjs` | 1. 扩充 `_initSchema`：增加 `asset_endpoints`、`exchanges` 表；在 `tasks` 表增加 `claimed_evidence_id`、`claim_explanation` 列；<br/>2. 升级 `compileBlackboardMarkdown` 投影引擎。 | 执行 `node --test tests/graph-db.test.mjs`，断言新字段写入与黑板投影输出。 |
| **步骤 2** | `plugins/aegis-orchestrator/index.mjs` | 在 `tools/post-execute` 自动存证钩子中，不仅存 `E#.log` 文件，同时同步执行 `INSERT INTO exchanges (...)` 写入结构化索引。 | 验证命令执行后 `exchanges` 表存在完整的命令行、路径与大小记录。 |
| **步骤 3** | `plugins/aegis-orchestrator/tools/handlers.mjs` | 重构 `aegis_complete_task` 工具，支持接收 `evidenceId`、`explanation`、`discoveredEndpoints`，固化图节点并触发 SQL 级联解锁。 | 编写单元测试验证认领证据写入 `tasks` 并在看板中打印。 |
| **步骤 4** | `plugins/aegis-orchestrator/prompts/roles/worker.md` | 更新工兵系统提示词：明确要求工兵在调用 `aegis_complete_task` 时，填写 `evidenceId`（从回显领取的 E#）和 `explanation`（一句话说明为什么这条证据能证明结论）。 | 检查工兵上下文中的指令格式一致性。 |
| **步骤 5** | 全流程验证 | 运行 `npm test`（确保 34/34 测试通过），并启动真实盲测验证双图依赖级联与黑板态势。 | 验证演练过程无 REJECTED 死锁，端到端顺畅收敛。 |

