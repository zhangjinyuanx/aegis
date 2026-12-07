---
name: redis-audit
description: "Redis 未授权访问与只读审计"
---

# Redis 未授权访问审计

- **先只读确认 `PING`/`INFO`/`--scan`**：拿到版本、运行用户与 `dir`/`dbfilename`；容器化 Redis 多非 root，写 `/root/.ssh` 会失败。
- **禁破坏命令，写文件必回滚**：严禁 `FLUSHALL`/`CONFIG REWRITE`/`SHUTDOWN`；授权写文件验证后必须清理探针键并恢复原配置。

```bash
redis-cli -h <HOST> -p <PORT> PING
redis-cli -h <HOST> -p <PORT> INFO server | head -20
redis-cli -h <HOST> -p <PORT> CONFIG GET dir
redis-cli -h <HOST> -p <PORT> --scan --pattern '*' | head -50
```
- **判据**：`PING` 返回 `PONG` 或读出键值即为未授权实证；写文件须通过目标侧读回确认落盘才算成立。

