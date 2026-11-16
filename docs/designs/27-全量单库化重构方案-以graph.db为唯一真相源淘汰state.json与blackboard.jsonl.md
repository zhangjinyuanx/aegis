# 27-全量单库化重构方案：以 `graph.db` 为唯一真相源，淘汰 `state.json` 与 `syncAllTasksFromGraph`

> 前置基础：已在 [26 号方案](file:///home/jinyuan/aegis/docs/designs/26-工兵证据路径盲区与Prompt冗余过载排查及改造方案.md) 完成 `exchanges.content`（≤256 KB 入库）、`aegis_read_evidence` 按编号直查与删除 `blackboard.jsonl` | 状态：待评审确认后实施（已细化到代码级） | 日期：2026-11-16

---

## 一、 现状盘点：为什么在 26 号之后仍需 27 号彻底单库化？

26 号方案把 `E#` 正文迁入了 `graph.db` 并消除了 `blackboard.jsonl`，但全仓仍有 **2 套持久化割裂** 与 **4 处隐性直接改对象风险**：

1. **任务/状态双套映射**：`T#` 主数据在 `graph.db`（`WAITING`/`DONE`），每次改状态后必须调用 10 处 [`store.syncAllTasksFromGraph()`](file:///home/jinyuan/aegis/src/state/store.mjs#L339) 搬回内存 `state.tasks`（`WAITING_DEPS`/`VERIFIED`），每次 `_touch()` 都要全量 `JSON.stringify` 重写一遍 300+ KB 的 `state.json`。
2. **`O#` / `H#` / `R#` / `runs` 仍游离在 `graph.db` 之外**：`observations`、`hypotheses`、`reviews`、`interventions`、`metrics`、`steps`、`scope`、`reportMarkdown`、`distilledPlaybook` 仍只存在 `state.json`。
3. **4 处外部代码直接“就地篡改 `store.state.*` 嵌套属性”**：若把 `store.state` 改为从 `graph.db` 现组装只读快照而未同步改这 4 处，写入会全部静默丢失：
   - [`src/core/gates.mjs:83`](file:///home/jinyuan/aegis/src/core/gates.mjs#L83) & [`plugins/aegis-orchestrator/index.mjs:232`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/index.mjs#L232)：`store.state.metrics.fakeCompletionsBlocked += 1`
   - [`src/core/gates.mjs:106`](file:///home/jinyuan/aegis/src/core/gates.mjs#L106) & [`src/state/store.mjs:524`](file:///home/jinyuan/aegis/src/state/store.mjs#L524)：`ev.verified = true`
   - [`src/core/distill.mjs:323`](file:///home/jinyuan/aegis/src/core/distill.mjs#L323)：`store.state.blackboard.distilledPlaybook = { ... }`
   - [`src/report/generator.mjs:107,207`](file:///home/jinyuan/aegis/src/report/generator.mjs#L107)：`store.state.reportMarkdown = markdown` + `store._saveState()`

### 目标架构（Single Source of Truth & 单口流转图）

```mermaid
flowchart TD
  W["Lead / Worker 工具调用 (aegis_stop_task / plan / read_evidence)"] -->|"显式 store 写方法 (禁原地改 snapshot)"| ST["AegisStateStore (薄包装 + 写失效快照缓存)"]
  G["门禁 verifyAcceptance / TaskMonitor / Distill / Report"] -->|"显式 store 写方法"| ST
  ST -->|"唯一原子持久化入口"| DB["SQLite: graph.db (WAL + busy_timeout=3000)"]

  DB -->|"runs / tasks(VERIFIED统一终态) / task_dependencies(去冗余)"| DB
  DB -->|"exchanges(<=256KB正文直存) + assets/creds/F#/O#/H#/R#"| DB

  DB -->|"镜像导出 / >256KB溢出"| EV["evidence/E#-*.log"]
  DB -->|"compileBlackboardMarkdown"| BB["blackboard.md"]
  DB -->|"get state() 写失效缓存 + change 推送"| UI["Web 控制台 & Distill"]
  DB -->|"只读直连 readonly=true"| EVAL["eval-runner.mjs (无撕裂读写)"]
```

---

## 二、 精准到代码的改造方案

### 改动 1：[`src/state/db.mjs`](file:///home/jinyuan/aegis/src/state/db.mjs) —— 补全表结构、并发锁与完整 CRUD

#### 1.1 构造期开启 `busy_timeout`（第 17-23 行）与扩展 Schema / 兼容迁移（第 25-124 行）
```diff
     if (dbPath !== ':memory:') {
       this.db.exec('PRAGMA journal_mode = WAL;');
+      this.db.exec('PRAGMA busy_timeout = 3000;');
     }
```
在 `_initSchema()` 建表 SQL 末尾补充缺失列迁移与 5 张轻表：
```sql
-- exchanges 补列：kind, verified, metadata_json（content 已在 26 号接入）
ALTER TABLE exchanges ADD COLUMN kind TEXT DEFAULT 'tool-output';
ALTER TABLE exchanges ADD COLUMN verified INTEGER DEFAULT 0;
ALTER TABLE exchanges ADD COLUMN metadata_json TEXT DEFAULT '{}';

-- tasks 补列（统一采信 WAITING_DEPS/READY/RUNNING/VERIFIED/REJECTED/FAILED/CANCELLED；dependsOn 直接复用 task_dependencies 表，不再加冗余 depends_on_json）
ALTER TABLE tasks ADD COLUMN guidance TEXT DEFAULT '';
ALTER TABLE tasks ADD COLUMN admission TEXT DEFAULT 'PENDING';
ALTER TABLE tasks ADD COLUMN admission_note TEXT DEFAULT '';
ALTER TABLE tasks ADD COLUMN acceptance TEXT DEFAULT 'PENDING';
ALTER TABLE tasks ADD COLUMN acceptance_note TEXT DEFAULT '';
ALTER TABLE tasks ADD COLUMN progress TEXT DEFAULT '';
ALTER TABLE tasks ADD COLUMN active_tool TEXT;
ALTER TABLE tasks ADD COLUMN last_activity_at INTEGER;
ALTER TABLE tasks ADD COLUMN output_evidence_ids_json TEXT DEFAULT '[]';
ALTER TABLE tasks ADD COLUMN subagent_run_id TEXT;
ALTER TABLE tasks ADD COLUMN async_dir TEXT;

-- findings 补列
ALTER TABLE findings ADD COLUMN role TEXT DEFAULT 'worker';
ALTER TABLE findings ADD COLUMN verifier_evidence_id TEXT;
ALTER TABLE findings ADD COLUMN evidence_ids_json TEXT DEFAULT '[]';
ALTER TABLE findings ADD COLUMN status TEXT DEFAULT 'CONFIRMED';

-- 新增 5 张轻表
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
```
> 注释说明：`readOnly: true` 模式打开旧库时（如 `eval-runner`），跳过 `_initSchema()` 写操作，仅允许执行 `SELECT`。为此给构造函数新增可选参数 `readonly = false`：`new DatabaseSync(dbPath, { readOnly: readonly })`，`if (!readonly) this._initSchema()`。

#### 1.2 统一 `tasks` 状态字面值并顺手修复黑板第 3 节残留依赖提示（第 175-252, 445-456 行）
1. `upsertTask` 与 `completeTask` 直接使用 `WAITING_DEPS` / `READY` / `RUNNING` / `VERIFIED` / `REJECTED`，支持读写全部执行字段；
2. `_resolveDependencies()`（第 239-251 行）：
   ```sql
   UPDATE tasks
   SET status = 'READY', updated_at = CURRENT_TIMESTAMP
   WHERE status = 'WAITING_DEPS'
     AND id NOT IN (
       SELECT td.task_id
       FROM task_dependencies td
       JOIN tasks parent ON td.blocked_by = parent.id
       WHERE parent.status NOT IN ('VERIFIED', 'DONE', 'COMPLETED')
     );
   ```
3. `compileBlackboardMarkdown`（第 450-455 行）：仅当 `t.status === 'WAITING_DEPS'` 时才渲染 `⏸ 前置依赖: [...] (等待解锁)`，消除已完成任务依旧印等待解锁的老问题。

#### 1.3 `AegisGraphDB` 核心写读与快照导出接口
新增以下方法，把全部状态真值收归 SQLite 事务：
```js
initRun({ runId, sessionId = null, status = 'IDLE', modelLabel = '', scope = {}, metrics = {}, steps = [], startedAt })
getRunRow(runId = null) // runId 为空时 ORDER BY rowid ASC LIMIT 1
patchRun(runId, patch) // 更新 session_id / status / scope_json / metrics_json / steps_json / banner_alert_json / distilled_playbook_json / report_markdown
incrementMetric(runId, key, delta = 1)
markEvidenceVerified(id) // UPDATE exchanges SET verified = 1 WHERE id = ?
appendTaskEvidence(taskId, evidenceId) // 原子合并写入 tasks.output_evidence_ids_json
addObservation({ role, taskId, text, evidenceIds }) // SELECT COUNT(*)+1 生成 O#
addHypothesis({ role, taskId, text, confidence, targetTaskId, evidenceIds }) // H#
updateHypothesis(hypId, patch)
addReview({ stage, taskId, targetRef, verdict, reason, content, evidenceIds }) // R#
recordIntervention({ action, targetTaskId, message }) // INT-#
getTask(taskId)
exportSnapshot() // 一次性 SELECT runs + tasks + 5张黑板表，还原为 100% 兼容现有前端/报告/eval 的 state 对象
```

---

### 改动 2：[`src/state/store.mjs`](file:///home/jinyuan/aegis/src/state/store.mjs) —— 去掉 `this.state` 副本、`_saveState()` 与 `syncAllTasksFromGraph()`

1. **删除双写基础设施（净删 ~160 行）**：
   - 删掉构造器内巨型 `this.state = { ... }` 初始化体，改为调用 `this.graphDB.initRun(...)` 初始化 `runs` 表唯一一行；
   - 删掉 `_saveState()`（不再写 `runs/<runId>/state.json`）与 `syncAllTasksFromGraph()`；
   - 删掉 `loadFromRunDir` 对 `state.json` 的主依赖：
     ```js
     static loadFromRunDir(runDir, { readonly = false } = {}) {
       const resolved = path.resolve(runDir);
       const dbPath = path.join(resolved, 'graph.db');
       if (fs.existsSync(dbPath)) {
         const db = new AegisGraphDB(dbPath, { runDir: resolved, readonly });
         const runRow = db.getRunRow();
         const store = Object.create(AegisStateStore.prototype);
         EventEmitter.call(store);
         store.rootDir = path.resolve(resolved, '..', '..');
         store.runId = runRow?.run_id || path.basename(resolved);
         store.runDir = resolved;
         store.evidenceDir = path.join(resolved, 'evidence');
         store.dbPath = dbPath;
         store.graphDB = db;
         return store;
       }
       // 仅兼容 27 号之前无 runs 表的历史目录
       const stateFile = path.join(resolved, 'state.json');
       if (!fs.existsSync(stateFile)) throw new Error(`未找到运行库: ${dbPath}`);
       const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
       const store = new AegisStateStore({ rootDir: path.resolve(resolved, '..', '..'), runId: saved.runId, skipInitialSave: true });
       store._legacyState = saved;
       return store;
     }
     ```
2. **只读 `get state()` 统一出库（带写失效轻量缓存，避免高频 `/aegis-api/state` 重复拼装）**：
   ```js
   get state() {
     if (this._legacyState) return this._legacyState;
     if (!this._cachedSnapshot) {
       this._cachedSnapshot = this.graphDB.exportSnapshot();
     }
     return this._cachedSnapshot;
   }

   _touch() {
     this._cachedSnapshot = null;
     this.emit('change', this.state);
   }
   ```
3. **新增正式写方法替代外部直接篡改 `this.state.*`**：
   - `incrementMetric(key, delta = 1)` → 调 `this.graphDB.incrementMetric(this.runId, key, delta)` + `_touch()`
   - `markEvidenceVerified(evidenceId)` → 调 `this.graphDB.markEvidenceVerified(evidenceId)` + `_touch()`
   - `setDistilledPlaybook(playbookMeta)` → 调 `this.graphDB.patchRun(this.runId, { distilledPlaybook: playbookMeta })` + `_touch()`
   - `setReportMarkdown(markdown)` → 调 `this.graphDB.patchRun(this.runId, { reportMarkdown: markdown })` + `_touch()`
   - `close()` → 调 `this.graphDB?.close?.()`
4. **重写所有变更方法直写 `graphDB`**（删掉对内存数组 `push` / `Object.assign`）：
   - `setStatus`、`setBannerAlert`、`setScope`、`recordModelUsage`、`setStepStatus`、`addStepItem`、`updateStepItem` → 全调 `this.graphDB.patchRun(...)` + `_touch()`；
   - `upsertTask`、`updateTask`、`getTask` → 直读写 `this.graphDB.upsertTask` / `this.graphDB.getTask`；
   - `recordToolEvidence`、`addObservation`、`addHypothesis`、`updateHypothesis`、`addFinding`、`addReview`、`recordIntervention` → 直写对应表并按需导出 `evidence/*.log` 与编译 `blackboard.md`；
   - `getEvidence(eid)` / `readEvidenceContent(eid)` → 直接查询 `this.graphDB.getExchange(eid)`。

---

### 改动 3：修复 4 处外部就地改对象 + `TaskMonitor` 漏洞 + 清理 10 处 `syncAllTasksFromGraph()`

#### 3.1 [`src/core/gates.mjs`](file:///home/jinyuan/aegis/src/core/gates.mjs#L83,L106)
```diff
   if (producedIds.length === 0) {
-    store.state.metrics.fakeCompletionsBlocked += 1;
+    store.incrementMetric?.('fakeCompletionsBlocked');
...
   for (const eid of producedIds) {
-    const ev = store.getEvidence(eid);
-    if (ev) ev.verified = true;
+    store.markEvidenceVerified?.(eid);
   }
```

#### 3.2 [`plugins/aegis-orchestrator/index.mjs`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/index.mjs#L232)
```diff
           if (guardStore) {
-            guardStore.state.metrics.fakeCompletionsBlocked += 1;
+            guardStore.incrementMetric?.('fakeCompletionsBlocked');
             guardStore.addReview({ ... });
           }
```

#### 3.3 [`src/core/distill.mjs`](file:///home/jinyuan/aegis/src/core/distill.mjs#L282,L323-L331)
```diff
-  playbookLines.push(`> 本手册基于演练真实交付物（report.md 与 state.json）提炼...`);
+  playbookLines.push(`> 本手册基于演练真实交付物（report.md 与 graph.db）提炼...`);
...
-  store.state.blackboard.distilledPlaybook = {
+  store.setDistilledPlaybook?.({
     relPath: path.relative(store.rootDir, playbookPath),
     title: distilledItems[0]?.title || '安全演练总结',
     category: distilledItems[0]?.category || 'web-vulnerability',
     status: 'CANDIDATE',
     itemsCount: distilledItems.length,
     generatedAt: now,
-  };
-  store._touch?.();
+  });
```

#### 3.4 [`src/report/generator.mjs`](file:///home/jinyuan/aegis/src/report/generator.mjs#L107,L197-L208)
```diff
   const markdown = lines.join('\n');
-  store.state.reportMarkdown = markdown;
+  store.setReportMarkdown?.(markdown);
...
     files: {
       reportMd: path.relative(store.rootDir, reportPath),
-      stateJson: path.relative(store.rootDir, path.join(store.runDir, 'state.json')),
+      graphDb: path.relative(store.rootDir, store.dbPath),
       transcriptJsonl: path.relative(store.rootDir, path.join(store.runDir, 'transcript.jsonl')),
       sessionLink: path.relative(store.rootDir, path.join(store.runDir, 'session.link')),
     },
   };
 
   const resultPath = path.join(store.runDir, 'result.json');
   fs.writeFileSync(resultPath, JSON.stringify(resultPayload, null, 2) + '\n', 'utf8');
-  store._saveState();
```

#### 3.5 [`src/core/monitor.mjs`](file:///home/jinyuan/aegis/src/core/monitor.mjs#L37-L105)
```diff
   tick() {
     const store = this.store;
     if (!store || store.state.status !== 'RUNNING') return;
     const now = Date.now();
-    for (const task of this.store.state.tasks) {
+    for (const task of store.state.tasks) {
       ...
-          this.store.updateTask(task.id, { ... });
+          store.updateTask(task.id, { ... });
...
       } else if (task.status === 'POSSIBLE_STALL') {
         const idleMs = now - (task.lastActivityAt || now);
         const secs = Math.floor(idleMs / 1000);
-        task.progress = `⚠ 疑似停滞 (${secs}s 无新输出)`;
-        this.store.emit('change', this.store.state);
+        store.updateTask(task.id, { progress: `⚠ 疑似停滞 (${secs}s 无新输出)` }, { recordActivity: false });
       }
     }
   }
...
   for (const ev of store.state.blackboard.evidence) {
-    if (ev.filePath && fs.existsSync(ev.filePath) && fs.statSync(ev.filePath).size > 0) {
+    const dbRow = store.graphDB?.getExchange?.(ev.id);
+    if ((dbRow?.content && dbRow.content.length > 0) || (ev.filePath && fs.existsSync(ev.filePath) && fs.statSync(ev.filePath).size > 0)) {
       verifiedEvidence.push(ev.id);
```

#### 3.6 修复 `workflow.mjs` 终态写回冲突、`handlers.mjs` 裸 SQL 与 10 处 `syncAllTasksFromGraph()`
1. **[`plugins/aegis-orchestrator/workflow.mjs:367,388-393`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/workflow.mjs#L380-L395) —— 收敛单次 `VERIFIED` 终态写回（重大逻辑冲突）**：
   - 现状隐患：`verifyAcceptance` 已在 [`gates.mjs:115`](file:///home/jinyuan/aegis/src/core/gates.mjs#L115) 写入 `status: 'VERIFIED'`，紧接着第 389 行又调 `completeTask(..., { status: acceptance.ok ? 'DONE' : 'REJECTED' })` 把库改回 `'DONE'`；取消 `syncAllTasksFromGraph()` 的 `'DONE' -> 'VERIFIED'` 翻译后，所有检查 `t.status === 'VERIFIED'` 的地方会直接失效。
   - 修改：删去重复写入或改用 `VERIFIED` 终态：
   ```diff
   -      store.graphDB?.completeTask?.(taskId, {
   -        status: acceptance.ok ? 'DONE' : 'REJECTED',
   -        stopReason,
   -        resultSummary: acceptance.reason,
   -      });
   -      store.syncAllTasksFromGraph();
   +      store.updateTask(taskId, {
   +        status: acceptance.ok ? 'VERIFIED' : 'REJECTED',
   +        stopReason,
   +        resultSummary: acceptance.reason,
   +      }, { allowRevert: true, recordActivity: false });
   ```
   - 同步删去第 367 行死调用 `projectBlackboard?.()` 与第 476、568、573、706 行全部 `store.syncAllTasksFromGraph()`。
2. **[`plugins/aegis-orchestrator/tools/handlers.mjs:238-246`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/tools/handlers.mjs#L238-L246) —— 移除外部裸 SQL 写入**：
   - 删除第 238-246 行绕开 `store` 的 `db.db.prepare('UPDATE tasks SET claimed_evidence_id = ...')` 裸 SQL 补丁，直接将 `claimedEvidenceId: validClaimId, claimExplanation: summary, stopReason: status` 传给上面的 `store.updateTask(...)`，既统一单口落库，又能一次触发 `store.emit('change')` 唤醒 `waitForReport`；
   - 同步删去第 106、113、120、139（`projectBlackboard`）、336、424 行冗余调用。
3. **测试文件同步清理**：[`tests/targeted-dispatch.test.mjs:104`](file:///home/jinyuan/aegis/tests/targeted-dispatch.test.mjs#L104) & [`tests/lab-target-e2e.test.mjs:95,115`](file:///home/jinyuan/aegis/tests/lab-target-e2e.test.mjs#L95) 删掉多余的 `syncAllTasksFromGraph()` 调用。

---

### 改动 4：下游读库适配与外围文案清理

1. **[`plugins/aegis-console/index.mjs`](file:///home/jinyuan/aegis/plugins/aegis-console/index.mjs#L29-L39,L154-L160)**：
   ```diff
   -    .filter((d) => d.isDirectory() && fs.existsSync(path.join(runsDir, d.name, 'state.json')))
   +    .filter((d) => d.isDirectory() && (fs.existsSync(path.join(runsDir, d.name, 'graph.db')) || fs.existsSync(path.join(runsDir, d.name, 'state.json'))))
   ```
   ```diff
   -            if (fs.existsSync(path.join(targetRunDir, 'state.json'))) {
   -              runtime.store = AegisStateStore.loadFromRunDir(targetRunDir);
   +            if (fs.existsSync(path.join(targetRunDir, 'graph.db')) || fs.existsSync(path.join(targetRunDir, 'state.json'))) {
   +              runtime.store = AegisStateStore.loadFromRunDir(targetRunDir);
   ```
2. **[`scripts/eval-runner.mjs`](file:///home/jinyuan/aegis/scripts/eval-runner.mjs#L31-L55,L171-L180)**：
   ```js
   import { AegisGraphDB } from '../src/state/db.mjs';

   export function loadStoreState(runDir) {
     if (!runDir) return null;
     const dbPath = path.join(runDir, 'graph.db');
     if (fs.existsSync(dbPath)) {
       const db = new AegisGraphDB(dbPath, { runDir, readonly: true });
       try { return db.exportSnapshot(); } finally { db.close(); }
     }
     const p = path.join(runDir, 'state.json');
     try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
   }
   ```
   `waitForSettled` 内部原读 `statePath` 改为直接调用 `loadStoreState(runDir)`（利用 SQLite `WAL` 只读一致性，彻底避免读半截 JSON）。
3. **外围文案/提示词去 `state.json` 化**：
   - [`plugins/aegis-orchestrator/prompts/lead.md:58`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/prompts/lead.md#L58)：`严禁用 bash/find 搜索日志目录或拆 state.json` → `严禁用 bash/find 搜索日志目录或直接翻检 runs 内部库文件`；
   - [`plugins/aegis-distill/prompts/distill.md:4`](file:///home/jinyuan/aegis/plugins/aegis-distill/prompts/distill.md#L4) & [`plugins/aegis-console/README.md:22`](file:///home/jinyuan/aegis/plugins/aegis-console/README.md#L22)：`state.json` 改为 `graph.db`。

---

## 三、 验收与测试收口清单

1. **文件产出断言更新**：
   - [`tests/run-lifecycle-and-report.test.mjs`](file:///home/jinyuan/aegis/tests/run-lifecycle-and-report.test.mjs)：断言不再生成 `state.json` 与 `blackboard.jsonl`，验证 `store.close()` 后通过 `AegisStateStore.loadFromRunDir(runDir)` 可从 `graph.db` 100% 无损恢复 `tasks`、`evidence`、`observations`、`hypotheses`、`findings`、`reviews` 与 `metrics`。
   - 新建临时 `runs/*` 目录的测试在 `t.after(...)` 统一调用 `store?.close?.()` 后再 `fs.rmSync`，避免 Windows/Linux 上残留 `-wal` 文件句柄报错。
2. **全量回归**：`npm test` 全部通过，并跑一轮 `npm run eval` 验证 `eval-runner.mjs` 跨进程 WAL 只读轮询与打分零报错。
