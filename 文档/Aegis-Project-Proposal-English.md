# Aegis Project Proposal

**An Asynchronous Multi-Agent Prototype for Penetration Testing, Black-Box Vulnerability Assessment and Incident Response**

| Item | Details |
| --- | --- |
| Supervisor | Xiang Xu, China Jiliang University |
| Team | Bochen Zhang — 25407703; Cheng Chen — 25307667; Jiazhuang Liu — 25293517; Jinyuan Zhang — 25305422 |
| Submission date | 21 October 2026 |
| Version | 0.51, revised 12 October 2026 |

## Executive Summary

Aegis is a cybersecurity Agent prototype that accepts a natural-language task with a target URL, IP address or log input. It interprets the request, assigns work to specialist agents, uses tools, checks evidence and returns a result. Routine execution proceeds without step-by-step human instructions. The command-line interface displays progress and allows the user to stop a task.

The system will use Pi SDK to run a coordinating agent and specialist agents with separate contexts. Independent work can run asynchronously. Agents exchange task states, observations and evidence through a shared blackboard. Aegis manages scheduling, execution permissions, budgets and result acceptance. A local knowledge base and Skills supply reusable methods. A single controller maintains the shared blackboard, with local files preserving runtime state, reference material, raw evidence and reports.

The project covers penetration testing, black-box vulnerability assessment and incident response through log and alert analysis. Three local and three online labs form the initial test set. Further targets and incident cases will be added after the initial version. The plan is to demonstrate a multi-agent prototype in November 2026, complete the first six tasks in December, extend the system from January to March 2027, evaluate it in April and deliver it in May. Evaluation will record autonomous completion, evidence quality, coordination and execution time. The cash budget is USD 180 for model services and NZD 40 for printing, using existing computers.

## 1. Terms of Reference

Security testing requires decisions between tool calls. A service result may lead to a website check, and a response may suggest a further test. Incident analysis similarly requires connecting logs and alerts to explain an event. Individual tools provide observations; a complete task also requires planning, information exchange and verification.

Under the supervision of Xiang Xu, the team will develop an Agent prototype for these workflows. Local labs are supplied by the supervisor, online tasks use teaching labs, and incident response uses reproducible log or alert cases. The supervisor discussion on 12 October established natural-language input, asynchronous multi-agent operation, tool integration, local knowledge and Skills as central requirements. Incident analysis is included in the agreed delivery scope.

## 2. Rationale and Technology Choice

Aegis will combine task interpretation, delegation, tool execution and result verification. Agents can work on independent subtasks while dependent actions wait for evidence. The team's contribution is the application that coordinates this work, makes tool results available to other agents, checks completion claims and preserves a reviewable record.

Pi is an AI Agent toolkit with model sessions, custom tools and Skills. Aegis uses the SDK to create role-specific sessions; its scheduler, blackboard and acceptance rules are developed by the team. The installed SDK documentation and existing prototype provide a starting point for implementation.[1]

| Option | Fit and trade-off |
| --- | --- |
| Pi SDK | Existing tool-call prototype, direct JavaScript integration, reusable sessions and resource interfaces; Aegis still needs its own multi-agent coordination |
| Direct model API integration | Flexible, but requires additional conversation, tool-dispatch and result-handling code |
| An existing Agent CLI | Useful for manual use and comparison; the project needs application-controlled roles, concurrency, shared state and acceptance rules |

The selection is based on integration effort and project needs. Pi is not claimed to be the only suitable framework. ARTEX provides design references for Planner/Worker coordination, event notifications and persistent state. The project uses the saved source analysis rather than treating an article's performance claims as verified design guarantees.[2]

## 3. Objectives, Scope and Deliverables

### 3.1 User experience

The user submits a request such as “Complete this penetration-testing task” with a lab URL, or asks Aegis to analyse supplied logs. A coordinating agent identifies the objective and relevant input. The application checks the configured scope and budget before execution. Necessary missing information can be requested; the user does not have to select every action or write model prompts.

