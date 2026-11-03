# Aegis 简要用户使用手册

Aegis 是一个多角色协同安全取证与渗透测试智能体系统，同时支持 **DeepSeek Harness 插件化网页界面**、**Pi 独立网页控制台** 与 **终端三区域看板**。

---

## 1. 快速启动

在项目根目录下运行：

```bash
# 模式 A：启动 DeepSeek Harness 插件化网页端 GUI（含独立「🔒 访问控制策略」弹窗与「🛡️ Aegis 安全控制台」）
./scripts/npm.sh run harness:web

# 模式 B：启动 Pi SDK 独立网页控制台（默认 http://127.0.0.1:3080）
./scripts/npm.sh run web

# 模式 C：启动交互式终端三区域看板（TUI）
./scripts/npm.sh start

# 模式 D：运行自动化测试
./scripts/npm.sh test
```

> **提示**：所有模式共用 `runs/<runId>/` 证据黑板目录。DeepSeek Harness 的三大插件位于 `plugins/` 目录下（`aegis-access-control` 命令与参数二级白名单插件、`aegis-gates` 准入/准出双门禁插件、`aegis-console` 网页控制台插件），启动 `harness:web` 时由 `scripts/harness-setup.mjs` 自动挂载。

---

## 2. 网页端操作说明

### DeepSeek Harness 插件化界面（`harness:web`）
打开终端打印的带 token 链接（如 `http://127.0.0.1:3080/?token=...`）：
- **「🔒 访问控制策略」按钮**（由 `@aegis/dsh-plugin-access-control` 独立提供）：可单独开关每条命令、按需开启/关闭某条命令的「参数白名单」并配置允许访问的目标地址，且具备防 AI 自篡改保护。
- **「🛡️ Aegis 安全控制台」按钮**（由 `@aegis/dsh-plugin-console` 提供）：包含阶段与协同任务板、证据黑板与原件检视、终审安全评估报告三大标签页。

### Pi 独立网页控制台（`npm run web`）
打开 `http://127.0.0.1:3080`（仅绑定本地回环地址）：
1. 点击开始，等待 Pi 初始化及任务执行。
2. 在任务表查看角色、依赖、状态及失败原因。
3. 点击 `E#` 查看原始文件与审查记录；发现与假设单独展示。
4. 支持暂停、继续、取消与人工指导（`steer`）。

---

## 3. 终端界面区域与高频快捷键

终端界面分为三个核心区域：
- **[1] 执行步骤区 (Steps)**：展示任务理解、拆解、准入审查、Worker 异步执行、准出验收与终审 6 个阶段。
- **[2] 任务板 (Task Board)**：展示 `T1..Tn` 任务依赖关系、负责角色、三态监控以及准入/准出审查结果。
- **[3] 证据黑板 (Evidence Blackboard)**：分层展示已确认结论 `F#`、客观观察 `O#`、待验假设 `H#` 以及原始证据文件 `E#`。

| 按键 / 命令 | 说明 |
| :--- | :--- |
| **`Tab`** 或 **`1` / `2` / `3`** | 在三个区域之间切换焦点 |
| **`z`** | 一键放大/还原当前关注区域 |
| **`Enter`** / **`/evidence E#`** | 弹出原始证据查看窗（显示磁盘路径、SHA-256 与原始报文） |
| **`/start` / `/pause` / `/resume` / `/cancel`** | 启动、暂停、继续或终止运行并保存报告 |
| **`/steer T# <说明>`** | 给指定任务下发人工引导 |
| **`/fault`** | 演练防幻觉与门禁拒绝测试 |

---

## 4. 运行产物与数据位置

每次运行保存到 `runs/<runId>/`，包含 `state.json`、`blackboard.jsonl`、证据文件 `evidence/`、`report.md` 与 `result.json`。只有原始证据文件存在且 SHA-256 匹配、引用有效、工具独立复核通过、模型明确返回 `ACCEPT` 时，任务才可达到 `VERIFIED`。
