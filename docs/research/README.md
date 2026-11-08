# 外部源码参考

2026-10-11 下载 ARTEX 用于静态架构阅读，未执行第三方程序。

- 原地址：https://github.com/Autumn-27/ARTEX，本次返回 404。
- 实际下载：https://github.com/dikoweii/AR-TEX。
- 本地源码目录未随仓库保留；源码引用指向下述固定提交的公开仓库。
- 固定阅读提交：`f66ac54fd6c6b0777faab217aa6083f83cfe29a8`。
- 版本依据：提交信息和 CHANGELOG 对应 0.3.7，无可验证的原 v0.3.7 标签。

阅读结果：[ARTEX 全局架构与源码索引](ARTEX-INDEX.md) · [文章梳理](ARTEX-article-architecture.md) · [源码核验与借鉴建议](ARTEX-source-architecture.md)。

2026-10-12 补充：[知识使用方案：ARTEX 核验与检索选型](knowledge-retrieval-selection.md)。比较 Skills、Agentic RAG、关键词、向量、混合检索及 GraphRAG，并说明 Aegis 的选择依据。

2026-10-12 补充：[Agent 框架选型](agent-framework-selection.md)。保留当时对 Pi SDK、DeepSeek Harness、LangGraph 与 Deep Agents 的比较及选型判断。

2026-10-18 复核：[Pi 社区扩展与 Harness 对比](pi-extensions-vs-harness.md)。具体比较 pi-messenger/Crew、pi-subagents 与本地 Harness Team，核对异步调度、审查、恢复和展示能力，给出最终采用 Pi SDK + pi-subagents 的依据及实现边界。

2026-10-18 源码验证：[框架源码与运行验证](framework-source-verification-20261018.md)。固定三份上游提交，验证 Pi 自建入口和角色工具/Skills，并检查 Harness SDK 与普通 subagent/Team 的角色配置差别；附复现脚本和结果。

2026-10-18 真实 API 验证：[DeepSeek 实测 Pi 多 Agent 原型](deepseek-framework-verification-20261018.md)。跑通真实工具取证、异步复核、假完成拦截、工具超时及子会话中断续接；发现结构化委派会关闭验收，以及父会话通知和工具列表的接入差异。

2026-10-18 Harness 对应实测：[Harness + DeepSeek 验证与比较](harness-framework-verification-20261018.md)。验证异步取证、原生任务板依赖、代码验收、工具取消、成员续接和正常关闭后的新进程恢复；保留框架能力、报告事实错误及其修正；最终选型为 Pi SDK + pi-subagents。

当前运行基础：[Pi SDK + pi-subagents 部署](../pi-deployment.md)。模型效果和总实现工时尚无严格对照结论。
