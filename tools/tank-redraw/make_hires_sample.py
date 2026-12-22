# -*- coding: utf-8 -*-
"""「高清重绘」路线快速样张：把 A 原画（已抠底 hull + 透明 turret）直接缩到 512 画布，
   与旧贴图同尺寸（hull 486×248），不清洗成像素块；输出 out/sample_hires_player.png + out/compare3_player.png"""
import os
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(HERE, "out")
RAW = os.path.join(HERE, "raw")
SHOT = os.path.join(ROOT, "tools", "shots", "game-2d.png")
OLD_HULL = os.path.join(ROOT, "assets", "images", "tanks", "player-hull.png")
OLD_TURRET = os.path.join(ROOT, "assets", "images", "tanks", "player-turret.png")

TARGET_HULL_W = 486  # 与旧贴图 hull bbox 同宽（旧 486×248）
RING = (1124.7, 502.3)  # raw/_hull_keyed.png 中座圈圆心


def bbox_of(im):
    a = np.asarray(im)[..., 3] > 128
    ys, xs = np.nonzero(a)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def main():
    hull = Image.open(os.path.join(RAW, "_hull_keyed.png")).convert("RGBA")
    hb = bbox_of(hull)
    f = TARGET_HULL_W / (hb[2] - hb[0])
    # 裁到 bbox 再缩放（LANCZOS），alpha 二值化 0/255
    hull_c = hull.crop(hb).resize((TARGET_HULL_W, round((hb[3] - hb[1]) * f)), Image.LANCZOS)
    ha = np.asarray(hull_c).copy()
    ha[..., 3] = np.where(ha[..., 3] >= 128, 255, 0)
    ha[ha[..., 3] == 0] = 0
    hull_c = Image.fromarray(ha, "RGBA")
    hx = round(256 - (RING[0] - hb[0]) * f)
    hy = round(256 - (RING[1] - hb[1]) * f)

    tur = Image.open(os.path.join(RAW, "player-turret-v1.png")).convert("RGBA")
    tb = bbox_of(tur)
    tw, th = round((tb[2] - tb[0]) * f), round((tb[3] - tb[1]) * f)
    tur_c = tur.crop(tb).resize((tw, th), Image.LANCZOS)
    ta = np.asarray(tur_c).copy()
    ta[..., 3] = np.where(ta[..., 3] >= 128, 255, 0)
    ta[ta[..., 3] == 0] = 0
    tur_c = Image.fromarray(ta, "RGBA")
    # 炮塔旋转中心：取炮塔主体（bbox 左侧 62% 区域）的 alpha 质心
    a = ta[..., 3] > 0
    body = a[:, : int(tw * 0.62)]
    ys, xs = np.nonzero(body)
    pcx, pcy = xs.mean(), ys.mean()

    comp = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    comp.alpha_composite(hull_c, (hx, hy))
    tx, ty = round(256 - pcx), round(256 - pcy)
    comp.alpha_composite(tur_c, (tx, ty))
    comp.save(os.path.join(OUT, "sample_hires_player_full.png"))

    # 单独图层也存一份（与旧贴图对齐）
    hull_full = Image.new("RGBA", (512, 512), (0, 0, 0, 0)); hull_full.alpha_composite(hull_c, (hx, hy))
    tur_full = Image.new("RGBA", (512, 512), (0, 0, 0, 0)); tur_full.alpha_composite(tur_c, (tx, ty))

    # 三层 1:1 + ×3 对比条
    grass = Image.open(SHOT).convert("RGB").crop((500, 470, 800, 650))
    old = Image.open(OLD_HULL).convert("RGBA"); old.alpha_composite(Image.open(OLD_TURRET).convert("RGBA"))
    pilot = Image.open(os.path.join(OUT, "player-hull.png")).convert("RGBA")
    pilot.alpha_composite(Image.open(os.path.join(OUT, "player-turret.png")).convert("RGBA"))

    def strip(comp, scale, resample):
        bg = Image.new("RGBA", (300, 180))
        for yy in range(0, 180, 180):
            bg.paste(grass, (0, 0))
        fr = comp.resize((round(512 * scale), round(512 * scale)), resample)
        bg.alpha_composite(fr, (150 - fr.size[0] // 2, 90 - fr.size[1] // 2))
        return bg.convert("RGB")

    s_old = strip(old, 0.13, Image.LANCZOS)
    s_new = strip(pilot, 0.26, Image.NEAREST)
    s_hi = strip(comp, 0.13, Image.LANCZOS)
    W = 300 * 3 + 40
    board = Image.new("RGB", (W, 180 + 300 + 60), (22, 24, 21))
    board.paste(s_old, (10, 30)); board.paste(s_new, (320, 30)); board.paste(s_hi, (630, 30))
    board.paste(s_old.resize((300, 180), Image.NEAREST).resize((300, 180)), (10, 250))
    # ×3 zoom: 取中央 100×60 → 300×180
    for i, s in enumerate((s_old, s_new, s_hi)):
        z = s.crop((100, 60, 200, 120)).resize((300, 180), Image.NEAREST)
        board.paste(z, (10 + i * 310, 250))
    board.save(os.path.join(OUT, "compare3_player.png"))
    print("saved sample", (tx, ty, tw, th), "hull at", (hx, hy))


if __name__ == "__main__":
    main()