// 《无尽重装》M2：环境机关/陷阱、能量罐实体、无人机站点、环境变体占位。
// 加载顺序：必须在 game.js / boss.js / field-skills.js 之后，main.js 之前。
// 所有机关具体数值来自 rework-config.js 的 traps / energyCans（2026-12-22 定稿）。
(function () {
  "use strict";

  var TankGame = window.TankGame = window.TankGame || {};
  var Config = TankGame.Config;
  var Rework = TankGame.ReworkConfig;
  var Rules = TankGame.ReworkRules;
  var Game = TankGame.Game;
  var Entities = TankGame.Entities;
  var states = Config.states;
  var tileSize = Config.tileSize || 60;

  function distance(ax, ay, bx, by) {
    return Math.hypot(ax - bx, ay - by);
  }

  function hashString(text) {
    var hash = 2166136261;
    for (var index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function createRng(seed) {
    var state = (seed >>> 0) || 1;
    return function () {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function ensure(game) {
    if (game._reworkTrapsReady) { return; }
    game._reworkTrapsReady = true;
    game.traps = [];
    game.energyCans = [];
    game.trapProjectiles = [];
    game._trapSequence = 0;
    game._energyCanTimer = Rework.energyCans.respawnInterval;
    game._trapRng = createRng(1);
  }

  function makePart(key, x, y, radius, hp) {
    return { key: key, x: x, y: y, radius: radius, hp: hp, maxHp: hp, alive: true };
  }

  function zoneRect(x, y, length, width, angle) {
    var horizontal = Math.abs(Math.cos(angle)) > 0.5;
    var w = horizontal ? length : width;
    var h = horizontal ? width : length;
    return { x: x - w / 2, y: y - h / 2, width: w, height: h };
  }

  function pointInRect(x, y, rect) {
    return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
  }

  function findFreeCell(game, rng, used, minSpacing, anchorRadius, extraCheck) {
    var map = game.worldMap;
    if (!map || !map.cells) { return null; }
    var placement = Rework.trapPlacement;
    for (var attempt = 0; attempt < placement.maxAttempts; attempt += 1) {
      var column = 3 + Math.floor(rng() * (TankGame.Map.columns - 6));
      var row = 3 + Math.floor(rng() * (TankGame.Map.rows - 6));
      if (map.cells[row][column] !== ".") { continue; }
      var x = (column + 0.5) * tileSize;
      var y = (row + 0.5) * tileSize;
      if (map.playerSpawn && distance(x, y, map.playerSpawn.x, map.playerSpawn.y) < anchorRadius) { continue; }
      if (map.bossSpawn && distance(x, y, map.bossSpawn.x, map.bossSpawn.y) < anchorRadius) { continue; }
      if ((map.enemySpawns || []).some(function (spawn) { return distance(x, y, spawn.x, spawn.y) < anchorRadius; })) { continue; }
      if (map.isBossMap && map.bossArena &&
          distance(x, y, map.bossArena.centerX, map.bossArena.centerY) < placement.avoidBossArenaRadius) { continue; }
      if (game.siege && map.siegeReserve &&
          x >= map.siegeReserve.x && x <= map.siegeReserve.x + map.siegeReserve.width &&
          y >= map.siegeReserve.y && y <= map.siegeReserve.y + map.siegeReserve.height) { continue; }
      if (used.some(function (item) {
        return distance(x, y, item.x, item.y) < minSpacing + (item.radius || 0);
      })) { continue; }
      if (extraCheck && !extraCheck(x, y, row, column)) { continue; }
      return { x: x, y: y, row: row, column: column };
    }
    return null;
  }

  // 2026-12-29 方案 A：在不改机关数值的前提下，把额外随机机关按环境随机池顺序轮转分配，
  // 避免只堆某一种机关；返回新数组，不改冻结的 ReworkConfig。
  function expandRandomTrapPool(pool, extra) {
    var entries = (pool || []).map(function (entry) {
      return { type: entry.type, count: entry.count };
    });
    if (!(extra > 0) || !entries.length) { return entries; }
    for (var index = 0; index < extra; index += 1) {
      entries[index % entries.length].count += 1;
    }
    return entries;
  }

  Game.prototype.setupEnvironmentContent = function () {
    ensure(this);
    this.traps = [];
    this.energyCans = [];
    this.trapProjectiles = [];
    var environmentId = this.activeEnvironmentId;
    if (!environmentId || ["challenge", "endless", "blast"].indexOf(this.selectedMode) === -1) {
      this._trapRng = createRng(1);
      return;
    }
    var seed = (this.mapRunSeed ^ Math.imul(this.getMapLevel(), 0x9E3779B1) ^ hashString(environmentId)) >>> 0;
    var rng = createRng(seed);
    this._trapRng = rng;
    var used = [];
    var placement = Rework.trapPlacement;
    // 方案 A 只作用于无尽：层数越深，随机池越大；其他模式保持原池。
    var scaling = placement.randomTrapScaling || {};
    var layer = this.selectedMode === "endless" && Rules.getEndlessLayer
      ? Rules.getEndlessLayer(this.endlessLevel) : 1;
    var extraRandomTraps = 0;
    if (this.selectedMode === "endless" && scaling.enabled !== false) {
      var baseExtra = Math.max(0, Number(scaling.baseExtra) || 0);
      var perLayer = Math.max(0, Number(scaling.extraPerLayer) || 0);
      var maxExtra = Math.max(0, Number(scaling.maxExtra) || 0);
      extraRandomTraps = Math.min(maxExtra, baseExtra + perLayer * Math.max(0, layer - 1));
    }
    this._randomTrapLayer = layer;
    this._randomTrapExtra = extraRandomTraps;
    var pool = expandRandomTrapPool(Rework.environmentTrapPools[environmentId] || [], extraRandomTraps);
    pool.forEach(function (entry) {
      var definition = Rules.getTrapDefinition(entry.type);
      if (!definition) { return; }
      for (var count = 0; count < entry.count; count += 1) {
        var cell = findFreeCell(this, rng, used, placement.minSpacing, placement.avoidAnchorRadius);
        if (!cell) { break; }
        var trap = this.createTrap(entry.type, cell, rng);
        if (!trap) { continue; }
        this.traps.push(trap);
        used.push({ x: cell.x, y: cell.y, radius: Math.max(definition.radius || 0, definition.halfLength || 0, definition.hitRadius || 0) });
      }
    }, this);
    // 2026-12-25 晚：基地外围的固定防御机关（仅无尽、基地存在时）。
    // 未来科技 M1 新城堡走固定落点；其它环境继续走旧的基地偏移实现。
    if (this.selectedMode === "endless" && this.enemyBase && this.enemyBase.alive) {
      if (this.siege && Rework.siege) {
        this.setupSiegeTraps(environmentId, rng, used);
      } else {
        var baseDefenseTypes = (Rework.enemyBase && Rework.enemyBase.baseDefenseTraps && Rework.enemyBase.baseDefenseTraps[environmentId]) || [];
        var baseOffsets = (Rework.enemyBase && Rework.enemyBase.baseDefenseTrapOffsets) || [];
        baseDefenseTypes.forEach(function (type, index) {
          var definition = Rules.getTrapDefinition(type);
          var offset = baseOffsets[index % baseOffsets.length];
          if (!definition || !offset) { return; }
          var shifts = [[0, 0], [0, -40], [0, 40], [-40, 0], [40, 0], [-32, -32], [32, 32]];
          for (var shiftIndex = 0; shiftIndex < shifts.length; shiftIndex += 1) {
            var x = this.enemyBase.x + offset.dx + shifts[shiftIndex][0];
            var y = this.enemyBase.y + offset.dy + shifts[shiftIndex][1];
            var column = Math.floor(x / tileSize);
            var row = Math.floor(y / tileSize);
            if (!this.worldMap.cells[row] || this.worldMap.cells[row][column] !== ".") { continue; }
            if (used.some(function (item) { return distance(x, y, item.x, item.y) < 30 + (item.radius || 0); })) { continue; }
            var cell = { x: x, y: y, column: column, row: row };
            var trap = this.createTrap(type, cell, rng);
            if (!trap) { continue; }
            trap.baseDefense = true;
            trap.baseDefenseIndex = index;
            this.traps.push(trap);
            used.push({ x: x, y: y, radius: Math.max(definition.radius || 0, definition.halfLength || 0, definition.hitRadius || 0) });
            break;
          }
        }, this);
      }
    }
    var canConfig = Rework.energyCans;
    for (var canIndex = 0; canIndex < canConfig.countPerLevel; canIndex += 1) {
      this.spawnEnergyCan(rng, used);
    }
    this._energyCanTimer = canConfig.respawnInterval;
  };

  Game.prototype.setupSiegeTraps = function (environmentId, rng, used) {
    var siege = Rework.siege;
    var baseDefenseTypes = (Rework.enemyBase.baseDefenseTraps && Rework.enemyBase.baseDefenseTraps[environmentId]) || [];
    var baseSiteOverrides = siege.baseDefenseSitesByEnv && siege.baseDefenseSitesByEnv[environmentId];
    var baseSites = baseSiteOverrides || siege.baseDefenseTrapSites || [];
    baseDefenseTypes.forEach(function (type, index) {
      var definition = Rules.getTrapDefinition(type);
      var site = baseSites[index];
      if (!definition || !site) { return; }
      var cell = { x: site.x, y: site.y, column: Math.floor(site.x / tileSize), row: Math.floor(site.y / tileSize) };
      var trap = this.createTrap(type, cell, rng);
      if (!trap) { return; }
      trap.baseDefense = true;
      trap.baseDefenseIndex = index;
      trap.siegeTrap = true;
      trap.site = "baseDefense" + index;
      this.traps.push(trap);
      used.push({ x: site.x, y: site.y, radius: Math.max(definition.radius || 0, definition.halfLength || 0, definition.hitRadius || 0) });
    }, this);
    var stage = Rules.getEndlessStage(this.endlessLevel);
    var schedule = (siege.trapSchedule && siege.trapSchedule[environmentId]) || [];
    schedule.forEach(function (entry) {
      if (stage < entry.minStage) { return; }
      var definition = Rules.getTrapDefinition(entry.type);
      var siteOverrides = siege.secondLayerSitesByEnv && siege.secondLayerSitesByEnv[environmentId];
      var site = (siteOverrides && siteOverrides[entry.site]) ||
        (siege.secondLayerSites && siege.secondLayerSites[entry.site]);
      if (!definition || !site) { return; }
      var cell = { x: site.x, y: site.y, column: Math.floor(site.x / tileSize), row: Math.floor(site.y / tileSize) };
      var trap = this.createTrap(entry.type, cell, rng);
      if (!trap) { return; }
      trap.siegeTrap = true;
      trap.secondLayer = true;
      trap.site = entry.site;
      trap.minStage = entry.minStage;
      trap.powerRequired = Boolean(entry.powerRequired);
      trap.powered = true;
      this.traps.push(trap);
      used.push({ x: site.x, y: site.y, radius: Math.max(definition.radius || 0, definition.halfLength || 0, definition.hitRadius || 0) });
    }, this);
  };

  Game.prototype.createTrap = function (type, cell, rng) {
    var definition = Rules.getTrapDefinition(type);
    if (!definition) { return null; }
    var trap = {
      id: ++this._trapSequence,
      type: type,
      label: definition.label,
      environmentId: definition.environmentId,
      x: cell.x,
      y: cell.y,
      row: cell.row,
      column: cell.column,
      radius: definition.radius || definition.hitRadius || 30,
      alive: true,
      broken: false,
      destructible: Boolean(definition.destructible),
      parts: [],
      phase: "idle",
      state: "idle",
      timer: 0,
      tickTimer: 0,
      cycleTimer: rng() * (definition.cycle || 1),
      disabledTimer: 0,
      frozen: false,
      hitFlash: 0
    };
    var angle;
    if (definition.destructible) {
      if (type === "electromagneticBarrier") {
        var horizontal = cell.column > 1 && cell.column < TankGame.Map.columns - 2 &&
          this.worldMap.cells[cell.row][cell.column - 1] === "." && this.worldMap.cells[cell.row][cell.column + 1] === ".";
        angle = horizontal ? 0 : Math.PI / 2;
        trap.angle = angle;
        trap.parts = [
          makePart("pillar0", cell.x - Math.cos(angle) * definition.halfLength, cell.y - Math.sin(angle) * definition.halfLength, definition.pillarRadius, definition.pillarHealth),
          makePart("pillar1", cell.x + Math.cos(angle) * definition.halfLength, cell.y + Math.sin(angle) * definition.halfLength, definition.pillarRadius, definition.pillarHealth)
        ];
      } else if (type === "magneticConveyor") {
        angle = rng() < 0.5 ? 0 : Math.PI / 2;
        trap.angle = angle;
        trap.zone = zoneRect(cell.x, cell.y, definition.length, definition.width, angle);
        trap.parts = [makePart("control", cell.x + Math.cos(angle) * (definition.length / 2 + 16), cell.y + Math.sin(angle) * (definition.length / 2 + 16), definition.hitRadius, definition.health)];
      } else if (type === "rollingStone") {
        trap.direction = [0, Math.PI / 2, Math.PI, -Math.PI / 2][Math.floor(rng() * 4)];
        trap.parts = [makePart("stone", cell.x, cell.y, definition.hitRadius, definition.health)];
        trap.parts[0].alive = false;
        trap.parts[0].active = false;
        trap.state = "idle";
        trap.stoneX = cell.x;
        trap.stoneY = cell.y;
        trap.traveled = 0;
      } else {
        trap.parts = [makePart("body", cell.x, cell.y, definition.hitRadius || 22, definition.health)];
      }
    }
    if (type === "proximityMine") { trap.state = "armed"; trap.warningTimer = 0; }
    if (type === "droneStation") { trap.spawnTimer = definition.spawnInterval; trap.drones = []; trap.droneAngle = rng() * Math.PI * 2; }
    if (type === "poisonArrowWall") { trap.cooldown = 0; }
    if (type === "stonePendulum") { trap.swingTime = rng() * definition.period; trap.playerHitCooldown = 0; trap.headX = cell.x; trap.headY = cell.y + definition.armLength; }
    if (type === "sacrificeAltar") { trap.standTimer = 0; trap.used = false; }
    if (type === "resurrectionAltar") { trap.pulseTimer = definition.interval; trap.pulseFx = 0; }
    if (type === "sarcophagus") { trap.used = false; trap.triggered = false; trap.pendingRevive = null; }
    if (type === "windZone") { trap.angle = rng() < 0.5 ? 0 : Math.PI / 2; trap.zone = zoneRect(cell.x, cell.y, definition.length, definition.width, trap.angle); }
    if (type === "spikeTrap" || type === "gasVent") { trap.hitThisActive = false; }
    return trap;
  };

  // ------------------------------------------------------------------ 能量罐实体
  Game.prototype.spawnEnergyCan = function (rng, used) {
    ensure(this);
    var config = Rework.energyCans;
    var random = rng || this._trapRng || createRng((Date.now() ^ Math.floor(Math.random() * 0xFFFFFFFF)) >>> 0);
    var occupied = used || [];
    var self = this;
    var cell = findFreeCell(this, random, occupied, config.minSpacing, config.avoidAnchorRadius, function (x, y) {
      if (self.player && distance(x, y, self.player.x, self.player.y) < config.avoidPlayerRadius) { return false; }
      if ((self.enemies || []).some(function (enemy) { return enemy.alive && distance(x, y, enemy.x, enemy.y) < config.avoidEnemyRadius; })) { return false; }
      return true;
    });
    if (!cell) { return null; }
    var size = config.size;
    var can = {
      kind: "C",
      isEnergyCan: true,
      x: cell.x - size / 2,
      y: cell.y - size / 2,
      width: size,
      height: size,
      row: cell.row,
      column: cell.column,
      hp: config.health,
      maxHp: config.health,
      alive: true,
      hitFlash: 0,
      pulse: random() * Math.PI * 2
    };
    this.worldMap.obstacles.push(can);
    if (this.worldMap.obstacleGrid && this.worldMap.obstacleGrid[cell.row]) {
      this.worldMap.obstacleGrid[cell.row][cell.column] = can;
    }
    this.worldMap._obstacleGridCount = this.worldMap.obstacles.length;
    this.worldMap.navigationRevision = (this.worldMap.navigationRevision || 0) + 1;
    this.energyCans.push(can);
    occupied.push({ x: cell.x, y: cell.y, radius: size });
    return can;
  };

  Game.prototype.onEnergyCanHit = function (can, bullet) {
    if (!can || !can.alive || can.kind !== "C") { return false; }
    var damage = Math.max(0, Number(bullet && bullet.damage) || 0);
    can.hp -= damage;
    can.hitFlash = 0.12;
    if (can.hp <= 0) {
      this.breakEnergyCan(can, Boolean(bullet && bullet.team === "player"));
    }
    return true;
  };

  Game.prototype.breakEnergyCan = function (can, byPlayer) {
    if (!can || !can.alive) { return false; }
    can.alive = false;
    var centerX = can.x + can.width / 2;
    var centerY = can.y + can.height / 2;
    TankGame.Map.removeObstacle(this.worldMap, can);
    this.energyCans = this.energyCans.filter(function (item) { return item !== can; });
    if (byPlayer) {
      this.collectEnergyCan({ x: centerX, y: centerY });
      this._energyCanTimer = Math.min(this._energyCanTimer || Rework.energyCans.respawnInterval, Rework.energyCans.respawnInterval);
    } else {
      TankGame.Effects.burst(centerX, centerY, "#72e6ff", 14, 150);
    }
    return true;
  };

  Game.prototype.updateEnergyCans = function (deltaTime) {
    var config = Rework.energyCans;
    var obstacles = this.worldMap ? this.worldMap.obstacles : [];
    this.energyCans.forEach(function (can) {
      can.hitFlash = Math.max(0, can.hitFlash - deltaTime);
      can.pulse += deltaTime * 4;
    });
    this.energyCans = this.energyCans.filter(function (can) { return can.alive && obstacles.indexOf(can) !== -1; });
    if (this.energyCans.length < config.maxActive) {
      this._energyCanTimer = Math.max(0, (this._energyCanTimer === undefined ? config.respawnInterval : this._energyCanTimer) - deltaTime);
      if (this._energyCanTimer <= 0) {
        var spawned = this.spawnEnergyCan();
        this._energyCanTimer = spawned ? config.respawnInterval : 2;
      }
    }
  };

  // ------------------------------------------------------------------ 通用工具 / 状态
  Game.prototype.applyPlayerSlow = function (multiplier, duration) {
    var player = this.player;
    if (!player) { return; }
    if (player.slowTimer > 0) { player.slowMultiplier = Math.min(player.slowMultiplier || 1, multiplier); }
    else { player.slowMultiplier = multiplier; }
    player.slowTimer = Math.max(player.slowTimer || 0, duration);
  };

  Game.prototype.applyPlayerStun = function (duration) {
    if (!this.player) { return; }
    this.player.stunTimer = Math.max(this.player.stunTimer || 0, duration);
  };

  Game.prototype.applyEnemyStun = function (enemy, duration) {
    if (!enemy || !enemy.alive) { return; }
    var actual = enemy.isBoss ? duration * Rework.bossTank.controlResistance : duration;
    enemy.stunTimer = Math.max(enemy.stunTimer || 0, actual);
    enemy.specialMovementLocked = true;
  };

  Game.prototype.grantEnemyShield = function (enemy, charges) {
    if (!enemy) { return; }
    if (enemy.isBoss) { enemy.bossShieldCharges = (enemy.bossShieldCharges || 0) + charges; }
    else { enemy.extraShieldCharges = (enemy.extraShieldCharges || 0) + charges; }
  };

  Game.prototype.moveEntityByVector = function (entity, dx, dy) {
    if (!entity || !entity.alive) { return false; }
    var moved = false;
    var nextX = entity.x + dx;
    var nextY = entity.y + dy;
    if (!TankGame.Map.circleCollides(this.worldMap, { x: nextX, y: entity.y, radius: entity.radius })) {
      entity.x = nextX;
      moved = true;
    }
    if (!TankGame.Map.circleCollides(this.worldMap, { x: entity.x, y: nextY, radius: entity.radius })) {
      entity.y = nextY;
      moved = true;
    }
    return moved;
  };

  Game.prototype.isEnemyProtectedFromWinter = function (enemy) {
    if (!enemy) { return false; }
    return (this.traps || []).some(function (trap) {
      return trap.alive && trap.type === "heater" && !trap.broken && trap.disabledTimer <= 0 &&
        distance(enemy.x, enemy.y, trap.x, trap.y) <= Rework.traps.heater.radius + (enemy.radius || 0);
    });
  };

  Game.prototype.isTrapProtectedFromWinter = function (trap) {
    if (trap.type === "heater") { return true; }
    return (this.traps || []).some(function (heater) {
      return heater !== trap && heater.alive && heater.type === "heater" && !heater.broken && heater.disabledTimer <= 0 &&
        distance(trap.x, trap.y, heater.x, heater.y) <= Rework.traps.heater.radius;
    });
  };

  Game.prototype.updatePlayerStatusEffects = function (deltaTime) {
    var player = this.player;
    if (!player) { return; }
    player.stunTimer = Math.max(0, (player.stunTimer || 0) - deltaTime);
    player.slowTimer = Math.max(0, (player.slowTimer || 0) - deltaTime);
    if (player.slowTimer === 0) { player.slowMultiplier = 1; }
    player.slipperyTimer = Math.max(0, (player.slipperyTimer || 0) - deltaTime);
    if (player.alive && player.poisonTimer > 0) {
      player.poisonTimer -= deltaTime;
      player.poisonTickTimer -= deltaTime;
      while (player.poisonTickTimer <= 0 && player.poisonTimer > 0 && player.alive) {
        player.poisonTickTimer += 1;
        this.damagePlayerFromSpecial(
          Rules.getPercentDamage(player.maxHealth, player.poisonDamagePercent || 0.02),
          player.x, player.y, { dot: true }
        );
      }
      if (player.poisonTimer <= 0) {
        player.poisonTimer = 0;
        player.poisonTickTimer = 0;
      }
    }
  };

  // ------------------------------------------------------------------ 陷阱受击与破坏
  Game.prototype.getTrapHitParts = function (trap) {
    if (!trap || !trap.alive || trap.broken || !trap.destructible) { return []; }
    return trap.parts.filter(function (part) { return part.alive; });
  };

  Game.prototype.handleTrapBulletHits = function () {
    var self = this;
    this.bullets.forEach(function (bullet) {
      if (!bullet.alive || bullet.team !== "player") { return; }
      for (var trapIndex = 0; trapIndex < self.traps.length && bullet.alive; trapIndex += 1) {
        var trap = self.traps[trapIndex];
        var parts = self.getTrapHitParts(trap);
        for (var partIndex = 0; partIndex < parts.length; partIndex += 1) {
          var part = parts[partIndex];
          if (!TankGame.Collision.segmentIntersectsCircle(bullet.previousX, bullet.previousY, bullet.x, bullet.y, part, bullet.radius)) { continue; }
          var multiplier = bullet.fieldObstacleDamageMultiplier ||
            (self.fieldMechanicalActive ? Rework.fieldSkills.mechanicalAscension.obstacleDamageMultiplier : 1);
          part.hp -= Math.max(0, bullet.damage || 0) * multiplier;
          trap.hitFlash = 0.12;
          TankGame.Effects.burst(bullet.x, bullet.y, "#8cf6c3", 8, 125);
          if (part.hp <= 0) { self.onTrapPartDestroyed(trap, part, true); }
          if (bullet.bossBomb) {
            if (bullet.playerBomb || bullet.playerMortar) { self.detonatePlayerBomb(bullet); }
            else { self.detonateBossBomb(bullet); }
          }
          bullet.alive = false;
          break;
        }
      }
    });
  };

  Game.prototype.onTrapPartDestroyed = function (trap, part, byPlayer) {
    part.alive = false;
    if (trap.type === "electromagneticBarrier") {
      trap.broken = true;
      trap.phase = "broken";
      TankGame.Effects.burst(part.x, part.y, "#72cfff", 22, 190);
      return;
    }
    this.destroyTrap(trap, byPlayer);
  };

  Game.prototype.destroyTrap = function (trap, byPlayer) {
    if (!trap || trap._destroyed) { return; }
    trap._destroyed = true;
    var definition = Rules.getTrapDefinition(trap.type);
    if (trap.type === "magneticConveyor") {
      trap.broken = true;
      trap.parts.forEach(function (part) { part.alive = false; });
      TankGame.Effects.burst(trap.x, trap.y, "#72cfff", 14, 140);
      return;
    }
    if (trap.type === "highVoltageCapacitor") {
      trap.alive = false;
      this.triggerCapacitor(trap, definition);
      return;
    }
    if (trap.type === "proximityMine") {
      trap.alive = false;
      this.explodeMine(trap, definition);
      return;
    }
    if (trap.type === "gasBarrel" || trap.type === "explosiveBarrel") {
      trap.alive = false;
      this.explodeBarrel(trap, definition, byPlayer);
      return;
    }
    if (trap.type === "droneStation") {
      trap.alive = false;
      trap.broken = true;
      if (byPlayer) {
        this.score += definition.scoreReward;
        this.addEnergy(definition.energyReward);
        this.fieldPopupMessage("无人机站点 +" + definition.scoreReward + " 分 +" + definition.energyReward + "% 能量");
      }
      TankGame.Effects.burst(trap.x, trap.y, "#8cf6c3", 28, 210);
      TankGame.Audio.play("explode");
      return;
    }
    if (trap.type === "sarcophagus") {
      trap.alive = false;
      trap.pendingRevive = null;
      TankGame.Effects.burst(trap.x, trap.y, "#d9eee4", 18, 170);
      return;
    }
    trap.alive = false;
    TankGame.Effects.burst(trap.x, trap.y, "#ffb15c", 14, 160);
  };

  Game.prototype.triggerCapacitor = function (trap, definition) {
    var self = this;
    TankGame.Effects.burst(trap.x, trap.y, "#72cfff", 42, 270);
    this.shake = Math.max(this.shake, 10);
    this.traps.forEach(function (other) {
      if (other === trap || !other.alive || other.broken) { return; }
      if (distance(other.x, other.y, trap.x, trap.y) <= definition.effectRadius) {
        other.disabledTimer = Math.max(other.disabledTimer || 0, definition.shortCircuit);
      }
    });
    this.enemies.forEach(function (enemy) {
      if (!enemy.alive || distance(enemy.x, enemy.y, trap.x, trap.y) > definition.effectRadius + enemy.radius) { return; }
      self.damageEnemy(enemy, definition.enemyDamage, trap.x, trap.y);
      if (enemy.alive) { self.applyEnemyStun(enemy, definition.enemyStun); }
    });
    if (this.player.alive && distance(this.player.x, this.player.y, trap.x, trap.y) <= definition.effectRadius + this.player.radius) {
      this.damagePlayerFromSpecial(definition.playerDamage, trap.x, trap.y, { electromagnetic: true });
      if (this.player.alive && distance(this.player.x, this.player.y, trap.x, trap.y) <= definition.effectRadius + this.player.radius) {
        this.applyPlayerStun(definition.playerStun);
      }
    }
  };

  Game.prototype.explodeMine = function (trap, definition) {
    if (trap._exploded) { return; }
    trap._exploded = true;
    TankGame.Effects.burst(trap.x, trap.y, "#ffb000", 38, 250);
    this.shake = Math.max(this.shake, 8);
    if (this.player.alive && distance(this.player.x, this.player.y, trap.x, trap.y) <= definition.explosionRadius + this.player.radius) {
      this.damagePlayerFromSpecial(definition.damage, trap.x, trap.y);
    }
  };

  Game.prototype.explodeBarrel = function (trap, definition, byPlayer) {
    var self = this;
    TankGame.Effects.burst(trap.x, trap.y, "#ffb000", 44, 270);
    this.shake = Math.max(this.shake, 9);
    if (this.player.alive && distance(this.player.x, this.player.y, trap.x, trap.y) <= definition.explosionRadius + this.player.radius) {
      this.damagePlayerFromSpecial(Rules.getPercentDamage(this.player.maxHealth, definition.playerDamagePercent), trap.x, trap.y);
    }
    this.enemies.slice().forEach(function (enemy) {
      if (!enemy.alive || distance(enemy.x, enemy.y, trap.x, trap.y) > definition.explosionRadius + enemy.radius) { return; }
      self.damageEnemy(enemy, definition.enemyDamage, trap.x, trap.y);
    });
    this.traps.slice().forEach(function (other) {
      if (other === trap || !other.alive || other._destroyed) { return; }
      if (other.type !== "gasBarrel" && other.type !== "explosiveBarrel") { return; }
      if (distance(other.x, other.y, trap.x, trap.y) <= definition.explosionRadius) {
        self.destroyTrap(other, byPlayer);
      }
    });
  };

  // ------------------------------------------------------------------ 各机关更新
  Game.prototype.updateTraps = function (deltaTime) {
    var self = this;
    var winterActive = Boolean(this.fieldWinterActive);
    var winterState = winterActive ? Rules.getWinterFreezeState(this.fieldWinterElapsed, false) : null;
    this.traps.forEach(function (trap) {
      if (!trap.alive) { return; }
      trap.hitFlash = Math.max(0, trap.hitFlash - deltaTime);
      if (trap.powerRequired) {
        trap.powered = Boolean(self.siege && self.siege.pylon && self.siege.pylon.alive);
        if (!trap.powered) {
          trap.phase = "offline";
          trap.tickTimer = 0;
          return;
        }
      }
      if (trap.disabledTimer > 0) {
        trap.disabledTimer = Math.max(0, trap.disabledTimer - deltaTime);
        return;
      }
      if (trap.broken) { return; }
      var effectiveDt = deltaTime;
      if (winterActive && trap.type !== "heater") {
        if (self.isTrapProtectedFromWinter(trap)) {
          trap.frozen = false;
        } else {
          trap.frozen = winterState.frozen;
          effectiveDt = deltaTime * winterState.speedMultiplier;
          if (trap.frozen || effectiveDt <= 0) { return; }
        }
      } else {
        trap.frozen = false;
      }
      self.updateTrapInstance(trap, effectiveDt);
    });
  };

  Game.prototype.updateTrapInstance = function (trap, deltaTime) {
    var definition = Rules.getTrapDefinition(trap.type);
    var player = this.player;
    var self = this;
    switch (trap.type) {
      case "electromagneticField": {
        trap.cycleTimer = (trap.cycleTimer + deltaTime) % definition.cycle;
        trap.phase = trap.cycleTimer < definition.warning ? "warning" : (trap.cycleTimer < definition.warning + definition.active ? "active" : "idle");
        if (trap.phase !== "active") { trap.tickTimer = 0; return; }
        trap.tickTimer -= deltaTime;
        while (trap.tickTimer <= 0) {
          trap.tickTimer += definition.tickInterval;
          if (player.alive && distance(player.x, player.y, trap.x, trap.y) <= definition.radius + player.radius * 0.4) {
            this.damagePlayerFromSpecial(definition.damagePerTick, trap.x, trap.y, { dot: true, electromagnetic: true });
          }
        }
        return;
      }
      case "electromagneticBarrier": {
        if (trap.broken || trap.parts.some(function (part) { return !part.alive; })) { return; }
        trap.tickTimer -= deltaTime;
        if (trap.tickTimer > 0) { return; }
        trap.tickTimer += definition.tickInterval;
        if (trap.tickTimer <= 0) { trap.tickTimer = definition.tickInterval; }
        if (player.alive && TankGame.Collision.segmentIntersectsCircle(
          trap.parts[0].x, trap.parts[0].y, trap.parts[1].x, trap.parts[1].y, player, player.radius
        )) {
          this.damagePlayerFromSpecial(definition.damagePerTick, trap.x, trap.y, { dot: true, electromagnetic: true });
        }
        return;
      }
      case "proximityMine": {
        if (trap.state === "armed") {
          if (player.alive && distance(player.x, player.y, trap.x, trap.y) <= definition.triggerRadius + player.radius * 0.35) {
            trap.state = "warning";
            trap.warningTimer = definition.warning;
          }
        } else if (trap.state === "warning") {
          trap.warningTimer -= deltaTime;
          if (trap.warningTimer <= 0) { this.destroyTrap(trap, false); }
        }
        return;
      }
      case "magneticConveyor":
      case "windZone": {
        if (trap.broken) { return; }
        this.applyPushZone(trap, definition, deltaTime);
        return;
      }
      case "droneStation": {
        trap.spawnTimer -= deltaTime;
        if (trap.spawnTimer <= 0) {
          trap.spawnTimer += definition.spawnInterval;
          if (trap.spawnTimer <= 0) { trap.spawnTimer = definition.spawnInterval; }
          trap.drones = trap.drones.filter(function (drone) { return drone.alive; });
          if (trap.drones.length < definition.maxDrones) { this.spawnDroneFromStation(trap, definition); }
        }
        return;
      }
      case "fallingTile": {
        if (trap.state === "idle") {
          if (player.alive && distance(player.x, player.y, trap.x, trap.y) <= definition.radius + player.radius * 0.3) {
            trap.state = "warning";
            trap.timer = definition.warning;
          }
        } else if (trap.state === "warning") {
          trap.timer -= deltaTime;
          if (trap.timer <= 0) {
            trap.state = "collapsed";
            trap.timer = definition.recover;
            if (player.alive && distance(player.x, player.y, trap.x, trap.y) <= definition.radius + player.radius * 0.3) {
              this.damagePlayerFromSpecial(Rules.getPercentDamage(player.maxHealth, definition.damagePercent), trap.x, trap.y);
              if (player.alive) { this.applyPlayerSlow(definition.slowMultiplier, definition.slowDuration); }
            }
            TankGame.Effects.burst(trap.x, trap.y, "#c9a56a", 20, 170);
            this.shake = Math.max(this.shake, 5);
          }
        } else if (trap.state === "collapsed") {
          trap.timer -= deltaTime;
          if (trap.timer <= 0) { trap.state = "idle"; }
        }
        return;
      }
      case "poisonArrowWall": {
        trap.cooldown = Math.max(0, trap.cooldown - deltaTime);
        if (trap.cooldown > 0 || !player.alive) { return; }
        var dx = player.x - trap.x;
        var dy = player.y - trap.y;
        if (Math.abs(dy) <= definition.laneHalfWidth && Math.abs(dx) <= definition.range) {
          this.firePoisonArrow(trap, dx >= 0 ? 0 : Math.PI, definition);
        } else if (Math.abs(dx) <= definition.laneHalfWidth && Math.abs(dy) <= definition.range) {
          this.firePoisonArrow(trap, dy >= 0 ? Math.PI / 2 : -Math.PI / 2, definition);
        }
        return;
      }
      case "stonePendulum": {
        trap.swingTime = (trap.swingTime + deltaTime) % definition.period;
        trap.playerHitCooldown = Math.max(0, trap.playerHitCooldown - deltaTime);
        var swing = definition.centerAngle + Math.sin(trap.swingTime / definition.period * Math.PI * 2) * definition.amplitude;
        trap.headX = trap.x + Math.cos(swing) * definition.armLength;
        trap.headY = trap.y + Math.sin(swing) * definition.armLength;
        if (trap.playerHitCooldown <= 0 && player.alive && player.invulnerable <= 0 &&
            distance(player.x, player.y, trap.headX, trap.headY) <= definition.headRadius + player.radius) {
          trap.playerHitCooldown = definition.hitCooldown;
          var applied = this.damagePlayerFromSpecial(Rules.getPercentDamage(player.maxHealth, definition.damagePercent), trap.headX, trap.headY);
          if (applied && player.alive) {
            this.knockbackPlayer(Math.atan2(player.y - trap.headY, player.x - trap.headX), definition.knockback);
          }
        }
        return;
      }
      case "rollingStone": {
        if (trap.state === "idle") {
          if (player.alive && distance(player.x, player.y, trap.x, trap.y) <= definition.triggerRadius + player.radius * 0.3) {
            trap.state = "warning";
            trap.timer = definition.warning;
          }
        } else if (trap.state === "warning") {
          trap.timer -= deltaTime;
          if (trap.timer <= 0) {
            trap.state = "rolling";
            trap.stoneX = trap.x;
            trap.stoneY = trap.y;
            trap.traveled = 0;
            trap.hitPlayer = false;
            var part = trap.parts[0];
            part.alive = true;
            part.active = true;
            part.hp = part.maxHp;
            part.x = trap.stoneX;
            part.y = trap.stoneY;
          }
        } else if (trap.state === "rolling") {
          var remaining = definition.speed * deltaTime;
          var cos = Math.cos(trap.direction);
          var sin = Math.sin(trap.direction);
          while (remaining > 0) {
            var step = Math.min(remaining, 6);
            var nextX = trap.stoneX + cos * step;
            var nextY = trap.stoneY + sin * step;
            if (TankGame.Map.circleCollides(this.worldMap, { x: nextX, y: nextY, radius: definition.hitRadius })) { remaining = 0; trap.traveled = definition.travelDistance; break; }
            if (!trap.hitPlayer && player.alive && player.invulnerable <= 0 &&
                TankGame.Collision.segmentIntersectsCircle(trap.stoneX, trap.stoneY, nextX, nextY, player, definition.hitRadius)) {
              trap.hitPlayer = true;
              var hitApplied = this.damagePlayerFromSpecial(Rules.getPercentDamage(player.maxHealth, definition.damagePercent), trap.stoneX, trap.stoneY);
              if (hitApplied && player.alive) { this.knockbackPlayer(trap.direction, definition.knockback); }
            }
            trap.stoneX = nextX;
            trap.stoneY = nextY;
            trap.traveled += step;
            remaining -= step;
            if (trap.traveled >= definition.travelDistance) { break; }
          }
          trap.parts[0].x = trap.stoneX;
          trap.parts[0].y = trap.stoneY;
          if (trap.traveled >= definition.travelDistance) {
            trap.state = "recovering";
            trap.timer = definition.reset;
            trap.parts[0].alive = false;
            trap.parts[0].active = false;
          }
        } else if (trap.state === "recovering") {
          trap.timer -= deltaTime;
          if (trap.timer <= 0) {
            trap.state = "idle";
            trap.stoneX = trap.x;
            trap.stoneY = trap.y;
          }
        }
        return;
      }
      case "sacredBrazier": {
        trap.tickTimer -= deltaTime;
        while (trap.tickTimer <= 0) {
          trap.tickTimer += definition.tickInterval;
          if (player.alive && distance(player.x, player.y, trap.x, trap.y) <= definition.radius + player.radius * 0.25) {
            this.damagePlayerFromSpecial(Rules.getPercentDamage(player.maxHealth, definition.damagePercent), trap.x, trap.y, { dot: true });
          }
        }
        return;
      }
      case "sacrificeAltar": {
        if (trap.used) { return; }
        if (!player.alive || distance(player.x, player.y, trap.x, trap.y) > definition.radius + player.radius * 0.25 ||
            player.health <= player.maxHealth * definition.healthCostPercent) {
          trap.standTimer = 0;
          return;
        }
        trap.standTimer += deltaTime;
        if (trap.standTimer >= definition.chargeTime) {
          trap.used = true;
          trap.standTimer = 0;
          player.health = Math.max(1, player.health - player.maxHealth * definition.healthCostPercent);
          this.addEnergy(definition.energyGain);
          this.fieldPopupMessage("献祭祭坛 · 生命 -" + Math.round(definition.healthCostPercent * 100) + "% · 能量 +" + definition.energyGain + "%");
          TankGame.Effects.burst(trap.x, trap.y, "#ffb15c", 28, 200);
        }
        return;
      }
      case "resurrectionAltar": {
        trap.pulseFx = Math.max(0, trap.pulseFx - deltaTime);
        trap.pulseTimer -= deltaTime;
        if (trap.pulseTimer <= 0) {
          trap.pulseTimer += definition.interval;
          if (trap.pulseTimer <= 0) { trap.pulseTimer = definition.interval; }
          trap.pulseFx = 0.6;
          this.enemies.forEach(function (enemy) {
            if (!enemy.alive || distance(enemy.x, enemy.y, trap.x, trap.y) > definition.radius) { return; }
            enemy.health = Math.min(enemy.maxHealth, enemy.health + enemy.maxHealth * definition.healPercent);
          });
          TankGame.Effects.burst(trap.x, trap.y, "#72cfff", 20, 180);
        }
        return;
      }
      case "sarcophagus": {
        if (!trap.pendingRevive) { return; }
        trap.pendingRevive.timer -= deltaTime;
        if (trap.pendingRevive.timer <= 0) { this.reviveEnemyFromSarcophagus(trap); }
        return;
      }
      case "quicksand": {
        if (!player.alive) { return; }
        var qdx = trap.x - player.x;
        var qdy = trap.y - player.y;
        var qdist = Math.hypot(qdx, qdy);
        if (qdist > definition.radius || qdist < 0.001) { return; }
        var pull = Math.min(qdist, definition.pullSpeed * deltaTime);
        this.moveEntityByVector(player, qdx / qdist * pull, qdy / qdist * pull);
        this.applyPlayerSlow(definition.slowMultiplier, 0.12);
        return;
      }
      case "spikeTrap": {
        trap.cycleTimer = (trap.cycleTimer + deltaTime) % definition.cycle;
        var spikeActive = trap.cycleTimer >= definition.warning && trap.cycleTimer < definition.warning + definition.active;
        trap.phase = trap.cycleTimer < definition.warning ? "warning" : (spikeActive ? "active" : "idle");
        if (!spikeActive) { trap.hitThisActive = false; return; }
        if (!trap.hitThisActive && player.alive && distance(player.x, player.y, trap.x, trap.y) <= definition.radius + player.radius * 0.25) {
          trap.hitThisActive = true;
          this.damagePlayerFromSpecial(Rules.getPercentDamage(player.maxHealth, definition.damagePercent), trap.x, trap.y);
        }
        return;
      }
      case "poisonPool": {
        trap.tickTimer -= deltaTime;
        while (trap.tickTimer <= 0) {
          trap.tickTimer += definition.tickInterval;
          if (player.alive && distance(player.x, player.y, trap.x, trap.y) <= definition.radius + player.radius * 0.25) {
            this.damagePlayerFromSpecial(Rules.getPercentDamage(player.maxHealth, definition.damagePercent), trap.x, trap.y, { dot: true });
          }
        }
        return;
      }
      case "gasVent": {
        trap.cycleTimer = (trap.cycleTimer + deltaTime) % definition.cycle;
        var gasActive = trap.cycleTimer >= definition.warning && trap.cycleTimer < definition.warning + definition.active;
        trap.phase = trap.cycleTimer < definition.warning ? "warning" : (gasActive ? "active" : "idle");
        if (!gasActive) { trap.tickTimer = 0; return; }
        trap.tickTimer -= deltaTime;
        while (trap.tickTimer <= 0) {
          trap.tickTimer += definition.tickInterval;
          if (player.alive && distance(player.x, player.y, trap.x, trap.y) <= definition.radius + player.radius * 0.25) {
            this.damagePlayerFromSpecial(Rules.getPercentDamage(player.maxHealth, definition.damagePercent), trap.x, trap.y, { dot: true });
          }
        }
        return;
      }
      case "acidDrip":
      case "icicle":
      case "thunderCloud": {
        if (trap.state === "warning") {
          trap.warningTimer -= deltaTime;
          if (trap.warningTimer <= 0) {
            this.strikeTargetedTrap(trap, definition);
            trap.state = "idle";
            trap.cycleTimer = definition.cycle;
          }
          return;
        }
        trap.cycleTimer -= deltaTime;
        if (trap.cycleTimer <= 0 && player.alive) {
          trap.state = "warning";
          trap.warningTimer = definition.warning;
          trap.targetX = player.x;
          trap.targetY = player.y;
        }
        return;
      }
      case "whirlpool": {
        if (!player.alive) { return; }
        var wdx = trap.x - player.x;
        var wdy = trap.y - player.y;
        var wdist = Math.hypot(wdx, wdy);
        if (wdist > definition.radius || wdist < 0.001) { return; }
        var wpull = Math.min(wdist, definition.pullSpeed * deltaTime);
        this.moveEntityByVector(player, wdx / wdist * wpull, wdy / wdist * wpull);
        this.applyPlayerSlow(definition.slowMultiplier, 0.12);
        return;
      }
      case "icePatch": {
        if (player.alive && distance(player.x, player.y, trap.x, trap.y) <= definition.radius + player.radius * 0.25) {
          player.slipperyTimer = Math.max(player.slipperyTimer || 0, 0.12);
        }
        return;
      }
      default:
        return;
    }
  };

  Game.prototype.strikeTargetedTrap = function (trap, definition) {
    var targetX = trap.targetX === undefined ? trap.x : trap.targetX;
    var targetY = trap.targetY === undefined ? trap.y : trap.targetY;
    var color = trap.type === "thunderCloud" ? "#ffe66d" : (trap.type === "acidDrip" ? "#b6ff5a" : "#b9e7ff");
    TankGame.Effects.burst(targetX, targetY, color, trap.type === "thunderCloud" ? 40 : 22, 220);
    if (trap.type === "thunderCloud") {
      if (this.player.alive && distance(this.player.x, this.player.y, targetX, targetY) <= definition.radius + this.player.radius) {
        this.damagePlayerFromSpecial(Rules.getPercentDamage(this.player.maxHealth, definition.damagePercent), targetX, targetY);
      }
      if (definition.damagesEnemies) {
        this.enemies.slice().forEach(function (enemy) {
          if (!enemy.alive || distance(enemy.x, enemy.y, targetX, targetY) > definition.radius + enemy.radius) { return; }
          this.damageEnemy(enemy, Rules.getPercentDamage(enemy.maxHealth, definition.damagePercent), targetX, targetY);
        }, this);
      }
      this.shake = Math.max(this.shake, 9);
      return;
    }
    if (this.player.alive && distance(this.player.x, this.player.y, targetX, targetY) <= definition.radius + this.player.radius) {
      this.damagePlayerFromSpecial(Rules.getPercentDamage(this.player.maxHealth, definition.damagePercent), targetX, targetY, { dot: trap.type === "acidDrip" });
    }
  };

  Game.prototype.applyPushZone = function (trap, definition, deltaTime) {
    var dx = Math.cos(trap.angle) * definition.tankPushSpeed * deltaTime;
    var dy = Math.sin(trap.angle) * definition.tankPushSpeed * deltaTime;
    var zone = trap.zone;
    [this.player].concat(this.enemies || []).forEach(function (tank) {
      if (!tank || !tank.alive || tank.isDrone || tank.isTurret) { return; }
      if (TankGame.Collision.circleIntersectsRectangle(tank, zone)) { this.moveEntityByVector(tank, dx, dy); }
    }, this);
    var bulletDx = Math.cos(trap.angle) * definition.bulletPushSpeed * deltaTime;
    var bulletDy = Math.sin(trap.angle) * definition.bulletPushSpeed * deltaTime;
    this.bullets.forEach(function (bullet) {
      if (!bullet.alive || !pointInRect(bullet.x, bullet.y, zone)) { return; }
      bullet.x += bulletDx;
      bullet.y += bulletDy;
    });
  };

  Game.prototype.firePoisonArrow = function (trap, angle, definition) {
    var speed = definition.arrowSpeed;
    var vx = Math.cos(angle) * speed;
    var vy = Math.sin(angle) * speed;
    trap.cooldown = definition.cooldown;
    this.trapProjectiles.push({
      type: "poisonArrow",
      x: trap.x + vx / speed * 26,
      y: trap.y + vy / speed * 26,
      previousX: trap.x + vx / speed * 26,
      previousY: trap.y + vy / speed * 26,
      vx: vx,
      vy: vy,
      radius: 4,
      life: definition.range / speed,
      alive: true,
      sourceTrap: trap
    });
    TankGame.Effects.burst(trap.x, trap.y, "#b6ff5a", 8, 120);
  };

  Game.prototype.updateTrapProjectiles = function (deltaTime) {
    var self = this;
    this.trapProjectiles.forEach(function (projectile) {
      if (!projectile.alive) { return; }
      projectile.previousX = projectile.x;
      projectile.previousY = projectile.y;
      projectile.x += projectile.vx * deltaTime;
      projectile.y += projectile.vy * deltaTime;
      projectile.life -= deltaTime;
      if (projectile.life <= 0) { projectile.alive = false; return; }
      var wall = TankGame.Map.findSegmentObstacle(self.worldMap, projectile.previousX, projectile.previousY, projectile.x, projectile.y, projectile.radius);
      if (wall && wall.kind !== "C") { projectile.alive = false; return; }
      if (wall && wall.kind === "C" && self.onEnergyCanHit) { self.onEnergyCanHit(wall, { damage: 10, team: "enemy" }); }
      var player = self.player;
      if (player.alive && player.invulnerable <= 0 &&
          TankGame.Collision.segmentIntersectsCircle(projectile.previousX, projectile.previousY, projectile.x, projectile.y, player, projectile.radius)) {
        var definition = Rework.traps.poisonArrowWall;
        self.damagePlayerFromSpecial(Rules.getPercentDamage(player.maxHealth, definition.initialDamagePercent), projectile.x, projectile.y);
        if (player.alive && TankGame.Collision.segmentIntersectsCircle(projectile.previousX, projectile.previousY, projectile.x, projectile.y, player, projectile.radius)) {
          player.poisonTimer = Math.max(player.poisonTimer || 0, definition.poisonDuration);
          player.poisonTickTimer = 1;
          player.poisonDamagePercent = definition.poisonTickPercent;
        }
        projectile.alive = false;
      }
    });
    this.trapProjectiles = this.trapProjectiles.filter(function (projectile) { return projectile.alive; });
  };

  // ------------------------------------------------------------------ 无人机站点
  Game.prototype.spawnDroneFromStation = function (station, definition) {
    var angle = station.droneAngle + station.drones.length * Math.PI * 2 / definition.maxDrones;
    var x = station.x + Math.cos(angle) * definition.droneOrbitRadius;
    var y = station.y + Math.sin(angle) * definition.droneOrbitRadius;
    if (TankGame.Map.circleCollides(this.worldMap, { x: x, y: y, radius: definition.droneRadius })) { x = station.x; y = station.y; }
    var drone = Entities.createTank(x, y, "enemy");
    drone.isDrone = true;
    drone.droneStation = station;
    drone.spawnRole = "drone";
    drone.health = definition.droneHealth;
    drone.maxHealth = definition.droneHealth;
    drone.baseHealth = definition.droneHealth;
    drone.bulletDamage = definition.droneBulletDamage;
    drone.baseDamage = definition.droneBulletDamage;
    drone.radius = definition.droneRadius;
    drone.visualScale = 0.58;
    drone.mode = {
      id: "drone", enemySpeed: definition.droneSpeed, enemyTurnSpeed: 3,
      detectionRange: definition.droneRange, attackRange: definition.droneRange,
      reactionTime: 0.3, pathInterval: 0.4, fireCooldown: definition.droneFireInterval,
      aimError: 0.12, strafeChance: 0.4, preferredRange: 200
    };
    drone.aiState = TankGame.AI.states.ATTACK;
    drone.droneOrbitAngle = angle;
    drone.droneFireTimer = definition.droneFireInterval * (0.5 + Math.random() * 0.5);
    drone.fireCooldown = drone.droneFireTimer;
    this.enemies.push(drone);
    station.drones.push(drone);
    TankGame.Effects.burst(x, y, "#8cf6c3", 12, 120);
    return drone;
  };

  Game.prototype.updateDrones = function (deltaTime) {
    var self = this;
    var definition = Rework.traps.droneStation;
    (this.enemies || []).forEach(function (drone) {
      if (!drone.alive || !drone.isDrone) { return; }
      if (drone.winterFrozen || drone.stunTimer > 0) { return; }
      var station = drone.droneStation;
      if (station) {
        if (station.powerRequired && station.powered === false) {
          drone.powerOffTimer = (drone.powerOffTimer === undefined ? 1.5 : drone.powerOffTimer) - deltaTime;
          if (drone.powerOffTimer <= 0) {
            drone.alive = false;
            drone.wreck = false;
            drone._killRewarded = true;
            return;
          }
        } else {
          drone.powerOffTimer = undefined;
        }
        drone.droneOrbitAngle += deltaTime * 0.9;
        var targetX = station.x + Math.cos(drone.droneOrbitAngle) * definition.droneOrbitRadius;
        var targetY = station.y + Math.sin(drone.droneOrbitAngle) * definition.droneOrbitRadius;
        var dx = targetX - drone.x;
        var dy = targetY - drone.y;
        var length = Math.hypot(dx, dy);
        if (length > 0.001) {
          var travel = Math.min(length, definition.droneSpeed * deltaTime);
          var nextX = drone.x + dx / length * travel;
          var nextY = drone.y + dy / length * travel;
          if (!TankGame.Map.circleCollides(self.worldMap, { x: nextX, y: nextY, radius: drone.radius })) {
            drone.x = nextX;
            drone.y = nextY;
          } else {
            drone.droneOrbitAngle += 0.6;
          }
          drone.bodyAngle = Math.atan2(dy, dx);
        }
      }
      drone.droneFireTimer -= deltaTime;
      drone.fireCooldown = Math.max(0, drone.droneFireTimer);
      if (drone.droneFireTimer <= 0 && self.player.alive && distance(drone.x, drone.y, self.player.x, self.player.y) <= definition.droneRange) {
        drone.droneFireTimer = definition.droneFireInterval;
        var aim = Math.atan2(self.player.y - drone.y, self.player.x - drone.x) + (Math.random() - 0.5) * 0.18;
        drone.turretAngle = aim;
        var bullet = Entities.createBullet(drone.x + Math.cos(aim) * drone.radius, drone.y + Math.sin(aim) * drone.radius, aim, "enemy");
        bullet.damage = definition.droneBulletDamage;
        bullet.speed = definition.droneBulletSpeed;
        bullet.sourceEnemy = drone;
        bullet.isDroneBullet = true;
        bullet.lifetime = definition.droneRange / bullet.speed;
        self.bullets.push(bullet);
      }
    });
  };

  // ------------------------------------------------------------------ 石棺复活钩子
  Game.prototype.onEnemyKilledForTraps = function (enemy) {
    if (!enemy || enemy.isDrone || enemy.revivedOnce || enemy.sarcophagusClaimed) { return; }
    for (var index = 0; index < this.traps.length; index += 1) {
      var trap = this.traps[index];
      if (!trap.alive || trap.broken || trap.type !== "sarcophagus" || trap.used || trap.pendingRevive) { continue; }
      var definition = Rework.traps.sarcophagus;
      if (distance(enemy.x, enemy.y, trap.x, trap.y) > definition.radius + (enemy.radius || 0)) { continue; }
      trap.triggered = true;
      trap.pendingRevive = { enemy: enemy, timer: definition.delay };
      enemy.sarcophagusClaimed = true;
      break;
    }
  };

  Game.prototype.reviveEnemyFromSarcophagus = function (trap) {
    var definition = Rework.traps.sarcophagus;
    var enemy = trap.pendingRevive && trap.pendingRevive.enemy;
    trap.pendingRevive = null;
    trap.used = true;
    if (!enemy || enemy.revivedOnce) { return false; }
    enemy.alive = true;
    enemy.wreck = false;
    enemy.wreckLife = 0;
    enemy.wreckParticles = [];
    enemy.health = Math.max(1, enemy.maxHealth * definition.reviveHealthPercent);
    enemy.hitFlash = 0;
    enemy.revivedOnce = true;
    enemy.rewardSuppressed = true;
    enemy._killRewarded = false;
    enemy.sarcophagusClaimed = true;
    enemy.specialMovementLocked = false;
    enemy.stunTimer = 0;
    enemy.winterFrozen = false;
    enemy.fireCooldown = Math.max(enemy.fireCooldown || 0, 0.5);
    if (this.enemies.indexOf(enemy) === -1) { this.enemies.push(enemy); }
    if (enemy.isBoss) { enemy.active_skill = null; }
    this.grantEnemyShield(enemy, definition.shieldGain);
    TankGame.Effects.burst(enemy.x, enemy.y, "#72cfff", 30, 210);
    this.fieldPopupMessage("石棺 · " + (enemy.label || "敌人复活"));
    return true;
  };

  // ------------------------------------------------------------------ 更新总入口
  Game.prototype.updateEnvironmentContent = function (deltaTime) {
    ensure(this);
    this.updatePlayerStatusEffects(deltaTime);
    this.handleTrapBulletHits();
    if (this.fieldParadiseTimer > 0) {
      this.traps.forEach(function (trap) {
        if (trap.alive && Rework.traps[trap.type] && Rework.traps[trap.type].removedByParadise) {
          trap.alive = false;
          TankGame.Effects.burst(trap.x, trap.y, "#fff0a8", 18, 170);
        }
      });
    }
    this.updateTraps(deltaTime);
    this.updateTrapProjectiles(deltaTime);
    this.updateDrones(deltaTime);
    this.updateEnergyCans(deltaTime);
    this.traps = this.traps.filter(function (trap) { return trap.alive || trap.broken; });
  };

  // ------------------------------------------------------------------ 绘制
  function drawCircle(context, x, y, radius, fill, stroke, lineWidth) {
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    if (fill) { context.fillStyle = fill; context.fill(); }
    if (stroke) { context.strokeStyle = stroke; context.lineWidth = lineWidth || 2; context.stroke(); }
  }

  function drawRect(context, x, y, width, height, fill, stroke, lineWidth) {
    if (fill) { context.fillStyle = fill; context.fillRect(x, y, width, height); }
    if (stroke) { context.strokeStyle = stroke; context.lineWidth = lineWidth || 2; context.strokeRect(x, y, width, height); }
  }

  // T5：27 种机关的 2.5D 厚度 / 立牌结构 / 四态（待机、预警、激活、破坏）叠加层。
  // 原有逻辑与地面贴花保留；这里统一补接地阴影、环境色、厚度高光和可读的状态提示。
  var TRAP_25D_COLORS = {
    futureTech: "#72e6ff", ancientRuins: "#ffd166", darkTunnel: "#9bd7cb",
    forbiddenLab: "#b6ff5a", cloudOcean: "#ffe28a", frostOutpost: "#b9e7ff"
  };
  var TALL_TRAPS = [
    "electromagneticBarrier", "highVoltageCapacitor", "droneStation", "poisonArrowWall", "stonePendulum",
    "sacredBrazier", "sacrificeAltar", "resurrectionAltar", "sarcophagus", "gasBarrel", "explosiveBarrel",
    "gasVent", "heater", "acidDrip", "icicle", "thunderCloud"
  ];

  function trapVisualState(trap, disabled) {
    if (disabled || trap.broken) { return "broken"; }
    var state = trap.phase || trap.state || "idle";
    if (state === "warning" || state === "armed" || state === "charging") { return "warning"; }
    if (state === "active" || state === "rolling" || state === "collapsed" || state === "triggered") { return "active"; }
    return "idle";
  }

  function drawTrap25DDetails(context, trap, definition, disabled, elapsed) {
    var x = trap.x;
    var y = trap.y;
    var env = definition.environmentId || "futureTech";
    var color = TRAP_25D_COLORS[env] || "#ffd166";
    var state = trapVisualState(trap, disabled);
    var lift = TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0;
    var radius = Math.min(96, Math.max(24, definition.radius || definition.hitRadius || 30));
    // 接地阴影 / 2.5D 厚度：所有机关都有贴地投影，结构件走 billboard 不压扁。
    context.save();
    context.globalAlpha = disabled ? 0.2 : 0.36;
    context.fillStyle = "#020706";
    context.beginPath();
    context.ellipse(x + 4, y + 8, radius * 0.72, radius * 0.32, 0, 0, Math.PI * 2);
    context.fill();
    context.restore();
    if (TALL_TRAPS.indexOf(trap.type) !== -1) {
      context.save();
      context.translate(x, y - lift);
      if (TankGame.View && TankGame.View.isPitched() && TankGame.View.billboard) { TankGame.View.billboard(context); }
      context.globalAlpha = disabled ? 0.62 : 1;
      if (trap.type === "droneStation") {
        context.fillStyle = "#1a2e2d"; context.strokeStyle = color; context.lineWidth = 2;
        context.fillRect(-15, -37, 30, 22); context.strokeRect(-15, -37, 30, 22);
        context.beginPath(); context.arc(0, -44, 12, Math.PI, 0); context.fillStyle = "#284b47"; context.fill(); context.stroke();
        context.fillStyle = color; context.shadowColor = color; context.shadowBlur = 12;
        context.beginPath(); context.arc(0, -24, 4 + Math.sin(elapsed * 5) * 1, 0, Math.PI * 2); context.fill();
      } else if (trap.type === "poisonArrowWall") {
        context.fillStyle = "#253729"; context.strokeStyle = color; context.lineWidth = 2;
        context.fillRect(-24, -43, 48, 24); context.strokeRect(-24, -43, 48, 24);
        [-15, 0, 15].forEach(function (offset) { context.fillStyle = "#0c1710"; context.fillRect(offset - 3, -38, 6, 15); });
        context.fillStyle = color; context.fillRect(-24, -43, 48, 3);
      } else if (trap.type === "highVoltageCapacitor") {
        context.strokeStyle = disabled ? "#777" : "#ffd166"; context.lineWidth = 3;
        for (var coil = 0; coil < 4; coil += 1) {
          context.beginPath(); context.ellipse(0, -8 - coil * 7, 15 - coil * 2, 5, 0, 0, Math.PI * 2); context.stroke();
        }
        context.fillStyle = color; context.shadowColor = color; context.shadowBlur = state === "active" ? 16 : 6;
        context.beginPath(); context.arc(0, -39, 5, 0, Math.PI * 2); context.fill();
      } else if (trap.type === "electromagneticBarrier") {
        (trap.parts || []).forEach(function (pillar) {
          var localX = pillar.x - x;
          context.fillStyle = pillar.alive ? "#29414d" : "#2d302e"; context.strokeStyle = pillar.alive ? color : "#666"; context.lineWidth = 2;
          context.fillRect(localX - 10, -51, 20, 18); context.strokeRect(localX - 10, -51, 20, 18);
          context.fillStyle = pillar.alive ? color : "#555"; context.fillRect(localX - 13, -54, 26, 4);
        });
      } else if (trap.type === "stonePendulum") {
        context.fillStyle = "#655b4c"; context.strokeStyle = "#e2c282"; context.lineWidth = 2;
        context.fillRect(-18, -36, 36, 16); context.strokeRect(-18, -36, 36, 16);
        context.beginPath(); context.arc(0, -28, 5, 0, Math.PI * 2); context.fillStyle = "#e2c282"; context.fill();
      } else if (trap.type === "thunderCloud") {
        context.fillStyle = disabled ? "#3a3d42" : "#46556a"; context.strokeStyle = color; context.lineWidth = 2;
        [[-14, -39, 13], [0, -47, 17], [16, -39, 12], [2, -35, 16]].forEach(function (puff) {
          context.beginPath(); context.arc(puff[0], puff[1], puff[2], 0, Math.PI * 2); context.fill(); context.stroke();
        });
        if (state === "active") {
          context.strokeStyle = "#fff4a8"; context.lineWidth = 3; context.shadowColor = "#ffe66d"; context.shadowBlur = 14;
          context.beginPath(); context.moveTo(4, -27); context.lineTo(-4, -15); context.lineTo(4, -13); context.lineTo(-2, 0); context.stroke();
        }
      } else if (trap.type === "acidDrip" || trap.type === "icicle") {
        var dripColor = trap.type === "acidDrip" ? "#b6ff5a" : "#d9fbff";
        context.fillStyle = "#23343a"; context.strokeStyle = dripColor; context.lineWidth = 2;
        context.beginPath(); context.moveTo(-17, -36); context.lineTo(0, -52); context.lineTo(17, -36); context.closePath(); context.fill(); context.stroke();
        context.fillStyle = dripColor; context.shadowColor = dripColor; context.shadowBlur = 12;
        context.beginPath(); context.moveTo(-5, -31); context.lineTo(0, -19 - (state === "warning" ? 5 : 0)); context.lineTo(5, -31); context.closePath(); context.fill();
      } else {
        // 祭坛 / 石棺 / 燃料桶 / 取暖器 / 喷口：立牌基座 + 顶盖 + 环境色指示灯。
        var height = trap.type === "sarcophagus" ? 22 : 18;
        context.fillStyle = disabled ? "#353535" : (env === "frostOutpost" ? "#4c6470" : (env === "ancientRuins" ? "#6d5a40" : "#303f43"));
        context.strokeStyle = disabled ? "#777" : color; context.lineWidth = 2;
        context.fillRect(-19, -height - 13, 38, height); context.strokeRect(-19, -height - 13, 38, height);
        context.fillStyle = disabled ? "#555" : color; context.fillRect(-21, -height - 17, 42, 4);
        if (!disabled) {
          context.shadowColor = color; context.shadowBlur = 10;
          context.beginPath(); context.arc(0, -height - 8, 3.5, 0, Math.PI * 2); context.fill();
        }
      }
      context.restore();
    }
    // 四态可读性：贴地状态环 / 顶部小标记。
    context.save();
    var ringColor = state === "broken" ? "#7d746b" : (state === "warning" ? "#ffd166" : (state === "active" ? color : "rgba(220,236,229,0.5)"));
    context.globalAlpha = disabled ? 0.35 : (state === "idle" ? 0.34 : 0.78);
    context.strokeStyle = ringColor;
    context.lineWidth = state === "active" ? 2.5 : 1.5;
    if (state === "warning") { context.setLineDash([7, 5]); }
    context.beginPath();
    context.ellipse(x, y + 3, radius * 0.92, radius * 0.42, 0, 0, Math.PI * 2);
    context.stroke();
    context.setLineDash([]);
    if (state === "broken") {
      context.globalAlpha = 0.75;
      context.strokeStyle = "#3c3430";
      context.lineWidth = 3;
      for (var debris = 0; debris < 4; debris += 1) {
        var da = debris * 1.57 + (trap.id || 0) * 0.7;
        context.beginPath(); context.moveTo(x + Math.cos(da) * 10, y + Math.sin(da) * 6); context.lineTo(x + Math.cos(da) * 24, y + Math.sin(da) * 12); context.stroke();
      }
    }
    context.restore();
  }

  Game.prototype.drawTraps = function (context) {
    var self = this;
    (this.traps || []).forEach(function (trap) {
      if (!trap.alive && !trap.broken) { return; }
      var definition = Rework.traps[trap.type];
      if (!definition) { return; }
      var x = trap.x;
      var y = trap.y;
      var disabled = trap.disabledTimer > 0 || trap.broken;
      context.save();
      if (trap.hitFlash > 0) { context.globalAlpha = 0.86; }
      switch (trap.type) {
        case "electromagneticField": {
          var active = trap.phase === "active" && !disabled;
          var warning = trap.phase === "warning" && !disabled;
          drawCircle(context, x, y, definition.radius, active ? "rgba(67,191,255,0.32)" : (warning ? "rgba(255,209,102,0.16)" : "rgba(45,83,104,0.18)"), active ? "#8cf6ff" : (warning ? "#ffd166" : "rgba(114,207,255,0.42)"), active ? 4 : 2);
          if (active) {
            for (var arc = 0; arc < 3; arc += 1) {
              context.beginPath();
              context.arc(x, y, definition.radius * (0.35 + arc * 0.2), self.elapsed * 4 + arc, self.elapsed * 4 + arc + 1.2);
              context.strokeStyle = "#d9fbff";
              context.lineWidth = 3;
              context.stroke();
            }
          }
          break;
        }
        case "electromagneticBarrier": {
          var pillars = trap.parts;
          var barrierOn = !trap.broken && trap.disabledTimer <= 0 && pillars[0].alive && pillars[1].alive;
          if (barrierOn) {
            context.beginPath();
            context.moveTo(pillars[0].x, pillars[0].y);
            context.lineTo(pillars[1].x, pillars[1].y);
            context.strokeStyle = "rgba(114,230,255,0.88)";
            context.lineWidth = 6;
            context.stroke();
            context.strokeStyle = "#fff7cf";
            context.lineWidth = 2;
            context.stroke();
          }
          pillars.forEach(function (pillar) {
            drawRect(context, pillar.x - 12, pillar.y - 22, 24, 44, pillar.alive ? "#29414d" : "#2d302e", pillar.alive ? "#8cf6ff" : "#555", 2);
            if (pillar.alive) { drawCircle(context, pillar.x, pillar.y - 8, 5, "#8cf6ff", null, 0); }
          });
          break;
        }
        case "highVoltageCapacitor": {
          drawRect(context, x - 24, y - 24, 48, 48, disabled ? "#3a3f42" : "#284650", disabled ? "#777" : "#8cf6ff", 3);
          drawRect(context, x - 10, y - 15, 20, 30, disabled ? "#555" : "#ffe66d", null, 0);
          break;
        }
        case "proximityMine": {
          var blink = Math.floor((self.elapsed || 0) * 6) % 2 === 0;
          drawCircle(context, x, y, definition.hitRadius, "#262a2c", trap.state === "warning" ? "#ff5b4f" : "#ffb347", 3);
          drawCircle(context, x, y, 4, trap.state === "warning" && blink ? "#ff5b4f" : "#ffd166", null, 0);
          if (trap.state === "warning") { drawCircle(context, x, y, definition.explosionRadius, "rgba(255,91,79,0.16)", "#ff5b4f", 3); }
          break;
        }
        case "magneticConveyor":
        case "windZone": {
          drawRect(context, trap.zone.x, trap.zone.y, trap.zone.width, trap.zone.height,
            disabled ? "rgba(80,86,86,0.18)" : (trap.type === "windZone" ? "rgba(217,244,255,0.16)" : "rgba(114,207,255,0.16)"),
            disabled ? "rgba(140,140,140,0.4)" : (trap.type === "windZone" ? "#d9f4ff" : "#72cfff"), 2);
          var chevronColor = disabled ? "#777" : (trap.type === "windZone" ? "#d9f4ff" : "#8cf6ff");
          for (var arrow = -1; arrow <= 1; arrow += 1) {
            var cx = x + Math.cos(trap.angle) * arrow * 32;
            var cy = y + Math.sin(trap.angle) * arrow * 32;
            context.beginPath();
            context.moveTo(cx - Math.cos(trap.angle) * 10 - Math.sin(trap.angle) * 10, cy - Math.sin(trap.angle) * 10 + Math.cos(trap.angle) * 10);
            context.lineTo(cx + Math.cos(trap.angle) * 10, cy + Math.sin(trap.angle) * 10);
            context.lineTo(cx - Math.cos(trap.angle) * 10 + Math.sin(trap.angle) * 10, cy - Math.sin(trap.angle) * 10 - Math.cos(trap.angle) * 10);
            context.strokeStyle = chevronColor;
            context.lineWidth = 3;
            context.stroke();
          }
          if (trap.type === "magneticConveyor") {
            var control = trap.parts[0];
            drawRect(context, control.x - 16, control.y - 16, 32, 32, control.alive ? "#284650" : "#343838", control.alive ? "#72cfff" : "#777", 2);
          }
          break;
        }
        case "droneStation": {
          drawCircle(context, x, y, definition.hitRadius, "#233d39", "#8cf6c3", 3);
          drawCircle(context, x, y, 10, "#d9fff0", null, 0);
          if (!disabled) { drawCircle(context, x, y, 18 + Math.sin((self.elapsed || 0) * 4) * 2, null, "rgba(140,246,195,0.65)", 2); }
          break;
        }
        case "fallingTile": {
          var size = definition.radius * 1.8;
          var fill = trap.state === "collapsed" ? "rgba(16,11,8,0.78)" : (trap.state === "warning" ? "rgba(255,176,71,0.4)" : "rgba(126,100,69,0.42)");
          drawRect(context, x - size / 2, y - size / 2, size, size, fill, trap.state === "warning" ? "#ffd166" : "#b89a6a", 2);
          break;
        }
        case "poisonArrowWall": {
          drawRect(context, x - 20, y - 20, 40, 40, "#263a2b", disabled ? "#777" : "#8adf72", 3);
          drawCircle(context, x, y, 6, disabled ? "#666" : "#b6ff5a", null, 0);
          break;
        }
        case "stonePendulum": {
          drawCircle(context, x, y, definition.hitRadius, "#3b3832", "#b8ad94", 2);
          context.beginPath();
          context.moveTo(x, y);
          context.lineTo(trap.headX, trap.headY);
          context.strokeStyle = "#b8ad94";
          context.lineWidth = 5;
          context.stroke();
          drawCircle(context, trap.headX, trap.headY, definition.headRadius, "#686153", "#d9c7a0", 3);
          break;
        }
        case "rollingStone": {
          drawCircle(context, x, y, 18, "rgba(184,154,106,0.25)", "#d9c7a0", 2);
          if (trap.state === "rolling") { drawCircle(context, trap.stoneX, trap.stoneY, definition.hitRadius, "#8d8573", "#e1d1ae", 3); }
          break;
        }
        case "sacredBrazier": {
          drawCircle(context, x, y, definition.radius, "rgba(255,124,40,0.14)", "rgba(255,176,71,0.5)", 2);
          drawCircle(context, x, y, definition.hitRadius, "#5a3420", "#ffb347", 3);
          drawCircle(context, x, y - 4 + Math.sin((self.elapsed || 0) * 8) * 2, 8, "#ffd166", null, 0);
          break;
        }
        case "sacrificeAltar": {
          drawCircle(context, x, y, definition.radius, trap.used ? "#3b2a28" : "#573228", trap.used ? "#777" : "#ffb347", 3);
          context.beginPath();
          context.moveTo(x - 12, y); context.lineTo(x + 12, y);
          context.moveTo(x, y - 12); context.lineTo(x, y + 12);
          context.strokeStyle = trap.used ? "#777" : "#ffe6a3";
          context.lineWidth = 3;
          context.stroke();
          break;
        }
        case "resurrectionAltar": {
          drawCircle(context, x, y, definition.radius, "#243e47", "#72cfff", 3);
          if (trap.pulseFx > 0) { drawCircle(context, x, y, definition.radius * (0.6 + (1 - trap.pulseFx / 0.6) * 0.4), null, "#d9fbff", 3); }
          drawCircle(context, x, y, 9, "#72cfff", null, 0);
          break;
        }
        case "sarcophagus": {
          drawRect(context, x - 24, y - 18, 48, 36, trap.used ? "#36332e" : "#6d6858", trap.pendingRevive ? "#ffd166" : "#d9c7a0", 3);
          if (trap.pendingRevive) { drawCircle(context, x, y, definition.radius * (1 - trap.pendingRevive.timer / definition.delay), null, "rgba(114,207,255,0.6)", 2); }
          break;
        }
        case "quicksand":
        case "whirlpool": {
          var swirlColor = trap.type === "quicksand" ? "#c9a56a" : "#9edcff";
          drawCircle(context, x, y, definition.radius, trap.type === "quicksand" ? "rgba(120,89,52,0.22)" : "rgba(87,171,207,0.18)", swirlColor, 2);
          for (var spiral = 0; spiral < 3; spiral += 1) {
            context.beginPath();
            context.arc(x, y, definition.radius * (0.3 + spiral * 0.22), (self.elapsed || 0) * (trap.type === "whirlpool" ? 2.5 : 0.7) + spiral, (self.elapsed || 0) * (trap.type === "whirlpool" ? 2.5 : 0.7) + spiral + 2.1);
            context.strokeStyle = swirlColor;
            context.lineWidth = 2;
            context.stroke();
          }
          break;
        }
        case "spikeTrap": {
          var activeSpike = trap.phase === "active";
          drawCircle(context, x, y, definition.radius, activeSpike ? "rgba(255,91,79,0.14)" : "rgba(80,80,80,0.12)", activeSpike ? "#ff8068" : "#8b8373", 2);
          for (var spike = 0; spike < 8; spike += 1) {
            var spikeAngle = Math.PI * 2 * spike / 8;
            var length = activeSpike ? definition.radius * 0.78 : (trap.phase === "warning" ? 8 : 3);
            context.beginPath();
            context.moveTo(x + Math.cos(spikeAngle) * 6, y + Math.sin(spikeAngle) * 6);
            context.lineTo(x + Math.cos(spikeAngle) * length, y + Math.sin(spikeAngle) * length);
            context.strokeStyle = activeSpike ? "#fff0b3" : "#a99f89";
            context.lineWidth = activeSpike ? 4 : 2;
            context.stroke();
          }
          break;
        }
        case "gasBarrel":
        case "explosiveBarrel": {
          drawCircle(context, x, y, definition.hitRadius, trap.type === "gasBarrel" ? "#7b7435" : "#7b3a35", disabled ? "#777" : "#ffd166", 3);
          drawRect(context, x - 8, y - 10, 16, 20, "rgba(255,230,109,0.42)", null, 0);
          break;
        }
        case "poisonPool": {
          drawCircle(context, x, y, definition.radius, "rgba(116,205,82,0.2)", "#b6ff5a", 2);
          drawCircle(context, x - 26, y - 16 + Math.sin((self.elapsed || 0) * 3) * 4, 5, "rgba(182,255,90,0.55)", null, 0);
          drawCircle(context, x + 22, y + 14 + Math.cos((self.elapsed || 0) * 4) * 4, 4, "rgba(182,255,90,0.45)", null, 0);
          break;
        }
        case "acidDrip":
        case "icicle":
        case "thunderCloud": {
          drawCircle(context, x, y, 18, trap.type === "thunderCloud" ? "#394454" : (trap.type === "acidDrip" ? "#425c2a" : "#7da9bd"), trap.type === "thunderCloud" ? "#cbd5e1" : "#d9fbff", 2);
          if (trap.state === "warning") {
            var warningColor = trap.type === "thunderCloud" ? "#ffe66d" : (trap.type === "acidDrip" ? "#b6ff5a" : "#b9e7ff");
            drawCircle(context, trap.targetX, trap.targetY, definition.radius, "rgba(255,255,255,0.08)", warningColor, 3);
            drawCircle(context, trap.targetX, trap.targetY, definition.radius * (trap.warningTimer / definition.warning), null, warningColor, 2);
          }
          break;
        }
        case "gasVent": {
          var gasOn = trap.phase === "active";
          drawCircle(context, x, y, definition.radius, gasOn ? "rgba(166,255,90,0.2)" : (trap.phase === "warning" ? "rgba(255,230,109,0.1)" : "rgba(60,70,55,0.1)"), gasOn ? "#b6ff5a" : "#c8c09c", 2);
          drawCircle(context, x, y, 20, "#343b31", "#c8c09c", 3);
          break;
        }
        case "icePatch": {
          drawCircle(context, x, y, definition.radius, "rgba(185,231,255,0.22)", "rgba(217,251,255,0.62)", 2);
          context.beginPath();
          context.moveTo(x - 42, y - 12); context.lineTo(x + 24, y + 16);
          context.moveTo(x - 18, y - 34); context.lineTo(x + 34, y - 8);
          context.strokeStyle = "rgba(255,255,255,0.42)";
          context.lineWidth = 2;
          context.stroke();
          break;
        }
        case "heater": {
          var warm = self.fieldWinterActive;
          drawCircle(context, x, y, definition.radius, warm ? "rgba(255,158,82,0.1)" : "rgba(255,158,82,0.035)", warm ? "rgba(255,190,110,0.56)" : "rgba(255,190,110,0.2)", 2);
          drawRect(context, x - 18, y - 20, 36, 40, disabled ? "#3d3d3d" : "#5a3324", disabled ? "#777" : "#ffb347", 3);
          drawCircle(context, x, y + 3, 7, disabled ? "#555" : "#ffd166", null, 0);
          break;
        }
        default:
          break;
      }
      drawTrap25DDetails(context, trap, definition, disabled, self.elapsed || 0);
      context.restore();
    });
  };

  // M5 能量罐造型：金属罐体 + 青色发光核心 + 闪电/原子符号。
  // 只用 Canvas 路径与渐变；不使用 shadowBlur，接地阴影留在被俯仰压扁的地面坐标里，
  // 罐身和磁力轨迹则走 billboard，2.5D 下结构立起、阴影贴地。
  function traceRoundedRect(context, x, y, width, height, radius) {
    var r = Math.min(radius, width / 2, height / 2);
    context.beginPath();
    context.moveTo(x + r, y);
    context.lineTo(x + width - r, y);
    context.quadraticCurveTo(x + width, y, x + width, y + r);
    context.lineTo(x + width, y + height - r);
    context.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    context.lineTo(x + r, y + height);
    context.quadraticCurveTo(x, y + height, x, y + height - r);
    context.lineTo(x, y + r);
    context.quadraticCurveTo(x, y, x + r, y);
    context.closePath();
  }

  function drawEnergyCanMagnetism(context, pulse, glow) {
    var index;
    context.save();
    context.globalCompositeOperation = "lighter";
    for (index = 0; index < 2; index += 1) {
      var rotation = (index === 0 ? -0.42 : 0.42) + Math.sin(pulse * 0.45 + index) * 0.08;
      var start = pulse * 0.58 + index * 2.4;
      context.beginPath();
      context.ellipse(0, -1, 28, 10.5, rotation, start, start + 2.15);
      context.strokeStyle = "rgba(92,235,255," + (0.18 + glow * 0.1).toFixed(3) + ")";
      context.lineWidth = 1.25;
      context.stroke();
    }
    for (index = 0; index < 4; index += 1) {
      var direction = index % 2 === 0 ? 1 : -1;
      var angle = pulse * 0.72 * direction + index * Math.PI / 2;
      var tail = angle - direction * 0.46;
      var x0 = Math.cos(tail) * 27.5;
      var y0 = Math.sin(tail) * 10.2 - 1;
      var x1 = Math.cos(angle) * 27.5;
      var y1 = Math.sin(angle) * 10.2 - 1;
      context.beginPath();
      context.moveTo(x0, y0);
      context.lineTo(x1, y1);
      context.strokeStyle = "rgba(123,243,255," + (0.3 + glow * 0.24).toFixed(3) + ")";
      context.lineWidth = 2.1;
      context.stroke();
      drawCircle(context, x1, y1, 1.6, "#dcfdff", null, 0);
    }
    context.restore();
  }

  function drawEnergyCanBody(context, pulse, flash, glow) {
    // 金属外壳：横向渐变造出圆柱高光；外沿/帽盖/底圈都是独立零件。
    var casing = context.createLinearGradient(-16, 0, 16, 0);
    casing.addColorStop(0, "#101b22");
    casing.addColorStop(0.2, "#425b69");
    casing.addColorStop(0.4, "#b8ccd6");
    casing.addColorStop(0.58, "#5e7b8a");
    casing.addColorStop(0.83, "#263a45");
    casing.addColorStop(1, "#0a141a");
    traceRoundedRect(context, -15, -22, 30, 46, 9);
    context.fillStyle = casing;
    context.fill();
    context.strokeStyle = flash > 0.02 ? "rgba(246,253,255," + (0.65 + flash * 0.35).toFixed(3) + ")" : "#bfd2db";
    context.lineWidth = 1.4;
    context.stroke();

    context.save();
    traceRoundedRect(context, -15, -22, 30, 46, 9);
    context.clip();
    context.fillStyle = "rgba(255,255,255,0.2)";
    context.fillRect(-11, -19, 3, 38);
    context.fillStyle = "rgba(6,14,19,0.3)";
    context.fillRect(9, -19, 4, 38);
    context.restore();

    var cap = context.createLinearGradient(-12, 0, 12, 0);
    cap.addColorStop(0, "#30444f");
    cap.addColorStop(0.42, "#e0edf2");
    cap.addColorStop(0.62, "#91a9b5");
    cap.addColorStop(1, "#253842");
    traceRoundedRect(context, -12, -29, 24, 8, 3);
    context.fillStyle = cap;
    context.fill();
    context.strokeStyle = "#e2f0f6";
    context.lineWidth = 1;
    context.stroke();
    traceRoundedRect(context, -5, -32, 10, 4, 2);
    context.fillStyle = "#2a3d48";
    context.fill();
    context.strokeStyle = "#a7c0cc";
    context.lineWidth = 1;
    context.stroke();
    context.fillStyle = "rgba(129,242,255," + (0.55 + glow * 0.3).toFixed(3) + ")";
    context.fillRect(-7, -25.6, 14, 1.4);

    var foot = context.createLinearGradient(-13, 0, 13, 0);
    foot.addColorStop(0, "#1b2b34");
    foot.addColorStop(0.45, "#7994a2");
    foot.addColorStop(1, "#15242c");
    traceRoundedRect(context, -13, 21, 26, 6, 3);
    context.fillStyle = foot;
    context.fill();
    context.strokeStyle = "#a9c0cc";
    context.lineWidth = 1;
    context.stroke();

    drawCircle(context, -11.2, -13.5, 1.35, "#e4f1f6", null, 0);
    drawCircle(context, 11.2, -13.5, 1.35, "#e4f1f6", null, 0);
    drawCircle(context, -11.2, 15.5, 1.25, "#8fa8b5", null, 0);
    drawCircle(context, 11.2, 15.5, 1.25, "#8fa8b5", null, 0);

    // 核心观察窗：深色玻璃 + 径向青光 + 原子轨道 + 闪电。
    var glass = context.createLinearGradient(0, -17, 0, 15);
    glass.addColorStop(0, "#071e29");
    glass.addColorStop(0.5, "#06313f");
    glass.addColorStop(1, "#03161f");
    traceRoundedRect(context, -10, -17, 20, 32, 7);
    context.fillStyle = glass;
    context.fill();
    context.strokeStyle = "#7deafa";
    context.lineWidth = 1.25;
    context.stroke();

    context.save();
    traceRoundedRect(context, -10, -17, 20, 32, 7);
    context.clip();
    var core = context.createRadialGradient(0, -1, 1, 0, -1, 17);
    core.addColorStop(0, "rgba(225,255,255," + (0.9 * glow).toFixed(3) + ")");
    core.addColorStop(0.32, "rgba(84,238,255," + (0.78 * glow).toFixed(3) + ")");
    core.addColorStop(1, "rgba(0,110,155,0)");
    context.fillStyle = core;
    context.fillRect(-12, -19, 24, 36);
    context.restore();

    context.save();
    context.translate(0, -1);
    context.rotate(-0.6);
    context.beginPath();
    context.ellipse(0, 0, 8.2, 3.3, 0, 0, Math.PI * 2);
    context.strokeStyle = "rgba(156,250,255,0.48)";
    context.lineWidth = 0.85;
    context.stroke();
    context.rotate(1.2);
    context.beginPath();
    context.ellipse(0, 0, 8.2, 3.3, 0, 0, Math.PI * 2);
    context.stroke();
    context.restore();

    drawCircle(context, 0, -1, 3.6 + glow * 0.6, "rgba(196,252,255," + (0.26 + glow * 0.24).toFixed(3) + ")", null, 0);
    context.beginPath();
    context.moveTo(2.8, -12);
    context.lineTo(-5, 0.2);
    context.lineTo(-0.4, 0.2);
    context.lineTo(-2.8, 11);
    context.lineTo(6, -2);
    context.lineTo(1.3, -2);
    context.closePath();
    context.fillStyle = "#fff7c4";
    context.fill();
    context.strokeStyle = "rgba(255,255,255,0.78)";
    context.lineWidth = 0.8;
    context.stroke();

    if (flash > 0.01) {
      context.save();
      context.globalAlpha = Math.min(0.72, flash * 0.72);
      context.fillStyle = "#f3fdff";
      traceRoundedRect(context, -15, -32, 30, 59, 9);
      context.fill();
      context.restore();
    }
  }

  Game.prototype.drawEnergyCans = function (context) {
    (this.energyCans || []).forEach(function (can) {
      if (!can.alive) { return; }
      var centerX = can.x + can.width / 2;
      var centerY = can.y + can.height / 2;
      var pulse = Number(can.pulse) || 0;
      var floatOffset = Math.sin(pulse) * 2.3;
      var flash = Math.max(0, Math.min(1, (Number(can.hitFlash) || 0) / 0.12));
      var glow = 0.78 + Math.sin(pulse * 1.45) * 0.18;

      // 接地阴影：留在世界地面坐标里，2.5D 下自然被压扁。
      context.save();
      context.translate(centerX, centerY + 22);
      context.scale(1, 0.42);
      drawCircle(context, 0, 0, 22 - Math.abs(floatOffset) * 0.8, "rgba(0,0,0,0.28)", null, 0);
      drawCircle(context, 0, 0, 13, "rgba(0,0,0,0.24)", null, 0);
      context.restore();

      context.save();
      context.translate(centerX, centerY - floatOffset);
      if (TankGame.View && TankGame.View.isPitched() && TankGame.View.billboard) { TankGame.View.billboard(context); }
      drawEnergyCanMagnetism(context, pulse, glow);
      drawEnergyCanBody(context, pulse, flash, glow);
      context.restore();
    });
  };

  Game.prototype.drawTrapProjectiles = function (context) {
    (this.trapProjectiles || []).forEach(function (projectile) {
      if (!projectile.alive) { return; }
      var pitchK = TankGame.View && TankGame.View.isPitched() ? TankGame.View.k : 1;
      var angle = Math.atan2(projectile.vy * pitchK, projectile.vx);
      context.save();
      context.translate(projectile.x, projectile.y);
      if (TankGame.View && TankGame.View.isPitched() && TankGame.View.billboard) { TankGame.View.billboard(context); }
      context.rotate(angle);
      context.strokeStyle = "#b6ff5a";
      context.fillStyle = "#eaffb3";
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(-16, 0);
      context.lineTo(12, 0);
      context.stroke();
      context.beginPath();
      context.moveTo(14, 0); context.lineTo(6, -5); context.lineTo(6, 5); context.closePath();
      context.fill();
      context.restore();
    });
  };

  var originalDrawTank = Entities.drawTank;
  Entities.drawTank = function (context, tank) {
    if (!tank || !tank.isDrone) { return originalDrawTank.apply(this, arguments); }
    if (tank.wreck) { return originalDrawTank.apply(this, arguments); }
    context.save();
    context.translate(tank.x, tank.y);
    if (TankGame.View && TankGame.View.isPitched() && TankGame.View.billboard) { TankGame.View.billboard(context); }
    context.rotate(tank.bodyAngle || 0);
    drawCircle(context, 0, 0, 10, "#243d3b", "#8cf6c3", 2);
    [-1, 1].forEach(function (side) {
      context.beginPath();
      context.moveTo(-14, side * 12); context.lineTo(14, side * 12);
      context.strokeStyle = "#d9fff0";
      context.lineWidth = 3;
      context.stroke();
      drawCircle(context, -14, side * 12, 6, null, "#8cf6c3", 2);
      drawCircle(context, 14, side * 12, 6, null, "#8cf6c3", 2);
    });
    drawCircle(context, 0, 0, 3, "#ffe66d", null, 0);
    context.restore();
  };

  // ------------------------------------------------------------------ 包装主循环
  var originalResetWorld = Game.prototype.resetWorld;
  var originalUpdate = Game.prototype.update;
  var originalRegisterEnemyKill = Game.prototype.registerEnemyKill;

  Game.prototype.resetWorld = function () {
    originalResetWorld.apply(this, arguments);
    ensure(this);
    this.setupEnvironmentContent();
    // 钥匙必须在机关 / 能量罐落位后重新选点，保证不落在机关、出生点、基地或罐体上。
    if (this.selectedMode === "endless" && this.placeEndlessKey) { this.placeEndlessKey(); }
    if (TankGame.Audio && TankGame.Audio.resetEnergyPickupStreak) { TankGame.Audio.resetEnergyPickupStreak(); }
  };

  Game.prototype.update = function (deltaTime) {
    originalUpdate.apply(this, arguments);
    ensure(this);
    if (this.state === states.PLAYING) { this.updateEnvironmentContent(deltaTime); }
  };

  Game.prototype.registerEnemyKill = function (enemy) {
    var alreadyRewarded = Boolean(enemy && enemy._killRewarded);
    originalRegisterEnemyKill.apply(this, arguments);
    if (enemy && !alreadyRewarded && this.onEnemyKilledForTraps) { this.onEnemyKilledForTraps(enemy); }
  };

}());
