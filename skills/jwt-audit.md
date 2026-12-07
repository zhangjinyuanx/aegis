---
name: jwt-audit
description: "JWT 解码、算法混淆与弱密钥验证"
---

# JWT 解码与签名检查

- **只改 payload 不重算签名必然失败**：先解码查看 `alg`/`kid`/`jku` 与声明字段，再按低到高成本测 `alg=none` → HS256 弱密钥 → `RS256→HS256`（已知公钥）。
- **`alg=none` 被拒即止损**：`kid`/`jku` 注入仅在确定服务端按其读文件或拉取 URL 时验证，禁盲打。

```bash
python3 - '<JWT>' <<'PY'
import base64, json, sys
d = lambda s: base64.urlsafe_b64decode(s + '=' * (-len(s) % 4))
h, p, sig = sys.argv[1].split('.')
print("header :", json.loads(d(h))); print("payload:", json.loads(d(p))); print("sig_len:", len(d(sig)))
PY
```
- **判据**：受保护接口从 `401/403` 变为 `200` 且返回不同主体的业务字段（仅响应长度变化不算）。

