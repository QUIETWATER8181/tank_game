import * as THREE from 'three';
import { damageAfterDefense, objectivesMet } from '../mode/campaign.mjs';
import { terrainHeightAt } from '../mode/terrain.mjs';
import { smokeColumn, smokeTexture } from './level-scene.mjs';
import { createRadio, strikeCallLine, strikeImpactLine, RADIO_LINES } from './radio.mjs';
import { createSfx } from './sfx.mjs';

// Combat is split in two: CombatSim is pure math (no Three.js objects) so it can be unit
// tested in Node, and createCombat wires it to the scene, camera, input and HUD.
// Win/lose is still decided by transitionRun in js/mode/campaign.mjs — the simulation only
// emits the four events that state machine understands.
//
// Aiming model (2026-11-23, fifth pass). Fourth pass put the reticle on a ground point that
// the camera did not look along, so the crosshair wandered over the screen and the vertical
// axis doubled as a range dial. That reads as "too sensitive" and, worse, the cursor
// fallback could put the aim point *behind* the hull, where the turret snapped 180° — the
// "mouse sometimes moves backwards" report.
//
// This pass is the conventional third-person tank camera:
//
// - The crosshair is the centre of the screen. The camera looks along the gun heading and
//   pitches to the aim distance, so the centre pixel is always the aim point.
// - Mouse X rotates the heading (`aimYaw`, world space); mouse Y walks the aim distance on a
//   log scale with an acceleration curve (slow = fine, fast flick = travel). Zoom is FOV-free
//   orbit distance and never changes the shot.
// - A/D turn the hull and add the same delta to `aimYaw`: the view is attached to the tank,
//   so driving stays readable, but the mouse always owns the heading directly.
// - The turret slews onto `aimYaw` at `turretSpeed` and the gunner solves the launch
//   elevation for the aim distance, exactly like the enemy AI does. The impact ring shows
//   the true landing point while the turret is still catching up.
// - Every shell is still a real projectile: fixed muzzle velocity, gravity 9.8.

export const COMBAT = Object.freeze({
  tick: 1 / 60,
  hitRadius: .35,
  groundY: .12,
  aimPlaneY: 1.2,
  maxProjectiles: 48,
  tankHalf: [2, 1.3, 4.4],
  baseHalf: [23, 3, 11],
  // Reticle range band. The distance itself always comes from the ray under the reticle, so
  // there is no dial to get out of sync with the shot.
  aim: Object.freeze({ min: 12, max: 235, fallback: 45, height: .3 }),
  // Enemies engage on sight, not on a scripted trigger line: a tank 60 m away that just
  // stands there is the single most "not a real game" thing in the level.
  engage: Object.freeze({ range: 100, sightHeight: 2.2 }),
  // Movement intent. Enemies used to drive straight at the player and let the collision
  // resolver slide them along a berm, which read as "the AI is stuck on the wall". They now
  // probe a heading, steer around cover, push forward when the sight line is lost, and back
  // off if the player closes inside `holdNear`.
  enemy: Object.freeze({
    holdFar: 26, holdNear: 14, advance: .55, push: .7, reverse: .45, probe: 9, stuckTime: .8, backoff: .7,
    // Cover use and flanking (2026-12-13). A tank that has been seen looks for a solid box
    // within `coverRange`, hides behind it while reloading and pulls out to the side to shoot.
    // Two or more engaged tanks split into opposite wings instead of driving into one another.
    coverRange: 26, coverThink: 1.6, coverHideReload: .65, coverReach: 1.6,
    flankMin: 2, flankOffset: 15,
    // The player's hull was slowed for feel (ARCADE.turn 4.2 -> 2.4); the AI keeps its old
    // traverse so the cover/flank choreography is unchanged (0.911 * 1.75 ~= 1.59 rad/s).
    turnScale: 1.75
  }),
  // Kept for the weapon clamp and for tests: per-weapon limits live in PROJECTILES.
  elevation: Object.freeze({ speed: .3, step: .01, min: -.15, max: 1.2 }),
  arenaX: 31.4,
  // Near edge only; the far edge is derived from `map.length` (level 01: 240 - 4 = 236, which is
  // the value this constant used to hold). Keep it in sync with the level's own length.
  arenaZ: [-2, 236],
  // Aim assist (2026-12-13 playtest: "加一点微量索敌吸附"). The pull is anchored to the IMPACT
  // POINT, not to the view: a tank is only magnetised when the shell would already land within
  // `radius` of it, so looking up to extend the range never drags the aim onto a tank that
  // happens to be straight ahead. Cover still blocks (line of sight required) and the pull fades
  // to zero at the edge, so the reticle feels sticky rather than stolen.
  assist: Object.freeze({ radius: 5.5, strength: .35, minRange: 8 }),
  pickup: Object.freeze({ heal: .28, radius: 3.4, life: 26 }),
  strike: Object.freeze({ cooldown: 18, shells: 5, spread: 8, radius: 5.5, damage: 30, first: .8, gap: .34 }),
  // Sectional damage (2026-12-13). The hull is still the main health pool; tracks, turret
  // and weapon are separate pools that break on their own. A hit is assigned to a section
  // by where it landed (`sectionAt`), so a side shot can throw a track and a turret-roof
  // hit can jam the traverse. Broken sections are repaired by the repair crate.
  part: Object.freeze({
    fractions: Object.freeze({ tracks: .5, turret: .45, weapon: .3 }),
    trackSpeed: .28, trackTurn: .55, directShare: 1, blastShare: .5, repair: .3
  }),
  camera: Object.freeze({
    // Orbit distance in metres behind the hull; the height is a fixed fraction of it, so the
    // tank keeps the same screen size across the zoom ladder. One wheel notch (or Q/E) steps
    // one rung. 55° vertical FOV is what makes a 3.9 m-wide hull read as a vehicle instead of
    // a wall — the old 42° frame put the tank across a third of the screen.
    //
    // 2026-12-01: lowered and pulled in (21 m / 6.9 m read as a drone shot) and the pitch was
    // slaved to the barrel — that coupling is gone, see `lookSensitivity` below.
    // 2026-12-13 playtest: the rig sat so low (4.3 m at 18 m) that the player's own turret
    // covered the reticle and the enemy 60 m out. Raised and pulled back a rung — the tank now
    // clears the centre of the frame. The look direction is still nearly level (`pitchBase`),
    // so this reads as a shoulder view, not the old "drone" shot.
    zoom: [24, 20, 16, 13], zoomDefault: 1, heightRatio: .30,
    yawLambda: 26, positionLambda: 14, pitchLambda: 9, entryTime: .6,
    // Gun mode (the default) pitch is FREE-LOOK, decoupled from the barrel (2026-12-13 playtest:
    // the old `pitchFollow 0.7` dragged the whole picture up and down while aiming, which is what
    // read as "视角难受"). Mouse Y now tilts the view; the centre ray picks the target and the
    // gunner solves the barrel for it. `lookMin` stops the ray from landing behind the hull.
    lookSensitivity: .0012, lookMin: -.18, lookMax: .25,
    // Rest look-down for gun mode: 4.3 m up and 18 m back, so -0.05 rad puts the centre ray on
    // the ground ~70 m out and keeps the horizon in the upper third of the frame.
    pitchBase: -.05,
    // 0.0012 rad/px ≈ one screen width (1400 px) = 96°, i.e. roughly 1:1 with the 55° vertical
    // / ~85° horizontal frame. The previous 0.0024 was twice that and read as twitchy.
    sensitivity: .0012, shakeDecay: 7,
    // Hull camera (`V`): the chase camera rides the hull heading with a soft lag, so driving
    // reads like a vehicle. The gun stays world-locked, which means the reticle drifts off
    // centre — that is the decoupled-turret trade, and why this is opt-in, not the default.
    hullYawLambda: 7, hullPitchFollow: .25
  }),
  // Aiming and camera contract (2026-12-01). The camera rides the gun heading: mouse X turns
  // the gun in world space, A/D turns only the hull — the turret counter-rotates at its own
  // traverse speed, so the gun stays on its target while the tank steers.
  //
  // Mouse Y drives the BARREL ELEVATION directly (not the camera). The old model solved the
  // elevation from wherever the crosshair's ground ray landed, which put the whole 45–150 m
  // range into ~58 px of hand travel and left a dead band at the top 212–235 m where the
  // reticle could go but the shell could not. `elevationSweep` normalises the gain so one full
  // barrel sweep is the same hand travel for every weapon (a 63° mortar and a 18° gun).
  control: Object.freeze({
    elevationSweep: 1100,
    // A tap that lands just before the gun is loaded still fires, instead of being swallowed.
    fireBuffer: .14,
    // Hull turn weight (2026-12-13): the yaw rate eases in and out instead of snapping to
    // `turnSpeed` on the first tick, so a heavy tank reads as heavy.
    yawAccel: 9,
    // A tracked vehicle bleeds speed while it turns; full-lock costs `turnLoss` per second.
    turnLoss: .22,
    // Arcade engine model. The reference tank games ramp to top speed over seconds, not over
    // a few frames: accel 1.8 reaches 95% in ~1.7 s, braking is quicker, coasting is slow.
    accelRate: 1.8, brakeRate: 2.8, coastRate: .9,
    // Camera pitch kick per shot; decays with `recoil` in the render loop.
    recoilKick: .05
  })
});

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const damp = (from, to, lambda, dt) => from + (to - from) * (1 - Math.exp(-lambda * dt));

// Low-angle ballistic solution: the launch angle that puts a projectile of this speed on a
// target distance away and height above the muzzle. Used by the enemy AI, which has to
// range its gun automatically the same way a player does by hand.
export function solveLaunchPitch(distance, speed, gravity = 9.8, height = 0) {
  const d = Math.max(0, Number(distance) || 0);
  const v2 = speed * speed;
  if (d < 1e-4) return height > 0 ? Math.PI / 2 : 0;
  const discriminant = v2 * v2 - gravity * (gravity * d * d + 2 * height * v2);
  if (discriminant < 0) return Math.PI / 4; // out of range: best effort, caller clamps
  return Math.atan2(v2 - Math.sqrt(discriminant), gravity * d);
}
// The other half of the mortar solution: with the tube pinned at a high elevation, the CHARGE
// (muzzle speed) is what sets the range — `v² = g·d² / (2cos²θ·(d·tanθ − h))`. This is how a
// real mortar works, and it is what makes the high arc possible: solving for speed at 45° gives
// a shell that climbs over a 3 m wall 10 m away and comes down almost vertically, instead of
// the shallow low-angle lob a fixed-speed solve produces. Returns `null` when the geometry has
// no solution (target above the apex line) so callers can fall back to the maximum charge.
export function solveLaunchSpeed(distance, pitch, height = 0, gravity = 9.8) {
  const d = Math.max(0, Number(distance) || 0);
  if (d < 1e-4) return 0;
  const cos = Math.cos(pitch);
  const drop = 2 * cos * cos * (d * Math.tan(pitch) - (Number(height) || 0));
  if (!(drop > 1e-6)) return null;
  return Math.sqrt(gravity * d * d / drop);
}
// Where a shot from height at pitch hits flat ground, and how long it takes. This is the
// number the HUD shows as range and the number the barrage uses as its target.
export function groundRange(speed, pitch, height, gravity = 9.8) {
  const vy = Math.sin(pitch) * speed, vx = Math.cos(pitch) * speed;
  const vertical = Math.max(0, height);
  const time = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * gravity * vertical))) / gravity;
  return { time: Math.max(0, time), distance: Math.max(0, vx * time) };
}
// Chase-camera heading: a damped follow, not a rigid lock, so a hull turn reads as weight
// instead of a snap. Keeping this pure makes the camera feel testable in Node.
export function followYaw(current, target, dt, { lambda = COMBAT.camera.yawLambda } = {}) {
  const error = wrap(target - current);
  return wrap(current + error * (1 - Math.exp(-lambda * Math.max(0, dt))));
}
// Steering assist as a pure function so the rule is testable: while the player is not aiming
// (no mouse travel for `delay` seconds and not firing), a hull turn carries the gun heading
// with it. Aiming wins — the gun stays on its world bearing the moment the mouse moves.
// Gun-mode camera pitch for a given free-look offset. The barrel is deliberately absent: the
// gunner solves it, and letting it steer the view was the "the whole picture swings while I aim"
// report. Exported so the invariant is testable without a browser camera.
export function cameraPitchFor(lookPitch = 0) {
  const cam = COMBAT.camera;
  return cam.pitchBase + (Number.isFinite(lookPitch) ? lookPitch : 0);
}
// How many radians of barrel travel one pixel of vertical mouse movement buys. Normalised so a
// full sweep of the weapon's elevation band is always `elevationSweep` pixels of hand travel —
// otherwise a 63° mortar and an 18° gun would need wildly different gestures for the same feel.
export function elevationGain(weapon) {
  const span = weapon && Array.isArray(weapon.elevation) ? Math.max(.01, weapon.elevation[1] - weapon.elevation[0]) : .38;
  return span / COMBAT.control.elevationSweep;
}
// Enemies aim themselves: solve the angle that lands on the player, then let the sim apply
// the same gravity every shell gets.
export function solveShot(weapon, origin, point) {
  const distance = Math.hypot(point.x - origin.x, point.z - origin.z);
  const height = point.y - origin.y;
  if (weapon.fixedElevation) {
    // High-arc weapon: the tube stays at its fixed elevation and the charge is solved instead.
    const pitch = clamp(weapon.fixedElevation, -.2, 1.2);
    const charge = solveLaunchSpeed(distance, pitch, height, weapon.gravity);
    return { speed: charge === null ? weapon.launchSpeed : clamp(charge, 8, weapon.launchSpeed), pitch };
  }
  return { speed: weapon.launchSpeed, pitch: clamp(solveLaunchPitch(distance, weapon.launchSpeed, weapon.gravity, height), -.2, 1.2) };
}
// Distance from a point to an axis-aligned footprint in the XZ plane.
function footprintDistance(x, z, box) {
  return Math.hypot(Math.max(Math.abs(x - box.x) - box.half[0], 0), Math.max(Math.abs(z - box.z) - box.half[2], 0));
}
function insideTank(point, unit, radius) {
  const half = unit.half;
  const cos = Math.cos(unit.yaw), sin = Math.sin(unit.yaw);
  const dx = point.x - unit.position.x, dz = point.z - unit.position.z;
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  return Math.abs(lx) <= half[0] + radius && Math.abs(lz) <= half[2] + radius
    && point.y >= (unit.position.y || 0) - radius && point.y <= (unit.position.y || 0) + half[1] * 2 + radius;
}
function insideBase(point, unit, radius) {
  return Math.abs(point.x - unit.position.x) <= unit.half[0] + radius
    && Math.abs(point.z - unit.position.z) <= unit.half[2] + radius
    && point.y >= unit.position.y - unit.half[1] - radius
    && point.y <= unit.position.y + unit.half[1] + radius;
}
// Ray vs a yawed box (slab test in the box's own frame). The reticle raycast uses it so a
// cursor aimed at a tank reports the distance to that tank instead of the ground behind it.
export function rayBoxT(origin, direction, center, half, yaw = 0) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const ox = (origin.x - center.x) * cos - (origin.z - center.z) * sin;
  const oz = (origin.x - center.x) * sin + (origin.z - center.z) * cos;
  const dx = direction.x * cos - direction.z * sin;
  const dz = direction.x * sin + direction.z * cos;
  let near = 0, far = Infinity;
  const axes = [[ox, dx, half[0]], [origin.y - center.y, direction.y, half[1]], [oz, dz, half[2]]];
  for (const [offset, slope, extent] of axes) {
    if (Math.abs(slope) < 1e-6) { if (Math.abs(offset) > extent) return null; continue; }
    let t1 = (-extent - offset) / slope, t2 = (extent - offset) / slope;
    if (t1 > t2) { const swap = t1; t1 = t2; t2 = swap; }
    if (t1 > near) near = t1;
    if (t2 < far) far = t2;
    if (near > far) return null;
  }
  return near;
}
// The barrel is 3.5 m out from the turret ring and rises with elevation, so the shell has
// to leave from the visible muzzle instead of a fixed height inside the hull.
function muzzleOf(unit, pitch = 0) {
  const angle = unit.yaw + (unit.turretYaw || 0);
  const elevation = clamp(pitch, -1.4, 1.4);
  const reach = 3.5 * Math.cos(elevation);
  return {
    x: unit.position.x + Math.sin(angle) * reach,
    // 车体高度来自脚下地形，炮口高度相对车体：站在台地上的车是整体抬起来的。
    y: (unit.position.y || 0) + 2.35 + 3.5 * Math.sin(elevation),
    z: unit.position.z + Math.cos(angle) * reach
  };
}
// The turret ring: the point the barrel pivots around, at the height of the muzzle. The shell
// starts at the muzzle 3.5 m further out, so anything standing between the two — a wall the
// hull is nosed up against, a tank sitting on the barrel — is behind the spawn point unless it
// is checked explicitly.
function ringOf(unit, muzzle) {
  return { x: unit.position.x, y: muzzle.y, z: unit.position.z };
}
function weaponFrom(stats) {
  return {
    kind: stats.kind, launchSpeed: stats.launchSpeed,
    gravity: Number.isFinite(stats.gravity) ? stats.gravity : 9.8,
    blastRadius: stats.blastRadius, lifetime: stats.lifetime,
    // Mortars are the only weapon with a design impact delay (catalog.mjs). It is applied
    // between the shell touching down and the blast, so the landing point is telegraphed.
    impactDelay: Number.isFinite(stats.impactDelay) ? stats.impactDelay : null,
    // High-arc weapons (mortars) pin the tube and solve the charge instead of the angle.
    fixedElevation: Number.isFinite(stats.fixedElevation) ? stats.fixedElevation : null,
    elevation: Array.isArray(stats.elevation) ? stats.elevation : [COMBAT.elevation.min, .32]
  };
}
// Track/turret/weapon health pools. The hull is not duplicated here: `unit.health` is the
// hull pool, so every existing damage path keeps working unchanged.
function makePartState(maxHealth) {
  return {
    tracks: { health: maxHealth * COMBAT.part.fractions.tracks, maxHealth: maxHealth * COMBAT.part.fractions.tracks, broken: false },
    turret: { health: maxHealth * COMBAT.part.fractions.turret, maxHealth: maxHealth * COMBAT.part.fractions.turret, broken: false },
    weapon: { health: maxHealth * COMBAT.part.fractions.weapon, maxHealth: maxHealth * COMBAT.part.fractions.weapon, broken: false }
  };
}
// March a shot forward until it hits something. The reticle ring and the trajectory preview
// both read this, so what the player sees is the real path the shell will take.
export function traceShot(hitTest, { origin, angle, pitch, speed, weapon, team, maxTime = 12, groundAt = () => 0 }) {
  const horizontal = Math.cos(pitch) * speed;
  let vx = Math.sin(angle) * horizontal, vy = Math.sin(pitch) * speed, vz = Math.cos(angle) * horizontal;
  const gravity = weapon.gravity;
  const step = .02;
  let x = origin.x, y = origin.y, z = origin.z;
  for (let time = 0; time < maxTime; time += step) {
    vy -= gravity * step;
    x += vx * step; y += vy * step; z += vz * step;
    // 地形高度（2026-12-14）：地面不再是 y=0，炮弹落在脚下的台地上而不是穿过它。
    const ground = groundAt(x, z);
    if (y <= ground + COMBAT.groundY) return { x, y: ground, z, kind: 'ground' };
    if (Math.abs(x) > 120 || z < -30 || z > 280) return { x, y, z, kind: 'air' };
    const hit = hitTest({ position: { x, y, z }, team });
    if (hit) return { x, y, z, kind: hit.kind, unit: hit.unit || null, cover: hit.cover || null };
  }
  return { x, y, z, kind: 'air' };
}

