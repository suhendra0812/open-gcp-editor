//! ODM `gcp_list.txt` format.
//!
//! ```text
//! <projection>
//! geo_x geo_y geo_z im_x im_y image_name [gcp_name] [extra...]
//! ```
//! See <https://docs.opendronemap.org/gcp/>.

use serde::{Deserialize, Serialize};

use crate::{err, projection::Projection, tr, Error, Gcp, Observation};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GcpList {
    /// The projection line, kept verbatim so the export matches the input.
    pub projection: String,
    pub gcps: Vec<Gcp>,
    pub observations: Vec<Observation>,
}

impl GcpList {
    pub fn parse(text: &str) -> Result<GcpList, Error> {
        let mut lines = text
            .lines()
            .map(str::trim)
            .enumerate()
            .filter(|(_, l)| !l.is_empty() && !l.starts_with('#'));

        let Some((_, projection)) = lines.next() else {
            return err(tr!("The GCP file is empty", "File GCP kosong"));
        };
        Projection::parse(projection)?;

        let mut list = GcpList { projection: projection.to_string(), gcps: vec![], observations: vec![] };
        for (idx, line) in lines {
            let cols: Vec<&str> = line.split_whitespace().collect();
            if cols.len() < 6 {
                return err(tr!("Line {}: needs at least 6 columns, found {}", "Baris {}: perlu minimal 6 kolom, ditemukan {}", idx + 1, cols.len()));
            }
            let num = |i: usize| {
                cols[i]
                    .parse::<f64>()
                    .or_else(|_| err(tr!("Line {}: '{}' is not a number", "Baris {}: '{}' bukan angka", idx + 1, cols[i])))
            };
            let (x, y, z, px, py) = (num(0)?, num(1)?, num(2)?, num(3)?, num(4)?);
            let image = cols[5].to_string();
            // Without a name, GCPs are identified by their coordinates.
            let name = cols.get(6).map(|s| s.to_string()).unwrap_or_else(|| format!("{x} {y} {z}"));

            match list.gcps.iter().find(|g| g.name == name) {
                Some(g) if (g.x, g.y, g.z) != (x, y, z) => {
                    return err(tr!("Line {}: GCP '{name}' has different coordinates on another line", "Baris {}: GCP '{name}' punya koordinat berbeda di baris lain", idx + 1))
                }
                Some(_) => {}
                None => list.gcps.push(Gcp { name: name.clone(), x, y, z }),
            }
            list.observations.push(Observation { gcp: name, image, px, py });
        }
        Ok(list)
    }

    /// Serialize to `gcp_list.txt`. Observations whose GCP is unknown are an error.
    pub fn to_text(&self) -> Result<String, Error> {
        let mut out = String::new();
        out.push_str(self.projection.trim());
        out.push('\n');
        for o in &self.observations {
            let Some(g) = self.gcps.iter().find(|g| g.name == o.gcp) else {
                return err(tr!("There is a mark for an unknown GCP '{}'", "Ada tanda untuk GCP '{}' yang tidak dikenal", o.gcp));
            };
            if o.image.contains(char::is_whitespace) || g.name.contains(char::is_whitespace) {
                return err(tr!("Names must not contain spaces: '{}' / '{}'", "Nama tidak boleh mengandung spasi: '{}' / '{}'", g.name, o.image));
            }
            out.push_str(&format!(
                "{} {} {} {} {} {} {}\n",
                g.x,
                g.y,
                g.z,
                round2(o.px),
                round2(o.py),
                o.image,
                g.name
            ));
        }
        Ok(out)
    }
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "\
WGS84 UTM 48S
737847.11 9299824.10 25.3 1024.5 768.25 DJI_0001.JPG GCP1
737847.11 9299824.10 25.3 2000 1500 DJI_0002.JPG GCP1

737900.00 9299900.00 26.0 10 20 DJI_0002.JPG GCP2
";

    #[test]
    fn parses_gcps_and_observations() {
        let l = GcpList::parse(SAMPLE).unwrap();
        assert_eq!(l.projection, "WGS84 UTM 48S");
        assert_eq!(l.gcps.len(), 2);
        assert_eq!(l.gcps[0], Gcp { name: "GCP1".into(), x: 737847.11, y: 9299824.10, z: 25.3 });
        assert_eq!(l.observations.len(), 3);
        assert_eq!(l.observations[0].px, 1024.5);
        assert_eq!(l.observations[2].image, "DJI_0002.JPG");
    }

    #[test]
    fn round_trips() {
        let l = GcpList::parse(SAMPLE).unwrap();
        let again = GcpList::parse(&l.to_text().unwrap()).unwrap();
        assert_eq!(l, again);
    }

    #[test]
    fn unnamed_gcps_are_grouped_by_coordinates() {
        let l = GcpList::parse("EPSG:4326\n107.1 -6.3 20 1 2 a.jpg\n107.1 -6.3 20 3 4 b.jpg\n").unwrap();
        assert_eq!(l.gcps.len(), 1);
        assert_eq!(l.observations.len(), 2);
    }

    #[test]
    fn reports_bad_lines() {
        assert!(GcpList::parse("").is_err());
        assert!(GcpList::parse("EPSG:9999999").is_err());
        let e = GcpList::parse("EPSG:4326\n1 2 3 4 a.jpg\n").unwrap_err();
        assert!(e.0.contains("Line 2"), "{e}");
        assert!(GcpList::parse("EPSG:4326\n1 2 x 4 5 a.jpg\n").is_err());
        assert!(GcpList::parse("EPSG:4326\n1 2 3 4 5 a.jpg P\n9 9 9 4 5 b.jpg P\n").is_err());
    }

    #[test]
    fn rejects_spaces_on_export() {
        let mut l = GcpList::parse(SAMPLE).unwrap();
        l.observations[0].image = "my photo.jpg".into();
        assert!(l.to_text().is_err());
    }
}
