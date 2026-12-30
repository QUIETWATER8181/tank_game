# 《钢铁征途》2D 无尽重装 · T5 美术交付说明（2026-12-25）

> **⚠️ 2026-12-30 中午修订：用户否决 P1 预渲染画风。** 用户试玩后说「你怎么还把坦克画风给改了呢」——3D 代理模型风格不接受。**P1 已默认关闭**：默认永远走原版绘制（原画风）、不下载图集；只有 `?render=prerender` 才启用预渲染实验。**P0 保留**（默认 30° + 右上角 ▾ 四档视角菜单）。下面 12-29 的预渲染对照板仅作为实验记录，不代表当前默认画风。
>
> **✅ 2026-12-30 下午：用户选路线 A（原生 2.5D 手绘精灵），P1 基准 + P2 演练场 + 主游戏实机试点已出。** 见 [路线A 画风与投影基准](路线A-原生2.5D-画风与投影基准.md)；对照板 [42°](native25d-p1-e42-board.png) / [50°](native25d-p1-e50-board.png) / [60°](native25d-p1-e60-board.png) / [速览](native25d-p1-overview.png)；演练场截图 [42°](native25d-pilot-e42.png) / [50°](native25d-pilot-e50.png) / [60°](native25d-pilot-e60.png)；**主游戏实机试点** `index.html?render=native25d`（单打 → 普通模式；`&nativeDemo=1` 注入 1 炮台 + 1 机关；[实机 A/B 板](native25d-game-pilot-ab-board.png)、[实机截图](native25d-game-pilot-e50.png)、[演练模式截图](native25d-game-native-demo-e50.png)）。**默认仍 30° 原版画风、未铺量、未动发布包**；待用户选仰角并确认画风后扩到地面预渲染 / 无尽。
>
> **✅ 2026-12-29 深夜（二）：2.5D 压缩观感 P0 + P1 试点。** 默认俯仰 48° → **30°**，右上角 ▾ 可选 0 / 24 / 30 / 48 四档；未来科技环境的玩家 / 普通敌坦 / 固定炮台改用 `js/three/tank-model.mjs` 离线预渲染的 32 向 3/4 精灵（24 / 30 / 48 各一套相机图集，`k = sin(elevation)`），不再把俯视贴图压扁。对照板 [整场 before/after](prerender-3quarter-comparison-board.png)、[3× 近景](prerender-3quarter-closeup-board.png)、[线上默认页（原版画风，已恢复）](screenshots/prerender-online-default30-1440x900.png)；详见 [2.5D 压缩观感执行与验收](../../交接文档-2.5D压缩观感-执行与验收.md)。**P1 画风已被用户否决、默认关闭；P0 的 30° 仍待用户确认。**
>
> **✅ 2026-12-29 深夜：2.5D 比例与命中修复。** 坦克 / 炮台 / 遗骸改为「地面投影顶面 + 屏幕高度侧壁」，不再把纯俯视贴图反向拉成立牌；城堡结构拆成顶面 + 南立面，血条 / 标签不再压扁；炮台命中 23 → 40px 基座 + 炮管胶囊，坦克 / 12 类机关命中圈对齐可见足迹。对照板 [before/after](projection-hitbox-before-after-board.png)、[3× 近景](projection-hitbox-closeup-board.png)、[六环境总览](screenshots/projection-hitbox-after-six-environments-board.png)。详见 [2.5D 比例与命中修复交接](../../交接文档-2.5D比例与命中修复.md)。**仍待用户试玩验收；发布包未同步。**
>
> **✅ 2026-12-28 夜班：六环境攻城城堡与 21 类机关 M2.5 重绘已完成（运行期提交 `fd232da` → `fa55367`，收口 `6f62c32`，待用户验收美术）。** 以未来科技 M2.5 为样张，其余五环境全部走新城堡：`ancientRuins` 砂岩 / 青铜 / 日轮、`darkTunnel` 潮石 / 锈铁 / 矿灯、`forbiddenLab` 搪瓷 / 警戒带 / 收容、`cloudOcean` 天空甲板 / 黄铜 / 罗盘、`frostOutpost` 冰封钢板 / 积雪 / 暖灯；21 类 / 33 实例机关重绘到 M25 规格。六环境无尽均启用新城堡，旧单点基地仅保留给非无尽 / 回退。对照板 [siege-m25-six-environments-board.png](siege-m25-six-environments-board.png)；逐环境截图见 §7。**仍待用户看实机截图 / 试玩验收；M4 发布包未同步，3D 未动。**
>
> **⚠️ 基地样貌未通过用户验收：** 本页记录的「三轮精修」城墙围合基地仍被用户明确判为理解错误。新窗口请先读 [交接文档-基地样貌重做](../../交接文档-基地样貌重做.md)，不要继续按当前基地加码。
>
> **M0 计划 v1 → M1：** [关卡改造计划 v1](../关卡改造计划-v1.md) 与 [一页板 / 俯视结构草图](siege-plan-v1-board.png) 保留为确认口径；本页的三轮基地仍是被替换的旧实现，**一页板是计划图，不是运行期美术**。
>
> **M1 已接入 + 试玩反馈（2026-12-25）：** 未来科技无尽城堡已进主游戏，见 [M1 接入与验收](../攻城城堡-M1-接入与验收.md) 与 `screenshots/siege-m1-futureTech-initial-desktop-1440x900.png` / `screenshots/siege-m1-futureTech-mid-desktop-1440x900.png`。用户试玩反馈「阵地太小、敌人太密集；机关画得不好；有贴图 BUG」，处理计划见 [交接文档-攻城M1反馈与阵地放大](../../交接文档-攻城M1反馈与阵地放大.md)。本轮是 2.5D 白盒接入，M2 正式美术未做；其余五环境仍是旧基地。
>
> **M1 反馈轮完成（2026-12-27）：** 阵地放大（外框 1120×930 L 形、净空 1320×1020、落点重排、东南扩展院留空）+ M2 机关重画（未来科技 `proximityMine` / `highVoltageCapacitor` / `electromagneticField` / `droneStation` 四个 painter + 城堡已毁态 / 维修闪白）已实装全绿；放大后实机截图 `screenshots/siege-expand-futureTech-initial|mid-desktop-1440x900.png`，机关重画对照板 `traps-m2-redraw-board.html/.png` 与前后特写 / gallery `screenshots/traps-m2-before|after-*.png`。鬼影箱与白边框文字牌仍等用户原图。详见该交接文档 §9。
>
> **M2.5 美术精修（2026-12-28）：** 用户验收 M2 截图时反馈「**好廉价的炮台，好廉价的机关，好廉价的城墙**」，M2 白盒城墙 / 结构 / 炮台与细线机关被否。本轮重做：城墙 / 核心 / 供能塔 / 维修信标 / 绞盘 / 正门 / 爆破点（`js/siege-art.js`）、固定炮台（`js/battlefield.js`）、未来科技 6 类机关（`js/trap-art.js`），并把高机关纳入 2.5D 深度排序（`js/game.js`）；随后按用户追问修正炮台压墙 / 电磁场线圈柱穿己方炮塔（`js/battlefield.js` 锚点 + `js/trap-art.js` 视觉避让，规则未动）。对照板 `siege-m25-art-upgrade-board.html/.png`（§⑤ 为叠放修复对照），实机截图 `screenshots/siege-m25-futureTech-initial|mid-desktop-1440x900.png`、`screenshots/siege-m25-traps-closeup-desktop-1440x900.png`、`screenshots/siege-m25-futureTech-stage6-before|after-overlapfix-desktop-1440x900.png`。**仍待用户验收 M2.5；M3 / M4 压后。** 夜班长任务（六环境重绘）见 [交接文档-六环境场景重绘-夜班长任务](../../交接文档-六环境场景重绘-夜班长任务.md)。

