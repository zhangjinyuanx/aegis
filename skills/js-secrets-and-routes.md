---
name: js-secrets-and-routes
description: "JS Bundle 路由、密钥与 Source Map 提取"
---

# JS Bundle 路由、密钥与 Source Map

- **先收割 JS 再爆破**：递归收集首页及 chunk JS 落盘后只用 `grep` 提取，**严禁把整包 JS 打印进终端**。
- **能拿 `.map` 先还原源码**：命中 `sourceMappingURL` 直接下载提取 `sourcesContent`；前端跳 `/login` 时可用客户端 `fetch` Stub 展开路由。

```bash
curl -s "http://<HOST>:<PORT>/" | grep -oE '(src|href)="[^"]+\.js[^"]*"' | cut -d'"' -f2 | sort -u > /tmp/js_urls.txt
# 落盘 /tmp/js_*.js 后检索端点、内网地址、密钥与 source map
grep -rEho '["'\''/](api|v[0-9]|auth|user|admin)/[a-zA-Z0-9_/.-]+' /tmp/js_*.js | sort -u
grep -rEhoi '(10\.[0-9]{1,3}|192\.168|172\.(1[6-9]|2[0-9]|3[01]))\.[0-9.]+' /tmp/js_*.js | sort -u
grep -rEho 'AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|gh[pousr]_[A-Za-z0-9]{36}|sourceMappingURL=[^ */]+' /tmp/js_*.js | sort -u
grep -rEhoi '.{0,25}(api[_-]?key|secret|token|password).{0,50}' /tmp/js_*.js | head -30
```
- **判据**：提取路径只读 GET 非 404，或 `.js.map` 还原出源码；密钥仅测目标自身接口，禁测第三方云服务。

