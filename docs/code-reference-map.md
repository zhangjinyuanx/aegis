# Aegis 代码写法的参考来源与自定义逻辑

整理日期：2026-10-10。对应当前项目中的 Pi SDK 0.87.1、JavaScript 代码，以及保留的 Pi 扩展版。

这份文档回答的是：“哪些写法依据 Pi 文档和官方示例，哪些是我们为了 Aegis 自己写的？”它不是逐行复制记录，也不表示整份程序来自某一个官方模板。当前实现是把官方接口用法、标准 JavaScript / Node.js 能力和 Aegis 任务规则组合起来。

SDK 开发时实际查看过的主要官方材料包括 SDK 指南、`01-minimal.ts`、`05-tools.ts`、`06-extensions.ts`、`12-full-control.ts`，以及安装包中的 SDK、会话和资源加载器类型定义。HTTP 初始化是在排查 CLI 正常而 SDK 失败时，参考同版本 CLI 实现补上的。下面还列出本次整理时补充核对的专题示例；它们是方便你查阅的对应资料，不意味着所有代码最初都从这些示例中取来。

## 1. 先区分三个来源

| 来源 | 例子 | 应该怎样理解 |
| --- | --- | --- |
| Pi 官方接口与使用模式 | createAgentSession、session.prompt、subscribe、dispose | Pi 定义接口，我们按约定接入并改成自己的任务 |
| JavaScript / Node.js 通用写法 | async/await、闭包、try/catch/finally、文件写入、AbortController | 语言和运行时提供的能力，不是 Pi 专有写法 |
| Aegis 自定义规则与组织方式 | 一次工具调用、两个模型轮次、120 秒、JSONL 事件、完成判定 | 为当前演示设计的业务逻辑，不是官方要求 |

同一段代码往往包含多个来源。例如 `await session.prompt(TASK)` 中，`await` 是 JavaScript 写法，`session.prompt()` 是 Pi 接口，`TASK` 的内容由 Aegis 定义。

## 2. SDK 会话配置：sdk/pi-session.js

项目代码见 [sdk/pi-session.js](../sdk/pi-session.js)。这份文件中，Pi 专有接口最集中。

| 项目中的写法 | 参考或核对资料 | 我们做了什么调整 |
| --- | --- | --- |
| 从 @earendil-works/pi-coding-agent 导入 SDK | 官方 SDK 指南、01-minimal.ts | 使用 JS ES Modules；官方示例主要是 TS |
| await createAgentSession({...}) | SDK 指南、01-minimal.ts、12-full-control.ts | 不使用全部默认配置，显式传入模型、工具和资源设置 |
| getAgentDir() | 06-extensions.ts 等示例 | 找到已有 Pi 配置目录，复用登录 |
| SettingsManager.create(cwd, agentDir) | 设置接口；本次补充核对 10-settings.ts | 读取已有默认 provider、model 和网络设置 |
| ModelRuntime.create({authPath, modelsPath}) | 12-full-control.ts；本次补充核对 09-api-keys-and-oauth.ts | 不使用示例中的临时凭证目录，使用已有 Pi 目录 |
| modelRuntime.getModel(provider, modelId) | model-runtime.d.ts | 按用户参数或已有默认配置查找模型；不是照搬示例中的 getModel 导入写法 |
| SettingsManager.inMemory({...}) | 12-full-control.ts；本次补充核对 10-settings.ts | 本次关闭压缩和自动重试；12-full-control 示例没有采用同一组重试值 |
| new DefaultResourceLoader({...})、await reload() | SDK 指南、06-extensions.ts、resource-loader.d.ts | 禁用额外资源发现，提供自己的系统提示词 |
| SessionManager.inMemory(cwd) | SDK 指南、05-tools.ts、12-full-control.ts | Pi 对话只保留在内存，Aegis 的证据另存文件 |
| tools: [TOOL] | 05-tools.ts、sdk.d.ts | 官方示例选择内置工具，我们选择自己的演示工具 |
| customTools: [tool] | SDK 指南、sdk.d.ts 中的 customTools 定义 | 直接把工具定义传给 SDK，不加载扩展文件来注册 |
| thinkingLevel: 'off' | 12-full-control.ts | 采用演示配置，不表示所有模型和任务都应关闭推理 |

其中最接近官方最小范式的是：

```js
const { session } = await createAgentSession(options);
try {
  await session.prompt(task);
} finally {
  session.dispose();
}
```

