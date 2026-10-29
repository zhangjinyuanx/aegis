# Harness + DeepSeek 实测附件

完整说明及与 Pi 的比较见 [实测报告](../harness-framework-verification-20261018.md)。

## 环境与执行

使用 Aegis 现有依赖：Harness `0.2.0-rc.2`、Node.js `24.21.0`。不是上次下载用于静态阅读的 Harness `0.2.1-rc.2`。

从项目根目录执行：

```bash
source scripts/runtime.sh
node docs/research/harness-deepseek-verification-20261018/run.mjs
```

`run.mjs` 通过现有凭据服务读取 DeepSeek key，仅本机代理持有真实密钥。它创建本地靶场、合成日志和简单证据黑板，再顺序启动两个独立 Harness 进程。

`driver.mjs` 通过受支持的 `runProfile()` 启动隔离 profile，使用 `ctx.agents`、`ctx.agentTeams`、工具注册、Prompt 组装及执行门禁接口。临时 profile 和会话均在新的 `/tmp/aegis-harness-live-*` 中，不改现有应用配置或依赖。

第一进程测试异步取证、依赖、Skills、假完成、超时、中断续接和报告；正常退出后，第二进程恢复同一 Lead 与 Worker 会话。靶场、模型代理和黑板服务始终由外层测试进程持有，这不是整台机器崩溃恢复测试。

每次完整执行最多向官方 API 转发 36 次请求，每次最多输出 700 tokens、请求超时 60 秒，每个 Harness 子进程最长运行 240 秒。使用 DeepSeek 原生 Messages 适配器，模型为 `deepseek-flash`，关闭 thinking。

## 记录

| 文件 | 内容 |
| --- | --- |
| `run.mjs` | 本地靶场、证据服务、限额模型代理、独立进程启动与用量记录 |
| `driver.mjs` | Harness 角色配置、Team 调度、门禁、超时和持久化验证 |
| `result.json` | 最后一轮两阶段完整结果与真实 API 调用记录 |
| `initial.json`、`restart.json` | 各阶段测试断言、工具结果、角色和回合记录 |
| `initial.events.jsonl`、`restart.events.jsonl` | 原始 Harness 会话事件流 |
| `timeline.jsonl`、`blackboard.jsonl` | 时序与 E1–E6 证据 |
| `restart-manifest.json` | 恢复前的任务板、会话 ID 与进程 ID |
| `attempt-1.json` 至 `attempt-5.json` | 调试记录；第五轮自动检查通过，但人工复核发现报告事实错误 |
| `attempt-5-report-review.json` | 错误报告及恢复阶段混淆的说明 |
| `attempts.json` | 六轮执行与费用估算汇总 |
| `validation.json` | 对最终附件的角色、工具结果、任务恢复和报告引用检查 |

探针中的 `acceptedTaskIds` 是内存测试门禁，不是可直接上线的持久化验收系统。生产实现需按任务保存验收决定、证据引用、失败与恢复策略，并覆盖所有状态修改入口。
