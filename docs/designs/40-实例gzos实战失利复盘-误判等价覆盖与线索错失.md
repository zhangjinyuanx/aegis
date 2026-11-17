# 40. 实例 `20261117-150946-gzos-aegis` 未拿到 Flag 深度复盘与改进方案

> **复盘对象**：`runs/20261117-150946-gzos-aegis`（模型：`deepseek/deepseek-flash (thinking: low)`，耗时 `727s`，188 次模型调用，16 个任务 `T1..T16`，113 条实证 `E1..E113`，终态 `COMPLETED`，仅报出 2 个目录索引信息泄露 `F1/F2`，凭据池为空，未进入 `/Matrix/`、7331、6464 SSH 与提权链）。  
> **对照基准**：[MATRIX-3 原始题解](../labs/teacher/MATRIX-3-原始题解.txt)。

---

## 1. 断点对照：实际路径 vs 智能体执行轨迹

| 题解关键步骤 | 实例 `gzos-aegis` 实际行为 | 断链原因与对应证据 |
| :--- | :--- | :--- |
| ① 全端口发现 `80`, `6464`, `7331` | ✅ 成功发现并识别 3 个端口指纹 | `T3` `[E10]`、`T5` `[E19]`、`T6` `[E22]` |
| ② 80 端口识别线索并进入 `/Matrix/` | ❌ **彻底错过**（`T2` 超时、`T7` 误判“根仅 `index.html`”、全军死磕图片隐写） | `T2` `[E4/E53/E78]`、`T7` `[E26/E48]`、`T8/T9/T14/T15` |
| ③ `/Matrix/n/e/o/6/4/secret.gz` 取 Hash 破 `admin:passwd` | ❌ 未触发 | 前置 `/Matrix/` 缺失 |
| ④ 登录 `7331` Basic Auth → `robots.txt` → `/data/` ELF | ⚠️ 盲爆 `7,026` 次全部 401 后主动停手（`rockyou` 仅试前 1000 行，`passwd` 在第 67,858 行） | `T10` `[E23]`、`T13` `[E77]`、`T16` `[E112]` |
| ⑤ `r2`/UTF-16LE → `6464` SSH → `sudo cp` → `oracle` root | ❌ 未触发 | 凭据池为空（`blackboard.md#L12`） |

---

## 2. 为什么没拿到 Flag：四大真实根因（附实证）

