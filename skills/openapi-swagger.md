---
name: openapi-swagger
description: "OpenAPI 与 Swagger 文档端点发现"
---

# OpenAPI / Swagger 文档发现

- **有文档先拿文档，别猜接口**：只读 GET 常见文档路径，命中即停并解析全部 `METHOD + path`。
- **只读提取**：本阶段只生成接口清单与认证面，不直接发 `POST/PUT/DELETE` 写请求。

```bash
for p in /openapi.json /swagger.json /api-docs /v2/api-docs /v3/api-docs /swagger-ui.html /swagger-ui/ /docs /redoc /api/swagger.json; do
  code=$(curl -s -o /tmp/apidoc -w '%{http_code}' -m 5 "http://<HOST>:<PORT>$p")
  [ "$code" = "200" ] && echo "HIT $p $(wc -c < /tmp/apidoc)B" && head -c 300 /tmp/apidoc && echo
done
python3 -c 'import json; d=json.load(open("/tmp/apidoc")); [print(m.upper(), p) for p, ops in (d.get("paths") or {}).items() for m in ops]'
```
- **判据**：返回合法 JSON/文档且解析出 `paths`/`openapi`/`swagger` 端点清单。

