---
name: api-recon
description: "前端 SPA 与 API 接口侦察。触发：Web 页面包含大型前端 JS Bundle、隐藏前端路由、GraphQL/REST 调用链或需要分析混淆前端请求参数。"
---

# 前端与 API 接口侦察规范 (API Recon)

遵循渐进式暴露规范。主文档保持在 100 行内，具体分析模式查阅 [references/playbooks.md](./references/playbooks.md)。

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

## 3. 作业红线
- 本阶段仅做接口枚举，不在此阶段发包进行漏洞注入；
- 同一命令重试失败 ≥2 次必须更换策略。
