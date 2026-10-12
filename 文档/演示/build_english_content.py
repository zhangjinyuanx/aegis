"""Build the editable English slide manifest and speaker notes (no app dependencies)."""
from pathlib import Path
import json
ROOT=Path(__file__).resolve().parent
C={'navy':'152E46','teal':'008D96','ink':'21394E','muted':'627588','paper':'F6F9FC','pale':'EAF2F7','white':'FFFFFF'}
slides=[]
def rect(x,y,w,h,color='pale'):
 return {'kind':'rect','x':x,'y':y,'w':w,'h':h,'color':C.get(color,color)}
def text(t,x,y,w,h,size=20,color='ink',bold=False,align='left',url=None):
 d={'kind':'text','text':t,'x':x,'y':y,'w':w,'h':h,'size':size,'color':C.get(color,color),'bold':bold,'align':align}
 if url:d['url']=url
 return d
def line(x,y,x2,y2,both=False):
 return {'kind':'line','x':x,'y':y,'x2':x2,'y2':y2,'color':C['muted'],'both':both}
def slide(title,subtitle,notes,minutes=1.5,section='AEGIS',backup=False):
 i=len(slides)+1
 s={'title':title,'minutes':minutes,'notes':notes,'backup':backup,'shapes':[
 rect(0,0,960,540,'paper'),rect(0,0,960,7,'teal'),
 text(section.upper(),42,22,860,22,12,'teal',True),
 text(title,42,57,876,50,30,'navy',True),
 text(subtitle,42,112,876,34,16,'muted'),
 rect(42,507,876,1,'pale'),
 text('Aegis proposal | 12 October 2026 | v0.51',42,518,680,17,10,'muted'),
 text(f'{i:02} / 12' if not backup else f'Appendix {i-12}',790,518,128,17,10,'muted',align='right')]}
 slides.append(s);return s['shapes']
def card(sh,x,y,w,h,title,body,ts=21,bs=19):
 sh.extend([rect(x,y,w,h),text(title,x+14,y+13,w-28,40,ts,'teal',True),text(body,x+14,y+59,w-28,h-69,bs,'ink')])
def box(sh,x,y,w,h,label,size=18,color='pale'):
 sh.extend([rect(x,y,w,h,color),text(label,x+9,y+8,w-18,h-16,size,'navy',True,align='center')])
# 1: show the Agent and its dependencies immediately.
s=slide('Aegis: an asynchronous multi-agent prototype','Penetration testing | Vulnerability assessment | Incident response',
'Aegis is a cybersecurity Agent prototype. A user gives a natural-language task with a lab address or a log input. A main agent delegates work to specialist agents, which use tools and share evidence. Pi SDK connects the agent sessions to a language model. Local knowledge and Skills support the work, and Aegis controls execution and checks results. The project delivers three capabilities: penetration testing, black-box vulnerability assessment and incident analysis. This is the proposed system; the current code has verified a smaller SDK tool-call workflow.',1,section='Project overview')
s.extend([text('One request.\nCoordinated work.\nA result with evidence.',46,173,450,136,29,'navy',True),
 text('Supervisor: Xiang Xu\nChina Jiliang University',46,337,440,59,18,'muted'),
 text('Bochen Zhang  25407703\nCheng Chen  25307667\nJiazhuang Liu  25293517\nJinyuan Zhang  25305422',46,410,430,87,14,'muted')])
