---
name: linux-suid-sudo
description: "Linux SUID 与 Sudo 权限审计"
---

# Linux SUID 与 Sudo 权限审计

- **只认数字 UID 与不可读目录锁**：开发非零 SUID 前交叉比对 `stat` 数字属主与当前 `Permission denied` 不可读目录（存在则可能是下一跳钥匙）；同时检查同目录可写 `.cfg`/`.conf`。
- **Sudo 绕过与路径可写必核**：`sudo -l -n` 查目标脚本及父目录是否可写/待建；注意 `!cmd` DENY 可加参数绕过、wrapper 黑名单找同义 flag（如 `find -execdir`、`tar --to-command`）、非 root 中转用户写 `authorized_keys`。

```bash
find / -xdev -perm -4000 -type f -printf '%m %U:%G %p\n' 2>/dev/null | sort -k2
find / -xdev -type d ! -readable -printf '%m %U:%G %p\n' 2>/dev/null
sudo -l -n 2>/dev/null; ls -ld <TARGET_DIR> <TARGET_PATH> 2>/dev/null
strings -a -n 4 <BINARY_PATH> | grep -Ei "system|exec|popen|\.cfg|\.conf|port|listen"
```
- **判据**：`id` 真实回显 `uid=0` 或 `euid=0`（只看数字 UID，不轻信 `"root"` 字符串）。

