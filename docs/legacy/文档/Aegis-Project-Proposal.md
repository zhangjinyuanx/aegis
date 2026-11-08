# Aegis: A General-Purpose Autonomous Cybersecurity Agent

## Project Proposal — Cover Sheet

| Field | Details |
| --- | --- |
| Client | XU Xiang |
| Team members | Jinyuan Zhang, Jiazhuang Liu, Bochen Zhang, Cheng Chen |
| Mentor | XU Xiang |
| Date | 20 October 2026 |
| Version | 0.5 — Draft |

<div style="page-break-after: always;"></div>

## Executive Summary

Aegis will help security analysts, penetration testers, incident responders, and SOC teams manage complex security work. XU Xiang is both the client and mentor. The system will support black-box vulnerability discovery, penetration testing, and incident response through one natural-language interface, separately or in combined requests.

Built on Pi SDK and pi-subagents, Aegis will use a Lead, Workers, and a Verifier, supported by security Skills and shared task and evidence records. Users can guide the work and check evidence-linked reports. Testing will use authorized labs and prepared logs; incident response will provide analysis and advice.

The team will use Agile with two-week cycles from 22 October 2026 to 24 May 2027, planning 327 effective hours per member. The January mid-project review will check progress before final evaluation and handover in May.

Main risks are unsupported agent claims, stalled work, model limits, and integration delays. Evidence checks, recovery rules, spending limits, and early demonstrations will help control them. Evaluation will compare quality, time, and model use with a single-agent baseline under matched conditions.

Planned team spending is NZ$582.12. Including team labour, contingency, and mentor time, the estimated project cost is NZ$45,381.52 (Section 10). Delivery includes the working system, source code, guides, evaluation results, portfolio, and individual records and reports.

We recommend proceeding through checked increments. The 5 November coordination demo and 17 December recovery check will test feasibility; serious problems will trigger a scope and schedule review with the client.

<div style="page-break-after: always;"></div>

## Project Schedule at a Glance

| Period | Main Work / Checkpoint |
| --- | --- |
| 22 Sep–22 Oct 2026 | Proposal preparation; entry interface with team and evidence boards by 22 Oct |
| 23 Oct–19 Nov 2026 | Multi-agent and review demo by 5 Nov; file structure and Aegis demo by 19 Nov |
| 20 Nov 2026–28 Jan 2027 | Penetration tools, recovery, review checks, Verifier, and discovery tools; mid-project review in mid-to-late Jan |
| 1–14 Feb 2027 | Chinese New Year break: no work or meetings |
| 15 Feb–20 Mar 2027 | Incident response, combined tasks, and integration |
| 21 Mar–24 May 2027 | Baseline comparison, improvements, final assessments, and handover |

Part 1 ends on 20 March; Part 2 starts on 21 March. Handover is planned for 20 May and final submissions and the on-site demo for 24 May. Section 9 gives milestones; Appendix A gives detailed work and hours.

## 1. Terms of Reference

Aegis is a student research and development project for XU Xiang, who is both client and supervisor. Its purpose is to build and evaluate an autonomous cybersecurity agent that works alongside human analysts.

The intended users are security analysts, penetration testers, incident responders, and SOC teams. They need help managing security tasks with many steps and large amounts of tool output or logs. This work can exceed what analysts can handle within the available time.

Users will describe tasks in natural language and provide targets or logs. Aegis will plan work, use tools, and report evidence, while analysts guide the investigation and decide what action to take. Lab evaluation will help the client judge its value and limits.

## 2. Rationale for the Project

Vulnerability discovery, penetration testing, and incident response use different methods but share planning, tool use, evidence checks, and reporting. A common workflow can reduce the need to switch systems or explain each technical step. Users could also combine these tasks in one request and receive a linked report.

Task-specific Skills will guide each method while Aegis shares task management and evidence handling. Discovery requires reproducible vulnerability evidence, penetration testing checks an agreed goal, and incident response explains events using logs.

| Existing Approach | Relevant Features | Implication for Aegis |
| --- | --- | --- |
| NYU CTF single-agent baseline | One agent reasons and calls tools. | A simpler alternative and a baseline for judging the value of multiple roles. |
| ARTEX | Autonomous penetration testing with multiple agents, shared investigation records, and reports. | Useful design ideas for coordinated investigation and reporting. |

Aegis will bring the three task types into one workflow and add a dedicated Verifier for readiness, subtask results, and final reports. The key challenge is to check evidence and handle stalled or incomplete work without excessive time or model use. Comparison with the baseline will test whether the proposed design is worthwhile.

The opportunity is a reusable system for several security needs, with Skills that can be updated as methods change. Early prototype and coordination checks will guide further development; unresolved problems will prompt a scope and schedule review with the client.

## 3. Objective and Scope

### 3.1 Project Goal

Develop and evaluate one agent system for vulnerability discovery, penetration testing, and incident response, separately or in combined requests. It will use task-specific Skills within a shared process for planning, execution, evidence review, and reporting under human guidance.

### 3.2 Functional Requirements

