# 30. 架构二次瘦身方案：直查 SQL 与历史兼容退场

## 1. 背景与现状度量

经 25~29 号重构后，Aegis 运行时真相源已全面统一到 `graph.db`，状态双写与路径污染隐患已基本消除。但从代码体量与过渡层来看，核心模块仍偏重：

| 文件 | 当前行数 | 主要承载包袱 |
| --- | --- | --- |
| [src/state/db.mjs](../../src/state/db.mjs) | 1065 行 | 12 张表维护 + 全量 `exportSnapshot()` + 每次写入触发 `compileBlackboardMarkdown()` |
| [plugins/aegis-orchestrator/workflow.mjs](../../plugins/aegis-orchestrator/workflow.mjs) | 712 行 | 动态 `dispatchTaskWave` 与控制台静态入口 `startWorkflow` 并存 |
| [plugins/aegis-orchestrator/tools/handlers.mjs](../../plugins/aegis-orchestrator/tools/handlers.mjs) | 491 行 | 多处仍通过 `store.state.*` 整包读取状态再做内存筛选 |
| [src/state/store.mjs](../../src/state/store.mjs) | 443 行 | 兼顾 `graph.db` 封装、`state.json` 只读回退 (`_legacyState`) 及证据文件双写镜像 |

本方案目标是**在不改变任何核心门禁与单库行为的前提下**，清理 27 号重构遗留的兼容外壳与冗余副本，使核心代码量进一步收敛。

---

## 2. 三大瘦身目标与代码级改造点

### 2.1 收口 `store.state` 全量快照与旧 `state.json` 兼容壳

