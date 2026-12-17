#!/usr/bin/env python3
"""随机封面压缩：260 张 JPG → 120×120 WebP（列表只显示 48px，2.5x retina 足够）。"""
import os
import sys
from PIL import Image

src, out, n = sys.argv[1], sys.argv[2], int(sys.argv[3])
os.makedirs(out, exist_ok=True)
ok, total = 0, 0
for i in range(1, n + 1):
    p = os.path.join(src, f"{i}.jpg")
    if not os.path.exists(p):
        print(f"缺原图 {i}", file=sys.stderr)
        continue
    try:
        im = Image.open(p)
        im.thumbnail((120, 120), Image.LANCZOS)
        dst = os.path.join(out, f"{i}.webp")
        im.convert("RGB").save(dst, "WEBP", quality=70, method=6)
        total += os.path.getsize(dst)
        ok += 1
    except Exception as e:
        print(f"压缩失败 {i}: {e}", file=sys.stderr)

print(f"[封面本地] 压缩完成 {ok}/{n}，总体积 {total/1024/1024:.2f}MB")
sys.exit(0 if ok == n else 1)
