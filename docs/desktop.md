# Desktop app

The desktop app is the same editor without WebODM: photos come from your
disk, **Export gcp_list.txt** opens a save dialog, and work is kept between
sessions like in a browser. The map basemaps still need an internet
connection.

## Install

Each [release](https://github.com/suhendra0812/open-gcp-editor/releases) has
installers next to the plugin zip:

| System | File |
| --- | --- |
| Windows 10/11 (x64) | `open-gcp-editor-vX.Y.Z-windows-x64-setup.exe` |
| Linux (x86-64) | `open-gcp-editor-vX.Y.Z-linux-amd64.deb` or `…-linux-x86_64.AppImage` |
| macOS (Apple silicon) | `open-gcp-editor-vX.Y.Z-macos-arm64.dmg` |

The installers are not code-signed yet. Windows SmartScreen may say the app
is unrecognised (choose **More info → Run anyway**); on macOS, right-click the
app and choose **Open** the first time. The Windows installer installs for
the current user, without administrator rights, and uses the WebView2 runtime
that ships with Windows 10/11.

## Verify a download

Each release also has `SHA256SUMS`, the SHA-256 checksum of every file in
it, and `SHA256SUMS.asc`, a GPG signature of that list once the release
key is set up (see [Development](development.md#release-checksums)).

Check a file against the list. On Linux or macOS:

```sh
sha256sum -c SHA256SUMS --ignore-missing
```

On Windows (PowerShell), compare the output with the file's line in
`SHA256SUMS`:

```powershell
Get-FileHash open-gcp-editor-vX.Y.Z-windows-x64-setup.exe -Algorithm SHA256
```

To check that the list itself comes from the project, import the release
key from `docs/release-key.asc` in the repository, then:

```sh
gpg --import release-key.asc
gpg --verify SHA256SUMS.asc SHA256SUMS
```

## Build

Install the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)
and the Tauri CLI, build the WASM into `web/pkg`, then build the app:

```powershell
cargo install tauri-cli --version "^2" --locked
pwsh scripts/build-plugin.ps1 -Dev
cd desktop
cargo tauri dev      # run it
cargo tauri build    # installers in desktop/target/release/bundle
```

`desktop/` is a separate Cargo workspace, so `cargo test` at the root does not
build Tauri. The app icons in `desktop/icons` are made from
`desktop/app-icon.png` with `cargo tauri icon app-icon.png`.
