//! GPS position from image EXIF (JPEG or TIFF).
//!
//! Only the start of a file is needed for JPEG: the browser passes the first
//! few hundred KB instead of a whole 20 MB drone photo.

use std::io::Cursor;

use exif::{In, Reader, Tag, Value};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GpsPosition {
    pub lon: f64,
    pub lat: f64,
    pub alt: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ImageInfo {
    pub gps: Option<GpsPosition>,
    /// Stored (raw) pixel size, before EXIF orientation is applied.
    pub width: Option<u32>,
    pub height: Option<u32>,
    /// EXIF Orientation tag, 1–8 (1 = upright). `None` when absent.
    pub orientation: Option<u32>,
}

/// Read EXIF from image bytes. `Ok` with `gps: None` when the image has EXIF but
/// no GPS; `Err` when no EXIF block could be read at all.
pub fn read_image_info(bytes: &[u8]) -> Result<ImageInfo, crate::Error> {
    let exif = Reader::new()
        .read_from_container(&mut Cursor::new(bytes))
        .map_err(|e| crate::Error(crate::tr!("Cannot read EXIF: {e}", "EXIF tidak bisa dibaca: {e}")))?;

    let field = |tag| exif.get_field(tag, In::PRIMARY);
    let dms = |tag| match field(tag).map(|f| &f.value) {
        Some(Value::Rational(v)) if v.len() == 3 => {
            Some(v[0].to_f64() + v[1].to_f64() / 60.0 + v[2].to_f64() / 3600.0)
        }
        _ => None,
    };
    let reference = |tag| field(tag).map(|f| f.display_value().to_string().to_ascii_uppercase());
    let uint = |tags: &[Tag]| tags.iter().find_map(|&t| field(t).and_then(|f| f.value.get_uint(0)));

    let gps = match (dms(Tag::GPSLatitude), dms(Tag::GPSLongitude)) {
        (Some(lat), Some(lon)) => {
            let lat = if reference(Tag::GPSLatitudeRef).as_deref() == Some("S") { -lat } else { lat };
            let lon = if reference(Tag::GPSLongitudeRef).as_deref() == Some("W") { -lon } else { lon };
            let alt = match field(Tag::GPSAltitude).map(|f| &f.value) {
                Some(Value::Rational(v)) if !v.is_empty() => {
                    let below = field(Tag::GPSAltitudeRef).and_then(|f| f.value.get_uint(0)) == Some(1);
                    Some(if below { -v[0].to_f64() } else { v[0].to_f64() })
                }
                _ => None,
            };
            Some(GpsPosition { lon, lat, alt })
        }
        _ => None,
    };

    Ok(ImageInfo {
        gps,
        width: uint(&[Tag::PixelXDimension, Tag::ImageWidth]),
        height: uint(&[Tag::PixelYDimension, Tag::ImageLength]),
        orientation: uint(&[Tag::Orientation]).filter(|o| (1..=8).contains(o)),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use exif::experimental::Writer;
    use exif::{Field, Rational};

    fn rational(v: f64) -> Rational {
        Rational { num: (v * 10_000.0).round() as u32, denom: 10_000 }
    }

    fn dms(deg: f64) -> Value {
        let d = deg.trunc();
        let m = ((deg - d) * 60.0).trunc();
        let s = (deg - d - m / 60.0) * 3600.0;
        Value::Rational(vec![rational(d), rational(m), rational(s)])
    }

    /// Minimal JPEG: SOI, APP1 "Exif" with a TIFF block, EOI.
    fn jpeg_with_gps(lat: f64, lon: f64, alt: f64) -> Vec<u8> {
        jpeg_with(lat, lon, alt, None)
    }

    fn jpeg_with(lat: f64, lon: f64, alt: f64, orientation: Option<u16>) -> Vec<u8> {
        let mut fields = vec![
            Field { tag: Tag::GPSLatitudeRef, ifd_num: In::PRIMARY, value: Value::Ascii(vec![b"S".to_vec()]) },
            Field { tag: Tag::GPSLatitude, ifd_num: In::PRIMARY, value: dms(lat) },
            Field { tag: Tag::GPSLongitudeRef, ifd_num: In::PRIMARY, value: Value::Ascii(vec![b"E".to_vec()]) },
            Field { tag: Tag::GPSLongitude, ifd_num: In::PRIMARY, value: dms(lon) },
            Field { tag: Tag::GPSAltitudeRef, ifd_num: In::PRIMARY, value: Value::Byte(vec![0]) },
            Field { tag: Tag::GPSAltitude, ifd_num: In::PRIMARY, value: Value::Rational(vec![rational(alt)]) },
            Field { tag: Tag::PixelXDimension, ifd_num: In::PRIMARY, value: Value::Long(vec![5472]) },
            Field { tag: Tag::PixelYDimension, ifd_num: In::PRIMARY, value: Value::Long(vec![3648]) },
        ];
        if let Some(o) = orientation {
            fields.push(Field { tag: Tag::Orientation, ifd_num: In::PRIMARY, value: Value::Short(vec![o]) });
        }
        let mut writer = Writer::new();
        for f in &fields {
            writer.push_field(f);
        }
        let mut tiff = Cursor::new(Vec::new());
        writer.write(&mut tiff, false).unwrap();
        let tiff = tiff.into_inner();

        let mut jpeg = vec![0xFF, 0xD8, 0xFF, 0xE1];
        jpeg.extend_from_slice(&((tiff.len() + 8) as u16).to_be_bytes());
        jpeg.extend_from_slice(b"Exif\0\0");
        jpeg.extend_from_slice(&tiff);
        jpeg.extend_from_slice(&[0xFF, 0xD9]);
        jpeg
    }

    #[test]
    fn reads_gps_and_size_from_jpeg() {
        let info = read_image_info(&jpeg_with_gps(6.33, 107.15, 95.2)).unwrap();
        let gps = info.gps.unwrap();
        assert!((gps.lat + 6.33).abs() < 1e-6, "{gps:?}");
        assert!((gps.lon - 107.15).abs() < 1e-6, "{gps:?}");
        assert!((gps.alt.unwrap() - 95.2).abs() < 1e-6);
        assert_eq!((info.width, info.height), (Some(5472), Some(3648)));
        assert_eq!(info.orientation, None);
    }

    #[test]
    fn reads_orientation() {
        let info = read_image_info(&jpeg_with(6.33, 107.15, 95.2, Some(6))).unwrap();
        assert_eq!(info.orientation, Some(6));
        let info = read_image_info(&jpeg_with(6.33, 107.15, 95.2, Some(0))).unwrap();
        assert_eq!(info.orientation, None, "out-of-range values are dropped");
    }

    #[test]
    fn non_images_are_errors() {
        assert!(read_image_info(b"not an image").is_err());
    }
}
