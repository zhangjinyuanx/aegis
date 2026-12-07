---
name: linux-cron-caps
description: "Linux 计划任务、Capabilities 与容器逃逸"
---

# 计划任务、Capabilities 与容器审计

- **Cron 防死等与 Dash 降权**：先实证确有 root cron 在调可写脚本或前序 PATH；遇到 `cron.daily`/长周期且无手动触发立即止损；`dash` 会丢 SUID 权限（需注意）。
- **SUID/Sudo 全阴必查 `getcap` 与容器标识**：检查 `cap_dac_read_search`（读 shadow/密钥）、`cap_setuid`、`/var/run/docker.sock`、`lxd` 组；容器内 `uid=0` 不等于宿主 root。

```bash
cat /etc/crontab 2>/dev/null; ls -la /etc/cron.* 2>/dev/null; ss -tlpn 2>/dev/null
getcap -r / 2>/dev/null; ls -la /.dockerenv /var/run/docker.sock 2>/dev/null
env | grep -Ei 'pass|secret|token|key' | head -20
# 符号链接竞态翻转必须原子：ln -sfT <TARGET> <LINK>
```
- **判据**：实际触发取得新权限或读到原 `Permission denied` 宿主/特权文件；仅配置可写只是候选。

