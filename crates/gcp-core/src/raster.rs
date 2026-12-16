//! TIFF decoding for display: browsers other than Safari cannot show TIFF, and
//! drone TIFFs (multispectral bands, thermal, 16-bit RGB) need a contrast
//! stretch to be visible at all.
//!
//! The output is 8-bit RGBA in the raw (stored) pixel grid, without applying
//! the Orientation tag: that grid is what ODM reads, so marks need no mapping.

use std::io::Cursor;

use tiff::decoder::{Decoder, DecodingResult};
use tiff::tags::Tag;

use crate::{err, Error};

/// An 8-bit RGBA image, row-major, 4 bytes per pixel.
#[derive(Debug, Clone, PartialEq)]
pub struct Rgba {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
}

/// Percentiles used for the stretch of data that is not 8-bit.
const STRETCH_LOW: f64 = 0.02;
const STRETCH_HIGH: f64 = 0.98;
/// Pixels sampled to find the stretch range.
const STRETCH_SAMPLES: usize = 1 << 18;

/// Decode the first image of a TIFF for display.
///
/// - 1–2 samples per pixel: grey (first sample); 3 or more: the first three
///   as RGB. Alpha and extra bands are ignored.
/// - 8-bit unsigned data is shown as is. Other types (16-bit, float, signed)
///   are stretched linearly between the 2nd and 98th percentile of all shown
///   channels together, which keeps the colour balance of RGB images.
/// - `max_dim` > 0 scales the result down (nearest pixel) so neither side
///   exceeds it, for thumbnails. The stretch still uses the full image.
pub fn decode_tiff(bytes: &[u8], max_dim: u32) -> Result<Rgba, Error> {
    let fail = |e: tiff::TiffError| Error(crate::tr!("Cannot read the TIFF: {e}", "TIFF tidak bisa dibaca: {e}"));
    let mut dec = Decoder::new(Cursor::new(bytes)).map_err(fail)?;
    let (w, h) = dec.dimensions().map_err(fail)?;
    let spp = dec.colortype().map_err(fail)?.num_samples() as usize;
    let planar = dec.find_tag_unsigned::<u16>(Tag::PlanarConfiguration).map_err(fail)? == Some(2);
    let mut data = DecodingResult::U8(Vec::new());
    dec.read_image_to_buffer(&mut data).map_err(fail)?;

    let (w, h) = (w as usize, h as usize);
    let n = w * h;
    if n == 0 || spp == 0 {
        return err(crate::tr!("The TIFF has no pixels", "TIFF tidak berisi piksel"));
    }
    let values = Samples(&data);
    if values.len() < n * spp {
        // e.g. a planar image whose other planes did not fit the decoder limits
        return err(crate::tr!("This TIFF pixel layout is not supported yet", "Tata letak piksel TIFF ini belum didukung"));
    }
    // index of sample `c` of pixel `i`
    let at = |i: usize, c: usize| if planar { c * n + i } else { i * spp + c };
    let channels: &[usize] = if spp >= 3 { &[0, 1, 2] } else { &[0] };

    let (lo, hi) = if matches!(data, DecodingResult::U8(_)) {
        (0.0, 255.0)
    } else {
        stretch_range(n, |i| channels.iter().map(move |&c| values.get(at(i, c))))
    };
    let scale = 255.0 / (hi - lo);
    let to_u8 = |v: f64| if v.is_finite() { ((v - lo) * scale).round().clamp(0.0, 255.0) as u8 } else { 0 };

    let (tw, th) = target_size(w, h, max_dim);
    let mut pixels = Vec::with_capacity(tw * th * 4);
    for ty in 0..th {
        let y = (ty * h + h / 2) / th.max(1);
        let y = y.min(h - 1);
        for tx in 0..tw {
            let x = ((tx * w + w / 2) / tw.max(1)).min(w - 1);
            let i = y * w + x;
            let rgb = match channels {
                [c] => {
                    let g = to_u8(values.get(at(i, *c)));
                    [g, g, g]
                }
                _ => [to_u8(values.get(at(i, 0))), to_u8(values.get(at(i, 1))), to_u8(values.get(at(i, 2)))],
            };
            pixels.extend_from_slice(&[rgb[0], rgb[1], rgb[2], 255]);
        }
    }
    Ok(Rgba { width: tw as u32, height: th as u32, pixels })
}

