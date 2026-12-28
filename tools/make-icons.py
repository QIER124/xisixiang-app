# -*- coding: utf-8 -*-
"""生成思途 App 图标（不依赖外网/外部素材）。"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "icons"
OUT.mkdir(parents=True, exist_ok=True)
FONT_PATH = "C:/Windows/Fonts/msyhbd.ttc"


def gradient_image(size: int) -> Image.Image:
    y, x = np.mgrid[0:size, 0:size].astype(np.float32)
    t = (x + y) / max(1, 2 * (size - 1))
    c1 = np.array([181, 69, 55], dtype=np.float32)
    c2 = np.array([92, 31, 24], dtype=np.float32)
    arr = c1[None, None, :] * (1 - t[..., None]) + c2[None, None, :] * t[..., None]
    # 左上柔光
    cx, cy = 0.24, 0.18
    dist = np.sqrt((x / size - cx) ** 2 + (y / size - cy) ** 2)
    glow = np.clip(1 - dist / 0.72, 0, 1) ** 2 * 0.18
    arr = arr * (1 - glow[..., None]) + np.array([255, 238, 205], dtype=np.float32)[None, None, :] * glow[..., None]
    return Image.fromarray(np.clip(arr, 0, 255).astype("uint8"), "RGB").convert("RGBA")


def build(size: int, maskable: bool = False) -> Image.Image:
    s = size * 4
    img = gradient_image(s)
    draw = ImageDraw.Draw(img, "RGBA")

    # 背后的细环
    ring_r = s * (0.32 if maskable else 0.34)
    ring_w = max(2, int(s * 0.014))
    ring_box = [s / 2 - ring_r, s * 0.49 - ring_r, s / 2 + ring_r, s * 0.49 + ring_r]
    draw.ellipse(ring_box, outline=(255, 242, 214, 46), width=ring_w)

    # 文字阴影
    char_size = int(s * (0.47 if maskable else 0.52))
    font = ImageFont.truetype(FONT_PATH, char_size)
    shadow = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow, "RGBA")
    sd.text((s / 2, s * 0.47 + s * 0.012), "思", font=font, fill=(60, 16, 12, 150), anchor="mm")
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=s * 0.018))
    img = Image.alpha_composite(img, shadow)
    draw = ImageDraw.Draw(img, "RGBA")
    draw.text((s / 2, s * 0.47), "思", font=font, fill=(255, 252, 245, 255), anchor="mm")

    # 下方一小段金色“路”
    line_w = s * (0.26 if maskable else 0.30)
    lh = s * 0.020
    ly = s * (0.748 if maskable else 0.785)
    draw.rounded_rectangle(
        [s / 2 - line_w / 2, ly, s / 2 + line_w / 2, ly + lh],
        radius=lh / 2,
        fill=(244, 207, 141, 235),
    )
    draw.ellipse([s / 2 - lh * 0.9, ly - lh * 0.05, s / 2 - lh * 0.1, ly + lh * 0.95], fill=(244, 207, 141, 235))

    return img.resize((size, size), Image.LANCZOS)


def save(name: str, size: int, maskable: bool = False) -> None:
    img = build(size, maskable)
    img.save(OUT / name, "PNG", optimize=True)
    print(name, img.size)


if __name__ == "__main__":
    save("icon-192.png", 192)
    save("icon-512.png", 512)
    save("icon-maskable-512.png", 512, maskable=True)
    save("apple-touch-icon.png", 180)
    save("favicon.png", 32)
