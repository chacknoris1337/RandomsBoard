#!/usr/bin/env python3
"""Собирает download/ChessFront.apk — игру как приложение для Android 7+.

    npm run build && python3 desktop/build.py && python3 android/build.py

Инструменты лежат в папке $ANDROID_TOOLS:
    android.jar, aapt2, apktool.jar (из него берётся ассемблер smali), apksigner.jar  (и java/keytool в PATH или в $JAVA_HOME/bin)
Ключ подписи android/release.keystore создаётся при первой сборке и в git не попадает.
Обновление поверх установленного приложения возможно только с тем же ключом.
"""
import os, secrets, shutil, subprocess, sys, tempfile, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, 'desktop'))
from icon import draw_icon

TOOLS = os.environ['ANDROID_TOOLS']
JAVA_BIN = os.path.join(os.environ['JAVA_HOME'], 'bin', '') if 'JAVA_HOME' in os.environ else ''
tool = lambda name: os.path.join(TOOLS, name)
run = lambda *args, **kw: subprocess.run(args, check=True, **kw)

MANIFEST = '''<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.chacknoris.chessfront" android:versionCode="12" android:versionName="2.2">
  <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="34" />
  <application android:label="@string/app_name" android:icon="@mipmap/icon" android:hardwareAccelerated="true">
    <activity android:name=".MainActivity" android:exported="true" android:theme="@android:style/Theme.Black.NoTitleBar.Fullscreen"
        android:configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboardHidden|uiMode">
      <intent-filter>
        <action android:name="android.intent.action.MAIN" />
        <category android:name="android.intent.category.LAUNCHER" />
      </intent-filter>
    </activity>
  </application>
</manifest>
'''
STRINGS = '<resources><string name="app_name">Шахматы: Боевое обновление</string></resources>\n'


def align(source, target):
    """то же, что zipalign: несжатые записи начинаются с адреса, кратного 4"""
    with zipfile.ZipFile(source) as src, zipfile.ZipFile(target, 'w') as out:
        for info in src.infolist():
            data = src.read(info)
            entry = zipfile.ZipInfo(info.filename, (2026, 1, 1, 0, 0, 0))
            entry.compress_type = info.compress_type
            if entry.compress_type == zipfile.ZIP_STORED:
                start = out.fp.tell() + 30 + len(entry.filename.encode())
                entry.extra = b'\0' * (-start % 4)
            out.writestr(entry, data)


keystore, password_file = os.path.join(HERE, 'release.keystore'), os.path.join(HERE, 'release.password')
if not os.path.exists(keystore):
    with open(password_file, 'w') as f:
        f.write(secrets.token_urlsafe(24))
    password = open(password_file).read()
    run(JAVA_BIN + 'keytool', '-genkeypair', '-keystore', keystore, '-storepass', password, '-keypass', password, '-alias', 'app',
        '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', 'CN=Chess Front')

with tempfile.TemporaryDirectory() as tmp:
    path = lambda *p: os.path.join(tmp, *p)
    for folder in ('res/values', 'res/mipmap-xxxhdpi', 'assets'):
        os.makedirs(path(folder))
    open(path('AndroidManifest.xml'), 'w', encoding='utf-8').write(MANIFEST)
    open(path('res/values/strings.xml'), 'w', encoding='utf-8').write(STRINGS)
    draw_icon().resize((192, 192)).save(path('res/mipmap-xxxhdpi/icon.png'))
    shutil.copy(os.path.join(ROOT, 'chess-front.html'), path('assets/game.html'))

    run(tool('aapt2'), 'compile', '--dir', path('res'), '-o', path('res.zip'))
    run(tool('aapt2'), 'link', '-o', path('base.apk'), '-I', tool('android.jar'), '--manifest', path('AndroidManifest.xml'), '-A', path('assets'), path('res.zip'))

    # apktool собирает из smali маленький jar/apk, из него нужен только classes.dex
    os.makedirs(path('code/smali'))
    shutil.copy(os.path.join(HERE, 'MainActivity.smali'), path('code/smali'))
    open(path('code/apktool.yml'), 'w').write('version: 2.9.3\napkFileName: code.apk\n')
    run(JAVA_BIN + 'java', '-jar', tool('apktool.jar'), 'b', path('code'), '-o', path('code.apk'), '-p', path('framework'))
    with zipfile.ZipFile(path('code.apk')) as code:
        code.extract('classes.dex', tmp)
    with zipfile.ZipFile(path('base.apk'), 'a') as apk:
        apk.write(path('classes.dex'), 'classes.dex', zipfile.ZIP_DEFLATED)

    align(path('base.apk'), path('aligned.apk'))
    os.makedirs(os.path.join(ROOT, 'download'), exist_ok=True)
    result = os.path.join(ROOT, 'download', 'ChessFront.apk')
    env = {**os.environ, 'KS_PASS': open(password_file).read()}
    run(JAVA_BIN + 'java', '-jar', tool('apksigner.jar'), 'sign', '--ks', keystore, '--ks-pass', 'env:KS_PASS',
        '--min-sdk-version', '24', '--v4-signing-enabled', 'false', '--out', result, path('aligned.apk'), env=env)
    run(JAVA_BIN + 'java', '-jar', tool('apksigner.jar'), 'verify', '--verbose', result)
    run(tool('aapt2'), 'dump', 'badging', result)
print('готово:', result)
