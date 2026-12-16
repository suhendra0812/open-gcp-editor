//! Browser bindings. Values cross the boundary as JSON strings, which keeps the
//! JS side free of generated classes: `JSON.parse(fn(...))`.
//! Errors become JS exceptions carrying the message.

use gcp_core::{csv, exif, gcp_list::GcpList, geo, orientation, projection::Projection, Gcp, Observation};
use serde::Serialize;
use wasm_bindgen::prelude::*;

fn js_err(e: impl std::fmt::Display) -> JsError {
    JsError::new(&e.to_string())
}

fn json<T: Serialize>(v: &T) -> Result<String, JsError> {
    serde_json::to_string(v).map_err(js_err)
}

/// Parse surveyed GCPs from CSV/TXT. Returns `Gcp[]`.
#[wasm_bindgen(js_name = parseGcpCsv)]
pub fn parse_gcp_csv(text: &str) -> Result<String, JsError> {
    json(&csv::parse_gcps(text).map_err(js_err)?)
}

/// Split a CSV/TXT file into a table for column picking.
/// `options_json`: `{delimiter: "comma"|"semicolon"|"tab"|"whitespace"|null, has_header: bool|null}`.
/// Returns `{delimiter, has_header, columns, rows, line_numbers, guess: {name, x, y, z}}`.
#[wasm_bindgen(js_name = readCsvTable)]
pub fn read_csv_table(text: &str, options_json: &str) -> Result<String, JsError> {
    let options: csv::CsvOptions = serde_json::from_str(options_json).map_err(js_err)?;
    json(&csv::read_table(text, &options).map_err(js_err)?)
}

/// Build GCPs from a table (from `readCsvTable`) and a column mapping
/// `{name, x, y, z}` (column indexes or null). Returns `Gcp[]`.
#[wasm_bindgen(js_name = gcpsFromTable)]
pub fn gcps_from_table(table_json: &str, mapping_json: &str) -> Result<String, JsError> {
    let table: csv::CsvTable = serde_json::from_str(table_json).map_err(js_err)?;
    let mapping: csv::ColumnMapping = serde_json::from_str(mapping_json).map_err(js_err)?;
    json(&csv::gcps_from_table(&table, &mapping).map_err(js_err)?)
}

/// Parse an existing `gcp_list.txt`. Returns `{projection, gcps, observations}`.
#[wasm_bindgen(js_name = parseGcpList)]
pub fn parse_gcp_list(text: &str) -> Result<String, JsError> {
    json(&GcpList::parse(text).map_err(js_err)?)
}

/// Throws if the projection definition is not supported.
#[wasm_bindgen(js_name = checkProjection)]
pub fn check_projection(def: &str) -> Result<(), JsError> {
    Projection::parse(def).map(|_| ()).map_err(js_err)
}

/// Convert GCPs (JSON `Gcp[]`) in `projection` to WGS84. Returns `[lon, lat][]`.
#[wasm_bindgen(js_name = gcpsToWgs84)]
pub fn gcps_to_wgs84(projection: &str, gcps_json: &str) -> Result<String, JsError> {
    let p = Projection::parse(projection).map_err(js_err)?;
    let gcps: Vec<Gcp> = serde_json::from_str(gcps_json).map_err(js_err)?;
    json(&gcps.iter().map(|g| p.to_wgs84(g.x, g.y)).collect::<Vec<_>>())
}

/// Convert one WGS84 point to the projection's coordinates. Returns `[x, y]`.
#[wasm_bindgen(js_name = wgs84ToProjection)]
pub fn wgs84_to_projection(projection: &str, lon: f64, lat: f64) -> Result<String, JsError> {
    let p = Projection::parse(projection).map_err(js_err)?;
    json(&p.from_wgs84(lon, lat))
}

/// `EPSG:326zz` / `EPSG:327zz` of the UTM zone around a WGS84 point, or "".
#[wasm_bindgen(js_name = utmEpsg)]
pub fn utm_epsg(lon: f64, lat: f64) -> String {
    gcp_core::projection::utm_epsg(lon, lat).unwrap_or_default()
}

/// GCPs (JSON `Gcp[]`) moved from projection `from` to `to`. Returns `Gcp[]`.
#[wasm_bindgen(js_name = reprojectGcps)]
pub fn reproject_gcps(from: &str, to: &str, gcps_json: &str) -> Result<String, JsError> {
    let from = Projection::parse(from).map_err(js_err)?;
    let to = Projection::parse(to).map_err(js_err)?;
    let gcps: Vec<Gcp> = serde_json::from_str(gcps_json).map_err(js_err)?;
    json(&gcp_core::projection::reproject(&gcps, &from, &to))
}