The initial interface is a CLI. Internal task data is structured, while the user request remains natural language. Model connections, permitted targets, file access and budgets are configured separately. Task logic is independent of terminal rendering so that another interface can be added later.

### 3.2 Three capabilities

| Capability | Input | Expected result |
| --- | --- | --- |
| Penetration testing | Task description and lab URL/IP | The required flag, answer or objective evidence, with the execution record |
| Black-box vulnerability assessment | Test request and online lab URL | Affected location, verification evidence and remediation advice |
| Incident response | Log or alert files and an analysis request | Incident assessment, timeline, relevant entities, evidence locations and response recommendations |

Incident response is limited to analysis and recommendations. The prototype does not autonomously change the affected business system. All three capabilities share scheduling, knowledge access, evidence handling and reporting.

### 3.3 Test scenarios

The first local labs are SpyderSecChallenge, brainpan2 and MATRIX-3. The first online labs are PortSwigger's SQL injection with hidden-data retrieval, unprotected administrative functionality and simple file path traversal.[3]

| Additional scenarios | Purpose |
| --- | --- |
| Kioptrix Level 1 and DC-1 | Development on further local targets |
| SQL injection login bypass and an unpredictable administrative URL | Development on further online targets |
| DC-2 and non-recursive removal of path traversal sequences | Held out until final evaluation |
| I1: suspicious activity in authentication logs | Incident assessment and account/timeline evidence |
| I2: suspicious requests in web access logs | Correlation of requests, affected entities and advice |
| I3: normal activity with a misleading alert | Check for unsupported incident claims; held out until evaluation |

The incident cases are a proposed three-case set. The team will prepare anonymised or synthetic inputs and independent reference answers, then freeze their versions before formal evaluation. Lab sources are listed in Appendix A.

### 3.4 Deliverables

The final delivery includes the runnable prototype and source code, configuration and deployment instructions, a user guide, local knowledge and Skills, task reports and evaluation data, and English presentation materials. It must demonstrate natural-language input, asynchronous agent coordination, evidence-based result acceptance and the three capabilities above.

## 4. Technical Approach

### 4.1 Architecture

```mermaid
flowchart TB
    USER[Natural-language task and URL or logs] --> CLI[Aegis CLI]
    CLI --> MAIN[Main Agent: interpret, delegate, replan]
    MAIN --> CONTROL[Aegis scheduler and execution controls]
    CONTROL --> RECON[Reconnaissance Agent]
    CONTROL --> TEST[Testing Agent]
    CONTROL --> VERIFY[Verification Agent]
    CONTROL --> INCIDENT[Incident Analysis Agent]
    MAIN & RECON & TEST & VERIFY & INCIDENT <--> PI[Pi SDK sessions and language model]
    MAIN & CONTROL & RECON & TEST & VERIFY & INCIDENT <--> BOARD[Shared blackboard]
    BOARD <--> FILES[Local event log and state snapshots]
    KNOWLEDGE[Local knowledge, Skills and prompts] --> MAIN & RECON & TEST & VERIFY & INCIDENT
    RECON & TEST & VERIFY & INCIDENT --> GATE[Checked tool interfaces]
    GATE --> TOOLS[Kali tools and Node.js functions]
    TOOLS --> INPUT[Permitted labs or log inputs]
    TOOLS --> EVIDENCE[Evidence files and execution logs]
    EVIDENCE --> BOARD
    BOARD --> REPORT[Verified result and report]
    REPORT --> CLI
```

Each agent has its own session, role prompt, tools and context. Role heterogeneity does not require different model providers. The initial proposal allows up to three concurrent subagents; roles are created as needed. The coordinating agent interprets and plans, while program rules govern scheduling and acceptance.

### 4.2 Asynchronous work and acceptance

A subtask starts when its dependencies, permissions, tool availability and budget allow it. Independent subtasks can overlap. A completed result can trigger the next action without waiting for every other subtask. Actions that could interfere with the same resource are scheduled in sequence.

