# Sky grade for the meadow: damp the clouds and brighten the blue, inside mask-sky.png only.
#   base = the local blue under the streaks (per-channel minimum over a window WIDER than any streak, sky-only, then a
#          normalised blur so the ridge never bleeds in); damped = base + (img - base) * K   (K = cloud contrast kept)
#   then HSV-style: value * VK, saturation * SK  (a brighter, slightly less inky blue)
# usage: python tools/painting/sky-damp.py <src> <mask> <K> <VK> <SK> <out> [preview.jpg]
import sys, numpy as np
from PIL import Image
from scipy.ndimage import minimum_filter1d, gaussian_filter, maximum_filter
Image.MAX_IMAGE_PIXELS = None
src, mask, K, VK, SK, out = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]), float(sys.argv[5]), sys.argv[6]
preview = sys.argv[7] if len(sys.argv) > 7 else None
img = np.asarray(Image.open(src).convert('RGB')).astype(np.float32)
m = np.asarray(Image.open(mask).convert('L')).astype(np.float32) / 255
# the mask stops short of the silhouettes; extend it through a ring around it wherever the pixel is actually blue-dominant
# (sky and pale cloud), so the grade reaches the ridge without touching green or snow.
blue = np.clip((img[..., 2] - np.maximum(img[..., 0], img[..., 1]) - 24) / 40, 0, 1)
ring = np.clip(maximum_filter(m, size=61) - m, 0, 1)
m = np.clip(m + ring * blue, 0, 1)
m = gaussian_filter(m, 1.5)
WIN, SIG = 801, 140                                              # the widest spiral arm is ~300 px at 4K: the window always reaches blue
sky = m > 0.5
base = np.empty_like(img)
for c in range(3):
    ch = np.where(sky, img[..., c], 1e9)                         # non-sky never wins the minimum
    mn = minimum_filter1d(minimum_filter1d(ch, WIN, axis=0), WIN, axis=1)
    num = gaussian_filter(np.where(sky, mn, 0) * sky, SIG); den = gaussian_filter(sky.astype(np.float32), SIG)
    base[..., c] = num / np.maximum(den, 1e-4)
g = base + (img - base) * K
V = g.max(axis=2, keepdims=True); t = g / np.maximum(V, 1)     # V = max channel, t = the hue shape (max component = 1)
t = 1 - SK * (1 - t)                                             # saturation * SK: pull the low channels toward the max
g = np.minimum(V * VK, 255) * t                                  # value * VK
res = np.clip(img + (g - img) * m[..., None], 0, 255).astype(np.uint8)   # blend by the feathered mask
im = Image.fromarray(res)
if out.endswith('.webp'): im.save(out, quality=92, method=6)
else: im.save(out, quality=92, subsampling=0)
if preview: im.crop((0, 0, 3840, 1300)).resize((1280, 433)).save(preview, quality=88)
print('ok', out)
