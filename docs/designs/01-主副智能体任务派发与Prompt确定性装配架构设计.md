# 主副智能体任务派发与 Prompt 确定性装配架构设计

> **文件路径**：`临时实施设计文档/01-主副智能体任务派发与Prompt确定性装配架构设计.md`  
> **状态**：方案设计 / 评审中  
> **日期**：2026-11-08  
> **对标规范**：ARTEX Strategic Planner / DeepSeek Harness Scoped Agent Teams

---

## 一、背景与历史演进分析

### 1.1 历史机制痛点与演进阶段

在 Aegis 的多智能体协作探索中，主 Agent 与子 Agent 之间的协同经历过三个阶段：

| 演进阶段 | 架构特征 | 实际运行问题（Failure Modes） |
|---|---|---|
| **阶段 1：早期 Pi 独立控制台** | 主 Agent 拥有子 Agent 派发工具，需在参数中手写子 Agent 的全部提示词与上下文。 | **单兵绕过（Bypass）**：主 Agent 在长会话中极度排斥反复调用工具创建子 Agent，倾向于自己用执行工具一打到底；即使派发，也经常遗漏前序证据路径或出现格式错误。 |
| **阶段 2：初版 DeepSeek Harness** | 聊天模式下未向主 Agent 暴露派发机制，本地演练脚本写死 T1~T4 的宏观流程。 | **两套逻辑割裂**：聊天会话中无法派兵，双图数据为空；演练脚本虽然派兵，但任务完全由代码写死，主 Agent 的自主规划被架空。 |
| **阶段 3：当前 SQLite 双图与通用工兵** | 主 Agent 通过 `aegis_plan_tasks` 声明拓扑并沉淀入 SQLite；调度器动态拉起通用 `worker`。 | **关键待闭环机制**：如何确保主 Agent 想要派发的任务能够精确与工具填装的上下文匹配？主 Agent 自己的战术指引如何与工具提取的物理证据无缝融合？ |

### 1.2 为什么“纯靠主 Agent 手写”与“纯靠数组次序”都会崩溃？

1. **绝对不能纯靠数组或执行次序（Order-based）**：
   - 安全取证与渗透任务往往包含多个并行分支（例如一边进行 Web 端点枚举，一边进行后台日志审计）；
   - 并行任务的完成时间具有随机性，一旦依赖数组顺序（Index 0, Index 1），只要一个任务重试或延迟完成，整个上下游证据链就会错位（把扫描报告填给做日志分析的工兵）。
   - **唯一正解**：必须采用**显式全局唯一键（Task ID）**作为物理主键进行精准绑定。

2. **绝对不能纯靠主 Agent（LLM）手写全部 Prompt**：
   - 真实渗透中，上游产生的文件路径通常形如 `runs/20261108-102520-aegis/evidence/E1-aegis_http_inspect.json`，提取到的 Token 常常是 32 位高熵乱码。
   - LLM 在长上下文中记忆、转述这种字符串的准确率是概率性的，一旦漏掉一个下划线或打错一个字母，下游工兵执行 `curl` 或 `cat` 就会直接报 404 / 文件不存在。
   - 机器（SQLite + 文件系统）读取物理路径的准确率是 **100% 确定性的**。

---

## 二、核心架构：基于 Task ID 的精准因果绑定

为确保“**主 Agent 派发意图**”与“**系统填装上下文**”严格一致，建立基于唯一主键的因果绑定协议。

```
 ┌────────────────────────────────────────────────────────────────────────┐
 │                      主 Agent (Lead Planner)                           │
 │                                                                        │
 │  1. 规划阶段:                                                           │
 │     调用 aegis_plan_tasks 输出拓扑，声明显式 taskId 与因果 dependsOn      │
 │                                                                        │
 │  2. 派发阶段 (支持两种确定性通道):                                         │
 │     通道 A (显式单任务指定): aegis_dispatch_task({ taskId: "T2", ... }) │
 │     通道 B (就绪队列批派发): aegis_dispatch_ready({ maxTasks: 2 })      │
 └───────────────────────────────────┬────────────────────────────────────┘
                                     │ 严格按 taskId 查询与解算
                                     ▼
 ┌────────────────────────────────────────────────────────────────────────┐
 │                   SQLite 双图存储底座 (graph.db)                        │
 │                                                                        │
 │  • tasks 表 (PRIMARY KEY: id)                                          │
 │    - id: "T2"                                                          │
 │    - title: "验证 /api/orders/2001 越权访问"                            │
 │    - guidance: "主 Agent 附加的特别排查提示"                            │
 │    - status: "READY" (当且仅当所有 blocked_by 状态均为 DONE)             │
 │                                                                        │
 │  • task_dependencies 表                                                │
 │    - task_id: "T2", blocked_by: "T1"                                   │
 │                                                                        │
 │  • evidence 表 (记录来源任务与物理路径)                                   │
 │    - id: "E1", source_task_id: "T1", file_path: "runs/.../E1.json"     │
 └───────────────────────────────────┬────────────────────────────────────┘
                                     │ 依据 task.id 与 dependsOn 精准装配
                                     ▼
 ┌────────────────────────────────────────────────────────────────────────┐
 │                调度装配引擎 (workflow.mjs: dispatchTaskWave)            │
 │                                                                        │
 │  装配第 1 层: System Prompt (worker.md 铁律、3~6 轮收敛、skills 指南)     │
 │  装配第 2 层: Target Intent & Lead Guidance (主 Agent 的战略目标与指引) │
 │  装配第 3 层: Upstream Evidence & Keys (工具抓取的真 E# 路径与凭据池)    │
 └───────────────────────────────────┬────────────────────────────────────┘
                                     │ Harness spawnTeammate
                                     ▼
 ┌────────────────────────────────────────────────────────────────────────┐
 │                      通用工兵 (Worker: worker-t2)                       │
 │      拥有明确的编号、明确的意图、主控专有指引与 100% 准确的物理文件路径      │
 └────────────────────────────────────────────────────────────────────────┘
```

