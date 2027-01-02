(function () {
  "use strict";

  var TankGame = window.TankGame = window.TankGame || {};
  var Config = TankGame.Config;
  var Rework = TankGame.ReworkConfig || (typeof require === "function" ? require("./rework-config.js") : null);
  var Rules = TankGame.ReworkRules || (typeof require === "function" ? require("./rework-rules.js") : null);
  var Siege = TankGame.SiegeCitadel || (typeof require === "function" ? require("./siege-citadel.js") : null);
  if (!Rework || !Rules) { throw new Error("《无尽重装》规则模块未加载"); }

  function segmentCircleEntry(x1, y1, x2, y2, circle, padding) {
    var dx = x2 - x1;
    var dy = y2 - y1;
    var fx = x1 - circle.x;
    var fy = y1 - circle.y;
    var radius = (circle.radius || 0) + (padding || 0);
    var a = dx * dx + dy * dy;
    if (a < 0.000001) { return fx * fx + fy * fy <= radius * radius ? 0 : null; }
    var b = 2 * (fx * dx + fy * dy);
    var c = fx * fx + fy * fy - radius * radius;
    var discriminant = b * b - 4 * a * c;
    if (discriminant < 0) { return null; }
    var root = Math.sqrt(discriminant);
    var t = (-b - root) / (2 * a);
    if (t < 0) { t = (-b + root) / (2 * a); }
    return t >= 0 && t <= 1 ? t : null;
  }

  function Game(canvas, input) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
    this.input = input;
    this.state = Config.states.MENU;
    this.elapsed = 0;
    this.camera = { x: 0, y: 0 };
    this.cinematic = null;
    // 开场动画远景背景板：整张静态地图预渲染一次，镜头拉远时直接 blit。
    // ?cinebackdrop=0 可关掉，用于 A/B 对比或回退排查。
    this.cinematicBackdrop = null;
    this.cinematicBackdropMap = null;
    this.cinematicBackdropDisabled = false;
    try {
      this.cinematicBackdropDisabled = /[?&]cinebackdrop=0/.test(window.location.search);
    } catch (error) {
      this.cinematicBackdropDisabled = false;
    }
    this.mapRunSeed = this.onlineRoom && this.onlineRoom.seed ? this.onlineRoom.seed : (Date.now() ^ Math.floor(Math.random() * 0xFFFFFFFF)) >>> 0;
    this.worldMap = null;
    this.enemyBase = null;
    this.siege = null;
    this._baseMinionSequence = 0;
    this.player = null;
    this.enemies = [];
    this.bullets = [];
    this.mortarWarnings = [];
    this.bossMeteors = [];
    this.bossMeteorTimer = 0;
    this.bossEmbers = [];
    this.bossWarParticles = [];
    this.bossWarParticleDelay = 0;
    this.bossWarParticleFade = 0;
    this.bossFirePits = [];
    this.lavaMeteors = [];
    this.lavaMeteorCooldown = 0;
    this.chainLightningFx = [];
    this.emShieldFlash = 0;
    this.enemyHazards = [];
    this.enemyHazardSequence = 0;
    this.enemySkillFx = [];
    this.muzzleFlashes = [];
    this.bossCloneTrails = [];
    this.rearGuards = [];
    this.rearGuardCooldown = 0;
    this.supportAircraft = [];
    this.supportTimer = 30;
    this.airSupportTimer = 45;
    this.supportAircraftImage = null;
    this.bossLasers = [];
    this.bounceBullets = [];
    this.traps = [];
    this.energyCans = [];
    this.trapProjectiles = [];
    this.contract = null;
    this.activeEnvironmentId = null;
    this.challengeEnvironmentId = null;
    this.environmentOverride = null;
    this._levelHasBoss = false;
    this.markedTarget = null;
    this.score = 0;
    this.parts = this.loadParts();
    this.partsReward = 0;
    this.partsTotalReward = 0;
    this.partsGrantedTotal = 0;
    this.challengeStagesCleared = 0;
    this.endlessStagesCleared = 0;
    this.braveStagesCleared = 0;
    this.blastExtracted = false;
    this.blastExtractionAvailable = false;
    this.shopData = this.loadShopData();
    var shopMigrationChanged = false;
    if (this.shopData._evolutionMigration) {
      var evolutionMigration = this.shopData._evolutionMigration;
      delete this.shopData._evolutionMigration;
      shopMigrationChanged = true;
      if (evolutionMigration.refund > 0) {
        this.parts += evolutionMigration.refund;
        this.saveParts();
      }
    }
    if (this.shopData._ordnanceMigration) {
      var ordnanceMigration = this.shopData._ordnanceMigration;
      delete this.shopData._ordnanceMigration;
      shopMigrationChanged = true;
      if (ordnanceMigration.refund > 0) {
        this.parts += ordnanceMigration.refund;
        this.saveParts();
      }
    }
    if (shopMigrationChanged) { this.saveShopData(); }
    this.runShop = { healing: 0, frenzy: 0, instantKill: 0, blueShield: 0, rapidBullet: 0, redBullet: 0, airSupport: 0 };
    this.shopHealingTimer = 10;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.maxCombo = 0;
    this.completionHandled = false;
    this.bossMeteors = [];
    this.bossMeteorTimer = 0;
    this.bossEmbers = [];
    this.bossWarParticles = [];
    this.bossFirePits = [];
    this.selectedMode = "normal";
    this.mode = Config.modes.normal;
    this.onlineRoom = null;
    this.onlinePlayerIndex = 0;
    this.remotePlayers = [];
    this.onlineKills = 0;
    this.onlineMatchEnded = false;
    this.onlineResult = null;
    this.onlineRound = 0;
    this.onlineClockStart = 0;
    this.onlineCombatStart = 0;
    this.onlineLastAbsolute = 0;
    this.challengeLevel = 1;
    this.maxChallengeLevel = Config.modes.challenge.levels.length;
    this.lastCompletedLevel = 0;
    this.resultLevel = 1;
    this.endlessLevel = 1;
    this.braveLevel = 1;
    this.braveRevives = 0;
    this.braveLevelDamaged = false;
    this.braveReviveParticles = [];
    this.endlessBaseStats = { maxHealth: 100, attack: Config.bulletDamage, fireRate: 1 };
    this.endlessPermanent = {};
    this.endlessTemp = { repair: false, shield: false, rapid: false, perspective: false };
    this.endlessNextTemp = { repair: false, shield: false, rapid: false, perspective: false };
    this.rewardOptions = [];
    this.rewardStage = null;
    this.rewardLevel = 0;
    this.levelElapsed = 0;
    this.lives = this.mode.lives;
    this.respawnTimer = 0;
    this.playerDeathHandled = false;
    this.countdown = 0;
    this.countdownTick = 0;
    this.supplies = [];
    this.supplyTimer = 8;
    this.tracks = [];
    this.trackTimer = 0;
    this.wrecks = [];
    this.shake = 0;
    this.stats = { shots: 0, hits: 0, kills: 0 };
    this.records = this.loadRecords();
    this.resetWorld();
  }

  Game.prototype.setState = function (nextState) {
    this.state = nextState;
  };

  Game.prototype.resetEndlessRun = function () {
    this.endlessLevel = 1;
    this.endlessBaseStats = { maxHealth: 125, attack: 30, fireRate: 1 };
    this.endlessPermanent = {};
    this.endlessTemp = { repair: false, shield: false, rapid: false, perspective: false };
    this.endlessNextTemp = { repair: false, shield: false, rapid: false, perspective: false };
    this.rewardOptions = [];
    this.rewardStage = null;
    this.rewardLevel = 0;
    this.activeEnvironmentId = null;
    // 2027-01-02：环境顺序按局洗牌（selectLevelEnvironment 懒计算），新一局清掉重洗。
    this.endlessEnvironmentOrder = null;
  };

  Game.prototype.setMode = function (modeId) {
    if (Config.modes[modeId]) {
      this.selectedMode = modeId;
      this.mode = Config.modes[modeId];
      this.challengeLevel = 1;
      this.challengeEnvironmentId = null;
      this.activeEnvironmentId = null;
      this.braveLevel = 1;
      this.braveRevives = 0;
      this.braveLevelDamaged = false;
      this.braveReviveParticles = [];
      this.resetEndlessRun();
      this.lastCompletedLevel = 0;
      this.challengeStagesCleared = 0;
      this.endlessStagesCleared = 0;
      this.braveStagesCleared = 0;
      this.blastExtracted = false;
      this.blastExtractionAvailable = false;
      this.markedTarget = null;
      this.updateLevelMusic();
    }
  };

  Game.prototype.configureOnline = function (room) {
    this.onlineRoom = room || null;
    this.onlinePlayerIndex = room && Number.isFinite(room.index) ? room.index : 0;
    this.remotePlayers = [];
    this.selectedMode = "online";
    this.mode = Config.modes.online;
    this.onlineKills = 0;
    this.onlineMatchEnded = false;
    this.onlineResult = null;
    this.onlineRound = room && Number(room.round) || 0;
    this.onlineClockStart = room && Number(room.roundStartedAt) || 0;
    this.onlineCombatStart = room && Number(room.combatStartedAt) || 0;
    this.onlineLastAbsolute = 0;
  };

  Game.prototype.getOnlineNow = function () {
    return TankGame.Multiplayer && TankGame.Multiplayer.now ? TankGame.Multiplayer.now() : Date.now();
  };

  Game.prototype.syncOnlineClock = function () {
    if (this.selectedMode !== "online" || !this.player || !this.onlineCombatStart) { return; }
    var now = this.getOnlineNow();
    this.elapsed = Math.max(0, (now - this.onlineCombatStart) / 1000);
    if (!this.player.ghost) { this.player.survivalTime = this.elapsed; }
    if (this.player.shieldExpiresAt) {
      this.player.shieldTimer = Math.max(0, (this.player.shieldExpiresAt - now) / 1000);
      if (this.player.shieldTimer <= 0) { this.player.shieldCharges = 0; this.player.shieldExpiresAt = 0; }
    }
    if (this.player.rapidExpiresAt) {
      this.player.rapidTimer = Math.max(0, (this.player.rapidExpiresAt - now) / 1000);
      if (this.player.rapidTimer <= 0) { this.player.rapidExpiresAt = 0; }
    }
    if (this.player.perspectiveExpiresAt) {
      this.player.perspectiveTimer = Math.max(0, (this.player.perspectiveExpiresAt - now) / 1000);
      if (this.player.perspectiveTimer <= 0) { this.player.perspectiveExpiresAt = 0; }
    }
    if (this.player.fireReadyAt) {
      this.player.fireCooldown = Math.max(0, (this.player.fireReadyAt - now) / 1000);
      if (this.player.fireCooldown <= 0) { this.player.fireReadyAt = 0; }
    }
    this.supplies.forEach(function (supply) {
      if (supply.expiresAt) { supply.life = Math.max(0, (supply.expiresAt - now) / 1000); }
    });
    this.supplies = this.supplies.filter(function (supply) { return supply.life > 0; });
    this.onlineLastAbsolute = now;
  };

  Game.prototype.finishOnlineMatch = function (result) {
    if (this.selectedMode !== "online" || this.onlineMatchEnded) { return; }
    this.onlineMatchEnded = true;
    this.onlineResult = result || null;
    if (result && Number.isFinite(Number(result.elapsed))) { this.elapsed = Math.max(0, Number(result.elapsed)); }
    if (result && result.standings) {
      var selfId = TankGame.Multiplayer && TankGame.Multiplayer.getSelfId ? TankGame.Multiplayer.getSelfId() : "";
      var localStanding = result.standings.find(function (entry) {
        return (selfId && entry.id === selfId) || entry.name === this.player.name;
      }, this);
      if (localStanding) { this.player.survivalTime = Math.max(0, Number(localStanding.survivalTime) || 0); }
    }
    this.player.ghost = this.player.ghost || !this.player.alive;
    var selfPeerId = TankGame.Multiplayer && TankGame.Multiplayer.getSelfId ? TankGame.Multiplayer.getSelfId() : "";
    var won = result ? ((selfPeerId && result.winnerId) ? result.winnerId === selfPeerId : result.winner === this.player.name) : false;
    this.settleParts(won);
    if (won) {
      this.setState(Config.states.VICTORY);
      TankGame.Audio.play("victory");
    } else {
      this.setState(Config.states.DEFEAT);
      TankGame.Audio.play("defeat");
    }
  };

  Game.prototype.returnToOnlineLobby = function () {
    if (this.selectedMode !== "online") { return; }
    this.input.reset();
    this.remotePlayers = [];
    this.onlineMatchEnded = false;
    this.setState(Config.states.MENU);
  };

  Game.prototype.loadShopData = function () {
    var parsed;
    var evolutionApi = TankGame.ReworkEvolution || null;
    var data = { evolution: evolutionApi ? evolutionApi.getDefaultState() : { armor: 0, firepower: 0, mobility: 0 }, boosts: { healing: 0, frenzy: 0, instantKill: 0, blueShield: 0, rapidBullet: 0 }, items: { redBullet: 0, airSupport: 0 }, weaponUnlocks: { bomb: false, mortar: false }, weaponMode: "standard", skins: { default: true }, equippedSkin: "default", equippedCharacter: "standard", equippedSkins: { standard: "default", prototype: "default" } };
    try {
      parsed = JSON.parse(window.localStorage.getItem("xpz-tank-shop")) || {};
      ["boosts", "items"].forEach(function (category) {
        Object.keys(data[category]).forEach(function (id) {
          var value = Number(parsed[category] && parsed[category][id]);
          if (Number.isFinite(value) && value >= 0) { data[category][id] = Math.floor(value); }
        });
      });
      // 2026-12-24：瞬杀改为仅 1 级；旧存档多买的等级收拢为 1，不保留旧等级。
      data.boosts.instantKill = Math.min(1, data.boosts.instantKill || 0);
      // 2026-12-24：旧商店强化等级 → 进化树节点。新存档带 evolution；旧存档只有 upgrades。
      if (evolutionApi) {
        if (parsed.evolution && typeof parsed.evolution === "object") {
          data.evolution = evolutionApi.normalizeState(parsed.evolution);
        } else if (parsed.upgrades && typeof parsed.upgrades === "object") {
          var migration = evolutionApi.migrateLegacyUpgrades(parsed.upgrades, Config.shop.upgrades);
          data.evolution = migration.state;
          if (migration.migrated) { data._evolutionMigration = { refund: migration.refund }; }
        }
        var ordnanceMigration = evolutionApi.migrateLegacyOrdnance(parsed.items, parsed.weaponUnlocks, parsed.weaponMode);
        data.weaponUnlocks = ordnanceMigration.weaponUnlocks;
        data.weaponMode = ordnanceMigration.weaponMode;
        if (ordnanceMigration.migrated) { data._ordnanceMigration = { refund: ordnanceMigration.refund }; }
      }
      if (parsed.skins) { Object.keys(parsed.skins).forEach(function (id) { if (parsed.skins[id] === true) { data.skins[id] = true; } }); }
      var legacySkin = parsed.equippedSkin && data.skins[parsed.equippedSkin] ? parsed.equippedSkin : null;
      var characters = Rework.characters || [];
      var characterForSkin = function (skinId) {
        var found = characters.find(function (character) { return character.skins.indexOf(skinId) !== -1; });
        return found ? found.id : "standard";
      };
      if (parsed.equippedCharacter && characters.some(function (character) { return character.id === parsed.equippedCharacter; })) {
        data.equippedCharacter = parsed.equippedCharacter;
      } else if (legacySkin) {
        data.equippedCharacter = characterForSkin(legacySkin);
      }
      if (parsed.equippedSkins && typeof parsed.equippedSkins === "object") {
        characters.forEach(function (character) {
          var skinId = parsed.equippedSkins[character.id];
          if (skinId && data.skins[skinId] && character.skins.indexOf(skinId) !== -1) { data.equippedSkins[character.id] = skinId; }
        });
      }
      if (legacySkin) {
        var legacyCharacter = characterForSkin(legacySkin);
        if (!parsed.equippedSkins || !parsed.equippedSkins[legacyCharacter]) { data.equippedSkins[legacyCharacter] = legacySkin; }
      }
      characters.forEach(function (character) {
        if (!data.skins[data.equippedSkins[character.id]]) { data.equippedSkins[character.id] = "default"; }
      });
      data.equippedSkin = data.equippedSkins[data.equippedCharacter] || legacySkin || "default";
    } catch (error) { }
    data.items.airSupport = Math.min(30, data.items.airSupport || 0);
    return data;
  };

  Game.prototype.getChallengeLevelConfig = function () {
    return Rules.getChallengeLevelConfig(this.challengeLevel);
  };

  Game.prototype.getEndlessLevelConfig = function (levelOverride) {
    return Rules.getEndlessLevelConfig(levelOverride || this.endlessLevel);
  };

  Game.prototype.selectLevelEnvironment = function () {
    if (this.environmentOverride) { return this.environmentOverride; }
    if (this.selectedMode === "endless" || this.selectedMode === "blast") {
      // 2027-01-02：环境顺序按本局种子洗牌（落地《无尽重装-开工单》待定项）：
      // 同局内稳定（resetEndlessRun 清掉），种子缺失时回退固定顺序（测试/直调稳定）。
      if (!this.endlessEnvironmentOrder) {
        this.endlessEnvironmentOrder = Rules.shuffledEndlessEnvironmentOrder(this.mapRunSeed);
      }
      return Rules.getEndlessEnvironmentId(this.endlessLevel, this.endlessEnvironmentOrder);
    }
    if (this.selectedMode === "challenge") {
      if (!this.challengeEnvironmentId) {
        var environments = Rework.environments;
        this.challengeEnvironmentId = environments[Math.floor(Math.random() * environments.length)].id;
      }
      return this.challengeEnvironmentId;
    }
    return null;
  };

  Game.prototype.getActiveEnvironment = function () {
    return this.activeEnvironmentId ? Rules.getEnvironment(this.activeEnvironmentId) : null;
  };

  Game.prototype.isEnemyInCameraView = function (enemy) {
    var width = Config.viewportWidth || this.canvas.width;
    var viewportHeight = Config.viewportHeight || this.canvas.height;
    // 斜视下可见的世界高度被拉长了，判定必须用同一个高度，否则画面下半屏的敌人会「看不见玩家」而不开火。
    var height = TankGame.View ? TankGame.View.visibleWorldHeight(viewportHeight) : viewportHeight;
    return enemy.x >= this.camera.x && enemy.x <= this.camera.x + width &&
      enemy.y >= this.camera.y && enemy.y <= this.camera.y + height;
  };

  Game.prototype.canEnemyFire = function (enemy) {
    var level = this.endlessLevel;
    var limit;
    var enemyIndex;
    var activeAttackers;
    var self = this;
    if (!enemy.isTurret && !enemy.isElite && !enemy.isBoss && !enemy.isBossClone && !this.isEnemyInCameraView(enemy)) { return false; }
    if (this.selectedMode !== "endless" || level >= 9) { return true; }
    limit = level <= 3 ? 2 : (level <= 6 ? 3 : 4);
    enemyIndex = this.enemies.indexOf(enemy);
    activeAttackers = this.enemies.filter(function (candidate, index) {
      var canUseViewport = candidate.isTurret || candidate.isElite || candidate.isBoss || candidate.isBossClone || self.isEnemyInCameraView(candidate);
      return index < enemyIndex && candidate.alive && canUseViewport &&
        candidate.aiState === TankGame.AI.states.ATTACK && candidate.fireCooldown <= 0;
    }).length;
    return activeAttackers < limit;
  };

Game.prototype.getEndlessRewardAmount = function (rewardId, level) {
    if (rewardId === "maxHealth") { return 15 + 3 * level; }
    if (rewardId === "attack") { return 7 + level; }
    return 0;
  };

  Game.prototype.getActiveLevelConfig = function () {
    if (this.selectedMode === "challenge") { return this.getChallengeLevelConfig(); }
    if (this.selectedMode === "endless") { return this.getEndlessLevelConfig(); }
    if (this.selectedMode === "brave") {
      return Object.assign({}, this.getEndlessLevelConfig(this.braveLevel * Rework.endless.levelsPerEnvironment));
    }
    if (this.selectedMode === "blast") { return this.getEndlessLevelConfig(); }
    if (this.selectedMode === "normal") { return Rules.getNormalConfig(); }
    return null;
  };

  Game.prototype.getMapLevel = function () {
    if (this.selectedMode === "endless" || this.selectedMode === "blast") { return this.endlessLevel; }
    if (this.selectedMode === "brave") { return this.braveLevel * 10; }
    if (this.selectedMode === "challenge") { return this.challengeLevel; }
    return 1;
  };

  Game.prototype.getMapSeed = function () {
    var modeSalt = (this.selectedMode === "endless" || this.selectedMode === "blast") ? 0x51ED270B :
      (this.selectedMode === "brave" ? 0xB24A6E19 : (this.selectedMode === "challenge" ? 0x31A53F85 : 0x17C8A6D3));
    return (this.mapRunSeed ^ modeSalt ^ Math.imul(this.getMapLevel(), 0x45D9F3B)) >>> 0;
  };

  Game.prototype.updateCamera = function (deltaTime, force) {
    var viewportWidth = Config.viewportWidth || this.canvas.width;
    var viewportHeight = Config.viewportHeight || this.canvas.height;
    // 斜视下纵向可视范围被压扁，等价于「看到更高的世界区域」。
    var viewHeight = TankGame.View ? TankGame.View.visibleWorldHeight(viewportHeight) : viewportHeight;
    var targetX;
    var targetY;
    if (this.state === Config.states.MENU && this.worldMap && this.worldMap.bossArena) {
      targetX = this.worldMap.bossArena.centerX - viewportWidth / 2;
      targetY = this.worldMap.bossArena.centerY - viewHeight / 2;
    } else {
      targetX = (this.player ? this.player.x : viewportWidth / 2) - viewportWidth / 2;
      targetY = (this.player ? this.player.y : viewHeight / 2) - viewHeight / 2;
    }
    targetX = Math.max(0, Math.min(Config.worldWidth - viewportWidth, targetX));
    targetY = Math.max(0, Math.min(Config.worldHeight - viewHeight, targetY));
    if (force) {
      this.camera.x = targetX;
      this.camera.y = targetY;
    } else {
      var blend = 1 - Math.exp(-8 * Math.max(0, deltaTime || 0));
      this.camera.x += (targetX - this.camera.x) * blend;
      this.camera.y += (targetY - this.camera.y) * blend;
    }
    if (this.input && this.input.setCamera) { this.input.setCamera(this.camera.x, this.camera.y); }
  };

  Game.prototype.getCameraBounds = function (margin) {
    margin = margin || 0;
    var viewportHeight = Config.viewportHeight || this.canvas.height;
    var viewHeight = TankGame.View ? TankGame.View.visibleWorldHeight(viewportHeight) : viewportHeight;
    return {
      left: Math.max(0, this.camera.x - margin),
      top: Math.max(0, this.camera.y - margin),
      right: Math.min(Config.worldWidth, this.camera.x + Config.viewportWidth + margin),
      bottom: Math.min(Config.worldHeight, this.camera.y + viewHeight + margin)
    };
  };

  Game.prototype.createRewardOptions = function (pool, count) {
    var available = pool.filter(function (reward) {
      var level = this.endlessPermanent[reward.id] || 0;
      return !reward.maxLevel || level < reward.maxLevel;
    }, this);
    var shuffled = available.slice();
    for (var i = shuffled.length - 1; i > 0; i -= 1) {
      var j = Math.floor(Math.random() * (i + 1));
      var swap = shuffled[i]; shuffled[i] = shuffled[j]; shuffled[j] = swap;
    }
    return shuffled.slice(0, Math.min(count, shuffled.length));
  };

  Game.prototype.ensureEarlySurvivalReward = function (options) {
    var survivalIds = ["maxHealth", "repair"];
    var hasSurvival = options.some(function (reward) { return survivalIds.indexOf(reward.id) !== -1; });
    var replacement;
    if ((this.selectedMode !== "endless" && this.selectedMode !== "blast") || this.rewardLevel !== 1 || hasSurvival) { return options; }
    replacement = Config.endlessRewards.base.find(function (reward) { return reward.id === "maxHealth"; });
    if (replacement && options.length) { options[options.length - 1] = replacement; }
    return options;
  };

  Game.prototype.applyEndlessReward = function (reward) {
    var level = this.endlessLevel;
    if (["maxHealth", "attack", "fireRate"].indexOf(reward.id) !== -1) {
      if (reward.id === "maxHealth") { this.endlessBaseStats.maxHealth += this.getEndlessRewardAmount(reward.id, level); }
      if (reward.id === "attack") { this.endlessBaseStats.attack += this.getEndlessRewardAmount(reward.id, level); }
      if (reward.id === "fireRate") { this.endlessBaseStats.fireRate *= 0.9; }
    } else if (reward.id === "repair") {
      this.endlessNextTemp.repair = true;
    } else if (reward.id === "shield") {
      this.endlessNextTemp.shield = true;
    } else if (reward.id === "rapid") {
      this.endlessNextTemp.rapid = true;
    } else if (reward.id === "perspective") {
      this.endlessNextTemp.perspective = true;
    } else {
      this.endlessPermanent[reward.id] = (this.endlessPermanent[reward.id] || 0) + 1;
    }
  };

  Game.prototype.chooseEndlessReward = function (index) {
    var reward = this.rewardOptions[index];
    if ((this.selectedMode !== "endless" && this.selectedMode !== "blast") || this.state !== Config.states.REWARD || !reward) { return; }
    this.applyEndlessReward(reward);
    if (this.rewardStage === "primary" && this.rewardLevel % 2 === 0) {
      this.rewardStage = "permanent";
      this.rewardOptions = this.createRewardOptions(Config.endlessRewards.permanent, 3);
      return;
    }
    this.startNextEndlessLevel();
  };

  Game.prototype.getEnemyMode = function (levelConfig) {
    var mode = this.mode;
    if (!levelConfig) { return mode; }
    return {
      id: mode.id,
      enemySpeed: Rules.round(mode.enemySpeed * levelConfig.speedScale, 4),
      enemyTurnSpeed: Rules.round(mode.enemyTurnSpeed * (0.9 + levelConfig.speedScale * 0.1), 6),
      detectionRange: mode.detectionRange,
      attackRange: mode.attackRange,
      reactionTime: Rules.round(mode.reactionTime * levelConfig.reactionScale, 6),
      pathInterval: Rules.round(mode.pathInterval * levelConfig.reactionScale, 6),
      fireCooldown: Rules.round(mode.fireCooldown * levelConfig.fireScale, 6),
      aimError: Rules.round(mode.aimError * levelConfig.aimScale, 6),
      strafeChance: levelConfig.strafeChance,
      preferredRange: levelConfig.preferredRange || (310 + levelConfig.level * 35)
    };
  };

  Game.prototype.loadRecords = function () {
    var parsed;
    try {
      parsed = JSON.parse(window.localStorage.getItem("xpz-tank-records")) || {};
      return this.sanitizeRecords(parsed);
    } catch (error) {
      return {};
    }
  };

  Game.prototype.loadParts = function () {
    var stored;
    try {
      stored = Number(window.localStorage.getItem("xpz-tank-parts"));
      return Number.isFinite(stored) && stored >= 0 ? Math.floor(stored) : 0;
    } catch (error) {
      return 0;
    }
  };

  Game.prototype.saveParts = function () {
    try { window.localStorage.setItem("xpz-tank-parts", String(this.parts)); } catch (error) { }
  };

  Game.prototype.applyPlayerBulletSpeed = function (bullet) {
    if (!bullet || bullet.team !== "player" || !this.runShop.rapidBullet || bullet.rapidBullet) { return bullet; }
    bullet.speed *= 2;
    bullet.rapidBullet = true;
    if (bullet.mortarProjectile && bullet.flightDuration > 0) {
      bullet.flightDuration /= 2;
      bullet.flightTimer = bullet.flightDuration;
      bullet.lifetime = bullet.flightDuration;
    }
    return bullet;
  };

  Game.prototype.sanitizeRecords = function (records) {
    var clean = {};
    ["normal", "challenge", "endless", "brave"].forEach(function (modeId) {
      var source = records && records[modeId];
      if (!source || typeof source !== "object") { return; }
      clean[modeId] = {
        highScore: Number.isFinite(Number(source.highScore)) && Number(source.highScore) >= 0 ? Math.floor(Number(source.highScore)) : 0,
        bestTime: source.bestTime !== null && source.bestTime !== "" && Number.isFinite(Number(source.bestTime)) && Number(source.bestTime) >= 0 ? Number(source.bestTime) : null
      };
    });
    return clean;
  };

  Game.prototype.resetWorld = function (preserveRun) {
    var self = this;
    if (TankGame.Audio.stopAllBurning) { TankGame.Audio.stopAllBurning(); }
    if (TankGame.Audio.stopCinematicAudio) { TankGame.Audio.stopCinematicAudio(); }
    this.cinematic = null;
    this.cinematicBackdrop = null;
    this.cinematicBackdropMap = null;
    this.activeEnvironmentId = this.selectLevelEnvironment();
    this.enemyBase = null;
    this.siege = null;
    this._aiNavigationRevision = -1;
    this._baseMinionSequence = 0;
    var levelConfig = this.getActiveLevelConfig();
    var enemyMode = this.getEnemyMode(levelConfig);
    this.worldMap = TankGame.Map.create({
      seed: this.getMapSeed(),
      level: this.getMapLevel(),
      mode: this.selectedMode === "online" ? "normal" : this.selectedMode,
      environmentId: this.activeEnvironmentId
    });
    if (this.selectedMode === "endless" && this.worldMap && this.worldMap.isEndlessLayout && this.worldMap.enemyBaseAnchor) {
      if (Siege && Siege.isEnabled(this.activeEnvironmentId)) {
        this.enemyBase = this.createSiegeCitadel(this.worldMap, this.endlessLevel);
      } else {
        this.enemyBase = this.createEnemyBase(this.worldMap.enemyBaseAnchor);
      }
      this.worldMap.enemyBase = this.enemyBase;
      // 基地复合模块在进关时一次性预渲染，避免第一次画到要塞时在战斗帧里临时生成贴图造成卡顿。
      if (this.siege) {
        if (TankGame.SiegeArt && TankGame.SiegeArt.prewarm) { TankGame.SiegeArt.prewarm(this.activeEnvironmentId); }
      } else if (TankGame.SceneArt && TankGame.SceneArt.prewarmBaseCompound) {
        TankGame.SceneArt.prewarmBaseCompound(this.activeEnvironmentId);
      }
    }
    // BOSS 图（勇者全部关卡 / 无尽每 6 关 / 挑战第 3 关）在进关时就把开场动画的远景背景板烘好。
    // 放到 resetWorld 里做，卡顿发生在进关前，而不是动画拉到全图的那一下。
    if (!this.cinematicBackdropDisabled && this.worldMap.isBossMap &&
        TankGame.Battlefield && TankGame.Battlefield.buildMapBackdrop) {
      var previousSuppress = TankGame.View ? TankGame.View.suppressPitch : false;
      if (TankGame.View) { TankGame.View.suppressPitch = true; }
      this.cinematicBackdrop = TankGame.Battlefield.buildMapBackdrop(this.worldMap, 0.4);
      this.cinematicBackdropMap = this.worldMap;
      if (TankGame.View) { TankGame.View.suppressPitch = previousSuppress; }
    }
    if (this.worldMap.isBossMap && TankGame.Battlefield && TankGame.Battlefield.prewarmFireFrames) {
      TankGame.Battlefield.prewarmFireFrames();
    }
    var onlineSpawns = [this.worldMap.playerSpawn].concat(this.worldMap.enemySpawns.slice(4, 9));
    if (this.selectedMode === "online") {
      var spawnGuard = 0;
      var spawnSeed = this.mapRunSeed >>> 0;
      var spawnRandom = function () { spawnSeed = (Math.imul(spawnSeed, 1664525) + 1013904223) >>> 0; return spawnSeed / 4294967296; };
      while (onlineSpawns.length < 10 && spawnGuard < 300) {
        spawnGuard += 1;
        var candidate = { x: 180 + spawnRandom() * (Config.worldWidth - 360), y: 180 + spawnRandom() * (Config.worldHeight - 360) };
        if (TankGame.Map.circleCollides(this.worldMap, { x: candidate.x, y: candidate.y, radius: 32 })) { continue; }
        if (onlineSpawns.some(function (spawn) { return Math.hypot(spawn.x - candidate.x, spawn.y - candidate.y) < 220; })) { continue; }
        onlineSpawns.push(candidate);
      }
    }
    var playerSpawn = this.selectedMode === "online" ? (onlineSpawns[this.onlinePlayerIndex % onlineSpawns.length] || this.worldMap.playerSpawn) : this.worldMap.playerSpawn;
    this.player = TankGame.Entities.createTank(playerSpawn.x, playerSpawn.y, "player");
    this.player.name = this.onlineRoom && this.onlineRoom.names ? this.onlineRoom.names[this.onlinePlayerIndex] : "";
    this.player.netId = TankGame.Multiplayer && TankGame.Multiplayer.getSelfId ? TankGame.Multiplayer.getSelfId() : "";
    this.player.bodyAngle = -Math.PI / 2;
    this.player.turretAngle = -Math.PI / 2;
    this.player.invulnerable = 0;
    // 进化树属性只作用于无尽 / 勇者 / 爆破（沿用旧“强化”的作用范围）；上限由 evolution 配置限制。
    var evolutionBonuses = this.getEvolutionBonuses ? this.getEvolutionBonuses() : { health: 0, attack: 0, speedPct: 0 };
    var permanentStatMode = ["endless", "brave", "blast"].indexOf(this.selectedMode) !== -1;
    this.player.maxHealth = permanentStatMode ? this.endlessBaseStats.maxHealth + evolutionBonuses.health : 100;
    this.player.health = this.player.maxHealth;
    if (this.selectedMode === "online") {
      this.player.visualScale = 1.25;
      this.player.radius = 23 * 1.25;
      this.player.survivalTime = 0;
    }
    this.player.bulletDamage = this.selectedMode === "online" ? 4 : (permanentStatMode ? this.endlessBaseStats.attack + evolutionBonuses.attack : Config.bulletDamage);
    if (this.selectedMode === "online") { this.player.maxHealth = 100; this.player.health = 100; }
    this.player.fireRateMultiplier = (this.selectedMode === "endless" || this.selectedMode === "blast") ? this.endlessBaseStats.fireRate : 1;
    var speedLevel = (this.selectedMode === "endless" || this.selectedMode === "blast") ? Math.min(5, this.endlessPermanent.speed || 0) : 0;
    this.player.moveSpeedMultiplier = speedLevel ? Math.round((1.4 + (speedLevel - 1) * 0.05) * 100) / 100 : 1;
    if (permanentStatMode) { this.player.moveSpeedMultiplier += evolutionBonuses.speedPct / 100 + (this.runShop.frenzy ? 0.05 : 0); }
    // A3 次日单次对局狂暴：任意单机模式（普通 / 挑战也吃满攻速 + 移速），联机不生效。
    else if (this.selectedMode !== "online" && this.runShop.frenzy) { this.player.moveSpeedMultiplier += 0.05; }
    this.player.baseVisualScale = this.player.visualScale || 1;
    this.player.baseRadius = this.player.radius || 23;
    this.player.character = this.shopData.equippedCharacter || "standard";
    this.player.skin = this.shopData.equippedSkin;
    // 预渲染 3/4 精灵按环境启用（目前只试点未来科技）；玩家对象也带上环境 id。
    this.player.environmentId = this.activeEnvironmentId;
    var skinBonus = (Rework.skinBonuses && Rework.skinBonuses[this.player.skin]) || { healthFlat: 0, attackFlat: 0, attackSpeedPct: 0, moveSpeedPct: 0, healthPct: 0, damagePct: 0, speedPct: 0 };
    if (skinBonus.healthFlat) {
      this.player.maxHealth = Math.max(1, this.player.maxHealth + skinBonus.healthFlat);
      this.player.health = this.player.maxHealth;
    }
    if (skinBonus.attackFlat) { this.player.bulletDamage = Math.round((this.player.bulletDamage + skinBonus.attackFlat) * 100) / 100; }
    if (skinBonus.healthPct) {
      this.player.maxHealth = Math.max(1, Math.round(this.player.maxHealth * (1 + skinBonus.healthPct)));
      this.player.health = this.player.maxHealth;
    }
    if (skinBonus.damagePct) { this.player.bulletDamage = Math.round(this.player.bulletDamage * (1 + skinBonus.damagePct) * 100) / 100; }
    if (this.runShop.frenzy) {
      this.player.bulletDamage = Math.round(this.player.bulletDamage * (1 + 0.15 * this.runShop.frenzy));
    }
    if (skinBonus.attackSpeedPct) {
      this.player.fireRateMultiplier = (this.player.fireRateMultiplier || 1) / (1 + skinBonus.attackSpeedPct / 100);
    }
    if (skinBonus.speedPct) { this.player.moveSpeedMultiplier *= 1 + skinBonus.speedPct; }
    if (skinBonus.moveSpeedPct) { this.player.moveSpeedMultiplier *= 1 + skinBonus.moveSpeedPct / 100; }
    this.player.blueShieldActive = Boolean(this.runShop.blueShield);
    this.player.trackingTime = (this.selectedMode === "endless" || this.selectedMode === "blast") ? Math.min(5, this.endlessPermanent.tracking ? 2 + (this.endlessPermanent.tracking - 1) * 0.5 : 0) : 0;
    this.player.levelRepair = (this.selectedMode === "endless" || this.selectedMode === "blast") && this.endlessTemp.repair;
    this.player.levelShield = (this.selectedMode === "endless" || this.selectedMode === "blast") && this.endlessTemp.shield;
    this.player.levelRapid = (this.selectedMode === "endless" || this.selectedMode === "blast") && this.endlessTemp.rapid;
    this.player.levelPerspective = (this.selectedMode === "endless" || this.selectedMode === "blast") && this.endlessTemp.perspective;
    this.player.shieldTimer = 0;
    this.player.shieldCharges = this.player.levelShield ? 3 : 0;
    this.player.emShieldCharges = this.player.skin === "futureTech" ? Rework.skinEffects.futureTech.emShield.chargesPerLevel : 0;
    this.emShieldFlash = 0;
    this.player.rapidTimer = 0;
    this.player.perspectiveTimer = 0;
    this.player.reviveShieldTimer = 0;
    this.player.frontShieldCharges = (this.selectedMode === "endless" || this.selectedMode === "blast") && this.endlessPermanent.braveShield ? this.endlessPermanent.braveShield : 0;
    this.player.voidWalker = (this.selectedMode === "endless" || this.selectedMode === "blast") && this.endlessPermanent.voidWalker > 0;
    this.player.wallTimeLimit = this.player.voidWalker ? 5 + (this.endlessPermanent.voidWalker - 1) * 0.1 : 0;
    this.player.wallTime = 0;
    this.player.wallLocked = false;
    this.lives = this.mode.lives;
    if (this.selectedMode === "endless" || this.selectedMode === "blast") { this.lives = 1; }
    this.respawnTimer = 0;
    this.playerDeathHandled = false;
    this.levelElapsed = 0;
    this.braveLevelDamaged = false;
    this.braveReviveParticles = [];
    this.supplies = [];
    this.supplyTimer = this.selectedMode === "online" ? 3.5 : (this.selectedMode === "endless" && this.endlessLevel <= 4 ? 4 :
      (this.selectedMode === "endless" && this.endlessLevel <= 9 ? 6 : 7));
    this.onlineNextSupplyAt = this.selectedMode === "online" ? (this.onlineCombatStart || this.getOnlineNow()) + 3500 : 0;
    this.earlyRepairSupplyPending = this.selectedMode === "endless" && this.endlessLevel <= 4;
    this.jammerTimer = this.selectedMode === "endless" && this.endlessPermanent.jammer ? this.getJammerCooldown() : 10;
    this.jammerFlash = 0;
    this.supportTimer = this.getSupportCooldown();
    this.airSupportTimer = this.getAirSupportCooldown();
    this.tracks = [];
    this.trackTimer = 0;
    if (TankGame.Battlefield) { TankGame.Battlefield.reset(); }
    this.wrecks = [];
    this.shake = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.completionHandled = false;
    if (!preserveRun) {
      this.stats = { shots: 0, hits: 0, kills: 0 };
      this.score = 0;
      this.maxCombo = 0;
    }
    this.markedTarget = null;
    // 新配额：普通坦克永远按普通名额生成；精英 / 环境精英 / BOSS 都是额外单位。
    // 固定炮台旧的 15% 随机生成已移除（新生成机制待定），需要时由明确生成入口调用 makeFixedTurret。
    var normalCount = 0;
    var normalEliteCount = 0;
    var environmentEliteCount = 0;
    var bossCount = 0;
    if (this.selectedMode === "normal") {
      normalCount = levelConfig.enemyCount;
      normalEliteCount = levelConfig.normalEliteCount;
    } else if (this.selectedMode === "challenge") {
      normalCount = levelConfig.enemyCount;
      normalEliteCount = levelConfig.normalEliteCount;
      environmentEliteCount = levelConfig.environmentEliteCount;
      bossCount = levelConfig.bossCount;
    } else if (this.selectedMode === "endless" || this.selectedMode === "blast") {
      normalCount = levelConfig.enemyCount;
      normalEliteCount = levelConfig.normalEliteCount;
      environmentEliteCount = levelConfig.environmentEliteCount;
      bossCount = levelConfig.bossCount;
    } else if (this.selectedMode === "brave") {
      bossCount = 1;
    }
    var spawnSpecs = [];
    var spawnPoints = this.worldMap.enemySpawns.slice();
    var nextSpawnPoint = function (spawnIndex) {
      if (spawnPoints.length) { return spawnPoints.shift(); }
      var base = self.worldMap.enemySpawns[spawnIndex % self.worldMap.enemySpawns.length] || self.worldMap.bossSpawn;
      return { x: base.x + ((spawnIndex % 3) - 1) * 70, y: base.y + (Math.floor(spawnIndex / 3) % 3) * 70 };
    };
    var spawnIndex = 0;
    for (var normalIndex = 0; normalIndex < normalCount; normalIndex += 1) {
      spawnSpecs.push({ spawn: nextSpawnPoint(spawnIndex), role: "normal", index: spawnIndex });
      spawnIndex += 1;
    }
    for (var normalEliteIndex = 0; normalEliteIndex < normalEliteCount; normalEliteIndex += 1) {
      spawnSpecs.push({ spawn: nextSpawnPoint(spawnIndex), role: "normalElite", index: spawnIndex });
      spawnIndex += 1;
    }
    for (var environmentEliteIndex = 0; environmentEliteIndex < environmentEliteCount; environmentEliteIndex += 1) {
      spawnSpecs.push({ spawn: nextSpawnPoint(spawnIndex), role: "environmentElite", index: spawnIndex });
      spawnIndex += 1;
    }
    for (var bossUnitIndex = 0; bossUnitIndex < bossCount; bossUnitIndex += 1) {
      spawnSpecs.push({ spawn: this.worldMap.bossSpawn || nextSpawnPoint(spawnIndex), role: "boss", index: spawnIndex });
      spawnIndex += 1;
    }
    this.enemies = spawnSpecs.map(function (spec) {
      var index = spec.index;
      var isBoss = spec.role === "boss";
      var enemy = isBoss ? new TankGame.Entities.BossEnemy(spec.spawn.x, spec.spawn.y, self.getBossSkillPool()) :
        TankGame.Entities.createTank(spec.spawn.x, spec.spawn.y, "enemy");
      if (self.selectedMode === "endless") { enemy.environmentId = self.activeEnvironmentId; }
      enemy.spawnRole = spec.role;
      enemy.health = levelConfig && levelConfig.enemyHealth !== undefined ? levelConfig.enemyHealth : self.mode.enemyHealth;
      enemy.maxHealth = enemy.health;
      enemy.bulletDamage = levelConfig && levelConfig.enemyDamage !== undefined ? levelConfig.enemyDamage : (self.mode.enemyDamage || Config.bulletDamage);
      enemy.baseHealth = enemy.health;
      enemy.baseDamage = enemy.bulletDamage;
      if (self.selectedMode === "online") { enemy.health = 50; enemy.maxHealth = 50; enemy.bulletDamage = 25; enemy.baseHealth = 50; enemy.baseDamage = 25; }
      enemy.jammedTimer = 0;
      enemy.bodyAngle = index === 0 ? Math.PI / 2 : Math.PI;
      enemy.turretAngle = enemy.bodyAngle;
      enemy.fireCooldown = 0.85 + index * 0.35;
      TankGame.AI.initialize(enemy, index, Object.assign({}, enemyMode));
      if (spec.role === "normalElite" || spec.role === "environmentElite") {
        self.makeEliteEnemy(enemy);
        enemy.eliteVariant = spec.role === "environmentElite" ? "environment" : "normal";
        if (spec.role === "environmentElite") {
          enemy.environmentId = self.activeEnvironmentId;
          // 每个环境内按关卡阶段轮换两个变体（第 3/5 关变体 0，第 4/6 关变体 1），
          // 不能拿全局生成序号取模，否则同环境可能永远只出现同一个变体。
          var environmentEliteIndex = Math.max(0, Rules.getEndlessStage(self.endlessLevel) - 3);
          var eliteDefinition = Rules.getEnvironmentVariant(self.activeEnvironmentId, "elite", environmentEliteIndex);
          if (eliteDefinition) {
            enemy.variantId = eliteDefinition.id;
            enemy.variantLabel = eliteDefinition.label;
            enemy.variantStatus = eliteDefinition.status;
            self.configureEnvironmentElite(enemy, eliteDefinition);
          }
        }
      }
      if (isBoss) {
        self.makeBossEnemy(enemy);
        if (self.selectedMode === "endless") {
          enemy.bossVariant = "environment";
          enemy.environmentId = self.activeEnvironmentId;
          var bossDefinition = Rules.getEnvironmentVariant(self.activeEnvironmentId, "boss", 0);
          if (bossDefinition) {
            enemy.variantId = bossDefinition.id;
            enemy.variantLabel = bossDefinition.label;
            enemy.variantStatus = bossDefinition.status;
            self.configureEnvironmentBoss(enemy, bossDefinition);
          }
        }
      }
      return enemy;
    });
    this.enemies.forEach(function (enemy) {
      enemy.turretAngle = Math.atan2(self.player.y - enemy.y, self.player.x - enemy.x);
    });
    if (this.selectedMode === "endless" && this.enemyBase) {
      var initialGuards = Rework.enemyBase.initialGuardCount || 0;
      for (var guardIndex = 0; guardIndex < initialGuards; guardIndex += 1) {
        this.spawnBaseMinion(this.enemyBase, { guard: true, role: "baseGuard" });
      }
      if (this.siege) {
        this.spawnSiegeTurrets();
      } else if (this.worldMap.baseTurretAnchor) {
        this.spawnEndlessBaseTurret(this.worldMap.baseTurretAnchor);
      }
      if (this.spawnBaseGarrison) {
        this.spawnBaseGarrison(this.enemyBase);
      }
    }
    var hasBoss = this.enemies.some(function (enemy) { return enemy.isBoss; });
    this._levelHasBoss = hasBoss;
    if (hasBoss) {
      this.bossMeteorTimer = Config.bossMeteor.minimumInterval +
        Math.random() * (Config.bossMeteor.maximumInterval - Config.bossMeteor.minimumInterval);
      this.bossEmbers = this.createBossEmbers();
      this.bossWarParticles = this.createBossWarParticles();
      this.bossWarParticleDelay = 1.25;
      this.bossWarParticleFade = 0;
      this.bossFirePits = [];
    }
    this.bullets = [];
    this.mortarWarnings = [];
    this.bossMeteors = [];
    if (!hasBoss) {
      this.bossMeteorTimer = 0;
      this.bossEmbers = [];
      this.bossWarParticles = [];
      this.bossWarParticleDelay = 0;
      this.bossWarParticleFade = 0;
      this.bossFirePits = [];
    }
    this.muzzleFlashes = [];
    this.bossCloneTrails = [];
    this.lavaMeteors = [];
    this.lavaMeteorCooldown = 0;
    this.chainLightningFx = [];
    this.enemyHazards = [];
    this.enemyHazardSequence = 0;
    this.enemySkillFx = [];
    this.rearGuards = [];
    this.rearGuardCooldown = 0;
    this.supportAircraft = [];
    this.bossLasers = [];
    this.bounceBullets = [];
    this._objectiveDirty = true;
    this.escapeGateHintCooldown = 0;
    this.endlessKey = null;
    TankGame.Effects.reset();
    this.updateCamera(0, true);
    if (this.selectedMode === "endless" && this.worldMap && this.worldMap.isEndlessLayout) {
      // 正式启动时 rework-traps 的 resetWorld 包装会在机关生成后重新选点；
      // 这里先放一把，保证不加载机关模块的单测与降级运行也有钥匙。
      this.placeEndlessKey({ ignoreDynamic: Boolean(this.setupEnvironmentContent) });
    }
  };

  // ---------------------------------------------------------------- 无尽敌人基地（仅 endless）
  Game.prototype.createEnemyBase = function (anchor) {
    var definition = Rework.enemyBase;
    var maximum = definition.healthBase + this.endlessLevel * definition.healthPerLevel;
    return {
      type: "enemyBase",
      isBase: true,
      isStructure: true,
      team: "enemy",
      x: anchor.x,
      y: anchor.y,
      radius: definition.radius,
      collisionRadius: definition.radius,
      health: maximum,
      maxHealth: maximum,
      alive: true,
      destroyed: false,
      wreck: false,
      hitFlash: 0,
      spawnTimer: definition.spawnInterval,
      spawnInterval: definition.spawnInterval,
      ownedNormalCap: definition.maxOwnedNormals,
      spawnFlash: 0,
      lastSpawnX: anchor.x,
      lastSpawnY: anchor.y + definition.radius,
      nextSpawnIndex: 0,
      spawnCount: 0,
      suicideTimer: this.endlessLevel >= 3 ? 10 : null,
      suicideInterval: this.endlessLevel >= 3 ? 10 : null,
      engineerTimer: this.endlessLevel >= 6 ? 15 : null,
      engineerInterval: this.endlessLevel >= 6 ? 15 : null,
      destroyedTimer: 0,
      column: anchor.column,
      row: anchor.row,
      scoreValue: definition.destroyScore
    };
  };

  Game.prototype.createSiegeCitadel = function (worldMap, level) {
    var citadel = Siege && Siege.create ? Siege.create(worldMap, level) : null;
    this.siege = citadel;
    return citadel ? citadel.core : null;
  };

  Game.prototype.getBaseOwnedNormalCount = function () {
    return (this.enemies || []).filter(function (enemy) {
      return enemy && enemy.alive && enemy.baseNormal === true;
    }).length;
  };

  Game.prototype.getBaseSpawnPoint = function (base) {
    var map = this.worldMap;
    var self = this;
    var candidates = this.siege ? this.siege.spawnPoints : (map && map.enemyBaseSpawnCells);
    if (!base || !map || !candidates || !candidates.length) { return null; }
    var free = candidates.filter(function (point) {
      var probe = { x: point.x, y: point.y, radius: 23 };
      if (TankGame.Map.circleCollides(map, probe)) { return false; }
      if (self.player && self.player.alive && Math.hypot(self.player.x - point.x, self.player.y - point.y) < 70) { return false; }
      if ((self.enemies || []).some(function (enemy) {
        return enemy && enemy.alive && Math.hypot(enemy.x - point.x, enemy.y - point.y) < (enemy.radius || 23) + 23 + 8;
      })) { return false; }
      if ((self.traps || []).some(function (trap) {
        return trap && trap.alive && Math.hypot(trap.x - point.x, trap.y - point.y) < Math.max(40, (trap.radius || 16) + 20);
      })) { return false; }
      return true;
    });
    if (!free.length) { return null; }
    var point = free[base.nextSpawnIndex % free.length];
    base.nextSpawnIndex += 1;
    return point;
  };

  Game.prototype.getSiegeEngineerSpawnPoint = function () {
    if (!this.siege || !this.siege.engineerSpawnPoints) { return null; }
    var self = this;
    var points = this.siege.engineerSpawnPoints;
    for (var index = 0; index < points.length; index += 1) {
      var point = points[index];
      if (TankGame.Map.circleCollides(this.worldMap, { x: point.x, y: point.y, radius: 23 })) { continue; }
      if ((self.enemies || []).some(function (enemy) {
        return enemy && enemy.alive && Math.hypot(enemy.x - point.x, enemy.y - point.y) < (enemy.radius || 23) + 23 + 8;
      })) { continue; }
      return { x: point.x, y: point.y };
    }
    return null;
  };

  Game.prototype.spawnBaseMinion = function (base, options) {
    options = options || {};
    if (!base || !base.alive || this.selectedMode !== "endless") { return null; }
    var definition = Rework.enemyBase;
    if (!options.guard && this.getBaseOwnedNormalCount() >= definition.maxOwnedNormals) { return null; }
    var point = this.getBaseSpawnPoint(base);
    if (!point) { return null; }
    var levelConfig = this.getActiveLevelConfig() || {};
    var enemy = TankGame.Entities.createTank(point.x, point.y, "enemy");
    enemy.environmentId = this.activeEnvironmentId;
    enemy.spawnRole = options.role || "baseMinion";
    enemy.baseOwned = true;
    enemy.baseNormal = true;
    enemy.fromBase = true;
    enemy.health = levelConfig.enemyHealth !== undefined ? levelConfig.enemyHealth : (this.mode.enemyHealth || 100);
    enemy.maxHealth = enemy.health;
    enemy.bulletDamage = levelConfig.enemyDamage !== undefined ? levelConfig.enemyDamage : (this.mode.enemyDamage || 20);
    enemy.baseHealth = enemy.health;
    enemy.baseDamage = enemy.bulletDamage;
    enemy.bodyAngle = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
    enemy.turretAngle = enemy.bodyAngle;
    enemy.fireCooldown = 0.85 + (this.enemies.length % 4) * 0.2;
    TankGame.AI.initialize(enemy, this.enemies.length, Object.assign({}, this.getEnemyMode(levelConfig)));
    this.enemies.push(enemy);
    base.spawnFlash = 0.7;
    base.lastSpawnX = point.x;
    base.lastSpawnY = point.y;
    base.spawnCount += 1;
    TankGame.Effects.ring(point.x, point.y, "#ffb15c", 12, 0.55);
    TankGame.Effects.burst(point.x, point.y, "#ff9b54", 16, 150);
    if (TankGame.Audio && TankGame.Audio.play) { TankGame.Audio.play("boostPickup"); }
    return enemy;
  };

  Game.prototype.spawnEndlessBaseTurret = function (anchor, options) {
    options = options || {};
    if (this.selectedMode !== "endless" || !anchor) { return null; }
    var levelConfig = this.getActiveLevelConfig() || {};
    var enemy = TankGame.Entities.createTank(anchor.x, anchor.y, "enemy");
    enemy.environmentId = this.activeEnvironmentId;
    enemy.spawnRole = "baseTurret";
    enemy.isBaseDefense = true;
    enemy.baseOwned = true;
    enemy.baseNormal = false;
    if (options.siegeTurret) {
      enemy.siegeTurretId = options.siegeTurret.id;
      enemy.siegeTurretLabel = options.siegeTurret.label;
      enemy.isSiegeTurret = true;
      enemy.siegeTurretSpec = options.siegeTurret;
    }
    enemy.health = levelConfig.enemyHealth !== undefined ? levelConfig.enemyHealth : (this.mode.enemyHealth || 100);
    enemy.maxHealth = enemy.health;
    enemy.bulletDamage = levelConfig.enemyDamage !== undefined ? levelConfig.enemyDamage : (this.mode.enemyDamage || 20);
    enemy.baseDamage = enemy.bulletDamage;
    this.makeFixedTurret(enemy);
    enemy.bulletDamage = levelConfig.enemyDamage !== undefined ? levelConfig.enemyDamage : (this.mode.enemyDamage || 20);
    enemy.baseDamage = enemy.bulletDamage;
    var weapons = options.weaponCycle || Rework.enemyBase.turretWeaponCycle || ["bullet"];
    enemy.turretWeapon = options.weapon || weapons[(Math.max(1, this.endlessLevel) - 1) % weapons.length];
    enemy.bodyAngle = Math.PI / 2;
    enemy.turretAngle = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
    enemy.fireCooldown = 0.85;
    TankGame.AI.initialize(enemy, this.enemies.length, Object.assign({}, this.getEnemyMode(levelConfig)));
    this.enemies.push(enemy);
    if (options.siegeTurret) { options.siegeTurret.entity = enemy; }
    return enemy;
  };

  Game.prototype.spawnSiegeTurrets = function () {
    if (!this.siege || this.selectedMode !== "endless") { return []; }
    var created = [];
    this.siege.turrets.forEach(function (spec) {
      var enemy = this.spawnEndlessBaseTurret({ x: spec.x, y: spec.y }, {
        siegeTurret: spec,
        weapon: spec.weapon || null,
        weaponCycle: spec.weaponCycle || null
      });
      if (enemy) { created.push(enemy); }
    }, this);
    if (Siege && Siege.refreshNavigation) { Siege.refreshNavigation(this.siege, true); }
    return created;
  };

  Game.prototype.spawnSiegeAlarmGuards = function (citadel) {
    if (this.selectedMode !== "endless" || !citadel || !citadel.core || !citadel.core.alive) { return []; }
    var definition = Rework.siege.alarm;
    var levelConfig = this.getActiveLevelConfig() || {};
    var created = [];
    var self = this;
    for (var index = 0; index < definition.count; index += 1) {
      var basePoint = citadel.alarmSpawnPoints[index % citadel.alarmSpawnPoints.length];
      var point = null;
      for (var offsetIndex = 0; offsetIndex < citadel.alarmSpawnPoints.length && !point; offsetIndex += 1) {
        var candidate = citadel.alarmSpawnPoints[(index + offsetIndex) % citadel.alarmSpawnPoints.length];
        var blocked = TankGame.Map.circleCollides(this.worldMap, { x: candidate.x, y: candidate.y, radius: 23 }) ||
          (this.enemies || []).some(function (enemy) {
            return enemy && enemy.alive && Math.hypot(enemy.x - candidate.x, enemy.y - candidate.y) < (enemy.radius || 23) + 23 + 6;
          });
        if (!blocked) { point = candidate; }
      }
      if (!point) { point = basePoint; }
      var enemy = TankGame.Entities.createTank(point.x, point.y, "enemy");
      enemy.environmentId = this.activeEnvironmentId;
      enemy.spawnRole = "alarmGuard";
      enemy.isBaseDefense = true;
      enemy.alarmGuard = true;
      enemy.baseGarrison = false;
      enemy.baseOwned = false;
      enemy.baseNormal = false;
      enemy.fromBase = true;
      enemy.health = levelConfig.enemyHealth !== undefined ? levelConfig.enemyHealth : (this.mode.enemyHealth || 100);
      enemy.maxHealth = enemy.health;
      enemy.bulletDamage = levelConfig.enemyDamage !== undefined ? levelConfig.enemyDamage : (this.mode.enemyDamage || 20);
      enemy.baseHealth = enemy.health;
      enemy.baseDamage = enemy.bulletDamage;
      enemy.bodyAngle = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
      enemy.turretAngle = enemy.bodyAngle;
      enemy.fireCooldown = 0.9 + index * 0.28;
      TankGame.AI.initialize(enemy, this.enemies.length + index, Object.assign({}, this.getEnemyMode(levelConfig)));
      this.enemies.push(enemy);
      created.push(enemy);
      citadel.alarm.spawned += 1;
      TankGame.Effects.ring(point.x, point.y, "#ff7a62", 14, 0.6);
      TankGame.Effects.burst(point.x, point.y, "#ff9b7a", 16, 150);
    }
    if (created.length && this.fieldPopupMessage) { this.fieldPopupMessage("警报增援 · " + created.length + " 名守军出动"); }
    if (created.length && TankGame.Audio && TankGame.Audio.play) { TankGame.Audio.play("boostPickup"); }
    return created;
  };

  // 2026-12-25 晚：大要塞外围的常驻守军。它们不占基地自产普通敌坦上限（baseNormal=false），
  // 只负责在基地外围站岗；基地被毁后仍与原有守卫 / 炮台一样继续战斗。
  Game.prototype.spawnBaseGarrison = function (base) {
    if (!base || !base.alive || this.selectedMode !== "endless") { return []; }
    var definition = Rework.enemyBase;
    var count = Math.min(definition.garrisonCount || 0, (definition.garrisonOffsets || []).length);
    var levelConfig = this.getActiveLevelConfig() || {};
    var created = [];
    for (var index = 0; index < count; index += 1) {
      var offset = definition.garrisonOffsets[index];
      var x = base.x + offset.dx;
      var y = base.y + offset.dy;
      if (this.siege && this.siege.garrisonPoints && this.siege.garrisonPoints[index]) {
        x = this.siege.garrisonPoints[index].x;
        y = this.siege.garrisonPoints[index].y;
      }
      if (TankGame.Map.circleCollides(this.worldMap, { x: x, y: y, radius: 23 })) { continue; }
      var enemy = TankGame.Entities.createTank(x, y, "enemy");
      enemy.environmentId = this.activeEnvironmentId;
      enemy.spawnRole = definition.garrisonRole || "baseGarrison";
      enemy.isBaseDefense = true;
      enemy.baseGarrison = true;
      enemy.baseOwned = false;
      enemy.baseNormal = false;
      enemy.fromBase = true;
      enemy.garrisonIndex = index;
      if (this.siege) { enemy.isSiegeDefender = true; }
      enemy.health = levelConfig.enemyHealth !== undefined ? levelConfig.enemyHealth : (this.mode.enemyHealth || 100);
      enemy.maxHealth = enemy.health;
      enemy.bulletDamage = levelConfig.enemyDamage !== undefined ? levelConfig.enemyDamage : (this.mode.enemyDamage || 20);
      enemy.baseHealth = enemy.health;
      enemy.baseDamage = enemy.bulletDamage;
      enemy.bodyAngle = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
      enemy.turretAngle = enemy.bodyAngle;
      enemy.fireCooldown = 0.9 + index * 0.28;
      TankGame.AI.initialize(enemy, this.enemies.length + index, Object.assign({}, this.getEnemyMode(levelConfig)));
      this.enemies.push(enemy);
      created.push(enemy);
    }
    return created;
  };

  Game.prototype.updateEnemyBase = function (deltaTime) {
    var base = this.enemyBase;
    if (!base) { return; }
    if (this.siege && Siege && Siege.update) { Siege.update(this.siege, this, deltaTime); }
    base.hitFlash = Math.max(0, (base.hitFlash || 0) - deltaTime);
    base.spawnFlash = Math.max(0, (base.spawnFlash || 0) - deltaTime);
    if (!base.alive) {
      base.destroyedTimer = (base.destroyedTimer || 0) + deltaTime;
      return;
    }
    base.spawnTimer -= deltaTime;
    if (base.spawnTimer <= 0) {
      base.spawnTimer = base.spawnInterval;
      if (this.getBaseOwnedNormalCount() < base.ownedNormalCap) {
        this.spawnBaseMinion(base, { role: "baseMinion" });
      }
    }
    if (base.suicideInterval) {
      base.suicideTimer -= deltaTime;
      if (base.suicideTimer <= 0) {
        base.suicideTimer = base.suicideInterval;
        this.spawnBaseSpecial("suicideCar");
      }
    }
    if (base.engineerInterval) {
      base.engineerTimer -= deltaTime;
      if (base.engineerTimer <= 0) {
        base.engineerTimer = base.engineerInterval;
        this.spawnBaseSpecial("engineer");
      }
    }
  };

  // ---------------------------------------------------------------- 环境精英 / 新兵种（仅 endless）
  Game.prototype.configureEnvironmentElite = function (enemy, definition) {
    if (!enemy || !definition || !definition.activeSkill) { return; }
    var skill = definition.activeSkill;
    enemy.environmentVariant = definition;
    enemy.eliteMechanic = skill;
    enemy.variantColor = definition.color || "#ffd166";
    enemy.baseMoveSpeed = enemy.mode.enemySpeed;
    if (skill.type === "arcJump") {
      enemy.arcCooldown = 0;
    } else if (skill.type === "stealthCharge") {
      enemy.ambushCooldown = skill.cooldown;
      enemy.stealthRemaining = 0;
      enemy.stealthed = false;
    } else if (skill.type === "poisonTrail") {
      enemy.poisonTrailDropTimer = 0;
      enemy.lastTrailX = enemy.x;
      enemy.lastTrailY = enemy.y;
    } else if (skill.type === "lightningStrike") {
      enemy.stormCooldown = skill.cooldown;
    } else if (skill.type === "iceVolley") {
      enemy.iceVolleyTimer = skill.cooldown;
    } else if (skill.type === "onHitKnockback" && definition.affix && definition.affix.speedMultiplier) {
      enemy.speedMultiplier = definition.affix.speedMultiplier;
      enemy.mode.enemySpeed = enemy.baseMoveSpeed * enemy.speedMultiplier;
    }
  };

  Game.prototype.configureEnvironmentBoss = function (enemy, definition) {
    if (!enemy || !definition || !definition.activeSkill) { return; }
    var dedicated = definition.activeSkill.id;
    var general = (definition.generalSkills || []).filter(function (id) { return Rework.bossTank.skillPool.indexOf(id) !== -1; }).slice(0, 2);
    if (general.length < 2) {
      Rework.bossTank.skillPool.forEach(function (id) {
        if (general.length < 2 && general.indexOf(id) === -1) { general.push(id); }
      });
    }
    enemy.environmentVariant = definition;
    enemy.variantColor = definition.color || "#ffd166";
    enemy.boss_skills = [dedicated].concat(general);
    enemy.skill_states = {};
    enemy.boss_skills.forEach(function (skillId) {
      enemy.skill_states[skillId] = { state: "ready", timer: 0, phase: "ready" };
    });
    enemy.skillCursor = 0;
    enemy.skillDecisionTimer = Rework.bossTank.skillDecisionDelay;
    enemy.active_skill = null;
  };

  Game.prototype.updateEnvironmentElite = function (enemy, deltaTime) {
    var skill = enemy.eliteMechanic;
    if (!skill) { return; }
    if (skill.type === "arcJump") {
      enemy.arcCooldown = Math.max(0, (enemy.arcCooldown || 0) - deltaTime);
    } else if (skill.type === "overload") {
      enemy.overloadActive = enemy.maxHealth > 0 && enemy.health < enemy.maxHealth * skill.healthThreshold;
    } else if (skill.type === "stealthCharge") {
      enemy.ambushCooldown = Math.max(0, (enemy.ambushCooldown || 0) - deltaTime);
      if (enemy.stealthed) {
        enemy.stealthRemaining -= deltaTime;
        if (enemy.stealthRemaining <= 0) {
          enemy.stealthed = false;
          enemy.stealthRemaining = 0;
          enemy.mode.enemySpeed = enemy.baseMoveSpeed;
        }
      }
      if (!enemy.stealthed && enemy.ambushCooldown <= 0) {
        enemy.stealthed = true;
        enemy.stealthRemaining = skill.stealthDuration;
        enemy.ambushCooldown = skill.cooldown;
        enemy.mode.enemySpeed = enemy.baseMoveSpeed * skill.speedMultiplier;
        enemy.aiState = TankGame.AI.states.CHASE;
        enemy.pathTimer = 0;
        enemy.path = [];
        enemy.pathIndex = 0;
        TankGame.Effects.burst(enemy.x, enemy.y, "#79d9d2", 18, 150);
      }
    } else if (skill.type === "poisonTrail") {
      var moved = Math.hypot(enemy.x - (enemy.lastTrailX || enemy.x), enemy.y - (enemy.lastTrailY || enemy.y));
      enemy.poisonTrailDropTimer = Math.max(0, (enemy.poisonTrailDropTimer || 0) - deltaTime);
      if (moved >= 8 && enemy.poisonTrailDropTimer <= 0) {
        enemy.poisonTrailDropTimer = skill.dropInterval;
        enemy.lastTrailX = enemy.x;
        enemy.lastTrailY = enemy.y;
        this.addEnemyHazard({
          type: "poisonTrail", x: enemy.x, y: enemy.y, radius: skill.radius,
          duration: skill.duration, remaining: skill.duration, tickInterval: skill.tickInterval,
          tickTimer: skill.tickInterval, damage: skill.damage, sourceEnemy: enemy
        });
      }
    } else if (skill.type === "lightningStrike") {
      enemy.stormCooldown = Math.max(0, (enemy.stormCooldown || 0) - deltaTime);
      if (enemy.stormCooldown <= 0 && this.player.alive) {
        enemy.stormCooldown = skill.cooldown;
        this.addEnemyHazard({
          type: "lightningStrike", x: this.player.x, y: this.player.y, radius: skill.radius,
          delay: skill.warning, once: true, damage: skill.damage, sourceEnemy: enemy, color: "#ffe66d"
        });
      }
    } else if (skill.type === "iceVolley") {
      enemy.iceVolleyTimer = Math.max(0, (enemy.iceVolleyTimer || 0) - deltaTime);
      if (enemy.iceVolleyTimer <= 0 && this.player.alive) {
        enemy.iceVolleyTimer = skill.cooldown;
        this.spawnEliteIceVolley(enemy, skill);
      }
    }
  };

  Game.prototype.spawnEliteIceVolley = function (enemy, skill) {
    var aim = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
    var muzzleDistance = TankGame.Entities.getMuzzleDistance(enemy);
    for (var index = 0; index < skill.count; index += 1) {
      var ratio = skill.count > 1 ? index / (skill.count - 1) * 2 - 1 : 0;
      var angle = aim + ratio * skill.halfSpreadRadians;
      var bullet = TankGame.Entities.createBullet(enemy.x + Math.cos(angle) * muzzleDistance, enemy.y + Math.sin(angle) * muzzleDistance, angle, "enemy");
      bullet.iceShard = true;
      bullet.damage = skill.damage;
      bullet.speed = skill.speed;
      bullet.radius = 7;
      bullet.lifetime = 2.4;
      bullet.sourceEnemy = enemy;
      bullet.eliteSkillProjectile = true;
      this.bullets.push(bullet);
    }
    TankGame.Effects.burst(enemy.x, enemy.y, "#d9fbff", 18, 160);
    TankGame.Audio.play("enemyShoot");
  };

  Game.prototype.applyEnemySlow = function (multiplier, duration) {
    if (this.applyPlayerSlow) { this.applyPlayerSlow(multiplier, duration); return; }
    var player = this.player;
    if (!player) { return; }
    player.slowMultiplier = player.slowTimer > 0 ? Math.min(player.slowMultiplier || 1, multiplier) : multiplier;
    player.slowTimer = Math.max(player.slowTimer || 0, duration);
  };

  Game.prototype.applyEnemyEliteOnHit = function (source, finalDamage, bullet) {
    if (!this.player.alive) { return; }
    if (bullet && bullet.slowMultiplier) {
      this.applyEnemySlow(bullet.slowMultiplier, bullet.slowDuration || 0.8);
    }
    if (!source || !source.eliteMechanic) { return; }
    var skill = source.eliteMechanic;
    if (skill.type === "arcJump") {
      if (bullet && bullet.eliteArcSource === source) { this.triggerArcJump(source, this.player, finalDamage); }
    } else if (skill.type === "onHitPoison") {
      var player = this.player;
      player.eliteVenomTimer = Math.max(player.eliteVenomTimer || 0, skill.duration);
      if (!(player.eliteVenomTickTimer > 0)) { player.eliteVenomTickTimer = skill.tickInterval; }
      player.eliteVenomDamage = skill.damagePerSecond;
    } else if (skill.type === "onHitSlow") {
      this.applyEnemySlow(skill.slowMultiplier, skill.slowDuration);
    } else if (skill.type === "onHitKnockback") {
      this.knockbackPlayer(Math.atan2(this.player.y - source.y, this.player.x - source.x), skill.knockback);
    } else if (skill.type === "iceVolley" && bullet && bullet.iceShard) {
      this.applyEnemySlow(skill.slowMultiplier, skill.slowDuration);
    }
  };

  Game.prototype.triggerArcJump = function (source, primary, finalDamage) {
    var skill = source.eliteMechanic || { range: 180, damageRatio: 0.5 };
    var candidates = [this.player].concat(this.remotePlayers || []).filter(function (target) {
      return target && target.alive && target !== primary && Math.hypot(target.x - primary.x, target.y - primary.y) <= skill.range;
    });
    candidates.sort(function (a, b) {
      return Math.hypot(a.x - primary.x, a.y - primary.y) - Math.hypot(b.x - primary.x, b.y - primary.y);
    });
    // 单人无尽只有玩家一个受击目标；没有“另一目标”时电弧回跳原目标，保证词条在单人可体验。
    var target = candidates[0] || primary;
    var damage = Math.max(0, Number(finalDamage) || 0) * skill.damageRatio;
    if (target === this.player) {
      this.damagePlayerFromSpecial(damage, primary.x, primary.y, { source: "arcElite" });
    }
    this.enemySkillFx.push({
      type: "arc", color: "#6ef4ff", life: 0.3, maxLife: 0.3,
      points: [{ x: primary.x, y: primary.y }, { x: target.x, y: target.y }]
    });
  };

  Game.prototype.onEnemyDefeated = function (enemy, options) {
    if (!enemy || enemy._defeatHandled) { return; }
    enemy._defeatHandled = true;
    if (enemy.unitType === "suicideCar") { this.explodeSuicideCar(enemy, options); }
    if (enemy.variantId === "darkTunnel.elite.gas" && enemy.eliteMechanic) {
      var gas = enemy.eliteMechanic;
      this.addEnemyHazard({
        type: "gasCloud", x: enemy.x, y: enemy.y, radius: gas.radius,
        duration: gas.duration, remaining: gas.duration, tickInterval: gas.tickInterval,
        tickTimer: gas.tickInterval, damage: gas.damage, sourceEnemy: enemy
      });
    }
  };

  Game.prototype.spawnBaseSpecial = function (unitType) {
    var base = this.enemyBase;
    if (!base || !base.alive || this.selectedMode !== "endless") { return null; }
    if (this.enemies.some(function (enemy) { return enemy && enemy.alive && enemy.unitType === unitType; })) { return null; }
    var point = null;
    if (unitType === "engineer" && this.siege) {
      point = this.getSiegeEngineerSpawnPoint();
      if (!point) { return null; }
    } else {
      point = this.getBaseSpawnPoint(base);
    }
    if (!point) { return null; }
    var levelConfig = this.getActiveLevelConfig() || {};
    var enemy = TankGame.Entities.createTank(point.x, point.y, "enemy");
    enemy.environmentId = this.activeEnvironmentId;
    enemy.spawnRole = unitType;
    enemy.unitType = unitType;
    enemy.baseOwned = true;
    enemy.baseNormal = false;
    enemy.fromBase = true;
    enemy.bodyAngle = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
    enemy.turretAngle = enemy.bodyAngle;
    enemy.mode = Object.assign({}, this.getEnemyMode(levelConfig));
    enemy.mode.enemySpeed = unitType === "suicideCar" ? 260 : 120;
    enemy.health = unitType === "suicideCar" ? 60 : 180;
    enemy.maxHealth = enemy.health;
    enemy.bulletDamage = 0;
    enemy.baseHealth = enemy.health;
    enemy.fireCooldown = 9999;
    if (unitType === "suicideCar") {
      enemy.isSuicideCar = true;
      enemy.radius = 18;
      enemy.visualScale = 1;
      enemy.explosionRadius = 80;
      enemy.explosionDamage = 20;
    } else {
      enemy.isEngineer = true;
      enemy.priorityTarget = true;
      enemy.radius = 22;
      enemy.visualScale = 1;
      enemy.repairAuraRadius = 180;
      enemy.baseRepairPerSecond = 20;
      enemy.allyRepairPerSecond = 5;
      enemy.repairTargets = [];
    }
    this.enemies.push(enemy);
    base.spawnFlash = 0.7;
    base.lastSpawnX = point.x;
    base.lastSpawnY = point.y;
    base.spawnCount += 1;
    TankGame.Effects.ring(point.x, point.y, unitType === "suicideCar" ? "#ff715c" : "#8cf6c3", 12, 0.6);
    TankGame.Effects.burst(point.x, point.y, unitType === "suicideCar" ? "#ff8a65" : "#8cf6c3", 18, 160);
    if (TankGame.Audio && TankGame.Audio.play) { TankGame.Audio.play("boostPickup"); }
    return enemy;
  };

  Game.prototype.moveSpecialUnitToward = function (enemy, targetX, targetY, speed, deltaTime) {
    var dx = targetX - enemy.x;
    var dy = targetY - enemy.y;
    var distance = Math.hypot(dx, dy);
    if (distance < 0.001) { return false; }
    var angle = Math.atan2(dy, dx);
    enemy.bodyAngle = angle;
    enemy.turretAngle = angle;
    var step = Math.min(distance, speed * deltaTime);
    var moved = false;
    var nextX = enemy.x + Math.cos(angle) * step;
    var nextY = enemy.y + Math.sin(angle) * step;
    var occupied = function (self, x, y) {
      return self.enemies.some(function (other) {
        return other !== enemy && other.alive && Math.hypot(other.x - x, other.y - y) < (other.radius || 23) + enemy.radius + 3;
      });
    };
    if (!TankGame.Map.circleCollides(this.worldMap, { x: nextX, y: enemy.y, radius: enemy.radius }) &&
        !occupied(this, nextX, enemy.y)) {
      enemy.x = nextX;
      moved = true;
    }
    if (!TankGame.Map.circleCollides(this.worldMap, { x: enemy.x, y: nextY, radius: enemy.radius }) &&
        !occupied(this, enemy.x, nextY)) {
      enemy.y = nextY;
      moved = true;
    }
    return moved;
  };

  Game.prototype.explodeSuicideCar = function (enemy, options) {
    if (!enemy || enemy.exploded) { return false; }
    enemy.exploded = true;
    var radius = enemy.explosionRadius || 80;
    var damage = enemy.explosionDamage || 20;
    if (this.player && this.player.alive && Math.hypot(this.player.x - enemy.x, this.player.y - enemy.y) <= radius) {
      this.damagePlayerFromSpecial(damage, enemy.x, enemy.y, { source: "suicideCar" });
    }
    TankGame.Effects.ring(enemy.x, enemy.y, "#ff8a3d", 24, 0.42);
    TankGame.Effects.burst(enemy.x, enemy.y, "#ffb15c", 44, 260);
    TankGame.Effects.burst(enemy.x, enemy.y, "#ff4d24", 26, 200);
    this.shake = Math.max(this.shake || 0, 10);
    if (TankGame.Audio && TankGame.Audio.play) { TankGame.Audio.play("explode"); }
    return true;
  };

  Game.prototype.updateSpecialBaseUnits = function (deltaTime) {
    var self = this;
    this.enemies.forEach(function (enemy) {
      if (!enemy || !enemy.alive) { return; }
      if (enemy.isSuicideCar) {
        var player = self.player;
        if (!player || !player.alive) { return; }
        var distanceToPlayer = Math.hypot(player.x - enemy.x, player.y - enemy.y);
        if (distanceToPlayer <= enemy.radius + (player.radius || 23) + 2) {
          self.explodeSuicideCar(enemy, { contact: true });
          enemy.alive = false;
          enemy.wreck = true;
          enemy.wreckLife = 2;
          enemy.wreckParticles = self.createWreckParticles(enemy);
          enemy._killRewarded = true;
          return;
        }
        self.moveSpecialUnitToward(enemy, player.x, player.y, enemy.mode.enemySpeed || 260, deltaTime);
        if (Math.hypot(player.x - enemy.x, player.y - enemy.y) <= enemy.radius + (player.radius || 23) + 2) {
          self.explodeSuicideCar(enemy, { contact: true });
          enemy.alive = false;
          enemy.wreck = true;
          enemy.wreckLife = 2;
          enemy.wreckParticles = self.createWreckParticles(enemy);
          enemy._killRewarded = true;
        }
      } else if (enemy.isEngineer) {
        var base = self.enemyBase;
        if (base && base.alive) {
          var baseDistance = Math.hypot(base.x - enemy.x, base.y - enemy.y);
          if (baseDistance > 135) {
            self.moveSpecialUnitToward(enemy, base.x, base.y, enemy.mode.enemySpeed || 120, deltaTime);
          } else if (base.health < base.maxHealth) {
            base.health = Math.min(base.maxHealth, base.health + enemy.baseRepairPerSecond * deltaTime);
            base.repairedByEngineer = (base.repairedByEngineer || 0) + enemy.baseRepairPerSecond * deltaTime;
          }
        }
        enemy.repairTargets = [];
        self.enemies.forEach(function (ally) {
          if (!ally || ally === enemy || !ally.alive || ally.team !== "enemy") { return; }
          if (Math.hypot(ally.x - enemy.x, ally.y - enemy.y) > enemy.repairAuraRadius) { return; }
          if (ally.health < ally.maxHealth) {
            var before = ally.health;
            ally.health = Math.min(ally.maxHealth, ally.health + enemy.allyRepairPerSecond * deltaTime);
            enemy.repairedAmount = (enemy.repairedAmount || 0) + (ally.health - before);
            enemy.repairTargets.push(ally);
          }
        });
      }
    });
  };

  Game.prototype.addEnemyHazard = function (definition) {
    var hazard = Object.assign({
      id: ++this.enemyHazardSequence,
      delay: 0,
      remaining: definition.duration || 0,
      tickInterval: 0.5,
      tickTimer: 0.5,
      ticksDone: 0,
      once: false,
      alive: true,
      activated: false
    }, definition);
    if (hazard.duration !== undefined && hazard.remaining === undefined) { hazard.remaining = hazard.duration; }
    this.enemyHazards.push(hazard);
    return hazard;
  };

  Game.prototype.applyEnemyHazardPulse = function (hazard) {
    var player = this.player;
    if (!player || !player.alive) { return false; }
    var inside = Math.hypot(player.x - hazard.x, player.y - hazard.y) <= hazard.radius;
    if (inside && hazard.damage > 0) {
      var isDot = ["gasCloud", "poisonTrail", "emStorm", "gasEruption"].indexOf(hazard.type) !== -1;
      this.damagePlayerFromSpecial(hazard.damage, hazard.x, hazard.y, {
        dot: isDot,
        electromagnetic: hazard.type === "emStorm"
      });
      if (hazard.slowMultiplier && player.alive) { this.applyEnemySlow(hazard.slowMultiplier, hazard.slowDuration || 0.8); }
    }
    var colors = {
      gasCloud: "#b6e36d", poisonTrail: "#a7f26b", lightningStrike: "#ffe66d",
      fallingRock: "#e2c282", gasEruption: "#b6e36d", emStorm: "#5cecff", iceRain: "#d9fbff"
    };
    var color = hazard.color || colors[hazard.type] || "#ffb15c";
    TankGame.Effects.burst(hazard.x, hazard.y, color, hazard.once ? 22 : 8, hazard.once ? 190 : 90);
    if (hazard.once) { TankGame.Effects.ring(hazard.x, hazard.y, color, 18, 0.36); }
    return inside;
  };

  Game.prototype.updateEnemyHazards = function (deltaTime) {
    var self = this;
    this.enemyHazards.forEach(function (hazard) {
      if (!hazard.alive) { return; }
      var activeDelta = deltaTime;
      if (hazard.delay > 0) {
        hazard.delay -= deltaTime;
        if (hazard.delay > 0) { return; }
        hazard.activated = true;
        activeDelta = Math.max(0, -hazard.delay);
        hazard.delay = 0;
      }
      if (hazard.once) {
        self.applyEnemyHazardPulse(hazard);
        hazard.alive = false;
        return;
      }
      hazard.remaining -= activeDelta;
      hazard.tickTimer -= activeDelta;
      var duration = hazard.duration || 0;
      var elapsed = Math.min(duration, Math.max(0, duration - hazard.remaining));
      var targetTicks = Math.min(Math.floor(duration / hazard.tickInterval + 0.000001), Math.floor(elapsed / hazard.tickInterval + 0.000001));
      while ((hazard.ticksDone || 0) < targetTicks) {
        hazard.ticksDone = (hazard.ticksDone || 0) + 1;
        self.applyEnemyHazardPulse(hazard);
      }
      if (hazard.remaining <= 0.000001) { hazard.alive = false; }
    });
    this.enemyHazards = this.enemyHazards.filter(function (hazard) { return hazard.alive; });
  };

  Game.prototype.updateEnvironmentEliteEffects = function (deltaTime) {
    var player = this.player;
    if (player && player.alive && player.eliteVenomTimer > 0) {
      player.eliteVenomTimer -= deltaTime;
      player.eliteVenomTickTimer -= deltaTime;
      while (player.eliteVenomTickTimer <= 0.000001 && player.eliteVenomTimer >= -0.000001 && player.alive) {
        player.eliteVenomTickTimer += 1;
        this.damagePlayerFromSpecial(player.eliteVenomDamage || 2, player.x, player.y, { dot: true, source: "venomElite" });
      }
      if (player.eliteVenomTimer <= 0) {
        player.eliteVenomTimer = 0;
        player.eliteVenomTickTimer = 0;
      }
    }
    this.enemySkillFx.forEach(function (effect) { effect.life -= deltaTime; });
    this.enemySkillFx = this.enemySkillFx.filter(function (effect) { return effect.life > 0; });
  };

  // ---------------------------------------------------------------- 无尽胜利规则（仅 endless）
  // 普通关：随机钥匙 → 回出生点；BOSS 关：击败 BOSS → 逃生通道开启 → 进入通道。
  Game.prototype.placeEndlessKey = function (options) {
    options = options || {};
    var map = this.worldMap;
    this.endlessKey = null;
    if (!map || !map.isEndlessLayout || map.isBossMap) {
      if (map) { map.key = null; }
      return null;
    }
    var candidates = map.keyCandidates && map.keyCandidates.length ? map.keyCandidates : TankGame.Map.getEndlessKeyCandidates(map);
    if (!candidates.length) { map.key = null; return null; }
    var traps = options.ignoreDynamic ? [] : (this.traps || []);
    var cans = options.ignoreDynamic ? [] : (this.energyCans || []);
    var enemies = options.ignoreDynamic ? [] : (this.enemies || []);
    var base = map.enemyBaseAnchor || null;
    var isFree = function (point) {
      if (TankGame.Map.circleCollides(map, { x: point.x, y: point.y, radius: 28 })) { return false; }
      if (traps.some(function (trap) {
        if (!trap || trap.broken === true) { return false; }
        return Math.hypot(trap.x - point.x, trap.y - point.y) < Math.max(76, (trap.radius || 30) + 36);
      })) { return false; }
      if (cans.some(function (can) {
        return can && can.alive !== false && Math.hypot((can.x || 0) + (can.width || 0) / 2 - point.x, (can.y || 0) + (can.height || 0) / 2 - point.y) < 90;
      })) { return false; }
      if (enemies.some(function (enemy) {
        return enemy && enemy.alive && Math.hypot(enemy.x - point.x, enemy.y - point.y) < 130;
      })) { return false; }
      if (base && Math.hypot(base.x - point.x, base.y - point.y) < 300) { return false; }
      return true;
    };
    var start = Math.floor(Math.random() * candidates.length);
    var stride = candidates.length > 1 ? candidates.length - 1 : 1;
    for (var attempt = 0; attempt < Math.min(candidates.length, 240); attempt += 1) {
      var point = candidates[(start + attempt * stride) % candidates.length];
      if (!isFree(point)) { continue; }
      map.key = { x: point.x, y: point.y, radius: 28, active: true, picked: false, column: point.column, row: point.row, zoneId: point.zoneId };
      this.endlessKey = map.key;
      return map.key;
    }
    map.key = null;
    return null;
  };

  Game.prototype.getEndlessObjectiveText = function () {
    if (this.selectedMode !== "endless" || !this.worldMap || !this.worldMap.isEndlessLayout) { return ""; }
    if (this.worldMap.isBossMap) {
      var gate = this.worldMap.escapeGate;
      return gate && gate.open ? "进入逃生通道" : "击败 BOSS 开启逃生通道";
    }
    var key = this.worldMap.key;
    if (!key || !key.active) { return "寻找钥匙"; }
    return key.picked ? "已取得钥匙 · 返回出生点" : "寻找钥匙";
  };

  Game.prototype.updateEndlessObjectives = function (deltaTime) {
    if (this.selectedMode !== "endless" || !this.worldMap || !this.worldMap.isEndlessLayout || !this.player) { return false; }
    var map = this.worldMap;
    var player = this.player;
    if (map.isBossMap) {
      var gate = map.escapeGate;
      if (!gate) { return false; }
      if (gate.open) {
        gate.animation = Math.min(1, (gate.animation || 0) + deltaTime * 2.8);
        if (player.alive && Math.hypot(player.x - gate.x, player.y - gate.y) <= gate.radius) {
          this.completeLevel();
          return true;
        }
        return false;
      }
      var bossAlive = (this.enemies || []).some(function (enemy) { return enemy && enemy.alive && enemy.isBoss; });
      if (!bossAlive) {
        gate.open = true;
        gate.locked = false;
        gate.animation = 0.001;
        this._objectiveDirty = true;
        this.fieldPopupMessage && this.fieldPopupMessage("逃生通道已开启 · 进入通道撤离");
        TankGame.Effects.ring(gate.x, gate.y, "#8cf6c3", 26, 0.8);
        TankGame.Effects.burst(gate.x, gate.y, "#8cf6c3", 36, 240);
        TankGame.Audio.play("levelClear");
        return false;
      }
      this.escapeGateHintCooldown = Math.max(0, (this.escapeGateHintCooldown || 0) - deltaTime);
      if (player.alive && Math.hypot(player.x - gate.x, player.y - gate.y) <= gate.radius + (player.radius || 23) + 2 && this.escapeGateHintCooldown <= 0) {
        this.escapeGateHintCooldown = 1.1;
        this.fieldPopupMessage && this.fieldPopupMessage("击败 BOSS 才能开启");
      }
      return false;
    }
    var key = map.key;
    if (!key || !key.active) { return false; }
    if (!key.picked && player.alive && Math.hypot(player.x - key.x, player.y - key.y) <= 28) {
      key.picked = true;
      this._objectiveDirty = true;
      this.fieldPopupMessage && this.fieldPopupMessage("已取得钥匙 · 返回出生点");
      TankGame.Effects.ring(key.x, key.y, "#ffd166", 18, 0.55);
      TankGame.Effects.burst(key.x, key.y, "#ffe9a8", 24, 180);
      TankGame.Audio.play("boostPickup");
    }
    if (key.picked && player.alive && Math.hypot(player.x - map.playerSpawn.x, player.y - map.playerSpawn.y) <= 90) {
      this.completeLevel();
      return true;
    }
    return false;
  };

  Game.prototype.updateLevelMusic = function () {
    var bossMusicActive = Boolean(this._levelHasBoss) || this.selectedMode === "brave";
    var track = bossMusicActive ? Config.bossBackgroundMusic :
      (this.selectedMode === "challenge" ? Config.challengeBackgroundMusic : Config.backgroundMusic);
    // 场景专属 BGM（2026-12-31）：环境有专属曲时覆盖模式默认选曲——无尽/爆破按层循环环境，
    // 挑战模式随机环境；BOSS 主题仍然优先，场景曲不抢 BOSS 出场。
    var environmentTracks = Config.environmentBackgroundMusic || {};
    var environmentId = this.activeEnvironmentId;
    if (!bossMusicActive && environmentId && environmentTracks[environmentId]) {
      track = environmentTracks[environmentId];
    }
    if (TankGame.Audio.setMusicTrack) {
      TankGame.Audio.setMusicTrack(track, false);
    }
  };

Game.prototype.beginLevel = function () {
    var boss = this.findLevelBoss();
    this.input.reset();
    if (boss && TankGame.BossCinematic) {
      this.countdown = 0;
      this.countdownTick = 0;
      this.cinematic = new TankGame.BossCinematic(this, boss);
      boss.fireCooldown = Math.max(boss.fireCooldown || 0, 1.25);
      if (TankGame.Audio.setMusicTrack) {
        TankGame.Audio.setMusicTrack(Config.bossBackgroundMusic, false);
      }
      this.setState(Config.states.CINEMATIC);
      if (TankGame.Audio.startCinematicAudio) { TankGame.Audio.startCinematicAudio(); }
      return;
    }
    this.countdown = 3;
    this.countdownTick = 4;
    this.setState(Config.states.COUNTDOWN);
    TankGame.Audio.play("begin");
  };

Game.prototype.start = function () {
    this.elapsed = 0;
    this.mapRunSeed = this.onlineRoom && this.onlineRoom.seed ? this.onlineRoom.seed : (Date.now() ^ Math.floor(Math.random() * 0xFFFFFFFF)) >>> 0;
    this.challengeLevel = 1;
    this.challengeEnvironmentId = null;
    this.activeEnvironmentId = null;
    this.braveLevel = 1;
    if (this.selectedMode === "brave") {
      this.braveRevives = 0;
      this.braveLevelDamaged = false;
      this.braveReviveParticles = [];
    }
    if (this.selectedMode === "endless" || this.selectedMode === "blast") { this.resetEndlessRun(); }
    this.lastCompletedLevel = 0;
    this.resultLevel = 1;
    this.partsReward = 0;
    this.partsTotalReward = 0;
    this.partsGrantedTotal = 0;
    this.challengeStagesCleared = 0;
    this.endlessStagesCleared = 0;
    this.braveStagesCleared = 0;
    this.blastExtracted = false;
    this.blastExtractionAvailable = false;
    this.activateRunShop();
    this.input.reset();
    this.resetWorld(false);
    if (this.selectedMode === "online" && this.onlineRoom) {
      this.onlineClockStart = Number(this.onlineRoom.roundStartedAt) || this.getOnlineNow();
      this.onlineCombatStart = Number(this.onlineRoom.combatStartedAt) || (this.onlineClockStart + 3000);
      this.onlineNextSupplyAt = this.onlineCombatStart + 3500;
      this.onlineLastAbsolute = this.getOnlineNow();
    }
    this.updateLevelMusic();
    this.beginLevel();
  };

  Game.prototype.startNextEndlessLevel = function () {
    if ((this.selectedMode !== "endless" && this.selectedMode !== "blast") || this.state !== Config.states.REWARD) { return; }
    this.endlessLevel += 1;
    this.blastExtractionAvailable = false;
    this.endlessTemp = {
      repair: this.endlessNextTemp.repair,
      shield: this.endlessNextTemp.shield,
      rapid: this.endlessNextTemp.rapid,
      perspective: this.endlessNextTemp.perspective
    };
    this.endlessNextTemp = { repair: false, shield: false, rapid: false, perspective: false };
    this.input.reset();
    this.resetWorld(true);
    this.updateLevelMusic();
    this.beginLevel();
  };

  Game.prototype.startNextChallengeLevel = function () {
    if (this.state !== Config.states.LEVEL_CLEAR || this.challengeLevel >= this.maxChallengeLevel) { return; }
    this.challengeLevel += 1;
    this.challengeEnvironmentId = null;
    this.input.reset();
    this.resetWorld(true);
    this.updateLevelMusic();
    this.beginLevel();
  };

  Game.prototype.startNextBraveLevel = function () {
    if (this.selectedMode !== "brave" || this.state !== Config.states.LEVEL_CLEAR) { return; }
    this.braveLevel += 1;
    this.input.reset();
    this.resetWorld(true);
    this.updateLevelMusic();
    this.beginLevel();
  };

  Game.prototype.pause = function () {
    if (this.selectedMode === "online") { return; }
    if (this.state === Config.states.PLAYING) { this.setState(Config.states.PAUSED); }
  };

  Game.prototype.resume = function () {
    if (this.selectedMode === "online") { return; }
    if (this.state === Config.states.PAUSED) { this.setState(Config.states.PLAYING); }
  };

  Game.prototype.reset = function () {
    this.elapsed = 0;
    this.challengeLevel = 1;
    this.challengeEnvironmentId = null;
    this.activeEnvironmentId = null;
    this.braveLevel = 1;
    if (this.selectedMode === "brave") {
      this.braveRevives = 0;
      this.braveLevelDamaged = false;
      this.braveReviveParticles = [];
    }
    if (this.selectedMode === "endless" || this.selectedMode === "blast") { this.resetEndlessRun(); }
    this.endlessLevel = 1;
    this.lastCompletedLevel = 0;
    this.input.reset();
    this.resetWorld(false);
    this.updateLevelMusic();
    this.setState(Config.states.MENU);
    if (this.selectedMode === "online") { this.setMode("normal"); this.onlineRoom = null; this.remotePlayers = []; }
  };

  Game.prototype.update = function (deltaTime) {
    var self = this;
    if (this.state === Config.states.CINEMATIC) {
      if (!this.cinematic || this.cinematic.update(deltaTime)) { this.finishBossCinematic(); }
      return;
    }
    this.updateTargetMark();
    if (this.state === Config.states.COUNTDOWN) {
      if (this.selectedMode === "online" && this.onlineCombatStart) {
        this.countdown = Math.max(0, (this.onlineCombatStart - this.getOnlineNow()) / 1000);
        if (this.countdown <= 0) {
          this.setState(Config.states.PLAYING);
          TankGame.Audio.play("go");
        }
      } else {
        this.updateCountdown(deltaTime);
      }
      this.updateCamera(deltaTime, false);
      TankGame.Effects.update(deltaTime);
      return;
    }
    if (this.state !== Config.states.PLAYING) {
      this.updateCamera(deltaTime, false);
      return;
    }
    if (this.selectedMode === "online") { this.syncOnlineClock(); }
    this.elapsed += deltaTime;
    if (this.selectedMode === "online") {
      var absoluteNow = this.getOnlineNow();
      if (this.onlineCombatStart) { this.elapsed = Math.max(0, (absoluteNow - this.onlineCombatStart) / 1000); }
      if (!this.player.ghost) { this.player.survivalTime = this.elapsed; }
      this.onlineLastAbsolute = absoluteNow;
    }
    this.levelElapsed += deltaTime;
    if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - deltaTime);
      if (this.comboTimer === 0) { this.comboCount = 0; }
    }
    this.updateWrecks(deltaTime);
    if (this.runShop.healing && this.player.alive) {
      this.shopHealingTimer -= deltaTime;
      if (this.shopHealingTimer <= 0) {
        this.shopHealingTimer += 10;
        this.player.health = Math.min(this.player.maxHealth, this.player.health + 100 * this.runShop.healing);
      }
    }
    this.updateBossCloneTrails(deltaTime);
    this.updateRearGuards(deltaTime);
    this.updateSupportAircraft(deltaTime);
    if (this.player.alive) {
      if (!(this.player.stunTimer > 0)) {
        TankGame.Entities.updatePlayer(this.player, this.input, this.worldMap, deltaTime,
          this.selectedMode === "online" ? (this.enemies || []).concat(this.remotePlayers || []) : this.enemies, function (obstacle) {
          if (!self.player.paradiseMade || !obstacle || obstacle.kind === undefined) { return; }
          if (self.onFieldWallBroken) { self.onFieldWallBroken(obstacle); }
          TankGame.Effects.wallBreak(obstacle.x + obstacle.width / 2, obstacle.y + obstacle.height / 2, obstacle.kind, 1);
          TankGame.Map.removeObstacle(self.worldMap, obstacle);
        });
      }
      this.updateVoidWalker(deltaTime);
      if (this.selectedMode === "online") { this.syncOnlineClock(); }
      this.player.invulnerable = Math.max(0, this.player.invulnerable - deltaTime);
      this.player.reviveShieldTimer = Math.max(0, (this.player.reviveShieldTimer || 0) - deltaTime);
      if (this.player.reviveShieldTimer <= 0) { this.braveReviveParticles = []; }
      if (!this.player.levelShield && this.selectedMode !== "online") {
        this.player.shieldTimer = Math.max(0, (this.player.shieldTimer || 0) - deltaTime);
        if (this.player.shieldTimer <= 0) { this.player.shieldCharges = 0; }
      }
      if (!this.player.levelRapid && this.selectedMode !== "online") { this.player.rapidTimer = Math.max(0, (this.player.rapidTimer || 0) - deltaTime); }
      if (!this.player.levelPerspective && this.selectedMode !== "online") { this.player.perspectiveTimer = Math.max(0, (this.player.perspectiveTimer || 0) - deltaTime); }
      this.updateTracks(deltaTime);
    }
    this.updateSupplies(deltaTime);
    this.updateJammer(deltaTime);
    this.jammerFlash = Math.max(0, (this.jammerFlash || 0) - deltaTime);
    this.updateBossEnemies(deltaTime);
    this.updateEliteEnemies(deltaTime);
    this.updateEnemyBase(deltaTime);
    this.updateSpecialBaseUnits(deltaTime);
    this.updateEnemyHazards(deltaTime);
    this.updateEnvironmentEliteEffects(deltaTime);
    this.updateBossBattleEffects(deltaTime);
    this.updateFireHazards(deltaTime);
    this.updateCombat(deltaTime);
    this.updateSkinEffects(deltaTime);
    this.updateMortarWarnings(deltaTime);
    TankGame.AI.update(this, deltaTime);
    TankGame.Effects.update(deltaTime);
    this.updatePlayerLifeCycle(deltaTime);
    this.updateCamera(deltaTime, false);
    if (this.state === Config.states.PLAYING && this.selectedMode !== "online") {
      if (this.selectedMode === "endless") {
        // 无尽不再“清光敌人即过关”：普通关看钥匙 + 出生点，BOSS 关看通道。
        this.updateEndlessObjectives(deltaTime);
      } else if (!this.enemies.some(function (enemy) { return enemy.alive && !enemy.isDrone; })) {
        this.completeLevel();
      }
    }
  };

  Game.prototype.updateCountdown = function (deltaTime) {
    this.countdown -= deltaTime;
    var tick = Math.ceil(this.countdown);
    if (tick !== this.countdownTick && tick > 0) {
      this.countdownTick = tick;
      TankGame.Audio.play("count");
    }
    if (this.countdown <= 0) {
      this.countdown = 0;
      this.setState(Config.states.PLAYING);
      TankGame.Audio.play("go");
    }
  };

  Game.prototype.getCountdownDisplay = function () {
    return this.countdown > 0.3 ? String(Math.ceil(Math.max(0, this.countdown))) : "GO";
  };

  Game.prototype.updatePlayerLifeCycle = function (deltaTime) {
    if (this.player.alive) { return; }
    if (this.selectedMode === "online") {
      if (!this.player.deathAt) { this.player.deathAt = this.getOnlineNow(); }
      this.player.ghost = true;
      this.player.alive = true;
      this.player.health = 0;
      this.playerDeathHandled = true;
      this.bullets = this.bullets.filter(function (bullet) { return bullet.remote; });
      return;
    }
    if (this.selectedMode === "brave" && this.braveRevives > 0) {
      this.braveRevives -= 1;
      this.reviveBravePlayer();
      return;
    }
    if (!this.playerDeathHandled) {
      this.lives -= 1;
      this.playerDeathHandled = true;
      if (this.lives <= 0) {
        this.comboCount = 0;
        this.comboTimer = 0;
        this.resultLevel = (this.selectedMode === "endless" || this.selectedMode === "blast") ? this.endlessLevel :
      (this.selectedMode === "brave" ? this.braveLevel : this.challengeLevel);
        this.settleFinalParts();
        this.setState(Config.states.DEFEAT);
        this.saveRecord();
        TankGame.Audio.play("defeat");
        return;
      }
      this.respawnTimer = 1.15;
      this.bullets = this.bullets.filter(function (bullet) { return bullet.team === "player"; });
    }
    this.respawnTimer -= deltaTime;
    if (this.respawnTimer <= 0 && this.state === Config.states.PLAYING) {
      this.respawnPlayer();
    }
  };

  Game.prototype.registerPlayerDamage = function (gainEnergy) {
    if (this.selectedMode === "brave") { this.braveLevelDamaged = true; }
    if (gainEnergy !== false && Rework.energy.hitSources && this.addEnergy) {
      this.addEnergy(Rework.energy.hitGain);
    }
  };

  Game.prototype.damageEnemy = function (enemy, damage, effectX, effectY, options) {
    if (!enemy || !enemy.alive) { return false; }
    if (enemy.isSiegeCore && this.siege && Siege) {
      return Siege.damageStructure(this, enemy, damage, options || {});
    }
    options = options || {};
    var amount = Math.max(0, Number(damage) || 0);
    if (enemy.extraShieldCharges > 0 && !options.bypassShield) {
      enemy.extraShieldCharges -= 1;
      TankGame.Effects.burst(effectX || enemy.x, effectY || enemy.y, "#72cfff", 16, 165);
      return true;
    }
    if (enemy.isBoss && enemy.bossShieldCharges > 0 && !options.bypassShield) {
      enemy.bossShieldCharges -= 1;
      TankGame.Effects.burst(effectX || enemy.x, effectY || enemy.y, "#ffd700", 18, 175);
      this.shake = Math.max(this.shake, 5);
      return true;
    }
    amount = this.getEnemyDamageTaken(enemy, amount);
    enemy.health = Math.max(0, enemy.health - amount);
    enemy.hitFlash = 0.12;
    TankGame.Effects.burst(effectX || enemy.x, effectY || enemy.y, "#ff8e71", 10, 130);
    if (options.triggerSkin && enemy.team === "enemy" && amount > 0) {
      this.onPlayerHitEnemy(enemy, amount, options);
    }
    if (enemy.health > 0) {
      if (enemy.isBoss && this.updateBossPhase) { this.updateBossPhase(enemy); }
      return true;
    }
    enemy.alive = false;
    enemy.wreck = true;
    enemy.wreckLife = 3;
    enemy.wreckParticles = this.createWreckParticles(enemy);
    if (enemy.isBoss || enemy.isBossClone || enemy.isElite) { this.deactivateBossThreats(enemy); }
    TankGame.Effects.burst(enemy.x, enemy.y, "#ffb15c", 30, 230);
    TankGame.Audio.play("explode");
    enemy.burnSound = TankGame.Audio.playBurning();
    this.onEnemyDefeated(enemy, options);
    this.registerEnemyKill(enemy);
    return true;
  };

  Game.prototype.createWreckParticles = function (enemy) {
    var scale = enemy.visualScale || 1;
    // 原来 84 个硬方块火星太密，压成一团糊；改成少而软的火舌/余烬
    return Array.from({ length: 30 }, function () {
      return {
        x: (Math.random() - 0.5) * 66 * scale,
        y: (Math.random() - 0.5) * 60 * scale,
        rise: (10 + Math.random() * 30) * scale,
        sway: (4 + Math.random() * 11) * scale,
        size: (5 + Math.random() * 6) * scale,
        speed: 0.72 + Math.random() * 0.68,
        phase: Math.random() * Math.PI * 2,
        color: ["#ffb347", "#ff4d24", "#ffd166"][Math.floor(Math.random() * 3)]
      };
    });
  };

  Game.prototype.createBraveReviveParticles = function () {
    return Array.from({ length: 15 }, function (_, index) {
      return {
        angle: Math.PI * 2 * index / 15 + Math.random() * 0.18,
        radius: 43 + Math.random() * 8,
        size: 2.5 + Math.random() * 2.5,
        speed: 0.45 + Math.random() * 0.65,
        drift: 2 + Math.random() * 5,
        phase: Math.random() * Math.PI * 2
      };
    });
  };

  Game.prototype.reviveBravePlayer = function () {
    var player = this.player;
    var spawn = this.worldMap.playerSpawn;
    player.x = spawn.x;
    player.y = spawn.y;
    player.bodyAngle = -Math.PI / 2;
    player.turretAngle = -Math.PI / 2;
    player.health = player.maxHealth;
    player.alive = true;
    player.wreck = false;
    player.hitFlash = 0;
    player.fireCooldown = 0;
    player.invulnerable = 3;
    player.reviveShieldTimer = 3;
    player.wallTime = 0;
    player.wallLocked = false;
    this.playerDeathHandled = false;
    this.respawnTimer = 0;
    this.wrecks = this.wrecks.filter(function (wreck) { return !wreck.playerDeathWreck; });
    this.braveReviveParticles = this.createBraveReviveParticles();
    TankGame.Effects.burst(spawn.x, spawn.y, "#42a5ff", 30, 190);
    TankGame.Audio.play("again");
    this.updateCamera(0, true);
  };

  Game.prototype.respawnPlayer = function () {
    var spawn = this.worldMap.playerSpawn;
    var remainingEmShield = this.player.emShieldCharges || 0;
    this.player = TankGame.Entities.createTank(spawn.x, spawn.y, "player");
    this.player.netId = TankGame.Multiplayer && TankGame.Multiplayer.getSelfId ? TankGame.Multiplayer.getSelfId() : "";
    this.player.bodyAngle = -Math.PI / 2;
    this.player.turretAngle = -Math.PI / 2;
    this.player.invulnerable = 2.2;
    this.player.shieldTimer = 0;
    this.player.rapidTimer = this.player.levelRapid ? 999 : 0;
    this.player.shieldTimer = this.player.levelShield ? 999 : 0;
    this.player.emShieldCharges = remainingEmShield;
    this.playerDeathHandled = false;
    TankGame.Effects.burst(spawn.x, spawn.y, "#8cf6c3", 24, 170);
    if (this.selectedMode === "normal") { TankGame.Audio.play("again"); }
  };

  Game.prototype.updateCombat = function (deltaTime) {
    var self = this;

    if (this.player.alive && !this.player.ghost && !(this.player.stunTimer > 0) && (this.input.pointer.down || this.input.isDown("Space")) && this.player.fireCooldown <= 0) {
      this.fire(this.player);
      this.player.fireCooldown = Config.playerFireCooldown * (this.player.fireRateMultiplier || 1) * (this.player.levelRapid || this.player.rapidTimer > 0 ? 0.48 : 1);
      if (this.selectedMode === "online") { this.player.fireReadyAt = this.getOnlineNow() + this.player.fireCooldown * 1000; }
    }

    this.bullets.forEach(function (bullet) { self.updateBullet(bullet, deltaTime); });
    this.bullets = this.bullets.filter(function (bullet) { return bullet.alive; });
    this.enemies = this.enemies.filter(function (enemy) { return enemy.alive || enemy.wreck; });
    this.muzzleFlashes.forEach(function (flash) { flash.life -= deltaTime; });
    this.muzzleFlashes = this.muzzleFlashes.filter(function (flash) { return flash.life > 0; });
  };

  // ---------------------------------------------------------------- 皮肤特效（全模式）
  // 最终伤害 = 基础伤害经过敌人减伤 / 易伤 / 单次上限后的值；连锁以其为基数。
  Game.prototype.getEnemyDamageTaken = function (enemy, damage) {
    var amount = Math.max(0, Number(damage) || 0);
    if (!enemy || amount <= 0) { return 0; }
    var variant = enemy.environmentVariant || {};
    if (enemy.variantId === "frostOutpost.elite.frost") {
      amount *= (variant.affix && variant.affix.damageTakenMultiplier) || 0.7;
    }
    if (enemy.variantId === "futureTech.elite.overload" && enemy.maxHealth > 0 &&
        enemy.health < enemy.maxHealth * ((variant.activeSkill && variant.activeSkill.healthThreshold) || 0.5)) {
      amount *= 1 + ((variant.affix && variant.affix.damageTakenPct) || 20) / 100;
    }
    if (enemy.variantId === "ancientRuins.elite.stone") {
      amount = Math.min(amount, (variant.affix && variant.affix.maxDamagePerHit) || (variant.activeSkill && variant.activeSkill.maxDamagePerHit) || 40);
    }
    return Math.max(0, amount);
  };

  Game.prototype.applyLavaBurn = function (target) {
    var definition = Rework.skinEffects.lavaCore.burn;
    if (!target || !target.alive) { return; }
    if (target.skinBurn) {
      // 再次命中只刷新持续时间；不叠加层数、不重置跳伤节奏。
      target.skinBurn.remaining = definition.duration;
      return;
    }
    target.skinBurn = { remaining: definition.duration, tickTimer: definition.tickInterval };
  };

  Game.prototype.onPlayerHitEnemy = function (target, finalDamage, options) {
    options = options || {};
    var player = this.player;
    var amount = Math.max(0, Number(finalDamage) || 0);
    if (!target || !player || amount <= 0) { return; }
    if (player.skin === "lavaCore") {
      this.applyLavaBurn(target);
      var meteor = Rework.skinEffects.lavaCore.meteor;
      if (this.lavaMeteorCooldown <= 0 && Math.random() < meteor.chance) {
        this.lavaMeteorCooldown = meteor.cooldown;
        this.lavaMeteors.push({
          x: target.x,
          y: target.y,
          radius: meteor.radius,
          damage: meteor.damage,
          timer: meteor.delay,
          maxTimer: meteor.delay
        });
      }
    }
    if (player.skin === "futureTech" && Math.random() < Rework.skinEffects.futureTech.chain.chance) {
      this.triggerChainLightning(target, amount);
    }
  };

  Game.prototype.triggerChainLightning = function (firstTarget, finalDamage) {
    var definition = Rework.skinEffects.futureTech.chain;
    var hit = [firstTarget];
    var points = [{ x: firstTarget.x, y: firstTarget.y }];
    var current = firstTarget;
    var baseDamage = Math.max(0, Number(finalDamage) || 0);
    definition.jumps.forEach(function (ratio) {
      var candidate = null;
      var nearest = Infinity;
      this.enemies.forEach(function (enemy) {
        if (!enemy || !enemy.alive || hit.indexOf(enemy) !== -1) { return; }
        var distance = Math.hypot(enemy.x - current.x, enemy.y - current.y);
        if (distance > definition.radius || distance >= nearest) { return; }
        candidate = enemy;
        nearest = distance;
      });
      if (!candidate) { return; }
      hit.push(candidate);
      points.push({ x: candidate.x, y: candidate.y });
      // 连锁伤害不是新命中：不触发灼烧 / 陨石 / 新连锁，也不会回跳。
      this.damageEnemy(candidate, baseDamage * ratio, candidate.x, candidate.y, {
        triggerSkin: false,
        bypassShield: true,
        source: "chainLightning"
      });
      current = candidate;
    }, this);
    if (points.length > 1) {
      this.chainLightningFx.push({ points: points, life: 0.28, maxLife: 0.28 });
    }
  };

  Game.prototype.consumeEmShield = function (player, effectX, effectY) {
    if (!player || !(player.emShieldCharges > 0)) { return false; }
    player.emShieldCharges -= 1;
    this.emShieldFlash = 0.32;
    TankGame.Effects.burst(effectX === undefined ? player.x : effectX, effectY === undefined ? player.y : effectY, "#8df7ff", 22, 190);
    if (TankGame.Audio && TankGame.Audio.play) { TankGame.Audio.play("boostPickup"); }
    return true;
  };

  Game.prototype.updateSkinEffects = function (deltaTime) {
    var self = this;
    this.lavaMeteorCooldown = Math.max(0, this.lavaMeteorCooldown - deltaTime);
    this.emShieldFlash = Math.max(0, this.emShieldFlash - deltaTime);
    this.chainLightningFx.forEach(function (effect) { effect.life -= deltaTime; });
    this.chainLightningFx = this.chainLightningFx.filter(function (effect) { return effect.life > 0; });
    var burn = Rework.skinEffects.lavaCore.burn;
    (this.enemies || []).forEach(function (enemy) {
      if (!enemy.skinBurn) { return; }
      if (!enemy.alive) { delete enemy.skinBurn; return; }
      enemy.skinBurn.remaining -= deltaTime;
      enemy.skinBurn.tickTimer -= deltaTime;
      while (enemy.skinBurn.tickTimer <= 0.000001 && enemy.alive && enemy.skinBurn.remaining >= -0.000001) {
        enemy.skinBurn.tickTimer += burn.tickInterval;
        self.damageEnemy(enemy, burn.damage, enemy.x, enemy.y, {
          bypassShield: true,
          triggerSkin: false,
          source: "lavaBurn"
        });
      }
      if (enemy.skinBurn && enemy.skinBurn.remaining <= 0.000001) { delete enemy.skinBurn; }
    });
    this.lavaMeteors.forEach(function (meteor) {
      meteor.timer -= deltaTime;
      if (meteor.timer > 0) { return; }
      self.lavaMeteorCooldown = Math.min(self.lavaMeteorCooldown, 0);
      self.enemies.forEach(function (enemy) {
        if (!enemy || !enemy.alive || Math.hypot(enemy.x - meteor.x, enemy.y - meteor.y) > meteor.radius) { return; }
        self.damageEnemy(enemy, meteor.damage, enemy.x, enemy.y, {
          triggerSkin: false,
          source: "lavaMeteor"
        });
      });
      TankGame.Effects.burst(meteor.x, meteor.y, "#ff6b2c", 46, 250);
      TankGame.Effects.burst(meteor.x, meteor.y, "#ffe39a", 20, 180);
      self.shake = Math.max(self.shake || 0, 7);
    });
    this.lavaMeteors = this.lavaMeteors.filter(function (meteor) { return meteor.timer > 0; });
  };

  Game.prototype.updateTargetMark = function () {
    if (this.selectedMode !== "endless" || this.state !== Config.states.PLAYING) {
      this.input.pointer.pressed = false;
      return;
    }
    if (this.markedTarget && !this.markedTarget.alive) { this.markedTarget = null; }
    if (!this.input.pointer.pressed) { return; }
    this.input.pointer.pressed = false;
    if (!this.endlessPermanent.tracking) { return; }
    this.markTargetAt(this.input.pointer.x, this.input.pointer.y);
  };

  Game.prototype.markTargetAt = function (x, y) {
    if (this.selectedMode !== "endless" || this.state !== Config.states.PLAYING || !this.endlessPermanent.tracking) {
      return null;
    }
    var target = this.enemies.slice().reverse().find(function (enemy) {
      var scale = enemy.visualScale || 1;
      var halfWidth = 28 * scale;
      var halfHeight = 25 * scale;
      var drawY = enemy.y - (enemy.leapHeight || 0);
      return enemy.alive && x >= enemy.x - halfWidth && x <= enemy.x + halfWidth &&
        y >= drawY - halfHeight && y <= drawY + halfHeight;
    });
    if (target) { this.markedTarget = target === this.markedTarget ? null : target; }
    return this.markedTarget;
  };