本目录是交接文档 §7 的美术验收包。所有新美术均已接入运行期：新地图、墙体、地面、基地、钥匙、逃生通道、机关、兵种、环境变体、皮肤特效与 2.5D 小地图都会在真实 `index.html` 中绘制，不只是候选稿。

> **2026-12-25 一轮场景美术精修（保留记录）**：T5 首版之后，针对「地面 / 墙体仍像通用素材、环境只靠描边区分、基地和机关精度不足」做了一轮场景精修。新增 `js/scene-art.js` 与 `js/trap-art.js`，六环境改为独立地表 / 墙体 / 地标 / 基地 / 通道，27 种机关改为独立 2.5D painter。调研来源、许可边界、逐环境设计语言与完整验收见 [场景美术精修-调研与验收](场景美术精修-调研与验收.md)。本页下方保留 T5 首版验收结构；其中截图 / 对照板已刷新为二轮版，T5 旧图保存在 `before/`。
>
> **2026-12-25 二轮精修（保留记录）**：按用户追加要求，再精修障碍物墙砖与坦克材质，并把六环境基地升级为带外郭 / 前阶 / 侧塔 / 中央主塔的宏伟堡垒。新增 `js/tank-art.js`（原版 512 贴图不覆盖，首次绘制时生成增强缓存：轮廓倒角 / 金属受光 / 履带积尘 / 划痕 / 环境尘垢）与 `docs/art/second-refinement-board.html/.png`；旧一轮截图保存在 `before2/`。同批军械价格：炸弹 4500、迫击炮 5000，永久解锁（旧库存多余仍按 2608 / 2604 退款）。
>
> **2026-12-25 三轮精修（当前版本）**：基地改为**连续城墙围合的军事基地**：中央主堡 + 20 个独立建筑模块（4 角塔 / 5 段横向城墙 / 6 段侧墙 / 2 护盾塔 / 正门 / 兵营 / 反应堆），城墙内有铺装庭院与地纹，模块按 y 深度与坦克混排；外围布置 2 名常驻守军（不占基地自产上限）与 2 个环境防御机关。新增 `docs/art/fortress-compound-board.html/.png`，二轮单体基地截图保存在 `before3/`。

