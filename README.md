# Aegis: A General-Purpose Autonomous Cybersecurity Agent

基于 **DeepSeek Harness (`@deepseek-ai/dsh`) 插件化架构**，面向漏洞挖掘、渗透测试与应急响应分析的多智能体安全协同系统。

Aegis 将安全控制逻辑拆分为三个完全解耦、可独立插拔的 DeepSeek Harness 原生插件（位于 `plugins/` 目录）：
1. **通用命令与参数访问控制插件**（[`@aegis/dsh-plugin-access-control`](plugins/aegis-access-control/index.mjs)）：基于 `ctx.tools.guard` 实现命令白名单/黑名单、高危参数正则拦截、危险拼接符阻断与敏感路径保护；
2. **双阶段门禁与证据闭环插件**（[`@aegis/dsh-plugin-gates`](plugins/aegis-gates/index.mjs)）：复用原生 `ctx.agentTeams`（`createTask` / `spawnTeammate`），实现角色级工具隔离、提案准入门禁、磁盘证据（`E#`）落盘与结案验收门禁；
3. **网页端安全协同控制台插件**（[`@aegis/dsh-plugin-console`](plugins/aegis-console/index.mjs)）：通过 `ctx.server.route` 与前端插槽 `ctx.slots.inject` 在原生 Web / Desktop 界面中嵌入「Aegis 监控台」抽屉。

---

## 为什么从 Pi SDK 切换到 DeepSeek Harness 插件化架构？

在完成开题答辩与第一阶段原型验证后，我们将底层运行底座从 **Pi SDK** 全面升级为 **DeepSeek Harness (`@deepseek-ai/dsh@0.2.0-rc.2`)**，核心原因有三点：

1. **告别手写外层调度循环，代码精简近一半**：
   在 Pi SDK 中，每次任务流转都需要外层代码手动创建多个 `AgentSession`、拼接上下文提示词并轮询解析输出；而 DeepSeek Harness 原生内置了对话主循环与 `ctx.agentTeams` 多智能体团队服务（原生支持任务图依赖解锁与队友消息通信），让我们彻底省去了近 300 行外层调度胶水代码，专注写安全门禁本身。
2. **真正的“零侵入、热插拔”权限收紧机制**：
   DeepSeek Harness 的 Cordis 插件容器提供了统一的 `ctx.tools.guard(...)` 拦截器接口。无论是增加“命令与参数白名单访问控制”还是“按角色限制可用工具”，都只需独立编写一个插件并在 `cordis.patch.yml`（或图形界面插件管理器）中挂载，**一行主程序代码都不用改**，并且天然保证“多个安全插件叠加时，权限只能单调收紧、绝不会被意外放宽”。
3. **自带现代化 Web / Desktop 图形界面与原生界面插槽**：
   相比纯字符终端（TUI）在展示多任务状态、长篇证据报文与白名单策略时的局促感，DeepSeek Harness 开箱即提供完整的网页端与桌面端图形界面，并支持通过 `ctx.slots.inject` 直接往顶部操作栏注入「Aegis 监控台」抽屉，无论是日常交互、动态勾选白名单命令还是答辩演示都直观得多。

---

## 快速启动

### 1. 启动 DeepSeek Harness 网页图形界面（推荐主力入口）

```bash
# 首次准备本地 Node.js 运行环境（若已安装可跳过）
bash scripts/install-runtime.sh
./scripts/npm.sh ci --ignore-scripts

# 一键挂载 Aegis 三大插件并启动 DeepSeek Harness Web GUI（默认监听 3080 端口）
./scripts/npm.sh run harness:web
```

启动后在浏览器打开终端输出的带 Token 链接（例如 `http://127.0.0.1:3080/?token=...`）：
- 点击右上角或右下角的 **「Aegis 监控台」** 按钮即可拉开实时监控抽屉；
- 在监控台中可一键点击 **「▶ 跑通靶场」**、**「⚡ 门禁拦截演练」**，或在 **「访问控制」** 标签页实时勾选允许执行的命令白名单并测试越权拦截。

### 2. 启动终端三区域看板（保留兼容入口）

```bash
# 终端 TUI 三区域看板模式
./scripts/npm.sh start
```

---

## 项目资料与文档导航

- [Aegis 阶段性进展与演示指南（最新）](文档/Aegis-阶段性进展与演示指南.md)
- [简要用户使用手册](docs/user-guide.md)
- [团队 API 密钥与模型配置说明](文档/Aegis-团队API密钥与模型配置说明.md)
- [文档写作与沟通风格规范](文档/Aegis-文档写作与沟通风格规范.md)
- [文档总目录](文档/README.md)
- [开题报告（英文 Proposal）](文档/Aegis-Project-Proposal.md)
- [开题答辩 PPT 草稿与讲稿](文档/演示/Aegis-Agent-PPT-草稿.md)
- [准入与准出审查方案](docs/research/task-admission-acceptance-methods.md)
- [靶场资料](docs/labs/README.md)
