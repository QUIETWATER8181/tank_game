// Level 01 is a data-only plan: the 3D adapter reads `map.cover` / `map.zones` so the
// scenery, the collision list and the combat simulation can never disagree.
// 1 unit = 1 metre, +Z is forward, y is the centre height of a cover box.
//
// Scale note (corridor-v4): the hull is 3.4 m wide, 6.4 m long and the tracks are 3.9 m
// wide, so every gap and lane has to be measured in tank widths, not in metres that
// happen to look fine on a plan. The corridor is 64 m wide (16 tank widths) and both berm
// gaps are 12 m (3 tank widths). Cover is measured against the 2.9 m tall tank, not against
// the plan: anything shorter than the hull reads as scenery instead of cover.
const MAP_PLAN = {
  // ① 前沿哨所（z 26–78）：废弃厂房 + 民房残骸 + 混凝土墙把路面夹出走廊，
  //    中央残骸 3.4 m 高（比车体顶 2.0 m 高得多），两侧沙袋 2.4 m 高，贴上去只露炮塔。
  // ② 隘口（z 78–172）：z=127 的土堤抬到 4.5 m，x=±13 留两个 12 m 缺口；缺口前两侧各一道 4 m 混凝土墙。
  // ③ 基地攻坚（z 172–240）：18 m 大门，院内两个可连锁引爆的弹药堆，门口两组沙袋供守卫利用。
  //
  // Scale note (corridor-v4): a tank is 3.9 m wide and 2.9 m tall. Cover below ~2.2 m reads as
  // scenery a tank could flatten, which is what made the field look small: the old sandbags
  // (0.9 m) and wrecks (1.2 m) were ankle-high next to the hull. Everything solid is now
  // taller than the hull, and the two ruined buildings give the level a real skyline.
  cover: [
    { id: 'workshop-ruin', kind: 'building', position: [-23, 4.5, 54], size: [12, 9, 16], solid: true },
    { id: 'house-ruin', kind: 'building', position: [-26, 3, 34], size: [8, 6, 10], solid: true },
    { id: 'wall-east', kind: 'wall', position: [19, 2, 42], size: [12, 4, 1.4], solid: true },
    { id: 'wall-east-b', kind: 'wall', position: [23, 2, 60], size: [8, 4, 1.4], solid: true },
    { id: 'wreck-a', kind: 'wreck', position: [-5.5, 1.7, 50], size: [5, 3.4, 3.6], solid: true },
    { id: 'wreck-b', kind: 'wreck', position: [-1.5, 1.7, 53], size: [4.4, 3.4, 3.2], solid: true },
    { id: 'wreck-c', kind: 'wreck', position: [-4.5, 1.6, 56.5], size: [3.8, 3.2, 3], solid: true },
    { id: 'sandbag-l1', kind: 'sandbag', position: [-16, 1.2, 40], size: [14, 2.4, 2.6], solid: true },
    { id: 'sandbag-r1', kind: 'sandbag', position: [16, 1.2, 40], size: [14, 2.4, 2.6], solid: true },
    { id: 'sandbag-l2', kind: 'sandbag', position: [-17, 1.2, 72], size: [12, 2.4, 2.6], solid: true },
    { id: 'sandbag-r2', kind: 'sandbag', position: [17, 1.2, 72], size: [12, 2.4, 2.6], solid: true },
    { id: 'berm-left', kind: 'berm', position: [-25.5, 2.25, 127], size: [13, 4.5, 4.5], solid: true },
    { id: 'berm-mid', kind: 'berm', position: [0, 2.25, 127], size: [14, 4.5, 4.5], solid: true },
    { id: 'berm-right', kind: 'berm', position: [25.5, 2.25, 127], size: [13, 4.5, 4.5], solid: true },
    { id: 'wall-west-gap', kind: 'wall', position: [-22, 2, 104], size: [14, 4, 1.4], solid: true },
    { id: 'wall-east-gap', kind: 'wall', position: [22, 2, 104], size: [14, 4, 1.4], solid: true },
    { id: 'ammo-west', kind: 'ammo', position: [-11, .55, 227], size: [2.6, 1.1, 2.6], solid: true, explosive: { radius: 4, damage: 70 } },
    { id: 'ammo-east', kind: 'ammo', position: [11, .55, 227], size: [2.6, 1.1, 2.6], solid: true, explosive: { radius: 4, damage: 70 } },
    // Courtyard firing line: two sandbag wings leave the 8 m centre lane through the 18 m gate
    // open, so a tank can still drive in but the guard has something to fight from.
    { id: 'base-sandbag-w', kind: 'sandbag', position: [-6.5, 1.2, 222], size: [5, 2.4, 2.2], solid: true },
    { id: 'base-sandbag-e', kind: 'sandbag', position: [6.5, 1.2, 222], size: [5, 2.4, 2.2], solid: true },
    { id: 'crate-gate', kind: 'crate', position: [-22, 1, 196], size: [2.4, 2, 2.4], solid: true },
    { id: 'crate-gate-b', kind: 'crate', position: [22, 1, 192], size: [2.4, 2, 2.4], solid: true }
  ],
  // speedFactor replaces the WoT resistance triple: only acceleration and reachable
  // speed change, `stats.moveSpeed` stays the value the assessment panel shows.
  zones: [
    { id: 'mud-left', kind: 'mud', position: [-22, .01, 148], size: [20, 44], speedFactor: .45 },
    { id: 'rubble-right', kind: 'rubble', position: [22, .01, 148], size: [20, 44], speedFactor: .71 }
  ]
};