上面的片段是解释模式的缩写，`options` 和 `task` 是占位变量。Aegis 把会话配置放在 pi-session.js，把执行与清理放在 demo-task.js，没有照抄成单文件程序。

需要特别注意：安装包的 `05-tools.ts` 主要展示内置工具选择，并建议通过扩展注册自定义工具。当前 SDK 的类型声明另外明确提供 `customTools` 入口。我们依据实际接口使用这个入口，并用安装版本的集成测试验证。因此，不能把 `customTools: [tool]` 说成直接复制自 05-tools 示例。

12-full-control.ts 则手工提供一个 ResourceLoader 对象。我们采用 DefaultResourceLoader 加禁用选项，参考的是“显式控制资源和状态”的思路，并没有采用它的全部实现。

## 3. 工具定义：sdk/demo-task.js

项目代码见 [sdk/demo-task.js](../sdk/demo-task.js) 中的 `const tool = {...}`。

```js
const tool = {
  name: TOOL,
  label: 'Inspect local demo',
  description: '...',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
  async execute(_id, params, toolSignal) {
    // Aegis 的检查逻辑
    return {
      content: [{ type: 'text', text: JSON.stringify(run.result) }],
      details: run.result,
    };
  },
};
```

这个结构依据 Pi 的 ToolDefinition 接口：工具有名称、说明、参数结构和执行入口，执行结果包含供模型读取的 content，以及结构化 details。可对照官方扩展文档、06-extensions.ts 中的注册工具示例和 `extensions/types.d.ts`。

工具定义并不是 SDK 版发明的新格式：扩展版 `pi.registerTool()` 使用的也是同类定义。差别在于交给 Pi 的入口，SDK 版使用 `customTools`，扩展版使用 `registerTool`。

这里又包含几个不是 Pi 专有的写法：

| 代码 | 来源与含义 |
| --- | --- |
| const tool = {...} | JavaScript 对象字面量，里面保存配置和函数 |
| async execute(...) {...} | JavaScript 对象中的异步方法定义；定义时不执行函数体 |
| type、properties、additionalProperties | JSON Schema 的参数描述方式；“不接受参数”是我们选的规则 |
| execute 访问 run、record、controller | JavaScript 闭包，访问外围函数的变量 |
| _id | 普通参数名；下划线只是表达当前没有使用它 |

官方示例常使用 Type.Object(...) 构造参数 schema。我们的空参数对象采用普通对象表达，并由实际 SDK 测试验证，不应描述成逐字复制官方示例。

而执行函数里面的这些内容属于 Aegis：拒绝重复调用、在 await 前递增 calls、写 tool_request 和 tool_result、调用 inspectDemoService、保存 failure。Pi 只规定接口形状，不规定我们必须这么检查本地服务。

## 4. 会话交互与观察：sdk/demo-task.js

| 代码位置或写法 | 官方依据 | 自定义部分 |
| --- | --- | --- |
| session.subscribe(callback) | SDK 指南、01-minimal.ts | 观察 turn_start 和 message_end；示例主要展示文本流输出 |
| subscribe 返回 unsubscribe | SDK 指南、agent-session.d.ts | 在任务 finally 中解除订阅 |
| session.prompt(TASK) | SDK 指南、01-minimal.ts | 演示任务内容由 Aegis 编写 |
| session.getLastAssistantText() | SDK 指南、agent-session.d.ts | 把总结写入自己的证据文件并纳入完成判定 |
| session.setActiveToolsByName([]) | agent-session.d.ts | 在第一次检查后关闭工具入口，是我们选择的限制 |
| session.abort() | SDK 指南、agent-session.d.ts | 在用户取消、超时和限制触发时请求停止 |
| session.dispose() | SDK 指南、01-minimal.ts | 在成功或失败后统一释放会话 |

例如，这段代码的接口来自 Pi，规则来自 Aegis：

```js
if (event.type === 'turn_start' && ++run.turns > 2) {
  stop('Exceeded two model turns');
}
```

Pi 提供事件，JavaScript 执行判断和计数，而“最多两个模型轮次”由我们决定。两个轮次也不等于两次 HTTP 请求，或在所有情况下严格两次模型 API 请求。

`await session.prompt()` 返回之后，再检查实际工具证据，是我们选择的任务组织方式。官方提供等待交互完成的接口，没有替 Aegis 定义何为任务成功。

## 5. Aegis 自己的任务规则

以下内容没有当作官方模板照搬：

