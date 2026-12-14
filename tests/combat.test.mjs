import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplication, MemoryRepository, createStarterBlueprint, evaluateTank, generateLevel } from '../js/mode/index.mjs';
import { CombatSim, COMBAT, solveLaunchPitch, groundRange, followYaw, rayBoxT, cameraPitchFor, elevationGain } from '../js/three/combat.mjs';

const wrapAngle = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

// A flat, cover-free slice of level 01 so ballistics can be asserted without scenery.
async function bareRun({ enemies, spawn = [0, 0, 0], cover = [], zones = [], type = 'infantry', objectives = null, timeLimit = null } = {}) {
  const app = createApplication(new MemoryRepository());
  await app.saveDraft(createStarterBlueprint(type, 'starter-' + type));
  await app.manufacture({ blueprintId: 'starter-' + type, tankId: 't' });
  const ready = await app.prepareFirstLevel('t');
  const level = structuredClone(ready.level);
  level.playerSpawn = spawn;
  level.map.cover = cover;
  level.map.zones = zones;
  if (enemies) level.enemies = enemies;
  if (objectives) level.objectives = objectives;
  level.timeLimit = timeLimit;
  return { ...ready, level };
}
const enemyAt = (id, position, extra = {}) => ({ id, templateId: 'basic-infantry', modelId: null, position, behavior: 'frontal', triggerZ: 0, ...extra });
const settle = (sim, ticks, input = {}) => { for (let index = 0; index < ticks && sim.active; index++) sim.fixedUpdate(1 / 60, input); };
// Put the reticle on a ground point and let the gunner solve the elevation, the way the
// mouse does in the browser.
const aimAndSettle = (sim, distance, ticks = 45) => {
  sim.aimAt(sim.player.position.x, sim.player.position.z + distance);
  settle(sim, ticks, {});
  return sim.player.pitch;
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
  // Point the reticle at the distance a level barrel naturally reaches; the gunner then
  // solves a near-zero elevation on its own. (At 160 m/s that natural range is ~111 m; it was
  // ~55 m at 80 m/s and ~44 m at the original 58 m/s.)
  sim.aimAt(0, 111);
  settle(sim, 30, {});
  sim.fixedUpdate(1 / 60, { fire: true });
  const fired = sim.takeEvents().find(event => event.type === 'fired' && event.owner === 'player');
  assert.ok(fired, 'no shell was spawned');
  assert.ok(Math.abs(fired.pitch) < .02, 'a level barrel must launch level (' + fired.pitch + ')');
  const shot = sim.projectiles.find(projectile => projectile.team === 'player');
  assert.ok(shot, 'the shell did not survive its first tick');
  assert.equal(shot.gravity, 9.8, 'a shell must be subject to gravity');
  const predicted = groundRange(shot.speed, 0, shot.position.y, shot.gravity).distance;
  assert.ok(predicted > 80 && predicted < 140, 'level range ' + predicted.toFixed(1) + ' m');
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

test('pushing the reticle out extends the range and raises the barrel, monotonically', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  const pitches = [], ranges = [];
  for (const distance of [30, 60, 100, 150, 210]) {
    pitches.push(aimAndSettle(sim, distance));
    ranges.push(sim.rangeNow());
    assert.ok(Math.abs(ranges[ranges.length - 1] - distance) < 12, 'reticle at ' + distance + ' m solved a ' + ranges[ranges.length - 1].toFixed(0) + ' m shot');
  }
  for (let index = 1; index < ranges.length; index++) {
    assert.ok(ranges[index] > ranges[index - 1] + 5, 'range did not grow with the reticle: ' + ranges.map(value => value.toFixed(0)).join(', '));
    assert.ok(pitches[index] > pitches[index - 1], 'the barrel did not rise: ' + pitches.map(value => value.toFixed(2)).join(', '));
  }
  assert.ok(ranges[4] > 170, 'the far end of the corridor must be reachable (' + ranges[4].toFixed(1) + ')');
});

test('the solved elevation respects the per-weapon limits and the reticle range', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.aimAt(0, 400);
  assert.ok(sim.player.aimDistance <= COMBAT.aim.max + 1e-9, 'the reticle left the map (' + sim.player.aimDistance + ')');
  // At 80 m/s the 235 m reticle cap sits inside the gun's physical reach, so the solver never
  // needs the max clamp here; manual elevation can still drive the barrel to .32.
  const far = sim.solveAimPitch();
  assert.ok(far > 0 && far <= .32 + 1e-9, 'cannon elevation left the band (' + far + ')');
  sim.aimAt(0, 2);
  assert.ok(sim.player.aimDistance >= COMBAT.aim.min - 1e-9, 'the reticle came too close (' + sim.player.aimDistance + ')');
  assert.ok(Math.abs(sim.solveAimPitch() - -.15) < 1e-6, 'cannon min elevation ' + sim.solveAimPitch());
  const artillery = new CombatSim({ run: await bareRun({ enemies: [], type: 'artillery' }), random: () => .5 });
  artillery.aimAt(0, 200);
  assert.ok(artillery.solveAimPitch() > .4, 'the mortar must be able to lob (' + artillery.solveAimPitch() + ')');
});

