---
name: log-review
description: "基于证据黑板的入侵日志审计与流量重构。触发：任务明确指定审计主机/Web 日志目录（Nginx/Apache/Syslog）或排查攻击时间线与失陷凭据。"
---

# 入侵日志审计规范 (Log Review)

遵循渐进式暴露规范。主文档保持在 100 行内，具体分析模式查阅 [references/playbooks.md](./references/playbooks.md)。

## 关键触发必做动作
- **先定时间窗与格式**：确认日志类型（Nginx/Apache/Syslog）与时间跨度，统一时区；
- **区分尝试与成功**：401/403 是尝试，`200` + 敏感路径 + 异常响应大小才是候选成功；
- **按源聚合**：以源 IP/UA/路径为键还原时间线，避免逐行阅读；
- **结论分级**：`confirmed` / `ruled_out` / `open_proof_gap` 三选一，不得含糊。

## 1. 作业流程

1. **日志文件定位 (Log Discovery)**
   - 确认审计目录下日志文件格式（Nginx、Apache、Syslog）及时间跨度。
2. **区分攻击尝试与真实沦陷 (Distinguish Attempts vs Breaches)**
   - HTTP 401/403 记录为常规告警；
   - 重点筛选状态码为 `HTTP 200` 且包含敏感路径请求的记录。
3. **时序轨迹还原 (Timeline Reconstruction)**
   - 按时间戳先后聚合攻击源、请求路径、User-Agent 与响应特征，建立完整轨迹。

## 2. 参考手册索引 (Context Pointers)

| 场景与需求 | 参考文档位置 | 核心要点 |
|---|---|---|
| API 未授权遍历轨迹提取 | [references/playbooks.md#unauthorized-traversal](./references/playbooks.md#unauthorized-traversal) | 提取连续数字/字典序请求，确认未鉴权 200 状态 |
| 反证自检与候选关闭 | [references/playbooks.md#counterevidence](./references/playbooks.md#counterevidence) | 严格划分 confirmed、ruled_out 与 open_proof_gap |

## 3. 作业红线
- 导出证据时必须擦除真实密码与 Token 等凭据；
- 未经实证不得将 open_proof_gap 标为 safe。