#### 现状问题
- 即使只需读取某个字段（如 `scope.targetUrl`、`status`、`sessionId` 或 `READY` 任务列表），[handlers.mjs](../../plugins/aegis-orchestrator/tools/handlers.mjs)、[workflow.mjs](../../plugins/aegis-orchestrator/workflow.mjs)、[monitor.mjs](../../src/core/monitor.mjs)、[gates.mjs](../../src/core/gates.mjs) 与 [index.mjs](../../plugins/aegis-orchestrator/index.mjs) 仍习惯访问 `store.state.*`。
- 每次写库清空 `_cachedSnapshot` 后，下次读任意一个属性都会触发 [db.mjs](../../src/state/db.mjs#L882) `exportSnapshot()` 重新查询全库 9 张表并反序列化 JSON。
- [store.mjs](../../src/state/store.mjs#L92-L103) 为 27 号之前的旧 `runs/` 目录保留了 `state.json` 读取与 `_legacyState` 分支。

#### 改造动作
1. **增加轻量单点查询 API（替代读取 `store.state`）**：
   - 在 `AegisStateStore` / `AegisGraphDB` 上对齐常用单点读接口：`getStatus()`、`getScope()`、`getSessionId()`、`getTasksByStatus(status)`（例如 `READY`、`RUNNING`），直接走单条 SQL `SELECT`，避免全图 `exportSnapshot()` 重建；
   - 将 [handlers.mjs](../../plugins/aegis-orchestrator/tools/handlers.mjs)（`store.state.tasks.filter(...)`、`store.state.scope?.targetUrl`）、[workflow.mjs](../../plugins/aegis-orchestrator/workflow.mjs#L406-L407)、[monitor.mjs](../../src/core/monitor.mjs#L39-L111) 与 [index.mjs](../../plugins/aegis-orchestrator/index.mjs#L315) 逐一迁移至轻量查询，将 `exportSnapshot()` 收缩为**仅供 `aegis-console` / `eval-runner` / `generator.mjs` / `distill.mjs` 使用的只读导出函数**。
2. **明确 `state.json` 兼容退场时机**：
   - 当不再需要读取 27 号之前产生的历史 `runs/` 目录时，删除 [store.mjs](../../src/state/store.mjs#L92-L103) 的 `state.json` 回退分支与 `_legacyState` 字段，以及 [scripts/eval-runner.mjs](../../scripts/eval-runner.mjs#L184-L190)、[plugins/aegis-console/index.mjs](../../plugins/aegis-console/index.mjs) 中的旧目录回退判断。

---

### 2.2 消除全表重渲染与磁盘重复副本

#### 现状问题
1. **`compileBlackboardMarkdown()` 高频写盘**：在 [db.mjs](../../src/state/db.mjs) 中，登记任务、更新状态、记录资产、记录凭据、登记结论都会同步重算整张 `blackboard.md` 并覆盖写盘；而实际消费方仅在工兵开局拼装（[workflow.mjs](../../plugins/aegis-orchestrator/workflow.mjs#L81)）、Lead 查询 `BLACKBOARD`（[handlers.mjs](../../plugins/aegis-orchestrator/tools/handlers.mjs#L417)）或终态导出时读取。
2. **`evidence/*.log` 双写冗余**：[store.mjs](../../src/state/store.mjs#L330) 在把原始回显内联写入 `graph.db` 的 `exchanges.content` 后，仍然每次同步向磁盘写入一份 `runs/<runId>/evidence/E#-bash.log`。目前仅有 [scripts/eval-score.mjs](../../scripts/eval-score.mjs#L181-L185) 与 [src/core/distill.mjs](../../src/core/distill.mjs) 依赖该物理文件。

#### 改造动作
1. **`blackboard.md` 改为按需/懒刷新投影**：
   - 保留 `compileBlackboardMarkdown()` 内存编译逻辑供 `aegis_read_evidence({ id: 'BLACKBOARD' })` 与 `dispatchTaskWave` 即时读取；仅在轮次结束或 `generateRunReport()` 时统一刷新磁盘 `blackboard.md` 文件，去掉每次单条 SQL 写入时对整份 Markdown 文件的重复盘 I/O。
2. **`evidence/*.log` 退场为可选/延迟导出**：
   - 让 [scripts/eval-score.mjs](../../scripts/eval-score.mjs#L181-L185)（当传入 DB 导出的 `ev.content` 时优先使用内联正文，缺失时回落 `readFile(ev.filePath)`）与 [src/core/distill.mjs](../../src/core/distill.mjs) 直接消费 `exchanges.content`；
   - 确认所有下游评测与报告工具不再依赖散落日志文件后，停止默认同步写 `evidence/E#-*.log`，改为仅超过 256KB 的大输出外置落盘，或在导出报告时按需一键导出。

---

### 2.3 剥离或精简 `workflow.mjs` 中的 `startWorkflow` 静态调度主循环

#### 现状问题
- 目前真实多智能体演练全部由对话入口 `aegis_plan_tasks` → `dispatchTaskWave` → `agent/status (idle)` 自动收敛驱动。
- [workflow.mjs](../../plugins/aegis-orchestrator/workflow.mjs#L525-L712) 仍维护了一整套面向 Web `/api/start` 的长生命周期协程 `startWorkflow`（及配套 `waitForTurnSlot` / `autoExpandGraph` 等辅助函数，约 190 行），与 `dispatchTaskWave` 并发调度与状态收口逻辑形成两套入口；而 [plugins/aegis-console/index.mjs](../../plugins/aegis-console/index.mjs#L135) 的 `/api/start` 与 [tests/dynamic-workflow.test.mjs](../../tests/dynamic-workflow.test.mjs) 是其仅剩调用方。

#### 改造动作
1. 若 Web 控制台 `/api/start` 统一收敛到主会话发消息触发 `aegis_plan_tasks`（与真实 CLI/Web 对话保持单一控制流），则可整体移除 `startWorkflow` 及其私有辅助循环（直接减少 [workflow.mjs](../../plugins/aegis-orchestrator/workflow.mjs) 约 1/4 体量），并同步按 `AGENTS.md` 第 11 条清理对应围绕 `startWorkflow` 编写的旧测试。
2. 若仍需保留外部编程触发入口，则将 `startWorkflow` 中重复的轮询等待逻辑精简为直接复用 `drainActiveDispatches()` + `settleRunIfComplete()`，禁止在 `workflow.mjs` 内另起独立阶段控制流。

---

## 3. 实施节奏建议（按风险由低到高）

1. **阶段 A（零破坏内聚瘦身）**：抽薄 `store.state` 单点高频读取 + `blackboard.md` 懒落盘。
2. **阶段 B（统一评测与报告数据源）**：`eval-score.mjs` / `distill.mjs` 支持直接消费 `exchanges.content`，实现 `evidence/*.log` 仅超大文件外置落盘。
3. **阶段 C（历史包袱退场，需用户确认后执行）**：移除 `_legacyState` (`state.json`) 兼容分支与评估/重构 `startWorkflow` 入口，同步更新单测契约。