test('a shell fired with the solved elevation hits a target 100 m away', async () => {
  const run = await bareRun({ enemies: [enemyAt('far', [0, 0, 100], { triggerZ: 999 })] });
  const sim = new CombatSim({ run, random: () => .5 });
  aimAndSettle(sim, 100);
  settle(sim, 60, { fire: true });
  assert.equal(sim.shots, 1, 'expected one shot in the first second');
  settle(sim, 360, {});
  assert.ok(sim.hits >= 1, 'the ranged shot missed a stationary target at 100 m');
});

test('the mortar pins its tube high and solves the charge, so the round lobs over cover', async () => {
  const run = await bareRun({ enemies: [], type: 'artillery' });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.aimAt(0, COMBAT.aim.max);
  settle(sim, 60, {});
  const weapon = sim.player.weapon;
  const aim = sim.solveAim();
  assert.ok(Math.abs(aim.pitch - weapon.fixedElevation) < 1e-6, 'the tube is not pinned (' + aim.pitch + ')');
  assert.ok(aim.speed > 20 && aim.speed <= weapon.launchSpeed + 1e-9, 'charge out of range (' + aim.speed + ')');
  sim.fixedUpdate(1 / 60, { fire: true });
  const fired = sim.takeEvents().find(event => event.type === 'fired' && event.owner === 'player');
  assert.ok(fired, 'the mortar fired nothing');
  assert.ok(fired.pitch > .3, 'mortar elevation ' + fired.pitch);
  const shot = sim.projectiles.find(projectile => projectile.team === 'player');
  assert.ok(shot, 'the round did not survive its first tick');
  assert.ok(shot.speed <= weapon.launchSpeed + 1e-9, 'the round did not carry the solved charge (' + shot.speed + ')');
  assert.ok(shot.velocity.y > 10, 'mortar did not launch upward (' + shot.velocity.y.toFixed(1) + ')');
  let apex = shot.position.y, landed = null;
  for (let index = 0; index < 900 && !landed; index++) {
    sim.fixedUpdate(1 / 60, {});
    apex = Math.max(apex, shot.position.y);
    landed = sim.takeEvents().find(event => event.type === 'impact')?.position || null;
  }
  assert.ok(apex > 15, 'mortar arc was too flat (apex ' + apex.toFixed(1) + ' m)');
  assert.ok(landed && landed.z > 90, 'the lob fell short (' + (landed ? landed.z.toFixed(0) : 'never landed') + ' m)');
});

test('aim assist pulls a near miss onto the tank, and only near it', async () => {
  const run = await bareRun({ enemies: [enemyAt('near', [0, 0, 100], { triggerZ: 999, behavior: 'guard' })] });
  const sim = new CombatSim({ run, random: () => .5 });
  // 3 m short of the hull: inside the magnet, so the aim point is pulled out onto the tank and
  // raised from the dirt to hull height.
  const pulled = sim.assistAim(0, 96.8, .3);
  assert.ok(pulled.distance > 97.5, 'the assist did not pull the aim onto the tank (' + pulled.distance.toFixed(1) + ')');
  assert.ok(Math.abs(pulled.height - COMBAT.aimPlaneY) < .9, 'the assist did not raise the aim (' + pulled.height + ')');
  // Far outside the radius nothing moves — this is the "looking up to extend the range" case.
  const clean = sim.assistAim(0, 60, .3);
  assert.equal(clean.distance, 60, 'the assist fired far from the tank');
  assert.equal(clean.height, .3, 'the assist changed a clean aim');
  // Cover blocks the magnet: the shell would hit the wall, so the aim must not be dragged past it.
  const blocked = await bareRun({
    enemies: [enemyAt('near', [0, 0, 100], { triggerZ: 999, behavior: 'guard' })],
    cover: [{ id: 'wall', kind: 'berm', position: [0, 1.45, 60], size: [12, 2.9, 2], solid: true }]
  });
  const wallSim = new CombatSim({ run: blocked, random: () => .5 });
  const throughWall = wallSim.assistAim(0, 96.8, .3);
  assert.equal(throughWall.distance, 96.8, 'the assist pulled the aim through a wall');
});

test('the mouse turns the turret, never the hull, and the shell leaves along the turret', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.turnAim(.6);
  settle(sim, 90, {});
  assert.equal(sim.player.yaw, 0, 'the mouse must not turn the hull');
  assert.ok(Math.abs(sim.player.turretYaw - .6) < .02, 'the turret did not slew onto the mouse (' + sim.player.turretYaw.toFixed(3) + ')');
  sim.fixedUpdate(1 / 60, { fire: true });
  const shot = sim.projectiles.find(projectile => projectile.team === 'player');
  assert.ok(shot, 'no shell');
  const heading = Math.atan2(shot.velocity.x, shot.velocity.z);
  assert.ok(Math.abs(wrapAngle(heading - (sim.player.yaw + sim.player.turretYaw))) < 1e-6, 'the shell did not follow the turret');
});

test('turning past the wrap boundary never reverses the heading', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  let previous = sim.player.aimYaw;
  for (let index = 0; index < 300; index++) {
    sim.turnAim(.05);
    const delta = Math.atan2(Math.sin(sim.player.aimYaw - previous), Math.cos(sim.player.aimYaw - previous));
    assert.ok(Math.abs(delta - .05) < 1e-6, 'heading jumped by ' + delta.toFixed(3) + ' at step ' + index);
    previous = sim.player.aimYaw;
  }
});

