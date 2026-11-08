# 临时实施计划：动态派发、Prompt确定性组装与 Lead 提示词重构

> **文档标识**：`临时实施设计文档/02-临时实施计划-动态派发与Prompt组装改造.md`  
> **编制日期**：2026-11-08  
> **对标规范**：ARTEX 动态前沿模型 (Dynamic Frontier) / DeepSeek Harness Scoped Teams / AGENTS.md

---

## 一、计划目标与实施范围

### 1.1 核心目标
1. **消除冗余的两步式发令枪**：打破“主 Agent 先建图、再调 dispatch 发号施令”的虚妄拟人化设计。主 Agent 负责战略规划（建图/增量扩图），调度引擎在收到拓扑后**自动毫秒级并发下发当前就绪波次（READY Tasks）**，彻底根除规划完即假死（Dead Lead Stall）的顽疾。
2. **践行动态前沿推进（Dynamic Frontier）**：
   - 开局不瞎画宏观大饼，主 Agent 规划第一批（2~3 个并行的勘测侦察前沿）；
   - 调度器全并发推进第一批；
   - 第一批实证落地后，系统携带真实端点与钥匙唤醒主 Agent，主 Agent 基于客观事实增量追加第二批攻坚任务。
3. **三段式 Prompt 确定性装配落地**：
   - 基于 SQLite 唯一键 `taskId`，杜绝次序错位；
   - 调度器确定性提取上游 `[E#]` 物理文件路径与黑板凭据池；
   - 深度融合主 Agent 的战术指引（`guidance`）。
4. **Lead 系统提示词（`lead.md`）同步进化**：
   - 剔除“必须调用 dispatch 工具”的陈旧规约；
   - 植入“前沿侦察 -> 增量扩图 -> 终审收敛”的现代作战思维。

---

## 二、详细技术改造要点

### 2.1 调度引擎改造（`workflow.mjs` & `handlers.mjs`）
- **自动触发首波派发**：
  - 在 `aegis_plan_tasks` 成功写入 SQLite 并解算出就绪节点后，**直接在底层触发首波并发派发**，或通过非阻塞方式把任务送入执行队列；
  - 返回值直接包含已出动工兵状态，主 Agent 无需再耗费一轮 LLM 调用去喊 `dispatch`。
- **保留显式定向单发接口 (`aegis_dispatch_task`)**：
  - 供主 Agent 在需要特殊干预或单独追加即时指引时调用。
- **事件驱动唤醒（非阻塞与看门狗）**：
  - 当前波次工兵全部闭环（或触发软超时看门狗）后，自动向主 Agent 汇报战果，唤醒主 Agent 进入下一轮思考。

### 2.2 Prompt 动态装配（三段式模型）
```
┌─────────────────────────────────────────────────────────────┐
│ 1. 通用基座 (roles/worker.md)                                │
│    - 3~6 轮收敛、[E#] 铁案准出、skills/ 索引                 │
├─────────────────────────────────────────────────────────────┤
│ 2. 主控原子意图与特别指引 (Lead Intent & Guidance)            │
│    - taskDef.title (原子目标)                               │
│    - taskDef.guidance (主 Agent 规划时的战术提示)            │
│    - extraGuidance (若有即时指令)                           │
├─────────────────────────────────────────────────────────────┤
│ 3. 确定性物理实证与钥匙包 (Deterministic Packet)             │
│    - 依赖前序任务已闭环的 E# 文件物理路径与摘要             │
│    - SQLite 凭据库已沉淀的有效 Token / 账号密码             │
│    - 全局战场态势黑板快照 (blackboard.md)                   │
└─────────────────────────────────────────────────────────────┘
```

### 2.3 主控提示词（`lead.md`）重构要点
- **删除**：*“第二步必须调用 aegis_dispatch_ready...”*、*“未调用派发禁止产出任何结论”* 等发令枪教条；
- **新增作战模式指南**：
  1. **开局立足前沿，切忌凭空臆想**：第一波仅规划 2~3 个平行的勘测/侦察任务（如 Web 爬取、服务探测、日志审计），不要提前臆测不存在的漏洞；
  2. **依托实证增量扩图 (Incremental Expansion)**：首轮勘测工兵提交 `[E#]` 后，阅读更新后的黑板，若发现具体漏洞端点（如 `/api/orders`），再次调用 `aegis_plan_tasks` 追加针对该端点的攻坚节点（T3, T4）；
  3. **善用 `guidance` 赋予战术灵魂**：每个任务明确写清关注的参数、可能的绕过手法，给工兵精准指示；
  4. **终局闭环**：收到所有实证核验完成通知后，综合 F# 与 E# 产出终审报告。

