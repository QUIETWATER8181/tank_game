# 《钢铁征途》2D 无尽重装 · T5 美术交付说明（2026-12-25）

本目录是交接文档 §7 的美术验收包。所有新美术均已接入运行期：新地图、墙体、地面、基地、钥匙、逃生通道、机关、兵种、环境变体、皮肤特效与 2.5D 小地图都会在真实 `index.html` 中绘制，不只是候选稿。

## 1. 对照板

- `map-old-vs-new.html` / `map-old-vs-new-board.png`：旧版地图（爆破契约 / 旧生成器）与新版无尽堡垒（未来科技）对照，并列出六环境皮肤缩略图。
- `units-traps-board.html` / `units-traps-board.png`：代表兵种（电弧精英、工程维修车、自爆无人车、基地 / 炮台）与代表机关（高压电容箱、毒气喷口）四态对照。
- `../field-skill-icons/redraw-board.svg`：6 个场地技能 × 普通态 / 前态，共 12 个 SVG 的对照板（见 §3）。

## 2. 新 2.5D 无尽地图

实现：`js/map.js` 的 `createEndless` 固定 `120×80` 堡垒骨架（`endless-fortress-v1`）；`js/battlefield.js` 新增六环境地面纹样与墙体识别件；`js/game.js` 新增基地、钥匙、逃生通道、小地图、环境技能与特效绘制。

| 环境 | 主题 | 桌面 1440×900 | 移动 390×844 |
|---|---|---|---|
| 未来科技 | 青蓝电路地纹 / 顶面线路 | `screenshots/map-futureTech-gate-desktop-1440x900.png` | `screenshots/map-futureTech-gate-mobile-390x844.png` |
| 古老遗迹 | 金褐砂岩 / 裂纹与日轮 | `screenshots/map-ancientRuins-gate-desktop-1440x900.png` | `screenshots/map-ancientRuins-gate-mobile-390x844.png` |
| 阴暗地道 | 墨绿潮湿 / 轨枕水洼 | `screenshots/map-darkTunnel-gate-desktop-1440x900.png` | `screenshots/map-darkTunnel-gate-mobile-390x844.png` |
| 禁区密所 | 警戒斜纹 / 荧光绿 | `screenshots/map-forbiddenLab-gate-desktop-1440x900.png` | `screenshots/map-forbiddenLab-gate-mobile-390x844.png` |
| 云端海洋 | 天蓝云浪 / 浮空甲板 | `screenshots/map-cloudOcean-gate-desktop-1440x900.png` | `screenshots/map-cloudOcean-gate-mobile-390x844.png` |
| 寒霜前哨 | 霜白冰裂 / 冻土 | `screenshots/map-frostOutpost-gate-desktop-1440x900.png` | `screenshots/map-frostOutpost-gate-mobile-390x844.png` |

补充截图：

- 六环境基地 / 兵种场景：`screenshots/map-<env>-base-desktop-1440x900.png`（`futureTech` 为基地 + 炮台 + 守卫 + 小兵 + 自爆车 + 维修车）。
- 普通关金色钥匙：`screenshots/map-futureTech-key-desktop-1440x900.png`（小地图仍不出现钥匙）。
- 旧地图对照：`screenshots/map-old-blast-desktop-1440x900.png`。
- 兵种 showcase：`screenshots/units-showcase-desktop-1440x900.png`。
- 代表机关四态：`screenshots/traps-four-states-desktop-1440x900.png`。

地图要素：地面 / 墙体 / 装饰 / 遗骸（环境色滤镜） / 基地 / 钥匙 / 逃生通道均为 2.5D；小地图为独立 `160×110` DOM canvas，固定右下角，窄屏不压 HUD / 不挡方向键。

## 3. 场地技能图标

`field-skill-icons/` 的 12 个既有文件名保持不变：

- `mechanical-ascension.svg` / `mechanical-ascension-front.svg`
- `undying-totem.svg` / `undying-totem-front.svg`
- `trump-card.svg` / `trump-card-front.svg`
- `voodoo-bullet.svg` / `voodoo-bullet-front.svg`
- `paradise-made.svg` / `paradise-made-front.svg`
- `bitter-winter.svg` / `bitter-winter-front.svg`

