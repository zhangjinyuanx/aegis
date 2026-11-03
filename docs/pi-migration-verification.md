> 历史记录：当前统一 Pi 实现见 [改造记录](pi-unification.md) 与 [用户指南](user-guide.md)。本文命令或结论可能不适用于当前版本。

# Pi 运行基础切换验证

日期：2026-10-18。当前默认入口改为 Pi SDK `0.87.0` + pi-subagents `0.79.1`，使用 npm 发布包；其提交与先前实测源码一致。部署方式见 [Pi 部署](pi-deployment.md)。

| 检查 | 结果 |
| --- | --- |
| 版本与依赖 | Pi SDK、pi-ai、pi-agent-core、pi-tui 均为 0.87.0；扩展 0.79.1；锁文件已更新 |
| 扩展装配 | 真实 SDK 加载发布包，无扩展加载错误 |
| 角色 | discovery、pentest、incident、verifier 四个角色启动契约通过 |
| RPC | ping 返回 spawn、status、steer、interrupt、stop、resume 等接口；SDK 正常退出 |
| 配置重复执行 | 无重复扩展路径，保留用户选择的模型及额外角色目录 |
| 本地凭据迁移 | ChatGPT grant 和 DeepSeek key 已转入忽略提交的 Pi 凭据文件，权限为 0600；未打印凭据 |
| ChatGPT | 确认 Pi 存储中已有 OAuth；本轮没有重新进行浏览器授权或验证 ChatGPT 推理请求 |
| DeepSeek CLI | 两次真实请求正常退出；第二次 JSON 响应为 `2`，`stopReason: stop`，无错误且有 `agent_settled` |
| NYU 基线 | Python 导入、Docker CLI 和模型配置检查通过；本轮没有重跑完整基线题 |
| 文档 | Proposal、PPT、选型与部署说明已同步；19 页连续编号，19 段英文讲稿，133 组问答 |

第一条简单连通请求要求返回 `AEGIS_PI_OK`，实际返回 `AEGIS_PI`，仅作为连通观察。随后用算术请求和 JSON 事件流核对完整响应与结束状态，结果正确。迁移验证没有执行漏洞扫描，也没有调用真实安全工具。

离线检查可通过 `./scripts/npm.sh run check:pi` 重跑。当前机器记录为 `.runtime/pi-entry-check.json`；真实 CLI 事件为 `.runtime/pi-cli-smoke.jsonl`，这些本机运行文件不提交。

角色目前为只读模板。强制审查门禁、证据黑板、安全工具封装、任务视图与完整恢复策略仍是开发工作；本轮验证不能作为完整 Aegis 验收。
