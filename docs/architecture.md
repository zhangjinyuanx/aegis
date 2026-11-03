# Aegis 系统架构图集 (Architecture Diagrams)

---

## 1. 系统总体分层与模块架构 (System Layers & Components)

```mermaid
flowchart TD
    subgraph UI_Layer["网页与交互层 (Presentation & Client UI)"]
        Browser["Harness 网页工作台 (Web Workspace)"]
        AegisBtn1["📊 协同任务板按钮 (order: 6)"]
        AegisBtn2["🗂️ 证据黑板按钮 (order: 7)"]
        AegisModal1["TaskBoard Modal (S1~S6 阶段看板 / 依赖锁状态)"]
        AegisModal2["EvidenceBlackboard Modal (不可篡改证据室 / 战术结晶)"]
        Browser --> AegisBtn1 --> AegisModal1
        Browser --> AegisBtn2 --> AegisModal2
    end

    subgraph DSH_Runtime["DeepSeek Harness 原生运行时 (Runtime Services)"]
        Cordis["Cordis 微内核与依赖注入 (ctx)"]
        WebServer["ctx.webServer (/aegis-api 路由挂载)"]
        AgentTeams["ctx.agentTeams (原生团队创建 / 任务板依赖锁)"]
        Agents["ctx.agents (智能体实例管理 / 会话挂载)"]
        ToolsReg["ctx.tools (工具注册 / tools.guard 门禁)"]
        SkillsEngine["@deepseek-ai/dsh-skill-filesystem (技能热重载)"]
        Cordis --> WebServer & AgentTeams & Agents & ToolsReg & SkillsEngine
    end

    subgraph Plugins_Layer["Aegis 核心安全插件体系 (Harness Plugins)"]
        subgraph AC_Plugin["@aegis/dsh-plugin-access-control"]
            AC_Guard["tools.guard 命令行拦截器"]
            AC_Eval["evaluateCommandAccess (判定引擎)"]
            AC_Policy["DEFAULT_ACCESS_POLICY (19条命令规则 + 二级白名单)"]
            AC_Guard --> AC_Eval --> AC_Policy
        end

        subgraph Gates_Plugin["@aegis/dsh-plugin-gates"]
            Gates_Apply["index.mjs (装配入口)"]
            Gates_Roles["roles.mjs (角色权限隔离 & SystemPrompt)"]
            Gates_Workflow["workflow.mjs (AgentTeams 编排 & 终审报告)"]
            Gates_Tools["tools/ (7 大安全取证与自进化工具)"]
            Gates_Apply --> Gates_Roles & Gates_Workflow & Gates_Tools
        end

        subgraph Console_Plugin["@aegis/dsh-plugin-console"]
            Console_API["index.mjs (/aegis-api: state, evidence, action)"]
            Console_Client["client.js (证据原件检视器 & 战术晋升卡片)"]
            Console_API --> Console_Client
        end
    end

    subgraph Core_Layer["底层共享领域模型 (Domain Core - src/)"]
        StateStore["src/state/store.mjs (AegisStateStore 黑板状态机)"]
        GatesCore["src/core/gates.mjs (verifyAdmission & verifyAcceptance)"]
        DistillCore["src/core/distill.mjs (四大门禁知识蒸馏引擎)"]
        ReportCore["src/report/generator.mjs (安全报告生成器)"]
        FixtureCore["src/core/lab-fixture.mjs (本地安全靶场环境)"]
        MonitorCore["src/core/monitor.mjs (TaskMonitor 挂起监听)"]
    end

    subgraph Knowledge_Layer["技能库与参考手册 (Skills & References)"]
        WebSkill["skills/aegis-web-inspect/SKILL.md (接口探测与复核准则)"]
        WebRef["skills/aegis-web-inspect/references/playbooks.md (API 越权战术库)"]
        LogSkill["skills/aegis-log-review/SKILL.md (日志审计准则)"]
        LogRef["skills/aegis-log-review/references/playbooks.md (遍历分析战术库)"]
        Symlink[".dsh/skills -> ../skills (原生自动热挂载)"]
        WebSkill --- WebRef
        LogSkill --- LogRef
        WebSkill & LogSkill --> Symlink
    end

    subgraph Storage_Layer["实证存储室 (Runs & Evidence)"]
        RunDir["runs/<runId>/"]
        StateJson["state.json (黑板状态与指标快照)"]
        EvidenceFiles["evidence/E#.log, E#.json (带 SHA-256 磁盘原件)"]
        ReportMd["report.md (终审安全评估报告)"]
        PlaybookMd["learned-playbook.md (本次演练知识结晶候选)"]
        RunDir --> StateJson & EvidenceFiles & ReportMd & PlaybookMd
    end

    UI_Layer <==> DSH_Runtime
    DSH_Runtime <==> Plugins_Layer
    Plugins_Layer --> Core_Layer
    Gates_Tools & Console_API --> StateStore
    Gates_Tools --> DistillCore & GatesCore
    DistillCore --> Knowledge_Layer
    StateStore --> Storage_Layer
```