| ID | Area | Requirement |
| --- | --- | --- |
| FR-01 | Task input | Accept natural-language requests with a target URL, IP address, or log files. Ask for missing information when needed. |
| FR-02 | Vulnerability discovery | Find black-box vulnerabilities from external target behaviour, without source-code access. Report affected locations, trigger conditions, reproduction steps, and proof-of-concept (PoC) evidence. |
| FR-03 | Penetration testing | Carry out penetration tests against agreed goals. Record test steps, any exploit chain, and evidence of whether the goal was reached. |
| FR-04 | Incident response | Analyse logs and alerts to provide attack timelines, evidence, and response advice. State when data is insufficient, and do not automatically change live systems. |
| FR-05 | Agent coordination | Coordinate the Lead, Workers, and Verifier asynchronously. Run independent subtasks in parallel and schedule ready work as results arrive, without waiting for all Workers. Dependent work must wait for required inputs. |
| FR-06 | Task and result review | Review readiness before execution and check subtask results and final reports against saved evidence and execution records. Require supporting records for completion claims, and request further checks when evidence is missing or weak. |
| FR-07 | Tool integration | Connect security tools and log readers through Pi custom tools and extension interfaces. Record their inputs, outputs, and execution status for later review. |
| FR-08 | Task and evidence records | Track task owners, dependencies, and progress on a task board. Link task IDs to observations, hypotheses, findings, and review notes on a shared evidence blackboard. |
| FR-09 | Security Skills | Provide reusable, editable Skills for all three task types. Load them as needed to guide tool use, testing, evidence collection, and analysis. |
| FR-10 | Progress and reporting | Show task progress and current results. Return a final or partial report with findings, evidence references, unresolved questions, and any execution failures. |
| FR-11 | Execution monitoring | Flag timeouts or lack of progress, distinguishing possible stalls from waiting for inputs or running tools. Support limited retries, reassignment, replanning, or a failure report within the task budget. |
| FR-12 | Knowledge management | Maintain an editable local library of tool guides, vulnerability descriptions, and log field definitions. Agents will search and read it through Pi file tools and retain source references. |
| FR-13 | User control and recovery | Let users add information, change instructions, pause, resume, or cancel tasks. Save state and evidence, and check unfinished work before resuming after a pause or interruption. |
| FR-14 | Combined tasks | Break combined requests into security tasks, follow their requested order and dependencies, and return a combined report with results and evidence for each task. |

### 3.3 Non-Functional Requirements

These quality requirements may apply to several functions.

| ID | Area | Related Functions | Requirement |
| --- | --- | --- | --- |
| NFR-01 | Evidence traceability | FR-06, FR-08, FR-10 | Every finding presented as confirmed must have references to saved evidence that reviewers can open. |
| NFR-02 | Result clarity | FR-02, FR-03, FR-04, FR-10 | Reports must distinguish observations, possible explanations, confirmed findings, and unresolved questions. |
| NFR-03 | Status accuracy | FR-05, FR-10, FR-11, FR-13 | Task status must match recorded execution and review results. A task stopped by a time or model-use limit must not be marked successful unless its success conditions have been met. |
| NFR-04 | Task scope | FR-01, FR-07, FR-09, FR-12 | Tool and file operations must stay within the target and access limits configured for the task. |
| NFR-05 | Answer isolation | FR-02, FR-03, FR-04, FR-09, FR-12 | Agents must not have access to lab answer keys or internal target configurations during testing. |
| NFR-06 | Credential protection | All functions using model or tool credentials | Model and tool credentials must be kept outside source code, task evidence, and reports. |
| NFR-07 | Reproducibility | FR-02, FR-03, FR-04, FR-07, FR-08 | Test records must identify the tool versions, settings, inputs, and evidence needed for another person to repeat the test and check the result. |
| NFR-08 | Deployment | Whole system | A person following the deployment manual must be able to start the system with Docker Compose and run a sample task in the documented environment. |
| NFR-09 | Knowledge maintenance | FR-09, FR-12 | Skills and reference files must be stored separately from core code so their content can be updated without editing that code. |
| NFR-10 | Task success target | FR-02, FR-03, FR-04, FR-14 | For the defined test cases, the proposed target is for at least 90% of tasks to meet their predefined success conditions. Include all evaluated tasks in the calculation. Assess incident response against the expected events and timelines. |
| NFR-11 | PoC reproducibility target | FR-02, FR-03 | For reported vulnerabilities in the defined test cases, the proposed target is for at least 90% of submitted PoCs to be independently reproduced. Include all submitted PoCs in the calculation. This measure does not apply to incident response. |
| NFR-12 | Completion time target | FR-02, FR-03, FR-04, FR-14 | For the defined test cases, the proposed target is for at least 90% of successfully completed tasks to finish within 40 minutes. Report failed tasks and timeouts separately. |
| NFR-13 | Resource measurement | FR-05, FR-07, FR-11 | Evaluation records must include elapsed time, token use, and tool call counts for each run. |
| NFR-14 | Baseline comparison | FR-02, FR-03, FR-04, FR-14 | Compare Aegis with the NYU single-agent baseline using the same model, tools, test cases, and budget limits. |

### 3.4 Technical Infrastructure

| Resource | Purpose | Owner / Provider |
| --- | --- | --- |
| Development computers with Kali Linux, including the current WSL2 environment | Run the agent, develop tool connections, and execute security tools such as nmap and sqlmap. | Jinyuan; team equipment |
| Node.js, JavaScript, Pi SDK, and pi-subagents | Build the application and coordinate agent roles. Reuse sessions, tools, role files, asynchronous runs, and Mission records. Build the Aegis interface and link task records to evidence. | Jiazhuang |
| Separate lab virtual machines and a network connection | Host assessment targets and allow the agent to access them over the network. | Jinyuan; mentor supplies some images |
| Log and alert samples with reference answers | Test incident analysis and compare the output with known events. Keep reference answers available only to evaluators. | Cheng; Jinyuan and Bochen support |
| ChatGPT subscription access through OAuth, a backup DeepSeek API connection, and Internet access | Run model calls for development, agent execution, and evaluation. | Jinyuan; team funded |
| Docker, Docker Compose, Git, and local storage | Package the system, manage source code, run the baseline environment, and save task data and evidence. | Jiazhuang: deployment; Bochen: storage |

