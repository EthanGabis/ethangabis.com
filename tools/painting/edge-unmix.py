# Un-mix a cutout's silhouette edge. The painting blended the OLD sky into the outermost pixels of the mountain/hills, and
# the decomposition made them fully OPAQUE — so composite math alone can't fix them (there is no alpha to work with).
# For every pixel within `band` px of the sky, we estimate how much old sky it carries:
#     M   = the layer's own colour, taken from the nearest pixel at least `inset` px inside the silhouette
#     t   = projection of C onto the segment M -> S_old  (0 = pure layer, 1 = pure old sky), clamped
#     C'  = M + t * (S_new - M)                       (the same mix, now of the NEW sky)
# Semi-transparent pixels additionally get the exact composite correction (1-a) * (S_new - S_old).
# usage: python tools/painting/edge-unmix.py <layer.webp> <old-sky> <new-sky> <sky-mask.png> <band> <inset> <out.webp>
import sys, numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter
Image.MAX_IMAGE_PIXELS = None
src, oldp, newp, skym, band, inset, out = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], float(sys.argv[5]), float(sys.argv[6]), sys.argv[7]
CUT = 'cut' in sys.argv[8:]   # also DROP wedges of old sky the cutout swallowed (bright + blue, near the edge)
im = np.asarray(Image.open(src).convert('RGBA')).astype(np.float32); rgb, a = im[..., :3], im[..., 3] / 255
old = np.asarray(Image.open(oldp).convert('RGB')).astype(np.float32); new = np.asarray(Image.open(newp).convert('RGB')).astype(np.float32)
sky = np.asarray(Image.open(skym).convert('L')) > 128
dist = distance_transform_edt(~sky)                                  # px into the layer from the sky
edge = (dist > 0) & (dist <= band) & (a > 0)   # dist>0: the sky itself is never touched (the backplate has no alpha to exclude it)
deep = (dist > inset) & (a > 0.99)                                   # unquestionably the layer's own pixels
idx = distance_transform_edt(~deep, return_distances=False, return_indices=True)
M = rgb[idx[0], idx[1]]                                              # the layer's colour nearest each edge pixel
d = old - M
t = np.clip(np.sum((rgb - M) * d, axis=2) / np.maximum(np.sum(d * d, axis=2), 1), 0, 1)
# beyond the true anti-aliased edge (8 px) the band can only be sky the cutout swallowed, so a pixel is corrected there
# only in proportion to how BLUE it is — the mountain's own blue-grey shade stays put
ex = lambda c: c[..., 2] - np.maximum(c[..., 0], c[..., 1])
blue = np.clip((ex(rgb) - 20) / 40, 0, 1)
t = np.where(dist > 8, t * blue, t)
un = M + t[..., None] * (new - M)                                    # the same mix, of the new sky
res = np.where(edge[..., None], un, rgb)
res = res + (np.where(edge & (a < 0.99), 1 - a, 0))[..., None] * (new - old)   # semi-transparent: exact composite fix
# Residual fringe: where the old sky was a white cloud there is no colour direction to solve against, so a pale blue-violet
# rim can survive. Any edge pixel still bluer than the new sky at that spot is pulled toward it until the excess matches.
over = np.clip(ex(res) - ex(new) - 12, 0, None)
res = np.where(edge[..., None], res + np.clip(over / 40, 0, 1)[..., None] * (new - res), res)
# Deeper than the anti-aliased rim (2 px) a pixel belongs to the layer, so a leftover blue wash there is pulled toward the
# layer's own colour instead — a lavender smear over snow becomes snow.
inner = edge & (dist > 2)
overM = np.clip(ex(res) - ex(M) - 10, 0, None)
res = np.where(inner[..., None], res + np.clip(overM / 40, 0, 1)[..., None] * (M - res), res)
if CUT:   # a bright blue wedge within 20 px of the silhouette is sky, not layer: drop it so the real sky shows (1 px feather)
    lum = rgb.mean(axis=2)
    wedge = (dist > 0) & (dist <= 20) & (ex(rgb) > 20) & (lum > 130) & (a > 0)
    af = np.where(wedge, 0.0, a)
    soft = gaussian_filter(af, 1.0)
    a = np.where(distance_transform_edt(~wedge) <= 2, soft, af)
    print('  cut wedge px', int(wedge.sum()))
if out.endswith(('.jpg', '.jpeg')):                                  # the backplate has no alpha
    Image.fromarray(np.clip(res, 0, 255).astype(np.uint8), 'RGB').save(out, quality=92, subsampling=0)
else:
    Image.fromarray(np.dstack([np.clip(res, 0, 255), a * 255]).astype(np.uint8), 'RGBA').save(out, quality=95, method=6, exact=True)
print('ok', out, 'edge px', int(edge.sum()), 'mean t', round(float(t[edge].mean()), 3))
