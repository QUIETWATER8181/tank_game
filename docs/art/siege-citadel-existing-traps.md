# 基地机关必须接回既有场景陷阱（2026-12-25 提醒）

> 用户提醒：「注意之前写的各种场景的机关陷阱。」
> 结论：**v0.2 灰盒里的「喷火机关」只是占位，不是既有 27 个场景机关之一；正式接入时不能另起一套通用机关，必须复用 `rework-config.js` / `rework-traps.js` / `trap-art.js` 的既有陷阱。**
> 本文件把现有配置与基地防线的接法对清楚，供正式接入使用。

## 现在代码里已经有的基地防御机关

`js/rework-config.js` → `enemyBase.baseDefenseTraps` 已经按环境配好；`js/rework-traps.js` 的 `setupEnvironmentContent` 把它们作为 `baseDefense=true` 的机关生成，进入同一个 `traps` 数组参与更新 / 受击 / 绘制。

| 环境 | 现有基地防御机关（×2） | 现有机制（来自 `traps` 定义） |
|---|---|---|
| 未来科技 futureTech | 感应地雷 `proximityMine` | 40 HP，可打掉；踩入 70 半径触发，0.8 秒预警，100 半径爆炸 30 伤害 |
| 古老遗迹 ancientRuins | 陷落地砖 `fallingTile` | 踩入 0.6 秒后塌陷，20% 最大生命伤害，减速 0.6 倍 2 秒，8 秒后恢复 |
| 阴暗地道 darkTunnel | 地刺 `spikeTrap` | 4 秒循环；0.5 秒预警、0.7 秒激活，20% 最大生命伤害 |
| 禁区密所 forbiddenLab | 酸液滴落 `acidDrip` | 3.5 秒循环，0.8 秒落点预警，45 半径 15% 最大生命伤害 |
| 云端海洋 cloudOcean | 漩涡 `whirlpool` | 100 半径，55 拉速，0.75 倍减速 |
| 寒霜前哨 frostOutpost | 冰面 `icePatch` | 90 半径，打滑 / 转向减速 0.4 倍 |

**正式接入时，这 6 种 ×2 是城堡第一层环境机关的默认起点**：放进城门、内院入口、供能塔旁、核心前，不再另造「通用喷火机关」。

## 现有 27 个环境机关全表（可作为第二层机关池）

### 未来科技（6）
`electromagneticField` 电磁场、`electromagneticBarrier` 电磁栏杆、`highVoltageCapacitor` 高压电容箱、`proximityMine` 感应地雷、`magneticConveyor` 磁力传送带、`droneStation` 无人机站点。

### 古老遗迹（9）
`fallingTile` 陷落地砖、`poisonArrowWall` 毒箭墙、`stonePendulum` 石摆锤、`rollingStone` 滚石机关、`sacredBrazier` 圣火盆、`sacrificeAltar` 献祭祭坛、`resurrectionAltar` 复活祭坛、`sarcophagus` 石棺、`quicksand` 流沙坑。

### 阴暗地道（2）
`spikeTrap` 地刺、`gasBarrel` 瓦斯桶。

### 禁区密所（4）
`poisonPool` 毒液池、`acidDrip` 酸液滴落、`gasVent` 毒气喷口、`explosiveBarrel` 化学爆炸桶。

### 云端海洋（3）
`thunderCloud` 雷云、`whirlpool` 漩涡、`windZone` 狂风带。

### 寒霜前哨（3）
`icePatch` 冰面、`icicle` 落冰、`heater` 取暖器。

> 合计 6 + 9 + 2 + 4 + 3 + 3 = 27 种。`heater` 会保护范围内的敌人 / 陷阱不受寒冬影响，正式版可以作为「必须优先拔掉的寒霜防线节点」，不能当成玩家福利。

## 接入原则

1. **数值与行为不复制一份**：直接读 `ReworkConfig.traps[type]`，复用 `updateTrapInstance` 的机关逻辑与 `trap-art.js` 的 painter。
2. **机关位置从随机池改为城堡位置**：`baseDefense=true` 的陷阱按城门 / 侧墙 / 内院 / 核心的坐标放；全图随机机关池的配额不变。
3. **每环境先保留它自己的 2 个基地防御机关，再谈加第二层**：不要六个环境共用同一个新机关。
4. **v0.2 的喷火机关是灰盒占位**：正式版用未来科技的既有机关替换（优先 `electromagneticField` / `proximityMine` / `highVoltageCapacitor` / `droneStation`）。维修信标 / 警报增援是新增的城堡机制，可以与既有陷阱共存，但不能盖过既有 27 机关。
5. **难度主要来自机制联动**：例如未来科技用电磁栏杆 + 感应地雷 + 电容箱；古老遗迹用陷落地砖 + 毒箭墙 + 石摆锤；不是把同一种机关换成更大数字。

## 建议的城堡机关落点

- 城外 / 城门：感应地雷、电磁栏杆、陷落地砖、毒箭墙、地刺、酸液滴落。
- 内院：高压电容箱、无人机站点、石摆锤、滚石、毒气喷口、雷云、落冰。
- 核心前：电磁场、复活祭坛 / 石棺、漩涡、冰面、取暖器（寒霜防线节点）。
- 这些落点需要配合正式接入时的碰撞、目标与阶段状态再细化；本文件先锁定「用哪些机关、来自哪里」。