We choose Pi SDK with pi-subagents for role files and configurable acceptance checks. Role files set prompts, tools, and Skills; background checks can run our verification commands (Bailon, n.d.-a, n.d.-c).

We will reuse asynchronous runs, completion notifications, run controls, and linked Mission records (Bailon, n.d.-b, n.d.-c, n.d.-d). Aegis code will enforce dependencies and required reviews, apply recovery rules, and connect security evidence to the user interface.

The team will provide its computers, network access, and lab equipment; the university will not provide a server. XU Xiang will provide guidance and materials, including lab images, while the team sets up and maintains the environments.

Jinyuan will manage model accounts, API keys, and Linux/network support. Required skills are covered in Section 4.

### 3.5 Deliverables

- Working Aegis system and source code, including tool connections and role instructions.
- Security Skills and reference libraries, with content maintenance instructions.
- Docker Compose package and deployment guide for running a sample task.
- Design, development, and test documents, including cases, logs, and baseline results.
- User manual for setup, task submission, progress, and results.
- Technical report covering design, evaluation, and limits.
- On-site English presentation and live demonstration, with a supporting demo video.
- Team portfolio, individual Work Logbooks, and personal reflective reports.

## 4. Skills Analysis

Learning will follow project needs, before or during the related tasks. Appendix A assigns dates, members, and hours for these topics.

| ID | Area | Specific Skills and Knowledge to Learn | Team Knowledge Gap | Learning Approach |
| --- | --- | --- | --- | --- |
| L-01 | Cybersecurity | TCP/IP and HTTP; authentication and access control; web vulnerabilities; attack paths; PoC evidence; log fields and timelines. | Understanding how flaws and attacks arise, and which evidence supports a finding. | Read task-related references, ask the supervisor about unclear concepts, and connect theory to small lab examples. |
| L-02 | Agent development | Tool calls; role instructions; task states and dependencies; asynchronous coordination; context limits; hallucinations; retries and recovery. | Turning agent decisions into a reliable process with clear states and checks. | Study Pi SDK and pi-subagents documentation and code examples, then try each concept in a small prototype. |
| L-03 | Knowledge management | Skills, references, and evidence; file organization; keyword search; source reliability; updates. | Preparing knowledge that agents can find and use without treating general advice as task evidence. | Study sample libraries and practise organizing, finding, and reading information with existing file tools. |
| L-04 | Docker | Images and containers; Dockerfiles; volumes; networks; environment variables; Compose services and startup dependencies. | Packaging the system, saving data, and connecting services across environments. | Read Docker documentation and use small examples before applying concepts to deployment. |
| L-05 | Agile project work | Iterative and incremental delivery; priorities; estimates; work-in-progress limits; completion conditions; review and replanning. | Applying Agile to a small remote team with changing technical needs. | Use the Agile Alliance resources in Section 7 and practise planning, reviewing, and updating two-week cycles. |

Members may use AI explanations, checked against sources or practical examples. Learning hours are included in the project workload and will be updated as needed.

## 5. Team Roles

| Member | Role | Main Focus |
| --- | --- | --- |
| Zhang Jinyuan | Security Developer | Security workflow design and tool integration. |
| Liu Jiazhuang | Agent Developer | Agent coordination; UI design and implementation. |
| Zhang Bochen | Knowledge Developer | Security Skills integration; log and information storage workflow design. |
| Chen Cheng | Evaluation Developer | Review feature design; single-agent baseline and testing. |

Cheng defines review checks with Jinyuan's security input; Jiazhuang connects them to the agent workflow. Bochen organizes Skills and stored records for use by the system and evaluators. Detailed tasks are assigned in Appendix A.

## 6. Team Schedule for Part 1

The team will work remotely for up to 12 hours per member each full week. All times below are China Standard Time (UTC+8); the front schedule shows the project dates and break.

### 6.1 Weekly Work Schedule

| Day | Planned Time | Hours per Member | Main Activity |
| --- | --- | ---: | --- |
| Tuesday | 12:00–16:00 | 4 | Module work and the mentor/client meeting every two weeks. |
| Thursday | 18:00–22:00 | 4 | Module development, testing, or knowledge preparation. |
| Saturday | 14:00–18:00 | 4 | Remote joint work, integration, and review of current tasks. |
| **Weekly capacity** | | **12** | |

The first week starts on Thursday, 22 October. Section 9.1 sets the time budget; only actual work supported by evidence will count.

### 6.2 Mentor and Client Meetings

Online meetings with XU Xiang will run every two weeks on Tuesday, 12:00–12:30, starting 27 October 2026. The 2 February meeting is skipped for the break; meetings resume on 16 February and continue through 11 May. Meetings cover working results, blockers, feedback, and next priorities.

Earlier meetings took place on 22 September and 12 October. These meetings and the planned reviews are included in the mentor cost estimate.

## 7. Project Management Methodology or Approach

### 7.1 Chosen Approach and Rationale

The project will use Agile to build in small steps and improve through repeated cycles and feedback (Agile Alliance, n.d.-b). Early prototypes will test how agent roles, tools, Skills, and reviews work together before the team expands the system.

Two-week cycles match client meetings and help four remote members coordinate within their weekly hours. A Kanban-based board will show To Do, In Progress, In Review, and Done, with owners and completion conditions. Limiting work in progress and resolving blockers will help keep work manageable (Agile Alliance, n.d.-a).

