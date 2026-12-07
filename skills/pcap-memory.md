---
name: pcap-memory
description: "PCAP 流量包与内存镜像取证"
---

# 流量包与内存镜像取证

- **先看概要，按协议过滤禁全文刷屏**：PCAP 先 `capinfos` / `io,phs` 再 `-Y` 提取 HTTP Basic/POST/FTP/NTLMv2 与 `--export-objects`；内存镜像先 `windows.info`/`pslist` 小步验符号。
- **注意无密钥 TLS 与大输出落盘**：TLS 无密钥不猜解；`malfind`/`hashdump` 重定向 `work/` 后再 `grep`。

```bash
capinfos <PCAP>; tshark -r <PCAP> -q -z io,phs | head -30
tshark -r <PCAP> -Y 'http.authorization || ftp.request.command' -T fields -e http.authorization -e ftp.request.command -e ftp.request.arg
tshark -r <PCAP> --export-objects http,/tmp/pcap_objs -q
vol -f <MEM> windows.info 2>&1 | head -20
vol -f <MEM> windows.cmdline 2>/dev/null | grep -Ei 'pass|pwd|user|token' | head -20
```
- **判据**：还原完整凭据/合法导出对象（含流号或时间戳）或内存进程/命令行相互印证。

