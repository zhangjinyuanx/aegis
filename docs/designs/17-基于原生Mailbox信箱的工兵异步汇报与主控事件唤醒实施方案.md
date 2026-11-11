# 17-基于原生Mailbox信箱的工兵异步汇报与主控事件唤醒实施方案

> **状态**：待确认（实施方案设计完成，待评审与确认实施）  
> **权威索引**：[INDEX.md](../../INDEX.md) | [AGENTS.md](../../AGENTS.md) | [15-Lead主控智能体决策树与状态流转全景规约.md](15-Lead主控智能体决策树与状态流转全景规约.md) | [16-废除僵尸派发接口与收敛主控统一作战入口实施方案.md](16-废除僵尸派发接口与收敛主控统一作战入口实施方案.md)  
> **涉及核心模块**：
> - `plugins/aegis-orchestrator/workflow.mjs`
> - `plugins/aegis-orchestrator/tools/handlers.mjs`
> - `plugins/aegis-orchestrator/prompts/lead.md`
> - `tests/root-session-plan.test.mjs`
> - `tests/dynamic-workflow.test.mjs`

---

## 一、 背景与重构动因

### 1.1 当前“同步卡死”的架构缺陷
目前 Aegis 的主控智能体（Lead）在规划任务时，依赖 `aegis_plan_tasks` 工具调用。虽然我们已将 `aegis_dispatch_ready` 移除并收敛入口，但由于 `handlers.mjs` 内部在 `autoDispatch` 中执行了：
```javascript
const settled = await Promise.allSettled(ready.map((task) => runtime.actions.dispatchTaskWave(task.id)));
```
这导致在 Web 会话中：
1. **主控会话彻底挂起（Frozen）**：LLM 工具调用是一个同步请求-响应对，在所有工兵执行完毕之前，Lead 会话处于完全阻塞状态，无法思考、无法交互、无法感知局部进展；
2. **木桶短板效应**：若并发派发了 T1（10 秒快速完成）和 T2（6 分钟复杂攻坚），Lead 必须死等 T2 超时收尾后才能苏醒看到 T1 的战果，完全丧失了实战中“见招拆招、动态开辟分支”的时效性。

### 1.2 目标定位
将系统从 **“RPC 同步阻塞等待”** 升级为 **“事件驱动型多智能体协作（Event-Driven Multi-Agent Messaging）”**：
* Lead 调用 `aegis_plan_tasks` 规划建图并发起首波派发后，**立即交还控制权（1 秒内返回）**，进入空闲监听状态；
* 任一工兵在后台执行完毕并通过物理门禁（`verifyAcceptance`）后，通过 Harness 原生通道 **“拍一拍” Lead 并推送战报**；
* Lead 被即时唤醒，针对这一新鲜出炉的线索快速做出下阶段战术决策。

---

## 二、 Harness 原生机制深度利用分析

