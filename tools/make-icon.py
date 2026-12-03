#!/usr/bin/env python3
"""生成 src/app.ico（256x256 PNG 压缩 ICO）：蓝色圆角底 + 圣遗物晶体。
用法: python tools/make-icon.py [输出路径]
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

SIZE = 256
MARGIN = 12
RADIUS = 54


def rounded_rect(size, margin, radius, fill):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle(
        [margin, margin, size - margin, size - margin], radius=radius, fill=fill
    )
    return img


def vertical_gradient(size, top, bottom, box):
    x0, y0, x1, y1 = box
    grad = Image.new("RGBA", (x1 - x0, y1 - y0))
    gd = ImageDraw.Draw(grad)
    h = grad.height
    for y in range(h):
        t = y / max(1, h - 1)
        color = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(4))
        gd.line([(0, y), (grad.width, y)], fill=color)
    return grad


def main():
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("src/app.ico")

    base = rounded_rect(SIZE, MARGIN, RADIUS, (0, 0, 0, 0))
    box = (MARGIN, MARGIN, SIZE - MARGIN, SIZE - MARGIN)
    grad = vertical_gradient(SIZE, (74, 168, 255, 255), (0, 79, 184, 255), box)
    mask = base.split()[3]
    base.paste(grad, (MARGIN, MARGIN), mask.crop(box))

    # 顶部柔光
    glow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([30, -80, 226, 120], fill=(255, 255, 255, 55))
    glow = glow.filter(ImageFilter.GaussianBlur(28))
    base = Image.alpha_composite(base, Image.composite(glow, Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0)), mask))

    d = ImageDraw.Draw(base)

    # 晶体：菱形 + 上下切面
    top = (128, 32)
    right = (207, 124)
    bottom = (128, 226)
    left = (49, 124)
    d.polygon([top, right, bottom, left], fill=(246, 251, 255, 248))

    # 左右明暗切面
    d.polygon([top, right, (128, 124)], fill=(214, 236, 255, 250))
    d.polygon([left, top, (128, 124)], fill=(255, 255, 255, 250))
    d.polygon([right, bottom, (128, 124)], fill=(178, 214, 248, 250))
    d.polygon([left, bottom, (128, 124)], fill=(228, 243, 255, 250))

    # 分割线
    line = (8, 88, 190, 170)
    d.line([top, bottom], fill=line, width=3)
    d.line([left, right], fill=line, width=3)

    # 高光
    d.line([(128, 42), (192, 118)], fill=(255, 255, 255, 235), width=4)
    d.line([(128, 42), (64, 118)], fill=(255, 255, 255, 235), width=3)

    # 左上星芒
    star = [(75, 54), (81, 70), (97, 76), (81, 82), (75, 98), (69, 82), (53, 76), (69, 70)]
    d.polygon(star, fill=(255, 255, 255, 240))

    out.parent.mkdir(parents=True, exist_ok=True)
    base.save(out, format="ICO", sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)])
    print(f"icon written: {out.resolve()} ({out.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
