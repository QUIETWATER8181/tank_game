# -*- coding: utf-8 -*-
"""把 P3 的 7 张同源预览拼成一张对照板（供验收看图，不进游戏）。"""
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")
ORDER = ["red", "yellow", "blue", "green", "futureTech", "silverTank", "lavaCore"]
TILE = 256

sheet = Image.new("RGB", (TILE * 4, TILE * 2), (18, 18, 20))
for i, key in enumerate(ORDER):
    im = Image.open(os.path.join(OUT, key + "-preview.png")).convert("RGB").resize((TILE, TILE), Image.LANCZOS)
    sheet.paste(im, ((i % 4) * TILE, (i // 4) * TILE))
sheet.save(os.path.join(OUT, "p3_contact_sheet.png"))
print("wrote", os.path.join(OUT, "p3_contact_sheet.png"))
