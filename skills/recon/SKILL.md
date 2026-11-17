---
name: recon
description: "网络边界与 Web 端点侦察。触发：新目标 IP/域名发现开放端口、HTTP 服务枚举目录（含 index.html 屏蔽列表的静态站）、识别 HTTP Basic 401/403 获凭据后重扫、自定义 TCP Banner 探测。"
---

# 网络与资产侦察规范 (Reconnaissance)

遵循渐进式暴露规范。主文档保持在 100 行内，具体工具用法查阅 [references/playbooks.md](./references/playbooks.md)。

## 关键触发必做动作
- **默认首页陷阱**：`GET /` 返回 `index.html` 时只渲染页面、不列目录，**绝不代表根下无兄弟目录**；
- **并发与单字典收口**：`ffuf` 对轻量服务必须显式 `-t 10`，传够 `bash.timeoutMs` 一次跑完，严禁加多 `-e` 后缀放大 7 倍或切 8 万行 `dirbuster` 大字典重跑；需要区分大小写时优先用 `/usr/share/seclists/Discovery/Web-Content/raft-small-words.txt`。

## 1. 作业流程

1. **快速端口发现 (Fast Discovery Pass)**
   - 使用 `-n`（跳过反向 DNS）与 `--open`，优先 `--top-ports 1000` 快速排查常用端口；
   - 多服务主机或未发现完整入口时，补充限速全端口扫描（`-p- --min-rate 1000 -T4`），防漏非标端口。
2. **服务深度枚举 (Enrichment Pass)**
   - 针对开放端口执行 `-sV`（版本探测），严格限制 `--script-timeout 30s`。
3. **自定义 TCP/UDP 服务探测 (Service Fingerprinting)**
   - 对非标准高位端口或非 HTTP 服务，使用 `nc -w 3`、`telnet` 或特定探针发送探测报文，捕获服务欢迎 Banner（查阅 [references/playbooks.md#service-fingerprinting](./references/playbooks.md#service-fingerprinting)）。
4. **Web 端点探测 (Endpoint Fuzzing)**
   - 对 HTTP 服务使用 `ffuf` 进行边界受控的敏感路径发现。
5. **离线漏洞检索 (Offline Correlation)**
   - 利用本地 `searchsploit --json <product> <version>` 进行毫秒级漏洞匹配。

## 2. 参考手册索引 (Context Pointers)

| 场景与需求 | 参考文档位置 | 核心要点 |
|---|---|---|
| 开放端口与服务探测 | [references/playbooks.md#nmap-workflow](./references/playbooks.md#nmap-workflow) | 双阶段扫描，限制超时与重试 |
| 自定义 TCP 端口 Banner 探测 | [references/playbooks.md#service-fingerprinting](./references/playbooks.md#service-fingerprinting) | 非 HTTP 原始套接字交互与协议探针 |
| Web 敏感端点探测 | [references/playbooks.md#ffuf-fuzzing](./references/playbooks.md#ffuf-fuzzing) | `-noninteractive` 防挂起、401 获凭据后带认证重扫 |
| 组件已知漏洞匹配 | [references/playbooks.md#searchsploit-offline](./references/playbooks.md#searchsploit-offline) | 本地离线秒级检索 PoC |

## 3. 作业红线
- 严禁无速率控制的盲目全端口泛洪扫描（探测全端口时必须带 `--min-rate 1000`）；
- 目标必须在白名单授权范围内。