/// Read EXIF GPS, size and camera metadata from the first bytes of an image.
/// Returns `{gps: {lon, lat, alt} | null, width, height, orientation,
/// camera: {focal_35mm, yaw, pitch, relative_alt}}`.
#[wasm_bindgen(js_name = readImageInfo)]
pub fn read_image_info(bytes: &[u8]) -> Result<String, JsError> {
    json(&exif::read_image_info(bytes).map_err(js_err)?)
}

/// Rank images (JSON `{name, lon, lat}[]`) by distance to a GCP.
/// Returns `{name, distance_m}[]`, nearest first.
#[wasm_bindgen(js_name = rankImages)]
pub fn rank_images(gcp_lon: f64, gcp_lat: f64, images_json: &str, max_distance_m: f64) -> Result<String, JsError> {
    let images: Vec<geo::ImagePosition> = serde_json::from_str(images_json).map_err(js_err)?;
    json(&geo::rank_images(gcp_lon, gcp_lat, &images, max_distance_m))
}

/// Build `gcp_list.txt` text from the projection, GCPs and observations (JSON).
#[wasm_bindgen(js_name = exportGcpList)]
pub fn export_gcp_list(projection: &str, gcps_json: &str, observations_json: &str) -> Result<String, JsError> {
    Projection::parse(projection).map_err(js_err)?;
    let list = GcpList {
        projection: projection.to_string(),
        gcps: serde_json::from_str::<Vec<Gcp>>(gcps_json).map_err(js_err)?,
        observations: serde_json::from_str::<Vec<Observation>>(observations_json).map_err(js_err)?,
    };
    list.to_text().map_err(js_err)
}

/// Map a point between the raw (stored) pixel grid of a `raw_w` × `raw_h` image
/// and the upright image the browser displays for EXIF `orientation`.
/// `to_raw` true: displayed → raw; false: raw → displayed. Returns `[x, y]`.
#[wasm_bindgen(js_name = orientPoint)]
pub fn orient_point(orientation: u32, raw_w: f64, raw_h: f64, x: f64, y: f64, to_raw: bool) -> Vec<f64> {
    let (a, b) = if to_raw {
        orientation::display_to_raw(orientation, raw_w, raw_h, x, y)
    } else {
        orientation::raw_to_display(orientation, raw_w, raw_h, x, y)
    };
    vec![a, b]
}

/// Decode a TIFF for display (see `gcp_core::raster::decode_tiff`).
/// Returns bytes: width (u32 LE), height (u32 LE), then RGBA pixels.
/// `max_dim` > 0 scales the image down for thumbnails.
#[wasm_bindgen(js_name = decodeTiff)]
pub fn decode_tiff(bytes: &[u8], max_dim: u32) -> Result<Vec<u8>, JsError> {
    let img = gcp_core::raster::decode_tiff(bytes, max_dim).map_err(js_err)?;
    let mut out = Vec::with_capacity(8 + img.pixels.len());
    out.extend_from_slice(&img.width.to_le_bytes());
    out.extend_from_slice(&img.height.to_le_bytes());
    out.extend_from_slice(&img.pixels);
    Ok(out)
}

/// Where a GCP at WGS84 `lon`/`lat` (elevation `z`, NaN if unknown) should
/// appear in a photo. `shot_json`: `{lon, lat, alt, width, height, camera}`.
/// Returns `{x, y, radius, gsd}` in raw pixels, or `null` when the photo lacks
/// the metadata (see `gcp_core::locate::predict`).
#[wasm_bindgen(js_name = predictPosition)]
pub fn predict_position(shot_json: &str, lon: f64, lat: f64, z: f64) -> Result<String, JsError> {
    let shot: gcp_core::locate::Shot = serde_json::from_str(shot_json).map_err(js_err)?;
    json(&gcp_core::locate::predict(&shot, lon, lat, Some(z).filter(|z| z.is_finite())))
}

/// Find checkerboard targets in an RGBA region (see `gcp_core::target`).
/// Returns `{x, y, score}[]` in region pixels, best first.
#[wasm_bindgen(js_name = findTargets)]
pub fn find_targets(rgba: &[u8], width: u32, height: u32, ring_min: f64, ring_max: f64, max: u32) -> Result<String, JsError> {
    json(&gcp_core::target::find_targets(rgba, width as usize, height as usize, ring_min, ring_max, max as usize))
}

/// Language of error messages: `"id"` (Indonesian) or anything else (English).
#[wasm_bindgen(js_name = setLanguage)]
pub fn set_language(code: &str) {
    gcp_core::i18n::set_language(gcp_core::i18n::Language::from_code(code));
}
