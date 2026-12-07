---
name: xss-csrf-cors
description: "客户端 XSS、CSRF 与 CORS 校验"
---

# XSS / CSRF / CORS 验证

- **出现 payload ≠ XSS**：必须确认 `<` `>` 未被 HTML 编码且落在可执行 HTML/属性/JS 上下文；无浏览器时只写「回显未编码+上下文可执行」，不谎称弹窗。
- **CSRF / CORS 用无害字段与只读验证**：CSRF 去 Token 且改 `Origin`/`Referer` 重放；CORS 只发 `GET/OPTIONS` 验证任意 Origin 反射 + `ACAC: true`。

```bash
curl -s -m 8 -G "http://<HOST>:<PORT>/search" --data-urlencode 'q=aegis<x>"'\''z' | grep -o "aegis.\{0,20\}" | head -5
curl -s -o /dev/null -w '%{http_code}\n' -m 8 -b /tmp/cookies.txt -X POST "http://<HOST>:<PORT>/profile/update" \
  -d "email=aegis2@example.com" -H 'Origin: http://evil.invalid' -H 'Referer: http://evil.invalid/'
curl -s -i -m 8 "http://<HOST>:<PORT>/api/me" -H 'Origin: http://evil.invalid' | grep -Ei 'access-control-allow-(origin|credentials)'
```
- **判据**：XSS 未编码且可执行；CSRF 无 Token 仍 `200/302` 且查询确认数据变更；CORS `ACAO` 反射非白名单域且 `ACAC: true`。

