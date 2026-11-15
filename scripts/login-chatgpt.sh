#!/usr/bin/env bash
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/runtime.sh"
cd "$AEGIS_ROOT"
exec node "$AEGIS_ROOT/scripts/login-chatgpt.mjs" "$@"
