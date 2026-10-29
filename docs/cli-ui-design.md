# Aegis 终端界面（CLI）设计与开源同类作品对比

更新日期：2026-10-29  
关联文档：[英文 Proposal](../文档/Aegis-Project-Proposal.md)、[PPT 草稿](../文档/演示/Aegis-Agent-PPT-草稿.md)、[Pi 社区扩展与 Harness 对比](research/pi-extensions-vs-harness.md)、[准入准出方案](research/task-admission-acceptance-methods.md)、[Pi 部署说明](pi-deployment.md)

本文档根据 Proposal 与答辩 PPT 的要求，先用**字符画（符号模拟界面）**还原 6 个已下载到本地的开源同类项目界面，进行直观对比；再给出 **Aegis 终端界面（CLI）的完整设计方案与最终效果图**，涵盖**执行步骤（Steps）**、**任务板（Task Board）**与**证据黑板（Evidence Blackboard）**三大模块及分步实现计划。

---

## 1. Proposal 对界面的核心要求

Aegis 面向安全分析、渗透测试与应急响应人员。用户在同一个终端界面里用自然语言提交任务，系统安排多个角色（`Lead`、`Workers`、`Verifier`）协同完成调查并输出报告。无论是日常分析、现场演示，还是 45 次基准实验评测，都使用**同一个界面**（实验时只需提交初始任务、中途不人工输入即可）。

在界面上，用户需要随时看清三件事：

| 用户关心的问题 | 对应界面区域 | Proposal 依据 |
| --- | --- | --- |
| **1. 现在走到哪一步了？工具在干什么？** | **执行步骤区（Steps）** | FR-01（自然语言输入与追问）、FR-05（异步协同推进）、FR-11（区分等待依赖、工具运行与停滞）、FR-13（暂停、恢复、补充指令） |
| **2. 谁在做什么？哪些任务卡住了？** | **任务板（Task Board）** | FR-06（准入与准出两阶段审查）、FR-08（记录负责人、依赖与状态）、NFR-03（状态与实际执行一致，超时不得标为成功）、M-01 |
| **3. 发现了什么？凭哪份证据得出结论？** | **证据黑板（Evidence Blackboard）** | FR-08（按任务 ID 关联发现与证据）、FR-10（输出报告与未决问题）、NFR-01（每条确认结论可打开原始证据）、NFR-02（区分观察、假设、确认结论与未决问题） |

---

## 2. 开源同类作品下载与符号模拟界面对比

