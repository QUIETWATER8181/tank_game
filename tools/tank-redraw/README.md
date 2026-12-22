# 坦克贴图重画 · pilot（player 原皮 · 风格 A「写实军工像素」）

> 2026-12-21 · 状态：**pilot 已验收（2026-12-22 用户「通过，继续做后续」）**；**P3 三皮肤 + 四涂装 + 同源预览已出图（2026-12-22 晚）**；**P2 enemy / elite / boss 已出候选稿（2026-12-22 深夜）**；**用户后续反馈「原版坦克画风更精致」→ P4 接线暂停，原版 assets 保留，不用候选覆盖。**
> P2/P3 只写 `tools/tank-redraw/`、`maps/` 与 `palettes.json`，未改 `assets/images/tanks/`、`js/`、`发布包/`，**尚未接入游戏**。

## 1. 一句话结论

player 原皮按风格 A 重画完成：两图层 512×512 RGBA、128×128 美术网格（每格 4×4 画布像素）、16 色、alpha 仅 0/255、轴心 (256,256)、炮管朝 +X。同屏尺寸与旧贴图基本一致（62.4×31.2 px vs 旧 63×32 px），但轮廓干净、无白边、无抗锯齿，16 色可重着色。

## 2. 目录

| 路径 | 说明 |
|---|---|
| `out/player-hull.png` | 车体层成品 512² RGBA（bbox 136,196–376,316 = 240×120，比例 2.00） |
| `out/player-turret.png` | 炮塔层成品 512² RGBA（bbox 188,208–424,304 = 236×96，炮口尖 x=424） |
| `out/player-preview.png` | 512² 合成预览（真实草地底 + 落地阴影） |
| `out/compare_player.png` | 对比板：参考→原画→成品→同屏旧/新（草地/钢墙底）→数据 |
| `maps/player-hull.txt` / `player-turret.txt` | 美术像素索引图（ASCII，字符 0-9A-F = 色板索引，`.` 透明），**可直接手改** |
| `maps/{enemy,elite,boss}-{hull,turret}.txt` | P2 三套新造型的索引图（可手改） |
| `palettes.json` | 各套 16 色带名色板 + 图层原点/尺寸/炮口规格 + `GRASS_CROP` |
| `pixelize_tank.py` | 渲染/校验脚本：`python pixelize_tank.py player [--check\|--json]` |
| `build_player_pilot.py` | pilot 索引图作者脚本（从零画出两份 maps） |
| `build_p2_tanks.py` | P2 作者脚本：写 enemy / elite / boss 的 maps + 规格色板；再调用 pixelize 出图 |
| `make_p2_sheet.py` | P2 对比板：四款同屏比例 + 旧/新屏幕尺寸对照 + 量化规格 |
| `make_compare.py` | 生成 `out/compare_player.png` |
| `raw/` | AI 原画（hull/turret v1）、抠底稿、扁平滑稿（px1）等中间素材 |
| `refs/` | 风格样张（A 样张、A 像素试作、ABC 对比板、px1 扁平稿）+ `SOURCES.md` 许可/来源清单 |

## 3. 怎么重跑

```powershell
cd C:\杂七杂八的素材\钢铁征途\tools\tank-redraw
$env:PYTHONIOENCODING="utf-8"
python pixelize_tank.py player --check     # 校验 maps 与规格
python pixelize_tank.py player             # 重出 out/*.png
python make_compare.py                     # 重出对比板
python build_player_pilot.py               # （可选）重生成 maps/*.txt，会覆盖手改
python build_p2_tanks.py                   # P2：重出三套 maps/色板/out/*.png（不覆盖手改前请先备份）
python make_p2_sheet.py                    # P2 对比板 out/p2_contact_sheet.png
python pixelize_tank.py enemy --check      # P2 三套同样支持 --check / --json
```

依赖：Python + Pillow + numpy；`pixelize_tank.py` 读 `tools/shots/game-2d.png` 的 `GRASS_CROP=(500,470,300,180)` 作 preview 背景；`make_compare.py` 还读 `assets/images/tanks/player-{hull,turret}.png`（旧贴图）与 `tools/shots/game-2d.png`。

`pixelize_tank.py --check` 在 `OK=false` 时非零退出；带 `acceptance` 的条目会额外检查 hull 长宽比、目标尺寸容差、炮口尖端误差与画布边距。

## 4. 规格校验（`pixelize_tank.py player --json` 实测）

| 项 | 规格 | 实测 | 结果 |
|---|---|---|---|
| 画布 / 通道 | 512² RGBA，alpha 仅 0/255 | 是，alpha [0,255] | OK |
| 调色板 | ≤16 色 | hull 16 / turret 9 / 并集 16 = 色板 16 | OK |
| hull bbox / 比例 | 比例 1.85–2.10 | 240×120，2.00 | OK |
| 轴心 | (256,256) = 座圈中心，炮口朝 +X | 座圈圆心落 (256,256) | OK |
| 炮口尖端 | 256+44/(4×0.13)=425.2 | x=424（差 1.2 画布 px ≈ 0.3 屏 px） | 可接受 |
| 旋转边距（0/90/180/270） | 不出画布 | 最小 88 px（turret 180° rhs） | OK |
| 屏上尺寸 @scale 0.26 | 接近旧 63×32 | hull 62.4×31.2，合成宽 74.9 px | OK |

