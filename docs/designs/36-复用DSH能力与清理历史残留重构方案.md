# 36. 复用 DSH / 标准库能力与清理历史残留重构方案

> **动机**：遵循 `AGENTS.md §2.4`（增一减一、把握核心、拒绝自造重复轮子），排查主流程对底层框架、标准库及仓库内既定常量的复用机会，剔除手写替代与 Pi 历史依赖残留。

---

## 1. 四项复用与清理项

| 序号 | 问题 / 自造逻辑 | 复用目标 / 处理动作 | 涉及文件 |
| :--- | :--- | :--- | :--- |
| **1** | 启动时手写 `fs.readdirSync` + 正则剥除 YAML frontmatter 再调 `ctx.skills.register` | [`scripts/harness-setup.mjs`](../../scripts/harness-setup.mjs#L86-L90) 已将 `skills/` 软链至 `.dsh/skills`，DSH 内置 `@deepseek-ai/dsh-skill-filesystem` 原生支持 `.dsh/skills` 自动发现、YAML 解析、监听与 `references/` 路径定位；删除插件内手扫注册并将 `'skills'` 从 `inject` 移除 | [`plugins/aegis-orchestrator/index.mjs`](../../plugins/aegis-orchestrator/index.mjs) |
| **2** | `aegis_record_asset` 用正则拆主机名并兜底读 `scope.targetUrl`（既重复造轮子，又会在模型误填 URL 未填 `port` 时静默丢端口） | **直接信任 AI 按 Schema 传入纯 `host`**：删除正则与 `extractHostname` 猜测逻辑，空 `host` 直接报 `AEGIS_HOST_REQUIRED` | [`plugins/aegis-orchestrator/tools/handlers.mjs`](../../plugins/aegis-orchestrator/tools/handlers.mjs) |
| **3** | 多处手写 `['VERIFIED', 'UNVERIFIED']`，且 `aegis-distill` 漏判 `UNVERIFIED` 分支 | 将 `SEALED_TASK_STATUS = ['VERIFIED', 'UNVERIFIED']` 下沉至 [`src/state/db.mjs`](../../src/state/db.mjs) 导出并在 `store.mjs` 透传；统一在 `db.mjs`、`workflow.mjs` 与 `aegis-distill/index.mjs` 复用 | [`src/state/db.mjs`](../../src/state/db.mjs)、[`src/state/store.mjs`](../../src/state/store.mjs)、[`plugins/aegis-orchestrator/workflow.mjs`](../../plugins/aegis-orchestrator/workflow.mjs)、[`plugins/aegis-distill/index.mjs`](../../plugins/aegis-distill/index.mjs) |
| **4** | 主 `package.json` 的 `dependencies` 仍保留 6 个旧 Pi 时代依赖（全仓生产与测试已零引用） | 从 `dependencies` 移除 `@earendil-works/pi-*`（4 个）、`pi-subagents`、`typebox`；工具定义完全依赖 `@deepseek-ai/dsh-tools` / `@deepseek-ai/schemastery` | [`package.json`](../../package.json) |

---

## 2. 经排查刻意保持自实现（不强制套用外部包）的边界

- **按编号切片查询（`sliceLines` / `paginateItems`）**：`@deepseek-ai/dsh-spill` 仅定义大文本落盘契约（`saveText`），不包含 `E#/T#/F#/O#/H#/R#/A/C` 编号与 SQLite 分页过滤语义，保留在 [`handlers.mjs`](../../plugins/aegis-orchestrator/tools/handlers.mjs)。
- **派生 Markdown 同步写盘**：真相源为 SQLite WAL（`graph.db`），`blackboard.md` / `report.md` 仅为同步派生视图；`@deepseek-ai/dsh-atomic-write` 为异步 Promise 接口，不值得把全仓同步投影链路强改为异步。
- **`getKnowledgeCatalog(rootDir)` 读取技能摘要**：[`src/core/distill.mjs`](../../src/core/distill.mjs) 需在无 Cordis / DSH 运行时环境的单测与独立目录中工作，保留直接读盘解析逻辑。

---

## 3. 追加收口：取消 `aegis_stop_task` 静默猜改与硬编码兜底

与 `aegis_record_asset` 信任 Schema 同原则，顺手清理 [`handlers.mjs`](../../plugins/aegis-orchestrator/tools/handlers.mjs) 中 `aegis_stop_task` 的 4 处静默兜底/放行逻辑：
1. **去掉 `taskId || 'T1'` 默认值**：未传 `taskId` 直接 `REJECT`，防止非 `T1` 任务误打到 `T1`；
2. **去掉 `evidenceId` 静默替换末尾证据**：`evidenceId` 必须属于当前任务的 `outputEvidenceIds`，否则直接 `REJECT` 并提示可选编号，杜绝 `explanation` 被写入错误证据；
3. **去掉 `discoveredEndpoints` 别名与 `parseJsonArray` `tolerant` 吞错分支**：统一按 Schema 字段 `discoveredEndpointsJson` 走严格 `parseJsonArray` 校验；
4. **去掉 `store.addFinding` 的 `'127.0.0.1'` 硬编码兜底**：直传 `task.targetAssetId`，由 [`store.mjs`](../../src/state/store.mjs) 统一按 `assetId -> task.targetAssetId -> scope.targetUrl -> '127.0.0.1'` 顺位回落。

> **后续演进**：将 `tasksJson` / `taskIdsJson` / `discoveredEndpointsJson` 升级为 DSH 原生 `type: 'array'` Schema（含 `ToolArgsError` 前置校验）已落地并记录于 [37-工具参数原生数组Schema重构diff方案.md](37-工具参数原生数组Schema重构diff方案.md)。



