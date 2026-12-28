"""Draws the Home Screen icon (a gold fork leg with its black seal and O-ring) and the plain fog an iPhone or iPad shows while the page opens.
Writes rig/icons, rig/launch and the <link> tags in index.html. python3 rig/icon.py"""
from pathlib import Path
import re

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
(HERE/"icons").mkdir(exist_ok=True)
(HERE/"launch").mkdir(exist_ok=True)


def icon(n, zoom=1.):
    k = 3
    y, x = np.mgrid[0:n*k, 0:n*k]/(n*k)*2 - 1
    x, y = x/zoom, y/zoom
    t = np.radians(28)
    a, b = x*np.cos(t) + y*np.sin(t), -x*np.sin(t) + y*np.cos(t)                # across the leg, and down it
    im = np.empty((*x.shape, 3))
    im[:] = np.array([10, 92, 94])
    im *= (1.12 - .42*np.clip(np.hypot(x+.5, y+.7)/2.2, 0, 1))[..., None]

    def tube(half, top, bottom, stops):
        nonlocal im
        inside = (abs(a) < half) & (b > top) & (b < bottom)
        u = (a/half + 1)/2
        c = np.stack([np.interp(u, [s[0] for s in stops], [s[1][i] for s in stops]) for i in range(3)], -1)
        im = np.where(inside[..., None], c, im)
    shade = (abs(a-.09) < .42)[..., None]
    im = np.where(shade, im*.72, im)
    tube(.30, -3, 3, [(0, (96, 58, 18)), (.2, (190, 134, 62)), (.33, (250, 214, 150)), (.46, (206, 150, 76)), (.8, (128, 82, 30)), (1, (64, 38, 12))])
    rubber = [(0, (5, 7, 7)), (.27, (92, 106, 108)), (.5, (24, 31, 32)), (1, (4, 6, 6))]
    tube(.345, -.44, -.30, rubber)                                              # the O-ring, pushed up by the last big hit
    tube(.43, .26, .40, rubber)
    tube(.50, .40, 3, [(0, (4, 6, 6)), (.24, (70, 84, 86)), (.48, (20, 27, 28)), (1, (3, 5, 5))])
    tube(.50, .47, .50, [(0, (20, 26, 27)), (.24, (130, 146, 147)), (.5, (60, 72, 73)), (1, (12, 16, 16))])
    return Image.fromarray(np.clip(im, 0, 255).astype(np.uint8)).resize((n, n), Image.LANCZOS)


for name, n, zoom in (("icon-192", 192, 1), ("icon-512", 512, 1), ("icon-maskable-512", 512, .84), ("apple-touch-icon", 180, 1)):
    icon(n, zoom).save(HERE/f"icons/{name}.png", optimize=True)

SIZES = [(320, 568, 2), (375, 667, 2), (414, 736, 3), (375, 812, 3), (390, 844, 3), (393, 852, 3), (402, 874, 3), (414, 896, 2), (414, 896, 3), (420, 912, 3), (428, 926, 3), (430, 932, 3), (440, 956, 3), (744, 1133, 2), (768, 1024, 2), (810, 1080, 2), (820, 1180, 2), (834, 1194, 2), (834, 1210, 2), (1024, 1366, 2), (1032, 1376, 2)]
links = []
for w, h, r in SIZES:
    for way, W, H in (("portrait", w*r, h*r), ("landscape", h*r, w*r)):
        im = Image.new("P", (W, H), 0)
        im.putpalette([127, 145, 141])
        im.save(HERE/f"launch/{W}x{H}.png", optimize=True)
        links.append(f'<link rel="apple-touch-startup-image" media="(device-width: {w}px) and (device-height: {h}px) and (-webkit-device-pixel-ratio: {r}) and (orientation: {way})" href="rig/launch/{W}x{H}.png">')
page = HERE.parent/"index.html"
page.write_text(re.sub(r"<!--launch-->(.*?<!--/launch-->)?", lambda _: "<!--launch-->\n" + "\n".join(links) + "\n<!--/launch-->", page.read_text(), count=1, flags=re.S))