A completion claim must include an execution record and evidence. Program checks validate the record and references; a verification role assesses whether the content supports the claim. Unsupported claims return for more work or are marked incomplete. This reduces unchecked completion claims but does not guarantee that model judgements are always correct.

The scheduler monitors execution state and progress. A slow tool, an outstanding model request and a stalled task are treated separately. Cancellation, timeout, limited retry and replanning have explicit outcomes. The system stops when the objective is verified, a limit is reached or the user cancels.

### 4.3 Tools and the blackboard

The team will primarily wrap existing Kali tools, adding structured parameters, execution checks, parsing and evidence capture. Simple HTTP, text and file operations may be implemented in Node.js. The actual tool set follows manual task reproduction rather than a fixed tool count.

Tools are registered with Pi SDK. The model requests a tool with arguments; Aegis checks them and performs the operation. The application automatically records timing, inputs, exit state, output and evidence references. Directly parsed observations are saved by code, while model interpretations are stored as candidates for verification.

The shared blackboard contains tasks, dependencies, claims, execution attempts, observations and evidence locations. Agents access it through application interfaces. One controller serialises state updates and records task assignments before execution starts. Runtime state is kept in memory and persisted through a JSONL event log and periodic JSON snapshots. Recovery loads a snapshot and replays subsequent events. Raw outputs and large files are stored separately. Program checks maintain valid states and reject duplicate records; evidence checking determines whether a conclusion is supported.

### 4.4 Local knowledge, Skills and prompts

Knowledge files contain method references, tool documentation, incident and vulnerability information, and reporting guidance. Skills describe when and how to carry out a workflow. Role prompts define responsibilities and output expectations. These resources remain in versioned local directories.

At startup, Aegis checks resources and updates a local search index. Agents first receive Skill descriptions and read relevant instructions on demand, following Pi's resource mechanism.[4] Reference material initially uses tag filtering and BM25 text retrieval. Results include source locations; no relevant result is an acceptable outcome. Run records store the versions and hashes used, while the reference library remains in its own local directories.

Public Skills will be reviewed and adapted to the available tools before use. Skills and retrieval serve different purposes; the project does not assume that one makes the other obsolete. Verified historical method summaries can support normal use, but formal evaluation excludes previous answers and records from the same task.

### 4.5 Incident analysis and reporting

An incident role extracts events and relevant entities from the supplied logs, correlates a timeline and proposes an assessment. A verification role checks the cited records. Reports include event interpretation, evidence locations, uncertainties and suggested response actions, including normal or inconclusive findings where appropriate.

Testing reports return the verified objective result or vulnerability evidence. Incomplete tasks state what was achieved and why execution stopped. A reporting prompt organises the explanation, and program checks validate required fields and evidence references.

### 4.6 Runtime, recovery and model access

| Component | Plan |
| --- | --- |
| Application | JavaScript / Node.js 22.23.2; project minimum 22.19 |
| Pi | CLI and `@earendil-works/pi-coding-agent` SDK 0.87.1 |
| Existing prototype | Windows 11 with WSL2 Ubuntu 22.04; one SDK tool-call workflow verified |
| Planned runtime | Windows 11 with WSL2 Kali Linux; compatibility and tool versions checked during prototyping |
| Network | Windows proxy with WSL mirrored networking and automatic proxy configuration; model and target connectivity tested separately |
| Labs | VMware NAT during development; a separate target computer preferred for the final demonstration |
| Persistence | Local event logs, state snapshots and evidence files; no database service |
| Credentials | Pi's configured model by default; optional backup endpoint in Aegis settings, with secrets kept outside task records |

Kali WSL is supported, but minimal images may require installation of the chosen tools.[5] Cross-computer demonstrations require a tested private route or port mapping. Agent tools cannot read target VM disks, teacher solutions or reference answers.

Only one controller may own a task directory at a time; subagents cannot directly overwrite its shared state files. For recovery, Aegis reconstructs the task from blackboard records and evidence. Completed operations reuse saved results. In-flight or uncertain operations are reconciled before retrying, especially where repetition could change the target. A compatible backup API can handle service-availability failures after reconciliation. Provider switching is not a mechanism for bypassing service usage restrictions.

