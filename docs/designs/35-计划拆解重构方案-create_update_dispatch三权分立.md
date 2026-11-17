# 35. 计划编排三权分立重构方案：`aegis_create_plan` / `aegis_update_plan` / `aegis_dispatch_plan`

> **动机**：消除单一 `aegis_plan_tasks` 带来的“规划即自动派发 (`autoDispatch: true`)”、“为触发下游必须重传同一节点”、“修改 `READY` 节点指引会误触发执行”等职责耦合问题。将**建图**、**改图**、**派发**彻底拆分为三个独立工具，**任何任务均禁止隐式自动触发，必须由 Lead 显式调用 `aegis_dispatch_plan` 发车**。

---

## 1. 核心架构变化：三工具正交分工

```mermaid
flowchart LR
    Lead(["Lead 主控"]) -->|"1. 建新节点 / 扩图"| Create["aegis_create_plan<br/>仅新增节点 + 依赖解算"]
    Lead -->|"2. 改依赖/指引/废止"| Update["aegis_update_plan<br/>仅改 WAITING_DEPS / READY 节点"]
    Lead -->|"3. 显式点名发车"| Dispatch["aegis_dispatch_plan<br/>仅派发处于 READY 的 taskIds"]

    Create -->|"只写库，不派工兵"| DB[("graph.db<br/>tasks + task_dependencies")]
    Update -->|"只改库，不派工兵"| DB
    Dispatch -->|"校验 status === READY"| Worker["并发启动 Worker"]
    Worker -->|"停机 + Verify"| DB
    DB -->|"UNLOCKED (WAITING_DEPS -> READY)<br/>仍静默等待，不自动发车"| Mail["信箱唤醒 Lead 拍板"]
    Mail --> Lead
```

### 铁律（前后本质对比）

| 维度 | 改造前（`aegis_plan_tasks` 四合一） | 改造后（三权分立） |
| :--- | :--- | :--- |
| **建图即执行？** | 是（`autoDispatch` 默认 `true`，建图同时自动拉起无依赖节点） | **否**：`aegis_create_plan` 只落库解算状态，绝不派发任何工兵 |
| **改未跑节点会误发车？** | 会（对 `READY` 节点改 `guidance` 需传 `autoDispatch: false`，否则立即发车） | **否**：`aegis_update_plan` 只改库不派发，可安全反复调整依赖与指引 |
| **下游解锁后怎么跑？** | 仍需再次向 `aegis_plan_tasks` 重复提交 `{ id: "T2" }` 才发车；无头模式还私自 `MAX_WAVES=16` 连跑 | **统一由 `aegis_dispatch_plan({ taskIds: ["T2"] })` 显式发车**；同步去掉无头模式擅自跨波连跑的循环 |
| **`autoDispatch` 开关** | 存在且语义拧巴 | **彻底删除** |

---

## 2. 三个新工具的完整接口与物理守卫

### 2.1 `aegis_create_plan`（首次开局建图，一 Run 一次）
- **职责**：**仅在开局尚无任务图时调用一次**，锁定当前 Run 的全局 `scope`（`targetUrl` 与首轮 `goalSummary`）并写入第一批任务节点（如 `T1..T3`），通过 `_resolveDependencies()` 写入 `WAITING_DEPS` / `READY`。
- **Schema 参数**：
  - `targetUrl` (`string`, 必填)：目标地址。
  - `goalSummary` (`string`, 可选)：自然语言目标简述（写入 `scope.rawInput`，后续不再被局部波次改写）。
  - `tasks` (`array<object>`, 必填)：每项 `{ id, title, role?, dependsOn?, guidance? }`。
- **守卫规则**：
  1. 沿用现有校验：`AEGIS_RUN_NOT_INITIALIZED`、`AEGIS_TARGET_REQUIRED`、`AEGIS_PLAN_EMPTY`。
  2. **一 Run 仅建一次图 (`AEGIS_PLAN_ALREADY_EXISTS`)**：若当前 Run 图中已有任务（`tasks.length > 0`），直接拒绝并引导改用 `aegis_update_plan` 扩图或改图——彻底消除后续扩图重写 `scope.rawInput` 的隐患。
  3. **零自动派发**：只返回 `created`、`ready`、`waiting`，绝不调用 `dispatchTaskWave`。

