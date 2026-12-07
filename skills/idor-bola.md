---
name: idor-bola
description: "对象级越权访问 IDOR / BOLA 校验"
---

# 对象级越权 (IDOR / BOLA) 校验

- **测无凭据与跨用户两个对照**：先删 `Authorization`/`Cookie` 重放，再替换为其他用户的数字 ID 或可枚举标识符。
- **抽样即停**：只抽 1~2 个样本证明跨用户数据泄露即止，严禁大范围连续遍历导出全库。

```bash
# 1) 去凭据重放
curl -s -i -m 8 "http://<HOST>:<PORT>/api/<RESOURCE>/<OTHER_ID>" -H "Accept: application/json"
# 2) 带低权凭据跨对象重放
curl -s -i -m 8 "http://<HOST>:<PORT>/api/<RESOURCE>/<OTHER_ID>" -H "Authorization: Bearer <TOKEN_A>"
```
- **判据**：返回 `HTTP 200` 且响应体真实包含属于他人或未授权的业务字段（如 `email`、`order_id`）。

