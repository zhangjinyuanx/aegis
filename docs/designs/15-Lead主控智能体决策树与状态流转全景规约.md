# 15-Lead主控智能体决策树与状态流转全景规约

> **权威索引**：[INDEX.md](../../INDEX.md) | [AGENTS.md](../../AGENTS.md)  
> **涉及核心模块**：
> - 调度引擎：[`plugins/aegis-orchestrator/workflow.mjs`](../../plugins/aegis-orchestrator/workflow.mjs)
> - 工具处理器：[`plugins/aegis-orchestrator/tools/handlers.mjs`](../../plugins/aegis-orchestrator/tools/handlers.mjs)
> - 双图数据库：[`src/state/db.mjs`](../../src/state/db.mjs)
> - 门禁系统：[`src/core/gates.mjs`](../../src/core/gates.mjs)

---

## 一、Lead Agent 决策与调度流程树 (Decision Tree)

```mermaid
flowchart TD
    Start(["用户自然语言目标 / 靶场 URL"]) --> LeadRecon["Lead 根会话先期轻量探活 (bash 1~2次 curl -sI)"]
    LeadRecon --> CallPlan["调用 aegis_plan_tasks(targetUrl, tasksJson, autoDispatch)"]
    
    subgraph PlanPhase ["1. 任务规划阶段 (Planning)"]
        CallPlan --> InitStore{"是否属于同轮演练增量扩图?\n(status == 'RUNNING' 且目标相同)"}
        InitStore --"否 (全新演练/已结束)"--> NewStore["新建 AegisStateStore 与全新 runId\n清空前台 harnessTasks Map"]
        InitStore --"是 (同轮波次扩图)"--> ReuseStore["复用当前 runId 与 store\n保留已有证据链与密码池"]
        NewStore --> DB_InsertTasks["写入 SQLite: tasks 表 (初始 WAITING/READY)\ntask_dependencies 表 (拓扑依赖)"]
        ReuseStore --> DB_InsertTasks
        DB_InsertTasks --> DB_Resolve1["SQL 级联解算: _resolveDependencies()\n无前置依赖的任务由 WAITING -> READY"]
        DB_Resolve1 --> AutoCheck{"autoDispatch == true\n(默认启用，且存在 READY 任务)"}
    end

    AutoCheck --"否"--> WaitManual["等待 Lead 定向补发 aegis_dispatch_task(taskId)"]
    AutoCheck --"是"--> DispatchLoop["进入 dispatchTaskWave(taskId) 调度管线"]
    WaitManual --> DispatchLoop

    subgraph ExecPhase ["2. 工兵派发与执行阶段 (Execution Pipeline)"]
        DispatchLoop --> TaskDefCheck["从 SQLite tasks 表读取任务定义与 dependsOn"]
        TaskDefCheck --> AssemblePrompt["装配工兵提示词:\n1. 上游任务已落盘 E# 证据文件绝对路径\n2. SQLite credentials 表已沉淀密码池\n3. 规划期战略提示 + 派发期即时指令\n4. 战术手册 playbooks.md 引导"]
        AssemblePrompt --> MountBoard["按需挂载 Harness 任务板:\n调用 driver.createTask(lead, subject)"]
        MountBoard --> SpawnWorker["调用 driver.spawnTeammate(lead, name, prompt)"]
        
        SpawnWorker --"派发撞名/失败"--> SpawnFail["任务回退 READY, 记录失败原因, 抛出异常"]
        SpawnWorker --"成功派发"--> MarkRunning["更新 tasks 表 status = 'RUNNING'\n推进 Harness 任务板 action: 'claim' -> in_progress"]
        
        MarkRunning --> MonitorWorker["监听工兵执行状态:\nPromise.race(agent.whenIdle(), 6min超时)"]
        
        MonitorWorker --> ExecBranch{"工兵执行结果分流"}
        
        ExecBranch --"正常交卷且有E#"--> PreCheckPass["进入门禁准出核验"]
        ExecBranch --"软超时 或 6min无实证"--> InjectWrapup["注入 settleWrapUpPrompt 强制收尾\n缓冲宽限 45s (whenIdle vs 45s)"]
        
        InjectWrapup --> GraceBranch{"宽限期结果"}
        GraceBranch --"缓冲期完成交卷"--> PreCheckPass
        GraceBranch --"缓冲期依然超时"--> KillWorker["driver.interrupt 强杀工兵僵尸 turn"] --> PreCheckPass
    end

    subgraph GatePhase ["3. 门禁裁决与数据库状态回写 (Gate & DB Mutation)"]
        PreCheckPass --> GateVerify["准出验收门禁 verifyAcceptance(taskId):\n1. 检查 outputEvidenceIds 是否非空\n2. 校验磁盘真实 E# 文件是否存在且体积 > 0\n3. 提取工兵引用的 claimedEvidenceId"]
        
        GateVerify --> GateResult{"门禁裁决结果"}
        
        GateResult --"ACCEPT (核验通过)"--> TaskDone["更新 tasks 表: status = 'DONE'\n记录 claimed_evidence_id 与 explanation"]
        TaskDone --> CascadeSQL["触发 SQL 级联解算: _resolveDependencies()\n下游依赖已全部完成的任务: WAITING -> READY"]
        TaskDone --> BoardComplete["更新 Harness 任务板: action: 'complete' -> completed"]
        
        GateResult --"REJECT (空头交付/假实证/超时无成果)"--> TaskReject["更新 tasks 表: status = 'REJECTED'\nresult_summary 记录驳回/超时原因"]
        TaskReject --> BoardHold["Harness 任务板保持原状/记录告警\n下游任务保持 WAITING 依赖锁"]
    end

    CascadeSQL --> NextWaveCheck{"还有处于 READY 的任务?"}
    BoardHold --> NextWaveCheck
    NextWaveCheck --"是"--> DispatchLoop
    NextWaveCheck --"否"--> AllSettledCheck{"图内所有任务均已定稿\n(DONE / REJECTED)?"}
    
    AllSettledCheck --"是"--> GenReport["生成终审报告 report.md / result.json\n自动触发 ExpeL 知识提炼 (aegis-distill)"]
    AllSettledCheck --"否 (有任务等锁)"--> PromptNextWave["提示 Lead 审查当前卡点或追加解题路径"]
```

