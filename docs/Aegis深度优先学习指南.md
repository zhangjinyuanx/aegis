# Aegis 深度优先学习指南：垂直穿刺单条命令的物理旅程

> **写在前面**：  
> 不要尝试把整个仓库每个文件从头读到尾。Multi-Agent 系统的精髓不在于胶水代码有多繁杂，而在于**“数据与状态是如何流转的”**。  
> 本指南采用**深度优先（DFS / 垂直穿刺）**模式，带你完整追踪一条极其具体的指令：  
> **工兵执行 `curl http://192.168.98.129/`，如何从 Lead 的大脑，一路穿透到磁盘日志，最终闭环投射回黑板。**

---

## 目录与穿刺路线图

```mermaid
flowchart TD
    Node1["1. 思考与规划<br/>(Lead Prompt & tools/handlers.mjs)"] -->|调用 aegis_plan_tasks| Node2["2. 拓扑与入库<br/>(db.mjs: tasks 表)"]
    Node2 -->|状态就绪 READY| Node3["3. 派发与拉起<br/>(workflow.mjs: dispatchTaskWave)"]
    Node3 -->|spawnTeammate 工兵| Node4["4. 执行与隐蔽抓取<br/>(index.mjs: Tool Hook)"]
    Node4 -->|落盘 E#.log| Node5["5. 交付与门禁断言<br/>(gates.mjs & tools/handlers.mjs)"]
    Node5 -->|标记 DONE| Node6["6. 投射与态势更新<br/>(db.mjs: projectBlackboard)"]
```

---

## 阶段一：思考与规划（LLM 决策层）

### 1.1 灵魂规则
- 打开文件：[`plugins/aegis-orchestrator/prompts/lead.md`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/prompts/lead.md)
- **看什么**：
  - 找到 `【任务严格原子化细分与极速收敛 (Strict Atomic Intent)】`。
  - Lead 是战略脑，负责看战场全局。但它**不能亲自跑 bash**，也不能打包派发大任务。
  - 它必须调用工具：`aegis_plan_tasks`，把任务切碎成单一实体（例如：T1 探测根路径响应）。

