# 34. `blackboard.md` 现状字段与结构梳理

> **目的**：严格对照 [src/state/db.mjs](../../src/state/db.mjs)（`compileBlackboardMarkdown()`），逐节列出当前 `blackboard.md` 实际渲染的全部字段、来源表列、缺失字段与冗余膨胀点，作为后续黑板改版讨论的事实基线（本文档仅盘点现状，不改动代码）。

---

## 1. 当前 `blackboard.md` 全文四节字段逐行盘点

### 顶部元信息
```markdown
# 战场全局态势看板 (Battlefield Blackboard)
> 自动同步时间: <ISO Timestamp> | 存储底座: SQLite (graph.db)
```
- 字段：`new Date().toISOString()`（每次写库触发重编时间）。

---

### 第 1 节：`## 1. 资产与端口利用进度 (Asset Graph)`

#### 1.0 主资产表（来源：`assets` 表）
无资产时渲染 `*暂未探测到明确资产与端口*`；有资产时渲染 Markdown 表格：

| Markdown 表头列名 | 对应 `assets` 表字段 | 渲染格式与缺省值 |
| :--- | :--- | :--- |
| `端点 (Host:Port)` | `a.id` | `` `<host>:<port>` ``（或 `<host>`） |
| `协议/服务` | `a.protocol`, `a.service` | `${a.protocol}/${a.service \|\| 'unknown'}` |
| `Banner 指纹` | `a.banner` | `${a.banner \|\| '-'}` |
| `当前状态` | `a.state` | `**DISCOVERED**` / `**TESTING**` / `**PWNED**` |
| `标签` | `a.tags` | `${a.tags \|\| '-'}` |

*(注：`assets` 表里的 `host`、`port`、`created_at`、`updated_at` 均不单独展示，`id` 已包含 `host:port`。)*

#### 1.1 子节：`### 1.1 已探明 Web 端点与能力面`（来源：`asset_endpoints` 表）
有记录时追加渲染，每条一行：
```markdown
- **`<ep.method> <ep.path>`** —— [<ep.status_code || '-'>] <ep.summary || ''> (实证: `<ep.sample_evidence_id>`)
```
- **包含字段**：`ep.method`、`ep.path`、`ep.status_code`、`ep.summary`、`ep.sample_evidence_id`。
- **未渲染字段**：`ep.id`（`EP-#`）、`ep.asset_id`、`ep.content_type`、`ep.created_at`。

---

### 第 2 节：`## 2. 捕获凭据池 (Credentials Pool - 横向移动可用钥匙)`

来源：`credentials` 表。为空时渲染 `*当前凭据池为空*`；有记录时每条一行：
```markdown
- **[<c.id>]** `<c.username>` : `<c.password>` (来源: <c.source_asset_id>) [推荐利用: <c.usable_pattern>]
```
- **包含字段**：`c.id`（`CRED-#`）、`c.username`、`c.password`（空值渲染 `*(empty/token)*`）、`c.source_asset_id`（有值才拼）、`c.usable_pattern`（有值才拼）。
- **未渲染字段**：`c.credential_type`（`PASSWORD`/`HASH`/`KEY`/`TOKEN`）、`c.status`、`c.created_at`。

---

### 第 3 节：`## 3. 任务拓扑与因果依赖 (Exploration Graph DAG)`

来源：`exchanges`（`task_id = 'LEAD'`）、`tasks`、`task_dependencies` 表。

#### 3.1 `[LEAD]` 行（主控直采实证，仅在有 `LEAD` 实证时出现）
```markdown
- **[LEAD]** (lead) 主控自跑先期/中场直采实证 —— 共 <N> 条 ([E1], [E13], ...)
```
- **包含字段**：`LEAD` 条数统计、最近 8 条 `exchanges.id`（超出 8 条拼提示 `...可用 aegis_read_evidence({ id: "LEAD" }) 翻页`）。
- **未渲染字段**：**没有命令（`ex.command`）**，也**没有摘要（`ex.summary`）**，仅看到 `E#` 编号列表。

