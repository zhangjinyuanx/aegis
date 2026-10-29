#!/usr/bin/env bash
# Shared environment for the project-local Linux runtime.
AEGIS_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$AEGIS_ROOT/.runtime/node/bin:$AEGIS_ROOT/node_modules/.bin:$PATH"
export DSH_HOME="$AEGIS_ROOT/.dsh"
export PI_CODING_AGENT_DIR="${AEGIS_PI_AGENT_DIR:-$AEGIS_ROOT/.runtime/pi-agent}"
export PI_SUBAGENTS_TEMP_ROOT="${AEGIS_PI_TEMP_ROOT:-$AEGIS_ROOT/.runtime/pi-subagents}"
export npm_config_cache="$AEGIS_ROOT/.runtime/npm-cache"
export NODE_USE_ENV_PROXY="${NODE_USE_ENV_PROXY:-1}"
if [[ ! -x "$AEGIS_ROOT/.runtime/node/bin/node" ]]; then
  echo "Linux Node.js is missing; run bash scripts/install-runtime.sh; see docs/pi-deployment.md." >&2
  return 1
fi