### 1.2 规划落点
- 打开文件：[`plugins/aegis-orchestrator/tools/handlers.mjs`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/tools/handlers.mjs#L18-L60)
- **看什么**：
  - 搜索 `export function aegis_plan_tasks`。
  - 看它接收的参数：`tasks` 数组（包含 `id: "T1"`, `title`, `role: "worker"`, `guidance` 战术指引, `dependsOn` 前置依赖）。
  - 看它是如何调用 `store.addTask()` / `graphDB.insertTask()` 写入数据库的。

---

## 阶段二：拓扑与入库（数据底座）

### 2.1 数据库真相：单表结构
- 打开文件：[`src/state/db.mjs`](file:///home/jinyuan/aegis/src/state/db.mjs#L26-L100)
- **看什么**：
  - 找到 `initSchema()` 方法，注意看 `tasks` 这张表：
    ```sql
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,           -- 例如 "T1"
      title TEXT NOT NULL,          -- 任务标题
      role TEXT NOT NULL,           -- "worker"
      guidance TEXT DEFAULT '',     -- Lead 给的具体战术指导
      status TEXT NOT NULL,         -- 核心状态机: PENDING -> READY -> RUNNING -> DONE
      depends_on_json TEXT,         -- 依赖的前置任务，如 '[]' 或 '["T1"]'
      evidence_ids_json TEXT        -- 产出的物理证据列表，如 '["E1"]'
    )
    ```
  - **核心启发**：Aegis 的任务 DAG 拓扑根本不需要昂贵庞大的图数据库，SQLite 存 JSON 数组就能实现最稳健的拓扑调度！

### 2.2 状态判定：谁可以跑？
- 浏览 [`src/state/db.mjs`](file:///home/jinyuan/aegis/src/state/db.mjs#L140-L165) 的 `getReadyTasks()`：
  - 如果一个任务没有依赖（`dependsOn: []`），或者它的所有前置任务状态已经是 `'DONE'` / `'VERIFIED'`，它就自动进入 `READY` 状态，可以被调度器抓取。

---

## 阶段三：派发与拉起（生命周期中枢）

### 3.1 派发心脏：`dispatchTaskWave`
- 打开文件：[`plugins/aegis-orchestrator/workflow.mjs`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/workflow.mjs#L18-L80)
- **看什么**：
  1. 读取前置证据：`for (const depId of taskDef.dependsOn)`，把上游任务打出来的证据路径，打包送给工兵。
  2. 组装工兵的独立上下文（System Prompt + 任务卡片 + 技能手册索引）。

### 3.2 实例化工兵进程：`spawnTeammate`
- 翻到 [`workflow.mjs`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/workflow.mjs#L133-L157)：
  ```javascript
  spawn = await driver.spawnTeammate(lead, {
    name: `worker-t1`,
    description: taskDef.title,
    prompt: [{ type: 'text', text: workerPromptText }],
    context: 'fresh' // 关键！全新独立上下文，不受其他工兵污染
  });
  ```
  - 任务状态在这一刻更新为 `RUNNING`。

---

## 阶段四：执行与隐蔽抓取（物理证据拦截）

这是 Aegis 最精妙的机制：**智能体在普通终端里敲命令，系统是如何做到不被骗、且自动给它编号落盘的？**

### 4.1 证据拦截器
- 打开文件：[`plugins/aegis-orchestrator/index.mjs`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/index.mjs#L310-L440)
- **看什么**：
  - 搜索 `自动拦截工具回显并记录为物理证据`。
  - 它是 Harness 插件通过 `ctx.before('tool-call/execute', ...)` 注入的 Tool Hook。当工兵调用 `bash` 时：
    1. 真实子进程在宿主系统执行 `curl http://192.168.98.129/`；
    2. 工具执行完后，拦截器拿到原始命令与 stdout/stderr；
    3. 调用 `store.addEvidence(...)`，把完整回显原汁原味写进磁盘：  
       `runs/<runId>/evidence/E1-bash.log`；
    4. 在工兵的终端回显末尾，追加一行系统水印：  
       `\n\n[Aegis 实证库: 已自动收录为证据 E1]`。
  - **核心启发**：工兵不需要自己写脚本 `> log.txt` 重定向，系统全自动完成了真实物理取证。

---

## 阶段五：交付与门禁断言（防幻觉门禁）

### 5.1 工兵提交战果
- 工兵看到自己的终端输出了 `[Aegis 实证库: 已自动收录为证据 E1]`，根据规则（[`prompts/roles/worker.md`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/prompts/roles/worker.md)），它调用：
  ```json
  aegis_complete_task({
    "taskId": "T1",
    "evidenceId": "E1",
    "explanation": "成功探测目标，确认 HTTP 200，页面包含混淆脚本"
  })
  ```
- 该工具的处理函数在 [`plugins/aegis-orchestrator/tools/handlers.mjs`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/tools/handlers.mjs#L140-L240)。

### 5.2 准出门禁绝不允许作弊
- 打开文件：[`src/core/gates.mjs`](file:///home/jinyuan/aegis/src/core/gates.mjs#L89-L151)
- **看什么**：
  - 找到 `verifyAcceptance(store, taskId, options)`：
    1. **实质性操作核验**：检查当前任务的 `task.outputEvidenceIds`。如果工兵一行命令都没敲过（`producedIds.length === 0`），口头声称完成，**直接判 REJECT 打回**！
    2. **证据自动纠偏与绑定**：工兵调 `aegis_complete_task` 时无论是否胡乱填写 `evidenceId`（例如乱写 E999），在 [`tools/handlers.mjs`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/tools/handlers.mjs#L245-L255) 中都会被自动纠偏为该任务真实产出的最新有效证据，再交由 `verifyAcceptance` 盖戳放行。
    3. **状态翻转与解锁**：准出通过后将任务翻转为 `VERIFIED`，并调用 `unlockReadyTasks` 自动解算下游依赖任务。

---

## 阶段六：投射与态势更新（黑板投影）

### 6.1 状态落盘
- 门禁通过后，[`src/state/db.mjs`](file:///home/jinyuan/aegis/src/state/db.mjs) 将 T1 状态更新为 `DONE`，并将 `E1` 记入 `evidence_ids_json`。

### 6.2 投射为 Markdown 全景图
- 翻到 [`src/state/db.mjs`](file:///home/jinyuan/aegis/src/state/db.mjs#L300-L380) 的 `projectBlackboard()`：
  - 它执行一条 SQL，把当前所有：
    - 任务状态（哪些 DONE，哪些 READY）；
    - 捕获的资产资产面（端口、URL）；
    - 凭据（账号、Token）；
    - 物理证据清单（E1, E2...）；
  - 格式化渲染为一个纯文本文件：`runs/<runId>/blackboard.md`。
- **闭环完成**：Lead Agent 在下一次唤醒时，一睁眼读到的就是这份 `blackboard.md`。它发现 T1 搞定了，并且发现了混淆 JS，于是接着规划 T2！

---

## 学习总结与思考题

当你把这 6 个步骤走完一遍，你就彻底打通了 Aegis 的任督二脉。现在你可以带着这个模型去思考以下问题：

1. **为什么工兵会报 `tool call aborted`？**  
   *答案位置*：看 `workflow.mjs` 第 161~170 行。工兵还在跑 `binwalk`，外部的 `Promise.race` 定时器时间先到了，直接掐死了子进程。
2. **ARTEX 是怎么解决这个问题的？**  
   *答案位置*：看 `references/ARTEX/agent/worker.go` 第 392 行。ARTEX 不在命令执行中途强行中断，而是在轮次结束（Turn Boundary）去检查时间；超时后隐藏 `Bash`，只允许调用提交工具落盘。
3. **为什么黑板会内容空泛？**  
   *答案位置*：如果任务粒度太粗（一个任务打包了 5 个动作），工兵中途被掐死，就永远走不到阶段五的 `aegis_complete_task`，导致状态无法落盘。

**下一步建议**：  
直接对照本指南中的文件路径，用 VS Code 依次把这 6 个关节的代码翻阅一遍，你的架构感觉就会彻底通透！

