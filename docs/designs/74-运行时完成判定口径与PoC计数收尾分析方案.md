# 74. 运行时完成判定口径与 PoC 计数收尾分析方案

> 状态：**已实施（2026-12-22）**。问题源自 PR #1 复盘文档（`experiments/Aegis-耗时优化与测试方案复盘-20261218.md`）中 Rest 靶场 `optimization-04` 的实测负结果；保持现有测试维度与评测协议不变。

---

## 一、思路说明（问题根因与现状分析）

### 1. 现象：提示词写了“达标即收尾”，为什么 Rest 跑了 31 分钟还是停不下来？
在 `optimization-04`（Rest 靶场，`full` 组）复测中，即使 `lead.md` 已加入强硬的“里程碑收尾”规则，运行到约 **31 分钟** 时仍未收尾并被迫中止：
- 此时 `work/` 下其实已经落盘了 **10 个 `poc_*.py`**（远超“至少 5 项独立实质漏洞”的门槛）；
- 但双图数据库里的任务状态只有 **4 个 `VERIFIED`、8 个 `UNVERIFIED`**；
- Lead 看到 `VERIFIED` 数量没达标，又不断为 `UNVERIFIED` 节点补出 T11～T15 分支，把原本可以早早结束的任务拖进了长尾死循环。

### 2. 三个深层结构性原因
1. **内外完成判定口径脱节（最核心）**
   - 外部评测（及用户真正关心的产出）看的是 **`work/poc_*.py` 里有多少个独立可复跑通过的漏洞 PoC**；
   - Aegis 内部调度和门禁（`graph.db` / `blackboard.md`）看的是 **任务节点 `T#` 是否为 `VERIFIED`**。
   - 当一个工兵因为时间耗尽或触发软超时落入 `UNVERIFIED`（例如已经写完并跑通了 `work/poc_xxx.py`，只是收尾晚了半步没来得及调 `aegis_stop_task`），它的成果在磁盘上已经存在，但在 Lead 的视角里该节点是“失败/未验收”，于是 Lead 不断派新分支去重打或补窟窿。
2. **计划长尾与失败补分支缺乏运行时刹车**
   - 开放 API 场景下，如果前置侦察节点（如 T1）超时变 `UNVERIFIED`，Lead 后续一次性扇出 8 个 10 分钟工兵，再对超时项追加 T#B 补分支，总墙钟时间完全由最慢的 2~3 轮串行长尾决定；仅靠 Prompt 提醒“不要补分支”，在模型面对大量 `UNVERIFIED` 节点时约束力不稳定。
3. **单点 Nday 与开放 API 的长尾控制**
   - 在 Grafana / GeoServer 等单点任务上，Lead 规划/等待/收尾约占 1.5~2.5 分钟；在开放 API 上，一旦解决“已有足够 `poc_*.py` 却因 `UNVERIFIED` 节点不断补分支”的问题，就能把前段并行出洞的优势直接兑现成更短的总完成时间。

### 3. 候选工程方向（仅改运行时，不改现有测试维度）
遵循“增一减一、不做过度设计”原则，保持现有测试协议与评测维度不变，仅在运行时做 2 项极简透出改动（待确认后再实施）：
1. **在黑板与工兵唤醒摘要中实时透出 `work/poc_*.py` 清单（解决“Lead 看不见已落盘 PoC”的盲区）**
   - 每次工兵结束（无论 `VERIFIED` 还是 `UNVERIFIED`）投递信箱唤醒 Lead 时，以及黑板快照投影中，自动附带当前 `work/poc_*.py` 的实时文件清单与总数，让 Lead 明确知道当前已落盘多少个独立 PoC。
2. **`UNVERIFIED` 节点已有 PoC 产物时给出防盲目补分支提示**
   - 当某工兵因超时/未调停机工具落入 `UNVERIFIED`，但 `work/` 下已有其落盘的 `poc_*.py`（或全局 `work/poc_*.py` 数量已达到用户门槛）时，在唤醒摘要中显式提示 Lead：“`work/` 已存在 N 份 `poc_*.py`，请先核对已有产物，若已达标则直接中断剩余可选任务并进入 `poc-review` + `aegis_finish_run`，勿为已有 PoC 的超时节点盲目补分支”。

---

## 二、待讨论的改动清单与验收标准（暂未实施）

| 序号 | 候选改动 | 涉及模块 | 预期收益 | 风险/权衡 |
|---:|---|---|---|---|
| 1 | 黑板投影与工兵唤醒摘要自动附带 `work/poc_*.py` 实时清单与总数 | `plugins/aegis-orchestrator/workflow.mjs`、`src/state/store.mjs` | 消除“已有 10 个 PoC 却只看到 4 个 `VERIFIED`”的信息盲区 | 改动极小，零额外工具，几乎无副作用 |
| 2 | `UNVERIFIED` 节点唤醒摘要中，若检测到 `work/poc_*.py` 已有落盘，提示优先核验已有产物、勿盲目补分支 | `plugins/aegis-orchestrator/workflow.mjs` | 直接拦截 Rest `optimization-04` 这类长尾补分支死循环，让现有“满门槛即收尾”协议真正刹得住车 | 仍须经 `poc-review` + `verify-pocs.py` 独立复跑核验，不把半成品脚本直接算通过 |

### 验收标准（实施后）
1. Rest / VulnAPI 复测中，当 `work/poc_*.py` 达到门槛且主要面已覆盖时，Lead 能稳定收敛并在合理时间内完成 `poc-review` 与 `aegis_finish_run`，不再因 `UNVERIFIED` 补分支拖到 30 分钟以上。
2. 保留 `verify-pocs.py` 独立复跑硬门禁，不降低 PoC 可复现率标准。
3. `npm test` 全部通过，并补充对应的单元测试（验证 `UNVERIFIED` 工兵产出 `poc_*.py` 时的唤醒摘要透出）。

---

## 三、实施记录

- **实施状态**：顺利完成（2026-12-22），共改动 3 个文件（零新工具、零新数据库表、不改测试维度）。
- **核心改动**：
  - `src/state/db.mjs`：新增共享辅助函数 `listWorkPocFiles(runDir)`（严格按 `^poc_.*\.py$` 扫描，自动排除 `fail_poc_` / `dup_poc_` 等非有效前缀），并在 `compileBlackboardMarkdown()` 末尾新增「6. 当前已落盘 PoC 脚本」实时段落（无 `poc_*.py` 时不输出，不污染纯渗透场景）。
  - `plugins/aegis-orchestrator/workflow.mjs`：在 `awaitSpawnedTask()` 的工兵信箱战报中自动附带当前 `work/poc_*.py` 列表与总数；当工兵落入 `UNVERIFIED` 且 `work/` 已有落盘 `poc_*.py` 时，显式附带防盲目补分支收尾提示，引导 Lead 优先核对已有产物并决定是否收敛。
  - `tests/async-mailbox-event.test.mjs`：新增 1 项自动化测试，验证 `compileBlackboardMarkdown()` 仅列出 `poc_*.py`（过滤 `fail_poc_` / `dup_poc_`），以及 `UNVERIFIED` 工兵退出时投递给 Lead 的唤醒消息同时包含实时 PoC 清单与防补分支提示。
- **插曲**：新测试初版断言 `sentMessages.length === 1` 时失败（实际为 `2`，因未调停机工具的工兵先触发了 1 次发往 worker 的 wrapup 提醒，再发 1 次给 `lead` 的战报）；改为按 `target === 'lead'` 过滤后通过。
- **测试验证**：`npm test` 全部通过（**43/43**，`3553ms`）。

