# Aegis 消融测试方法指南 (`experiments/GUIDE.md`)

本目录用于归档每一轮完整的消融评测结果。**每一轮完整测试项目单独新建一个 `.md` 文件**（如 [ablation-01.md](ablation-01.md)），表内以**靶场为纵轴、评测指标为横轴**直接记录三组对照数据。

---

## 一、三组递进消融配置

通过 `AEGIS_MODE` 物理隔离 `DSH_HOME`，三组共享同一底层模型（`deepseek-flash`、`reasoningEffort: "high"`、`danger-full-access`），核心区别如下：

| 组别 | 启动命令 | Aegis 插件 | `skills/` 技能库 | 数据目录 |
|---|---|---|---|---|
| **`vanilla`（原生 DeepSeek Harness）** | `AEGIS_MODE=vanilla npm start` | ❌ 无 | ❌ 无（0 技能描述泄漏） | `.dsh-ablation/vanilla` |
| **`aegis`（Aegis 去掉 `skills/`）** | `AEGIS_MODE=aegis npm start` | ✅ 有 | ❌ 无（0 技能描述泄漏） | `.dsh-ablation/aegis` |
| **`full`（完整版 Aegis）** | `npm start`（默认 `full`） | ✅ 有 | ✅ 有 | `.dsh` |

- **`vanilla`（原生 DeepSeek Harness）**：纯原生 DSH 运行环境，不加载 Aegis 插件也不挂载 `skills/`；仅依赖原生工具与通用推理自主探索，没有任务图调度、双阶段门禁、证据黑板、Lead/Worker 角色提示词及 `aegis_finish_run` 批量 PoC 复验。
- **`aegis`（Aegis 去掉 `skills/`）**：加载完整 Aegis 插件（`@aegis/dsh-plugin-orchestrator` 与 `@aegis/dsh-plugin-console`），保留双图拓扑调度、准入/验收门禁、证据黑板、角色提示词（`lead.md` / `worker.md`）与自动化 PoC 复验，但物理移除 `skills` 软链（确保 `<available_skills>` 零技能泄漏），用于单独衡量 Aegis 编排与门禁机制的贡献。
- **`full`（完整版 Aegis）**：在 `aegis` 组基础上挂载完整 `skills/` 安全战术技能库（策略引导与各类漏洞盲区/判据手册），用于衡量领域技能库带来的额外增益。

---

## 二、控制变量与统一度量

1. **重置靶场**：本地靶场每切换一组必须恢复干净状态（Docker `down && up -d`、VMware 恢复快照）；公网靶站尽量保持无害只读验证并清理自建测试对象。
2. **统一 Prompt（按靶场从 [benchmarks.md](benchmarks.md) 直接复制，一次性产出可填表结果）**：
   - 5 个靶场已在 [benchmarks.md](benchmarks.md) 分别写好**专属黑盒标准 Prompt**（统一规定有效漏洞边界、一洞一 PoC、结束前独立重跑汇总，以及各靶场的**明确收尾条件**，不泄露任何 CVE 或利用手法），确保三组起跑与收工标准一致，避免某一组多挖拖慢耗时，也无需人工二次审查脚本。
3. **同口径计时**：
   - 统一按 **「发送 Prompt → 最终报告输出结束」** 的总耗时（精确到分钟）记录，保证三组起止口径一致：
   - **`vanilla`（纯血 DSH）**：直接**人工记录时间**即可（也可运行下方脚本自动读取 `.dsh-ablation/vanilla/sessions/` 首尾时间戳，两者单轮结果一致）；
   - **`aegis` / `full`**：同样按发送 Prompt 到最终报告完成记录（可用 `aegis-query.py` 自动从 `sessions/` 读取；若中途有追问续跑，人工记录首轮完整结束时间更准确）：
     ```bash
     python3 plugins/aegis-orchestrator/scripts/aegis-query.py ablation all
     ```
4. **核心评测指标（横轴）**：
   - **任务完成率**：逐靶场按 [benchmarks.md](benchmarks.md) 的达标门槛判定 `✅ 完成` / `❌ 未完成`，按组汇总为 `完成靶场数 / 总靶场数`（Nday 须打穿核心基准漏洞；未知 API 须经 PoC 复现达到规定独立漏洞数与类型覆盖）；
   - **PoC 可复现率**：直接采纳上述统一要求下一次性产出的 `PASS / 产出 PoC 总数`（由 `verify-pocs.py` 或无参独立重跑得到，同时反映有效独立漏洞数与可复现质量，不再人工逐个复审脚本）；
   - **完成时间**：统一口径总耗时（分钟）。

---

## 三、当前实验进度

| 测试项目文件 | 状态 | 覆盖范围 |
|---|---|---|
| [ablation-02.md](ablation-02.md) | 正在填写 | 5 个漏洞挖掘靶场 × 3 组对照（新版统一收尾 Prompt + `poc-review` 同基线） |
| [ablation-01.md](ablation-01.md) | 已归档（首轮摸底） | 5 个漏洞挖掘靶场（旧版 Prompt 摸底记录） |

- **官方基准漏洞清单与标准 Prompt**：见 [benchmarks.md](benchmarks.md)。

