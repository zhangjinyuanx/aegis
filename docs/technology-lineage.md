# Aegis 技术借鉴与来源记录 (Technology Lineage)

本文档严格记录 Aegis 中实际采纳的技术方案、规范与工具的真实来源，仅记录「**Aegis 学了什么**」与「**从哪里学的**」，不包含未落地的理论与论文。

---

| Aegis 学了什么（落地机制） | 从哪里学的（参考来源） | 来源具体位置 / 对应依据 | 实际采纳与落地的具体内容 |
|---|---|---|---|
| **经验提炼与自学习规则状态机**<br>（ADD / AGREE / EDIT / REMOVE） | **ExpeL**<br>（清华大学 LeapLab） | `agent/expel.py:696-743`<br>`insight_extraction.py` | 1. **规则状态机**：落地其四项原子经验操作（`ADD` 初始置信度 2；`AGREE` 复现成功置信度 +1；`EDIT` 补充变种置信度 +1；`REMOVE` 证伪淘汰置信度 -1，归零淘汰）。<br>2. **非参数化知识落盘**：实战后将经验自动沉淀为外部 Markdown Playbook，无需微调模型权重。 |
| **实战 Playbook 与简洁文档风格**<br>（SQLi / IDOR / SSRF / Nmap / 反证自检） | **Strix**<br>（`usestrix/strix`） | `strix/skills/vulnerabilities/`<br>`strix/skills/tooling/`<br>`strix/skills/analysis/` | 1. **简洁工程化文风**：彻底摒弃虚饰与浮夸词汇，按「适用场景、探测与测试模式、验证判据、注意事项与限制」纯工程化组织。<br>2. **核心安全 Playbook 吸收**：直接吸收其 SQLi、IDOR、SSRF、Nmap 双阶段扫描及 `counterevidence`（三大闭环状态：confirmed / ruled_out / open_proof_gap）标准规范。 |
| **技能分层组织体系**<br>（渐进式暴露 + 上下文指针） | **PentestGPT**<br>（遵循 `agentskills.io` 规范） | `.agents/skills/writing-great-skills/SKILL.md` | 1. **两级渐进式暴露（Progressive Disclosure）**：`SKILL.md` 严格限制在 100 行内，只定义流程与纪律；详细案例与操作原型全部下沉至 `references/playbooks.md`。<br>2. **上下文指针（Context Pointers）**：主技能文件只提供表格索引和文件指针，模型命中特征时按需读取具体引用文件。<br>3. **技能按调用与时序切分**：全局控制在 4 个核心领域技能，严禁按单个漏洞/CVE 泛滥建技能。 |
| **漏洞实证判定铁律**<br>（CVE 绝非漏洞、必须流量闭环） | **ARTEX** | `agent/worker.go`<br>`agent/promptcatalog.go` | **禁止纯版本/CVE 推断漏洞**：直接采纳其系统级提示词规范，严禁智能体仅凭软件版本号、CVE 列表或更新日志直接认定存在漏洞；必须通过现场构造可复现的真实交互流量与响应回显（Evidence Grounding）才可确认为有效漏洞。 |
| **前端 SPA 与 API 接口侦察模型**<br>（静态提取 + 运行时 Stub 展开） | **ARTEX** | `skills/api-recon/SKILL.md`<br>`skills/api-recon/reference.md` | 吸收其静态 JS Bundle 接口提取与无凭据客户端 Stub/Mock 展开前端路由的侦察规范。 |
| **本地漏洞与 PoC 离线毫秒级检索** | **Kali Linux / Exploit-DB** | `searchsploit` 命令与本地 `files_exploits.csv` 索引表 | 放弃全量克隆 26 万个散装 CVE JSON 文件的高开销方案，直接在本地环境中通过 `searchsploit <关键词> --json` 检索本地索引，毫秒级提取 CVE 编号与 PoC 脚本原件供智能体分析。 |
