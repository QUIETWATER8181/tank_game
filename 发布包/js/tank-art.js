// 《钢铁征途》2D 无尽重装 · 坦克材质精修层（2026-12-25）
//
// 不改原版 assets/images/tanks/ 的任何文件；在首次绘制时把原贴图预渲染成一张
// 「有厚度、有受光、有磨损」的增强贴图，之后每帧仍只是一次 drawImage：
//   · 西北受光 / 东南压暗的轮廓倒角（由贴图 alpha 剪影生成，不依赖固定轮廓）；
//   · 金属斜向反光、履带带区积尘、细碎划痕 / 锈点 / 油渍 / 环境浮尘；
//   · 六环境专属的尘土 / 苔 / 酸渍 / 盐霜 / 冰屑，以及玩家 / 精英 / BOSS 的不同材质。
//
// 规则、碰撞、AI 与数值一律不碰；只替换 drawSpriteLayer 的贴图来源。
(function () {
  "use strict";

  var TankGame = window.TankGame = window.TankGame || {};
  var T = TankGame.TankArt = TankGame.TankArt || {};
  var cache = Object.create(null);
  var cacheOrder = [];
  var CACHE_LIMIT = 24;
  var SIZE = 512;

  function makeCanvas(width, height) {
    var canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  function hashString(text) {
    var value = 2166136261;
    text = String(text || "");
    for (var i = 0; i < text.length; i += 1) {
      value ^= text.charCodeAt(i);
      value = Math.imul(value, 16777619);
    }
    return value >>> 0;
  }

  function rng(seed) {
    var value = seed >>> 0;
    return function () {
      value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
      return value / 4294967296;
    };
  }

  function silhouette(image, color) {
    var canvas = makeCanvas(SIZE, SIZE);
    var g = canvas.getContext("2d");
    if (!g) { return null; }
    g.drawImage(image, 0, 0, SIZE, SIZE);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = color;
    g.fillRect(0, 0, SIZE, SIZE);
    return canvas;
  }

  function patinaFor(tank) {
    var env = tank && tank.environmentId;
    var team = tank && tank.team;
    var style = tank && tank.skin;
    if (env === "futureTech") {
      return { dirt: "rgba(32,74,84,0.20)", grime: "rgba(4,18,24,0.30)", dust: "rgba(123,224,236,0.22)", rim: "rgba(214,250,255,0.40)", sheen: "rgba(159,239,250,0.11)" };
    }
    if (env === "ancientRuins") {
      return { dirt: "rgba(188,152,96,0.27)", grime: "rgba(58,40,22,0.28)", dust: "rgba(238,206,146,0.30)", rim: "rgba(255,232,178,0.38)", sheen: "rgba(255,220,152,0.10)" };
    }
    if (env === "darkTunnel") {
      return { dirt: "rgba(31,58,48,0.30)", grime: "rgba(3,12,12,0.34)", dust: "rgba(137,187,153,0.22)", rim: "rgba(173,223,213,0.34)", sheen: "rgba(154,225,211,0.07)" };
    }
    if (env === "forbiddenLab") {
      return { dirt: "rgba(114,153,70,0.22)", grime: "rgba(8,20,8,0.28)", dust: "rgba(181,241,116,0.26)", rim: "rgba(219,249,177,0.36)", sheen: "rgba(198,152,238,0.08)" };
    }
    if (env === "cloudOcean") {
      return { dirt: "rgba(194,224,232,0.20)", grime: "rgba(8,30,42,0.24)", dust: "rgba(240,225,169,0.28)", rim: "rgba(235,249,250,0.42)", sheen: "rgba(197,236,244,0.10)" };
    }
    if (env === "frostOutpost") {
      return { dirt: "rgba(219,241,249,0.29)", grime: "rgba(9,30,44,0.25)", dust: "rgba(238,251,255,0.36)", rim: "rgba(235,252,255,0.48)", sheen: "rgba(188,232,248,0.11)" };
    }
    if (team === "player") {
      if (style === "lavaCore") {
        return { dirt: "rgba(77,35,18,0.24)", grime: "rgba(24,8,5,0.32)", dust: "rgba(255,170,83,0.32)", rim: "rgba(255,224,160,0.40)", sheen: "rgba(255,151,64,0.12)" };
      }
      if (style === "futureTech") {
        return { dirt: "rgba(26,66,89,0.20)", grime: "rgba(4,14,25,0.28)", dust: "rgba(121,227,255,0.30)", rim: "rgba(192,245,255,0.42)", sheen: "rgba(125,218,255,0.11)" };
      }
      if (style === "silverTank") {
        return { dirt: "rgba(72,81,82,0.20)", grime: "rgba(8,14,15,0.28)", dust: "rgba(226,236,232,0.26)", rim: "rgba(246,252,245,0.42)", sheen: "rgba(224,238,232,0.12)" };
      }
      return { dirt: "rgba(87,72,47,0.22)", grime: "rgba(22,20,15,0.28)", dust: "rgba(226,205,154,0.25)", rim: "rgba(255,242,205,0.38)", sheen: "rgba(255,239,196,0.10)" };
    }
    if (team === "enemy") {
      return { dirt: "rgba(98,58,36,0.22)", grime: "rgba(20,14,11,0.30)", dust: "rgba(210,178,126,0.24)", rim: "rgba(255,220,170,0.32)", sheen: "rgba(255,204,147,0.08)" };
    }
    return { dirt: "rgba(82,72,54,0.20)", grime: "rgba(15,18,17,0.28)", dust: "rgba(222,208,170,0.24)", rim: "rgba(255,242,210,0.34)", sheen: "rgba(255,232,185,0.08)" };
  }

  function buildEnhanced(image, tank) {
    var canvas = makeCanvas(SIZE, SIZE);
    var g = canvas.getContext("2d");
    if (!g) { return image; }
    var patina = patinaFor(tank);
    var src = image.src || ("sprite-" + (image.naturalWidth || 0));
    var random = rng(hashString(src + "|" + (tank && tank.environmentId || "") + "|" + (tank && tank.skin || "")));
    g.drawImage(image, 0, 0, SIZE, SIZE);

    // 1) 由 alpha 剪影生成倒角：暖光落在西北边，深色落在东南边。
    var dark = silhouette(image, "rgb(5,9,10)");
    var light = silhouette(image, "rgb(255,244,218)");
    g.save();
    g.globalCompositeOperation = "source-atop";
    if (dark) { g.globalAlpha = 0.30; g.drawImage(dark, -2.2, -2.2); }
    if (light) { g.globalAlpha = 0.24; g.drawImage(light, 1.7, 1.7); }
    // 第二层更细的倒角，避免轮廓只有粗描边感。
    if (dark) { g.globalAlpha = 0.16; g.drawImage(dark, -4.2, -4.2); }
    if (light) { g.globalAlpha = 0.12; g.drawImage(light, 3.8, 3.8); }
    g.globalAlpha = 1;

    // 2) 大块金属受光：斜向柔光带 + 底部环境反光。
    var sheen = g.createLinearGradient(52, 40, 462, 486);
    sheen.addColorStop(0, "rgba(255,247,222,0.10)");
    sheen.addColorStop(0.28, patina.sheen);
    sheen.addColorStop(0.52, "rgba(255,255,255,0)");
    sheen.addColorStop(0.78, "rgba(4,12,15,0.08)");
    sheen.addColorStop(1, "rgba(4,12,15,0.22)");
    g.fillStyle = sheen; g.fillRect(0, 0, SIZE, SIZE);

    // 3) 履带带区积尘：上 / 下两条带区，不假设具体车型。
    var topDirt = g.createLinearGradient(0, 58, 0, 212);
    topDirt.addColorStop(0, "rgba(0,0,0,0)"); topDirt.addColorStop(0.38, patina.dirt); topDirt.addColorStop(0.72, patina.dirt); topDirt.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = topDirt; g.fillRect(0, 58, SIZE, 154);
    var bottomDirt = g.createLinearGradient(0, 288, 0, 470);
    bottomDirt.addColorStop(0, "rgba(0,0,0,0)"); bottomDirt.addColorStop(0.34, patina.dirt); bottomDirt.addColorStop(0.7, patina.dirt); bottomDirt.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = bottomDirt; g.fillRect(0, 288, SIZE, 182);

    // 4) 细小油渍 / 泥点 / 锈斑。
    for (var stain = 0; stain < 7; stain += 1) {
      var sx = 60 + random() * 392;
      var sy = 90 + random() * 330;
      var sr = 12 + random() * 28;
      var grad = g.createRadialGradient(sx, sy, 1, sx, sy, sr);
      grad.addColorStop(0, stain % 3 === 0 ? patina.dirt : patina.grime);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad; g.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
    }

    // 5) 金属碎屑 / 锈点 / 亮屑：密度不高，但让大面积车漆不再是一整块纯色。
    for (var speck = 0; speck < 320; speck += 1) {
      var x = 28 + random() * 456;
      var y = 60 + random() * 392;
      var bright = random() > 0.72;
      g.fillStyle = bright ? patina.dust : (random() > 0.46 ? patina.grime : patina.dirt);
      g.globalAlpha = 0.10 + random() * 0.22;
      var size = 0.7 + random() * (bright ? 2.2 : 2.8);
      g.fillRect(x, y, size * (0.8 + random()), size * (0.55 + random() * 0.7));
    }
    g.globalAlpha = 1;

    // 6) 划痕与履带磨痕：长划痕在车体上，短横纹集中在上 / 下履带带区。
    g.lineCap = "round";
    for (var scratch = 0; scratch < 34; scratch += 1) {
      var lx = 52 + random() * 408;
      var ly = 80 + random() * 350;
      var length = 6 + random() * 28;
      var angle = -0.35 + random() * 0.7;
      g.strokeStyle = scratch % 3 === 0 ? patina.rim : patina.grime;
      g.globalAlpha = scratch % 3 === 0 ? 0.16 : 0.22;
      g.lineWidth = 0.7 + random() * 1.2;
      g.beginPath(); g.moveTo(lx, ly); g.lineTo(lx + Math.cos(angle) * length, ly + Math.sin(angle) * length); g.stroke();
    }
    g.globalAlpha = 1;
    for (var tread = 0; tread < 42; tread += 1) {
      var tx = 56 + random() * 400;
      var band = random() > 0.5 ? 112 + random() * 84 : 334 + random() * 86;
      g.strokeStyle = tread % 4 === 0 ? patina.dust : patina.grime;
      g.globalAlpha = 0.16 + random() * 0.14;
      g.lineWidth = 0.8 + random() * 1.3;
      g.beginPath(); g.moveTo(tx, band); g.lineTo(tx + 5 + random() * 16, band + (random() - 0.5) * 2.5); g.stroke();
    }
    g.globalAlpha = 1;

    // 7) 金属细高光：几条短而亮的斜线，像漆面边缘的反光，不是发光特效。
    for (var glint = 0; glint < 10; glint += 1) {
      var gx = 70 + random() * 360;
      var gy = 90 + random() * 300;
      g.strokeStyle = patina.rim;
      g.globalAlpha = 0.10 + random() * 0.14;
      g.lineWidth = 0.9 + random() * 1.1;
      g.beginPath(); g.moveTo(gx, gy); g.lineTo(gx + 12 + random() * 20, gy - 3 - random() * 6); g.stroke();
    }
    g.restore();
    return canvas;
  }

  T.getEnhancedSprite = function (image, tank, shadow) {
    if (!image || shadow) { return image; }
    if (typeof image.complete !== "undefined" && (!image.complete || !(image.naturalWidth > 0))) { return image; }
    if (!image.src || typeof document === "undefined" || !document.createElement) { return image; }
    var key = image.src + "|" + (tank && tank.environmentId || "") + "|" + (tank && tank.team || "") + "|" + (tank && tank.skin || "");
    if (cache[key]) { return cache[key]; }
    var enhanced = image;
    try { enhanced = buildEnhanced(image, tank); }
    catch (error) { T.lastError = String(error && error.message || error); }
    cache[key] = enhanced;
    cacheOrder.push(key);
    while (cacheOrder.length > CACHE_LIMIT) {
      var old = cacheOrder.shift();
      if (old && old !== key) { delete cache[old]; }
    }
    return enhanced;
  };

  T.patinaFor = patinaFor;
  T.cacheSize = function () { return cacheOrder.length; };
  T.resetCache = function () {
    cache = Object.create(null);
    cacheOrder.length = 0;
    T.lastError = null;
  };
})(window);
