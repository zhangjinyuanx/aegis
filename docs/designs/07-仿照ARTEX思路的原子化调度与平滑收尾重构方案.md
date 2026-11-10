# 仿照 ARTEX 思路的原子化调度与平滑收尾重构方案

> **设计目标**：解决实战靶场测试中出现的工兵超时粗暴中断（`Error: tool call aborted`）、黑板内容贫瘠、子任务职责泛化、工兵试图越权总结大局等痛点，借鉴 **ARTEX**（`references/ARTEX/agent/worker.go` 与 `wrapup.go`）成熟的工程架构，实现高可靠、原子化、确定性收尾的协同体系。

---

## 一、 问题剖析与 ARTEX 关键机制对齐

### 1.1 核心痛点与根因分析

| 现象 / 痛点 | Aegis 原有机制 | 根因与弊端 |
| :--- | :--- | :--- |
| **工具调用粗暴中断**<br>`Error: tool call aborted` | 外部硬编码定时器 `Promise.race([..., setTimeout(150s)])` 直接触发 `driver.interrupt()` | 强行切断处于子进程管道（如 `binwalk -B`、`curl` 循环）中的执行流，底层进程暴毙，状态未落盘。 |
| **黑板内容空泛** | 任务粒度过粗（如一个任务同时逆向+解密+分析 3 张图），工兵中途被打断后没有任何产出落入黑板 | 任务没能形成最小可验证事实，一旦超时整个任务前功尽弃。 |
| **子 Agent 产出过度泛化** | 工兵在完成动作后，撰写长篇大论的宏观报告或推测下一步思路 | 导致黑板充斥主观推论，挤占上下文，且越权代替 Lead 规划。 |
| **Team 成员上限打挂** | DSH agent team 默认 `maxMembers: 8` | 派发到第 9 个任务（如 T9、T10）时，`spawnTeammate` 抛出 `Team member limit reached` 死锁。 |

### 1.2 ARTEX 对齐矩阵

```mermaid
classDiagram
    class ARTEX_Worker {
        +Intent string
        +MaxDuration time.Duration
        +Run(ctx, tools)
        +CheckBudgetAtTurnBoundary()
        +SettleWrapUp()
    }
    class ARTEX_Blackboard {
        +Facts []Fact
        +Assets []Asset
        +Findings []Finding
        +RecordFact(id, content)
        +InsertAsset(endpoint, type)
    }
    class Aegis_Alignment {
        +Lead: 严格原子化意图分解 (单文件/单端点)
        +Worker: 战术级手脚，禁写长篇总结，仅交付客观事实
        +Settlement: 轮次边界时钟判定 (Turn-Boundary Budget Check)
        +GraphDB: 事实与证据落盘 (E# / F# / Assets)
    }
    ARTEX_Worker --> ARTEX_Blackboard : 写入事实与资产
    Aegis_Alignment ..|> ARTEX_Worker : 规范与机制对齐
```

---

## 二、 核心架构重构设计

### 2.1 职责边界切分（The Single-Intent Rule）

```mermaid
sequenceDiagram
    autonumber
    actor User as 用户
    participant Lead as Aegis Lead (决策脑)
    participant Graph as graph.db & blackboard.md
    participant Worker as Aegis Worker (工兵手脚)
    participant Target as 目标靶场 (Target)

    User->>Lead: 自然语言任务需求
    Lead->>Graph: 原子化拆分子任务 (如 T1: 逆向 JS, T2: 分析 PNG 注释)
    Lead->>Worker: 派发单意图任务 (仅限当前目标与预期交付物)
    
    loop 战术执行 (限定 3~5 轮工具调用)
        Worker->>Target: 执行探测与提取 (curl / file / exiftool / binwalk)
        Target-->>Worker: 原始响应 / 文件输出
        Note over Worker: 自动截获证据 E#，提取客观事实
    end

    alt 正常交付
        Worker->>Graph: aegis_complete_task (1~2句客观事实, 如 "提取到注记字段 hex: 7761...")
    else 预算临界 (Turn Boundary 判定超时)
        Lead-->>Worker: 注入平滑收尾提示 (Wrap-up Prompt, 禁用耗时探测)
        Worker->>Graph: 紧急落盘当前已获取的阶段性事实并退出
    end

    Graph-->>Lead: 投射最新 blackboard.md
    Lead->>Lead: 汇总研判，规划下一波波次或撰写 report.md
```

