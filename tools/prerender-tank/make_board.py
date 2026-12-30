"""拼 2.5D 压缩观感对照板（docs/art）：旧默认 48° / 当前默认 30°（原版画风）/
?render=prerender 30° 实验（3/4 预渲染，默认关闭）/ 2D 平铺。

用法：python tools/prerender-tank/make_board.py
输入：docs/art/screenshots/prerender-*.png（1440×900 实机截图）
输出：docs/art/prerender-3quarter-comparison-board.png
      docs/art/prerender-3quarter-closeup-board.png
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
SHOTS = ROOT / "docs" / "art" / "screenshots"
ART = ROOT / "docs" / "art"

PANELS = [
    ("prerender-before-default48-classic-1440x900.png", "旧默认 48°（俯视贴图被压扁）", "#ff8e71"),
    ("prerender-after-default30-1440x900.png", "当前默认 30°（原版画风，P0，地面 k=0.866）", "#8cf6c3"),
    ("prerender-p30-experiment-1440x900.png", "?render=prerender 30°（3/4 预渲染实验，默认关闭）", "#f7d87c"),
    ("prerender-after-2d-1440x900.png", "2D 平铺（原版，不压扁）", "#d9eee4"),
]


def font(size):
    for name in ("msyh.ttc", "msyhbd.ttc", "simhei.ttf", "arial.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def board():
    cell_w, cell_h, bar = 720, 450, 40
    canvas = Image.new("RGB", (cell_w * 2, (cell_h + bar) * 2), "#0b1519")
    draw = ImageDraw.Draw(canvas)
    label_font = font(19)
    for index, (name, label, color) in enumerate(PANELS):
        image = Image.open(SHOTS / name).convert("RGB").resize((cell_w, cell_h), Image.LANCZOS)
        x = (index % 2) * cell_w
        y = (index // 2) * (cell_h + bar)
        draw.rectangle([x, y, x + cell_w, y + bar], fill="#111f24")
        draw.text((x + 14, y + 8), label, fill=color, font=label_font)
        canvas.paste(image, (x, y + bar))
    out = ART / "prerender-3quarter-comparison-board.png"
    canvas.save(out)
    print("saved", out, canvas.size)


def closeup():
    # 同一玩家坦克 + 固定炮台区域：旧 48（压扁）/ 当前默认 30（原版画风）/ 预渲染 30 实验 三列近景
    entries = [
        ("prerender-before-default48-classic-1440x900.png", "旧 48°", (330, 455, 470, 595), (660, 315, 820, 475)),
        ("prerender-after-default30-1440x900.png", "默认 30°·原版", (330, 585, 470, 725), (660, 415, 820, 575)),
        ("prerender-p30-experiment-1440x900.png", "预渲染 30°·实验", (330, 585, 470, 725), (660, 415, 820, 575)),
    ]
    cell = 240
    bar = 34
    canvas = Image.new("RGB", (cell * len(entries), (cell + bar) * 2), "#0b1519")
    draw = ImageDraw.Draw(canvas)
    label_font = font(17)
    for row in range(2):
        for col, entry in enumerate(entries):
            name, label = entry[0], entry[1]
            box = entry[2 + row]
            image = Image.open(SHOTS / name).convert("RGB").crop(box).resize((cell, cell), Image.LANCZOS)
            x = col * cell
            y = row * (cell + bar)
            draw.rectangle([x, y, x + cell, y + bar], fill="#111f24")
            draw.text((x + 12, y + 7), f"{label} · {'玩家坦克' if row == 0 else '固定炮台'}", fill="#8cf6c3", font=label_font)
            canvas.paste(image, (x, y + bar))
    out = ART / "prerender-3quarter-closeup-board.png"
    canvas.save(out)
    print("saved", out, canvas.size)


if __name__ == "__main__":
    board()
    closeup()
