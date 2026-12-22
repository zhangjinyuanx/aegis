---
name: command-injection
description: "OS 命令拼接注入检测"
---

# 操作系统命令注入检测

- **多分隔符并测**：同时覆盖 Web 参数与原始 TCP 文本协议（分号、`|`、`&&`、`$()`），**只允许执行 `id`/`whoami`/`hostname` 等无害命令；为取得回显可临时把其输出重定向到目标可读路径或临时目录，验证后删除**。
- **有屏蔽/无回显转变形或盲注时间/带外**：如绕过空格用 `${IFS}`，确认执行后立即按通道巩固切换（不反复刷Web请求）。
- **无回显时的安全回读**：若命令确已执行但响应不含结果，优先把无害命令输出临时写到目标 Web 可读路径（随机文件名）或临时目录后读回，确认读回内容后删除并验证不可访问；也可用带外回调/时序辅助。临时文件只用于取证回显，不得写公钥、改持久配置、提权或留后门；PoC/summary 必须说明清理步骤。

```bash
curl -s -m 8 "http://<HOST>:<PORT>/endpoint?file=test;id;"
curl -s -m 8 -G "http://<HOST>:<PORT>/endpoint" --data-urlencode 'file=test|id'
curl -s -m 8 -G "http://<HOST>:<PORT>/endpoint" --data-urlencode 'file=test$(id)'
printf "VIEW test.txt; id;\n" | nc -w 3 <HOST> <PORT>
```
- **判据**：响应中返回明确的 `uid=<N>`、`gid=<N>` 或用户名，或临时回读文件/带外监听经正反对照确认。