### 根因 1（最致命）：`T7` 把“根目录返回 `index.html`”误判为“根仅 `index.html`”，Lead 据此宣告“等价覆盖 `T2`”并封死入口
- **物理事实**：Python `SimpleHTTPServer` 只要当前目录存在 `index.html`，`GET /` 就只会渲染网页 HTML，**不会返回同级子目录列表**（只有没有 `index.html` 的 `/assets/` 才返回 `Directory listing`）。
- **误判链条**：
  1. `T7` 在 [`E26-bash.log`](../../runs/20261117-150946-gzos-aegis/evidence/E26-bash.log#L4-L15) 访问 `/` 拿到 `index.html` 后，错把“没看到目录列表”归纳为 **“根仅 `index.html`”**（`blackboard.md#L22`、`report.md#L53`）；
  2. `T2` 因超时中断变成 `UNVERIFIED`（[`R13`](../../runs/20261117-150946-gzos-aegis/result.json#L87-L98)）；
  3. **Lead 在 [`report.md#L55`](../../runs/20261117-150946-gzos-aegis/report.md#L55) 做出错误裁决**：“`T2 字典枚举以 UNVERIFIED 中断封存（E53/E78），但该方向已被更权威的目录索引清单等价覆盖，不构成信息缺口`”。
- **后果**：既违背了 `lead.md §1.2`「`UNVERIFIED` 不等于证伪」纪律，也没有新建 `T2B` 重试根目录字典，唯一主入口 `/Matrix/` 被当成“已不存在”直接放弃。

### 根因 2（最耗预算）：页面与图片命名线索未转为目录试探，全军把 48.7% 的实证沉没在“PNG 隐写/二维码”死胡同
- **明确线索就在首页**：[`E7-bash.log`](../../runs/20261117-150946-gzos-aegis/evidence/E7-bash.log#L68-L95) 首页源码直接出现 `<title>Welcome in Matrix</title>`、`<div class="header__left"><span>Welcome in Matrix</span>` 以及 `<img src="assets/img/Matrix_can-show-you-the-door.png"/ width="15">`（题解中就是凭此命名猜测 `/Matrix/` 目录）。
- **严重错配**：
  - `T8`（`E25`）、`T9`（27 条实证）、`T14`（17 条实证）、`T15`（10 条实证）**连续 4 个任务、累计 55/113 条实证（占全案 48.7%）**全部耗在同一张 481KB 透明 PNG 上，穷尽了 CRC/IDAT/`zsteg`/130+ 二维码预处理变体与 ASCII 轮廓像素统计；
  - 尽管 `T9` 已通过严谨结构校验确证图片完全干净，Lead 仍继续追派 `T14`、`T15` 死磕图片，却**自始至终没有派任何任务把页面标题或 `Matrix_can-show-you-the-door.png` 文件名中的词根（`Matrix`、`WhiteRabbit`、`door` 等）当成 Web 路径试探一次**。

### 根因 3：`T2` 字典与并发失控撞上 6 分钟软超时，且当年未装 `seclists`
1. **并发打慢单线程靶机**：`ffuf` 默认 `-t 40`，`T2` 无视 `recon` 手册 `-t 10` 限制直接开 `-t 40` 打单线程 Python 2.7 `SimpleHTTPServer`，4,614 词的 `dirb/common.txt` 从 `E4(15:10:04)` 到 `E53(15:12:07)` 跑了约 2 分钟。
2. **违背“一次枚举立即结项”边界**：`T2` 跑完 `common.txt` 觉得只命中 `/assets` 与 `/index.html` 太少，擅自追加 6 后缀（`32,298` 请求，[`E78`](../../runs/20261117-150946-gzos-aegis/evidence/E78-bash.log) 耗至 `15:14:39`），紧接着又去开 **87,664 行**的 `dirbuster/directory-list-2.3-small.txt`（[`E80`](../../runs/20261117-150946-gzos-aegis/evidence/E80-bash.log)），结果撞上 `TASK_SOFT_TIMEOUT_MS = 360000`（6 分钟）被强行中断。
3. **大小写与环境因素**：`dirb/common.txt` 仅有全小写 `matrix`（访问 `/matrix` 返回 `404`）；首字母大写的 `Matrix` 在 `seclists/Discovery/Web-Content/raft-small-words.txt`（43,007 行，第 28,641 行）中，但本轮演练时主机尚未安装 `seclists`（[`E4`](../../runs/20261117-150946-gzos-aegis/evidence/E4-bash.log) 报错缺失；目前已补齐）。

### 根因 4：任务目标描述偏窄，拿到低危信息泄露后过早自我收敛
- `result.json` 中输入任务仅写了“重点为隐藏内容发现、敏感文件获取与纵深利用，最终输出可验证的漏洞实证”，未明确以获取系统权限 / flag 为闭环终点；
- Lead 抓到 `F1/F2`（目录索引泄露）并在 `7331` 小规模字典（`rockyou` 前 1000 行）失败后，在明明还有两扇未突破的高价值入口（`7331` HTTP Basic 与 `6464` OpenSSH）且根目录从未完整枚举的情况下，第 727 秒即自我判定“攻击面收敛”并结项。

---

## 3. 通用改进建议（合并前期 3 点，保持最小改动与绝对通用性）

1. **[`skills/recon/references/playbooks.md`](../../skills/recon/references/playbooks.md)**：
   - `ffuf` 命令固定加 `-t 10`，明确警示默认 `-t 40` 会拖死轻量单线程服务；若单字典扫描预计超过 2 分钟直接给 `bash` 传够 `timeoutMs` 一次跑完，不用过小的 `-maxtime` 腰斩扫描诱发重跑；补充提示**大小写敏感服务器可用已安装的 `raft-small-words.txt` 一次跑完**，禁止在单任务内擅自加多 `-e` 后缀放大 7 倍请求或切 8 万行 `dirbuster` 大字典死等。
   - **明确 `SimpleHTTP` / 默认首页陷阱**：存在 `index.html` 的目录返回 200 HTML **不等于没有兄弟目录**，绝不可把 `GET /` 当成“全目录索引”。
2. **[`plugins/aegis-orchestrator/prompts/roles/worker.md`](../../plugins/aegis-orchestrator/prompts/roles/worker.md)**：
   - 将“探查下载拿到即退”泛化收紧为通用限额纪律（**限额探查结果少即合法终点 / Bounded Search, Zero Escalation**）：所有有范围或规模边界的任务（目录字典、口令限额、端口/服务枚举、文件隐写初筛等），只按指引或手册既定规模执行一次；**“结果少 / 全部 401 / 未发现载荷”本身即合法终点**，严禁因不甘心结果少而擅自升级超大字典、放大并发或后缀倍率、跑上百组变体脚本，或对同一输入加时间从头重跑。
3. **[`plugins/aegis-orchestrator/prompts/lead.md`](../../plugins/aegis-orchestrator/prompts/lead.md)**：
   - **禁止用静态首页或 `/assets/` 索引去“等价覆盖”未完成（`UNVERIFIED`）的根目录枚举**；只要 `T2` 未完成，必须重派收敛后的 `T2B`。
   - **站点语义与命名线索路径化（Site-Derived Path Clues）**：不要写成“如果是靶场才注意”，而应作为通用侦察规律写入——HTML 标题、注释、特殊语义句子及非模板静态文件名（如带语义前缀或提示性长命名）往往是开发者/出题人留下的路径或口令词根（对应业界 `CeWL` 从站点提取定制字典的思路）；除排查隐写外，**必须将其拆词与大小写保留变体并行转化为 Web 路径试探**；若首轮物理/结构校验已证明图片无隐写，**严禁继续追加 `T14`/`T15` 类多轮像素/二维码盲研**。

---

## 4. 补记：续跑实例 `20261117-153750-7ef0-aegis` 暴露的「工具被裁 + 超时重跑 + `sleep` 轮询」机制缺陷

在随后跑通的实例 `20261117-153750-7ef0-aegis` 中，前述改造已显著抑制住图片死循环（`T4` 验证完 PNG 干净即收敛），但又同时暴露出一组更底层的底座衔接 Bug：

### 现象与直接实证
1. **带时间上限腰斩 → 不甘心加时间重跑两遍**：`T6` 收到带 6 个扩展名的 `ffuf` 指引（32,298 请求）后，先跑 `-maxtime 120` 截断（[`E52`](../../runs/20261117-153750-7ef0-aegis/evidence/E52-bash.log)），再跑无扩展名 20s 结束（[`E60`](../../runs/20261117-153750-7ef0-aegis/evidence/E60-bash.log)），随后又调成 `-maxtime 260 -t 60` **从头重跑第 2 遍全量扩展名枚举**（[`E77`](../../runs/20261117-153750-7ef0-aegis/evidence/E77-bash.log)），总耗时反而翻倍到近 5 分钟。
2. **被转后台后“输出丢失” → `nohup &` + `sleep 55/60` 土法轮询**：`T13` 在 [`E88`](../../runs/20261117-153750-7ef0-aegis/evidence/E88-bash.log) 跑 5000 词 `hydra` 时撞上 DSH 默认前台超时（`dsh-bash-local` 默认 `timeoutMs = 120000`，上限 `maxTimeoutMs = 600000`），进程被 `dsh-tool-bash` 自动转后台并提示用 `job_output` 接管；但 Worker 返回找不到输出，只好用 `nohup ... > /tmp/hydra_trinity.log 2>&1 &`（[`E94`](../../runs/20261117-153750-7ef0-aegis/evidence/E94-bash.log)）加 **`sleep 60`**（[`E93`](../../runs/20261117-153750-7ef0-aegis/evidence/E93-bash.log)）与 **`sleep 55; tail -5`**（[`E96`](../../runs/20261117-153750-7ef0-aegis/evidence/E96-bash.log)）死等。

### 代码根因
- **[`plugins/aegis-orchestrator/roles.mjs`](../../plugins/aegis-orchestrator/roles.mjs#L27-L37)**：`COMMON_WORKER_TOOLS` 工具白名单把 DSH 原生自带的 **`job_output`、`job_list`、`job_kill`** 裁剪掉了！Worker 看不到后台 job 提示里要求的工具，只能认为“输出丢了”并重跑 + `sleep`。
- **[`plugins/aegis-orchestrator/index.mjs`](../../plugins/aegis-orchestrator/index.mjs#L296)**：自动存证拦截器 `TARGET_TOOLS` 原先只包含 `['bash', 'run_command']`，未纳入 `job_output`，即便读回后台输出也不会自动落盘 `[E#]`。

### 已落盘修复（四联动）
1. **[`roles.mjs`](../../plugins/aegis-orchestrator/roles.mjs#L27-L38)**：`COMMON_WORKER_TOOLS` 放行 `'job_output'`、`'job_list'`、`'job_kill'`。
2. **[`index.mjs`](../../plugins/aegis-orchestrator/index.mjs#L296-L348)**：`installAutoEvidenceCapture` 将 `'job_output'` 纳入 `TARGET_TOOLS`，确保通过 `job_output` 收回的后台输出同样自动生成 `[E#]` 实证。
3. **[`worker.md`](../../plugins/aegis-orchestrator/prompts/roles/worker.md#L10)**：明确长命令直接按需传 `bash.timeoutMs`（最高可至 `300000`）**一次跑完**；若被转入后台则用 `job_output(wait: true)` 续接，**严禁 `nohup &` + `sleep` 轮询，也严禁对同一输入加时间从头重跑**。
4. **[`skills/recon/references/playbooks.md`](../../skills/recon/references/playbooks.md#L70-L85)**：撤销会人为腰斩长扫描诱发重跑的 `-maxtime 60`，保留 `-t 10` 低并发并引导用合理 `timeoutMs` 跑完单字典。

