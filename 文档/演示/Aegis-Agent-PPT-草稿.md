# Aegis — PPT 正文与双语备讲

每页包含 PPT 正文、提词要点（原讲稿，原文保留）、新增英文讲稿、中英双语要点，以及按类型整理的中英双语问答。按主讲人的职责和展示逻辑排列，页码按展示顺序连续编号。

使用方式：英文讲稿以每页的主题问题开场，接着解释内容，并衔接下一页或下一位主讲人。提词要点保留原讲稿，用于脱稿提示；双语要点和 135 组问答用于备讲。

| 主讲人 | Slide 编号 |
| --- | --- |
| 张锦原 / Jinyuan Zhang | 1, 2, 3, 4, 5, 6 |
| 刘家壮 / Jiazhuang Liu | 7, 8, 9, 10, 11, 12 |
| 张博辰 / Bochen Zhang | 13, 14 |
| 陈城 / Cheng Chen | 15, 16 |
| 张锦原 / Jinyuan Zhang | 17, 18, 19 |

---

## Slide 1 — Aegis

主讲人：张锦原 / Jinyuan Zhang

### PPT 正文

A General-Purpose Autonomous Cybersecurity Agent

Supervisor and Client: XU Xiang

Team: Zhang Jinyuan, Zhang Bochen, Liu Jiazhuang, Chen Cheng

### 提词要点 / Speaking Points

Good morning. We are presenting Aegis, a general-purpose autonomous cybersecurity agent. XU Xiang is our supervisor and client.

### 英文讲稿 / Presentation Script

What is Aegis, and how could it help with security work? Aegis is our general-purpose autonomous cybersecurity agent project. XU Xiang is our supervisor and client. We want to build a system that helps people plan security tasks, use tools, and check the evidence behind the results. I will begin with our users and their needs, then explain the tasks we want Aegis to support.

### 要点 / Key Points

- **中：**项目定位是通用自主网络安全 Agent。
  **EN:** The project proposes a general-purpose autonomous cybersecurity agent.

- **中：**后续页面说明任务范围、协作架构及评测计划。
  **EN:** The following slides define its missions, collaboration architecture, and evaluation plan.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **概念 / Concept**  
   **问：**什么是 Agent？它与普通聊天模型有什么区别？  
   **Q:** What is an agent, and how does it differ from a chat model?  
   **答：**这里的 Agent 会在软件流程中规划步骤、调用工具并使用结果，而不只是生成文字。  
   **A:** Here, an agent plans steps, calls tools, and uses their results within a software workflow.

2. **范围 / Scope**  
   **问：**“通用”是否表示什么安全任务都能做？  
   **Q:** Does general-purpose mean it can do every security task?  
   **答：**不是。本项目范围是三类安全任务及其组合，通过同一入口请求。  
   **A:** Our scope covers three security task types and their combinations through one interface.

3. **概念 / Concept**  
   **问：**“自主”是否意味着没有人参与？  
   **Q:** Does autonomous mean no human involvement?  
   **答：**不是。用户设定目标和范围，系统执行步骤；用户仍可指导、停止和审查工作。  
   **A:** Users set goals and scope. The system carries out steps, while users can guide, stop, and review the work.

4. **定位 / Position**  
   **问：**你们是在训练一个新的大模型吗？  
   **Q:** Are you training a new language model?  
   **答：**不是。我们用现有模型和 Pi SDK，开发安全工具接入、协作、知识与审查流程。  
   **A:** We use existing models and Pi SDK to build security tool connections, coordination, knowledge support, and review.

5. **职责 / Responsibility**  
   **问：**导师和客户为什么是同一个人？  
   **Q:** Why is the supervisor also the client?  
   **答：**XU Xiang 既指导项目，也提供需求和反馈，并参与交付结果的审查。  
   **A:** XU Xiang guides the project, provides requirements and feedback, and reviews the delivered work.

6. **进展 / Progress**  
   **问：**目前有什么已经验证的内容？  
   **Q:** What has been checked so far?  
   **答：**已有 Pi 小型案例验证角色、异步取证、验收、中断与续接，以及一道 NYU 基线题；这些还不代表完整 Aegis 已通过验证。  
   **A:** Our Pi tests cover roles, asynchronous work, acceptance, and interruption and resume. We also tested one NYU baseline case. These do not validate the full Aegis system.

备讲核对来源：[Pi 实测记录](../../docs/research/deepseek-framework-verification-20261018.md)、[NYU 基线首次测试](../../docs/nyu-baseline-smoke-tests.md)。

---

## Slide 2 — Target Users

主讲人：张锦原 / Jinyuan Zhang

### PPT 正文

WHO WILL USE AEGIS?

**Shared Need:** Handle many investigation steps and large amounts of data within limited time.

| Target Users | Main Needs |
| --- | --- |
| Security analysts | Investigate security problems and check evidence. |
| Penetration testers | Test weaknesses and paths to an agreed goal. |
| Incident responders | Understand attacks and plan a response. |
| Security operations centre (SOC) teams | Review logs and alerts during investigations. |

**Human–Agent Collaboration:** Users set goals, guide the work, and review results. Aegis uses tools and organizes evidence.

### 提词要点 / Speaking Points

Our intended users are security analysts, penetration testers, incident responders, and SOC teams. They need to handle many investigation steps and large amounts of data. Aegis will help run tools and collect evidence. Users guide the work and decide what action to take.

### 英文讲稿 / Presentation Script

So, who will use Aegis, and what help do they need? Aegis is for security analysts, penetration testers, incident responders, and SOC teams. Their work often involves many steps and a lot of logs or tool output. Going through all of this takes time, especially when information comes from different places. We want Aegis to help run tools and organize the evidence. The user will still set the goal, guide the work, and decide what action to take. This is the human–agent collaboration we want to support.

### 要点 / Key Points

- **中：**目标用户是安全分析人员、渗透测试人员、应急响应人员和 SOC 团队，其工作需要处理大量步骤、日志与证据。
  **EN:** The target users are security analysts, penetration testers, incident responders, and SOC teams whose work involves many steps, logs, and evidence.

- **中：**系统辅助人员执行任务和整理证据，用户设定目标、指导调查、审查结果并决定后续行动。
  **EN:** The system helps with tasks and evidence; users set goals, guide investigations, review results, and choose further action.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **概念 / Concept**  
   **问：**SOC 是什么？  
   **Q:** What is a SOC?  
   **答：**SOC 是 Security Operations Centre，负责监测安全事件、分析告警并协调响应。  
   **A:** SOC means Security Operations Centre. Its team monitors security events, investigates alerts, and supports response.

2. **用户 / Users**  
   **问：**这四类用户是否有重叠？  
   **Q:** Do these user groups overlap?  
   **答：**有。SOC 是团队类型，其成员可能就是安全分析或应急响应人员。  
   **A:** Yes. A SOC is a team, and its members may be security analysts or incident responders.

3. **必要性 / Rationale**  
   **问：**他们已经有安全工具，为什么还需要 Aegis？  
   **Q:** Why do users need Aegis if they already have security tools?  
   **答：**工具完成具体操作；Aegis 计划帮助连接步骤、处理结果并保存证据，减少手工协调。  
   **A:** Tools perform specific actions. Aegis aims to connect steps, use results, and keep evidence with less manual coordination.

4. **交互 / Interaction**  
   **问：**用户需要提供什么？  
   **Q:** What does a user need to provide?  
   **答：**目标、任务目的和允许的范围；应急响应通常还需要日志。缺少必要信息时，系统应追问。  
   **A:** The user provides the goal, target, and allowed scope. Incident response also needs logs. The system should ask for missing inputs.

5. **边界 / Boundaries**  
   **问：**这是给没有安全知识的人使用的吗？  
   **Q:** Is this designed for people with no security knowledge?  
   **答：**主要面向安全从业人员。自然语言入口降低操作负担，但结果仍需要专业判断。  
   **A:** The main users are security practitioners. Natural language makes task requests easier, but results still need informed judgment.

6. **证据 / Evidence**  
   **问：**如何证明这些用户真的需要系统？  
   **Q:** How will you show that these users need the system?  
   **答：**目前需求来自客户指导和任务分析。我们还需要通过案例演示和反馈检查实际价值，不能将预期价值当作已验证效果。  
   **A:** Current needs come from client guidance and task analysis. We still need demonstrations and feedback to check the practical value.

---

## Slide 3 — Three Missions, One Shared Framework

主讲人：张锦原 / Jinyuan Zhang

### PPT 正文

CORE CAPABILITIES

**One interface:** Request one mission or combine several in a single request.

| Mission | Goal | Output |
| --- | --- | --- |
| Vulnerability Discovery | Find and verify flaws through external testing. | Flaw location, trigger conditions, and PoC evidence. |
| Penetration Testing | Test attack paths towards an agreed goal. | Exploit chain and evidence that the goal was reached. |
| Incident Response | Use logs to understand attacks. | Attack timeline and mitigation tips. |

### 提词要点 / Speaking Points

Aegis will support three task types. Vulnerability discovery looks for flaws and checks them with a proof of concept, or PoC. Penetration testing follows attack paths towards an agreed goal. Incident response uses logs to explain attacks and suggest actions. Users can request one task type or combine several through the same interface, using the Skills and tools needed for each task.

### 英文讲稿 / Presentation Script

What security tasks should Aegis handle for these users? We plan to support three types of security work. Vulnerability discovery finds flaws and checks them with a proof of concept, or PoC. Penetration testing follows attack paths towards an agreed goal. Incident response uses logs to explain an attack and suggest a response. A user can request one type or combine several through the same interface. For example, they could ask the system to find a weakness and then test whether it leads to an agreed goal. The tasks share planning and evidence records.

### 要点 / Key Points

- **中：**三类任务可单独请求或组合请求，共用规划、证据记录和审查流程。
  **EN:** Users can request one mission or combine missions through shared planning, evidence records, and review.

- **中：**漏洞挖掘验证缺陷，渗透测试检验攻击路径，应急响应还原事件。
  **EN:** Discovery verifies flaws, penetration testing checks attack paths, and incident response reconstructs events.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **概念 / Concept**  
   **问：**漏洞挖掘与渗透测试有什么区别？  
   **Q:** How do vulnerability discovery and penetration testing differ?  
   **答：**漏洞挖掘确认具体缺陷及触发条件；渗透测试围绕约定目标检查攻击路径，可能利用多个缺陷。  
   **A:** Discovery checks a specific flaw and its trigger. Penetration testing checks a path towards an agreed goal and may use several flaws.

