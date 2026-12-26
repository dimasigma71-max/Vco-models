#!/usr/bin/env python3
"""make-assets.py — собирает assets-src/ для APK из текущего index.html репозитория.
Правки (только для копии в APK):
  1) three.js CDN -> локальные libs/three.min.js, GLTFLoader.js, DRACOLoader.js, SkeletonUtils.js
  2) удалить <script src="https://www.gstatic.com/firebasejs/..."> (3 шт.)
  3) loading.jpg с raw.githubusercontent -> локальный loading.jpg
Входы: <repo>/index.html, <repo>/loading.jpg, <libs>/three.min.js, <libs>/GLTFLoader.js,
       <libs>/DRACOLoader.js, <libs>/SkeletonUtils.js
Выход:  <out>/index.html, loading.jpg, libs/*
"""
import os, re, shutil, sys

repo = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
libs = sys.argv[2] if len(sys.argv) > 2 else '/tmp/apkbuild/vco-proj/assets/libs'
out = sys.argv[3] if len(sys.argv) > 3 else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'assets-src')

src = open(os.path.join(repo, 'index.html'), encoding='utf-8').read()

# 1) three.js CDN -> libs/
subs = [
    ('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js', 'libs/three.min.js'),
    ('https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/GLTFLoader.js', 'libs/GLTFLoader.js'),
    ('https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/DRACOLoader.js', 'libs/DRACOLoader.js'),
    ('https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/utils/SkeletonUtils.js', 'libs/SkeletonUtils.js'),
]
for a, b in subs:
    n = src.count(a)
    assert n == 1, f'three url {a!r}: count={n}'
    src = src.replace(a, b)

# 2) firebase tags -> удалить
pat = re.compile(r'\s*<script src="https://www\.gstatic\.com/firebasejs/[^"]+"></script>')
src, nf = pat.subn('', src)
assert nf == 3, f'firebase tags removed: {nf}'

# 3) loading.jpg -> локальный
a = 'https://raw.githubusercontent.com/dimasigma71-max/Vco-models1/main/loading.jpg'
n = src.count(a)
assert n == 1, f'loading.jpg url count={n}'
src = src.replace(a, 'loading.jpg')

os.makedirs(os.path.join(out, 'libs'), exist_ok=True)
open(os.path.join(out, 'index.html'), 'w', encoding='utf-8').write(src)
shutil.copy(os.path.join(repo, 'loading.jpg'), os.path.join(out, 'loading.jpg'))
for f in ['three.min.js', 'GLTFLoader.js', 'DRACOLoader.js', 'SkeletonUtils.js']:
    shutil.copy(os.path.join(libs, f), os.path.join(out, 'libs', f))
print('assets-src готов:', out)
print('index.html:', os.path.getsize(os.path.join(out, 'index.html')), 'bytes')
