//! Where a GCP should appear in a photo, from the photo's GPS position, height,
//! heading and lens (pinhole camera, no lens distortion).
//!
//! Drone GPS and compass are only accurate to a few metres and degrees, so the
//! result comes with a search radius; `target` then looks for the target
//! inside it.

use serde::{Deserialize, Serialize};

use crate::exif::Camera;

/// Diagonal of a 35 mm film frame (36 × 24 mm), which defines the 35 mm
/// equivalent focal length whatever the sensor's aspect ratio.
const FILM_DIAGONAL_MM: f64 = 43.266_615;
const EARTH_RADIUS_M: f64 = 6_371_008.8;

/// A photo: GPS position, raw pixel size and camera metadata.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Shot {
    pub lon: f64,
    pub lat: f64,
    /// GPS altitude (metres), used when the photo has no height above take-off.
    pub alt: Option<f64>,
    pub width: f64,
    pub height: f64,
    pub camera: Camera,
}

/// Predicted position in raw pixels, with a search radius in pixels and the
/// ground sample distance (metres per pixel) at the GCP.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Prediction {
    pub x: f64,
    pub y: f64,
    pub radius: f64,
    pub gsd: f64,
}

/// Predict where a GCP at WGS84 `lon`/`lat` (elevation `z`, if known) lands
/// in the photo. `None` when the photo lacks focal length, heading or height,
/// or the GCP is behind the camera.
///
/// Height above the GCP comes from the drone's height above take-off when the
/// photo has it (assuming the GCP is near take-off level), else from GPS
/// altitude minus the GCP elevation (only right when both use the same
/// vertical datum).
pub fn predict(shot: &Shot, lon: f64, lat: f64, z: Option<f64>) -> Option<Prediction> {
    let cam = &shot.camera;
    let focal = cam.focal_35mm? * shot.width.hypot(shot.height) / FILM_DIAGONAL_MM;
    let yaw = cam.yaw?.to_radians();
    let pitch = cam.pitch.unwrap_or(-90.0).to_radians();
    let h = cam.relative_alt.or_else(|| Some(shot.alt? - z?))?;
    if h.is_nan() || h <= 1.0 || shot.width.is_nan() || shot.width <= 0.0 || shot.height.is_nan() || shot.height <= 0.0 {
        return None;
    }

    // GCP relative to the camera in local east/north/up metres.
    let east = (lon - shot.lon).to_radians() * shot.lat.to_radians().cos() * EARTH_RADIUS_M;
    let north = (lat - shot.lat).to_radians() * EARTH_RADIUS_M;
    let d = [east, north, -h];

    // Camera axes: level camera looking along the heading, then pitched about
    // its right-hand axis. At pitch -90 it looks down with the image top
    // towards the heading.
    let ahead = [yaw.sin(), yaw.cos(), 0.0];
    let right = [yaw.cos(), -yaw.sin(), 0.0];
    let up = [0.0, 0.0, 1.0];
    let (sp, cp) = pitch.sin_cos();
    let forward = [ahead[0] * cp + up[0] * sp, ahead[1] * cp + up[1] * sp, ahead[2] * cp + up[2] * sp];
    let top = [up[0] * cp - ahead[0] * sp, up[1] * cp - ahead[1] * sp, up[2] * cp - ahead[2] * sp];
    let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

    let depth = dot(d, forward);
    if depth <= 0.0 {
        return None;
    }
    let x = shot.width / 2.0 + focal * dot(d, right) / depth;
    let y = shot.height / 2.0 - focal * dot(d, top) / depth;

    let range = (east * east + north * north + h * h).sqrt();
    let gsd = range / focal;
    // Drone GPS (without RTK) puts photos several metres off: up to 9 m on a
    // DJI Mavic 3 survey, varying per flight line. Heading and height errors
    // grow with the distance from the point below the drone. A wider area
    // finds no more targets there, only more look-alikes.
    let error_m = 8.0 + 0.08 * east.hypot(north);
    Some(Prediction { x, y, radius: (error_m / gsd).max(40.0), gsd })
}

#[cfg(test)]
mod tests {
    use super::*;

