# Aegis Agent

基于 DeepSeek Harness，面向渗透测试、黑盒漏洞挖掘与应急响应分析的 Agent 项目。

旧 Pi 演示代码已移除。当前先部署官方 Harness 和 Team，Aegis 的角色指导、准入准出流程、证据黑板与安全工具接入尚待开发。

## 启动

项目使用本地 Linux Node.js，不依赖 Windows 的 Node/npm。

```bash
# 网页入口
./scripts/npm.sh start

# 查看终端入口参数
./scripts/dsh.sh headless --help

# 查看框架版本
./scripts/dsh.sh --version
```

网页监听 `127.0.0.1:3080`。首次打开请使用启动输出中带 `?token=...` 的完整登录链接；登录后可使用普通地址。首次使用在 Settings → Models 配置模型凭证，再选择工作目录。不要把 API key 提交到仓库。

ChatGPT 账号登录：在自己的终端运行 `./scripts/npm.sh run login:chatgpt`，按提示在浏览器授权，再在模型设置中添加 `openai-codex`（API key 留空）。

终端调用已配置 ChatGPT OAuth 与 SSE：`./scripts/npm.sh run cli -- "你的任务"`。实际联调结果见 [登录后测试记录](docs/harness-smoke-tests.md)。

部署详情、Team 配置及验证记录见 [Harness 部署说明](docs/harness-deployment.md)。

## 项目资料

- [当前 PPT 草稿](文档/演示/Aegis-Agent-DeepSeek-Harness-PPT-草稿.md)
- [文档目录](文档/README.md)
- [导师需求记录](文档/与许翔通话-2026-10-12-需求调整.md)
- [准入准出方案](docs/research/task-admission-acceptance-methods.md)
- [靶场资料](docs/labs/README.md)
- [英文 Proposal（重写中）](文档/Aegis-Project-Proposal.md)
- [NYU 基线部署](docs/nyu-baseline-deployment.md)
- [NYU 基线实测](docs/nyu-baseline-smoke-tests.md)

当前方案以 PPT 草稿为主，部署与实测以对应记录为准。旧 Pi 演示说明、旧版幻灯片导出与截图已清理；两个旧 Proposal 草稿已删除，英文 Proposal 从 Terms of Reference 开始重写。
