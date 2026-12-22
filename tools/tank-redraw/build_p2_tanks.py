# -*- coding: utf-8 -*-
"""《钢铁征途》坦克贴图重画 · P2：enemy / elite / boss 三套新造型。

沿用 player pilot 的「128×128 美术网格、每格 4×4 画布像素」流程：
  - enemy：48×24 格中型主战，单楔形炮塔、短炮管、深橄榄 + 红色识别；
  - elite：78×44 格重装双管，厚侧裙、双炮管、深蓝灰 + 红环；
  - boss ：78×40 格超重，最厚侧裙、车首推土铲、后部导弹箱、石墨黑 + 警示黄。

本脚本只写 `maps/` 与 `palettes.json`；成品图由 `pixelize_tank.py <key>` 生成，
三套对比稿由 `make_p2_sheet.py` 生成。**不接入游戏运行期文件。**

用法（用自带 Python）：
    python build_p2_tanks.py
"""
import os
import sys
import json
import math

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from build_player_pilot import Grid, selout, to_map  # noqa: E402


# ---------------------------------------------------------------------------
# 色板语义（索引 0-15 与 palette_draft 的顺序一致）
# ---------------------------------------------------------------------------
PALETTE_NAMES = {
    "enemy": [
        "outline", "dk_olive", "olive_deep", "olive_3", "olive_4", "olive_5",
        "olive_6", "olive_7", "olive_hi", "metal_dk", "metal_mid", "metal_hi",
        "teal_dk", "teal_hi", "red", "blue",
    ],
    "elite": [
        "outline", "dk_blue", "blue_deep", "blue_3", "blue_4", "blue_5",
        "blue_6", "blue_7", "blue_hi", "metal_dk", "metal_mid", "metal_hi",
        "red_dk", "red", "amber", "teal",
    ],
    "boss": [
        "outline", "dk", "graphite_1", "graphite_2", "graphite_3", "graphite_4",
        "graphite_5", "graphite_6", "graphite_hi", "hazard_yellow", "hazard_hi",
        "ochre_dk", "red_dk", "red", "teal", "blue",
    ],
}


P2_SPECS = {
    "enemy": {
        "name": "敌方 · 深橄榄绿中型主战",
        "scale": 0.34,
        "muzzle_distance": 46,
        "hull": {
            "size_art": [48, 24],
            "origin_art": [40, 52],
            "canvas_bbox": [160, 208, 352, 304],
        },
        "turret": {
            "size_art": [42, 18],
            "origin_art": [56, 55],
            "pivot_art_local": [8, 9],
            "barrel_tip_art_x": 98,
            "barrel_tip_canvas_x": 392,
            "canvas_bbox": [224, 220, 392, 292],
        },
        "acceptance": {
            "hull_ratio": [1.85, 2.10],
            "hull_size_tolerance_art": 8,
            "muzzle_tolerance_canvas": 2,
        },
    },
    "elite": {
        "name": "精英 · 深蓝灰重装双管",
        "scale": 0.25,
        "muzzle_distance": 49,
        "hull": {
            "size_art": [78, 44],
            "origin_art": [25, 42],
            "canvas_bbox": [100, 168, 412, 344],
        },
        "turret": {
            "size_art": [60, 30],
            "origin_art": [53, 49],
            "pivot_art_local": [11, 15],
            "barrel_tip_art_x": 113,
            "barrel_tip_canvas_x": 452,
            "canvas_bbox": [212, 196, 452, 316],
        },
        "acceptance": {
            "hull_ratio": [1.65, 1.85],
            "hull_size_tolerance_art": 8,
            "muzzle_tolerance_canvas": 2,
        },
    },
    "boss": {
        "name": "首领 · 石墨黑超重坦克",
        "scale": 0.27,
        "muzzle_distance": 56,
        "hull": {
            "size_art": [78, 40],
            "origin_art": [25, 44],
            "canvas_bbox": [100, 176, 412, 336],
        },
        "turret": {
            "size_art": [62, 28],
            "origin_art": [54, 50],
            "pivot_art_local": [10, 14],
            "barrel_tip_art_x": 116,
            "barrel_tip_canvas_x": 464,
            "canvas_bbox": [216, 200, 464, 312],
        },
        "acceptance": {
            "hull_ratio": [1.85, 2.05],
            "hull_size_tolerance_art": 8,
            "muzzle_tolerance_canvas": 2,
        },
    },
}


