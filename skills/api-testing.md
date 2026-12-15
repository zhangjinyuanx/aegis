---
name: api-testing
description: "REST API 审计盲区提醒（文档与旧版路径、方法/媒体切换、批量赋值与参数污染）"
---

# REST API 审计盲区提醒

- **文档、基路径与旧版 API**：优先查 OpenAPI/Swagger 文档；发现深层接口（如 `/api/v1/users/123`）时向上逐级截断基路径找隐藏文档或索引；顺手核查 `/v1`/`/v2` 等旧版本端点与前端 JS 未调用路由。
- **同结构动作词与报错反推**：遇到 `/api/user/update` 等命名接口，按业务语义替换 `delete`/`add`/`create`/`list` 等同级动作词试探隐藏接口；重点研读 `400`/`415`/`422` 报错正文反推缺失必填字段与期望格式。
- **HTTP Method 与 `Content-Type` 切换**：对已知端点枚举 `OPTIONS`/`PATCH`/`PUT`/`DELETE`（优先选低敏测试对象防破坏），并在 `application/json`、`application/xml` 与表单间切换媒体类型观察解析器或过滤差异。
- **批量赋值（Mass Assignment）**：对比 `GET` 返回的完整对象隐藏字段（如 `isAdmin`/`role`/`credits`），将其塞入 `PATCH/POST` 请求体并做“合法值 vs 非法类型值（如 `"foo"`）”响应差分，确认自动绑定后再测提权。
- **服务端参数污染**：前端参数被转发给内部 API 时，在参数值中试探 URL 编码的 `&`、`#` 与 `../`，核查能否注入覆盖内部查询参数、截断后续参数或穿越内部 REST 路径。
- **判据**：成功枚举隐藏功能、触发非预期绑定/提权或内部参数覆盖，且有正反对照实证排除误报。