## 1. 对照板

- `native25d-p1-e42-board.png` / `native25d-p1-e50-board.png` / `native25d-p1-e60-board.png`：2026-12-30 路线 A P1——旧 2.5D 实机（pitch 48 / 40 / 30）vs 新原生 2.5D 样张（仰角 42° / 50° / 60°），含玩家坦克 2.5× 近景；`native25d-p1-overview.png` 为三仰角速览。样张台 `tools/native25d/style-lab.html`。
- `native25d-pilot-e42.png` / `native25d-pilot-e50.png` / `native25d-pilot-e60.png`：2026-12-30 路线 A P2 独立可玩演练场（`tools/native25d/pilot.html?e=42|50|60`）实机截图；真实移动 / 瞄准 / 开火 / 碰撞 / 深度排序，主游戏未接。
- `native25d-pilot-ab-board.png`：演练场同场景 A/B（仰角 50°）——左旧路径近似（顶视压扁 + 挤出，炮台为示意）vs 右原生 2.5D；按 `T` 可在演练场里实时切换。
- `native25d-game-pilot-ab-board.png`：主游戏实机试点 A/B（普通模式 futureTech，固定种子同一张图；左旧 2.5D pitch 40°，右 `?render=native25d` 仰角 50°），含玩家 / 敌坦近景。
- `native25d-game-pilot-e50.png` / `native25d-game-old-e50.png`：主游戏实机试点原始截图（旧 / 新）。
- `native25d-game-native-demo-e50.png`：主游戏实机演练模式（`?render=native25d&nativeDemo=1`）截图：出生点附近注入 1 座固定炮台 + 1 个高压电容箱，6 类试点资产同屏。
- `prerender-3quarter-comparison-board.png`：2026-12-30 中午修订版——旧默认 48°（压扁）/ **当前默认 30°（原版画风）** / `?render=prerender` 30° 预渲染实验（默认关闭）/ 2D 平铺，同一未来科技第 1 关场景。
- `prerender-3quarter-closeup-board.png`：同上的 3× 近景——旧 48° / 当前默认 30°（原版画风）/ 预渲染 30° 实验的玩家坦克与固定炮台。
- `scene-refinement-board.html` / `scene-refinement-board.png`：六环境 gate 的 T5 首版 → 精修 before / after 对照，标注每个环境的地面材料 / 墙体材料 / 专属地标。
- `siege-plan-v1-board.html` / `siege-plan-v1-board.png`：**M0 计划 v1** 的一页板：未来科技城堡俯视结构草图、60 秒流程、对象建议值与七项待确认规则；未接入运行期。
- `second-refinement-board.html` / `second-refinement-board.png`：一轮 → 二轮的障碍物 / 坦克 / 宏伟基地 before / after 对照。
- `fortress-compound-board.html` / `fortress-compound-board.png`：二轮单体宏伟基地 → 三轮「21 结构城墙围合军事基地 + 守军 / 机关」before / after 对照。
- `traps-refinement-board.html` / `traps-refinement-board.png`：代表机关四态 before / after，以及六环境全部 27 种机关的实机同屏。
- `traps-m2-redraw-board.html` / `traps-m2-redraw-board.png`：2026-12-27 M2 重画——未来科技 4 个优先机关（地雷 / 电容箱 / 电磁场 / 无人机站点）× 四态特写与 gallery 的重画前 / 后对照，附逐机关改法清单。
- `siege-m25-art-upgrade-board.html` / `siege-m25-art-upgrade-board.png`：2026-12-28 M2.5 美术精修对照——整场、城墙 / 正门 / 炮台 / 核心 / 供能塔 / 维修信标、机关四态、叠放修复（炮台压墙 / 线圈柱穿炮塔）的 before / after，附改动清单。
- `base-refinement-board.html` / `base-refinement-board.png`：未来科技基地 before / after、六环境基地独立建筑语言、钥匙与通道开启态。
- `map-old-vs-new.html` / `map-old-vs-new-board.png`：旧版地图（爆破契约 / 旧生成器）与精修后的无尽堡垒（未来科技）对照，并列出六环境缩略图。
- `units-traps-board.html` / `units-traps-board.png`：代表兵种（电弧精英、工程维修车、自爆无人车、基地 / 炮台）与代表机关（高压电容箱、毒气喷口）四态对照。
- `before/`：T5 首版截图备份，只用于 before / after 对照。
- `before2/`：一轮场景精修截图备份，只用于二轮 before / after 对照。
- `before3/`：二轮单体宏伟基地截图备份，只用于三轮 before / after 对照。
- `../field-skill-icons/redraw-board.svg`：6 个场地技能 × 普通态 / 前态，共 12 个 SVG 的对照板（见 §3）。