# ---------------------------------------------------------------------------
# enemy 48×24 hull
# ---------------------------------------------------------------------------
def build_enemy_hull():
    g = Grid(48, 24)
    # 轮廓：上下两条履带带，车体四角切斜
    spans = {
        0: (3, 44), 1: (1, 46), 2: (0, 47),
        **{y: (0, 47) for y in range(3, 21)},
        21: (0, 47), 22: (1, 46), 23: (3, 44),
    }
    for y, (x0, x1) in spans.items():
        g.hline(x0, x1, y, 4)

    # 履带带（0-1 / 22-23）：深底 + 履带齿
    for y0, y1 in ((0, 1), (22, 23)):
        x0, x1 = spans[y0]
        g.hline(x0, x1, y0, 1)
        g.hline(x0, x1, y1, 1)
        for x in range(x0 + 2, x1 - 2, 5):
            g.hline(x, min(x + 2, x1), y0, 2)
            g.hline(x + 1, min(x + 3, x1), y1, 0)

    # 挡泥板 / 侧裙上缘
    g.hline(0, 47, 2, 5)
    g.hline(0, 47, 21, 2)
    g.hline(1, 46, 3, 5)
    g.hline(1, 46, 20, 3)
    g.vline(0, 3, 20, 3)
    g.vline(47, 3, 20, 2)

    # 主甲板：上亮下暗的西北顶光
    g.rect(1, 4, 46, 19, 4)
    g.rect(1, 4, 46, 5, 5)
    g.rect(1, 18, 46, 19, 3)
    g.hline(2, 45, 4, 6)

    # 后部发动机格栅（上下两片）
    g.rect(3, 6, 17, 18, 1)
    g.hline(3, 17, 6, 2)
    g.vline(3, 6, 18, 2)
    g.vline(17, 6, 18, 0)
    for y0, y1 in ((7, 10), (13, 17)):
        g.rect(5, y0, 15, y1, 0)
        for yy in range(y0, y1 + 1, 2):
            g.hline(5, 15, yy, 2)
        g.hline(5, 15, y1, 1)
    g.hline(4, 16, 11, 4)
    g.hline(4, 16, 12, 2)
    # 排气口
    g.rect(1, 7, 2, 9, 0)
    g.px(1, 8, 2)
    g.rect(1, 15, 2, 17, 0)
    g.px(1, 16, 2)

    # 前部斜甲板：略亮，带棱线与附加装甲块
    g.rect(33, 5, 46, 18, 5)
    g.hline(33, 46, 5, 6)
    g.hline(33, 46, 18, 4)
    g.vline(33, 5, 18, 3)
    g.vline(40, 6, 17, 4)
    g.hline(34, 45, 12, 3)
    # 首上附加装甲（上下两块）
    for (y0, y1) in ((7, 9), (15, 17)):
        g.rect(39, y0, 45, y1, 3)
        g.hline(39, 45, y0, 6)
        g.vline(39, y0, y1, 4)
        g.px(43, y0 + 1, 5)
        g.px(43, y0 + 2, 4)
    # 前角拖钩缺口
    g.px(46, 6, 1)
    g.px(46, 17, 1)

    # 车体识别：红色条块 + 尾部红灯 + 青色潜望镜
    g.rect(35, 3, 39, 3, 14)
    g.rect(35, 20, 39, 20, 14)
    g.px(1, 5, 14)
    g.px(1, 19, 14)
    g.rect(43, 7, 44, 8, 12)
    g.px(43, 7, 13)
    g.rect(43, 15, 44, 16, 12)
    g.px(44, 16, 13)

    # 炮塔座圈（连续坐标中心 24,12；x/y 像素中心 = +0.5）
    cx, cy = 23.5, 11.5
    for y in range(2, 22):
        for x in range(13, 36):
            dx, dy = x - cx, y - cy
            r = math.hypot(dx, dy)
            if r <= 9.8 and r > 8.7:
                g.g[y, x] = 2 if dx + dy <= -1 else 1
            elif r <= 8.7 and r > 7.2:
                if dx + dy <= -1.5:
                    g.g[y, x] = 11 if r >= 7.9 else 10
                else:
                    g.g[y, x] = 9
            elif r <= 7.2 and r > 5.9:
                g.g[y, x] = 10 if dx + dy <= -1.5 else 9
            elif r <= 5.9:
                g.g[y, x] = 9

    return selout(g)


# ---------------------------------------------------------------------------
# enemy 42×18 turret（轴心局部 (8,9)，炮管轴线 y=9.0，炮口到 x=41）
# ---------------------------------------------------------------------------
_ENEMY_HALF = [
    (9, 19), (5, 21), (3, 22), (2, 23), (1, 24),
    (0, 25), (0, 25), (0, 26), (0, 27),
]


