import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createApplication, MemoryRepository, createStarterBlueprint, transitionRun, generateLevel, normalizeLevel } from '../js/mode/index.mjs';
import { buildLevelScene } from '../js/three/level-scene.mjs';
import { disposeObject } from '../js/three/resources.mjs';

async function preparedRun() {
  const app = createApplication(new MemoryRepository());
  await app.saveDraft(createStarterBlueprint());
  await app.manufacture({ blueprintId: 'starter', tankId: 't' });
  return app.prepareFirstLevel('t');
}
async function preparedRun2() {
  const app = createApplication(new MemoryRepository());
  await app.saveDraft(createStarterBlueprint());
  await app.manufacture({ blueprintId: 'starter', tankId: 't' });
  return app.prepareLevel('t', 'steel-journey-02');
}
function namesOf(group) {
  const names = [];
  group.traverse(object => { if (object.name) names.push(object.name); });
  return names;
}

test('first level scene contains terrain, road, base, player and four enemy tanks', async () => {
  const run = await preparedRun();
  const scene = buildLevelScene(run);
  const names = namesOf(scene.group);
  for (const expected of ['level-steel-journey-01', 'sky', 'ground', 'road', 'enemy-base', 'player-tank']) assert.ok(names.includes(expected), `missing ${expected}`);
  for (const enemy of run.level.enemies) assert.ok(names.includes(`enemy-${enemy.id}`), `missing enemy ${enemy.id}`);
  assert.ok(scene.focus.has('player') && scene.focus.has('base') && scene.focus.has('overview'));
  for (const enemy of run.level.enemies) assert.ok(scene.focus.has(enemy.id));
  assert.equal(scene.focus.get('overview').view.distance > 150, true);
  const box = new THREE.Box3().setFromObject(scene.group);
  assert.ok(box.max.z > 180, 'level should extend past the enemy base');
  assert.ok(box.max.y > 20, 'level should contain tall structures');
  assert.doesNotThrow(() => scene.update(0.016));
  assert.doesNotThrow(() => scene.update(0.016));
});

test('destroyed enemies become wrecks with smoke and a destroyed base loses the flag', async () => {
  const ready = await preparedRun();
  let run = transitionRun(ready, { type: 'start' });
  run = transitionRun(run, { type: 'enemy-destroyed', id: 'road-1' });
  run = transitionRun(run, { type: 'base-destroyed' });
  const scene = buildLevelScene(run);
  const names = namesOf(scene.group);
  assert.equal(names.includes('enemy-road-1'), false, 'destroyed enemy still renders a live tank');
  assert.ok(names.includes('enemy-road-2'), 'surviving enemy missing');
  assert.ok(names.includes('enemy-base'), 'base group missing after destruction');
  let smoke = 0;
  scene.group.traverse(object => { if (object.isPoints) smoke++; });
  assert.ok(smoke >= 2, `expected wreck and base smoke, found ${smoke}`);
  assert.doesNotThrow(() => scene.update(0.05));
});

test('wrecks are batched into one mesh per material instead of one per part', async () => {
  const ready = await preparedRun();
  const started = transitionRun(ready, { type: 'start' });
  let one = started;
  for (const enemy of ready.level.enemies.slice(0, 1)) one = transitionRun(one, { type: 'enemy-destroyed', id: enemy.id });
  let all = started;
  for (const enemy of ready.level.enemies) all = transitionRun(all, { type: 'enemy-destroyed', id: enemy.id });
  const single = buildLevelScene(one);
  const whole = buildLevelScene(all);
  const batches = group => { const list = []; group.traverse(object => { if (object.name === 'wreck-batch') list.push(object); }); return list; };
  const oneBatches = batches(single.group), allBatches = batches(whole.group);
  assert.ok(oneBatches.length > 0, 'no wreck geometry was added to the scene');
  // A wreck is 27 meshes per tank before batching, so the count must not grow with the number
  // of destroyed tanks.
  assert.equal(allBatches.length, oneBatches.length, 'batching did not merge wrecks across tanks');
  assert.ok(allBatches.length <= 12, 'a wreck still costs one mesh per part (' + allBatches.length + ' batches)');
  const box = new THREE.Box3();
  for (const batch of allBatches) {
    batch.geometry.computeBoundingBox();
    box.union(batch.geometry.boundingBox.clone().applyMatrix4(batch.matrixWorld));
  }
  for (const enemy of ready.level.enemies) {
    assert.ok(box.containsPoint(new THREE.Vector3(enemy.position[0], 1, enemy.position[2])), 'the wreck batch does not cover ' + enemy.id);
  }
  // A wreck has no barrel: the model hides the weapon group, and the merge must not bring the
  // geometry back. Measured 6.8 m along the hull with the barrel hidden, 9.8 m without.
  const wreckBox = new THREE.Box3();
  for (const batch of oneBatches) { batch.geometry.computeBoundingBox(); wreckBox.union(batch.geometry.boundingBox.clone().applyMatrix4(batch.matrixWorld)); }
  assert.ok(wreckBox.max.z - wreckBox.min.z < 8, 'the wreck batch still carries the hidden barrel (' + (wreckBox.max.z - wreckBox.min.z).toFixed(1) + ' m long)');
});

