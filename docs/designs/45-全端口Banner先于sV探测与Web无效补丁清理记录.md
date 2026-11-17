# 45 - 全端口 Banner 先于 `-sV` 探测与 Web 无效补丁清理记录

> **日期**：2026-11-17  
> **触发原因**：实盘演练（`runs/20261117-182922-n1gh-aegis`）暴露两类问题：① 开放端口先跑 `nmap -sV` 后跑 `nc`，导致脆弱服务断连并错失首包 Banner；② `config/harness/web.patch.yml` 中顶层 `agent-instructions` 屏蔽配置因 DSH 预设嵌套结构而实际失效。

---

## 一、 问题与实证定位

### 1. 全端口开局顺序漏洞：`-sV` 跑在 `nc` 之前
- **现场记录**（`runs/20261117-182922-n1gh-aegis/evidence/`）：
  - `E1`（`18:29:24`）：`nmap -Pn -sT --top-ports 100 -T4 -n 192.168.98.131` 测得 `9999/tcp open abyss`、`10000/tcp open`。
  - `E2`（`18:29:32 ~ 18:30:10`）：Lead 将 `nmap -Pn -sV -p9999,10000 --script-timeout 30s` 写在 `nc -vn -w 3 192.168.98.131 9999` **前面**执行；`nmap -sV` 耗时 `38.23s` 结束时报告 `9999/tcp closed`，紧跟其后的 `nc` 返回 `Connection refused`，导致既未拿到 `9999` 原始 Banner，后续 `T3` 五轮复测也被判为假阳性。
- **根因**：
  1. [skills/recon/SKILL.md](../../skills/recon/SKILL.md) 原将 `2. 服务深度枚举 (-sV)` 排在 `3. 自定义 TCP/UDP 服务探测 (nc)` 之前；
  2. [lead.md](../../plugins/aegis-orchestrator/prompts/lead.md) 仅软性提示“未知端口优先 `nc -vn -w 2`”且仅点名禁用沉重 `-sC`，未覆盖**所有开放 TCP 端口**（低位端口同样可能是脆弱单线程/非标服务），也未明令禁止未取回显前跑 `nmap -sV` 或把 `nc` 拼在 `nmap -sV` 之后。

### 2. `T1` 巨型 `ffuf` 阻塞全图问题与“心法 / 技法”分层归因
- 同一轮中 `T1` 将 43,007 词的 `raft-small-words.txt` 叠加 `-e .jpg,.php,.txt,.cgi`（共 215,035 次 HTTP 请求，`-t 10`，`timeoutMs: 280000`）打在单线程 Python 2.7 `SimpleHTTPServer 0.6` 上，且 `T2`（已下载到 `/tmp/recon10000/infographic.jpg` 的图片隐写分析）与 `T4` 均挂载了 `dependsOn: T1`，导致全图长时间等待、前端主会话显示 `Completed` 后看似静默。
- **根因拆分**：
  1. **编排心法层（归属 `lead.md`）**：把由回显直接指明的已知资源抓取分析，通过 `dependsOn` 串联挂在长耗时盲爆之后；同时缺少“禁大词表叠加多层参数放大”的成本约束意识。
  2. **工具技法层（归属 `skills/recon/`）**：`recon/SKILL.md` 原文写着“严禁加多 `-e` 后缀放大 7 倍 … 优先用 `raft-small-words.txt`”，表述含糊，导致 Lead 误以为仅挂 4 个扩展名不算违规，实质将 4.3 万词放大 5 倍至 21.5 万次请求。

### 3. `web.patch.yml` 顶层 `agent-instructions` 无效配置实证
- 通过 `DSH_HOME=/tmp/dsh-check node node_modules/@deepseek-ai/dsh/lib/bin.js --profile web --patch config/harness/web.patch.yml --dump-config` 与 [@deepseek-ai/cordis-plugin-include](../../node_modules/@deepseek-ai/cordis-plugin-include/src/index.ts) 源码核实：
  - **Web 模式**：上游 `@deepseek-ai/dsh-web-app/cordis.patch.yml`（#L549-L550）已禁用顶层 `agent-instructions`（`disabled: true`），真正生效的实例嵌套挂载在 `preset-standard` / `preset-ptc` / `preset-cordis` 的 `config.plugins` 内，且 Cordis Patch 为整字段替换、不穿透 `config.plugins` 数组。若在 `web.patch.yml` 彻底摘除需整块复制百余行上游预设清单。
  - **Headless 模式**：`dsh-headless` 直接继承 `@deepseek-ai/dsh-base` 顶层挂载的 `agent-instructions`，因此 [headless.patch.yml](../../config/harness/headless.patch.yml) 的顶层配置确实生效。
