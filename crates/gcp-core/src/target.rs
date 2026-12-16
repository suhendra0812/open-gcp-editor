//! Find checkerboard GCP targets (two black and two white quadrants) in a
//! photo region, without any trained model.
//!
//! The detector is a ChESS-style X-corner response (Bennett & Lasenby, 2014):
//! 16 samples on a ring around each pixel. At the centre of a checker pattern,
//! opposite samples are alike and samples a quarter turn apart differ; along
//! a straight edge or at an ordinary corner they do not. Running it on a few
//! downscaled copies finds targets from about 12 px to a few hundred px wide.

use serde::{Deserialize, Serialize};

/// Ring radius in pixels at each scale.
const RING: f32 = 5.0;
/// Mean absolute deviation of the ring (0–255 grey levels) below which a
/// pattern is too faint to be a target. Printed black/white targets in drone
/// photos measure 40–65; leaves, curbs and paving mostly stay below 30.
const MIN_CONTRAST: f32 = 20.0;
/// Normalised response (1 = ideal checker) below which a point is dropped.
const MIN_SCORE: f32 = 0.45;
/// Score × contrast below which a candidate is not worth suggesting. On a
/// hand-marked DJI survey every real target scored 26 or more, while this
/// drops weak look-alikes (leaves, grass edges).
const MIN_STRENGTH: f32 = 24.0;

/// A likely target centre in the region's pixels (continuous coordinates:
/// pixel `i` spans `i..i+1`), with its normalised score (0–1: how checker-like
/// the pattern is) and contrast. Candidates are ranked by `strength`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Candidate {
    pub x: f64,
    pub y: f64,
    pub score: f64,
    /// Mean absolute deviation of the ring around it, in grey levels.
    pub contrast: f64,
}

impl Candidate {
    /// Score × contrast: a crisp, high-contrast checker beats a checker-like
    /// pattern in grass or paving.
    pub fn strength(&self) -> f64 {
        self.score * self.contrast
    }
}

struct Gray {
    w: usize,
    h: usize,
    v: Vec<f32>,
}

impl Gray {
    fn from_rgba(rgba: &[u8], w: usize, h: usize) -> Gray {
        let v = rgba
            .as_chunks::<4>()
            .0
            .iter()
            .take(w * h)
            .map(|p| 0.299 * p[0] as f32 + 0.587 * p[1] as f32 + 0.114 * p[2] as f32)
            .collect();
        Gray { w, h, v }
    }

    /// Box-average `k` × `k` blocks.
    fn downscale(&self, k: usize) -> Gray {
        let (w, h) = (self.w / k, self.h / k);
        let mut v = vec![0.0; w * h];
        for y in 0..h {
            for x in 0..w {
                let mut s = 0.0;
                for dy in 0..k {
                    let row = (y * k + dy) * self.w + x * k;
                    s += self.v[row..row + k].iter().sum::<f32>();
                }
                v[y * w + x] = s / (k * k) as f32;
            }
        }
        Gray { w, h, v }
    }

    /// Bilinear sample at pixel-centre coordinates (pixel `i` is at `i`).
    fn at(&self, x: f32, y: f32) -> f32 {
        let (x0, y0) = (x.floor(), y.floor());
        let (fx, fy) = (x - x0, y - y0);
        let (x0, y0) = (x0 as usize, y0 as usize);
        let i = y0 * self.w + x0;
        let (a, b, c, d) = (self.v[i], self.v[i + 1], self.v[i + self.w], self.v[i + self.w + 1]);
        a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy
    }

    /// ChESS response at (x, y) for a ring of radius `r`:
    /// `(response, normalised score, contrast)`. The caller keeps `r + 1`
    /// pixels away from the border.
    fn response(&self, ring: &[(f32, f32); 16], x: f32, y: f32) -> (f32, f32, f32) {
        let s: [f32; 16] = std::array::from_fn(|i| self.at(x + ring[i].0, y + ring[i].1));
        let mean = s.iter().sum::<f32>() / 16.0;
        let sum: f32 = (0..4).map(|n| (s[n] + s[n + 8] - s[n + 4] - s[n + 12]).abs()).sum();
        let diff: f32 = (0..8).map(|n| (s[n] - s[n + 8]).abs()).sum();
        // Mean of a small patch at the centre. At a checker centre it is
        // the ring's mean; on a blob or stripe it is not. Kept soft and a
        // little wide: small, blurred targets in drone photos fail a strict
        // single-pixel test one pixel off their centre.
        let centre = [-1.5f32, 0.0, 1.5]
            .iter()
            .flat_map(|&dy| [-1.5f32, 0.0, 1.5].map(|dx| self.at(x + dx, y + dy)))
            .sum::<f32>()
            / 9.0;
        let response = sum - diff - 6.0 * (mean - centre).abs();
        let deviation: f32 = s.iter().map(|v| (v - mean).abs()).sum();
        let score = if deviation > 0.0 { response / deviation } else { 0.0 };
        (response, score, deviation / 16.0)
    }
}