### 7.2 Planning and Review Cycle

Each cycle selects a small goal based on value, dependencies, risk, and available hours. Members build and test the work, check completion conditions, and use client feedback to update priorities and estimates.

The dated outputs in Section 9 are checkpoints within these cycles. The 5 November demo checks coordination and a basic review flow; the 17 December check tests stall detection and recovery. If core functions remain blocked, the team and client will revise scope or timing before adding more work.

### 7.3 Work Breakdown Structure

The WBS groups work into manageable outputs (Norman et al., 2006). Packages may overlap across cycles; testing and documentation continue throughout development.

| WBS | Phase / Work Package | Key Activities | Main Output |
| --- | --- | --- | --- |
| 1.1 | Definition and planning | Confirm needs, requirements, priorities, and estimates. | Proposal and updated plan. |
| 1.2 | Project control | Track tasks, risks, decisions, hours, and costs. | Management records. |
| 2.1 | Setup and entry interface | Configure Pi, model access, labs, and task input. | Working environment and interface. |
| 3.1 | Agent coordination | Configure roles, asynchronous runs, and dependencies. | Multi-agent workflow. |
| 3.2 | Information storage | Organize files; link tasks, logs, and evidence. | File structure and shared boards. |
| 3.3 | Review | Define checks; implement code validation and Verifier review. | Readiness and result checks. |
| 3.4 | Monitoring and user control | Detect stalls; handle retries, interruption, and recovery. | Monitoring and control features. |
| 3.5 | Reporting | Present findings, evidence, failures, and open questions. | Task reports. |
| 4.1 | Skills and references | Prepare, integrate, and maintain security knowledge. | Skills and reference libraries. |
| 4.2 | Security task modules | Integrate discovery, penetration testing, and log analysis. | Three task capabilities. |
| 4.3 | Combined tasks | Connect task order, dependencies, and reporting. | Combined-request workflow. |
| 5.1 | Verification | Check requirements, failures, and recovery. | Cases, logs, and defect records. |
| 5.2 | Evaluation and improvement | Compare with the baseline; fix and retest faults. | Evaluation report and checked system. |
| 6.1 | Deployment and guides | Package Docker Compose; document setup and use. | Deployment package and manuals. |
| 6.2 | Client handover | Deliver code, Skills, results, and guides; demonstrate use and record limits. | Final package and handover record. |
| 7.1 | Learning | Study Section 4 topics alongside related work. | Learning records and examples. |
| 7.2 | AUT assessments | Prepare proposal, January review, portfolio, live demo, video, and personal reports. | Assessment submissions and feedback. |

Section 5 identifies module owners; Appendix A assigns work, dates, and hours.

## 8. Risk and Issues Management

### 8.1 Planning Approach

The team will record possible future problems in a risk register and actual problems in an issue log. Each risk has an owner responsible for monitoring and response. Identification, assessment, response, and review will continue throughout the project (Lavanya & Malarvizhi, 2008).

### 8.2 Risk Register

Likelihood and impact use Low, Medium, or High ratings, reviewed each cycle. High impact threatens a core function or milestone; Medium requires rework within the plan; Low needs a minor adjustment.

| ID | Risk and Possible Effect | Likelihood | Impact | Planned Response | Owner | Status |
| --- | --- | --- | --- | --- | --- | --- |
| R-01 | **Scope:** Extra features or changes to the three task types could increase the work beyond the team's available time. | Medium | High | Compare new requests with the agreed requirements. Discuss their value and effort with the client, and update priorities before adding work. | Jinyuan | Open |
| R-02 | **Schedule:** Unexpected technical work or reduced member availability could delay development and evaluation. | Medium | High | Break work into small items, check progress during each cycle, and revise estimates when problems appear. Prioritize core functions and adjust optional work with the client. | Jinyuan | Open |
| R-03 | **Agent behaviour:** Agents could make unsupported claims, report work they have not done, or stop making progress. This could produce incorrect results or waste model resources. | High | High | Keep execution records, check claims against evidence, monitor progress and time limits, and use limited retries or replanning. Test these failure cases during development. | Jiazhuang | Open |
| R-04 | **Framework and tools:** Pi SDK, pi-subagents, security tools, or runtime dependencies could fail or behave differently across environments. | Medium | High | Record working versions, check tool connections early, and test updates before applying them to the shared system. Keep the last working configuration. | Jiazhuang | Open |
| R-05 | **Model access and cost:** Subscription limits, service failures, or higher-than-expected token use could interrupt development and tests. | Medium | High | Track model use and set run limits. Check the backup DeepSeek API connection in advance. Keep records of interrupted runs and repeat comparisons under consistent conditions. | Jinyuan | Open |
| R-06 | **Team:** A member's absence or a late module delivery could block other members' work. | Medium | Medium | Share module interfaces and current work in the repository. Report blockers early and reassign urgent work when needed. | Jinyuan | Open |
| R-07 | **Client:** Delayed feedback or different views of task success could lead to rework or unsuitable outputs. | Medium | High | Raise questions before the scheduled meetings, demonstrate working results, and record decisions and acceptance conditions. Seek clarification when a decision blocks progress. | Jinyuan | Open |
| R-08 | **Remote environment:** Local computer failures, network problems, or different setups could interrupt joint work or cause lost progress. | Medium | Medium | Keep source code in the shared repository, back up task data, and record environment settings. Use shared logs and remote troubleshooting to resolve setup problems. | Jinyuan | Open |
| R-09 | **Data availability and quality:** Missing logs, unclear reference answers, or unsuitable lab cases could make development and evaluation unreliable. | Medium | High | Check lab cases and log samples early. Define expected results before evaluation and replace cases that cannot support a clear assessment. | Cheng | Open |
| R-10 | **Knowledge quality:** Incorrect Skills or outdated reference material could guide agents towards unsuitable methods. | Medium | High | Check sources and the conditions under which methods apply. Review Skills through practical use and update content when errors are found. | Bochen | Open |
| R-11 | **Evaluation fairness:** Different tools, budgets, or access to answer keys could produce misleading baseline comparisons. | Medium | High | Use the same agreed test conditions, keep answer keys outside agent access, reset environments between runs, and retain failed runs in the results. | Cheng | Open |

