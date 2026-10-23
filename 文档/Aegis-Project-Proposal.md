# Aegis: A General-Purpose Autonomous Cybersecurity Agent

## Project Proposal — Cover Sheet

| Field | Details |
| --- | --- |
| Client | XU Xiang |
| Team members | Jinyuan Zhang, Jiazhuang Liu, Bochen Zhang, Cheng Chen |
| Mentor | XU Xiang |
| Date | 18 October 2026 |
| Version | 0.2 — Draft |

<div style="page-break-after: always;"></div>

## Executive Summary

Aegis will help security analysts, penetration testers, incident responders, and security operations centre (SOC) teams manage complex security work. XU Xiang is both the client and mentor. The aim is to reduce routine manual work while keeping findings linked to evidence that people can check.

The system will support black-box vulnerability discovery, penetration testing, and incident response through one natural-language interface. Users can request these tasks separately or together, guide the work, and review the results. Testing will use authorized labs and prepared logs; incident response will provide analysis and advice without changing live systems.

Built on DeepSeek Harness, Aegis will use a Lead to manage work, Workers to investigate, and a Verifier to review readiness and results. Independent tasks can run in parallel, while dependent tasks wait for their inputs. Security Skills, local references, and shared task and evidence records will support the work.

The four members will each work 12 hours per full working week using an Agile approach with two-week development, testing, and review cycles. Main work runs from 22 October 2026 to 24 May 2027, with a break on 1–14 February. The mid-project review is on 20 March, handover is planned for 20 May, and final assessments are due on 24 May.

Key risks include unsupported agent claims, stalled work, model limits, integration problems, and delays. Evidence checks, execution monitoring, spending limits, and early integration will help control them. A comparison with a single-agent baseline will measure task success, PoC reproducibility, time, and token use under the same test conditions.

Planned team spending is NZ$582.12 for subscriptions and backup API use. Including 1,424 team hours and 18 estimated mentor hours, the total estimated cost is NZ$46,099.12; Section 10 gives the sources and assumptions. Delivery includes the system, code, knowledge libraries, guides, evaluation results, and a demo.

We recommend proceeding in stages using the available team equipment and model access. The November prototype and December coordination milestone will test whether the full design is practical. If these checks fail, the team and client will review scope and timing before extending development.

<div style="page-break-after: always;"></div>

## Project Schedule at a Glance

| Period | Main Work | Milestone |
| --- | --- | --- |
| 22 Sep–22 Oct 2026 | Client discussions, proposal preparation, and presentation | Proposal presentation: 22 Oct |
| 22 Oct–22 Nov 2026 | Initial learning, environment setup, and basic prototype | One lab task from request to saved results |
| 23 Nov 2026–31 Jan 2027 | Shared agent workflow, security Skills, and the three task types | Working task examples and shared evidence |
| 1–14 Feb 2027 | Chinese New Year break | No project work or meetings |
| 15 Feb–20 Mar 2027 | Combined tasks, recovery, integration, and mid-project preparation | Mid-project report and review: 20 Mar |
| 21 Mar–1 May 2027 | Review feedback, baseline comparison, fixes, and deployment checks | Evaluated system and deployment package |
| 2–24 May 2027 | Final documents, poster, portfolio, reflection, demo, and handover | Client handover: 20 May; final assessments: 24 May |

Part 1 runs from 22 October 2026 to 20 March 2027; Part 2 runs from 21 March to 24 May 2027. Section 9 lists milestones, and Appendix A gives the detailed work, resources, and hours.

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
| FR-07 | Tool integration | Connect security tools and log readers through Harness plugin interfaces. Record their inputs, outputs, and execution status for later review. |
| FR-08 | Task and evidence records | Track task owners, dependencies, and progress on a task board. Link task IDs to observations, hypotheses, findings, and review notes on a shared evidence blackboard. |
| FR-09 | Security Skills | Provide reusable, editable Skills for all three task types. Load them as needed to guide tool use, testing, evidence collection, and analysis. |
| FR-10 | Progress and reporting | Show task progress and current results. Return a final or partial report with findings, evidence references, unresolved questions, and any execution failures. |
| FR-11 | Execution monitoring | Flag timeouts or lack of progress, distinguishing possible stalls from waiting for inputs or running tools. Support limited retries, reassignment, replanning, or a failure report within the task budget. |
| FR-12 | Knowledge management | Maintain an editable local library of tool guides, vulnerability descriptions, and log field definitions. Agents will search and read it through Harness file tools and retain source references. |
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

