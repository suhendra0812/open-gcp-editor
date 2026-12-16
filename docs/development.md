# Development

## Repository layout

```
crates/gcp-core/          Core logic (pure Rust, tested): gcp_list.txt format,
                          CSV import, projections, EXIF GPS and orientation,
                          photo ranking, TIFF decoding, target detection,
                          messages
crates/gcp-wasm/          WebAssembly bindings for the browser (JSON in/out)
web/                      UI (plain HTML/CSS/JS, no bundler); text in web/i18n.js
plugin/open-gcp-editor/   WebODM plugin wrapper (manifest, plugin.py, API, template)
desktop/                  Desktop app (Tauri 2) around the same web/ folder
scripts/                  Build and version scripts
docs/                     Documentation
```

## Setup

```powershell
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked
```

The `wasm-bindgen-cli` version must match `wasm-bindgen` in
`crates/gcp-wasm/Cargo.toml` exactly.

## Test

```powershell
cargo test -p gcp-core
```

## Build the WebODM plugin

```powershell
pwsh scripts/build-plugin.ps1
```

The result is `dist/open-gcp-editor.zip`. On Linux/macOS use
`scripts/build-plugin.sh` (the release workflow uses this one). Both scripts
append `?v=<version>` to the files the editor page loads, so browsers do not
mix a new page with cached scripts after an update.

## Run locally without WebODM

```powershell
pwsh scripts/build-plugin.ps1 -Dev
py -m http.server 8000 -d web
```

Open http://localhost:8000. `-Dev` also puts the WASM in `web/pkg`.

For the desktop app, see [Desktop app](desktop.md#build).

## Translations

UI text lives in `web/i18n.js` (English and Indonesian); messages from the
Rust core use the `tr!` macro in `crates/gcp-core/src/i18n.rs`. Both follow
the language picked in the editor.

## Versions and releases

Versions follow [Semantic Versioning](https://semver.org) and are recorded in
[CHANGELOG.md](../CHANGELOG.md). The version number lives in `Cargo.toml`,
`plugin/open-gcp-editor/manifest.json` and `desktop/Cargo.toml`; a script
changes all of them:

```powershell
pwsh scripts/bump-version.ps1 0.7.0
```

Then move the `[Unreleased]` notes in the changelog to the new version,
commit, and push the tag:

```powershell
git commit -am "chore: release v0.7.0"
git tag -a v0.7.0 -m "v0.7.0"
git push --follow-tags
```

GitHub Actions runs the tests on every push to `main` (`ci.yml`). Every `v*`
tag triggers `release.yml`, which checks that the tag matches the project
version, builds the plugin zip, and publishes a GitHub Release with
`open-gcp-editor-vX.Y.Z.zip`. It then builds the desktop app on Windows,
Linux and macOS and attaches the installers to the same release.