test('the aim ray ignores the player own hull, so a low cursor cannot aim point blank', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  const origin = { x: 0, y: 6.9, z: -13 };
  const length = Math.hypot(0, -.2, 1);
  const direction = { x: 0, y: -.2 / length, z: 1 / length };
  const hit = sim.aimPointAt(origin, direction);
  assert.ok(hit.hit, 'the ray hit nothing');
  assert.ok(hit.z > 16, 'the ray stopped on the player hull at z=' + hit.z.toFixed(1));
});

test('a hull turn holds the world aim and the turret counter-rotates', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.turnAim(.6);
  settle(sim, 90, {});
  const aim = sim.player.aimYaw;
  const before = wrapAngle(sim.player.yaw + sim.player.turretYaw);
  assert.ok(Math.abs(wrapAngle(before - aim)) < .02, 'the turret never reached the mouse heading');
  settle(sim, 60, { steer: 1 });
  assert.ok(Math.abs(sim.player.yaw) > .4, 'the hull did not turn');
  assert.ok(Math.abs(wrapAngle(sim.player.aimYaw - aim)) < 1e-9, 'the hull turn dragged the aim (' + sim.player.aimYaw.toFixed(3) + ' vs ' + aim.toFixed(3) + ')');
  const held = wrapAngle(sim.player.yaw + sim.player.turretYaw);
  assert.ok(Math.abs(wrapAngle(held - aim)) < .05, 'the turret did not counter-rotate (gun at ' + held.toFixed(3) + ', aim ' + aim.toFixed(3) + ')');
});

test('a tap just before the gun is loaded still fires', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.player.reload = .1;
  sim.fixedUpdate(1 / 60, { firePressed: true });
  assert.equal(sim.shots, 0, 'fired while the gun was still reloading');
  settle(sim, 12, {});
  assert.equal(sim.shots, 1, 'the buffered tap was dropped (' + sim.shots + ' shots)');
});

test('the reticle range is the distance to the aim point, so the gun and the ring agree', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  for (const distance of [30, 80, 150]) {
    const pitch = aimAndSettle(sim, distance);
    // The solved elevation must land the shell on the reticle, not on some dial value: the
    // ground range of the gun equals the reticle distance within the muzzle offset.
    assert.ok(Math.abs(sim.rangeNow() - distance) < 12, 'reticle at ' + distance + ' m solved ' + sim.rangeNow().toFixed(0) + ' m');
    assert.ok(Math.abs(sim.player.aimDistance - distance) < 1e-6, 'the reticle range wandered to ' + sim.player.aimDistance.toFixed(1));
    assert.ok(pitch > -.1 && pitch < .4, 'elevation ' + pitch.toFixed(3));
  }
  assert.equal(sim.player.yaw, 0, 'aiming turned the hull');
});

test('the view is free-look: the barrel never steers the camera', () => {
  const rest = cameraPitchFor(0);
  const raised = cameraPitchFor(.2);
  assert.ok(raised > rest, 'looking up did not raise the camera (' + rest.toFixed(3) + ' -> ' + raised.toFixed(3) + ')');
  // A straight 1:1 free-look offset. The old `pitchFollow` coupling (barrel x 0.7) is what made
  // the whole picture swing while aiming; the gunner owns the barrel now.
  assert.ok(Math.abs(raised - rest - .2) < 1e-9, 'camera pitch is not a straight free-look offset');
  assert.ok(Math.abs(rest - COMBAT.camera.pitchBase) < 1e-9, 'rest pitch is not pitchBase (' + rest + ')');
});

test('the elevation gain normalises every weapon to the same hand travel', () => {
  const cannon = { elevation: [-.06, .32] };
  const mortar = { elevation: [-.06, 1.1] };
  const cannonGain = elevationGain(cannon), mortarGain = elevationGain(mortar);
  assert.ok(mortarGain > cannonGain * 3, 'the mortar needs a faster gain than the cannon');
  const sweep = kind => {
    const weapon = kind === 'mortar' ? mortar : cannon;
    return (weapon.elevation[1] - weapon.elevation[0]) / elevationGain(weapon);
  };
  assert.ok(Math.abs(sweep('cannon') - COMBAT.control.elevationSweep) < 1e-6, 'cannon sweep is not normalised (' + sweep('cannon') + ')');
  assert.ok(Math.abs(sweep('mortar') - COMBAT.control.elevationSweep) < 1e-6, 'mortar sweep is not normalised (' + sweep('mortar') + ')');
});

test('manual elevation: the mouse raises the barrel and the range follows, without moving the hull', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.autoElevation = false;
  const lowRange = sim.rangeNow(), lowPitch = sim.player.pitch;
  for (let index = 0; index < 60; index++) sim.fixedUpdate(1 / 60, { pitchDelta: .004 });
  const highRange = sim.rangeNow(), highPitch = sim.player.pitch;
  assert.ok(highPitch > lowPitch + .1, 'mouse up did not raise the barrel (' + lowPitch.toFixed(3) + ' -> ' + highPitch.toFixed(3) + ')');
  assert.ok(highRange > lowRange + 15, 'raising the barrel did not extend the range (' + lowRange.toFixed(0) + ' -> ' + highRange.toFixed(0) + ')');
  assert.equal(sim.player.yaw, 0, 'adjusting height turned the hull');
  // Downwards is the same gesture reversed, and the band clamps at the weapon limit.
  for (let index = 0; index < 400; index++) sim.fixedUpdate(1 / 60, { pitchDelta: -.01 });
  assert.ok(Math.abs(sim.player.pitchTarget - COMBAT.elevation.min) < 1e-6 || Math.abs(sim.player.pitchTarget - (-.06)) < 1e-6,
    'the barrel did not clamp at the lower elevation limit (' + sim.player.pitchTarget + ')');
});