| Resource | Purpose |
| --- | --- |
| Development computers with Kali Linux, including the current WSL2 environment | Run the agent, develop tool connections, and execute security tools such as nmap and sqlmap. |
| Node.js, JavaScript, DeepSeek Harness, and Team plugins | Build the application and coordinate agent roles. Reuse Harness sessions, tool execution, team messages, task records, file access, and the Web interface. |
| Separate lab virtual machines and a network connection | Host assessment targets and allow the agent to access them over the network. |
| Log and alert samples with reference answers | Test incident analysis and compare the output with known events. Keep reference answers available only to evaluators. |
| ChatGPT subscription access through OAuth, a backup DeepSeek API connection, and Internet access | Run model calls for development, agent execution, and evaluation. |
| Docker, Docker Compose, Git, and local storage | Package the system, manage source code, run the baseline environment, and save task data and evidence. |

The team will provide its computers, network access, and lab equipment; the university will not provide a server. XU Xiang will provide guidance and materials, including lab images, while the team sets up and maintains the environments.

The team will fund model access through ChatGPT subscriptions with OAuth and a backup DeepSeek API connection, subject to service limits. Required skills include programming, Linux, networking, security testing, log analysis, and agent integration.

### 3.5 Deliverables

- Working Aegis system and source code, including tool connections and role instructions.
- Security Skills and reference libraries, with content maintenance instructions.
- Docker Compose package and deployment guide for running a sample task.
- Design, development, and test documents, including cases, logs, and baseline results.
- User manual for setup, task submission, progress, and results.
- Technical report covering design, evaluation, and limits.
- English presentation and demo video showing a task through to reviewed results and evidence.

## 4. Skills Analysis

Learning will follow project needs, before or during the related tasks. Appendix A assigns dates, members, and hours for these topics.

| ID | Area | Specific Skills and Knowledge to Learn | Team Knowledge Gap | Learning Approach |
| --- | --- | --- | --- | --- |
| L-01 | Cybersecurity | TCP/IP and HTTP; authentication and access control; web vulnerabilities; attack paths; PoC evidence; log fields and timelines. | Understanding how flaws and attacks arise, and which evidence supports a finding. | Read task-related references, ask the supervisor about unclear concepts, and connect theory to small lab examples. |
| L-02 | Agent development | Tool calls; role instructions; task states and dependencies; asynchronous coordination; context limits; hallucinations; retries and recovery. | Turning agent decisions into a reliable process with clear states and checks. | Study Harness documentation and code examples, then try each concept in a small prototype. |
| L-03 | Knowledge management | Skills, references, and evidence; file organization; keyword search; source reliability; updates. | Preparing knowledge that agents can find and use without treating general advice as task evidence. | Study sample libraries and practise organizing, finding, and reading information with existing file tools. |
| L-04 | Docker | Images and containers; Dockerfiles; volumes; networks; environment variables; Compose services and startup dependencies. | Packaging the system, saving data, and connecting services across environments. | Read Docker documentation and use small examples before applying concepts to deployment. |
| L-05 | Agile project work | Iterative and incremental delivery; priorities; estimates; work-in-progress limits; completion conditions; review and replanning. | Applying Agile to a small remote team with changing technical needs. | Use the Agile Alliance resources in Section 7 and practise planning, reviewing, and updating two-week cycles. |

Members may use AI explanations, checked against sources or practical examples. Learning hours are included in the project workload and will be updated as needed.

## 5. Team Roles

| Member | Role | Main Responsibilities |
| --- | --- | --- |
| Jinyuan Zhang | Project Lead and Security Architect | Manage scope and progress; design the three security workflows; set up Kali and labs; support Linux and network issues; manage API keys and subscriptions; define tool formats, commands, PoC and log checks; prepare proposal and presentation materials. |
| Jiazhuang Liu | Core Agent and System Developer | Integrate Harness; build asynchronous roles and two-stage review, evidence blackboard access, and task persistence; develop the interface, task control, recovery, and Docker deployment; track development model use. |
| Bochen Zhang | Skills and Knowledge Developer | Write and maintain security Skills and references on tools, vulnerabilities, and log fields; organize the libraries and supply them for core-system use. |
| Cheng Chen | Testing and Evaluation Lead | Run lab tests and the NYU baseline under matched conditions; measure success, PoC reproducibility, time, and tokens; retain cases and logs; produce test documents, evaluation report, and demo video; track evaluation model use. |

Jinyuan supplies tool/review rules to Jiazhuang, knowledge needs to Bochen, and lab targets and reference answers to Cheng. Jiazhuang loads Bochen's libraries and supplies working versions for Cheng to test. Cheng reports problems to the relevant owner.

## 6. Team Schedule for Part 1

Part 1 runs from 22 October 2026 to 20 March 2027, with no work or meetings on 1–14 February. Each member will work remotely for 12 hours per full week. All times below are China Standard Time (UTC+8).

### 6.1 Weekly Work Schedule

| Day | Planned Time | Hours per Member | Main Activity |
| --- | --- | ---: | --- |
| Tuesday | 12:00–16:00 | 4 | Module work and the mentor/client meeting every two weeks. |
| Thursday | 18:00–22:00 | 4 | Module development, testing, or knowledge preparation. |
| Saturday | 14:00–18:00 | 4 | Remote joint work, integration, and review of current tasks. |
| **Total** | | **12** | |