### 2.2 `aegis_update_plan`（整张 Plan 的增量扩图 / 改绑 / 废止）
- **职责**：在初始任务图已建立后，负责对同一张 Plan 做全量增量修订——包括**新增分支/扩图节点（增）**、**修订未运行节点的指引/依赖（改）**以及**废止旧枝（删/封存）**。
- **Schema 参数**：
  - `tasks` (`array<object>`, 必填)：每项 `{ id, title?, guidance?, role?, dependsOn?, status?, reason? }`（新增节点必须提供 `title`；传 `status: "UNVERIFIED"` 表示主控废止该分支）。
- **守卫规则**：
  1. **前置建图检查 (`AEGIS_PLAN_NOT_CREATED`)**：当前图为空时提示先调用 `aegis_create_plan`。
  2. **按状态分流（增 / 改 / 护栏）**：
     - 图中无此 `id` $\rightarrow$ **扩图新建**，写入并记入 `created`（若缺 `title` 则记入 `skipped`）；
     - 图中存在且处于 `WAITING_DEPS` / `READY` $\rightarrow$ **修订或废止**，记入 `updated`；
     - 图中存在且处于 `RUNNING` / `VERIFIED` / `UNVERIFIED` $\rightarrow$ **只读保护**，记入 `skipped`（提示 `节点已执行或进入只读终态，换路请新建分支节点如 T#B`）。
  3. **一趟完成扩图+改绑**：如“新建 `T1B` 并把 `T2` 的 `dependsOn` 改绑为 `['T1B']`”可在**一次 `aegis_update_plan` 调用**内原子完成并统一 `_resolveDependencies()`。
  4. **零自动派发**：绝不触发执行。

### 2.3 `aegis_dispatch_plan`（显式发车）
- **职责**：Lead 审阅当前黑板/战报后，**主动点名派发**指定的一个或多个已就绪任务。
- **Schema 参数**：
  - `taskIdsJson` (`string`, 必填)：要立即派发执行的任务 ID 列表 JSON（如 `'["T1","T2"]'`，同时 handler 兼容直接传数组 `taskIds`）。
- **守卫规则与执行**：
  1. **严格只派 `READY`**：逐个检查请求派发的 `id`：
     - 不存在 $\rightarrow$ 记入 `rejected`（`NOT_FOUND`）；
     - 状态为 `WAITING_DEPS` $\rightarrow$ 记入 `rejected`（`前置依赖未满足，禁止抢跑`）；
     - 状态为 `RUNNING` 或已在 `runtime.activeDispatches` 中 $\rightarrow$ 记入 `rejected`（`已在执行中，禁止重复派发`）；
     - 状态为 `VERIFIED` / `UNVERIFIED` $\rightarrow$ 记入 `rejected`（`已进入不可变终态，换路请用 aegis_create_plan 建分支`）；
     - **仅 `status === 'READY'` 允许发车**（放入 `dispatched`）。
  2. **双模式执行一致性（去除无头跨级连跑）**：
     - **常规异步模式（Web）**：为每个合法 `taskId` 启动后台 `dispatchTaskWave`，立刻返回 `status: 'DISPATCHED_ASYNC'`；Lead 结束当前轮次等待信箱汇报。
     - **无头同步模式（`AEGIS_SYNC_WAIT=1` / `args.syncWait`）**：并发 `await Promise.allSettled(readyIds.map(...))` **只等待本次明确传入的 `taskIds` 跑完**，立即把本波各节点的停机状态、证据数及新解锁的 `ready: [...]` 返回给 Lead；**彻底删除原先的 `for (let wave = 0; wave < 16; wave++)` 自动级联循环**——让无头模式同样必须由 Lead 根据上一级结果决定要不要调下一轮 `aegis_dispatch_plan`。

---

## 3. 典型交互时序示例