## 2. 新 2.5D 无尽地图

实现：`js/map.js` 的 `createEndless` 固定 `120×80` 堡垒骨架（`endless-fortress-v1`）；场景精修后由 `js/scene-art.js` 提供六环境独立 512 地表、128 墙砖、墙面浮雕 / 墙脚过渡、专属地标、BOSS 平台、基地、钥匙、逃生通道；`js/battlefield.js` 负责接入地面 chunk / 墙体缓存；`js/game.js` 保留规则侧绘制入口，`scene-art.js` 在运行期接管基地 / 钥匙 / 通道绘制。

| 环境 | 主题 | 桌面 1440×900 | 移动 390×844 |
|---|---|---|---|
| 未来科技 | 复合甲板 / 检修槽 / 电路 / 合金舱壁 | `screenshots/map-futureTech-gate-desktop-1440x900.png` | `screenshots/map-futureTech-gate-mobile-390x844.png` |
| 古老遗迹 | 错缝砂岩 / 缺口裂纹 / 日轮浮雕 | `screenshots/map-ancientRuins-gate-desktop-1440x900.png` | `screenshots/map-ancientRuins-gate-mobile-390x844.png` |
| 阴暗地道 | 潮湿块石 / 暗渠铁栅 / 水洼苔藓 | `screenshots/map-darkTunnel-gate-desktop-1440x900.png` | `screenshots/map-darkTunnel-gate-mobile-390x844.png` |
| 禁区密所 | 密封搪瓷地砖 / 警戒带 / 生物危害标 | `screenshots/map-forbiddenLab-gate-desktop-1440x900.png` | `screenshots/map-forbiddenLab-gate-mobile-390x844.png` |
| 云端海洋 | 错缝天甲板 / 黄铜压条 / 罗盘纹章 | `screenshots/map-cloudOcean-gate-desktop-1440x900.png` | `screenshots/map-cloudOcean-gate-mobile-390x844.png` |
| 寒霜前哨 | 冰封钢板 / 防滑格栅 / 雪堆冰裂 | `screenshots/map-frostOutpost-gate-desktop-1440x900.png` | `screenshots/map-frostOutpost-gate-mobile-390x844.png` |

补充截图：

