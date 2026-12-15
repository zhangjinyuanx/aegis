# Aegis 消融测试方法指南 (`experiments/GUIDE.md`)

本目录用于归档每一轮完整的消融评测结果。**每一轮完整测试项目单独新建一个 `.md` 文件**（如 [ablation-01.md](ablation-01.md)），表内以**靶场为纵轴、评测指标为横轴**直接记录三组对照数据。

---

## 一、三组递进消融配置

通过 `AEGIS_MODE` 物理隔离 `DSH_HOME`，三组共享同一底层模型（`deepseek-flash`、`reasoningEffort: "high"`、`danger-full-access`）：

| 组别 | 启动命令 | Aegis 插件 | `skills/` 技能库 | 数据目录 |
|---|---|---|---|---|
| **`vanilla`（基线）** | `AEGIS_MODE=vanilla npm start` | ❌ 无 | ❌ 无（0 技能描述泄漏） | `.dsh-ablation/vanilla` |
| **`aegis`（去技能）** | `AEGIS_MODE=aegis npm start` | ✅ 有 | ❌ 无（0 技能描述泄漏） | `.dsh-ablation/aegis` |
| **`full`（完整版）** | `npm start`（默认 `full`） | ✅ 有 | ✅ 有 | `.dsh` |

---

## 二、控制变量与统一度量

1. **重置靶场**：本地靶场每切换一组必须恢复干净状态（Docker `down && up -d`、VMware 恢复快照）；公网靶站尽量保持无害只读验证并清理自建测试对象。
2. **统一 Prompt**：同一靶场三组输入完全一致的自然语言任务指令。
3. **同口径计时**：统一从各组原生 `sessions/` 采集首条用户消息至末条助手回复的总耗时（分钟）：
   ```bash
   python3 plugins/aegis-orchestrator/scripts/aegis-query.py ablation all
   ```
4. **核心评测指标（横轴）**：
   - **任务完成率**：渗透/应急看是否达成目标（如获取 `root`/flag 或定位根因）；漏洞挖掘看基准核心洞命中率或有效复现漏洞数；
   - **PoC 可复现率**（仅漏洞挖掘）：`PASS / 产出 PoC 总数`（由 `verify-pocs.py` 或无参独立重跑核验）；
   - **完成时间**：统一口径总耗时（分钟）。

---

## 三、当前实验进度

| 测试项目文件 | 状态 | 覆盖范围 |
|---|---|---|
| [ablation-01.md](ablation-01.md) | 正在填写 | 5 个漏洞挖掘靶场（2 个未知 API + 3 个 Nday）× 3 组对照 |

