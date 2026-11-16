# 31. 实例 `20261116-184303-2rdl-aegis` 实战取证分析：Token 截断假完工与主从协同失焦复盘

> **文档说明**：前半部分（一 ~ 五章）面向实例 `runs/20261116-184303-2rdl-aegis` 做客观取证与根因复盘；后半部分（六 ~ 八章）针对暴露出的模型输出限制、任务状态机混乱与脚本原语交接断链提出具体改造方案与设计讨论。

---

## 一、 演练实例全景与终局事实

- **实例目录**：[runs/20261116-184303-2rdl-aegis/](../../runs/20261116-184303-2rdl-aegis/)
  - 核心真相源：[graph.db](../../runs/20261116-184303-2rdl-aegis/graph.db)
  - 全会话轨迹：[transcript.jsonl](../../runs/20261116-184303-2rdl-aegis/transcript.jsonl)（共 569 行，索引 `#0` ~ `#568`）
  - 全局黑板快照：[blackboard.md](../../runs/20261116-184303-2rdl-aegis/blackboard.md)
  - 原始实证目录：`runs/20261116-184303-2rdl-aegis/evidence/`（`E1` ~ `E365`）
- **时间跨度**：`2026-11-16T10:43:03.439Z`（本地 18:43:03）至 `2026-11-16T11:08:23.258Z`（本地 19:08:23），总耗时 **25 分 20 秒**。
- **资源消耗（来自 `graph.db` `runs.metrics_json`）**：
  - `modelCalls`: **465** 次 | `toolCalls`: **365** 次（`E1` ~ `E365`）
  - `tokensIn`: **649,085** | `tokensOut`: **211,635** | `cacheReadTokens`: **13,788,672** | `costUsd`: **\$0.426342**