def build_enemy_turret():
    g = Grid(42, 18)
    spans = {}
    for y in range(18):
        spans[y] = _ENEMY_HALF[y if y < 9 else 17 - y]
    for y, (x0, x1) in spans.items():
        g.hline(x0, x1, y, 4)

    # 上亮下暗 + 前部楔面
    for y in range(18):
        x0, x1 = spans[y]
        if y <= 2:
            g.hline(x0, x1, y, 5)
        elif y <= 8:
            g.hline(x0, x1, y, 4)
        elif y >= 15:
            g.hline(x0, x1, y, 3)
    g.hline(9, 19, 0, 6)
    g.hline(7, 21, 1, 5)
    g.rect(17, 4, 26, 13, 5)
    g.hline(17, 26, 4, 6)
    g.hline(17, 26, 13, 4)
    g.vline(17, 4, 13, 3)

    # 尾舱 / 储物箱
    g.rect(0, 5, 3, 12, 3)
    g.hline(0, 3, 5, 5)
    g.hline(0, 3, 12, 1)
    g.vline(3, 5, 12, 2)
    g.px(1, 8, 2)
    g.px(2, 9, 2)

    # 车长指挥塔（上侧）
    g.ellipse(12.5, 5.0, 3.6, 2.6, 2)
    g.ellipse(12.5, 5.0, 3.0, 2.1, 5)
    g.ellipse(12.5, 5.0, 1.9, 1.3, 6)
    g.ellipse(12.5, 5.0, 0.9, 0.7, 4)
    g.hline(12, 14, 5, 3)
    # 装填手舱盖（下侧偏前）
    g.ellipse(18.0, 13.0, 2.8, 1.8, 2)
    g.ellipse(18.0, 13.0, 2.2, 1.3, 5)
    g.ellipse(17.8, 12.8, 1.3, 0.8, 4)
    g.px(18, 13, 2)

    # 烟雾弹发射器（前侧两排）
    for x in (21, 23, 25):
        g.px(x, 3, 2)
        g.px(x, 14, 2)
        g.px(x, 2, 1)
        g.px(x, 15, 1)
    # 瞄准镜
    g.rect(20, 6, 22, 7, 1)
    g.px(21, 6, 2)
    g.px(22, 7, 0)

    # 红色识别：炮塔后部红带
    g.rect(4, 9, 7, 10, 14)
    g.px(4, 9, 14)
    g.px(7, 10, 14)

    # 炮管（先画，再由炮盾压住根部）
    g.rect(28, 7, 41, 10, 4)
    g.hline(28, 41, 7, 5)
    g.hline(28, 41, 8, 5)
    g.hline(28, 41, 9, 4)
    g.hline(28, 41, 10, 3)
    # 抽烟装置（加粗 6 行）
    g.rect(34, 6, 37, 11, 3)
    g.hline(34, 37, 6, 5)
    g.hline(34, 37, 11, 2)
    g.vline(34, 6, 11, 1)
    g.vline(37, 6, 11, 1)
    g.px(35, 7, 4)
    g.px(36, 7, 4)
    # 炮口制退器（加粗 6 行）
    g.rect(38, 6, 41, 11, 2)
    g.hline(38, 41, 6, 4)
    g.hline(38, 41, 11, 1)
    g.vline(38, 6, 11, 1)
    g.vline(40, 7, 10, 0)
    g.vline(41, 7, 10, 0)

    # 炮盾
    g.rect(23, 5, 28, 12, 5)
    g.hline(23, 28, 5, 6)
    g.hline(23, 28, 12, 3)
    g.vline(23, 5, 12, 3)
    g.vline(28, 5, 12, 2)
    g.px(25, 8, 3)
    g.px(26, 9, 3)

    return selout(g)


