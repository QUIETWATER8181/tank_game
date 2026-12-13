// BOSS：生成、AI、技能调度（冲锋/跳跃/齐射/激光/分身）、流星与火场、BOSS 专属绘制
// （2026-12-13 从 js/game.js 拆出）
// 加载顺序：必须在 game.js 之后（挂到 TankGame.Game.prototype 上），main.js 之前。
// 状态字段（bossMeteors / bossFirePits / bossEmbers ...）仍在 game.js 的构造函数里初始化。
(function () {
  "use strict";

  var TankGame = window.TankGame = window.TankGame || {};
  var Config = TankGame.Config;
  var Game = TankGame.Game;

  Game.prototype.getBossSkillLevel = function () {
    if (this.selectedMode === "brave") { return this.braveLevel; }
    return this.selectedMode === "endless" ? Math.max(1, Math.floor(this.endlessLevel / 10)) : 0;
  };

  Game.prototype.getBossSkillConfig = function (skill) {
    var base = Config.bossTank[skill];
    var level = this.getBossSkillLevel();
    var upgrades = Math.max(0, level - 1);
    if (!base) { return null; }
    if (skill === "gatling") {
      return Object.assign({}, base, { cooldown: Math.max(base.minimumCooldown, base.cooldown - upgrades * base.cooldownStep) });
    }
    if (skill === "bomb" || skill === "mortar") {
      return Object.assign({}, base, {
        radius: Math.min(base.maximumRadius, base.radius + upgrades * base.radiusStep),
        range: Math.min(Config.modes.endless.attackRange, base.range + upgrades * base.rangeStep)
      });
    }
    if (skill === "leap") {
      var leapDistance = Math.min(base.maximumDistanceLimit, base.maximumDistance + upgrades * base.distanceStep);
      return Object.assign({}, base, { maximumDistance: leapDistance });
    }
    if (skill === "laser") {
      return Object.assign({}, base, { damageMultiplier: base.damageMultiplier + upgrades * base.damageStep });
    }
    if (skill === "clone") {
      return Object.assign({}, base, { duration: base.duration + upgrades * base.durationStep });
    }
    return base;
  };

  Game.prototype.getBossSkillPool = function () {
    var pool = ["gatling", "bomb", "leap", "laser", "clone"];
    if (this.getMapLevel() >= 40) { pool.push("mortar"); }
    return pool;
  };

  Game.prototype.findLevelBoss = function () {
    return this.enemies.find(function (enemy) { return enemy.isBoss && enemy.alive; }) || null;
  };

  Game.prototype.finishBossCinematic = function () {
    var boss = this.cinematic && this.cinematic.boss;
    if (boss && this.worldMap && this.worldMap.bossArena) {
      boss.x = this.worldMap.bossArena.centerX;
      boss.y = this.worldMap.bossArena.centerY;
      boss.fireCooldown = Math.max(boss.fireCooldown || 0, 1.25);
    }
    if (TankGame.Audio.stopCinematicAudio) { TankGame.Audio.stopCinematicAudio(); }
    this.cinematic = null;
    // 过场结束就释放远景背景板（2880×1920），行进中不再占内存。
    this.cinematicBackdrop = null;
    this.cinematicBackdropMap = null;
    this.input.reset();
    this.setState(Config.states.PLAYING);
    this.updateCamera(0, true);
    TankGame.Audio.play("go");
  };

  Game.prototype.deactivateBossThreats = function (enemy) {
    this.bullets.forEach(function (bullet) {
      if (bullet.sourceEnemy === enemy || (bullet.sourceEnemy && bullet.sourceEnemy.bossOwner === enemy)) {
        bullet.alive = false;
      }
    });
    this.bossLasers = this.bossLasers.filter(function (laser) {
      return laser.sourceEnemy !== enemy && (!laser.sourceEnemy || laser.sourceEnemy.bossOwner !== enemy);
    });
    this.enemies.forEach(function (other) {
      if (other.bossOwner === enemy) { other.alive = false; }
    });
    enemy.active_skill = null;
  };

  Game.prototype.makeBossEnemy = function (enemy) {
    var boss = Config.bossTank;
    enemy.visualScale = boss.scale;
    enemy.radius *= boss.scale;
    enemy.health = Math.round(enemy.health * boss.healthMultiplier);
    enemy.maxHealth = enemy.health;
    enemy.bulletDamage = Math.round(enemy.bulletDamage * boss.damageMultiplier);
    enemy.bossShieldCharges = 1;
    enemy.bossState = "idle";
    enemy.bossBurstTimer = boss.burstInterval;
    enemy.bossChargeCooldown = boss.chargeCooldown;
    enemy.bossChargePrepareTimer = 0;
    enemy.bossChargeAngle = enemy.bodyAngle;
    enemy.bossChargeRemaining = 0;
    enemy.bossChargeHitPlayer = false;
    enemy.skillDecisionTimer = boss.skillDecisionDelay;
    enemy.bossSkillLevel = this.getBossSkillLevel();
    enemy.boss_skill_level = enemy.bossSkillLevel;
    enemy.bossLeapIntent = "chase";
    enemy.bossLeapEvaluatedBullet = null;
    enemy.bossLeapRepositionTimer = this.getBossSkillConfig("leap").repositionCheckInterval;
    enemy.skillCursor = 0;
    enemy.specialMovementLocked = false;
  };

  Game.prototype.updateBossEnemies = function (deltaTime) {
    var self = this;
    if (this.selectedMode !== "endless" && this.selectedMode !== "brave") { return; }
    this.enemies.slice().forEach(function (enemy) {
      if (enemy.isBossClone) {
        if (enemy.bossOwner && !enemy.bossOwner.alive) {
          self.deactivateBossThreats(enemy);
          enemy.alive = false;
          return;
        }
        enemy.cloneLifetime -= deltaTime;
        if (enemy.cloneLifetime <= 0) {
          self.deactivateBossThreats(enemy);
          enemy.alive = false;
          return;
        }
      }
      if ((!enemy.isBoss && !enemy.isBossClone) || !enemy.alive) { return; }
      self.updateBossSmartLeap(enemy, deltaTime);
      self.updateBossBurst(enemy, deltaTime);
      self.updateBossSkillScheduler(enemy, deltaTime);
      self.updateBossCharge(enemy, deltaTime);
      enemy.specialMovementLocked = self.isBossMovementLocked(enemy);
    });
    this.bossLasers.forEach(function (laser) { laser.life -= deltaTime; });
    this.bossLasers = this.bossLasers.filter(function (laser) { return laser.life > 0; });
  };

  Game.prototype.updateBossBurst = function (enemy, deltaTime) {
    enemy.bossBurstTimer -= deltaTime;
    if (enemy.bossBurstTimer > 0) { return; }
    enemy.bossBurstTimer += Config.bossTank.burstInterval;
    if (enemy.bossBurstTimer <= 0) { enemy.bossBurstTimer = Config.bossTank.burstInterval; }
    this.spawnBossBurst(enemy);
  };

  Game.prototype.updateBossSmartLeap = function (enemy, deltaTime) {
    var state = enemy.skill_states.leap;
    var config = this.getBossSkillConfig("leap");
    if (!state || state.state !== "ready" || enemy.active_skill || !this.player.alive) { return; }
    enemy.bossLeapRepositionTimer = Math.max(0, (enemy.bossLeapRepositionTimer || 0) - deltaTime);
    var distanceToPlayer = Math.hypot(this.player.x - enemy.x, this.player.y - enemy.y);
    var wall = distanceToPlayer <= this.getEnemyAttackRange(enemy, enemy.mode) ?
      TankGame.Map.findBreakableWallBetween(this.worldMap, enemy.x, enemy.y, this.player.x, this.player.y, 3) : null;
    if (enemy.isBoss && wall && (enemy.skillDecisionTimer || 0) <= 0) {
      enemy.bossLeapIntent = "chase";
      this.startBossSkill(enemy, "leap");
      return;
    }
    if (distanceToPlayer > config.distantTriggerRange) {
      enemy.bossLeapIntent = "pursuit";
      this.startBossSkill(enemy, "leap");
      return;
    }
    if (this.isBossChaseBlocked(enemy)) {
      enemy.bossLeapIntent = "chase";
      this.startBossSkill(enemy, "leap");
      return;
    }
    var threat = this.findBossBulletThreat(enemy, 0.3);
    if (threat && threat !== enemy.bossLeapEvaluatedBullet) {
      enemy.bossLeapEvaluatedBullet = threat;
      if (Math.random() < config.dodgeChance) {
        enemy.bossLeapIntent = "dodge";
        enemy.bossLeapDodgeAngle = threat.angle;
        this.startBossSkill(enemy, "leap");
        return;
      }
    }
    if (enemy.health < enemy.maxHealth && enemy.bossLeapRepositionTimer <= 0) {
      enemy.bossLeapRepositionTimer = config.repositionCheckInterval;
      if (Math.random() < config.repositionChance) {
        enemy.bossLeapIntent = "reposition";
        this.startBossSkill(enemy, "leap");
      }
    }
  };

  Game.prototype.isBossChaseBlocked = function (enemy) {
    if (!this.player.alive || enemy.aiState !== TankGame.AI.states.CHASE) { return false; }
    var angle = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
    var distance = Math.min(Config.bossTank.chargeDistance, Math.hypot(this.player.x - enemy.x, this.player.y - enemy.y));
    var hasWall = !this.isChargePathClear(enemy, angle, distance);
    var hasDetour = enemy.path && enemy.path.length > enemy.pathIndex;
    return hasWall && !hasDetour;
  };

  Game.prototype.findBossBulletThreat = function (enemy, horizon) {
    var threat = null;
    this.bullets.some(function (bullet) {
      if (!bullet.alive || bullet.team !== "player") { return false; }
      var speed = bullet.speed || Config.bulletSpeed;
      var travel = Math.min(horizon, Math.max(0, Math.hypot(enemy.x - bullet.x, enemy.y - bullet.y) / speed));
      var endX = bullet.x + Math.cos(bullet.angle) * speed * travel;
      var endY = bullet.y + Math.sin(bullet.angle) * speed * travel;
      var blocked = this.worldMap.obstacles.some(function (obstacle) {
        if (obstacle.kind === "W") { return false; }
        return TankGame.Collision.segmentIntersectsRectangle(bullet.x, bullet.y, endX, endY, obstacle, bullet.radius);
      });
      if (blocked) { return false; }
      if (TankGame.Collision.segmentIntersectsCircle(bullet.x, bullet.y, endX, endY, enemy, bullet.radius)) {
        threat = bullet;
        return true;
      }
      return false;
    }, this);
    return threat;
  };

  Game.prototype.spawnBossBurst = function (enemy) {
    var boss = Config.bossTank;
    var activeCount = this.bullets.filter(function (bullet) { return bullet.alive && bullet.bossBurst; }).length;
    if (activeCount + boss.burstBulletCount > boss.maxActiveBurstBullets) { return; }
    for (var i = 0; i < boss.burstBulletCount; i += 1) {
      var angle = Math.PI * 2 * i / boss.burstBulletCount;
      var distance = enemy.radius + Config.bulletRadius + 3;
      var bullet = TankGame.Entities.createBullet(
        enemy.x + Math.cos(angle) * distance,
        enemy.y + Math.sin(angle) * distance,
        angle,
        "enemy"
      );
      bullet.damage = Math.max(1, Math.round(enemy.bulletDamage * boss.burstDamageMultiplier));
      bullet.speed = Config.bulletSpeed * boss.burstSpeedMultiplier;
      bullet.bossBurst = true;
      bullet.sourceEnemy = enemy;
      this.bullets.push(bullet);
    }
    TankGame.Effects.burst(enemy.x, enemy.y, "#ffd700", 24, 190);
    this.shake = Math.max(this.shake, 5);
  };

  Game.prototype.updateBossCharge = function (enemy, deltaTime) {
    var boss = Config.bossTank;
    if (enemy.active_skill === "leap") { return; }
    if (enemy.bossState === "idle") {
      enemy.bossChargeCooldown = Math.max(0, enemy.bossChargeCooldown - deltaTime);
      if (enemy.bossChargeCooldown <= 0 && this.player.alive) {
        enemy.bossState = "charging_prepare";
        enemy.bossChargePrepareTimer = boss.chargePrepareTime;
        enemy.bossChargeHitPlayer = false;
      }
      return;
    }
    if (enemy.bossState === "charging_prepare") {
      if (!this.player.alive) { this.finishBossCharge(enemy); return; }
      enemy.bossChargeAngle = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
      enemy.bodyAngle = enemy.bossChargeAngle;
      enemy.turretAngle = enemy.bossChargeAngle;
      enemy.bossChargePrepareTimer -= deltaTime;
      if (enemy.bossChargePrepareTimer <= 0) {
        enemy.bossState = "charging";
        enemy.bossChargeRemaining = boss.chargeDistance;
      }
      return;
    }
    if (enemy.bossState === "charging") { this.moveBossCharge(enemy, deltaTime); return; }
    if (enemy.bossState === "cooldown") {
      enemy.bossChargeCooldown = Math.max(0, enemy.bossChargeCooldown - deltaTime);
      if (enemy.bossChargeCooldown <= 0) { enemy.bossState = "idle"; }
    }
  };

  Game.prototype.moveBossCharge = function (enemy, deltaTime) {
    var boss = Config.bossTank;
    var movement = Math.min(enemy.bossChargeRemaining, enemy.mode.enemySpeed * boss.chargeSpeedMultiplier * deltaTime);
    var steps = Math.max(1, Math.ceil(movement / Math.max(8, enemy.radius * 0.45)));
    var stepDistance = movement / steps;
    for (var i = 0; i < steps; i += 1) {
      var startX = enemy.x;
      var startY = enemy.y;
      var nextX = startX + Math.cos(enemy.bossChargeAngle) * stepDistance;
      var nextY = startY + Math.sin(enemy.bossChargeAngle) * stepDistance;
      if (TankGame.Map.circleCollides(this.worldMap, { x: nextX, y: nextY, radius: enemy.radius })) {
        this.finishBossCharge(enemy);
        return;
      }
      enemy.x = nextX;
      enemy.y = nextY;
      enemy.bossChargeRemaining -= stepDistance;
      if (!enemy.bossChargeHitPlayer && this.player.alive && this.player.invulnerable <= 0 &&
          TankGame.Collision.segmentIntersectsCircle(startX, startY, nextX, nextY, this.player, enemy.radius)) {
        enemy.bossChargeHitPlayer = true;
        this.damagePlayerFromCharge(enemy, startX, startY);
      }
    }
    if (enemy.bossChargeRemaining <= 0) { this.finishBossCharge(enemy); }
  };

  Game.prototype.finishBossCharge = function (enemy) {
    enemy.bossState = "cooldown";
    enemy.bossChargeCooldown = Config.bossTank.chargeCooldown;
    enemy.bossChargePrepareTimer = 0;
    enemy.bossChargeRemaining = 0;
    enemy.bossChargeHitPlayer = false;
  };

  Game.prototype.updateBossSkillScheduler = function (enemy, deltaTime) {
    var self = this;
    enemy.boss_skills.forEach(function (skill) {
      var state = enemy.skill_states[skill];
      if (state.state !== "cooldown") { return; }
      state.timer = Math.max(0, state.timer - deltaTime);
      if (state.timer === 0) { state.state = "ready"; state.phase = "ready"; }
    });
    if (enemy.active_skill) {
      this.updateActiveBossSkill(enemy, deltaTime);
      return;
    }
    enemy.skillDecisionTimer = Math.max(0, enemy.skillDecisionTimer - deltaTime);
    if (enemy.skillDecisionTimer > 0 || !this.player.alive) { return; }
    var ready = enemy.boss_skills.filter(function (skill) {
      return skill !== "leap" && enemy.skill_states[skill].state === "ready";
    });
    if (!ready.length) { enemy.skillDecisionTimer = 0.5; return; }
    var selected = ready[enemy.skillCursor % ready.length];
    enemy.skillCursor += 1;
    self.startBossSkill(enemy, selected);
  };

  Game.prototype.startBossSkill = function (enemy, skill) {
    var state = enemy.skill_states[skill];
    if (!enemy.alive || !state || state.state !== "ready" || enemy.active_skill ||
        (enemy.isBossClone && skill === "clone")) { return false; }
    enemy.active_skill = skill;
    state.state = "casting";
    state.phase = "charge";
    if (skill === "gatling") { state.timer = this.getBossSkillConfig("gatling").charge; }
    if (skill === "bomb" || skill === "mortar") { state.timer = this.getBossSkillConfig(skill).charge; }
    if (skill === "leap") {
      state.phase = "effect";
      state.timer = this.getBossSkillConfig("leap").duration;
      state.elapsed = 0;
      state.startX = enemy.x;
      state.startY = enemy.y;
      var target = this.findBossLanding(enemy, this.getBossSkillConfig("leap"), enemy.bossLeapIntent, enemy.bossLeapDodgeAngle);
      state.targetX = target.x;
      state.targetY = target.y;
    }
    if (skill === "laser") {
      state.timer = this.getBossSkillConfig("laser").charge;
      state.aimAngle = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
    }
    if (skill === "clone") {
      state.phase = "effect";
      state.timer = this.getBossSkillConfig("clone").duration;
      this.spawnBossClone(enemy);
    }
    return true;
  };

  Game.prototype.updateActiveBossSkill = function (enemy, deltaTime) {
    var skill = enemy.active_skill;
    var state = enemy.skill_states[skill];
    state.timer -= deltaTime;
    if (skill === "laser" && state.phase === "charge" && this.player.alive) {
      state.aimAngle = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
      enemy.turretAngle = state.aimAngle;
    }
    if (skill === "leap" && state.phase === "effect") {
      state.elapsed += deltaTime;
      var progress = Math.min(1, state.elapsed / this.getBossSkillConfig("leap").duration);
      var arc = Math.sin(progress * Math.PI);
      enemy.x = state.startX + (state.targetX - state.startX) * progress;
      enemy.y = state.startY + (state.targetY - state.startY) * progress;
      enemy.leapHeight = arc * 34;
    }
    if (state.timer > 0) { return; }
    if (skill === "gatling" && state.phase === "charge") {
      state.phase = "effect"; state.timer = this.getBossSkillConfig("gatling").duration; return;
    }
    if ((skill === "bomb" || skill === "mortar") && state.phase === "charge") {
      state.phase = "effect"; state.timer = this.getBossSkillConfig(skill).duration; return;
    }
    if (skill === "laser" && state.phase === "charge") {
      state.phase = "fire_delay"; state.timer = this.getBossSkillConfig("laser").fireDelay; return;
    }
    if (skill === "laser" && state.phase === "fire_delay") { this.fireBossLaser(enemy, state.aimAngle); }
    if (skill === "leap") { enemy.x = state.targetX; enemy.y = state.targetY; enemy.leapHeight = 0; }
    this.finishBossSkill(enemy, skill);
  };

  Game.prototype.finishBossSkill = function (enemy, skill) {
    var config = skill === "leap" || skill === "clone" || skill === "bomb" || skill === "mortar" || skill === "gatling" || skill === "laser" ?
      this.getBossSkillConfig(skill) : Config.bossTank[skill];
    var state = enemy.skill_states[skill];
    state.state = "cooldown";
    state.phase = "cooldown";
    state.timer = config.cooldown;
    enemy.active_skill = null;
    enemy.skillDecisionTimer = 0.75;
    if (skill === "leap") { enemy.bossLeapIntent = "chase"; }
  };

  Game.prototype.isBossMovementLocked = function (enemy) {
    if (enemy.bossState === "charging_prepare" || enemy.bossState === "charging") { return true; }
    if (!enemy.active_skill) { return false; }
    var state = enemy.skill_states[enemy.active_skill];
    return enemy.active_skill === "leap" || enemy.active_skill === "laser" ||
      ((enemy.active_skill === "gatling" || enemy.active_skill === "bomb" || enemy.active_skill === "mortar") && state.phase === "charge");
  };

  Game.prototype.findBossLanding = function (enemy, config, intent, dodgeAngle) {
    var anchorX = enemy.x;
    var anchorY = enemy.y;
    var minimumDistance = intent === "pursuit" ? Math.max(config.minimumDistance, config.maximumDistance * 0.75) :
      config.minimumDistance;
    var maximumDistance = config.maximumDistance;
    var preferredAngle = intent === "dodge" && typeof dodgeAngle === "number" ? dodgeAngle + Math.PI :
      Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
    for (var attempt = 0; attempt < 40; attempt += 1) {
      var angle = intent !== "reposition" && attempt < 8 ? preferredAngle + (attempt - 3.5) * 0.22 : Math.random() * Math.PI * 2;
      var distance = minimumDistance + Math.random() * (maximumDistance - minimumDistance);
      var x = Math.max(enemy.radius, Math.min(Config.worldWidth - enemy.radius, anchorX + Math.cos(angle) * distance));
      var y = Math.max(enemy.radius, Math.min(Config.worldHeight - enemy.radius, anchorY + Math.sin(angle) * distance));
      if (!TankGame.Map.circleCollides(this.worldMap, { x: x, y: y, radius: enemy.radius }) &&
          !TankGame.Collision.tankCollidesWithWreck({ x: x, y: y, radius: enemy.radius }, this.enemies)) {
        return { x: x, y: y };
      }
    }
    return { x: enemy.x, y: enemy.y };
  };

  Game.prototype.spawnBossClone = function (enemy) {
    var target = this.findBossLanding(enemy, Config.bossTank.clone);
    var clone = TankGame.Entities.createTank(target.x, target.y, "enemy");
    var points = [];
    for (var pointIndex = 0; pointIndex < 14; pointIndex += 1) {
      var pointProgress = pointIndex / 13;
      points.push({
        x: enemy.x + (target.x - enemy.x) * pointProgress,
        y: enemy.y + (target.y - enemy.y) * pointProgress,
        progress: pointProgress
      });
    }
    this.bossCloneTrails.push({
      x1: enemy.x,
      y1: enemy.y,
      x2: target.x,
      y2: target.y,
      points: points,
      life: 0.6,
      maxLife: 0.6,
      startColor: "#ffd700",
      endColor: "#c77dff"
    });
    var cloneSkills = enemy.boss_skills.filter(function (skill) { return skill !== "clone"; });
    clone.isBossClone = true;
    clone.isShadow = true;
    clone.health = 1;
    clone.maxHealth = 1;
    var cloneDamage = Math.max(1, Math.round(enemy.bulletDamage * 0.5));
    clone.bulletDamage = cloneDamage;
    clone.bodyAngle = enemy.bodyAngle;
    clone.turretAngle = Math.atan2(this.player.y - clone.y, this.player.x - clone.x);
    clone.cloneLifetime = this.getBossSkillConfig("clone").duration;
    clone.bossOwner = enemy;
    clone.mode = enemy.mode;
    TankGame.AI.initialize(clone, this.enemies.length, enemy.mode);
    clone.boss_skills = cloneSkills;
    clone.skill_states = {};
    cloneSkills.forEach(function (skill) {
      clone.skill_states[skill] = { state: "ready", timer: 0, phase: "ready" };
    });
    clone.active_skill = null;
    this.makeBossEnemy(clone);
    clone.visualScale = 1;
    clone.radius = 23;
    clone.health = 1;
    clone.maxHealth = 1;
    clone.bulletDamage = cloneDamage;
    clone.bossShieldCharges = 0;
    this.enemies.push(clone);
    TankGame.Effects.burst(clone.x, clone.y, "#c77dff", 22, 165);
  };

  Game.prototype.fireBossLaser = function (enemy, angle) {
    var length = Math.hypot(Config.worldWidth, Config.worldHeight);
    var endX = enemy.x + Math.cos(angle) * length;
    var endY = enemy.y + Math.sin(angle) * length;
    this.bossLasers.push({ x1: enemy.x, y1: enemy.y, x2: endX, y2: endY, life: 0.24, maxLife: 0.24, sourceEnemy: enemy });
    if (this.player.alive && this.player.invulnerable <= 0 &&
        TankGame.Collision.segmentIntersectsCircle(enemy.x, enemy.y, endX, endY, this.player, 10)) {
      this.damagePlayerFromSpecial(
        Math.max(1, Math.round(enemy.bulletDamage * this.getBossSkillConfig("laser").damageMultiplier)), enemy.x, enemy.y
      );
    }
    TankGame.Effects.burst(enemy.x, enemy.y, "#ffd700", 28, 230);
    this.shake = Math.max(this.shake, 11);
  };

  Game.prototype.updateBossCloneTrails = function (deltaTime) {
    this.bossCloneTrails.forEach(function (trail) { trail.life -= deltaTime; });
    this.bossCloneTrails = this.bossCloneTrails.filter(function (trail) { return trail.life > 0; });
  };

  Game.prototype.detonateBossBomb = function (bullet) {
    if (bullet.bossBombDetonated) { return false; }
    bullet.bossBombDetonated = true;
    var skill = bullet.mortar ? "mortar" : "bomb";
    var radius = bullet.explosionRadius || this.getBossSkillConfig(skill).radius;
    var dx = this.player.x - bullet.x;
    var dy = this.player.y - bullet.y;
    if (this.player.alive && dx * dx + dy * dy <= Math.pow(radius + this.player.radius, 2)) {
      this.damagePlayerFromSpecial(bullet.damage, bullet.x, bullet.y);
    }
    var particleScale = (bullet.fixedTurretMortar || bullet.turretWeapon === "bomb" || (bullet.bossBomb && !bullet.mortar)) ? 1.75 : 1;
    TankGame.Effects.burst(bullet.x, bullet.y, "#ffb000", Math.round(72 * particleScale), 300);
    TankGame.Effects.burst(bullet.x, bullet.y, "#ff5b24", Math.round(36 * particleScale), 220);
    TankGame.Effects.burst(bullet.x, bullet.y, "#ffe66d", Math.round(24 * particleScale), 370);
    TankGame.Effects.ring(bullet.x, bullet.y, "#ffd9a0", 18 * particleScale);
    TankGame.Effects.debris(bullet.x, bullet.y, Math.round(8 * particleScale), particleScale);
    this.shake = Math.max(this.shake, 9);
    return true;
  };

  Game.prototype.isBossBattleActive = function () {
    return Boolean(this.worldMap && this.worldMap.bossArena && this.findLevelBoss());
  };

  Game.prototype.createBossEmbers = function () {
    var arena = this.worldMap.bossArena;
    return Array.from({ length: 44 }, function () {
      return {
        x: arena.centerX + (Math.random() - 0.5) * 980,
        y: arena.centerY + (Math.random() - 0.5) * 720,
        life: 0.8 + Math.random() * 2.6,
        maxLife: 3.4,
        speed: 8 + Math.random() * 24,
        size: 1.5 + Math.random() * 2.8,
        phase: Math.random() * Math.PI * 2
      };
    });
  };

  Game.prototype.createBossWarParticles = function () {
    var width = Config.viewportWidth || this.canvas.width;
    var height = Config.viewportHeight || this.canvas.height;
    var columns = 8;
    var rows = 7;
    var shades = ["#696969", "#808080", "#989898", "#b0b0b0", "#5b5b5b", "#c4c4c4"];
    return Array.from({ length: columns * rows }, function (_, index) {
      var column = index % columns;
      var row = Math.floor(index / columns);
      var edgeX = column === 0 ? 0 : (column === columns - 1 ? width : column * width / (columns - 1));
      var edgeY = row === 0 ? 0 : (row === rows - 1 ? height : row * height / (rows - 1));
      var jitterX = column === 0 || column === columns - 1 ? 0 : (Math.random() - 0.5) * 90;
      var jitterY = row === 0 || row === rows - 1 ? 0 : (Math.random() - 0.5) * 70;
      var angle = Math.PI / 4 + (Math.random() - 0.5) * 0.32;
      var speed = 72 + Math.random() * 142;
      return {
        x: edgeX + jitterX,
        y: edgeY + jitterY,
        vx: -Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        angle: angle,
        size: 1.4 + Math.random() * 3.8,
        length: 12 + Math.random() * 30,
        alpha: 0.18 + Math.random() * 0.4,
        shade: shades[Math.floor(Math.random() * shades.length)],
        wobble: Math.random() * Math.PI * 2,
        phase: Math.random() * Math.PI * 2
      };
    });
  };

  Game.prototype.updateBossWarParticles = function (deltaTime) {
    var width = Config.viewportWidth || this.canvas.width;
    var height = Config.viewportHeight || this.canvas.height;
    if (this.state === Config.states.CINEMATIC || this.state === Config.states.COUNTDOWN) { return; }
    if (this.bossWarParticleDelay > 0) {
      this.bossWarParticleDelay = Math.max(0, this.bossWarParticleDelay - deltaTime);
      return;
    }
    this.bossWarParticleFade = Math.min(1, this.bossWarParticleFade + deltaTime / 1.2);
    this.bossWarParticles.forEach(function (particle) {
      particle.x += particle.vx * deltaTime;
      particle.y += particle.vy * deltaTime;
      particle.x += Math.sin(this.elapsed * 2.4 + particle.phase) * 3 * deltaTime;
      particle.y += Math.cos(this.elapsed * 1.8 + particle.wobble) * 2 * deltaTime;
      // Wrap each axis independently. Keeping the other coordinate prevents
      // the diagonal stream from collapsing toward a shared reset corner.
      if (particle.x < -particle.length - 12) { particle.x = width + particle.length; }
      if (particle.x > width + particle.length + 12) { particle.x = -particle.length; }
      if (particle.y < -particle.length - 12) { particle.y = height + particle.length; }
      if (particle.y > height + particle.length + 12) { particle.y = -particle.length; }
    }, this);
  };

  Game.prototype.updateBossBattleEffects = function (deltaTime) {
    var self = this;
    if (!this.isBossBattleActive()) {
      this.bossMeteors = [];
      this.bossFirePits = [];
      return;
    }
    var boss = this.findLevelBoss();
    this.updateBossWarParticles(deltaTime);
    this.bossFirePits.forEach(function (pit) { pit.life -= deltaTime; });
    this.bossFirePits = this.bossFirePits.filter(function (pit) { return pit.life > 0; });
    this.bossEmbers.forEach(function (ember) {
      ember.life -= deltaTime;
      ember.y -= ember.speed * deltaTime;
      ember.x += Math.sin(self.elapsed * 3 + ember.phase) * 5 * deltaTime;
      if (ember.life <= 0) {
        ember.x = self.player.x + (Math.random() - 0.5) * 980;
        ember.y = self.player.y + 360 + Math.random() * 360;
        ember.life = 0.8 + Math.random() * 2.6;
      }
    });
    this.bossMeteors.forEach(function (meteor) {
      meteor.timer -= deltaTime;
      meteor.progress = Math.min(1, 1 - meteor.timer / meteor.duration);
      meteor.x = meteor.startX + (meteor.targetX - meteor.startX) * meteor.progress;
      meteor.y = meteor.startY + (meteor.targetY - meteor.startY) * meteor.progress;
      meteor.rotation += meteor.spin * deltaTime;
      if (meteor.timer <= 0) {
        self.impactBossMeteor(meteor);
        meteor.alive = false;
      }
    });
    this.bossMeteors = this.bossMeteors.filter(function (meteor) { return meteor.alive; });
    this.bossMeteorTimer -= deltaTime;
    if (this.bossMeteorTimer <= 0) {
      var meteorConfig = Config.bossMeteor;
      this.spawnBossMeteors(meteorConfig.minimumCount + Math.floor(Math.random() *
        (meteorConfig.maximumCount - meteorConfig.minimumCount + 1)));
      this.bossMeteorTimer = meteorConfig.minimumInterval +
        Math.random() * (meteorConfig.maximumInterval - meteorConfig.minimumInterval);
    }
    if (boss && !boss.alive) { this.bossMeteors = []; }
  };

  Game.prototype.spawnBossMeteors = function (count, targets) {
    if (!this.isBossBattleActive()) { return []; }
    var created = [];
    var targetList = targets || [];
    var meteorConfig = Config.bossMeteor;
    for (var index = 0; index < count; index += 1) {
      var target = targetList[index] || {
        x: meteorConfig.radius + Math.random() * (Config.worldWidth - meteorConfig.radius * 2),
        y: meteorConfig.radius + Math.random() * (Config.worldHeight - meteorConfig.radius * 2)
      };
      var flightAngle = Math.random() < 0.5 ? Math.PI / 4 : Math.PI * 3 / 4;
      var entryDistance = 900 + Math.random() * 280;
      var startX = target.x - Math.cos(flightAngle) * entryDistance;
      var startY = target.y - Math.sin(flightAngle) * entryDistance;
      var meteor = {
        x: startX,
        y: startY,
        startX: startX,
        startY: startY,
        targetX: target.x,
        targetY: target.y,
        timer: meteorConfig.duration,
        duration: meteorConfig.duration,
        progress: 0,
        radius: meteorConfig.radius,
        damage: meteorConfig.damage,
        flightAngle: flightAngle,
        rotation: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 8,
        alive: true
      };
      this.bossMeteors.push(meteor);
      created.push(meteor);
    }
    return created;
  };

  Game.prototype.impactBossMeteor = function (meteor) {
    var self = this;
    var impact = { x: meteor.targetX, y: meteor.targetY, radius: meteor.radius };
    var obstacles = TankGame.Map.queryObstacles(this.worldMap,
      impact.x - impact.radius, impact.y - impact.radius,
      impact.x + impact.radius, impact.y + impact.radius).slice();
    obstacles.forEach(function (obstacle) {
      if (obstacle.row === 0 || obstacle.row === TankGame.Map.rows - 1 ||
          obstacle.column === 0 || obstacle.column === TankGame.Map.columns - 1) { return; }
      if (!TankGame.Collision.circleIntersectsRectangle(impact, obstacle)) { return; }
      if (["#", "B", "I"].indexOf(obstacle.kind) !== -1) {
        TankGame.Effects.wallBreak(obstacle.x + obstacle.width / 2, obstacle.y + obstacle.height / 2, obstacle.kind, 1.1);
        TankGame.Map.removeObstacle(self.worldMap, obstacle);
      }
    });
    if (this.fieldCrystals) {
      this.fieldCrystals = this.fieldCrystals.filter(function (crystal) {
        return Math.hypot(crystal.x - impact.x, crystal.y - impact.y) > impact.radius;
      });
    }
    if (this.player.alive && Math.hypot(this.player.x - impact.x, this.player.y - impact.y) <= impact.radius + this.player.radius) {
      this.damagePlayerFromSpecial(meteor.damage, impact.x, impact.y);
    }
    TankGame.Effects.burst(impact.x, impact.y, "#ffb000", 100, 340);
    TankGame.Effects.burst(impact.x, impact.y, "#ff5b24", 70, 250);
    TankGame.Effects.burst(impact.x, impact.y, "#ffe66d", 44, 420);
    this.bossFirePits.push({ x: impact.x, y: impact.y, radius: impact.radius, life: 12, maxLife: 12, seed: Math.random() * 100000 });
    // 火坑最多同时保留 18 个：再多既看不清，也会把每帧的火焰绘制预算吃光。
    if (this.bossFirePits.length > 18) {
      this.bossFirePits.splice(0, this.bossFirePits.length - 18);
    }
    TankGame.Effects.burst(impact.x, impact.y - 10, "#655344", 34, 110);
    this.shake = Math.max(this.shake, 14);
  };

  Game.prototype.drawBossBattleEffects = function (context) {
    if (!this.isBossBattleActive()) { return; }
    var battlefield = TankGame.Battlefield;
    this.bossEmbers.forEach(function (ember) {
      var alpha = Math.max(0, Math.min(1, ember.life / ember.maxLife));
      if (battlefield && battlefield.drawGlow) {
        battlefield.drawGlow(context, ember.x, ember.y, ember.size * 4.6, "orange", alpha * 0.52);
        context.save();
        context.globalAlpha = alpha;
        context.fillStyle = ember.size > 3 ? "#ff7a45" : "#ffd166";
        context.beginPath();
        context.arc(ember.x, ember.y, ember.size, 0, Math.PI * 2);
        context.fill();
        context.restore();
        return;
      }
      context.save();
      context.globalAlpha = alpha;
      context.fillStyle = ember.size > 3 ? "#ff7a45" : "#ffd166";
      context.beginPath();
      context.arc(ember.x, ember.y, ember.size, 0, Math.PI * 2);
      context.fill();
      context.restore();
    });
    this.bossMeteors.forEach(function (meteor) {
      var scale = 0.75 + meteor.progress * 0.55;
      var trailLength = 70 + meteor.progress * 70;
      context.save();
      context.translate(meteor.x, meteor.y);
      context.rotate(meteor.flightAngle);
      // 用两层半透明描边模拟辉光，替代每颗流星两次 shadowBlur。
      context.globalAlpha = 0.16;
      context.strokeStyle = "#ff5b24";
      context.lineWidth = 24 * scale;
      context.beginPath();
      context.moveTo(-trailLength, 12);
      context.lineTo(-18, 4);
      context.stroke();
      context.globalAlpha = 0.6;
      context.strokeStyle = "#ff5b24";
      context.lineWidth = 13 * scale;
      context.beginPath();
      context.moveTo(-trailLength, 12);
      context.lineTo(-18, 4);
      context.stroke();
      context.strokeStyle = "#ffd166";
      context.lineWidth = 6 * scale;
      context.beginPath();
      context.moveTo(-trailLength + 8, 12);
      context.lineTo(-15, 3);
      context.stroke();
      context.globalAlpha = 1;
      context.rotate(meteor.rotation);
      if (battlefield && battlefield.drawGlow) {
        battlefield.drawGlow(context, 0, 0, 30 * scale, "orange", 0.34);
      }
      context.fillStyle = "#403b39";
      context.beginPath();
      context.moveTo(-19 * scale, -10 * scale);
      context.lineTo(-7 * scale, -20 * scale);
      context.lineTo(10 * scale, -15 * scale);
      context.lineTo(19 * scale, -2 * scale);
      context.lineTo(12 * scale, 15 * scale);
      context.lineTo(-5 * scale, 20 * scale);
      context.lineTo(-19 * scale, 10 * scale);
      context.closePath();
      context.fill();
      context.fillStyle = "#7d6b5b";
      context.beginPath();
      context.moveTo(-11 * scale, -8 * scale);
      context.lineTo(-3 * scale, -14 * scale);
      context.lineTo(6 * scale, -10 * scale);
      context.lineTo(10 * scale, -2 * scale);
      context.lineTo(1 * scale, 3 * scale);
      context.lineTo(-9 * scale, 1 * scale);
      context.closePath();
      context.fill();
      context.fillStyle = "#241f1e";
      context.beginPath();
      context.arc(8 * scale, 7 * scale, 4 * scale, 0, Math.PI * 2);
      context.arc(-8 * scale, -4 * scale, 3 * scale, 0, Math.PI * 2);
      context.fill();
      context.restore();
    });
  };

  Game.prototype.drawBossFirePits = function (context) {
    if (!this.isBossBattleActive() || !this.bossFirePits.length) { return; }
    var battlefield = TankGame.Battlefield;
    var bounds = this.getCameraBounds(160);
    this.bossFirePits.forEach(function (pit) {
      if (pit.x + pit.radius < bounds.left || pit.x - pit.radius > bounds.right ||
          pit.y + pit.radius < bounds.top || pit.y - pit.radius > bounds.bottom) {
        return;
      }
      var fade = Math.max(0, Math.min(1, pit.life / 1.2));
      var pulse = 0.94 + Math.sin(this.elapsed * 7 + pit.seed) * 0.06;
      context.save();
      context.globalAlpha = 0.42 * fade;
      context.fillStyle = "#4a211b";
      context.beginPath();
      context.arc(pit.x, pit.y, pit.radius * pulse, 0, Math.PI * 2);
      context.fill();
      context.restore();
      if (battlefield && battlefield.drawCachedFire) {
        battlefield.drawCachedFire(context, pit.x, pit.y + pit.radius * 0.1, {
          size: pit.radius * 1.5,
          alpha: 0.9 * fade,
          seed: pit.seed,
          time: this.elapsed
        });
        battlefield.drawCachedFire(context, pit.x + pit.radius * 0.36, pit.y, {
          size: pit.radius * 0.9,
          alpha: 0.72 * fade,
          seed: pit.seed + 5.7,
          time: this.elapsed + 0.17
        });
        return;
      }
      for (var index = 0; index < 10; index += 1) {
        var angle = index * 0.57 + pit.seed;
        var distance = pit.radius * (0.18 + (index % 5) * 0.14);
        var x = pit.x + Math.cos(angle) * distance;
        var y = pit.y + Math.sin(angle) * distance;
        var height = 12 + (index % 4) * 5 + Math.sin(this.elapsed * 10 + index) * 3;
        context.save();
        context.globalAlpha = (0.5 + (index % 3) * 0.1) * fade;
        context.fillStyle = index % 2 ? "#ff8c24" : "#ffd166";
        context.beginPath();
        context.moveTo(x, y + 8);
        context.quadraticCurveTo(x - 7, y - height * 0.12, x - 1, y - height);
        context.quadraticCurveTo(x + 7, y - height * 0.35, x, y + 8);
        context.fill();
        context.restore();
      }
    }, this);
  };

  Game.prototype.drawBossWarParticles = function (context) {
    if (!this.isBossBattleActive() || this.bossWarParticleDelay > 0 || this.state === Config.states.CINEMATIC || this.state === Config.states.COUNTDOWN) { return; }
    var fade = this.bossWarParticleFade * this.bossWarParticleFade * (3 - 2 * this.bossWarParticleFade);
    var battlefield = TankGame.Battlefield;
    this.bossWarParticles.forEach(function (particle) {
      if (battlefield && battlefield.drawStreak) {
        battlefield.drawStreak(context, particle.x, particle.y, particle.length, particle.size,
          particle.shade, particle.alpha * fade, particle.angle);
        return;
      }
      context.save();
      context.globalAlpha = particle.alpha * fade;
      context.translate(particle.x, particle.y);
      context.rotate(particle.angle);
      context.strokeStyle = particle.shade;
      context.lineWidth = particle.size;
      context.lineCap = "round";
      context.beginPath();
      context.moveTo(-particle.length * 0.5, 0);
      context.lineTo(particle.length * 0.5, 0);
      context.stroke();
      context.restore();
    });
  };

  Game.prototype.drawBossLasers = function (context) {
    this.bossLasers.forEach(function (laser) {
      var alpha = Math.max(0, laser.life / laser.maxLife);
      context.save();
      context.globalAlpha = alpha;
      context.strokeStyle = "#fff5b8";
      context.lineWidth = 15;
      context.shadowColor = "#ff2d20";
      context.shadowBlur = 28;
      context.beginPath();
      context.moveTo(laser.x1, laser.y1);
      context.lineTo(laser.x2, laser.y2);
      context.stroke();
      context.strokeStyle = "#ffffff";
      context.lineWidth = 4;
      context.stroke();
      context.restore();
    });
  };

  Game.prototype.drawBossCloneTrails = function (context) {
    this.bossCloneTrails.forEach(function (trail) {
      var alpha = Math.max(0, trail.life / trail.maxLife);
      trail.points.forEach(function (point, index) {
        var progress = point.progress;
        var red = Math.round(255 + (199 - 255) * progress);
        var green = Math.round(215 + (125 - 215) * progress);
        var blue = Math.round(0 + (255 - 0) * progress);
        context.save();
        context.globalAlpha = alpha * (0.18 + (1 - Math.abs(progress - 0.5) * 1.4) * 0.42);
        context.fillStyle = "rgb(" + red + "," + green + "," + blue + ")";
        context.shadowColor = context.fillStyle;
        context.shadowBlur = 18;
        context.beginPath();
        context.arc(point.x, point.y, 9 + Math.sin(this.elapsed * 18 + index) * 2, 0, Math.PI * 2);
        context.fill();
        context.restore();
      }, this);
      context.save();
      context.globalAlpha = alpha * 0.32;
      context.lineWidth = 12;
      var gradient = context.createLinearGradient(trail.x1, trail.y1, trail.x2, trail.y2);
      gradient.addColorStop(0, trail.startColor);
      gradient.addColorStop(1, trail.endColor);
      context.strokeStyle = gradient;
      context.shadowColor = trail.endColor;
      context.shadowBlur = 22;
      context.beginPath();
      context.moveTo(trail.x1, trail.y1);
      context.lineTo(trail.x2, trail.y2);
      context.stroke();
      context.restore();
    }, this);
  };

}());
