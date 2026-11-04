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

1. **重大修改前务必先询问并征求意见**：
   - AI 助手在修改核心架构、流程逻辑、工具接口、门禁机制或删除/重构模块前，**必须先向用户说明改动方案并询问意见**，获得确认后再实施，严禁擅自做主进行大范围改写。
2. **Aegis 必须保持通用自然语言驱动，严禁在代码中针对单个靶场硬编码解题逻辑（严禁代码作弊）**：
   - **输入形式**：Aegis 的输入是**开放的自然语言任务目标**（例如用户输入的自然语言中可能包含目标 URL/IP 与测试意图），系统必须依靠 LLM 自主理解、动态拆解子任务并根据目标真实响应调用工具取证。
   - **严禁针对特定靶机在代码中做特化优化**：绝对禁止在底层代码、工具接口或驱动逻辑中硬编码特定题目/靶机的解题步骤、专属文件名、特定正则表达式或预设密码凭据（例如把某个 CTF 的反混淆代码、解密 key 或特定文件下载流程直接写进系统代码里）。此类做法等同于测试作弊，完全丧失了智能体黑盒评测的意义。
   - **领域经验与技巧最多只能放入知识库（Skills / 知识库文档）**：如果某种分析技巧或工具使用指南具有通用价值（例如常见 JS 混淆分析思路、多层编码解码技巧、特殊容器文件识别等），**最多只能沉淀在系统的 Skills 技能库或参考文档（References）中**供智能体按需自主检索阅读，底层代码必须保持纯粹的通用性。
3. **不要删除或再度迁移根目录下的 `plugins/`、`config/` 与 `scripts/dsh.sh`**：
   - 根目录下的 `plugins/aegis-access-control`、`plugins/aegis-gates`、`plugins/aegis-console` 是正在活跃使用和演示的独立插件模块；`docs/legacy/harness/` 中保留了同步副本，两边互不干扰。
4. **不要从 `package.json` 中移除 `harness:*` 脚本或 `@deepseek-ai/dsh`**：
   - `npm run web` 与 `npm test` 依然指向 Pi 独立网页（`node src/web/server.mjs`）和 Pi 工作流测试（`node --test tests/*.test.mjs`），保留 `harness:*` 脚本不会影响 Pi 主流程及任何单测。
5. **修改 Pi 模块时请保持 `src/` 与 `tests/` 自包含**：
   - 对 `src/`、`tests/` 的迭代可正常进行，运行 `npm test` 即可验证 Pi 闭环（当前 15/15 通过）。
6. **代码与文档删繁就简，把握离了就不能用的逻辑**：
   - 写代码和写文档时，尽量删繁就简，坚决剔除虚饰、冗余学术包装与过度设计；
   - 牢牢把握「离了就不能运转的核心逻辑」，确保每一行代码、每一个测试和每一条文档都有硬性且唯一的工程价值。
7. **鼓励联网查资料与调研业界成熟方案**：
   - 遇到技术方案选型、靶场规划、工具规范或开源实现不确定时，鼓励主动联网搜索并深入查阅业界前沿项目源码（如 GitHub 开源实现与权威技术标准），杜绝闭门造车或主观臆想；
   - 查证到的结论必须实事求是，有确凿的开源仓库、官方文档或真实代码作为支撑。

