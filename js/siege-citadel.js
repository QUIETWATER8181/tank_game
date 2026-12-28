// 钢铁征途 · 无尽未来科技攻城城堡（M1）
// 纯规则 / 几何 / 状态：不依赖 canvas。城门、侧墙、核心、供能塔等都在这里统一结算，
// game.js / map.js / ai.js / rework-traps.js 只调用本模块，不再各自复制一份碰撞或伤害。
(function (root, factory) {
  "use strict";
  var api = factory(root);
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  root.TankGame = root.TankGame || {};
  root.TankGame.SiegeCitadel = api;
}(typeof window !== "undefined" ? window : globalThis, function (root) {
  "use strict";

  function Tank() { return root.TankGame || {}; }
  function config() { return Tank().ReworkConfig && Tank().ReworkConfig.siege; }
  function collision() { return Tank().Collision; }

  function rectOf(structure) {
    return {
      x: structure.x - structure.width / 2,
      y: structure.y - structure.height / 2,
      width: structure.width,
      height: structure.height
    };
  }

  function pointInRect(x, y, rectangle) {
    return x >= rectangle.x && x <= rectangle.x + rectangle.width &&
      y >= rectangle.y && y <= rectangle.y + rectangle.height;
  }

  function segmentRectEntry(x1, y1, x2, y2, rectangle, padding) {
    var minX = rectangle.x - padding;
    var minY = rectangle.y - padding;
    var maxX = rectangle.x + rectangle.width + padding;
    var maxY = rectangle.y + rectangle.height + padding;
    var dx = x2 - x1;
    var dy = y2 - y1;
    var tMin = 0;
    var tMax = 1;
    var axes = [
      { origin: x1, delta: dx, min: minX, max: maxX },
      { origin: y1, delta: dy, min: minY, max: maxY }
    ];
    for (var index = 0; index < axes.length; index += 1) {
      var axis = axes[index];
      if (Math.abs(axis.delta) < 0.000001) {
        if (axis.origin < axis.min || axis.origin > axis.max) { return null; }
        continue;
      }
      var first = (axis.min - axis.origin) / axis.delta;
      var second = (axis.max - axis.origin) / axis.delta;
      if (first > second) { var swap = first; first = second; second = swap; }
      if (first > tMin) { tMin = first; }
      if (second < tMax) { tMax = second; }
      if (tMin > tMax) { return null; }
    }
    return tMin;
  }

  function distancePointToRect(x, y, rectangle) {
    var closestX = Math.max(rectangle.x, Math.min(x, rectangle.x + rectangle.width));
    var closestY = Math.max(rectangle.y, Math.min(y, rectangle.y + rectangle.height));
    return Math.hypot(x - closestX, y - closestY);
  }

  function rectsOverlap(a, b) {
    return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
  }

  function circleIntersectsCell(circle, cell) {
    var x = Math.max(cell.x, Math.min(circle.x, cell.x + cell.width));
    var y = Math.max(cell.y, Math.min(circle.y, cell.y + cell.height));
    return Math.hypot(circle.x - x, circle.y - y) <= circle.radius;
  }

  function makeRect(id, label, spec, health, destructible, repairable) {
    return {
      id: id,
      kind: id,
      label: label,
      x: spec.x,
      y: spec.y,
      width: spec.width,
      height: spec.height,
      health: health,
      maxHealth: health,
      alive: true,
      destroyed: false,
      destructible: Boolean(destructible),
      repairable: Boolean(repairable),
      state: "intact",
      hitFlash: 0,
      repairedFlash: 0,
      shieldFlash: 0
    };
  }

  function makeCore(spec, health, level, anchor) {
    var core = makeRect("core", "主堡核心", spec, health, true, true);
    core.isBase = true;
    core.isStructure = true;
    core.isSiegeCore = true;
    core.type = "enemyBase";
    core.team = "enemy";
    core.radius = 36;
    core.collisionRadius = 36;
    core.scoreValue = Tank().ReworkConfig.enemyBase.destroyScore;
    core.spawnTimer = Tank().ReworkConfig.enemyBase.spawnInterval;
    core.spawnInterval = Tank().ReworkConfig.enemyBase.spawnInterval;
    core.ownedNormalCap = Tank().ReworkConfig.enemyBase.maxOwnedNormals;
    core.spawnFlash = 0;
    core.lastSpawnX = anchor.x;
    core.lastSpawnY = anchor.y;
    core.nextSpawnIndex = 0;
    core.spawnCount = 0;
    core.suicideTimer = level >= 3 ? 10 : null;
    core.suicideInterval = level >= 3 ? 10 : null;
    core.engineerTimer = level >= 6 ? 15 : null;
    core.engineerInterval = level >= 6 ? 15 : null;
    core.destroyedTimer = 0;
    core.column = anchor.column;
    core.row = anchor.row;
    return core;
  }

  function isEnabled(environmentId) {
    var cfg = config();
    return Boolean(cfg && cfg.enabledEnvironments && cfg.enabledEnvironments.indexOf(environmentId) !== -1);
  }

  function create(worldMap, level) {
    var cfg = config();
    if (!cfg || !worldMap) { return null; }
    var actualLevel = Math.max(1, Math.floor(Number(level) || 1));
    // 2026-12-28 夜班：六环境都走同一套攻城城堡；环境 ID 跟随地图，不再写死未来科技。
    var environmentId = worldMap.environmentId ||
      (worldMap.endlessTheme && worldMap.endlessTheme.id) || "futureTech";
    if (!isEnabled(environmentId)) { environmentId = "futureTech"; }
    var enemyBase = Tank().ReworkConfig.enemyBase;
    var citadel = {
      id: environmentId + "-citadel",
      environmentId: environmentId,
      level: actualLevel,
      stage: Tank().ReworkRules ? Tank().ReworkRules.getEndlessStage(actualLevel) : ((actualLevel - 1) % 6 + 1),
      anchor: { x: cfg.anchor.x, y: cfg.anchor.y, column: 88, row: 25 },
      bounds: Object.assign({}, cfg.bounds),
      reserve: Object.assign({}, cfg.reserve),
      court: Array.isArray(cfg.court) ? cfg.court.map(function (rect) { return Object.assign({}, rect); }) : null,
      walls: cfg.walls.map(function (wall) {
        var result = makeRect(wall.id, "外墙", wall, 1, false, false);
        result.health = Infinity;
        result.maxHealth = Infinity;
        return result;
      }),
      core: null,
      gate: makeRect("gate", "正门", cfg.gate, cfg.gate.health, true, true),
      breach: makeRect("breach", "西侧爆破点", cfg.breach, cfg.breach.health, true, true),
      winch: makeRect("winch", "闸门绞盘", cfg.winch, cfg.winch.health, true, true),
      pylon: makeRect("pylon", "护盾供能塔", cfg.pylon, cfg.pylon.health, true, true),
      repairBeacon: makeRect("repairBeacon", "维修信标", cfg.repairBeacon, cfg.repairBeacon.health, true, true),
      turrets: cfg.turrets.map(function (spec) {
        return { id: spec.id, label: spec.label, x: spec.x, y: spec.y, radius: spec.radius, weapon: spec.weapon || null, weaponCycle: spec.weaponCycle || null, entity: null };
      }),
      spawnPoints: cfg.spawnPoints.map(function (point) { return { x: point.x, y: point.y }; }),
      garrisonPoints: cfg.garrisonPoints.map(function (point) { return { x: point.x, y: point.y }; }),
      alarmSpawnPoints: cfg.alarmSpawnPoints.map(function (point) { return { x: point.x, y: point.y }; }),
      engineerSpawnPoints: cfg.engineerSpawnPoints.map(function (point) { return { x: point.x, y: point.y }; }),
      alarm: { triggered: false, pending: 0, spawned: 0 },
      repairTimer: cfg.repairBeacon.interval,
      powered: true,
      fallen: false,
      worldMap: worldMap,
      _navSignature: "",
      _blockedGrid: null
    };
    citadel.gate.openDuration = cfg.gate.openDuration;
    citadel.gate.stateTimer = 0;
    citadel.gate.openedBy = null;
    citadel.gate.state = "closed";
    citadel.breach.state = "intact";
    citadel.winch.state = "alive";
    citadel.pylon.state = "alive";
    citadel.repairBeacon.state = "alive";
    citadel.core = makeCore(cfg.core, enemyBase.healthBase + actualLevel * enemyBase.healthPerLevel, actualLevel, citadel.anchor);
    citadel.core.state = "shielded";
    worldMap.siege = citadel;
    refreshNavigation(citadel, true);
    return citadel;
  }

  function solidStructures(citadel) {
    var list = citadel.walls.slice();
    if (citadel.gate.state === "closed" || citadel.gate.state === "opening") { list.push(citadel.gate); }
    if (citadel.breach.alive) { list.push(citadel.breach); }
    if (citadel.core.alive) { list.push(citadel.core); }
    if (citadel.pylon.alive) { list.push(citadel.pylon); }
    if (citadel.repairBeacon.alive) { list.push(citadel.repairBeacon); }
    if (citadel.winch.alive) { list.push(citadel.winch); }
    return list;
  }

  function hitStructures(citadel) {
    var list = citadel.walls.slice();
    if (citadel.gate.state === "closed" || citadel.gate.state === "opening") { list.push(citadel.gate); }
    if (citadel.breach.alive) { list.push(citadel.breach); }
    if (citadel.core.alive) { list.push(citadel.core); }
    if (citadel.pylon.alive) { list.push(citadel.pylon); }
    if (citadel.repairBeacon.alive) { list.push(citadel.repairBeacon); }
    if (citadel.winch.alive) { list.push(citadel.winch); }
    return list;
  }

  function outerBlockerRects(citadel) {
    var list = citadel.walls.slice();
    if (citadel.gate.state === "closed" || citadel.gate.state === "opening") { list.push(citadel.gate); }
    if (citadel.breach.alive) { list.push(citadel.breach); }
    return list;
  }

  function refreshNavigation(citadel, force) {
    if (!citadel || !citadel.worldMap) { return; }
    var solids = solidStructures(citadel);
    var signature = solids.map(function (item) { return item.id; }).join(",") + "|" +
      citadel.turrets.map(function (turret) { return turret.entity && turret.entity.alive ? "1" : "0"; }).join("");
    if (!force && signature === citadel._navSignature) { return; }
    citadel._navSignature = signature;
    var map = Tank().Map;
    var rows = map && map.rows ? map.rows : 80;
    var columns = map && map.columns ? map.columns : 120;
    var tile = map && map.tileSize ? map.tileSize : 60;
    var grid = [];
    for (var row = 0; row < rows; row += 1) {
      grid.push(new Array(columns).fill(false));
    }
    solids.forEach(function (item) {
      var rect = rectOf(item);
      var left = Math.max(0, Math.floor(rect.x / tile));
      var right = Math.min(columns - 1, Math.floor((rect.x + rect.width - 0.001) / tile));
      var top = Math.max(0, Math.floor(rect.y / tile));
      var bottom = Math.min(rows - 1, Math.floor((rect.y + rect.height - 0.001) / tile));
      for (var r = top; r <= bottom; r += 1) {
        for (var c = left; c <= right; c += 1) { grid[r][c] = true; }
      }
    });
    citadel.turrets.forEach(function (turret) {
      if (!turret.entity || !turret.entity.alive) { return; }
      var circle = { x: turret.x, y: turret.y, radius: turret.radius };
      var left = Math.max(0, Math.floor((turret.x - turret.radius) / tile));
      var right = Math.min(columns - 1, Math.floor((turret.x + turret.radius) / tile));
      var top = Math.max(0, Math.floor((turret.y - turret.radius) / tile));
      var bottom = Math.min(rows - 1, Math.floor((turret.y + turret.radius) / tile));
      for (var r = top; r <= bottom; r += 1) {
        for (var c = left; c <= right; c += 1) {
          if (circleIntersectsCell(circle, { x: c * tile, y: r * tile, width: tile, height: tile })) { grid[r][c] = true; }
        }
      }
    });
    citadel._blockedGrid = grid;
    citadel.worldMap.navigationRevision = (citadel.worldMap.navigationRevision || 0) + 1;
  }

  function refreshNavigationIfChanged(citadel) { refreshNavigation(citadel, false); }

  function isCellBlocked(worldMap, column, row) {
    var citadel = worldMap && worldMap.siege;
    if (!citadel) { return false; }
    if (!citadel._blockedGrid) { refreshNavigation(citadel, true); }
    return Boolean(citadel._blockedGrid[row] && citadel._blockedGrid[row][column]);
  }

  function circleCollides(worldMap, circle) {
    var citadel = worldMap && worldMap.siege;
    if (!citadel) { return false; }
    var solids = solidStructures(citadel);
    for (var index = 0; index < solids.length; index += 1) {
      if (collision().circleIntersectsRectangle(circle, rectOf(solids[index]))) { return true; }
    }
    for (var t = 0; t < citadel.turrets.length; t += 1) {
      var turret = citadel.turrets[t];
      if (!turret.entity || !turret.entity.alive) { continue; }
      if (Math.hypot(circle.x - turret.x, circle.y - turret.y) < turret.radius + (circle.radius || 0)) { return true; }
    }
    return false;
  }

  function findProjectileHit(worldMap, x1, y1, x2, y2, radius, options) {
    var citadel = worldMap && worldMap.siege;
    if (!citadel) { return null; }
    options = options || {};
    var ignored = options.ignored || [];
    var best = null;
    var bestT = Infinity;
    hitStructures(citadel).forEach(function (structure) {
      if (ignored.indexOf(structure) !== -1) { return; }
      var t = segmentRectEntry(x1, y1, x2, y2, rectOf(structure), radius || 0);
      if (t === null || t >= bestT) { return; }
      bestT = t;
      best = structure;
    });
    return best ? { structure: best, t: bestT } : null;
  }

  function segmentBlocked(worldMap, x1, y1, x2, y2, padding) {
    var citadel = worldMap && worldMap.siege;
    if (!citadel) { return false; }
    var solids = solidStructures(citadel);
    for (var index = 0; index < solids.length; index += 1) {
      if (collision().segmentIntersectsRectangle(x1, y1, x2, y2, rectOf(solids[index]), padding || 0)) { return true; }
    }
    return false;
  }

  function blastLineBlocked(citadel, blastX, blastY, target) {
    var blockers = outerBlockerRects(citadel);
    for (var index = 0; index < blockers.length; index += 1) {
      var blocker = blockers[index];
      if (blocker === target) { continue; }
      if (collision().segmentIntersectsRectangle(blastX, blastY, target.x, target.y, rectOf(blocker), 0)) { return true; }
    }
    return false;
  }

  function damageBlast(game, blastX, blastY, radius, damage, options) {
    var worldMap = game && game.worldMap;
    var citadel = worldMap && worldMap.siege;
    if (!citadel) { return 0; }
    options = options || {};
    var hits = 0;
    hitStructures(citadel).forEach(function (structure) {
      if (!structure.destructible || !structure.alive) { return; }
      if (distancePointToRect(blastX, blastY, rectOf(structure)) > radius) { return; }
      if (blastLineBlocked(citadel, blastX, blastY, structure)) { return; }
      if (damageStructure(game, structure, damage, Object.assign({}, options, { source: options.source || "blast" }))) { hits += 1; }
    });
    return hits;
  }

  function openGate(citadel, game) {
    var gate = citadel.gate;
    if (gate.state !== "closed") { return false; }
    gate.state = "opening";
    gate.stateTimer = gate.openDuration;
    gate.openedBy = "winch";
    if (game && Tank().Effects && Tank().Effects.ring) { Tank().Effects.ring(gate.x, gate.y, "#ffc46b", 26, 0.7); }
    if (game && Tank().Audio && Tank().Audio.play) { Tank().Audio.play("boostPickup"); }
    refreshNavigation(citadel, true);
    return true;
  }

  function destroyStructure(game, structure, options) {
    var worldMap = game && game.worldMap;
    var citadel = worldMap && worldMap.siege;
    if (!structure || structure._destroyHandled) { return false; }
    structure._destroyHandled = true;
    structure.alive = false;
    structure.destroyed = true;
    structure.state = "destroyed";
    if (structure === citadel.gate) {
      structure.state = "broken";
      structure.stateTimer = 0;
    } else if (structure === citadel.breach) {
      structure.state = "broken";
    } else if (structure === citadel.winch) {
      structure.state = "destroyed";
      openGate(citadel, game);
    } else if (structure === citadel.pylon) {
      structure.state = "broken";
      citadel.powered = false;
      if (!citadel.alarm.triggered) { citadel.alarm.pending = config().alarm.delay; }
      if (game && Tank().Effects && Tank().Effects.ring) { Tank().Effects.ring(structure.x, structure.y, "#69dcff", 42, 0.8); }
    } else if (structure === citadel.repairBeacon) {
      structure.state = "broken";
    } else if (structure === citadel.core) {
      structure.state = "destroyed";
      citadel.fallen = true;
      structure.destroyedTimer = 0;
      if (game && game.registerEnemyKill) { game.registerEnemyKill(structure); }
    }
    if (game && Tank().Effects && Tank().Effects.burst) {
      Tank().Effects.burst(structure.x, structure.y, structure === citadel.core ? "#ffb15c" : "#ffb05a", structure === citadel.core ? 54 : 24, structure === citadel.core ? 300 : 190);
    }
    if (game && Tank().Audio && Tank().Audio.play) { Tank().Audio.play("explode"); }
    if (citadel) { refreshNavigation(citadel, true); }
    return true;
  }

  function damageStructure(game, structure, damage, options) {
    var worldMap = game && game.worldMap;
    var citadel = worldMap && worldMap.siege;
    if (!citadel || !structure || !structure.alive || !structure.destructible) { return false; }
    options = options || {};
    var amount = Math.max(0, Number(damage) || 0);
    if (amount <= 0) { return false; }
    if (structure === citadel.core && citadel.pylon.alive) {
      structure.shieldFlash = 0.24;
      if (Tank().Effects && Tank().Effects.burst) { Tank().Effects.burst(structure.x, structure.y, "#69dcff", 10, 150); }
      return false;
    }
    structure.health = Math.max(0, structure.health - amount);
    structure.hitFlash = 0.12;
    if (Tank().Effects && Tank().Effects.burst) { Tank().Effects.burst(structure.x, structure.y, "#ffad72", 9, 130); }
    if (structure.health <= 0) {
      structure.health = 0;
      destroyStructure(game, structure, options);
    }
    return true;
  }

  function healStructure(citadel, structure, amount) {
    if (!structure || !structure.alive || structure.health >= structure.maxHealth) { return 0; }
    var before = structure.health;
    structure.health = Math.min(structure.maxHealth, structure.health + amount);
    structure.repairedFlash = 0.6;
    return structure.health - before;
  }

  function repairTick(citadel, game) {
    if (!citadel.repairBeacon.alive || citadel.fallen) { return; }
    var candidates = [];
    [citadel.gate, citadel.breach, citadel.winch, citadel.pylon, citadel.core].forEach(function (structure) {
      if (structure && structure.alive && structure.repairable && structure.health < structure.maxHealth) { candidates.push(structure); }
    });
    citadel.turrets.forEach(function (turret) {
      if (turret.entity && turret.entity.alive && turret.entity.health < turret.entity.maxHealth) { candidates.push(turret.entity); }
    });
    if (!candidates.length) { return; }
    candidates.sort(function (a, b) { return (b.maxHealth - b.health) - (a.maxHealth - a.health); });
    var healed = healStructure(citadel, candidates[0], config().repairBeacon.healAmount);
    if (healed > 0 && game && Tank().Effects && Tank().Effects.burst) {
      Tank().Effects.burst(candidates[0].x, candidates[0].y, "#8ee8b9", 8, 110);
    }
  }

  function update(citadel, game, deltaTime) {
    if (!citadel) { return; }
    var dt = Math.max(0, Number(deltaTime) || 0);
    citadel.walls.forEach(function (wall) { wall.hitFlash = Math.max(0, (wall.hitFlash || 0) - dt); });
    [citadel.gate, citadel.breach, citadel.winch, citadel.pylon, citadel.repairBeacon, citadel.core].forEach(function (structure) {
      structure.hitFlash = Math.max(0, (structure.hitFlash || 0) - dt);
      structure.repairedFlash = Math.max(0, (structure.repairedFlash || 0) - dt);
      structure.shieldFlash = Math.max(0, (structure.shieldFlash || 0) - dt);
    });
    if (citadel.gate.state === "opening") {
      citadel.gate.stateTimer = Math.max(0, citadel.gate.stateTimer - dt);
      if (citadel.gate.stateTimer <= 0) {
        citadel.gate.state = "open";
        citadel.gate.alive = false;
        citadel.gate.destroyed = true;
        refreshNavigation(citadel, true);
      }
    }
    if (!citadel.fallen && citadel.repairBeacon.alive) {
      citadel.repairTimer -= dt;
      while (citadel.repairTimer <= 0) {
        citadel.repairTimer += config().repairBeacon.interval;
        repairTick(citadel, game);
      }
    } else if (citadel.fallen) {
      citadel.repairTimer = config().repairBeacon.interval;
    }
    if (citadel.alarm.pending > 0 && !citadel.alarm.triggered) {
      citadel.alarm.pending = Math.max(0, citadel.alarm.pending - dt);
      if (citadel.alarm.pending <= 0) {
        citadel.alarm.triggered = true;
        if (game && game.spawnSiegeAlarmGuards) { game.spawnSiegeAlarmGuards(citadel); }
      }
    }
    refreshNavigationIfChanged(citadel);
  }

  function isShielded(citadel) { return Boolean(citadel && citadel.pylon && citadel.pylon.alive && citadel.core && citadel.core.alive); }
  function isFallen(citadel) { return Boolean(citadel && citadel.fallen); }

  return {
    isEnabled: isEnabled,
    create: create,
    update: update,
    rectOf: rectOf,
    solidStructures: solidStructures,
    hitStructures: hitStructures,
    refreshNavigation: refreshNavigation,
    isCellBlocked: isCellBlocked,
    circleCollides: circleCollides,
    findProjectileHit: findProjectileHit,
    segmentBlocked: segmentBlocked,
    blastLineBlocked: blastLineBlocked,
    damageBlast: damageBlast,
    damageStructure: damageStructure,
    destroyStructure: destroyStructure,
    openGate: openGate,
    isShielded: isShielded,
    isFallen: isFallen
  };
}));
