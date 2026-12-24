// 《无尽重装》BOSS：新底盘、两层护盾、66%/33% 阶段、五选三技能池。
// 加载顺序：必须在 game.js 之后，main.js 之前。
(function () {
  "use strict";

  var TankGame = window.TankGame = window.TankGame || {};
  var Config = TankGame.Config;
  var Rework = TankGame.ReworkConfig || (typeof require === "function" ? require("./rework-config.js") : null);
  var Rules = TankGame.ReworkRules || (typeof require === "function" ? require("./rework-rules.js") : null);
  var Game = TankGame.Game;
  var bossConfig = Rework.bossTank;

  function normalizeAngle(angle) {
    while (angle > Math.PI) { angle -= Math.PI * 2; }
    while (angle < -Math.PI) { angle += Math.PI * 2; }
    return angle;
  }

  Game.prototype.getBossSkillLevel = function () {
    if (this.selectedMode === "brave") { return this.braveLevel; }
    return this.selectedMode === "endless" || this.selectedMode === "blast" ? Rules.getEndlessLayer(this.endlessLevel) : 1;
  };

  Game.prototype.getBossSkillConfig = function (skill) {
    if (bossConfig.skills[skill]) { return bossConfig.skills[skill]; }
    var variants = Rework.environmentVariants || {};
    var environmentIds = Object.keys(variants);
    for (var index = 0; index < environmentIds.length; index += 1) {
      var boss = variants[environmentIds[index]].boss;
      if (boss && boss.activeSkill && boss.activeSkill.id === skill) { return boss.activeSkill; }
    }
    return null;
  };

  Game.prototype.getBossSkillPool = function () {
    return bossConfig.skillPool.slice();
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
    this.cinematicBackdrop = null;
    this.cinematicBackdropMap = null;
    this.input.reset();
    this.setState(Config.states.PLAYING);
    this.updateCamera(0, true);
    TankGame.Audio.play("go");
  };

  Game.prototype.makeBossEnemy = function (enemy) {
    if (enemy.baseHealth === undefined) { enemy.baseHealth = enemy.health; }
    if (enemy.baseDamage === undefined) { enemy.baseDamage = enemy.bulletDamage; }
    var stats = Rules.getBossStats(enemy.baseHealth, enemy.baseDamage);
    enemy.isBoss = true;
    enemy.visualScale = bossConfig.scale;
    enemy.radius = bossConfig.collisionRadius;
    enemy.health = stats.health;
    enemy.maxHealth = stats.health;
    enemy.bulletDamage = stats.damage;
    enemy.bossShieldCharges = stats.shieldCharges;
    enemy.bossPhase = 1;
    enemy.bossSkillLevel = this.getBossSkillLevel();
    enemy.boss_skill_level = enemy.bossSkillLevel;
    enemy.phaseTwoTriggered = false;
    enemy.phaseThreeTriggered = false;
    enemy.overloaded = false;
    enemy.bossBaseSpeed = enemy.mode.enemySpeed * bossConfig.moveSpeedMultiplier;
    enemy.mode.enemySpeed = enemy.bossBaseSpeed;
    enemy.bossBulletSpeedMultiplier = 1;
    enemy.active_skill = null;
    enemy.specialMovementLocked = false;
    enemy.winterFrozen = false;
    enemy.stunTimer = 0;
    enemy.skillCursor = 0;
    enemy.skillDecisionTimer = bossConfig.skillDecisionDelay;
    if (!Array.isArray(enemy.boss_skills) || enemy.boss_skills.length !== bossConfig.skillCount) {
      var pool = this.getBossSkillPool();
      for (var i = pool.length - 1; i > 0; i -= 1) {
        var swapIndex = Math.floor(Math.random() * (i + 1));
        var swap = pool[i]; pool[i] = pool[swapIndex]; pool[swapIndex] = swap;
      }
      enemy.boss_skills = pool.slice(0, bossConfig.skillCount);
    }
    enemy.skill_states = {};
    enemy.boss_skills.forEach(function (skill) {
      enemy.skill_states[skill] = { state: "ready", timer: 0, phase: "ready" };
    });
  };

  Game.prototype.updateBossPhase = function (enemy) {
    if (!enemy || !enemy.isBoss || !enemy.alive) { return; }
    var ratio = enemy.maxHealth > 0 ? enemy.health / enemy.maxHealth : 0;
    var phase = Rules.getBossPhase(ratio);
    if (phase >= 2 && !enemy.phaseTwoTriggered) {
      enemy.phaseTwoTriggered = true;
      enemy.bossShieldCharges = (enemy.bossShieldCharges || 0) + bossConfig.phaseTwoShieldGain;
      TankGame.Effects.burst(enemy.x, enemy.y, "#ffd166", 32, 210);
      if (this.fieldPopupMessage) { this.fieldPopupMessage("装甲展开 · 护盾 +" + bossConfig.phaseTwoShieldGain); }
    }
    if (phase >= 3 && !enemy.phaseThreeTriggered) {
      enemy.phaseThreeTriggered = true;
      enemy.overloaded = true;
      enemy.mode.enemySpeed = enemy.bossBaseSpeed * bossConfig.overloadMoveSpeedMultiplier;
      enemy.bossBulletSpeedMultiplier = bossConfig.overloadBulletSpeedMultiplier;
      TankGame.Effects.burst(enemy.x, enemy.y, "#ff5b4f", 36, 250);
      if (this.fieldPopupMessage) { this.fieldPopupMessage("超载 · 技能冷却与移速提升"); }
    }
    enemy.bossPhase = phase;
  };

  Game.prototype.fireBossMainGun = function (enemy) {
    var gun = bossConfig.mainGun;
    var muzzleDistance = TankGame.Entities.getMuzzleDistance(enemy);
    var x = enemy.x + Math.cos(enemy.turretAngle) * muzzleDistance;
    var y = enemy.y + Math.sin(enemy.turretAngle) * muzzleDistance;
    for (var index = 0; index < gun.bulletCount; index += 1) {
      var offset = (index - (gun.bulletCount - 1) / 2) * gun.halfSpreadRadians;
      var bullet = TankGame.Entities.createBullet(x, y, enemy.turretAngle + offset, "enemy");
      bullet.damage = enemy.bulletDamage * gun.damageMultiplier;
      bullet.speed = gun.speed * (enemy.bossBulletSpeedMultiplier || 1);
      bullet.sourceEnemy = enemy;
      bullet.bossMainGun = true;
      bullet.lifetime = Math.max(0.5, (enemy.mode && enemy.mode.attackRange || 700) / bullet.speed);
      this.bullets.push(bullet);
    }
    this.muzzleFlashes.push({ x: x, y: y, life: 0.12, color: "#ffd166" });
    TankGame.Effects.muzzle(x, y, enemy.turretAngle, "#ffd166", 1);
    TankGame.Audio.play("enemyShoot");
  };

  Game.prototype.spawnBossVolley = function (enemy, state, skill) {
    var distance = enemy.radius + Config.bulletRadius + 4;
    for (var index = 0; index < skill.bulletsPerWave; index += 1) {
      var ratio = skill.bulletsPerWave > 1 ? index / (skill.bulletsPerWave - 1) * 2 - 1 : 0;
      var angle = state.aimAngle + ratio * skill.halfSpreadRadians;
      var bullet = TankGame.Entities.createBullet(
        enemy.x + Math.cos(angle) * distance,
        enemy.y + Math.sin(angle) * distance,
        angle,
        "enemy"
      );
      bullet.damage = Math.max(1, Math.round(enemy.bulletDamage * skill.damageMultiplier));
      bullet.speed = skill.speed;
      bullet.sourceEnemy = enemy;
      bullet.bossVolley = true;
      bullet.lifetime = Math.max(0.5, enemy.mode.attackRange / bullet.speed);
      this.bullets.push(bullet);
    }
    TankGame.Effects.burst(enemy.x, enemy.y, "#ffb347", 14, 150);
  };

  Game.prototype.scheduleBossBombardShell = function (enemy, state, skill) {
    var target;
    if (state.shellsSpawned === 0) {
      target = { x: state.centerX, y: state.centerY };
    } else {
      var angle = Math.random() * Math.PI * 2;
      var distance = skill.scatterRadius * (0.45 + Math.random() * 0.55);
      target = {
        x: state.centerX + Math.cos(angle) * distance,
        y: state.centerY + Math.sin(angle) * distance
      };
    }
    var flightTime = Math.hypot(target.x - enemy.x, target.y - enemy.y) / skill.projectileSpeed;
    var delay = state.shellsSpawned * (skill.barrageWindow / skill.shellCount);
    this.bossMeteors.push({
      x: target.x,
      y: target.y,
      radius: skill.explosionRadius,
      timer: delay + flightTime,
      flightTime: flightTime,
      delay: delay,
      damage: Math.max(1, Math.round(enemy.bulletDamage * skill.damageMultiplier)),
      sourceEnemy: enemy,
      kind: "bombard",
      alive: true
    });
  };

  Game.prototype.impactBossMeteor = function (meteor) {
    if (!meteor || !meteor.alive) { return; }
    meteor.alive = false;
    if (this.player.alive && Math.hypot(this.player.x - meteor.x, this.player.y - meteor.y) <= meteor.radius + this.player.radius) {
      this.damagePlayerFromSpecial(meteor.damage, meteor.x, meteor.y);
    }
    TankGame.Effects.burst(meteor.x, meteor.y, "#ffb000", 42, 260);
    TankGame.Effects.burst(meteor.x, meteor.y, "#ff5b24", 24, 210);
    this.shake = Math.max(this.shake, 8);
  };

  Game.prototype.getBossLaserLength = function (enemy, angle, maxLength) {
    var endX = enemy.x + Math.cos(angle) * maxLength;
    var endY = enemy.y + Math.sin(angle) * maxLength;
    var obstacles = this.worldMap && this.worldMap.obstacles ? this.worldMap.obstacles : [];
    var blocked = function (length) {
      var x = enemy.x + Math.cos(angle) * length;
      var y = enemy.y + Math.sin(angle) * length;
      return obstacles.some(function (obstacle) {
        if (["#", "B", "I"].indexOf(obstacle.kind) === -1) { return false; }
        return TankGame.Collision.segmentIntersectsRectangle(enemy.x, enemy.y, x, y, obstacle, 0);
      });
    };
    if (!blocked(maxLength)) { return maxLength; }
    var low = 0;
    var high = maxLength;
    for (var step = 0; step < 16; step += 1) {
      var middle = (low + high) / 2;
      if (blocked(middle)) { high = middle; } else { low = middle; }
    }
    return Math.max(0, low);
  };

  Game.prototype.startBossLaser = function (enemy, state, skill) {
    state.phase = "effect";
    state.timer = skill.duration;
    state.beamLength = this.getBossLaserLength(enemy, state.aimAngle, skill.length);
    state.hitApplied = false;
    this.bossLasers.push({
      sourceEnemy: enemy,
      x: enemy.x,
      y: enemy.y,
      angle: state.aimAngle,
      length: state.beamLength,
      width: skill.width,
      life: skill.duration,
      maxLife: skill.duration
    });
    this.shake = Math.max(this.shake, 8);
  };

  Game.prototype.applyBossLaserHit = function (enemy, state, skill) {
    if (state.hitApplied) { return; }
    var endX = enemy.x + Math.cos(state.aimAngle) * state.beamLength;
    var endY = enemy.y + Math.sin(state.aimAngle) * state.beamLength;
    if (TankGame.Collision.segmentIntersectsCircle(enemy.x, enemy.y, endX, endY, this.player, skill.width / 2)) {
      state.hitApplied = true;
      this.damagePlayerFromSpecial(Math.max(1, Math.round(enemy.bulletDamage * skill.damageMultiplier)), enemy.x, enemy.y);
      TankGame.Effects.burst(this.player.x, this.player.y, "#fff4a8", 24, 190);
    }
  };

  Game.prototype.knockbackPlayer = function (angle, distance) {
    var player = this.player;
    if (!player || !player.alive) { return; }
    var nextX = player.x + Math.cos(angle) * distance;
    var nextY = player.y + Math.sin(angle) * distance;
    if (!TankGame.Map.circleCollides(this.worldMap, { x: nextX, y: player.y, radius: player.radius })) { player.x = nextX; }
    if (!TankGame.Map.circleCollides(this.worldMap, { x: player.x, y: nextY, radius: player.radius })) { player.y = nextY; }
  };

  Game.prototype.moveBossChargeSkill = function (enemy, state, skill, deltaTime) {
    var movement = Math.min(state.remaining, enemy.mode.enemySpeed * skill.speedMultiplier * deltaTime);
    var steps = Math.max(1, Math.ceil(movement / Math.max(8, enemy.radius * 0.4)));
    var stepDistance = movement / steps;
    for (var index = 0; index < steps; index += 1) {
      var startX = enemy.x;
      var startY = enemy.y;
      var nextX = startX + Math.cos(state.aimAngle) * stepDistance;
      var nextY = startY + Math.sin(state.aimAngle) * stepDistance;
      if (TankGame.Map.circleCollides(this.worldMap, { x: nextX, y: nextY, radius: enemy.radius })) {
        state.remaining = 0;
        break;
      }
      enemy.x = nextX;
      enemy.y = nextY;
      state.remaining -= stepDistance;
      if (!state.hitPlayer && this.player.alive &&
          TankGame.Collision.segmentIntersectsCircle(startX, startY, nextX, nextY, this.player, enemy.radius)) {
        state.hitPlayer = true;
        var applied = this.damagePlayerFromSpecial(
          Math.max(1, Math.round(enemy.bulletDamage * skill.damageMultiplier)), startX, startY
        );
        if (applied) { this.knockbackPlayer(state.aimAngle, skill.knockbackDistance); }
      }
    }
    if (state.remaining <= 0) {
      state.phase = "recovery";
      state.timer = skill.recovery;
      enemy.leapHeight = 0;
    }
  };

  Game.prototype.updateActiveBossSkill = function (enemy, deltaTime) {
    var skillId = enemy.active_skill;
    if (!skillId) { return; }
    var state = enemy.skill_states[skillId];
    var skill = this.getBossSkillConfig(skillId);
    if (!state || !skill) { enemy.active_skill = null; return; }
    if (skill.type) {
      // 环境 BOSS 专属主动技能：预警结束时一次性激活；持续区域由 enemyHazards 接管。
      if (state.phase === "warning") {
        state.timer -= deltaTime;
        if (state.timer > 0) { return; }
        this.activateEnvironmentBossSkill(enemy, skill, state);
        this.finishBossSkill(enemy, skillId);
      }
      return;
    }
    if (state.phase === "warning") {
      if (["volley", "bombard", "charge", "laser"].indexOf(skillId) !== -1 && this.player.alive) {
        state.aimAngle = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
        enemy.turretAngle = state.aimAngle;
      }
      state.timer -= deltaTime;
      if (state.timer > 0) { return; }
      if (skillId === "volley") {
        state.phase = "effect";
        state.effectElapsed = 0;
        state.wavesSpawned = 0;
      } else if (skillId === "bombard") {
        state.phase = "effect";
        state.effectElapsed = 0;
        state.shellsSpawned = 0;
      } else if (skillId === "charge") {
        state.phase = "charging";
        state.remaining = skill.distance;
        state.hitPlayer = false;
      } else if (skillId === "laser") {
        this.startBossLaser(enemy, state, skill);
      } else if (skillId === "emergencyShield") {
        if (enemy.bossShieldCharges === 0) { enemy.bossShieldCharges += skill.shieldGain; }
        TankGame.Effects.burst(enemy.x, enemy.y, "#72cfff", 26, 190);
        this.finishBossSkill(enemy, skillId);
        return;
      }
    }
    if (skillId === "volley" && state.phase === "effect") {
      state.effectElapsed += deltaTime;
      while (state.wavesSpawned < skill.waves && state.effectElapsed >= state.wavesSpawned * skill.waveInterval) {
        this.spawnBossVolley(enemy, state, skill);
        state.wavesSpawned += 1;
      }
      if (state.wavesSpawned >= skill.waves) { this.finishBossSkill(enemy, skillId); }
      return;
    }
    if (skillId === "bombard" && state.phase === "effect") {
      state.effectElapsed += deltaTime;
      var interval = skill.barrageWindow / skill.shellCount;
      while (state.shellsSpawned < skill.shellCount && state.effectElapsed >= state.shellsSpawned * interval) {
        this.scheduleBossBombardShell(enemy, state, skill);
        state.shellsSpawned += 1;
      }
      if (state.effectElapsed >= skill.barrageWindow) { this.finishBossSkill(enemy, skillId); }
      return;
    }
    if (skillId === "charge") {
      if (state.phase === "charging") {
        this.moveBossChargeSkill(enemy, state, skill, deltaTime);
        return;
      }
      if (state.phase === "recovery") {
        state.timer -= deltaTime;
        if (state.timer <= 0) { this.finishBossSkill(enemy, skillId); }
      }
      return;
    }
    if (skillId === "laser" && state.phase === "effect") {
      this.applyBossLaserHit(enemy, state, skill);
      state.timer -= deltaTime;
      if (state.timer <= 0) { this.finishBossSkill(enemy, skillId); }
    }
  };

  Game.prototype.finishBossSkill = function (enemy, skillId) {
    var skill = this.getBossSkillConfig(skillId);
    var state = enemy.skill_states && enemy.skill_states[skillId];
    if (skill && state) {
      state.state = "cooldown";
      state.phase = "cooldown";
      state.timer = Rules.getBossSkillCooldown(skill.cooldown, enemy.overloaded);
    }
    enemy.active_skill = null;
    enemy.skillDecisionTimer = 0.75;
  };

  Game.prototype.startBossSkill = function (enemy, skillId) {
    if (!enemy || !enemy.alive) { return false; }
    var state = enemy.skill_states && enemy.skill_states[skillId];
    var skill = this.getBossSkillConfig(skillId);
    if (!state || !skill || state.state !== "ready" || enemy.active_skill) { return false; }
    if (skillId === "emergencyShield" && enemy.bossShieldCharges > 0) { return false; }
    enemy.active_skill = skillId;
    state.state = "casting";
    state.phase = "warning";
    state.timer = skill.warning;
    state.elapsed = 0;
    state.aimAngle = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
    if (skillId === "bombard") {
      state.centerX = this.player.x;
      state.centerY = this.player.y;
      state.shellsSpawned = 0;
      state.effectElapsed = 0;
    }
    if (skillId === "volley") {
      state.wavesSpawned = 0;
      state.effectElapsed = 0;
    }
    if (skillId === "charge") { state.hitPlayer = false; }
    if (skill.type) { this.prepareEnvironmentBossSkill(enemy, skill, state); }
    return true;
  };

  Game.prototype.getEnvironmentBossHazardCenters = function (enemy, skill) {
    var count = Math.max(1, skill.count || skill.circleCount || 1);
    var player = this.player;
    var centers = [{ x: player.x, y: player.y }];
    if (count <= 1) { return centers; }
    var baseAngle = Math.atan2(player.y - enemy.y, player.x - enemy.x);
    var spread = skill.spreadDistance || skill.spreadRadius || 130;
    for (var index = 1; index < count; index += 1) {
      var angle = baseAngle + (Math.PI * 2 * index / count) + 0.25;
      var distance = count === 2 ? spread : spread * (0.78 + (index % 2) * 0.22);
      centers.push({ x: player.x + Math.cos(angle) * distance, y: player.y + Math.sin(angle) * distance });
    }
    return centers;
  };

  Game.prototype.prepareEnvironmentBossSkill = function (enemy, skill, state) {
    var centers = this.getEnvironmentBossHazardCenters(enemy, skill);
    if (skill.type === "acidBarrage") {
      state.aimAngle = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
      return;
    }
    centers.forEach(function (center, index) {
      if (skill.type === "electromagneticStorm") {
        this.addEnemyHazard({
          type: "emStorm", x: center.x, y: center.y, radius: skill.radius,
          delay: skill.warning, duration: skill.duration, remaining: skill.duration,
          tickInterval: skill.tickInterval, tickTimer: skill.tickInterval, damage: skill.damage,
          slowMultiplier: skill.slowMultiplier, slowDuration: skill.slowDuration,
          sourceEnemy: enemy, color: "#5cecff"
        });
      } else if (skill.type === "fallingRocks") {
        this.addEnemyHazard({
          type: "fallingRock", x: center.x, y: center.y, radius: skill.radius,
          delay: skill.warning, once: true, damage: skill.damage, sourceEnemy: enemy, color: "#e2c282"
        });
      } else if (skill.type === "gasEruption") {
        this.addEnemyHazard({
          type: "gasEruption", x: center.x, y: center.y, radius: skill.radius,
          delay: skill.warning, duration: skill.duration, remaining: skill.duration,
          tickInterval: skill.tickInterval, tickTimer: skill.tickInterval, damage: skill.damage,
          sourceEnemy: enemy, color: "#b6e36d"
        });
      } else if (skill.type === "chainLightning") {
        this.addEnemyHazard({
          type: "lightningStrike", x: center.x, y: center.y, radius: skill.radius,
          delay: skill.warning + index * (skill.interval || 0), once: true, damage: skill.damage,
          sourceEnemy: enemy, color: "#ffe66d"
        });
      } else if (skill.type === "iceRain") {
        this.addEnemyHazard({
          type: "iceRain", x: center.x, y: center.y, radius: skill.radius,
          delay: skill.warning + index * 0.08, once: true, damage: skill.damage,
          slowMultiplier: skill.slowMultiplier, slowDuration: skill.slowDuration,
          sourceEnemy: enemy, color: "#d9fbff"
        });
      }
    }, this);
  };

  Game.prototype.activateEnvironmentBossSkill = function (enemy, skill, state) {
    if (skill.type !== "acidBarrage") {
      TankGame.Effects.ring(enemy.x, enemy.y, enemy.variantColor || "#ffd166", 28, 0.55);
      return;
    }
    var aim = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
    var muzzleDistance = TankGame.Entities.getMuzzleDistance(enemy);
    for (var index = 0; index < skill.count; index += 1) {
      var ratio = skill.count > 1 ? index / (skill.count - 1) * 2 - 1 : 0;
      var angle = aim + ratio * skill.halfSpreadRadians;
      var bullet = TankGame.Entities.createBullet(
        enemy.x + Math.cos(angle) * muzzleDistance,
        enemy.y + Math.sin(angle) * muzzleDistance,
        angle,
        "enemy"
      );
      bullet.bossAcidShot = true;
      bullet.sourceEnemy = enemy;
      bullet.damage = skill.damage;
      bullet.speed = skill.speed;
      bullet.radius = skill.bulletRadius || 8;
      bullet.lifetime = 3.2;
      bullet.slowMultiplier = skill.slowMultiplier;
      bullet.slowDuration = skill.slowDuration;
      this.bullets.push(bullet);
    }
    TankGame.Effects.burst(enemy.x, enemy.y, "#a7f26b", 30, 190);
    TankGame.Audio.play("enemyShoot");
  };

  Game.prototype.isBossMovementLocked = function (enemy) {
    return Boolean(enemy.active_skill) || enemy.winterFrozen || enemy.stunTimer > 0;
  };

  Game.prototype.updateBossSkillScheduler = function (enemy, deltaTime) {
    var self = this;
    enemy.boss_skills.forEach(function (skillId) {
      var state = enemy.skill_states[skillId];
      if (!state || state.state !== "cooldown") { return; }
      state.timer = Math.max(0, state.timer - deltaTime);
      if (state.timer === 0) { state.state = "ready"; state.phase = "ready"; }
    });
    if (enemy.active_skill) { return; }
    enemy.skillDecisionTimer = Math.max(0, (enemy.skillDecisionTimer || 0) - deltaTime);
    if (enemy.skillDecisionTimer > 0 || !this.player.alive) { return; }
    var ready = enemy.boss_skills.filter(function (skillId) {
      return enemy.skill_states[skillId].state === "ready" &&
        (skillId !== "emergencyShield" || enemy.bossShieldCharges === 0);
    });
    if (!ready.length) { enemy.skillDecisionTimer = 0.5; return; }
    var selected = ready[enemy.skillCursor % ready.length];
    enemy.skillCursor += 1;
    if (!self.startBossSkill(enemy, selected)) { enemy.skillDecisionTimer = 0.5; }
  };

  Game.prototype.updateBossEnemies = function (deltaTime) {
    var self = this;
    if (["endless", "brave", "challenge", "blast"].indexOf(this.selectedMode) === -1) { return; }
    this.enemies.slice().forEach(function (enemy) {
      if (!enemy.isBoss || !enemy.alive) { return; }
      if (enemy.winterFrozen || enemy.stunTimer > 0) {
        enemy.specialMovementLocked = true;
        return;
      }
      self.updateBossPhase(enemy);
      if (enemy.active_skill) {
        self.updateActiveBossSkill(enemy, deltaTime);
      } else {
        self.updateBossSkillScheduler(enemy, deltaTime);
      }
      enemy.specialMovementLocked = self.isBossMovementLocked(enemy);
    });
    this.bossMeteors.forEach(function (meteor) {
      if (!meteor.alive) { return; }
      meteor.timer -= deltaTime;
      if (meteor.timer <= 0) { self.impactBossMeteor(meteor); }
    });
    this.bossMeteors = this.bossMeteors.filter(function (meteor) { return meteor.alive; });
    this.bossLasers.forEach(function (laser) { laser.life -= deltaTime; });
    this.bossLasers = this.bossLasers.filter(function (laser) { return laser.life > 0; });
  };

  Game.prototype.deactivateBossThreats = function (enemy) {
    if (!enemy) { return; }
    this.bullets.forEach(function (bullet) {
      if (bullet.sourceEnemy === enemy) { bullet.alive = false; }
    });
    this.bossLasers = (this.bossLasers || []).filter(function (laser) { return laser.sourceEnemy !== enemy; });
    this.bossMeteors = (this.bossMeteors || []).filter(function (meteor) { return meteor.sourceEnemy !== enemy; });
    if (enemy.isBoss) { enemy.active_skill = null; }
  };

  Game.prototype.detonateBossBomb = function (bullet) {
    if (!bullet || bullet.bossBombDetonated) { return false; }
    bullet.bossBombDetonated = true;
    var radius = bullet.explosionRadius || 80;
    if (this.player.alive && Math.hypot(this.player.x - bullet.x, this.player.y - bullet.y) <= radius + this.player.radius) {
      this.damagePlayerFromSpecial(bullet.damage, bullet.x, bullet.y);
    }
    var scale = bullet.eliteBomb ? 1.35 : 1.75;
    TankGame.Effects.burst(bullet.x, bullet.y, "#ffb000", Math.round(48 * scale), 280);
    TankGame.Effects.burst(bullet.x, bullet.y, "#ff5b24", Math.round(26 * scale), 220);
    TankGame.Effects.burst(bullet.x, bullet.y, "#ffe66d", Math.round(16 * scale), 340);
    this.shake = Math.max(this.shake, 8);
    return true;
  };

  Game.prototype.isBossBattleActive = function () {
    return Boolean(this.worldMap && this.worldMap.bossArena && this.findLevelBoss());
  };

  Game.prototype.createBossEmbers = function () {
    var arena = this.worldMap && this.worldMap.bossArena;
    if (!arena) { return []; }
    return Array.from({ length: 28 }, function () {
      return {
        x: arena.centerX + (Math.random() - 0.5) * 900,
        y: arena.centerY + (Math.random() - 0.5) * 680,
        life: 0.8 + Math.random() * 2.6,
        maxLife: 3.4,
        speed: 8 + Math.random() * 24,
        size: 1.5 + Math.random() * 2.8,
        phase: Math.random() * Math.PI * 2
      };
    });
  };

  Game.prototype.createBossWarParticles = function () { return []; };
  Game.prototype.updateBossWarParticles = function () {};
  Game.prototype.updateBossBattleEffects = function (deltaTime) {
    var self = this;
    (this.bossEmbers || []).forEach(function (ember) {
      ember.life -= deltaTime;
      ember.y -= ember.speed * deltaTime;
      ember.x += Math.sin((self.elapsed || 0) * 3 + ember.phase) * 5 * deltaTime;
      if (ember.life <= 0) {
        ember.x = self.player.x + (Math.random() - 0.5) * 900;
        ember.y = self.player.y + 320 + Math.random() * 340;
        ember.life = 0.8 + Math.random() * 2.6;
      }
    });
  };

  function drawWarningCircle(context, x, y, radius, color, fillAlpha) {
    context.save();
    context.globalAlpha = fillAlpha;
    context.fillStyle = color;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
    context.globalAlpha = 0.9;
    context.strokeStyle = color;
    context.lineWidth = 3;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.stroke();
    context.restore();
  }

  Game.prototype.drawBossBattleEffects = function (context) {
    var self = this;
    (this.bossMeteors || []).forEach(function (meteor) {
      if (!meteor.alive) { return; }
      drawWarningCircle(context, meteor.x, meteor.y, meteor.radius, "#ff6b3d", 0.2);
      context.save();
      context.strokeStyle = "#ffe2c2";
      context.lineWidth = 2;
      context.beginPath();
      context.arc(meteor.x, meteor.y, meteor.radius * 0.62, 0, Math.PI * 2);
      context.stroke();
      context.restore();
    });
    this.enemies.forEach(function (enemy) {
      if (!enemy.alive || !enemy.isBoss || !enemy.active_skill) { return; }
      var state = enemy.skill_states[enemy.active_skill];
      var skill = self.getBossSkillConfig(enemy.active_skill);
      if (!state || !skill) { return; }
      if (state.phase === "warning") {
        var color = enemy.active_skill === "laser" ? "#ff3b30" : (enemy.active_skill === "charge" ? "#ff3b30" : (enemy.active_skill === "emergencyShield" ? "#72cfff" : "#ffb347"));
        context.save();
        context.globalAlpha = 0.28 + 0.16 * Math.sin((self.elapsed || 0) * 18);
        context.strokeStyle = color;
        context.fillStyle = color;
        context.lineWidth = 4;
        if (enemy.active_skill === "volley") {
          context.beginPath();
          context.moveTo(enemy.x, enemy.y);
          context.arc(enemy.x, enemy.y, 380, state.aimAngle - skill.halfSpreadRadians, state.aimAngle + skill.halfSpreadRadians);
          context.closePath();
          context.fill();
          context.stroke();
        } else if (enemy.active_skill === "bombard") {
          drawWarningCircle(context, state.centerX, state.centerY, skill.markRadius, "#ff8a24", 0.2);
        } else if (enemy.active_skill === "charge") {
          context.lineWidth = enemy.radius * 1.25;
          context.beginPath();
          context.moveTo(enemy.x, enemy.y);
          context.lineTo(enemy.x + Math.cos(state.aimAngle) * skill.distance, enemy.y + Math.sin(state.aimAngle) * skill.distance);
          context.stroke();
          context.lineWidth = 3;
          context.beginPath();
          context.moveTo(enemy.x, enemy.y);
          context.lineTo(enemy.x + Math.cos(state.aimAngle) * skill.distance, enemy.y + Math.sin(state.aimAngle) * skill.distance);
          context.stroke();
        } else if (enemy.active_skill === "laser") {
          var length = self.getBossLaserLength(enemy, state.aimAngle, skill.length);
          context.setLineDash([14, 10]);
          context.lineWidth = skill.width;
          context.beginPath();
          context.moveTo(enemy.x, enemy.y);
          context.lineTo(enemy.x + Math.cos(state.aimAngle) * length, enemy.y + Math.sin(state.aimAngle) * length);
          context.stroke();
          context.setLineDash([]);
        } else if (enemy.active_skill === "emergencyShield") {
          context.beginPath();
          context.arc(enemy.x, enemy.y, enemy.radius + 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - Math.max(0, state.timer) / skill.warning));
          context.stroke();
        }
        context.restore();
      }
      if (enemy.active_skill === "charge" && state.phase === "charging") {
        context.save();
        context.globalAlpha = 0.28;
        context.strokeStyle = "#ff3b30";
        context.lineWidth = enemy.radius * 1.5;
        context.beginPath();
        context.moveTo(enemy.x, enemy.y);
        context.lineTo(enemy.x + Math.cos(state.aimAngle) * state.remaining, enemy.y + Math.sin(state.aimAngle) * state.remaining);
        context.stroke();
        context.restore();
      }
    });
    (this.bossEmbers || []).forEach(function (ember) {
      var alpha = Math.max(0, Math.min(1, ember.life / ember.maxLife));
      context.save();
      context.globalAlpha = alpha * 0.45;
      context.fillStyle = "#ff9a55";
      context.beginPath();
      context.arc(ember.x, ember.y, ember.size, 0, Math.PI * 2);
      context.fill();
      context.restore();
    });
  };

  Game.prototype.drawBossLasers = function (context) {
    (this.bossLasers || []).forEach(function (laser) {
      if (laser.life <= 0) { return; }
      var endX = laser.x + Math.cos(laser.angle) * laser.length;
      var endY = laser.y + Math.sin(laser.angle) * laser.length;
      var alpha = Math.max(0, Math.min(1, laser.life / 0.12));
      context.save();
      context.globalCompositeOperation = "lighter";
      context.globalAlpha = alpha;
      context.strokeStyle = "rgba(255, 59, 48, 0.45)";
      context.lineWidth = laser.width + 18;
      context.beginPath();
      context.moveTo(laser.x, laser.y);
      context.lineTo(endX, endY);
      context.stroke();
      context.strokeStyle = "#ffd166";
      context.lineWidth = laser.width;
      context.beginPath();
      context.moveTo(laser.x, laser.y);
      context.lineTo(endX, endY);
      context.stroke();
      context.strokeStyle = "#fff8d6";
      context.lineWidth = Math.max(4, laser.width * 0.35);
      context.beginPath();
      context.moveTo(laser.x, laser.y);
      context.lineTo(endX, endY);
      context.stroke();
      context.restore();
    });
  };

  Game.prototype.drawBossFirePits = function () {};
  Game.prototype.updateBossCloneTrails = function () {};
  Game.prototype.drawBossCloneTrails = function () {};
  Game.prototype.drawBossWarParticles = function () {};

}());