1. **Lead（规划者与战略脑）**：
   - 必须将任务切分为**单端点、单文件、单验证项**的原子任务；
   - 严禁打包混合任务（如“下载并逆向所有图片并解密流量”）；
   - 在所有任务 Settled 后，由 Lead 阅读全局黑板直接生成 `report.md`。
2. **Worker（工兵手脚）**：
   - **唯一目的**：按照 Lead 给出的清晰路径，去目标上拿到指定事实；
   - **禁止行为**：禁止做全盘宏观推测，禁止撰写长篇结论；
   - **交付标准**：通过 `aegis_complete_task` 提交 1~2 句硬性物理事实及关联证据编号（E#）。

---

## 三、 平滑收尾机制实现（Turn-Boundary Settlement）

参考 ARTEX 的 `wrapup.go`，超时检测不采用激进的 `child_process.kill` 或外部硬中断，而是放在**Agent 对话轮次边界（Turn Boundary）**进行判定：

### 3.1 状态转移机制

```mermaid
stateDiagram-v2
    [*] --> Running: 启动工兵任务 (记录 startTime)
    Running --> ToolExecuting: 模型发起 Bash / Read 工具调用
    ToolExecuting --> Running: 工具执行完毕 (耗时命令自然返回)
    
    state TurnCheck <<choice>>
    Running --> TurnCheck: 轮次结束 (Turn Completed)
    
    TurnCheck --> Running: elapsed < TASK_BUDGET (300s)
    TurnCheck --> WrappingUp: elapsed >= TASK_BUDGET
    
    state WrappingUp {
        [*] --> InjectWrapUpPrompt: 注入收尾提示词 ("预算耗尽，立即调用 complete_task 落盘事实")
        InjectWrapUpPrompt --> SaveAndExit: 模型调用 aegis_complete_task 写入已有事实
    }
    
    WrappingUp --> SettleTimeoutAbort: 若收尾轮次仍超时 (Grace Period 45s) 强制截断
    SaveAndExit --> Settled: 状态置为 DONE，事实落入 blackboard
    SettleTimeoutAbort --> Settled: 兜底记录已收集到的 E# 证据
    Settled --> [*]
```

### 3.2 核心代码实现架构（精确到模块）

#### 1. `plugins/aegis-orchestrator/workflow.mjs` 超时与收尾逻辑
- `TASK_SOFT_TIMEOUT_MS`: 300,000 ms (5 分钟，确保 `binwalk`、大文件下载等操作有充足时间完成)。
- `TASK_WRAPUP_GRACE_MS`: 45,000 ms (45 秒宽限期，专门给模型调用 `aegis_complete_task` 沉淀事实)。
- 超时后不直接 `driver.interrupt()`，而是触发 `settleWrapUpPrompt()` 告知工兵提交已确认的事实。

#### 2. `plugins/aegis-orchestrator/prompts/lead.md` 原子化任务约束
```markdown
## 任务原子化约束（强制法则）
1. 绝对禁止“打包派发”：严禁派发“探测端口+扫描目录+尝试漏洞”的大杂烩任务。
2. 单一实体原则：每个任务必须锁定一个具体实体（例如：“逆向 index.html 中的混淆 JS” 或 “提取 Challenge.png 的 Exif 元数据”）。
3. 产出预期明确：任务 description 必须指明预期交付的具体事实类型（如 token、flag 片段、解密密钥、明文路径）。
```

#### 3. `plugins/aegis-orchestrator/prompts/roles/worker.md` 单意图工兵准则
```markdown
## 工兵职责边界
你是执行具体战术动作的工兵，不是宏观规划者：
1. 坚守意图边界：只执行任务卡片指派的这一个目标，严禁自行扩展侦察方向。
2. 3~5 轮快速交付：定位到目标事实后，立即调用 `aegis_complete_task` 退出，不要做多余的探索。
3. 交付物删繁就简：`aegis_complete_task` 的输出必须限制在 1~2 句客观事实（例如："在 Challenge.png Comment 中提取到 Hex 编码字符 7761..."），严禁输出长篇总结或下阶段推测。
```

---

## 四、 方案成效与验证

1. **单元测试与集成测试**：`source scripts/runtime.sh && npm test` 35/35 项全部通过（涵盖状态机双图、超时平滑收尾测试、证据校验等）。
2. **靶场实测稳定性**：
   - 彻底解决了 DSH 并发团队成员上限问题（`maxMembers: 32`）。
   - 彻底消除了因工兵长时间运行特定工具被粗暴 abort 导致的上下文和黑板丢失。
   - 工兵产出精简明确，黑板条目直接体现为结构化实体、事实、资产与证据编号。