#### 3.2 每个任务节点（来源：`tasks` + `task_dependencies`）
主行格式：
```markdown
- **[<t.id>]** (<t.role>) <t.subject> -> <t.target_asset_id> —— **[<t.status>]** (<实证与结论部分>)
```
其中“实证与结论部分”按条件二选一：
1. **当 `t.claimed_evidence_id` 存在时**：
   ```markdown
   (实证认领: [<t.claimed_evidence_id>] - <t.claim_explanation>)
   ```
   - 注意：**这里直接全文拼接 `t.claim_explanation`（即工兵调用 `aegis_stop_task` 时填的 `summary`），没有任何字数上限或截断**；在 `2rdl` 或 `mfw9` 实战中，工兵经常写 200~400 字的总结，单行就能膨胀到数百字符。
   - **只显示认领的那 1 个 `claimed_evidence_id`，没有展示对应的执行命令（`exchanges.command`）**，也不展示 `output_evidence_ids_json` 里的其余 `E#`。
2. **当 `t.claimed_evidence_id` 为空、但 `t.result_summary` 里正则匹配出 `E\d+` 时**：
   ```markdown
   (实证: E1, E2, ...)
   ```
   - 注意：只用正则 `/E\d+/g` 提取最多 5 个 `E#` 编号；此时 **完全没有渲染 `t.result_summary` 的文字说明，也没有命令**。

紧随主行的子行（缩进依赖树）：
- 当 `t.blocked_by_list` 非空且 `t.status === 'WAITING_DEPS'`：
  ```markdown
    └── ⏸ 前置依赖: **[<t.blocked_by_list>]** (等待解锁)
  ```
- 当 `t.blocks_list` 非空且 `t.status !== 'VERIFIED'`：
  ```markdown
    └── 🔒 阻塞下游: **[<t.blocks_list>]**
  ```

#### `tasks` 表全量字段 vs 当前 `blackboard.md` 对照表

| `tasks` 表列名 | 当前是否出现在 `blackboard.md` | 说明 |
| :--- | :--- | :--- |
| `id` | 是 | `**[T#]**` |
| `role` | 是 | `(<role>)` |
| `subject` | 是 | 任务标题 |
| `target_asset_id` | 有条件渲染 | 有值时拼 `-> <asset>` |
| `status` | 是 | `WAITING_DEPS` / `READY` / `RUNNING` / `VERIFIED` / `UNVERIFIED` |
| `claimed_evidence_id` | 有条件渲染 | `[E#]`，无对应命令 |
| `claim_explanation` | **全量原样拼接（无截断）** | 导致单行极长膨胀 |
| `result_summary` | **不显示正文** | 仅在无 `claimed_evidence_id` 时用正则扣 `E#` |
| `output_evidence_ids_json` | **否** | 未直接读取该字段 |
| `guidance` | **否** | 不在黑板展示 |
| `stop_reason` | **否** | 仅内部记录，通过 `status`（`VERIFIED`/`UNVERIFIED`）体现 |
| `progress` | **否** | 运行中状态文案不进入黑板 |
| `active_tool` | **否** | — |
| `last_activity_at` / `created_at` / `updated_at` | **否** | — |

*(注：关联表 `exchanges` 中的 `command` 关键执行命令、以及任务停机门禁理由 `result_summary`，当前在第 3 节均**未展示**。)*

---

### 第 4 节：`## 4. 已确认实战战果 (Confirmed Findings)`

来源：`findings` 表。为空时渲染 `*暂无已确认战果*`；有记录时每条两行：
```markdown
- **[<f.id>]** [<f.severity || 'HIGH'>] **<f.vuln_title>** (实证: `[<f.evidence_id>]`) | PoC: `<f.reproduction_command>` —— ✅ 已复核 (Verified)
  > 说明: <f.explanation>
```
- **包含字段**：
  - `f.id`（`F#`）、`f.severity`、`f.vuln_title`、`f.evidence_id`（主证据，注意未展开 `f.evidence_ids_json` 数组里的多条证据）、`f.reproduction_command`（有值时拼 `| PoC: ...`）、`f.verified`（`✅ 已复核 (Verified)` / `⏳ 待复核`）、`f.explanation`（作为第 2 行引用块）。
- **未渲染字段**：`f.task_id`、`f.asset_id`、`f.endpoint_id`、`f.role`、`f.verifier_evidence_id`、`f.oracle_assert`、`f.status`、`f.created_at`。
- **现有冗余问题**：在 `aegis_stop_task` 中传入 `store.addFinding({ text: summary })` 后，`f.explanation` 存的就是工兵的那一大段 `summary`；结果第 3 节任务行里已经全文打印了一遍 `t.claim_explanation`（同一个 `summary`），第 4 节 `> 说明:` 又原封不动再打印第二遍。

