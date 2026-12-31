#!/usr/bin/env python3
"""
Resize + compress an image into a Discord-ready banner.

Crops to the target aspect ratio (center crop, no distortion), resizes
down to the target pixel size, and saves as WebP (falls back to JPEG
if you pass --format jpeg). Never upscales a smaller source image.

Usage:
    python resize_banner.py input.png
    python resize_banner.py input.png -o banner.webp -q 82
    python resize_banner.py input.png --width 1200 --height 630 --format jpeg
"""

import argparse
from pathlib import Path
from PIL import Image


def make_banner(src_path, out_path, width, height, quality, fmt):
    img = Image.open(src_path)
    img = img.convert("RGB") if fmt in ("jpeg", "jpg") else img.convert("RGBA")

    target_ratio = width / height
    src_ratio = img.width / img.height

    # Center-crop to the target aspect ratio first, so the resize
    # below doesn't squash/stretch the image.
    if src_ratio > target_ratio:
        new_w = round(img.height * target_ratio)
        left = (img.width - new_w) // 2
        img = img.crop((left, 0, left + new_w, img.height))
    else:
        new_h = round(img.width / target_ratio)
        top = (img.height - new_h) // 2
        img = img.crop((0, top, img.width, top + new_h))

    # Only downscale — never blow up a smaller source image.
    if img.width > width:
        img = img.resize((width, height), Image.LANCZOS)

    save_kwargs = {"quality": quality, "optimize": True}
    if fmt == "webp":
        save_kwargs["method"] = 6  # slower, better compression
    img.save(out_path, format=fmt.upper() if fmt != "jpeg" else "JPEG", **save_kwargs)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("input", help="Path to the source image")
    p.add_argument("-o", "--output", help="Output path (default: <input>-banner.<ext>)")
    p.add_argument("--width", type=int, default=1200, help="Target width (default: 1200)")
    p.add_argument("--height", type=int, default=630, help="Target height (default: 630)")
    p.add_argument("-q", "--quality", type=int, default=82, help="Compression quality 1-100 (default: 82)")
    p.add_argument("--format", choices=["webp", "jpeg"], default="webp", help="Output format (default: webp)")
    args = p.parse_args()

    src = Path(args.input)
    ext = "jpg" if args.format == "jpeg" else "webp"
    out = Path(args.output) if args.output else src.with_name(f"{src.stem}-banner.{ext}")

    make_banner(src, out, args.width, args.height, args.quality, args.format)

    before = src.stat().st_size
    after = out.stat().st_size
    print(f"{src.name}: {before / 1024:.0f} KB  ->  {out.name}: {after / 1024:.0f} KB "
          f"({args.width}x{args.height}, {args.format})")


if __name__ == "__main__":
    main()
