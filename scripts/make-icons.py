"""PNG-иконки приложения (192, 512, apple-touch 180) — та же бутылочка, что в icon.svg.
Запуск: python3 -I scripts/make-icons.py  (нужен Pillow). Результат — app/public/*.png."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "app" / "public"
GREEN = (0x2B, 0x74, 0x58, 255)
WHITE = (255, 255, 255, 255)


def icon(size: int, radius_ratio: float) -> Image.Image:
    s = 4  # рисуем крупно и уменьшаем — гладкие края
    big = size * s
    k = big / 512
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, big - 1, big - 1], radius=int(512 * radius_ratio * k), fill=GREEN)
    w = int(26 * k)
    # соска
    d.line([(218 * k, 96 * k), (294 * k, 96 * k)], fill=WHITE, width=w)
    d.line([(226 * k, 96 * k), (226 * k, 148 * k)], fill=WHITE, width=w)
    d.line([(286 * k, 96 * k), (286 * k, 148 * k)], fill=WHITE, width=w)
    # бутылочка и деления
    d.rounded_rectangle([190 * k, 148 * k, 322 * k, 416 * k], radius=int(40 * k), outline=WHITE, width=w)
    d.line([(190 * k, 252 * k), (322 * k, 252 * k)], fill=WHITE, width=w)
    d.line([(190 * k, 316 * k), (322 * k, 316 * k)], fill=WHITE, width=w)
    return img.resize((size, size), Image.LANCZOS)


OUT.mkdir(parents=True, exist_ok=True)
icon(192, 0.22).save(OUT / "icon-192.png")
icon(512, 0.22).save(OUT / "icon-512.png")
# iOS сам скругляет — квадрат без прозрачности
apple = Image.new("RGBA", (180, 180), GREEN)
apple.alpha_composite(icon(180, 0.0))
apple.convert("RGB").save(OUT / "apple-touch-icon.png")
print("ok:", ", ".join(p.name for p in sorted(OUT.glob("*.png"))))
