// 钢铁征途 · 无尽未来科技攻城城堡 2.5D 表现层（M1 / M2 / M2.5 精修）
// 只读 worldMap.siege 的规则状态；不复制数值、不调用旧 21 结构模块 painter。
//
// 2026-12-28 美术精修轮：用户反馈「好廉价的炮台、机关、城墙」。
// 本文件不再用「渐变矩形 + 霓虹描边」的白盒画法：
//   · 城墙 = 分段装甲板 + 中央能量导管 + 发射节点 + 铆钉 + 通风口 + 警示条 + 锈蚀/划痕；
//   · 结构 = 核心反应堆 / 供能塔 / 维修信标 / 绞盘 / 防爆正门 / 爆破点各自独立造型；
//   · 静态部分首次绘制时缓存为贴图，之后每帧只 drawImage + 少量动态光效。
// 规则、碰撞、血条数值、几何落点全部保持不变。

(function () {
  "use strict";
  var TankGame = window.TankGame = window.TankGame || {};
  var Art = {};
  var LIFT = 32;
  var HAS_DOC = typeof document !== "undefined" && Boolean(document.createElement);
  var spriteCache = Object.create(null);

  // ---------------------------------------------------------------- 基础工具
  function now() {
    return (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
  }

  function hash(x, y, salt) {
    var value = Math.imul((x | 0) ^ 0x45D9F3B, 0x27D4EB2D);
    value = Math.imul(value ^ (y | 0), 0x165667B1);
    value = Math.imul(value ^ (salt | 0), 0x9E3779B1);
    value ^= value >>> 15;
    return (value >>> 0) / 4294967296;
  }

  function rng(seed) {
    var value = seed >>> 0;
    return function () {
      value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
      return value / 4294967296;
    };
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function rgba(hex, alpha) {
    var value = parseInt(hex.slice(1), 16);
    return "rgba(" + ((value >> 16) & 255) + "," + ((value >> 8) & 255) + "," + (value & 255) + "," + alpha + ")";
  }

  function chamferPath(g, x, y, w, h, c) {
    c = Math.max(0, Math.min(c, w / 2, h / 2));
    g.beginPath();
    g.moveTo(x + c, y);
    g.lineTo(x + w - c, y);
    g.lineTo(x + w, y + c);
    g.lineTo(x + w, y + h - c);
    g.lineTo(x + w - c, y + h);
    g.lineTo(x + c, y + h);
    g.lineTo(x, y + h - c);
    g.lineTo(x, y + c);
    g.closePath();
  }

  function roundRectPath(g, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    g.beginPath();
    g.moveTo(x + r, y);
    g.lineTo(x + w - r, y);
    g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r);
    g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r);
    g.quadraticCurveTo(x, y, x + r, y);
    g.closePath();
  }

  function octPath(g, cx, cy, rx, ry, rot) {
    g.beginPath();
    for (var i = 0; i < 8; i += 1) {
      var angle = (rot || 0) + Math.PI / 8 + i * Math.PI / 4;
      var px = cx + Math.cos(angle) * rx;
      var py = cy + Math.sin(angle) * ry;
      if (i === 0) { g.moveTo(px, py); } else { g.lineTo(px, py); }
    }
    g.closePath();
  }

  function bolt(g, x, y, r) {
    g.fillStyle = "rgba(3,10,13,0.85)";
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(205,240,245,0.34)";
    g.beginPath();
    g.arc(x - r * 0.3, y - r * 0.35, Math.max(0.6, r * 0.42), 0, Math.PI * 2);
    g.fill();
  }

  function softShadow(g, cx, cy, rx, ry, alpha) {
    g.save();
    g.translate(cx, cy);
    g.scale(1, ry / rx);
    var gr = g.createRadialGradient(0, 0, rx * 0.25, 0, 0, rx);
    gr.addColorStop(0, "rgba(0,0,0," + alpha + ")");
    gr.addColorStop(0.62, "rgba(0,0,0," + (alpha * 0.48).toFixed(3) + ")");
    gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, rx, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  function radialGlow(g, x, y, radius, hex, alpha) {
    var gr = g.createRadialGradient(x, y, 0, x, y, radius);
    gr.addColorStop(0, rgba(hex, alpha));
    gr.addColorStop(0.5, rgba(hex, alpha * 0.42));
    gr.addColorStop(1, rgba(hex, 0));
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, radius, 0, Math.PI * 2);
    g.fill();
  }

  function hazardBand(g, x, y, w, h, step, alpha, hex) {
    if (!(w > 0) || !(h > 0)) { return; }
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.fillStyle = "rgba(8,12,12,0.82)";
    g.fillRect(x, y, w, h);
    g.strokeStyle = rgba(hex || "#ffc466", alpha === undefined ? 0.55 : alpha);
    g.lineWidth = Math.max(2, h * 0.55);
    for (var sx = x - h; sx < x + w + h; sx += step || 8) {
      g.beginPath();
      g.moveTo(sx, y + h);
      g.lineTo(sx + h, y);
      g.stroke();
    }
    g.restore();
  }

  function stencil(g, text, x, y, size, color, align) {
    g.save();
    g.font = "700 " + size + "px Consolas, 'Courier New', monospace";
    g.fillStyle = color;
    g.textAlign = align || "left";
    g.textBaseline = "alphabetic";
    g.fillText(text, x, y);
    g.restore();
  }

  function speckle(g, x, y, w, h, count, seed) {
    var rnd = rng(seed);
    for (var i = 0; i < count; i += 1) {
      g.fillStyle = rnd() > 0.5 ? "rgba(210,240,245,0.10)" : "rgba(0,0,0,0.18)";
      g.fillRect(x + rnd() * w, y + rnd() * h, 0.8 + rnd() * 1.8, 0.8 + rnd() * 1.8);
    }
  }

  // ---------------------------------------------------------------- 六环境材质主题
  // 2026-12-28 夜班：M2.5 未来科技保留原样；其余五环境复用同一套几何与绘制管线，
  // 在静态贴图生成后做「主题染色 + 材质覆盖」——砂岩 / 潮石 / 搪瓷 / 天空甲板 / 冰封钢板。
  // 只影响贴图与动态光色，不改任何碰撞、血量、落点与规则。
  var THEMES = {
    futureTech: {
      id: "futureTech", tint: "#3d6570", colorAlpha: 0, lift: "#ffffff", liftAlpha: 0,
      accent: "#69e6ff", accentRgb: "105,230,255", soft: "#bff7ff", metal: "#c79a52", dark: "#07161b",
      guide: "rgba(102, 225, 247, 0.30)", axis: "rgba(255, 221, 124, 0.24)", coreRgb: "255,232,155", coreOuterRgb: "255,170,60"
    },
    ancientRuins: {
      id: "ancientRuins", tint: "#b98a52", colorAlpha: 0.72, lift: "#ffdca0", liftAlpha: 0.10,
      accent: "#ffd166", accentRgb: "255,209,102", soft: "#fff0c4", metal: "#d0a05a", dark: "#2b2014",
      guide: "rgba(255, 209, 102, 0.30)", axis: "rgba(255, 209, 102, 0.26)", coreRgb: "255,221,140", coreOuterRgb: "255,180,80"
    },
    darkTunnel: {
      id: "darkTunnel", tint: "#5a6658", colorAlpha: 0.68, lift: "#30291d", liftAlpha: 0.03,
      accent: "#ffb24d", accentRgb: "255,178,77", soft: "#ffe0a0", metal: "#b37a42", dark: "#101410",
      guide: "rgba(255, 178, 77, 0.28)", axis: "rgba(255, 178, 77, 0.24)", coreRgb: "255,176,102", coreOuterRgb: "255,120,50"
    },
    forbiddenLab: {
      id: "forbiddenLab", tint: "#a9c7b6", colorAlpha: 0.62, lift: "#e5fff0", liftAlpha: 0.32,
      accent: "#b8ffcf", accentRgb: "184,255,207", soft: "#e8fff1", metal: "#c7d6d2", dark: "#1b2722",
      guide: "rgba(184, 255, 207, 0.32)", axis: "rgba(184, 255, 207, 0.28)", coreRgb: "184,255,207", coreOuterRgb: "120,255,170"
    },
    cloudOcean: {
      id: "cloudOcean", tint: "#86bfe8", colorAlpha: 0.62, lift: "#dff4ff", liftAlpha: 0.30,
      accent: "#9fe8ff", accentRgb: "159,232,255", soft: "#ecfaff", metal: "#d6ad63", dark: "#182b38",
      guide: "rgba(159, 232, 255, 0.32)", axis: "rgba(159, 232, 255, 0.28)", coreRgb: "184,239,255", coreOuterRgb: "130,215,255"
    },
    frostOutpost: {
      id: "frostOutpost", tint: "#9bbac9", colorAlpha: 0.64, lift: "#d9f1fb", liftAlpha: 0.30,
      accent: "#9de5ff", accentRgb: "157,229,255", soft: "#e8faff", metal: "#b9d2dc", dark: "#17242b",
      guide: "rgba(157, 229, 255, 0.32)", axis: "rgba(157, 229, 255, 0.28)", coreRgb: "200,244,255", coreOuterRgb: "140,225,255"
    }
  };
  var currentThemeId = "futureTech";

  function normalizeThemeId(environmentId) {
    return environmentId && THEMES[environmentId] ? environmentId : "futureTech";
  }

  function activeTheme() {
    return THEMES[currentThemeId] || THEMES.futureTech;
  }

  function withTheme(environmentId, draw) {
    var previous = currentThemeId;
    currentThemeId = normalizeThemeId(environmentId);
    try { return draw(); } finally { currentThemeId = previous; }
  }

  function themedKey(key, themeId) {
    return normalizeThemeId(themeId) + "|" + key;
  }

  // ---------------------------------------------------------------- 主题材质工具
  function atop(g, draw) {
    g.save();
    g.globalCompositeOperation = "source-atop";
    draw();
    g.restore();
  }

  function line(g, x1, y1, x2, y2, color, width) {
    g.strokeStyle = color;
    g.lineWidth = width || 1;
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
  }

  function sunDisc(g, cx, cy, r, color, rays, alpha) {
    g.save();
    g.globalAlpha = alpha === undefined ? 0.72 : alpha;
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineWidth = Math.max(1.2, r * 0.1);
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(cx, cy, r * 0.58, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(cx, cy, r * 0.22, 0, Math.PI * 2);
    g.fill();
    for (var i = 0; i < (rays || 12); i += 1) {
      var a = i * Math.PI * 2 / (rays || 12);
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * r * 1.18, cy + Math.sin(a) * r * 1.18);
      g.lineTo(cx + Math.cos(a) * r * 1.62, cy + Math.sin(a) * r * 1.62);
      g.stroke();
    }
    g.restore();
  }

  function compassRose(g, cx, cy, r, color, alpha) {
    g.save();
    g.globalAlpha = alpha === undefined ? 0.55 : alpha;
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineWidth = Math.max(1.2, r * 0.055);
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
    g.stroke();
    for (var i = 0; i < 8; i += 1) {
      var a = i * Math.PI / 4 - Math.PI / 2;
      var len = i % 2 === 0 ? r * 1.1 : r * 0.62;
      var w = i % 2 === 0 ? r * 0.15 : r * 0.1;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
      g.lineTo(cx + Math.cos(a + Math.PI / 2) * w, cy + Math.sin(a + Math.PI / 2) * w);
      g.lineTo(cx + Math.cos(a - Math.PI / 2) * w, cy + Math.sin(a - Math.PI / 2) * w);
      g.closePath();
      g.fill();
    }
    g.fillStyle = "rgba(0,0,0,0.38)";
    g.beginPath();
    g.arc(cx, cy, r * 0.12, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  function mossPatches(g, x, y, w, h, count, seed, alpha) {
    var rnd = rng(seed);
    g.save();
    for (var i = 0; i < count; i += 1) {
      var mx = x + rnd() * w;
      var my = y + h * (0.45 + rnd() * 0.55);
      var rx = 5 + rnd() * Math.min(22, w * 0.16);
      var ry = 2.2 + rnd() * 5;
      var gr = g.createRadialGradient(mx, my, 0, mx, my, rx);
      gr.addColorStop(0, "rgba(74,104,48," + ((alpha || 0.4) * (0.6 + rnd() * 0.4)).toFixed(3) + ")");
      gr.addColorStop(0.6, "rgba(42,75,38," + ((alpha || 0.4) * 0.34).toFixed(3) + ")");
      gr.addColorStop(1, "rgba(32,58,30,0)");
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(mx, my, rx, ry, (rnd() - 0.5) * 0.4, 0, Math.PI * 2);
      g.fill();
      for (var dot = 0; dot < 3; dot += 1) {
        g.fillStyle = "rgba(120,150,62," + ((alpha || 0.4) * 0.35).toFixed(3) + ")";
        g.fillRect(mx + (rnd() - 0.5) * rx, my + (rnd() - 0.5) * ry, 1.4, 1.4);
      }
    }
    g.restore();
  }

  function crackLines(g, x, y, w, h, count, seed, color, width) {
    var rnd = rng(seed);
    g.save();
    g.strokeStyle = color;
    g.lineWidth = width || 1.2;
    for (var i = 0; i < count; i += 1) {
      var cx = x + rnd() * w;
      var cy = y + rnd() * h;
      g.beginPath();
      g.moveTo(cx, cy);
      var steps = 3 + Math.floor(rnd() * 2);
      for (var s = 0; s < steps; s += 1) {
        cx += (rnd() - 0.5) * 16;
        cy += 4 + rnd() * 9;
        g.lineTo(cx, cy);
      }
      g.stroke();
    }
    g.restore();
  }

  function bronzeBands(g, w, h, horizontal, color) {
    g.save();
    var len = horizontal ? w : h;
    var thick = horizontal ? h : w;
    for (var pos = 44; pos < len - 16; pos += 108) {
      if (horizontal) {
        g.fillStyle = "rgba(38,25,12,0.5)";
        g.fillRect(pos, 2, 12, thick - 4);
        g.fillStyle = color;
        g.globalAlpha = 0.62;
        g.fillRect(pos + 2, 3, 7, thick - 6);
        g.globalAlpha = 1;
        g.fillStyle = "rgba(255,235,180,0.36)";
        g.fillRect(pos + 2, 3, 7, 1.4);
        for (var b = 0; b < 2; b += 1) { bolt(g, pos + 5.5, 8 + b * (thick - 16), 1.5); }
      } else {
        g.fillStyle = "rgba(38,25,12,0.5)";
        g.fillRect(2, pos, thick - 4, 12);
        g.fillStyle = color;
        g.globalAlpha = 0.62;
        g.fillRect(3, pos + 2, thick - 6, 7);
        g.globalAlpha = 1;
        g.fillStyle = "rgba(255,235,180,0.36)";
        g.fillRect(3, pos + 2, thick - 6, 1.4);
        for (var b2 = 0; b2 < 2; b2 += 1) { bolt(g, 8 + b2 * (thick - 16), pos + 5.5, 1.5); }
      }
    }
    g.restore();
  }

  function snowCap(g, x, y, w, seed, thickness) {
    var rnd = rng(seed);
    g.save();
    g.fillStyle = "rgba(232,249,255,0.86)";
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + w, y);
    var steps = Math.max(4, Math.round(w / 18));
    for (var i = steps; i >= 0; i -= 1) {
      var px = x + w * i / steps;
      g.lineTo(px, y + (thickness || 6) + rnd() * 4 + Math.sin(i * 1.7) * 1.4);
    }
    g.closePath();
    g.fill();
    g.fillStyle = "rgba(255,255,255,0.48)";
    g.fillRect(x + 2, y, Math.max(0, w - 4), 1.4);
    g.restore();
  }

  function icicleRow(g, x, y, w, seed, count, color) {
    var rnd = rng(seed);
    g.save();
    g.fillStyle = color || "rgba(190,235,250,0.82)";
    for (var i = 0; i < count; i += 1) {
      var ix = x + (i + 0.5) * w / count + (rnd() - 0.5) * 4;
      var len = 5 + rnd() * 12;
      g.beginPath();
      g.moveTo(ix - 2.2, y);
      g.lineTo(ix + 2.2, y);
      g.lineTo(ix + 0.4, y + len);
      g.closePath();
      g.fill();
    }
    g.restore();
  }

  function drawBiohazardMark(g, x, y, radius, color, alpha) {
    g.save();
    g.globalAlpha = alpha === undefined ? 1 : alpha;
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineWidth = Math.max(1.2, radius * 0.14);
    g.beginPath();
    g.arc(x, y, radius, 0, Math.PI * 2);
    g.stroke();
    for (var index = 0; index < 3; index += 1) {
      var angle = -Math.PI / 2 + index * Math.PI * 2 / 3;
      var cx = x + Math.cos(angle) * radius * 0.48;
      var cy = y + Math.sin(angle) * radius * 0.48;
      g.beginPath();
      g.arc(cx, cy, radius * 0.4, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "rgba(10,16,10,0.82)";
      g.beginPath();
      g.arc(cx, cy, radius * 0.17, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = color;
    }
    g.beginPath();
    g.arc(x, y, radius * 0.16, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  // ---------------------------------------------------------------- 贴图缓存
  // 静态部分画进离屏 canvas，之后每帧一次 drawImage；无 document（Node 单测）时退回直接绘制。
  function makeSprite(key, w, h, pad, paint, decorate) {
    if (!HAS_DOC) { return null; }
    if (spriteCache[key]) { return spriteCache[key]; }
    var canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(w + pad * 2));
    canvas.height = Math.max(1, Math.ceil(h + pad * 2));
    var g = canvas.getContext ? canvas.getContext("2d") : null;
    if (!g) { return null; }
    g.translate(pad, pad);
    g.lineJoin = "round";
    g.lineCap = "round";
    paint(g, w, h);
    if (decorate) { decorate(g, w, h); }
    var spr = { canvas: canvas, pad: pad, w: w, h: h, tints: Object.create(null) };
    spriteCache[key] = spr;
    return spr;
  }

  function tintedCanvas(spr, color) {
    if (spr.tints[color]) { return spr.tints[color]; }
    var canvas = document.createElement("canvas");
    canvas.width = spr.canvas.width;
    canvas.height = spr.canvas.height;
    var g = canvas.getContext("2d");
    g.drawImage(spr.canvas, 0, 0);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = color;
    g.fillRect(0, 0, canvas.width, canvas.height);
    spr.tints[color] = canvas;
    return canvas;
  }

  // 斜俯视下把结构拆成「顶面 + 南立面」两块画：
  //   顶面是水平面，跟地面一起乘 k 压扁，并抬到 lift 屏幕像素；
  //   南立面是竖直面，抵消全局压扁后按 lift 屏幕像素完整立起来。
  // 两者在 (top + h) 处严丝合缝，结构不再整体被压扁，也不会变成直立纸片。
  function drawPitchedStructureSprite(context, spr, lift, left, top, alpha) {
    var k = TankGame.View.k;
    var topHeight = spr.pad + spr.h;
    context.save();
    context.globalAlpha = alpha === undefined ? 1 : alpha;
    // 顶面 + 顶部留白里向上伸出的塔尖 / 能量球：一起随地面压扁。
    // 底边仍落在 top + h（顶面南沿），所以顶部留白只是向上多露出一截，不改变对齐。
    context.drawImage(spr.canvas, 0, 0, spr.canvas.width, topHeight,
      left - spr.pad, top - spr.pad, spr.canvas.width, topHeight);
    // 南立面：锚在足迹南沿，billboard 抵消压扁，向上占 lift 屏幕像素。
    context.save();
    context.translate(left - spr.pad, top + spr.h + lift / k);
    context.scale(1, 1 / k);
    context.drawImage(spr.canvas, 0, spr.pad + spr.h, spr.canvas.width, lift, 0, -lift, spr.canvas.width, lift);
    context.restore();
    context.restore();
  }

  // 竖直高度在斜俯视下按「屏幕像素」计：世界坐标要上移 lift / k，屏幕才会稳定上移 lift。
  function pitchedLift(lift) {
    return (TankGame.View && TankGame.View.isPitched && TankGame.View.isPitched()) ? lift / TankGame.View.k : lift;
  }

  // 竖直光效 / 浮空球：锚在世界点，抵消压扁；地面范围环不要用它。
  function billboardAt(context, x, y, draw) {
    context.save();
    context.translate(x, y);
    if (TankGame.View && TankGame.View.billboard) { TankGame.View.billboard(context); }
    draw(context);
    context.restore();
  }

  // 画一张带 lift 的结构贴图：left/top 为「顶面」左上角。
  function renderArt(context, key, w, h, lift, pad, paint, left, top, structure) {
    var themeId = currentThemeId;
    var spr = makeSprite(themedKey(key, themeId), w, h + lift, pad, function (g) { paint(g, w, h); },
      function (g, tw, th) { applyThemeFinish(g, tw, th, key, themeId); });
    if (spr) {
      var pitched = Boolean(TankGame.View && TankGame.View.isPitched && TankGame.View.isPitched());
      if (pitched) {
        drawPitchedStructureSprite(context, spr, lift, left, top, 1);
      } else {
        context.drawImage(spr.canvas, left - spr.pad, top - spr.pad);
      }
      if (structure) {
        if (structure.hitFlash > 0) {
          var flash = tintedCanvas(spr, "#e9fbff");
          if (pitched) {
            drawPitchedStructureSprite(context, { canvas: flash, pad: spr.pad, w: spr.w, h: spr.h }, lift, left, top, 0.5);
          } else {
            context.save();
            context.globalAlpha = 0.5;
            context.drawImage(flash, left - spr.pad, top - spr.pad);
            context.restore();
          }
        }
        if (structure.repairedFlash > 0) {
          var heal = tintedCanvas(spr, "#8ee8b9");
          if (pitched) {
            drawPitchedStructureSprite(context, { canvas: heal, pad: spr.pad, w: spr.w, h: spr.h }, lift, left, top, 0.26);
          } else {
            context.save();
            context.globalAlpha = 0.26;
            context.drawImage(heal, left - spr.pad, top - spr.pad);
            context.restore();
          }
        }
      }
      return spr;
    }
    context.save();
    context.translate(left, top);
    paint(context, w, h);
    context.restore();
    return null;
  }

  // ---------------------------------------------------------------- 墙体绘制
  // 顶面：装甲板 / 中央能量导管 / 边轨 / 铆钉 / 通风口 / 警示条 / 磨损。
  // horizontal 时沿 x 展开；vertical 时沿 y 展开。
  function paintWallTop(g, w, h, horizontal, seed) {
    var len = horizontal ? w : h;
    var thick = horizontal ? h : w;

    function pt(a, c) { return horizontal ? [a, c] : [c, a]; }
    function rect(a, c, al, cl) {
      if (horizontal) { return [a, c, al, cl]; }
      return [c, a, cl, al];
    }
    function fillRect(a, c, al, cl) {
      var r = rect(a, c, al, cl);
      g.fillRect(r[0], r[1], r[2], r[3]);
    }
    function strokeLine(a1, c1, a2, c2) {
      var p1 = pt(a1, c1);
      var p2 = pt(a2, c2);
      g.beginPath();
      g.moveTo(p1[0], p1[1]);
      g.lineTo(p2[0], p2[1]);
      g.stroke();
    }

    // 横向受光：从受光侧到背光侧
    var grad = horizontal ? g.createLinearGradient(0, 0, 0, h) : g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, "#4c707b");
    grad.addColorStop(0.28, "#365963");
    grad.addColorStop(0.66, "#213d46");
    grad.addColorStop(1, "#10242b");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);

    // 拉丝 / 磨损底纹
    var rnd = rng(seed ^ 0x51ed270b);
    g.save();
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    for (var streak = 0; streak < 26; streak += 1) {
      var sa = rnd() * len;
      var sl = 18 + rnd() * 80;
      var sc = 5 + rnd() * (thick - 10);
      g.fillStyle = rnd() > 0.5 ? "rgba(220,245,250,0.045)" : "rgba(0,0,0,0.10)";
      fillRect(sa, sc, sl, 0.8 + rnd() * 1.2);
    }
    g.restore();

    var seg = horizontal ? 56 : 48;
    var count = Math.max(1, Math.round(len / seg));
    var step = len / count;

    // 分段装甲板
    for (var i = 0; i < count; i += 1) {
      var a = i * step;
      g.fillStyle = hash(seed, i, 11) > 0.5 ? "rgba(255,255,255,0.028)" : "rgba(0,0,0,0.07)";
      fillRect(a + 2, 6, step - 4, thick - 12);
      if (i > 0) {
        g.fillStyle = "rgba(2,10,13,0.85)";
        fillRect(a - 1, 0, 2, thick);
        g.fillStyle = "rgba(190,235,245,0.16)";
        fillRect(a + 1, 0, 1, thick);
      }
      // 通风口
      if (hash(seed, i, 21) > 0.52) {
        var ventA = a + step * 0.26;
        var ventW = step * 0.48;
        var ventC = hash(seed, i, 22) > 0.5 ? 8 : thick - 15.4;
        g.fillStyle = "rgba(4,12,15,0.88)";
        for (var v = 0; v < 3; v += 1) { fillRect(ventA, ventC + v * 2.6, ventW, 1.5); }
        g.fillStyle = "rgba(130,215,230,0.14)";
        fillRect(ventA, ventC - 0.8, ventW, 0.8);
      }
      // 警示条块
      if (hash(seed, i, 31) > 0.7) {
        var hc = thick - 17;
        var hr = rect(a + step * 0.28, hc, step * 0.44, 7.5);
        hazardBand(g, hr[0], hr[1], hr[2], hr[3], 7, 0.5, "#ffc466");
      }
      // 检修盖板
      if (hash(seed, i, 41) > 0.78) {
        var pr = rect(a + step * 0.31, 9.5, step * 0.38, 8);
        g.fillStyle = "rgba(8,20,24,0.62)";
        g.fillRect(pr[0], pr[1], pr[2], pr[3]);
        g.strokeStyle = "rgba(170,220,230,0.2)";
        g.lineWidth = 1;
        g.strokeRect(pr[0] + 0.5, pr[1] + 0.5, pr[2] - 1, pr[3] - 1);
      }
    }

    // 中央凹槽 + 能量导管
    var c0 = thick / 2 - 5;
    g.fillStyle = "rgba(3,10,13,0.92)";
    fillRect(0, c0, len, 10);
    g.fillStyle = "rgba(0,0,0,0.55)";
    fillRect(0, c0, len, 1.6);
    g.fillStyle = "rgba(180,230,240,0.12)";
    fillRect(0, c0 + 9, len, 1);
    g.save();
    g.shadowColor = "rgba(88,222,255,0.85)";
    g.shadowBlur = 7;
    g.fillStyle = "rgba(112,232,255,0.86)";
    fillRect(0, thick / 2 - 1.25, len, 2.5);
    g.restore();

    // 导管卡箍
    for (var clamp = 0; clamp <= count; clamp += 1) {
      var ca = clamp * step - 3;
      ca = clamp === 0 ? 0 : (clamp === count ? len - 6 : ca);
      g.fillStyle = "#1c3239";
      fillRect(ca, thick / 2 - 6, 6, 12);
      g.fillStyle = "rgba(190,235,245,0.22)";
      fillRect(ca, thick / 2 - 6, 6, 1.2);
      g.fillStyle = "rgba(2,8,10,0.8)";
      fillRect(ca + 5, thick / 2 - 6, 1.2, 12);
    }

    // 发射节点（铜座 + 青光）
    for (var node = 0; node < count; node += 2) {
      var na = node * step + step / 2;
      g.fillStyle = "#0b191e";
      fillRect(na - 5.5, thick / 2 - 5, 11, 10);
      g.fillStyle = "#a77b3f";
      fillRect(na - 4.5, thick / 2 - 4, 9, 8);
      g.fillStyle = "rgba(255,228,170,0.4)";
      fillRect(na - 4.5, thick / 2 - 4, 9, 1.3);
      g.save();
      g.shadowColor = "rgba(120,240,255,0.95)";
      g.shadowBlur = 6;
      g.fillStyle = "#d9fbff";
      fillRect(na - 1.7, thick / 2 - 1.7, 3.4, 3.4);
      g.restore();
    }

    // 两侧边轨
    var rail = 5;
    var railA = horizontal ? g.createLinearGradient(0, 0, 0, rail) : g.createLinearGradient(0, 0, rail, 0);
    railA.addColorStop(0, "rgba(200,240,250,0.34)");
    railA.addColorStop(1, "rgba(0,0,0,0.32)");
    g.fillStyle = railA;
    fillRect(0, 0, len, rail);
    var railB = horizontal ? g.createLinearGradient(0, thick - rail, 0, thick) : g.createLinearGradient(thick - rail, 0, thick, 0);
    railB.addColorStop(0, "rgba(190,235,245,0.13)");
    railB.addColorStop(1, "rgba(0,0,0,0.55)");
    g.fillStyle = railB;
    fillRect(0, thick - rail, len, rail);

    // 边轨接缝 + 铆钉
    for (var rb = 0; rb < count; rb += 1) {
      var rba = rb * step;
      g.fillStyle = "rgba(2,9,12,0.6)";
      fillRect(rba - 1, 0, 2, rail);
      fillRect(rba - 1, thick - rail, 2, rail);
    }
    for (var rivet = 0; rivet <= count * 2; rivet += 1) {
      var rxa = rivet * step / 2;
      if (rxa < 3 || rxa > len - 3) { continue; }
      var tp = pt(rxa, 2.5);
      bolt(g, tp[0], tp[1], 1.3);
      var bp = pt(rxa, thick - 2.5);
      bolt(g, bp[0], bp[1], 1.3);
    }

    // 端头封板
    g.fillStyle = "rgba(3,10,13,0.78)";
    fillRect(0, 0, 4, thick);
    fillRect(len - 4, 0, 4, thick);
    g.fillStyle = "rgba(195,238,248,0.22)";
    fillRect(4, 0, 1, thick);
    fillRect(len - 5, 0, 1, thick);

    // 划痕
    for (var scratch = 0; scratch < 9; scratch += 1) {
      var scratchA = rnd() * len;
      var scratchC = 6 + rnd() * (thick - 12);
      var scratchLen = 8 + rnd() * 26;
      var p1 = pt(scratchA, scratchC);
      var p2 = pt(scratchA + (horizontal ? scratchLen : (rnd() - 0.5) * 2),
        scratchC + (horizontal ? (rnd() - 0.5) * 2 : scratchLen));
      g.strokeStyle = "rgba(215,242,248," + (0.05 + rnd() * 0.11).toFixed(3) + ")";
      g.lineWidth = 0.8;
      g.beginPath();
      g.moveTo(p1[0], p1[1]);
      g.lineTo(p2[0], p2[1]);
      g.stroke();
    }

    // 锈蚀
    for (var rust = 0; rust < 6; rust += 1) {
      var rr = rect(rnd() * (len - 20), thick - 12 - rnd() * 5, 14 + rnd() * 24, 6 + rnd() * 4);
      var rg = g.createRadialGradient(rr[0] + rr[2] / 2, rr[1] + rr[3] / 2, 1,
        rr[0] + rr[2] / 2, rr[1] + rr[3] / 2, Math.max(rr[2], rr[3]));
      rg.addColorStop(0, "rgba(128,78,40,0.30)");
      rg.addColorStop(1, "rgba(128,78,40,0)");
      g.fillStyle = rg;
      g.fillRect(rr[0], rr[1], rr[2], rr[3]);
    }

    // 外框与受光棱线
    g.strokeStyle = "rgba(3,10,13,0.92)";
    g.lineWidth = 2;
    g.strokeRect(1, 1, w - 2, h - 2);
    g.strokeStyle = "rgba(200,240,250,0.36)";
    g.lineWidth = 1.2;
    if (horizontal) {
      g.beginPath();
      g.moveTo(3, 1.7);
      g.lineTo(w - 3, 1.7);
      g.stroke();
    } else {
      g.beginPath();
      g.moveTo(1.7, 3);
      g.lineTo(1.7, h - 3);
      g.stroke();
    }
    speckle(g, 2, 2, w - 4, h - 4, 26, seed ^ 0x1234567);
  }

  // 正面（朝南立面）：分段装甲、通风槽、警示裙边、滴水污渍。
  function paintWallFront(g, w, lift, y0, seed) {
    var grad = g.createLinearGradient(0, y0, 0, y0 + lift);
    grad.addColorStop(0, "#2c4f5a");
    grad.addColorStop(0.34, "#1c3740");
    grad.addColorStop(1, "#07161b");
    g.fillStyle = grad;
    g.fillRect(0, y0, w, lift);

    var count = Math.max(1, Math.round(w / 56));
    var step = w / count;
    var rnd = rng((seed ^ 0x5bd1e995) >>> 0);

    for (var i = 0; i < count; i += 1) {
      var x = i * step;
      if (i > 0) {
        g.fillStyle = "rgba(2,9,12,0.82)";
        g.fillRect(x - 1, y0 + 2, 2, lift - 6);
        g.fillStyle = "rgba(180,225,235,0.10)";
        g.fillRect(x + 1, y0 + 2, 1, lift - 6);
      }
      g.fillStyle = i % 2 ? "rgba(255,255,255,0.022)" : "rgba(0,0,0,0.07)";
      g.fillRect(x + 3, y0 + 4, step - 6, lift - 10);
      // 斜面受光
      g.strokeStyle = "rgba(190,235,245,0.14)";
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x + 3.5, y0 + lift - 6.5);
      g.lineTo(x + 3.5, y0 + 4.5);
      g.lineTo(x + step - 3.5, y0 + 4.5);
      g.stroke();
      g.strokeStyle = "rgba(0,0,0,0.36)";
      g.beginPath();
      g.moveTo(x + step - 3.5, y0 + 4.5);
      g.lineTo(x + step - 3.5, y0 + lift - 6.5);
      g.lineTo(x + 3.5, y0 + lift - 6.5);
      g.stroke();

      // 通风槽
      if (step > 36 && hash(seed, i, 53) > 0.42) {
        var vx = x + step * 0.28;
        var vw = step * 0.44;
        for (var v = 0; v < 3; v += 1) {
          g.fillStyle = "rgba(3,10,13,0.9)";
          g.fillRect(vx, y0 + 10 + v * 4, vw, 1.8);
          g.fillStyle = "rgba(110,210,230,0.18)";
          g.fillRect(vx, y0 + 11.6 + v * 4, vw, 0.7);
        }
      }
      if (step > 36) {
        bolt(g, x + step * 0.14, y0 + 7, 1.8);
        bolt(g, x + step * 0.86, y0 + 7, 1.8);
      }
      // 裙边警示条
      if (step > 40 && hash(seed, i, 61) > 0.52) {
        hazardBand(g, x + step * 0.24, y0 + lift - 6.5, step * 0.52, 4.5, 6, 0.5, "#ffc466");
      }
      // 状态灯
      if (i % 3 === 1) {
        g.save();
        g.shadowColor = "rgba(110,235,255,0.9)";
        g.shadowBlur = 5;
        g.fillStyle = "#bff6ff";
        g.beginPath();
        g.arc(x + step * 0.5, y0 + lift * 0.44, 1.8, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    }

    // 顶沿受光 + 底裙压暗
    g.fillStyle = "rgba(175,228,238,0.56)";
    g.fillRect(0, y0, w, 1.6);
    g.fillStyle = "rgba(0,0,0,0.5)";
    g.fillRect(0, y0 + 1.6, w, 1.2);
    g.fillStyle = "rgba(2,8,10,0.72)";
    g.fillRect(0, y0 + lift - 4, w, 4);

    // 滴水污渍
    for (var drip = 0; drip < Math.max(4, count * 2); drip += 1) {
      var dx = rnd() * w;
      var dh = 6 + rnd() * (lift - 10);
      var dg = g.createLinearGradient(0, y0 + 3, 0, y0 + 3 + dh);
      dg.addColorStop(0, "rgba(0,0,0,0.30)");
      dg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = dg;
      g.fillRect(dx, y0 + 3, 1.5 + rnd() * 2, dh);
    }
    var bg = g.createLinearGradient(0, y0 + lift - 12, 0, y0 + lift);
    bg.addColorStop(0, "rgba(0,0,0,0)");
    bg.addColorStop(1, "rgba(0,0,0,0.45)");
    g.fillStyle = bg;
    g.fillRect(0, y0 + lift - 12, w, 12);

    g.strokeStyle = "rgba(2,8,10,0.86)";
    g.lineWidth = 1.6;
    g.strokeRect(0.8, y0 + 0.8, w - 1.6, lift - 1.6);
  }

  function paintWall(g, w, h, seed) {
    var horizontal = w >= h;
    paintWallTop(g, w, h, horizontal, seed);
    paintWallFront(g, w, LIFT, h, seed);
  }

  // ---------------------------------------------------------------- 城堡结构
  // 核心：外层装甲八角台 + 青铜内甲 + 反应堆玻璃穹顶 + 环形铜箍 + 8 块楔形护板。
  function paintCore(g, w, h) {
    var lift = 44;
    softShadow(g, w * 0.53, h + 16, w * 0.64, 56, 0.5);

    // 正面
    var fg = g.createLinearGradient(0, h, 0, h + lift);
    fg.addColorStop(0, "#4a3d26");
    fg.addColorStop(0.42, "#2a2216");
    fg.addColorStop(1, "#0b0906");
    g.fillStyle = fg;
    g.fillRect(0, h, w, lift);
    for (var fx = 14; fx < w - 6; fx += 22) {
      g.fillStyle = "rgba(0,0,0,0.36)";
      g.fillRect(fx, h + 4, 2, lift - 8);
      g.fillStyle = "rgba(255,225,170,0.10)";
      g.fillRect(fx + 2, h + 4, 1, lift - 8);
    }
    g.save();
    g.shadowColor = "rgba(255,190,90,0.9)";
    g.shadowBlur = 8;
    g.fillStyle = "rgba(255,205,120,0.85)";
    for (var gv = 0; gv < 4; gv += 1) {
      g.fillRect(w * 0.35 + gv * 10, h + 10, 5, lift - 22);
    }
    g.restore();
    hazardBand(g, w * 0.16, h + lift - 8.5, w * 0.68, 5, 7, 0.5, "#ffc466");
    for (var fb = 0; fb < 6; fb += 1) { bolt(g, 10 + fb * (w - 20) / 5, h + 8, 2); }
    stencil(g, "C-01", 12, h + 22, 10, "rgba(255,228,175,0.32)");

    // 外装甲八角台
    chamferPath(g, 0, 0, w, h, 20);
    var tg = g.createLinearGradient(0, 0, w, h);
    tg.addColorStop(0, "#405963");
    tg.addColorStop(0.5, "#243a43");
    tg.addColorStop(1, "#0e1e25");
    g.fillStyle = tg;
    g.fill();
    g.strokeStyle = "rgba(2,9,12,0.9)";
    g.lineWidth = 2.4;
    g.stroke();
    g.strokeStyle = "rgba(190,235,245,0.28)";
    g.lineWidth = 1.1;
    g.beginPath();
    g.moveTo(22, 2.2);
    g.lineTo(w - 22, 2.2);
    g.stroke();
    g.beginPath();
    g.moveTo(2.2, 22);
    g.lineTo(2.2, h - 22);
    g.stroke();

    // 青铜内甲
    var inset = 9;
    chamferPath(g, inset, inset, w - inset * 2, h - inset * 2, 18);
    var bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, "#a37d40");
    bg.addColorStop(0.45, "#6e5329");
    bg.addColorStop(1, "#322611");
    g.fillStyle = bg;
    g.fill();
    g.strokeStyle = "rgba(20,12,4,0.78)";
    g.lineWidth = 2;
    g.stroke();
    g.strokeStyle = "rgba(255,230,170,0.22)";
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(inset + 18, inset + 1.5);
    g.lineTo(w - inset - 18, inset + 1.5);
    g.stroke();

    // 四角护甲舱
    [[20, 22], [w - 20, 22], [20, h - 24], [w - 20, h - 24]].forEach(function (corner, index) {
      g.save();
      g.translate(corner[0], corner[1]);
      g.rotate(index === 0 || index === 3 ? -0.35 : 0.35);
      roundRectPath(g, -14, -11, 28, 22, 4);
      var cg = g.createLinearGradient(0, -11, 0, 11);
      cg.addColorStop(0, "#5f7a82");
      cg.addColorStop(0.45, "#314c55");
      cg.addColorStop(1, "#13262d");
      g.fillStyle = cg;
      g.fill();
      g.strokeStyle = "rgba(2,9,12,0.8)";
      g.lineWidth = 1.6;
      g.stroke();
      g.fillStyle = "rgba(3,10,13,0.85)";
      for (var slot = 0; slot < 3; slot += 1) { g.fillRect(-8 + slot * 6, -4, 3, 8); }
      bolt(g, -10, -7, 1.6);
      bolt(g, 10, -7, 1.6);
      g.restore();
    });

    // 反应堆
    var cx = w / 2;
    var cy = h * 0.47;
    g.fillStyle = "#14120c";
    g.beginPath();
    g.arc(cx, cy, 57, 0, Math.PI * 2);
    g.fill();
    // 楔形护板
    for (var wedge = 0; wedge < 8; wedge += 1) {
      var a0 = wedge * Math.PI / 4 + 0.08;
      var a1 = (wedge + 1) * Math.PI / 4 - 0.08;
      g.beginPath();
      g.arc(cx, cy, 71, a0, a1);
      g.arc(cx, cy, 59, a1, a0, true);
      g.closePath();
      var wg = g.createLinearGradient(cx - 60, cy - 60, cx + 60, cy + 60);
      wg.addColorStop(0, wedge % 2 ? "#4c6870" : "#58747b");
      wg.addColorStop(1, "#1a3038");
      g.fillStyle = wg;
      g.fill();
      g.strokeStyle = "rgba(2,9,12,0.75)";
      g.lineWidth = 1.4;
      g.stroke();
      var mid = (a0 + a1) / 2;
      bolt(g, cx + Math.cos(mid) * 65, cy + Math.sin(mid) * 65, 1.8);
    }
    // 铜箍
    g.strokeStyle = "#c79a52";
    g.lineWidth = 7;
    g.beginPath();
    g.arc(cx, cy, 50, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = "rgba(255,235,180,0.45)";
    g.lineWidth = 1.6;
    g.beginPath();
    g.arc(cx, cy, 52.5, Math.PI * 1.05, Math.PI * 1.7);
    g.stroke();
    g.strokeStyle = "rgba(0,0,0,0.55)";
    g.lineWidth = 2;
    g.beginPath();
    g.arc(cx, cy, 46, 0, Math.PI * 2);
    g.stroke();
    for (var ringBolt = 0; ringBolt < 16; ringBolt += 1) {
      var ra = ringBolt * Math.PI / 8;
      bolt(g, cx + Math.cos(ra) * 50, cy + Math.sin(ra) * 50, 1.9);
    }
    // 玻璃穹顶
    var glass = g.createRadialGradient(cx - 10, cy - 12, 3, cx, cy, 42);
    glass.addColorStop(0, "#fffbe6");
    glass.addColorStop(0.24, "#ffe08a");
    glass.addColorStop(0.58, "#f0a93c");
    glass.addColorStop(0.88, "#7a4a18");
    glass.addColorStop(1, "#2a1708");
    g.fillStyle = glass;
    g.beginPath();
    g.arc(cx, cy, 40, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "rgba(255,245,200,0.35)";
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(cx, cy, 30, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(cx, cy, 20, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = "rgba(70,40,10,0.55)";
    g.lineWidth = 3;
    for (var spoke = 0; spoke < 8; spoke += 1) {
      var sa2 = spoke * Math.PI / 4;
      g.beginPath();
      g.moveTo(cx + Math.cos(sa2) * 13, cy + Math.sin(sa2) * 13);
      g.lineTo(cx + Math.cos(sa2) * 40, cy + Math.sin(sa2) * 40);
      g.stroke();
    }
    // 中央六边能量核
    g.beginPath();
    for (var hex = 0; hex < 6; hex += 1) {
      var ha = hex * Math.PI / 3 - Math.PI / 2;
      var hx = cx + Math.cos(ha) * 12;
      var hy = cy + Math.sin(ha) * 12;
      if (hex === 0) { g.moveTo(hx, hy); } else { g.lineTo(hx, hy); }
    }
    g.closePath();
    g.fillStyle = "#fffbe8";
    g.fill();
    g.strokeStyle = "rgba(120,70,20,0.75)";
    g.lineWidth = 2;
    g.stroke();
    // 玻璃高光
    g.strokeStyle = "rgba(255,255,255,0.55)";
    g.lineWidth = 2.4;
    g.beginPath();
    g.arc(cx, cy, 34, Math.PI * 1.08, Math.PI * 1.46);
    g.stroke();

    // 导管：反应堆 → 四角
    g.strokeStyle = "rgba(30,22,12,0.8)";
    g.lineWidth = 5;
    [[20, 22], [w - 20, 22], [20, h - 24], [w - 20, h - 24]].forEach(function (corner) {
      g.beginPath();
      g.moveTo(cx + (corner[0] > cx ? 44 : -44), cy + (corner[1] > cy ? 30 : -30));
      g.quadraticCurveTo(corner[0], corner[1], corner[0] + (corner[0] > cx ? -10 : 10), corner[1]);
      g.stroke();
    });
    g.strokeStyle = "rgba(199,154,82,0.5)";
    g.lineWidth = 1.6;
    [[20, 22], [w - 20, 22], [20, h - 24], [w - 20, h - 24]].forEach(function (corner) {
      g.beginPath();
      g.moveTo(cx + (corner[0] > cx ? 44 : -44), cy + (corner[1] > cy ? 30 : -30));
      g.quadraticCurveTo(corner[0], corner[1], corner[0] + (corner[0] > cx ? -10 : 10), corner[1]);
      g.stroke();
    });

    hazardBand(g, w * 0.2, h - 19, w * 0.6, 6, 7, 0.45, "#ffc466");
    speckle(g, 6, 6, w - 12, h - 12, 50, 0x0c0e01);
    speckle(g, 6, h + 2, w - 12, lift - 8, 24, 0x0c0e02);
  }

  function paintCoreDead(g, w, h) {
    var lift = 44;
    softShadow(g, w * 0.53, h + 16, w * 0.64, 56, 0.5);
    g.fillStyle = "#121514";
    g.fillRect(0, h, w, lift);
    for (var fx = 14; fx < w - 6; fx += 22) {
      g.fillStyle = "rgba(0,0,0,0.4)";
      g.fillRect(fx, h + 4, 2, lift - 8);
    }
    chamferPath(g, 0, 0, w, h, 20);
    var tg = g.createLinearGradient(0, 0, w, h);
    tg.addColorStop(0, "#3a3f3c");
    tg.addColorStop(0.5, "#1e2321");
    tg.addColorStop(1, "#0a0d0c");
    g.fillStyle = tg;
    g.fill();
    g.strokeStyle = "rgba(0,0,0,0.9)";
    g.lineWidth = 2.4;
    g.stroke();
    chamferPath(g, 9, 9, w - 18, h - 18, 18);
    g.fillStyle = "#24211b";
    g.fill();
    g.strokeStyle = "rgba(0,0,0,0.7)";
    g.lineWidth = 2;
    g.stroke();
    var cx = w / 2;
    var cy = h * 0.47;
    g.fillStyle = "#070808";
    g.beginPath();
    g.arc(cx, cy, 56, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#5a4a32";
    g.lineWidth = 7;
    g.beginPath();
    g.arc(cx, cy, 50, 0.2, Math.PI * 1.35);
    g.stroke();
    g.strokeStyle = "#2e2a22";
    g.lineWidth = 7;
    g.beginPath();
    g.arc(cx, cy, 50, Math.PI * 1.4, Math.PI * 1.95);
    g.stroke();
    // 裂开的穹顶与余烬
    g.strokeStyle = "rgba(255,120,50,0.55)";
    g.lineWidth = 2;
    [[-30, -18, -8, 4, 10, -6], [12, -26, 20, -4, 30, 10], [-6, 18, 12, 26, 26, 34]].forEach(function (crack) {
      g.beginPath();
      g.moveTo(cx + crack[0], cy + crack[1]);
      g.lineTo(cx + crack[2], cy + crack[3]);
      g.lineTo(cx + crack[4], cy + crack[5]);
      g.stroke();
    });
    // 外甲裂缝
    g.strokeStyle = "rgba(0,0,0,0.8)";
    g.lineWidth = 2.4;
    [[14, 30, 34, 52, 26, 78], [w - 16, 40, w - 40, 62, w - 30, 96], [52, 12, 68, 26, 62, 40]].forEach(function (crack) {
      g.beginPath();
      g.moveTo(crack[0], crack[1]);
      g.lineTo(crack[2], crack[3]);
      g.lineTo(crack[4], crack[5]);
      g.stroke();
    });
    hazardBand(g, w * 0.2, h - 19, w * 0.6, 6, 7, 0.22, "#8a6a3c");
    speckle(g, 6, 6, w - 12, h - 12, 60, 0xdead01);
  }

  // 供能塔：八角基座 + 散热罩 + 陶瓷玻璃能量柱 + 五层铜线圈 + 顶端等离子球。
  function paintPylon(g, w, h) {
    softShadow(g, w * 0.54, h + 16, 34, 22, 0.5);
    // 正面
    var fg = g.createLinearGradient(0, h, 0, h + 38);
    fg.addColorStop(0, "#284a55");
    fg.addColorStop(0.4, "#18343e");
    fg.addColorStop(1, "#07161b");
    g.fillStyle = fg;
    g.fillRect(0, h, w, 38);
    g.fillStyle = "rgba(190,235,245,0.18)";
    g.fillRect(0, h, w, 1.4);
    g.fillStyle = "rgba(3,10,13,0.85)";
    for (var vent = 0; vent < 3; vent += 1) { g.fillRect(w * 0.3, h + 10 + vent * 4, w * 0.4, 1.8); }
    hazardBand(g, 4, h + 30, w - 8, 4.5, 6, 0.5, "#ffc466");
    bolt(g, 7, h + 8, 1.8);
    bolt(g, w - 7, h + 8, 1.8);
    // 顶面基座
    octPath(g, w / 2, h / 2, w / 2, h / 2);
    var bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, "#3d5c67");
    bg.addColorStop(0.55, "#223c45");
    bg.addColorStop(1, "#0f2027");
    g.fillStyle = bg;
    g.fill();
    g.strokeStyle = "rgba(2,9,12,0.9)";
    g.lineWidth = 2;
    g.stroke();
    octPath(g, w / 2, h / 2, w / 2 - 6, h / 2 - 6);
    g.strokeStyle = "rgba(190,235,245,0.22)";
    g.lineWidth = 1.2;
    g.stroke();
    for (var b = 0; b < 8; b += 1) {
      var ba = b * Math.PI / 4;
      bolt(g, w / 2 + Math.cos(ba) * (w / 2 - 8), h / 2 + Math.sin(ba) * (h / 2 - 8), 1.7);
    }
    // 基座散热格栅
    g.fillStyle = "rgba(4,12,15,0.85)";
    for (var grille = 0; grille < 4; grille += 1) {
      g.fillRect(w * 0.3, h * 0.66 + grille * 3, w * 0.4, 1.4);
    }
    // 塔身
    var cx = w / 2;
    var baseY = h * 0.52;
    var mastGrad = g.createLinearGradient(cx - 8, 0, cx + 8, 0);
    mastGrad.addColorStop(0, "#6f8f96");
    mastGrad.addColorStop(0.4, "#3d5d66");
    mastGrad.addColorStop(1, "#152a31");
    g.fillStyle = mastGrad;
    g.beginPath();
    g.moveTo(cx - 10, baseY + 4);
    g.lineTo(cx - 6, baseY - 58);
    g.lineTo(cx + 6, baseY - 58);
    g.lineTo(cx + 10, baseY + 4);
    g.closePath();
    g.fill();
    g.strokeStyle = "rgba(2,9,12,0.85)";
    g.lineWidth = 1.6;
    g.stroke();
    // 玻璃能量柱
    g.save();
    g.shadowColor = "rgba(90,230,255,0.9)";
    g.shadowBlur = 10;
    var tube = g.createLinearGradient(cx - 4, 0, cx + 4, 0);
    tube.addColorStop(0, "#d9fbff");
    tube.addColorStop(0.45, "#7fe9ff");
    tube.addColorStop(1, "#1c7f99");
    g.fillStyle = tube;
    g.fillRect(cx - 3.6, baseY - 58, 7.2, 56);
    g.restore();
    // 铜线圈
    for (var coil = 0; coil < 5; coil += 1) {
      var cy = baseY - 6 - coil * 10.5;
      var rx = 14 - coil * 0.9;
      g.strokeStyle = "rgba(40,26,10,0.9)";
      g.lineWidth = 4.2;
      g.beginPath();
      g.ellipse(cx, cy, rx, 4.2, 0, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = "#d6a35c";
      g.lineWidth = 2.6;
      g.beginPath();
      g.ellipse(cx, cy, rx, 4.2, 0, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = "rgba(255,235,190,0.55)";
      g.lineWidth = 1;
      g.beginPath();
      g.ellipse(cx, cy, rx, 4.2, 0, Math.PI * 1.05, Math.PI * 1.6);
      g.stroke();
    }
    // 线缆
    g.strokeStyle = "rgba(6,14,17,0.9)";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(cx - 9, baseY - 14);
    g.quadraticCurveTo(cx - 20, baseY - 6, cx - 16, baseY + 6);
    g.stroke();
    g.beginPath();
    g.moveTo(cx + 9, baseY - 14);
    g.quadraticCurveTo(cx + 20, baseY - 6, cx + 16, baseY + 6);
    g.stroke();
    g.strokeStyle = "rgba(170,225,235,0.22)";
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(cx - 9, baseY - 14);
    g.quadraticCurveTo(cx - 20, baseY - 6, cx - 16, baseY + 6);
    g.stroke();
    // 顶端等离子球
    var orbY = baseY - 62;
    radialGlow(g, cx, orbY, 24, "#63e4ff", 0.55);
    var orb = g.createRadialGradient(cx - 3, orbY - 3, 1, cx, orbY, 9);
    orb.addColorStop(0, "#ffffff");
    orb.addColorStop(0.4, "#c9fbff");
    orb.addColorStop(1, "#1e8ba8");
    g.fillStyle = orb;
    g.beginPath();
    g.arc(cx, orbY, 9, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#2c4c56";
    g.lineWidth = 2;
    [-1, 1].forEach(function (side) {
      g.beginPath();
      g.moveTo(cx + side * 8, orbY + 3);
      g.lineTo(cx + side * 14, orbY - 4);
      g.lineTo(cx + side * 13, orbY + 7);
      g.stroke();
    });
    // 基座状态灯
    g.save();
    g.shadowColor = "rgba(255,196,102,0.9)";
    g.shadowBlur = 6;
    g.fillStyle = "#ffd88a";
    g.beginPath();
    g.arc(w * 0.5, h + 20, 2, 0, Math.PI * 2);
    g.fill();
    g.restore();
    speckle(g, 4, 4, w - 8, h - 8, 22, 0x70110);
  }

  function paintPylonDead(g, w, h) {
    softShadow(g, w * 0.54, h + 16, 34, 22, 0.5);
    g.fillStyle = "#111514";
    g.fillRect(0, h, w, 38);
    octPath(g, w / 2, h / 2, w / 2, h / 2);
    g.fillStyle = "#232927";
    g.fill();
    g.strokeStyle = "rgba(0,0,0,0.9)";
    g.lineWidth = 2;
    g.stroke();
    // 断塔：歪斜的残桩
    g.save();
    g.translate(w / 2, h * 0.52);
    g.rotate(-0.28);
    g.fillStyle = "#2f3a3c";
    g.beginPath();
    g.moveTo(-10, 4);
    g.lineTo(-6, -26);
    g.lineTo(-2, -34);
    g.lineTo(4, -24);
    g.lineTo(10, 4);
    g.closePath();
    g.fill();
    g.strokeStyle = "rgba(0,0,0,0.8)";
    g.lineWidth = 1.6;
    g.stroke();
    g.strokeStyle = "rgba(120,96,60,0.8)";
    g.lineWidth = 2.4;
    g.beginPath();
    g.ellipse(0, -8, 12, 3.4, 0, 0.2, Math.PI * 1.1);
    g.stroke();
    g.beginPath();
    g.ellipse(0, -16, 10, 3, 0, 0.1, Math.PI * 0.9);
    g.stroke();
    g.restore();
    // 倒地线圈与余烬
    g.strokeStyle = "#6b5436";
    g.lineWidth = 2.6;
    g.beginPath();
    g.ellipse(w * 0.74, h + 18, 12, 3.6, 0.3, 0, Math.PI * 1.7);
    g.stroke();
    g.fillStyle = "rgba(255,120,50,0.6)";
    g.beginPath();
    g.arc(w * 0.42, h * 0.7, 1.6, 0, Math.PI * 2);
    g.fill();
    hazardBand(g, 4, h + 30, w - 8, 4.5, 6, 0.22, "#8a6a3c");
    speckle(g, 4, 4, w - 8, h + 30, 34, 0x70111);
  }

  // 维修信标：八角基座 + 侧罐 + 发射桅杆 + 悬浮绿色十字。
  function paintBeacon(g, w, h) {
    softShadow(g, w * 0.54, h + 12, 32, 20, 0.5);
    // 正面
    var fg = g.createLinearGradient(0, h, 0, h + 26);
    fg.addColorStop(0, "#285247");
    fg.addColorStop(0.4, "#183a32");
    fg.addColorStop(1, "#071612");
    g.fillStyle = fg;
    g.fillRect(0, h, w, 26);
    g.fillStyle = "rgba(180,245,215,0.18)";
    g.fillRect(0, h, w, 1.3);
    hazardBand(g, 4, h + 19, w - 8, 4.5, 6, 0.45, "#8ef0b8");
    bolt(g, 7, h + 8, 1.7);
    bolt(g, w - 7, h + 8, 1.7);
    // 顶面
    octPath(g, w / 2, h / 2, w / 2, h / 2);
    var bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, "#3d5f58");
    bg.addColorStop(0.55, "#223e38");
    bg.addColorStop(1, "#0f211e");
    g.fillStyle = bg;
    g.fill();
    g.strokeStyle = "rgba(2,9,12,0.9)";
    g.lineWidth = 2;
    g.stroke();
    octPath(g, w / 2, h / 2, w / 2 - 6, h / 2 - 6);
    g.strokeStyle = "rgba(190,245,220,0.22)";
    g.lineWidth = 1.2;
    g.stroke();
    for (var b = 0; b < 8; b += 1) {
      var ba = b * Math.PI / 4;
      bolt(g, w / 2 + Math.cos(ba) * (w / 2 - 8), h / 2 + Math.sin(ba) * (h / 2 - 8), 1.6);
    }
    var cx = w / 2;
    // 侧罐
    [-1, 1].forEach(function (side) {
      var tx = cx + side * 15;
      var tg = g.createLinearGradient(tx - 4, 0, tx + 4, 0);
      tg.addColorStop(0, "#9fc4b4");
      tg.addColorStop(0.5, "#4d6b60");
      tg.addColorStop(1, "#1b2f2a");
      g.fillStyle = tg;
      roundRectPath(g, tx - 4, 12, 8, 18, 3);
      g.fill();
      g.strokeStyle = "rgba(2,9,12,0.8)";
      g.lineWidth = 1.3;
      g.stroke();
      g.fillStyle = "rgba(142,240,184,0.85)";
      g.fillRect(tx - 1.4, 16, 2.8, 10);
      g.fillStyle = "#20342f";
      g.fillRect(tx - 4, 12, 8, 2.4);
      g.fillRect(tx - 4, 27, 8, 2.4);
      g.strokeStyle = "rgba(6,16,13,0.9)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(tx - side * 4, 22);
      g.quadraticCurveTo(tx - side * 9, 24, cx - side * 2, 20);
      g.stroke();
    });
    // 发射桅杆
    var mastGrad = g.createLinearGradient(cx - 6, 0, cx + 6, 0);
    mastGrad.addColorStop(0, "#86aaa0");
    mastGrad.addColorStop(0.45, "#45645c");
    mastGrad.addColorStop(1, "#182d28");
    g.fillStyle = mastGrad;
    g.beginPath();
    g.moveTo(cx - 7, h / 2 + 4);
    g.lineTo(cx - 4, -14);
    g.lineTo(cx + 4, -14);
    g.lineTo(cx + 7, h / 2 + 4);
    g.closePath();
    g.fill();
    g.strokeStyle = "rgba(2,9,12,0.85)";
    g.lineWidth = 1.5;
    g.stroke();
    g.save();
    g.shadowColor = "rgba(120,245,180,0.9)";
    g.shadowBlur = 8;
    g.fillStyle = "rgba(170,250,205,0.9)";
    g.fillRect(cx - 2, -14, 4, 20);
    g.restore();
    // 悬浮绿色十字
    var crossY = -34;
    radialGlow(g, cx, crossY, 26, "#7cf0b0", 0.5);
    g.save();
    g.shadowColor = "rgba(120,245,180,0.95)";
    g.shadowBlur = 10;
    g.fillStyle = "#c9ffe0";
    roundRectPath(g, cx - 3.2, crossY - 12, 6.4, 24, 2);
    g.fill();
    roundRectPath(g, cx - 12, crossY - 3.2, 24, 6.4, 2);
    g.fill();
    g.restore();
    g.strokeStyle = "rgba(40,120,86,0.65)";
    g.lineWidth = 1.4;
    roundRectPath(g, cx - 12, crossY - 12, 24, 24, 5);
    g.stroke();
    // 天线
    g.strokeStyle = "#7e9e95";
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(cx + 5, 4);
    g.lineTo(cx + 9, -16);
    g.stroke();
    g.fillStyle = "#d6ffe6";
    g.beginPath();
    g.arc(cx + 9, -17, 1.8, 0, Math.PI * 2);
    g.fill();
    speckle(g, 4, 4, w - 8, h - 8, 20, 0xbeac0);
  }

  function paintBeaconDead(g, w, h) {
    softShadow(g, w * 0.54, h + 12, 32, 20, 0.5);
    g.fillStyle = "#111614";
    g.fillRect(0, h, w, 26);
    octPath(g, w / 2, h / 2, w / 2, h / 2);
    g.fillStyle = "#232b28";
    g.fill();
    g.strokeStyle = "rgba(0,0,0,0.9)";
    g.lineWidth = 2;
    g.stroke();
    g.save();
    g.translate(w / 2, h / 2);
    g.rotate(0.3);
    g.fillStyle = "#2c3834";
    g.beginPath();
    g.moveTo(-6, 4);
    g.lineTo(-3, -22);
    g.lineTo(2, -26);
    g.lineTo(5, 4);
    g.closePath();
    g.fill();
    g.strokeStyle = "rgba(0,0,0,0.8)";
    g.lineWidth = 1.4;
    g.stroke();
    g.restore();
    // 熄灭的十字残片
    g.save();
    g.translate(w * 0.74, h + 6);
    g.rotate(0.5);
    g.fillStyle = "#3a4a43";
    g.fillRect(-8, -2, 16, 4);
    g.fillRect(-2, -8, 4, 16);
    g.restore();
    g.fillStyle = "rgba(255,120,50,0.5)";
    g.beginPath();
    g.arc(w * 0.36, h * 0.64, 1.5, 0, Math.PI * 2);
    g.fill();
    speckle(g, 4, 4, w - 8, h + 20, 26, 0xbeac1);
  }

  // 绞盘：钢架底座 + 绕缆滚筒 + 电机散热片 + 黄铜齿轮 + 拖出的缆绳。
  function paintWinch(g, w, h) {
    softShadow(g, w * 0.54, h + 12, 28, 18, 0.5);
    var fg = g.createLinearGradient(0, h, 0, h + 18);
    fg.addColorStop(0, "#4a4030");
    fg.addColorStop(0.45, "#2c2519");
    fg.addColorStop(1, "#0d0a06");
    g.fillStyle = fg;
    g.fillRect(0, h, w, 18);
    hazardBand(g, 4, h + 12, w - 8, 4, 6, 0.5, "#ffc466");
    bolt(g, 7, h + 6, 1.6);
    bolt(g, w - 7, h + 6, 1.6);
    // 顶面底座
    octPath(g, w / 2, h / 2, w / 2, h / 2);
    var bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, "#4a5250");
    bg.addColorStop(0.55, "#2a3231");
    bg.addColorStop(1, "#101716");
    g.fillStyle = bg;
    g.fill();
    g.strokeStyle = "rgba(2,9,12,0.9)";
    g.lineWidth = 2;
    g.stroke();
    // 电机盒（左后）
    roundRectPath(g, 3, 2, 16, 12, 3);
    var mg = g.createLinearGradient(0, 2, 0, 14);
    mg.addColorStop(0, "#6b7672");
    mg.addColorStop(1, "#222b29");
    g.fillStyle = mg;
    g.fill();
    g.strokeStyle = "rgba(2,9,12,0.85)";
    g.lineWidth = 1.4;
    g.stroke();
    g.fillStyle = "rgba(3,10,12,0.85)";
    for (var fin = 0; fin < 4; fin += 1) { g.fillRect(6 + fin * 3, 5, 1.2, 6); }
    // 滚筒
    var drumX = 10;
    var drumY = 9;
    var drumW = 26;
    var drumH = 17;
    var drumGrad = g.createLinearGradient(0, drumY, 0, drumY + drumH);
    drumGrad.addColorStop(0, "#9aa6a2");
    drumGrad.addColorStop(0.35, "#5b6967");
    drumGrad.addColorStop(1, "#1b2626");
    g.fillStyle = drumGrad;
    roundRectPath(g, drumX, drumY, drumW, drumH, 4);
    g.fill();
    g.strokeStyle = "rgba(2,9,12,0.85)";
    g.lineWidth = 1.6;
    g.stroke();
    // 绕缆纹
    g.strokeStyle = "rgba(14,18,16,0.75)";
    g.lineWidth = 1.3;
    for (var wrap = drumX + 4; wrap < drumX + drumW - 2; wrap += 3) {
      g.beginPath();
      g.moveTo(wrap, drumY + 2);
      g.lineTo(wrap + 1.2, drumY + drumH - 2);
      g.stroke();
    }
    g.strokeStyle = "rgba(210,225,215,0.22)";
    g.lineWidth = 1;
    for (var wrap2 = drumX + 5; wrap2 < drumX + drumW - 2; wrap2 += 6) {
      g.beginPath();
      g.moveTo(wrap2, drumY + 2.5);
      g.lineTo(wrap2 + 1, drumY + drumH - 3);
      g.stroke();
    }
    // 法兰盘
    [-1, 1].forEach(function (side) {
      var fx = side < 0 ? drumX : drumX + drumW;
      g.fillStyle = "#b08a4a";
      g.beginPath();
      g.ellipse(fx, drumY + drumH / 2, 3.2, drumH / 2 + 1.5, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(2,9,12,0.85)";
      g.lineWidth = 1.2;
      g.stroke();
      g.fillStyle = "#3a2e18";
      g.beginPath();
      g.ellipse(fx, drumY + drumH / 2, 1.2, drumH / 2 - 3, 0, 0, Math.PI * 2);
      g.fill();
    });
    // 黄铜齿轮（右上）
    var gx = 35;
    var gy = 9;
    g.save();
    g.translate(gx, gy);
    g.fillStyle = "#a57c3f";
    for (var tooth = 0; tooth < 10; tooth += 1) {
      var ta = tooth * Math.PI / 5;
      g.save();
      g.rotate(ta);
      g.fillRect(-1.4, -9.5, 2.8, 4);
      g.restore();
    }
    g.beginPath();
    g.arc(0, 0, 6.6, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "rgba(2,9,12,0.85)";
    g.lineWidth = 1.3;
    g.stroke();
    g.fillStyle = "#2a2112";
    g.beginPath();
    g.arc(0, 0, 2.4, 0, Math.PI * 2);
    g.fill();
    g.restore();
    // 拖出的缆绳
    g.strokeStyle = "#141a18";
    g.lineWidth = 3.2;
    g.beginPath();
    g.moveTo(drumX + drumW, drumY + drumH / 2 + 2);
    g.bezierCurveTo(w - 6, h + 2, w + 2, h - 4, w + 4, h + 12);
    g.stroke();
    g.strokeStyle = "rgba(160,190,180,0.28)";
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(drumX + drumW, drumY + drumH / 2 + 1);
    g.bezierCurveTo(w - 6, h + 1, w + 2, h - 5, w + 4, h + 11);
    g.stroke();
    // 警示灯
    g.save();
    g.shadowColor = "rgba(255,196,102,0.9)";
    g.shadowBlur = 6;
    g.fillStyle = "#ffd88a";
    g.beginPath();
    g.arc(22, h + 5, 1.8, 0, Math.PI * 2);
    g.fill();
    g.restore();
    speckle(g, 4, 4, w - 8, h - 8, 18, 0x31c4);
  }

  function paintWinchDead(g, w, h) {
    softShadow(g, w * 0.54, h + 12, 28, 18, 0.5);
    g.fillStyle = "#101413";
    g.fillRect(0, h, w, 18);
    octPath(g, w / 2, h / 2, w / 2, h / 2);
    g.fillStyle = "#202725";
    g.fill();
    g.strokeStyle = "rgba(0,0,0,0.9)";
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = "#2d3634";
    roundRectPath(g, 10, 9, 26, 17, 4);
    g.fill();
    g.strokeStyle = "rgba(0,0,0,0.8)";
    g.lineWidth = 1.4;
    g.stroke();
    g.strokeStyle = "rgba(120,96,60,0.6)";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(34, 26);
    g.quadraticCurveTo(w + 2, h + 4, w - 2, h + 10);
    g.stroke();
    g.fillStyle = "rgba(255,120,50,0.55)";
    g.beginPath();
    g.arc(w * 0.3, h * 0.55, 1.4, 0, Math.PI * 2);
    g.fill();
    speckle(g, 4, 4, w - 8, h + 12, 22, 0x31c5);
  }

  // 爆破点：西墙上一段被标记的受损墙体（纵向 30×130）。
  function paintBreach(g, w, h) {
    var seed = 0xb2ea4;
    paintWallTop(g, w, h, false, seed);
    paintWallFront(g, w, LIFT, h, seed);
    // 裂缝与受损边
    g.strokeStyle = "rgba(0,0,0,0.85)";
    g.lineWidth = 2;
    [[6, 16, 16, 30, 8, 46], [24, 62, 13, 78, 22, 92], [10, 100, 18, 112, 9, 124]].forEach(function (c) {
      g.beginPath();
      g.moveTo(c[0], c[1]);
      g.lineTo(c[2], c[3]);
      g.lineTo(c[4], c[5]);
      g.stroke();
    });
    g.strokeStyle = "rgba(255,110,70,0.55)";
    g.lineWidth = 1.2;
    [[8, 18, 16, 30, 9, 44], [24, 64, 14, 78, 22, 90]].forEach(function (c) {
      g.beginPath();
      g.moveTo(c[0], c[1]);
      g.lineTo(c[2], c[3]);
      g.lineTo(c[4], c[5]);
      g.stroke();
    });
    // 缺口
    g.fillStyle = "rgba(4,9,10,0.9)";
    [[0, 30, 5, 14], [25, 54, 5, 16], [0, 88, 4, 12], [26, 110, 4, 10]].forEach(function (bite) {
      g.beginPath();
      g.moveTo(bite[0], bite[1]);
      g.lineTo(bite[0] + bite[2], bite[1] + bite[3] * 0.4);
      g.lineTo(bite[0] + bite[2] * 0.5, bite[1] + bite[3]);
      g.closePath();
      g.fill();
    });
    // 炸药包 + 红色警示灯
    [22, 58, 94].forEach(function (cy) {
      g.fillStyle = "#1b2222";
      roundRectPath(g, w / 2 - 7, cy - 6, 14, 12, 2);
      g.fill();
      g.strokeStyle = "rgba(255,150,110,0.65)";
      g.lineWidth = 1;
      g.stroke();
      g.save();
      g.shadowColor = "rgba(255,90,60,0.95)";
      g.shadowBlur = 8;
      g.fillStyle = "#ff9b7e";
      g.beginPath();
      g.arc(w / 2, cy, 2.4, 0, Math.PI * 2);
      g.fill();
      g.restore();
      g.strokeStyle = "rgba(255,120,80,0.55)";
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(w / 2, cy + 6);
      g.lineTo(w / 2 + (cy % 3 === 0 ? 6 : -6), cy + 16);
      g.stroke();
    });
    hazardBand(g, 2, 6, w - 4, 6, 6, 0.5, "#ff8a62");
    hazardBand(g, 2, h - 12, w - 4, 6, 6, 0.5, "#ff8a62");
    speckle(g, 3, 4, w - 6, h - 8, 24, 0xb2ea5);
  }

  function paintBreachDead(g, w, h) {
    // 缺口：暗底 + 碎石 + 断口
    g.fillStyle = "rgba(3,8,9,0.9)";
    g.fillRect(0, 0, w, h);
    var rnd = rng(0xdeadbeef);
    for (var i = 0; i < 26; i += 1) {
      var rx = rnd() * w;
      var ry = rnd() * h;
      var rw = 4 + rnd() * 10;
      var rh = 3 + rnd() * 7;
      g.save();
      g.translate(rx, ry);
      g.rotate(rnd() * Math.PI);
      g.fillStyle = rnd() > 0.5 ? "#3a3f3c" : "#242a28";
      g.fillRect(-rw / 2, -rh / 2, rw, rh);
      g.strokeStyle = "rgba(140,150,140,0.28)";
      g.lineWidth = 1;
      g.strokeRect(-rw / 2, -rh / 2, rw, rh);
      g.restore();
    }
    // 两侧断墙锯齿边
    g.fillStyle = "#1c272b";
    g.beginPath();
    g.moveTo(0, 0);
    for (var y = 0; y <= h; y += 14) {
      g.lineTo(3 + hash(y, 1, 71) * 7, y + 7);
      g.lineTo(1, y + 14);
    }
    g.lineTo(0, h);
    g.closePath();
    g.fill();
    g.beginPath();
    g.moveTo(w, 0);
    for (var y2 = 0; y2 <= h; y2 += 14) {
      g.lineTo(w - 3 - hash(y2, 2, 72) * 7, y2 + 7);
      g.lineTo(w - 1, y2 + 14);
    }
    g.lineTo(w, h);
    g.closePath();
    g.fill();
    // 焦痕与余烬
    var sg = g.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, "rgba(0,0,0,0.55)");
    sg.addColorStop(0.5, "rgba(0,0,0,0.15)");
    sg.addColorStop(1, "rgba(0,0,0,0.55)");
    g.fillStyle = sg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(255,120,50,0.55)";
    for (var e = 0; e < 5; e += 1) {
      g.beginPath();
      g.arc(6 + hash(e, 3, 73) * (w - 12), 10 + hash(e, 4, 74) * (h - 20), 1.4, 0, Math.PI * 2);
      g.fill();
    }
    speckle(g, 2, 2, w - 4, h - 4, 30, 0xb2ea6);
  }

  // 正门门框：背光门洞 + 两侧装甲门柱 + 顶部横梁 + 门柱警示灯。
  function paintGateFrame(g, w, h) {
    // 门洞地面（俯视）
    var openX0 = 14;
    var openX1 = w - 14;
    var hole = g.createLinearGradient(0, 0, 0, h);
    hole.addColorStop(0, "#061217");
    hole.addColorStop(1, "#020a0d");
    g.fillStyle = hole;
    g.fillRect(openX0, 0, openX1 - openX0, h);
    // 门洞前立面
    var holeFront = g.createLinearGradient(0, h, 0, h + LIFT);
    holeFront.addColorStop(0, "#0b1d23");
    holeFront.addColorStop(1, "#020809");
    g.fillStyle = holeFront;
    g.fillRect(openX0, h, openX1 - openX0, LIFT);
    // 地面导引条
    g.fillStyle = "rgba(255,196,102,0.30)";
    g.fillRect(openX0 + 8, 4, openX1 - openX0 - 16, 2);
    g.fillRect(openX0 + 8, h - 10, openX1 - openX0 - 16, 2);
    for (var arrow = 0; arrow < 3; arrow += 1) {
      var ax = openX0 + 22 + arrow * 22;
      g.strokeStyle = "rgba(255,196,102,0.35)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(ax - 5, h - 22);
      g.lineTo(ax, h - 17);
      g.lineTo(ax + 5, h - 22);
      g.stroke();
    }
    // 两侧门柱
    [0, w - 14].forEach(function (px, index) {
      // 顶帽
      var capG = g.createLinearGradient(0, -16, 0, 0);
      capG.addColorStop(0, "#7c9ba4");
      capG.addColorStop(0.4, "#43606a");
      capG.addColorStop(1, "#1c3139");
      g.fillStyle = capG;
      roundRectPath(g, px - 1, -16, 16, 18, 3);
      g.fill();
      g.strokeStyle = "rgba(2,9,12,0.9)";
      g.lineWidth = 1.6;
      g.stroke();
      g.fillStyle = "rgba(210,240,248,0.35)";
      g.fillRect(px + 1, -14.5, 12, 1.2);
      // 柱身
      var colG = g.createLinearGradient(px, 0, px + 14, 0);
      colG.addColorStop(0, "#54727c");
      colG.addColorStop(0.45, "#2f4c56");
      colG.addColorStop(1, "#12262d");
      g.fillStyle = colG;
      g.fillRect(px, 0, 14, h + LIFT);
      g.strokeStyle = "rgba(2,9,12,0.9)";
      g.lineWidth = 1.6;
      g.strokeRect(px + 0.8, 0.8, 12.4, h + LIFT - 1.6);
      // 横向肋条
      for (var rib = 0; rib < 5; rib += 1) {
        var ry = 6 + rib * 13;
        g.fillStyle = "rgba(2,9,12,0.55)";
        g.fillRect(px + 2, ry, 10, 2);
        g.fillStyle = "rgba(200,240,248,0.14)";
        g.fillRect(px + 2, ry + 2, 10, 1);
      }
      // 内侧警示条
      var innerX = index === 0 ? px + 11 : px;
      hazardBand(g, innerX, 10, 3, h + LIFT - 20, 6, 0.55, "#ffc466");
      // 柱脚
      g.fillStyle = "#0b171c";
      g.fillRect(px - 2, h + LIFT - 6, 18, 8);
      g.strokeStyle = "rgba(190,235,245,0.2)";
      g.lineWidth = 1;
      g.strokeRect(px - 1, h + LIFT - 5.5, 16, 7);
      // 警示灯
      g.save();
      g.shadowColor = "rgba(255,196,102,0.95)";
      g.shadowBlur = 8;
      g.fillStyle = "#ffe1a0";
      g.beginPath();
      g.arc(px + 7, 12, 2.2, 0, Math.PI * 2);
      g.fill();
      g.restore();
    });
    // 顶部横梁
    var beamG = g.createLinearGradient(0, -20, 0, -10);
    beamG.addColorStop(0, "#6d8a93");
    beamG.addColorStop(0.5, "#3a5660");
    beamG.addColorStop(1, "#1a2e35");
    g.fillStyle = beamG;
    g.fillRect(-4, -20, w + 8, 8);
    g.strokeStyle = "rgba(2,9,12,0.9)";
    g.lineWidth = 1.4;
    g.strokeRect(-3.2, -19.2, w + 6.4, 6.4);
    hazardBand(g, 8, -18.5, w - 16, 3, 6, 0.5, "#ffc466");
    for (var lamp = 0; lamp < 3; lamp += 1) {
      g.save();
      g.shadowColor = "rgba(255,196,102,0.95)";
      g.shadowBlur = 8;
      g.fillStyle = "#ffe1a0";
      g.beginPath();
      g.arc(w * 0.5 + (lamp - 1) * 18, -14, 1.8, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    speckle(g, 0, 0, w, h + LIFT, 30, 0x6a7e);
  }

  function paintGateLeaf(g, x, y, w, h, dir, progress) {
    var leaf = themeGateLeafPalette(currentThemeId) || {
      top0: "#7a5328", top1: "#5a3c1c", front0: "#4a3016", front1: "#2a1a0b", accent: "#ffc466"
    };
    // 顶面
    var tg = g.createLinearGradient(0, y, 0, y + h);
    tg.addColorStop(0, leaf.top0);
    tg.addColorStop(0.4, leaf.top1);
    tg.addColorStop(1, "#1a120a");
    g.fillStyle = tg;
    g.fillRect(x, y, w, h);
    // 正面
    var fg = g.createLinearGradient(0, y + h, 0, y + h + LIFT);
    fg.addColorStop(0, leaf.front0);
    fg.addColorStop(0.5, leaf.front1);
    fg.addColorStop(1, "#060504");
    g.fillStyle = fg;
    g.fillRect(x, y + h, w, LIFT);
    // 竖向加强肋
    for (var rib = 4; rib < w - 2; rib += 7) {
      g.fillStyle = "rgba(0,0,0,0.36)";
      g.fillRect(x + rib, y + 3, 2, h + LIFT - 6);
      g.fillStyle = "rgba(255,220,160,0.16)";
      g.fillRect(x + rib + 2, y + 3, 1, h + LIFT - 6);
    }
    // 斜向警示条
    hazardBand(g, x + 3, y + 6, w - 6, 6, 7, 0.55, leaf.accent);
    hazardBand(g, x + 3, y + h + LIFT - 12, w - 6, 5, 7, 0.45, leaf.accent);
    // 边框与受光
    g.strokeStyle = "rgba(2,8,10,0.9)";
    g.lineWidth = 1.8;
    g.strokeRect(x + 0.9, y + 0.9, w - 1.8, h + LIFT - 1.8);
    g.strokeStyle = "rgba(255,225,170,0.35)";
    g.lineWidth = 1.1;
    g.beginPath();
    g.moveTo(x + 2, y + h + LIFT - 2);
    g.lineTo(x + 2, y + 2);
    g.lineTo(x + w - 2, y + 2);
    g.stroke();
    // 门缝锁芯（两扇各半）
    var lockX = dir > 0 ? x + w : x;
    var lockY = y + h + LIFT * 0.5;
    g.save();
    g.shadowColor = leaf.accent;
    g.shadowBlur = 8;
    g.fillStyle = "#fff0c4";
    g.beginPath();
    g.arc(lockX, lockY, 3.6, 0, Math.PI * 2);
    g.fill();
    g.restore();
    g.strokeStyle = "rgba(255,230,180,0.55)";
    g.lineWidth = 1.4;
    g.beginPath();
    g.arc(lockX, lockY, 8, 0, Math.PI * 2);
    g.stroke();
    for (var lb = 0; lb < 4; lb += 1) {
      var la = lb * Math.PI / 2 + Math.PI / 4;
      bolt(g, lockX + Math.cos(la) * 12, lockY + Math.sin(la) * 12, 1.5);
    }
    // 铆钉
    bolt(g, x + 5, y + h + 5, 1.6);
    bolt(g, x + w - 5, y + h + 5, 1.6);
    speckle(g, x + 2, y + 2, w - 4, h + LIFT - 4, 14, 0x1eaf + Math.round(progress * 100));
  }

  // ---------------------------------------------------------------- 主题材质覆盖
  // 在 M2.5 冷钢底稿上叠加各环境的材料语言：不重写几何、不改变碰撞与落点。
  function themeKind(key) {
    return String(key || "").split(":")[0];
  }

  function applyThemeFinish(g, w, h, key, themeId) {
    var theme = THEMES[themeId];
    if (!HAS_DOC || !theme || themeId === "futureTech") { return; }
    var canvas = g.canvas;
    var mask = document.createElement("canvas");
    mask.width = canvas.width;
    mask.height = canvas.height;
    var mg = mask.getContext ? mask.getContext("2d") : null;
    if (!mg) { return; }
    mg.drawImage(canvas, 0, 0);
    var ox = (canvas.width - w) / 2;
    var oy = (canvas.height - h) / 2;
    // 先用 color 混合把冷钢底稿整体染成主题材质色，再用 screen 提亮浅色材质；
    // 最后用原 alpha 蒙版裁掉透明区，避免整张矩形上色。
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "color";
    g.globalAlpha = theme.colorAlpha;
    g.fillStyle = theme.tint;
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.globalCompositeOperation = "screen";
    g.globalAlpha = theme.liftAlpha;
    g.fillStyle = theme.lift;
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.globalCompositeOperation = "destination-in";
    g.globalAlpha = 1;
    g.drawImage(mask, 0, 0);
    g.restore();
    g.save();
    g.setTransform(1, 0, 0, 1, ox, oy);
    applyThemeMaterials(g, w, h, themeId, themeKind(key), key);
    g.restore();
  }

  function applyThemeMaterials(g, w, h, themeId, kind, key) {
    var seed = 0x51e9e + w * 31 + h * 17 + (kind ? kind.length * 97 : 0);
    if (kind === "wall" || kind === "breach") {
      var topH = Math.max(8, h - LIFT);
      if (themeId === "ancientRuins") { ancientWall(g, w, h, topH, seed); }
      else if (themeId === "darkTunnel") { darkWall(g, w, h, topH, seed); }
      else if (themeId === "forbiddenLab") { labWall(g, w, h, topH, seed); }
      else if (themeId === "cloudOcean") { cloudWall(g, w, h, topH, seed); }
      else if (themeId === "frostOutpost") { frostWall(g, w, h, topH, seed); }
      if (kind === "breach") { themeBreach(g, w, h, topH, themeId); }
      return;
    }
    if (kind === "court") {
      if (themeId === "ancientRuins") { ancientCourt(g, w, h, seed); }
      else if (themeId === "darkTunnel") { darkCourt(g, w, h, seed); }
      else if (themeId === "forbiddenLab") { labCourt(g, w, h, seed); }
      else if (themeId === "cloudOcean") { cloudCourt(g, w, h, seed); }
      else if (themeId === "frostOutpost") { frostCourt(g, w, h, seed); }
      return;
    }
    if (kind === "core") { themeCore(g, w, h, themeId); }
    else if (kind === "pylon") { themePylon(g, w, h, themeId); }
    else if (kind === "beacon") { themeBeacon(g, w, h, themeId); }
    else if (kind === "winch") { themeWinch(g, w, h, themeId); }
    else if (kind === "gateFrame") { themeGateFrame(g, w, h, themeId); }
  }

  // 古老遗迹：错缝砂岩 / 青铜箍带 / 日轮 / 苔藓 / 黄沙。
  function ancientWall(g, w, h, topH, seed) {
    var horizontal = w >= topH;
    var thick = horizontal ? topH : w;
    var len = horizontal ? w : topH;
    atop(g, function () {
      // 顶面大块错缝砂岩
      var rows = Math.max(2, Math.round(thick / 22));
      var rowH = thick / rows;
      for (var r = 0; r <= rows; r += 1) {
        var py = r * rowH;
        if (horizontal) {
          line(g, 0, py, w, py, "rgba(46,29,14,0.55)", 1.4);
          line(g, 0, py + 1.4, w, py + 1.4, "rgba(255,224,165,0.20)", 1);
        } else {
          line(g, 0, py, w, py, "rgba(46,29,14,0.55)", 1.4);
          line(g, 0, py + 1.4, w, py + 1.4, "rgba(255,224,165,0.20)", 1);
        }
      }
      var step = 46;
      for (var i = 0; i < rows; i += 1) {
        var off = (i % 2) * step * 0.5;
        for (var a = off + step; a < len; a += step) {
          if (horizontal) {
            line(g, a, i * rowH, a, (i + 1) * rowH, "rgba(46,29,14,0.48)", 1.3);
            line(g, a + 1.3, i * rowH, a + 1.3, (i + 1) * rowH, "rgba(255,224,165,0.14)", 1);
          } else {
            line(g, 0, a, w, a, "rgba(46,29,14,0.48)", 1.3);
            line(g, 0, a + 1.3, w, a + 1.3, "rgba(255,224,165,0.14)", 1);
          }
        }
      }
      // 正面石砌
      for (var fx = 0; fx < w; fx += 34) {
        line(g, fx, topH, fx, h, "rgba(45,28,14,0.5)", 1.4);
        line(g, fx + 1.4, topH, fx + 1.4, h, "rgba(255,222,160,0.14)", 1);
      }
      line(g, 0, topH + (h - topH) * 0.48, w, topH + (h - topH) * 0.48, "rgba(45,28,14,0.45)", 1.3);
      // 风蚀缺口与裂纹
      crackLines(g, 4, 4, w - 8, topH - 8, 5, seed ^ 0x11, "rgba(38,23,11,0.55)", 1.2);
      crackLines(g, 4, topH + 3, w - 8, Math.max(4, h - topH - 6), 4, seed ^ 0x22, "rgba(35,22,12,0.48)", 1);
      // 青铜箍带
      bronzeBands(g, w, topH, horizontal, "#e0aa5c");
      // 日轮纹章
      if (len > 140) {
        var count = Math.max(1, Math.floor(len / 190));
        for (var s = 0; s < count; s += 1) {
          var pos = (s + 0.5) * len / count;
          if (horizontal) { sunDisc(g, pos, thick * 0.5, Math.min(9, thick * 0.22), "rgba(255,224,142,0.62)", 10, 0.62); }
          else { sunDisc(g, w * 0.5, pos, Math.min(9, w * 0.22), "rgba(255,224,142,0.62)", 10, 0.62); }
        }
      }
      // 苔藓与沙尘
      mossPatches(g, 2, topH - 18, w - 4, 18, Math.max(2, Math.round(w / 70)), seed ^ 0x33, 0.38);
      mossPatches(g, 2, h - 12, w - 4, 12, Math.max(2, Math.round(w / 55)), seed ^ 0x44, 0.48);
      g.fillStyle = "rgba(236,197,126,0.12)";
      g.fillRect(0, h - 4, w, 3);
    });
  }

  function ancientCourt(g, w, h, seed) {
    var rnd = rng(seed ^ 0xa11ce);
    atop(g, function () {
      // 大块砂岩板，错缝铺装
      var tileW = 150;
      var tileH = 104;
      for (var y = 0; y < h; y += tileH) {
        var offset = (Math.round(y / tileH) % 2) * tileW * 0.5;
        for (var x = -offset; x < w; x += tileW) {
          g.fillStyle = rnd() > 0.5 ? "rgba(255,230,170,0.035)" : "rgba(35,22,10,0.10)";
          g.fillRect(x + 3, y + 3, tileW - 6, tileH - 6);
          g.strokeStyle = "rgba(40,25,12,0.55)";
          g.lineWidth = 2;
          g.strokeRect(x + 1, y + 1, tileW - 2, tileH - 2);
          g.strokeStyle = "rgba(255,226,168,0.18)";
          g.lineWidth = 1;
          g.strokeRect(x + 3.5, y + 3.5, tileW - 7, tileH - 7);
          if (rnd() > 0.72) {
            g.strokeStyle = "rgba(46,29,14,0.5)";
            g.lineWidth = 1.2;
            g.beginPath();
            g.moveTo(x + 20 + rnd() * 30, y + 12);
            g.lineTo(x + 44 + rnd() * 20, y + 36 + rnd() * 20);
            g.lineTo(x + 34 + rnd() * 30, y + 66 + rnd() * 20);
            g.stroke();
          }
        }
      }
      // 星图镶嵌点线
      for (var i = 0; i < 14; i += 1) {
        var px = 80 + rnd() * (w - 160);
        var py = 80 + rnd() * (h - 160);
        g.strokeStyle = "rgba(255,214,128,0.22)";
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + 30 + rnd() * 50, py + (rnd() - 0.5) * 40);
        g.stroke();
        g.fillStyle = "rgba(255,226,150,0.5)";
        g.beginPath();
        g.arc(px, py, 2, 0, Math.PI * 2);
        g.fill();
      }
      // 黄沙 / 苔藓沿边
      mossPatches(g, 0, h - 40, w, 40, Math.max(3, Math.round(w / 150)), seed ^ 0x55, 0.34);
      g.fillStyle = "rgba(232,191,116,0.10)";
      g.fillRect(0, 0, w, 12);
      g.fillRect(0, h - 12, w, 12);
    });
    // 东南院日晷；北殿中央星图日轮
    var east = w < 700;
    if (east) {
      sunDisc(g, w * 0.5, h * 0.5, 86, "rgba(255,220,140,0.42)", 16, 0.72);
      g.save();
      g.fillStyle = "rgba(255,214,128,0.22)";
      g.beginPath();
      g.moveTo(w * 0.5, h * 0.5);
      g.lineTo(w * 0.5 + 22, h * 0.5 - 96);
      g.lineTo(w * 0.5 + 38, h * 0.5 - 20);
      g.closePath();
      g.fill();
      g.restore();
    } else {
      sunDisc(g, w * 0.5, h * 0.5, 78, "rgba(255,220,140,0.20)", 16, 0.6);
    }
  }

  // 阴暗地道：潮湿块石 / 锈铁箍 / 苔藓 / 水渍 / 矿灯。
  function darkWall(g, w, h, topH, seed) {
    var horizontal = w >= topH;
    var thick = horizontal ? topH : w;
    var len = horizontal ? w : topH;
    atop(g, function () {
      var rows = Math.max(2, Math.round(thick / 20));
      var rowH = thick / rows;
      for (var r = 0; r <= rows; r += 1) {
        line(g, 0, r * rowH, w, r * rowH, "rgba(7,12,9,0.62)", 1.6);
        line(g, 0, r * rowH + 1.6, w, r * rowH + 1.6, "rgba(190,210,180,0.10)", 1);
      }
      var step = 38;
      for (var i = 0; i < rows; i += 1) {
        var off = (i % 2) * step * 0.5;
        for (var a = off + step; a < len; a += step) {
          if (horizontal) { line(g, a, i * rowH, a, (i + 1) * rowH, "rgba(7,12,9,0.52)", 1.2); }
          else { line(g, 0, a, w, a, "rgba(7,12,9,0.52)", 1.2); }
        }
      }
      for (var fx = 0; fx < w; fx += 32) {
        line(g, fx, topH, fx, h, "rgba(6,10,8,0.55)", 1.4);
        line(g, fx + 1.4, topH, fx + 1.4, h, "rgba(180,205,175,0.09)", 1);
      }
      line(g, 0, topH + (h - topH) * 0.5, w, topH + (h - topH) * 0.5, "rgba(6,10,8,0.45)", 1.3);
      // 水渍流痕
      var rnd = rng(seed ^ 0xd0d0);
      for (var d = 0; d < Math.max(4, Math.round(w / 42)); d += 1) {
        var dx = rnd() * w;
        var dh = 6 + rnd() * Math.max(8, h - topH - 6);
        var dg = g.createLinearGradient(0, topH + 2, 0, topH + 2 + dh);
        dg.addColorStop(0, "rgba(12,28,25,0.42)");
        dg.addColorStop(1, "rgba(12,28,25,0)");
        g.fillStyle = dg;
        g.fillRect(dx, topH + 2, 2 + rnd() * 3, dh);
      }
      crackLines(g, 4, 4, w - 8, topH - 8, 5, seed ^ 0x66, "rgba(3,8,6,0.6)", 1.3);
      bronzeBands(g, w, topH, horizontal, "#9a6a3d");
      mossPatches(g, 2, topH - 16, w - 4, 16, Math.max(2, Math.round(w / 55)), seed ^ 0x77, 0.5);
      mossPatches(g, 2, h - 10, w - 4, 10, Math.max(2, Math.round(w / 50)), seed ^ 0x88, 0.52);
      // 矿灯：沿中心/边缘的小琥珀光点
      if (len > 90) {
        var lamps = Math.max(1, Math.floor(len / 150));
        for (var l = 0; l < lamps; l += 1) {
          var pos = (l + 0.5) * len / lamps;
          var lx = horizontal ? pos : w * 0.5;
          var ly = horizontal ? thick * 0.5 : pos;
          g.save();
          g.shadowColor = "rgba(255,170,70,0.9)";
          g.shadowBlur = 7;
          g.fillStyle = "rgba(255,211,130,0.92)";
          g.beginPath();
          g.arc(lx, ly, 2.2, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
      }
    });
  }

  function darkCourt(g, w, h, seed) {
    var rnd = rng(seed ^ 0xda4c);
    atop(g, function () {
      // 湿石板：大小不一的石块
      for (var y = 0; y < h; y += 86) {
        var offset = (Math.round(y / 86) % 2) * 52;
        for (var x = -offset; x < w; x += 104) {
          g.fillStyle = rnd() > 0.5 ? "rgba(190,215,195,0.035)" : "rgba(3,9,7,0.14)";
          g.fillRect(x + 2, y + 2, 100, 82);
          g.strokeStyle = "rgba(4,9,7,0.55)";
          g.lineWidth = 2;
          g.strokeRect(x + 1, y + 1, 102, 84);
          g.strokeStyle = "rgba(190,215,190,0.12)";
          g.lineWidth = 1;
          g.strokeRect(x + 3.5, y + 3.5, 97, 79);
        }
      }
      // 水洼反光
      for (var p = 0; p < Math.max(3, Math.round(w / 260)); p += 1) {
        var px = 60 + rnd() * (w - 120);
        var py = 60 + rnd() * (h - 120);
        var rx = 30 + rnd() * 34;
        var ry = rx * (0.35 + rnd() * 0.2);
        var wg = g.createRadialGradient(px, py, 2, px, py, rx);
        wg.addColorStop(0, "rgba(95,150,150,0.28)");
        wg.addColorStop(0.6, "rgba(40,90,92,0.16)");
        wg.addColorStop(1, "rgba(20,50,52,0)");
        g.fillStyle = wg;
        g.beginPath();
        g.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "rgba(180,225,220,0.20)";
        g.lineWidth = 1.2;
        g.beginPath();
        g.ellipse(px, py, rx * 0.6, ry * 0.5, 0, Math.PI * 0.1, Math.PI * 0.9);
        g.stroke();
      }
      // 矿轨：两条平行轨 + 枕木
      if (w > 500 && h > 380) {
        var railY = h * 0.72;
        for (var sx = 40; sx < w - 40; sx += 34) {
          g.fillStyle = "rgba(58,38,20,0.55)";
          g.fillRect(sx, railY - 13, 10, 26);
        }
        line(g, 24, railY - 8, w - 24, railY - 8, "rgba(28,32,30,0.9)", 4);
        line(g, 24, railY + 8, w - 24, railY + 8, "rgba(28,32,30,0.9)", 4);
        line(g, 24, railY - 9.6, w - 24, railY - 9.6, "rgba(190,205,195,0.28)", 1.2);
        line(g, 24, railY + 6.4, w - 24, railY + 6.4, "rgba(190,205,195,0.20)", 1.2);
      }
      // 铁格栅
      for (var gr = 0; gr < Math.max(2, Math.round(w / 360)); gr += 1) {
        var gx = 90 + rnd() * Math.max(20, w - 180);
        var gy = 70 + rnd() * Math.max(20, h - 140);
        g.fillStyle = "rgba(7,12,10,0.55)";
        g.fillRect(gx - 34, gy - 18, 68, 36);
        g.strokeStyle = "rgba(150,170,155,0.25)";
        g.lineWidth = 1.2;
        for (var bar = -30; bar <= 30; bar += 10) { line(g, gx + bar, gy - 18, gx + bar, gy + 18, "rgba(160,180,165,0.30)", 2); }
        g.strokeRect(gx - 34, gy - 18, 68, 36);
      }
      mossPatches(g, 0, h - 36, w, 36, Math.max(4, Math.round(w / 140)), seed ^ 0x99, 0.45);
    });
  }

  // 禁区密所：白搪瓷 / 不锈钢压条 / 黄黑警戒带 / 生物危害标 / 绿色收容管线。
  function labWall(g, w, h, topH, seed) {
    var horizontal = w >= topH;
    var len = horizontal ? w : topH;
    var thick = horizontal ? topH : w;
    atop(g, function () {
      // 搪瓷板缝
      var step = horizontal ? 74 : 52;
      for (var a = step; a < len; a += step) {
        if (horizontal) {
          line(g, a, 0, a, topH, "rgba(38,54,46,0.62)", 1.8);
          line(g, a + 1.8, 0, a + 1.8, topH, "rgba(255,255,255,0.45)", 1.2);
        } else {
          line(g, 0, a, w, a, "rgba(38,54,46,0.62)", 1.8);
          line(g, 0, a + 1.8, w, a + 1.8, "rgba(255,255,255,0.45)", 1.2);
        }
      }
      // 正面搪瓷板
      for (var fx = 0; fx < w; fx += 52) {
        line(g, fx, topH, fx, h, "rgba(38,54,46,0.55)", 1.6);
        line(g, fx + 1.6, topH, fx + 1.6, h, "rgba(255,255,255,0.35)", 1);
      }
      // 不锈钢压条
      if (horizontal) {
        line(g, 0, 4, w, 4, "rgba(220,235,230,0.55)", 2);
        line(g, 0, topH - 4, w, topH - 4, "rgba(45,62,55,0.55)", 2);
      } else {
        line(g, 4, 0, 4, topH, "rgba(220,235,230,0.55)", 2);
        line(g, w - 4, 0, w - 4, topH, "rgba(45,62,55,0.55)", 2);
      }
      // 收容管线（中心绿线）
      if (horizontal) {
        g.save();
        g.shadowColor = "rgba(130,255,170,0.8)";
        g.shadowBlur = 6;
        g.fillStyle = "rgba(190,255,205,0.8)";
        g.fillRect(4, topH / 2 - 1.2, w - 8, 2.4);
        g.restore();
      } else {
        g.save();
        g.shadowColor = "rgba(130,255,170,0.8)";
        g.shadowBlur = 6;
        g.fillStyle = "rgba(190,255,205,0.8)";
        g.fillRect(w / 2 - 1.2, 4, 2.4, topH - 8);
        g.restore();
      }
      // 黄黑警戒带
      hazardBand(g, 0, topH - 8, w, 5, 7, 0.62, "#ffd166");
      hazardBand(g, 0, h - 8, w, 5, 7, 0.58, "#ffd166");
      // 生物危害标
      if (len > 130) {
        var count = Math.max(1, Math.floor(len / 210));
        for (var s = 0; s < count; s += 1) {
          var px = (s + 0.5) * len / count;
          if (horizontal) { g.save(); g.globalAlpha = 0.42; g.translate(px, thick * 0.32); g.scale(0.62, 0.62); drawBiohazardMark(g, 0, 0, 18, "#c7ffd4", 0.9); g.restore(); }
          else { g.save(); g.globalAlpha = 0.42; g.translate(w * 0.5, px); g.scale(0.55, 0.55); drawBiohazardMark(g, 0, 0, 18, "#c7ffd4", 0.9); g.restore(); }
        }
      }
      speckle(g, 2, 2, w - 4, h - 4, 26, seed ^ 0xabc);
    });
  }

  function labCourt(g, w, h, seed) {
    var rnd = rng(seed ^ 0x1ab);
    atop(g, function () {
      for (var y = 0; y < h; y += 96) {
        for (var x = 0; x < w; x += 96) {
          g.fillStyle = rnd() > 0.5 ? "rgba(255,255,255,0.06)" : "rgba(30,48,40,0.06)";
          g.fillRect(x + 2, y + 2, 92, 92);
          g.strokeStyle = "rgba(35,52,45,0.5)";
          g.lineWidth = 1.6;
          g.strokeRect(x + 1, y + 1, 94, 94);
          g.strokeStyle = "rgba(255,255,255,0.38)";
          g.lineWidth = 1;
          g.strokeRect(x + 3, y + 3, 90, 90);
        }
      }
      // 警戒线
      hazardBand(g, 0, 12, w, 8, 9, 0.55, "#ffd166");
      hazardBand(g, 0, h - 20, w, 8, 9, 0.55, "#ffd166");
      // 绿色收容地沟
      g.fillStyle = "rgba(8,16,12,0.6)";
      g.fillRect(0, h * 0.5 - 8, w, 16);
      g.save();
      g.shadowColor = "rgba(130,255,170,0.65)";
      g.shadowBlur = 8;
      g.fillStyle = "rgba(180,255,200,0.55)";
      g.fillRect(0, h * 0.5 - 1.5, w, 3);
      g.restore();
      // 排水采样口
      for (var i = 0; i < Math.max(2, Math.round(w / 340)); i += 1) {
        var px = 80 + rnd() * Math.max(20, w - 160);
        var py = 70 + rnd() * Math.max(20, h - 160);
        g.fillStyle = "rgba(20,34,28,0.62)";
        g.beginPath();
        g.arc(px, py, 20, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "rgba(230,250,240,0.4)";
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(px, py, 20, 0, Math.PI * 2);
        g.stroke();
        for (var bar = -12; bar <= 12; bar += 6) { line(g, px + bar, py - 13, px + bar, py + 13, "rgba(190,220,205,0.32)", 1.5); }
      }
      // 生物危害地标
      g.save();
      g.globalAlpha = 0.32;
      g.translate(w * 0.5, h * 0.32);
      drawBiohazardMark(g, 0, 0, 28, "#b9ffd0", 0.9);
      g.restore();
    });
  }

  // 云端海洋：天蓝甲板 / 黄铜压条 / 罗盘 / 风纹 / 云影。
  function cloudWall(g, w, h, topH, seed) {
    var horizontal = w >= topH;
    var len = horizontal ? w : topH;
    var thick = horizontal ? topH : w;
    atop(g, function () {
      var step = horizontal ? 68 : 46;
      for (var a = step; a < len; a += step) {
        if (horizontal) {
          line(g, a, 0, a, topH, "rgba(22,46,62,0.52)", 1.6);
          line(g, a + 1.6, 0, a + 1.6, topH, "rgba(240,252,255,0.36)", 1);
        } else {
          line(g, 0, a, w, a, "rgba(22,46,62,0.52)", 1.6);
          line(g, 0, a + 1.6, w, a + 1.6, "rgba(240,252,255,0.36)", 1);
        }
      }
      for (var fx = 0; fx < w; fx += 58) {
        line(g, fx, topH, fx, h, "rgba(22,46,62,0.48)", 1.5);
        line(g, fx + 1.5, topH, fx + 1.5, h, "rgba(245,253,255,0.34)", 1);
      }
      // 黄铜压条
      line(g, 0, 3.2, w, 3.2, "rgba(244,200,118,0.72)", 2.6);
      line(g, 0, topH - 3.2, w, topH - 3.2, "rgba(86,60,28,0.62)", 2.2);
      line(g, 0, h - 4, w, h - 4, "rgba(244,200,118,0.55)", 2);
      // 天蓝能量槽
      if (horizontal) {
        g.save();
        g.shadowColor = "rgba(140,230,255,0.75)";
        g.shadowBlur = 6;
        g.fillStyle = "rgba(210,245,255,0.75)";
        g.fillRect(4, topH / 2 - 1.2, w - 8, 2.4);
        g.restore();
      }
      // 罗盘 / 风纹
      if (len > 150) {
        var count = Math.max(1, Math.floor(len / 230));
        for (var s = 0; s < count; s += 1) {
          var pos = (s + 0.5) * len / count;
          if (horizontal) { compassRose(g, pos, thick * 0.5, Math.min(11, thick * 0.25), "rgba(255,225,155,0.7)", 0.62); }
          else { compassRose(g, w * 0.5, pos, Math.min(11, w * 0.25), "rgba(255,225,155,0.7)", 0.62); }
        }
      }
      // 风纹卷线
      for (var wind = 0; wind < 5; wind += 1) {
        var wx = (wind + 0.5) * w / 5;
        var wy = topH * 0.28 + (wind % 2) * topH * 0.38;
        g.strokeStyle = "rgba(235,251,255,0.24)";
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(wx - 26, wy);
        g.bezierCurveTo(wx - 10, wy - 7, wx + 10, wy + 6, wx + 26, wy - 2);
        g.stroke();
      }
      speckle(g, 2, 2, w - 4, h - 4, 20, seed ^ 0xc10d);
    });
  }

  function cloudCourt(g, w, h, seed) {
    var rnd = rng(seed ^ 0xc10d);
    atop(g, function () {
      // 错缝天甲板
      var plankH = 62;
      for (var y = 0; y < h; y += plankH) {
        var off = (Math.round(y / plankH) % 2) * 92;
        for (var x = -off; x < w; x += 184) {
          g.fillStyle = rnd() > 0.5 ? "rgba(255,255,255,0.06)" : "rgba(18,44,60,0.06)";
          g.fillRect(x + 2, y + 2, 180, plankH - 4);
          g.strokeStyle = "rgba(20,44,60,0.52)";
          g.lineWidth = 1.6;
          g.strokeRect(x + 1, y + 1, 182, plankH - 2);
          g.strokeStyle = "rgba(246,253,255,0.36)";
          g.lineWidth = 1;
          g.strokeRect(x + 3.2, y + 3.2, 177.6, plankH - 6.4);
        }
      }
      // 黄铜压条
      line(g, 0, 10, w, 10, "rgba(242,197,116,0.6)", 3);
      line(g, 0, h - 10, w, h - 10, "rgba(242,197,116,0.6)", 3);
      line(g, 10, 0, 10, h, "rgba(242,197,116,0.5)", 2.4);
      line(g, w - 10, 0, w - 10, h, "rgba(242,197,116,0.5)", 2.4);
      // 云影
      for (var c = 0; c < Math.max(2, Math.round(w / 330)); c += 1) {
        var cx = 90 + rnd() * Math.max(30, w - 180);
        var cy = 80 + rnd() * Math.max(30, h - 160);
        var rx = 70 + rnd() * 60;
        var cg = g.createRadialGradient(cx, cy, 4, cx, cy, rx);
        cg.addColorStop(0, "rgba(240,252,255,0.16)");
        cg.addColorStop(0.6, "rgba(220,242,255,0.08)");
        cg.addColorStop(1, "rgba(220,242,255,0)");
        g.fillStyle = cg;
        g.beginPath();
        g.ellipse(cx, cy, rx, rx * 0.4, 0, 0, Math.PI * 2);
        g.fill();
      }
      // 风向流线
      for (var i = 0; i < 8; i += 1) {
        var wx = 70 + rnd() * (w - 140);
        var wy = 60 + rnd() * (h - 120);
        g.strokeStyle = "rgba(230,250,255,0.18)";
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(wx - 34, wy);
        g.bezierCurveTo(wx - 12, wy - 10, wx + 12, wy + 9, wx + 36, wy - 3);
        g.stroke();
      }
    });
    if (w < 700) { compassRose(g, w * 0.5, h * 0.5, 88, "rgba(255,224,150,0.62)", 0.78); }
    else { compassRose(g, w * 0.5, h * 0.5, 84, "rgba(255,224,150,0.34)", 0.62); }
  }

  // 寒霜前哨：冰封钢板 / 防滑格栅 / 积雪 / 冰裂 / 暖灯。
  function frostWall(g, w, h, topH, seed) {
    var horizontal = w >= topH;
    var len = horizontal ? w : topH;
    var thick = horizontal ? topH : w;
    atop(g, function () {
      var step = horizontal ? 64 : 44;
      for (var a = step; a < len; a += step) {
        if (horizontal) {
          line(g, a, 0, a, topH, "rgba(14,40,54,0.58)", 1.7);
          line(g, a + 1.7, 0, a + 1.7, topH, "rgba(238,252,255,0.42)", 1.1);
        } else {
          line(g, 0, a, w, a, "rgba(14,40,54,0.58)", 1.7);
          line(g, 0, a + 1.7, w, a + 1.7, "rgba(238,252,255,0.42)", 1.1);
        }
      }
      for (var fx = 0; fx < w; fx += 50) {
        line(g, fx, topH, fx, h, "rgba(14,40,54,0.52)", 1.6);
        line(g, fx + 1.6, topH, fx + 1.6, h, "rgba(238,252,255,0.36)", 1);
      }
      // 防滑格栅：在部分钢板区
      if (len > 90) {
        for (var gx = 18; gx < len - 30; gx += 94) {
          if (horizontal) {
            g.fillStyle = "rgba(10,32,44,0.55)";
            g.fillRect(gx, 7, 34, Math.max(8, topH - 14));
            for (var s = 0; s < 6; s += 1) { line(g, gx + 3 + s * 5.6, 9, gx + 3 + s * 5.6, topH - 9, "rgba(190,228,240,0.34)", 1.3); }
          } else {
            g.fillStyle = "rgba(10,32,44,0.55)";
            g.fillRect(6, gx, Math.max(8, w - 12), 26);
            for (var s2 = 0; s2 < 4; s2 += 1) { line(g, 8, gx + 4 + s2 * 6, w - 8, gx + 4 + s2 * 6, "rgba(190,228,240,0.34)", 1.3); }
          }
        }
      }
      // 冰蓝能量槽
      if (horizontal) {
        g.save();
        g.shadowColor = "rgba(140,230,255,0.85)";
        g.shadowBlur = 7;
        g.fillStyle = "rgba(220,248,255,0.85)";
        g.fillRect(4, topH / 2 - 1.4, w - 8, 2.8);
        g.restore();
      }
      // 冰裂纹 / 霜花
      crackLines(g, 4, 4, w - 8, topH - 8, 6, seed ^ 0xf005, "rgba(236,252,255,0.55)", 1.2);
      crackLines(g, 4, topH + 3, w - 8, Math.max(4, h - topH - 6), 4, seed ^ 0x1ce, "rgba(236,252,255,0.42)", 1);
      // 积雪：顶沿 + 正面上沿
      snowCap(g, 0, 0, w, seed ^ 0x5a0, 6);
      snowCap(g, 0, topH - 2, w, seed ^ 0x6b1, 5);
      icicleRow(g, 2, topH + 3, w - 4, seed ^ 0x1c1, Math.max(4, Math.round(w / 22)), "rgba(200,238,250,0.78)");
      speckle(g, 2, 2, w - 4, h - 4, 30, seed ^ 0xf057);
    });
  }

  function frostCourt(g, w, h, seed) {
    var rnd = rng(seed ^ 0xf057);
    atop(g, function () {
      // 冰封钢板
      for (var y = 0; y < h; y += 100) {
        var off = (Math.round(y / 100) % 2) * 70;
        for (var x = -off; x < w; x += 140) {
          g.fillStyle = rnd() > 0.5 ? "rgba(255,255,255,0.08)" : "rgba(12,42,58,0.08)";
          g.fillRect(x + 2, y + 2, 136, 96);
          g.strokeStyle = "rgba(12,38,52,0.55)";
          g.lineWidth = 1.8;
          g.strokeRect(x + 1, y + 1, 138, 98);
          g.strokeStyle = "rgba(242,253,255,0.44)";
          g.lineWidth = 1;
          g.strokeRect(x + 3.4, y + 3.4, 133.2, 93.2);
        }
      }
      // 防滑格栅
      for (var gx = 50; gx < w - 80; gx += 190) {
        for (var gy = 54; gy < h - 70; gy += 160) {
          if (rnd() > 0.5) {
            g.fillStyle = "rgba(10,32,44,0.5)";
            g.fillRect(gx, gy, 60, 26);
            for (var s = 0; s < 10; s += 1) { line(g, gx + 4 + s * 5.8, gy + 3, gx + 4 + s * 5.8, gy + 23, "rgba(200,235,245,0.36)", 1.3); }
            g.strokeStyle = "rgba(200,235,245,0.28)";
            g.lineWidth = 1.2;
            g.strokeRect(gx, gy, 60, 26);
          }
        }
      }
      // 冰裂
      crackLines(g, 10, 10, w - 20, h - 20, 14, seed ^ 0x1ce, "rgba(240,253,255,0.48)", 1.3);
      // 雪堆（沿北 / 西边）
      for (var i = 0; i < Math.max(4, Math.round(w / 180)); i += 1) {
        var sx = 30 + rnd() * Math.max(20, w - 60);
        var sy = 12 + rnd() * 22;
        var sg = g.createRadialGradient(sx, sy, 2, sx, sy, 44);
        sg.addColorStop(0, "rgba(240,252,255,0.52)");
        sg.addColorStop(1, "rgba(220,245,255,0)");
        g.fillStyle = sg;
        g.beginPath();
        g.ellipse(sx, sy, 44, 15, 0, 0, Math.PI * 2);
        g.fill();
      }
      // 暖灯反光
      for (var l = 0; l < 3; l += 1) {
        var lx = 100 + l * (w - 200) / 2;
        var ly = h * 0.72;
        var lg = g.createRadialGradient(lx, ly, 2, lx, ly, 80);
        lg.addColorStop(0, "rgba(255,178,98,0.18)");
        lg.addColorStop(1, "rgba(255,178,98,0)");
        g.fillStyle = lg;
        g.beginPath();
        g.ellipse(lx, ly, 80, 34, 0, 0, Math.PI * 2);
        g.fill();
      }
    });
  }

  function themeBreach(g, w, h, topH, themeId) {
    atop(g, function () {
      if (themeId === "ancientRuins") {
        g.strokeStyle = "rgba(255,110,70,0.7)";
        g.lineWidth = 1.8;
        for (var r = 0; r < 3; r += 1) {
          var cy = 36 + r * 42;
          g.beginPath();
          g.arc(w * 0.5, cy, 6, 0.2, Math.PI * 1.4);
          g.moveTo(w * 0.5 - 8, cy + 4);
          g.lineTo(w * 0.5 + 8, cy - 4);
          g.stroke();
        }
      } else if (themeId === "darkTunnel") {
        g.strokeStyle = "rgba(186,132,78,0.7)";
        g.lineWidth = 3;
        line(g, 3, 22, w - 3, 96, "rgba(160,108,60,0.72)", 3);
        line(g, w - 3, 22, 3, 96, "rgba(160,108,60,0.72)", 3);
        line(g, 4, 22, w - 4, 22, "rgba(205,160,100,0.55)", 2);
      } else if (themeId === "forbiddenLab") {
        g.save();
        g.globalAlpha = 0.6;
        g.translate(w * 0.5, h * 0.45);
        g.scale(0.8, 0.8);
        drawBiohazardMark(g, 0, 0, 18, "#ffe0b0", 0.9);
        g.restore();
        hazardBand(g, 0, 20, w, 6, 7, 0.7, "#ffd166");
      } else if (themeId === "cloudOcean") {
        g.strokeStyle = "rgba(250,232,190,0.7)";
        g.lineWidth = 2.4;
        for (var c = 0; c < 3; c += 1) {
          g.beginPath();
          g.moveTo(w * 0.5, 24 + c * 36);
          g.quadraticCurveTo(w * 0.5 + (c % 2 ? 14 : -14), 42 + c * 36, w * 0.5, 58 + c * 36);
          g.stroke();
        }
        compassRose(g, w * 0.5, 74, 9, "rgba(255,224,150,0.7)", 0.62);
      } else if (themeId === "frostOutpost") {
        snowCap(g, 0, 0, w, 0xfa11, 7);
        crackLines(g, 3, 6, w - 6, h - 12, 7, 0xf0a1, "rgba(255,248,235,0.65)", 1.6);
      }
    });
  }

  function themeCore(g, w, h, themeId) {
    var cx = w / 2;
    var cy = h * 0.47;
    atop(g, function () {
      if (themeId === "ancientRuins") {
        for (var x = 12; x < w; x += 46) { line(g, x, 0, x, h, "rgba(48,29,14,0.38)", 1.4); }
        for (var y = 26; y < h; y += 34) { line(g, 0, y, w, y, "rgba(48,29,14,0.32)", 1.2); }
        sunDisc(g, cx, cy, 78, "rgba(255,221,132,0.8)", 16, 0.78);
        radialGlow(g, cx, cy, 46, "#ffd97a", 0.35);
        crackLines(g, 6, 6, w - 12, h - 12, 5, 0xac01, "rgba(42,25,12,0.5)", 1.2);
        mossPatches(g, 2, h - 26, w - 4, 22, 3, 0xac02, 0.32);
      } else if (themeId === "darkTunnel") {
        for (var vx = 10; vx < w; vx += 28) { line(g, vx, h + 4, vx, h + 38, "rgba(5,8,6,0.55)", 1.6); }
        g.save();
        g.shadowColor = "rgba(255,130,60,0.9)";
        g.shadowBlur = 18;
        g.fillStyle = "rgba(255,150,70,0.48)";
        g.beginPath();
        g.arc(cx, cy, 40, 0, Math.PI * 2);
        g.fill();
        g.restore();
        g.strokeStyle = "rgba(255,180,100,0.55)";
        g.lineWidth = 2.2;
        for (var r = 0; r < 8; r += 1) {
          var a = r * Math.PI / 4;
          line(g, cx + Math.cos(a) * 54, cy + Math.sin(a) * 54, cx + Math.cos(a) * 68, cy + Math.sin(a) * 68, "rgba(255,176,92,0.45)", 2);
        }
        mossPatches(g, 4, h - 30, w - 8, 26, 4, 0xdc02, 0.42);
      } else if (themeId === "forbiddenLab") {
        for (var ex = 8; ex < w; ex += 42) { line(g, ex, 4, ex, h + 38, "rgba(40,60,52,0.38)", 1.5); }
        for (var ey = 16; ey < h; ey += 34) { line(g, 4, ey, w - 4, ey, "rgba(40,60,52,0.32)", 1.2); }
        g.save();
        g.shadowColor = "rgba(130,255,170,0.9)";
        g.shadowBlur = 18;
        g.strokeStyle = "rgba(200,255,215,0.85)";
        g.lineWidth = 6;
        g.beginPath();
        g.arc(cx, cy, 58, 0, Math.PI * 2);
        g.stroke();
        g.restore();
        hazardBand(g, w * 0.18, h + 22, w * 0.64, 6, 7, 0.6, "#ffd166");
        g.save();
        g.globalAlpha = 0.55;
        g.translate(w - 28, h + 22);
        g.scale(0.7, 0.7);
        drawBiohazardMark(g, 0, 0, 15, "#c8ffd6", 0.9);
        g.restore();
      } else if (themeId === "cloudOcean") {
        for (var px = 10; px < w; px += 54) { line(g, px, 0, px, h, "rgba(24,52,70,0.36)", 1.4); }
        compassRose(g, cx, cy, 82, "rgba(255,224,150,0.78)", 0.8);
        radialGlow(g, cx, cy, 50, "#a8edff", 0.32);
        g.strokeStyle = "rgba(236,250,255,0.42)";
        g.lineWidth = 2;
        for (var wv = 0; wv < 3; wv += 1) {
          g.beginPath();
          g.moveTo(w * 0.18, h * 0.18 + wv * 10);
          g.bezierCurveTo(w * 0.32, h * 0.08 + wv * 10, w * 0.42, h * 0.28 + wv * 10, w * 0.56, h * 0.18 + wv * 10);
          g.stroke();
        }
      } else if (themeId === "frostOutpost") {
        for (var fx = 8; fx < w; fx += 44) { line(g, fx, 4, fx, h + 38, "rgba(16,44,58,0.38)", 1.5); }
        crackLines(g, 8, 8, w - 16, h - 16, 10, 0xf0c1, "rgba(240,253,255,0.55)", 1.4);
        snowCap(g, 0, 0, w, 0xf0c2, 8);
        icicleRow(g, 4, 4, w - 8, 0xf0c3, 9, "rgba(205,240,252,0.78)");
        g.save();
        g.shadowColor = "rgba(130,220,255,0.9)";
        g.shadowBlur = 18;
        g.strokeStyle = "rgba(215,247,255,0.8)";
        g.lineWidth = 5;
        g.beginPath();
        g.arc(cx, cy, 60, 0, Math.PI * 2);
        g.stroke();
        g.restore();
        // 冰晶核心
        g.fillStyle = "rgba(225,250,255,0.26)";
        for (var k = 0; k < 6; k += 1) {
          var ka = k * Math.PI / 3 + Math.PI / 6;
          g.beginPath();
          g.moveTo(cx, cy);
          g.lineTo(cx + Math.cos(ka - 0.18) * 62, cy + Math.sin(ka - 0.18) * 62);
          g.lineTo(cx + Math.cos(ka + 0.18) * 62, cy + Math.sin(ka + 0.18) * 62);
          g.closePath();
          g.fill();
        }
      }
    });
  }

  function themePylon(g, w, h, themeId) {
    var cx = w / 2;
    var baseY = h * 0.52;
    atop(g, function () {
      if (themeId === "ancientRuins") {
        g.fillStyle = "rgba(186,148,94,0.62)";
        g.beginPath();
        g.moveTo(cx - 15, baseY + 4);
        g.lineTo(cx - 9, baseY - 60);
        g.lineTo(cx + 9, baseY - 60);
        g.lineTo(cx + 15, baseY + 4);
        g.closePath();
        g.fill();
        g.strokeStyle = "rgba(255,226,165,0.45)";
        g.lineWidth = 1.4;
        g.stroke();
        sunDisc(g, cx, baseY - 44, 9, "rgba(255,224,140,0.8)", 12, 0.82);
        g.strokeStyle = "rgba(70,42,18,0.55)";
        g.lineWidth = 1.2;
        line(g, cx - 11, baseY - 20, cx + 11, baseY - 20, "rgba(70,42,18,0.55)", 1.2);
      } else if (themeId === "darkTunnel") {
        // 铁笼矿灯：竖向铁条 + 顶环
        for (var bar = -2; bar <= 2; bar += 1) {
          line(g, cx + bar * 8, baseY - 54, cx + bar * 11, baseY + 2, "rgba(18,22,18,0.72)", 2.2);
          line(g, cx + bar * 8 + 1, baseY - 54, cx + bar * 11 + 1, baseY + 2, "rgba(200,180,130,0.28)", 1);
        }
        g.strokeStyle = "rgba(24,28,22,0.8)";
        g.lineWidth = 3;
        g.beginPath();
        g.ellipse(cx, baseY - 56, 20, 5, 0, 0, Math.PI * 2);
        g.stroke();
        g.strokeStyle = "rgba(255,180,90,0.42)";
        g.lineWidth = 1.2;
        g.beginPath();
        g.ellipse(cx, baseY - 56, 20, 5, 0, Math.PI, Math.PI * 1.6);
        g.stroke();
      } else if (themeId === "forbiddenLab") {
        g.fillStyle = "rgba(225,242,235,0.58)";
        g.beginPath();
        g.moveTo(cx - 13, baseY + 4);
        g.lineTo(cx - 7, baseY - 60);
        g.lineTo(cx + 7, baseY - 60);
        g.lineTo(cx + 13, baseY + 4);
        g.closePath();
        g.fill();
        g.strokeStyle = "rgba(40,60,52,0.55)";
        g.lineWidth = 1.4;
        g.stroke();
        hazardBand(g, cx - 12, baseY - 26, 24, 4, 5, 0.55, "#ffd166");
        g.save();
        g.shadowColor = "rgba(130,255,170,0.9)";
        g.shadowBlur = 10;
        g.fillStyle = "rgba(205,255,220,0.8)";
        g.beginPath();
        g.arc(cx, baseY - 48, 5.5, 0, Math.PI * 2);
        g.fill();
        g.restore();
      } else if (themeId === "cloudOcean") {
        g.fillStyle = "rgba(236,250,255,0.62)";
        g.beginPath();
        g.moveTo(cx - 13, baseY + 4);
        g.lineTo(cx - 7, baseY - 60);
        g.lineTo(cx + 7, baseY - 60);
        g.lineTo(cx + 13, baseY + 4);
        g.closePath();
        g.fill();
        g.strokeStyle = "rgba(130,92,42,0.6)";
        g.lineWidth = 1.4;
        g.stroke();
        compassRose(g, cx, baseY - 46, 11, "rgba(255,224,150,0.8)", 0.8);
      } else if (themeId === "frostOutpost") {
        g.fillStyle = "rgba(206,235,244,0.62)";
        g.beginPath();
        g.moveTo(cx - 13, baseY + 4);
        g.lineTo(cx - 7, baseY - 60);
        g.lineTo(cx + 7, baseY - 60);
        g.lineTo(cx + 13, baseY + 4);
        g.closePath();
        g.fill();
        g.strokeStyle = "rgba(238,253,255,0.65)";
        g.lineWidth = 1.3;
        g.stroke();
        snowCap(g, 3, 0, w - 6, 0xf0b1, 6);
        icicleRow(g, 5, 4, w - 10, 0xf0b2, 5, "rgba(215,246,255,0.8)");
      }
    });
  }

  function themeBeacon(g, w, h, themeId) {
    var cx = w / 2;
    atop(g, function () {
      if (themeId === "ancientRuins") {
        g.strokeStyle = "rgba(255,225,150,0.55)";
        g.lineWidth = 1.6;
        g.beginPath();
        g.arc(cx, h * 0.5, 15, 0, Math.PI * 2);
        g.stroke();
        sunDisc(g, cx, h * 0.5, 9, "rgba(255,224,140,0.65)", 10, 0.62);
        mossPatches(g, 3, h - 12, w - 6, 10, 3, 0xbea1, 0.5);
      } else if (themeId === "darkTunnel") {
        for (var s = 0; s < 3; s += 1) {
          line(g, 4 + s * 7, h * 0.5 + 3, 4 + s * 7, h + 20, "rgba(14,18,14,0.55)", 1.5);
          line(g, w - 4 - s * 7, h * 0.5 + 3, w - 4 - s * 7, h + 20, "rgba(14,18,14,0.55)", 1.5);
        }
        mossPatches(g, 3, h - 10, w - 6, 8, 3, 0xbea2, 0.55);
      } else if (themeId === "forbiddenLab") {
        g.fillStyle = "rgba(235,250,243,0.52)";
        g.beginPath();
        g.arc(cx, h * 0.5, 20, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "rgba(42,64,55,0.6)";
        g.lineWidth = 1.6;
        g.stroke();
        hazardBand(g, 4, h + 16, w - 8, 4, 5, 0.55, "#ffd166");
        g.save();
        g.shadowColor = "rgba(130,255,170,0.9)";
        g.shadowBlur = 10;
        g.strokeStyle = "rgba(205,255,220,0.85)";
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(cx - 7, h * 0.5);
        g.lineTo(cx + 7, h * 0.5);
        g.moveTo(cx, h * 0.5 - 7);
        g.lineTo(cx, h * 0.5 + 7);
        g.stroke();
        g.restore();
      } else if (themeId === "cloudOcean") {
        g.fillStyle = "rgba(238,251,255,0.6)";
        g.beginPath();
        g.arc(cx, h * 0.5, 20, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "rgba(130,92,42,0.55)";
        g.lineWidth = 1.6;
        g.stroke();
        compassRose(g, cx, h * 0.5, 10, "rgba(255,224,150,0.7)", 0.62);
        g.strokeStyle = "rgba(240,252,255,0.42)";
        g.lineWidth = 1.6;
        for (var c = 0; c < 2; c += 1) {
          g.beginPath();
          g.moveTo(4, h * 0.32 + c * 14);
          g.bezierCurveTo(12, h * 0.26 + c * 14, 20, h * 0.38 + c * 14, 28, h * 0.32 + c * 14);
          g.stroke();
        }
      } else if (themeId === "frostOutpost") {
        snowCap(g, 0, 0, w, 0xbea3, 6);
        icicleRow(g, 4, 4, w - 8, 0xbea4, 6, "rgba(215,246,255,0.8)");
        crackLines(g, 4, 8, w - 8, h - 12, 4, 0xbea5, "rgba(240,253,255,0.5)", 1.2);
        radialGlow(g, cx, h * 0.62, 24, "#ffb266", 0.22);
      }
    });
  }

  function themeWinch(g, w, h, themeId) {
    atop(g, function () {
      if (themeId === "ancientRuins") {
        g.fillStyle = "rgba(122,78,38,0.62)";
        roundRectPath(g, 10, 9, 26, 17, 4);
        g.fill();
        g.strokeStyle = "rgba(255,220,160,0.36)";
        g.lineWidth = 1;
        for (var wrap = 14; wrap < 34; wrap += 3) { line(g, wrap, 11, wrap + 1, 24, "rgba(50,28,12,0.55)", 1.2); }
        g.strokeStyle = "rgba(255,224,150,0.5)";
        g.lineWidth = 1.2;
        g.beginPath();
        g.arc(35, 9, 9, 0, Math.PI * 2);
        g.stroke();
      } else if (themeId === "darkTunnel") {
        g.fillStyle = "rgba(98,62,32,0.6)";
        roundRectPath(g, 10, 9, 26, 17, 4);
        g.fill();
        for (var wrap2 = 13; wrap2 < 34; wrap2 += 4) { line(g, wrap2, 11, wrap2 + 1, 24, "rgba(30,18,10,0.62)", 1.3); }
        g.strokeStyle = "rgba(190,120,66,0.55)";
        g.lineWidth = 1.6;
        g.beginPath();
        g.arc(35, 9, 9, 0, Math.PI * 2);
        g.stroke();
        mossPatches(g, 3, h - 6, w - 6, 8, 2, 0x31c6, 0.42);
      } else if (themeId === "forbiddenLab") {
        g.fillStyle = "rgba(214,235,230,0.58)";
        roundRectPath(g, 10, 9, 26, 17, 4);
        g.fill();
        g.strokeStyle = "rgba(42,60,55,0.55)";
        g.lineWidth = 1.2;
        for (var wrap3 = 14; wrap3 < 34; wrap3 += 3) { line(g, wrap3, 11, wrap3 + 1, 24, "rgba(42,60,55,0.45)", 1); }
        g.fillStyle = "rgba(255,205,120,0.62)";
        g.beginPath();
        g.arc(35, 9, 7, 0, Math.PI * 2);
        g.fill();
      } else if (themeId === "cloudOcean") {
        g.fillStyle = "rgba(238,250,255,0.55)";
        roundRectPath(g, 10, 9, 26, 17, 4);
        g.fill();
        g.strokeStyle = "rgba(255,224,150,0.7)";
        g.lineWidth = 2;
        g.beginPath();
        g.arc(35, 9, 8, 0, Math.PI * 2);
        g.stroke();
        for (var blade = 0; blade < 4; blade += 1) {
          var ba = blade * Math.PI / 2 + 0.4;
          line(g, 35, 9, 35 + Math.cos(ba) * 12, 9 + Math.sin(ba) * 12, "rgba(255,224,150,0.62)", 2.2);
        }
      } else if (themeId === "frostOutpost") {
        g.fillStyle = "rgba(210,236,245,0.55)";
        roundRectPath(g, 10, 9, 26, 17, 4);
        g.fill();
        snowCap(g, 3, 0, w - 6, 0x31c7, 5);
        g.strokeStyle = "rgba(236,252,255,0.7)";
        g.lineWidth = 1.2;
        g.beginPath();
        g.arc(35, 9, 8, 0, Math.PI * 2);
        g.stroke();
      }
    });
  }

  function themeGateFrame(g, w, h, themeId) {
    atop(g, function () {
      if (themeId === "ancientRuins") {
        for (var y = 16; y < h; y += 26) {
          line(g, 0, y, 14, y, "rgba(48,29,14,0.5)", 1.2);
          line(g, w - 14, y, w, y, "rgba(48,29,14,0.5)", 1.2);
        }
        line(g, 14, 0, 14, h, "rgba(255,226,165,0.3)", 1.2);
        line(g, w - 14, 0, w - 14, h, "rgba(255,226,165,0.3)", 1.2);
        sunDisc(g, w * 0.5, -14, 8, "rgba(255,224,140,0.85)", 12, 0.82);
        bronzeBands(g, w, h, true, "#e0aa5c");
      } else if (themeId === "darkTunnel") {
        for (var y2 = 12; y2 < h; y2 += 24) {
          line(g, 0, y2, 14, y2, "rgba(5,8,6,0.6)", 1.4);
          line(g, w - 14, y2, w, y2, "rgba(5,8,6,0.6)", 1.4);
        }
        // 吊闸竖条
        for (var bar = 18; bar < w - 18; bar += 9) {
          line(g, bar, -18, bar, -6, "rgba(18,20,16,0.78)", 2.4);
          line(g, bar + 1, -18, bar + 1, -6, "rgba(205,180,120,0.25)", 1);
        }
        g.save();
        g.shadowColor = "rgba(255,170,70,0.9)";
        g.shadowBlur = 8;
        g.fillStyle = "rgba(255,205,120,0.9)";
        g.beginPath();
        g.arc(w * 0.5, 8, 2.6, 0, Math.PI * 2);
        g.fill();
        g.restore();
      } else if (themeId === "forbiddenLab") {
        for (var y3 = 14; y3 < h; y3 += 28) {
          line(g, 2, y3, 12, y3, "rgba(40,60,52,0.45)", 1.2);
          line(g, w - 12, y3, w - 2, y3, "rgba(40,60,52,0.45)", 1.2);
        }
        hazardBand(g, 0, h - 10, 14, 6, 5, 0.6, "#ffd166");
        hazardBand(g, w - 14, h - 10, 14, 6, 5, 0.6, "#ffd166");
        g.save();
        g.shadowColor = "rgba(130,255,170,0.9)";
        g.shadowBlur = 8;
        g.fillStyle = "rgba(205,255,220,0.9)";
        g.beginPath();
        g.arc(w * 0.5, -12, 2.4, 0, Math.PI * 2);
        g.fill();
        g.restore();
      } else if (themeId === "cloudOcean") {
        line(g, 14, 0, 14, h, "rgba(255,224,150,0.55)", 1.4);
        line(g, w - 14, 0, w - 14, h, "rgba(255,224,150,0.55)", 1.4);
        compassRose(g, w * 0.5, -13, 7, "rgba(255,224,150,0.85)", 0.82);
        line(g, 0, -17, w, -17, "rgba(255,224,150,0.55)", 1.6);
      } else if (themeId === "frostOutpost") {
        snowCap(g, 0, -19, w, 0x6a7e, 6);
        icicleRow(g, 2, -14, w - 4, 0x6a7f, Math.max(4, Math.round(w / 18)), "rgba(215,246,255,0.82)");
        line(g, 14, 0, 14, h, "rgba(230,250,255,0.55)", 1.2);
        line(g, w - 14, 0, w - 14, h, "rgba(230,250,255,0.55)", 1.2);
      }
    });
  }

  function themeGateLeafPalette(themeId) {
    if (themeId === "ancientRuins") { return { top0: "#9a7d4c", top1: "#6b5330", front0: "#5b4322", front1: "#21160b", accent: "#ffd166" }; }
    if (themeId === "darkTunnel") { return { top0: "#4b4a3d", top1: "#2a2b24", front0: "#2a2b24", front1: "#0a0c0a", accent: "#ffb24d" }; }
    if (themeId === "forbiddenLab") { return { top0: "#c8d8cf", top1: "#7f978c", front0: "#8da196", front1: "#25352f", accent: "#b8ffcf" }; }
    if (themeId === "cloudOcean") { return { top0: "#e8f5fb", top1: "#9db9c8", front0: "#7c98a8", front1: "#233744", accent: "#ffd166" }; }
    if (themeId === "frostOutpost") { return { top0: "#c9e4ee", top1: "#7fa4b4", front0: "#6d91a0", front1: "#182c36", accent: "#9de5ff" }; }
    return null;
  }

  // ---------------------------------------------------------------- 血条
  function drawBar(context, structure, color, label, liftScreen, liftFlat) {
    if (!structure || !structure.alive || !isFinite(structure.maxHealth) || structure.maxHealth <= 0) { return; }
    var width = Math.max(56, Math.min(118, structure.width + 14));
    var pitched = Boolean(TankGame.View && TankGame.View.isPitched && TankGame.View.isPitched());
    var lift = liftScreen === undefined ? LIFT : liftScreen;
    if (!pitched && liftFlat !== undefined) { lift = liftFlat; }
    var ratio = Math.max(0, Math.min(1, structure.health / structure.maxHealth));
    context.save();
    // 血条与文字是竖直 UI：锚在顶面北沿，抵消 2.5D 压扁；2D 下 billboard 是空操作。
    context.translate(structure.x, structure.y - structure.height / 2);
    if (TankGame.View && TankGame.View.billboard) { TankGame.View.billboard(context); }
    var x = -width / 2;
    var y = -lift - 17;
    context.fillStyle = "rgba(3, 12, 17, 0.86)";
    context.fillRect(x - 1, y - 1, width + 2, 8);
    context.fillStyle = color || "#69dcff";
    context.fillRect(x, y, width * ratio, 6);
    context.strokeStyle = "rgba(210, 248, 255, 0.68)";
    context.lineWidth = 1;
    context.strokeRect(x - 0.5, y - 0.5, width + 1, 7);
    if (label) {
      context.fillStyle = "rgba(231, 250, 255, 0.9)";
      context.font = "700 11px 'Microsoft YaHei', 'PingFang SC', sans-serif";
      context.textAlign = "center";
      context.textBaseline = "bottom";
      context.fillText(label, 0, y - 4);
    }
    context.restore();
  }

  // ---------------------------------------------------------------- 动态烟雾
  function smoke(context, x, y, time, count, scale) {
    context.save();
    for (var i = 0; i < count; i += 1) {
      var ph = (time * 0.3 + i * 0.31) % 1;
      context.globalAlpha = (1 - ph) * 0.22;
      context.fillStyle = "#77736a";
      context.beginPath();
      context.arc(x + Math.sin(time * 1.3 + i * 1.7) * 5 * scale, y - ph * 34 * scale, (4 + ph * 9) * scale, 0, Math.PI * 2);
      context.fill();
    }
    context.restore();
  }

  function drawDestroyedRemains(context, structure) {
    var time = now();
    drawShadow(context, structure);
    context.save();
    var w = structure.width;
    var h = structure.height;
    var left = structure.x - w / 2;
    var top = structure.y - h / 2;
    context.fillStyle = "#181d1e";
    context.strokeStyle = "rgba(122,116,106,0.5)";
    context.lineWidth = 1.6;
    context.beginPath();
    context.moveTo(left + 2, top + h - LIFT + 4);
    context.lineTo(left + 5, top + h - LIFT - 8);
    context.lineTo(left + w * 0.38, top + h - LIFT - 2);
    context.lineTo(left + w * 0.6, top + h - LIFT - 12);
    context.lineTo(left + w - 4, top + h - LIFT - 3);
    context.lineTo(left + w - 2, top + h - LIFT + 4);
    context.closePath();
    context.fill();
    context.stroke();
    context.fillStyle = "rgba(8,8,7,0.55)";
    context.beginPath();
    context.ellipse(structure.x, top + h - LIFT + 4, w * 0.62, 7, 0, 0, Math.PI * 2);
    context.fill();
    context.restore();
    smoke(context, structure.x - 6, top + h - LIFT - 10, time, 3, 1);
  }

  // 兼容旧的阴影函数（被 drawDestroyedRemains 使用）
  function drawShadow(context, structure) {
    context.save();
    context.fillStyle = "rgba(0, 0, 0, 0.34)";
    context.fillRect(structure.x - structure.width / 2 + 8, structure.y + structure.height / 2 - 5,
      structure.width + 4, Math.max(10, structure.height * 0.42));
    context.restore();
  }

  // ---------------------------------------------------------------- 各结构绘制入口
  function drawCore(context, citadel, structure) {
    var shielded = citadel.pylon && citadel.pylon.alive && structure.alive;
    var time = now();
    if (shielded) {
      context.save();
      var pulse = 0.5 + Math.sin(time * 3.2) * 0.12;
      context.globalAlpha = (structure.shieldFlash > 0 ? 0.55 : 0.22) + pulse * 0.18;
      var shieldGrad = context.createRadialGradient(structure.x, structure.y, 40, structure.x, structure.y, 155);
      shieldGrad.addColorStop(0, "rgba(89, 222, 255, 0.05)");
      shieldGrad.addColorStop(0.7, "rgba(89, 222, 255, 0.20)");
      shieldGrad.addColorStop(1, "rgba(89, 222, 255, 0)");
      context.fillStyle = shieldGrad;
      context.beginPath();
      context.arc(structure.x, structure.y, 155, 0, Math.PI * 2);
      context.fill();
      context.globalAlpha = structure.shieldFlash > 0 ? 1 : 0.78;
      context.strokeStyle = "#69e6ff";
      context.lineWidth = structure.shieldFlash > 0 ? 4.5 : 2.5;
      context.setLineDash([13, 9]);
      context.lineDashOffset = -time * 22;
      context.beginPath();
      context.arc(structure.x, structure.y, 155, 0, Math.PI * 2);
      context.stroke();
      context.setLineDash([]);
      context.globalAlpha = 0.8;
      context.strokeStyle = "#bff7ff";
      context.lineWidth = 1.3;
      context.beginPath();
      context.arc(structure.x, structure.y, 143, time * 0.35, time * 0.35 + Math.PI * 1.35);
      context.stroke();
      context.restore();
    }
    var left = structure.x - structure.width / 2;
    var top = structure.y - structure.height / 2 - pitchedLift(44);
    renderArt(context, "core:" + (structure.alive ? "alive" : "dead"), structure.width, structure.height, 44, 70,
      structure.alive ? paintCore : paintCoreDead, left, top, structure);
    if (structure.alive) {
      var cy = top + structure.height * 0.47;
      var coreTheme = activeTheme();
      context.save();
      context.globalCompositeOperation = "lighter";
      var glowPulse = 0.5 + Math.sin(time * 3.2) * 0.5;
      var gr = context.createRadialGradient(structure.x, cy, 4, structure.x, cy, 58);
      gr.addColorStop(0, "rgba(" + coreTheme.coreRgb + "," + (0.18 + glowPulse * 0.16).toFixed(3) + ")");
      gr.addColorStop(1, "rgba(" + coreTheme.coreOuterRgb + ",0)");
      context.fillStyle = gr;
      context.beginPath();
      context.arc(structure.x, cy, 58, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = "rgba(" + coreTheme.coreRgb + ",0.5)";
      context.lineWidth = 2;
      context.setLineDash([10, 8]);
      context.lineDashOffset = -time * 18;
      context.beginPath();
      context.arc(structure.x, cy, 32, 0, Math.PI * 2);
      context.stroke();
      context.setLineDash([]);
      context.restore();
    } else {
      smoke(context, structure.x, top + structure.height * 0.4, time, 3, 1.2);
    }
    drawBar(context, structure, structure.alive ? (shielded ? "#69dcff" : "#ffd166") : "#777777",
      shielded ? "核心 · 护盾在线" : (structure.alive ? "核心" : "核心已毁"), 44, 32);
  }

  function drawPylon(context, citadel, structure) {
    var time = now();
    var left = structure.x - structure.width / 2;
    var top = structure.y - structure.height / 2 - pitchedLift(38);
    renderArt(context, "pylon:" + (structure.alive ? "alive" : "dead"), structure.width, structure.height, 38, 96,
      structure.alive ? paintPylon : paintPylonDead, left, top, structure);
    if (structure.alive) {
      var orbX = structure.x;
      var orbY = top - 31;
      var orbTheme = activeTheme();
      var pulse = 0.5 + Math.sin(time * 4.2) * 0.5;
      // 浮空等离子球是竖直光效：billboard 保持正圆；下面的范围环仍按地面压扁。
      billboardAt(context, orbX, orbY, function (g) {
        g.save();
        g.globalCompositeOperation = "lighter";
        var gr = g.createRadialGradient(0, 0, 2, 0, 0, 28);
        gr.addColorStop(0, "rgba(" + orbTheme.coreRgb + "," + (0.34 + pulse * 0.24).toFixed(3) + ")");
        gr.addColorStop(1, "rgba(" + orbTheme.coreOuterRgb + ",0)");
        g.fillStyle = gr;
        g.beginPath();
        g.arc(0, 0, 28, 0, Math.PI * 2);
        g.fill();
        g.restore();
      });
      context.save();
      context.globalCompositeOperation = "lighter";
      context.strokeStyle = "rgba(" + orbTheme.coreOuterRgb + "," + (0.16 + pulse * 0.10).toFixed(3) + ")";
      context.lineWidth = 3;
      context.beginPath();
      context.ellipse(structure.x, structure.y + 8, 40, 40, 0, 0, Math.PI * 2);
      context.stroke();
      context.restore();
    } else {
      smoke(context, structure.x, top + structure.height * 0.6, time, 3, 0.9);
    }
    drawBar(context, structure, structure.alive ? "#69dcff" : "#777777", structure.alive ? "供能塔" : "供能塔已毁", 46, 66);
  }

  function drawRepairBeacon(context, structure) {
    var time = now();
    var left = structure.x - structure.width / 2;
    var top = structure.y - structure.height / 2 - pitchedLift(26);
    renderArt(context, "beacon:" + (structure.alive ? "alive" : "dead"), structure.width, structure.height, 26, 96,
      structure.alive ? paintBeacon : paintBeaconDead, left, top, structure);
    if (structure.alive) {
      var pulse = 0.5 + Math.sin(time * 3.4) * 0.5;
      billboardAt(context, structure.x, top - 34, function (g) {
        g.save();
        g.globalCompositeOperation = "lighter";
        var gr = g.createRadialGradient(0, 0, 2, 0, 0, 24);
        gr.addColorStop(0, "rgba(140,250,190," + (0.24 + pulse * 0.22).toFixed(3) + ")");
        gr.addColorStop(1, "rgba(100,230,160,0)");
        g.fillStyle = gr;
        g.beginPath();
        g.arc(0, 0, 24, 0, Math.PI * 2);
        g.fill();
        g.restore();
      });
      context.save();
      context.globalCompositeOperation = "lighter";
      context.strokeStyle = "rgba(140,240,185," + (0.14 + pulse * 0.12).toFixed(3) + ")";
      context.lineWidth = 2.4;
      context.beginPath();
      context.ellipse(structure.x, structure.y + 6, 34, 34, 0, 0, Math.PI * 2);
      context.stroke();
      context.restore();
    } else {
      smoke(context, structure.x, top + structure.height * 0.5, time, 2, 0.8);
    }
    drawBar(context, structure, structure.alive ? "#8ee8b9" : "#777777", structure.alive ? "维修信标" : "维修信标已毁", 40, 62);
  }

  function drawWinch(context, structure) {
    var time = now();
    var left = structure.x - structure.width / 2;
    var top = structure.y - structure.height / 2 - pitchedLift(18);
    renderArt(context, "winch:" + (structure.alive ? "alive" : "dead"), structure.width, structure.height, 18, 32,
      structure.alive ? paintWinch : paintWinchDead, left, top, structure);
    if (structure.alive) {
      // 齿轮转动高光
      context.save();
      context.translate(left + 35, top + 9);
      context.rotate(time * 0.8);
      context.strokeStyle = "rgba(255,225,160,0.55)";
      context.lineWidth = 1.6;
      context.beginPath();
      context.arc(0, 0, 4.2, 0.2, 1.8);
      context.stroke();
      context.restore();
    }
    drawBar(context, structure, structure.alive ? "#ffd166" : "#777777", structure.alive ? "绞盘" : "绞盘已毁", 18, 40);
  }

  function drawBreach(context, structure) {
    var time = now();
    var left = structure.x - structure.width / 2;
    var top = structure.y - structure.height / 2 - pitchedLift(LIFT);
    renderArt(context, "breach:" + (structure.alive ? "alive" : "dead"), structure.width, structure.height, LIFT, 28,
      structure.alive ? paintBreach : paintBreachDead, left, top, structure);
    if (structure.alive) {
      context.save();
      context.globalCompositeOperation = "lighter";
      var pulse = 0.5 + Math.sin(time * 5) * 0.5;
      var cy = top + structure.height * 0.5;
      var gr = context.createRadialGradient(structure.x, cy, 2, structure.x, cy, 60);
      gr.addColorStop(0, "rgba(255,120,80," + (0.10 + pulse * 0.10).toFixed(3) + ")");
      gr.addColorStop(1, "rgba(255,90,60,0)");
      context.fillStyle = gr;
      context.beginPath();
      context.arc(structure.x, cy, 60, 0, Math.PI * 2);
      context.fill();
      context.restore();
      // 闪烁的炸药灯
      [22, 58, 94].forEach(function (cyOff, index) {
        if (Math.sin(time * 5 + index * 1.7) > 0.1) {
          context.save();
          context.shadowColor = "rgba(255,90,60,0.95)";
          context.shadowBlur = 8;
          context.fillStyle = "#ffb39c";
          context.beginPath();
          context.arc(structure.x, top + cyOff, 2.6, 0, Math.PI * 2);
          context.fill();
          context.restore();
        }
      });
    } else {
      smoke(context, structure.x, top + structure.height * 0.35, time, 4, 1);
    }
    drawBar(context, structure, "#ff9d72", "西侧爆破点", 32, 32);
  }

  function drawGate(context, citadel, structure) {
    var left = structure.x - structure.width / 2;
    var top = structure.y - structure.height / 2 - pitchedLift(LIFT);
    renderArt(context, "gateFrame", structure.width, structure.height, LIFT, 32, paintGateFrame, left, top, structure);
    var closed = structure.state === "closed" || structure.state === "opening";
    if (closed) {
      var progress = structure.state === "opening"
        ? clamp(1 - structure.stateTimer / structure.openDuration, 0, 1) : 0;
      var slide = progress * 20;
      var leafW = (structure.width - 28) / 2;
      var pitched = Boolean(TankGame.View && TankGame.View.isPitched && TankGame.View.isPitched());
      if (pitched) {
        // 门扇顶面：随地面压扁，clip 只取 paintGateLeaf 的上半段（顶面）。
        context.save();
        context.beginPath();
        context.rect(left + 14, top, structure.width - 28, structure.height);
        context.clip();
        context.globalAlpha = 1 - progress * 0.3;
        paintGateLeaf(context, left + 14 - slide, top, leafW, structure.height, 1, progress);
        paintGateLeaf(context, left + 14 + leafW + slide, top, leafW, structure.height, -1, progress);
        context.restore();
        // 门扇正面：竖直面，billboard 抵消压扁；只取 paintGateLeaf 的下半段（立面）。
        context.save();
        context.translate(0, top + structure.height + LIFT / TankGame.View.k);
        context.scale(1, 1 / TankGame.View.k);
        context.beginPath();
        context.rect(left + 14, -LIFT, structure.width - 28, LIFT);
        context.clip();
        context.globalAlpha = 1 - progress * 0.3;
        paintGateLeaf(context, left + 14 - slide, -LIFT - structure.height, leafW, structure.height, 1, progress);
        paintGateLeaf(context, left + 14 + leafW + slide, -LIFT - structure.height, leafW, structure.height, -1, progress);
        context.restore();
      } else {
        context.save();
        context.beginPath();
        context.rect(left + 14, top - 4, structure.width - 28, structure.height + LIFT + 8);
        context.clip();
        context.globalAlpha = 1 - progress * 0.3;
        paintGateLeaf(context, left + 14 - slide, top, leafW, structure.height, 1, progress);
        paintGateLeaf(context, left + 14 + leafW + slide, top, leafW, structure.height, -1, progress);
        context.restore();
      }
      drawBar(context, structure, "#ffc46b", structure.state === "opening" ? "正门 · 开启中" : "正门", 32, 46);
    } else {
      // 开启后门洞里的引导灯呼吸
      var time = now();
      context.save();
      context.globalAlpha = 0.5 + Math.sin(time * 3) * 0.2;
      context.fillStyle = "rgba(255,214,140,0.55)";
      for (var i = 0; i < 3; i += 1) {
        context.fillRect(left + 28 + i * 16, top + 4, 8, 2);
      }
      context.restore();
    }
  }

  function wallSeed(id, width, height) {
    var seed = 0;
    if (id) {
      for (var i = 0; i < id.length; i += 1) {
        seed = (Math.imul(seed, 31) + id.charCodeAt(i)) | 0;
      }
    }
    return seed ^ Math.round(width * 131 + height * 977);
  }

  function drawWall(context, structure) {
    var left = structure.x - structure.width / 2;
    var top = structure.y - structure.height / 2 - pitchedLift(LIFT);
    var key = "wall:" + (structure.id || "wall") + ":" + structure.width + "x" + structure.height;
    var seed = wallSeed(structure.id, structure.width, structure.height);
    renderArt(context, key, structure.width, structure.height, LIFT, 14, function (g, w, h) {
      paintWall(g, w, h, seed);
    }, left, top, structure);
  }

  function drawGenericBlock(context, structure) {
    var left = structure.x - structure.width / 2;
    var top = structure.y - structure.height / 2 - pitchedLift(LIFT);
    context.save();
    drawShadow(context, structure);
    context.fillStyle = "#1d3841";
    context.fillRect(left, top, structure.width, structure.height);
    context.fillStyle = "#10242b";
    context.fillRect(left, top + structure.height - LIFT, structure.width, LIFT);
    context.strokeStyle = "#74e2f6";
    context.lineWidth = 2;
    context.strokeRect(left + 1, top + 1, structure.width - 2, structure.height - 2);
    context.restore();
  }

  function drawStructure(context, citadel, structure) {
    return withTheme(citadel && citadel.environmentId, function () {
      if (structure === citadel.core) { drawCore(context, citadel, structure); return; }
      if (structure === citadel.gate) { drawGate(context, citadel, structure); return; }
      if (structure === citadel.breach) { drawBreach(context, structure); return; }
      if (structure === citadel.winch) { drawWinch(context, structure); return; }
      if (structure === citadel.pylon) { drawPylon(context, citadel, structure); return; }
      if (structure === citadel.repairBeacon) { drawRepairBeacon(context, structure); return; }
      if (structure.id && String(structure.id).indexOf("wall") === 0) { drawWall(context, structure); return; }
      drawGenericBlock(context, structure);
    });
  }

  // ---------------------------------------------------------------- 庭院地面
  function paintCourt(g, w, h, seed, east) {
    g.save();
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    var base = g.createLinearGradient(0, 0, 0, h);
    base.addColorStop(0, "#17343f");
    base.addColorStop(0.5, "#112b34");
    base.addColorStop(1, "#0b1e25");
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);

    // 装甲地板
    var cell = 120;
    var cols = Math.ceil(w / cell);
    var rows = Math.ceil(h / cell);
    for (var row = 0; row < rows; row += 1) {
      for (var col = 0; col < cols; col += 1) {
        var x = col * cell;
        var y = row * cell;
        var cw = Math.min(cell, w - x);
        var ch = Math.min(cell, h - y);
        var n = hash(col, row, seed ^ 0x77);
        g.fillStyle = n > 0.5 ? "rgba(255,255,255,0.016)" : "rgba(0,0,0,0.07)";
        g.fillRect(x + 2, y + 2, cw - 4, ch - 4);
        // 板缝
        g.fillStyle = "rgba(2,9,12,0.55)";
        g.fillRect(x, y, cw, 1.6);
        g.fillRect(x, y, 1.6, ch);
        g.fillStyle = "rgba(140,210,225,0.10)";
        g.fillRect(x + 2, y + 1.6, cw - 4, 1);
        g.fillRect(x + 1.6, y + 2, 1, ch - 4);
        // 角铆钉
        if (n > 0.35) {
          bolt(g, x + 9, y + 9, 1.6);
          bolt(g, x + cw - 9, y + 9, 1.6);
          bolt(g, x + 9, y + ch - 9, 1.6);
          bolt(g, x + cw - 9, y + ch - 9, 1.6);
        }
        // 圆形检修舱盖
        if (n > 0.86) {
          var hatchX = x + cw * 0.5;
          var hatchY = y + ch * 0.5;
          var hatchR = cw * 0.15;
          g.fillStyle = "rgba(4,14,18,0.34)";
          g.beginPath();
          g.arc(hatchX, hatchY, hatchR, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = "rgba(150,215,230,0.16)";
          g.lineWidth = 1.4;
          g.beginPath();
          g.arc(hatchX, hatchY, hatchR, 0, Math.PI * 2);
          g.stroke();
          g.strokeStyle = "rgba(150,215,230,0.10)";
          g.lineWidth = 1;
          g.beginPath();
          g.arc(hatchX, hatchY, hatchR * 0.62, 0, Math.PI * 2);
          g.stroke();
          for (var hatchBolt = 0; hatchBolt < 6; hatchBolt += 1) {
            var hb = hatchBolt * Math.PI / 3 + Math.PI / 6;
            bolt(g, hatchX + Math.cos(hb) * hatchR * 0.8, hatchY + Math.sin(hb) * hatchR * 0.8, 1.2);
          }
        }
        // 通风槽
        if (n > 0.72 && n <= 0.86) {
          g.fillStyle = "rgba(3,10,13,0.75)";
          for (var v = 0; v < 4; v += 1) {
            g.fillRect(x + cw * 0.22, y + ch * 0.34 + v * 6, cw * 0.56, 2.2);
          }
          g.fillStyle = "rgba(110,205,225,0.10)";
          g.fillRect(x + cw * 0.22, y + ch * 0.34 + 24, cw * 0.56, 1);
        }
        // 电路走线
        if (n < 0.18) {
          g.strokeStyle = "rgba(105,220,240,0.12)";
          g.lineWidth = 1.4;
          g.beginPath();
          g.moveTo(x + cw * 0.15, y + ch * 0.3);
          g.lineTo(x + cw * 0.55, y + ch * 0.3);
          g.lineTo(x + cw * 0.55, y + ch * 0.72);
          g.lineTo(x + cw * 0.85, y + ch * 0.72);
          g.stroke();
          g.fillStyle = "rgba(120,230,245,0.22)";
          g.beginPath();
          g.arc(x + cw * 0.85, y + ch * 0.72, 2.2, 0, Math.PI * 2);
          g.fill();
        }
      }
    }

    // 周边收边带
    var trim = 9;
    g.fillStyle = "rgba(4,14,18,0.72)";
    g.fillRect(0, 0, w, trim);
    g.fillRect(0, h - trim, w, trim);
    g.fillRect(0, 0, trim, h);
    g.fillRect(w - trim, 0, trim, h);
    for (var hx = 20; hx < w - 20; hx += 64) {
      hazardBand(g, hx, 2, 32, 5, 6, 0.22, "#ffc466");
      hazardBand(g, hx, h - 7, 32, 5, 6, 0.22, "#ffc466");
    }
    for (var hy = 20; hy < h - 20; hy += 64) {
      hazardBand(g, 2, hy, 5, 32, 6, 0.22, "#ffc466");
      hazardBand(g, w - 7, hy, 5, 32, 6, 0.22, "#ffc466");
    }
    g.strokeStyle = "rgba(100,225,245,0.20)";
    g.lineWidth = 1.6;
    g.strokeRect(trim + 1, trim + 1, w - trim * 2 - 2, h - trim * 2 - 2);
    g.strokeStyle = "rgba(3,10,13,0.8)";
    g.lineWidth = 2;
    g.strokeRect(1, 1, w - 2, h - 2);

    // 东南扩展院：起降 / 集结徽记
    if (east) {
      var cx = w / 2;
      var cy = h / 2;
      g.save();
      g.globalAlpha = 0.55;
      g.strokeStyle = "rgba(105,220,240,0.22)";
      g.lineWidth = 2.4;
      g.beginPath();
      g.arc(cx, cy, 98, 0, Math.PI * 2);
      g.stroke();
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc(cx, cy, 80, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      for (var hi = 0; hi < 6; hi += 1) {
        var ha = hi * Math.PI / 3 + Math.PI / 6;
        var hx2 = cx + Math.cos(ha) * 58;
        var hy2 = cy + Math.sin(ha) * 58;
        if (hi === 0) { g.moveTo(hx2, hy2); } else { g.lineTo(hx2, hy2); }
      }
      g.closePath();
      g.stroke();
      g.strokeStyle = "rgba(255,196,102,0.22)";
      for (var tick = 0; tick < 12; tick += 1) {
        var ta = tick * Math.PI / 6;
        g.beginPath();
        g.moveTo(cx + Math.cos(ta) * 86, cy + Math.sin(ta) * 86);
        g.lineTo(cx + Math.cos(ta) * 96, cy + Math.sin(ta) * 96);
        g.stroke();
      }
      g.fillStyle = "rgba(255,196,102,0.25)";
      g.beginPath();
      g.arc(cx, cy, 5, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    speckle(g, 4, 4, w - 8, h - 8, 140, seed ^ 0xc0ffee);
    g.restore();
  }

  function drawCornerBrackets(context, rect, len, color, lineWidth) {
    context.save();
    context.strokeStyle = color;
    context.lineWidth = lineWidth;
    context.lineCap = "square";
    var x0 = rect.x;
    var y0 = rect.y;
    var x1 = rect.x + rect.width;
    var y1 = rect.y + rect.height;
    context.beginPath();
    context.moveTo(x0, y0 + len); context.lineTo(x0, y0); context.lineTo(x0 + len, y0);
    context.moveTo(x1 - len, y0); context.lineTo(x1, y0); context.lineTo(x1, y0 + len);
    context.moveTo(x1, y1 - len); context.lineTo(x1, y1); context.lineTo(x1 - len, y1);
    context.moveTo(x0 + len, y1); context.lineTo(x0, y1); context.lineTo(x0, y1 - len);
    context.stroke();
    context.restore();
  }

  function drawGround(context, game) {
    var citadel = game && game.siege;
    if (!citadel) { return; }
    var environmentId = citadel.environmentId || (game.worldMap && game.worldMap.environmentId) || game.activeEnvironmentId;
    return withTheme(environmentId, function () {
    var b = citadel.bounds;
    var time = now();
    var theme = activeTheme();
    var future = theme.id === "futureTech";
    context.save();
    // 城外施工带 / 集火区底纹：只留四角括号与极淡底纹，不再整框虚线（白盒感）
    context.fillStyle = future ? "rgba(26, 72, 87, 0.08)" : "rgba(" + theme.accentRgb + ",0.045)";
    context.fillRect(citadel.reserve.x, citadel.reserve.y, citadel.reserve.width, citadel.reserve.height);
    drawCornerBrackets(context, citadel.reserve, 34, theme.guide, 2.6);

    // 内院合金地台（L 形）
    var courts = Array.isArray(citadel.court) && citadel.court.length ? citadel.court : [{
      x: b.x + 30, y: b.y + 30, width: b.width - 60, height: b.height - 60
    }];
    courts.forEach(function (court, index) {
      var east = court.width < 700;
      var seed = 0x51e9e + index * 977;
      var key = "court:" + court.width + "x" + court.height + ":" + (east ? "e" : "n");
      var spr = makeSprite(themedKey(key, theme.id), court.width, court.height, 0, function (g, cw, ch) {
        paintCourt(g, cw, ch, seed, east);
      }, function (g, cw, ch) { applyThemeFinish(g, cw, ch, key, theme.id); });
      if (spr) {
        context.drawImage(spr.canvas, court.x, court.y);
      } else {
        context.save();
        context.translate(court.x, court.y);
        paintCourt(context, court.width, court.height, seed, east);
        context.restore();
      }
    });

    // 城墙根投影（贴地，东南偏移）
    citadel.walls.forEach(function (wall) {
      var wx = wall.x - wall.width / 2;
      var wy = wall.y - wall.height / 2;
      context.fillStyle = "rgba(0, 0, 0, 0.30)";
      context.fillRect(wx + 5, wy + 7, wall.width + 4, wall.height + 5);
      context.fillStyle = "rgba(0, 0, 0, 0.16)";
      context.fillRect(wx + 10, wy + 12, wall.width + 10, wall.height + 9);
    });

    // 核心→正门导引：地面嵌槽 + 琥珀虚线
    var axisMidY = Math.round((citadel.core.y + citadel.gate.y) / 2);
    context.save();
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "rgba(3,10,13,0.45)";
    context.lineWidth = 20;
    context.beginPath();
    context.moveTo(citadel.core.x, citadel.core.y + citadel.core.height / 2 + 16);
    context.lineTo(citadel.core.x, axisMidY);
    context.lineTo(citadel.gate.x, axisMidY);
    context.lineTo(citadel.gate.x, citadel.gate.y - citadel.gate.height / 2 - 8);
    context.stroke();
    context.strokeStyle = theme.axis;
    context.lineWidth = 2.4;
    context.setLineDash([8, 12]);
    context.beginPath();
    context.moveTo(citadel.core.x, citadel.core.y + citadel.core.height / 2 + 16);
    context.lineTo(citadel.core.x, axisMidY);
    context.lineTo(citadel.gate.x, axisMidY);
    context.lineTo(citadel.gate.x, citadel.gate.y - citadel.gate.height / 2 - 8);
    context.stroke();
    context.setLineDash([]);
    context.restore();

    if (citadel.pylon && citadel.pylon.alive) {
      context.save();
      var ringRgb = future ? "102, 225, 247" : theme.accentRgb;
      context.strokeStyle = "rgba(" + ringRgb + ", " + (0.18 + Math.sin(time * 2.4) * 0.06).toFixed(3) + ")";
      context.lineWidth = 5;
      context.beginPath();
      context.arc(citadel.pylon.x, citadel.pylon.y, 58, 0, Math.PI * 2);
      context.stroke();
      context.strokeStyle = "rgba(" + ringRgb + ", 0.12)";
      context.lineWidth = 2;
      context.beginPath();
      context.arc(citadel.pylon.x, citadel.pylon.y, 70, 0, Math.PI * 2);
      context.stroke();
      context.restore();
    }
    context.restore();
    });
  }

  function appendDepthItems(game, context, depthItems) {
    var citadel = game && game.siege;
    if (!citadel) { return false; }
    var structures = citadel.walls.concat([citadel.breach, citadel.winch, citadel.core, citadel.pylon, citadel.repairBeacon, citadel.gate]);
    structures.forEach(function (structure) {
      var bottom = structure.y + structure.height / 2;
      depthItems.push({
        depth: bottom,
        draw: function () { drawStructure(context, citadel, structure); }
      });
    });
    return true;
  }

  function drawFlat(context, game) {
    var citadel = game && game.siege;
    if (!citadel) { return; }
    var structures = citadel.walls.concat([citadel.breach, citadel.winch, citadel.core, citadel.pylon, citadel.repairBeacon, citadel.gate]);
    structures.sort(function (a, b) { return (a.y + a.height / 2) - (b.y + b.height / 2); });
    structures.forEach(function (structure) { drawStructure(context, citadel, structure); });
  }

  function prewarmSprite(key, w, h, lift, pad, paint, themeId) {
    var id = normalizeThemeId(themeId);
    makeSprite(themedKey(key, id), w, h + lift, pad, function (g) { paint(g, w, h); },
      function (g, tw, th) { applyThemeFinish(g, tw, th, key, id); });
  }

  // 2026-12-28 夜班：按环境预热该主题的城墙 / 结构 / 庭院 / 炮台贴图。
  Art.prewarm = function (environmentId) {
    var themeId = normalizeThemeId(environmentId);
    if (!HAS_DOC) { return true; }
    var cfg = TankGame.ReworkConfig && TankGame.ReworkConfig.siege;
    if (!cfg) { return true; }
    withTheme(themeId, function () {
      (cfg.walls || []).forEach(function (wall) {
        var seed = wallSeed(wall.id, wall.width, wall.height);
        prewarmSprite("wall:" + wall.id + ":" + wall.width + "x" + wall.height, wall.width, wall.height, LIFT, 14,
          function (g, w, h) { paintWall(g, w, h, seed); }, themeId);
      });
      if (cfg.core) {
        prewarmSprite("core:alive", cfg.core.width, cfg.core.height, 44, 70, paintCore, themeId);
        prewarmSprite("core:dead", cfg.core.width, cfg.core.height, 44, 70, paintCoreDead, themeId);
      }
      if (cfg.pylon) {
        prewarmSprite("pylon:alive", cfg.pylon.width, cfg.pylon.height, 38, 96, paintPylon, themeId);
        prewarmSprite("pylon:dead", cfg.pylon.width, cfg.pylon.height, 38, 96, paintPylonDead, themeId);
      }
      if (cfg.repairBeacon) {
        prewarmSprite("beacon:alive", cfg.repairBeacon.width, cfg.repairBeacon.height, 26, 96, paintBeacon, themeId);
        prewarmSprite("beacon:dead", cfg.repairBeacon.width, cfg.repairBeacon.height, 26, 96, paintBeaconDead, themeId);
      }
      if (cfg.winch) {
        prewarmSprite("winch:alive", cfg.winch.width, cfg.winch.height, 18, 32, paintWinch, themeId);
        prewarmSprite("winch:dead", cfg.winch.width, cfg.winch.height, 18, 32, paintWinchDead, themeId);
      }
      if (cfg.breach) {
        prewarmSprite("breach:alive", cfg.breach.width, cfg.breach.height, LIFT, 28, paintBreach, themeId);
        prewarmSprite("breach:dead", cfg.breach.width, cfg.breach.height, LIFT, 28, paintBreachDead, themeId);
      }
      if (cfg.gate) {
        prewarmSprite("gateFrame", cfg.gate.width, cfg.gate.height, LIFT, 32, paintGateFrame, themeId);
      }
      (cfg.court || []).forEach(function (court, index) {
        var east = court.width < 700;
        var seed = 0x51e9e + index * 977;
        var key = "court:" + court.width + "x" + court.height + ":" + (east ? "e" : "n");
        prewarmSprite(key, court.width, court.height, 0, 0, function (g, w, h) {
          paintCourt(g, w, h, seed, east);
        }, themeId);
      });
      if (TankGame.Battlefield && TankGame.Battlefield.prewarmTurrets) {
        TankGame.Battlefield.prewarmTurrets(themeId);
      }
    });
    return true;
  };
  Art.drawGround = drawGround;
  Art.appendDepthItems = appendDepthItems;
  Art.drawFlat = drawFlat;
  Art.drawStructure = drawStructure;
  TankGame.SiegeArt = Art;
}());
