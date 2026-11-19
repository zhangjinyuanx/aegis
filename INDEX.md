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
| **查阅/扩充安全战术手册 (Skills)** | [skills/web-inspect/](skills/web-inspect/)<br>[skills/recon/](skills/recon/)<br>[skills/log-review/](skills/log-review/)<br>[skills/api-recon/](skills/api-recon/)<br>[skills/forensics-stego/](skills/forensics-stego/) | 渐进式暴露的战术规范（`SKILL.md`）与沉淀的实战利用手册（`references/playbooks.md`） |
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

### 3. `skills/` — 战术技能库与参考手册（渐进式暴露）
遵循渐进式暴露规范（主文档 `SKILL.md` 保持在 100 行内，具体战术与 PoC 沉淀在 `references/playbooks.md`）：
- **`skills/web-inspect/`**: Web 接口安全测试、IDOR 越权、SQLi、路径遍历、XSS/CSRF/CORS 客户端侧验证；
- **`skills/web-rce/`**: 文件上传绕过、LFI→RCE、日志投毒、SSTI、XXE、反序列化识别与 webshell 验证；
- **`skills/recon/`**: 快速网络资产侦察、端口扫描、服务指纹识别、vhost/子域/DNS 线索、离线 searchsploit 检索；
- **`skills/credential-attack/`**: 口令锁定探测、有界爆破与喷洒、SSH 用户名枚举、HTTP Basic/表单认证、JWT 伪造与凭据复用；
- **`skills/service-exploit/`**: 非 Web 服务利用（SMB/NFS/FTP/Redis/MySQL/PostgreSQL/MSSQL/rsync/SNMP/Docker API）；
- **`skills/linux-privesc/`**: Linux 本地提权与权限审计、SUID/SGID 特权二进制检索、Sudo 错配、Capabilities、容器逃逸、计划任务与多级隧道；
- **`skills/windows-privesc/`**: Windows 枚举基线、凭据猎取、服务/令牌提权与域内低成本三件套；
- **`skills/log-review/`**: 入侵日志审计、时序还原、401/403 过滤与敏感 200 访问提纯；
- **`skills/api-recon/`**: 前端单页应用 (SPA) 接口提取、客户端 Stub 展开、Swagger/GraphQL/WebSocket 面发现；
- **`skills/forensics-stego/`**: 复合多媒体隐写分析、高熵区探测、加密隐藏卷取证、离线 Hash 破解与 PCAP 流量取证；
- **`skills/binary-bof/`**: 二进制可执行文件静态逆向、编译安全缓解机制（NX/PIE/Canary）检查、无交互 GDB 批量调试与栈溢出偏移推导；
- **`skills/cve-exploit/`**: 已知 CVE 离线检索、PoC 审计编译、受控验证与中间件指纹→版本→CVE 链。

#### 3.1 技能路由速查（维护者参考）

> **注意**：本表不会被自动注入上下文。Lead 每轮真正看到的是 `<available_skills>` 中每个技能的 `description`（含「触发：」）；本表仅用于新增/修改技能时自查信号是否互斥，避免两个技能抢同一触发语。

| 观测信号 | 首选技能 | 边界说明 |
| :--- | :--- | :--- |
| 新端口/Banner/服务指纹/目录枚举/vhost、401/403 认证面、源码/备份/VCS 泄露 | `recon` | 只做“发现与识别”，不读共享、不试口令 |
| SMB/NFS/FTP/Redis/MySQL/PG/MSSQL/Mongo/rsync/SNMP/Docker API 的匿名或默认访问 | `service-exploit` | 一旦进入“读共享/列库/写文件”即归此技能 |
| 登录表单、401/Basic、JWT、SSH/FTP/SMB 认证、可在线验证的凭据 | `credential-attack` | 口令猜测/喷洒/令牌伪造归此技能；离线哈希归 `forensics-stego` |
| Web 参数注入（SQLi/NoSQL/SSRF）、IDOR、路径穿越、大文件拉取、隐藏参数、Host 头/缓存投毒 | `web-inspect` | 只读语义优先；命令注入/执行归 `web-rce` |
| 命令拼接参数、上传点、`?file=`/`?page=`/`?template=`、XML、序列化数据 | `web-rce` | 一旦涉及“执行/包含/写马”即归此技能 |
| 拿到 Shell、SUID/Sudo、capabilities、回环端口 | `linux-privesc` | 身份跃迁后重扫基线 |
| 已取得 Windows 低权 Shell/WinRM 凭据、服务路径/计划任务/注册表可写 | `windows-privesc` | 裸 445/5985 先归 `recon`/`service-exploit` |
| 组件版本、中间件默认页、老内核 | `cve-exploit` | 只做检索与受控验证 |
| 可疑文件、隐写、加密卷、哈希、PCAP、内存镜像 | `forensics-stego` | 离线分析为主 |
| 审计主机日志、攻击时间线 | `log-review` | 只读审计 |
| JS Bundle/SPA、GraphQL/OpenAPI/WebSocket、JS 密钥/源码映射 | `api-recon` | 只做接口面与密钥发现 |
| 未知二进制、checksec、崩溃点、格式化字符串、堆溢出 | `binary-bof` | 先静态后动态 |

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

