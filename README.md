# Aegis: A General-Purpose Autonomous Cybersecurity Agent

面向漏洞挖掘、渗透测试与应急响应分析的多智能体安全协同系统，全面基于 **DeepSeek Harness (`@deepseek-ai/dsh`) 原生插件化体系** 构建。

> 🧭 **全局架构与文件导航索引**：快速查找任何文件、提示词、策略或工具，请直接查阅 [**INDEX.md (AI 任务意图与文件索引)**](INDEX.md) 与 [**GEMINI.md (团队协作约定)**](GEMINI.md)。

---

## 核心设计与插件化架构（`plugins/`）

Aegis 的核心业务逻辑拆分为两个完全解耦、支持热插拔的 DeepSeek Harness 原生插件：

1. **双阶段门禁与拓扑调度插件**（[`@aegis/dsh-plugin-orchestrator`](plugins/aegis-orchestrator/)）：
   - **动态任务拓扑循环**：复用 Harness 原生 `ctx.agentTeams`（`createTask` / `spawnTeammate`），通过底层 SQLite 双图引擎（`graph.db`）实现因果依赖级联解算与任务状态机流转；
   - **双阶段门禁保护**：提案准入门禁（`verifyAdmission` 前置校验）与带证据 `[E#]` 准出验收门禁（`verifyAcceptance`）；
   - **角色提示词核心**：内置通用攻坚工兵 [Worker](plugins/aegis-orchestrator/prompts/roles/worker.md)（融入穷尽测试心法与 observed/inferred 证据分层）与规划大脑 [Lead](plugins/aegis-orchestrator/prompts/lead.md)。
2. **网页端 Aegis 安全协同控制台插件**（[`@aegis/dsh-plugin-console`](plugins/aegis-console/)）：
   - 在原生 Harness Web / Desktop 界面中嵌入「🛡️ Aegis 安全控制台」（包含任务阶段看板、证据黑板态势、实证原件检视与终审安全评估报告）。

---

## 快速上手与常用命令

Aegis 自带自包含的 Linux Node.js 运行环境与安装包装器：

```bash
# 1. 运行核心自动化测试套件 (10 项全部通过)
npm test

# 2. 一键启动 DeepSeek Harness 网页图形界面 (默认监听 3080 端口)
npm start
# 或使用：
npm run web

# 3. 启动 Headless 自动化测试流水线 (命令行批处理)
npm run harness:cli
```

---

## 运行环境与安全工具链

Aegis 专为自主渗透与实战取证设计，推荐配合底层安全工具链执行网络侦察、隐写解密与本地 CVE 情报比对：

* **智能体免交互特权执行配置（Sudo 免密 / NOPASSWD — 强烈推荐）**：
  由于 Agent 在后台自主执行安全工具（如 `cryptsetup` 挂载隐藏卷、`nmap -sS` 原始套接字探测、`tcplay`、`losetup` 等）时无法交互式输入密码，必须配置 `sudo` 免密，避免非交互命令超时阻塞：
  ```bash
  echo "$USER ALL=(ALL:ALL) NOPASSWD: ALL" | sudo tee /etc/sudoers.d/agent-nopasswd && sudo chmod 0440 /etc/sudoers.d/agent-nopasswd
  ```

