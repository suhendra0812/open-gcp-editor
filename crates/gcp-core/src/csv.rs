//! Import surveyed GCP coordinates from CSV / TXT files.
//!
//! Two steps, so a UI can let the user pick columns:
//! 1. [`read_table`] splits the file into cells (delimiter and header detected
//!    unless given in [`CsvOptions`]) and guesses a [`ColumnMapping`].
//! 2. [`gcps_from_table`] builds GCPs from the table with a (possibly edited)
//!    mapping.
//!
//! [`parse_gcps`] does both with the guess. `x` is easting/longitude, `y` is
//! northing/latitude.

use serde::{Deserialize, Serialize};

use crate::{err, tr, Error, Gcp};

const NAME: &[&str] = &["name", "label", "id", "point", "gcp", "nama", "titik", "kode"];
const X: &[&str] = &["x", "e", "easting", "east", "lon", "lng", "long", "longitude", "bujur"];
const Y: &[&str] = &["y", "n", "northing", "north", "lat", "latitude", "lintang"];
const Z: &[&str] = &["z", "h", "elevation", "elev", "alt", "altitude", "height", "tinggi", "elevasi"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Delimiter {
    Comma,
    Semicolon,
    Tab,
    Whitespace,
}

/// `None` fields are detected from the file.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct CsvOptions {
    pub delimiter: Option<Delimiter>,
    pub has_header: Option<bool>,
}

/// Column index for each GCP field. `name: None` numbers GCPs `GCP1`, `GCP2`, …;
/// `z: None` sets elevation to 0. `x` and `y` are required to build GCPs.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ColumnMapping {
    pub name: Option<usize>,
    pub x: Option<usize>,
    pub y: Option<usize>,
    pub z: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CsvTable {
    pub delimiter: Delimiter,
    pub has_header: bool,
    /// Header cells, or `Column 1`, `Column 2`, … (`Kolom N` in Indonesian) without a header.
    pub columns: Vec<String>,
    /// Data rows (header excluded). Rows may be shorter than `columns`.
    pub rows: Vec<Vec<String>>,
    /// 1-based line number in the file of each data row.
    pub line_numbers: Vec<usize>,
    pub guess: ColumnMapping,
    /// GNSS quality problems in the accuracy columns (see `quality_notes`).
    #[serde(default)]
    pub quality: Vec<QualityNote>,
}

/// A GNSS quality problem in the file's accuracy columns. Only a warning: the points still import.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct QualityNote {
    pub message: String,
    /// Line numbers of the first affected rows.
    pub lines: Vec<usize>,
}

pub fn parse_gcps(text: &str) -> Result<Vec<Gcp>, Error> {
    let table = read_table(text, &CsvOptions::default())?;
    gcps_from_table(&table, &table.guess)
}

pub fn read_table(text: &str, options: &CsvOptions) -> Result<CsvTable, Error> {
    let lines: Vec<(usize, &str)> = text
        .lines()
        .map(|l| l.trim().trim_start_matches('\u{feff}').trim())
        .enumerate()
        .filter(|(_, l)| !l.is_empty() && !l.starts_with('#'))
        .map(|(i, l)| (i + 1, l))
        .collect();
    let Some(&(_, first)) = lines.first() else {
        return err(tr!("The file is empty", "File kosong"));
    };

    let delimiter = options.delimiter.unwrap_or_else(|| detect_delimiter(first));
    let mut rows: Vec<Vec<String>> = lines.iter().map(|(_, l)| split(l, delimiter)).collect();
    let mut line_numbers: Vec<usize> = lines.iter().map(|(n, _)| *n).collect();

    let has_header = options.has_header.unwrap_or_else(|| looks_like_header(&rows));
    let width = rows.iter().map(Vec::len).max().unwrap_or(0);
    let mut columns: Vec<String> = (1..=width).map(|i| tr!("Column {i}", "Kolom {i}")).collect();
    if has_header {
        let header = rows.remove(0);
        line_numbers.remove(0);
        for (col, cell) in columns.iter_mut().zip(header) {
            if !cell.is_empty() {
                *col = cell;
            }
        }
    }

    let guess = guess_mapping(&columns, &rows, has_header);
    let quality = if has_header { quality_notes(&columns, &rows, &line_numbers) } else { vec![] };
    Ok(CsvTable { delimiter, has_header, columns, rows, line_numbers, guess, quality })
}