Game.prototype.fire = function (tank) {
    if (tank.isBoss || tank.isBossClone) {
      this.fireBossMainGun(tank);
      return;
    }
    if (tank.team === "enemy" && tank.isElite && tank.eliteWeapon && !(tank.eliteSwitchDelay > 0)) {
      this.fireEliteWeapon(tank);
      return;
    }
    if (tank.team === "enemy" && tank.isTurret && tank.turretWeapon === "mortar") {
      this.queueTurretMortar(tank);
      return;
    }
    var muzzleDistance = TankGame.Entities.getMuzzleDistance(tank);
    var x = tank.x + Math.cos(tank.turretAngle) * muzzleDistance;
    var y = tank.y + Math.sin(tank.turretAngle) * muzzleDistance;
    var splitLevel = tank.team === "player" && (this.selectedMode === "endless" || this.selectedMode === "blast") ? Math.min(4, this.endlessPermanent.splitBullet || 0) : 0;
    var bulletCount = 1 + splitLevel;
    var spread = Math.min(Math.PI / 12, splitLevel * 5 * Math.PI / 180);
    var trackingActive = tank.team === "player" && (this.selectedMode === "endless" || this.selectedMode === "blast") &&
      this.endlessPermanent.tracking && this.markedTarget && this.markedTarget.alive;
    var mortarTarget = trackingActive ? this.markedTarget : null;
    var mortarTargetX = mortarTarget ? mortarTarget.x : this.input.pointer.x;
    var mortarTargetY = mortarTarget ? mortarTarget.y : this.input.pointer.y;
    // 军械切换：无尽 / 勇者中已解锁的武器模式 100% 生效；没有概率、没有等级。
    // 爆破与其它模式保持标准弹。红弹是独立的本局增伤消耗品，可与任一武器模式并存。
    var ordnance = Rework.ordnance;
    var weaponMode = tank.team === "player" && ordnance.modes.indexOf(this.selectedMode) !== -1 ?
      (this.shopData && this.shopData.weaponMode) || "standard" : "standard";
    var playerShotVariant = weaponMode === "bomb" || weaponMode === "mortar" ? weaponMode : null;
    var self = this;
    var arcAttached = false;
    for (var bulletIndex = 0; bulletIndex < bulletCount; bulletIndex += 1) {
      var offset = bulletCount === 1 ? 0 : -spread + (spread * 2 * bulletIndex / (bulletCount - 1));
      var bullet = TankGame.Entities.createBullet(x, y, tank.turretAngle + offset, tank.team);
      bullet.damage = (tank.bulletDamage || Config.bulletDamage) * (splitLevel ? 0.7 : 1);
      bullet.futureTech = tank.team === "player" && tank.skin === "futureTech";
      bullet.lavaCore = tank.team === "player" && tank.skin === "lavaCore";
      if (tank.team === "enemy" && tank.isTurret) {
        bullet.speed = Config.bulletSpeed * Rework.fixedTurret.projectileSpeedMultiplier;
      }
      if (tank.team === "player" && this.runShop.redBullet) { bullet.redBullet = true; bullet.damage *= 2; }
      if (playerShotVariant === "bomb") {
        bullet.bossBomb = true;
        bullet.playerBomb = true;
        bullet.radius = 9;
        bullet.speed = Config.bulletSpeed * 0.68;
        bullet.explosionRadius = bulletCount > 1 ? 56 : 80;
        bullet.playerBombRadius = bullet.explosionRadius;
      } else if (playerShotVariant === "mortar") {
        bullet.playerMortar = true;
        bullet.mortarProjectile = true;
        bullet.mortar = true;
        bullet.bossBomb = true;
        bullet.radius = 9;
        bullet.startX = x;
        bullet.startY = y;
        var targetOffsetRadius = splitLevel ? 40 + Math.random() * 140 : 0;
        var targetOffsetAngle = Math.random() * Math.PI * 2;
        bullet.targetOffsetX = Math.cos(targetOffsetAngle) * targetOffsetRadius;
        bullet.targetOffsetY = Math.sin(targetOffsetAngle) * targetOffsetRadius;
        bullet.targetX = mortarTargetX + bullet.targetOffsetX;
        bullet.targetY = mortarTargetY + bullet.targetOffsetY;
        bullet.trackingTarget = mortarTarget;
        bullet.flightDuration = 0.72;
        bullet.flightTimer = bullet.flightDuration;
        bullet.explosionRadius = 92;
        bullet.lifetime = bullet.flightDuration;
      }
      bullet.trackingRemaining = trackingActive ? (tank.trackingTime || 0) : 0;
      if (tank.isBoss || tank.isBossClone || tank.isElite) { bullet.sourceEnemy = tank; }
      if (tank.team === "enemy" && tank.eliteMechanic && tank.eliteMechanic.type === "arcJump" && (tank.arcCooldown || 0) <= 0) {
        bullet.eliteArcSource = tank;
        arcAttached = true;
      }
      if (tank.team === "enemy" && tank.isTurret && tank.turretWeapon !== "bullet") {
        bullet.bossBomb = true;
        bullet.sourceEnemy = tank;
        bullet.turretWeapon = tank.turretWeapon;
        bullet.mortar = tank.turretWeapon === "mortar";
        bullet.damage = Math.max(1, Math.round((tank.bulletDamage || Config.bulletDamage) * 1.25));
        bullet.radius = 9;
        bullet.speed = Config.bulletSpeed * Rework.fixedTurret.projectileSpeedMultiplier;
        bullet.explosionRadius = tank.turretWeapon === "mortar" ? Rework.fixedTurret.mortarRadius : Rework.fixedTurret.bombRadius;
        bullet.angle = tank.turretWeapon === "mortar" && this.player.alive ? Math.atan2(this.player.y - tank.y, this.player.x - tank.x) : bullet.angle;
        bullet.lifetime = this.getEnemyAttackRange(tank, tank.mode || this.mode) / bullet.speed;
      }
      this.applyPlayerBulletSpeed(bullet);
      if (this.selectedMode === "online" && tank === this.player && TankGame.Multiplayer.sendShot) {
        TankGame.Multiplayer.sendShot(x, y, tank.turretAngle + offset, bullet.damage, bullet.speed);
      }
      self.bullets.push(bullet);
    }
    if (arcAttached) { tank.arcCooldown = tank.eliteMechanic.cooldown; }
    if (tank.team === "player" && (this.selectedMode === "endless" || this.selectedMode === "blast") && this.endlessPermanent.rearShot && this.rearGuardCooldown <= 0) {
      this.spawnRearGuard(tank, muzzleDistance);
      this.rearGuardCooldown = 2;
    }
    this.muzzleFlashes.push({ x: x, y: y, life: tank.skin === "futureTech" || tank.skin === "lavaCore" ? 0.14 : 0.09, color: tank.skin === "futureTech" ? "#38dfff" : (tank.skin === "lavaCore" ? "#ff5425" : (tank.team === "player" ? "#c8ffe5" : "#ff9a78")) });
    var muzzleVisualY = y - (TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0);
    TankGame.Effects.muzzle(x, muzzleVisualY, tank.turretAngle,
      tank.skin === "futureTech" ? "#38dfff" : (tank.skin === "lavaCore" ? "#ff5425" : (tank.team === "player" ? "#c8ffe5" : "#ff9a78")),
      tank.team === "player" ? 1 : 0.85);
    if (tank.team === "player") {
      this.stats.shots += 1;
      TankGame.Audio.play("shoot");
    } else {
      TankGame.Audio.play("enemyShoot");
    }
  };

  Game.prototype.queueTurretMortar = function (tank) {
    var config = Rework.fixedTurret;
    if (!this.player.alive) { return; }
    this.mortarWarnings.push({
      x: this.player.x,
      y: this.player.y,
      radius: config.mortarWarningRadius,
      timer: config.mortarWarningDuration,
      maxTimer: config.mortarWarningDuration,
      sourceEnemy: tank,
      damage: Math.max(1, Math.round((tank.bulletDamage || Config.bulletDamage) * 1.25)),
      explosionRadius: config.mortarRadius,
      flightSpeed: Config.bulletSpeed * config.projectileSpeedMultiplier,
      launched: false,
      alive: true
    });
    TankGame.Audio.play("enemyShoot");
  };

  Game.prototype.updateMortarWarnings = function (deltaTime) {
    var self = this;
    this.mortarWarnings.forEach(function (warning) {
      if (!warning.launched && (!warning.sourceEnemy || !warning.sourceEnemy.alive)) {
        warning.alive = false;
        return;
      }
      warning.timer -= deltaTime;
      if (warning.timer > 0) { return; }
      if (!warning.launched) {
        warning.launched = true;
        self.launchTurretMortar(warning);
        // 预警圈从开火一直保留到落地：预备段结束后继续用剩余飞行时间倒计时。
        warning.timer = warning.flightDuration;
        return;
      }
      warning.alive = false;
    });
    this.mortarWarnings = this.mortarWarnings.filter(function (warning) { return warning.alive; });
  };

  Game.prototype.launchTurretMortar = function (warning) {
    var source = warning.sourceEnemy;
    var muzzleDistance = TankGame.Entities.getMuzzleDistance(source);
    var bullet = TankGame.Entities.createBullet(
      source.x + Math.cos(source.turretAngle) * muzzleDistance,
      source.y + Math.sin(source.turretAngle) * muzzleDistance,
      source.turretAngle,
      "enemy"
    );
    bullet.fixedTurretMortar = true;
    bullet.mortar = true;
    bullet.bossBomb = true;
    bullet.sourceEnemy = source;
    bullet.startX = bullet.x;
    bullet.startY = bullet.y;
    bullet.targetX = warning.x;
    bullet.targetY = warning.y;
    var flightSpeed = warning.flightSpeed || Config.bulletSpeed * Rework.fixedTurret.projectileSpeedMultiplier;
    bullet.flightDuration = Math.max(0.01, Math.hypot(warning.x - bullet.x, warning.y - bullet.y) / flightSpeed);
    warning.flightDuration = bullet.flightDuration;
    bullet.flightTimer = bullet.flightDuration;
    bullet.damage = warning.damage;
    bullet.explosionRadius = warning.explosionRadius;
    bullet.radius = 9;
    bullet.lifetime = bullet.flightDuration;
    this.bullets.push(bullet);
    this.muzzleFlashes.push({ x: bullet.x, y: bullet.y, life: 0.12, color: "#ff765e" });
  };

  Game.prototype.getEnemyAttackRange = function (enemy, mode) {
    mode = mode || this.mode;
    if (enemy.isTurret) { return mode.attackRange * Rework.fixedTurret.attackRangeMultiplier; }
    return mode.attackRange;
  };

  Game.prototype.makeFixedTurret = function (enemy) {
    enemy.isTurret = true;
    enemy.canMove = false;
    // 2.5D 炮台基座外接圆半径 118 × 0.34 ≈ 40px；旧的 23px 命中圆比可见基座小一半。
    // 2D 原版基座 76×72（外接半径约 52）同样不该用 23。这里统一到与基座同宽。
    enemy.radius = 40 * (enemy.visualScale || 1);
    enemy.attackRangeMultiplier = Rework.fixedTurret.attackRangeMultiplier;
    enemy.health = Rework.fixedTurret.health;
    enemy.maxHealth = enemy.health;
    enemy.healthGrowth = Rework.fixedTurret.healthGrowth;
    enemy.projectileSpeed = Config.bulletSpeed * Rework.fixedTurret.projectileSpeedMultiplier;
  };

  Game.prototype.getEnemyFireCooldown = function (enemy, mode) {
    if (enemy.variantId === "futureTech.elite.overload" && enemy.eliteMechanic &&
        enemy.maxHealth > 0 && enemy.health < enemy.maxHealth * enemy.eliteMechanic.healthThreshold) {
      return mode.fireCooldown / (1 + enemy.eliteMechanic.attackSpeedPct / 100);
    }
    if (enemy.isTurret) { return mode.fireCooldown * Rework.fixedTurret.fireCooldownMultiplier; }
    if (enemy.isBoss || enemy.isBossClone) { return mode.fireCooldown * Rework.bossTank.mainGun.cooldownMultiplier; }
    return mode.fireCooldown;
  };