// 河谷（river-v1）：一条 40 m 宽的河把场地切成两段。河床能过，但只有 14 m 宽的桥面是干路
// （speedFactor 1），涉水段只有 0.3 —— 这是这一关的核心选择：走桥快但暴露在桥头，涉水慢但
// 可以从任何位置过。断崖用 `kind: 'cliff'`：`combat.mjs` 给未知 kind 的血量是 Infinity，
// 所以崖壁永远打不烂，地形骨架不会因为玩家打光掩体而消失。
// 三个河区在 x 上互不重叠（桥 -7..7，西岸 -36..-7，东岸 7..36），`zoneFactorAt()` 取第一个
// 命中项，所以顺序不影响结果；桥区仍然列在最前面，避免以后有人把它挪宽后踩到顺序。
const RIVER_PLAN = {
  cover: [
    // ① 近岸滩地（z 20–90）：两侧断崖 + 两段土堤，把接近路线挤到桥头。
    { id: 'cliff-west-a', kind: 'cliff', position: [-31, 3.5, 44], size: [10, 7, 34], solid: true },
    { id: 'cliff-east-a', kind: 'cliff', position: [31, 3.5, 52], size: [10, 7, 30], solid: true },
    { id: 'bank-berm-w', kind: 'berm', position: [-18, 1.7, 64], size: [16, 3.4, 5], solid: true },
    { id: 'bank-berm-e', kind: 'berm', position: [18, 1.7, 64], size: [16, 3.4, 5], solid: true },
    { id: 'ford-wreck', kind: 'wreck', position: [6, 1.7, 84], size: [5, 3.4, 3.6], solid: true },
    { id: 'abutment-w', kind: 'wall', position: [-12, 2, 90], size: [10, 4, 1.4], solid: true },
    { id: 'abutment-e', kind: 'wall', position: [12, 2, 90], size: [10, 4, 1.4], solid: true },
    // ② 对岸（z 140–215）：崖壁把对岸压成 34 m 的走廊，两个废弃车体当掩体。
    { id: 'cliff-west-b', kind: 'cliff', position: [-30, 4, 178], size: [12, 8, 40], solid: true },
    { id: 'cliff-east-b', kind: 'cliff', position: [30, 4, 184], size: [12, 8, 36], solid: true },
    { id: 'deadfall-a', kind: 'wreck', position: [-9, 1.7, 168], size: [5, 3.4, 3.6], solid: true },
    { id: 'deadfall-b', kind: 'wreck', position: [10, 1.7, 180], size: [4.4, 3.4, 3.2], solid: true },
    { id: 'sandbag-far-w', kind: 'sandbag', position: [-11, 1.2, 198], size: [10, 2.4, 2.6], solid: true },
    { id: 'sandbag-far-e', kind: 'sandbag', position: [11, 1.2, 198], size: [10, 2.4, 2.6], solid: true },
    // ③ 基地（z 220–260）：院内弹药堆 + 门口沙袋，基地血量比第一关高 30。
    { id: 'ammo-west', kind: 'ammo', position: [-10, .55, 240], size: [2.6, 1.1, 2.6], solid: true, explosive: { radius: 4, damage: 70 } },
    { id: 'ammo-east', kind: 'ammo', position: [10, .55, 240], size: [2.6, 1.1, 2.6], solid: true, explosive: { radius: 4, damage: 70 } },
    { id: 'gate-sandbag-w', kind: 'sandbag', position: [-7, 1.2, 234], size: [5, 2.4, 2.2], solid: true },
    { id: 'gate-sandbag-e', kind: 'sandbag', position: [7, 1.2, 234], size: [5, 2.4, 2.2], solid: true },
    { id: 'crate-gate-w', kind: 'crate', position: [-22, 1, 214], size: [2.4, 2, 2.4], solid: true },
    { id: 'crate-gate-e', kind: 'crate', position: [22, 1, 210], size: [2.4, 2, 2.4], solid: true }
  ],
  zones: [
    { id: 'bridge', kind: 'gravel', position: [0, .005, 116], size: [14, 48], speedFactor: 1 },
    { id: 'river-west', kind: 'water', position: [-21.5, .01, 116], size: [29, 40], speedFactor: .3 },
    { id: 'river-east', kind: 'water', position: [21.5, .01, 116], size: [29, 40], speedFactor: .3 },
    { id: 'gravel-near', kind: 'gravel', position: [0, .008, 58], size: [64, 56], speedFactor: .9 },
    { id: 'gravel-far', kind: 'gravel', position: [0, .008, 176], size: [64, 56], speedFactor: .92 }
  ]
};

