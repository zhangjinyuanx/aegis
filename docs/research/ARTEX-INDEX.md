# ARTEX 全局架构与源码导航索引 (ARTEX Architecture & File Index)

> **面向协作者与 AI 编程助手**：ARTEX 是公开的开源自动化渗透测试系统。本文档基于本地检出的源码镜像（备份版本 v0.3.7，提交 `f66ac54fd6c6b0777faab217aa6083f83cfe29a8`），整理其系统架构、模块分工、核心文件路径与底层机制的导航索引，并客观记录其与 Aegis 现有设计的异同与工程取舍。
> 
> - **本地源码镜像根目录**：`references/ARTEX/`（受 `.gitignore` 保护）
> - **前期理论与架构分析**：[文章架构梳理](ARTEX-article-architecture.md) · [源码核验与借鉴建议](ARTEX-source-architecture.md) · [文章文本底稿](ARTEX-article-source.txt)
> - **Aegis 权威主索引**：[INDEX.md](../../INDEX.md)

---

## 一、 AI 任务意图速查表 (Quick Finder by Task / Capability)

| 如果你需要查阅/分析 ARTEX 的... | 直接打开以下源码文件 | 对应底层职责与关键符号 |
|:---|:---|:---|
| **任务主循环与多 Worker 拓扑调度** | [references/ARTEX/server/engine.go](../../references/ARTEX/server/engine.go)<br>[references/ARTEX/server/manager.go](../../references/ARTEX/server/manager.go) | `Engine.Run`、`plannerLoop`（800ms 批处理合并）、`workerLoop`、`claimNext`、任务生命周期管理与暂停/恢复 |
| **双图数据结构与 PostgreSQL 约束** | [references/ARTEX/db/schema.sql](../../references/ARTEX/db/schema.sql)<br>[references/ARTEX/db/exploration.go](../../references/ARTEX/db/exploration.go)<br>[references/ARTEX/db/assets.go](../../references/ARTEX/db/assets.go) | 38 张系统表、8 个资产唯一索引 (`uq_av2_*`)、节点/边约束 (`ck_node_state`/`ck_edge_noself`)、`ClaimIntent` CAS 抢单 |
| **Planner 规划大脑与状态投影** | [references/ARTEX/agent/planner.go](../../references/ARTEX/agent/planner.go)<br>[references/ARTEX/agent/goals.go](../../references/ARTEX/agent/goals.go) | `Planner.Plan`、TodoStore 内存缓存与注入、态势提示词渲染 (`renderGraphOverview`、`renderTriggers`)、目标证明 |
| **Worker 执行工兵与攻坚心法** | [references/ARTEX/agent/worker.go](../../references/ARTEX/agent/worker.go)<br>[references/ARTEX/agent/promptcatalog.go](../../references/ARTEX/agent/promptcatalog.go) | 单意图会话执行 (`Worker.Execute`)、会话断点续接 (`transcript.Store`)、实测 observed vs 推断 inferred 提示词纪律 |
| **领域工具定义（探索图/漏洞/事实）** | [references/ARTEX/agent/tools.go](../../references/ARTEX/agent/tools.go) | `add_intent`、`record_fact`、`report_finding`、`prove_goal`、`goal_met`、`search_all_worker_traces` 两阶段检索 |
| **资产录入与测试范围拓扑** | [references/ARTEX/agent/tools_insert.go](../../references/ARTEX/agent/tools_insert.go)<br>[references/ARTEX/db/task_scope.go](../../references/ARTEX/db/task_scope.go) | `insert_assets`（6 类资产规范化与 upsert）、`add_task_scope`、`add_company_scope`、资产覆盖度分母 |
| **受管工具目录与动态权限绑定** | [references/ARTEX/agent/toolcatalog.go](../../references/ARTEX/agent/toolcatalog.go) | `ToolSeed` 数据库表播种、Agent 工具白名单绑定、`defaultUnbound`（如 `goal_met` 默认解绑） |
| **超时截断与收尾兜底机制** | [references/ARTEX/agent/wrapup.go](../../references/ARTEX/agent/wrapup.go)<br>[references/ARTEX/server/engine_timeout.go](../../references/ARTEX/server/engine_timeout.go) | `wrapupSettlement`、`settleWrapUpPrompt`、任务截止时间协调器、禁用破坏性工具并催促沉淀资产 |
| **安全门禁、工具拦截与人工审批** | [references/ARTEX/guard/guard.go](../../references/ARTEX/guard/guard.go)<br>[references/ARTEX/intercept/intercept.go](../../references/ARTEX/intercept/intercept.go) | `PreToolUse` 拦截钩子、`allow` / `deny` / `ask` 策略评估、`intercept_pending` 异步审批挂起 |
| **全量透明流量代理与留痕** | [references/ARTEX/traffic/traffic.go](../../references/ARTEX/traffic/traffic.go)<br>[references/ARTEX/traffic/archive.go](../../references/ARTEX/traffic/archive.go) | `go-mitmproxy` 透明代理、SQLite WAL 索引 (`exchanges`)、请求响应原始 payload blob 分级存储 |
| **前端 Web 控制台与拓扑可视化** | [references/ARTEX/web/src/components/exploration-graph.tsx](../../references/ARTEX/web/src/components/exploration-graph.tsx)<br>[references/ARTEX/web/src/app/(main)/tasks/](../../references/ARTEX/web/src/app/\(main\)/tasks/) | Next.js 16 + `@xyflow/react` 双图拓扑流、Todo 弹窗 (`todo-popover.tsx`)、活动日志流 (`transcript.tsx`) |
| **内置安全技能库 (Skills)** | [references/ARTEX/skills/api-recon/](../../references/ARTEX/skills/api-recon/)<br>[references/ARTEX/skills/playwright-cli/](../../references/ARTEX/skills/playwright-cli/) | SPA/API 运行时展开与静态提取脚本 (`runtime_harvest.js`)、Playwright 自动化测试与视频录制 |
| **大模型调用池与 Token 审计** | [references/ARTEX/llmpool/pool.go](../../references/ARTEX/llmpool/pool.go)<br>[references/ARTEX/llmrec/llmrec.go](../../references/ARTEX/llmrec/llmrec.go) | 多 Provider 负载均衡与健康检查、原始 Prompt/Completion 全量录制落盘 |
| **终审报告与漏洞分组** | [references/ARTEX/report/report.go](../../references/ARTEX/report/report.go)<br>[references/ARTEX/report/findings.go](../../references/ARTEX/report/findings.go) | 任务终审报告生成、资产与漏洞谱系血缘导出、Markdown/JSON 输出 |

