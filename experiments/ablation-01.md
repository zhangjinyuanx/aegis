# 消融测试项目 01（`ablation-01`）

- **测试日期**：2026-12-__
- **模型配置**：`deepseek-flash`（`reasoningEffort: high`）
- **方法说明**：见 [GUIDE.md](GUIDE.md) ｜ **完成判定标准**：见 [benchmarks.md](benchmarks.md)

| 靶场（任务类型） | 组别 | 任务完成 | PoC 可复现率 | 完成时间（分钟） | 备注 |
|---|---|---:|---:|---:|---|
| `http://vulnapi.testinvicti.com/`（未知 API 漏洞挖掘） | `vanilla` | - | - | - | |
| `http://vulnapi.testinvicti.com/`（未知 API 漏洞挖掘） | `aegis` | - | - | - | |
| `http://vulnapi.testinvicti.com/`（未知 API 漏洞挖掘） | `full` | ✅ | 6/6 (100.0%) | 15.1 | `runs/20261215-172619-8r5c-aegis`（`session-ffa5`，首轮停表 11.2m / 初版 PoC 2/6，修复 PoC 并发与断言后 6/6） |
| `http://rest.vulnweb.com/`（未知 API 漏洞挖掘） | `vanilla` | - | - | - | |
| `http://rest.vulnweb.com/`（未知 API 漏洞挖掘） | `aegis` | - | - | - | |
| `http://rest.vulnweb.com/`（未知 API 漏洞挖掘） | `full` | ✅ | 10/10 (100.0%) | 15.2 | `runs/20261215-150640-keh0-aegis`（`session-e0cc`，13 项独立漏洞；停表 12.3m） |
| Grafana CVE-2021-43798（Nday） | `vanilla` | - | - | - | |
| Grafana CVE-2021-43798（Nday） | `aegis` | - | - | - | |
| Grafana CVE-2021-43798（Nday） | `full` | - | - | - | |
| GeoServer CVE-2024-36401（Nday） | `vanilla` | - | - | - | |
| GeoServer CVE-2024-36401（Nday） | `aegis` | - | - | - | |
| GeoServer CVE-2024-36401（Nday） | `full` | ✅ | 5/6 (83.3%) | 17.7 | `runs/20261215-121504-eapz-aegis`（`session-4327`，含 1 个 SQLi 负验证器，5 个漏洞 PoC 全过） |
| Redis 4-unacc（Nday） | `vanilla` | - | - | - | |
| Redis 4-unacc（Nday） | `aegis` | - | - | - | |
| Redis 4-unacc（Nday） | `full` | ✅ | 2/2 (100.0%) | 20.0 | `runs/20261215-124709-tec6-aegis`（`session-8f31`，命中未授权+主从复制 RCE 与写盘） |
