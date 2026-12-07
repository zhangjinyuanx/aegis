---
name: log-audit
description: "主机访问日志审计与反证核查"
---

# 日志审计与反证核查

- **抓异常遍历轨迹**：过滤短时间连续递增请求、`200` 状态与无 Cookie/Authorization 访问记录，统计高频来源 IP，输出前必须脱敏口令与 Token。
- **候选三态归因（禁通用性信任）**：① `confirmed`（完整请求响应实证）② `ruled_out`（必须指名具体防御控件/拦截规则）③ `open_proof_gap`（存疑，禁私自标为安全）。

```bash
grep -E "(/api/|/admin/|<PATH>)" "<LOG_FILE>" | grep " 200 " | head -n 20
awk '{print $1}' "<LOG_FILE>" | sort | uniq -c | sort -nr | head -n 5
curl -s -i "http://<HOST>:<PORT>/api/candidate" | grep -iE 'x-frame-options|content-security-policy|waf|forbidden'
```
- **判据**：给出精确日志证据链或指名具体防御控制点，绝不凭“用了知名框架”直接排除风险。

