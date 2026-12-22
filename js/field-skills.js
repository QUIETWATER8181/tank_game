// 《无尽重装》能量与六场地技能：G 键主动、能量跨六关保留、换环境清零。
// 加载顺序：必须在 game.js / boss.js 之后，main.js 之前。
(function () {
  "use strict";

  var TankGame = window.TankGame;
  var Config = TankGame.Config;
  var Rework = TankGame.ReworkConfig || (typeof require === "function" ? require("./rework-config.js") : null);
  var Rules = TankGame.ReworkRules || (typeof require === "function" ? require("./rework-rules.js") : null);
  var Game = TankGame.Game;
  var states = Config.states;

  function skillDefinition(id) {
    return id ? (Rework.fieldSkills[id] || null) : null;
  }

  function ensure(game) {
    if (game._fieldSkillStateReady) { return; }
    game._fieldSkillStateReady = true;
    game.reworkData = game.loadReworkData();
    game.fieldEnergy = 0;
    game.energyAutoTimer = 0;
    game.endlessFieldSkill = null;
    game.endlessFieldSkillLevel = 1;
    game.endlessFieldRevives = 0;
    game.endlessFieldReviveDurations = [];
    game.fieldSkillRollMode = null;
    game.fieldSkillRollLevel = 0;
    game.fieldSite = null;
    game.fieldCrystals = [];
    game.fieldCrystalCount = 0;
    game.fieldSkillUsed = false;
    game.fieldActivationCooldown = 0;
    game.fieldMechanicalUsed = false;
    game.fieldMechanicalActive = false;
    game.fieldTotemPassiveUsed = false;
    game.fieldVoodooActive = false;
    game.fieldVoodooDrainAccumulator = 0;
    game.fieldParadiseTimer = 0;
    game.fieldParadiseCooldown = 0;
    game.fieldParadiseDodgeCount = 0;
    game.fieldWinterActive = false;
    game.fieldWinterElapsed = 0;
    game.fieldWinterTimer = 0;
    game.fieldTrumpDomainTimer = 0;
    game.fieldSlashes = [];
    game.fieldPopup = null;
    game._reworkEnvironmentId = null;
  }

  Game.prototype.loadReworkData = function () {
    var data = { unlockedFieldSkills: Rules.normalizeUnlockedFieldSkills(null), fieldSkillLevels: {} };
    try {
      var parsed = JSON.parse(window.localStorage.getItem("xpz-tank-rework") || "{}") || {};
      data.unlockedFieldSkills = Rules.normalizeUnlockedFieldSkills(parsed.unlockedFieldSkills);
      var maxLevel = Rework.economy && Rework.economy.refit ? Rework.economy.refit.fieldSkill.maxLevel : 5;
      if (parsed.fieldSkillLevels && typeof parsed.fieldSkillLevels === "object") {
        Object.keys(Rework.fieldSkills).forEach(function (id) {
          if (!data.unlockedFieldSkills[id]) { return; }
          data.fieldSkillLevels[id] = Math.max(1, Math.min(maxLevel, Math.floor(Number(parsed.fieldSkillLevels[id]) || 1)));
        });
      }
    } catch (error) { /* 坏值回退：全部未解锁 */ }
    return data;
  };

  Game.prototype.saveReworkData = function () {
    try { window.localStorage.setItem("xpz-tank-rework", JSON.stringify(this.reworkData)); } catch (error) { }
  };

  Game.prototype.unlockFieldSkill = function (skillId) {
    ensure(this);
    if (!Rework.fieldSkills[skillId]) { return false; }
    this.reworkData.unlockedFieldSkills[skillId] = true;
    if (!this.reworkData.fieldSkillLevels) { this.reworkData.fieldSkillLevels = {}; }
    if (!this.reworkData.fieldSkillLevels[skillId]) { this.reworkData.fieldSkillLevels[skillId] = 1; }
    this.saveReworkData();
    this.syncActiveFieldSkill();
    return true;
  };

  Game.prototype.isFieldSkillUnlocked = function (skillId) {
    ensure(this);
    return Boolean(this.reworkData.unlockedFieldSkills[skillId]);
  };

  Game.prototype.syncActiveFieldSkill = function () {
    ensure(this);
    var environment = this.getActiveEnvironment ? this.getActiveEnvironment() : null;
    var skillId = environment ? Rules.getActiveFieldSkillId(environment.id, this.reworkData.unlockedFieldSkills) : null;
    this.endlessFieldSkill = skillId;
    var maxLevel = Rework.economy && Rework.economy.refit ? Rework.economy.refit.fieldSkill.maxLevel : 5;
    this.endlessFieldSkillLevel = skillId ? Math.max(1, Math.min(maxLevel, Math.floor(Number(this.reworkData.fieldSkillLevels && this.reworkData.fieldSkillLevels[skillId]) || 1))) : 1;
    return skillId;
  };

  Game.prototype.ensureFieldSkillState = function () { ensure(this); };

  Game.prototype.getActiveFieldSkill = function () {
    ensure(this);
    return skillDefinition(this.endlessFieldSkill);
  };

  Game.prototype.getFieldSkill = Game.prototype.getActiveFieldSkill;

  Game.prototype.getFieldSkillLabel = function () {
    var skill = this.getActiveFieldSkill();
    return skill ? skill.label + (this.endlessFieldSkillLevel > 1 ? " Lv." + this.endlessFieldSkillLevel : "") : "--";
  };

  Game.prototype.getFieldSkillCost = function (skillId) {
    ensure(this);
    var id = skillId || this.endlessFieldSkill;
    var base = Rules.getFieldSkillCost(id, this.fieldEnergy);
    var refit = Rework.economy && Rework.economy.refit ? Rework.economy.refit.fieldSkill : null;
    var level = Math.max(1, Number(this.endlessFieldSkillLevel) || 1);
    if (!refit || level <= 1) { return base; }
    if (id === "trumpCard" && base >= Rework.energy.max) { return base; }
    return Math.max(1, base - (refit.costReductionPerLevel || 0) * (level - 1));
  };

  Game.prototype.resetReworkRunState = function () {
    ensure(this);
    this.fieldEnergy = 0;
    this.energyAutoTimer = 0;
    this.fieldSkillUsed = false;
    this.fieldMechanicalUsed = false;
    this.fieldMechanicalActive = false;
    this.fieldTotemPassiveUsed = false;
    this.fieldVoodooActive = false;
    this.fieldVoodooDrainAccumulator = 0;
    this.fieldParadiseTimer = 0;
    this.fieldParadiseCooldown = 0;
    this.fieldParadiseDodgeCount = 0;
    this.fieldWinterActive = false;
    this.fieldWinterElapsed = 0;
    this.fieldWinterTimer = 0;
    this.fieldTrumpDomainTimer = 0;
    this.fieldSlashes = [];
    this.fieldPopup = null;
    this.fieldCrystals = [];
    this.fieldCrystalCount = 0;
    this.endlessFieldRevives = 0;
    this.endlessFieldReviveDurations = [];
    this._reworkEnvironmentId = null;
  };

  Game.prototype.resetEndlessFieldRun = function () {
    ensure(this);
    this.resetReworkRunState();
  };

  Game.prototype.resetFieldLevel = function (preserveRun) {
    ensure(this);
    var environmentId = this.activeEnvironmentId || null;
    var endlessLike = this.selectedMode === "endless" || this.selectedMode === "blast";
    var sameEnvironment = Boolean(preserveRun && endlessLike && this._reworkEnvironmentId && this._reworkEnvironmentId === environmentId);
    if (!sameEnvironment) {
      this.fieldEnergy = 0;
      this.fieldVoodooActive = false;
      this.fieldVoodooDrainAccumulator = 0;
    }
    this.energyAutoTimer = 0;
    this.fieldSkillUsed = false;
    this.fieldMechanicalUsed = false;
    this.fieldMechanicalActive = false;
    this.fieldTotemPassiveUsed = false;
    this.fieldParadiseTimer = 0;
    this.fieldParadiseCooldown = 0;
    this.fieldWinterActive = false;
    this.fieldWinterElapsed = 0;
    this.fieldWinterTimer = 0;
    this.fieldTrumpDomainTimer = 0;
    this.fieldSlashes = [];
    this.fieldPopup = null;
    this.fieldCrystals = [];
    this.fieldCrystalCount = 0;
    this.fieldSite = null;
    this._reworkEnvironmentId = environmentId;
    if (this.player) {
      this.player.fieldBaseMoveSpeedMultiplier = this.player.moveSpeedMultiplier || 1;
      this.player.fieldBaseFireRateMultiplier = this.player.fireRateMultiplier || 1;
      this.player.fieldAttackMultiplier = 1;
      this.player.fieldObstacleMultiplier = 1;
      this.player.paradiseMade = false;
      this.player.fieldShieldActive = false;
    }
    (this.enemies || []).forEach(function (enemy) {
      enemy.winterFrozen = false;
      if (enemy.winterBaseSpeed !== undefined) {
        enemy.mode.enemySpeed = enemy.winterBaseSpeed;
        delete enemy.winterBaseSpeed;
      }
      enemy.poisonStacks = 0;
      enemy.poisonTimer = 0;
      enemy.poisonTickTimer = 0;
      if (!enemy.isElite && !enemy.isBoss) { enemy.specialMovementLocked = false; }
    });
    this.syncActiveFieldSkill();
  };

  Game.prototype.addEnergy = function (amount) {
    ensure(this);
    if (this.selectedMode === "online") { return 0; }
    var before = this.fieldEnergy;
    this.fieldEnergy = Rules.getEnergyAfterGain(before, amount);
    return this.fieldEnergy - before;
  };

  Game.prototype.spendFieldEnergy = function (cost) {
    ensure(this);
    var result = Rules.applyEnergyCost(this.fieldEnergy, cost);
    if (!result.ok) { return false; }
    this.fieldEnergy = result.energy;
    return true;
  };

  Game.prototype.collectEnergyCan = function (can) {
    ensure(this);
    var gained = this.addEnergy(Rework.energy.energyCanGain);
    this.score += Rules.getScoreForKill("energyCan");
    if (can) {
      TankGame.Effects.burst(can.x, can.y, "#72e6ff", 26, 205, { scale: 1.1 });
      TankGame.Effects.ring(can.x, can.y, "#9ff6ff", 15, 0.36);
      if (this.player && TankGame.Effects.magnetPickup) {
        TankGame.Effects.magnetPickup(can.x, can.y, this.player.x, this.player.y, "#7ff4ff", 9);
      }
    }
    if (TankGame.Audio.playEnergyCanPickup) { TankGame.Audio.playEnergyCanPickup(); }
    return gained;
  };

  Game.prototype.fieldPopupMessage = function (message) {
    this.fieldPopup = { text: message, life: 2.2, maxLife: 2.2 };
  };

  Game.prototype.playerHasAnyShield = function (player) {
    if (!player) { return false; }
    var timedOrPersistent = (player.shieldCharges || 0) > 0 && (player.levelShield || (player.shieldTimer || 0) > 0);
    return timedOrPersistent || (player.frontShieldCharges || 0) > 0 || (player.reviveShieldTimer || 0) > 0;
  };

  Game.prototype.isElectromagneticImmune = function () {
    return Boolean(this.fieldMechanicalActive && this.playerHasAnyShield(this.player));
  };

  Game.prototype.getFieldDamageMultiplier = function (tank) {
    return tank && tank.team === "player" && this.fieldMechanicalActive ?
      (tank.fieldAttackMultiplier || Rework.fieldSkills.mechanicalAscension.attackMultiplier) : 1;
  };

  Game.prototype.getFieldObstacleDamageMultiplier = function () {
    return this.fieldMechanicalActive ?
      (this.player.fieldObstacleMultiplier || Rework.fieldSkills.mechanicalAscension.obstacleDamageMultiplier) : 1;
  };

  Game.prototype.activateMechanicalAscension = function () {
    var skill = Rework.fieldSkills.mechanicalAscension;
    var bonus = Rework.economy.refit.fieldSkill.levelBonuses.mechanicalAscension;
    var extra = Math.max(0, (this.endlessFieldSkillLevel || 1) - 1);
    var healRatio = skill.healRatio + bonus.healRatioPerLevel * extra;
    var attackMultiplier = skill.attackMultiplier + bonus.attackMultiplierPerLevel * extra;
    var moveSpeedMultiplier = skill.moveSpeedMultiplier + bonus.moveSpeedMultiplierPerLevel * extra;
    var bulletSpeedMultiplier = skill.bulletSpeedMultiplier + bonus.bulletSpeedMultiplierPerLevel * extra;
    var attackSpeedMultiplier = skill.attackSpeedMultiplier + bonus.attackSpeedMultiplierPerLevel * extra;
    if (this.fieldMechanicalUsed || !this.spendFieldEnergy(this.getFieldSkillCost("mechanicalAscension"))) { return false; }
    var player = this.player;
    this.fieldMechanicalUsed = true;
    this.fieldMechanicalActive = true;
    player.health = Math.min(player.maxHealth, player.health + player.maxHealth * healRatio);
    player.shieldCharges = (player.shieldCharges || 0) + skill.shieldGain;
    player.levelShield = true;
    player.moveSpeedMultiplier = (player.fieldBaseMoveSpeedMultiplier || 1) * moveSpeedMultiplier;
    player.fireRateMultiplier = (player.fieldBaseFireRateMultiplier || 1) / attackSpeedMultiplier;
    player.fieldAttackMultiplier = attackMultiplier;
    player.fieldBulletSpeedMultiplier = bulletSpeedMultiplier;
    player.fieldObstacleMultiplier = skill.obstacleDamageMultiplier;
    this.fieldSkillUsed = true;
    this.fieldPopupMessage("机械飞升 · 本关强化");
    TankGame.Effects.burst(player.x, player.y, "#8cf6c3", 28, 200);
    return true;
  };

  Game.prototype.activateUndyingTotemActive = function () {
    var skill = Rework.fieldSkills.undyingTotem;
    var bonus = Rework.economy.refit.fieldSkill.levelBonuses.undyingTotem;
    var extra = Math.max(0, (this.endlessFieldSkillLevel || 1) - 1);
    var healRatio = skill.activeHealRatio + bonus.activeHealRatioPerLevel * extra;
    if (!this.spendFieldEnergy(this.getFieldSkillCost("undyingTotem"))) { return false; }
    var player = this.player;
    player.health = Math.min(player.maxHealth, player.health + player.maxHealth * healRatio);
    player.shieldCharges = (player.shieldCharges || 0) + skill.activeShieldGain;
    player.levelShield = true;
    this.fieldSkillUsed = true;
    this.fieldPopupMessage("不死图腾 · 护盾 +1");
    TankGame.Effects.burst(player.x, player.y, "#72cfff", 24, 180);
    return true;
  };

  Game.prototype.reviveFromFieldTotem = function () {
    var skill = Rework.fieldSkills.undyingTotem;
    var bonus = Rework.economy.refit.fieldSkill.levelBonuses.undyingTotem;
    var extra = Math.max(0, (this.endlessFieldSkillLevel || 1) - 1);
    var reviveRatio = skill.passiveReviveHealthRatio + bonus.passiveReviveHealthRatioPerLevel * extra;
    var invulnerable = skill.passiveInvulnerable + bonus.passiveInvulnerablePerLevel * extra;
    var player = this.player;
    if (this.fieldTotemPassiveUsed || this.fieldEnergy < skill.passiveEnergyCost) { return false; }
    this.fieldEnergy = Math.max(0, this.fieldEnergy - skill.passiveEnergyCost);
    this.fieldTotemPassiveUsed = true;
    player.health = player.maxHealth * reviveRatio;
    player.alive = true;
    player.wreck = false;
    player.hitFlash = 0;
    player.invulnerable = Math.max(player.invulnerable || 0, invulnerable);
    player.reviveShieldTimer = invulnerable;
    player.burning = false;
    this.playerDeathHandled = false;
    this.respawnTimer = 0;
    this.wrecks = (this.wrecks || []).filter(function (wreck) { return !wreck.playerDeathWreck; });
    this.braveReviveParticles = this.createBraveReviveParticles();
    TankGame.Effects.burst(player.x, player.y, "#72cfff", 34, 210);
    TankGame.Audio.play("again");
    this.fieldPopupMessage("不死图腾 · 原地复活");
    return true;
  };

  Game.prototype.applyTrumpSlash = function () {
    var skill = Rework.fieldSkills.trumpCard;
    var bonus = Rework.economy.refit.fieldSkill.levelBonuses.trumpCard;
    var extra = Math.max(0, (this.endlessFieldSkillLevel || 1) - 1);
    var damageRatio = skill.slashDamageRatio + bonus.slashDamageRatioPerLevel * extra;
    var player = this.player;
    var angle = player.turretAngle;
    var cos = Math.cos(angle);
    var sin = Math.sin(angle);
    this.fieldSlashes.push({ x: player.x, y: player.y, angle: angle, length: skill.slashLength, halfWidth: skill.slashHalfWidth, life: 0.28, maxLife: 0.28 });
    this.enemies.slice().forEach(function (enemy) {
      if (!enemy.alive) { return; }
      var dx = enemy.x - player.x;
      var dy = enemy.y - player.y;
      var forward = dx * cos + dy * sin;
      var sideways = Math.abs(-dx * sin + dy * cos);
      if (forward < -enemy.radius || forward > skill.slashLength + enemy.radius || sideways > skill.slashHalfWidth + enemy.radius) { return; }
      this.damageEnemy(enemy, player.bulletDamage * damageRatio, enemy.x, enemy.y);
    }, this);
    TankGame.Audio.play("trumpCardSlash");
  };

  Game.prototype.applyTrumpDomainBullets = function () {
    var self = this;
    this.bullets.slice().forEach(function (bullet) {
      if (!bullet.alive || bullet.team !== "player" || bullet.fieldDomainApplied) { return; }
      bullet.fieldDomainApplied = true;
      self.enemies.slice().forEach(function (enemy) {
        if (!enemy.alive) { return; }
        if (self.onPlayerBulletHit) { self.onPlayerBulletHit(enemy, bullet); }
        self.damageEnemy(enemy, bullet.damage, enemy.x, enemy.y);
        if (self.endlessPermanent && self.endlessPermanent.explosive && !bullet.fragment && !bullet.bossBomb) {
          self.spawnFragments(enemy.x, enemy.y, bullet.damage);
        }
      });
      bullet.bossBombDetonated = true;
      bullet.alive = false;
    });
  };

  Game.prototype.activateTrumpCard = function () {
    var skill = Rework.fieldSkills.trumpCard;
    var bonus = Rework.economy.refit.fieldSkill.levelBonuses.trumpCard;
    var extra = Math.max(0, (this.endlessFieldSkillLevel || 1) - 1);
    if (this.fieldEnergy >= Rework.energy.max) {
      if (!this.spendFieldEnergy(this.getFieldSkillCost("trumpCard"))) { return false; }
      this.fieldTrumpDomainTimer = skill.domainDuration + bonus.domainDurationPerLevel * extra;
      this.fieldSkillUsed = true;
      this.fieldPopupMessage("密命王牌 · 领域展开");
      this.applyTrumpDomainBullets();
      TankGame.Effects.burst(this.player.x, this.player.y, "#ffd166", 34, 220);
      return true;
    }
    if (!this.spendFieldEnergy(this.getFieldSkillCost("trumpCard"))) { return false; }
    this.fieldSkillUsed = true;
    this.applyTrumpSlash();
    this.fieldPopupMessage("密命王牌 · 无限斩击");
    return true;
  };

  Game.prototype.activateVoodooToggle = function () {
    var skill = Rework.fieldSkills.voodooBullet;
    if (this.fieldVoodooActive) {
      this.fieldVoodooActive = false;
      this.fieldVoodooDrainAccumulator = 0;
      this.fieldPopupMessage("巫毒子弹 · 关闭");
      return true;
    }
    if (!this.spendFieldEnergy(this.getFieldSkillCost("voodooBullet"))) { return false; }
    this.fieldVoodooActive = true;
    this.fieldVoodooDrainAccumulator = 0;
    this.fieldSkillUsed = true;
    this.fieldPopupMessage("巫毒子弹 · 开启");
    return true;
  };

  Game.prototype.applyVoodooPoison = function (enemy) {
    var skill = Rework.fieldSkills.voodooBullet;
    if (!enemy || !enemy.alive) { return; }
    enemy.poisonStacks = Math.min(skill.poisonMaxStacks, (enemy.poisonStacks || 0) + 1);
    enemy.poisonTimer = skill.poisonDuration;
    if (!(enemy.poisonTickTimer > 0)) { enemy.poisonTickTimer = 1; }
  };

  Game.prototype.onPlayerBulletHit = function (target, bullet) {
    if (!target || target.team !== "enemy" || !target.alive) { return; }
    if (this.endlessFieldSkill === "voodooBullet" && this.fieldVoodooActive) {
      this.applyVoodooPoison(target);
    }
  };

  Game.prototype.updateVoodooPoison = function (deltaTime) {
    var self = this;
    var skill = Rework.fieldSkills.voodooBullet;
    this.enemies.forEach(function (enemy) {
      if (!enemy.alive || !(enemy.poisonStacks > 0)) { return; }
      enemy.poisonTimer -= deltaTime;
      enemy.poisonTickTimer -= deltaTime;
      while (enemy.poisonTickTimer <= 0 && enemy.alive && enemy.poisonStacks > 0) {
        enemy.poisonTickTimer += 1;
        self.damageEnemy(enemy, enemy.maxHealth * skill.poisonDamagePerStackPerSecond * enemy.poisonStacks,
          enemy.x, enemy.y, { bypassShield: true, dot: true });
      }
      if (enemy.alive && enemy.poisonTimer <= 0) {
        enemy.poisonStacks = 0;
        enemy.poisonTickTimer = 0;
      }
    });
  };

  Game.prototype.activateParadiseMade = function () {
    var skill = Rework.fieldSkills.paradiseMade;
    var bonus = Rework.economy.refit.fieldSkill.levelBonuses.paradiseMade;
    var extra = Math.max(0, (this.endlessFieldSkillLevel || 1) - 1);
    if (!this.spendFieldEnergy(this.getFieldSkillCost("paradiseMade"))) { return false; }
    this.fieldParadiseTimer = skill.duration + bonus.durationPerLevel * extra;
    this.fieldParadiseCooldown = 0;
    this.fieldParadiseDodgeCount = 0;
    this.fieldSkillUsed = true;
    this.fieldPopupMessage("天堂制造 · 20 秒");
    return true;
  };

  Game.prototype.findParadiseSafeSpot = function (sourceX, sourceY) {
    var skill = Rework.fieldSkills.paradiseMade;
    var player = this.player;
    for (var attempt = 0; attempt < 36; attempt += 1) {
      var angle = Math.random() * Math.PI * 2;
      var radius = skill.safeRadiusMin + Math.random() * (skill.safeRadiusMax - skill.safeRadiusMin);
      var candidate = { x: player.x + Math.cos(angle) * radius, y: player.y + Math.sin(angle) * radius, radius: player.radius };
      if (candidate.x < player.radius || candidate.y < player.radius ||
          candidate.x > Config.worldWidth - player.radius || candidate.y > Config.worldHeight - player.radius) { continue; }
      if (TankGame.Map.circleCollides(this.worldMap, candidate)) { continue; }
      if (this.enemies.some(function (enemy) {
        return enemy.alive && Math.hypot(enemy.x - candidate.x, enemy.y - candidate.y) < enemy.radius + player.radius + 24;
      })) { continue; }
      if ((this.mortarWarnings || []).some(function (warning) {
        return warning.alive && Math.hypot(warning.x - candidate.x, warning.y - candidate.y) < (warning.radius || 0) + player.radius;
      })) { continue; }
      if ((this.bossMeteors || []).some(function (meteor) {
        return meteor.alive && Math.hypot(meteor.x - candidate.x, meteor.y - candidate.y) < (meteor.radius || 0) + player.radius;
      })) { continue; }
      return { x: candidate.x, y: candidate.y };
    }
    return null;
  };

  Game.prototype.tryParadiseDodge = function (sourceX, sourceY) {
    if (!(this.fieldParadiseTimer > 0) || this.fieldParadiseCooldown > 0 || !this.player || !this.player.alive) { return false; }
    var safe = this.findParadiseSafeSpot(sourceX, sourceY);
    if (!safe) { return false; }
    var oldX = this.player.x;
    var oldY = this.player.y;
    this.player.x = safe.x;
    this.player.y = safe.y;
    var bonus = Rework.economy.refit.fieldSkill.levelBonuses.paradiseMade;
    var extra = Math.max(0, (this.endlessFieldSkillLevel || 1) - 1);
    this.fieldParadiseCooldown = Math.max(1, Rework.fieldSkills.paradiseMade.teleportCooldown - bonus.teleportCooldownReductionPerLevel * extra);
    this.fieldParadiseDodgeCount += 1;
    TankGame.Effects.burst(oldX, oldY, "#fff0a8", 18, 170);
    TankGame.Effects.burst(safe.x, safe.y, "#fff0a8", 22, 190);
    return true;
  };

  Game.prototype.activateBitterWinter = function () {
    var skill = Rework.fieldSkills.bitterWinter;
    if (!this.spendFieldEnergy(this.getFieldSkillCost("bitterWinter"))) { return false; }
    this.fieldWinterActive = true;
    this.fieldWinterElapsed = 0;
    this.fieldWinterTimer = skill.totalDuration;
    this.enemies.forEach(function (enemy) {
      if (!enemy.alive) { return; }
      if (enemy.winterBaseSpeed === undefined) { enemy.winterBaseSpeed = enemy.mode.enemySpeed; }
      enemy.winterFrozen = false;
    });
    this.fieldSkillUsed = true;
    this.fieldPopupMessage("凛冽寒冬 · 寒潮");
    return true;
  };

  Game.prototype.activateFieldSkill = function () {
    ensure(this);
    if (this.state !== states.PLAYING || !this.player || !this.player.alive) { return false; }
    var skill = this.getActiveFieldSkill();
    if (!skill) { return false; }
    switch (skill.id) {
      case "mechanicalAscension": return this.activateMechanicalAscension();
      case "undyingTotem": return this.activateUndyingTotemActive();
      case "trumpCard": return this.activateTrumpCard();
      case "voodooBullet": return this.activateVoodooToggle();
      case "paradiseMade": return this.activateParadiseMade();
      case "bitterWinter": return this.activateBitterWinter();
      default: return false;
    }
  };

  Game.prototype.updateFieldSkills = function (deltaTime) {
    var self = this;
    ensure(this);
    if (this.selectedMode === "online") { return; }
    this.energyAutoTimer += deltaTime;
    while (this.energyAutoTimer >= Rework.energy.autoInterval) {
      this.energyAutoTimer -= Rework.energy.autoInterval;
      this.addEnergy(Rework.energy.autoGain);
    }
    if (this.fieldVoodooActive) {
      var voodoo = Rework.fieldSkills.voodooBullet;
      var voodooBonus = Rework.economy.refit.fieldSkill.levelBonuses.voodooBullet;
      var voodooExtra = Math.max(0, (this.endlessFieldSkillLevel || 1) - 1);
      var drainRate = Math.max(1, voodoo.drainPerSecond - voodooBonus.drainReductionPerLevel * voodooExtra);
      this.fieldVoodooDrainAccumulator += deltaTime * drainRate;
      while (this.fieldVoodooDrainAccumulator >= 1 && this.fieldEnergy > 0) {
        this.fieldVoodooDrainAccumulator -= 1;
        this.fieldEnergy = Math.max(0, this.fieldEnergy - 1);
      }
      if (this.fieldEnergy <= 0) {
        this.fieldEnergy = 0;
        this.fieldVoodooActive = false;
        this.fieldVoodooDrainAccumulator = 0;
      }
    }
    this.updateVoodooPoison(deltaTime);
    if (this.fieldParadiseTimer > 0) { this.fieldParadiseTimer = Math.max(0, this.fieldParadiseTimer - deltaTime); }
    this.fieldParadiseCooldown = Math.max(0, this.fieldParadiseCooldown - deltaTime);
    if (this.fieldTrumpDomainTimer > 0) {
      this.fieldTrumpDomainTimer = Math.max(0, this.fieldTrumpDomainTimer - deltaTime);
      this.applyTrumpDomainBullets();
    }
    this.fieldSlashes.forEach(function (slash) { slash.life -= deltaTime; });
    this.fieldSlashes = this.fieldSlashes.filter(function (slash) { return slash.life > 0; });
    if (this.fieldWinterActive) {
      this.fieldWinterElapsed += deltaTime;
      this.fieldWinterTimer = Math.max(0, Rework.fieldSkills.bitterWinter.totalDuration - this.fieldWinterElapsed);
      this.enemies.forEach(function (enemy) {
        if (!enemy.alive || enemy.winterBaseSpeed === undefined) { return; }
        if (self.isEnemyProtectedFromWinter && self.isEnemyProtectedFromWinter(enemy)) {
          enemy.winterFrozen = false;
          enemy.mode.enemySpeed = enemy.winterBaseSpeed;
          return;
        }
        var freeze = Rules.getWinterFreezeState(self.fieldWinterElapsed, enemy.isBoss);
        enemy.winterFrozen = freeze.frozen;
        enemy.mode.enemySpeed = enemy.winterBaseSpeed * freeze.speedMultiplier;
        if (freeze.done) {
          enemy.winterFrozen = false;
          enemy.mode.enemySpeed = enemy.winterBaseSpeed;
          delete enemy.winterBaseSpeed;
        }
      });
      if (this.fieldWinterElapsed >= Rework.fieldSkills.bitterWinter.totalDuration) {
        this.fieldWinterActive = false;
        this.fieldWinterTimer = 0;
        this.enemies.forEach(function (enemy) {
          if (enemy.winterBaseSpeed !== undefined) {
            enemy.mode.enemySpeed = enemy.winterBaseSpeed;
            delete enemy.winterBaseSpeed;
          }
          enemy.winterFrozen = false;
        });
      }
    }
    if (this.fieldPopup) {
      this.fieldPopup.life -= deltaTime;
      if (this.fieldPopup.life <= 0) { this.fieldPopup = null; }
    }
  };

  Game.prototype.getFieldSkillRollOptions = function () {
    return Config.fieldSkills.slice();
  };

  Game.prototype.completeFieldSkillRoll = function () { return false; };

  // 兼容旧绘制调用名：旧 3×3 站点/晶体不再生成。
  Game.prototype.onFieldWallBroken = function () {};
  Game.prototype.collectFieldCrystal = function () {};
  Game.prototype.isInsideFieldSite = function () { return false; };
  Game.prototype.isFieldSiteObstacle = function () { return false; };

  Game.prototype.drawFieldSlashes = function (context) {
    (this.fieldSlashes || []).forEach(function (slash) {
      var alpha = Math.max(0, slash.life / slash.maxLife);
      var startX = slash.x + Math.cos(slash.angle) * 18;
      var startY = slash.y + Math.sin(slash.angle) * 18;
      var endX = slash.x + Math.cos(slash.angle) * slash.length;
      var endY = slash.y + Math.sin(slash.angle) * slash.length;
      context.save();
      context.globalAlpha = alpha * 0.78;
      context.lineCap = "round";
      context.strokeStyle = "#ffd166";
      context.lineWidth = slash.halfWidth * 2 * (0.45 + alpha * 0.55);
      context.beginPath();
      context.moveTo(startX, startY);
      context.lineTo(endX, endY);
      context.stroke();
      context.strokeStyle = "#fff8e1";
      context.lineWidth = 8;
      context.beginPath();
      context.moveTo(startX, startY);
      context.lineTo(endX, endY);
      context.stroke();
      context.restore();
    });
  };

  Game.prototype.drawFieldPopup = function (context) {
    if (!this.fieldPopup || !this.player) { return; }
    var view = TankGame.View;
    var k = view && view.isPitched() ? view.k : 1;
    var alpha = Math.min(1, this.fieldPopup.life / 0.35, (this.fieldPopup.maxLife - this.fieldPopup.life) / 0.25);
    var rise = (1 - this.fieldPopup.life / this.fieldPopup.maxLife) * 24;
    var screenX = this.player.x - this.camera.x;
    var screenY = (this.player.y - this.camera.y) * k - 58 - rise;
    context.save();
    context.globalAlpha = Math.max(0, alpha);
    context.fillStyle = "#ffe6a3";
    context.font = "800 20px Microsoft YaHei, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "alphabetic";
    context.fillText(this.fieldPopup.text, screenX, screenY);
    context.restore();
  };

  Game.prototype.drawFieldOverlay = function (context) {
    var labels = [];
    if (this.fieldTrumpDomainTimer > 0) { labels.push("密命王牌 · 领域 " + this.fieldTrumpDomainTimer.toFixed(1) + "s"); }
    if (this.fieldWinterActive) { labels.push("凛冽寒冬 " + this.fieldWinterTimer.toFixed(1) + "s"); }
    if (this.fieldVoodooActive) { labels.push("巫毒子弹 · 毒 " + Math.floor(this.fieldEnergy) + "%"); }
    if (!labels.length) { return; }
    var width = Config.viewportWidth || this.canvas.width;
    context.save();
    context.fillStyle = "rgba(5, 10, 16, 0.56)";
    context.fillRect(width - 264, 18, 246, 24 + labels.length * 22);
    context.fillStyle = "#d9f4ff";
    context.font = "700 15px Microsoft YaHei, sans-serif";
    context.textAlign = "right";
    context.textBaseline = "top";
    labels.forEach(function (label, index) { context.fillText(label, width - 28, 28 + index * 22); });
    context.restore();
  };

  var originalResetEndlessRun = Game.prototype.resetEndlessRun;
  var originalResetWorld = Game.prototype.resetWorld;
  var originalStart = Game.prototype.start;
  var originalUpdate = Game.prototype.update;
  var originalFire = Game.prototype.fire;
  var originalUpdatePlayerLifeCycle = Game.prototype.updatePlayerLifeCycle;
  var originalRender = Game.prototype.render;

  Game.prototype.resetEndlessRun = function () {
    originalResetEndlessRun.apply(this, arguments);
    ensure(this);
    this.resetReworkRunState();
  };

  Game.prototype.resetWorld = function () {
    originalResetWorld.apply(this, arguments);
    ensure(this);
    this.resetFieldLevel(arguments[0]);
  };

  Game.prototype.start = function () {
    originalStart.apply(this, arguments);
    ensure(this);
    this.resetReworkRunState();
    this.resetFieldLevel(false);
  };

  Game.prototype.update = function (deltaTime) {
    originalUpdate.apply(this, arguments);
    ensure(this);
    if (this.state === states.PLAYING) { this.updateFieldSkills(deltaTime); }
  };

  Game.prototype.fire = function (tank) {
    var before = this.bullets.length;
    originalFire.apply(this, arguments);
    if (tank && tank.team === "player") {
      for (var index = before; index < this.bullets.length; index += 1) {
        var bullet = this.bullets[index];
        if (!bullet) { continue; }
        if (this.fieldMechanicalActive) {
          var mechanical = Rework.fieldSkills.mechanicalAscension;
          bullet.damage *= this.player.fieldAttackMultiplier || mechanical.attackMultiplier;
          bullet.speed *= this.player.fieldBulletSpeedMultiplier || mechanical.bulletSpeedMultiplier;
          bullet.fieldObstacleDamageMultiplier = this.player.fieldObstacleMultiplier || mechanical.obstacleDamageMultiplier;
        }
      }
      if (this.fieldTrumpDomainTimer > 0) { this.applyTrumpDomainBullets(); }
    }
  };

  Game.prototype.updatePlayerLifeCycle = function (deltaTime) {
    ensure(this);
    if (!this.player.alive && this.endlessFieldSkill === "undyingTotem" &&
        !this.fieldTotemPassiveUsed && this.fieldEnergy >= Rework.fieldSkills.undyingTotem.passiveEnergyCost) {
      if (this.reviveFromFieldTotem()) { return; }
    }
    originalUpdatePlayerLifeCycle.apply(this, arguments);
  };

  Game.prototype.render = function () {
    originalRender.apply(this, arguments);
    if (!this.worldMap) { return; }
    this.drawFieldPopup(this.context);
    this.drawFieldOverlay(this.context);
  };

}());
