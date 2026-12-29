# 钢铁征途 · 全图随机机关方案 A 交接（2026-12-29）

> **给下一个窗口的一句话：** 用户确认「按方案 A 做」——保留各环境自己的机关类型，只增加全图随机机关数量并随无尽层数递增；已完成并推送。运行期提交 `b9a392f`；本文档为对应交接。

## 0. 本次结论

| 项 | 状态 |
|---|---|
| 全图随机机关增量 | 完成：仅无尽模式，基础随机池不变，额外数量随层数递增 |
| 是否跨环境混入机关 | 否：仍只出当前环境的机关，方案 A 口径 |
| 单个机关数值 / 规则 | 未动 |
| 未来科技固定落点 / 供能依赖 | 未动 |
| 其他模式（普通 / 挑战 / 勇者 / 联机 / 爆破） | 未动：只有无尽叠加额外随机机关 |
| 3D / 发布包 / 坦克原图 | 未动；发布包仍未同步 |

## 1. 配置与公式

`js/rework-config.js` → `Rework.trapPlacement.randomTrapScaling`：

```js
randomTrapScaling: {
  enabled: true,
  baseExtra: 4,
  extraPerLayer: 2,
  maxExtra: 12
}
```

计算方式（`js/rework-traps.js` 的 `setupEnvironmentContent`）：

- `layer = Rules.getEndlessLayer(endlessLevel)`，第 1 层为 1，每 6 关进一层。
- `extraRandomTraps = min(maxExtra, baseExtra + extraPerLayer × (layer - 1))`。
- 额外名额按 `environmentTrapPools[environmentId]` 的顺序**轮转**分配，避免只堆某一种机关。
- 额外机关与原有随机机关使用同一套 `findFreeCell` 落点：整张 120×80 地图的可行走格、最小间距 92px，避开玩家出生点、敌人出生点、BOSS 场地和城堡净空。
- 额外机关仍使用 `createTrap` 正常创建，触发 / 冷却 / 伤害 / 供电 / 破坏判定完全沿用原规则。
- `game._randomTrapLayer` / `game._randomTrapExtra` 仅作为调试与测试断言字段。

额外数量：

| 无尽层数 | 第 1 层 | 第 2 层 | 第 3 层 | 第 4 层 | 第 5 层 | 第 6 层及以后 |
|---|---|---|---|---|---|---|
| 额外随机机关 | +4 | +6 | +8 | +10 | +12 | +12（封顶） |

## 2. 各环境实际数量

基础随机池（`environmentTrapPools`，未改）：

| 环境 | 基础随机池 | 第 1 层随机数 | 自然首次出现层 | 自然首次出现层随机数 | 该层第 1 关总机关（随机 + 基地 2 + 第二层 1） |
|---|---|---|---|---|---|
| `futureTech` | 8 | 12 | 第 1 层 | 12 | 15 |
| `ancientRuins` | 11 | 15 | 第 2 层 | 17 | 20 |
| `darkTunnel` | 5 | 9 | 第 3 层 | 13 | 16 |
| `forbiddenLab` | 7 | 11 | 第 4 层 | 17 | 20 |
| `cloudOcean` | 4 | 8 | 第 5 层 | 16 | 19 |
| `frostOutpost` | 6 | 10 | 第 6 层 | 18 | 21 |

> 同一环境的第 6 关会再增加 2 个第二层机关（固定机关从 3 个变为 5 个），因此第 6 关总数为「随机数 + 5」。测试中 `environmentOverride` 放在第 1 关时，六个环境都按第 1 层 +4 计算，总数为 `futureTech 15 / ancientRuins 18 / darkTunnel 12 / forbiddenLab 14 / cloudOcean 11 / frostOutpost 13`。

## 3. 代码改动

- `js/rework-config.js`：新增 `trapPlacement.randomTrapScaling`；未改 `environmentTrapPools` 的基础数量，未改任何 `traps` 数值。
- `js/rework-traps.js`：新增 `expandRandomTrapPool(pool, extra)`；`setupEnvironmentContent` 仅对无尽计算额外数量，并轮转扩容随机池。
- `js/boot.js` / `index.html`：`npm run stamp:versions` 重打版本戳。
- 测试同步：
  - `tests/siege-citadel.test.js`：方案 A 配置、第 1 层总数、各环境自然首次出现层总数、封顶层、额外机关全部在城堡净空外。
  - `tests/rework-traps.test.js`：第 1 层各环境机关类型数量。
  - `tests/rework-traps-browser-probe.js`：六环境第 1 关数量改为 `15 / 18 / 12 / 14 / 11 / 13`。
  - `tests/siege-citadel-browser-probe.js`：未来科技第 1 关 15、第 3 关 16。
  - `tests/rework-energy-fx-browser-probe.js`：未来科技开局 / 重置后 15 个机关。

## 4. 验证结果

- `npm test`：**53/53**（45.1s，无复跑）。
- `npm run test:3d`：**107/107**。
- `npm run check:contrast`：**129/129**。
- 浏览器探针全部 `passed=true`、`consoleErrors=[]`：
  - `siege-citadel-browser-probe` 桌面 1440×900 / 移动 390×844：第 1 关 15 机关、第 3 关 16 机关。
  - `rework-traps-browser-probe`：六环境第 1 关 `futureTech 15 / ancientRuins 18 / darkTunnel 12 / forbiddenLab 14 / cloudOcean 11 / frostOutpost 13`。
  - `rework-energy-fx-browser-probe`：通过。
  - `siege-citadel-live-probe`：通过，炮塔真实开火 2 发。
  - `endless-final-browser-probe`、`endless-rework-browser-probe`：通过。
- 说明：以上为无头 Chrome / 软件渲染与 Node 测试结果；难度与手感仍需用户实际试玩。

## 5. 提交与推送

- 运行期提交：`b9a392f` `feat(2d): 方案A 全图随机机关随无尽层数递增`。
- 文档提交：见 `git log`（本交接、主交接入口、docs/README、历史变更记录）。
- 已推送 `origin/main`；最终状态以 `git log origin/main -1` 为准。

## 6. 未做 / 注意

- 未做跨环境机关混入（方案 B）、未在城堡净空内随机（方案 C）。
- 未改任何单个机关的半径 / 血量 / 伤害 / 间隔 / 阶段表 / 供电判定。
- 未改未来科技固定落点 / 供能依赖、未改 3D、未同步发布包。
- 随机机关变多后难度会上升；如果实际试玩觉得过密或过稀，只需调整 `randomTrapScaling` 的 `baseExtra` / `extraPerLayer` / `maxExtra` 三个配置值，并同步测试中的期望数量即可。
- 旧截图（2026-12-28 夜班）仍展示美术，但机关数量为方案 A 之前；若要按新数量重拍，使用 `docs/art/README.md` §7 的命令即可。

## 7. 回退

- 运行期回退：`git revert b9a392f`，再 `npm run stamp:versions`。
- 或仅关闭增量：把 `Rework.trapPlacement.randomTrapScaling.enabled` 设为 `false`（测试期望数量需同步回退）。
- 不要回退六环境主题 / 21 类机关美术 / T1–T4 规则；不要拆开回退 `发布包/`（本轮未同步）。