    const LON: f64 = 107.15;
    const LAT: f64 = -6.33;
    /// metres → degrees at the test latitude
    fn east_deg(m: f64) -> f64 {
        (m / (EARTH_RADIUS_M * LAT.to_radians().cos())).to_degrees()
    }
    fn north_deg(m: f64) -> f64 {
        (m / EARTH_RADIUS_M).to_degrees()
    }

    /// 4000 × 3000 photo, 24 mm equivalent, 100 m up.
    fn shot(yaw: f64, pitch: Option<f64>) -> Shot {
        Shot {
            lon: LON,
            lat: LAT,
            alt: None,
            width: 4000.0,
            height: 3000.0,
            camera: Camera { focal_35mm: Some(24.0), yaw: Some(yaw), pitch, relative_alt: Some(100.0) },
        }
    }

    fn focal() -> f64 {
        24.0 * 5000.0 / FILM_DIAGONAL_MM
    }

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() < 0.05
    }

    #[test]
    fn straight_below_is_the_centre() {
        let p = predict(&shot(37.0, None), LON, LAT, None).unwrap();
        assert!(close(p.x, 2000.0) && close(p.y, 1500.0), "{p:?}");
        assert!((p.gsd - 100.0 / focal()).abs() < 1e-9);
    }

    #[test]
    fn heading_north_east_is_right_and_north_is_up() {
        let f = focal();
        let p = predict(&shot(0.0, Some(-90.0)), LON + east_deg(10.0), LAT, None).unwrap();
        assert!(close(p.x, 2000.0 + f * 0.1) && close(p.y, 1500.0), "{p:?}");
        let p = predict(&shot(0.0, Some(-90.0)), LON, LAT + north_deg(10.0), None).unwrap();
        assert!(close(p.x, 2000.0) && close(p.y, 1500.0 - f * 0.1), "{p:?}");
    }

    #[test]
    fn heading_east_puts_east_at_the_top() {
        let f = focal();
        let p = predict(&shot(90.0, Some(-90.0)), LON + east_deg(10.0), LAT, None).unwrap();
        assert!(close(p.x, 2000.0) && close(p.y, 1500.0 - f * 0.1), "{p:?}");
        // and north to the left
        let p = predict(&shot(90.0, Some(-90.0)), LON, LAT + north_deg(10.0), None).unwrap();
        assert!(close(p.x, 2000.0 - f * 0.1) && close(p.y, 1500.0), "{p:?}");
    }

    #[test]
    fn oblique_camera_sees_ahead_in_the_centre() {
        // pitched 45° down towards the north: the ground point 100 m north is centred
        let p = predict(&shot(0.0, Some(-45.0)), LON, LAT + north_deg(100.0), None).unwrap();
        assert!(close(p.x, 2000.0) && close(p.y, 1500.0), "{p:?}");
        // and the point below the drone is far down, outside the frame
        let p = predict(&shot(0.0, Some(-45.0)), LON, LAT, None).unwrap();
        assert!(p.y > 3000.0, "{p:?}");
    }

    #[test]
    fn height_from_gps_altitude_needs_the_gcp_elevation() {
        let mut s = shot(0.0, None);
        s.camera.relative_alt = None;
        s.alt = Some(125.0);
        assert_eq!(predict(&s, LON, LAT, None), None);
        let p = predict(&s, LON + east_deg(5.0), LAT, Some(25.0)).unwrap();
        assert!(close(p.x, 2000.0 + focal() * 0.05), "{p:?}");
    }

    #[test]
    fn missing_metadata_gives_nothing() {
        let mut s = shot(0.0, None);
        s.camera.yaw = None;
        assert_eq!(predict(&s, LON, LAT, None), None);
        let mut s = shot(0.0, None);
        s.camera.focal_35mm = None;
        assert_eq!(predict(&s, LON, LAT, None), None);
    }

    #[test]
    fn search_radius_grows_with_distance() {
        let near = predict(&shot(0.0, None), LON + east_deg(5.0), LAT, None).unwrap();
        let far = predict(&shot(0.0, None), LON + east_deg(60.0), LAT, None).unwrap();
        assert!(far.radius > near.radius, "{near:?} {far:?}");
        // about 8 m of GPS error at ~3.6 cm per pixel
        assert!(near.radius > 200.0 && near.radius < 300.0, "{near:?}");
    }
}