| 规则或结构 | 当前作用 |
| --- | --- |
| runDemoTask({createSession, record, signal, inspect, timeoutMs}) | 用普通函数组织任务，并允许测试替换模型会话和 HTTP 检查 |
| run = {calls, turns, result, summary, failure} | 保存一次 Aegis 任务的状态 |
| TOOL、TASK、SYSTEM_PROMPT 的具体值 | 定义演示工具、目标任务与模型行为要求 |
| calls 只能从 0 进入 1 | 防止同一任务重复发起实际 HTTP 请求 |
| 120 秒任务限制、两个模型轮次 | 为最小演示设置执行边界 |
| 只允许本地固定地址、禁止重定向、5 秒和 8 KiB | HTTP 工具自己的约束 |
| completed / failed / cancelled 的判定 | Aegis 任务状态，不是直接照搬 Pi 会话状态 |
| 成功工具结果加非空总结才完成 | 避免只凭模型宣称执行过就判成功 |
| start、session、tool_request、tool_result、summary、end | Aegis JSONL 记录格式 |
| completed 退出 0，其他退出 1 | 当前命令行入口的成功约定 |

这些规则可以修改，但需要根据需求修改。它们不是 Pi 的固定要求，也不代表所有安全任务都应该只调用一次工具。

当前完成判定不自动验证总结的语义准确性，没有数据库恢复和 Token 总预算，取消也不是操作系统级强制终止。这些限制不能因为接口来自官方就视为已经解决。

## 6. HTTP 初始化参考的是 CLI 实现，不是 SDK 最小示例

`configureDemoHttp()` 需要单独说明。它不是从 01-minimal.ts 中复制的，也不是 SDK 指南要求必须添加的同名函数。

排查网络失败时，查看了本机同版本 Pi 的 `dist/main.js` 和 `dist/core/http-dispatcher.js`。CLI 会读取 httpProxy 设置并配置 HTTP dispatcher；dispatcher 使用 undici 的 EnvHttpProxyAgent、setGlobalDispatcher，以及对应的 fetch 初始化。

Aegis 参照这套机制，在自己的入口中初始化网络。代码使用了同版本的 undici，并补充免代理的本机地址。读取已有环境变量、从 Pi 设置取 fallback、把 HTTP 清理放到入口 finally 中，是结合 Aegis 的运行方式作的调整。

所以这部分来源应写为：**参考 Pi CLI 的实现，再按 Aegis 入口改写。** 不应统一写成“参考官方 SDK 示例”。

## 7. 普通 JS / Node.js 写法，不必去 Pi 文档找

项目入口见 [scripts/run-sdk-demo.js](../scripts/run-sdk-demo.js)，实际 HTTP 工具见 [extensions/demo-tool.js](../extensions/demo-tool.js)。

| 写法 | 属于什么 |
| --- | --- |
| import / export、对象、箭头函数 | JavaScript 模块和函数语法 |
| async / await、Promise.race | JavaScript 异步控制 |
| try / catch / finally | JavaScript 错误处理和清理结构 |
| ?.、??、||、||=、展开运算符 | JavaScript 运算符 |
| AbortController、AbortSignal.any / timeout | 取消信号 API，Node.js 提供；不是 Pi 的 ctx |
| setTimeout / clearTimeout | 定时器能力 |
| parseArgs | node:util 的命令行参数解析 |
| mkdirSync、mkdtempSync、writeFileSync、appendFileSync | node:fs 文件操作 |
| randomUUID | node:crypto 生成运行 ID |
| fileURLToPath、import.meta.url、join | 模块位置和路径处理 |
| process.on、process.off、process.exitCode | Node.js 进程信号和退出状态 |
| fetch、响应 reader、Buffer | HTTP 请求与响应处理；SDK 入口初始化后 fetch 使用 undici 实现 |

这些 API 与语法是标准能力，但“为什么在这些位置使用它们”属于我们的程序设计。例如，Promise.race 是通用能力，把模型等待与任务取消放进去竞争，则是本项目的取消处理。race 自身不会自动终止另一个 Promise。

## 8. 原扩展版的来源

扩展项目代码见 [extensions/aegis-demo.js](../extensions/aegis-demo.js)。它的 Pi 接入写法可以对应到官方扩展指南：

