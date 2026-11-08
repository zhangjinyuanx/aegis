# Aegis 独立知识提炼与自主学习插件 (@aegis/dsh-plugin-distill)

演练交付驱动的实战经验提炼与 ExpeL 规则状态机自进化插件（DeepSeek Harness 独立插件）。

---

## 一、插件架构图

```mermaid
flowchart TD
    subgraph Producer ["主任务阶段：实证交付显式记录 (Producer)"]
        AllVerified["所有任务通过 Verifier 独立复核"] --> GenReport["主流程生成终审报告 (report.md)"]
        GenReport --> WriteContract["【显式记录】落盘结构化交付物 result.json\n(包含 runId、confirmedFindings、真实命令、复核判据)"]
        WriteContract --> SetDone["标记 status = COMPLETED\n广播 completed 事件"]
    end

    SetDone -.-> TriggerEvent["自动触发信号\n(store.on('completed') / agent idle)"]
    ManualApi["手动触发：调用 aegis_distill_knowledge 工具\n或请求 /aegis-distill-api"] --> DistillPlugin["aegis-distill 插件\n(plugins/aegis-distill)"]
    TriggerEvent --> DistillPlugin

    subgraph ConsumerEngine ["自主学习阶段：结构化契约读取 (Consumer)"]
        DistillPlugin --> ReadContract["直接读取结构化交付物 result.json"]
        ReadContract --> CheckFindings{"是否存在已核验实证？\n(confirmedFindings.length > 0)"}
        CheckFindings -- "否 (0 条)" --> Abort["无需提炼直接结束\n(EVIDENCE_INSUFFICIENT)"]
        CheckFindings -- "是" --> IngestData["按实证条目直接送入 ExpeL 状态机\n(免除任何文本猜谜与逆向解析)"]
    end

    subgraph ExpelEngine ["ExpeL 规则状态机演进 (agent/expel.py 机制)"]
        IngestData --> CatalogQuery["扫描技能知识库目录\n(getKnowledgeCatalog)"]
        CatalogQuery --> MatchCheck{"是否匹配库中已有战术 ?"}
        
        MatchCheck -- "全新战术" --> OpAdd["操作：ADD\n初始置信度 = 2, 状态 = CANDIDATE"]
        MatchCheck -- "已有且补充新技巧" --> OpEdit["操作：EDIT (ENRICH)\n追加实战更新记录，置信度 +1"]
        MatchCheck -- "已有且高度一致" --> OpAgree["操作：AGREE (CONFIRM)\n追加复现验证记录，置信度 +1"]
    end

    subgraph Storage ["技能库沉淀与知识晋升"]
        OpAdd --> CandidateFile["写入演练结晶文件\n(runs/.../learned-playbook.md)"]
        OpEdit --> CandidateFile
        OpAgree --> CandidateFile
        
        CandidateFile --> PromoteAction["执行知识晋升 (promotePlaybook)"]
        PromoteAction --> RefPlaybooks["二级参考手册写入/演进\n(skills/<skill>/references/playbooks.md)"]
        PromoteAction --> SkillGuide["一级作业准则维护\n(skills/<skill>/SKILL.md)"]
    end
```

---

## 二、核心特色

1. **彻底废除假模版与正则抹除**：绝不破坏性替换 IP、端口或数字，直接完整保留真实 PoC 命令（如 `curl -sS -m 20 -i "http://192.168.98.130/index.php?-s"`）；
2. **演练结束自动触发**：任务全流程闭环并生成 `report.md` 后全自动运转，无需人工干预；
3. **ExpeL 规则状态机演进**：具备严谨的查重、置信度升降（`ADD` / `AGREE` / `EDIT` / `REMOVE`）与晋升机制。

---

## 三、文件与 Prompt 目录

- `index.mjs`：插件入口、事件监听与工具定义
- `package.json`：插件包定义
- `prompts/`：
  - `distill.md`：知识提炼与自进化架构师指导规范

