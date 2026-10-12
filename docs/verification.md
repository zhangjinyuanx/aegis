# 最小版本验证记录

## SDK 版本：2026-10-06

新增 `npm run demo:sdk`，依赖 `@earendil-works/pi-coding-agent` 固定为 0.87.1，并生成 package-lock.json。原扩展入口保留。

| 检查 | 结果 |
| --- | --- |
| 7 项 SDK 任务控制测试 | 通过：成功证据、无工具不成功、HTTP 失败、并发重复调用、超时、用户取消、模型错误与轮次限制 |
| 实际安装的 SDK 集成测试 | 通过：模拟模型传输和 HTTP 结果，真实执行 SDK 会话、工具注册、工具调用循环、事件与完成判定；不访问模型 API |
| 真实本地 HTTP 工具检查 | 通过：演示服务返回 HTTP 200，标题 Aegis Demo Service |
| 原扩展版 6 项自动测试 | 保持通过 |
| 新增 JS 文件语法检查 | 通过 |
| 真实模型端到端成功联调 | 通过：openai-codex/gpt-6-sol 实际调用一次工具，输出 HTTP 200 和标题 Aegis Demo Service，记录 completed，退出码 0 |
| 真实模型工具失败路径 | 通过：关闭演示服务后，同一模型如实说明检查失败，记录 failed，退出码 1 |

真实模型成功记录：`runs/sdk-AwBtPg/8b82f340-22aa-4716-bea2-f10c9949a0ea.jsonl`。本次人工核对了模型总结中的 HTTP 状态和页面标题。

真实工具失败记录：`runs/sdk-4k3YuA/00af1753-e9fe-4bcd-9512-e78a0ec49956.jsonl`，HTTP 工具返回 fetch failed，任务未被误判为完成。

此前失败记录：`runs/sdk-0jvJFy/60bfb4b5-2f12-4cea-a624-1c262c5996dd.jsonl`，结束状态 failed，退出码 1。最初 OAuth 刷新返回地区限制 403，用户指出交互式 Pi CLI 正常后，对比同版本源码发现：CLI 的 main.js 会调用 applyHttpProxySettings 和 configureHttpDispatcher，而 SDK 入口遗漏了 HTTP 初始化。补齐 undici EnvHttpProxyAgent、设置全局 dispatcher 与 fetch 后，同一 provider/model 真实联调成功。这个问题属于 SDK 宿主的网络初始化遗漏，不能据此前失败判定用户登录不可用。没有修改登录或代理配置，仅让 SDK 使用已有设置。

`npm test` 运行全部三个测试文件。需要查看逐项结果时使用 `node test/sdk-demo.test.js` 和 `node test/sdk-integration.test.js`。真实联调结束后关闭了本次启动的演示服务，使用前需重新运行 `npm run demo:server`。

## 原扩展版本：2026-09-28

日期：2026-09-28。环境：Node.js 22.23.2、Pi 0.87.1、JavaScript 扩展。

## 结果

| 检查 | 结果 |
| --- | --- |
| 6 项自动测试 | 通过：输出截断、错误与重定向、超时、无工具不判成功、重复执行限制、成功与取消状态 |
| Pi 扩展加载 | 通过：真实 CLI 加载并注册工具 |
| 本地 HTTP 请求 | 通过：HTTP 200，标题 Aegis Demo Service |
| 真实模型成功路径 | 通过：openai-codex/gpt-6-sol 调用一次工具后总结，记录 completed，进程退出 0 |
| 服务关闭失败路径 | 通过：同一模型如实报告 fetch failed，记录 failed，进程退出 1 |
| JavaScript 语法检查 | 通过 |

成功运行 ID：`e1a00b60-f065-4c2d-b23e-f82482cb1883`。失败运行 ID：`784b111b-e57d-4bf5-8d3a-1f2f0b45512e`。本地原始记录位于 `runs/`，不纳入版本控制。测试结束后已关闭演示服务，使用时需要重新启动。

此前 Google 模型联调返回额度耗尽；这是模型服务失败，未记为成功。当前验证仅覆盖演示调用链，不代表真实靶场能力；总结中的标题与状态在本次联调中人工核对。

## Pi provider 配置调整

按用户确认保留 `openai-codex`，它与 Pi 中的 `openai` 是不同 provider。

1. 将 `~/.pi/agent/settings.json` 与 `auth.json` 备份到同目录下 `backup-before-provider-cleanup-20260928-211103/`，目录权限 700、文件权限 600。备份含原登录凭证，应保持私密。
2. 从活动 `auth.json` 删除 `google`、`github-copilot` 项，保留原有 `openai-codex` 登录信息。此操作是移除本地登录，不是撤销远端账号授权。
3. 更新 `settings.json` 中以下字段，其余设置保留：

```json
{
  "defaultProvider": "openai-codex",
  "defaultModel": "gpt-6-sol",
  "enabledModels": ["openai-codex/*"]
}
```

`enabledModels` 限定启动选择和模型循环，不删除 Pi 内置模型目录。当前配置中没有其他活动登录；以后重新登录其他 provider 或注入其环境凭证时，它们仍可能重新出现在模型选择器中。若需恢复，可从私密备份恢复两个文件并重新启动 Pi。
# 2026-10-11：SDK 指定真实靶场首页

新增 `--target`：操作者指定 HTTP/HTTPS 地址，模型工具保持无参数、单次调用，禁止跟随重定向。默认演示地址及扩展入口保持兼容。SDK 运行目录额外保存响应 JSON、截断后的 HTML 和模型总结。

`npm test` 三个测试文件通过，新增目标格式与重定向边界检查。实际运行 `npm run demo:sdk -- --target http://192.168.98.129/`，通过现有代理和 Pi 登录返回 HTTP 200，模型总结标题 `SpyderSec | Challenge`，退出码 0。证据在 `runs/sdk-RNDFTI/`。这验证了首页检查链路，不代表解题或通关。