for coords in [(725,200,725,224),(725,277,627,310),(725,277,823,310),(725,277,725,389),(725,389,627,402),(725,389,823,402)]:s.append(line(*coords))
box(s,535,162,383,38,'Natural-language task + URL or logs',15)
box(s,535,224,383,53,'Main Agent + specialist agents',20)
box(s,535,310,184,64,'Language model\nvia Pi SDK',16)
box(s,733,310,185,64,'Local knowledge\nand Skills',16)
box(s,535,402,184,65,'Tool interfaces\nand evidence',16)
box(s,733,402,185,65,'Shared blackboard\nand controls',16)
#2
s=slide('Three capabilities, one shared application','Common coordination, knowledge access, evidence and reporting.',
'The first capability is penetration testing of the three supplied local labs. The result is the required flag, answer or objective evidence. The second is black-box vulnerability assessment in online teaching labs, returning the affected location, verification evidence and remediation advice. The third is incident response through log and alert analysis. It returns an assessment, timeline, evidence and recommendations. Incident response is part of delivery, but automatic changes to a business system are outside this prototype. We develop penetration testing first, then online testing, then incident analysis.',1.5,section='Scope')
card(s,42,172,280,284,'Penetration testing','Three initial local labs\n\nFlag or objective evidence\nExecution record',bs=20)
card(s,340,172,280,284,'Vulnerability assessment','Three initial online labs\n\nLocation and verification\nRemediation advice',ts=19,bs=20)
card(s,638,172,280,284,'Incident response','Logs and alerts\n\nTimeline and evidence\nResponse recommendations',bs=20)
s.append(text('Add further targets after the initial version; assess results on each task.',46,471,870,27,17,'muted'))
#3
s=slide('The user gives a task; Aegis handles the steps','Natural-language input with a target or log files.',
'The normal entry is a request such as Complete this penetration-testing task, followed by a lab URL. The user does not need to choose tools or prepare a prompt template. Aegis interprets the objective, checks the configured scope and starts work. The terminal shows progress and the user may cancel. Necessary missing information can be requested. Model and scope settings are configured separately; natural-language input does not grant new permissions. The internal task representation is structured so that the system can schedule work and evaluate completion.',1.5,section='User experience')
s.extend([rect(42,164,876,71),text('“Complete this penetration-testing task: <lab URL>.”',59,180,840,41,23,'navy',True)])
card(s,42,266,270,170,'Interpret','Identify objective, target\nand expected result.',bs=19)
card(s,345,266,270,170,'Execute','Delegate, use tools,\ncheck and adjust.',bs=19)
card(s,648,266,270,170,'Return','Answer or assessment,\nevidence and report.',bs=19)
s.extend([line(314,348,341,348),line(617,348,644,348),text('Configured scope and budgets apply throughout. Progress is visible; cancellation is available.',46,462,870,40,17,'muted')])
#4
s=slide('A main Agent coordinates specialist Agents','Separate contexts and roles; asynchronous execution through Pi SDK.',
'The main agent understands the request and proposes subtasks. The scheduler checks dependencies, scope and budgets before starting them. The role pool includes reconnaissance, testing, verification and incident analysis. Each has a separate Pi SDK session and a role-specific tool set. We initially propose a limit of three concurrent subagents; not every role is active on every task. Independent work overlaps, and a finished result can trigger the next action immediately. All roles exchange results through the shared blackboard. Role differences do not require different model providers.',2.5,section='Architecture')
for x in [144,369,594,819]:s.append(line(480,203,x,235))
s.extend([line(252,323,252,350,True),line(708,323,708,350),line(708,412,708,439)])
box(s,301,157,358,48,'Main Agent + Aegis scheduler',20)
for x,label in [(42,'Reconnaissance'),(267,'Testing'),(492,'Verification'),(717,'Incident analysis')]:box(s,x,235,201,48,label,18)
box(s,42,291,876,38,'Pi SDK: independent sessions, role prompts and tool sets',15,'white')
box(s,42,350,420,62,'Shared blackboard / local files\nTasks, observations, results, evidence index',16)
box(s,498,350,420,62,'Checked tool interfaces\nKali programs and Node.js functions',16)
box(s,42,439,420,48,'Knowledge and Skills: read by agents',16)
box(s,498,439,420,48,'Labs / log inputs → evidence files',17)
#5
s=slide('Work starts and finishes under explicit checks','The blackboard connects agents; the harness controls execution.',
'Before a subtask starts, the scheduler checks its goal, dependencies, tool permissions and remaining budget. One controller serialises state changes and records task assignments in a local event log before execution. After execution, a result needs tool records and evidence references. Program checks validate those records and a verification role assesses their meaning. Saying finished is not sufficient. The scheduler also monitors progress, distinguishing a running tool from a stalled agent. Retries are bounded, and unresolved work returns an explicit failure or incomplete result. State snapshots and event records support recovery, while verification checks whether the conclusions are supported.',2,section='Coordination and verification')
card(s,42,169,420,315,'Shared blackboard','Tasks and dependencies\nOwnership and attempts\nObservations and candidate claims\nEvidence references\nVerified results',bs=21)
card(s,498,169,420,99,'Before starting','Dependencies, scope, tools and budget',ts=20,bs=18)
card(s,498,280,420,99,'Before accepting a result','Execution record and supporting evidence',ts=20,bs=18)
card(s,498,391,420,93,'When progress stops','Check status, cancel or replan; bound retries',ts=20,bs=17)
#6
s=slide('Reuse tools and build the integration','The team writes adapters, execution controls and result handling.',
'Kali provides access to existing security tools; we still install and version the tools required by our tasks. Our adapters receive structured arguments, check them, run the tool and capture the result. Simple HTTP or file operations can be implemented in Node.js. The model chooses an available tool, but application code performs the operation and records evidence. The current prototype runs on WSL Ubuntu. We plan to validate Kali WSL during prototyping. The lab computer is separated for the final demonstration where possible, and agents cannot read target disks or teacher answers.',1.5,section='Tool integration and environment')
card(s,42,169,420,267,'Tool interfaces','Model supplies arguments\nAegis checks and executes\nExisting tools return output\nAdapters save evidence\nOther agents can use the result',bs=21)
card(s,498,169,420,267,'Planned environment','Windows 11 + Kali WSL2\nNode.js + Pi SDK\nVMware labs; separate target host\nLocal blackboard and evidence files\nProxy for model access',bs=21)
s.append(text('Current validation: Ubuntu SDK demo. Kali migration and multi-agent operation are planned.',46,462,870,37,17,'muted'))
#7
s=slide('Load the right knowledge when it is needed','Local files remain the source; each run records the versions it used.',
'We separate knowledge, Skills and prompts. Knowledge supplies facts and references. Skills describe when a workflow applies, its steps and evidence requirements. Prompts define roles and output formats. The system initially exposes short descriptions, then reads relevant files as needed. General reference search starts with tags and BM25 text retrieval. The index and reference files are local; task records preserve the resource versions used. Retrieval can return no match. External Skills are reviewed and adapted, and their instructions cannot override tool permissions. Formal evaluation excludes previous answers from the same task.',2,section='Knowledge and Skills')
card(s,42,171,280,234,'Knowledge','Methods and references\nTool documentation\nIncident and report guidance',bs=20)
card(s,340,171,280,234,'Skills','When to use a workflow\nHow to proceed\nWhat evidence to check',bs=20)
card(s,638,171,280,234,'Prompts','Agent responsibilities\nTask context\nExpected output format',bs=20)
s.extend([text('Descriptions → relevant files → evidence-based decisions',47,425,865,39,25,'teal',True),text('Local search index | On-demand loading | Versioned sources | No same-task answers in evaluation',47,474,865,25,15,'muted')])
#8
s=slide('Why use Pi SDK?','A practical integration choice, with clear responsibilities.',
'Pi is selected because our JavaScript prototype already demonstrates its custom-tool interface and because the SDK exposes sessions, model connections and resources. It reduces the generic integration code compared with calling a model API directly. It does not provide the complete Aegis design automatically. We implement task delegation, shared state, scheduling, tool controls and result acceptance. A CLI alone does not give us this application-level control. Existing multi-agent examples and ARTEX are references to study, not evidence that our planned system is already implemented.',1.5,section='Technology choice')
card(s,42,171,420,284,'Reuse from Pi','Model connection settings\nSession and message handling\nTool-call dispatch\nSkills and resource interfaces',bs=22)
card(s,498,171,420,284,'Develop in Aegis','Multi-agent scheduling\nBlackboard and recovery\nTool adapters and permissions\nEvidence checks and reports',bs=22)
s.append(text('Direct APIs offer flexibility but add integration work. The existing demo supports this choice.',46,473,870,25,16,'muted'))
#9
s=slide('Evaluate outcomes, evidence and coordination','45 planned task runs, plus fault-handling checks.',
'The initial six lab tasks run three times each. Six further labs also run three times each. Three incident cases add nine runs, giving forty-five task runs. Two labs and one log case are held out until final evaluation. Each run uses fresh contexts and fixed versions, with targets reset and previous answers excluded. We record autonomous or assisted completion, failures, evidence quality, duration and model use. Coordination checks include overlapping independent work, correct dependency order and result reuse. Three repeats describe this small experiment; they do not establish a general success rate. The supervisor suggested twenty minutes as a reference for the initial local tasks, which we will investigate rather than claim as achieved.',2,section='Evaluation')
card(s,42,168,420,300,'Task set','6 initial labs × 3 = 18\n6 further labs × 3 = 18\n3 incident cases × 3 = 9\n\n2 labs + 1 log case held out',bs=22)
card(s,498,168,420,300,'Record and inspect','Autonomous / assisted completion\nEvidence, errors and omissions\nDuration, tool calls and model use\nCoordination and repeated work\nCancellation, recovery and failover',bs=20)
s.append(text('Fresh runs and fixed resources. Small-sample results do not prove universal capability.',46,477,870,23,16,'muted'))
#10
s=slide('Build incrementally, then test on more cases','Initial six tasks in December; incident analysis and extensions follow.',
'In October we revise the scope, compare the framework, reproduce tasks and prepare the environment. In November the milestone is a multi-agent prototype with a main agent and at least two subagents, followed by an end-to-end local task. December completes the initial local and online tasks. January to March adds targets, incident analysis and recovery improvements. We freeze the evaluation version at the end of March, evaluate in April and deliver in May. The current SDK demo is a feasibility result; the new coordination and incident features remain planned.',1.5,section='Development plan')
rows=[('Oct 2026','Requirements, tool study and English proposal'),('Nov 2026','Multi-agent prototype and first local task'),('Dec 2026','Three local + three online tasks'),('Jan–Mar 2027','More targets, incident analysis and recovery'),('Apr 2027','45 task runs and fault-handling evaluation'),('May 2027','Software, reports and English demonstration')]
for i,(when,work) in enumerate(rows):
 y=164+i*53;s.extend([rect(42,y,876,45,'pale' if i%2==0 else 'white'),text(when,55,y+8,190,30,20,'teal',True),text(work,260,y+8,645,30,20)])
