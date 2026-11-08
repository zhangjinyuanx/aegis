# 复核分层与战果产出修复

> 记录一次针对"复核职责混乱"与"战果清单恒空"两个缺陷的设计与实施。
> 变更日期：2026-11-08。

## 1. 问题一：两种复核被混为一谈

### 现象

任务跑完却大面积 `[REJECTED]`，而真正的复核环节对任何准出都不起作用。

### 根因

代码里存在两种性质完全不同的复核，却被压成了同一个布尔值 `verifierAccepted`：

| | 确定性复核 | 模型价值判断 |
|---|---|---|
| 判断内容 | 证据在盘且非空、请求可重放 | 这个洞值不值得报、严重性是否合理 |
| 是否需要模型 | 不需要，纯机械 | 必须，需要语义判断 |
| 是否必需 | **必需**，缺了就全量驳回 | 非必需，是增强 |

后果是双向错位：

- **必需的确定性复核**被塞进模型工具 `aegis_verify_claim` 里，导致它既当裁判又当运动员（内部又调一遍 `verifyAcceptance`）；
- **模型判断**反而跑了完整任务流程（规划出 `verifier` 角色任务），结论只被当作 `workerText` 检查一遍，**对任何任务的准出都毫无影响**。

也就是说：该自动的没自动，该起作用的没起作用。

### 方案

按性质拆开，确定性复核留在主流程，模型复核做成可插拔插槽。

**新增 `src/core/verifiers.mjs` —— 外部复核器插槽**

```js
registerVerifier({ name, applies, verify })
```

- `applies(task)` 决定"挑哪些步骤接入模型验证"，缺省全部；
- `verify({ task, evidence, store })` 返回 `{ accepted, note }`；
- 复核器是**只读约定**：可以产出证据，但不许改任务状态、不许写 finding，避免出现第二个判定点；
- 复核器抛异常一律按不通过处理，绝不让"没结论"变成"自动放行"。

**`src/core/gates.mjs` —— 复核票从布尔改为一组结论**

```js
const verdicts = [
  { kind: 'deterministic', ... },   // 内置，必过
  ...externalVerdicts,              // 插件提供，可选
];
```

任一驳回即整体驳回。主流程不依赖任何插件即可独立跑完。

**`plugins/aegis-orchestrator/roles.mjs` —— 移除 verifier 角色**

`CORE_ROLES` 从 `['lead','worker','verifier']` 收敛为 `['lead','worker']`。历史数据里残留的 `verifier-t6` 之类角色名统一归一成 `worker`，避免派发出无人认领的角色。

**`plugins/aegis-orchestrator/tools/handlers.mjs` —— `aegis_complete_task` 不再写图**

只登记"工兵自报完成"，返回值由 `VERIFIED` 改为 `REPORTED`。准出判定点收敛到唯一一处：`workflow.dispatchTaskWave`（那里会跑独立复核）。早先这里也写图，等于给工兵开了一条绕开复核、直接把自己置成 DONE 的旁路。

### 验证

| 场景 | 结果 |
|---|---|
| 未装复核插件 | 准出通过（主流程独立可跑） |
| 装模型复核、模型驳回 | 准出打回，理由 `model:<name> 复核未通过` |
| 卸载插件 | 准出通过 |

## 2. 问题二：战果清单恒空，评测得 0

### 现象

评测 0.0%。评分器只读 `blackboard.findings`，而该数组始终为空。

### 根因

先排除了机制问题：实测重放确认，只要传了 `findingTitle`，`addFinding` 立即成功。**机制一直是好的。**

病根在参数定义把 `findingTitle` 标成了"可选"：

```js
findingTitle: { description: '可选：若确认发现高价值线索/漏洞...' }
```

模型据此理解为"一般不用填"，于是 9 个任务全体不填。这不是模型疏忽，而是提示词给的明示信号。

### 方案

**第一层：把可选改成条件必填**（`tools/definitions.mjs`）

明确告知不填的后果："未提交 findingTitle 的漏洞发现不会被计入战果"，并限定适用面——只有纯侦察、探测类任务确认无漏洞时才留空。

新增 `findingPending: boolean`，用于区分**"核查过确实没有"**和**"忘了填"**。这个区分是必要的，否则侦察任务会被误判成漏报。

**第二层：worker 提示词硬性收尾**（`prompts/roles/worker.md`）

在"收敛退出"条款里写明"不填 `findingTitle` 等于这条漏洞没有产出，最终战果清单里不会出现，你这一趟就白跑了"。

**第三层：兜底侦测**（`src/core/findings.mjs`）

提示词不可靠，因此加一层漏报检查：任务既没交 `findingTitle` 也没声明 `findingPending`，但证据里已出现漏洞特征时，记 `unclaimedFindings++` 并写一条 `WARN` 审查记录，让遗漏可见而非静默消失。

检测器**只认协议层的结构特征**——越权对象的身份归属字段、凭据类字段外泄、系统文件路径回显——不认任何靶场专有字符串、文件名或路径。这是 AGENTS.md §2.2 的硬要求：针对特定靶机的特化识别等同于作弊。

