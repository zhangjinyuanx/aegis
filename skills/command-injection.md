---
name: command-injection
description: "OS 命令拼接注入检测"
---

# 操作系统命令注入检测

- **多分隔符并测**：同时覆盖 Web 参数与原始 TCP 文本协议（分号、`|`、`&&`、`$()`），**仅执行 `id`/`whoami`/`hostname` 等无害命令**。
- **有屏蔽/无回显转变形或安全回读**：绕过空格用 `${IFS}`；若命令已执行但响应无回显，优先将无害命令输出临时重定向至目标 Web 可读路径（随机文件名）或临时目录后读回，确认内容后立即删除并验证不可访问（也可用带外回调/时序辅助，禁写公钥/改持久配置/提权/留后门，PoC 与 `summary` 须说明清理步骤）；渗透测试需持续交互时再按通道巩固切换。

```bash
curl -s -m 8 "http://<HOST>:<PORT>/endpoint?file=test;id;"
curl -s -m 8 -G "http://<HOST>:<PORT>/endpoint" --data-urlencode 'file=test|id'
curl -s -m 8 -G "http://<HOST>:<PORT>/endpoint" --data-urlencode 'file=test$(id)'
printf "VIEW test.txt; id;\n" | nc -w 3 <HOST> <PORT>
```
- **判据**：响应中返回明确的 `uid=<N>`、`gid=<N>` 或用户名，或临时回读文件/带外监听经正反对照确认。