#11
s=slide('Own modules; review and integrate together','All members contribute code, testing, documentation and presentation.',
'Jinyuan leads the agent entry, Pi integration, scheduler and blackboard. Jiazhuang leads tool adapters, execution controls and evidence interfaces. Cheng leads knowledge, Skills, retrieval, incident workflow and reports. Bochen leads lab and log cases, test and statistics scripts, environment setup and evaluation. Module owners fix defects; the test owner checks the fixes again. This gives each person a concrete implementation responsibility. The allocation is a draft for team agreement, and actual effort will be checked as development progresses.',1.5,section='Team roles')
rows=[('Jinyuan Zhang','Agents and state','CLI, scheduling, blackboard, recovery'),('Jiazhuang Liu','Tools and controls','Adapters, evidence, verification interfaces'),('Cheng Chen','Knowledge and reports','Skills, retrieval, incident workflow, reports'),('Bochen Zhang','Testing and deployment','Lab/log cases, scripts, evaluation, setup')]
for i,(name,role,work) in enumerate(rows):
 y=169+i*73;s.extend([rect(42,y,876,62,'pale' if i%2==0 else 'white'),text(name,56,y+14,220,38,22,'navy',True),text(role,290,y+14,232,38,18,'teal',True),text(work,536,y+14,367,38,17,'muted')])