| 扩展中的写法 | 官方约定部分 | Aegis 自定义部分 |
| --- | --- | --- |
| export default function aegisDemo(pi) | Pi 加载扩展的入口形状 | 函数名称和具体逻辑 |
| pi.registerTool({...}) | 注册模型可调用工具 | 演示工具名称、参数与执行规则 |
| pi.on('before_agent_start', ...) | 任务运行前的事件接口 | 创建 run、开日志、设置时间限制和提示词 |
| pi.on('tool_call', ...) 与 block 返回值 | 工具调用检查与阻止机制 | 只允许一次空参数演示请求 |
| pi.on('message_end', ...) | 消息结束事件 | 收集总结和错误 |
| pi.on('agent_settled', ...) | 最终稳定事件 | 根据本次工具证据判断 completed |
| pi.on('session_shutdown', ...) | 会话关闭事件 | 给尚未结束的任务记录 cancelled |
| pi.setActiveTools(...)、ctx.abort() | 工具选择和运行停止接口 | 在何时禁用工具、何时请求取消 |

注意区分：扩展版用 `ctx.abort()`，SDK 版用 `session.abort()`；它们属于各自的接入接口，不应直接换名字就认为完全等价。外层共享 run、JSONL 日志和各种数值限制，同样是 Aegis 的逻辑。

扩展版的 [scripts/run-demo.js](../scripts/run-demo.js) 使用 Node.js 的 spawn 启动 Pi。spawn 是 Node.js API，而传给 Pi 的 CLI 选项属于 Pi 的命令行约定。子进程超时终止和最终日志检查是我们的入口逻辑。

## 9. 参考资料入口

优先看下面安装包里的同版本材料。它们位于 node_modules，执行 npm ci 后才存在；链接对应当前项目环境，未把依赖文件复制进自己的文档目录。

| 资料 | 用途 |
| --- | --- |
| [本机 SDK 指南](../node_modules/@earendil-works/pi-coding-agent/docs/sdk.md) | 会话创建、提示、事件、清理、配置边界 |
| [01-minimal.ts](../node_modules/@earendil-works/pi-coding-agent/examples/sdk/01-minimal.ts) | 最小会话使用模式 |
| [05-tools.ts](../node_modules/@earendil-works/pi-coding-agent/examples/sdk/05-tools.ts) | 按工具名称选择开放能力 |
| [06-extensions.ts](../node_modules/@earendil-works/pi-coding-agent/examples/sdk/06-extensions.ts) | ResourceLoader 和扩展接入，工具定义示例 |
| [12-full-control.ts](../node_modules/@earendil-works/pi-coding-agent/examples/sdk/12-full-control.ts) | 显式配置模型、资源和内存状态 |
| [09-api-keys-and-oauth.ts](../node_modules/@earendil-works/pi-coding-agent/examples/sdk/09-api-keys-and-oauth.ts) | 本次补充对照：凭证运行时与路径配置 |
| [10-settings.ts](../node_modules/@earendil-works/pi-coding-agent/examples/sdk/10-settings.ts) | 本次补充对照：文件设置与内存设置 |
| [sdk.d.ts](../node_modules/@earendil-works/pi-coding-agent/dist/core/sdk.d.ts) | 实际会话创建参数，尤其是 customTools |
| [agent-session.d.ts](../node_modules/@earendil-works/pi-coding-agent/dist/core/agent-session.d.ts) | subscribe、工具切换、abort、总结等准确接口 |
| [resource-loader.d.ts](../node_modules/@earendil-works/pi-coding-agent/dist/core/resource-loader.d.ts) | 资源禁用选项与加载器接口 |
| [extensions/types.d.ts](../node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts) | 工具定义、执行签名及扩展接口 |
| [本机扩展指南](../node_modules/@earendil-works/pi-coding-agent/docs/extensions.md) | 原扩展版工具和事件接口 |
| [Pi main.js](../node_modules/@earendil-works/pi-coding-agent/dist/main.js) | CLI 启动时如何初始化 HTTP |
| [http-dispatcher.js](../node_modules/@earendil-works/pi-coding-agent/dist/core/http-dispatcher.js) | HTTP dispatcher 与代理初始化实现 |

在线入口：[官方 SDK 文档](https://pi.dev/docs/latest/sdk)、[官方扩展文档](https://pi.dev/docs/latest/extensions)。latest 页面可能演进，应与当前安装包接口区分；上面的具体对照以本机 0.87.1 为准。

如果你现在主要想学懂 SDK 版，先看 01-minimal.ts，理解创建、prompt 和 dispose；再看本项目 demo-task.js，区分 Pi 的接口和 Aegis 的规则；最后看 pi-session.js 及类型声明，理解我们为什么没有完全采用默认配置。
