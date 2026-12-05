"""生成站点分享卡片图 docs/public/og-image.png（1200x630）。

改了标题或配色后重新运行：python tools/gen_og.py
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "public" / "og-image.png"
W, H = 1200, 630

BG_TOP = (8, 47, 56)
BG_BOTTOM = (14, 116, 144)
ACCENT = (34, 211, 238)
TEXT = (248, 250, 252)
MUTED = (148, 197, 208)

FONT_BOLD = "C:/Windows/Fonts/msyhbd.ttc"
FONT_REG = "C:/Windows/Fonts/msyh.ttc"


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def gradient() -> Image.Image:
    img = Image.new("RGB", (1, H))
    px = img.load()
    for y in range(H):
        t = y / (H - 1)
        px[0, y] = tuple(int(a + (b - a) * t) for a, b in zip(BG_TOP, BG_BOTTOM))
    return img.resize((W, H))


def main() -> None:
    img = gradient()
    draw = ImageDraw.Draw(img)

    # 右侧装饰：同心圆与网格点
    for r, alpha in ((330, 26), (250, 22), (170, 18)):
        layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ImageDraw.Draw(layer).ellipse(
            (W - 200 - r, H // 2 - r, W - 200 + r, H // 2 + r),
            outline=(255, 255, 255, alpha),
            width=2,
        )
        img = Image.alpha_composite(img.convert("RGBA"), layer).convert("RGB")
    draw = ImageDraw.Draw(img)

    dots = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dots_draw = ImageDraw.Draw(dots)
    for x in range(760, W, 40):
        for y in range(60, H, 40):
            dots_draw.ellipse((x - 1, y - 1, x + 1, y + 1), fill=(255, 255, 255, 26))
    img = Image.alpha_composite(img.convert("RGBA"), dots).convert("RGB")
    draw = ImageDraw.Draw(img)

    # 顶部标签
    draw.rounded_rectangle((80, 78, 250, 124), radius=23, fill=(34, 211, 238, 255))
    draw.text((100, 88), "EMBEDDED", font=font(FONT_BOLD, 22), fill=BG_TOP)

    draw.text((80, 172), "嵌入式全栈路线图", font=font(FONT_BOLD, 88), fill=TEXT)
    draw.text(
        (80, 292),
        "从一块开发板，到一份嵌入式岗位",
        font=font(FONT_REG, 40),
        fill=ACCENT,
    )
    draw.text(
        (80, 372),
        "C 语言 · 51 / STM32 · RTOS · 驱动 · 嵌入式 Linux",
        font=font(FONT_REG, 27),
        fill=MUTED,
    )

    # 底部三个关键词
    chips = ["岗位对齐路线", "电赛控制类 2001–2025", "15 组可跑代码"]
    chips_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    chips_draw = ImageDraw.Draw(chips_layer)
    x = 80
    widths = []
    for chip in chips:
        w = draw.textlength(chip, font=font(FONT_REG, 24)) + 44
        chips_draw.rounded_rectangle((x, 470, x + w, 522), radius=26, fill=(255, 255, 255, 34))
        widths.append((x, chip))
        x += w + 16
    img = Image.alpha_composite(img.convert("RGBA"), chips_layer).convert("RGB")
    draw = ImageDraw.Draw(img)
    for cx, chip in widths:
        draw.text((cx + 22, 482), chip, font=font(FONT_REG, 24), fill=TEXT)

    draw.line((80, 574, W - 80, 574), fill=(255, 255, 255, 40), width=1)
    draw.text(
        (80, 590),
        "tmr370458.github.io/tmr_embeddedRoadmap",
        font=font(FONT_REG, 22),
        fill=MUTED,
    )

    OUT.parent.mkdir(parents=True, exist_ok=True)
    img.save(OUT)
    print(f"written {OUT} {img.size}")


if __name__ == "__main__":
    main()
