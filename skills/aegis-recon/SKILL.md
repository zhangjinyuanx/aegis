---
name: aegis-recon
description: 网络资产发现、开放端口探测与服务指纹识别。当需要对目标 IP 或域名进行端口扫描、服务探测或目录探测时调用。
---

# 网络与资产侦察规范 (Reconnaissance)

遵循渐进式暴露规范。主文档保持在 100 行内，具体工具用法查阅 [references/playbooks.md](./references/playbooks.md)。

## 1. 作业流程

1. **快速端口发现 (Fast Discovery Pass)**
   - 使用 `-n`（跳过反向 DNS）与 `--open`，优先使用 `--top-ports 1000` 快速排查常用业务与服务端口；
   - 若未发现关键业务或目标为离散非标端口服务，可使用带限速的全端口扫描（`-p- --min-rate 1000 -T4`）。
2. **服务深度枚举 (Enrichment Pass)**
   - 针对开放端口执行 `-sV`（版本探测），严格限制 `--script-timeout 30s`。
3. **Web 端点探测 (Endpoint Fuzzing)**
   - 对 HTTP 服务使用 `ffuf` 进行边界受控的敏感路径发现。
4. **离线漏洞检索 (Offline Correlation)**
   - 利用本地 `searchsploit --json <product> <version>` 进行毫秒级漏洞匹配。

## 2. 参考手册索引 (Context Pointers)

| 场景与需求 | 参考文档位置 | 核心要点 |
|---|---|---|
| 开放端口与服务探测 | [references/playbooks.md#nmap-workflow](./references/playbooks.md#nmap-workflow) | 双阶段扫描，限制超时与重试 |
| Web 敏感端点探测 | [references/playbooks.md#ffuf-fuzzing](./references/playbooks.md#ffuf-fuzzing) | 过滤 404 伪响应，控制并发速率 |
| 组件已知漏洞匹配 | [references/playbooks.md#searchsploit-offline](./references/playbooks.md#searchsploit-offline) | 本地离线秒级检索 PoC |

## 3. 作业红线
- 严禁无速率控制的盲目全端口泛洪扫描（探测全端口时必须带 `--min-rate 1000`）；
- 目标必须在白名单授权范围内。
