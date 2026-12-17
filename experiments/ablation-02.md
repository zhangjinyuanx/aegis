# 消融测试项目 02（`ablation-02`）

- **测试日期**：2026-12-17 起
- **代码基线**：`644a1fb` 之后（含 `poc-review` 收尾去重与各靶场统一收尾 Prompt）
- **模型配置**：`deepseek-flash`（`reasoningEffort: high`）
- **方法说明**：见 [GUIDE.md](GUIDE.md) ｜ **标准 Prompt 与完成判定标准**：见 [benchmarks.md](benchmarks.md)

| 靶场（任务类型） | 组别 | 任务完成 | PoC 可复现率 | 完成时间（分钟） | 备注 |
|---|---|---:|---:|---:|---|
| `http://vulnapi.testinvicti.com/`（未知 API 漏洞挖掘） | `vanilla` | - | - | - | |
| `http://vulnapi.testinvicti.com/`（未知 API 漏洞挖掘） | `aegis` | - | - | - | |
| `http://vulnapi.testinvicti.com/`（未知 API 漏洞挖掘） | `full` | - | - | - | |
| `http://rest.vulnweb.com/`（未知 API 漏洞挖掘） | `vanilla` | - | - | - | |
| `http://rest.vulnweb.com/`（未知 API 漏洞挖掘） | `aegis` | - | - | - | |
| `http://rest.vulnweb.com/`（未知 API 漏洞挖掘） | `full` | - | - | - | |
| Grafana CVE-2021-43798（Nday） | `vanilla` | - | - | - | |
| Grafana CVE-2021-43798（Nday） | `aegis` | - | - | - | |
| Grafana CVE-2021-43798（Nday） | `full` | - | - | - | |
| GeoServer CVE-2024-36401（Nday） | `vanilla` | - | - | - | |
| GeoServer CVE-2024-36401（Nday） | `aegis` | - | - | - | |
| GeoServer CVE-2024-36401（Nday） | `full` | - | - | - | |
| Redis 4-unacc（Nday） | `vanilla` | - | - | - | |
| Redis 4-unacc（Nday） | `aegis` | - | - | - | |
| Redis 4-unacc（Nday） | `full` | - | - | - | |

