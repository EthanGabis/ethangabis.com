# Put a new sky photo into the meadow assets through mask-sky.png: the mountain/meadow/man pixels stay, only the sky changes.
# usage: python tools/painting/sky-swap.py <sky-photo> <mask-sky.png> <plate-in> <plate-out> [preview.jpg]
import sys, numpy as np
from PIL import Image, ImageFilter
Image.MAX_IMAGE_PIXELS = None
photo, mask, src, out = sys.argv[1:5]; preview = sys.argv[5] if len(sys.argv) > 5 else None
base = Image.open(src).convert('RGB'); W, H = base.size
sky = Image.open(photo).convert('RGB')
# cover-fit the photo to the frame (keeps its aspect; a 16:9 photo maps 1:1), high-quality resample
k = max(W / sky.width, H / sky.height); sky = sky.resize((round(sky.width * k), round(sky.height * k)), Image.LANCZOS)
sky = sky.crop(((sky.width - W) // 2, 0, (sky.width - W) // 2 + W, H))            # anchored to the top: the photo's horizon stays low
m = Image.open(mask).convert('L').resize((W, H)).filter(ImageFilter.GaussianBlur(1.2))   # a touch of feather at the ridge
res = Image.composite(sky, base, m)
res.save(out, quality=92, method=6) if out.endswith('.webp') else res.save(out, quality=92, subsampling=0)
if preview: res.resize((1280, 720)).save(preview, quality=88)
print('ok', out)