2. **概念 / Concept**  
   **问：**PoC 是什么？  
   **Q:** What is a PoC?  
   **答：**PoC 是 Proof of Concept，是用于展示和复现具体漏洞的最小示例或步骤。  
   **A:** PoC means proof of concept: a small example or set of steps that demonstrates a specific vulnerability.

3. **范围 / Scope**  
   **问：**为什么叫黑盒漏洞挖掘？  
   **Q:** Why is the discovery process called black-box testing?  
   **答：**Agent 根据目标的外部行为测试，不读取目标源码或内部答案。  
   **A:** The agent tests the target through its external behaviour, without reading its source code or internal answers.

4. **范围 / Scope**  
   **问：**应急响应会自动封禁账号或修改业务系统吗？  
   **Q:** Will incident response block accounts or change live systems?  
   **答：**本项目提供日志分析、攻击时间线和建议，实际业务处置由人员决定。  
   **A:** Our scope covers log analysis, attack timelines, and advice. People decide what action to take on live systems.

5. **示例 / Example**  
   **问：**能举一个组合任务的例子吗？  
   **Q:** Can you give an example of a combined request?  
   **答：**例如：检查靶场漏洞、验证能否达到指定目标，再分析对应日志。三个部分按所需输入和顺序执行。  
   **A:** For example: find a lab flaw, test whether it reaches a target goal, then analyse the related logs. Each part follows its input needs.

6. **必要性 / Rationale**  
   **问：**三个独立工具也能做，统一系统有什么价值？  
   **Q:** Why combine these tasks if separate tools can do them?  
   **答：**用户可用同一入口说明目标，复用进度、证据和报告流程，减少切换与重复整理。  
   **A:** Users can share goals through one interface and reuse progress, evidence, and reporting across tasks.

7. **结果 / Results**  
   **问：**没有发现漏洞是否证明目标安全？  
   **Q:** Does finding no vulnerability prove the target is secure?  
   **答：**不能。报告应说明已执行的检查、覆盖范围和未解决问题。  
   **A:** No. The report should state what was checked, the coverage, and any unresolved questions.

---

## Slide 4 — Related Work and Our Approach

主讲人：张锦原 / Jinyuan Zhang

### PPT 正文

EXISTING SYSTEMS AND OUR FOCUS

| System | Main Approach |
| --- | --- |
| NYU CTF Baseline | One agent handles reasoning, tool use, and task completion. |
| ARTEX | Multiple agents support penetration testing, shared records, and reports. |
| Aegis (Proposed) | Three security mission types in one workflow, with a dedicated Verifier. |

**Our Focus:** Combined requests, shared evidence, and clear review responsibilities.

### 提词要点 / Speaking Points

The NYU CTF baseline uses one agent to reason and use tools. ARTEX uses multiple agents for penetration testing, with shared records and reports. Aegis focuses on three task types and combined requests. It also has a dedicated Verifier to check task readiness, results, and the final report.

### 英文讲稿 / Presentation Script

What can we learn from existing systems, and what is our focus? To shape our design, we looked at two existing systems. The NYU CTF baseline uses one agent to reason and use tools. ARTEX uses several agents for penetration testing, with shared records and reports. Our focus is to bring three security task types into one workflow, including combined requests. We also plan a dedicated Verifier. Its job is to check task readiness, results, and the final report, so review has a clear place in the process.

### 要点 / Key Points

- **中：**NYU 提供单 Agent 对照思路；ARTEX 已具备多 Agent、共享记录与报告功能。
  **EN:** NYU provides a single-agent comparison; ARTEX already has multiple agents, shared records, and reports.

- **中：**Aegis 的重点是三类任务及其组合，以及明确的专职审查职责。
  **EN:** Aegis focuses on three mission types and combined requests, with a dedicated review role.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **概念 / Concept**  
   **问：**NYU CTF 基线是什么？  
   **Q:** What is the NYU CTF baseline?  
   **答：**它是用于安全挑战的一套单 Agent 系统。本项目把它作为对照起点。  
   **A:** It is a single-agent system for security challenges. We use it as the starting point for our comparison.

2. **事实 / Facts**  
   **问：**ARTEX 会生成报告吗？  
   **Q:** Does ARTEX generate reports?  
   **答：**会。已检查的版本有 Reporter 和报告输出，因此报告生成不是 Aegis 独有的功能。  
   **A:** Yes. The version we inspected has a Reporter and report outputs. Reporting is not unique to Aegis.

3. **差异 / Difference**  
   **问：**ARTEX 没有 Verifier，是否意味着没有验证？  
   **Q:** Does the lack of the same Verifier role mean ARTEX has no checks?  
   **答：**不是。它已有验证机制；Aegis 的计划是将任务准备、结果和报告审查统一交给明确的专职角色。  
   **A:** No. ARTEX already has checks. Aegis plans one clear role for task readiness, result review, and final report review.

4. **合理性 / Rationale**  
   **问：**为什么不直接扩展 ARTEX？  
   **Q:** Why not simply extend ARTEX?  
   **答：**这也是可行方向。当前选择 Pi SDK + pi-subagents，复用角色配置和运行控制，开发我们的安全协作与审查流程。  
   **A:** That is a possible route. We chose Pi SDK with pi-subagents to reuse role settings and run controls while developing our security workflow.

5. **论证 / Evidence**  
   **问：**你们能说 Aegis 比 ARTEX 更好吗？  
   **Q:** Can you claim that Aegis is better than ARTEX?  
   **答：**现在不能。这里比较设计重点，没有完成证明整体性能更好的对比实验。  
   **A:** Not yet. We are comparing design choices, without evidence that Aegis performs better overall.

6. **依据 / Sources**  
   **问：**这些 ARTEX 判断依据哪个版本？  
   **Q:** Which ARTEX version supports these statements?  
   **答：**依据本地研究记录固定的源码提交 f66ac54；结论限定于检查过的版本和默认流程。  
   **A:** They refer to the source snapshot recorded in our review, commit f66ac54, and its default workflow.

7. **可行性 / Feasibility**  
   **问：**NYU 基线是否已经在你们环境中运行？  
   **Q:** Has the NYU baseline run in your environment?  
   **答：**已有一道开发题成功运行的记录。这只证明基本运行链路，不能推出整体成功率。  
   **A:** Our records include one successful development case. This checks the basic setup, not the overall success rate.

备讲核对来源：[ARTEX 固定版本源码审查](../../docs/research/ARTEX-source-architecture.md)、[NYU 基线首次测试](../../docs/nyu-baseline-smoke-tests.md)。

---

## Slide 5 — Choosing the Right Framework

主讲人：张锦原 / Jinyuan Zhang

### PPT 正文

FRAMEWORK EVALUATION

| Feature | Pi SDK + pi-subagents | DeepSeek Harness + Team |
| --- | --- | --- |
| Role files: prompts, tools, Skills | Yes | No direct Team role selection; add code |
| Asynchronous work | Yes: workflow and run APIs | Yes: Team services |
| Linked task and session records | Yes: Missions | Yes: Team records |
| Configurable acceptance checks | Yes: background check commands | Add check code |
| Web task board | No built-in Web board | Yes: read-only board |

**We choose Pi SDK + pi-subagents for role files and configurable acceptance checks.** We will build the Aegis interface and security review rules.

### 提词要点 / Speaking Points

We choose Pi SDK with pi-subagents. Both options support asynchronous work and saved task records. Pi provides role files and commands to check background results before acceptance. Harness provides a Web task board. We choose Pi to configure our security roles and checks, and will build our own interface.

### 英文讲稿 / Presentation Script

With this design in mind, which framework should we use? We chose Pi SDK with pi-subagents. Both Pi and Harness support asynchronous work and saved task records. Pi gives us role files for prompts, tools, and Skills. It also lets us run configured commands to check background results before acceptance. These features match our need for different security roles and required reviews. Harness has a Web task board. With Pi, we will build our own interface and add the security checks that Aegis needs.

### 要点 / Key Points

- **中：**Pi 提供角色文件和可配置的后台验收命令，适合维护不同安全角色并接入检查规则。
  **EN:** Pi provides role files and configurable background checks for our security roles and review rules.

- **中：**两边都有异步运行、关联记录、中断续接和程序调度接口；这些不是 Pi 独有的优势。
  **EN:** Both support asynchronous work, linked records, interruption, continuation, and control through code.

- **中：**Harness 已有只读 Web 任务板；Pi 方案需要我们开发 Aegis 界面。两边都需要项目自己的安全证据和强制审查规则。
  **EN:** Harness includes a read-only Web task board. We will build the Aegis interface on Pi. Both need our security evidence and review rules.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **概念 / Concept**  
   **问：**框架和模型有什么区别？  
   **Q:** What is the difference between the framework and the model?  
   **答：**模型生成决策或文字；框架管理会话、工具和执行记录。  
   **A:** The model produces decisions or text. The framework manages sessions, tools, and execution records.

2. **选型 / Choice**  
   **问：**为什么选择 Pi SDK + pi-subagents？  
   **Q:** Why choose Pi SDK with pi-subagents?  
   **答：**角色文件直接配置提示词、工具和 Skills；后台验收可调用我们配置的检查命令。这对应不同安全角色与结果审查两项核心需求。  
   **A:** Role files set prompts, tools, and Skills. Background acceptance can run our check commands. These support our different security roles and result reviews.

3. **质疑 / Challenge**  
   **问：**Harness 不也有这些能力吗？  
   **Q:** Does Harness also support this kind of work?  
   **答：**Harness 有异步、任务记录和程序接口。但所查 Team 创建入口没有直接选择角色配置的参数，角色工具限制和证据验收需要接入代码。  
   **A:** Harness has asynchronous work, task records, and program interfaces. Its tested Team entry has no direct role-preset selection; role tool limits and evidence checks need integration code.

4. **风险 / Risk**  
   **问：**扩展更新或验收机制不生效怎么办？  
   **Q:** What if an update breaks the extension or its checks?  
   **答：**固定兼容版本，用已验证的后台入口执行验收，并保留 Aegis 自己的证据门禁。  
   **A:** Pin compatible versions, use the tested background entry for acceptance, and keep Aegis evidence checks in code.

5. **概念 / Concept**  
   **问：**选 Pi 是否就要更换模型？  
   **Q:** Does choosing Pi mean changing the model?  
   **答：**不需要。框架和模型分开选择；计划仍是 ChatGPT 订阅接入和备用 DeepSeek API。  
   **A:** No. We choose the framework and model separately. We still plan ChatGPT subscription access and a backup DeepSeek API.

6. **开发 / Development**  
   **问：**扩展已有多 Agent，你们还要做什么？  
   **Q:** What remains to build if the extension already supports multiple agents?  
   **答：**安全工具、角色与 Skills、证据黑板、强制审查、恢复策略和用户入口。  
   **A:** Security tools, roles and Skills, the evidence blackboard, required reviews, recovery rules, and the user interface.

