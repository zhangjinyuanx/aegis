#!/usr/bin/env bash
# ==============================================================================
# scripts/runtime.sh — Aegis 系统通用运行环境配置
# ==============================================================================

AEGIS_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"

# 1. 注入 node_modules 二进制路径
export PATH="$AEGIS_ROOT/node_modules/.bin:$PATH"

# 2. DeepSeek Harness (DSH) 运行环境（支持 AEGIS_MODE=vanilla|aegis|full 物理隔离消融）
export AEGIS_MODE="${AEGIS_MODE:-full}"
if [[ -z "${DSH_HOME:-}" ]]; then
  case "$AEGIS_MODE" in
    vanilla|aegis)
      export DSH_HOME="$AEGIS_ROOT/.dsh-ablation/$AEGIS_MODE"
      ;;
    full)
      export DSH_HOME="$AEGIS_ROOT/.dsh"
      ;;
    *)
      echo "[Aegis] 无效的 AEGIS_MODE=$AEGIS_MODE（支持: vanilla | aegis | full）" >&2
      exit 1
      ;;
  esac
fi
export DSH_PERMISSION_MODE="${DSH_PERMISSION_MODE:-danger-full-access}"

# 3. 自动加载项目根目录 .env 配置文件（凭据单一真理源）
if [[ -f "$AEGIS_ROOT/.env" ]]; then
  set -a
  source "$AEGIS_ROOT/.env"
  set +a
fi

# 4. 允许 Node.js 识别系统 http_proxy / https_proxy 环境变量用于大模型通讯
export NODE_USE_ENV_PROXY="${NODE_USE_ENV_PROXY:-1}"
