# Aegis 框架源码与运行验证

日期：2026-10-18。

同日后续：[DeepSeek 真实 API 验证](deepseek-framework-verification-20261018.md) 已完成本地模拟靶场上的取证、异步复核、假完成检查、工具超时与子会话中断续接，并发现结构化委派接口会关闭验收。下文保留前一阶段的源码与模拟模型验证范围；后续结论以该实测报告为准。

最终补充：[Harness 对应实测](harness-framework-verification-20261018.md) 也通过这些功能与正常关闭后的新进程恢复检查。最终选择 Pi SDK + pi-subagents；详见[当前选型](pi-extensions-vs-harness.md)。下文属于较早的源码验证阶段，关于当时是否迁移的文字不代表最新部署状态。

**结论：如果优先做 Aegis 自己的入口和可配置的专业角色，Pi SDK + pi-subagents 更适合先做原型。** 这个判断已有实际 SDK 与子会话运行证据；尚未验证完整安全任务、生产 Web 服务、跨进程恢复或模型质量，因此没有切换项目运行时。

## 1. 下载与版本

源码保存在 `/tmp/aegis-framework-check-HT9DjmF7/`，以以下提交为准：

| 仓库 | 提交 | 版本与用途 |
| --- | --- | --- |
| Pi | `482c1381a00d8d00bc81697e4a980c593db6803e` | 主分支版本 1.3.0；检查 SDK 源码，没有运行该版本 |
| pi-subagents | `95683a4427e1e4af8de03f1a9ca03ec4c2799b73` | 0.79.1；安装其锁文件依赖，运行扩展源码和测试 |
| Harness | `687f282e8625c6b8d11ff58211a90524be2e4317` | 0.2.1-rc.2；检查源码，执行入口解析与角色选择函数 |

Pi 扩展锁定的开发依赖是 Pi **0.87.0**，本次 SDK 运行验证也使用 0.87.0。不能把结果解释为 Pi 1.3.0 与扩展已兼容。Aegis 原有 Harness 仍为 0.2.0-rc.2。

## 2. 自己的入口：实测了什么

独立 Node.js 程序加载真实 Pi SDK 和 pi-subagents 扩展，设置自己的 Lead 提示词，再通过程序事件接口调用子角色。父 Agent 没有发起任何模型请求，也没有由模型选择是否委派。

两个真实子会话均使用内存中的模拟模型返回固定文本。程序读取模型实际接收的提示词、工具声明和 Skill 信息，确认配置进入运行过程；没有使用真实账号、API Key 或付费模型。

| 检查 | 结果 |
| --- | --- |
| SDK 创建与扩展绑定 | 通过 |
| 程序调用扩展 RPC `ping` | 通过；返回启动、查询、中断、恢复等接口声明 |
| 结构化委派接口直接运行 Worker 和 Verifier | 两个子会话均完成 |
| 主会话不先请求模型决定是否委派 | 通过；模型回调只发生在两个子会话 |
| 正常关闭程序 | 补齐扩展关闭事件后 exit 0 |

**发现并处理的接入问题：** 在 Pi 0.87.0 中，单独调用 `session.dispose()` 不会发送扩展的 `session_shutdown` 事件。初次探针完成任务后仍保留后台监听；改为先 `await session.extensionRunner.emit({ type: 'session_shutdown', reason: 'quit' })`，再释放会话，进程正常退出。Aegis 需要明确管理扩展启动、关闭和会话替换。

