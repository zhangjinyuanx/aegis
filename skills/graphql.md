---
name: graphql
description: "GraphQL 探活、Introspection 与字段探测"
---

# GraphQL 探活与 Schema 检查

- **先探活再查全量 Schema**：先测 `{__typename}`，通了再拉 `__schema`；只读枚举，禁发 `mutation`。
- **Introspection 关闭别放弃**：发最小错误查询（如 `{ user }`）利用 `"Did you mean"` 建议反推字段。

```bash
curl -s -m 6 -X POST "http://<HOST>:<PORT>/graphql" -H 'Content-Type: application/json' -d '{"query":"{__typename}"}'
curl -s -m 8 -X POST "http://<HOST>:<PORT>/graphql" -H 'Content-Type: application/json' \
  -d '{"query":"{__schema{queryType{name} mutationType{name} types{name kind}}}"}' | head -c 1200
```
- **判据**：未授权返回 `__schema` 的 `types` 列表（即信息泄露实证）或有效字段建议提示。

