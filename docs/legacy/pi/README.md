# Pi 历史实现与独立测试归档

此目录保留 Aegis 早期基于 Pi SDK（`@earendil-works/pi-coding-agent`）开发的独立控制器、独立网页控制台（Express）、终端 TUI 以及相关脚本与单测，用于历史审阅和参考归档。

---

## 包含内容
- `src/core/controller.mjs`: 基于 Pi SDK 的 AegisController
- `src/core/review.mjs`: Pi 独立复核解析器
- `src/ui/`: 终端命令行 TUI 界面
- `src/web/`: 独立网页服务与前端页面
- `src/index.mjs`: CLI 启动入口
- `scripts/`: Pi 启动与登录脚本（`pi.sh` 等）
- `config/`: Pi 智能体与模型配置（`lead.md`、`models.json`、`agents/` 等）
- `tests/pi-workflow.test.mjs`: 针对 Pi 控制器与独立 Web 服务的 15 项工作流测试
- `docs/`: 历史部署与迁移文档

---

## 当前主线架构
系统现已全面统一迁移至 **DeepSeek Harness 原生插件体系**：
- 插件主目录：`plugins/aegis-access-control/`、`plugins/aegis-orchestrator/`、`plugins/aegis-console/`
- 底层共享核心：`src/state/`（黑板与证据）、`src/core/gates.mjs`（双门禁）、`src/core/distill.mjs`（知识蒸馏）
- 技能库：`skills/`（与 `.dsh/skills/` 联动）
- 启动入口：`bash scripts/dsh.sh web`

