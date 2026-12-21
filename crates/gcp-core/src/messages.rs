//! Message texts of the core, keyed by name: `[English, Indonesian]`.
//! `i18n::text` picks the language and fills the `{name}` placeholders; both
//! languages use the same placeholder names.

pub const CATALOG: &[(&str, [&str; 2])] = &[
    // CSV import
    ("csv.empty_file", ["The file is empty", "File kosong"]),
    ("csv.column_default", ["Column {n}", "Kolom {n}"]),
    ("csv.need_xy", ["Choose the X (easting/longitude) and Y (northing/latitude) columns", "Pilih kolom X (easting/bujur) dan Y (northing/lintang)"]),
    ("csv.column_missing", ["Column {n} does not exist", "Kolom {n} tidak ada"]),
    ("csv.fields_distinct", ["Each field must use a different column", "Setiap isian harus memakai kolom yang berbeda"]),
    ("csv.not_number", ["Line {line}: {what} '{value}' is not a number", "Baris {line}: {what} '{value}' bukan angka"]),
    ("csv.empty_name", ["Line {line}: empty name", "Baris {line}: nama kosong"]),
    ("csv.duplicate_name", ["Line {line}: duplicate GCP name '{name}'", "Baris {line}: nama GCP '{name}' ganda"]),
    ("csv.no_gcps", ["No GCPs found in the file", "Tidak ada GCP di dalam file"]),
    // GNSS quality warnings
    ("csv.q_fix", ["{count} {count:point|points} {count:is|are} not RTK fixed (fix type other than 4)", "{count} titik bukan RTK fixed (tipe fix selain 4)"]),
    ("csv.q_accuracy", ["{count} {count:point|points} {count:has|have} {axis} accuracy above {limit} m (worst {worst} m)", "{count} titik punya akurasi {axis} di atas {limit} m (terburuk {worst} m)"]),
    ("csv.axis_horizontal", ["horizontal", "horizontal"]),
    ("csv.axis_vertical", ["vertical", "vertikal"]),
    ("csv.q_pdop", ["{count} {count:point|points} {count:has|have} PDOP above {limit} (weak satellite geometry)", "{count} titik punya PDOP di atas {limit} (geometri satelit lemah)"]),
    // EXIF and TIFF
    ("exif.read_failed", ["Cannot read EXIF: {error}", "EXIF tidak bisa dibaca: {error}"]),
    ("raster.read_failed", ["Cannot read the TIFF: {error}", "TIFF tidak bisa dibaca: {error}"]),
    ("raster.no_pixels", ["The TIFF has no pixels", "TIFF tidak berisi piksel"]),
    ("raster.layout", ["This TIFF pixel layout is not supported yet", "Tata letak piksel TIFF ini belum didukung"]),
    // gcp_list.txt
    ("gcplist.empty", ["The GCP file is empty", "File GCP kosong"]),
    ("gcplist.few_columns", ["Line {line}: needs at least 6 columns, found {found}", "Baris {line}: perlu minimal 6 kolom, ditemukan {found}"]),
    ("gcplist.not_number", ["Line {line}: '{value}' is not a number", "Baris {line}: '{value}' bukan angka"]),
    ("gcplist.conflict", ["Line {line}: GCP '{name}' has different coordinates on another line", "Baris {line}: GCP '{name}' punya koordinat berbeda di baris lain"]),
    ("gcplist.unknown_gcp", ["There is a mark for an unknown GCP '{gcp}'", "Ada tanda untuk GCP '{gcp}' yang tidak dikenal"]),
    ("gcplist.spaces", ["Names must not contain spaces: '{name}' / '{image}'", "Nama tidak boleh mengandung spasi: '{name}' / '{image}'"]),
    // projections
    ("proj.invalid_epsg", ["Invalid EPSG code: {value}", "Kode EPSG tidak valid: {value}"]),
    ("proj.utm_letter", ["A UTM zone must end with N or S: {value}", "Zona UTM harus diakhiri N atau S: {value}"]),
    ("proj.unsupported", ["Unsupported projection: {value}", "Proyeksi tidak didukung: {value}"]),
    ("proj.invalid_utm_zone", ["Invalid UTM zone: {value}", "Zona UTM tidak valid: {value}"]),
    ("proj.unsupported_epsg", ["Unsupported EPSG code: {value}", "Kode EPSG tidak didukung: {value}"]),
    ("proj.invalid_proj4_value", ["Invalid value in the proj4 string: {value}", "Nilai tidak valid di string proj4: {value}"]),
    ("proj.lat0", ["Only lat_0=0 is supported for tmerc", "Untuk tmerc hanya lat_0=0 yang didukung"]),
    ("proj.datum", ["Only the WGS84 datum is supported, not {value}", "Hanya datum WGS84 yang didukung, bukan {value}"]),
    ("proj.utm_zone_needed", ["+proj=utm needs +zone", "+proj=utm memerlukan +zone"]),
    ("proj.unsupported_proj4", ["Unsupported proj4 projection: {value}", "Proyeksi proj4 tidak didukung: {value}"]),
];
