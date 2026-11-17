# Linux 本地提权参考手册 (Linux Privilege Escalation Playbooks)

> 整理自业界权威 Linux 提权检查清单 (GTFOBins / LinPEAS 规范)，采用 ExpeL 规则状态机持续维护。

---

## SUID 特权二进制排查与利用 (SUID Enumeration) <a id="suid-enumeration"></a>
`[ExpeL Confidence: 3 | Hits: 1]`

### 1. 适用场景
- 已获取低权限交互式或非交互式命令执行 Shell（如 `www-data`、普通低权限用户）；
- 系统中存在带有 `4000` 权限位、属主为 `root` 的可执行文件。

### 2. 标准排查作业流 (SOP)
```bash
# 1. 一键全盘排查 SUID 二进制文件（静默忽略权限拒绝错误）
find / -perm -4000 -type f 2>/dev/null

# 2. 重点比对自定义路径（如 /home/*、/opt/*、/usr/local/bin/*）或非常规可执行文件
# 检查该二进制文件属性与动态链接
file <BINARY_PATH>
ls -la <BINARY_PATH>
ldd <BINARY_PATH> 2>/dev/null

# 3. 对照 GTFOBins 判定是否为已知特权逃逸工具（如 vim, find, bash, cp, nmap 等）
# 若为自定义程序，检查是否调用了未写绝对路径的外部命令（PATH 劫持）：
strings <BINARY_PATH> | grep -E "system|exec|sh|bash"
```

### 3. 验证判据 (Oracle)
- 执行提权动作后，`id` 命令回显中包含 `euid=0(root)` 或 `uid=0(root)`。

### 4. 注意事项与限制
- 优先选择安全只读提权方式（如 `cat /etc/shadow` 或派生 root subshell），避免破坏已有系统环境。

---

## Sudo 错配与免密指令审计 (Sudo Misconfiguration) <a id="sudo-misconfig"></a>
`[ExpeL Confidence: 3 | Hits: 1]`

### 1. 适用场景
- 评估当前低权用户是否被赋予了部分命令的免密 sudo 特权。

### 2. 标准排查作业流 (SOP)
```bash
# 1. 非交互式列出当前用户拥有的 sudo 特权 (不触发密码等待)
sudo -l -n 2>/dev/null

# 2. 检查被授权目标绝对路径及父目录权限（目标脚本可写，或目标尚不存在但父目录对当前用户可写）
ls -ld <TARGET_DIR> <TARGET_PATH> 2>/dev/null
```
- **root 直接可写/待建目标路径**：若目标文件可写、或目标文件尚不存在但父目录对当前用户可写，直接写入可执行提权脚本（`#!/bin/sh` + 赋予权限/读目标/弹 shell，`chmod +x`），再以 `sudo <TARGET_PATH>` 触发执行。
- **非 root 中转用户文件权限滥用**：当 `sudo -l` 显示 `(other_user) NOPASSWD: /bin/cp` 等文件复制/写入命令且本地开放 SSH 时，在 `/tmp` 生成临时密钥对，用该 `sudo -u <other_user>` 权限将公钥写入对方 `~/.ssh/authorized_keys`（并保持 `600` 权限），随后以 `other_user` 登录并**立即重跑 `sudo -l -n` 与 SUID 排查**。
- **标准二进制作业**：其余系统二进制对照 GTFOBins 查看对应 `sudo` 利用参数。

### 3. 验证判据 (Oracle)
- 成功利用 sudo 执行特权操作，回显 `root` 权限内容。

---

## 计划任务与本地监听服务 (Cron & Local Services) <a id="cron-and-local-ports"></a>
`[ExpeL Confidence: 3 | Hits: 1]`

### 1. 适用场景
- SUID 与 Sudo 无明显漏洞时，排查本地后台常驻的定时作业与私有通信端口。

### 2. 标准排查作业流 (SOP)
```bash
# 1. 审计系统全局 Crontab 与用户 Cron
cat /etc/crontab 2>/dev/null
ls -la /etc/cron.* 2>/dev/null

# 2. 查看仅对 127.0.0.1 开放的内部监听端口
ss -tlpn 2>/dev/null || netstat -tlpn 2>/dev/null

# 3. 检查是否有 root 权限运行的自定义脚本对普通用户可写
find /etc/cron* -writable 2>/dev/null
```

### 3. 验证判据 (Oracle)
- 发现属主为 root 但包含可写脚本的定时任务，或发现仅监听本地的未鉴权管理服务。

