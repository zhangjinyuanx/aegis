# 网络与资产侦察参考手册 (Reconnaissance Playbooks)

> 整理自 Strix 工具规范与实战扫描模式，采用 ExpeL 规则状态机持续维护。

---

## Nmap 端口与服务扫描 (Nmap) <a id="nmap-workflow"></a>
`[ExpeL Confidence: 3 | Hits: 2]`

### 适用场景
- 获得新目标 IP/域名，需要快速梳理网络边界与开放服务。

### 探测与测试模式
- **Pass 1 快速排查**: 跳过反向 DNS 与主机发现，排查 Top 1000 常用业务端口，限制超时与重试；
- **Pass 2 精准打靶**: 针对开放端口执行服务版本探测与 NSE 探测。

```bash
# Pass 1: Top 1000 常用端口探测 (限制超时 90s，单次重试防止任务挂死)
nmap -sT -n -Pn --open --top-ports 1000 -T4 --max-retries 1 --host-timeout 90s <TARGET_IP> -oG - | awk '/Ports:/{print $0}'

# Pass 2: 服务版本探测 (针对具体开放端口)
nmap -sT -n -Pn -sV -p <PORTS> --host-timeout 120s --script-timeout 30s <TARGET_IP>
```

### 验证判据
- 输出具体端口与服务名称（如 `80/tcp open http Apache httpd 2.4.49`）。

### 注意事项与限制
- 必须携带 `--host-timeout`，NSE 脚本必须携带 `--script-timeout 30s`，防止任务挂死；
- 即使 Top 1000 已扫出常规 HTTP 端口，对多服务/CTF 主机仍应执行限速全端口补充探测，避免遗漏非标准端口上的 SSH、管理面板或私有 Web API：
  `nmap -sT -n -Pn --open -p- --min-rate 1000 -T4 --host-timeout 180s <TARGET_IP>`。

---

## 自定义非 HTTP 服务指纹探测 (Service Fingerprinting) <a id="service-fingerprinting"></a>
`[ExpeL Confidence: 3 | Hits: 1]`

### 适用场景
- Nmap 扫描到非常规高位端口（如 9999, 1337 等）开放，识别结果为 `unknown` 或 `tcpwrapped`；
- 目标为基于原始 TCP Socket 交互的私有服务、控制台或回显程序。

### 探测与测试模式
```bash
# 1. 尝试原始连接并触发握手 Banner (发送换行或空输入)
nc -vn -w 3 <TARGET_IP> <PORT>

# 2. 发送标准通用探针 (探测是否为类文本或交互式终端)
printf "HELP\n" | nc -w 3 <TARGET_IP> <PORT>
printf "INFO\n" | nc -w 3 <TARGET_IP> <PORT>
printf "VERSION\n" | nc -w 3 <TARGET_IP> <PORT>

# 3. 使用 Nmap 专用服务探针
nmap -n -Pn -sV --version-intensity 9 -p <PORT> <TARGET_IP>
```

### 验证判据
- 目标输出明确的交互提示符（如 `>>`, `Enter name:`, `Welcome to ...`）或特定的返回协议头。


---

## FFUF 路径与端点探测 (FFUF) <a id="ffuf-fuzzing"></a>
`[ExpeL Confidence: 2 | Hits: 1]`

### 适用场景
- Web 服务开放，但根路径无明显链接或需要发现敏感端点。

### 探测与测试模式
```bash
# 常见端点模糊探测（非交互输出 + 低并发防压垮单线程服务；区分大小写场景改用 raft-small-words.txt）
ffuf -noninteractive -u "http://<TARGET_HOST>:<PORT>/FUZZ" -w /usr/share/wordlists/dirb/common.txt -mc 200,301,302,401,403 -timeout 5 -t 10

# 遇 HTTP 401/403 并取得凭据后，必须带认证重扫 robots.txt 与敏感路径
AUTH_B64=$(printf '%s:%s' '<USER>' '<PASS>' | base64 -w0)
curl -sS -u "<USER>:<PASS>" "http://<TARGET_HOST>:<PORT>/robots.txt"
ffuf -noninteractive -u "http://<TARGET_HOST>:<PORT>/FUZZ" -H "Authorization: Basic $AUTH_B64" -w /usr/share/wordlists/dirb/common.txt -mc 200,301,302,403 -timeout 5 -t 10
```

### 验证判据
- 发现返回 `200` 或 `301/302` 的有效子路径（如 `/admin`, `/api`, `/v/`）。

### 注意事项与限制
- `ffuf` 默认并发高达 `-t 40`，打单线程静态服务（如 `SimpleHTTP`）会严重排队阻塞，**必须显式限 `-t 10`**；若单字典扫描预计超过 2 分钟，直接给 `bash` 传够 `timeoutMs` 一次跑完，不要人为用过小的 `-maxtime` 腰斩扫描再从头重跑；
- 常规字典不盲目挂多 `-e` 后缀放大 7 倍请求数；命中少即如实登记结项，严禁擅自改跑 8 万行大字典（`dirbuster`）；需要大小写覆盖时优先用 `/usr/share/seclists/Discovery/Web-Content/raft-small-words.txt`；
- **默认首页陷阱**：目录存在 `index.html` 时，`GET /` 只返回网页源码而不展示目录列表，**绝不能因为根路径没看到 `Directory listing` 就误判根目录没有其他兄弟子目录**。

---

## Searchsploit 本地漏洞检索 (Searchsploit) <a id="searchsploit-offline"></a>
`[ExpeL Confidence: 3 | Hits: 2]`

### 适用场景
- 已通过 Nmap 或 HTTP 响应头识别出明确的软件与版本号。

### 探测与测试模式
```bash
# 本地离线检索已知 PoC
searchsploit "Apache 2.4.49" --json | jq -r '.RESULTS_EXPLOIT[] | {Title: .Title, Path: .Path, EDB_ID: ."EDB-ID"}'
```

### 验证判据
- 获取本地 PoC 脚本路径（如 `/usr/share/exploitdb/exploits/multiple/webapps/50383.sh`）。

### 注意事项与限制
- 采纳 ARTEX 铁律：检索出的 PoC 仅作参考，严禁未经验证直接当漏洞上报。
