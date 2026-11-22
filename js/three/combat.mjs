import * as THREE from 'three';
import { damageAfterDefense } from '../mode/campaign.mjs';
import { smokeColumn, smokeTexture } from './level-scene.mjs';

// Combat is split in two: CombatSim is pure math (no Three.js objects) so it can be unit
// tested in Node, and createCombat wires it to the scene, camera, input and HUD.
// Win/lose is still decided by transitionRun in js/mode/campaign.mjs — the simulation only
// emits the four events that state machine understands.

export const COMBAT = Object.freeze({
  tick: 1 / 60,
  hitRadius: .35,
  groundY: .12,
  aimPlaneY: 1.2,
  maxProjectiles: 48,
  tankHalf: [2, 1.3, 4.4],
  baseHalf: [17, 3, 11],
  // Barrel elevation limits. Direct-fire guns only ever use the flat band at the bottom
  // of this range: a normal shell must never look like a lob. Mortars live at the top.
  minPitch: -.3,
  maxPitch: 1.45,
  directPitch: Object.freeze([-.24, .34]),
  // Aim distance used when the mouse owns the view (pointer lock): the crosshair sits in
  // the middle of the screen, so the aim point is pushed far down the camera heading
  // instead of at the patch of dirt right in front of the hull.
  lockedAimDistance: 90,
  arenaX: 17.4,
  arenaZ: [-2, 178],
  pickup: Object.freeze({ heal: .28, radius: 3.4, life: 26 }),
  strike: Object.freeze({ cooldown: 18, shells: 5, spread: 8, radius: 5.5, damage: 30, first: .8, gap: .34 }),
  camera: Object.freeze({
    distance: 13.2, height: 6.1, lookAhead: 14, lookHeight: 2,
    yawLambda: 6.5, positionLambda: 10, targetLambda: 12, entryTime: .6,
    sensitivity: .0026, pitchRange: [-.42, .5], pitchHeight: 9, shakeDecay: 7
  })
});

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const damp = (from, to, lambda, dt) => from + (to - from) * (1 - Math.exp(-lambda * dt));

// Low-angle ballistic solution (the flat root). height is target y minus muzzle y.
export function solveLaunchPitch(distance, speed, gravity = 9.8, height = 0) {
  const d = Math.max(0, Number(distance) || 0);
  const v2 = speed * speed;
  if (d < 1e-4) return height > 0 ? Math.PI / 2 : 0;
  const discriminant = v2 * v2 - gravity * (gravity * d * d + 2 * height * v2);
  if (discriminant < 0) return Math.PI / 4; // out of range: best effort, caller clamps
  return Math.atan2(v2 - Math.sqrt(discriminant), gravity * d);
}
// High-angle solution (the steep root). Mortars always use this one, so the shell goes up
// and comes down no matter how close the target is.
export function solveHighPitch(distance, speed, gravity = 9.8, height = 0) {
  const d = Math.max(0, Number(distance) || 0);
  const v2 = speed * speed;
  if (d < 1e-4) return Math.PI / 2;
  const discriminant = v2 * v2 - gravity * (gravity * d * d + 2 * height * v2);
  if (discriminant < 0) return Math.PI / 2 - .02; // out of range: steepest shot, falls short
  return Math.atan2(v2 + Math.sqrt(discriminant), gravity * d);
}
// Chase-camera heading: a damped follow, not a rigid lock. The camera trails the hull by a
// few degrees while turning (which reads as weight) and re-centres as soon as the turn
// stops. Keeping this pure makes the camera feel testable in Node.
export function followYaw(current, target, dt, { lambda = COMBAT.camera.yawLambda } = {}) {
  const error = wrap(target - current);
  return wrap(current + error * (1 - Math.exp(-lambda * Math.max(0, dt))));
}
// A mortar is indirect fire by construction: the barrel stays at a fixed high elevation and
// the round is ranged by the charge, exactly like the real thing. That guarantees a visible
// lob at every distance, and it keeps the flight time sane (a fixed-speed steep shot at a
// close target would hang in the air for nine seconds).
export const MORTAR_ELEVATION = 1.01; // 57.9 degrees, measured from horizontal
export function solveMortarShot(distance, height, maxSpeed = 48, gravity = 9.8, elevation = MORTAR_ELEVATION) {
  const d = Math.max(1, Number(distance) || 0);
  const drop = -Number(height) || 0; // how far the muzzle sits above the target
  const cos = Math.cos(elevation), tan = Math.tan(elevation);
  const denominator = 2 * cos * cos * (d * tan + drop);
  const speed = Math.sqrt((gravity * d * d) / Math.max(denominator, 1e-4));
  if (!Number.isFinite(speed) || speed > maxSpeed) return { speed: maxSpeed, pitch: elevation, outOfRange: true };
  return { speed: Math.max(4, speed), pitch: elevation, outOfRange: false };
}
// One entry point for every weapon: how fast and at what angle this shot leaves the barrel.
// Straight weapons point exactly at the aim point (a straight line, no drop, any range);
// mortars stay at the fixed lob elevation; everything else keeps the low arc.
export function solveShot(weapon, origin, point) {
  const distance = Math.hypot(point.x - origin.x, point.z - origin.z);
  const height = point.y - origin.y;
  if (weapon.arc === 'high') return solveMortarShot(distance, height, weapon.launchSpeed, weapon.gravity);
  if (weapon.straight) return { speed: weapon.launchSpeed, pitch: clamp(Math.atan2(height, Math.max(distance, .001)), COMBAT.directPitch[0], COMBAT.directPitch[1]) };
  return { speed: weapon.launchSpeed, pitch: clamp(solveLaunchPitch(distance, weapon.launchSpeed, weapon.gravity, height), COMBAT.minPitch, 1) };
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
    && point.y >= -radius && point.y <= half[1] * 2 + radius;
}
function insideBase(point, unit, radius) {
  return Math.abs(point.x - unit.position.x) <= unit.half[0] + radius
    && Math.abs(point.z - unit.position.z) <= unit.half[2] + radius
    && point.y >= unit.position.y - unit.half[1] - radius
    && point.y <= unit.position.y + unit.half[1] + radius;
}
// The barrel is 3.5 m out from the turret ring and rises with elevation, so the shell has
// to leave from the visible muzzle instead of a fixed height inside the hull.
function muzzleOf(unit, pitch = 0) {
  const angle = unit.yaw + (unit.turretYaw || 0);
  const elevation = clamp(pitch, -1.4, 1.4);
  const reach = 3.5 * Math.cos(elevation);
  return {
    x: unit.position.x + Math.sin(angle) * reach,
    y: 2.35 + 3.5 * Math.sin(elevation),
    z: unit.position.z + Math.cos(angle) * reach
  };
}
function weaponFrom(stats) {
  return {
    kind: stats.kind, launchSpeed: stats.launchSpeed, gravity: stats.gravity,
    blastRadius: stats.blastRadius, lifetime: stats.lifetime,
    straight: Boolean(stats.straight),
    arc: stats.arc || (stats.straight ? 'flat' : 'low')
  };
}
// March a shot forward until it hits something. The reticle uses this to draw the impact
// marker where the shell will actually land.
export function traceShot(hitTest, { origin, angle, pitch, speed: charge, weapon, team, maxTime = 12 }) {
  const speed = Number.isFinite(charge) ? charge : weapon.launchSpeed;
  const horizontal = Math.cos(pitch) * speed;
  let vx = Math.sin(angle) * horizontal, vy = Math.sin(pitch) * speed, vz = Math.cos(angle) * horizontal;
  const gravity = weapon.straight ? 0 : weapon.gravity;
  const step = .04;
  let x = origin.x, y = origin.y, z = origin.z;
  for (let time = 0; time < maxTime; time += step) {
    vy -= gravity * step;
    x += vx * step; y += vy * step; z += vz * step;
    if (y <= COMBAT.groundY) return { x, y: 0, z, kind: 'ground' };
    if (Math.abs(x) > 60 || z < -20 || z > 210) return { x, y, z, kind: 'air' };
    const hit = hitTest({ position: { x, y, z }, team });
    if (hit) return { x, y, z, kind: hit.kind, unit: hit.unit || null, cover: hit.cover || null };
  }
  return { x, y, z, kind: 'air' };
}

