---
name: ftp-rsync-snmp
description: "FTP、rsync 与 SNMP 未授权信息审计"
---

# FTP / rsync / SNMP 信息面审计

- **先匿名只读抓取**：FTP 试 `anonymous`；rsync 先列模块并限制 `--timeout` 抓取；SNMP 默认 `public`/`private` 查进程命令行（常含 `-p`/口令）。
- **限深限超时**：禁止无限制镜像大目录或修改目标文件，拿到文件先 `file` 验真实类型。

```bash
curl -s -m 10 "ftp://anonymous:anonymous@<HOST>:<PORT>/" --list-only
timeout 60 wget -m -np -nH -q --timeout=5 --tries=1 "ftp://anonymous:anonymous@<HOST>:<PORT>/" -P /tmp/ftp_loot
rsync rsync://<HOST>:<PORT>/ && rsync -av --timeout=30 rsync://<HOST>:<PORT>/<MODULE>/ /tmp/rsync_loot/
snmpwalk -v2c -c public <HOST> 1.3.6.1.2.1.25.4.2.1.5 2>&1 | head -40   # 进程参数
snmpwalk -v2c -c public <HOST> 1.3.6.1.2.1.25.6.3.1.2 2>&1 | head -20   # 已安装软件
```
- **判据**：FTP/rsync 列出或下载真实文件，或 SNMP 返回含敏感命令行/软件版本的 OID 值。