The first week starts on Thursday, 22 October; later full weeks follow this schedule.

### 6.2 Mentor and Client Meetings

Online mentor/client meetings with XU Xiang will run every two weeks on Tuesday, 12:00–12:30, within working hours. They will cover progress, questions, feedback, and next tasks.

Earlier meetings took place on 22 September and 12 October 2026. The first meeting after the proposal presentation is planned for 27 October.

| Month | Planned Meeting Dates |
| --- | --- |
| October 2026 | 27 |
| November 2026 | 10, 24 |
| December 2026 | 8, 22 |
| January 2027 | 5, 19 |
| February 2027 | 16 |
| March 2027 | 2, 16 |

The 2 February meeting is omitted for the break. Part 2 meetings use the same time slot on 30 March, 13 April, 27 April, and 11 May.

## 7. Project Management Methodology or Approach

### 7.1 Chosen Approach and Rationale

The project will use Agile to build in small steps and improve through repeated cycles and feedback (Agile Alliance, n.d.-b). Early prototypes will test how agent roles, tools, Skills, and reviews work together before the team expands the system.

Two-week cycles match client meetings and help four remote members coordinate within their weekly hours. A Kanban-based board will show To Do, In Progress, In Review, and Done, with owners and completion conditions. Limiting work in progress and resolving blockers will help keep work manageable (Agile Alliance, n.d.-a).

### 7.2 Planning and Review Cycle

1. **Plan:** Select a small goal from work linked to the requirements, considering value, dependencies, risk, and available hours.
2. **Build and test:** Develop, integrate, and check the selected work; update records throughout the cycle.
3. **Review:** Mark work Done only after checking its completion conditions, then show results and discuss problems with the client.
4. **Adapt:** Use feedback to update priorities, estimates, and team working methods.

A goal may cover several requirements, and a large requirement may span several cycles. The November prototype and December coordination milestone will check feasibility before wider development; unresolved barriers will trigger a scope and schedule review with the client.

### 7.3 Work Breakdown Structure

The WBS defines outputs and work packages for planning and tracking (Norman et al., 2006). A cycle may include several packages, with design, requirements, and tests updated together.

| WBS | Phase or Work Package | Key Activities | Main Output |
| --- | --- | --- | --- |
| **1.0** | **Project definition and management** | | |
| 1.1 | Requirements and proposal | Confirm user needs, task types, system requirements, and expected results with the client. | Project proposal and agreed requirements. |
| 1.2 | Project planning and control | Maintain the task list, work estimates, progress, risks, issues, and decisions. Review priorities with the client. | Updated project plan and management records. |
| **2.0** | **Basic system prototype** | | |
| 2.1 | Development and lab setup | Configure Harness, model access, Kali tools, and network access to lab targets. | Working development and test environments. |
| 2.2 | Task entry and tool connections | Connect natural-language input to tool calls and capture tool results. | A runnable basic task prototype. |
| **3.0** | **Shared agent workflow** | | |
| 3.1 | Role coordination | Implement Lead, Worker, and Verifier collaboration, asynchronous execution, and task dependencies. | Agent coordination module. |
| 3.2 | Task and evidence records | Connect the task board to shared observations, evidence, and review records. | Task board integration and evidence blackboard. |
| 3.3 | Review process | Implement task readiness checks, result acceptance, and final report review. | Two-stage review workflow. |
| 3.4 | Monitoring and user control | Implement progress display, failure handling, user instructions, pause, cancellation, and recovery. | Task monitoring and control features. |
| 3.5 | Reporting | Organize findings, evidence references, failures, and unresolved questions into reports. | Task reporting module. |
| **4.0** | **Security knowledge and task capabilities** | | |
| 4.1 | Skills and reference libraries | Prepare and update security procedures and reference material for use through Harness file tools. | Reusable Skills and local knowledge libraries. |
| 4.2 | Vulnerability discovery | Connect the required methods and tools for black-box discovery and PoC evidence. | Vulnerability discovery capability. |
| 4.3 | Penetration testing | Connect the methods and tools needed to reach agreed lab goals and record the test chain. | Penetration testing capability. |
| 4.4 | Incident response | Add log analysis, event timelines, evidence links, and response advice. | Incident response capability. |
| 4.5 | Combined tasks | Support requests containing different security task types, their execution order, and combined reporting. | Combined-task capability. |
| **5.0** | **System verification and evaluation** | | |
| 5.1 | Requirement checks | Test individual features and complete workflows, including errors, unsupported claims, stalls, and recovery. | Test cases, execution records, and defect reports. |
| 5.2 | Baseline comparison | Run Aegis and the NYU baseline under the agreed conditions. Measure success, PoC reproducibility, time, and token use. | Comparison data and evaluation results. |
| 5.3 | Quality improvements | Fix problems found during testing and repeat the relevant checks. | Checked system version and test results. |
| **6.0** | **Final delivery and project handover** | | |
| 6.1 | Deployment package | Complete Docker Compose configuration and check deployment in the documented environment. | Deployment package and manual. |
| 6.2 | Final documents | Complete the design, development, and test documents, user manual, and technical report. | Final document set. |
| 6.3 | Presentation and demonstration | Prepare the English presentation and record an end-to-end demonstration. | Presentation slides and demo video. |
| 6.4 | Client handover | Provide the final source code, configuration examples, Skills, references, and documents. Demonstrate setup and use, review the agreed acceptance criteria, and explain known limits. | Final project package and handover record. |
| **7.0** | **Learning and AUT assessment work** | | |
| 7.1 | Project learning | Study the topics in Section 4 before or during the related work. | Learning notes and practical examples. |
| 7.2 | Mid-project review | Prepare the status report, portfolio evidence, and presentation; rehearse and attend the review. | Mid-project report, review, and updated Part 2 plan. |
| 7.3 | Final poster | Prepare the poster, check references and layout, arrange printing, and practise the presentation. | Final poster and presentation. |
| 7.4 | Final portfolio | Organize the product and project records; check assessor access and prepare the submission. | Complete portfolio and access details. |
| 7.5 | Individual reflection | Review personal work and learning, write the report, and check it against the assessment instructions. | One reflective report per member. |