---

## 二、关键操作、调用工具与受影响的数据库表

Aegis 的物理底层采用 SQLite 双图架构（`graph.db`）作为唯一真相源，同时维护内存态 `AegisStateStore`，并通过文件系统落盘实证与日志。

| 流程阶段 | 调用的工具 / 内部函数 | 受影响的底层数据库 / 数据表 | 字段变更与物理影响 |
| :--- | :--- | :--- | :--- |
| **1. 规划阶段** | `aegis_plan_tasks(targetUrl, tasksJson, ...)` | **`tasks`** 表<br>**`task_dependencies`** 表 | • `tasks`: 插入新任务记录，初始状态为 `WAITING`（有前置）或 `READY`（无依赖）。<br>• `task_dependencies`: 插入 `(task_id, blocked_by)` 拓扑依赖链。<br>• 触发 `_resolveDependencies()`：将无阻碍的任务更新为 `status = 'READY'`。<br>• 自动重编 `blackboard.md`。 |
| **2. 探活与资产登记** | 工兵/Lead 调 `aegis_record_asset(...)` | **`assets`** 表<br>**`asset_endpoints`** 表 | • `assets`: 插入或更新主机/IP、端口、服务 Banner、状态（如 `TESTING`）。<br>• `asset_endpoints`: 插入探明的方法、URI 路径、HTTP 状态码及关联样本证据 ID。 |
| **3. 凭据沉淀** | 工兵调 `aegis_record_credential(...)` | **`credentials`** 表 | • `credentials`: 插入捕获账号密码/Token（自动生成 `CRED-1`, `CRED-2`...），供下游工兵直接消费注入。 |
| **4. 工兵执行命令** | 工兵执行系统 `bash`（自动存证拦截钩子） | **`exchanges`** 表<br>物理磁盘 `evidence/` | • 磁盘: 原始 stdout/stderr 落盘为 `E#-bash.log`。<br>• `exchanges`: 插入命令执行记录、字节体积、工具类型与文件路径。 |
| **5. 派生工兵开跑** | 调度器 `dispatchTaskWave` 内部 | **`tasks`** 表<br>Harness 任务看板 | • `tasks`: `status = 'RUNNING'`, `progress = '▶ 正在攻坚: ...'`。<br>• 前台看板: `action: 'claim'` 将状态推进为 `in_progress`。 |
| **6. 工兵交卷** | 工兵调 `aegis_complete_task(...)` | **`tasks`** 表<br>**`findings`** 表（若发现漏洞） | • `tasks`: `status = 'REPORTED'`, 记录 `claimed_evidence_id` 与说明。<br>• `findings`: 插入确认的漏洞标题、严重级、复现命令与核验标志 `verified=1`。 |
| **7. 准出验收判定** | 调度器调用 `verifyAcceptance` 门禁 | **`tasks`** 表<br>**`task_dependencies`** 表<br>Harness 任务看板 | • 成功通过门禁：回写 `tasks` 表 `status = 'DONE'`，SQL 级联触发下游任务提升为 `READY`，前台看板变绿 `completed`。<br>• 验收失败/驳回：回写 `tasks` 表 `status = 'REJECTED'`，下游锁死。 |

---

## 三、子智能体执行分支对任务表（`tasks`）的精确状态矩阵

在工兵攻坚执行过程中，可能遇到**成功交付**、**门禁驳回/失败**、**派发失败**或**软硬超时**等物理情况。系统在此类情境下的确切处置机制如下：

