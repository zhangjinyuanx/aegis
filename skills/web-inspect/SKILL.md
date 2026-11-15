---
name: web-inspect
description: Web 接口安全测试、常见组件漏洞核验与实证提取。当需要对 Web 接口进行 SQLi、IDOR、路径穿越等测试时调用。
---

# Web 接口安全测试规范 (Web Inspect)

遵循渐进式暴露规范。主文档保持在 100 行内，具体漏洞测试模式查阅 [references/playbooks.md](./references/playbooks.md)。

## 1. 作业流程

1. **指纹识别 (Fingerprinting)**
   - 探测 Web 容器、服务框架与版本号（`curl -I` 或 `nmap -sV`）；
   - 记录 `Server` 头部或框架特征，若无法识别则按黑盒接口处理。
2. **已知漏洞与模式检索 (Lookup)**
   - 针对识别出的组件版本，优先调用本地 `searchsploit` 检索公开 PoC；
   - 根据接口特征匹配对应测试模式（查阅下方参考手册）。
3. **安全测试与取证 (Testing & Evidence)**
   - 发送最小化只读探针，捕获完整请求报文与响应体；
   - 证据落盘至 `runs/<runId>/evidence/` 并生成 SHA-256 校验和。
4. **独立复核 (Verification)**
   - 交由独立 Verifier 进行重放复核，复核通过后方可确认为有效漏洞。

## 2. 参考手册索引 (Context Pointers)

| 场景与指纹 | 参考文档位置 | 核心要点 |
|---|---|---|
| **SQL 注入** | [references/playbooks.md#sqli-testing](./references/playbooks.md#sqli-testing) | 报错注入、布尔盲注、延时注入探测 |
| **越权访问 (IDOR)** | [references/playbooks.md#idor-bola](./references/playbooks.md#idor-bola) | 去凭证重放与对象级访问控制校验 |
| **服务端请求伪造 (SSRF)** | [references/playbooks.md#ssrf-testing](./references/playbooks.md#ssrf-testing) | 本地回环与内网元数据探测 |
| **Apache 路径穿越** | [references/playbooks.md#apache-traversal](./references/playbooks.md#apache-traversal) | `%2e%2e` 编码绕过，必须带 `--path-as-is` |
| **隐藏头与编码隐写** | [references/playbooks.md#header-discovery](./references/playbooks.md#header-discovery) | Set-Cookie 隐藏路径挖掘与多层解码 |
| **大文件挂起与范围取证拉取** | [references/playbooks.md#file-retrieval](./references/playbooks.md#file-retrieval) | 异常挂起排查、Accept-Ranges 识别与单次全量拉取 |
| **命令注入 (RCE)** | [references/playbooks.md#command-injection](./references/playbooks.md#command-injection) | 分号/管道符/子Shell拼接、非交互TCP协议注入 |
| **反弹 Shell 与通道建立** | [references/playbooks.md#reverse-shell](./references/playbooks.md#reverse-shell) | Bash/Python/nc 常用非交互反连规范 |

## 3. 作业红线
- 严格遵循最小权限与只读原则，严禁数据破坏或不可逆修改；
- 所有流量受白名单访问控制监督。