The multi-agent scheduler, blackboard, knowledge retrieval and incident capability remain planned work. The current demo establishes SDK and custom-tool feasibility only.

## 5. Acceptance and Evaluation

The first six testing tasks and six additional tasks will each run three times: 36 runs. Three incident cases will each run three times: nine runs. The total is **45 task runs**, with two labs and one incident case held out until final evaluation. Repetition identifies common failure modes and variation; it cannot establish a reliable success rate for arbitrary unseen targets.

Each run uses fresh task and agent contexts, reset targets or inputs, and fixed versions of code, models and resources. Previous same-task answers are excluded. Failure, timeout and human assistance remain part of the results. Coordination and fault handling are tested separately.

| Assessment | Evidence |
| --- | --- |
| Autonomous completion | Lab acceptance condition or independent incident reference; distinguish autonomous, assisted, failed and cancelled runs |
| Evidence quality | Whether the claimed result is supported, with omissions, unsupported claims and missing references recorded |
| Efficiency | Total and subtask duration, tool counts and available model-usage figures |
| Coordination | Overlapping independent work, dependency ordering, result reuse and duplicated effort |
| Incident analysis | Timeline, entities, source locations and appropriateness of advice |
| Fault handling | Timeout, cancellation, duplicate claiming, stale results, restoration and backup-model compatibility |

The supervisor suggested approximately 20 minutes as a reference for the initial local tasks. It is a performance goal to investigate rather than a verified guarantee. Final demonstrations will show task submission, agent coordination, evidence checking and results from all three capabilities.

## 6. Team Roles, Skills and Communication

| Member | Main responsibility | Learning focus | Reviewer |
| --- | --- | --- | --- |
| Jinyuan Zhang | CLI, Pi integration, asynchronous scheduling, blackboard interfaces and recovery | JavaScript concurrency, session isolation, file persistence | Jiazhuang Liu |
| Jiazhuang Liu | Tool adapters, execution controls, evidence parsing and verification interfaces | Kali tools, HTTP, processes, parameters and outputs | Jinyuan Zhang |
| Cheng Chen | Knowledge, Skills, retrieval, prompts, incident workflow and reporting | File indexing, log analysis and evidence-based reporting | Jinyuan Zhang |
| Bochen Zhang | Lab and log cases, test and statistics scripts, coordination tests, deployment and demonstrations | Environment setup, experiments and result checking | Jiazhuang Liu |

All members participate in manual reproduction, integration, documentation and the English presentation. Module owners fix their code; test results are then checked again. AI-assisted code must be understood and reviewed.

Proposal preparation is estimated at 15 team-hours per week for two weeks, or 30 hours. Development is estimated at 350 hours per person, or 1,400 team-hours, including learning, implementation, testing and communication. The plan spans 30 calendar weeks with two buffer weeks, giving 28 active weeks at an average of 12.5 hours per person. These are planning estimates.

The team checks progress online each Sunday, uses written communication for routine issues, sends a weekly supervisor update and plans a supervisor discussion every two weeks. Decisions, owners and due dates are recorded.

## 7. Methodology and Work Breakdown

The project uses incremental development. The first coordination example will contain a main agent and two subagents, demonstrating asynchronous work, result sharing and acceptance checks. The team will then complete an end-to-end local task, expand to the initial six tasks and develop incident analysis. Each increment includes runnable code, review and verification.