| 场景分支 | 触发条件 / 物理判定 | 对 `tasks` 表的更新行为 | 对前置/后置拓扑的影响 | 对前台 Harness 看板的影响 |
| :--- | :--- | :--- | :--- | :--- |
| **分支 A：成功交付 (Success)** | 1. 工兵调 `aegis_complete_task` 提交有效 `E#`；<br>2. `verifyAcceptance` 核验该 `E#` 文件在磁盘真实存在且体积 > 0。 | `status = 'DONE'`<br>`claimed_evidence_id = 'E#'`<br>`claim_explanation = summary`<br>`result_summary = '验收通过'`<br>`updated_at = CURRENT_TIMESTAMP` | **级联解锁**：<br>触发 `_resolveDependencies()`，依赖该任务的所有下游任务解除阻塞，由 `WAITING` 变为 `READY`。 | 触发 `action: 'complete'`，前台看板该任务点亮绿点，标记为 `completed`。 |
| **分支 B：门禁驳回 (Verification Failed)** | 1. 工兵未产生任何 `E#`（空头交付）；<br>2. 或引用的证据文件在磁盘不存在 / 0 字节；<br>3. 或引用的证据内容不满足准出约束。 | `status = 'REJECTED'`<br>`result_summary = 门禁驳回的具体原因`<br>`updated_at = CURRENT_TIMESTAMP` | **下游锁定**：<br>下游任务依赖未满足，**继续保持 `WAITING` 状态**，绝不放行非法抢跑。等待主控续规划新路线。 | 保持此前状态，不调用 `complete`；主流程记录驳回审计日志。 |
| **分支 C：派发期失败 (Spawn Failure)** | 1. 团队同名冲突（`TEAM_MEMBER_NAME_TAKEN`）；<br>2. 或 Harness 成员并发上限超限 / 派发超时。 | `status = 'READY'`（**退回就绪态**）<br>`progress = '⚠ 派发失败，已退回就绪待重派: ...'` | **保活重试**：<br>任务不锁定也不卡死在 `RUNNING`，保留在就绪池中，等待后续波次重新调度。 | 尚未挂载成功，不影响任务板已有状态。 |
| **分支 D：一阶超时 (Soft Timeout)** | 工兵执行时间超过 `TASK_SOFT_TIMEOUT_MS`（默认 6 分钟）或首次执行完未留存任何实证。 | `status = 'RUNNING'`（**维持攻坚**）<br>追加步骤项：`触发收尾兜底，注入 settleWrapUpPrompt...` | **宽限抢救**：<br>强行向工兵上下文注入收尾指令，给予 45 秒宽限期（Grace Period），要求停止深挖，立刻将已有产物交代落盘。 | 前台看板维持 `in_progress`。 |
| **分支 E：二阶终局超时 (Hard Timeout)** | 45 秒宽限期过后工兵依然未能交卷。 | 1. 主动调用 `driver.interrupt` 强杀工兵僵尸 turn；<br>2. 强行走门禁结算：因无有效证据，最终写入 `status = 'REJECTED'`；<br>3. `result_summary = '收尾宽限期超时强杀，无有效证据闭环'`。 | **阻断止血**：<br>彻底杀死卡死进程，防范 Token 计费空转；该节点标为 `REJECTED`，下游继续保持依赖锁。 | 看板记录异常，任务结束流转。 |

---

## 四、双图因果拓扑与资产流转闭环

Aegis 之所以采用双图架构，核心在于**任务不仅传递“完成状态”，更在实体级传递“资产与数据原件”**：

```mermaid
sequenceDiagram
    autonumber
    participant Lead as Lead 主控大脑
    participant Store as SQLite graph.db
    participant Worker as Worker 攻坚工兵
    participant Disk as 磁盘证据原件 (E#)
    participant Gates as 门禁验证程序

    Lead->>Store: aegis_plan_tasks(T1 -> T2 拓扑链)
    Store-->>Lead: T1 (无依赖) 标记为 READY; T2 标记为 WAITING
    Lead->>Worker: dispatchTaskWave(T1) 派发工兵 worker-t1
    Worker->>Disk: 执行 bash 工具取证，产生真实报文与 E1 原件
    Worker->>Store: aegis_complete_task(claimedEvidenceId='E1')
    Worker->>Store: aegis_record_credential(CRED-1='口令串')
    Gates->>Disk: 物理校验 E1 原件存在性与非空指纹
    Gates->>Store: completeTask(T1, status='DONE')
    Note over Store: SQLite 级联解算: T1 完成使得 T2 解除阻塞 -> 变为 READY!
    Lead->>Worker: dispatchTaskWave(T2) [注入 T1 的 E1 路径与 CRED-1 凭据]
    Worker->>Worker: 使用上游产物精确攻坚，完成闭环
```

该机制保证了无论子智能体在执行过程中遇到成功、失败还是超时，系统状态机均具备**严格确定性的收敛路径**，坚决杜绝任务悬挂、状态撕裂与虚假交付。

