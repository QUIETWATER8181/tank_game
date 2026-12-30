# 主游戏实机试点 A/B 对照板：旧 2.5D（pitch 40°）vs 原生 2.5D（?render=native25d，仰角 50°）。
# 两张图由 tools/native25d/game-pilot-probe.js 在同一普通模式地图上截取。
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "tools", "native25d", "out")
DOCS = os.path.join(ROOT, "docs", "art")

FONT_CANDIDATES = ["C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simhei.ttf"]


def font(size):
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size, index=0)
            except Exception:
                pass
    return ImageFont.load_default()


BG = (9, 19, 24)
TEXT = (224, 236, 230)
MUTED = (126, 162, 160)
ACCENT = (106, 224, 214)
WARN = (238, 190, 110)


def main():
    old = Image.open(os.path.join(OUT, "game-old-e50.png")).convert("RGB")
    new = Image.open(os.path.join(OUT, "game-native-e50.png")).convert("RGB")
    panel_box = (32, 78, 1408, 872)
    panel_size = (840, 485)
    old_panel = old.crop(panel_box).resize(panel_size, Image.LANCZOS)
    new_panel = new.crop(panel_box).resize(panel_size, Image.LANCZOS)
    board = Image.new("RGB", (1760, 1000), BG)
    draw = ImageDraw.Draw(board)
    draw.text((24, 14), "钢铁征途 · 路线A 原生 2.5D · 主游戏实机试点 A/B（普通模式 futureTech，仰角 50°）", font=font(24), fill=TEXT)
    draw.text((24, 48), "同一张普通模式地图 / 同一位置：左旧 2.5D（pitch 40°，顶视贴图压扁 + 挤出）；右 ?render=native25d（32 向离线烘焙精灵）", font=font(14), fill=MUTED)
    draw.text((24, 80), "旧 2.5D（pitch 40°）", font=font(15), fill=WARN)
    draw.text((896, 80), "新 原生 2.5D（?render=native25d，仰角 50°）", font=font(15), fill=ACCENT)
    board.paste(old_panel, (24, 104))
    board.paste(new_panel, (896, 104))
    draw.rectangle((23, 103, 24 + 840, 104 + 485), outline=(40, 72, 78))
    draw.rectangle((895, 103, 896 + 840, 104 + 485), outline=(40, 72, 78))

    # 2× 近景：玩家 / 敌坦
    close_box = (620, 440, 1040, 680)
    close_size = (630, 360)
    old_close = old.crop(close_box).resize(close_size, Image.LANCZOS)
    new_close = new.crop(close_box).resize(close_size, Image.LANCZOS)
    draw.text((24, 608), "旧 · 玩家 / 敌坦 1.5× 近景（顶视贴图被压扁 + 侧壁挤出）", font=font(14), fill=WARN)
    draw.text((896, 608), "新 · 玩家 / 敌坦 1.5× 近景（3/4 立体精灵，顶面保留原画笔触）", font=font(14), fill=ACCENT)
    board.paste(old_close, (24, 632))
    board.paste(new_close, (896, 632))
    draw.rectangle((23, 631, 24 + 630, 632 + 360), outline=(40, 72, 78))
    draw.rectangle((895, 631, 896 + 630, 632 + 360), outline=(40, 72, 78))

    path = os.path.join(DOCS, "native25d-game-pilot-ab-board.png")
    board.save(path)
    print("wrote", path)

    # 同时把实机截图放入 docs/art（供文档直接引用）
    new.save(os.path.join(DOCS, "native25d-game-pilot-e50.png"))
    old.save(os.path.join(DOCS, "native25d-game-old-e50.png"))
    print("wrote docs/art/native25d-game-pilot-e50.png")


if __name__ == "__main__":
    main()
