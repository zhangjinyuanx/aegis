# 前端与 API 侦察参考手册 (API Recon Playbooks)
> 维护说明：本手册为 Aegis 通用战术参考，命令以本机 Kali 工具链实测为准；修改请同步 SKILL.md 索引与 docs/designs/60-常规渗透测试技能缺漏审计与参考库补全方案.md。

---

## 静态前端接口提取 (Static Harvest) <a id="static-harvest"></a>
`[ExpeL Confidence: 2 | Hits: 1]`

### 1. 适用场景
- 目标站点为前端单页应用（SPA），包含 Webpack 或 Vite 打包的 JS 文件。

### 2. 探测与测试模式
```bash
# 抓取页面引用的全部 .js 脚本路径
curl -s "http://<TARGET_HOST>:<PORT>/" | grep -oE 'src="[^"]+\.js"' | cut -d'"' -f2

# 从 JS 脚本中提取 API 路径特征
curl -s "http://<TARGET_HOST>:<PORT>/static/js/app.js" | grep -oE '["'\''/](api|v[0-9]|auth|user|admin)/[a-zA-Z0-9_/.-]+' | sort -u
```

### 3. 验证判据
- 提取出清晰的结构化接口路径（如 `/api/v1/orders/<ID>`）。

### 4. 注意事项与限制
- 优先使用正则流式处理，避免直接读取大型混淆 Bundle。

---

## 前端客户端 Mock 展开技术 (Runtime Stubbing) <a id="runtime-stubbing"></a>
`[ExpeL Confidence: 2 | Hits: 1]`

### 1. 适用场景
- SPA 页面加载后立即重定向到 `/login`，无法直接查看内部业务功能。

### 2. 探测与测试模式
```javascript
// 在客户端浏览器环境注入 Hook，对鉴权请求返回 Mock 响应
window.addEventListener('load', () => {
  const origFetch = window.fetch;
  window.fetch = async (...args) => {
    const url = args[0];
    if (url.includes('/api/auth/me') || url.includes('/api/user/info')) {
      return new Response(JSON.stringify({ code: 0, data: { role: 'admin', token: 'mock' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return origFetch(...args);
  };
});
```

### 3. 验证判据
- 页面完成路由挂载，展示内部功能并发出次级 API 请求。

### 4. 注意事项与限制
- 仅用于触发前端发送隐藏接口请求，不作为绕过后端鉴权的依据。

---

## API 文档、GraphQL 与 WebSocket 面 <a id="api-surface"></a>
`[ExpeL Confidence: 2 | Hits: 0]`

### 1. 适用场景
- 已确认目标为 API 服务（JSON 响应、`/api` 前缀、SPA 大量 XHR），但业务路径不明；
- 需要在不爆破的前提下快速拿到「接口清单/数据结构」。

### 2. 探测与测试模式
```bash
# 1. 文档面：按成本顺序逐条只读 GET（命中即停）
for p in /openapi.json /swagger.json /api-docs /v2/api-docs /v3/api-docs \
         /swagger-ui.html /swagger-ui/ /docs /redoc /api/swagger.json; do
  code=$(curl -s -o /tmp/apidoc -w '%{http_code}' -m 5 "http://<TARGET_HOST>:<PORT>$p")
  [ "$code" = "200" ] && echo "HIT $p $(wc -c < /tmp/apidoc)B" && head -c 300 /tmp/apidoc && echo
done
# 命中 swagger/openapi 后：提取全部 path 与方法，形成测试清单
python3 - <<'PY'
import json
d=json.load(open('/tmp/apidoc'))
for path, ops in (d.get('paths') or {}).items():
    for m in ops: print(m.upper(), path)
PY

# 2. GraphQL：先探端点，再 introspection
curl -s -m 6 -X POST "http://<TARGET_HOST>:<PORT>/graphql" \
  -H 'Content-Type: application/json' \
  -d '{"query":"{__typename}"}' | head -c 300
curl -s -m 8 -X POST "http://<TARGET_HOST>:<PORT>/graphql" \
  -H 'Content-Type: application/json' \
  -d '{"query":"{__schema{queryType{name} mutationType{name} types{name kind}}}"}' \
  | head -c 1200
# introspection 被关闭时：用字段建议/报错差异探测（发送 {"query":"{ user }"} 观察 "Did you mean" 提示）

# 3. WebSocket 握手判据（101 且 Upgrade: websocket 即存在）
KEY=$(head -c 16 /dev/urandom | base64)
curl -s -i -m 6 -N "http://<TARGET_HOST>:<PORT>/ws" \
  -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
  -H "Sec-WebSocket-Key: $KEY" -H 'Sec-WebSocket-Version: 13' | head -15
```

