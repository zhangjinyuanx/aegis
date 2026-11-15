# Aegis: A General-Purpose Autonomous Cybersecurity Agent

面向漏洞挖掘、渗透测试与应急响应分析的多智能体安全协同系统，全面基于 **DeepSeek Harness (`@deepseek-ai/dsh`) 原生插件化体系** 构建。

> 🧭 **全局架构与文件导航索引**：快速查找任何文件、提示词、策略或工具，请直接查阅 [**INDEX.md (AI 任务意图与文件索引)**](INDEX.md) 与 [**AGENTS.md (团队协作约定)**](AGENTS.md)。

---

## 核心设计与插件化架构（`plugins/`）

Aegis 的核心业务逻辑拆分为四个完全解耦、自带独立界面/插槽、支持热插拔的 DeepSeek Harness 原生插件：

1. **双阶段门禁与拓扑调度插件**（[`@aegis/dsh-plugin-orchestrator`](plugins/aegis-orchestrator/)）：
   - **动态任务拓扑循环**：复用 Harness 原生 `ctx.agentTeams`（`createTask` / `spawnTeammate`），通过底层 SQLite 双图引擎（`graph.db`）实现因果依赖级联解算与任务状态机流转；
   - **双阶段门禁保护**：提案准入门禁（`verifyAdmission` 前置校验）与带证据 `[E#]` 准出验收门禁（`verifyAcceptance`）；
   - **角色提示词核心**：内置通用攻坚工兵 [Worker](plugins/aegis-orchestrator/prompts/roles/worker.md)（融入穷尽测试心法与 observed/inferred 证据分层）、独立实证复核员 [Verifier](plugins/aegis-orchestrator/prompts/roles/verifier.md) 与规划大脑 [Lead](plugins/aegis-orchestrator/prompts/lead.md)。
2. **通用命令与参数二级白名单访问控制插件**（[`@aegis/dsh-plugin-access-control`](plugins/aegis-access-control/)）：
   - **当前状态（默认停用/旁路放行）**：靶场与黑盒测试环境中默认处于 `enabled: false` 停用状态，避免误拦截复杂的渗透探测指令与利用代码；用户可在 Web 控制台右下角随时一键开启；
   - **第一级（命令白名单）**：精准控制工具与实用命令的放行状态（如 `curl`、`nmap`、`grep`、`searchsploit` 等）；
   - **第二级（按工具开启的参数/目标白名单）**：对高危网络发包工具开启 `argWhitelistEnabled`，限定只允许探测已授权的目标靶场网段与本地地址；
   - **防 AI 自篡改保护（Anti-Self-Tampering）**：锁死对配置文件、插件源码与授权接口的写入或篡改；
   - **自带独立图形界面**（[`client.js`](plugins/aegis-access-control/client.js)）：在 Harness 右下角与会话顶栏注入独立的「🔒 命令与参数访问控制」管理弹窗。
3. **演练经验提炼与自进化插件**（[`@aegis/dsh-plugin-distill`](plugins/aegis-distill/)）：
   - **事件驱动自进化**：演练完成时自动触发，基于 ExpeL 规则状态机（ADD/AGREE/EDIT）从真实交付报告中提炼高可信 PoC 与验证判据（Oracle）；
   - **反哺技能库**：提炼的战术经验自动合入系统技能库（`skills/*/references/playbooks.md`）。
4. **网页端 Aegis 安全协同控制台插件**（[`@aegis/dsh-plugin-console`](plugins/aegis-console/)）：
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

* **推荐系统：Kali Linux（原生物理机或 Windows WSL2）**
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

* **WSL2 本地虚拟靶场（VMware VMnet8）网络适配操作**：
  若在 Windows 11 WSL2 镜像模式下测试本地 VMware 虚拟机（如 `192.168.98.0/24`），请按以下操作步骤配置开机自启与连通：
  
  1. **配置 WSL 开机启动挂钩**：
     在 WSL 终端中编辑 `/etc/wsl.conf`（需 root 权限），追加以下内容：
     ```ini
     [boot]
     systemd=true
     command="ip link set dev eth3 up && ip addr replace 192.168.98.50/24 dev eth3"
     ```
  2. **重启 WSL 使配置生效**：
     在 Windows PowerShell 中执行彻底关机命令，再重新打开 WSL 终端：
     ```powershell
     wsl --shutdown
     ```
  3. **Windows 代理客户端守则**：
     Windows 代理软件（如 Clash Verge）使用常规「系统代理」模式即可，避免开启「全局虚拟网卡模式 (TUN)」，以防止 65535 端口虚假应答。
  4. **运行期掉线一键拉活（含持续心跳）**：
     若链路意外掉线或需要防止 Windows 虚拟交换机闲置超时断开，直接运行：
     ```bash
     bash scripts/enable-vmnet.sh &
     ```
  5. **验证连通性**：
     ```bash
     nc -zv -w 1 192.168.98.131 9999 10000
     ```
  6. **架构设计与命令速查**：
     - 底层网络拓扑与抗抖动分析详见设计文档 [docs/designs/18-WSL2与VMware虚拟靶场网络通信实施方案.md](docs/designs/18-WSL2与VMware虚拟靶场网络通信实施方案.md)；
     - 完整网卡状态检查、开关控制与抓包测试命令详见速查手册 [docs/network-commands.md](docs/network-commands.md)。

---

## 项目结构与文档索引

```text
├── plugins/               # DeepSeek Harness 4 大原生核心插件
│   ├── aegis-gates/       # 拓扑调度、双阶段门禁、核心角色提示词与工具处理
│   ├── aegis-access-control/ # 二级白名单访问控制与防自篡改防护
│   ├── aegis-distill/     # ExpeL 经验提炼与自进化插件
│   └── aegis-console/     # Harness 网页端独立控制台插槽
├── src/                   # 底层共享核心库 (SQLite 双图、状态机、门禁算法、报告生成)
├── skills/                # 战术技能库 (Web 渗透、网络侦察、日志审计、API 侦察)
├── config/                # 运行配置 (Harness profiles 补丁与靶场配置)
├── scripts/               # 启动脚本 (dsh.sh, aegis.sh, harness-setup.mjs)
├── tests/                 # 自动化测试套件 (端到端工作流、双图、访问控制、自进化)
├── runs/                  # 演练输出 (落盘证据原件 [E#]、黑板态势与安全报告)
└── docs/                  # 调研报告、演练日志与历史实现归档
    └── legacy/pi/         # 早期 Pi SDK 独立控制台实现归档
```

- [**INDEX.md — AI 任务意图与文件索引**](INDEX.md)
- [**AGENTS.md — 团队协作与 AI 操作约定**](AGENTS.md)
- [简要用户使用手册](docs/user-guide.md)
- [Harness 部署指引](docs/harness-deployment.md)
- [ARTEX 源码架构核验与借鉴建议](docs/research/ARTEX-source-architecture.md)
- [Pi 历史实现归档说明](docs/legacy/pi/README.md)
