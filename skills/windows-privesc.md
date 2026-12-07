---
name: windows-privesc
description: "Windows 权限基线、路径提权与令牌"
---

# Windows 本地提权与凭据审计

- **先收 `whoami /priv` + `systeminfo` + 服务权限**：无引号服务路径必须用 `icacls` 验证父目录可写才成立；`AlwaysInstallElevated` 需 `HKLM`/`HKCU` 同为 `0x1`。
- **特权令牌按 OS 选型**：`SeImpersonate` 按版本试 PrintSpoofer / GodPotato（失败 2 次换路）；`SeBackup` 复制 SAM/SYSTEM 离线 `secretsdump`；非管理员禁转储 LSASS。

```cmd
whoami /all & systeminfo | findstr /B /C:"OS Name" /C:"OS Version" /C:"System Type"
wmic service get name,pathname,startmode | findstr /i "auto" | findstr /i /v "c:\windows\\" | findstr /i /v """
icacls "C:\Program Files" "C:\Windows\Temp" "%TEMP%"
```
- **判据**：`whoami` 变为 `nt authority\system` 或 `nxc smb`/`evil-winrm` 验证新凭据/哈希显示 `[+]`。

