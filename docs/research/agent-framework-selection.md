# Aegis Agent 框架选型：Pi、DeepSeek Harness 与 LangGraph

> 历史记录：下文是 2026-10-12 的选型判断，早于项目切换至 Harness，也未覆盖 Pi 社区扩展。当前复核及建议见 [2026-10-18：Pi 社区扩展与 Harness 对比](pi-extensions-vs-harness.md)；不能用本页的官方 subagent 示例分析代表整个 Pi 生态。

调研日期：2026-10-12。比较依据为官方文档、公开项目说明以及现有 Aegis 接入代码。Pi 以项目安装的 0.87.1 为实现基线；其他方案按本次访问的官方文档比较，尚未安装、固定运行版本或进行同条件性能测试。网页主分支可能继续变化。

## 1. 当前选择

**首期保留 Pi SDK 作为会话与工具运行层，由 Aegis 实现小规模异步协作、共享黑板及结果验收。** 理由是现有模型连接和工具接入已有原型，可在同一个 Node.js 应用中创建独立会话、接收执行事件，并按角色配置工具与资料。这个选择适用于当前本地 CLI 原型，不代表 Pi 的多 Agent 能力最完整或总开发量最少。

LangGraph 在状态编排与恢复方面更值得直接复用；Deep Agents 和 DeepSeek Harness 已提供更多现成协作能力。如果主要工作开始变成编写通用调度与恢复框架，应优先复用这些能力，而不是为了继续使用 Pi 扩大自研范围。

## 2. 比较对象并不处于同一层

| 对象 | 定位 | 放入 Aegis 后主要替代什么 |
| --- | --- | --- |
| Pi SDK | 可嵌入应用的 Agent 会话与工具运行层 | 模型会话、工具调用循环、上下文和资源加载 |
| DeepSeek Harness（DSH） | 基于 Cordis 的插件化 Agent 运行环境 | 会话、工具、运行策略及部分团队协作能力 |
| LangGraph | 有状态 Agent 的底层编排运行时 | 任务流转、状态更新、检查点和恢复机制 |
| Deep Agents | 基于 LangGraph 的较完整 Agent Harness | 常见 Agent 循环、子 Agent 委派、文件与上下文管理 |

这里的 DeepSeek Harness 是官方项目 `deepseek-ai/deepseek-harness`，与 DeepSeek 模型 API 不同；Deep Agents 是 LangChain 的项目，也不是 DeepSeek。用户提到的“langragh”在本文按 LangGraph 比较。

## 3. 官方能力与本项目需要补的工作

| 比较项 | Pi SDK | DeepSeek Harness | LangGraph | Deep Agents |
| --- | --- | --- | --- | --- |
| JavaScript / TypeScript 接入 | 可在 Node.js 进程内直接创建会话 | 插件与 profile 组合；官方架构提供 SDK profile 与 JSON-RPC 接入 | 有 JS/TS 包，可本地运行图 | 有 JS/TS 接口，基于 LangGraph |
| 模型、工具、资料 | 会话配置、自定义工具、Skills 与资源加载 | 模型、工具、Skills 等由插件提供 | 通过模型和工具组件接入；资源组织由应用决定 | 提供文件工具、Skills、上下文管理等能力 |
| 多 Agent 协作 | 可建立独立会话；官方有子 Agent 扩展示例，Aegis 仍需组织调度与共享状态 | 实验性 Team 插件提供队友、消息及共享任务板 | 用节点、子图、动态路由等构建协作 | 提供子 Agent 委派，另有异步子 Agent 机制 |
| 保存与恢复 | 会话可持久化；跨会话任务的进度、证据和未完成操作由 Aegis 管理 | 会话事件持久化；团队领域状态由相应插件管理 | 有检查点、状态持久化及恢复机制 | 复用底层 LangGraph 能力，仍需选择存储与运行配置 |
| Aegis 仍需开发 | 领域工具、知识内容、证据验收，以及协作与任务恢复 | 领域插件、知识、证据与验收，并适配现成团队机制 | 图及状态设计、领域工具、知识、证据与验收 | 角色与工具配置、知识、证据与验收，并核对异步运行方式 |

此表比较的是复用边界，不是测试成绩。没有哪一个框架能自动理解 Aegis 的证据标准和任务成功条件。

### Pi：直接嵌入方便，但团队调度并非现成完备能力

[Pi SDK 文档](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/sdk.md)提供会话创建、事件订阅、取消、自定义工具和资源配置。项目中的 `pi-session.js`（旧 Pi 演示代码，已移除）已经把 SDK 接入与普通任务代码分开。