export class CombatSim {
  constructor({ run, random = Math.random }) {
    this.level = run.level;
    this.random = random;
    // 地形台地（`map.heights`，见 js/mode/terrain.mjs）。单位的高度永远等于脚下地面高度。
    this.heights = run.level.map?.heights || [];
    // Locked play drives the barrel with the mouse; the unlocked fallback (no relative motion
    // available) lets the gunner solve the elevation from the cursor instead. Tests default to
    // the solved path so `aimAt()` keeps meaning "land the shell there".
    this.autoElevation = true;
    this.events = [];
    this.projectiles = [];
    this.shotSeq = 0;
    this.pendingImpacts = [];
    this.pickups = [];
    this.strikes = [];
    this.elapsed = 0;
    this.active = true;
    this.outcome = null;
    this.shots = 0;
    this.hits = 0;
    this.strikeCooldown = 0;
    // 目标进度（2026-12-14）：守点累计秒数 + 上一次喂给规则层的整秒。
    this.holdSeconds = 0;
    this.tickSent = -1;
    const stats = run.tank.assessment.stats;
    this.player = {
      id: 'player', levelId: null, team: 'player', kind: 'tank',
      position: { x: run.level.playerSpawn[0], y: this.groundHeightAt(run.level.playerSpawn[0], run.level.playerSpawn[2]), z: run.level.playerSpawn[2] },
      yaw: 0, yawRate: 0, turretYaw: 0, aimYaw: 0, aimDistance: COMBAT.aim.fallback, aimHeight: COMBAT.aim.height, pitch: 0, pitchTarget: 0, fireBuffer: 0,
      charge: stats.launchSpeed,
      health: stats.maxHealth, maxHealth: stats.maxHealth, defense: stats.defense,
      attack: stats.attack, fireRate: stats.fireRate, moveSpeed: stats.moveSpeed, turnSpeed: stats.turnSpeed,
      turretSpeed: stats.turretSpeed ?? null, weapon: weaponFrom(stats),
      parts: makePartState(stats.maxHealth),
      reload: 0, alive: true, speed: 0, engaged: true, behavior: 'player', triggerZ: -1, half: COMBAT.tankHalf
    };
    const templates = run.level.enemyTemplates || {};
    this.enemies = run.level.enemies.map(enemy => {
      const enemyStats = templates[enemy.templateId]?.assessment?.stats || stats;
      return {
        id: enemy.id, levelId: enemy.id, team: 'enemy', kind: 'tank',
        position: { x: enemy.position[0], y: this.groundHeightAt(enemy.position[0], enemy.position[2]), z: enemy.position[2] },
        yaw: Math.PI, turretYaw: 0, aimYaw: 0, aimDistance: COMBAT.aim.fallback, pitch: 0, pitchTarget: 0,
        charge: enemyStats.launchSpeed,
        health: enemyStats.maxHealth, maxHealth: enemyStats.maxHealth, defense: enemyStats.defense,
        attack: enemyStats.attack, fireRate: enemyStats.fireRate, moveSpeed: enemyStats.moveSpeed,
        turnSpeed: enemyStats.turnSpeed * COMBAT.enemy.turnScale, turretSpeed: null, weapon: weaponFrom(enemyStats),
        parts: makePartState(enemyStats.maxHealth),
        // A tank that opens fire the instant it is spotted gives the player no time to react
        // now that engagement is sight-based rather than a scripted line.
        reload: 1.2 + this.random() * 1.4, alive: true, speed: 0, engaged: false,
        behavior: enemy.behavior, triggerZ: enemy.triggerZ, half: COMBAT.tankHalf
      };
    });
    this.base = {
      id: 'base', levelId: run.level.base.id, team: 'enemy', kind: 'base',
      position: { x: run.level.base.position[0], y: COMBAT.baseHalf[1], z: run.level.base.position[2] + 1 },
      yaw: 0, turretYaw: 0, health: run.level.base.maxHealth, maxHealth: run.level.base.maxHealth,
      defense: 12, attack: 0, fireRate: 0, moveSpeed: 0, turnSpeed: 0, turretSpeed: null,
      weapon: null, reload: 0, alive: true, speed: 0, behavior: 'base', triggerZ: 0, half: COMBAT.baseHalf
    };
    this.units = [this.player, ...this.enemies, this.base];
    this.cover = (run.level.map?.cover || []).filter(entry => entry.solid !== false).map(entry => {
      const health = entry.explosive ? 40 : entry.kind === 'sandbag' ? 80 : entry.kind === 'crate' ? 55
        : entry.kind === 'wreck' ? 130 : entry.kind === 'wall' ? 240 : Infinity;
      return {
        id: entry.id, kind: entry.kind, x: entry.position[0], z: entry.position[2],
        half: [entry.size[0] / 2, entry.size[1] / 2, entry.size[2] / 2],
        top: entry.position[1] + entry.size[1] / 2,
        explosive: entry.explosive || null, health, maxHealth: health, alive: true
      };
    });
    this.zones = run.level.map?.zones || [];
    // Arena bounds come from the map plan, so widening or lengthening a level never leaves an
    // invisible wall in the middle of the field. The far edge is `length - 4`, which is exactly
    // the old constant for level 01 (240 - 4 = 236).
    const halfWidth = (run.level.map?.width || 64) / 2;
    const length = Number(run.level.map?.length) || 240;
    this.limits = { x: Math.max(8, halfWidth - 1.2), z: [COMBAT.arenaZ[0], Math.max(8, length - 4)] };
    // Where the barrel is pointing right now. The HUD range, the impact ring and the barrage
    // all read this, so they can never disagree with the gun.
    this.playerAim = { x: this.player.position.x, y: 0, z: this.player.position.z + 40, kind: 'ground' };
    this.preview = null;
    this.refreshAim();
  }
  get aliveEnemies() { return this.enemies.filter(enemy => enemy.alive).length; }
  get totalEnemies() { return this.enemies.length; }
  // 脚下地面高度：台地本体是平的，坡道上线性下降。战斗层所有「地面」判定（单位高度、
  // 炮口高度、炮弹落地、准星射线、视线）都走这一个函数，地形只有一份真相。
  groundHeightAt(x, z) {
    return terrainHeightAt(this.heights, x, z);
  }
  zoneFactorAt(x, z) {
    for (const zone of this.zones) {
      const [zx, , zz] = zone.position, [w, d] = zone.size;
      if (Math.abs(x - zx) <= w / 2 && Math.abs(z - zz) <= d / 2) return zone.speedFactor ?? 1;
    }
    return 1;
  }
  // Which section did a point land on? Local coordinates: +z is the hull's nose, +x its
  // left. The turret ring is around local z 0.4 and the barrel runs forward from it, so a
  // high centre hit is the turret, a high forward hit is the gun, a low side hit is a track
  // and everything else is the hull. Exported through the method so tests and the HUD can
  // ask the same question.
  sectionAt(unit, point) {
    if (!unit || unit.kind !== 'tank' || !point) return 'hull';
    const cos = Math.cos(unit.yaw), sin = Math.sin(unit.yaw);
    const dx = point.x - unit.position.x, dz = point.z - unit.position.z;
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    const y = Number(point.y) || 0;
    if (y >= 2.05 && lz > -1.8 && lz < 2.8 && Math.abs(lx) <= 1.7) return 'turret';
    if (y >= 1.8 && lz >= 2.6 && Math.abs(lx) <= 1.05) return 'weapon';
    if (y <= 1.45 && Math.abs(lx) >= 1.15) return 'tracks';
    return 'hull';
  }
  // A read-only view of one section. `hull` aliases the main health pool so the HUD can draw
  // four bars without a second source of truth.
  partState(unit, section) {
    if (!unit) return null;
    if (section === 'hull') return { health: Math.max(0, unit.health), maxHealth: unit.maxHealth, broken: !unit.alive };
    return unit.parts?.[section] || null;
  }
  mobilityFactor(unit) {
    return unit.parts?.tracks.broken ? COMBAT.part.trackSpeed : 1;
  }
  turnFactor(unit) {
    return unit.parts?.tracks.broken ? COMBAT.part.trackTurn : 1;
  }
  canFire(unit) {
    return Boolean(unit?.alive) && !unit.parts?.weapon.broken;
  }
  repairParts(unit, fraction = COMBAT.part.repair) {
    if (!unit?.parts) return [];
    const repaired = [];
    for (const [section, state] of Object.entries(unit.parts)) {
      if (state.health >= state.maxHealth) continue;
      state.health = Math.min(state.maxHealth, state.health + state.maxHealth * fraction);
      if (state.broken && state.health > 0) { state.broken = false; repaired.push(section); }
      else if (!state.broken) repaired.push(section);
    }
    return repaired;
  }
  // Distance from the muzzle to where the current shell lands on flat ground: the range
  // number in the HUD.
  rangeNow() {
    const player = this.player;
    const muzzle = muzzleOf(player, player.pitch);
    const speed = Number.isFinite(player.charge) ? player.charge : player.weapon.launchSpeed;
    return groundRange(speed, player.pitch, muzzle.y, player.weapon.gravity).distance;
  }
  refreshAim() {
    const player = this.player;
    if (!player.alive) { this.preview = null; return null; }
    const muzzle = muzzleOf(player, player.pitch);
    const blocked = this.barrelObstruction(player, muzzle);
    if (blocked) {
      // The barrel is buried in something: the reticle has to sit on that thing, not on the
      // point 100 m past it.
      const result = {
        x: blocked.position.x, y: blocked.position.y, z: blocked.position.z,
        kind: blocked.kind, unit: blocked.unit || null, cover: blocked.cover || null
      };
      this.preview = result;
      this.playerAim = { x: result.x, y: result.y, z: result.z, kind: result.kind };
      return result;
    }
    const result = traceShot(point => this.hitTest(point), {
      origin: muzzle, angle: player.yaw + player.turretYaw, pitch: player.pitch,
      speed: Number.isFinite(player.charge) ? player.charge : player.weapon.launchSpeed,
      weapon: player.weapon, team: player.team,
      groundAt: (x, z) => this.groundHeightAt(x, z)
    });
    this.preview = result;
    this.playerAim = { x: result.x, y: result.y, z: result.z, kind: result.kind };
    return result;
  }
  // Sampled points along the current shell path, for the dotted trajectory preview.
  samplePath(count = 26) {
    const player = this.player;
    const weapon = player.weapon;
    const origin = muzzleOf(player, player.pitch);
    const blocked = this.barrelObstruction(player, origin);
    if (blocked) return [{ x: origin.x, y: origin.y, z: origin.z }, { ...blocked.position }];
    const speed = weapon.launchSpeed;
    const angle = player.yaw + player.turretYaw;
    const horizontal = Math.cos(player.pitch) * speed;
    let vx = Math.sin(angle) * horizontal;
    let vy = Math.sin(player.pitch) * speed;
    let vz = Math.cos(angle) * horizontal;
    const { time } = groundRange(speed, player.pitch, origin.y - this.groundHeightAt(player.position.x, player.position.z), weapon.gravity);
    const span = Math.min(6, Math.max(.25, time));
    const step = span / count;
    const points = [{ x: origin.x, y: origin.y, z: origin.z }];
    let x = origin.x, y = origin.y, z = origin.z;
    for (let index = 0; index < count; index++) {
      vy -= weapon.gravity * step;
      x += vx * step; y += vy * step; z += vz * step;
      points.push({ x, y: Math.max(0, y), z });
      if (y <= this.groundHeightAt(x, z) + COMBAT.groundY) break;
    }
    return points;
  }
  // ---------------------------------------------------------------- aim
  // Mouse X (pointer locked): rotate the gun heading in WORLD space. In `gun` / `hull` nothing
  // here is relative to the hull, so a mouse move can never be undone by a hull turn, and
  // there is no wrap boundary to fall through (the turret takes the short way round itself).
  turnAim(delta) {
    const player = this.player;
    if (!player.alive || !Number.isFinite(delta)) return;
    player.aimYaw = wrap(player.aimYaw + delta);
  }
  // Point the gun along a world heading at a range and height. Only the unlocked cursor fallback
  // uses this now: while locked the mouse owns the heading and the elevation directly, so there
  // is no reticle range to write (the impact point comes from the real barrel angle instead).
  aimAlong(yaw, distance, height = COMBAT.aim.height) {
    const player = this.player;
    if (!player.alive || !Number.isFinite(yaw)) return;
    player.aimYaw = wrap(yaw);
    if (Number.isFinite(distance)) player.aimDistance = clamp(distance, COMBAT.aim.min, COMBAT.aim.max);
    player.aimHeight = clamp(Number.isFinite(height) ? height : COMBAT.aim.height, 0, 9);
  }
  // Convenience for tests and the dev console: aim at a world point.
  aimAt(x, z, y = COMBAT.aim.height) {
    const player = this.player;
    if (!player.alive || !Number.isFinite(x) || !Number.isFinite(z)) return;
    this.aimAlong(Math.atan2(x - player.position.x, z - player.position.z), Math.hypot(x - player.position.x, z - player.position.z), y);
  }
  recenter() { this.player.aimYaw = this.player.yaw; }
  // Where does an aim ray meet the world? Ground, tanks, the base and solid cover all count,
  // so the reticle distance is the distance to the thing under the crosshair.
  aimPointAt(origin, direction, maxDistance = COMBAT.aim.max * 1.6) {
    let nearest = null;
    const consider = t => { if (t !== null && t > 0 && t < maxDistance && (nearest === null || t < nearest)) nearest = t; };
    if (direction.y < -1e-4) {
      // 地面不再是一个平面：先按 y=0 求交，再按交点处的地形高度重解，迭代几次收敛到台地表面。
      let t = (0 - origin.y) / direction.y;
      for (let pass = 0; pass < 4; pass++) {
        t = (this.groundHeightAt(origin.x + direction.x * t, origin.z + direction.z * t) - origin.y) / direction.y;
      }
      consider(t);
    }
    for (const unit of this.units) {
      // Never aim at your own hull: the camera sits behind it, so a low cursor would otherwise
      // "hit" the tank it is attached to and aim at point-blank range.
      if (!unit.alive || unit === this.player) continue;
      const center = unit.kind === 'base'
        ? { x: unit.position.x, y: unit.position.y, z: unit.position.z }
        : { x: unit.position.x, y: unit.half[1], z: unit.position.z };
      consider(rayBoxT(origin, direction, center, unit.half, unit.kind === 'base' ? 0 : unit.yaw));
    }
    for (const cover of this.cover) {
      if (!cover.alive) continue;
      consider(rayBoxT(origin, direction, { x: cover.x, y: cover.top - cover.half[1], z: cover.z }, cover.half));
    }
    const distance = Math.min(nearest ?? maxDistance, maxDistance);
    // Nothing hit: the ray is pointing at the sky, so report ground level and let the caller
    // fall back to the default aim height.
    const x = origin.x + direction.x * distance, z = origin.z + direction.z * distance;
    const ground = this.groundHeightAt(x, z);
    return {
      x,
      y: nearest === null ? ground : Math.max(ground, origin.y + direction.y * distance),
      z,
      distance, hit: nearest !== null
    };
  }
  // Gunner solution for the aim point: `{ pitch, speed }`. Two families:
  // - flat guns solve the elevation for a fixed muzzle velocity;
  // - high-arc weapons (mortars) pin the tube at `fixedElevation` and solve the CHARGE, which is
  //   what lets the shell climb over cover and come down steeply. Both iterate twice because the
  //   muzzle rises with the elevation it is solving for.
  solveAim() {
    const player = this.player;
    const limits = player.weapon?.elevation || [COMBAT.elevation.min, COMBAT.elevation.max];
    if (!player.weapon) return { pitch: 0, speed: 0 };
    const weapon = player.weapon;
    // The reticle is measured from the hull centre; the ballistics run from the muzzle 3.5 m
    // further out, so the solve works on the remaining distance.
    const reach = Math.max(1, player.aimDistance - 3.5);
    let pitch = clamp(player.pitchTarget, limits[0], limits[1]);
    if (weapon.fixedElevation) {
      pitch = clamp(weapon.fixedElevation, limits[0], limits[1]);
      let speed = weapon.launchSpeed;
      for (let pass = 0; pass < 2; pass++) {
        const muzzle = muzzleOf(player, pitch);
        const charge = solveLaunchSpeed(reach, pitch, player.aimHeight - muzzle.y, weapon.gravity);
        speed = charge === null ? weapon.launchSpeed : clamp(charge, 8, weapon.launchSpeed);
      }
      return { pitch, speed };
    }
    for (let pass = 0; pass < 2; pass++) {
      const muzzle = muzzleOf(player, pitch);
      pitch = clamp(solveLaunchPitch(reach, weapon.launchSpeed, weapon.gravity, player.aimHeight - muzzle.y), limits[0], limits[1]);
    }
    return { pitch, speed: weapon.launchSpeed };
  }
  solveAimPitch() {
    return this.solveAim().pitch;
  }
  // Aim assist: returns an adjusted { heading, distance, height }. See COMBAT.assist for why the
  // magnet is anchored to the impact point instead of the view.
  assistAim(heading, distance, height) {
    const player = this.player;
    const assist = COMBAT.assist;
    if (!player.weapon) return { heading, distance, height };
    const aimX = player.position.x + Math.sin(heading) * distance;
    const aimZ = player.position.z + Math.cos(heading) * distance;
    let best = null, bestGap = assist.radius;
    for (const unit of this.units) {
      if (!unit.alive || unit.team === player.team) continue;
      // Distance to the hull FOOTPRINT, not to the centre: the shell lands on the tank when the
      // reticle is anywhere on the tank, and the pull fades over `radius` metres outside it.
      const gap = footprintDistance(aimX, aimZ, { x: unit.position.x, z: unit.position.z, half: unit.half });
      if (gap >= bestGap) continue;
      const dx = unit.position.x - player.position.x, dz = unit.position.z - player.position.z;
      const range = Math.hypot(dx, dz);
      if (range < assist.minRange || range > COMBAT.aim.max) continue;
      if (!this.hasLineOfSight(player, unit)) continue;
      bestGap = gap;
      best = {
        bearing: Math.atan2(dx, dz), range,
        height: unit.kind === 'base' ? unit.position.y : COMBAT.aimPlaneY
      };
    }
    if (!best) return { heading, distance, height };
    const t = clamp(1 - bestGap / assist.radius, 0, 1);
    const pull = t * t * (3 - 2 * t);
    return {
      heading: wrap(heading + wrap(best.bearing - heading) * pull * assist.strength),
      distance: distance + (best.range - distance) * pull,
      height: height + (best.height - height) * pull
    };
  }
  moveUnit(unit, dx, dz) {
    let x = clamp(unit.position.x + dx, -this.limits.x, this.limits.x);
    let z = clamp(unit.position.z + dz, this.limits.z[0], this.limits.z[1]);
    const radius = unit.half[0];
    for (let pass = 0; pass < 2; pass++) {
      for (const cover of this.cover) {
        if (!cover.alive) continue;
        const ox = x - cover.x, oz = z - cover.z;
        const px = Math.max(Math.abs(ox) - cover.half[0], 0), pz = Math.max(Math.abs(oz) - cover.half[2], 0);
        const distance = Math.hypot(px, pz);
        if (distance >= radius) continue;
        if (distance > 1e-4) {
          const nx = (Math.sign(ox) * px) / distance, nz = (Math.sign(oz) * pz) / distance;
          x += nx * (radius - distance); z += nz * (radius - distance);
        } else {
          const overlapX = cover.half[0] + radius - Math.abs(ox);
          const overlapZ = cover.half[2] + radius - Math.abs(oz);
          if (overlapX < overlapZ) x += Math.sign(ox || 1) * overlapX;
          else z += Math.sign(oz || 1) * overlapZ;
        }
      }
    }
    unit.position.x = clamp(x, -this.limits.x, this.limits.x);
    unit.position.z = clamp(z, this.limits.z[0], this.limits.z[1]);
    // 车体高度直接跟地形：坡道上每一帧都在抬升，台地上就是台地高度。
    unit.position.y = this.groundHeightAt(unit.position.x, unit.position.z);
  }
  // Clearance from a point to the nearest solid footprint, minus the tank radius. Negative
  // means the probe point is inside cover (or outside the arena).
  clearanceAt(x, z, radius = 0) {
    let best = Math.min(this.limits.x - Math.abs(x) - radius, z - this.limits.z[0] - radius, this.limits.z[1] - z - radius);
    for (const cover of this.cover) {
      if (!cover.alive) continue;
      const px = Math.max(Math.abs(x - cover.x) - cover.half[0], 0);
      const pz = Math.max(Math.abs(z - cover.z) - cover.half[2], 0);
      best = Math.min(best, Math.hypot(px, pz) - radius);
    }
    return best;
  }
  // Is the first `probe` metres along `angle` clear of cover for this hull? Three samples, so
  // a thin wall cannot slip between two probe points.
  pathClear(unit, angle, probe) {
    const radius = unit.half[0] + .35;
    for (const reach of [probe * .35, probe * .7, probe]) {
      if (this.clearanceAt(unit.position.x + Math.sin(angle) * reach, unit.position.z + Math.cos(angle) * reach, radius) < .2) return false;
    }
    return true;
  }
  // Pick a heading that gets the tank past cover. Driving straight at the player and letting
  // the collision resolver push back is a stable dead end (head-on at a wall the push is
  // exactly opposite the throttle), which is why enemies used to grind against a berm forever.
  // When the direct line is blocked, hold a 72° detour to one side: the forward component is
  // small enough that the resolver only cancels it, while the lateral component slides the hull
  // along the face until the corner clears. The side is chosen once per obstacle by probing
  // 8 m to either side, and flipped if the tank still makes no progress.
  steerAround(unit, desired, probe = COMBAT.enemy.probe) {
    if (this.pathClear(unit, desired, probe)) { unit.detourSign = 0; return desired; }
    if (!unit.detourSign) {
      const radius = unit.half[0] + .35;
      const room = sign => this.clearanceAt(
        unit.position.x + Math.sin(desired + sign * 1.25) * 8,
        unit.position.z + Math.cos(desired + sign * 1.25) * 8, radius);
      unit.detourSign = room(1) >= room(-1) ? 1 : -1;
    }
    return desired + unit.detourSign * 1.25;
  }
  updatePlayer(dt, input) {
    const player = this.player;
    if (!player.alive) return;
    const throttle = clamp(input.throttle || 0, -1, 1);
    const steer = clamp(input.steer || 0, -1, 1);
    // A thrown track cuts the reachable speed and most of the turn rate; it does not stop the
    // tank dead, so the player can still limp out of a barrage.
    const factor = this.zoneFactorAt(player.position.x, player.position.z) * this.mobilityFactor(player);
    // Arcade engine: a tank reaches its top speed over seconds, brakes harder than it
    // accelerates, and coasts when the throttle is released. The old lambda 4.4/5.2 made
    // 0-40 km/h and a full stop happen in about half a second, which is what read as "toy".
    const targetSpeed = throttle * player.moveSpeed * factor;
    const reversing = player.speed !== 0 && Math.sign(throttle) !== Math.sign(player.speed);
    const rate = throttle === 0 ? COMBAT.control.coastRate : reversing ? COMBAT.control.brakeRate : COMBAT.control.accelRate;
    player.speed = damp(player.speed, targetSpeed, rate, dt);
    if (Math.abs(player.speed) < .01) player.speed = 0;
    const grip = clamp(Math.abs(player.speed) / (player.moveSpeed * .4), 0, 1);
    // The hull is turned by A/D and by nothing else. `aimYaw` stays in world space, so the
    // turret has to counter-rotate: steering never drags the gun or the view off its target.
    // The rate itself is damped (`yawAccel`), so the turn eases in and coasts out instead of
    // snapping on the first tick — that snap was most of the "the tank feels like a toy" read.
    const turnRate = steer * player.turnSpeed * this.zoneFactorAt(player.position.x, player.position.z)
      * this.turnFactor(player) * (Math.sign(player.speed) || 1) * (.62 + .38 * grip);
    player.yawRate = damp(player.yawRate || 0, turnRate, COMBAT.control.yawAccel, dt);
    player.yaw = wrap(player.yaw + player.yawRate * dt);
    // Turning costs speed: a tracked vehicle drags both tracks through a corner.
    const turnRatio = Math.min(1, Math.abs(player.yawRate) / Math.max(.01, player.turnSpeed));
    if (turnRatio > 0) player.speed *= 1 - COMBAT.control.turnLoss * turnRatio * dt;
    this.moveUnit(player, Math.sin(player.yaw) * player.speed * dt, Math.cos(player.yaw) * player.speed * dt);
    // The turret chases the world heading at its own traverse speed; a hull without a turret
    // keeps the gun welded forward.
    if (player.turretSpeed) {
      // A jammed turret keeps the bearing it was at when it broke; only a hull without a
      // turret welds the gun forward.
      if (!player.parts?.turret.broken) {
        const rate = player.turretSpeed * dt;
        player.turretYaw = wrap(player.turretYaw + clamp(wrap(player.aimYaw - player.yaw - player.turretYaw), -rate, rate));
      }
    } else player.turretYaw = 0;
    // Elevation: the player's mouse drives `pitchTarget` directly. `autoElevation` is the
    // unlocked fallback (embedded pane / probes) where there is no relative mouse motion, so the
    // gunner solve lands the shell on the cursor's ground point instead.
    const limits = player.weapon.elevation || [COMBAT.elevation.min, COMBAT.elevation.max];
    if (this.autoElevation) {
      const aim = this.solveAim();
      player.pitchTarget = aim.pitch;
      player.charge = aim.speed;
    } else {
      if (input.pitchDelta) player.pitchTarget = clamp(player.pitchTarget + input.pitchDelta, limits[0], limits[1]);
      player.pitchTarget = clamp(player.pitchTarget, limits[0], limits[1]);
      player.charge = player.weapon.launchSpeed;
    }
    player.pitch = damp(player.pitch, player.pitchTarget, 14, dt);
    player.reload = Math.max(0, player.reload - dt);
    // A tap that lands a fraction of a second before the gun is loaded still counts: the click
    // is buffered for `fireBuffer` seconds instead of being swallowed by the reload timer.
    if (input.firePressed) player.fireBuffer = COMBAT.control.fireBuffer;
    if (player.fireBuffer > 0) player.fireBuffer = Math.max(0, player.fireBuffer - dt);
    if ((input.fire || player.fireBuffer > 0) && player.reload <= 0 && this.canFire(player)) {
      // Fire along the barrel as it is actually drawn, turret included.
      this.spawnProjectile(player, muzzleOf(player, player.pitch), player.yaw + player.turretYaw, player.pitch, player.charge);
      player.reload = 1 / Math.max(player.fireRate, .2);
      player.fireBuffer = 0;
      this.shots++;
    }
    this.refreshAim();
  }
  // Does a tall enough obstacle stand between two points? Used for the "engage on sight"
  // rule; low sandbags do not block a 2.9 m tank's optics.
  hasLineOfSight(from, to) {
    const x0 = from.position.x, z0 = from.position.z, x1 = to.position.x, z1 = to.position.z;
    const dx = x1 - x0, dz = z1 - z0;
    const lengthSq = dx * dx + dz * dz;
    for (const cover of this.cover) {
      if (!cover.alive || cover.top < COMBAT.engage.sightHeight) continue;
      // 2D slab test of the segment against the cover footprint.
      let near = 0, far = 1;
      for (const [origin, delta, centre, half] of [[x0, dx, cover.x, cover.half[0]], [z0, dz, cover.z, cover.half[2]]]) {
        if (Math.abs(delta) < 1e-6) { if (Math.abs(origin - centre) > half) { near = 2; break; } continue; }
        let t1 = (centre - half - origin) / delta, t2 = (centre + half - origin) / delta;
        if (t1 > t2) { const swap = t1; t1 = t2; t2 = swap; }
        near = Math.max(near, t1); far = Math.min(far, t2);
        if (near > far) break;
      }
      if (near <= far && near <= 1 && far >= 0 && lengthSq > 0) {
        // 视线是三维的：站在台地上时，视线在掩体顶上掠过就不算被挡——这就是「地形高度」
        // 在战斗里的意义（2026-12-14）。两台车都在平地时 y0 == y1 == 1.2，与旧行为一致。
        const y0 = (from.position.y || 0) + COMBAT.aimPlaneY;
        const y1 = (to.position.y || 0) + COMBAT.aimPlaneY;
        const y = y0 + (y1 - y0) * clamp(near, 0, 1);
        if (y < cover.top) return false;
      }
    }
    return true;
  }
  // Find a nearby box this hull can hide behind and a point to its side from which the
  // player is visible. The hide point is on the far side of the box from the player; the peek
  // point is offset sideways far enough to clear the footprint. A plan is only accepted if
  // hiding really breaks the sight line and peeking really restores it, so a "cover" that
  // does not block anything never becomes a plan.
  coverPlanFor(enemy) {
    const player = this.player;
    if (!player.alive || enemy.behavior === 'guard') return null;
    let best = null;
    for (const cover of this.cover) {
      if (!cover.alive || cover.top < COMBAT.engage.sightHeight) continue;
      const distance = Math.hypot(cover.x - enemy.position.x, cover.z - enemy.position.z);
      if (distance > COMBAT.enemy.coverRange) continue;
      const away = Math.atan2(cover.x - player.position.x, cover.z - player.position.z);
      const reach = Math.max(cover.half[0], cover.half[2]) + enemy.half[0] + COMBAT.enemy.coverReach;
      const hide = { x: cover.x + Math.sin(away) * reach, z: cover.z + Math.cos(away) * reach };
      if (Math.abs(hide.x) > this.limits.x - .5 || hide.z < this.limits.z[0] + .5 || hide.z > this.limits.z[1] - .5) continue;
      if (this.clearanceAt(hide.x, hide.z, enemy.half[0]) < .3) continue;
      if (this.hasLineOfSight({ position: { x: hide.x, y: this.groundHeightAt(hide.x, hide.z), z: hide.z } }, player)) continue;
      const perp = { x: Math.cos(away), z: -Math.sin(away) };
      // Pull a little further out than the footprint: the sight-line test runs from the hull
      // centre, so stopping flush with the corner would still leave the near track behind it.
      const lateral = Math.max(cover.half[0], cover.half[2]) + enemy.half[0] + 2.2;
      let peek = null;
      for (const sign of [1, -1]) {
        const candidate = { x: hide.x + perp.x * sign * lateral, z: hide.z + perp.z * sign * lateral };
        if (Math.abs(candidate.x) > this.limits.x - .5 || candidate.z < this.limits.z[0] + .5 || candidate.z > this.limits.z[1] - .5) continue;
        if (this.clearanceAt(candidate.x, candidate.z, enemy.half[0]) < .3) continue;
        if (!this.hasLineOfSight({ position: candidate }, player)) continue;
        peek = candidate;
        break;
      }
      if (!peek) continue;
      const score = distance + Math.hypot(peek.x - enemy.position.x, peek.z - enemy.position.z);
      if (!best || score < best.score) best = { hide, peek, coverId: cover.id, score };
    }
    return best;
  }
  // Where a wing tank wants to be relative to the player: `sign` picks the left or right
  // side of the player's own facing, slightly forward, so the two tanks close in from
  // different sides instead of stacking on the same line.
  flankPoint(sign) {
    const player = this.player;
    const heading = player.yaw + (player.turretYaw || 0);
    const right = { x: Math.cos(heading), z: -Math.sin(heading) };
    const forward = { x: Math.sin(heading), z: Math.cos(heading) };
    const offset = COMBAT.enemy.flankOffset * Math.sign(sign || 1);
    return {
      x: clamp(player.position.x + right.x * offset + forward.x * 2, -this.limits.x, this.limits.x),
      z: clamp(player.position.z + right.z * offset + forward.z * 2, this.limits.z[0], this.limits.z[1])
    };
  }
  updateEnemies(dt) {
    const player = this.player;
    // Two or more engaged tanks split into opposite wings. The assignment is deterministic
    // (level-authored flank behavior first, then roster order) so a replay of the same fight
    // does not send both tanks to the same side.
    const wing = this.enemies.filter(enemy => enemy.alive && enemy.engaged && enemy.behavior !== 'guard');
    const flanking = wing.length >= COMBAT.enemy.flankMin;
    wing.forEach((enemy, index) => {
      enemy.flankSign = enemy.behavior === 'flank-left' ? -1 : enemy.behavior === 'flank-right' ? 1 : (index % 2 ? -1 : 1);
    });
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const dx = player.position.x - enemy.position.x, dz = player.position.z - enemy.position.z;
      const distance = Math.hypot(dx, dz);
      if (!enemy.engaged) {
        // Engage on sight: within range and with a clear line. The trigger line stays as a
        // fallback for the far end of the corridor, where a tank may be hidden behind a berm.
        const spotted = distance <= COMBAT.engage.range && this.hasLineOfSight(enemy, player);
        if (spotted || player.position.z >= enemy.triggerZ || distance <= 26) enemy.engaged = true;
        else { enemy.reload = Math.max(0, enemy.reload - dt); continue; }
      }
      const sees = this.hasLineOfSight(enemy, player);
      const aimHeading = Math.atan2(dx, dz);
      // Cover is a short-lived plan: recompute it every `coverThink` seconds so a wreck that
      // got destroyed (or a player who drove around it) cannot keep an enemy hiding forever.
      if (enemy.behavior !== 'guard' && distance > COMBAT.enemy.holdNear + 2) {
        enemy.coverThink = Math.max(0, (enemy.coverThink ?? 0) - dt);
        if (enemy.coverThink <= 0) {
          enemy.coverPlan = this.coverPlanFor(enemy);
          enemy.coverThink = COMBAT.enemy.coverThink;
        }
        if (enemy.coverPlan && !this.cover.some(cover => cover.id === enemy.coverPlan.coverId && cover.alive)) enemy.coverPlan = null;
      } else enemy.coverPlan = null;
      // Hide while the gun is reloading, peek out to shoot. `coverPhase` is also read by the
      // firing gate below, so a hiding tank never fires through its own shield.
      let coverTarget = null;
      if (enemy.coverPlan) {
        enemy.coverPhase = enemy.reload > COMBAT.enemy.coverHideReload ? 'hide' : 'peek';
        coverTarget = enemy.coverPhase === 'hide' ? enemy.coverPlan.hide : enemy.coverPlan.peek;
      } else enemy.coverPhase = null;
      let desired = aimHeading;
      // Intent: close to the holding range, hold there, or back off if the player is on top of
      // us. Losing the sight line (player slipped behind a berm) means push forward until the
      // line is back — that is the "drive around the obstacle" behaviour the level lacked.
      let throttle = 0;
      if (player.alive && enemy.behavior !== 'guard') {
        if (coverTarget) {
          desired = Math.atan2(coverTarget.x - enemy.position.x, coverTarget.z - enemy.position.z);
          const remaining = Math.hypot(coverTarget.x - enemy.position.x, coverTarget.z - enemy.position.z);
          if (remaining > .8) throttle = enemy.coverPhase === 'hide' ? COMBAT.enemy.push : COMBAT.enemy.advance;
        } else if (!sees) throttle = COMBAT.enemy.push;
        else if (distance > COMBAT.enemy.holdFar) {
          // A wing tank drives for its flank point, not for the player's hull.
          if (flanking && enemy.flankSign) {
            const point = this.flankPoint(enemy.flankSign);
            desired = Math.atan2(point.x - enemy.position.x, point.z - enemy.position.z);
          }
          throttle = COMBAT.enemy.advance;
        }
        else if (distance < COMBAT.enemy.holdNear) throttle = -COMBAT.enemy.reverse;
      }
      if (enemy.reverseTimer > 0) { enemy.reverseTimer -= dt; throttle = -COMBAT.enemy.reverse; }
      // While holding still, face the player so the firing gate below can see a small aim
      // error; facing the flank point while parked would make a wing tank stare at empty ground.
      if (!throttle && player.alive) desired = aimHeading;
      // Steer around cover only while driving forward; reversing keeps the current heading.
      const heading = throttle > 0 ? this.steerAround(enemy, desired) : desired;
      const turn = enemy.turnSpeed * 1.35 * this.turnFactor(enemy) * dt;
      enemy.yaw = wrap(enemy.yaw + clamp(wrap(heading - enemy.yaw), -turn, turn));
      if (throttle) {
        const factor = this.zoneFactorAt(enemy.position.x, enemy.position.z) * this.mobilityFactor(enemy);
        const speed = enemy.moveSpeed * Math.abs(throttle) * factor * Math.sign(throttle);
        const beforeX = enemy.position.x, beforeZ = enemy.position.z;
        this.moveUnit(enemy, Math.sin(enemy.yaw) * speed * dt, Math.cos(enemy.yaw) * speed * dt);
        const moved = Math.hypot(enemy.position.x - beforeX, enemy.position.z - beforeZ);
        // No progress for most of a second means the hull is against something. Back off, flip
        // the avoidance side, and try the other way round instead of grinding in place.
        if (throttle > 0 && moved < speed * dt * .25) enemy.stuck = (enemy.stuck || 0) + dt;
        else enemy.stuck = Math.max(0, (enemy.stuck || 0) - dt * 2);
        if (enemy.stuck > COMBAT.enemy.stuckTime) {
          enemy.stuck = 0;
          enemy.reverseTimer = COMBAT.enemy.backoff;
          enemy.detourSign = -(enemy.detourSign || 1);
        }
      }
      enemy.reload = Math.max(0, enemy.reload - dt);
      const aimError = Math.abs(wrap(aimHeading - enemy.yaw));
      if (enemy.coverPhase !== 'hide' && aimError < .16 && distance < 78 && enemy.reload <= 0 && player.alive && this.canFire(enemy)) {
        const muzzle = muzzleOf(enemy);
        // 目标高度跟着玩家脚下的地形：站在台地上的玩家，敌坦要抬得更高才打得到。
        const targetPoint = { x: player.position.x, y: (player.position.y || 0) + COMBAT.aimPlaneY, z: player.position.z };
        const solution = solveShot(enemy.weapon, muzzle, targetPoint);
        // Enemies aim at the hull centre with a little human error; without it a stationary
        // player is hit by every single shell and the four-enemy level is unwinnable.
        const jitter = () => this.random() - .5;
        // A high-arc tube cannot be re-aimed cheaply, so its error goes into the charge instead
        // of the angle (the level has no enemy mortar yet; this keeps the path honest).
        const pitch = enemy.weapon.fixedElevation ? solution.pitch : clamp(solution.pitch + jitter() * .03, -.2, 1.2);
        const speed = enemy.weapon.fixedElevation ? solution.speed * (1 + jitter() * .06) : solution.speed;
        this.spawnProjectile(enemy, muzzle, enemy.yaw + jitter() * .28, pitch, speed);
        enemy.reload = 1 / Math.max(enemy.fireRate, .2) + .35 + this.random() * .5;
      }
    }
  }
  // First solid thing between the turret ring and the muzzle, or null. The barrel is 3.5 m
  // long, so a hull nosed up against a wall leaves the muzzle on the far side of it; without
  // this check the shell spawns past the wall and the wall is never hit. The same test covers
  // a tank sitting on the barrel, which used to be shot straight through.
  barrelObstruction(owner, muzzle) {
    const ring = ringOf(owner, muzzle);
    const dx = muzzle.x - ring.x, dz = muzzle.z - ring.z;
    const length = Math.hypot(dx, dz);
    if (length < 1e-4) return null;
    const steps = Math.max(1, Math.ceil(length / .25));
    for (let index = 1; index <= steps; index++) {
      const t = index / steps;
      const position = { x: ring.x + dx * t, y: ring.y, z: ring.z + dz * t };
      const hit = this.hitTest({ position, team: owner.team });
      if (hit) return { ...hit, position };
    }
    return null;
  }
  spawnProjectile(owner, origin, angle, pitch, speedOverride) {
    const weapon = owner.weapon;
    // `speedOverride` is the solved charge for high-arc weapons; flat guns always pass the fixed
    // muzzle velocity. The barrel-obstruction path below does not need it.
    const speed = Number.isFinite(speedOverride) ? speedOverride : weapon.launchSpeed;
    const horizontal = Math.cos(pitch) * speed;
    this.events.push({ type: 'fired', owner: owner.id, position: { ...origin }, angle, pitch });
    const blocked = this.barrelObstruction(owner, origin);
    if (blocked) {
      // The muzzle is inside something solid: the shell goes off there instead of appearing on
      // the far side of it.
      this.impact({
        position: blocked.position, team: owner.team, owner: owner.id,
        damage: owner.attack, blastRadius: weapon.blastRadius, kind: weapon.kind,
        impactDelay: weapon.impactDelay
      }, blocked);
      return;
    }
    this.projectiles.push({
      id: ++this.shotSeq,
      owner: owner.id, team: owner.team,
      position: { x: origin.x, y: origin.y, z: origin.z },
      velocity: { x: Math.sin(angle) * horizontal, y: Math.sin(pitch) * speed, z: Math.cos(angle) * horizontal },
      gravity: weapon.gravity, speed,
      life: weapon.lifetime,
      damage: owner.attack, blastRadius: weapon.blastRadius, kind: weapon.kind,
      impactDelay: weapon.impactDelay
    });
    if (this.projectiles.length > COMBAT.maxProjectiles) this.projectiles.shift();
  }
  hitTest(shot) {
    const point = shot.position;
    const ground = this.groundHeightAt(point.x, point.z);
    // Explosive stores sit inside the base footprint, so they are tested before the base
    // box; otherwise the courtyard would swallow every shell aimed at an ammo pile.
    for (const cover of this.cover) {
      if (!cover.alive || !cover.explosive) continue;
      if (point.y > cover.top || point.y < ground) continue;
      if (Math.abs(point.x - cover.x) <= cover.half[0] + COMBAT.hitRadius && Math.abs(point.z - cover.z) <= cover.half[2] + COMBAT.hitRadius) return { kind: 'cover', cover };
    }
    for (const unit of this.units) {
      if (!unit.alive || unit.team === shot.team) continue;
      if (unit.kind === 'base') { if (insideBase(point, unit, COMBAT.hitRadius)) return { kind: 'base', unit }; continue; }
      if (insideTank(point, unit, COMBAT.hitRadius)) return { kind: 'unit', unit };
    }
    for (const cover of this.cover) {
      if (!cover.alive || cover.explosive) continue;
      if (point.y > cover.top || point.y < ground) continue;
      if (Math.abs(point.x - cover.x) <= cover.half[0] + COMBAT.hitRadius && Math.abs(point.z - cover.z) <= cover.half[2] + COMBAT.hitRadius) return { kind: 'cover', cover };
    }
    return null;
  }
  updateProjectiles(dt) {
    const alive = [];
    for (const shot of this.projectiles) {
      shot.life -= dt;
      shot.velocity.y -= shot.gravity * dt;
      const speed = Math.hypot(shot.velocity.x, shot.velocity.y, shot.velocity.z);
      const steps = Math.max(1, Math.min(12, Math.ceil((speed * dt) / .35)));
      const step = dt / steps;
      let dead = false;
      for (let index = 0; index < steps && !dead; index++) {
        shot.position.x += shot.velocity.x * step;
        shot.position.y += shot.velocity.y * step;
        shot.position.z += shot.velocity.z * step;
        const hit = this.hitTest(shot);
        if (hit) { this.impact(shot, hit); dead = true; }
        else if (shot.position.y <= this.groundHeightAt(shot.position.x, shot.position.z) + COMBAT.groundY) { this.impact(shot, { kind: 'ground' }); dead = true; }
      }
      if (!dead && shot.life > 0) alive.push(shot);
    }
    this.projectiles = alive;
  }
  impact(shot, hit) {
    const point = { x: shot.position.x, y: Math.max(shot.position.y, 0), z: shot.position.z };
    // Telegraphing is a courtesy to the PLAYER, so it only applies to incoming (enemy) rounds:
    // the round lands, the ring shows where, and the blast follows `impactDelay` later so the
    // player can drive out. The player's own mortar detonates on contact — waiting 2.5 s for
    // your own hit read as "伤害有延迟" in the 2026-12-13 playtest (and no enemy carries a
    // mortar, so the delay only ever cost the player).
    if (shot.impactDelay > 0 && shot.team === 'enemy') {
      this.pendingImpacts.push({
        timer: shot.impactDelay, point, team: shot.team, owner: shot.owner,
        damage: shot.damage, blastRadius: shot.blastRadius, kind: shot.kind, hit
      });
      this.events.push({
        type: 'impact-warning', position: point,
        radius: Math.max(shot.blastRadius, .45), delay: shot.impactDelay,
        team: shot.team, hitKind: hit.kind
      });
      return;
    }
    this.detonate(point, hit, shot);
  }
  // The actual damage of one impact, split out so a delayed mortar round and an instant
  // shell take exactly the same path.
  detonate(point, hit, shot) {
    const unit = hit.unit && hit.unit.alive ? hit.unit : null;
    const cover = hit.cover && hit.cover.alive ? hit.cover : null;
    if ((hit.kind === 'unit' || hit.kind === 'base') && unit) {
      if (shot.team === 'player') this.hits++;
      this.damageUnit(unit, shot.damage, point);
    } else if (hit.kind === 'cover' && cover) {
      if (cover.explosive) this.explodeCover(cover);
      else this.damageCover(cover, shot.damage);
    }
    if (shot.blastRadius > .6) this.blast(point, shot.blastRadius, shot.team, shot.damage * .32, unit);
    this.events.push({ type: 'impact', position: point, radius: Math.max(shot.blastRadius, .45), kind: hit.kind });
  }
  updatePendingImpacts(dt) {
    if (!this.pendingImpacts.length) return;
    const pending = [];
    for (const entry of this.pendingImpacts) {
      entry.timer -= dt;
      if (entry.timer > 0) { pending.push(entry); continue; }
      this.detonate(entry.point, entry.hit, entry);
    }
    this.pendingImpacts = pending;
  }
  damageCover(cover, raw) {
    if (!cover.alive || !Number.isFinite(cover.health)) return;
    cover.health -= raw;
    this.events.push({ type: 'cover-hit', id: cover.id, position: { x: cover.x, y: cover.top, z: cover.z }, damage: raw });
    if (cover.health > 0) return;
    cover.alive = false;
    this.events.push({ type: 'cover-destroyed', id: cover.id, position: { x: cover.x, y: cover.top, z: cover.z } });
  }
  blast(point, radius, team, damage, exclude, { friendlyFire = false } = {}) {
    for (const unit of this.units) {
      if (!unit.alive || unit === exclude) continue;
      if (unit.team === team && !friendlyFire) continue;
      const distance = unit.kind === 'base' ? footprintDistance(point.x, point.z, unit) : Math.hypot(unit.position.x - point.x, unit.position.z - point.z);
      if (distance > radius) continue;
      this.damageUnit(unit, damage * clamp(1 - distance / (radius + 1), .25, 1), point, { partShare: COMBAT.part.blastShare });
    }
    for (const cover of this.cover) {
      if (!cover.alive || cover.explosive || !Number.isFinite(cover.health)) continue;
      if (Math.hypot(cover.x - point.x, cover.z - point.z) > radius + Math.max(cover.half[0], cover.half[2])) continue;
      this.damageCover(cover, damage * .5);
    }
  }
  explodeCover(cover) {
    if (!cover.alive || !cover.explosive) return;
    cover.alive = false;
    this.events.push({ type: 'impact', position: { x: cover.x, y: cover.top, z: cover.z }, radius: cover.explosive.radius * 1.6, kind: 'cover' });
    for (const unit of this.units) {
      if (!unit.alive) continue;
      const distance = Math.hypot(unit.position.x - cover.x, unit.position.z - cover.z);
      if (distance > cover.explosive.radius) continue;
      this.damageUnit(unit, cover.explosive.damage * clamp(1 - distance / cover.explosive.radius, .3, 1), { x: cover.x, y: cover.top, z: cover.z }, { partShare: COMBAT.part.blastShare });
    }
    for (const other of this.cover) {
      if (other === cover || !other.alive || !other.explosive) continue;
      if (Math.hypot(other.x - cover.x, other.z - cover.z) > cover.explosive.radius + 2) continue;
      other.health -= 40;
      if (other.health <= 0) this.explodeCover(other);
    }
  }
  // `from` is the impact point, not the shooter: the section is decided by where the shell
  // landed. `options.partShare` is 1 for a direct hit and 0.5 for splash, so a near miss
  // cannot throw a track as easily as a hit on the track itself.
  damageUnit(unit, raw, from = null, options = {}) {
    if (!unit.alive || !(raw > 0)) return;
    const damage = damageAfterDefense(raw, unit.defense);
    unit.health = Math.max(0, unit.health - damage);
    const section = options.section || (from ? this.sectionAt(unit, from) : 'hull');
    const share = Number.isFinite(options.partShare) ? options.partShare : COMBAT.part.directShare;
    const part = section === 'hull' ? null : unit.parts?.[section];
    if (part && part.health > 0 && damage > 0) {
      part.health = Math.max(0, part.health - damage * share);
      if (part.health <= 0 && !part.broken) {
        part.broken = true;
        this.events.push({
          type: 'part-destroyed', unit: unit.id, team: unit.team, part: section,
          position: { x: unit.position.x, y: 2.4, z: unit.position.z }
        });
      }
    }
    this.events.push({
      type: 'hit', unit: unit.id, damage, section,
      position: { x: unit.position.x, y: unit.kind === 'base' ? 5 : 2.4, z: unit.position.z },
      // Where the damage came from. The HUD turns this into the hit-facing diagram; the
      // simulation itself never reads it, so a null is harmless.
      from: from ? { x: from.x, z: from.z } : null
    });
    if (unit.health > 0) return;
    unit.alive = false;
    this.events.push({ type: 'destroyed', unit: unit.id, team: unit.team });
    if (unit.kind === 'base') this.events.push({ type: 'base-destroyed' });
    else if (unit.team === 'player') this.events.push({ type: 'player-destroyed' });
    else {
      this.events.push({ type: 'enemy-destroyed', id: unit.levelId });
      // A wreck drops a repair crate so the fight rewards pushing forward.
      this.pickups.push({ id: 'pickup-' + unit.id, x: unit.position.x, z: unit.position.z, amount: COMBAT.pickup.heal, life: COMBAT.pickup.life });
    }
  }
  // Off-map artillery: five shells walk across wherever the gun is currently pointing.
  callStrike() {
    if (!this.active || !this.player.alive || this.strikeCooldown > 0) return false;
    const aim = this.playerAim;
    const config = COMBAT.strike;
    this.strikeCooldown = config.cooldown;
    for (let index = 0; index < config.shells; index++) {
      const angle = this.random() * Math.PI * 2, radius = Math.sqrt(this.random()) * config.spread;
      this.strikes.push({
        timer: config.first + index * config.gap + this.random() * .12,
        x: clamp(aim.x + Math.cos(angle) * radius, -this.limits.x, this.limits.x),
        z: clamp(aim.z + Math.sin(angle) * radius, this.limits.z[0], this.limits.z[1]),
        radius: config.radius, damage: config.damage, team: 'player'
      });
    }
    this.events.push({ type: 'strike-called', position: { x: aim.x, y: 0, z: aim.z } });
    return true;
  }
  updateStrikes(dt) {
    this.strikeCooldown = Math.max(0, this.strikeCooldown - dt);
    const pending = [];
    let index = 0;
    for (const strike of this.strikes) {
      strike.timer -= dt;
      if (strike.timer > 0) { pending.push(strike); continue; }
      const point = { x: strike.x, y: 0, z: strike.z };
      // Off-map artillery does not distinguish friend from foe: standing in your own barrage
      // hurts. The HUD warns while the shells are inbound (see the strike rings).
      this.blast(point, strike.radius, strike.team, strike.damage, null, { friendlyFire: true });
      this.events.push({ type: 'strike-impact', position: point, radius: strike.radius, index: index++, total: COMBAT.strike.shells });
    }
    this.strikes = pending;
  }
  updatePickups(dt) {
    const remaining = [];
    for (const pickup of this.pickups) {
      pickup.life -= dt;
      if (pickup.life <= 0) continue;
      if (!this.player.alive) { remaining.push(pickup); continue; }
      if (Math.hypot(this.player.position.x - pickup.x, this.player.position.z - pickup.z) > COMBAT.pickup.radius) { remaining.push(pickup); continue; }
      const heal = Math.round(this.player.maxHealth * pickup.amount);
      const before = this.player.health;
      this.player.health = Math.min(this.player.maxHealth, this.player.health + heal);
      // A crate is a field repair, not just a top-up: it also patches tracks, turret and gun
      // so a broken section is not a death sentence for the rest of the run.
      const repaired = this.repairParts(this.player);
      this.events.push({
        type: 'pickup', id: pickup.id, amount: Math.round(this.player.health - before),
        repaired, position: { x: pickup.x, y: .6, z: pickup.z }
      });
    }
    this.pickups = remaining;
  }
  // Where would the current shot land? The ring and the trajectory preview read this.
  previewShot() {
    return this.preview || this.refreshAim();
  }
  // 目标进度（2026-12-14）：守点只在玩家站在区域内时累计；每整秒把时间与进度喂给规则层，
  // 让 `transitionRun()` 仍然是唯一的胜负判定者。
  updateObjectiveProgress(step) {
    const hold = (this.level?.objectives || []).find(objective => objective.kind === 'hold');
    if (hold && this.player.alive) {
      const [x, z] = Array.isArray(hold.position) ? hold.position : [0, 0];
      const radius = Number(hold.radius) || 12;
      if (Math.hypot(this.player.position.x - x, this.player.position.z - z) <= radius) {
        this.holdSeconds = (this.holdSeconds || 0) + step;
      }
    }
    const second = Math.floor(this.elapsed);
    if (second !== this.tickSent) {
      this.tickSent = second;
      this.events.push({ type: 'tick', elapsed: this.elapsed });
      if (hold) this.events.push({ type: 'hold-progress', seconds: this.holdSeconds || 0 });
    }
  }
  // Outcome priority inside one tick: player death wins over everything else, then victory.
  // A shell that levels the base and the last enemy in the same tick the player dies is a
  // defeat — the player is the only thing the run cannot continue without.
  checkOutcome() {
    if (!this.active) return;
    if (!this.player.alive) { this.finish('defeat'); return; }
    // 限时到点先判负：哪怕同一步里刚清完场，超时也算没守住。
    const limit = Number(this.level?.timeLimit);
    if (Number.isFinite(limit) && limit > 0 && this.elapsed >= limit) { this.finish('defeat'); return; }
    // 胜利条件来自关卡数据（`objectives`），不再写死「全歼 + 炸基地」。
    if (objectivesMet({
      level: this.level,
      defeatedEnemies: this.enemies.filter(enemy => !enemy.alive).map(enemy => enemy.levelId),
      baseDestroyed: !this.base.alive,
      holdSeconds: this.holdSeconds || 0
    })) this.finish('victory');
  }
  finish(outcome) {
    if (!this.active) return;
    this.active = false;
    this.outcome = outcome;
    this.events.push({ type: 'combat-end', outcome });
  }
  fixedUpdate(dt, input = {}) {
    if (!this.active) return;
    const step = Math.min(Math.max(Number(dt) || 0, 0), .05);
    if (!step) return;
    this.elapsed += step;
    this.updateObjectiveProgress(step);
    this.updatePlayer(step, input);
    this.updateEnemies(step);
    this.updateProjectiles(step);
    this.updatePendingImpacts(step);
    this.updateStrikes(step);
    this.updatePickups(step);
    this.checkOutcome();
  }
  takeEvents() {
    const list = this.events;
    this.events = [];
    return list;
  }
}

