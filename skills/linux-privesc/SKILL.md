---
name: linux-privesc
description: Linux 本地提权与权限提升审计。当工兵获取系统命令执行权限后，排查 SUID 特权文件、Sudo 错配、定时任务、特权服务与内核提权时调用。
---

# Linux 本地提权与权限审计规范 (Linux Privilege Escalation)

遵循渐进式暴露规范。主文档保持在 100 行内，具体分析模式查阅 [references/playbooks.md](./references/playbooks.md)。

## 1. 作业流程

1. **环境与权限快速基线 (Baseline Enumeration)**
   - 收集当前用户、组信息、操作系统发行版与内核版本（`id`, `whoami`, `uname -a`）。
2. **SUID / SGID 特权二进制检索 (SUID Discovery)**
   - 重点排查具备 SUID 特权标记（`4000`）的非系统标准可执行文件，对照 GTFOBins 判定是否可用于特权逃逸；
   - **中间身份跃迁重枚举**：当通过 SUID 或服务溢出获得中间 `euid`/`uid`（尤其是 `euid != 0` 的非零系统 UID）时，必须在新权限上下文下重新执行 `find / -perm -4000` 并对比低权限结果，同时复查此前返回 `Permission denied` 的目录（如 `/opt`、`/var`、`/home/*`），防止遗漏多级跳板。
3. **Sudo 规则与免密执行审计 (Sudo Rights)**
   - 检查当前会话可免密执行的特权命令（`sudo -l -n`）。
4. **内部监听网络与隐藏进程排查 (Local Services & Crons)**
   - 检查仅监听在 `127.0.0.1` 的内部私有服务（`ss -tlpn`）；
   - 查看系统计划任务（`/etc/crontab`, `/etc/cron.*/*`）。
5. **内网隧道与端口转发 (Tunneling & Pivoting)**
   - 当目标服务仅绑定在 `127.0.0.1` 无法外联时，使用 `ssh -L` 或 `socat` 映射至本地端口以便外部调试。
6. **受限环境逃逸与凭据排查 (Restricted Shell & Credential Hunt)**
   - 针对 rbash 受限环境，利用 SSH 原生能力或预设命令绕过；全盘排查 `.env`、配置文件与历史命令中的敏感凭据。

## 2. 参考手册索引 (Context Pointers)

| 场景与需求 | 参考文档位置 | 核心要点 |
|---|---|---|
| SUID 特权文件排查 | [references/playbooks.md#suid-enumeration](./references/playbooks.md#suid-enumeration) | 定位自定义或高危特权二进制，提取提权路径 |
| Sudo 错配与免密提权 | [references/playbooks.md#sudo-misconfig](./references/playbooks.md#sudo-misconfig) | 查找 NOPASSWD 指令与危险二进制交互 |
| 计划任务与本地隐藏服务 | [references/playbooks.md#cron-and-local-ports](./references/playbooks.md#cron-and-local-ports) | 发现 root 属主自动化任务与本地私有端口 |
| 本地端口转发与隧道 | [references/playbooks.md#tunneling-pivoting](./references/playbooks.md#tunneling-pivoting) | SSH 本地转发与 socat 端口串联 |
| 受限 Shell 逃逸与凭据猎杀 | [references/playbooks.md#rbash-credentials](./references/playbooks.md#rbash-credentials) | rbash 绕过技巧与全盘敏感配置速查 |

## 3. 作业红线
- 提权测试以取得 root/管理员权限实证（如 `id` 输出 `uid=0(root)`）为终点；
- 严禁修改破坏系统核心密码（如覆盖 `/etc/shadow` 或锁定 root 用户）。