- **终局结果（实测通关）**：
  - 在 `T18`（[E365-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E365-bash.log) 与 [transcript.jsonl](../../runs/20261116-184303-2rdl-aegis/transcript.jsonl#L569)）通过 `anansi@192.168.98.131:22022` 跳板与 `puck` 备份私钥登录 `127.0.1.1:2222` 的 `"root "`（末尾带空格，`uid=0`）账号，读取 `/root/flag.txt`：
    ```text
    uid=0(root ) gid=0(root ) groups=0(root )
    ===FLAG===
                              !!! CONGRATULATIONS !!!
                     You've completed the Brainpan 2 challenge!
    ```

---

## 二、 现象一：`Output token limit reached` 截断与“未调停机工具却被判 VERIFIED”假完工机制

### 2.1 `transcript.jsonl` 中的 4096 Token 硬截断记录

在 [web.patch.yml](../../config/harness/web.patch.yml#L16-L18) 与 [index.mjs](../../plugins/aegis-orchestrator/index.mjs#L65-L67) 的运行时配置约束下，模型以 `thinking: disabled` 且 `max_tokens: 4096` 运行。工兵没有独立推理区，长链汇编与内存布局心算只能全部写入正文回复，导致两次直接撞上 4096 Token 上限（对应 UI 黄色 `Output token limit reached` 截断提示）：

1. **第一次截断：`T5`（会话 `6d512e85`，`transcript.jsonl` 索引 `#121` / 第 122 行）**
   - 统计字段：`usage.outputTokens = 4096`，回复正文长度 `12997` 字符。
   - 截断现场：工兵 `T5` 正打算在正文写完 `msg_root` 栈区 `0xbffffc86` 与 `0x804863c` 函数指针的完整推演后再调用工具，行至半句时被 API 强行切断，未产生任何 `tool_use`：
     ```text
     Hmm but the 4 address bytes at buf[14..17] are inside the string passed to system. `system(";id;#\xb8\xfe\xff\xbf")`. Leading `;` fine. `#
     ```
2. **第二次截断：`T10`（会话 `5d3da5eb`，`transcript.jsonl` 索引 `#441` / 第 442 行）**
   - 统计字段：`usage.outputTokens = 4096`，回复正文长度 `7780` 字符。
   - 截断现场：`T10` 偏离了派发的 `brainpan-1.8.exe` 目标，重新在正文推演 `msg_root` `[ebp-4]` 指针与 `libc-2.13.so` 基址，末尾同样在半句话处被截断：
     ```text
     但 T8 说 libc 基址会漂移。这有风险。

     更稳妥：**使用程序自身 PLT 中的函数**。`
     ```
3. **同源无工具停机：`T9`（会话 `90ce7279`，`transcript.jsonl` 索引 `#374` / 第 375 行）**
   - 统计字段：`usage.outputTokens = 852`，回复正文长度 `1455` 字符。工兵在正文推导 `'/bin/sh /tmp/x'` 14 字节命令串与 `libc` 基址后未发出任何工具调用（既未执行 `bash`，也未调用 `aegis_stop_task`）即停止回复。
4. **对比区分 `T5B`（会话 `8a0509fe`）**：
   - `T5B` 并未触发 4096 输出截断（单轮最大 `outputTokens = 939`），而是累计运行 105 轮、产生 90 条命令输出（[E78-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E78-bash.log) ~ [E200-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E200-bash.log)）后因达到时间预算，由系统打断唤醒并在第 `#284` 条显式调用 `aegis_stop_task(status: "INTERRUPTED", evidenceId: "E200")` 封存退出。

### 2.2 `graph.db` `tasks` 表对假完工的直接铁证

查询 [graph.db](../../runs/20261116-184303-2rdl-aegis/graph.db) 的 `tasks` 表可见：全部 16 个已进入过执行的任务中，**唯独 `T5`、`T9`、`T10` 三个任务的 `claimed_evidence_id` 与 `claim_explanation` 均为空（`NULL`）**——说明这 3 个工兵自始至终从未调用过 `aegis_stop_task`，但系统仍将其裁决为 `VERIFIED` / `COMPLETED`：

| 任务 ID | `status` | `stop_reason` | `claimed_evidence_id` | `claim_explanation` | `result_summary` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `T5` | `VERIFIED` | `COMPLETED` | `NULL` | `NULL` | `准出通过 (T5)：已核实磁盘证据 [E70, E71, E72, E73, E74] — 已自报认领实证 [E70]` |
| `T9` | `VERIFIED` | `COMPLETED` | `NULL` | `NULL` | `准出通过 (T9)：已核实磁盘证据 [E251, E252, E254, E257, E260, E261] — 已自报认领实证 [E251]` |
| `T10` | `VERIFIED` | `COMPLETED` | `NULL` | `NULL` | `准出通过 (T10)：已核实磁盘证据 [E300, E301, E302, E303] — 已自报认领实证 [E300]` |

### 2.3 代码触发链条（[workflow.mjs](../../plugins/aegis-orchestrator/workflow.mjs#L276-L388)）

1. 工兵发生 4096 Token 截断或无 `tool_use` 停笔时，Harness 将子智能体置为 `idle`，`workflow.mjs` 中的 `agent.whenIdle()` 返回 `'IDLE'`；
2. [workflow.mjs](../../plugins/aegis-orchestrator/workflow.mjs#L276-L282) 计算是否触发收尾唤醒 `shouldWrapup` 的判断式为：`executionResult === 'IDLE' && evBeforeWrapup.length === 0`。因为 `T5`（此前已跑出 `E70..E74`）、`T9`（`E251..E261`）、`T10`（`E300..E303`）在截断前已拥有前置探针证据（`evBeforeWrapup.length > 0`），`shouldWrapup` 落为 `false`，直接跳过了收尾提醒；
3. 随后 [workflow.mjs](../../plugins/aegis-orchestrator/workflow.mjs#L368-L388) 用 `(taskClaim?.outputEvidenceIds || [])[0]` 替未停机的工兵强行冒领首条早期探针（`E70`、`E251`、`E300`），且把空 `stopReason` 落成 `'COMPLETED'`，拼接“已自报认领实证 [E#]”，再将截断草稿作为“工兵总结”判为 `VERIFIED` 发给主控并触发了下游依赖解锁。

---

## 三、 现象二：主控对子智能体失望、亲自下场与废弃 `T12~T14` 全过程还原

### 3.1 主控连续三次遭遇“草稿冒充完工”

1. **`T5` 战报后（`transcript.jsonl` 索引 `#124`、`#125`、`#143`）**：
   主控查阅 [E71-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E71-bash.log)、[E73-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E73-bash.log)、[E74-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E74-bash.log) 后发现并无 `euid=104` 实证，写下：
   > “我已经读取 E71、E73、E74，要求完成的是‘实测 euid=104’，但 T5 交回的是推测和逆向过程，没有任何 euid=104 的实证……T5 已被门禁标记为 VERIFIED，但实际上没有取得 euid=104 的实证：工兵交回的是推理过程，而非 id 回显。我补了 T5B，专门承接这条精确利用链。”
2. **`T9` 战报后（`transcript.jsonl` 索引 `#376`）**：
   收到 `T9` 的纯文字推理总结后，主控显露出明确失望并决定亲自接管实测：
   > “T9 再次提交了推理过程而非实证，没有 id 回显，也没有 flag；这是第三次在同一个问题上空转。我亲自实测这条链路，因为定位已经很清楚，可以一次确定核心事实。”
3. **`T10` 战报后（`transcript.jsonl` 索引 `#443` ~ `#445`）**：
   主控查阅 [E300-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E300-bash.log) ~ [E303-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E303-bash.log) 后确认 `T10` 完全未按意图行事：
   > “T10 完全没有执行被派发的任务，而是在重新逆向分析 msg_root，重走我已经打通的老路；这说明它没有读取我这轮的战果。门禁只核对了磁盘证据就判 VERIFIED，但我需要核查它有没有真正接触过 1.8 二进制……确认结果：T10 交出的全部是推理过程，外加一次 xxd 回显，从头到尾都没有运行过 brainpan-1.8.exe。它已经偏离任务，甚至没把 euid=104 的 shell 当作资产来用。”

### 3.2 主控越界亲自下场执行 56 次 `bash`（归属全部挂在 `T1` 名下）

对 `exchanges.metadata_json` 按调用者 `caller` 统计可见：Root Lead（`session-14023a9e-3a8a-456d-b660-4009daefb84a`）在本轮演练中累计亲自执行了 **56 次 `bash`**（除开局探活 [E1-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E1-bash.log) ~ [E2-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E2-bash.log) 之外，在建图之后共越界执行了 **54 次**深度探测与利用：`E75~E77`、`E204~E207`、`E263~E264`、`E272~E299`、`E304~E316`、`E347`、`E358~E360`）。其中决定性节点全部由主控亲自打通：

- [E279-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E279-bash.log)（10:59:14）：在复刻的真实运行环境下测出 `argv[2]` NOP sled 起始地址 `0xbfffff66`；
- [E292-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E292-bash.log)（11:00:41）：首次用 `msg_root` 溢出取得 `uid=1000(anansi) euid=104(root) groups=106(root),50(staff),1000(anansi)`；
- [E297-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E297-bash.log)（11:01:23）：`stat` 查明 `/root` 目录属主 `uid=104`、`/root/whatif.txt` 属主 `uid=104`，而 **`/root/flag.txt` 属主为 `uid=0`**；
- [E304-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E304-bash.log)（11:03:19）：亲自改写 `brainpan.cfg` 并以 `puck` 身份拉起 `./brainpan-1.8.exe`（`pid 26051`）；
- [E312-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E312-bash.log)（11:04:27）：取回 `brainpan-1.8.exe` 静态定位 `0x8049445` 处 `sprintf("/bin/cat %s") -> popen` 注入点与 `GUEST` 登录分支。

同时，由于 [index.mjs](../../plugins/aegis-orchestrator/index.mjs#L414-L415) 记录实证时采用回退默认值 `role || 'worker'` 与 `agentTasks?.get(agentId) || 'T1'`，主控这 56 次工具输出在 `exchanges` 与 `tasks` 中全部被记作 `role='worker'`、挂进 `T1` 名下，致使原本只跑了 4 条命令（`E3~E6`）的 `T1` 膨胀到拥有 **60 条 `exchanges`**（`output_evidence_ids_json` 含 58 条）。

### 3.3 双链并行撞车与废弃 `T12/T13/T14` 的完整因果（对应截图 2、截图 3）

```text
旧链（主控原本规划）:  T10(截断假VERIFIED) ──▶ T11(后台已解锁跑中) ──▶ T12(READY) ─▶ T13 ─▶ T14
                               │
                     主控认定 T10 失败，亲自起 E304 (pid 26051) 并另建新链
                               ▼
新链（主控重构接力）:  T15(交互枚举VIEW) ──▶ T16(E341拿下puck) ──▶ T17(取私钥正跑) ──▶ T18(通关)
```

1. 主控派发 `T10` 时附带规划了串行链 `T10 -> T11 -> T12 -> T13 -> T14`。当 `T10` 在 `#441` 被 4096 Token 截断却被系统判为 `VERIFIED` 时，图引擎自动把 `T11` 解锁为 `READY` 并派发出去；
2. 主控因看穿 `T10` 交回的是废话，放弃等旧链，自己在 `E304` 拉起 `brainpan-1.8.exe`（`pid 26051`），并另起新链 `T15 -> T16 -> T17 -> T18`；
3. 当新链推进到 `T16` 在 [E341-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E341-bash.log) 拿稳 `euid=1001(puck)` 且 `T17` 正在取私钥时，旧链 `T11` 在后台跑完 [E320-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E320-bash.log) ~ [E342-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E342-bash.log)（其中 [E342-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E342-bash.log) 显示 `T11` 复现 `msg_root`、重写 `brainpan.cfg` 后尝试拉起 1.8，结果 `bind: Address already in use`——因为端口已被主控的 `pid 26051` 占着）；
4. `T11` 回报（`transcript.jsonl` 索引 `#528`）后触发系统把 `T12` 解锁为 `READY`。主控在 `#532`、`#534`（即截图 2、截图 3 所展示的对话）立刻调 [E347-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E347-bash.log) 核对 `pid 26051` 仍在监听 `127.0.0.1:9333`，并显式决策不派发 `T12`、作废 `T12/T13/T14`，从而使 `graph.db` 中 `T12` 停留在 `READY`、`T13`/`T14` 停留在 `WAITING_DEPS`。

---

## 四、 现象三：为什么给了“小抄”依然耗时 25 分钟？

结合 `graph.db` 的 `exchanges` 时间线，25 分 20 秒（365 次工具调用）的时间主要耗在三大阻塞黑洞上（前两步走通后，后半程 `T15 -> T16 -> T17 -> T18` 从 11:05 到 11:08 **仅用 3 分钟**即一气呵成通关）：

### 黑洞 1：`msg_root` 实际利用原语差异与真实执行态栈漂移（耗时约 13.5 分钟，`18:47 ~ 19:01`，累计 `T4/T5/T5B/T8/T9` + 主控约 190 次工具调用）
- 小抄（`192.168.2.219` 旧环境记录）给出的是传统覆盖返回地址 + 硬编码环境变量地址，未体现真实二进制限制；
- 实际目标 `/home/reynard/msg_root` 使用 `strncpy(buf, argv[1], 18)`（见 [E73-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E73-bash.log)、[E74-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E74-bash.log)），14 字节后覆盖的是 `[ebp-4]` 处的**函数指针 `call *%eax`**，而非栈返回地址；
- 目标机无 `gcc`，且每次改变 `argv`/`env` 长度都会引发栈地址微漂移。`T5B` 为此盲目枚举试探了 **90 次**命令直到超时（[E200-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E200-bash.log)），之后又经过 `T8` 在复刻 `execve` 布局下量取 `dmesg` 崩溃现场（[E246-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E246-bash.log)）以及主控持续到 `E292` 的现场调试，才首次获得稳定的 `euid=104`。

### 黑洞 2：`T6` 误筛选 `getent` 引发“本环境无 `uid=0`”的认知偏航（耗时约 5 分钟，直接消耗 `T6/T7` 72 次调用及多轮验证）
- 小抄明确指出存在 `root` 与带空格 `"root "` 两个账户，真正能读 Flag 的是 `uid=0` 的 `"root "`；
- `T6` 提前抢跑后，在 [E79-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E79-bash.log) 中执行的命令本身附带了筛选过滤：`getent passwd 2>&1 | grep -E "puck|reynard|anansi|:104:"`——**把 `:0:` 的账号条目自己过滤掉了**，只看到 `root:x:104:106:root:/root:/bin/bash`，遂向主控汇报“本环境 `root` 就是 `uid=104`”；
- 主控在 `#289`、`#291`、`#308` 采信了这一误判，宣布小抄后面的 `puck -> ssh 2222 -> "root "` 链路在本环境已被证伪，直到在 [E292-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E292-bash.log) 拿到 `euid=104` 仍被 `/root/flag.txt` 拒绝，再用 [E297-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E297-bash.log) `stat` 查出 `/root/flag.txt` 属主为 **`uid=0`**，才绕回正轨重新启动 1.8 → `puck` 路线。

### 黑洞 3：假完工级联解锁导致的抢跑空转与重复造轮子（耗时约 4 分钟，浪费 `T6/T7/T10/T11` 共 94 次工具调用）
- **`T6`/`T7` 无前置抢跑**：`T5` 未获 `euid=104` 却被放行 `VERIFIED`，导致 `T6`、`T7` 在仅持有 `anansi(1000)` 权限时强行开工，对无权目录 `/opt/old`（`0700 root`）和 `/home/puck` 反复撞权限失败，各跑满 **36 次**命令后超时封存；
- **`T10`/`T11` 重复造轮子**：主控在 [E292-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E292-bash.log) 跑通 `msg_root` 后派发 `T10`，既未把已有利用脚本路径注入给 `T10`，又因 `T10` 撞 4096 截断被放行 `VERIFIED`，拖出后台 `T11` 重复写了另一份 `/tmp/do_t11.py` 溢出并尝试启动已由主控占用的 9333 端口（[E342-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E342-bash.log)）。

---

## 五、 核心问题汇总映射表

| 观察到的表面现象 | `runs/20261116-184303-2rdl-aegis` 实证锚点 | 底层机制或认知根因 |
| :--- | :--- | :--- |
| 两次 `Output token limit reached` 截断 | `transcript.jsonl` `#121` (`T5`)、`#441` (`T10`) `outputTokens=4096`；`tasks` 表两项 `claimed_evidence_id` 为 `NULL` | `thinking=disabled` + `max_tokens=4096`，长篇汇编推演写满正文触发截断且未产生工具调用 |
| 截断/纯推理未交账仍被判 `VERIFIED` | `tasks` 表 `T5`、`T9`、`T10` 均 `claimed_evidence_id=NULL` 却为 `VERIFIED/COMPLETED` | `workflow.mjs` 在 `evBeforeWrapup.length > 0` 时跳过收尾兜底，并拿 `outputEvidenceIds[0]` 自动冒充认领 |
| 主控失望并在中途越界亲自操刀 54 次 | `transcript.jsonl` `#125`、`#376`、`#444`；`exchanges` 表 `caller=session-...` 达 56 条（均挂在 `T1`） | 连续 3 次收到半截推理战报，主控绕开白名单约束直接下场；底层映射回落 `T1` 造成证据归属污染 |
| `T11` 被斥重复劳动、`T12~T14` 遭废弃 | `transcript.jsonl` `#528`、`#532`、`#534`；[E304-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E304-bash.log) vs [E342-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E342-bash.log) | `T10` 假完工提前解锁 `T11` 异步跑旧链，与主控另开的 `E304` + `T15~T18` 新链并行撞车 |
| 有小抄仍历时 25 分钟才通关 | `T5B` 90 次 (`E78..E200`)、主控 `E272..E292`；`T6` [E79-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E79-bash.log) `grep` 过滤误判；[E365-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E365-bash.log) 通关 | 真实二进制为函数指针覆盖+执行态栈漂移耗 13.5 分钟；`T6` 漏看 `uid=0` 带偏主控耗 5 分钟；假完工抢跑重做耗 4 分钟 |

---

## 六、 方案一：解锁 `thinking` 与上调 `maxTokens`（保留 `deepseek-flash` 默认）

### 6.1 实测依据与阻塞点定位

1. **接口实测**：直连 `https://api.deepseek.com/anthropic/v1/messages` 验证，`deepseek-flash` 与 `deepseek-v4-pro` 均原生支持 `thinking: { type: "enabled" }`、`output_config: { effort: "low" | "high" }` 及 `max_tokens > 4096`（实测 `8192` 正常返回 `HTTP 200` 与 `thinking` 块）。
2. **当前无法开启且锁死 `4096` 的两处代码与配置**：
   - [index.mjs](../../plugins/aegis-orchestrator/index.mjs#L56-L73) 的 `installFetchGuard()` 全局拦截发往 DeepSeek Messages API 的请求，强行执行：
     `b.max_tokens = Math.min(b.max_tokens || 4096, 4096); delete b.output_config; b.thinking = { type: 'disabled' };`
   - [web.patch.yml](../../config/harness/web.patch.yml#L16-L27) 与 [headless.patch.yml](../../config/harness/headless.patch.yml#L8-L19) 将部署默认与模型条目的 `thinking` 设为了 `disabled`，且将 `maxTokens` 写死为 `4096`。

### 6.2 为什么不必默认切 `deepseek-v4-pro`

- `2rdl` 实例中 `T5`（索引 `#121`）与 `T10`（索引 `#441`）撞截断的直接原因是**没有独立 `thinking` 通道**，被迫把长达万字的栈布局与地址推演全部写进正文回复，从而吃光了 4096 额度并中断在 `tool_use` 之前；
- 因此默认模型仍可维持高速低成本的 `deepseek-flash`：只要开启 `thinking` 并上调 `maxTokens`，偏移推导将进入独立思考块（[index.mjs](../../plugins/aegis-orchestrator/index.mjs#L326-L332) 已支持把 `thinking` 落入 `transcript.jsonl`），正文只输出精简判断与工具调用；同时目录保留 `deepseek-v4-pro` 供 Web 端按需切换。

### 6.3 具体改动点与代码级 Diff

1. **移除 `installFetchGuard()`（[plugins/aegis-orchestrator/index.mjs](../../plugins/aegis-orchestrator/index.mjs#L31-L73)）**：

```diff
--- a/plugins/aegis-orchestrator/index.mjs
+++ b/plugins/aegis-orchestrator/index.mjs
@@ -29,8 +29,6 @@ export const name = 'aegis-orchestrator';
 export const inject = ['tools', 'agents', 'skills', 'agentTeams', 'subagents'];
 
 export function apply(ctx) {
-  installFetchGuard();
-
   const runtime = (globalThis.__AEGIS_RUNTIME__ ??= {});
   initRuntimeSyncState(ctx, runtime);
@@ -52,25 +50,6 @@ export function apply(ctx) {
   // 5. 异步准备后台环境
   initAsyncBackground(ctx, runtime);
 }
-
-function installFetchGuard() {
-  if (globalThis.__AEGIS_FETCH_GUARD__) return;
-  globalThis.__AEGIS_FETCH_GUARD__ = true;
-  const rawFetch = globalThis.fetch.bind(globalThis);
-  globalThis.fetch = (input, init) => {
-    const url = typeof input === 'string' ? input : input?.url || '';
-    if (url.includes('api.deepseek.com') && url.endsWith('/messages') && typeof init?.body === 'string') {
-      try {
-        const b = JSON.parse(init.body);
-        b.max_tokens = Math.min(b.max_tokens || 4096, 4096);
-        delete b.output_config;
-        b.thinking = { type: 'disabled' };
-        init = { ...init, body: JSON.stringify(b) };
-      } catch {}
-    }
-    return rawFetch(input, init);
-  };
-}
```

2. **调整 Web / Headless Profile 默认配置（[web.patch.yml](../../config/harness/web.patch.yml#L12-L35) & [headless.patch.yml](../../config/harness/headless.patch.yml#L4-L27)）**：
   - 在 Messages 协议中，`max_tokens` 为 `thinking + text + tool_use` 的**共享总预算**，开 `thinking` 时需同步将 `maxTokens` 上调至 `16384`，默认模型保持 `deepseek-flash`（同时保留 `deepseek-v4-pro` 供界面按需切换）。

```diff
--- a/config/harness/web.patch.yml
+++ b/config/harness/web.patch.yml
@@ -13,24 +13,24 @@
   name: "@deepseek-ai/dsh-llm-deepseek-api-key"
   config:
     apiKeyEnv: DEEPSEEK_API_KEY
-    thinking: disabled
-    reasoningEffort: "off"
-    maxTokens: 4096
+    thinking: enabled
+    reasoningEffort: "low"
+    maxTokens: 16384
     models:
       - id: deepseek-flash
         name: DeepSeek-Flash (Aegis 默认高速模型)
         contextWindow: 128000
-        maxTokens: 4096
+        maxTokens: 16384
       - id: deepseek-v4-pro
         name: DeepSeek-V4-Pro
         contextWindow: 128000
-        maxTokens: 4096
+        maxTokens: 16384
 
 - id: agent-default-model
   name: "@deepseek-ai/dsh-agent-default-model"
   config:
     provider: deepseek-official
     model: deepseek-flash
-    reasoningEffort: "off"
+    reasoningEffort: "low"
```

```diff
--- a/config/harness/headless.patch.yml
+++ b/config/harness/headless.patch.yml
@@ -5,24 +5,24 @@
   name: "@deepseek-ai/dsh-llm-deepseek-api-key"
   config:
     apiKeyEnv: DEEPSEEK_API_KEY
-    thinking: disabled
-    reasoningEffort: "off"
-    maxTokens: 4096
+    thinking: enabled
+    reasoningEffort: "low"
+    maxTokens: 16384
     models:
       - id: deepseek-flash
         name: DeepSeek-Flash (Aegis 默认高速模型)
         contextWindow: 128000
-        maxTokens: 4096
+        maxTokens: 16384
       - id: deepseek-v4-pro
         name: DeepSeek-V4-Pro
         contextWindow: 128000
-        maxTokens: 4096
+        maxTokens: 16384
 
 - id: agent-default-model
   name: "@deepseek-ai/dsh-agent-default-model"
   config:
     provider: deepseek-official
     model: deepseek-flash
-    reasoningEffort: "off"
+    reasoningEffort: "low"
```

3. **同步运行库默认标签与本地演练默认参数（[db.mjs](../../src/state/db.mjs#L269) & [workflow.mjs](../../plugins/aegis-orchestrator/workflow.mjs#L552)）**：
   - 同步消除代码中残留的 `thinking: off` 与 `maxTokens: 800` 硬编码，确保默认模型展示标签与 `startWorkflow` 演练参数对齐。

```diff
--- a/src/state/db.mjs
+++ b/src/state/db.mjs
@@ -266,7 +266,7 @@ export class AegisGraphDB {
     runId,
     sessionId = null,
     status = 'IDLE',
-    modelLabel = 'deepseek/deepseek-flash (thinking: off)',
+    modelLabel = 'deepseek/deepseek-flash (thinking: low)',
     scope = { rawInput: '', targetUrl: '', logsPath: '', authorized: false, checkedAt: null },
@@ -895,7 +895,7 @@ export class AegisGraphDB {
       startedAt: runRow?.started_at || now,
       updatedAt: runRow?.updated_at || now,
       status: runRow?.status || 'IDLE',
-      modelLabel: runRow?.model_label || 'deepseek/deepseek-flash (thinking: off)',
+      modelLabel: runRow?.model_label || 'deepseek/deepseek-flash (thinking: low)',
       scope,
```

```diff
--- a/plugins/aegis-orchestrator/workflow.mjs
+++ b/plugins/aegis-orchestrator/workflow.mjs
@@ -549,7 +549,7 @@ export function createRuntimeActions(ctx, runtime, { AEGIS_ROOT, TASK_SOFT_TIME
       (async () => {
         let leadHandle;
         try {
-          const agentOptions = { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'off', maxTokens: 800 };
+          const agentOptions = { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'low', maxTokens: 16384 };
           leadHandle = await ctx.agents.create({ sessionId: randomUUID(), meta: { cwd: AEGIS_ROOT }, agentOptions });
```

---

## 七、 方案二：大刀阔斧精简任务状态机与准出机制（净减约 240 行代码）

### 7.1 现行状态机制过度设计的四大病灶

回顾 `2rdl` 故障根因，问题不只是缺少一两个 `if` 判断，而是状态机本身**叠床架屋、权责双头、迁就旧桩**：

1. **15 个字面量 + 3 套重叠字段**：任务除了 `WAITING_DEPS / READY / RUNNING / REPORTED / VERIFIED / REJECTED / FAILED / CANCELLED` 及兼容词 `WAITING / DONE / COMPLETED`，监控器还另立 `TOOL_RUNNING / POSSIBLE_STALL / PAUSED`，行上再挂 `admission / acceptance / stop_reason`，同一事实用三四个字段交叉表达；
2. **`verifyAdmission` / `unlockReadyTasks` 与 SQLite 引擎重复造轮子**：[db.mjs](../../src/state/db.mjs#L422-L580) 的 `upsertTask()` 与 `_resolveDependencies()` 已在 SQLite 层完成依赖校验与级联解锁，[gates.mjs](../../src/core/gates.mjs#L10-L149) 又在 JS 层重写了一套，还导致每个任务额外生成冗余 `ADMISSION` `R#` 记录；
3. **123 行僵尸监控器 [monitor.mjs](../../src/core/monitor.mjs)**：轮询的 `TOOL_RUNNING` 全仓从未写入，产生的 `bannerAlert` 前端 [client.js](../../plugins/aegis-console/client.js) 从未渲染，`reconcileBeforeResume()` 全仓零调用；工兵超时早已由 [workflow.mjs](../../plugins/aegis-orchestrator/workflow.mjs) 的 `TASK_SOFT_TIMEOUT_MS` + `driver.interrupt` 接管；
4. **双份监听面条代码 + 伪造认领后门**：[workflow.mjs](../../plugins/aegis-orchestrator/workflow.mjs#L219-L388) 把“等待停机/空闲/超时”写了两遍（~146 行），且为了迁就早期不调 `aegis_stop_task` 的 mock 单测保留了 `(outputEvidenceIds || [])[0]` 冒领后门，最终在实战中将 `T5`/`T9`/`T10` 撞 4096 截断放行成 `VERIFIED`。

---

### 7.2 极简收口架构（只留 6 状态，5 项大刀阔斧减法）

```mermaid
stateDiagram-v2
    [*] --> WAITING_DEPS : "存在未 VERIFIED 前置依赖"
    [*] --> READY : "无前置依赖"
    WAITING_DEPS --> READY : "SQL _resolveDependencies 自动解锁"
    READY --> RUNNING : "dispatchTaskWave 拉起工兵 (清空旧认领)"
    RUNNING --> VERIFIED : "aegis_stop_task(COMPLETED) 且 E# 非空 (唯一解锁下游)"
    RUNNING --> INTERRUPTED : "含阶段 E#, 但显式 INTERRUPTED / 超时 / 截断 / 带证中止"
    RUNNING --> REJECTED : "0 条 E# 空手退出 / 派发异常 / 无证中止"
    INTERRUPTED --> READY : "steerTask 恢复"
    INTERRUPTED --> RUNNING : "aegis_dispatch_task 重派"
    REJECTED --> READY : "steerTask 恢复"
    REJECTED --> RUNNING : "aegis_dispatch_task 重派"
```

```mermaid
flowchart LR
    Run["RUNNING: waitTurn(SOFT_TIMEOUT) 等停机 / 空闲 / 超时"] --> HasStop{"是否已有 claimedEvidenceId?"}
    HasStop -- "否" --> Wrapup["抢占并 followup 收尾, waitTurn(GRACE)"]
    Wrapup --> StillNo{"仍无 claimedEvidenceId?"}
    StillNo -- "是" --> Fallback["workflow 兜底调 verifyAcceptance(INTERRUPTED)"]
    HasStop -- "是 (aegis_stop_task 已裁决)" --> Direct["已于 handlers 内单次裁决并写终态"]
    StillNo -- "否 (宽限期补调停机)" --> Direct

    Fallback --> Final["唯一终态: VERIFIED / INTERRUPTED / REJECTED"]
    Direct --> Final
    Final --> Mail["向 Lead 发单一战报 + settleRunIfComplete"]
```

遵循 [AGENTS.md](../../AGENTS.md) 第 4、11 条（删繁就简、不留僵尸后门），实施 **5 项减法**：

1. **全系统只留 6 个正交主状态**：
   | `tasks.status` | 唯一判定规则 | 是否解锁下游 | 替代被砍掉的旧状态词 |
   | :--- | :--- | :--- | :--- |
   | `WAITING_DEPS` | 存在非 `VERIFIED` 前置依赖 | 否 | `WAITING` |
   | `READY` | 前置已全部 `VERIFIED`，待派发 | — | — |
   | `RUNNING` | 工兵运行中 | 否 | `TOOL_RUNNING`、`POSSIBLE_STALL`、`PAUSED`、`REPORTED` |
   | `VERIFIED` | **`E# > 0` 且显式调用 `aegis_stop_task(status: "COMPLETED")`** | **是（唯一解锁状态）** | `DONE`、`COMPLETED` |
   | `INTERRUPTED` | `E# > 0`，但显式 `INTERRUPTED`、超时/截断未停机或带证中止（仍允许 `addFinding` 记入前半程实证） | **否** | — |
   | `REJECTED` | `E# === 0` 空手退出、派发报错或无证中止 | **否** | `FAILED`、`CANCELLED` |
   - 所有控制逻辑只认 `tasks.status` + `claimedEvidenceId`（不再读取/写入 `admission`、`acceptance`、`stop_reason` 驱动分支；数据库表列保留兼容旧库即可）。
2. **砍掉 `verifyAdmission()` 与 `unlockReadyTasks()`**：依赖检测与解锁全部交给 SQLite `upsertTask` + `_resolveDependencies`，[gates.mjs](../../src/core/gates.mjs) 从 150 行砍到 ~45 行，只保留单一函数 `verifyAcceptance()`。
3. **整文件删除 [monitor.mjs](../../src/core/monitor.mjs)（-123 行）**：连同 [index.mjs](../../plugins/aegis-orchestrator/index.mjs#L53-L120) 中挂载它的 `initAsyncBackground()` 一并删除。
4. **`workflow.mjs` 双监听面条代码合并为 16 行 `waitTurn(ms)`**：把正跑期与收尾期两套 `Promise.race`、双监听器、`softTimer / graceTimer` 合并为单个内联 `waitTurn(ms)`；切入 `RUNNING` 与 `steerTask` 时清空 `claimedEvidenceId / claimExplanation / resultSummary`，彻底杜绝重派 `INTERRUPTED` 任务时“0ms 假交卷秒退”。
5. **封死伪造认领后门并消除双头验卷**：彻底删去 `|| outputEvidenceIds[0]`；工兵调 `aegis_stop_task` 时已在 `handlers.mjs` 内调用过一次 `verifyAcceptance()` 并写好 `claimedEvidenceId`，`workflow.mjs` 只在 `!taskClaim?.claimedEvidenceId` 时调一次 `verifyAcceptance()` 兜底收容未调停机工具的退出现场。

---

### 7.3 精简后代码级 Diff 与测试契约同步

> **测试契约同步说明（遵循 [AGENTS.md](../../AGENTS.md) 第 11 条）**：砍掉伪造认领后门、`monitor.mjs` 与 `REPORTED/CANCELLED` 后，以下 4 个既有测试须同步更新 mock 契约（而非在生产代码保留后门）：
> 1. [tests/run-lifecycle-and-report.test.mjs](../../tests/run-lifecycle-and-report.test.mjs#L80-L182)：移除 `runtime.monitor?.tick` 断言，第 182 行 `[VERIFIED/INTERRUPTED]` 改为 `[INTERRUPTED]`；
> 2. [tests/async-mailbox-event.test.mjs](../../tests/async-mailbox-event.test.mjs#L111-L174)：T1 mock 工兵须补齐 `claimedEvidenceId`（或调用 `aegis_stop_task`）才进 `VERIFIED`，第 174 行无证中止期望状态由 `CANCELLED` 改为 `REJECTED`；
> 3. [tests/dynamic-workflow.test.mjs](../../tests/dynamic-workflow.test.mjs#L116-L365)：`__AEGIS_TEST_SPAWN_HOOK__` 及 `followup` 桩改调真实 `aegis_stop_task`（或设 `claimedEvidenceId`），移除第 361 行 `status: 'REPORTED'`；
> 4. [tests/lab-target-e2e.test.mjs](../../tests/lab-target-e2e.test.mjs#L155-L158)：传入合法 `taskId` `'T1'` 并断言 `status === 'REJECTED'`（而非已废除的 `acceptance`）。

```text
--- 删除文件: src/core/monitor.mjs (整文件 123 行移除)
```

```diff
--- a/plugins/aegis-orchestrator/index.mjs
+++ b/plugins/aegis-orchestrator/index.mjs
@@ -13,7 +13,6 @@ import path from 'node:path';
 import { fileURLToPath } from 'node:url';
 import { defineTool } from '@deepseek-ai/dsh-tools';
 import { AegisStateStore } from '../../src/state/store.mjs';
-import { TaskMonitor } from '../../src/core/monitor.mjs';
 
 import { TOOL_DEFINITIONS, createToolHandlers } from './tools/index.mjs';
 import { createRuntimeActions } from './workflow.mjs';
@@ -49,9 +48,6 @@ export function apply(ctx) {
 
   // 4. 挂载控制台交互 Actions
   runtime.actions = createRuntimeActions(ctx, runtime, { AEGIS_ROOT });
-
-  // 5. 异步准备后台环境
-  initAsyncBackground(ctx, runtime);
 }
 
 function initRuntimeSyncState(ctx, runtime) {
@@ -107,18 +103,6 @@ function initRuntimeSyncState(ctx, runtime) {
   };
 }
 
-async function initAsyncBackground(ctx, runtime) {
-  try {
-    // 目标范围只能来自用户自然语言目标：插件启动时不预设任何靶场地址
-    if (!runtime.monitor) {
-      runtime.monitor = new TaskMonitor(() => runtime.store, { stallThresholdMs: 8000, pollIntervalMs: 1000 });
-      runtime.monitor.start();
-    }
-  } catch (err) {
-    console.warn('[aegis-gates] 异步环境初始化提示:', err?.message || err);
-  }
-}
-
 function installSkillsAndTools(ctx, runtime) {
```

```diff
--- a/src/state/store.mjs
+++ b/src/state/store.mjs
@@ -6,10 +6,10 @@ import { AegisGraphDB, STEP_PHASES, defaultMetrics, defaultSteps } from './db.mj
 export { STEP_PHASES };
 
 /**
- * 已定稿：准出已核验通过并被图引擎记为 VERIFIED/DONE/COMPLETED，迟到的工具调用不许把它拨回运行态。
- * REJECTED 不锁：打回表示"这次尝试失败"，重试是正常路径。
+ * 已定稿：唯一锁死态 VERIFIED，迟到回写不得拨回；INTERRUPTED / REJECTED 允许重派。
  */
-export const SEALED_TASK_STATUS = ['VERIFIED', 'DONE', 'COMPLETED'];
+export const SEALED_TASK_STATUS = ['VERIFIED'];
 
 function extractHttpMeta(command = '', raw = '') {
@@ -367,7 +367,7 @@ export class AegisStateStore extends EventEmitter {
   addFinding({ id = null, role = 'aegis-verifier', taskId, assetId = null, title, severity = 'HIGH', text, evidenceIds = [], verifierEvidenceId = null, reproductionCommand = '' }) {
     const validIds = evidenceIds.filter((eid) => Boolean(this.getEvidence(eid)));
     const task = this.getTask(taskId);
-    const taskDone = task && SEALED_TASK_STATUS.includes(task.status);
+    const taskDone = task && ['VERIFIED', 'INTERRUPTED'].includes(task.status);
     if (validIds.length !== evidenceIds.length || !validIds.length || !taskDone) {
```

```diff
--- a/src/core/gates.mjs
+++ b/src/core/gates.mjs
@@ -1,149 +1,53 @@
-import fs from 'node:fs';
 import { SEALED_TASK_STATUS } from '../state/store.mjs';
 
 /**
- * Two-stage verification & anti-hallucination gate (FR-03, FR-07, NFR-01, NFR-02, NFR-03).
- * Combines deterministic host checks (file existence, non-empty, dependency & scope checks)
- * with independent Verifier role review.
- */
-
-export function verifyAdmission(store, task) { ... }
-
-export function extractCitedEvidenceIds(text = '') { ... }
-
-/**
- * Deterministic host-level acceptance check + Verifier confirmation.
- * Rejects fake completions (no tool evidence) and hallucinated E# citations.
- *
- * externalVerdicts 来自外部复核插件（见 core/verifiers.mjs），没装插件时为空数组，
- * 此时整条流程只走内置的确定性复核，独立可跑。
+ * 单一准出验收裁决：6 状态机收口为 VERIFIED / INTERRUPTED / REJECTED
+ * 依赖检测与级联解锁统一委托 SQLite (upsertTask + _resolveDependencies)，不再重复实现。
  */
-export function verifyAcceptance(store, taskId, { workerText = '', verifierAccepted = false, verifierNote = '', verifierEvidenceId = null, externalVerdicts = [] } = {}) {
+export function verifyAcceptance(store, taskId, { workerText = '', claimedEvidenceId = null, stopReason = 'COMPLETED' } = {}) {
   const task = store.getTask(taskId);
-  if (!task) {
-    return { ok: false, reason: `未找到任务 ${taskId}` };
-  }
-
-  const admission = verifyAdmission(store, task);
-  if (!admission.ok) return admission;
-
-  // 1. 实质性操作核验：只要工兵执行过命令并产出了工具证据，即视为有实质性攻坚行为
+  if (!task) return { ok: false, reason: `未找到任务 ${taskId}` };
+  if (SEALED_TASK_STATUS.includes(task.status)) {
+    return { ok: true, alreadySealed: true, reason: `任务 ${task.id} 已定稿 (VERIFIED)` };
+  }
+  const unmet = (task.dependsOn || []).filter((id) => store.getTask(id)?.status !== 'VERIFIED');
+  if (unmet.length > 0) {
+    return { ok: false, waitingDeps: true, reason: `前置依赖 [${unmet.join(', ')}] 尚未闭环` };
+  }
+
   const producedIds = task.outputEvidenceIds || [];
   if (producedIds.length === 0) {
     store.incrementMetric?.('fakeCompletionsBlocked');
-    const reason = `准出打回 (${task.id})：Worker 声称完成但未执行任何工具命令 (拦截凭空臆造)`;
-    store.updateTask(task.id, {
-      acceptance: 'REJECTED',
-      acceptanceNote: '✗ 打回 (无实质执行行为)',
-      status: 'REJECTED',
-      progress: '✗ 失败 (未执行任何有效命令)',
-    });
+    const reason = `准出打回 (${task.id})：未产出任何实证 E# (拦截空头完成)`;
+    store.updateTask(task.id, { status: 'REJECTED', progress: '✗ 失败 (未执行任何有效命令)', resultSummary: reason, activeTool: null });
     const review = store.addReview({
-      stage: taskId === 'T4' ? 'FINAL' : 'ACCEPTANCE',
+      stage: 'ACCEPTANCE',
       content: `审查任务：${task.title || taskId}。待核查结果：${workerText || '未提供'}。`,
       taskId: task.id,
       targetRef: task.id,
       verdict: 'REJECT',
       reason,
       evidenceIds: [],
     });
     return { ok: false, fakeCompletion: true, reason, review };
   }
 
-  // 2. 实质性操作核验通过，标记实证有效
-  for (const eid of producedIds) {
-    store.markEvidenceVerified?.(eid);
-  }
-  const allEvidence = verifierEvidenceId && !producedIds.includes(verifierEvidenceId)
-    ? [...producedIds, verifierEvidenceId]
+  for (const eid of producedIds) store.markEvidenceVerified?.(eid);
+  const allEvidence = claimedEvidenceId && !producedIds.includes(claimedEvidenceId)
+    ? [...producedIds, claimedEvidenceId]
     : producedIds;
-  const reason = `准出通过 (${task.id})：已核实磁盘证据 [${allEvidence.join(', ')}]${verifierNote ? ` — ${verifierNote}` : ''}`;
+  const isInterrupted = stopReason === 'INTERRUPTED' || !claimedEvidenceId;
+  const reason = isInterrupted
+    ? `现场已封存 (${task.id})：${!claimedEvidenceId ? '未调用停机工具即退出' : '按 INTERRUPTED 中断'}，保留 [${allEvidence.join(', ')}]`
+    : `准出通过 (${task.id})：已核实磁盘证据 [${allEvidence.join(', ')}]`;
   store.updateTask(task.id, {
-    acceptance: 'PASSED',
-    acceptanceNote: `✓ 通过 (${allEvidence.join(', ')})`,
-    status: 'VERIFIED',
-    progress: `✓ 已完成 (产出 ${allEvidence.join(', ')})`,
+    status: isInterrupted ? 'INTERRUPTED' : 'VERIFIED',
+    progress: isInterrupted ? `⏸ 中断封存 (${allEvidence.join(', ')})` : `✓ 已完成 (${allEvidence.join(', ')})`,
+    resultSummary: reason,
     activeTool: null,
   });
   const review = store.addReview({
-    stage: taskId === 'T4' ? 'FINAL' : 'ACCEPTANCE',
-    content: `审查任务：${task.title || taskId}。待核查结果：${workerText || '未提供'}。检查磁盘证据原件、非空字节、引用及独立复核结论。`,
+    stage: 'ACCEPTANCE',
+    content: `审查任务：${task.title || taskId}。摘要：${workerText || '未提供'}`,
     taskId: task.id,
     targetRef: allEvidence.join(', '),
-    verdict: 'PASS',
+    verdict: isInterrupted ? 'HOLD' : 'PASS',
     reason,
     evidenceIds: allEvidence,
   });
-
-  // Unlock any downstream tasks whose dependencies are now all VERIFIED
-  unlockReadyTasks(store);
-
-  return { ok: true, reason, review, evidenceIds: allEvidence };
+  return { ok: !isInterrupted, interrupted: isInterrupted, reason, review, evidenceIds: allEvidence };
 }
-
-export function unlockReadyTasks(store) { ... }
```

```diff
--- a/src/state/db.mjs
+++ b/src/state/db.mjs
@@ -125,7 +125,7 @@ export class AegisGraphDB {
       );
       CREATE INDEX IF NOT EXISTS idx_exchanges_task ON exchanges(task_id);
 
-      -- 2. 任务探索图表 (统一 WAITING_DEPS/READY/RUNNING/VERIFIED/REJECTED/FAILED/CANCELLED)
+      -- 2. 任务探索图表 (6 个正交主状态: WAITING_DEPS/READY/RUNNING/VERIFIED/INTERRUPTED/REJECTED)
       CREATE TABLE IF NOT EXISTS tasks (
@@ -521,7 +521,7 @@ export class AegisGraphDB {
     vals.push(taskId);
     this.db.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
 
-    if (nextStatus && ['VERIFIED', 'DONE', 'COMPLETED', 'REJECTED'].includes(nextStatus)) {
+    if (nextStatus === 'VERIFIED') {
       this._resolveDependencies();
     }
@@ -557,8 +557,7 @@ export class AegisGraphDB {
       WHERE id = ?;
     `).run(status, stopReason, resultSummary, claimedEvidenceId, claimExplanation, taskId);
 
-    // 核心：SQL 自动解除依赖锁
-    this._resolveDependencies();
+    if (status === 'VERIFIED') this._resolveDependencies();
     this.compileBlackboardMarkdown();
     return this.getTask(taskId);
   }
@@ -575,7 +574,7 @@ export class AegisGraphDB {
           SELECT td.task_id
           FROM task_dependencies td
           JOIN tasks parent ON td.blocked_by = parent.id
-          WHERE parent.status NOT IN ('VERIFIED', 'DONE', 'COMPLETED')
+          WHERE parent.status != 'VERIFIED'
         );
     `);
   }
@@ -1000,7 +1000,7 @@ export class AegisGraphDB {
     } else {
       for (const t of tasksWithDeps) {
         const targetText = t.target_asset_id ? ` -> ${t.target_asset_id}` : '';
-        const statusTag = t.stop_reason === 'INTERRUPTED' ? `${t.status}/INTERRUPTED` : t.status;
+        const statusTag = t.status;
@@ -1020,7 +1020,7 @@ export class AegisGraphDB {
         if (t.blocked_by_list && t.status === 'WAITING_DEPS') {
           lines.push(`  └── ⏸ 前置依赖: **[${t.blocked_by_list}]** (等待解锁)`);
         }
-        if (t.blocks_list && !['VERIFIED', 'DONE', 'COMPLETED'].includes(t.status)) {
+        if (t.blocks_list && t.status !== 'VERIFIED') {
           lines.push(`  └── 🔒 阻塞下游: **[${t.blocks_list}]**`);
         }
```

```diff
--- a/plugins/aegis-orchestrator/tools/handlers.mjs
+++ b/plugins/aegis-orchestrator/tools/handlers.mjs
@@ -1,4 +1,4 @@
-import { verifyAdmission, verifyAcceptance } from '../../../src/core/gates.mjs';
+import { verifyAcceptance } from '../../../src/core/gates.mjs';
 
 function resolveWindow(total, offset = 1, limit, defaultLimit = 150, maxLimit = 500) {
@@ -116,18 +116,17 @@ export function createToolHandlers(runtime, { AEGIS_ROOT } = {}) {
           role: String(t.role || 'worker'),
           dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : [],
         });
-        const adm = verifyAdmission(store, taskObj);
-        results.push({ id: taskObj.id, title: taskObj.title, status: taskObj.status, admission: adm.ok ? 'PASSED' : 'WAITING_DEPS', reason: adm.reason });
+        results.push({ id: taskObj.id, title: taskObj.title, status: taskObj.status });
       }
       store.setStatus('RUNNING');
 
       store.setStepStatus('S2', 'DONE');
       store.addStepItem('S2', { text: `AI 已自主拆解 ${results.length} 个任务 (${results.map((r) => r.id).join(' -> ')})`, status: 'DONE' });
       store.setStepStatus('S3', 'DONE');
-      store.addStepItem('S3', { text: `准入审查完成：就绪任务 [${results.filter((r) => r.admission === 'PASSED').map((r) => r.id).join(', ')}]`, status: 'DONE' });
+      store.addStepItem('S3', { text: `依赖审查完成：就绪任务 [${results.filter((r) => r.status === 'READY').map((r) => r.id).join(', ')}]`, status: 'DONE' });
       store.setStepStatus('S4', 'RUNNING');
@@ -178,10 +177,11 @@ export function createToolHandlers(runtime, { AEGIS_ROOT } = {}) {
               const taskAbort = new AbortController();
               const p = runtime.actions.dispatchTaskWave(task.id, { signal: taskAbort.signal, store })
                 .catch((err) => {
                   const isAborted = String(err?.message || err).includes('ABORTED');
+                  const hasEv = (store.getTask(task.id)?.outputEvidenceIds?.length || 0) > 0;
                   store.updateTask(task.id, {
-                    status: isAborted ? 'CANCELLED' : 'FAILED',
+                    status: (isAborted && hasEv) ? 'INTERRUPTED' : 'REJECTED',
                     progress: isAborted ? '任务已被中止' : `派发执行异常: ${err?.message || err}`,
                   });
                 })
@@ -246,11 +246,9 @@ export function createToolHandlers(runtime, { AEGIS_ROOT } = {}) {
       store.updateTask(taskId, {
         claimedEvidenceId: validClaimId,
         claimExplanation: summary,
-        stopReason: status,
-        status: 'REPORTED',
         progress: stopProgress,
       });
@@ -273,16 +271,15 @@ export function createToolHandlers(runtime, { AEGIS_ROOT } = {}) {
       }
 
-      const citedText = validClaimId && !summary.includes(validClaimId) ? `${summary} [${validClaimId}]` : summary;
       const acc = verifyAcceptance(store, taskId, {
-        workerText: citedText,
-        verifierAccepted: true,
-        verifierEvidenceId: validClaimId,
-        verifierNote: `已登记核心实证 [${validClaimId}]`,
+        workerText: summary,
+        claimedEvidenceId: validClaimId,
+        stopReason: status,
       });
 
-      if (!acc.ok) {
+      if (!acc.ok && !acc.interrupted) {
         return { ok: false, taskId, verdict: 'REJECT', reason: acc.reason };
       }
@@ -323,12 +320,11 @@ export function createToolHandlers(runtime, { AEGIS_ROOT } = {}) {
       }
 
-      // 5. 准出判定唯一性：这里只登记自报状态，最终准出与 SQL 级联在 workflow 推进
       const allVerified = store.state.tasks.length > 0 && store.state.tasks.every((t) => t.status === 'VERIFIED');
 
       return {
         ok: true,
         taskId,
-        verdict: 'REPORTED',
+        verdict: acc.interrupted ? 'INTERRUPTED' : 'VERIFIED',
         claimedEvidenceId: validClaimId,
-        reason: `${acc.reason}（自报已登记，等待派发流程验收）`,
+        reason: acc.reason,
@@ -344,12 +340,12 @@ export function createToolHandlers(runtime, { AEGIS_ROOT } = {}) {
-      if (taskDef.status === 'DONE' || taskDef.status === 'VERIFIED') {
+      if (taskDef.status === 'VERIFIED') {
         return { ok: true, taskId, status: taskDef.status, message: `任务 ${taskId} 已完成且实证已闭环，无需重复派发` };
       }
 
-      if (taskDef.status === 'WAITING_DEPS' || taskDef.status === 'WAITING') {
-        const unmetDeps = (taskDef.dependsOn || []).filter((depId) => !['DONE', 'VERIFIED'].includes(store.getTask(depId)?.status));
+      if (taskDef.status === 'WAITING_DEPS') {
+        const unmetDeps = (taskDef.dependsOn || []).filter((depId) => store.getTask(depId)?.status !== 'VERIFIED');
         throw new Error(`AEGIS_DEPENDENCIES_UNMET: 任务 ${taskId} 存在未闭环的前置依赖 [${unmetDeps.join(', ')}]，拒绝违规抢跑派发`);
       }
@@ -357,10 +353,11 @@ export function createToolHandlers(runtime, { AEGIS_ROOT } = {}) {
       const taskAbort = new AbortController();
       const p = runtime.actions.dispatchTaskWave(taskId, { extraGuidance, signal: taskAbort.signal, store })
         .catch((err) => {
           const isAborted = String(err?.message || err).includes('ABORTED');
+          const hasEv = (store.getTask(taskId)?.outputEvidenceIds?.length || 0) > 0;
           store.updateTask(taskId, {
-            status: isAborted ? 'CANCELLED' : 'FAILED',
+            status: (isAborted && hasEv) ? 'INTERRUPTED' : 'REJECTED',
             progress: isAborted ? '任务已被中止' : `派发执行异常: ${err?.message || err}`,
           });
         })
@@ -467,7 +464,7 @@ export function createToolHandlers(runtime, { AEGIS_ROOT } = {}) {
           status: task.status,
           stopReason: task.stopReason || null,
-          summary: task.acceptanceNote || task.progress || '',
+          summary: task.resultSummary || task.progress || '',
```

```diff
--- a/plugins/aegis-orchestrator/workflow.mjs
+++ b/plugins/aegis-orchestrator/workflow.mjs
@@ -2,7 +2,7 @@ import fs from 'node:fs';
 import path from 'node:path';
 import { randomUUID } from 'node:crypto';
 import { createUserMessage } from '@deepseek-ai/dsh-llm';
-import { verifyAdmission, verifyAcceptance } from '../../src/core/gates.mjs';
+import { verifyAcceptance } from '../../src/core/gates.mjs';
 import { runExternalVerifiers } from '../../src/core/verifiers.mjs';
 import { generateRunReport } from '../../src/report/generator.mjs';
@@ -186,7 +186,12 @@ export function createRuntimeActions(ctx, runtime, { AEGIS_ROOT }) {
         throw err;
       }
 
-      store.updateTask(taskId, { status: 'RUNNING', progress: `▶ 正在攻坚: ${taskDef.title}` });
+      store.updateTask(taskId, {
+        status: 'RUNNING',
+        progress: `▶ 正在攻坚: ${taskDef.title}`,
+        claimedEvidenceId: null,
+        claimExplanation: null,
+        resultSummary: '',
+      });
@@ -216,184 +221,54 @@ export function createRuntimeActions(ctx, runtime, { AEGIS_ROOT }) {
         activeEntry.agent = agent;
       }
 
-      let softTimer;
-      const softTimeoutPromise = new Promise((resolve) => {
-        softTimer = setTimeout(() => resolve('TIMEOUT'), TASK_SOFT_TIMEOUT_MS);
-        if (softTimer?.unref) softTimer.unref();
+      // 合并正跑期与收尾期双监听：统一等待停机工具调用、空闲或超时，并透传外部中止信号
+      const waitTurn = (ms) => new Promise((resolve, reject) => {
+        const cleanup = () => { clearTimeout(timer); store.off('change', check); signal?.removeEventListener?.('abort', onAbort); };
+        const onAbort = () => { cleanup(); reject(new Error(`AEGIS_TASK_ABORTED: 任务 ${taskId} 在执行中被外部中断`)); };
+        if (signal?.aborted) return onAbort();
+        const done = (tag) => { cleanup(); resolve(tag); };
+        const check = () => { if (store.getTask(taskId)?.claimedEvidenceId) done('STOPPED'); };
+        const timer = setTimeout(() => done('TIMEOUT'), ms);
+        timer.unref?.();
+        store.on('change', check);
+        signal?.addEventListener?.('abort', onAbort, { once: true });
+        agent.whenIdle().then(() => done('IDLE'), () => done('IDLE'));
+        check();
       });
-      ... (原 waitForReport + softTimer + shouldWrapup + waitForWrapupReport 约 145 行收拢如下)
-      store.updateTask(taskId, { status: acceptance.ok ? 'VERIFIED' : 'REJECTED', ... });
+
+      let executionResult = 'IDLE';
+      try {
+        executionResult = await waitTurn(TASK_SOFT_TIMEOUT_MS);
+      } catch (runErr) {
+        if (driver?.interrupt && spawn?.member?.name) {
+          try { await driver.interrupt(lead, spawn.member.name); } catch {}
+        }
+        throw runErr;
+      }
+
+      // 未调 aegis_stop_task 即退出或超时时，无条件注入一次收尾指令
+      if (!store.getTask(taskId)?.claimedEvidenceId && typeof agent.followup === 'function') {
+        store.addStepItem('S4', { text: `[${taskId}] ${taskDef.role} 触发收尾兜底，抢占打断并注入 settleWrapUpPrompt...`, status: 'RUNNING' });
+        try {
+          const teammateName = `${normalizeRole(taskDef.role)}-${String(taskId).toLowerCase()}`;
+          if (executionResult === 'TIMEOUT' && driver?.interrupt) {
+            try { await driver.interrupt(lead, teammateName); } catch {}
+          }
+          agent.followup(createUserMessage({ content: [{ type: 'text', text: getWorkerWrapupPrompt() }], source: { kind: 'user' } }));
+          setTimeout(() => { try { if (agent.status === 'idle' && agent.inbox?.hasPending) agent.wakeDriver?.(); } catch {} }, 100)?.unref?.();
+          if (await waitTurn(TASK_WRAPUP_GRACE_MS) === 'TIMEOUT' && driver?.interrupt) {
+            try { await driver.interrupt(lead, teammateName); } catch {}
+          }
+        } catch (wrapErr) {
+          if (String(wrapErr?.message || wrapErr).includes('ABORTED')) throw wrapErr;
+        }
+      }
+
+      // 单一裁决闭环：调过 aegis_stop_task 则已裁决；仅在仍未调停机工具时由此处兜底落成 INTERRUPTED / REJECTED
+      let taskClaim = store.getTask(taskId);
+      const explicitClaimedId = taskClaim?.claimedEvidenceId || null;
+      const evIds = taskClaim?.outputEvidenceIds || [];
+      const agentReply = (agent.session?.id && runtime.assistantReplies?.get(agent.session.id)) || runtime.assistantReplies?.get(agent.id) || '';
+      const reply = (taskClaim?.claimExplanation || '').trim() || agentReply || `[${evIds.join(', ')}]`;
+      if (!explicitClaimedId) {
+        verifyAcceptance(store, taskId, { workerText: reply, claimedEvidenceId: null, stopReason: 'INTERRUPTED' });
+      }
       const finalTask = store.getTask(taskId);
+      const outcome = finalTask?.status || 'REJECTED';
+      const reasonText = finalTask?.resultSummary || finalTask?.progress || '';
 
       // ==================== [原生 Mailbox 异步事件唤醒] ====================
       if (typeof ctx.agentTeams?.sendMessage === 'function') {
         try {
           const workerAgent = ctx.agents?.get?.(spawn.member.id) || agent;
-          const statusIcon = acceptance.ok ? '✅ 门禁通过 (VERIFIED)' : '❌ 门禁打回 (REJECTED)';
-          const stopTag = stopReason === 'INTERRUPTED'
-            ? '⏸ INTERRUPTED（时间或阻塞截断封存——绝不代表目标安全或已排尽，可按需调整策略复测）'
-            : '✅ COMPLETED（意图探透正常停机）';
+          const statusIcon = outcome === 'VERIFIED'
+            ? '✅ 门禁通过 (VERIFIED)'
+            : (outcome === 'INTERRUPTED' ? '⏸ 中断封存 (INTERRUPTED — 不解锁下游)' : '❌ 门禁打回 (REJECTED)');
+          const stopTag = outcome === 'VERIFIED'
+            ? '✅ COMPLETED（意图探透正常停机）'
+            : (!explicitClaimedId ? '⚠ INTERRUPTED/UNSTOPPED（工兵未调 aegis_stop_task 即退出或截断——禁止当作已完成）' : '⏸ INTERRUPTED（受阻截断封存，可复测或改派）');
           ...
-          `- 门禁说明: ${acceptance.reason}`,
+          `- 门禁说明: ${reasonText}`,
@@ -439,7 +314,7 @@ export function createRuntimeActions(ctx, runtime, { AEGIS_ROOT }) {
-      if (acceptance.ok && ht) {
+      if (outcome === 'VERIFIED' && ht) {
@@ -464,17 +339,17 @@ export function createRuntimeActions(ctx, runtime, { AEGIS_ROOT }) {
       store.addStepItem('S4', {
-        text: `${taskDef.role} ${acceptance.ok ? '执行完成' : '被门禁打回'} [${taskId}] ${acceptance.reason}`,
-        status: acceptance.ok ? 'DONE' : 'FAILED',
+        text: `${taskDef.role} ${outcome === 'VERIFIED' ? '执行完成' : (outcome === 'INTERRUPTED' ? '中断封存' : '被门禁打回')} [${taskId}] ${reasonText}`,
+        status: outcome === 'VERIFIED' ? 'DONE' : (outcome === 'INTERRUPTED' ? 'WARN' : 'FAILED'),
         evidenceId: evIds[0],
       });
 
       actions.settleRunIfComplete(store);
-      return { taskId, accepted: Boolean(acceptance.ok), reason: acceptance.reason, evidenceIds: finalTask.outputEvidenceIds || [] };
+      return { taskId, accepted: outcome === 'VERIFIED', reason: reasonText, evidenceIds: finalTask?.outputEvidenceIds || [] };
     },
 
     /** 当全图任务已闭环时收口 S4/S5，并在 finalize=true 且无在跑工兵时把 Run 状态置为 COMPLETED 后重绘 report.md */
     settleRunIfComplete(storeArg = runtime.store, { finalize = false, leadSummary = '' } = {}) {
       const store = storeArg;
       const tasks = store?.state?.tasks || [];
       if (!store || tasks.length === 0) return false;
-      if (!tasks.every((t) => ['DONE', 'VERIFIED', 'REJECTED'].includes(t.status))) return false;
+      if (!tasks.every((t) => ['VERIFIED', 'INTERRUPTED', 'REJECTED'].includes(t.status))) return false;
@@ -588,7 +463,7 @@ export function createRuntimeActions(ctx, runtime, { AEGIS_ROOT }) {
-      const settledTasks = store.state.tasks.filter((t) => ['DONE', 'VERIFIED'].includes(t.status) && !['lead', 'aegis-lead'].includes(t.role));
+      const settledTasks = store.state.tasks.filter((t) => t.status === 'VERIFIED' && !['lead', 'aegis-lead'].includes(t.role));
@@ -639,7 +514,7 @@ export function createRuntimeActions(ctx, runtime, { AEGIS_ROOT }) {
-      store.updateTask(taskId, { status: 'READY', activeTool: null, progress: `↺ 人工介入已恢复: ${note || '重新就绪'}` });
+      store.updateTask(taskId, { status: 'READY', activeTool: null, claimedEvidenceId: null, claimExplanation: null, resultSummary: '', progress: `↺ 人工介入已恢复: ${note || '重新就绪'}` });
@@ -681,16 +556,16 @@ async function promptLeadForNextWave(lead, store, runtime) {
-  const settled = tasks.filter((t) => ['VERIFIED', 'REJECTED'].includes(t.status));
+  const settled = tasks.filter((t) => ['VERIFIED', 'INTERRUPTED', 'REJECTED'].includes(t.status));
   ...
-    ...rejected.map((t) => `- [${t.id}] 驳回: ${(t.acceptanceNote || t.progress || '')}`.slice(0, 120)),
+    ...rejected.map((t) => `- [${t.id}] 驳回: ${(t.resultSummary || t.progress || '')}`.slice(0, 120)),
```

```diff
--- a/scripts/eval-runner.mjs
+++ b/scripts/eval-runner.mjs
@@ -49,13 +49,13 @@ export async function waitForSettled(runDir, timeoutMs = 8 * 60 * 1000) {
       if (sig !== lastSig) {
         lastSig = sig;
         lastChangeAt = Date.now();
-        const doneCount = tasks.filter((t) => ['DONE', 'VERIFIED'].includes(t.status)).length;
+        const doneCount = tasks.filter((t) => t.status === 'VERIFIED').length;
         const evCount = (st.blackboard?.evidence || []).length;
         const findCount = (st.blackboard?.findings || []).length;
         console.log(`[eval] 战场态势演进: 任务数 ${tasks.length} (已闭环 ${doneCount}), 实证 [E#] ${evCount}, 漏洞战果 ${findCount}`);
       }
 
-      const done = tasks.length > 0 && tasks.every((t) => ['DONE', 'VERIFIED', 'REJECTED'].includes(t.status));
+      const done = tasks.length > 0 && tasks.every((t) => ['VERIFIED', 'INTERRUPTED', 'REJECTED'].includes(t.status));
       if (done) {
```

---

## 八、 方案三：跳板脚本与关键原语交接方案讨论

### 8.1 问题根因回顾与断链图解

核查 [E292-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E292-bash.log) 原文可知，**主控打通 `euid=104` 时，`/tmp/sh_final.py` 的完整 Python 源码、目标机落地路径以及 `euid=104(root)` 回显都已经 100% 存入 `E292`**。`T10` 与 `T11` 之所以完全未复用而另起炉灶重写 `/tmp/do_t11.py`（[E342-bash.log](../../runs/20261116-184303-2rdl-aegis/evidence/E342-bash.log)），是因为三处断链叠加：
1. `T10` 的 `guidance` 只写了抽象表述“使用既有 msg_root 溢出原语”，**未写脚本路径 `/tmp/sh_final.py` 与编号 `E292`**；
2. `T10` 的 `dependsOn` 为 `[]`，[workflow.mjs](../../plugins/aegis-orchestrator/workflow.mjs#L86-L95) 未给它注入任何上游 `E#` 清单；
3. 主控自跑的 `E292` 因缺省回退（[index.mjs](../../plugins/aegis-orchestrator/index.mjs#L414-L415)）被藏进了旧任务 `T1` 名下，在黑板上极不显眼。

```mermaid
flowchart LR
    LeadRun["主控自跑 E292 产出 /tmp/sh_final.py"] --> T1Sink["回退归属挂入 taskId=T1 与 role=worker (污染 T1)"]
    LeadPlan["主控派发 T10: guidance 仅写复用 msg_root 原语"] --> NoDep["dependsOn 为空数组, 未关联 E292"]
    T1Sink --> NoInline["workflow.mjs 首帧未注入 E292 与脚本路径"]
    NoDep --> NoInline
    NoInline --> T10Fail["T10 偏离目标重推 msg_root 撞 4096 截断"]
    T10Fail --> FakeDone["系统误判 T10 为 VERIFIED 并解锁 T11"]
    FakeDone --> T11Dup["T11 重写 /tmp/do_t11.py 并在 E342 撞 9333 端口冲突"]
```

### 8.2 设计选型对比：是否新增独立“脚本”证据类型（`S#`）？

| 评估维度 | 方案 A：新增 `scripts` 表（`S#`）与专用登记工具 | 方案 B（推荐）：复用 `E#` 载体 + 主控原语自动挂载 + Prompt 显式路径契约 |
| :--- | :--- | :--- |
| **实现方式** | 在 `graph.db` 新建表并配 `aegis_record_script` 工具，由主控/工兵写完脚本后主动登记编号、路径与正文 | 不增新表、不增工具：(1) Prompt 强制交接时写明 `[E#] + 绝对路径`；(2) `workflow.mjs` 三路汇集 `dependsOn + guidance 引用 E# + LEAD 近期实证`；(3) 主控自跑命令独立记为 `role='lead', taskId='LEAD'` 并在黑板与 `aegis_read_evidence` 中一等公民化 |
| **数据冗余度** | **高（同一份代码存两遍）**：任何通过 `bash` 写入并执行过的脚本，源码与路径原本就已完整保存在 `exchanges` (`E#`) 中（`E292` 即含完整 `cat > /tmp/sh_final.py`） | **零冗余**：`E#` 天然把“脚本源码 + 写入路径 + 运行成功回显”绑定在一起，避免未验证的草稿脚本混入 |
| **额外轮次与漏调风险** | **高**：每次写脚本都要多调一次工具登记；主控/工兵一旦漏调（尤其超时或急切推进时），`S#` 依然为空，无法解决忘交接问题 | **零额外工具轮次**：`post-execute` 自动落为 `E#`，即便主控在 `guidance` 漏写 `E292`，`LEAD` 近期实证也会确定性自动注入下游工兵 |
| **对多形态原语的覆盖** | **偏窄**：实战中的关键资产不只是 `.py/.sh` 脚本，还包括本地生成的私钥路径（`/tmp/t2_anansi_key`）、静态分析定位的文件、单行交互命令 | **统一覆盖**：所有脚本、私钥落地过程与载荷均天然对应一条已验证 `[E#]`，按编号查 `aegis_read_evidence` 即可拿到完整原文 |

### 8.3 推荐落地设计与改造后时序闭环

1. **改造后三路 `E#` 原语自动挂载与主从交接时序图**：

```mermaid
sequenceDiagram
    participant Lead as 主控 Lead
    participant Hook as post-execute 存证钩子
    participant DB as graph.db 与 blackboard.md
    participant Sched as workflow.mjs 调度器
    participant Worker as 工兵 Worker

    Lead->>Hook: 执行 bash 写入 /tmp/sh_final.py 并跑通提权
    Hook->>DB: mappedTask 为空且归属主控, 记为 role=lead, taskId=LEAD (E292)
    DB-->>DB: compileBlackboardMarkdown 自动渲染 [LEAD] 主控实证行
    Lead->>Sched: 调用 aegis_plan_tasks 派发 T10 (可选写明 E292 与路径)
    Sched->>DB: 三路自动汇集: 1 dependsOn 上游 + 2 guidance E# 引用 + 3 LEAD 近期实证
    Sched->>Worker: 首帧注入 Prompt 含 "[E292] (主控原语 / bash): /tmp/sh_final.py..."
    Worker->>DB: 调用 aegis_read_evidence({ id: "E292" }) 或 id: "LEAD" 直取完整源码与路径
    Worker->>Worker: 直接复用 /tmp/sh_final.py 推进任务, 零重写不撞端口
```

2. **逻辑自检发现的两处必补断点**：
   - **修复工兵测试桩/无 `header` 会话被误判为 `LEAD`（归属优先级倒置）**：原稿 `isRootLead = !exec.agent?.session?.header?.parentSession` 在 `exec.agent.session` 未附带 `header`（如无头 mock 或测试桩）时会误判为 `true`，把原本已映射到 `T1` 的工兵实证错写为 `LEAD`。正确顺序应**先查 `runtime.agentTasks.get(agentId)` 与 `runtime.agentRoles.get(agentId)`**，仅当 `!mappedTask` 且（`runtime.leadAgent?.id === agentId` 或显式存在无 `parentSession` 的 `session.header`）时才归为 `LEAD`；
   - **消除 `LEAD` 实证“双隐身”闭环缺口**：把主控 `E292` 移出 `T1` 并挂为 `taskId='LEAD'` 后，若只靠正则扫描 `guidance` 里的 `\bE\d+\b`，主控一旦像 `2rdl` 派发 `T10` 时那样漏写 `"E292"` 字面编号，且 `blackboard.md` 只遍历 `tasks` 表、`aegis_read_evidence` 只认 `/^T\d+$/`，`E292` 反而会在黑板、首帧上下文和工具查询中彻底隐身。必须同步打通三端：(a) `workflow.mjs` 自动将 `LEAD` 最近 16 条实证并入 `upstreamEvidenceItems`（先扫 `dependsOn` 与 `guidanceRefs`，再补 `LEAD` 近期实证，保证显式引用优先、漏写也兜底）；(b) `db.mjs` 在 `blackboard.md` 拓扑区渲染 `[LEAD]` 汇总行；(c) `handlers.mjs` 支持 `aegis_read_evidence({ id: "LEAD" })` 分页直查。

3. **代码级 Diff（三点联动修改彻底打通）**：

```diff
--- a/plugins/aegis-orchestrator/index.mjs
+++ b/plugins/aegis-orchestrator/index.mjs
@@ -411,8 +411,13 @@ function installAutoEvidenceCapture(ctx, runtime) {
 
     // 解析当前调用的所属智能体与对应任务 ID
     const agentId = exec.agent?.id;
-    const role = (agentId && runtime.agentRoles?.get(agentId)) || 'worker';
-    const taskId = (agentId && runtime.agentTasks?.get(agentId)) || 'T1';
+    const mappedTask = agentId && runtime.agentTasks?.get(agentId);
+    const mappedRole = agentId && runtime.agentRoles?.get(agentId);
+    const isRootLead = !mappedTask && (
+      (agentId && runtime.leadAgent?.id === agentId) ||
+      (exec.agent?.session?.header !== undefined && !exec.agent.session.header?.parentSession)
+    );
+    const role = isRootLead ? 'lead' : (mappedRole || 'worker');
+    const taskId = isRootLead ? 'LEAD' : (mappedTask || 'T1');
     const command = String(exec.arguments?.command || '').trim();
```

```diff
--- a/plugins/aegis-orchestrator/workflow.mjs
+++ b/plugins/aegis-orchestrator/workflow.mjs
@@ -81,18 +81,30 @@ export function createRuntimeActions(ctx, runtime, { AEGIS_ROOT }) {
       const bbPath = path.join(store.runDir, 'blackboard.md');
       const blackboardContent = fs.existsSync(bbPath) ? fs.readFileSync(bbPath, 'utf8') : '';
 
-      // 提取前置任务已落盘的 E# 证据资产，明确告知工兵上游产物位置
+      // 三路汇集前置/引用/主控 E# 原语（dep 输出 + guidance 点名 E# + LEAD 近期实证），防止脚本交接断链
       const upstreamEvidenceItems = [];
+      const seenRefEids = new Set();
+      const pushRefEvidence = (eid, sourceTag) => {
+        if (!eid || seenRefEids.has(eid)) return;
+        const ev = store.getEvidence(eid);
+        if (!ev) return;
+        seenRefEids.add(eid);
+        const cmdSnippet = ev.metadata?.command ? ev.metadata.command.replace(/\s+/g, ' ').slice(0, 220) : (ev.summary || ev.tool);
+        upstreamEvidenceItems.push(`- [${eid}] (${sourceTag} / ${ev.tool}): ${cmdSnippet}`);
+      };
       for (const depId of (taskDef.dependsOn || [])) {
         const depTask = store.getTask(depId);
-        const evIds = depTask?.outputEvidenceIds || [];
-        for (const eid of evIds) {
-          const ev = store.getEvidence(eid);
-          if (ev) {
-            upstreamEvidenceItems.push(`- [${eid}] (${depId} / ${ev.tool}): ${ev.summary || ev.tool}`);
-          }
+        for (const eid of (depTask?.outputEvidenceIds || [])) {
+          pushRefEvidence(eid, depId);
         }
       }
+      const guidanceRefs = `${taskDef.guidance || ''}\n${extraGuidance || ''}`.match(/\bE\d+\b/gi) || [];
+      for (const rawRef of guidanceRefs) {
+        pushRefEvidence(rawRef.toUpperCase(), '指引引用脚本/原语');
+      }
+      for (const leadEx of (store.graphDB?.getExchanges?.('LEAD') || []).slice(-16)) {
+        pushRefEvidence(leadEx.id, '主控实证 LEAD');
+      }
 
       // 提取黑板凭据池中已沉淀的有效密钥/Token
       const creds = store.graphDB?.getCredentials?.() || [];
@@ -124,7 +136,7 @@ export function createRuntimeActions(ctx, runtime, { AEGIS_ROOT }) {
 
       if (upstreamEvidenceItems.length > 0) {
         promptSections.push(
-          '## 前置依赖任务已核验实证 (Upstream Evidence IDs):',
-          '前置任务已产出以下实证编号；如需查看原始输出，请直接调用 aegis_read_evidence 按编号（如 id: "E1"）读取：',
+          '## 前置已核验实证与可复用脚本原语 (Upstream & Referenced Evidence IDs):',
+          '以下编号含已验证脚本源码与落盘路径；直接复用时请调用 aegis_read_evidence({ id: "E#" }) 读取完整源码与路径，严禁重头重写：',
           ...upstreamEvidenceItems,
           ''
         );
```

```diff
--- a/src/state/db.mjs
+++ b/src/state/db.mjs
@@ -994,9 +994,14 @@ export class AegisGraphDB {
       }
     }
 
+    const leadExchanges = this.getExchanges('LEAD');
     lines.push('');
     lines.push('## 3. 任务拓扑与因果依赖 (Exploration Graph DAG)');
-    if (tasksWithDeps.length === 0) {
+    if (leadExchanges.length > 0) {
+      const leadIds = leadExchanges.map((ex) => ex.id);
+      lines.push(`- **[LEAD]** (lead) 主控自跑先期/中场直采实证 —— 共 ${leadIds.length} 条 (${leadIds.slice(-8).map((id) => `[${id}]`).join(', ')}${leadIds.length > 8 ? ' ...可用 aegis_read_evidence({ id: "LEAD" }) 翻页' : ''})`);
+    }
+    if (tasksWithDeps.length === 0 && leadExchanges.length === 0) {
       lines.push('*当前暂无已登记任务*');
     } else {
```

```diff
--- a/plugins/aegis-orchestrator/tools/handlers.mjs
+++ b/plugins/aegis-orchestrator/tools/handlers.mjs
@@ -452,6 +452,25 @@ export function createToolHandlers(runtime, { AEGIS_ROOT } = {}) {
         return item ? { ok: true, item } : { ok: false, error: `未找到记录 ${rawId}` };
       }
 
+      if (rawId === 'LEAD') {
+        const items = (store.graphDB?.getExchanges?.('LEAD') || []).map((ex) => {
+          const cmd = ex.command ? ex.command.replace(/\s+/g, ' ').slice(0, 100) : (ex.summary || '');
+          return { id: ex.id, tool: ex.tool || 'bash', bytes: ex.byte_size || 0, summary: cmd };
+        });
+        const page = paginateItems(items, args.offset, args.limit, query);
+        return {
+          ok: true,
+          id: 'LEAD',
+          title: '主控 (Lead) 自跑直采实证',
+          status: 'LEAD',
+          stopReason: null,
+          summary: `共收录主控自跑实证 ${page.total} 条`,
+          evidenceCount: page.total,
+          truncated: page.truncated,
+          evidence: page.items,
+        };
+      }
+
       if (/^T\d+$/.test(rawId)) {
```

4. **Prompt 显式原语与脚本路径交接契约（[lead.md](../../plugins/aegis-orchestrator/prompts/lead.md#L50-L54) & [worker.md](../../plugins/aegis-orchestrator/prompts/roles/worker.md#L32-L38)）**：

```diff
--- a/plugins/aegis-orchestrator/prompts/lead.md
+++ b/plugins/aegis-orchestrator/prompts/lead.md
@@ -51,6 +51,7 @@
 - **开局立足前沿**：只派发当前能明确摸得着的无依赖任务（如端口识别、主页响应、敏感声明等平行的初始探索面），严禁在未拿到实际响应前凭空预设不存在的深层利用链。
 - **见招拆招**：等工兵交回实证 `[E#]`，黑板更新出新资产（如发现 `/v/` 目录或某个图片），再调用 `aegis_plan_tasks` 动态追加后续针对性攻坚任务。
 - **串行依赖**：下游如果依赖上游产物（如需要解密上游下载的文件），必须在 `dependsOn` 中显式指定前置 `taskId`。
+- **跳板原语与脚本路径显式点名**：下游需要复用前置利用脚本、已打通通道或落盘私钥时，**严禁仅写“复用既有原语”**，必须在 `guidance` 中同时写出**实证编号 `[E#]` 与绝对路径**（如“直接复用 E292 在目标机已落地的 `/tmp/sh_final.py`”），系统会自动向工兵挂载该 `E#` 原语。
```

```diff
--- a/plugins/aegis-orchestrator/prompts/roles/worker.md
+++ b/plugins/aegis-orchestrator/prompts/roles/worker.md
@@ -34,5 +34,6 @@
    - **退出必须调用 `aegis_stop_task`**（严禁只在普通文本里说任务完成）；
    - **停机状态规范**：意图探透且结论确凿时传 `status: "COMPLETED"`；若中途超时或遇到障碍被中断，传 `status: "INTERRUPTED"` 封存现场，**严禁在 INTERRUPTED 时凭猜测妄断“该资产不可利用”**；
    - **必填 `evidenceId`**：填入支撑你事实的核心实证编号（如 `E2`），并在 `explanation` 中简述该事实；
+   - **跳板脚本/产物路径必填**：若本次在本地或目标机生成了可复用的提权脚本、私钥或临时监听器，必须在 `summary` 中写明其完整文件路径（如 `/tmp/sh_final.py`）供下游直接调用；
    - **确认出漏洞必填 Finding**：若复现或验证出漏洞，调用时必须填入 `findingTitle`（一句话说明在哪个端点发现了什么漏洞）、`severity`（CRITICAL/HIGH/MEDIUM/LOW）及 `reproductionCommand`（确定性复现命令）。纯探测或无漏洞时留空即可。
```


