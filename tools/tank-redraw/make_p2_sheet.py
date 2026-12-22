# -*- coding: utf-8 -*-
"""生成 P2 对比稿 `out/p2_contact_sheet.png`（只供验收看图，不进游戏）。

内容：
  - 四款新贴图（player + enemy/elite/boss）按游戏内实际屏幕尺寸同屏比比例；
  - enemy / elite / boss 各自「旧贴图 vs 新贴图」实际屏幕尺寸对照；
  - 新贴图 512² 合成预览与量化规格（来自 pixelize_tank.validate）。
"""
import os
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(HERE, "out")

import make_compare as mc  # noqa: E402
import pixelize_tank as pt  # noqa: E402


W = 1600
PAD = 24
BG = (20, 22, 20)
ORDER = ["player", "enemy", "elite", "boss"]
OLD_SCALES = {"player": 0.13, "enemy": 0.34, "elite": 0.18, "boss": 0.27}
LABELS = {
    "player": "player · 玩家原皮（已验收）",
    "enemy": "enemy · 中型主战（P2 新候选）",
    "elite": "elite · 重装双管（P2 新候选）",
    "boss": "boss · 超重首领（P2 新候选）",
}


def new_comp(key):
    c = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    c.alpha_composite(Image.open(os.path.join(OUT, key + "-hull.png")).convert("RGBA"))
    c.alpha_composite(Image.open(os.path.join(OUT, key + "-turret.png")).convert("RGBA"))
    return c


def old_comp(key):
    base = os.path.join(ROOT, "assets", "images", "tanks")
    c = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    c.alpha_composite(Image.open(os.path.join(base, key + "-hull.png")).convert("RGBA"))
    c.alpha_composite(Image.open(os.path.join(base, key + "-turret.png")).convert("RGBA"))
    return c


def screen_frame(comp, scale, nearest):
    return mc.frame_at_scale(comp, scale, Image.NEAREST if nearest else Image.LANCZOS)


def grass_strip(w, h):
    return mc.grass_strip(w, h).convert("RGBA")


def paste_center(dst, frame, cx, cy):
    dst.alpha_composite(frame, (int(round(cx - frame.size[0] / 2)), int(round(cy - frame.size[1] / 2))))


def draw_tank_strip(board, draw, x, y, w, h, key, scale, old, label):
    strip = grass_strip(w, h)
    comp = old_comp(key) if old else new_comp(key)
    frame = screen_frame(comp, scale, not old)
    paste_center(strip, frame, w / 2, h / 2)
    draw.rectangle((x - 1, y - 1, x + w, y + h + 24), outline=(62, 68, 60))
    board.paste(strip.convert("RGB"), (x, y))
    draw.text((x + 5, y + h + 3), label, font=mc.font(13), fill=(170, 176, 164))


