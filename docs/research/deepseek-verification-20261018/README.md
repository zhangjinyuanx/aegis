# DeepSeek 真实调用验证

日期：2026-10-18。结果说明见 [实测报告](../deepseek-framework-verification-20261018.md)。这是隔离的集成探针，没有修改 Aegis 当前运行时。

## 环境

- Node.js 24.21.0。
- pi-subagents `0.79.1`，提交 `95683a4427e1e4af8de03f1a9ca03ec4c2799b73`。
- 使用该扩展锁文件安装的 Pi SDK `0.87.0`，不是 Pi 主分支 `1.3.0`。
- DeepSeek 官方 API，模型 `deepseek-flash`，关闭 thinking。
- 本地合成订单接口与事件日志，不扫描外部目标。

## 复现

先按 [源码验证附件](../framework-verification-20261018/README.md) 下载固定版本并安装依赖，再从 Aegis 根目录执行：

```bash
source scripts/runtime.sh
export AEGIS_FRAMEWORK_CHECKOUT=/tmp/aegis-framework-check-HT9DjmF7
node --experimental-strip-types docs/research/deepseek-verification-20261018/run.mjs
```

若源码放在其他位置，调整 `AEGIS_FRAMEWORK_CHECKOUT`。该目录下面应有 `pi-subagents/` 及其已安装的 `node_modules/`。

脚本通过现有 Harness 凭据服务读取 `DEEPSEEK_API_KEY`，不会打印或复制密钥。只有本机代理持有密钥；子会话使用指向该代理的临时模型配置。

每次执行创建新的 `/tmp/aegis-deepseek-live-*` 目录，输出结果文件路径。每轮最多向官方 API 转发 32 次请求，单次输出最多 700 tokens、请求超时 60 秒；子任务另有运行期限及工具调用限制。

脚本有意保留结构化委派关闭验收的反例，并分别验证主程序证据检查与原生后台验收。故障注入包括虚假完成、不存在的证据引用，以及等待取消的只读工具；慢日志分支使用人为控制的等待条件。

## 保存的记录

| 文件 | 内容 |
| --- | --- |
| `run.mjs` | 可复现探针；创建临时角色、工具、模型代理、靶场与证据黑板 |
| `result.json` | 最后一轮完整通过的结果、各接口返回、模型调用与用量 |
| `timeline.jsonl` | 调用、证据产生、依赖推进、中断与恢复时间 |
| `blackboard.jsonl` | 五条由测试工具服务记录的观察、复核与拒绝结果 |
| `rpc.jsonl` | 原生后台启动、暂停、恢复、状态查询返回 |
| `attempt-1.json` 至 `attempt-3.json` | 三轮调试结果；保留失败发现，不作为通过记录 |
| `attempts.json` | 四轮调用与费用估算汇总 |

原始子会话和扩展状态保存在对应临时目录中。附件不包含密钥，也不包含真实业务数据。
