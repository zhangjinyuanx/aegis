#!/usr/bin/env bash
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/runtime.sh"
cd "$AEGIS_ROOT"
exec node scripts/pi-import-harness-credentials.mjs
