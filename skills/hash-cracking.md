---
name: hash-cracking
description: "离线哈希识别与本地字典破解"
---

# 离线哈希识别与字典核验

- **禁访在线查库**：严禁请求带验证码/防爬的在线 Hash 站，优先 `hashid` 定型 + 本地 `john`/`hashcat` 带超时离线破解。
- **消歧义与加盐格式**：32 位 hex 可能是 `Raw-MD5` 也可能是 `NT`（NTLM）；`hash:salt` 必须整体喂入；每次限 `timeout 60~90s` 未中即退。

```bash
hashid '<HASH>' | head -10
printf '%s\n' '<HASH>' > /tmp/hash.txt
timeout 60 john --format=Raw-MD5 --wordlist=/usr/share/john/password.lst /tmp/hash.txt && john --show --format=Raw-MD5 /tmp/hash.txt
timeout 90 john --format=Raw-MD5 --wordlist=/usr/share/wordlists/rockyou.txt /tmp/hash.txt && john --show --format=Raw-MD5 /tmp/hash.txt
timeout 60 john --format=NT --wordlist=/usr/share/john/password.lst /tmp/hash.txt && john --show --format=NT /tmp/hash.txt
```
- **判据**：`john --show` 输出明文，且明文回到目标服务/接口复验登录可用。

