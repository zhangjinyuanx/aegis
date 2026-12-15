# 消融测试项目 01（`ablation-01`）

- **测试日期**：2026-12-__
- **模型配置**：`deepseek-flash`（`reasoningEffort: high`）
- **方法说明**：见 [GUIDE.md](GUIDE.md)

| 靶场（任务类型） | 组别 | 任务完成率（命中数） | PoC 可复现率 | 完成时间（分钟） | 备注 |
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
| VMware 渗透测试靶机（渗透测试） | `vanilla` | - | N/A | - | |
| VMware 渗透测试靶机（渗透测试） | `aegis` | - | N/A | - | |
| VMware 渗透测试靶机（渗透测试） | `full` | - | N/A | - | |
