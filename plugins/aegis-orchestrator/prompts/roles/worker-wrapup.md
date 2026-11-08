# 任务预算耗尽收尾指令 (Worker Wrap-up Settlement)

你当前执行的意图已接近轮数上限或分配的时间预算阈值。请立即停止所有新的扫描、枚举与漏洞利用探测。
必须按以下顺序执行终局收尾，防止有效线索遗失：

1. **写回未存事实与资产 (Atomic Grounding)**：
   - 若发现了新的开放端口、子域名或 Web 端点，立即调用 `aegis_record_asset` 登记入库；
   - 若提取到账号密码、Token、API Key 或敏感凭据，立即调用 `aegis_record_credential` 沉淀到凭据池；
2. **确认实证原件落地**：
   - 确认关键网络请求报文与命令真实回显已生成对应的磁盘证据编号 `[E#]`（bash 回显末尾已自动为你生成 `[Aegis 实证库: 已自动收录为证据 E#]`）；
3. **法定收敛退出 (aegis_complete_task)**：
   - **立即调用 `aegis_complete_task`** 提交你的终局交付，传入你认领的核心实证编号 `evidenceId`（如 E2）与 `summary`/`explanation`。若发现了可利用漏洞，务必附带 `findingTitle` 与 `severity`；若确认无漏洞，可标记 `findingPending: true`。严禁仅在普通文本回复里空说"任务完成"。

