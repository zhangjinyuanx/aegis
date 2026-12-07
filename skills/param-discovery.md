---
name: param-discovery
description: "隐藏参数发现与参数污染 HPP"
---

# 隐藏参数与参数污染 (HPP)

- **先稳基线再覆盖多通道**：同一请求测两次确认长度/`sha256sum` 稳定；query、POST body、header、cookie 四通道分别按各自 `-fs` 基线扫描。
- **命中必换值复核**：用 `1`/`test`/空值重放，排除纯反射噪声；观察 `?id=1&id=2`、`id[]=1` 与 query/body 冲突取值差异。

```bash
curl -s -m 6 "http://<HOST>:<PORT>/api/item?id=1" -o /tmp/pbase && stat -c%s /tmp/pbase && sha256sum /tmp/pbase
ffuf -noninteractive -u "http://<HOST>:<PORT>/api/item?id=1&FUZZ=1" -w /usr/share/seclists/Discovery/Web-Content/burp-parameter-names.txt -mc all -fs <BASE_SIZE> -t 10 -timeout 5
curl -s "http://<HOST>:<PORT>/api/item?id=1&id=2" | head -c 300
curl -s -X POST "http://<HOST>:<PORT>/api/item?role=user" -d 'role=admin' | head -c 300
```
- **判据**：加入参数后返回真实业务字段/数据量/权限变化且换值可复现；同端点爆破限一轮。