// The map plan is keyed by generator name, not by level id: a save written before this window
// carries `generator: 'corridor-v4'` and no cover, so back-filling has to find the plan from
// the generator the save already names.
const LEVEL_PLANS = { 'corridor-v4': MAP_PLAN, 'river-v1': RIVER_PLAN };

// Scenery is data, not code: the level plan owns every prop transform, so the scene builder
// only has to pick a mesh for a `kind` and place it. The generator is seeded, so the same
// level always produces the same battlefield (and old saves can be back-filled).
const SCENERY_SEED = 97;
const RIVER_SCENERY_SEED = 131;
function sceneryRandom(seed) {
  let state = seed >>> 0;
  return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
}
function corridorScenery(map) {
  const next = sceneryRandom(SCENERY_SEED);
  const length = Number(map.length) || 240;
  const start = -10, end = length + 10;
  const scenery = [];
  for (let index = 0; index < 70; index++) {
    const side = next() < .5 ? -1 : 1;
    const x = side * (12 + next() * 26), z = start + next() * (end - start);
    const scale = .35 + next() * 1.5;
    scenery.push({
      kind: 'rock', position: [x, scale * .35, z],
      rotation: [next() * 3, next() * 3, next() * 3],
      scale: [scale, scale * (.5 + next() * .6), scale * (.7 + next() * .6)]
    });
  }
  for (let index = 0; index < 44; index++) {
    const side = next() < .5 ? -1 : 1;
    scenery.push({
      kind: 'shrub', position: [side * (11 + next() * 18), .3, start + next() * (end - start)],
      rotation: [0, next() * 3, 0],
      scale: [.5 + next(), .6 + next() * .8, .5 + next()]
    });
  }
  for (let index = 0; index < 26; index++) {
    const side = next() < .5 ? -1 : 1;
    scenery.push({
      kind: 'crate', position: [side * (19 + next() * 4), .35, 188 + next() * 48],
      rotation: [0, next() * 1.6, 0],
      scale: [.8 + next() * .5, .7 + next() * .5, .8 + next() * .5]
    });
  }
  for (let z = start + 10; z < end; z += 20) for (const side of [-1, 1]) {
    scenery.push({ kind: 'post', position: [side * 10.9, .5, z] });
    scenery.push({ kind: 'post-cap', position: [side * 10.9, 1.04, z] });
  }
  for (const [x, z] of [[-17, 122], [17, 198]]) scenery.push({ kind: 'watchtower', position: [x, 0, z] });
  return scenery;
}