## 5. 设计说明（为什么不是“把原画缩小”）

- **降采样走不通（已试过，勿重试）**：对 2172×1086 原画或扁平滑稿直接面积降采样/中值/量化到 60×30，结果糊成噪点、座圈变“骷髅脸”；让生图模型直接出 60×30 像素块只会回扁平插画。
- **最终做法**：以 A 原画 + px1 扁平稿的构图/配色为参照，按 60×30（hull）与 59×24（turret）**逐格索引绘制**像素稿（`build_player_pilot.py` → `maps/*.txt`），再由 `pixelize_tank.py` 按 4×4 块嵌入 512²、附 selout 描边（左上 `#3B2B23`，右下 `#251C19`）。
- **保留的识别特征**：双履带带 + 拖钩、后部格栅（两块）、中央座圈、前甲板提亮、尾部红灯、青色潜望镜、蓝色识别标；炮塔楔形前倾、指挥塔 + 装填手舱盖、瞄准镜/机枪座、炮盾、加粗炮管 + 抽烟装置 + 炮口制退器、尾部储物篮。
- **色板**（16 色，带名，见 `palettes.json`）：沙色 6 阶 `#7E6144→#F2DAB2` + 深棕 2 + 描边 1 + 炮塔金属灰 3 + 青 2 + 红 + 蓝。后续敌人/皮肤只需换色板重跑同一套 maps。

## 6. 已知取舍 / 待打磨

1. 60×30 美术格放不下原画的铆钉、细面板线，细节已按分辨率重画；炮管比原画略简化。
2. 观感偏“干净奶白”、炮塔略蛋形/指挥塔亮圈像“眼”——这是 v1 的已知遗憾，若验收不过可只改 `maps/player-turret.txt`（或调 `palettes.json` 沙色压暗 1 阶）后重跑，无需返工整条链路。
3. 炮口尖 x=424 vs 425.2：可在 turret 地图右侧补 1 列描边解决，影响 0.3 屏像素，暂未改。

## 7. P2 三套新造型（2026-12-22 夜候选，未接线）

`build_p2_tanks.py` 沿用 player 的「逐格索引绘制 → 4×4 放大 → selout」流程，三套几何与配色：

| 套 | 美术格（hull / turret） | scale | 炮口尖端 x（画布） | 识别特征 |
|---|---|---|---|---|
| `enemy` | 48×24 / 42×18 | 0.34 | 392（期望 391.3） | 深橄榄单楔形炮塔、短炮管、红条；比 player 暗 |
| `elite` | 78×44 / 60×30 | 0.25 | 452（期望 452.0） | 深蓝灰重装双管、厚侧裙、红环指挥塔 |
| `boss` | 78×40 / 62×28 | 0.27 | 464（期望 463.4） | 石墨黑超重、最厚侧裙、V 形推土铲、后部双导弹箱、黄黑警示条 |

- 输出：`out/<key>-{hull,turret,preview}.png`（512² RGBA，alpha 仅 0/255）与 `out/p2_contact_sheet.png`。
- 校验（`pixelize_tank.py <key> --check --json`）：三套均 `OK=true`、并集 13/14/14 色、无 issues；hull 长宽比 2.000 / 1.773 / 1.950，均在目标区间；炮口误差 +0.7 / 0.0 / +0.6 画布 px；四向旋转最小边距均 ≥100 px。
- 对比板：`out/p2_contact_sheet.png` 含四款同屏 1:1 比例、每套旧/新实际屏幕尺寸对照与量化规格。
- **未接线**：P2 资源未进 `assets/images/tanks/`、`js/entities.js` 的 `TANK_DEFS`、`js/config.js` 的 `skins`、预加载表或 `发布包/`（发布包只同步了本轮 2.5D 子弹修复）。等用户看图验收后再做 P4。

## 8. 下一步（pilot 已验收，2026-12-22）

- **已完成 P3（2026-12-22 晚）**：`build_skins.py` 把 `palettes.json` 里三套高级皮肤草案（futureTech / silverTank / lavaCore）与四涂装（red / yellow / blue / green，player 沙色 6 档 ramp 换色相、履带/金属/玻璃/识别色不变）落成同底盘贴图：`out/<key>-{hull,turret,preview}.png`（512²、16 色、alpha 0/255、与 player 同几何）；`make_p3_sheet.py` 拼出 `out/p3_contact_sheet.png`。**只写 `tools/tank-redraw/`，未接入游戏。**
  - 重跑：`python build_skins.py` → `python make_p3_sheet.py`（用自带 Python + Pillow/numpy；本机 PATH 上的 `python` 是 Store 占位符，要用绝对路径的 bundled python）。
  - 四涂装色相：红 4°/s×1.75/v×0.88；黄 43°/1.25/0.99；蓝 214°/1.10/0.93；绿 98°/1.05/0.88。
- **P2 已出候选稿（2026-12-22 深夜）**：见 §7，等用户验收。
- **仍未做 P4 接线**：`TANK_DEFS`、去 `hue-rotate`、`config.js skins`、预加载、旧生成器改调新脚本、`sync:release` 均尚未动。
- 若需改 pilot：改 `maps/*.txt` → `python pixelize_tank.py player` → 重新出对比板即可，一轮 < 1 分钟。