```mermaid
sequenceDiagram
    participant L as Lead 主控
    participant C as aegis_create_plan
    participant U as aegis_update_plan
    participant D as aegis_dispatch_plan
    participant DB as SQLite graph.db
    participant W as Worker 子智能体

    L->>C: tasksJson: [T1(无依赖), T2(依赖T1)]
    C->>DB: 写入 T1(READY), T2(WAITING_DEPS)
    C-->>L: { created: [T1, T2], ready: [T1], waiting: [T2] }
    Note over L: 此时无任何工兵运行，由 Lead 显式发车

    L->>D: taskIdsJson: ["T1"]
    D->>W: 启动 worker-t1
    D-->>L: DISPATCHED_ASYNC（Web）或 await T1 完成（syncWait）

    W-->>DB: 停机 VERIFIED（解锁 T2 -> READY）
    W-->>L: 信箱战报（提示下游 [T2] 已就绪）

    alt 情况 A：T1 发现有价值目标，带新指引派发 T2
        L->>U: [{ id: "T2", guidance: "基于 E1 发现，测 /api/admin/export" }]
        U-->>L: { updated: [T2], ready: [T2] }
        L->>D: taskIdsJson: ["T2"]
        D->>W: 启动 worker-t2
    else 情况 B：T1 证实无攻击面，T2 没必要跑了
        L->>U: [{ id: "T2", status: "UNVERIFIED", guidance: "T1 证实无接口，废止" }]
        U-->>DB: T2 -> UNVERIFIED，全图闭环收敛
    else 情况 C：T1 变成 UNVERIFIED，单次 update_plan 同时新建 T1B 并改绑 T2
        L->>U: [{ id: "T1B", title: "...", dependsOn: [] }, { id: "T2", dependsOn: ["T1B"] }]
        U-->>L: { created: [T1B], updated: [T2], ready: [T1B], waiting: [T2] }
        L->>D: taskIds: ["T1B"]
    end
```

---

## 4. 全仓影响清单（实施范围，本文档阶段暂不改代码）

