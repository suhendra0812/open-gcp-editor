# Open GCP Editor

An open source editor for marking *ground control points* (GCPs) on drone
photos and exporting `gcp_list.txt` for [WebODM](https://webodm.org) / ODM.
It runs as a WebODM plugin, as a desktop app on Windows, Linux and macOS, or
in a plain browser. The core is written in Rust and runs as WebAssembly.

## Features

- Import GCP coordinates from CSV/TXT, with automatic column detection, or
  add points on the map.
- Add photos from disk or straight from a WebODM task; GPS is read from EXIF.
- See the photos nearest to each GCP, and mark it with a click.
- Target suggestions: the editor finds checkerboard targets on the photos,
  also on all nearby photos at once, for you to accept or correct.
- Independent check points (ICP), exported apart from `gcp_list.txt`.
- Export in the photos' UTM zone, the GCP projection or another one.
- JPG, PNG and TIFF photos (multispectral, thermal, 16-bit).
- English and Indonesian interface.

## Install

- **WebODM:** download `open-gcp-editor-vX.Y.Z.zip` from the
  [releases](https://github.com/suhendra0812/open-gcp-editor/releases), load it
  in **Administration → Plugins**, then restart WebODM.
  See [WebODM plugin](docs/webodm.md).
- **Desktop:** download the installer for your system from the same release.
  See [Desktop app](docs/desktop.md).

## Quick start

1. Set **Projection** to the coordinate system of your GCP survey, for
   example `EPSG:32748`.
2. **Load GCP coordinates** from a CSV/TXT file.
3. Add the drone photos.
4. Pick a GCP, open a nearby photo, and accept the suggested target or click
   the target yourself. Mark each GCP on at least 3 photos.
5. **Export gcp_list.txt** and upload it with the photos when creating a task
   in WebODM.

## Documentation

- [User guide](docs/user-guide.md)
- [Target suggestions](docs/target-suggestions.md)
- [WebODM plugin](docs/webodm.md)
- [Desktop app](docs/desktop.md)
- [Projections](docs/projections.md)
- [Development](docs/development.md): building, testing and releases
- [Changelog](CHANGELOG.md)

## Development

```powershell
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked
cargo test -p gcp-core
pwsh scripts/build-plugin.ps1        # dist/open-gcp-editor.zip
```

See [Development](docs/development.md) for running it locally, the desktop
build and releases.

## Roadmap

- Detection of other target shapes (crosses, circles)
- Code-signed desktop installers (Windows, macOS)

## License

[GNU Affero General Public License v3.0 or later](LICENSE)
(`AGPL-3.0-or-later`), the same as WebODM.

Bundled third-party library: [Leaflet](https://leafletjs.com) 1.9.4 in
`web/vendor/leaflet/` (BSD 2-Clause, see `web/vendor/leaflet/LICENSE`).