The module owners in Section 5 will lead the related work packages. Section 9 and Appendix A link these work packages to dates, members, and time estimates.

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
| R-04 | **Framework and tools:** Harness plugins, security tools, or runtime dependencies could fail or behave differently across environments. | Medium | High | Record working versions, check tool connections early, and test updates before applying them to the shared system. Keep the last working configuration. | Jiazhuang | Open |
| R-05 | **Model access and cost:** Subscription limits, service failures, or higher-than-expected token use could interrupt development and tests. | Medium | High | Track model use and set run limits. Check the backup DeepSeek API connection in advance. Keep records of interrupted runs and repeat comparisons under consistent conditions. | Jinyuan | Open |
| R-06 | **Team:** A member's absence or a late module delivery could block other members' work. | Medium | Medium | Share module interfaces and current work in the repository. Report blockers early and reassign urgent work when needed. | Jinyuan | Open |
| R-07 | **Client:** Delayed feedback or different views of task success could lead to rework or unsuitable outputs. | Medium | High | Raise questions before the scheduled meetings, demonstrate working results, and record decisions and acceptance conditions. Seek clarification when a decision blocks progress. | Jinyuan | Open |
| R-08 | **Remote environment:** Local computer failures, network problems, or different setups could interrupt joint work or cause lost progress. | Medium | Medium | Keep source code in the shared repository, back up task data, and record environment settings. Use shared logs and remote troubleshooting to resolve setup problems. | Jinyuan | Open |
| R-09 | **Data availability and quality:** Missing logs, unclear reference answers, or unsuitable lab cases could make development and evaluation unreliable. | Medium | High | Check lab cases and log samples early. Define expected results before evaluation and replace cases that cannot support a clear assessment. | Cheng | Open |
| R-10 | **Knowledge quality:** Incorrect Skills or outdated reference material could guide agents towards unsuitable methods. | Medium | High | Check sources and the conditions under which methods apply. Review Skills through practical use and update content when errors are found. | Bochen | Open |
| R-11 | **Evaluation fairness:** Different tools, budgets, or access to answer keys could produce misleading baseline comparisons. | Medium | High | Use the same agreed test conditions, keep answer keys outside agent access, reset environments between runs, and retain failed runs in the results. | Cheng | Open |

### 8.3 Monitoring and Control

1. **Monitor:** Owners check blockers, tool failures, missing evidence, model use, data gaps, and delayed decisions during work sessions. Update risk ratings, responses, status, and review dates as conditions change.
2. **Review and escalate:** Review open risks every two weeks and raise milestone threats with Jinyuan promptly. Agree scope, major date, or resource changes with XU Xiang and update the plan.
3. **Track issues:** Record each problem's ID, date, effect, owner, next action, deadline, status, and related risk ID.
4. **Check and close:** Carry out the response, verify the result, and close the issue only when resolved. Retain records of actions and decisions.

## 9. Project Plan

### 9.1 Schedule and Working Time

The front schedule shows project phases; Appendix A gives work by two-week cycle, with resources and hours. The phases show the main focus while testing and documentation continue throughout development.

| Time Allocation | Hours per Member |
| --- | ---: |
| Earlier proposal preparation | 12 |
| Part 1, excluding the February break | 236 |
| Part 2, at the same 12 hours per full week | 108 |
| **Total, including learning, meetings, assessment, and reserved time** | **356** |

The final Saturday session on 22 May moves to Monday, 24 May, for submission and presentation, without adding hours.

