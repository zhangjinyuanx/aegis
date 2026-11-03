> 历史记录：当前统一 Pi 实现见 [改造记录](pi-unification.md) 与 [用户指南](user-guide.md)。本文命令或结论可能不适用于当前版本。

# Harness 与 ChatGPT 登录后联调

> 历史对照记录：当前默认运行基础已改为 [Pi SDK + pi-subagents](pi-deployment.md)。本页保留当时的 Harness 配置和测试事实；使用显式 `harness:*` 命令运行旧入口。

日期：2026-10-13。版本：Harness `0.2.0-rc.2`，Node.js `v24.21.0`。

## 已验证

1. Harness 凭证接口确认 `llm-pi-ai/openai-codex` 已保存 OAuth grant；未输出凭证内容。
2. 通过 `openai-codex/gpt-6-sol` 真实调用，回复 `HARNESS_CHATGPT_OK`。
3. 运行 Lead、worker、verifier 的 Team 小案例。worker 读取本地样本 `12、7、5` 并计算，verifier 独立复核；最终报告总数为 `24`。
4. 任务板中 `task-1` 与 `task-2` 均为 `completed`，分别归属 worker 和 verifier；`task-2` 依赖 `task-1`。
5. 初次提前启动被依赖阻塞的 `task-2` 时，框架返回 `blocked`；Lead 等待 `task-1` 完成后继续。消息工具实际返回 `queued`／`accepted`，并使用等待工具协调。

6. 用原 session ID 启动新进程恢复 Team 会话，重新读取到两个已完成任务及其依赖；返回 `HARNESS_RESUME_OK`，退出码 `0`，无 stderr。

以上依据真实模型事件流和工具返回，不只看最终文字。这个小案例验证框架协作能力，没有验证安全工具、Aegis 证据黑板或完整准入准出流程。

## 发现与处理

普通受限执行环境首次模型调用报 `TRANSPORT: fetch failed`；在获准联网的执行环境中调用成功。

默认传输模式下，单次和 Team 任务已经记录 `turn_end: completed` 及最终输出，但进程仍未退出，最终被外部超时终止，退出码为 `124`。因此不把原测试视为完整通过。

尝试关闭 Codex WebSocket 会话的临时插件没有解决问题，已移除。改用适配器支持的 `transport: sse` 后，单次真实调用返回正确结果，进程退出码为 `0`，无 stderr。可以确定该样例在 SSE 下正常退出；默认传输挂起的具体资源原因尚未完全定位。

`config/chatgpt.patch.yml` 使用已保存的 ChatGPT 授权，选择 `gpt-6-sol` 和低推理等级，并指定 SSE。联调配置不自动重试，便于看到实际错误。终端入口使用这份配置；没有覆盖网页 profile 中用户设置的模型。

## 使用

```bash
./scripts/npm.sh run cli -- "Reply with exactly HARNESS_CHATGPT_OK. Do not use tools."
```

继续已有会话：

```bash
./scripts/npm.sh run cli -- --session-id <session-id> "Continue the previous task."
```

## 本机记录

- `.dsh/logs/smoke-chatgpt-sse.jsonl`：SSE 单次调用。
- `.dsh/logs/smoke-team.jsonl`：Team 小案例，含任务和消息工具返回。
- `.dsh/logs/smoke-resume.jsonl`：会话恢复检查。
- `runs/harness-smoke/input.txt`：本次测试输入。

这些会话与运行文件不提交 Git。测试结果不代表所有模型、任务或故障情形都已验证。

## DeepSeek API 默认配置对照

用户配置 DeepSeek API key 后，2026-10-13 做一次最小真实调用，直接运行 `scripts/dsh.sh headless`，没有传入 ChatGPT overlay，也没有修改通信方式。

- 路由：`deepseek-official`。
- 框架默认模型：`deepseek-flash`。
- 结果：准确回复 `HARNESS_DEEPSEEK_DEFAULT_OK`。
- 任务结束：`turn_end` 为 `completed`，进程退出码 `0`，无 stderr。
- 记录：`.dsh/logs/smoke-deepseek-default.jsonl`。

本次 DeepSeek 默认路径没有复现 ChatGPT 默认路径的退出挂起。两条路由使用不同适配器，不能据此确认具体资源清理根因，也不代表所有 DeepSeek 任务都已验证。没有更改用户的网页模型选择或现有 ChatGPT CLI 配置。

复现命令：

```bash
./scripts/dsh.sh headless "Reply with exactly HARNESS_DEEPSEEK_DEFAULT_OK. Do not use tools."
```
