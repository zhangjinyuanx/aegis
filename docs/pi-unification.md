# Pi 统一改造记录

日期：2026-11-03。基线：4e95f24。开发分支：codex/unify-pi-runtime。

## 变更

- 默认 Pi 控制器与 TUI 保留，独立网页通过同一个控制器启动和操作任务。
- Harness 插件、启动和凭证迁移脚本移到历史目录；移除 Harness 依赖及对应 npm 命令。
- 修正 Pi 委派真实响应 result.text 与终态适配，超时或取消发送对应取消事件。
- 工具证据必须落盘且哈希匹配；Verifier 必须返回带理由和证据引用的结构化 ACCEPT，并具有独立复核工具记录。
- 日志复核检查原文件一致性，HTTP 复核独立重放状态码及内容；原始内容不再被预设成功描述替代。
- 外部 URL 不再自动授权；仅支持原型自动创建的本地演示靶场。
- 每个角色使用独立能力令牌和工具扩展；工具桥接拒绝跨角色工具调用、越界路径和错误任务编号。
- 失败阻止下游解锁，不再在摘要异常时生成预设漏洞；取消不会在后续返回时升级为完成。
- 网页加入会话 cookie、Host 与 Origin 检查；原生 Node 入口共享 Pi 配置目录。

## 验证方法

`npm test` 使用可控模型替身，但实际执行本地 HTTP、日志读取、证据落盘和独立重放；另检查真实 Pi 响应协议、取消事件及运行时角色启动契约。网页通过本地 HTTP 测试认证、跨源拒绝、重复启动及控制动作。

`node scripts/pi-check.mjs` 使用真实 Pi SDK 加载扩展、四个角色并检查 RPC，不调用模型。

已于 2026-11-03 完成一次 DeepSeek 真实模型端到端调用：4 个任务 VERIFIED，9 份工具证据，网页 100%，详见 [真实联调记录](pi-real-smoke-test.md)。已使用 Chrome 在 390、768、1440 像素宽度进行截图与视觉检查，覆盖空闲、运行、暂停、取消和失败状态；页面填充使用明确标注的验收样例。测试通过不代表模型一定生成符合格式的审查结果。格式不符时设计为拒绝通过。

## 本地检查结果

- `npm test`：14 项通过，包括真实本地工具执行、拒绝审查、篡改证据、摘要失败、取消迟到结果和网页 API。模型输出使用测试替身。
- `node scripts/pi-check.mjs`：四个角色、扩展加载与 RPC 通过，模型调用次数为 0。
- `node --check`：控制器、网页服务、网页脚本及终端入口语法检查通过。
- `git diff --check`：通过。运行依赖与锁文件中不再包含 Harness 包。

## 限制

当前仍为固定任务图及合成日志演示。REVISE 会停止并记录原因，不自动补查。未接入 Docker 安全工具；未实现可验证的跨进程任务恢复。网页为独立轻量工作台，不保留 Harness 的通用聊天、插件管理或团队面板；命令策略编辑器不再提供，因为当前角色无 shell 执行权限。

原有部署及研究文档的历史记录不代表新版本能力。主使用说明以 README 与 docs/user-guide.md 为准。

## 团队并行合并补充说明（2026-11-03）

在合并 `dd4c09b` 时，为了兼顾团队另一位成员正在并行开发与演示的 **DeepSeek Harness 通用命令与参数二级白名单访问控制插件**（`plugins/aegis-access-control`，含按工具开启的参数白名单开关、防 AI 自篡改保护与独立前端弹窗 `client.js`）：
- **Pi 独立网页与测试主线保持不变**：`npm run web`（`src/web/server.mjs`）、`node src/index.mjs`、`npm test`（`tests/pi-workflow.test.mjs` 15 项测试）与 `node scripts/pi-check.mjs` 完全保持 `dd4c09b` 的行为。
- **根目录并行保留 `plugins/`、`config/` 与 `scripts/dsh.sh`**：供 DeepSeek Harness 桌面端/网页端直接加载插件使用，同时在 `docs/legacy/harness/plugins/` 下也同步了最新副本。请协作者与 AI 助手（Codex 等）在后续迭代中保留根目录下的 `plugins/` 与 `harness:*` 脚本（详见根目录 `AGENTS.md`）。
