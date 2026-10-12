# Aegis SDK 版：沿着一次任务看完整个程序

这篇说明依据 2026 年 10 月 8 日项目中的实际代码。它接着[第一个扩展版本的解说](how-the-first-version-works.md)，讲清 SDK 版从启动到结束发生了什么，以及它和扩展版究竟有什么区别。

先把结论说清楚：这个 SDK 版本并没有减少代码量。它把任务控制的主线集中到了一个普通的异步函数里，减少了理解流程时需要拼接的生命周期事件，但也把原先由 Pi CLI 完成的一些初始化工作交给了我们。它更适合继续开发自己的任务控制器，并不意味着每一行都比扩展版简单。

当前实现仍然只做一个小任务：检查本地演示服务，告诉我们 HTTP 状态和页面标题。没有增加扫描、漏洞利用、数据库或多 Agent。保持任务相同，才能比较两种接入方式，而不是把新增功能带来的复杂度误认为 SDK 本身的复杂度。

## 从两个终端开始

故事还是从第一个终端开始。你在项目根目录运行：

```bash
npm run demo:server
```

这会执行 [scripts/demo-server.js](../scripts/demo-server.js)，启动 `127.0.0.1:8788` 上的 HTTP 服务。根路径返回 [fixtures/index.html](../fixtures/index.html)，标题固定为 `Aegis Demo Service`。这个进程只提供页面，是我们要检查的对象，不负责模型交互。

然后，你在第二个终端运行：

```bash
npm run demo:sdk
```

如果是第一次安装项目，先执行 `npm ci`。SDK 版需要项目本地安装的 `@earendil-works/pi-coding-agent` 和 `undici`；已有 Pi 模型登录仍然可以复用。package-lock.json 用于固定安装结果。当前代码使用 Pi SDK 0.87.1，而不是随时跟随线上最新版本。

`npm` 从 [package.json](../package.json) 中找到 `demo:sdk`，运行 `node scripts/run-sdk-demo.js`。这一刻，Aegis 的 Node.js 进程启动了。它会在自己的进程里调用 Pi SDK，不再像扩展版一样另外启动一个 Pi CLI 子进程。

两个终端仍然对应两个进程：一个是被检查的 HTTP 服务，一个是运行 Aegis 和 Pi SDK 的程序。“SDK 在同一进程内运行”说的是 Aegis 与 Pi，不是把演示服务也塞进同一个进程。

## 入口先准备记录和网络

打开 [scripts/run-sdk-demo.js](../scripts/run-sdk-demo.js)，最先看到的是导入语句。导入一个模块不等于立即执行其中的检查函数。此时程序主要是在加载定义，准备之后调用 `configureDemoHttp()`、`createDemoSession()` 和 `runDemoTask()`。

接着，`parseArgs()` 解析可选的 `--provider` 和 `--model` 参数。例如：

```bash
npm run demo:sdk -- --provider openai-codex --model gpt-6-sol
```

`npm` 后面的第一个 `--` 把剩余参数交给脚本。脚本得到的 `values.provider` 和 `values.model` 会在创建会话时使用。不传参数时，代码读取已有 Pi 配置中的默认 provider 和 model。

入口根据 `import.meta.url` 确定项目根目录。这样即使代码需要定位其他文件，也不必把你的用户名和绝对路径写死。

之后，它创建 `runs` 目录，再用 `mkdtempSync()` 创建一个类似 `runs/sdk-xxxxxx` 的独立目录。`randomUUID()` 生成本次运行 ID，目录里会出现一个对应的 `.jsonl` 文件。文件用 `wx` 打开，要求创建新文件，避免无意覆盖已有记录；文件权限设为 600。

JSONL 就是每一行一个 JSON 对象。入口定义的 `record(type, fields)` 会把运行 ID、时间、事件类型和具体数据组合起来，追加到文件末尾。后面的任务控制器只需要说“记录开始”或“记录工具结果”，不需要自己决定文件放在哪里。

