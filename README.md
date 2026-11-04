# Aegis: A General-Purpose Autonomous Cybersecurity Agent

面向漏洞挖掘、渗透测试与应急响应分析的多智能体安全协同原型系统，同时提供 **DeepSeek Harness (`@deepseek-ai/dsh`) 原生插件化架构** 与 **Pi SDK 独立网页/终端控制器** 双运行入口。

> **📢 团队并行开发与合并说明（致协作者与 AI 助手 / Codex）**：
> 本次合并完整保留了 `dd4c09b` 的 **Pi 独立网页控制台与 15 项自动化测试**（`src/web/`、`src/core/review.mjs`、`tests/pi-workflow.test.mjs`，`npm run web` 与 `npm test` 均正常可用），同时在根目录保留了队友正在并行开发与课程演示的 **DeepSeek Harness 独立插件目录**（`plugins/aegis-access-control` 二级命令+参数白名单与独立 UI、`config/`、`scripts/dsh.sh`）。**请协作者的 AI 助手在后续提交中不要删除或移动根目录下的 `plugins/`、`config/` 及 `package.json` 中的 `harness:*` 配置**（详见 [`AGENTS.md`](AGENTS.md)）。

---

## 运行环境与安全工具链

Aegis 专为自主渗透与实战取证设计，依赖底层安全工具链执行网络侦察与本地 CVE 情报比对：

* **推荐系统：Kali Linux（原生物理机或 Windows WSL2）**
  - Kali 官方软件源原生包含完整的红蓝对抗与漏洞数据库，一键即可安装精锐实战工具链：
    ```bash
    sudo apt update && sudo apt install -y exploitdb nmap sqlmap ffuf nikto jq netcat-traditional
    ```
  - 装好后，Worker 智能体在侦察到组件版本时，可调用本地 `searchsploit <product> <version> --json` 在 0.01 秒内离线检索精准 CVE 编号与发包 PoC。

* **其他 Linux 发行版（如 Ubuntu / Debian）兼容说明**：
  - 普通发行版（如 Ubuntu 22.04/24.04）同样完全支持运行 Aegis；
  - `nmap`、`sqlmap`、`nikto`、`jq` 等基础工具可通过 `sudo apt install` 直接安装；
  - `exploitdb`（`searchsploit`）在 Ubuntu 默认源中未收录，可通过官方 GitHub 一键克隆并在本地软链接即可获得完全相同的体验：
    ```bash
    sudo git clone https://github.com/offensive-security/exploitdb.git /opt/exploitdb
    sudo ln -sf /opt/exploitdb/searchsploit /usr/local/bin/searchsploit
    ```

---

## 一、DeepSeek Harness 插件化架构（`plugins/`）

Aegis 将安全控制逻辑拆分为三个完全解耦、自带独立界面或插槽、可独立热插拔的 DeepSeek Harness 原生插件（位于 `plugins/` 目录，同时归档同步于 `docs/legacy/harness/plugins/`）：

1. **通用命令与参数二级白名单访问控制插件**（[`@aegis/dsh-plugin-access-control`](plugins/aegis-access-control/index.mjs)）：
   - **第一级（命令白名单）**：控制某条命令（如 `curl`、`grep`、`rm`）是否允许执行；
   - **第二级（参数按需白名单开关）**：对每条命令可单独开启/关闭「参数白名单」（`argWhitelistEnabled` + `allowedArgs`），开启后仅允许访问指定的目标地址或路径（例如只允许 `curl` 请求 `http://127.0.0.1:18080/*`）；
   - **防 AI 自篡改保护（Anti-Self-Tampering）**：底层自动锁死 `write` / `edit` / `bash` / `plugin_manager` 对 `cordis.patch.yml`、插件源码与 `/aegis-acl-api` 接口的修改或调用，防止智能体自己改配置绕过白名单；
   - **自带独立图形界面**（[`plugins/aegis-access-control/client.js`](plugins/aegis-access-control/client.js)）：无需依赖 Aegis 业务台，安装后自动在界面右下角与会话顶栏注入独立的 **「🔒 命令与参数访问控制」** 按钮与配置弹窗。
2. **双阶段门禁与证据闭环插件**（[`@aegis/dsh-plugin-gates`](plugins/aegis-gates/index.mjs)）：复用原生 `ctx.agentTeams`（`createTask` / `spawnTeammate`），实现角色级工具隔离、提案准入门禁、磁盘证据（`E#`）落盘与结案验收门禁；
3. **网页端 Aegis 安全协同控制台插件**（[`@aegis/dsh-plugin-console`](plugins/aegis-console/index.mjs)）：通过 `ctx.server.route` 与前端插槽 `ctx.slots.inject` 在原生 Web / Desktop 界面中嵌入「🛡️ Aegis 安全控制台」（包含阶段与任务板、证据黑板与原件检视、终审安全评估报告三大视图）。

### 启动 DeepSeek Harness 网页图形界面

```bash
# 首次准备本地 Node.js 运行环境（若已安装可跳过）
bash scripts/install-runtime.sh
./scripts/npm.sh ci --ignore-scripts

# 一键挂载三大插件并启动 DeepSeek Harness Web GUI（默认监听 3080 端口）
./scripts/npm.sh run harness:web
```

---

## 二、Pi SDK 独立网页与终端入口（`src/`）

终端与独立网页共用 `AegisController`、证据黑板、准入准出及报告生成逻辑。

### 安装与检查

要求 Node.js 22.19+ 或 24+。首次运行：

```bash
npm ci
node scripts/pi-setup.mjs
node scripts/pi-check.mjs
npm test
```

使用自己的模型凭证，设置 `DEEPSEEK_API_KEY` 后启动。不要把密钥写进仓库。

### 独立网页入口

```bash
npm run web
```

打开 `http://127.0.0.1:3080`（可通过 `AEGIS_WEB_PORT` 调整端口）。网页提供任务状态、证据原文、审查记录、历史报告、暂停、继续、取消与人工指导。

### 终端入口

```bash
node src/index.mjs
# 或使用本地运行时包装器：
./scripts/npm.sh start
```

---

## 项目资料与文档导航

- [Aegis 阶段性进展与演示指南（最新）](文档/Aegis-阶段性进展与演示指南.md)
- [简要用户使用手册](docs/user-guide.md)
- [Pi 统一改造记录](docs/pi-unification.md)
- [团队 API 密钥与模型配置说明](文档/Aegis-团队API密钥与模型配置说明.md)
- [文档写作与沟通风格规范](文档/Aegis-文档写作与沟通风格规范.md)
- [文档总目录](文档/README.md)
- [开题报告（英文 Proposal）](文档/Aegis-Project-Proposal.md)
- [开题答辩 PPT 草稿与讲稿](文档/演示/Aegis-Agent-PPT-草稿.md)
- [准入与准出审查方案](docs/research/task-admission-acceptance-methods.md)
- [靶场资料](docs/labs/README.md)
