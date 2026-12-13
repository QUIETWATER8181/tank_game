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

// Scenery is data, not code: the level plan owns every prop transform, so the scene builder
// only has to pick a mesh for a `kind` and place it. The generator is seeded, so the same
// level always produces the same battlefield (and old saves can be back-filled).
const SCENERY_SEED = 97;
function sceneryRandom(seed) {
  let state = seed >>> 0;
  return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
}
export function generateScenery(map = {}) {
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

export const FIRST_LEVEL = {
  schemaVersion: 1, id: 'steel-journey-01', name: '钢铁征途 · 第一关', nextLevelId: null,
  map: { generator: 'corridor-v4', width: 64, length: 240, forwardAxis: '+Z', terrainModelId: null },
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
  victory: { allEnemiesDestroyed: true, baseDestroyed: true },
  reward: { parts: 60, unlockParts: [] }
};

// Saves written before corridor-v3 have no cover/zones; fill them in instead of crashing.
export function normalizeLevel(level) {
  const next = level || {};
  next.map = { ...FIRST_LEVEL.map, ...(next.map || {}) };
  if (!Array.isArray(next.map.segments)) {
    next.map.segments = Array.from({ length: 12 }, (_, index) => ({ id: `segment-${index}`, center: [0, 0, index * 20 + 10], size: [next.map.width, 20], terrainModelId: null }));
  }
  if (!Array.isArray(next.map.cover)) next.map.cover = MAP_PLAN.cover.map(entry => structuredClone(entry));
  if (!Array.isArray(next.map.zones)) next.map.zones = MAP_PLAN.zones.map(entry => structuredClone(entry));
  if (!Array.isArray(next.map.scenery)) next.map.scenery = generateScenery(next.map);
  return next;
}
export function generateLevel() {
  const level = normalizeLevel(structuredClone(FIRST_LEVEL));
  // Deterministic, data-only map plan. The 3D adapter creates terrain meshes.
  level.map.segments = Array.from({ length: Math.ceil(level.map.length / 20) }, (_, index) => ({ id: `segment-${index}`, center: [0, 0, index * 20 + 10], size: [level.map.width, 20], terrainModelId: null }));
  return level;
}
export function createRun(tank, level = generateLevel()) {
  if (!tank?.assessment?.valid) throw new Error('坦克未通过评估');
  return { schemaVersion: 1, status: 'ready', tick: 0, tank: structuredClone(tank), level: structuredClone(normalizeLevel(structuredClone(level))),
    defeatedEnemies: [], baseDestroyed: false, playerDestroyed: false };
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
  else throw new Error('未知关卡事件');
  if (next.playerDestroyed) next.status = 'defeat';
  else if (next.baseDestroyed && next.level.enemies.every(enemy => next.defeatedEnemies.includes(enemy.id))) next.status = 'victory';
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
