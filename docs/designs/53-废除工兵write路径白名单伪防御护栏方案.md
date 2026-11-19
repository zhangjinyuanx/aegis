# 53-废除工兵 `write/edit` 路径白名单伪防御护栏方案

> **状态**：待评估 / 暂保留现状 (DEFERRED)  
> **涉及文件**：`plugins/aegis-orchestrator/roles.mjs`、`plugins/aegis-orchestrator/index.mjs`、`tests/dispatch-contract.test.mjs`

---

## 0. 暂保留原因（评估结论）

经进一步讨论，**暂保留该护栏**，理由如下：
1. **对 AI 有效的“防君子锁”**：AI 智能体通常不会刻意通过 `bash` 重定向绕过工具约束；当工兵误调 `write` / `edit` 写入仓库源码或 `graph.db` 等受保护文件时，`AEGIS_WRITE_DENIED` 报错能够立即起到纠偏与防呆作用。
2. **已消除误杀问题**：`isAllowedScratchWritePath` 已适配放行当前实例的 `runs/<runId>/work/` 目录，不再阻碍工兵编写和微调演练脚本，当前保留成本极低。

---

## 1. 评估结论与原因

当前工兵角色护栏中存在 `isAllowedScratchWritePath`（在 `plugins/aegis-orchestrator/index.mjs` 触发 `AEGIS_WRITE_DENIED`），试图限制工兵的 `write` / `edit` 工具仅能写入特定目录。经客观评估，该机制属于**无效伪防御**，应当直接废除：

1. **物理旁路完全敞开**：工兵拥有完整 `bash` 执行权，任何 `>`、`>>`、`cat << 'EOF'` 或脚本文件 IO 均可直接写入宿主机有权限的任意路径；只拦截 `write` / `edit` 工具无法形成真正的文件系统隔离。
2. **误伤正常工程流**：工兵将临时脚本、Exploit 放入 `runs/<runId>/work/` 时会触碰该白名单校验，反而增加了不必要的维护与路径适配负担。
3. **做减法收益（符合 `AGENTS.md` 第 4 条）**：工兵写入 `runs/<runId>/work/` 由 `worker.md` 规范约束即可，废除该硬编码路径校验可净减冗余代码。

---

## 2. 清理方案

1. **[plugins/aegis-orchestrator/roles.mjs](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/roles.mjs)**：删除 `resolveRealWithMissingTail` 与 `isAllowedScratchWritePath`。
2. **[plugins/aegis-orchestrator/index.mjs](file:///home/jinyuan/aegis/plugins/aegis-orchestrator/index.mjs)**：移除 `isAllowedScratchWritePath` 导入及 `agent.ctx.tools.guard` 中的 `AEGIS_WRITE_DENIED` 分支（保留 `AEGIS_ROLE_DENIED` 角色工具权限白名单）。
3. **[tests/dispatch-contract.test.mjs](file:///home/jinyuan/aegis/tests/dispatch-contract.test.mjs)**：同步清理已废除的 `isAllowedScratchWritePath` 断言（符合 `AGENTS.md` 第 11 条，不保留僵尸测试）。

---

## 3. 验收标准

- 代码净减少约 30 行；
- `npm test` 全量通过。