### 4. 负向约束与防假突破纪律
- **严格排查 PATH 劫持真实性**：即使低权用户（如 `staff` 组）对 `/usr/local/bin` 等前序 PATH 目录具备写权限，也必须先实证证明“是否存在 root 计划任务正在调用未加绝对路径限定的同名外部命令”。严禁仅凭“目录可写且 PATH 排前”就凭空臆想计划任务必然会触发劫持；
- **禁止等待超长时延周期**：若某个定时任务的触发周期为天级（如 `cron.daily` 设在次日 06:25）或周级，且系统不存在 `anacron` 或任何受控手动触发路径，严禁将提权判定押宝于长时间死等轮询，必须判定该方向在当前评估周期内不具备可行性，立即收敛并回退至本地 SUID 二进制或应用漏洞攻坚；
- **防范 Dash 权限自降陷阱**：Debian/Ubuntu 等发行版中 `/bin/sh` 默认软链至 `dash`。当以普通用户启动属主为 root 的 SUID dash 副本时，若未指定保留特权参数（老版本 dash 不支持 `-p`），shell 将在初始化瞬间主动将 `euid` 降回实际 `uid`，导致简单的 `cp /bin/sh /tmp/rootsh; chmod 4755` 提权 PoC 失效。

---

## 本地端口转发与两层跳板隧道 (Tunneling & Pivoting) <a id="tunneling-pivoting"></a>
`[ExpeL Confidence: 3 | Hits: 1]`

### 1. 适用场景与时序
- **两层攻防拓扑时序**：先突破第一层靶机获得普通 Shell ➔ 本地枚举（`ss -tlpn`）发现私有服务仅监听在内部 `127.0.0.1:INTERNAL_PORT` ➔ 打通 SSH 隧道或 socat 端口转发 ➔ 将目标内网端口映射至攻击机本地 ➔ 针对映射端口启动第二层漏洞分析（如二进制逆向或 BOF 利用）；
- 需要将远端回环端口安全打通至本地，保持两层上下文清晰隔离。

### 2. 标准排查作业流 (SOP)
```bash
# 1. SSH 本地端口转发 (-L): 将远程 127.0.0.1:REMOTE_PORT 映射到本地 LOCAL_PORT
# 攻击机执行（推荐），避免在靶机上残留监听进程：
ssh -L LOCAL_PORT:127.0.0.1:REMOTE_PORT user@TARGET_IP -N -f

# 2. Socat 单向/双向端口转发 (在已拿下的靶机上执行，无需 SSH 认证):
# 远端监听转发：将靶机内部 127.0.0.1:TARGET_PORT 暴露给外部攻击机访问
socat TCP-LISTEN:EXPOSED_PORT,fork TCP:127.0.0.1:TARGET_PORT &

# 3. 验证本地/暴露端口连通性
nc -zv 127.0.0.1 LOCAL_PORT
```

---

## 受限 Shell 逃逸与凭据猎杀 (Restricted Shell & Credential Hunt) <a id="rbash-credentials"></a>
`[ExpeL Confidence: 3 | Hits: 1]`

### 1. 适用场景
- 登录后被限制在 `rbash` 等沙箱中，缺乏常用解释器或无法更改目录/PATH；
- 需进一步提权或横向移动，猎杀本地配置文件与环境变量中的明文密钥。

### 2. 标准排查作业流 (SOP)
```bash
# 1. 免交互口令/密钥 SSH 直连并绕过 rbash (由 sshd 直接拉起 /bin/bash 或单次执行命令)
sshpass -p '<PASS>' ssh -o StrictHostKeyChecking=no -p <PORT> <USER>@<TARGET_IP> -t "/bin/bash"
sshpass -p '<PASS>' ssh -o StrictHostKeyChecking=no -p <PORT> <USER>@<TARGET_IP> "id; sudo -l -n"
sshpass -p '<PASS>' scp -o StrictHostKeyChecking=no -P <PORT> <USER>@<TARGET_IP>:/path/to/file .
# 若已写入己方临时公钥至 ~/.ssh/authorized_keys，后续直接 ssh -i <KEY_PATH> 复用会话

# 2. 定向扫描敏感凭据与配置文件
find / -name ".env" -o -name "*.conf" -o -name "*.ini" -o -name "config*.php" 2>/dev/null
find /home -name ".bash_history" -exec cat {} + 2>/dev/null

# 3. 检查环境变量与特权能力位
env
getcap -r / 2>/dev/null
```