Game.prototype.isChargePathClear = function (enemy, angle, distance) {
    var endX = enemy.x + Math.cos(angle) * distance;
    var endY = enemy.y + Math.sin(angle) * distance;
    if (endX < enemy.radius || endY < enemy.radius ||
        endX > Config.worldWidth - enemy.radius || endY > Config.worldHeight - enemy.radius) {
      return false;
    }
    return !this.worldMap.obstacles.some(function (obstacle) {
      if (obstacle.kind === "W") { return false; }
      return TankGame.Collision.segmentIntersectsRectangle(
        enemy.x, enemy.y, endX, endY, obstacle, enemy.radius
      );
    });
  };

Game.prototype.makeEliteEnemy = function (enemy) {
    var elite = Rework.eliteTank;
    if (enemy.baseHealth === undefined) { enemy.baseHealth = enemy.health; }
    if (enemy.baseDamage === undefined) { enemy.baseDamage = enemy.bulletDamage; }
    enemy.isElite = true;
    enemy.visualScale = elite.scale;
    enemy.radius = elite.collisionRadius;
    enemy.health = Rules.getEliteStats(enemy.baseHealth, enemy.baseDamage).health;
    enemy.maxHealth = enemy.health;
    enemy.bulletDamage = enemy.baseDamage * elite.damageMultiplier;
    enemy.eliteState = "idle";
    enemy.burstTimer = elite.burstInterval;
    enemy.bounceTimer = elite.bounceBurst.interval;
    enemy.eliteSwitchTriggered = false;
    enemy.eliteSwitchDelay = 0;
    enemy.eliteWeapon = null;
    enemy.specialMovementLocked = false;
    enemy.eliteChargeDisabled = true;
  };

  Game.prototype.updateEliteEnemies = function (deltaTime) {
    var self = this;
    if (this.selectedMode === "online") { return; }
    this.enemies.forEach(function (enemy) {
      if (!enemy.isElite || !enemy.alive) { return; }
      if (enemy.winterFrozen || enemy.stunTimer > 0) {
        enemy.specialMovementLocked = true;
        return;
      }
      if (enemy.eliteVariant === "environment" && enemy.eliteMechanic) {
        self.updateEnvironmentElite(enemy, deltaTime);
      }
      var elite = Rework.eliteTank;
      if (!enemy.eliteSwitchTriggered && enemy.health > 0 && enemy.health / enemy.maxHealth < elite.switchThreshold) {
        enemy.eliteSwitchTriggered = true;
        enemy.eliteSwitchDelay = elite.switchDelay;
        enemy.eliteWeapon = null;
        TankGame.Effects.burst(enemy.x, enemy.y, "#e3b957", 22, 170);
      }
      if (enemy.eliteSwitchDelay > 0) {
        enemy.specialMovementLocked = true;
        enemy.eliteSwitchDelay = Math.max(0, enemy.eliteSwitchDelay - deltaTime);
        if (enemy.eliteSwitchDelay === 0) {
          enemy.eliteWeapon = Math.random() < elite.switchChanceEach ? "bomb" : "mortar";
          enemy.specialMovementLocked = false;
          TankGame.Effects.burst(enemy.x, enemy.y, enemy.eliteWeapon === "bomb" ? "#ff8a24" : "#d56bff", 20, 160);
        }
        return;
      }
      enemy.specialMovementLocked = false;
      self.updateEliteBurst(enemy, deltaTime);
      enemy.bounceTimer -= deltaTime;
      if (enemy.bounceTimer <= 0) {
        enemy.bounceTimer += elite.bounceBurst.interval;
        if (enemy.bounceTimer <= 0) { enemy.bounceTimer = elite.bounceBurst.interval; }
        self.spawnEliteBounce(enemy, "large");
      }
    });
    this.updateEliteBounceBullets(deltaTime);
  };

  Game.prototype.fireEliteWeapon = function (tank) {
    var elite = Rework.eliteTank;
    if (tank.eliteWeapon === "mortar") {
      if (!this.player.alive) { return; }
      var mortar = elite.mortar;
      this.mortarWarnings.push({
        x: this.player.x, y: this.player.y, radius: mortar.warningRadius,
        timer: mortar.warningDuration, maxTimer: mortar.warningDuration,
        sourceEnemy: tank, damage: Math.max(1, Math.round(tank.bulletDamage * mortar.damageMultiplier)),
        explosionRadius: mortar.explosionRadius, flightSpeed: mortar.projectileSpeed,
        eliteMortar: true, launched: false, alive: true
      });
      TankGame.Audio.play("enemyShoot");
      return;
    }
    if (tank.eliteWeapon !== "bomb") { return; }
    var bomb = elite.bomb;
    var muzzleDistance = TankGame.Entities.getMuzzleDistance(tank);
    var x = tank.x + Math.cos(tank.turretAngle) * muzzleDistance;
    var y = tank.y + Math.sin(tank.turretAngle) * muzzleDistance;
    var bullet = TankGame.Entities.createBullet(x, y, tank.turretAngle, "enemy");
    bullet.eliteBomb = true;
    bullet.bossBomb = true;
    bullet.sourceEnemy = tank;
    bullet.speed = bomb.speed;
    bullet.damage = Math.max(1, Math.round(tank.bulletDamage * bomb.damageMultiplier));
    bullet.explosionRadius = bomb.explosionRadius;
    bullet.radius = 9;
    bullet.lifetime = Math.max(0.2, this.getEnemyAttackRange(tank, tank.mode || this.mode) / bullet.speed);
    this.bullets.push(bullet);
    this.muzzleFlashes.push({ x: x, y: y, life: 0.1, color: "#ff9a78" });
    TankGame.Audio.play("enemyShoot");
  };

  Game.prototype.updateEliteSkill = function (enemy, deltaTime) {
    var skill = enemy.eliteSkill;
    var state;
    if (!skill || !enemy.skill_states || !enemy.skill_states[skill]) { return; }
    state = enemy.skill_states[skill];
    if (state.state === "cooldown") {
      state.timer = Math.max(0, state.timer - deltaTime);
      if (state.timer === 0) { state.state = "ready"; state.phase = "ready"; }
    }
    if (enemy.active_skill) {
      this.updateActiveBossSkill(enemy, deltaTime);
      return;
    }
    enemy.skillDecisionTimer = Math.max(0, (enemy.skillDecisionTimer || 0) - deltaTime);
    if (enemy.skillDecisionTimer <= 0 && this.player.alive && state.state === "ready") {
      this.startBossSkill(enemy, skill);
    }
  };

  Game.prototype.updateEliteBurst = function (enemy, deltaTime) {
    if (enemy.eliteSwitchDelay > 0 || enemy.winterFrozen || enemy.stunTimer > 0) { return; }
    enemy.burstTimer -= deltaTime;
    if (enemy.burstTimer > 0) { return; }
    enemy.burstTimer += Rework.eliteTank.burstInterval;
    if (enemy.burstTimer <= 0) { enemy.burstTimer = Rework.eliteTank.burstInterval; }
    this.spawnEliteBurst(enemy);
  };

  Game.prototype.spawnEliteBurst = function (enemy) {
    var elite = Rework.eliteTank;
    var activeCount = this.bullets.filter(function (bullet) { return bullet.alive && bullet.eliteBurst; }).length;
    if (activeCount + elite.burstBulletCount > elite.maxActiveBurstBullets) { return; }
    for (var i = 0; i < elite.burstBulletCount; i += 1) {
      var angle = Math.PI * 2 * i / elite.burstBulletCount;
      var distance = enemy.radius + Config.bulletRadius + 3;
      var bullet = TankGame.Entities.createBullet(
        enemy.x + Math.cos(angle) * distance,
        enemy.y + Math.sin(angle) * distance,
        angle,
        "enemy"
      );
      bullet.damage = Math.max(1, Math.round(enemy.bulletDamage * elite.burstDamageMultiplier));
      bullet.speed = Config.bulletSpeed * elite.burstSpeedMultiplier;
      bullet.eliteBurst = true;
      bullet.sourceEnemy = enemy;
      this.bullets.push(bullet);
    }
    TankGame.Effects.burst(enemy.x, enemy.y, "#e3b957", 20, 180);
    this.shake = Math.max(this.shake, 4);
  };

  Game.prototype.spawnEliteBounce = function (enemy, tier, x, y, angle, baseDamage) {
    var bounce = Rework.eliteTank.bounceBurst;
    var damageBase = baseDamage !== undefined ? baseDamage : (enemy.baseDamage !== undefined ? enemy.baseDamage : enemy.bulletDamage);
    var stats = Rules.getBounceBulletStats(damageBase, tier);
    if (!stats) { return null; }
    var sameTier = this.bounceBullets.filter(function (ball) { return ball.alive && ball.owner === enemy && ball.tier === tier; }).length;
    var globalTier = this.bounceBullets.filter(function (ball) { return ball.alive && ball.tier === tier; }).length;
    if (tier === "large" && (sameTier >= bounce.perEliteMax.large || globalTier >= bounce.globalBudget.large)) { return null; }
    var ball = {
      x: x === undefined ? enemy.x : x,
      y: y === undefined ? enemy.y : y,
      previousX: x === undefined ? enemy.x : x,
      previousY: y === undefined ? enemy.y : y,
      angle: angle === undefined ? Math.random() * Math.PI * 2 : angle,
      speed: stats.speed,
      radius: stats.radius,
      damage: stats.damage,
      baseDamage: damageBase,
      tier: tier,
      owner: enemy,
      sourceEnemy: enemy,
      life: stats.lifetime,
      maxLife: stats.lifetime,
      wallBounces: 0,
      maxWallBounces: stats.wallBounces,
      alive: true
    };
    this.bounceBullets.push(ball);
    if (tier !== "large") {
      var perEliteMax = bounce.perEliteMax[tier];
      var globalMax = bounce.globalBudget[tier];
      var sameOwner = this.bounceBullets.filter(function (item) { return item.alive && item.tier === tier && item.owner === enemy; });
      while (sameOwner.length > perEliteMax) { sameOwner.shift().alive = false; }
      var allTier = this.bounceBullets.filter(function (item) { return item.alive && item.tier === tier; });
      while (allTier.length > globalMax) { allTier.shift().alive = false; }
      this.bounceBullets = this.bounceBullets.filter(function (item) { return item.alive; });
    }
    return ball;
  };

  Game.prototype.handleEliteBounceImpact = function (ball, hitPlayer) {
    if (!ball.alive) { return; }
    ball.alive = false;
    var stats = Rules.getBounceBulletStats(ball.baseDamage, ball.tier);
    if (stats && stats.splitsInto) {
      var count = Rework.eliteTank.bounceBurst.splitCount;
      for (var index = 0; index < count; index += 1) {
        var angle = ball.angle + Math.PI * 2 * index / count;
        var offset = ball.radius + 3;
        this.spawnEliteBounce(ball.owner, stats.splitsInto,
          ball.x + Math.cos(angle) * offset, ball.y + Math.sin(angle) * offset, angle, ball.baseDamage);
      }
    }
    TankGame.Effects.burst(ball.x, ball.y, hitPlayer ? "#ff8068" : "#e3b957", ball.tier === "large" ? 20 : 10, ball.tier === "large" ? 190 : 130);
  };

  Game.prototype.updateEliteBounceBullets = function (deltaTime) {
    var self = this;
    this.bounceBullets.forEach(function (ball) {
      if (!ball.alive) { return; }
      ball.life -= deltaTime;
      if (ball.life <= 0) { ball.alive = false; return; }
      var steps = Math.max(1, Math.ceil(ball.speed * deltaTime / 6));
      var stepDt = deltaTime / steps;
      for (var step = 0; step < steps && ball.alive; step += 1) {
        ball.previousX = ball.x;
        ball.previousY = ball.y;
        var dx = Math.cos(ball.angle) * ball.speed * stepDt;
        var dy = Math.sin(ball.angle) * ball.speed * stepDt;
        var nextX = ball.x + dx;
        var nextY = ball.y + dy;
        if (self.player.alive && self.player.invulnerable <= 0 &&
            TankGame.Collision.segmentIntersectsCircle(ball.x, ball.y, nextX, nextY, self.player, ball.radius)) {
          self.damagePlayerFromSpecial(ball.damage, ball.x, ball.y);
          self.handleEliteBounceImpact(ball, true);
          break;
        }
        var hitsX = TankGame.Map.circleCollides(self.worldMap, { x: nextX, y: ball.y, radius: ball.radius });
        var hitsY = TankGame.Map.circleCollides(self.worldMap, { x: ball.x, y: nextY, radius: ball.radius });
        if (hitsX || hitsY) {
          if (ball.tier === "small") {
            ball.wallBounces += 1;
            if (ball.wallBounces > ball.maxWallBounces) {
              ball.alive = false;
              TankGame.Effects.burst(ball.x, ball.y, "#d9eee4", 6, 90);
              break;
            }
            if (hitsX) { ball.angle = Math.PI - ball.angle; }
            if (hitsY) { ball.angle = -ball.angle; }
          } else {
            self.handleEliteBounceImpact(ball, false);
          }
          break;
        }
        ball.x = nextX;
        ball.y = nextY;
      }
    });
    this.bounceBullets = this.bounceBullets.filter(function (ball) { return ball.alive; });
  };

  Game.prototype.updateEliteCharge = function (enemy, deltaTime) {
    var elite = Config.eliteTank;
    if (enemy.active_skill) { return; }
    if (enemy.eliteState === "idle") {
      enemy.chargeCooldown = Math.max(0, enemy.chargeCooldown - deltaTime);
      if (enemy.chargeCooldown <= 0 && this.player.alive) {
        enemy.eliteState = "charging_prepare";
        enemy.chargePrepareTimer = elite.chargePrepareTime;
        enemy.chargeHitPlayer = false;
      }
      return;
    }
    if (enemy.eliteState === "charging_prepare") {
      if (!this.player.alive) {
        this.finishEliteCharge(enemy);
        return;
      }
      enemy.chargeAngle = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
      enemy.bodyAngle = enemy.chargeAngle;
      enemy.turretAngle = enemy.chargeAngle;
      enemy.chargePrepareTimer -= deltaTime;
      if (enemy.chargePrepareTimer <= 0) {
        enemy.eliteState = "charging";
        enemy.chargeRemaining = elite.chargeDistance;
      }
      return;
    }
    if (enemy.eliteState === "charging") {
      this.moveEliteCharge(enemy, deltaTime);
      return;
    }
    if (enemy.eliteState === "cooldown") {
      enemy.chargeCooldown = Math.max(0, enemy.chargeCooldown - deltaTime);
      if (enemy.chargeCooldown <= 0) { enemy.eliteState = "idle"; }
    }
  };

  Game.prototype.moveEliteCharge = function (enemy, deltaTime) {
    var elite = Config.eliteTank;
    var movement = Math.min(enemy.chargeRemaining, enemy.mode.enemySpeed * elite.chargeSpeedMultiplier * deltaTime);
    var steps = Math.max(1, Math.ceil(movement / Math.max(8, enemy.radius * 0.45)));
    var stepDistance = movement / steps;
    for (var i = 0; i < steps; i += 1) {
      var startX = enemy.x;
      var startY = enemy.y;
      var nextX = startX + Math.cos(enemy.chargeAngle) * stepDistance;
      var nextY = startY + Math.sin(enemy.chargeAngle) * stepDistance;
      if (TankGame.Map.circleCollides(this.worldMap, { x: nextX, y: nextY, radius: enemy.radius })) {
        this.finishEliteCharge(enemy);
        return;
      }
      enemy.x = nextX;
      enemy.y = nextY;
      enemy.chargeRemaining -= stepDistance;
      if (!enemy.chargeHitPlayer && this.player.alive && this.player.invulnerable <= 0 &&
          TankGame.Collision.segmentIntersectsCircle(startX, startY, nextX, nextY, this.player, enemy.radius)) {
        enemy.chargeHitPlayer = true;
        this.damagePlayerFromCharge(enemy, startX, startY);
      }
    }
    if (enemy.chargeRemaining <= 0) { this.finishEliteCharge(enemy); }
  };

  Game.prototype.getRepairAmount = function (player) {
    return Math.round((player.maxHealth || 0) * 0.4);
  };

  Game.prototype.applyRepair = function (player) {
    var amount = this.getRepairAmount(player);
    player.health = Math.min(player.maxHealth, player.health + amount);
    return amount;
  };

  Game.prototype.consumeTemporaryShield = function (player, effectX, effectY) {
    if (!player) { return false; }
    var charges = Number(player.shieldCharges) || 0;
    var timer = Number(player.shieldTimer) || 0;
    if (charges <= 0 || (!player.levelShield && timer <= 0)) { return false; }
    player.shieldCharges = charges - 1;
    if (player.shieldCharges <= 0) {
      player.shieldCharges = 0;
      player.shieldTimer = 0;
    }
    TankGame.Effects.burst(effectX, effectY, "#72cfff", 16, 175);
    return true;
  };
  Game.prototype.damagePlayerFromCharge = function (enemy, impactX, impactY) {
    var player = this.player;
    if (!player.alive || player.invulnerable > 0) { return; }
    if (this.tryParadiseDodge && this.tryParadiseDodge(enemy.x, enemy.y)) { return; }
    if (this.consumeEmShield(player, player.x, player.y)) { return; }
    if (player.frontShieldCharges > 0 && this.isFrontShieldHit(player, { previousX: impactX, previousY: impactY })) {
      player.frontShieldCharges -= 1;
      TankGame.Effects.burst(player.x, player.y, "#72cfff", 12, 150);
      return;
    }
    if (this.consumeTemporaryShield(player, player.x, player.y)) { return; }
    player.health -= this.getPlayerDamage(enemy.bulletDamage, player);
    this.registerPlayerDamage();
    player.hitFlash = 0.16;
    if (player.levelRepair) {
      this.applyRepair(player);
      player.levelRepair = false;
      TankGame.Effects.burst(player.x, player.y, "#79e394", 18, 135);
    }
    TankGame.Effects.burst(player.x, player.y, "#ff5b4f", 24, 210);
    TankGame.Audio.play("hit");
    this.shake = Math.max(this.shake, 12);
    if (player.health <= 0) {
      player.health = 0;
      player.alive = false;
      if (this.selectedMode === "online") { player.deathAt = this.getOnlineNow(); }
      this.wrecks.push({ x: player.x, y: player.y, angle: player.bodyAngle, life: 9, playerDeathWreck: true });
    }
  };

  Game.prototype.finishEliteCharge = function (enemy) {
    enemy.eliteState = "cooldown";
    enemy.chargeCooldown = Config.eliteTank.chargeCooldown;
    enemy.chargePrepareTimer = 0;
    enemy.chargeRemaining = 0;
    enemy.chargeHitPlayer = false;
  };

  Game.prototype.destroyBreakableWallsInRadius = function (x, y, radius, awardScore) {
    var self = this;
    if (!this.worldMap || !this.worldMap.obstacles) { return 0; }
    var circle = { x: x, y: y, radius: Math.max(0, radius || 0) };
    var walls = this.worldMap.obstacles.slice().filter(function (obstacle) {
      return (obstacle.kind === "B" || obstacle.kind === "C") && TankGame.Collision.circleIntersectsRectangle(circle, obstacle);
    });
    walls.forEach(function (wall) {
      if (wall.kind === "C") {
        if (self.onEnergyCanHit) { self.onEnergyCanHit(wall, { team: "player", damage: 99999 }); }
        else { TankGame.Map.removeObstacle(self.worldMap, wall); }
        return;
      }
      if (self.onFieldWallBroken) { self.onFieldWallBroken(wall); }
      TankGame.Effects.wallBreak(wall.x + wall.width / 2, wall.y + wall.height / 2, wall.kind, 1);
      TankGame.Map.removeObstacle(self.worldMap, wall);
    });
    return walls.length;
  };

