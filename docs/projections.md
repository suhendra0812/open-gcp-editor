# Projections

## Supported coordinate systems

All on the WGS84 ellipsoid:

| System | How to write it |
| --- | --- |
| WGS84 geographic | `EPSG:4326`, `WGS84`, `+proj=longlat` |
| WGS84 UTM | `EPSG:326zz` / `EPSG:327zz`, `WGS84 UTM 48S`, `+proj=utm +zone=48 +south` |
| DGN95 / Indonesia TM-3 | `EPSG:23830` – `EPSG:23845` |
| Any Transverse Mercator | `+proj=tmerc ...` (WGS84 datum) |

Other systems, such as `EPSG:3857`, are not supported yet; they need a full
projection library (for example the `proj4rs` crate).

## Projection of the GCP coordinates

Set **Projection** in the side panel to the system the GCP survey was done
in. Coordinates are stored in that system, and the import preview and map
convert them to latitude/longitude to check that they land in the right
place.

## Export projection

The exported `gcp_list.txt` (and `icp_list.txt`) can be written in another
system than the GCP coordinates:

- **Same as the photos** (default): the WGS 84 / UTM zone around the centre
  of the geotagged photos, the system ODM writes its outputs in. For example,
  photos over West Java give `EPSG:32748`.
- **Same as the GCP coordinates**: no conversion.
- **WGS 84 longitude/latitude** (`EPSG:4326`).
- **Other…**: any supported system typed as above.

X and Y are converted through WGS84 and rounded to 0.1 mm (or 1e-8 degrees
for longitude/latitude). Z is written as it is: every supported system is on
the WGS84 ellipsoid, so the projection does not change heights. The
conversions match PROJ (pyproj) to well under a millimetre.