export class CombatSim {
  constructor({ run, random = Math.random }) {
    this.level = run.level;
    this.random = random;
    this.events = [];
    this.projectiles = [];
    this.pickups = [];
    this.strikes = [];
    this.elapsed = 0;
    this.active = true;
    this.outcome = null;
    this.shots = 0;
    this.hits = 0;
    this.strikeCooldown = 0;
    const stats = run.tank.assessment.stats;
    this.player = {
      id: 'player', levelId: null, team: 'player', kind: 'tank',
      position: { x: run.level.playerSpawn[0], y: 0, z: run.level.playerSpawn[2] },
      yaw: 0, turretYaw: 0, pitch: 0, pitchTarget: 0,
      health: stats.maxHealth, maxHealth: stats.maxHealth, defense: stats.defense,
      attack: stats.attack, fireRate: stats.fireRate, moveSpeed: stats.moveSpeed, turnSpeed: stats.turnSpeed,
      turretSpeed: stats.turretSpeed ?? null, weapon: weaponFrom(stats),
      reload: 0, alive: true, speed: 0, engaged: true, behavior: 'player', triggerZ: -1, half: COMBAT.tankHalf
    };
    const templates = run.level.enemyTemplates || {};
    this.enemies = run.level.enemies.map(enemy => {
      const enemyStats = templates[enemy.templateId]?.assessment?.stats || stats;
      return {
        id: enemy.id, levelId: enemy.id, team: 'enemy', kind: 'tank',
        position: { x: enemy.position[0], y: 0, z: enemy.position[2] },
        yaw: Math.PI, turretYaw: 0, pitch: 0, pitchTarget: 0,
        health: enemyStats.maxHealth, maxHealth: enemyStats.maxHealth, defense: enemyStats.defense,
        attack: enemyStats.attack, fireRate: enemyStats.fireRate, moveSpeed: enemyStats.moveSpeed,
        turnSpeed: enemyStats.turnSpeed, turretSpeed: null, weapon: weaponFrom(enemyStats),
        reload: 0, alive: true, speed: 0, engaged: false,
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
      const health = entry.explosive ? 40 : entry.kind === 'sandbag' ? 80 : entry.kind === 'crate' ? 55 : entry.kind === 'wreck' ? 130 : Infinity;
      return {
        id: entry.id, kind: entry.kind, x: entry.position[0], z: entry.position[2],
        half: [entry.size[0] / 2, entry.size[1] / 2, entry.size[2] / 2],
        top: entry.position[1] + entry.size[1] / 2,
        explosive: entry.explosive || null, health, maxHealth: health, alive: true
      };
    });
    this.zones = run.level.map?.zones || [];
    // Aim straight down the hull on the first frame. Aiming at the hull itself used to make
    // atan2(0, 0) spin the turret about 80 degrees before the first shot.
    this.playerAim = { x: this.player.position.x, y: COMBAT.aimPlaneY, z: this.player.position.z + 120 };
  }
  get aliveEnemies() { return this.enemies.filter(enemy => enemy.alive).length; }
  get totalEnemies() { return this.enemies.length; }
  zoneFactorAt(x, z) {
    for (const zone of this.zones) {
      const [zx, , zz] = zone.position, [w, d] = zone.size;
      if (Math.abs(x - zx) <= w / 2 && Math.abs(z - zz) <= d / 2) return zone.speedFactor ?? 1;
    }
    return 1;
  }
  moveUnit(unit, dx, dz) {
    let x = clamp(unit.position.x + dx, -COMBAT.arenaX, COMBAT.arenaX);
    let z = clamp(unit.position.z + dz, COMBAT.arenaZ[0], COMBAT.arenaZ[1]);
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
    unit.position.x = clamp(x, -COMBAT.arenaX, COMBAT.arenaX);
    unit.position.z = clamp(z, COMBAT.arenaZ[0], COMBAT.arenaZ[1]);
  }
  updatePlayer(dt, input) {
    const player = this.player;
    if (!player.alive) return;
    const throttle = clamp(input.throttle || 0, -1, 1);
    const steer = clamp(input.steer || 0, -1, 1);
    const factor = this.zoneFactorAt(player.position.x, player.position.z);
    // Arcade driving: reach top speed quickly, stop quickly, and keep most of the turn
    // rate at a standstill so the hull does not feel like a barge.
    player.speed = damp(player.speed, throttle * player.moveSpeed * factor, throttle ? 4.4 : 5.2, dt);
    if (Math.abs(player.speed) < .01) player.speed = 0;
    const grip = clamp(Math.abs(player.speed) / (player.moveSpeed * .4), 0, 1);
    const limit = player.turnSpeed * factor * dt;
    let turn = steer * limit * (Math.sign(player.speed) || 1) * (.62 + .38 * grip);
    // Mouse steering: while the throttle is open the hull swings toward the heading the
    // player is looking at, so the mouse alone can turn the tank. A/D stays authoritative
    // and still works on its own (and at a standstill, where the assist is off).
    if (Number.isFinite(input.face) && throttle !== 0) {
      const error = wrap(input.face - player.yaw);
      turn += clamp(error, -limit * .9, limit * .9);
    }
    player.yaw = wrap(player.yaw + clamp(turn, -limit * 1.4, limit * 1.4));
    this.moveUnit(player, Math.sin(player.yaw) * player.speed * dt, Math.cos(player.yaw) * player.speed * dt);
    if (input.aim) this.playerAim = { x: input.aim.x, y: input.aim.y, z: input.aim.z, kind: input.aim.kind };
    const aim = this.playerAim;
    const aimPoint = { x: aim.x, y: Number.isFinite(aim.y) ? aim.y : COMBAT.aimPlaneY, z: aim.z };
    const desired = Math.atan2(aimPoint.x - player.position.x, aimPoint.z - player.position.z);
    if (player.turretSpeed) {
      const delta = wrap(desired - player.yaw - player.turretYaw);
      const step = player.turretSpeed * dt;
      player.turretYaw = wrap(player.turretYaw + clamp(delta, -step, step));
    } else {
      const delta = wrap(desired - player.yaw);
      player.yaw = wrap(player.yaw + clamp(delta, -player.turnSpeed * dt, player.turnSpeed * dt));
    }
    // Aim exactly where the crosshair is. A straight shell then flies down that line;
    // a mortar lobs on a fixed elevation with the charge solved for that distance.
    const solution = solveShot(player.weapon, muzzleOf(player, player.pitch), aimPoint);
    player.pitchTarget = solution.pitch;
    player.charge = solution.speed;
    player.outOfRange = Boolean(solution.outOfRange);
    player.pitch = damp(player.pitch, player.pitchTarget, 14, dt);
    player.reload = Math.max(0, player.reload - dt);
    if (input.fire && player.reload <= 0) {
      // Snap the barrel to the aim so the tracer leaves along the visible gun line.
      player.pitch = player.pitchTarget;
      this.spawnProjectile(player, muzzleOf(player, player.pitchTarget), player.yaw + player.turretYaw, player.pitchTarget, player.charge);
      player.reload = 1 / Math.max(player.fireRate, .2);
      this.shots++;
    }
  }
  updateEnemies(dt) {
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const dx = this.player.position.x - enemy.position.x, dz = this.player.position.z - enemy.position.z;
      const distance = Math.hypot(dx, dz);
      if (!enemy.engaged) {
        if (this.player.position.z >= enemy.triggerZ || distance <= 26) enemy.engaged = true;
        else { enemy.reload = Math.max(0, enemy.reload - dt); continue; }
      }
      const desired = Math.atan2(dx, dz);
      const delta = wrap(desired - enemy.yaw);
      const turn = enemy.turnSpeed * 1.35 * dt;
      enemy.yaw = wrap(enemy.yaw + clamp(delta, -turn, turn));
      if (enemy.behavior !== 'guard' && distance > 22 && Math.abs(delta) < .6 && this.player.alive) {
        const factor = this.zoneFactorAt(enemy.position.x, enemy.position.z);
        this.moveUnit(enemy, Math.sin(enemy.yaw) * enemy.moveSpeed * .55 * factor * dt, Math.cos(enemy.yaw) * enemy.moveSpeed * .55 * factor * dt);
      }
      enemy.reload = Math.max(0, enemy.reload - dt);
      if (Math.abs(delta) < .16 && distance < 62 && enemy.reload <= 0 && this.player.alive) {
        const muzzle = muzzleOf(enemy);
        const targetPoint = { x: this.player.position.x, y: COMBAT.aimPlaneY, z: this.player.position.z };
        const solution = solveShot(enemy.weapon, muzzle, targetPoint);
        // Enemies aim at the hull centre with a little human error; without it a stationary
        // player is hit by every single shell and the four-enemy level is unwinnable. A
        // straight shot needs a wider lateral spread than a lobbed one.
        const jitter = () => this.random() - .5;
        const spread = enemy.weapon.straight ? .42 : .14;
        this.spawnProjectile(enemy, muzzle, enemy.yaw + jitter() * spread, clamp(solution.pitch + jitter() * (enemy.weapon.straight ? .02 : .05), COMBAT.minPitch, COMBAT.maxPitch), solution.speed);
        enemy.reload = 1 / Math.max(enemy.fireRate, .2) + .35 + this.random() * .5;
      }
    }
  }
  spawnProjectile(owner, origin, angle, pitch, speedOverride) {
    const weapon = owner.weapon;
    const speed = Number.isFinite(speedOverride) ? speedOverride : weapon.launchSpeed;
    const horizontal = Math.cos(pitch) * speed;
    const straight = Boolean(weapon.straight);
    this.projectiles.push({
      owner: owner.id, team: owner.team,
      position: { x: origin.x, y: origin.y, z: origin.z },
      velocity: { x: Math.sin(angle) * horizontal, y: Math.sin(pitch) * speed, z: Math.cos(angle) * horizontal },
      gravity: straight ? 0 : weapon.gravity, straight, arc: weapon.arc, speed,
      life: weapon.lifetime,
      damage: owner.attack, blastRadius: weapon.blastRadius, kind: weapon.kind
    });
    if (this.projectiles.length > COMBAT.maxProjectiles) this.projectiles.shift();
    this.events.push({ type: 'fired', owner: owner.id, position: { ...origin }, angle, pitch });
  }
  hitTest(shot) {
    const point = shot.position;
    // Explosive stores sit inside the base footprint, so they are tested before the base
    // box; otherwise the courtyard would swallow every shell aimed at an ammo pile.
    for (const cover of this.cover) {
      if (!cover.alive || !cover.explosive) continue;
      if (point.y > cover.top || point.y < 0) continue;
      if (Math.abs(point.x - cover.x) <= cover.half[0] + COMBAT.hitRadius && Math.abs(point.z - cover.z) <= cover.half[2] + COMBAT.hitRadius) return { kind: 'cover', cover };
    }
    for (const unit of this.units) {
      if (!unit.alive || unit.team === shot.team) continue;
      if (unit.kind === 'base') { if (insideBase(point, unit, COMBAT.hitRadius)) return { kind: 'base', unit }; continue; }
      if (insideTank(point, unit, COMBAT.hitRadius)) return { kind: 'unit', unit };
    }
    for (const cover of this.cover) {
      if (!cover.alive || cover.explosive) continue;
      if (point.y > cover.top || point.y < 0) continue;
      if (Math.abs(point.x - cover.x) <= cover.half[0] + COMBAT.hitRadius && Math.abs(point.z - cover.z) <= cover.half[2] + COMBAT.hitRadius) return { kind: 'cover', cover };
    }
    return null;
  }
  updateProjectiles(dt) {
    const alive = [];
    for (const shot of this.projectiles) {
      shot.life -= dt;
      if (!shot.straight) shot.velocity.y -= shot.gravity * dt;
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
        else if (shot.position.y <= COMBAT.groundY) { this.impact(shot, { kind: 'ground' }); dead = true; }
      }
      if (!dead && shot.life > 0) alive.push(shot);
    }
    this.projectiles = alive;
  }
  impact(shot, hit) {
    const point = { x: shot.position.x, y: Math.max(shot.position.y, 0), z: shot.position.z };
    if (hit.kind === 'unit' || hit.kind === 'base') {
      if (shot.team === 'player') this.hits++;
      this.damageUnit(hit.unit, shot.damage);
    } else if (hit.kind === 'cover') {
      if (hit.cover.explosive) this.explodeCover(hit.cover);
      else this.damageCover(hit.cover, shot.damage);
    }
    if (shot.blastRadius > .6) this.blast(point, shot.blastRadius, shot.team, shot.damage * .32, hit.unit || null);
    this.events.push({ type: 'impact', position: point, radius: Math.max(shot.blastRadius, .45), kind: hit.kind });
  }
  damageCover(cover, raw) {
    if (!cover.alive || !Number.isFinite(cover.health)) return;
    cover.health -= raw;
    this.events.push({ type: 'cover-hit', id: cover.id, position: { x: cover.x, y: cover.top, z: cover.z }, damage: raw });
    if (cover.health > 0) return;
    cover.alive = false;
    this.events.push({ type: 'cover-destroyed', id: cover.id, position: { x: cover.x, y: cover.top, z: cover.z } });
  }
  blast(point, radius, team, damage, exclude) {
    for (const unit of this.units) {
      if (!unit.alive || unit.team === team || unit === exclude) continue;
      const distance = unit.kind === 'base' ? footprintDistance(point.x, point.z, unit) : Math.hypot(unit.position.x - point.x, unit.position.z - point.z);
      if (distance > radius) continue;
      this.damageUnit(unit, damage * clamp(1 - distance / (radius + 1), .25, 1));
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
      this.damageUnit(unit, cover.explosive.damage * clamp(1 - distance / cover.explosive.radius, .3, 1));
    }
    for (const other of this.cover) {
      if (other === cover || !other.alive || !other.explosive) continue;
      if (Math.hypot(other.x - cover.x, other.z - cover.z) > cover.explosive.radius + 2) continue;
      other.health -= 40;
      if (other.health <= 0) this.explodeCover(other);
    }
  }
  damageUnit(unit, raw) {
    if (!unit.alive || !(raw > 0)) return;
    const damage = damageAfterDefense(raw, unit.defense);
    unit.health = Math.max(0, unit.health - damage);
    this.events.push({
      type: 'hit', unit: unit.id, damage,
      position: { x: unit.position.x, y: unit.kind === 'base' ? 5 : 2.4, z: unit.position.z }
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
  // Off-map artillery: five shells walk across the aim point a moment after the call.
  callStrike() {
    if (!this.active || !this.player.alive || this.strikeCooldown > 0) return false;
    const aim = this.playerAim;
    const config = COMBAT.strike;
    this.strikeCooldown = config.cooldown;
    for (let index = 0; index < config.shells; index++) {
      const angle = this.random() * Math.PI * 2, radius = Math.sqrt(this.random()) * config.spread;
      this.strikes.push({
        timer: config.first + index * config.gap + this.random() * .12,
        x: clamp(aim.x + Math.cos(angle) * radius, -COMBAT.arenaX, COMBAT.arenaX),
        z: clamp(aim.z + Math.sin(angle) * radius, COMBAT.arenaZ[0], COMBAT.arenaZ[1]),
        radius: config.radius, damage: config.damage, team: 'player'
      });
    }
    this.events.push({ type: 'strike-called', position: { x: aim.x, y: 0, z: aim.z } });
    return true;
  }
  updateStrikes(dt) {
    this.strikeCooldown = Math.max(0, this.strikeCooldown - dt);
    const pending = [];
    for (const strike of this.strikes) {
      strike.timer -= dt;
      if (strike.timer > 0) { pending.push(strike); continue; }
      const point = { x: strike.x, y: 0, z: strike.z };
      this.blast(point, strike.radius, strike.team, strike.damage, null);
      this.events.push({ type: 'strike-impact', position: point, radius: strike.radius });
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
      this.events.push({ type: 'pickup', id: pickup.id, amount: Math.round(this.player.health - before), position: { x: pickup.x, y: .6, z: pickup.z } });
    }
    this.pickups = remaining;
  }
  // Where would the current aim land? The reticle uses this so the marker is honest.
  previewShot() {
    const player = this.player;
    if (!player.alive) return null;
    const muzzle = muzzleOf(player, player.pitchTarget);
    return traceShot(point => this.hitTest(point), {
      origin: muzzle, angle: player.yaw + player.turretYaw, pitch: player.pitchTarget,
      speed: player.charge, weapon: player.weapon, team: player.team
    });
  }
  checkOutcome() {
    if (!this.active) return;
    if (!this.player.alive) { this.finish('defeat'); return; }
    if (!this.base.alive && this.enemies.every(enemy => !enemy.alive)) this.finish('victory');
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
    this.updatePlayer(step, input);
    this.updateEnemies(step);
    this.updateProjectiles(step);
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
const RUN_EVENTS = new Set(['enemy-destroyed', 'base-destroyed', 'player-destroyed', 'combat-end']);
const $ = selector => document.querySelector(selector);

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
  const shellGeometry = new THREE.SphereGeometry(.17, 8, 6);
  const shellMaterial = new THREE.MeshBasicMaterial({ color: '#ffe2a6' });
  for (let index = 0; index < 32; index++) {
    const mesh = new THREE.Mesh(shellGeometry, shellMaterial);
    mesh.visible = false;
    effects.add(mesh);
    shells.push(mesh);
  }
  for (let index = 0; index < 16; index++) {
    const material = new THREE.MeshBasicMaterial({ color: '#ffb457', transparent: true, opacity: 0, depthWrite: false });
    const mesh = new THREE.Mesh(burstGeometry, material);
    mesh.visible = false;
    effects.add(mesh);
    bursts.push({ mesh, life: 0, duration: .45, radius: 2 });
  }
  // Impact marker: a ring where the current shot will land. It is what makes "straight
  // shot, no drop, any range" something the player can actually see.
  const marker = new THREE.Mesh(
    new THREE.RingGeometry(.55, .95, 28),
    new THREE.MeshBasicMaterial({ color: '#ffe6a8', transparent: true, opacity: .85, side: THREE.DoubleSide, depthWrite: false })
  );
  marker.rotation.x = -Math.PI / 2;
  marker.visible = false;
  effects.add(marker);
  const strikeRing = new THREE.Mesh(
    new THREE.RingGeometry(2.4, 3, 36),
    new THREE.MeshBasicMaterial({ color: '#ff9a5a', transparent: true, opacity: .6, side: THREE.DoubleSide, depthWrite: false })
  );
  strikeRing.rotation.x = -Math.PI / 2;
  strikeRing.visible = false;
  effects.add(strikeRing);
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
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hitPoint = new THREE.Vector3();
  const cameraTarget = new THREE.Vector3(sim.player.position.x, 1.8, sim.player.position.z);
  const shotDirection = new THREE.Vector3();
  const FORWARD = new THREE.Vector3(0, 0, 1);
  const crosshair = $('#crosshair');
  const ui = {
    root: $('#combatUi'), name: $('#cuName'), health: $('#cuHealth'), healthText: $('#cuHp'),
    reload: $('#cuReload'), objective: $('#cuObjective'), timer: $('#cuTimer'),
    skill: $('#cuSkill'), hint: $('#cuHint'), feed: $('#cuFeed'), damage: $('#cuDamage'),
    banner: $('#cuBanner'), map: $('#cuMap'), locked: $('#cuLocked')
  };
  // Chase camera state. cameraYaw is its own damped heading so a hull turn does not whip
  // the whole view around, and cameraEntry eases the jump from the workbench view.
  let cameraYaw = sim.player.yaw, cameraEntry = 0, cameraReady = false;
  let lookPitch = 0, shake = 0, locked = false;
  let pointerAim = null;
  const reticle = { x: 0, y: 0 };
  const feedItems = [];
  const damageItems = [];

  const isLocked = () => typeof document !== 'undefined' && document.pointerLockElement === host;
  // Cheap ray-vs-box aim test: the reticle is re-solved whenever the camera moves, and
  // raycasting five 10k-triangle tank meshes every frame would be wasteful.
  function enemyUnderRay(ray) {
    let best = null;
    for (const enemy of sim.enemies) {
      if (!enemy.alive) continue;
      const cos = Math.cos(-enemy.yaw), sin = Math.sin(-enemy.yaw);
      const ox = ray.origin.x - enemy.position.x, oz = ray.origin.z - enemy.position.z;
      const origin = { x: ox * cos - oz * sin, y: ray.origin.y, z: ox * sin + oz * cos };
      const direction = { x: ray.direction.x * cos - ray.direction.z * sin, y: ray.direction.y, z: ray.direction.x * sin + ray.direction.z * cos };
      let near = 0, far = 400, hit = true;
      const slabs = [
        [origin.x, direction.x, -enemy.half[0], enemy.half[0]],
        [origin.y, direction.y, 0, enemy.half[1] * 2],
        [origin.z, direction.z, -enemy.half[2], enemy.half[2]]
      ];
      for (const [start, axis, min, max] of slabs) {
        if (Math.abs(axis) < 1e-6) { if (start < min || start > max) { hit = false; break; } continue; }
        let t1 = (min - start) / axis, t2 = (max - start) / axis;
        if (t1 > t2) { const swap = t1; t1 = t2; t2 = swap; }
        near = Math.max(near, t1); far = Math.min(far, t2);
        if (near > far) { hit = false; break; }
      }
      if (hit && far > 0 && (!best || near < best.distance)) best = { enemy, distance: near };
    }
    return best;
  }
  // Aim at whatever the pointer is actually over: an enemy hull first, then the ground.
  // Pointing at the sky falls back to a far point along the ray so long shots stay possible.
  function aimFromPointer(clientX, clientY) {
    const rect = host.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, runtime.camera);
    const found = enemyUnderRay(raycaster.ray);
    if (found) {
      const point = raycaster.ray.at(found.distance, hitPoint);
      return { x: point.x, y: Math.max(point.y, .2), z: point.z, kind: 'unit' };
    }
    if (raycaster.ray.intersectPlane(groundPlane, hitPoint)) return { x: hitPoint.x, y: hitPoint.y, z: hitPoint.z, kind: 'ground' };
    const direction = raycaster.ray.direction;
    const length = Math.hypot(direction.x, direction.z) || 1;
    return { x: sim.player.position.x + (direction.x / length) * 120, y: COMBAT.aimPlaneY, z: sim.player.position.z + (direction.z / length) * 120, kind: 'sky' };
  }
  // Pointer-lock aim: the reticle is the middle of the screen, so aim far down the camera
  // heading (or at the enemy the centre ray crosses) instead of at the dirt under the tank.
  function aimFromCamera() {
    const rect = host.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    raycaster.setFromCamera(new THREE.Vector2(0, 0), runtime.camera);
    const found = enemyUnderRay(raycaster.ray);
    if (found) {
      const point = raycaster.ray.at(found.distance, hitPoint);
      return { x: point.x, y: Math.max(point.y, .2), z: point.z, kind: 'unit' };
    }
    return {
      x: sim.player.position.x + Math.sin(cameraYaw) * COMBAT.lockedAimDistance,
      y: COMBAT.aimPlaneY,
      z: sim.player.position.z + Math.cos(cameraYaw) * COMBAT.lockedAimDistance,
      kind: 'camera'
    };
  }
  function placeCrosshair(clientX, clientY) {
    reticle.x = clientX; reticle.y = clientY;
    if (!crosshair || locked) return;
    crosshair.style.left = clientX + 'px';
    crosshair.style.top = clientY + 'px';
  }
  function centerCrosshair() {
    if (!crosshair) return;
    const rect = host.getBoundingClientRect();
    reticle.x = rect.left + rect.width / 2; reticle.y = rect.top + rect.height / 2;
    crosshair.style.left = reticle.x + 'px'; crosshair.style.top = reticle.y + 'px';
  }
  const onPointerMove = event => {
    if (locked) return;
    placeCrosshair(event.clientX, event.clientY);
    pointerAim = aimFromPointer(event.clientX, event.clientY) || pointerAim;
  };
  const onPointerDown = event => {
    if (event.button !== 0) return;
    if (!locked && host.requestPointerLock) {
      // Pointer lock needs a real user gesture; a rejected promise must not surface as an
      // unhandled error in the console (the probe and some embeds call this headless).
      try {
        const request = host.requestPointerLock();
        if (request && typeof request.catch === 'function') request.catch(() => {});
      } catch { /* no pointer lock in this context */ }
    }
    placeCrosshair(event.clientX, event.clientY);
    pointerAim = aimFromPointer(event.clientX, event.clientY) || pointerAim;
    fireHeld = true;
  };
  const onPointerUp = () => { fireHeld = false; };
  const onMouseMove = event => {
    if (!locked) return;
    cameraYaw = wrap(cameraYaw + (event.movementX || 0) * COMBAT.camera.sensitivity);
    lookPitch = clamp(lookPitch - (event.movementY || 0) * COMBAT.camera.sensitivity, COMBAT.camera.pitchRange[0], COMBAT.camera.pitchRange[1]);
  };
  const onLockChange = () => {
    const next = isLocked();
    if (next === locked) return;
    locked = next;
    if (locked) { centerCrosshair(); pointerAim = aimFromCamera() || pointerAim; feed('鼠标已锁定 · 移动鼠标转向 · Esc 解锁'); }
    else feed('鼠标已解锁 · 点击画面重新锁定');
    if (ui.locked) ui.locked.hidden = !locked;
    if (ui.hint) ui.hint.textContent = locked ? '移动鼠标转向 · A/D 微调 · F 炮火支援' : '点击画面锁定鼠标 · 移动鼠标转向';
  };
  const isEditable = target => target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable);
  const onKeyDown = event => {
    if (isEditable(event.target)) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(event.code)) { keys.add(event.code); event.preventDefault(); }
    if (event.code === 'Space') { fireHeld = true; event.preventDefault(); }
    if (event.code === 'KeyF') { strikePressed = true; event.preventDefault(); }
  };
  const onKeyUp = event => { keys.delete(event.code); if (event.code === 'Space') fireHeld = false; };
  const onBlur = () => { keys.clear(); fireHeld = false; };
  host.addEventListener('pointermove', onPointerMove);
  host.addEventListener('pointerdown', onPointerDown);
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
  // Start with the reticle on the viewport centre. The aim itself stays straight down the
  // hull until the chase camera settles, so the turret does not spin on the first frame.
  centerCrosshair();
  host.style.cursor = 'none';
  if (ui.root) ui.root.hidden = false;
  if (ui.locked) ui.locked.hidden = true;
  if (ui.name && run.tank?.blueprint?.name) ui.name.textContent = run.tank.blueprint.name;
  if (ui.hint) ui.hint.textContent = '点击画面锁定鼠标 · 移动鼠标转向';
  if (ui.banner) { ui.banner.hidden = false; ui.banner.textContent = '战斗开始 · 点击画面锁定鼠标'; clearTimeout(bannerTimer); bannerTimer = setTimeout(() => { if (ui.banner) ui.banner.hidden = true; }, 2800); }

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
    // "still alive" at a glance.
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
      if (event.type === 'impact') spawnBurst(event.position, Math.max(1.2, event.radius * 2.2), event.kind === 'ground' ? '#d9c08a' : '#ffb457');
      else if (event.type === 'fired') spawnBurst(event.position, .9, '#ffe7b8');
      else if (event.type === 'hit') {
        addDamage('-' + Math.round(event.damage), event.position, event.unit === 'player' ? 'bad' : 'good');
        if (event.unit === 'player') shake = Math.min(1, shake + .5);
        else if (crosshair) { crosshair.classList.remove('hit'); void crosshair.offsetWidth; crosshair.classList.add('hit'); }
      }
      else if (event.type === 'cover-destroyed') { hideCover(event.id); spawnBurst(event.position, 3, '#c8a271'); }
      else if (event.type === 'strike-called') feed('炮火支援已呼叫', 'warn');
      else if (event.type === 'strike-impact') { spawnBurst(event.position, 6, '#ffb457'); shake = Math.min(1, shake + .35); }
      else if (event.type === 'pickup') { addDamage('+' + event.amount, event.position, 'heal'); feed('拾取维修箱 +' + event.amount + ' 生命', 'good'); }
      else if (event.type === 'destroyed') {
        hideUnit(event.unit);
        spawnBurst(sim.units.find(entry => entry.id === event.unit)?.position || { x: 0, y: 1, z: 0 }, 4, '#ff9a4d');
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
      playerObject.position.set(player.position.x, 0, player.position.z);
      playerObject.rotation.y = player.yaw;
      if (units.player.turret) units.player.turret.rotation.y = player.turretYaw;
      if (units.player.pivot) units.player.pivot.rotation.x = -player.pitch;
    }
    for (const enemy of sim.enemies) {
      const object = units.enemies?.get(enemy.id);
      if (!object || !enemy.alive) continue;
      object.position.set(enemy.position.x, 0, enemy.position.z);
      object.rotation.y = enemy.yaw;
    }
    for (let index = 0; index < shells.length; index++) {
      const shot = sim.projectiles[index];
      const mesh = shells[index];
      if (!shot) { mesh.visible = false; continue; }
      mesh.visible = true;
      mesh.position.set(shot.position.x, shot.position.y, shot.position.z);
      // Stretch the sphere along its velocity so a fast straight shot reads as a tracer
      // instead of a dot that teleports between frames.
      shotDirection.set(shot.velocity.x, shot.velocity.y, shot.velocity.z);
      const length = shotDirection.length();
      if (length > 1e-4) {
        shotDirection.multiplyScalar(1 / length);
        mesh.quaternion.setFromUnitVectors(FORWARD, shotDirection);
        mesh.scale.set(1, 1, shot.straight ? 4.2 : 2.2);
      }
    }
    for (const burst of bursts) {
      if (burst.life <= 0) { burst.mesh.visible = false; continue; }
      burst.life -= delta;
      const progress = 1 - Math.max(burst.life, 0) / burst.duration;
      burst.mesh.visible = true;
      burst.mesh.scale.setScalar(burst.radius * (.35 + progress * .9));
      burst.mesh.material.opacity = Math.max(0, .85 * (1 - progress));
    }
    for (let index = smokeUpdates.length - 1; index >= 0; index--) smokeUpdates[index](delta);
    syncPickups();
  }
  function updateMarker(delta) {
    markerTimer += delta;
    if (markerTimer < .05) return;
    markerTimer = 0;
    const preview = sim.previewShot();
    if (!preview) { marker.visible = false; return; }
    marker.visible = true;
    marker.position.set(preview.x, Math.max(preview.y, .06) + .05, preview.z);
    marker.scale.setScalar(preview.kind === 'unit' || preview.kind === 'base' ? .7 : 1);
    marker.material.color.set(preview.kind === 'unit' || preview.kind === 'base' ? '#ff8f6a' : '#ffe6a8');
    // Mortars get a barrage circle so a lobbed shot still has a readable aiming point.
    strikeRing.visible = !sim.player.weapon.straight;
    if (strikeRing.visible) strikeRing.position.set(sim.playerAim.x, .08, sim.playerAim.z);
  }
  function updateCamera(delta) {
    const player = sim.player;
    const cam = COMBAT.camera;
    if (!cameraReady) {
      // Start from wherever the player left the free camera, so entering the battle eases
      // in instead of snapping to a new angle. If that view is already roughly behind the
      // hull, take the hull heading: it avoids a pointless 180-degree swing on entry.
      const dx = runtime.camera.position.x - player.position.x;
      const dz = runtime.camera.position.z - player.position.z;
      const offsetYaw = Math.hypot(dx, dz) > 2 ? wrap(Math.atan2(-dx, -dz)) : player.yaw;
      cameraYaw = Math.abs(wrap(player.yaw - offsetYaw)) < Math.PI * .5 ? player.yaw : offsetYaw;
      cameraReady = true;
    }
    cameraEntry = Math.min(1, cameraEntry + delta / cam.entryTime);
    const ease = cameraEntry * cameraEntry * (3 - 2 * cameraEntry);
    // Mouse-look owns the heading while the pointer is locked; otherwise the camera trails
    // the hull as before. Releasing the lock hands the heading back to the hull smoothly.
    if (!locked) cameraYaw = followYaw(cameraYaw, player.yaw, delta, { lambda: cam.yawLambda * (.7 + .3 * ease) });
    lookPitch = damp(lookPitch, 0, locked ? 0 : 1.2, delta);
    const height = cam.height + lookPitch * cam.pitchHeight;
    const desired = new THREE.Vector3(
      player.position.x - Math.sin(cameraYaw) * cam.distance,
      player.position.y + height,
      player.position.z - Math.cos(cameraYaw) * cam.distance
    );
    runtime.camera.position.lerp(desired, 1 - Math.exp(-cam.positionLambda * (.12 + .88 * ease) * delta));
    // Look ahead along the camera's own heading: the tank then stays near the screen
    // centre even while the chase heading trails the hull through a turn.
    const target = new THREE.Vector3(
      player.position.x + Math.sin(cameraYaw) * cam.lookAhead,
      player.position.y + cam.lookHeight + lookPitch * cam.pitchHeight * .8,
      player.position.z + Math.cos(cameraYaw) * cam.lookAhead
    );
    cameraTarget.lerp(target, 1 - Math.exp(-cam.targetLambda * delta));
    // Impact shake decays quickly so it adds punch without making aiming impossible.
    if (shake > .001) {
      shake = Math.max(0, shake - delta * COMBAT.camera.shakeDecay);
      const amount = shake * .55;
      runtime.camera.position.x += (Math.random() - .5) * amount;
      runtime.camera.position.y += (Math.random() - .5) * amount * .6;
      cameraTarget.x += (Math.random() - .5) * amount * .4;
      cameraTarget.z += (Math.random() - .5) * amount * .4;
    }
    runtime.controls.target.copy(cameraTarget);
    runtime.camera.lookAt(cameraTarget);
  }
  function projectPoint(point) {
    const rect = host.getBoundingClientRect();
    const vector = new THREE.Vector3(point.x, point.y, point.z).project(runtime.camera);
    if (vector.z > 1) return null;
    return { x: (vector.x * .5 + .5) * rect.width, y: (-vector.y * .5 + .5) * rect.height };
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
  function drawMinimap() {
    const canvas = ui.map;
    const context = canvas.getContext('2d');
    if (!context) return;
    const width = canvas.width, height = canvas.height;
    const minZ = -2, maxZ = 178;
    const toX = x => (x / 18 * .5 + .5) * width;
    const toY = z => height - ((z - minZ) / (maxZ - minZ)) * height;
    context.clearRect(0, 0, width, height);
    context.fillStyle = 'rgba(20,30,26,.55)';
    context.fillRect(0, 0, width, height);
    context.strokeStyle = 'rgba(214,201,168,.35)';
    context.lineWidth = 1;
    context.strokeRect(.5, .5, width - 1, height - 1);
    for (const cover of sim.cover) {
      if (!cover.alive) continue;
      context.fillStyle = cover.explosive ? 'rgba(226,150,90,.75)' : 'rgba(150,140,110,.5)';
      context.fillRect(toX(cover.x - cover.half[0]), toY(cover.z + cover.half[2]), Math.max(1.5, cover.half[0] * 2 / 36 * width), Math.max(1.5, cover.half[2] * 2 / (maxZ - minZ) * height));
    }
    if (sim.base.alive) {
      context.fillStyle = 'rgba(232,208,138,.85)';
      context.fillRect(toX(-17), toY(181), width, 6);
    }
    for (const enemy of sim.enemies) {
      if (!enemy.alive) continue;
      context.fillStyle = enemy.behavior === 'guard' ? '#e07a5f' : '#c86a4a';
      context.beginPath();
      context.arc(toX(enemy.position.x), toY(enemy.position.z), 3, 0, Math.PI * 2);
      context.fill();
    }
    for (const pickup of sim.pickups) {
      context.fillStyle = '#7fd6a0';
      context.fillRect(toX(pickup.x) - 1.5, toY(pickup.z) - 1.5, 3, 3);
    }
    const player = sim.player;
    if (player.alive) {
      context.save();
      context.translate(toX(player.position.x), toY(player.position.z));
      context.rotate(-player.yaw);
      context.fillStyle = '#b9d38f';
      context.beginPath();
      context.moveTo(0, -6); context.lineTo(4, 5); context.lineTo(0, 2.5); context.lineTo(-4, 5);
      context.closePath();
      context.fill();
      context.restore();
    }
  }
  function hudSnapshot() {
    return {
      active: sim.active,
      health: sim.player.health, maxHealth: sim.player.maxHealth,
      reload: sim.player.reload, reloadMax: 1 / Math.max(sim.player.fireRate, .2),
      enemies: sim.aliveEnemies, totalEnemies: sim.totalEnemies,
      baseHealth: sim.base.health, baseMax: sim.base.maxHealth,
      baseDestroyed: !sim.base.alive,
      elapsed: sim.elapsed, strikeCooldown: sim.strikeCooldown,
      locked, outcome: sim.outcome
    };
  }
  function updateHud() {
    const state = hudSnapshot();
    if (ui.health) ui.health.style.width = String(Math.max(0, state.health / state.maxHealth) * 100) + '%';
    if (ui.healthText) ui.healthText.textContent = Math.max(0, Math.round(state.health)) + ' / ' + Math.round(state.maxHealth);
    if (ui.reload) ui.reload.style.width = String(Math.max(0, Math.min(1, 1 - state.reload / state.reloadMax)) * 100) + '%';
    if (ui.objective) ui.objective.innerHTML = '敌坦 <b>' + state.enemies + '</b> / ' + state.totalEnemies + ' · 基地 <b>' + (state.baseDestroyed ? '已摧毁' : Math.max(0, Math.round(state.baseHealth))) + '</b>';
    if (ui.timer) ui.timer.textContent = String(Math.floor(state.elapsed / 60)).padStart(2, '0') + ':' + String(Math.floor(state.elapsed % 60)).padStart(2, '0');
    if (ui.skill) {
      const ready = state.strikeCooldown <= 0;
      ui.skill.classList.toggle('ready', ready);
      ui.skill.innerHTML = '炮火支援 <b>F</b>' + (ready ? '' : ' <i>' + state.strikeCooldown.toFixed(1) + 's</i>');
    }
    if (ui.root) ui.root.classList.toggle('hurt', state.health / state.maxHealth < .35);
    if (ui.map) drawMinimap();
    renderFeed();
  }
  const system = {
    fixedUpdate(dt) {
      // With the pointer locked the mouse owns the heading, so the hull follows it while
      // driving. Without a lock the hull keeps its own keyboard steering.
      sim.fixedUpdate(dt, {
        throttle: (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0),
        steer: (keys.has('KeyA') ? 1 : 0) - (keys.has('KeyD') ? 1 : 0),
        aim: pointerAim,
        face: locked ? cameraYaw : null,
        fire: fireHeld
      });
      if (strikePressed) { strikePressed = false; if (!sim.callStrike()) feed('炮火支援装填中', 'warn'); }
    },
    update(delta) {
      if (disposed) return;
      drainEvents();
      // A run event may have ended the battle and rebuilt the scene from under us.
      if (disposed) return;
      // The reticle has to be re-solved whenever the view moves: with the mouse owning the
      // heading the aim point changes every frame even if the pointer itself is still.
      if (locked) pointerAim = aimFromCamera() || pointerAim;
      syncVisuals(delta);
      updateMarker(delta);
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
    detach?.();
    host.removeEventListener('pointermove', onPointerMove);
    host.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointerup', onPointerUp);
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('pointerlockchange', onLockChange);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    if (isLocked()) document.exitPointerLock?.();
    host.style.cursor = '';
    if (crosshair) { crosshair.style.left = ''; crosshair.style.top = ''; crosshair.classList.remove('hit'); }
    for (const item of damageItems) item.element.remove();
    damageItems.length = 0;
    if (ui.root) ui.root.hidden = true;
    if (ui.damage) ui.damage.innerHTML = '';
    if (ui.feed) ui.feed.innerHTML = '';
    clearTimeout(bannerTimer);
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
  return { sim, stop, state: sim, hud: hudSnapshot };
}
