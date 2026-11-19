# 52-Run 专属产物目录 (`work/`) 隔离与归档方案

> **状态**：已落地 (IMPLEMENTED)  
> **涉及文件**：`src/state/store.mjs`、`plugins/aegis-orchestrator/workflow.mjs`、`plugins/aegis-orchestrator/prompts/roles/worker.md`、`skills/cve-exploit/references/playbooks.md`

---

## 1. 背景与痛点

在 `runs/20261117-182922-n1gh-aegis` 等实测中，工兵把下载的样本（图片、PE/ELF 文件）、提取的 SSH 私钥、编写的 RCE 辅助脚本和本地编译出的 Exploit 全部散落在宿主机 `/tmp/` 下（如 `/tmp/t23_exec.py`、`/tmp/anansi_key`、`/tmp/dc/dc`），存在三个明显问题：
1. **多会话并发冲突**：多个演练同时跑时，极易互相覆盖 `/tmp/exp`、`/tmp/ffuf_root.json` 等同名文件；
2. **演练归档残缺**：`runs/<runId>/` 中仅保存了证据文本与 SQLite，样本、私钥与脚本留在 `/tmp/`，清理后无法完整复现；
3. **上下游交接脆弱**：[worker.md](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/prompts/roles/worker.md#L29) 第 29 行原有措辞直接诱导工兵写到 `/tmp/` 下。

---

## 2. 设计方案

### 2.1 创建 Run 专属目录 `runs/<runId>/work/`（[src/state/store.mjs](file:///home/jinyuan/aegis/src/state/store.mjs#L41-L44)）
- 在 `new AegisStateStore()` 创建新 Run（收到首轮用户消息）时，与 `evidence/` 一同创建：
  ```js
  this.workDir = path.join(this.runDir, 'work');
  fs.mkdirSync(this.workDir, { recursive: true });
  ```
- **兼容 `0 boot dirs` 约束**：插件启动未发首轮消息前 `runtime.store` 仍为 `null`，不预先建任何目录；仅在正式建 Run 时一并建好，工兵开局即可直接落盘，无需每次手动 `mkdir -p`。
- 在 `AegisStateStore.loadFromRunDir()` 中同步挂上 `store.workDir = path.join(resolved, 'work')`（非 `readonly` 时确保存在）。

### 2.2 工兵首屏极简透传（[plugins/aegis-orchestrator/workflow.mjs](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/workflow.mjs#L66-L69)）
- 在生成工兵 `Target Intent` 首屏头部时，仅追加一行极短的相对路径提示（不造成 path bloat）：
  ```text
  运行产物目录 (下载样本/脚本/私钥/编译产物存放处): runs/<runId>/work
  ```
  （`bash` 默认工作目录即为仓库根目录，工兵可直接写入 `runs/<runId>/work/...`）。

### 2.3 工兵与技能规范对齐
1. **[plugins/aegis-orchestrator/prompts/roles/worker.md](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/prompts/roles/worker.md#L29)**：
   - 将第 29 行“编写或反复微调 `/tmp/` 下的长脚本”改为引导在当前 Run 的 **`runs/<runId>/work/`** 目录存放并微调长脚本、下载样本、私钥与编译产物，严禁散落写入宿主机 `/tmp/`（远程靶机侧临时落盘仍按需使用靶机 `/tmp/`）。
2. **[skills/cve-exploit/references/playbooks.md](file:///home/jinyuan/aegis/skills/cve-exploit/references/playbooks.md)**：
   - 将宿主机工作目录从 `/tmp/cve_work` 改为当前实例 `runs/<runId>/work/`，与远程靶机 `/tmp/` 明确区分。

---

## 3. 验收标准

1. `npm test` 全部通过（含 `0 boot dirs` 与 `no path bloat in context` 校验）。
2. 启动新演练后，下载文件、私钥、脚本与编译产物均隔离落盘于对应 `runs/<runId>/work/`，宿主机 `/tmp/` 不再新增散落产物。