Game.prototype.spawnRearGuard = function (tank, muzzleDistance) {
    var angle = tank.turretAngle + Math.PI;
    this.rearGuards.push({
      x: tank.x + Math.cos(angle) * muzzleDistance,
      y: tank.y + Math.sin(angle) * muzzleDistance,
      angle: angle,
      speed: 250,
      distance: 0,
      maxDistance: 100,
      life: 8,
      moving: true,
      size: 34 * Math.SQRT2,
      remaining: Math.min(5, this.endlessPermanent.rearShot || 1),
      alive: true
    });
  };

  Game.prototype.updateRearGuards = function (deltaTime) {
    this.rearGuardCooldown = Math.max(0, this.rearGuardCooldown - deltaTime);
    this.rearGuards.forEach(function (guard) {
      if (!guard.alive) { return; }
      if (guard.moving) {
        var movement = Math.min(guard.speed * deltaTime, guard.maxDistance - guard.distance);
        guard.x += Math.cos(guard.angle) * movement;
        guard.y += Math.sin(guard.angle) * movement;
        guard.distance += movement;
        if (guard.distance >= guard.maxDistance) { guard.moving = false; }
      } else {
        guard.life -= deltaTime;
      }
      if (guard.life <= 0 || guard.x < 0 || guard.y < 0 || guard.x > Config.worldWidth || guard.y > Config.worldHeight) {
        guard.alive = false;
      }
    });
    this.rearGuards = this.rearGuards.filter(function (guard) { return guard.alive; });
  };

  Game.prototype.updateBullet = function (bullet, deltaTime) {
    var self = this;
    if (!bullet.alive) { return; }
    if (bullet.fixedTurretMortar || bullet.mortarProjectile) {
      if (bullet.playerMortar && bullet.trackingTarget && bullet.trackingTarget.alive) {
        bullet.targetX = bullet.trackingTarget.x + (bullet.targetOffsetX || 0);
        bullet.targetY = bullet.trackingTarget.y + (bullet.targetOffsetY || 0);
      }
      bullet.previousX = bullet.x;
      bullet.previousY = bullet.y;
      bullet.flightTimer = Math.max(0, bullet.flightTimer - deltaTime);
      var flightProgress = 1 - bullet.flightTimer / bullet.flightDuration;
      bullet.x = bullet.startX + (bullet.targetX - bullet.startX) * flightProgress;
      bullet.y = bullet.startY + (bullet.targetY - bullet.startY) * flightProgress;
      if (bullet.flightTimer === 0) {
        bullet.alive = false;
        if (bullet.playerMortar) { this.detonatePlayerBomb(bullet); } else { this.detonateBossBomb(bullet); }
      }
      return;
    }
    if (bullet.trackingRemaining > 0 && bullet.team === "player") {
      var target = this.selectedMode === "endless" && this.markedTarget && this.markedTarget.alive ? this.markedTarget : null;
      if (target) {
        var desired = Math.atan2(target.y - bullet.y, target.x - bullet.x);
        var current = bullet.angle;
        var delta = desired - current;
        while (delta > Math.PI) { delta -= Math.PI * 2; }
        while (delta < -Math.PI) { delta += Math.PI * 2; }
        bullet.angle += Math.max(-3.2 * deltaTime, Math.min(3.2 * deltaTime, delta));
      }
      bullet.trackingRemaining -= deltaTime;
    }
    bullet.previousX = bullet.x;
    bullet.previousY = bullet.y;
    bullet.x += Math.cos(bullet.angle) * bullet.speed * deltaTime;
    bullet.y += Math.sin(bullet.angle) * bullet.speed * deltaTime;
    bullet.lifetime -= deltaTime;
    bullet.armingTime = Math.max(0, (bullet.armingTime || 0) - deltaTime);

    if (bullet.lifetime <= 0 || bullet.x < 0 || bullet.y < 0 || bullet.x > Config.worldWidth || bullet.y > Config.worldHeight) {
      bullet.alive = false;
      if (bullet.bossBomb) { if (bullet.playerBomb || bullet.playerMortar) { this.detonatePlayerBomb(bullet); } else { this.detonateBossBomb(bullet); } }
      return;
    }

    if (bullet.armingTime > 0) { return; }

    var wall = TankGame.Map.findSegmentObstacle(this.worldMap, bullet.previousX, bullet.previousY, bullet.x, bullet.y, bullet.radius, bullet.fieldPiercedObjects);
    if (wall) {
      if (wall.kind === "C") {
        if (this.onEnergyCanHit) { this.onEnergyCanHit(wall, bullet); }
        bullet.alive = false;
        if (bullet.bossBomb) {
          if (bullet.playerBomb || bullet.playerMortar) { this.detonatePlayerBomb(bullet); }
          else { this.detonateBossBomb(bullet); }
        }
        TankGame.Effects.burst(bullet.x, bullet.y, "#72e6ff", 10, 130);
        return;
      }
      var canPierceWall = this.canFieldPierceBullet(bullet);
      if (!canPierceWall) { bullet.alive = false; }
      if (bullet.bossBomb) { if (bullet.playerBomb || bullet.playerMortar) { this.detonatePlayerBomb(bullet); } else { this.detonateBossBomb(bullet); } }
      TankGame.Effects.burst(bullet.x, bullet.y, wall.kind === "B" ? "#ffad72" : "#d9eee4", 8, 120);
      if (!canPierceWall && bullet.team === "player" && this.endlessPermanent.explosive && !bullet.fragment && !bullet.bossBomb) { this.spawnFragments(bullet.x, bullet.y, bullet.damage); }
      if (wall.kind === "B" && bullet.team === "player" && (bullet.bossBomb || bullet.redBullet)) {
        if (bullet.redBullet) { this.destroyBreakableWallsInRadius(bullet.x, bullet.y, bullet.radius + 1, true); }
      } else if (wall.kind === "B") {
        if (bullet.team === "player" && this.onFieldWallBroken) { this.onFieldWallBroken(wall); }
        TankGame.Effects.wallBreak(wall.x + wall.width / 2, wall.y + wall.height / 2, wall.kind, 1);
        TankGame.Map.removeObstacle(this.worldMap, wall);
      }
      if (canPierceWall) {
        this.consumeFieldPierce(bullet, wall);
        return;
      }
      return;
    }
    if (this.siege && Siege) {
      var siegeHit = Siege.findProjectileHit(this.worldMap, bullet.previousX, bullet.previousY, bullet.x, bullet.y, bullet.radius, {
        ignored: bullet.fieldPiercedObjects
      });
      if (siegeHit) {
        var nearerTarget = false;
        if (bullet.team === "player") {
          for (var enemyIndex = 0; enemyIndex < this.enemies.length; enemyIndex += 1) {
            var possibleEnemy = this.enemies[enemyIndex];
            if (!possibleEnemy || !possibleEnemy.alive || (bullet.fieldPiercedObjects && bullet.fieldPiercedObjects.indexOf(possibleEnemy) !== -1)) { continue; }
            var possibleHitRadius = TankGame.Entities && TankGame.Entities.getHitRadius
              ? TankGame.Entities.getHitRadius(possibleEnemy) : (possibleEnemy.radius || 23);
            var enemyEntry = segmentCircleEntry(bullet.previousX, bullet.previousY, bullet.x, bullet.y,
              { x: possibleEnemy.x, y: possibleEnemy.y, radius: possibleHitRadius }, bullet.radius);
            if (enemyEntry !== null && enemyEntry <= siegeHit.t + 0.0001) { nearerTarget = true; break; }
          }
        } else if (bullet.team === "enemy" && this.player && this.player.alive && !(this.player.invulnerable > 0)) {
          var playerEntry = segmentCircleEntry(bullet.previousX, bullet.previousY, bullet.x, bullet.y, this.player, bullet.radius);
          if (playerEntry !== null && playerEntry <= siegeHit.t + 0.0001) { nearerTarget = true; }
        }
        if (!nearerTarget) {
          var siegeStructure = siegeHit.structure;
          var canPierceSiege = this.canFieldPierceBullet(bullet);
          if (!canPierceSiege) { bullet.alive = false; }
          if (bullet.bossBomb) {
            if (bullet.playerBomb || bullet.playerMortar) { this.detonatePlayerBomb(bullet); } else { this.detonateBossBomb(bullet); }
            return;
          }
          if (bullet.team === "player" && siegeStructure.destructible) {
            Siege.damageStructure(this, siegeStructure, bullet.damage, { triggerSkin: false, source: "bullet" });
            this.stats.hits += 1;
            TankGame.Audio.play("hit");
          }
          if (canPierceSiege) { this.consumeFieldPierce(bullet, siegeStructure); return; }
          return;
        }
      }
    }
    if (bullet.team === "enemy") {
      var guard = this.rearGuards.find(function (candidate) {
        var halfSize = candidate.size / 2;
        return candidate.alive && TankGame.Collision.segmentIntersectsRectangle(
          bullet.previousX, bullet.previousY, bullet.x, bullet.y,
          { x: candidate.x - halfSize, y: candidate.y - halfSize, width: candidate.size, height: candidate.size }, bullet.radius
        );
      });
      if (guard) {
        bullet.alive = false;
        guard.remaining -= 1;
        if (guard.remaining <= 0) { guard.alive = false; }
        TankGame.Effects.burst(bullet.x, bullet.y, "#72cfff", 12, 145);
        return;
      }
    }

    var wreck = this.enemies.find(function (enemy) {
      return enemy.wreck && (!bullet.fieldPiercedObjects || bullet.fieldPiercedObjects.indexOf(enemy) === -1) &&
        TankGame.Collision.segmentIntersectsCircle(
          bullet.previousX, bullet.previousY, bullet.x, bullet.y, enemy, bullet.radius
        );
    });
    if (!wreck) {
      wreck = (this.wrecks || []).find(function (candidate) {
        var radius = candidate.radius || 24;
        return (!bullet.fieldPiercedObjects || bullet.fieldPiercedObjects.indexOf(candidate) === -1) &&
          TankGame.Collision.segmentIntersectsCircle(
            bullet.previousX, bullet.previousY, bullet.x, bullet.y,
            { x: candidate.x, y: candidate.y, radius: radius }, bullet.radius
          );
      });
    }
    if (wreck) {
      if (this.canFieldPierceBullet(bullet)) {
        this.consumeFieldPierce(bullet, wreck);
        TankGame.Effects.burst(bullet.x, bullet.y, "#d9c2ff", 6, 110);
        return;
      }
      bullet.alive = false;
      if (bullet.bossBomb) { if (bullet.playerBomb || bullet.playerMortar) { this.detonatePlayerBomb(bullet); } else { this.detonateBossBomb(bullet); } }
      TankGame.Effects.burst(bullet.x, bullet.y, "#ffad72", 6, 110);
      return;
    }

    // 无尽敌人基地：玩家子弹 / 炸弹 / 迫击炮都能直接命中；基地不参与瞬杀掷骰。
    var base = this.enemyBase;
    if (bullet.team === "player" && base && !this.siege && base.alive &&
        (!bullet.fieldPiercedObjects || bullet.fieldPiercedObjects.indexOf(base) === -1) &&
        TankGame.Collision.segmentIntersectsCircle(bullet.previousX, bullet.previousY, bullet.x, bullet.y, base, bullet.radius)) {
      var canPierceBase = bullet.fieldPierceRemaining > 0;
      if (!canPierceBase) { bullet.alive = false; }
      if (bullet.bossBomb) {
        if (bullet.playerBomb || bullet.playerMortar) { this.detonatePlayerBomb(bullet); } else { this.detonateBossBomb(bullet); }
        return;
      }
      this.damageEnemy(base, bullet.damage, bullet.x, bullet.y, { triggerSkin: false, source: "bullet" });
      this.stats.hits += 1;
      TankGame.Audio.play("hit");
      if (canPierceBase) { this.consumeFieldPierce(bullet, base); }
      return;
    }

    var targets = bullet.team === "player" ?
      (this.selectedMode === "online" ? (bullet.remote ? (this.player.ghost ? [] : [this.player]) : (this.remotePlayers || []).concat(this.enemies)) : this.enemies) : [this.player];
    var target = targets.find(function (tank) {
      return tank.alive && (!bullet.fieldPiercedObjects || bullet.fieldPiercedObjects.indexOf(tank) === -1) &&
        !(tank.team === "player" && tank.invulnerable > 0) &&
        TankGame.Collision.segmentIntersectsTank(bullet.previousX, bullet.previousY, bullet.x, bullet.y, tank, bullet.radius);
    });
    if (!target) { return; }

    if (this.selectedMode === "online" && bullet.remote) {
      bullet.alive = false;
      TankGame.Effects.burst(bullet.x, bullet.y, "#fff0b3", 8, 120);
      return;
    }
    if (target === this.player && bullet.team === "enemy" && this.tryParadiseDodge &&
        this.tryParadiseDodge(bullet.x, bullet.y)) {
      bullet.alive = false;
      return;
    }
    if (bullet.team === "player" && target.team === "enemy" && this.onPlayerBulletHit) {
      this.onPlayerBulletHit(target, bullet);
    }

    var canPierceTarget = bullet.team === "player" && bullet.fieldPierceRemaining > 0;
    if (!canPierceTarget) { bullet.alive = false; }
    if (bullet.bossBomb) {
      if (bullet.playerBomb || bullet.playerMortar) { this.detonatePlayerBomb(bullet); } else { this.detonateBossBomb(bullet); }
      return;
    }
    if (target.team === "enemy" && target.extraShieldCharges > 0) {
      target.extraShieldCharges -= 1;
      if (canPierceTarget) {
        bullet.fieldPierceRemaining -= 1;
        bullet.fieldPiercedObjects = bullet.fieldPiercedObjects || [];
        bullet.fieldPiercedObjects.push(target);
      }
      TankGame.Effects.burst(bullet.x, bullet.y, "#72cfff", 16, 165);
      return;
    }
    if (target.isBoss && target.bossShieldCharges > 0) {
      target.bossShieldCharges -= 1;
      if (canPierceTarget) {
        bullet.fieldPierceRemaining -= 1;
        bullet.fieldPiercedObjects = bullet.fieldPiercedObjects || [];
        bullet.fieldPiercedObjects.push(target);
      }
      TankGame.Effects.burst(bullet.x, bullet.y, "#ffd700", 18, 175);
      this.shake = Math.max(this.shake, 5);
      return;
    }
    if (target.team === "player" && this.consumeEmShield(target, bullet.x, bullet.y)) { return; }
    if (target.team === "player" && target.frontShieldCharges > 0 && this.isFrontShieldHit(target, bullet)) {
      target.frontShieldCharges -= 1;
      TankGame.Effects.burst(bullet.x, bullet.y, "#72cfff", 12, 150);
      return;
    }
    if (target.team === "player" && this.consumeTemporaryShield(target, bullet.x, bullet.y)) { return; }
    var instantKilled = false;
    if (bullet.team === "player" && this.runShop.instantKill && !target.isBoss && !target.isElite && !target.isBossClone) {
      var instantKillItem = Config.shop.boosts.find(function (item) { return item.id === "instantKill"; });
      var instantKillChance = instantKillItem && typeof instantKillItem.chance === "number" ? instantKillItem.chance : 0.05;
      instantKilled = Math.random() < instantKillChance;
    }
    var finalDamage = 0;
    if (instantKilled) {
      finalDamage = Math.min(target.health, Math.max(0, Number(bullet.damage) || 0));
      target.health = 0;
    } else if (target.team === "player") {
      finalDamage = this.getPlayerDamage(bullet.damage, target);
      target.health -= finalDamage;
    } else {
      finalDamage = this.getEnemyDamageTaken(target, bullet.damage);
      target.health -= finalDamage;
    }
    if (bullet.team === "player" && target.team === "enemy" && finalDamage > 0) {
      this.onPlayerHitEnemy(target, finalDamage, { source: "bullet" });
    }
    if (bullet.team === "enemy" && target.team === "player" && bullet.sourceEnemy && finalDamage > 0) {
      this.applyEnemyEliteOnHit(bullet.sourceEnemy, finalDamage, bullet);
    }
    if (target.team === "enemy" && target.health > 0 && target.isBoss && this.updateBossPhase) {
      this.updateBossPhase(target);
    }
    if (target.team === "player") { this.registerPlayerDamage(); }
    if (this.selectedMode === "online" && !bullet.remote && target.remoteId && TankGame.Multiplayer.sendHit) {
      TankGame.Multiplayer.sendHit(target.remoteId, target.name, bullet.damage, this.player.netId, this.player.name, this.onlineKills + (target.health <= 0 ? 1 : 0));
    }
    target.hitFlash = 0.12;
    if (target.team === "player" && target.levelRepair) {
      this.applyRepair(target);
      target.levelRepair = false;
      TankGame.Effects.burst(target.x, target.y, "#79e394", 18, 135);
    }
    if (bullet.team === "player" && this.endlessPermanent.explosive && !bullet.fragment) { this.spawnFragments(bullet.x, bullet.y, bullet.damage); }
    TankGame.Effects.burst(bullet.x, bullet.y, target.team === "player" ? "#fff0b3" : "#ff8e71", 12, 155);
    TankGame.Audio.play("hit");
    if (bullet.team === "player") { this.stats.hits += 1; }
    if (target.health <= 0) {
      target.health = 0;
      if (target.team === "enemy") {
        if (this.markedTarget === target) { this.markedTarget = null; }
        target.wreck = true;
        target.alive = false;
        target.wreckLife = 3;
        target.wreckParticles = this.createWreckParticles(target);
      } else {
        target.alive = false;
        if (this.selectedMode === "online" && target === this.player && !target.deathAt) {
          target.deathAt = this.getOnlineNow();
          target.survivalTime = Math.max(0, (target.deathAt - this.onlineCombatStart) / 1000);
        }
        if (this.selectedMode === "online" && bullet.team === "player" && !bullet.remote) {
          this.onlineKills += 1;
          this.stats.kills = this.onlineKills;
          if (TankGame.Multiplayer.sendKill) { TankGame.Multiplayer.sendKill(this.player.netId, this.player.name, this.onlineKills); }
        }
      }
      if (target.isBoss || target.isBossClone || target.isElite) { this.deactivateBossThreats(target); }
      TankGame.Effects.burst(target.x, target.y, "#ffb15c", 30, 230);
      if (target.team !== "enemy") {
        this.wrecks.push({ x: target.x, y: target.y, angle: target.bodyAngle, life: 9, playerDeathWreck: true });
      }
      this.shake = Math.max(this.shake, target.team === "player" ? 12 : 8);
      if (target.team === "enemy") {
        TankGame.Audio.play("explode");
        target.burnSound = TankGame.Audio.playBurning();
        this.onEnemyDefeated(target, { source: "bullet" });
        this.registerEnemyKill(target);
      }
    }
    if (canPierceTarget) {
      this.consumeFieldPierce(bullet, target);
    }
  };

  Game.prototype.canFieldPierceBullet = function (bullet) {
    return bullet.team === "player" && bullet.fieldPierceRemaining > 0;
  };

  Game.prototype.consumeFieldPierce = function (bullet, object) {
    bullet.fieldPierceRemaining -= 1;
    bullet.fieldPiercedObjects = bullet.fieldPiercedObjects || [];
    bullet.fieldPiercedObjects.push(object);
  };

  Game.prototype.damagePlayerFromSpecial = function (damage, sourceX, sourceY, options) {
    var player = this.player;
    options = options || {};
    if (!player.alive || (this.selectedMode === "online" && player.ghost) || player.invulnerable > 0) { return false; }
    if (options.electromagnetic && this.isElectromagneticImmune && this.isElectromagneticImmune()) { return false; }
    if (this.tryParadiseDodge && this.tryParadiseDodge(sourceX, sourceY)) { return false; }
    if (this.consumeEmShield(player, player.x, player.y)) { return false; }
    if (player.frontShieldCharges > 0 && this.isFrontShieldHit(player, { previousX: sourceX, previousY: sourceY })) {
      player.frontShieldCharges -= 1;
      TankGame.Effects.burst(player.x, player.y, "#72cfff", 12, 150);
      return false;
    }
    if (this.consumeTemporaryShield(player, player.x, player.y)) { return false; }
    player.health -= this.getPlayerDamage(damage, player);
    this.registerPlayerDamage(!options.dot);
    player.hitFlash = 0.16;
    if (player.levelRepair) {
      this.applyRepair(player);
      player.levelRepair = false;
      TankGame.Effects.burst(player.x, player.y, "#79e394", 18, 135);
    }
    TankGame.Effects.burst(player.x, player.y, "#ff5b4f", 24, 210);
    TankGame.Audio.play("hit");
    this.shake = Math.max(this.shake, 12);
    if (player.health <= 0) {
      player.health = 0;
      player.alive = false;
      if (this.selectedMode === "online") { player.deathAt = this.getOnlineNow(); }
      this.wrecks.push({ x: player.x, y: player.y, angle: player.bodyAngle, life: 9, playerDeathWreck: true });
    }
    return true;
  };