// 河谷布景：石滩 + 枯树 + 芦苇 + 木桥。桥板只是表现——「桥面是干路」这件事写在
// `RIVER_PLAN.zones` 的 `bridge` 区里，两边不能各说各话。
function riverScenery(map) {
  const next = sceneryRandom(RIVER_SCENERY_SEED);
  const length = Number(map.length) || 260;
  const start = -10, end = length + 10;
  const scenery = [];
  for (let index = 0; index < 54; index++) {
    const side = next() < .5 ? -1 : 1;
    const x = side * (11 + next() * 24), z = start + next() * (end - start);
    const scale = .4 + next() * 1.7;
    scenery.push({
      kind: 'rock', position: [x, scale * .32, z],
      rotation: [next() * 3, next() * 3, next() * 3],
      scale: [scale, scale * (.45 + next() * .5), scale * (.7 + next() * .6)]
    });
  }
  // 石滩：贴地的大片卵石，只出现在两岸滩地（z 60–160），不铺到桥面上。
  for (let index = 0; index < 22; index++) {
    const side = next() < .5 ? -1 : 1;
    scenery.push({
      kind: 'gravel', position: [side * (9 + next() * 24), .05, 60 + next() * 100],
      rotation: [0, next() * 3, 0],
      scale: [.8 + next() * 2.2, 1, .8 + next() * 2.2]
    });
  }
  for (let index = 0; index < 30; index++) {
    const side = next() < .5 ? -1 : 1;
    const z = start + 4 + next() * (end - start - 8);
    const x = side * (10 + next() * 22);
    if (z > 88 && z < 144 && Math.abs(x) < 18) continue;
    scenery.push({
      kind: 'dead-tree', position: [x, 0, z],
      rotation: [0, next() * 6.3, 0],
      scale: [.7 + next() * .7, .7 + next() * .8, .7 + next() * .7]
    });
  }
  for (let index = 0; index < 44; index++) {
    const side = next() < .5 ? -1 : 1;
    scenery.push({
      kind: 'reed', position: [side * (8.5 + next() * 12), .55, 86 + next() * 62],
      rotation: [0, next() * 3, 0],
      scale: [.7 + next() * .8, .7 + next() * 1.1, .7 + next() * .8]
    });
  }
  // 木桥：48 块桥板（z 92–140，与 bridge 区同长）+ 两根纵梁 + 每 4 m 一对栏杆柱。
  for (let index = 0; index < 48; index++) {
    scenery.push({ kind: 'plank', position: [0, .02, 92 + index + .5], scale: [13.6, .1, .92] });
  }
  for (const side of [-1, 1]) {
    scenery.push({ kind: 'plank', position: [side * 6.5, 1.15, 116], scale: [.7, .34, 48] });
    for (let z = 94; z <= 138; z += 4) scenery.push({ kind: 'rail-post', position: [side * 6.5, .6, z] });
  }
  return scenery;
}
// Scenery depends on the map's generator, and both branches are seeded: the corridor keeps
// the exact sequence it shipped with (old saves back-fill to the same battlefield), the river
// gets its own seed so the two levels never share a rock layout.
export function generateScenery(map = {}) {
  return map.generator === 'river-v1' ? riverScenery(map) : corridorScenery(map);
}

export const FIRST_LEVEL = {
  schemaVersion: 1, id: 'steel-journey-01', name: '第一关 · 突破走廊', nextLevelId: 'steel-journey-02',
  // `heights` 是地形台地（`js/mode/terrain.mjs`）。第一关保持全平：它的每个掩体高度、缺口
  // 宽度与弹道判据都是在平地上验证过的，加台地要重跑全部战斗断言。
  map: { generator: 'corridor-v4', width: 64, length: 240, forwardAxis: '+Z', terrainModelId: null, heights: [] },
  playerSpawn: [0, 0, 8],
  enemies: [
    { id: 'road-1', templateId: 'basic-infantry', modelId: null, position: [4.5, 0, 62], behavior: 'frontal', triggerZ: 34 },
    { id: 'road-2', templateId: 'basic-infantry', modelId: null, position: [-20, 0, 162], behavior: 'flank-left', triggerZ: 106 },
    { id: 'road-3', templateId: 'basic-infantry', modelId: null, position: [20, 0, 162], behavior: 'flank-right', triggerZ: 106 },
    { id: 'guard', templateId: 'base-guard', modelId: null, position: [0, 0, 200], behavior: 'guard', triggerZ: 176 }
  ],
  base: { id: 'enemy-base', position: [0, 0, 227], maxHealth: 150, effects: [] },
  // The first clear pays out once. `claimReward` records the level in the profile campaign
  // block, so replaying it does not farm the wallet; `unlockParts` is data-driven for later
  // levels and empty here.
  // `objectives` 是胜负条件的唯一来源（2026-12-14，第十三轮）：`transitionRun()` 只认这里列的
  // 条件，`victory` 是它之前的老写法，留给旧存档与旧断言读，`normalizeLevel()` 会从它推导出
  // `objectives`。可用的 kind：`destroy-all` / `destroy-base` / `hold`（守点 N 秒）。
  victory: { allEnemiesDestroyed: true, baseDestroyed: true },
  objectives: [{ kind: 'destroy-all' }, { kind: 'destroy-base' }],
  // 限时（秒）。超过即判负；null = 不限时。
  timeLimit: null,
  reward: { parts: 60, unlockParts: [] }
};

