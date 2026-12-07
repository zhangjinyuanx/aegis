# 61. 复用 Agent Teams 原生 Steering 与 Interrupt 能力优化方案

## 一、核心思路（给人看）

现在 Aegis 把 DSH 原生 Agent Teams 的中途引导和打断能力藏起来了，又在底层自己重写了一套类似逻辑，导致两头不讨好：
1. **Lead 被捆住了手脚**：原生已经自带 `send_message`（中途发消息纠偏）和 `interrupt_agent`（喊停正在跑的工兵），但被白名单屏蔽了。结果 Lead 发现工兵跑偏或某个方向已经没意义时，只能干等 10 分钟软超时。
2. **底层手写了绕路逻辑**：工兵没调 `aegis_stop_task` 就空闲退出时，`workflow.mjs` 没有用原生的 `agentTeams.sendMessage()`，而是自己去调底层的 `agent.followup() + setTimeout(wakeDriver)`。

**改进方向很简单，做减法、用原生：**
- **把原生的 `send_message`、`interrupt_agent`、`list_agents` 还给 Lead**：让 Lead 在工兵运行中途就能直接发消息纠偏，或者果断喊停，不用干等超时。
- **收尾催促统一走原生 `sendMessage`**：删掉 `workflow.mjs` 里手搓的 `agent.followup + wakeDriver` 定时唤醒代码。
- **保留“超时先 `interrupt` 再发收尾消息”**：`send_message` 要等当前工具执行完（步骤边界）才能插进去；如果工兵正卡死在一个挂起的命令里，不先 `interrupt` 打断就叫不醒它，这一步不是多余，必须保留。

---

## 二、改动清单

| 模块 | 改动内容 |
| :--- | :--- |
| [roles.mjs](../../plugins/aegis-orchestrator/roles.mjs) | 在 `ROLE_ALLOWED_TOOLS.lead` 中加入 `send_message`、`interrupt_agent`、`list_agents` |
| [workflow.mjs](../../plugins/aegis-orchestrator/workflow.mjs) | 1. 未调 `aegis_stop_task` 的收尾催促改调 `ctx.agentTeams.sendMessage(lead, { target: teammateName, content: getWorkerWrapupPrompt() })`，移除 `agent.followup` + `setTimeout(wakeDriver)` 绕路；<br>2. 保留 `TIMEOUT` 时先 `driver.interrupt(lead, teammateName)` 再发收尾消息的分支 |
| [lead.md](../../plugins/aegis-orchestrator/prompts/lead.md) | 补充 1 条极简规则：发现工兵跑偏可先 `send_message` 纠偏；确认方向无效或卡死时直接 `interrupt_agent` 止损 |
| [dispatch-contract.test.mjs](../../tests/dispatch-contract.test.mjs) | 补充 Lead 白名单包含 `send_message` / `interrupt_agent` / `list_agents` 的断言，并验证原生 `sendMessage` 收尾路径 |

## 三、验收标准
- `npm test` 全部通过；
- Lead 能在运行时成功调用 `send_message` 与 `interrupt_agent`，`workflow.mjs` 不再依赖手写的 `wakeDriver` 定时器。


## 四、实施记录（2026-12-01）

- **完成状态**：总体顺利完成，无架构阻塞。
- **实际改动**：
  - [roles.mjs](../../plugins/aegis-orchestrator/roles.mjs)：向 `BASE_ROLE_TOOLS.lead` 开放 `send_message`、`interrupt_agent`、`list_agents`。
  - [workflow.mjs](../../plugins/aegis-orchestrator/workflow.mjs)：移除 `@deepseek-ai/dsh-llm` 的 `createUserMessage` 导入及手写 `agent.followup` + `setTimeout(wakeDriver)` 逻辑，收尾催促统一改调 `driver.sendMessage(lead, { target: teammateName, ... })`，保留超时先 `driver.interrupt` 再发收尾指令。
  - [lead.md](../../plugins/aegis-orchestrator/prompts/lead.md)：补充 `send_message` 中途纠偏与 `interrupt_agent` 主动止损指引。
  - 同步更新测试 mock：除计划列的 [dispatch-contract.test.mjs](../../tests/dispatch-contract.test.mjs)、[run-lifecycle-and-report.test.mjs](../../tests/run-lifecycle-and-report.test.mjs)、[dynamic-workflow.test.mjs](../../tests/dynamic-workflow.test.mjs) 外，[root-session-plan.test.mjs](../../tests/root-session-plan.test.mjs) 原先断言 `sentMessages.length === 1` 假定收尾不走 `sendMessage`，改为按 `target === 'lead'` 过滤后即通过。
- **验证结果**：`npm test` 38/38 全部通过。
