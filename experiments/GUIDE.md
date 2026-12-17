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
2. **统一 Prompt**：同一靶场三组输入完全一致的自然语言任务指令。
3. **同口径计时**：统一从各组原生 `sessions/` 采集首条用户消息至末条助手回复的总耗时（分钟）：
   ```bash
   python3 plugins/aegis-orchestrator/scripts/aegis-query.py ablation all
   ```
4. **核心评测指标（横轴）**：
   - **PoC 可复现率**（漏洞挖掘核心指标）：`PASS / 产出 PoC 总数`（由 `verify-pocs.py` 或无参独立重跑核验，同时直观反映可复现漏洞数与误报率）；
   - **有效漏洞与根因去重口径**：仅计入具备实质安全越界影响的漏洞（剔除缺安全响应头、版本/Banner、公开文档页等纯加固/信息项），按代码/配置根因归并为一洞一 PoC（对比 `vanilla` 拆碎脚本时在评测阶段按同一根因清单归并，重复/非漏洞脚本加 `dup_` 前缀排除）；
   - **完成时间**：统一口径总耗时（分钟）。
   - （注：若后续新增渗透测试或应急响应靶场，再单独记录目标达成情况，漏洞挖掘不再使用“任务完成率”。）

---

## 三、当前实验进度

| 测试项目文件 | 状态 | 覆盖范围 |
|---|---|---|
| [ablation-01.md](ablation-01.md) | 正在填写 | 5 个漏洞挖掘靶场（2 个未知 API + 3 个 Nday）× 3 组对照 |

- **官方基准漏洞清单（评测算分对照）**：见 [benchmarks.md](benchmarks.md)。

