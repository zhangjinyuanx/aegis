# 67 - PoC 命名规范与收尾自动批量验证方案

## 一、核心思路

演练过程中，不同工兵会在 `work/` 下各自编写验证脚本，但在出终审报告前缺少一次“全量独立复跑”：
- 临时探测脚本和正式 PoC 混在一起，分不清哪些应该纳入终审验收；
- 单个 PoC 写得缺参数、有语法错误或超时卡死时，如果不做隔离，逐个手跑既慢又容易中途打断；
- 单纯靠脚本看退出码还不够稳妥（例如宽松断言导致的假通过，或有状态业务二次重放结果变化），需要**脚本负责全量自动化复跑与统计，Lead 在写报告前扫一眼汇总与输出摘要做终审把关**。

解决方向分三步，底层脚本与薄工具复用同一份实现：
1. **统一命名与退出码契约**：正式可验收的 PoC 统一命名为 `work/poc_<简短标识>.py`，必须支持无参直接运行，并用标准退出码表态（`0` 表示确认复现，`1` 表示未复现，其他非零码或异常表示脚本出错），stdout 打印简洁的正反对照证据；临时辅助脚本不以 `poc_` 开头，自然分流。
2. **新增故障隔离批量验证脚本**：在插件自带的 `scripts/` 目录下提供零依赖的 `verify-pocs.py`，自动扫描目标目录的 `work/poc_*.py`，每条在独立子进程中运行并设单条硬超时；**任意一条报错、返回非零或超时都绝不退出主流程**，记录详情后继续跑下一条，直至全部遍历完成，输出汇总表（总数 / PASS / FAIL / ERROR / TIMEOUT）并落盘 `poc-verify.json`。
3. **薄封装工具 `aegis_verify_pocs` 接入收尾阶段**：在插件工具层注册极薄的 `aegis_verify_pocs` 工具（仅对 Lead 开放，Worker 加入黑名单），自动绑定当前会话 `runDir` 调用 `verify-pocs.py`（杜绝多会话 `latest` 串台与路径拼错）。全部任务闭环、撰写终审报告前，Lead 调用一次 `aegis_verify_pocs` 审阅统计与输出摘要后再输出终审报告。

---

## 二、改动清单与验收标准

| 文件 / 模块 | 改动要点 |
|---|---|
| `plugins/aegis-orchestrator/scripts/verify-pocs.py` | **新建**（Python 3 标准库，零外部依赖）：<br>- 支持入参 `latest`（默认）、`<runId>` 或具体目录，以及 `--timeout <秒>`（默认 30s）；<br>- 按字母序扫描 `work/poc_*.py`（非 `poc_` 开头忽略），若无 PoC 正常返回 0 并提示 `TOTAL: 0`；<br>- 逐条独立子进程执行，捕获退出码、耗时与精简 stdout/stderr，单条失败/异常/超时均记录后继续遍历；<br>- 终端打印可读汇总表与每条摘要，并落盘 `poc-verify.json`（含汇总统计与逐条详情）。 |
| `plugins/aegis-orchestrator/tools/definitions.mjs` & `handlers.mjs` | 新增薄工具 `aegis_verify_pocs`（可选参数 `timeout`），绑定当前会话 `store.runDir` 调用 `verify-pocs.py` 并返回结构化统计与摘要。 |
| `plugins/aegis-orchestrator/roles.mjs` | 将 `aegis_verify_pocs` 加入 `BASE_DENIED_TOOLS.worker` 黑名单（仅 Lead 可调）。 |
| `plugins/aegis-orchestrator/prompts/roles/worker.md` | 补充 PoC 命名与退出码契约：正式验证脚本统一放 `work/poc_<简短标识>.py`，无参可跑，`exit 0` 确认复现 / `exit 1` 未复现，stdout 输出简短正反对照摘要；辅助脚本不用 `poc_` 前缀。 |
| `plugins/aegis-orchestrator/prompts/lead.md` | 在收尾纪律中补充：全部任务闭环、撰写终审报告前，调用 `aegis_verify_pocs` 批量复跑验证，审阅统计与输出摘要后再输出终审报告。 |
| `skills/cve-lookup.md` | 与 `work/poc_<简短标识>.py` 及退出码契约对齐（零净增行数）。 |
| `INDEX.md` | 在 `plugins/aegis-orchestrator/` 的 `tools/` 与 `scripts/` 说明中补充 `aegis_verify_pocs` 与 `verify-pocs.py`。 |
| `tests/` | 新增自动化单元测试，覆盖混合目录（`PASS` / `FAIL` / `ERROR` / `TIMEOUT` + 非 `poc_` 脚本）、空目录及角色权限隔离，验证故障不中断、统计与落盘 JSON 准确。 |

### 验收标准
1. 混合目录下同时存在正常通过、失败、抛异常、超时的 `poc_*.py` 与非 `poc_` 辅助脚本时：`verify-pocs.py` 与 `aegis_verify_pocs` 均仅执行 `poc_*.py`，不因中途故障退出，全部跑完且统计数字与落盘 `poc-verify.json` 100% 准确。
2. 目录中无 `poc_*.py` 时平稳退出，返回 `total: 0`。
3. Worker 无法调用 `aegis_verify_pocs`，Lead 正常调用且严格绑定当前会话 `runDir`。
4. 现有及新增 `npm test` 全部通过。

---

## 三、实施记录

- **完成情况**：已按清单完成全部改动——新增 [verify-pocs.py](../../plugins/aegis-orchestrator/scripts/verify-pocs.py)、在 [definitions.mjs](../../plugins/aegis-orchestrator/tools/definitions.mjs) 与 [handlers.mjs](../../plugins/aegis-orchestrator/tools/handlers.mjs) 注册薄工具 `aegis_verify_pocs`、在 [roles.mjs](../../plugins/aegis-orchestrator/roles.mjs) 对 Worker 加入黑名单隔离，并同步更新 [worker.md](../../plugins/aegis-orchestrator/prompts/roles/worker.md)、[lead.md](../../plugins/aegis-orchestrator/prompts/lead.md)、[cve-lookup.md](../../skills/cve-lookup.md) 与 [INDEX.md](../../INDEX.md)。
- **插曲与修正**：初版单元测试暴露出 Python 未捕获运行时异常的退出码同样为 `1`，若仅按 `returncode == 1` 判定会把脚本崩溃误记为业务 `FAIL`。已在 `verify-pocs.py` 中增加 `stderr` 崩溃特征（`Traceback (most recent call last):` / `SyntaxError:`）区分，崩溃准确归类为 `ERROR`。
- **测试验证**：新增 [poc-verify.test.mjs](../../tests/poc-verify.test.mjs) 覆盖混合故障隔离遍历、非 `poc_` 忽略、JSON 落盘、空目录与角色权限隔离；`npm test` 全量 **41/41 通过**（3.47s）。

