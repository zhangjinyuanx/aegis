# Aegis 团队 API 密钥与模型配置说明

> **适用范围**：Aegis 项目两位核心成员内部协作使用  
> **更新日期**：2026 年 10 月 30 日  
> **服务商**：DeepSeek 官方 API (OpenAI 兼容接口)

本文档明确记录团队共享的模型 API Key 及在不同机器上的配置与使用方法，供两位协作者开箱即用。

---

## 一、团队共享 API 凭据信息

- **服务商**：DeepSeek（深度求索官方）
- **官方接口地址**：`https://api.deepseek.com`
- **团队共享 API Key**：
  ```text
  sk-73d8675fa0094c979b1ae6a73865878c
  ```
- **推荐默认模型**：`deepseek/deepseek-flash`（已在系统中默认配置关闭 thinking 模式，以获得极高响应速度与兼容性）
- **用量与费用参考**：
  - 输入：\$0.30 / 百万 tokens（缓存命中 \$0.006 / 百万 tokens）
  - 输出：\$1.20 / 百万 tokens
  - **实测单次协同测试开销**：单次完整取证运行（5 次 API 调用，In: 5,450 / Out: 649 tokens）仅消耗约 **\$0.0018 美元**（约合人民币 1 分钱），非常便宜，可放心用于 45 次基准实验评测与日常联调。

> ⚠️ **团队安全提醒**：  
> 本文档仅供两位成员内部协作。由于包含了明文 API Key，请确保 GitHub 仓库保持 **Private（私有）** 状态。若仓库公开，GitHub 的 Secret Scanning 可能会自动报警或由服务商触发临时保护封禁。

---

## 二、新环境配置方法（协作者电脑配置指引）

当另一位协作者拉取仓库代码后，只需通过以下任一方式完成配置：

### 方式 1：一键运行命令配置（最推荐，耗时 5 秒）

在项目根目录下打开终端，执行以下一行命令即可自动写入本地运行时配置：

```bash
node -e '
const fs = require("fs");
fs.mkdirSync(".runtime/pi-agent", { recursive: true });
const p = ".runtime/pi-agent/auth.json";
let a = {};
try { a = JSON.parse(fs.readFileSync(p, "utf8")); } catch {}
a.deepseek = { type: "api_key", key: "sk-73d8675fa0094c979b1ae6a73865878c" };
fs.writeFileSync(p, JSON.stringify(a, null, 2) + "\n", { mode: 0o600 });
console.log("DeepSeek API Key 已成功写入 .runtime/pi-agent/auth.json");
'
```

---

### 方式 2：手动创建配置文件

若手动配置，在项目根目录下的 `.runtime/pi-agent/auth.json` 中填入以下 JSON（如果文件不存在则新建）：

```json
{
  "deepseek": {
    "type": "api_key",
    "key": "sk-73d8675fa0094c979b1ae6a73865878c"
  }
}
```

---

### 方式 3：通过环境变量传递

如果在某些自动化流水线或临时终端中运行，也可直接通过系统环境变量传入：

```bash
export DEEPSEEK_API_KEY="sk-73d8675fa0094c979b1ae6a73865878c"
```

---

## 三、如何验证连通性

配置完成后，按以下两步检查连通状态：

### 1. 基础配置自检（不消耗 Token）
```bash
./scripts/npm.sh run check:pi
```
输出中若显示 `"defaultModel": "deepseek/deepseek-flash"` 与 `"passed": true`，说明 SDK 与多角色扩展加载正常。

### 2. 跑通一次完整端到端测试（消耗约 1 分钱）
```bash
./scripts/npm.sh start -- "Check http://127.0.0.1:8080"
```
终端将自动弹出三区域看板，在 10~30 秒内全自动跑完漏洞探测、日志分析与独立复核，并在 `runs/` 目录下生成带有该次调用 Token 用量与成本记录的 `report.md`。

