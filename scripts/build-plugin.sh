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

# WebODM loads index.html with ?v=<version>, but the files it loads keep
# their plain URLs, so after an upgrade browsers can mix a new index.html
# with a cached app.js, i18n.js or style.css. Give each one the version too.
version=$(sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([^"]*\)".*/\1/p' "plugin/$plugin/manifest.json")
[[ -n "$version" ]] || { echo "build-plugin: no version in manifest.json" >&2; exit 1; }
stamp() { # file, then the references to version, each ending in its quote
  local path="$stage/public/$1" text ref
  text=$(<"$path"); shift
  for ref in "$@"; do
    [[ "$text" == *"$ref"* ]] || { echo "build-plugin: $ref not found in $path" >&2; exit 1; }
    text=${text//"$ref"/"${ref%?}?v=$version${ref: -1}"}
  done
  printf '%s\n' "$text" > "$path"
}
stamp index.html 'href="vendor/leaflet/leaflet.css"' 'href="style.css"' \
  'src="vendor/leaflet/leaflet.js"' 'src="app.js"'
stamp app.js "'./pkg/gcp_wasm.js'" "'./i18n.js'" "'./pkg/gcp_wasm_bg.wasm'"

if [[ "${1:-}" == "--dev" ]]; then
  rm -rf web/pkg
  cp -R "$stage/public/pkg" web/pkg
fi

(cd dist/staging && zip -qr "../$plugin.zip" "$plugin")
echo "Plugin built: dist/$plugin.zip"
