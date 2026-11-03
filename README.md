# Aegis Agent

基于 Pi SDK 的网络安全协作原型。终端与独立网页共用 `AegisController`、证据黑板、准入准出及报告生成逻辑。

## 安装与检查

要求 Node.js 22.19+ 或 24+；项目当前主要使用 JavaScript。首次运行：

```bash
npm ci
node scripts/pi-setup.mjs
node scripts/pi-check.mjs
npm test
```

使用自己的模型凭证，设置 `DEEPSEEK_API_KEY` 后启动。不要把密钥写进仓库。主流程当前使用 `deepseek/deepseek-flash`；ChatGPT 登录仅提供额外 Pi 模型访问，不会自动改变主流程模型。

## 网页入口

```bash
npm run web
```

打开 `http://127.0.0.1:3080`。可通过 `AEGIS_WEB_PORT` 调整端口。网页提供任务状态、证据原文、审查记录、历史报告、暂停、继续、取消与人工指导。

## 终端入口

```bash
node src/index.mjs
```

Linux 本地运行时包装器仍可使用 `./scripts/npm.sh start`。`npm run cli` 是原生 Pi CLI，不等于 Aegis 的审查流程。

## 工作流与边界

初始化本地订单靶场 → 固定任务图 → Web 观察与日志分析并发执行 → 独立工具复核与模型结构化审查 → 依赖任务推进 → 报告复核。

- 当前只授权自动创建的本地演示目标，外部 URL 会被拒绝，未实现任意目标动态规划。
- 工具直接使用本地 HTTP 与文件读取，尚不是 Docker 安全工具平台。
- 没有证据、证据篡改、复核拒绝或格式错误均使流程失败，不生成预设成功报告。
- 暂停在执行边界生效；取消发送 Pi 委派取消事件并中止主机网络请求，不能撤销已发生的读取或远端操作。
- 进程重启后保留证据与报告，但尚无可靠的跨进程执行续接；不要将保存状态等同于继续未完成任务。

历史 Harness 插件及入口见 `docs/legacy/harness/`，不参与当前运行，不再安装 Harness 依赖。

详细使用见 [用户指南](docs/user-guide.md)，本次改造范围与验证见 [Pi 统一改造记录](docs/pi-unification.md)。
