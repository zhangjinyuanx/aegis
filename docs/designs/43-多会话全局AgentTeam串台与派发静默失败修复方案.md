# 43. 多会话全局 AgentTeam 串台与派发静默失败修复方案

> **问题来源**：Web 端新开对话运行实例 `20261117-163231-e47b-aegis` 时，Lead 回复“已并发派发 T1/T2/T3 三支侦察工兵”且页面无报错，但实际 **0 个工兵被拉起**，必须新开界面并重启 terminal 服务端才能恢复。

---

## 1. 实证现象与原始报错

核对 [`runs/20261117-163231-e47b-aegis/report.md`](../../runs/20261117-163231-e47b-aegis/report.md)（累计耗时 `00:09`，会话 `session-47d80e59-e2be-47cb-81e7-4c38d8a778c7`），3 个节点均在后台抛出同一异常并被标为 `UNVERIFIED`：

```text
- [任务未完成: T1] (worker): 当前状态 UNVERIFIED — ✗ 派发执行异常: teammate name "worker-t1" was already used in this Team
- [任务未完成: T2] (worker): 当前状态 UNVERIFIED — ✗ 派发执行异常: teammate name "worker-t2" was already used in this Team
- [任务未完成: T3] (worker): 当前状态 UNVERIFIED — ✗ 派发执行异常: teammate name "worker-t3" was already used in this Team
```

---

## 2. 两大叠加根因

### 根因 A：全局 `runtime.agentTeams.lead` 跨会话污染（为何必须重启服务）
1. [`plugins/aegis-orchestrator/index.mjs#L30`](../../plugins/aegis-orchestrator/index.mjs#L30) 将运行态挂在进程级单例 `globalThis.__AEGIS_RUNTIME__`；[`#L124`](../../plugins/aegis-orchestrator/index.mjs#L124) 在每次新建根会话时刷新 `runtime.leadAgent = agent`。
2. 但 [`plugins/aegis-orchestrator/workflow.mjs#L52-L61`](../../plugins/aegis-orchestrator/workflow.mjs#L52-L61) 采用了全局懒缓存写法：
   ```js
   if (!runtime.agentTeams?.lead) {
     const lead = runtime.leadAgent || ...;
     runtime.agentTeams = { driver: ctx.agentTeams, lead };
   }
   ```
   第一轮 Web 对话把老 Lead 写入后，在同进程内**后续所有“新开对话”执行到 `if (!runtime.agentTeams?.lead)` 时恒为假**，继续复用**上一局的老 Lead**！
3. 新会话派发 `T1..T3` 时，[`dsh-experimental-agent-team/lib/index.js#L563`](../../node_modules/@deepseek-ai/dsh-experimental-agent-team/lib/index.js#L563) 将 `worker-t1/t2/t3` 塞入旧 Team 花名册，命中重名护栏抛出 `TEAM_MEMBER_NAME_TAKEN`。重启 terminal 进程清空了 `globalThis.__AEGIS_RUNTIME__` 后才恢复。
4. 同理，[`workflow.mjs#L315-L331`](../../plugins/aegis-orchestrator/workflow.mjs#L315-L331) 中 `runtime.activeDispatches` 直接以裸 `taskId`（如 `"T1"`）作键，多窗口并发时同样存在跨 Run 冲突隐患。

### 根因 B：`spawn` 阶段错误被吞，Lead 误报“派发成功”（为何页面没报错）
1. [`workflow.mjs#L97-L161`](../../plugins/aegis-orchestrator/workflow.mjs#L97-L161) 把**快速建员（`driver.spawnTeammate`，毫秒级）**与**长时等待（`waitTurn`，分钟级）**揉在同一个异步 Promise 里；
2. Web 默认异步模式下，[`dispatchBatch`](../../plugins/aegis-orchestrator/workflow.mjs#L317-L339) 不等 `spawnTeammate` 结果就先向 `aegis_dispatch_plan` 返回 `DISPATCHED_ASYNC`（“工兵已启动”），Lead 信以为真直接回复用户并进入待命；
3. 随后后台 `spawnTeammate` 失败，[`#L320-L327`](../../plugins/aegis-orchestrator/workflow.mjs#L320-L327) `.catch()` 把 [`#L109-L112`](../../plugins/aegis-orchestrator/workflow.mjs#L109-L112) 原本优雅退回 `READY` 的逻辑**覆盖成了 `UNVERIFIED`**，且未通知 Lead 对话流，导致对话界面看似“安静无报错”，实际全军覆没。

---

## 3. 极简修复方案（待确认后实施）

1. **按会话/调用者绑定 Lead，彻底废除全局 `runtime.agentTeams` 缓存**
   - **[`index.mjs`](../../plugins/aegis-orchestrator/index.mjs)**：在 `runtime.leadBySession`（`Map<sessionId, agent>`）按根会话独立登记 Lead。
   - **[`handlers.mjs`](../../plugins/aegis-orchestrator/tools/handlers.mjs#L215)**：`aegis_dispatch_plan` 调用 `dispatchBatch` 时直接传入当前调用方 `lead: exec?.agent`。
   - **[`workflow.mjs`](../../plugins/aegis-orchestrator/workflow.mjs#L38-L61)**：每次派发按 `passedLead || runtime.leadBySession?.get(store.state?.sessionId) || runtime.leadAgent` 现取实时 `ctx.agentTeams` 与所属 Lead；`runtime.activeDispatches` 键改为 `${store.runId}:${taskId}`，条目内同时记录所属 `lead`。

2. **将“创建成员”与“后台等待”拆相，禁止静默吞掉派发报错**
   - **`dispatchBatch` 先 `await` 完成 `spawnTeammate`（毫秒级），再把 `waitTurn + settle` 丢入后台**：
     - 若某个 `taskId` 建员阶段即抛错：保留任务 `READY`（[`#L109-L112`](../../plugins/aegis-orchestrator/workflow.mjs#L109-L112) 原意恢复生效），同时记入 `aegis_dispatch_plan` 的 `rejected` 返回体（含真实 `error.message`）并 `console.error` 打印告警；
     - Lead 在同一轮工具调用即可立刻看见失败原因并暴露给用户或修正参数，彻底杜绝“假装派出去了、实际 0 工兵运行”的静默死局。

3. **回归测试与现场清理**
   - **[`tests/dispatch-contract.test.mjs`](../../tests/dispatch-contract.test.mjs)**：新增两条回归用例——① 同进程先后两个会话/Lead 均派发 `T1` 不得复用旧 Team 串台报错；② `spawnTeammate` 失败时必须即时体现在 `rejected`（且状态回退 `READY`），不再静默返回成功；
   - 清理工作区残留临时文件 `hydra.restore`，跑通 `timeout 30 npm test` 验收。