- 六环境基地 / 兵种场景：`screenshots/map-<env>-base-desktop-1440x900.png`（`futureTech` 为基地 + 炮台 + 守卫 + 小兵 + 自爆车 + 维修车）。
- 普通关金色钥匙：`screenshots/map-futureTech-key-desktop-1440x900.png`（小地图仍不出现钥匙）。
- 通道开启态：`screenshots/map-futureTech-gate-open-desktop-1440x900.png`。
- 六环境机关全览（每环境 1 张）：`screenshots/traps-gallery-<env>-desktop-1440x900.png`。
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

`js/trap-art.js` 为 27 种机关各提供独立 painter：接地阴影、范围环、环境材质、状态变化（待机 / 预警 / 激活 / 破坏）、2.5D 厚度高光。地面类机关继续跟随地面压扁；电容 / 炮塔 / 雷云 / 冰锥 / 取暖炉等竖立结构走 `View.billboard()`。`js/rework-traps.js` 只保留规则与状态更新；`Game.prototype.drawTraps` 在 `scene-art.js` 之后由 `trap-art.js` 接管，旧绘制仍保留为模块未加载时的回退。
>
> **2026-12-28 M2.5：** 未来科技 6 类机关（`proximityMine` / `highVoltageCapacitor` / `electromagneticField` / `droneStation` / `electromagneticBarrier` / `magneticConveyor`）改为 M25 painter，整体放大、补金属 / 陶瓷 / 铜线圈 / 厚度 / 磨损；四态配色、预警环、破坏残骸保持。高机关由 `SceneArt.appendTrapDepthItems` 挂进 2.5D 深度队列，与坦克 / 城墙按 baseY 混排；贴地机关仍在预绘制阶段画。

27 种：`electromagneticField`、`electromagneticBarrier`、`highVoltageCapacitor`、`proximityMine`、`magneticConveyor`、`droneStation`、`fallingTile`、`poisonArrowWall`、`stonePendulum`、`rollingStone`、`sacredBrazier`、`sacrificeAltar`、`resurrectionAltar`、`sarcophagus`、`quicksand`、`spikeTrap`、`gasBarrel`、`poisonPool`、`acidDrip`、`gasVent`、`explosiveBarrel`、`thunderCloud`、`whirlpool`、`windZone`、`icePatch`、`icicle`、`heater`。

## 5. 兵种与环境变体

- 普通敌坦 / 普通精英 / BOSS / 固定炮台 / 无人机：沿用既有底盘、原版 `assets/images/tanks/` 资产不覆盖；新增 2.5D 受击闪白、死亡残骸 / 爆炸反馈。固定炮台由 `spawnEndlessBaseTurret` 明确生成，每基地 1 座。六环境基地升级为独立建筑剪影（未来科技指挥塔 / 遗迹金字塔 / 地道矿堡 / 实验室收容罐 / 云端穹顶 / 寒霜冰晶堆）；二轮再升级为带外郭 / 前阶 / 侧塔 / 中央主塔的宏伟堡垒，三轮再升级为由连续城墙围合的军事基地（中央主堡 + 4 角塔 / 5 横向城墙 / 6 侧墙 / 2 护盾塔 / 正门 / 兵营 / 反应堆，庭院铺装 + 外围 2 名常驻守军 + 2 个环境防御机关）；坦克由 `tank-art.js` 增加倒角 / 积尘 / 划痕 / 环境尘垢，墙砖增加点蚀 / 崩边 / 倒角 / 四角铆钉。
- 12 个环境精英：通用精英底盘 + 环境色滤镜 + 双肩识别件 + 环境核心 + 专属附件（电弧线圈、过载散热口、毒罐、石甲、暗影披风、瓦斯罐、毒液罐、酸罐、引雷天线、风翼、霜甲、冰晶冠）。
- 6 个环境 BOSS：通用 BOSS 底盘 + 王冠 / 双肩 + 环境专属轮廓；技能为 1 专属 + 2 通用技能。
- 2 个新兵种独立剪影：自爆无人车（红橙低矮尖刺 + 炸药桶 + 警示灯）、工程维修车（绿色十字 + 吊臂 / 扳手 + 琥珀信号灯）。
- 皮肤特效：熔岩灼烧火苗 / 陨石落点圈与坠落体、未来科技电磁盾电弧环 / 连锁闪电折线；全部走 billboard 或地面投影，2.5D 兼容。
- 固定炮台（2026-12-28 M2.5）：`battlefield.js` 的 `paintTurretBase` / `paintTurretGun` 重画为冷钢重型炮台（楔形装甲 / 青色能量导管 / 观瞄镜 / 烟幕发射器 / 热护套炮管 / 炮口制退器）；未来科技不再套 170° 色相旋转。炮口位置 / 炮台半径 / 数值口径不变。

