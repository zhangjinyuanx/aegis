# Aegis 全链路图

> 目的：在改任何调度语义之前，先把**一条结论从产生到被计分**的完整路径画清楚。
> 所有状态名、函数名、行号均对应本仓库当前代码。

## 1. 全景：从自然语言目标到评测得分

```mermaid
flowchart TD
    U["用户自然语言目标<br/>含 targetUrl"] --> HEAD["scripts/dsh.sh headless<br/>或 npm start 会话"]
    HEAD --> PLUGIN["@aegis/dsh-plugin-orchestrator<br/>index.mjs apply()"]

    PLUGIN --> LAZY["runtime.store 惰性 getter<br/>首个读写时才建 run 目录"]
    LAZY --> RUN["runs/YYYYMMDD-HHMMSS-aegis/<br/>state.json + graph.db + evidence/"]

    RUN --> PLAN["Lead 调 aegis_plan_tasks<br/>建任务图 T1..Tn"]
    PLAN --> START["startWorkflow()<br/>workflow.mjs:292"]

    START --> WAVE["波次循环 wave 0..31<br/>workflow.mjs:343"]
    WAVE --> READYQ{"有 READY 任务?"}
    READYQ -->|有| DISPATCH["Promise.allSettled<br/>dispatchTaskWave 并发派发"]
    READYQ -->|没有| NEXTWAVE["promptLeadForNextWave<br/>workflow.mjs:454"]
    NEXTWAVE -->|Lead 追加了任务| WAVE
    NEXTWAVE -->|回复 DONE / 无新增| S5
    DISPATCH --> WAVE

    S5["S5 收集 VERIFIED 任务<br/>workflow.mjs:361"] --> S6["S6 Lead 出终审结论<br/>generateRunReport"]
    S6 --> DONE(["status = COMPLETED"])

    RUN -.->|评测读取| EVALRUN["scripts/eval-runner.mjs<br/>listRuns 找新目录"]
    EVALRUN -.->|waitForSettled| EVALSCORE["scripts/eval-score.mjs"]
    EVALSCORE -.->|只读 blackboard.findings| SCORE(["得分 = 命中洞数 / 洞总数"])
```

## 2. 单任务派发：dispatchTaskWave 全流程

```mermaid
flowchart TD
    A["dispatchTaskWave(taskId)<br/>workflow.mjs:18"] --> B["读 taskDef<br/>拼工兵提示词<br/>含上游 E# / 凭据池 / 黑板快照"]
    B --> C["driver.spawnTeammate<br/>spawn 成功后才写 RUNNING"]
    C -->|spawn 失败| C_FAIL["退回 READY<br/>workflow.mjs:147"]
    C -->|成功| D["store.updateTask status=RUNNING"]

    D --> E["await agent.whenIdle()<br/>与 45s 软超时赛跑"]
    E --> F{"超时 或<br/>无任何证据?"}
    F -->|是| G["注入收尾提示<br/>再等 15s grace"]
    F -->|否| H
    G --> H["读取工兵自报<br/>assistantReplies.get(agent.id)"]

    H --> I["第一次 verifyAcceptance<br/>verifierAccepted=true<br/>先只验证据、不看复核"]
    I -->|失败| REJ
    I -->|通过| J["aegis_verify_claim<br/>重放本任务 E#"]

    J --> K["runExternalVerifiers<br/>外部模型复核插件<br/>未装则为空数组"]
    K --> L["第二次 verifyAcceptance<br/>verifierAccepted=claim.accepted<br/>+ externalVerdicts"]

    L -->|任一票 false| REJ["completeTask status=REJECTED"]
    L -->|全部通过| ACC["completeTask status=DONE"]

    ACC --> M["graphDB.completeTask<br/>_resolveDependencies<br/>解锁下游 WAITING→READY"]
    REJ --> N["驳回：下游永久不解锁"]
```

## 3. 准出五道门（verifyAcceptance，gates.mjs:89）

```mermaid
flowchart TD
    S["verifyAcceptance(store, taskId)"] --> G0

    G0{"门0 重跑准入<br/>gates.mjs:95"} -->|未授权 / 依赖未满足| X0["REJECTED 或 WAITING_DEPS"]
    G0 -->|通过| G1

    G1{"门1 产出与正文引用的每个 E#<br/>在磁盘存在且非空<br/>gates.mjs:98"}
    G1 -->|缺失| X1["REJECTED<br/>证据缺失或原件为空"]
    G1 -->|都在| G2

    G2{"门2 至少一个产出 E# 字节数 > 0<br/>gates.mjs:107"}
    G2 -->|没有| X2["REJECTED<br/>fakeCompletionsBlocked+1<br/>拦截虚假完成"]
    G2 -->|有| G3

    G3{"门3 正文引用的每个 E#<br/>都在黑板真实存在<br/>gates.mjs:134"}
    G3 -->|有伪造引用| X3["REJECTED<br/>unsupportedRefsBlocked+1"]
    G3 -->|全部真实| G4

    G4{"门4 所有复核票 accepted<br/>gates.mjs:166"}
    G4 -->|任一 false| X4["REJECTED<br/>verifierRejected"]
    G4 -->|全 true| OK["准出通过<br/>证据 verified=true"]

    style G4 fill:#ffe6cc
    style OK fill:#d5e8d4
```

### 复核票的两个来源

