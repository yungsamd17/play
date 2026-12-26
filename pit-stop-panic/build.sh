#!/bin/sh
# Build Pit Stop Panic: Gleam tests, Gleam to JavaScript, bundle with the
# shell into a single self-contained dist/index.html.
# The pinned Gleam toolchain is downloaded (checksum-verified) when it is
# not already available, so CI needs no workflow change. The JavaScript
# target needs no Erlang.
set -eu
cd "$(dirname "$0")"

GLEAM_VERSION="1.19.2"
GLEAM_SHA256="2ba2afb66ca9f6dcc01a4a6e9169b6942963bad6483bec9571ddc078cfe6f41f"
GLEAM_HOME="${GLEAM_HOME:-$HOME/.local/gleam-$GLEAM_VERSION}"

if [ -x "$GLEAM_HOME/gleam" ]; then
  PATH="$GLEAM_HOME:$PATH"
elif command -v gleam >/dev/null 2>&1 && gleam --version | grep -q "$GLEAM_VERSION"; then
  :
else
  echo "== installing gleam $GLEAM_VERSION"
  archive="gleam-v$GLEAM_VERSION-x86_64-unknown-linux-musl.tar.gz"
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/$archive" \
    "https://github.com/gleam-lang/gleam/releases/download/v$GLEAM_VERSION/$archive"
  echo "$GLEAM_SHA256  $tmp/$archive" | sha256sum -c - >/dev/null
  mkdir -p "$GLEAM_HOME"
  tar --no-same-owner -xzf "$tmp/$archive" -C "$GLEAM_HOME"
  rm -rf "$tmp"
  PATH="$GLEAM_HOME:$PATH"
fi
export PATH
gleam --version

echo "== gleam test (javascript target)"
gleam test --target javascript

echo "== gleam build (javascript target)"
gleam build --target javascript

echo "== bundle shell + game into single-file HTML"
if [ ! -d node_modules ]; then
  npm ci --no-audit --no-fund
fi
mkdir -p dist
./node_modules/.bin/esbuild shell.js --bundle --minify --format=iife \
  --outfile=dist/bundle.js
python3 - <<'PY'
import pathlib
root = pathlib.Path.cwd()
bundle = (root / "dist" / "bundle.js").read_text()
shell = (root / "shell.html").read_text()
assert "/*__BUNDLE__*/" in shell
# A literal </script> inside the bundle would end the tag early.
bundle = bundle.replace("</script", "<\\/script")
html = shell.replace("/*__BUNDLE__*/", bundle)
out = root / "dist" / "index.html"
out.write_text(html)
(root / "dist" / "bundle.js").unlink()
print(f"wrote {out} ({len(html)} bytes)")
PY
echo "done"
