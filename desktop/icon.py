"""Значок игры: жёлтый конь на тёмном квадрате."""
from PIL import Image, ImageDraw


def draw_icon():
    S = 512
    icon = Image.new('RGBA', (S, S))
    d = ImageDraw.Draw(icon)
    d.rounded_rectangle((8, 8, S - 8, S - 8), 96, fill='#1a202c')
    d.polygon([(150, 392), (168, 316), (262, 236), (214, 238), (148, 280), (104, 238), (128, 196), (208, 120), (228, 62), (268, 108),
               (350, 138), (392, 224), (396, 320), (372, 392)], fill='#ffd24a')
    d.rounded_rectangle((126, 394, 396, 444), 18, fill='#ffd24a')
    d.ellipse((214, 164, 244, 194), fill='#1a202c')
    return icon
