"""把预渲染图集 PNG 量化为调色板 PNG（保留 alpha），体积约为原来的 1/4。

用法：
  python tools/prerender-tank/quantize.py <目录或文件...> [--colors=64]

说明：Pillow 的 FASTOCTREE 量化对 RGBA 会保留 alpha（全透明 / 半透明像素数不变），
不抖动以避免小尺寸精灵出现噪点。需要 Pillow（DSH 自带 Python 即可）。
"""
import sys
from pathlib import Path

from PIL import Image


def quantize_file(path, colors):
    image = Image.open(path).convert("RGBA")
    quantized = image.quantize(colors=colors, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    quantized.save(path, optimize=True)


def main():
    targets = [arg for arg in sys.argv[1:] if not arg.startswith("--")]
    colors = 64
    for arg in sys.argv[1:]:
        if arg.startswith("--colors="):
            colors = int(arg.split("=", 1)[1])
    files = []
    for target in targets:
        path = Path(target)
        if path.is_dir():
            files.extend(sorted(path.glob("*.png")))
        elif path.is_file():
            files.append(path)
    for file in files:
        before = file.stat().st_size
        quantize_file(file, colors)
        after = file.stat().st_size
        print(f"  quantize {file.name}: {before // 1024} KB -> {after // 1024} KB ({colors} colors)")


if __name__ == "__main__":
    main()
