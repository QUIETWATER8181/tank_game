# -*- coding: utf-8 -*-
"""《钢铁征途》坦克贴图重画 · 风格 A（写实军工像素）· player 原皮 pilot 作者脚本

把「按 A 风格生成的两张俯视原画」收敛到 128×128 美术网格（每格 4×4 画布像素）：
  - hull   : 60×30 格，画布 (136,196)-(376,316)，炮塔座圈中心 = 轴心 (256,256)
  - turret : 59×24 格，画布 (188,208)-(424,304)，座圈中心 = 轴心 (256,256)，炮口尖端 x = 424
16 色以内的沙色军工色板（见 palettes.json），selout 描边（左上亮棕、右下深棕）。
输出 ASCII 索引图到 maps/（可直接手工编辑，再由 pixelize_tank.py 渲染）。

流程沿革（为什么是手绘像素稿而不是直接降采样）：
  1) 原画 2079×1055 直接面积平均到 60×30：铆钉/面板线变成椒盐噪点，炮塔糊成一团；
  2) 让图像模型"重绘成 60×30 像素画"：模型只给扁平滑稿（px1），仍非像素块；
  3) 用扁平滑稿降采样 + 16 色量化 + 去噪 + 描边：能看，但炮塔舱盖仍糊成"五官"；
  4) 最终：以原画/扁平滑稿的构图与配色为参照，按 60×30 逐格编号绘制（本脚本），
     保留 A 的气质：沙色装甲、深色发动机格栅、圆形座圈、楔形炮塔、长炮管 + 炮口制退器、
     红/青/蓝识别色点；细节按 60×30 分辨率重新概括。
"""
import os, sys, math
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
N = 128                 # 美术网格边长
CELL = 4                # 每格输出像素

HULL_OX, HULL_OY = 34, 49      # hull 局部 60×30 在美术网格中的左上角
HULL_W, HULL_H = 60, 30
TUR_OX, TUR_OY = 47, 52        # turret 局部 59×24 在美术网格中的左上角
TUR_W, TUR_H = 59, 24

# ---- palette indices (palettes.json -> player) ----
OUT, DKB, BROWN, SDEEP, SSH, SDM, SBASE, SLIGHT, SHI, RDK, RMID, RHI, TDH, THI, RED, BLUE = range(16)


class Grid:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.g = np.full((h, w), -1, np.int16)

    def px(self, x, y, c):
        if 0 <= x < self.w and 0 <= y < self.h:
            self.g[y, x] = c

    def hline(self, x0, x1, y, c):
        for x in range(min(x0, x1), max(x0, x1) + 1):
            self.px(x, y, c)

    def vline(self, x, y0, y1, c):
        for y in range(min(y0, y1), max(y0, y1) + 1):
            self.px(x, y, c)

    def rect(self, x0, y0, x1, y1, c):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                self.px(x, y, c)

    def ellipse(self, cx, cy, rx, ry, c):
        for y in range(self.h):
            for x in range(self.w):
                if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1.0:
                    self.g[y, x] = c

    def poly(self, pts, c):
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        n = len(pts)
        for y in range(max(0, int(min(ys))), min(self.h - 1, int(max(ys))) + 1):
            for x in range(max(0, int(min(xs))), min(self.w - 1, int(max(xs))) + 1):
                inside = False
                px_, py_ = x + 0.5, y + 0.5
                j = n - 1
                for i in range(n):
                    xi, yi = pts[i]; xj, yj = pts[j]
                    if (yi > py_) != (yj > py_) and px_ < (xj - xi) * (py_ - yi) / (yj - yi) + xi:
                        inside = not inside
                    j = i
                if inside:
                    self.g[y, x] = c

    def opaque(self):
        return self.g >= 0


def fill_only(g, pts, c, only):
    tmp = Grid(g.w, g.h)
    tmp.poly(pts, 1)
    for y in range(g.h):
        for x in range(g.w):
            if tmp.g[y, x] == 1 and g.g[y, x] in only:
                g.g[y, x] = c


def selout(g, lit=DKB, dark=OUT):
    """1px 描边（selout）：朝上/朝左轮廓用亮棕，朝下/朝右轮廓用最深棕。"""
    op = g.opaque()
    out = g.g.copy()
    h, w = out.shape
    for y in range(h):
        for x in range(w):
            if not op[y, x]:
                continue
            up = (y == 0) or not op[y - 1, x]
            dn = (y == h - 1) or not op[y + 1, x]
            lf = (x == 0) or not op[y, x - 1]
            rt = (x == w - 1) or not op[y, x + 1]
            if not (up or dn or lf or rt):
                continue
            if (dn or rt) and not (up or lf):
                out[y, x] = dark
            elif (up or lf) and not (dn or rt):
                out[y, x] = lit
            elif dn or rt:
                out[y, x] = dark
            else:
                out[y, x] = lit
    g.g = out
    return g


