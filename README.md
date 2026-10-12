# Aegis

面向渗透测试、黑盒漏洞挖掘与日志应急分析的异步多 Agent 原型。当前代码仍为 SDK／扩展最小示例，多 Agent 系统按最新设计开发。

迁移到新环境请先看 [Kali 环境迁移说明](docs/kali-migration.md)。当前中文提案为 v0.54；英文稿和演示材料尚未同步最近的框架与知识检索选型讨论。

- [英文 Proposal](文档/Aegis-Project-Proposal-English.md)：2026-10-12 导师沟通后修订的正式材料草稿。
- [英文开题 PPT 与讲稿](文档/演示/README.md)。
- [导师通话与需求调整](文档/与许翔通话-2026-10-12-需求调整.md)：自然语言入口、异步多 Agent、本地知识与 Skills、应急响应。
- [Proposal 中文正文初稿](文档/Aegis-Project-Proposal-中文初稿.md)：面向开题评审，说明问题、价值、产品目标、架构、实施与评估方案。
- [靶场和题解资料](docs/labs/README.md)：老师提供的三份原始题解及在线漏洞测试题目。

- [项目需求文档](requirements.md)：整理后的项目范围、功能需求、阶段计划与验收方式。
- [最小版本架构](docs/minimal-architecture.md)：当前开发起点，先跑通一次模型工具调用、结果保存与总结。
- [SDK 最小版本架构与代码阅读顺序](docs/sdk-minimal-architecture.md)：Aegis 主程序管理任务流程，Pi SDK 执行模型与工具交互。
- [架构设计草案](docs/architecture.md)：当前多 Agent、共享黑板、本地知识与工具接入设计。
- [验证记录](docs/verification.md)：测试结果、真实模型联调及 Pi provider 配置调整说明。
- [第一个版本的完整过程](docs/how-the-first-version-works.md)：按实际过程串讲为什么这样做、代码如何协作，以及成功和失败联调发生了什么。
- [SDK 版本的详细线性解说](docs/how-the-sdk-version-works.md)：从启动到清理逐步解释代码，并对照扩展版的流程和代码量。
- [代码参考来源对照](docs/code-reference-map.md)：哪些写法依据 Pi 文档、官方示例或 CLI 实现，哪些是 JS 通用能力和 Aegis 自定义逻辑。
- [ARTEX 文章架构梳理](docs/research/ARTEX-article-architecture.md)：区分文章描述与待核验的工程保证。
- [ARTEX 源码架构与借鉴建议](docs/research/ARTEX-source-architecture.md)：固定 0.3.7 发布提交的静态阅读、文章修正，以及 Aegis 分阶段可借鉴的机制。

已实现扩展版和 SDK 版两个最小入口：模型调用同一个本地 HTTP 工具、保存运行记录、输出总结。下一步以 SDK 版作为任务控制器的开发起点；扩展版保留供比较。`main.py` 是早期占位文件，不是当前入口。

## 运行

需要 Node.js 22.19+ 和已有 Pi 模型登录。项目使用 JavaScript，SDK 依赖固定为 Pi 0.87.1。先运行 `npm ci` 安装依赖；扩展版另外需要 Pi CLI。

在项目根目录打开两个终端：

```bash
# 终端一：保持演示服务运行
npm run demo:server
```

```bash
# 终端二：使用 Pi 当前配置的模型完成任务
npm run demo
# 或显式指定已有凭证的 provider 和 model
npm run demo -- --provider openai-codex --model gpt-6-sol

# SDK 版：Aegis 在同一 Node.js 进程内调用 Pi
npm run demo:sdk
npm run demo:sdk -- --provider openai-codex --model gpt-6-sol

# SDK 版读取你启动的靶场首页（不需要启动 demo:server）
npm run demo:sdk -- --target http://192.168.98.129/
```

预期返回 HTTP 200 和标题 `Aegis Demo Service`。扩展版记录写入 `runs/demo-*/<run_id>.jsonl`，SDK 版写入 `runs/sdk-*/<run_id>.jsonl`；结束事件为 `completed` 时命令返回 0，其余情况返回 1。此状态代表工具链完成，不代表总结已经过语义核验，演示时需核对标题与状态。

默认只请求 `http://127.0.0.1:8788/`。SDK 入口支持操作者通过 `--target` 指定本次 HTTP/HTTPS 地址，模型不能传入或修改地址；扩展版仍使用固定演示地址。不跟随重定向，HTTP 超时 5 秒、输出上限 8 KiB。每个任务至多执行一次工具、两个模型轮次，扩展设置 120 秒任务上限，启动器在超时后终止子进程。模型网络重试属于 Pi 内部行为，不将两个轮次等同于严格两次 API 请求。

SDK 每次运行还会在对应 `runs/sdk-*` 目录保存 `http-response.json`（状态、响应头、截断后的页面内容）、`page.html` 和有模型总结时的 `summary.md`。页面超过 8 KiB 会截断，以 `truncated` 字段为准。这一步完成代表首页检查完成，不代表靶场通关。靶场请求沿用现有代理配置。

启动器禁用其他扩展、技能和内置工具发现，显式加载本项目扩展。扩展用于演示控制，不是操作系统沙箱。Pi 的凭证不写入本项目日志；日志包含任务与页面内容，不应提交 Git。

SDK 版在同一进程中直接注册唯一工具，禁用额外资源发现、自动重试与压缩，由 Aegis 主程序判断任务结果；具体流程和时间限制见 [SDK 架构文档](docs/sdk-minimal-architecture.md)。2026-10-06 自动测试、本地 HTTP 检查与真实模型成功联调通过。SDK 入口已补齐 HTTP 初始化，读取现有代理环境变量或 Pi 的 httpProxy 设置，本地演示地址直接连接。详见验证记录。

## 文件职责

| 文件 | 职责 |
| --- | --- |
| `extensions/aegis-demo.js` | 注册工具、限制调用、监听 Pi 事件、写 JSONL 记录 |
| `extensions/demo-tool.js` | 固定地址 HTTP 请求、超时和响应截断 |
| `scripts/demo-server.js` | 启动本地演示 HTTP 服务 |
| `scripts/run-demo.js` | 启动 Pi，检查运行记录并返回退出码 |
| `scripts/run-sdk-demo.js` | SDK 版入口：参数、日志文件、信号与退出码 |
| `sdk/demo-task.js` | Aegis 任务控制器：执行顺序、工具约束、完成判定与清理 |
| `sdk/pi-session.js` | SDK 配置：模型、凭证、资源发现、会话与工具 |
| `fixtures/index.html` | 已知标题的测试页面 |
| `test/demo.test.js` | 工具边界与扩展生命周期测试 |
| `test/sdk-demo.test.js` | SDK 任务控制测试：证据判定、失败、重复、超时与取消 |
| `test/sdk-integration.test.js` | 模拟模型传输，验证实际 Pi SDK 工具循环 |

## 验证与故障排查

```bash
npm test
```

自动测试使用模拟 HTTP / Pi 事件检查截断、超时、错误、重复执行、完成判定与取消。真实模型联调需要可用模型凭证及额度。服务启动出现 `EADDRINUSE` 表示 8788 端口已占用；模型出现认证或额度错误时检查 Pi 配置。停止演示服务后再运行，可检查工具失败的记录与非零退出码。