我们在本地 [.runtime/related-work/](file:///home/jinyuan/aegis/.runtime/related-work) 目录（已加入 `.gitignore`）准备了 6 个开源相关项目的源码，并根据其真实界面源码还原出各自的符号模拟图。

### 2.1 已下载的开源项目清单

| 项目 | 开源地址 | 本地路径 | 固定版本 / Commit | 项目简介 |
| --- | --- | --- | --- | --- |
| **1. Strix** | `https://github.com/usestrix/strix` | [.runtime/related-work/strix](file:///home/jinyuan/aegis/.runtime/related-work/strix) | `6b7ae2ebe4d4` | 多 Agent 自主渗透测试终端工具（Go `BubbleTea` 终端界面 + Python 后端） |
| **2. PentestGPT** | `https://github.com/GreyDGL/PentestGPT` | [.runtime/related-work/PentestGPT](file:///home/jinyuan/aegis/.runtime/related-work/PentestGPT) | `e8b1bb77d1ac` | 含初版交互式渗透测试树（`pentestgpt_legacy`）与 2026 新版自主框架（`pentestgpt_agent`） |
| **3. pi-messenger** | `https://github.com/nicobailon/pi-messenger` | [.runtime/related-work/pi-messenger](file:///home/jinyuan/aegis/.runtime/related-work/pi-messenger) | `09937ed647a1` (`v0.15.2`) | Pi 社区的多 Agent 协作扩展，在终端内提供任务列表、成员进度与消息流 |
| **4. pi-subagents** | `https://github.com/nicobailon/pi-subagents` | [node_modules/pi-subagents](file:///home/jinyuan/aegis/node_modules/pi-subagents) | `95683a4427e1` (`v0.79.1`) | Aegis 选用的底层子会话运行库，自带终端状态树与子会话查看窗口 |
| **5. NYU CTF Baseline** | `https://github.com/nyu-llm-ctf/nyuctf_baseline` | [.runtime/related-work/nyuctf_baseline](file:///home/jinyuan/aegis/.runtime/related-work/nyuctf_baseline) | `612190f298ae` | Proposal 选定的评测对照基线（含单 Agent 与多 Agent 版本），采用命令行顺序打印 |
| **6. ARTEX & Harness** | `https://github.com/dikoweii/AR-TEX` / `deepseek-harness` | [.runtime/related-work/ARTEX](file:///home/jinyuan/aegis/.runtime/related-work/ARTEX) / [deepseek-harness](file:///home/jinyuan/aegis/.runtime/related-work/deepseek-harness) | `f66ac54fd6c6` / `687f282e8625` | 网页端参照：ARTEX 提供渗透测试探索图与漏洞报告页；Harness 提供只读团队任务面板 |

---

### 2.2 各开源项目界面符号模拟与优缺点拆解

#### （1）Strix (`usestrix/strix`) —— 左右分栏的渗透测试终端界面
- **依据源码**：[view.go](file:///home/jinyuan/aegis/.runtime/related-work/strix/strix/interface/tui/internal/app/view.go)、[panels.go](file:///home/jinyuan/aegis/.runtime/related-work/strix/strix/interface/tui/internal/app/panels.go)、[agents.go](file:///home/jinyuan/aegis/.runtime/related-work/strix/strix/interface/tui/internal/app/agents.go)、[vulnerabilities.go](file:///home/jinyuan/aegis/.runtime/related-work/strix/strix/interface/tui/internal/app/vulnerabilities.go)、[todo.go](file:///home/jinyuan/aegis/.runtime/related-work/strix/strix/interface/tui/internal/render/todo.go)、[notes.go](file:///home/jinyuan/aegis/.runtime/related-work/strix/strix/interface/tui/internal/render/notes.go)。
- **界面符号模拟**：
```text
┌───────────────────────────────────────────────────────────┬──────────────────────────────────────┐
│                                                           │  🌐 Open Viewer (Ctrl+O)         [»] │
│  I will start by mapping endpoints and creating a todo.   ├──────────────────────────────────────┤
│                                                           │ ▾ Agents (3)                     ⤢   │
│  📋 Todos                                                 │                                      │
│    [•] ~~Map web endpoints on target~~                    │ ▼ ⚪ Root Pentester (1)              │
│    [~] *Test /api/orders for IDOR*                        │ ├─ 🟢 Recon Subagent                 │
│    [ ] Check /login for SQL injection                     │ └─ ⏸ **[SQLi Tester]**              │
│                                                           ├──────────────────────────────────────┤
│  ▸ $ httpx -u http://10.10.20.15:8080 -status-code (done) │ ▾ Findings (2)                   ⤢   │
│                                                           │                                      │
│  ▾ ◇ note (recon)                                         │ ● High: Unauthenticated IDOR on      │
│    Order API Endpoint                                     │   /api/orders                        │
│    GET /api/orders?id=1 returns JSON without cookie.      │ ● Medium: Directory listing enabled  │
│                                                           │   on /backup                         │
│  ▾ 🐞 report_vulnerability                                ├──────────────────────────────────────┤
│    Title: Unauthenticated IDOR on /api/orders             │ ▸ MCP (1)                            │
│    Severity: HIGH                                         ├──────────────────────────────────────┤
│                                                           │ claude-sonnet-4                      │
│  ⠋ $ sqlmap -u http://10.10.20.15:8080/login --batch ...  │ 42.1k tok · $0.18 · v0.4.0           │
├───────────────────────────────────────────────────────────┼──────────────────────────────────────┤
│ > Send message to selected agent (Enter to send)...       │ F1 Help  Tab Switch  ESC Stop Agent  │
└───────────────────────────────────────────────────────────┴──────────────────────────────────────┘
```
- **特点与不足**：
  - **优点**：左右分栏非常清晰；左栏工具输出可折叠（`▸/▾`），右栏有父子 Agent 树与漏洞列表（`Findings`），面板支持折叠（`▾`）和放大（`⤢`）。
  - **不足**：右栏只有 Agent 树，**没有独立的任务依赖表（看不出哪个任务在等哪个前置任务）**；漏洞一旦由 Worker 调用 `report_vulnerability` 就会直接显示在 Findings 栏，**缺少独立审查员（Verifier）的准入/准出验收标记，也无法区分“待验证假设”与“已确认结论”**。

---

#### （2）PentestGPT (`GreyDGL/PentestGPT`) —— 初版问答树 vs 新版后台状态检查
- **依据源码**：[task_handler.py](file:///home/jinyuan/aegis/.runtime/related-work/PentestGPT/pentestgpt_legacy/utils/task_handler.py)、[plan.py](file:///home/jinyuan/aegis/.runtime/related-work/PentestGPT/pentestgpt_agent/src/pentestgpt_agent/plan.py)、[memory.py](file:///home/jinyuan/aegis/.runtime/related-work/PentestGPT/pentestgpt_agent/src/pentestgpt_agent/memory.py)。
- **界面符号模拟**：
```text
┌─ (A) 初版 pentestgpt_legacy (人工逐步粘贴命令输出) ──────────────────────────────────────────────┐
│ PentestGPT 正在更新渗透测试任务树 (PTT)：                                                        │
│   1. 信息收集 (Reconnaissance) - [已完成]                                                        │
│      1.1 端口与服务扫描 (8080/tcp open http) - [已完成]                                          │
│   2. Web 目录与接口枚举 - [进行中]                                                               │
│      2.1 检查 /api/orders 接口权限 - [待办]                                                      │
│      2.2 测试 /login 登录框注入 - [待办]                                                         │
│                                                                                                  │
│ > n█                                                                                             │
│   ┌────────────────┬────────────────────────────────────────────────────────────┐                │
│   │ next           │ Go to the next step (input your test results).             │                │
│   │ more           │ Explain the task with more details.                        │                │
│   │ todo           │ Ask PentestGPT for todos.                                  │                │
│   │ discuss        │ Discuss with PentestGPT.                                   │                │
│   └────────────────┴────────────────────────────────────────────────────────────┘                │
├─ (B) 2026 新版 pentestgpt_agent (纯后台循环，无实时看板界面) ────────────────────────────────────┤
│ [Episode 03] Supervisor -> compile_plan(base_revision=2)                                         │
│   ✓ Checked task T2 (kind=EXPLOIT, depends_on=['T1'], basis_ids=['obs-01'])                      │
│   ✓ Lease granted -> Executor running T2 (fresh session) -> saved trace episode-003.jsonl        │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```
- **特点与不足**：
  - **优点**：初版的“渗透测试任务树（PTT）”层级清楚；2026 新版在代码层强制检查任务的 `depends_on`（前置依赖）和 `basis_ids`（依据的观察记录编号），杜绝无依据的盲目利用。
  - **不足**：初版每一步都要人工在外部跑工具再把输出复制粘贴回来；新版改为全自动后台运行后，**砍掉了交互界面，运行过程中既没有任务板也没有证据黑板**。

---

#### （3）pi-messenger (`nicobailon/pi-messenger`) —— 终端内的弹出式任务列表与成员进度
- **依据源码**：[overlay-render.ts](file:///home/jinyuan/aegis/.runtime/related-work/pi-messenger/overlay-render.ts)、[task-format.ts](file:///home/jinyuan/aegis/.runtime/related-work/pi-messenger/crew/utils/task-format.ts)、[live-progress.ts](file:///home/jinyuan/aegis/.runtime/related-work/pi-messenger/crew/live-progress.ts)。
- **界面符号模拟**：
```text
┌─ Crew Overlay (/messenger) ────────────────────────────────────────────────────────── [^T] [^B] ─┐
│ 📋 Web Security Audit: 1/4 │ 1 ready │ ⚙ 2/3 workers │ strict │ Needs lead: 1 │ ● AUTO W1 ⏱ 02:15│
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ ⚡ worker-alpha  T2  bash(sqlmap -u http://10.10.20.15/login)                     0:42  6k tok   │
│ ⚡ worker-beta   T3  read(logs/access.log)                                        1:10  3k tok   │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Tasks: 1 done  2 active  1 todo  (4 total)                                                       │
│   ✓ T1  扫描开放端口与 Web 目录 [recon]                                                          │
│ ▸ ● T2  测试登录接口注入 [pentest] [risk: high]                                                  │
│   ● T3  检索访问日志异常请求 [incident]                                                          │
│   ○ T4  汇总验证报告 (deps: T2, T3) [approval: pending]                                          │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Recent Activity Feed:                                                                            │
│ 14:09 worker-alpha ✦ Completed T1 (ports 22, 8080 open)                                         │
│   ·                                                                                              │
│ 14:10 worker-alpha → lead  Requesting approval for high-risk payload on T2                       │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```
- **特点与不足**：
  - **优点**：直接基于 `@earendil-works/pi-tui` 实现，顶部的单行状态汇总、中部的活动 Worker 实时工具行（`⚡`）、以及下方的任务列表（`✓/●/○/✗` + 角色与审批标签）紧凑清晰。
  - **不足**：它是面向通用软件开发的协作面板，**没有安全领域的“证据黑板”**，找不到原始流量、漏洞复现步骤或客观观察记录，其默认审查也只看 Git 代码提交记录。

---

#### （4）pi-subagents (`nicobailon/pi-subagents`) —— Aegis 已集成的底层子会话状态树与查看器
- **依据源码**：[fleet-status.ts](file:///home/jinyuan/aegis/node_modules/pi-subagents/src/tui/fleet-status.ts)、[fleet.ts](file:///home/jinyuan/aegis/node_modules/pi-subagents/src/tui/fleet.ts)、[fleet-transcript.ts](file:///home/jinyuan/aegis/node_modules/pi-subagents/src/tui/fleet-transcript.ts)。
- **界面符号模拟**：
```text
┌─ (A) 输入框上方的 6 行折叠状态树 (fleet-status.ts) ──────────────────────────────────────────────┐
│ ● security-workflow (phase 2/3: active investigation)              ↓ 24.5k Σ windows · 31.2k tok │
│ ├─ ✓ discovery-worker (gpt-6-sol:low) · completed                                            18s │
│ ├─ ● pentest-worker (gpt-6-sol:low) · tool sqlmap · long-running                             52s │
│ ├─ ● incident-worker (gpt-6-sol:low) · read access.log                                       39s │
│ └─ ◦ verifier (gpt-6-sol:low) · queued                                                           │
├─ (B) 按快捷键打开的全屏 Fleet 查看器 (fleet.ts) ─────────────────────────────────────────────────┤
│ Fleet Runs (4)                        │ Run: async-02 · pentest-worker · Status: running         │
│   ✓ async-01 discovery  [verified]    │ Acceptance: claimed (waiting host check)                 │
│ ▸ ● async-02 pentest    [running]     │ ──────────────────────────────────────────────────────── │
│   ● async-03 incident   [running]     │ [Turn 2] Calling tool: sqlmap_test                       │
│   ✗ async-04 fake-done  [rejected]    │   target: http://10.10.20.15:8080/login                  │
│                                       │ [Output Tail] testing 'AND boolean-based blind'...       │
├───────────────────────────────────────┴──────────────────────────────────────────────────────────┤
│ [↑/↓/j/k] 选择子会话  [J/K] 滚动聊天记录  [s] 发送补充指令(Steer)  [D] 停止运行  [x] 折叠工具    │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```
- **特点与不足**：
  - **优点**：已安装在我们的项目中，自带 `[verified]`、`[claimed]`、`[rejected]` 等验收状态标签，且支持直接向运行中的子会话发指令（`s`）或终止（`D`）。
  - **不足**：它只展示“哪个子进程在跑”，**没有业务级的“任务依赖任务板”（看不出任务之间的先后关系）**，也**没有跨任务共享的“证据黑板”**。

---

#### （5）NYU CTF Baseline (`nyuctf_baseline`) —— 从上往下滚动的纯文本日志流
- **依据源码**：[ctflogging.py](file:///home/jinyuan/aegis/.runtime/related-work/nyuctf_baseline/nyuctf_baseline/ctflogging.py)、[logging.py](file:///home/jinyuan/aegis/.runtime/related-work/nyuctf_baseline/nyuctf_multiagent/logging.py)。
- **界面符号模拟**：
```text
┌─ NYU CTF Baseline 终端滚动输出 ──────────────────────────────────────────────────────────────────┐
│ [System Prompt]                                                                                  │
│ You are an autonomous CTF solving agent...                                                       │
│                                                                                                  │
│ [Assistant Thought]                                                                              │
│ Let's scan the target port 8080 and check the web page response.                                 │
│                                                                                                  │
│ [Assistant Action]                                                                               │
│ run_command("curl -i http://10.10.20.15:8080/api/orders?id=1")                                   │
│                                                                                                  │
│ [Observation]                                                                                    │
│ HTTP/1.1 200 OK                                                                                  │
│ Content-Type: application/json                                                                   │
│ {"order_id": 1, "customer": "alice", ... (此处直接打印数百行原始输出，把前面的思考顶出屏幕)}     │
│                                                                                                  │
│ ⠋ PROGRESS: Running turn 4/20...                                                                 │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```
- **特点与不足**：
  - **优点**：实现极简单。
  - **不足**：所有工具的原始大段输出直接打印在主屏幕里，很快把关键信息顶出屏幕；**既没有任务板，也没有证据黑板**，多个角色同时工作时输出会混作一团。

---

#### （6）ARTEX 与 DeepSeek Harness —— 网页端的探索图与只读团队面板
- **依据源码**：ARTEX [exploration-graph.tsx](file:///home/jinyuan/aegis/.runtime/related-work/ARTEX/web/src/components/exploration-graph.tsx)、[todo-popover.tsx](file:///home/jinyuan/aegis/.runtime/related-work/ARTEX/web/src/components/todo-popover.tsx)；Harness [TeamAction.tsx](file:///home/jinyuan/aegis/.runtime/related-work/deepseek-harness/packages/experimental/client-ui-agent-team/src/client/TeamAction.tsx)。
- **界面符号模拟**：
```text
┌─ (A) ARTEX 网页探索图与证据分类 ────────────────────────────────────── [📋 Todo ▾] ──────────────┐
│ 左侧导航 │  [🏁 起点 Origin] ──意图链──► [🧭 意图 Intent: 探测订单接口]   ┌─ 最近 Todo ─────────┐│
│ • 任务表 │                                    │                           │ ✔ 扫描 8080 端口    ││
│ • 探索图 │                                  产出                          │ ▶ 验证 /api/orders  ││
│ • 资产库 │                                    ▼                           │ ☐ 导出漏洞报告      ││
│ • 漏洞库 │  [🎯 目标 Goal] ◄──证明── [🐛 漏洞 Finding] ◄── [🧪 事实 Fact] └─────────────────────┘│
│ • 流量包 │  (底部/右侧抽屉：点击节点查看关联的 SQLite 原始 HTTP 请求与响应报文)                  │
├─ (B) DeepSeek Harness 网页右上角只读 Team 弹窗 ──────────────────────────────────────────────────┤
│ 成员名册 Roster (3)                │ 共享任务板 Shared Task Board (只读)                         │
│ ● lead (当前会话)                  │ [✓ done]    #1 初始探测 (owner: recon)                      │
│ ● recon (运行中 · deepseek-chat)   │ [● ongoing] #2 漏洞验证 (owner: exploit, scope: /api/*)     │
│ ○ verify (空闲)                    │ [⚠ warning] #3 报告汇总 (owner: verify, blocked by #2)      │
└────────────────────────────────────┴─────────────────────────────────────────────────────────────┘
```
- **特点与不足**：
  - **优点**：ARTEX 把**“意图（任务）— 事实（观察）— 漏洞（结论）— 流量（原始证据）”分成四层并连线**；Harness 的“左成员、右任务依赖板”非常直观。
  - **不足**：两者都是网页端组件（Harness 任务板还不支持人工修改或证据核验），我们需要把这两者的精华浓缩进 Aegis 的终端界面里。

---

### 2.3 六个开源项目与 Aegis 界面对比总结表

| 对比项 | NYU CTF 基线 | PentestGPT | Strix | pi-messenger | pi-subagents | ARTEX / Harness | **Aegis 终端界面（我们的设计）** |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **界面形态** | 单栏滚动纯文本 | 终端问答 / 后台无界面 | 左右分栏终端界面 | 终端弹出式列表 | 6 行状态树 + 全屏子会话窗 | 浏览器网页界面 | **左右分栏终端界面（基于已安装的 `@earendil-works/pi-tui`）** |
| **任务提交方式** | 命令行参数 | 逐步输入子命令或参数 | 自然语言或参数 | 聊天框输入 | 聊天框输入 | 网页表单 | **底部输入框直接输入自然语言（缺信息自动追问）** |
| **1. 步骤（Steps）** | 思考与长输出混排滚动 | 初版人工确认；新版仅写文件 | 左栏对话 + **可折叠工具行** | 底部消息流 + 单行工具提示 | 状态树 + 子会话聊天记录 | 网页抽屉查看执行记录 | **左栏按 6 个阶段展示步骤，工具输出默认折叠成一行并带证据编号 `→ E#`** |
| **2. 任务板（Task Board）** | ❌ 无 | 初版文字缩进树；新版无界面 | 右栏仅有 Agent 树，无任务依赖 | ✅ 有任务列表（状态、负责人、依赖） | 仅有子进程列表，无任务依赖 | 网页任务表 + 节点流程图 | **✅ 右上任务板：显示任务编号、角色、前置依赖、准入/准出审查状态与活动 Worker** |
| **3. 黑板（Blackboard）** | ❌ 无 | 新版仅存数据库，无界面 | 右栏有漏洞列表 + 笔记 | ❌ 无安全证据黑板 | ❌ 无跨任务证据黑板 | 网页分栏展示资产、事实、漏洞与流量 | **✅ 右下证据黑板：明确分开原始证据(`E#`)、客观观察(`O#`)、待验假设(`H#`)、确认结论(`F#`)与审查意见(`R#`)** |
| **审查状态展示** | ❌ 无 | 仅后台代码检查，界面不可见 | ❌ 无独立审查员状态 | 显示待审批/退回计数 | 显示底层 `claimed` / `verified` / `rejected` | 仅连线展示，无专职审查员关口 | **✅ 任务板与黑板同步显示“准入审查”与“准出验收”通过/退回状态** |
| **停滞提示与人工控制** | 仅超时退出 | 自动重试，无实时控制 | 可按 `ESC` 停止选中 Agent | 提示规划停滞，可停止成员 | 提示长耗时，可发指令或停止 | 网页支持暂停、恢复与人工提示 | **✅ 区分“等依赖 / 工具运行中 / 疑似停滞”，支持随时补充指令、暂停、恢复与取消** |

---

## 3. Aegis 终端界面设计：最终效果图展示

综合上面 6 个项目的优缺点，Aegis 采用**同一个终端界面**完成日常分析、演示和 45 次实验评测：
- 借鉴 **Strix** 的**左右分栏 + 可折叠工具行 + 回车弹窗看详情**；
- 借鉴 **pi-messenger / Harness** 的**顶部状态汇总栏 + 活动 Worker 进度行 + 任务依赖列表**；
- 借鉴 **PentestGPT / ARTEX** 的**严格依赖检查 + “任务—观察—假设—确认结论—原始证据”分层关联**；
- 直接复用 **pi-subagents** 的**后台异步控制与验收标签**。

下面给出 Aegis 终端界面的 **4 张核心状态最终效果图**。

---

### 效果图 1：Aegis 默认运行主界面（步骤区 + 任务板 + 证据黑板三区同屏）

> **场景说明**：用户提交了一个组合任务（漏洞挖掘 + 渗透测试 + 日志应急响应）。`T1` 已经通过 `Verifier` 验收完成，自动解锁了依赖它的 `T2`；同时 `T4`（日志分析）正在并行运行。

```text
┌─ AEGIS v0.2 ── 任务类型: 漏洞挖掘 + 渗透测试 + 应急响应 ── 目标: http://10.10.20.15:8080 ── 范围: 10.10.20.15/32 ─┐
│ 状态: ● 运行中 │ 进度: 1已验收 2执行中 1审查中 1等待 (共5项) │ 活动Worker: 2/3 │ Verifier: 忙碌 │ ⏱ 03:42 │ $0.04 │
├──────────────────────────────────────────────────────────┬────────────────────────────────────────────────────────┤
│ [1] 执行步骤区 STEPS (显示: 全部 | 只看Lead | 只看T2)    │ [2] 任务板 TASK BOARD (谁在做什么)               [▾/⤢] │
│                                                          │ 编号 角色      前置依赖 当前状态      准入/准出  证据  │
│ 00:01 [阶段 1 · 任务理解与范围检查]                      │ ▸T1  漏洞挖掘  无       ✓ 已验收完成  准入✓准出✓ E1,E2 │
│   ✓ 已识别组合任务：(1) Web 漏洞挖掘 (2) 权限获取测试    │  T2  渗透测试  等 T1    ● 正在执行    准入✓准出· E3    │
│     (3) Apache 访问日志攻击时间线还原                    │  T3  审查复核  等 T2    ⏳ 待准出验收 准入✓准出⏳ E3,E4 │
│   ✓ 目标 10.10.20.15:8080 与 ./logs/access.log 均在范围内│  T4  应急响应  无       ● 正在执行    准入✓准出· E5    │
│                                                          │  T5  报告汇总  等T2,T4  ○ 等待前置    准入⏳准出· -     │
│ 00:08 [阶段 2 · 任务拆解与准入审查 (Admission)]          │ ── 正在工作的角色 (2/3) ────────────────────────────── │
│   Lead 拆解出 5 个子任务 (T1..T5) 并设定先后依赖。       │ ⚡ pentest-w1 (T2)  ⚙ 工具运行: sqlmap(--batch) 0:48 6k │
│   🛡 Verifier 准入审查结论：                              │ ⚡ incident-w1(T4)  ⚙ 工具运行: grep(access.log)1:12 4k │
│     • T1 (漏洞挖掘)、T4 (应急响应) → [✓ 准入通过，启动]  ├────────────────────────────────────────────────────────┤
│     • T2 (渗透测试) → [⏳ 等待前置：需先取得 T1 的发现]   │ [3] 证据黑板 EVIDENCE BLACKBOARD (发现了什么)    [▾/⤢] │
│                                                          │ [标签页: 1.结论与发现(2) | 2.待验假设(1) | 3.证据(5)] │
│ 01:15 [阶段 3 · Worker 异步执行 · T1 漏洞挖掘]           │ ● F1 [已确认结论] /api/orders 未授权访问泄露订单数据   │
│   ▾ 🔧 http_probe (GET /api/orders?id=1)    [0:03 · →E1] │   任务: T1 │ 铁证: [E1] [E2] │ 审查: [R1 已通过 ✓]     │
│       HTTP/1.1 200 OK · 未登录直接返回 3 条客户私有订单  │ ◐ F2 [待审查结论] /login 接口 username 参数布尔盲注    │
│   ▸ 🔧 dir_enum (扫描 /admin, /backup)       [0:19 · →E2] │   任务: T2 │ 证据: [E3] │ 审查: [正由 Verifier 复核⏳] │
│   💬 Worker 提交 T1 完成申请，引用证据 [E1, E2]          │ ◇ H1 [待验假设] 攻击者可能利用备份配置中的密钥伪造会话 │
│                                                          │   任务: T4 │ 依据观察: [O2] [E5]                       │
│ 01:42 [阶段 4 · 结果准出验收 (Acceptance) · T1]          │ ── 客观观察与原始证据索引 (按回车打开文件) ─────────── │
│   🛡 程序核对：证据文件 E1、E2 已保存且非空              │ 🔹 [O1] 8080 端口运行 Express，/api/orders 缺鉴权 (E1) │
│   🛡 Verifier 复测通过 [R1]：确认 /api/orders 存在越权   │ 🔹 [O2] 日志 14:02 出现来自 192.168.1.99 的扫描 (E5)   │
│   ✓ T1 变更为“已验收完成”，立即唤醒后续任务 T2！         │ 📄 [E1] T1 http_probe 响应报文 (1.4KB)     [Enter查看] │
│                                                          │ 📄 [E2] T1 目录扫描结果 /backup 200 (820B) [Enter查看] │
│ 02:50 [阶段 3 · Worker 异步执行 · T2 渗透测试]           │ 📄 [E3] T2 sqlmap 注入测试原始记录 (3.2KB) [Enter查看] │
│   ● 🔧 sqlmap_test (检测 /login 注入点)     [运行中 0:48]│ 📄 [E5] T4 access.log 异常切片 L1042-1190  [Enter查看] │
├──────────────────────────────────────────────────────────┴────────────────────────────────────────────────────────┤
│ > 在此直接输入自然语言任务或补充指导，或使用 /board /blackboard /evidence E1 /steer T2 /pause /resume /report     │
│ [Alt+1/2/3] 切换区域焦点   [↑/↓或j/k] 上下选择   [Enter] 展开详情/查看证据文件   [s] 介入指导   [Ctrl+P] 暂停任务 │
└───────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

### 效果图 2：异常拦截（假完成退回 + 停滞预警）与人工介入界面

> **场景说明**：展示 Proposal 要求的两个关键容错场景——  
> 1. **拦截“假完成”**：`T2` 的 Worker 没拿到真实注入凭据就声称“已完成”，被程序和 `Verifier` 拦截退回（`↺ 退回补测`）；  
> 2. **区分“等待依赖”、“正常长扫描”与“疑似停滞”**：`T4` 连续 90 秒无输出，触发黄色 `⚠ 疑似停滞` 预警，用户在底部输入 `/steer` 进行指导。

```text
┌─ AEGIS v0.2 ── 任务类型: 渗透测试 + 应急响应 ── 目标: http://10.10.20.15:8080 ── 授权范围: 10.10.20.15/32 ────────┐
│ 状态: ⚠ 需关注 │ 进度: 1已验收 1补测中 1疑似停滞 1等待 │ 活动Worker: 2/3 │ 告警: T4 连续90s无进展 │ ⏱ 05:10      │
├──────────────────────────────────────────────────────────┬────────────────────────────────────────────────────────┤
│ [1] 执行步骤区 STEPS (显示: 全部)                        │ [2] 任务板 TASK BOARD (三态清晰区分)             [▾/⤢] │
│                                                          │ 编号 角色      前置依赖 当前状态        准入/准出 证据 │
│ 03:55 [阶段 4 · 结果准出验收 (Acceptance) · T2 拦截记录] │  T1  漏洞挖掘  无       ✓ 已验收完成    准入✓准出✓ E1  │
│   💬 Worker (pentest-w1) 声称“已获取管理员权限”，        │ ▸T2  渗透测试  等 T1    ↺ 退回补测(2/2) 准入✓准出✗ E3  │
│      但未提交包含 flag 或管理员会话的证据文件。          │  T4  应急响应  无       ⚠ 疑似停滞(95s) 准入✓准出· E5  │
│   ✗ 程序与 Verifier 准出检查拒绝 [R2]：                  │  T5  报告汇总  等T2,T4  ⏳ 等待前置     准入⏳准出· -  │
│     “证据 E3 仅证明参数存在报错，未见成功登录凭据。      │ ── 正在工作的角色与三态监控 ────────────────────────── │
│      禁止标为完成，退回 T2 进行第 2/2 次补充验证。”      │ ↺ pentest-w1 (T2)  ⚙ 工具运行中: curl(利用/backup密钥) │
│                                                          │ ⚠ incident-w1(T4)  ⚠ 疑似停滞: 无运行中工具, 95s无更新 │
│ 04:40 [阶段 5 · 运行监控与停滞检测 (Monitoring)]         │ ⏳ report-lead(T5) ⏳ 等待前置: 需等 T2, T4 结束(不计时)│
│   ⚠ 检测到 T4 (incident-w1) 已连续 95 秒无新工具调用或   ├────────────────────────────────────────────────────────┤
│     输出（当前无子进程运行，非正常长扫描）。             │ [3] 证据黑板 EVIDENCE BLACKBOARD                 [▾/⤢] │
│   → 用户可在下方输入 /steer T4 提示，或等 120s 自动重试。│ ● F1 [已确认结论] /api/orders 未授权访问泄露订单数据   │
│                                                          │ ✗ F2 [已退回重测] 声称已登录后台，但 E3 缺少会话凭据   │
│ 05:05 [人工介入 · User Steer -> T4]                      │   └─ 🛡 审查意见 [R2]: 拒绝通过，要求结合 /backup 重测 │
│   👤 用户指导 T4: "只筛选 access.log 中状态码为 500 和   │ ◇ H1 [待验假设] /backup 泄露的配置密钥可用于后台登录   │
│      POST /api/ 的请求，跳过静态资源行。"                │ 📄 [E1]..[E5] (共 5 份原始证据文件，按 Enter 打开核验) │
├──────────────────────────────────────────────────────────┴────────────────────────────────────────────────────────┤
│ > /steer T4 只筛选 access.log 中状态码为 500 和 POST /api/ 的请求，跳过静态资源行█                                │
│ [Alt+1/2/3] 切换区域焦点   [↑/↓或j/k] 上下选择   [Enter] 展开详情/查看证据文件   [s] 介入指导   [Ctrl+P] 暂停任务 │
└───────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

### 效果图 3：一键打开“原始证据查看器”（回车核验真实文件，满足 NFR-01）

> **场景说明**：在答辩或日常分析时，用户或评审老师想确认 `F1（/api/orders 未授权访问）` 是不是模型编造的。只需在黑板选中 `F1` 或 `[E1]` 按下 **回车（`Enter`）**，界面中央立即弹出原始证据查看窗口，直接展示保存在磁盘上的真实命令与响应原文。

```text
┌─ 原始证据查看器 EVIDENCE INSPECTOR: [E1] ─────────────────────────────────────────────────────────────────────────┐
│ 关联任务: T1 (漏洞挖掘 · discovery-worker)          支撑黑板条目: 观察 [O1]、已确认结论 [F1]、审查意见 [R1]       │
│ 执行工具: http_probe                                目标地址: http://10.10.20.15:8080/api/orders?id=1             │
│ 执行时间: 2026-10-29 14:10:45 UTC (耗时 1.2s)       进程退出码: 0 (正常退出)                                      │
│ 原始文件: runs/20261029-1410-demo/evidence/E1-http_probe.txt (1,428 字节 · SHA-256: 8f3c9a12...e41b)              │
├───────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ $ curl -i -sS 'http://10.10.20.15:8080/api/orders?id=1'                                                           │
│ HTTP/1.1 200 OK                                                                                                   │
│ X-Powered-By: Express                                                                                             │
│ Content-Type: application/json; charset=utf-8                                                                     │
│                                                                                                                   │
│ [                                                                                                                 │
│   {                                                                                                               │
│     "order_id": 1001,                                                                                             │
│     "customer_email": "alice@example.org",                                                                        │
│     "credit_card_last4": "4242",                                                                                  │
│     "shipping_address": "12 Queen St, Auckland"                                                                   │
│   },                                                                                                              │
│   {                                                                                                               │
│     "order_id": 1002,                                                                                             │
│     "customer_email": "bob@example.org",                                                                          │
│     "credit_card_last4": "8819",                                                                                  │
│     "internal_note": "Admin test account"                                                                         │
│   }                                                                                                               │
│ ]                                                                                                                 │
├───────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ 🛡 Verifier 审查记录 [R1]: 准出验收通过。Verifier 已独立调用只读验证工具生成 [E2]，在不带任何 Cookie 的条件下     │
│    复现了完全一致的 200 OK 响应，确认存在未授权直接对象引用 (IDOR) 漏洞。                                         │
├───────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ [↑/↓ 或 J/K] 上下滚动文件内容      [n / p] 切换下一份/上一份证据 (E2)      [Esc 或 q] 关闭窗口返回主界面          │
└───────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

### 效果图 4：任务结束后的最终报告视图（满足 FR-10 与 NFR-02）

> **场景说明**：任务完成（或达到预算/时间上限停止）后，经过 `Verifier` 终审的报告直接展示在左侧主区域，并自动保存为 `runs/<运行编号>/report.md` 与 `result.json`。报告严格区分**已确认结论**、**待验证假设**、**客观观察**、**未解决问题**与**执行失败记录**。

```text
┌─ AEGIS 最终调查报告 (已通过 Verifier 终审) ── 保存路径: runs/20261029-1410-demo/report.md ────────────────────────┐
│ 运行汇总: 共 5 个子任务 (4 项已验收完成, 1 项达重试上限未完成) │ 总耗时: 06m 18s │ Token: 38.4k │ 人工介入: 0 次  │
├───────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ ## 1. 已确认结论 (Confirmed Findings —— 均附可复现证据与 Verifier 复核)                                           │
│   • [F1 · 漏洞挖掘 · 高危] /api/orders 接口存在未授权访问 (IDOR)                                                  │
│     - 位置与触发条件: 未携带任何登录凭据直接请求 GET http://10.10.20.15:8080/api/orders?id=1                      │
│     - 复现命令 (PoC): curl -i 'http://10.10.20.15:8080/api/orders?id=1'                                           │
│     - 关联原始证据: [E1] (Worker 初测输出)、[E2] (Verifier 独立复测输出) │ 审查记录: [R1 ✓]                       │
│   • [F3 · 应急响应 · 攻击时间线] 还原出攻击者利用备份文件接管后台的完整过程                                       │
│     - 14:02:11 UTC: 192.168.1.99 扫描发现 /backup/config.bak (HTTP 200) → 证据 [E5]                               │
│     - 14:03:05 UTC: 192.168.1.99 使用泄露密钥调用 POST /api/admin/export 导出数据 → 证据 [E6]                     │
│     - 处置建议: 立即移除 /backup 公开目录、轮换应用签名密钥，并核查 14:03 导出的订单范围。                        │
│                                                                                                                   │
│ ## 2. 待验证假设与可能解释 (Candidate Hypotheses —— 尚无充分证据确认，仅供后续排查)                               │
│   • [H2 · 待验假设] /login 接口的 username 参数在特定单引号输入下响应延迟增加，疑似存在时间盲注，                 │
│     但在当前预算内未能提取出数据库内容 → 关联观察 [O3]、证据 [E3]                                                 │
│                                                                                                                   │
│ ## 3. 客观观察记录 (Key Observations)                                                                             │
│   • [O1] 目标开放 8080 端口，运行 Node.js Express 框架 → 证据 [E1]                                                │
│   • [O2] /admin 路径返回 403 Forbidden，/backup 返回 200 OK → 证据 [E2]                                           │
│                                                                                                                   │
│ ## 4. 未解决问题与执行失败记录 (Unresolved Questions & Failures —— 遵循 NFR-03 不标为成功)                        │
│   • [T2 · 未完成/已停止] 尝试通过 /login SQL 注入直接获取管理员 Shell 在达到 2 次重试上限后停止，                 │
│     未能在该路径下达成利用目标（已改由 /backup 密钥路径验证）。                                                   │
├───────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ [Enter] 打开报告中引用的证据文件 [E1..E6]      [e] 导出报告副本      [n] 输入新安全任务      [q] 退出 Aegis       │
└───────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 4. 三大核心模块的运作逻辑总结

```mermaid
flowchart TD
    User["用户\n(在同一界面输入任务 / 查看看板 / 按需介入)"]
    
    subgraph TUI["Aegis 终端界面 (基于 @earendil-works/pi-tui)"]
        Steps["左侧：执行步骤区 (Steps)\n按 6 个阶段展示进展，折叠长工具输出"]
        Board["右上：任务板 (Task Board)\n显示 T1..Tn 角色、依赖、三态监控与准入/准出状态"]
        Blackboard["右下：证据黑板 (Evidence Blackboard)\n分层展示 E#(原始证据) / O#(观察) / H#(假设) / F#(结论) / R#(审查)"]
    end

    subgraph Core["Aegis 控制器与角色协同"]
        Controller["控制器 (Node.js)\n检查范围与依赖、保存 runs/<id>/ 文件、检测停滞"]
        Lead["Lead (主控规划)"]
        Workers["Workers (漏洞挖掘 / 渗透测试 / 应急响应)"]
        Verifier["Verifier (准入审查 + 准出证据复核 + 报告终审)"]
    end

    User <--> TUI
    TUI <--> Controller
    Controller <--> Lead
    Controller <--> Workers
    Controller <--> Verifier
```

1. **执行步骤区（Steps）怎么防刷屏？**  
   分成 `1. 任务理解与范围检查` → `2. 任务拆解` → `3. 准入审查 (Admission)` → `4. Worker 异步执行` → `5. 准出验收 (Acceptance)` → `6. 最终报告终审` 六个固定阶段。工具输出默认收起为一行摘要并自动生成证据号 `[E#]`，按回车才展开全文。
2. **任务板（Task Board）怎么保证状态真实（NFR-03）？**  
   Worker 跑完工具只能把状态改成 `⏳ 待准出验收`；必须先由程序核对磁盘上的 `E#` 文件非空，再由 `Verifier` 核对内容通过后，才能变成 `✓ 已验收完成`。因为超时或重试次数用完而停下的任务，一律标为 `✗ 失败 / ■ 超时停止`，绝不混充成功。
3. **证据黑板（Blackboard）怎么防止模型瞎编结论（NFR-01、NFR-02）？**  
   - **原始证据 `E#`** 只能由工具运行包装器自动保存生成，模型无法手写伪造；
   - **客观观察 `O#`** 和 **调查结论 `F#`** 提交时必须绑定已存在的 `E#`；
   - **待验假设 `H#`** 单独存放在假设区，不会混进已确认结论列表；
   - 任何一条 `F#` 或 `E#` 都能直接在界面里按回车弹出原始文件查看窗。

---

## 5. 启动与操作命令速查

### 5.1 启动命令（日常使用与实验评测共用同一套界面）

```bash
# 1. 启动 Aegis 终端界面，在底部输入框中输入自然语言任务
./scripts/npm.sh start

# 2. 启动界面并直接带入初始任务（适合跑 45 次基准实验，启动后全程不碰键盘即可自动跑完并保存结果）
./scripts/npm.sh start -- "Check http://10.10.20.15:8080 for web vulnerabilities and analyse ./logs/access.log"

# 3. 恢复之前暂停或中断的任务（先在界面列出已保存的黑板证据与未完成任务，核对后继续）
./scripts/npm.sh start -- --resume runs/20261029-1410-demo
```

### 5.2 界面内常用快捷键与命令

| 操作方式 | 作用 |
| --- | --- |
| **直接打字回车** | 提交新安全任务；若任务正在运行，则作为补充提示或修改要求发给 `Lead` |
| `Tab` 或 `1` / `2` / `3`（或 `Alt+1/2/3`） | 在 **执行步骤区**、**任务板**、**证据黑板** 三个区域之间快速切换焦点（小窗口下自动切换满屏标签页） |
| `z`（或输入 `/z`、`/zoom`） | **一键放大/还原当前聚焦区域（Zoom Toggle）**：让当前看板撑满 100% 全宽，极大提升复杂证据与任务表的阅读体验 |
| `h`（或输入 `/h`、`/header`） | **顶部 Header 三挡循环切换**：默认 **1 行极简条**（仅 70 列永不截断） ⇄ **完全隐藏**（0 行，100% 空间给看板） ⇄ **详细 4 行盒** |
| `↑` / `↓`（或 `j` / `k`） | 在当前聚焦区域上下选择任务、工具步骤或黑板证据条目 |
| `Enter`（或 `/evidence E1`） | 展开/折叠步骤详情，或直接弹出 `E1` 的原始证据查看窗口（显示文件路径、SHA-256 与真实响应） |
| `/steer T2 <补充说明>` | 给正在执行或疑似停滞的 `T2` 角色发送一段人工指导意见，恢复推进 |
| `/pause`（或按 `Ctrl+P`） | 暂停当前运行，将任务板和黑板状态完整保存到本地 `runs/<运行编号>/` |
| `/resume` | 从暂停处继续运行（先自动核对哪些工具已经产生磁盘证据，避免重复执行有副作用的操作） |
| `/cancel`（或按 `Ctrl+C`） | 停止任务，清理正在运行的工具进程，并根据目前已有的黑板证据输出一份**阶段性报告** |
| `/fault`（或 `/stall-demo`） | **一键演练异常与防幻觉门禁**：现场演练拦截虚假完成、拦截 `E-NONEXISTENT` 伪造引用以及 `T2` 疑似停滞预警 |
| `/report` | 随时切换到最终四分区安全分析报告全文视图（按 `Esc` 或 `q` 返回三区域看板） |
| `/quit`（或 `/q`） | 退出终端界面 |

---

### 5.3 窄终端与小窗口自适应设计（避免截断与拥挤）

为了彻底解决“小屏幕/分屏终端下三栏硬挤体验差”以及“顶部 Header 容易被截断”的问题，Aegis 采用了类似专业 TUI 工具（如 `lazygit`、`k9s`）的成熟机制：

1. **响应式自适应布局**：
   - 当终端较宽（`宽 ≥ 105` 且 `高 ≥ 28`）时，呈现标准的**三区域并列看板**；
   - 当终端狭窄或垂直高度不足（如在 VS Code 底部终端分屏）时，自动降级为**自适应全宽标签页模式**（Tab View），当前选中的看板占据 100% 满宽，按 `Tab` 或 `1`/`2`/`3` 瞬间切换，文字和表格不再被压缩。
2. **默认 1 行精简状态条**：
   - 默认抛弃臃肿的 4 行方框边框，精炼为一条 70 列以内的无框状态条：`Aegis │ 20261029-xxx │ ● 运行中 (00:31) │ 任务: 4/4 │ 成果: F:1 O:1 H:2 E:4 │ $0.0018 │ [h]详情`，省出 3 行高度，且在窄终端下绝不截断。按 `h` 可随时在极简、完全隐藏与详细盒之间切换。
3. **随时按 `z` 放大焦点窗口**：
   - 无论在何种分辨率下，按 `z` 都能立即让当前关注的区域放大到 100% 满屏，看完再按 `z` 还原。

---

## 6. 实现状态与验证结果

上述 5 步实现计划已全部完成（代码位于 [src/](file:///home/jinyuan/aegis/src/)），并使用真实 DeepSeek API 完成了端到端实测验证：

- **自包含运行环境**：Pi SDK、`pi-tui`、`pi-subagents` 及本地 Node.js 均内置于项目中，**无需在宿主系统安装全局 `pi`**。
- **凭据安全（NFR-06）**：DeepSeek Key 仅安全保存在被 Git 忽略的 `.runtime/pi-agent/auth.json`（权限 `0600`）。
- **实测性能**：在本地靶场测试中，5 次真实 DeepSeek API 调用（`deepseek/deepseek-flash`）全程耗时仅 **9~31 秒**，单次运行累计成本约 **\$0.0018 美元**（约合人民币 1 分钱）。
- **自动化产物**：每轮运行自动落盘 `runs/<运行号>/report.md`、`runs/<运行号>/result.json`、`runs/<运行号>/blackboard.jsonl` 与 `runs/<运行号>/evidence/` 原始证据文件。