Game.prototype.detonatePlayerBomb = function (bullet) {
    var self = this;
    if (bullet.bossBombDetonated) { return false; }
    bullet.bossBombDetonated = true;
    if (bullet.mortarFragment) {
      this.enemies.forEach(function (enemy) {
        if (!enemy.alive || Math.hypot(enemy.x - bullet.x, enemy.y - bullet.y) >
            (TankGame.Entities && TankGame.Entities.getHitRadius ? TankGame.Entities.getHitRadius(enemy) : enemy.radius) + bullet.radius) { return; }
        if (self.siege && Siege && Siege.blastLineBlocked(self.siege, bullet.x, bullet.y, enemy)) { return; }
        self.damageEnemy(enemy, bullet.damage, bullet.x, bullet.y, { triggerSkin: true, source: "mortarFragment" });
      });
      if (this.siege && Siege) {
        Siege.damageBlast(this, bullet.x, bullet.y, bullet.radius, bullet.damage, { triggerSkin: false, source: "mortarFragment" });
      } else if (this.enemyBase && this.enemyBase.alive && Math.hypot(this.enemyBase.x - bullet.x, this.enemyBase.y - bullet.y) <= this.enemyBase.radius + bullet.radius) {
        this.damageEnemy(this.enemyBase, bullet.damage, bullet.x, bullet.y, { triggerSkin: false, source: "mortarFragment" });
      }
      this.destroyBreakableWallsInRadius(bullet.x, bullet.y, bullet.radius, true);
      TankGame.Effects.burst(bullet.x, bullet.y, "#ffd166", 12, 140);
      return true;
    }
    var radius = bullet.explosionRadius || 80;
    this.enemies.forEach(function (enemy) {
      if (!enemy.alive || Math.hypot(enemy.x - bullet.x, enemy.y - bullet.y) >
          radius + (TankGame.Entities && TankGame.Entities.getHitRadius ? TankGame.Entities.getHitRadius(enemy) : enemy.radius)) { return; }
      if (self.siege && Siege && Siege.blastLineBlocked(self.siege, bullet.x, bullet.y, enemy)) { return; }
      self.damageEnemy(enemy, bullet.damage, bullet.x, bullet.y, { triggerSkin: true, source: bullet.playerMortar ? "mortarExplosion" : "bombExplosion" });
    });
    if (this.siege && Siege) {
      Siege.damageBlast(this, bullet.x, bullet.y, radius, bullet.damage, {
        triggerSkin: false,
        source: bullet.playerMortar ? "mortarExplosion" : "bombExplosion"
      });
    } else if (this.enemyBase && this.enemyBase.alive && Math.hypot(this.enemyBase.x - bullet.x, this.enemyBase.y - bullet.y) <= radius + this.enemyBase.radius) {
      this.damageEnemy(this.enemyBase, bullet.damage, bullet.x, bullet.y, { triggerSkin: false, source: bullet.playerMortar ? "mortarExplosion" : "bombExplosion" });
    }
    this.destroyBreakableWallsInRadius(bullet.x, bullet.y, radius, true);
    if (!bullet.mortarFragment && this.endlessPermanent.explosive) {
      if (bullet.playerMortar) {
        this.spawnMortarFragments(bullet.x, bullet.y, bullet.damage);
      } else if (bullet.playerBomb && !bullet.fragment) {
        this.spawnBombFragments(bullet.x, bullet.y, bullet.damage);
      } else if (!bullet.fragment) {
        this.spawnFragments(bullet.x, bullet.y, bullet.damage);
      }
    }
    TankGame.Effects.burst(bullet.x, bullet.y, bullet.playerMortar ? "#d56bff" : "#ffb000", 72, 300);
    TankGame.Effects.burst(bullet.x, bullet.y, "#ff5b24", 36, 220);
    return true;
  };

  Game.prototype.isFrontShieldHit = function (tank, bullet) {
    var incomingAngle = Math.atan2(bullet.previousY - tank.y, bullet.previousX - tank.x);
    var difference = incomingAngle - tank.bodyAngle;
    while (difference > Math.PI) { difference -= Math.PI * 2; }
    while (difference < -Math.PI) { difference += Math.PI * 2; }
    return Math.abs(difference) <= Math.PI / 2;
  };

  Game.prototype.getExplosiveDamageMultiplier = function () {
    var level = Math.min(6, this.endlessPermanent.explosive || 0);
    return level ? 0.25 + (level - 1) * 0.05 : 0;
  };

  Game.prototype.spawnFragments = function (x, y, damage) {
    var multiplier = this.getExplosiveDamageMultiplier();
    for (var i = 0; i < 8; i += 1) {
      var angle = Math.PI * 2 * i / 8 + (Math.random() - 0.5) * 0.35;
      var fragment = TankGame.Entities.createBullet(x, y, angle, "player");
      fragment.damage = damage * multiplier;
      fragment.speed = Config.bulletSpeed;
      fragment.lifetime = Config.bulletLifetime * 0.6;
      fragment.armingTime = 0.1;
      fragment.fragment = true;
      fragment.futureTech = this.player.skin === "futureTech";
      fragment.lavaCore = this.player.skin === "lavaCore";
      this.applyPlayerBulletSpeed(fragment);
      this.bullets.push(fragment);
    }
    TankGame.Effects.burst(x, y, "#ffd166", 10, 180);
  };

  Game.prototype.spawnMortarFragments = function (x, y, damage) {
    var multiplier = this.getExplosiveDamageMultiplier();
    for (var i = 0; i < 8; i += 1) {
      var angle = Math.PI * 2 * i / 8;
      var fragment = TankGame.Entities.createBullet(x, y, angle, "player");
      fragment.damage = damage * multiplier;
      fragment.speed = Config.bulletSpeed * 0.72;
      fragment.radius = 6;
      fragment.lifetime = 0.48;
      fragment.armingTime = 0;
      fragment.fragment = true;
      fragment.mortarProjectile = true;
      fragment.mortarFragment = true;
      fragment.playerMortar = true;
      fragment.bossBomb = true;
      fragment.futureTech = this.player.skin === "futureTech";
      fragment.lavaCore = this.player.skin === "lavaCore";
      fragment.explosionRadius = 0;
      fragment.startX = x;
      fragment.startY = y;
      fragment.targetX = x + Math.cos(angle) * 200;
      fragment.targetY = y + Math.sin(angle) * 200;
      fragment.flightDuration = 0.48;
      fragment.flightTimer = fragment.flightDuration;
      this.applyPlayerBulletSpeed(fragment);
      this.bullets.push(fragment);
    }
    TankGame.Effects.burst(x, y, "#ffd166", 10, 180);
  };

  Game.prototype.spawnBombFragments = function (x, y, damage) {
    var multiplier = this.getExplosiveDamageMultiplier();
    for (var i = 0; i < 8; i += 1) {
      var angle = Math.PI * 2 * i / 8 + (Math.random() - 0.5) * 0.35;
      var fragment = TankGame.Entities.createBullet(x, y, angle, "player");
      fragment.damage = damage * multiplier;
      fragment.speed = Config.bulletSpeed * 0.68;
      fragment.radius = 7;
      fragment.lifetime = Config.bulletLifetime * 0.6;
      fragment.armingTime = 0.1;
      fragment.fragment = true;
      fragment.bossBomb = true;
      fragment.playerBomb = true;
      fragment.futureTech = this.player.skin === "futureTech";
      fragment.lavaCore = this.player.skin === "lavaCore";
      fragment.explosionRadius = 56;
      this.applyPlayerBulletSpeed(fragment);
      this.bullets.push(fragment);
    }
    TankGame.Effects.burst(x, y, "#ffd166", 10, 180);
  };

  Game.prototype.getJammerCooldown = function () {
    var level = Math.min(21, Math.max(1, this.endlessPermanent.jammer || 1));
    return Math.max(6, 10 - (level - 1) * 0.2);
  };

  Game.prototype.updateJammer = function (deltaTime) {
    if (this.selectedMode !== "endless" || !this.endlessPermanent.jammer || !this.player.alive) { return; }
    this.jammerTimer = Math.max(0, this.jammerTimer - deltaTime);
    if (this.jammerTimer > 0) { return; }
    this.jammerTimer = this.getJammerCooldown();
    this.enemies.forEach(function (enemy) {
      if (!enemy.alive) { return; }
      enemy.jammedTimer = 0.65;
      enemy.avoidTimer = Math.max(enemy.avoidTimer, 0.65);
      enemy.avoidDirection = -1;
    });
    this.jammerFlash = 0.45;
  };

  Game.prototype.updateVoidWalker = function (deltaTime) {
    var player = this.player;
    var inside;
    var candidates;
    if (!player.voidWalker || !player.alive) { return; }
    inside = this.worldMap.obstacles.some(function (obstacle) {
      return obstacle.kind !== "W" && TankGame.Collision.circleIntersectsRectangle(player, obstacle);
    });
    if (!inside) { return; }
    player.wallTime += deltaTime;
    if (player.wallTime < player.wallTimeLimit) { return; }
    candidates = [];
    this.worldMap.obstacles.forEach(function (obstacle) {
      if (obstacle.kind === "W") { return; }
      if (!TankGame.Collision.circleIntersectsRectangle(player, obstacle)) { return; }
      candidates.push(
        { x: obstacle.x - player.radius - 2, y: player.y },
        { x: obstacle.x + obstacle.width + player.radius + 2, y: player.y },
        { x: player.x, y: obstacle.y - player.radius - 2 },
        { x: player.x, y: obstacle.y + obstacle.height + player.radius + 2 }
      );
    });
    candidates = candidates.filter(function (candidate) {
      return candidate.x >= player.radius && candidate.x <= Config.worldWidth - player.radius &&
        candidate.y >= player.radius && candidate.y <= Config.worldHeight - player.radius &&
        !TankGame.Map.circleCollides(this.worldMap, { x: candidate.x, y: candidate.y, radius: player.radius }) &&
        !TankGame.Collision.tankCollidesWithWreck({ x: candidate.x, y: candidate.y, radius: player.radius }, this.enemies);
    }, this).sort(function (a, b) {
      return Math.hypot(a.x - player.x, a.y - player.y) - Math.hypot(b.x - player.x, b.y - player.y);
    });
    if (candidates[0]) {
      player.x = candidates[0].x;
      player.y = candidates[0].y;
    }
    player.wallTime = 0;
    player.wallLocked = true;
  };

  Game.prototype.registerEnemyKill = function (enemy) {
    if (enemy && enemy._killRewarded) { return; }
    if (enemy) { enemy._killRewarded = true; }
    if (enemy && enemy.isBase) {
      // 基地不是普通敌军：只加 100 分，不发零件、不计连击 / 击杀能量，也不影响胜利硬条件。
      this.score += Rework.enemyBase.destroyScore;
      enemy.destroyed = true;
      enemy.destroyedTimer = 0;
      enemy.spawnFlash = 0;
      return;
    }
    this.comboCount = this.comboTimer > 0 ? this.comboCount + 1 : 1;
    this.comboTimer = 4.5;
    this.maxCombo = Math.max(this.maxCombo, this.comboCount);
    this.stats.kills += 1;
    if (!enemy) { return; }
    var kind = "normal";
    if (enemy.isBossClone) { kind = "bossClone"; }
    else if (enemy.isBoss) { kind = "boss"; }
    else if (enemy.isElite) { kind = "elite"; }
    else if (enemy.isTurret) { kind = "turret"; }
    else if (enemy.isDrone) { kind = "drone"; }
    var suppressed = Boolean(enemy.rewardSuppressed || enemy.revivedOnce);
    var points = suppressed ? 0 : Rules.getScoreForKill(kind);
    this.score += points;
    if (!suppressed && kind !== "drone" && kind !== "bossClone" && this.addEnergy) {
      this.addEnergy(Rework.energy.killGain);
    }
  };

  Game.prototype.updateWrecks = function (deltaTime) {
    this.enemies.forEach(function (enemy) {
      if (enemy.wreck) { enemy.wreckLife = Math.max(0, enemy.wreckLife - deltaTime); }
    });
    this.enemies = this.enemies.filter(function (enemy) { return !enemy.wreck || enemy.wreckLife > 0; });
  };

  Game.prototype.updateTracks = function (deltaTime) {
    this.trackTimer -= deltaTime;
    if (this.trackTimer <= 0 && (this.input.isDown("KeyW") || this.input.isDown("KeyS"))) {
      this.tracks.push({ x: this.player.x, y: this.player.y, angle: this.player.bodyAngle, life: 3.2 });
      this.trackTimer = 0.11;
    }
    this.tracks.forEach(function (track) { track.life -= deltaTime; });
    this.tracks = this.tracks.filter(function (track) { return track.life > 0; }).slice(-90);
    this.wrecks.forEach(function (wreck) { wreck.life -= deltaTime; });
    this.wrecks = this.wrecks.filter(function (wreck) { return wreck.life > 0; });
    this.shake = Math.max(0, this.shake - 28 * deltaTime);
  };

  Game.prototype.updateSupplies = function (deltaTime) {
    var self = this;
    var onlineNow = this.selectedMode === "online" ? this.getOnlineNow() : 0;
    if (this.selectedMode !== "online") { this.supplyTimer -= deltaTime; }
    var supplyLimit = this.selectedMode === "online" ? 4 : 2;
    if ((this.selectedMode === "online" ? onlineNow >= this.onlineNextSupplyAt : this.supplyTimer <= 0) && this.supplies.length < supplyLimit) {
      this.spawnSupply();
      if (this.selectedMode === "online") {
        this.onlineNextSupplyAt = onlineNow + (5.5 + Math.random() * 2.5) * 1000;
      } else {
        this.supplyTimer = (this.selectedMode === "challenge" ? 15 : 11) + Math.random() * 5;
      }
    }
    this.supplies.forEach(function (supply) {
      if (self.selectedMode === "online") {
        supply.life = supply.expiresAt ? Math.max(0, (supply.expiresAt - onlineNow) / 1000) : supply.life;
      } else {
        supply.life -= deltaTime;
      }
      supply.pulse += deltaTime * 4;
      if (supply.airborne) {
        supply.dropHeight = Math.max(0, supply.dropHeight - 170 * deltaTime);
        supply.airborne = supply.dropHeight > 0;
        if (!supply.airborne) { TankGame.Effects.burst(supply.x, supply.y, "#f7d87c", 12, 95); }
        return;
      }
      var dx = supply.x - self.player.x;
      var dy = supply.y - self.player.y;
      if (self.player.alive && !self.player.ghost && dx * dx + dy * dy < 38 * 38) {
        self.collectSupply(supply);
        supply.life = 0;
      }
    });
    this.supplies = this.supplies.filter(function (supply) { return supply.life > 0; });
  };

  Game.prototype.findSupplyLocation = function () {
    var playerColumn = Math.floor(this.player.x / TankGame.Map.tileSize);
    var playerRow = Math.floor(this.player.y / TankGame.Map.tileSize);
    for (var attempts = 0; attempts < 60; attempts += 1) {
      var angle = Math.random() * Math.PI * 2;
      var distance = 4 + Math.floor(Math.random() * 8);
      var column = Math.max(2, Math.min(TankGame.Map.columns - 3, playerColumn + Math.round(Math.cos(angle) * distance)));
      var row = Math.max(2, Math.min(TankGame.Map.rows - 3, playerRow + Math.round(Math.sin(angle) * distance)));
      var x = (column + 0.5) * TankGame.Map.tileSize;
      var y = (row + 0.5) * TankGame.Map.tileSize;
      var enemyTooClose = this.enemies.some(function (enemy) {
        return enemy.alive && Math.hypot(enemy.x - x, enemy.y - y) < 120;
      });
      if (!enemyTooClose && ["#", "B", "I"].indexOf(this.worldMap.cells[row][column]) === -1) {
        return { x: x, y: y };
      }
    }
    return null;
  };

  Game.prototype.spawnSupply = function () {
    var types = this.selectedMode === "online" ?
      ["repair", "shield", "rapid", "perspective", "perspective", "perspective"] :
      ["repair", "shield", "rapid", "perspective"];
    var preferredType = this.earlyRepairSupplyPending && this.player.health <= this.player.maxHealth * 0.6 ? "repair" : null;
    var location = this.findSupplyLocation();
    if (!location) { return false; }
    this.supplies.push({
      x: location.x,
      y: location.y,
      type: preferredType || types[Math.floor(Math.random() * types.length)],
      life: 28, expiresAt: this.selectedMode === "online" ? this.getOnlineNow() + 28000 : 0, pulse: 0, airborne: false, dropHeight: 0
    });
    this.earlyRepairSupplyPending = false;
    return true;
  };

  Game.prototype.getSupportCooldown = function () {
    var level = Math.min(9, Math.max(1, this.endlessPermanent.supportCall || 1));
    return Math.max(2, 20 - (level - 1) * 3);
  };

  Game.prototype.getAirSupportCooldown = function () {
    var storedLevel = this.runShop && this.runShop.airSupport ? this.runShop.airSupport : this.shopData.items.airSupport;
    var level = Math.min(30, Math.max(0, storedLevel || 0));
    return Math.max(15, 45 - level);
  };

  Game.prototype.getPlayerDamage = function (damage, player) {
    var amount = Math.max(0, Number(damage) || 0);
    if (["endless", "brave"].indexOf(this.selectedMode) !== -1 && this.runShop.blueShield && player && player.maxHealth > 0) {
      return Math.min(amount, player.maxHealth * 0.2);
    }
    return amount;
  };

  Game.prototype.grantRandomAirSupport = function () {
    var types = ["repair", "shield", "rapid", "perspective"];
    var supply = { x: this.player.x, y: this.player.y, type: types[Math.floor(Math.random() * types.length)], airSupport: true };
    this.collectSupply(supply);
    return supply.type;
  };

  Game.prototype.callSupportAircraft = function () {
    var location = this.findSupplyLocation();
    if (!location) { return false; }
    if (!this.supportAircraftImage) {
      this.supportAircraftImage = new Image();
      this.supportAircraftImage.decoding = "async";
      this.supportAircraftImage.src = "assets/images/cinematic/helicopter-body.png";
    }
    this.supportAircraft.push({
      x: location.x - 760,
      y: location.y - 130,
      targetX: location.x,
      targetY: location.y,
      endX: location.x + 880,
      speed: 470,
      rotor: 0,
      dropped: false,
      alive: true
    });
    return true;
  };

  Game.prototype.updateSupportAircraft = function (deltaTime) {
    var self = this;
    var hasPermanentSupport = this.selectedMode === "endless" && this.endlessPermanent.supportCall && this.player.alive;
    var hasPurchasedSupport = (this.runShop.airSupport || 0) > 0 && this.player.alive;
    if (hasPermanentSupport) {
      this.supportTimer = Math.max(0, this.supportTimer - deltaTime);
      if (this.supportTimer <= 0 && this.supportAircraft.length === 0) {
        if (this.callSupportAircraft()) { this.supportTimer = this.getSupportCooldown(); }
      }
    }
    if (hasPurchasedSupport) {
      this.airSupportTimer = Math.max(0, this.airSupportTimer - deltaTime);
      if (this.airSupportTimer <= 0) {
        this.grantRandomAirSupport();
        this.airSupportTimer = this.getAirSupportCooldown();
      }
    }
    this.supportAircraft.forEach(function (aircraft) {
      aircraft.x += aircraft.speed * deltaTime;
      aircraft.rotor += deltaTime * 20;
      if (!aircraft.dropped && aircraft.x >= aircraft.targetX) {
        aircraft.dropped = true;
        self.supplies.push({
          x: aircraft.targetX,
          y: aircraft.targetY,
          type: ["repair", "shield", "rapid", "perspective"][Math.floor(Math.random() * 4)],
          life: 28, pulse: 0, airborne: true, dropHeight: 130, support: true
        });
      }
      if (aircraft.x >= aircraft.endX) { aircraft.alive = false; }
    });
    this.supportAircraft = this.supportAircraft.filter(function (aircraft) { return aircraft.alive; });
  };