---

## 三、文件改造清单与影响面

| 文件路径 | 变更类型 | 改造具体内容 |
|---|---|---|
| [`plugins/aegis-orchestrator/prompts/lead.md`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/prompts/lead.md) | **提示词重构** | 废除 dispatch 两步式规约，改为“前沿侦察 -> 实证反馈 -> 增量扩图”指引，强调原子意图与 `guidance` 注入。 |
| [`plugins/aegis-orchestrator/tools/handlers.mjs`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/tools/handlers.mjs) | **逻辑增强** | 1. `aegis_plan_tasks` 接收 `guidance`；<br/>2. `aegis_plan_tasks` 增加 `autoDispatch: true` 选项（默认启用），建图后直接并发推进就绪节点；<br/>3. `aegis_dispatch_task` 与 `aegis_dispatch_ready` 继续作为精细控制接口保留。 |
| [`plugins/aegis-orchestrator/workflow.mjs`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/workflow.mjs) | **组装与调度** | 1. `dispatchTaskWave` 完整实现三段式组装（基座 + 主控指引 + E# 路径 + 凭据包 + Skills 索引）；<br/>2. 强化并发派发时对同 Wave 任务的并行拉起。 |
| [`plugins/aegis-orchestrator/tools/definitions.mjs`](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/tools/definitions.mjs) | **接口规范** | 更新 `aegis_plan_tasks` 与 `aegis_dispatch_task` 的 schema 描述。 |
| [`src/state/store.mjs`](file:///home/jinyuan/aegis/src/state/store.mjs) & [`src/state/db.mjs`](file:///home/jinyuan/aegis/src/state/db.mjs) | **状态存储** | 确保任务节点对象的 `guidance` 字段在 SQLite 与内存状态中完整持久化。 |
| [`tests/targeted-dispatch.test.mjs`](file:///home/jinyuan/aegis/tests/targeted-dispatch.test.mjs) | **测试固化** | 覆盖单发、依赖拦截、指引注入、物理路径装配的断言。 |

---

## 四、分阶段实施步骤 (Execution Phases)

```mermaid
flowchart LR
    P1["Phase 1: 提示词重构<br/>(lead.md)"] --> P2["Phase 2: 存储与装配<br/>(workflow & store)"]
    P2 --> P3["Phase 3: 调度联动<br/>(handlers auto-dispatch)"]
    P3 --> P4["Phase 4: 全量回归<br/>(npm test & smoke)"]
```

### Phase 1：重构 `lead.md` 战术主脑提示词
- 彻底剔除必须调用 `aegis_dispatch_ready` 的教条规则；
- 写入“前沿探测 -> 依据新实证增量扩图 -> 终审报告”的规范；
- 示例更新为纯粹的通用原子任务，严格要求填写 `guidance`。

### Phase 2：完善存储与 Prompt 三段式动态组装
- 确保 `store.upsertTask` 与 `graphDB.upsertTask` 完整保留 `guidance`；
- 在 `dispatchTaskWave` 中格式化输出：
  - `## 主控特别战术指引 (Lead Tactical Guidance)`
  - `## 前置依赖任务已核验实证 (Upstream Evidence Files)`
  - `## 当前可用横向移动凭据库 (Captured Credentials)`

### Phase 3：联动 `aegis_plan_tasks` 自动驱动就绪波次
- 在 `aegis_plan_tasks` 执行完图注册与依赖解算后，若存在 `READY` 任务且运行环境可用，直接调用 `dispatchTaskWave` 并发推进第一波；
- 返回给 Lead 的结果直接体现各工兵的执行状态，减少无谓的轮次交互。

### Phase 4：自动化回归与全链路测试
- 运行 `bash -c 'source scripts/runtime.sh && node --test tests/*.test.mjs'`，确保 28 项已有测试 100% 通过；
- 运行定向测试验证 `guidance` 与真实 E# 路径在工兵启动时被正确提取。

---

## 五、验收标准 (Definition of Done)

1. **Prompt 真实注入验收**：工兵子智能体启动时的首条消息中，必须 100% 包含：
   - 主 Agent 的任务意图与 `guidance`；
   - 上游依赖任务的真实物理文件路径（如 `runs/.../evidence/E1-xxx.json`）；
   - 当前捕获到的真实 Token 或密码。
2. **防死锁与防假死验收**：
   - Lead 调用 `aegis_plan_tasks` 后，不再需要空转一轮调 dispatch，首波就绪工兵自动入轨攻坚；
   - 依赖未满足的任务严禁抢跑。
3. **测试通过率**：
   - 全量测试套件 `npm test` 保持 28/28 通过，无任何回归故障。

