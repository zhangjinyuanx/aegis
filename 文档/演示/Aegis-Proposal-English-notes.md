# Aegis Proposal: Speaker Notes

Version 0.51, 12 October 2026. Twelve presentation slides and two backup slides. Approximately 20 minutes.

Roles, concurrency limit, incident case count and internal dates are team planning assumptions. Current implementation is the SDK demo; proposed features are not represented as complete.

## Slide 1: Aegis: an asynchronous multi-agent prototype

Suggested time: 1 minutes.

Aegis is a cybersecurity Agent prototype. A user gives a natural-language task with a lab address or a log input. A main agent delegates work to specialist agents, which use tools and share evidence. Pi SDK connects the agent sessions to a language model. Local knowledge and Skills support the work, and Aegis controls execution and checks results. The project delivers three capabilities: penetration testing, black-box vulnerability assessment and incident analysis. This is the proposed system; the current code has verified a smaller SDK tool-call workflow.

## Slide 2: Three capabilities, one shared application

Suggested time: 1.5 minutes.

The first capability is penetration testing of the three supplied local labs. The result is the required flag, answer or objective evidence. The second is black-box vulnerability assessment in online teaching labs, returning the affected location, verification evidence and remediation advice. The third is incident response through log and alert analysis. It returns an assessment, timeline, evidence and recommendations. Incident response is part of delivery, but automatic changes to a business system are outside this prototype. We develop penetration testing first, then online testing, then incident analysis.

## Slide 3: The user gives a task; Aegis handles the steps

Suggested time: 1.5 minutes.

The normal entry is a request such as Complete this penetration-testing task, followed by a lab URL. The user does not need to choose tools or prepare a prompt template. Aegis interprets the objective, checks the configured scope and starts work. The terminal shows progress and the user may cancel. Necessary missing information can be requested. Model and scope settings are configured separately; natural-language input does not grant new permissions. The internal task representation is structured so that the system can schedule work and evaluate completion.

## Slide 4: A main Agent coordinates specialist Agents

Suggested time: 2.5 minutes.

The main agent understands the request and proposes subtasks. The scheduler checks dependencies, scope and budgets before starting them. The role pool includes reconnaissance, testing, verification and incident analysis. Each has a separate Pi SDK session and a role-specific tool set. We initially propose a limit of three concurrent subagents; not every role is active on every task. Independent work overlaps, and a finished result can trigger the next action immediately. All roles exchange results through the shared blackboard. Role differences do not require different model providers.

## Slide 5: Work starts and finishes under explicit checks

Suggested time: 2 minutes.

Before a subtask starts, the scheduler checks its goal, dependencies, tool permissions and remaining budget. One controller serialises state changes and records task assignments in a local event log before execution. After execution, a result needs tool records and evidence references. Program checks validate those records and a verification role assesses their meaning. Saying finished is not sufficient. The scheduler also monitors progress, distinguishing a running tool from a stalled agent. Retries are bounded, and unresolved work returns an explicit failure or incomplete result. State snapshots and event records support recovery, while verification checks whether the conclusions are supported.

## Slide 6: Reuse tools and build the integration

Suggested time: 1.5 minutes.

Kali provides access to existing security tools; we still install and version the tools required by our tasks. Our adapters receive structured arguments, check them, run the tool and capture the result. Simple HTTP or file operations can be implemented in Node.js. The model chooses an available tool, but application code performs the operation and records evidence. The current prototype runs on WSL Ubuntu. We plan to validate Kali WSL during prototyping. The lab computer is separated for the final demonstration where possible, and agents cannot read target disks or teacher answers.

## Slide 7: Load the right knowledge when it is needed

Suggested time: 2 minutes.

We separate knowledge, Skills and prompts. Knowledge supplies facts and references. Skills describe when a workflow applies, its steps and evidence requirements. Prompts define roles and output formats. The system initially exposes short descriptions, then reads relevant files as needed. General reference search starts with tags and BM25 text retrieval. The index and reference files are local; task records preserve the resource versions used. Retrieval can return no match. External Skills are reviewed and adapted, and their instructions cannot override tool permissions. Formal evaluation excludes previous answers from the same task.

