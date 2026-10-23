# 多 Agent 准入准出：常见模式与 ARTEX 实现

调研日期：2026-10-12。用于整体方案讨论；本文不修改运行代码。这里把任务就绪、派发、结果验收和停止机制映射到老师说的“准入准出”；各框架不一定使用这两个术语。官方示例证明模式存在，不代表已经统计行业采用比例。

## 1. 常见模式

| 模式 | 开始／派发怎么决定 | 结束／继续怎么决定 |
| --- | --- | --- |
| 主 Agent 动态协调 | 模型根据目标、共享结果和角色决定下一步 | 主 Agent 判断完成或继续派发 |
| 执行者＋评审者 | 执行者获得任务与评审标准 | 评审模型输出接受或修改意见，程序据此路由 |
| 显式工作流 | 条件分支、前置状态或外部事件开放下一节点 | 规则、工具结果或模型评审决定下一节点 |
| 配置化停止／人工介入 | 允许执行时启动，缺信息时交回用户 | 消息数、Token、超时、外部停止或人工判断 |

这些模式可以组合。特别要区分“达成目标”与“达到运行上限”：后者是停止原因，不是成功验收。

- [Anthropic Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents)：动态 orchestrator-workers、evaluator-optimizer，以及基于环境反馈执行、检查点人工反馈和迭代上限。
- [LangGraph Workflows and Agents](https://docs.langchain.com/oss/python/langgraph/workflows-agents)：既有代码条件分支，也有评审 LLM 产生结构化反馈、程序决定接受或返回修改的示例。
- [AutoGen Selector Group Chat](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/selector-group-chat.html)：模型选择下一执行角色，也可用自定义函数；示例用 Planner 的结束标志或消息数上限停止。
- [AutoGen Termination](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/termination.html)：终止条件可配置、组合，包含超时、Token、消息数、交接、外部停止等。对话停止不自动证明业务结果正确。

## 2. ARTEX 的核验范围

重新下载公开备份的固定提交 `f66ac54fd6c6b0777faab217aa6083f83cfe29a8`（0.3.7 发布提交），静态读取 `agent/planner.go`、`agent/worker.go`、`agent/tools.go`、`server/engine.go`、`db/exploration.go`。本次文件保存在 `/tmp/aegis-artex-review/`，没有运行 ARTEX 或独立审计外部 norma SDK。本结论针对这个固定版本，不代表最新版本。

此前完整阅读记录见 [ARTEX 源码架构核验](ARTEX-source-architecture.md)。

## 3. ARTEX 的准入：Planner 判断，工具做有限校验，数据库领取

1. Planner 读取目标、事实、已完成及正在运行的意图。Prompt 要求：已有方向不重复派；依赖运行中 Worker 的产出时等待；串行链只派前置已满足的下一步。Todo 保存待办，提示 Planner 依次推进。
2. Planner 调用 `add_intent`。`addOneIntent` 检查 summary 非空、引用的父节点存在且属于 fact/finding，然后创建开放意图与来源关系。它没有另外检查父事实是否为 confirmed，也不是完整业务就绪判定器。
3. Worker 从 `Frontier` 读取 open 意图，按优先级和 ID 排序；`ClaimIntent` 条件更新 open→running，领取成功才执行。这解决重复领取，不判断全部语义依赖。

“前置事实是否充分、是否值得派下一步”主要交给 Planner，而非每类安全任务的硬编码规则。

源码：[Planner](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/agent/planner.go#L115)、[意图工具](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/agent/tools.go#L996)、[数据库领取](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/db/exploration.go#L868)。

## 4. ARTEX 的准出：子任务结束与全局目标分开

**Worker 层面：**Prompt 要求执行一条意图、写回事实或发现后停止；区分 observed 与 inferred，确认漏洞应有实际触发证据。Engine 按运行结果落状态：普通正常结束为 done，错误为 blocked，步数上限或运行超时为 exhausted；暂停／取消另行处理。随后 `NotifyDone` 唤醒 Planner。所读终态分支没有逐条验证验收标准，也没有以必须产生新事实作为 done 条件；Prompt 允许没有增量时不重复写事实。

**目标层面：**Planner 根据事实或发现决定调用 `prove_goal(goal_id, evidence_id, reason)`。工具检查目标及证据节点类型，建立证据→目标关系，标记目标 met；全部目标 met 后触发全局完成。量化目标的核对要求主要在 Planner Prompt 中，所读 `proveGoal` 不独立复算覆盖率、flag 数量或证据对结论的语义支持。因此是模型判断＋结构化证据引用＋程序汇总状态，不是独立的确定性验收器。

此外存在无开放目标、人工直投意图的收尾分支，不能把全部运行方式概括为只能通过 `prove_goal` 结束。

源码：[Worker 指导](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/agent/worker.go#L198)、[Worker 终态与通知](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/server/engine.go#L1077)、[目标证明工具](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/agent/tools.go#L1106)。

## 5. Aegis 已确认的首期分工

用户已确认：**Lead 提议任务，同一个 Verifier 负责准入与准出，Worker 执行并回报；先不做硬编码的业务验收规则。**

- Lead 提出子任务、所需输入及预期输出，根据 Verifier 意见推进或调整计划。
- Verifier 准入时检查目标、输入和已有事实是否充分，以及与正在执行工作的关系，给出通过、等待或修改意见。
- Harness Team 管理领取与结构化依赖；依赖完成检查不替代对输入是否充分的判断。
- Worker 写回结果、证据与未解决项，同一个 Verifier 检查准出，决定接受或请求补查、重新规划，并记录理由。
- 程序记录 Agent 的判断、维护状态和通知，不另行实现业务合格判定规则；具体运行配置留待后续细化。
- 子任务结束、发现确认、全局目标达成分别记录；达到预算上限也能停止，但要说明尚未完成。

Harness 依据：[Team README](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/agent-team/README.md)。

这是用户确认的 Aegis 首期设计，不是老师已指定的实现，也不是 ARTEX 已有的独立 Verifier 架构。对应 [PPT v0.3 草稿](../../文档/演示/Aegis-Agent-DeepSeek-Harness-PPT-草稿.md)。
