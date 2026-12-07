---
name: credential-attack
description: "认证与口令攻击、令牌伪造与凭据复用。触发：发现登录表单/HTTP Basic 401/SSH-FTP-SMB-RDP-MySQL 认证端口、拿到用户名清单或可在线验证的凭据/令牌、JWT Cookie/Authorization 头、口令疑似来自线索。"
---

# 认证与口令攻击规范 (Credential Attack)

遵循渐进式暴露规范。主文档保持在 100 行内，具体命令与硬上限模板查阅 [references/playbooks.md](./references/playbooks.md)。

## 关键触发必做动作
- **先测锁定与限流，再选攻击形态**：对同一账号连续 5~10 次错误口令，观察 `429`、验证码、明确锁定提示与响应时延变化；**无锁定→有界爆破，有锁定→口令喷洒（每账号 1~2 次）**，严禁未探测直接上字典；
- **硬上限四要素必须写全**：总尝试数、并发（≤2~4）、间隔（≥0.3~1s）、熔断条件（连续 `Connection reset` / `too many authentication failures`）；命中即停并落盘；
- **用户名枚举优先于口令猜测**：SSH 用 CVE-2018-15473 类畸形 userauth 判别账号存在性；HTTP 用错误文案/响应长度/时延差异；SMB 用 `--rid-brute`；
- **凭据即资产**：任何命中立即 `aegis_record_credential`，并在该主机全部已开放认证端口（含 `127.0.0.1` 回环服务）复验同一口令。

## 1. 作业流程

1. **认证入口识别 (Auth Surface Mapping)**
   - 汇总所有认证面：Web 登录/`401 WWW-Authenticate`、SSH/FTP/SMB/RDP/MySQL/PostgreSQL/Redis、API `Authorization` 头；
   - 记录认证类型（口令 / 公钥 / Basic / Bearer / Cookie 会话）与错误回显原文。
2. **用户名枚举 (Username Enumeration)**
   - 优先用低扰动手段（SSH 畸形包、HTTP 差异、SMB RID 循环），产出用户清单后再进入口令阶段。
3. **锁定与限流探测 (Lockout & Rate Probe)**
   - 先测策略，再决定爆破/喷洒；**策略未知时按“有锁定”处理**。
4. **有界口令验证 (Bounded Verification)**
   - 字典顺序：主题词变体 → 默认口令表 → `rockyou` 前 N 行；禁止无界全量字典；
   - 每轮结束必须报告「实际尝试数 / 耗时 / 是否触发限流 / 是否命中」。
5. **令牌分析 (Token Analysis)**
   - JWT：解码 header/payload，检查 `alg`、`kid`、`jku`、角色字段与过期时间；仅在**签名可复算并验证通过**时判定可伪造。
6. **复用与通道固化 (Reuse & Consolidation)**
   - 同一口令跨用户/跨服务复验；SSH 命中后立即写公钥转免密通道（见 `linux-privesc`）。

## 2. 参考手册索引 (Context Pointers)

| 场景与需求 | 参考文档位置 | 核心要点 |
|---|---|---|
| 锁定策略与限流探测 | [references/playbooks.md#lockout-probe](./references/playbooks.md#lockout-probe) | 错误口令探测、`--pass-pol`、SSH 报错语义区分 |
| 有界爆破与口令喷洒 | [references/playbooks.md#bounded-bruteforce](./references/playbooks.md#bounded-bruteforce) | `hydra` 各协议形态、字典裁剪、熔断与上报口径 |
| SSH 用户名枚举 | [references/playbooks.md#ssh-user-enum](./references/playbooks.md#ssh-user-enum) | CVE-2018-15473 PoC 与 paramiko 判别 |
| HTTP Basic 与表单认证 | [references/playbooks.md#http-basic-and-form](./references/playbooks.md#http-basic-and-form) | `curl -u` 网格、认证覆盖不对称、`hydra http-post-form` |
| JWT 解码与伪造 | [references/playbooks.md#jwt-attack](./references/playbooks.md#jwt-attack) | `alg=none`、HS256 弱密钥、RS256→HS256、claim 篡改判据 |
| 凭据复用与多端口复验 | [references/playbooks.md#credential-reuse](./references/playbooks.md#credential-reuse) | 回环服务、跨协议复验、凭据台账登记 |

## 3. 作业红线
- 严禁无上限爆破：未声明尝试次数/并发/间隔的任务指引一律视为越界；
- 严禁跨越锁定阈值：同一账号在观察窗内的失败次数必须低于探测到的阈值；
- 严禁把「口令失败」当作「用户不存在」，也严禁把「用户存在」当作「口令可破」；
- 严禁在未拿到签名校验通过的回显前声称 JWT 可伪造；
- 严禁对同一服务重复跑同一字典（一次不中即换策略或止损）。
