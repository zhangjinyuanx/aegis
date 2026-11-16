# 32. 五状态机（`UNVERIFIED`）收口与单一 `aegis_plan_tasks` 图编排重构方案

> **背景承接**：紧接 [31 号复盘](31-实例2rdl实战取证分析-Token截断假完工与主从协同失焦复盘.md) 后进一步审查 `runs/20261116-184303-2rdl-aegis` 的底层工具轨迹（`.dsh/sessions/.../session.v4.jsonl.zstd`），确认状态机与主控派发工具面仍可再做一轮大刀阔斧收口：
> 1. `INTERRUPTED` 与 `REJECTED` 合并为唯一未核验终态 `UNVERIFIED`（5 状态机）；
> 2. 禁止原地重派历史节点，废除 `aegis_dispatch_task` 与 `steerTask`，由单一工具 `aegis_plan_tasks` 统管“新增 / 改绑未启动节点 / 废止旧链 / 精准发车”。

---

## 一、 问题再复盘：双工具并存如何引发“盲扫抢发车”与“指令丢失”

统计 `2rdl` 完整会话日志可见，Lead 累计调用 **`aegis_plan_tasks` 27 次、`aegis_dispatch_task` 51 次、`aegis_read_evidence` 67 次**，双工具分裂暴露两个结构性缺陷：

1. **`aegis_plan_tasks` 全图盲扫误拉未点名的 `READY` 节点**：
   - Lead Turn 1 预建 `T1..T7`，Turn 6 调用 `aegis_plan_tasks` 仅想追加 `T5B`，但旧逻辑会无脑拉起图里所有当时处于 `READY` 的节点（顺手把未注入前置细节的 `T6`、`T7` 提前发车），导致 Lead 在 Turn 7 第 6 步困惑发言：“*T7 我并未要求派发，但门禁自动解锁了它*”；
   - 同理在 Turn 10/11，若 `T11` 完工解出 `T12`、`T13` 仍留在图中而未被废止，一次扩图就会把废枝连带引爆。
2. **`aegis_dispatch_task` 的 `extraGuidance` 绕过单库真相源且未持久化**：
   - 主控在 Turn 11~13 通过 `aegis_dispatch_task` 给 `T16`/`T17`/`T18` 注入的 51 次关键指令（SSH 隧道细节、`127.0.0.1:9333` 交互时序等）仅存在于内存参变量，未写入 `graph.db` `tasks.guidance`，黑板与离线审计均不可见。
3. **`INTERRUPTED` 与 `REJECTED` 在图调度上完全同构，原地重派徒增脏状态**：
   - 无论因 0 实证失败还是超时/Token 截断，两者都**不得解锁下游**、**均保留期间真实落盘的 `E#` 供查证**（区别只在 `resultSummary` 与信箱文案，不需要两个状态枚举）；
   - 一旦允许把旧节点拨回 `READY` 原地重跑，就会混杂前后两代 `E#` 并引发 `claimedEvidenceId` 残留竞争；让旧节点停留在不可变 `UNVERIFIED` 墓碑，由主控用 `aegis_plan_tasks` 补开 `T5B` 并改绑未启动下游 `T6` 的依赖，历史审计才绝对干净。

---

## 二、 终局架构：5 个正交主状态 + 单一 `aegis_plan_tasks`

### 2.1 五状态机迁移图

```mermaid
stateDiagram-v2
    [*] --> WAITING_DEPS : "存在非 VERIFIED 前置依赖"
    [*] --> READY : "无前置依赖 (或已通过 _resolveDependencies 解锁)"
    WAITING_DEPS --> READY : "SQL _resolveDependencies 解锁 或 aegis_plan_tasks 解除依赖"
    READY --> WAITING_DEPS : "aegis_plan_tasks 改绑了未完成的 dependsOn"
    READY --> RUNNING : "aegis_plan_tasks 本次点名且进入 dispatchTaskWave"
    WAITING_DEPS --> UNVERIFIED : "主控通过 aegis_plan_tasks(status: UNVERIFIED) 废止旧链"
    READY --> UNVERIFIED : "主控废止未运行分支"
    RUNNING --> VERIFIED : "aegis_stop_task(COMPLETED) 且 E# 非空 (唯一解锁下游)"
    RUNNING --> UNVERIFIED : "0实证 / 未调停机截断 / INTERRUPTED / 异常中止 (保留 E#, 不解锁)"
```