# ---------------------------------------------------------------------------
# elite 78×44 hull：重装厚侧裙 + 双发动机格栅
# ---------------------------------------------------------------------------
def build_elite_hull():
    g = Grid(78, 44)

    def span(y):
        if y in (0, 43):
            return 5, 72
        if y in (1, 42):
            return 3, 74
        if y in (2, 41):
            return 1, 76
        if y in (3, 40):
            return 0, 77
        return 0, 77

    for y in range(44):
        x0, x1 = span(y)
        g.hline(x0, x1, y, 4)

    # 履带只露出上下各 3 行，其余被厚侧裙压住
    for y0, y1, top in ((0, 2, True), (41, 43, False)):
        x0, x1 = span(y0)
        g.hline(x0, x1, y0, 1)
        g.hline(x0, x1, y1, 1)
        for x in range(x0 + 3, x1 - 3, 6):
            g.hline(x, min(x + 3, x1), y0, 2)
            g.hline(x + 1, min(x + 4, x1), y1, 0)
        # 履带与侧裙之间的暗缝
        g.hline(x0 + 1, x1 - 1, y1 if top else y0, 0)

    # 上下厚侧裙：分段、铆钉、前部红色识别条
    for (y0, y1, lit) in ((3, 7, True), (36, 40, False)):
        g.rect(0, y0, 77, y1, 3)
        g.hline(0, 77, y0, 5 if lit else 4)
        g.hline(0, 77, y0 + 1, 4 if lit else 3)
        g.hline(0, 77, y1, 2 if lit else 1)
        for x in (11, 22, 33, 44, 55, 66):
            g.vline(x, y0 + 1, y1 - 1, 2)
            g.px(x + 3, y0 + 2, 5)
            g.px(x + 3, y1 - 1, 1)
        # 侧裙前段红条（上下各一条）
        g.rect(57, y0 + 2, 63, y0 + 3, 13)
        g.hline(57, 63, y0 + 2, 12)
        g.px(57, y0 + 3, 13)
        g.px(63, y0 + 2, 13)

    # 主甲板：上亮下暗
    g.rect(1, 8, 76, 35, 4)
    g.rect(1, 8, 76, 12, 5)
    g.rect(1, 13, 76, 24, 4)
    g.rect(1, 25, 76, 30, 4)
    g.rect(1, 31, 76, 35, 3)
    g.hline(2, 75, 8, 6)
    g.vline(1, 8, 35, 3)
    g.vline(76, 8, 35, 2)

    # 后部动力舱：两片格栅 + 排气管
    g.rect(4, 12, 24, 32, 2)
    g.hline(4, 24, 12, 4)
    g.vline(4, 12, 32, 4)
    g.vline(24, 12, 32, 1)
    for y0, y1 in ((14, 21), (24, 31)):
        g.rect(6, y0, 22, y1, 1)
        for yy in range(y0, y1 + 1, 2):
            g.hline(6, 22, yy, 3)
        g.hline(6, 22, y1, 2)
    g.hline(5, 23, 22, 4)
    g.hline(5, 23, 23, 2)
    g.rect(1, 15, 3, 18, 1)
    g.hline(1, 3, 15, 4)
    g.px(2, 16, 3)
    g.rect(1, 27, 3, 30, 1)
    g.hline(1, 3, 27, 4)
    g.px(2, 28, 3)

    # 前部斜甲板与附加装甲模块
    g.rect(50, 13, 75, 31, 5)
    g.hline(50, 75, 13, 6)
    g.hline(50, 75, 31, 3)
    g.vline(50, 13, 31, 3)
    g.vline(74, 13, 31, 4)
    for y0, y1 in ((15, 20), (25, 30)):
        g.rect(56, y0, 69, y1, 3)
        g.rect(57, y0 + 1, 68, y1 - 1, 5)
        g.hline(57, 68, y0 + 1, 6)
        g.px(60, y0 + 2, 4)
        g.px(65, y0 + 2, 4)
        g.px(60, y1 - 2, 3)
        g.px(65, y1 - 2, 3)
    g.vline(53, 14, 30, 4)
    g.vline(72, 14, 30, 3)

    # 前部观察窗（青）+ 大灯（琥珀）+ 拖钩
    for y0 in (15, 27):
        g.rect(71, y0 - 1, 74, y0 + 1, 2)
        g.rect(72, y0, 74, y0 + 1, 15)
        g.px(73, y0, 15)
    g.rect(71, 10, 73, 11, 14)
    g.px(72, 10, 14)
    g.rect(71, 32, 73, 33, 14)
    g.px(72, 33, 12)
    g.px(76, 11, 1)
    g.px(76, 32, 1)
    g.px(75, 14, 1)
    g.px(75, 29, 1)

    # 炮塔座圈（圆心局部连续 (39,22)）
    cx, cy = 38.5, 21.5
    for y in range(5, 39):
        for x in range(22, 56):
            dx, dy = x - cx, y - cy
            r = math.hypot(dx, dy)
            if r <= 14.9 and r > 13.5:
                g.g[y, x] = 2 if dx + dy <= -1 else 1
            elif r <= 13.5 and r > 11.7:
                if dx + dy <= -2:
                    g.g[y, x] = 11 if r >= 12.5 else 10
                else:
                    g.g[y, x] = 9
            elif r <= 11.7 and r > 9.5:
                g.g[y, x] = 10 if dx + dy <= -2 else 9
            elif r <= 9.5:
                g.g[y, x] = 9

    return selout(g)


# ---------------------------------------------------------------------------
# elite 60×30 turret：双炮管、红环指挥塔、重装甲炮盾
# ---------------------------------------------------------------------------
_ELITE_HALF = [
    (13, 27), (9, 30), (6, 33), (4, 35), (2, 37),
    (1, 38), (0, 39), (0, 40), (0, 41), (0, 41),
    (0, 42), (0, 42), (0, 42), (0, 43), (0, 43),
]


