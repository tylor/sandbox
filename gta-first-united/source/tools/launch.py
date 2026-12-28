# What an iPhone or iPad shows for the moment before the game opens from the Home Screen: the same sunset as body.loading in style.css.
# Writes source/public/assets/launch/ and prints the <link> tags for source/index.html.
import os
from PIL import Image
O = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../public/assets/launch/'); STOPS = [(0, (28, 15, 51)), (.5, (91, 35, 114)), (1, (224, 86, 143))]
SIZES = [(320, 568, 2), (375, 667, 2), (414, 736, 3), (375, 812, 3), (390, 844, 3), (393, 852, 3), (402, 874, 3), (414, 896, 2), (414, 896, 3), (420, 912, 3), (428, 926, 3), (430, 932, 3), (440, 956, 3), (744, 1133, 2), (768, 1024, 2), (810, 1080, 2), (820, 1180, 2), (834, 1194, 2), (834, 1210, 2), (1024, 1366, 2), (1032, 1376, 2)]
def at(t):
    for (a, p), (b, q) in zip(STOPS, STOPS[1:]):
        if t <= b: return tuple(round(x + (y - x) * (t - a) / (b - a)) for x, y in zip(p, q))
for w, h, r in SIZES:
    for way, W, H in (('portrait', w * r, h * r), ('landscape', h * r, w * r)):
        im = Image.new('RGB', (1, H)); im.putdata([at(y / (H - 1)) for y in range(H)]); im.resize((W, H), Image.NEAREST).save(f'{O}{W}x{H}.png', optimize=True)
        print(f'<link rel="apple-touch-startup-image" media="(device-width: {w}px) and (device-height: {h}px) and (-webkit-device-pixel-ratio: {r}) and (orientation: {way})" href="/assets/launch/{W}x{H}.png">')
