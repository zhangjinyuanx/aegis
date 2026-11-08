---
name: aegis-doc-style
description: Aegis document writing and communication style guidelines. Enforces concise, vivid technical writing with standard engineering terminology and strictly forbids frontend/backend and corporate buzzwords.
---

When drafting, editing, or summarizing any documentation, reports, or explanations for the Aegis project:

1. **Be Concise and Vivid**: Use standard academic and engineering terminology. Explain the technical mechanics clearly with cause and effect.
2. **Avoid Corporate and Frontend/Backend Jargon**:
   - Never use "侧车" (Sidecar) -> use "辅助扩展" or "监控包装器" (tool wrapper / auxiliary extension).
   - Never use "模态框" (Modal) -> use "查看窗口" or "弹窗" (inspector window / popup).
   - Never use "单向数据流" / "双向绑定" -> use "黑板事件同步" (blackboard state synchronization).
   - Never use "闭环" / "赋能" / "抓手" -> use "自动化验证" / "完整跑通" / "核心手段".
   - Never use "心智模型" -> use "易用性" / "降低理解成本".
3. **Strict Truthfulness and Evidence Binding**:
   - Clearly separate Observations (O#), Hypotheses (H#), and Confirmed Findings (F#).
   - Every confirmed finding must cite disk evidence [E#] with relative path and SHA-256 hash.
   - If an issue is not confirmed or reproducible, keep it in the hypothesis section honestly.
4. **Refer to the full team standard**: See `文档/Aegis-文档写作与沟通风格规范.md`.

