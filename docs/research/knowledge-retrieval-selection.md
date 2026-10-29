# Aegis 知识使用方案：ARTEX 核验与检索选型

> 历史调研：下文保留 2026-10-12 对检索方法的比较。当前确认方案为 Pi Skills 按需加载，加 `find`、`grep`、`read` 检索本地 `docs/references/`；不开发独立 BM25、向量索引或搜索服务。以[当前 Proposal](../../文档/Aegis-Project-Proposal.md)为准。

调研日期：2026-10-12。本文区分已查到的实现、公开方案和 Aegis 的设计选择；没有运行检索性能实验，也没有修改第三方源码。

## 1. 选型结论

采用 **Skills 按需加载＋Agent 自主检索本地资料**。知识查询采用 Agentic RAG：Agent 决定何时检索、如何改写查询以及是否继续读取；首期检索工具使用可选标签筛选与 BM25 关键词排序。Prompt 负责角色职责，黑板保存本次任务的事实、进展与证据，分别访问。

这个选择分为两层：**Agentic RAG 决定谁控制检索过程，BM25 决定如何从资料中找候选内容。** Skills 是方法与资源的组织形式，可以和检索配合使用，并不是另一种搜索算法。向量检索也可以接在同一个 Agent 查询接口后面。

## 2. “百度那个”ARTEX 实际用了什么

这里指参加百度 Agent+ 比赛的 ARTEX 项目，不能把其实现称为百度官方知识库方案。原仓库 `Autumn-27/ARTEX` 本次访问仍返回 404，因此核验对象是本地已保存的公开备份，而非不可访问的当前原仓库。

