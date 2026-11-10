# 工兵角色复用池（Worker Pool）架构实施设计报告

> **编制状态**：架构方案设计报告  
> **核心目标**：彻底解决当前“一个任务创建一个新智能体导致累积花名册爆炸（`Team member limit reached`）”的弊端，建立高内聚、常驻复用、动态抢占的 **Worker Pool（工兵池）**。

---

## 一、 为什么必须要做“工兵复用池”？

### 1.1 现状与痛点对比

| 维度 | 现状（一次性工兵模式） | 工兵池模式（Worker Pool） |
| :--- | :--- | :--- |
| **实例生命周期** | **T1 创建工兵-1 -> 运行 -> 退出死亡（但花名册仍占位）**<br>T9 创建工兵-9... 直到打爆 Team 上限。 | **启动时创建固定 N 个 Worker（如 worker-1..worker-4）**<br>工兵跑完 T1 后不析构，清空会话直接认领 T5。 |
| **资源开销** | 内存与进程数随任务线性递增，几百个历史会话挤占系统句柄与 SQLite 存储。 | 常驻进程数恒定（固定 $N$ 个并发槽位），内存与句柄完全受控。 |
| **框架兼容性** | 极度依赖 Harness 的 `maxMembers` 大小；稍有不慎即死锁。 | 花名册成员数永远等于 $N+1$（1个 Lead + $N$个 Worker），永远不可能触碰 `TEAM_MEMBER_LIMIT`。 |
| **状态清晰度** | 历史残留大量 `inactive` 状态的僵尸成员，难以排查正在活跃的工作者。 | 随时可见 $N$ 个 Worker 当前是 `IDLE`（闲置）还是 `BUSY(taskId)`（攻坚中）。 |

---

## 二、 核心架构设计

```mermaid
flowchart TD
    subgraph Lead_Brain["决策层 (Lead Agent)"]
        Lead["Lead 战略规划大脑"] -->|aegis_plan_tasks| GraphDB["SQLite 任务拓扑图 (graph.db)"]
    end

    subgraph Scheduler["调度中枢 (Aegis Workflow Scheduler)"]
        GraphDB -->|监听就绪任务 READY| TaskQueue["就绪任务队列 (Task Queue: T1, T2...)"]
        TaskQueue --> Dispatcher["波次分配器 (Wave Dispatcher)"]
        Dispatcher -->|检查 Slot 状态| PoolController["工兵池控制器 (Worker Pool Controller)"]
    end

    subgraph Worker_Pool["常驻工兵池 (固定 4~8 个 Slot)"]
        PoolController -->|分配 T1| Slot1["Worker-1 (BUSY: T1)"]
        PoolController -->|分配 T2| Slot2["Worker-2 (BUSY: T2)"]
        PoolController -->|分配 T3| Slot3["Worker-3 (IDLE 待命)"]
        PoolController -->|分配 T4| Slot4["Worker-4 (IDLE 待命)"]
    end

    Slot1 -->|aegis_complete_task| Gate["准出门禁 (gates.mjs)"]
    Gate -->|标记 T1 DONE| GraphDB
    Slot1 -.->|报告空闲, 释放槽位| PoolController
```

---

## 三、 具体实施方案（精确到代码模块）

### 3.1 模块职责与状态转移

工兵池由三个关键状态驱动：
- `IDLE`：当前工兵已完成上一个任务，处于空闲待命状态，可以立即承接新意图；
- `BUSY(taskId)`：当前工兵正在执行指定任务的取证动作；
- `SETTLING(taskId)`：任务软超时或收尾中，正在将证据刷盘回写。

### 3.2 关键代码改造细节

#### 步骤 1：在系统启动时预热工兵池（`workflow.mjs`）
不再随任务动态 `spawnTeammate`，而是在第一次调度前，**一次性预创建固定数量（如 4 个）的具名通用工兵**：

```javascript
// plugins/aegis-orchestrator/workflow.mjs
const WORKER_POOL_SIZE = 4; // 常驻工兵槽位数

async function ensureWorkerPool(driver, lead) {
  runtime.workerPool ??= new Map();
  // 只在启动时初始化一次 worker-1 .. worker-4
  for (let i = 1; i <= WORKER_POOL_SIZE; i++) {
    const workerName = `worker-${i}`;
    if (!runtime.workerPool.has(workerName)) {
      const spawn = await driver.spawnTeammate(lead, {
        name: workerName,
        description: `Aegis 通用战术执行工兵 #${i}`,
        prompt: [{ type: 'text', text: '你是 Aegis 常驻战术工兵，待命中。' }],
        context: 'fresh',
        provider: 'spawn',
      });
      runtime.workerPool.set(workerName, {
        name: workerName,
        agentId: spawn.member.id,
        status: 'IDLE',
        currentTaskId: null,
      });
    }
  }
}
```

#### 步骤 2：基于空闲 Slot 的任务分发循环
当有任务变为 `READY` 时，调度器寻找当前 `IDLE` 的 Worker 派发：

```javascript
async function dispatchReadyTasks() {
  const readyTasks = store.graphDB.getReadyTasks(); // 从 SQLite 中取出所有 READY 任务
  
  for (const task of readyTasks) {
    // 寻找一个空闲的 worker slot
    const freeWorker = [...runtime.workerPool.values()].find(w => w.status === 'IDLE');
    if (!freeWorker) {
      // 当前所有 slot 都在忙，停止派发，等待任何一个 worker 完成唤醒
      break;
    }
    
    // 锁定 slot 并激活工兵
    freeWorker.status = 'BUSY';
    freeWorker.currentTaskId = task.id;
    store.updateTask(task.id, { status: 'RUNNING', assignedWorker: freeWorker.name });
    
    // 构造单意图提示词并通过 followup 激活工兵
    const workerAgent = ctx.agents.get(freeWorker.agentId);
    workerAgent.followup(createTaskPrompt(task));
  }
}
```

#### 步骤 3：工兵交付与槽位释放（闭环）
当某个工兵调用 `aegis_complete_task` 且门禁校验通过后：

```javascript
// tools/handlers.mjs -> aegis_complete_task 内部
if (acc.ok) {
  // 1. 任务落盘为 VERIFIED
  store.updateTask(taskId, { status: 'VERIFIED' });
  
  // 2. 释放工兵池槽位
  const workerSlot = [...runtime.workerPool.values()].find(w => w.currentTaskId === taskId);
  if (workerSlot) {
    workerSlot.status = 'IDLE';
    workerSlot.currentTaskId = null;
    console.log(`[Worker Pool] 槽位 ${workerSlot.name} 已释放，准备接收新任务`);
  }
  
  // 3. 递归触发下一轮任务拉取（自动驱动后续 READY 任务！）
  await actions.dispatchReadyTasks();
}
```

---

## 四、 实施收益评估

1. **彻底根除 `TEAM_MEMBER_LIMIT`**：
   - 整个 Team 花名册永远只有 5 个人（1 个 Lead + 4 个 Worker）；
   - 无论是一场靶场需要打 10 个任务、50 个任务还是 200 个任务，**永远不会触碰任何成员数量上限**。
2. **极大降低系统并发开销**：
   - 严格控制物理并发度（上限固定为 4~8 个进程/终端会话）；
   - 彻底消除了旧方案中“每个任务创建一个孤儿智能体”带来的内存泄漏与垃圾回收压力。
3. **与 ARTEX 工业级规范完全对齐**：
   - 实现了“意图流转”与“执行容器”的解耦，演变为真正成熟的现代 Multi-Agent 架构。

