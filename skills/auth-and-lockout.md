---
name: auth-and-lockout
description: "认证面、锁定探测与有界口令验证"
---

# 认证面探测、锁定检查与有界验证

- **先探锁定再有界尝试**：连续 6~8 次错误口令观察 `429`/延时/锁定文案，有锁定转单口令喷洒；SSH `Too many authentication failures` 是本地密钥太多，加 `-o PubkeyAuthentication=no` 重试，非账号锁定。
- **必测认证不对称与严格上限**：检查 `401` 是否漏掉 `POST`/静态文件/另一端口；`hydra` 限 `-t 2 -f` 且只用裁剪小字典，未命中只报「已测 N 次未命中」。

```bash
curl -sI -m 8 "http://<HOST>:<PORT>/" | grep -Ei "^HTTP|www-authenticate"
head -n 200 /usr/share/seclists/Passwords/Common-Credentials/2023-200_most_used_passwords.txt > /tmp/pw_top.txt
hydra -l '<USER>' -P /tmp/pw_top.txt -t 2 -f -s <PORT> ssh://<HOST>
nxc smb <HOST> -u /tmp/users.txt -p '<CANDIDATE_PASS>' --continue-on-success
```
- **判据**：返回 `200`/会话 Cookie/有效 `id` 回显；禁用同一目标并行跑多个爆破脚本。

