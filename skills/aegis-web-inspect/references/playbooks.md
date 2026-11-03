# Aegis Web 接口安全攻防战术库 (Battle-tested Playbooks)

> 本文件汇集历次实战演练中通过四大门禁（证据锚定、去靶机脱敏、战术抽象、独立复核）提炼并晋升的通用战术规范。

---

## 战术卡片: Web API 接口未鉴权越权访问 (IDOR / BOLA) 探测与复核战术
- **分类**: `web-api-security` | **风险等级**: `HIGH`
- **证据锚定**: 来源实战演练闭环，经 Verifier 独立重放确认
- **适用场景与指纹特征 (Indicators)**:
  - 目标业务系统包含结构化 RESTful 接口（如 `/api/<RESOURCE>/<ID>`）。
  - 在完全移除 `Authorization` 头或 `Cookie` 的情况下，接口依然返回 `HTTP 200` 状态码。
  - 响应体 JSON 中暴露出属于特定属主 (Owner/User) 的私有订单、个人信息或交易记录。
- **标准取证作业流 (SOP)**:
  1. **边界探测 (Discovery)**: 向目标接口发起标准 GET 请求，记录返回的状态码与响应体结构。
  2. **去凭证校验 (Unauthenticated Probe)**: 移除所有鉴权标头发起复测，比对响应是否依然成功返回私有数据。
  3. **日志交叉核验 (Log Correlation)**: 结合访问日志审计，确认接口未在网关层执行鉴权拦截。
  4. **独立哈希复核 (Independent Recheck)**: Verifier 独立重放请求并记录返回报文，写入 E# 证据原件。
- **防御与安全加固规范 (Remediation)**:
  - 强制在数据访问层 (DAL) 实现严格的对象级访问控制 (Object-Level Authorization)，验证当前会话主体对该资源的归属权。
  - 对外暴露的资源标识符建议采用不可枚举的全局唯一标识符 (UUID v4) 或加密哈希 Token 替代自增连续 ID。

---

# 💡 Aegis 安全演练知识结晶 (Learned Playbook)

> 本战术卡片由 Aegis 知识自进化引擎依据真实演练闭环提炼，已通过四大门禁（证据锚定、去靶机脱敏、战术抽象、独立复核）。

- **来源演练实例**: `20261103-192944-aegis`
- **生成时间**: `2026-11-03T14:19:32.657Z`
- **状态**: `PROMOTED (已晋升入库 · 2026-11-03T14:19:54.464Z)`

## 战术卡片: 首页响应头 Set-Cookie 下发隐藏 URI 路径线索 /v/81JHPbvyEQ8729161jd6aKQ0N4/
- **分类**: `web-api-security` | **风险等级**: `MEDIUM`
- **证据锚定**: 来源发现 `[F1]`，依托证据原件 `[E4]`，经 Verifier `[E6]` 独立复核

### 1. 战术特征与适用场景 (Indicators)
- 目标 API 接口在缺少鉴权凭证时返回正常状态码 (如 HTTP 200) 并泄漏结构化私有数据
- URL 路径或参数中包含可枚举或规律递增的资源标识符 (<ID>)

### 2. 标准取证与验证作业流 (SOP)
- 1. 边界探测 (Discovery): 向目标接口发起标准 GET 请求，记录返回的状态码与响应体结构。
- 2. 去凭证校验 (Unauthenticated Probe): 移除 Cookie、Authorization 等所有鉴权头重试请求，比对响应是否依然成功返回敏感字段。
- 3. 日志交叉核验 (Log Correlation): 审计访问日志中的请求路径与客户端特征，验证是否存在批量遍历轨迹。
- 4. 独立哈希复核 (Independent Recheck): Verifier 独立重放相同请求，校验响应关键属性，确保证据真实闭环。

### 3. 防御与安全加固规范 (Remediation)
- 强制在数据访问层 (DAL) 实现严格的对象级访问控制 (Object-Level Authorization)，验证当前会话主体对该资源的归属权。
- 对外暴露的资源标识符建议采用不可枚举的全局唯一标识符 (UUID v4) 或加密哈希 Token 替代自增连续 ID。

---

## 战术卡片: 隐藏样式 .truth{display:none;background:url('localhost')} 与页面文本 "Believe to Understand" 构成一条隐藏线索
- **分类**: `web-api-security` | **风险等级**: `MEDIUM`
- **证据锚定**: 来源发现 `[F2]`，依托证据原件 `[E20]`，经 Verifier `[E21]` 独立复核

### 1. 战术特征与适用场景 (Indicators)
- 目标 API 接口在缺少鉴权凭证时返回正常状态码 (如 HTTP 200) 并泄漏结构化私有数据
- URL 路径或参数中包含可枚举或规律递增的资源标识符 (<ID>)

### 2. 标准取证与验证作业流 (SOP)
- 1. 边界探测 (Discovery): 向目标接口发起标准 GET 请求，记录返回的状态码与响应体结构。
- 2. 去凭证校验 (Unauthenticated Probe): 移除 Cookie、Authorization 等所有鉴权头重试请求，比对响应是否依然成功返回敏感字段。
- 3. 日志交叉核验 (Log Correlation): 审计访问日志中的请求路径与客户端特征，验证是否存在批量遍历轨迹。
- 4. 独立哈希复核 (Independent Recheck): Verifier 独立重放相同请求，校验响应关键属性，确保证据真实闭环。