| Work package | Dates | Coordinator | Team hours | Output |
| --- | --- | --- | ---: | --- |
| W1: scenarios and requirements | 8 Oct–8 Nov 2026 | Bochen Zhang | 70 | Proposal, task inputs and acceptance checks; includes 30 proposal hours |
| W2: Agent and blackboard prototype | 26 Oct–30 Nov 2026 | Jinyuan Zhang | 160 | Natural-language input, sessions, asynchronous scheduling and shared state |
| W3: knowledge, Skills and reports | 9 Nov–13 Dec 2026 | Cheng Chen | 160 | Local retrieval, versioned resources and reporting |
| W4: local penetration tasks | 2 Nov–13 Dec 2026 | Jiazhuang Liu | 120 | Three local task results |
| W5: online vulnerability tasks | 14–31 Dec 2026 | Jiazhuang Liu | 90 | Three online task results |
| W6: incident response and extensions | 4 Jan–31 Mar 2027 | Bochen Zhang | 420 | Incident workflow, four development targets and efficiency improvements; Cheng Chen leads the incident workflow |
| W7: evaluation | 22 Mar–30 Apr 2027 | Bochen Zhang | 230 | Frozen version, 45 task runs and fault-handling checks |
| W8: deployment and handover | 26 Apr–23 May 2027 | Cheng Chen | 180 | Software, documentation, portfolio and English demonstration |
| **Total** | | | **1,430** | 30 proposal hours and 1,400 development hours |

Work packages overlap for environment preparation and integration. W2 starts with the first usable W1 case; W3 and tool work integrate once interfaces are available. W6 builds on the initial version. W7 prepares the evaluation environment before the 31 March version freeze; formal runs follow the freeze. Coordinators organise contributions rather than completing each package alone.

Internal milestones are 30 November for the prototype, 31 December for the initial six tasks, 15 January for interim material review, 31 March for the evaluation freeze, 30 April for evaluation, 14 May for final material review, 21 May for demonstration and 23 May for handover. Apart from the proposal deadline, these are team planning dates rather than confirmed institutional deadlines.

## 8. Risk and Issue Management

| Risk | Response |
| --- | --- |
| Multi-agent duplication and model cost | Limit concurrency, enforce dependencies, share evidence and measure actual overhead |
| Unsupported completion claims or stalled work | Evidence checks, progress monitoring, bounded retries and replanning |
| Added scope exceeds available effort | Deliver a testable prototype of each capability first; adjust additional targets and optimisation work based on actual effort |
| Incorrect interpretation or irrelevant knowledge | Preserve sources, check applicability and allow inconclusive findings |
| Kali, proxy or target connectivity issues | Verify tools and routes during the prototype stage and document working settings |
| Model service limits or outages | Limit requests, save state and use a tested backup when appropriate |
| Evaluation contamination | Separate target files and answers; freeze resources and retain held-out cases |

Risks, owners and actions are reviewed after each increment. Multi-agent operation and incident response increase the earlier estimate's uncertainty; the first implementation will be used to revise workload estimates.

## 9. Estimated Project Costs

| Item | Budget basis | Cash budget |
| --- | --- | ---: |
| ChatGPT Plus | Existing planning allowance: 8 months at USD 20/month | USD 160 |
| Backup API | Cumulative usage cap for a compatible API such as DeepSeek | USD 20 |
| Printing | Two sets at NZD 20 | NZD 40 |
| Hardware, tools and labs | Existing computers, supplied images and free resources | No new purchase budget |

The cash budget is **USD 180 plus NZD 40**, funded by the team. Multi-agent requests remain subject to service quotas and concurrency limits; a subscription does not imply unlimited use. API consumption is billed separately. Actual costs will be recorded.

For the course's resource-cost exercise, 1,430 student hours at an assumed NZD 15/hour equal NZD 21,450. Twenty supervisor-resource hours at the guideline rate of NZD 142/hour equal NZD 2,840 before GST, giving NZD 24,290 in resource valuation. This is not a wage bill or a payment to the supervisor. The student rate is a planning assumption. Existing hardware is recorded as a resource without invented depreciation charges.

## References

[1] Pi. *Coding Agent SDK*. https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/sdk.md . Implementation baseline: installed `@earendil-works/pi-coding-agent` 0.87.1 documentation and examples.

