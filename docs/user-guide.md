# User guide

The left side panel holds the data and the GCP checklist. The right side shows
the map or the photo being marked, with the photos nearest to the selected GCP
in a strip below it.

## Workflow

1. Set **Projection** to the coordinate system of the GCP survey, for example
   `EPSG:32748` (UTM 48S) or `EPSG:23834` (DGN95 TM-3 48.2). See
   [Projections](projections.md).
2. **Load GCP coordinates** from a CSV/TXT file (see
   [Importing coordinates](#importing-coordinates)), or create GCPs on the
   [map](#map).
3. **Add photos** or **Add folder**, or inside WebODM **Use photos from
   WebODM** (see [Photos](#photos)). GPS positions are read from EXIF.
4. Pick a GCP in the checklist or on the map. The strip shows the photos
   within the search radius, nearest first.
5. Open a photo. For checkerboard targets the editor usually zooms straight to
   the target and suggests its centre (see
   [Target suggestions](target-suggestions.md)). Press Enter or click the
   suggestion to accept it, or click the right spot yourself.
   **Find on all photos** does this for every nearby photo at once.
6. Mark each GCP on at least 3 photos: its icon in the checklist fills a
   quarter per photo and turns green at three.
7. **Export gcp_list.txt** (see [Export](#export)) and upload it with the
   photos when creating a task in WebODM.

Work is saved in the browser (localStorage), but photos have to be added again
after the page is reopened.

## Importing coordinates

**Load GCP coordinates** opens an import dialog for a CSV or TXT file:

- The delimiter (comma, semicolon, tab, spaces) and the header row are
  detected, and can be changed.
- Choose the columns for **Name**, **X** (easting/longitude), **Y**
  (northing/latitude) and **Z** (elevation). The first guess comes from the
  header names (English or Indonesian, also with a prefix such as
  `esrignss_longitude` or `gps_lat` from GNSS survey apps) or from the column
  contents. Names can be generated (`GCP1`, `GCP2`, …) and Z can be left out
  (0).
- The preview highlights the chosen columns and shows the first point
  converted to latitude/longitude, with a map link. A warning appears when
  X/Y look swapped or the projection looks wrong.
- GNSS quality columns from survey apps (ESRI Field Maps, Survey123) are
  checked too, and warn but do not block the import. The columns are
  `fixtype` (4 = RTK fixed is expected), `h_rms` and `v_rms` (warn above
  5 cm and 10 cm), and `pdop` (warns above 3). Each warning names the lines
  it found. The points still import: decide whether to re-survey them.

**Open gcp_list.txt** continues a list made earlier, marks included. Pick
`icp_list.txt` together with it to bring back the check points (see
[Check points](#check-points-icp)).

## Photos

- **Add photos**: pick one or more files.
- **Add folder**: every JPG/TIFF/PNG photo in a folder, subfolders included;
  other files are skipped.
- Both can be repeated for other folders, and always add to the list.
  `gcp_list.txt` identifies photos by file name only, so a photo whose name is
  already in the list is skipped (the status line names it).
- **Clear** empties the photo list and keeps the marks.
- **Use photos from WebODM** uses the photos already uploaded to a WebODM
  task, without uploading them again (see [WebODM plugin](webodm.md)).

### Photo orientation (EXIF)

Photos with an EXIF Orientation other than 1 (rotated or mirrored, common for
phone cameras or photos rotated in another app) are shown upright, and the
viewer title names the orientation. Marks are still stored and exported in the
file's raw pixel grid, because ODM/OpenSfM read photos without applying EXIF
orientation (`IMREAD_IGNORE_ORIENTATION`). Clicks on the upright photo are
converted automatically.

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
  server's thumbnail is tried first; a TIFF is only decoded in the browser
  when the server cannot make one (this downloads the whole file).
- Target suggestions on all photos skip TIFF photos.

## Map

The **Map** tab shows every GCP and the GPS position of every photo:

- GCP colours show progress: orange (not marked yet), yellow (1–2 photos),
  green (3 or more photos). Check points are diamonds. The selected GCP has a
  dashed circle showing the photo search radius.
- Teal photo points are within the radius of the selected GCP. Click a photo
  point to open it in the **Photo** tab.
- Click a GCP to select it, then click it again (or double-click it in the
  checklist) to edit its name, type, X, Y, Z, or delete it. Marks on photos
  are renamed or deleted with it.
- **Add GCP**, then click the map: X/Y are filled in from the clicked point in
  the active projection. Replace them with surveyed coordinates when you have
  them. Press Esc to stop.
- Basemaps: OpenStreetMap or Esri satellite imagery; both need an internet
  connection. Check each provider's terms for commercial or heavy use.

## Check points (ICP)

Each point is a **GCP** (ground control point) or an **ICP** (independent
check point). Click the small `GCP`/`ICP` tag next to a point in the checklist
to switch it, or pick the type in the point's edit dialog. Check points are
shown as diamonds in the checklist and on the map.

ODM uses every point in `gcp_list.txt` as control, so check points are left
out of it. **Export** saves them to `icp_list.txt` instead, in the same
format, to measure the accuracy of the result against points that did not
shape it. To continue later, pick `gcp_list.txt` and `icp_list.txt` together
in **Open gcp_list.txt**: points from a file named like `icp_list.txt` open as
check points.

## Export

**Export gcp_list.txt** writes the marks of the ground control points, and
`icp_list.txt` for the check points when there are any. In the desktop app a
save dialog opens for each file.

**Export projection** picks the coordinate system of the exported files:

- **Same as the photos** (default): the WGS 84 / UTM zone around the
  geotagged photos, for example `EPSG:32748`, the system ODM writes its
  outputs in. Without geotagged photos the GCP projection is used.
- **Same as the GCP coordinates**: the projection set in the side panel,
  unchanged.
- **WGS 84 longitude/latitude** (`EPSG:4326`), or **Other…** for any
  [supported projection](projections.md).

X and Y are converted; Z is written as it is, since every supported system is
on the WGS84 ellipsoid. The choice is remembered in the browser.

## Interface

### Resizing

Drag the edge between the side panel and the map/photo to make the panel
wider or narrower, and the top edge of the photo strip to make the thumbnails
bigger or smaller (the map or photo takes the rest). In the side panel, the GCP
list has a line above its heading, which grows the list upward, and a line
above **Export projection**, which grows it downward; the side panel scrolls
when it no longer fits, and the export button stays at its bottom. Once a handle has focus,
the arrow keys move it too (Shift for bigger steps), and a double-click or
Enter puts it back to its default size. The sizes are remembered in the
browser.

### Keyboard

In the **Photo** tab:

| Key | Action |
| --- | --- |
| Enter | Accept the suggested target position |
| Esc | Dismiss the suggestion (skip to the next photo while reviewing) |
| F | Find target in the visible area or the estimated area |

Scroll to zoom, drag to pan, double-click to fit the photo.

### Language

The interface is in English or Indonesian, and error messages from the Rust
core follow the same setting. The language is chosen in this order:

1. the language picked in the editor (the EN/ID selector at the top of the
   side panel), which is remembered in the browser;
2. inside WebODM, the language of WebODM itself;
3. the browser's language.

Any language other than Indonesian falls back to English. To follow WebODM
again after picking a language, pick the same language as WebODM, or clear
the site data in the browser.