### 8.3 Monitoring and Control

Owners monitor risks during work and review them every two weeks. Record actual issues with a date, effect, owner, next action, deadline, status, and evidence of resolution.

Raise threats to core milestones promptly with the team and XU Xiang. Agree major scope, date, or resource changes, update the plan, and close issues only after checking the result.

## 9. Project Plan

### 9.1 Schedule and Working Time

Appendix A assigns work and resources by two-week cycle. The budget below includes learning, assessment preparation, meetings, and records; the February break is excluded.

| Time Allocation | Hours per Member |
| --- | ---: |
| Earlier proposal and prototype preparation | 12 |
| Part 1 effective work, excluding the February break | 216 |
| Part 2 effective work | 99 |
| **Planned effective work** | **327** |
| Contingency, used only when needed | Up to 23 |
| **Maximum planned total** | **350** |

The final Saturday session on 22 May moves to Monday, 24 May, for submission and presentation, without adding hours.

### 9.2 Milestones

All dates are targets; completion requires a working output and saved check results.

| ID | Target Date | Milestone and Completion Check | Main Owner(s) |
| --- | --- | --- | --- |
| M-01 | 22 Oct 2026 | Present the proposal and show a working Aegis entry interface with team and evidence boards. | Jiazhuang; all present |
| M-02 | 5 Nov 2026 | Show working multi-agent coordination and a basic review flow in a demo. | Jiazhuang and Cheng |
| M-03 | 19 Nov 2026 | Implement the file structure and demonstrate Aegis with saved task, log, and evidence records. | Bochen and Jiazhuang |
| M-04 | 3 Dec 2026 | Integrate penetration-testing Skills and tools; demonstrate an agreed lab goal. | Jinyuan and Bochen |
| M-05 | 17 Dec 2026 | Detect a stalled subtask and demonstrate controlled recovery. | Jiazhuang and Cheng |
| M-06 | 31 Dec 2026 | Implement code-based review checks and demonstrate acceptance or rejection using execution records. | Cheng and Jiazhuang |
| M-07 | 14 Jan 2027 | Integrate the review agent (Verifier) with the code checks. | Cheng and Jiazhuang |
| M-08 | Mid-to-late Jan 2027; dates to be confirmed | Demonstrate current work to the mentor and formal panel, with evidence and an updated plan. | All members |
| M-09 | 28 Jan 2027 | Integrate vulnerability-discovery Skills and tools; demonstrate a finding with PoC evidence. | Jinyuan and Bochen |
| M-10 | 28 Feb 2027 | Show incident analysis with logs, a timeline, and response advice. | All members |
| M-11 | 20 Mar 2027 | Check combined tasks, recovery, and integration before comparison. | Jiazhuang and Cheng |
| M-12 | 17 Apr 2027 | Complete main baseline comparisons, including failed and timed-out runs. | Cheng |
| M-13 | 1 May 2027 | Complete repeat tests and deployment checks; record results and limits. | Cheng and Jiazhuang |
| M-14 | 20 May 2027 | Deliver the system and guides, demonstrate use, and record remaining issues. | All members |
| M-15 | 24 May 2027 | Submit the portfolio and personal reports; give the on-site presentation and live demo. | All members |

The early review demo will use a limited flow; code checks and the Verifier become separate checked outputs in December and January. At each cycle review, record milestone status, target and actual dates, evidence, delays, and next actions.

### 9.3 Assessment Preparation and Project Records

Appendix A.4 reserves time for the proposal, January mentor discussion and panel review, final portfolio, on-site demo, personal reports, and handover. The review and portfolio guides support preparation (Auckland University of Technology, 2024a, 2024b).

Each member will keep a Work Logbook with dates, work, duration, results, and evidence links, using timestamps and visible edit history or an English paper diary. The team will check hours and evidence every two weeks; idle agent runtime and unused contingency do not count as personal work.

## 10. Estimated Project Costs

The estimate covers preparation through delivery on 24 May 2027. Labour and mentor costs value the time contributed, while team spending covers subscriptions and API use.

### 10.1 Cost Estimate

All totals below are in New Zealand dollars (NZD). Foreign costs use the Reserve Bank of New Zealand's rates for 16 October 2026: NZ$1 = US$0.56255 and CNY3.76440 (Reserve Bank of New Zealand, n.d.).

| Item | Basis of Estimate | Estimated Cost (NZD) |
| --- | --- | ---: |
| Team labour, including contingency | 4 members × 350 hours × NZ$29.90 per hour | 41,860.00 |
| Mentor time | 18 hours × NZ$142 × 1.15, including GST | 2,939.40 |
| ChatGPT Plus | 2 accounts × US$20 per month × 8 months = US$320 | 568.84 |
| Backup DeepSeek API | CNY50 reserved for the whole project | 13.28 |
| Computers, network, lab tools, and software | Use existing team resources; no new hardware, cloud server, or software purchases | 0.00 additional spending |
| **Planned team spending** | **Subscriptions and API reserve** | **582.12** |
| **Total estimated cost, including labour and mentor time** | **Labour + mentor time + planned team spending** | **45,381.52** |