# ============================== HULL 60×30 ==============================
def build_hull():
    g = Grid(HULL_W, HULL_H)
    LX, RX = 1, 58            # 轮廓 x 1..58 => 58 宽？不：下面用 0..59 补足 60 宽
    # 轮廓：x 0..59 共 60 列，y 0..29 共 30 行
    LX, RX = 0, 59

    # 主装甲盒：行 2..27
    for y in range(2, 28):
        x0, x1 = LX + 1, RX - 1
        if y in (2, 27):
            x0, x1 = LX + 2, RX - 2
        elif y in (3, 26):
            x0, x1 = LX + 1, RX - 1
        else:
            x0, x1 = LX, RX
        g.hline(x0, x1, y, SBASE)

    # 履带带：上 0-1 行，下 28-29 行
    g.hline(LX + 3, RX - 3, 0, DKB); g.hline(LX + 1, RX - 1, 1, BROWN)
    g.hline(LX + 2, RX - 2, 28, BROWN); g.hline(LX + 3, RX - 3, 29, OUT)
    for x in range(LX + 5, RX - 4, 6):
        g.px(x, 0, BROWN); g.px(x + 1, 0, BROWN)
        g.px(x + 1, 29, BROWN); g.px(x + 2, 29, BROWN)

    # 大面明暗：上亮下暗（西北顶光）
    for y in range(2, 28):
        for x in range(LX, RX + 1):
            if g.g[y, x] < 0: continue
            if y <= 5: g.g[y, x] = SLIGHT
            elif y >= 21: g.g[y, x] = SDM
            if y >= 25: g.g[y, x] = SSH
    g.hline(LX + 1, RX - 1, 2, SHI)     # 顶棱高光
    g.vline(LX, 3, 25, SLIGHT)          # 车尾受光边
    g.vline(RX, 4, 25, SDM)             # 车首背光边
    g.vline(RX - 1, 4, 25, SBASE)

    # 甲板分缝
    g.vline(22, 6, 24, SDM)             # 后甲板 | 中甲板
    g.vline(44, 6, 24, SDM)             # 中甲板 | 前甲板
    g.hline(LX + 1, RX - 1, 6, SDM)     # 侧裙上缝
    g.hline(LX + 1, RX - 1, 24, SSH)    # 侧裙下缝
    # 车首甲板（x 45..57）偏亮 + 棱线
    g.rect(45, 7, RX - 2, 20, SLIGHT)
    g.hline(45, RX - 2, 7, SHI)
    g.vline(RX - 2, 7, 20, SBASE)
    g.hline(45, RX - 2, 20, SBASE)
    g.vline(52, 8, 19, SBASE)
    # 前右角斜切阴影
    g.poly([(50, 21), (RX - 2, 18), (RX - 2, 24), (48, 24)], SDM)
    # 中甲板左上提亮
    g.rect(24, 7, 43, 9, SLIGHT); g.hline(25, 42, 7, SHI)

    # 尾部发动机格栅（上下两块）
    for (gy0, gy1) in ((8, 13), (16, 21)):
        g.rect(4, gy0, 18, gy1, BROWN)
        g.hline(4, 18, gy0, SDEEP); g.vline(4, gy0, gy1, SDEEP)
        for yy in range(gy0 + 2, gy1, 2):
            g.hline(6, 17, yy, DKB)
        g.hline(4, 18, gy1, DKB); g.vline(18, gy0, gy1, DKB)
    g.hline(4, 18, 14, SDM); g.hline(4, 18, 15, SSH)

    # 炮塔座圈：圆心（连续坐标）局部 (30.0, 15.0) -> 全局 (64.0, 64.0)
    cx, cy = 29.5, 14.5
    for y in range(3, 27):
        for x in range(19, 43):
            dx, dy = x - cx, y - cy
            r = math.hypot(dx, dy)
            if r <= 4.7:
                g.g[y, x] = RDK
            elif r <= 6.7:
                if dx + dy <= -1:
                    g.g[y, x] = RHI if r >= 5.7 else RMID
                else:
                    g.g[y, x] = RDK
            elif r <= 8.0:
                g.g[y, x] = BROWN if dx + dy <= 0 else DKB
            elif r <= 9.2 and dx + dy <= -2:
                g.g[y, x] = SHI if (dx + dy) <= -6 else SLIGHT
    for y in range(3, 27):              # 内盘左上高光月牙
        for x in range(19, 43):
            dx, dy = x - cx, y - cy
            r = math.hypot(dx, dy)
            if 3.2 <= r <= 4.7 and dx + dy <= -2.5:
                g.g[y, x] = RMID

    # 识别色点
    g.px(LX + 1, 8, RED); g.px(LX + 1, 21, RED)                  # 尾灯红点
    g.rect(RX - 4, 8, RX - 3, 9, THI); g.px(RX - 3, 9, TDH)      # 车首潜望镜（青）
    g.rect(RX - 4, 18, RX - 3, 19, THI); g.px(RX - 4, 19, TDH)
    g.rect(48, 13, 49, 14, BLUE)                                 # 部队蓝标
    g.px(RX, 10, DKB); g.px(RX, 17, DKB)                         # 拖钩缺口

    return selout(g)


