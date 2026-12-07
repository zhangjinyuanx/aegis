---
name: websocket
description: "WebSocket 握手端点确认"
---

# WebSocket 端点握手确认

- **`Sec-WebSocket-Key` 必须合法**：必须生成合法的 16 字节 base64，否则服务端直接回 400 导致误判不存在。

```bash
KEY=$(head -c 16 /dev/urandom | base64)
curl -s -i -m 6 -N "http://<HOST>:<PORT>/ws" \
  -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
  -H "Sec-WebSocket-Key: $KEY" -H 'Sec-WebSocket-Version: 13' | head -15
```
- **判据**：响应明确返回 `HTTP/1.1 101 Switching Protocols` 且含 `Upgrade: websocket`。

