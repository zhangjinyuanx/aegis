#!/usr/bin/env bash
set -euo pipefail
AEGIS_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ $# -eq 0 ]]; then
  exec "$AEGIS_ROOT/scripts/dsh.sh" web --no-open
else
  exec "$AEGIS_ROOT/scripts/dsh.sh" "$@"
fi
