#!/usr/bin/env python3
"""Render extension PNG icons from icons/icon.svg's geometry.

Dependency-free beyond Pillow. The shield path here mirrors icon.svg
(kept as the editable source of the mark); re-run after editing either:

    python3 extension/scripts/make-icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent.parent
OUT = HERE / "icons"

BG = (11, 17, 20, 255)        # #0b1114 — Veil app background
MINT = (180, 241, 212, 255)   # #b4f1d4
MINT_STRONG = (121, 215, 173, 255)  # #79d7ad


def shield_points(scale: float):
    raw = [(64, 18), (102, 31), (102, 59), (96, 78), (85, 94), (64, 110),
           (43, 94), (32, 78), (26, 59), (26, 31)]
    return [(x * scale, y * scale) for x, y in raw]


def render(size: int) -> Image.Image:
    # Supersample for smooth edges, then downscale.
    ss = 4
    s = size * ss
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    r = 28 * ss
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=r, fill=BG)
    d.rounded_rectangle([3 * ss, 3 * ss, s - 3 * ss, s - 3 * ss],
                        radius=25 * ss, outline=(180, 241, 212, 89), width=3 * ss)
    pts = shield_points(ss)
    d.line(pts + [pts[0]], fill=MINT, width=6 * ss, joint="curve")
    check = [(44 * ss, 65.5 * ss), (58 * ss, 79.5 * ss), (86 * ss, 49 * ss)]
    d.line(check, fill=MINT_STRONG, width=8 * ss, joint="curve")
    # Round line caps.
    for x, y in (check[0], check[-1]):
        rad = 4 * ss
        d.ellipse([x - rad, y - rad, x + rad, y + rad], fill=MINT_STRONG)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for size in (16, 48, 128):
        render(size).save(OUT / f"icon{size}.png")
        print(f"wrote icons/icon{size}.png")
    # The landing page reuses the largest icon as its mark.
    site_assets = HERE.parent / "site" / "assets"
    site_assets.mkdir(parents=True, exist_ok=True)
    render(128).save(site_assets / "logo-mark.png")
    print("wrote site/assets/logo-mark.png")


if __name__ == "__main__":
    main()
