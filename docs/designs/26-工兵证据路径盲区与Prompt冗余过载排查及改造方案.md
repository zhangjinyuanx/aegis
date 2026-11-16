# 26-废弃上下文路径透传、全面收敛为按编号查询 (`aegis_read_evidence`) 改造方案

> 现场实例：`20261116-163450-b9lx-aegis`（`worker-t11` / `T1`~`T11`） | 状态：待确认后实施（仅更新文档，暂未修改源码） | 日期：2026-11-16

---

## 一、 问题复盘：把磁盘路径塞进上下文为何注定失控？

在 25 号方案落地后，“主控能找到日志了，工兵又找不到了”（[`20261116-163450-b9lx-aegis`](file:///home/jinyuan/aegis/runs/20261116-163450-b9lx-aegis/blackboard.md)），根源不是某一段文案没写够，而是**让模型用 `read(file_path)` 读证据，被迫把越来越多的磁盘路径塞进上下文**：

| 膨胀/失效点 | 25 号方案做法 | 在 `20261116-163450` 中的真实后果 |
| :--- | :--- | :--- |
| [`db.mjs:475-483`](file:///home/jinyuan/aegis/src/state/db.mjs#L475-L483) | `blackboard.md` 新增 `## 5. 实证原件索引` 列出全量 `file_path` | 140 条证据即占 **309 行 / 31 KB（整份黑板的 88%）**，随命令数无限线性膨胀，每次读黑板都在烧上下文 |
| [`workflow.mjs:81-145`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/workflow.mjs#L81-L145) | 全量内联 `blackboard.md` + 全部前置 `文件路径 runs/.../E#.log` | `worker-t11` 首条 Prompt 高达 **39,988 字符**；11 个工兵中 10 个 `read=0`，`T11` 仍在 [`E142`](file:///home/jinyuan/aegis/runs/20261116-163450-b9lx-aegis/evidence/E142-bash.log) 跑 `cd /root; find / -name "E137*"` 卡死 60 秒 |
| [`index.mjs:292-316`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/index.mjs#L292-L316) | 主控 Turn 1 注入 `[Aegis 运行时路径]` | 路径拼装逻辑只覆盖 Lead、不覆盖子工兵；即使注入相对路径，工兵在靶机/宿主机切换时仍容易困惑 `cwd` |
| [`index.mjs:499`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/index.mjs#L499) & [`workflow.mjs:405-433`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/workflow.mjs#L405-L433) | 每条命令回显和战报邮件都附带 `runs/.../evidence/E#-tool.log` | 智能体原本只关心编号 `E137` / `T10` / `BLACKBOARD`，却被迫记住长路径再去猜工作目录 |

### 一句话核心设计原则
**对标 ARTEX 分层存储：常规证据原文（≤256 KB）直接存进 SQLite `graph.db` 的 `exchanges.content` 列（超长溢出或报告引用才保留磁盘 `.log`）；主控与工兵的 LLM 上下文中彻底不传证据文件路径，统一通过 `aegis_read_evidence({ id, offset, limit })` 按编号直接查库读取。**

### 修改后的流转架构图

```mermaid
flowchart TD
  U["Root Turn 1 用户输入"] -->|"agent/pre-step 仅建 Run"| S["AegisStateStore + SQLite (graph.db)"]
  S -->|"不注入任何路径进上下文"| L["Lead 主控智能体"]
  L -->|"aegis_plan_tasks / aegis_dispatch_task"| W["Worker 工兵"]

  W -->|"bash / 侦察命令"| E["installAutoEvidenceCapture"]
  E -->|"写 SQLite exchanges(含<=256KB正文) + 归档.log"| S
  E -->|"仅回显纯编号 [E137]"| W

  W -->|"上游 Prompt 只含 [E#] + 摘要 (~4KB)"| Q["aegis_read_evidence(id, offset, limit)"]
  L -->|"战报 Mailbox 只含 [E#] + 步骤摘要"| Q

  Q -->|"E137"| QE["优先直读 graph.db exchanges.content (超256KB兜底读盘)"]
  Q -->|"T10"| QT["列任务 T10 完整 E# 清单 + stopReason"]
  Q -->|"F1 / O2 / H1 / R3 或 F/O/H/R"| QB["统一查 blackboard 详情或分类清单"]
  Q -->|"BLACKBOARD"| QBB["返回 1~4 节精简黑板 + O/H/R 计数提示"]
```

---

## 二、 精准到代码的实施方案

> 遵循 `AGENTS.md` 第 4、10、11 条：
> - **做减法、无净膨胀**：新增 1 个 `aegis_read_evidence` 查询工具，同时**整块删除**：`## 5. 实证原件索引` 大表、`[Aegis 运行时路径]` 上下文注入、工具回显 `(原件路径: ...)`、派发/战报中的冗长文件路径；
> - **如实对齐测试**：对 25 号方案遗留的“断言上下文/黑板包含 `relPath` 路径”的旧测试同步重构，绝不保留僵尸路径注入迁就旧断言。

### 改动 1：新增按编号查询工具 `aegis_read_evidence`

#### 1.1 [`plugins/aegis-orchestrator/tools/definitions.mjs`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/tools/definitions.mjs) —— 注册工具 Schema
在 `TOOL_DEFINITIONS` 末尾追加（复用已有 `aegis_read` 习惯的行号分页参数 `offset`/`limit`）：
```diff
       extraGuidance: { type: 'string', description: '可选：主控智能体本次追加的即时战术指令与排查侧重' },
     },
     'aegis_dispatch_task',
   ],
+  [
+    'aegis_read_evidence',
+    '按编号直接读取当前运行的实证原文、黑板记录 (F#/O#/H#/R#)、任务实证清单或全局态势黑板，无需猜测文件路径',
+    {
+      id: {
+        type: 'string',
+        required: true,
+        description: '查询编号：实证 "E137"（命令原始输出）、任务 "T10"（产出 E# 清单）、黑板记录 "F1"/"O2"/"H1"/"R3"（或传 "F"/"O"/"H"/"R" 查该类列表），或 "BLACKBOARD"（全局态势）',
+      },
+      offset: {
+        type: 'number',
+        description: '可选：起始行号（1-based，默认 1；传负数如 -80 表示读取末尾 80 行，仅 E#/BLACKBOARD 生效）',
+      },
+      limit: {
+        type: 'number',
+        description: '可选：最多返回行数（默认 150，最大 500）',
+      },
+    },
+    'aegis_read_evidence',
+  ],
 ];
```

#### 1.2 [`plugins/aegis-orchestrator/roles.mjs`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/roles.mjs#L27-L39) —— 同时授权给 `lead` 与 `worker`
```diff
 const COMMON_WORKER_TOOLS = [
   'aegis_record_asset',
   'aegis_record_credential',
   'aegis_stop_task',
+  'aegis_read_evidence',
   'bash',
   'read',
   'skill',
 ];
 
 const BASE_ROLE_TOOLS = {
-  lead: ['aegis_plan_tasks', 'aegis_dispatch_task', 'bash', 'read', 'skill'],
+  lead: ['aegis_plan_tasks', 'aegis_dispatch_task', 'aegis_read_evidence', 'bash', 'read', 'skill'],
   worker: COMMON_WORKER_TOOLS,
 };
```

#### 1.3 [`plugins/aegis-orchestrator/tools/handlers.mjs`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/tools/handlers.mjs#L256-L280,L365-L380) —— 实现 `aegis_read_evidence` 并修复 `F#` 双写错位
1. **顺手修复 `aegis_stop_task` 内 `F#` 双图编号错位（第 256-279 行）**：
   - 现状漏洞：`store.addFinding(...)` 内部已向 `graph.db` 写入 `F1`，紧接着第 268 行未传 `id` 又调一次 `db.recordFinding(...)`，导致 `graph.db` 出现重复 `F2`、后续 `F#` 全部错位（实测 `20261116-163450` 里 `graph.db` 存了 `F1..F5` 而 `state.json` 只有 `F1..F4`）。
   - 修复：接住 `const fRes = store.addFinding(...)` 并把 `id: fRes?.finding?.id` 传入 `db.recordFinding(...)`（利用 `ON CONFLICT(id) DO UPDATE` 幂等补齐 `reproductionCommand` 与 `assetId`，保证两边 `F#` 编号严格 1:1 对齐）。
2. **新增 `sliceLines` 分页切片（加单行 12 KB 字符硬上限，防压缩 JS/Base64 单行撑爆上下文）与 `aegis_read_evidence` 处理器**：
```js
function sliceLines(raw, offset = 1, limit = 150, maxChars = 12000) {
  const lines = String(raw ?? '').split(/\r?\n/);
  const totalLines = lines.length;
  const maxLines = Math.min(Math.max(Math.trunc(Number(limit) || 150), 1), 500);
  const rawOffset = Math.trunc(Number(offset));
  const startIdx = Number.isFinite(rawOffset) && rawOffset < 0
    ? Math.max(0, totalLines + rawOffset)
    : Math.max(0, (Number.isFinite(rawOffset) && rawOffset > 0 ? rawOffset : 1) - 1);
  const endLimit = Math.min(totalLines, startIdx + maxLines);
  const out = [];
  let charCount = 0;
  let endIdx = startIdx;
  let charTruncated = false;
  for (let i = startIdx; i < endLimit; i++) {
    let formatted = `${i + 1}: ${lines[i]}`;
    if (charCount + formatted.length > maxChars) {
      if (out.length === 0) {
        out.push(`${formatted.slice(0, maxChars)}... [单行过长已按 ${maxChars} 字符截断]`);
        endIdx = i + 1;
      }
      charTruncated = true;
      break;
    }
    out.push(formatted);
    charCount += formatted.length + 1;
    endIdx = i + 1;
  }
  return {
    totalLines,
    startLine: totalLines === 0 ? 0 : startIdx + 1,
    endLine: endIdx,
    truncated: charTruncated || endIdx < totalLines || startIdx > 0,
    content: out.join('\n'),
  };
}
```
处理器主体（放在 `aegis_record_credential` 之后）：
```js
    async aegis_read_evidence(args = {}, exec = null) {
      const store = requireStore(exec);
      const rawId = String(args.id || '').trim().replace(/^\[|\]$/g, '').toUpperCase();
      if (!rawId) throw new Error('AEGIS_EVIDENCE_ID_REQUIRED: 请传入编号（如 E137、T10、F1/O2/H1/R3 或 BLACKBOARD）');

      if (rawId === 'BLACKBOARD' || rawId === 'BB') {
        const bb = store.state?.blackboard || {};
        const md = store.graphDB?.compileBlackboardMarkdown?.() || '';
        const countsNote = `\n> 黑板附加记录: 观测 O(${bb.observations?.length || 0}) | 假设 H(${bb.hypotheses?.length || 0}) | 门禁审查 R(${bb.reviews?.length || 0}) —— 可传 "O"/"H"/"R" 或具体编号查询\n`;
        return { ok: true, id: 'BLACKBOARD', ...sliceLines(md + countsNote, args.offset, args.limit) };
      }

      const bbMatch = rawId.match(/^([FOHR])(\d+)?$/);
      if (bbMatch) {
        const bucket = { F: 'findings', O: 'observations', H: 'hypotheses', R: 'reviews' }[bbMatch[1]];
        const items = store.state?.blackboard?.[bucket] || [];
        if (!bbMatch[2]) return { ok: true, category: bbMatch[1], count: items.length, items };
        const item = items.find((x) => x.id === rawId);
        return item ? { ok: true, item } : { ok: false, error: `未找到记录 ${rawId}` };
      }

      if (/^T\d+$/.test(rawId)) {
        store.syncAllTasksFromGraph?.();
        const task = store.getTask(rawId);
        if (!task) return { ok: false, error: `未找到任务 ${rawId}` };
        const items = (task.outputEvidenceIds || []).map((eid) => {
          const ev = store.getEvidence(eid);
          const cmd = ev?.metadata?.command ? ev.metadata.command.replace(/\s+/g, ' ').slice(0, 100) : (ev?.summary || '');
          return { id: eid, tool: ev?.tool || 'bash', bytes: ev?.bytes || 0, summary: cmd };
        });
        return {
          ok: true,
          id: rawId,
          title: task.title,
          status: task.status,
          stopReason: task.stopReason || null,
          summary: task.acceptanceNote || task.progress || '',
          evidenceCount: items.length,
          evidence: items,
        };
      }

      const ev = store.readEvidenceContent(rawId);
      if (!ev) return { ok: false, error: `未找到实证 ${rawId}` };
      return {
        ok: true,
        id: ev.id,
        taskId: ev.taskId || null,
        tool: ev.tool,
        command: ev.metadata?.command || '',
        bytes: ev.bytes || 0,
        ...sliceLines(ev.raw, args.offset, args.limit),
      };
    },
```

---

### 改动 2：证据正文进 SQLite (`graph.db`) + 清理上下文与黑板里的冗余路径

#### 2.1 [`src/state/db.mjs`](file:///home/jinyuan/aegis/src/state/db.mjs#L68-L122,L278-L298,L366-L485) & [`src/state/store.mjs`](file:///home/jinyuan/aegis/src/state/store.mjs#L564-L573) —— 对标 ARTEX `exchanges` 存正文并库优先读取
1. **`src/state/db.mjs` 表结构与兼容迁移（第 68-82, 121 行）**：
   - `exchanges` 增加 `content TEXT NOT NULL DEFAULT ''`，构造后追加安全迁移 `try { this.db.exec("ALTER TABLE exchanges ADD COLUMN content TEXT NOT NULL DEFAULT '';"); } catch {}`。
2. **`recordExchange` 内联保存正文（第 278-298 行）并新增 `getExchange(id)`**：
   - 对标 ARTEX `maxInlineBody`：当 `Buffer.byteLength(content, 'utf8') <= 262144`（256 KB）时直接存入 `exchanges.content`；超大体积留空并依赖磁盘 `file_path` 兜底：
   ```js
   const inlineContent = typeof content === 'string' && Buffer.byteLength(content, 'utf8') <= 262144 ? content : '';
   ```
   - `getExchange(id)`：`return this.db.prepare('SELECT * FROM exchanges WHERE id = ?').get(String(id)) || null;`
3. **`src/state/store.mjs` `readEvidenceContent(evidenceId)`（第 564-573 行）改为数据库优先**：
   - 先查 `const dbRow = this.graphDB?.getExchange?.(evidenceId) || null;`；若 `dbRow?.content` 非空直接返回（零文件 I/O，且 `aegis-console` 与 `aegis_read_evidence` 共用此方法）；仅当 `> 256 KB` 未内联或历史旧库无 `content` 时兜底 `fs.readFileSync(ev.filePath, 'utf8')`。
   - 保留 `recordToolEvidence` 同步落盘 `.log`（兼容 `monitor.mjs` 断点校对、`distill.mjs` 与终审报告附件）。
4. **`compileBlackboardMarkdown` 移除全量第 5 节路径表（第 370-371, 467-483 行）**：
   - 删除第 370-371 行无用的 `exchanges` 查询；
   - 第 467-468 行 Finding 改回纯编号 `(实证: \`[${f.evidence_id}]\`)`；
   - 删除第 475-483 行 `## 5. 实证原件索引 (Evidence Files)`（黑板体积从 35.5 KB 永久降至 ~4 KB）。

#### 2.2 [`plugins/aegis-orchestrator/index.mjs`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/index.mjs#L281-L500) —— 删掉路径上下文注入 + `recordExchange` 传入 `content`
1. 第 281-319 行（`restrictLeadSession` 的 `agent/pre-step`）：**删除全部 `[Aegis 运行时路径]` 拼接与 `store.__leadContextInjected` 标记**，仅保留 10 行纯粹的“Root 首条 user 消息到达时确保建 Run”逻辑：
   ```diff
     agent.ctx.on('agent/pre-step', async (payload, next) => {
       const decision = await next();
       if (decision.kind === 'reject' || payload?.signal?.aborted) return decision;
   
       const incoming = payload?.messages || decision.messages || [];
       const hasUserPrompt = incoming.some((m) => m?.source?.kind === 'user');
       if (hasUserPrompt && !runtime.getRunStore(agent) && agent.session?.id) {
         runtime.ensureRunForSession(agent.session.id);
       }
       return decision;
     });
   ```
   - 已核实 `createUserMessage` 全文件仅第 306 行一处使用，同步移除第 15 行导入。
2. 第 482-499 行（`installAutoEvidenceCapture`）：
   - `db.recordExchange({ ..., summary, content: rawContent })` 将命令输出正文同步写入 SQLite；
   - 第 499 行移除路径尾巴：
   ```diff
   -    const noticeText = `\n\n[Aegis 实证库: 已自动收录为证据 ${ev.id}] (原件路径: ${ev.relPath})`;
   +    const noticeText = `\n\n[Aegis 实证库: 已自动收录为证据 ${ev.id}]`;
   ```

#### 2.3 [`plugins/aegis-orchestrator/workflow.mjs`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/workflow.mjs#L90-L132,L404-L434) —— 派发与战报只传递编号 `E#`，不拼文件路径
1. 第 92 行、128 行（工兵派发 Prompt）：
   ```diff
   -            upstreamEvidenceItems.push(`- [${eid}] (前置任务 ${depId} 产出): 文件路径 \`${ev.relPath || ev.filePath}\` - ${ev.summary || ev.tool}`);
   +            upstreamEvidenceItems.push(`- [${eid}] (${depId} / ${ev.tool}): ${ev.summary || ev.tool}`);
   ```
   ```diff
   -          '前置任务已将探测到的端点、截获凭据或分析结果落盘为以下证据文件，可直接用 read 或 bash 查看：',
   +          '前置任务已产出以下实证编号；如需查看原始输出，请直接调用 aegis_read_evidence 按编号（如 id: "E1"）读取：',
   ```
2. 第 405-433 行（工兵完成后给 Lead 的 Mailbox 战报）：
   ```diff
   -          const bbRelPath = path.relative(AEGIS_ROOT, path.join(store.runDir, 'blackboard.md')) || `runs/${store.runId}/blackboard.md`;
              const stepLines = allEvIds.map((eid) => {
                const ev = store.getEvidence(eid);
   -            const rel = ev?.relPath || `runs/${store.runId}/evidence/${eid}-bash.log`;
                const cmdHint = ev?.metadata?.command ? ev.metadata.command.replace(/\s+/g, ' ').slice(0, 70) : (ev?.summary || '');
                const sizeHint = ev?.bytes ? ` (${ev.bytes}B)` : '';
   -            return `  - [${eid}] ${cmdHint}${sizeHint} -> \`${rel}\``;
   +            return `  - [${eid}] ${cmdHint}${sizeHint}`;
              });
   ```
   战报正文同步删去 `- 态势黑板: \`${bbRelPath}\``，第 423 行与第 433 行改用编号指引：
   - `- 尝试步骤与实证编号 (可用 aegis_read_evidence 按编号读取):`
   - `请主控智能体（Lead）基于上述完整总结评估态势；如需核查任意 E# 原始输出或最新黑板，请直接调用 aegis_read_evidence({ id: "E#" | "BLACKBOARD" })。`

---

### 改动 3：提示词对齐（删去路径引导，统一引导 `aegis_read_evidence`）

1. [`plugins/aegis-orchestrator/prompts/lead.md:56`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/prompts/lead.md#L56)：
   ```diff
   -- **直接 `read` 核查黑板与实证原件**：当前实战的 `blackboardPath`（`runs/<runId>/blackboard.md`）已于开局上下文给出，每轮战报亦附带工兵总结与各 `E#` 原件相对路径；需核查原始命令输出或全局进展时，**一律直接调用 `read` 读取对应路径，严禁用 `bash`/`find` 搜索文件系统或写脚本拆 `state.json`**。
   +- **按编号直接查阅实证与黑板**：需核查工兵原始命令输出、任务实证清单、`F#/O#/H#/R#` 黑板记录或最新全局态势时，**一律直接调用 `aegis_read_evidence`（传 `id: "E#"` / `"T#"` / `"F#"` / `"O#"` / `"H#"` / `"R#"` 或 `"BLACKBOARD"`，支持 `offset`/`limit` 分页与负数 `offset` 读末尾），严禁用 `bash`/`find` 搜索日志目录或拆 `state.json`**。
   ```
2. [`plugins/aegis-orchestrator/prompts/roles/worker.md:27-30`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/prompts/roles/worker.md#L27-L30)：
   在第 5 条末尾增加：
   `- 查阅前置或历史实证 [E#] / 任务 [T#] / 黑板记录 [F#/O#/H#/R#] / 全局黑板 BLACKBOARD 时，直接调用 aegis_read_evidence 按编号读取（无需用 bash 搜寻宿主机日志目录）。`

---

### 改动 4：回归测试同步重构（遵循 `AGENTS.md` 第 11 条如实说明）

由于 25 号方案曾将“路径写入上下文与黑板索引”作为验证目标，本次重构改为“按编号查询、零路径入上下文”，以下 3 个测试需同步更新契约断言：
1. [`tests/run-lifecycle-and-report.test.mjs`](file:///home/jinyuan/aegis/tests/run-lifecycle-and-report.test.mjs#L115-L182)：
   - 保留“空启动 0 目录、仅 Root 首轮 user pre-step 建 Run、保留 `transcript.jsonl`、`INTERRUPTED` + 步骤总结完整战报”；
   - 将原第 115-118 行“Turn 1 上下文包含 `runs/.../blackboard.md` 与 `evidence/`”替换为验证**不再往 Turn 1 塞路径**，且 Lead 与 Worker 均可通过 `runtime.toolHandlers.aegis_read_evidence` 按 `id: "E1"`、`offset: -1`（倒数读尾）、`id: "T1"`、`id: "O1"/"H1"/"R1"`（及分类列表 `"H"`）、`id: "BLACKBOARD"` 准确读取内容；
   - 战报断言改查包含 `E1` 与步骤摘要，不再检查文件路径尾巴。
2. [`tests/graph-db.test.mjs`](file:///home/jinyuan/aegis/tests/graph-db.test.mjs#L164,L192-L193)：
   - 继续断言 SQLite `exchanges.file_path === 'runs/test/evidence/E2-bash.log'`，并新增断言 `exchanges.content` 内联写入且 `getExchange('E2').content` 完整读回（超 256 KB 留空走文件兜底）；
   - 将第 192-193 行“黑板文本含 `runs/test/evidence/E2-bash.log`”改为断言黑板保留 `(实证: `[E2]`)` 且不包含 `## 5. 实证原件索引`。
3. [`tests/auto-evidence-capture.test.mjs`](file:///home/jinyuan/aegis/tests/auto-evidence-capture.test.mjs#L86-L107)：
   - 继续断言 `store` / `exchanges[0].file_path` 与磁盘 `.log` 原件真实落盘，并验证 `exchanges[0].content` 已写入 SQLite；
   - 第 89、106 行改为断言工具回显与 `blackboard.md` 只出现 `E#` 编号而不膨胀拼接文件路径，即使移除内存/或通过 `store.readEvidenceContent` + `aegis_read_evidence` 也能优先直接从 SQLite 读回原文。

---

## 三、 净增减账本与预期效果

| 维度 | 变化 |
| :--- | :--- |
| **代码量** | 工具与 DB 内联读写新增 ~65 行（含 `F#` 错位修复），同时删去 `index.mjs` `[Aegis 运行时路径]` (-28 行)、`db.mjs` 第 5 节索引 (-12 行)、`workflow.mjs` 路径拼装 (-5 行)，整体净增极小 |
| **上下文大小** | `blackboard.md` 从 **35.5 KB 降至 ~4 KB**（不再随命令数增长）；`T11` 级别工兵首条 Prompt 删除全量路径列表；工具回显与战报不再刷屏长路径 |
| **根治盲找与单库自洽** | `exchanges.content` 直存 `graph.db`（≤256 KB），`aegis_read_evidence` 与 Web 控制台统一数据库优先读取；Lead 与所有 Worker 无关 `cwd` 切换，直接按编号 1 步直达原文 |
