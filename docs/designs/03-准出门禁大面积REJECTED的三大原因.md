# 准出门禁大面积打回（REJECTED）的三大机制原因

### 原因一：工兵超时被动结算时，证据根本来不及落盘（时钟打架）
1. 工兵正在执行真实的命令取证（如按字典尝试后续路径）；
2. 调度侧设置了 45 秒软超时（`TASK_SOFT_TIMEOUT_MS = 45000`）；
3. 45 秒一到，主控流程不等工兵完成，强行进入准出结算（`verifyAcceptance`）；
4. 门禁检查发现该任务在当前瞬间的 `outputEvidenceIds` 为空，或文件尚未经工具完成磁盘写入；
5. 门禁判定为 `✗ 打回 (无工具证据)` 并直接置为 `REJECTED`；
6. 实际上工兵后台命令可能在第 47 秒才刚刚返回，调度过早收网导致正在执行的正常任务被误判为虚假完成。

#### 原因一解决方案：
1. **调高主攻坚软超时预算**：将 `TASK_SOFT_TIMEOUT_MS` 从 `45000`（45秒）大幅提升至 `150000`（2.5分钟），给工兵充足的测试与推演预算；并在提示词中明确提醒工兵“若穷尽合理测试手段确认端点不存在或无漏洞，即为完成，立即总结交付负结论退出，严禁在无效路径上盲目空转耗尽时间”。
2. **扩充收尾落盘缓冲**：将触发收尾兜底指令（`getWorkerWrapupPrompt`）后的等待时间 `TASK_WRAPUP_GRACE_MS` 从 `15000`（15秒）调整至 `30000`（30秒），确保工兵有充裕时间完成证据登记、调用 `aegis_complete_task` 并输出交付结论。
3. **超时终局防挂死保护**：在 30 秒缓冲依然未能主动进入 IDLE 的极端情况下，调度再执行准出结算，并显式调用 `driver.interrupt(lead, teammateName)` 取消工兵未完成的后台 turn，防止其成为后台游离僵尸污染后续轮次。

---

### 原因二：工兵用原生命令输出了内容，但未触发落盘工具协议
1. 模型调用原生命令（如 `bash` 执行 `curl`）发起了攻击测试，且命令标准输出中已包含敏感回显数据；
2. 评测侧通过靶场真实收到的 HTTP 请求日志判定该动作有效；
3. 但系统门禁只认可通过 `recordToolEvidence` 工具协议写入 `runs/.../evidence/E#.log` 的实证文件；
4. 工兵如果仅执行了命令而未完成特定工具协议的写盘包装，门禁检测到磁盘上无对应的物理 `E#` 文件，便直接打回为 `REJECTED`。

#### 原因二解决方案与测试规划（基于 DSH 原生 tools/post-execute 自动存证）：

##### 1. 核心架构设计
- **废弃/降级 `aegis_exec` 重复包装**：工兵全量使用 DSH 原生 `bash` 工具，彻底消除工具调用壁垒；
- **挂载 DSH 原生 `tools/post-execute` 旁路捕获**：在 `gates` 插件（`plugins/aegis-orchestrator/index.mjs`）中监听命令执行结果，非空标准输出由系统自动落盘至 `runs/<runId>/evidence/E#.log` 并在 SQLite 双图分配原子递增编号；
- **回显自动注入 `[E#]`**：终端输出末尾自动附加 `\n\n[Aegis 实证库: 已自动收录为证据 E#]`，工兵仅需在交付时认领该编号即可通过门禁；
- **多工兵并发无冲突**：通过 agent 身份精准绑定当前 `taskId`，全局单调递增入库，确保并发下证据不踩踏。

##### 2. 关键实现伪代码
```javascript
ctx.on('tools/post-execute', async (exec, result, next) => {
  const decision = await next();
  const store = runtime.store;
  if (!store || result.isError) return decision;

  const commandText = exec.arguments?.command || exec.arguments?.input || '';
  const rawOutput = extractResultText(decision?.content || result.content);
  if (!rawOutput || rawOutput.trim().length === 0) return decision;

  const agentId = exec.agent?.id;
  const taskId = resolveTaskIdByAgent(agentId, runtime);

  const ev = store.recordToolEvidence({
    role: runtime.agentRoles.get(agentId) || 'worker',
    taskId,
    tool: exec.name,
    summary: summarizeCommand(commandText),
    rawContent: `Command: ${commandText}\nTimestamp: ${new Date().toISOString()}\n\n${rawOutput}`,
    ext: 'log',
  });

  const notice = `\n\n[Aegis 实证库: 已自动收录为证据 ${ev.id}]`;
  return appendContentToDecision(decision, result, notice);
});
```

