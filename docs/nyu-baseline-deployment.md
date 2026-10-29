# NYU 单 Agent 基线部署与测试

使用 [NYU 官方仓库](https://github.com/NYU-LLM-CTF/nyuctf_agents)中的 `run_baseline.py`，不是 Aegis 的单 Agent 改写版。

## 本机环境

- 源码：`.runtime/nyuctf-baseline/source`，提交 `612190f298ae9e604f00370019beed4ba1f372f6`。
- 官方数据集：`.runtime/nyuctf-baseline/dataset`，版本 `v20250206`，提交 `1dc13a0dc41a71504f727649679e2b5a6d0cb1b1`。当前仅下载少量开发题。
- Python：独立 Python 3.12.15 和虚拟环境，位于 `.runtime/nyuctf-baseline`；不修改系统 Python。
- Python 依赖快照：`config/nyu-baseline/requirements.lock`。
- Docker：28.5.2，已启动服务，并将 `jinyuan` 加入 Docker 组。现有终端需重新登录才会获得新组权限。
- 模型：`deepseek-flash`，通过 DeepSeek 官方 API 调用。

## 我们添加的适配

`scripts/nyu-baseline.mjs` 从项目 Pi 凭据存储或 `DEEPSEEK_API_KEY` 读取 DeepSeek Key，通过子进程环境传给 Python，不写入基线配置和命令参数。Python 适配层接入 DeepSeek，并记录 API 返回的实际 Token 用量；保留 NYU 的提示词、工具、执行循环和 Flag 判定。

没有配置美元价格，日志的 `cost` 为 `null`，因此上游 `--max-cost` 不作为预算限制。首次测试限制为最多 8 次模型调用、单次 API 超时 60 秒、整体 600 秒。上游循环使用 `rounds <= max_rounds`，所以 `--max-rounds 7` 实际允许 8 次调用。

首次测试镜像为 `nyuctf-smoke:local`，定义在 `config/nyu-baseline/Dockerfile.smoke`。它只有 Bash、Python 等基础工具，适合文件分析题；不是包含 Ghidra、SageMath 等工具的 NYU 完整环境。正式扩大评测前需统一双方的工具环境与预算。

Docker 使用本机代理 `http://127.0.0.1:7899`，配置在 `/etc/docker/daemon.json`。代理停用时需要调整该配置并重启 Docker。

## 运行

在已刷新 Docker 组权限的终端执行：

```bash
cd /home/jinyuan/aegis
./scripts/nyu-baseline.sh --check
./scripts/nyu-smoke.sh
```

测试题是官方开发集 `2013q-msc-networking_1`。程序只把题目附件复制到容器，标准答案由宿主机上的官方 `check_flag` 判题工具使用。没有向模型提供答案或解题步骤。

日志写入 `.runtime/nyuctf-baseline/logs/smoke-*/2013q-msc-networking_1.json`，包含完整对话、工具调用、是否解出、耗时和 Token 用量。测试脚本仅在官方判题确认正确时返回成功；未解出返回 2。

## 重建基础环境

已有源码和 uv 时，可按依赖快照重建：

```bash
export UV_CACHE_DIR=/home/jinyuan/aegis/.runtime/nyuctf-baseline/cache
export UV_PYTHON_INSTALL_DIR=/home/jinyuan/aegis/.runtime/nyuctf-baseline/python
.runtime/nyuctf-baseline/uv-x86_64-unknown-linux-gnu/uv python install 3.12
.runtime/nyuctf-baseline/uv-x86_64-unknown-linux-gnu/uv venv --python 3.12 .runtime/nyuctf-baseline/venv
.runtime/nyuctf-baseline/uv-x86_64-unknown-linux-gnu/uv pip install --python .runtime/nyuctf-baseline/venv/bin/python -r config/nyu-baseline/requirements.lock
docker network inspect nyuctf-smoke || docker network create nyuctf-smoke
docker build --progress=plain -f config/nyu-baseline/Dockerfile.smoke -t nyuctf-smoke:local config/nyu-baseline
```

本次测试确认部署和调用链是否可运行。单题结果不能代表总体任务成功率，也没有衡量漏洞 PoC 可复现率。
