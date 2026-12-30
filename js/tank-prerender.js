// 2.5D 预渲染 3/4 视角坦克 / 炮台（P1 试点）。
//
// 路线：用 js/three/tank-model.mjs 的 3D 模型在构建期按固定相机角度出 32 向图集
// （tools/prerender-tank/build.js），运行时只做「选帧 + 平移」，不再对俯视贴图做
// 全局 scale(1,k) 压扁，也不再反向拉成立牌。
//
// 2026-12-30 用户反馈：预渲染换掉了原来的手绘坦克画风，不接受。
// 因此**默认永远走原版绘制**（原画风）；预渲染只保留为显式实验开关：
//   ?render=prerender 才启用新渲染（仍需相机角度匹配、图集已加载、对象在试点范围内）
//   不带参数 / ?render=classic / ?render=auto 一律走旧渲染。
// 默认走旧渲染时不会下载图集（preload 也直接返回）。
//
// 每个俯仰档位（24° / 30° / 48°）各有一套按同一相机角度出的图集：地面 k = cos(pitch)
// 与精灵的相机仰角 sin(elevation) 严格相等，所以不会出现「地面压 0.67、坦克按 0.87 画」。
//
// 试点范围（与交接文档一致）：只接管未来科技环境；玩家默认 / 红黄蓝绿涂装、
// 普通敌坦（非精英 / BOSS / 虚影）、固定炮台。其余继续走旧渲染。
(function () {
  "use strict";

  var TankGame = window.TankGame = window.TankGame || {};
  var atlas = TankGame.TankPrerenderAtlas || null;
  var sets = atlas && atlas.sets ? atlas.sets : {};
  var setKeys = Object.keys(sets);
  var entries = {};   // "setKey/name" -> { image, ready }
  var startedSets = {};

  function readRenderMode() {
    try {
      var params = new URLSearchParams(window.location.search || "");
      var value = params.get("render");
      if (value === "prerender") { return "prerender"; }
    } catch (error) { /* 老浏览器没有 URLSearchParams */ }
    return "classic";
  }
  var renderMode = readRenderMode();

  function setKeyFor(view) {
    if (!view || !view.isPitched()) { return null; }
    for (var i = 0; i < setKeys.length; i += 1) {
      var set = sets[setKeys[i]];
      if (set && set.camera && Math.abs(view.pitchDeg - set.camera.pitchDeg) <= 0.6) { return setKeys[i]; }
    }
    return null;
  }

  function ensureLoaded(setKey) {
    if (startedSets[setKey]) { return; }
    var set = sets[setKey];
    if (!set || !set.atlases) { return; }
    startedSets[setKey] = true;
    Object.keys(set.atlases).forEach(function (name) {
      var info = set.atlases[name];
      var image = new Image();
      image.decoding = "async";
      var key = setKey + "/" + name;
      var entry = { image: image, ready: false };
      image.onload = function () { entry.ready = true; };
      image.src = info.file;
      entries[key] = entry;
    });
  }

  function ready(setKey, name) {
    ensureLoaded(setKey);
    var entry = entries[setKey + "/" + name];
    return Boolean(entry && entry.ready);
  }

  function supportedSkin(tank) {
    var skin = tank.skin || "default";
    return skin === "default" || skin === "red" || skin === "yellow" || skin === "blue" || skin === "green";
  }

  function isEnabled(tank, view) {
    if (!atlas || !tank || renderMode === "classic") { return false; }
    if (tank.wreck || tank.isSuicideCar || tank.isEngineer || tank.isDrone) { return false; }
    var v = view || TankGame.View;
    var setKey = setKeyFor(v);
    if (!setKey) { return false; }
    var env = tank.environmentId || null;
    if (env !== "futureTech") { return false; }
    if (tank.isTurret) {
      return ready(setKey, "turret-base") && ready(setKey, "turret-gun");
    }
    if (tank.team === "enemy") {
      if (tank.isElite || tank.isBoss || tank.isBossClone || tank.isShadow) { return false; }
      return ready(setKey, "enemy-hull") && ready(setKey, "enemy-turret");
    }
    if (tank.team === "player") {
      if (!supportedSkin(tank)) { return false; }
      return ready(setKey, "player-hull") && ready(setKey, "player-turret");
    }
    return false;
  }

  function frameIndex(angle, directions) {
    var step = Math.PI * 2 / directions;
    var index = Math.round((angle || 0) / step) % directions;
    if (index < 0) { index += directions; }
    return index;
  }

  function tankFilter(tank) {
    if (tank.hitFlash > 0) { return tank.isTurret ? "brightness(1.7) saturate(0.45)" : "brightness(1.75) saturate(0.45)"; }
    if (tank.burning) { return tank.isTurret ? "brightness(1.22) saturate(2.8) hue-rotate(-16deg)" : "brightness(1.2) saturate(3.4) hue-rotate(-18deg)"; }
    // 固定炮台与 battlefield.js 的 hardwareFilter 同口径：未来科技炮台本身就是冷钢 / 青光配色，
    // 不套坦克那套 170° 色相旋转（否则钢蓝会变粉紫）。
    if (tank.isTurret) {
      return tank.environmentId === "futureTech" ? "saturate(1.06) brightness(1.04)" : "none";
    }
    if (tank.team === "player" && tank.skin && tank.skin !== "default" && tank.skin !== "futureTech" && tank.skin !== "silverTank" && tank.skin !== "lavaCore") {
      return tank.skin === "red" ? "hue-rotate(320deg) saturate(1.8)" :
        (tank.skin === "yellow" ? "hue-rotate(28deg) saturate(1.9) brightness(1.12)" :
          (tank.skin === "blue" ? "hue-rotate(175deg) saturate(1.7) brightness(0.96)" : "hue-rotate(72deg) saturate(1.35) brightness(0.9)"));
    }
    if (tank.team === "enemy" && tank.environmentId) {
      return {
        futureTech: "hue-rotate(170deg) saturate(1.45) brightness(1.12)",
        ancientRuins: "sepia(0.55) saturate(1.25) hue-rotate(-16deg) brightness(1.05)",
        darkTunnel: "brightness(0.68) saturate(0.8) hue-rotate(38deg)",
        forbiddenLab: "hue-rotate(68deg) saturate(1.45) brightness(0.96)",
        cloudOcean: "hue-rotate(182deg) saturate(0.85) brightness(1.22)",
        frostOutpost: "hue-rotate(164deg) saturate(0.58) brightness(1.38)"
      }[tank.environmentId] || "none";
    }
    return "none";
  }

  // 在「已经过全局 scale(1,k)」的上下文里，把图集帧按屏幕像素直立画在 (x, groundY) 地面锚点上。
  function drawLayer(context, setKey, name, index, x, groundY, scale, filter) {
    if (!ready(setKey, name)) { return false; }
    var set = sets[setKey];
    var info = set.atlases[name];
    var entry = entries[setKey + "/" + name];
    var view = TankGame.View;
    var k = view && view.k > 0 ? view.k : 1;
    context.save();
    context.translate(x, groundY);
    // 抵消全局压扁：图集本身已经是最终相机角度，运行时不再拉伸
    context.scale(1, 1 / k);
    if (filter && filter !== "none") { context.filter = filter; }
    context.imageSmoothingEnabled = true;
    var sx = (index % info.cols) * info.frameW;
    var sy = Math.floor(index / info.cols) * info.frameH;
    context.drawImage(entry.image, sx, sy, info.frameW, info.frameH,
      -info.anchorX * scale, -info.anchorY * scale, info.frameW * scale, info.frameH * scale);
    context.restore();
    return true;
  }

  function drawTank(context, tank) {
    if (!isEnabled(tank)) { return false; }
    var setKey = setKeyFor(TankGame.View);
    var set = sets[setKey];
    var scale = tank.visualScale || 1;
    var directions = set.options.directions;
    var filter = tankFilter(tank);
    var alpha = tank.stealthed ? 0.18 : (tank.ghost ? 0.28 : 1);
    var previousAlpha = context.globalAlpha;
    context.globalAlpha = previousAlpha * alpha;
    var prefix = tank.team === "player" ? "player" : "enemy";
    var hullDrawn = drawLayer(context, setKey, prefix + "-hull", frameIndex(tank.bodyAngle, directions), tank.x, tank.y, scale, filter);
    var turretDrawn = drawLayer(context, setKey, prefix + "-turret", frameIndex(tank.turretAngle, directions), tank.x, tank.y, scale, filter);
    context.globalAlpha = previousAlpha;
    return hullDrawn && turretDrawn;
  }

  function drawTurret(context, tank) {
    if (!isEnabled(tank)) { return false; }
    var setKey = setKeyFor(TankGame.View);
    var set = sets[setKey];
    var scale = tank.visualScale || 1;
    var directions = set.options.directions;
    var filter = tankFilter(tank);
    var alpha = tank.ghost ? 0.28 : 1;
    var previousAlpha = context.globalAlpha;
    context.globalAlpha = previousAlpha * alpha;
    var baseDrawn = drawLayer(context, setKey, "turret-base", 0, tank.x, tank.y, scale, filter);
    var gunDrawn = drawLayer(context, setKey, "turret-gun", frameIndex(tank.turretAngle, directions), tank.x, tank.y, scale, filter);
    context.globalAlpha = previousAlpha;
    return baseDrawn && gunDrawn;
  }

  function metaFor(tank) {
    var setKey = setKeyFor(TankGame.View);
    if (!setKey || !isEnabled(tank)) { return null; }
    var set = sets[setKey];
    var key = tank.isTurret ? "turret" : (tank.team === "player" ? "player" : "enemy");
    return set.meta ? set.meta[key] : null;
  }

  function muzzleDistance(tank) {
    var meta = metaFor(tank);
    return meta ? meta.muzzleDistance * (tank.visualScale || 1) : 0;
  }

  // 深度排序锚点：新精灵的地面足迹是车体（半长 / 半宽随朝向变化），不再用旧贴图的小半深。
  function depthY(tank) {
    var meta = metaFor(tank);
    if (!meta) { return null; }
    var scale = tank.visualScale || 1;
    if (tank.isTurret) { return tank.y + meta.halfWidth * scale; }
    var angle = tank.bodyAngle || 0;
    return tank.y + (Math.abs(Math.sin(angle)) * meta.halfLength + Math.abs(Math.cos(angle)) * meta.halfWidth) * scale;
  }

  TankGame.TankPrerender = {
    mode: renderMode,
    atlas: atlas,
    isEnabled: isEnabled,
    drawTank: drawTank,
    drawTurret: drawTurret,
    muzzleDistance: muzzleDistance,
    depthY: depthY,
    frameIndex: frameIndex,
    // 提前开始下载当前档位的图集（main.js 在引擎就绪 / 切换视角时调用）：
    // 只给显式 ?render=prerender 用；默认旧渲染时不下载任何图集。
    preload: function () {
      if (renderMode === "classic") { return null; }
      var key = setKeyFor(TankGame.View);
      if (key) { ensureLoaded(key); }
      return key;
    },
    // 探针 / 文档用
    info: function () {
      return {
        mode: renderMode,
        currentSet: renderMode === "classic" ? null : setKeyFor(TankGame.View),
        sets: Object.keys(sets).map(function (key) {
          return {
            key: key,
            camera: sets[key].camera,
            meta: sets[key].meta,
            loaded: Object.keys(sets[key].atlases).map(function (name) {
              var entry = entries[key + "/" + name];
              return { name: name, ready: Boolean(entry && entry.ready) };
            })
          };
        })
      };
    }
  };
}());
