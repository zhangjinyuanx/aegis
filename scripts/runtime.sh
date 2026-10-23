#!/usr/bin/env bash
# Shared environment for the project-local Linux runtime.
AEGIS_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$AEGIS_ROOT/.runtime/node/bin:$AEGIS_ROOT/node_modules/.bin:$PATH"
export DSH_HOME="$AEGIS_ROOT/.dsh"
export npm_config_cache="$AEGIS_ROOT/.runtime/npm-cache"
if [[ ! -x "$AEGIS_ROOT/.runtime/node/bin/node" ]]; then
  echo "Linux Node.js is missing; see docs/harness-deployment.md." >&2
  return 1
fi
