---
name: web-fuzzing
description: "Web 目录与端点字典探测"
---

# 目录与端点字典探测 (FFUF)

- **低并发防打死**：`ffuf` 默认 `-t 40` 易压垮单线程服务，必须限制 `-t 10`。
- **大词表禁止叠 `-e`**：跑 `raft-small-words.txt` 时严禁加 `-e`；需扫后缀时只配 `common.txt` 级小字典；根路径有 `index.html` 不等于无子目录。
- **拿凭据后重扫**：遇 401/403 拿到凭据后，必须带认证重扫 `robots.txt` 与敏感路径。

```bash
ffuf -noninteractive -u "http://<HOST>:<PORT>/FUZZ" -w /usr/share/wordlists/dirb/common.txt -mc 200,301,302,401,403 -timeout 5 -t 10
AUTH_B64=$(printf '%s:%s' '<USER>' '<PASS>' | base64 -w0)
ffuf -noninteractive -u "http://<HOST>:<PORT>/FUZZ" -H "Authorization: Basic $AUTH_B64" -w /usr/share/wordlists/dirb/common.txt -mc 200,301,302,403 -timeout 5 -t 10
```
- **判据**：命中 `200`/`301`/`302`/`401`/`403` 有效端点，或小字典跑完如实结项（不擅自换 8 万行大词表）。