fn target_size(w: usize, h: usize, max_dim: u32) -> (usize, usize) {
    let m = max_dim as usize;
    if m == 0 || (w <= m && h <= m) {
        return (w, h);
    }
    if w >= h {
        (m, (h * m / w).max(1))
    } else {
        ((w * m / h).max(1), m)
    }
}

/// 2nd–98th percentile of the finite values of up to `STRETCH_SAMPLES` pixels.
fn stretch_range<I: Iterator<Item = f64>>(n: usize, pixel: impl Fn(usize) -> I) -> (f64, f64) {
    let step = n.div_ceil(STRETCH_SAMPLES).max(1);
    let mut v: Vec<f64> = (0..n).step_by(step).flat_map(&pixel).filter(|x| x.is_finite()).collect();
    if v.is_empty() {
        return (0.0, 1.0);
    }
    v.sort_by(f64::total_cmp);
    let pick = |q: f64| v[((v.len() - 1) as f64 * q).round() as usize];
    let (mut lo, mut hi) = (pick(STRETCH_LOW), pick(STRETCH_HIGH));
    if hi <= lo {
        (lo, hi) = (v[0], v[v.len() - 1]);
    }
    if hi <= lo {
        hi = lo + 1.0;
    }
    (lo, hi)
}

/// Uniform read access to any sample type as `f64`.
#[derive(Clone, Copy)]
struct Samples<'a>(&'a DecodingResult);

