---
name: redis-audit
description: "Redis 未授权访问与只读审计"
---

# Redis 未授权访问审计

- **先只读确认 `PING`/`INFO`/`--scan`**：拿到版本、运行用户与 `dir`/`dbfilename`（容器化 Redis 多非 root，写 `/root/.ssh` 会失败）；`PING` 回 `PONG` 或读出键值即为未授权实证，写文件须通过目标侧读回确认落盘才算成立。
- **禁破坏命令，写文件必回滚**：严禁 `FLUSHALL`/`CONFIG REWRITE`/`SHUTDOWN`；授权写文件验证后必须清理探针键并恢复原配置。
- **利用面与回连判据**：优先复制投递原始 `.so` 到可写目录（`/tmp`、`/dev/shm`、`/data`）+ `MODULE LOAD`；`CONFIG SET`+`SAVE` 落盘受 RDB 头污染，只能证明写盘不能直接落地可加载模块；`SLAVEOF` 回连按目标视角枚举（容器/端口发布场景 Linux 本机接口常 0 回连，须试 `host.docker.internal` 等宿主侧位置），每轮 `SLAVEOF NO ONE` 即回滚；`EVAL` 中 `package`/`os`/`io` 全 nil 即 CVE-2022-0543 不成立；`COMMAND` 表中 `host:`/`post` 是 4.0 官方 securityWarningCommand 桩，不是后门命令。

```bash
redis-cli -h <HOST> -p <PORT> PING
redis-cli -h <HOST> -p <PORT> INFO server | head -20
redis-cli -h <HOST> -p <PORT> CONFIG GET dir
redis-cli -h <HOST> -p <PORT> --scan --pattern '*' | head -50
```
