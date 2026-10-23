#!/usr/bin/env bash
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/runtime.sh"
cd "$AEGIS_ROOT"
exec "$AEGIS_ROOT/.runtime/node/bin/node" "$AEGIS_ROOT/scripts/login-chatgpt.mjs" "$@"