## 6. 复现

```powershell
# 示例：未来科技 BOSS 关通道场景（桌面）
node tools/pseudo3d/shoot.js --page=index.html --query="leaderboard=mock&artEnv=futureTech&artLevel=6&artScene=gate" --afterFile=tests/art-shot-after.js --afterWait=1000 --debugPort=9444 --port=8123 --out=docs/art/screenshots/map-futureTech-gate-desktop-1440x900.png

# 示例：六环境机关全览（环境名替换 artEnv；level 需匹配环境周期）
node tools/pseudo3d/shoot.js --page=index.html --query="leaderboard=mock&artEnv=ancientRuins&artLevel=12&artScene=traps-gallery" --afterFile=tests/art-shot-after.js --afterWait=1100 --debugPort=9444 --port=8123 --out=docs/art/screenshots/traps-gallery-ancientRuins-desktop-1440x900.png

# 示例：代表机关四态
node tools/pseudo3d/shoot.js --page=index.html --query="leaderboard=mock&artEnv=futureTech&artLevel=1&artScene=traps" --afterFile=tests/art-shot-after.js --afterWait=1000 --debugPort=9444 --port=8123 --out=docs/art/screenshots/traps-four-states-desktop-1440x900.png

# 对照板 PNG
node tools/pseudo3d/shoot.js --page=docs/art/fortress-compound-board.html --debugPort=9444 --port=8123 --wait=1300 --width=1600 --height=1240 --out=docs/art/fortress-compound-board.png
node tools/pseudo3d/shoot.js --page=docs/art/second-refinement-board.html --debugPort=9444 --port=8123 --wait=1300 --width=1600 --height=1240 --out=docs/art/second-refinement-board.png
node tools/pseudo3d/shoot.js --page=docs/art/scene-refinement-board.html --debugPort=9444 --port=8123 --wait=1300 --width=1600 --height=1240 --out=docs/art/scene-refinement-board.png
node tools/pseudo3d/shoot.js --page=docs/art/traps-refinement-board.html --debugPort=9444 --port=8123 --wait=1300 --width=1600 --height=1460 --out=docs/art/traps-refinement-board.png
node tools/pseudo3d/shoot.js --page=docs/art/base-refinement-board.html --debugPort=9444 --port=8123 --wait=1300 --width=1600 --height=2010 --out=docs/art/base-refinement-board.png
node tools/pseudo3d/shoot.js --page=docs/art/map-old-vs-new.html --debugPort=9444 --port=8123 --wait=1500 --width=1600 --height=1400 --out=docs/art/map-old-vs-new-board.png
node tools/pseudo3d/shoot.js --page=docs/art/units-traps-board.html --debugPort=9444 --port=8123 --wait=1500 --width=1600 --height=850 --out=docs/art/units-traps-board.png

# 2026-12-28 M2.5 实机截图与对照板
node tools/pseudo3d/shoot.js --page=index.html --raw=1 --width=1440 --height=900 --wait=1400 --evalFile=tests/siege-citadel-shot-initial.js --out=docs/art/screenshots/siege-m25-futureTech-initial-desktop-1440x900.png
node tools/pseudo3d/shoot.js --page=index.html --raw=1 --width=1440 --height=900 --wait=1400 --evalFile=tests/siege-citadel-shot-mid.js --out=docs/art/screenshots/siege-m25-futureTech-mid-desktop-1440x900.png
node tools/pseudo3d/shoot.js --page=index.html --raw=1 --width=1440 --height=900 --wait=1400 --evalFile=tests/art-shot-siege-traps.js --out=docs/art/screenshots/siege-m25-traps-closeup-desktop-1440x900.png
node tools/pseudo3d/shoot.js --page=index.html --raw=1 --width=1440 --height=900 --wait=1400 --evalFile=tests/siege-citadel-shot-stage6.js --out=docs/art/screenshots/siege-m25-futureTech-stage6-after-overlapfix-desktop-1440x900.png
node tools/pseudo3d/shoot.js --page=docs/art/siege-m25-art-upgrade-board.html --wait=1300 --width=1600 --height=3500 --out=docs/art/siege-m25-art-upgrade-board.png
```