Pi 的主入口实现见 [SDK 源码](https://github.com/earendil-works/pi/blob/482c1381a00d8d00bc81697e4a980c593db6803e/packages/coding-agent/src/core/sdk.ts#L191)。本次扩展调用经过 [结构化委派接口](https://github.com/nicobailon/pi-subagents/blob/95683a4427e1e4af8de03f1a9ca03ec4c2799b73/src/api/delegation.ts)，并非另写一套假调度器代替扩展。

## 3. 不同角色：配置进入真实子会话

| 角色 | 模型收到的工具 | 独立角色提示词 | 指定 Skill |
| --- | --- | --- | --- |
| `incident-worker` | `read`、`grep`、自定义 `aegis_evidence` | 有 | `log-review` |
| `verifier` | `read` | 有 | 未加载 Worker 的 Skill |

两个角色均未获得 Bash。自定义证据工具通过 Worker 的 `subagentOnlyExtensions` 加载，Verifier 没有该工具；声明工具名称之外，确实需要加载提供工具的扩展。

这里只验证工具注册、可见范围及角色配置；模拟模型没有实际调用证据工具，也没有完成漏洞复验。Skill 测试验证其元数据出现在对应角色上下文中，不能据此认定模型已经读取全文或遵循流程。

这支持用角色文件维护职责、工具和 Skills。Lead 若作为主会话，仍由 Aegis 入口配置；单独创建 `lead.md` 不会自动改写主会话。[角色源码](https://github.com/nicobailon/pi-subagents/blob/95683a4427e1e4af8de03f1a9ca03ec4c2799b73/src/agents/agents.ts)

## 4. Harness：需要修正的比较口径

执行源码中的 SDK 启动解析函数，确认它构造 `node <dsh> --profile ... --patch ...` 子进程参数，并拒绝 SDK 与运行时版本不一致。子进程启动、通信和关闭可由 SDK 管理，不意味着应用开发者必须从头实现 JSON-RPC。[入口源码](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/packages/sdk/client/src/launch.ts#L128)

**不能说 Harness 的专业角色都需要自研。** 新源码的普通 subagent 工具已有 `agentPreset`、`allowedAgentPresets` 和 `agent_preset`；直接运行选择器确认：可选择允许的角色、可固定默认角色、不允许的选择会被拒绝，继承父上下文的 fork 不支持独立 preset。[角色选择源码](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/packages/subagent/tool-subagent/src/preset-selection.ts)

但 **Team 与普通 subagent 的入口不同**：Team 的 `spawn_teammate` 没有角色 preset 参数；`spawnTeammate` 向底层启动请求传入的是任务和父 Agent，没有转发独立 preset。这是采用现有 Team 方案时仍需解决的适配点。[Team 工具](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/packages/experimental/tool-agent-team/src/index.ts#L193)、[Team 启动](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/packages/experimental/agent-team/src/roster.ts#L264)

此外，本次源码的标准 SDK 协议没有单次任务中途取消方法；SDK 文档把放弃任务的方式描述为关闭运行时。Harness 内部有中断能力，但自建入口要核对所选接口是否暴露该能力，不能直接把内部能力当成外部 SDK 已有接口。[SDK 限制](https://github.com/deepseek-ai/deepseek-harness/blob/687f282e8625c6b8d11ff58211a90524be2e4317/packages/sdk/client/README.md#known-limitations-and-deferred-work)

本次没有构建、启动完整的新版本 Harness；上述运行证据限于真实源码函数及静态调用链。

## 5. 扩展的相关测试

| 范围 | 结果 | 能证明的范围 |
| --- | --- | --- |
| 验收测试 | 77/77 通过 | 验证命令结果与子 Agent 自述分开、验收状态、失败处理等 |
| Workflow 测试 | 145/145 通过 | 真实编排实现配合测试替身；包括 `Promise.race`、先完成先处理、发送指令和异常路径 |
| 另外 7 个测试文件 | 全部通过 | RPC、启动预检、必需子扩展、权限上限、角色发现、程序委派、工具超时 |

初次在受限沙箱中执行时，验收和 workflow 两组未通过；其中验收详细日志明确出现 `spawnSync git EPERM`。获准在沙箱外重跑后，两组均通过，没有修改上游产品代码来绕过失败；workflow 首次失败的具体子案例未从首轮汇总日志中定位。

这些测试没有评估模型幻觉率，也没有证明网安工具进程能在崩溃后自动恢复。完整的“快任务 A 完成后启动 C，同时慢任务 B 仍运行”安全任务案例，仍应在 Aegis 原型中测试。

## 6. 对选型的影响

- **自建入口、集中维护角色和 Skills：优先 Pi SDK + pi-subagents。** 真实子会话配置已经验证，角色定义与程序调度较直接。
- **沿用现成 Web 与团队任务板：Harness 仍有优势。** 普通 subagent 角色选择比之前概括的更完整，但与 Team 的衔接需要适配。
- 不把现有 Harness 项目立即迁移。先固定并验证 Pi 的兼容版本，再接黑板、真实安全工具和中断恢复；迁移决定应看这条完整流程是否减少开发量。

复现脚本、结果和操作说明见 [验证附件](framework-verification-20261018/README.md)。完整原始日志保留在源码临时目录中。