test('the turret slews at turretSpeed instead of snapping onto the mouse', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.turnAim(2);
  sim.fixedUpdate(1 / 60, {});
  const step = sim.player.turretSpeed / 60;
  assert.ok(sim.player.turretYaw <= step + 1e-9, 'the turret teleported (' + sim.player.turretYaw.toFixed(3) + ' > ' + step.toFixed(3) + ')');
  assert.ok(sim.player.turretYaw > 0, 'the turret did not move at all');
  settle(sim, 180, {});
  assert.ok(Math.abs(wrapAngle(sim.player.turretYaw - 2)) < .02, 'the turret never arrived');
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

test('the hull eases into a turn instead of snapping to full rate', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.fixedUpdate(1 / 60, { throttle: 1, steer: 1 });
  assert.ok(sim.player.yaw > 0 && sim.player.yaw < .03, 'first tick turned ' + sim.player.yaw.toFixed(3) + ' rad (should ramp)');
  for (let index = 0; index < 60; index++) sim.fixedUpdate(1 / 60, { throttle: 1, steer: 1 });
  assert.ok(Math.abs(sim.player.yawRate) > .7, 'the hull never reached its turn rate (' + sim.player.yawRate.toFixed(2) + ')');
  for (let index = 0; index < 30; index++) sim.fixedUpdate(1 / 60, { throttle: 1 });
  assert.ok(Math.abs(sim.player.yawRate) < .05, 'the hull kept turning after release (' + sim.player.yawRate.toFixed(3) + ')');
});

test('the hull accelerates over seconds and scrubs speed in a turn', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.fixedUpdate(1 / 60, { throttle: 1 });
  assert.ok(sim.player.speed > 0 && sim.player.speed < 1, 'first tick speed ' + sim.player.speed.toFixed(2));
  for (let index = 0; index < 60; index++) sim.fixedUpdate(1 / 60, { throttle: 1 });
  assert.ok(sim.player.speed > 7 && sim.player.speed < sim.player.moveSpeed, 'speed after 1 s ' + sim.player.speed.toFixed(2));
  // Two identical tanks, one straight and one in a full-lock turn: the turning one must be slower.
  const straight = new CombatSim({ run, random: () => .5 });
  const turning = new CombatSim({ run, random: () => .5 });
  for (let index = 0; index < 120; index++) {
    straight.fixedUpdate(1 / 60, { throttle: 1 });
    turning.fixedUpdate(1 / 60, { throttle: 1, steer: 1 });
  }
  assert.ok(turning.player.speed < straight.player.speed - .5, 'turning did not scrub speed (' + turning.player.speed.toFixed(2) + ' vs ' + straight.player.speed.toFixed(2) + ')');
});

test('the aim ring sits where the shell will actually land', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  for (const distance of [40, 90, 150]) {
    aimAndSettle(sim, distance);
    sim.fixedUpdate(1 / 60, {});
    const predicted = sim.rangeNow();
    const travelled = Math.hypot(sim.playerAim.x - sim.player.position.x, sim.playerAim.z - sim.player.position.z);
    // The muzzle sits 3.5 m ahead of the hull centre, so the ring is that much further out.
    assert.ok(Math.abs(travelled - predicted - 3.5) < 8, 'ring at ' + travelled.toFixed(1) + ' m, gun says ' + predicted.toFixed(1));
  }
});

test('the cursor raycast measures to the tank under it, not to the ground behind it', async () => {
  const run = await bareRun({ enemies: [enemyAt('target', [0, 0, 60], { triggerZ: 999 })] });
  const sim = new CombatSim({ run, random: () => .5 });
  const origin = { x: 0, y: 8, z: -10 };
  const target = { x: 0, y: 1.3, z: 60 };
  const length = Math.hypot(target.x - origin.x, target.y - origin.y, target.z - origin.z);
  const direction = { x: (target.x - origin.x) / length, y: (target.y - origin.y) / length, z: (target.z - origin.z) / length };
  const hit = sim.aimPointAt(origin, direction);
  assert.ok(hit.hit, 'the ray missed the tank');
  // The ray stops at the near face of the 8.8 m hull, not at its centre.
  assert.ok(hit.distance > length - 6 && hit.distance <= length + .5, 'hit at ' + hit.distance.toFixed(1) + ' m, expected about ' + length.toFixed(1));
  assert.ok(rayBoxT({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 0, y: 1, z: 5 }, [2, 1, 3]) !== null);
});