pub fn gcps_from_table(table: &CsvTable, mapping: &ColumnMapping) -> Result<Vec<Gcp>, Error> {
    let (Some(xc), Some(yc)) = (mapping.x, mapping.y) else {
        return err(tr!("Choose the X (easting/longitude) and Y (northing/latitude) columns", "Pilih kolom X (easting/bujur) dan Y (northing/lintang)"));
    };
    let used: Vec<usize> = [mapping.name, mapping.x, mapping.y, mapping.z].into_iter().flatten().collect();
    if let Some(&c) = used.iter().find(|&&c| c >= table.columns.len()) {
        return err(tr!("Column {} does not exist", "Kolom {} tidak ada", c + 1));
    }
    if (1..used.len()).any(|i| used[i..].contains(&used[i - 1])) {
        return err(tr!("Each field must use a different column", "Setiap isian harus memakai kolom yang berbeda"));
    }

    let mut gcps: Vec<Gcp> = Vec::with_capacity(table.rows.len());
    for (i, row) in table.rows.iter().enumerate() {
        let line = table.line_numbers.get(i).copied().unwrap_or(i + 1);
        let cell = |c: usize| row.get(c).map(String::as_str).unwrap_or("");
        let num = |c: usize, what: &str| -> Result<f64, Error> {
            parse_number(cell(c)).ok_or_else(|| {
                Error(tr!("Line {line}: {what} '{}' is not a number", "Baris {line}: {what} '{}' bukan angka", cell(c)))
            })
        };
        let name = match mapping.name {
            Some(c) if cell(c).is_empty() => return err(tr!("Line {line}: empty name", "Baris {line}: nama kosong")),
            Some(c) => cell(c).split_whitespace().collect::<Vec<_>>().join("_"),
            None => format!("GCP{}", i + 1),
        };
        if gcps.iter().any(|g| g.name == name) {
            return err(tr!("Line {line}: duplicate GCP name '{name}'", "Baris {line}: nama GCP '{name}' ganda"));
        }
        let z = match mapping.z {
            Some(c) => num(c, "Z")?,
            None => 0.0,
        };
        gcps.push(Gcp { name, x: num(xc, "X")?, y: num(yc, "Y")?, z });
    }

    if gcps.is_empty() {
        return err(tr!("No GCPs found in the file", "Tidak ada GCP di dalam file"));
    }
    Ok(gcps)
}

fn parse_number(s: &str) -> Option<f64> {
    s.trim().replace(',', ".").parse::<f64>().ok().filter(|v| v.is_finite())
}

fn normalize(s: &str) -> String {
    s.trim().to_ascii_lowercase().replace([' ', '_', '-', '.'], "")
}

/// Last word of a header of several words ("esrignss_longitude" → "longitude").
fn last_word(s: &str) -> Option<String> {
    let words: Vec<&str> = s.trim().split([' ', '_', '-', '.']).filter(|w| !w.is_empty()).collect();
    (words.len() > 1).then(|| words[words.len() - 1].to_ascii_lowercase())
}

fn detect_delimiter(sample: &str) -> Delimiter {
    // ';' and tab win over ',' because ',' may be a decimal separator.
    if sample.contains(';') {
        Delimiter::Semicolon
    } else if sample.contains('\t') {
        Delimiter::Tab
    } else if sample.contains(',') {
        Delimiter::Comma
    } else {
        Delimiter::Whitespace
    }
}

/// Split a line; quoted cells (`"a;b"`, `""` = quote) may contain the delimiter.
fn split(line: &str, delimiter: Delimiter) -> Vec<String> {
    let sep = match delimiter {
        Delimiter::Whitespace => return line.split_whitespace().map(|c| c.trim_matches('"').to_string()).collect(),
        Delimiter::Comma => ',',
        Delimiter::Semicolon => ';',
        Delimiter::Tab => '\t',
    };
    let mut cells = vec![];
    let mut cell = String::new();
    let mut quoted = false;
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' if quoted && chars.peek() == Some(&'"') => {
                cell.push('"');
                chars.next();
            }
            '"' => quoted = !quoted,
            c if c == sep && !quoted => cells.push(std::mem::take(&mut cell).trim().to_string()),
            c => cell.push(c),
        }
    }
    cells.push(cell.trim().to_string());
    cells
}