impl Samples<'_> {
    fn len(&self) -> usize {
        match self.0 {
            DecodingResult::U8(v) => v.len(),
            DecodingResult::U16(v) => v.len(),
            DecodingResult::U32(v) => v.len(),
            DecodingResult::U64(v) => v.len(),
            DecodingResult::F16(v) => v.len(),
            DecodingResult::F32(v) => v.len(),
            DecodingResult::F64(v) => v.len(),
            DecodingResult::I8(v) => v.len(),
            DecodingResult::I16(v) => v.len(),
            DecodingResult::I32(v) => v.len(),
            DecodingResult::I64(v) => v.len(),
        }
    }

    fn get(&self, i: usize) -> f64 {
        match self.0 {
            DecodingResult::U8(v) => v[i] as f64,
            DecodingResult::U16(v) => v[i] as f64,
            DecodingResult::U32(v) => v[i] as f64,
            DecodingResult::U64(v) => v[i] as f64,
            DecodingResult::F16(v) => v[i].to_f64(),
            DecodingResult::F32(v) => v[i] as f64,
            DecodingResult::F64(v) => v[i],
            DecodingResult::I8(v) => v[i] as f64,
            DecodingResult::I16(v) => v[i] as f64,
            DecodingResult::I32(v) => v[i] as f64,
            DecodingResult::I64(v) => v[i] as f64,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tiff::encoder::{colortype, TiffEncoder};

    fn encode<C: colortype::ColorType>(w: u32, h: u32, data: &[C::Inner]) -> Vec<u8>
    where
        [C::Inner]: tiff::encoder::TiffValue,
    {
        let mut out = Cursor::new(Vec::new());
        TiffEncoder::new(&mut out).unwrap().write_image::<C>(w, h, data).unwrap();
        out.into_inner()
    }

    fn px(img: &Rgba, x: u32, y: u32) -> [u8; 4] {
        let i = ((y * img.width + x) * 4) as usize;
        img.pixels[i..i + 4].try_into().unwrap()
    }

    #[test]
    fn rgb8_is_shown_unchanged() {
        let data = [10u8, 20, 30, 200, 100, 50];
        let img = decode_tiff(&encode::<colortype::RGB8>(2, 1, &data), 0).unwrap();
        assert_eq!((img.width, img.height), (2, 1));
        assert_eq!(px(&img, 0, 0), [10, 20, 30, 255]);
        assert_eq!(px(&img, 1, 0), [200, 100, 50, 255]);
    }

    #[test]
    fn gray16_is_stretched() {
        // a dim 16-bit band: values 1000..=1099, as from a multispectral camera
        let data: Vec<u16> = (0..100).map(|i| 1000 + i).collect();
        let img = decode_tiff(&encode::<colortype::Gray16>(10, 10, &data), 0).unwrap();
        // 2nd percentile -> black, 98th -> white, grey in between, R = G = B
        assert_eq!(px(&img, 0, 0), [0, 0, 0, 255]);
        assert_eq!(px(&img, 9, 9), [255, 255, 255, 255]);
        let mid = px(&img, 0, 5);
        assert!(mid[0] > 100 && mid[0] < 155 && mid[0] == mid[1] && mid[1] == mid[2], "{mid:?}");
    }

    #[test]
    fn float_with_nan_is_stretched_and_nan_is_black() {
        let mut data: Vec<f32> = (0..16).map(|i| i as f32 / 100.0).collect();
        data[5] = f32::NAN;
        let img = decode_tiff(&encode::<colortype::Gray32Float>(4, 4, &data), 0).unwrap();
        assert_eq!(px(&img, 1, 1), [0, 0, 0, 255]);
        assert_eq!(px(&img, 3, 3), [255, 255, 255, 255]);
    }

    #[test]
    fn rgb16_keeps_colour_balance() {
        // pure red and pure blue pixels must stay red and blue
        let mut data = vec![0u16; 4 * 4 * 3];
        for i in 0..16 {
            data[i * 3 + if i % 2 == 0 { 0 } else { 2 }] = 40000;
        }
        let img = decode_tiff(&encode::<colortype::RGB16>(4, 4, &data), 0).unwrap();
        assert_eq!(px(&img, 0, 0), [255, 0, 0, 255]);
        assert_eq!(px(&img, 1, 0), [0, 0, 255, 255]);
    }

    #[test]
    fn downscales_for_thumbnails() {
        let data: Vec<u8> = (0..(400 * 200)).map(|i| if (i % 400) < 200 { 0 } else { 255 }).collect();
        let img = decode_tiff(&encode::<colortype::Gray8>(400, 200, &data), 100).unwrap();
        assert_eq!((img.width, img.height), (100, 50));
        assert_eq!(img.pixels.len(), 100 * 50 * 4);
        assert_eq!(px(&img, 10, 25), [0, 0, 0, 255]);
        assert_eq!(px(&img, 90, 25), [255, 255, 255, 255]);
    }

    #[test]
    fn compressed_tiffs_decode() {
        use tiff::encoder::{Compression, DeflateLevel};
        let data: Vec<u8> = (0..(64 * 32 * 3)).map(|i| (i * 7 % 256) as u8).collect();
        let methods = [("lzw", Compression::Lzw), ("deflate", Compression::Deflate(DeflateLevel::Balanced)), ("packbits", Compression::Packbits)];
        for (label, compression) in methods {
            let mut out = Cursor::new(Vec::new());
            TiffEncoder::new(&mut out).unwrap().with_compression(compression)
                .write_image::<colortype::RGB8>(64, 32, &data).unwrap();
            let img = decode_tiff(&out.into_inner(), 0).unwrap();
            let rgb: Vec<u8> = img.pixels.chunks(4).flat_map(|p| p[..3].to_vec()).collect();
            assert_eq!(rgb, data, "{label}");
        }
    }

    #[test]
    fn non_tiff_is_an_error() {
        let e = decode_tiff(b"\xFF\xD8\xFF\xE0 jpeg", 0).unwrap_err();
        assert!(e.to_string().starts_with("Cannot read the TIFF"), "{e}");
    }
}