// 第二关：河谷。比第一关更长（260 m）、更宽（72 m），5 辆敌坦（两辆是刺坦型的快速侧翼），
// 基地血量 150 → 180，首通 90 零件并解锁硬装甲板。难度上调的地方只有三处：涉水段慢、桥面窄、
// 侧翼是快车——地形本身就是这一关的新变量。
export const SECOND_LEVEL = {
  schemaVersion: 1, id: 'steel-journey-02', name: '第二关 · 河谷', nextLevelId: null,
  map: {
    generator: 'river-v1', width: 72, length: 260, forwardAxis: '+Z', terrainModelId: null,
    road: { width: 16, surface: 'dirt' },
    // 近岸左侧的高地（4.5 m，坡道朝 +x 铺到路边）：站上去能越过土堤（3.4 m）与桥台（4.0 m）
    // 看到对岸，直射武器在这里第一次拿到「地形优势」。位置由脚本扫过全部掩体/敌坦足迹后选的。
    heights: [{ id: 'bluff', kind: 'plateau', position: [-20, 78], size: [14, 16], height: 4.5, ramp: { side: '+x', length: 12 } }]
  },
  playerSpawn: [0, 0, 10],
  enemies: [
    { id: 'bank-1', templateId: 'basic-infantry', modelId: null, position: [9, 0, 74], behavior: 'frontal', triggerZ: 46 },
    { id: 'ford-w', templateId: 'river-skirmisher', modelId: null, position: [-16, 0, 152], behavior: 'flank-left', triggerZ: 104 },
    { id: 'ford-e', templateId: 'river-skirmisher', modelId: null, position: [16, 0, 152], behavior: 'flank-right', triggerZ: 104 },
    { id: 'far-bank', templateId: 'basic-infantry', modelId: null, position: [0, 0, 190], behavior: 'frontal', triggerZ: 160 },
    { id: 'river-guard', templateId: 'river-guard', modelId: null, position: [0, 0, 228], behavior: 'guard', triggerZ: 208 }
  ],
  base: { id: 'enemy-base', position: [0, 0, 247], maxHealth: 180, effects: [] },
  victory: { allEnemiesDestroyed: true, baseDestroyed: true },
  objectives: [{ kind: 'destroy-all' }, { kind: 'destroy-base' }],
  // 限时攻坚：河谷比第一关长一倍、还要过河，8 分钟是「够打但不给磨」的口径。
  timeLimit: 480,
  reward: { parts: 90, unlockParts: ['armor'] }
};

// The level chain is data: `generateLevel(id)` reads this table, `resultActions()` enables the
// next button from `nextLevelId`, and nothing in the combat layer is allowed to hard-code a
// level. Order matters only for display (level 1 is the entry point).
export const LEVELS = { 'steel-journey-01': FIRST_LEVEL, 'steel-journey-02': SECOND_LEVEL };
export const LEVEL_ORDER = Object.keys(LEVELS);

const segmentsFor = map => Array.from({ length: Math.max(1, Math.ceil(map.length / 20)) },
  (_, index) => ({ id: `segment-${index}`, center: [0, 0, index * 20 + 10], size: [map.width, 20], terrainModelId: null }));

