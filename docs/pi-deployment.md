> 部署入口已统一：请先阅读 [用户指南](user-guide.md) 与 [Pi 统一改造记录](pi-unification.md)。下文保留迁移前的配置背景，旧 Harness 导入命令已归档，不可直接用于当前版本。

# Aegis：Pi SDK + pi-subagents 部署

更新：2026-10-18。当前框架选择为 **Pi SDK + pi-subagents**，选型理由见[比较记录](research/pi-extensions-vs-harness.md)。本页描述开发运行环境；完整的安全工具、证据黑板、强制审查和任务控制界面尚待实现。

## 版本

| 组件 | 固定版本 |
| --- | --- |
| Node.js | 24.21.0，本地 Linux x86_64 安装脚本 |
| Pi SDK、pi-ai、pi-agent-core、pi-tui | 0.87.0 |
| pi-subagents | 0.79.1 |
| typebox | 1.3.27 |

pi-subagents 发布包的 `gitHead` 为 `95683a4427e1e4af8de03f1a9ca03ec4c2799b73`，与此前实测源码一致。使用编译后的 npm 包及项目锁文件；不要把 Pi 主分支版本直接混入这套组合。

## 安装与入口

在项目根目录执行：

```bash
bash scripts/install-runtime.sh
./scripts/npm.sh ci --ignore-scripts
./scripts/npm.sh run setup:pi
./scripts/npm.sh run check:pi
./scripts/npm.sh start
```

`start` 启动 Pi 交互终端，`cli` 使用非交互输出。两者加载同一套本地设置和 pi-subagents。项目自己的应用界面及必经审查流程仍需在 SDK 层实现，安装扩展不会自动强制 Lead–Worker–Verifier 流程。

```bash
./scripts/npm.sh run cli -- "Summarise the Aegis project in two sentences."
./scripts/npm.sh run pi -- --version
```

## 配置与角色

| 路径 | 内容 |
| --- | --- |
| `config/pi/settings.json` | 可提交的首次配置模板 |
| `config/pi/models.json` | 原项目默认模型的目录补充，不含凭据 |
| `config/pi/lead.md` | 主会话初始指导 |
| `config/pi/agents/` | discovery、pentest、incident、verifier 角色文件 |
| `.runtime/pi-agent/` | 本地设置、凭据、模型目录和会话，不提交 |
| `.runtime/pi-subagents/` | 本地扩展临时运行目录，不提交 |

设置脚本补齐扩展路径和角色目录；保留已保存的模型选择等用户设置。Lead 指导与模型目录只在首次初始化时复制，后续可直接调整本地文件。可通过 `AEGIS_PI_AGENT_DIR`、`AEGIS_PI_TEMP_ROOT` 指定隔离目录。

四个角色目前只有 `read`、`grep`、`find`、`ls`。它们是职责和输出规范模板；安全工具封装及独立 PoC 执行接口将按项目计划加入。角色文件中的工具列表不等同于文件系统沙箱，评测所需的答案隔离仍须由运行目录和访问控制实现。

## 模型与凭据

默认保留原项目的 `openai-codex/gpt-6-sol`、low thinking 和 SSE。锁定的 Pi 目录没有该型号，因此 `config/pi/models.json` 从原 Harness 已安装的 pi-ai 模型目录补入元数据；没有改用另一型号。目录中的费用是工具估算值，不是订阅账单。

```bash
./scripts/npm.sh run login:chatgpt
./scripts/npm.sh run login:chatgpt -- --check
```

登录命令调用 Pi 自带的 OAuth 流程，将凭据保存到本地 `auth.json`。它属于第三方运行时接入；[OpenAI 官方登录文档](https://developers.openai.com/siwc/quickstart)说明了 ChatGPT 身份登录与计划用量授权，不能把目录中出现模型视为账户已获得该模型权限。实际访问仍需请求验证。

已有 Harness 本地凭据可迁移一次：

```bash
./scripts/npm.sh run credentials:import-harness
```

脚本通过原凭据服务读取 ChatGPT grant 与 DeepSeek key，以 `0600` 写入忽略提交的 Pi 凭据文件。只输出提供方名称；目标文件已存在时不覆盖。OAuth 复制后以 Pi 为日常入口，旧 Harness 若因令牌刷新失效，可重新登录。

备用 DeepSeek：

```bash
./scripts/npm.sh run cli -- --provider deepseek --model deepseek-flash --thinking off "Reply with AEGIS_OK."
```

DeepSeek 可读取已迁移的 Pi 凭据或 `DEEPSEEK_API_KEY`。NYU 基线脚本也从同一 Pi 凭据服务或环境变量取值，不再依赖 Harness 启动来获取 key。

## 开发接入约束

- 使用 SDK 嵌入 Aegis 应用，以公开事件 RPC `spawn`、`status`、`steer`、`interrupt`、`resume` 调度。必需审查不能只依赖模型主动调用扩展。
- 本版本结构化前台委派会关闭验收。复用扩展验收时使用已验证的后台 RPC 入口；Aegis 仍须实现证据及最终交付门禁。
- Mission 已有关联任务、Agent、会话和产物的记录。Aegis 需增加任务视图、证据引用和业务验收结果，不把 `completed` 直接解释为安全任务成功。
- 自动 Mission 保存失败可能只产生警告；关键状态要检查保存结果。外部扫描进程、重试副作用和崩溃恢复仍需专门处理。
- 后台通知会唤醒父会话，向忙碌会话发送后续内容应排队。销毁 SDK 会话前发送扩展 `session_shutdown` 事件。

## 验证与对照

`check:pi` 使用真实 SDK 和扩展，但不调用模型：检查扩展装配、四个角色的启动契约、模型目录、RPC 与正常关闭。输出保存到 `.runtime/pi-entry-check.json`。

此前的[真实 API 实测](research/deepseek-framework-verification-20261018.md)验证了异步取证、证据检查、工具超时与子会话续接。它使用模拟靶场和预设任务图，不能代表完整 Aegis 已实现。

本次切换后的依赖、角色、模型连接及文档检查见[切换验证](pi-migration-verification.md)。

Harness 保留在开发依赖中，用 `harness:web`、`harness:cli`、`harness:login` 运行历史对照。`npm ci --omit=dev --ignore-scripts` 可安装 Pi 运行所需依赖；该模式不提供旧 Harness 入口和凭据导入脚本。