备讲核对来源：[当前选型](../../docs/research/pi-extensions-vs-harness.md)、[Pi 实测](../../docs/research/deepseek-framework-verification-20261018.md)、[Harness 实测](../../docs/research/harness-framework-verification-20261018.md)。表格限定于已检查版本与 Team 入口；Harness 普通 subagent 已有 preset 选择，不能概括为整个框架没有角色配置。Pi 的可配置检查也不等于已完成 Aegis 的安全验收。

---

## Slide 6 — Tools and Lab Target Environment

主讲人：张锦原 / Jinyuan Zhang

### PPT 正文

SETUP

| Environment | Purpose | Setup |
| --- | --- | --- |
| Kali Linux (Execution) | Runs the agent and security tools. | Ready-to-use tools, such as nmap and sqlmap.<br>Tool versions recorded in agent settings. |
| Lab Target (Assessment) | Separate system running the applications we test. | Planned setup: an isolated virtual machine (VM), reached over the network.<br>Internal lab answers will not be provided to the agents. |

### 提词要点 / Speaking Points

Kali Linux runs the agent and security tools. The target runs in a separate virtual machine that we can reset between tests. Agents cannot access lab answers. Incident response uses prepared logs. Jiazhuang will now explain the system design.

### 英文讲稿 / Presentation Script

With the framework chosen, where will we run and test Aegis? Our test setup will have two parts. Kali Linux will run Aegis and the security tools. A separate virtual machine will be the lab target, so we can reset it between tests. This helps us keep test conditions consistent. Agents will not see the lab answers. For incident response, we will use prepared logs. With this setup in place, Jiazhuang will explain why we use several agents and how they work together.

### 要点 / Key Points

- **中：**Kali 运行 Agent 与安全工具，独立靶机承载被测应用。
  **EN:** Kali runs the agent and security tools; a separate target hosts the assessed applications.

- **中：**记录工具版本，通过网络访问靶机，并排除内部答案。
  **EN:** Record tool versions, access the target over the network, and exclude internal answers.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **概念 / Concept**  
   **问：**为什么使用 Kali Linux？  
   **Q:** Why use Kali Linux?  
   **答：**它方便部署常见安全工具。我们仍需检查具体工具的版本、依赖和使用条件。  
   **A:** It provides a practical environment for common security tools. We still need to check versions, dependencies, and setup.

2. **概念 / Concept**  
   **问：**nmap 和 sqlmap 分别做什么？  
   **Q:** What do nmap and sqlmap do?  
   **答：**nmap 用于发现网络主机与服务；sqlmap 用于检测和验证 SQL 注入问题。  
   **A:** Nmap discovers network hosts and services. Sqlmap helps test and verify SQL injection issues.

3. **合理性 / Rationale**  
   **问：**为什么靶机和 Agent 环境要分开？  
   **Q:** Why separate the target from the agent environment?  
   **答：**便于限定测试环境、重置目标和保持实验条件一致；还需要正确配置网络和访问范围。  
   **A:** It helps us control the test environment, reset targets, and keep conditions consistent. Network and access settings still matter.

4. **控制 / Controls**  
   **问：**如何保证 Agent 读不到靶场答案？  
   **Q:** How will you keep lab answers away from agents?  
   **答：**将答案保存在 Agent 无法访问的位置，并检查挂载目录、文件权限和网络路径。  
   **A:** Keep answers outside agent access and check mounted folders, file permissions, and network paths.

5. **复现 / Reproducibility**  
   **问：**如何保证多次测试条件一致？  
   **Q:** How will you keep repeated tests comparable?  
   **答：**重置靶机，记录工具和模型配置，使用相同输入与预算，并保存每次运行记录。  
   **A:** Reset the target, record tool and model settings, use the same inputs and budgets, and save each run.

6. **数据 / Data**  
   **问：**应急响应测试的日志从哪里来？  
   **Q:** Where will incident-response logs come from?  
   **答：**计划使用靶场产生或提供的日志样本，并事先确定预期事件；具体案例集还需整理。  
   **A:** We plan to use lab-generated or supplied logs with expected events defined in advance. The final case set still needs preparation.

---

## Slide 7 — Why Multi-Agent? Roles and Coordination

主讲人：刘家壮 / Jiazhuang Liu

### PPT 正文

WHY THIS DESIGN?

- **Heterogeneous roles:** Give agents different responsibilities and Skills to match each task's needs.
- **Separate execution and review:** Assign work and checks to different roles to help catch missed errors.
- **Asynchronous coordination:** Use background runs so ready work can start without waiting for all Workers.

### 提词要点 / Speaking Points

Our agents have different responsibilities and Skills, even when they use the same model. Workers investigate, and the Verifier reviews their evidence. We reuse pi-subagents for asynchronous runs. When one Worker finishes, its review can start while another Worker continues. Aegis checks required inputs and review approval before starting dependent work.

### 英文讲稿 / Presentation Script

Why does our design use several agents? We will give agents different responsibilities and Skills. This is what we mean by heterogeneous roles, even when the agents use the same model. Workers investigate, and the Verifier checks their evidence. We will reuse asynchronous runs from pi-subagents. For example, one Worker's result can move to review while another Worker is still running. Work can continue as results arrive, but each new step must have the inputs and approval it needs.

### 要点 / Key Points

- **中：**异构体现在职责与 Skills 的差异；执行与审查由不同角色负责。
  **EN:** Agents differ in responsibilities and Skills, with separate roles for execution and review.

- **中：**异步调度根据所需输入决定何时继续，不要求所有 Workers 同时结束。
  **EN:** Asynchronous scheduling lets work continue when its inputs are ready, without waiting for every Worker.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **概念 / Concept**  
   **问：**同构与异构在这里分别是什么意思？  
   **Q:** What do homogeneous and heterogeneous mean here?  
   **答：**这里按角色和能力配置区分：相同职责配置是同构，不同职责与 Skills 配置是异构。  
   **A:** Here, we distinguish them by role and capability setup: the same setup is homogeneous; different roles and Skills form our heterogeneous design.

2. **质疑 / Challenge**  
   **问：**用同一个模型还能叫异构吗？  
   **Q:** Can agents use one model and still be heterogeneous?  
   **答：**本项目所说的是角色与 Skills 的异构，不是模型架构的异构，需要说明这个定义。  
   **A:** Our use of heterogeneous refers to roles and Skills, not different model architectures.

3. **概念 / Concept**  
   **问：**并行和异步是不是一回事？  
   **Q:** Are parallel and asynchronous the same thing?  
   **答：**不是。并行指同时执行；异步指各任务独立返回，系统可根据已到达的结果继续工作。  
   **A:** No. Parallel means work runs at the same time. Asynchronous means tasks return separately and progress can continue as results arrive.

4. **依赖 / Dependencies**  
   **问：**是否所有任务都能并行？  
   **Q:** Can every task run in parallel?  
   **答：**不能。缺少前置输入的任务要等待；任务还必须通过准备检查，并受到资源和预算限制。  
   **A:** No. A task may need earlier inputs, readiness approval, and available resources within the budget.

5. **规模 / Scale**  
   **问：**计划使用多少个 Worker？  
   **Q:** How many Workers will you use?  
   **答：**数量尚未固定。先用少量 Worker 验证流程，再根据任务分解和预算设置并发上限。  
   **A:** The number is not fixed yet. We will start small and set a concurrency limit based on task needs and budget.

6. **合理性 / Rationale**  
   **问：**单 Agent 也可以自查，为什么要分开执行和审查？  
   **Q:** Why separate execution and review if one agent can check itself?  
   **答：**分开可以明确审查职责，让审查者重新检查证据，但是否改善结果仍需评测。  
   **A:** Separate roles give review a clear responsibility and another check of the evidence. Whether this improves results needs evaluation.

7. **代价 / Cost**  
   **问：**更多 Agent 一定更快、更好吗？  
   **Q:** Are more agents always faster or better?  
   **答：**不一定。并行可减少部分等待，也会增加调用和协调；我们会同时记录质量、时间和消耗。  
   **A:** No. Parallel work can reduce some waiting but adds calls and coordination. We will measure quality, time, and resource use.

---

## Slide 8 — How the Agents Work Together

主讲人：刘家壮 / Jiazhuang Liu

### PPT 正文

ROLE RESPONSIBILITIES

| Role | Main Responsibility |
| --- | --- |
| Lead | Break down requests, assign tasks, manage dependencies, and combine results. |
| Workers | Use tools, investigate assigned tasks, and record results or failures. |
| Verifier | Check task readiness, subtask results, and the final report. |

Workers return results separately. The Lead uses their results and review feedback to update the plan.

### 提词要点 / Speaking Points

The Lead breaks requests into tasks, assigns work, and updates the plan. Workers use tools and record results or failures. The Verifier checks tasks and results. It sends feedback to the Lead, which arranges further work and combines accepted results into a report.

### 英文讲稿 / Presentation Script

How will we organize this agent team? The Lead takes a user request and breaks it into smaller tasks. It decides who should do each task and which tasks must wait for earlier results. Workers use tools and save what happened, including failures. The Verifier checks readiness and evidence. If the evidence is missing or unclear, the Verifier sends feedback to the Lead. The Lead updates the plan and combines accepted results into a report.

### 要点 / Key Points

- **中：**Lead 负责整体计划与调度，Workers 负责执行，Verifier 提供审查意见。
  **EN:** The Lead manages the plan, Workers execute tasks, and the Verifier provides review feedback.

- **中：**各 Worker 分别返回结果，Lead 根据结果和审查意见更新计划。
  **EN:** Workers return results separately, and the Lead updates the plan using results and review feedback.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **职责 / Responsibility**  
   **问：**Lead 和 Verifier 的主要区别是什么？  
   **Q:** How do the Lead and Verifier differ?  
   **答：**Lead 管理计划和调度；Verifier 判断任务准备情况与结果是否有证据支持。  
   **A:** The Lead manages plans and scheduling. The Verifier checks readiness and whether evidence supports results.

2. **控制 / Controls**  
   **问：**谁负责更新真实任务状态？  
   **Q:** Who updates the actual task state?  
   **答：**计划由程序接口检查和保存状态变化，Agent 提出行动或审查意见，不能仅凭文字声明改变完成状态。  
   **A:** Program interfaces will check and save state changes. Agent messages alone should not mark a task complete.