### 10.2 Basis and Assumptions

- **Labour:** Appendix A budgets 1,308 effective team hours plus up to 92 contingency hours at NZ$29.90 per hour, the 2026/27 Living Wage (Living Wage Movement Aotearoa New Zealand, n.d.). This is a student IT labour estimate based on Summer of Tech's entry-level minimum; actual hours must be supported by evidence (Summer of Tech, n.d.).
- **Mentor hours:** Allow 8 hours for 16 half-hour meetings, including the two earlier meetings; 2 each for proposal, mid-project, and final reviews; 1 for handover; and 3 for extra guidance. XU Xiang's combined mentor/client role is counted once.
- **Mentor rate:** The guide specifies NZ$142 plus GST per hour (Auckland University of Technology, 2024c). GST is 15% (Inland Revenue, n.d.).
- **Model access:** Eight monthly payments per account cover October 2026–May 2027 at OpenAI's listed US$20 Plus price (OpenAI, n.d.). The CNY50 reserve limits backup API spending, which is usage-based (DeepSeek, n.d.).
- **Existing resources:** Team equipment, network access, and household running costs are contributed without a separate charge. The on-site demo will use existing equipment; any later travel or venue charges would require a budget update.

Jinyuan will check spending every two weeks and update the estimate for changes in prices, exchange rates, payment fees, or applicable taxes.

## References

Agile Alliance. (n.d.-a). *Kanban*. https://agilealliance.org/glossary/kanban/

Agile Alliance. (n.d.-b). *What is Agile?* https://agilealliance.org/agile101/

Auckland University of Technology. (2024a). *Mid-project progress review requirements and assessment guideline* (Version 2.1). [Course guide](<Mid-project Progress Review Requirements and Assessment Guideline v2.1-1.md>).

Auckland University of Technology. (2024b). *Portfolio and final product requirements and assessment guide* (Version 1.8). [Course guide](<Portfolio Final Product Requirements and Assessment Guide v1.8-2.md>).

Auckland University of Technology. (2024c). *Project proposal requirements and assessment guide* (Version 2.1). [Course guide](<Project-Proposal-Requirements-Assessment Guideline v2.1-3.md>).

Bailon, N. (n.d.-a). *Agents*. pi-subagents. https://github.com/nicobailon/pi-subagents/blob/main/docs/agents.md

Bailon, N. (n.d.-b). *Missions and schedules*. pi-subagents. https://github.com/nicobailon/pi-subagents/blob/main/docs/missions.md

Bailon, N. (n.d.-c). *Tool reference*. pi-subagents. https://github.com/nicobailon/pi-subagents/blob/main/docs/tool-reference.md

Bailon, N. (n.d.-d). *Workflows and orchestration*. pi-subagents. https://github.com/nicobailon/pi-subagents/blob/main/docs/workflows.md

DeepSeek. (n.d.). *Models & pricing*. Retrieved October 18, 2026, from https://api-docs.deepseek.com/quick_start/pricing/

Inland Revenue. (n.d.). *GST (goods and services tax)*. https://www.ird.govt.nz/gst

Lavanya, N., & Malarvizhi, T. (2008). *Risk analysis and management: A vital key to effective project management* [Conference paper]. Project Management Institute. https://www.pmi.org/learning/library/risk-analysis-project-management-7070

Living Wage Movement Aotearoa New Zealand. (n.d.). *Living Wage calculations and annual updates*. Retrieved October 18, 2026, from https://www.livingwage.org.nz/calculations

Norman, E. S., Brotherton, S., Fried, R. T., & Ksander, G. (2006). *Building high quality work breakdown structures using the practice standard for work breakdown structures—second edition* [Conference paper]. Project Management Institute. https://www.pmi.org/learning/library/practice-standard-work-breakdown-structures-8063

OpenAI. (n.d.). *Pricing*. Retrieved October 18, 2026, from https://learn.chatgpt.com/docs/pricing

Reserve Bank of New Zealand. (n.d.). *Exchange rates and Trade Weighted Index (B1)*. Retrieved October 18, 2026, from https://www.rbnz.govt.nz/statistics/series/exchange-and-interest-rates/exchange-rates-and-the-trade-weighted-index

Summer of Tech. (n.d.). *Employers terms & conditions*. https://www.summeroftech.co.nz/employers/terms-and-conditions

## Appendix A. Detailed Project Schedule and Resource Plan

All hours are estimates of time worked by each person, updated each cycle using logbooks. Learning and assessment allowances are included in task hours.

### A.1 Hours by Member

| Member | Learning | Development, Testing, and Assessment | Coordination and Records | Earlier Preparation | Effective Hours | Contingency | Maximum |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Jinyuan Zhang | 36 | 250 | 29 | 12 | 327 | 23 | 350 |
| Jiazhuang Liu | 52 | 234 | 29 | 12 | 327 | 23 | 350 |
| Bochen Zhang | 48 | 238 | 29 | 12 | 327 | 23 | 350 |
| Cheng Chen | 32 | 254 | 29 | 12 | 327 | 23 | 350 |
| **Team total** | **168** | **976** | **116** | **48** | **1,308** | **92** | **1,400** |

Section 9.1 gives the period totals; Section 3.4 assigns resources. Coordination includes planning, meetings, and records; unused contingency is not claimed as work.

