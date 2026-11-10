# Agent Team 成员累计上限死锁调查与破案记录

> **记录时间**：2026-11-10  
> **问题现象**：在 Web 界面和实战演练中，渗透任务推进到中后期（通常是累计派发了 8 个任务后），Lead 突然报错：  
> `并发池已满（8 名工兵占位），新任务暂时无法派发`，底层报 `Team member limit 8 reached (TEAM_MEMBER_LIMIT)`，导致后续未完成任务（如 T9..T14）彻底死锁无法推进。

---

## 一、 核心破案点（为什么此前配置 maxMembers: 32 未生效？）

### 1.1 Cordis Patch 覆盖机制的规则
查阅 Harness 官方的 Cordis 编排规范手册（`dsh-agent-preset/skills/cordis-composition-reference/SKILL.md`）：
> *"A patch with an `id` targets the existing row with that id. Supplied fields replace the row's fields... Targets that match no row are warned about and skipped."*

**Cordis 的 Patch 规则是按 `id` 查找目标节点，而不是按包名 `name`！**

### 1.2 官方包真实定义的 ID
查阅官方上游 bundle 包 `node_modules/@deepseek-ai/dsh-experimental-agent-team-profile/cordis.patch.yml`：
```yaml
- insert:
    - id: agent-team                     # <---- 官方定义的真实 ID 是 "agent-team"！
      name: '@deepseek-ai/dsh-experimental-agent-team'
      config:
        maxMembers: 8                    # <---- 默认硬编码累计上限为 8
        maxTasks: 256
        maxPendingMessagesPerMember: 64
        maxMessageBytes: 65536
        disposalTimeoutMs: 5000
```

### 1.3 我们配置文件的命名错位
在 Aegis 的 `config/harness/web.patch.yml` 与 `headless.patch.yml` 中：
```yaml
- id: experimental-agent-team            # <---- 错写成了 "experimental-agent-team"
  name: "@deepseek-ai/dsh-experimental-agent-team"
  config:
    maxMembers: 32
```
**原因破案**：  
因为配置的 `id` 名字错位（`experimental-agent-team` ≠ `agent-team`），Cordis 将其视为一个未命中的无效覆盖行跳过！因此系统在运行时全量继承了官方上游包中写死的 `maxMembers: 8`。

---

## 二、 机制缺陷分析：为什么“一共 8 个”是致命的？

查阅 `@deepseek-ai/dsh-experimental-agent-team/lib/index.js` 第 564 行：
```javascript
if (state.members.length >= this.maxMembers) {
  throw new TeamError(`Team member limit ${this.maxMembers} reached`, "TEAM_MEMBER_LIMIT");
}
```

1. **累计花名册（Roster）而不是当前并发数**：
   - `state.members` 记录的是该 Team 创建以来的**所有累计历史成员**；
   - 即使旧工兵早已完成任务并退出（`inactive`），它依然在 `state.members` 中占位，**不会被自动析构或从花名册移除**。
2. **CTF / 实战渗透的波次特性**：
   - 一个中大型靶场通常需要 10~20 个原子任务（T1: 端口扫描, T2: 响应头识别, T3: 目录枚举, T4: 逆向 JS, T5: 提取隐写, T6: 流量审计, T7: 构造 PoC...）；
   - 一旦累计派发超过 8 个工兵，整支团队立刻触碰死锁上限，无法再添加新成员。

---

## 三、 解决方案演进路线

### 3.1 阶段一：修正 Patch ID，大幅放宽配额上限（立即生效）
将配置中的 patch `id` 修正为官方对应的 `agent-team`，并将 `maxMembers` 从 8 提升至 **128**（甚至更高）：
```yaml
- id: agent-team
  name: "@deepseek-ai/dsh-experimental-agent-team"
  config:
    maxMembers: 128
    maxTasks: 512
```
这样整场演练可以容纳多达 128 个工兵轮转，彻底解开 8 名占位死锁。

### 3.2 阶段二：工兵角色复用池（Worker Pool 架构，治本，与 ARTEX 对齐）
后续可借鉴 ARTEX 架构：
- 维持常驻固定的 Worker 实体（如固定 4~8 个并发工兵 slot）；
- 任务执行完毕后，Worker 实例不注销，调度器将新就绪的任务重新分配（reassign / reuse）给闲置工兵；
- 从物理层面将“任务数量”与“智能体实例数量”解耦。