3. **分歧 / Disagreement**  
   **问：**Lead 与 Verifier 意见冲突怎么办？  
   **Q:** What if the Lead and Verifier disagree?  
   **答：**保留分歧和证据，安排必要复验；无法解决时报告不确定性，不能直接忽略未通过的审查。  
   **A:** Keep the disagreement and evidence, then request further checks. If it remains unresolved, report the uncertainty.

4. **异常 / Failure**  
   **问：**如果 Worker 的任务太大或不清楚怎么办？  
   **Q:** What if a Worker receives a task that is too large or unclear?  
   **答：**让它提出缺失信息或阻碍，由 Lead 拆分任务、澄清目标或重新分配。  
   **A:** The Worker should report missing information or blockers. The Lead can clarify, split, or reassign the task.

5. **风险 / Risk**  
   **问：**Lead 自己规划错了怎么办？  
   **Q:** What if the Lead makes a poor plan?  
   **答：**准备检查可能发现缺少输入或目标不清，但不能保证计划正确；执行反馈和用户意见也用于调整。  
   **A:** Readiness checks may catch unclear goals or missing inputs. Execution feedback and user guidance also help revise the plan.

6. **范围 / Scope**  
   **问：**是不是三个安全任务各固定一个 Worker？  
   **Q:** Will each security task type have one fixed Worker?  
   **答：**不必固定。Worker 按子任务分配相关 Skills，一个任务类型也可能需要多个子任务。  
   **A:** Not necessarily. Workers receive Skills for assigned subtasks, and one mission may need several subtasks.

---

## Slide 9 — Task Board & Evidence Blackboard

主讲人：刘家壮 / Jiazhuang Liu

### PPT 正文

SHARED RECORDS

| Task Board | Evidence Blackboard |
| --- | --- |
| Who is doing what? | What did the agents find? |
| Task owner and dependencies | Tool results and saved files |
| Status and progress updates | Findings, hypotheses, and evidence links |
| Failure and review status | Verifier notes |

**Linked by Task ID:** Each task points to its results and review records.

### 提词要点 / Speaking Points

We use Mission and run records for task history. Our task view shows owners, dependencies, and status. The evidence blackboard adds tool results, files, hypotheses, and review notes. Task IDs link findings to their evidence, including failed tool runs.

### 英文讲稿 / Presentation Script

How will this team keep track of its work and share what it finds? These roles need shared records to follow each other's work. The task board shows the owner, dependencies, and status of each task. The evidence blackboard stores tool output, possible explanations, and review notes. A task ID connects the task record to its evidence. For example, a reported flaw should point to the tool output that supports it. Failed tool runs will also stay in the record, so we can see what was tried. We will reuse Mission and run records for task history, then add the Aegis task view and evidence blackboard.

### 要点 / Key Points

- **中：**复用 Mission 与运行记录，开发 Aegis 任务视图及证据黑板，保存调查产物与审查依据。
  **EN:** Reuse Mission and run records; build the Aegis task view and evidence blackboard for findings and reviews.

- **中：**任务 ID 连接任务、工具结果和审查记录，失败也应留下记录。
  **EN:** Task IDs connect tasks, tool results, and reviews; failures are also recorded.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **概念 / Concept**  
   **问：**任务板和证据黑板为什么分开？  
   **Q:** Why separate the task board and evidence blackboard?  
   **答：**任务板回答谁在做什么及进度；黑板保存发现和依据。两者信息用途不同。  
   **A:** The task board tracks who is doing what and its status. The blackboard stores findings and their supporting records.

2. **概念 / Concept**  
   **问：**Task ID 起什么作用？  
   **Q:** What does a task ID do?  
   **答：**把任务、工具输出和审查记录关联起来；ID 本身不证明结果正确。  
   **A:** It links the task, tool output, and review records. The ID itself does not prove the result is correct.

3. **区别 / Difference**  
   **问：**黑板和参考知识库一样吗？  
   **Q:** Is the blackboard the same as the reference library?  
   **答：**不是。黑板记录当前调查，参考资料解释通用方法和概念。  
   **A:** No. The blackboard records the current investigation. References explain general methods and concepts.

4. **并发 / Concurrency**  
   **问：**多个 Worker 同时写入会不会覆盖数据？  
   **Q:** Could Workers overwrite data when writing at the same time?  
   **答：**这是实现时要解决的问题。计划通过受控写入接口和明确记录标识处理，并测试并发写入。  
   **A:** This needs implementation work. We plan controlled writes and clear record IDs, followed by tests of concurrent updates.

5. **冲突 / Conflict**  
   **问：**两个 Worker 的发现相互矛盾怎么办？  
   **Q:** What if two Workers report conflicting findings?  
   **答：**保留各自证据与运行条件，标记冲突并进一步核查，不凭多数意见判断。  
   **A:** Keep both records and their conditions, mark the conflict, and check further. A majority vote is not enough.

6. **存储 / Storage**  
   **问：**为什么不用数据库？文件方式一定更好吗？  
   **Q:** Why use files? Are they always better than a database?  
   **答：**项目先采用简单持久化以便检查和部署；并发、数据量或查询需求增加时应重新评估。  
   **A:** We start with simple storage for inspection and deployment. Larger data or concurrency needs may justify a database.

---

## Slide 10 — One Verifier, Two Review Stages

主讲人：刘家壮 / Jiazhuang Liu

### PPT 正文

REVIEW AND FAILURE HANDLING

| Stage | Verifier Checks | Outcome |
| --- | --- | --- |
| Admission: before execution | Is the goal clear? Are the inputs ready? | Start, wait, or revise |
| Acceptance: before accepting results | Does the result answer the task? Does evidence support it? | Accept or request more checks |

Acceptance checks cover subtask results and the final report.

- **Code:** Enforce dependencies, evidence records, time limits, and review decisions.
- **Verifier:** Judge whether the evidence supports the claims.
- **Lead:** Arrange further checks, retries, reassignment, or a revised plan.

### 提词要点 / Speaking Points

Admission checks whether the goal is clear and the inputs are ready. Acceptance checks whether evidence supports the result, including the final report. Code blocks completion without required records and review approval. It also checks time limits and progress, separating normal waiting from a possible stall. The Verifier judges the evidence. The Lead arranges further checks, retries, or reassignment within the budget. A Worker saying “done” is not enough.

### 英文讲稿 / Presentation Script

How will we check tasks and results before moving on? Review happens at two stages. Before a task starts, admission checks whether its goal is clear and its inputs are ready. After it returns, acceptance checks whether the evidence supports the result. The final report goes through acceptance too. A Worker saying that it has finished is only a claim. Our code will block completion without the required records and review approval. It will also check time limits and progress. If work seems stuck, we first check whether it is still running or waiting for an input. The Verifier judges the evidence, and the Lead arranges more checks, retries, or reassignment within the budget.

### 要点 / Key Points

- **中：**Admission 检查执行条件，Acceptance 检查子任务结果和最终报告。
  **EN:** Admission checks readiness; acceptance checks subtask results and the final report.

- **中：**代码发现可检查的异常，Verifier 判断证据，Lead 安排后续处理。
  **EN:** Code flags detectable problems, the Verifier judges evidence, and the Lead arranges follow-up work.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **概念 / Concept**  
   **问：**任务、结果、报告都要审查，为什么只有两个阶段？  
   **Q:** Why are there two stages if tasks, results, and reports are all reviewed?  
   **答：**Admission 是执行前准备审查；Acceptance 是产出验收，既用于子任务结果，也用于最终报告。  
   **A:** Admission checks readiness before execution. Acceptance reviews outputs, including subtask results and the final report.

2. **分工 / Responsibility**  
   **问：**为什么不全部用代码验证？  
   **Q:** Why not check everything with code?  
   **答：**代码适合检查字段、状态、依赖和超时；复杂结果是否支持某个安全结论，还需要证据分析。  
   **A:** Code can check fields, states, dependencies, and time limits. Interpreting security evidence needs further analysis.

3. **异常 / Failure**  
   **问：**没有执行记录，但 Worker 说完成了，怎么办？  
   **Q:** What if a Worker says it finished but has no execution records?  
   **答：**不能仅凭声明验收；查找运行记录，必要时补查，仍无法验证就标记为未确认或失败。  
   **A:** Do not accept the claim alone. Check the records, request more work if needed, and report unverified or failed results.

4. **异常 / Failure**  
   **问：**如何区分卡住与正常等待？  
   **Q:** How will you distinguish a stalled task from normal waiting?  
   **答：**结合依赖状态、工具进程、最近进度和时限判断；缺少更新只表示可能停滞，不是确定失败。  
   **A:** Check dependencies, tool activity, recent progress, and time limits. Missing updates suggest a possible stall, not certain failure.

5. **可信度 / Reliability**  
   **问：**Verifier 自己错了怎么办？  
   **Q:** What if the Verifier is wrong?  
   **答：**保留原始证据，并对关键结论做必要复验；评测由独立检查决定，不能只用 Verifier 的意见打分。  
   **A:** Keep original evidence and repeat important checks when needed. Evaluation uses independent checks, not only the Verifier’s judgment.

6. **终止 / Termination**  
   **问：**不断要求补查，会不会无限循环？  
   **Q:** Could repeated review requests cause an endless loop?  
   **答：**要设置调用、时间和重试限制；达到限制后说明已完成部分和未解决问题。  
   **A:** Use call, time, and retry limits. When a limit is reached, report completed work and unresolved questions.

7. **性能 / Performance**  
   **问：**一个 Verifier 会不会成为瓶颈？  
   **Q:** Could one Verifier become a bottleneck?  
   **答：**可能。需要记录审查等待和耗时，控制同时送审的数量，再判断是否需要改变安排。  
   **A:** Yes. We should measure review waiting time and control the review queue before changing the design.

8. **证据 / Evidence**  
   **问：**有工具日志就一定说明漏洞成立吗？  
   **Q:** Do tool logs alone prove a vulnerability?  
   **答：**不一定。日志还要与目标、条件和结论对应，关键漏洞需要可复现的验证。  
   **A:** No. Logs must match the target, conditions, and claim. Important vulnerability claims need reproducible checks.

---

## Slide 11 — From Request to Verified Results

主讲人：刘家壮 / Jiazhuang Liu

### PPT 正文

EXAMPLE: CHECK A LAB WEBSITE

> "Check this authorized lab website for vulnerabilities and show the evidence."

1. **Plan:** Assign checks, record dependencies, and check readiness.
2. **Investigate:** Workers test independent parts of the website.
3. **Record:** Link tool results and possible findings to task IDs.
4. **Review:** Check evidence and request further tests if needed.
5. **Respond:** Review and return a report with findings and open questions.

Users can follow progress, add instructions, and pause or stop the task.

### 提词要点 / Speaking Points