### 9.2 Milestones

| ID | Target Date | Milestone and Completion Check | Lead |
| --- | --- | --- | --- |
| M-01 | 22 Oct 2026 | Present the proposal with the requirements, method, roles, schedule, and risks. Record feedback. | Jinyuan; all members present |
| M-02 | 22 Nov 2026 | Run one basic lab task from a user request to tool output and saved evidence. | Jiazhuang |
| M-03 | 20 Dec 2026 | Show asynchronous roles, task/evidence links, and readiness and result review in a shared workflow. | Jiazhuang |
| M-04 | 31 Jan 2027 | Show initial examples of all three task types with relevant Skills and records. Save a working version before the break. | Jinyuan, Jiazhuang, Bochen, and Cheng |
| M-05 | 20 Mar 2027 | Submit the mid-project report and present the current system, portfolio, learning, and work records. Include combined tasks and recovery results; update the Part 2 plan. | Jinyuan; all members contribute |
| M-06 | 17 Apr 2027 | Complete the main baseline comparison runs and keep successful, failed, and timed-out results. | Cheng |
| M-07 | 1 May 2027 | Complete needed repeat tests and deployment checks. Prepare the results and limits for the final report. | Cheng and Jiazhuang |
| M-08 | 20 May 2027 | Give the client the system and guides, demonstrate setup and a sample task, and record any remaining issues. | Jinyuan; all members support |
| M-09 | 24 May 2027 | Complete the final poster, portfolio, demo, and individual reflective reports. Check submission and assessor access. | Jinyuan coordinates; each member submits their reflection |

At each two-week review, Jinyuan will update a milestone report with target and expected/actual dates, status, evidence links, delays, and next actions. Completion requires checked outputs. Delays will prompt dependency changes and use of reserved time, with major scope or date changes agreed with the client.

### 9.3 Assessment Preparation and Project Records

Appendix A.4 includes time for preparing and delivering the AUT assessments (Auckland University of Technology, 2022, 2024a, 2024b, 2024c).

- **Throughout:** Keep logbooks, learning notes, task records, meeting decisions, and versioned outputs.
- **Mid-project:** Prepare the status report and portfolio walkthrough, rehearse, and use review feedback to revise Part 2.
- **Final assessment:** Begin poster, reflection, and demo work in April; check portfolio access before submission. Each member writes their reflection using logbook evidence.
- **Handover:** Deliver code, knowledge libraries, guides, evaluation results, and known limits; demonstrate setup and use.

## 10. Estimated Project Costs

The estimate covers preparation through delivery on 24 May 2027. Labour and mentor costs value the time contributed, while team spending covers subscriptions and API use.

### 10.1 Cost Estimate

All totals below are in New Zealand dollars (NZD). Foreign costs use the Reserve Bank of New Zealand's rates for 16 October 2026: NZ$1 = US$0.56255 and CNY3.76440 (Reserve Bank of New Zealand, n.d.).

| Item | Basis of Estimate | Estimated Cost (NZD) |
| --- | --- | ---: |
| Team labour | 4 members × 356 hours × NZ$29.90 per hour | 42,577.60 |
| Mentor time | 18 hours × NZ$142 × 1.15, including GST | 2,939.40 |
| ChatGPT Plus | 2 accounts × US$20 per month × 8 months = US$320 | 568.84 |
| Backup DeepSeek API | CNY50 reserved for the whole project | 13.28 |
| Computers, network, lab tools, and software | Use existing team resources; no new hardware, cloud server, or software purchases | 0.00 additional spending |
| Poster printing | Use the school-funded course printing process | 0.00 team spending |
| **Planned team spending** | **Subscriptions and API reserve** | **582.12** |
| **Total estimated cost, including labour and mentor time** | **Labour + mentor time + planned team spending** | **46,099.12** |

### 10.2 Basis and Assumptions

- **Labour:** Appendix A's 1,424 hours are valued at the 2026/27 Living Wage of NZ$29.90 per hour (Living Wage Movement Aotearoa New Zealand, n.d.). Summer of Tech uses this as a minimum for entry-level roles, supporting its use as a student IT labour estimate rather than paid wages (Summer of Tech, n.d.).
- **Mentor hours:** Allow 8 hours for 16 half-hour meetings, including the two earlier meetings; 2 each for proposal, mid-project, and final reviews; 1 for handover; and 3 for extra guidance. XU Xiang's combined mentor/client role is counted once.
- **Mentor rate:** The guide specifies NZ$142 plus GST per hour (Auckland University of Technology, 2024c). GST is 15% (Inland Revenue, n.d.).
- **Model access:** Eight monthly payments per account cover October 2026–May 2027 at OpenAI's listed US$20 Plus price (OpenAI, n.d.). The CNY50 reserve limits backup API spending, which is usage-based (DeepSeek, n.d.).
- **Existing resources:** Team equipment, network access, and household running costs are contributed without a separate charge. The school pays poster printing through the course process (Auckland University of Technology, 2022).

