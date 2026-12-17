//! Core logic for Open GCP Editor.
//!
//! Pure Rust, no I/O: everything takes text or bytes and returns values, so the
//! same code runs natively (tests, a future desktop app) and in the browser via
//! the `gcp-wasm` crate.

pub mod csv;
pub mod exif;
pub mod gcp_list;
pub mod i18n;
pub mod locate;
mod messages;
pub mod geo;
pub mod orientation;
pub mod projection;
pub mod raster;
pub mod target;

use serde::{Deserialize, Serialize};

/// A ground control point surveyed on the ground, in the coordinates of the
/// file's projection (`x` = easting/longitude, `y` = northing/latitude).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Gcp {
    pub name: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

/// A GCP marked on one image, in pixels of the full-resolution image.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Observation {
    pub gcp: String,
    pub image: String,
    pub px: f64,
    pub py: f64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Error(pub String);

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Error {}

pub(crate) fn err<T>(msg: impl Into<String>) -> Result<T, Error> {
    Err(Error(msg.into()))
}
