# -*- coding: utf-8 -*-
"""生成 pilot 对比板 out/compare_player.png：原画 → pilot 像素稿 → 同屏旧/新对比（草地、钢墙底）。"""
import os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(HERE, "out")
RAW = os.path.join(HERE, "raw")
SHOT = os.path.join(ROOT, "tools", "shots", "game-2d.png")
OLD_HULL = os.path.join(ROOT, "assets", "images", "tanks", "player-hull.png")
OLD_TURRET = os.path.join(ROOT, "assets", "images", "tanks", "player-turret.png")

W = 1560
FONT_CANDIDATES = [r"C:\Windows\Fonts\msyh.ttc", r"C:\Windows\Fonts\msyhbd.ttc", r"C:\Windows\Fonts\simhei.ttf", r"C:\Windows\Fonts\simsun.ttc"]


def font(size, bold=False):
    cands = ([r"C:\Windows\Fonts\msyhbd.ttc"] if bold else []) + FONT_CANDIDATES
    for f in cands:
        if os.path.exists(f):
            try:
                return ImageFont.truetype(f, size)
            except Exception:
                pass
    return ImageFont.load_default()


def shot_bg(box, size):
    """crop background from game screenshot & resize/tile to size (nearest to keep pixel feel)."""
    im = Image.open(SHOT).convert("RGB").crop(box)
    w, h = size
    out = Image.new("RGB", size)
    for y in range(0, h, im.size[1]):
        for x in range(0, w, im.size[0]):
            out.paste(im, (x, y))
    return out


def grass_strip(w, h):
    return shot_bg((500, 470, 500 + w, 470 + h), (w, h)) if w <= 400 else shot_bg((500, 470, 800, 470 + h), (w, h))


def steel_strip(w, h):
    # 底部钢墙一行 + 上方草地（真实截图裁切）
    # 钢墙上方草地带（截图 x600..900, y690..806：纯草 + 底部钢墙一眼）
    return shot_bg((600, 716, 900, 716 + h), (w, h))


def old_composite():
    h = Image.open(OLD_HULL).convert("RGBA")
    t = Image.open(OLD_TURRET).convert("RGBA")
    c = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    c.alpha_composite(h); c.alpha_composite(t)
    return c


def new_composite():
    h = Image.open(os.path.join(OUT, "player-hull.png")).convert("RGBA")
    t = Image.open(os.path.join(OUT, "player-turret.png")).convert("RGBA")
    c = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    c.alpha_composite(h); c.alpha_composite(t)
    return c


def frame_at_scale(comp, scale, resample):
    """512 canvas drawn at `scale` → frame of size round(512*scale) with pivot at same relative pos."""
    n = round(512 * scale)
    return comp.resize((n, n), resample)


def paste_frame(bg, frame, cx, cy):
    bg.alpha_composite(frame, (int(round(cx - frame.size[0] / 2)), int(round(cy - frame.size[1] / 2))))


