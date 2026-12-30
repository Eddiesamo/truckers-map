#!/usr/bin/env python3
"""Draw the home-screen icons. Needs Pillow: pip install pillow

Run from the project folder:

    python3 scripts/make-icons.py
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "www" / "icons"
NAVY = (20, 32, 51, 255)
AMBER = (240, 162, 2, 255)
WHITE = (255, 255, 255, 255)


def draw(size, maskable):
    image = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    pen = ImageDraw.Draw(image)
    if maskable:
        pen.rectangle([0, 0, size, size], fill=NAVY)
        radius = size * 0.30
    else:
        pen.rounded_rectangle([0, 0, size - 1, size - 1], radius=size * 0.22, fill=NAVY)
        radius = size * 0.34
    cx = cy = size / 2
    pen.ellipse([cx - radius, cy - radius, cx + radius, cy + radius], fill=AMBER)

    def box(x0, y0, x1, y1):
        # Coordinates are percentages of the icon, not of the circle.
        return [size * x0, size * y0, size * x1, size * y1]

    # Trailer, cab, and two wheels. Dark shapes read on the amber disc.
    pen.rounded_rectangle(box(0.22, 0.40, 0.52, 0.58), radius=size * 0.03, fill=NAVY)
    pen.rounded_rectangle(box(0.50, 0.46, 0.70, 0.58), radius=size * 0.025, fill=NAVY)
    # Cab window.
    pen.rectangle(box(0.56, 0.48, 0.66, 0.54), fill=WHITE)
    for wheel_x in (0.34, 0.60):
        pen.ellipse(box(wheel_x, 0.54, wheel_x + 0.12, 0.66), fill=WHITE)
        pen.ellipse(box(wheel_x + 0.03, 0.57, wheel_x + 0.09, 0.63), fill=NAVY)
    return image


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    draw(192, maskable=False).save(OUT / "icon-192.png")
    draw(512, maskable=False).save(OUT / "icon-512.png")
    draw(512, maskable=True).save(OUT / "icon-maskable-512.png")
    draw(512, maskable=False).resize((32, 32), Image.Resampling.LANCZOS).save(OUT / "favicon-32.png")
    draw(1024, maskable=False).save(OUT / "icon-1024.png")
    print(f"Wrote icons in {OUT}")


if __name__ == "__main__":
    main()
