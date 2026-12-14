import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplication, MemoryRepository, newProfile, createStarterBlueprint, evaluateTank, TYPES, transitionRun, createRun, resultActions, damageAfterDefense, ModelLibrary, suggestPlacement, nearestAttachment, snapValue, validateBlueprint, PARTS, generateLevel, normalizeLevel, objectivesMet, FIRST_LEVEL, SECOND_LEVEL, LEVELS } from '../js/mode/index.mjs';

test('all five starter types have a valid and reproducible assessment', () => {
  for (const type of Object.keys(TYPES)) {
    const blueprint = createStarterBlueprint(type);
    const result = evaluateTank(blueprint);
    assert.equal(result.valid, true, JSON.stringify(result.errors));
    assert.ok(Object.values(result.stats).filter(v => typeof v === 'number').every(Number.isFinite));
    assert.deepEqual(evaluateTank({ ...blueprint, parts: [...blueprint.parts].reverse() }), result);
    if (type === 'artillery') assert.equal(result.stats.kind, 'mortar');
  }
  const stats = type => evaluateTank(createStarterBlueprint(type)).stats;
  assert.ok(stats('heavy').moveSpeed < stats('infantry').moveSpeed);
  assert.ok(stats('heavy').defense > stats('infantry').defense);
  assert.ok(stats('assassin').fireRate > stats('infantry').fireRate);
});
test('invalid blueprints cannot create numerical stats', () => {
  const mutations = [
    b => { b.parts[0].position[0] = NaN; },
    b => { b.parts[1].id = 'hull'; },
    b => { b.parts[1].parentId = 'engine'; b.parts[2].parentId = 'tracks'; },
    b => { b.parts[2].position[0] = 15; },
    b => { b.parts[2].position = [...b.parts[3].position]; },
    b => { b.parts[2].scale = 10; },
    b => { b.type = 'artillery'; },
    b => { b.parts[3].partId = '__proto__'; },
    b => { b.parts[0].position[1] = -10; },
    b => { b.primaryWeaponId = 'engine'; }
  ];
  for (const mutate of mutations) { const b = createStarterBlueprint(); mutate(b); assert.equal(evaluateTank(b).valid, false); }
});
test('armor adds weight and protection; duplicate unlocked spending is prevented', async () => {
  const profile = newProfile(); profile.currency.parts = 50;
  const app = createApplication(new MemoryRepository(profile));
  const b = createStarterBlueprint('heavy');
  b.parts.push({ id: 'armor', partId: 'armor', parentId: 'hull', position: [0, 1.75, 0], yaw: 0 });
  // This plate intersects the turret/hull, so location matters as well as unlocks.
  assert.equal((await app.evaluate(b)).valid, false);
  b.parts[5].position = [0, 1.75, -3];
  assert.equal((await app.evaluate(b)).valid, false);
  const results = await Promise.all([app.unlockPart('armor'), app.unlockPart('armor')]);
  assert.equal(results.reduce((sum, r) => sum + r.charged, 0), 30);
  assert.equal((await app.profile()).currency.parts, 20);
  b.parts[5].position = [0, 1.3, 3.42];
  const armored = await app.evaluate(b), baseline = evaluateTank(createStarterBlueprint('heavy'));
  assert.equal(armored.valid, true, JSON.stringify(armored.errors));
  assert.ok(armored.metrics.mass > baseline.metrics.mass);
  assert.ok(armored.stats.defense > baseline.stats.defense);
  assert.ok(armored.stats.moveSpeed < baseline.stats.moveSpeed);
  await assert.rejects(app.unlockPart('bomb'), /不足/);
  assert.equal((await app.profile()).currency.parts, 20);
});
test('turret is optional, unique, and owns turret speed plus turret-mounted weapons', () => {
  const starter = createStarterBlueprint('infantry');
  const armed = evaluateTank(starter);
  assert.equal(armed.valid, true, JSON.stringify(armed.errors));
  assert.equal(armed.metrics.hasTurret, true);
  assert.ok(armed.stats.turretSpeed > 0);
  assert.equal(armed.weapons.find(weapon => weapon.instanceId === 'weapon').onTurret, true);
  const turretless = structuredClone(starter);
  turretless.parts = turretless.parts.filter(item => item.partId !== 'turret');
  turretless.parts.find(item => item.id === 'weapon').parentId = 'hull';
  turretless.parts.find(item => item.id === 'weapon').position = [0, 2.4, 4.25];
  const fixed = evaluateTank(turretless);
  assert.equal(fixed.valid, true, JSON.stringify(fixed.errors));
  assert.equal(fixed.metrics.hasTurret, false);
  assert.equal(fixed.stats.turretSpeed, undefined);
  assert.equal(fixed.weapons[0].onTurret, false);
  assert.ok(fixed.warnings.some(text => text.includes('无炮塔')));
  const double = structuredClone(starter);
  double.parts.push({ id: 'turret-2', partId: 'turret', parentId: 'hull', position: [0, 2.45, -2.4], yaw: 0 });
  assert.equal(evaluateTank(double).valid, false);
});
test('placement suggestions and snapping keep new parts attached and inside limits', () => {
  for (const type of Object.keys(TYPES)) {
    for (const partId of ['armor']) {
      const blueprint = createStarterBlueprint(type);
      const id = `added-${partId}`;
      const suggestion = suggestPlacement(blueprint, partId, id);
      blueprint.parts.push({ id, partId, parentId: suggestion.parentId, position: suggestion.position, yaw: suggestion.yaw });
      assert.equal(validateBlueprint(blueprint, Object.keys(PARTS)).length, 0, `${type} ${partId}: ${JSON.stringify(evaluateTank(blueprint).errors)}`);
    }
  }
  for (const [type, partId] of [['infantry', 'cannon'], ['exotic', 'bomb'], ['artillery', 'mortar']]) {
    const blueprint = createStarterBlueprint(type);
    const suggestion = suggestPlacement(blueprint, partId, 'extra-weapon');
    blueprint.parts.push({ id: 'extra-weapon', partId, parentId: suggestion.parentId, position: suggestion.position, yaw: suggestion.yaw });
    assert.equal(validateBlueprint(blueprint, Object.keys(PARTS)).length, 0, `${type} ${partId}: ${JSON.stringify(evaluateTank(blueprint).errors)}`);
  }
  const blueprint = createStarterBlueprint();
  assert.equal(snapValue(2.44), 2.4);
  assert.equal(snapValue(-1.26), -1.3);
  const weapon = blueprint.parts.find(item => item.id === 'weapon');
  assert.equal(nearestAttachment(blueprint, 'weapon', weapon.position).id, 'turret');
  assert.equal(nearestAttachment(blueprint, 'weapon', [0, 2.4, 12]), null);
});
test('workshop -> evaluated tank snapshot -> first level -> victory', async () => {
  const app = createApplication(new MemoryRepository());
  const blueprint = createStarterBlueprint();
  await app.saveDraft(blueprint);
  const tank = await app.manufacture({ blueprintId: blueprint.id, tankId: 'tank-1' });
  assert.equal(tank.assessment.valid, true);
  await assert.rejects(app.manufacture({ blueprintId: blueprint.id, tankId: 'tank-1' }), /已存在/);
  await assert.rejects(app.saveDraft(blueprint), /版本冲突/);
  blueprint.revision++; blueprint.name = '新草稿'; await app.saveDraft(blueprint);
  assert.notEqual((await app.profile()).tanks[0].blueprint.name, '新草稿');
  const ready = await app.prepareFirstLevel('tank-1');
  assert.equal(ready.level.enemies.length, 4); assert.equal(ready.level.map.segments.length, 12);
  assert.equal(ready.status, 'ready');
  let run = transitionRun(ready, { type: 'start' });
  run = transitionRun(run, { type: 'base-destroyed' }); assert.equal(run.status, 'running');
  for (const enemy of run.level.enemies) run = transitionRun(run, { type: 'enemy-destroyed', id: enemy.id });
  assert.equal(run.status, 'victory'); assert.equal(ready.status, 'ready');
  // Level 01 now chains into level 02, so the next button is live after a victory.
  assert.equal(resultActions(run).find(a => a.id === 'next').enabled, true);
  assert.throws(() => transitionRun(run, { type: 'player-destroyed' }), /运行中/);
});
test('enemy kills alone cannot win; duplicate events do not inflate kills', async () => {
  const app = createApplication(new MemoryRepository()); await app.saveDraft(createStarterBlueprint());
  await app.manufacture({ blueprintId: 'starter', tankId: 't' });
  let run = transitionRun(await app.prepareFirstLevel('t'), { type: 'start' });
  assert.throws(() => transitionRun(run, { type: 'enemy-destroyed', id: 'fake' }), /未知/);
  for (const enemy of run.level.enemies) {
    run = transitionRun(run, { type: 'enemy-destroyed', id: enemy.id });
    run = transitionRun(run, { type: 'enemy-destroyed', id: enemy.id });
  }
  assert.equal(run.defeatedEnemies.length, 4); assert.equal(run.status, 'running');
  assert.equal(transitionRun(run, { type: 'player-destroyed' }).status, 'defeat');
  assert.equal(transitionRun(run, { type: 'base-destroyed' }).status, 'victory');
});
test('saved scores are recalculated, and invalid drafts cannot manufacture', async () => {
  const repo = new MemoryRepository(), app = createApplication(repo);
  await app.saveDraft(createStarterBlueprint()); await app.manufacture({ blueprintId: 'starter', tankId: 't' });
  repo.profile.tanks[0].assessment.stats.attack = 999999;
  assert.notEqual((await app.prepareFirstLevel('t')).tank.assessment.stats.attack, 999999);
  const incomplete = createStarterBlueprint('infantry', 'bad'); incomplete.parts = [];
  await app.saveDraft(incomplete);
  await assert.rejects(app.manufacture({ blueprintId: 'bad', tankId: 'bad' }), /制造失败/);
});
test('repository rollback and unknown versions preserve the original profile', async () => {
  const repo = new MemoryRepository();
  await assert.rejects(repo.updateProfile(p => { p.currency.parts = -1; }), /损坏/);
  assert.equal((await repo.readProfile()).currency.parts, 0);
  const future = newProfile(); future.schemaVersion = 99;
  await assert.rejects(new MemoryRepository(future).readProfile(), /版本/);
});
test('老存档缺免费部件时自动补回，付费部件仍需解锁', async () => {
  // prototype-1 时代还没有炮塔，那份存档的 unlockedParts 里也没有它；炮塔现在免费，
  // 必须补回，否则每个带炮塔的新蓝图都会报「turret：部件未解锁」并且无法制造。
  const legacy = newProfile();
  legacy.unlockedParts = legacy.unlockedParts.filter(id => id !== 'turret');
  const repo = new MemoryRepository(legacy), app = createApplication(repo);
  const profile = await app.profile();
  assert.ok(profile.unlockedParts.includes('turret'), '免费炮塔没有补回');
  assert.equal(profile.unlockedParts.includes('armor'), false, '付费部件被误开放');
  const assessment = await app.evaluate(createStarterBlueprint());
  assert.equal(assessment.valid, true, JSON.stringify(assessment.errors));
  // 补回的结果要跟着下一次写入落盘，而不是只在内存里修一次。
  await repo.updateProfile(p => { p.currency.parts += 1; });
  assert.ok((await repo.readProfile()).unlockedParts.includes('turret'));
});
test('model categories, GLB structure and immutable model IDs', async () => {
  const models = new ModelLibrary(new MemoryRepository());
  const text = JSON.stringify({ asset: { version: '2.0' }, scenes: [{}] });
  const json = new TextEncoder().encode(text.padEnd(Math.ceil(text.length / 4) * 4, ' '));
  const bytes = new ArrayBuffer(20 + json.length), view = new DataView(bytes);
  [0x46546c67, 2, bytes.byteLength, json.length, 0x4e4f534a].forEach((v, i) => view.setUint32(i * 4, v, true));
  new Uint8Array(bytes, 20).set(json);
  for (const category of ['terrain', 'enemy-tank', 'player-tank']) await models.save({ id: category, category, name: category, blob: new Blob([bytes]) });
  assert.equal((await models.list('terrain')).length, 1);
  assert.equal('blob' in (await models.list())[0], false);
  assert.ok((await models.get('terrain')).blob instanceof Blob);
  await assert.rejects(models.save({ id: 'terrain', category: 'terrain', name: 'duplicate', blob: new Blob([bytes]) }));
  await assert.rejects(models.save({ id: 'invalid', category: 'terrain', name: 'invalid', blob: new Blob(['bad']) }));
});
test('interaction contract: defense, friendly fire and malformed damage', () => {
  assert.equal(damageAfterDefense(100, 100), 50);
  assert.equal(damageAfterDefense(100, 100, { sameTeam: true }), 0);
  assert.equal(damageAfterDefense(100, 100, { sameTeam: true, friendlyFire: true }), 50);
  assert.throws(() => damageAfterDefense(Infinity, 10));
});
test('the second level is its own map, not a copy of level 01', () => {
  const first = generateLevel('steel-journey-01');
  const second = generateLevel('steel-journey-02');
  assert.equal(second.id, 'steel-journey-02');
  assert.equal(second.map.generator, 'river-v1');
  assert.notEqual(second.map.length, first.map.length);
  assert.notEqual(second.map.width, first.map.width);
  assert.equal(second.map.segments.length, Math.ceil(second.map.length / 20));
  // The generator name decides the scenery, so the two levels never share a rock layout.
  assert.notDeepEqual(second.map.scenery, first.map.scenery);
  assert.ok(second.map.cover.some(cover => cover.kind === 'cliff'), 'the river level lost its cliffs');
  assert.ok(second.map.zones.some(zone => zone.kind === 'water'), 'the river level has no water');
  assert.equal(first.map.cover.some(cover => cover.id === 'berm-mid'), true);
  assert.equal(second.map.cover.some(cover => cover.id === 'berm-mid'), false, 'level 02 inherited level 01 cover');
  assert.equal(second.map.zones.some(zone => zone.id === 'mud-left'), false, 'level 02 inherited level 01 zones');
  // A save with no map at all must be back-filled from its own level, not from FIRST_LEVEL.
  const backfilled = normalizeLevel({ id: 'steel-journey-02', map: {} });
  assert.equal(backfilled.map.length, second.map.length);
  assert.equal(backfilled.map.width, second.map.width);
  assert.equal(backfilled.map.generator, 'river-v1');
  assert.throws(() => generateLevel('steel-journey-99'), /未知关卡/);
});
test('the level chain follows nextLevelId and pays each level once', async () => {
  const app = createApplication(new MemoryRepository());
  await app.saveDraft(createStarterBlueprint());
  await app.manufacture({ blueprintId: 'starter', tankId: 't' });
  const first = await app.prepareLevel('t');
  assert.equal(first.level.id, FIRST_LEVEL.id);
  assert.equal((await app.profile()).campaign.currentLevelId, FIRST_LEVEL.id, 'the campaign position was not recorded');
  let run = transitionRun(first, { type: 'start' });
  for (const enemy of run.level.enemies) run = transitionRun(run, { type: 'enemy-destroyed', id: enemy.id });
  run = transitionRun(run, { type: 'base-destroyed' });
  assert.equal(run.status, 'victory');
  assert.equal(resultActions(run).find(action => action.id === 'next').enabled, true);
  const second = await app.prepareLevel('t', run.level.nextLevelId);
  assert.equal(second.level.id, SECOND_LEVEL.id);
  assert.equal(second.level.enemies.length, SECOND_LEVEL.enemies.length);
  assert.equal(Object.keys(second.level.enemyTemplates).sort().join(','), 'basic-infantry,river-guard,river-skirmisher');
  assert.equal((await app.profile()).campaign.currentLevelId, SECOND_LEVEL.id);
  const paid = await app.claimReward({ levelId: second.level.id, parts: second.level.reward.parts, unlockParts: second.level.reward.unlockParts });
  assert.equal(paid.claimed, true);
  assert.ok(paid.unlocked.includes('armor'), 'level 02 did not unlock the armour plate');
  const again = await app.claimReward({ levelId: second.level.id, parts: second.level.reward.parts });
  assert.equal(again.duplicate, true, 'replaying level 02 farmed the wallet');
  // The chain ends here until a third level exists.
  assert.equal(SECOND_LEVEL.nextLevelId, null);
  assert.equal(resultActions({ ...second, status: 'victory' }).find(action => action.id === 'next').enabled, false);
  await assert.rejects(app.prepareLevel('t', 'steel-journey-99'), /未知关卡/);
  assert.equal(LEVELS['steel-journey-02'], SECOND_LEVEL);
});
test('objectives are data: each kind decides victory on its own, and a time limit decides defeat', () => {
  const base = generateLevel('steel-journey-01');
  const levelWith = objectives => normalizeLevel({ ...structuredClone(base), objectives });
  const tank = { assessment: { valid: true } };
  // destroy-all 单独成立：炸掉基地不算赢。
  let state = transitionRun(createRun(tank, levelWith([{ kind: 'destroy-all' }])), { type: 'start' });
  assert.equal(objectivesMet(state), false);
  for (const enemy of state.level.enemies) state = transitionRun(state, { type: 'enemy-destroyed', id: enemy.id });
  assert.equal(state.status, 'victory', 'destroy-all alone must win once every enemy is down');
  // destroy-base 单独成立：全歼但不炸基地不算赢。
  let baseOnly = transitionRun(createRun(tank, levelWith([{ kind: 'destroy-base' }])), { type: 'start' });
  for (const enemy of baseOnly.level.enemies) baseOnly = transitionRun(baseOnly, { type: 'enemy-destroyed', id: enemy.id });
  assert.equal(baseOnly.status, 'running');
  baseOnly = transitionRun(baseOnly, { type: 'base-destroyed' });
  assert.equal(baseOnly.status, 'victory');
  // hold：守够秒数才赢，进度由战斗层喂。
  let hold = transitionRun(createRun(tank, levelWith([{ kind: 'hold', seconds: 5, position: [0, 0], radius: 10 }])), { type: 'start' });
  hold = transitionRun(hold, { type: 'hold-progress', seconds: 4 });
  assert.equal(hold.status, 'running');
  hold = transitionRun(hold, { type: 'hold-progress', seconds: 5 });
  assert.equal(hold.status, 'victory');
  // 限时：到点判负，且优先于同一步的胜利。
  let timed = transitionRun(createRun(tank, normalizeLevel({ ...structuredClone(base), timeLimit: 60 })), { type: 'start' });
  timed = transitionRun(timed, { type: 'tick', elapsed: 59 });
  assert.equal(timed.status, 'running');
  timed = transitionRun(timed, { type: 'tick', elapsed: 60 });
  assert.equal(timed.status, 'defeat');
  assert.equal(timed.defeatReason, 'timeout');
  // 旧存档只有 victory 两个布尔：normalizeLevel 推导出同样的 objectives。
  const legacy = normalizeLevel({ ...structuredClone(base), objectives: undefined, victory: { allEnemiesDestroyed: true, baseDestroyed: false } });
  assert.deepEqual(legacy.objectives, [{ kind: 'destroy-all' }]);
  assert.equal(legacy.timeLimit, null);
  assert.equal(LEVELS['steel-journey-02'].timeLimit, 480, 'level 02 must ship with its 8-minute limit');
});
test('the dossier leads with combat numbers: DPS, effective HP, TTK and range', () => {
  const infantry = evaluateTank(createStarterBlueprint('infantry'));
  const c = infantry.combat, s = infantry.stats;
  assert.ok(c.alpha > 20 && c.alpha <= 25, 'alpha ' + c.alpha);
  assert.equal(c.dps, Math.round(c.alpha * s.fireRate * 1000) / 1000);
  assert.equal(c.effectiveHealth, Math.round(s.maxHealth * (100 + s.defense) / 100 * 1000) / 1000);
  assert.equal(c.reload, Math.round(1000 / s.fireRate) / 1000);
  // 25 raw -> 22.7 after 10 defence -> 7 shots for a 140 HP target -> 6 s at 1 shot/s.
  assert.equal(c.shotsToKill, Math.ceil(140 / (c.alpha * 100 / 110)));
  assert.equal(c.ttk, Math.round((c.shotsToKill - 1) / s.fireRate * 1000) / 1000);
  // 160 m/s shell at the .32 rad elevation cap: ~1564 m of flat range (was ~397 m at 80 m/s).
  assert.ok(c.maxRange > 1400 && c.maxRange < 1700, 'max range ' + c.maxRange);
  const heavy = evaluateTank(createStarterBlueprint('heavy')).combat;
  assert.ok(heavy.effectiveHealth > c.effectiveHealth, 'heavy should survive more raw damage');
  assert.ok(heavy.dps < c.dps, 'heavy should trade rate for punch');
  const artillery = evaluateTank(createStarterBlueprint('artillery')).combat;
  assert.equal(artillery.direct, false, 'the mortar must be labelled as indirect fire');
  assert.ok(artillery.maxRange > 150);
  // The summary must not depend on part order, like the rest of the assessment.
  const shuffled = createStarterBlueprint('infantry');
  shuffled.parts = [...shuffled.parts].reverse();
  assert.deepEqual(evaluateTank(shuffled).combat, c);
});