##### 3. 测试与验证方案
- **单任务自动收录单测**：工兵调 `bash` 执行命令，断言磁盘生成 `E1-bash.log` 且终端回显带 `[Aegis 实证库: 已自动收录为证据 E1]`；
- **并发多工兵编号单测**：并发派发两个工兵同时执行 `bash`，断言生成自增独立的 `E1`、`E2`，且分别归属于正确的 `T1`、`T2`；
- **空输出过滤单测**：无输出或命令报错时不落盘垃圾证据，保持黑板纯净；
- **端到端靶场集成测试**：在真实靶场执行原生 `curl`，工兵用终端回显的 `E1` 提交 `aegis_complete_task`，断言准出门禁（`verifyAcceptance`）顺利通过并解锁下游任务。

---

### 缺陷排查记录与根治：双会话幽灵分裂导致中途换目标（ensureLeadAgent 彻底清理）

#### 1. 现象复现与根因诊断
在真实模型盲测与实测运行时，发现系统偶发生成两个相互割裂的 `runs/` 目录（例如先是 `jcag` 跑 `127.0.0.1:46289`，随后突然出现 `jefb` 试图跑 `192.168.98.129`，紧接着又跑出 `3am1` 重新跑 `127.0.0.1:46289`）。

经逆向解压并比对 `.dsh/sessions/` 真实轨迹，定位出根本原因：
1. **真实 Root 会话被架空**：用户发起指令时存在真实的根会话（`session-2e6abeb6...`），该会话持有用户完整的自然语言输入与靶场地址；
2. **`ensureLeadAgent` 悄悄捏出失忆幽灵会话**：在 `workflow.mjs` 中，派发调度器因未绑定根会话引用，背地里调用 `ensureLeadAgent` 通过 `ctx.agents.create({ sessionId: randomUUID() })` 建立了一个全新的独立会话（`42929c43...`），并将其登记为 Team 队长；
3. **工兵回传消息引发幽灵主控幻觉**：工兵取证完成后向该幽灵队长发信，幽灵队长由于没有收到过最初的用户提示词，上下文历史为空（“*I now have the goal for the first time — the prior context was missing it.*”），在两眼一抹黑的情况下直接将工具 Schema 描述中的示例 IP `http://192.168.98.129` 当成了测试目标发起规划；
4. **触发系统防串扰重开 Run 目录**：紧接着后续真实工兵回传了真实的 `127.0.0.1:46289` 证据，系统判定“目标变更”，被迫新开了第二个 Run 目录，导致一次演练被劈成两半。

#### 2. 根治措施（彻底移除冗余幽灵逻辑）
1. **彻底删除 `ensureLeadAgent`**：移除 `workflow.mjs` 中的 `ensureLeadAgent` 函数，严禁调度层私自捏造无上下文的假会话；
2. **根会话身份天然继承**：在 `plugins/aegis-orchestrator/index.mjs` 的 `agent/created` 中，识别 `!parentId` 的根会话，直接登记为 `runtime.leadAgent = agent`，确保工兵通信与任务调度始终与唯一真 Lead 保持单链直通；
3. **消除工具描述中的特化示例 IP**：将 `aegis_plan_tasks` 工具参数中的 `如 http://192.168.98.129` 改为通用的 `http://<host>:<port>`，消除诱发模型幻觉的隐患。

---

### 原因三：单一子项受阻导致整条任务被一票否决并阻断下游（独立复核证据盲选缺陷）
1. **盲取第一条证据（`evIds[0]`）**：
   - 在 `workflow.mjs` 中，原逻辑使用 `evIds.find((eid) => store.getEvidence(eid))` 选取复核证据，实际上永远取了工兵记录的第一条证据。
   - 工兵进场往往先执行环境与基线检查命令（如 `echo "DSH vars:"` 或 `env | grep`），这些非 HTTP 证据不包含任何请求路径。
   - `aegis_verify_claim` HTTP 重放器判定其“未记录可独立重放的请求路径”，导致工兵后续数十条真实 curl 证据被全盘抹杀，整条任务被置为 `REJECTED`。
2. **URL 正则剥离分号与 Shell 管道符不彻底**：
   - 提取请求路径的正则在处理 `curl ... /health; echo ...` 时未能剔除末尾的分号 `;`，重放请求变成 `/health;` 导致 404 误判。
3. **修复措施**：
   - **智能择优复核（Priority Selection）**：优先提取工兵汇报文本中引用的证据；其次在 `outputEvidenceIds` 中智能筛选携带真实 HTTP 请求特征（`curl` / `http_inspect`）的证据进行独立重放；
   - **非 HTTP 证据原件核验通过**：对于纯命令侦察或负向排查证据，通过磁盘原件物理存在与非空字节核验，不再强行送入 HTTP 重放器；
   - **强化路径提取清洗**：过滤 URL 匹配中的 Shell 符号（`;`, `|`, `&`），确保重放路径纯净。

