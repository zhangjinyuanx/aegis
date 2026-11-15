#!/usr/bin/env bash
# ==============================================================================
# scripts/runtime.sh — Aegis 系统通用运行环境配置
# ==============================================================================
#
# 【核心职责】：
# 本脚本负责初始化 Aegis 项目运行所必需的基础环境变量与路径，包括：
# 1. 局部 Node.js 运行时与项目依赖命令路径 (PATH)
# 2. DeepSeek Harness (DSH) 主目录与执行权限模式
# 3. 本地 npm 缓存目录配置
# 4. Node.js 网络代理透传开关
#
# 【网络与靶机适配提示】：
# 若在 WSL2 环境下测试本地虚拟机靶场（如 VMware VMnet8/NAT 网段 192.168.98.0/24），
# 请参阅 README.md 中的「WSL2 网络与本地虚拟靶场适配说明」。
# ==============================================================================

AEGIS_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"

# 1. 注入局部 Node.js 与 node_modules 二进制路径
export PATH="$AEGIS_ROOT/.runtime/node/bin:$AEGIS_ROOT/node_modules/.bin:$PATH"

# 2. DeepSeek Harness (DSH) 运行环境
export DSH_HOME="$AEGIS_ROOT/.dsh"
export DSH_PERMISSION_MODE="${DSH_PERMISSION_MODE:-danger-full-access}"

# 3. 本地化缓存，避免污染用户全局主目录
export npm_config_cache="$AEGIS_ROOT/.runtime/npm-cache"

# 4. 允许 Node.js 识别系统 http_proxy / https_proxy 环境变量用于大模型通讯
export NODE_USE_ENV_PROXY="${NODE_USE_ENV_PROXY:-1}"

# 5. 校验 Node.js 运行时健康状态
if [[ ! -x "$AEGIS_ROOT/.runtime/node/bin/node" ]]; then
  echo "Linux Node.js is missing; run bash scripts/install-runtime.sh; see docs/harness-deployment.md." >&2
  return 1
fi