- **决策（按方案 B 维持极简）**：保留 [AGENTS.md](../../AGENTS.md) 顶部「防误读提示」隔离运行时智能体，清理 `web.patch.yml` 中实际无效的顶层 `agent-instructions` 块，避免制造“已屏蔽”的假象并消除百余行上游配置冗余。

### 4. 靶场记忆先验偏见与复合任务“大包干”退化
- **现场实证（`runs/20261117-182922-n1gh-aegis`）**：
  1. **题目记忆导致入口误判**：Lead 识别到 `BRAINPAN 2.0` Banner 后，调取对经典 VulnHub Brainpan 1 靶机的外部 Writeup 记忆，在 reasoning 中判定“原题中 guest 登录框为不可利用诱饵（decoy）”，导致其在未进行零成本交互前便一票否决登录面，钻入无二进制条件下的黑盒 EIP 猜解死胡同；
  2. **任务编排退化为多阶段大包干**：在 `T16` 中把“溢出真伪判别 + 受控试打 + 3000 次盲扫”三阶段串写进单个 `guidance`；在 `T17` 中把“`-p-` 全端口扫描 + 多端口三点制 `nc` 复核 + 差异比对 + 新端口指纹”打包进单任务，破坏了单意图隔离，将本可由多个 `READY` 工兵并发完成的高效流水线退化为单工兵长耗时串行脚本。
- **根因与治理**：
  1. 明确点名“同名靶场/题目记忆”：经验只用于丰富假设候选，严禁在未测前直接给可见入口判死刑；
  2. 严禁把“未知清单发现”与“逐个深度探测”合写进单任务：必须轻量任务先取回清单，再扇出多个独立平行的 `READY` 任务并发攻坚。

---

## 二、 具体改动清单

| 文件 | 改动摘要 |
|---|---|
| [plugins/aegis-orchestrator/prompts/lead.md](../../plugins/aegis-orchestrator/prompts/lead.md) | 保持 35 行。① 在「先期探活」与「跨阶段强禁令」明确：**所有**新发现开放 TCP 端口（无论高低位）必须**先单独执行 `nc -vn -w 2 <IP> <PORT> < /dev/null`**（已知 HTTP 可用 `curl -sI -m 5`）抓原样 Banner，未取得原始回显前严禁对其跑 `nmap -sV`（更禁把 `nc` 拼在 `nmap -sV` 之后）；② 在「认知心法」明确**实测回显高于记忆预设**：禁止凭同名靶场/题目记忆将可见入口预判为“假诱饵”而跳过低成本试探；③ 在「单意图拆解」确立**防大包干铁律**：严禁把“扫描发现未知清单”与“逐个深度探测/指纹”合写进单任务，必须先取回清单再扇出多个独立 `READY` 任务并发攻坚。 |
| [skills/recon/SKILL.md](../../skills/recon/SKILL.md) | 保持 39 行。① Step 1 明确不开 `-sV`/`-sC`；原 Step 2 与 Step 3 **顺序对调**：新 Step 2 面向**所有新发现开放 TCP 端口**强制先 `nc -vn -w 2` 无扰动抓首包回显，新 Step 3 仅在留存回显后按需补 `-sV`；② 收紧 `ffuf` 互斥规则：**用 `raft-small-words.txt`（4.3 万词）时严禁再叠 `-e` 扩展名**，确需 `-e` 探测少量后缀只配 `common.txt` 级小字典。 |
| [skills/recon/references/playbooks.md](../../skills/recon/references/playbooks.md) | 对齐 `Nmap` Pass 1/Pass 2 注释与 `Service Fingerprinting` 适用范围（覆盖所有新开放 TCP 端口，先 `nc -vn -w 2 <TARGET_IP> <PORT> < /dev/null` 再按需 `-sV`）；并在 `FFUF` 注意事项同步写明 `raft-small-words.txt` 与 `-e` 扩展名严格互斥。 |
| [config/harness/web.patch.yml](../../config/harness/web.patch.yml) | 移除末尾无效的顶层 `agent-instructions` 配置块；`headless.patch.yml` 保持不变；`AGENTS.md` 保留顶部防误读提示。 |
| [plugins/aegis-orchestrator/prompts/roles/worker.md](../../plugins/aegis-orchestrator/prompts/roles/worker.md) | 第 5 条补充轻量引导：反复微调 `/tmp/` 下的长脚本（如 exploit）优先用 `write`/`edit` 局部修改后再由 `bash` 执行，一次性短探测脚本保持直接用 `bash`。 |

---

## 三、 回归验证

- **DSH 配置合成验证**（`--profile web --patch config/harness/web.patch.yml --dump-config`）：顶层 `agent-instructions` 维持上游 `disabled: true`，无失效覆写残留；`preset-standard` / `preset-ptc` / `preset-cordis` 保持上游原状。
- **全量自动化测试**（`timeout 30 npm test`）：**37/37** 项全绿（`fail 0`, `skipped 0`）。