这里也有闭包：`record()` 访问了入口中创建的 `path` 和 `id`。这些值会在这次进程运行期间保留，因此所有事件都进入同一个任务文件。

入口再创建一个 `AbortController`，监听 `SIGINT` 和 `SIGTERM`。你按 Ctrl+C 时，终端通常会发送 SIGINT，`cancel()` 就调用 `controller.abort()`。这不是马上把任务标成完成，而是向任务控制器发出取消信号，让它走取消和清理流程。

在真正开始任务前，入口调用 `configureDemoHttp(root)`。这个函数在 [sdk/pi-session.js](../sdk/pi-session.js) 中，负责设置 HTTP 客户端。它读取已有代理环境变量，以及 Pi 全局设置里的 `httpProxy`，创建 `EnvHttpProxyAgent`，通过 `setGlobalDispatcher()` 和 `install()` 让请求使用相应配置。

已有的免代理名单会保留，并加入本机地址。这样模型 API 可以使用现有网络设置，而 `127.0.0.1:8788` 的演示请求直接访问本机。这里没有更改你的登录和代理配置，也没有创建新的代理服务。

这一步曾经被漏掉。最初 SDK 联调刷新登录令牌时返回地区限制 403，但你直接在终端使用 Pi 正常。对照同版本代码后发现，Pi CLI 会在启动时初始化 HTTP 客户端，而 SDK 宿主需要自行完成。补齐之后，同一个 `openai-codex/gpt-6-sol` 完成了真实联调。因此，之前的失败不能直接说明登录不可用。

这也是 SDK 多出来的一项责任：不启动 CLI，就需要接管 CLI 原先完成的相关初始化。不能只把创建会话的几行代码拿来比较，而忽略运行环境。

## Aegis 创建自己的任务

准备完成以后，入口执行 `await runDemoTask(...)`。从这里开始，主要阅读 [sdk/demo-task.js](../sdk/demo-task.js)。入口会等待这个函数返回，再打印结果和设置退出码。

传进去的 `createSession` 是一个函数：

```js
createSession: (tool, signal) => createDemoSession(tool, {
  cwd: root,
  provider: values.provider,
  modelId: values.model,
  signal,
})
```

它此刻还没有创建会话。它告诉任务控制器：“你准备好工具和取消信号以后，调用这个函数，我就按这些配置创建会话。”普通 JS 任务逻辑与具体 SDK 配置因此放在了不同文件里。测试时，也可以传入模拟的会话创建函数，不用每次访问模型 API。

`runDemoTask()` 一进入，就创建本次任务的 `run` 对象，保存工具调用次数、模型轮次、实际结果、总结和错误。每次重新调用 `runDemoTask()`，都会得到一个新的对象。

这和扩展版的生命周期不同。扩展版在外层声明 `let run`，再通过 `before_agent_start` 事件为新任务赋值。SDK 版在普通函数开始时直接创建任务状态，因此读者不用先知道 Pi 的任务开始事件是什么。

但两版都使用闭包。稍后定义的工具 `execute()` 和事件回调，都访问这次函数调用里的同一个 `run` 对象。模型第二次请求调用工具，并不会重新执行整个 `runDemoTask()`，也不会得到新的 `calls: 0`。只有入口发起下一次任务，才会产生新的任务对象。

任务控制器还创建自己的 `AbortController`。入口的信号用于告诉它“用户取消了”，内部信号用于把用户取消、任务超时和限制触发统一传给正在执行的操作。

内部 `stop(reason)` 先记录取消原因，再请求 `session.abort()`。代码使用 `void`，并捕获 abort 的失败，没有在事件回调里面等待它完成。这是为了避免一边等待当前运行退出，一边又让当前运行等待回调结束的相互等待。