---

## 三、三层 Prompt 动态装配融合模型

工兵会话启动时，Prompt 严格划分为三层，主控的自主指引与工具的物理实证在此无缝合并：

### 3.1 第一层：系统级通用基座 (System Prompt)
- **负责方**：系统框架（`plugins/aegis-orchestrator/prompts/roles/worker.md`）；
- **挂载方式**：Harness 的 `agent/created` 生命周期钩子（`agent.ctx.systemPrompt.section`）；
- **核心内容**：
  - 作为通用攻坚工兵的行为宪法；
  - **3~6 轮工具调用极速收敛**要求（防发散、防挂死）；
  - **实证准出铁律**：必须调用 `aegis_complete_task` 并附带真实落盘的 `[E#]` 原件；
  - **渐进式技能查阅指南**：指引工兵遇到专业技术问题时通过 `read` 查阅 `skills/<skill>/references/playbooks.md`。

### 3.2 第二层：主控专属战术目标与指引 (Lead Intent & Guidance)
- **负责方**：**主 Agent (Lead)**；
- **提供通道**：
  - 在 `aegis_plan_tasks` 规划期声明：`title`（原子意图）+ 可选 `guidance`（战略提示）；
  - 在 `aegis_dispatch_task` 派发期传入：可选 `extraGuidance`（针对当前态势的即时指引）；
- **核心价值**：**主 Agent 的大脑思考完全不被剥夺**。主 Agent 可以自由叮嘱工兵：“上一轮在登录页发现返回了 302，请重点尝试伪造 X-Forwarded-For”、“先用 test:test 登录再看 cookie”。

### 3.3 第三层：物理实证包与钥匙库 (Deterministic Evidence & Key Packet)
- **负责方**：**调度引擎 (workflow.mjs)**；
- **装配逻辑**：
  - 调度引擎读取该任务在 `dependsOn` 中声明的前序任务编号（如 `T1`）；
  - 从 SQLite 中精准抓取由 `T1` 产出且已通过门禁验收的全部 `[E#]` 物理文件相对路径、大小与摘要；
  - 从 SQLite 凭据表（`credentials`）抓取当前已捕获的全部可用 Token 与账号密码；
  - 提取当前黑板态势 Markdown。
- **核心价值**：**消除大模型在文件路径、Token 字符串上的全部幻觉与遗漏**。

---

## 四、工具接口规范定义

为支持主控的“显式指定编号派发”与“自适应并发派发”，工具集提供如下规范：

### 4.1 任务规划接口：`aegis_plan_tasks`
主 Agent 规划时输出拓扑，支持携带专有战术指引：

```json
{
  "targetUrl": "http://127.0.0.1:45678",
  "goalSummary": "对靶场开展自主渗透测试",
  "tasksJson": [
    {
      "id": "T1",
      "title": "全端口快速测绘与 Web 首页响应分析",
      "role": "worker",
      "dependsOn": [],
      "guidance": "优先探测 80、8080、45678 等常用 Web 端口，注意识别 Server 头"
    },
    {
      "id": "T2",
      "title": "验证 /api/orders/2001 垂直越权漏洞",
      "role": "worker",
      "dependsOn": ["T1"],
      "guidance": "观察去凭证重放时的响应差异，若有报错提取敏感字段"
    },
    {
      "id": "T3",
      "title": "独立复核 T2 越权实证并重放断言",
      "role": "verifier",
      "dependsOn": ["T2"]
    }
  ]
}
```

