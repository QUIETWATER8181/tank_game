# -*- coding: utf-8 -*-
"""《钢铁征途》坦克贴图重画 · 渲染 + 规格校验（pilot）

用法：
    python pixelize_tank.py player          # 读 maps/player-*.txt → 写 out/player-hull.png / player-turret.png / player-preview.png 并打印校验报告
    python pixelize_tank.py player --check  # 只校验，不写文件

输入：
    palettes.json          —— 色板 + 规格（美术格 128×128，每格 4×4 画布像素，轴心 art (64,64) = 画布 (256,256)）
    maps/<tank>-hull.txt   —— ASCII 索引图（每字符=1 美术格：0-9A-F 为色板索引，'.' 透明），首行 '#' 注释给出原点
输出：
    out/<tank>-hull.png    —— 512×512 RGBA，alpha 仅 0/255
    out/<tank>-turret.png  —— 512×512 RGBA
    out/<tank>-preview.png —— 512×512 RGB：真实草地底 + 软阴影 + 两层合成（预览用，不进游戏）
"""
import os, sys, json
import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")
MAPS = os.path.join(HERE, "maps")
SHOT_GAME2D = os.path.normpath(os.path.join(HERE, "..", "shots", "game-2d.png"))
GRASS_CROP = (500, 470, 300, 180)     # tools/shots/game-2d.png 内一块纯草地（已核对无砖/钢/单位）


# ---------------------------------------------------------------- loading
def load_config():
    with open(os.path.join(HERE, "palettes.json"), encoding="utf-8") as f:
        return json.load(f)


def load_palette(cfg, tank):
    pal = cfg[tank]["palette"]
    return np.array([[int(c["hex"][i:i + 2], 16) for i in (1, 3, 5)] for c in pal], dtype=np.uint8)


def load_map(tank, layer):
    path = os.path.join(HERE, load_config()[tank][layer]["map"])
    rows = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            s = line.rstrip("\n")
            if s.startswith("#"):
                continue
            s = s.split("#")[0].strip() if "#" in s else s.strip()
            if s:
                rows.append(s)
    h, w = len(rows), max(len(r) for r in rows)
    idx = np.full((h, w), -1, np.int16)
    for y, r in enumerate(rows):
        for x, ch in enumerate(r):
            if ch in ".-_ ":
                continue
            idx[y, x] = int(ch, 16)
    return idx


def embed(idx, origin, n=128):
    ox, oy = origin
    out = np.full((n, n), -1, np.int16)
    h, w = idx.shape
    assert ox >= 0 and oy >= 0 and ox + w <= n and oy + h <= n, "map out of 128 art grid"
    out[oy:oy + h, ox:ox + w] = idx
    return out


def render_art_rgba(idx128, pal, cell=4):
    """art index grid -> (128*cell)^2 RGBA uint8 (nearest block upscale, alpha 0/255)."""
    h, w = idx128.shape
    rgba = np.zeros((h * cell, w * cell, 4), dtype=np.uint8)
    block = np.repeat(np.repeat(idx128, cell, axis=0), cell, axis=1)
    m = block >= 0
    rgba[m, :3] = pal[block[m]]
    rgba[m, 3] = 255
    return rgba


# ---------------------------------------------------------------- preview bg
def grass_background(n=512):
    shot = Image.open(SHOT_GAME2D).convert("RGB")
    x, y, w, h = GRASS_CROP
    patch = np.asarray(shot.crop((x, y, x + w, y + h))).astype(np.float32)
    # mirror-tile to n×n
    ph, pw, _ = patch.shape
    rows = []
    cur = patch
    while cur.shape[1] < n:
        cur = np.concatenate([cur, cur[:, ::-1]], axis=1)
    cur = cur[:, :n]
    out = cur
    while out.shape[0] < n:
        nxt = out[::-1]
        out = np.concatenate([out, nxt], axis=0)
    return out[:n]


def make_preview(hull_rgba, tur_rgba, rot_turret=0):
    n = hull_rgba.shape[0]
    bg = grass_background(n)
    img = Image.fromarray(bg.astype(np.uint8), "RGB").convert("RGBA")
    # soft shadow under hull (ellipse at pivot, slightly down-right)
    sh = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    from PIL import ImageDraw
    d = ImageDraw.Draw(sh)
    d.ellipse((256 - 128 + 6, 256 - 66 + 8, 256 + 128 - 2, 256 + 66 + 10), fill=(0, 0, 0, 96))
    sh = sh.filter(ImageFilter.GaussianBlur(7))
    img.alpha_composite(sh)
    img.alpha_composite(Image.fromarray(hull_rgba, "RGBA"))
    t = Image.fromarray(tur_rgba, "RGBA")
    if rot_turret:
        t = t.rotate(-rot_turret, resample=Image.NEAREST, center=(256, 256))
    img.alpha_composite(t)
    return img.convert("RGB")


# ---------------------------------------------------------------- validation
def bbox(mask):
    ys, xs = np.nonzero(mask)
    return int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())


