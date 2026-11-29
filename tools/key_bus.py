"""Chroma-key the Gemini bus (generated on flat #00FF00) to a transparent, tightly cropped WebP."""
import sys
from PIL import Image, ImageFilter

src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGBA')
px = im.load()
w, h = im.size
for y in range(h):
    for x in range(w):
        r, g, b, a = px[x, y]
        # green dominance: how much greener than the other channels
        d = g - max(r, b)
        if d > 90:
            px[x, y] = (r, g, b, 0)
        elif d > 30:
            # soft edge + despill
            alpha = int(255 * (90 - d) / 60)
            px[x, y] = (r, max(r, b), b, alpha)
# remove Gemini's corner sparkle area (bottom-right) if isolated, then crop to content
bbox = im.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox()
im = im.crop(bbox)
im.thumbnail((640, 640), Image.LANCZOS)
im.save(out, 'WEBP', quality=88, method=6)
print(out, im.size, bbox)