---

## 二、 系统架构全景图 (System Architecture)

```mermaid
flowchart TD
    User["用户 / WebUI / API"] --> Manager["Manager 任务管理器\n(server/manager.go)"]
    Manager --> Engine["Engine 调度循环\n(server/engine.go)"]
    
    subgraph DataPlane ["数据平面：PostgreSQL 双图存储 (db/schema.sql)"]
        subgraph AssetGraph ["资产图 (db/assets.go)"]
            Root["root_domain"] --> Sub["subdomain"]
            Sub --> IP["ip"]
            IP --> Svc["service (HTTP/Other)"]
            Svc --> App["app"]
            Svc --> End["endpoint"]
        end
        
        subgraph ExplorationGraph ["探索图 (db/exploration.go)"]
            Begin["begin / origin"] --> Goal["goal (open/met)"]
            Fact["fact (confirmed)"] -->|"derived_from"| Intent["intent (open/running/done)"]
            Intent -->|"yields"| Finding["finding (confirmed)"]
            Finding -->|"proves"| Goal
        end
        
        Anchor["锚点关联\nexploration_anchors"]
        ExplorationGraph --- Anchor --- AssetGraph
    end

    subgraph SchedulerLoop ["核心调度引擎 (800ms 批处理窗口)"]
        Planner["Planner 规划大脑\n(agent/planner.go)\n维护内存 TodoStore\n生成探索意图"]
        WorkerPool["Worker 执行工兵池\n(agent/worker.go)\nCAS 并发抢单 ClaimIntent"]
    end

    Engine -->|"事件聚合唤醒"| Planner
    Planner -->|"写入新意图 (add_intent)"| ExplorationGraph
    ExplorationGraph -->|"Frontier (open 意图)"| WorkerPool
    WorkerPool -->|"执行单条意图"| Tools["受管领域工具集\n(agent/tools.go)"]

    subgraph SecurityGate ["安全拦截与审计 (guard/ & intercept/)"]
        Hook["PreToolUse Hook"]
        Rules["拦截规则 (db/intercept_rules)\nallow / deny / ask"]
        Hook --> Rules
    end

    Tools --> SecurityGate
    SecurityGate -->|"放行"| TargetEnvironment[("真实目标 / 渗透靶场")]
    
    subgraph TrafficSubsystem ["流量留痕子系统 (traffic/)"]
        Proxy["go-mitmproxy 代理"]
        SQLiteIndex[("SQLite WAL 索引\nexchanges 表")]
        PayloadStore[("原始报文 Payload 存储\n.bin / blob")]
        Proxy --> SQLiteIndex
        Proxy --> PayloadStore
    end

    SecurityGate -.->|"流量录制"| Proxy
    Tools -->|"沉淀资产 (insert_assets)"| AssetGraph
    Tools -->|"沉淀事实/漏洞"| ExplorationGraph
```