---

## 2. 多智能体协同流线与双阶段门禁序列 (Multi-Agent Gates Workflow)

```mermaid
sequenceDiagram
    autonumber
    actor User as 用户 (User)
    participant Lead as 主控智能体 (Lead)
    participant Board as 协同任务板 (AgentTeams)
    participant AdmGate as 准入门禁 (Admission Gate)
    participant Workers as 取证智能体 (Discovery / Log Worker)
    participant ACL as 二级白名单访问控制 (Access Control)
    participant Store as 不可篡改黑板 (AegisStateStore)
    participant Verifier as 独立复核智能体 (Verifier)
    participant AccGate as 准出门禁 (Acceptance Gate)
    participant Distill as 知识蒸馏引擎 (Distill Engine)

    User->>Lead: 自然语言任务目标 (包含目标 URL/IP 与意图)
    activate Lead
    Lead->>Lead: 调用 aegis_plan_tasks(targetUrl, tasksJson)
    Lead->>Board: 创建带依赖锁的任务 DAG (T1, T2 -> T3, T4)
    Lead->>AdmGate: 审查任务范围与依赖就绪状态
    AdmGate-->>Lead: S1~S3 通过: T1/T2 就绪, T3/T4 依赖等待 (WAITING_DEPS)

    Lead->>Workers: 并发派发 discovery-worker 与 log-worker
    activate Workers
    Workers->>ACL: 发起取证命令 (curl / grep)
    activate ACL
    ACL->>ACL: 校验二级参数与目标白名单
    ACL-->>Workers: 放行并执行命令
    deactivate ACL
    Workers->>Store: 保存原始报文为带 SHA-256 磁盘证据 [E1, E2]
    Workers->>Lead: 提交任务结论 (引用 [E1], [E2])
    deactivate Workers

    Note over Lead,Board: T1 完成后，解除 T3 的依赖锁并派发 Verifier
    Lead->>Verifier: 派发独立复核任务 T3
    activate Verifier
    Verifier->>Store: 读取上游 [E1] 磁盘原件哈希 (防篡改校验)
    Verifier->>ACL: 发送独立重放 HTTP 探测
    ACL-->>Verifier: 重放响应
    Verifier->>Store: 生成独立复核原件 [E3] 并标记 verified: true
    Verifier->>Lead: 汇报复核通过 [E1, E3]
    deactivate Verifier

    Lead->>AccGate: 调用 aegis_complete_task 申请任务验收
    activate AccGate
    AccGate->>Store: 核对是否具备 Verifier 独立复核的磁盘原件
    alt 缺少 E# 原件或未经验证
        AccGate-->>Lead: 门禁驳回 (AEGIS_EVIDENCE_REQUIRED / REJECT)
    else 证据真实闭环
        AccGate->>Store: 晋升为确认漏洞发现 [F1]
        AccGate-->>Lead: 验收通过 (VERIFIED) 并解锁下游 T4
    end
    deactivate AccGate

    Lead->>Store: S6 终审: 汇聚全流程证据链并生成 report.md
    Lead->>Distill: 触发自动实证知识蒸馏
    activate Distill
    Distill->>Distill: 执行脱敏、去靶机化、知识库查重
    Distill->>Store: 保存候选战术卡片 learned-playbook.md
    deactivate Distill
    Lead-->>User: 返回演练成果、终审报告与知识结晶
    deactivate Lead
```