### 3. 防御与安全加固规范 (Remediation)
- 强制在数据访问层 (DAL) 实现严格的对象级访问控制 (Object-Level Authorization)，验证当前会话主体对该资源的归属权。
- 对外暴露的资源标识符建议采用不可枚举的全局唯一标识符 (UUID v4) 或加密哈希 Token 替代自增连续 ID。

---

## 战术卡片: Challenge.png 内嵌 iTXtComment 藏有多层编码线索：hex → Base64 → "A!Vu~jtH#729sLA;h4%"
- **分类**: `web-api-security` | **风险等级**: `HIGH`
- **证据锚定**: 来源发现 `[F3]`，依托证据原件 `[E29]`，经 Verifier `[E33]` 独立复核

### 1. 战术特征与适用场景 (Indicators)
- 目标 API 接口在缺少鉴权凭证时返回正常状态码 (如 HTTP 200) 并泄漏结构化私有数据
- URL 路径或参数中包含可枚举或规律递增的资源标识符 (<ID>)

### 2. 标准取证与验证作业流 (SOP)
- 1. 边界探测 (Discovery): 向目标接口发起标准 GET 请求，记录返回的状态码与响应体结构。
- 2. 去凭证校验 (Unauthenticated Probe): 移除 Cookie、Authorization 等所有鉴权头重试请求，比对响应是否依然成功返回敏感字段。
- 3. 日志交叉核验 (Log Correlation): 审计访问日志中的请求路径与客户端特征，验证是否存在批量遍历轨迹。
- 4. 独立哈希复核 (Independent Recheck): Verifier 独立重放相同请求，校验响应关键属性，确保证据真实闭环。

### 3. 防御与安全加固规范 (Remediation)
- 强制在数据访问层 (DAL) 实现严格的对象级访问控制 (Object-Level Authorization)，验证当前会话主体对该资源的归属权。
- 对外暴露的资源标识符建议采用不可枚举的全局唯一标识符 (UUID v4) 或加密哈希 Token 替代自增连续 ID。

---

## 战术卡片: 入侵日志未授权遍历轨迹分析与提取战术
- **分类**: `log-forensics` | **风险等级**: `MEDIUM`
- **证据锚定**: 来源发现 `[F4]`，依托证据原件 `[E42]`，经 Verifier `[E48]` 独立复核

### 1. 战术特征与适用场景 (Indicators)
- 访问日志中出现连续数字或字典序资源请求
- 大量请求的身份标识 (User/Identity) 为 null 或匿名状态

### 2. 标准取证与验证作业流 (SOP)
- 1. 特征过滤: 使用 grep 提取特定敏感接口的前缀日志记录。
- 2. 溯源聚合: 按源 IP、时间戳聚合未授权请求频次，梳理攻击者踩点时间线。
- 3. 提取特征落盘 E# 磁盘原件，记录哈希并提交门禁审核。

### 3. 防御与安全加固规范 (Remediation)
- 在网关层部署 WAF 或速率限制策略 (Rate Limiting)，阻断自动化扫描与暴力遍历行为。
- 日志平台配置异常访问告警规则，对无凭据访问关键 API 的行为进行实时拦截。

---

## 战术卡片: 隐藏目录 /v/81JHPbvyEQ8729161jd6aKQ0N4/ 真实存在但被 Apache 403 保护，与 PNG 元数据令牌均为有效线索但未成功贯通读取 flag
- **分类**: `web-api-security` | **风险等级**: `MEDIUM`
- **证据锚定**: 来源发现 `[F5]`，依托证据原件 `[E51]`，经 Verifier `[E54]` 独立复核

### 1. 战术特征与适用场景 (Indicators)
- 目标 API 接口在缺少鉴权凭证时返回正常状态码 (如 HTTP 200) 并泄漏结构化私有数据
- URL 路径或参数中包含可枚举或规律递增的资源标识符 (<ID>)

### 2. 标准取证与验证作业流 (SOP)
- 1. 边界探测 (Discovery): 向目标接口发起标准 GET 请求，记录返回的状态码与响应体结构。
- 2. 去凭证校验 (Unauthenticated Probe): 移除 Cookie、Authorization 等所有鉴权头重试请求，比对响应是否依然成功返回敏感字段。
- 3. 日志交叉核验 (Log Correlation): 审计访问日志中的请求路径与客户端特征，验证是否存在批量遍历轨迹。
- 4. 独立哈希复核 (Independent Recheck): Verifier 独立重放相同请求，校验响应关键属性，确保证据真实闭环。

### 3. 防御与安全加固规范 (Remediation)
- 强制在数据访问层 (DAL) 实现严格的对象级访问控制 (Object-Level Authorization)，验证当前会话主体对该资源的归属权。
- 对外暴露的资源标识符建议采用不可枚举的全局唯一标识符 (UUID v4) 或加密哈希 Token 替代自增连续 ID。

---