- **正交状态语义**：
  - 未结束态（允许主控修改）：`WAITING_DEPS`、`READY`
  - 运行态（只读保护）：`RUNNING`
  - 不可变终态（只读历史墓碑，禁止原地重启，允许带有有效 `E#` 时落盘 `F#`）：
    - `VERIFIED`：唯一解锁下游 `dependsOn` 的成功态；
    - `UNVERIFIED`：统一收容所有未获闭环核验的终态（通过 `resultSummary` 与信箱战报区分“0 实证打回”、“未调停机截断保留 `[E#]`”、“显式 `INTERRUPTED` 封存”或“主控废止”）。

### 2.2 单一 `aegis_plan_tasks` 四合一编排时序图（增 / 改 / 废 / 精准发车）

```mermaid
sequenceDiagram
    participant Lead as 主控 Lead
    participant Plan as aegis_plan_tasks (唯一编排工具)
    participant DB as graph.db 与 blackboard.md
    participant Sched as dispatchTaskWave

    Note over Lead,DB: 场景 1: T5 未闭环落成 UNVERIFIED, T6 卡在 WAITING_DEPS
    Lead->>Plan: 提交 T5B(deps:[]) 与改绑后的 T6(deps:[T5B], guidance: 新指引)
    Plan->>DB: 只读保护跳过 VERIFIED/UNVERIFIED/RUNNING; 允许更新 WAITING_DEPS/READY 并重算 task_dependencies
    Plan->>Sched: 仅派发本次显式点名 (touchedIds) 且 READY 的 T5B, 绝不盲扫其他节点

    Note over Lead,DB: 场景 2: T15 完成解锁 T16 为 READY, 同时需废止旧枝 T12..T14
    Lead->>Plan: 提交 T16(写入 E327 实测时序到 guidance) 与 T12..T14(status: UNVERIFIED)
    Plan->>DB: T16.guidance 持久化入库; T12..T14 直接封存为 UNVERIFIED
    Plan->>Sched: 精准拉起本次点名且 READY 的 T16; T12..T14 永不启动且全图可正常收敛
```

---

## 三、 核心代码改造要点

1. **`src/state/store.mjs`**：
   - `SEALED_TASK_STATUS = ['VERIFIED', 'UNVERIFIED']`（所有终态均不可再拨回运行态）；
   - `addFinding()` 检查 `SEALED_TASK_STATUS.includes(task.status)` 且必须有真实存在的 `validIds`（保证有 `E#` 的 `UNVERIFIED` 节点可保留前半程实证发现，而 0 实证节点仍被拦下）。
2. **`src/core/gates.mjs`**：
   - `verifyAcceptance()` 仅产出 `VERIFIED`（`verdict: 'PASS'`）或 `UNVERIFIED`（0 实证写 `verdict: 'REJECT'`，含阶段 `E#` 但中断/未停机写 `verdict: 'HOLD'`）。
3. **`src/state/db.mjs`**：
   - `upsertTask()`：
     - 若命中 `['RUNNING', 'VERIFIED', 'UNVERIFIED']` 历史节点，直接只读返回；
     - 允许对 `WAITING_DEPS` / `READY` 节点更新 `subject`、`guidance`、`resultSummary`、`status`（支持传 `'UNVERIFIED'` 废枝）及全量替换 `dependsOn`（先 `DELETE FROM task_dependencies WHERE task_id = ?` 再重插，并重算 `READY`/`WAITING_DEPS`）；
     - `_resolveDependencies()` 使用 `LEFT JOIN tasks parent ON td.blocked_by = parent.id WHERE parent.id IS NULL OR parent.status != 'VERIFIED'`，防止乱序提交依赖时提前误解锁。
4. **`plugins/aegis-orchestrator/tools/definitions.mjs` & `roles.mjs` & `handlers.mjs`**：
   - 移除 `aegis_dispatch_task` 工具定义、`handler` 及 `lead` 白名单；
   - `aegis_plan_tasks` 新增 `touchedIds` 精准派发语义（异步模式下仅拉起 `t.status === 'READY' && touchedIds.has(t.id) && !runtime.activeDispatches?.has(t.id)`），并在返回 `skipped` 中明确提示被跳过保护的终态/在跑节点。
5. **`plugins/aegis-orchestrator/workflow.mjs` & `plugins/aegis-console/index.mjs` & `scripts/eval-runner.mjs`**：
   - 移除 `dispatchTaskWave` 的 `extraGuidance` 内存参数与 `steerTask()` 方法（及 Console `steer_task` 入口）；
   - 全流程统一收敛至 `VERIFIED` / `UNVERIFIED` 两类终态。
6. **`plugins/aegis-orchestrator/prompts/lead.md`**：
   - 对齐 `UNVERIFIED` 语义与单一 `aegis_plan_tasks` 的增/改/废/发规范。

