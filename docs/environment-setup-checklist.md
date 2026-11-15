# Aegis 运行环境、外部对标与依赖资源下载清单 (Environment Setup Checklist)

本文档面向需要在全新 Linux 环境（如 **VMware Workstation 中的 Kali Linux / Ubuntu 虚拟机** 或物理机）上部署 Aegis 的协作者与用户，列出系统运行、渗透工具链、安全字典、外部对标系统源码以及测试靶机的完整下载与准备清单。

---

## 一、 核心基础运行环境 (Runtime)

Aegis 基于 Node.js 与 Python 运行，推荐使用独立的虚拟环境或标准系统环境。

| 组件 | 推荐版本 | 下载/安装方式 | 用途说明 |
| :--- | :--- | :--- | :--- |
| **Node.js** | `>= 22.19.0` 或 `>= 24.0.0` | `curl -fsSL https://deb.nodesource.com/setup_24.x \| sudo -E bash - && sudo apt install -y nodejs` 或使用 `nvm` | Aegis 插件体系、Harness 调度引擎与测试套件运行主载体 |
| **Python** | `Python 3.10+` | `sudo apt install -y python3 python3-pip python3-venv` | 辅助脚本、二进制利用分析（pwntools）及加解密工具 |
| **Git** | 最新版本 | `sudo apt install -y git` | 代码拉取与版本控制 |
| **Sudo 免密** | NOPASSWD | `echo "$USER ALL=(ALL:ALL) NOPASSWD: ALL" \| sudo tee /etc/sudoers.d/agent-nopasswd && sudo chmod 0440 /etc/sudoers.d/agent-nopasswd` | **关键**：智能体在非交互环境下调用原始套接字与取证挂载工具时无法弹窗输密码 |

---

## 二、 渗透测试与安全工具链清单 (Security Toolchain)

Aegis 工兵在自主攻坚时，需要调用底层命令行工具取证。推荐在 **Kali Linux** 或 **Ubuntu** 下通过官方包管理器安装：

### 1. 核心网络侦察与 Web 渗透工具
```bash
sudo apt update && sudo apt install -y \
  nmap \
  masscan \
  ffuf \
  gobuster \
  dirb \
  nikto \
  sqlmap \
  curl \
  jq \
  netcat-traditional \
  whois \
  dnsutils
```

### 2. 漏洞库离线索引 (`searchsploit`)
在断网或无外网环境下，工兵通过本地漏洞库在 0.01 秒内精准检索 CVE 编号与 PoC：
- **Kali Linux 自带**：`sudo apt install -y exploitdb`
- **Ubuntu / Debian 手动克隆**：
  ```bash
  sudo git clone https://github.com/offensive-security/exploitdb.git /opt/exploitdb
  sudo ln -sf /opt/exploitdb/searchsploit /usr/local/bin/searchsploit
  ```

### 3. 取证分析、隐写与解密挂载工具
配合 `skills/forensics-stego/` 技能，用于分析内嵌隐藏加密卷（tcsteg / TrueCrypt / VeraCrypt）或复合文件：
```bash
sudo apt install -y \
  cryptsetup \
  tcplay \
  7zip \
  p7zip-full \
  binwalk \
  foremost \
  steghide \
  exiftool \
  python3-cryptography
```

### 4. 逆向与二进制栈溢出工具 (配合 `skills/binary-bof/`)
```bash
sudo apt install -y \
  gdb \
  ltrace \
  strace \
  checksec \
  radare2 \
  python3-pwntools
```

---

## 三、 常用字典与爆破词表 (Wordlists)

工兵进行目录探查、接口扫描与弱口令猜解时依赖标准字典：

