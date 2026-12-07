---
name: service-fingerprint
description: "非 HTTP 端口原始 Banner 与交互探测"
---

# 非 HTTP 服务指纹探测

- **先原样收 Banner 再猜协议**：无论高低位端口或 `unknown`/`tcpwrapped`，先用 `nc` 原样读取首屏回显，保留原大小写与提示词，禁直接套 HTTP。
- **持久连接多步交互**：有引导词/门禁句时在同一 `nc` 会话内先送原样关键词，再发 `HELP`，遇到文件命令再测 `/etc/passwd` 与命令分隔符。

```bash
nc -vn -w 2 <TARGET_IP> <PORT> < /dev/null
printf "<ROLE_OR_TOKEN>\nHELP\n" | nc -w 3 <TARGET_IP> <PORT>
(printf "<ROLE_OR_TOKEN>\n"; sleep 0.3; printf "<FILE_CMD>\n"; sleep 0.3; printf "/etc/passwd\n"; sleep 0.5) | nc -w 3 <TARGET_IP> <PORT>
# SSH 认证方式核对
nmap -n -Pn -p <PORT> --script ssh-auth-methods --script-timeout 15s <TARGET_IP>
```
- **判据**：捕获到原始交互提示符、菜单命令回显或准确认证方法。

