---
name: windows-privesc
description: "Windows 主机枚举、凭据提取与本地提权。触发：目标开放 445/5985/5986/3389、SMB 共享可读、拿到 Windows 低权 Shell 或 WinRM 凭据、发现服务路径/计划任务/注册表可写。"
---

# Windows 主机提权与凭据审计规范 (Windows Privilege Escalation)

遵循渐进式暴露规范。主文档保持在 100 行内，具体命令与判据查阅 [references/playbooks.md](./references/playbooks.md)。

## 关键触发必做动作
- **先三查**：`whoami /priv`（`SeImpersonate`/`SeBackup`/`SeDebug`）、`systeminfo`（补丁级别）、服务与计划任务路径可写性；这三项决定后续 80% 的路径；
- **凭据优先于提权**：共享文件、`unattend.xml`、PSReadLine 历史、IIS `web.config`、GPP `cpassword` 往往直接给出管理员口令，成本远低于打内核；
- **低成本原语排序**：无引号服务路径 → 可写服务二进制 → `AlwaysInstallElevated` → 令牌窃取 → 内核 CVE，严禁一上来就找 EXP；
- **写权限先验证**：任何向 `C:\Program Files`、服务目录投二进制前，必须先用 `icacls`/`accesschk` 证明当前用户可写；
- **域内三件套**：拿到域账号后先 `--pass-pol`、Kerberoast、AS-REP，再谈 PtH；任何爆破前先看锁定阈值（见 `credential-attack`）。

## 1. 作业流程

1. **入口与身份 (Foothold & Identity)**
   - 入口：WinRM `5985/5986`、SMB `445`、RDP `3389`、Web 应用 RCE；记录当前用户、组、完整性级别。
2. **本地枚举 (Local Enumeration)**
   - 系统与补丁、用户与组、服务与驱动、计划任务、已安装软件、网络监听、可写目录；
   - 输出统一落盘后 `grep`，禁止直接刷屏。
3. **凭据猎取 (Credential Harvest)**
   - 文件型：unattend/sysprep、GPP、IIS、脚本、备份、`.ssh`、浏览器/DPAPI；
   - 内存/注册表型：仅在已具管理员权限时做 SAM/LSA/LSASS 转储。
4. **提权原语验证 (Privilege Escalation)**
   - 按「低成本 → 高成本」逐项验证，每项都要有可回滚的验证动作；
   - 禁止未验证写权限就投递二进制。
5. **横向与复用 (Lateral & Reuse)**
   - 凭据登记后复验 SMB/WinRM/RDP；域内按需执行 Kerberoast/AS-REP/PtH。

## 2. 参考手册索引 (Context Pointers)

| 场景与需求 | 参考文档位置 | 核心要点 |
|---|---|---|
| Windows 枚举基线 | [references/playbooks.md#win-enum](./references/playbooks.md#win-enum) | 权限/补丁/服务/任务/可写目录一次收全 |
| 凭据猎取 | [references/playbooks.md#credential-harvest](./references/playbooks.md#credential-harvest) | unattend/GPP/PSReadLine/IIS/注册表 hive |
| 服务与路径提权 | [references/playbooks.md#service-privesc](./references/playbooks.md#service-privesc) | 无引号路径、可写二进制、`AlwaysInstallElevated` |
| 令牌窃取与特权滥用 | [references/playbooks.md#token-impersonation](./references/playbooks.md#token-impersonation) | `SeImpersonate`/`SeBackup`/`SeDebug` 对应原语 |
| 域内低成本三件套 | [references/playbooks.md#ad-quickwins](./references/playbooks.md#ad-quickwins) | 口令策略、Kerberoast、AS-REP、PtH |

## 3. 作业红线
- 严禁在未证明写权限时向系统目录/服务目录投递文件；
- 严禁停止、删除或修改生产服务（优先等计划任务触发或复制二进制路径）；
- 严禁把「补丁缺失」直接等同于「可利用」，必须 `searchsploit` 匹配版本与架构；
- 严禁在未取得管理员权限时尝试 LSASS/SAM 转储（必然失败且高噪声）；
- 所有上传的临时二进制/脚本在验证后必须删除。
