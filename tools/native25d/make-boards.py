# 生成 P1 并排对比板：旧 2.5D 实机 vs 新 原生 2.5D 样张（42 / 50 / 60 三个仰角）。
# 用法：<bundled python> tools/native25d/make-boards.py
from __future__ import annotations

import math
import os
import sys
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "tools", "native25d", "out")

FONT_CANDIDATES = [
    "C:/Windows/Fonts/msyh.ttc",
    "C:/Windows/Fonts/msyhbd.ttc",
    "C:/Windows/Fonts/simhei.ttf",
]


def font(size: int, bold: bool = False):
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size, index=0)
            except Exception:
                continue
    return ImageFont.load_default()


BG = (9, 19, 24)
PANEL = (14, 28, 34)
TEXT = (224, 236, 230)
MUTED = (126, 162, 160)
ACCENT = (106, 224, 214)
WARN = (238, 190, 110)


def cover_crop(image: Image.Image, box, size):
    crop = image.crop(box)
    if crop.size != size:
        crop = crop.resize(size, Image.LANCZOS)
    return crop


def make_board(elevation: int, old_pitch: int):
    k = math.sin(math.radians(elevation))
    board = Image.new("RGB", (1760, 1000), BG)
    draw = ImageDraw.Draw(board)

    draw.text((24, 14), "钢铁征途 · 路线A「原生 2.5D 手绘精灵」· P1 投影 / 画风对比", font=font(26, True), fill=TEXT)
    subtitle = f"仰角 {elevation}°（k=sin{elevation}°={k:.3f}）· 旧路径对照 pitch {old_pitch}° · 固定相机 · 32 向图集 · 原画贴顶 + 3D 侧壁离线烘焙"
    draw.text((24, 48), subtitle, font=font(14), fill=MUTED)

    # ---- 旧 2.5D 实机截图
    old = Image.open(os.path.join(OUT, f"old-e{elevation}-p{old_pitch}.png")).convert("RGB")
    old_crop = cover_crop(old, (560, 190, 1400, 710), (840, 520))
    # ---- 新 原生 2.5D 样张
    new = Image.open(os.path.join(OUT, f"lab-clean-e{elevation}.png")).convert("RGB")
    if new.size != (840, 520):
        new = new.resize((840, 520), Image.LANCZOS)

    left_x, right_x, panel_y = 24, 896, 104
    draw.text((left_x, 78), f"旧 2.5D 实机（pitch {old_pitch}°）：2D 顶视贴图 → 运行时整体压扁 + billboard + 侧壁挤出", font=font(15), fill=WARN)
    draw.text((right_x, 78), f"新 原生 2.5D 样张（仰角 {elevation}°）：精灵按最终相机烘焙；运行期只选帧 / 锚点 / 深度排序", font=font(15), fill=ACCENT)
    board.paste(old_crop, (left_x, panel_y))
    board.paste(new, (right_x, panel_y))
    draw.rectangle((left_x - 1, panel_y - 1, left_x + 840, panel_y + 520), outline=(40, 72, 78))
    draw.rectangle((right_x - 1, panel_y - 1, right_x + 840, panel_y + 520), outline=(40, 72, 78))

    # ---- 玩家坦克 2.5× 近景
    close_y = 664
    close_size = (375, 240)
    # 旧实机截图里玩家坦克固定在屏幕中心附近（三档俯仰下都在 ~(712,462)）。
    old_cx, old_cy = 712, 462
    new_cx, new_cy = 310, 310 * k
    old_close = cover_crop(old, (old_cx - 75, old_cy - 48, old_cx + 75, old_cy + 48), close_size)
    new_close = cover_crop(new, (int(new_cx - 75), int(new_cy - 48), int(new_cx + 75), int(new_cy + 48)), close_size)
    draw.text((left_x, 636), "旧 · 玩家坦克 2.5× 近景（顶视贴图被压扁 + 立牌）", font=font(14), fill=WARN)
    draw.text((left_x + 420, 636), "新 · 玩家坦克 2.5× 近景（3/4 立体精灵，顶面保留原画笔触）", font=font(14), fill=ACCENT)
    board.paste(old_close, (left_x, close_y))
    board.paste(new_close, (left_x + 420, close_y))
    draw.rectangle((left_x - 1, close_y - 1, left_x + 375, close_y + 240), outline=(40, 72, 78))
    draw.rectangle((left_x + 419, close_y - 1, left_x + 420 + 375, close_y + 240), outline=(40, 72, 78))

    # ---- 右侧要点
    notes = [
        ("投影", f"固定仰角 {elevation}°，地面 k={k:.3f}；不再有 24/30/48 三档切换"),
        ("资产", "车体 / 炮塔 32 向精灵；顶面沿用原画，侧壁 / 履带重新绘制"),
        ("运行期", "选帧 + 地面锚点 + 深度排序；无整体压扁、无 billboard、无 lift"),
        ("画风", "暖沙色板对齐原画；墨线 / 色阶后处理；保留原画顶面细节"),
        ("范围", "P1 样张：玩家 / 普通敌坦 / 固定炮台 / 1 墙 / 1 机关 / 1 地面 tile"),
    ]
    ny = close_y - 10
    for title, body in notes:
        draw.text((right_x, ny), title, font=font(14, True), fill=ACCENT)
        draw.text((right_x + 64, ny), body, font=font(13), fill=MUTED)
        ny += 44

    path = os.path.join(OUT, f"board-e{elevation}.png")
    board.save(path)
    print("wrote", path)


def make_overview():
    boards = [Image.open(os.path.join(OUT, f"board-e{e}.png")).convert("RGB") for e in (42, 50, 60)]
    # 只取每张板的上半部分（标题 + 并排面板），竖排成一张速览。
    part_h = 634
    overview = Image.new("RGB", (1760, part_h * 3 + 20), BG)
    for index, board in enumerate(boards):
        overview.paste(board.crop((0, 0, 1760, part_h)), (0, index * part_h))
    path = os.path.join(OUT, "board-all.png")
    overview.save(path)
    print("wrote", path)


if __name__ == "__main__":
    make_board(42, 48)
    make_board(50, 40)
    make_board(60, 30)
    make_overview()
