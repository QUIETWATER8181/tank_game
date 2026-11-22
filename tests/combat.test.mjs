import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplication, MemoryRepository, createStarterBlueprint, evaluateTank, generateLevel } from '../js/mode/index.mjs';
import { CombatSim, COMBAT, solveLaunchPitch, groundRange, followYaw } from '../js/three/combat.mjs';

// A flat, cover-free slice of level 01 so ballistics can be asserted without scenery.
async function bareRun({ enemies, spawn = [0, 0, 0], cover = [], zones = [], type = 'infantry' } = {}) {
  const app = createApplication(new MemoryRepository());
  await app.saveDraft(createStarterBlueprint(type, 'starter-' + type));
  await app.manufacture({ blueprintId: 'starter-' + type, tankId: 't' });
  const ready = await app.prepareFirstLevel('t');
  const level = structuredClone(ready.level);
  level.playerSpawn = spawn;
  level.map.cover = cover;
  level.map.zones = zones;
  if (enemies) level.enemies = enemies;
  return { ...ready, level };
}
const enemyAt = (id, position, extra = {}) => ({ id, templateId: 'basic-infantry', modelId: null, position, behavior: 'frontal', triggerZ: 0, ...extra });
const settle = (sim, ticks, input = {}) => { for (let index = 0; index < ticks && sim.active; index++) sim.fixedUpdate(1 / 60, input); };
// Put the barrel at the angle a gunner would dial in for this distance.
const aimAtDistance = (sim, distance) => {
  const pitch = solveLaunchPitch(distance, sim.player.weapon.launchSpeed, sim.player.weapon.gravity, 1.2 - 2.35);
  sim.player.pitchTarget = pitch;
  sim.player.pitch = pitch;
  return pitch;
};

test('launch pitch matches the documented low-angle solution', () => {
  const angle = solveLaunchPitch(60, 35, 9.8, 0);
  assert.ok(Math.abs(angle - 0.2499) < 0.01, '60 m pitch ' + angle);
  assert.equal(solveLaunchPitch(0, 35, 9.8, 0), 0);
  assert.ok(solveLaunchPitch(400, 35, 9.8, 0) > 0, 'out-of-range shots still return an angle');
});

test('a level shot is a real parabola: gravity applies and it lands at the physical range', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.fixedUpdate(1 / 60, { fire: true });
  const fired = sim.takeEvents().find(event => event.type === 'fired' && event.owner === 'player');
  assert.ok(fired, 'no shell was spawned');
  assert.ok(Math.abs(fired.pitch) < 1e-9, 'a level barrel must launch level (' + fired.pitch + ')');
  const shot = sim.projectiles.find(projectile => projectile.team === 'player');
  assert.ok(shot, 'the shell did not survive its first tick');
  assert.equal(shot.gravity, 9.8, 'a shell must be subject to gravity');
  const predicted = groundRange(shot.speed, 0, shot.position.y, shot.gravity).distance;
  assert.ok(predicted > 30 && predicted < 60, 'level range ' + predicted.toFixed(1) + ' m');
  const startZ = shot.position.z;
  let landed = null;
  for (let index = 0; index < 300 && !landed; index++) {
    sim.fixedUpdate(1 / 60, {});
    landed = sim.takeEvents().find(event => event.type === 'impact' && event.kind === 'ground');
  }
  assert.ok(landed, 'the shell never hit the ground');
  const travelled = landed.position.z - startZ;
  assert.ok(Math.abs(travelled - predicted) < 4, 'landed at ' + travelled.toFixed(1) + ' m, predicted ' + predicted.toFixed(1));
});

test('raising the barrel extends the range, monotonically', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  const ranges = [0, .05, .1, .15, .3].map(pitch => {
    sim.player.pitchTarget = pitch;
    sim.player.pitch = pitch;
    return sim.rangeNow();
  });
  for (let index = 1; index < ranges.length; index++) {
    assert.ok(ranges[index] > ranges[index - 1] + 5, 'range did not grow with elevation: ' + ranges.map(value => value.toFixed(0)).join(', '));
  }
  assert.ok(ranges[0] > 30 && ranges[0] < 55, 'level range ' + ranges[0].toFixed(1));
  assert.ok(ranges[4] > 170, 'high elevation should reach the far end of the corridor (' + ranges[4].toFixed(1) + ')');
});

