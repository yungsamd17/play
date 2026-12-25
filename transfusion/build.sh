#!/bin/sh
# Build Transfusion: Blood tests, WASM compile, single-file HTML embed.
# Output: dist/index.html in this folder.
set -eu
cd "$(dirname "$0")"
export PATH="$HOME/.blood/bin:$PATH"

if ! command -v blood >/dev/null 2>&1; then
  echo "blood not found. Install it first:" >&2
  echo "  curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh" >&2
  echo "  sh install.sh --version 0.0.22" >&2
  echo "  export PATH=\"\$HOME/.blood/bin:\$PATH\"" >&2
  exit 1
fi

echo "== blood test"
blood test

echo "== blood build (wasm32-unknown-unknown, cdylib)"
blood build transfusion --target wasm32-unknown-unknown --emit cdylib --release -o game.wasm

echo "== embed wasm into single-file HTML"
mkdir -p dist
python3 - <<'PY'
import base64, pathlib
root = pathlib.Path.cwd()
wasm = (root / "game.wasm").read_bytes()
shell = (root / "shell.html").read_text()
assert "__WASM_BASE64__" in shell
html = shell.replace("__WASM_BASE64__", base64.b64encode(wasm).decode())
out = root / "dist" / "index.html"
out.write_text(html)
print(f"wrote {out} ({len(html)} bytes)")
print(f"game.wasm {len(wasm)} bytes")
PY
echo "done"
