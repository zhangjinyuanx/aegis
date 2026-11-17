# 42. 心法/技法分层重构与 `skills` 触发字段设计实施报告

> **背景**：基于 DeepSeek 对 `gzos` / `7ef0` 两轮实战的反思建议，结合本仓库 [`lead.md`](../../plugins/aegis-orchestrator/prompts/lead.md)、[`worker.md`](../../plugins/aegis-orchestrator/prompts/roles/worker.md)、7 份 `skills/*/SKILL.md` 以及 DSH 原生技能加载源码（`@deepseek-ai/dsh-tool-skill` / `@deepseek-ai/dsh-skill-filesystem`）做事实核验，形成本实施报告。  
> **核心方针（`AGENTS.md §2.4`）**：**心法进 Prompt、技法与触发器进 Skills**；严格遵循“增一减一”，借调整 `skills` `description` 顺手裁掉 `lead.md` 中的手工技能重复索引，避免净膨胀。

---

## 1. 对 DeepSeek 反思的事实核验（先纠偏，再吸收）

| DeepSeek 原反思判断 | 仓库代码核验事实 | 处置结论 |
| :--- | :--- | :--- |
| ① 需在 `lead.md` 核心法则最前加入“线索优先·多假设·成本排序”心法，且必须写成可审计的动作（`≥3` 类候选 + 成本排序） | **准确有效**。目前 [`lead.md`](../../plugins/aegis-orchestrator/prompts/lead.md) 仅强调“见招拆招/单意图”，缺少“先多假设并行、后低成本优先验证”的认知纪律，导致 `gzos` 把“唯一线索”锁死在 PNG 隐写而 0 成本 `/Matrix` 从未试探。 | **采纳并精简写入 `lead.md` 核心法则区**。 |
| ② 将 `lead.md` 读技能的条件从“面对复杂攻坚面可主动调用”改成“命中触发语即必读” | **方向正确，但需限角色生效**：[`worker.md#L23-L25`](../../plugins/aegis-orchestrator/prompts/roles/worker.md#L23-L25) 明确保留“反通读纪律（工兵严禁把技能当待办清单）”。因此“命中即必读全文”**只用于主控 `lead.md`（规划与写 `guidance` 前）**，工兵继续按需查具体锚点。 | **采纳，并明确仅约束 Lead 规划阶段**。 |
| ③ DeepSeek 声称“`web-inspect` 里本来就有‘词根保留原大小写转 Web 路径试探’规则，skills 内容不用改只做上浮” | **事实幻觉纠偏**：全仓检索显示，该句目前写在 [`lead.md#L77`](../../plugins/aegis-orchestrator/prompts/lead.md#L77)，而 [`skills/web-inspect/SKILL.md`](../../skills/web-inspect/SKILL.md) 及 [`playbooks.md`](../../skills/web-inspect/references/playbooks.md) 中**根本没有这一条**！ | **必改**：把具体技法真正迁入 `skills/web-inspect` 并从 `lead.md` 剥离具体操作细节，彻底落实“心法归 Prompt / 技法归 Skills”。 |
| ④ 认为只需在 `skills` 里上浮正文即可，未考虑 DSH 如何渲染 `<available_skills>` | **关键底座盲区（见第 2 节实证）**：模型在不调 `skill` 工具前，唯一看得见的只有 `<available_skills>` 目录行。若触发语不在 `description` 里，Lead 根本扫不到命中信号。 | **补充设计**：按 DSH 源码约束重构全部 7 个 `SKILL.md` 的 `description` 字段与首屏结构。 |

---

## 2. `skills` 字段与结构设计改进（基于 DSH 源码实证）

### 2.1 DSH 运行时究竟解析和展示哪些 Frontmatter 字段？
核验 [`dsh-skill-filesystem/lib/index.js#L679-L704`](../../node_modules/@deepseek-ai/dsh-skill-filesystem/lib/index.js#L679-L704) 与 [`dsh-tool-skill/lib/index.js#L40-L47`](../../node_modules/@deepseek-ai/dsh-tool-skill/lib/index.js#L40-L47) 及 [`#L293-L295`](../../node_modules/@deepseek-ai/dsh-tool-skill/lib/index.js#L293-L295)：
1. **解析层**允许 `name`（必填 kebab-case）、`description`（必填非空字符串）、`whenToUse`（可选）、`disable-model-invocation` / `user-invocable`、`metadata`；
2. **渲染进系统目录 `<available_skills>` 时，仅输出一行**：
   ```text
   - `<name>`: <description>   （description 截断上限 DEFAULT_CATALOG_DESCRIPTION_MAX_LENGTH = 500 字符）
   ```
3. **关键结论**：**`whenToUse`、`metadata` 及任何自定义 YAML 键（如 `triggers:`）都不会被 `dsh-tool-skill` 渲染进每轮目录提示！** 因此，要把“触发扫描（命中即必读）”落到实处，**所有触发信号必须高密度内联进 `description` 字段本身（建议控制在 120–260 字，远离 500 字符上限）**。

### 2.2 Frontmatter `description` 统一字段规范
将全部 `skills/*/SKILL.md` 的 `description` 统一为三段式标准格式（纯中文/必要工具关键词，单行、无目标靶机特化词）：

```yaml
description: <核心能力域（1句）>。触发：<逗号分隔的明确观测信号/文件/状态码/命令触发语>（严禁依赖自定义 triggers 字段）。
```

**7 个 Skill 拟定 `description` 改造清单**：

| Skill | 现状问题 | 改造后 `description` 草案（可直接粘贴） |
| :--- | :--- | :--- |
| `recon` | 未写 `SimpleHTTP` 默认首页陷阱、大小写词典、401 重扫、非标端口触发信号 | `网络边界与 Web 端点侦察。触发：新目标 IP/域名发现开放端口、HTTP 服务枚举目录（含 index.html 屏蔽目录列表的静态站）、识别 401/403 获凭据后重扫、自定义 TCP Banner 探测。` |
| `web-inspect` | 未写静态标题/文件名词根探测、嵌套目录索引、RCE/范围拉取触发语 | `Web 线索推理、接口漏洞验证与静态资源挖掘。触发：首页 HTML/标题/注释/非模板文件名含语义词根需路径试探、多层静态目录索引、疑似 SQLi/IDOR/SSRF/路径穿越/命令注入、下载大文件挂起。` |
| `forensics-stego` | 未涵盖离线 Hash 破解与“图干净即止损”触发语 | `隐写分析、加密容器挂载与离线 Hash 破解。触发：遇到 PNG/JPG/MP4/WAV 可疑文件、提取出 MD5/SHA1/SHA256 哈希串、发现高熵未引用间隙或取得容器口令。` |
| `linux-privesc` | 缺中转用户 `sudo`、rbash、sshpass 与低权跃迁触发语 | `Linux 本地提权与跨用户横向枚举。触发：获取 SSH 凭据/Shell、受限 rbash 环境、sudo -l 存在 NOPASSWD（含 cp/可写脚本/中转用户）、SUID 二进制、内网仅 127.0.0.1 监听端口。` |
| `binary-bof` | 缺 UTF-16 宽字符 / 无源码 ELF 静态逆向触发语 | `二进制静态逆向与栈溢出调试。触发：从 Web/靶机下载未知 ELF/PE 可执行文件（需提取 ASCII/UTF-16 宽字符、r2/objdump 审计）、检查 checksec 或本地端口存在溢出崩溃点。` |
| `api-recon` | 缺少明确触发句（`触发：...`） | `前端 SPA 与 API 接口侦察。触发：Web 页面包含大型前端 JS Bundle、隐藏前端路由、GraphQL/REST 调用链或需要分析混淆前端请求参数。` |
| `log-review` | 缺少明确触发句（`触发：...`） | `基于证据黑板的入侵日志审计与流量重构。触发：任务明确指定审计主机/Web 日志目录（Nginx/Apache/Syslog）或排查攻击时间线与失陷凭据。` |

### 2.3 `SKILL.md` 正文结构规范（首屏“关键必做与防呆”上浮）
Lead 或 Worker 调 `skill({ name })` 后第一时间扫到正文顶部；将原本散落在 `references/playbooks.md` 深处、但“漏做必踩坑”的动作上浮为 `SKILL.md` 紧接标题后的 **`## 关键触发必做动作`**（限 3–5 条以内，保持整篇 `SKILL.md` 仍低于 65 行）：

- **`skills/web-inspect/SKILL.md`**：上浮 **① 站点词根路径化（正文标题/注释/非模板资源文件名拆词，必须保留原大小写 + 尝试尾 `/`）**；**② 常见动态漏洞只读最小化验证与大文件 Range 拉取**；并在 `references/playbooks.md` 正式补录 `#site-clues` 技法节（补全 DeepSeek 误以为已存在的真实缺口）。
- **`skills/recon/SKILL.md`**：上浮 **① 默认首页掩盖兄弟目录提示（`GET /` 返回 `index.html` ≠ 无兄弟目录）**；**② 轻量服务限并发 `-t 10`、不挂多 `-e` 倍增、大小写敏感直上 `raft-small-words.txt` 一次跑完**。
- **`skills/forensics-stego/SKILL.md`**：上浮 **① 首轮 CRC/IDAT/zsteg/zbar 无异常即止损退出（严禁追派上百变体像素/ASCII 分析）**；**② 离线哈希优先本地 `john`（`/usr/share/john/password.lst` → `/usr/share/wordlists/rockyou.txt`）**。
- **`skills/linux-privesc/SKILL.md`**：上浮 **① 优先 `sshpass` 直连；② 跨用户/UID 跃迁必重跑 `sudo -l -n` 与 SUID**。

---

## 3. Prompt 层精准改动文本（含“增一减一”瘦身对齐）

### 3.1 `plugins/aegis-orchestrator/prompts/lead.md`

1. **在 `## 核心法则` 最前插入【心法 + 技能触发纪律】**：
   ```markdown
   ### 0A. 【线索优先 · 多假设 · 成本排序（认知心法）】
   - 侦察产出的每个“命名对象”（文件名、路径、标题、注释、realm、banner、主机名、账户名）都是推理原料，优先级高于任何盲目字典枚举；
   - 对任一关键命名对象，派活或否定前先并行列出 `≥3` 类候选身份（数据载体 / 路径或资源名提示 / 凭据或入口提示），并标明验证成本；
   - 从最低成本候选先验证（一次 `curl`/一条 `grep`/一次原大小写路径试探）；零成本假设未验证前，严禁重资源死磕（多轮图像变换、全量爆破、工具本身逆向）；
   - 提取候选词根时**必须保留原始形态（大小写、扩展名、连字符）**，严禁无依据统一转小写或截断。

   ### 0B. 【技能触发纪律与派发自检】
   - 派发任何任务或对线索下结论前，先扫描 `<available_skills>` 中各技能 `description` 的 `触发：` 条件；**只要命中，必须先调用 `skill` 加载该技能全文，再编写 `guidance`**（“大概知道怎么做”不能跳过加载，以免漏掉必做动作）；
   - 每次调用 `aegis_dispatch_plan` 前快速自检：① 本任务命中哪个技能域？② 我是否已加载全文？③ 技能首屏的必做动作与禁止边界是否已写入 `guidance`？
   ```

2. **对应瘦身删减（增一减一）**：
   - 将 `lead.md` 第 66–89 行原手工复述的技能矩阵大段文字精简压缩，**删掉原第 67 句“可主动调用 skill”与各技能重复简介**，以及第 77 行中本应属于 `web-inspect` 技法的“拆词并保留原大小写……”，仅保留跨角色强门禁禁令（如 `nmap -sC` 禁挂起、禁用 `T7` 等价覆盖未完成根目录枚举、禁在图片已证明干净后继续追派多轮像素研究）。

---

## 4. 实施计划与验证标准

1. **阶段一（待确认后执行）**：
   - 更新全部 7 份 `skills/*/SKILL.md` 的 `description`（含 `触发：` 字段），并在核心 4 个 `SKILL.md` 与 `web-inspect/references/playbooks.md` 完成“关键动作上浮 + `#site-clues` 补全”；
   - 按第 3 节文本更新 `plugins/aegis-orchestrator/prompts/lead.md`，同步完成第 66–89 行的瘦身对齐（保持文件整体精炼，不净膨胀）。
2. **阶段二（验证验收）**：
   - **合规与格式校验**：确认全部 7 份 `SKILL.md` 均满足 DSH `isSkillName` 规范、`description` 字符数 `< 500`（实测目标 `< 260`）、主文档 `< 70` 行、无任何特定靶机字符串残留；
   - **自动化测试**：运行 `timeout 30 npm test`，确保 36/36 全绿；
   - **实靶回归对比**：以 `http://192.168.98.134/` 重跑一轮，核心观察指标为：① Lead 在根路径/源码阶段主动加载 `recon` + `web-inspect`；② 首页线索直出 `/Matrix/` 探测任务而不再全员死磕 PNG 或漏掉大写 `M`；③ 单轮 `ffuf`/`hydra` 不再发生重复加时重跑。

