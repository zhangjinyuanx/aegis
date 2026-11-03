#!/usr/bin/env bash
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/runtime.sh"
cd "$AEGIS_ROOT"
"$AEGIS_ROOT/.runtime/node/bin/node" "$AEGIS_ROOT/scripts/harness-setup.mjs" >/dev/null
exec "$AEGIS_ROOT/.runtime/node/bin/node" "$AEGIS_ROOT/node_modules/@deepseek-ai/dsh/lib/bin.js" "$@"
