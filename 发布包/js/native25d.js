// 路线 A · 原生 2.5D · P2 主游戏试点（默认关闭，仅 ?render=native25d 显式启用）。
//
// 范围（与交接文档一致，先小后大）：
//   - 只接管「普通模式 + futureTech 主题」；
//   - 只接管 玩家默认皮肤 / 普通敌坦 / 固定炮台 / 墙体（# B I S）；
//   - 地面 / 装饰 / 非试点障碍 / 精英 / BOSS / 皮肤 / 其他模式一律回退旧路径；
//   - 默认不启用、不下载图集；?render=native25d 才加载 assets/images/native25d/futureTech-e50。
//
// 运行期只做「选帧 + 地面锚点 + 深度排序」：图集是离线按 50° 仰角烘焙好的 32 向精灵，
// 这里不乘 scale(1,k)、不 billboard、不逐资产 lift。深度排序仍由 game.js 原队列负责，
// 命中 / 数值 / 玩法一行不改。
(function () {
  "use strict";

  var TankGame = window.TankGame = window.TankGame || {};
  var atlas = TankGame.Native25DAtlas || null;
  var set = atlas && atlas.sets ? atlas.sets.e50 : null;
  var images = {};
  var started = false;
  var gameRef = null;
  var active = false;
  var wallCache = null;
  var badge = null;
  var lastBadgeText = "";

  var TILE = 60;
  var ELEVATION = 50;
  var K = Math.sin(ELEVATION * Math.PI / 180);
  var C = Math.cos(ELEVATION * Math.PI / 180);
  var DRAW_SCALE = 12.86 / 22;
  var WALL_HEIGHT = { "#": 38, "B": 27, "I": 56, "S": 10 };
  var WALL_ART_HEIGHT = 38;

  function readParam(name) {
    try {
      var params = new URLSearchParams(window.location.search || "");
      return params.get(name);
    } catch (error) {
      return null;
    }
  }
  var renderMode = readParam("render") === "native25d" ? "native25d" : "classic";
  var enabledByUrl = renderMode === "native25d";
  var demoMode = readParam("nativeDemo") === "1";

  function ensureLoaded() {
    if (started || !set) return;
    started = true;
    Object.keys(set.atlases).forEach(function (name) {
      var info = set.atlases[name];
      var image = new Image();
      image.decoding = "async";
      image.src = info.file;
      images[name] = image;
    });
  }

  function ready(name) {
    var image = images[name];
    return Boolean(image && image.complete && image.naturalWidth > 0);
  }

  function updateBadge() {
    if (!badge) return;
    var text;
    if (!active) text = "旧路径（试点暂停）· 按 N 切回原生2.5D";
    else if (gameRef && gameRef.selectedMode !== "normal") text = "原生2.5D 试点仅普通模式 · 当前旧路径";
    else if (TankGame.View && Math.abs((TankGame.View.pitchDeg || 0) - 40) > 0.6) text = "视角已切走 · 原生2.5D 暂停（回 40° 恢复）";
    else text = "路线A 原生2.5D 试点 · 普通模式 · 仰角50°" + (demoMode ? " · 演练模式（注入炮台/机关）" : "") + " · 按 N 切旧路径";
    if (text !== lastBadgeText) { badge.textContent = text; lastBadgeText = text; }
  }

  function isEnabled() {
    var ok = Boolean(active && set && gameRef);
    if (ok) {
      if (gameRef.selectedMode !== "normal") ok = false;
      else if (gameRef.activeEnvironmentId !== "futureTech") ok = false;
      else if (gameRef.cinematic || gameRef.state === (TankGame.Config && TankGame.Config.states && TankGame.Config.states.CINEMATIC)) ok = false;
      // 试点相机固定仰角 50°（pitch 40°）；玩家切到 2D / 24° / 30° / 48° 时回退旧路径，避免投影错配。
      else if (TankGame.View && Math.abs((TankGame.View.pitchDeg || 0) - 40) > 0.6) ok = false;
    }
    updateBadge();
    return ok;
  }

  function setActive(value) {
    active = Boolean(value);
    updateBadge();
  }

  function toggle() {
    active = !active;
    updateBadge();
  }

  // 旧墙体渲染器默认把南立面按完整屏幕高度 h 画（billboard 式）；原生试点按 h*cos(e) 画，
  // 顶面仍随地面压 k。墙体仍由 Battlefield 的预渲染缓存出图，这里只改立面高度。
  function wallFacadeScale() {
    return isEnabled() ? C : 1;
  }

  function frameIndex(angle, directions) {
    var step = Math.PI * 2 / directions;
    var index = Math.round((angle || 0) / step) % directions;
    if (index < 0) index += directions;
    return index;
  }

  // 当前 context 把世界坐标映射到设备像素；这里换算成 CSS 屏幕坐标，
  // 再切到只含 renderScale 的屏幕空间画图集（保留 shake 位移，不再对精灵压扁）。
  function screenSpace(context, worldX, worldY) {
    if (!context.getTransform) return null;
    var matrix = context.getTransform();
    var renderScale = (TankGame.Quality && TankGame.Quality.renderScale) || 1;
    return {
      sx: (matrix.a * worldX + matrix.c * worldY + matrix.e) / renderScale,
      sy: (matrix.b * worldX + matrix.d * worldY + matrix.f) / renderScale,
      renderScale: renderScale
    };
  }

  function drawAtlas(context, name, index, sx, sy, scale) {
    if (!ready(name)) return false;
    var info = set.atlases[name];
    var image = images[name];
    var fx = (index % info.cols) * info.frameW;
    var fy = Math.floor(index / info.cols) * info.frameH;
    context.drawImage(image, fx, fy, info.frameW, info.frameH,
      sx - info.anchorX * scale, sy - info.anchorY * scale,
      info.frameW * scale, info.frameH * scale);
    return true;
  }

  function drawHealthBar(context, sx, sy, health, maxHealth, color) {
    context.fillStyle = "rgba(20,18,14,0.86)";
    context.fillRect(sx - 33, sy, 66, 6);
    context.fillStyle = color;
    context.fillRect(sx - 32, sy + 1, 64 * Math.max(0, Math.min(1, health / (maxHealth || 1))), 4);
  }

  function drawTank(context, tank) {
    if (!isEnabled() || !tank) return false;
    if (tank.wreck || tank.isSuicideCar || tank.isEngineer || tank.isDrone || tank.isShadow) return false;
    var scale = (tank.visualScale || 1) * DRAW_SCALE;
    var pos = screenSpace(context, tank.x, tank.y);
    if (!pos) return false;

    var filter = null;
    if (tank.hitFlash > 0) filter = "brightness(1.75) saturate(0.45)";
    else if (tank.burning) filter = "brightness(1.2) saturate(3.4) hue-rotate(-18deg)";

    if (tank.isTurret) {
      if (tank.team !== "enemy") return false;
      if (!ready("turret-base") || !ready("turret-gun")) return false;
      context.save();
      context.setTransform(pos.renderScale, 0, 0, pos.renderScale, 0, 0);
      if (filter) context.filter = filter;
      drawAtlas(context, "turret-base", 0, pos.sx, pos.sy, scale);
      drawAtlas(context, "turret-gun", frameIndex(tank.turretAngle, 32), pos.sx, pos.sy, scale);
      context.filter = "none";
      drawHealthBar(context, pos.sx, pos.sy - 58 * (tank.visualScale || 1), tank.health, tank.maxHealth, "#d3a448");
      context.restore();
      return true;
    }

    var prefix;
    if (tank.team === "player") {
      if (tank.skin && tank.skin !== "default") return false;
      prefix = "player";
    } else if (tank.team === "enemy") {
      if (tank.isElite || tank.isBoss || tank.isBossClone) return false;
      prefix = "enemy";
    } else {
      return false;
    }
    if (!ready(prefix + "-hull") || !ready(prefix + "-turret")) return false;

    context.save();
    context.setTransform(pos.renderScale, 0, 0, pos.renderScale, 0, 0);
    if (filter) context.filter = filter;
    drawAtlas(context, prefix + "-hull", frameIndex(tank.bodyAngle, 32), pos.sx, pos.sy, scale);
    drawAtlas(context, prefix + "-turret", frameIndex(tank.turretAngle, 32), pos.sx, pos.sy, scale);
    context.filter = "none";
    // 保留旧路径的朝向弧（屏幕空间 UI，不压扁）：玩家青、普通敌坦黄。
    var arcColor = tank.team === "player" ? "#58f3ff" : (tank.isBoss ? "#ffd700" : (tank.isElite ? "#ff4b3e" : "#ffd75f"));
    context.save();
    context.translate(pos.sx, pos.sy);
    context.rotate(tank.bodyAngle || 0);
    context.strokeStyle = arcColor;
    context.lineWidth = 5;
    context.lineCap = "round";
    context.shadowColor = arcColor;
    context.shadowBlur = 12;
    context.beginPath();
    context.arc(0, 0, 32, -0.72, 0.72);
    context.stroke();
    context.restore();
    if (tank.team === "enemy") drawHealthBar(context, pos.sx, pos.sy - 50 * (tank.visualScale || 1), tank.health, tank.maxHealth, "#d3a448");
    context.restore();
    return true;
  }

  // 墙体：最终相机角度预渲染的「顶面 + 南立面」精灵；不按 k 反向拉伸立面。
  function wallSprite() {
    if (wallCache) return wallCache;
    var s = 2;
    var w = TILE * s;
    var topH = Math.round(TILE * K * s);
    var frontH = Math.round(WALL_ART_HEIGHT * C * s);
    var sprite = document.createElement("canvas");
    sprite.width = w;
    sprite.height = topH + frontH;
    var g = sprite.getContext("2d");
    var tg = g.createLinearGradient(0, 0, 0, topH);
    tg.addColorStop(0, "#2b505b"); tg.addColorStop(0.55, "#1a343d"); tg.addColorStop(1, "#12262d");
    g.fillStyle = tg; g.fillRect(0, 0, w, topH);
    // 顶面内凹装甲板
    g.fillStyle = "rgba(4,12,15,0.42)";
    g.fillRect(w * 0.09, topH * 0.15, w * 0.82, topH * 0.70);
    g.strokeStyle = "rgba(120,200,205,0.35)"; g.lineWidth = 3; g.strokeRect(4, 4, w - 8, topH - 8);
    g.strokeStyle = "rgba(0,0,0,0.45)"; g.lineWidth = 2;
    g.strokeRect(w * 0.11, topH * 0.19, w * 0.78, topH * 0.62);
    g.beginPath(); g.moveTo(w * 0.5, topH * 0.19); g.lineTo(w * 0.5, topH * 0.81); g.stroke();
    // 通风槽
    g.fillStyle = "rgba(3,10,13,0.7)";
    for (var v = 0; v < 4; v += 1) {
      g.fillRect(w * 0.16, topH * 0.30 + v * 8, w * 0.22, 4);
      g.fillRect(w * 0.62, topH * 0.30 + v * 8, w * 0.22, 4);
    }
    // 青色能量线
    g.fillStyle = "rgba(104,236,242,0.72)";
    g.fillRect(w * 0.16, topH * 0.63, w * 0.68, 3);
    // 前缘警示条
    g.save();
    g.beginPath(); g.rect(w * 0.10, topH * 0.84, w * 0.80, topH * 0.11); g.clip();
    g.fillStyle = "#c99a37"; g.fillRect(w * 0.10, topH * 0.84, w * 0.80, topH * 0.11);
    g.fillStyle = "#1a1a16";
    for (var hs = -20; hs < w + 20; hs += 16) {
      g.beginPath();
      g.moveTo(hs, topH * 0.95); g.lineTo(hs + 10, topH * 0.84); g.lineTo(hs + 18, topH * 0.84); g.lineTo(hs + 8, topH * 0.95);
      g.closePath(); g.fill();
    }
    g.restore();
    // 铆钉
    g.fillStyle = "rgba(170,225,230,0.35)";
    [[w * 0.13, topH * 0.12], [w * 0.87, topH * 0.12], [w * 0.13, topH * 0.88], [w * 0.87, topH * 0.88]].forEach(function (p) {
      g.beginPath(); g.arc(p[0], p[1], 2.6, 0, Math.PI * 2); g.fill();
    });
    // 南立面
    var y0 = topH;
    var fg = g.createLinearGradient(0, y0, 0, y0 + frontH);
    fg.addColorStop(0, "#3a606b"); fg.addColorStop(0.18, "#254652"); fg.addColorStop(0.75, "#142a32"); fg.addColorStop(1, "#0a171c");
    g.fillStyle = fg; g.fillRect(0, y0, w, frontH);
    g.fillStyle = "rgba(104,236,242,0.85)"; g.fillRect(w * 0.06, y0 + 4, w * 0.88, 4);
    g.fillStyle = "rgba(104,236,242,0.16)"; g.fillRect(w * 0.06, y0 + 8, w * 0.88, frontH * 0.28);
    g.fillStyle = "rgba(0,0,0,0.38)";
    for (var i = 1; i < 4; i += 1) g.fillRect(Math.round(w * i / 4), y0 + 10, 2, frontH - 10);
    g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(0, y0 + frontH * 0.52, w, 3);
    // 底部警示条
    g.save();
    g.beginPath(); g.rect(0, y0 + frontH - 9, w, 9); g.clip();
    g.fillStyle = "#b8892f"; g.fillRect(0, y0 + frontH - 9, w, 9);
    g.fillStyle = "#141410";
    for (var fs = -20; fs < w + 20; fs += 14) {
      g.beginPath();
      g.moveTo(fs, y0 + frontH); g.lineTo(fs + 7, y0 + frontH - 9); g.lineTo(fs + 14, y0 + frontH - 9); g.lineTo(fs + 7, y0 + frontH);
      g.closePath(); g.fill();
    }
    g.restore();
    // 立面铆钉
    g.fillStyle = "rgba(180,230,235,0.35)";
    for (var bx = 0.12; bx < 0.9; bx += 0.19) {
      g.beginPath(); g.arc(w * bx, y0 + 15, 2.2, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = "rgba(0,0,0,0.5)"; g.fillRect(0, y0 + frontH - 3, w, 3);
    g.strokeStyle = "#081216"; g.lineWidth = 3; g.strokeRect(1, 1, w - 2, topH + frontH - 2);
    wallCache = { canvas: sprite, topH: topH / s, frontH: frontH / s, srcTopH: topH };
    return wallCache;
  }

  function drawObstacle(context, obstacle) {
    if (!isEnabled() || !obstacle) return false;
    var height = WALL_HEIGHT[obstacle.kind];
    if (!height) return false;
    var pos = screenSpace(context, obstacle.x, obstacle.y + TILE);
    if (!pos) return false;
    var sprite = wallSprite();
    var topH = TILE * K;
    var frontH = height * C;
    context.save();
    context.setTransform(pos.renderScale, 0, 0, pos.renderScale, 0, 0);
    context.drawImage(sprite.canvas, 0, 0, sprite.canvas.width, sprite.srcTopH,
      pos.sx, pos.sy - frontH - topH, TILE, topH);
    context.drawImage(sprite.canvas, 0, sprite.srcTopH, sprite.canvas.width, sprite.canvas.height - sprite.srcTopH,
      pos.sx, pos.sy - frontH, TILE, frontH);
    context.restore();
    return true;
  }

  // 高压电容箱（试点 1 机关）：按最终相机角度预渲染的顶面 + 南立面 + 线圈。
  var trapCache = null;
  function trapSprite() {
    if (trapCache) return trapCache;
    var s = 2;
    var footprint = 44;
    var bodyH = 30;
    var w = footprint * s;
    var topH = Math.round(footprint * K * s);
    var frontH = Math.round(bodyH * C * s);
    var sprite = document.createElement("canvas");
    sprite.width = w;
    sprite.height = topH + frontH;
    var g = sprite.getContext("2d");
    var y0 = topH;
    var fg = g.createLinearGradient(0, y0, 0, y0 + frontH);
    fg.addColorStop(0, "#3c5660"); fg.addColorStop(0.5, "#223a44"); fg.addColorStop(1, "#0c181d");
    g.fillStyle = fg; g.fillRect(0, y0, w, frontH);
    g.fillStyle = "rgba(255,196,86,0.85)"; g.fillRect(0, y0 + frontH * 0.5, w, 5);
    g.fillStyle = "rgba(8,16,20,0.85)";
    for (var i = 0; i < 5; i += 1) g.fillRect(w * 0.12 + i * w * 0.18, y0 + frontH * 0.36, w * 0.10, frontH * 0.30);
    var tg = g.createLinearGradient(0, 0, 0, topH);
    tg.addColorStop(0, "#3f6470"); tg.addColorStop(1, "#1b313a");
    g.fillStyle = tg; g.fillRect(0, 0, w, topH);
    g.strokeStyle = "rgba(140,220,225,0.35)"; g.lineWidth = 3; g.strokeRect(4, 4, w - 8, topH - 8);
    for (var ring = 0; ring < 4; ring += 1) {
      g.strokeStyle = ring % 2 ? "rgba(255,196,86,0.9)" : "rgba(110,236,255,0.95)";
      g.lineWidth = 4;
      g.beginPath();
      g.ellipse(w / 2, topH * 0.52 - ring * 7, w * 0.22 - ring * 3, topH * 0.14, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = "rgba(140,246,255,0.95)";
    g.beginPath(); g.ellipse(w / 2, topH * 0.52 - 30, w * 0.08, topH * 0.05, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#081216"; g.lineWidth = 3; g.strokeRect(1, 1, w - 2, topH + frontH - 2);
    trapCache = { canvas: sprite, topH: topH / s, frontH: frontH / s };
    return trapCache;
  }

  function drawTrap(context, trap) {
    if (!isEnabled() || !trap) return false;
    if (trap.type !== "highVoltageCapacitor" || trap.alive === false || trap.broken) return false;
    var pos = screenSpace(context, trap.x, trap.y);
    if (!pos) return false;
    var sprite = trapSprite();
    context.save();
    context.setTransform(pos.renderScale, 0, 0, pos.renderScale, 0, 0);
    context.drawImage(sprite.canvas, pos.sx - 22, pos.sy - sprite.topH / 2, 44, sprite.topH + sprite.frontH);
    context.restore();
    return true;
  }

  // 可选演练模式（?render=native25d&nativeDemo=1）：普通模式本身不刷固定炮台 / 机关，
  // 这里在玩家附近注入 1 座固定炮台 + 1 个高压电容箱，只用于试看全部试点资产；默认不注入。
  function injectDemo() {
    if (!demoMode || !gameRef || gameRef.selectedMode !== "normal" || !gameRef.worldMap) return;
    var player = gameRef.player;
    if (!player) return;
    var offsets = [[220, 0], [0, 220], [-220, 0], [0, -220]];
    for (var i = 0; i < offsets.length; i += 1) {
      var tx = player.x + offsets[i][0];
      var ty = player.y + offsets[i][1];
      if (TankGame.Map && TankGame.Map.circleCollides && TankGame.Map.circleCollides(gameRef.worldMap, { x: tx, y: ty, radius: 40 })) continue;
      var turret = TankGame.Entities.createTank(tx, ty, "enemy");
      turret.environmentId = "futureTech";
      turret.health = 120;
      turret.maxHealth = 120;
      turret.bulletDamage = 10;
      turret.baseDamage = 10;
      gameRef.makeFixedTurret(turret);
      turret.turretWeapon = "bullet";
      turret.bodyAngle = Math.PI / 2;
      turret.turretAngle = Math.atan2(player.y - ty, player.x - tx);
      turret.fireCooldown = 1.2;
      if (TankGame.AI && TankGame.AI.initialize) {
        TankGame.AI.initialize(turret, gameRef.enemies.length, Object.assign({}, gameRef.getEnemyMode(gameRef.getActiveLevelConfig() || {})));
      }
      gameRef.enemies.push(turret);
      break;
    }
    var trapOffsets = [[-160, 0], [0, -160], [160, 0], [0, 160]];
    for (var j = 0; j < trapOffsets.length; j += 1) {
      var px = player.x + trapOffsets[j][0];
      var py = player.y + trapOffsets[j][1];
      if (TankGame.Map && TankGame.Map.circleCollides && TankGame.Map.circleCollides(gameRef.worldMap, { x: px, y: py, radius: 30 })) continue;
      var trap = gameRef.createTrap("highVoltageCapacitor", {
        x: px, y: py, row: Math.floor(py / 60), column: Math.floor(px / 60)
      }, Math.random);
      if (trap) {
        trap.alive = true;
        gameRef.traps.push(trap);
      }
      break;
    }
  }

  function attach(game) {
    if (!enabledByUrl || !game) return;
    gameRef = game;
    active = true;
    // 普通模式默认没有环境；试点强制 futureTech 主题 + 与 e50 图集一致的 40° pitch（k=0.766）。
    if (!game.environmentOverride) game.environmentOverride = "futureTech";
    if (TankGame.View && TankGame.View.setPitch) TankGame.View.setPitch(40, false);
    // 普通模式的地面默认是废土 / 学院主题；试点在 resetWorld 之后把它切到 futureTech 无尽主题，
    // 否则蓝钢墙会落在棕色废土上。只改地面绘制主题，不改地图格子 / 障碍 / 数值。
    if (!game.__native25dPatched && game.resetWorld) {
      game.__native25dPatched = true;
      var originalResetWorld = game.resetWorld;
      game.resetWorld = function (preserveRun) {
        var result = originalResetWorld.call(this, preserveRun);
        if (this.selectedMode === "normal" && this.worldMap) {
          this.worldMap.environmentId = "futureTech";
          this.worldMap.terrainStyle = "endless-futureTech";
          this.worldMap.isEndlessLayout = true;
          if (TankGame.Map && TankGame.Map.endlessThemes) {
            this.worldMap.endlessTheme = TankGame.Map.endlessThemes.futureTech;
          }
        }
        injectDemo();
        return result;
      };
    }
    ensureLoaded();
    if (!badge && document.body) {
      badge = document.createElement("div");
      badge.id = "native25dBadge";
      badge.textContent = "路线A 原生2.5D 试点 · 普通模式 · 仰角50° · ?render=native25d";
      badge.style.cssText = "position:fixed;left:50%;top:6px;transform:translateX(-50%);z-index:9998;pointer-events:none;" +
        "font:12px/1.4 'Microsoft YaHei',sans-serif;color:#ffe2b0;background:rgba(60,32,10,.84);" +
        "border:1px solid rgba(255,196,86,.5);border-radius:4px;padding:2px 10px;";
      document.body.appendChild(badge);
    }
    window.addEventListener("keydown", function (event) {
      if (!enabledByUrl) return;
      var target = event.target;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      if (event.code === "KeyN" || (event.key && event.key.toLowerCase() === "n")) toggle();
    });
    updateBadge();
  }

  TankGame.Native25D = {
    mode: renderMode,
    attach: attach,
    isEnabled: isEnabled,
    setActive: setActive,
    toggle: toggle,
    wallFacadeScale: wallFacadeScale,
    drawTank: drawTank,
    drawObstacle: drawObstacle,
    drawTrap: drawTrap,
    info: function () {
      return {
        mode: renderMode,
        enabled: isEnabled(),
        elevation: ELEVATION,
        k: Number(K.toFixed(4)),
        atlas: Boolean(set),
        loaded: Object.keys(images).map(function (name) {
          var image = images[name];
          return { name: name, ready: Boolean(image && image.complete && image.naturalWidth > 0) };
        })
      };
    }
  };
}());
