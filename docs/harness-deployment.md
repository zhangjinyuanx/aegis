> 历史记录：当前统一 Pi 实现见 [改造记录](pi-unification.md) 与 [用户指南](user-guide.md)。本文命令或结论可能不适用于当前版本。

# DeepSeek Harness 本地部署

> 历史对照记录：当前默认运行基础已改为 [Pi SDK + pi-subagents](pi-deployment.md)。本页保留当时的 Harness 配置和测试事实；使用显式 `harness:*` 命令运行旧入口。

日期：2026-10-13。

## 部署方式

使用官方 npm 包，不复制整套上游源码到项目。选择 npm `latest` 发布版本 `@deepseek-ai/dsh@0.2.0-rc.2`，项目依赖版本固定在 `package.json` 和 `package-lock.json`。框架仍处于预览阶段。

运行时为官方 Linux x64 Node.js `v24.21.0`，下载时核对官方 SHA-256。安装在 `.runtime/node-v24.21.0-linux-x64/`，`.runtime/node` 为本地链接。启动脚本优先使用这个运行时，避免 WSL 调用 Windows npm。

- `scripts/runtime.sh`：设置本地 Node、包命令路径及 `DSH_HOME`。
- `scripts/dsh.sh`：运行官方 Harness CLI，并使用项目根目录作为工作目录。
- `scripts/npm.sh`：使用本地 Linux npm。
- `.dsh/`：本机配置、profile、会话、凭证与日志，不提交 Git。
- `.runtime/`、`node_modules/`：本机运行时与依赖，不提交 Git。

## 使用

```bash
./scripts/npm.sh run harness:web
./scripts/dsh.sh --version
./scripts/dsh.sh headless --help
```

网页监听 `http://127.0.0.1:3080`。首次使用必须打开启动输出中的完整 `?token=...` 登录链接；没有登录 cookie 直接访问普通地址会返回 401。登录后会跳转到普通地址。

在网页 Settings → Models 填写模型凭证；选择 `/home/jinyuan/aegis` 作为工作目录，再开始会话。终端调用参数以已安装版本的 `headless --help` 为准。

网页与终端使用同一个 `.dsh/`，但各自使用 `web` 和 `headless` profile。本机已分别启用 Team；重建配置时运行：

```bash
./scripts/dsh.sh web --help
./scripts/dsh.sh headless --help
./scripts/dsh.sh plugin --profile web add @deepseek-ai/dsh-experimental-agent-team-profile@0.2.0-rc.2
./scripts/dsh.sh plugin --profile headless add @deepseek-ai/dsh-experimental-agent-team-profile@0.2.0-rc.2
```

Team 提供团队消息与共享任务板，不自动实现 Aegis 的 Verifier 两阶段检查或证据黑板。终端入口是单次任务方式，可用 `--session-id` 继续已有会话。模型配置后可尝试：

```bash
./scripts/npm.sh run harness:cli -- "Summarize this repository."
```

本次服务已后台启动，输出保存在 `.dsh/logs/web.log`，进程号保存在 `.dsh/web.pid`；再次启动前应先结束已有服务，避免 3080 端口冲突。此方式没有配置开机启动，重启环境后需重新启动。

## ChatGPT 账号登录

当前安装版的 `llm-pi-ai` 注册了 `openai-codex` OAuth 授权流程，但网页 Models 页没有通用 OAuth 登录按钮。项目补充一个终端入口，调用 Harness 已有的授权服务，凭证仍由 Harness 写入同一 `.dsh/` 存储；没有导入 Pi 的凭证文件。

在自己的交互式终端运行：

```bash
cd /home/jinyuan/aegis
./scripts/npm.sh run harness:login
```

先选择登录方式：`1` 是浏览器登录，`2` 是设备码登录。随后打开终端打印的链接，在浏览器登录 ChatGPT 并完成授权。如终端要求回调地址或授权码，粘贴到该终端。收到“登录成功”后，在网页 **Settings → Models → Add model provider → Third-party model provider** 选择 `openai-codex`，API key 留空并保存，然后在会话模型选择器中选择该提供方的模型。首次 DeepSeek 密钥引导可以选择稍后配置。

`./scripts/login-chatgpt.sh --check` 验证授权流程注册成功，不发起 OAuth 登录。首次脚本遗漏选择类提示的处理，导致登录在选择方式前报错；已补充序号选择与校验，并通过实际交互验证可显示两种登录方式、拒绝无效序号、选择浏览器方式后输出授权链接及回调输入提示；测试随后取消，没有完成账号授权。账号登录由用户完成；随后已通过真实模型调用验证，详见登录后测试记录。登录凭证由文件监听自动重载，通常无需重启服务。

## 依赖恢复

在新的 Linux x86_64 环境，先安装项目本地 Node.js；当前机器已完成这一步：

```bash
./scripts/install-runtime.sh
```

随后恢复依赖：

```bash
./scripts/npm.sh ci
```

本次下载环境原代理不可访问，因此安装时直连官方站点。日常运行保留用户的网络设置；若模型连接失败，应按实际网络配置处理，不能把部署时的代理问题当成模型服务故障。

## 旧代码处理

移除 `extensions/`、`sdk/`、旧 `scripts/`、`test/`、`fixtures/` 与占位 `main.py`；替换 Pi 依赖、锁文件及根 README。保留文档、PPT、演示生成脚本和靶场资料，不删除仓库历史。

## 部署验证

已完成：

- Node.js `v24.21.0` 可运行；官方归档 SHA-256 一致。
- npm 安装 539 个依赖，生成新锁文件；已按版本批准并执行依赖的必要安装脚本。
- `dsh --version` 返回 `0.2.0-rc.2`；网页和 headless 帮助命令正常。
- `node-pty` 实际启动 Bash 并输出测试文本，正常退出。
- web 与 headless 的组合配置均启用 `agent-team`、`tool-agent-team` 与 `ui-agent-team`。
- 本地后台服务已启动；登录链接与 cookie 访问返回 HTTP 200，返回有效 HTML。

后续联调：ChatGPT OAuth 已由用户完成；真实模型调用、Team 任务协作、依赖阻塞和会话恢复已验证。默认传输模式出现返回结果后不退出的问题，SSE 下的单次调用与会话恢复均正常退出；终端入口已指定 SSE。完整记录见 [登录后测试记录](harness-smoke-tests.md)。Aegis 安全任务闭环仍未实现。

执行环境内普通进程禁止监听端口，首次启动曾返回 `EPERM`；服务改在获准的环境中启动后正常。这是执行限制，不是 Kali 或 Harness 不支持 Linux。

## 官方依据

- [官方仓库与 npm 启动方式](https://github.com/deepseek-ai/deepseek-harness)
- [网页使用说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/index.md)
- [Team 插件](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/agent-team-profile/README.md)
