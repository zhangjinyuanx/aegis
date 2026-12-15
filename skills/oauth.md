---
name: oauth
description: "OAuth 2.0 与 OpenID Connect 认证审计盲区提醒（元数据、隐式流篡改、state CSRF、redirect_uri 绕过、scope 升级与 OIDC SSRF）"
---

# OAuth 2.0 / OpenID Connect 盲区提醒

- **元数据与扩展面探测**：拿到授权服务器域名后优先查 `/.well-known/oauth-authorization-server` 与 `/.well-known/openid-configuration`，核查支持的 `response_type`、`response_mode`、动态注册端点及 `request_uri` 开关。
- **隐式流客户端校验缺陷**：隐式流中前端将用户信息与 `access_token` 一并 `POST` 给应用服务端建会话时，篡改请求体里的 `email`/`username`/`id`，测试服务端是否未校验 token 与身份的一致性。
- **缺失或弱 `state`（CSRF / 绑定劫持）**：授权请求未带 `state` 或可跨会话复用时，存在登录 CSRF 或将受害者账号强制绑定到攻击者 OAuth 身份的风险。
- **`redirect_uri` 校验绕过与同域代理页串联**：试探子路径/参数放宽、URL 解析差异（`@`/`#`/空格）、重复 `redirect_uri`（HPP）、`localhost.evil` 及切换 `response_mode`（`query`/`fragment`/`web_message`）；外域严格拦截时，用路径穿越（`/callback/../../...`）串联同域开放重定向、XSS 或 HTML 注入（借 `Referer` 泄露 `code`）。
- **`scope` 越权升级与未验证注册**：在 `/token` 换票或 `/userinfo` 请求中尝试追加未授权的 `scope`；若 OAuth 提供方允许未验证邮箱注册，测试注册目标同邮箱能否直接接管客户端账户。
- **OpenID Connect 扩展盲区**：核查是否存在未鉴权的动态客户端注册端点（`logo_uri`/`jwks_uri` 触发二阶 SSRF），以及 `request_uri` 参数引发的 SSRF 或绕过查询串 `redirect_uri` 校验。

