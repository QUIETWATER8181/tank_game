import * as THREE from 'three';
import { damageAfterDefense } from '../mode/campaign.mjs';
import { smokeColumn, smokeTexture } from './level-scene.mjs';

// Combat is split in two: CombatSim is pure math (no Three.js objects) so it can be unit
// tested in Node, and createCombat wires it to the scene, camera, input and HUD.
// Win/lose is still decided by transitionRun in js/mode/campaign.mjs — the simulation only
// emits the four events that state machine understands.
//
// Aiming model (2026-11-22, third pass):
// - The gun points where the HULL points. There is no crosshair auto-aim and the turret does
//   not rotate on its own: you aim by driving (A/D) and by elevating the barrel (Q/E or the
//   wheel). The mouse only moves the camera.
// - Every shell is a real projectile: fixed muzzle velocity, gravity 9.8, no exceptions.
//   Range therefore comes from the launch angle, and the arc is the point of the mechanic.

export const COMBAT = Object.freeze({
  tick: 1 / 60,
  hitRadius: .35,
  groundY: .12,
  aimPlaneY: 1.2,
  maxProjectiles: 48,
  tankHalf: [2, 1.3, 4.4],
  baseHalf: [17, 3, 11],
  // Barrel elevation control. Holding Q/E runs the gun at 0.30 rad/s (17 deg/s); one wheel
  // notch is 0.01 rad (0.57 deg). Per-weapon limits live in PROJECTILES.
  elevation: Object.freeze({ speed: .3, step: .01, min: -.06, max: 1.2 }),
  arenaX: 17.4,
  arenaZ: [-2, 178],
  pickup: Object.freeze({ heal: .28, radius: 3.4, life: 26 }),
  strike: Object.freeze({ cooldown: 18, shells: 5, spread: 8, radius: 5.5, damage: 30, first: .8, gap: .34 }),
  camera: Object.freeze({
    distance: 13.2, height: 6.1, lookAhead: 14, lookHeight: 2,
    yawLambda: 6.5, positionLambda: 10, targetLambda: 12, entryTime: .6,
    sensitivity: .0026, pitchRange: [-.35, .45], pitchHeight: 9, shakeDecay: 7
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
// Enemies aim themselves: solve the angle that lands on the player, then let the sim apply
// the same gravity every shell gets.
export function solveShot(weapon, origin, point) {
  const distance = Math.hypot(point.x - origin.x, point.z - origin.z);
  const height = point.y - origin.y;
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
    kind: stats.kind, launchSpeed: stats.launchSpeed,
    gravity: Number.isFinite(stats.gravity) ? stats.gravity : 9.8,
    blastRadius: stats.blastRadius, lifetime: stats.lifetime,
    elevation: Array.isArray(stats.elevation) ? stats.elevation : [COMBAT.elevation.min, .32]
  };
}
// March a shot forward until it hits something. The reticle ring and the trajectory preview
// both read this, so what the player sees is the real path the shell will take.
export function traceShot(hitTest, { origin, angle, pitch, speed, weapon, team, maxTime = 12 }) {
  const horizontal = Math.cos(pitch) * speed;
  let vx = Math.sin(angle) * horizontal, vy = Math.sin(pitch) * speed, vz = Math.cos(angle) * horizontal;
  const gravity = weapon.gravity;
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
    // Where the barrel is pointing right now. The HUD range, the impact ring and the barrage
    // all read this, so they can never disagree with the gun.
    this.playerAim = { x: this.player.position.x, y: 0, z: this.player.position.z + 40, kind: 'ground' };
    this.preview = null;
    this.refreshAim();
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
  // Distance from the muzzle to where the current shell lands on flat ground: the range
  // number in the HUD.
  rangeNow() {
    const player = this.player;
    const muzzle = muzzleOf(player, player.pitch);
    return groundRange(player.weapon.launchSpeed, player.pitch, muzzle.y, player.weapon.gravity).distance;
  }
  refreshAim() {
    const player = this.player;
    if (!player.alive) { this.preview = null; return null; }
    const muzzle = muzzleOf(player, player.pitch);
    const result = traceShot(point => this.hitTest(point), {
      origin: muzzle, angle: player.yaw + player.turretYaw, pitch: player.pitch,
      speed: player.weapon.launchSpeed, weapon: player.weapon, team: player.team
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
    const speed = weapon.launchSpeed;
    const angle = player.yaw + player.turretYaw;
    const horizontal = Math.cos(player.pitch) * speed;
    let vx = Math.sin(angle) * horizontal;
    let vy = Math.sin(player.pitch) * speed;
    let vz = Math.cos(angle) * horizontal;
    const { time } = groundRange(speed, player.pitch, origin.y, weapon.gravity);
    const span = Math.min(6, Math.max(.25, time));
    const step = span / count;
    const points = [{ x: origin.x, y: origin.y, z: origin.z }];
    let x = origin.x, y = origin.y, z = origin.z;
    for (let index = 0; index < count; index++) {
      vy -= weapon.gravity * step;
      x += vx * step; y += vy * step; z += vz * step;
      points.push({ x, y: Math.max(0, y), z });
      if (y <= COMBAT.groundY) break;
    }
    return points;
  }
  // One wheel notch = one fixed elevation step. Called straight from the event handler so a
  // fast wheel is not multiplied by the fixed-step catch-up loop.
  nudgeElevation(step) {
    const player = this.player;
    if (!player.alive) return;
    const limits = player.weapon.elevation || [COMBAT.elevation.min, COMBAT.elevation.max];
    player.pitchTarget = clamp(player.pitchTarget + step, limits[0], limits[1]);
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
    // The hull is turned by A/D and by nothing else. The camera heading is not an input: the
    // mouse only moves the view, so turning the view never drags the tank around.
    const turn = steer * limit * (Math.sign(player.speed) || 1) * (.62 + .38 * grip);
    player.yaw = wrap(player.yaw + clamp(turn, -limit, limit));
    this.moveUnit(player, Math.sin(player.yaw) * player.speed * dt, Math.cos(player.yaw) * player.speed * dt);
    // Barrel elevation is the whole aiming mechanic: the shell is a projectile, so range is
    // bought with angle. Holding Q/E runs the gun; the wheel gives a single notch.
    const limits = player.weapon.elevation || [COMBAT.elevation.min, COMBAT.elevation.max];
    const rate = clamp(input.elevate || 0, -1, 1) * COMBAT.elevation.speed * dt;
    if (rate) player.pitchTarget = clamp(player.pitchTarget + rate, limits[0], limits[1]);
    player.pitch = damp(player.pitch, clamp(player.pitchTarget, limits[0], limits[1]), 9, dt);
    player.reload = Math.max(0, player.reload - dt);
    if (input.fire && player.reload <= 0) {
      // Fire along the barrel as it is actually drawn, not along a solved aim line.
      this.spawnProjectile(player, muzzleOf(player, player.pitch), player.yaw, player.pitch);
      player.reload = 1 / Math.max(player.fireRate, .2);
      this.shots++;
    }
    this.refreshAim();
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
        // player is hit by every single shell and the four-enemy level is unwinnable.
        const jitter = () => this.random() - .5;
        this.spawnProjectile(enemy, muzzle, enemy.yaw + jitter() * .28, clamp(solution.pitch + jitter() * .03, -.2, 1.2));
        enemy.reload = 1 / Math.max(enemy.fireRate, .2) + .35 + this.random() * .5;
      }
    }
  }
  spawnProjectile(owner, origin, angle, pitch) {
    const weapon = owner.weapon;
    const speed = weapon.launchSpeed;
    const horizontal = Math.cos(pitch) * speed;
    this.projectiles.push({
      owner: owner.id, team: owner.team,
      position: { x: origin.x, y: origin.y, z: origin.z },
      velocity: { x: Math.sin(angle) * horizontal, y: Math.sin(pitch) * speed, z: Math.cos(angle) * horizontal },
      gravity: weapon.gravity, speed,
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
  // Where would the current shot land? The ring and the trajectory preview read this.
  previewShot() {
    return this.preview || this.refreshAim();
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
  // Impact marker: a ring where the shell will land. With a physical shell this is the only
  // honest aim aid, so it is always drawn while the battle runs.
  const marker = new THREE.Mesh(
    new THREE.RingGeometry(.55, .95, 28),
    new THREE.MeshBasicMaterial({ color: '#ffe6a8', transparent: true, opacity: .85, side: THREE.DoubleSide, depthWrite: false })
  );
  marker.rotation.x = -Math.PI / 2;
  marker.visible = false;
  effects.add(marker);
  const strikeRing = new THREE.Mesh(
    new THREE.RingGeometry(2.4, 3, 36),
    new THREE.MeshBasicMaterial({ color: '#ff9a5a', transparent: true, opacity: .55, side: THREE.DoubleSide, depthWrite: false })
  );
  strikeRing.rotation.x = -Math.PI / 2;
  strikeRing.visible = false;
  effects.add(strikeRing);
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
  const cameraTarget = new THREE.Vector3(sim.player.position.x, 1.8, sim.player.position.z);
  const shotDirection = new THREE.Vector3();
  const FORWARD = new THREE.Vector3(0, 0, 1);
  const crosshair = $('#crosshair');
  const ui = {
    root: $('#combatUi'), name: $('#cuName'), health: $('#cuHealth'), healthText: $('#cuHp'),
    reload: $('#cuReload'), objective: $('#cuObjective'), timer: $('#cuTimer'),
    skill: $('#cuSkill'), gun: $('#cuGun'), hint: $('#cuHint'), feed: $('#cuFeed'),
    damage: $('#cuDamage'), banner: $('#cuBanner'), map: $('#cuMap'), locked: $('#cuLocked')
  };
  // Chase camera state. cameraYaw is the hull heading plus the player's look offset, so a
  // hull turn carries the view with it while the mouse still orbits freely.
  let cameraYaw = sim.player.yaw, cameraEntry = 0, cameraReady = false;
  let lookOffset = 0, lookPitch = 0, shake = 0, locked = false;
  const feedItems = [];
  const damageItems = [];

  const isLocked = () => typeof document !== 'undefined' && document.pointerLockElement === host;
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
    fireHeld = true;
  };
  const onPointerUp = () => { fireHeld = false; };
  const onMouseMove = event => {
    if (!locked) return;
    // The mouse moves the CAMERA and nothing else. It never touches the hull, the turret or
    // the barrel, so the shell always leaves along the hull heading.
    lookOffset = wrap(lookOffset + (event.movementX || 0) * COMBAT.camera.sensitivity);
    lookPitch = clamp(lookPitch - (event.movementY || 0) * COMBAT.camera.sensitivity, COMBAT.camera.pitchRange[0], COMBAT.camera.pitchRange[1]);
  };
  const onWheel = event => {
    if (disposed) return;
    event.preventDefault();
    sim.nudgeElevation((event.deltaY < 0 ? 1 : -1) * COMBAT.elevation.step);
  };
  const onLockChange = () => {
    const next = isLocked();
    if (next === locked) return;
    locked = next;
    if (locked) feed('鼠标已锁定 · 鼠标只转相机 · A/D 转车体 · Q/E 抬炮管 · Esc 解锁');
    else feed('鼠标已解锁 · 点击画面重新锁定相机');
    if (ui.locked) ui.locked.hidden = !locked;
    if (ui.hint) ui.hint.textContent = locked ? '鼠标转相机 · Q/E 调炮管 · F 炮火支援' : '点击画面锁定鼠标';
  };
  const isEditable = target => target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable);
  const onKeyDown = event => {
    if (isEditable(event.target)) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'].includes(event.code)) { keys.add(event.code); event.preventDefault(); }
    if (event.code === 'Space') { fireHeld = true; event.preventDefault(); }
    if (event.code === 'KeyF') { strikePressed = true; event.preventDefault(); }
  };
  const onKeyUp = event => { keys.delete(event.code); if (event.code === 'Space') fireHeld = false; };
  const onBlur = () => { keys.clear(); fireHeld = false; };
  host.addEventListener('pointerdown', onPointerDown);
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
  if (ui.hint) ui.hint.textContent = '点击画面锁定鼠标';
  if (ui.banner) { ui.banner.hidden = false; ui.banner.textContent = '战斗开始 · A/D 转车体 · Q/E 调炮管'; clearTimeout(bannerTimer); bannerTimer = setTimeout(() => { if (ui.banner) ui.banner.hidden = true; }, 2800); }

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
      if (event.type === 'impact') spawnBurst(event.position, Math.max(1.2, event.radius * 2.2), event.kind === 'ground' ? '#d9c08a' : '#ffb457');
      else if (event.type === 'fired') { spawnBurst(event.position, 1.1, '#ffe7b8'); shake = Math.min(1, shake + .18); }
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
      // Stretch the sphere along its velocity so a fast shell reads as a tracer instead of a
      // dot that teleports between frames.
      shotDirection.set(shot.velocity.x, shot.velocity.y, shot.velocity.z);
      const length = shotDirection.length();
      if (length > 1e-4) {
        shotDirection.multiplyScalar(1 / length);
        mesh.quaternion.setFromUnitVectors(FORWARD, shotDirection);
        mesh.scale.set(1, 1, 2.6);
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
  // Aim feedback: the landing ring plus the sampled arc. Both come from the simulation, so
  // the player can learn the angle-to-range relationship instead of guessing.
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
  }
  function updateCamera(delta) {
    const player = sim.player;
    const cam = COMBAT.camera;
    if (!cameraReady) {
      // Start from wherever the player left the free camera, so entering the battle eases in
      // instead of snapping to a new angle.
      const dx = runtime.camera.position.x - player.position.x;
      const dz = runtime.camera.position.z - player.position.z;
      const offsetYaw = Math.hypot(dx, dz) > 2 ? wrap(Math.atan2(-dx, -dz)) : player.yaw;
      cameraYaw = Math.abs(wrap(player.yaw - offsetYaw)) < Math.PI * .5 ? player.yaw : offsetYaw;
      cameraReady = true;
    }
    cameraEntry = Math.min(1, cameraEntry + delta / cam.entryTime);
    const ease = cameraEntry * cameraEntry * (3 - 2 * cameraEntry);
    if (!locked) lookOffset = damp(lookOffset, 0, 3, delta);
    // The camera is hull-relative: turning the hull turns the view with it (that is the whole
    // point of keyboard steering), and the mouse adds a free-look offset on top.
    const target = wrap(player.yaw + lookOffset);
    cameraYaw = followYaw(cameraYaw, target, delta, { lambda: locked ? 14 : cam.yawLambda * (.7 + .3 * ease) });
    lookPitch = damp(lookPitch, 0, locked ? 0 : 1.2, delta);
    const height = cam.height + lookPitch * cam.pitchHeight;
    const desired = new THREE.Vector3(
      player.position.x - Math.sin(cameraYaw) * cam.distance,
      player.position.y + height,
      player.position.z - Math.cos(cameraYaw) * cam.distance
    );
    runtime.camera.position.lerp(desired, 1 - Math.exp(-cam.positionLambda * (.12 + .88 * ease) * delta));
    // Look ahead along the camera's own heading: the tank then stays near the screen centre
    // even while the chase heading trails the hull through a turn.
    const lookAt = new THREE.Vector3(
      player.position.x + Math.sin(cameraYaw) * cam.lookAhead,
      player.position.y + cam.lookHeight + lookPitch * cam.pitchHeight * .8,
      player.position.z + Math.cos(cameraYaw) * cam.lookAhead
    );
    cameraTarget.lerp(lookAt, 1 - Math.exp(-cam.targetLambda * delta));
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
      elevation: sim.player.pitch, range: sim.rangeNow(), locked, outcome: sim.outcome
    };
  }
  function updateHud() {
    const state = hudSnapshot();
    if (ui.health) ui.health.style.width = String(Math.max(0, state.health / state.maxHealth) * 100) + '%';
    if (ui.healthText) ui.healthText.textContent = Math.max(0, Math.round(state.health)) + ' / ' + Math.round(state.maxHealth);
    if (ui.reload) ui.reload.style.width = String(Math.max(0, Math.min(1, 1 - state.reload / state.reloadMax)) * 100) + '%';
    if (ui.objective) ui.objective.innerHTML = '敌坦 <b>' + state.enemies + '</b> / ' + state.totalEnemies + ' · 基地 <b>' + (state.baseDestroyed ? '已摧毁' : Math.max(0, Math.round(state.baseHealth))) + '</b>';
    if (ui.timer) ui.timer.textContent = String(Math.floor(state.elapsed / 60)).padStart(2, '0') + ':' + String(Math.floor(state.elapsed % 60)).padStart(2, '0');
    if (ui.gun) ui.gun.textContent = '仰角 ' + (state.elevation * 180 / Math.PI).toFixed(1) + '° · 射程 ' + Math.round(state.range) + ' m';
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
      sim.fixedUpdate(dt, {
        throttle: (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0),
        steer: (keys.has('KeyA') ? 1 : 0) - (keys.has('KeyD') ? 1 : 0),
        elevate: (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0),
        fire: fireHeld
      });
      if (strikePressed) { strikePressed = false; if (!sim.callStrike()) feed('炮火支援装填中', 'warn'); }
    },
    update(delta) {
      if (disposed) return;
      drainEvents();
      // A run event may have ended the battle and rebuilt the scene from under us.
      if (disposed) return;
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
    detach?.();
    host.removeEventListener('pointerdown', onPointerDown);
    host.removeEventListener('wheel', onWheel);
    window.removeEventListener('pointerup', onPointerUp);
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('pointerlockchange', onLockChange);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    if (isLocked()) document.exitPointerLock?.();
    host.style.cursor = '';
    if (crosshair) crosshair.classList.remove('hit');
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
