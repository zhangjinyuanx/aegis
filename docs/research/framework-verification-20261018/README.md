# 源码验证附件

这些探针使用真实框架/扩展代码和本地模拟模型，不调用付费模型。结果说明见 [源码与运行验证](../framework-source-verification-20261018.md)。

| 文件 | 内容 |
| --- | --- |
| `sdk-probe.mjs` | 独立 Pi SDK 入口、扩展绑定、程序委派、角色工具和 Skills、正常退出 |
| `sdk-probe-result.json` | 两个真实子会话的配置观察结果 |
| `harness-source-probe.mjs` | Harness 源码入口解析、版本检查、普通 subagent preset 选择 |
| `harness-probe-result.json` | Harness 函数检查结果；未启动完整运行时 |
| `verification-summary.json` | 固定提交、版本、测试结果及验证边界 |

## 复现

准备一个空目录，将两个 `.mjs` 脚本复制到该目录。使用 Node 24.21.0，并确保 `node`、`npm` 和 `git` 在 PATH 中。

```bash
git clone https://github.com/nicobailon/pi-subagents.git pi-subagents
git -C pi-subagents checkout 95683a4427e1e4af8de03f1a9ca03ec4c2799b73
git clone https://github.com/deepseek-ai/deepseek-harness.git harness
git -C harness checkout 687f282e8625c6b8d11ff58211a90524be2e4317
npm --prefix pi-subagents ci --ignore-scripts --no-audit --no-fund

PI_CODING_AGENT_DIR="$PWD/probe-config" \
PI_SUBAGENTS_TEMP_ROOT="$PWD/probe-temp" \
node --experimental-strip-types sdk-probe.mjs

node harness-source-probe.mjs
```

SDK 探针创建自己的临时配置、会话和测试工作区。模型回调仅返回固定文本；它验证装配与调用过程，不验证模型推理质量。

在 `pi-subagents` 目录中，运行相关测试：

```bash
node --experimental-strip-types --import ./test/support/isolated-temp-root.mjs --test \
  test/unit/rpc.test.ts \
  test/unit/preflight.test.ts \
  test/unit/required-child-extensions.test.ts \
  test/unit/capability-ceiling.test.ts \
  test/unit/agent-discovery-cache.test.ts \
  test/unit/delegation-api.test.ts \
  test/unit/tool-timeout.test.ts

node --experimental-strip-types --import ./test/support/isolated-temp-root.mjs test/unit/acceptance.test.ts
node --experimental-strip-types --import ./test/support/isolated-temp-root.mjs test/unit/scripted-workflow.test.ts
```

测试需要创建临时 Git 仓库和本地子进程。受限沙箱可能拒绝这些操作；应保留具体失败证据，区分环境限制与产品失败。
