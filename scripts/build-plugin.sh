#!/usr/bin/env bash
# Build the WebODM plugin zip: dist/open-gcp-editor.zip
#
#   scripts/build-plugin.sh          # build the plugin zip
#   scripts/build-plugin.sh --dev    # also put the WASM in web/pkg for local testing
#
# Needs: rustup target add wasm32-unknown-unknown
#        cargo install wasm-bindgen-cli --version <same as crates/gcp-wasm/Cargo.toml>
#        zip
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
plugin=open-gcp-editor
stage="$root/dist/staging/$plugin"
cd "$root"

cargo build -p gcp-wasm --target wasm32-unknown-unknown --release

rm -rf dist/staging "dist/$plugin.zip"
mkdir -p "$stage"
cp -R "plugin/$plugin/." "$stage/"
cp -R web "$stage/public"
rm -rf "$stage/public/pkg"
wasm-bindgen --target web --no-typescript --out-dir "$stage/public/pkg" \
  target/wasm32-unknown-unknown/release/gcp_wasm.wasm

if [[ "${1:-}" == "--dev" ]]; then
  rm -rf web/pkg
  cp -R "$stage/public/pkg" web/pkg
fi

(cd dist/staging && zip -qr "../$plugin.zip" "$plugin")
echo "Plugin built: dist/$plugin.zip"