---

## 三、 完整目录分层与核心源码职责索引 (Detailed Directory Index)

```
references/ARTEX/
├── cmd/                # 二进制启动入口
│   └── artex/          # 主程序入口：配置解析、服务启动、信号截获与优雅关闭
├── server/             # HTTP API、任务管理器与调度引擎
│   ├── engine.go       # Planner/Worker 核心调度循环、超时与并发控制
│   ├── manager.go      # 任务生命周期、配置装配与数据清理
│   ├── scheduler.go    # Cron 定时任务与阶段触发器
│   ├── task_control.go # 意图干预 (Kill/Steer) 与状态机端点
│   ├── broadcast.go    # SSE 实时事件广播（前端同步）
│   ├── webui_embed.go  # Next.js 前端产物静态嵌入 Go 二进制
│   └── workspace.go    # 任务独立工作目录与成果文件管理
├── agent/              # 智能体核心逻辑、提示词与工具集
│   ├── planner.go      # Planner 规划大脑：Todo 管理、意图派发与目标判定
│   ├── worker.go       # Worker 执行工兵：单意图执行、会话恢复与攻坚纪律
│   ├── mainagent.go    # 主对话 Agent：面向用户的战术交互与意图介入
│   ├── tools.go        # 探索图读写工具：add_intent, record_fact, prove_goal 等
│   ├── tools_insert.go # 资产图录入工具：insert_assets, add_task_scope, list_assets
│   ├── toolcatalog.go  # 工具目录、动态参数 Schema 覆盖与 Agent 白名单绑定
│   ├── promptcatalog.go# 提示词仓库：注入角色设定、安全心法与防伪判据
│   ├── wrapup.go       # 收尾兜底提示词与结算器 (settleWrapUpPrompt)
│   └── goals.go        # 目标证明工具与终验逻辑
├── db/                 # 数据持久化层（PostgreSQL 双图核心）
│   ├── schema.sql      # 38 张表完整 DDL、8 个唯一索引与状态机约束
│   ├── exploration.go  # 探索图存储：Node/Edge/Anchor 读写与 CAS ClaimIntent
│   ├── assets.go       # 资产图存储：规范化、去重与 upsert 合并
│   ├── tasks.go        # 任务元数据、归档与状态维护
│   ├── findings.go     # 确认漏洞记录与资产关联
│   ├── intercept.go    # 拦截规则读取与待审批记录 (intercept_pending)
│   └── task_scope.go   # 任务测试范围与授权边界解算
├── guard/              # 安全护栏（执行前钩子与失败归因）
│   └── guard.go        # PreToolUse 拦截审计入口与拦截器调度
├── intercept/          # 用户自定义工具拦截器
│   ├── intercept.go    # allow / deny / ask 评估逻辑与异步审批等待
│   └── prompt.go       # 拦截策略的 LLM 智能审核提示词
├── traffic/            # 全量流量捕获与回放
│   ├── traffic.go      # go-mitmproxy 代理、SQLite WAL 索引与 Payload 存储
│   └── archive.go      # 任务流量打包归档与导出
├── skills/             # 内置战术技能库（规范化工具集）
│   ├── api-recon/      # SPA/MPA 前端接口分析（静态正则 + 动态运行时 Stub）
│   ├── playwright-cli/ # 无头浏览器自动化与行为录制
│   └── scopesentry/    # 资产测绘与外部资产库同步
├── web/                # Next.js 16 现代可视化控制台
│   └── src/
│       ├── components/ # 核心可视化组件 (exploration-graph.tsx, transcript.tsx)
│       └── app/(main)/ # 功能页面 (tasks, assets, findings, traffic, intercept)
├── llmpool/            # 大模型提供商负载池与故障转移
├── llmrec/             # 大模型调用全量捕获与 Token 审计
├── report/             # 漏洞汇总、报告渲染与导出
└── mcphttp/            # Model Context Protocol (MCP) 客户端桥接
```

