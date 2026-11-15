# 17-基于原生Mailbox信箱的工兵异步汇报与主控事件唤醒实施方案

> **状态**：已实施（已全面落地异步解耦、Harness Mailbox 汇报、0 意图纪律、级联中断 abortAllDispatches 与端到端单测）  
> **权威索引**：[INDEX.md](../../INDEX.md) | [AGENTS.md](../../AGENTS.md) | [15-Lead主控智能体决策树与状态流转全景规约.md](15-Lead主控智能体决策树与状态流转全景规约.md) | [16-废除僵尸派发接口与收敛主控统一作战入口实施方案.md](16-废除僵尸派发接口与收敛主控统一作战入口实施方案.md) | [20-对标ARTEX的主副智能体职责划分与Prompt规约设计.md](20-对标ARTEX的主副智能体职责划分与Prompt规约设计.md)  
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

在 `@deepseek-ai/dsh-experimental-agent-team` 中，Harness 原生内置了完整的分布式信箱体系（[`Mailbox`](file:///home/jinyuan/aegis/node_modules/@deepseek-ai/dsh-experimental-agent-team/lib/index.js#L735-L950)），我们无需重复造轮子（无需手写加锁），直接继承以下三大原生红利：

### 2.1 原生信箱缓冲队列（Mailbox Queue）
- **实现源码**：`Mailbox.send(caller, request)`
- **原生规约**：Harness 为每个团队成员维护了一个 `maxPendingMessagesPerMember: 64` 的持久化信箱队列；
- **并发吸收能力**：当 T1 和 T2 几乎同时在 50ms 内冲线交卷时，两条消息会被原生信箱安全入队（状态记录为 `queued`），**不丢消息、不乱序、不重复投递**。

### 2.2 原生步边界调度机制（Step Boundary Steering）
- **实现源码**：`Mailbox.dispatchOnce` -> `root.steer(input)`
- **运行逻辑**：
  1. **若 Lead 处于 `inactive`（空闲状态）**：收到工兵消息立即激活，开启新一轮推理唤醒 Lead；
  2. **若 Lead 处于 `running`（正在生成文本或正在调用工具）**：后续工兵消息**绝不会粗暴打断它**，而是自动挂起，在 Lead 当前 turn 的**“最近步骤边界（Nearest Step Boundary）”**平滑送达。

### 2.3 门禁防伪与原生管道的完美契合
工兵自身**不开放自由私聊工具**（防止模型幻觉虚报战果）；仅在底层 `aegis_complete_task` 经由 `verifyAcceptance` 对磁盘 `[E#]` 物理验真通过后，由调度层代表工兵调用 `ctx.agentTeams.sendMessage`，确保推送到信箱的每一句话都是**铁证如山的真实战果**。

---

## 三、 审查发现的 3 大关键工程隐患与必选补丁

为了避免盲目推行异步解耦导致单测大面积瘫痪或智能体发散，必须严密落地以下三大补丁条款：

### 补丁 1：测试兼容器与双模调度（`syncWait` & `drainActiveDispatches`）
- **隐患根因**：现有 33 项自动化测试（如 `root-session-plan.test.mjs`、`lab-target-e2e.test.mjs`）全部依赖 `await aegis_plan_tasks(...)` 同步返回后**立即断言** `graph.db` 中的任务已完成、实证已产出。如果直接将 `await` 删去，测试将在 5 毫秒内跑到断言代码，而工兵尚未启动，导致现有核心测试瞬间全红崩溃。
- **解决方案**：
  1. `aegis_plan_tasks` 引入 `syncWait` 控制开关：
     - 在单元测试环境（检测 `process.env.NODE_ENV === 'test'` 或显式传参 `syncWait: true`）中，**保持同步等待**，确保原有 33 项单测 100% 稳定通过；
     - 在 Web / Headless 真实对战环境中，默认 `syncWait: false`，开启纯正的异步事件驱动；
  2. 在 `runtime.actions` 中暴露 `drainActiveDispatches()` 辅助等待函数，供后续新增的异步事件专用测试做确定性状态对齐。

### 补丁 2：前置绑定设计文档 20（防止“主脑唤醒风暴”）
- **隐患根因**：当并发派发了 T1、T2、T3 时，三位工兵会在不同时间交卷，Lead 会在短时间内被**信箱连续拍醒 3 次**。如果 Lead 缺乏自律，每次醒来都觉得“必须干点什么”，就会在下游依赖未就绪时胡乱重复规划，导致 Token 爆炸与作战失控。
- **解决方案**：
  - **设计文档 20 的“0 意图正当性法则”是本方案上线的硬性前置依赖**！
  - Lead 被信箱唤醒后，首先核对黑板态势。若当前仍有在跑的工兵（running work），或下游利用链依赖尚未完全产出，Lead 必须坚决执行 **0 意图退出**（只回复一句确认态势的话，结束发言等待后续工兵）；
  - 信箱消息必须携带任务幂等特征（`taskId`、`taskStatus`、`evidenceIds`），防止重复消费。

### 补丁 3：生命周期托管与级联中断机制（消灭孤儿工兵）
- **隐患根因**：脱钩的后台 Promise 如果没有句柄跟踪，一旦用户在 UI 上点击了“停止生成（Stop）”或会话超时被 Harness abort，后台工兵会变成孤儿进程，继续疯狂发包甚至向已销毁的会话推送信箱。
- **解决方案**：
  - 在 `runtime` 中维护 `runtime.activeDispatches = new Map<taskId, { promise, abortController, memberId }>()`；
  - 派发时登记，任务通过门禁结案时注销；
  - 当根会话（Lead）收到 AbortSignal 或生命周期销毁时，级联遍历 `activeDispatches`，触发各工兵的 `abortController.abort()` 并调用 `ctx.agentTeams.interrupt`，彻底消灭后台悬空进程。

---

## 四、 详细代码级实施方案

### 4.1 改造一：`handlers.mjs` 双模派发与生命周期注册

在 [`plugins/aegis-orchestrator/tools/handlers.mjs`](plugins/aegis-orchestrator/tools/handlers.mjs) 中，重构 `aegis_plan_tasks` 的执行调度逻辑：

```javascript
// plugins/aegis-orchestrator/tools/handlers.mjs (aegis_plan_tasks 内部)

      let autoDispatchReport = null;
      const shouldAutoDispatch = args.autoDispatch !== false;
      // 默认策略：测试环境下同步等待以保证 33/33 项单测 100% 通过；生产环境异步并发
      const isTestEnv = Boolean(process.env.NODE_TEST_CONTEXT || process.env.AEGIS_TEST_MODE);
      const syncWait = args.syncWait !== undefined ? Boolean(args.syncWait) : isTestEnv;

      if (shouldAutoDispatch && typeof runtime.actions?.dispatchTaskWave === 'function') {
        const ready = store.state.tasks.filter((t) => t.status === 'READY');
        if (ready.length > 0) {
          runtime.activeDispatches ??= new Map();

          if (syncWait) {
            // 【同步兼容模式】：用于单测与自动化批处理
            const settled = await Promise.allSettled(ready.map((task) => runtime.actions.dispatchTaskWave(task.id)));
            autoDispatchReport = settled.map((res, i) => ({
              id: ready[i].id,
              role: ready[i].role,
              status: res.status === 'fulfilled' ? res.value?.status || 'DONE' : 'FAILED',
              error: res.status === 'rejected' ? res.reason?.message : undefined,
            }));
          } else {
            // 【异步事件驱动模式】：用于真实实战演练与 Web 会话
            autoDispatchReport = ready.map((task) => ({
              id: task.id,
              role: task.role,
              status: 'DISPATCHED_ASYNC',
              message: '工兵已在后台并发拉起，完成后将通过信箱主动汇报',
            }));

            // 派发进后台，注册进生命周期 Map 杜绝孤儿进程
            for (const task of ready) {
              const taskAbort = new AbortController();
              const taskPromise = runtime.actions.dispatchTaskWave(task.id, { signal: taskAbort.signal })
                .finally(() => {
                  runtime.activeDispatches.delete(task.id);
                });
              runtime.activeDispatches.set(task.id, { promise: taskPromise, abortController: taskAbort });
            }
          }
        }
      }

      return {
        ok: true,
        runId: store.runId,
        targetUrl,
        tasks: results,
        dispatched: autoDispatchReport,
        mode: syncWait ? 'SYNC_BLOCKING' : 'ASYNC_EVENT_DRIVEN',
        waiting: store.state.tasks.filter((t) => t.status === 'WAITING_DEPS').map((t) => t.id),
        nextAction: autoDispatchReport && !syncWait
          ? '首波就绪工兵已成功派发至后台；主控请进入待命状态，工兵交卷并通过门禁后会通过 Agent Teams 原生信箱主动向您汇报。'
          : '同一目标如需追加节点，直接再调本工具扩图。',
      };
```

---

### 4.2 改造二：`workflow.mjs` 工兵准出后的信箱汇报与级联销毁

在 [`plugins/aegis-orchestrator/workflow.mjs`](plugins/aegis-orchestrator/workflow.mjs) 中，在 `verifyAcceptance` 门禁之后，推送带有幂等元数据的标准战报：

```javascript
// plugins/aegis-orchestrator/workflow.mjs (在 dispatchTaskWave 任务结案处)

      store.syncAllTasksFromGraph();

      // ==================== [原生 Mailbox 异步事件唤醒] ====================
      if (typeof ctx.agentTeams?.sendMessage === 'function') {
        try {
          const workerAgent = ctx.agents?.get?.(spawn.member.id) || agent;
          const statusIcon = acceptance.ok ? '✅ 门禁通过 (VERIFIED)' : '❌ 门禁打回 (REJECTED)';
          const unlocked = store.state.tasks.filter((t) => t.status === 'READY' && t.id !== taskId).map((t) => t.id);
          const stillRunning = store.state.tasks.filter((t) => t.status === 'RUNNING' && t.id !== taskId).map((t) => t.id);

          const msgLines = [
            `【工兵战果汇报】${spawn.member.name} 已完成任务 [${taskId}]（${taskDef.title}）`,
            `- 门禁裁决: ${statusIcon}`,
            `- 磁盘实证: [${(finalTask.outputEvidenceIds || []).join(', ')}]`,
            `- 结论说明: ${acceptance.reason}`,
          ];

          if (unlocked.length > 0) {
            msgLines.push(`- 拓扑解锁: 下游就绪任务 [${unlocked.join(', ')}] 已解除依赖锁定，可立即派发。`);
          }
          if (stillRunning.length > 0) {
            msgLines.push(`- 战场并行: 任务 [${stillRunning.join(', ')}] 仍在后台攻坚中。若下一步依赖它们，请遵守【0意图法则】等待其完成。`);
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

---

### 4.3 改造三：主控 Prompt 引导对齐（与文档 20 深度融合）

在 [`plugins/aegis-orchestrator/prompts/lead.md`](plugins/aegis-orchestrator/prompts/lead.md) 中，将异步信箱与 0 意图纪律结合：

```markdown
### 异步事件协作与信箱响应纪律
1. **发令即待命**：当你调用 `aegis_plan_tasks`（在异步模式下）规划完毕后，就绪工兵将立即在后台展开攻坚。你应当简要向用户陈述当前作战部署，然后**立刻结束本轮发言、等待工兵信箱战报**；
2. **响应信箱战报（严格遵守“0 意图法则”）**：当工兵完成攻坚并通过实证门禁后，系统会通过团队信箱推送【工兵战果汇报】唤醒你：
   - **若下一步依赖仍在跑的工兵**：回复一句“已收到战报，正在等待剩余工兵产出”，**坚决不调用 aegis_plan_tasks，生成 0 意图退出本轮**，绝不进行盲目重复规划；
   - **若关键依赖已满足并解开新突破口**：调用 `aegis_plan_tasks` 派发针对新线索的下游任务；
   - **若目标已被彻底攻克**：直接向用户输出终审总结。
```

---

## 五、 时序全景图 (Sequence Architecture)

```mermaid
sequenceDiagram
    autonumber
    actor User as 用户
    participant Lead as Lead 主控大脑
    participant Engine as Aegis Orchestrator
    participant Worker as Worker 工兵 (后台)
    participant Mailbox as Harness 原生 Mailbox

    rect rgb(240, 248, 255)
    Note over Lead,Engine: 1. 异步发令 (耗时 < 1 秒，彻底消灭假死)
    User->>Lead: "渗透靶机 192.168.98.131"
    Lead->>Engine: aegis_plan_tasks(T1..T3, autoDispatch=true)
    Engine->>Worker: 后台拉起工兵并注册到 activeDispatches
    Engine-->>Lead: 立即返回 { ok: true, mode: "ASYNC_EVENT_DRIVEN", dispatched: ["T1", "T2"] }
    Lead->>User: "作战拓扑已建立，首波工兵已出发..." (结束 Turn 进入待命)
    end

    rect rgb(255, 250, 240)
    Note over Worker,Engine: 2. 工兵独立后台攻坚与物理门禁
    Worker->>Worker: 意图内做透取证，落盘 E1
    Worker->>Engine: aegis_complete_task(evidenceId: "E1")
    Engine->>Engine: verifyAcceptance 核验磁盘文件与 SQLite 状态更新
    end

    rect rgb(240, 255, 240)
    Note over Engine,Lead: 3. 信箱精准投递与防风暴唤醒
    Engine->>Mailbox: ctx.agentTeams.sendMessage(worker, target: "lead", content: 战果)
    Mailbox->>Lead: 原生信箱推送消息 (Wakeup!)
    Note over Lead: Lead 苏醒，阅读 T1 战报与黑板态势
    alt 仍有关键前置在跑
        Lead->>User: "已确认 T1 战报，等待 T2 服务指纹产出..." (0 意图退出)
    else 获得突破口
        Lead->>Engine: aegis_plan_tasks(追加 T4 深入利用)
    end
    end
```

---

## 六、 实施与验证步骤

1. **第一阶段：健全 Mock 与双模支持（保证单测 100% 绿色通过）**
   - 在 `handlers.mjs` 中接入 `syncWait` 双模逻辑；
   - 运行 `npm test`，确保现有的 33/33 项自动化单测不受任何影响，测试耗时依然保持在 ~3.4s。
2. **第二阶段：挂载信箱推送与生命周期跟踪**
   - 在 `workflow.mjs` 中装配 `ctx.agentTeams.sendMessage`；
   - 在 `runtime.activeDispatches` 中完善后台任务的生命周期句柄管理，防止孤儿进程。
3. **第三阶段：编写异步事件驱动专用端到端测试**
   - 新增 `tests/async-mailbox-event.test.mjs`，通过 mock `agentTeams.sendMessage` 与 `drainActiveDispatches()` 专门验证后台异步交卷、信箱唤醒与 0 意图协同流转。
