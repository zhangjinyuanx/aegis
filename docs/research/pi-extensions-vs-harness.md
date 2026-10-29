# Aegis 框架复核：Pi 社区扩展与 DeepSeek Harness

核验日期：2026-10-18。**最终决定：Aegis 采用 Pi SDK + pi-subagents，复用角色文件和可配置的后台验收检查，开发自己的安全流程与界面。** 两边均已通过小型真实 API 验证，均支持异步运行、任务与会话关联及程序调度。详见 [Harness 实测与比较](harness-framework-verification-20261018.md) 和 [Pi 实测](deepseek-framework-verification-20261018.md)。没有测量完整产品实现工时或进行严格性能基准。

同日补充：Pi 提供程序直接调度接口，不必依赖模型主动调用扩展；共享证据黑板仍需两边自行实现。另须区分 Harness 普通 subagent 已有的 preset 选择，与 Team 尚未直接暴露的角色选择入口。详见第 6 节及上述运行验证。

同日真实调用：[DeepSeek 实测报告](deepseek-framework-verification-20261018.md) 已验证 Pi 的本地取证、异步复核、假完成拦截、工具超时及子会话中断续接。特别注意：固定版本的结构化前台委派会设置 `acceptance: false`；原生后台 RPC 的验收命令已实测生效，前台返回 `completed` 不能直接当作已验收。

## 1. 比较范围与证据

| 方案 | 本次依据 | 验证边界 |
| --- | --- | --- |
| DeepSeek Harness + Team | 本地锁定 `0.2.0-rc.2` 的接口与 DeepSeek 真实调用 | 已验证模拟靶场异步取证、依赖拒绝、代码门禁、超时、成员续接与正常关闭后的新进程恢复；尚未完成完整安全任务 |
| Pi + pi-messenger/Crew | 上游 main 文档与任务存储、调度、审查源码；`package.json` 版本字段 `0.15.2` | 静态核验，没有在本项目安装或运行 |
| Pi + pi-subagents | 固定提交的 0.79.1 源码、定向测试、Pi 0.87.0 SDK 探针与 DeepSeek 真实调用 | 已验证本地模拟靶场取证、异步复核、门禁、超时与子会话中断续接；尚未接入产品或验证完整安全任务 |

