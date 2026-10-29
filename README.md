# Aegis: A General-Purpose Autonomous Cybersecurity Agent

基于 **Pi SDK + pi-subagents**，面向漏洞挖掘、渗透测试与应急响应分析。选择 Pi 是为了复用角色文件和可配置的后台验收检查。异步执行、关联记录与运行控制已有接口；Aegis 负责安全工具接入、强制审查、恢复规则、证据黑板与用户界面，详见[选型说明](docs/research/pi-extensions-vs-harness.md)。

当前已配置固定版本的 Pi 运行环境、四个只读角色模板、ChatGPT 登录入口和 DeepSeek 备用连接。安全工具封装、证据黑板、强制审查、任务界面和恢复策略仍需开发。默认入口目前用于开发与调试。

## 启动

```bash
# 首次准备 Linux x86_64 的项目本地 Node.js
bash scripts/install-runtime.sh
./scripts/npm.sh ci --ignore-scripts
./scripts/npm.sh run setup:pi

# 离线核对 SDK、扩展、角色和 RPC，不调用模型
./scripts/npm.sh run check:pi

# ChatGPT 登录，在自己的终端按浏览器提示操作
./scripts/npm.sh run login:chatgpt

# 交互终端
./scripts/npm.sh start

# 单次请求；备用 DeepSeek 连接
./scripts/npm.sh run cli -- "你的任务"
./scripts/npm.sh run cli -- --provider deepseek --model deepseek-flash --thinking off "你的任务"
```

凭据和会话保存在忽略提交的 `.runtime/pi-agent/`，角色模板保存在 `config/pi/agents/`。默认 ChatGPT 模型保留原项目的 `openai-codex/gpt-6-sol`，不随框架更换而切换模型。DeepSeek 使用 Pi 凭据或 `DEEPSEEK_API_KEY` 环境变量。

原 Harness 凭据可通过 `./scripts/npm.sh run credentials:import-harness` 一次性迁移到 Pi；已有 Pi 凭据文件不会被覆盖。完整配置、迁移边界和验收入口限制见 [Pi 部署说明](docs/pi-deployment.md)。

## 项目资料

- [当前 PPT 草稿](文档/演示/Aegis-Agent-PPT-草稿.md)
- [英文 Proposal](文档/Aegis-Project-Proposal.md)
- [文档目录](文档/README.md)
- [导师需求记录](文档/与许翔通话-2026-10-12-需求调整.md)
- [准入准出方案](docs/research/task-admission-acceptance-methods.md)
- [Pi 真实调用验证](docs/research/deepseek-framework-verification-20261018.md)
- [Harness 对照验证](docs/research/harness-framework-verification-20261018.md)
- [靶场资料](docs/labs/README.md)
- [NYU 基线部署](docs/nyu-baseline-deployment.md)
- [NYU 基线实测](docs/nyu-baseline-smoke-tests.md)

Harness 保留为开发对照依赖，旧入口使用 `harness:web`、`harness:cli` 和 `harness:login`。历史测试、课程材料和原始会议记录保留各自的时间与事实范围。
