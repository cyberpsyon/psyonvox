#!/usr/bin/env python3
"""Generate the PsyonVox favicons, in the CyberPsyon family style.

A #070c14 square with a faint frame, teal corner brackets in the upper-left
and lower-right (pixel-exact at every size, same geometry as cyberpsyon.com,
CertRx and Password Validator), and the speaking-page mark in the centre:
a page with a folded corner whose last line of text is a sound wave.
At 16 px the page is simplified so it stays legible. Needs Pillow 10+:

    python3 scripts/make-icons.py

Writes public/favicon.ico (16, 32, 48), icon-192.png and apple-touch-icon.png.
"""
import math
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BG = (7, 12, 20, 255)
FRAME = (28, 43, 53, 255)
TEAL = (37, 194, 160, 255)

# size -> (bracket thickness px, bracket arm px, frame inset px or None)
GEOMETRY = {
    16: (1, 5, None),
    32: (2, 10, 1),
    48: (3, 14, 1),
    180: (9, 52, 5),
    192: (10, 55, 5),
}


def mark(size):
    """The speaking page on a 24-unit grid (same drawing as SpeakingPage.tsx),
    rendered 8x on a transparent layer and downscaled."""
    ss = 8
    s = size * ss
    layer = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    small = size <= 16
    box = 0.78 if small else 0.62  # share of the icon the 24-unit glyph covers
    u = s * box / 24
    ox = (s - 24 * u) / 2
    oy = (s - 24 * u) / 2
    w = max(1, round((2.6 if small else 1.9) * u))

    def P(x, y):
        return (ox + x * u, oy + y * u)

    def line(pts):
        d.line([P(*p) for p in pts], fill=TEAL, width=w, joint="curve")
        r = w / 2
        for p in (pts[0], pts[-1]):
            x, y = P(*p)
            d.ellipse([x - r, y - r, x + r, y + r], fill=TEAL)

    # Page outline with the folded corner.
    line([(5.5, 2.75), (14.75, 2.75), (18.5, 6.5), (18.5, 21.25), (5.5, 21.25), (5.5, 2.75)])
    line([(14.75, 2.75), (14.75, 6.5), (18.5, 6.5)])
    # Text lines (one at 16 px).
    if not small:
        line([(8.5, 9.25), (13, 9.25)])
    line([(8.5, 12.75), (15.5, 12.75)])
    # Sound-wave line: a sampled sine, 1.5 periods.
    pts = []
    n = 40
    for i in range(n + 1):
        t = i / n
        x = 8 + t * 7.6
        amp = 1.45 if small else 1.15
        pts.append((x, 17.25 - amp * math.sin(t * math.pi * 3)))
    line(pts)
    return layer.resize((size, size), Image.LANCZOS)


def icon(size):
    t, arm, inset = GEOMETRY[size]
    img = Image.new("RGBA", (size, size), BG)
    d = ImageDraw.Draw(img)
    if inset is not None:
        d.rectangle([inset, inset, size - 1 - inset, size - 1 - inset], outline=FRAME, width=1 if size < 100 else 2)
    last = size - 1
    d.rectangle([0, 0, arm - 1, t - 1], fill=TEAL)
    d.rectangle([0, 0, t - 1, arm - 1], fill=TEAL)
    d.rectangle([last - arm + 1, last - t + 1, last, last], fill=TEAL)
    d.rectangle([last - t + 1, last - arm + 1, last, last], fill=TEAL)
    img.alpha_composite(mark(size))
    return img


def main():
    out = ROOT / "public"
    icon(192).save(out / "icon-192.png", optimize=True)
    icon(180).save(out / "apple-touch-icon.png", optimize=True)
    icon(48).save(out / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)],
                  append_images=[icon(16), icon(32)])
    print(f"wrote icons to {out}")


if __name__ == "__main__":
    main()