| 字典库 | 获取方式 | 默认解压/存放路径 | 对应技能 |
| :--- | :--- | :--- | :--- |
| **SecLists** | `sudo apt install -y seclists` 或<br>`git clone --depth 1 https://github.com/danielmiessler/SecLists.git /usr/share/seclists` | `/usr/share/seclists/` | `web-inspect`, `api-recon` |
| **Dirb Common** | `sudo apt install -y dirb` | `/usr/share/wordlists/dirb/common.txt` | `web-inspect` |
| **Rockyou** | Kali 自带：`sudo gzip -d /usr/share/wordlists/rockyou.txt.gz` | `/usr/share/wordlists/rockyou.txt` | `recon`, `linux-privesc` |

---

## 四、 外部对标与参考开源系统源码 (References)

为研究业界前沿自主安全智能体架构，本仓库在 `references/` 目录下对标并归档了以下开源项目的架构实现：

| 项目名称 | 官方开源仓库地址 | 仓库本地路径 | 架构参考要点 |
| :--- | :--- | :--- | :--- |
| **ARTEX** | `https://github.com/mrd0x/ARTEX` | [`references/ARTEX/`](../references/ARTEX/) | PostgreSQL Task Schema、DSL 资产模型、因果拓扑推进与 Traffic 代理拦截 |
| **Strix** | `https://github.com/usestrix/strix` | [`references/strix/`](../references/strix/) | LLM 工具调用、环境容器沙箱隔离与漏洞交互验证 |
| **PentestGPT** | `https://github.com/GreyD13/PentestGPT` | [`references/PentestGPT/`](../references/PentestGPT/) | 三级引导式心智模型（Parsing / Reasoning / Generation）与子任务拆解 |
| **CyberStrike** | `https://github.com/CyberStrikeus/CyberStrike` | [`references/index.csv`](../references/index.csv)<br>[`references/提取结果.txt`](../references/提取结果.txt) | 超大规模 ATT&CK、CIS Benchmark 与安全技能体系索引 |

*注：`references/ARTEX/` 等核心源码已纳入版本库；大型原始抓取压缩包（137MB+）通过 `.gitignore` 排除，可通过索引直接查阅。*

---

## 五、 测试靶场与目标虚拟机 (Lab Targets)

在进行自动化渗透全流程演练前，需要准备目标靶场虚拟机：

### 1. 经典缓冲区溢出与 Web 综合靶机：Brainpan 2.0
- **官方下载源**：VulnHub ([https://www.vulnhub.com/entry/brainpan-2,56/](https://www.vulnhub.com/entry/brainpan-2,56/))
- **格式**：`.ova`（直接导入 VMware Workstation）
- **网络模式**：与 Aegis 攻击机挂载在**同一个 VMware 虚拟交换机（如 VMnet8）**
- **默认服务**：
  - 端口 `9999`：Brainpan 二进制溢出服务（Abyss）
  - 端口 `10000`：Web 登录验证与后台服务
- **静态 IP**：`192.168.98.131`（同网段通信无需配置路由网关）

### 2. 本地 Mock 靶场测试服务 (自带)
如果无需外部靶机、只想验证 Aegis 智能体决策与准入准出门禁：
```bash
# 直接运行端到端模拟测试（内置轻量 HTTP 靶场）
npm test
```

---

## 六、 部署核对速查表 (Quick Checklist)

- [ ] Linux 虚拟机/物理机准备就绪（推荐 VMware Workstation + Kali / Ubuntu）
- [ ] Node.js `>= 22` 与 `git` 安装完成
- [ ] 核心渗透工具包安装完成（`nmap`, `ffuf`, `searchsploit`, `binwalk` 等）
- [ ] `/etc/sudoers.d/agent-nopasswd` 免交互特权配置完成
- [ ] 字典库就位（`/usr/share/seclists` 或 `/usr/share/wordlists/dirb/common.txt`）
- [ ] 本仓库代码克隆完成并执行 `npm install`
- [ ] 运行 `npm test` 确认 **33 / 33 项门禁全部通过**
- [ ] 靶机就位并与攻击机处于同一 VMware 虚拟网络（确认 `ping` 与端口可达）
- [ ] 启动 Aegis 控制台：`npm start` 或 `npm run web`