test('elevation is limited per weapon and the wheel notch is exact', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  for (let index = 0; index < 200; index++) sim.nudgeElevation(COMBAT.elevation.step);
  assert.ok(Math.abs(sim.player.pitchTarget - .32) < 1e-9, 'cannon max elevation ' + sim.player.pitchTarget);
  for (let index = 0; index < 400; index++) sim.nudgeElevation(-COMBAT.elevation.step);
  assert.ok(Math.abs(sim.player.pitchTarget - -.06) < 1e-9, 'cannon min elevation ' + sim.player.pitchTarget);
  const artillery = new CombatSim({ run: await bareRun({ enemies: [], type: 'artillery' }), random: () => .5 });
  for (let index = 0; index < 400; index++) artillery.nudgeElevation(COMBAT.elevation.step);
  assert.ok(artillery.player.pitchTarget > 1, 'the mortar must be able to lob (' + artillery.player.pitchTarget + ')');
});

test('a shell fired with the solved elevation hits a target 100 m away', async () => {
  const run = await bareRun({ enemies: [enemyAt('far', [0, 0, 100], { triggerZ: 999 })] });
  const sim = new CombatSim({ run, random: () => .5 });
  aimAtDistance(sim, 100);
  settle(sim, 60, { fire: true });
  assert.equal(sim.shots, 1, 'expected one shot in the first second');
  settle(sim, 360, {});
  assert.ok(sim.hits >= 1, 'the ranged shot missed a stationary target at 100 m');
});

test('raising the mortar barrel produces a real high lob', async () => {
  const run = await bareRun({ enemies: [], type: 'artillery' });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.player.pitchTarget = 1;
  sim.player.pitch = 1;
  sim.fixedUpdate(1 / 60, { fire: true });
  const fired = sim.takeEvents().find(event => event.type === 'fired' && event.owner === 'player');
  assert.ok(fired, 'the mortar fired nothing');
  assert.ok(fired.pitch > .95, 'mortar elevation ' + fired.pitch);
  const shot = sim.projectiles.find(projectile => projectile.team === 'player');
  assert.ok(shot, 'the round did not survive its first tick');
  assert.ok(shot.velocity.y > 20, 'mortar did not launch upward (' + shot.velocity.y.toFixed(1) + ')');
  let apex = shot.position.y, landed = null;
  for (let index = 0; index < 900 && !landed; index++) {
    sim.fixedUpdate(1 / 60, {});
    apex = Math.max(apex, shot.position.y);
    landed = sim.takeEvents().find(event => event.type === 'impact')?.position || null;
  }
  assert.ok(apex > 20, 'mortar arc was too flat (apex ' + apex.toFixed(1) + ' m)');
  assert.ok(landed && landed.z > 90, 'the lob fell short (' + (landed ? landed.z.toFixed(0) : 'never landed') + ' m)');
});

test('the gun never leaves the hull heading', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  for (let index = 0; index < 90; index++) sim.fixedUpdate(1 / 60, { steer: 1 });
  assert.ok(Math.abs(sim.player.yaw) > .4, 'the hull did not turn');
  assert.equal(sim.player.turretYaw, 0, 'the turret must stay aligned with the hull');
  sim.fixedUpdate(1 / 60, { fire: true });
  const shot = sim.projectiles.find(projectile => projectile.team === 'player');
  assert.ok(shot, 'no shell');
  const heading = Math.atan2(shot.velocity.x, shot.velocity.z);
  assert.ok(Math.abs(Math.atan2(Math.sin(heading - sim.player.yaw), Math.cos(heading - sim.player.yaw))) < 1e-6, 'the shell did not follow the hull heading');
});

