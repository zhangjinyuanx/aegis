#!/usr/bin/env bash
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/runtime.sh"
cd "$AEGIS_ROOT"
node "$AEGIS_ROOT/scripts/harness-setup.mjs" >/dev/null
exec node "$AEGIS_ROOT/node_modules/@deepseek-ai/dsh/lib/bin.js" "$@"
