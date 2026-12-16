//! GPS position and camera pose from image EXIF/XMP (JPEG or TIFF).
//!
//! Only the start of a file is needed for JPEG: the browser passes the first
//! few hundred KB instead of a whole 20 MB drone photo. Drone XMP (DJI's
//! `drone-dji:` tags) sits right after EXIF, inside that range.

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
    /// Lens and pose, for predicting where a GCP appears in the photo.
    pub camera: Camera,
}

/// What the photo says about its camera. Every field is optional: cameras
/// write different subsets.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Camera {
    /// EXIF FocalLengthIn35mmFilm (mm).
    pub focal_35mm: Option<f64>,
    /// Heading of the top of the image, degrees clockwise from north
    /// (XMP GimbalYawDegree, else FlightYawDegree, else EXIF GPSImgDirection).
    pub yaw: Option<f64>,
    /// Camera pitch in degrees: -90 looks straight down (XMP GimbalPitchDegree).
    pub pitch: Option<f64>,
    /// Height above the take-off point in metres (XMP RelativeAltitude).
    pub relative_alt: Option<f64>,
}

/// Number in an XMP property written as an attribute (`ns:Key="+1.5"`) or an
/// element (`<ns:Key>1.5</ns:Key>`), whatever the namespace prefix.
fn xmp_number(bytes: &[u8], key: &str) -> Option<f64> {
    let needle = format!(":{key}");
    let mut from = 0;
    while let Some(i) = find(&bytes[from..], needle.as_bytes()).map(|i| i + from) {
        from = i + needle.len();
        let rest = &bytes[from..bytes.len().min(from + 40)];
        let value = match rest.first() {
            Some(b'=') if matches!(rest.get(1), Some(b'"' | b'\'')) => &rest[2..],
            Some(b'>') => &rest[1..],
            _ => continue, // a longer key with the same start, e.g. ...DegreeOffset
        };
        let end = value.iter().position(|c| !matches!(c, b'0'..=b'9' | b'.' | b'-' | b'+' | b'e' | b'E'))?;
        if let Some(v) = std::str::from_utf8(&value[..end]).ok().and_then(|t| t.parse::<f64>().ok()) {
            return Some(v).filter(|v| v.is_finite());
        }
    }
    None
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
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

    let rational = |tag| match field(tag).map(|f| &f.value) {
        Some(Value::Rational(v)) if !v.is_empty() => Some(v[0].to_f64()).filter(|v| v.is_finite()),
        _ => None,
    };
    let camera = Camera {
        focal_35mm: uint(&[Tag::FocalLengthIn35mmFilm]).map(f64::from).filter(|f| *f > 0.0),
        yaw: xmp_number(bytes, "GimbalYawDegree")
            .or_else(|| xmp_number(bytes, "FlightYawDegree"))
            .or_else(|| rational(Tag::GPSImgDirection)),
        pitch: xmp_number(bytes, "GimbalPitchDegree"),
        relative_alt: xmp_number(bytes, "RelativeAltitude"),
    };

    Ok(ImageInfo {
        gps,
        width: uint(&[Tag::PixelXDimension, Tag::ImageWidth]),
        height: uint(&[Tag::PixelYDimension, Tag::ImageLength]),
        orientation: uint(&[Tag::Orientation]).filter(|o| (1..=8).contains(o)),
        camera,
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
            Field { tag: Tag::FocalLengthIn35mmFilm, ifd_num: In::PRIMARY, value: Value::Short(vec![24]) },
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
        assert_eq!(info.camera.focal_35mm, Some(24.0));
    }

    #[test]
    fn reads_orientation() {
        let info = read_image_info(&jpeg_with(6.33, 107.15, 95.2, Some(6))).unwrap();
        assert_eq!(info.orientation, Some(6));
        let info = read_image_info(&jpeg_with(6.33, 107.15, 95.2, Some(0))).unwrap();
        assert_eq!(info.orientation, None, "out-of-range values are dropped");
    }

    /// The JPEG from `jpeg_with`, plus a DJI-style XMP block after EXIF.
    fn with_xmp(mut jpeg: Vec<u8>, xmp: &str) -> Vec<u8> {
        let eoi = jpeg.split_off(jpeg.len() - 2);
        let payload = [b"http://ns.adobe.com/xap/1.0/\0".as_slice(), xmp.as_bytes()].concat();
        jpeg.extend_from_slice(&[0xFF, 0xE1]);
        jpeg.extend_from_slice(&((payload.len() + 2) as u16).to_be_bytes());
        jpeg.extend_from_slice(&payload);
        jpeg.extend_from_slice(&eoi);
        jpeg
    }

    #[test]
    fn reads_dji_xmp_pose() {
        let xmp = r#"<x:xmpmeta><rdf:RDF><rdf:Description
            drone-dji:AbsoluteAltitude="+132.51" drone-dji:RelativeAltitude="+80.10"
            drone-dji:GimbalRollDegree="+0.00" drone-dji:GimbalYawDegree="-87.30"
            drone-dji:GimbalPitchDegree="-89.90" drone-dji:FlightYawDegree="+92.10"/>
            </rdf:RDF></x:xmpmeta>"#;
        let info = read_image_info(&with_xmp(jpeg_with_gps(6.33, 107.15, 132.5), xmp)).unwrap();
        assert_eq!(info.camera.yaw, Some(-87.3));
        assert_eq!(info.camera.pitch, Some(-89.9));
        assert_eq!(info.camera.relative_alt, Some(80.1));
    }

    #[test]
    fn reads_xmp_elements_and_falls_back_to_flight_yaw() {
        let xmp = "<rdf:Description><drone:FlightYawDegree>12.5</drone:FlightYawDegree>\
                   <drone:RelativeAltitude>60</drone:RelativeAltitude></rdf:Description>";
        let info = read_image_info(&with_xmp(jpeg_with_gps(6.33, 107.15, 95.2), xmp)).unwrap();
        assert_eq!(info.camera.yaw, Some(12.5));
        assert_eq!(info.camera.pitch, None);
        assert_eq!(info.camera.relative_alt, Some(60.0));
    }

    #[test]
    fn no_xmp_means_no_pose() {
        let info = read_image_info(&jpeg_with_gps(6.33, 107.15, 95.2)).unwrap();
        assert_eq!((info.camera.yaw, info.camera.pitch, info.camera.relative_alt), (None, None, None));
    }

    #[test]
    fn non_images_are_errors() {
        assert!(read_image_info(b"not an image").is_err());
    }
}