Jinyuan will check spending every two weeks and update the estimate for changes in prices, exchange rates, payment fees, or applicable taxes.

## References

Agile Alliance. (n.d.-a). *Kanban*. https://agilealliance.org/glossary/kanban/

Agile Alliance. (n.d.-b). *What is Agile?* https://agilealliance.org/agile101/

Auckland University of Technology. (2022). *Poster requirements and assessment guide* (Version 1.6). [Course guide](<Poster Requirements and Assessment Guide v1.6.md>).

Auckland University of Technology. (2024a). *Mid-project progress review requirements and assessment guideline* (Version 2.1). [Course guide](<Mid-project Progress Review Requirements and Assessment Guideline v2.1-1.md>).

Auckland University of Technology. (2024b). *Portfolio and final product requirements and assessment guide* (Version 1.8). [Course guide](<Portfolio Final Product Requirements and Assessment Guide v1.8-2.md>).

Auckland University of Technology. (2024c). *Project proposal requirements and assessment guide* (Version 2.1). [Course guide](<Project-Proposal-Requirements-Assessment Guideline v2.1-3.md>).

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

### A.1 Time Budget and Resources

| Period | Hours per Member | Team Person-Hours |
| --- | ---: | ---: |
| Proposal preparation, 22 Sep–21 Oct 2026 | 12 | 48 |
| Part 1, 22 Oct 2026–20 Mar 2027, excluding 1–14 Feb | 236 | 944 |
| Part 2, 21 Mar–24 May 2027 | 108 | 432 |
| **Total, including preparation and reserved time** | **356** | **1,424** |

| Member | Learning | Development, Testing, and Assessment Work | Coordination and Records | Reserved Time | Earlier Proposal Preparation | Total Hours |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Jinyuan Zhang | 36 | 250 | 29 | 29 | 12 | 356 |
| Jiazhuang Liu | 52 | 234 | 29 | 29 | 12 | 356 |
| Bochen Zhang | 48 | 238 | 29 | 29 | 12 | 356 |
| Cheng Chen | 32 | 254 | 29 | 29 | 12 | 356 |
| **Team total** | **168** | **976** | **116** | **116** | **48** | **1,424** |

Coordination covers planning, regular client meetings, brief progress checks, and work/learning records. Reserved time covers unexpected problems and rework. If it is not needed, members will use it for checks and document improvements.

| Resource | When Needed | Responsible Person |
| --- | --- | --- |
| Team computers, Git repository, shared documents, and work logbooks | Throughout the project | All members; Jinyuan coordinates |
| Kali tools, separate lab VMs, network access, and model accounts | Setup, development, and evaluation | Jinyuan provides setup/support; Jiazhuang integrates tools |
| Harness and the agent application | Prototype through handover | Jiazhuang |
| Skills, tool manuals, and security references | Learning, task development, and review | Bochen |
| Lab images, log samples, reference answers, and NYU baseline | Case design and evaluation | Jinyuan prepares labs; Cheng manages evaluation |
| Supervisor/client feedback and supplied materials | Planned meetings, reviews, and handover | XU Xiang; Jinyuan coordinates |
| AUT OneDrive, Canvas, and the course poster-printing process | Portfolio preparation and final assessment | All members; Jinyuan coordinates submissions |

### A.2 Detailed Work by Cycle

| Period | Task Hours | Coordination and Records | Reserved Hours | Total per Member |
| --- | ---: | ---: | ---: | ---: |
| Each full cycle C01–C13 | 20 | 2 | 2 | 24 |
| P0 | 6 | 1 | 1 | 8 |
| Each of R1 and F1 | 10 | 1 | 1 | 12 |

Learning and assessment in A.3 and A.4 use these task hours.

The table shows each member's main work, including tests and documentation; smaller tasks are selected each cycle. October–December dates are in 2026, and January–May dates are in 2027.

