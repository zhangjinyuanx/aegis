# 入侵日志审计参考手册 (Log Review Playbooks)
> 维护说明：本手册为 Aegis 通用战术参考，命令以本机 Kali 工具链实测为准；修改请同步 SKILL.md 索引与 docs/designs/60-常规渗透测试技能缺漏审计与参考库补全方案.md。

---

## 未授权遍历轨迹审计 (Access Log Forensics) <a id="unauthorized-traversal"></a>
`[ExpeL Confidence: 3 | Hits: 2]`

### 1. 适用场景
- 访问日志在短时间内出现连续递增数字或规律字典序参数请求；
- 请求缺乏 Cookie 或 Authorization 头部记录，但后端返回 `HTTP 200`。

### 2. 探测与分析模式
```bash
# 1. 提取针对特定敏感路径的访问日志并过滤 200 状态
cat "<LOG_FILE>" | grep -E "(/api/|/admin/|<SENSITIVE_PATH>)" | grep " 200 " | head -n 20

# 2. 统计访问频次最高的客户端
cat "<LOG_FILE>" | awk '{print $1}' | sort | uniq -c | sort -nr | head -n 5
```

### 3. 验证判据
- 提取出的序列具有递增遍历特征，且返回字节数证明返回了实体数据而非空响应。

### 4. 注意事项与限制
- 导出证据时必须对日志中包含的真实口令、Token 进行脱敏。

---

## 反证自检与候选关闭规范 (Counterevidence) <a id="counterevidence"></a>
`[ExpeL Confidence: 3 | Hits: 2]`

### 1. 适用场景
- 对候选漏洞假说进行结项裁决或日志定性。

### 2. 核心规则 (借鉴自 Strix Counterevidence)
所有候选漏洞必须归入以下三大闭环状态之一：
1. `confirmed`: 具备现场可复现的完整证据链（请求、响应、SHA-256 原件）；
2. `ruled_out`: 能指名具体的防御控制措施（Named Control）使其无法被利用；
3. `open_proof_gap`: 存在疑点但现场无法复现，也无法证明有控制措施防御，如实标记为“存疑”，严禁私自降级为安全。

```bash
# 验证候选接口是否具有防御性响应头
curl -s -i "http://<TARGET_HOST>:<PORT>/api/candidate" | grep -iE 'x-frame-options|content-security-policy|waf|forbidden'
```

### 3. 验证判据
- 明确指出具体防御拦截点与规则，或证实漏洞真实被利用。

### 4. 注意事项与限制
- 严禁“通用性信任”（如“系统使用了知名框架所以必定安全”），每一项排除必须针对具体路径核验。
