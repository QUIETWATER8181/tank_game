# 调研 · Small Magic 原版（魔法游戏）

> 调研对象：`C:\杂七杂八的素材\small-magic`（git.patch.gg/blendi/small-magic，本地完整源码 + dist）。
> 背景：奶龙大战文件夹里已有一份接入计划（`第一人称奶龙大战/docs/学习SmallMagic.md`），本文是**对原版的一手调研**：
> 它到底是什么、破坏系统怎么做的、许可边界、以及钢铁征途已经搬了什么、还剩什么可搬。
> 结论先行：**它的世界是代码画的，破坏是「真砌出来 + 焊缝载荷反推强度」；许可只放开了两个目录；
> 钢铁征途已搬它的视觉宪法与表现层破坏，真物理（three-avbd）留作可选 Phase 2。**

## 1. 它是什么

- **两种玩法**（README 原话 "Staff magic in a painted meadow, in two ways"）：
  - **决斗（duel）**：一个法师对一个，Patch 房间联机或打游戏自己生成的对手；ward + dash + 五种法术
    （Vermilion / Zeus's Spear / Gaze / Cleave / Constellation），三局两胜。
  - **沙盒（sandbox）**：单人十一种法术——火弹到龙卷风、黑洞、时间停止与倒流、Cleave（画一条线切一切）、
    Gather（把草场吸成球砸下）、Zenith（把人带上天扔出去）、Gaze（眼睛把下方东西吸进去）、
    Zeus's Spear（雷矛落地引天火）等；**村庄的建筑和树真的会散架**，爆炸留弹坑、Cleave 留沟壑、
    北山山顶会被整块削走（带着草皮滑下、碎成可爬可再切的块）；R 一键复原。
- **世界全是代码画的**：仓库里没有模型和贴图（除少数录制资产）。法师、Hyperion 的动作、73 条 Sonniss
  录音**都不在仓库里**（Mixamo / Sonniss 许可不允许转手）——缺法师时页面退化为纯沙盒。
- **联机**：房间走 Patch 平台（`src/net.js`）；本地标题页只给练习与沙盒。
- **画质**：`src/quality.js` 四档 high/medium/low/lowest（旋钮：渲染比例、MSAA、树叶数与尺寸、阴影贴图
  与重做频率、草数与草宽、boss 战是否带建筑）；auto 档在加载头几秒**从 high 开始测帧逐步降档并记住**；
  `?q=low` / `?qv=leaves:0.5,shadow:2048` 可强制与单点覆盖。

## 2. 破坏系统（一手源码）

四个文件构成全部手感与规则，许可均为 **MIT**（Patch 的 destruction block + Steven Bobyn 的 three-avbd）：

| 文件 | 职责 | 关键事实 |
| --- | --- | --- |
| `src/physics/materials.ts` | 材料表 + 焊缝规则表 | 10 种材料（密度 t/m³、摩擦、音色、硬度、尘色、worth）；12 种焊缝（`margin/floor/pull/yieldMargin/bend`）：脆性（砂浆/油灰/钉：拉压弯都断）与塑性（木/钢：先弯后断）；`weldKind()` 按两侧材料推焊缝；注释写明「tuned in Timberfall's lab」，floor 约为 Timberfall 的 3 倍 |
| `src/physics/builder.ts` | 用盒子搭建筑 + `autoWeld()` | 石头按皮数错缝、木梁分段——**建筑是真砌出来的，不是运行时切的网格** |
| `src/physics/structure.ts` | 生命周期 settle → arm → cut → keep/recall | 全部焊缝初始不可断 → 重力渐入（RAMP 30 步）→ 沉降 90 步 → 在第 60/75/90 步读每条焊缝实际载荷取最大 → 强度 = `max(floor, margin × 载荷)`；**在求解器自己的关节记录上武装**（`three-avbd/advanced` 的 fracture/yield/bend 字段）；DT 1/60、ITERATIONS 12（10 次迭代时 70 层自由烟囱会抖到焊缝自己断） |
| `src/blast.js` | 爆炸法术本体 | 蓄力 2.8 s：天空叠符文圈、天变暗红、光被吸向一点、草向爆点倾；放开后火花穿圈落下；落点瞬间**世界变成黑白墨色、时间几乎停住**；随后体积火球（白→ climbing → 压平 → 边缘卷底 → 结壳带裂缝火 → 烟）；地面环把草压平、剥光树、掀翻建筑； ground 烧秃、边缘留火 |

补充语义（来自奶龙调研 §1/§2，出处是 Patch 许可的 `ruin.js`/博客，**只读不抄**）：

- blast 唤醒半径 +3 m；推力公式 `power × 12 × f^1.5`；f > 0.42 处切线；30% 砌体焊缝断裂时出尘。
  推力之所以这么大：「墙底下的石头被上面的重量压住，低于 10 m/s 它挪不出一个手掌宽」。
- Cleave 切的是**焊缝**不是刚体：被平面穿过的盒子仍是一个完整刚体，靠 shader `discard` 丢平面另一侧、
  再补一个平切面画出来——「看起来被切开」但物理不分裂。
- **union-find 分组 + 冻结**：靠仍连着的焊缝把碎片并成「公司」；没被碰到的整组设成 fixed body 并记住焊缝
  载荷，被法术碰到**整组唤醒**（半栋楼醒着会让另一半悬空）。实测 4105 件全活 4.5 ms/帧，只活一栋 1.7 ms/帧。
