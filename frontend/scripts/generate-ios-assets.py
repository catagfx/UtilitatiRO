#!/usr/bin/env python3
"""Generate the iOS AppIcon and Splash PNGs from the brand mark in public/icon.svg.

The shapes below mirror public/icon.svg (blue rounded square + white bolt),
drawn directly so the script only needs Pillow:

    python3 -m pip install Pillow
    npm run ios:assets

Run it once after cloning (the PNGs are generated, not committed) and in CI
before the Xcode build.
"""

from pathlib import Path

from PIL import Image, ImageDraw

FRONTEND = Path(__file__).resolve().parent.parent
ASSETS = FRONTEND / "ios" / "App" / "App" / "Assets.xcassets"

BLUE = (20, 89, 230, 255)  # #1459E6, same as public/icon.svg
WHITE = (255, 255, 255, 255)


def draw_mark(size: int, rounded: bool = True) -> Image.Image:
    """Draw the 128x128 SVG mark scaled to `size` x `size`."""
    scale = size / 128
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    radius = int(28 * scale) if rounded else 0
    draw.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=BLUE)
    bolt = [(72, 22), (36, 72), (62, 72), (56, 106), (92, 56), (66, 56)]
    draw.polygon([(x * scale, y * scale) for x, y in bolt], fill=WHITE)
    return img


def main() -> None:
    icon_dir = ASSETS / "AppIcon.appiconset"
    splash_dir = ASSETS / "Splash.imageset"
    icon_dir.mkdir(parents=True, exist_ok=True)
    splash_dir.mkdir(parents=True, exist_ok=True)

    # App Store icons must be opaque and square (iOS applies the mask).
    icon = Image.new("RGB", (1024, 1024), BLUE[:3])
    icon.paste(draw_mark(1024, rounded=False).convert("RGB"), (0, 0))
    icon.save(icon_dir / "AppIcon-512@2x.png")
    print("wrote", icon_dir / "AppIcon-512@2x.png")

    # Splash: white background with the mark centered, as in the Android splash.
    splash = Image.new("RGB", (2732, 2732), (255, 255, 255))
    mark = draw_mark(720)
    offset = (2732 - 720) // 2
    splash.paste(mark, (offset, offset), mark)
    for name in ("splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"):
        splash.save(splash_dir / name)
        print("wrote", splash_dir / name)


if __name__ == "__main__":
    main()
