---
name: aegis-web-inspect
description: Web 接口安全探测、越权漏洞验证与证据原件提取规范。
---

# Aegis Web 接口安全审计与漏洞验证规范

## 核心原则
1. **最小权限原则**：严格在授权范围与白名单监管下执行命令与 HTTP 探测，严禁向未授权外部网络发送请求。
2. **证据闭环原则**：所有安全断言必须绑定带 SHA-256 磁盘原件的 [E#] 编号。
3. **独立重放复核**：由独立 Verifier 重放请求，比对响应报文结构与哈希，确保漏洞实证闭环。

## 战术参考手册 (Playbooks)
- 历史演练沉淀的通用 Web API 漏洞探测与验证战术，请查阅 [references/playbooks.md](./references/playbooks.md)。