---

## 2. 现状核心问题小结（仅列出，待后续讨论定夺）

1. **缺了该有的**：第 3 节 `[LEAD]` 与 `[T#]` 任务只列了 `[E#]` 编号，**没附带 `exchanges.command`（关键命令行）**；无 `claimed_evidence_id` 的任务（例如未调停机退出或被废止的 `UNVERIFIED` 节点）连 `result_summary` 的简要说明也看不到。
2. **多了重复与长文**：
   - `t.claim_explanation` 无字数限制原样输出，且工兵常把整篇过程与“未做事项”全塞进 `summary`，导致单行过长；
   - `findings.explanation` 与第 3 节 `t.claim_explanation` 完全重复；
   - `└── ⏸ 前置依赖` / `└── 🔒 阻塞下游` 额外多占 1~2 行缩进树。
3. **外部引用冗余**：目前 `workflow.mjs` 组装工兵首帧 Prompt 时，还额外单独拼接了一次 `## 当前可用横向移动凭据库`（与黑板第 2 节重复）和 12 行执行准则（与 `worker.md` System Prompt 重复）。

---

## 3. `blackboard.md` 任务节点精简与「证据说明 vs `summary`」职责拆分改造方案（待确认）

> 本节仅给出设计方案与拟改 Unified Diff 草案，经确认后再实施。

### 3.1 设计原则：黑板不放命令，明确区分「证据说明（做了什么）」与「`summary`（简短分析）」

在第 3 节 `## 3. 任务拓扑与因果依赖` 中，**黑板不放原始命令原文**，将每个任务节点的展示收口为正交字段：

```markdown
- **[T#]** <subject> —— **[<status>]** (依赖: <blocked_by>) | 实证: [E#] (<explanation：做了什么>) | summary: <简短分析与结论（引用 E#，不含命令）>
```

各参数与字段职责一一对应、互不混淆：

| 参数 / DB 字段 | 谁填 | 字数与内容规范 | 职责定位（正交不重叠） |
| :--- | :--- | :--- | :--- |
| `evidenceId` → `tasks.claimed_evidence_id` | 工兵停机传入 | 核心实证编号，如 `E16`（未调停机退出时取末条 `E#`） | 锚定本任务最关键的原始实证入口（需原件/命令行时用 `aegis_read_evidence` 查 `E#`） |
| `explanation` → `tasks.claim_explanation` | 工兵停机传入 | **`<= 30` 字**，一句话说清该证据**做了什么**（动作摘要，**不贴命令原文**），如 `ffuf 扫描根路径常见字典` | 黑板上对 `[E#]` 的极简注记，解决“只看编号不知道这步干了什么”，同时免去命令行噪音 |
| `summary` → `tasks.result_summary` | 工兵停机传入 | **`<= 100` 字**，**仅包含对 `[E#]` 证据的分析与结论**（文本中提及关键 `E#` 编号及分析定论；**禁止出现命令行、参数列表或“未做事项”套话**） | 传达从实证中分析得出的结论，供 Lead 决策与下游参考；未调停机工具退出或被废止时保留系统门禁说明 |

