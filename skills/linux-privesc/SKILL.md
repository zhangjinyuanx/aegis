---
name: linux-privesc
description: "Linux 本地提权与跨用户横向枚举。触发：获取 SSH 凭据/Shell、受限 rbash 环境、sudo -l 存在 NOPASSWD（含 cp/可写或待建路径/中转用户）、SUID 二进制、内网仅 127.0.0.1 监听端口。"
---

# Linux 本地提权与权限审计规范 (Linux Privilege Escalation)

遵循渐进式暴露规范。主文档保持在 100 行内，具体分析模式查阅 [references/playbooks.md](./references/playbooks.md)。

## 关键触发必做动作
- **通道巩固与低延迟交互**：若执行权依赖脆弱/慢速脚本（如 Socket 注入或多轮交互），首选将本机 SSH 公钥写入目标 `~/.ssh/authorized_keys`，验证免密直连并登记凭据，排查提权全面切换为原生 SSH，严禁在脆弱脚本上轮询几十条命令拖垮任务；
- **口令非交互直连与 rbash 逃逸**：优先用 `sshpass -p '<PASS>' ssh ... -t "/bin/bash"` 直接拉起无限制交互或单条命令，禁止手搓 `expect` 阻塞；
- **UID/用户跃迁必重查**：每当切换到新非 root 用户或取得新 `euid`，必须立即在新身份下重跑 `sudo -l -n` 与 `find / -perm -4000`，同时检查 `sudo -l` 授权目标是否可写或父目录可写待建。

## 1. 作业流程

1. **环境与权限快速基线 (Baseline Enumeration)**
   - 收集当前用户、组信息、操作系统发行版与内核版本（`id`, `whoami`, `uname -a`）；
   - **老旧内核优先并行排查 CVE**：若 `uname -a` 为明显老旧内核（如 `2.6` / `3.x` / 早期 `4.x`），**必须立即与 SUID/Sudo 并行加载或指引加载 `cve-exploit` 技能检索并受控验证内核漏洞**（优先于耗时长的未知自定义程序逆向）。
2. **SUID / SGID 特权二进制检索 (SUID Discovery)**
   - 重点排查具备 SUID 特权标记（`4000`）的非系统标准可执行文件，对照 GTFOBins 判定是否可用于特权逃逸；
   - **动手前先算权限天花板**：开发复杂利用链（如二进制溢出/环境劫持）前，必须先用 `ls -ln` 或 `stat -c '%u:%g'` 核对目标文件**数字属主 UID**（严防被名为 `root` 但 UID 非 `0` 的诱饵账号误导）；若上限非 `uid=0` 且无确凿二跳价值，立即止损；
   - **中间身份跃迁重枚举**：当通过 SUID 或服务溢出获得中间 `euid`/`uid`（尤其是 `euid != 0` 的非零系统 UID）时，必须在新权限上下文下重新执行 `find / -perm -4000` 并对比低权限结果，同时复查此前返回 `Permission denied` 的目录（如 `/opt`、`/var`、`/home/*`），防止遗漏多级跳板。
3. **Sudo 规则与免密执行审计 (Sudo Rights)**
   - 检查当前会话可免密执行的特权命令（`sudo -l -n`）。
4. **内部监听网络与隐藏进程排查 (Local Services & Crons)**
   - 检查仅监听在 `127.0.0.1`/`127.0.1.1` 的内部私有服务（`ss -tlpn`）；拿到任意 SSH 私钥/口令后，同步核对回环 SSH 端口与各用户 `.ssh/authorized_keys`；
   - 查看系统计划任务（`/etc/crontab`, `/etc/cron.*/*`）；**长周期 Cron 止损**：遇 `cron.hourly` 等长周期任务且不在临近触发窗内时，严禁连续开多轮等钟/轮询节点，优先转进内核（`cve-exploit`）或内网横向面。
5. **内网隧道与端口转发 (Tunneling & Pivoting)**
   - 当目标服务仅绑定在 `127.0.0.1` 无法外联时，使用 `ssh -L` 或 `socat` 映射至本地端口以便外部调试。
6. **受限环境逃逸与凭据排查 (Restricted Shell & Credential Hunt)**
   - 针对 rbash 受限环境，利用 SSH 原生能力或预设命令绕过；全盘排查 `.env`、配置文件与历史命令中的敏感凭据。

## 2. 参考手册索引 (Context Pointers)

| 场景与需求 | 参考文档位置 | 核心要点 |
|---|---|---|
| SUID 特权文件排查 | [references/playbooks.md#suid-enumeration](./references/playbooks.md#suid-enumeration) | 定位自定义或高危特权二进制，提取提权路径 |
| Sudo 错配与免密提权 | [references/playbooks.md#sudo-misconfig](./references/playbooks.md#sudo-misconfig) | NOPASSWD、可写/待建路径及中转写 `authorized_keys` |
| 计划任务与本地隐藏服务 | [references/playbooks.md#cron-and-local-ports](./references/playbooks.md#cron-and-local-ports) | 发现 root 属主自动化任务与本地私有端口 |
| 本地端口转发与隧道 | [references/playbooks.md#tunneling-pivoting](./references/playbooks.md#tunneling-pivoting) | SSH 本地转发与 socat 端口串联 |
| 受限 Shell 逃逸与凭据猎杀 | [references/playbooks.md#rbash-credentials](./references/playbooks.md#rbash-credentials) | `sshpass` + `ssh -t "/bin/bash"` 绕过 `rbash` 与敏感配置速查 |

## 3. 作业红线
- 提权测试**只认 `id` 输出 `uid=0` / `euid=0` 作为最高权限实证，严禁仅凭用户名字符串 `"root"` 误判权限**（防范非零 UID 诱饵账号）；
- 严禁修改破坏系统核心密码（如覆盖 `/etc/shadow` 或锁定 root 用户）。

