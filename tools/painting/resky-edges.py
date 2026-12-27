# Re-sky a cutout's edges. The painting anti-aliased / hazed each silhouette against the OLD sky, and the decomposition's
# alpha even swallowed thin bands of it. Instead of recolouring those pixels (jagged rims), swap the sky INSIDE them:
# per pixel, f = how much old sky it carries (its blue excess relative to the old sky's at that spot; semi-transparent
# pixels: at least 1-alpha), then C += f * (newSky - oldSky). The painting's own soft halo survives, now in the new sky's colour.
# usage: python tools/painting/resky-edges.py <layer.webp> <old-sky-plate> <new-sky-plate> <sky-mask.png> <band px> <out.webp>
import sys, numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt
Image.MAX_IMAGE_PIXELS = None
src, oldp, newp, skym, band, out = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], float(sys.argv[5]), sys.argv[6]
im = np.asarray(Image.open(src).convert('RGBA')).astype(np.float32); rgb, a = im[..., :3], im[..., 3] / 255
old = np.asarray(Image.open(oldp).convert('RGB')).astype(np.float32); new = np.asarray(Image.open(newp).convert('RGB')).astype(np.float32)
sky = np.asarray(Image.open(skym).convert('L')) > 128
dist = distance_transform_edt(~sky)
near = (dist <= band) & (a > 0)
ex = lambda c: c[..., 2] - np.maximum(c[..., 0], c[..., 1])
exo = ex(old); exc = ex(rgb)
f_blue = np.where(exo > 40, np.clip((exc - 8) / np.maximum(exo - 8, 1), 0, 1), 0)   # blueness relative to the old sky here (0 under white clouds)
# literally-still-the-old-sky pixels, but ONLY in the first 10 px: deeper in, the mountain's own blue-grey shade matches too
close = (np.linalg.norm(rgb - old, axis=2) < 70) & (dist <= 10)
f = np.where(near, np.maximum(np.maximum(f_blue, close.astype(np.float32)), np.where(a < 0.99, 1 - a, 0)), 0)
res = rgb + f[..., None] * (new - old)
Image.fromarray(np.dstack([np.clip(res, 0, 255), a * 255]).astype(np.uint8), 'RGBA').save(out, quality=95, method=6, exact=True)
print('ok', out, 'touched px', int((f > 0.02).sum()))