// ---------------------------------------------------------------- presentation layer
const RUN_EVENTS = new Set(['enemy-destroyed', 'base-destroyed', 'player-destroyed', 'combat-end', 'tick', 'hold-progress']);
const PATH_CAPACITY = 64;
const $ = selector => document.querySelector(selector);
// A soft round dot for the trajectory preview points.
function dotTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(16, 16, 2, 16, 16, 15);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(.55, 'rgba(255,238,196,.85)');
  gradient.addColorStop(1, 'rgba(255,226,166,0)');
  context.fillStyle = gradient;
  context.beginPath();
  context.arc(16, 16, 15, 0, Math.PI * 2);
  context.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createCombat({ runtime, run, scene, onEvent, onHud }) {
  const sim = new CombatSim({ run });
  const host = runtime.host;
  const units = scene.units || {};
  const effects = new THREE.Group();
  effects.name = 'combat-effects';
  scene.group.add(effects);
  const smokeMap = smokeTexture();
  const smokeUpdates = [];
  const bursts = [];
  const shells = [];
  const burstGeometry = new THREE.SphereGeometry(1, 10, 7);
  const shellGeometry = new THREE.SphereGeometry(.22, 8, 6);
  const shellMaterial = new THREE.MeshBasicMaterial({ color: '#ffe2a6' });
  for (let index = 0; index < 32; index++) {
    const mesh = new THREE.Mesh(shellGeometry, shellMaterial);
    mesh.visible = false;
    effects.add(mesh);
    shells.push(mesh);
  }
  // Tracer trail: one additive line per shell slot, vertices fading from head to tail. The
  // reference tracer renderer draws screen-space capsules with a halo; a fading line is the
  // cheapest thing at this budget that still reads as a streak instead of a travelling dot.
  const TRAIL_POINTS = 12;
  const trails = [];
  const trailHistory = [];
  for (let index = 0; index < 32; index++) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_POINTS * 3), 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL_POINTS * 3), 3));
    const material = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false });
    const line = new THREE.Line(geometry, material);
    line.visible = false;
    line.frustumCulled = false;
    effects.add(line);
    trails.push(line);
    trailHistory.push([]);
  }
  // Muzzle flash and smoke puff: pooled so firing never allocates mid-fight.
  const FLASH_TIME = .09;
  const flashGeometry = new THREE.SphereGeometry(.5, 8, 6);
  const flashes = [];
  for (let index = 0; index < 4; index++) {
    const mesh = new THREE.Mesh(flashGeometry, new THREE.MeshBasicMaterial({ color: '#fff3c4', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    mesh.visible = false;
    effects.add(mesh);
    flashes.push({ mesh, life: 0 });
  }
  const puffs = [];
  for (let index = 0; index < 6; index++) {
    const mesh = new THREE.Mesh(burstGeometry, new THREE.MeshBasicMaterial({ color: '#b9b2a6', transparent: true, opacity: 0, depthWrite: false }));
    mesh.visible = false;
    effects.add(mesh);
    puffs.push({ mesh, life: 0, duration: .55 });
  }
  // Halo sprite per shell slot: a 1 px trail line disappears at range, and the reference
  // tracers are screen-space quads with a halo. The sprite keeps the burning round readable
  // against the sky and the sand; the stretched sphere plus trail line add the streak.
  const halos = [];
  for (let index = 0; index < 32; index++) {
    // Normal blending, not additive: the level is a bright daytime scene and an additive glow
    // vanishes against sunlit road and sky. A saturated soft dot reads on both.
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: '#ffb45c', transparent: true, opacity: .9, depthWrite: false }));
    sprite.scale.setScalar(1.8);
    sprite.visible = false;
    effects.add(sprite);
    halos.push(sprite);
  }
  // Presentation-layer destruction debris. The pattern comes from the Small Magic research
  // (第一人称奶龙大战/docs/学习SmallMagic.md §2 Phase 2): blast is a notification, never part
  // of hit resolution; debris is pooled and always has a degradation path (pool exhausted =
  // no debris, battle unchanged). Simple ballistic integrator, no physics engine, no sync.
  const DEBRIS_TONE = { sandbag: '#c9b285', crate: '#a97e4f', berm: '#8f7f5f', wall: '#b7aca0', ammo: '#7d6a52' };
  const debrisGeometry = new THREE.BoxGeometry(1, 1, 1);
  const debris = [];
  for (let index = 0; index < 24; index++) {
    const material = new THREE.MeshStandardMaterial({ color: '#b9a67f', roughness: .95, transparent: true, opacity: 1 });
    const mesh = new THREE.Mesh(debrisGeometry, material);
    mesh.visible = false;
    effects.add(mesh);
    debris.push({ mesh, material, life: 0, half: .2, vel: { x: 0, y: 0, z: 0 }, spin: { x: 0, y: 0, z: 0 } });
  }
  function spawnDebris(cover) {
    if (!cover) return;
    const tone = DEBRIS_TONE[cover?.kind] || '#b9a67f';
    let spawned = 0;
    for (const piece of debris) {
      if (spawned >= 10) break;
      if (piece.life > 0) continue;
      spawned += 1;
      piece.life = 1.5;
      piece.half = .12 + Math.random() * .22;
      piece.mesh.scale.set(piece.half * (1 + Math.random()), piece.half, piece.half * (1 + Math.random()));
      piece.mesh.position.set(
        cover.x + (Math.random() - .5) * cover.half[0] * 1.6,
        Math.max(.3, cover.top * Math.random()),
        cover.z + (Math.random() - .5) * cover.half[2] * 1.6
      );
      piece.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      // Push away from the player's tank: the blast reads as coming from the shot that killed it.
      const away = Math.atan2(piece.mesh.position.x - sim.player.position.x, piece.mesh.position.z - sim.player.position.z);
      const push = 3 + Math.random() * 5;
      piece.vel.x = Math.sin(away) * push;
      piece.vel.z = Math.cos(away) * push;
      piece.vel.y = 4 + Math.random() * 5;
      piece.spin.x = (Math.random() - .5) * 8;
      piece.spin.y = (Math.random() - .5) * 8;
      piece.spin.z = (Math.random() - .5) * 8;
      piece.material.color.set(tone);
      piece.material.opacity = 1;
      piece.mesh.visible = true;
    }
  }
  function updateDebris(delta) {
    for (const piece of debris) {
      if (piece.life <= 0) continue;
      piece.life -= delta;
      piece.vel.y -= 9.8 * delta;
      piece.mesh.position.x += piece.vel.x * delta;
      piece.mesh.position.y += piece.vel.y * delta;
      piece.mesh.position.z += piece.vel.z * delta;
      piece.mesh.rotation.x += piece.spin.x * delta;
      piece.mesh.rotation.y += piece.spin.y * delta;
      piece.mesh.rotation.z += piece.spin.z * delta;
      if (piece.mesh.position.y < piece.half) {
        piece.mesh.position.y = piece.half;
        piece.vel.y *= -.35;
        piece.vel.x *= .6;
        piece.vel.z *= .6;
        piece.spin.x *= .5;
        piece.spin.y *= .5;
        piece.spin.z *= .5;
      }
      piece.material.opacity = Math.max(0, Math.min(1, piece.life / .45));
      if (piece.life <= 0) piece.mesh.visible = false;
    }
  }
  for (let index = 0; index < 16; index++) {
    const material = new THREE.MeshBasicMaterial({ color: '#ffb457', transparent: true, opacity: 0, depthWrite: false });
    const mesh = new THREE.Mesh(burstGeometry, material);
    mesh.visible = false;
    effects.add(mesh);
    bursts.push({ mesh, life: 0, duration: .45, radius: 2 });
  }
  // Impact marker: a ring where the shell will land. With a physical shell this is the only
  // honest aim aid, so it is always drawn while the battle runs.
  const marker = new THREE.Mesh(
    new THREE.RingGeometry(.55, .95, 28),
    new THREE.MeshBasicMaterial({ color: '#ffe6a8', transparent: true, opacity: .85, side: THREE.DoubleSide, depthWrite: false })
  );
  marker.rotation.x = -Math.PI / 2;
  marker.visible = false;
  effects.add(marker);
  // One reusable muzzle light instead of a light per shot: a brief flash at the barrel makes
  // firing read at a glance without adding draw calls or shader variants.
  const muzzleLight = new THREE.PointLight(0xffd9a0, 0, 24, 2);
  effects.add(muzzleLight);
  const strikeRing = new THREE.Mesh(
    new THREE.RingGeometry(2.4, 3, 36),
    new THREE.MeshBasicMaterial({ color: '#ff9a5a', transparent: true, opacity: .55, side: THREE.DoubleSide, depthWrite: false })
  );
  strikeRing.rotation.x = -Math.PI / 2;
  strikeRing.visible = false;
  effects.add(strikeRing);
  // Inbound barrage warnings: one ring per pending shell, brightening as it lands. `strikeRing`
  // only marks where a barrage *would* be called; these show where it is actually about to hit,
  // which matters now that off-map artillery can hurt the player.
  const strikeWarnings = [];
  for (let index = 0; index < COMBAT.strike.shells; index++) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1, 1.16, 40),
      new THREE.MeshBasicMaterial({ color: '#ff6a3d', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.visible = false;
    effects.add(ring);
    strikeWarnings.push(ring);
  }
  // Mortar landing warnings: a round that touches down is telegraphed for `impactDelay`
  // seconds before it detonates. Eight slots is more than the player's mortar can keep in
  // the air at its reload rate, and the ring is recycled oldest-first.
  const mortarWarnings = [];
  for (let index = 0; index < 8; index++) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(.9, 1.12, 32),
      new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.visible = false;
    effects.add(ring);
    mortarWarnings.push({ mesh: ring, life: 0, duration: 1, radius: 5 });
  }
  function spawnMortarWarning(position, radius, delay) {
    const warning = mortarWarnings.find(entry => entry.life <= 0) || mortarWarnings[0];
    warning.life = Math.max(.2, delay);
    warning.duration = warning.life;
    warning.radius = Math.max(1, radius);
    warning.mesh.position.set(position.x, .1, position.z);
    warning.mesh.visible = true;
  }
  // Dotted trajectory preview: the arc the shell will actually fly, sampled from the sim.
  // Dots read far better than a 1 px line, especially when the shot is aimed away from the
  // camera and the arc foreshortens into a near-vertical line.
  const pathGeometry = new THREE.BufferGeometry();
  pathGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PATH_CAPACITY * 3), 3));
  const pathLine = new THREE.Points(pathGeometry, new THREE.PointsMaterial({
    map: dotTexture(), color: '#ffe0a0', size: .75, sizeAttenuation: true,
    transparent: true, opacity: .85, depthWrite: false
  }));
  pathLine.frustumCulled = false;
  pathLine.visible = false;
  effects.add(pathLine);
  const pickupGroup = new THREE.Group();
  pickupGroup.name = 'pickups';
  scene.group.add(pickupGroup);
  const pickupGeometry = new THREE.BoxGeometry(1.1, 1.1, 1.1);
  const pickupMaterial = new THREE.MeshStandardMaterial({ color: '#7fd6a0', emissive: '#2f8f5c', emissiveIntensity: .8, roughness: .5 });
  const pickupMeshes = new Map();
  const haloGeometry = new THREE.RingGeometry(1.1, 1.4, 24);
  const haloMaterial = new THREE.MeshBasicMaterial({ color: '#9ef2be', transparent: true, opacity: .55, side: THREE.DoubleSide, depthWrite: false });

  const keys = new Set();
  let fireHeld = false, strikePressed = false, disposed = false, hudTimer = 0, markerTimer = 0, bannerTimer = 0;
  // A2: pause freezes the simulation, not the run state machine. `pausedAt` is the timestamp
  // of the pause so an Escape keydown delivered in the same gesture as pointerlockchange
  // (unlock -> auto pause) cannot immediately resume.
  let paused = false, pausedAt = 0;
  const cameraTarget = new THREE.Vector3(sim.player.position.x, 1.8, sim.player.position.z);
  const shotDirection = new THREE.Vector3();
  const FORWARD = new THREE.Vector3(0, 0, 1);
  const crosshair = $('#crosshair');
  const ui = {
    root: $('#combatUi'), name: $('#cuName'), health: $('#cuHealth'), healthText: $('#cuHp'),
    reload: $('#cuReload'), objective: $('#cuObjective'), timer: $('#cuTimer'),
    skill: $('#cuSkill'), gun: $('#cuGun'), hint: $('#cuHint'), feed: $('#cuFeed'),
    damage: $('#cuDamage'), banner: $('#cuBanner'), map: $('#cuMap'), locked: $('#cuLocked'),
    // Paper-slip HUD (2026-12-01): the armour diagram, the gun-solution ring and the
    // damage-direction arc are new; every one of them reads live simulation state.
    state: $('#cuState'), note: $('#cuNote'), mapScale: $('#cuMapScale'),
    gunRing: $('#cuGunRing'), link: $('#cuLink'), linkLine: $('#cuLinkLine'),
    arc: $('#cuArc'), arcPath: $('#cuArcPath'),
    parts: {
      hull: $('#cuPartHull'), tracks: $('#cuPartTracks'),
      turret: $('#cuPartTurret'), weapon: $('#cuPartWeapon')
    },
    radio: $('#cuRadio'), radioText: $('#cuRadioText'),
    faces: { front: $('#cuFaceFront'), rear: $('#cuFaceRear'), left: $('#cuFaceLeft'), right: $('#cuFaceRight') },
    // A2: the pause sheet (继续 / 重新准备 / 返回坦克仓库 / 画质). Its buttons dispatch
    // through workbench's data-action table; the combat layer only owns show/hide + freeze.
    pause: $('#combatPause')
  };
  // Radio: spoken when the browser has a Chinese voice, a two-tone chirp otherwise, and
  // always subtitled. The subtitle outlives the voice by design — sound is optional.
  let radioTimer = 0;
  const radio = createRadio({ onLine: line => showRadioLine(line) });
  // Procedural gun / hit / explosion audio. Silent in Node and until the first user gesture.
  const sfx = createSfx();
  function showRadioLine(line) {
    if (!line || !ui.radio || !ui.radioText) return;
    ui.radioText.textContent = line.text;
    ui.radio.classList.remove('warn', 'bad', 'good');
    if (line.tone) ui.radio.classList.add(line.tone);
    ui.radio.hidden = false;
    clearTimeout(radioTimer);
    radioTimer = setTimeout(() => { if (ui.radio) ui.radio.hidden = true; }, 4200);
  }
  // Chase camera state. `cameraYaw` rides the gun heading while the pointer is locked and falls
  // back to the hull heading when it is not.
  let cameraYaw = sim.player.yaw, cameraEntry = 0, cameraReady = false;
  let zoomIndex = COMBAT.camera.zoomDefault, shake = 0, locked = false;
  // `gun` (default, WoT-style: the camera rides the gun heading) or `hull` (arcade: the camera
  // rides the hull so driving turns the view; the turret stays world-locked and the reticle
  // moves off centre). V switches; there is no hidden idle heuristic.
  let cameraMode = 'gun';
  // Recoil is a visual-only kick: the shell still leaves along the simulated barrel, so a
  // shot never changes where the next one goes.
  let recoil = 0, reloadWas = 0;
  // Headless Chrome never grants pointer lock, so the probes can force the locked branch on.
  // It is diagnostic only: nothing in normal play sets it.
  let forcedLock = false;
  let cameraPitch = 0, cursorAim = null, ignoreNextMove = false;
  // `lookPitch` is the gun-mode free-look offset the mouse Y walks; the camera pitch is
  // `pitchBase + lookPitch` and never reads the barrel. `cursorAim` is the reticle position in
  // host-local pixels, which only the unlocked fallback uses.
  let lookPitch = 0;
  let firePressed = false;
  const feedItems = [];
  const damageItems = [];
  // Damage taken, split by the hull face the shell came from. The diagram on the HUD is a
  // read-out of this, not a decoration: no hit, no red.
  const facingDamage = { front: 0, rear: 0, left: 0, right: 0 };
  const FACING_LABEL = { front: '正面', rear: '车尾', left: '左侧', right: '右侧' };
  const PART_LABEL = { hull: '车体', tracks: '履带', turret: '炮塔', weapon: '武器' };
  let lastHit = null;
  // Damage-direction arc: `rel` is the bearing of the incoming shot relative to the hull
  // (0 = straight ahead, + = to the right), `amount` scales the arc length.
  let hitArc = { rel: 0, amount: 0, life: 0 };
  // Minimap event pings: {"x","z","life","tone"}. Expanding rings where something happened.
  const mapPings = [];
  const raycaster = new THREE.Raycaster();
  const aimNdc = new THREE.Vector2();
  const hostRect = () => host.getBoundingClientRect();
  const cursorCentre = () => { const rect = hostRect(); return { x: rect.width * .5, y: rect.height * .5 }; };
  function updateHint() {
    if (!ui.hint) return;
    ui.hint.textContent = locked
      ? '移动鼠标瞄准 · 左键开火 · A/D 转车体 · Q/E 缩放 · V 镜头 · F 炮火支援 · M 静音'
      : '移动光标瞄准 · 点击画面锁定鼠标后可用鼠标调炮管高度';
  }
  // Push the aim from the camera onto the world. Both paths now mean the same thing: the ray
  // under the crosshair picks the target point and the gunner solves the barrel for it, so the
  // player points at the target instead of cranking the elevation by hand. Locked uses the
  // centre ray built from `aimYaw` + the free-look pitch (not the live camera matrix: the camera
  // yaw lags the gun by a few frames, and aiming from the lagging matrix made the reticle drift
  // while turning). Unlocked uses the cursor ray.
  function applyAimFromCamera() {
    if (paused) return;
    const player = sim.player;
    if (!player.alive) return;
    const rect = hostRect();
    if (!rect.width || !rect.height) return;
    sim.autoElevation = true;
    // While the chase camera is still easing in from the free camera, hold the straight-ahead
    // aim; otherwise the first frames spin the turret towards whatever the free camera faced.
    if (cameraEntry < 1) return;
    let origin, direction;
    if (locked) {
      const pitch = cameraPitch + recoil * COMBAT.control.recoilKick;
      const cos = Math.cos(pitch);
      origin = runtime.camera.position;
      direction = { x: Math.sin(player.aimYaw) * cos, y: Math.sin(pitch), z: Math.cos(player.aimYaw) * cos };
    } else {
      const point = cursorAim || cursorCentre();
      aimNdc.set((point.x / rect.width) * 2 - 1, -((point.y / rect.height) * 2 - 1));
      raycaster.setFromCamera(aimNdc, runtime.camera);
      origin = raycaster.ray.origin; direction = raycaster.ray.direction;
    }
    const hit = sim.aimPointAt(origin, direction);
    const rayHeading = Math.atan2(direction.x, direction.z);
    const dx = hit.x - player.position.x, dz = hit.z - player.position.z;
    // A point behind the hull would spin the turret 180° (the old cursor bug), so clamp the
    // range instead of aiming backwards.
    const forward = dx * Math.sin(rayHeading) + dz * Math.cos(rayHeading);
    const distance = forward > 0 ? Math.hypot(dx, dz) : COMBAT.aim.min;
    // Locked: the ray was built from `aimYaw`, so the gun keeps that bearing. Cursor: use the
    // bearing from the HULL to the point under the cursor — the camera sits 18 m behind, and its
    // ray bearing is several degrees off for a target to the side.
    const heading = locked ? player.aimYaw : (forward > 0 ? Math.atan2(dx, dz) : rayHeading);
    const height = hit.hit ? clamp(hit.y, 0, 4) : COMBAT.aim.height;
    // Magnetic pull onto a tank the shell would already land next to. Locked play only: the
    // cursor fallback is what probes and embeds use, and there the exact aim point is the contract.
    const aim = locked ? sim.assistAim(heading, distance, height) : { heading, distance, height };
    sim.aimAlong(aim.heading, aim.distance, aim.height);
  }

  const isLocked = () => forcedLock || (typeof document !== 'undefined' && document.pointerLockElement === host);
  // SVG elements have no `hidden` property (only HTMLElement does), so the overlay nodes are
  // toggled by attribute — mixing the two is how the gun link and the damage arc ended up
  // permanently invisible while their `.hidden` expando reported "visible".
  const setHidden = (node, hidden) => {
    if (!node) return;
    if (hidden) node.setAttribute('hidden', '');
    else node.removeAttribute('hidden');
  };
  const isHidden = node => Boolean(node && node.hasAttribute('hidden'));
  const onPointerDown = event => {
    if (event.button !== 0 || paused) return;
    sfx.unlock();
    if (!locked && host.requestPointerLock) {
      // Pointer lock needs a real user gesture; a rejected promise must not surface as an
      // unhandled error in the console (the probe and some embeds call this headless).
      try {
        const request = host.requestPointerLock();
        if (request && typeof request.catch === 'function') request.catch(() => {});
      } catch { /* no pointer lock in this context */ }
    }
    fireHeld = true;
    firePressed = true;
  };
  const onPointerUp = () => { fireHeld = false; };
  // One browser event must not be able to throw the gun across the map: trackpad momentum and
  // the pointer-lock warp both produce huge deltas. 140 px is ~12° at the current sensitivity.
  const clampDelta = value => clamp(Number(value) || 0, -140, 140);
  const onMouseMove = event => {
    if (!locked || paused) return;
    // The first event after the lock is granted carries the warp to the screen centre. Eating
    // it is what stops the "view snaps backwards as soon as I click" report.
    if (ignoreNextMove) { ignoreNextMove = false; return; }
    const dx = clampDelta(event.movementX), dy = clampDelta(event.movementY);
    if (!dx && !dy) return;
    // The mouse owns the gun heading and the barrel elevation; A/D never touches either.
    //
    // Mouse right must turn the view right. The chase camera is `lookAt` a point ahead, so its
    // local +X is `(-cos yaw, 0, sin yaw)`: increasing `aimYaw` moves the forward vector against
    // that axis, i.e. it turns the view LEFT. Hence the negation — without it the turret swings
    // opposite to the hand.
    sim.turnAim(-dx * COMBAT.camera.sensitivity);
    // Mouse up (dy < 0) tilts the view up, which walks the centre ray further out; the gunner
    // then solves the barrel for that range. The barrel itself is never hand-cranked any more.
    lookPitch = clamp(lookPitch - dy * COMBAT.camera.lookSensitivity, COMBAT.camera.lookMin, COMBAT.camera.lookMax);
  };
  // Cursor fallback: without pointer lock (embedded pane, or a headless probe) the turret
  // chases the world point under the real cursor, the way the reference build falls back. The
  // actual aiming happens per frame in applyAimFromCamera, so the reticle also tracks the
  // camera while the tank drives.
  const onPointerMove = event => {
    if (locked || disposed || paused) return;
    const rect = host.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    cursorAim = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const stepZoom = step => {
    zoomIndex = clamp(zoomIndex + step, 0, COMBAT.camera.zoom.length - 1);
    cameraReady = false;
  };
  const onWheel = event => {
    if (disposed || paused) return;
    event.preventDefault();
    stepZoom(event.deltaY < 0 ? -1 : 1);
  };
  const onLockChange = () => {
    const next = isLocked();
    if (next === locked) return;
    locked = next;
    if (locked) {
      ignoreNextMove = true;
      if (!cursorAim) cursorAim = cursorCentre();
      feed('鼠标已锁定 · 左键开火 · A/D 转车体 · Esc 解锁');
    } else {
      cursorAim = null;
      feed('鼠标已解锁 · 移动光标仍可瞄准 · 点击画面锁定视角');
      // A2: Esc under pointer lock is consumed by the browser to release the lock, so the
      // keydown never reaches us. Losing the lock mid-battle therefore pauses too — the
      // first Esc pauses, the HUD pause slip is the always-clickable path.
      if (sim.active && !paused && !disposed) pause();
    }
    if (ui.locked) ui.locked.hidden = !locked;
    updateHint();
  };
  // Clear held input on BOTH edges of a pause: pausing must not leave W latched in `keys`
  // (otherwise the tank drives off the moment the player resumes), and resuming must not
  // inherit a fire press that happened before the pause.
  function clearCombatInput() {
    keys.clear();
    fireHeld = false; firePressed = false; strikePressed = false;
  }
  function pause() {
    if (paused || disposed || !sim.active) return false;
    paused = true;
    pausedAt = performance.now();
    clearCombatInput();
    setHidden(ui.pause, false);
    if (ui.root) { ui.root.classList.add('paused'); ui.root.setAttribute('aria-hidden', 'false'); }
    host.style.cursor = '';
    // Snapshot the frozen clock once so the HUD shows the exact instant the simulation stopped.
    updateHud();
    onHud?.(hudSnapshot());
    if (locked && !forcedLock && document.pointerLockElement === host) document.exitPointerLock?.();
    runtime.invalidate();
    return true;
  }
  function resume() {
    if (!paused || disposed) return false;
    paused = false;
    pausedAt = 0;
    clearCombatInput();
    setHidden(ui.pause, true);
    if (ui.root) { ui.root.classList.remove('paused'); ui.root.setAttribute('aria-hidden', 'true'); }
    host.style.cursor = 'none';
    runtime.invalidate();
    return true;
  }
  const isEditable = target => target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable);
  const onKeyDown = event => {
    if (disposed) return;
    // A2: Esc pauses; while paused Esc resumes after a short guard. The guard exists because
    // some browsers deliver keydown(Escape) right after pointerlockchange(unlock), and that
    // same gesture must only pause, never pause-then-resume.
    if (event.code === 'Escape') {
      event.preventDefault();
      if (paused) { if (performance.now() - pausedAt > 350) resume(); }
      else pause();
      return;
    }
    if (paused) return;
    if (isEditable(event.target)) return;
    sfx.unlock();
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(event.code)) { keys.add(event.code); event.preventDefault(); }
    if (event.code === 'Space') { fireHeld = true; firePressed = true; event.preventDefault(); }
    if (event.code === 'KeyF') { strikePressed = true; event.preventDefault(); }
    // Q/E and the wheel are camera zoom, the standard tank-game ladder.
    if (event.code === 'KeyQ') { stepZoom(1); event.preventDefault(); }
    if (event.code === 'KeyE') { stepZoom(-1); event.preventDefault(); }
    if (event.code === 'KeyC') { sim.recenter(); event.preventDefault(); }
    if (event.code === 'KeyV') {
      cameraMode = cameraMode === 'gun' ? 'hull' : 'gun';
      feed(cameraMode === 'hull' ? '镜头：跟车体（准星会偏离画面中心）' : '镜头：跟炮口', 'warn');
      event.preventDefault();
    }
    if (event.code === 'KeyM') {
      const muted = sfx.toggleMuted();
      feed(muted ? '音效已静音（M 恢复）' : '音效已开启', 'warn');
      event.preventDefault();
    }
  };
  const onKeyUp = event => { keys.delete(event.code); if (event.code === 'Space') fireHeld = false; };
  const onBlur = () => { keys.clear(); fireHeld = false; firePressed = false; };
  host.addEventListener('pointerdown', onPointerDown);
  host.addEventListener('pointermove', onPointerMove);
  host.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('pointerup', onPointerUp);
  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('pointerlockchange', onLockChange);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  runtime.controls.enabled = false;
  runtime.setKeyboardPan(false);
  // A preset tween or "复位" during the battle would fight the chase camera every frame.
  runtime.setAutoRotate(false);
  runtime.lockCamera(true);
  host.style.cursor = 'none';
  if (ui.root) ui.root.hidden = false;
  if (ui.locked) ui.locked.hidden = true;
  if (ui.name && run.tank?.blueprint?.name) ui.name.textContent = run.tank.blueprint.name;
  updateHint();
  if (ui.banner) { ui.banner.hidden = false; ui.banner.textContent = '战斗开始 · 左键开火 · A/D 转车体'; clearTimeout(bannerTimer); bannerTimer = setTimeout(() => { if (ui.banner) ui.banner.hidden = true; }, 2800); }

  function feed(text, tone = '') {
    if (!ui.feed) return;
    feedItems.push({ text, tone, life: 4.5 });
    if (feedItems.length > 4) feedItems.shift();
    renderFeed();
  }
  function renderFeed() {
    if (!ui.feed) return;
    ui.feed.innerHTML = feedItems.map(item => '<span class="cu-feed-item ' + item.tone + '">' + item.text + '</span>').join('');
  }
  function spawnBurst(position, radius, color) {
    const burst = bursts.find(entry => entry.life <= 0) || bursts[0];
    burst.life = burst.duration;
    burst.radius = radius;
    burst.mesh.position.set(position.x, Math.max(position.y, .3), position.z);
    burst.mesh.material.color.set(color || '#ffb457');
    burst.mesh.visible = true;
  }
  function addDamage(text, position, tone = '') {
    if (!ui.damage) return;
    if (damageItems.length > 12) damageItems.shift();
    const element = document.createElement('span');
    element.className = 'cu-damage-item ' + tone;
    element.textContent = text;
    ui.damage.append(element);
    damageItems.push({ element, life: 1.15, position: { ...position }, rise: 0 });
  }
  // A shell that lands on the player is the one moment the HUD has to answer "from where?".
  // The sim reports the impact point, so the facing is derived, never guessed.
  function registerPlayerHit(event) {
    const player = sim.player;
    let facing = 'front';
    const from = event.from;
    if (from) {
      const bearing = wrap(Math.atan2(from.x - player.position.x, from.z - player.position.z) - player.yaw);
      const absolute = Math.abs(bearing);
      facing = absolute < Math.PI * .25 ? 'front' : absolute > Math.PI * .75 ? 'rear' : bearing > 0 ? 'right' : 'left';
      hitArc.rel = bearing;
    } else {
      hitArc.rel = 0;
    }
    hitArc.amount = clamp(event.damage / Math.max(1, player.maxHealth) * 2.4, .2, 1);
    hitArc.life = .85;
    facingDamage[facing] += event.damage;
    const section = event.section || 'hull';
    lastHit = { facing, label: FACING_LABEL[facing], section, sectionLabel: PART_LABEL[section], damage: Math.round(event.damage), at: sim.elapsed };
    pushPing(player.position.x, player.position.z, 'bad', .8);
  }
  function pushPing(x, z, tone, life = .7) {
    if (mapPings.length > 14) mapPings.shift();
    mapPings.push({ x, z, tone, life });
  }
  // Segment level 0..3 from each face's share of the total damage taken.
  // Four integrity bars: hull is the main pool, the other three are the sectional pools the
  // simulation breaks independently. A bar at zero is struck through and hatched.
  function updateParts() {
    const player = sim.player;
    const sections = ['hull', 'tracks', 'turret', 'weapon'];
    for (const section of sections) {
      const node = ui.parts?.[section];
      if (!node) continue;
      const state = sim.partState(player, section);
      const ratio = state ? clamp(state.health / Math.max(1, state.maxHealth), 0, 1) : 0;
      const row = node.closest('.cu-part');
      node.style.width = String(ratio * 100) + '%';
      if (row) {
        row.dataset.level = ratio <= 0 ? '3' : ratio < .34 ? '2' : ratio < .67 ? '1' : '0';
        row.classList.toggle('broken', Boolean(state?.broken) || ratio <= 0);
      }
    }
  }
  function updateArmor() {
    if (!ui.faces.front) return;
    const total = facingDamage.front + facingDamage.rear + facingDamage.left + facingDamage.right;
    for (const [key, node] of Object.entries(ui.faces)) {
      if (!node) continue;
      const share = total ? facingDamage[key] / total : 0;
      const level = share < .02 ? 0 : share < .18 ? 1 : share < .34 ? 2 : 3;
      node.dataset.level = String(level);
    }
    if (ui.note) {
      const health = sim.player.health / Math.max(1, sim.player.maxHealth);
      const tag = health > .66 ? '轻损' : health > .33 ? '受损' : '重损';
      ui.note.innerHTML = total
        ? `上次受击 <b>${lastHit ? lastHit.label : '未知'}${lastHit && lastHit.section !== 'hull' ? ' · ' + lastHit.sectionLabel : ''}</b> · −${lastHit ? lastHit.damage : 0} · 累计 ${Math.round(total)} · ${tag}`
        // 空状态只说这一件事：没挨打。血条与右上「完好」已经在说装甲状态，不再重复一遍。
        : '尚无受击记录';
    }
  }
  // Screen-space arc around the reticle pointing at where the shot came from.
  function arcPath(cx, cy, radius, centre, halfWidth) {
    const start = centre - halfWidth, end = centre + halfWidth;
    const x0 = cx + Math.sin(start) * radius, y0 = cy - Math.cos(start) * radius;
    const x1 = cx + Math.sin(end) * radius, y1 = cy - Math.cos(end) * radius;
    const large = halfWidth * 2 > Math.PI ? 1 : 0;
    return `M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${radius} ${radius} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  function updateHitArc(delta, cx, cy) {
    if (!ui.arc || !ui.arcPath) return;
    hitArc.life = Math.max(0, hitArc.life - delta);
    if (hitArc.life <= 0) { setHidden(ui.arc, true); return; }
    const half = .16 + hitArc.amount * .3;
    setHidden(ui.arc, false);
    ui.arcPath.setAttribute('d', arcPath(cx, cy, 96, hitArc.rel, half));
    ui.arcPath.style.strokeOpacity = String(clamp(hitArc.life / .85, 0, 1) * (.35 + hitArc.amount * .65));
    ui.arcPath.style.strokeWidth = String(6 + hitArc.amount * 6);
  }
  // Zero the instance range of one cover so a destroyed sandbag really disappears from the
  // scene the collision list already stopped using.
  const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  function hideCover(id) {
    const info = scene.group?.userData?.cover;
    const range = info?.ranges?.get(id);
    const mesh = range ? info.meshes.get(range.kind) : null;
    if (!mesh) return;
    for (let index = range.start; index < range.start + range.count; index++) mesh.setMatrixAt(index, zeroMatrix);
    mesh.instanceMatrix.needsUpdate = true;
  }
  function hideUnit(id) {
    // The floating name label belongs to the tank: leaving it over a burning wreck reads as
    // still alive at a glance.
    const label = units.labels?.get(id);
    if (label) label.visible = false;
    if (id === 'player') {
      if (units.player?.object) units.player.object.visible = false;
      return;
    }
    if (id === 'base') {
      if (units.base) units.base.visible = false;
      return;
    }
    const object = units.enemies?.get(id);
    if (object) object.visible = false;
    const unit = sim.units.find(entry => entry.id === id);
    if (unit) smokeUpdates.push(smokeColumn(scene.group, [unit.position.x, .4, unit.position.z], { count: 18, size: 2.6, map: smokeMap }));
  }
  function drainEvents() {
    for (const event of sim.takeEvents()) {
      if (event.type === 'impact') {
        spawnBurst(event.position, Math.max(1.2, event.radius * 2.2), event.kind === 'ground' ? '#d9c08a' : '#ffb457');
        sfx.explode(Math.hypot(event.position.x - sim.player.position.x, event.position.z - sim.player.position.z));
      }
      else if (event.type === 'fired') {
        const playerShot = event.owner === 'player';
        spawnBurst(event.position, playerShot ? 1.9 : 1.2, '#ffe7b8');
        // Muzzle flash + smoke puff at the barrel, for every shot whoever fired it.
        const flash = flashes.find(entry => entry.life <= 0) || flashes[0];
        flash.life = FLASH_TIME;
        flash.mesh.position.set(event.position.x, event.position.y, event.position.z);
        const puff = puffs.find(entry => entry.life <= 0) || puffs[0];
        puff.life = puff.duration;
        puff.mesh.position.set(event.position.x, Math.max(.5, event.position.y - .3), event.position.z);
        if (playerShot) {
          // Recoil, muzzle light and boom: the three things that make a shot read as a shot.
          recoil = 1;
          muzzleLight.position.set(event.position.x, event.position.y, event.position.z);
          muzzleLight.intensity = 2.6;
          sfx.fire(sim.player.weapon?.projectile);
          shake = Math.min(1, shake + .26);
        } else {
          const distance = Math.hypot(event.position.x - sim.player.position.x, event.position.z - sim.player.position.z);
          if (distance < 80) sfx.fire('shell', Math.max(.12, 1 - distance / 90));
          shake = Math.min(1, shake + .1);
        }
      }
      else if (event.type === 'hit') {
        addDamage('-' + Math.round(event.damage), event.position, event.unit === 'player' ? 'bad' : 'good');
        sfx.hit(event.unit === 'player');
        if (event.unit === 'player') {
          shake = Math.min(1, shake + .5);
          registerPlayerHit(event);
        } else {
          if (crosshair) { crosshair.classList.remove('hit'); void crosshair.offsetWidth; crosshair.classList.add('hit'); }
          const target = sim.units.find(entry => entry.id === event.unit);
          if (target) pushPing(target.position.x, target.position.z, 'good', .55);
        }
      }
      else if (event.type === 'cover-destroyed') { hideCover(event.id); spawnBurst(event.position, 3, '#c8a271'); spawnDebris(sim.cover.find(entry => entry.id === event.id)); }
      else if (event.type === 'strike-called') {
        feed('炮火支援：' + COMBAT.strike.shells + ' 发覆盖，注意落点', 'warn');
        const inZone = Math.hypot(sim.player.position.x - event.position.x, sim.player.position.z - event.position.z) < COMBAT.strike.spread + COMBAT.strike.radius;
        if (inZone) feed('警告：你就在覆盖区内', 'bad');
        radio.say(strikeCallLine(inZone));
      }
      else if (event.type === 'strike-impact') {
        spawnBurst(event.position, 6, '#ffb457');
        sfx.explode(Math.hypot(event.position.x - sim.player.position.x, event.position.z - sim.player.position.z));
        shake = Math.min(1, shake + .35);
        const line = strikeImpactLine(event.index, event.total);
        if (line) radio.say(line);
      }
      else if (event.type === 'impact-warning') {
        spawnMortarWarning(event.position, event.radius, event.delay);
        const near = Math.hypot(sim.player.position.x - event.position.x, sim.player.position.z - event.position.z) < event.radius + 3;
        if (near) feed('迫击炮弹落点就在附近 · ' + event.delay.toFixed(1) + ' 秒后起爆', 'bad');
      }
      else if (event.type === 'pickup') {
        addDamage('+' + event.amount, event.position, 'heal');
        sfx.ready();
        const repaired = event.repaired?.length ? ' · 修复' + event.repaired.map(part => PART_LABEL[part]).join('/') : '';
        feed('拾取维修箱 +' + event.amount + ' 生命' + repaired, 'good');
      }
      else if (event.type === 'part-destroyed') {
        if (event.unit === 'player') {
          feed(PART_LABEL[event.part] + '被击毁' + (event.part === 'tracks' ? ' · 机动下降' : event.part === 'turret' ? ' · 炮塔无法转动' : ' · 无法开火'), 'bad');
          shake = Math.min(1, shake + .55);
        } else feed('敌方' + PART_LABEL[event.part] + '被击毁', 'good');
      }
      else if (event.type === 'destroyed') {
        hideUnit(event.unit);
        spawnBurst(sim.units.find(entry => entry.id === event.unit)?.position || { x: 0, y: 1, z: 0 }, 4, '#ff9a4d');
        sfx.explode(0);
        if (event.team === 'enemy') { feed('击毁敌方坦克', 'good'); shake = Math.min(1, shake + .3); }
      }
      else if (RUN_EVENTS.has(event.type)) onEvent?.(event);
    }
  }
  function syncPickups() {
    for (const pickup of sim.pickups) {
      let mesh = pickupMeshes.get(pickup.id);
      if (!mesh) {
        mesh = new THREE.Group();
        const box = new THREE.Mesh(pickupGeometry, pickupMaterial);
        box.position.y = .75;
        const halo = new THREE.Mesh(haloGeometry, haloMaterial);
        halo.rotation.x = -Math.PI / 2;
        halo.position.y = .05;
        mesh.add(box, halo);
        mesh.userData.spin = 0;
        pickupGroup.add(mesh);
        pickupMeshes.set(pickup.id, mesh);
      }
      mesh.position.set(pickup.x, 0, pickup.z);
      mesh.visible = pickup.life > 5 || Math.floor(pickup.life * 6) % 2 === 0;
      mesh.userData.spin += .02;
      mesh.children[0].rotation.y = mesh.userData.spin;
      mesh.children[0].position.y = .75 + Math.sin(mesh.userData.spin * 1.6) * .12;
    }
    for (const [id, mesh] of pickupMeshes) {
      if (sim.pickups.some(pickup => pickup.id === id)) continue;
      mesh.removeFromParent();
      pickupMeshes.delete(id);
    }
  }
  function syncVisuals(delta) {
    const player = sim.player;
    const playerObject = units.player?.object;
    if (playerObject) {
    playerObject.position.set(player.position.x, player.position.y || 0, player.position.z);
      playerObject.rotation.y = player.yaw;
      if (units.player.turret) units.player.turret.rotation.y = player.turretYaw;
      if (units.player.pivot) units.player.pivot.rotation.x = -player.pitch - recoil * .1;
    }
    for (const enemy of sim.enemies) {
      const object = units.enemies?.get(enemy.id);
      if (!object || !enemy.alive) continue;
        object.position.set(enemy.position.x, enemy.position.y || 0, enemy.position.z);
      object.rotation.y = enemy.yaw;
    }
    for (let index = 0; index < shells.length; index++) {
      const shot = sim.projectiles[index];
      const mesh = shells[index];
      const line = trails[index];
      const history = trailHistory[index];
      if (!shot) {
        mesh.visible = false;
        history.length = 0;
        line.visible = false;
        halos[index].visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.position.set(shot.position.x, shot.position.y, shot.position.z);
      halos[index].position.set(shot.position.x, shot.position.y, shot.position.z);
      halos[index].visible = true;
      // Stretch the sphere along its velocity so a fast shell reads as a tracer instead of a
      // dot that teleports between frames.
      shotDirection.set(shot.velocity.x, shot.velocity.y, shot.velocity.z);
      const length = shotDirection.length();
      if (length > 1e-4) {
        shotDirection.multiplyScalar(1 / length);
        mesh.quaternion.setFromUnitVectors(FORWARD, shotDirection);
        mesh.scale.set(1, 1, 3.2);
      }
      // Trail: newest sample at the head, fading toward the tail. Reset when a slot is reused
      // by a different shell so the streak never jumps across the map.
      const last = history[history.length - 1];
      if (!last || last.id !== shot.id) {
        history.length = 0;
        history.push({ x: shot.position.x, y: shot.position.y, z: shot.position.z, id: shot.id });
      } else {
        history.push({ x: shot.position.x, y: shot.position.y, z: shot.position.z, id: shot.id });
        if (history.length > TRAIL_POINTS) history.shift();
      }
      if (history.length < 2) { line.visible = false; continue; }
      const positions = line.geometry.getAttribute('position');
      const colors = line.geometry.getAttribute('color');
      for (let point = 0; point < TRAIL_POINTS; point++) {
        const sample = history[Math.max(0, history.length - 1 - point)];
        positions.setXYZ(point, sample.x, sample.y, sample.z);
        const fade = 1 - point / (TRAIL_POINTS - 1);
        colors.setXYZ(point, fade, fade * .85, fade * .5);
      }
      positions.needsUpdate = true;
      colors.needsUpdate = true;
      line.visible = true;
    }
    for (const burst of bursts) {
      if (burst.life <= 0) { burst.mesh.visible = false; continue; }
      burst.life -= delta;
      const progress = 1 - Math.max(burst.life, 0) / burst.duration;
      burst.mesh.visible = true;
      burst.mesh.scale.setScalar(burst.radius * (.35 + progress * .9));
      burst.mesh.material.opacity = Math.max(0, .85 * (1 - progress));
    }
    for (const flash of flashes) {
      if (flash.life <= 0) { flash.mesh.visible = false; continue; }
      flash.life -= delta;
      const progress = 1 - Math.max(flash.life, 0) / FLASH_TIME;
      flash.mesh.visible = true;
      flash.mesh.scale.setScalar(.6 + progress * 1.2);
      flash.mesh.material.opacity = Math.max(0, .9 * (1 - progress));
    }
    for (const puff of puffs) {
      if (puff.life <= 0) { puff.mesh.visible = false; continue; }
      puff.life -= delta;
      const progress = 1 - Math.max(puff.life, 0) / puff.duration;
      puff.mesh.visible = true;
      puff.mesh.scale.setScalar(.5 + progress * 1.7);
      puff.mesh.material.opacity = Math.max(0, .3 * (1 - progress));
    }
    updateDebris(delta);
    for (let index = smokeUpdates.length - 1; index >= 0; index--) smokeUpdates[index](delta);
    syncPickups();
  }
  // Aim feedback: the reticle (where the player is pointing) and the impact ring (where the
  // shell will actually land, which lags while the turret slews). Both are projected from the
  // live simulation, so neither can lie about the shot.
  function updateAimVisuals(delta) {
    markerTimer += delta;
    if (markerTimer < .05) return;
    markerTimer = 0;
    const preview = sim.previewShot();
    if (preview) {
      marker.visible = true;
      marker.position.set(preview.x, Math.max(preview.y, .06) + .05, preview.z);
      // Keep the ring readable at long range: a fixed-size ring 120 m out is a few pixels.
      const distance = Math.hypot(preview.x - sim.player.position.x, preview.z - sim.player.position.z);
      marker.scale.setScalar(clamp(distance * .022, .7, 2.6) * (preview.kind === 'unit' || preview.kind === 'base' ? .75 : 1));
      marker.material.color.set(preview.kind === 'unit' || preview.kind === 'base' ? '#ff8f6a' : '#ffe6a8');
    } else marker.visible = false;
    const points = sim.samplePath(28);
    const attribute = pathGeometry.attributes.position;
    const array = attribute.array;
    const count = Math.min(points.length, PATH_CAPACITY);
    for (let index = 0; index < count; index++) {
      array[index * 3] = points[index].x;
      array[index * 3 + 1] = Math.max(.06, points[index].y) + .05;
      array[index * 3 + 2] = points[index].z;
    }
    attribute.needsUpdate = true;
    pathGeometry.setDrawRange(0, count);
    pathLine.visible = count > 1 && sim.player.alive;
    strikeRing.visible = sim.strikeCooldown <= 0 && sim.player.alive;
    if (strikeRing.visible) strikeRing.position.set(sim.playerAim.x, .08, sim.playerAim.z);
    // Inbound shells: ring per pending strike, scaled by its radius and brightening as the
    // timer runs out. Five rings walking across the ground is the readable "get out" signal.
    const warnWindow = COMBAT.strike.first + COMBAT.strike.gap * COMBAT.strike.shells;
    for (let index = 0; index < strikeWarnings.length; index++) {
      const strike = sim.strikes[index], ring = strikeWarnings[index];
      if (!strike) { ring.visible = false; continue; }
      const urgency = clamp(1 - strike.timer / warnWindow, 0, 1);
      ring.visible = true;
      ring.position.set(strike.x, .09, strike.z);
      ring.scale.setScalar(strike.radius * (1.35 - .35 * urgency));
      ring.material.opacity = .2 + .6 * urgency;
      ring.material.color.set(urgency > .75 ? '#ff3b24' : '#ff6a3d');
    }
    for (const warning of mortarWarnings) {
      if (warning.life <= 0) { warning.mesh.visible = false; continue; }
      warning.life = Math.max(0, warning.life - delta);
      const urgency = clamp(1 - warning.life / warning.duration, 0, 1);
      warning.mesh.visible = true;
      warning.mesh.scale.setScalar(warning.radius * (1.1 - .45 * urgency));
      warning.mesh.material.opacity = .18 + .7 * urgency;
      warning.mesh.material.color.set(urgency > .8 ? '#ff4a2a' : '#ffb347');
    }
  }
  // Pull the orbit camera in when scenery sits between it and the hull. A 21 m orbit next to a
  // berm otherwise parks the camera inside the geometry, which reads as the view "clipping
  // through the wall".
  function cameraPullIn(from, to) {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-3) return 1;
    const direction = { x: dx / length, y: dy / length, z: dz / length };
    let fraction = 1;
    for (const cover of sim.cover) {
      if (!cover.alive) continue;
      const t = rayBoxT(from, direction, { x: cover.x, y: cover.top - cover.half[1], z: cover.z }, cover.half);
      if (t !== null && t > 0 && t < length) fraction = Math.min(fraction, Math.max(.16, (t - .5) / length));
    }
    return fraction;
  }
  function updateCamera(delta) {
    const player = sim.player;
    const cam = COMBAT.camera;
    const distance = cam.zoom[zoomIndex];
    const height = distance * cam.heightRatio;
    // While locked the camera rides the gun heading and trails the barrel elevation, so the
    // impact point stays on screen while raising the gun does not spin the view 1:1. Without the
    // lock it parks behind the hull and the cursor picks the target.
    const hullCamera = cameraMode === 'hull';
    const anchorYaw = hullCamera ? player.yaw : (locked ? player.aimYaw : player.yaw);
    const hullPitch = -Math.atan2(height, distance + COMBAT.aim.fallback);
    // Hull mode follows the hull with a small share of the barrel so a long shot does not push
    // the reticle off the top of the screen; gun mode keeps the WoT contract (trail the gun).
    const wantPitch = hullCamera
      ? hullPitch + cam.pitchBase + cam.hullPitchFollow * player.pitch
      : (locked ? cameraPitchFor(lookPitch) : hullPitch);
    if (!cameraReady) {
      // Start from wherever the player left the free camera, so entering the battle eases in
      // instead of snapping to a new angle.
      const dx = runtime.camera.position.x - player.position.x;
      const dz = runtime.camera.position.z - player.position.z;
      const offsetYaw = Math.hypot(dx, dz) > 2 ? wrap(Math.atan2(-dx, -dz)) : anchorYaw;
      cameraYaw = Math.abs(wrap(anchorYaw - offsetYaw)) < Math.PI * .5 ? anchorYaw : offsetYaw;
      cameraPitch = wantPitch;
      cameraReady = true;
    }
    cameraEntry = Math.min(1, cameraEntry + delta / cam.entryTime);
    const ease = cameraEntry * cameraEntry * (3 - 2 * cameraEntry);
    cameraYaw = followYaw(cameraYaw, anchorYaw, delta, { lambda: (hullCamera ? cam.hullYawLambda : cam.yawLambda) * (.35 + .65 * ease) });
    cameraPitch = damp(cameraPitch, wantPitch, cam.pitchLambda, delta);
    // Recoil is a view kick only; the next shell still leaves along the simulated barrel.
    const viewPitch = cameraPitch + recoil * COMBAT.control.recoilKick;
    // Pivot at the turret ring, not mid-hull: the camera looks over the barrel instead of at
    // the middle of the vehicle (the reference rig pivots over the turret).
    const pivot = { x: player.position.x, y: (player.position.y || 0) + 2.1, z: player.position.z };
    const want = {
      x: player.position.x - Math.sin(cameraYaw) * distance,
      y: player.position.y + height,
      z: player.position.z - Math.cos(cameraYaw) * distance
    };
    const pull = cameraPullIn(pivot, want);
    const desired = new THREE.Vector3(
      pivot.x + (want.x - pivot.x) * pull,
      Math.max(1.15, pivot.y + (want.y - pivot.y) * pull),
      pivot.z + (want.z - pivot.z) * pull
    );
    runtime.camera.position.lerp(desired, 1 - Math.exp(-cam.positionLambda * (.2 + .8 * ease) * delta));
    // Look straight down the camera's own forward vector. No "look-ahead point" any more: a
    // fixed look target is what made the crosshair drift off the aim point.
    const cos = Math.cos(viewPitch);
    cameraTarget.set(
      runtime.camera.position.x + Math.sin(cameraYaw) * cos * 40,
      runtime.camera.position.y + Math.sin(viewPitch) * 40,
      runtime.camera.position.z + Math.cos(cameraYaw) * cos * 40
    );
    // Impact shake decays quickly; the punch itself is applied as rotation further down, after
    // the aim raycast, so shaking never drags the view off the target or shakes the aim.
    if (shake > .001) shake = Math.max(0, shake - delta * COMBAT.camera.shakeDecay);
    runtime.controls.target.copy(cameraTarget);
    runtime.camera.lookAt(cameraTarget);
    // The renderer refreshes these, but the reticle raycast and the HUD projection run before
    // the next draw; a stale matrix would aim at last frame's view.
    runtime.camera.updateMatrixWorld();
    applyAimFromCamera();
    updateCrosshair(delta);
    // Trauma-style rotational shake (the reference rig shakes rotation, not position): punch
    // without displacing the view. Applied after the aim raycast and the crosshair projection
    // so neither is shaken; the renderer picks the rotation up on the next draw.
    if (shake > .001) {
      runtime.camera.rotateZ((Math.random() - .5) * shake * .05);
      runtime.camera.rotateX((Math.random() - .5) * shake * .035);
    }
  }
  // Projecting a world point to host pixels. The old version treated `ndc.z > 1` as "behind
  // the camera", but near the far plane ndc.z also approaches 1 (a shell landing 120 m out sits
  // at 0.998 with this level's far plane), so the gun ring vanished on long shots. Test the
  // camera-space direction instead, and keep `ndc.z > 1` only as the far-plane cut.
  const projectScratch = new THREE.Vector3();
  const projectForward = new THREE.Vector3();
  function projectPoint(point) {
    const rect = host.getBoundingClientRect();
    const camera = runtime.camera;
    projectScratch.set(point.x - camera.position.x, point.y - camera.position.y, point.z - camera.position.z);
    projectForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    if (projectScratch.dot(projectForward) <= 1) return null;
    const vector = projectScratch.set(point.x, point.y, point.z).project(camera);
    if (vector.z > 1) return null;
    return { x: (vector.x * .5 + .5) * rect.width, y: (-vector.y * .5 + .5) * rect.height };
  }
  // The crosshair is drawn ON THE IMPACT POINT, not pinned to the middle of the screen: the
  // player raises the barrel with the mouse and the reticle climbs the screen as the shell lands
  // further out, which is what makes "adjust the height" legible. Gold means the shot is on a
  // unit/base; the turret still slewing only changes the colour, not where the shell goes.
  function updateCrosshair(delta = 0) {
    if (!crosshair) return;
    const player = sim.player;
    // The gun-solution ring is retired: the crosshair itself is the solution now, so a second
    // ring could only ever be a duplicate.
    setHidden(ui.gunRing, true);
    setHidden(ui.link, true);
    if (!player.alive) {
      crosshair.hidden = true;
      setHidden(ui.arc, true);
      return;
    }
    crosshair.hidden = false;
    const rect = host.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    let cx, cy;
    const preview = sim.preview;
    const onTarget = Boolean(preview && (preview.kind === 'unit' || preview.kind === 'base'));
    const impact = preview ? projectPoint({ x: preview.x, y: Math.max(preview.y, .2), z: preview.z }) : null;
    if (impact) {
      cx = clamp(impact.x, 16, rect.width - 16);
      cy = clamp(impact.y, 16, rect.height - 16);
    } else if (!locked && cursorAim) {
      cx = clamp(cursorAim.x, 16, rect.width - 16);
      cy = clamp(cursorAim.y, 16, rect.height - 16);
    } else {
      cx = rect.width * .5; cy = rect.height * .5;
    }
    crosshair.style.left = cx.toFixed(1) + 'px';
    crosshair.style.top = cy.toFixed(1) + 'px';
    const aligned = Math.abs(wrap(player.aimYaw - player.yaw - player.turretYaw)) < .035;
    crosshair.classList.toggle('locked', aligned && onTarget);
    crosshair.classList.toggle('aiming', aligned && !onTarget);
    updateHitArc(delta, cx, cy);
  }
  function updateDamageItems(delta) {
    if (!ui.damage) return;
    for (let index = damageItems.length - 1; index >= 0; index--) {
      const item = damageItems[index];
      item.life -= delta;
      item.rise += delta * 34;
      if (item.life <= 0) { item.element.remove(); damageItems.splice(index, 1); continue; }
      const screen = projectPoint(item.position);
      if (!screen) { item.element.style.opacity = '0'; continue; }
      item.element.style.opacity = String(Math.min(1, item.life * 1.6));
      item.element.style.transform = 'translate(' + screen.x.toFixed(1) + 'px, ' + (screen.y - item.rise).toFixed(1) + 'px)';
    }
  }
  // The minimap is a battle map on paper, in the same visual language as the dossier: warm
  // ground, blue survey grid, hatched obstacles, hand-inked markers. Event pings expand where
  // something happened, the way a commander marks a report on a printed map.
  function drawMinimap() {
    const canvas = ui.map;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const width = canvas.width, height = canvas.height;
    const minZ = sim.limits.z[0], maxZ = sim.limits.z[1];
    const span = Math.max(1, maxZ - minZ), halfX = Math.max(1, sim.limits.x);
    const toX = x => ((x / halfX) * .5 + .5) * width;
    const toY = z => height - ((z - minZ) / span) * height;
    const scaleX = width / (halfX * 2), scaleY = height / span;
    const player = sim.player;
    const heading = player?.alive ? player.yaw : 0;
    context.clearRect(0, 0, width, height);
    // Paper + survey grid (the grid is paper, not map: it stays upright).
    context.fillStyle = '#efe6cf';
    context.fillRect(0, 0, width, height);
    context.strokeStyle = 'rgba(47,79,122,.13)';
    context.lineWidth = 1;
    for (let x = 0; x < width; x += 28) { context.beginPath(); context.moveTo(x + .5, 0); context.lineTo(x + .5, height); context.stroke(); }
    for (let y = 0; y < height; y += 28) { context.beginPath(); context.moveTo(0, y + .5); context.lineTo(width, y + .5); context.stroke(); }
    // B6（2026-12-18）：小地图随车头旋转——车头永远朝上。世界坐标仍走 toX/toY，
    // 由 canvas 变换绕玩家所在点转 -heading；玩家箭头在旋转坐标系里只再转 -turretYaw。
    context.save();
    if (heading) {
      const hx = toX(player.position.x), hy = toY(player.position.z);
      context.translate(hx, hy);
      context.rotate(-heading);
      context.translate(-hx, -hy);
    }
    // The road: a pale band down the middle of the corridor.
    context.fillStyle = 'rgba(221,208,180,.85)';
    const roadHalf = 10 * scaleX;
    context.fillRect(width / 2 - roadHalf, 0, roadHalf * 2, height);
    context.strokeStyle = 'rgba(138,124,99,.55)';
    context.beginPath();
    context.moveTo(width / 2 - roadHalf + .5, 0); context.lineTo(width / 2 - roadHalf + .5, height);
    context.moveTo(width / 2 + roadHalf + .5, 0); context.lineTo(width / 2 + roadHalf + .5, height);
    context.stroke();
    // Cover: hatched boxes, explosive stores in red ink.
    for (const cover of sim.cover) {
      if (!cover.alive) continue;
      const x = toX(cover.x - cover.half[0]), y = toY(cover.z + cover.half[2]);
      const w = Math.max(2, cover.half[0] * 2 * scaleX), h = Math.max(2, cover.half[2] * 2 * scaleY);
      if (cover.explosive) {
        context.fillStyle = 'rgba(165,51,42,.35)';
        context.fillRect(x, y, w, h);
        context.strokeStyle = 'rgba(165,51,42,.8)';
        context.lineWidth = 1;
        context.strokeRect(x + .5, y + .5, w - 1, h - 1);
      } else {
        context.fillStyle = 'rgba(139,124,99,.28)';
        context.fillRect(x, y, w, h);
        context.strokeStyle = 'rgba(90,78,60,.6)';
        context.lineWidth = .8;
        context.strokeRect(x + .4, y + .4, w - .8, h - .8);
        // Cross-hatch the footprint the way a printed map fills an obstacle.
        context.save();
        context.beginPath(); context.rect(x, y, w, h); context.clip();
        context.strokeStyle = 'rgba(90,78,60,.4)';
        context.beginPath();
        for (let offset = -h; offset < w; offset += 5) {
          context.moveTo(x + offset, y + h);
          context.lineTo(x + offset + h, y);
        }
        context.stroke();
        context.restore();
      }
    }
    // Enemy base.
    if (sim.base.alive) {
      const bx = toX(sim.base.position.x - sim.base.half[0]), by = toY(sim.base.position.z + sim.base.half[2]);
      const bw = Math.max(6, sim.base.half[0] * 2 * scaleX), bh = Math.max(4, sim.base.half[2] * 2 * scaleY);
      context.fillStyle = 'rgba(165,51,42,.18)';
      context.fillRect(bx, by, bw, bh);
      context.strokeStyle = '#a5332a';
      context.lineWidth = 1.4;
      context.strokeRect(bx + .7, by + .7, bw - 1.4, bh - 1.4);
    }
    // Pickups.
    for (const pickup of sim.pickups) {
      context.fillStyle = '#3f5a35';
      context.fillRect(toX(pickup.x) - 2, toY(pickup.z) - 2, 4, 4);
    }
    // Enemies: red dots with a thin ring so they read on the hatched ground.
    for (const enemy of sim.enemies) {
      if (!enemy.alive) continue;
      context.fillStyle = enemy.behavior === 'guard' ? '#8c2a1f' : '#a5332a';
      context.beginPath();
      context.arc(toX(enemy.position.x), toY(enemy.position.z), 3.4, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = 'rgba(242,233,211,.85)';
      context.lineWidth = 1;
      context.stroke();
    }
    // Event pings.
    for (let index = mapPings.length - 1; index >= 0; index--) {
      const ping = mapPings[index];
      ping.life -= .05;
      if (ping.life <= 0) { mapPings.splice(index, 1); continue; }
      const progress = 1 - ping.life / .8;
      context.strokeStyle = ping.tone === 'bad' ? `rgba(165,51,42,${(.8 * (1 - progress)).toFixed(2)})` : `rgba(63,90,53,${(.8 * (1 - progress)).toFixed(2)})`;
      context.lineWidth = 1.6;
      context.beginPath();
      context.arc(toX(ping.x), toY(ping.z), 4 + progress * 16, 0, Math.PI * 2);
      context.stroke();
    }
    // Player: hull chevron (the map already turns the hull to "up") plus a view fan at the
    // turret's heading relative to the hull.
    if (player.alive) {
      const px = toX(player.position.x), py = toY(player.position.z);
      context.save();
      context.translate(px, py);
      context.rotate(-player.turretYaw);
      context.fillStyle = 'rgba(63,90,53,.16)';
      context.beginPath();
      context.moveTo(0, 0);
      context.arc(0, 0, 34, -Math.PI / 2 - .5, -Math.PI / 2 + .5);
      context.closePath();
      context.fill();
      context.fillStyle = '#3f5a35';
      context.beginPath();
      context.moveTo(0, -7); context.lineTo(4.6, 6); context.lineTo(0, 3); context.lineTo(-4.6, 6);
      context.closePath();
      context.fill();
      context.strokeStyle = '#f2e9d3';
      context.lineWidth = 1;
      context.stroke();
      context.restore();
    }
    context.restore(); // end the hull-up map rotation
    // Compass arrow rotates with the map so "北" keeps pointing at world north; the label
    // and the scale bar stay upright for reading.
    context.strokeStyle = 'rgba(43,38,32,.7)';
    context.fillStyle = 'rgba(43,38,32,.8)';
    context.lineWidth = 1;
    context.save();
    context.translate(12, 20);
    context.rotate(-heading);
    context.beginPath(); context.moveTo(0, 6); context.lineTo(0, -8); context.stroke();
    context.beginPath(); context.moveTo(-3.5, -2); context.lineTo(0, -11.5); context.lineTo(3.5, -2); context.closePath(); context.fill();
    context.restore();
    context.font = '9px KaiTi, serif';
    context.fillText('北', 8, 36);
    const barMetres = 50, barPixels = barMetres * scaleY;
    context.beginPath();
    context.moveTo(12, height - 12.5); context.lineTo(12 + barPixels, height - 12.5);
    context.moveTo(12, height - 16); context.lineTo(12, height - 9);
    context.moveTo(12 + barPixels, height - 16); context.lineTo(12 + barPixels, height - 9);
    context.stroke();
    context.fillText(barMetres + ' m', 12 + barPixels / 2 - 12, height - 18);
    if (ui.mapScale) ui.mapScale.textContent = `全图 ${Math.round(span)} × ${Math.round(halfX * 2)} m · 车头朝上`;
  }
  function hudSnapshot() {
    return {
      active: sim.active,
      paused,
      health: sim.player.health, maxHealth: sim.player.maxHealth,
      reload: sim.player.reload, reloadMax: 1 / Math.max(sim.player.fireRate, .2),
      enemies: sim.aliveEnemies, totalEnemies: sim.totalEnemies,
      baseHealth: sim.base.health, baseMax: sim.base.maxHealth,
      baseDestroyed: !sim.base.alive,
      elapsed: sim.elapsed, strikeCooldown: sim.strikeCooldown,
      // 目标与限时（2026-12-14）：胜负条件来自关卡数据，HUD 只负责把它读出来。
      objectives: Array.isArray(sim.level?.objectives) ? sim.level.objectives : [],
      holdSeconds: sim.holdSeconds || 0,
      timeLimit: Number.isFinite(sim.level?.timeLimit) ? sim.level.timeLimit : null,
      // "射程" is the distance to what the crosshair is on, not the flat-ground range of the
      // current barrel angle: with the gunner solving the elevation, a tank 43 m away reads
      // "43 m" even though the barrel is angled for 169 m of ground. Same number the shell is
      // solved to, so the HUD and the reticle agree.
      elevation: sim.player.pitch, range: sim.player.aimDistance, aimDistance: sim.player.aimDistance,
      // High-arc weapons pin the elevation and vary the charge; the HUD shows the charge so the
      // mechanic is legible (a constant 45.8° with no number would look broken).
      charge: Number.isFinite(sim.player.charge) ? Math.round(sim.player.charge) : null,
      highArc: Boolean(sim.player.weapon?.fixedElevation),
      turretYaw: sim.player.turretYaw, aimYaw: sim.player.aimYaw,
      zoom: COMBAT.camera.zoom[zoomIndex], locked, outcome: sim.outcome,
      facing: { ...facingDamage }, lastHit: lastHit ? { ...lastHit } : null,
      hitArc: hitArc.life > 0 ? { ...hitArc } : null,
      parts: Object.fromEntries(['hull', 'tracks', 'turret', 'weapon'].map(section => {
        const state = sim.partState(sim.player, section);
        return [section, { health: Math.max(0, state?.health ?? 0), maxHealth: state?.maxHealth ?? 1, broken: Boolean(state?.broken) }];
      })),
      autoElevation: sim.autoElevation
    };
  }
  function updateHud() {
    const state = hudSnapshot();
    // 教一次就收：操作提示在锁定鼠标或开战 10 s 后消失，炮术纸带回到「只读数」。
    if (ui.hint) {
      const hintDone = locked || state.elapsed > 10;
      if (ui.hint.hidden !== hintDone) ui.hint.hidden = hintDone;
    }
    if (ui.health) ui.health.style.width = String(Math.max(0, state.health / state.maxHealth) * 100) + '%';
    if (ui.healthText) ui.healthText.textContent = Math.max(0, Math.round(state.health)) + ' / ' + Math.round(state.maxHealth);
    if (ui.reload) ui.reload.style.width = String(Math.max(0, Math.min(1, 1 - state.reload / state.reloadMax)) * 100) + '%';
    // 目标纸签按关卡数据换内容：有守点目标就报守点进度，否则报「敌坦 / 基地」。
    if (ui.objective) {
      const hold = (state.objectives || []).find(objective => objective.kind === 'hold');
      if (hold) {
        ui.objective.innerHTML = '守住渡口 <b>' + Math.min(hold.seconds, Math.floor(state.holdSeconds)) + '</b> / ' + hold.seconds + ' s';
      } else {
        ui.objective.innerHTML = '剩余敌坦 <b>' + state.enemies + '</b> / ' + state.totalEnemies + ' · 基地 <b>' + (state.baseDestroyed ? '已摧毁' : Math.max(0, Math.round(state.baseHealth))) + '</b>';
      }
    }
    if (ui.timer) {
      // 有限时的关卡显示剩余时间（最后一分钟变红），没有限时就还是「作战时间」正计时。
      const limit = state.timeLimit;
      if (Number.isFinite(limit)) {
        const left = Math.max(0, limit - state.elapsed);
        ui.timer.textContent = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(Math.floor(left % 60)).padStart(2, '0');
        ui.timer.classList.toggle('urgent', left <= 60);
      } else {
        ui.timer.textContent = String(Math.floor(state.elapsed / 60)).padStart(2, '0') + ':' + String(Math.floor(state.elapsed % 60)).padStart(2, '0');
        ui.timer.classList.remove('urgent');
      }
    }
    if (ui.gun) {
      const charge = state.highArc && state.charge ? ' · 装药 ' + state.charge + ' m/s' : '';
      ui.gun.textContent = '仰角 ' + (state.elevation * 180 / Math.PI).toFixed(1) + '° · 射程 ' + Math.round(state.range) + ' m' + charge + ' · 视距 ' + Math.round(state.zoom) + ' m';
    }
    if (ui.skill) {
      const ready = state.strikeCooldown <= 0;
      ui.skill.classList.toggle('ready', ready);
      ui.skill.innerHTML = '炮火支援<b>F</b><i>' + (ready ? '就绪 · 5 发' : state.strikeCooldown.toFixed(1) + 's') + '</i>';
    }
    if (ui.state) {
      const ratio = state.health / state.maxHealth;
      ui.state.textContent = ratio > .995 ? '完好' : ratio > .66 ? '轻损' : ratio > .33 ? '受损' : '重损';
      ui.state.style.color = ratio > .995 ? '#3f5a35' : '#a5332a';
    }
    if (ui.root) ui.root.classList.toggle('hurt', state.health / state.maxHealth < .35);
    updateParts();
    updateArmor();
    if (ui.map) drawMinimap();
    renderFeed();
  }
  const system = {
    fixedUpdate(dt) {
      // A2: the whole simulation entry point. Skipping it freezes enemies, shells, pickups
      // and sim.elapsed (#cuTimer reads elapsed), while run.status stays 'running'.
      if (paused) return;
      const steer = (keys.has('KeyA') ? 1 : 0) - (keys.has('KeyD') ? 1 : 0);
      sim.fixedUpdate(dt, {
        throttle: (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0),
        steer,
        fire: fireHeld,
        // Edge flag: the sim buffers a tap for a fraction of a second instead of dropping it
        // when the reload timer has not quite finished.
        firePressed
      });
      firePressed = false;
      if (strikePressed) {
        strikePressed = false;
        if (!sim.callStrike()) { feed('炮火支援装填中', 'warn'); radio.say(RADIO_LINES.cooldown); }
      }
    },
    update(delta) {
      if (disposed) return;
      drainEvents();
      // A run event may have ended the battle and rebuilt the scene from under us.
      if (disposed) return;
      // A2: presentation freezes with the simulation (no drifting camera, no engine loop, no
      // reload cue, no decaying feed timers) — the pause sheet is the only thing moving.
      if (paused) return;
      recoil = Math.max(0, recoil - delta * 4.5);
      if (muzzleLight.intensity > 0) muzzleLight.intensity = Math.max(0, muzzleLight.intensity - delta * 16);
      // Engine / track loop: speed is audible even when the camera is looking at the target.
      if (sim.player.alive) sfx.engine(Math.abs(sim.player.speed) / Math.max(1, sim.player.moveSpeed), (keys.has('KeyW') ? 1 : 0) + (keys.has('KeyS') ? .7 : 0));
      // Reload cue: the bar filling is easy to miss in a firefight, the click is not.
      if (sim.player.alive && reloadWas > 0 && sim.player.reload <= 0) sfx.ready();
      reloadWas = sim.player.reload;
      syncVisuals(delta);
      updateAimVisuals(delta);
      updateCamera(delta);
      updateDamageItems(delta);
      for (let index = feedItems.length - 1; index >= 0; index--) {
        feedItems[index].life -= delta;
        if (feedItems[index].life <= 0) { feedItems.splice(index, 1); renderFeed(); }
      }
      hudTimer += delta;
      if (hudTimer > .1) { hudTimer = 0; updateHud(); onHud?.(hudSnapshot()); }
    },
    dispose() { stop(); }
  };
  const detach = runtime.addSystem(system);
  let stopped = false;
  function stop() {
    if (stopped) return;
    stopped = true;
    disposed = true;
    paused = false;
    pausedAt = 0;
    detach?.();
    host.removeEventListener('pointerdown', onPointerDown);
    host.removeEventListener('pointermove', onPointerMove);
    host.removeEventListener('wheel', onWheel);
    window.removeEventListener('pointerup', onPointerUp);
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('pointerlockchange', onLockChange);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    if (isLocked()) document.exitPointerLock?.();
    host.style.cursor = '';
    if (crosshair) {
      crosshair.classList.remove('hit', 'locked', 'aiming');
      crosshair.style.left = '';
      crosshair.style.top = '';
      crosshair.hidden = true;
    }
    // Overlay elements live outside the battle closure, so they have to be parked here or
    // they would stay on screen after the level is rebuilt.
    for (const node of [ui.gunRing, ui.link, ui.arc, ui.locked, ui.banner, ui.pause]) setHidden(node, true);
    if (ui.root) { ui.root.classList.remove('paused'); ui.root.setAttribute('aria-hidden', 'true'); }
    if (ui.arcPath) ui.arcPath.setAttribute('d', '');
    for (const item of damageItems) item.element.remove();
    damageItems.length = 0;
    if (ui.root) ui.root.hidden = true;
    if (ui.damage) ui.damage.innerHTML = '';
    if (ui.feed) ui.feed.innerHTML = '';
    clearTimeout(bannerTimer);
    clearTimeout(radioTimer);
    radio.dispose();
    sfx.stopEngine();
    sfx.dispose();
    if (ui.radio) ui.radio.hidden = true;
    effects.removeFromParent();
    pickupGroup.removeFromParent();
    // Hand the free camera back with the orbit pivot on the hull, not on the point the
    // chase camera was looking at 14 m ahead.
    runtime.lockCamera(false);
    runtime.controls.enabled = true;
    runtime.controls.target.set(sim.player.position.x, 1.6, sim.player.position.z);
    runtime.controls.update();
    runtime.invalidate();
  }
  return {
    sim, stop, state: sim, hud: hudSnapshot,
    locked: () => locked,
    // A2: probes call these to assert the freeze; the HUD buttons go through workbench's
    // actions table (pauseCombat / resumeCombat), which calls these same functions.
    paused: () => paused, pause, resume,
    // Diagnostic only: force the pointer-locked branch so a headless probe can exercise the
    // real camera path. Never wired to a real input.
    forceLock: value => { forcedLock = Boolean(value); onLockChange(); return locked; }
  };
}