---

## 3. 命令与参数二级白名单访问控制流 (Two-Stage Access Control Flow)

```mermaid
flowchart TD
    Start["待执行命令 (rawCommand)"] --> SwitchCheck{"策略总开关 enabled?"}
    SwitchCheck -- false --> AllowPass["放行 (POLICY_DISABLED)"]
    SwitchCheck -- true --> ShellCheck{"包含危险拼接符?\n(; | && || $() `...`)"}

    ShellCheck -- 是 --> BlockShell["阻断 (SHELL_CHAINING_BLOCKED)\n防命令注入与证据链断裂"]
    ShellCheck -- 否 --> PathCheck{"包含敏感/防自篡改路径?\n(/etc/shadow, .ssh, cordis.patch.yml 等)"}

    PathCheck -- 是 --> BlockPath["阻断 (FORBIDDEN_PATH_BLOCKED)\n保护宿主凭证与插件配置"]
    PathCheck -- 否 --> BinExtract["AST 分词器提取二进制名称 (bin)"]

    BinExtract --> BlacklistCheck{"位于黑名单列表?\n(sudo, rm, dd, chmod 等)"}
    BlacklistCheck -- 是 --> BlockBlacklist["阻断 (BLOCKED_COMMAND)"]
    BlacklistCheck -- 否 --> ModeCheck{"策略模式 (mode)"}

    ModeCheck -- blacklist --> PassBlack["放行 (BLACKLIST_PASS)"]
    ModeCheck -- whitelist --> RuleCheck{"命令在 commandRules 中 allowed: true?"}

    RuleCheck -- 否 --> BlockCmd["阻断 (COMMAND_NOT_IN_WHITELIST)"]
    RuleCheck -- 是 --> ArgSwitch{"该命令开启了参数白名单?\n(argWhitelistEnabled == true)"}

    ArgSwitch -- 否 --> PassCmd["放行 (WHITELIST_PASS)\n命令级放行，不限制参数"]
    ArgSwitch -- 是 --> ArgVerify{"二级参数白名单校验 (allowedArgs)"}

    subgraph ArgDetails["按工具特化参数校验"]
        direction TB
        ArgVerify --> IsCurl{"网络请求工具\n(curl / web_fetch)?"}
        IsCurl -- 是 --> CheckUrl{"提取所有 URL 与 IP\n独立匹配 allowedArgs"}
        IsCurl -- 否 --> IsGit{"版本控制工具\n(git)?"}
        IsGit -- 是 --> CheckGit{"校验子命令是否属于\nstatus / diff / log 等"}
        IsGit -- 否 --> CheckGeneric{"忽略带值选项 (-H, -d)\n校验操作文件路径与对象"}
    end

    CheckUrl & CheckGit & CheckGeneric -- 存在未命中对象 --> BlockArg["阻断 (TARGET_ADDR_NOT_IN_WHITELIST\n/ ARG_NOT_IN_WHITELIST)"]
    CheckUrl & CheckGit & CheckGeneric -- 全部命中白名单 --> PassArg["放行 (ARG_WHITELIST_PASS)"]

    PassPass["最终在沙箱安全环境中执行\n并捕获标准输出计算 SHA-256"]
    PassPass --- PassArg & PassCmd & PassBlack & AllowPass
```