- 来源：`dikoweii/AR-TEX`，本地目录 [ARTEX](https://github.com/dikoweii/AR-TEX/tree/f66ac54fd6c6b0777faab217aa6083f83cfe29a8)。
- 固定提交：`f66ac54fd6c6b0777faab217aa6083f83cfe29a8`，对应 0.3.7 发布提交。
- 核验范围：主项目的 Agent、服务装配、数据库查询、Skills、依赖声明；外部 `norma v0.3.3` 内部实现及用户额外配置的 MCP 服务未独立审计。

| 部分 | 主项目源码中的实现 | 对 Aegis 的启发 |
| --- | --- | --- |
| 方法与操作指导 | Skills 放在文件系统；`wireAgentAugment` 从目录加载，按 Agent 的可见配置筛选，再注册 `Skill` 元工具 | 方法可以作为本地资源按需加载，不必把全文放进数据库 |
| 技能与工具关联 | 加载 Skill 时，`OnInvoke` 可以解锁其绑定的 MCP 工具；另外保存 Skill 使用记录 | 方法和工具可建立明确关联，但 Aegis 首期不必照搬动态解锁机制 |
| 过程记录检索 | `search_all_worker_traces` 查询其他工作的执行记录，先返回摘要和编号，再用 `get_worker_trace` 取详情 | 先给摘要，再按需取原始证据，避免复制所有 Worker 历史 |
| 查询算法 | `ActivityTraceSearchExcluding` 在摘要和详情字段上执行 `ILIKE '%查询词%'`，按 ID 排序 | 这是关键词模式匹配，不是 BM25 排序或向量相似度检索 |
| 角色 Prompt | 内置模板可由数据库中的模板覆盖，再填入任务变量 | Prompt 是角色配置，不能把“存到数据库”称为知识检索 |

主要代码位置：

- [Skill 加载、可见性与注册](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/server/assembly.go)：`wireAgentAugment`，第 33、125 行附近。
- [Skill 文件与数据库绑定的说明](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/db/db.go)：`builtinSkillVisibility`，第 267 行附近。
- [跨 Worker 搜索工具](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/agent/tools.go)：`searchAllWorkerTraces`，第 1835 行附近。
- [关键词查询实现](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/db/exploration.go)：`ActivityTraceSearchExcluding`，第 1565 行附近。
- [Prompt 模板加载](https://github.com/dikoweii/AR-TEX/blob/f66ac54fd6c6b0777faab217aa6083f83cfe29a8/agent/prompt.go)：`PromptOverride`、`renderSystem`。
- [固定提交的在线源码](https://github.com/dikoweii/AR-TEX/tree/f66ac54fd6c6b0777faab217aa6083f83cfe29a8)。

在上述主项目路径和依赖声明中，没有找到专门的 embedding、BM25 或向量知识库流水线。因此，能确认的是**本地 Skills、角色 Prompt、结构化任务数据及过程记录关键词查询**；不能声称它用了向量 RAG，也不能断言所有外部组件和后续版本都没有 RAG。过程记录保存“这次做过什么”，知识资料提供“通常可以怎样做”，两者不能混为一谈。

## 3. 官方文档和工程实践采用哪些方式

| 来源 | 可以确认的做法 | 对本项目的意义 |
| --- | --- | --- |
| Pi Skills 文档；本地 SDK 0.87.1 | 先提供技能名称、简介和路径，匹配任务后再读取正文 | 直接复用 Pi 的渐进加载机制；仍需为会话提供读取文件的工具 |
| Anthropic：Context Engineering，2025-09-29 | 描述 Claude Code 使用轻量路径与文件搜索，在运行中按需获取上下文；同时指出探索可能增加延迟 | 支持由 Agent 自主找资料，但不能假设自主检索一定更省 Token |
| LangChain：Retrieval 官方文档 | 区分固定两步检索与 Agentic RAG，后者把何时、如何检索交给 Agent | Aegis 可以采用这种交互方式，不需要因此引入 LangChain |
| Anthropic：Contextual Retrieval，2024-09-19 | 结合 BM25、向量检索、片段上下文补充和重排，并报告自身数据集上的实验结果 | 混合检索是后续候选，需要用自己的语料验证收益 |
| Microsoft GraphRAG | 从文本构建实体关系、社区与摘要，支持跨资料关联和整体性问题 | 适合关系密集的资料分析；首期方法手册查询尚不需要这套索引流程 |

来源：[Pi Skills](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/skills.md)、[Agent Skills 规范](https://agentskills.io/specification)、[Context Engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)、[LangChain Retrieval](https://docs.langchain.com/oss/javascript/deepagents/retrieval)、[Contextual Retrieval](https://www.anthropic.com/engineering/contextual-retrieval)、[GraphRAG](https://microsoft.github.io/graphrag/)。

这些资料表明存在多种可组合的方案，不能据此认定行业已经统一采用某一种，也不能把厂商实验成绩转为 Aegis 的性能承诺。

## 4. 方案比较与选择理由

先比较知识进入模型的方式：

| 方式 | 优点 | 代价或限制 | 本项目选择 |
| --- | --- | --- | --- |
| 全部写入长 Prompt | 无需检索，少量固定规则容易实现 | 每个角色都携带无关资料，更新维护不方便 | 只放职责和必要约定，不放全部知识 |
| 固定两步 RAG：先检索，再回答 | 查询流程清楚，调用次数较容易预计 | 初始请求未必包含执行中才出现的线索 | 不作为唯一入口 |
| Skills＋按需文件阅读 | 方法与参考资料放在一起，便于复核与版本管理 | 简介写得不好可能漏加载；大量文件中查找资料仍需搜索 | 用于工作方法及配套资源 |
| Agentic RAG：Agent 自主查询 | 可以根据新结果多次查资料、改写查询或放弃无关内容 | 可能漏查或反复查，需要记录检索行为和限制预算 | 作为知识访问方式 |

再比较查询工具内部如何找资料：

| 方法 | 适用情况 | 本项目取舍 |
| --- | --- | --- |
| 文件目录、标题、精确关键词搜索 | 已知文件、工具名、错误码或路径 | 保留，用于直接定位；不要求所有阅读都先经过 BM25 |
| 标签＋BM25 | 资料包含明确技术术语，需要按相关程度排列候选片段 | 首期采用；标签可选，避免错误标签排除正确资料 |
| 向量语义检索 | 同义表达、跨语言问题或概念性查询较多 | 暂不引入；需选择 embedding 模型、维护向量索引并验证召回。向量索引也可本地运行，并非必须部署数据库服务 |
| BM25＋向量＋可选重排 | 同时需要技术词精确匹配和语义召回 | 作为升级候选，增加索引与运行成本，收益待测 |
| GraphRAG | 大量实体、关系和跨文档综合问题 | 首期不采用；黑板中的资产关系和任务依赖不等于 GraphRAG 知识图谱 |

**首期选择依据：**现阶段拟收集的是团队可维护的方法、工具说明、日志字段及报告参考，能保留明确标题和技术词；Pi 已提供 Skills 的组织与发现方式。采用本地检索可以避免新增 embedding 服务，先把角色协作、资料使用和证据核查做通。BM25 是适合这一资料形态的初始假设，不是已经通过实验选出的最佳算法。

**采用 ARTEX 的思路，不照抄其存储：**借鉴方法文件化、Agent 按需加载、摘要后再读详情；不为了复刻 `ILIKE` 查询而增加 PostgreSQL，也不把其过程搜索当成可直接复用的完整知识库。

## 5. Aegis 中怎样组织和调用

| 位置 | 内容 | 读取方式 |
| --- | --- | --- |
| `prompts/` | 角色职责、协作与输出约定 | 创建会话时加载相应模板 |
| `skills/` | 任务方法、适用条件及配套资源引用 | Pi 提供简介，Agent 按需读取正文和引用文件 |
| `knowledge/` | 原理、工具参考、日志字段、验证与报告资料 | Agent 调用搜索工具，或按已知路径读取 |
| 任务黑板与 `runs/` | 本次执行的状态、观察、候选结论和证据 | 通过任务查询与证据读取接口访问，不混进通用知识检索 |

知识检索拟提供 `search_knowledge(query, tags?, limit?)` 和 `read_knowledge(id, section?)`；名称是接口草案，尚未实现。搜索返回标题、片段、来源、版本与引用位置，不返回没有来源的合成答案。Skills 的文件读取可复用 Pi 的 `read` 工具并限制到允许目录；如果采用自定义工具集，则需保留兼容的读取能力，不能以为加载目录就自动拥有文件访问工具。

启动时更新的是本地索引，不是把全部正文发给模型。资料按 Markdown 标题分段，保留父标题和适用条件，短卡片可以整体索引。中文采用明确的分词策略，并保留英文工具名、参数与错误码；添加中英别名。不把简单按空格切词当成完整的中英文检索方案。

Agent 获得子任务后自主选择 Skill、工具和参考资料，不需每次查阅都由主 Agent 批准。检索无结果或不相关时，可以换查询、去掉标签、查看目录或报告缺少依据；不能因为候选片段排名第一就把它当作事实。Skill 中的方法也不是固定派发脚本，Agent 需要根据实际结果调整。

报告生成先从黑板读取本次证据，再加载报告模板；需要解释或建议时查知识库。通用资料只能辅助解释，不能代替本次任务证据。运行记录保存读取过的资料版本与检索结果编号，便于复核。

## 6. 如何判断需要升级

原型阶段从实际资料准备一小组人工标注查询，覆盖技术词、中英同义表达、没有答案和标签不匹配等情况。比较直接关键词搜索与 BM25 的前几条命中、无关片段、耗时和模型读取量；再检查 Agent 是否主动查到并正确使用资料。检索器命中与任务最终成功分别记录。

若主要失败来自同义或跨语言漏检，再试混合检索；若候选很多但排序不准，再评估重排。升级以同一语料和查询集上的改进为依据，不因“向量”或“GraphRAG”名称更新就直接增加依赖。当前只完成文档选型，没有给出实测优劣结论。