impl Gray {
    /// How checker-like the ring around (x, y) is, without the centre term:
    /// 1 for an ideal X-corner, 0 or less for edges, blobs and texture.
    fn shape(&self, ring: &[(f32, f32); 16], x: f32, y: f32) -> f32 {
        let s: [f32; 16] = std::array::from_fn(|i| self.at(x + ring[i].0, y + ring[i].1));
        let mean = s.iter().sum::<f32>() / 16.0;
        let sum: f32 = (0..4).map(|n| (s[n] + s[n + 8] - s[n + 4] - s[n + 12]).abs()).sum();
        let diff: f32 = (0..8).map(|n| (s[n] - s[n + 8]).abs()).sum();
        let deviation: f32 = s.iter().map(|v| (v - mean).abs()).sum();
        if deviation > 0.0 { (sum - diff) / deviation } else { 0.0 }
    }
}

fn ring(r: f32) -> [(f32, f32); 16] {
    std::array::from_fn(|i| {
        let a = i as f32 * std::f32::consts::TAU / 16.0;
        (r * a.cos(), r * a.sin())
    })
}

/// Find checkerboard targets in an RGBA region (`width` × `height`).
///
/// `ring_min`..`ring_max` is the expected half-size of one checker quadrant in
/// pixels (a 60 cm target at 2 cm per pixel: about 8–15 px); scales outside
/// that range are skipped. Returns at most `max` candidates, best first.
pub fn find_targets(
    rgba: &[u8],
    width: usize,
    height: usize,
    ring_min: f64,
    ring_max: f64,
    max: usize,
) -> Vec<Candidate> {
    if rgba.len() < width * height * 4 || width < 16 || height < 16 {
        return Vec::new();
    }
    let full = Gray::from_rgba(rgba, width, height);

    // Scales k = 1, 2, 4, …: a ring of RING px on the k-times smaller image.
    let mut scales = Vec::new();
    let mut k = 1usize;
    while (RING as f64) * (k as f64) <= ring_max.max(RING as f64) && width / k >= 24 && height / k >= 24 {
        if (RING as f64) * (2 * k) as f64 > ring_min {
            scales.push(k);
        }
        k *= 2;
    }
    if scales.is_empty() {
        scales.push(1);
    }

    let mut found: Vec<(Candidate, f32)> = Vec::new();
    let small_ring = ring(RING);
    for &k in &scales {
        let g = if k == 1 { None } else { Some(full.downscale(k)) };
        let g = g.as_ref().unwrap_or(&full);
        let border = RING as usize + 2;
        if g.w <= 2 * border || g.h <= 2 * border {
            continue;
        }
        let (w, h) = (g.w, g.h);
        let mut resp = vec![0f32; w * h];
        let mut score = vec![0f32; w * h];
        for y in border..h - border {
            for x in border..w - border {
                let (r, s, c) = g.response(&small_ring, x as f32, y as f32);
                if r > 0.0 && c >= MIN_CONTRAST {
                    resp[y * w + x] = r;
                    score[y * w + x] = s;
                }
            }
        }
        // Local maxima of the response, 7 × 7.
        for y in border..h - border {
            for x in border..w - border {
                let r = resp[y * w + x];
                if r <= 0.0 || score[y * w + x] < MIN_SCORE {
                    continue;
                }
                let is_max = (y.saturating_sub(3)..(y + 4).min(h))
                    .all(|yy| (x.saturating_sub(3)..(x + 4).min(w)).all(|xx| {
                        let o = resp[yy * w + xx];
                        o < r || (o == r && (yy, xx) >= (y, x))
                    }));
                if !is_max {
                    continue;
                }
                // Back to full-resolution pixel centres; refine and score there,
                // so a coarse level's rough hit on a small target cannot
                // outrank the fine level's exact one.
                let cx = (x as f32 + 0.5) * k as f32 - 0.5;
                let cy = (y as f32 + 0.5) * k as f32 - 0.5;
                if let Some(c) = refine(&full, &small_ring, cx, cy, k) {
                    found.push((c, RING * k as f32));
                }
            }
        }
    }

    // Best first; one candidate per target across scales.
    found.sort_by(|a, b| b.0.strength().total_cmp(&a.0.strength()));
    let mut out: Vec<(Candidate, f32)> = Vec::new();
    for (c, r) in found {
        if out.iter().all(|(o, or)| ((o.x - c.x).hypot(o.y - c.y) as f32) > r.max(*or)) {
            out.push((c, r));
        }
        if out.len() == max {
            break;
        }
    }
    out.into_iter().map(|(c, _)| c).collect()
}

