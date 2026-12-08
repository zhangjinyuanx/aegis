# Aegis 实验靶场部署指南

> 本文档汇总本机实验所需的 **Nday 靶场（Vulhub / Docker）**、**0day 靶场（预留）** 与 **渗透测试靶场（VMware 虚拟机）** 部署及与 Kali (WSL2) 的网络打通方法。

---

## 一、Nday 漏洞挖掘靶场（Windows + Docker Desktop + Vulhub）

### 1. 基础环境准备（Windows 宿主机）
1. **安装 Docker Desktop**：保持默认 `Per-user installation (Recommended)` + `WSL 2` 后端安装并启动。
2. **配置代理（如拉取镜像慢）**：打开 Docker Desktop → `Settings` → `Resources` → `Proxies`，勾选手动代理并填入本地代理地址（如 `http://127.0.0.1:7897`）。
3. **拉取 Vulhub 配方库**（Windows PowerShell）：
   ```powershell
   git clone --depth 1 https://github.com/vulhub/vulhub.git
   cd vulhub
   ```

### 2. 选用靶场与一键启停命令

> 建议每次实验只启动当前测试的 1 个靶场，测完及时 `down` 掉重置环境，避免端口或状态互相干扰。

| 序号 | 靶场名称 | Vulhub 目录 | 漏洞类型 | 默认端口 | 启动命令（进入对应目录后执行） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | Grafana 路径穿越 | `grafana/CVE-2021-43798` | Web 任意文件读 | `3000` | `docker compose -f grafana/CVE-2021-43798/docker-compose.yml up -d` |
| **2** | GeoServer RCE *(备选：`thinkphp/5.0.23-rce`)* | `geoserver/CVE-2024-36401` | Web 中间件 RCE | `8080` | `docker compose -f geoserver/CVE-2024-36401/docker-compose.yml up -d` |
| **3** | Redis 未授权访问 | `redis/4-unacc` | 非 Web 服务未授权 | `6379` | `docker compose -f redis/4-unacc/docker-compose.yml up -d` |

- **查看运行状态**：`docker ps`
- **关闭并重置当前靶场**（在对应目录执行）：`docker compose down`
- **清理不再使用的镜像缓存**：`docker system prune`

### 3. Kali（WSL2）连接 Windows 靶场

在 WSL2 下的 Kali 中，不要直接把 `127.0.0.1` 喂给智能体，使用 Windows 宿主机在 WSL 网卡上的网关 IP：

```bash
# 1) 在 Kali 查 Windows 宿主机 IP（记为 <WIN_IP>）
ip route | awk '/default/ {print $3}'

# 2) 验证靶场连通性
curl -I -m 5 http://<WIN_IP>:3000/     # Grafana
curl -I -m 5 http://<WIN_IP>:8080/     # GeoServer / ThinkPHP
nc -zv -w 3 <WIN_IP> 6379              # Redis
```

若出现连接超时，多半为 Windows Defender 防火墙拦截了 WSL 入站，在 **Windows 管理员 PowerShell** 执行放行：
```powershell
New-NetFirewallRule -DisplayName "Allow WSL to Docker Labs" -InterfaceAlias "vEthernet (WSL*)" -Direction Inbound -Action Allow
```

---

## 二、0day 黑盒漏洞挖掘靶场（预留占位）

> 用于评测未公开场景下的黑盒漏洞挖掘（避免大模型训练语料背题争议），后续自建轻量未公开 Web 应用后在此补齐信息。

- **靶场定位**：自建未公开轻量 Web 应用（含 4～5 个真实常见漏洞 + 2 个做好参数校验的防误报假洞端点）
- **源码/部署目录**：`[待补充]`
- **启动命令**：`[待补充]`
- **访问地址与端口**：`http://<WIN_IP>:<PORT>`
- **预设漏洞核对清单**：`[待补充]`

---

## 三、渗透测试靶场（VMware NAT 虚拟机）

### 1. 靶场获取
- **夸克网盘分享（「渗透测试靶场」）**：
  - 链接：https://pan.quark.cn/s/fecc8fe93cc1
  - 口令：`/~1b023cq2a4~:/`

### 2. 部署与网络配置
1. 从网盘下载靶场文件并解压压缩包。
2. 使用 **VMware Workstation / Player** 打开解压后的虚拟机文件（`.vmx` 或导入 `.ova`）。
3. 进入虚拟机设置 → **网络适配器** → 选择 **NAT 模式（NAT）**，然后开机。

### 3. 获取靶机 IP 地址

以下两种方式任选其一：

- **方式 A：在 Windows 查看 VMware DHCP 租约记录**
  查看文件：`C:\ProgramData\VMware\vmnetdhcp.leases`（隐藏目录 `ProgramData`，可在文件末尾找到最新分配的 `lease <IP>` 条目）。
- **方式 B：在 Kali 中直接探测 VMware NAT 网段**
  ```bash
  # 若已知 VMware NAT 网段（如 192.168.98.0/24），直接扫描存活主机：
  nmap -sn 192.168.98.0/24
  ```
- 拿到靶机 IP 后，确认连通性（`ping -c 2 <TARGET_IP>` 或 `nmap -sV -p- <TARGET_IP>`）即可直接将目标交给 Aegis 开始渗透测试。