### 4.1 源码与提示词改动范围
| 文件路径 | 拟改动内容 |
| :--- | :--- |
| [plugins/aegis-orchestrator/tools/definitions.mjs](../../plugins/aegis-orchestrator/tools/definitions.mjs) | 删去 `aegis_plan_tasks`（含 `autoDispatch` 参数），新增 `aegis_create_plan`、`aegis_update_plan`、`aegis_dispatch_plan` 三个 Schema |
| [plugins/aegis-orchestrator/roles.mjs](../../plugins/aegis-orchestrator/roles.mjs) | `BASE_ROLE_TOOLS.lead` 更新为 `['aegis_create_plan', 'aegis_update_plan', 'aegis_dispatch_plan', 'aegis_read_evidence', 'bash', 'read', 'skill']` |
| [plugins/aegis-orchestrator/tools/handlers.mjs](../../plugins/aegis-orchestrator/tools/handlers.mjs) | 拆出 `aegis_create_plan`、`aegis_update_plan`、`aegis_dispatch_plan`；复用内部解析校验辅助，删除 `autoDispatch` 与 `MAX_WAVES=16` 自动连跑循环 |
| [plugins/aegis-orchestrator/index.mjs](../../plugins/aegis-orchestrator/index.mjs#L258) | 更新 `AEGIS_LEAD_DENIED` 拒绝提示文案 |
| [plugins/aegis-orchestrator/workflow.mjs](../../plugins/aegis-orchestrator/workflow.mjs) | 更新终态拦截提示与信箱解锁文案（引导使用 `aegis_create_plan` / `aegis_update_plan` / `aegis_dispatch_plan`） |
| [plugins/aegis-orchestrator/prompts/lead.md](../../plugins/aegis-orchestrator/prompts/lead.md) | 全面更新主控作业流程为 `create -> (update) -> dispatch` 显式三步协同规范 |

### 4.2 自动化测试对齐清单
以下 7 个测试文件已同步迁至三工具接口或清理影子任务板旧契约：
1. [tests/dispatch-contract.test.mjs](../../tests/dispatch-contract.test.mjs)：校验 `ROLE_ALLOWED_TOOLS.lead` 包含三工具而非 `aegis_plan_tasks`，并清理仅测 `createTask`/`updateTask` 影子任务板的过时契约。
2. [tests/dynamic-workflow.test.mjs](../../tests/dynamic-workflow.test.mjs)：清理影子任务板 `mockCtx.tasks` 与残留 `acceptedTaskIds` 状态。
3. [tests/root-session-plan.test.mjs](../../tests/root-session-plan.test.mjs)：验证 `aegis_create_plan` 只落库不派工兵，随后调用 `aegis_dispatch_plan(['T1', 'T2'])` 仅派发 `READY` 的 `T1` 并拒绝 `WAITING_DEPS` 的 `T2`。
4. [tests/targeted-dispatch.test.mjs](../../tests/targeted-dispatch.test.mjs)：分别验证 `create` 拒绝覆盖已有节点、`update` 改绑依赖/更新指引/废止分支且不触发派发、`dispatch` 只发车 `READY` 并拒绝终态；以及 `syncWait: true` 只同步跑完显式点名批次、绝不跨波连跑下游。
5. [tests/async-mailbox-event.test.mjs](../../tests/async-mailbox-event.test.mjs)：验证 `create` -> `dispatch(['T1'])` -> `T1 VERIFIED` 解锁 `T2` 但**不自动派发** -> `update` 不发车 -> Lead 显式调 `dispatch(['T2'])` 才启动 `T2`。
6. [tests/lab-target-e2e.test.mjs](../../tests/lab-target-e2e.test.mjs)：将开局规划改调 `aegis_create_plan`（不再需要 `autoDispatch: false`）。
7. [tests/run-lifecycle-and-report.test.mjs](../../tests/run-lifecycle-and-report.test.mjs)：两波规划、插分支 `T1B`、改绑与派发 `T2` 改为对应调用 `create` / `update` / `dispatch`，并核验 `aegis_read_evidence({ id: "T1B" })` 分支任务可读性。

---

## 5. 进一步瘦身方案：顺手削减与三工具衔接的 5 块冗余逻辑

按 `AGENTS.md §2.4`（增一减一、删繁就简），在拆分三工具的同时，以下 5 块围绕规划与派发衔接的历史胶水可以直接删掉或合并：

1. **砍掉 Harness 共享任务板（`driver.createTask` / `driver.updateTask` / `harnessTasks`）双重镜像 + `acceptedTaskIds` 守卫**
   - **现状冗余**：Aegis 已全面封禁 Lead/Worker 调用 `team_task_*` 工具，任务状态单一真相源在 SQLite `graph.db`；但 [`workflow.mjs#L64-L75`](../../plugins/aegis-orchestrator/workflow.mjs#L64-L75)、[`#L143-L155`](../../plugins/aegis-orchestrator/workflow.mjs#L143-L155)、[`#L292-L309`](../../plugins/aegis-orchestrator/workflow.mjs#L292-L309) 每次派发与结案还要同步调用 Harness 的 `createTask` / `getTask` / `updateTask(claim/complete)` 维护第二套影子任务板，并在 [`index.mjs#L190-L206`](../../plugins/aegis-orchestrator/index.mjs#L190-L206) 维护 `acceptedTaskIds` 集合。一旦 `update_plan` 废止或改绑节点，两套板反而不同步。
   - **瘦身做法**：彻底移除 Harness 影子任务板创建/推进/完结逻辑及 `acceptedTaskIds`、`team_task_update` 死守卫；`dispatchTaskWave` 只负责 `spawnTeammate` + `sendMessage` + `interrupt`（立减 ~60 行，消除一整类 revision 冲突与看板 mock 负担；代价是 DSH 原生团队任务板 UI 不再重复投影一份任务，工兵成员面板仍实时可见）。
   - **联动简化测试**：[tests/dispatch-contract.test.mjs](../../tests/dispatch-contract.test.mjs) 随之清理只测影子看板 `createTask` / `claim` / `complete` 报错的过时契约用例。

2. **将批派发与 `activeDispatches` 管理收口到 `workflow.mjs`（`handlers.mjs` 瘦身）**
   - **现状冗余**：[`handlers.mjs#L126-L187`](../../plugins/aegis-orchestrator/tools/handlers.mjs#L126-L187) 在工具层自己包了一层 `MAX_WAVES=16` 循环和 `runtime.activeDispatches` 异步包装/`.catch(UNVERIFIED)` 逻辑，与 [`workflow.mjs`](../../plugins/aegis-orchestrator/workflow.mjs) 职责割裂。
   - **瘦身做法**：把 `dispatchBatch(taskIds, { syncWait, store })` 直接内聚到 `workflow.mjs`；`aegis_dispatch_plan` 工具 handler 只剩校验参数和调用 `actions.dispatchBatch()` 约 20 行。

3. **删掉 `dispatchTaskWave` 开头的历史状态强行重置块**
   - **现状冗余**：[`workflow.mjs#L77-L82`](../../plugins/aegis-orchestrator/workflow.mjs#L77-L82) 在派发前还执行 `store.updateTask(taskId, { status: 'READY', claimedEvidenceId: null, claimExplanation: null, resultSummary: '' })`。这是旧版允许原地重跑（`steerTask`）遗留的防脏覆盖补丁。
   - **瘦身做法**：三权分立后只有从未执行过的 `READY` 节点才能进 `dispatchTaskWave`，该重置块零作用，直接删除。

4. **精简 `aegis_create_plan` / `aegis_update_plan` 返回体 & 合并内部解析校验**
   - **现状冗余**：`aegis_plan_tasks` 返回体既给 `tasks`，又把全图剩余节点塞进 `existing`，还另拆 `ready` / `waiting`，重复返回同一批 ID；同时 `db.mjs` 的 [`upsertTask`](../../src/state/db.mjs#L348-L432) 带着已废除的 `'WAITING' -> 'WAITING_DEPS'` 兼容与冗余参数 `outputEvidenceIds` / `activeTool` / `lastActivityAt` / `progress`。
   - **瘦身做法**：
     - `handlers.mjs` 共用一个 `parsePlanArray()`；
     - 三工具返回统一紧凑结构 `{ ok, runId, changed/dispatched, skipped/rejected, ready, waiting }`（去掉冗余全量 `existing` 列表）；
     - 清理 `db.mjs` 中过时的 `'WAITING'` 兼容转换与闲置参数，由 `create` 专注纯新建、`update` 专注改绑/改指引/废止。

5. **信箱战报去命令 & 提示收口**
   - 对齐 Doc 34 黑板不放命令的规范，[`workflow.mjs#L253-L258`](../../plugins/aegis-orchestrator/workflow.mjs#L253-L258) 拼装发给 Lead 的信箱战报时，`- 尝试步骤与实证编号` 只保留 `[E#] (<summary>) (<bytes>B)`，不再贴命令切片；下游解锁引导统一收口为提示 `aegis_update_plan` / `aegis_dispatch_plan`。

---

### 附：工具粒度的另一种更极简选择（3 工具 vs 2 工具对照，供拍板）

如果你认为“把新增和修改拆成 `create` + `update` 两个工具，在「新建 `T1B` 并同步改绑 `T2` 依赖」时需要 Lead 连调两次工具略繁琐”，其实存在等价但工具数更少的 **2 工具变体**：

| 对比维度 | **3 工具方案（`create_plan` / `update_plan` / `dispatch_plan`）** | **2 工具极简变体（`aegis_save_plan` / `aegis_dispatch_plan`）** |
| :--- | :--- | :--- |
| **自动派发逻辑** | 完全禁止，必须显式调 `aegis_dispatch_plan` | **完全禁止，必须显式调 `aegis_dispatch_plan`** |
| **增/改分离护栏** | `create` 误传旧 ID 直接报错拦截；不会手滑改错已有节点 | `save` 一次调用可同时完成“新建 `T1B` + 改绑 `T2` + 废止 `T3`”，但仅保护 `RUNNING/VERIFIED/UNVERIFIED` 不被改写 |
| **工具调用轮次** | 插分支改绑需调 2 次（`create` + `update`）后再调 `dispatch` | 1 次 `save` 改完图后再调 `dispatch`，减少 1 轮工具调用 |

- **实施结论**：已按 **3 工具（`create` / `update` / `dispatch`）+ 5 项衔接瘦身 + 保留无头同步 `syncWait`（去掉 `MAX_WAVES=16` 自动连跑）** 落地。

---

## 6. 追加收口：僵尸字段、重复分支与优先级隐患清理

在三权分立改造后的代码复查中，顺手将以下 4 处已无实际作用的代码或隐藏缺陷一并收口：

1. **移除 `active_tool` / `activeTool` 僵尸字段**
   - [src/state/db.mjs](../../src/state/db.mjs)（`tasks` 建表、`ALTER TABLE` 迁移、`updateTask` 映射、`_rowToTask` 读取）与 [src/core/gates.mjs](../../src/core/gates.mjs) 原先仍维护 `activeTool`，但全仓无任何逻辑写入非空值（只剩写 `null` 与读 `|| null`），已统一删除。
2. **`handlers.mjs` 去重与分支号 `T1B` 查阅修复**
   - 去掉 `createToolHandlers(runtime)` 未使用的 `AEGIS_ROOT` 形参；
   - `parseJsonArray(..., { tolerant })` 扩展可选容错后供 `aegis_stop_task` 的 `discoveredEndpoints` 复用；
   - 将 `aegis_read_evidence` 中结构对称的 `LEAD` 与 `T#` 分支抽取为共享 `formatTaskEvidencePage`，列表项统一返回 `summary` 不再夹带原始命令；同时把任务号匹配正则从 `/^T\d+$/` 修为 `/^T\d+[A-Z0-9]*$/`，解决新建分支任务（如 `T1B`）无法按编号查实证的问题。
3. **`workflow.mjs` `lead` 解析优先级修复与 `interrupt` / `teammateName` 去重**
   - 修复无头/单测回退解析 `lead` 时 `||` 与 `?:` 优先级混淆导致 `ctx.agents?.get?.('lead')` 被后面的 `ctx.agents?.create` 覆盖的问题；
   - 提前复用单一 `teammateName` 变量，避免在超时收尾处再次拼接；
   - 通过 `activeEntry.interrupted` 标记协调 `abortAllDispatches` 与 `dispatchTaskWave` 的 `catch` 异常路径，确保单次级联中断只调用 1 次 `driver.interrupt`。
4. **`index.mjs` 过时注释与降级提示对齐**
   - 更新文件头注释以匹配当前 `@aegis/aegis-orchestrator` 与 7 个工具的实际实现，修正 `!teamAvailable` 降级提示文案。

---

## 7. 语义边界修正：按“整张 Plan”生命周期划分 `create` 与 `update`

在真实演练实例 `20261117-142035-hu90-aegis` 中发现两处由原“按节点 CRUD 拆分”引发的工程摩擦：
1. **初始 `scope.rawInput` 被扩图说明覆盖**：后续波次继续调 `aegis_create_plan` 追加 `T12` / `T13` 时，把 Run 级 `scope.rawInput` 改写成了最后一次局部波次的说明；
2. **扩枝+改绑被迫拆成两轮工具调用**：新增分支 `T5B` 并将 `T6` 改绑到 `["T5B"]`，原本需要先调 `aegis_create_plan` 再调 `aegis_update_plan`。

据此将边界收口为**以整张任务图（Plan）的生命周期划分职责**：
- **`aegis_create_plan` 仅用于开局首次建图**：绑定全局 `targetUrl` 与首轮 `goalSummary`（写入后只读不覆写），图中已有任务再调用则直接报 `AEGIS_PLAN_ALREADY_EXISTS` 引导使用 `aegis_update_plan`。
- **`aegis_update_plan` 承担整张 Plan 的增量增、改、废**：新 `id`（带 `title`）自动建入 `created`，已有 `WAITING_DEPS`/`READY` 节点修改或废止记入 `updated`，`RUNNING`/`VERIFIED`/`UNVERIFIED` 终态仍被严格跳过进 `skipped`。**单次工具调用即可同时完成扩图、改绑依赖与废止旧枝**，并继续保持**零自动派发**。



