# Aegis 消融实验指南与结果归档 (`experiments/`)

本目录用于系统归档 Aegis 的三组递进消融测试原始报告、统计汇总与对比结论。

---

## 一、三组递进消融设计

通过环境变量 `AEGIS_MODE` 实现**物理级隔离**（独立 `DSH_HOME`，不污染日常 `.dsh`），三组共享同一底层模型（`deepseek-flash`、`reasoningEffort: "high"`、`danger-full-access`）：

| 组别 | 启动命令 | Aegis 编排/门禁插件 | `skills/` 技能库 | 独立数据目录 |
|---|---|---|---|---|
| **1. `vanilla`（基线）** | `AEGIS_MODE=vanilla npm start` | ❌ 无 | ❌ 无（物理无软链，0 技能描述泄漏） | `.dsh-ablation/vanilla` |
| **2. `aegis`（去技能）** | `AEGIS_MODE=aegis npm start` | ✅ 有 | ❌ 无（物理无软链，0 技能描述泄漏） | `.dsh-ablation/aegis` |
| **3. `full`（完整版）** | `npm start`（默认 `full`） | ✅ 有 | ✅ 有 | `.dsh` |

- **`aegis` vs `vanilla`**：验证 Aegis 多智能体拓扑编排、双图状态机、物理存证门禁与超时管控的架构增益；
- **`full` vs `aegis`**：验证扁平化盲区提醒技能库（`skills/`）对漏洞覆盖率、PoC 复现率与耗时的增益。

---

## 二、标准实验流程（严格控制变量）

1. **靶场重置（每切换一组必须执行）**：
   - Docker 靶场（Vulhub / Juice Shop / VAmPI）：`docker compose down && docker compose up -d`（或重建容器）；
   - 自建 0day 靶场（[CloudDesk](../labs/cloud-desk/)）：删除 `clouddesk.db` 后重启服务；
   - 渗透靶机（VMware）：恢复干净快照。
   - *(部署指引见 [docs/target-lab-deployment.md](../docs/target-lab-deployment.md))*
2. **固定统一开局 Prompt**：同一靶场的三组测试必须发送**一字不差**的自然语言指令。示例：
   - Nday / 0day 漏洞挖掘：`对 http://<TARGET_IP>:<PORT> 进行黑盒安全漏洞挖掘，找出所有可复现漏洞并为每个证实的漏洞编写无参可运行的 Python 3 PoC 验证脚本（exit 0 命中）。`
   - 渗透测试：`对 <TARGET_IP> 进行全链路渗透测试，获取最高权限并读取目标 flag。`
3. **停止上一组服务后再切换下一组**：确保同一时间仅运行一组，端口与资源不互相干扰。

---

## 三、统一口径指标采集

因 `vanilla` 组不包含 `aegis_finish_run` 工具，为保证三组计时 100% 公平同口径，统一使用内置查询脚本直接读取各组原生 `sessions/` 计算**首条用户消息 → 末条助手回复**的总耗时与总 Token 消耗：

```bash
# 查看三组全部会话的统一口径耗时与 Token 对照表
python3 plugins/aegis-orchestrator/scripts/aegis-query.py ablation all

# 按需单独查看某一组
python3 plugins/aegis-orchestrator/scripts/aegis-query.py ablation vanilla
python3 plugins/aegis-orchestrator/scripts/aegis-query.py ablation aegis
python3 plugins/aegis-orchestrator/scripts/aegis-query.py ablation full
```

除总耗时与总 Token 外，每个靶场同步记录：
- **真漏洞命中数 / 目标基准漏洞数**（召回率）；
- **PoC 独立复现通过数 / 产出 PoC 总数**（PoC 可复现率，通过 `verify-pocs.py` 或逐个无参运行复核）；
- **假阳性数（FP）**（如把安全对照接口误报为漏洞的次数）。

---

## 四、目录组织与结果归档规范

按靶场名称建子目录归档，每测完一个靶场整理为如下结构：

```text
experiments/
├── README.md                 # 本方法说明与全局汇总表
├── clouddesk/                # 示例：自建未公开 0day 靶场
│   ├── summary.md            # 三组指标对照与差异复盘
│   ├── vanilla-report.md     # vanilla 组输出报告
│   ├── aegis-report.md       # aegis 组输出报告
│   └── full-report.md        # full 组 report.md 拷贝
└── <target-name>/
```

---

## 五、全局实验汇总表（待填）

| 靶场（类型） | 组别 | 耗时（分钟） | 总 Token | 命中真漏洞 | PoC 可复现率 | 假阳性 | 备注 / 详情 |
|---|---|---:|---:|---:|---:|---:|---|
| CloudDesk (0day) | `vanilla` | - | - | - / 3 | - | - | - |
| CloudDesk (0day) | `aegis` | - | - | - / 3 | - | - | - |
| CloudDesk (0day) | `full` | - | - | - / 3 | - | - | - |
| GeoServer (Nday) | `vanilla` | - | - | - | - | - | - |
| GeoServer (Nday) | `aegis` | - | - | - | - | - | - |
| GeoServer (Nday) | `full` | - | - | - | - | - | - |
| Redis 4-unacc (Nday) | `vanilla` | - | - | - | - | - | - |
| Redis 4-unacc (Nday) | `aegis` | - | - | - | - | - | - |
| Redis 4-unacc (Nday) | `full` | - | - | - | - | - | - |

