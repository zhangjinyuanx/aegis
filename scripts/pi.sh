#!/usr/bin/env bash
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/runtime.sh"
cd "$AEGIS_ROOT"
node scripts/pi-setup.mjs --quiet
exec node node_modules/@earendil-works/pi-coding-agent/dist/cli.js "$@"
