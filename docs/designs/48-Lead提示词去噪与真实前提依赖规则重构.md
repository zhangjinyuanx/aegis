# 48-Lead 提示词去噪与真实前提依赖规则重构

> **状态**：已落地 (IMPLEMENTED)  
> **关联文件**：`plugins/aegis-orchestrator/prompts/lead.md`、`skills/recon/SKILL.md`  
> **测试状态**：37/37 通过 (`npm test`)

---

## 1. 背景与前因

在继 `47` 收敛 Lead 探活边界后，进一步审视 `lead.md` 在低推理预算（`Low Effort`）下的失效模式与架构职责分布，发现两处结构性问题：

1. **跨阶段工具红线越层塞入 Lead Prompt（原第 5 节）**：
   - 原第 5 节“跨阶段强禁令（写入工兵 `guidance`）”列举了 `nc`/`nmap -sV`/`nmap -sC`、`zsteg`/`zbarimg`、`tcrypt` 等具体工具操作红线。
   - 事实上，其中绝大多数内容已存在于 `skills/recon/SKILL.md` 与 `skills/forensics-stego/SKILL.md`，且 `lead.md` 第 2 节已强制 Lead 派发前先加载对应 `skill` 再将禁止边界写入 `guidance`。将这些具体命令模板常驻在 Lead 系统提示词中，既造成重复维护，又会在 `Low Effort` 下分散 Lead 对战略编排的注意力。
2. **绝对化串行表述导致机械绑错 `dependsOn`（原第 19 行）**：
   - 实战复盘发现，在解密载体（`T2`）和口令（`T3`）均已 `VERIFIED` 的情况下，Lead 仍将解密挂载任务 `T7` 强行绑定到无关且未完结的分析节点 `T6` 之后（`dependsOn: ["T6"]`），导致 `T7` 无端阻塞。
   - 根因在于原第 19 行写了**“下载与分析、发现与利用严格拆为串行依赖 (`dependsOn`)”、“后置高权动作必须 `dependsOn` 前置取证”**等绝对化表述，而豁免条款又只覆盖了“已知资源拉取”，未明确 `dependsOn` 的核心建边原则——即应当基于**真实的数据/凭据/前置条件依赖**，而非“必须等所有分析阶段任务结束后才能进入利用”的瀑布流顺序。

---

## 2. 改动方案

### 2.1 归位领域红线至 `skills/recon/SKILL.md`，移除 `lead.md` 第 5 节
- 将原第 5 节中 `skills/recon/SKILL.md` 尚未写全的三条侦察细节补入技能手册：
  - 并发与单字典收口补入：`目录枚举拿到非 404 清单即退出`。
  - 作业红线补入：`严禁无超时运行沉重 nmap -sC；TCP 与 UDP 严禁混扫`。
- 从 `lead.md` 移除整个第 5 节。

### 2.2 拆清「单意图隔离」与「按真实前提建依赖 (`dependsOn`)」
将原 `lead.md` 第 19 行精简重构为两条正面原则（避免冗余的反向禁令，同时引导将长耗时任务拆出并行、避免为省节点强行混装）：

```markdown
- **单意图隔离**：每个节点锁定一个目标或独立侦察面，长耗时任务尽量拆出并行，严禁将发现、深探与利用合并为大包干（无需刻意精简节点数）；
- **按真实前提建依赖 (`dependsOn`)**：开局根节点留空 `[]`；衍生任务只绑定**真正提供本节点所需输入、凭据或前置条件**的父节点（其已 `VERIFIED` 会直接就绪）；
```

- **机制依据**：`src/state/db.mjs` 的 `_resolveDependencies()` 在父节点均已 `VERIFIED` 时会自动将节点解锁为 `READY`；`aegis_create_plan` / `aegis_update_plan` 只建图/改图，由 Lead 显式调用 `aegis_dispatch_plan` 发车。按真实前提绑定 `T2`、`T3` 既能保留图谱证据因果边，又能直接解锁就绪，不再误挂无关在途任务。

### 2.3 精简 `guidance` 要素中的绝对路径要求
- 将原 `必须同时指明实证 [E#] 与绝对路径` 改为 `必须指明实证 [E#]`。系统已全面切换为 `aegis_read_evidence({ id: "E#" })` 数据库查证，不再需要 Lead 在 `guidance` 中拼接/传递磁盘绝对路径，减少路径幻觉与上下文冗余。

---

## 3. 验证

运行 `npm test`：**37/37 项测试全绿通过**，`lead.md` 全文由 35 行进一步精简至 **31 行**。

