//! Coordinate systems used in GCP files and conversion to WGS84 lon/lat.
//!
//! Supported (all on the WGS84 ellipsoid):
//! - geographic: `EPSG:4326`, `WGS84`, `+proj=longlat ...`
//! - UTM: `EPSG:326zz` / `EPSG:327zz`, `WGS84 UTM 48S`, `+proj=utm +zone=48 +south`
//! - Indonesian TM-3 (DGN95): `EPSG:23830` ... `EPSG:23845`
//! - any `+proj=tmerc` proj4 string
//!
//! Other systems need a full projection library (e.g. the `proj4rs` crate).

use crate::{err, tr, Error, Gcp};

const WGS84_A: f64 = 6_378_137.0;
const WGS84_F: f64 = 1.0 / 298.257_223_563;

#[derive(Debug, Clone, PartialEq)]
pub enum Projection {
    /// x = longitude, y = latitude, in degrees.
    Geographic,
    TransverseMercator(TmParams),
}

/// Transverse Mercator with latitude of origin 0.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TmParams {
    pub lon0_deg: f64,
    pub k0: f64,
    pub false_easting: f64,
    pub false_northing: f64,
}

impl TmParams {
    pub fn utm(zone: u8, south: bool) -> TmParams {
        TmParams {
            lon0_deg: zone as f64 * 6.0 - 183.0,
            k0: 0.9996,
            false_easting: 500_000.0,
            false_northing: if south { 10_000_000.0 } else { 0.0 },
        }
    }

    /// Indonesian TM-3 zone (DGN95), e.g. zone 48.2 -> `tm3(48, 2)`.
    pub fn tm3(zone: u8, half: u8) -> TmParams {
        let utm_cm = zone as f64 * 6.0 - 183.0;
        TmParams {
            lon0_deg: if half == 1 { utm_cm - 1.5 } else { utm_cm + 1.5 },
            k0: 0.9999,
            false_easting: 200_000.0,
            false_northing: 1_500_000.0,
        }
    }
}

impl Projection {
    /// Parse the projection line of a GCP file (or a user-typed definition).
    pub fn parse(def: &str) -> Result<Projection, Error> {
        let s = def.trim();
        let lower = s.to_ascii_lowercase();

        if lower.starts_with("+proj") || lower.contains(" +proj") {
            return parse_proj4(&lower);
        }
        if let Some(code) = lower.strip_prefix("epsg:") {
            let code: u32 = code.trim().parse().or_else(|_| err(tr!("Invalid EPSG code: {s}", "Kode EPSG tidak valid: {s}")))?;
            return from_epsg(code);
        }
        let words: Vec<&str> = lower.split_whitespace().collect();
        match words.as_slice() {
            ["wgs84"] | ["wgs84", "geographic"] => Ok(Projection::Geographic),
            ["wgs84", "utm", zone] => {
                let (num, hemi) = zone.split_at(zone.len() - 1);
                let south = match hemi {
                    "s" => true,
                    "n" => false,
                    _ => return err(tr!("A UTM zone must end with N or S: {s}", "Zona UTM harus diakhiri N atau S: {s}")),
                };
                Ok(Projection::TransverseMercator(TmParams::utm(parse_zone(num)?, south)))
            }
            _ => err(tr!("Unsupported projection: {s}", "Proyeksi tidak didukung: {s}")),
        }
    }

    /// Convert file coordinates to WGS84 (longitude, latitude) in degrees.
    pub fn to_wgs84(&self, x: f64, y: f64) -> (f64, f64) {
        match self {
            Projection::Geographic => (x, y),
            Projection::TransverseMercator(p) => tm_inverse(p, x, y),
        }
    }

    /// Convert WGS84 (longitude, latitude) in degrees to file coordinates.
    pub fn from_wgs84(&self, lon: f64, lat: f64) -> (f64, f64) {
        match self {
            Projection::Geographic => (lon, lat),
            Projection::TransverseMercator(p) => tm_forward(p, lon, lat),
        }
    }
}

/// `EPSG:326zz` / `EPSG:327zz`: the WGS 84 / UTM zone a WGS84 point lies in,
/// as ODM uses for its outputs. `None` outside -80°..84° latitude (no UTM).
pub fn utm_epsg(lon: f64, lat: f64) -> Option<String> {
    if !lon.is_finite() || !(-80.0..=84.0).contains(&lat) {
        return None;
    }
    let lon = (lon + 180.0).rem_euclid(360.0) - 180.0;
    let zone = (((lon + 180.0) / 6.0).floor() as u32).min(59) + 1;
    Some(format!("EPSG:{}", if lat < 0.0 { 32700 } else { 32600 } + zone))
}