| Cycle and Dates | WBS / Learning Links | Jinyuan | Jiazhuang | Bochen | Cheng |
| --- | --- | --- | --- | --- | --- |
| **P0: 22 Oct–25 Oct** | 1.1, 1.2, L-05 | Proposal presentation and feedback; begin Agile learning. | Present the system design; record changes from feedback; begin Agile learning. | Present the knowledge plan; record feedback; begin Agile learning. | Present the evaluation plan; record feedback; begin Agile learning. |
| **C01: 26 Oct–8 Nov** | 2.1, 4.1, L-01–L-05 | Study security basics; prepare lab access, model accounts, and tool requirements. | Study tool calls and security basics; check Harness and model access. | Study security, Skills, and source quality; outline the knowledge library. | Study security and Docker basics; inspect lab cases and baseline setup. |
| **C02: 9 Nov–22 Nov** | 2.2, 3.2, 4.1, 5.1, L-02–L-03 | Define tool inputs and result checks; validate the first lab task. | Build request-to-tool execution and save results; continue agent learning. | Prepare the first Skills and references; continue knowledge learning. | Check the basic task against known results; start the single-agent baseline. |
| **C03: 23 Nov–6 Dec** | 3.1, 3.2, 4.1, 5.1, L-02–L-03 | Define task dependencies and evidence requirements. | Build asynchronous roles and task/evidence links; complete initial agent learning. | Connect task Skills and references; check that knowledge and evidence stay separate. | Test independent and dependent tasks, status updates, and saved evidence. |
| **C04: 7 Dec–20 Dec** | 3.3, 3.5, 5.1, 6.1, L-04 | Define review criteria; study Docker networks and deployment needs. | Build readiness and result review with report output; study Docker Compose. | Improve review instructions and reference material using test feedback. | Check unsupported claims and report evidence; run the baseline environment. |
| **C05: 21 Dec–3 Jan** | 4.2, 4.4, 5.1, L-01 | Study vulnerability and incident concepts; define PoC and log evidence. | Integrate vulnerability discovery tools with the shared workflow. | Study relevant security methods; prepare discovery Skills and incident references. | Practise PoC checks; check discovery cases and available incident logs. |
| **C06: 4 Jan–17 Jan** | 3.4, 4.3, 5.1 | Define penetration-test goals and failure-handling rules. | Add penetration-test flow and progress/time-limit monitoring. | Prepare penetration-testing Skills and update tool references. | Test goal achievement, tool failures, timeouts, and stalled tasks. |
| **C07: 18 Jan–31 Jan** | 3.4, 4.4, 5.1 | Check incident timelines and response advice; review pre-break progress. | Connect log analysis; add user instructions, pause, resume, and cancellation. | Complete incident-response Skills and log-field references. | Test incident cases and task control; save a repeatable pre-break version. |
| **Break: 1–14 Feb** | — | No work or meetings. | No work or meetings. | No work or meetings. | No work or meetings. |
| **C08: 15 Feb–28 Feb** | 3.4, 4.5, 5.1, L-01 | Refresh security knowledge; define combined-request order and success checks. | Build combined requests and recovery after interruption. | Refine Skills for combined tasks and fill security knowledge gaps. | Test combined requests, missing inputs, interruption, and recovery. |
| **C09: 1 Mar–14 Mar** | 5.1, 5.3, 6.1, 7.2, L-04 | Review core requirements; draft the mid-project status report. | Fix integration problems; check deployment; prepare system review evidence. | Check Skills coverage and sources; prepare knowledge review evidence. | Run core regression tests; prepare test results and the mid-project demo. |
| **R1: 15 Mar–20 Mar** | 7.2, 1.2 | Complete the status report, rehearse, attend the review, and update the plan. | Prepare the system walkthrough, rehearse, and attend the review. | Prepare knowledge evidence and learning records; rehearse and attend. | Check the demo and portfolio access; rehearse and attend the review. |
| **C10: 21 Mar–3 Apr** | 5.1–5.3 | Address review feedback; confirm cases, budgets, and scoring rules. | Fix review issues; record versions and settings for fair comparison. | Address knowledge gaps found at review; freeze references for comparison runs. | Align Aegis and baseline conditions; run pilot comparisons. |
| **C11: 4 Apr–17 Apr** | 5.2, 5.3 | Check findings and investigate ambiguous results. | Fix blocking faults and record changes that require repeat runs. | Check Skills use and evidence links; document known knowledge limits. | Run the main comparisons; record success, PoCs, time, tokens, and failures. |
| **C12: 18 Apr–1 May** | 5.3, 6.1, 6.2, 6.3, 7.3, 7.5 | Check acceptance evidence and draft the report; start poster and reflection. | Check deployment on a clean setup; record technical limits and demo steps. | Check library content and maintenance notes; prepare poster and reflection input. | Repeat affected tests, finish analysis, and begin recording the demo. |
| **C13: 2 May–15 May** | 6.2–6.4, 7.3–7.5 | Complete report and poster drafts; prepare handover and personal reflection. | Finish manuals and setup examples; prepare handover and personal reflection. | Finish knowledge guides and poster material; prepare personal reflection. | Finish demo video and evaluation report; prepare personal reflection and portfolio. |
| **F1: 16 May–24 May** | 6.4, 7.3–7.5 | Lead handover; check final documents; submit and present final assessment work. | Demonstrate setup; check code and portfolio access; submit personal reflection. | Check Skills and reference delivery; present poster; submit personal reflection. | Check test artefacts and demo access; present poster; submit personal reflection. |

The normal Tuesday, Thursday, and Saturday sessions provide the hours above. In F1, the 22 May session moves to 24 May; it does not add hours.

**Main dependencies:**

