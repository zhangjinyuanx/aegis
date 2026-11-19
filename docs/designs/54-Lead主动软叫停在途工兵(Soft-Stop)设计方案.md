# 54-Lead 主动软叫停在途工兵 (`Soft-Stop`) 设计方案

> **状态**：待确认实施 (PROPOSED)  
> **关联基础**：[22-工兵抢占式打断唤醒与法定完成驱动生命周期重构方案.md](file:///home/jinyuan/aegis/docs/designs/22-工兵抢占式打断唤醒与法定完成驱动生命周期重构方案.md)  
> **涉及文件**：`plugins/aegis-orchestrator/tools/definitions.mjs`、`plugins/aegis-orchestrator/tools/handlers.mjs`、`plugins/aegis-orchestrator/roles.mjs`、`plugins/aegis-orchestrator/workflow.mjs`、`plugins/aegis-orchestrator/prompts/lead.md`

---

## 1. 目标与适用场景（仅模式 1：提前软叫停）

当并行工兵 A 提前交卷唤醒 Lead 后，Lead 若判断另一个仍在运行的慢任务 B（如长时间枚举、轮询等待）**已失去继续执行的必要**，可主动发起**软叫停**：
- 不直接硬杀丢弃现场，而是抢占中止工兵 B 当前耗时工具，注入 Lead 叫停原因并触发其收尾交卷（保留已落盘 `E#` 并调用 `aegis_stop_task`）。

---

## 2. 架构与接口设计（复用现有收尾通道，极简零冗余）

### 2.1 新增 Lead 专属工具：`aegis_interrupt_task`
- **权限**：仅加入 `ROLE_ALLOWED_TOOLS.lead`（`roles.mjs`），工兵不可调用。
- **参数 Schema（`definitions.mjs`）**：
  - `taskId`（`string`, `required: true`）：要提前软叫停的在途任务编号（如 `T2`）；
  - `reason`（`string`, `required: true`）：叫停原因（将直接透传给工兵收尾提示，如“前置钥匙已由 T3 取得，无需继续枚举”）。

### 2.2 异步触发与复用 `workflow.mjs` 现有收尾状态机
1. **在 `awaitSpawnedTask` 的 `activeEntry` 挂载触发器**：
   - `waitTurn(TASK_SOFT_TIMEOUT_MS)` 增加一个外部信号源 `activeEntry.triggerSoftStop(reason)`，调用时记录 `activeEntry.softStopReason = reason` 并立即以 `'SOFT_STOP'` 结束当前 `waitTurn`。
2. **工具 Handler（`handlers.mjs`）毫秒级非阻塞返回**：
   - 检查 `runtime.activeDispatches.get(dispatchKey(store, taskId))` 是否存在；若任务不在运行，返回 `{ ok: false, message: '任务当前未在运行' }`。
   - 若正在运行，调用 `entry.triggerSoftStop(reason)`，立即返回 `{ ok: true, taskId, status: 'SOFT_STOP_REQUESTED', message: '已发送软叫停信号，工兵将在整理现有实证后交卷退出' }`。
3. **后台 `awaitSpawnedTask` 自动接管收尾**：
   - [workflow.mjs](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/workflow.mjs#L181-L188) 原有条件：
     `if (executionResult === 'TIMEOUT' && driver?.interrupt)`
     扩展为：
     `if ((executionResult === 'TIMEOUT' || executionResult === 'SOFT_STOP') && driver?.interrupt)`
   - 随后自动复用现有逻辑：
     1. `driver.interrupt(lead, teammateName)` 抢占中止当前卡住的 Bash/工具；
     2. `agent.followup(...)` 注入收尾提示（若存在 `activeEntry.softStopReason`，在首行拼接 `【主控提前叫停】原因: ...，请立即整理已有实证并调用 aegis_stop_task 交卷`）；
     3. 100ms 兜底 `wakeDriver()` + `waitTurn(TASK_WRAPUP_GRACE_MS)` 等待工兵调用 `aegis_stop_task` 并过门禁向 Lead 信箱发回战报。

### 2.3 Lead 提示词补充（`lead.md`）
- 在第 18 行或第 23 行极简补充半句：`若发现已无需在途慢任务继续执行，可调 aegis_interrupt_task 提前软叫停并待其交卷`。

---

## 3. 验收标准

1. 新增单元测试：模拟工兵正在执行长耗时任务时，Lead 调用 `aegis_interrupt_task`，验证工具立即返回、后台触发 `driver.interrupt` + `followup` + `wakeDriver`，工兵成功调用 `aegis_stop_task` 保留已有 `E#` 交卷并向 Lead 发送战报。
2. 对未在运行的节点调用 `aegis_interrupt_task` 时返回明确错误提示，不产生副作用。
3. `npm test` 全量通过。

