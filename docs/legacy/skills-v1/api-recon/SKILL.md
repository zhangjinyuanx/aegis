---
name: api-recon
description: "前端 SPA 与 API 接口侦察。触发：Web 页面包含大型前端 JS Bundle、隐藏前端路由、GraphQL/REST 调用链、JS 硬编码密钥/源码映射或需要分析混淆前端请求参数。"
---

# 前端与 API 接口侦察规范 (API Recon)

遵循渐进式暴露规范。主文档保持在 100 行内，具体分析模式查阅 [references/playbooks.md](./references/playbooks.md)。

## 关键触发必做动作
- **先收割静态资源，再谈爆破**：优先从 HTML 引用与 JS Bundle 提取端点，禁止未看前端直接上大字典；
- **接口参数化归并**：把 `/api/user/1`、`/api/user/2` 归一为 `/api/user/{id}`，避免把同一接口重复登记为多条；
- **只做发现，不做注入**：本技能只产出接口清单与认证面，参数注入/越权验证交 `web-inspect`，认证攻击交 `credential-attack`；
- **记录认证要求**：每个端点标注是否需要 Cookie/Token/401，供下游选择入口。

## 1. 作业流程

1. **静态提取 (Static Harvesting)**
   - 提取 JS bundle 中的全量 endpoint 路径与路由清单；
   - 优先通过正则提取静态资源中的路径模式。
2. **运行时跟踪 (Runtime Tracing)**
   - 在无凭据情况下通过客户端 Stub 拦截权限接口，使前端 SPA 渲染登录后页面，捕获更多 outbound XHR/fetch 请求。

## 2. 参考手册索引 (Context Pointers)

| 场景与需求 | 参考文档位置 | 核心要点 |
|---|---|---|
| 前端单页应用 (SPA) 接口提取 | [references/playbooks.md#static-harvest](./references/playbooks.md#static-harvest) | 静态 JS 接口提取与正则收割 |
| 登录重定向绕过与隐藏接口发现 | [references/playbooks.md#runtime-stubbing](./references/playbooks.md#runtime-stubbing) | 客户端 Stub/Mock 展开技术 |
| JS 密钥与源码映射 | [references/playbooks.md#js-secrets](./references/playbooks.md#js-secrets) | 云密钥/令牌正则、内网地址、`sourceMappingURL` 源码还原 |
| API 文档 / GraphQL / WebSocket 面 | [references/playbooks.md#api-surface](./references/playbooks.md#api-surface) | Swagger/OpenAPI 发现、introspection、101 握手判据 |

## 3. 作业红线
- 本阶段仅做接口枚举，不在此阶段发包进行漏洞注入；
- 同一命令重试失败 ≥2 次必须更换策略。