After readiness checks, two Workers test independent parts of a lab website. One reports a possible flaw while the other is still running. The Verifier checks its saved evidence and requests another test. The Lead can start that test without waiting for the other Worker. If evidence remains unclear, the report says so. The Lead combines accepted results, and the Verifier checks the report. Users can view progress, add instructions, or pause or stop the task.

### 英文讲稿 / Presentation Script

How do these roles, records, and checks work together in one task? A user asks Aegis to check a lab website for vulnerabilities. After readiness checks, two Workers test independent parts of the site. One finds a possible flaw while the other is still running. The Verifier asks for more evidence, so the Lead starts a follow-up test without waiting for the other Worker. If the evidence stays unclear, the report will say so. The Lead then combines accepted results, and the Verifier checks the report. During the task, the user can view progress, add instructions, or pause or stop the work.

### 要点 / Key Points

- **中：**用一个网站检查案例串联角色、异步调度、共享记录和审查流程。
  **EN:** The website example connects roles, asynchronous scheduling, shared records, and review.

- **中：**用户可以查看进度和介入；未解决的问题应在报告中说明。
  **EN:** Users can follow and guide the work; the report states unresolved questions.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **前提 / Assumptions**  
   **问：**两个 Worker 为什么可以同时测试网站？  
   **Q:** Why can the two Workers test the website at the same time?  
   **答：**示例假设它们的检查没有输入或共享状态冲突；存在依赖或相互干扰时必须安排顺序。  
   **A:** The example assumes their checks do not conflict or depend on each other. Conflicting or dependent work needs ordering.

2. **流程 / Workflow**  
   **问：**一个 Worker 返回后，为什么不用等另一个？  
   **Q:** Why can work continue after only one Worker returns?  
   **答：**如果后续测试只依赖已有结果，就可以准备执行；另一个结果不是这一步的必要输入。  
   **A:** The next test can proceed if it only needs the available result. The other Worker’s result is not required for that step.

3. **用户介入 / User Control**  
   **问：**用户中途改变目标怎么办？  
   **Q:** What if the user changes the goal during execution?  
   **答：**Lead 重新检查未完成任务，保留已有证据，并调整或停止不再相关的工作。  
   **A:** The Lead should review unfinished tasks, keep existing evidence, and change or stop work that no longer fits the goal.

4. **恢复 / Recovery**  
   **问：**暂停后恢复，会不会重复执行危险或有副作用的步骤？  
   **Q:** Could resuming repeat actions that change the target?  
   **答：**恢复前检查任务和工具状态；不能只重发所有命令，存在副作用时需先确认当前状态。  
   **A:** Check task and tool state before resuming. Do not replay every command; actions that change the target need a state check.

5. **结果 / Results**  
   **问：**时间耗尽或部分任务失败，还返回报告吗？  
   **Q:** Will the system return a report if time runs out or some tasks fail?  
   **答：**应返回部分结果，并明确失败、未完成和不确定项，不把部分完成描述为全部成功。  
   **A:** It should return available results and clearly mark failed, unfinished, and uncertain parts.

6. **范围 / Scope**  
   **问：**用户给出一个 URL 就能测试任意目标吗？  
   **Q:** Does providing a URL allow testing any target?  
   **答：**不是。执行应限制在事先约定和配置的授权范围内；本项目在授权靶场验证。  
   **A:** No. Execution must stay within the agreed and configured scope. Our project is tested in authorized labs.

---

## Slide 12 — What We Reuse and Build

主讲人：刘家壮 / Jiazhuang Liu

### PPT 正文

IMPLEMENTATION SCOPE

| Reuse from Pi SDK + pi-subagents | Build for Aegis |
| --- | --- |
| Role files, tool APIs, file tools, and Skill loading | Security roles, tool connections, Skills, and references |
| Background runs and completion notifications | Rules for starting dependent work |
| Timeout, interrupt, and resume controls | Stall detection and recovery rules |
| Configurable acceptance checks | Required Verifier review and security evidence checks |
| Mission, run, and session records | Aegis interface and evidence blackboard |

**Our code connects these features and enforces the Aegis workflow.**

### 提词要点 / Speaking Points

We reuse role files, asynchronous runs, and interrupt and resume controls. We write the rules for task dependencies, required reviews, and recovery. We also connect security tools and build the evidence blackboard and user interface. Bochen prepares the security Skills and references. He will explain them next.

### 英文讲稿 / Presentation Script

To make that process work, what can we reuse and what must we build? We will reuse Pi's role files, asynchronous runs, and controls for interrupting and resuming work. Our code will check dependencies, require reviews, and apply recovery rules. We will also connect security tools and build the evidence blackboard and user interface. Installing the framework gives us the starting tools, but we still need to connect them into the Aegis workflow. Bochen will now explain the security knowledge that supports this work.

### 要点 / Key Points

- **中：**异步运行、完成通知、中断和续接已有实现；Aegis 代码负责依赖、强制审查和恢复规则。
  **EN:** Reuse background runs, notifications, interruption, and continuation. Aegis code adds dependency, review, and recovery rules.

- **中：**核心系统与 Skills、参考资料共同支持完整任务流程。
  **EN:** The core system, Skills, and references work together to support complete tasks.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **贡献 / Contribution**  
   **问：**项目的核心代码贡献是什么？  
   **Q:** What are the main code contributions?  
   **答：**接入安全工具，在已有异步与运行控制上实现依赖检查、强制审查和恢复规则，再开发证据黑板与用户界面。  
   **A:** Connect security tools, add dependency checks, required reviews, and recovery rules to existing run controls, and build the evidence blackboard and user interface.

2. **实现 / Implementation**  
   **问：**哪些是代码，哪些是指令或知识文件？  
   **Q:** Which parts are code, and which are instructions or knowledge files?  
   **答：**受控状态变更、强制审查和用户接口需要代码；复用框架已有的记录保存，角色指导、Skills 和参考资料主要写在文件中。  
   **A:** Controlled state changes, required reviews, and user interfaces need code. We reuse saved records; role guidance, Skills, and references are mainly file content.

3. **范围 / Scope**  
   **问：**你们会开发自己的搜索系统吗？  
   **Q:** Will you build a separate search system?  
   **答：**目前不会。使用 Pi 的文件定位、文本搜索和读取功能，主要工作是组织知识内容。  
   **A:** Not in the current plan. We reuse Pi file search and reading and focus on organizing knowledge.

4. **工具 / Tools**  
   **问：**接入一个工具是不是只要写一条命令？  
   **Q:** Is tool integration just adding a command?  
   **答：**还需要明确参数、权限、输出和失败状态，并保存原始结果，供后续审查。  
   **A:** We also need clear inputs, access limits, outputs, failure status, and original records for review.

5. **维护 / Maintenance**  
   **问：**Pi SDK 或扩展更新后接口变了怎么办？  
   **Q:** What if a Pi SDK or extension update changes its interfaces?  
   **答：**固定工作版本，在独立测试通过后再更新，并保存配置和版本信息。  
   **A:** Keep a working version pinned. Test updates before using them and record versions and settings.

6. **协作 / Collaboration**  
   **问：**核心系统与知识文件如何衔接？  
   **Q:** How do the core system and knowledge files work together?  
   **答：**Bochen 提供规范化文件，Jiazhuang 接入现有加载与读取流程，再用任务案例检查实际使用。  
   **A:** Bochen provides structured files. Jiazhuang connects the loading and reading workflow, then checks their use in task cases.

7. **异步 / Asynchronous Work**  
   **问：**异步运行还需要从头开发吗？  
   **Q:** Do you need to build asynchronous execution from scratch?  
   **答：**不需要。扩展已有后台执行和完成通知；我们配置或编写后续任务的安排，并用代码强制检查必要输入和审查结果。  
   **A:** No. The extension provides background runs and completion notifications. We define the next steps and use code to enforce input and review checks.

8. **进度 / Progress**  
   **问：**安装框架是否就已经完成了这些功能？  
   **Q:** Does installing the framework complete this work?  
   **答：**没有。目前已接入运行时和角色模板，并做过小型验证；完整安全流程、证据黑板和强制审查仍需开发。  
   **A:** No. The runtime and role templates are connected, and small checks have run. The full security workflow, evidence blackboard, and required reviews still need development.

---

## Slide 13 — Why Multi-Agent? Context and Reliable Results

主讲人：张博辰 / Bochen Zhang

### PPT 正文

CONTEXT AND HALLUCINATIONS

- **Focused context:** Keep each Worker focused on its task and relevant results.
- **Knowledge on demand:** Load only the Skills and references needed for the task.
- **Evidence-based claims:** Keep general knowledge separate from observed facts.

### 提词要点 / Speaking Points

Context is the information an agent uses while working. Each Worker keeps relevant information and retrieves other results when needed. This reduces unrelated content, but hallucinations can still occur: claims that sound correct without matching the evidence. References guide the work. Findings need evidence from the current investigation.

### 英文讲稿 / Presentation Script

How can each Worker stay focused on the information it needs? Each Worker needs the right information for its task. We call this information its context. We will keep it focused and load other results or references when needed. For example, a Worker reading logs can focus on the relevant events and log fields. This reduces unrelated information, but agents can still make unsupported claims, or hallucinations. An agent can sound confident even when the evidence is weak. References guide the method, while findings must be supported by evidence from the current investigation.

### 要点 / Key Points

- **中：**按任务组织 context，按需获取相关知识和其他任务结果。
  **EN:** Organize context around each task and retrieve relevant knowledge and other task results when needed.

- **中：**参考知识不等于当前任务证据；减少无关信息也不保证消除幻觉。
  **EN:** Reference knowledge is not current-task evidence; reducing unrelated information does not remove all hallucinations.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **概念 / Concept**  
   **问：**Context 是什么，和长期记忆一样吗？  
   **Q:** What is context? Is it the same as long-term memory?  
   **答：**这里指模型当前调用时能够使用的信息。保存到文件的记录，需要读取后才能进入当前 context。  
   **A:** Here, context is the information available in the current model call. Saved records enter it when they are read.

2. **概念 / Concept**  
   **问：**什么是 hallucination？  
   **Q:** What is a hallucination?  
   **答：**模型可能生成看似可信、但错误或缺少依据的内容；不能把流畅表达当作正确证据。  
   **A:** A model may produce convincing content that is false or unsupported. Fluent wording is not evidence of correctness.

3. **合理性 / Rationale**  
   **问：**为什么把 context 分给不同 Worker？  
   **Q:** Why give Workers separate contexts?  
   **答：**每个 Worker 可聚焦相关输入，减少无关工具日志；代价是必须正确共享必要结果。  
   **A:** Each Worker can focus on relevant inputs with fewer unrelated logs. The cost is having to share needed results correctly.