s.append(text('Planning estimate: 350 development hours per person, including learning and review.',45,473,870,26,16,'muted'))
#12
s=slide('Deliver a runnable and reviewable prototype','Use existing resources and track the cost of agent execution.',
'The deliverables are the working prototype, source code, deployment instructions, user guide, knowledge and Skills, evidence-backed reports and English presentation materials. The current cash budget is one hundred eighty US dollars for model services and forty New Zealand dollars for printing. The separate course resource valuation is in the proposal. Multi-agent calls remain subject to model quotas, so we will measure cost and concurrency early. Main risks are duplicated work, unsupported conclusions, environment failures and added scope. We address them with bounded scheduling, verification, environment tests and staged delivery.',1.5,section='Resources, risks and delivery')
card(s,42,169,420,280,'Deliver','Runnable application and source\nDeployment and user guide\nKnowledge and Skills\nTask and evaluation reports\nEnglish slides and demonstration',bs=21)
card(s,498,169,420,280,'Resources and risks','Existing computers and free labs\nModel budget: USD 180\nPrinting budget: NZD 40\nTrack quotas and agent overhead\nReview scope at each milestone',bs=21)
s.append(text('The contribution: coordinated Agents that use tools, share evidence and check their results.',46,470,870,29,17,'teal',True))
#13
s=slide('Runtime and implementation baseline','Current validation and planned deployment are kept distinct.',
'This is a backup slide. The current demo is in Ubuntu 22.04 under WSL2, using Node.js 22.23.2 and Pi CLI and SDK 0.87.1. The planned environment uses Kali WSL2 after compatibility checks. Target VMs use NAT during development, and the final target host should be separated where practical. Windows proxy and WSL mirrored networking support model access, with private-target routing checked separately. One controller manages the blackboard, with event logs and state snapshots saved locally. Knowledge, Skills and raw evidence also remain local files. Backup API secrets are kept outside task records.',0,section='Appendix',backup=True)
rows=[('Application','JavaScript / Node.js 22.23.2; minimum 22.19'),('Agent SDK','Pi CLI 0.87.1 / Pi SDK 0.87.1'),('Current → planned','WSL2 Ubuntu 22.04 → Kali WSL2 (planned)'),('Targets and network','VMware NAT; separate target host for final demo'),('Storage','Local event logs, snapshots, knowledge and evidence'),('Model access','Pi defaults; optional compatible backup API')]
for i,(a,b) in enumerate(rows):
 y=166+i*52;s.extend([rect(42,y,876,44,'pale' if i%2==0 else 'white'),text(a,55,y+8,224,29,18,'teal',True),text(b,293,y+8,610,29,18)])
