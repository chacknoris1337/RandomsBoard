#!/usr/bin/env python3
"""Собирает игру в один HTML и в установщик для Windows.

    npm run build && python3 desktop/build.py
Нужны пакеты ziglang и pillow (pip install ziglang pillow).
"""
import base64, glob, io, os, re, subprocess, sys, tempfile
from PIL import Image, ImageDraw

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(root)

# значок: жёлтый конь на тёмном квадрате
S = 512
icon = Image.new('RGBA', (S, S))
d = ImageDraw.Draw(icon)
d.rounded_rectangle((8, 8, S - 8, S - 8), 96, fill='#1a202c')
d.polygon([(150, 392), (168, 316), (262, 236), (214, 238), (148, 280), (104, 238), (128, 196), (208, 120), (228, 62), (268, 108),
           (350, 138), (392, 224), (396, 320), (372, 392)], fill='#ffd24a')
d.rounded_rectangle((126, 394, 396, 444), 18, fill='#ffd24a')
d.ellipse((214, 164, 244, 194), fill='#1a202c')
png = io.BytesIO()
icon.resize((64, 64), Image.LANCZOS).save(png, 'PNG')

html = open('dist/index.html', encoding='utf-8').read()
js = open(glob.glob('dist/assets/*.js')[0], encoding='utf-8').read()
css = open(glob.glob('dist/assets/*.css')[0], encoding='utf-8').read()
html, a = re.subn(r'\s*<script type="module"[^>]*src="[^"]+"[^>]*></script>', '', html)
html, b = re.subn(r'<link rel="stylesheet"[^>]*>', lambda m: '<style>' + css + '</style>', html)
assert a == 1 and b == 1, 'сборка vite изменилась'
html = html.replace('</head>', f'<link rel="icon" href="data:image/png;base64,{base64.b64encode(png.getvalue()).decode()}">\n  </head>')
# модуль переезжает в конец body: к его запуску страница уже разобрана
html = html.replace('</body>', '<script type="module">' + js.replace('</script', '<\\/script') + '</script>\n  </body>')
open('chess-front.html', 'w', encoding='utf-8').write(html)

with tempfile.TemporaryDirectory() as tmp:
    open(f'{tmp}/game.html', 'w', encoding='utf-8').write(html)
    icon.save(f'{tmp}/icon.ico', sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
    open(f'{tmp}/app.rc', 'w').write('1 ICON "icon.ico"\n101 RCDATA "game.html"\n')
    zig = [sys.executable, '-m', 'ziglang']
    subprocess.run(zig + ['rc', '/fo', 'app.res', 'app.rc'], cwd=tmp, check=True)
    subprocess.run(zig + ['cc', '-target', 'x86_64-windows-gnu', '-O2', '-s', '-municode', '-Wl,--subsystem,windows', f'{root}/desktop/launcher.c', f'{tmp}/app.res',
                          '-o', f'{root}/ChessFront-Setup.exe', '-lole32', '-lshell32', '-lshlwapi', '-luuid', '-ladvapi32', '-luser32'], check=True)
for name in ('ChessFront-Setup.pdb', 'ChessFront-Setup.lib'):
    if os.path.exists(name): os.remove(name)
print('готово: chess-front.html, ChessFront-Setup.exe')
