# 29. `aegis_read_evidence` 查询能力补齐方案

## 1. 现状与缺口

目前 `aegis_read_evidence` 已同时暴露给 `lead` 与 `worker` 两个角色（[roles.mjs](../../plugins/aegis-orchestrator/roles.mjs)），支持按 `E#`、`T#`、`F#/O#/H#/R#`、`F/O/H/R` 与 `BLACKBOARD` 编号读取。结合实战与代码走查，存在 3 处结构性短板：

1. **缺少 `E` 全量实证清单，且文本不支持关键词检索**：传 `E` 会误落入单条实证读取报错；大体积 `E#` 或 `BLACKBOARD` 只能按行号 `offset/limit` 翻页，无法按关键词快速定位命中行。
2. **列表输出无分页裁剪**：`F/O/H/R` 列表分支在 [handlers.mjs](../../plugins/aegis-orchestrator/tools/handlers.mjs) 直接全量返回 JSON 数组，长演练下 `reviews`（实测已达 60+ 条）会一次性挤占上下文。
3. **资产与凭据缺少独立查询入口**：`assets`（`A`/`ASSETS`）与 `credentials`（`C`/`CRED-#`）只能靠全量 `BLACKBOARD` 视图查看，无法单独筛选。

---

## 2. 改造方案（表驱动统一收口，零重复分支）

### 2.1 参数定义扩展（`plugins/aegis-orchestrator/tools/definitions.mjs`）
- 扩展 `id` 说明：支持 `E#`/`E`、`T#`、`F#/O#/H#/R#/CRED-#`、清单 `F/O/H/R/A/C`（或 `ASSETS`/`CREDS`）及 `BLACKBOARD`。
- 新增可选参数 `query`（字符串）：不区分大小写子串过滤。文本视图（`E#`/`BLACKBOARD`）返回带原始行号 `行号: 内容` 的匹配行；清单视图（`E/F/O/H/R/A/C`）过滤含该关键词的条目。
- 复用原有 `offset` / `limit` 参数同时覆盖文本行分页与列表条目分页（列表默认 `limit=50`，支持负数 `offset` 读末尾）。

### 2.2 统一查询映射与过滤裁剪（`plugins/aegis-orchestrator/tools/handlers.mjs`）
1. **共用分页窗口 `resolveWindow(total, offset, limit, defaultLimit, maxLimit)`**：同时服务文本行切片与列表条目分页，消除重复分页计算。
2. **文本切片 `sliceLines(raw, offset, limit, maxChars, query)`**：
   - 当 `query` 非空时，先按不区分大小写子串过滤行并保留原始 1-based 行号，再经 `resolveWindow` 与 12KB 上限裁剪，返回 `totalLines`、`matchedLines` 与 `content`。
3. **清单分派映射表**：
   - 使用一张统一映射表驱动 `E / F / O / H / R / A / C` 7 类实体读取（单条 `F#/O#/H#/R#/CRED-#` 与清单查询共享同一数据源）：
     - `E` 从 `store.state.blackboard.evidence` 映射 `{ id, taskId, role, tool, bytes, summary }`（不透出磁盘路径）；
     - `A`（或 `ASSETS`）读取 `store.graphDB?.getAssets?.()`；
     - `C`（或 `CREDS`/`CREDENTIALS`）读取 `store.graphDB?.getCredentials?.()`；
     - `F/O/H/R` 读取 `store.state.blackboard[bucket]`。
   - 列表结果经 `paginateItems(items, offset, limit, query)` 裁剪后返回 `{ ok: true, category, count, total, offset, returned, truncated, items }`（保留 `count` 兼容现有调用方）。

### 2.3 提示词对齐
- 在 [lead.md](../../plugins/aegis-orchestrator/prompts/lead.md) 与 [worker.md](../../plugins/aegis-orchestrator/prompts/roles/worker.md) 同步一行说明 `E/A/C/CRED-#` 清单与 `query` 参数可用性，不新增冗余段落。

---

## 3. 验证标准

- `aegis_read_evidence({ id: 'E' })` 返回精简 `E#` 索引清单（无磁盘路径）；
- `aegis_read_evidence({ id: 'E1', query: '...' })` 精准过滤匹配行并附带原始行号；
- `aegis_read_evidence({ id: 'A' / 'C' / 'CRED-1' })` 正常读取资产与凭据；
- `aegis_read_evidence({ id: 'R', limit: 2, offset: -2 })` 正常分页截断；
- `npm test` 全部测试通过。
