import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplication, MemoryRepository, createStarterBlueprint, generateLevel, terrainHeightAt, rampSlope } from '../js/mode/index.mjs';
import { CombatSim, traceShot } from '../js/three/combat.mjs';

const BLUFF = { id: 'bluff', kind: 'plateau', position: [0, 40], size: [20, 20], height: 5, ramp: { side: '-z', length: 10 } };
const heights = [BLUFF];

async function terrainRun({ spawn = [0, 0, 40], enemies = [], cover = [], zone = [] } = {}) {
  const app = createApplication(new MemoryRepository());
  await app.saveDraft(createStarterBlueprint());
  await app.manufacture({ blueprintId: 'starter', tankId: 't' });
  const ready = await app.prepareFirstLevel('t');
  const level = structuredClone(ready.level);
  level.playerSpawn = spawn;
  level.map.cover = cover;
  level.map.zones = zone;
  level.map.heights = heights;
  level.enemies = enemies;
  return { ...ready, level };
}
const enemyAt = (id, position, extra = {}) => ({ id, templateId: 'basic-infantry', modelId: null, position, behavior: 'frontal', triggerZ: 0, ...extra });

test('terrainHeightAt: flat, plateau, ramp, and nothing outside', () => {
  // 台地本体 z 30–50、x -10–10，坡道在 -z 侧铺 10 m（z 20–30），坡顶在台地边、坡脚在外端。
  assert.equal(terrainHeightAt(heights, 0, 40), 5);
  assert.equal(terrainHeightAt(heights, 9.9, 49.9), 5);
  assert.equal(terrainHeightAt(heights, 0, 20), 0, 'the ramp foot must be at ground level');
  assert.equal(terrainHeightAt(heights, 0, 25), 2.5, 'the ramp is linear');
  assert.ok(Math.abs(terrainHeightAt(heights, 0, 21) - 0.5) < 1e-9);
  assert.equal(terrainHeightAt(heights, 0, 19), 0, 'outside the ramp it is flat');
  assert.equal(terrainHeightAt(heights, 20, 40), 0, 'outside the plateau it is flat');
  assert.equal(terrainHeightAt(undefined, 0, 40), 0, 'no heights means flat');
  assert.equal(terrainHeightAt([], 0, 40), 0);
  // 坡道坡度：5 m / 10 m = 0.5，低于 35° 上限（0.70）。
  assert.equal(rampSlope(BLUFF), 0.5);
  assert.ok(rampSlope(BLUFF) < Math.tan(35 * Math.PI / 180));
});

test('level 01 stays flat and level 02 carries one bluff that clears every prop', () => {
  assert.deepEqual(generateLevel('steel-journey-01').map.heights, [], 'level 01 must stay flat');
  const second = generateLevel('steel-journey-02');
  assert.equal(second.map.heights.length, 1);
  const bluff = second.map.heights[0];
  assert.ok(bluff.height > 4, 'the bluff must clear the 3.4 m berms and 4.0 m abutments');
  // 台地本体不与任何掩体足迹重叠（坡道允许压在路上，那是设计）。
  for (const cover of second.map.cover) {
    const halfW = bluff.size[0] / 2, halfD = bluff.size[1] / 2;
    const overlapX = Math.abs(cover.position[0] - bluff.position[0]) < halfW + cover.size[0] / 2;
    const overlapZ = Math.abs(cover.position[2] - bluff.position[2]) < halfD + cover.size[2] / 2;
    assert.equal(overlapX && overlapZ, false, 'the bluff swallows ' + cover.id);
  }
  for (const enemy of second.enemies) assert.notEqual(terrainHeightAt(second.map.heights, enemy.position[0], enemy.position[2]) > 0, true, 'an enemy spawns on the bluff: ' + enemy.id);
});

test('a tank stands on the terrain, and its muzzle rises with it', async () => {
  const onTop = new CombatSim({ run: await terrainRun({ spawn: [0, 0, 40] }), random: () => .5 });
  assert.equal(onTop.player.position.y, 5);
  const onRamp = new CombatSim({ run: await terrainRun({ spawn: [0, 0, 25] }), random: () => .5 });
  assert.equal(onRamp.player.position.y, 2.5, 'the hull follows the ramp, not a step');
  const flat = new CombatSim({ run: await terrainRun({ spawn: [0, 0, 5] }), random: () => .5 });
  assert.equal(flat.player.position.y, 0);
  // 炮口高度 = 车体高度 + 2.35 左右；射程解算读的是同一个绝对值。
  onTop.aimAt(0, 120);
  for (let index = 0; index < 40; index++) onTop.fixedUpdate(1 / 60, {});
  flat.aimAt(0, 120);
  for (let index = 0; index < 40; index++) flat.fixedUpdate(1 / 60, {});
  assert.ok(onTop.player.pitch < flat.player.pitch, `shooting downhill must need less elevation (${onTop.player.pitch} vs ${flat.player.pitch})`);
});

test('height changes line of sight: the bluff sees over a sandbag that blocks the valley', async () => {
  const bag = { id: 'bag', kind: 'sandbag', position: [0, 1.2, 30], size: [20, 2.4, 2.6], solid: true };
  const enemy = enemyAt('e1', [0, 0, 70]);
  const fromTop = new CombatSim({ run: await terrainRun({ spawn: [0, 0, 40], enemies: [enemy], cover: [bag] }), random: () => .5 });
  assert.equal(fromTop.hasLineOfSight(fromTop.player, fromTop.enemies[0]), true, 'the bluff must see over a 2.4 m sandbag');
  const fromValley = new CombatSim({ run: await terrainRun({ spawn: [0, 0, 10], enemies: [enemy], cover: [bag] }), random: () => .5 });
  assert.equal(fromValley.hasLineOfSight(fromValley.player, fromValley.enemies[0]), false, 'on flat ground the same sandbag blocks');
});

test('shells stop at the cliff face and leave the plateau into the valley', () => {
  const groundAt = (x, z) => (z > 25 && z < 60 ? 5 : 0);
  // 从谷底平射：炮弹撞在台地迎面的崖壁上，落点高度 = 台地高度，不会穿进去。
  const intoCliff = traceShot(() => null, {
    origin: { x: 0, y: 1.2, z: 0 }, angle: 0, pitch: 0, speed: 160,
    weapon: { gravity: 9.8 }, team: 'player', groundAt
  });
  assert.equal(intoCliff.kind, 'ground');
  assert.ok(intoCliff.z >= 25 && intoCliff.z < 28, 'the shell should stop at the cliff face: ' + intoCliff.z);
  assert.equal(intoCliff.y, 5, 'the impact must sit on the plateau surface');
  // 从台地顶上平射：飞出台地边缘后落到谷底（y=0），不会在台地高度上凭空停住。
  const offTheEdge = traceShot(() => null, {
    origin: { x: 0, y: 7.35, z: 40 }, angle: 0, pitch: 0, speed: 160,
    weapon: { gravity: 9.8 }, team: 'player', groundAt
  });
  assert.equal(offTheEdge.kind, 'ground');
  assert.ok(offTheEdge.z > 60, 'the shell should clear the plateau: ' + offTheEdge.z);
  assert.equal(offTheEdge.y, 0, 'it lands on the valley floor, not on the plateau height');
});
