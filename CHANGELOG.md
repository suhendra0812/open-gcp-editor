# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

### Fixed
- GNSS warnings read correctly for one point ("1 point is not RTK fixed").

## [0.13.0] - 2026-12-17

### Added
- Importing a CSV warns about weak GNSS points: fix type other than 4
  (RTK fixed), horizontal RMS above 5 cm, vertical RMS above 10 cm, or PDOP
  above 3, using the `*_fixtype`, `*_h_rms`, `*_v_rms` and `*_pdop` columns of
  ESRI Field Maps / Survey123 exports. The warnings name the lines; the
  points still import.

## [0.12.0] - 2026-12-16

### Added
- The GCP list in the side panel can be resized by dragging the line above
  its heading (upward) or above the export options (downward). By default it
  keeps at least three rows visible and the side panel scrolls instead, with
  the export button always in view.
- Releases include `SHA256SUMS` with the checksum of every asset, signed with
  GPG (`SHA256SUMS.asc`) when the release key is set up. See
  `docs/desktop.md` for verifying a download.

### Changed
- The README is now a short overview; the detailed documentation moved to
  `docs/` (user guide, target suggestions, WebODM plugin, desktop app,
  projections, development).

## [0.11.0] - 2026-12-16

### Added
- Export projection: `gcp_list.txt` (and `icp_list.txt`) are written by
  default in the WGS 84 / UTM zone of the geotagged photos, the system ODM
  outputs in, with X/Y converted from the GCP projection. The GCP
  projection, WGS 84 or another supported projection can be picked instead.
- Independent check points (ICP): each point can be a GCP or an ICP, from a
  tag in the checklist or the edit dialog; ICPs are drawn as diamonds. ICPs
  are left out of `gcp_list.txt` (ODM would use them as control) and exported
  to `icp_list.txt` in the same format. **Open gcp_list.txt** takes both
  files at once and opens points from `icp_list.txt` as ICPs.
- The side panel and the photo strip can be resized by dragging their edge
  (or with the arrow keys once focused); double-click resets them. The sizes
  are kept for the next visit.

### Fixed
- CSV import recognises prefixed coordinate columns, such as
  `esrignss_latitude`, `esrignss_longitude` and `esrignss_altitude` from Esri
  Field Maps / Survey123 GNSS exports. An exact header (`lat`, `longitude`, …)
  still wins over a prefixed one.

## [0.10.1] - 2026-12-16

### Fixed
- WebODM plugin: after an upgrade, the browser could keep the previous
  version's scripts and styles with the new page, which hid new buttons such
  as **Find target**. Every file the page loads now carries the version.

## [0.10.0] - 2026-12-16

### Added
- **Find on all photos**: looks for the selected GCP's target on every nearby
  photo that is not marked yet, outlines the photos with a suggestion, and
  opens them one by one for review. Enter accepts a suggestion and opens the
  next photo, Esc skips it.

## [0.9.0] - 2026-12-16

### Added
- Target suggestions: opening a photo for an unmarked GCP estimates where the
  GCP should be (GPS, height above take-off, gimbal heading and pitch, focal
  length from EXIF/DJI XMP), finds the checkerboard target there with a
  checker-corner detector, zooms to it and suggests its centre. Enter or a
  click accepts it, Esc dismisses it. **Find target** (F) searches the visible
  area for photos without that metadata.

## [0.8.0] - 2026-12-16

### Added
- Desktop app for Windows, Linux and macOS (Tauri 2), built from the same
  `web/` folder. **Export gcp_list.txt** opens a native save dialog there.
  Releases attach the installers (Windows setup, Linux .deb and AppImage,
  macOS .dmg) next to the plugin zip.

## [0.7.0] - 2026-12-16

### Added
- English interface, alongside Indonesian. English is the default; inside
  WebODM the editor follows WebODM's language (the plugin passes it as
  `?lang=`, and the editor also reads the WebODM page's language). An EN/ID
  selector in the editor overrides it and is remembered in the browser.
- Error messages from the Rust core follow the same language (`tr!` macro,
  `setLanguage` in WebAssembly).

### Changed
- New layout: a left rail with the data sources and a GCP checklist, the
  map/photo viewer on the right, and the nearest photos in a horizontal strip
  below it. Each GCP shows its progress as a ground target that fills a
  quarter per marked photo and turns green at three. New palette and type,
  and layouts for tablet and phone widths.
- **Clear** moved next to the photo count.
- README and CHANGELOG are now in English.

## [0.6.0] - 2026-12-16

### Added
- TIFF photos can be opened and marked in every browser, including 16-bit,
  float and multispectral TIFFs. A TIFF decoder in WebAssembly (the `tiff`
  crate) supports LZW, Deflate, PackBits and JPEG, and stretches data that is
  not 8-bit (2nd–98th percentile) so it is visible. TIFF thumbnails are made
  in the browser when needed.

### Changed
- The plugin zip grew from about 200 KB to about 310 KB because of the TIFF
  decoder.

## [0.5.0] - 2026-12-16

### Added
- EXIF orientation support (values 2–8): photos are shown upright, while marks
  are stored and exported in the file's raw pixels, as ODM reads them.
  Previously, marks on rotated photos went into `gcp_list.txt` at the wrong
  position. The viewer title names the photo's orientation.

## [0.4.0] - 2026-12-15

### Added
- **Add folder** (every photo in a folder and its subfolders) and **Add
  photos** (individual files). Both can be repeated for several folders and
  always add to the list; duplicate names and non-photo files are skipped with
  a note. A **Clear** button, and the source folder shown when hovering a
  thumbnail.

### Fixed
- Photos from WebODM: a 404 from the plugin endpoint is now explained. When the
  endpoint is not active yet (old plugin code still loaded), the editor asks
  for a WebODM restart. A missing task and denied access get their own
  messages.
- The plugin declares that it needs a restart (`requires_restart`), so WebODM
  shows a restart notice after installation.

## [0.3.0] - 2026-12-15

### Added
- Use photos straight from a WebODM project/task (a **from WebODM** button,
  shown only inside WebODM). A new plugin endpoint
  `GET /api/plugins/open-gcp-editor/task/<id>/images` lists a task's photos.
  EXIF is read with HTTP Range requests, and thumbnails use WebODM's endpoint.

## [0.2.0] - 2026-12-15

### Added
- A `LICENSE` file with the full GNU AGPL v3.0 text.
- Map tab (Leaflet): GCPs coloured by marking progress, photo GPS positions,
  the search radius, selecting GCPs and opening photos from the map,
  OpenStreetMap and Esri satellite basemaps.
- Create GCPs by clicking the map, and edit (name/X/Y/Z) or delete GCPs. Marks
  on photos are renamed or deleted with them.

### Fixed
- Buttons hidden with the `hidden` attribute no longer stay visible.

## [0.1.0] - 2026-12-15

### Added
- Rust core `gcp-core`: read/write `gcp_list.txt`, WGS84, UTM, DGN95 TM-3 and
  `+proj=tmerc` projections, GPS from EXIF, photos ranked by distance.
- WebAssembly bindings `gcp-wasm` and a web UI: mark GCPs on photos with
  zoom/pan, export and open `gcp_list.txt`, session saved in the browser.
- CSV import dialog: delimiter and header detection, choosing the Name/X/Y/Z
  columns, a table preview, a sample coordinate conversion, and a warning for
  swapped X/Y.
- Indonesian error messages.
- A WebODM plugin installed from a zip file.