test('level scene resources are released together', async () => {
  const run = await preparedRun();
  const scene = buildLevelScene(run);
  const geometries = new Set(), materials = new Set();
  scene.group.traverse(object => {
    if (!object.isMesh) return;
    geometries.add(object.geometry);
    materials.add(object.material);
  });
  assert.ok(geometries.size > 30);
  let disposed = 0;
  for (const geometry of geometries) { const original = geometry.dispose.bind(geometry); geometry.dispose = () => { disposed++; original(); }; }
  disposeObject(scene.group);
  assert.equal(disposed, geometries.size);
});

test('scenery transforms are level data, and the scene places exactly those entries', async () => {
  const run = await preparedRun();
  assert.ok(Array.isArray(run.level.map.scenery), 'the level has no scenery data');
  assert.ok(run.level.map.scenery.length > 120, 'scenery data looks empty (' + run.level.map.scenery.length + ')');
  assert.deepEqual(generateLevel().map.scenery, run.level.map.scenery, 'the scenery generator is not deterministic');
  const backfilled = normalizeLevel({ map: { width: 64, length: 240 } });
  assert.deepEqual(backfilled.map.scenery, run.level.map.scenery, 'an old save did not get the same scenery');

  const custom = structuredClone(run);
  custom.level.map.scenery = [{ kind: 'rock', position: [1, .2, 2], rotation: [0, 0, 0], scale: [1, 1, 1] }];
  const scene = buildLevelScene(custom);
  const rock = scene.group.getObjectByName('scenery-rock');
  assert.ok(rock && rock.isInstancedMesh, 'the rock entry did not become an instanced mesh');
  assert.equal(rock.count, 1, 'the scene placed more rocks than the data contains');
  assert.equal(scene.group.getObjectByName('scenery-shrub'), undefined, 'the scene invented scenery that is not in the data');
  assert.equal(scene.group.getObjectByName('scenery-watchtower'), undefined, 'the scene invented a watchtower');
});

test('the river level builds its own scene: bridge, water, cliffs and five enemies', async () => {
  const run = await preparedRun2();
  const scene = buildLevelScene(run);
  const names = namesOf(scene.group);
  for (const expected of ['level-steel-journey-02', 'sky', 'ground', 'road', 'enemy-base', 'player-tank', 'cover-cliff', 'scenery-plank', 'scenery-dead-tree', 'scenery-reed']) {
    assert.ok(names.includes(expected), `missing ${expected}`);
  }
  for (const expected of ['zone-river-west', 'zone-river-east', 'zone-bridge']) assert.ok(names.includes(expected), `missing ${expected}`);
  assert.equal(run.level.enemies.length, 5);
  for (const enemy of run.level.enemies) assert.ok(names.includes(`enemy-${enemy.id}`), `missing enemy ${enemy.id}`);
  // The overview frames the level it is showing, so a longer level must pull the camera back.
  assert.ok(scene.focus.get('overview').view.distance > 205, 'the overview still frames level 01');
  const box = new THREE.Box3().setFromObject(scene.group);
  assert.ok(box.max.z > run.level.base.position[2], 'the scene stops short of the river base');
  assert.doesNotThrow(() => scene.update(0.016));
  assert.doesNotThrow(() => scene.update(0.016));
});