全部重绘为 2.5D 斜俯视 + 高细节像素 / 手绘混合；普通态与前态有明确构图 / 能量层级区别。文件名与 `Config.fieldSkills` 引用保持不变。对照板：`field-skill-icons/redraw-board.svg`（1200×720，同目录相对 href 加载 12 个缩略图），本目录另有浏览器渲染版 `field-skill-icons-redraw-board.png`。

## 4. 27 种场景机关

`js/rework-traps.js` 的 `drawTrap25DDetails` 为全部 27 种机关统一补：接地阴影、2.5D 厚度高光、环境色、立牌结构（高度件）、四态提示（待机 / 预警 / 激活 / 破坏）。地面类机关继续跟随地面压扁；塔 / 电容 / 线圈 / 云等竖立结构走 `View.billboard()`。

27 种：`electromagneticField`、`electromagneticBarrier`、`highVoltageCapacitor`、`proximityMine`、`magneticConveyor`、`droneStation`、`fallingTile`、`poisonArrowWall`、`stonePendulum`、`rollingStone`、`sacredBrazier`、`sacrificeAltar`、`resurrectionAltar`、`sarcophagus`、`quicksand`、`spikeTrap`、`gasBarrel`、`poisonPool`、`acidDrip`、`gasVent`、`explosiveBarrel`、`thunderCloud`、`whirlpool`、`windZone`、`icePatch`、`icicle`、`heater`。

## 5. 兵种与环境变体

- 普通敌坦 / 普通精英 / BOSS / 固定炮台 / 无人机：沿用既有底盘、原版 `assets/images/tanks/` 资产不覆盖；新增 2.5D 受击闪白、死亡残骸 / 爆炸反馈。固定炮台由 `spawnEndlessBaseTurret` 明确生成，每基地 1 座。
- 12 个环境精英：通用精英底盘 + 环境色滤镜 + 双肩识别件 + 环境核心 + 专属附件（电弧线圈、过载散热口、毒罐、石甲、暗影披风、瓦斯罐、毒液罐、酸罐、引雷天线、风翼、霜甲、冰晶冠）。
- 6 个环境 BOSS：通用 BOSS 底盘 + 王冠 / 双肩 + 环境专属轮廓；技能为 1 专属 + 2 通用技能。
- 2 个新兵种独立剪影：自爆无人车（红橙低矮尖刺 + 炸药桶 + 警示灯）、工程维修车（绿色十字 + 吊臂 / 扳手 + 琥珀信号灯）。
- 皮肤特效：熔岩灼烧火苗 / 陨石落点圈与坠落体、未来科技电磁盾电弧环 / 连锁闪电折线；全部走 billboard 或地面投影，2.5D 兼容。

## 6. 复现

```powershell
# 示例：未来科技 BOSS 关通道场景（桌面）
node tools/pseudo3d/shoot.js --page=index.html --query="leaderboard=mock&artEnv=futureTech&artLevel=6&artScene=gate" --afterFile=tests/art-shot-after.js --afterWait=1000 --debugPort=9444 --port=8123 --out=docs/art/screenshots/map-futureTech-gate-desktop-1440x900.png

# 示例：代表机关四态
node tools/pseudo3d/shoot.js --page=index.html --query="leaderboard=mock&artEnv=futureTech&artLevel=1&artScene=traps" --afterFile=tests/art-shot-after.js --afterWait=1000 --debugPort=9444 --port=8123 --out=docs/art/screenshots/traps-four-states-desktop-1440x900.png

# 对照板 PNG
node tools/pseudo3d/shoot.js --page=docs/art/map-old-vs-new.html --debugPort=9444 --port=8123 --wait=1500 --width=1600 --height=1400 --out=docs/art/map-old-vs-new-board.png
node tools/pseudo3d/shoot.js --page=docs/art/units-traps-board.html --debugPort=9444 --port=8123 --wait=1500 --width=1600 --height=850 --out=docs/art/units-traps-board.png
```

所有截图均来自真实 `index.html` 的 2.5D 画面；`tests/art-shot-after.js` 只用于切换环境 / 摆放展示位置，不修改任何数值规则。