* **推荐系统与开发方式：Windows WSL2（Kali Linux）+ VS Code（Remote - WSL）**
  - **WSL 网络模式**：建议选择 **NAT** 模式（与 Windows Docker Desktop 靶场互通顺畅，访问宿主机靶场通过 `ip route | awk '/default/ {print $3}'` 获取网关 IP）。
  - **终端代理（按需）**：若拉取依赖或访问外部服务需走代理，在 WSL 终端配置 `http_proxy` / `https_proxy` 即可（`scripts/runtime.sh` 已默认启用 `NODE_USE_ENV_PROXY=1`，Node 与 DSH 会自动复用终端代理）。
  - **IDE 协同**：推荐在 VS Code 中配合 Remote-WSL 开发，并安装 **DeepSeek Harness（DSH）插件**辅助编码与安全测试排错（涉及网络安全/漏洞分析场景时，Codex / ChatGPT 类插件容易触发安全拦截而不可用）；也可直接通过 `npm start` 启动本地 Web UI。
  ```bash
  sudo apt update && sudo apt install -y \
    exploitdb nmap sqlmap ffuf nikto jq netcat-traditional \
    cryptsetup tcplay 7zip binwalk foremost steghide python3-cryptography
  ```
  安装后：
  1. Worker 智能体在侦察到组件版本时，可调用本地 `searchsploit <product> <version> --json` 在 0.01 秒内离线检索精准 CVE 编号与发包 PoC；
  2. 遇到内嵌隐藏加密卷（tcsteg / TrueCrypt / VeraCrypt）或复合文件时，可配合 `aegis-forensics-stego` 技能自动调用 `cryptsetup`/`tcplay`/`7z` 自动挂载提取。

* **其他 Linux 发行版（如 Ubuntu / Debian）兼容说明**：
  `nmap`、`sqlmap`、`nikto`、`jq` 可通过 `sudo apt install` 直接安装；`searchsploit` 可直接通过 Offensive Security 官方 Git 仓库软链引入：
  ```bash
  sudo git clone https://github.com/offensive-security/exploitdb.git /opt/exploitdb
  sudo ln -sf /opt/exploitdb/searchsploit /usr/local/bin/searchsploit
  ```

* **完整下载与依赖资源清单（Checklist）**：
  全新环境搭建、渗透工具包安装、外部对标仓库（ARTEX / Strix 等）下载与字典库准备，详见完整清单文档：[docs/environment-setup-checklist.md](docs/environment-setup-checklist.md)。
* **实验靶场部署（Nday / 0day / 渗透测试）**：
  Windows Docker Desktop（Vulhub Nday 靶场）、0day 黑盒靶场（CloudDesk）及 VMware NAT 渗透测试靶机部署与 WSL2 网络打通方法，详见：[docs/target-lab-deployment.md](docs/target-lab-deployment.md)。
* **消融测试方法与实验结果归档**：
  三组递进消融（`vanilla` / `aegis` / `full`）启动方式、统一口径耗时/Token 统计与结果归档，详见：[experiments/README.md](experiments/README.md)。

---

## 项目结构与文档索引

```text
├── plugins/               # DeepSeek Harness 2 大原生核心插件
│   ├── aegis-orchestrator/ # 拓扑调度、双阶段门禁、核心角色提示词、内置脚本与工具处理
│   └── aegis-console/     # Harness 网页端独立控制台插槽
├── src/                   # 底层共享核心库 (SQLite 双图、状态机、门禁算法、报告生成)
├── skills/                # 战术技能库 (Web 渗透、网络侦察、日志审计、API 侦察)
├── config/                # 运行配置 (Harness profiles 补丁与靶场配置)
├── scripts/               # 启动脚本 (dsh.sh, aegis.sh, harness-setup.mjs)
├── tests/                 # 自动化测试套件 (端到端工作流、双图、访问控制、自进化)
├── runs/                  # 演练输出 (落盘证据原件 [E#]、黑板态势与安全报告)
├── experiments/           # 消融测试方法指南与对比实验结果归档
└── docs/                  # 调研报告、演练日志与历史实现归档
    └── legacy/pi/         # 早期 Pi SDK 独立控制台实现归档
```

- [**INDEX.md — AI 任务意图与文件索引**](INDEX.md)
- [**GEMINI.md — 团队协作与 AI 操作约定**](GEMINI.md)
- [简要用户使用手册](docs/user-guide.md)
- [Harness 部署指引](docs/harness-deployment.md)
- [实验靶场部署指南（Nday / 0day / 渗透测试）](docs/target-lab-deployment.md)
- [消融测试方法与实验结果归档（`experiments/`）](experiments/README.md)
- [ARTEX 源码架构核验与借鉴建议](docs/research/ARTEX-source-architecture.md)
- [Pi 历史实现归档说明](docs/legacy/pi/README.md)
