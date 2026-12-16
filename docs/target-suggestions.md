# Target suggestions

When a photo is opened for a GCP that is not marked on it yet, the editor
estimates where the GCP should appear and looks for a checkerboard target
there (two dark and two light quadrants, the common survey target).

## How it works

- **Estimate.** From the photo's GPS position, height above take-off
  (`RelativeAltitude`), camera heading and pitch (`GimbalYawDegree`,
  `GimbalPitchDegree`, as written by DJI drones) and the 35 mm equivalent
  focal length in EXIF. Without a height above take-off, GPS altitude minus
  the GCP's Z is used, which is only right when both use the same vertical
  datum. The search area is 8 m plus 8% of the distance from the point below
  the drone, to cover GPS and compass error: drone GPS without RTK is often
  3–9 m off.
- **Search.** A checker-corner detector (ChESS-style, no trained model) scans
  that area at a few scales, keeps points that look like a checker at three
  ring sizes (leaves, roof edges and paving rarely do), and refines the
  strongest, highest-contrast one to sub-pixel accuracy. The editor zooms to
  it and draws a yellow dashed ring with the GCP name and a question mark; the
  status line gives the match score.
- **Accept or not.** Enter, or a click on the ring, marks the GCP there. Esc
  dismisses it; clicking anywhere else marks that spot as usual.
- **No target found** where the GCP should be: the editor zooms to the dashed
  search area so you can mark it by hand.

## Find target

**Find target** (or F) searches the visible area when you are zoomed in, or
the estimated area otherwise. Use it for photos without heading or height
data (other drones, edited photos), or after panning to a target.

## Find on all photos

**Find on all photos** (above the photo strip) searches every nearby photo
that does not have the selected GCP marked yet, outlines the photos with a
suggestion in dashed yellow, and opens the first. Enter accepts a suggestion
and opens the next photo, Esc skips it. TIFF photos are skipped.

## Accuracy

On a DJI Mavic 3 survey (4000 × 3000 photos from 120 m, targets about 27
pixels wide):

- the suggestion was within 1 pixel of the hand-marked centre (median 0.4) in
  47 of 52 photos; 3 were on another object and 2 got none;
- **Find on all photos** checked 40 photos in about 5 seconds, and accepting
  all 15 suggestions for one GCP gave marks within 1 pixel of the hand marks.

A suggestion is only a suggestion: check it, especially for targets that are
not checkerboards (crosses, circles, painted marks), which the detector does
not look for, and near other checker-like patterns such as paving or solar
panels.