/// A header has a non-numeric cell where the next row has a number.
fn looks_like_header(rows: &[Vec<String>]) -> bool {
    match rows {
        [] => false,
        [only] => only.iter().all(|c| parse_number(c).is_none()),
        [first, second, ..] => first
            .iter()
            .zip(second)
            .any(|(h, v)| parse_number(h).is_none() && parse_number(v).is_some()),
    }
}

// Accuracy columns of GNSS apps (ESRI Field Maps / Survey123: "esrignss_h_rms" …).
const FIX_TYPE: &[&str] = &["fixtype", "fixquality"];
const H_RMS: &[&str] = &["hrms"];
const V_RMS: &[&str] = &["vrms"];
const PDOP: &[&str] = &["pdop"];
/// Limits behind the warnings: 5 cm horizontal, 10 cm vertical, PDOP 3.
const H_LIMIT: f64 = 0.05;
const V_LIMIT: f64 = 0.10;
const PDOP_LIMIT: f64 = 3.0;
/// How many line numbers a note lists.
const NOTE_LINES: usize = 5;

/// Warnings for points whose GNSS fix or accuracy is weak: not RTK fixed (fix type 4 in
/// NMEA), horizontal or vertical RMS above the limits, or PDOP above 3.
fn quality_notes(columns: &[String], rows: &[Vec<String>], line_numbers: &[usize]) -> Vec<QualityNote> {
    let values = |names: &[&str]| -> Option<Vec<(usize, f64)>> {
        let c = find_column(columns, rows, names)?;
        Some(rows.iter().enumerate().filter_map(|(i, r)| {
            Some((line_numbers.get(i).copied().unwrap_or(i + 1), parse_number(r.get(c)?)?))
        }).collect())
    };
    let first = |lines: Vec<usize>| -> Vec<usize> { lines.into_iter().take(NOTE_LINES).collect() };
    let mut notes = vec![];

    if let Some(fix) = values(FIX_TYPE) {
        let bad: Vec<usize> = fix.iter().filter(|(_, v)| *v != 4.0).map(|(l, _)| *l).collect();
        if !bad.is_empty() {
            let count = bad.len();
            notes.push(QualityNote {
                message: tr!("{count} points are not RTK fixed (fix type other than 4)", "{count} titik bukan RTK fixed (tipe fix selain 4)"),
                lines: first(bad),
            });
        }
    }
    for (names, limit, horizontal) in [(H_RMS, H_LIMIT, true), (V_RMS, V_LIMIT, false)] {
        let Some(vals) = values(names) else { continue };
        let bad: Vec<(usize, f64)> = vals.into_iter().filter(|(_, v)| *v > limit).collect();
        if let Some(worst) = bad.iter().map(|(_, v)| *v).reduce(f64::max) {
            let count = bad.len();
            let message = if horizontal {
                tr!("{count} points have horizontal accuracy above {limit} m (worst {worst:.3} m)",
                    "{count} titik punya akurasi horizontal di atas {limit} m (terburuk {worst:.3} m)")
            } else {
                tr!("{count} points have vertical accuracy above {limit} m (worst {worst:.3} m)",
                    "{count} titik punya akurasi vertikal di atas {limit} m (terburuk {worst:.3} m)")
            };
            notes.push(QualityNote { message, lines: first(bad.into_iter().map(|(l, _)| l).collect()) });
        }
    }
    if let Some(pdop) = values(PDOP) {
        let bad: Vec<usize> = pdop.iter().filter(|(_, v)| *v > PDOP_LIMIT).map(|(l, _)| *l).collect();
        if !bad.is_empty() {
            let count = bad.len();
            notes.push(QualityNote {
                message: tr!("{count} points have PDOP above {PDOP_LIMIT} (weak satellite geometry)",
                    "{count} titik punya PDOP di atas {PDOP_LIMIT} (geometri satelit lemah)"),
                lines: first(bad),
            });
        }
    }
    notes
}

