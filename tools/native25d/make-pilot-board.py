# 生成演练场同场景 A/B 对照板：左旧路径近似，右原生 2.5D。
# 用法：<bundled python> tools/native25d/make-pilot-board.py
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
    old = Image.open(os.path.join(OUT, "pilot-old-e50.png")).convert("RGB").crop((20, 52, 1060, 712))
    new = Image.open(os.path.join(OUT, "pilot-e50.png")).convert("RGB").crop((20, 52, 1060, 712))
    board = Image.new("RGB", (2120, 790), BG)
    draw = ImageDraw.Draw(board)
    draw.text((24, 14), "钢铁征途 · 路线A · futureTech 小试点演练场 · 同场景 A/B（仰角 50°）", font=font(26), fill=TEXT)
    draw.text((24, 50), "按 T 可在演练场里随时切换；左侧为旧路径近似（顶视贴图压扁 + 抬升 + 侧壁挤出），右侧为原生 2.5D（32 向离线烘焙精灵）", font=font(14), fill=MUTED)
    draw.text((24, 82), "旧路径近似（顶视压扁 + 挤出；炮台为示意）", font=font(15), fill=WARN)
    draw.text((1084, 82), "原生 2.5D（固定相机 / 32 向 / 选帧 + 锚点 + 深度排序）", font=font(15), fill=ACCENT)
    board.paste(old, (24, 108))
    board.paste(new, (1084, 108))
    draw.rectangle((23, 107, 24 + 1040, 108 + 660), outline=(40, 72, 78))
    draw.rectangle((1083, 107, 1084 + 1040, 108 + 660), outline=(40, 72, 78))
    path = os.path.join(DOCS, "native25d-pilot-ab-board.png")
    board.save(path)
    print("wrote", path)


if __name__ == "__main__":
    main()
