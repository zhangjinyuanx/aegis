# 23-去完工偏见与中性停机机制设计：从 complete_task 到 stop_task

> **文档定位**：深入剖析“命名即诱导（Semantic Priming）”在智能体任务终结阶段引发的认知偏差与假阴性误判，阐明工兵在时间耗尽或中断时硬下结论导致的“假假设滚雪球”根因，并提出彻底废除 `aegis_complete_task`、全面重构为中性 `aegis_stop_task` 的事实封存机制方案。

---

## 一、 问题根因：命名即诱导与交卷焦虑（Semantic Priming & Premature Verdict）

### 1.1 真实实战切片复盘（`20261115-222759-804w-aegis`）
在针对本地二进制提权漏洞（`msg_root` 堆栈溢出）的实战演练中，系统暴露了一个极其隐蔽的认知死锁：
1. **中途掐断**：工兵在逆向分析二进制时，因单条探测命令耗时较长触发了超时收尾；
2. **强制交卷**：调度器向工兵注入收尾提示，工兵被要求调用 `aegis_complete_task`；
3. **仓促脑补**：由于工具名称是 `complete_task`（完成任务），模型产生强烈的“交卷焦虑”，认为既然是任务完成，就必须给出一个定性答卷（Verdict）。但在探查尚未做透、离成功仅差一行命令控制 `argv[0]` 的情况下，模型只能根据表面片面线索去**概率猜测**，匆忙断言：“argv[0] 是系统固定的不可变常量，该二进制大概率不可利用”；
4. **主控轻信与高价值资产误杀**：主控 Lead 看到工兵通过 `complete_task` 上报了“不可利用”，直接信以为真，判定该资产已被充分证明无效，从而关闭了唯一正确的提权路径，转而去深挖虚无缥缈的定时任务，最终全盘陷入死锁。

### 1.2 物理现实与大模型特性的根本矛盾
- **物理现实**：如果一个任务是因为时间预算耗尽、外部网络抖动或命令卡死而被 `interrupt` 打断的，**这个任务在物理上就是“未完成（Unfinished / Inconclusive）”**！
- **认知悖论**：要求智能体在一个被强行中断的任务里调用 `complete_task`，本质上是在**强迫大模型在信息不全的情况下编造结论**。大模型为了迎合“完工”的语义，必然会启动概率脑补，把“我还没测完”粉饰成“目标不存在漏洞”。
- **结论**：**未完成时下的任何定性结论，本质上全是幻觉。**

---

## 二、 标杆借鉴：ARTEX 的事实封存哲学