# ============================== TURRET 59×24 ==============================
# 24 行、关于第 11.5/12 行之间对称（炮管轴线 y=12.0 连续坐标）
_HALF = [(8, 21), (5, 22), (3, 24), (2, 26), (2, 27), (2, 28), (2, 30), (2, 32), (2, 33), (2, 34), (2, 35), (2, 36)]
SPANS = {y: _HALF[y] for y in range(12)}
SPANS.update({y: _HALF[23 - y] for y in range(12, 24)})


def build_turret():
    g = Grid(TUR_W, TUR_H)
    for y, (x0, x1) in SPANS.items():
        g.hline(x0, x1, y, SBASE)
    # 尾部储物篮（伸出车尾）
    g.rect(0, 7, 2, 16, SSH)
    g.hline(0, 2, 7, SDM); g.hline(0, 2, 16, SDEEP)
    g.px(1, 9, SDEEP); g.px(1, 12, SDEEP); g.px(1, 14, SDEEP)

    # 顶面三块斜面（受光 / 背光 / 前斜面）
    fill_only(g, [(5, 1), (8, 0), (21, 0), (29, 3), (27, 5), (22, 5), (16, 4), (7, 5)], SLIGHT, (SBASE,))
    fill_only(g, [(5, 22), (8, 23), (21, 23), (29, 20), (27, 18), (22, 18), (16, 19), (7, 18)], SDM, (SBASE,))
    fill_only(g, [(29, 3), (33, 6), (36, 9), (36, 14), (33, 17), (29, 20), (27, 18), (29, 14), (29, 9), (27, 5)], SDM, (SBASE,))
    # 面棱高光 / 暗线
    g.hline(9, 20, 0, SHI); g.hline(7, 22, 1, SHI)
    g.hline(6, 22, 22, SDEEP); g.hline(9, 19, 23, SDEEP)
    g.hline(7, 22, 5, SDM)           # 顶斜面与顶板的分界
    g.hline(7, 22, 18, SSH)          # 底斜面分界
    g.vline(5, 2, 21, SDM)           # 尾舱段接缝
    g.vline(29, 7, 16, SSH)          # 前斜脊线

    # 车长指挥塔（顶板左上）
    ccx, ccy = 13.0, 9.5
    g.ellipse(ccx, ccy, 5.0, 4.0, SSH)         # 外圈阴影环
    g.ellipse(ccx, ccy, 4.2, 3.2, SBASE)       # 舱盖环
    for y in range(4, 16):                      # 外环左上受光弧
        for x in range(8, 19):
            d0 = ((x - ccx) / 4.2) ** 2 + ((y - ccy) / 3.2) ** 2
            if d0 <= 1.0 and (x - ccx) + (y - ccy) <= -2.2:
                g.g[y, x] = SLIGHT
    g.ellipse(ccx, ccy, 2.8, 2.1, SBASE)       # 内盖
    for y in range(4, 16):
        for x in range(8, 19):
            d1 = ((x - ccx) / 2.8) ** 2 + ((y - ccy) / 2.1) ** 2
            if d1 <= 1.0 and (x - ccx) + (y - ccy) <= -1.6:
                g.g[y, x] = SLIGHT
    g.hline(11, 14, 10, SDM)                   # 舱盖缝（横）
    g.px(12, 12, SDM); g.px(13, 12, SDM)       # 铰链槽

    # 装填手舱盖（顶板右下）
    lcx, lcy = 21.5, 14.5
    g.ellipse(lcx, lcy, 3.5, 2.5, SSH)
    g.ellipse(lcx, lcy, 2.8, 1.9, SLIGHT)
    g.ellipse(lcx - 0.2, lcy - 0.2, 1.6, 1.1, SBASE)
    g.px(int(lcx) - 1, int(lcy), SDM)

    # 瞄准镜 / 机枪座（顶板前部小块）
    g.rect(20, 6, 23, 8, BROWN)
    g.hline(20, 23, 6, SDEEP)
    g.px(23, 8, DKB); g.px(21, 9, DKB)

    # 烟幕弹发射器（尾部上缘三连点）
    for x in (8, 10, 12):
        g.px(x, 3, DKB); g.px(x + 1, 3, SDEEP)
    g.px(4, 3, BROWN); g.px(4, 2, DKB)         # 天线座

    # 炮盾 + 炮管（轴线 y = 12.0）
    g.rect(31, 8, 36, 15, SBASE)
    g.hline(31, 36, 8, SLIGHT); g.hline(31, 36, 15, SSH); g.vline(31, 8, 15, SSH)
    # 炮管 2 行填充（11、12）+ 描边 → 4 行
    g.hline(37, 51, 11, SLIGHT); g.hline(37, 51, 12, SSH)
    # 抽烟装置（42..45）
    g.hline(42, 45, 10, SDEEP); g.hline(42, 45, 13, SDEEP)
    g.hline(42, 45, 11, SLIGHT); g.hline(42, 45, 12, SSH)
    g.px(41, 11, SBASE); g.px(41, 12, SDEEP)
    g.px(46, 11, SBASE); g.px(46, 12, SDEEP)
    # 炮口制退器（52..58，4 行）
    g.rect(52, 10, 58, 13, BROWN)
    g.hline(52, 58, 10, SDEEP); g.hline(52, 58, 13, DKB)
    g.vline(54, 11, 12, DKB); g.vline(56, 11, 12, DKB)

    return selout(g)


