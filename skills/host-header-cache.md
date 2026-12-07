---
name: host-header-cache
description: "Host 头与缓存投毒检测"
---

# Host 头与缓存投毒检测

- **缓存测试必须加 `?cb=<随机>` 隔离**：禁止污染共享生产缓存；若见 `Vary: Host`、`private`/`no-store` 或带 `Set-Cookie`，立即止损换端点。
- **Host 有白名单试 XFH / 双 Host**：`curl` 会合并重复 Host，发双 Host 必须用 `nc` 原始报文。

```bash
for h in "Host: aegis-probe.invalid" "X-Forwarded-Host: aegis-probe.invalid"; do
  curl -s -m 6 "http://<HOST>:<PORT>/" -H "$h" | grep -o 'aegis-probe.invalid' | head -3
done
printf 'GET /?cb=aegis1 HTTP/1.1\r\nHost: <REAL_DOMAIN>\r\nHost: aegis-probe.invalid\r\nConnection: close\r\n\r\n' | nc -w 5 <HOST> <PORT>
# 带 cb 探缓存命中后再无注入头复投确认：
CB=$RANDOM; curl -s -m 6 "http://<HOST>:<PORT>/?cb=$CB" -H 'X-Forwarded-Host: aegis-probe.invalid' -D /tmp/h1 -o /tmp/b1
curl -s -m 6 "http://<HOST>:<PORT>/?cb=$CB" -D /tmp/h2 -o /tmp/b2 && grep -iE 'x-cache|age|aegis-probe' /tmp/h2 /tmp/b2
```
- **判据**：密码重置只测自己账号且在合法域验通 token；缓存须无注入头+无 Cookie 会话均命中投毒内容（不标成持久污染）。