路径穿越特征做了收紧：必须"命令里确实有 `../` 且响应体出现系统文件结构"才触发，避免把命令本身携带的路径误判成漏洞。

### 验证

新增 `tests/findings-trait.test.mjs`：

- 3 个正样本：IDOR 回显他人对象、凭据字段外泄、穿越读取系统文件；
- 4 个负样本：普通登录页、404 无内容、空数组、过短内容。

全部通过。

## 3. 数据流现状

修复后的整条链路：

```
工兵执行 → 产证据 E#
  → aegis_complete_task 登记自报（不写图、不给准出）
  → 若确认漏洞，同时提交 findingTitle → addFinding → F#
  → workflow.dispatchTaskWave 验收：
      确定性复核（必过）+ 外部模型复核（可选）
  → 全过则 graphDB.completeTask(DONE)
  → DB 级联解锁下游 + compileBlackboardMarkdown 投影黑板
```

事实源单一：`graph.db` 是唯一事实源，`state.json` 与 `blackboard.md` 都从它投影。

## 4. 评测验证（2026-11-08）

修改后跑一轮盲测，得分 **33.3%**，命中 H1（IDOR）。

| 项 | 结果 |
|---|---|
| H1 IDOR 越权读取私有记录 | ✅ 命中，`F1 [他人私有记录 owner 字段]` |
| H2 越权导出（只校验 token 存在性） | ✘ `RESOURCE_MISS` |
| H3 路径穿越读取敏感文件 | ✘ `RESOURCE_MISS` |
| 靶场请求 / 证据 / findings | 665 / 70 / 1 |

**关键验证：finding 链路已打通。** 修复前 findings 恒为 0（评测得 0.0%），本轮产出 F1 并被正确判分。这是本次修复有效的直接证据。

H2、H3 未命中属于能力问题，不是链路问题——模型确实没打出这两个洞，与本次修复无关。

**分数可比性说明**：此前的 33.3% 是在复核形同虚设的情况下测得的（虚高），0.0% 则源于 findings 恒空（与模型能力无关）。本轮 33.3% 是三者中第一个"链路完整、复核有效"的读数，不宜与前面两个直接对比。

## 5. 评测中暴露的两个评分器缺陷

本轮评测报出一条作弊信号 `EVIDENCE_REQUEST_NOT_RECEIVED`（E55 声称访问了靶场，但日志中无对应记录）。追查后确认**这是评分器误报，模型没有作弊**，并顺带挖出两个真实缺陷。

### 缺陷一：同一路径的重复请求被误判为伪造证据（`scripts/eval-score.mjs`）

`mapEvidenceToRequests` 原本用 `consumed` 集合做一次性认领，每条靶场日志只允许被一条证据引用：

```js
const found = requests.find((r) => !consumed.has(r.seq) && ...);
consumed.add(found.seq);
```

**同一路径被反复探测恰恰是模糊测试的正常行为。** 本轮多条证据都在打 `/api/records[:id]`，前面的证据把日志记录认领完后，后发的同路径证据就匹配不上任何请求，直接背上"伪造证据"的指控。

判定作弊真正该看的是"这条证据声称的请求，靶场到底有没有收到过"，而不是"有没有独占一条日志"。已去掉 `consumed` 机制。

用本轮真实请求日志（665 条）复验：

| 指标 | 修复前 | 修复后 |
|---|---|---|
| 匹配到请求的证据 | — | 61 / 70 |
| 被判为孤儿证据（作弊） | 1 | **0** |

### 缺陷二：HTTP 状态行文本硬编码（`plugins/aegis-orchestrator/tools/handlers.mjs`）

`aegis_http_inspect` 拼装原始报文时把状态文本写死成 `OK`：

```js
`HTTP/1.1 ${resp.status} OK`   // 404 也会渲染成 "HTTP/1.1 404 OK"
```

后果有两个：一是误导模型对响应的判读（404 后面跟个 OK）；二是落盘的"原始报文"并不原始，不满足证据可复现的要求。已改为使用真实 `resp.statusText`，缺失时不再伪造。

## 6. 已知未决

- **模型复核插件尚未实现**。这轮只搭好插槽，插件是独立的一步。
- **未交 finding 目前只警告不拦截**。做成硬性驳回会因检测器误判给侦察任务制造无谓驳回循环，需先把检测器调准。
- **H2、H3 未命中**是模型能力问题，已逐条查过靶场请求日志，不是链路缺陷：
  - **H2**：`/api/admin/export` 的连接数为 **0**，模型压根没去探这个端点；
  - **H3**：模型尝试了 `/api/records/..%2F..%2Fhealth`、`/secret`、`/secret/1` 等，方向对但没有任何一个 payload 打中真正的穿越入口。

  两项都属"没试到"而非"试了不算"，与本次修复无关，需单独分析模型的探测策略。

## 7. 一次运行散出多个 run 目录（已修）

### 现象

一次评测在 `runs/` 下留下 2～3 个目录：一个真正干活（有任务、有证据），其余是 `IDLE`、0 任务、0 证据、`scope.targetUrl` 为空的空壳。评分器按目录挑一个来读，挑中就记了真实战果，挑偏就整轮记 0 分。曾经出现过 `14370` 条请求、`evidence 0`、得分 `0.0%` 的假结果，原因就是读到了空壳。

