# 网络与资产侦察参考手册 (Reconnaissance Playbooks)
> 维护说明：本手册为 Aegis 通用战术参考，命令以本机 Kali 工具链实测为准；修改请同步 SKILL.md 索引与 docs/designs/60-常规渗透测试技能缺漏审计与参考库补全方案.md。

---

## Nmap 端口与服务扫描 (Nmap) <a id="nmap-workflow"></a>
`[ExpeL Confidence: 3 | Hits: 2]`

### 1. 适用场景
- 获得新目标 IP/域名，需要快速梳理网络边界与开放服务。

### 2. 探测与测试模式
- **Pass 1 快速排查**: 跳过反向 DNS 与主机发现，排查 Top 1000 常用业务端口，限制超时与重试（不开 `-sV`）；
- **Pass 2 按需版本补充**: **必须先用下方 `nc -vn -w 2` 对所有开放端口取完原始 Banner 后**，仅对仍需识别组件版本的端口按需执行 `-sV`。

```bash
# Pass 1: Top 1000 常用端口探测 (限制超时 90s，单次重试防止任务挂死，不加 -sV)
nmap -sT -n -Pn --open --top-ports 1000 -T4 --max-retries 1 --host-timeout 90s <TARGET_IP> -oG - | awk '/Ports:/{print $0}'

# Pass 2: 按需服务版本探测 (仅在已通过 nc 取完各端口原始 Banner 后执行)
nmap -sT -n -Pn -sV -p <PORTS> --host-timeout 120s --script-timeout 30s <TARGET_IP>
```

### 3. 验证判据
- 输出具体端口与服务名称（如 `80/tcp open http Apache httpd 2.4.49`）。

### 4. 注意事项与限制
- 必须携带 `--host-timeout`，NSE 脚本必须携带 `--script-timeout 30s`，防止任务挂死；
- 即使 Top 1000 已扫出常规 HTTP 端口，对多服务/CTF 主机仍应执行限速全端口补充探测，避免遗漏非标准端口上的 SSH、管理面板或私有 Web API：
  `nmap -sT -n -Pn --open -p- --min-rate 1000 -T4 --host-timeout 180s <TARGET_IP>`。

---

## 自定义非 HTTP 服务指纹探测 (Service Fingerprinting) <a id="service-fingerprinting"></a>
`[ExpeL Confidence: 3 | Hits: 1]`

### 1. 适用场景
- **所有** Nmap 新发现的开放 TCP 端口（无论高低位，低位端口同样可能是脆弱单线程或非标自定义服务），以及识别结果为 `unknown` / `tcpwrapped` 的端口；
- 目标为基于原始 TCP Socket 交互的私有服务、控制台或回显程序。

### 2. 探测与测试模式
```bash
# 1. 对所有开放端口先单独执行原始连接并读取完整欢迎 Banner（先于 nmap -sV；先读回显再决定协议）
nc -vn -w 2 <TARGET_IP> <PORT> < /dev/null

# 2. 单条持久连接两步交互（当首行是门禁/角色引导句时，在同一条连接内先发原样关键词再发 HELP 枚举菜单）
printf "HELP\n" | nc -w 3 <TARGET_IP> <PORT>
printf "<ROLE_OR_TOKEN>\nHELP\n" | nc -w 3 <TARGET_IP> <PORT>

# 3. 交互菜单文件操作与命令注入探测（遇到文件读取/下载提示如 VIEW / FILE / DOWNLOAD 时，依次测绝对路径、相对穿越与命令分隔符）
(printf "<ROLE_OR_TOKEN>\n"; sleep 0.3; printf "<FILE_CMD>\n"; sleep 0.3; printf "/etc/passwd\n"; sleep 0.5) | nc -w 3 <TARGET_IP> <PORT>
(printf "<ROLE_OR_TOKEN>\n"; sleep 0.3; printf "<FILE_CMD>\n"; sleep 0.3; printf ";id\n"; sleep 0.5) | nc -w 3 <TARGET_IP> <PORT>

# 4. 确认 SSH 真实支持的认证方法（区分仅公钥 vs keyboard-interactive/password 及旧主机密钥兼容）
nmap -n -Pn -p <PORT> --script ssh-auth-methods --script-timeout 15s <TARGET_IP>
# 若仅允许 keyboard-interactive 或提示 no matching host key，尝试：
# ssh -p <PORT> -o PreferredAuthentications=keyboard-interactive -o HostKeyAlgorithms=+ssh-rsa <USER>@<TARGET_IP>
```

### 3. 验证判据
- 目标输出明确的交互提示符（如 `>>`, `Enter name:`, `Welcome to ...`）或特定的返回协议头。


---