def main():
    cfg = pt.load_config()
    board = Image.new("RGB", (W, 1400), BG)
    d = ImageDraw.Draw(board)
    F_T = mc.font(30, True)
    F_S = mc.font(16)
    F_H = mc.font(20, True)
    F_M = mc.font(13)
    F_B = mc.font(15, True)

    d.text((PAD, 14), "《钢铁征途》坦克贴图重画 · P2 对比稿 · enemy / elite / boss", font=F_T, fill=(238, 214, 160))
    d.text((PAD, 54),
           "风格 A「写实军工像素」· 128×128 美术网格（4×4 画布像素）· ≤16 色 · alpha 0/255 · 轴心 (256,256) · 炮管朝 +X",
           font=F_S, fill=(176, 182, 170))
    d.text((PAD, 78),
           "状态：P2 三套为新候选稿，只落 tools/tank-redraw/out/；尚未接线、未覆盖 assets/、未进发布包。P3 七套保持原样。",
           font=F_S, fill=(224, 196, 128))

    y = 112
    d.text((PAD, y), "① 四款新贴图同屏比例（1:1 实际屏幕像素 · 真实草地底）", font=F_H, fill=(232, 232, 224))
    y += 32
    lineup = grass_strip(W - PAD * 2, 190)
    centers = [190, 540, 920, 1320]
    for key, cx in zip(ORDER, centers):
        comp = new_comp(key)
        frame = screen_frame(comp, cfg[key]["scale"], True)
        paste_center(lineup, frame, cx, 86)
    board.paste(lineup.convert("RGB"), (PAD, y))
    d.rectangle((PAD - 1, y - 1, W - PAD, y + 190), outline=(62, 68, 60))
    for key, cx in zip(ORDER, centers):
        spec = cfg[key]
        d.text((cx - 104, y + 168), "%s · scale %.2f" % (key, spec["scale"]), font=F_M, fill=(170, 176, 164))
    y += 190 + 28

    d.text((PAD, y), "② 旧贴图 → P2 新贴图（按游戏内实际屏幕尺寸；草地实截）", font=F_H, fill=(232, 232, 224))
    y += 34
    for key in ("enemy", "elite", "boss"):
        spec = cfg[key]
        rep, _ = pt.validate(key)
        d.text((PAD, y), LABELS[key], font=F_B, fill=(238, 214, 160))
        y += 26
        draw_tank_strip(board, d, PAD, y, 280, 118, key, OLD_SCALES[key], True,
                        "旧 · scale %.2f · 旧贴图" % OLD_SCALES[key])
        draw_tank_strip(board, d, PAD + 292, y, 280, 118, key, spec["scale"], False,
                        "新 · scale %.2f · 屏幕 %.1f×%.1f px" % (
                            spec["scale"],
                            rep["hull"]["size_canvas"][0] * spec["scale"],
                            rep["hull"]["size_canvas"][1] * spec["scale"],
                        ))
        # 新贴图 512² 合成预览（缩到 220 便于看细节）
        pv = Image.open(os.path.join(OUT, key + "-preview.png")).convert("RGB")
        pv = pv.crop((70, 130, 442, 384)).resize((300, 205), Image.NEAREST)
        board.paste(pv, (PAD + 596, y - 6))
        d.rectangle((PAD + 595, y - 7, PAD + 596 + 300, y - 6 + 205), outline=(62, 68, 60))
        d.text((PAD + 600, y + 202), "out/%s-preview.png（512² 预览裁切）" % key, font=F_M, fill=(160, 166, 156))

        # 右侧量化数据
        tx = PAD + 1000
        ty = y + 2
        hb = rep["hull"]["bbox_canvas"]
        tb = rep["turret"]["bbox_canvas"]
        lines = [
            "hull bbox 画布 %d,%d–%d,%d（%d×%d px）" % (hb[0], hb[1], hb[2], hb[3], rep["hull"]["size_canvas"][0], rep["hull"]["size_canvas"][1]),
            "hull 长宽比 %.3f（目标区间 %.2f–%.2f）" % (rep["hull"]["ratio"], spec["acceptance"]["hull_ratio"][0], spec["acceptance"]["hull_ratio"][1]),
            "turret bbox 画布 %d,%d–%d,%d（%d×%d px）" % (tb[0], tb[1], tb[2], tb[3], rep["turret"]["size_canvas"][0], rep["turret"]["size_canvas"][1]),
            "炮口尖端 x=%d（期望 %.1f，差 %+.1f px）" % (rep["turret_tip_x"], rep["muzzle_expected_x"], rep["muzzle_delta_canvas"]),
            "颜色并集 %d / 16 · alpha %s" % (rep["union_colors"], rep["hull"]["alpha_values"]),
            "旋转 0/90/180/270 最小边距 %d px" % min(min(v) for v in rep["hull"]["rot_margins_LTRB"].values()),
            "hull 炮塔座圈/炮塔尾舱对位：原点 (%d,%d)" % (spec["turret"]["origin_art"][0], spec["turret"]["origin_art"][1]),
        ]
        for ln in lines:
            d.text((tx, ty), ln, font=F_M, fill=(194, 200, 188))
            ty += 22
        d.text((tx, ty + 4), "OK = %s · issues = %s" % (rep["OK"], rep["issues"] or "[]"),
               font=F_M, fill=(142, 210, 156) if rep["OK"] else (240, 120, 110))
        y += 232
        d.line((PAD, y - 12, W - PAD, y - 12), fill=(48, 53, 46))

    y += 4
    d.text((PAD, y), "备注：旧图取 assets/images/tanks/ 现役文件；新图取 tools/tank-redraw/out/。P2 尚未改 js/entities.js 的 TANK_DEFS、未替换资产、未同步发布包。",
           font=F_S, fill=(196, 202, 190))
    board = board.crop((0, 0, W, y + 30))
    out = os.path.join(OUT, "p2_contact_sheet.png")
    board.save(out)
    print("saved", out, board.size)


if __name__ == "__main__":
    main()