/// GCPs moved from one projection to another (through WGS84), rounded to
/// 1e-8° or 0.1 mm. Z is kept: every supported system is on the WGS84
/// ellipsoid, so heights do not change with the projection.
pub fn reproject(gcps: &[Gcp], from: &Projection, to: &Projection) -> Vec<Gcp> {
    let round = |v: f64| {
        let scale = if *to == Projection::Geographic { 1e8 } else { 1e4 };
        (v * scale).round() / scale
    };
    gcps.iter()
        .map(|g| {
            let (lon, lat) = from.to_wgs84(g.x, g.y);
            let (x, y) = to.from_wgs84(lon, lat);
            Gcp { name: g.name.clone(), x: round(x), y: round(y), z: g.z }
        })
        .collect()
}

fn parse_zone(s: &str) -> Result<u8, Error> {
    match s.parse::<u8>() {
        Ok(z) if (1..=60).contains(&z) => Ok(z),
        _ => err(tr!("Invalid UTM zone: {s}", "Zona UTM tidak valid: {s}")),
    }
}

fn from_epsg(code: u32) -> Result<Projection, Error> {
    let tm = |p| Ok(Projection::TransverseMercator(p));
    match code {
        4326 => Ok(Projection::Geographic),
        32601..=32660 => tm(TmParams::utm((code - 32600) as u8, false)),
        32701..=32760 => tm(TmParams::utm((code - 32700) as u8, true)),
        // DGN95 / Indonesia TM-3 zones 46.2, 47.1, 47.2, ... 54.1
        23830..=23845 => {
            let idx = code - 23830 + 1; // 46.2 is the 1st half-zone after 46.1
            let zone = 46 + (idx / 2) as u8;
            let half = if idx.is_multiple_of(2) { 1 } else { 2 };
            tm(TmParams::tm3(zone, half))
        }
        _ => err(tr!("Unsupported EPSG code: {code}", "Kode EPSG tidak didukung: {code}")),
    }
}

fn parse_proj4(def: &str) -> Result<Projection, Error> {
    let mut proj = "";
    let mut zone = None;
    let mut south = false;
    let (mut lon0, mut k0, mut x0, mut y0) = (0.0, 1.0, 0.0, 0.0);
    for token in def.split_whitespace() {
        let token = token.trim_start_matches('+');
        let (key, val) = token.split_once('=').unwrap_or((token, ""));
        let num = || val.parse::<f64>().or_else(|_| err(tr!("Invalid value in the proj4 string: {token}", "Nilai tidak valid di string proj4: {token}")));
        match key {
            "proj" => proj = val,
            "zone" => zone = Some(parse_zone(val)?),
            "south" => south = true,
            "lon_0" => lon0 = num()?,
            "k" | "k_0" => k0 = num()?,
            "x_0" => x0 = num()?,
            "y_0" => y0 = num()?,
            "lat_0" if num()? != 0.0 => return err(tr!("Only lat_0=0 is supported for tmerc", "Untuk tmerc hanya lat_0=0 yang didukung")),
            "datum" | "ellps" if val != "wgs84" => {
                return err(tr!("Only the WGS84 datum is supported, not {val}", "Hanya datum WGS84 yang didukung, bukan {val}"))
            }
            _ => {}
        }
    }
    match proj {
        "longlat" | "latlong" | "lonlat" | "latlon" => Ok(Projection::Geographic),
        "utm" => match zone {
            Some(z) => Ok(Projection::TransverseMercator(TmParams::utm(z, south))),
            None => err(tr!("+proj=utm needs +zone", "+proj=utm memerlukan +zone")),
        },
        "tmerc" => Ok(Projection::TransverseMercator(TmParams {
            lon0_deg: lon0,
            k0,
            false_easting: x0,
            false_northing: y0,
        })),
        _ => err(tr!("Unsupported proj4 projection: {proj}", "Proyeksi proj4 tidak didukung: {proj}")),
    }
}

// Transverse Mercator series (USGS, Snyder 1987, "Map Projections: A Working
// Manual", pp. 61-64). Sub-millimetre accurate within a UTM zone.

struct Ellipsoid {
    e2: f64,
    ep2: f64,
}

const fn ellipsoid() -> Ellipsoid {
    let e2 = WGS84_F * (2.0 - WGS84_F);
    Ellipsoid { e2, ep2: e2 / (1.0 - e2) }
}

fn meridian_arc(e2: f64, phi: f64) -> f64 {
    let e4 = e2 * e2;
    let e6 = e4 * e2;
    WGS84_A
        * ((1.0 - e2 / 4.0 - 3.0 * e4 / 64.0 - 5.0 * e6 / 256.0) * phi
            - (3.0 * e2 / 8.0 + 3.0 * e4 / 32.0 + 45.0 * e6 / 1024.0) * (2.0 * phi).sin()
            + (15.0 * e4 / 256.0 + 45.0 * e6 / 1024.0) * (4.0 * phi).sin()
            - (35.0 * e6 / 3072.0) * (6.0 * phi).sin())
}