- C02 needs model/tool access and a lab case from C01.
- C03–C04 add coordination, shared records, and review; C05–C07 build the task types on this workflow and related learning and Skills.
- C08 combines task types; C09 and R1 check and present the integrated system.
- C10 resolves review issues and sets comparison conditions before C11 runs; C12 checks affected components again.
- Final documents and handover depend on the checked system and evaluation records.

### A.3 Learning Time Within the Cycles

Section 4 defines the topics, with hours below assigned by role and task need. Zero means no separate allowance, though learning can still occur during work.

| ID and Topic | Planned Dates / Cycles | Jinyuan | Jiazhuang | Bochen | Cheng | Team Hours |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| L-01: Cybersecurity | 26 Oct–8 Nov; 21 Dec–3 Jan; 15–28 Feb (C01, C05, C08) | 24 | 8 | 20 | 16 | 68 |
| L-02: Agent development | 26 Oct–6 Dec (C01, C02, C03) | 4 | 24 | 8 | 4 | 40 |
| L-03: Knowledge management | 26 Oct–6 Dec (C01, C02, C03) | 0 | 4 | 16 | 0 | 20 |
| L-04: Docker | 26 Oct–8 Nov; 7–20 Dec; 1–14 Mar (C01, C04, C09) | 4 | 12 | 0 | 8 | 24 |
| L-05: Agile project work | 22 Oct–8 Nov (P0, C01) | 4 | 4 | 4 | 4 | 16 |
| **Total** | | 36 | 52 | 48 | 32 | **168** |

The following allocation keeps learning within each cycle's task budget. Values are hours for **Jinyuan / Jiazhuang / Bochen / Cheng**.

| Cycle | Learning Hours by Member | Focus |
| --- | --- | --- |
| P0 | 2 / 2 / 2 / 2 | L-05 |
| C01 | 14 / 18 / 18 / 14 | L-01, L-02, L-03, L-04, L-05 |
| C02 | 4 / 8 / 12 / 4 | L-02, L-03 |
| C03 | 0 / 12 / 4 / 0 | L-02, L-03 |
| C04 | 4 / 8 / 0 / 4 | L-04 |
| C05 | 8 / 0 / 8 / 4 | L-01 |
| C08 | 4 / 0 / 4 / 4 | L-01 |
| C09 | 0 / 4 / 0 / 0 | L-04 |

Learning will use the sources and practical approach in Section 4. Members will keep a short record of the concept learned, source used, and a small example showing their understanding. The team will adjust the remaining estimate when a topic takes more or less time than expected.

### A.4 Assessment and Handover Allowances

These allowances cover preparing, checking, rehearsing, submitting, and presenting the listed outputs. Product development and the ongoing creation of evidence are already covered by A.2. Assessment hours below are part of the cycle budgets, except the earlier proposal preparation allowance.

| Item | Preparation and Delivery Dates | Hours per Member | Team Hours | Lead / Output |
| --- | --- | --- | ---: | --- |
| Proposal preparation | 22 Sep–21 Oct 2026 | 12 each, before P0 | 48 | Jinyuan coordinates; all members write their sections and prepare slides. |
| Proposal presentation and response to feedback | 22–25 Oct (P0) | 4 each | 16 | All members present; Jinyuan records and applies feedback. |
| Mid-project report and review | 1–20 Mar; report and review on 20 Mar | 12 each: 4 in C09 and 8 in R1 | 48 | Jinyuan coordinates the status report; all members prepare portfolio evidence, learning/hour records, and rehearse. |
| Final poster and presentation | Draft from 18 Apr; final presentation on 24 May | 8 each: 2 in C12, 4 in C13, 2 in F1 | 32 | Jinyuan combines the content; all members check results, references, layout, printing, and presentation. |
| Final portfolio and submission | Final assembly from 2 May; due 24 May | 8 each: 4 in C13 and 4 in F1 | 32 | All members add their artefacts; Jinyuan checks OneDrive/Canvas access and submission details. |
| Individual reflective reports | Start 18 Apr; due 24 May | 6 each: 2 in C12, 2 in C13, 2 in F1 | 24 | Each member writes and checks their own report using their work and learning records. |
| Demo video | 18 Apr–15 May | Jinyuan 4, Jiazhuang 4, Bochen 4, Cheng 12 | 24 | Cheng records and edits; others prepare and check their parts. Jinyuan, Jiazhuang, and Bochen each use 2 hours in C12 and 2 in C13; Cheng uses 4 hours in C12 and 8 in C13. |
| Client handover | Prepare 2–15 May; handover on 20 May | 4 each: 2 in C13 and 2 in F1 | 16 | Jinyuan leads; all members provide their outputs and support setup, demonstration, and questions. |

The final guides, source code, test results, and knowledge files will be ready for handover on 20 May. The final work period allows checks, assessment submissions, and the poster presentation by 24 May. The team will keep a record of the files delivered, the demonstration, client feedback, and any remaining issues.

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
