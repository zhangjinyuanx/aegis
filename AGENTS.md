# AGENTS.md — 团队并行开发与 AI 协作约定

> **致协作者及所有 AI 编程助手（Codex / Claude / Antigravity 等）**：在修改、清理或同步本仓库前，请务必阅读以下并行分工说明，**切勿误删队友负责的模块**。

---

## 1. 当前合并状态说明（2026-11-03 合并记录）

在提交 `dd4c09b`（`feat: unify Aegis on Pi with standalone web console and evidence review`）与本地主分支合并时，两位团队成员正在并行推进两个互补方向：

1. **Pi 独立网页控制台与主流程闭环（`src/`、`tests/`、`docs/pi-*.md`）**：
   - 负责基于 Pi SDK 的 `AegisController`、独立网页服务 `src/web/server.mjs`、独立复核 `src/core/review.mjs` 以及 `tests/pi-workflow.test.mjs` 的 15 项自动化测试。
   - 入口命令为 `npm run web`、`node src/index.mjs`、`npm test`。
2. **DeepSeek Harness 独立安全插件体系（`plugins/`、`config/`、`scripts/dsh.sh`）**：
   - 另一位成员正在基于 `plugins/aegis-access-control` 开发并演示**通用命令与参数二级白名单访问控制插件**（含按工具开启的参数白名单 `argWhitelistEnabled + allowedArgs`、防 AI 自篡改配置文件保护 `protectedConfigPaths`，以及独立解耦的插件前端界面 `plugins/aegis-access-control/client.js`）。
   - 该模块需要在项目根目录下保留 `plugins/`、`config/`、`scripts/dsh.sh`、`scripts/harness-setup.mjs` 以及 `package.json` 中的 `harness:*` 脚本与 `@deepseek-ai/dsh` 开发依赖，以便在 DeepSeek Harness 桌面端/网页端直接加载运行。

---

## 2. 给 AI 助手的明确操作守则（请严格遵守）

1. **不要删除或再度迁移根目录下的 `plugins/`、`config/` 与 `scripts/dsh.sh`**：
   - 根目录下的 `plugins/aegis-access-control`、`plugins/aegis-gates`、`plugins/aegis-console` 是正在活跃使用和演示的独立插件模块；`docs/legacy/harness/` 中保留了同步副本，两边互不干扰。
2. **不要从 `package.json` 中移除 `harness:*` 脚本或 `@deepseek-ai/dsh`**：
   - `npm run web` 与 `npm test` 依然指向 Pi 独立网页（`node src/web/server.mjs`）和 Pi 工作流测试（`node --test tests/*.test.mjs`），保留 `harness:*` 脚本不会影响 Pi 主流程及任何单测。
3. **修改 Pi 模块时请保持 `src/` 与 `tests/` 自包含**：
   - 对 `src/`、`tests/` 的迭代可正常进行，运行 `npm test` 即可验证 Pi 闭环（当前 15/15 通过）。

