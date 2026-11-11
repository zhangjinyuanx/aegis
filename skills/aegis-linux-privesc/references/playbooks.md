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

# 2. 若存在 (ALL : ALL) ALL 或特定命令带 NOPASSWD:
# 检索 GTFOBins 查看对应的 sudo 利用参数
```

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