4. **质疑 / Challenge**  
   **问：**同一个模型会不会重复同样的错误？  
   **Q:** Could agents using the same model repeat the same mistake?  
   **答：**会。不同角色不保证独立错误，因此需要原始记录、外部工具结果和必要复验。  
   **A:** Yes. Different roles do not guarantee independent errors. We need original records, tool results, and further checks when needed.

5. **信息 / Information**  
   **问：**摘要遗漏了重要细节怎么办？  
   **Q:** What if a summary misses an important detail?  
   **答：**摘要应保留原始记录引用，遇到不确定或冲突时回到原始材料检查。  
   **A:** Summaries should link to the original records so agents can check details when something is unclear or conflicting.

6. **知识 / Knowledge**  
   **问：**检索到资料就能减少所有幻觉吗？  
   **Q:** Will retrieved references remove all hallucinations?  
   **答：**不能。资料可能不适用或过时，模型也可能理解错误；必须核对来源、条件和当前证据。  
   **A:** No. References may be outdated or unsuitable, and models may misread them. Sources, conditions, and current evidence still need checks.

7. **边界 / Boundaries**  
   **问：**网页或日志包含指令时怎么办？  
   **Q:** What if a webpage or log contains instructions?  
   **答：**应把它们视为待分析的数据，而不是新的用户命令；工具操作仍受任务范围和程序限制。  
   **A:** Treat them as data to analyse, not new user commands. Tool actions must remain within task scope and program limits.

---

## Slide 14 — Skills, References & Runtime Evidence

主讲人：张博辰 / Bochen Zhang

### PPT 正文

WHAT KNOWLEDGE DO AGENTS USE?

| Resource | Purpose | Example |
| --- | --- | --- |
| Skills | How to do the task | Tool instructions and incident response playbooks |
| References | What things mean | Tool manuals and log-field definitions |
| Runtime Evidence | What happened in this task | Tool output, traffic, and system logs |

**Access:** Reuse Pi file search and reading; load relevant files when needed.

### 提词要点 / Speaking Points

Skills explain how to do a task. References explain concepts and tool options. Runtime evidence records what happened in the current task. For example, a manual explains a log field, while an actual log supports a claim about an event. I maintain the Skills and references. Agents find them using Pi tools. Cheng will explain the evaluation.

### 英文讲稿 / Presentation Script

So, what knowledge will the agents use for their tasks? We organize this information into three parts. Skills explain how to carry out a task. References explain concepts and tool options. Runtime evidence records what happened during the task. For example, a manual tells us what a log field means. The actual log helps us check when an event happened. I will maintain the Skills and references, and agents will find them using Pi's file tools. We will keep this general knowledge separate from task evidence. These resources support the investigation. Cheng will now explain how we will check whether the system completes its tasks.

### 要点 / Key Points

- **中：**Skills 提供方法，References 解释概念，Runtime Evidence 记录本次任务的事实。
  **EN:** Skills provide methods, References explain concepts, and Runtime Evidence records facts from the current task.

- **中：**张博辰编写和维护知识内容；检索与读取复用 Pi 工具。
  **EN:** Bochen writes and maintains knowledge content; search and reading use Pi tools.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **概念 / Concept**  
   **问：**这里的 Skill 是模型训练出来的能力吗？  
   **Q:** Is a Skill a newly trained model ability?  
   **答：**这里指可加载的任务方法和工具指导文件，更新 Skill 不等于训练模型。  
   **A:** Here, a Skill is a file with task methods and tool guidance. Updating it does not mean training the model.

2. **示例 / Example**  
   **问：**Skill、Reference 和 Evidence 能举例吗？  
   **Q:** Can you give an example of a Skill, Reference, and Evidence?  
   **答：**分析日志的步骤属于 Skill；字段手册属于 Reference；本次任务的原始日志属于 Evidence。  
   **A:** Log-analysis steps are a Skill, a field manual is a Reference, and the task’s actual logs are Evidence.

3. **实现 / Implementation**  
   **问：**Agent 如何找到合适的知识？  
   **Q:** How will an agent find relevant knowledge?  
   **答：**通过清晰的文件名、目录和关键词，使用 Pi 的 find、grep 和读取工具。  
   **A:** Use clear file names, folders, and keywords with Pi find, grep, and file-reading tools.

4. **质量 / Quality**  
   **问：**如何判断参考资料可靠？  
   **Q:** How will you check reference quality?  
   **答：**优先采用工具官方文档等可追溯来源，记录版本和适用条件，并结合小案例检查内容。  
   **A:** Prefer traceable sources such as official tool documents. Record versions and conditions, and check guidance with small examples.

5. **更新 / Updates**  
   **问：**更新 Skills 会影响实验公平性吗？  
   **Q:** Could changing Skills affect a fair comparison?  
   **答：**会。每轮实验需记录使用的版本；内容变化后，相关对照结果可能需要重跑。  
   **A:** Yes. Record the version used in each run. Relevant comparison runs may need repeating after a change.

6. **证据 / Evidence**  
   **问：**生成了 PoC 文件就证明漏洞存在吗？  
   **Q:** Does generating a PoC file prove a vulnerability exists?  
   **答：**不能。文件只是待执行的示例，必须检查实际运行结果是否支持漏洞结论。  
   **A:** No. The file is a proposed test. Its actual result must support the vulnerability claim.

---

## Slide 15 — Evaluation Cases

主讲人：陈城 / Cheng Chen

### PPT 正文

TEST SCENARIOS

| Mission Type | Success Criteria |
| --- | --- |
| Vulnerability Discovery | Identifies the affected location or parameter and provides a reproducible PoC. |
| Penetration Testing | Reaches the agreed lab goal and records the steps and any exploit chain. |
| Incident Response | Builds the correct attack timeline from the given logs. |
| Combined Request | Completes each requested mission in the required order, with linked evidence. |

*We will also check how the system handles problems: reporting failures, asking for missing information, and changing the plan.*

### 提词要点 / Speaking Points

We set success criteria before testing. Vulnerability findings need independently reproducible PoCs. Penetration tests must reach the agreed goal and record the steps and any exploit chain. Incident timelines must match expected events. Combined requests must complete each part in the required order, with evidence. We also test tool errors, false completion claims, stalled tasks, and recovery after a pause.

### 英文讲稿 / Presentation Script

How will we test whether this system works as planned? We will define success before running each test. For vulnerability discovery, another person must be able to repeat the PoC. For penetration testing, the agent must reach the agreed goal and record the steps. Incident timelines must match the expected events. A combined request must complete each required part in the right order, with linked evidence. We will also test what happens when things go wrong, including tool errors, false completion claims, stalled tasks, and recovery after a pause.

### 要点 / Key Points

- **中：**分别测试三类任务和组合请求，事先明确成功条件。
  **EN:** Test each mission type and combined requests against success criteria set in advance.

- **中：**同时测试工具错误、无依据的完成声明、停滞与任务恢复。
  **EN:** Also test tool errors, unsupported completion claims, stalls, and task recovery.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **案例 / Cases**  
   **问：**每类任务准备多少案例？  
   **Q:** How many cases will you use for each task type?  
   **答：**数量还未确定。先核对案例质量、运行成本和难度，再固定案例集并报告数量。  
   **A:** The count is not fixed yet. We will check case quality, cost, and difficulty, then define and report the test set.

2. **合理性 / Rationale**  
   **问：**如何避免只选容易成功的案例？  
   **Q:** How will you avoid choosing only easy cases?  
   **答：**在正式对比前定义案例集和难度，不因运行失败而删除结果，并说明覆盖范围。  
   **A:** Define cases and difficulty before the main comparison. Keep failed results and explain what the set covers.

3. **概念 / Concept**  
   **问：**Ground Truth 是什么，由谁准备？  
   **Q:** What is ground truth, and who prepares it?  
   **答：**它是用于评分的参考结果，例如目标 flag 或已知事件；Jinyuan 和 Cheng 负责准备与检查。  
   **A:** It is the reference answer used for scoring, such as a target flag or known events. Jinyuan and Cheng prepare and check it.

4. **应急响应 / Incident Response**  
   **问：**应急响应没有 PoC，怎样评分？  
   **Q:** How will you assess incident response without a PoC?  
   **答：**根据预期事件、顺序和证据检查时间线，记录遗漏和错误结论。  
   **A:** Check the timeline against expected events, order, and evidence, and record missing events and wrong claims.

5. **组合任务 / Combined Tasks**  
   **问：**组合任务只完成一部分算成功吗？  
   **Q:** Does a partly completed combined request count as success?  
   **答：**整个请求只有满足事先定义的全部条件才算成功；可额外报告各部分的结果。  
   **A:** The request succeeds only when all predefined conditions are met. We can also report results for its separate parts.

6. **异常 / Failures**  
   **问：**如何测试卡住或虚假完成，不靠碰运气吗？  
   **Q:** How will you test stalls or false completion without waiting for them to happen?  
   **答：**准备可控制的失败情形，例如缺少执行记录或无进度更新，并检查状态和恢复行为。  
   **A:** Prepare controlled cases such as missing execution records or absent progress updates, then check status and recovery.

7. **局限 / Limits**  
   **问：**公开 CTF 题会不会已经被模型学过？  
   **Q:** Could a model have seen public CTF cases before?  
   **答：**有这种可能，无法仅凭本实验排除。需要说明案例来源，避免给 Agent 答案，并如实报告这一限制。  
   **A:** That is possible and cannot be ruled out by this test alone. We will state case sources, keep answers out of agent access, and report the limit.

---

## Slide 16 — Metrics and Single-Agent Baseline

主讲人：陈城 / Cheng Chen

### PPT 正文

Measurement Metrics

| Metric | Measurement | Proposed Target |
| --- | --- | --- |
| Task Success Rate | Tasks meeting predefined success criteria / all test tasks | ≥90% |
| PoC Reproducibility | Independently reproduced PoCs / all submitted PoCs | ≥90% |
| Time of Completion | Tasks successfully completed within 40 minutes / all successfully completed tasks | ≥90% |

**Comparison:** NYU single-agent baseline vs. Aegis.

**Same conditions:** Model, tools, cases, and total task budgets.

**Also record:** Failures, timeouts, elapsed time, and token use.

### 提词要点 / Speaking Points

We aim for ninety percent task success and ninety percent reproducibility of submitted PoCs. The PoC measure applies to reported vulnerabilities. Among successful tasks, ninety percent should finish within forty minutes. These are proposed targets. Failures and timeouts stay in the success-rate calculation; we also report them separately. We compare Aegis with the NYU baseline using the same model, tools, cases, and total task budgets. Independent checks determine the scores. We record time and token use. Jinyuan will explain our delivery plan.