- 奶龙那边 Phase 1 离线实测（RTX 5060）：127 件碎块 / 258 条焊缝，一次爆炸断 116 条，**228 fps、
  物理 0.07–0.09 ms/帧**；无 WebGPU 时显示提示不崩。

## 3. 视觉宪法（一手源码 `src/air.js`）

开头注释就是它的视觉纲领：太阳暖、天光蓝，**照不到的地方偏冷、绝不发灰**；空气厚而蓝，**越远越淡越蓝**，
大地分层。落到 uniform 上：

| uniform | 值 | 含义 |
| --- | --- | --- |
| `SUN` | `(-0.5, 0.56, -0.66).normalize()` | 太阳方向（全局唯一） |
| `uSunCol` | `#fff0d2 × 1.22` | 暖太阳 |
| `uSkyCol` | `#7c92ff × 0.72` | 蓝天光 |
| `uHaze` / `uHazeSun` | `#8fbdf6` / `#e9e2d2` | 空气 haze（顺光/逆光两色） |
| `uAirK` | 0.0044 | 空气系数 |

地面靠三张贴在同一 square 上的图被一切知晓：`tHeight`（高度）、`tKind`（裸土/岸/花密/草好）、
`tState`（**魔法写进去的状态**：烧焦/冻结/正在烧/ Overgrown）；树另有一张 `tTrees`。
另有一个全局时钟 `uNow`——一切运动是它的函数，**可以被放慢、停住、倒流**（时间法术的实现基础）；
四个 lamp uniform 给自发光物体当光源。

## 4. 许可边界（`LICENCE-NOTES.md` 原文摘要）

| 内容 | 许可 | 能不能进钢铁征途 |
| --- | --- | --- |
| `src/physics/`（builder/materials/structure） | **MIT**（Patch destruction block） | ✅ 可以，保留版权 |
| `vendor/three-avbd` | **MIT**（Steven Bobyn，改了一个 kernel） | ✅ 可以，保留 LICENSE + THIRD_PARTY_NOTICES |
| 游戏其余 `src/*.js`、`index.html`、`tools/` | **Patch licence** | ❌ 只读不抄（ruin.js / cleave.js / spells.js 语义自己重写） |
| ≤ 2.2.1 版本 | MIT | ⚠️ 理论可搬，但旧且博客建议重写 |
| 法师 / boss 动作 / Sonniss 录音 | Mixamo / Sonniss | ❌ 不在仓库也不许转手 |
| 音乐 CC BY / 脚步声 CC0 | 各自许可 | 可用但需署名 |

## 5. 钢铁征途已搬 / 未搬

**已搬（2026-12-13，提交 `9689394`）**：

1. 视觉宪法三条 → 天球渐变色带重调 + **雾色 = 地平线带色**（`ENVIRONMENTS.level.fog[0] = #9db4bb`，
   near/far 60/420 做强空气透视）。见 [3D战斗与关卡](3D战斗与关卡.md) §1.2。
2. 「破坏 = 纯表现层」硬约束 → 掩体被打烂时的**池化弹道碎片**（24 槽位、每次 ≤10 块、1.5 s 淡出、
   不参与判定/胜负/同步、池耗尽静默降级）。见同文档 §1.4。

**未搬（留给 Phase 2/3，做之前先拍板）**：

| 项 | 前置条件 | 风险 |
| --- | --- | --- |
| 真碎片物理（three-avbd + MIT destruction block） | WebGPU device 模式 + `three-webgpu-shim.js`；渲染仍走 WebGLRenderer、每帧读回位姿写 InstancedMesh | 我们是浏览器坦克游戏 + 350 绘制预算；无 WebGPU 机器比例高 → 降级路径是硬性要求 |
| blast 完整语义（唤醒 +3 m、`power × 12 × f^1.5`、f>0.42 切线、30% 断缝出尘） | 上一条 + 自己重写（Patch 许可代码不能抄） | 手感调参要靠沙盒式 lab 页先验证 |
| 画质自动降档（quality.js 思路） | 现有画质档只有静态三档（低/均衡/高） | 首屏测帧降档会和探针的固定条件冲突，需要 `?q=` 式覆盖保探针稳定 |
| 冻结分组（keep/recall） | 上一条 | 「一开始就上」，别等卡了再补 |

**明确不学**：它的联机（Patch 房间，我们不需要降级路径）、手势识别（不相关）、全屏闪白/镜头扭曲
（沙盒爽点，竞技可读性吃掉信息——它的调研文档自己也这么写）。

## 6. 怎么自己跑起来看

```powershell
cd C:\杂七杂八的素材\small-magic
npm ci
node build.mjs            # 缺 boss 动作时会点名；--no-boss-moves 可跳过（仅供本地看，不用于发布）
# 或 vite dev：npx vite --port 5199 后开 http://127.0.0.1:5199
```

沙盒里 R 复原草场；`?q=low` 看降档。奶龙那边的离线验证页（破坏沙盒、不接游戏）在
`C:\杂七杂八的素材\第一人称奶龙大战\destruction-lab.html`，`npx vite --port 5199` 同目录起服务即可看。

## 7. 参考链接

- 原版仓库：git.patch.gg/blendi/small-magic（本地 `C:\杂七杂八的素材\small-magic`）
- 官方博客：[How to make destructible buildings in three.js](https://patch.gg/blog/threejs-destructible-buildings)
- 奶龙调研（接入计划与 Phase 1 实测）：`C:\杂七杂八的素材\第一人称奶龙大战\docs\学习SmallMagic.md`