def to_map(g, ox, oy):
    """Grid -> ASCII map text (rows of hex digits, '.' transparent)."""
    lines = []
    for y in range(g.h):
        row = ''.join('.' if g.g[y, x] < 0 else '%X' % g.g[y, x] for x in range(g.w))
        lines.append(row)
    return '\n'.join(lines) + '\n'


def embed(g, ox, oy):
    out = np.full((N, N), -1, np.int16)
    for y in range(g.h):
        for x in range(g.w):
            c = g.g[y, x]
            if c >= 0:
                out[oy + y, ox + x] = c
    return out


if __name__ == "__main__":
    maps_dir = os.path.join(HERE, "maps"); os.makedirs(maps_dir, exist_ok=True)
    hull = build_hull(); tur = build_turret()
    open(os.path.join(maps_dir, "player-hull.txt"), "w", encoding="utf-8").write(
        "# player hull 原皮 · 60x30 美术格 · 原点(art grid)=(34,49) · 字符=palettes.json player 索引(0-9A-F) · '.'=透明\n"
        + to_map(hull, HULL_OX, HULL_OY))
    open(os.path.join(maps_dir, "player-turret.txt"), "w", encoding="utf-8").write(
        "# player turret 原皮 · 59x24 美术格 · 原点(art grid)=(47,52) · 轴心=局部连续坐标(17.0,12.0) · 炮口尖端 art x=106 → 画布 424\n"
        + to_map(tur, TUR_OX, TUR_OY))
    print("maps written:", os.path.join(maps_dir, "player-hull.txt"), os.path.join(maps_dir, "player-turret.txt"))
    hi = embed(hull, HULL_OX, HULL_OY); ti = embed(tur, TUR_OX, TUR_OY)
    ys, xs = np.nonzero(hi >= 0); print("hull art bbox", xs.min(), ys.min(), xs.max(), ys.max(), "size", xs.max() - xs.min() + 1, ys.max() - ys.min() + 1, "colors", len(set(hi[hi >= 0].tolist())))
    ys, xs = np.nonzero(ti >= 0); print("turret art bbox", xs.min(), ys.min(), xs.max(), ys.max(), "size", xs.max() - xs.min() + 1, ys.max() - ys.min() + 1, "colors", len(set(ti[ti >= 0].tolist())))
    # ring center check
    rm = np.isin(hi, [9, 10, 11])
    ys, xs = np.nonzero(rm); print("ring pixels centroid (art continuous):", round(float(xs.mean()) + 0.5, 2), round(float(ys.mean()) + 0.5, 2))