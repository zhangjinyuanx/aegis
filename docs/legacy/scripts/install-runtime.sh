#!/usr/bin/env bash
set -euo pipefail
AEGIS_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
AEGIS_NODE_VERSION="v24.21.0"
AEGIS_NODE_ARCHIVE="node-$AEGIS_NODE_VERSION-linux-x64.tar.xz"
if [[ "$(uname -s)" != Linux || "$(uname -m)" != x86_64 ]]; then
  echo "This installer is for Linux x86_64." >&2
  exit 1
fi
mkdir -p "$AEGIS_ROOT/.runtime/downloads"
cd "$AEGIS_ROOT/.runtime/downloads"
curl -fSL --retry 3 "https://nodejs.org/dist/$AEGIS_NODE_VERSION/$AEGIS_NODE_ARCHIVE" -o "$AEGIS_NODE_ARCHIVE"
curl -fsSL --retry 3 "https://nodejs.org/dist/$AEGIS_NODE_VERSION/SHASUMS256.txt" -o SHASUMS256.txt
awk -v archive="$AEGIS_NODE_ARCHIVE" '$2 == archive {print}' SHASUMS256.txt > node.sha256
[[ -s node.sha256 ]]
sha256sum -c node.sha256
tar -xJf "$AEGIS_NODE_ARCHIVE" -C "$AEGIS_ROOT/.runtime"
ln -sfn "node-$AEGIS_NODE_VERSION-linux-x64" "$AEGIS_ROOT/.runtime/node"
"$AEGIS_ROOT/.runtime/node/bin/node" --version