120 秒定时器从任务函数开始运行时设置。超时会调用 `stop()`。不过，取消信号需要下层操作配合：模型运行时初始化会接收信号，其他初始化操作仍需等待 SDK 返回。这不是操作系统级的强制杀进程机制，也不能理解成任何情况下都保证进程在第 120 秒立即退出。

## 工具准备好了，但还没有执行

随后，任务控制器创建 `tool` 对象，名字是 `inspect_demo_service`。里面有工具名称、说明、参数结构和 `execute()` 函数。

参数结构要求一个不含属性的对象，不允许额外字段。因此模型应该传 `{}`，不能传任意 URL。`execute()` 也会再检查参数和调用次数，程序约束没有只放在提示词里。

此时只是定义工具。定义 `async execute()` 不会访问 HTTP 服务。只有模型请求调用这个工具，Pi SDK 才会调用它。

工具创建在任务函数内部，所以它的 `execute()` 可以直接访问当前 `run`、`record` 和内部取消信号。虽然此刻 `session` 尚未赋值，但创建函数不会执行函数体；正常情况下，要先创建好会话、开始提示词交互，工具才会被调用，那时 `session` 已经存在。

紧接着，控制器写入 `start` 记录。随后进入主 `try` 块：创建会话、发送任务、检查证据。`catch` 负责失败或取消，`finally` 负责清理。这是 SDK 版任务主线比较容易读的地方。

## 创建 Pi 会话

`session = await createSession(tool, controller.signal)` 最终进入 `createDemoSession()`。它读取 Pi 配置目录，选择命令行明确指定的模型，或者配置中的默认模型。当前实现要求能确定 provider 和 model，不会自行任意换一个模型来运行。

`ModelRuntime.create()` 使用已有 Pi 配置目录下的 `auth.json` 和 `models.json`。登录信息没有复制到 Aegis 项目，也不写进任务日志。`allowModelNetwork: false` 禁止初始化时的模型目录网络刷新，不能把它理解成“模型交互离线”：稍后的模型请求仍然需要网络，登录令牌也可能需要刷新。

接下来，程序按 provider 和 model ID 查找模型定义。找不到就抛出错误，由任务控制器记录任务失败。

会话运行设置使用 `SettingsManager.inMemory()`，关闭自动重试和上下文压缩。这里区分了两件事：先读取已有配置以选择模型和网络设置，再为这次演示提供受控的会话设置。并不是把所有 Pi 设置原样带入。

`DefaultResourceLoader` 提供固定系统提示词，并关闭其他扩展、技能、提示词模板、主题和上下文文件发现。我们希望这次任务只通过演示工具完成，避免自动加载的资源影响结果。

最后，`createAgentSession()` 得到模型、模型运行时、资源加载器和工具。`customTools: [tool]` 注册工具定义，`tools: [TOOL]` 决定本次开放的工具名称。会话使用 `SessionManager.inMemory()`，不生成持久化 Pi 会话文件；Aegis 自己的 JSONL 证据文件仍然会保存。

创建成功以后返回 `session`，任务控制器保存它，并写入实际 provider 和 model 的记录。此时模型还没有完成任务，我们只是建立好了可以交互的会话。

## 发送任务之后，Pi 开始工作

控制器先通过 `session.subscribe()` 订阅事件。订阅回调只负责观察：模型轮次增加时计数，超过两个轮次请求停止；模型消息报告错误或中止时，记录错误或请求停止。

SDK 版仍然有事件回调，并不是所有逻辑都变成了同步顺序执行。区别在于，开始任务和判断完成不再分别依赖多个 Pi 生命周期事件，事件主要提供运行期间的信息。

随后，程序准备一个 `cancelled` Promise。它平时保持等待，一旦内部取消信号触发，就以对应错误拒绝。接着执行：

```js
await Promise.race([session.prompt(TASK), cancelled]);
```

正常情况下，程序等待 `session.prompt(TASK)` 完成本次交互。发生超时或取消时，取消 Promise 可以先结束等待，让控制器进入失败或取消处理。

