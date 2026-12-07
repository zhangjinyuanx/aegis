# Aegis 全局架构与文件导航索引 (Architecture & File Index)

> **面向协作者与 AI 编程助手**：Aegis 全面基于 **DeepSeek Harness (`@deepseek-ai/dsh`)** 插件化体系构建。本文档是项目的唯一权威架构索引，便于 AI 助手与协作者在 5 秒内精准定位任何模块与核心文件。

---

## 一、 AI 任务意图速查表 (Quick Finder by Task)

| 如果你的任务是... | 直接打开以下文件 | 对应职责说明 |
|:---|:---|:---|
| **修改/优化智能体提示词** | [worker.md](plugins/aegis-orchestrator/prompts/roles/worker.md)<br>[worker-wrapup.md](plugins/aegis-orchestrator/prompts/roles/worker-wrapup.md)<br>[lead.md](plugins/aegis-orchestrator/prompts/lead.md)<br>[verifier.md](plugins/aegis-orchestrator/prompts/roles/verifier.md)<br>[lead-summary-request.md](plugins/aegis-orchestrator/prompts/lead-summary-request.md)<br>[docs/designs/20-对标ARTEX的主副智能体职责划分与Prompt规约设计.md](docs/designs/20-对标ARTEX的主副智能体职责划分与Prompt规约设计.md)<br>[docs/designs/21-基于信度重估的高价值资产回溯与荒谬度熔断机制设计.md](docs/designs/21-基于信度重估的高价值资产回溯与荒谬度熔断机制设计.md)<br>[docs/designs/23-去完工偏见与中性停机机制设计-从complete_task到stop_task.md](docs/designs/23-去完工偏见与中性停机机制设计-从complete_task到stop_task.md) | 工兵攻坚心法、置信度分层、超时收尾兜底指令 (settleWrapUpPrompt)、Lead 战术规划、独立复核员、终审摘要提示词、对标 ARTEX“意图内走透/意图间绝对隔离”黄金平衡规约、高价值资产信度重估与荒谬死锁回溯熔断机制、中性停机与去完工偏见机制 |
| **调整命令与参数访问控制策略** | [docs/legacy/plugins/aegis-access-control/](docs/legacy/plugins/aegis-access-control/) | 【已归档至 Legacy】说明：白名单易致工兵阻塞、黑名单无法穷尽变异、参数两面性无法静态区分，已从主线卸除 |
| **调整任务调度流程与双图状态机** | [plugins/aegis-orchestrator/workflow.mjs](plugins/aegis-orchestrator/workflow.mjs)<br>[plugins/aegis-orchestrator/tools/handlers.mjs](plugins/aegis-orchestrator/tools/handlers.mjs)<br>[src/state/db.mjs](src/state/db.mjs)<br>[src/state/store.mjs](src/state/store.mjs)<br>[docs/designs/15-Lead主控智能体决策树与状态流转全景规约.md](docs/designs/15-Lead主控智能体决策树与状态流转全景规约.md)<br>[docs/designs/16-废除僵尸派发接口与收敛主控统一作战入口实施方案.md](docs/designs/16-废除僵尸派发接口与收敛主控统一作战入口实施方案.md)<br>[docs/designs/17-基于原生Mailbox信箱的工兵异步汇报与主控事件唤醒实施方案.md](docs/designs/17-基于原生Mailbox信箱的工兵异步汇报与主控事件唤醒实施方案.md)<br>[docs/designs/18-反技能手册清单化膨胀与主控排他性指引规约设计.md](docs/designs/18-反技能手册清单化膨胀与主控排他性指引规约设计.md)<br>[docs/designs/22-工兵抢占式打断唤醒与法定完成驱动生命周期重构方案.md](docs/designs/22-工兵抢占式打断唤醒与法定完成驱动生命周期重构方案.md)<br>[docs/designs/23-去完工偏见与中性停机机制设计-从complete_task到stop_task.md](docs/designs/23-去完工偏见与中性停机机制设计-从complete_task到stop_task.md)<br>[docs/designs/24-子智能体结项双重唤醒抑制与单一权威战报规约.md](docs/designs/24-子智能体结项双重唤醒抑制与单一权威战报规约.md) | 唯一调度心脏 `dispatchTaskWave`（只派发图中的 `READY` 节点）、`aegis_plan_tasks` 规划即自动派发作战接口、工兵抢占式打断唤醒与法定完成驱动生命周期重构、中性停机现场封存机制 (`aegis_stop_task`)、子智能体结项双重唤醒抑制与单一权威战报规约、反技能手册清单化膨胀纪律、主控排他性负向指引规约、废除僵尸接口 `aegis_dispatch_ready`、基于原生 `Mailbox` 信箱异步汇报与事件唤醒架构、SQLite 依赖级联解算、`syncAllTasksFromGraph` 图→内存回读、决策流程树与状态流转矩阵规约 |
| **修改准入审查与准出验收门禁** | [src/core/gates.mjs](src/core/gates.mjs)<br>[plugins/aegis-orchestrator/index.mjs](plugins/aegis-orchestrator/index.mjs)<br>[plugins/aegis-orchestrator/roles.mjs](plugins/aegis-orchestrator/roles.mjs) | 依赖就绪准入门禁 (`verifyAdmission`)、带证据 `[E#]` 准出验收门禁 (`verifyAcceptance`)、根会话工具面收紧 `restrictLeadSession`（Lead 无执行工具，只能建图+派兵） |
| **调整演练经验提炼与自进化 (ExpeL)** | [src/core/distill.mjs](src/core/distill.mjs)<br>[plugins/aegis-distill/index.mjs](plugins/aegis-distill/index.mjs)<br>[distill.md](plugins/aegis-distill/prompts/distill.md) | 真实 PoC/Oracle 提炼核心算法、ExpeL 状态机（ADD/AGREE/EDIT）、演练触发钩子与提示词 |
| **查阅/扩充安全战术手册 (Skills)** | [skills/](skills/)<br>[docs/legacy/skills-v1/](docs/legacy/skills-v1/) | 扁平单页原子技能库（`skills/*.md`，一跳直达，含 2 个战略总纲）；旧版二级结构归档于 `docs/legacy/skills-v1/` |
| **修改控制台前端界面与状态展示** | [plugins/aegis-console/client.js](plugins/aegis-console/client.js) | Harness 网页端独立嵌入的证据黑板与原件检视器弹窗（任务状态已统一归口右侧原生 Agent Teams 面板） |
| **执行或补充自动化测试套件** | [tests/lab-target-e2e.test.mjs](tests/lab-target-e2e.test.mjs)<br>[tests/fixtures/lab-server.mjs](tests/fixtures/lab-server.mjs)<br>[tests/root-session-plan.test.mjs](tests/root-session-plan.test.mjs)<br>[tests/dynamic-workflow.test.mjs](tests/dynamic-workflow.test.mjs)<br>[tests/distill.test.mjs](tests/distill.test.mjs)<br>[tests/graph-db.test.mjs](tests/graph-db.test.mjs) | 端到端工作流演练测试、知识提炼单测、SQLite 双图单测（当前 33 项全绿） |
| **配置运行环境与特权工具链** | [README.md#运行环境与安全工具链](README.md#运行环境与安全工具链)<br>[docs/environment-setup-checklist.md](docs/environment-setup-checklist.md) | Kali/Linux 渗透与取证工具链安装、智能体免交互特权执行（Sudo 免密 / NOPASSWD）配置、完整下载与依赖清单 |
| **启动环境与排查运行日志** | [scripts/dsh.sh](scripts/dsh.sh)<br>[scripts/harness-setup.mjs](scripts/harness-setup.mjs)<br>[config/harness/web.patch.yml](config/harness/web.patch.yml)<br>[docs/designs/19-开发约定与实战智能体指令解耦设计.md](docs/designs/19-开发约定与实战智能体指令解耦设计.md)<br>[runs/](runs/) | 一键挂载与启动 Harness、插件自动装配软链、DSH 运行时补丁配置（含 `agent-instructions` 屏蔽以彻底阻断开发约定泄露至实战智能体）、历次演练落盘的证据原件 `[E#]`、会话日志 `transcript.jsonl` 与报告 |
| **查阅外部参考系统 (ARTEX, Strix 等)** | [references/ARTEX/](references/ARTEX/)<br>[docs/research/ARTEX-INDEX.md](docs/research/ARTEX-INDEX.md)<br>[docs/research/ARTEX-source-architecture.md](docs/research/ARTEX-source-architecture.md)<br>[docs/designs/20-对标ARTEX的主副智能体职责划分与Prompt规约设计.md](docs/designs/20-对标ARTEX的主副智能体职责划分与Prompt规约设计.md) | 开源对标系统完整本地源码（PostgreSQL schema、Traffic 代理、Planner/Worker 核心 Prompt）、架构索引与机制精析 |

---

## 二、 系统架构全景图 (System Architecture)

```mermaid
flowchart TD
    User["用户开放目标\n(自然语言目标/靶场URL)"] --> Lead["Lead 规划大脑\n(plugins/aegis-orchestrator/prompts/lead.md)"]
    
    subgraph CoreEngine ["底层状态引擎与双图存储 (src/state/)"]
        GraphDB[("SQLite graph.db\n任务拓扑图 + 资产因果图")]
        Blackboard["态势黑板 blackboard.md\n(资产池/开放服务/捕获凭据)"]
        Store["AegisStateStore 状态机"]
    end

    Lead -->|"动态拆解任务链"| GraphDB
    GraphDB -->|"依赖就绪级联解算"| Scheduler["拓扑调度循环\n(workflow.mjs)"]

    subgraph Workers ["执行团队 (Harness Agent Teams)"]
        Worker["通用执行工兵 Worker\n(roles/worker.md)\n实测 observed vs 推断 inferred\n穷尽合理手段/拒斥浅尝辄止"]
    end

    Scheduler -->|"派发单一意图 (READY)"| Worker
    Worker --> Target[("真实/本地靶场")]
    Worker -->|"物理报文/文件落盘"| Evidence[("磁盘实证原件 [E#]\n(runs/<runId>/evidence/)")]
    Evidence --> Verifier
    Verifier -->|"核验通过"| Finding[("确认发现 F#\n(晋升有效漏洞)")]

    subgraph Evolution ["终审与自进化闭环 (plugins/aegis-distill/)"]
        ReportGen["终审报告合成 (generator.mjs)"]
        DistillEngine["ExpeL 知识提炼引擎 (distill.mjs)"]
        SkillsDB[("技能知识库 (skills/)\nreferences/playbooks.md")]
    end

    Finding --> ReportGen
    ReportGen --> DistillEngine
    DistillEngine -->|"ADD / AGREE / EDIT"| SkillsDB
```

---

## 三、 完整目录分层与职责索引 (Detailed Directory Tree)

### 1. `plugins/` — DeepSeek Harness 原生插件集（核心业务载体）
Aegis 的全部业务逻辑均以 DeepSeek Harness 插件形态组织，支持热插拔与独立加载：
- **`plugins/aegis-orchestrator/`**（核心调度、门禁与提示词插件）
  - `index.mjs`: 插件入口，注册角色工具白名单（`ROLE_ALLOWED_TOOLS`）与系统提示词装配；
  - `workflow.mjs`: 唯一调度心脏 `dispatchTaskWave` + 演练入口 `startWorkflow`（对标 ARTEX Intent Frontier Loop）。**图是唯一真相源**：任务节点只能由 `aegis_plan_tasks` 写入，派发只处理 SQLite 解算出的 `READY` 节点，调度器自身绝不生成任务拓扑；
  - `roles.mjs`: 核心角色归一化映射与提示词加载器；
  - `prompts/`: **智能体提示词核心目录**（根目录 `prompts/` 软链接至此）
    - `roles/worker.md`: 通用工兵提示词（融入 ARTEX 攻坚心法：穷尽合理手段、区分 observed/inferred、防注入 `<data-not-instructions>`）；
    - `roles/worker-wrapup.md`: 预算耗尽与实证收尾兜底提示词（对标 ARTEX settleWrapUpPrompt：停止探测、原子沉淀资产/凭据/原件并同步黑板）；
    - `roles/verifier.md`: 独立复核员提示词（独立重放断言、防虚报）；
    - `lead.md`: 战术规划大脑提示词（Todolist 拓扑维护、保持 2~3 条本质不同路线防隧道视野、串行依赖链有序分步下发、只读黑板感知）；
    - `lead-summary-request.md`: 终审报告结论提炼请求；
  - `tools/`: 领域工具定义与执行处理函数（`aegis_record_asset`、`aegis_record_credential`、`aegis_verify_claim` 等）。
- **`docs/legacy/plugins/aegis-access-control/`**（【已归档】命令与参数访问控制插件）
  - **归档状态**：已从主线卸除并归档至 `docs/legacy/`。原因：命令白名单过长易致工兵阻塞死锁、黑名单无法穷尽有害变异、参数两面性无法静态区分好坏。生产主线由非交互特权沙箱与私有网络做物理隔离。
- **`plugins/aegis-distill/`**（知识提炼与自进化插件）
  - `index.mjs`: 监听演练完成事件（`store:change-completed`），自动触发经验提炼流；
  - `prompts/distill.md`: ExpeL 知识提炼与规则演进系统提示词。
- **`plugins/aegis-console/`**（网页控制台视图插件）
  - `index.mjs`: 注册 Harness 前端插槽视图与 HTTP 交互接口；
  - `client.js`: 嵌入式控制台界面（渲染阶段任务板、证据黑板、报告检视）。

### 2. `src/` — 底层核心库与状态引擎（通用共享层）
- **`src/state/`**（数据持久化与双图）
  - `store.mjs`: `AegisStateStore` 核心状态机，驱动任务状态变更、证据落盘记录、指标汇总与黑板投射；
  - `db.mjs`: 基于 SQLite（`better-sqlite3`）的轻量双图存储引擎（`graph.db`），负责拓扑节点与依赖关系的级联解算。
- **`src/core/`**（门禁断言与核心算法）
  - `gates.mjs`: `verifyAdmission`（准入门禁：依赖前置校验）与 `verifyAcceptance`（准出验收门禁：实证原件校验）；
  - `distill.mjs`: 演练报告与状态提炼算法，实现 ExpeL 状态机（NEW/ADD, CONFIRM/AGREE, EDIT/ENRICH）及反哺写入 `playbooks.md`；
  - `monitor.mjs`: 证据原件生成、哈希校验与监控；
- **`src/report/`**（报告生成）
  - `generator.mjs`: 汇聚已核验发现（F#）与证据原件（E#），输出标准化终审安全评估报告 `report.md` 与结构化 `result.json`。

### 3. `skills/` — 扁平原子战术技能库（一跳直达）
按 DSH `skill-filesystem` 深度 1 平铺发现规范，取消套壳文件夹与二级 `references/playbooks.md`；旧版二级结构完整备份于 [docs/legacy/skills-v1/](docs/legacy/skills-v1/)。

- **4 个战略总纲**（纯决策心法，零具体命令/文件名）：
  - `web.md`（Web 审计总策略）、`nday.md`（Nday 已知漏洞挖掘总策略）、`0day-blackbox.md`（纯黑盒未知漏洞挖掘总策略）、`privesc.md`（本地提权与横向总策略）
- **45 个扁平原子技能**（文件名即主题，极简 `description`，单页 12~30 行含口诀+核心命令+判据）：
  - **侦察与信息发现**：`nmap-scan`、`service-fingerprint`、`web-fuzzing`、`vhost-dns`、`source-backup-leak`、`site-clues`、`file-retrieval`、`js-secrets-and-routes`、`openapi-swagger`、`graphql`、`websocket`
  - **Web 与应用审计**：`sqli`、`nosqli`、`idor-bola`、`ssrf`、`path-traversal`、`xss-csrf-cors`、`param-discovery`、`host-header-cache`、`upload-audit`、`file-inclusion`、`ssti`、`xxe`、`deserialization`、`command-injection`
  - **认证与凭据**：`auth-and-lockout`、`jwt-audit`、`credential-reuse`
  - **非 Web 服务与 CVE**：`smb-nfs`、`ftp-rsync-snmp`、`redis-audit`、`database-audit`、`docker-api`、`cve-lookup`
  - **通道、隧道与主机提权**：`channel-consolidation`、`tunneling-pivoting`、`linux-suid-sudo`、`linux-cron-caps`、`rbash-escape`、`windows-privesc`
  - **取证、日志与二进制**：`stego-carving`、`hash-cracking`、`pcap-memory`、`log-audit`、`binary-audit`

#### 3.2 能力观察名单（未立项，出现真实信号再晋升为技能）

| 观察项 | 晋升触发 |
| :--- | :--- |
| `crypto-attack` | 目标给出 `n/e/c`、密文块、加密 oracle 或随机数输出 |
| `web-logic-race` | 余额/库存/优惠券/限额接口或多步业务流程 |
| OAuth / 2FA 绕过 | 出现 OAuth 授权流、2FA 校验接口或设备码流程 |
| 开放重定向 / mass assignment | 跳转参数、注册/资料更新接口接受额外字段 |
| CMS 专项 | 识别出 WordPress/Joomla/Drupal 且需要插件/用户枚举 |
| WAF 指纹与绕过 | 请求被统一拦截页/403，需要识别厂商并换编码 |
| GraphQL 授权/注入 | introspection 后发现 mutation/对象级查询 |
| WebSocket 消息注入 | 101 握手成功且消息体承载业务指令 |
| request smuggling | 前端代理 + 后端解析不一致链路 |
| subdomain takeover | 授权目标是域名且存在 CNAME 悬空 |
| AD 全链 | 域环境（88/389/445/5985 组合 + 域账号） |

> 已补（2026-11-19 第三批）：JS 密钥/源码映射、源码/备份/VCS 泄露、隐藏参数/参数污染、Host 头/缓存投毒、NoSQL 注入。观察名单的判定依据与回扫数据见 `docs/designs/60-常规渗透测试技能缺漏审计与参考库补全方案.md` §12、§14。

> 体外参考库检索：`references/EXTRACTED-INDEX.md`（分域矿脉索引）+ `scripts/mine-extracted.py --summary/--search/--domain`（13,650 条 index.csv 检索，带 23% 幻影行告警）。

### 4. `config/` — 运行配置文件
- **`config/harness/`**: DeepSeek Harness 运行时 Profile 补丁
  - `web.patch.yml`: 网页端加载配置（加载全部 3 个 Aegis 核心安全插件并挂载技能库）；
  - `headless.patch.yml`: Headless 自动化批处理测试配置；
- **`config/chatgpt.patch.yml`**: 模型网关服务映射补丁。

### 5. `scripts/` — 运行、测试与评测脚本
- **`scripts/aegis.sh`**: 系统主启动入口（`npm start`，默认转发至 `dsh.sh web --no-open`）；
- **`scripts/dsh.sh`**: 启动 DeepSeek Harness 的统一入口脚本；
- **`scripts/harness-setup.mjs`**: 自动将 `plugins/` 软链接挂载到 Harness profiles，并同步技能库；
- **`scripts/runtime.sh`**: 初始化 DSH 环境变量与 `node_modules` 依赖路径；
- **`scripts/eval-blind.mjs`**: 真实模型盲测与靶场实战评测执行器（`npm run eval`）。

### 6. `tests/` — 自动化单测与工作流验证
所有测试使用 Node.js 原生测试运行器（`node --test`），100% 通过：
- `tests/dynamic-workflow.test.mjs`: 动态拓扑任务图演练、原生 Agent Teams 交互与态势投影测试；
- `tests/root-session-plan.test.mjs`: 根会话（聊天 Lead 路径）建图-派兵闭环：断言任务落 `graph.db`、依赖锁住下游、首轮只派发就绪节点；
- `tests/lab-target-e2e.test.mjs`: 真实靶场端到端。每次测试由 `tests/fixtures/serve-lab-target.mjs` 在**独立进程**里起一个 ephemeral 端口的 headless 靶场（`lab-server.mjs`，内埋 IDOR / 越权导出 / 路径穿越 三个洞），工兵必须用真实 `curl` 打通并落 `E#`，任何与证据不符或没有磁盘原件的结论都会被门禁驳回；
- `tests/access-control.test.mjs`: 访问控制插件白名单、高危命令拦截与防自篡改单测；
- `tests/distill.test.mjs`: 核心知识提炼算法与真实 PoC/Oracle 提取测试；
- `tests/distill-plugin.test.mjs`: 提炼插件与演练完成事件联动测试；
- `tests/graph-db.test.mjs`: SQLite 双图引擎节点操作与 SQL 级联解算单测。

### 7. `docs/legacy/` — 历史版本归档
- **`docs/legacy/pi/`**: 早期基于 Pi SDK 的独立控制台实现、测试、脚本与配置归档（保留审阅价值，主线已不再使用）。

---

## 四、 核心启动与测试命令速查

```bash
# 1. 运行核心自动化测试套件 (10 项全部通过)
npm test

# 2. 启动 DeepSeek Harness 网页图形控制台 (默认端口 3080)
npm start
# 或等价命令：
npm run web

# 3. 启动 Headless 自动化测试流水线
npm run harness:cli
```