```mermaid
flowchart LR
    subgraph 必须
      DET["deterministic 票<br/>来自 aegis_verify_claim<br/>重放证据、比对状态码"]
    end
    subgraph 可选
      EXT["externalVerdicts<br/>来自 registerVerifier 插件<br/>src/core/verifiers.mjs"]
    end
    DET --> V["verdicts 数组<br/>gates.mjs:166"]
    EXT --> V
    V --> G4["门4：全部 accepted 才放行"]
```

## 4. 准入两道检查（verifyAdmission，gates.mjs:10）

```mermaid
flowchart TD
    A["verifyAdmission(task)"] --> B{"任务已定稿?<br/>SEALED_TASK_STATUS"}
    B -->|是| B1["原样返回<br/>不改写状态"]
    B -->|否| C{"门A scope.authorized"}
    C -->|false| C1["admission=REJECTED<br/>status=REJECTED"]
    C -->|true| D{"门B 所有 dependsOn<br/>状态 === VERIFIED"}
    D -->|有未完成| D1["status=WAITING_DEPS<br/>挂起，不是 reject"]
    D -->|全部就绪| E["admission=PASSED<br/>status=READY"]

    style C1 fill:#f8cecc
    style D1 fill:#fff2cc
```

## 5. 状态机

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> WAITING_DEPS: 依赖未满足
    PENDING --> REJECTED: 未授权
    PENDING --> READY: 准入通过
    WAITING_DEPS --> READY: 上游 DONE 后级联解锁
    READY --> RUNNING: spawnTeammate 成功
    RUNNING --> READY: spawn 失败退回
    RUNNING --> VERIFIED: 五道门全过
    RUNNING --> REJECTED: 任一门失败
    VERIFIED --> [*]
    REJECTED --> [*]: 终态，下游永久不解锁
```

## 6. 关键差异：谁能解锁下游

```mermaid
flowchart LR
    subgraph SQL 级联（唯一真正解锁）
      SQL["_resolveDependencies<br/>db.mjs:196<br/>parent.status IN ('DONE','COMPLETED')"]
    end
    subgraph JS 准入
      JS["verifyAdmission 门B<br/>gates.mjs:42<br/>dep.status === 'VERIFIED'"]
    end
    SQL --> U1["WAITING → READY"]
    JS --> U2["依赖不满足 → WAITING_DEPS"]

    U1 -.->|两个判定口径不同| NOTE["SQL 认 DONE/COMPLETED<br/>JS 认 VERIFIED<br/>靠 syncAllTasksFromGraph 对齐"]
    U2 -.-> NOTE
```

## 7. 评测侧：跑一次评测发生了什么

```mermaid
sequenceDiagram
    participant R as eval-runner
    participant D as dsh headless
    participant S as Aegis 插件
    participant FS as runs/ 目录
    participant C as eval-score

    R->>FS: 记录跑之前的目录快照 runsBefore
    R->>D: spawn headless --json "目标"
    D->>S: 插件加载，惰性建 store
    S->>FS: 新建 runs/<runId>/（应只有 1 个）
    D-->>R: final 事件（Lead 结论）
    Note over R: 工兵还在异步取证，此时 state.json 是中间态
    R->>FS: listRuns 算差集 → 找新目录
    R->>FS: waitForSettled 等工兵落盘（上限 8 分钟）
    R->>C: 传 runDir
    C->>FS: 只读 state.json 的 blackboard.findings
    C-->>R: 得分 = 命中洞 / 总洞数
```

## 8. 已确认的问题点（对照上文图）

| 编号 | 位置 | 问题 | 状态 |
|---|---|---|---|
| P1 | `index.mjs` apply() | 启动即建 run → 空壳目录 | 已修（惰性 getter） |
| P2 | `handlers.mjs` plan_tasks | 续规划丢端口 → 判成换目标 → 另开 run | 已修（目标归一） |
| P3 | `aegis_verify_claim` | 只看 `metadata.path`，71% 证据被判不可重放 | 已修（从摘要还原路径） |
| **P4** | `gates.mjs:42` vs `db.mjs:196` | 两套依赖判定口径：JS 认 `VERIFIED`，SQL 认 `DONE/COMPLETED` | **待定** |
| **P5** | `workflow.mjs:248` | 任何失败都写 `REJECTED`，导致下游永久卡死 | **待定** |
| **P6** | 计分 vs 调度 | findings 不看任务状态（驳回照样计分），依赖看状态 | **待定** |
| P7 | `eval-runner.mjs:104` | 多目录时按字典序 `.pop()` 挑，可能读到空壳 | **待定** |
| P8 | 续规划 | 子会话引用别的 run 的 E#，证据号未按 run 隔离 | **待定** |
| P9 | `startWorkflow` S5 | `如果没有任何任务 VERIFIED` → 整体 `FAILED`，不生成报告 | 设计如此，待评估 |

## 9. 死代码与语义空洞

| 位置 | 说明 |
|---|---|
| `allVerified` | `aegis_complete_task` 里的变量，取值后无人使用 |
| S4–S6 / `COMPLETED` | `aegis_complete_task` 里的历史分支，现已由 `startWorkflow` 承担 |
| wave < 32 | 上界 32 是继承来的魔数，从未验证过依据 |
| `COMPLETED` vs `DONE` | 任务级用 `DONE`，运行级用 `COMPLETED`，两套命名并存 |