/// Candidate near (cx, cy) on the full-resolution image: the response peak
/// within ±(k + 1) pixels with the small ring (an X-corner looks the same at
/// any size right at its centre), the response-weighted centroid around that
/// peak, and the score and contrast there. `None` when nothing there passes.
///
/// The score is the worst checker shape on three rings, 0.6×, 1× and 1.6× the
/// level's ring: a real target is a checker at every radius inside it, while
/// leaves, building corners and paving look like one at a single radius at
/// best. On a hand-marked DJI survey this picked the real target in 47 of 49
/// photos, against 38 for the single-ring score.
fn refine(full: &Gray, ring: &[(f32, f32); 16], cx: f32, cy: f32, k: usize) -> Option<Candidate> {
    let margin = RING + 2.0;
    let inside = |x: f32, y: f32| x >= margin && y >= margin && x < full.w as f32 - margin && y < full.h as f32 - margin;
    let reach = k as i32 + 1;
    let mut best = (f32::MIN, cx, cy);
    let mut grid = Vec::new();
    for dy in -reach..=reach {
        for dx in -reach..=reach {
            let (x, y) = (cx.round() + dx as f32, cy.round() + dy as f32);
            if !inside(x, y) {
                continue;
            }
            let resp = full.response(ring, x, y).0;
            grid.push((x, y, resp));
            if resp > best.0 {
                best = (resp, x, y);
            }
        }
    }
    if best.0 <= 0.0 {
        return None;
    }
    let level = RING * k as f32;
    let fits = |r: f32| best.1 >= r + 2.0 && best.2 >= r + 2.0
        && best.1 < full.w as f32 - r - 2.0 && best.2 < full.h as f32 - r - 2.0;
    let radii = [0.6 * level, level, 1.6 * level];
    if !radii.iter().all(|&r| fits(r)) {
        return None;
    }
    let score = radii.iter().map(|&r| full.shape(&self::ring(r), best.1, best.2)).fold(f32::MAX, f32::min);
    let contrast = full.response(&self::ring(level), best.1, best.2).2;
    if score < MIN_SCORE || contrast < MIN_CONTRAST || score * contrast < MIN_STRENGTH {
        return None;
    }
    let (mut sx, mut sy, mut sw) = (0.0, 0.0, 0.0);
    for &(x, y, resp) in &grid {
        if (x - best.1).abs() <= 1.0 && (y - best.2).abs() <= 1.0 && resp > 0.0 {
            sx += x * resp;
            sy += y * resp;
            sw += resp;
        }
    }
    Some(Candidate {
        x: (sx / sw) as f64 + 0.5,
        y: (sy / sw) as f64 + 0.5,
        score: score as f64,
        contrast: contrast as f64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Deterministic noise.
    struct Lcg(u64);
    impl Lcg {
        fn next(&mut self) -> f32 {
            self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            ((self.0 >> 33) as f32) / (1u64 << 31) as f32
        }
    }

    /// Grass-like background with noise, `w` × `h`, as RGBA.
    fn background(w: usize, h: usize, seed: u64) -> Vec<f32> {
        let mut rng = Lcg(seed);
        let blobs: Vec<(f32, f32, f32, f32)> =
            (0..40).map(|_| (rng.next() * w as f32, rng.next() * h as f32, 5.0 + rng.next() * 30.0, rng.next() * 50.0 - 25.0)).collect();
        (0..w * h)
            .map(|i| {
                let (x, y) = ((i % w) as f32, (i / w) as f32);
                let mut v = 95.0 + 12.0 * (rng.next() - 0.5);
                for &(bx, by, br, bv) in &blobs {
                    if (x - bx).hypot(y - by) < br {
                        v += bv;
                    }
                }
                v
            })
            .collect()
    }

    /// Draw a checker target centred at (cx, cy) (continuous coordinates),
    /// `size` px wide, rotated by `angle` degrees, with a white margin, 4×4
    /// supersampled.
    fn draw_target(v: &mut [f32], w: usize, cx: f32, cy: f32, size: f32, angle: f32) {
        let (sa, ca) = angle.to_radians().sin_cos();
        let half = size / 2.0;
        let reach = (half * 1.6) as i32 + 2;
        for py in (cy as i32 - reach)..(cy as i32 + reach) {
            for px in (cx as i32 - reach)..(cx as i32 + reach) {
                let mut acc = 0.0;
                let mut hit = 0;
                for sy in 0..4 {
                    for sx in 0..4 {
                        let x = px as f32 + (sx as f32 + 0.5) / 4.0 - cx;
                        let y = py as f32 + (sy as f32 + 0.5) / 4.0 - cy;
                        let (u, t) = (x * ca + y * sa, -x * sa + y * ca);
                        if u.abs() < half * 1.25 && t.abs() < half * 1.25 {
                            hit += 1;
                            let dark = (u.abs() < half && t.abs() < half) && ((u >= 0.0) == (t >= 0.0));
                            acc += if dark { 25.0 } else { 235.0 };
                        }
                    }
                }
                if hit > 0 {
                    let i = py as usize * w + px as usize;
                    v[i] = (v[i] * (16 - hit) as f32 + acc) / 16.0;
                }
            }
        }
    }

    fn rgba(v: &[f32]) -> Vec<u8> {
        v.iter().flat_map(|&g| {
            let g = g.clamp(0.0, 255.0) as u8;
            [g / 2, g, g / 3, 255]
        }).collect()
    }

    fn find(w: usize, h: usize, seed: u64, targets: &[(f32, f32, f32, f32)], ring: (f64, f64)) -> Vec<Candidate> {
        let mut v = background(w, h, seed);
        for &(cx, cy, size, angle) in targets {
            draw_target(&mut v, w, cx, cy, size, angle);
        }
        find_targets(&rgba(&v), w, h, ring.0, ring.1, 5)
    }

    #[test]
    fn finds_targets_of_many_sizes_and_angles() {
        for (size, angle) in [(16.0, 0.0), (30.0, 20.0), (60.0, 45.0), (120.0, 70.0), (240.0, 10.0)] {
            let (cx, cy) = (203.3, 187.6);
            let c = find(420, 400, 7, &[(cx, cy, size, angle)], (3.0, 80.0));
            let best = &c[0];
            let err = (best.x - cx as f64).hypot(best.y - cy as f64);
            assert!(err < 0.8, "size {size}, angle {angle}: {best:?} is {err:.2} px off");
            assert!(best.score > 0.7, "size {size}: {best:?}");
        }
    }

    #[test]
    fn plain_ground_has_no_targets() {
        for seed in 1..6 {
            let c = find(300, 300, seed, &[], (3.0, 80.0));
            assert!(c.is_empty(), "seed {seed}: {c:?}");
        }
    }

    #[test]
    fn ignores_edges_and_ordinary_corners() {
        let (w, h) = (300, 300);
        let mut v = background(w, h, 3);
        for y in 0..h {
            for x in 0..w {
                if x > 150 { v[y * w + x] = 220.0; } // a long straight edge
                if (40..110).contains(&x) && (60..130).contains(&y) { v[y * w + x] = 20.0; } // a dark square
            }
        }
        let c = find_targets(&rgba(&v), w, h, 3.0, 80.0, 5);
        assert!(c.is_empty(), "{c:?}");
    }

    #[test]
    fn best_target_first_when_several() {
        let c = find(500, 300, 11, &[(120.5, 150.5, 50.0, 0.0), (380.5, 140.5, 50.0, 30.0)], (5.0, 40.0));
        assert_eq!(c.len(), 2, "{c:?}");
        assert!(c.iter().any(|c| (c.x - 120.5).abs() < 1.0) && c.iter().any(|c| (c.x - 380.5).abs() < 1.0), "{c:?}");
    }

    #[test]
    fn tiny_or_bad_input_gives_nothing() {
        assert!(find_targets(&[0; 64], 4, 4, 3.0, 80.0, 5).is_empty());
        assert!(find_targets(&[0; 10], 100, 100, 3.0, 80.0, 5).is_empty());
    }
}