test('only A/D turns the hull — the camera heading never does', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  for (let index = 0; index < 90; index++) sim.fixedUpdate(1 / 60, { throttle: 1, face: .9, aim: { x: 90, z: 90 } });
  assert.ok(Math.abs(sim.player.yaw) < 1e-6, 'a stray look heading turned the hull (' + sim.player.yaw.toFixed(3) + ')');
  const steered = new CombatSim({ run, random: () => .5 });
  for (let index = 0; index < 60; index++) steered.fixedUpdate(1 / 60, { throttle: 1, steer: 1 });
  assert.ok(steered.player.yaw > .5, 'A/D did not turn the hull (' + steered.player.yaw.toFixed(2) + ')');
  const reverse = new CombatSim({ run, random: () => .5 });
  for (let index = 0; index < 60; index++) reverse.fixedUpdate(1 / 60, { throttle: 1, steer: -1 });
  assert.ok(reverse.player.yaw < -.5, 'the other A/D direction did not turn the hull');
});

test('the aim ring sits where the shell will actually land', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  for (const pitch of [0, .1, .2]) {
    sim.player.pitchTarget = pitch;
    sim.player.pitch = pitch;
    sim.fixedUpdate(1 / 60, {});
    const predicted = sim.rangeNow();
    const travelled = Math.hypot(sim.playerAim.x - sim.player.position.x, sim.playerAim.z - sim.player.position.z);
    assert.ok(Math.abs(travelled - predicted) < 4, 'ring at ' + travelled.toFixed(1) + ' m, gun says ' + predicted.toFixed(1));
  }
});

test('arcade tuning gives the starter tank game speeds', () => {
  const stats = evaluateTank(createStarterBlueprint('infantry')).stats;
  assert.ok(stats.moveSpeed >= 9 && stats.moveSpeed <= 13, 'moveSpeed ' + stats.moveSpeed + ' m/s');
  assert.ok(stats.turnSpeed >= 1.3 && stats.turnSpeed <= 2, 'turnSpeed ' + stats.turnSpeed + ' rad/s');
  assert.ok(stats.turretSpeed >= 2.2 && stats.turretSpeed <= 3, 'turretSpeed ' + stats.turretSpeed + ' rad/s');
  const heavy = evaluateTank(createStarterBlueprint('heavy')).stats;
  assert.ok(heavy.turnSpeed < stats.turnSpeed, 'heavy tank should still turn slower');
  assert.ok(heavy.moveSpeed < stats.moveSpeed, 'heavy tank should still move slower');
});

test('the chase camera eases after the hull instead of snapping to it', () => {
  const eased = followYaw(0, 1.2, .2);
  assert.ok(eased > 0 && eased < 1.2, 'camera did not ease (' + eased + ')');
  let yaw = 0;
  for (let index = 0; index < 120; index++) yaw = followYaw(yaw, 1.2, 1 / 60);
  assert.ok(Math.abs(1.2 - yaw) < .01, 'camera did not settle behind the hull (' + yaw + ')');
  assert.ok(followYaw(0, .1, 1 / 60) > 0, 'camera ignored a small hull turn');
});

test('damage always goes through damageAfterDefense and never goes negative', async () => {
  const run = await bareRun({ enemies: [enemyAt('road-1', [0, 0, 60])] });
  const sim = new CombatSim({ run, random: () => .5 });
  const enemy = sim.enemies[0];
  const expected = 25 * 100 / (100 + enemy.defense);
  const first = enemy.health;
  sim.damageUnit(enemy, 25);
  assert.ok(Math.abs(first - enemy.health - expected) < 1e-6, 'damage did not use the shared formula');
  let previous = enemy.health;
  for (let index = 0; index < 20; index++) {
    sim.damageUnit(enemy, 25);
    assert.ok(enemy.health <= previous && enemy.health >= 0);
    previous = enemy.health;
  }
  assert.equal(enemy.alive, false);
});

test('enemies stay idle until their trigger line, then open fire', async () => {
  const run = await bareRun({ enemies: [enemyAt('road-1', [0, 0, 40], { triggerZ: 30 })] });
  const sim = new CombatSim({ run, random: () => .5 });
  settle(sim, 180, {});
  assert.equal(sim.enemies[0].engaged, false, 'enemy engaged before the trigger');
  assert.equal(sim.projectiles.length, 0, 'enemy fired while idle');
  sim.player.position.z = 31;
  settle(sim, 240, {});
  assert.equal(sim.enemies[0].engaged, true);
  assert.ok(sim.projectiles.length > 0 || sim.player.health < sim.player.maxHealth, 'enemy never fired');
});

