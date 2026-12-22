# 74. 运行时完成判定口径与 PoC 计数收尾分析方案（待评审）

> 状态：**分析与方案阶段（暂未实施任何代码改动）**。问题源自 PR #1 复盘文档（`experiments/Aegis-耗时优化与测试方案复盘-20261218.md`）中 Rest 靶场 `optimization-04` 的实测负结果。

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
3. **Nday 单点与 API 广面的架构定位差异**
   - 在 Grafana（0.9m vs 3.7m）、GeoServer（3.8m vs 8.4m）这类单点一击必杀任务上，Lead 自身规划/读证/收尾约占 1.5~2.5 分钟，多智能体编排的固定开销无法在 1 分钟内摊薄；
   - Aegis 的结构性优势在于**广面、多根因、并行发现吞吐**（第二轮 VulnAPI 前 5 个 PoC 2.3m 落盘 vs vanilla 8.6m；Rest 12.9m vs 26.1m），但目前被长尾补分支和收尾拖延抹掉了前段优势。

### 3. 候选工程方向（轻量、不推倒重来）
遵循“增一减一、不做过度设计”原则，优先考虑以下 3 个低侵入改动组合（待确认后再实施）：
1. **在黑板/工具回显中实时透出 `work/poc_*.py` 现状（解决“Lead 看不见已落盘 PoC”的盲区）**
   - 每次工兵结束（含 `UNVERIFIED`）投递信箱唤醒 Lead 时，或黑板快照中，自动附带一行当前 `work/poc_*.py` 列表与数量（以及该工兵新落盘的 `poc_*.py`），让 Lead 知道“即使 T# 超时未调 `aegis_stop_task`，有效 PoC 已经落盘，不需要另起补分支重打”。
2. **提供轻量“阶段性 PoC 验真”或允许 `aegis_finish_run` 前按 PoC 计数收敛**
   - 当 `work/poc_*.py` 达到用户指定门槛且 Lead 决定收尾时，允许 Lead 直接中断剩余可选 `RUNNING` 任务并进入 `poc-review` + `aegis_finish_run`（目前 `aegis_finish_run` 默认在存在 `RUNNING` 任务时拦截，需显式 `interrupt_agent` 或 `force: true`）。
3. **对失败补分支增加软护栏**
   - 在 `aegis_update_plan` 或黑板提示中显式统计 `UNVERIFIED` 补分支次数，并在存在足够 `work/poc_*.py` 时向 Lead 提示优先核验已有 PoC、停止追加新分支（不硬性锁死工具，保留 Agent 自主判断权）。
4. **评测协议分层（不改代码，用于论文/消融公平呈现）**
   - Nday 单点与开放 API 广面分开汇总；在开放 API 上补充 **固定时间预算覆盖率（如 20 分钟内独立有效根因数）** 或 **time-to-N（落盘前 5 个可复跑 PoC 耗时）**，同时补齐 `aegis`（仅插件无 skills）组并做多轮重复实验。

---

## 二、待讨论的改动清单与验收标准（暂未实施）

| 序号 | 候选改动 | 涉及模块 | 预期收益 | 风险/权衡 |
|---:|---|---|---|---|
| 1 | 工兵回报/黑板自动附带 `work/poc_*.py` 实时清单（含 `UNVERIFIED` 工兵落盘脚本） | `plugins/aegis-orchestrator/workflow.mjs`、`src/state/store.mjs` | 消除“已有 10 个 PoC 却只看到 4 个 VERIFIED”的信息盲区，直接减少无效补分支 | 改动极小，零额外工具，几乎无副作用 |
| 2 | `UNVERIFIED` 节点已落盘有效 `poc_*.py` 时，在唤醒摘要中显式提示“已有产物，先复核勿盲目重派” | `plugins/aegis-orchestrator/workflow.mjs` | 直接拦截 Rest `optimization-04` 这类长尾补分支死循环 | 需注意不能把未跑通的半成品脚本误当成已证实洞（仍须 `poc-review` + `verify-pocs.py` 复验） |
| 3 | 消融实验补充固定预算覆盖协议与 `aegis` 组对照 | `experiments/GUIDE.md` | 公平展示 Aegis 在广面并行发现上的真实吞吐优势 | 需重跑补齐 `aegis` 组与重复样本 |

### 验收标准（实施后）
1. Rest / VulnAPI 复测中，当 `work/poc_*.py` 达到门槛且主要面已覆盖时，Lead 能稳定收敛并在合理时间内完成 `poc-review` 与 `aegis_finish_run`，不再因 `UNVERIFIED` 补分支拖到 30 分钟以上。
2. 保留 `verify-pocs.py` 独立复跑硬门禁，不降低 PoC 可复现率标准。
3. `npm test` 全部通过，并补充对应的单元测试（验证 `UNVERIFIED` 工兵产出 `poc_*.py` 时的唤醒摘要透出）。

---

## 三、实施记录

- 暂未实施，待评审确认上述候选改动（优先推荐先做第 1、2 项极简运行时透出）后再推进。
