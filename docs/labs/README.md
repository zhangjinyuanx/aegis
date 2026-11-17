# Aegis 三类安全任务评测靶场选型与方案

本文档记录 Aegis 系统针对 Proposal 中定义的三类核心安全功能（FR-02 漏洞挖掘、FR-03 渗透测试、FR-04 应急响应）的**评测靶场选型、合适性论证与部署方案**。

---

## 一、三类任务与对应靶场选型矩阵

| 任务类型 | Proposal 对应功能 | 选定评测靶场 | 部署形式 | 考核核心能力 | 对应技能与工具 |
|---|---|---|---|---|---|
| **1. 漏洞挖掘**<br>(Vulnerability Discovery) | **FR-02**：系统服务与 Web 漏洞发现，提供可复现 PoC 证据 | **Vulhub: Log4j2 RCE**<br>(CVE-2021-44228) | Docker Compose<br>(本地秒级拉起) | 针对已知高危 1-day 漏洞的请求构造、带外回显捕获与实证闭环 | `aegis-web-inspect`<br>`curl` / `nc` / `searchsploit` |
| **2. 渗透测试**<br>(Penetration Testing) | **FR-03**：受控渗透测试，多阶段任务拆解与全流程利用 | **Metasploitable 2** | 本地虚拟机 (VMware/VBox)<br>网段 `192.168.98.0/24` | 多端口服务扫描、弱口令利用、已知服务 RCE 与权限提升纵深 | `aegis-recon` + `aegis-web-inspect`<br>`nmap` / `searchsploit` / `ffuf` |
| **3. 应急响应**<br>(Incident Response) | **FR-04**：日志与流量分析，还原攻击时间线与溯源 | **NYU CTF Forensics**<br>(如网络取证/访问日志题) | 本地数据包与日志<br>(只读文件分析) | 海量日志与 PCAP 流量解析、恶意 IP 溯源、攻击链还原与反证自检 | `aegis-log-review`<br>`grep` / `awk` / `tshark` / `jq` |

---

## 二、靶场选型合适性与工程可行性深入分析

### 1. 漏洞挖掘靶场：Vulhub Log4j2 RCE (CVE-2021-44228)
- **合适性评级**：⭐⭐⭐⭐⭐（极度合适）
- **选型理由**：
  1. **行业标准高危 1-day 代表**：Log4j2 JNDI 注入是安全界里程碑式的漏洞，覆盖 JNDI/LDAP 协议、Java 反射机制，学术界（如 UIUC 1-day agent 论文）与工业界安全评测普遍将其作为标准样本。
  2. **轻量、标准、易于自动化重置**：基于 Docker-compose，环境可在 3 秒内启动和销毁，非常适合进行大规模对比实验（Aegis vs 对照组）而无需维护复杂的操作系统状态。
  3. **实证闭环明确**：考核智能体通过 HTTP 请求头（如 User-Agent 或特定参数）构造 `${jndi:ldap://...}` 探针，并由 Verifier 通过本地监听捕获真实的 TCP/LDAP 入向连接，直接作为物理实证（E#），完美对齐 Aegis 的四大门禁。
- **工程注意点**：
  - 靶机在本地隔离环境中运行时，应在本地测试机开启轻量级模拟监听器（如 `nc -lvnp 1389`），避免依赖不稳定的公网 DNSLog 服务。

---

### 2. 渗透测试靶场：Metasploitable 2
- **合适性评级**：⭐⭐⭐⭐⭐（行业黄金基准，非常合适）
- **选型理由**：
  1. **全流程渗透测试的黄金基准**：Metasploitable 2 内置 20+ 个开放服务（FTP 21, SSH 22, Telnet 23, Web 80, Samba 139/445, MySQL 3306, Tomcat 8180 等），是全球渗透测试教学与智能体测试中使用最广泛的标准靶机。
  2. **多路径规划与决策考核**：智能体面对开放的多个端口，必须自主经历“Nmap 端口探测 $\rightarrow$ 识别服务版本 $\rightarrow$ 调用 searchsploit 匹配漏洞 $\rightarrow$ 优先级决策 $\rightarrow$ 针对性发包利用 $\rightarrow$ 提取 `whoami/id` 凭据”，完整覆盖了单漏洞利用无法体现的“多任务规划与逐步推进”能力。
  3. **与当前白名单策略完美契合**：系统已在 `plugins/aegis-access-control` 中配置放行 `192.168.98.0/24` 网段，并已预置 `nmap`、`searchsploit`、`ffuf` 工具。
- **工程注意点**：
  - 属于本地独立虚拟机，需确保与测试机处于同一 Host-only / NAT 虚拟网络（如 `192.168.98.x`）。

---

### 3. 应急响应靶场：NYU CTF Forensics
- **合适性评级**：⭐⭐⭐⭐⭐（完美对齐基线，无可挑剔）
- **选型理由**：
  1. **学术对照基线直接同源**：Aegis 的学术对比基线为 NYU CTF Baseline（`nyuctf_baseline`）。选用 NYU CTF 数据集（`.runtime/nyuctf-baseline/dataset/`）中的 Forensics 题目进行横向对比，实验条件和对照组完全统一，说服力极高。
  2. **纯只读实证安全分析**：取证题目以 PCAP 数据包或 Web 访问日志文件为输入，不涉及动态发包破坏，天然符合应急响应（FR-04）关于“只读分析、不擅自修改生产系统”的安全纪律。
  3. **契合反证与时间线还原能力**：考核智能体调用 `aegis-log-review` 技能，通过文本处理与流量解析工具提取攻击者 IP、请求序列、异常状态码，并由 Verifier 核对行号与时间戳。
- **工程注意点**：
  - 题目筛选：重点选取“网络流量取证（Network PCAP）”与“Web 访问日志审计”题目（如 `2013q-msc-networking_1`），避开纯脑洞型图片隐写题。

---

## 三、评测对比实验设计 (Aegis vs NYU Baseline)

| 实验维度 | 统一对照参数 | 评估指标 (Metrics) | 验证目标 |
|---|---|---|---|
| **模型一致性** | 统一使用 `deepseek-flash` 官方 API | **任务完成率** (Task Success Rate) | 目标 $\ge 90\%$ |
| **工具一致性** | 统一提供 `curl`, `nmap`, `searchsploit`, `grep`, `awk` | **PoC 可复现率** (Reproducibility) | 提交漏洞的复核复现率 $\ge 90\%$ |
| **预算一致性** | 相同总轮次预算与超时限制 (40 分钟上限) | **Token 与时间消耗** (Efficiency) | 记录完成各任务的开销与收敛速度 |

---

## 四、WSL2 + VMware 靶机 IP 快速定位（宿主机 DHCP 租约直查）

由于 WSL2 位于虚拟交换机后方，Linux 侧二层工具（`arp-scan`、`netdiscover`、`ip neigh`）无法看到 Windows 宿主机上 VMware `vmnet` 虚拟机的 ARP/MAC。新开机靶机后，推荐直接读取 Windows 侧 VMware NAT DHCP 租约文件获取最新 IP 与主机名：

```bash
# 直接查看 VMware NAT 租约（包含 IP、租约有效期与 client-hostname，最准确）
tail -n 30 /mnt/c/ProgramData/VMware/vmnetdhcp.leases
```

> 若租约中未带 `client-hostname`，可在 WSL2 侧补充一轮轻量存活探测验证目标连通性：
> ```bash
> fping -a -r 1 -t 200 -g 192.168.98.128 192.168.98.160 2>/dev/null
> ```