def validate(tank):
    cfg = load_config()
    spec = cfg[tank]
    pal = load_palette(cfg, tank)
    rep = {}
    layers = {}
    for layer in ("hull", "turret"):
        idx = embed(load_map(tank, layer), spec[layer]["origin_art"])
        rgba = render_art_rgba(idx, pal)
        layers[layer] = (idx, rgba)
        x0, y0, x1, y1 = bbox(rgba[..., 3] > 0)
        cols = np.unique(rgba[rgba[..., 3] > 0][:, :3], axis=0)
        a = np.unique(rgba[..., 3])
        rep[layer] = {
            "canvas": [int(rgba.shape[1]), int(rgba.shape[0])],
            "alpha_values": [int(v) for v in a],
            "colors": int(len(cols)),
            "bbox_canvas": [x0, y0, x1 + 1, y1 + 1],
            "size_canvas": [x1 - x0 + 1, y1 - y0 + 1],
            "ratio": round((x1 - x0 + 1) / (y1 - y0 + 1), 3),
            "px_opaque": int((rgba[..., 3] > 0).sum()),
        }
        # rotation margins
        im = Image.fromarray(rgba, "RGBA")
        rots = {}
        for ang in (0, 90, 180, 270):
            r = np.asarray(im.rotate(-ang, resample=Image.NEAREST, center=(256, 256)))
            rx0, ry0, rx1, ry1 = bbox(r[..., 3] > 0)
            rots[ang] = [rx0, ry0, 512 - (rx1 + 1), 512 - (ry1 + 1)]   # margins L,T,R,B
        rep[layer]["rot_margins_LTRB"] = rots
    # union colors
    allc = set()
    for layer in ("hull", "turret"):
        rgba = layers[layer][1]
        for c in np.unique(rgba[rgba[..., 3] > 0][:, :3], axis=0):
            allc.add((int(c[0]), int(c[1]), int(c[2])))
    rep["union_colors"] = len(allc)
    rep["palette_colors"] = int(len(pal))
    # turret tip
    tx0, ty0, tx1, ty1 = rep["turret"]["bbox_canvas"]
    rep["turret_tip_x"] = tx1
    rep["muzzle_expected_x"] = round(256 + spec["muzzle_distance"] / spec["scale"], 1)
    rep["onscreen_hull_px"] = [round(rep["hull"]["size_canvas"][0] * spec["scale"], 1), round(rep["hull"]["size_canvas"][1] * spec["scale"], 1)]
    # composite bbox
    comp = np.zeros((512, 512), bool)
    for layer in ("hull", "turret"):
        comp |= layers[layer][1][..., 3] > 0
    cx0, cy0, cx1, cy1 = bbox(comp)
    rep["composite_bbox_canvas"] = [cx0, cy0, cx1 + 1, cy1 + 1]
    rep["composite_width_canvas"] = cx1 - cx0 + 1
    rep["composite_onscreen_width_px"] = round((cx1 - cx0 + 1) * spec["scale"], 1)
    acceptance = spec.get("acceptance") or {}
    if "hull" in spec and "size_art" in spec["hull"]:
        rep["hull_target_canvas"] = [spec["hull"]["size_art"][0] * 4, spec["hull"]["size_art"][1] * 4]
    rep["muzzle_delta_canvas"] = round(rep["turret_tip_x"] - rep["muzzle_expected_x"], 2)
    # checks
    ok = True
    msgs = []
    if rep["union_colors"] > spec["max_colors"]: ok = False; msgs.append("colors > max")
    for layer in ("hull", "turret"):
        if rep[layer]["alpha_values"] not in ([0, 255],): ok = False; msgs.append(layer + " alpha not binary")
        if rep[layer]["canvas"] != [512, 512]: ok = False; msgs.append(layer + " not 512")
        for ang, mg in rep[layer]["rot_margins_LTRB"].items():
            if min(mg) < 8: ok = False; msgs.append(f"{layer} rot{ang} margin {mg}")
        if acceptance:
            x0, y0, x1, y1 = rep[layer]["bbox_canvas"]
            if min(x0, y0, 512 - x1, 512 - y1) < 8:
                ok = False; msgs.append(layer + " canvas margin < 8")
    if acceptance:
        if "hull_ratio" in acceptance:
            lo, hi = acceptance["hull_ratio"]
            if not (lo <= rep["hull"]["ratio"] <= hi):
                ok = False; msgs.append(f"hull ratio {rep['hull']['ratio']} outside {lo}-{hi}")
        if "hull_target_canvas" in rep and "hull_size_tolerance_art" in acceptance:
            tol = acceptance["hull_size_tolerance_art"] * 4
            actual = rep["hull"]["size_canvas"]
            target = rep["hull_target_canvas"]
            if abs(actual[0] - target[0]) > tol or abs(actual[1] - target[1]) > tol:
                ok = False; msgs.append(f"hull size {actual} vs target {target} beyond {tol}px")
        if "muzzle_tolerance_canvas" in acceptance:
            if abs(rep["muzzle_delta_canvas"]) > acceptance["muzzle_tolerance_canvas"]:
                ok = False; msgs.append(f"muzzle delta {rep['muzzle_delta_canvas']}px beyond tolerance")
    rep["OK"] = ok
    rep["issues"] = msgs
    return rep, layers


def save_outputs(tank):
    cfg = load_config(); spec = cfg[tank]
    pal = load_palette(cfg, tank)
    os.makedirs(OUT, exist_ok=True)
    rgba = {}
    for layer in ("hull", "turret"):
        idx = embed(load_map(tank, layer), spec[layer]["origin_art"])
        rgba[layer] = render_art_rgba(idx, pal)
        Image.fromarray(rgba[layer], "RGBA").save(os.path.join(OUT, f"{tank}-{layer}.png"))
    pv = make_preview(rgba["hull"], rgba["turret"])
    pv.save(os.path.join(OUT, f"{tank}-preview.png"))
    return rgba


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    tank = args[0] if args else "player"
    check_only = "--check" in sys.argv
    if not check_only:
        save_outputs(tank)
        print("written ->", OUT)
    rep, _ = validate(tank)
    if "--json" in sys.argv:
        print(json.dumps(rep, ensure_ascii=False, indent=1))
    else:
        for k, v in rep.items():
            print(k, ":", v)
    if not rep["OK"]:
        sys.exit(1)