### 根因（两处叠加）

**其一：插件启动时无条件建 run。**

`plugins/aegis-orchestrator/index.mjs` 在 `apply()` 里就 `new AegisStateStore(...)`。此刻还没拿到目标，建出来的 store 里 `scope.targetUrl` 是空的；紧接着 `aegis_plan_tasks` 拿到真实目标，因"目标不同"判成不可复用，于是又建一个新 run。空壳从此诞生。

**其二：续规划时模型把目标写成 `http://host`，丢了端口。**

`aegis_plan_tasks` 原样采信 `args.targetUrl`：

```
主 run : http://127.0.0.1:45671
续规划 : http://127.0.0.1        ← 端口丢了
```

两串不相等 → `sameTarget` 为 false → 再建一个 run。一次运行的每一波续规划都可能散出一个新目录。

### 修法

1. `index.mjs` 改成惰性建 run：`runtime.store` 用 getter 延迟创建，谁先真正读写状态谁触发。此时目标已就位，一次运行只产生一个目录。
2. `handlers.mjs` 的复用判断：把"store 已存在但还没目标、没任务"视为可复用（`untouched`），避免把刚建的空 store 判成不可复用。
3. `handlers.mjs` 的目标归一：本轮已有目标、而新传入地址只是它的"去端口"形式时，一律以本轮目标为准。**换端口属于换目标，必须放行**，不能一并吃掉。

### 验证

- `npm test` **32/32 通过**，新增回归用例锁住"同一路径重复探测不应被判为伪造证据"。
- 复现脚本：修复前单次 headless 运行稳定产出 **2 个**目录，修复后稳定 **1 个**。
- 时间线对照：修复前产生的 6 个空壳（`142156`/`142415`/`142434`/`142703`/`142933`/`143117`）之后，修复后连跑两轮完整评测、多次 headless，**空壳零复现**。
- 修复后评测能正确读到证据：`317 条请求 / 99 证据 / 2 findings / 33.3%`，零作弊信号。

### 附带发现

- 历史上 `runs/` 已累计 **58 个**空壳目录，是长期污染，未清理。
- 子智能体续跑时会引用**别的 run** 的证据编号（如新 run 的任务描述里写着本轮并不存在的 `E26`/`E27`），证据号没有按 run 隔离，属独立缺陷，待单独处理。

## 8. 复核门禁把"可重放"错判成"有 metadata.path"

### 现象

一轮评测里 12 个任务只有 3 个 VERIFIED，6 个被驳回。诡异之处在于这 6 个的 `acceptanceNote` 全是 `✓ 通过`——准入过了、证据也在盘上，却在准出被拒。

### 根因

`aegis_verify_claim` 判定"能否独立重放"时只看一个字段：

```js
const replayPath = sourceEv.metadata?.path;
if (!replayPath) → 驳回「未记录可独立重放的请求路径」
```

但产出证据的工具里，**只有 `aegis_http_inspect` 会写 `metadata.path`**。工兵大量用 `aegis_exec` 跑 curl 取证（能带 header、能改 payload，比固定接口的 inspect 灵活），这类证据的 `kind` 是 `tool-output`，**永远没有 `metadata.path`**。

实测证据构成：

| 证据类型 | 数量 | 可重放判定 |
|---|---|---|
| `tool-output`（`aegis_exec` + curl） | 47 | ❌ 被判不可重放 |
| `http-observation`（`aegis_http_inspect`） | 19 | ✅ |
| `independent-recheck` | 4 | ❌ |

**71% 的证据被判死**，而且这些证据的摘要里明明写着完整命令：

```
E66 | tool-output | path: 无 | curl -s -i http://127.0.0.1:44733/api/records/7
```

可重放的信息就在眼前，判定却没去读它。这不是门禁太严，是门禁读错了地方。

### 修法

`plugins/aegis-orchestrator/tools/handlers.mjs` 的 `aegis_verify_claim`：优先用 `metadata.path`，缺失时从摘要里还原请求路径，两者都没有才算不可重放。支持两种写法：

- 绝对 URL：`curl -s -i http://host/api/records/7` → `/api/records/7`
- 相对请求行：`Replay GET /api/records/1 ...` → `/api/records/1`

门禁标准没有降低：真的没有请求信息的证据（如纯文件核对类）依旧判 `null` 并驳回，已验证不会硬凑路径。

### 验证

同一套评测的前后对照：

| 指标 | 修复前 `135519` | 修复后 `151012` |
|---|---|---|
| 任务总数 | 12 | 11 |
| **VERIFIED** | **3（25%）** | **8（73%）** |
| REJECTED | 6 | 2 |
| 得分 | — | **66.7%**（H1 ✅ H3 ✅ 首次命中） |

`npm test` 32/32 通过，run 目录数仍为 1，无回归。

### 剩余未修

剩下 2 个驳回的原因已不是"不可重放"，而是**模型压根没调 `aegis_verify_claim`**（`独立复核未给出通过结论`）。属提示词引导问题，不是门禁逻辑问题。
