# 51-会话与 RunID 绑定及黑板 UI 多会话隔离重构方案

> **状态**：已落地 (IMPLEMENTED)  
> **涉及文件**：`plugins/aegis-console/client.js`、`plugins/aegis-console/index.mjs`、`plugins/aegis-distill/index.mjs`、`plugins/aegis-orchestrator/index.mjs`、`plugins/aegis-orchestrator/workflow.mjs`

---

## 1. 查证结论与旧逻辑症结

1. **DSH 插槽直接提供 `sessionId`**：
   - 核查 `@deepseek-ai/dsh-client-ui-conversation` 与 `@deepseek-ai/dsh-experimental-client-ui-agent-team` 可确认，`conversation.session.header.actions` 插槽组件会直接收到宿主传入的 **`{ sessionId }`** prop。
2. **旧逻辑为什么串台且繁琐**：
   - `aegis-orchestrator` 后端其实已通过 `session.link`、`runtime.runsBySession`、`runtime.sessionToRoot` 完成了 `sessionId ↔ runId` 一一绑定。
   - 但 `aegis-console`（前端未传 `sessionId`）、`aegis-distill`、`workflow.mjs` 却共同依赖**全局单例 `runtime.store`**，且前端切换历史记录 `switch_run` 会直接覆写服务端全局 `runtime.store`，导致：
     - 切换历史会话或新建空白会话时，黑板 UI 依然死盯上一个全局 `runId`；
     - 在后台有演练运行时于 UI 切换查看历史记录，会导致 `aegis-distill` 与部分 `workflow` 动作串台读取/写入错误的 `store`。

---

## 2. 彻底去全局化重构方案（废除 `runtime.store` 主数据源）

### 2.1 前端黑板 UI：跟随 `sessionId`，局部只读切换（`plugins/aegis-console/client.js`）
1. `EvidenceBlackboardTrigger({ sessionId })` 接收宿主传入的 `sessionId`，并透传给 `EvidenceBlackboardContent({ sessionId, ... })`。
2. 增加前端局部状态 `overrideRunId`（默认为 `null`）：
   - 当 `sessionId` 发生变化（用户切换到另一会话）时，`useEffect` 自动重置 `setOverrideRunId(null)`，并清空旧 `evDetail`；
   - 用户在顶部下拉框切换历史记录时，仅在前端设置 `setOverrideRunId(e.target.value)`，**不再发 POST `switch_run` 改动服务端状态**。
3. 所有只读接口自动带上下文参数：
   - 查询优先级：`overrideRunId ? "runId=..." : (sessionId ? "sessionId=..." : "")`；
   - `GET /aegis-api/state?...` 与 `GET /aegis-api/evidence?id=...&...` 均携带对应参数；
   - 当返回 `state === null`（例如新开的空白会话尚未触发过 Aegis 演练）时，UI 清晰显示“当前会话尚未启动演练（或从右上角选择历史记录）”，不再错显示其他会话黑板。

### 2.2 控制台后端：按参数无状态解析，废除 `switch_run`（`plugins/aegis-console/index.mjs`）
1. 实现统一解析函数 `resolveStore({ runId, sessionId })`：
   - **若指定 `runId`**：先从 `runtime.runsBySession` 查找匹配该 `runId` 的活跃 store；未命中则从 `runs/<runId>` 只读加载（可用 LRU/Map 缓存，避免高频轮询重复开闭 SQLite）。
   - **若指定 `sessionId`**：通过 `runtime.sessionToRoot.get(sessionId) || sessionId` 归一化到 Root 会话（若浏览工兵子会话也能自动映射到对应团队的根 `runId`），先查 `runtime.runsBySession.get(rootSid)`，未命中再调 `AegisStateStore.findBySessionId(runtime.rootDir, rootSid)` 查 `session.link`。
   - **均无匹配**：返回 `null`，绝不回退到无关的全局 `runtime.store`。
2. 移除 `POST /aegis-api/action` 中的 `switch_run` 逻辑；`distill_knowledge` / `promote_knowledge` 等动作必须带上前端当前看到的 `runId`（或 `sessionId`）。

### 2.3 知识提炼与工作流：显式绑定 `store` 实例（`aegis-distill` & `workflow.mjs`）
1. **`plugins/aegis-distill/index.mjs`**：
   - `triggerAutoDistill(store, reason)` 改为显式接收 `store` 参数，不再读取全局 `runtime.store`。
   - 在 `store.on('completed')` / `store.on('change')` 闭包中直接绑定该 `store`；在 `ctx.on('agent/status')` 触发 `idle` 时，通过 `runtime.getRunStore(agent)` 精确反查该 Agent 所属的 `store`。
   - 新增由 `orchestrator` 在 `ensureRunForSession` 建好/加载 `store` 后调用 `runtime.onStoreReady?.(store)`，立刻完成事件挂载，彻底消除“等 idle 才补绑”的竞态。
2. **`plugins/aegis-orchestrator/workflow.mjs`**：
   - `actions.distillKnowledge({ runId, sessionId })` / `actions.promoteKnowledge({ runId, sessionId, ... })` 显式解析目标 `store`，不再回退全局 `runtime.store`。

---

## 3. 实施与验收标准

| 步骤 | 改动范围 | 验收方式 |
|---|---|---|
| 1 | 重构 `aegis-console` 前后端，支持 `sessionId`/`runId` 隔离查询并移除 `switch_run` 全局污染 | 新增测试：两个并行 session 互不串台；切换历史 sessionId 自动返回对应 runId；空白 session 返回 null |
| 2 | 重构 `aegis-distill` 与 `workflow.mjs`，移除核心路径对全局 `runtime.store` 的依赖 | 运行全量 `npm test`（含 Distill 与多会话并发测试）全部通过 |