test('a destroyed unit reports exactly one rule event', async () => {
  const run = await bareRun({ enemies: [enemyAt('road-1', [0, 0, 40])] });
  const sim = new CombatSim({ run, random: () => .5 });
  const enemy = sim.enemies[0];
  sim.damageUnit(enemy, 9999);
  sim.damageUnit(enemy, 9999);
  const events = sim.takeEvents().filter(event => event.type === 'enemy-destroyed');
  assert.equal(events.length, 1);
  assert.equal(events[0].id, 'road-1');
});

test('clearing every enemy and the base ends the battle as a victory', async () => {
  const run = await bareRun({ enemies: [enemyAt('road-1', [0, 0, 40]), enemyAt('guard', [0, 0, 150], { behavior: 'guard' })] });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.damageUnit(sim.enemies[0], 9999);
  sim.checkOutcome();
  assert.equal(sim.active, true, 'one enemy and the base are still alive');
  sim.damageUnit(sim.enemies[1], 9999);
  sim.checkOutcome();
  assert.equal(sim.active, true, 'base still alive');
  sim.damageUnit(sim.base, 9999);
  sim.checkOutcome();
  assert.equal(sim.active, false);
  assert.equal(sim.outcome, 'victory');
  const types = sim.takeEvents().map(event => event.type);
  assert.ok(types.includes('base-destroyed') && types.includes('combat-end'));
  assert.equal(types.filter(type => type === 'enemy-destroyed').length, 2);
});

test('losing the player ends the battle as a defeat', async () => {
  const run = await bareRun({ enemies: [enemyAt('road-1', [0, 0, 40])] });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.damageUnit(sim.player, 9999);
  sim.checkOutcome();
  assert.equal(sim.outcome, 'defeat');
  assert.ok(sim.takeEvents().some(event => event.type === 'player-destroyed'));
});

test('solid cover stops a tank without letting it tunnel through', async () => {
  const run = await bareRun({ cover: [{ id: 'berm-mid', kind: 'berm', position: [0, 1.3, 20], size: [10, 2.6, 3], solid: true }] });
  const sim = new CombatSim({ run, random: () => .5 });
  settle(sim, 300, { throttle: 1 });
  assert.ok(sim.player.position.z < 18.6, 'tank went through the berm (z=' + sim.player.position.z.toFixed(2) + ')');
  assert.ok(sim.player.position.z > 12, 'tank stopped too early (z=' + sim.player.position.z.toFixed(2) + ')');
});

test('mud and rubble only change reachable speed, not the displayed stat', async () => {
  const run = await bareRun({ zones: [{ id: 'mud-left', kind: 'mud', position: [0, .01, 10], size: [20, 20], speedFactor: .45 }] });
  const sim = new CombatSim({ run, random: () => .5 });
  assert.equal(sim.zoneFactorAt(0, 10), .45);
  assert.equal(sim.zoneFactorAt(0, 60), 1);
  assert.equal(sim.player.moveSpeed, run.tank.assessment.stats.moveSpeed);
  settle(sim, 120, { throttle: 1 });
  assert.ok(sim.player.speed < sim.player.moveSpeed * .6, 'mud did not slow the tank down');
});

test('the shipped level keeps every cover inside the map and off the spawn', () => {
  const level = generateLevel();
  const halfWidth = level.map.width / 2;
  for (const cover of level.map.cover) {
    assert.ok(Math.abs(cover.position[0]) + cover.size[0] / 2 <= halfWidth + .01, cover.id + ' sticks out of the map');
    assert.ok(cover.position[2] + cover.size[2] / 2 < 180, cover.id + ' is past the level end');
  }
  for (const zone of level.map.zones) {
    const [x, , z] = zone.position, [w, d] = zone.size;
    const inside = Math.abs(level.playerSpawn[0] - x) <= w / 2 && Math.abs(level.playerSpawn[2] - z) <= d / 2;
    assert.equal(inside, false, zone.id + ' covers the player spawn');
  }
  assert.ok(level.map.width >= 36);
  assert.equal(level.map.generator, 'corridor-v2');
  assert.equal(COMBAT.baseHalf[0] * 2 >= 30, true);
});

