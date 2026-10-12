# Aegis 迁移到 Kali

本仓库保存当前源码、需求、架构、调研、提案和演示材料。代码仍是 Pi SDK／扩展最小示例，尚未切换到 DeepSeek Harness，也未实现设计中的完整多 Agent 系统。当前中文提案为 v0.54，英文与演示文件保留此前版本。

## 1. 克隆和安装

在 Kali 中安装 Git，并准备 Node.js 22.19 或以上的兼容版本。原环境使用 Node.js 22.23.2、npm 10.9.8，Pi SDK 在 `package-lock.json` 中固定为 0.87.1。首次迁移优先使用相同 Node 版本，安装包可从 [Node.js 官方下载目录](https://nodejs.org/dist/v22.23.2/)获取并核对官方校验清单。

```bash
sudo apt update
sudo apt install -y git ca-certificates
node --version
npm --version
```

私有仓库需要在 Kali 单独配置 GitHub 登录或 SSH 密钥。GitHub 登录与 Pi 模型登录是两件事。

```bash
git clone https://github.com/zhangjinyuanx/aegis.git
cd aegis
npm ci
npm test
```

不要复制原环境的 `node_modules`，由 `npm ci` 根据锁文件安装。自动测试使用本地模拟，不需要模型账户；通过后再进行真实模型联调。

## 2. 配置 Pi 模型

项目依赖带有 Pi CLI，无需先安装另一个版本的全局 Pi：

```bash
npx --no-install pi --version
npx --no-install pi
```

进入 Pi 后执行 `/login`，选择要使用的 provider；随后通过 `/model` 选择模型，并按 `Ctrl+S` 保存默认值。SDK demo 会读取当前用户的 Pi 默认模型和凭据。

原环境使用 `openai-codex` 登录。迁移后在新环境重新登录，不将旧 `auth.json`、API 密钥或代理凭据放进仓库。如果需要自定义模型端点，按已安装 Pi 的 `docs/models.md` 配置个人模型文件。

SDK 入口直接使用依赖；若运行扩展版，`npm run demo` 的 npm 脚本环境会把本项目 `node_modules/.bin` 加入 PATH，供启动器找到 `pi`。

## 3. 先跑本地演示

终端一：

```bash
cd aegis
npm run demo:server
```

终端二，在同一个项目目录：

```bash
npm run demo:sdk
```

预期检查 `http://127.0.0.1:8788/` 并报告页面标题 `Aegis Demo Service`。运行结果写入 `runs/`，默认不提交到 GitHub。模型报错先检查 Pi 登录、默认模型和网络；HTTP 报错先检查演示服务是否启动。

## 4. WSL 与靶机网络

如果使用 Kali WSL，原来的 WSL mirrored 设置属于 Windows 侧配置；新发行版仍要检查自己收到的代理环境变量。如果使用独立 Kali 虚拟机或实体机，Windows／WSL 的网络配置不会自动等同于新环境。

先分别验证模型连接和靶机连接。原靶机地址 `192.168.98.129` 只是旧环境记录，迁移后以 VMware NAT 实际分配地址及新环境路由为准。

```bash
# 把占位地址换成当前靶机地址
curl --noproxy '*' --connect-timeout 5 -I http://<当前靶机IP>/
```

如果直连失败而 Windows 浏览器可访问，需要检查 Kali 到 VMware 网段的路由，或所用代理是否在 Windows 侧对该网段直连。不要只凭浏览器可访问就认为 Kali 的工具也可访问。当前 SDK 的 HTTP 初始化读取代理环境变量或 Pi 的个人代理设置，本地演示地址绕过代理。

连通后，现有 demo 可以检查操作者指定的首页：

```bash
npm run demo:sdk -- --target http://<当前靶机IP>/
```

这只验证 HTTP 工具链，不表示已实现完整靶场任务。

## 5. 哪些内容需要单独恢复

| 内容 | 处理方式 |
| --- | --- |
| 依赖 `node_modules/` | 在 Kali 执行 `npm ci` |
| Pi 登录、API 密钥、个人代理配置 | 在新环境单独配置 |
| 旧运行日志 `runs/` | 未上传；需要保留时通过个人文件传输复制 |
| VMware 靶机镜像 | 不在本仓库，单独保留和导入 |
| ARTEX 第三方源码目录 | 沿用原忽略规则，按下面固定提交恢复 |

ARTEX 的分析文档已包含在仓库。若还需要源码，用记录的公开备份和提交恢复：

```bash
git clone https://github.com/dikoweii/AR-TEX.git docs/research/ARTEX
git -C docs/research/ARTEX checkout --detach f66ac54fd6c6b0777faab217aa6083f83cfe29a8
```

这会下载参考源码，不会安装或执行它。若备份不再可访问，可从旧环境单独复制 `docs/research/ARTEX/`；不要先删除旧环境的副本。

## 6. 后续开发入口

先阅读 `requirements.md`、`docs/architecture.md` 及 `docs/research/agent-framework-selection.md`。现有 SDK 代码入口为 `scripts/run-sdk-demo.js`，会话适配位于 `sdk/pi-session.js`，任务逻辑位于 `sdk/demo-task.js`。框架选型仍需小型协作原型验证，不要把设计文档中的全部功能当成当前已实现内容。
