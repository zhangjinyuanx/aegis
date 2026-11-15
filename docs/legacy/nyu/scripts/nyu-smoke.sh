#!/usr/bin/env bash
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/runtime.sh"
cd "$AEGIS_ROOT"
run_name="smoke-$(date -u +%Y%m%dT%H%M%SZ)-$$"
log_root="$AEGIS_ROOT/.runtime/nyuctf-baseline/logs"
timeout --signal=INT --kill-after=20s 600s ./scripts/nyu-baseline.sh \
  --dataset "$AEGIS_ROOT/.runtime/nyuctf-baseline/dataset/development_dataset.json" \
  --challenge 2013q-msc-networking_1 --model deepseek-flash \
  --container-image nyuctf-smoke:local --network nyuctf-smoke \
  --max-rounds 7 --logdir "$log_root" --name "$run_name" --disable-markdown
"$AEGIS_ROOT/.runtime/nyuctf-baseline/venv/bin/python" - "$log_root/$run_name/2013q-msc-networking_1.json" <<'PY'
import json,sys
from pathlib import Path
p=Path(sys.argv[1]);d=json.loads(p.read_text())
print(json.dumps({'log':str(p),'solved':d['solved'],'finish_reason':d['finish_reason'],
                 'model_calls':d['rounds'],'total_tokens':d['total_tokens'],
                 'seconds':round(d['runtime']['total'],2)},indent=2))
sys.exit(0 if d['solved'] else 2)
PY