所有截图均来自真实 `index.html` 的 2.5D 画面；`tests/art-shot-after.js` 只用于切换环境 / 摆放展示位置，不修改任何数值规则。

## 7. 2026-12-28 夜班 · 六环境攻城城堡与 21 类机关 M2.5

### 7.1 对照板与逐环境证据

- 总对照板：[siege-m25-six-environments-board.png](siege-m25-six-environments-board.png) / [.html](siege-m25-six-environments-board.html)（六环境旧基地 → 新城堡、六环境机关四态、落点与口径）。
- 每环境实机图（1440×900）：
  - 初始：`screenshots/siege-m25-six-<env>-initial-desktop-1440x900.png`
  - 中盘：`screenshots/siege-m25-six-<env>-mid-desktop-1440x900.png`
  - 第 6 关：`screenshots/siege-m25-six-<env>-stage6-desktop-1440x900.png`
  - 机关四态特写：`screenshots/siege-m25-six-<env>-traps-closeup-desktop-1440x900.png`
- `<env>` 取 `futureTech` / `ancientRuins` / `darkTunnel` / `forbiddenLab` / `cloudOcean` / `frostOutpost`。
- 说明：古老遗迹 9 类机关在特写中排成「3 个类型组 × 每组 4 态」，每组 4 列列序仍为待机 → 预警 → 激活 → 破坏。

### 7.2 复现命令

```powershell
# 六环境初始 / 中盘 / 第 6 关 / 机关四态（环境名替换 artEnv）
node tools/pseudo3d/shoot.js --page=index.html --raw=1 --width=1440 --height=900 --wait=1400 --query="artEnv=ancientRuins" --evalFile=tests/siege-citadel-shot-initial.js --out=docs/art/screenshots/siege-m25-six-ancientRuins-initial-desktop-1440x900.png
node tools/pseudo3d/shoot.js --page=index.html --raw=1 --width=1440 --height=900 --wait=1400 --query="artEnv=ancientRuins" --evalFile=tests/siege-citadel-shot-mid.js --out=docs/art/screenshots/siege-m25-six-ancientRuins-mid-desktop-1440x900.png
node tools/pseudo3d/shoot.js --page=index.html --raw=1 --width=1440 --height=900 --wait=1400 --query="artEnv=ancientRuins" --evalFile=tests/siege-citadel-shot-stage6.js --out=docs/art/screenshots/siege-m25-six-ancientRuins-stage6-desktop-1440x900.png
node tools/pseudo3d/shoot.js --page=index.html --raw=1 --width=1440 --height=900 --wait=1400 --query="artEnv=ancientRuins" --evalFile=tests/art-shot-siege-traps.js --out=docs/art/screenshots/siege-m25-six-ancientRuins-traps-closeup-desktop-1440x900.png

# 六环境总对照板
node tools/pseudo3d/shoot.js --page=docs/art/siege-m25-six-environments-board.html --wait=1300 --width=1600 --height=4600 --out=docs/art/siege-m25-six-environments-board.png
```

### 7.3 实现口径

- `js/siege-art.js`：`THEMES` 注册五套材质；`makeSprite` 缓存键统一带环境 ID；`renderArt` / 庭院缓存走 `themedKey`；`prewarm(environmentId)` 预热墙 / 结构 / 庭院 / 炮台；`withTheme` 只影响绘制光色。
- `js/battlefield.js`：`getTurretSprites(environmentId)` 按环境缓存 512×512 炮台基座 / 炮塔贴图；非未来科技不再叠旧 `hue-rotate`；`anchorY` / 炮口 / 半径常量未改。
- `js/trap-art-m25.js`：21 类机关 painter 注册到 `SceneArt.trapPainters`；只改绘制，不改规则 / 数值。
- `js/trap-art.js`：`DEPTH_TRAP_TYPES` 增加立式 / 高机关（地刺、毒箭墙、摆锤、火盆、祭坛、石棺、瓦斯桶、酸液滴管、爆炸桶、雷云、冰锥、暖炉）。
- `js/rework-config.js` / `js/rework-traps.js`：六环境启用；逐环境 stage1/3/5 排程；`baseDefenseSitesByEnv` / `secondLayerSitesByEnv` 只对非未来科技生效。