`Promise.race()` 本身不会杀掉另一个 Promise。真正请求 Pi 停止的是前面的 `session.abort()`，后面还会通过 `dispose()` 释放会话。不能因为这里写了 race，就认为任何后台操作都会自动终止。

这里的一个 `prompt()` 也不是一次模型 API 请求。模型先请求工具，工具返回以后，模型通常还需要再生成一次总结。这些交互和工具结果回传由 Pi 完成，我们没有重新实现模型工具调用循环。

## 真正发生 HTTP 请求的时刻

模型看到任务和工具说明后，如果请求 `inspect_demo_service`，Pi SDK 就进入工具的 `execute()`。

函数先检查是否已经取消，随后检查参数和调用次数。如果已经执行过一次，或者参数不符合要求，就设置错误、请求停止并抛出异常。通过检查以后，代码立即执行 `run.calls++`，再开始等待 HTTP 请求。

把计数放在 `await` 前面很重要。即使出现并发调用，第一个调用也会先把次数变成 1，第二个调用就无法再次发起请求。不能把它简单理解成“工具执行完再数一次”。

之后写入 `tool_request`，把 Pi 提供的工具取消信号与 Aegis 的任务取消信号合并，再执行 `await inspect(combined)`。

这里的 `inspect` 默认就是 [extensions/demo-tool.js](../extensions/demo-tool.js) 中的 `inspectDemoService()`。虽然文件放在 extensions 目录里，它本身只是普通 JS 模块，不需要 Pi 加载扩展。两版复用同一份实际 HTTP 检查代码。

这才是真正访问 `http://127.0.0.1:8788/` 的时刻。工具不跟随重定向，HTTP 等待上限为 5 秒，正文最多保留 8 KiB。正常结果包含 `ok`、状态码、内容类型、正文和耗时；请求失败时返回结构化错误。

任务控制器收到结果后，再检查任务是否已经取消。这个检查防止一个迟到的 HTTP 结果在任务已经停止后继续追加成正常证据。然后保存 `tool_result`，调用 `session.setActiveToolsByName([])`，关闭后续工具入口。

如果 HTTP 检查失败，程序保存错误并抛出异常。Pi 可以把工具失败信息交给模型，让模型如实说明。即使模型最后生成了自然语言回复，任务控制器仍然保留错误，不会因为“模型说完了”就宣布成功。

如果 HTTP 检查成功，`execute()` 返回包含文本内容和结构化 details 的工具结果。Pi 把结果交给模型，模型根据实际页面生成总结。我们没有自己把结果重新拼进一条新的 prompt，这部分仍然由 Pi 的工具循环负责。

## Pi 结束交互，Aegis 才检查任务

正常路径中，模型完成总结后，`session.prompt(TASK)` 返回，控制器继续执行 `await` 后面的代码。

它通过 `session.getLastAssistantText()` 获取总结，保存 `summary` 记录。随后检查：本次是否实际执行了一次工具、实际结果是否成功、总结是否非空，以及是否存在已经记录的错误。

这些条件满足，才写入 `end`，状态为 `completed`，并返回本次任务结果。如果模型没有调用工具，哪怕回复很流畅，也会失败。如果请求失败后模型解释了失败，任务仍然失败。如果总结缺失，也不会被当作完整成功。

当前检查没有自动核验模型说出的标题是否与 HTML 一致。completed 的准确含义是“本次成功工具证据与非空总结已保存”，不是“所有自然语言内容都经过独立验证”。真实联调时，我们人工核对了 HTTP 200 和 `Aegis Demo Service`。

程序也没有把演示页检查包装成渗透测试成果。这次证明的是模型、工具、任务控制和证据保存能协作，后续还需要逐步加入真实安全检查能力。

## 失败、取消与最后清理

主流程抛出错误以后进入 `catch`。如果入口传进来的信号已经取消，任务状态为 `cancelled`；其他错误，包括任务超时、模型失败和 HTTP 失败，记为 `failed`。

