# 网络与资产侦察参考手册 (Reconnaissance Playbooks)

> 整理自 Strix 工具规范与实战扫描模式，采用 ExpeL 规则状态机持续维护。

---

## Nmap 端口与服务扫描 (Nmap) <a id="nmap-workflow"></a>
`[ExpeL Confidence: 3 | Hits: 2]`

### 适用场景
- 获得新目标 IP/域名，需要快速梳理网络边界与开放服务。

### 探测与测试模式
- **Pass 1 快速排查**: 跳过反向 DNS 与 ping，限制超时；
- **Pass 2 精准打靶**: 针对开放端口执行服务版本探测与 NSE 探测。

```bash
# Pass 1: 极速端口探测
nmap -n -Pn --open --top-ports 100 -T4 --max-retries 1 --host-timeout 90s <TARGET_IP> -oG - | awk '/Ports:/{print $0}'

# Pass 2: 服务版本探测
nmap -n -Pn -sV -p <PORTS> --host-timeout 120s --script-timeout 30s <TARGET_IP>
```

### 验证判据
- 输出具体端口与服务名称（如 `80/tcp open http Apache httpd 2.4.49`）。

### 注意事项与限制
- 必须携带 `--host-timeout`，NSE 脚本必须携带 `--script-timeout 30s`，防止任务挂死。

---

## FFUF 路径与端点探测 (FFUF) <a id="ffuf-fuzzing"></a>
`[ExpeL Confidence: 2 | Hits: 1]`

### 适用场景
- Web 服务开放，但根路径无明显链接或需要发现敏感端点。

### 探测与测试模式
```bash
# 常见端点模糊探测，限制超时与速率
ffuf -u "http://<TARGET_HOST>:<PORT>/FUZZ" -w /usr/share/wordlists/dirb/common.txt -mc 200,301,302,401,403 -timeout 5 -t 10
```

### 验证判据
- 发现返回 `200` 或 `301/302` 的有效子路径（如 `/admin`, `/api`, `/v/`）。

### 注意事项与限制
- 严格限制并发数（`-t 10`），防止影响靶机正常运行。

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