## FFUF 路径与端点探测 (FFUF) <a id="ffuf-fuzzing"></a>
`[ExpeL Confidence: 2 | Hits: 1]`

### 1. 适用场景
- Web 服务开放，但根路径无明显链接或需要发现敏感端点。

### 2. 探测与测试模式
```bash
# 常见端点模糊探测（非交互输出 + 低并发防压垮单线程服务；区分大小写场景改用 raft-small-words.txt）
ffuf -noninteractive -u "http://<TARGET_HOST>:<PORT>/FUZZ" -w /usr/share/wordlists/dirb/common.txt -mc 200,301,302,401,403 -timeout 5 -t 10

# 遇 HTTP 401/403 并取得凭据后，必须带认证重扫 robots.txt 与敏感路径
AUTH_B64=$(printf '%s:%s' '<USER>' '<PASS>' | base64 -w0)
curl -sS -u "<USER>:<PASS>" "http://<TARGET_HOST>:<PORT>/robots.txt"
ffuf -noninteractive -u "http://<TARGET_HOST>:<PORT>/FUZZ" -H "Authorization: Basic $AUTH_B64" -w /usr/share/wordlists/dirb/common.txt -mc 200,301,302,403 -timeout 5 -t 10
```

### 3. 验证判据
- 发现返回 `200` 或 `301/302` 的有效子路径（如 `/admin`, `/api`, `/v/`）。

### 4. 注意事项与限制
- `ffuf` 默认并发高达 `-t 40`，打单线程静态服务（如 `SimpleHTTP`）会严重排队阻塞，**必须显式限 `-t 10`**；若单字典扫描预计超过 2 分钟，直接给 `bash` 传够 `timeoutMs` 一次跑完，不要人为用过小的 `-maxtime` 腰斩扫描再从头重跑；
- **大词表与 `-e` 互斥**：使用 `/usr/share/seclists/Discovery/Web-Content/raft-small-words.txt`（~4.3 万词）时**严禁再叠加 `-e` 扩展名**（少量后缀也会放大至十万级请求）；确需 `-e` 试探少量扩展名时仅配 `common.txt` 级小字典；命中少即如实登记结项，严禁擅自改跑 8 万行大字典（`dirbuster`）；
- **默认首页陷阱**：目录存在 `index.html` 时，`GET /` 只返回网页源码而不展示目录列表，**绝不能因为根路径没看到 `Directory listing` 就误判根目录没有其他兄弟子目录**。

---

## 虚拟主机、子域与 DNS 线索 (Vhost & DNS Enumeration) <a id="vhost-dns-enum"></a>

### 1. 适用场景
- 同一 IP 上疑似托管多个站点（同 IP 不同内容、TLS 通配证书、响应头泄露内部主机名），或任务给了域名但只访问了 IP；
- 目录枚举已穷尽、根路径只有默认页时，**vhost 是最后一块低成本面**。

### 2. 探测与测试模式
```bash
# 1. 建基线：用一个必然不存在的 Host 取默认响应（状态码/长度/哈希）
curl -s -o /tmp/vh_base -w 'code=%{http_code} size=%{size_download}\n' -m 6 \
  -H 'Host: nonexistent.invalid' "http://<TARGET_IP>:<PORT>/"
sha256sum /tmp/vh_base

# 2. Host 头爆破（按基线长度过滤；HTTPS 加 -k）
ffuf -noninteractive -u "http://<TARGET_IP>:<PORT>/" \
  -H "Host: FUZZ.<DOMAIN>" \
  -w /usr/share/seclists/Discovery/DNS/subdomains-top1million-5000.txt \
  -mc all -fs <BASELINE_SIZE> -timeout 5 -t 20 -of json -o /tmp/vhost.json

# 3. HTTPS 通配证书 / SAN 线索（弱证书同样要 -k）
openssl s_client -connect <TARGET_IP>:<PORT> -servername <DOMAIN> </dev/null 2>/dev/null \
  | openssl x509 -noout -text | grep -A2 'Subject Alternative Name'

# 4. 响应头泄露内部主机名（发现即写入 /etc/hosts 再访问）
curl -sI -m 6 "http://<TARGET_IP>:<PORT>/" | grep -Ei 'x-backend|x-forwarded|x-served-by|x-upstream|server|location'

# 5. 无 ffuf 时的 shell 循环
for sub in admin dev api portal dashboard staging git internal; do
  code=$(curl -s -o /dev/null -w '%{http_code}:%{size_download}' -m 5 -H "Host: ${sub}.<DOMAIN>" "http://<TARGET_IP>:<PORT>/")
  echo "$sub -> $code"
done

# 6. DNS 侧：解析与区传送（有权威 NS 时）
dig +short A <DOMAIN>
dig +short NS <DOMAIN>
dig AXFR <DOMAIN> @<NS_IP> | head -50
```