查阅 ARTEX 官方源码（[`references/ARTEX/agent/worker.go` 第 136-139 行](file:///home/jinyuan/aegis/references/ARTEX/agent/worker.go#L136-L139)）：
ARTEX 在底层架构上**根本不存在 `complete_task` 这种诱导性工具**。
```go
// ARTEX 官方超时收尾规约：
const settleWrapUpPrompt = "你即将因预算耗尽被终止。不要再运行任何命令/探测。请依次：(1) 把你上面已识别但还没写回的内容逐条写回——新资产用 insert_assets、探索结论/事实用 record_fact、确认漏洞用 report_finding；(2) **最后单独用一句话纯文本**总结你做了什么、得到哪些关键结论（这句会作为本次运行的结果展示，务必输出）。"
```
ARTEX 的核心哲学是：
1. **中性收敛**：工兵只负责把已经确凿发现的端点、账密和观测到的物理事实写入图谱；
2. **绝不强求定性**：如果时间用尽，只要求说清楚“做了什么、观察到什么”，严禁工兵下全局性的定性大结论。

---

## 三、 重构方案：全面升级为中性 `aegis_stop_task`

根据 `AGENTS.md` 准则（**坚决不留僵尸别名，彻底做减法重构**），系统将彻底下线 `aegis_complete_task`，全面统一至中性的 **`aegis_stop_task`**。

### 3.1 工具定义（`definitions.mjs` & `handlers.mjs`）
工具更名为 `aegis_stop_task`，定位为**“停止当前意图攻坚，封存执行现场与阶段性实证”**：
- **核心参数**：
  - `taskId`: 任务编号（如 T1）；
  - `status`: 任务停止状态：
    - `"COMPLETED"`：已按意图要求做深探透，具备确定性结论；
    - `"INTERRUPTED"`：因时间耗尽、环境受阻或被外部打断，**仅封存现场，未做结论**；
  - `summary`: 1~2 句话陈述客观事实或中断现场；
  - `evidenceId`: 认领的关键实证编号 `[E#]`；
  - `findingTitle` / `severity` / `reproductionCommand`: 仅在确认复现出漏洞时填报。

### 3.2 提示词体系重塑（Prompt Refactoring）

#### 1. 收尾提示词（`worker-wrapup.md` / `roles.mjs`）
彻底去除“交卷”色彩，注入强硬的“反妄断红线”：
```markdown
# 任务执行截断与现场封存指令 (Worker Stop Settlement)

你当前执行的意图已达到分配的时间或轮数预算上限，已被系统强行中断。
【红线警示】：当前探索尚未探透，严禁凭猜测妄下“目标不存在漏洞”或“某资产不可利用”的终局否定结论！

请立即执行现场封存：
1. 若发现了新端口或账密，立即调用 aegis_record_asset / aegis_record_credential；
2. 调用 aegis_stop_task(taskId, evidenceId, summary, status: "INTERRUPTED")：
   - 客观陈述你刚才执行到了哪一步、当前卡点在何处、沉淀了哪条中间实证；
   - 严禁主观脑补，如实陈述中断现场退出！
```

#### 2. 工兵准则（`worker.md`）
在第 6 条纪律中，将“收敛退出与法定交付”升级为“法定停机与现场封存”：
- 退出必须调用 `aegis_stop_task`；
- 意图探透时以 `status: "COMPLETED"` 交付；
- 中途受阻或被叫停时以 `status: "INTERRUPTED"` 退出，严禁把“未做完”包装成“无漏洞”。

#### 3. 主控 Lead 防误杀联动（`lead.md`）
在主控决策树中明确增加一条认知规则：
> **【未完成不等于证伪】**：若工兵是通过 `status: INTERRUPTED` 停下退出的，表明该资产/端点**仅仅是因为时间或单条命令挂起而中断，绝未被证伪**！Lead 严禁直接将其标记为无效资产；后续如有更精确的原语（如换用特定参数/不同启动方式）或战术需要，该方向依然属于未开垦的高价值线索。

---

## 四、 彻底废除旧接口的影响面与全量迁移清单

遵循用户明确指示：**不保留别名兼容，坚决剔除僵尸接口**。

| 涉及模块 | 文件路径 | 改动内容 |
| :--- | :--- | :--- |
| **工具定义** | `plugins/aegis-orchestrator/tools/definitions.mjs` | 将 `aegis_complete_task` 彻底替换为 `aegis_stop_task`，补充 `status` 字段说明 |
| **工具实现** | `plugins/aegis-orchestrator/tools/handlers.mjs` | 函数更名为 `aegis_stop_task`，支持 `status: COMPLETED / INTERRUPTED` 回写图状态 |
| **角色白名单** | `plugins/aegis-orchestrator/roles.mjs` | `ROLE_ALLOWED_TOOLS.worker` 中移除旧名，替换为 `aegis_stop_task` |
| **工兵 Prompt** | `plugins/aegis-orchestrator/prompts/roles/worker.md`<br>`worker-wrapup.md` | 全量更新命令指引与反妄断红线 |
| **主控 Prompt** | `plugins/aegis-orchestrator/prompts/lead.md` | 增加对 `INTERRUPTED` 任务防误杀规则 |
| **调度驱动核心** | `plugins/aegis-orchestrator/workflow.mjs` | `waitForReport` 事件与说明文本更新为 `aegis_stop_task` |
| **测试套件** | `tests/dispatch-contract.test.mjs`<br>`tests/dynamic-workflow.test.mjs`<br>`tests/lab-target-e2e.test.mjs` | 所有单测调用点全量迁移至 `aegis_stop_task` |
| **系统索引与文档** | `INDEX.md`<br>`plugins/aegis-orchestrator/README.md` | 对齐工具命名与设计索引 |
