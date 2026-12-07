---
name: nmap-scan
description: "Nmap 端口与服务版本扫描"
---

# Nmap 端口与服务扫描

- **先快速发现再按需 `-sV`**：Pass 1 扫 Top 1000 不开 `-sV`；拿到全部开放端口后先用 `nc` 取原始 Banner，再仅对未明端口补 `-sV`。
- **防挂起与不漏高端口**：每条必带 `--host-timeout` / `--script-timeout`；多服务主机应补限速全端口 `-p-`。

```bash
# Pass 1：Top 1000 快速发现
nmap -sT -n -Pn --open --top-ports 1000 -T4 --max-retries 1 --host-timeout 90s <TARGET_IP> -oG - | awk '/Ports:/{print $0}'
# Pass 2：按需版本识别
nmap -sT -n -Pn -sV -p <PORTS> --host-timeout 120s --script-timeout 30s <TARGET_IP>
# 限速全端口补充
nmap -sT -n -Pn --open -p- --min-rate 1000 -T4 --host-timeout 180s <TARGET_IP>
```
- **判据**：输出明确开放端口及服务版本；若某端口 `-sV` 超过 15s 卡死，立即停用改 `nc` 直连。