fn tm_forward(p: &TmParams, lon: f64, lat: f64) -> (f64, f64) {
    let Ellipsoid { e2, ep2 } = ellipsoid();
    let phi = lat.to_radians();
    let (sin, cos, tan) = (phi.sin(), phi.cos(), phi.tan());
    let n = WGS84_A / (1.0 - e2 * sin * sin).sqrt();
    let t = tan * tan;
    let c = ep2 * cos * cos;
    let a = (lon - p.lon0_deg).to_radians() * cos;
    let m = meridian_arc(e2, phi);

    let x = p.k0
        * n
        * (a + (1.0 - t + c) * a.powi(3) / 6.0
            + (5.0 - 18.0 * t + t * t + 72.0 * c - 58.0 * ep2) * a.powi(5) / 120.0);
    let y = p.k0
        * (m + n
            * tan
            * (a * a / 2.0
                + (5.0 - t + 9.0 * c + 4.0 * c * c) * a.powi(4) / 24.0
                + (61.0 - 58.0 * t + t * t + 600.0 * c - 330.0 * ep2) * a.powi(6) / 720.0));
    (x + p.false_easting, y + p.false_northing)
}

fn tm_inverse(p: &TmParams, x: f64, y: f64) -> (f64, f64) {
    let Ellipsoid { e2, ep2 } = ellipsoid();
    let m = (y - p.false_northing) / p.k0;
    let mu = m / (WGS84_A * (1.0 - e2 / 4.0 - 3.0 * e2 * e2 / 64.0 - 5.0 * e2.powi(3) / 256.0));
    let e1 = (1.0 - (1.0 - e2).sqrt()) / (1.0 + (1.0 - e2).sqrt());
    let phi1 = mu
        + (3.0 * e1 / 2.0 - 27.0 * e1.powi(3) / 32.0) * (2.0 * mu).sin()
        + (21.0 * e1 * e1 / 16.0 - 55.0 * e1.powi(4) / 32.0) * (4.0 * mu).sin()
        + (151.0 * e1.powi(3) / 96.0) * (6.0 * mu).sin()
        + (1097.0 * e1.powi(4) / 512.0) * (8.0 * mu).sin();

    let (sin, cos, tan) = (phi1.sin(), phi1.cos(), phi1.tan());
    let c1 = ep2 * cos * cos;
    let t1 = tan * tan;
    let w = 1.0 - e2 * sin * sin;
    let n1 = WGS84_A / w.sqrt();
    let r1 = WGS84_A * (1.0 - e2) / w.powf(1.5);
    let d = (x - p.false_easting) / (n1 * p.k0);

    let lat = phi1
        - (n1 * tan / r1)
            * (d * d / 2.0
                - (5.0 + 3.0 * t1 + 10.0 * c1 - 4.0 * c1 * c1 - 9.0 * ep2) * d.powi(4) / 24.0
                + (61.0 + 90.0 * t1 + 298.0 * c1 + 45.0 * t1 * t1 - 252.0 * ep2 - 3.0 * c1 * c1)
                    * d.powi(6)
                    / 720.0);
    let lon = (d - (1.0 + 2.0 * t1 + c1) * d.powi(3) / 6.0
        + (5.0 - 2.0 * c1 + 28.0 * t1 - 3.0 * c1 * c1 + 8.0 * ep2 + 24.0 * t1 * t1) * d.powi(5)
            / 120.0)
        / cos;
    (p.lon0_deg + lon.to_degrees(), lat.to_degrees())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tm(p: &Projection) -> TmParams {
        match p {
            Projection::TransverseMercator(t) => *t,
            other => panic!("expected TM, got {other:?}"),
        }
    }

    #[test]
    fn parses_common_definitions() {
        assert_eq!(Projection::parse("EPSG:4326").unwrap(), Projection::Geographic);
        assert_eq!(Projection::parse("WGS84").unwrap(), Projection::Geographic);
        assert_eq!(
            Projection::parse("+proj=longlat +datum=WGS84 +no_defs").unwrap(),
            Projection::Geographic
        );

        let expected = TmParams::utm(48, true);
        assert_eq!(expected.lon0_deg, 105.0);
        assert_eq!(tm(&Projection::parse("EPSG:32748").unwrap()), expected);
        assert_eq!(tm(&Projection::parse("WGS84 UTM 48S").unwrap()), expected);
        assert_eq!(
            tm(&Projection::parse("+proj=utm +zone=48 +south +datum=WGS84 +units=m +no_defs").unwrap()),
            expected
        );
        assert_eq!(tm(&Projection::parse("epsg:32648").unwrap()).false_northing, 0.0);
    }

    #[test]
    fn parses_indonesia_tm3() {
        // 23830 = zone 46.2, 23834 = zone 48.2, 23845 = zone 54.1
        assert_eq!(tm(&Projection::parse("EPSG:23830").unwrap()).lon0_deg, 94.5);
        assert_eq!(tm(&Projection::parse("EPSG:23834").unwrap()).lon0_deg, 106.5);
        assert_eq!(tm(&Projection::parse("EPSG:23845").unwrap()).lon0_deg, 139.5);
        let p = tm(&Projection::parse("EPSG:23834").unwrap());
        assert_eq!((p.k0, p.false_easting, p.false_northing), (0.9999, 200_000.0, 1_500_000.0));
    }

    #[test]
    fn rejects_unsupported() {
        assert!(Projection::parse("EPSG:3857").is_err());
        assert!(Projection::parse("WGS84 UTM 61S").is_err());
        assert!(Projection::parse("+proj=utm +zone=48 +ellps=intl").is_err());
        assert!(Projection::parse("hello").is_err());
    }

    #[test]
    fn central_meridian_on_equator_is_false_origin() {
        let p = Projection::parse("WGS84 UTM 48S").unwrap();
        let (x, y) = p.from_wgs84(105.0, 0.0);
        assert!((x - 500_000.0).abs() < 1e-6 && (y - 10_000_000.0).abs() < 1e-6);
    }

    #[test]
    fn utm_zone_of_a_point() {
        assert_eq!(utm_epsg(107.19, -6.2812).as_deref(), Some("EPSG:32748")); // West Java
        assert_eq!(utm_epsg(3.0, 52.0).as_deref(), Some("EPSG:32631"));
        assert_eq!(utm_epsg(-180.0, 10.0).as_deref(), Some("EPSG:32601"));
        assert_eq!(utm_epsg(180.0, 10.0).as_deref(), Some("EPSG:32601")); // same meridian as -180
        assert_eq!(utm_epsg(179.9, -10.0).as_deref(), Some("EPSG:32760"));
        assert_eq!(utm_epsg(0.0, 85.0), None);
        assert_eq!(utm_epsg(f64::NAN, 0.0), None);
    }

    #[test]
    fn reprojects_gcps_between_systems() {
        let wgs = Projection::Geographic;
        let utm = Projection::parse("EPSG:32748").unwrap();
        let gcps = [Gcp { name: "A".into(), x: 107.15, y: -6.33, z: 25.5 }];
        let out = reproject(&gcps, &wgs, &utm);
        // pyproj reference above: 737_847.1140, 9_299_824.0993
        assert_eq!(out, vec![Gcp { name: "A".into(), x: 737_847.114, y: 9_299_824.0993, z: 25.5 }]);
        let back = reproject(&out, &utm, &wgs);
        assert_eq!((back[0].x, back[0].y, back[0].z), (107.15, -6.33, 25.5));
        let tm3 = Projection::parse("EPSG:23834").unwrap();
        let t = reproject(&out, &utm, &tm3);
        assert!((t[0].x - 271_913.7802).abs() < 0.001 && (t[0].y - 800_061.3264).abs() < 0.001, "{t:?}");
    }

    #[test]
    fn utm_round_trip_is_sub_millimetre() {
        let p = Projection::parse("EPSG:32748").unwrap();
        for &(lon, lat) in &[(106.8456, -6.2088), (107.15, -6.33), (102.1, -1.0), (107.9, -8.7)] {
            let (x, y) = p.from_wgs84(lon, lat);
            let (lon2, lat2) = p.to_wgs84(x, y);
            assert!((lon - lon2).abs() < 1e-8, "lon {lon} -> {lon2}");
            assert!((lat - lat2).abs() < 1e-8, "lat {lat} -> {lat2}");
        }
    }

    #[test]
    fn matches_proj_reference_values() {
        // Reference values computed with pyproj 3.8 (PROJ), EPSG:4326 -> target.
        let cases = [
            ("EPSG:32748", 106.827153, -6.175392, 702_178.1227, 9_317_060.2857),
            ("EPSG:32748", 107.15, -6.33, 737_847.1140, 9_299_824.0993),
            ("EPSG:23834", 107.15, -6.33, 271_913.7802, 800_061.3264),
            ("EPSG:32651", 121.0, 14.6, 284_552.1247, 1_615_033.1190),
        ];
        for (def, lon, lat, ex, ey) in cases {
            let p = Projection::parse(def).unwrap();
            let (x, y) = p.from_wgs84(lon, lat);
            assert!((x - ex).abs() < 0.01 && (y - ey).abs() < 0.01, "{def}: ({x}, {y})");
            let (lon2, lat2) = p.to_wgs84(ex, ey);
            assert!((lon - lon2).abs() < 1e-7 && (lat - lat2).abs() < 1e-7, "{def}: ({lon2}, {lat2})");
        }
    }
}