test('arcade tuning gives the starter tank game speeds', () => {
  const stats = evaluateTank(createStarterBlueprint('infantry')).stats;
  assert.ok(stats.moveSpeed >= 9 && stats.moveSpeed <= 13, 'moveSpeed ' + stats.moveSpeed + ' m/s');
  assert.ok(stats.turnSpeed >= .7 && stats.turnSpeed <= 1.1, 'turnSpeed ' + stats.turnSpeed + ' rad/s');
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

test('enemies open fire on sight instead of waiting behind a scripted line', async () => {
  const run = await bareRun({ enemies: [enemyAt('close', [0, 0, 60], { triggerZ: 999 })] });
  const sim = new CombatSim({ run, random: () => .5 });
  assert.ok(60 <= COMBAT.engage.range, 'the engagement range must cover a tank 60 m out');
  settle(sim, 60, {});
  assert.equal(sim.enemies[0].engaged, true, 'a tank 60 m away with a clear line must engage');
  settle(sim, 420, {});
  assert.ok(sim.projectiles.length > 0 || sim.player.health < sim.player.maxHealth, 'it engaged but never fired');
});

test('a tall berm blocks the sight line, so the enemy behind it stays idle until the player moves', async () => {
  const run = await bareRun({
    enemies: [enemyAt('hidden', [0, 0, 60], { triggerZ: 999 })],
    cover: [{ id: 'berm', kind: 'berm', position: [0, 2.25, 30], size: [24, 4.5, 4.5], solid: true }]
  });
  const sim = new CombatSim({ run, random: () => .5 });
  assert.equal(sim.hasLineOfSight(sim.player, sim.enemies[0]), false, 'the berm did not block sight');
  settle(sim, 120, {});
  assert.equal(sim.enemies[0].engaged, false, 'the enemy shot through a 4.5 m berm');
  sim.player.position.x = 26;
  assert.equal(sim.hasLineOfSight(sim.player, sim.enemies[0]), true, 'the flanking line is still blocked');
  settle(sim, 30, {});
  assert.equal(sim.enemies[0].engaged, true);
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
    assert.ok(cover.position[2] + cover.size[2] / 2 < level.map.length, cover.id + ' is past the level end');
  }
  for (const zone of level.map.zones) {
    const [x, , z] = zone.position, [w, d] = zone.size;
    const inside = Math.abs(level.playerSpawn[0] - x) <= w / 2 && Math.abs(level.playerSpawn[2] - z) <= d / 2;
    assert.equal(inside, false, zone.id + ' covers the player spawn');
  }
  assert.ok(level.map.width >= 60, 'the corridor must be at least 15 tank widths wide');
  assert.ok(level.map.length >= 220);
  assert.equal(level.map.generator, 'corridor-v4');
  assert.equal(COMBAT.baseHalf[0] * 2 >= 30, true);
});

test('solid cover is taller than the hull, so it reads as cover and blocks sight', () => {
  const level = generateLevel();
  const hullTop = 2; // hull centre 1.4 + half of 1.2
  const tall = level.map.cover.filter(cover => ['wreck', 'sandbag', 'berm', 'wall', 'building'].includes(cover.kind));
  assert.ok(tall.length >= 12, 'the level lost its cover');
  for (const cover of tall) {
    const top = cover.position[1] + cover.size[1] / 2;
    assert.ok(top >= hullTop + .2, cover.id + ' is only ' + top.toFixed(1) + ' m tall, shorter than the hull');
    assert.ok(top >= COMBAT.engage.sightHeight, cover.id + ' cannot block a sight line');
  }
});

test('every berm gap is wide enough for a 3.9 m-wide, 6.6 m-long tank', () => {
  const level = generateLevel();
  const tankWidth = 3.9, tankLength = 6.6;
  const berms = level.map.cover.filter(cover => cover.kind === 'berm').sort((a, b) => a.position[0] - b.position[0]);
  assert.equal(berms.length, 3, 'the berm should be split into three segments');
  const gaps = [];
  for (let index = 1; index < berms.length; index++) {
    const rightEdge = berms[index - 1].position[0] + berms[index - 1].size[0] / 2;
    const leftEdge = berms[index].position[0] - berms[index].size[0] / 2;
    gaps.push(leftEdge - rightEdge);
  }
  for (const gap of gaps) {
    assert.ok(gap >= tankWidth + 6, 'a ' + gap.toFixed(1) + ' m gap leaves no room to line up a ' + tankWidth + ' m tank');
  }
  // Driving through at a realistic angle needs the opening to beat the hull length too.
  assert.ok(Math.min(...gaps) > tankLength, 'the gaps are shorter than the hull');
});

test('the river level keeps its cover inside its own map, and only the bridge is dry', async () => {
  const level = generateLevel('steel-journey-02');
  const halfWidth = level.map.width / 2;
  for (const cover of level.map.cover) {
    assert.ok(Math.abs(cover.position[0]) + cover.size[0] / 2 <= halfWidth + .01, cover.id + ' sticks out of the map');
    assert.ok(cover.position[2] + cover.size[2] / 2 < level.map.length, cover.id + ' is past the level end');
  }
  for (const zone of level.map.zones) {
    const [x, , z] = zone.position, [w, d] = zone.size;
    const inside = Math.abs(level.playerSpawn[0] - x) <= w / 2 && Math.abs(level.playerSpawn[2] - z) <= d / 2;
    assert.equal(inside, false, zone.id + ' covers the player spawn');
  }
  const app = createApplication(new MemoryRepository());
  await app.saveDraft(createStarterBlueprint());
  await app.manufacture({ blueprintId: 'starter', tankId: 't' });
  const sim = new CombatSim({ run: await app.prepareLevel('t', 'steel-journey-02'), random: () => .5 });
  assert.equal(sim.zoneFactorAt(0, 116), 1, 'the bridge must be a dry crossing');
  assert.ok(sim.zoneFactorAt(-20, 116) < .4, 'the river must slow the tank down');
  assert.ok(sim.zoneFactorAt(20, 116) < .4, 'the far side of the river must slow the tank down too');
  assert.ok(sim.limits.z[1] >= sim.base.position.z, 'the arena ends before the base: ' + sim.limits.z[1] + ' < ' + sim.base.position.z);
  // Cliffs are terrain, not cover: they must never be destructible.
  for (const cliff of sim.cover.filter(entry => entry.kind === 'cliff')) assert.equal(cliff.health, Infinity, cliff.id + ' is destructible');
});

test('the sim feeds the rule layer: one tick per second, hold progress only inside the zone', async () => {
  const hold = [{ kind: 'hold', seconds: 3, position: [0, 0], radius: 10 }];
  const inside = new CombatSim({ run: await bareRun({ enemies: [], objectives: hold }), random: () => .5 });
  settle(inside, 120, {});
  const ticks = inside.takeEvents().filter(event => event.type === 'tick');
  assert.ok(ticks.length >= 2, 'expected a tick per second, got ' + ticks.length);
  // 整秒才喂一次：2 秒的模拟至少发出 0 s 与 1 s 两次，最后一次落在 1 s 附近。
  assert.ok(ticks.at(-1).elapsed >= 0.9, 'the tick must carry the elapsed time');
  assert.ok(ticks.every((tick, index) => index === 0 || tick.elapsed > ticks[index - 1].elapsed), 'ticks must be ordered');
  assert.ok(inside.holdSeconds >= 1.9, 'standing in the zone must accumulate hold time');
  // 站到区域外面：进度不再增长。
  const outside = new CombatSim({ run: await bareRun({ enemies: [], spawn: [0, 0, 60], objectives: hold }), random: () => .5 });
  settle(outside, 120, {});
  const holdEvents = outside.takeEvents().filter(event => event.type === 'hold-progress');
  assert.ok(holdEvents.length >= 1, 'hold progress must still be reported');
  assert.equal(holdEvents.at(-1).seconds, 0, 'outside the zone the progress must stay at zero');
});

test('a time limit ends the battle as a defeat, even with the field cleared', async () => {
  const sim = new CombatSim({ run: await bareRun({ enemies: [], timeLimit: 1 }), random: () => .5 });
  settle(sim, 120, {});
  assert.equal(sim.active, false, 'the sim should have stopped at the limit');
  assert.equal(sim.outcome, 'defeat');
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

test('a point-blank shot hits instead of spawning past the target', async () => {
  const run = await bareRun({ enemies: [enemyAt('point', [0, 0, 6], { triggerZ: 999 })] });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.aimAt(0, 6);
  settle(sim, 30, {});
  sim.fixedUpdate(1 / 60, { fire: true });
  settle(sim, 30, {});
  assert.ok(sim.enemies[0].health < sim.enemies[0].maxHealth, 'the shell left from the muzzle and never hit a tank 6 m away');
});

test('a wall inside the barrel length stops the shell instead of being shot through', async () => {
  // The muzzle sits 3.5 m in front of the hull, so a wall 2 m ahead is behind the spawn point.
  // Without a ray from the turret ring to the muzzle the shell appears on the far side of it.
  const run = await bareRun({
    enemies: [enemyAt('far', [0, 0, 40], { triggerZ: 999 })],
    cover: [{ id: 'nose', kind: 'wall', position: [0, 1.5, 2], size: [10, 3, 1], solid: true }]
  });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.aimAt(0, 40);
  settle(sim, 45, {});
  const wall = sim.cover[0];
  const before = wall.health;
  assert.equal(sim.preview.kind, 'cover', 'the reticle did not stop at the wall in front of the barrel');
  assert.ok(sim.preview.z < 3.2, 'the reticle sat past the wall (' + sim.preview.z.toFixed(1) + ' m)');
  sim.fixedUpdate(1 / 60, { fire: true });
  settle(sim, 60, {});
  assert.ok(wall.health < before, 'the shell spawned past a wall 2 m ahead');
  assert.equal(sim.enemies[0].health, sim.enemies[0].maxHealth, 'the shell went through the wall and hit the tank');
});

test('a tank sitting on the barrel is hit by the muzzle ray, not shot through', async () => {
  // Enemies have no hull-to-hull collision, so one can end up overlapping the player. Its box
  // contains the whole barrel, and the barrel ray is what makes the point-blank shot land.
  const run = await bareRun({ enemies: [enemyAt('hug', [0, 0, 1.5], { triggerZ: 999 })] });
  const sim = new CombatSim({ run, random: () => .5 });
  const enemy = sim.enemies[0];
  sim.aimAt(0, 1.5);
  settle(sim, 30, {});
  sim.fixedUpdate(1 / 60, { fire: true });
  settle(sim, 30, {});
  assert.ok(enemy.health < enemy.maxHealth, 'a tank overlapping the muzzle was never hit');
});

test('an enemy behind a wall steers around it instead of grinding in place', async () => {
  const run = await bareRun({
    enemies: [enemyAt('blocked', [0, 0, 50], { triggerZ: 0 })],
    cover: [{ id: 'long-wall', kind: 'wall', position: [0, 1.5, 20], size: [30, 3, 3], solid: true }]
  });
  const sim = new CombatSim({ run, random: () => .5 });
  const enemy = sim.enemies[0];
  assert.equal(sim.hasLineOfSight(enemy, sim.player), false, 'the wall did not block the line');
  settle(sim, 900, {});
  const lateral = Math.abs(enemy.position.x);
  assert.ok(lateral > 12 || sim.hasLineOfSight(enemy, sim.player), 'the enemy never got around a 30 m wall (x=' + enemy.position.x.toFixed(1) + ', z=' + enemy.position.z.toFixed(1) + ')');
  assert.ok(enemy.position.z < 30, 'the enemy never closed the distance at all (z=' + enemy.position.z.toFixed(1) + ')');
});

test('an enemy backs off when the player drives inside its holding range', async () => {
  const run = await bareRun({ enemies: [enemyAt('close', [0, 0, 10], { triggerZ: 0 })] });
  const sim = new CombatSim({ run, random: () => .5 });
  settle(sim, 150, {});
  const distance = Math.hypot(sim.enemies[0].position.x - sim.player.position.x, sim.enemies[0].position.z - sim.player.position.z);
  assert.ok(distance > 11.5, 'the enemy let the player sit on top of it (' + distance.toFixed(1) + ' m)');
});

test('the player can be caught in their own barrage', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  assert.equal(sim.callStrike(), true);
  for (const strike of sim.strikes) { strike.x = sim.player.position.x; strike.z = sim.player.position.z; }
  const before = sim.player.health;
  settle(sim, 180, {});
  assert.ok(sim.player.health < before, 'off-map artillery ignored friendly fire');
});

test('player death outranks a simultaneous victory in the same tick', async () => {
  const run = await bareRun({ enemies: [enemyAt('last', [0, 0, 40])] });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.damageUnit(sim.enemies[0], 9999);
  sim.damageUnit(sim.base, 9999);
  sim.damageUnit(sim.player, 9999);
  sim.checkOutcome();
  assert.equal(sim.outcome, 'defeat', 'a base kill must not rescue a dead player');
});

test('an impact point is assigned to hull, tracks, turret or weapon', async () => {
  const run = await bareRun({ enemies: [enemyAt('target', [0, 0, 40], { triggerZ: 999 })] });
  const sim = new CombatSim({ run, random: () => .5 });
  const enemy = sim.enemies[0];
  enemy.yaw = 0;
  assert.equal(sim.sectionAt(enemy, { x: 0, y: 1, z: 43 }), 'hull', 'front hull');
  assert.equal(sim.sectionAt(enemy, { x: 1.8, y: .8, z: 40 }), 'tracks', 'low side hit');
  assert.equal(sim.sectionAt(enemy, { x: 0, y: 2.5, z: 40.4 }), 'turret', 'turret roof');
  assert.equal(sim.sectionAt(enemy, { x: 0, y: 2.3, z: 43 }), 'weapon', 'gun barrel');
});

test('a thrown track slows the tank and a broken turret stops traversing', async () => {
  const run = await bareRun({ enemies: [] });
  const healthy = new CombatSim({ run, random: () => .5 });
  const damaged = new CombatSim({ run, random: () => .5 });
  const player = damaged.player;
  const side = { x: 1.8, y: .8, z: player.position.z };
  player.parts.tracks.health = 1;
  damaged.damageUnit(player, 20, side);
  assert.equal(player.parts.tracks.broken, true, 'the track did not break');
  const events = damaged.takeEvents();
  assert.ok(events.some(event => event.type === 'part-destroyed' && event.part === 'tracks'), 'no part-destroyed event');
  assert.ok(events.some(event => event.type === 'hit' && event.section === 'tracks'), 'the hit did not name the track');
  for (let index = 0; index < 120; index++) { healthy.fixedUpdate(1 / 60, { throttle: 1 }); damaged.fixedUpdate(1 / 60, { throttle: 1 }); }
  assert.ok(damaged.player.position.z < healthy.player.position.z * .6,
    'a broken track did not slow the tank (' + damaged.player.position.z.toFixed(1) + ' vs ' + healthy.player.position.z.toFixed(1) + ')');
  assert.ok(damaged.turnFactor(player) < .8 && damaged.mobilityFactor(player) < .5, 'track damage did not reduce mobility');

  const jammed = new CombatSim({ run, random: () => .5 });
  const tank = jammed.player;
  tank.parts.turret.health = 1;
  jammed.damageUnit(tank, 20, { x: 0, y: 2.5, z: tank.position.z + .4 });
  assert.equal(tank.parts.turret.broken, true, 'the turret did not jam');
  jammed.turnAim(1.2);
  settle(jammed, 180, {});
  assert.equal(tank.turretYaw, 0, 'a jammed turret kept traversing (' + tank.turretYaw.toFixed(3) + ')');
});

test('a destroyed weapon cannot fire, and a repair crate patches broken sections', async () => {
  const run = await bareRun({ enemies: [] });
  const sim = new CombatSim({ run, random: () => .5 });
  const player = sim.player;
  player.parts.weapon.health = 1;
  sim.damageUnit(player, 20, { x: 0, y: 2.3, z: player.position.z + 3 });
  assert.equal(player.parts.weapon.broken, true, 'the gun did not break');
  sim.fixedUpdate(1 / 60, { fire: true });
  assert.equal(sim.shots, 0, 'a destroyed gun still fired');
  assert.equal(sim.projectiles.length, 0);
  const repaired = sim.repairParts(player, 1);
  assert.ok(repaired.includes('weapon'), 'the repair did not list the gun');
  assert.equal(player.parts.weapon.broken, false, 'the gun stayed broken after a full repair');
  sim.fixedUpdate(1 / 60, { fire: true });
  assert.equal(sim.shots, 1, 'the repaired gun did not fire');
});

test('the player mortar detonates on contact instead of waiting out a delayed blast', async () => {
  // `guard` keeps the target parked: a high-arc round spends ~5 s in the air and a moving hull
  // would simply drive out from under it (that is the weapon's known trade-off, not this test).
  const run = await bareRun({ enemies: [enemyAt('far', [0, 0, 100], { triggerZ: 999, behavior: 'guard' })], type: 'artillery' });
  const sim = new CombatSim({ run, random: () => .5 });
  aimAndSettle(sim, 100);
  sim.fixedUpdate(1 / 60, { fire: true });
  const before = sim.enemies[0].health;
  let impact = null;
  for (let index = 0; index < 900 && !impact; index++) {
    sim.fixedUpdate(1 / 60, {});
    impact = sim.takeEvents().find(event => event.type === 'impact') || null;
  }
  assert.ok(impact, 'the player mortar never impacted');
  // Same tick as the impact: no pending queue, damage already applied. A 2.5 s wait on your own
  // hit read as "伤害有延迟" in the 2026-12-13 playtest.
  assert.equal(sim.pendingImpacts.length, 0, 'the player mortar still queued a delayed blast');
  assert.ok(sim.enemies[0].health < before, 'the player mortar did not damage on contact');
});

test('an enemy mortar round still telegraphs its landing point before the delayed blast', async () => {
  const run = await bareRun({ enemies: [enemyAt('far', [0, 0, 60], { triggerZ: 999 })] });
  const sim = new CombatSim({ run, random: () => .5 });
  sim.enemies[0].reload = 999;
  // A mortar round already over the player: straight down, so the landing point is the hull.
  sim.projectiles.push({
    id: 999, owner: 'far', team: 'enemy',
    position: { x: 0, y: 2.35, z: 0 }, velocity: { x: 0, y: 0, z: 0 },
    gravity: 9.8, speed: 0, life: 10, damage: 30, blastRadius: 7, kind: 'mortar', impactDelay: 2.5
  });
  let warning = null;
  for (let index = 0; index < 180 && !warning; index++) {
    sim.fixedUpdate(1 / 60, {});
    warning = sim.takeEvents().find(event => event.type === 'impact-warning') || null;
  }
  assert.ok(warning, 'the enemy mortar never telegraphed its landing point');
  assert.ok(Math.abs(warning.delay - 2.5) < 1e-6, 'impact delay ' + warning.delay);
  assert.equal(sim.pendingImpacts.length, 1, 'the round did not wait for the delay');
  const before = sim.player.health;
  settle(sim, 120, {});
  assert.equal(sim.player.health, before, 'the enemy mortar detonated before the delay elapsed');
  settle(sim, 60, {});
  assert.ok(sim.player.health < before, 'the delayed enemy blast never landed');
  assert.equal(sim.pendingImpacts.length, 0, 'the pending impact was not cleared');
});

test('two engaged tanks split into opposite wings instead of stacking on one line', async () => {
  const run = await bareRun({ enemies: [enemyAt('left-wing', [0, 0, 60]), enemyAt('right-wing', [4, 0, 62])] });
  const sim = new CombatSim({ run, random: () => .5 });
  settle(sim, 900, {});
  const [first, second] = sim.enemies;
  assert.equal(first.engaged && second.engaged, true, 'the wing pair never engaged');
  assert.ok(Math.sign(first.position.x) !== Math.sign(second.position.x),
    'both tanks picked the same side (' + first.position.x.toFixed(1) + ' / ' + second.position.x.toFixed(1) + ')');
  assert.ok(Math.abs(first.position.x) > 4 && Math.abs(second.position.x) > 4, 'the wings never left the centre line');
  assert.ok(Math.hypot(first.position.x - second.position.x, first.position.z - second.position.z) > 8, 'the pair stayed on top of each other');
});

test('an engaged tank hides behind cover while reloading, then peeks out and fires', async () => {
  const run = await bareRun({
    enemies: [enemyAt('hidden', [0, 0, 50], { triggerZ: 0 })],
    cover: [{ id: 'shield', kind: 'wall', position: [0, 1.5, 35], size: [16, 3, 2], solid: true }]
  });
  const sim = new CombatSim({ run, random: () => .5 });
  const enemy = sim.enemies[0];
  assert.equal(sim.hasLineOfSight(enemy, sim.player), false, 'the wall did not block the sight line');
  assert.ok(sim.coverPlanFor(enemy), 'no cover plan was found next to the enemy');
  const phases = new Set();
  let fired = 0;
  for (let index = 0; index < 1200; index++) {
    sim.fixedUpdate(1 / 60, {});
    phases.add(enemy.coverPhase);
    fired += sim.takeEvents().filter(event => event.type === 'fired' && event.owner === 'hidden').length;
  }
  assert.ok(enemy.coverPlan, 'the enemy dropped its cover plan');
  assert.ok(phases.has('hide') && phases.has('peek'), 'the enemy never alternated hide/peek (' + [...phases].join(',') + ')');
  assert.ok(fired >= 1, 'the enemy never fired from its peek point');
  assert.ok(Math.abs(enemy.position.x) > 5, 'the enemy never moved out to the side of the wall (' + enemy.position.x.toFixed(1) + ')');
});
