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

### Release checksums

After the desktop builds, `release.yml` adds `SHA256SUMS` to the release,
with the SHA-256 checksum of the plugin zip and every installer. It runs
even when one desktop build failed, and re-running it replaces the file.

To sign the list, create a GPG key for releases (once) and store it as
repository secrets under **Settings → Secrets and variables → Actions**:

```sh
gpg --quick-generate-key "Open GCP Editor releases" ed25519 sign 3y
gpg --armor --export-secret-keys "Open GCP Editor releases"   # GPG_PRIVATE_KEY
gpg --armor --export "Open GCP Editor releases" > docs/release-key.asc
```

| Secret | Value |
| --- | --- |
| `GPG_PRIVATE_KEY` | The armored private key |
| `GPG_PASSPHRASE` | Its passphrase (leave unset for a key without one) |

Commit `docs/release-key.asc` so users can verify `SHA256SUMS.asc` (see
[Desktop app](desktop.md#verify-a-download)). Without the secret,
`SHA256SUMS` is published unsigned. Keep a backup of the private key
outside GitHub: secrets cannot be read back.

The installers themselves are not code-signed yet. Windows needs a code
signing certificate kept in a hardware or cloud key store, and macOS an
Apple Developer ID; Tauri can sign with either (`bundle.windows.signCommand`,
`APPLE_CERTIFICATE`) once one is available.