### A.2 Detailed Work by Cycle

| Period | Task Hours | Coordination and Records | Contingency | Maximum per Member |
| --- | ---: | ---: | ---: | ---: |
| Each of C01–C09 and C13 | 20 | 2 | 2 | 24 |
| Each of C10–C12 | 20 | 2 | 0 | 22 |
| P0 | 6 | 1 | 1 | 8 |
| Each of R1 and F1 | 10 | 1 | 1 | 12 |

Learning and assessment in A.3 and A.4 use these task hours. C10–C12 each leave two hours of the normal work slots unallocated, reducing the total maximum by six hours per member.

The table shows each member's main work, including tests and documentation; smaller tasks are selected each cycle. October–December dates are in 2026, and January–May dates are in 2027.

| Cycle and Dates | WBS / Learning Links | Jinyuan | Jiazhuang | Bochen | Cheng |
| --- | --- | --- | --- | --- | --- |
| **P0: 22–25 Oct** | 1.1, 2.1, 3.2, 7.1–7.2, L-05 | Present security goals; record feedback. | Show entry interface and both boards by **22 Oct**. | Check initial Skills and record layout. | Present evaluation approach; check demo results. |
| **C01: 26 Oct–8 Nov** | 2.1, 3.1, 3.3, 7.1, L-01–L-05 | Learn security basics; prepare lab access and tool formats. | Learn Pi coordination; demonstrate multiple agents by **5 Nov**. | Learn Skills and storage concepts; provide initial role material. | Define a basic review flow and demonstrate it by **5 Nov**; inspect baseline setup. |
| **C02: 9–22 Nov** | 3.2, 4.1, 5.1, 7.1, L-02–L-03 | Check security tool records and evidence needs. | Connect file storage and boards; demonstrate Aegis by **19 Nov**. | Implement the file structure and log/information storage workflow by **19 Nov**. | Check saved records and the demo; start the baseline. |
| **C03: 23 Nov–6 Dec** | 3.1, 4.1–4.2, 5.1, 7.1, L-02–L-04 | Integrate penetration-testing tools and demonstrate a lab goal by **3 Dec**. | Connect tools to agent coordination; continue agent and Docker learning. | Integrate penetration-testing Skills by **3 Dec**; check storage and references. | Check the penetration workflow and baseline under matched conditions. |
| **C04: 7–20 Dec** | 3.4, 5.1, 7.1, L-01, L-04 | Define stall/recovery conditions; learn relevant security concepts. | Implement stall detection and recovery by **17 Dec**. | Check interrupted-task records; prepare discovery references. | Test a stalled task and recovery by **17 Dec**; refine review criteria. |
| **C05: 21 Dec–3 Jan** | 3.3, 5.1 | Define security evidence and tool-result checks. | Connect code checks to task acceptance by **31 Dec**. | Provide Skills and record fields needed by review checks. | Implement and test code-based review checks by **31 Dec**. |
| **C06: 4–17 Jan** | 3.3, 4.2, 5.1, 7.2 | Prepare discovery tools and security review evidence. | Integrate the Verifier with code checks by **14 Jan**. | Prepare review instructions and discovery Skills. | Implement and test Verifier behaviour by **14 Jan**; prepare mid-review evidence. |
| **C07: 18–31 Jan** | 4.1–4.2, 5.1, 7.1–7.2, L-01 | Integrate discovery tools; demonstrate PoC evidence by **28 Jan**; present progress. | Connect discovery to the shared workflow; address review feedback. | Integrate discovery Skills by **28 Jan**; prepare incident references. | Present tested results; check discovery and record panel feedback. |
| **Break: 1–14 Feb** | — | No work or meetings. | No work or meetings. | No work or meetings. | No work or meetings. |
| **C08: 15–28 Feb** | 3.4, 4.1–4.2, 5.1, 7.1, L-01 | Integrate log readers; check timelines and response advice. | Connect incident analysis and user controls; address recovery defects. | Integrate incident Skills and log storage. | Check incident analysis, pause/resume/cancel, and recovery. |
| **C09: 1–14 Mar** | 4.3, 5.1, 6.1, 7.1, L-04 | Define combined-task order and success checks. | Connect combined requests; check integration and deployment. | Refine combined-task Skills and references. | Test combined tasks, dependencies, missing inputs, and regression cases. |
| **R1: 15–20 Mar** | 1.2, 5.1–5.2 | Review integrated security workflows and priorities. | Fix integration faults; save a stable version. | Check knowledge coverage and limits. | Check integration and finalize comparison cases. |
| **C10: 21 Mar–3 Apr** | 5.1–5.2 | Confirm cases, budgets, and security scoring. | Fix blockers; record versions and settings. | Freeze Skills and references for comparison. | Align conditions and run pilot comparisons. |
| **C11: 4–17 Apr** | 5.2 | Check ambiguous security findings. | Fix blocking faults; identify affected runs. | Check Skills use and evidence links. | Run main comparisons; retain successes, failures, and timeouts. |
| **C12: 18 Apr–1 May** | 5.2, 6.1, 7.2 | Draft technical report, demo plan, and reflection. | Check clean deployment and live-demo setup. | Check library content; draft guides and reflection. | Repeat affected tests; finish analysis and start demo video. |
| **C13: 2–15 May** | 6.1–6.2, 7.2 | Complete security report; prepare handover and presentation. | Finish system guide; rehearse setup and live demo. | Finish knowledge guides and presentation material. | Finish evaluation report and video; prepare portfolio. |
| **F1: 16–24 May** | 6.2, 7.2 | Coordinate handover and submission; present on site. | Demonstrate setup and system use; submit reflection. | Deliver knowledge files; support demo and submit reflection. | Check evaluation records and portfolio access; submit reflection. |

