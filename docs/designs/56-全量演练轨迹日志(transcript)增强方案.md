# 56-全量演练轨迹日志(transcript)按需还原与分级分析方案

## 1. 设计演进与架构原则

### 1.1 为什么不重复造实时采集轮子？
经实测核验，DeepSeek Harness (`.dsh/sessions/--<workspace>--/<sessionId>/session.v4.jsonl.zstd`) 在演练运行过程中**已经完整、无损地记录了主控与全部子会话的原始事件流**：
- 包含 `user/message`、`assistant/message`（含 `reasoning` 思考过程、`tool-call` 工具名与入参、`text` 回复）、`tool/result` 工具输出、`compaction/summary` 压缩摘要；
- 更关键的是，Lead 主会话中的 `team/member` 事件已经自带了 **子会话 UUID (`id`) ↔ 工兵名 (`worker-t1` / `worker-t24`)** 的完整映射关系！

因此，遵循 `AGENTS.md` **删繁就简、零净增**原则：
- **运行时零侵入**：不对 `src/` 和 `plugins/` 增加任何额外的实时轨迹分片写入或映射代码；
- **按需工具还原**：分析演练时，由用户或分析助手提供 `runId`，直接通过按需 CLI 工具（`aegis-query.py sync` / `trace`）从 `.dsh/sessions/` 解压、清洗并分级落盘，且**兼容全部已结束的历史演练**。

---

## 2. 按需提取与分级目录结构

当对指定 `runId` 执行按需导出后，生成如下清晰的分级轨迹目录：

```text
runs/<runId>/
├── graph.db / session.link           # 提供 Lead 的 sessionId
└── transcripts/
    ├── lead/
    │   └── lead.jsonl                # Lead 全量清洗后轨迹 (user/reasoning/tool-call/tool-result/text/compaction)
    └── worker/
        ├── worker-t1.jsonl
        ├── worker-t2.jsonl
        └── worker-t24.jsonl          # 每个工兵独立成文，直接以 worker-t<x>.jsonl 命名
```

### 2.1 数据清洗与提取规则
从原始 `session.v4.jsonl.zstd` 中过滤掉框架噪音（`turn/start`, `step/start`, `request/context` 等），仅提取四类高价值事件并标准化为轻量单行 JSON：
1. **`user/message`**：提取用户指令、系统指引或信箱战报文本；
2. **`assistant/message`**：提取 `reasoning`（`c.text`）、`tool-call`（`{ id, name, arguments }`）、`text` 正文及 `usage`；
3. **`tool/result`**：提取 `toolCallId` 与输出文本（超过 `4000` 字符保留首尾各 `1800` 字符，完整保留末尾 `[E#]` 标记）；
4. **`compaction/summary`**：保留压缩摘要，用于排查长上下文遗忘问题。

---

## 3. 按需分析工具 (`aegis-query.py`) 与 Skills 集成

工具位置：`.agents/skills/aegis-log-analysis/scripts/aegis-query.py`

### 新增核心子命令：
1. **`sync <runId|latest> [--raw]`**：
   - 自动读取 `runs/<runId>/session.link` 或 `graph.db` 获取 `session_id`；
   - 定位 `.dsh/sessions/` 下对应的 Lead `.zstd` 文件并解析 `team/member` 获取全部 Worker UUID；
   - 一键解压并输出至 `runs/<runId>/transcripts/lead/lead.jsonl` 及 `runs/<runId>/transcripts/worker/worker-t<x>.jsonl`（加 `--raw` 可保留原始未过滤全量 JSONL）。
2. **`trace <runId|latest> <lead|T#|worker-t#>`**：
   - 若目标分级文件尚未导出，**自动静默触发 `sync`**；
   - 以人类可读的时间线格式化打印完整思维链：`[TIME] THINKING` → `TOOL-CALL` → `TOOL-RESULT` → `TEXT`。

---

## 4. 验证方式
1. 对历史演练 `20261118-142550-mq3l-aegis` 执行 `sync` 与 `trace T24` / `trace lead`，验证能无损找回全部 `reasoning` 思考过程与 `tool-call`；
2. 运行 `npm test` 确保代码库无任何回归（38/38 通过）。