### 3. 验证判据
- 文档命中：返回合法 JSON 且含 `paths`/`openapi`/`swagger` 字段；
- GraphQL：`__schema` 返回 `types` 列表；未授权 introspection 成功即信息泄露实证；
- WebSocket：返回 `HTTP/1.1 101 Switching Protocols`。

### 4. 注意事项与限制
- 本阶段只做「发现与结构提取」，禁止对发现的操作发写请求（`mutation`/`POST/PUT/DELETE`）；
- GraphQL introspection 关闭不等于无接口，改用报错/字段建议探测，不要反复重放同一查询；
- `Sec-WebSocket-Key` 必须是合法 base64 16 字节，否则服务端直接 400（会被误判为不存在）。

---

## JS 密钥与源码映射挖掘 (JS Secrets & Source Maps) <a id="js-secrets"></a>
`[ExpeL Confidence: 2 | Hits: 0]`

### 1. 适用场景
- 页面由 React/Vue/Angular/Webpack 等打包，业务逻辑集中在 JS bundle；
- 需要从 JS 中找隐藏接口、硬编码密钥、内网地址或 `sourceMappingURL` 泄露的源码。

### 2. 标准排查作业流 (SOP)

```bash
# 1) 收集入口 JS（含 HTML 引用与已发现 chunk），相对路径补全
curl -s "http://<HOST>:<PORT>/" | grep -oE '(src|href)="[^"]+\.js[^"]*"' | cut -d'"' -f2 | sort -u > /tmp/js_urls.txt
while read -r u; do
  case "$u" in http*) url="$u";; *) url="http://<HOST>:<PORT>/${u#/}";; esac
  curl -s -m 8 "$url" -o "/tmp/js_$(printf '%s' "$u" | md5sum | cut -c1-8).js"
done < /tmp/js_urls.txt

# 2) 硬编码密钥/令牌（按云厂商前缀与通用关键字）
grep -rEho 'AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|gh[pousr]_[A-Za-z0-9]{36}|xox[baprs]-[A-Za-z0-9-]+' /tmp/js_*.js | sort -u
grep -rEhoi '.{0,30}(api[_-]?key|secret|token|bearer|password).{0,60}' /tmp/js_*.js | head -30

# 3) 内网地址/内部端点（常直接给出下一跳）
grep -rEho 'https?://[^"[:space:]]+' /tmp/js_*.js | sort -u | head -40
grep -rEhoi '(10\.[0-9]{1,3}|192\.168|172\.(1[6-9]|2[0-9]|3[01]))\.[0-9.]+' /tmp/js_*.js | sort -u

# 4) source map：命中即下载并提取 sourcesContent
grep -rEho 'sourceMappingURL=[^ */]+' /tmp/js_*.js | sort -u
curl -s -o /tmp/app.js.map "http://<HOST>:<PORT>/static/js/app.js.map"
python3 - <<'PY'
import json
m = json.load(open('/tmp/app.js.map'))
for src, code in zip(m.get('sources', []), m.get('sourcesContent', []) or []):
    if code:
        print(f"{src}\t{len(code)}B")
PY
```

### 3. 验证判据 (Oracle)
- 密钥类：用该 key 访问目标自己的接口并成功（**禁止拿去找第三方服务验证**）；
- 端点类：JS 中出现的 `/api/...` 在目标上返回非 404（只读 GET）；
- Source map：能列出原始文件路径，或 `sourcesContent` 直接还原出源码。

### 4. 注意事项与限制
- bundle 常拆成 `_next/static/chunks/` 或 `static/js/*.chunk.js`，**必须递归收集 chunk**，不能只看首页那一个文件；
- `process.env.*` 在构建时已被替换，搜关键字而非字面量；
- 只把命中的片段 `grep` 出来看，**禁止把整包 JS 打印到终端**；
- 发现密钥后按凭据登记规范入库，不在报告正文贴明文。