---

## 4. 实证知识蒸馏与自进化闭环 (Knowledge Distillation & Evolution Lifecycle)

```mermaid
flowchart TD
    subgraph RunState["演练实证源头 (Evidence Blackboard)"]
        Finding["已核验漏洞发现 (F#)\n(已绑定 E# 磁盘原件并通过 Verifier)"]
        Hypothesis["待验假设 (H#)\n(未通过 Verifier 独立复核)"]
    end

    subgraph Gate1_Section["门禁 1: 证据真实性锚定 (Evidence Grounding)"]
        CheckEvidence{"存在通过 Verifier 独立复核的\nF# 漏洞发现或 E# 磁盘原件?"}
        RejectFake["拦截拒绝 (EVIDENCE_INSUFFICIENT)\n拒绝未经实证的模型幻觉与纯假说入库"]
        Finding --> CheckEvidence
        Hypothesis --> CheckEvidence
        CheckEvidence -- 无实证 --> RejectFake
    end

    subgraph Gate2_Section["门禁 2: 脱敏与去靶机化 (De-targetization & Sanitization)"]
        CheckEvidence -- 具备实证 --> Sanitizer["去靶机语义清洗器 (Regex & Context Sanitizer)"]
        Sanitizer --> StripIP["IP/端口脱敏: 192.168.x.x:18080 -> <TARGET_HOST>:<PORT>"]
        Sanitizer --> StripID["数值 ID 脱敏: /api/orders/2001 -> /api/<RESOURCE>/<ID>"]
        Sanitizer --> StripSecret["凭证脱敏: Bearer xxx / password=123 -> <REDACTED_SECRET>"]
        Sanitizer --> StripFlag["Flag 脱敏: flag{...} -> <FLAG>"]
    end

    subgraph Gate3_Section["门禁 3: 知识库查重与演进决策 (Deduplication)"]
        StripIP & StripID & StripSecret & StripFlag --> Catalog["检索已有技能库目录 (getKnowledgeCatalog)"]
        Catalog --> Compare{"比对已收录的战术标题与特征"}
        Compare -- 完全重合 --> DecisionConfirm["裁决: CONFIRM\n仅标记实测验证命中次数 +1\n不重复追加臃肿全文"]
        Compare -- 同类但有新边界 --> DecisionEnrich["裁决: ENRICH\n向已有卡片追加实测补充案例更新"]
        Compare -- 全新安全战术 --> DecisionNew["裁决: NEW\n新建结构化攻防战术卡片"]
    end

    subgraph Gate4_Section["门禁 4: 知识分流与晋升生命周期 (Triage & Promotion)"]
        DecisionConfirm & DecisionEnrich & DecisionNew --> Candidate["1. 本轮演练候选落盘 (CANDIDATE)\nruns/<runId>/learned-playbook.md\n在证据黑板 UI 呈现 💡 知识结晶卡片"]
        Candidate --> PromoteAction["2. 触发晋升 (Promote to Skills)"]
        PromoteAction --> TriageRoute{"分流判定 (targetType)"}

        TriageRoute -- "全局行为准则 / 流程规范\n(精炼常驻上下文 <100行)" --> ToSkill["流向一级技能主文件\nskills/<skill>/SKILL.md\n(追加实战沉淀作业准则)"]
        TriageRoute -- "具体漏洞实战案例 / 利用战术\n(按需检索不常驻上下文)" --> ToRef["流向二级战术参考手册\nskills/<skill>/references/playbooks.md\n(追加/增量合并战术卡片)"]
    end

    subgraph NextRuns["未来实训与演练 (Autonomous Feedback Loop)"]
        FileSystemWatcher["@deepseek-ai/dsh-skill-filesystem 热重载"]
        NextAgent["未来智能体在后续攻防演练中自主检索学习"]
        ToSkill & ToRef --> FileSystemWatcher --> NextAgent
    end
```