/// Column whose header is one of `names` after dropping spaces, `_`, `-` and `.`, or ends
/// with one ("esrignss_h_rms" → "esrignsshrms" ends with "hrms"). Numeric columns only.
fn find_column(columns: &[String], rows: &[Vec<String>], names: &[&str]) -> Option<usize> {
    let numeric = |c: usize| rows.iter().any(|r| r.get(c).and_then(|v| parse_number(v)).is_some());
    let key = |c: usize| normalize(&columns[c]);
    (0..columns.len())
        .find(|&c| names.contains(&key(c).as_str()) && numeric(c))
        .or_else(|| (0..columns.len()).find(|&c| names.iter().any(|n| key(c).ends_with(n)) && numeric(c)))
}

fn guess_mapping(columns: &[String], rows: &[Vec<String>], has_header: bool) -> ColumnMapping {
    let sample = &rows[..rows.len().min(20)];
    let numeric = |c: usize| !sample.is_empty() && sample.iter().all(|r| r.get(c).and_then(|v| parse_number(v)).is_some());

    let mut m = ColumnMapping::default();
    if has_header {
        // A coordinate column holds some numbers: a name column headed "N" is
        // not northing. (A typo in one cell still keeps the column, so the user
        // gets a per-line error instead of a wrong guess.)
        let any_numeric = |c: usize| sample.iter().any(|r| r.get(c).and_then(|v| parse_number(v)).is_some());
        // An exact header wins; otherwise one whose last word matches, as in
        // the prefixed fields of GNSS apps ("esrignss_longitude", "gps_lat").
        let find = |names: &[&str], want_numeric: bool| {
            let fits = |c: usize| !want_numeric || any_numeric(c);
            (0..columns.len())
                .find(|&c| names.contains(&normalize(&columns[c]).as_str()) && fits(c))
                .or_else(|| (0..columns.len()).find(|&c| last_word(&columns[c]).is_some_and(|w| names.contains(&w.as_str())) && fits(c)))
        };
        m = ColumnMapping { name: find(NAME, false), x: find(X, true), y: find(Y, true), z: find(Z, true) };
    }

    // Fill the rest from content: numeric columns in order are x, y, z; the
    // first text column is the name.
    let used = |m: &ColumnMapping, c: usize| [m.name, m.x, m.y, m.z].contains(&Some(c));

    if m.name.is_none() {
        m.name = (0..columns.len()).find(|&c| !used(&m, c) && !numeric(c));
    }
    let mut free_numeric: Vec<usize> = (0..columns.len()).filter(|&c| !used(&m, c) && numeric(c)).collect();
    let needed = [m.x, m.y, m.z].iter().filter(|v| v.is_none()).count();
    if m.name.is_none() && free_numeric.len() > needed {
        // e.g. "1,737847.1,9299824.1,25.3": the first numeric column is an ID.
        m.name = Some(free_numeric.remove(0));
    }
    let mut next = free_numeric.into_iter();
    for slot in [&mut m.x, &mut m.y, &mut m.z] {
        if slot.is_none() {
            *slot = next.next();
        }
    }
    m
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mapping(name: Option<usize>, x: usize, y: usize, z: Option<usize>) -> ColumnMapping {
        ColumnMapping { name, x: Some(x), y: Some(y), z }
    }

    #[test]
    fn header_with_any_column_order() {
        let g = parse_gcps("Label,Northing,Easting,Elevation\nP1,9299824.1,737847.1,25.3\n").unwrap();
        assert_eq!(g, vec![Gcp { name: "P1".into(), x: 737847.1, y: 9299824.1, z: 25.3 }]);
    }

    #[test]
    fn prefixed_headers_from_gnss_apps() {
        // Esri Field Maps / Survey123 GNSS fields, among many others.
        let text = "\u{feff}name,project_name,esrignss_speed,esrignss_h_rms,esrignss_latitude,esrignss_longitude,esrignss_altitude,esrignss_numsats\n\
                    GCP103,,0.016,0.019,-6.28123783,107.18574261,32.232,27\n";
        let g = parse_gcps(text).unwrap();
        assert_eq!(g, vec![Gcp { name: "GCP103".into(), x: 107.18574261, y: -6.28123783, z: 32.232 }]);
        // An exact header still wins over a prefixed one.
        let g = parse_gcps("id,gps_lat,gps_lon,lat,lon\nA,1,2,-6.3,107.1\n").unwrap();
        assert_eq!((g[0].x, g[0].y), (107.1, -6.3));
    }

    #[test]
    fn indonesian_header_semicolon_and_decimal_comma() {
        let g = parse_gcps("Titik;Bujur;Lintang;Tinggi\nBM 01;107,15;-6,33;20,5\n").unwrap();
        assert_eq!(g, vec![Gcp { name: "BM_01".into(), x: 107.15, y: -6.33, z: 20.5 }]);
    }

    #[test]
    fn headerless_whitespace() {
        let g = parse_gcps("GCP1 737847.1 9299824.1 25.3\nGCP2  737900 9299900 26\n").unwrap();
        assert_eq!(g.len(), 2);
        assert_eq!(g[1], Gcp { name: "GCP2".into(), x: 737900.0, y: 9299900.0, z: 26.0 });
    }

    #[test]
    fn missing_z_defaults_to_zero() {
        let g = parse_gcps("name,lon,lat\nA,107.1,-6.3\n").unwrap();
        assert_eq!(g[0].z, 0.0);
    }

    #[test]
    fn table_exposes_columns_rows_and_guess() {
        let t = read_table("Kode;Northing;Easting;Elevasi;Ket\nBM1;9299824,1;737847,1;25,3;patok\n\nBM2;9299900;737900;26;\n", &CsvOptions::default()).unwrap();
        assert_eq!(t.delimiter, Delimiter::Semicolon);
        assert!(t.has_header);
        assert_eq!(t.columns, ["Kode", "Northing", "Easting", "Elevasi", "Ket"]);
        assert_eq!(t.rows.len(), 2);
        assert_eq!(t.line_numbers, [2, 4]);
        assert_eq!(t.guess, mapping(Some(0), 2, 1, Some(3)));
    }

    #[test]
    fn guesses_headerless_columns_from_content() {
        let t = read_table("737847.1;9299824.1;25.3;BM01\n737900;9299900;26;BM02\n", &CsvOptions::default()).unwrap();
        assert!(!t.has_header);
        assert_eq!(t.columns, ["Column 1", "Column 2", "Column 3", "Column 4"]);
        assert_eq!(t.guess, mapping(Some(3), 0, 1, Some(2)));

        // All numeric with an ID column first.
        let t = read_table("1,737847.1,9299824.1,25.3\n2,737900,9299900,26\n", &CsvOptions::default()).unwrap();
        assert_eq!(t.guess, mapping(Some(0), 1, 2, Some(3)));
    }

    #[test]
    fn unknown_header_names_fall_back_to_content() {
        let t = read_table("Patok,Timur,Utara,Tinggi\nA,737847.1,9299824.1,25\n", &CsvOptions::default()).unwrap();
        assert!(t.has_header);
        assert_eq!(t.guess, mapping(Some(0), 1, 2, Some(3)));
    }

    #[test]
    fn options_override_detection() {
        let text = "name x y\nA 1 2\n";
        let t = read_table(text, &CsvOptions { delimiter: Some(Delimiter::Whitespace), has_header: Some(false) }).unwrap();
        assert!(!t.has_header);
        assert_eq!(t.rows.len(), 2);
        let e = gcps_from_table(&t, &mapping(Some(0), 1, 2, None)).unwrap_err();
        assert!(e.0.contains("Line 1") && e.0.contains("'x' is not a number"), "{e}");
    }

    #[test]
    fn quoted_cells_may_contain_the_delimiter() {
        let t = read_table("name,x,y\n\"P 1\",\"1,5\",\"2\"\"\"\n", &CsvOptions::default()).unwrap();
        assert_eq!(t.rows[0], ["P 1", "1,5", "2\""]);
        let g = gcps_from_table(&t, &mapping(Some(0), 1, 1, None));
        assert!(g.is_err(), "same column twice must be rejected");
    }

    #[test]
    fn custom_mapping_with_generated_names() {
        let t = read_table("a,b,c\n10,20,30\n11,21,31\n", &CsvOptions::default()).unwrap();
        let g = gcps_from_table(&t, &mapping(None, 2, 0, None)).unwrap();
        assert_eq!(g[0], Gcp { name: "GCP1".into(), x: 30.0, y: 10.0, z: 0.0 });
        assert_eq!(g[1].name, "GCP2");
    }

    #[test]
    fn mapping_errors() {
        // "N" is also an alias for northing, but this column holds names.
        let t = read_table("N,x,y\nA,1,2\nA,3,4\n", &CsvOptions::default()).unwrap();
        assert_eq!(t.guess, mapping(Some(0), 1, 2, None));
        assert!(gcps_from_table(&t, &ColumnMapping { name: Some(0), x: Some(1), y: None, z: None }).is_err());
        assert!(gcps_from_table(&t, &mapping(Some(0), 1, 7, None)).is_err());
        let e = gcps_from_table(&t, &t.guess).unwrap_err();
        assert!(e.0.contains("duplicate") && e.0.contains("Line 3"), "{e}");
    }

    #[test]
    fn errors_are_reported_with_line_numbers() {
        assert!(parse_gcps("").is_err());
        assert!(parse_gcps("foo,bar,baz\nq,w,e\n").is_err());
        let e = parse_gcps("name,x,y,z\nA,1,2,3\n\nB,1,oops,3\n").unwrap_err();
        assert!(e.0.contains("Line 4"), "{e}");
    }

    #[test]
    fn errors_follow_the_language() {
        use crate::i18n::{set_language, Language};
        set_language(Language::Indonesian);
        let e = parse_gcps("name,x,y,z\nA,1,2,3\n\nB,1,oops,3\n").unwrap_err();
        let columns = read_table("1,2\n3,4\n", &CsvOptions::default()).unwrap().columns;
        set_language(Language::English);
        assert_eq!(e.0, "Baris 4: Y 'oops' bukan angka");
        assert_eq!(columns, ["Kolom 1", "Kolom 2"]);
    }

    #[test]
    fn good_gnss_accuracy_gives_no_quality_notes() {
        let t = read_table("name,esrignss_latitude,esrignss_longitude,esrignss_altitude,esrignss_fixtype,esrignss_h_rms,esrignss_v_rms,esrignss_pdop\n\
                            GCP103,-6.28123783,107.18574261,32.232,4,0.019798990000000,0.030000000000000,1.54\n", &CsvOptions::default()).unwrap();
        assert!(t.quality.is_empty());
    }

    #[test]
    fn weak_gnss_points_are_flagged_with_their_lines() {
        let text = "name,esrignss_latitude,esrignss_longitude,esrignss_altitude,esrignss_fixtype,esrignss_h_rms,esrignss_v_rms,esrignss_pdop\n\
                    A,-6.28,107.18,32.2,4,0.02,0.03,1.2\n\
                    B,-6.28,107.18,32.2,5,0.08,0.03,1.4\n\
                    C,-6.28,107.18,32.2,4,0.02,0.15,3.5\n";
        let t = read_table(text, &CsvOptions::default()).unwrap();
        assert_eq!(t.quality.len(), 4, "{:?}", t.quality);
        assert_eq!(t.quality[0].lines, vec![3]); // fix type 5 on B
        assert_eq!(t.quality[1].lines, vec![3]); // horizontal 0.08 m on B
        assert!(t.quality[1].message.contains("0.080"), "{}", t.quality[1].message);
        assert_eq!(t.quality[2].lines, vec![4]); // vertical 0.15 m on C
        assert_eq!(t.quality[3].lines, vec![4]); // PDOP 3.5 on C
    }

    #[test]
    fn no_quality_notes_without_a_header() {
        let t = read_table("GCP1 737847.1 9299824.1 25.3 4 0.5\n", &CsvOptions::default()).unwrap();
        assert!(t.quality.is_empty());
    }
}