Pi 的两个扩展是不同实现，不能把各自能力直接合并成一个已验证方案。pi-messenger 明确说明 Crew 使用自己的 Agent 执行器，并不会调用 pi-subagents；组合使用需要确定谁负责调度、状态与恢复。[Messenger 说明](https://github.com/nicobailon/pi-messenger#team-layer)

早期选型文档主要比较 Pi SDK 与官方 subagent 示例，不能代表完整社区生态。当前 PPT 已修正早期“Pi 可能需要额外实现共享任务存储”的表述：相关扩展已有任务记录，差别在具体调度、验收与产品集成。

## 2. 对 Aegis 的适配

| Aegis 需求 | Harness + Team | Pi + pi-messenger/Crew | Pi + pi-subagents |
| --- | --- | --- | --- |
| 共享任务与依赖 | 已有所有者、依赖、状态及版本检查 | 已有任务板、依赖和持久化进度 | 已有 Mission/run 记录，关联任务、Agent、会话、产物与状态；共享业务任务视图仍需设计 |
| 一个结果先到就继续相关任务 | 消息可唤醒成员，等待可观察团队变化；Lead/代码负责派发 | 默认 Crew 按波次选取任务；要实现持续推进需调整调度方式 | Workflow 支持 `runs.run`、`Promise.race` 和向运行中子任务发送指令 |
| 必需输入齐备后执行 | 任务领取有依赖检查；就绪不会自动启动负责人 | 应配置 `dependencies: strict`，默认 `advisory` 不强制等待依赖 | 可在 workflow 中显式等待需要的结果，再启动后续任务 |
| 审查与验收 | Aegis 需要实现准入、结果验收、最终报告检查 | 已有计划和实现 Reviewer，但默认实现审查围绕 Git diff | 有验收状态、运行时验证命令、独立 review 配置和可选 watchdog |
| 卡住、退出、超时 | 已有工具超时策略、状态、等待和中断；需补无进展判断、任务释放、重试预算与业务成功判定 | 有 stuck 提示、尝试次数限制及失败处理 | 有运行/工具超时、状态、停止、恢复和监控配置 |
| 跨会话记录与恢复 | 团队状态、消息和会话可持久化；本项目已有恢复小案例 | 任务与进度落盘；默认新 worker 采用 `--no-session`，任务记录不等于会话续接 | 有持久化 Mission 和子会话；恢复及通知存在进程和会话边界 |
| 展示与交互 | 已有 Web 团队成员、任务板与会话浏览 | 扩展本身以终端 Crew/聊天界面为主 | 扩展本身以子任务状态、Fleet/Inspector 等终端交互为主 |
| 角色配置 | 默认 Team 创建工具参数较少，角色权限等需插件适配 | Agent 文件、角色、模型、工具和 Skills 可配置 | Agent 文件、工具限制、模型、验收与运行配置较丰富 |
| 网安证据标准 | 三种任务都需 Aegis 定义 | 三种任务都需 Aegis 定义 | 可复用验收机制，PoC 与事件时间线的判定仍需 Aegis 定义 |

依据分别见下文；“已有”表示已从相应接口或文档确认，不表示本项目已完成全流程测试。没有证据证明任一方案在相同任务下更快、更省 Token 或更可靠。

## 3. 决定选型的差别

### 3.1 异步要求不能只看“能并行”

用一个简单场景区分：A 扫描任务先完成，B 日志分析仍在运行，C 只依赖 A 的结果。Aegis 应允许 C 在 B 完成之前启动，且 C 必须等到 A 所需结果可用。

- **Harness：** 已实测通过完整的快慢分支案例。任务板检查必要依赖，程序在 A 的证据到达后启动 C，此时 B 仍运行；“任务就绪”本身不会自动派发，具体调度仍由应用实现。[实测报告](harness-framework-verification-20261018.md)
- **pi-messenger：** 默认 `work` 先选取一批 ready tasks，再等待 `spawnAgents` 返回后处理结果和自动审查。底层用 `Promise.race` 维持这批任务的并发，不代表会不断重新扫描依赖图；默认路径仍存在批次边界。[work 源码](https://github.com/nicobailon/pi-messenger/blob/main/crew/handlers/work.ts)、[执行器](https://github.com/nicobailon/pi-messenger/blob/main/crew/agents.ts)
- **pi-subagents：** 文档直接给出 `Promise.race` 接收先完成结果、继续处理并影响运行中兄弟任务的方式，可以表达 A→C 与 B 重叠运行。它提供的是编排能力，项目仍需定义具体依赖和验收规则。[Workflow 文档](https://github.com/nicobailon/pi-subagents/blob/main/docs/workflows.md#advanced-rolling-child-runs)

Messenger 默认依赖模式为 `advisory`；其 `getReadyTasksFrom` 在此模式下返回未完成的待办项，并不检查依赖完成。Aegis 若采用该方案，至少要改为 `strict`，并验证调度行为。[配置](https://github.com/nicobailon/pi-messenger#crew-configuration)、[依赖实现](https://github.com/nicobailon/pi-messenger/blob/main/crew/store.ts)

### 3.2 pi-subagents 的监督功能值得复用，但需正确配置

它区分 `claimed`、`attested`、`checked`、`verified`、`review-required`、`reviewed` 和 `rejected`。`verified` 要求配置的运行时检查命令真正通过，不能用子 Agent 自述“测试成功”代替；显式验收失败会使运行失败，推断得到的默认门禁则未必阻止完成。[验收接口](https://github.com/nicobailon/pi-subagents/blob/main/docs/tool-reference.md)

真实调用补充：这些能力取决于执行入口。当前结构化委派适配器会关闭验收；后台 RPC `spawn` 已验证会运行主机检查命令并拒绝无证据的假完成。应用层仍应控制最终验收与交付，详见上述实测报告。

它还提供可配置的运行/工具时限，以及可选的 watchdog。Watchdog 主要在回合边界或工具调用次数达到阈值时检查，默认边界检查偏向代码改动，也不做空闲计时轮询，因此不能直接等同于 Aegis 的网安证据审查或卡住检测。[超时配置](https://github.com/nicobailon/pi-subagents/blob/main/docs/configuration.md)、[Watchdog](https://github.com/nicobailon/pi-subagents/blob/main/docs/watchdog.md)

Harness Team 没有现成的同等 Aegis 验收流程。它提供工具注册、执行前限制及执行结果事件，可用来实现代码检查，再把证据交给 Verifier；应控制所有任务完成入口，避免 Worker 绕过审查直接标记成功。[工具接口](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/core/tools/README.md)

### 3.3 pi-messenger 的 Reviewer 不是开箱即用的网安 Verifier

当前实现审查读取 `base_commit`，获取 Git diff 和提交记录，再生成代码审查请求；缺少基准提交时会返回错误。它适合代码实现团队，但“确认漏洞可复现”或“从日志重建攻击时间线”需要不同的输入、检查和结论结构。[审查源码](https://github.com/nicobailon/pi-messenger/blob/main/crew/handlers/review.ts)

因此不能把现有 Reviewer 当成 Aegis 已完成的安全验收，也不能说它没有审查能力。需要估算的是修改这套默认代码工作流的成本。

### 3.4 Harness 的优势与限制

Harness 的共享任务修改带版本检查，依赖与成员权限由服务层处理。已有的 Web 面板可展示任务身份、负责人、阻塞和就绪状态，并查看子会话；任务板是只读展示，用户直接编辑任务和完整 Aegis 控制入口仍需开发。[Team 服务](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/agent-team/README.md)、[Web 面板](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/client-ui-agent-team/README.md)

本地版本的限制包括单进程、共享工作目录、平面团队和中断后不自动释放任务所有者。默认创建工具只有名称、描述、任务与上下文等参数，不能把“写了不同角色 Prompt”当成已经实现不同工具权限。[本地接口](../../node_modules/@deepseek-ai/dsh-experimental-tool-agent-team/lib/index.js)、[Team 限制](../../node_modules/@deepseek-ai/dsh-experimental-agent-team/README.md)

团队记录能恢复不等于外部扫描进程能恢复，更不保证重复工具调用没有副作用。Pi 的 Mission 记录也有相同边界：自动保存失败可能仅产生 warning，重开进程后的完成通知需要重新读取状态；这些行为需要项目级验证。[Mission 文档](https://github.com/nicobailon/pi-subagents/blob/main/docs/missions.md)、[通知配置](https://github.com/nicobailon/pi-subagents/blob/main/docs/configuration.md)

## 4. 当前选择：Pi SDK + pi-subagents

Aegis 采用 Pi SDK `0.87.0` 和 pi-subagents `0.79.1`。扩展发布提交为 `95683a4427e1e4af8de03f1a9ca03ec4c2799b73`，与实测源码一致；依赖和安装完整性由项目锁文件固定。

| 已检查能力 | Pi SDK + pi-subagents | Harness + Team |
| --- | --- | --- |
| 角色文件配置 Prompt、工具与 Skills | 已有 | Team 创建入口没有直接的角色 preset 选择；需代码适配 |
| 异步执行与运行控制 | 已有 workflow、后台执行、中断与续接接口 | 已有 Team 服务、异步成员、中断与消息续接 |
| 任务与会话关联 | 已有 Mission/run 记录 | 已有 Team 记录 |
| 配置验收命令 | 后台运行已有，需配置检查内容 | 本次使用 Aegis 检查代码与完成门禁 |
| Web 任务板 | 所选组合未提供现成 Web 任务板 | 已有只读展示 |

**选 Pi 的依据是角色文件和可配置验收命令：**前者用于维护三类安全 Worker 与 Verifier 的配置，后者接入我们定义的结果检查。我们接受自行开发 Aegis 界面的工作量，并复用已有异步、记录和运行控制；这些共同能力不再作为双方的差异。

表格限定于已检查版本和 Team 入口。Harness 普通 subagent 已有 preset 选择；Pi 的后台验收也不等于完整的安全结果验证。此选择基于项目开发需求，尚未测量总开发工时。

不同时引入 pi-messenger/Crew 作为第二个调度器。它已有任务板与团队消息，但使用自己的执行器；当前采用 pi-subagents 的 Mission 和运行记录，Aegis 自行提供业务任务视图、证据关联及强制验收流程。

Aegis 仍需开发：

- 安全工具封装、证据黑板及按任务保存的验收决定。
- 复用后台运行和完成通知，定义依赖满足后的派发规则；补齐无进展检测、有限重试和外部工具清理。
- 不同角色的实际工具权限，以及用户介入、取消和恢复流程。
- 用户界面与单 Agent 基线评测。

默认启动与配置见 [Pi 部署](../pi-deployment.md)。角色文件目前是只读开发模板，不代表完整安全工具、强制审查或恢复系统已完成。

## 5. 后续产品验证条件

两边现已完成对应的小型功能验证；Harness 还测试了正常关闭后的新进程恢复。下表用于后续扩展到真实安全工具与完整产品，不能把小型探针当成全部验收通过。

| 检查 | 通过条件 |
| --- | --- |
| 快慢分支 | A 完成后 C 开始，B 仍运行；C 不会在 A 的必要输入到达前开始 |
| 虚假完成 | Worker 没有执行记录或证据就声称完成时，验收拒绝该结论 |
| 卡住与取消 | 区分长工具调用、等待依赖和无进展；超时后状态正确，任务不会永久占用 |
| 进程重启 | 任务、证据引用和消息可恢复；重跑前检查旧进程和已有副作用 |
| 审查闭环 | 检查失败会退回或重试，只有满足验收条件才交付最终报告 |
| 产品展示 | 用户能看进度、提供新信息、停止任务并打开报告证据 |

两边通过测试说明基本可行；本项目最终选择 Pi，依据角色维护和运行控制的开发便利性。后续测试应核对业务验收和恢复语义，不能用模型回合 completed 代替安全任务成功。

## 6. 扩展能否成为必经流程，以及新增能力的便利性

### 6.1 安装扩展与强制执行流程是两件事

只注册一个工具或在 Prompt 中要求使用，不保证模型每次调用。pi-subagents 的默认交互由父会话模型决定是否委派；Harness 默认 Team 工具也由模型调用。[Pi 默认行为](https://github.com/nicobailon/pi-subagents#how-it-works)、[Harness Team 工具](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/tool-agent-team/README.md)

Aegis 应由程序接收任务，启动角色与调度流程，并控制任务状态及最终交付。模型可以决定调查方法和提出计划，但执行、验收和完成的必经条件由程序检查；不合规时返回待补充或失败，而不是接受一句“已完成”。这保证程序流程，不能保证模型一定给出正确结果。

- **Pi：** Aegis 扩展可以通过 pi-subagents 的进程内 RPC 发起 `spawn`、查询状态、发送指令、中断和恢复，不需要模型先生成一次 `subagent` 调用。RPC 启动为异步模式；另有结构化前台委派接口和可传递给子任务的工具/角色能力限制。[集成 API](https://github.com/nicobailon/pi-subagents/blob/main/docs/extension-api.md)
- **Harness：** Aegis 插件可持有对应的 Lead Agent，通过 `ctx.agentTeams` 服务创建成员、派发消息和修改任务，并用工具执行门禁限制违规调用。Team 的服务接口与模型工具本来就是分开的。[服务接口](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/agent-team.md)、[工具门禁](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/core/tools/README.md)

要防止绕过，必须覆盖父子 Agent、原有任务完成工具及其他可写入状态的途径。把受控工具隐藏后仍给 Worker 无限制 Bash 和状态文件写权限，不构成完整约束。应用也应把模型的普通回复与正式验收报告分开。

### 6.2 入口可以保留框架，也可以包装成 Aegis

Pi 可通过 `pi` 加载项目扩展，也可通过 SDK 嵌入自建 Node.js 应用。Harness 用 `dsh` 加载 profile，可提供 Web、headless 和 SDK 服务入口。Aegis 可以包装启动方式和界面，底层依然复用相应运行时；不需要用户每次提醒“使用某扩展”。[Pi SDK](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/sdk.md)、[本地 Harness 启动说明](../../node_modules/@deepseek-ai/dsh/README.md)

### 6.3 新增工作的比较

| 新增能力 | 判断 |
| --- | --- |
| 共享证据黑板 | 两边都需实现证据结构、查询、受控写入和引用。Harness 任务、Pi Mission/run 都可关联证据；不能仅凭名称或存储位置断言一方关联能力更强。 |
| 异步编排 | 两边可实现。Pi 已有 workflow 和程序启动接口，复杂先完成先推进流程有明确编排方式；Harness 的任务依赖和消息更集中，但需编写派发规则。 |
| 超时和运行控制 | Pi-subagents 有运行/工具时限及控制动作；Harness base 已带工具超时策略，本轮实际取消了 HTTP 等待。两边仍需确认具体安全工具遵循取消，Harness 回合完成不能替代业务成功判定。 |
| 假完成与结果验收 | Pi 提供运行时验收命令，可减少基础工作；两边都需网安证据标准和独立 Verifier。 |
| 中断与恢复 | Pi 提供中断、恢复与命令控制接口，Harness 提供持久化团队状态和成员唤醒。两边都需恢复前核对任务、证据和外部工具进程。 |
| 应用展示 | Harness 已有 Web 团队展示；Pi 需要适配自己的展示入口。 |

Pi 的 `resume` 是从保存的会话启动后续子会话，不是恢复原来的操作系统进程；`stop` 也不等同于可恢复暂停。Harness 中断不会自动释放任务所有权；工具取消是协作式的，需安全工具封装负责停止对应进程。[Pi 运行控制](https://github.com/nicobailon/pi-subagents/blob/main/docs/tool-reference.md)、[Harness 取消](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/core/tools/README.md)

两种方案现已分别通过本地真实模型功能验证。装好扩展本身不等于完成老师要求：复杂安全任务、通用无进展检测、最终报告事实审查及崩溃恢复仍需完善。当前选择 Pi SDK + pi-subagents；Harness 保留为对照方案。尚未测量两种方案的总实现工时。

## 7. 接入时必须保留的约束

- 使用已验证的后台 RPC `spawn` 复用验收；本版本结构化前台委派会传入 `acceptance: false`。Aegis 的最终交付仍由代码证据门禁控制。
- 后台完成通知会唤醒父会话，消息需要排队；关闭 SDK 会话前先发送扩展 shutdown 事件。
- 自动 Mission 持久化失败可能只产生警告；检查保存结果并为关键记录添加失败处理。
- 当前启动器加载扩展和角色模板，尚未实现强制 Lead–Worker–Verifier 全流程。框架安装不等于产品完成。
- 不宣称 Pi 全面更强、模型效果更好或性能更高。角色配置与运行控制是此次选择的重点。