Game.prototype.updateFireHazards = function (deltaTime) {
    var self = this;
    var tanks = [this.player].concat(this.enemies || []);
    if (!this.worldMap || !this.worldMap.isBossMap) { return; }
    tanks.forEach(function (tank) {
      if (!tank || !tank.alive) { return; }
      var fireZones = (self.worldMap.firePatches || []).concat(self.bossFirePits || []);
      var inFire = fireZones.some(function (patch) {
        var radius = patch.radius + (tank.radius || 23) * 0.72;
        return Math.hypot(tank.x - patch.x, tank.y - patch.y) <= radius;
      });
      if (inFire && !tank.burning) {
        tank.burning = true;
        tank.burnTickTimer = 0.5;
        tank.burnSound = TankGame.Audio.playBurning ? TankGame.Audio.playBurning() : null;
      }
      if (!tank.burning) { return; }
      tank.burningTimer = inFire ? 3 : Math.max(0, (tank.burningTimer || 0) - deltaTime);
      tank.burnTickTimer -= deltaTime;
      while (tank.burnTickTimer <= 0 && tank.alive) {
        tank.burnTickTimer += 0.5;
        self.applyFireDamage(tank);
      }
      if (tank.burningTimer <= 0.000001 || !tank.alive) {
        tank.burning = false;
        if (TankGame.Audio.stopBurningSound && tank.burnSound) { TankGame.Audio.stopBurningSound(tank.burnSound); }
        tank.burnSound = null;
      }
    });
  };

  Game.prototype.applyFireDamage = function (tank) {
    if (!tank || !tank.alive) { return; }
    if (tank.team === "player" && this.consumeEmShield(tank, tank.x, tank.y)) { return; }
    tank.health = Math.max(0, (tank.health || 0) - (tank.team === "player" ? this.getPlayerDamage(2, tank) : 2));
    tank.hitFlash = 0.08;
    TankGame.Effects.burst(tank.x, tank.y - 14, "#ff8a24", 5, 55);
    if (tank.team === "player") { this.registerPlayerDamage(false); }
    if (tank.health > 0) { return; }
    tank.alive = false;
    if (TankGame.Audio.stopBurningSound && tank.burnSound) { TankGame.Audio.stopBurningSound(tank.burnSound); }
    tank.burnSound = null;
    tank.burning = false;
    if (tank.team === "enemy") {
      tank.wreck = true;
      tank.wreckLife = 3;
      tank.wreckParticles = tank.wreckParticles || [];
      this.registerEnemyKill(tank);
    }
  };

