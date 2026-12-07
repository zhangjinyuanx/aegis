---
name: web-inspect
description: "Web 线索推理、接口漏洞验证与静态资源挖掘。触发：首页 HTML/标题/注释/非模板文件名含语义词根需路径试探、多层静态目录索引、疑似 SQLi/IDOR/SSRF/路径穿越、下载大文件挂起、隐藏参数/Host 头投毒、Mongo/JSON NoSQL 注入。"
---

# Web 接口安全测试规范 (Web Inspect)

遵循渐进式暴露规范。主文档保持在 100 行内，具体漏洞测试模式查阅 [references/playbooks.md](./references/playbooks.md)。

## 关键触发必做动作
- **站点词根路径化（优先于大字典盲爆）**：提取首页标题、注释、隐藏标签与非模板静态文件名中的显著词根，**保留原大小写与原始拼写**，直接并行试探 `http://<HOST>/<Token>/` 与 `http://<HOST>/<Token>`；
- **多层静态索引**：遇 `Index of` 逐级深层单链目录，直接用 `wget -r -np -nH -l 10` 提取叶子文件。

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

| 场景与需求 | 参考文档位置 | 核心要点 |
|---|---|---|
| SQL 注入 | [references/playbooks.md#sqli-testing](./references/playbooks.md#sqli-testing) | 报错注入、布尔盲注、延时注入探测 |
| 越权访问 (IDOR) | [references/playbooks.md#idor-bola](./references/playbooks.md#idor-bola) | 去凭据重放与对象级访问控制校验 |
| 服务端请求伪造 (SSRF) | [references/playbooks.md#ssrf-testing](./references/playbooks.md#ssrf-testing) | 本地回环与内网元数据探测 |
| Apache 路径穿越 | [references/playbooks.md#apache-traversal](./references/playbooks.md#apache-traversal) | `%2e%2e` 编码绕过，必须带 `--path-as-is` |
| 隐藏头与编码隐写 | [references/playbooks.md#header-discovery](./references/playbooks.md#header-discovery) | Set-Cookie 隐藏路径挖掘与多层解码 |
| 站点命名与词根路径化 | [references/playbooks.md#site-clues](./references/playbooks.md#site-clues) | 标题/注释/非模板文件名保留原大小写转 HTTP 路径试探 |
| 深层静态目录递归探测 | [references/playbooks.md#recursive-index](./references/playbooks.md#recursive-index) | `wget -r -np` / Python BFS 穿透嵌套目录索引 |
| 大文件挂起与范围取证拉取 | [references/playbooks.md#file-retrieval](./references/playbooks.md#file-retrieval) | 异常挂起排查、Accept-Ranges 识别与单次全量拉取 |
| 客户端侧 (XSS/CSRF/CORS) | [references/playbooks.md#xss-csrf-cors](./references/playbooks.md#xss-csrf-cors) | 回显未编码判定、存储型二次读取、去 token 重放、Origin 反射 |
| NoSQL 注入 (Mongo) | [references/playbooks.md#nosql-injection](./references/playbooks.md#nosql-injection) | 运算符/括号注入、`$ne`/`$regex` 盲注、`$where` 判据 |
| 隐藏参数发现与参数污染 | [references/playbooks.md#param-discovery](./references/playbooks.md#param-discovery) | 参数名爆破、重复参数/数组/类型混淆、基线哈希复核 |
| Host 头与缓存投毒 | [references/playbooks.md#host-header-cache](./references/playbooks.md#host-header-cache) | Host/XFH 反射、密码重置投毒、`X-Cache` 判据与 cache-buster |
| 反弹 Shell 与通道建立 | [references/playbooks.md#reverse-shell](./references/playbooks.md#reverse-shell) | Bash/Python/nc 常用非交互反连规范 |
| 通道巩固与低延迟交互 | [references/playbooks.md#channel-consolidation](./references/playbooks.md#channel-consolidation) | RCE 成立后优先 SSH 公钥植入与直连切流 |

## 3. 作业红线
- 严格遵循最小权限与只读原则，严禁数据破坏或不可逆修改；
- 所有流量受白名单访问控制监督。
