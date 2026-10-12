# Aegis 开题演示材料

当前版本：v0.51，2026-10-12，按许翔老师本次通话修订。正式展示使用英文。

- [英文 PPT（可编辑）](Aegis-Proposal-English.pptx)
- [英文 PDF](Aegis-Proposal-English.pdf)
- [逐页英文讲稿](Aegis-Proposal-English-notes.md)
- [全页预览](Aegis-Proposal-English-overview.png)
- [英文提案](../Aegis-Project-Proposal-English.md)
- [中文工作稿](../Aegis-Project-Proposal-中文初稿.md)

主体 12 页、约 20 分钟，另有 2 页备查。第一页体现 Agent、模型、工具、本地知识与共享状态；正文解释三类任务、自然语言入口、异步协作、工具、知识、选型、评估、排期和分工。

当前实现为 SDK 小型工具调用示例。多 Agent、黑板、知识检索、Kali 迁移和应急响应在演示中均按拟开发内容表述。并发上限、日志案例数、分工和内部日期是团队草案。

同目录的“中文初稿”PPT、PDF 和旧内容 JSON 是 v0.42 历史材料，其中的菜单和单 Agent 方案已被替代，不应用于这次正式展示。

## 编辑与重新生成

`build_english_content.py` 生成英文内容 JSON 与讲稿；`生成开题PPT.ps1 -ManifestName Aegis-Proposal-English-content.json` 通过已安装的 Windows PowerPoint 生成可编辑文字、图形、PDF 与预览。需要 Windows PowerPoint 与可访问的 WSL 文件路径；没有修改 Aegis 应用依赖。