Game.prototype.collectSupply = function (supply) {
    var onlineNow = this.selectedMode === "online" ? this.getOnlineNow() : 0;
    if (supply.type === "repair") { this.applyRepair(this.player); }
    if (supply.type === "shield") {
      this.player.shieldCharges = 3;
      if (!this.player.levelShield) { this.player.shieldTimer = 25; this.player.shieldExpiresAt = onlineNow ? onlineNow + 25000 : 0; }
    }
    if (supply.type === "rapid") { this.player.rapidTimer = Math.max(this.player.rapidTimer || 0, 10); if (onlineNow) { this.player.rapidExpiresAt = onlineNow + 10000; } }
    if (supply.type === "perspective") { this.player.perspectiveTimer = Math.max(this.player.perspectiveTimer || 0, 15); if (onlineNow) { this.player.perspectiveExpiresAt = onlineNow + 15000; } }
    TankGame.Effects.burst(supply.x, supply.y, "#f7d87c", 22, 150);
    TankGame.Audio.play("boostPickup");
  };

  Game.prototype.drawEliteBounceBullets = function (context) {
    var self = this;
    (this.bounceBullets || []).forEach(function (ball) {
      if (!ball.alive) { return; }
      var color = ball.tier === "large" ? "#ffb347" : (ball.tier === "medium" ? "#ff7a59" : "#ffd166");
      var lift = TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0;
      context.save();
      context.translate(ball.x, ball.y - lift);
      if (TankGame.View && TankGame.View.isPitched()) { TankGame.View.billboard(context); }
      context.globalAlpha = Math.min(1, ball.life / 0.35);
      context.fillStyle = color;
      context.shadowColor = color;
      context.shadowBlur = ball.tier === "large" ? 18 : 10;
      context.beginPath();
      context.arc(0, 0, ball.radius, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "rgba(255, 248, 218, 0.78)";
      context.beginPath();
      context.arc(-ball.radius * 0.28, -ball.radius * 0.28, Math.max(2, ball.radius * 0.28), 0, Math.PI * 2);
      context.fill();
      context.restore();
    });
  };

  Game.prototype.drawEnemyHazards = function (context) {
    var colors = {
      gasCloud: "#b6e36d", poisonTrail: "#a7f26b", lightningStrike: "#ffe66d", fallingRock: "#e2c282",
      gasEruption: "#b6e36d", emStorm: "#5cecff", iceRain: "#d9fbff"
    };
    (this.enemyHazards || []).forEach(function (hazard) {
      var color = hazard.color || colors[hazard.type] || "#ffb15c";
      var radius = hazard.radius || 60;
      context.save();
      if (hazard.delay > 0) {
        // 预警：贴地圆圈，跟随 2.5D 地面压扁；中心十字和脉冲环明确真实判定范围。
        var pulse = 0.75 + Math.sin((this.elapsed || 0) * 12 + hazard.id) * 0.18;
        context.globalAlpha = 0.18;
        context.fillStyle = color;
        context.beginPath();
        context.arc(hazard.x, hazard.y, radius, 0, Math.PI * 2);
        context.fill();
        context.globalAlpha = 0.92;
        context.strokeStyle = color;
        context.lineWidth = 3;
        context.setLineDash([10, 7]);
        context.beginPath();
        context.arc(hazard.x, hazard.y, radius * pulse, 0, Math.PI * 2);
        context.stroke();
        context.setLineDash([]);
        context.beginPath();
        context.moveTo(hazard.x - 12, hazard.y); context.lineTo(hazard.x + 12, hazard.y);
        context.moveTo(hazard.x, hazard.y - 12); context.lineTo(hazard.x, hazard.y + 12);
        context.stroke();
        context.restore();
        return;
      }
      context.globalAlpha = 0.22;
      context.fillStyle = color;
      context.beginPath();
      context.arc(hazard.x, hazard.y, radius, 0, Math.PI * 2);
      context.fill();
      context.globalAlpha = 0.7;
      context.strokeStyle = color;
      context.lineWidth = 2;
      context.setLineDash([8, 6]);
      context.beginPath();
      context.arc(hazard.x, hazard.y, radius, 0, Math.PI * 2);
      context.stroke();
      context.restore();
      if (["gasCloud", "poisonTrail", "gasEruption", "emStorm"].indexOf(hazard.type) !== -1) {
        var lift = TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0;
        var puffs = hazard.type === "emStorm" ? 4 : 7;
        for (var index = 0; index < puffs; index += 1) {
          var angle = index * 2.399 + (hazard.id || 0);
          var distance = radius * (0.18 + (index % 3) * 0.22);
          context.save();
          context.translate(hazard.x + Math.cos(angle) * distance, hazard.y + Math.sin(angle) * distance - lift * 0.5);
          if (TankGame.View) { TankGame.View.billboard(context); }
          context.globalAlpha = 0.18 + (index % 3) * 0.06;
          context.fillStyle = color;
          context.shadowColor = color;
          context.shadowBlur = 12;
          context.beginPath();
          context.arc(0, 0, 13 + (index % 3) * 6 + Math.sin((this.elapsed || 0) * 4 + index) * 2, 0, Math.PI * 2);
          context.fill();
          context.restore();
        }
      }
    }, this);
  };

  Game.prototype.drawEnemySkillFx = function (context) {
    var lift = TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0;
    var pitchK = TankGame.View && TankGame.View.isPitched() ? TankGame.View.k : 1;
    (this.enemySkillFx || []).forEach(function (effect) {
      if (!effect.points || effect.points.length < 2) { return; }
      var alpha = Math.max(0, effect.life / effect.maxLife);
      context.save();
      context.globalCompositeOperation = "lighter";
      context.globalAlpha = alpha;
      context.strokeStyle = effect.color || "#6ef4ff";
      context.lineWidth = 3;
      context.shadowColor = effect.color || "#6ef4ff";
      context.shadowBlur = 18;
      for (var index = 1; index < effect.points.length; index += 1) {
        var from = effect.points[index - 1];
        var to = effect.points[index];
        context.save();
        context.translate(from.x, from.y - lift);
        if (TankGame.View) { TankGame.View.billboard(context); }
        var dx = to.x - from.x;
        var dy = (to.y - from.y) * pitchK;
        context.beginPath();
        context.moveTo(0, 0);
        context.lineTo(dx * 0.34, dy * 0.34 + 12);
        context.lineTo(dx * 0.68, dy * 0.68 - 10);
        context.lineTo(dx, dy);
        context.stroke();
        context.restore();
      }
      context.restore();
    });
  };

  // 无尽普通关钥匙：世界内 2.5D 金色钥匙（小地图永远不画它）。
  Game.prototype.drawEndlessKey = function (context) {
    var key = this.worldMap && this.worldMap.key;
    if (!key || !key.active || key.picked) { return; }
    var lift = TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0;
    var time = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
    var bob = Math.sin(time * 3.2) * 4;
    context.save();
    context.globalAlpha = 0.5 + Math.sin(time * 4) * 0.18;
    context.strokeStyle = "#ffd166";
    context.fillStyle = "rgba(255, 196, 64, 0.16)";
    context.lineWidth = 2.5;
    context.shadowColor = "#ffbf3c";
    context.shadowBlur = 18;
    context.beginPath();
    context.ellipse(key.x, key.y + 4, 30, 15, 0, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.restore();
    context.save();
    context.translate(key.x, key.y - lift - 10 + bob);
    if (TankGame.View) { TankGame.View.billboard(context); }
    context.rotate(-0.45 + Math.sin(time * 1.7) * 0.12);
    context.shadowColor = "#ffcf4a";
    context.shadowBlur = 20;
    context.strokeStyle = "#fff1b8";
    context.fillStyle = "#ffd166";
    context.lineWidth = 4;
    context.lineCap = "round";
    context.beginPath();
    context.arc(-12, 0, 9, 0, Math.PI * 2);
    context.stroke();
    context.beginPath();
    context.moveTo(-3, 0); context.lineTo(24, 0);
    context.lineTo(24, 8); context.moveTo(16, 0); context.lineTo(16, 7);
    context.stroke();
    context.fillStyle = "#fff8d6";
    context.beginPath(); context.arc(-12, 0, 3, 0, Math.PI * 2); context.fill();
    context.shadowBlur = 0;
    [[-24, -18], [20, -20], [10, 15], [-28, 12]].forEach(function (spark, index) {
      context.globalAlpha = 0.45 + Math.sin(time * 6 + index) * 0.35;
      context.fillStyle = "#fff5c2";
      context.beginPath(); context.arc(spark[0], spark[1] + bob * 0.4, 1.8, 0, Math.PI * 2); context.fill();
    });
    context.restore();
  };

  // BOSS 关逃生通道：关闭是带碰撞的红色闸门，BOSS 死后转绿并旋转开启。
  Game.prototype.drawEndlessEscapeGate = function (context) {
    var gate = this.worldMap && this.worldMap.escapeGate;
    if (!gate) { return; }
    var lift = TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0;
    var time = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
    var open = gate.open;
    var progress = open ? Math.max(0.001, Math.min(1, gate.animation || 0)) : 0;
    var color = open ? "#8cf6c3" : "#ff6b6b";
    context.save();
    context.globalAlpha = open ? 0.5 + progress * 0.35 : 0.42 + Math.sin(time * 5) * 0.12;
    context.strokeStyle = color;
    context.fillStyle = open ? "rgba(70, 230, 190, 0.18)" : "rgba(255, 83, 83, 0.12)";
    context.lineWidth = 4;
    context.setLineDash(open ? [] : [10, 8]);
    context.shadowColor = color;
    context.shadowBlur = 18;
    context.beginPath();
    context.ellipse(gate.x, gate.y, gate.radius * (open ? progress : 1), gate.radius * 0.48 * (open ? progress : 1), 0, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.setLineDash([]);
    context.restore();
    context.save();
    context.translate(gate.x, gate.y - lift);
    if (TankGame.View) { TankGame.View.billboard(context); }
    // 两侧门柱。
    [-1, 1].forEach(function (side) {
      context.fillStyle = "#172126";
      context.strokeStyle = color;
      context.lineWidth = 2;
      context.fillRect(side * 45 - 8, -65, 16, 72);
      context.strokeRect(side * 45 - 8, -65, 16, 72);
      context.fillStyle = color;
      context.shadowColor = color;
      context.shadowBlur = 12;
      context.beginPath(); context.arc(side * 45, -61, 5, 0, Math.PI * 2); context.fill();
    });
    context.shadowBlur = 0;
    if (!open) {
      context.strokeStyle = "rgba(255, 113, 92, 0.8)";
      context.lineWidth = 2;
      for (var bar = -32; bar <= 32; bar += 16) {
        context.beginPath(); context.moveTo(bar, -58); context.lineTo(bar, -2); context.stroke();
      }
      context.fillStyle = "#ffe1d6";
      context.font = "700 11px Consolas, monospace";
      context.textAlign = "center";
      context.fillText("通道封锁", 0, -76);
    } else {
      context.save();
      context.translate(0, -32);
      context.globalCompositeOperation = "lighter";
      context.shadowColor = "#8cf6c3";
      context.shadowBlur = 24;
      for (var ring = 0; ring < 3; ring += 1) {
        context.strokeStyle = ring === 1 ? "#d9fff0" : "#54e7c0";
        context.lineWidth = 4 - ring;
        context.beginPath();
        context.ellipse(0, 0, (16 + ring * 10) * progress, (28 + ring * 7) * progress, time * (ring % 2 ? -0.8 : 0.8), 0, Math.PI * 2);
        context.stroke();
      }
      context.restore();
      context.fillStyle = "#d9fff0";
      context.font = "700 11px Consolas, monospace";
      context.textAlign = "center";
      context.fillText("逃生通道 · 开启", 0, -76);
    }
    context.restore();
  };

  // 无尽敌人基地：2.5D 堡垒建筑（受损 / 摧毁 / 血条 / 出兵特效）。
  Game.prototype.drawEnemyBase = function (context) {
    var base = this.enemyBase;
    if (!base) { return; }
    var theme = (this.worldMap && this.worldMap.endlessTheme) || { accent: "#5cecff", wall: "#2d697c", wallLight: "#70e5ff" };
    var lift = TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0;
    var ratio = Math.max(0, Math.min(1, base.health / Math.max(1, base.maxHealth)));
    var flash = base.hitFlash > 0;
    var destroyed = !base.alive;
    var time = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
    // 地面阴影 / 出兵预警圈（地面贴花，随 2.5D 压扁）。
    context.save();
    context.fillStyle = "rgba(0, 0, 0, 0.42)";
    context.beginPath();
    context.ellipse(base.x, base.y + 8, 54, 27, 0, 0, Math.PI * 2);
    context.fill();
    if (base.spawnFlash > 0) {
      var spawnProgress = 1 - base.spawnFlash / 0.7;
      context.strokeStyle = "rgba(255, 177, 92, " + (0.85 * (1 - spawnProgress * 0.4)) + ")";
      context.lineWidth = 4;
      context.beginPath();
      context.arc(base.lastSpawnX, base.lastSpawnY, 18 + spawnProgress * 32, 0, Math.PI * 2);
      context.stroke();
    }
    context.restore();
    context.save();
    context.translate(base.x, base.y - lift);
    if (TankGame.View && TankGame.View.isPitched()) { TankGame.View.billboard(context); }
    // 八边形基座 / 侧壁。
    context.fillStyle = destroyed ? "#1c1918" : (flash ? "#b8ecff" : "#192a30");
    context.beginPath();
    context.moveTo(-48, -10); context.lineTo(-37, -34); context.lineTo(-14, -44); context.lineTo(18, -42);
    context.lineTo(40, -29); context.lineTo(50, -6); context.lineTo(36, 17); context.lineTo(-2, 24); context.lineTo(-38, 14);
    context.closePath();
    context.fill();
    context.strokeStyle = destroyed ? "#49433f" : theme.wallLight;
    context.lineWidth = 2.5;
    context.stroke();
    if (!destroyed) {
      context.fillStyle = theme.wall;
      context.beginPath();
      context.moveTo(-42, -10); context.lineTo(-31, -29); context.lineTo(-11, -37); context.lineTo(15, -35);
      context.lineTo(34, -24); context.lineTo(42, -6); context.lineTo(30, 10); context.lineTo(-2, 16); context.lineTo(-32, 8);
      context.closePath();
      context.fill();
      context.fillStyle = "rgba(255, 255, 255, 0.12)";
      context.beginPath();
      context.moveTo(-38, -12); context.lineTo(-28, -28); context.lineTo(-10, -35); context.lineTo(14, -33);
      context.lineTo(14, -27); context.lineTo(-10, -29); context.lineTo(-25, -23); context.lineTo(-33, -9);
      context.closePath();
      context.fill();
      // 四角装甲块。
      context.fillStyle = "#253d43";
      [[-34, -17], [28, -22], [-30, 0], [27, -2]].forEach(function (bolt) {
        context.beginPath();
        context.arc(bolt[0], bolt[1], 5, 0, Math.PI * 2);
        context.fill();
        context.strokeStyle = theme.wallLight;
        context.lineWidth = 1.2;
        context.stroke();
      });
      // 中央指挥塔与反应核心。
      context.fillStyle = "#1a2529";
      context.fillRect(-17, -37, 34, 27);
      context.fillStyle = theme.wall;
      context.fillRect(-13, -34, 26, 21);
      context.fillStyle = flash ? "#ffffff" : theme.accent;
      context.shadowColor = theme.accent;
      context.shadowBlur = 16;
      context.beginPath();
      context.arc(0, -23, 6.5 + Math.sin(time * 5) * 1.2, 0, Math.PI * 2);
      context.fill();
      context.shadowBlur = 0;
      context.fillStyle = "#0b1518";
      context.fillRect(-7, -44, 14, 10);
      // 雷达 / 炮塔附件：随受损阶段歪斜。
      context.save();
      context.translate(23, -29);
      context.rotate((destroyed ? 0.55 : -0.25) + Math.sin(time * 1.8) * (ratio < 0.66 ? 0.05 : 0.18));
      context.fillStyle = "#243c42";
      context.fillRect(-3, -8, 6, 12);
      context.fillStyle = theme.wallLight;
      context.beginPath();
      context.ellipse(0, -10, 11, 4.5, 0, 0, Math.PI * 2);
      context.fill();
      context.restore();
      // 左侧导弹舱 / 能源管线。
      context.fillStyle = "#2a3538";
      context.fillRect(-43, -26, 11, 21);
      context.fillStyle = theme.accent;
      context.fillRect(-41, -23, 7, 3);
      context.fillRect(-41, -17, 7, 3);
      context.fillRect(-41, -11, 7, 3);
      // 受损裂纹 / 破损开口。
      if (ratio < 0.66) {
        context.strokeStyle = "#080c0e";
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(-24, 1); context.lineTo(-13, -6); context.lineTo(-8, 3); context.lineTo(2, -2);
        context.moveTo(20, 9); context.lineTo(27, -2); context.lineTo(20, -11);
        context.stroke();
      }
      if (ratio < 0.33) {
        context.fillStyle = "#ff8a3d";
        context.globalAlpha = 0.55 + Math.sin(time * 9) * 0.25;
        context.beginPath();
        context.arc(-17, -10, 4.5, 0, Math.PI * 2);
        context.arc(17, 3, 3.5, 0, Math.PI * 2);
        context.fill();
        context.globalAlpha = 1;
      }
      // 血条。
      context.fillStyle = "rgba(6, 10, 11, 0.92)";
      context.fillRect(-47, -62, 94, 9);
      context.fillStyle = ratio > 0.5 ? "#ffb15c" : "#ff715c";
      context.fillRect(-45, -60, 90 * ratio, 5);
      context.strokeStyle = "rgba(255, 239, 205, 0.7)";
      context.lineWidth = 1;
      context.strokeRect(-47, -62, 94, 9);
      context.fillStyle = "#ffe7bd";
      context.font = "700 9px Consolas, monospace";
      context.textAlign = "center";
      context.fillText("ENEMY BASE · " + Math.ceil(base.health), 0, -67);
    } else {
      // 摧毁态：断壁残垣 + 暗红余烬。
      context.fillStyle = "#2a2523";
      context.beginPath();
      context.moveTo(-42, 0); context.lineTo(-30, -20); context.lineTo(-10, -11); context.lineTo(5, -27);
      context.lineTo(20, -9); context.lineTo(37, -18); context.lineTo(44, 4); context.lineTo(12, 18); context.lineTo(-24, 14);
      context.closePath();
      context.fill();
      context.strokeStyle = "#5c514b";
      context.lineWidth = 2;
      context.stroke();
      context.strokeStyle = "#171414";
      context.lineWidth = 4;
      context.beginPath();
      context.moveTo(-25, -15); context.lineTo(-5, 5); context.lineTo(10, -17); context.lineTo(29, 4);
      context.stroke();
      context.fillStyle = "rgba(255, 112, 48, " + (0.35 + Math.sin(time * 7) * 0.2) + ")";
      context.shadowColor = "#ff6b2c";
      context.shadowBlur = 14;
      context.beginPath();
      context.arc(-9, -4, 4, 0, Math.PI * 2);
      context.arc(18, -3, 3, 0, Math.PI * 2);
      context.fill();
    }
    context.restore();
  };

  Game.prototype.drawSkinGroundEffects = function (context) {
    var self = this;
    (this.lavaMeteors || []).forEach(function (meteor) {
      var progress = 1 - Math.max(0, meteor.timer) / Math.max(0.001, meteor.maxTimer);
      context.save();
      context.globalAlpha = 0.55 + progress * 0.35;
      context.strokeStyle = "#ffb347";
      context.fillStyle = "rgba(255, 92, 36, 0.16)";
      context.lineWidth = 3;
      context.shadowColor = "#ff5a24";
      context.shadowBlur = 16;
      context.beginPath();
      context.arc(meteor.x, meteor.y, meteor.radius, 0, Math.PI * 2);
      context.fill();
      context.stroke();
      context.setLineDash([10, 8]);
      context.beginPath();
      context.arc(meteor.x, meteor.y, meteor.radius * Math.max(0.1, progress), 0, Math.PI * 2);
      context.stroke();
      context.setLineDash([]);
      context.restore();
    });
  };

  Game.prototype.drawSkinForegroundEffects = function (context) {
    var self = this;
    var lift = TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0;
    var pitchK = TankGame.View && TankGame.View.isPitched() ? TankGame.View.k : 1;
    (this.lavaMeteors || []).forEach(function (meteor) {
      var progress = 1 - Math.max(0, meteor.timer) / Math.max(0.001, meteor.maxTimer);
      var altitude = (1 - progress) * 340;
      context.save();
      context.translate(meteor.x - (1 - progress) * 80, meteor.y - lift - altitude);
      if (TankGame.View) { TankGame.View.billboard(context); }
      context.globalAlpha = 0.92;
      context.fillStyle = "#ffd166";
      context.shadowColor = "#ff4b1f";
      context.shadowBlur = 26;
      context.beginPath();
      context.arc(0, 0, 13, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = "rgba(255, 118, 45, 0.78)";
      context.lineWidth = 7;
      context.beginPath();
      context.moveTo(-12, 14);
      context.lineTo(-56, 106);
      context.stroke();
      context.restore();
    });
    (this.chainLightningFx || []).forEach(function (effect) {
      var alpha = Math.max(0, effect.life / effect.maxLife);
      context.save();
      context.globalCompositeOperation = "lighter";
      context.globalAlpha = alpha;
      context.strokeStyle = "#c8fbff";
      context.lineWidth = 3;
      context.lineJoin = "round";
      context.lineCap = "round";
      context.shadowColor = "#35dfff";
      context.shadowBlur = 18;
      for (var index = 1; index < effect.points.length; index += 1) {
        var from = effect.points[index - 1];
        var to = effect.points[index];
        context.save();
        context.translate(from.x, from.y - lift);
        if (TankGame.View) { TankGame.View.billboard(context); }
        var dx = to.x - from.x;
        var dy = (to.y - from.y) * pitchK;
        var distance = Math.hypot(dx, dy) || 1;
        var normalX = -dy / distance;
        var normalY = dx / distance;
        context.beginPath();
        context.moveTo(0, 0);
        for (var step = 1; step < 4; step += 1) {
          var fraction = step / 4;
          var jitter = (((step + index * 3) % 2) ? 1 : -1) * Math.min(22, distance * 0.12);
          context.lineTo(dx * fraction + normalX * jitter, dy * fraction + normalY * jitter);
        }
        context.lineTo(dx, dy);
        context.stroke();
        context.restore();
      }
      context.restore();
    });
    if (this.emShieldFlash > 0 && this.player && this.player.alive) {
      context.save();
      context.translate(this.player.x, this.player.y - lift);
      if (TankGame.View) { TankGame.View.billboard(context); }
      context.globalCompositeOperation = "lighter";
      context.globalAlpha = Math.min(1, this.emShieldFlash / 0.32);
      context.strokeStyle = "#b5fcff";
      context.lineWidth = 4;
      context.shadowColor = "#48eaff";
      context.shadowBlur = 24;
      context.beginPath();
      context.arc(0, 0, 42 + (0.32 - this.emShieldFlash) * 120, 0, Math.PI * 2);
      context.stroke();
      context.restore();
    }
  };

  Game.prototype.render = function (interpolation) {
    var context = this.context;
    var viewportWidth = Config.viewportWidth || this.canvas.width;
    var viewportHeight = Config.viewportHeight || this.canvas.height;
    var cinematicActive = this.state === Config.states.CINEMATIC && this.cinematic;
    if (cinematicActive) {
      this.cinematic.renderOffset = Math.max(0, Math.min(1, Number(interpolation) || 0)) * Config.fixedStep;
    }
    var cinematicView = cinematicActive ? this.cinematic.getCameraView() : null;
    var bounds = cinematicActive ? this.cinematic.getBounds(120) : this.getCameraBounds(80);
    // 过场自带 zoom/focus，混用俯仰会错位；过场期间强制按平铺绘制。
    if (cinematicActive && TankGame.View) { TankGame.View.suppressPitch = true; }
    if (!cinematicActive && TankGame.View) { TankGame.View.suppressPitch = false; }
    var pitchedView = Boolean(TankGame.View && TankGame.View.isPitched());
    if (!cinematicActive && this.selectedMode === "online" && this.player.ghost) {
      var ghostViewWidth = Config.viewportWidth / 0.625;
      var ghostViewHeight = Config.viewportHeight / 0.625;
      bounds = {
        left: Math.max(0, this.player.x - ghostViewWidth / 2 - 80),
        top: Math.max(0, this.player.y - ghostViewHeight / 2 - 80),
        right: Math.min(Config.worldWidth, this.player.x + ghostViewWidth / 2 + 80),
        bottom: Math.min(Config.worldHeight, this.player.y + ghostViewHeight / 2 + 80)
      };
    }
    var renderScale = TankGame.Quality ? TankGame.Quality.renderScale : 1;
    context.setTransform(renderScale, 0, 0, renderScale, 0, 0);
    context.clearRect(0, 0, viewportWidth, viewportHeight);
    context.save();
    if (this.shake > 0) {
      context.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    }
    if (cinematicActive) {
      context.translate(viewportWidth / 2, viewportHeight / 2);
      context.scale(cinematicView.zoom, cinematicView.zoom);
      context.translate(-cinematicView.focusX, -cinematicView.focusY);
    } else {
      if (this.selectedMode === "online" && this.player.ghost) {
        context.translate(Config.viewportWidth / 2, Config.viewportHeight / 2);
        context.scale(0.625, 0.625);
        context.translate(-this.player.x, -this.player.y);
      } else {
        // 斜俯视：先压扁再平移，屏幕 y = (worldY - camera.y) * k。
        // 顺序不能反——先平移再压扁会把相机位移也压掉，画面直接飞出可视区。
        if (TankGame.View && TankGame.View.isPitched()) { context.scale(1, TankGame.View.k); }
        context.translate(-this.camera.x, -this.camera.y);
      }
    }
    // 开场动画的远景阶段：镜头拉到能看见整张 7200×4800 地图时，
    // 逐帧画地面格/墙体/装饰会直接掉到个位数 FPS。这里改用一次性预渲染的背景板。
    var useCinematicBackdrop = Boolean(!this.cinematicBackdropDisabled &&
      cinematicActive && cinematicView && cinematicView.zoom < 0.55 &&
      this.worldMap && this.worldMap.isBossMap && TankGame.Battlefield && TankGame.Battlefield.buildMapBackdrop);
    if (useCinematicBackdrop) {
      if (!this.cinematicBackdrop || this.cinematicBackdropMap !== this.worldMap) {
        this.cinematicBackdrop = TankGame.Battlefield.buildMapBackdrop(this.worldMap, 0.4);
        this.cinematicBackdropMap = this.worldMap;
      }
      if (this.cinematicBackdrop) {
        context.drawImage(this.cinematicBackdrop, 0, 0, Config.worldWidth, Config.worldHeight);
        TankGame.Map.drawFirePatches(context, this.worldMap, bounds);
        TankGame.Map.drawSpawnMarkers(context, this.worldMap);
        this.cinematic.drawRotorWash(context);
        this.cinematic.drawBoss(context);
        this.cinematic.drawAircraft(context);
        context.restore();
        context.setTransform(renderScale, 0, 0, renderScale, 0, 0);
        this.cinematic.drawScreenOverlay(context);
        if (TankGame.View) { TankGame.View.suppressPitch = false; }
        return;
      }
      useCinematicBackdrop = false;
    }

    var visibleObstacles = null;
    if (pitchedView && TankGame.Battlefield) {
      TankGame.Battlefield.drawGround(context, this.worldMap, bounds);
      // 中央石台画在地面之后、墙根阴影之前：墙的影子才能落在石板上。
      if (TankGame.Battlefield.drawStonePlatform) { TankGame.Battlefield.drawStonePlatform(context, this.worldMap); }
      visibleObstacles = TankGame.Map.queryObstacles(this.worldMap, bounds.left, bounds.top, bounds.right, bounds.bottom);
      TankGame.Battlefield.drawGroundShadows(context, this.worldMap, visibleObstacles);
    } else {
      this.drawGround(context, bounds);
      this.drawCampusGrid(context, bounds);
    }
    if (this.drawFieldSite) { this.drawFieldSite(context); }
    if (!pitchedView) { this.drawTracks(context); }
    this.drawWrecks(context);
    TankGame.Map.draw(context, this.worldMap, bounds, pitchedView);
    if (this.siege && TankGame.SiegeArt && TankGame.SiegeArt.drawGround) {
      TankGame.SiegeArt.drawGround(context, this);
    }
    if (pitchedView) {
      // 2.5D 的装饰物单独一层：画在墙、遗骸和坦克之前（2D 的 Map.draw 也是先装饰后墙），
      // 否则一丛草/一块石头挨着坦克就会把它盖住半截。
      // 放在 Map.draw 之后，是因为它会补画水面/火痕/出生点，装饰物要压在这些之上。
      TankGame.Map.queryDecorations(this.worldMap, bounds).forEach(function (decoration) {
        TankGame.Map.drawDecoration(context, decoration, this.worldMap, true);
      }, this);
      if (!this.siege && TankGame.SceneArt && TankGame.SceneArt.drawBaseCompoundGround) {
        TankGame.SceneArt.drawBaseCompoundGround(context, this);
      }
    }
    this.drawBossBattleEffects(context);
    this.drawBossFirePits(context);
    this.drawSkinGroundEffects(context);
    if (cinematicActive) { this.cinematic.drawRotorWash(context); }
    this.drawBossCloneTrails(context);
    this.drawSupportAircraft(context);
    this.drawSupplies(context);
    // 2.5D 下高机关（电容箱 / 电磁场 / 无人机站点 / 电磁栏杆）改由深度队列绘制，
    // 与坦克 / 城墙按 baseY 混排；平铺视图仍在这里整批画。
    if (this.drawTraps && !pitchedView) { this.drawTraps(context); }
    if (this.drawEnergyCans) { this.drawEnergyCans(context); }
    this.drawEnemyHazards(context);
    this.drawEndlessKey(context);
    this.drawEndlessEscapeGate(context);
    if (this.drawFieldCrystals) { this.drawFieldCrystals(context); }
    if (this.drawFieldPoisonTrails) { this.drawFieldPoisonTrails(context); }
    this.drawSpecialEnemyIndicators(context);
    this.drawEliteChargePaths(context);
    if (pitchedView) {
      // 2.5D：墙和坦克按「最靠近镜头的那条边」混排，坦克站在墙后面就会被墙挡住。
      var depthItems = [];
      var tileSize = TankGame.Map.tileSize || 60;
      (visibleObstacles || TankGame.Map.queryObstacles(this.worldMap, bounds.left, bounds.top, bounds.right, bounds.bottom)).forEach(function (obstacle) {
        if (obstacle.kind === "W" || obstacle.kind === "C") { return; }
        depthItems.push({
          depth: obstacle.y + tileSize,
          draw: function () {
            if (TankGame.Battlefield) { TankGame.Battlefield.drawObstacle(context, obstacle, this.worldMap); }
            else { TankGame.Map.drawObstacle(context, obstacle, this.worldMap); }
          }.bind(this)
        });
      }, this);
      var drawDepthTank = function (tank) {
        if (TankGame.Battlefield) { TankGame.Battlefield.drawTankEffects(context, tank); }
        if (TankGame.Native25D && TankGame.Native25D.drawTank(context, tank)) { return; }
        TankGame.Entities.drawTank(context, tank);
      };
      if (this.enemyBase) {
        if (this.siege && TankGame.SiegeArt && TankGame.SiegeArt.appendDepthItems) {
          TankGame.SiegeArt.appendDepthItems(this, context, depthItems);
        } else if (!(TankGame.SceneArt && TankGame.SceneArt.appendBaseDepthItems &&
              TankGame.SceneArt.appendBaseDepthItems(this, context, depthItems))) {
          depthItems.push({ depth: this.enemyBase.y + 26, draw: function () { this.drawEnemyBase(context); }.bind(this) });
        }
      }
      if (this.drawTraps) {
        if (!(TankGame.SceneArt && TankGame.SceneArt.appendTrapDepthItems &&
              TankGame.SceneArt.appendTrapDepthItems(this, context, depthItems))) {
          this.drawTraps(context);
        }
      }
      this.enemies.forEach(function (enemy) {
        if (cinematicActive && enemy === this.cinematic.boss) { return; }
        var enemyDepth = TankGame.Entities && TankGame.Entities.getDepthY ? TankGame.Entities.getDepthY(enemy) : enemy.y;
        depthItems.push({ depth: enemyDepth, draw: function () { drawDepthTank(enemy); } });
      }, this);
      (this.remotePlayers || []).forEach(function (remote) {
        if (remote && remote.alive !== false) {
          var remoteDepth = TankGame.Entities && TankGame.Entities.getDepthY ? TankGame.Entities.getDepthY(remote) : remote.y;
          depthItems.push({ depth: remoteDepth, draw: function () { drawDepthTank(remote); } });
        }
      });
      if (this.player.alive && (this.player.ghost || this.player.paradiseMade || this.player.invulnerable <= 0 || Math.floor(this.elapsed * 10) % 2 === 0)) {
        var playerDepth = TankGame.Entities && TankGame.Entities.getDepthY ? TankGame.Entities.getDepthY(this.player) : this.player.y;
        depthItems.push({ depth: playerDepth, draw: function () { drawDepthTank(this.player); }.bind(this) });
      }
      depthItems.sort(function (a, b) { return a.depth - b.depth; });
      depthItems.forEach(function (item) { item.draw(); });
    } else {
      // 平铺（原版风格）：保持老顺序，坦克永远压在墙上面
      if (this.siege && TankGame.SiegeArt && TankGame.SiegeArt.drawFlat) { TankGame.SiegeArt.drawFlat(context, this); }
      else if (this.enemyBase) { this.drawEnemyBase(context); }
      this.enemies.forEach(function (enemy) {
        if (!cinematicActive || enemy !== this.cinematic.boss) { TankGame.Entities.drawTank(context, enemy); }
      }, this);
      (this.remotePlayers || []).forEach(function (remote) {
        if (remote && remote.alive !== false) { TankGame.Entities.drawTank(context, remote); }
      });
      if (this.player.alive && (this.player.ghost || this.player.paradiseMade || this.player.invulnerable <= 0 || Math.floor(this.elapsed * 10) % 2 === 0)) {
        TankGame.Entities.drawTank(context, this.player);
      }
    }
    this.drawMarkedTarget(context);
    this.drawMortarWarnings(context);
    this.drawRearGuards(context);
    this.drawBraveReviveShield(context);
    if (cinematicActive) {
      this.cinematic.drawBoss(context);
      this.cinematic.drawAircraft(context);
    }
    if (this.drawFieldSiteFront) { this.drawFieldSiteFront(context); }
    this.bullets.forEach(function (bullet) { TankGame.Entities.drawBullet(context, bullet); });
    this.drawEnemySkillFx(context);
    if (this.drawEliteBounceBullets) { this.drawEliteBounceBullets(context); }
    if (this.drawFieldSlashes) { this.drawFieldSlashes(context); }
    if (this.drawTrapProjectiles) { this.drawTrapProjectiles(context); }
    this.drawBossLasers(context);
    this.drawSkinForegroundEffects(context);
    this.drawMuzzleFlashes(context);
    if (this.jammerFlash > 0 && this.player.alive) {
      context.save();
      context.globalAlpha = this.jammerFlash / 0.45;
      context.strokeStyle = "#72cfff";
      context.lineWidth = 5;
      context.beginPath();
      context.arc(this.player.x, this.player.y, 80 + (0.45 - this.jammerFlash) * 900, 0, Math.PI * 2);
      context.stroke();
      context.restore();
    }
    TankGame.Effects.draw(context);
    if (!this.player.alive && this.lives > 0 && this.respawnTimer > 0) {
      this.drawRespawnMessage(context);
    }
    context.restore();
    // 屏幕空间 HUD/气氛层也按逻辑坐标绘制，这里重新套上内部渲染缩放。
    context.setTransform(renderScale, 0, 0, renderScale, 0, 0);
    if (pitchedView && TankGame.Battlefield) {
      TankGame.Battlefield.drawAtmosphere(context, viewportWidth, viewportHeight, renderScale);
    }
    if (this.isBossBattleActive() && [Config.states.CINEMATIC, Config.states.COUNTDOWN].indexOf(this.state) === -1) { this.drawBossWarParticles(context); }
    if (cinematicActive) { this.cinematic.drawScreenOverlay(context); }
    if ([Config.states.COUNTDOWN, Config.states.PLAYING, Config.states.PAUSED].indexOf(this.state) !== -1) {
      if (this.selectedMode === "endless" && this.worldMap && this.worldMap.isEndlessLayout) {
        // 无尽专用 2.5D 小地图是独立的 160×110 DOM canvas，由 main.js 每帧调用 drawEndlessMinimap。
      } else if (this.selectedMode !== "online") {
        this.drawTacticalRadar(context);
      }
      this.drawPerspectiveIndicators(context);
      if (this.selectedMode !== "online") { this.drawLowHealthWarning(context); }
    }
    if (cinematicActive && TankGame.View) { TankGame.View.suppressPitch = false; }
  };

Game.prototype.drawMortarWarnings = function (context) {
    this.mortarWarnings.forEach(function (warning) {
      if (!warning.alive) { return; }
      context.save();
      context.globalAlpha = 0.34;
      context.fillStyle = "#e34336";
      context.shadowColor = "rgba(227, 67, 54, 0.65)";
      context.shadowBlur = 10;
      context.beginPath();
      context.arc(warning.x, warning.y, warning.radius, 0, Math.PI * 2);
      context.fill();
      context.globalAlpha = 0.86;
      context.strokeStyle = "#ff5b4f";
      context.lineWidth = 3;
      context.beginPath();
      context.arc(warning.x, warning.y, warning.radius, 0, Math.PI * 2);
      context.stroke();
      context.strokeStyle = "rgba(255, 226, 194, 0.92)";
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(warning.x - warning.radius - 9, warning.y);
      context.lineTo(warning.x - warning.radius + 12, warning.y);
      context.moveTo(warning.x + warning.radius - 12, warning.y);
      context.lineTo(warning.x + warning.radius + 9, warning.y);
      context.moveTo(warning.x, warning.y - warning.radius - 9);
      context.lineTo(warning.x, warning.y - warning.radius + 12);
      context.moveTo(warning.x, warning.y + warning.radius - 12);
      context.lineTo(warning.x, warning.y + warning.radius + 9);
      context.stroke();
      context.strokeStyle = "rgba(255, 240, 210, 0.74)";
      context.lineWidth = 1.5;
      context.beginPath();
      context.moveTo(warning.x - warning.radius * 0.7, warning.y - warning.radius * 0.7);
      context.lineTo(warning.x - warning.radius * 0.42, warning.y - warning.radius * 0.7);
      context.lineTo(warning.x - warning.radius * 0.7, warning.y - warning.radius * 0.42);
      context.moveTo(warning.x + warning.radius * 0.7, warning.y - warning.radius * 0.7);
      context.lineTo(warning.x + warning.radius * 0.42, warning.y - warning.radius * 0.7);
      context.lineTo(warning.x + warning.radius * 0.7, warning.y - warning.radius * 0.42);
      context.moveTo(warning.x - warning.radius * 0.7, warning.y + warning.radius * 0.7);
      context.lineTo(warning.x - warning.radius * 0.42, warning.y + warning.radius * 0.7);
      context.lineTo(warning.x - warning.radius * 0.7, warning.y + warning.radius * 0.42);
      context.moveTo(warning.x + warning.radius * 0.7, warning.y + warning.radius * 0.7);
      context.lineTo(warning.x + warning.radius * 0.42, warning.y + warning.radius * 0.7);
      context.lineTo(warning.x + warning.radius * 0.7, warning.y + warning.radius * 0.42);
      context.stroke();
      context.fillStyle = "rgba(255, 242, 218, 0.95)";
      context.beginPath();
      context.arc(warning.x, warning.y, 3, 0, Math.PI * 2);
      context.fill();
      context.restore();
    });
  };

  Game.prototype.drawMarkedTarget = function (context) {
    var target = this.markedTarget;
    if (this.selectedMode !== "endless" || !this.endlessPermanent.tracking || !target || !target.alive) { return; }
    var scale = target.visualScale || 1;
    var drawY = target.y - (target.leapHeight || 0);
    var width = 56 * scale;
    var height = 50 * scale;
    context.save();
    context.translate(target.x, drawY);
    if (TankGame.View && TankGame.View.isPitched()) { TankGame.View.billboard(context); }
    context.strokeStyle = "rgba(0, 150, 255, 0.98)";
    context.fillStyle = "rgba(0, 150, 255, 0.08)";
    context.lineWidth = 3;
    context.fillRect(-width / 2, -height / 2, width, height);
    context.strokeRect(-width / 2, -height / 2, width, height);
    context.fillStyle = "#ffe66d";
    context.shadowColor = "#ffe66d";
    context.shadowBlur = 10;
    context.font = "700 32px Consolas, monospace";
    context.textAlign = "center";
    context.textBaseline = "bottom";
    context.fillText("+", 0, -height / 2 - 7);
    context.restore();
  };

  Game.prototype.drawSpecialEnemyIndicators = function (context) {
    var self = this;
    this.enemies.forEach(function (enemy) {
      if (!enemy.alive || (!enemy.isBoss && !enemy.isBossClone)) { return; }
      if (enemy.leapHeight > 0) {
        context.save();
        context.globalAlpha = 0.38 * (1 - enemy.leapHeight / 68);
        context.fillStyle = "#120707";
        context.beginPath();
        context.ellipse(enemy.x, enemy.y + 23, 30, 13, 0, 0, Math.PI * 2);
        context.fill();
        context.restore();
      }
      if (enemy.bossState === "charging_prepare") {
        var chargeWidth = 56 * (enemy.visualScale || 1);
        context.save();
        context.translate(enemy.x, enemy.y);
        context.rotate(enemy.bossChargeAngle);
        var chargeFill = context.createLinearGradient(0, 0, Config.bossTank.chargeDistance, 0);
        chargeFill.addColorStop(0, "rgba(190, 20, 28, 0.16)");
        chargeFill.addColorStop(1, "rgba(190, 20, 28, 0)");
        context.fillStyle = chargeFill;
        context.fillRect(0, -chargeWidth / 2, Config.bossTank.chargeDistance, chargeWidth);
        self.drawChargePreviewGradient(context, Config.bossTank.chargeDistance, 5, [255, 55, 45], [18, 11]);
        context.restore();
      }
      if (!enemy.active_skill) { return; }
      var state = enemy.skill_states[enemy.active_skill];
      if ((enemy.active_skill === "gatling" || enemy.active_skill === "bomb" || enemy.active_skill === "mortar") && state.phase === "charge") {
        var chargeConfig = self.getBossSkillConfig(enemy.active_skill);
        var chargeProgress = 1 - Math.max(0, state.timer) / chargeConfig.charge;
        context.save();
        context.strokeStyle = enemy.active_skill === "gatling" ? "#ffd700" : (enemy.active_skill === "mortar" ? "#ff4fc3" : "#ff7a00");
        context.lineWidth = 5;
        context.shadowColor = context.strokeStyle;
        context.shadowBlur = 18;
        context.translate(enemy.x, enemy.y - (enemy.leapHeight || 0) - (TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0));
        // 蓄力环是竖直的指示环，不能被地面压扁
        if (TankGame.View && TankGame.View.isPitched()) { TankGame.View.billboard(context); }
        context.beginPath();
        context.arc(0, 0, 42, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * chargeProgress);
        context.stroke();
        context.restore();
      }
      if (enemy.active_skill === "laser" && (state.phase === "charge" || state.phase === "fire_delay")) {
        var laserProgress = state.phase === "fire_delay" ? 1 : 1 - Math.max(0, state.timer) / self.getBossSkillConfig("laser").charge;
        var length = Math.hypot(Config.worldWidth, Config.worldHeight);
        var laserPulse = state.phase === "fire_delay" ? 1 : 0.45 + (Math.sin(self.elapsed * 28) + 1) * 0.275;
        context.save();
        context.globalAlpha = (0.25 + laserProgress * 0.7) * laserPulse;
        context.strokeStyle = state.phase === "fire_delay" ? "#fff4a8" : "#ff3b30";
        context.lineWidth = 2 + laserProgress * 5 + laserPulse * 2;
        context.shadowColor = state.phase === "fire_delay" ? "#fff4a8" : "#ff3b30";
        context.shadowBlur = 8 + laserPulse * 18;
        context.setLineDash(state.phase === "fire_delay" ? [] : [13, 9]);
        context.beginPath();
        context.moveTo(enemy.x, enemy.y);
        context.lineTo(enemy.x + Math.cos(state.aimAngle) * length, enemy.y + Math.sin(state.aimAngle) * length);
        context.stroke();
        context.restore();
      }
    });
  };

Game.prototype.drawEliteChargePaths = function (context) {
    var self = this;
    this.enemies.forEach(function (enemy) {
      if (!enemy.alive || !enemy.isElite || enemy.eliteState !== "charging_prepare") { return; }
      var length = Config.eliteTank.chargeDistance;
      var width = 56 * (enemy.visualScale || 1);
      context.save();
      context.translate(enemy.x, enemy.y);
      context.rotate(enemy.chargeAngle);
      var chargeFill = context.createLinearGradient(0, 0, length, 0);
      chargeFill.addColorStop(0, "rgba(190, 20, 28, 0.18)");
      chargeFill.addColorStop(1, "rgba(190, 20, 28, 0)");
      context.fillStyle = chargeFill;
      context.fillRect(0, -width / 2, length, width);
      self.drawChargePreviewGradient(context, length, 4, [255, 63, 54], [18, 12]);
      context.restore();
    });
  };

  Game.prototype.drawChargePreviewGradient = function (context, length, lineWidth, color, dash) {
    var gradient = context.createLinearGradient(0, 0, length, 0);
    gradient.addColorStop(0, "rgba(" + color.join(",") + ",1)");
    gradient.addColorStop(1, "rgba(" + color.join(",") + ",0)");
    context.strokeStyle = gradient;
    context.lineWidth = lineWidth;
    context.setLineDash(dash);
    context.beginPath();
    context.moveTo(0, 0);
    context.lineTo(length, 0);
    context.stroke();
    context.setLineDash([]);
  };

  // 无尽专用 160×110 2.5D 小地图（DOM canvas 覆盖层，由 main.js 每帧调用）。
  // 安全红线：此函数只画地形 / 玩家 / 敌人 / 基地 / 目标文字 / BOSS 通道；
  // 不读取、不绘制钥匙、钥匙携带状态或任何钥匙方向。
  Game.prototype.drawEndlessMinimap = function (context, width, height) {
    width = width || 160;
    height = height || 110;
    context.clearRect(0, 0, width, height);
    if (!this.worldMap || !this.worldMap.isEndlessLayout) { return; }
    var map = this.worldMap;
    var theme = map.endlessTheme || { floor: "#16303a", floorAlt: "#224955", wall: "#2d697c", wallLight: "#70e5ff", accent: "#5cecff" };
    var left = 6;
    var top = 15;
    var mapWidth = width - 24;
    var mapHeight = height - 29;
    var skew = 12;
    var project = function (worldX, worldY) {
      var u = Math.max(0, Math.min(1, worldX / Config.worldWidth));
      var v = Math.max(0, Math.min(1, worldY / Config.worldHeight));
      return { x: left + u * mapWidth + v * skew, y: top + v * mapHeight };
    };
    var drawTerrain = function (target) {
      target.save();
      target.fillStyle = "rgba(4, 12, 15, 0.94)";
      target.fillRect(0, 0, width, height);
      target.beginPath();
      target.moveTo(left, top);
      target.lineTo(left + mapWidth, top);
      target.lineTo(left + mapWidth + skew, top + mapHeight);
      target.lineTo(left + skew, top + mapHeight);
      target.closePath();
      target.fillStyle = theme.floor;
      target.fill();
      target.save();
      target.clip();
      target.fillStyle = theme.floorAlt;
      for (var stripe = 0; stripe < 5; stripe += 1) {
        var stripeV = (stripe + 0.5) / 5;
        var stripeY = top + stripeV * mapHeight;
        target.globalAlpha = stripe % 2 === 0 ? 0.26 : 0.12;
        target.beginPath();
        target.moveTo(left + stripeV * skew, stripeY);
        target.lineTo(left + mapWidth + stripeV * skew, stripeY);
        target.lineTo(left + mapWidth + (stripeV + 0.03) * skew, stripeY + mapHeight * 0.03);
        target.lineTo(left + (stripeV + 0.03) * skew, stripeY + mapHeight * 0.03);
        target.closePath();
        target.fill();
      }
      target.globalAlpha = 1;
      (map.obstacles || []).forEach(function (obstacle) {
        if (obstacle.kind !== "#" && obstacle.kind !== "B" && obstacle.kind !== "I") { return; }
        var x1 = obstacle.x;
        var y1 = obstacle.y;
        var x2 = obstacle.x + obstacle.width;
        var y2 = obstacle.y + obstacle.height;
        var a = project(x1, y1);
        var b = project(x2, y1);
        var c = project(x2, y2);
        var d = project(x1, y2);
        target.beginPath();
        target.moveTo(a.x, a.y);
        target.lineTo(b.x, b.y);
        target.lineTo(c.x, c.y);
        target.lineTo(d.x, d.y);
        target.closePath();
        target.fillStyle = obstacle.kind === "B" ? theme.wall : (obstacle.kind === "I" ? theme.wallLight : theme.wall);
        target.globalAlpha = obstacle.kind === "B" ? 0.72 : 0.9;
        target.fill();
        // 2.5D 顶面高光：每块墙的上沿抬高一像素，形成斜俯视厚度。
        target.strokeStyle = theme.wallLight;
        target.globalAlpha = 0.28;
        target.lineWidth = 0.8;
        target.beginPath();
        target.moveTo(a.x, a.y - 1.2);
        target.lineTo(b.x, b.y - 1.2);
        target.stroke();
      });
      target.restore();
      target.globalAlpha = 1;
      target.strokeStyle = theme.accent;
      target.lineWidth = 1.4;
      target.beginPath();
      target.moveTo(left, top);
      target.lineTo(left + mapWidth, top);
      target.lineTo(left + mapWidth + skew, top + mapHeight);
      target.lineTo(left + skew, top + mapHeight);
      target.closePath();
      target.stroke();
      target.restore();
    };
    var canCache = typeof document !== "undefined" && document.createElement;
    if (canCache) {
      var cacheKey = map.navigationRevision + ":" + (map.obstacles || []).length + ":" + (map.environmentId || "");
      if (!this._minimapTerrainCache || this._minimapTerrainCache.map !== map || this._minimapTerrainCache.key !== cacheKey) {
        var cache = document.createElement("canvas");
        cache.width = width;
        cache.height = height;
        var cacheContext = cache.getContext && cache.getContext("2d");
        if (cacheContext) {
          drawTerrain(cacheContext);
          this._minimapTerrainCache = { map: map, key: cacheKey, canvas: cache };
        }
      }
      if (this._minimapTerrainCache && this._minimapTerrainCache.map === map) {
        context.drawImage(this._minimapTerrainCache.canvas, 0, 0);
      } else {
        drawTerrain(context);
      }
    } else {
      drawTerrain(context);
    }
    context.save();
    context.fillStyle = "rgba(235, 248, 255, 0.9)";
    context.font = "700 9px Consolas, monospace";
    context.textAlign = "left";
    context.textBaseline = "middle";
    context.fillText("战术小地图 · 2.5D", 7, 8);
    // 小地图只给目标文字，不出现“钥匙”字样 / 图标 / 方向；HUD 才显示完整携带提示。
    var objective = map.isBossMap ? (map.escapeGate && map.escapeGate.open ? "进入逃生通道" : "击败 BOSS") : "寻找目标";
    if (objective) {
      context.textAlign = "center";
      context.fillStyle = theme.accent;
      context.fillText(objective, width / 2, height - 6);
    }
    // 出生点是公开的已知锚点；普通关用它作为“返回出生点”的提示，不代表钥匙位置。
    if (!map.isBossMap && map.playerSpawn) {
      var spawnPoint = project(map.playerSpawn.x, map.playerSpawn.y);
      context.strokeStyle = "rgba(140, 246, 195, 0.82)";
      context.lineWidth = 1.2;
      context.beginPath();
      context.arc(spawnPoint.x, spawnPoint.y, 3.4, 0, Math.PI * 2);
      context.stroke();
    }
    // 可选逃生通道：只画在 BOSS 图（该图没有钥匙），不会泄露普通关钥匙。
    if (map.isBossMap && map.escapeGate) {
      var gatePoint = project(map.escapeGate.x, map.escapeGate.y);
      context.fillStyle = map.escapeGate.open ? "#8cf6c3" : "#b45b6a";
      context.strokeStyle = map.escapeGate.open ? "#e2fff1" : "#ff9eb1";
      context.lineWidth = 1.2;
      context.beginPath();
      context.arc(gatePoint.x, gatePoint.y, 3.3, 0, Math.PI * 2);
      context.fill();
      context.stroke();
    }
    // 敌人基地（地图实体存在时用其实时血量；摧毁后变暗）。
    var base = this.enemyBase || map.enemyBaseAnchor;
    if (this.siege) {
      var siege = this.siege;
      var siegeTopLeft = project(siege.bounds.x, siege.bounds.y);
      var siegeTopRight = project(siege.bounds.x + siege.bounds.width, siege.bounds.y);
      var siegeBottomRight = project(siege.bounds.x + siege.bounds.width, siege.bounds.y + siege.bounds.height);
      var siegeBottomLeft = project(siege.bounds.x, siege.bounds.y + siege.bounds.height);
      context.save();
      context.beginPath();
      context.moveTo(siegeTopLeft.x, siegeTopLeft.y);
      context.lineTo(siegeTopRight.x, siegeTopRight.y);
      context.lineTo(siegeBottomRight.x, siegeBottomRight.y);
      context.lineTo(siegeBottomLeft.x, siegeBottomLeft.y);
      context.closePath();
      context.fillStyle = siege.fallen ? "rgba(105,105,105,0.25)" : "rgba(92,206,235,0.2)";
      context.fill();
      context.strokeStyle = siege.fallen ? "rgba(170,164,150,0.7)" : theme.accent;
      context.lineWidth = 1.15;
      context.stroke();
      if (siege.core.alive) {
        var corePoint = project(siege.core.x, siege.core.y);
        context.fillStyle = "#ffd166";
        context.strokeStyle = "#fff2b8";
        context.lineWidth = 0.9;
        context.fillRect(corePoint.x - 2.6, corePoint.y - 2.6, 5.2, 5.2);
        context.strokeRect(corePoint.x - 2.6, corePoint.y - 2.6, 5.2, 5.2);
      }
      if (siege.pylon.alive) {
        var pylonPoint = project(siege.pylon.x, siege.pylon.y);
        context.fillStyle = "#69dcff";
        context.beginPath();
        context.arc(pylonPoint.x, pylonPoint.y, 2.2, 0, Math.PI * 2);
        context.fill();
      }
      if (siege.gate.state === "closed" || siege.gate.state === "opening") {
        var gatePointA = project(siege.gate.x - siege.gate.width / 2, siege.gate.y);
        var gatePointB = project(siege.gate.x + siege.gate.width / 2, siege.gate.y);
        context.strokeStyle = "#ffc46b";
        context.lineWidth = 1.6;
        context.beginPath();
        context.moveTo(gatePointA.x, gatePointA.y);
        context.lineTo(gatePointB.x, gatePointB.y);
        context.stroke();
      }
      context.restore();
    } else if (base) {
      var basePoint = project(base.x, base.y);
      var baseAlive = !this.enemyBase || this.enemyBase.alive !== false;
      context.save();
      context.translate(basePoint.x, basePoint.y);
      context.rotate(Math.PI / 4);
      context.fillStyle = baseAlive ? "#ff9b54" : "rgba(120, 112, 104, 0.65)";
      context.strokeStyle = baseAlive ? "#fff0b3" : "rgba(200, 196, 190, 0.45)";
      context.lineWidth = 1.2;
      context.fillRect(-2.8, -2.8, 5.6, 5.6);
      context.strokeRect(-2.8, -2.8, 5.6, 5.6);
      context.restore();
    }
    (this.enemies || []).forEach(function (enemy) {
      if (!enemy || !enemy.alive) { return; }
      var point = project(enemy.x, enemy.y);
      context.fillStyle = enemy.isBoss ? "#ffd166" : (enemy.isElite ? "#ff8f70" : "#ff715c");
      context.beginPath();
      context.arc(point.x, point.y, enemy.isBoss ? 3.2 : (enemy.isElite ? 2.4 : 1.8), 0, Math.PI * 2);
      context.fill();
    });
    if (this.player && this.player.alive) {
      var playerPoint = project(this.player.x, this.player.y);
      context.fillStyle = "#8cf6c3";
      context.strokeStyle = "#04231b";
      context.lineWidth = 1;
      context.beginPath();
      context.arc(playerPoint.x, playerPoint.y, 3.2, 0, Math.PI * 2);
      context.fill();
      context.stroke();
    }
    context.restore();
  };

  Game.prototype.drawTacticalRadar = function (context) {
    var x = (Config.viewportWidth || this.canvas.width) - 205;
    var y = (Config.viewportHeight || this.canvas.height) - 140;
    var width = 180;
    var height = 112.5;
    var scaleX = width / Config.worldWidth;
    var scaleY = height / Config.worldHeight;
    context.save();
    context.fillStyle = "rgba(3, 9, 7, 0.84)";
    context.fillRect(x, y, width, height);
    context.strokeStyle = "rgba(140, 246, 195, 0.65)";
    context.lineWidth = 2;
    context.strokeRect(x, y, width, height);
    context.fillStyle = "rgba(210, 224, 217, 0.23)";
    this.worldMap.obstacles.forEach(function (obstacle) {
      context.fillRect(x + obstacle.x * scaleX, y + obstacle.y * scaleY,
        Math.max(1, obstacle.width * scaleX), Math.max(1, obstacle.height * scaleY));
    });
    this.drawFieldSkillRadarMarker(context, x, y, scaleX, scaleY);
    context.fillStyle = "#f7d87c";
    this.supplies.forEach(function (supply) {
      context.fillRect(x + supply.x * scaleX - 2, y + supply.y * scaleY - 2, 4, 4);
    });
    context.fillStyle = "#ff715c";
    this.enemies.filter(function (enemy) { return enemy.alive; }).forEach(function (enemy) {
      var radarX = x + enemy.x * scaleX;
      var radarY = y + enemy.y * scaleY;
      if (enemy.isTurret) {
        context.fillStyle = "#ff715c";
        context.fillRect(radarX - 3.5, radarY - 3.5, 7, 7);
        context.strokeStyle = "#b9fffa";
        context.lineWidth = 1;
        context.strokeRect(radarX - 3.5, radarY - 3.5, 7, 7);
      } else {
        context.fillStyle = "#ff715c";
        context.beginPath();
        context.arc(radarX, radarY, 3.2, 0, Math.PI * 2);
        context.fill();
      }
    });
    if (this.player.alive) {
      context.fillStyle = "#8cf6c3";
      context.beginPath();
      context.arc(x + this.player.x * scaleX, y + this.player.y * scaleY, 4, 0, Math.PI * 2);
      context.fill();
    }
    context.fillStyle = "rgba(235, 246, 240, 0.8)";
    context.font = "700 11px Consolas, monospace";
    context.textAlign = "left";
    context.fillText("TACTICAL", x + 7, y + 14);
    context.restore();
  };

Game.prototype.drawFieldSkillRadarMarker = function (context, radarX, radarY, scaleX, scaleY) {
    if (this.selectedMode !== "endless" || !this.fieldSite || !this.getFieldSkill) { return; }
    var skill = this.getFieldSkill();
    if (!skill) { return; }
    var centerX = radarX + this.fieldSite.centerX * scaleX;
    var centerY = radarY + this.fieldSite.centerY * scaleY;
    var symbols = {
      mechanicalAscension: "⚙",
      undyingTotem: "†",
      trumpCard: "★",
      voodooBullet: "☣",
      bitterWinter: "❄"
    };
    context.save();
    context.translate(centerX, centerY);
    context.fillStyle = "rgba(3, 9, 7, 0.92)";
    context.strokeStyle = skill.color || "#f7d87c";
    context.lineWidth = 2;
    context.shadowColor = skill.color || "#f7d87c";
    context.shadowBlur = 12;
    context.beginPath();
    context.arc(0, 0, 11, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    if (skill.id === "paradiseMade") {
      context.fillStyle = skill.color || "#f7d87c";
      context.fillRect(-8, -5, 12, 9);
      context.fillRect(4, -2, 6, 6);
      context.fillStyle = "#0b1712";
      context.fillRect(5, -1, 4, 3);
      context.beginPath();
      context.arc(-4, 5, 2.5, 0, Math.PI * 2);
      context.arc(8, 5, 2.5, 0, Math.PI * 2);
      context.fill();
    } else {
      context.fillStyle = skill.color || "#f7d87c";
      context.font = "900 17px Segoe UI Symbol, sans-serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(symbols[skill.id] || "◆", 0, 1);
    }
    context.restore();
  };

  Game.prototype.getPerspectiveIndicators = function () {
    var player = this.player;
    var width = Config.viewportWidth || this.canvas.width;
    var height = Config.viewportHeight || this.canvas.height;
    var centerX = width / 2;
    var centerY = height / 2;
    var margin = 28;
    var pitched = TankGame.View && TankGame.View.isPitched();
    var pitchK = pitched ? TankGame.View.k : 1;
    var liftPx = pitched ? TankGame.View.tankLiftPx : 0;
    if (!player || (!player.levelPerspective && player.perspectiveTimer <= 0)) { return []; }
    var targets = this.selectedMode === "online" ? (this.remotePlayers || []) : this.enemies;
    return targets.filter(function (enemy) {
      var screenX = enemy.x - this.camera.x;
      var screenY = (enemy.y - this.camera.y) * pitchK - liftPx;
      return enemy.alive && (screenX < 0 || screenX > width || screenY < 0 || screenY > height);
    }, this).map(function (enemy) {
      var screenX = enemy.x - this.camera.x;
      var screenY = (enemy.y - this.camera.y) * pitchK - liftPx;
      var dx = screenX - centerX;
      var dy = screenY - centerY;
      var scaleX = dx === 0 ? Infinity : (centerX - margin) / Math.abs(dx);
      var scaleY = dy === 0 ? Infinity : (centerY - margin) / Math.abs(dy);
      var scale = Math.min(scaleX, scaleY);
      var x = centerX + dx * scale;
      var y = centerY + dy * scale;
      return {
        enemy: enemy,
        x: Math.max(margin, Math.min(width - margin, x)),
        y: Math.max(margin, Math.min(height - margin, y)),
        angle: Math.atan2(centerY - y, centerX - x)
      };
    }, this);
  };

  Game.prototype.drawPerspectiveIndicators = function (context) {
    this.getPerspectiveIndicators().forEach(function (indicator) {
      context.save();
      context.translate(indicator.x, indicator.y);
      context.rotate(indicator.angle);
      context.fillStyle = "rgb(0, 255, 0)";
      context.shadowColor = "rgb(0, 255, 0)";
      context.shadowBlur = 10;
      context.beginPath();
      context.moveTo(20, 0);
      context.lineTo(-20, -16);
      context.lineTo(-20, 16);
      context.closePath();
      context.fill();
      context.restore();
    });
  };
  Game.prototype.drawBraveReviveShield = function (context) {
    var player = this.player;
    if (["brave", "endless"].indexOf(this.selectedMode) === -1 || !player || !player.alive || player.reviveShieldTimer <= 0) { return; }
    var remaining = Math.min(1, player.reviveShieldTimer / 3);
    var pulse = Math.sin(this.elapsed * 11) * 2;
    var drawY = player.y - (TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0);
    context.save();
    context.translate(player.x, drawY);
    // 护盾是罩在车体上的球，不是地面上的圈：必须抵消纵向压扁，否则变成扁椭圆
    if (TankGame.View && TankGame.View.isPitched()) { TankGame.View.billboard(context); }
    context.fillStyle = "rgba(66, 165, 255, " + (0.1 + remaining * 0.08) + ")";
    context.strokeStyle = "rgba(80, 180, 255, " + (0.55 + remaining * 0.35) + ")";
    context.lineWidth = 4;
    context.shadowColor = "#42a5ff";
    context.shadowBlur = 22;
    context.beginPath();
    context.arc(0, 0, 43 + pulse, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    this.braveReviveParticles.forEach(function (particle, index) {
      var angle = particle.angle + this.elapsed * particle.speed;
      var radius = particle.radius + Math.sin(this.elapsed * 2.8 + particle.phase) * particle.drift;
      var alpha = (0.35 + Math.sin(this.elapsed * 7 + particle.phase + index) * 0.2) * remaining;
      context.globalAlpha = Math.max(0.12, alpha);
      context.fillStyle = "#7cc7ff";
      context.beginPath();
      context.arc(Math.cos(angle) * radius, Math.sin(angle) * radius, particle.size, 0, Math.PI * 2);
      context.fill();
    }, this);
    context.restore();
  };

  Game.prototype.drawLowHealthWarning = function (context) {
    if (!this.player.alive || this.player.health > 30 || this.state !== Config.states.PLAYING) { return; }
    context.save();
    context.globalAlpha = 0.28 + (Math.sin(this.elapsed * 7) + 1) * 0.12;
    context.strokeStyle = "#ff5b4f";
    context.lineWidth = 18;
    context.strokeRect(9, 9, (Config.viewportWidth || this.canvas.width) - 18, (Config.viewportHeight || this.canvas.height) - 18);
    context.restore();
  };

  Game.prototype.drawTracks = function (context) {
    this.tracks.forEach(function (track) {
      context.save();
      context.globalAlpha = Math.min(0.28, track.life / 8);
      context.translate(track.x, track.y);
      context.rotate(track.angle);
      context.fillStyle = "#78817d";
      context.fillRect(-24, -23, 10, 5);
      context.fillRect(-24, 18, 10, 5);
      context.restore();
    });
  };

  Game.prototype.drawWrecks = function (context) {
    var battlefield = TankGame.Battlefield;
    // 2.5D 才用新遗骸贴图；2D 保持原版的矩形 + 交叉线
    var pitched = Boolean(TankGame.View && TankGame.View.isPitched());
    this.wrecks.forEach(function (wreck) {
      if (pitched && battlefield && battlefield.drawWreck &&
          battlefield.drawWreck(context, wreck, { life: wreck.life, fadeTime: 2.2, alpha: 0.82, scale: 0.31 })) {
        return;
      }
      context.save();
      context.globalAlpha = Math.min(0.55, wreck.life / 3);
      context.translate(wreck.x, wreck.y);
      context.rotate(wreck.angle);
      context.fillStyle = "#292f2c";
      context.fillRect(-24, -19, 48, 38);
      context.strokeStyle = "#755247";
      context.lineWidth = 4;
      context.beginPath();
      context.moveTo(-18, -14); context.lineTo(19, 14);
      context.moveTo(18, -14); context.lineTo(-19, 14);
      context.stroke();
      context.restore();
    });
  };

  Game.prototype.drawSupportAircraft = function (context) {
    this.supportAircraft.forEach(function (aircraft) {
      context.save();
      context.translate(aircraft.x, aircraft.y);
      // 飞机在天上：按立牌画，别跟着地面压扁
      if (TankGame.View && TankGame.View.isPitched()) { TankGame.View.billboard(context); }
      context.globalAlpha = 0.82;
      if (this.supportAircraftImage && this.supportAircraftImage.complete && this.supportAircraftImage.naturalWidth > 0) {
        context.drawImage(this.supportAircraftImage, -110, -80, 220, 160);
      } else {
        context.fillStyle = "#303738";
        context.fillRect(-105, -30, 210, 60);
      }
      context.strokeStyle = "rgba(195, 241, 255, 0.85)";
      context.lineWidth = 4;
      context.beginPath();
      context.moveTo(-125, -50); context.lineTo(125, -50);
      context.stroke();
      context.save();
      context.rotate(aircraft.rotor);
      context.strokeStyle = "rgba(212, 244, 255, 0.65)";
      context.lineWidth = 5;
      context.beginPath();
      context.moveTo(-145, 0); context.lineTo(145, 0);
      context.moveTo(0, -145); context.lineTo(0, 145);
      context.stroke();
      context.restore();
      context.restore();
    }, this);
  };

  Game.prototype.drawRearGuards = function (context) {
    this.rearGuards.forEach(function (guard) {
      context.save();
      context.translate(guard.x, guard.y);
      // 顺序必须是 translate → billboard → rotate：压扁补偿和旋转都在屏幕等比空间里做，方块才不会变成菱形
      if (TankGame.View && TankGame.View.isPitched()) { TankGame.View.billboard(context); }
      context.rotate(guard.angle);
      context.globalAlpha = guard.moving ? 0.82 : 0.65;
      context.shadowColor = "#72cfff";
      context.shadowBlur = 18;
      context.fillStyle = "rgba(38, 119, 151, 0.72)";
      context.fillRect(-guard.size / 2, -guard.size / 2, guard.size, guard.size);
      context.strokeStyle = "#a8ecff";
      context.lineWidth = 3;
      context.strokeRect(-guard.size / 2, -guard.size / 2, guard.size, guard.size);
      context.fillStyle = "#e8fbff";
      context.font = "900 15px Consolas, monospace";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(String(guard.remaining), 0, 1);
      context.restore();
    });
  };

  Game.prototype.drawSupplies = function (context) {
    var colors = { repair: "#79e394", shield: "#72cfff", rapid: "#f7d87c", perspective: "rgb(0, 255, 0)" };
    var labels = { repair: "+", shield: "S", rapid: "R", perspective: "➤" };
    this.supplies.forEach(function (supply) {
      var scale = 1 + Math.sin(supply.pulse) * 0.08;
      var drawY = supply.y - (supply.dropHeight || 0);
      // 2026-12-25 用户反馈：补给空投加地面环 + 竖直光柱，明确读作「补给」，
      // 不再被误认成贴图错误 / 鬼影木箱。只改表现，不改拾取与刷新规则。
      context.save();
      context.globalAlpha = 0.35;
      context.strokeStyle = colors[supply.type];
      context.lineWidth = 2;
      context.beginPath();
      context.ellipse(supply.x, supply.y + 6, 26, 10, 0, 0, Math.PI * 2);
      context.stroke();
      context.globalAlpha = 0.16;
      context.fillStyle = colors[supply.type];
      context.fillRect(supply.x - 3, drawY, 6, Math.max(0, supply.y - drawY + 6));
      context.restore();
      context.save();
      context.translate(supply.x, drawY);
      // 补给箱是竖直的箱子 + 文字，2.5D 下要抵消纵向压扁
      if (TankGame.View && TankGame.View.isPitched()) { TankGame.View.billboard(context); }
      if (supply.airborne) {
        context.strokeStyle = "rgba(235, 246, 240, 0.75)";
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(-18, -18); context.lineTo(-28, -48);
        context.moveTo(18, -18); context.lineTo(28, -48);
        context.stroke();
        context.strokeStyle = "#d9eee4";
        context.beginPath();
        context.arc(0, -50, 30, Math.PI, Math.PI * 2);
        context.stroke();
      }
      context.scale(scale, scale);
      context.shadowColor = colors[supply.type];
      context.shadowBlur = 18;
      context.fillStyle = "rgba(7, 14, 11, 0.9)";
      context.fillRect(-19, -19, 38, 38);
      context.strokeStyle = colors[supply.type];
      context.lineWidth = 3;
      context.strokeRect(-18, -18, 36, 36);
      context.fillStyle = colors[supply.type];
      context.font = "900 23px Consolas, monospace";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(labels[supply.type], 0, 1);
      context.restore();
    });
  };

  // 草地大色斑用的柔边贴图：只生成一次，之后全是 drawImage（每帧 createRadialGradient 太贵）
  var grassBlobSprites = null;
  function getGrassBlobs() {
    if (grassBlobSprites) { return grassBlobSprites; }
    var make = function (color) {
      var surface = document.createElement("canvas");
      surface.width = 128;
      surface.height = 128;
      var surfaceContext = surface.getContext ? surface.getContext("2d") : null;
      if (!surfaceContext) { return null; }
      var gradient = surfaceContext.createRadialGradient(64, 64, 0, 64, 64, 64);
      gradient.addColorStop(0, color);
      gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
      surfaceContext.fillStyle = gradient;
      surfaceContext.fillRect(0, 0, 128, 128);
      return surface;
    };
    grassBlobSprites = {
      light: make("rgba(152, 180, 94, 0.17)"),
      dark: make("rgba(9, 38, 21, 0.22)")
    };
    return grassBlobSprites;
  }

  Game.prototype.drawGround = function (context, bounds) {
    if (this.worldMap && (this.worldMap.isBossMap || this.worldMap.isEndlessLayout)) {
      // BOSS 图（勇者全部关卡 / 无尽每 10 关）统一走 battlefield 的缓存地面，
      // 平铺镜头和开场动画也不会再逐帧遍历整张地图的 42px 色块。
      if (TankGame.Battlefield && TankGame.Battlefield.drawGround) {
        TankGame.Battlefield.drawGround(context, this.worldMap, bounds);
        return;
      }
      this.drawWastelandGround(context, bounds);
      return;
    }
    var left = bounds ? bounds.left : 0;
    var top = bounds ? bounds.top : 0;
    var right = bounds ? bounds.right : Config.worldWidth;
    var bottom = bounds ? bounds.bottom : Config.worldHeight;
    context.fillStyle = "#315f31";
    context.fillRect(left, top, right - left, bottom - top);
    context.save();
    var hash = function (x, y, salt) {
      var value = Math.imul((x | 0) ^ 0x45D9F3B, 0x27D4EB2D);
      value = Math.imul(value ^ (y | 0), 0x165667B1);
      value = Math.imul(value ^ (salt | 0), 0x9E3779B1);
      value ^= value >>> 15;
      return (value >>> 0) / 4294967296;
    };
    var patchLeft = Math.floor(left / 36) * 36;
    var patchRight = Math.ceil(right / 36) * 36;
    var patchTop = Math.floor(top / 36) * 36;
    var patchBottom = Math.ceil(bottom / 36) * 36;
    // 宏观色斑：96px 一格、176px 柔边贴图叠着画，草地才有大块的明暗起伏而不是一片死绿。
    var blobs = getGrassBlobs();
    if (blobs && blobs.light && blobs.dark) {
      for (var macroY = Math.floor(top / 96) * 96; macroY <= bottom + 96; macroY += 96) {
        for (var macroX = Math.floor(left / 96) * 96; macroX <= right + 96; macroX += 96) {
          var macroTone = hash(Math.floor(macroX / 96), Math.floor(macroY / 96), 211);
          if (macroTone > 0.58) {
            context.drawImage(blobs.light, macroX - 40, macroY - 40, 176, 176);
          } else if (macroTone < 0.34) {
            context.drawImage(blobs.dark, macroX - 40, macroY - 40, 176, 176);
          }
        }
      }
    }
    for (var y = patchTop; y <= patchBottom; y += 36) {
      for (var x = patchLeft; x <= patchRight; x += 36) {
        var cellX = Math.floor(x / 36);
        var cellY = Math.floor(y / 36);
        var patch = hash(cellX, cellY, 13);
        var shade = hash(cellX, cellY, 29);
        context.fillStyle = patch > 0.78 ? "rgba(125, 157, 67, 0.12)" : "rgba(13, 51, 27, 0.12)";
        context.fillRect(x + 2, y + 3, 30 + Math.floor(patch * 5), 24 + Math.floor(shade * 9));
        if (patch > 0.42) {
          context.fillStyle = "rgba(26, 75, 33, 0.22)";
          context.fillRect(x + 5 + Math.floor(patch * 16), y + 8, 3, 5 + Math.floor(shade * 5));
          context.fillRect(x + 24, y + 20 + Math.floor(shade * 8), 2, 4);
        }
        if (patch < 0.28) {
          context.fillStyle = "rgba(176, 183, 91, 0.24)";
          context.fillRect(x + 10, y + 11, 2, 5);
          context.fillRect(x + 14, y + 8, 2, 7);
          context.fillRect(x + 18, y + 12, 2, 4);
        }
        if (shade > 0.7) {
          context.fillStyle = "rgba(222, 204, 109, 0.45)";
          context.fillRect(x + 27, y + 7, 2, 2);
          context.fillRect(x + 31, y + 9, 2, 2);
        }
      }
    }
    var detailLeft = Math.floor(left / 18) * 18;
    var detailRight = Math.ceil(right / 18) * 18;
    var detailTop = Math.floor(top / 18) * 18;
    var detailBottom = Math.ceil(bottom / 18) * 18;
    for (var detailY = detailTop; detailY <= detailBottom; detailY += 18) {
      for (var detailX = detailLeft; detailX <= detailRight; detailX += 18) {
        var detail = hash(Math.floor(detailX / 18), Math.floor(detailY / 18), 97);
        if (detail < 0.34) {
          context.fillStyle = "rgba(12, 44, 24, 0.42)";
          context.fillRect(detailX + 2 + Math.floor(detail * 8), detailY + 5, 2, 3);
          context.fillRect(detailX + 5, detailY + 8, 2, 4);
        } else if (detail > 0.82) {
          context.fillStyle = "rgba(195, 193, 91, 0.5)";
          context.fillRect(detailX + 7, detailY + 6, 2, 3);
          context.fillRect(detailX + 10, detailY + 4, 2, 5);
        }
      }
    }
    // 细颗粒：20px 一格的碎草与土点，近距离看才不会是一片色块
    var gritLeft = Math.floor(left / 20) * 20;
    var gritRight = Math.ceil(right / 20) * 20;
    var gritTop = Math.floor(top / 20) * 20;
    var gritBottom = Math.ceil(bottom / 20) * 20;
    for (var gritY = gritTop; gritY <= gritBottom; gritY += 20) {
      for (var gritX = gritLeft; gritX <= gritRight; gritX += 20) {
        var grit = hash(Math.floor(gritX / 20), Math.floor(gritY / 20), 307);
        if (grit > 0.87) {
          context.fillStyle = "rgba(203, 206, 126, 0.36)";
          context.fillRect(gritX + 4, gritY + 5, 2, 2);
          if (grit > 0.95) { context.fillRect(gritX + 11, gritY + 12, 2, 2); }
        } else if (grit < 0.14) {
          context.fillStyle = "rgba(9, 36, 19, 0.38)";
          context.fillRect(gritX + 8, gritY + 3, 2, 3);
        }
      }
    }
    context.restore();
  };
  Game.prototype.drawWastelandGround = function (context, bounds) {
    var left = bounds ? bounds.left : 0;
    var top = bounds ? bounds.top : 0;
    var right = bounds ? bounds.right : Config.worldWidth;
    var bottom = bounds ? bounds.bottom : Config.worldHeight;
    var hash = function (x, y, salt) { var v = Math.imul((x | 0) ^ 0x45D9F3B, 0x27D4EB2D); v = Math.imul(v ^ (y | 0), 0x165667B1); v = Math.imul(v ^ (salt | 0), 0x9E3779B1); v ^= v >>> 15; return (v >>> 0) / 4294967296; };
    context.fillStyle = "#2d2926"; context.fillRect(left, top, right - left, bottom - top);
    context.save();
    for (var y = Math.floor(top / 42) * 42; y < bottom + 42; y += 42) {
      for (var x = Math.floor(left / 42) * 42; x < right + 42; x += 42) {
        var tone = hash(Math.floor(x / 42), Math.floor(y / 42), 31);
        context.fillStyle = tone > 0.55 ? "rgba(119, 94, 69, 0.19)" : "rgba(12, 12, 12, 0.2)";
        context.fillRect(x + 3, y + 4, 32 + Math.floor(tone * 8), 25);
        if (tone < 0.42) { context.strokeStyle = "rgba(9, 8, 8, 0.46)"; context.lineWidth = 2; context.beginPath(); context.moveTo(x + 8, y + 13); context.lineTo(x + 19, y + 22); context.lineTo(x + 14, y + 32); context.stroke(); }
        if (tone > 0.72) { context.fillStyle = "rgba(204, 157, 96, 0.38)"; context.fillRect(x + 22, y + 9, 3, 3); context.fillRect(x + 28, y + 15, 2, 2); }
      }
    }
    context.restore();
  };

  Game.prototype.drawCampusGrid = function (context, bounds) {
    if (this.worldMap && (this.worldMap.isBossMap || this.worldMap.isEndlessLayout)) { return; }
    var spacing = Config.tileSize;
    var left = bounds ? Math.floor(bounds.left / spacing) * spacing : 0;
    var right = bounds ? Math.ceil(bounds.right / spacing) * spacing : Config.worldWidth;
    var top = bounds ? Math.floor(bounds.top / spacing) * spacing : 0;
    var bottom = bounds ? Math.ceil(bounds.bottom / spacing) * spacing : Config.worldHeight;
    context.save();
    context.strokeStyle = "rgba(223, 255, 239, 0.06)";
    context.lineWidth = 1;
    for (var x = left; x <= right; x += spacing) {
      context.beginPath(); context.moveTo(x, top); context.lineTo(x, bottom); context.stroke();
    }
    for (var y = top; y <= bottom; y += spacing) {
      context.beginPath(); context.moveTo(left, y); context.lineTo(right, y); context.stroke();
    }
    context.restore();
  };

  Game.prototype.drawMuzzleFlashes = function (context) {
    var lift = TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0;
    var pitched = Boolean(TankGame.View && TankGame.View.isPitched());
    var battlefield = TankGame.Battlefield;
    this.muzzleFlashes.forEach(function (flash) {
      var alpha = Math.min(1, flash.life / 0.06);
      context.save();
      context.translate(flash.x, flash.y - lift);
      if (pitched) { TankGame.View.billboard(context); }
      if (battlefield && battlefield.drawGlow) {
        battlefield.drawGlow(context, 0, 0, 34, "yellow", alpha * 0.78);
      }
      context.globalAlpha = alpha;
      context.fillStyle = flash.color;
      context.beginPath();
      context.arc(0, 0, 12, 0, Math.PI * 2);
      context.fill();
      context.restore();
    });
  };

  Game.prototype.drawRespawnMessage = function (context) {
    var centerX = this.camera.x + (Config.viewportWidth || this.canvas.width) / 2;
    var viewportHeight = Config.viewportHeight || this.canvas.height;
    var visibleHeight = TankGame.View ? TankGame.View.visibleWorldHeight(viewportHeight) : viewportHeight;
    var centerY = this.camera.y + visibleHeight / 2;
    context.save();
    context.fillStyle = "rgba(3, 8, 6, 0.82)";
    context.fillRect(centerX - 190, centerY - 48, 380, 96);
    context.strokeStyle = "#8cf6c3";
    context.lineWidth = 2;
    context.strokeRect(centerX - 190, centerY - 48, 380, 96);
    context.fillStyle = "#f4f7f2";
    context.font = "800 28px Microsoft YaHei, sans-serif";
    context.textAlign = "center";
    context.fillText("增援即将抵达", centerX, centerY - 5);
    context.fillStyle = "#8cf6c3";
    context.font = "700 18px Consolas, monospace";
    context.fillText(this.respawnTimer.toFixed(1) + " s", centerX, centerY + 28);
    context.restore();
  };

  TankGame.Game = Game;
}());