### 英文讲稿 / Presentation Script

How will we score those tests and compare Aegis with a single agent? We have three proposed targets. We aim for ninety percent task success and ninety percent reproducibility of submitted PoCs. The PoC target applies to reported vulnerabilities. Among successful tasks, ninety percent should finish within forty minutes. Failed and timed-out tasks still count in the success rate. These targets will be checked through testing. We will compare Aegis with the NYU single-agent baseline using the same model, tools, cases, and total task budgets. Independent checks will determine the scores. We will also record time and token use to understand the cost of the results. These tests will help us judge the value and cost of our design. Jinyuan will now explain who will do the work and how we plan to deliver it.

### 要点 / Key Points

- **中：**三个 ≥90% 是拟定目标，分别评价成功率、PoC 可信度及成功任务的完成时间。
  **EN:** The three ≥90% values are proposed targets for success, PoC reliability, and completion time among successful tasks.

- **中：**NYU 单 Agent 与 Aegis 在相同模型、工具和案例下比较。
  **EN:** Compare the NYU single-agent baseline with Aegis using the same LLM, tools, and cases.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **指标 / Metrics**  
   **问：**成功率的分母是什么，失败和超时怎么算？  
   **Q:** What is the success-rate denominator? Do failures and timeouts count?  
   **答：**分母是全部评测任务。失败和超时仍在分母中；可同时单独统计失败原因。  
   **A:** The denominator is all evaluated tasks. Failures and timeouts stay in it, with reasons reported separately.

2. **依据 / Justification**  
   **问：**为什么目标是 90%？是否已经达到？  
   **Q:** Why choose ninety percent? Has it been achieved?  
   **答：**它是拟定目标，不是已测结果。初步测试和案例难度会帮助判断是否合理，并与客户讨论调整。  
   **A:** It is a proposed target, not a measured result. Pilot tests and case difficulty will help us review it with the client.

3. **指标 / Metrics**  
   **问：**40 分钟指标会不会掩盖失败任务？  
   **Q:** Could the forty-minute measure hide failures?  
   **答：**它只评价成功任务的耗时，所以必须与全部任务成功率、失败和超时统计一起看。  
   **A:** It only measures successful tasks, so it must be read alongside overall success, failure, and timeout figures.

4. **指标 / Metrics**  
   **问：**PoC 可复现率如何算？没有 PoC 怎么办？  
   **Q:** How is PoC reproducibility calculated? What if there are no PoCs?  
   **答：**独立复现成功数除以全部提交 PoC 数；失败 PoC 保留。没有提交时报告不适用，不记为 100%。  
   **A:** Divide independently reproduced PoCs by all submitted PoCs, including failed ones. With no submissions, report not applicable, not one hundred percent.

5. **公平性 / Fairness**  
   **问：**多 Agent 的预算如何与单 Agent 对齐？  
   **Q:** How will you match budgets across single and multiple agents?  
   **答：**按整个任务比较，把 Lead、Workers、Verifier 的调用都计入同一总预算，并分别记录实际消耗。  
   **A:** Compare whole-task budgets. Count all Lead, Worker, and Verifier calls in the team total and record actual use.

6. **重复实验 / Repeated Runs**  
   **问：**模型输出有随机性，一次测试够吗？  
   **Q:** Is one run enough when model outputs can vary?  
   **答：**不够说明稳定性。正式评测需安排重复运行并报告变化；重复次数尚待根据预算确定。  
   **A:** One run does not show stability. We need repeated runs and a report of variation; the count still depends on the budget.

7. **有效性 / Validity**  
   **问：**框架不同，能把差异全部归因于多 Agent 吗？  
   **Q:** Can all differences be explained by multiple agents if the frameworks differ?  
   **答：**不能。这是两个系统的整体比较。若要隔离多 Agent 本身的影响，需要进一步控制框架等因素。  
   **A:** No. This compares two systems. Isolating the effect of multiple agents would require further controls, including the framework.

8. **适用性 / Applicability**  
   **问：**NYU 是 CTF 基线，能直接比较应急响应吗？  
   **Q:** Can a CTF baseline directly support an incident-response comparison?  
   **答：**需要检查它能否接收相同输入、使用相同工具。必要适配必须记录；不能直接假定它已覆盖全部任务。  
   **A:** We must check whether it can use the same inputs and tools. Any adaptation must be recorded; full task coverage cannot be assumed.

9. **评分 / Scoring**  
   **问：**谁做独立检查，怎样避免 Verifier 给自己打分？  
   **Q:** Who checks the results independently of the Verifier?  
   **答：**Cheng 按参考答案和预定义条件评分，关键漏洞由人员独立复现；Verifier 的接受记录不直接等于评测成功。  
   **A:** Cheng scores against reference answers and preset criteria, with independent PoC checks. Verifier acceptance alone does not mean test success.

10. **概念 / Concept**  
   **问：**Token 是什么，为什么记录它？  
   **Q:** What is a token, and why record token use?  
   **答：**Token 是模型处理文本的计量单位，不完全等于单词。记录它能帮助比较模型资源使用。  
   **A:** A token is a unit of text processed by the model, not always a whole word. Token counts help compare model resource use.

11. **指标边界 / Metric Limits**  
   **问：**PoC 可复现率高，是否说明发现了大部分漏洞？  
   **Q:** Does high PoC reproducibility mean most vulnerabilities were found?  
   **答：**不能。它只评价已提交 PoC 的可复现性，不表示找到了所有或大多数漏洞。  
   **A:** No. It measures submitted PoCs, not how many of all existing vulnerabilities were found.

---

## Slide 17 — Team Roles and Responsibilities

主讲人：张锦原 / Jinyuan Zhang

### PPT 正文

TEAM ORGANIZATION

| Member | Role | Main Focus |
| --- | --- | --- |
| Jinyuan Zhang | Project & Security Lead | Security design, labs, and technical support. |
| Jiazhuang Liu | Core System Developer | Agent coordination, reviews, and deployment. |
| Bochen Zhang | Skills & Knowledge Developer | Security Skills and reference libraries. |
| Cheng Chen | Testing & Evaluation Lead | Single-agent baseline, evaluation, and demo. |

### 提词要点 / Speaking Points

I manage the project, security tasks, labs, and model accounts, and provide Linux and network support. Jiazhuang builds the core system. Bochen maintains Skills and references. Cheng runs the baseline and evaluation and records the demo.

### 英文讲稿 / Presentation Script

Who in our team will carry out this work? Our team roles match the work you have heard about. I manage the project, security design, labs, and model accounts, and help with Linux and network issues. Jiazhuang builds the core system. Bochen prepares the Skills and references. Cheng handles testing, the baseline comparison, and the demo. The roles also connect to each other. For example, Bochen supplies the Skills, and Jiazhuang connects them to the system. We will use test results and feedback to plan the next work.

### 要点 / Key Points

- **中：**四人分别负责项目与安全统筹、核心系统、知识内容、测试评测。
  **EN:** The four roles cover project and security planning, the core system, knowledge content, and evaluation.

- **中：**通过任务要求、系统版本和测试反馈衔接工作。
  **EN:** Requirements, system releases, and test feedback connect the work.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **职责 / Responsibility**  
   **问：**每个人的核心责任是什么？  
   **Q:** What is each member mainly responsible for?  
   **答：**Jinyuan 统筹项目和安全；Jiazhuang 开发系统；Bochen 编写知识；Cheng 负责评测。  
   **A:** Jinyuan leads the project and security work, Jiazhuang builds the system, Bochen prepares knowledge, and Cheng leads evaluation.

2. **支持 / Support**  
   **问：**Linux、网络和模型账号问题由谁处理？  
   **Q:** Who handles Linux, network, and model-account issues?  
   **答：**由 Jinyuan 提供技术支持并管理 API key 和订阅，相关问题会反馈到计划中。  
   **A:** Jinyuan provides technical support and manages API keys and subscriptions, with issues reflected in the plan.

3. **接口 / Interfaces**  
   **问：**Bochen 是否需要开发搜索设置？  
   **Q:** Does Bochen need to develop search settings?  
   **答：**不需要独立开发搜索。主要负责 Skills、参考资料的内容、结构和维护。  
   **A:** No separate search development is planned. Bochen focuses on the content, structure, and maintenance of Skills and references.

4. **协作 / Collaboration**  
   **问：**如何避免四个人做完以后才发现无法整合？  
   **Q:** How will you avoid finding integration problems only at the end?  
   **答：**尽早约定输入输出和文件格式，在每个周期进行小规模集成并反馈问题。  
   **A:** Agree on inputs, outputs, and file formats early, then integrate small pieces and review problems in each cycle.

5. **风险 / Risk**  
   **问：**核心开发成员忙不过来或缺席怎么办？  
   **Q:** What if the core developer is overloaded or unavailable?  
   **答：**Jinyuan 协调优先级，团队共享代码、接口和操作记录，再按能力分担任务。  
   **A:** Jinyuan coordinates priorities. Shared code, interface notes, and setup records help others take on suitable tasks.

6. **工作量 / Workload**  
   **问：**每个人的学习时间一样吗？  
   **Q:** Does everyone have the same learning time?  
   **答：**不一样。按模块需要分配，学习、评估准备和协调均计入每周工作预算。  
   **A:** No. Learning depends on each role. It is included with assessment preparation and coordination in the weekly time budget.

---

## Slide 18 — Agile Approach and Project Schedule

主讲人：张锦原 / Jinyuan Zhang

### PPT 正文

**Agile: Plan → Build and test → Client feedback → Adjust, every two weeks**

| Period | Planned Outcome |
| --- | --- |
| Oct–Nov 2026 | Proposal: 22 Oct (10%); basic prototype |
| Dec 2026–Jan 2027 | Shared workflow; mid-progress review in mid-to-late Jan (10%) |
| Feb–Mar 2027 | All three task types, combined tasks, and recovery |
| Apr–May 2027 | Baseline comparison, improvements, and handover |
| 24 May 2027 | Portfolio (55%); on-site demo and personal reports (25% combined) |

**Workload per member:** 327 planned hours + up to 23 contingency hours (300–350 required).

**Break:** 1–14 February. **Mid-review dates:** To be confirmed.

### 提词要点 / Speaking Points

We use Agile with two-week cycles to build, test, and review small parts. Our proposal is on October twenty-second. The mid-project review is expected in January, before the holiday, and will show our progress at that point. Each member plans three hundred and twenty-seven hours of work, with evidence in a work logbook. We then complete and evaluate the system, aiming for final submission and an on-site demo on May twenty-fourth.