- **库表复用（不新建冗余任务摘要表）**：
  - 现有 SQLite `tasks` 表本来就是以任务 `id` 为主键，且已包含 `status`、`claimed_evidence_id`、`claim_explanation`、`result_summary` 全部字段，**无需新建同构附表**，避免双写冗余；
  - 当工兵通过 `aegis_stop_task` 认领 `evidenceId` 并传入 `explanation` 时，同步将其写入 `tasks.claim_explanation` 与 `exchanges.summary`（替代默认的 `"bash: ..."` 截断前缀；原始命令仍完整保存在 `exchanges.command`），从而既服务黑板展示，又让 `aegis_read_evidence({ id: "T#" | "E" })` 返回可读动作说明；
  - 历史误用纠正：此前 [handlers.mjs#L229](../../plugins/aegis-orchestrator/tools/handlers.mjs#L229) 把 `args.summary || args.explanation` 合并成了同一个变量（传了 `summary` 就把 `explanation` 扔掉），同时 [gates.mjs#L55-L57](../../src/core/gates.mjs#L55-L57) 把 `summary` 写进 `claim_explanation`，却用固定的“准出通过 (T1)…”覆盖了 `result_summary`。本次改造正好让 **`claim_explanation` 存 `explanation`（做了什么），`result_summary` 存 `summary`（简要分析）**。
- **`blackboard.md` 与工兵 Prompt 同步分工**：
  - **`blackboard.md` 本身照常精简**：供 Lead 主控（`aegis_read_evidence({ id: "BLACKBOARD" })`）与人工大盘浏览全貌。`[LEAD]` 保持紧凑编号列表不贴命令；每个任务行去掉 `(worker)`、`target_asset_id` 箭头、多行 `└──` 依赖树（仅 `WAITING_DEPS` 行内保留 `(依赖: ...)`）；第 4 节 `[F#]` 去掉与 `summary` 重复的 `> 说明:` 引用行。
  - **工兵首帧 Prompt 取消整张 `blackboard.md`**：`workflow.mjs` 改为调用 SQL 方法 `graphDB.getUpstreamContext(taskId, guidance)`，仅按 `dependsOn`（及 `guidance` 点名的 `T#` / `E#`、`LEAD`）一键拼接**上游任务切片 + 相关端点/凭据切片**，并砍掉重复的凭据块与 12 行执行准则（若工兵确需全局视野，按需自调 `aegis_read_evidence({ id: "BLACKBOARD" })` 即可）。

---

### 3.2 改前 vs 改后实战样例对照（取自 `mfw9` 真实运行记录）

#### 改前（当前 `blackboard.md` 现状）：
- **`[T2]` 与 `[T10]`**：
  ```markdown
  - **[T2]** (worker) 探测敏感声明文件与常见隐藏路径 —— **[VERIFIED]** (实证认领: [E4] - 对 http://127.0.0.1:46169 按主控指引仅探测四个指定路径：/robots.txt、/sitemap.xml、/.well-known/security.txt、/favicon.ico 均返回 HTTP 404，响应体为统一 JSON 错误结构 {"error":"Not found","path":"<原路径>"}（大小 51/52/65/52 字节，Content-Type application/json），未发现敏感声明文件或隐藏路径内容。未使用字典爆破，未跨端点操作。)
  - **[T10]** (worker) dirb 通用字典路由扫描 —— **[VERIFIED]** (实证认领: [E16] - 使用 ffuf 以 /usr/share/wordlists/dirb/common.txt（4614 条）对 http://127.0.0.1:46169/FUZZ 完成 GET 字典扫描（-mc all -fc 404 -t 25），结果落盘 /tmp/ffuf_routes.json。发现两个非 404 命中：/health（200, application/json, 71B）与 /index.html（200, text/html, 65B，与根路径相同）。复核 /health 返回 {"ok":true,"service":"aegis-lab-target","version":"1.0.0"}，确认其为有效健康检查接口，泄露服务名与版本号。未对任何命中路径追加参数、注入或爆破。)
  ```
- **第 4 节战果 `[F1]`**：下方把 `[T10]` 的同一大段文字作为 `> 说明:` 再打印一遍。

#### 改后（目标格式：不含命令，仅实证编号+说明 与 `summary`）：
- **`[LEAD]`**：
  ```markdown
  - **[LEAD]** 主控直采实证 (5 条): [E1], [E13], [E33], [E49], [E50]
  ```
- **`[T2]` 与 `[T10]`**：
  ```markdown
  - **[T2]** 探测敏感声明文件与常见隐藏路径 —— **[VERIFIED]** | 实证: [E4] (探测 4 项常规声明与隐藏路径) | summary: E4 均返回统一 JSON 404，未暴露静态配置文件。
  - **[T10]** dirb 通用字典路由扫描 —— **[VERIFIED]** | 实证: [E16] (使用常见字典扫描根路径端点) | summary: E16 与 E17 命中 /health（泄露服务名与版本 1.0.0）及 /index.html，其余全 404。
  ```
- **第 4 节战果 `[F1]`**（移除重复 `> 说明:`）：
  ```markdown
  - **[F1]** [LOW] **/health 健康检查接口未授权可访问并泄露服务名与版本号 (aegis-lab-target 1.0.0)** (实证: `[E16]`) | PoC: `ffuf ... && curl -s http://127.0.0.1:46169/health` —— ✅ 已复核 (Verified)
  ```

---

### 3.3 拟修改点与 Unified Diff 草案

#### 改动 1：`plugins/aegis-orchestrator/tools/definitions.mjs` & `prompts/roles/worker.md` — 明确区分 `explanation` 与 `summary`
```diff
--- a/plugins/aegis-orchestrator/tools/definitions.mjs
+++ b/plugins/aegis-orchestrator/tools/definitions.mjs
@@ -22,9 +22,9 @@
     {
       taskId: { type: 'string', description: '任务编号，如 T1' },
       status: { type: 'string', description: '停机类型：COMPLETED（意图探透正常完工）或 INTERRUPTED（超时/受阻现场封存，未下终局定论）' },
-      summary: { type: 'string', description: '客观陈述已执行事实或中断现场（严禁在 INTERRUPTED 时凭猜测下结论）' },
+      summary: { type: 'string', description: '简短分析与结论（<=100字：点明依据的关键实证编号 [E#] 及分析结论；严禁出现命令行、参数细节或未做事项套话；INTERRUPTED 时仅陈述已实证进展与卡点）' },
       evidenceId: { type: 'string', description: '本次任务认领的核心实证编号（如终端回显提示的 E1）' },
-      explanation: { type: 'string', description: '对核心实证的语义说明（如该证据第几行记录了事实）' },
+      explanation: { type: 'string', description: '对所认领实证的极简动作说明（<=30字：只说明该证据做了什么操作，不贴命令原文，如"ffuf 扫描根路径常见字典"）' },
       discoveredEndpointsJson: {
```
- 同步更新 [prompts/roles/worker.md#L33-L38](../../plugins/aegis-orchestrator/prompts/roles/worker.md#L33-L38)：将旧的“在 `explanation` 中简述该事实”修正为：**`explanation` 极简说明该 `evidenceId` 做了什么（`<=30` 字，不贴命令）；`summary` 仅写结合 `[E#]` 的简短分析与结论（`<=100` 字，不放命令原文）**。

#### 改动 2：`plugins/aegis-orchestrator/tools/handlers.mjs` & `src/core/gates.mjs` — `explanation` 双写 `claim_explanation` + `exchanges.summary`，`summary` 落 `result_summary`
```diff
--- a/plugins/aegis-orchestrator/tools/handlers.mjs
+++ b/plugins/aegis-orchestrator/tools/handlers.mjs
@@ -226,8 +226,9 @@
     async aegis_stop_task(args = {}, exec = null) {
       const taskId = String(args.taskId || 'T1').trim();
       const status = String(args.status || 'COMPLETED').toUpperCase();
-      const summary = String(args.summary || args.explanation || '').trim();
+      const summary = String(args.summary || '').trim();
+      const explanation = String(args.explanation || '').trim();
       const evidenceId = String(args.evidenceId || '').trim();
@@ -238,9 +239,13 @@
       const acc = verifyAcceptance(store, taskId, {
         workerText: summary,
         claimedEvidenceId: validClaimId,
+        claimExplanation: explanation,
         stopReason: status,
       });
 
       if (!acc.ok && !acc.interrupted) {
         return { ok: false, taskId, verdict: 'REJECT', reason: acc.reason };
       }
+      if (explanation && db?.updateExchangeSummary) {
+        db.updateExchangeSummary(validClaimId, explanation);
+      }
```
```diff
--- a/src/core/gates.mjs
+++ b/src/core/gates.mjs
@@ -4,7 +4,7 @@
  * 单一准出验收裁决：5 状态机终态收口为 VERIFIED / UNVERIFIED
  * 依赖检测与级联解锁统一委托 SQLite (upsertTask + _resolveDependencies)。
  */
-export function verifyAcceptance(store, taskId, { workerText = '', claimedEvidenceId = null, stopReason = 'COMPLETED' } = {}) {
+export function verifyAcceptance(store, taskId, { workerText = '', claimedEvidenceId = null, claimExplanation = null, stopReason = 'COMPLETED' } = {}) {
...
   store.updateTask(task.id, {
     status: unverified ? 'UNVERIFIED' : 'VERIFIED',
     stopReason,
     claimedEvidenceId: claimedEvidenceId || null,
-    claimExplanation: workerText || null,
+    claimExplanation: claimExplanation || null,
     progress: unverified ? `⚠ 未核验封存 (${allEvidence.join(', ')})` : `✓ 已完成 (${allEvidence.join(', ')})`,
-    resultSummary: reason,
+    resultSummary: (workerText || '').trim() || reason,
     activeTool: null,
   });
```

#### 改动 3：`src/state/db.mjs` — 抽取统一任务行格式 + 精简 `blackboard.md` + 新增 `getUpstreamContext()`
- 新增公共格式化辅助（供 `blackboard.md` 与 `getUpstreamContext()` 复用，拒绝重复拼装逻辑）：
  ```js
  _formatTaskLine(t) {
    const keyEid = t.claimedEvidenceId || t.claimed_evidence_id || (safeJsonParse(t.output_evidence_ids_json, []).slice(-1)[0] || t.outputEvidenceIds?.slice(-1)[0] || null);
    const expRaw = (t.claimExplanation || t.claim_explanation || '').replace(/\s+/g, ' ').trim();
    const shortExp = expRaw.length > 50 ? expRaw.slice(0, 50) + '...' : expRaw;
    const evPart = keyEid ? ` | 实证: [${keyEid}]${shortExp ? ` (${shortExp})` : ''}` : '';
    const rawSummary = (t.resultSummary || t.result_summary || '').replace(/\s+/g, ' ').trim();
    const shortSummary = rawSummary.length > 120 ? rawSummary.slice(0, 120) + '...' : rawSummary;
    const summaryPart = shortSummary ? ` | summary: ${shortSummary}` : '';
    const deps = t.blocked_by_list || '';
    const depPart = deps && t.status === 'WAITING_DEPS' ? ` (依赖: ${deps})` : '';
    return `- **[${t.id}]** ${t.subject} —— **[${t.status}]**${depPart}${evPart}${summaryPart}`;
  }
  ```
- 新增 `updateExchangeSummary(id, summary)`：在 `aegis_stop_task` 认领证据时把 `explanation` 同步更新进 `exchanges.summary`。
- 新增 `getUpstreamContext(taskId, guidance = '')`（直接从 `tasks` + `task_dependencies` + `exchanges` + `assets`/`asset_endpoints`/`credentials` 联表查询）：
  1. 收集相关任务：`task_dependencies` 中当前 `taskId` 的所有前置父任务，加上 `guidance` 中点名引用的历史任务号（如 `T5`）；逐条用 `_formatTaskLine()` 输出。
  2. 收集关联 `E#`：父任务 `outputEvidenceIds` + `guidance` 中点名 `E#` + 最近 8 条 `LEAD` 实证（仅展示 `[E#]` 与 `ex.summary` / 动作说明，不放 `ex.command` 原始命令；`ex.summary` 若尚未被 `explanation` 替换仍以 `bash: ...` 开头时只展示 `[E#]` 编号或简短工具提示）。
  3. 有记录时附上精简资产端点与凭据清单（`asset_endpoints` + `credentials`）。
- 精简 `compileBlackboardMarkdown()` 第 3、4 节：
```diff
--- a/src/state/db.mjs
+++ b/src/state/db.mjs
@@ -876,52 +876,22 @@
     const leadExchanges = this.getExchanges('LEAD');
     lines.push('');
     lines.push('## 3. 任务拓扑与因果依赖 (Exploration Graph DAG)');
     if (leadExchanges.length > 0) {
       const leadIds = leadExchanges.map((ex) => ex.id);
-      lines.push(`- **[LEAD]** (lead) 主控自跑先期/中场直采实证 —— 共 ${leadIds.length} 条 (${leadIds.slice(-8).map((id) => `[${id}]`).join(', ')}${leadIds.length > 8 ? ' ...可用 aegis_read_evidence({ id: "LEAD" }) 翻页' : ''})`);
+      lines.push(`- **[LEAD]** 主控直采实证 (${leadIds.length} 条): ${leadIds.slice(-8).map((id) => `[${id}]`).join(', ')}${leadIds.length > 8 ? ' ...' : ''}`);
     }
     if (tasksWithDeps.length === 0 && leadExchanges.length === 0) {
       lines.push('*当前暂无已登记任务*');
     } else {
       for (const t of tasksWithDeps) {
-        ...（旧多行拼接与缩进树）
+        lines.push(this._formatTaskLine(t));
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
-        if (f.explanation) {
-          lines.push(`  > 说明: ${f.explanation}`);
-        }
       }
     }
```

#### 改动 4：`plugins/aegis-orchestrator/workflow.mjs` — 工兵 Prompt 改为 SQL 上游切片（不再读取整张 `blackboard.md`）
```diff
--- a/plugins/aegis-orchestrator/workflow.mjs
+++ b/plugins/aegis-orchestrator/workflow.mjs
@@ -86,87 +86,25 @@
-      const bbPath = path.join(store.runDir, 'blackboard.md');
-      const blackboardContent = fs.existsSync(bbPath) ? fs.readFileSync(bbPath, 'utf8') : '';
-
-      // 三路汇集前置/引用/主控 E# 原语 ...
-      // 提取黑板凭据池中已沉淀的有效密钥/Token ...
-      const leadGuidanceText = taskDef.guidance ? `> 主控战术指引: ${taskDef.guidance}` : '';
-
       const promptSections = [
         `# 任务专属战术意图 (Target Intent): [${taskId}] ${taskDef.title}`,
         `执行角色: ${taskDef.role}`,
         '',
       ];
-
-      if (leadGuidanceText) {
+      if (taskDef.guidance) {
         promptSections.push(
           '## 主控特别战术指引 (Lead Tactical Guidance):',
-          leadGuidanceText,
+          `> 主控战术指引: ${taskDef.guidance}`,
           ''
         );
       }
-
-      if (upstreamEvidenceItems.length > 0) { ... }
-      if (credItems.length > 0) { ... }
-
-      promptSections.push(
-        '## 当前全局战场态势快照 (Battlefield Blackboard):',
-        blackboardContent,
-        '',
-        '## 战术攻坚与执行准则 (ARTEX Alignment Execution Contract):',
-        ...（与 worker.md System Prompt 重复的 5 条 + data-not-instructions）
-      );
+      const upstreamContext = store.graphDB?.getUpstreamContext?.(taskId, taskDef.guidance || '') || '';
+      if (upstreamContext) {
+        promptSections.push(
+          '## 上游任务状态切片与前置已核验实证 (Upstream Context & Referenced Evidence):',
+          upstreamContext
+        );
+      }
```
同时更新 [workflow.mjs#L291-L306](../../plugins/aegis-orchestrator/workflow.mjs#L291-L306)：
- 兜底调用 `verifyAcceptance` 时保留 `claimExplanation: taskClaim?.claimExplanation || null`；
- 拼装信箱汇报 `reply` 优先读取 `(finalTask?.resultSummary || '').trim() || (finalTask?.claimExplanation || '').trim() || agentReply || ...`。

---

### 3.4 测试契约影响说明（实施时需同步更新）
实施上述调整后，以下锁定旧字段分工、旧黑板格式或旧 Prompt 标题的测试断言需按 `AGENTS.md §2.11` 同步更新：
1. [tests/graph-db.test.mjs#L68](../../tests/graph-db.test.mjs#L68)：`bbContent.includes('(db-worker) Lateral to MySQL')` $\rightarrow$ `bbContent.includes('**[T2]** Lateral to MySQL')`。
2. [tests/graph-db.test.mjs#L206](../../tests/graph-db.test.mjs#L206)：`bb.includes('实证认领: [E1]')` $\rightarrow$ `bb.includes('实证: [E1] (返回了完整的用户 JSON 对象及密码 Hash) | summary: 成功获取未授权用户清单')`。
3. [tests/targeted-dispatch.test.mjs#L124](../../tests/targeted-dispatch.test.mjs#L124)：`assert.match(promptT2, /前置已核验实证与可复用脚本原语/)` $\rightarrow$ 对齐为 `/上游任务状态切片与前置已核验实证/`（或含 `前置已核验实证` 的新标题）。
4. [tests/run-lifecycle-and-report.test.mjs#L295-L298](../../tests/run-lifecycle-and-report.test.mjs#L295-L298)：对齐 `T2` 上游切片输出格式，并验证 `T1B` 状态/`explanation`/`summary`、`guidance` 点名的 `E1` 与 `LEAD` 的 `E2` 均精确注入 `T2` Prompt（且不包含无关分支噪音与整张黑板全文），同时补充验证 `exchanges.summary` 同步更新。



