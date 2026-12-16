# Open GCP Editor

An open source editor for marking *ground control points* (GCPs) on drone
photos and exporting `gcp_list.txt` for [WebODM](https://webodm.org) / ODM.
The core is written in Rust and runs in the browser as WebAssembly. The editor
installs as a WebODM plugin from a zip file, runs as a desktop app on
Windows, Linux and macOS, and also runs in a plain browser.

The interface is available in English and Indonesian (see [Language](#language)).

## Layout

```
crates/gcp-core/          Core logic (pure Rust, tested): gcp_list.txt format,
                          CSV import, UTM / TM-3 projections, EXIF GPS and
                          orientation, photo ranking, TIFF decoding, messages
crates/gcp-wasm/          WebAssembly bindings for the browser (JSON in/out)
web/                      UI (plain HTML/CSS/JS, no bundler); text in web/i18n.js
plugin/open-gcp-editor/   WebODM plugin wrapper (manifest, plugin.py, API, template)
desktop/                  Desktop app (Tauri 2) around the same web/ folder
scripts/                  Build and version scripts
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
`scripts/build-plugin.sh`.

### Install in WebODM

1. Sign in to WebODM as an administrator.
2. Open **Administration → Plugins → Load Plugin (.zip)** and pick
   `open-gcp-editor.zip`.
3. **Restart WebODM.** With the WebODM installer, quit it and start it again;
   with Docker, run `./webodm.sh restart`.
4. **Open GCP Editor** appears in the sidebar.

To update, remove the old version first (or use upgrade mode), then restart
WebODM again.

## Desktop app

Each release has installers next to the plugin zip:

| System | File |
| --- | --- |
| Windows 10/11 (x64) | `open-gcp-editor-vX.Y.Z-windows-x64-setup.exe` |
| Linux (x86-64) | `open-gcp-editor-vX.Y.Z-linux-amd64.deb` or `…-linux-x86_64.AppImage` |
| macOS (Apple silicon) | `open-gcp-editor-vX.Y.Z-macos-arm64.dmg` |

The desktop app is the same editor without WebODM: photos come from your disk,
**Export gcp_list.txt** opens a save dialog, and work is kept between sessions
like in a browser. The map basemaps still need an internet connection.

The installers are not code-signed yet. Windows SmartScreen may say the app is
unrecognised (choose **More info → Run anyway**); on macOS, right-click the app
and choose **Open** the first time. The Windows installer installs for the
current user, without administrator rights, and uses the WebView2 runtime that
ships with Windows 10/11.

To build it yourself, install the
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) and the Tauri
CLI, build the WASM into `web/pkg`, then build the app:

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

## Run locally without WebODM

```powershell
pwsh scripts/build-plugin.ps1 -Dev
py -m http.server 8000 -d web
```

Open http://localhost:8000.

## Workflow

The left rail holds the data and the GCP checklist; the right side shows the
map or the photo being marked, with the photos nearest to the selected GCP in
a strip below it.

1. Set **Projection** to the coordinate system of the GCP survey, for example
   `EPSG:32748` (UTM 48S) or `EPSG:23834` (DGN95 TM-3 48.2).
2. **Load GCP coordinates** from a CSV/TXT file. In the import dialog:
   - the delimiter (comma, semicolon, tab, spaces) and the header row are
     detected, and can be changed;
   - choose the columns for **Name**, **X** (easting/longitude), **Y**
     (northing/latitude) and **Z** (elevation). The first guess comes from the
     header names (English or Indonesian), also with a prefix such as
     `esrignss_longitude` or `gps_lat` from GNSS survey apps, or from the
     column contents. Names can be generated (`GCP1`, `GCP2`, …) and Z can
     be left out (0);
   - the preview highlights the chosen columns and shows the first point
     converted to latitude/longitude, with a map link. A warning appears when
     X/Y look swapped or the projection looks wrong.

   Or create GCPs directly on the **map** (see below).
3. Add drone photos. GPS positions are read from EXIF.
   - **Add photos**: pick one or more files.
   - **Add folder**: every JPG/TIFF/PNG photo in a folder, subfolders included;
     other files are skipped.
   - Both can be repeated for other folders, and always add to the list.
     `gcp_list.txt` identifies photos by file name only, so a photo whose name
     is already in the list is skipped (the status line names it). **Clear**
     empties the photo list and keeps the marks.
   - Inside WebODM, **Use photos from WebODM** uses the photos already uploaded
     to a task, without uploading them again (see below).
4. Pick a GCP in the checklist or on the map: the strip shows the photos within
   the search radius, nearest first.
5. Open a photo. For checkerboard targets the editor usually zooms straight to
   the target and suggests its centre (see [Target suggestions](#target-suggestions));
   press Enter or click the suggestion to accept it, or click the right spot
   yourself. Mark each GCP on at least 3 photos: its target icon fills a
   quarter per photo and turns green at three.
6. **Export gcp_list.txt** and upload it with the photos when creating a task in
   WebODM. **Export projection** picks the coordinate system of the file:
   - **Same as the photos** (default): the WGS 84 / UTM zone around the
     geotagged photos, e.g. `EPSG:32748`, the system ODM writes its outputs
     in. Without geotagged photos the GCP projection is used.
   - **Same as the GCP coordinates**: the projection set above, unchanged.
   - **WGS 84 longitude/latitude** (`EPSG:4326`), or **Other…** for any
     supported projection (see [Projections](#supported-projections)).

   X and Y are converted; Z is written as it is, since every supported
   system is on the WGS84 ellipsoid. The choice is remembered in the browser.

### Check points (ICP)

Each point is a **GCP** (ground control point) or an **ICP** (independent
check point). Click the small `GCP`/`ICP` tag next to a point in the
checklist to switch it, or pick the type in the point's edit dialog. Check
points are shown as diamonds in the checklist and on the map.

ODM uses every point in `gcp_list.txt` as control, so check points are left
out of it. **Export** saves them to `icp_list.txt` instead, in the same
format, to measure the accuracy of the result against points that did not
shape it. To continue later, pick `gcp_list.txt` and `icp_list.txt` together
in **Open gcp_list.txt**: points from a file named like `icp_list.txt` open
as check points.

Work is saved in the browser (localStorage), but photos have to be added again
after the page is reopened.

### Photos from a WebODM project

**Use photos from WebODM** only appears when the editor is opened from the
plugin inside WebODM. Projects and tasks come from the WebODM API with the
signed-in user's permissions, and only tasks with photos are listed.

- Photo names come from the plugin endpoint
  `GET /api/plugins/open-gcp-editor/task/<task id>/images`, because WebODM has
  no API that lists a task's photos. Access follows the task's project.
- GPS is read from the first 512 KB of each photo (HTTP Range, 6 photos at a
  time). Thumbnails are made by the WebODM server, and full-resolution photos
  are only downloaded when opened.
- Imported tasks (no original photos on the server) cannot be used; the editor
  says so.
- Loading a task replaces the photos currently in the list.
- **Restart WebODM after installing or updating the plugin.** WebODM loads the
  plugin's Python code once per process, while the web files are read from
  disk. Without a restart the new editor appears but the photo list endpoint
  does not exist yet, and the editor shows a message asking for a restart.

### TIFF photos

TIFF photos (multispectral bands, thermal, 16-bit RGB) are decoded in the
browser by WebAssembly, since most browsers cannot show TIFF.

- Supported: 8/16/32-bit integer or float samples; uncompressed, LZW, Deflate,
  PackBits and JPEG compression. One or two samples per pixel show as grey;
  with three or more, the first three show as RGB.
- Data that is not 8-bit is stretched between the 2nd and 98th percentile so
  it is visible; the pixel values themselves are not changed.
- TIFF photos are shown in their raw pixel grid, without applying the
  Orientation tag, so marks match what ODM reads.
- Thumbnails are made one at a time in the browser. For WebODM tasks the
  server's thumbnail is tried first; a TIFF is only decoded in the browser when
  the server cannot make one (this downloads the whole file).

### Layout

Drag the edge between the side panel and the map/photo to make the panel
wider or narrower, and the top edge of the photo strip to make the
thumbnails bigger or smaller (the map or photo takes the rest). Once a
handle has focus, the arrow keys move it too (Shift for bigger steps), and
a double-click or Enter puts it back to its default size. The sizes are
remembered in the browser.

### Target suggestions

When a photo is opened for a GCP that is not marked on it yet, the editor
estimates where the GCP should appear and looks for a checkerboard target
there (two black and two white quadrants, the common survey target):

- **Estimate.** From the photo's GPS position, height above take-off
  (`RelativeAltitude`), camera heading and pitch (`GimbalYawDegree`,
  `GimbalPitchDegree`, as written by DJI drones) and the 35 mm equivalent focal
  length in EXIF. Without a height above take-off, GPS altitude minus the GCP's
  Z is used, which is only right when both use the same vertical datum. The
  search area is 8 m plus 8% of the distance from the point below the drone,
  to cover GPS and compass error: drone GPS without RTK is often 3–9 m off.
- **Search.** A checker-corner detector (ChESS-style, no trained model) scans
  that area at a few scales, keeps points that look like a checker at three
  ring sizes (leaves, roof edges and paving rarely do), and refines the
  strongest, highest-contrast one to sub-pixel accuracy.
  The editor zooms to it and draws a yellow dashed ring with the GCP name and a
  question mark; the status line gives the match score.
- **Accept or not.** Enter, or a click on the ring, marks the GCP there. Esc
  dismisses it; clicking anywhere else marks that spot as usual.
- **No target found** where the GCP should be: the editor zooms to the
  dashed search area so you can mark it by hand.
- **Find target** (or F) searches the visible area when you are zoomed in, or
  the estimated area otherwise. Use it for photos without heading or height
  data (other drones, edited photos), or after panning to a target.
- **Find on all photos** (above the photo strip) searches every nearby photo
  that does not have the selected GCP marked yet, outlines the photos with a
  suggestion in dashed yellow, and opens the first. Enter accepts a suggestion
  and opens the next photo, Esc skips it. On the DJI survey below it checked
  40 photos in about 5 seconds; accepting all 15 suggestions for one GCP gave
  marks within 1 pixel of the hand marks.

On a DJI Mavic 3 survey (4000 × 3000 photos from 120 m, targets about 27
pixels wide) the suggestion was within 1 pixel of the hand-marked centre
(median 0.4) in 47 of 52 photos; 3 were on another object and 2 got none.

A suggestion is only a suggestion: check it, especially for targets that are
not checkerboards (crosses, circles, painted marks), which the detector does
not look for, and near other checker-like patterns such as paving or solar
panels.

### Photo orientation (EXIF)

Photos with an EXIF Orientation other than 1 (rotated or mirrored, common for
phone cameras or photos rotated in another app) are shown upright, and the
viewer title names the orientation. Marks are still stored and exported in the
file's raw pixel grid, because ODM/OpenSfM read photos without applying EXIF
orientation (`IMREAD_IGNORE_ORIENTATION`). Clicks on the upright photo are
converted automatically.

### Map

The **Map** tab shows every GCP and the GPS position of every photo:

- GCP colours show progress: orange (not marked yet), yellow (1–2 photos),
  green (3 or more photos). The selected GCP has a dashed circle showing the
  photo search radius.
- Teal photo points are within the radius of the selected GCP. Click a photo
  point to open it in the **Photo** tab.
- Click a GCP to select it, then click it again (or double-click it in the
  checklist) to edit its name, X, Y, Z, or delete it. Marks on photos are
  renamed or deleted with it.
- **Add GCP**, then click the map: X/Y are filled in from the clicked point in
  the active projection. Replace them with surveyed coordinates when you have
  them. Press Esc to stop.
- Basemaps: OpenStreetMap or Esri satellite imagery; both need an internet
  connection. Check each provider's terms for commercial or heavy use.

## Language

The interface is in English or Indonesian, and error messages from the Rust
core follow the same setting. The language is chosen in this order:

1. the language picked in the editor (the EN/ID selector at the top of the
   rail), which is remembered in the browser;
2. inside WebODM, the language of WebODM itself: the plugin passes it to the
   editor (`?lang=`), and the editor also reads the WebODM page's language;
3. the browser's language.

Any language other than Indonesian falls back to English. To follow WebODM
again after picking a language, pick the same language as WebODM, or clear the
site data in the browser.

UI text lives in `web/i18n.js`; core messages use the `tr!` macro in
`crates/gcp-core/src/i18n.rs`.

## Supported projections

- WGS84 geographic: `EPSG:4326`, `WGS84`, `+proj=longlat`
- WGS84 UTM: `EPSG:326zz` / `EPSG:327zz`, `WGS84 UTM 48S`, `+proj=utm +zone=48 +south`
- DGN95 / Indonesia TM-3: `EPSG:23830` – `EPSG:23845`
- any `+proj=tmerc ...` (WGS84 datum)

Other systems need a full projection library (for example the `proj4rs` crate).

## Versions and releases

Versions follow [Semantic Versioning](https://semver.org) and are recorded in
[CHANGELOG.md](CHANGELOG.md). The version number lives in `Cargo.toml` and
`plugin/open-gcp-editor/manifest.json` and `desktop/Cargo.toml`; a script
changes all of them:

```powershell
pwsh scripts/bump-version.ps1 0.7.0
```

Then move the `[Unreleased]` notes in the changelog to the new version, commit,
and push the tag:

```powershell
git commit -am "chore: release v0.7.0"
git tag -a v0.7.0 -m "v0.7.0"
git push --follow-tags
```

GitHub Actions runs the tests on every push to `main` (`ci.yml`). Every `v*`
tag triggers `release.yml`, which checks that the tag matches the project
version, builds the plugin zip, and publishes a GitHub Release with
`open-gcp-editor-vX.Y.Z.zip`. It then builds the desktop app on Windows, Linux
and macOS and attaches the installers to the same release.

## Roadmap

- Detection of other target shapes (crosses, circles), possibly with a
  self-trained classifier
- Signed desktop installers

## License

[GNU Affero General Public License v3.0 or later](LICENSE)
(`AGPL-3.0-or-later`), the same as WebODM.

Bundled third-party library: [Leaflet](https://leafletjs.com) 1.9.4 in
`web/vendor/leaflet/` (BSD 2-Clause, see `web/vendor/leaflet/LICENSE`).
