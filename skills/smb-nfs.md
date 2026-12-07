---
name: smb-nfs
description: "SMB 共享枚举与 NFS 导出审计"
---

# SMB 与 NFS 共享导出审计

- **SMB 必分测 `null` 与 `guest`**：空会话可列共享不等于可读文件，必须实际进共享 `ls`；RID 循环枚举用户清单供后续复验。
- **NFS 只读挂载取证**：用 `nolock,vers=3,ro` 挂载到 `/tmp/`，遇 `root_squash` 时改从已获取目标机 Shell 直接读。

```bash
smbclient -L //<HOST> -N; smbclient -L //<HOST> -U 'guest%'
nxc smb <HOST> -u '' -p '' --shares; nxc smb <HOST> -u 'guest' -p '' --rid-brute 5000
smbclient //<HOST>/<SHARE> -N -c 'ls'
showmount -e <HOST> && nxc nfs <HOST> --shares
sudo mkdir -p /tmp/nfs_<PORT> && sudo mount -t nfs -o nolock,vers=3,ro <HOST>:<EXPORT> /tmp/nfs_<PORT>
```
- **判据**：成功列出共享内文件并读取 `.conf`/`.bak`/私钥内容；取证后立即 `umount`，禁止写删共享文件。