def tile(img, w, h, bg=(26, 28, 24)):
    """fit img into w×h cell, centered (nearest upscale allowed for small)."""
    out = Image.new("RGB", (w, h), bg)
    r = min(w / img.size[0], h / img.size[1])
    nw, nh = max(1, int(img.size[0] * r)), max(1, int(img.size[1] * r))
    rs = img.resize((nw, nh), Image.LANCZOS if r < 1 else Image.NEAREST)
    if rs.mode == "RGBA":
        tmp = out.convert("RGBA"); tmp.alpha_composite(rs, ((w - nw) // 2, (h - nh) // 2)); out = tmp.convert("RGB")
    else:
        out.paste(rs, ((w - nw) // 2, (h - nh) // 2))
    return out


def main():
    board = Image.new("RGB", (W, 2400), (22, 24, 21))
    d = ImageDraw.Draw(board)
    F_T = font(30, True); F_S = font(16); F_H = font(20, True); F_M = font(13); F_B = font(15)

    d.text((24, 14), "《钢铁征途》坦克贴图重画 · pilot · player 原皮 · 风格 A「写实军工像素」", font=F_T, fill=(238, 214, 160))
    d.text((24, 54), "128×128 美术网格（每格 4×4 画布像素 → 512²）· 16 色 · 轴心 (256,256) · 两图层独立（hull / turret）· 同屏 1 美术像素 ≈ 1 屏幕像素（scale 0.26）", font=F_S, fill=(176, 182, 170))

    # ---------------- Section 1: 来源 ----------------
    y = 96
    d.text((24, y), "① 参考 → 原画（AI 按 A 样张生成，正俯视两层）", font=F_H, fill=(232, 232, 224)); y += 32
    tile_h = 220
    srcs = []
    for name, path in [
        ("A 风格样张（选定风格）", os.path.join(HERE, "refs", "style-A-sample.png")),
        ("原画 hull（黑底白边，待抠）", os.path.join(RAW, "player-hull-v1.png")),
        ("原画 turret（透明底）", os.path.join(RAW, "player-turret-v1.png")),
        ("扁平滑稿 hull（px1）", os.path.join(RAW, "player-hull-px1.png")),
        ("扁平滑稿 turret（px1）", os.path.join(RAW, "player-turret-px1.png")),
    ]:
        im = Image.open(path).convert("RGBA")
        # crop to content bbox for nicer fit
        a = np.asarray(im)
        m = a[..., 3] > 40
        if name.startswith("原画 hull"):
            m = a[..., :3].max(axis=2) > 45
        ys, xs = np.nonzero(m)
        im = im.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
        bgc = (58, 74, 56, 255) if "turret" in name or "px1" in name else (30, 32, 30, 255)
        t = tile(Image.alpha_composite(Image.new("RGBA", im.size, bgc), im).convert("RGB"), 296, tile_h)
        srcs.append((name, t))
    x = 24
    for name, t in srcs:
        board.paste(t, (x, y)); d.text((x + 4, y + tile_h + 4), name, font=F_M, fill=(160, 166, 156)); x += 304
    y += tile_h + 34

    # ---------------- Section 2: pilot 成品 ----------------
    d.text((24, y), "② pilot 成品（out/ · 512² RGBA · alpha 仅 0/255 · 16 色）", font=F_H, fill=(232, 232, 224)); y += 32
    cells = [
        ("out/player-hull.png（车体层，含座圈）", os.path.join(OUT, "player-hull.png"), (104, 140, 84)),
        ("out/player-turret.png（炮塔层）", os.path.join(OUT, "player-turret.png"), (104, 140, 84)),
        ("out/player-preview.png（合成预览）", os.path.join(OUT, "player-preview.png"), None),
    ]
    x = 24
    for name, path, bgc in cells:
        im = Image.open(path).convert("RGBA")
        if bgc is not None:
            im = Image.alpha_composite(Image.new("RGBA", im.size, bgc + (255,)), im)
        t = im.convert("RGB").resize((300, 300), Image.NEAREST).crop((34, 120, 300, 296)) if False else im.convert("RGB").crop((96, 148, 468, 372)).resize((360, 216), Image.NEAREST)
        board.paste(t, (x, y)); d.text((x + 4, y + 220), name, font=F_M, fill=(160, 166, 156)); x += 372
    # right side: legend of layers at art-grid zoom
    y += 216 + 30

    # ---------------- Section 3: 同屏对比 ----------------
    d.text((24, y), "③ 同屏对比：旧贴图（scale 0.13） vs 新 pilot（scale 0.26）· 按游戏内实际像素尺寸", font=F_H, fill=(232, 232, 224)); y += 36
    old_c = old_composite(); new_c = new_composite()
    old_f = frame_at_scale(old_c, 0.13, Image.LANCZOS)       # 67 px frame
    new_f = frame_at_scale(new_c, 0.26, Image.NEAREST)        # 133 px frame

    def strip(kind, w, h):
        return grass_strip(w, h) if kind == "grass" else steel_strip(w, h)

    # 2 columns × (1:1 row + zoom row) × 2 backgrounds
    col_w = 740; strip_h = 116
    pads = 24
    for kind, label in (("grass", "草地底（tools/shots/game-2d.png 实截）"), ("steel", "钢墙底（tools/shots/game-2d.png 实截，底部钢墙条）")):
        d.text((24, y), label, font=F_B, fill=(200, 206, 194)); y += 24
        for row, (zoom, tag) in enumerate(((1, "1:1 实际屏幕像素"), (3, "×3 放大"))):
            for ci, (who, fr) in enumerate((("旧 .13", old_f), ("新 pilot .26", new_f))):
                x0 = 24 + ci * (col_w + 16)
                s = strip(kind, col_w, strip_h).convert("RGBA")
                cx = col_w // 2; cy = strip_h // 2
                paste_frame(s, fr, cx, cy)
                if zoom != 1:
                    s = s.resize((col_w * zoom, strip_h * zoom), Image.NEAREST)
                    s = s.crop(((col_w // 2 - 110) * zoom, (strip_h // 2 - 56) * zoom, (col_w // 2 + 110) * zoom, (strip_h // 2 + 56) * zoom))
                    s = s.resize((440, 224), Image.NEAREST)
                    cell_w, cell_h = 440, 224
                else:
                    cell_w, cell_h = col_w, strip_h
                label_txt = f"{who} · {tag}"
                d.rectangle((x0 - 1, y - 1, x0 + cell_w + 1, y + cell_h + 22), outline=(60, 66, 58))
                board.paste(s.convert("RGB"), (x0, y))
                d.text((x0 + 6, y + cell_h + 2), label_txt, font=F_M, fill=(170, 176, 164))
            y += (224 if zoom != 1 else strip_h) + 24 if zoom != 1 else strip_h + 24
        y += 6

    # ---------------- Section 4: 数据 ----------------
    d.text((24, y), "④ 关键数据（实测）", font=F_H, fill=(232, 232, 224)); y += 28
    lines = [
        "旧：hull bbox 486×248（比 1.96，屏幕 63×32 px）· turret bbox 404×188（比 2.15，屏 53×24）· 颜色数百（照片抠图 + 抗锯齿 + 白边）· 座圈靠纯色圆角补丁",
        "新：hull bbox 240×120（比 2.00，屏幕 62.4×31.2 px）· turret 236×96 · 合成宽 288（屏 74.9 px，炮口尖 x=424，规格 425.2）· 16 色 · alpha 仅 0/255 · 轴心 (256,256) · 旋转 0/90/180/270 边距 ≥ 88 px",
        "已知取舍：60×30 美术格放不下原画的铆钉/细面板线，细节已按分辨率重画（格栅、座圈、舱盖、炮口制退器、识别色点保留）；炮管细部比原画略简化。",
    ]
    for ln in lines:
        d.text((24, y), ln, font=F_S, fill=(196, 202, 190)); y += 24

    board = board.crop((0, 0, W, y + 10))
    board.save(os.path.join(OUT, "compare_player.png"))
    print("saved", os.path.join(OUT, "compare_player.png"), board.size)


if __name__ == "__main__":
    main()