Pi 的会话持久化不能直接当作 Aegis 多 Agent 任务恢复。官方子 Agent 示例支持独立进程与并行，但本地 0.87.1 示例的并行调用通过 `Promise.all` 收集结果，不能据此认定已经满足“一个子任务完成即可推进相关工作”的完整调度要求。依据：[子 Agent 示例](https://github.com/earendil-works/pi/tree/main/packages/coding-agent/examples/extensions/subagent)及本地示例 `index.ts` 第 219、235、645 行附近。

现有 Aegis demo 只演示一个检查工具，还关闭了 Skills 和会话落盘。它证明接入路径存在，不证明新版多 Agent 架构已经完成。

### DeepSeek Harness：团队机制很接近需求，但需接受插件体系与预览状态

[官方架构](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/architecture.md)将模型适配、工具、会话和运行循环组织为 Cordis 插件，并通过 profile 组合运行。它提供 headless 和 SDK 等入口，不能只因为首页展示 Web 界面就认定不适合 CLI 项目。

[实验性 Team 插件](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/tool-agent-team/README.md)支持主 Agent 创建队友、成员互发消息、等待进展、停止工作，以及带版本检查的共享任务板。这与 Aegis 的需求直接相关，可能减少自研协作代码。但插件说明没有稳定性保证，默认策略还要求用户明确请求团队，不能原样等同于 Aegis 自动识别任务后按需分工。[主项目 README](https://github.com/deepseek-ai/deepseek-harness)也标注 developer preview 与可能的破坏性变更。

它并不限于 DeepSeek 模型。[pi-ai 适配器说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/llm/llm-pi-ai/README.md)包含多提供商和登录授权支持；模型设置页面与底层适配器支持范围需要分别核对。不能以“其他框架不能使用现有模型”作为排除理由，本项目尚未验证 DSH 的实际凭据接入。

#### Team 插件可以改到什么程度

补充核验了 `tool-agent-team/src/index.ts`、`agent-team/README.md` 与工具执行接口。Team 分为两层：`agent-team` 提供成员、消息和任务板服务，`tool-agent-team` 把这些服务包装成模型可调用的工具并添加协作提示。因此，可以保留底层服务，另写 Aegis 工具适配插件，不必为了修改角色指导就重写整个 Harness。

| 修改需求 | 可采用的方式 | 边界 |
| --- | --- | --- |
| 调整成员、任务和消息大小上限 | 配置底层 Team 插件 | `maxMembers` 是累计创建成员数上限，不是同时运行数；并发预算需另外核对 |
| 增加测试、知识检索或报告工具 | 新增 Cordis 工具插件 | 实现参数、结果结构和执行函数，再注册到运行环境 |
| 改变默认组队提示 | 替换模型工具适配插件，或维护它的小型派生版本 | 当前 `POLICY` 是源码常量；该工具插件仅暴露 fresh/fork provider 配置，没有自动组队开关 |
| 增加证据与验收 | 新增证据服务及工具，在完成任务前检查引用和验收结果 | 现成任务板不是完整证据库；所有暴露的完成入口都要经过检查 |
| 改成跨进程团队、嵌套团队或不同工作目录 | 需要扩展或替换团队底层实现 | 当前 Team 包明确不提供这些能力，不属于简单配置 |

“用户明确请求团队”写在模型可见的 `POLICY` 中；所读 `spawn_teammate` 工具把调用交给 `ctx.agentTeams.spawnTeammate`，工具适配层没有独立的自然语言请求判定。这是默认协作提示与自主执行范围的区别，不能把它解释成模型不能自主分工，也不应单独作为排除 DSH 的理由。用户明确选择团队模式即可符合原策略；若 Aegis 要默认按任务需要组队，应通过替换这一提示的所属插件明确实现，而非叠加相互冲突的 Prompt。

源码依据：[工具适配层及 POLICY](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/tool-agent-team/src/index.ts)、[底层 Team 配置与限制](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/agent-team/README.md)、[工具编写接口](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cookbook/adding-a-tool.md)、[执行拦截与 guards](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/tools.md)。

对 Aegis 的设计判断是：优先复用成员、消息、任务领取和版本检查，新增领域工具与证据索引；需要改默认模型行为时只替换工具适配层。不要直接编辑 `node_modules`，也不要再造一份与 Team 任务板内容重复的任务状态。原任务结构不应未经接口检查就添加任意字段，证据可由独立服务按任务 ID 关联。工具拦截只覆盖其执行通道，直接调用服务的代码仍要遵守同一验收规则。

它的可修改性较好，但仍要验证角色工具权限、实际并发控制及取消恢复。任务变为可执行不会自动唤醒负责人，中断也不会自动释放任务归属；这些行为需要 Aegis 明确处理。上述是静态接口分析，尚未制作或运行适配插件。

### LangGraph：最直接减少状态编排与恢复工作

[LangGraph 官方概述](https://docs.langchain.com/oss/javascript/langgraph/overview)把它定位为有状态 Agent 的底层编排运行时，可混合普通代码与模型决策。[Graph API](https://docs.langchain.com/oss/javascript/langgraph/graph-api)支持条件路由、`Send` 和 `Command`，所以使用图不等于写死每一步操作，也不必限制 Agent 自由选择工具。

它的检查点与状态机制能替代部分自研控制器。不过，节点边界、并行结果合并和恢复语义需要团队掌握；恢复时某个节点可能重新执行，因此外部工具操作仍要处理重复执行问题。框架持久化不能自动保证外部操作恰好执行一次。依据：[Graph API](https://docs.langchain.com/oss/javascript/langgraph/graph-api)、[持久化文档](https://docs.langchain.com/oss/javascript/langgraph/persistence)。

如果采用 LangGraph，应让它承担对应的任务执行状态，避免同时维护一套图检查点和一套内容重复的自研调度日志。证据文件与领域结论仍由 Aegis 定义。开源运行时可本地使用，不必购买托管平台才能构建原型。

### Deep Agents：比单独 LangGraph 更接近现成 Agent 产品

[Deep Agents 官方文档](https://docs.langchain.com/oss/javascript/deepagents/overview)提供子 Agent、文件工具、上下文管理和 Skills 等能力。若优先目标是少写通用 Agent 基础代码，它比从 LangGraph 的底层节点开始搭建更值得比较。

其[异步子 Agent 文档](https://docs.langchain.com/oss/javascript/deepagents/async-subagents)描述了后台启动、查询、更新与取消，通过 Agent Protocol 接入运行服务。采用前需要核对锁定版本下的 JS 接口、部署方式和通知机制，不能把普通子 Agent 委派直接当作完整的异步协作，也不能把它一概描述为必须使用付费云服务。

## 4. 为什么首期仍选择 Pi

1. **与当前应用边界匹配。** Aegis 首期是本地 Node.js CLI，Pi 可以直接嵌入，独立会话与自定义工具可供不同角色使用。工具内的多轮分析仍由 Agent 自主决定。
2. **可以复用已核对的接入。** 现有代码已经处理 Pi 默认模型配置、代理、工具事件与取消，继续使用可以减少近期重新适配的工作。已有 demo 很小，这一点不能成为拒绝更合适框架的理由。
3. **资源组织符合当前选择。** Skills、Prompt 和知识文件可沿用已讨论的组织方式；这些能力并非 Pi 独有，但在当前 SDK 中有明确接口。
4. **自研范围先限定在本地协作。** Aegis 只补任务分派、黑板、执行检查与证据验收，不重复实现模型协议、工具消息循环或上下文压缩。跨机器调度和通用工作流平台不在首期范围内。

这个决定接受一个明确代价：Pi 留给应用的协作与恢复工作更多。因此不能在提案中写“Pi 比 LangGraph 更省代码”或“Pi 是唯一能实现本项目的方案”。当前判断是接入改动较少、职责容易对应；总开发成本与可靠性仍需原型验证。

若优先减少通用编排代码，LangGraph／Deep Agents 是主要替代；若希望直接复用队友消息和共享任务板，DSH Team 更接近要求，但要验证其预览接口与 Aegis 入口的适配成本。模型订阅、API 费用和框架选型分别核算，支持同一模型不代表凭据与计费方式可以直接通用。

## 5. 原型阶段如何复核这个选择

用同一个小任务检查：两个子 Agent 独立运行，一个先完成后触发后续验证，另一个继续工作；随后检查取消、进程中断恢复、证据引用和失败回报。记录需要自行编写的调度代码、运行组件、通知延迟及模型调用量。

如果 Pi 方案的通用恢复与调度占据主要开发精力，就用 LangGraph／Deep Agents 做同任务对照；如果 DSH Team 的现有任务板可以通过少量领域插件满足要求，则重新评估采用它。不能仅凭“能同时启动两个会话”就宣布满足异步协作，也不能把本次文档比较写成已完成四个框架的实测。