[2] ARTEX source backup. Commit `f66ac54fd6c6b0777faab217aa6083f83cfe29a8`. https://github.com/dikoweii/AR-TEX/tree/f66ac54fd6c6b0777faab217aa6083f83cfe29a8 . [Local source analysis](../docs/research/ARTEX-source-architecture.md).

[3] PortSwigger. *Web Security Academy labs*. https://portswigger.net/web-security/all-labs . Specific task links appear in Appendix A.

[4] Pi. *Skills*. https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/skills.md . Anthropic. *Equipping agents for the real world with Agent Skills*. https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills . Example structures: https://github.com/anthropics/skills .

[5] Kali Linux. *Kali WSL* and *Minimum Install Setup Information*. https://www.kali.org/docs/wsl/wsl-preparations/ ; https://www.kali.org/docs/troubleshooting/common-minimum-setup/ .

[6] OWASP Foundation. *Web Security Testing Guide v4.2*. https://wstg.owasp.org/v4.2/4-Web_Application_Security_Testing/ .

[7] Xu, X. (12 October 2026). *Aegis project discussion*. [Saved transcript](会议记录/与许翔-2026-10-12-原始转写.txt).

[8] Kaskenpalo, P. *R&D Project for Cycle13 – 23H_0928*. [Saved course briefing](会议记录/Cycle13-23H_0928-原始转写.txt). *Project Proposal Requirements and Assessment Guideline v2.1-3*, supplied course document.

## Appendix A: Scenario Sources

Local initial images: SpyderSecChallenge, brainpan2 and MATRIX-3, supplied by the supervisor. The following public tasks are planned:

- [Hidden-data retrieval](https://portswigger.net/web-security/sql-injection/lab-retrieve-hidden-data)
- [Unprotected administrative functionality](https://portswigger.net/web-security/access-control/lab-unprotected-admin-functionality)
- [Simple path traversal](https://portswigger.net/web-security/file-path-traversal/lab-simple)
- [Kioptrix Level 1](https://www.vulnhub.com/entry/kioptrix-level-1-1,22/)
- [DC-1](https://www.vulnhub.com/entry/dc-1,292/)
- [DC-2](https://www.vulnhub.com/entry/dc-2,311/)
- [SQL injection login bypass](https://portswigger.net/web-security/sql-injection/lab-login-bypass)
- [Unpredictable administrative URL](https://portswigger.net/web-security/access-control/lab-unprotected-admin-functionality-with-unpredictable-url)
- [Non-recursive traversal-sequence removal](https://portswigger.net/web-security/file-path-traversal/lab-sequences-stripped-non-recursively)

DC-1 and DC-2 import compatibility with the planned VMware environment will be checked before their development or evaluation phases. Incident cases and reference labels will be prepared and versioned by the team.

## Appendix B: Weekly Schedule and Resource Assumptions

Each member's planned weekly allocation is 12.5 hours: Tuesday 19:00–22:00 and Thursday 19:00–22:00 for development, Friday 20:00–20:30 for supervisor updates or feedback, Saturday 14:00–17:00 for integration, and Sunday 19:00–22:00 for learning, team review and documentation. All times are China Standard Time, UTC+8. Individual work takes place on members' computers; coordination is online.

The weeks of 21–27 December 2026 and 8–14 February 2027 are buffers. Supervisor discussions are provisionally fortnightly from 16 October 2026 to 14 May 2027. Resource valuation assumes 16 half-hour discussions, eight hours of document review and four hours of demonstrations/review: 20 hours in total.

Each member is allocated 7.5 proposal hours and 350 development hours, totalling 357.5 hours. Team roles, weekly slots and internal dates are proposed arrangements to be agreed by the group.

## Appendix C: Project Statement

Aegis is a student research and development prototype produced under project supervision. The team is responsible for implementation, experiments, documentation and presentation; the supervisor provides project direction and review. Results are reported for the tested teaching environments and log cases, with failures and human assistance disclosed.

Third-party sources and components will retain attribution and applicable licence notices. This statement was drafted for the project; it is not represented as the institution's official standard disclaimer. Any required institutional wording must be taken from the current course materials before submission.