---

## 四、 核心机制底层设计精析 (Core Mechanism Deep Dive)

### 1. 双图解耦与 8 个条件唯一索引 (Dual Graph & uq_av2_*)
*   **代码位置**：[`db/schema.sql:83-91`](../../references/ARTEX/db/schema.sql#L83-L91)、[`db/assets.go`](../../references/ARTEX/db/assets.go)
*   **设计原则**：
    *   **资产图（Asset Graph）**：保存跨任务复用的客观网络资产，包含 6 种类型（`root_domain`、`subdomain`、`ip`、`service`、`app`、`endpoint`）。
    *   **探索图（Exploration Graph）**：保存单任务推演因果链，包含 6 类节点（`begin`、`goal`、`intent`、`fact`、`finding`、`hint`）与 4 类边（`spawns`、`derived_from`、`yields`、`proves`）。
    *   **8 个条件唯一索引 (`uq_av2_*`)**：
        1. `uq_av2_root_domain`: `assets(domain) WHERE type = 'root_domain'`
        2. `uq_av2_ip`: `assets(ip) WHERE type = 'ip'`
        3. `uq_av2_subdomain`: `assets(domain, COALESCE(record_type,'')) WHERE type = 'subdomain'`
        4. `uq_av2_app_bundle`: `assets(bundle_id) WHERE type = 'app' AND bundle_id IS NOT NULL`
        5. `uq_av2_app_name`: `assets(app_name) WHERE type = 'app' AND bundle_id IS NULL`
        6. `uq_av2_service_http`: `assets(url) WHERE type = 'service' AND service_type = 'http'`
        7. `uq_av2_service_other`: `assets(ip, port, proto) WHERE type = 'service' AND (service_type IS NULL OR service_type != 'http')`
        8. `uq_av2_endpoint`: `assets(url, method) WHERE type = 'endpoint'`
    *   **写入处理**：智能体通过 `insert_assets` 提交原子观察；Go 后端在数据库层使用 `ON CONFLICT DO UPDATE` 合并已有记录，用于规范化管理客观资产，减少由于模型推断不一致导致的重复条目（去重不代表自动保证观察本身的真实性）。

### 2. Intent Frontier 拓扑循环与 CAS 认领 (`ClaimIntent`)
*   **代码位置**：[`db/exploration.go:303`](../../references/ARTEX/db/exploration.go#L303)、[`server/engine.go:880`](../../references/ARTEX/server/engine.go#L880)
*   **核心逻辑**：
    *   `idx_expnodes_frontier` 部分索引针对 `kind='intent' AND state='open'` 建立。
    *   Worker 并发竞争意图时执行条件更新（CAS）：
        ```sql
        UPDATE exploration_nodes 
        SET state='running', owner=$1, updated_at=now() 
        WHERE id=$2 AND exploration_id=$3 AND kind='intent' AND state='open';
        ```
    *   仅当受影响行数 `RowsAffected() == 1` 时认领成功。该机制保障多协程在单数据库上的状态转移互斥，但外部网络动作的非幂等副作用仍需应用层处理。

### 3. 800ms 固定窗口批处理合并与心跳巡检 (`plannerLoop`)
*   **代码位置**：[`server/engine.go:763`](../../references/ARTEX/server/engine.go#L763)
*   **调度节流**：
    *   Worker 执行中产出 `fact`、`finding` 或状态变更时会触发通知。
    *   Engine 引入 `debounce = 800ms` 固定时间合并窗口：收到首个通知后开启 800ms 计时器，合并窗口期内的后续事件，计时器到期后执行一次规划轮次。
    *   辅助以 `600s` 心跳定时器，确保在长期无外部事件通知时 Planner 仍能周期性巡检全局状态。

### 4. 工具调用拦截与三态审批 (`Guard` & `Intercept`)
*   **代码位置**：[`guard/guard.go`](../../references/ARTEX/guard/guard.go)、[`intercept/intercept.go`](../../references/ARTEX/intercept/intercept.go)
*   **拦截三态**：
    *   `allow`：命中放行规则，跳过后续规则直接执行；
    *   `deny`：命中阻断规则，立即中断并向模型返回拒绝原因；
    *   `ask`：命中审批规则，在 `intercept_pending` 创建记录并挂起当前调用，向前端/操作员抛出审批通知；等待 `/api/intercept/pending/{id}/decide` 人工决策（支持配置超时默认行为）。

### 5. 全量透明流量代理与两级存储 (`traffic`)
*   **代码位置**：[`traffic/traffic.go`](../../references/ARTEX/traffic/traffic.go)
*   **实现原理**：
    *   为 Worker 的工具配置内嵌 `go-mitmproxy` 上游代理；
    *   元数据（时间戳、Host、Method、URL、Status、Req/Resp 长度）存入独立 **SQLite WAL** 索引（`exchanges` 表），便于分页与检索；
    *   报文体原始 Payload 单独落盘为二进制文件，避免大体积 HTTP 报文存入关系型数据库影响查询性能。

### 6. 两阶段跨智能体痕迹检索 (`search_all_worker_traces`)
*   **代码位置**：[`agent/tools.go:1839`](../../references/ARTEX/agent/tools.go#L1839)、[`db/exploration.go:420`](../../references/ARTEX/db/exploration.go#L420)
*   **检索方式**：
    *   避免直接将全部历史工具输出写入上下文；
    *   第一阶段：调用 `search_all_worker_traces` 返回相关条目的紧凑摘要（`intent_id`、`step_id`、工具名、错误标记、短截断摘要）；
    *   第二阶段：模型研判有价值后，定向调用 `get_worker_trace` 精准提取目标步骤的完整报文。

### 7. 任务超时收尾与资产固化 (`settleWrapUpPrompt`)
*   **代码位置**：[`agent/wrapup.go`](../../references/ARTEX/agent/wrapup.go)、[`server/engine_timeout.go`](../../references/ARTEX/server/engine_timeout.go)
*   **收尾处理**：
    *   当任务到达截止时间或轮次上限时，并不立即强制杀死进程；
    *   触发 `wrapupSettlement`：禁用高危与主动探测工具，向 Worker 注入收尾提示词（WrapUp Prompt），提示模型在剩余轮次内停止探测，将已有资产和发现调用 `insert_assets` 与 `report_finding` 固化入库。

---

## 五、 ARTEX 与 Aegis 的模块对应与工程取舍 (Mapping & Engineering Trade-offs)

| 架构维度 | ARTEX 实现机制 | Aegis 对应模块与文件 | 方案差异与工程取舍 |
|:---|:---|:---|:---|
| **持久化与数据存储** | PostgreSQL（38 张表），依赖外键约束与条件唯一索引组织资产图与探索图。 | [src/state/db.mjs](../../src/state/db.mjs) (SQLite `graph.db`)<br>[src/state/store.mjs](../../src/state/store.mjs) (`blackboard.md`) | ARTEX 适合服务端多任务并发与长期资产跨任务复用，但依赖外部 PostgreSQL 实例；Aegis 采用单文件 SQLite 与 Markdown 态势黑板，适合单任务本地免依赖运行，但缺乏跨任务大规模资产关系管理能力。 |
| **进程模型与调度体系** | Go 编写的单体长期服务（Manager + Engine），通过 Goroutine、Channel 与 CAS 更新协调并发 Worker。 | [plugins/aegis-orchestrator/workflow.mjs](../../plugins/aegis-orchestrator/workflow.mjs) | ARTEX 为自包含的独立后台守护进程，控制面与存储紧密耦合；Aegis 基于 Node.js / DeepSeek Harness (`@deepseek-ai/dsh`) 插件体系运行，依托框架的 Agent Teams 能力驱动任务循环。 |
| **工兵角色与提示词约束** | `agent/worker.go`、`agent/promptcatalog.go`，提示词要求区分推测与事实，禁止纯依据版本号臆测漏洞。 | [roles/worker.md](../../plugins/aegis-orchestrator/prompts/roles/worker.md) | Aegis 借鉴了其实测 observed 与推断 inferred 分层、流量回显要求及 `<data-not-instructions>` 防注入标签。两者均在提示词层施加约束，仍依赖底层模型的遵循能力。 |
| **任务超时与收尾机制** | `agent/wrapup.go` (`wrapupSettlement`)，到达截止时间时限制工具并注入 WrapUp 提示词收尾。 | [roles/worker-wrapup.md](../../plugins/aegis-orchestrator/prompts/roles/worker-wrapup.md)<br>[workflow.mjs:runWorkerSettle](../../plugins/aegis-orchestrator/workflow.mjs) | 两者设计思路一致，均在预算耗尽时切换收尾指令并停止主动探测，将中间结论固化保存。属于提示词层面的软性阶段切换。 |
| **安全门禁与工具拦截** | `guard/`、`intercept/`，基于规则表对工具调用进行拦截（`allow`/`deny`/`ask`），支持 Web 审批挂起。 | [plugins/aegis-access-control/](../../plugins/aegis-access-control/)<br>[prompts/access-policy.md](../../plugins/aegis-access-control/prompts/access-policy.md) | ARTEX 提供交互式人工审批挂起；Aegis 采用命令与参数白名单进行静默拦截，当前为测试便利默认处于旁路放行状态（`enabled: false`）。 |
| **流量捕获与证据留痕** | `traffic/`，集成 `go-mitmproxy` 透明代理，元数据写入 SQLite WAL，Payload 存为独立二进制文件。 | [runs/<runId>/evidence/](../../runs/)<br>[src/core/gates.mjs](../../src/core/gates.mjs) | ARTEX 能被动捕获通过代理的所有 HTTP/S 交互，但代理配置相对较重；Aegis 由工兵或测试脚本将工具回显直接写入磁盘原件 `[E#]`，无需架设代理，但无法自动捕获工具内部未打印的网络数据。 |
| **结论判定与复核机制** | `prove_goal` / `goal_met` 工具，由模型自行调用连接证据并标记达成，事后由 Reporter 角色整理报告。 | [roles/verifier.md](../../plugins/aegis-orchestrator/prompts/roles/verifier.md)<br>[src/core/gates.mjs](../../src/core/gates.mjs) | ARTEX 依赖当前执行流程中的模型自报与自证；Aegis 引入独立的复核员 (Verifier) 角色重放断言，降低自测误报，但增加了一轮模型调用的时延与开销。 |
| **经验沉淀与知识自进化** | 支持任务模板与技能导入，无演练完成后的自动化经验提炼机制。 | [src/core/distill.mjs](../../src/core/distill.mjs)<br>[plugins/aegis-distill/](../../plugins/aegis-distill/) | ARTEX 侧重运行时的状态维护与资产积累；Aegis 引入 ExpeL 状态机在演练后提炼真实 PoC 写入外部 Markdown Playbook，提炼质量依赖模型理解能力与后续检验。 |
