---
name: database-audit
description: "MySQL、PG、MSSQL 与 MongoDB 访问审计"
---

# 数据库访问审计 (MySQL / PG / MSSQL / Mongo)

- **先空口令/未授权，后凭据采样**：只做版本、库表清单与 `limit 5` 采样，**严禁 `DROP`/`UPDATE`/`DELETE` 或全表导出**。
- **写/执行路径必审前置权限**：MySQL 看 `@@secure_file_priv`，MSSQL 用完 `xp_cmdshell` 立即关闭恢复。

```bash
mysql -h <HOST> -P <PORT> -u root --password='' -e "select @@version, @@secure_file_priv, user();" 2>&1 | head
PGPASSWORD='<PASS>' psql -h <HOST> -p <PORT> -U <USER> -c "\l" 2>&1 | head
nxc mssql <HOST> -u '<USER>' -p '<PASS>' --local-auth -q "select @@version"
python3 -c 'from pymongo import MongoClient; c=MongoClient("mongodb://<HOST>:<PORT>/",serverSelectionTimeoutMS=4000); [print(db, c[db].list_collection_names()[:20]) for db in c.list_database_names()]'
```
- **判据**：返回真实版本/库表清单或采样行（仅报错提示不算已授权）。