test('enemy shells carry aim error instead of hitting every time', async () => {
  const run = await bareRun({ enemies: [enemyAt('road-1', [0, 0, 40], { triggerZ: 0 })] });
  let seed = .13;
  const random = () => { seed = (seed + .37) % 1; return seed; };
  const sim = new CombatSim({ run, random });
  settle(sim, 900, {});
  const angles = sim.takeEvents().filter(event => event.type === 'fired' && event.owner === 'road-1').map(event => event.angle);
  assert.ok(angles.length >= 2, 'expected several enemy shots, got ' + angles.length);
  assert.ok(Math.max(...angles) - Math.min(...angles) > 1e-4, 'enemy fire is laser-accurate');
});

test('ammo stores inside the base can still be hit before the base box', async () => {
  const app = createApplication(new MemoryRepository());
  await app.saveDraft(createStarterBlueprint());
  await app.manufacture({ blueprintId: 'starter', tankId: 't' });
  const ready = await app.prepareFirstLevel('t');
  const sim = new CombatSim({ run: ready, random: () => .5 });
  const ammo = sim.cover.find(cover => cover.explosive);
  assert.ok(ammo, 'level has no explosive cover');
  const hit = sim.hitTest({ position: { x: ammo.x, y: .8, z: ammo.z }, team: 'player' });
  assert.equal(hit?.kind, 'cover', 'the base box swallowed the ammo store');
  assert.equal(hit.cover, ammo);
  const baseHit = sim.hitTest({ position: { x: 0, y: .8, z: sim.base.position.z }, team: 'player' });
  assert.equal(baseHit?.kind, 'base');
});

test('sandbags take damage, then stop blocking movement', async () => {
  const run = await bareRun({ cover: [{ id: 'bag', kind: 'sandbag', position: [0, .45, 20], size: [8, .9, 1.4], solid: true }] });
  const sim = new CombatSim({ run, random: () => .5 });
  const bag = sim.cover.find(cover => cover.id === 'bag');
  assert.ok(Number.isFinite(bag.health) && bag.health > 0, 'sandbags should be destructible');
  sim.damageCover(bag, bag.health + 1);
  assert.equal(bag.alive, false);
  assert.ok(sim.takeEvents().some(event => event.type === 'cover-destroyed'));
  for (let index = 0; index < 240; index++) sim.fixedUpdate(1 / 60, { throttle: 1 });
  assert.ok(sim.player.position.z > 22, 'a destroyed sandbag still blocked the tank');
});

test('a destroyed enemy drops a repair crate the player can drive over', async () => {
  const run = await bareRun({ enemies: [enemyAt('road-1', [0, 0, 20])] });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.damageUnit(sim.enemies[0], 9999);
  assert.equal(sim.pickups.length, 1, 'no crate was dropped');
  sim.player.health = 40;
  sim.player.position.z = 20;
  sim.fixedUpdate(1 / 60, {});
  assert.ok(sim.player.health > 40, 'the crate did not heal the player');
  assert.equal(sim.pickups.length, 0, 'the crate was not consumed');
  assert.ok(sim.takeEvents().some(event => event.type === 'pickup'));
});

test('artillery support lands where the gun is pointing, then goes on cooldown', async () => {
  const run = await bareRun({ enemies: [enemyAt('road-1', [0, 0, 40], { triggerZ: 999 })] });
  // A deterministic barrage: every shell lands about a metre off the aim point.
  let calls = 0;
  const sim = new CombatSim({ run, random: () => { calls += 1; return calls % 2 ? .5 : .02; } });
  sim.fixedUpdate(1 / 60, {});
  assert.ok(Math.abs(sim.playerAim.z - 40) < 6, 'the level gun should point about 40 m out (' + sim.playerAim.z.toFixed(1) + ')');
  assert.equal(sim.callStrike(), true);
  assert.equal(sim.callStrike(), false, 'the strike was called twice without a cooldown');
  assert.ok(sim.strikeCooldown > 0);
  const health = sim.enemies[0].health;
  for (let index = 0; index < 240; index++) sim.fixedUpdate(1 / 60, {});
  assert.ok(sim.enemies[0].health < health, 'the barrage missed a stationary target');
  const events = sim.takeEvents();
  assert.ok(events.some(event => event.type === 'strike-called'));
  assert.ok(events.some(event => event.type === 'strike-impact'));
});
