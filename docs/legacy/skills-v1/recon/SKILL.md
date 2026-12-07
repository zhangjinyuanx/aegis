---
name: recon
description: "网络边界与 Web 端点侦察。触发：新目标 IP/域名发现开放端口、HTTP 服务枚举目录（含 index.html 屏蔽列表的静态站）、识别 HTTP Basic 401/403 认证面、自定义 TCP Banner 探测、源码/备份/VCS 泄露（.git/.bak/.DS_Store）。"
---

# 网络与资产侦察规范 (Reconnaissance)

遵循渐进式暴露规范。主文档保持在 100 行内，具体工具用法查阅 [references/playbooks.md](./references/playbooks.md)。

## 关键触发必做动作
- **默认首页陷阱**：`GET /` 返回 `index.html` 时只渲染页面、不列目录，**绝不代表根下无兄弟目录**；
- **并发与单字典收口**：`ffuf` 对轻量服务必须显式 `-t 10`，传够 `bash.timeoutMs` 一次跑完；**用 `/usr/share/seclists/Discovery/Web-Content/raft-small-words.txt`（4.3 万词）时严禁再叠 `-e` 扩展名，确需 `-e` 探测少量后缀只配 `common.txt` 级小字典**（单轮控制在分钟级，禁切 8 万行 `dirbuster` 大字典重跑）；目录枚举拿到非 404 清单即退出。

## 1. 作业流程

1. **快速端口发现 (Fast Discovery Pass)**
   - 使用 `-n`（跳过反向 DNS）与 `--open`，优先 `--top-ports 1000` 快速排查常用端口（不开 `-sV`/`-sC`）；
   - 多服务主机或未发现完整入口时，补充限速全端口扫描（`-p- --min-rate 1000 -T4`），防漏非标端口。
2. **原始回显与 Banner 抓取 (Banner-First Pass，必须先于 `-sV`)**
   - 对**所有新发现的开放 TCP 端口（无论高低位）**，先单独用 `nc -vn -w 2 <IP> <PORT> < /dev/null`（已确认为 HTTP 可用 `curl -sI -m 5`）无扰动读取首包回显与 Banner，避免先发协议探针打死脆弱单线程服务（查阅 [references/playbooks.md#service-fingerprinting](./references/playbooks.md#service-fingerprinting)）。
3. **按需服务版本补充 (`-sV`，仅在拿到原始回显之后)**
   - 拿到原始 Banner 后若仍缺少标准服务/组件版本号（且非脆弱自定义交互端口），按需补跑单端口 `nmap -sV --script-timeout 30s` 提取版本并登记至 `aegis_record_asset`；**严禁在未先 `nc` 取回显前直接跑 `nmap -sV`，更严禁将 `nc` 拼在 `nmap -sV` 之后执行**。
4. **Web 端点探测 (Endpoint Fuzzing)**
   - 对 HTTP 服务使用 `ffuf` 进行边界受控的敏感路径发现。

## 2. 参考手册索引 (Context Pointers)

| 场景与需求 | 参考文档位置 | 核心要点 |
|---|---|---|
| 开放端口与服务探测 | [references/playbooks.md#nmap-workflow](./references/playbooks.md#nmap-workflow) | 双阶段扫描，限制超时与重试 |
| 自定义 TCP 端口 Banner 探测 | [references/playbooks.md#service-fingerprinting](./references/playbooks.md#service-fingerprinting) | 非 HTTP 原始套接字交互与协议探针 |
| Web 敏感端点探测 | [references/playbooks.md#ffuf-fuzzing](./references/playbooks.md#ffuf-fuzzing) | `-noninteractive` 防挂起、401 获凭据后带认证重扫 |
| 源码/备份/VCS 泄露 | [references/playbooks.md#source-disclosure](./references/playbooks.md#source-disclosure) | `.git`/`.svn`/`.DS_Store`、备份扩展名、仓库历史检索 |
| 虚拟主机/子域/DNS 线索 | [references/playbooks.md#vhost-dns-enum](./references/playbooks.md#vhost-dns-enum) | Host 头基线比对、TLS SAN、响应头泄露、区传送 |

## 3. 作业红线
- 严禁无速率控制的盲目全端口泛洪扫描（探测全端口时必须带 `--min-rate 1000`）；
- 严禁无超时运行沉重 `nmap -sC`；TCP 与 UDP 严禁混扫；
- **脆弱端口漂移不可直接判假阳性**：首轮出现过的开放端口在后续 `-sV`/复扫突变 `closed`/`refused` 时，须按单线程服务被打死或短时重启处理，隔离做低频重连与原样 Banner 复核；
- 目标必须在白名单授权范围内。