def build_elite_turret():
    g = Grid(60, 30)
    spans = {}
    for y in range(30):
        spans[y] = _ELITE_HALF[y if y < 15 else 29 - y]
    for y, (x0, x1) in spans.items():
        g.hline(x0, x1, y, 4)

    # 受光/背光面
    for y in range(30):
        x0, x1 = spans[y]
        if y <= 3:
            g.hline(x0, x1, y, 5)
        elif y <= 14:
            g.hline(x0, x1, y, 4)
        elif y <= 25:
            g.hline(x0, x1, y, 4)
        else:
            g.hline(x0, x1, y, 3)
    g.hline(13, 27, 0, 6)
    g.hline(9, 30, 1, 5)
    g.hline(6, 33, 2, 5)
    g.hline(13, 27, 29, 2)

    # 尾部弹药舱 / 储物箱
    g.rect(1, 9, 9, 20, 3)
    g.hline(1, 9, 9, 5)
    g.hline(1, 9, 20, 1)
    g.vline(9, 9, 20, 2)
    g.vline(4, 10, 19, 2)
    g.px(2, 12, 2)
    g.px(2, 17, 2)
    g.px(6, 12, 2)
    g.px(6, 17, 2)
    # 尾部散热槽
    g.hline(5, 8, 14, 1)
    g.hline(5, 8, 15, 1)

    # 前侧反应装甲块（上下各两片）
    for y0, y1 in ((2, 6), (23, 27)):
        for x0, x1 in ((24, 29), (30, 34)):
            g.rect(x0, y0, x1, y1, 5)
            g.hline(x0, x1, y0, 6)
            g.hline(x0, x1, y1, 3)
            g.vline(x0, y0, y1, 4)
            g.vline(x1, y0, y1, 3)
            g.px(x0 + 2, y0 + 2, 4)
            g.px(x1 - 2, y0 + 2, 4)

    # 红环车长指挥塔（上侧）
    g.ellipse(17.0, 7.0, 5.9, 4.4, 2)
    g.ellipse(17.0, 7.0, 5.2, 3.8, 13)
    g.ellipse(17.0, 7.0, 4.2, 2.9, 2)
    g.ellipse(17.0, 7.0, 3.4, 2.3, 5)
    g.ellipse(16.7, 6.7, 2.0, 1.3, 6)
    g.px(17, 7, 3)
    g.px(18, 7, 3)
    # 红环上沿的一点暗红，避免一圈纯亮红
    g.px(14, 4, 12)
    g.px(20, 4, 12)
    g.px(14, 10, 12)
    g.px(20, 10, 12)

    # 装填手舱盖（下侧偏前，错开指挥塔避免“脸”）
    g.ellipse(23.0, 22.0, 4.4, 3.0, 2)
    g.ellipse(23.0, 22.0, 3.6, 2.3, 5)
    g.ellipse(22.8, 21.8, 2.2, 1.4, 6)
    g.ellipse(22.8, 21.8, 1.1, 0.8, 4)
    g.hline(22, 24, 22, 3)

    # 烟幕弹发射器（后侧上下两排）
    for x in (6, 8, 10):
        g.px(x, 3, 2)
        g.px(x, 4, 1)
        g.px(x, 26, 2)
        g.px(x, 25, 1)
    # 天线座
    g.px(5, 5, 1)
    g.px(5, 24, 1)
    # 瞄准镜
    g.rect(27, 8, 30, 10, 1)
    g.px(28, 8, 2)
    g.px(30, 9, 0)

    # 双炮管：分别位于轴心上下各 5 格
    for yc in (10, 20):
        g.rect(36, yc - 2, 59, yc + 1, 4)
        g.hline(36, 59, yc - 2, 6)
        g.hline(36, 59, yc - 1, 5)
        g.hline(36, 59, yc, 4)
        g.hline(36, 59, yc + 1, 3)
        # 抽烟装置
        g.rect(47, yc - 3, 50, yc + 2, 3)
        g.hline(47, 50, yc - 3, 5)
        g.hline(47, 50, yc + 2, 2)
        g.vline(47, yc - 3, yc + 2, 1)
        g.vline(50, yc - 3, yc + 2, 1)
        # 炮口制退器
        g.rect(55, yc - 3, 59, yc + 2, 3)
        g.hline(55, 59, yc - 3, 5)
        g.hline(55, 59, yc + 2, 2)
        g.vline(55, yc - 3, yc + 2, 1)
        g.vline(57, yc - 2, yc + 1, 0)
        g.vline(59, yc - 2, yc + 1, 0)

    # 双炮盾：每根炮管一块厚重炮盾，压住炮管根部
    for yc in (10, 20):
        g.rect(34, yc - 4, 44, yc + 3, 5)
        g.hline(34, 44, yc - 4, 6)
        g.hline(34, 44, yc + 3, 3)
        g.vline(34, yc - 4, yc + 3, 3)
        g.vline(44, yc - 4, yc + 3, 2)
        g.px(37, yc - 2, 4)
        g.px(40, yc - 2, 4)
        g.px(37, yc + 1, 3)
        g.px(40, yc + 1, 3)

    return selout(g)