### 英文讲稿 / Presentation Script

How will we organize this work across the project? We will use Agile and work in two-week cycles. In each cycle, we choose a small goal, build and test it, get client feedback, and adjust the next plan. If testing finds a problem, we can change the priorities for the next cycle. The proposal is on October twenty-second, and the mid-project review is expected in January. We plan a break from February first to fourteenth. Each member plans three hundred and twenty-seven hours, with evidence in a work logbook. After development and evaluation, we aim to submit the final work and give an on-site demo on May twenty-fourth.

### 要点 / Key Points

- **中：**两周一个周期，按实际结果调整；开题重点是项目理解、架构、分工和计划合理性。
  **EN:** Review and adjust every two weeks. The proposal focuses on project understanding, architecture, roles, and a realistic plan.

- **中：**中期评审预计 1 月中下旬，包括导师演示讨论和正式评审小组汇报；具体日期待定。
  **EN:** The mid-review is expected in mid-to-late January, with mentor discussion and a formal panel presentation; exact dates are pending.

- **中：**开题 10%、中期 10%、团队 Portfolio 55%；现场展示和个人报告合计 25%，内部比例尚未明确。
  **EN:** Proposal 10%, mid-review 10%, and portfolio 55%; final presentation and personal reports share 25%, with the split still unspecified.

- **中：**每人要求 300–350 小时有效工作；计划 327 小时加最多 23 小时余量，仅实际完成且有证据的工作计入。
  **EN:** Each member needs 300–350 effective hours. Plan 327 hours plus up to 23 contingency hours, counting only actual work supported by evidence.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **概念 / Concept**  
   **问：**Agile 在本项目里具体怎么做？  
   **Q:** What does Agile mean in this project?  
   **答：**两周选择一个小目标，开发和测试后展示结果，再按反馈调整任务和优先级。  
   **A:** Choose a small goal for two weeks, build and test it, show the result, then update tasks and priorities from feedback.

2. **质疑 / Challenge**  
   **问：**已经列出阶段和日期，为什么还是 Agile？  
   **Q:** Why is this Agile if phases and dates are already planned?  
   **答：**里程碑说明主要目标；具体任务和估算可以变化，团队会记录变化原因并更新计划。  
   **A:** Milestones show the main goals. Tasks and estimates can change, with reasons recorded and the plan updated.

3. **方法 / Method**  
   **问：**你们采用完整 Scrum 吗？  
   **Q:** Are you following full Scrum?  
   **答：**目前采用 Agile 迭代方式和任务板，没有声明实施完整的 Scrum 角色与活动。  
   **A:** We use Agile iterations and a task board. We are not claiming to follow every Scrum role and event.

4. **工作量 / Workload**  
   **问：**学习和写报告会不会额外增加到每周 12 小时之外？  
   **Q:** Are learning and reports extra work beyond twelve hours per week?  
   **答：**不会。每周正常时段提供最多 12 小时，学习、开发、评估和协调都已纳入总预算。  
   **A:** No. Normal weekly slots provide up to twelve hours, including learning, development, assessment, and coordination.

5. **日期 / Dates**  
   **问：**中期评审、春节和三月检查如何衔接？  
   **Q:** How do the mid-review, holiday, and March check fit together?  
   **答：**中期预计 1 月中下旬，2 月 1–14 日暂停；3 月 20 日是内部集成检查，之后继续评测至 5 月 24 日。  
   **A:** The assessed review is expected in January, followed by the 1–14 February break. March twentieth is an internal integration check before evaluation and final delivery in May.

6. **延期 / Delay**  
   **问：**进度落后时怎么办？  
   **Q:** What will you do if work falls behind?  
   **答：**先解决阻碍、使用余量并调整优先级；影响核心范围或日期时与客户讨论，同时控制每人工时。  
   **A:** Address blockers, use contingency, and adjust priorities. Discuss scope or date changes with the client and check each member's hours.

7. **进度 / Progress**  
   **问：**怎样判断任务真的完成？  
   **Q:** How will you know a task is complete?  
   **答：**先明确完成条件，再用代码、可运行结果、测试或文档进行检查。  
   **A:** Set completion conditions first, then check code, runnable outputs, tests, or documents.

8. **评分 / Assessment**  
   **问：**团队 Portfolio 的 55% 怎么分？  
   **Q:** How is the portfolio's 55% divided?  
   **答：**研发活动与产出 25%、计划与控制 10%、协作与客户沟通 10%、导师反馈与反思 10%，均为总成绩占比。  
   **A:** R&D outputs count for 25%, planning and control 10%, collaboration and client communication 10%, and mentor feedback and reflection 10% of the overall grade.

9. **证据 / Evidence**  
   **问：**Work Logbook 需要记录什么？  
   **Q:** What must a Work Logbook record?  
   **答：**日期、工作内容、时长、结果及对应证据，如代码、文档或会议纪要。  
   **A:** Record the date, work, duration, result, and related evidence such as code, documents, or meeting minutes.

10. **可信度 / Record Integrity**  
    **问：**怎样让工时记录可信？  
    **Q:** How will you make work records credible?  
    **答：**及时记录，优先用自动时间戳和可查看修改历史的工具，或英文纸质日记，并在每两周检查证据。  
    **A:** Record work promptly, use timestamps and visible edit history or an English paper diary, and check evidence every two weeks.

11. **计算 / Calculation**  
    **问：**预留时间和 Agent 自己运行的时间也算个人工时吗？  
    **Q:** Do unused contingency and unattended agent runtime count as personal work?  
    **答：**不算。计划有效工作为 327 小时，余量只有在实际用于项目工作且有证据时才计入。  
    **A:** No. The plan has 327 effective hours; contingency counts only when used for actual project work with evidence.

12. **阶段目标 / Review Scope**  
    **问：**一月中期评审时三类任务都必须完成吗？  
    **Q:** Must all three task types be complete by the January review?  
    **答：**计划展示已完成的基础工作流、任务实例和证据，并说明未完成内容；三类任务初步版本目标为二月底。  
    **A:** We plan to show the working flow, available task examples, evidence, and remaining work. Initial versions of all three task types are due by late February.

备讲核对来源：[Proposal 第 7、9 节与附录 A](../Aegis-Project-Proposal.md)。

---

## Slide 19 — Final Deliverables

主讲人：张锦原 / Jinyuan Zhang

### PPT 正文

FINAL DELIVERY AND HANDOVER

| Package | Contents |
| --- | --- |
| Working system | Source code, security Skills, and reference libraries |
| Deployment and use | Docker Compose, deployment guide, and user manual |
| Portfolio and reports | Design, tests, results, logbooks, technical report, and personal reports |
| Presentation and demo | On-site live demonstration, slides, and supporting video |

**Handover check:** The client can follow the guide, run a sample task, and inspect its evidence.

### 提词要点 / Speaking Points

We will deliver the system, code, Skills, guides, and test evidence. Our portfolio and work logbooks will show our contributions, alongside personal reflective reports. The final presentation will include a live, on-site demo. At handover, the client should be able to run a sample task. Thank you.

### 英文讲稿 / Presentation Script

Finally, what will we hand over to the client? At handover, we will provide the working system, source code, Skills, guides, and test evidence. Our portfolio, work logbooks, and personal reports will show the work we have done and what we have learned. The final presentation will include a live, on-site demonstration. The client should be able to follow our guide, run a sample task, and check its evidence. That is the result we want to deliver. Thank you.

### 要点 / Key Points

- **中：**交付物覆盖系统、部署、文档和评测；课程评估还需要 Portfolio、个人 Work Logbooks 和反思报告。
  **EN:** Deliver the system, deployment guides, documents, and evaluation; assessment also requires the portfolio, individual Work Logbooks, and reflective reports.

- **中：**最终展示为现场实机演示，视频作为补充；交接时检查客户能否按指南运行样例。
  **EN:** The final presentation uses an on-site live demo, with video as support; handover checks whether the client can run a sample using the guide.

### 老师可能提问与简短回答 / Questions and Short Answers

1. **交付 / Delivery**  
   **问：**交付一个代码仓库就够了吗？  
   **Q:** Is handing over a code repository enough?  
   **答：**不够。还要提供依赖与配置说明、使用指南、知识内容、测试结果，并展示可以运行。  
   **A:** No. We also need setup details, guides, knowledge files, test results, and a demonstration that the system runs.

2. **验证 / Validation**  
   **问：**演示视频能证明系统可靠运行吗？  
   **Q:** Does a demo video prove the system is reliable?  
   **答：**视频说明一个流程如何运行；可靠性判断还需要测试案例、完整记录和失败结果。  
   **A:** A video shows one workflow. Reliability also needs test cases, full records, and failed results.

3. **部署 / Deployment**  
   **问：**Docker Compose 会把靶场也一起部署吗？  
   **Q:** Will Docker Compose also deploy the target lab?  
   **答：**计划重点是部署应用；靶场仍按独立 VM 安排，具体服务边界会写进部署说明。  
   **A:** The planned package focuses on the application. Targets remain separate VMs, with service boundaries explained in the deployment guide.

4. **复现 / Reproducibility**  
   **问：**另一台机器能得到完全相同的模型输出吗？  
   **Q:** Will another machine get exactly the same model output?  
   **答：**不保证文字完全一致。应记录版本、配置和输入，让人员能重复流程并检查是否满足相同条件。  
   **A:** Identical wording is not guaranteed. Record versions, settings, and inputs so others can repeat the workflow and check the same criteria.

5. **资源 / Resources**  
   **问：**交付时会包含团队的 API key 和订阅吗？  
   **Q:** Will the handover include the team’s API keys and subscriptions?  
   **答：**不把私人凭据放进交付包。提供配置示例，由接收方使用自己的模型访问资源。  
   **A:** Private credentials will not be included. We will provide configuration examples for the recipient’s own model access.

6. **验收 / Acceptance**  
   **问：**怎样判断客户交接已经完成？  
   **Q:** How will you know the client handover is complete?  
   **答：**核对交付清单，演示安装和样例任务，确认资料可访问，并记录反馈与未解决问题。  
   **A:** Check the delivery list, demonstrate setup and a sample task, confirm access, and record feedback and remaining issues.

7. **展示形式 / Presentation Format**  
   **问：**最后是海报展示还是现场演示？  
   **Q:** Is the final presentation a poster or a live demonstration?  
   **答：**按最新要求进行现场实机演示，并提交个人反思报告；录制视频不能代替现场演示。  
   **A:** The current requirement is an on-site live demo with personal reflective reports. A recorded video does not replace the live demonstration.