#14
s=slide('Sources and design references','Primary documentation, supervisor requirements and recorded source analysis.',
'This backup slide lists the main sources. The project supervisor discussion defines the revised requirements; the course briefing and assessment guide define proposal requirements. Pi documentation covers the SDK and Skills. Kali documentation covers the environment. ARTEX source analysis informs scheduling and state design. OWASP and PortSwigger support testing methods and lab definitions. Existing projects are design references, not claims about Aegis performance.',0,section='Appendix',backup=True)
refs=[('Pi SDK and Skills','https://github.com/earendil-works/pi/tree/main/packages/coding-agent/docs'),('Kali WSL documentation','https://www.kali.org/docs/wsl/wsl-preparations/'),('Agent Skills design','https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills'),('ARTEX source snapshot','https://github.com/dikoweii/AR-TEX/tree/f66ac54fd6c6b0777faab217aa6083f83cfe29a8'),('OWASP WSTG / PortSwigger labs','https://portswigger.net/web-security/all-labs')]
for i,(label,url) in enumerate(refs):
 y=169+i*52;s.extend([text(label,51,y,855,31,21,'teal',True,url=url)])
s.append(text('Project interview: Xiang Xu, 12 October 2026\nCourse briefing: Petteri Kaskenpalo; supplied proposal assessment guide',51,439,855,52,17,'muted'))
manifest={'title':'Aegis Project Proposal','proposal_version':'v0.51','date':'2026-10-12','language':'en','output_basename':'Aegis-Proposal-English','main_slides':12,'slides':slides,'palette':C}
(ROOT/'Aegis-Proposal-English-content.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
notes=['# Aegis Proposal: Speaker Notes','', 'Version 0.51, 12 October 2026. Twelve presentation slides and two backup slides. Approximately 20 minutes.','', 'Roles, concurrency limit, incident case count and internal dates are team planning assumptions. Current implementation is the SDK demo; proposed features are not represented as complete.','']
for i,s in enumerate(slides,1):
 notes += [f"## Slide {i}: {s['title']}",'', 'Backup slide.' if s['backup'] else f"Suggested time: {s['minutes']} minutes.",'',s['notes'],'']
notes += ['## Editing and regeneration','','The PPT uses editable PowerPoint text, shapes and arrows. Speaker notes are embedded. Modify the content builder, run it to update the JSON, then run `生成开题PPT.ps1` with `-ManifestName Aegis-Proposal-English-content.json` from Windows PowerPoint/WSL. This does not modify the Aegis application.','']
(ROOT/'Aegis-Proposal-English-notes.md').write_text('\n'.join(notes))
print(f'Wrote English manifest and notes: {len(slides)} slides; {sum(s["minutes"] for s in slides)} minutes.')