在 `@deepseek-ai/dsh-experimental-agent-team` 中，Harness 原生内置了完整的分布式信箱体系（[`Mailbox`](file:///home/jinyuan/aegis/node_modules/@deepseek-ai/dsh-experimental-agent-team/lib/index.js#L757-L774)），我们无需重复造轮子（无需手写防抖和加锁），直接继承以下三大原生红利：

### 2.1 原生信箱缓冲队列（Mailbox Queue）
- **实现源码**：`Mailbox.send(caller, request)`
- **原生规约**：Harness 为每个团队成员维护了一个 `maxPendingMessagesPerMember: 64` 的持久化信箱队列；
- **并发吸收能力**：当 T1 和 T2 几乎同时在 50ms 内冲线交卷时，两条消息会被原生信箱安全入队（状态记录为 `queued`），**不丢消息、不乱序、不重复投递**。

### 2.2 原生步边界调度机制（Step Boundary Steering）
- **实现源码**：`Mailbox.trackDispatch(operation)`
- **运行逻辑**：
  1. **若 Lead 处于 `inactive`（空闲状态）**：收到工兵消息立即激活，开启新一轮推理唤醒 Lead；
  2. **若 Lead 处于 `running`（正在生成文本或正在调用工具）**：后续工兵消息**绝不会粗暴打断它**，而是自动挂起，在 Lead 当前 turn 的**“最近步骤边界（Nearest Step Boundary）”**平滑送达。

### 2.3 门禁防伪与原生管道的完美契合
工兵自身**不开放自由私聊工具**（防止模型幻觉虚报战果）；仅在底层 `aegis_complete_task` 经由 `verifyAcceptance` 对磁盘 `[E#]` 物理验真通过后，由调度层代表工兵调用 `ctx.agentTeams.sendMessage`，确保推送到信箱的每一句话都是**铁证如山的真实战果**。

---

## 三、 详细代码级实施方案

### 3.1 改造一：`workflow.mjs` 中的工兵结案与信箱推送

在 [`plugins/aegis-orchestrator/workflow.mjs#L254`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/workflow.mjs#L254) 的门禁判定后，追加原生信箱汇报逻辑：

```javascript
// plugins/aegis-orchestrator/workflow.mjs (在 dispatchTaskWave 函数内部)

      store.syncAllTasksFromGraph();

      // ==================== [新增: 原生 Mailbox 异步事件唤醒] ====================
      if (typeof ctx.agentTeams?.sendMessage === 'function') {
        try {
          const workerAgent = ctx.agents?.get?.(spawn.member.id) || agent;
          const statusIcon = acceptance.ok ? '✅ 门禁通过 (VERIFIED)' : '❌ 门禁打回 (REJECTED)';
          const unlocked = store.state.tasks.filter((t) => t.status === 'READY' && t.id !== taskId).map((t) => t.id);
          
          const msgLines = [
            `【工兵战果汇报】${spawn.member.name} 已完成任务 [${taskId}]（${taskDef.title}）`,
            `- 门禁裁决: ${statusIcon}`,
            `- 磁盘实证: [${(finalTask.outputEvidenceIds || []).join(', ')}]`,
            `- 结论说明: ${acceptance.reason}`,
          ];

          if (unlocked.length > 0) {
            msgLines.push(`- 拓扑解锁: 下游就绪任务 [${unlocked.join(', ')}] 已解除依赖锁定。`);
          }
          msgLines.push('', '请主控智能体（Lead）基于此进展评估态势，决定下一步战术。');

          await ctx.agentTeams.sendMessage(workerAgent, {
            target: 'lead',
            content: [{ type: 'text', text: msgLines.join('\n') }],
            signal: AbortSignal.timeout(15000),
          });
        } catch (msgErr) {
          // 容错降级：单测环境或 mock 环境若无 sendMessage 服务，记录日志且不阻断双图演进
        }
      }
      // =========================================================================
```

### 3.2 改造二：`handlers.mjs` 中 `aegis_plan_tasks` 解除同步阻塞

在 [`plugins/aegis-orchestrator/tools/handlers.mjs#L96-L128`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/tools/handlers.mjs#L96-L128) 中，改造 `autoDispatch` 的调度逻辑：

```javascript
// plugins/aegis-orchestrator/tools/handlers.mjs (aegis_plan_tasks 内部)

      let autoDispatchReport = null;
      const shouldAutoDispatch = args.autoDispatch !== false;
      if (shouldAutoDispatch && typeof runtime.actions?.dispatchTaskWave === 'function') {
        const ready = store.state.tasks.filter((t) => t.status === 'READY');
        if (ready.length > 0) {
          // 1. 记录已派发任务清单
          autoDispatchReport = ready.map((task) => ({
            id: task.id,
            role: task.role,
            status: 'DISPATCHED_ASYNC',
            message: '工兵已在后台并发拉起攻坚',
          }));

          // 2. 关键变革：异步脱钩执行（Fire-and-Forget in Background）
          // 不再 await Promise.allSettled 阻塞 Lead！让工兵在后台独立跑，
          // 工兵完工后自行通过 ctx.agentTeams.sendMessage 唤醒 Lead。
          Promise.allSettled(ready.map((task) => runtime.actions.dispatchTaskWave(task.id))).catch(() => {});
        }
      }

      return {
        ok: true,
        runId: store.runId,
        targetUrl,
        tasks: results,
        dispatched: autoDispatchReport,
        waiting: store.state.tasks.filter((t) => t.status === 'WAITING_DEPS').map((t) => t.id),
        nextAction: autoDispatchReport
          ? '首波就绪工兵已成功派发至后台；请进入待命状态，工兵交卷并通过门禁后会通过 Agent Teams 原生信箱主动向您汇报。'
          : '同一目标如需追加节点，直接再调本工具扩图。',
      };
```

### 3.3 改造三：主控 Prompt 引导对齐

在 [`plugins/aegis-orchestrator/prompts/lead.md`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/prompts/lead.md) 中增加一条异步事件协作守则：

```markdown
### 3. 异步事件协作纪律
1. **发令即待命**：当你调用 `aegis_plan_tasks` 规划完毕后，就绪工兵将立即进入后台开展攻坚。你应当简要向用户陈述当前部署，然后**结束本轮发言、等待工兵战报**；
2. **响应工兵战报**：当工兵完成攻坚并通过实证门禁后，系统会通过团队信箱推送【工兵战果汇报】唤醒你。请仔细阅读其抓获的凭据、端点与实证文件：
   - 若获得新突破口：再次调用 `aegis_plan_tasks` 追加针对新线索的下游任务；
   - 若目标已被彻底攻克：输出终审总结，不要无谓拖延。
```

### 3.4 改造四：测试套件（Mocks）前向兼容

在 [`tests/root-session-plan.test.mjs`](file:///home/jinyuan/aegis/tests/root-session-plan.test.mjs) 和 [`tests/dynamic-workflow.test.mjs`](file:///home/jinyuan/aegis/tests/dynamic-workflow.test.mjs) 中：
- `createRootSessionMock` 与 `createMockHarnessContext` 的 `agentTeams` mock 对象中追加 `sendMessage: async (_from, _req) => ({ id: 'msg-1' })`；
- 既验证 `aegis_plan_tasks` 瞬间返回，又断言工兵执行结算后 `sendMessage` 被准确调用了一次，携带门禁实证参数。

---

## 四、 关键状态流转对照（时序对比）

```mermaid
sequenceDiagram
    autonumber
    actor User as 用户
    participant Lead as Lead 主控智能体
    participant Engine as Aegis Orchestrator
    participant Worker as Worker-1 工兵
    participant Mailbox as Harness 原生 Mailbox

    rect rgb(240, 248, 255)
    Note over Lead,Engine: 1. 异步发令阶段 (耗时 < 1s)
    User->>Lead: "渗透靶场 10.10.10.55"
    Lead->>Engine: aegis_plan_tasks(T1..T3)
    Engine->>Worker: spawnTeammate("worker-t1")
    Engine-->>Lead: 立即返回 { ok: true, dispatched: ["T1"] }
    Lead->>User: "已建立作战拓扑，工兵 worker-t1 已出发探活..." (进入休眠)
    end

    rect rgb(255, 250, 240)
    Note over Worker,Engine: 2. 工兵独立后台攻坚
    Worker->>Worker: 执行 bash curl 取证，落盘 E1
    Worker->>Engine: aegis_complete_task(evidenceId: "E1")
    Engine->>Engine: verifyAcceptance 核验磁盘文件
    end

    rect rgb(240, 255, 240)
    Note over Engine,Lead: 3. 原生信箱唤醒与即时决策
    Engine->>Mailbox: ctx.agentTeams.sendMessage(worker, target: "lead", content: 战果)
    Mailbox->>Lead: 原生信箱推送消息 (Wakeup!)
    Note over Lead: Lead 苏醒，阅读 T1 刚抓获的凭据
    Lead->>Engine: aegis_plan_tasks(追加 T4 深度攻击)
    end
```

---

## 五、 实施计划与步骤

1. **第一阶段：完善 Mocks 与门禁回调支持**
   - 在 `workflow.mjs` 中接入 `ctx.agentTeams.sendMessage`，完成门禁结果向原生信箱推送的装配；
   - 在各测试用例的 Mock Harness 中挂载 `sendMessage` 支持。
2. **第二阶段：解耦 `aegis_plan_tasks` 同步挂起**
   - 将 `dispatchTaskWave` 改为后台并发执行，工具函数立即返回首波派发状态与任务全景；
   - 保持单测断言的兼容性（对于需要等工兵交卷的单测，配合 `whenIdle()` 守卫）。
3. **第三阶段：更新提示词规范与回归测试**
   - 更新 `lead.md` 提示词中的异步待命与战报响应规范；
   - 运行全量 `npm test`（33/33 项）确保调度链条 100% 稳健。

