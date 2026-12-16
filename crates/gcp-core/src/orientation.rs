//! EXIF orientation: mapping between stored ("raw") and displayed pixels.
//!
//! ODM/OpenSfM read photos with OpenCV's `IMREAD_IGNORE_ORIENTATION`, so the
//! pixel coordinates in `gcp_list.txt` refer to the raw pixel grid as stored in
//! the file. Browsers display photos rotated upright per the EXIF Orientation
//! tag. The editor shows the upright photo and converts every click back to
//! raw pixels, so marks stay valid for ODM.
//!
//! Coordinates are continuous: `0..width` across the image, so a pixel edge at
//! `x` maps to `width - x` when mirrored.

/// Map a point on the raw image (`raw_w` × `raw_h`, as stored) to the image
/// displayed with EXIF `orientation` (1–8). Unknown values are treated as 1.
pub fn raw_to_display(orientation: u32, raw_w: f64, raw_h: f64, x: f64, y: f64) -> (f64, f64) {
    let (w, h) = (raw_w, raw_h);
    match orientation {
        2 => (w - x, y),     // mirrored horizontally
        3 => (w - x, h - y), // rotated 180°
        4 => (x, h - y),     // mirrored vertically
        5 => (y, x),         // transposed
        6 => (h - y, x),     // rotated 90° clockwise
        7 => (h - y, w - x), // transversed
        8 => (y, w - x),     // rotated 90° counter-clockwise
        _ => (x, y),
    }
}

/// Inverse of [`raw_to_display`]: a point on the displayed image back to raw pixels.
pub fn display_to_raw(orientation: u32, raw_w: f64, raw_h: f64, u: f64, v: f64) -> (f64, f64) {
    let (w, h) = (raw_w, raw_h);
    match orientation {
        2 => (w - u, v),
        3 => (w - u, h - v),
        4 => (u, h - v),
        5 => (v, u),
        6 => (v, h - u),
        7 => (w - v, h - u),
        8 => (w - v, u),
        _ => (u, v),
    }
}

/// Orientations 5–8 swap width and height on display.
pub fn swaps_axes(orientation: u32) -> bool {
    (5..=8).contains(&orientation)
}

#[cfg(test)]
mod tests {
    use super::*;

    const W: usize = 4;
    const H: usize = 3;

    /// Rotate/mirror a W×H grid of labelled pixels the way the EXIF spec
    /// describes each orientation, independently of the functions under test.
    fn displayed(orientation: u32) -> Vec<Vec<usize>> {
        let raw: Vec<Vec<usize>> = (0..H).map(|r| (0..W).map(|c| r * W + c).collect()).collect();
        let transpose = |g: &Vec<Vec<usize>>| -> Vec<Vec<usize>> {
            (0..g[0].len()).map(|c| g.iter().map(|row| row[c]).collect()).collect()
        };
        let flip_h = |g: Vec<Vec<usize>>| g.into_iter().map(|r| r.into_iter().rev().collect()).collect::<Vec<_>>();
        let flip_v = |g: Vec<Vec<usize>>| g.into_iter().rev().collect::<Vec<_>>();
        match orientation {
            1 => raw,
            2 => flip_h(raw),
            3 => flip_v(flip_h(raw)),
            4 => flip_v(raw),
            5 => transpose(&raw),
            6 => flip_h(transpose(&raw)), // 90° clockwise
            7 => flip_v(flip_h(transpose(&raw))),
            8 => flip_v(transpose(&raw)), // 90° counter-clockwise
            _ => unreachable!(),
        }
    }

    #[test]
    fn pixel_centres_land_where_the_spec_puts_them() {
        for o in 1..=8 {
            let shown = displayed(o);
            assert_eq!(shown.len() == W, swaps_axes(o), "orientation {o}");
            for (r, row) in shown.iter().enumerate() {
                for (c, &label) in row.iter().enumerate() {
                    // the raw pixel `label` must map to display pixel (c, r)
                    let (x, y) = ((label % W) as f64 + 0.5, (label / W) as f64 + 0.5);
                    let (u, v) = raw_to_display(o, W as f64, H as f64, x, y);
                    assert!((u - (c as f64 + 0.5)).abs() < 1e-9 && (v - (r as f64 + 0.5)).abs() < 1e-9,
                        "orientation {o}: raw ({x},{y}) -> ({u},{v}), expected ({c}.5,{r}.5)");
                }
            }
        }
    }

    #[test]
    fn display_to_raw_inverts() {
        for o in 0..=9 {
            for &(x, y) in &[(0.0, 0.0), (5472.0, 3648.0), (1234.5, 987.25), (5000.0, 10.0)] {
                let (u, v) = raw_to_display(o, 5472.0, 3648.0, x, y);
                let (x2, y2) = display_to_raw(o, 5472.0, 3648.0, u, v);
                assert!((x - x2).abs() < 1e-9 && (y - y2).abs() < 1e-9, "orientation {o}");
            }
        }
    }
}
