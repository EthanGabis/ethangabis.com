# Feather a cutout plane's silhouette so magnification doesn't show texel steps: alpha -> gaussian(alpha, sigma) and the
# colour under every non-opaque pixel -> its nearest opaque pixel's colour (no background/black fringe under the soft edge).
# Only the silhouette moves; the baked contact shadow (semi-transparent, dark) keeps both its alpha and its colour.
# usage: python tools/painting/feather-plane.py <in.webp> <sigma> <out.webp>
import sys, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, distance_transform_edt
Image.MAX_IMAGE_PIXELS = None
src, sigma, out = sys.argv[1], float(sys.argv[2]), sys.argv[3]
im = np.asarray(Image.open(src).convert('RGBA')).astype(np.float32)
rgb, a = im[..., :3], im[..., 3]
opaque = a >= 250
dist, idx = distance_transform_edt(~opaque, return_distances=True, return_indices=True)
rgb2 = rgb[idx[0], idx[1]]
fringe = ~opaque & (dist <= 3)                                # ONLY the silhouette's fringe: the baked shadow keeps its own dark colour
rgb = np.where(fringe[..., None], rgb2, rgb)
ab = gaussian_filter(a, sigma)
# keep whichever is softer at each pixel: outside the silhouette the blur adds alpha (a>0 fringe), inside it removes some
edge = gaussian_filter(opaque.astype(np.float32), sigma)      # where the hard silhouette is (0..1 around the boundary)
near = (edge > 0.001) & (edge < 0.999)
a2 = np.where(near, ab, a)
res = np.dstack([rgb, a2]).clip(0, 255).astype(np.uint8)
Image.fromarray(res, 'RGBA').save(out, quality=95, method=6, exact=True)
print('ok', out)
