# Aegis 门禁与取证保真插件 (@aegis/dsh-plugin-gates)

基于 DeepSeek Harness 原生插件机制（`ctx.tools` / `ctx.agents` / `ctx.skills`）的多智能体取证、准入与准出门禁插件。

---

## 一、插件架构图

```mermaid
flowchart TD
    UserGoal["用户自然语言目标\n(目标 IP/URL + 测试意图)"] --> LeadAgent["主控智能体 Lead\n(prompts/lead.md)"]
    
    subgraph AdmissionPhase ["阶段一：动态拆解与准入门禁"]
        LeadAgent --> Decompose["任务拆解 (T1..Tn)"]
        Decompose --> AdmissionGate["准入门禁 (verifyAdmission)\n检查前序依赖与范围授权"]
        AdmissionGate -- "未通过" --> R1["记录 R# 审查记录\n(ADMISSION REJECT)"]
        AdmissionGate -- "通过" --> ReadyQueue["进入 READY 就绪队列"]
    end
    
    subgraph MultiAgentPhase ["阶段二：多角色团队派发与工具取证"]
        ReadyQueue --> SpawnTeam["ctx.agentTeams 原生团队派发"]
        SpawnTeam --> ReconRole["Recon 取证员\n(roles/recon-worker.md)"]
        SpawnTeam --> WebRole["Web 取证员\n(roles/web-worker.md)"]
        SpawnTeam --> LogRole["日志审计员\n(roles/log-worker.md)"]
        
        ReconRole --> Tool1["aegis_http_inspect / bash"]
        WebRole --> Tool2["aegis_http_inspect / bash"]
        LogRole --> Tool3["aegis_log_inspect / bash"]
        
        Tool1 --> EvidenceDisk["磁盘原件落盘 (runs/.../evidence/E#.*)"]
        Tool2 --> EvidenceDisk
        Tool3 --> EvidenceDisk
    end
    
    subgraph AcceptancePhase ["阶段三：准出验收与独立双重复核"]
        WorkerSubmit["Worker 提交 aegis_complete_task\n(必须携带 E# 编号与取证回显)"] --> AcceptanceGate["准出门禁 (verifyAcceptance)\n拦截假阳性与无实证完成"]
        AcceptanceGate --> Verifier["独立复核员 Verifier\n(roles/verify-worker.md)"]
        Verifier --> Recheck["aegis_verify_claim 独立复核\n核验脆弱性特征与重现结果"]
        Recheck -- "核验成功" --> FRecord["登记证实漏洞 F#\n解锁下游依赖任务"]
        Recheck -- "核验失败" --> R2["门禁驳回 (R# REJECT)"]
    end
    
    subgraph ReportPhase ["阶段四：终审与报告交付"]
        FRecord --> AllDone{"所有计划任务全数 VERIFIED ?"}
        AllDone -- "是" --> SummaryReq["向 Lead 派发终审总结请求\n(prompts/lead-summary-request.md)"]
        SummaryReq --> GenReport["生成交付报告\n(report.md + result.json)"]
        GenReport --> CompletedStatus["store.setStatus('COMPLETED')\n向系统广播 completed 事件"]
    end
```

---

## 二、核心职责

1. **角色权限与工具隔离**：按智能体角色（Recon、Web、Log、Verifier、Report）收紧可用工具；
2. **防假阳性准出门禁**：智能体试图在没有 E# 磁盘原件的情况下标记任务完成时，门禁强制拦截；
3. **独立双重复核**：Verifier 角色执行无污染的独立复核与脆弱性指标核对；
4. **状态与用量度量**：实时捕获 Token 消耗、API 计费并同步至黑板。

---

## 三、文件与 Prompt 目录

- `index.mjs`：插件生命周期与事件监听
- `workflow.mjs`：全流程调度与 Actions
- `roles.mjs`：角色定义与 Prompt 动态加载器
- `tools/`：`aegis_http_inspect`、`aegis_log_inspect`、`aegis_verify_claim`、`aegis_complete_task`
- `prompts/`：
  - `lead.md`：Lead 主控智能体系统提示词
  - `lead-summary-request.md`：全流程结束时请求终审总结的模板提示词
  - `roles/recon-worker.md`：网络暴露面与服务扫描员提示词
  - `roles/web-worker.md`：Web 应用漏洞测试员提示词
  - `roles/log-worker.md`：日志审计员提示词
  - `roles/verifier.md` / `roles/verify-worker.md`：独立复核员提示词
  - `roles/report-worker.md`：报告终审员提示词
  - `roles/default-worker.md`：通用安全员兜底提示词

