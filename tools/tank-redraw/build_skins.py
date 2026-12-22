# -*- coding: utf-8 -*-
"""《钢铁征途》坦克贴图重画 · P3：三套高级皮肤 + 四涂装 + 同源预览。

pilot 的 player 原皮已验收（2026-12-22）。本脚本在 palettes.json 里补齐：
  - futureTech / silverTank / lavaCore：沿用 player 的 60×30 hull + 59×24 turret maps，
    用 palettes.json 里早已起草的 16 色 palette_draft（同底盘换色板）；
  - red / yellow / blue / green：player 原皮按色板映射生成（沙色 6 档 ramp 换色相，
    履带 / 金属 / 玻璃 / 识别色不变），不再靠运行时 hue-rotate；
然后把每个 tank 交给 pixelize_tank.save_outputs() 生成 out/<tank>-{hull,turret,preview}.png。

用法（用自带 Python）：
    python build_skins.py
"""
import os
import sys
import json
import colorsys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

with open(os.path.join(HERE, "palettes.json"), encoding="utf-8") as f:
    CFG = json.load(f)

PLAYER = CFG["player"]
SANDBOX = ("hull", "turret")


def clone_geometry(key, palette, name):
    cfg = CFG.setdefault(key, {})
    cfg["name"] = name
    cfg["scale"] = PLAYER["scale"]
    cfg["muzzle_distance"] = PLAYER["muzzle_distance"]
    cfg["max_colors"] = 16
    cfg["palette"] = [
        {"i": i, "hex": h, "name": "c%d" % i}
        for i, h in enumerate(palette)
    ]
    for layer in SANDBOX:
        cfg[layer] = dict(PLAYER[layer])
    cfg.pop("palette_draft", None)
    cfg.pop("status", None)


def shift_hex(h, hue_deg, sat_mul=1.0, val_mul=1.0):
    r = int(h[1:3], 16) / 255.0
    g = int(h[3:5], 16) / 255.0
    b = int(h[5:7], 16) / 255.0
    hh, s, v = colorsys.rgb_to_hsv(r, g, b)
    hh = hue_deg / 360.0
    s = max(0.0, min(1.0, s * sat_mul))
    v = max(0.0, min(1.0, v * val_mul))
    rr, gg, bb = colorsys.hsv_to_rgb(hh, s, v)
    return "#%02X%02X%02X" % (round(rr * 255), round(gg * 255), round(bb * 255))


def main():
    # ---- 三套高级皮肤：同底盘，用草案色板 ----
    for key in ("futureTech", "silverTank", "lavaCore"):
        draft = CFG[key].get("palette_draft")
        if not draft and CFG[key].get("palette"):
            draft = [c["hex"] for c in CFG[key]["palette"]]
        if not draft:
            raise SystemExit("missing palette_draft for " + key)
        clone_geometry(key, draft, CFG[key].get("name", key))

    # ---- 四涂装：player 沙色 6 档 ramp（索引 3..8）换色相，其余不变 ----
    player_hex = [c["hex"] for c in PLAYER["palette"]]
    paints = {
        "red": ("红皮 · 砖红阶", 4.0, 1.75, 0.88),
        "yellow": ("黄皮 · 金黄阶", 43.0, 1.25, 0.99),
        "blue": ("蓝皮 · 靛蓝阶", 214.0, 1.10, 0.93),
        "green": ("绿皮 · 军绿阶", 98.0, 1.05, 0.88),
    }
    for key, (name, hue, sm, vm) in paints.items():
        palette = list(player_hex)
        for i in range(3, 9):  # sand_deep .. sand_hi
            palette[i] = shift_hex(player_hex[i], hue, sm, vm)
        clone_geometry(key, palette, name)

    with open(os.path.join(HERE, "palettes.json"), "w", encoding="utf-8") as f:
        json.dump(CFG, f, ensure_ascii=False, indent=2)
        f.write("\n")

    import pixelize_tank as pt
    for key in ("futureTech", "silverTank", "lavaCore", "red", "yellow", "blue", "green"):
        pt.save_outputs(key)
        rep, _ = pt.validate(key)
        print("%-11s OK=%s colors=%s bbox=%s issues=%s" % (
            key, rep["OK"], rep["union_colors"],
            rep["hull"]["bbox_canvas"], rep["issues"]))


if __name__ == "__main__":
    main()