## Slide 8: Why use Pi SDK?

Suggested time: 1.5 minutes.

Pi is selected because our JavaScript prototype already demonstrates its custom-tool interface and because the SDK exposes sessions, model connections and resources. It reduces the generic integration code compared with calling a model API directly. It does not provide the complete Aegis design automatically. We implement task delegation, shared state, scheduling, tool controls and result acceptance. A CLI alone does not give us this application-level control. Existing multi-agent examples and ARTEX are references to study, not evidence that our planned system is already implemented.

## Slide 9: Evaluate outcomes, evidence and coordination

Suggested time: 2 minutes.

The initial six lab tasks run three times each. Six further labs also run three times each. Three incident cases add nine runs, giving forty-five task runs. Two labs and one log case are held out until final evaluation. Each run uses fresh contexts and fixed versions, with targets reset and previous answers excluded. We record autonomous or assisted completion, failures, evidence quality, duration and model use. Coordination checks include overlapping independent work, correct dependency order and result reuse. Three repeats describe this small experiment; they do not establish a general success rate. The supervisor suggested twenty minutes as a reference for the initial local tasks, which we will investigate rather than claim as achieved.

## Slide 10: Build incrementally, then test on more cases

Suggested time: 1.5 minutes.

In October we revise the scope, compare the framework, reproduce tasks and prepare the environment. In November the milestone is a multi-agent prototype with a main agent and at least two subagents, followed by an end-to-end local task. December completes the initial local and online tasks. January to March adds targets, incident analysis and recovery improvements. We freeze the evaluation version at the end of March, evaluate in April and deliver in May. The current SDK demo is a feasibility result; the new coordination and incident features remain planned.

## Slide 11: Own modules; review and integrate together

Suggested time: 1.5 minutes.

Jinyuan leads the agent entry, Pi integration, scheduler and blackboard. Jiazhuang leads tool adapters, execution controls and evidence interfaces. Cheng leads knowledge, Skills, retrieval, incident workflow and reports. Bochen leads lab and log cases, test and statistics scripts, environment setup and evaluation. Module owners fix defects; the test owner checks the fixes again. This gives each person a concrete implementation responsibility. The allocation is a draft for team agreement, and actual effort will be checked as development progresses.

## Slide 12: Deliver a runnable and reviewable prototype

Suggested time: 1.5 minutes.

The deliverables are the working prototype, source code, deployment instructions, user guide, knowledge and Skills, evidence-backed reports and English presentation materials. The current cash budget is one hundred eighty US dollars for model services and forty New Zealand dollars for printing. The separate course resource valuation is in the proposal. Multi-agent calls remain subject to model quotas, so we will measure cost and concurrency early. Main risks are duplicated work, unsupported conclusions, environment failures and added scope. We address them with bounded scheduling, verification, environment tests and staged delivery.

## Slide 13: Runtime and implementation baseline

Backup slide.

This is a backup slide. The current demo is in Ubuntu 22.04 under WSL2, using Node.js 22.23.2 and Pi CLI and SDK 0.87.1. The planned environment uses Kali WSL2 after compatibility checks. Target VMs use NAT during development, and the final target host should be separated where practical. Windows proxy and WSL mirrored networking support model access, with private-target routing checked separately. One controller manages the blackboard, with event logs and state snapshots saved locally. Knowledge, Skills and raw evidence also remain local files. Backup API secrets are kept outside task records.

## Slide 14: Sources and design references

Backup slide.

This backup slide lists the main sources. The project supervisor discussion defines the revised requirements; the course briefing and assessment guide define proposal requirements. Pi documentation covers the SDK and Skills. Kali documentation covers the environment. ARTEX source analysis informs scheduling and state design. OWASP and PortSwigger support testing methods and lab definitions. Existing projects are design references, not claims about Aegis performance.

## Editing and regeneration

The PPT uses editable PowerPoint text, shapes and arrows. Speaker notes are embedded. Modify the content builder, run it to update the JSON, then run `生成开题PPT.ps1` with `-ManifestName Aegis-Proposal-English-content.json` from Windows PowerPoint/WSL. This does not modify the Aegis application.
