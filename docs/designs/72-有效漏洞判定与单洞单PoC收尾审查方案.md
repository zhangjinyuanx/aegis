# 72. 有效漏洞判定与单洞单 PoC 收尾审查方案

## 一、思路说明

### 痛点
在近期的漏洞挖掘演练与消融对比中，出现两个直接拉偏结果的问题：
1. **什么都写 PoC，低危/信息项凑数**：把“缺少安全响应头、暴露版本号、公开接口文档、404 目录探测”等纯加固建议也写成 `poc_*.py`，导致脚本数量虚高，无法真实反映漏洞挖掘深度。
2. **同一漏洞拆出多份 PoC**：单工兵把同一个注入点的不同手法拆成多份脚本，或多工兵并行从不同入口打到同一根因时各交一份 `poc_*.py`（例如同一个 SQLi 接口分别在认证路径和绕过路径各写一份），导致“一个漏洞多个 PoC”，既拖慢批量复验，又让漏洞计数失真。

### 核心方向（源头拦截 + 收尾去重，双层协同）
不另起审查子 Agent（避免白白增加 1~3 分钟延迟和一轮调度），而是让 **Worker 源头守底线** + **Lead 收尾前加载专用技能自查**：
1. **源头硬约束（常驻 Prompt，极短必触发）**：在 `worker.md` 里把红线说清——只对突破安全边界的实质有效漏洞写 `poc_*.py`，纯加固/信息项只在摘要里写、不写 PoC；同一根因不拆多份。
2. **收尾细则审查（Skill 按需加载，不占非挖洞任务上下文）**：新增 `skills/poc-review.md`，明确给出「有效漏洞 vs 非漏洞加固项」边界和「按代码/配置根因合并去重」判据。Lead 在全部任务闭环后、调用 `aegis_finish_run` 停表复验之前，只要 `work/` 下存在 `poc_*.py`，就加载 `poc-review` 核对清单：对误写的非漏洞脚本或跨工兵重复根因脚本，直接重命名去掉 `poc_` 前缀（保留最具代表性的 1 份，同步更新台账），然后再调 `aegis_finish_run` 批量复验。
3. **评测口径同步**：在 `experiments/GUIDE.md` 同步这套“实质有效漏洞 + 根因归并”标准，使产品输出与消融人工核对保持同一把尺子。

---

## 二、改动清单与验收标准

### 改动清单

| 文件 | 改动要点 | 增减控制 |
|---|---|---|
| `skills/poc-review.md`（新增） | 极简收尾审查技能（约 25~30 行）：① 有效漏洞 3 条硬判据（实质安全越界、确定性正反对照、明确剔除缺响应头/版本号/公开文档/纯枚举等非漏洞项）；② 同根因合并规则（同一缺陷的不同手法/入口/参数只保留 1 份最完整 PoC，不同根因才分列）；③ Lead 处置动作（统一在原文件名前加 `dup_` 前缀：`mv work/poc_xxx.py work/dup_poc_xxx.py` 并同步 `aegis_script`，不重写业务代码）。 | 新增 1 个精简收尾技能 |
| `plugins/aegis-orchestrator/prompts/roles/worker.md` | 改写第 31 行 PoC 规范句：明确“仅对突破安全边界的实质有效漏洞写 `work/poc_*.py`（纯响应头/版本号/文档暴露等加固项不写 PoC），同一根因只写 1 份”。 | 同句精炼替换，净增 0 行 |
| `plugins/aegis-orchestrator/prompts/lead.md` | 改写第 26 行收尾句：在调用 `aegis_finish_run` 前补一句触发点——“若存在 `work/poc_*.py`，先按 `poc-review` 剔除非漏洞项并合并同根因重复 PoC，再调用 `aegis_finish_run`”。 | 同句并入，净增 0 行 |
| `INDEX.md` | 在技能库索引「取证、日志、二进制与收尾」条目中登记 `poc-review`（更新原子技能总数）。 | +1 条索引 |
| `experiments/GUIDE.md` | 在评测指标说明中补充有效漏洞界定与按根因归并去重规则，与产品口径对齐。 | 精简补充 4~5 行 |

### 验收标准
1. `skills/poc-review.md` 具备合规 YAML frontmatter（`name: poc-review`、`description`），篇幅紧凑、无目标特化硬编码。
2. `worker.md` 与 `lead.md` 行数保持零净增，语义无冲突。
3. `npm test` 全部通过（42/42），且 `verify-pocs.py` 仅扫描 `work/poc_*.py`（被 `mv` 去掉 `poc_` 前缀的重复/信息脚本自动排除出分母）。
4. 方案经用户确认后再实施，完成后在本文档末尾追加「三、实施记录」。

---

## 三、实施记录

- **实施状态**：顺利完成（2026-12-17）。
- **前缀收口**：按用户要求取消 `dup_poc_` / `info_` 二选一，统一为单一前缀 **`dup_`**（`mv work/poc_xxx.py work/dup_poc_xxx.py`），与既有的 `fail_poc_` 命名风格一致，并经核实 `plugins/aegis-orchestrator/scripts/verify-pocs.py` 仅扫描 `work/poc_*.py`，加 `dup_` 前缀即自动排除出复验分母。
- **变更落地**：
  - 新增 `skills/poc-review.md`（27 行）；
  - 精炼更新 `plugins/aegis-orchestrator/prompts/roles/worker.md`（L31，净增 0 行）与 `plugins/aegis-orchestrator/prompts/lead.md`（L26，净增 0 行）；
  - 同步更新 `INDEX.md`（53 个原子技能）与 `experiments/GUIDE.md`（有效漏洞与根因去重口径）。
- **测试验证**：`npm test` 全部通过（**42/42**，`3694ms`）。