// Saves written before corridor-v3 have no cover/zones; fill them in instead of crashing.
// Defaults come from the level's own plan (found by the generator the level names), never from
// FIRST_LEVEL: a second level that inherited the corridor's 64 x 240 and its cover would be
// silently wrong in a way no assertion would catch.
export function normalizeLevel(level) {
  const next = level || {};
  const base = LEVELS[next.id] || FIRST_LEVEL;
  next.map = { ...base.map, ...(next.map || {}) };
  if (!Array.isArray(next.map.segments)) next.map.segments = segmentsFor(next.map);
  const plan = LEVEL_PLANS[next.map.generator] || MAP_PLAN;
  if (!Array.isArray(next.map.cover)) next.map.cover = plan.cover.map(entry => structuredClone(entry));
  if (!Array.isArray(next.map.zones)) next.map.zones = plan.zones.map(entry => structuredClone(entry));
  if (!Array.isArray(next.map.scenery)) next.map.scenery = generateScenery(next.map);
  // 旧存档只有 `victory` 两个布尔：推导成 objectives，读起来仍是「全歼 + 炸基地」。
  if (!Array.isArray(next.objectives)) {
    next.objectives = [
      ...(next.victory?.allEnemiesDestroyed ? [{ kind: 'destroy-all' }] : []),
      ...(next.victory?.baseDestroyed ? [{ kind: 'destroy-base' }] : [])
    ];
  }
  if (!Number.isFinite(next.timeLimit)) next.timeLimit = null;
  return next;
}
export function generateLevel(id = FIRST_LEVEL.id) {
  const source = LEVELS[id];
  if (!source) throw new Error(`未知关卡：${id}`);
  const level = normalizeLevel(structuredClone(source));
  // Deterministic, data-only map plan. The 3D adapter creates terrain meshes.
  level.map.segments = segmentsFor(level.map);
  return level;
}
export function createRun(tank, level = generateLevel()) {
  if (!tank?.assessment?.valid) throw new Error('坦克未通过评估');
  return { schemaVersion: 1, status: 'ready', tick: 0, tank: structuredClone(tank), level: structuredClone(normalizeLevel(structuredClone(level))),
    defeatedEnemies: [], baseDestroyed: false, playerDestroyed: false,
    // 目标进度（2026-12-14）：`elapsed` 由战斗层每秒喂一次，`holdSeconds` 是守点累计秒数。
    elapsed: 0, holdSeconds: 0 };
}
// 胜负条件求值：只读关卡数据 + 运行状态，战斗层不参与判断。
export function objectivesMet(state) {
  const objectives = Array.isArray(state?.level?.objectives) ? state.level.objectives : [];
  if (!objectives.length) return false;
  return objectives.every(objective => {
    if (objective?.kind === 'destroy-all') return state.level.enemies.every(enemy => state.defeatedEnemies.includes(enemy.id));
    if (objective?.kind === 'destroy-base') return Boolean(state.baseDestroyed);
    if (objective?.kind === 'hold') return (state.holdSeconds || 0) >= (Number(objective.seconds) || 0);
    return false;
  });
}
export function transitionRun(state, event) {
  if (!state || !event) throw new Error('关卡状态或事件缺失');
  const next = structuredClone(state);
  if (event.type === 'start') { if (state.status !== 'ready') throw new Error('关卡不能重复启动'); next.status = 'running'; return next; }
  if (state.status !== 'running') throw new Error('只有运行中的关卡可以接收结果事件');
  if (event.type === 'enemy-destroyed') {
    if (!state.level.enemies.some(enemy => enemy.id === event.id)) throw new Error('未知敌方坦克');
    if (!next.defeatedEnemies.includes(event.id)) next.defeatedEnemies.push(event.id);
  } else if (event.type === 'base-destroyed') next.baseDestroyed = true;
  else if (event.type === 'player-destroyed') next.playerDestroyed = true;
  // 战斗层每整秒喂一次时间；超过关卡限时直接判负（先于任何胜利判定）。
  else if (event.type === 'tick') {
    next.elapsed = Math.max(0, Number(event.elapsed) || 0);
    const limit = Number(state.level.timeLimit);
    if (Number.isFinite(limit) && limit > 0 && next.elapsed >= limit) { next.status = 'defeat'; next.defeatReason = 'timeout'; return next; }
  }
  // 守点进度：战斗层只报「已经守了多少秒」，判定仍在 objectivesMet()。
  else if (event.type === 'hold-progress') next.holdSeconds = Math.max(0, Number(event.seconds) || 0);
  else throw new Error('未知关卡事件');
  if (next.playerDestroyed) next.status = 'defeat';
  else if (objectivesMet(next)) next.status = 'victory';
  return next;
}
export function resultActions(run) {
  if (!['victory', 'defeat'].includes(run.status)) return [];
  return [{ id: 'return', label: '返回关卡选择', enabled: true },
    ...(run.status === 'victory' ? [{ id: 'next', label: run.level.nextLevelId ? '下一关' : '后续关卡待开发', enabled: Boolean(run.level.nextLevelId) }] : [{ id: 'retry', label: '重新准备', enabled: true }])];
}
export function damageAfterDefense(raw, defense, { sameTeam = false, friendlyFire = false } = {}) {
  if (![raw, defense].every(value => Number.isFinite(value) && value >= 0)) throw new Error('伤害和防御必须为非负有限数');
  return sameTeam && !friendlyFire ? 0 : raw * 100 / (100 + defense);
}
