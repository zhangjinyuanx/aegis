---
name: ssrf
description: "服务端请求伪造 SSRF 检测"
---

# 服务端请求伪造 (SSRF) 检测

- **先测回环与元数据，遇过滤再变形**：依次测 `127.0.0.1`、`localhost`、`[::1]`、`169.254.169.254/latest/meta-data/`；被黑名单挡时试十进制/八进制 IP 或 DNS 重定向。
- **证明即止**：拿到内部回显或带外命中即结项，不借 SSRF 扫内网全端口。

```bash
curl -s -m 8 -X POST "http://<HOST>:<PORT>/api/fetch" -H "Content-Type: application/json" \
  -d '{"url":"http://127.0.0.1:80/admin"}'
```
- **判据**：响应返回本地内部服务内容、端口状态明确差异，或可控回调端收到服务端请求。

