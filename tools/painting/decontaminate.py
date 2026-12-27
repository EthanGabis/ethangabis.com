# Edge decontamination for a cutout layer bordering the sky: the painting blended the OLD dark-blue sky into the
# silhouette's outermost pixels (semi-transparent ones and the last opaque row), which reads as a dark hairline once the
# sky changes. Contaminated = within 8 px of the sky AND (semi-transparent OR blue-dominant), plus every semi-transparent
# pixel anywhere; each takes the colour of the nearest clean opaque pixel. Alpha is untouched.
# usage: python tools/painting/decontaminate.py <in.webp> <sky-mask.png> <out.webp> [band px=8] [blue excess=25] [cut]
#   `cut`: blue pixels in the band are sky the cutout swallowed — they become transparent (1 px feather) instead of recoloured
#   mountain: band 120 / excess 70 (the cutout swallowed sky wedges; nothing on it is that blue) · hills: 8 / 25 (the lake is blue)
import sys, numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter
Image.MAX_IMAGE_PIXELS = None
src, skym, out = sys.argv[1:4]; CUT = 'cut' in sys.argv[6:]; BAND = float(sys.argv[4]) if len(sys.argv) > 4 else 8; EXCESS = int(sys.argv[5]) if len(sys.argv) > 5 else 25
im = np.asarray(Image.open(src).convert('RGBA')); rgb = im[..., :3].astype(np.int16); a = im[..., 3]
sky = np.asarray(Image.open(skym).convert('L')) > 128
near_sky = distance_transform_edt(~sky) <= BAND
blue = rgb[..., 2] > np.maximum(rgb[..., 0], rgb[..., 1]) + EXCESS
partial = (a > 0) & (a < 253)
bad = partial | (near_sky & blue & (a > 0))
clean = (a >= 253) & ~bad
idx = distance_transform_edt(~clean, return_distances=False, return_indices=True)
rgb2 = np.where(bad[..., None], rgb[idx[0], idx[1]], rgb)
a2 = a.astype(np.float32)
if CUT:
    wedge = near_sky & blue & (a >= 253)
    a2[wedge] = 0
    soft = gaussian_filter(a2, 1.0); touch = distance_transform_edt(~wedge) <= 2
    a2 = np.where(touch, soft, a2)                             # feather only where the wedge was cut
Image.fromarray(np.dstack([rgb2, np.clip(a2, 0, 255)]).astype(np.uint8), 'RGBA').save(out, quality=95, method=6, exact=True)
print('ok', out, 'replaced px', int(bad.sum()))
