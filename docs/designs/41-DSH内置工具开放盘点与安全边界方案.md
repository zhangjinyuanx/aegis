# 41. DSH 内置工具开放盘点与安全边界方案

> **排查基准**：核对 Web `Standard mode` 实际挂载清单（`node_modules/@deepseek-ai/dsh-web-app/presets/standard.patch.yml`）与 Aegis 角色白名单（[`plugins/aegis-orchestrator/roles.mjs`](../../plugins/aegis-orchestrator/roles.mjs)）、运行时门禁（[`plugins/aegis-orchestrator/index.mjs`](../../plugins/aegis-orchestrator/index.mjs)）。

---

## 1. 已开放工具总览（含本轮新增）

| 工具名 | 来源包 | 开放角色 | 作用与安全约束 |
| :--- | :--- | :--- | :--- |
| `bash` | `@deepseek-ai/dsh-tool-bash` | Lead（仅限先期探活）、Worker | 命令行取证主通道；默认前台 120s 超时后自动转后台 job |
| `job_output` / `job_list` / `job_kill` | `@deepseek-ai/dsh-tool-jobs` | Worker | 接管超 120s 转后台的命令行任务，`job_output` 已纳入 `[E#]` 自动存证 |
| `read` | `@deepseek-ai/dsh-tool-fs` | Lead、Worker | UTF-8 按行安全读取文本/日志/源码 |
| **`read_image`** *(新增)* | `@deepseek-ai/dsh-tool-fs` | Lead、Worker | 多模态看图（纯文本模型路由下由 DSH 底层自动拒绝，切视觉模型时可直接看图免写 ASCII 脚本） |
| **`grep` / `glob`** *(新增)* | `@deepseek-ai/dsh-tool-fs-search` | Lead、Worker | 快速只读检索已下载源码、JS 目录与临时字典，减少无谓 `bash find/grep` 碎片实证 |
| **`write` / `edit`** *(新增·限路径)* | `@deepseek-ai/dsh-tool-fs` | Worker | 便于编写/修改 `/tmp/` 下长利用脚本；`tools.guard` 通过 `isAllowedScratchWritePath` **强制锁死仅允许 `/tmp/` 与 `/var/tmp/`（且解析符号链接），严禁改写仓库与 `runs/` 状态库** |
| `skill` | `@deepseek-ai/dsh-tool-skill` | Lead、Worker | 按需渐进阅读 `skills/` 手册 |

---

## 2. 按场景权衡、暂缓开放的工具与原因

| 工具名 | 来源包 | 潜在价值 | 暂缓开放原因 / 使用前提 |
| :--- | :--- | :--- | :--- |
| `web_search` / `web_fetch` | `@deepseek-ai/dsh-tool-web` | 检索未知服务指纹、公开漏洞公告与新 CVE 利用思路 | **黑盒打靶测评红线**：公开靶机攻略在网上广泛存在，放开 `web_search` 易导致模型直接搜索原题 Walkthrough 作弊；仅适合真实内网/授权众测场景对 Lead 开放，靶场评测继续禁用 |

---

## 3. 刻意保持屏蔽（与 Aegis 架构冲突或无必要）的工具

1. **`subagent` / `subagent_fork` / `workflow`（`@deepseek-ai/dsh-tool-subagent` / `dsh-tool-workflow`）**
   - Aegis 已使用 `aegis_create_plan` / `aegis_update_plan` / `aegis_dispatch_plan` 驱动 SQLite 双图状态机与证据门禁；放开 DSH 原生子智能体会产生脱离 `graph.db` 与 `report.md` 管控的“游离任务”。
2. **`todo_write` / `create_goal` / `get_goal` / `update_goal`（`dsh-tool-todo` / `dsh-tool-goal`）**
   - 与双图任务板（`tasks` 表与 `blackboard.md`）职责重叠，易使 Lead 把计划写进本地 todo 而不更新 `graph.db`。
3. **`ask_user_question` / `present`（`dsh-tool-ask-user` / `dsh-tool-present`）**
   - 渗透任务与 headless 自动跑测要求全自主闭环推进；放开交互询问工具会导致模型一遇阻碍就停机等人回答。
4. **未挂载包 `@deepseek-ai/dsh-tool-bash-persistent`（在 `node_modules`，未进 `standard.patch.yml`）**
   - 在多轮 `bash` 调用间共享 cwd 与环境变量的有状态 shell；对多工具交叉取证而言，无状态隔离 shell 更不易残留路径/环境变量污染，且当前已打通 `timeoutMs` 与 `job_output`，无需引入。

