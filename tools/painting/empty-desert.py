"""The desert without its computers: the flat picture that the scene starts with. The engine places the computers on it.
It is the sky plane (drawn 6% large, as in src/scenes/desertConfig.ts) with the dunes plane on top, for both sizes of the painting."""
import sys
from PIL import Image

PRE = 1.06
for d in sys.argv[1:] or ['public/assets/desert', 'public/assets/m/desert']:
    sky, dunes = (Image.open(f'{d}/desert-plane-{n}.webp') for n in ('sky', 'dunes'))
    w, h = sky.size
    x, y = (w - w / PRE) / 2, (h - h / PRE) / 2
    out = sky.convert('RGB').transform((w, h), Image.AFFINE, (1 / PRE, 0, x, 0, 1 / PRE, y), Image.BICUBIC)
    # the sky's texel c shows at .5 + (c - .5) * PRE
    out.paste(dunes.convert('RGB'), (0, 0), dunes.convert('RGBA').getchannel('A'))
    out.save(f'{d}/desert-empty.webp', quality=88, method=6)
    print(d, out.size)
