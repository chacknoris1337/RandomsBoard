"""Значок игры: золотой конь на тёмном градиенте с шахматной полосой и цветами сторон.

Рисуем в 2x и уменьшаем — края получаются гладкими.
"""
from PIL import Image, ImageDraw, ImageFilter, ImageChops

KNIGHT = [(150, 392), (168, 316), (262, 236), (214, 238), (148, 280), (104, 238), (128, 196), (208, 120), (228, 62), (268, 108),
          (350, 138), (392, 224), (396, 320), (372, 392)]
BASE = (126, 394, 396, 444)


def _gradient(size, top, bottom):
    g = Image.new('RGBA', (1, size))
    for y in range(size):
        t = y / (size - 1)
        g.putpixel((0, y), tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)) + (255,))
    return g.resize((size, size))


def draw_icon():
    S = 1024  # рисуем вдвое больше и уменьшаем в конце
    k = S / 512

    def P(x, y):
        return (x * k, y * k)

    def box(b):
        return tuple(v * k for v in b)

    # фон: тёмный градиент со скруглёнными углами
    bg = _gradient(S, (38, 50, 74), (12, 16, 26))
    mask = Image.new('L', (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle((16 * k, 16 * k, S - 16 * k, S - 16 * k), 190 * k, fill=255)
    icon = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    icon.paste(bg, (0, 0), mask)

    # мягкое свечение за фигурой
    glow = Image.new('L', (S, S), 0)
    ImageDraw.Draw(glow).ellipse(box((120, 70, 400, 400)), fill=120)
    glow = glow.filter(ImageFilter.GaussianBlur(60 * k))
    icon.paste((255, 210, 74), (0, 0), ImageChops.multiply(glow, mask))

    # шахматная полоса внизу (тонкая, под фигурой)
    # клетки обрезаем маской фона, чтобы не выходили за скруглённые углы
    checks = Image.new('L', (S, S), 0)
    cd = ImageDraw.Draw(checks)
    cell = 34 * k
    y0 = 438 * k
    for i in range(12):
        for j in range(2):
            x = 40 * k + i * cell
            y = y0 + j * cell
            if (i + j) % 2 == 0:
                cd.rectangle((x, y, x + cell, y + cell), fill=40)
    icon.paste((255, 255, 255), (0, 0), ImageChops.multiply(checks, mask))

    # тень фигуры
    shadow = Image.new('L', (S, S), 0)
    sd = ImageDraw.Draw(shadow)
    sd.polygon([P(x + 10, y + 14) for x, y in KNIGHT], fill=150)
    sd.rounded_rectangle((box((BASE[0] + 10, BASE[1] + 14, BASE[2] + 10, BASE[3] + 14))), 18 * k, fill=150)
    shadow = shadow.filter(ImageFilter.GaussianBlur(14 * k))
    icon.paste((0, 0, 0), (0, 0), shadow)

    # сама фигура: золотой градиент
    gold = _gradient(S, (255, 240, 170), (196, 128, 26))
    fig = Image.new('L', (S, S), 0)
    fd = ImageDraw.Draw(fig)
    fd.polygon([P(x, y) for x, y in KNIGHT], fill=255)
    fd.rounded_rectangle(box(BASE), 18 * k, fill=255)
    icon.paste(gold, (0, 0), fig)

    d = ImageDraw.Draw(icon)
    # глаз
    d.ellipse(box((212, 162, 244, 194)), fill=(20, 26, 40, 255))
    # блик на морде
    d.arc(box((150, 200, 214, 262)), 200, 250, fill=(255, 250, 225, 200), width=int(7 * k))

    # полоса сторон: синяя и красная под основанием
    d.rounded_rectangle(box((126, 452, 260, 466)), 6 * k, fill=(58, 160, 255, 255))
    d.rounded_rectangle(box((262, 452, 396, 466)), 6 * k, fill=(255, 82, 82, 255))

    return icon.resize((512, 512), Image.LANCZOS)