因此，当前实现里“模型自身报告 aborted”不一定等于用户主动取消。只有入口的用户取消信号触发，才使用 cancelled 状态。需要按实际判定代码理解，不能看到 aborted 这个词就认为所有情况都归为 cancelled。

无论成功、失败还是取消，`finally` 都会清除任务定时器、解除入口取消监听、取消事件订阅，并调用 `session.dispose()` 释放会话。可选链 `?.` 让会话创建失败时也能安全进入清理，因为那时可能还没有 session 或 unsubscribe。

任务函数返回后，入口打印已有总结和任务状态。只有 completed 设置退出码 0，其余为 1。入口自己的 finally 再解除进程信号监听，并销毁本次配置的 HTTP dispatcher。

JSONL 的正常顺序是：

```text
start → session → tool_request → tool_result → summary → end
```

失败任务可能没有其中某些事件，例如创建会话就失败时不会有工具记录。定位问题时，应查看实际证据，不能只看最后一段终端回复。

成功联调记录为 `runs/sdk-AwBtPg/8b82f340-22aa-4716-bea2-f10c9949a0ea.jsonl`；服务关闭后的失败记录为 `runs/sdk-4k3YuA/00af1753-e9fe-4bcd-9512-e78a0ec49956.jsonl`。它们是本地验证文件，不提交版本控制。更多结果见[验证记录](verification.md)。

## 它究竟比扩展版简洁在哪里

扩展版的入口启动 Pi 子进程，扩展通过 before_agent_start 创建状态，通过 execute 执行工具，通过 message_end 收集总结，通过 agent_settled 判断完成，通过 session_shutdown 处理关闭。要理解一次任务，需要把这些事件和外层共享变量联系起来。

SDK 版由入口直接调用 `runDemoTask()`。开始、等待、结果判定和清理在同一个异步函数中；模型事件只补充轮次和错误信息。对准备开发任务控制器的人来说，这条主线更容易找到，也更容易在未来加入“保存状态后决定下一步”。不过，当前没有实现下一步任务调度，不能把这种结构上的方便说成已有功能。

把共用 HTTP 工具和演示服务排除以后，当前文件行数是：

| 版本 | 统计文件 | 行数（包含空行与注释） |
| --- | --- | --- |
| 扩展版 | scripts/run-demo.js、extensions/aegis-demo.js | 130 |
| SDK 版 | scripts/run-sdk-demo.js、sdk/demo-task.js、sdk/pi-session.js | 198 |

这些数字只是当前代码快照，不是复杂度评分。SDK 版的 demo-task.js 有 101 行，扩展的 aegis-demo.js 有 99 行；任务相关代码并没有大幅缩短。SDK 还需要明确配置会话、资源和 HTTP 客户端。扩展版则可以借用 CLI 已经完成的初始化，但入口需要管理子进程、终止计时器和最终日志检查。

两版的约束也不完全一样。扩展入口在超时后可以对 Pi 子进程发送 SIGTERM 和 SIGKILL；SDK 版主要通过信号、abort 和 dispose 协作取消。SDK 版明确关闭模型自动重试和压缩，扩展版没有用同一套设置。因此不能仅凭文件行数说两版实现了完全等价的控制。

所以，你问“确实更简洁吗”，最准确的回答是：**任务主线更集中，当前总代码更多，接入责任也更多。** 如果只给 Pi 增加一个工具，扩展已经很好用；如果准备让 Aegis 负责自己的任务生命周期，SDK 的组织方式更贴合这个方向。两种方式都需要处理工具、错误和状态，并没有哪一种自动消除复杂度。

现在阅读这个项目，可以先沿着入口和 runDemoTask 的 try/catch/finally 看一遍，再读工具 execute，最后读 SDK 配置和取消细节。先知道任务怎样往前走，再理解每个保护措施为什么存在，会比一开始逐行追所有回调更容易。
