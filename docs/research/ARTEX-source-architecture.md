# ARTEX 源码架构核验与 Aegis 借鉴建议

> 2026-10-12 更新：本文源码核验结论保留；末尾针对 Aegis 的阶段建议属于此前讨论，当前异步多 Agent 方案见[当前 PPT 方案](../../文档/演示/Aegis-Agent-DeepSeek-Harness-PPT-草稿.md)。

分析日期：2026-10-11。结论先说：值得借鉴的是把任务状态、工具执行、证据和模型会话分开，以及数据库原子领取与按需读取证据。不能直接接受文章关于“真值不受模型污染”“严格 DAG”“硬依赖调度”“永久禁止模型宣布完成”和“零依赖”的强保证。

## 1. 本次实际读了哪份源码

文章见 [文章架构梳理](ARTEX-article-architecture.md)。原仓库 `https://github.com/Autumn-27/ARTEX` 本次 GitHub 页面与 REST API 均返回 404，git clone 也未成功；这只证明本次无法公开访问，不据此推断删除或转私有的原因。

下载来源为公开备份 [dikoweii/AR-TEX](https://github.com/dikoweii/AR-TEX)。本地源码在 [docs/research/ARTEX](https://github.com/dikoweii/AR-TEX/tree/f66ac54fd6c6b0777faab217aa6083f83cfe29a8)，已加入项目 .gitignore，避免把整份第三方项目混进 Aegis 的代码提交。保留了 Git 历史。

| 项目 | 实际值 |
| --- | --- |
| 下载时备份 HEAD | f3e3f54b6c93916388a0a3dc6a439893a9abe37a |
| 阅读时检出提交 | f66ac54fd6c6b0777faab217aa6083f83cfe29a8 |
| 提交信息 | docs(changelog): 发布 0.3.7 |
| 提交日期 | 2026-08-31 |
| 版本依据 | 此提交 CHANGELOG.md 的 0.3.7 发布条目 |
| 标签情况 | 本次备份没有 v0.3.7 标签，按发布提交定位，不声称验证过原仓库标签 |

固定提交在线入口：[本次阅读的源码树](https://github.com/dikoweii/AR-TEX/tree/f66ac54fd6c6b0777faab217aa6083f83cfe29a8)。本地检出为 detached HEAD，没有修改下载源码。

本次进行架构相关路径的静态阅读，包括入口、调度、Planner / Worker、工具目录、资产与探索存储、约束与拦截、流量存储、重启恢复等。没有安装 ARTEX、运行扫描或执行其测试，也没有逐行审阅整个项目。norma SDK 是外部依赖，此次没有下载并独立审计它的内部实现。

历史提交 go.mod 使用 Go 1.26.3、norma v0.3.3、pgx 和 modernc.org/sqlite。schema.sql 中确有 38 个 CREATE TABLE IF NOT EXISTS 声明，但表数与代码量不作为质量判断。

## 2. 实际架构与模块分工

```mermaid
flowchart TD
    U[用户] --> UI[Next.js 前端\n可静态导出并内嵌 Go]
    UI --> API[server\nHTTP API、鉴权、事件输出]
    API --> M[Manager\n任务与存储生命周期]
    M --> E[Engine\nPlanner 循环、Worker 池、截止时间]
    E --> P[Planner\n规划、Todo、意图生成与目标判断]
    E --> W[Worker\n执行单条意图]
    P --> SDK[norma SDK\n模型会话与工具循环]
    W --> SDK
    SDK --> TS[ToolSet\n读写资产、事实、发现与目标]
    TS --> PG[(PostgreSQL\n任务、资产、探索节点、activity)]
    W --> G[Guard / Intercept\n工具调用拦截与审批]
    SDK --> PX[流量记录代理]
    PX --> TR[SQLite 流量索引与正文文件]
    API --> H[主 Agent / 目标拆解\n人工介入与目标配置]
    H --> TS
```

这不是一个只靠提示词的 ReAct 脚本，而是自带任务控制与存储的应用，底下使用 norma 执行模型工具循环。对应到 Aegis，可以借鉴“业务控制器＋Agent SDK”的职责分工；没有必要为了模仿它改用 Go 或 norma。

| 文件 | 主要职责 |
| --- | --- |
| [cmd/artex/main.go](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/cmd/artex/main.go) | 启动 Manager、服务、信号与关闭流程 |
| [server/manager.go](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/server/manager.go) | 管理任务、数据库及运行配置 |
| [server/engine.go](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/server/engine.go) | Planner / Worker 调度、暂停、截止时间与收尾 |
| [agent/planner.go](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/agent/planner.go) | 每轮规划会话、态势输入、共享 Todo |
| [agent/worker.go](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/agent/worker.go) | 单意图执行、工具配置与历史会话恢复 |
| [agent/tools.go](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/agent/tools.go) | 探索图查询、意图、事实、发现、目标证明 |
| [agent/tools_insert.go](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/agent/tools_insert.go) | 批量资产提交与范围相关工具 |
| [agent/toolcatalog.go](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/agent/toolcatalog.go) | 工具目录、Agent 绑定和配置覆盖 |
| [db/schema.sql](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/db/schema.sql) | 数据结构、唯一约束、索引及幂等迁移 |
| [db/assets.go](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/db/assets.go) | 资产规范化与 upsert |
| [db/exploration.go](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/db/exploration.go) | 节点、边、领取、过程日志和重开 |
| [guard/guard.go](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/guard/guard.go)、[intercept/intercept.go](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/intercept/intercept.go) | 工具钩子、allow / deny / ask、审批等待 |
| [traffic/traffic.go](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/traffic/traffic.go) | 代理留痕、SQLite 索引、响应正文存储 |

入口文件中仍有“dual SQLite graph stores”的旧注释，但 db/db.go 实际使用 pgx PostgreSQL 驱动。阅读时应优先依据实现，不把旧注释当成当前数据库方案。

## 3. 沿一次任务看控制流程

任务由 server 和 Manager 管理，关联自己的 ExplorationStore。Engine.Run 为任务启动一个 Planner 循环和配置数量的 Worker 循环，并设置任务截止时间协调器。不是每个 Worker 都维护自己的全局任务完成状态。

如果任务已经有 open 或 running 意图，Engine 可以跳过首次规划，让 Worker 先处理已有步骤；没有活动意图时，才通知 Planner 开始规划。这减少了已经有计划时不必要的模型调用。

Planner 被事件或心跳唤醒后，合并短窗口内通知，检查暂停、删除、终态和收尾状态，再读取态势并创建本轮模型会话。共享 Todo 被传入 norma Options，并渲染进输入。模型通过工具生成意图、查询事实或证明目标。

Worker 先查询 frontier，按优先级和 ID 顺序寻找 open 意图，然后调用 ClaimIntent。只有数据库原子更新成功，才执行。运行过程中产生 activity，发现或完成事件再触发 Planner。Worker 结束后，Engine 根据运行原因和写入结果决定意图如何落状态。

这套结构的核心是“任务控制独立于一次模型会话”。但是目标证明仍有模型参与，不是所有决策都已变成确定性代码。

## 4. 双图是真的，强保证需要分开看

### 资产去重与真实性

schema.sql 约束六种资产类型。db/assets.go 对域名、URL、服务等进行规范化，UpsertSubdomain 等路径会补充关联资产，写入使用 ON CONFLICT DO UPDATE 合并观察结果。

本次版本实际有 **8 个 uq_av2_* 资产唯一索引**，而不是文章说的 9 个。重复提交通常是合并更新，不是全部直接拒绝。

这是资产身份一致性机制。它不验证模型说“这个服务存在”是否真实，也不能自动消除错误观察。对 Aegis 应借鉴规范化、去重和证据来源，不能把所有模型输入标为不可污染的真值。

### 节点状态与有向图

schema.sql 接受 begin、goal、intent、fact、finding、hint 六种节点；begin 保留兼容旧根节点，当前还可使用 fact/origin 作为任务起点。intent 不仅有 open/running/done/exhausted，还包括 paused、blocked、stopped；fact 还有 origin。

CHECK 约束限制节点种类与状态组合，**不等于检查每一次状态变更的合法前态**。ClaimIntent 等具体写入函数另外通过条件更新控制转换。

边限定四类关系并禁止自环，但 ExplorationStore.Link 只是 INSERT ... ON CONFLICT DO NOTHING，未进行通用递归环检测。本次查看的 schema 与 Link 路径不能证明任意写入都保持 DAG。

addOneIntent 确实要求 parent_ids 指向已存在的 fact/finding，并把上游事实连接到新意图；这个受控创建路径有助于保持因果顺序。但它验证的是节点存在与类型，没有单独检查 fact 的 state 是否 confirmed。注释和提示词中的“已确认”不能视为所有条件都被代码实现。

真实常见关系是：origin fact 或已有 fact/finding → derived_from → intent；intent → yields → fact/finding；fact/finding → proves → goal。文章中“intent 通过 proves 证明 finding”的说法不符合 proveGoal 的实际路径。

exploration_anchors 关联探索节点与资产，是来源与目标关联，不是访问隔离。Anchor 的源码注释明确说明：它不限制资产可见性，跨任务资产仍可查询。

## 5. 调度与恢复的核验

### 800ms 是固定窗口合并

Engine 构造时将 debounce 设为 800ms。plannerLoop 收到通知后启动一次 timer，期间消费其他通知，timer 到期后执行规划。它没有在每个新事件到来时重置这个 timer，所以更准确地说是固定时间窗口的事件合并，不是“直到事件静默 800ms 才执行”的防抖。

还存在心跳兜底：间隔下限为 600 秒。不能只看事件通知就认为没有变化时 Planner 永远不会再运行。

### CAS 领取已实现，但不是外部动作恰好一次

db/exploration.go 的 ClaimIntent 使用带 exploration_id、kind 和 state='open' 条件的 UPDATE，RowsAffected()==1 才领取成功。Frontier 用部分索引支持开放意图查询。适合单数据库上的并发领取，不需要先引入消息队列。

这只能保证领取状态转换互斥。进程可能在外部动作完成后、结果保存前崩溃，重开任务后再次执行；数据库领取不能单独解决这种重复副作用。

### 恢复不只做一次 SQL 查询

server/server.go 启动时加载已有任务，调用 ResetRunningIntents 把遗留 running 改回 open，恢复暂停状态、截止时间协调器及已接纳任务循环。Worker 支持从 transcript 恢复会话。

所以数据库确实是恢复的重要基础，但恢复包含任务生命周期、Worker 历史和运行时重建。Planner Todo 位于进程内 map，没有在所读路径中看到它写入数据库；进程重启或 Planner 重建后不能依赖原 Todo 仍存在。CHANGELOG 的 0.3.7 条目也明确提到某些 Worker 介入消息仅存内存、不做崩溃恢复。

## 6. Todo、痕迹与完成判定

### Todo 保持记忆，不是硬依赖调度器

Planner.todoFor 按 exploration ID 缓存 norma TodoStore，并将待办渲染进下一轮输入。关于“前置已完成、事实已存在才派下一步”的要求写在 renderPlannerTodos 和规划提示词中。

数据库 frontier / ClaimIntent 只看 open 状态、优先级等信息，没有检查某个 Todo 的所有前置完成。不能据此认为程序强制实施了完整依赖调度。Aegis 若需要这种保证，应把依赖做成结构化字段，并由控制器检查后开放步骤。

### 跨 Worker 检索是按需取证，不是把所有日志塞进上下文

searchAllWorkerTraces 调用 ActivityTraceSearchAllWithSources，排除当前 Worker 自己的意图，搜索本任务及直接关联任务的历史痕迹。来源任务只暴露终态意图等规定范围的数据，并非无限制的全库检索。

工具先返回 intent_id、step_id、工具名、错误标记和短摘要，具体详情再查询。这种“先索引、后详情”的方式值得借鉴，比不断扩大模型上下文更适合长期任务。

### goal_met 没有永久删除，完成也不是完全脱离模型

toolcatalog.go 的 defaultUnbound 让 goal_met 默认不绑定任何 Agent，但工具仍在目录和基础工具集中，注释明确允许手动绑定。文章的“永久解绑”过于绝对。

proveGoal 验证目标节点和证据节点的类型，再连接 evidence→goal，把目标改为 met。所有目标都 met 时设置 GoalMet，Engine 将任务标为 done 并停止 Worker。模型仍可以选择调用 prove_goal，事实与发现内容也可能由模型提交。

因此它比直接宣布全局完成更细，但不是独立、确定性的漏洞验收器。当前 proveGoal 中部分 Link / SetNodeState 写入错误还被忽略，目标列表查询有 1000 条上限；这些路径应进一步测试后才能声称对所有规模都严格可靠。

对 Aegis 的启发是让模型提出“可以完成”的建议，再由控制器依据明确证据与验收规则决定。当前 demo-task.js 已做工具成功证据检查，但总结的语义核验仍需发展。

## 7. 范围控制、证据与部署

task_constraints 的 allow/deny 文本经 constraintBlock 注入提示词，并可配置是否注入。guard 的 PreToolUse 钩子执行 intercept 的 allow/deny/ask，规则可配置；拦截器为空、工具未启用检查或既无规则命中也无 reviewer 判定时，所读路径会放行。

guard.go 还明确说明旧 RoE 授权范围机制已移除。任务范围工具允许扩展 task_scope，一些发现可自动进入覆盖范围。**覆盖统计范围与不可变的授权边界应分开设计**，不能因为目标进入覆盖分母，就认为它自动获得访问许可。

流量与主数据库分开：任务、资产、探索和 activity 进 PostgreSQL；traffic 使用 SQLite WAL 索引和正文 blob 文件。后者也有代理失败时透明转发的分支，部分请求可能不录制。因此“全量留痕”是目标，不能无条件假定每条流量都有证据。

带 embedui 构建标签时，server/webui_embed.go 将 Next.js 静态产物嵌入 Go 二进制。这简化应用分发，但仍依赖 PostgreSQL、模型服务和实际安全工具；不能叫整个运行环境零依赖。

本次阅读的历史提交 README 只有简短许可文字，未见根 LICENSE 文件；备份较新版本声明 AGPL-3.0。此次仅下载阅读并独立整理架构，没有把 ARTEX 代码移植到 Aegis。以后若直接复用源码，应先核对所选版本的许可文件与范围。

## 8. 文章说法与源码结果对照

| 文章说法 | 本次核验 |
| --- | --- |
| 两张图和锚点关联 | 已确认；锚点是关联，不是权限隔离 |
| 资产 9 个条件唯一索引 | 本次发布提交是 8 个资产唯一索引 |
| 重复资产直接拒绝、不会被模型污染 | 实际 upsert 合并；去重不保证真实性 |
| 探索图只有 5 种节点 | schema 另保留 begin，状态也更丰富 |
| 两个 CHECK 保证严密 DAG | 不足；所查 Link 路径没有通用环检测 |
| 800ms 防抖 | 已确认时长；实际固定窗口合并 |
| 多 Worker 数据库 CAS 抢单 | 已确认；不等于外部操作恰好一次 |
| Todo 保障只有依赖满足才派发 | 提示词指导＋内存待办；未见领取时硬依赖检查 |
| goal_met 永久解绑 | 默认解绑，仍可手动绑定 |
| 数据库重启即可恢复所有状态 | 有恢复机制，但 Todo 与部分介入消息不持久化 |
| 单二进制零依赖 | 前端可内嵌，数据库与工具等依赖仍存在 |
| 安全边界不会失控 | 有拦截机制，但可配置且有放行路径，不是硬隔离证明 |

以上差异不否定 ARTEX 的工程价值；它们说明应借鉴具体机制，而不是复制文章的绝对化结论。

## 9. Aegis 现在应该借鉴什么

结合 [当前 PPT 方案](../../文档/演示/Aegis-Agent-DeepSeek-Harness-PPT-草稿.md)，建议按下面顺序推进。这里是后续建议，没有在本次分析中修改 Aegis 的运行代码。

| 机制 | 对 Aegis 的建议 | 优先级 |
| --- | --- | --- |
| 任务生命周期独立于模型会话 | 保持 runDemoTask 的方向，增加显式步骤状态和失败原因 | 现在 |
| 工具接口与业务函数分离 | 延续 Pi 工具包装调用独立检查函数 | 现在 |
| 可复核证据 | 日志增加 step_id、目标、方法、证据位置与判定依据 | 下一个小增量 |
| 防重复与否定结果 | 记录检查键和“已检查但未发现”的结论，重试另设规则 | 单目标流程扩展时 |
| 程序侧验收 | 每种检查定义验证条件，不能以模型总结代替证据 | 单目标流程扩展时 |
| 硬授权边界 | 工具执行前检查目标，授权配置不允许模型自行扩大 | 接入老师靶场前 |
| PostgreSQL 持久化 | 先做 tasks、steps、evidence、assets 与依赖，暂不照搬 38 张表 | 需要多步或恢复时 |
| 结构化依赖 | 调度器检查前置状态和必要证据，不能只使用 Todo 提示词 | 出现串行依赖时 |
| 图血缘 | 先用 parent_step_id、source_evidence_id 表达来源，多分支后再扩展图 | 后续 |
| 数据库原子领取 | 有多个执行者时引入状态条件更新；补充恢复与幂等策略 | 并发前 |
| 摘要与详情分离 | 先给模型证据索引，需要时取有限详情 | 日志变大时 |
| Planner / Worker 分工 | 一条真实任务流程先由单控制器完成，再判断是否需要分角色 | 后续 |
| 固定窗口事件合并 | 只有多工具、多 Worker 大量通知后才有价值 | 后续 |
| 可视化、录制代理、MCP、在线工具目录 | 根据展示或工具接入需求逐项增加 | 暂缓 |
| Go 内嵌前端与全套多库部署 | 当前 JS 项目无需模仿部署形态 | 暂缓 |

对当前最小项目，推荐的下一步仍然很小：老师提供一个明确授权的靶场目标，Aegis 按显式步骤完成基础信息检查、保存证据，再依据证据输出报告。先做到“知道正在执行哪一步、依据是什么、为什么算完成”，再发展自主分支探索。

```mermaid
flowchart TD
    U[用户指定已授权目标] --> C[Aegis 控制器\n状态、范围、依赖、预算、验收]
    C --> PI[Pi SDK\n一次模型与工具交互]
    PI --> T[明确参数的安全检查工具]
    T --> E[结构化证据]
    E --> C
    C --> S[步骤记录与报告\n先文件，需求出现后 PostgreSQL]
    C --> N[继续、重试、暂停或完成]
```

不需要一次引入全部双图。即使暂时没有图数据库式展示，只要步骤有状态、证据有来源、依赖有程序检查，已经能吸收 ARTEX 最重要的工程思想。

## 10. 如何复查源码

当前本地目录已经下载，可以直接打开文件。若重新获取，使用明确的备份地址和固定提交：

```bash
git clone https://github.com/dikoweii/AR-TEX.git docs/research/ARTEX
git -C docs/research/ARTEX checkout --detach f66ac54fd6c6b0777faab217aa6083f83cfe29a8
```

建议阅读顺序：schema.sql → db/exploration.go 的 Frontier / ClaimIntent / Link → engine.go 的 Run / plannerLoop → planner.go 的 todoFor / renderPlannerTodos / Plan → tools.go 的 addOneIntent / proveGoal / searchAllWorkerTraces → guard.go → server.go 的重启恢复。

这条路线先建立数据与控制的理解，再看模型提示词。不要把 README 的架构概述、旧代码注释或本分析中的推断当作完整运行验证。


## 11. 报告生成与独立 Verifier 的补充核验（2026-10-17）

本次重新下载并静态核验相同固定提交 `f66ac54fd6c6b0777faab217aa6083f83cfe29a8`，源码位于 `/tmp/aegis-artex-full/AR-TEX-f66ac54fd6c6b0777faab217aa6083f83cfe29a8`。以下结论限定于该版本的默认工作流，未做 ARTEX 运行实验。

- **ARTEX 会生成报告。** `server/orchestration.go` 的 `seedReporterAgent` 预置可编辑、可删除的 Reporter，自 `report_finding` 调用事件触发，读取漏洞证据与执行记录，再通过 `update_finding_report` 写回详细 Markdown 报告。`agent/promptcatalog.go` 的 `ReporterDefaultPrompt` 要求包含概述、影响、复现、证据、PoC、根因与修复建议。`report/report.go` 和 `server/server.go` 的 `getReport` 还提供任务级报告；`report/findings.go` 提供漏洞汇总与单条导出。
- **没有发现与 Aegis 设计相同的默认专职 Verifier。** 这不等于没有验证机制：Worker 的指导要求实际触发与可复现证据；Planner 可以派复核意图，并通过 `prove_goal` 判断目标；`intercept` 与 `server/intercept.go` 有工具调用级别的规则与 LLM judge；Reporter 也要求依据真实证据撰写。它们与统一承担任务准入、子任务准出及最终报告审查的专职角色有所不同。ARTEX 支持自定义 Agent 与触发器，不能宣称其无法扩展这种角色。
- **发现记录不经过独立 Verifier 才被标为 confirmed。** `agent/tools.go` 的 `addFinding` 路径会写入 `confirmed` finding 并唤醒 Planner；报告触发发生于登记发现之后。Reporter 的读取和写作过程不等于 Aegis 所设计的独立结果验收关口。

对 Proposal 的可用差异表述：Aegis 计划将执行与审查职责明确分开，在任务开始、子任务完成与最终报告输出前组织审查。报告生成、证据保存与多 Agent 本身都不应声称为相对 ARTEX 独有的功能；降低误报或提高成功率是评测问题。

核验入口：[Reporter 预置与触发](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/server/orchestration.go#L638)、[Reporter 指导与默认角色](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/agent/promptcatalog.go#L70)、[任务报告](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/report/report.go)、[Planner 检查](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/agent/planner.go#L263)、[工具调用 judge](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/server/intercept.go#L22)。