### 4.2 显式单任务派发接口：`aegis_dispatch_task`（新增增强）
当主 Agent 想要精细化控制某一个具体工兵时调用：

```typescript
interface AegisDispatchTaskParams {
  /** 要派发的任务唯一编号 (必须已在图数据库中注册且处于 READY 状态) */
  taskId: string;
  /** 可选：主 Agent 在派发瞬间追加的即时战术指令 (例如结合最新黑板补充的信息) */
  extraGuidance?: string;
}
```
- **门禁拦截校验**：
  - 若 `taskId` 不存在：抛出 `AEGIS_TASK_NOT_FOUND`；
  - 若 `taskId` 的前置任务尚未完成（仍处于 `WAITING_DEPS`）：抛出 `AEGIS_DEPENDENCIES_UNMET`，明确驳回抢跑行为；
  - 若前置全部闭环：调度器将 `extraGuidance` 与上游 `[E#]` 装配下发，拉起工兵。

### 4.3 就绪队列批派发接口：`aegis_dispatch_ready`
当主 Agent 希望把当前所有已解算的就绪节点全量并发推进一步时调用：
```typescript
interface AegisDispatchReadyParams {
  /** 可选：本次最多派发的就绪任务数，默认全量就绪并发推进 */
  maxTasks?: number;
}
```
- 底层按 SQL 解算出的所有 `READY` 节点并发调用 `dispatchTaskWave(task.id)`；
- 每个节点独立依据其自身的 `taskId` 抓取对应的 `dependsOn` 实证，互不干扰。

---

## 五、子 Agent 启动实际接收到的 Prompt 范式

当工兵 `worker-t2` 启动时，其上下文中的真实样例：

```markdown
# 任务专属战术意图 (Target Intent): [T2] 验证 /api/orders/2001 垂直越权漏洞
执行角色: worker

## 主控特别战术指引 (Lead Tactical Guidance):
> 主控建议：观察去凭证重放时的响应差异，若有报错提取敏感字段；如果发现重定向，跟进其 Location。

## 前置依赖任务已核验实证 (Upstream Evidence Files):
前置任务已将探测到的端点、截获凭据或分析结果落盘为以下证据文件，可直接用 read 或 bash 查看：
- [E1] (前置任务 T1 产出): 文件路径 `runs/20261108-102520-aegis/evidence/E1-aegis_http_inspect.json` - 探测到开放端口 45678 与敏感路由 /api/orders/2001

## 当前可用横向移动凭据库 (Captured Credentials):
- [CRED-1] 账号/类型: `admin_token` | 凭据值: `SECRET_EXPORT_TOKEN_XYZ` [推荐利用: X-Admin-Token]

## 当前全局战场态势快照 (Battlefield Blackboard):
... (SQLite 投影看板) ...

## 专业技能手册索引 (Progressive Skills & Playbooks):
遇到具体技术细节或复杂机制时，使用 read 工具查阅对应战术手册获取标准排查命令与绕过 SOP：
- `skills/aegis-web-inspect/references/playbooks.md`: Web 漏洞深度测试（SQLi / IDOR / SSRF / 路径穿越 / 大文件 Range 拉取）
- `skills/aegis-forensics-stego/references/playbooks.md`: 隐写分析与加密卷取证（MP4/PNG间隙探测、TrueCrypt/VeraCrypt/tcsteg/LUKS 挂载）
...
```

---

## 六、实施与验收清单

| 阶段 | 实施任务项 | 验收标准 (DoD) |
|---|---|---|
| **Phase 1** | 在 `plugins/aegis-orchestrator/tools/definitions.mjs` 中登记 `aegis_dispatch_task` 工具元数据与 `aegis_plan_tasks` 的 `guidance` 字段。 | 工具定义 schema 校验通过。 |
| **Phase 2** | 在 `plugins/aegis-orchestrator/tools/handlers.mjs` 中实现 `aegis_dispatch_task` 处理函数：校验 `taskId`、依赖门禁断言、追加指引缓存。 | 非法 `taskId` 立即拦截报错；未就绪任务抢跑被拒绝。 |
| **Phase 3** | 在 `plugins/aegis-orchestrator/workflow.mjs` 的 `dispatchTaskWave` 中融合主控的 `guidance` 与 `extraGuidance`。 | 子 Agent Prompt 头部能稳定打印 `## 主控特别战术指引`。 |
| **Phase 4** | 编写单元测试 `tests/targeted-dispatch.test.mjs`。 | 模拟指定 `taskId` 单发、非法编号拦截、携带指引下发验证通过。 |
| **Phase 5** | 执行全量回归测试：`npm test`。 | 保持全部自动化测试套件通过（现有 27 项 + 新增项）。 |