# ---------------------------------------------------------------------------
# boss 78×40 hull：最厚侧裙、车首推土铲、黄黑警示条、后部热排气
# ---------------------------------------------------------------------------
def build_boss_hull():
    g = Grid(78, 40)

    def span(y):
        if y in (0, 39):
            return 4, 73
        if y in (1, 38):
            return 2, 75
        if y in (2, 37):
            return 1, 76
        return 0, 77

    for y in range(40):
        x0, x1 = span(y)
        g.hline(x0, x1, y, 4)

    # 履带只露最外两条
    for y0, y1, top in ((0, 1, True), (38, 39, False)):
        x0, x1 = span(y0)
        g.hline(x0, x1, y0, 1)
        g.hline(x0, x1, y1, 1)
        for x in range(x0 + 3, x1 - 3, 5):
            g.hline(x, min(x + 2, x1), y0, 2)
            g.hline(x + 1, min(x + 3, x1), y1, 0)

    # 最厚侧裙：6 行装甲 + 黄黑斜条
    for (y0, y1, lit) in ((2, 7, True), (32, 37, False)):
        g.rect(0, y0, 77, y1, 3)
        g.hline(0, 77, y0, 5 if lit else 4)
        g.hline(0, 77, y1, 2)
        for x in (12, 23, 34, 45, 56, 67):
            g.vline(x, y0 + 1, y1 - 1, 2)
            g.px(x + 4, y0 + 1, 6)
            g.px(x + 4, y1 - 1, 1)
        # 警示黄黑斜条（上侧 y+1..y+3，下侧 y1-3..y1-1）
        hy0 = y0 + 1 if lit else y1 - 3
        for yy in range(hy0, hy0 + 3):
            for xx in range(46, 69):
                if ((xx + yy * 2) // 3) % 2 == 0:
                    g.px(xx, yy, 10 if yy == hy0 else 9)
                else:
                    g.px(xx, yy, 0)
        g.hline(46, 68, hy0 + 3 if lit else hy0 - 1, 11)

    # 主甲板
    g.rect(1, 8, 76, 31, 4)
    g.rect(1, 8, 76, 10, 5)
    g.rect(1, 11, 76, 15, 4)
    g.rect(1, 26, 76, 31, 3)
    g.hline(2, 75, 8, 6)
    g.vline(1, 8, 31, 2)
    g.vline(76, 8, 31, 1)

    # 后部动力舱：两片大格栅 + 热排气
    g.rect(4, 10, 24, 29, 2)
    g.hline(4, 24, 10, 4)
    g.vline(4, 10, 29, 4)
    g.vline(24, 10, 29, 1)
    for y0, y1 in ((12, 18), (21, 27)):
        g.rect(6, y0, 22, y1, 1)
        for yy in range(y0 + 1, y1, 2):
            g.hline(6, 22, yy, 3)
        g.hline(7, 21, y0 + 2, 12)
        g.hline(8, 20, y0 + 3, 13)
        g.hline(9, 18, y0 + 4, 12)
        g.hline(6, 22, y1, 2)
    g.hline(5, 23, 19, 4)
    g.hline(5, 23, 20, 2)
    for y0 in (12, 23):
        g.rect(1, y0, 3, y0 + 4, 1)
        g.hline(1, 3, y0, 4)
        g.px(2, y0 + 1, 13)
        g.px(2, y0 + 3, 12)

    # 前部附加装甲块
    g.rect(49, 12, 67, 27, 4)
    g.hline(49, 67, 12, 6)
    g.vline(49, 12, 27, 3)
    for y0, y1 in ((13, 17), (22, 26)):
        g.rect(53, y0, 65, y1, 3)
        g.rect(54, y0 + 1, 64, y1 - 1, 5)
        g.hline(54, 64, y0 + 1, 6)
        g.px(57, y0 + 2, 4)
        g.px(62, y0 + 2, 4)
        g.px(57, y1 - 2, 3)
        g.px(62, y1 - 2, 3)
    # 前部光学窗（青）
    g.rect(60, 18, 63, 21, 1)
    g.rect(61, 19, 63, 20, 14)
    g.px(62, 19, 7)
    # 前部拖钩
    g.px(76, 10, 1)
    g.px(76, 29, 1)

    # 车首推土铲（V 形铲刃，压在首上装甲前）
    blade = [(66, 4), (72, 5), (77, 19), (77, 21), (72, 35), (66, 35), (70, 20)]
    g.poly(blade, 3)
    g.hline(68, 72, 5, 5)
    g.hline(73, 76, 10, 4)
    g.hline(73, 76, 30, 2)
    g.hline(68, 72, 34, 2)
    g.hline(70, 72, 6, 5)
    # 铲刃上的黄黑警示条（上、下两翼）
    for yy in range(7, 10):
        for xx in range(69, 76):
            if ((xx + yy) // 2) % 2 == 0:
                g.px(xx, yy, 9 if yy != 7 else 10)
            else:
                g.px(xx, yy, 0)
    for yy in range(30, 33):
        for xx in range(69, 76):
            if ((xx + yy) // 2) % 2 == 0:
                g.px(xx, yy, 9 if yy != 32 else 10)
            else:
                g.px(xx, yy, 0)
    # 铲刃中脊与铆钉
    g.hline(72, 77, 19, 6)
    g.hline(72, 77, 21, 6)
    for yy in (12, 15, 25, 28):
        g.px(74, yy, 6)
        g.px(73, yy + 1, 4)

    # 炮塔座圈（圆心局部连续 (39,20)）
    cx, cy = 38.5, 19.5
    for y in range(5, 35):
        for x in range(23, 55):
            dx, dy = x - cx, y - cy
            r = math.hypot(dx, dy)
            if r <= 15.2 and r > 13.9:
                g.g[y, x] = 2 if dx + dy <= -1 else 1
            elif r <= 13.9 and r > 12.1:
                if dx + dy <= -2:
                    g.g[y, x] = 5 if r >= 13.1 else 4
                else:
                    g.g[y, x] = 3
            elif r <= 12.1 and r > 9.8:
                g.g[y, x] = 4 if dx + dy <= -2 else 3
            elif r <= 9.8:
                g.g[y, x] = 2

    return selout(g)


# ---------------------------------------------------------------------------
# boss 62×28 turret：超重主炮 + 后部双导弹箱 + 警示黄黑条
# ---------------------------------------------------------------------------
_BOSS_HALF = [
    (13, 28), (9, 31), (6, 33), (4, 35), (2, 37),
    (1, 38), (0, 39), (0, 40), (0, 40), (0, 40),
    (0, 40), (0, 40), (0, 40), (0, 40),
]


def build_boss_turret():
    g = Grid(62, 28)
    spans = {}
    for y in range(28):
        spans[y] = _BOSS_HALF[y if y < 14 else 27 - y]
    for y, (x0, x1) in spans.items():
        g.hline(x0, x1, y, 4)

    for y in range(28):
        x0, x1 = spans[y]
        if y <= 3:
            g.hline(x0, x1, y, 5)
        elif y <= 13:
            g.hline(x0, x1, y, 4)
        elif y <= 24:
            g.hline(x0, x1, y, 4)
        else:
            g.hline(x0, x1, y, 3)
    g.hline(13, 31, 0, 6)
    g.hline(9, 34, 1, 5)
    g.hline(13, 31, 27, 2)

    # 前部斜甲板 / 两侧重装甲块
    for y0, y1 in ((3, 8), (19, 24)):
        g.rect(28, y0, 39, y1, 5)
        g.hline(28, 39, y0, 6)
        g.hline(28, 39, y1, 3)
        g.vline(28, y0, y1, 3)
        g.vline(39, y0, y1, 2)
        g.px(32, y0 + 2, 4)
        g.px(37, y0 + 2, 4)
        g.px(32, y1 - 2, 3)
        g.px(37, y1 - 2, 3)

    # 警示黄黑条（炮塔上、下前缘）
    for y0 in (1, 24):
        for yy in range(y0, y0 + 3):
            for xx in range(24, 34):
                if ((xx + yy * 2) // 3) % 2 == 0:
                    g.px(xx, yy, 10 if yy == y0 else 9)
                else:
                    g.px(xx, yy, 0)

    # 后部中央储物舱 / 散热格栅
    g.rect(13, 9, 21, 18, 3)
    g.hline(13, 21, 9, 5)
    g.hline(13, 21, 18, 1)
    g.vline(13, 9, 18, 4)
    g.vline(21, 9, 18, 2)
    for yy in (11, 13, 15, 17):
        g.hline(15, 19, yy, 1)

    # 后部双导弹箱（上下各一个，2×2 发射管）
    for box_y0 in (2, 19):
        box_y1 = box_y0 + 6
        g.rect(2, box_y0, 12, box_y1, 2)
        g.rect(3, box_y0 + 1, 11, box_y1 - 1, 3)
        g.hline(3, 11, box_y0 + 1, 5)
        g.vline(3, box_y0 + 1, box_y1 - 1, 4)
        for cy in (box_y0 + 2.5, box_y0 + 5.0):
            for cx in (6.0, 9.0):
                g.ellipse(cx, cy, 1.5, 1.1, 1)
                g.ellipse(cx, cy, 1.0, 0.7, 5)
                g.ellipse(cx, cy, 0.6, 0.4, 1)
        g.px(11, box_y0 + 2, 6)
        g.px(11, box_y1 - 2, 1)

    # 车长指挥塔（上侧偏前）
    g.ellipse(24.0, 7.0, 5.1, 3.6, 2)
    g.ellipse(24.0, 7.0, 4.3, 2.9, 5)
    g.ellipse(24.0, 7.0, 2.8, 1.8, 6)
    g.ellipse(23.7, 6.7, 1.5, 1.0, 5)
    g.hline(23, 25, 7, 3)
    g.px(24, 7, 2)

    # 瞄准手舱盖 / 瞄准镜（下侧，错开指挥塔）
    g.ellipse(28.0, 21.0, 4.0, 2.8, 2)
    g.ellipse(28.0, 21.0, 3.2, 2.1, 4)
    g.ellipse(27.8, 20.8, 2.0, 1.3, 5)
    g.ellipse(27.8, 20.8, 1.0, 0.7, 3)
    g.rect(31, 20, 34, 21, 1)
    g.rect(32, 20, 33, 21, 14)

    # 超重主炮（6 行粗炮管）
    g.rect(38, 11, 61, 16, 4)
    g.hline(38, 61, 11, 6)
    g.hline(38, 61, 12, 5)
    g.hline(38, 61, 13, 5)
    g.hline(38, 61, 14, 4)
    g.hline(38, 61, 15, 3)
    g.hline(38, 61, 16, 2)
    # 抽烟装置
    g.rect(48, 10, 51, 17, 3)
    g.hline(48, 51, 10, 5)
    g.hline(48, 51, 17, 2)
    g.vline(48, 10, 17, 1)
    g.vline(51, 10, 17, 1)
    # 炮口制退器
    g.rect(56, 10, 61, 17, 3)
    g.hline(56, 61, 10, 5)
    g.hline(56, 61, 17, 2)
    g.vline(56, 10, 17, 1)
    g.vline(58, 11, 16, 0)
    g.vline(60, 11, 16, 0)

    # 厚重炮盾
    g.rect(34, 8, 41, 19, 5)
    g.hline(34, 41, 8, 6)
    g.hline(34, 41, 19, 3)
    g.vline(34, 8, 19, 3)
    g.vline(41, 8, 19, 2)
    for yy in (11, 16):
        g.px(37, yy, 4)
        g.px(41, yy, 4)
    g.hline(36, 43, 13, 4)
    g.hline(36, 43, 14, 4)

    return selout(g)


MAP_BUILDERS = {
    "enemy": (build_enemy_hull, build_enemy_turret),
    "elite": (build_elite_hull, build_elite_turret),
    "boss": (build_boss_hull, build_boss_turret),
}


def configure_palettes():
    """把 P2 三套的草案色板 / 规格写进 palettes.json（不动 player 与 P3）。"""
    path = os.path.join(HERE, "palettes.json")
    with open(path, encoding="utf-8") as f:
        cfg = json.load(f)
    for key, spec in P2_SPECS.items():
        block = cfg[key]
        draft = block.get("palette_draft")
        if not draft:
            draft = [c["hex"] for c in block["palette"]]
        names = PALETTE_NAMES[key]
        block["name"] = spec["name"]
        block["scale"] = spec["scale"]
        block["muzzle_distance"] = spec["muzzle_distance"]
        block["max_colors"] = 16
        block["palette"] = [
            {"i": i, "hex": h, "name": names[i]} for i, h in enumerate(draft)
        ]
        block.pop("palette_draft", None)
        block.pop("status", None)
        block.pop("size_art", None)
        block["hull"] = {
            "map": "maps/%s-hull.txt" % key,
            **spec["hull"],
        }
        block["turret"] = {
            "map": "maps/%s-turret.txt" % key,
            **spec["turret"],
        }
        block["acceptance"] = spec["acceptance"]
    cfg["meta"]["updated"] = "2026-12-22"
    cfg["meta"]["note"] = (
        "player 原皮 pilot 已验收；P3 三皮肤 + 四涂装已出图；"
        "P2 enemy / elite / boss 已出候选稿（未接线）。"
    )
    with open(path, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)
        f.write("\n")


def write_maps():
    maps_dir = os.path.join(HERE, "maps")
    os.makedirs(maps_dir, exist_ok=True)
    for key, (build_hull, build_turret) in MAP_BUILDERS.items():
        spec = P2_SPECS[key]
        hull = build_hull()
        turret = build_turret()
        hx, hy = spec["hull"]["origin_art"]
        tx, ty = spec["turret"]["origin_art"]
        px, py = spec["turret"]["pivot_art_local"]
        with open(os.path.join(maps_dir, "%s-hull.txt" % key), "w", encoding="utf-8") as f:
            f.write(
                "# %s hull · %dx%d 美术格 · 原点(art grid)=(%d,%d) · 字符=palettes.json %s 索引(0-9A-F) · '.'=透明\n"
                % (key, spec["hull"]["size_art"][0], spec["hull"]["size_art"][1], hx, hy, key)
            )
            f.write(to_map(hull, hx, hy))
        with open(os.path.join(maps_dir, "%s-turret.txt" % key), "w", encoding="utf-8") as f:
            f.write(
                "# %s turret · %dx%d 美术格 · 原点(art grid)=(%d,%d) · 轴心=局部(%s,%s) · 炮口尖端 art x=%d → 画布 %d\n"
                % (
                    key, spec["turret"]["size_art"][0], spec["turret"]["size_art"][1],
                    tx, ty, px, py,
                    spec["turret"]["barrel_tip_art_x"],
                    spec["turret"]["barrel_tip_canvas_x"],
                )
            )
            f.write(to_map(turret, tx, ty))
        print("maps written:", key)


if __name__ == "__main__":
    configure_palettes()
    write_maps()
    import pixelize_tank as pt
    for key in MAP_BUILDERS:
        pt.save_outputs(key)
        rep, _ = pt.validate(key)
        print("%-6s OK=%s colors=%s hull_bbox=%s turret_tip=%s issues=%s" % (
            key, rep["OK"], rep["union_colors"], rep["hull"]["bbox_canvas"],
            rep["turret_tip_x"], rep["issues"],
        ))