The earlier preparation allowance includes the initial interface and boards for the 22 October demo.

**Main dependencies:** the entry interface supports the November coordination demo; saved records support recovery and review checks. Penetration testing is due in December, followed by discovery in January and incident analysis in February. The January panel uses the working version available on its confirmed date; discovery may still be in progress if the panel is before 28 January.

Combined tasks and integration must pass the 20 March checkpoint before formal comparison. Evaluation records support the final reports, demo, and handover.

### A.3 Learning Time Within the Cycles

Section 4 defines the topics, with hours below assigned by role and task need. Zero means no separate allowance, though learning can still occur during work.

| ID and Topic | Planned Dates / Cycles | Jinyuan | Jiazhuang | Bochen | Cheng | Team Hours |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| L-01: Cybersecurity | 26 Oct–8 Nov; 7–20 Dec; 18–31 Jan; 15–28 Feb (C01, C04, C07, C08) | 24 | 8 | 20 | 16 | 68 |
| L-02: Agent development | 26 Oct–6 Dec (C01, C02, C03) | 4 | 24 | 8 | 4 | 40 |
| L-03: Knowledge management | 26 Oct–6 Dec (C01, C02, C03) | 0 | 4 | 16 | 0 | 20 |
| L-04: Docker | 26 Oct–8 Nov; 23 Nov–20 Dec; 1–14 Mar (C01, C03, C04, C09) | 4 | 12 | 0 | 8 | 24 |
| L-05: Agile project work | 22 Oct–8 Nov (P0, C01) | 4 | 4 | 4 | 4 | 16 |
| **Total** | | 36 | 52 | 48 | 32 | **168** |

Learning uses the sources and methods in Section 4. Members record the topic, source, and a small practical example, then revise estimates as needed. These hours are included in A.2, not added to it.

### A.4 Assessment and Handover Allowances

These allowances cover preparing, checking, rehearsing, submitting, and presenting the listed outputs. Product development and the ongoing creation of evidence are already covered by A.2. Assessment hours below are part of the cycle budgets, except the earlier proposal preparation allowance.

| Item | Preparation and Delivery Dates | Hours per Member | Team Hours | Lead / Output |
| --- | --- | --- | ---: | --- |
| Proposal and initial prototype preparation | 22 Sep–21 Oct 2026 | 12 each, before P0 | 48 | Prepare proposal sections, slides, and the entry-interface demo. |
| Proposal presentation and response to feedback | 22–25 Oct (P0) | 4 each | 16 | All members present; Jinyuan records and applies feedback. |
| Mid-project report and review | Prepare 4–17 Jan; mentor discussion and panel in mid-to-late Jan, exact dates to be confirmed | 12 each: 4 in C06 and 8 in C07 | 48 | Jinyuan coordinates; all members demonstrate completed work and present evidence, logbooks, and the revised plan. |
| Final on-site presentation and live demo | Prepare from 18 Apr; planned presentation on 24 May | 8 each: 2 in C12, 4 in C13, 2 in F1 | 32 | All members prepare slides, rehearse the live workflow, and check the on-site setup. |
| Final portfolio and submission | Final assembly from 2 May; due 24 May | 8 each: 4 in C13 and 4 in F1 | 32 | All members add their artefacts; Jinyuan checks OneDrive/Canvas access and submission details. |
| Individual reflective reports | Start 18 Apr; due 24 May | 6 each: 2 in C12, 2 in C13, 2 in F1 | 24 | Each member writes and checks their own report using their work and learning records. |
| Demo video | 18 Apr–15 May | Jinyuan 4, Jiazhuang 4, Bochen 4, Cheng 12 | 24 | Cheng records and edits; others prepare and check their parts. Jinyuan, Jiazhuang, and Bochen each use 2 hours in C12 and 2 in C13; Cheng uses 4 hours in C12 and 8 in C13. |
| Client handover | Prepare 2–15 May; handover on 20 May | 4 each: 2 in C13 and 2 in F1 | 16 | Jinyuan leads; all members provide their outputs and support setup, demonstration, and questions. |

Handover records will include delivered files, client feedback, and remaining issues.

<div style="page-break-after: always;"></div>

## Appendix B. Disclaimer

**Auckland University of Technology**  
**Bachelor of Computer & Information Sciences**

**Research & Development Project**

**Disclaimer:**

**Clients should note the general basis upon which the Auckland University of Technology undertakes its student projects on behalf of external sponsors:**

*While all due care and diligence will be expected to be taken by the students, (acting in software development, research or other IT professional capacities), and the Auckland University of Technology, and student efforts will be supervised by experienced AUT lecturers, it must be recognised that these projects are undertaken in the course of student instruction. There is therefore no guarantee that students will succeed in their efforts.*

*This inherently means that the client assumes a degree of risk. This is part of an arrangement, which is intended to be of mutual benefit. On completion of the project it is hoped that the client will receive a professionally documented and soundly constructed working software application, some part thereof, or other appropriate set of IT artefacts, while the students are exposed to live external environments and problems, in a realistic project and customer context.*

*In consequence of the above, the students, acting in their assigned professional capacities and the Auckland University of Technology, disclaim responsibility and offer no warranty in respect of the “technology solution” or services delivered, (e.g. a “software application” and its associated documentation), both in relation to their use and results from their use.*
