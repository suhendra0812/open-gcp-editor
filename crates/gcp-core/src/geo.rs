//! Distances and ranking of images by distance to a GCP.

use serde::{Deserialize, Serialize};

const EARTH_RADIUS_M: f64 = 6_371_008.8;

/// Great-circle distance in metres between two WGS84 lon/lat points (degrees).
pub fn haversine_m(lon1: f64, lat1: f64, lon2: f64, lat2: f64) -> f64 {
    let (p1, p2) = (lat1.to_radians(), lat2.to_radians());
    let dp = p2 - p1;
    let dl = (lon2 - lon1).to_radians();
    let a = (dp / 2.0).sin().powi(2) + p1.cos() * p2.cos() * (dl / 2.0).sin().powi(2);
    2.0 * EARTH_RADIUS_M * a.sqrt().asin()
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ImagePosition {
    pub name: String,
    pub lon: f64,
    pub lat: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RankedImage {
    pub name: String,
    pub distance_m: f64,
}

/// Images sorted by distance from the GCP, nearest first, limited to `max_distance_m`.
pub fn rank_images(gcp_lon: f64, gcp_lat: f64, images: &[ImagePosition], max_distance_m: f64) -> Vec<RankedImage> {
    let mut ranked: Vec<RankedImage> = images
        .iter()
        .map(|i| RankedImage { name: i.name.clone(), distance_m: haversine_m(gcp_lon, gcp_lat, i.lon, i.lat) })
        .filter(|r| r.distance_m <= max_distance_m)
        .collect();
    ranked.sort_by(|a, b| a.distance_m.total_cmp(&b.distance_m));
    ranked
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_degree_of_latitude_is_about_111_km() {
        let d = haversine_m(107.0, -6.0, 107.0, -7.0);
        assert!((d - 111_195.0).abs() < 50.0, "{d}");
    }

    #[test]
    fn ranks_nearest_first_and_filters() {
        let img = |n: &str, lon, lat| ImagePosition { name: n.into(), lon, lat };
        let images = [img("far", 107.01, -6.0), img("near", 107.0001, -6.0), img("mid", 107.001, -6.0)];
        let r = rank_images(107.0, -6.0, &images, 500.0);
        let names: Vec<&str> = r.iter().map(|r| r.name.as_str()).collect();
        assert_eq!(names, ["near", "mid"]);
        assert!(r[0].distance_m < 20.0);
    }
}