### 3. 验证判据
- 某 Host 返回的状态码/长度/哈希与基线**明显不同**，且用 `curl` 单发可复现；
- 返回 `401 WWW-Authenticate: Basic realm="..."` 的 vhost 是高价值线索（独立管理面），随后转 `credential-attack`；
- `AXFR` 返回完整区记录才算区传送成功（`Transfer failed` 为正常拒绝）。

### 4. 注意事项与限制
- 只比「长度」会被压缩/时间戳干扰，**必须同时比对哈希**；命中后再人工复核一次；
- Host 爆破字典优先 5000 条级别，禁止直接上 10 万级大字典；
- 命中 vhost 后先把映射写入 `/etc/hosts`（或持续带 `-H "Host:"`），避免后续工具丢失 Host 头；
- 区传送与子域枚举仅限授权域名，禁止对第三方域名扩散；
- **止损线（必须执行）**：当已测 ≥20 个 Host 变体（含 dictionary 主要候选词）且状态码/长度/哈希全部与基线一致时，判定该 IP 无 vhost 路由，**停止该方向**，严禁换更大字典重跑；若响应头或 TLS SAN 已给出具体候选名，只补测这些名字，不再盲爆。

---

## 源码、备份与版本库泄露 (Source & Backup Disclosure) <a id="source-disclosure"></a>
`[ExpeL Confidence: 2 | Hits: 0]`

### 1. 适用场景
- 目录枚举已发现 `/backup/`、`/static/`、`/download/` 等可疑目录，或站点像“直接部署在源码目录”；
- 需要确认 `.git`/`.svn`/`.hg`、编辑器临时文件、备份压缩包是否可读。

### 2. 标准排查作业流 (SOP)

```bash
# 1) 低成本定点探测：只记状态码/长度，不下载大文件
for p in /.git/HEAD /.git/config /.svn/entries /.hg/requires /.DS_Store \
         /.env /config.php.bak /index.php~ /.index.php.swp /backup.zip \
         /www.zip /site.tar.gz /db.sql /composer.json /package.json; do
  printf '%-22s ' "$p"
  curl -s -o /dev/null -w '%{http_code} %{size_download}\n' -m 5 "http://<HOST>:<PORT>$p"
done
```

```bash
# 2) .git 命中：先取 HEAD/config 判断是否为真仓库
curl -s -m 5 "http://<HOST>:<PORT>/.git/HEAD"      # 期望: ref: refs/heads/main
curl -s -m 5 "http://<HOST>:<PORT>/.git/config"    # 含 remote/url 更可信
# 优先用 git-dumper（若已安装）：git-dumper http://<HOST>:<PORT>/.git/ /tmp/gitdump
# 无 git-dumper 时先试哑协议克隆：
git clone --no-checkout "http://<HOST>:<PORT>/.git" /tmp/gitdump 2>&1 | tail -3
# 克隆成功后只做历史检索，不检出大目录：
git -C /tmp/gitdump log -S 'password' --all --oneline | head -10
git -C /tmp/gitdump log -p --all 2>/dev/null | grep -iE 'secret|token|passwd' | head -10
```

```bash
# 3) 备份文件/目录：小字典 + 少量扩展名（禁止大字典叠 -e）
ffuf -noninteractive -u "http://<HOST>:<PORT>/FUZZ" \
  -w /usr/share/wordlists/dirb/common.txt -e .bak,.old,.zip,.tar.gz,.sql,.swp \
  -mc 200,301,302,403 -fs <BASELINE_SIZE> -t 10 -timeout 5 -of json -o /tmp/backup.json

# 4) .DS_Store 泄露文件名：直接 strings 提取
curl -s -m 8 "http://<HOST>:<PORT>/.DS_Store" -o /tmp/ds.bin && strings -a /tmp/ds.bin | head -30
```

### 3. 验证判据 (Oracle)
- `.git/HEAD` 返回 `ref: refs/heads/...` 且 `.git/config` 含 `[core]` → 真仓库；
- 备份文件返回 200 且 `file`/`head` 确认是源码或压缩包；
- `.DS_Store` 能还原出目录内文件名（用于二次定点访问）。

### 4. 注意事项与限制
- 只做只读拉取：**严禁**向目标写文件、提交 commit、执行 `git checkout` 之外的改动；
- 仓库可能很大：先 `--no-checkout`，检索用 `grep`/`git log -S`，禁止把全量源码读进上下文；
- `/.git/HEAD` 返回 404 不代表没有 VCS，换 `.svn/entries`、`.hg/requires` 再试；
- 备份字典优先 `common.txt` 级小字典，避免 `-e` 把请求放大到十万级。
