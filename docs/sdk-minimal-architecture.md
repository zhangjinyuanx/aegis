# Aegis SDK 最小版本

> 本文说明当前已实现的 demo。2026-10-12 起拟开发的异步多 Agent 系统见[当前架构](architecture.md)，不要把 demo 的单次工具限制当成最终需求。

日期：2026-10-06。使用 JavaScript、Node.js 22.19+、Pi SDK 0.87.1。

逐步阅读代码参见 [SDK 版本的详细线性解说](how-the-sdk-version-works.md)，其中也说明与扩展版相比哪些地方更清楚、哪些责任增加了。

这个版本完成与扩展版相同的任务：模型调用一次固定地址 HTTP 检查工具，然后输出状态码和页面标题。新增 SDK 入口，原扩展版保留用于比较。

## 架构与职责

```mermaid
flowchart TD
    User[用户运行 npm run demo:sdk] --> Entry[scripts/run-sdk-demo.js\n解析参数、创建日志、处理退出码]
    Entry --> Task[sdk/demo-task.js\nAegis 任务控制器]
    Task --> Setup[sdk/pi-session.js\n配置并创建 Pi 会话]
    Setup --> Pi[Pi SDK\n模型交互与工具调用循环]
    Pi --> Model[模型 API]
    Model --> Pi
    Pi --> Tool[extensions/demo-tool.js\n固定地址 HTTP 检查]
    Tool --> Server[本地演示服务 127.0.0.1:8788]
    Task --> Log[runs/sdk-*/*.jsonl\n证据、总结、任务状态]
    Pi -->|工具执行结果与会话结束| Task
```

`extensions/demo-tool.js` 虽然放在 extensions 目录里，但它只是普通 JS 函数，不是 Pi 扩展。两版直接复用它；SDK 版本不加载 `aegis-demo.js`，也不启动 Pi CLI 子进程。

## 按顺序读代码

先读 `scripts/run-sdk-demo.js`：解析 `--provider` 和 `--model`，创建独立日志文件，调用 `runDemoTask()`，根据返回状态设置退出码。

然后读 `sdk/demo-task.js` 的 `runDemoTask()`。每次调用都创建自己的 `run` 对象和工具定义。任务主线在一个函数里：

1. 写开始记录，创建 Pi 会话。
2. 等待 `session.prompt(TASK)` 完成本次模型与工具交互。
3. 获取总结，检查本次是否确实调用一次工具、HTTP 是否成功、是否有非空总结、是否发生错误。
4. 写入 completed、failed 或 cancelled；在 finally 中解除订阅并关闭会话。

工具的 `execute()` 由 Pi 在模型请求调用时执行。Aegis 在这里同步领取唯一调用机会，再执行 HTTP 请求、保存证据并关闭工具入口。事件订阅只观察模型轮次与错误，不靠 `agent_settled` 回调宣布任务成功。

最后读 `sdk/pi-session.js`：这是 SDK 配置模块。它先通过 `configureDemoHttp()` 初始化 HTTP 客户端，读取已有代理环境变量或 Pi 的 httpProxy 设置，保留已有免代理名单并加入本机地址。Pi CLI 会自行完成 HTTP 初始化，SDK 宿主需要自行处理；只设置环境变量不足以保证 Node.js 默认 fetch 使用代理。

随后读取已有 Pi 默认模型配置及登录，关闭额外资源发现和默认工具，仅注册并开放演示工具。会话与运行设置保存在内存，运行证据由 Aegis 自己保存。入口在 finally 中释放 HTTP 连接。

这三个文件的分工是：**入口负责启动，任务控制器负责流程，SDK 配置模块负责接入 Pi。** HTTP 工具负责实际检查。没有数据库、双图或多 Worker。

## 运行

```bash
npm ci
```

需要已有 Pi 模型登录。两个终端分别运行：

```bash
npm run demo:server
```

```bash
npm run demo:sdk
# 也可以明确选择已有登录的模型
npm run demo:sdk -- --provider openai-codex --model gpt-6-sol
```

成功时输出 HTTP 200 与标题 `Aegis Demo Service`，日志最后一条为 completed，退出码为 0。关闭演示服务后运行，应为 failed，退出码 1。

扩展版仍然使用 `npm run demo`。两版日志分别存入 `runs/demo-*` 和 `runs/sdk-*`。

## 控制范围与限制

工具只能访问固定地址，禁止重定向；HTTP 超时 5 秒，响应上限 8 KiB。本任务最多实际执行一次工具、允许两个模型轮次，任务设置 120 秒上限。Pi 自动重试和上下文压缩在这个 SDK 演示中关闭。超时或用户取消会请求 abort 并释放会话；初始化会把取消信号交给模型运行时，初始化中的其他 SDK 操作仍依赖 SDK 返回，并非操作系统级强制终止。

completed 代表成功工具证据与非空模型总结已保存，没有自动验证总结中的标题是否准确。真实联调需核对状态和标题。当前也没有累计 Token 预算、任务恢复或真实渗透能力。

Pi SDK 依赖固定为本机已验证的 0.87.1；HTTP 客户端 undici 固定为 8.10.2，与该 Pi CLI 使用版本一致。package-lock.json 锁定安装结果。线上最新文档可能与这个版本有差异，修改接口时优先核对安装包中的类型定义和示例。

参考：[官方 SDK 文档](https://pi.dev/docs/latest/sdk)，以及安装包 `examples/sdk/01-minimal.ts`、`05-tools.ts` 和 `12-full-control.ts`。最小示例用于会话创建和释放，工具示例用于工具选择，完整控制示例用于资源与内存状态配置；本项目在这些基础上增加任务判定与日志。
