// 《钢铁征途》2D 无尽重装 · 六环境场景美术层（2026-12-25 精修）
//
// 只做表现：不读写规则、不改变碰撞 / 寻路 / 奖励。
// 目标是解决 T5 首版「六环境只换一层薄纹样、墙体与地表仍是同一套素材」的问题：
//   · 每个环境有独立的地表材质、墙砖、墙面浮雕、墙脚过渡与地标装饰；
//   · 基地 / 钥匙 / 逃生通道从线框矢量升级为带材质、厚度、接地阴影和动态光的 2.5D 造型；
//   · 所有贴图按环境缓存，地面仍走 battlefield 的 512 分块缓存，不在每帧重画噪声。
//
// 技法参考（只学习构图与渲染层级，不复制任何第三方资产）：
//   · OpenRA tileset：地形变体 / 邻接 / 叠层，以及地形专用受光；
//   · 0 A.D. TerrainRenderer：贴图混合 + 地面贴花（decal）叠加；
//   · Shattered Pixel Dungeon 2026 美术日志：墙地交界浅遮蔽与分区专用地砖；
//   · Dungeon Crawl Stone Soup：高密度环境道具与低饱和度底色保持可读性。
// 许可边界：以上项目只作机制 / 构图参考；本文件全部为原创程序化绘制。
(function () {
  "use strict";

  var TankGame = window.TankGame = window.TankGame || {};
  var S = TankGame.SceneArt = TankGame.SceneArt || {};
  var TILE = (TankGame.Config && TankGame.Config.tileSize) || 60;
  var ENV_ORDER = ["futureTech", "ancientRuins", "darkTunnel", "forbiddenLab", "cloudOcean", "frostOutpost"];

  // ---------------------------------------------------------------- 基础工具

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

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

  function mix(a, b, t) {
    return [
      Math.round(a[0] + (b[0] - a[0]) * t),
      Math.round(a[1] + (b[1] - a[1]) * t),
      Math.round(a[2] + (b[2] - a[2]) * t)
    ];
  }

  function rgba(color, alpha) {
    return "rgba(" + color[0] + "," + color[1] + "," + color[2] + "," + clamp(alpha, 0, 1).toFixed(3) + ")";
  }

  function makeCanvas(width, height) {
    var canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  function roundedRectPath(g, x, y, width, height, radius) {
    var r = Math.min(radius, width / 2, height / 2);
    g.beginPath();
    g.moveTo(x + r, y);
    g.lineTo(x + width - r, y);
    g.quadraticCurveTo(x + width, y, x + width, y + r);
    g.lineTo(x + width, y + height - r);
    g.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    g.lineTo(x + r, y + height);
    g.quadraticCurveTo(x, y + height, x, y + height - r);
    g.lineTo(x, y + r);
    g.quadraticCurveTo(x, y, x + r, y);
    g.closePath();
  }

  function periodicNoise(x, y, period, salt) {
    var xi = Math.floor(x);
    var yi = Math.floor(y);
    var xf = x - xi;
    var yf = y - yi;
    var u = xf * xf * (3 - 2 * xf);
    var v = yf * yf * (3 - 2 * yf);
    function wrap(value) { return ((value % period) + period) % period; }
    var x0 = wrap(xi);
    var x1 = wrap(xi + 1);
    var y0 = wrap(yi);
    var y1 = wrap(yi + 1);
    var a = hash(x0, y0, salt);
    var b = hash(x1, y0, salt);
    var c = hash(x0, y1, salt);
    var d = hash(x1, y1, salt);
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  }

  // 在方形贴图上绕边重画，跨边界的石子 / 草叶不会在拼接处断掉。
  function wrapped(size, x, y, margin, draw) {
    var offsetsX = [0];
    var offsetsY = [0];
    if (x < margin) { offsetsX.push(size); }
    if (x > size - margin) { offsetsX.push(-size); }
    if (y < margin) { offsetsY.push(size); }
    if (y > size - margin) { offsetsY.push(-size); }
    offsetsX.forEach(function (ox) {
      offsetsY.forEach(function (oy) { draw(ox, oy); });
    });
  }

  function boundsOverlap(x, y, width, height, left, top, right, bottom) {
    return x + width >= left && x <= right && y + height >= top && y <= bottom;
  }

  // ---------------------------------------------------------------- 环境调色板

  var PALETTES = {
    futureTech: {
      label: "未来科技", dark: [11, 25, 31], mid: [25, 49, 58], light: [43, 77, 86],
      seam: [4, 13, 18], hi: [126, 214, 224], accent: [92, 236, 255], accent2: [255, 126, 150],
      metal: [77, 107, 111], warm: [186, 151, 88], glow: [92, 236, 255], floorText: "rgba(196,235,240,0.34)"
    },
    ancientRuins: {
      label: "古老遗迹", dark: [50, 40, 29], mid: [92, 75, 51], light: [139, 115, 77],
      seam: [29, 23, 16], hi: [223, 191, 132], accent: [255, 201, 100], accent2: [201, 116, 66],
      metal: [151, 127, 83], warm: [214, 168, 91], glow: [255, 190, 94], floorText: "rgba(233,205,154,0.30)"
    },
    darkTunnel: {
      label: "阴暗地道", dark: [12, 21, 24], mid: [33, 47, 49], light: [63, 82, 82],
      seam: [5, 10, 12], hi: [118, 158, 157], accent: [108, 214, 202], accent2: [182, 218, 112],
      metal: [69, 86, 86], warm: [188, 141, 78], glow: [106, 210, 197], floorText: "rgba(196,227,218,0.30)"
    },
    forbiddenLab: {
      label: "禁区密所", dark: [18, 25, 19], mid: [46, 55, 39], light: [80, 91, 62],
      seam: [7, 11, 8], hi: [172, 197, 124], accent: [167, 242, 107], accent2: [211, 130, 255],
      metal: [83, 98, 72], warm: [201, 169, 91], glow: [167, 242, 107], floorText: "rgba(213,235,179,0.34)"
    },
    cloudOcean: {
      label: "云端海洋", dark: [24, 48, 62], mid: [53, 88, 106], light: [100, 139, 153],
      seam: [12, 27, 36], hi: [203, 232, 238], accent: [255, 223, 142], accent2: [109, 214, 236],
      metal: [121, 153, 161], warm: [203, 171, 104], glow: [255, 225, 151], floorText: "rgba(225,242,241,0.34)"
    },
    frostOutpost: {
      label: "寒霜前哨", dark: [22, 38, 47], mid: [52, 78, 90], light: [98, 130, 142],
      seam: [10, 21, 28], hi: [212, 239, 247], accent: [159, 222, 255], accent2: [255, 160, 126],
      metal: [117, 146, 156], warm: [219, 164, 102], glow: [162, 224, 255], floorText: "rgba(229,246,250,0.34)"
    }
  };

  S.palettes = PALETTES;
  S.environmentOrder = ENV_ORDER.slice();
  S.colorFor = function (env, key, alpha) {
    var palette = PALETTES[env] || PALETTES.futureTech;
    var color = palette[key] || palette.accent;
    return alpha === undefined ? "rgb(" + color[0] + "," + color[1] + "," + color[2] + ")" : rgba(color, alpha);
  };

  // ---------------------------------------------------------------- 地表材质

  var groundTiles = Object.create(null);
  var groundPatterns = Object.create(null);
  var wallTiles = Object.create(null);
  var wallPatterns = Object.create(null);
  var decorSprites = Object.create(null);
  var baseSprites = Object.create(null);
  var baseModuleSprites = Object.create(null);
  var baseGlowSprites = Object.create(null);
  var gateSprites = Object.create(null);
  var arenaTiles = Object.create(null);

  function mineralBase(g, size, dark, mid, light, seed, salt) {
    var image = g.createImageData(size, size);
    var data = image.data;
    var cell = 2;
    var cells = size / cell;
    for (var cy = 0; cy < cells; cy += 1) {
      for (var cx = 0; cx < cells; cx += 1) {
        var broad = periodicNoise(cx / 32, cy / 32, cells / 32, salt);
        var fine = periodicNoise(cx / 8, cy / 8, cells / 8, salt + 1);
        var grain = hash(cx, cy, salt + 2);
        var value = broad * 0.48 + fine * 0.34 + grain * 0.18;
        var color = value < 0.5 ? mix(dark, mid, value * 2) : mix(mid, light, (value - 0.5) * 2);
        for (var py = 0; py < cell; py += 1) {
          var row = ((cy * cell + py) * size + cx * cell) * 4;
          for (var px = 0; px < cell; px += 1) {
            data[row + px * 4] = color[0];
            data[row + px * 4 + 1] = color[1];
            data[row + px * 4 + 2] = color[2];
            data[row + px * 4 + 3] = 255;
          }
        }
      }
    }
    g.putImageData(image, 0, 0);
  }

  function scatterScratches(g, random, size, count, colors) {
    g.lineCap = "round";
    for (var index = 0; index < count; index += 1) {
      var x = random() * size;
      var y = random() * size;
      var length = 4 + random() * 22;
      var angle = random() < 0.72 ? (random() - 0.5) * 0.5 : random() * Math.PI;
      g.strokeStyle = colors[Math.floor(random() * colors.length)];
      g.lineWidth = 0.6 + random() * 1.3;
      wrapped(size, x, y, length + 2, function (ox, oy) {
        g.beginPath();
        g.moveTo(x + ox, y + oy);
        g.lineTo(x + ox + Math.cos(angle) * length, y + oy + Math.sin(angle) * length);
        g.stroke();
      });
    }
  }

  function scatterStains(g, random, size, count, color, maxAlpha, maxRadius) {
    for (var index = 0; index < count; index += 1) {
      var x = random() * size;
      var y = random() * size;
      var radius = 18 + random() * maxRadius;
      wrapped(size, x, y, radius + 2, function (ox, oy) {
        var gradient = g.createRadialGradient(x + ox, y + oy, 1, x + ox, y + oy, radius);
        gradient.addColorStop(0, rgba(color, maxAlpha * (0.55 + random() * 0.45)));
        gradient.addColorStop(0.55, rgba(color, maxAlpha * 0.4));
        gradient.addColorStop(1, rgba(color, 0));
        g.fillStyle = gradient;
        g.fillRect(x + ox - radius, y + oy - radius, radius * 2, radius * 2);
      });
    }
  }

  function drawBolt(g, x, y, radius, dark, light) {
    g.fillStyle = dark;
    g.beginPath(); g.arc(x, y, radius, 0, Math.PI * 2); g.fill();
    g.fillStyle = light;
    g.beginPath(); g.arc(x - radius * 0.3, y - radius * 0.35, radius * 0.42, 0, Math.PI * 2); g.fill();
  }

  function drawBiohazardMark(g, x, y, radius, color, alpha) {
    g.save();
    g.globalAlpha = alpha;
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineWidth = Math.max(1.2, radius * 0.14);
    g.beginPath(); g.arc(x, y, radius, 0, Math.PI * 2); g.stroke();
    for (var index = 0; index < 3; index += 1) {
      var angle = -Math.PI / 2 + index * Math.PI * 2 / 3;
      var cx = x + Math.cos(angle) * radius * 0.48;
      var cy = y + Math.sin(angle) * radius * 0.48;
      g.beginPath(); g.arc(cx, cy, radius * 0.4, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(10,16,10,0.82)";
      g.beginPath(); g.arc(cx, cy, radius * 0.17, 0, Math.PI * 2); g.fill();
      g.fillStyle = color;
    }
    g.beginPath(); g.arc(x, y, radius * 0.16, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  function paintFutureGround(g, size) {
    var p = PALETTES.futureTech;
    var random = rng(0xF0A001);
    mineralBase(g, size, p.dark, p.mid, p.light, 1, 301);
    // 大块复合材料甲板：256×128，错缝排列。
    for (var row = 0; row < 4; row += 1) {
      var offset = row % 2 ? 128 : 0;
      for (var column = -1; column < 3; column += 1) {
        var x = column * 256 + offset;
        var y = row * 128;
        var tone = hash(column, row, 302);
        g.fillStyle = tone > 0.5 ? "rgba(150,220,230,0.045)" : "rgba(2,10,15,0.11)";
        roundedRectPath(g, x + 3, y + 3, 250, 122, 7);
        g.fill();
        g.strokeStyle = "rgba(2,9,13,0.82)";
        g.lineWidth = 3;
        g.stroke();
        g.strokeStyle = "rgba(128,205,214,0.13)";
        g.lineWidth = 1;
        g.beginPath(); g.moveTo(x + 8, y + 5); g.lineTo(x + 244, y + 5); g.moveTo(x + 5, y + 9); g.lineTo(x + 5, y + 118); g.stroke();
        // 甲板上的检修盖 / 能量槽
        if (tone > 0.56) {
          g.fillStyle = "rgba(3,12,17,0.5)";
          roundedRectPath(g, x + 24, y + 30, 62, 28, 3); g.fill();
          g.strokeStyle = "rgba(102,210,222,0.23)"; g.lineWidth = 1.2; g.stroke();
          for (var vent = 0; vent < 5; vent += 1) {
            g.fillStyle = "rgba(92,222,235,0.22)";
            g.fillRect(x + 31 + vent * 10, y + 36, 4, 16);
          }
        }
        if (tone < 0.22) {
          g.save();
          g.beginPath(); g.rect(x + 158, y + 76, 72, 24); g.clip();
          g.fillStyle = "rgba(255,145,130,0.10)"; g.fillRect(x + 158, y + 76, 72, 24);
          g.strokeStyle = "rgba(255,158,140,0.22)"; g.lineWidth = 3;
          for (var stripe = -28; stripe < 100; stripe += 13) {
            g.beginPath(); g.moveTo(x + 158 + stripe, y + 100); g.lineTo(x + 158 + stripe + 24, y + 76); g.stroke();
          }
          g.restore();
        }
        // 角落铆钉
        drawBolt(g, x + 15, y + 15, 2.8, "rgba(2,8,11,0.8)", "rgba(148,210,214,0.32)");
        drawBolt(g, x + 241, y + 15, 2.8, "rgba(2,8,11,0.8)", "rgba(148,210,214,0.32)");
        drawBolt(g, x + 15, y + 113, 2.8, "rgba(2,8,11,0.8)", "rgba(148,210,214,0.22)");
        drawBolt(g, x + 241, y + 113, 2.8, "rgba(2,8,11,0.8)", "rgba(148,210,214,0.22)");
        // 电路走线：不是整齐的网格，而是每块板自己的短线路。
        if (tone > 0.28) {
          g.strokeStyle = "rgba(83,222,238,0.24)";
          g.lineWidth = 1.6;
          var cy = y + 36 + Math.floor(tone * 70);
          g.beginPath();
          g.moveTo(x + 110, cy); g.lineTo(x + 142, cy); g.lineTo(x + 156, cy - 12); g.lineTo(x + 204, cy - 12);
          g.stroke();
          g.fillStyle = "rgba(92,236,255,0.38)";
          g.beginPath(); g.arc(x + 142, cy, 2.4, 0, Math.PI * 2); g.fill();
          g.beginPath(); g.arc(x + 204, cy - 12, 2.4, 0, Math.PI * 2); g.fill();
        }
      }
    }
    scatterScratches(g, random, size, 90, ["rgba(179,222,225,0.10)", "rgba(1,8,11,0.24)", "rgba(84,185,198,0.10)"]);
    scatterStains(g, random, size, 8, [4, 14, 20], 0.36, 64);
    scatterStains(g, random, size, 4, [122, 86, 45], 0.12, 32);
  }

  function paintRuinsGround(g, size) {
    var p = PALETTES.ancientRuins;
    var random = rng(0xA9C1E17);
    mineralBase(g, size, p.dark, p.mid, p.light, 2, 401);
    var rowHeights = [128, 112, 136, 136];
    var rowWidths = [
      [184, 148, 180], [132, 168, 104, 108], [160, 148, 204], [116, 180, 132, 84]
    ];
    var top = 0;
    for (var row = 0; row < rowHeights.length; row += 1) {
      var height = rowHeights[row];
      var left = 0;
      for (var column = 0; column < rowWidths[row].length; column += 1) {
        var width = rowWidths[row][column];
        var x = left;
        var y = top;
        var tone = hash(column, row, 402);
        var fillTop = mix(p.mid, p.light, 0.18 + tone * 0.38);
        var fillBottom = mix(p.dark, p.mid, 0.35 + tone * 0.4);
        var gradient = g.createLinearGradient(x, y, x + width * 0.2, y + height);
        gradient.addColorStop(0, rgba(fillTop, 0.96));
        gradient.addColorStop(0.58, rgba(mix(fillTop, fillBottom, 0.45), 0.96));
        gradient.addColorStop(1, rgba(fillBottom, 0.98));
        g.fillStyle = gradient;
        roundedRectPath(g, x + 2.5, y + 2.5, width - 5, height - 5, 4);
        g.fill();
        // 石边：西北受光、东南压暗。
        g.strokeStyle = "rgba(238,210,155,0.20)"; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(x + 6, y + 4.5); g.lineTo(x + width - 7, y + 4.5); g.moveTo(x + 4.5, y + 7); g.lineTo(x + 4.5, y + height - 7); g.stroke();
        g.strokeStyle = "rgba(25,19,12,0.55)"; g.lineWidth = 2.2;
        g.beginPath(); g.moveTo(x + 4, y + height - 4); g.lineTo(x + width - 4, y + height - 4); g.moveTo(x + width - 4, y + 4); g.lineTo(x + width - 4, y + height - 4); g.stroke();
        // 缺口：从边角啃掉几块。
        if (tone > 0.55) {
          var chip = 5 + tone * 7;
          g.fillStyle = "rgba(25,19,13,0.7)";
          g.beginPath(); g.moveTo(x + width - 3, y + 3); g.lineTo(x + width - chip, y + 3); g.lineTo(x + width - 3, y + chip * 0.8); g.closePath(); g.fill();
        }
        // 裂纹与刻痕
        if (tone > 0.3) {
          g.strokeStyle = "rgba(30,23,15,0.48)"; g.lineWidth = 1.2;
          var crackX = x + width * (0.2 + tone * 0.5);
          var crackY = y + 10;
          g.beginPath(); g.moveTo(crackX, crackY); g.lineTo(crackX + 8, crackY + 18); g.lineTo(crackX + 2, crackY + 36); g.lineTo(crackX + 14, crackY + 56); g.stroke();
        }
        // 刻纹：日轮、回纹、短划痕，只落在少数石板上。
        if (tone > 0.72) {
          g.strokeStyle = "rgba(243,211,147,0.24)"; g.lineWidth = 2;
          var mx = x + width * 0.55;
          var my = y + height * 0.5;
          g.beginPath(); g.arc(mx, my, 14, 0, Math.PI * 2); g.stroke();
          g.beginPath(); g.arc(mx, my, 5, 0, Math.PI * 2); g.stroke();
          for (var ray = 0; ray < 8; ray += 1) {
            var angle = ray * Math.PI / 4;
            g.beginPath(); g.moveTo(mx + Math.cos(angle) * 7, my + Math.sin(angle) * 7); g.lineTo(mx + Math.cos(angle) * 20, my + Math.sin(angle) * 20); g.stroke();
          }
        } else if (tone < 0.23) {
          g.strokeStyle = "rgba(240,207,144,0.19)"; g.lineWidth = 2;
          g.beginPath();
          for (var notch = 0; notch < 5; notch += 1) {
            var nx = x + 22 + notch * 14;
            g.moveTo(nx, y + height * 0.34); g.lineTo(nx, y + height * 0.52); g.lineTo(nx + 9, y + height * 0.52); g.lineTo(nx + 9, y + height * 0.36);
          }
          g.stroke();
        }
        left += width;
      }
      top += height;
    }
    // 风沙从砖缝里漏出来。
    for (var drift = 0; drift < 14; drift += 1) {
      var dx = random() * size;
      var dy = random() < 0.5 ? 128 : (random() < 0.5 ? 240 : 376);
      var length = 30 + random() * 70;
      wrapped(size, dx, dy, length, function (ox, oy) {
        var grad = g.createLinearGradient(dx + ox - length, dy + oy, dx + ox + length, dy + oy + 4);
        grad.addColorStop(0, "rgba(216,184,124,0)");
        grad.addColorStop(0.5, "rgba(216,184,124,0.20)");
        grad.addColorStop(1, "rgba(216,184,124,0)");
        g.fillStyle = grad;
        g.beginPath(); g.ellipse(dx + ox, dy + oy, length, 4 + random() * 4, -0.08, 0, Math.PI * 2); g.fill();
      });
    }
    // 小砂砾
    for (var pebble = 0; pebble < 130; pebble += 1) {
      var px = random() * size;
      var py = random() * size;
      var radius = 0.8 + random() * 1.8;
      g.fillStyle = random() > 0.45 ? "rgba(224,194,136,0.28)" : "rgba(35,27,18,0.38)";
      g.beginPath(); g.ellipse(px, py, radius, radius * 0.65, random() * 3, 0, Math.PI * 2); g.fill();
    }
    scatterStains(g, random, size, 8, [42, 34, 23], 0.24, 60);
    scatterStains(g, random, size, 4, [134, 125, 67], 0.12, 42);
  }

  function paintTunnelGround(g, size) {
    var p = PALETTES.darkTunnel;
    var random = rng(0xD4A7E1);
    mineralBase(g, size, p.dark, p.mid, p.light, 3, 501);
    var rowHeight = 64;
    var widthsByRow = [
      [84, 72, 96, 76, 88, 96], [64, 88, 80, 96, 72, 112], [100, 72, 88, 80, 84, 88],
      [76, 84, 100, 68, 96, 88], [88, 96, 72, 84, 80, 92], [72, 100, 80, 88, 96, 76],
      [96, 72, 84, 100, 72, 88], [80, 88, 92, 72, 84, 96]
    ];
    for (var row = 0; row < 8; row += 1) {
      var x = 0;
      for (var column = 0; column < widthsByRow[row].length; column += 1) {
        var width = widthsByRow[row][column];
        var y = row * rowHeight;
        var tone = hash(column, row, 502);
        var fill = mix(p.dark, p.light, 0.16 + tone * 0.44);
        g.fillStyle = rgba(fill, 0.9);
        g.beginPath();
        g.moveTo(x + 4, y + 5 + hash(column, row, 503) * 3);
        g.lineTo(x + width - 5, y + 4 + hash(column, row, 504) * 3);
        g.quadraticCurveTo(x + width - 3, y + rowHeight * 0.5, x + width - 5, y + rowHeight - 5);
        g.lineTo(x + 5, y + rowHeight - 4 - hash(column, row, 505) * 3);
        g.quadraticCurveTo(x + 3, y + rowHeight * 0.48, x + 4, y + 5);
        g.closePath();
        g.fill();
        // 石面左上受光
        g.strokeStyle = "rgba(169,207,201,0.16)"; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(x + 7, y + 9); g.lineTo(x + width * 0.62, y + 6); g.stroke();
        g.strokeStyle = "rgba(2,7,9,0.6)"; g.lineWidth = 2;
        g.beginPath(); g.moveTo(x + 6, y + rowHeight - 5); g.lineTo(x + width - 6, y + rowHeight - 5); g.stroke();
        // 青苔与水洼：只在低处与缝隙。
        if (tone > 0.78) {
          g.fillStyle = "rgba(86,130,81,0.28)";
          g.beginPath(); g.ellipse(x + width * 0.45, y + rowHeight - 6, width * 0.28, 4, 0, 0, Math.PI * 2); g.fill();
        }
        if (tone < 0.16) {
          g.fillStyle = "rgba(10,34,41,0.72)";
          g.beginPath(); g.ellipse(x + width * 0.5, y + rowHeight * 0.58, width * 0.3, 10, -0.1, 0, Math.PI * 2); g.fill();
          g.strokeStyle = "rgba(143,214,209,0.30)"; g.lineWidth = 1.2;
          g.beginPath(); g.ellipse(x + width * 0.5, y + rowHeight * 0.56, width * 0.22, 5, -0.1, Math.PI * 1.08, Math.PI * 1.9); g.stroke();
        }
        x += width;
      }
    }
    // 暗渠铁栅：一条纵向排水沟，把地道和普通石板路区分开。
    var channelX = 462;
    g.fillStyle = "rgba(3,8,10,0.84)"; g.fillRect(channelX, 0, 34, size);
    g.strokeStyle = "rgba(112,151,148,0.22)"; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(channelX + 1, 0); g.lineTo(channelX + 1, size); g.moveTo(channelX + 33, 0); g.lineTo(channelX + 33, size); g.stroke();
    for (var bar = 0; bar < size; bar += 16) {
      g.fillStyle = "rgba(74,96,94,0.72)"; g.fillRect(channelX + 4, bar + 2, 26, 5);
      g.fillStyle = "rgba(170,202,195,0.16)"; g.fillRect(channelX + 4, bar + 2, 26, 1);
      g.fillStyle = "rgba(14,29,33,0.85)"; g.fillRect(channelX + 5, bar + 11, 24, 3);
    }
    // 湿痕
    for (var sheen = 0; sheen < 28; sheen += 1) {
      var sx = random() * size;
      var sy = random() * size;
      var length = 10 + random() * 42;
      g.strokeStyle = "rgba(169,215,208," + (0.04 + random() * 0.09).toFixed(3) + ")";
      g.lineWidth = 1 + random() * 2;
      g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + length, sy + (random() - 0.5) * 10); g.stroke();
    }
    scatterStains(g, random, size, 10, [3, 10, 12], 0.35, 72);
    scatterStains(g, random, size, 6, [81, 129, 122], 0.10, 46);
  }

  function paintLabGround(g, size) {
    var p = PALETTES.forbiddenLab;
    var random = rng(0xF0B1D1);
    mineralBase(g, size, p.dark, p.mid, p.light, 4, 601);
    var cell = 128;
    for (var row = 0; row < 4; row += 1) {
      for (var column = 0; column < 4; column += 1) {
        var x = column * cell;
        var y = row * cell;
        var tone = hash(column, row, 602);
        var fill = mix(p.dark, p.light, 0.16 + tone * 0.34);
        g.fillStyle = rgba(fill, 0.92);
        g.fillRect(x + 2, y + 2, cell - 4, cell - 4);
        // 倒角
        g.strokeStyle = "rgba(200,224,164,0.12)"; g.lineWidth = 1.4;
        g.beginPath(); g.moveTo(x + 4, y + cell - 5); g.lineTo(x + 4, y + 4); g.lineTo(x + cell - 5, y + 4); g.stroke();
        g.strokeStyle = "rgba(4,8,5,0.68)"; g.lineWidth = 2.4;
        g.beginPath(); g.moveTo(x + 4, y + cell - 4); g.lineTo(x + cell - 4, y + cell - 4); g.lineTo(x + cell - 4, y + 4); g.stroke();
        drawBolt(g, x + 12, y + 12, 2.5, "rgba(5,9,6,0.75)", "rgba(200,222,167,0.25)");
        drawBolt(g, x + cell - 12, y + cell - 12, 2.5, "rgba(5,9,6,0.75)", "rgba(200,222,167,0.18)");
        if (tone > 0.82) {
          // 警戒条地砖
          g.save(); g.beginPath(); g.rect(x + 8, y + 76, cell - 16, 30); g.clip();
          g.fillStyle = "rgba(206,173,83,0.15)"; g.fillRect(x + 8, y + 76, cell - 16, 30);
          g.strokeStyle = "rgba(226,188,92,0.35)"; g.lineWidth = 6;
          for (var stripe = -40; stripe < 160; stripe += 24) {
            g.beginPath(); g.moveTo(x + 8 + stripe, y + 106); g.lineTo(x + 8 + stripe + 30, y + 76); g.stroke();
          }
          g.restore();
        } else if (tone > 0.67) {
          // 通风格栅
          g.fillStyle = "rgba(4,9,6,0.6)"; g.fillRect(x + 28, y + 28, 72, 72);
          g.strokeStyle = "rgba(157,184,116,0.24)"; g.lineWidth = 1.3; g.strokeRect(x + 28, y + 28, 72, 72);
          for (var slit = 0; slit < 6; slit += 1) {
            g.fillStyle = "rgba(3,7,4,0.86)"; g.fillRect(x + 35, y + 36 + slit * 10, 58, 4);
            g.fillStyle = "rgba(168,203,131,0.11)"; g.fillRect(x + 35, y + 36 + slit * 10, 58, 1);
          }
        } else if (tone < 0.25) {
          drawBiohazardMark(g, x + cell * 0.5, y + cell * 0.5, 28, "rgba(185,225,134,1)", 0.14);
        }
      }
    }
    // 化学渍与鞋印
    scatterStains(g, random, size, 5, [95, 142, 35], 0.28, 42);
    scatterStains(g, random, size, 3, [116, 53, 141], 0.16, 30);
    scatterStains(g, random, size, 6, [2, 7, 4], 0.34, 52);
    scatterScratches(g, random, size, 70, ["rgba(195,220,157,0.10)", "rgba(4,9,6,0.24)", "rgba(139,170,90,0.10)"]);
  }

  function paintSkyGround(g, size) {
    var p = PALETTES.cloudOcean;
    var random = rng(0xC10D0CEA);
    mineralBase(g, size, p.dark, p.mid, p.light, 5, 701);
    var rowHeight = 64;
    for (var row = 0; row < 8; row += 1) {
      var y = row * rowHeight;
      var seams = row % 2 ? [0, 128, 384, 512] : [0, 256, 512];
      for (var part = 0; part < seams.length - 1; part += 1) {
        var x = seams[part];
        var width = seams[part + 1] - x;
        var tone = hash(part, row, 702);
        var topColor = mix(p.mid, p.light, 0.2 + tone * 0.4);
        var gradient = g.createLinearGradient(x, y, x + 12, y + rowHeight);
        gradient.addColorStop(0, rgba(topColor, 0.88));
        gradient.addColorStop(0.45, rgba(mix(p.mid, p.light, 0.12 + tone * 0.24), 0.9));
        gradient.addColorStop(1, rgba(mix(p.dark, p.mid, 0.45 + tone * 0.3), 0.94));
        g.fillStyle = gradient;
        g.fillRect(x + 1.5, y + 1.5, width - 3, rowHeight - 3);
        // 甲板木纹 / 拉丝
        g.save();
        g.beginPath(); g.rect(x + 2, y + 2, width - 4, rowHeight - 4); g.clip();
        for (var grain = 0; grain < 5; grain += 1) {
          var gy = y + 10 + grain * 10 + hash(part, row, 703 + grain) * 4;
          g.strokeStyle = grain % 2 ? "rgba(214,236,236,0.08)" : "rgba(7,23,31,0.18)";
          g.lineWidth = 1;
          g.beginPath(); g.moveTo(x + 6, gy);
          g.bezierCurveTo(x + width * 0.33, gy - 3, x + width * 0.66, gy + 3, x + width - 6, gy);
          g.stroke();
        }
        g.restore();
        // 板缝
        g.fillStyle = "rgba(5,17,24,0.8)"; g.fillRect(x - 1, y, 3, rowHeight);
        g.fillStyle = "rgba(4,15,21,0.72)"; g.fillRect(x, y - 1, width, 3);
        g.fillStyle = "rgba(206,235,238,0.15)"; g.fillRect(x + 2, y + 2, width - 4, 1);
        // 黄铜铆钉
        drawBolt(g, x + 10, y + 12, 2.7, "rgba(40,31,18,0.8)", "rgba(243,211,143,0.55)");
        drawBolt(g, x + width - 10, y + 12, 2.7, "rgba(40,31,18,0.8)", "rgba(243,211,143,0.55)");
        if (tone > 0.7) {
          drawBolt(g, x + 10, y + rowHeight - 12, 2.7, "rgba(40,31,18,0.8)", "rgba(243,211,143,0.4)");
        }
      }
      // 黄铜压条：每四排一条
      if (row === 3 || row === 7) {
        g.fillStyle = "rgba(206,174,104,0.22)"; g.fillRect(0, y + rowHeight - 3, size, 3);
        g.fillStyle = "rgba(25,22,15,0.5)"; g.fillRect(0, y + rowHeight - 1, size, 1.5);
      }
    }
    // 甲板上的罗盘纹章：淡淡的，不抢单位。
    var cx = size * 0.5;
    var cy = size * 0.5;
    g.save();
    g.translate(cx, cy);
    g.strokeStyle = "rgba(244,218,159,0.14)";
    g.fillStyle = "rgba(244,218,159,0.065)";
    g.lineWidth = 2;
    g.beginPath(); g.arc(0, 0, 94, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(0, 0, 70, 0, Math.PI * 2); g.stroke();
    for (var point = 0; point < 8; point += 1) {
      var angle = point * Math.PI / 4;
      var radius = point % 2 ? 58 : 108;
      g.beginPath();
      g.moveTo(Math.cos(angle - 0.12) * 22, Math.sin(angle - 0.12) * 22);
      g.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
      g.lineTo(Math.cos(angle + 0.12) * 22, Math.sin(angle + 0.12) * 22);
      g.closePath();
      g.fill(); g.stroke();
    }
    g.restore();
    // 云影和盐渍
    scatterStains(g, random, size, 8, [185, 228, 236], 0.12, 78);
    scatterStains(g, random, size, 8, [4, 18, 27], 0.20, 60);
    scatterStains(g, random, size, 4, [209, 186, 130], 0.08, 36);
  }

  function paintFrostGround(g, size) {
    var p = PALETTES.frostOutpost;
    var random = rng(0xF0570F7);
    mineralBase(g, size, p.dark, p.mid, p.light, 6, 801);
    // 冰封钢板：4×4 大板，部分覆雪。
    for (var row = 0; row < 4; row += 1) {
      for (var column = 0; column < 4; column += 1) {
        var x = column * 128;
        var y = row * 128;
        var tone = hash(column, row, 802);
        g.fillStyle = tone > 0.55 ? "rgba(190,229,240,0.06)" : "rgba(4,17,25,0.16)";
        g.fillRect(x + 2, y + 2, 124, 124);
        g.strokeStyle = "rgba(5,18,26,0.74)"; g.lineWidth = 2.5; g.strokeRect(x + 2, y + 2, 124, 124);
        g.strokeStyle = "rgba(211,242,250,0.14)"; g.lineWidth = 1.1;
        g.beginPath(); g.moveTo(x + 5, y + 125); g.lineTo(x + 5, y + 5); g.lineTo(x + 125, y + 5); g.stroke();
        // 冰裂纹
        if (tone > 0.32) {
          g.strokeStyle = "rgba(214,244,252,0.28)"; g.lineWidth = 1.2;
          g.beginPath();
          g.moveTo(x + 12 + tone * 24, y + 18); g.lineTo(x + 42, y + 46); g.lineTo(x + 36, y + 74); g.lineTo(x + 62, y + 108);
          g.moveTo(x + 42, y + 46); g.lineTo(x + 78, y + 34); g.lineTo(x + 110, y + 56);
          g.stroke();
        }
        if (tone > 0.8) {
          // 嵌入的防滑钢格栅
          g.fillStyle = "rgba(6,20,28,0.6)"; g.fillRect(x + 26, y + 30, 76, 68);
          g.strokeStyle = "rgba(182,220,231,0.2)"; g.lineWidth = 1; g.strokeRect(x + 26, y + 30, 76, 68);
          for (var tread = 0; tread < 5; tread += 1) {
            g.fillStyle = "rgba(170,211,224,0.18)";
            g.fillRect(x + 34 + tread * 13, y + 40, 5, 48);
          }
        }
        drawBolt(g, x + 13, y + 13, 2.5, "rgba(3,13,19,0.8)", "rgba(229,246,251,0.38)");
        drawBolt(g, x + 115, y + 115, 2.5, "rgba(3,13,19,0.8)", "rgba(229,246,251,0.25)");
      }
    }
    // 雪堆：软边高光，像风从西北吹来。
    for (var drift = 0; drift < 12; drift += 1) {
      var dx = random() * size;
      var dy = random() * size;
      var rx = 28 + random() * 58;
      var ry = 12 + random() * 24;
      wrapped(size, dx, dy, rx + 8, function (ox, oy) {
        var grad = g.createRadialGradient(dx + ox - rx * 0.2, dy + oy - ry * 0.3, 1, dx + ox, dy + oy, rx);
        grad.addColorStop(0, "rgba(231,247,251,0.36)");
        grad.addColorStop(0.6, "rgba(197,230,240,0.18)");
        grad.addColorStop(1, "rgba(181,223,237,0)");
        g.fillStyle = grad;
        g.beginPath(); g.ellipse(dx + ox, dy + oy, rx, ry, -0.16, 0, Math.PI * 2); g.fill();
      });
    }
    // 霜花 / 冰晶小十字
    for (var crystal = 0; crystal < 55; crystal += 1) {
      var cx = random() * size;
      var cy = random() * size;
      var r = 2 + random() * 3;
      g.strokeStyle = "rgba(232,248,252," + (0.10 + random() * 0.18).toFixed(3) + ")";
      g.lineWidth = 0.9;
      g.beginPath(); g.moveTo(cx - r, cy); g.lineTo(cx + r, cy); g.moveTo(cx, cy - r); g.lineTo(cx, cy + r); g.stroke();
    }
    scatterStains(g, random, size, 6, [5, 17, 26], 0.26, 56);
  }

  function makeGroundTile(env) {
    var canvas = makeCanvas(512, 512);
    var g = canvas.getContext("2d");
    if (!g) { return canvas; }
    if (env === "futureTech") { paintFutureGround(g, 512); }
    else if (env === "ancientRuins") { paintRuinsGround(g, 512); }
    else if (env === "darkTunnel") { paintTunnelGround(g, 512); }
    else if (env === "forbiddenLab") { paintLabGround(g, 512); }
    else if (env === "cloudOcean") { paintSkyGround(g, 512); }
    else if (env === "frostOutpost") { paintFrostGround(g, 512); }
    return canvas;
  }

  function getGroundPattern(ctx, env) {
    var id = PALETTES[env] ? env : "futureTech";
    if (!groundTiles[id]) { groundTiles[id] = makeGroundTile(id); }
    if (!groundPatterns[id]) { groundPatterns[id] = ctx.createPattern(groundTiles[id], "repeat"); }
    return groundPatterns[id];
  }

  S.getGroundTile = function (env) {
    var id = PALETTES[env] ? env : "futureTech";
    if (!groundTiles[id]) { groundTiles[id] = makeGroundTile(id); }
    return groundTiles[id];
  };

  // 地面贴花：按 256 世界像素的格子哈希，同一位置跨 chunk 完全一致。
  function paintGroundDecals(ctx, env, left, top, right, bottom) {
    var p = PALETTES[env] || PALETTES.futureTech;
    var cell = 256;
    var startX = Math.floor(left / cell) - 1;
    var endX = Math.floor(right / cell) + 1;
    var startY = Math.floor(top / cell) - 1;
    var endY = Math.floor(bottom / cell) + 1;
    ctx.save();
    for (var gy = startY; gy <= endY; gy += 1) {
      for (var gx = startX; gx <= endX; gx += 1) {
        var roll = hash(gx, gy, 1111 + env.length);
        var x = gx * cell + 28 + hash(gx, gy, 1112) * 196;
        var y = gy * cell + 28 + hash(gx, gy, 1113) * 196;
        if (!boundsOverlap(x - 120, y - 80, 260, 180, left, top, right, bottom)) { continue; }
        if (env === "futureTech") {
          if (roll < 0.34) {
            // 埋在甲板里的线缆槽
            ctx.strokeStyle = "rgba(5,15,20,0.55)"; ctx.lineWidth = 9; ctx.lineCap = "round";
            ctx.beginPath(); ctx.moveTo(x - 68, y - 12); ctx.lineTo(x - 20, y - 12); ctx.quadraticCurveTo(x, y - 12, x + 4, y + 8); ctx.lineTo(x + 4, y + 34); ctx.stroke();
            ctx.strokeStyle = rgba(p.accent, 0.28); ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(x - 68, y - 12); ctx.lineTo(x - 20, y - 12); ctx.quadraticCurveTo(x, y - 12, x + 4, y + 8); ctx.lineTo(x + 4, y + 34); ctx.stroke();
            ctx.fillStyle = rgba(p.accent, 0.4); ctx.beginPath(); ctx.arc(x - 68, y - 12, 3, 0, Math.PI * 2); ctx.fill();
          } else if (roll < 0.5) {
            ctx.fillStyle = "rgba(195,228,229,0.22)"; ctx.font = "700 9px Consolas, monospace"; ctx.textAlign = "left";
            ctx.fillText("SECTOR " + (String.fromCharCode(65 + Math.floor(hash(gx, gy, 1114) * 6))) + "-" + (10 + Math.floor(hash(gx, gy, 1115) * 80)), x, y);
          } else if (roll > 0.88) {
            ctx.fillStyle = rgba(p.accent, 0.26); ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = rgba(p.accent, 0.16); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 13, 0, Math.PI * 2); ctx.stroke();
          }
        } else if (env === "ancientRuins") {
          if (roll < 0.38) {
            // 风沙纹
            ctx.strokeStyle = "rgba(222,192,133,0.16)"; ctx.lineWidth = 1.4;
            for (var ripple = 0; ripple < 4; ripple += 1) {
              ctx.beginPath(); ctx.moveTo(x - 70 + ripple * 7, y - 12 + ripple * 9);
              ctx.bezierCurveTo(x - 28, y - 28 + ripple * 9, x + 22, y + 2 + ripple * 9, x + 70 - ripple * 5, y - 8 + ripple * 9); ctx.stroke();
            }
          } else if (roll < 0.55) {
            // 碎石与断裂的柱础
            for (var stone = 0; stone < 5; stone += 1) {
              var sx = x + (hash(gx, gy, 1120 + stone) - 0.5) * 50;
              var sy = y + (hash(gx, gy, 1130 + stone) - 0.5) * 28;
              ctx.fillStyle = "rgba(32,25,17,0.45)"; ctx.beginPath(); ctx.ellipse(sx + 2, sy + 3, 7, 4, 0, 0, Math.PI * 2); ctx.fill();
              ctx.fillStyle = "rgba(169,143,98,0.46)"; ctx.beginPath(); ctx.ellipse(sx, sy, 6, 3.5, stone, 0, Math.PI * 2); ctx.fill();
            }
          } else if (roll > 0.9) {
            // 半埋在沙里的残破日轮
            ctx.strokeStyle = "rgba(236,199,121,0.22)"; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(x, y, 20, 0, Math.PI * 2); ctx.stroke();
            for (var tick = 0; tick < 8; tick += 1) {
              var angle = tick * Math.PI / 4;
              ctx.beginPath(); ctx.moveTo(x + Math.cos(angle) * 24, y + Math.sin(angle) * 24); ctx.lineTo(x + Math.cos(angle) * 32, y + Math.sin(angle) * 32); ctx.stroke();
            }
          }
        } else if (env === "darkTunnel") {
          if (roll < 0.42) {
            // 水洼：深色不规则水面 + 一道高光
            ctx.fillStyle = "rgba(4,16,21,0.5)";
            ctx.beginPath(); ctx.ellipse(x, y, 42 + roll * 70, 16 + roll * 22, -0.12, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "rgba(42,93,98,0.30)";
            ctx.beginPath(); ctx.ellipse(x - 4, y - 2, 32 + roll * 50, 9 + roll * 14, -0.12, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = "rgba(160,224,218,0.27)"; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.ellipse(x - 4, y - 2, 25 + roll * 40, 7 + roll * 10, -0.12, Math.PI * 1.1, Math.PI * 1.78); ctx.stroke();
          } else if (roll < 0.7) {
            // 苔藓沿缝
            for (var moss = 0; moss < 6; moss += 1) {
              ctx.fillStyle = moss % 2 ? "rgba(95,135,77,0.24)" : "rgba(56,91,59,0.30)";
              ctx.beginPath(); ctx.ellipse(x + (hash(gx, gy, 1140 + moss) - 0.5) * 100, y + (hash(gx, gy, 1150 + moss) - 0.5) * 36, 10 + hash(gx, gy, 1160 + moss) * 15, 3 + hash(gx, gy, 1161 + moss) * 4, 0, 0, Math.PI * 2); ctx.fill();
            }
          } else if (roll > 0.9) {
            // 滴水涟漪
            ctx.strokeStyle = "rgba(155,218,212,0.22)"; ctx.lineWidth = 1.2;
            for (var ring = 0; ring < 3; ring += 1) { ctx.beginPath(); ctx.ellipse(x, y, 8 + ring * 10, 3 + ring * 4, 0, 0, Math.PI * 2); ctx.stroke(); }
          }
        } else if (env === "forbiddenLab") {
          if (roll < 0.3) {
            // 警戒胶带
            ctx.save(); ctx.translate(x, y); ctx.rotate(-0.05 + hash(gx, gy, 1170) * 0.1);
            ctx.fillStyle = "rgba(214,180,84,0.18)"; ctx.fillRect(-68, -7, 136, 14);
            ctx.strokeStyle = "rgba(230,194,94,0.30)"; ctx.lineWidth = 4;
            for (var band = -68; band < 72; band += 20) { ctx.beginPath(); ctx.moveTo(band, 7); ctx.lineTo(band + 14, -7); ctx.stroke(); }
            ctx.restore();
          } else if (roll < 0.52) {
            // 化学液迹
            var color = roll < 0.41 ? [147, 211, 83] : [174, 92, 202];
            var grad = ctx.createRadialGradient(x, y, 2, x, y, 44);
            grad.addColorStop(0, rgba(color, 0.30)); grad.addColorStop(0.55, rgba(color, 0.14)); grad.addColorStop(1, rgba(color, 0));
            ctx.fillStyle = grad; ctx.beginPath(); ctx.ellipse(x, y, 48, 25, 0.3, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = rgba(color, 0.38); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.ellipse(x - 4, y - 1, 26, 10, 0.3, 0, Math.PI * 2); ctx.stroke();
          } else if (roll > 0.84) {
            drawBiohazardMark(ctx, x, y, 18, "rgba(177,214,127,1)", 0.17);
          }
        } else if (env === "cloudOcean") {
          if (roll < 0.38) {
            // 云影漂过甲板
            var cloud = ctx.createRadialGradient(x, y, 2, x, y, 72);
            cloud.addColorStop(0, "rgba(210,240,246,0.14)"); cloud.addColorStop(0.6, "rgba(184,227,238,0.07)"); cloud.addColorStop(1, "rgba(180,225,236,0)");
            ctx.fillStyle = cloud; ctx.beginPath(); ctx.ellipse(x, y, 80, 34, 0.12, 0, Math.PI * 2); ctx.fill();
          } else if (roll < 0.58) {
            // 风痕
            ctx.strokeStyle = "rgba(222,246,248,0.14)"; ctx.lineWidth = 1.3; ctx.lineCap = "round";
            for (var gust = 0; gust < 4; gust += 1) {
              var gx2 = x - 52 + gust * 6; var gy2 = y - 16 + gust * 10;
              ctx.beginPath(); ctx.moveTo(gx2, gy2); ctx.quadraticCurveTo(gx2 + 28, gy2 - 9, gx2 + 56, gy2 - 1); ctx.quadraticCurveTo(gx2 + 76, gy2 + 5, gx2 + 88, gy2 - 4); ctx.stroke();
            }
          } else if (roll > 0.88) {
            // 甲板铜钉 / 小罗盘
            ctx.strokeStyle = "rgba(242,212,146,0.28)"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(x - 18, y); ctx.lineTo(x + 18, y); ctx.moveTo(x, y - 18); ctx.lineTo(x, y + 18); ctx.stroke();
          }
        } else if (env === "frostOutpost") {
          if (roll < 0.4) {
            // 雪堆
            var snow = ctx.createRadialGradient(x - 8, y - 5, 2, x, y, 52);
            snow.addColorStop(0, "rgba(238,249,252,0.34)"); snow.addColorStop(0.62, "rgba(204,234,243,0.16)"); snow.addColorStop(1, "rgba(190,226,238,0)");
            ctx.fillStyle = snow; ctx.beginPath(); ctx.ellipse(x, y, 58, 24, -0.18, 0, Math.PI * 2); ctx.fill();
          } else if (roll < 0.6) {
            // 冰裂
            ctx.strokeStyle = "rgba(219,245,251,0.27)"; ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.moveTo(x - 44, y - 12); ctx.lineTo(x - 10, y - 4); ctx.lineTo(x + 8, y + 10); ctx.lineTo(x + 34, y + 6); ctx.lineTo(x + 56, y + 20);
            ctx.moveTo(x + 8, y + 10); ctx.lineTo(x + 18, y - 14); ctx.lineTo(x + 44, y - 24); ctx.stroke();
          } else if (roll > 0.89) {
            // 被雪压住的信标灯
            ctx.fillStyle = "rgba(255,166,112,0.42)"; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = "rgba(255,166,112,0.22)"; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2); ctx.stroke();
          }
        }
      }
    }
    ctx.restore();
  }

  S.paintGround = function (ctx, worldMap, left, top, right, bottom, theme) {
    if (!ctx || !worldMap) { return false; }
    var env = worldMap.environmentId || "futureTech";
    if (!PALETTES[env]) { env = "futureTech"; }
    var p = PALETTES[env];
    ctx.save();
    ctx.fillStyle = rgba(p.dark, 1);
    ctx.fillRect(left, top, right - left, bottom - top);
    var pattern = getGroundPattern(ctx, env);
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(left, top, right - left, bottom - top);
      // 第二层轻微缩放叠加，把 512 周期打散（与旧 BOSS 荒地的做法一致）。
      ctx.save();
      ctx.globalAlpha = 0.16;
      ctx.translate(173, 97);
      ctx.scale(1.37, 1.37);
      ctx.fillStyle = pattern;
      ctx.fillRect((left - 173) / 1.37, (top - 97) / 1.37, (right - left) / 1.37 + 2, (bottom - top) / 1.37 + 2);
      ctx.restore();
    }
    // 大尺度明暗，让连续甲板 / 石板不会像平铺壁纸。
    for (var gy = Math.floor(top / 384) - 1; gy <= Math.floor(bottom / 384) + 1; gy += 1) {
      for (var gx = Math.floor(left / 384) - 1; gx <= Math.floor(right / 384) + 1; gx += 1) {
        var roll = hash(gx, gy, 1200 + env.length);
        var cx = (gx + 0.5 + (hash(gx, gy, 1201) - 0.5) * 0.4) * 384;
        var cy = (gy + 0.5 + (hash(gx, gy, 1202) - 0.5) * 0.4) * 384;
        var radius = 190 + hash(gx, gy, 1203) * 110;
        var grad = ctx.createRadialGradient(cx, cy, 8, cx, cy, radius);
        if (roll > 0.5) {
          grad.addColorStop(0, rgba(p.light, 0.10)); grad.addColorStop(0.55, rgba(p.light, 0.035)); grad.addColorStop(1, rgba(p.light, 0));
        } else {
          grad.addColorStop(0, rgba(p.seam, 0.22)); grad.addColorStop(0.55, rgba(p.seam, 0.08)); grad.addColorStop(1, rgba(p.seam, 0));
        }
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.fill();
      }
    }
    paintGroundDecals(ctx, env, left, top, right, bottom);
    ctx.restore();
    return true;
  };

  // ---------------------------------------------------------------- 墙体材质

  function makeWallTile(env, kind, boss) {
    var size = 128;
    var canvas = makeCanvas(size, size);
    var g = canvas.getContext("2d");
    if (!g) { return canvas; }
    var p = PALETTES[env] || PALETTES.futureTech;
    var seed = 0x51A7E000 + env.length * 131 + (kind === "B" ? 17 : 3) + (boss ? 19 : 0);
    var random = rng(seed);
    var lower = kind === "B";
    mineralBase(g, size, p.dark, p.mid, p.light, seed & 0xffff, 900 + env.length);

    if (env === "futureTech") {
      // 深色合金装甲板：中央分割线 + 四角螺栓 + 能量窗。
      var panel = lower ? mix(p.mid, p.warm, 0.24) : mix(p.mid, p.metal, 0.26);
      g.fillStyle = rgba(panel, 0.55); g.fillRect(4, 4, size - 8, size - 8);
      g.strokeStyle = "rgba(2,10,14,0.82)"; g.lineWidth = 3; g.strokeRect(3, 3, size - 6, size - 6);
      g.strokeStyle = "rgba(132,209,216,0.2)"; g.lineWidth = 1; g.beginPath(); g.moveTo(6, 6); g.lineTo(size - 6, 6); g.moveTo(6, 6); g.lineTo(6, size - 6); g.stroke();
      g.fillStyle = "rgba(3,12,17,0.5)"; g.fillRect(15, 52, 98, 24);
      g.strokeStyle = rgba(lower ? p.warm : p.accent, 0.28); g.lineWidth = 1.2; g.strokeRect(15.5, 52.5, 97, 23);
      for (var vent = 0; vent < 7; vent += 1) {
        g.fillStyle = rgba(lower ? p.warm : p.accent, lower ? 0.32 : 0.22);
        g.fillRect(23 + vent * 12, 58, 6, 12);
      }
      g.strokeStyle = rgba(p.accent, lower ? 0.26 : 0.4); g.lineWidth = 2;
      g.beginPath(); g.moveTo(18, 27); g.lineTo(48, 27); g.lineTo(60, 39); g.lineTo(100, 39); g.stroke();
      drawBolt(g, 13, 13, 2.8, "rgba(1,8,12,0.85)", "rgba(170,220,224,0.4)");
      drawBolt(g, 115, 13, 2.8, "rgba(1,8,12,0.85)", "rgba(170,220,224,0.4)");
      drawBolt(g, 13, 115, 2.8, "rgba(1,8,12,0.85)", "rgba(170,220,224,0.3)");
      drawBolt(g, 115, 115, 2.8, "rgba(1,8,12,0.85)", "rgba(170,220,224,0.3)");
    } else if (env === "ancientRuins") {
      // 砂岩大块 / 泥砖：横向砌缝 + 错缝竖缝。
      var courses = lower ? 6 : 4;
      var courseHeight = size / courses;
      for (var course = 0; course < courses; course += 1) {
        var top = course * courseHeight;
        var offset = course % 2 ? size / (lower ? 8 : 6) : 0;
        var width = lower ? 32 : 64;
        for (var col = -1; col < size / width + 1; col += 1) {
          var bx = col * width + offset;
          var tone = hash(col, course, seed);
          var fill = mix(p.dark, p.light, lower ? 0.28 + tone * 0.42 : 0.34 + tone * 0.42);
          g.fillStyle = rgba(fill, 0.72); g.fillRect(bx + 1, top + 1, width - 2, courseHeight - 2);
          g.fillStyle = "rgba(250,221,164,0.14)"; g.fillRect(bx + 2, top + 2, width - 4, 1.4);
          g.fillStyle = "rgba(30,22,13,0.42)"; g.fillRect(bx + 1, top + courseHeight - 3, width - 2, 2);
          if (tone > 0.66) {
            g.strokeStyle = "rgba(36,26,16,0.5)"; g.lineWidth = 1.1;
            g.beginPath(); g.moveTo(bx + width * 0.3, top + 4); g.lineTo(bx + width * 0.5, top + courseHeight * 0.55); g.lineTo(bx + width * 0.4, top + courseHeight - 4); g.stroke();
          }
          if (lower && tone > 0.78) {
            g.fillStyle = "rgba(80,86,45,0.26)"; g.beginPath(); g.ellipse(bx + width * 0.6, top + courseHeight - 3, width * 0.3, 2.6, 0, 0, Math.PI * 2); g.fill();
          }
        }
      }
      if (!lower) {
        g.strokeStyle = "rgba(247,210,139,0.24)"; g.lineWidth = 2;
        g.beginPath(); g.arc(64, 64, 26, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.arc(64, 64, 9, 0, Math.PI * 2); g.stroke();
        for (var ray = 0; ray < 8; ray += 1) {
          var angle = ray * Math.PI / 4;
          g.beginPath(); g.moveTo(64 + Math.cos(angle) * 13, 64 + Math.sin(angle) * 13); g.lineTo(64 + Math.cos(angle) * 34, 64 + Math.sin(angle) * 34); g.stroke();
        }
      }
    } else if (env === "darkTunnel") {
      // 潮湿石砌：不规则大石 + 苔缝 + 滴水。
      var blocks = lower ? 4 : 3;
      var bh = size / blocks;
      for (var row = 0; row < blocks; row += 1) {
        var off = row % 2 ? 24 : 0;
        for (var c = -1; c < 4; c += 1) {
          var x = c * 56 + off;
          var y = row * bh;
          var t = hash(c, row, seed + 1);
          g.fillStyle = rgba(mix(p.dark, p.light, 0.2 + t * 0.36), 0.66);
          roundedRectPath(g, x + 2, y + 2, 52, bh - 4, 6); g.fill();
          g.strokeStyle = "rgba(3,8,10,0.68)"; g.lineWidth = 2.4; g.stroke();
          g.strokeStyle = "rgba(169,205,198,0.16)"; g.lineWidth = 1.2;
          g.beginPath(); g.moveTo(x + 7, y + 7); g.lineTo(x + 43, y + 6); g.stroke();
          if (t > 0.68) {
            g.fillStyle = "rgba(85,126,78,0.32)";
            g.beginPath(); g.ellipse(x + 24, y + bh - 5, 17, 4, 0, 0, Math.PI * 2); g.fill();
          }
        }
      }
      // 滴水痕
      for (var drip = 0; drip < 5; drip += 1) {
        var dx = 12 + random() * 100;
        g.fillStyle = "rgba(3,10,13,0.32)"; g.fillRect(dx, 0, 2 + random() * 3, 40 + random() * 70);
      }
    } else if (env === "forbiddenLab") {
      // 密封实验舱壁：橄榄灰搪瓷板 + 警戒条 + 观察窗。
      g.fillStyle = rgba(mix(p.mid, p.metal, 0.22), 0.55); g.fillRect(4, 4, size - 8, size - 8);
      g.strokeStyle = "rgba(4,8,5,0.82)"; g.lineWidth = 3; g.strokeRect(3, 3, size - 6, size - 6);
      g.strokeStyle = "rgba(198,223,159,0.18)"; g.lineWidth = 1; g.beginPath(); g.moveTo(6, 6); g.lineTo(size - 6, 6); g.moveTo(6, 6); g.lineTo(6, size - 6); g.stroke();
      g.fillStyle = "rgba(4,9,5,0.56)"; g.fillRect(22, 38, 84, 50);
      g.strokeStyle = "rgba(169,192,128,0.26)"; g.lineWidth = 1.3; g.strokeRect(22.5, 38.5, 83, 49);
      g.fillStyle = lower ? "rgba(208,174,84,0.28)" : "rgba(167,242,107,0.16)";
      g.fillRect(31, 46, 66, 6);
      if (!lower) drawBiohazardMark(g, 64, 70, 15, "rgba(202,231,159,1)", 0.38);
      else {
        g.strokeStyle = "rgba(224,186,86,0.42)"; g.lineWidth = 3;
        for (var stripe = -30; stripe < 130; stripe += 18) {
          g.beginPath(); g.moveTo(stripe, 94); g.lineTo(stripe + 18, 76); g.stroke();
        }
      }
      drawBolt(g, 12, 12, 2.6, "rgba(2,6,3,0.85)", "rgba(194,219,158,0.32)");
      drawBolt(g, 116, 116, 2.6, "rgba(2,6,3,0.85)", "rgba(194,219,158,0.25)");
    } else if (env === "cloudOcean") {
      if (lower) {
        // 天甲板货箱 / 柚木板：水平板缝 + 黄铜包角。
        g.fillStyle = rgba(mix(p.dark, p.warm, 0.3), 0.62); g.fillRect(3, 3, size - 6, size - 6);
        for (var plank = 0; plank < 4; plank += 1) {
          var py = plank * 32;
          g.fillStyle = "rgba(5,18,25,0.56)"; g.fillRect(0, py, size, 3);
          g.fillStyle = "rgba(231,209,160,0.12)"; g.fillRect(0, py + 3, size, 1.2);
        }
        g.strokeStyle = "rgba(233,206,145,0.38)"; g.lineWidth = 3;
        g.beginPath(); g.moveTo(7, 8); g.lineTo(121, 8); g.moveTo(7, 8); g.lineTo(7, 120); g.stroke();
        for (var nail = 0; nail < 5; nail += 1) drawBolt(g, 16 + nail * 24, 18, 2.2, "rgba(37,28,15,0.8)", "rgba(248,220,152,0.55)");
      } else {
        // 青蓝钢制舱壁 + 铆钉带 + 黄铜镶边。
        g.fillStyle = rgba(mix(p.mid, p.metal, 0.2), 0.52); g.fillRect(4, 4, size - 8, size - 8);
        g.strokeStyle = "rgba(5,17,24,0.8)"; g.lineWidth = 3; g.strokeRect(3, 3, size - 6, size - 6);
        g.strokeStyle = "rgba(205,234,238,0.22)"; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(6, 64); g.lineTo(122, 64); g.moveTo(64, 6); g.lineTo(64, 122); g.stroke();
        g.strokeStyle = "rgba(231,202,137,0.36)"; g.lineWidth = 2;
        g.beginPath(); g.moveTo(17, 106); g.quadraticCurveTo(32, 84, 46, 104); g.quadraticCurveTo(62, 82, 78, 104); g.quadraticCurveTo(94, 84, 110, 104); g.stroke();
        for (var rivet = 0; rivet < 5; rivet += 1) {
          drawBolt(g, 16 + rivet * 24, 14, 2.6, "rgba(4,14,20,0.8)", "rgba(211,239,240,0.4)");
          drawBolt(g, 16 + rivet * 24, 114, 2.6, "rgba(4,14,20,0.8)", "rgba(211,239,240,0.3)");
        }
      }
    } else if (env === "frostOutpost") {
      // 冻土钢板 / 冰砖：冷蓝底 + 霜白边缘。
      g.fillStyle = rgba(mix(p.mid, p.light, lower ? 0.34 : 0.18), 0.52); g.fillRect(4, 4, size - 8, size - 8);
      g.strokeStyle = "rgba(4,17,25,0.82)"; g.lineWidth = 3; g.strokeRect(3, 3, size - 6, size - 6);
      g.strokeStyle = "rgba(226,247,252,0.24)"; g.lineWidth = 1.2; g.beginPath(); g.moveTo(6, 6); g.lineTo(122, 6); g.moveTo(6, 6); g.lineTo(6, 122); g.stroke();
      g.strokeStyle = "rgba(218,246,253,0.28)"; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(20, 24); g.lineTo(46, 48); g.lineTo(40, 78); g.lineTo(68, 106); g.moveTo(46, 48); g.lineTo(84, 36); g.lineTo(108, 54); g.stroke();
      // 顶部积雪
      g.fillStyle = "rgba(232,248,252,0.26)";
      g.beginPath(); g.moveTo(0, 0); g.lineTo(size, 0); g.lineTo(size, 10 + random() * 5); g.lineTo(100, 14); g.lineTo(80, 9); g.lineTo(54, 17); g.lineTo(28, 10); g.lineTo(0, 15); g.closePath(); g.fill();
      if (lower) {
        for (var ice = 0; ice < 4; ice += 1) {
          g.strokeStyle = "rgba(5,22,31,0.36)"; g.lineWidth = 1.4;
          g.beginPath(); g.moveTo(0, 32 + ice * 32); g.lineTo(size, 32 + ice * 32); g.stroke();
        }
      }
      drawBolt(g, 13, 115, 2.5, "rgba(3,13,20,0.82)", "rgba(230,248,252,0.35)");
      drawBolt(g, 115, 115, 2.5, "rgba(3,13,20,0.82)", "rgba(230,248,252,0.35)");
    }
    // 统一边角破损 / 旧化
    scatterScratches(g, random, size, 24, ["rgba(235,239,215,0.10)", "rgba(5,9,8,0.26)"]);
    // 材质微表面：凹坑 / 点蚀 / 边角磨亮。只在首帧生成一次，烘进墙砖缓存。
    for (var pit = 0; pit < 120; pit += 1) {
      var pitX = random() * size;
      var pitY = random() * size;
      var pitR = 0.45 + random() * 1.45;
      g.fillStyle = random() > 0.42 ? "rgba(2,6,7," + (0.10 + random() * 0.16).toFixed(3) + ")" : "rgba(238,241,222," + (0.05 + random() * 0.10).toFixed(3) + ")";
      g.beginPath(); g.ellipse(pitX, pitY, pitR, pitR * (0.55 + random() * 0.35), random() * 3, 0, Math.PI * 2); g.fill();
    }
    // 近边缘掉漆 / 崩边：让墙块不是一块完美无瑕的瓷砖。
    for (var nick = 0; nick < 9; nick += 1) {
      var edge = Math.floor(random() * 4);
      var nx = edge === 0 || edge === 2 ? random() * size : (edge === 1 ? size - 2 : 2);
      var ny = edge === 0 || edge === 2 ? (edge === 0 ? 2 : size - 2) : random() * size;
      var nw = 3 + random() * 9;
      var nh = 2 + random() * 4;
      g.fillStyle = "rgba(22,25,22,0.34)";
      g.beginPath(); g.moveTo(nx, ny); g.lineTo(nx + nw, ny + nh * 0.4); g.lineTo(nx + nw * 0.55, ny + nh); g.closePath(); g.fill();
    }
    // 斜向受光：金属 / 冰面有轻微反光，石质更哑。
    var sheen = g.createLinearGradient(0, 0, size, size);
    sheen.addColorStop(0, "rgba(255,248,222,0.075)");
    sheen.addColorStop(0.34, "rgba(255,248,222,0.015)");
    sheen.addColorStop(0.62, "rgba(255,255,255,0)");
    sheen.addColorStop(1, "rgba(3,8,9,0.09)");
    g.fillStyle = sheen; g.fillRect(0, 0, size, size);
    // 倒角高光 / 阴影：西北亮、东南暗，让每一块墙砖都有厚度。
    g.strokeStyle = "rgba(242,238,208,0.18)"; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(2.2, size - 2.2); g.lineTo(2.2, 2.2); g.lineTo(size - 2.2, 2.2); g.stroke();
    g.strokeStyle = "rgba(2,7,8,0.44)"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(2.2, size - 2.2); g.lineTo(size - 2.2, size - 2.2); g.lineTo(size - 2.2, 2.2); g.stroke();
    return canvas;
  }

  S.getWallTile = function (env, kind, boss) {
    var id = PALETTES[env] ? env : "futureTech";
    var tileKind = kind === "B" ? "B" : (kind === "I" ? "I" : "#");
    var key = id + "|" + tileKind + "|" + (boss ? "boss" : "normal");
    if (!wallTiles[key]) { wallTiles[key] = makeWallTile(id, tileKind, boss); }
    return wallTiles[key];
  };

  // 返回按世界坐标相位偏移过的 CanvasPattern（供无缓存路径与 buildWallSprite 使用）。
  S.getWallPattern = function (ctx, env, kind, x, y, boss) {
    if (!ctx || !ctx.createPattern) { return null; }
    var id = PALETTES[env] ? env : "futureTech";
    var tileKind = kind === "B" ? "B" : (kind === "I" ? "I" : "#");
    var phaseX = ((Math.round(x) % 128) + 128) % 128;
    var phaseY = ((Math.round(y) % 128) + 128) % 128;
    var key = id + "|" + tileKind + "|" + (boss ? "boss" : "normal") + "|" + phaseX + "," + phaseY;
    if (wallPatterns[key]) { return wallPatterns[key]; }
    var tile = S.getWallTile(id, tileKind, boss);
    var shifted = makeCanvas(128, 128);
    var sg = shifted.getContext("2d");
    if (!sg) { return null; }
    sg.drawImage(tile, -phaseX, -phaseY);
    sg.drawImage(tile, 128 - phaseX, -phaseY);
    sg.drawImage(tile, -phaseX, 128 - phaseY);
    sg.drawImage(tile, 128 - phaseX, 128 - phaseY);
    var pattern = ctx.createPattern(shifted, "repeat");
    if (pattern) { wallPatterns[key] = pattern; }
    return pattern;
  };

  // 墙面 / 顶面细节：由 battlefield.drawEndlessWallAccent 调用。
  S.drawWallOverlay = function (ctx, obstacle, worldMap) {
    if (!ctx || !obstacle || !worldMap) { return false; }
    var env = worldMap.environmentId || "futureTech";
    var p = PALETTES[env] || PALETTES.futureTech;
    var kind = obstacle.kind === "B" ? "B" : "#";
    var k = TankGame.View && TankGame.View.isPitched() ? TankGame.View.k : 1;
    var wallHeights = { "#": 38, "B": 27, "I": 56, "S": 10 };
    var facade = Math.round((wallHeights[obstacle.kind] || 0) / Math.max(0.25, k));
    var x = obstacle.x;
    var y = obstacle.y;
    var size = TILE;
    var topY = y - facade;
    var southKind = worldMap.cells && worldMap.cells[obstacle.row + 1] ? worldMap.cells[obstacle.row + 1][obstacle.column] : ".";
    var southOpen = !southKind || southKind === "." || southKind === "P" || southKind === "E";
    var southHeight = southKind && wallHeights[southKind] ? wallHeights[southKind] : 0;
    var visible = Math.max(0, facade - Math.round(southHeight / Math.max(0.25, k)));
    ctx.save();
    ctx.lineJoin = "round";
    // ---------- 顶面浮雕 ----------
    ctx.save();
    ctx.beginPath(); ctx.rect(x, topY, size, size); ctx.clip();
    // 顶面轮廓：西北受光、东南压暗。地形同类色时（遗迹 / 地道）也能一眼读出障碍边界。
    ctx.strokeStyle = rgba(p.hi, 0.24); ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(x + 1.2, topY + size - 1.2); ctx.lineTo(x + 1.2, topY + 1.2); ctx.lineTo(x + size - 1.2, topY + 1.2); ctx.stroke();
    ctx.strokeStyle = "rgba(2,7,8,0.46)"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x + 1.2, topY + size - 1.2); ctx.lineTo(x + size - 1.2, topY + size - 1.2); ctx.lineTo(x + size - 1.2, topY + 1.2); ctx.stroke();
    // 内嵌压边 + 四角铆钉：先给出统一的金属 / 石材厚度，再叠环境浮雕。
    ctx.strokeStyle = rgba(p.hi, 0.15); ctx.lineWidth = 1;
    ctx.strokeRect(x + 4.5, topY + 4.5, size - 9, size - 9);
    ctx.fillStyle = "rgba(2,7,9,0.25)"; ctx.fillRect(x + 5, topY + size - 8, size - 10, 3);
    drawBolt(ctx, x + 8.5, topY + 8.5, 1.8, "rgba(2,7,9,0.72)", rgba(p.hi, 0.32));
    drawBolt(ctx, x + size - 8.5, topY + 8.5, 1.8, "rgba(2,7,9,0.72)", rgba(p.hi, 0.32));
    drawBolt(ctx, x + 8.5, topY + size - 8.5, 1.8, "rgba(2,7,9,0.72)", rgba(p.hi, 0.2));
    drawBolt(ctx, x + size - 8.5, topY + size - 8.5, 1.8, "rgba(2,7,9,0.72)", rgba(p.hi, 0.2));
    if (env === "futureTech") {
      ctx.strokeStyle = rgba(p.accent, 0.32); ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x + 9, topY + 17); ctx.lineTo(x + 26, topY + 17); ctx.lineTo(x + 34, topY + 9); ctx.lineTo(x + 48, topY + 9); ctx.stroke();
      ctx.fillStyle = rgba(p.accent, 0.46); ctx.beginPath(); ctx.arc(x + 34, topY + 9, 2.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(3,12,17,0.5)"; ctx.fillRect(x + 12, topY + 39, 34, 5);
      ctx.fillStyle = rgba(kind === "B" ? p.warm : p.accent, 0.3); ctx.fillRect(x + 15, topY + 40.5, 18, 2);
    } else if (env === "ancientRuins") {
      if (kind === "#") {
        ctx.strokeStyle = rgba(p.hi, 0.30); ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(x + 30, topY + 29, 12, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(x + 30, topY + 29, 4, 0, Math.PI * 2); ctx.stroke();
        for (var ray = 0; ray < 8; ray += 1) {
          var angle = ray * Math.PI / 4;
          ctx.beginPath(); ctx.moveTo(x + 30 + Math.cos(angle) * 6, topY + 29 + Math.sin(angle) * 6); ctx.lineTo(x + 30 + Math.cos(angle) * 16, topY + 29 + Math.sin(angle) * 16); ctx.stroke();
        }
      } else {
        ctx.strokeStyle = rgba(p.hi, 0.25); ctx.lineWidth = 1.5;
        for (var glyph = 0; glyph < 4; glyph += 1) {
          ctx.beginPath(); ctx.moveTo(x + 12 + glyph * 11, topY + 25); ctx.lineTo(x + 12 + glyph * 11, topY + 36); ctx.lineTo(x + 20 + glyph * 11, topY + 36); ctx.stroke();
        }
      }
      // 边缘苔痕
      ctx.fillStyle = "rgba(96,106,57,0.22)"; ctx.beginPath(); ctx.ellipse(x + 47, topY + 51, 12, 4, 0.2, 0, Math.PI * 2); ctx.fill();
    } else if (env === "darkTunnel") {
      ctx.fillStyle = "rgba(84,123,77,0.28)";
      ctx.beginPath(); ctx.ellipse(x + 10, topY + 50, 13, 5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x + 50, topY + 14, 11, 4, 0.4, 0, Math.PI * 2); ctx.fill();
      if (kind === "#") {
        ctx.fillStyle = "rgba(2,7,9,0.7)"; ctx.fillRect(x + 17, topY + 28, 26, 5);
        ctx.fillStyle = "rgba(121,159,153,0.32)"; ctx.fillRect(x + 20, topY + 29.5, 20, 1.5);
      }
      ctx.strokeStyle = "rgba(163,215,207,0.24)"; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(x + 41, topY + 42, 9, 4, -0.1, 0, Math.PI * 2); ctx.stroke();
    } else if (env === "forbiddenLab") {
      if (kind === "B") {
        ctx.save(); ctx.beginPath(); ctx.rect(x + 8, topY + 39, 44, 11); ctx.clip();
        ctx.fillStyle = "rgba(204,170,81,0.16)"; ctx.fillRect(x + 8, topY + 39, 44, 11);
        ctx.strokeStyle = rgba(p.warm, 0.42); ctx.lineWidth = 4;
        for (var stripe = -20; stripe < 80; stripe += 12) {
          ctx.beginPath(); ctx.moveTo(x + 8 + stripe, topY + 50); ctx.lineTo(x + 8 + stripe + 12, topY + 39); ctx.stroke();
        }
        ctx.restore();
      } else {
        drawBiohazardMark(ctx, x + 31, topY + 30, 12, rgba(p.accent, 1), 0.30);
      }
      ctx.fillStyle = rgba(p.accent, 0.42); ctx.beginPath(); ctx.arc(x + 50, topY + 49, 2.4, 0, Math.PI * 2); ctx.fill();
    } else if (env === "cloudOcean") {
      ctx.strokeStyle = rgba(p.accent, 0.44); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x + 9, topY + 14); ctx.lineTo(x + 51, topY + 14); ctx.lineTo(x + 51, topY + 46); ctx.stroke();
      ctx.strokeStyle = rgba(p.hi, 0.24); ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x + 14, topY + 44); ctx.quadraticCurveTo(x + 22, topY + 30, x + 30, topY + 43); ctx.quadraticCurveTo(x + 38, topY + 29, x + 47, topY + 43); ctx.stroke();
      ctx.fillStyle = rgba(p.warm, 0.5); ctx.beginPath(); ctx.arc(x + 31, topY + 23, 2.6, 0, Math.PI * 2); ctx.fill();
    } else if (env === "frostOutpost") {
      // 顶面覆雪：从西北角不规则铺开。
      ctx.fillStyle = "rgba(229,247,251,0.38)";
      ctx.beginPath(); ctx.moveTo(x, topY); ctx.lineTo(x + 44, topY); ctx.lineTo(x + 37, topY + 9); ctx.lineTo(x + 28, topY + 7); ctx.lineTo(x + 21, topY + 15); ctx.lineTo(x + 10, topY + 11); ctx.lineTo(x, topY + 19); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "rgba(219,245,252,0.32)"; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(x + 36, topY + 31); ctx.lineTo(x + 45, topY + 38); ctx.lineTo(x + 42, topY + 48); ctx.stroke();
      ctx.fillStyle = rgba(p.accent, 0.42); ctx.beginPath(); ctx.arc(x + 47, topY + 15, 2.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    // ---------- 朝南立面（露出来的部分） ----------
    if (visible > 1) {
      var faceTop = y + size - facade;
      ctx.save();
      ctx.beginPath(); ctx.rect(x, faceTop, size, visible); ctx.clip();
      if (env === "futureTech") {
        ctx.fillStyle = "rgba(3,13,18,0.52)"; ctx.fillRect(x + 18, faceTop + 4, 24, visible - 6);
        ctx.fillStyle = rgba(p.accent, 0.5); ctx.fillRect(x + 22, faceTop + 6, 16, 3);
        ctx.fillStyle = rgba(p.accent, 0.2); ctx.fillRect(x + 22, faceTop + 11, 16, 1.5);
        ctx.strokeStyle = "rgba(130,190,195,0.26)"; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(x + 6, faceTop + 3); ctx.lineTo(x + 6, faceTop + visible - 3); ctx.moveTo(x + 54, faceTop + 3); ctx.lineTo(x + 54, faceTop + visible - 3); ctx.stroke();
      } else if (env === "ancientRuins") {
        ctx.strokeStyle = rgba(p.hi, 0.32); ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(x + 10, faceTop + 8); ctx.lineTo(x + 50, faceTop + 8); ctx.moveTo(x + 10, faceTop + 13); ctx.lineTo(x + 42, faceTop + 13); ctx.stroke();
        ctx.fillStyle = "rgba(83,91,49,0.28)"; ctx.beginPath(); ctx.ellipse(x + 16, faceTop + visible - 4, 15, 4, 0, 0, Math.PI * 2); ctx.fill();
      } else if (env === "darkTunnel") {
        ctx.strokeStyle = "rgba(148,205,198,0.25)"; ctx.lineWidth = 1.4;
        for (var drop = 0; drop < 3; drop += 1) {
          var dx = x + 13 + drop * 16;
          ctx.beginPath(); ctx.moveTo(dx, faceTop + 2); ctx.lineTo(dx, faceTop + 10 + drop * 2); ctx.stroke();
          ctx.fillStyle = "rgba(154,216,207,0.42)"; ctx.beginPath(); ctx.arc(dx, faceTop + 13 + drop * 2, 1.4, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = "rgba(84,124,77,0.34)"; ctx.beginPath(); ctx.ellipse(x + 44, faceTop + visible - 3, 14, 4, 0, 0, Math.PI * 2); ctx.fill();
      } else if (env === "forbiddenLab") {
        ctx.save(); ctx.beginPath(); ctx.rect(x + 5, faceTop + visible - 14, 50, 12); ctx.clip();
        ctx.fillStyle = "rgba(202,169,80,0.20)"; ctx.fillRect(x + 5, faceTop + visible - 14, 50, 12);
        ctx.strokeStyle = rgba(p.warm, 0.52); ctx.lineWidth = 5;
        for (var band = -30; band < 80; band += 16) {
          ctx.beginPath(); ctx.moveTo(x + band, faceTop + visible - 2); ctx.lineTo(x + band + 14, faceTop + visible - 14); ctx.stroke();
        }
        ctx.restore();
        ctx.fillStyle = rgba(p.accent, 0.5); ctx.beginPath(); ctx.arc(x + 45, faceTop + 8, 2.3, 0, Math.PI * 2); ctx.fill();
      } else if (env === "cloudOcean") {
        ctx.strokeStyle = rgba(p.accent, 0.44); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x + 6, faceTop + 8); ctx.lineTo(x + 54, faceTop + 8); ctx.stroke();
        ctx.fillStyle = rgba(p.warm, 0.4);
        ctx.beginPath(); ctx.arc(x + 12, faceTop + 8, 2.2, 0, Math.PI * 2); ctx.arc(x + 48, faceTop + 8, 2.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "rgba(207,235,239,0.2)"; ctx.fillRect(x + 21, faceTop + 15, 18, 2);
      } else if (env === "frostOutpost") {
        // 冰棱
        ctx.fillStyle = "rgba(216,243,250,0.5)";
        for (var icicle = 0; icicle < 5; icicle += 1) {
          var ix = x + 7 + icicle * 11;
          var length = 5 + (icicle % 3) * 4;
          ctx.beginPath(); ctx.moveTo(ix - 2.4, faceTop + 1); ctx.lineTo(ix + 2.4, faceTop + 1); ctx.lineTo(ix, faceTop + length); ctx.closePath(); ctx.fill();
        }
        ctx.fillStyle = "rgba(229,247,251,0.22)"; ctx.beginPath(); ctx.ellipse(x + 34, faceTop + visible - 3, 24, 4, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    // ---------- 墙脚环境过渡（代替通用草边） ----------
    if (southOpen) {
      var footY = y + size;
      ctx.save();
      if (env === "ancientRuins") {
        ctx.fillStyle = "rgba(203,171,111,0.28)";
        ctx.beginPath(); ctx.ellipse(x + 30, footY + 2, 30, 7, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "rgba(137,122,70,0.5)"; ctx.lineWidth = 1.2;
        for (var blade = 0; blade < 5; blade += 1) {
          var bx = x + 12 + blade * 9;
          ctx.beginPath(); ctx.moveTo(bx, footY + 3); ctx.lineTo(bx + (blade - 2) * 2, footY - 7 - (blade % 2) * 3); ctx.stroke();
        }
      } else if (env === "darkTunnel") {
        ctx.fillStyle = "rgba(3,13,17,0.42)"; ctx.beginPath(); ctx.ellipse(x + 32, footY + 3, 31, 7, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "rgba(80,122,78,0.36)";
        ctx.beginPath(); ctx.ellipse(x + 12, footY + 1, 12, 4, 0, 0, Math.PI * 2); ctx.ellipse(x + 48, footY, 10, 3.5, 0, 0, Math.PI * 2); ctx.fill();
      } else if (env === "frostOutpost") {
        ctx.fillStyle = "rgba(229,247,251,0.36)";
        ctx.beginPath(); ctx.ellipse(x + 30, footY + 2, 32, 8, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "rgba(250,254,255,0.38)"; ctx.beginPath(); ctx.ellipse(x + 22, footY - 1, 16, 3.4, 0, 0, Math.PI * 2); ctx.fill();
      } else if (env === "forbiddenLab") {
        ctx.fillStyle = "rgba(2,8,4,0.4)"; ctx.fillRect(x + 4, footY, 52, 3);
        ctx.fillStyle = rgba(p.accent, 0.16); ctx.beginPath(); ctx.ellipse(x + 42, footY + 4, 14, 4, 0, 0, Math.PI * 2); ctx.fill();
      } else if (env === "cloudOcean") {
        ctx.fillStyle = "rgba(216,243,248,0.16)"; ctx.beginPath(); ctx.ellipse(x + 20, footY + 3, 26, 5, 0, 0, Math.PI * 2); ctx.ellipse(x + 48, footY + 1, 18, 4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "rgba(4,16,23,0.28)"; ctx.fillRect(x + 6, footY, 48, 2);
      } else {
        ctx.fillStyle = "rgba(2,8,11,0.38)"; ctx.fillRect(x + 4, footY, 52, 2);
        ctx.fillStyle = rgba(p.accent, 0.15); ctx.fillRect(x + 26, footY + 2, 20, 1);
      }
      ctx.restore();
    }
    ctx.restore();
    return true;
  };

  // ---------------------------------------------------------------- 环境专属地标装饰

  var DECOR_PAD = 7;
  var DECOR_SS = 2;
  var SIGNATURE_DECOR = {
    futureTech: ["techRelay", "holoTerminal"],
    ancientRuins: ["ruinColumn", "rubble"],
    darkTunnel: ["mineCart", "drum"],
    forbiddenLab: ["specimenTank", "labConsole"],
    cloudOcean: ["skyBeacon"],
    frostOutpost: ["iceSpire", "snowHeater"]
  };
  S.signatureDecor = SIGNATURE_DECOR;

  function paintTechRelay(g, random, w, h) {
    var p = PALETTES.futureTech;
    // 接地阴影在 drawDecoration 画；这里是基座与天线本体。
    g.fillStyle = "rgba(4,14,19,0.8)";
    g.beginPath(); g.moveTo(-24, 0); g.lineTo(-18, -9); g.lineTo(-10, -14); g.lineTo(12, -14); g.lineTo(22, -8); g.lineTo(25, 0); g.lineTo(10, 5); g.lineTo(-12, 5); g.closePath(); g.fill();
    g.fillStyle = "#243b42"; g.strokeStyle = "#7edce8"; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(-20, -2); g.lineTo(-15, -10); g.lineTo(-8, -13); g.lineTo(10, -13); g.lineTo(18, -8); g.lineTo(20, -2); g.lineTo(8, 2); g.lineTo(-10, 2); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "rgba(104,226,240,0.45)"; g.fillRect(-13, -8, 26, 2); g.fillRect(-10, -3, 17, 1.4);
    // 桁架塔身
    var top = -60;
    g.strokeStyle = "#526d70"; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(-10, -11); g.lineTo(-5, top + 8); g.moveTo(10, -11); g.lineTo(5, top + 8); g.stroke();
    g.strokeStyle = "rgba(142,204,208,0.48)"; g.lineWidth = 1.2;
    for (var brace = 0; brace < 5; brace += 1) {
      var y0 = -15 - brace * 9;
      var half = 10 - brace * 1;
      g.beginPath(); g.moveTo(-half, y0); g.lineTo(half, y0 - 9); g.moveTo(half, y0); g.lineTo(-half, y0 - 9); g.stroke();
    }
    // 碟形天线与信号灯
    g.fillStyle = "#31545d"; g.strokeStyle = "#9feaf2"; g.lineWidth = 1.6;
    g.beginPath(); g.ellipse(0, top + 4, 21, 7, -0.12, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.ellipse(0, top + 1, 13, 4, -0.12, 0, Math.PI * 2); g.fillStyle = "#19333d"; g.fill();
    g.strokeStyle = "#7edce8"; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(0, top + 1); g.lineTo(0, top - 15); g.stroke();
    g.fillStyle = "#8ff3ff"; g.shadowColor = "#5cecff"; g.shadowBlur = 8;
    g.beginPath(); g.arc(0, top - 17, 3.2, 0, Math.PI * 2); g.fill();
    g.shadowBlur = 0;
    // 侧挂电池与线缆
    // 侧挂电池：与塔身同色系的暗金属盒 + 青色 slit，再用支架桁架连回塔身，
    // 避免小比例下橙红描边看起来像贴在塔上的错位贴纸（2026-12-25 用户反馈）。
    g.strokeStyle = "rgba(120,160,166,0.75)"; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(-13, -26); g.lineTo(-20, -26); g.moveTo(-13, -17); g.lineTo(-20, -17); g.stroke();
    g.fillStyle = "#243b42"; g.strokeStyle = "rgba(126,220,232,0.55)"; g.lineWidth = 1;
    g.fillRect(-24, -30, 10, 16); g.strokeRect(-24, -30, 10, 16);
    g.fillStyle = "rgba(126,220,232,0.5)"; g.fillRect(-22, -27, 6, 1.6); g.fillRect(-22, -22, 6, 1.6);
    g.fillStyle = "rgba(10,22,26,0.8)"; g.fillRect(-24, -16, 10, 2);
    g.strokeStyle = "rgba(15,32,36,0.9)"; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(14, -18); g.bezierCurveTo(27, -9, 21, -3, 30, 3); g.stroke();
    // 旧化：掉漆与雨痕
    for (var streak = 0; streak < 7; streak += 1) {
      g.fillStyle = "rgba(4,14,18," + (0.12 + random() * 0.14).toFixed(3) + ")";
      g.fillRect(-12 + random() * 24, -45 + random() * 38, 1 + random() * 2, 6 + random() * 16);
    }
    g.fillStyle = "rgba(226,166,105,0.30)";
    g.beginPath(); g.ellipse(-9, -4, 5, 2, 0, 0, Math.PI * 2); g.fill();
  }

  function paintHoloTerminal(g, random, w, h) {
    g.fillStyle = "rgba(3,12,17,0.8)";
    g.beginPath(); g.moveTo(-18, 0); g.lineTo(-14, -9); g.lineTo(14, -9); g.lineTo(19, 0); g.lineTo(6, 4); g.lineTo(-8, 4); g.closePath(); g.fill();
    g.fillStyle = "#233b43"; g.strokeStyle = "#70dbe7"; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(-15, -2); g.lineTo(-12, -11); g.lineTo(12, -11); g.lineTo(15, -2); g.lineTo(5, 2); g.lineTo(-7, 2); g.closePath(); g.fill(); g.stroke();
    // 斜屏
    g.fillStyle = "#142b32"; g.strokeStyle = "#92eef5"; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(-18, -20); g.lineTo(16, -24); g.lineTo(22, -49); g.lineTo(-14, -46); g.closePath(); g.fill(); g.stroke();
    g.save(); g.beginPath(); g.moveTo(-16, -22); g.lineTo(15, -26); g.lineTo(20, -47); g.lineTo(-12, -44); g.closePath(); g.clip();
    var grad = g.createLinearGradient(0, -47, 0, -22);
    grad.addColorStop(0, "rgba(82,226,240,0.34)"); grad.addColorStop(1, "rgba(31,95,106,0.08)");
    g.fillStyle = grad; g.fillRect(-24, -52, 54, 34);
    g.strokeStyle = "rgba(167,247,255,0.68)"; g.lineWidth = 1;
    for (var line = 0; line < 4; line += 1) {
      g.beginPath(); g.moveTo(-10 + line * 1.2, -39 + line * 4); g.lineTo(10 - line * 2, -41 + line * 4); g.stroke();
    }
    g.fillStyle = "rgba(255,175,145,0.62)"; g.fillRect(6, -31, 6, 2);
    g.restore();
    // 键盘与电缆
    g.fillStyle = "#15282e"; g.strokeStyle = "rgba(124,208,216,0.3)"; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-16, -15); g.lineTo(12, -18); g.lineTo(15, -11); g.lineTo(-13, -8); g.closePath(); g.fill(); g.stroke();
    for (var key = 0; key < 5; key += 1) {
      g.fillStyle = "rgba(125,218,230,0.38)"; g.fillRect(-11 + key * 5, -13 - key * 0.5, 3, 1.8);
    }
    g.strokeStyle = "rgba(10,25,30,0.9)"; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(12, -8); g.bezierCurveTo(24, -4, 19, 2, 27, 3); g.stroke();
    g.fillStyle = "rgba(92,236,255,0.38)"; g.beginPath(); g.arc(13, -14, 1.8, 0, Math.PI * 2); g.fill();
  }

  function paintRuinColumn(g, random, w, h) {
    // 台阶式柱础
    g.fillStyle = "#2e251a"; g.beginPath(); g.moveTo(-22, 0); g.lineTo(-18, -8); g.lineTo(17, -8); g.lineTo(23, 0); g.lineTo(9, 5); g.lineTo(-10, 5); g.closePath(); g.fill();
    g.fillStyle = "#8f7955"; g.strokeStyle = "rgba(239,208,147,0.36)"; g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(-18, -2); g.lineTo(-14, -10); g.lineTo(14, -10); g.lineTo(19, -2); g.lineTo(8, 2); g.lineTo(-8, 2); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "rgba(52,41,28,0.8)"; g.fillRect(-12, -13, 24, 3);
    // 柱身：带竖槽与断口
    var shaft = g.createLinearGradient(-12, 0, 13, 0);
    shaft.addColorStop(0, "#b1986d"); shaft.addColorStop(0.34, "#9b825b"); shaft.addColorStop(0.72, "#6f5a3c"); shaft.addColorStop(1, "#3b2f20");
    g.fillStyle = shaft;
    g.beginPath(); g.moveTo(-11, -13); g.lineTo(-10, -56); g.lineTo(-4, -61); g.lineTo(4, -58); g.lineTo(10, -64); g.lineTo(11, -13); g.closePath(); g.fill();
    g.strokeStyle = "rgba(38,29,18,0.56)"; g.lineWidth = 1.4;
    for (var flute = -8; flute <= 8; flute += 4) {
      g.beginPath(); g.moveTo(flute, -15); g.lineTo(flute * 0.86, flute > 2 ? -58 : -63); g.stroke();
    }
    g.strokeStyle = "rgba(242,211,150,0.28)"; g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(-7, -17); g.lineTo(-6, -54); g.stroke();
    // 柱头残片
    g.fillStyle = "#766144"; g.strokeStyle = "rgba(241,211,149,0.34)"; g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(-15, -60); g.lineTo(0, -64); g.lineTo(16, -58); g.lineTo(13, -51); g.lineTo(-12, -51); g.closePath(); g.fill(); g.stroke();
    // 裂纹、藤蔓、青苔
    g.strokeStyle = "rgba(34,25,16,0.72)"; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(4, -58); g.lineTo(0, -48); g.lineTo(5, -38); g.lineTo(2, -29); g.stroke();
    g.strokeStyle = "rgba(86,108,60,0.72)"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(11, -6); g.bezierCurveTo(6, -18, 15, -26, 8, -36); g.bezierCurveTo(5, -41, 9, -46, 7, -51); g.stroke();
    g.fillStyle = "rgba(112,133,72,0.65)";
    [[6, -20], [11, -28], [5, -39], [8, -48]].forEach(function (leaf) { g.beginPath(); g.ellipse(leaf[0], leaf[1], 3.2, 1.7, -0.4, 0, Math.PI * 2); g.fill(); });
    g.fillStyle = "rgba(84,98,56,0.48)"; g.beginPath(); g.ellipse(-3, -12, 10, 3.5, 0, 0, Math.PI * 2); g.fill();
    for (var grit = 0; grit < 12; grit += 1) {
      g.fillStyle = "rgba(225,197,139," + (0.12 + random() * 0.16).toFixed(3) + ")";
      g.fillRect(-8 + random() * 16, -56 + random() * 38, 1 + random() * 2, 1 + random() * 2);
    }
  }

  function paintMineCart(g, random, w, h) {
    // 轨道
    g.strokeStyle = "rgba(13,26,29,0.9)"; g.lineWidth = 4;
    g.beginPath(); g.moveTo(-31, 3); g.lineTo(31, -2); g.stroke();
    g.strokeStyle = "rgba(128,155,148,0.36)"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-31, 1.5); g.lineTo(31, -3.5); g.stroke();
    for (var sleeper = -24; sleeper <= 24; sleeper += 12) {
      g.fillStyle = "#30251c"; g.fillRect(sleeper, -2, 4, 8);
    }
    // 车斗
    g.fillStyle = "#2a2119"; g.strokeStyle = "#9c7a4d"; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(-24, -8); g.lineTo(-19, -33); g.lineTo(20, -36); g.lineTo(25, -11); g.lineTo(12, -3); g.lineTo(-12, -3); g.closePath(); g.fill(); g.stroke();
    var body = g.createLinearGradient(-20, -35, 20, -4);
    body.addColorStop(0, "#7e6343"); body.addColorStop(0.55, "#5c4932"); body.addColorStop(1, "#33291f");
    g.fillStyle = body;
    g.beginPath(); g.moveTo(-20, -10); g.lineTo(-16, -31); g.lineTo(17, -33); g.lineTo(21, -12); g.lineTo(10, -6); g.lineTo(-10, -6); g.closePath(); g.fill();
    g.strokeStyle = "rgba(229,196,137,0.26)"; g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(-17, -29); g.lineTo(16, -31); g.stroke();
    g.strokeStyle = "rgba(33,24,16,0.68)"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-13, -29); g.lineTo(-10, -8); g.moveTo(0, -31); g.lineTo(0, -7); g.moveTo(12, -32); g.lineTo(13, -8); g.stroke();
    // 煤块
    [[-10, -34, 7], [1, -38, 8], [11, -35, 7], [5, -32, 6], [-4, -31, 5]].forEach(function (coal) {
      g.fillStyle = "#191b1b"; g.beginPath(); g.ellipse(coal[0], coal[1], coal[2], coal[2] * 0.68, 0.3, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(156,178,172,0.24)"; g.beginPath(); g.ellipse(coal[0] - 2, coal[1] - 2, coal[2] * 0.34, coal[2] * 0.18, 0.3, 0, Math.PI * 2); g.fill();
    });
    // 车轮与车轴
    [-14, 14].forEach(function (wx) {
      g.fillStyle = "#161b1c"; g.beginPath(); g.arc(wx, -4, 8, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(164,181,166,0.4)"; g.lineWidth = 1.4; g.stroke();
      g.fillStyle = "rgba(153,168,153,0.55)"; g.beginPath(); g.arc(wx, -4, 2, 0, Math.PI * 2); g.fill();
    });
    // 矿灯
    g.strokeStyle = "rgba(22,27,25,0.9)"; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(16, -32); g.lineTo(21, -42); g.lineTo(26, -37); g.stroke();
    g.fillStyle = "rgba(255,194,99,0.88)"; g.shadowColor = "#ffb44f"; g.shadowBlur = 9;
    g.beginPath(); g.arc(26, -35, 3.5, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    // 锈与湿苔
    for (var rust = 0; rust < 9; rust += 1) {
      g.fillStyle = "rgba(154,82,42," + (0.14 + random() * 0.22).toFixed(3) + ")";
      g.fillRect(-17 + random() * 34, -27 + random() * 20, 1.2 + random() * 2.5, 3 + random() * 8);
    }
    g.fillStyle = "rgba(82,118,72,0.36)"; g.beginPath(); g.ellipse(-12, -3, 10, 3, 0, 0, Math.PI * 2); g.fill();
  }

  function paintSpecimenTank(g, random, w, h) {
    // 金属底座
    g.fillStyle = "rgba(3,8,4,0.82)";
    g.beginPath(); g.moveTo(-18, 0); g.lineTo(-14, -8); g.lineTo(14, -8); g.lineTo(19, 0); g.lineTo(8, 4); g.lineTo(-9, 4); g.closePath(); g.fill();
    g.fillStyle = "#35422c"; g.strokeStyle = "rgba(180,222,123,0.5)"; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(-14, -2); g.lineTo(-11, -9); g.lineTo(11, -9); g.lineTo(14, -2); g.lineTo(7, 1); g.lineTo(-8, 1); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "rgba(167,242,107,0.42)"; g.fillRect(-9, -6, 18, 2);
    // 玻璃罐
    var glass = g.createLinearGradient(-13, 0, 13, 0);
    glass.addColorStop(0, "rgba(160,221,149,0.24)"); glass.addColorStop(0.36, "rgba(140,220,116,0.36)"); glass.addColorStop(0.66, "rgba(94,179,90,0.22)"); glass.addColorStop(1, "rgba(26,64,38,0.56)");
    g.fillStyle = glass; g.strokeStyle = "rgba(209,246,183,0.55)"; g.lineWidth = 1.4;
    roundedRectPath(g, -12, -51, 24, 42, 7); g.fill(); g.stroke();
    // 罐内液体与标本
    g.save(); roundedRectPath(g, -12, -51, 24, 42, 7); g.clip();
    var liquid = g.createLinearGradient(0, -46, 0, -10);
    liquid.addColorStop(0, "rgba(188,250,109,0.18)"); liquid.addColorStop(1, "rgba(82,166,67,0.42)");
    g.fillStyle = liquid; g.fillRect(-12, -35, 24, 26);
    g.fillStyle = "rgba(194,247,127,0.36)"; g.beginPath(); g.ellipse(0, -35, 11, 2.5, 0, 0, Math.PI * 2); g.fill();
    // 标本剪影：三眼、触须
    g.fillStyle = "rgba(24,52,31,0.72)";
    g.beginPath(); g.ellipse(1, -26, 7, 9, 0.2, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "rgba(27,55,33,0.72)"; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(-4, -21); g.bezierCurveTo(-12, -16, -5, -11, -11, -8); g.moveTo(5, -20); g.bezierCurveTo(12, -16, 6, -12, 12, -10); g.stroke();
    g.fillStyle = "rgba(215,255,151,0.86)"; g.beginPath(); g.arc(0, -27, 1.6, 0, Math.PI * 2); g.arc(4, -25, 1.2, 0, Math.PI * 2); g.arc(-3, -24, 1.1, 0, Math.PI * 2); g.fill();
    // 气泡
    for (var bubble = 0; bubble < 6; bubble += 1) {
      g.strokeStyle = "rgba(213,250,181,0.5)"; g.lineWidth = 1;
      g.beginPath(); g.arc(-6 + random() * 12, -15 - random() * 22, 1 + random() * 1.6, 0, Math.PI * 2); g.stroke();
    }
    g.fillStyle = "rgba(246,255,228,0.28)"; g.fillRect(-8, -48, 2.4, 34);
    g.restore();
    // 顶盖、管线
    g.fillStyle = "#48593a"; g.strokeStyle = "rgba(199,235,147,0.5)"; g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(-15, -50); g.lineTo(-11, -57); g.lineTo(11, -57); g.lineTo(15, -50); g.lineTo(8, -46); g.lineTo(-8, -46); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "rgba(211,130,255,0.55)"; g.fillRect(-7, -54, 14, 2.4);
    g.strokeStyle = "rgba(28,46,28,0.9)"; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(11, -56); g.bezierCurveTo(23, -53, 17, -42, 24, -36); g.stroke();
    g.fillStyle = "rgba(184,230,125,0.36)"; g.beginPath(); g.ellipse(0, 1, 15, 4, 0, 0, Math.PI * 2); g.fill();
  }

  function paintLabConsole(g, random, w, h) {
    g.fillStyle = "rgba(3,8,4,0.82)"; g.beginPath(); g.moveTo(-23, 0); g.lineTo(-19, -8); g.lineTo(19, -8); g.lineTo(24, 0); g.lineTo(9, 4); g.lineTo(-10, 4); g.closePath(); g.fill();
    g.fillStyle = "#303d2b"; g.strokeStyle = "rgba(168,209,120,0.45)"; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(-19, -3); g.lineTo(-15, -12); g.lineTo(15, -12); g.lineTo(20, -3); g.lineTo(8, 1); g.lineTo(-8, 1); g.closePath(); g.fill(); g.stroke();
    // 显示器
    g.fillStyle = "#182319"; g.strokeStyle = "rgba(192,230,147,0.5)"; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(-20, -19); g.lineTo(18, -22); g.lineTo(18, -44); g.lineTo(-18, -41); g.closePath(); g.fill(); g.stroke();
    g.save(); g.beginPath(); g.moveTo(-17, -21); g.lineTo(16, -24); g.lineTo(16, -42); g.lineTo(-16, -39); g.closePath(); g.clip();
    g.fillStyle = "rgba(112,178,82,0.24)"; g.fillRect(-20, -46, 40, 28);
    g.strokeStyle = "rgba(194,250,138,0.62)"; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-12, -36); g.lineTo(-5, -36); g.lineTo(-2, -32); g.lineTo(7, -32); g.lineTo(9, -37); g.lineTo(13, -37); g.stroke();
    for (var row = 0; row < 3; row += 1) {
      g.beginPath(); g.moveTo(-12, -29 + row * 3); g.lineTo(2 + row * 3, -30 + row * 3); g.stroke();
    }
    g.fillStyle = "rgba(212,132,255,0.62)"; g.fillRect(8, -30, 5, 3);
    g.restore();
    // 键盘与按键
    g.fillStyle = "#172318"; g.strokeStyle = "rgba(158,200,113,0.28)"; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-16, -15); g.lineTo(15, -18); g.lineTo(18, -12); g.lineTo(-14, -9); g.closePath(); g.fill(); g.stroke();
    for (var key = 0; key < 7; key += 1) {
      g.fillStyle = key === 4 ? "rgba(213,131,255,0.65)" : "rgba(174,222,128,0.42)";
      g.fillRect(-12 + key * 4.2, -13.5 - key * 0.4, 2.6, 1.8);
    }
    g.strokeStyle = "rgba(13,25,14,0.9)"; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(18, -8); g.bezierCurveTo(28, -5, 24, 2, 30, 3); g.stroke();
    g.fillStyle = "rgba(255,166,130,0.5)"; g.beginPath(); g.arc(-16, -24, 1.6, 0, Math.PI * 2); g.fill();
  }

  function paintSkyBeacon(g, random, w, h) {
    // 甲板底座 + 铜柱
    g.fillStyle = "rgba(4,15,22,0.78)"; g.beginPath(); g.moveTo(-21, 0); g.lineTo(-16, -9); g.lineTo(14, -9); g.lineTo(21, 0); g.lineTo(9, 4); g.lineTo(-9, 4); g.closePath(); g.fill();
    g.fillStyle = "#4a6a74"; g.strokeStyle = "rgba(239,208,143,0.62)"; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(-17, -2); g.lineTo(-13, -10); g.lineTo(12, -10); g.lineTo(17, -2); g.lineTo(7, 2); g.lineTo(-7, 2); g.closePath(); g.fill(); g.stroke();
    var pole = g.createLinearGradient(-4, 0, 4, 0);
    pole.addColorStop(0, "#d2ad6c"); pole.addColorStop(0.46, "#947443"); pole.addColorStop(1, "#4e3c25");
    g.fillStyle = pole; g.fillRect(-3, -61, 6, 52);
    g.fillStyle = "#6f562f"; g.fillRect(-5, -24, 10, 3); g.fillRect(-4, -48, 8, 2);
    // 风向标
    g.strokeStyle = "#d6b173"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -59); g.lineTo(0, -73); g.moveTo(-17, -66); g.lineTo(18, -66); g.stroke();
    g.fillStyle = "#ddb97a"; g.beginPath(); g.moveTo(18, -66); g.lineTo(10, -71); g.lineTo(11, -66); g.lineTo(10, -61); g.closePath(); g.fill();
    g.fillStyle = "#9a7a49"; g.beginPath(); g.arc(-17, -66, 4, 0, Math.PI * 2); g.fill();
    // 旗 / 风筒
    g.fillStyle = "rgba(237,215,159,0.82)"; g.beginPath(); g.moveTo(3, -57); g.quadraticCurveTo(19, -56, 31, -50); g.lineTo(29, -42); g.quadraticCurveTo(17, -45, 3, -45); g.closePath(); g.fill();
    g.strokeStyle = "rgba(81,65,40,0.55)"; g.lineWidth = 1;
    g.beginPath(); g.moveTo(8, -54); g.lineTo(8, -45); g.moveTo(18, -51); g.lineTo(18, -43); g.stroke();
    g.fillStyle = "rgba(92,210,235,0.5)"; g.beginPath(); g.moveTo(3, -57); g.lineTo(12, -55); g.lineTo(12, -46); g.lineTo(3, -45); g.closePath(); g.fill();
    // 灯
    g.fillStyle = "rgba(255,225,151,0.94)"; g.shadowColor = "#ffd67f"; g.shadowBlur = 12;
    g.beginPath(); g.arc(0, -38, 4.4, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    g.strokeStyle = "rgba(81,62,34,0.9)"; g.lineWidth = 1.4; g.beginPath(); g.arc(0, -38, 6.5, 0, Math.PI * 2); g.stroke();
    // 缆绳
    g.strokeStyle = "rgba(43,35,23,0.84)"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(2, -13); g.bezierCurveTo(14, -11, 19, -3, 27, 1); g.stroke();
    g.fillStyle = "rgba(211,239,241,0.22)"; g.beginPath(); g.ellipse(-8, -2, 11, 3, 0, 0, Math.PI * 2); g.fill();
  }

  function paintIceSpire(g, random, w, h) {
    g.fillStyle = "rgba(216,242,249,0.45)"; g.beginPath(); g.ellipse(0, 1, 22, 6, 0, 0, Math.PI * 2); g.fill();
    var crystals = [
      { x: -12, top: -33, w: 11, tone: 0.45 }, { x: 1, top: -55, w: 14, tone: 0.8 },
      { x: 14, top: -38, w: 11, tone: 0.58 }, { x: -3, top: -28, w: 10, tone: 0.35 }
    ];
    crystals.forEach(function (crystal) {
      var grad = g.createLinearGradient(crystal.x - crystal.w, 0, crystal.x + crystal.w, 0);
      grad.addColorStop(0, "rgba(226,249,253," + (0.62 + crystal.tone * 0.24).toFixed(3) + ")");
      grad.addColorStop(0.4, "rgba(141,215,241," + (0.54 + crystal.tone * 0.26).toFixed(3) + ")");
      grad.addColorStop(0.72, "rgba(73,156,194,0.78)");
      grad.addColorStop(1, "rgba(25,81,111,0.84)");
      g.fillStyle = grad; g.strokeStyle = "rgba(222,248,253,0.45)"; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(crystal.x - crystal.w * 0.54, 0); g.lineTo(crystal.x - crystal.w * 0.38, crystal.top * 0.62); g.lineTo(crystal.x, crystal.top); g.lineTo(crystal.x + crystal.w * 0.4, crystal.top * 0.66); g.lineTo(crystal.x + crystal.w * 0.56, 0); g.closePath(); g.fill(); g.stroke();
      g.strokeStyle = "rgba(250,255,255,0.42)"; g.lineWidth = 1;
      g.beginPath(); g.moveTo(crystal.x - crystal.w * 0.1, crystal.top + 7); g.lineTo(crystal.x - crystal.w * 0.22, -4); g.stroke();
    });
    g.fillStyle = "rgba(237,251,254,0.5)";
    g.beginPath(); g.ellipse(-10, 2, 14, 4, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(174,234,253,0.5)"; g.beginPath(); g.arc(4, -25, 2, 0, Math.PI * 2); g.fill();
  }

  function paintSnowHeater(g, random, w, h) {
    g.fillStyle = "rgba(4,13,19,0.78)"; g.beginPath(); g.ellipse(0, 2, 17, 5, 0, 0, Math.PI * 2); g.fill();
    // 铁炉
    var drum = g.createLinearGradient(-14, 0, 15, 0);
    drum.addColorStop(0, "#7c5a47"); drum.addColorStop(0.42, "#594037"); drum.addColorStop(1, "#2d2524");
    g.fillStyle = drum; g.strokeStyle = "rgba(234,182,133,0.45)"; g.lineWidth = 1.4;
    roundedRectPath(g, -13, -36, 26, 33, 4); g.fill(); g.stroke();
    g.fillStyle = "rgba(10,10,10,0.65)"; g.fillRect(-10, -30, 20, 3); g.fillRect(-10, -12, 20, 3);
    // 炉门火口
    g.fillStyle = "rgba(255,149,66,0.92)"; g.shadowColor = "#ff8a3e"; g.shadowBlur = 13;
    roundedRectPath(g, -8, -23, 16, 10, 2); g.fill(); g.shadowBlur = 0;
    g.strokeStyle = "rgba(42,28,22,0.9)"; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(-7, -18); g.lineTo(7, -18); g.moveTo(-1, -23); g.lineTo(-1, -13); g.stroke();
    // 烟囱与雪帽
    g.fillStyle = "#3d3432"; g.strokeStyle = "rgba(221,172,125,0.4)"; g.lineWidth = 1.2;
    g.fillRect(-4, -49, 8, 14); g.strokeRect(-4, -49, 8, 14);
    g.fillStyle = "rgba(232,248,252,0.58)"; g.beginPath(); g.ellipse(0, -49, 9, 3.6, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(235,249,252,0.46)"; g.beginPath(); g.ellipse(-10, -35, 8, 3, 0.2, 0, Math.PI * 2); g.fill();
    // 侧把手 / 热管
    g.strokeStyle = "rgba(24,24,24,0.86)"; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(13, -27); g.lineTo(21, -27); g.lineTo(21, -12); g.lineTo(14, -12); g.stroke();
    g.fillStyle = "rgba(255,164,98,0.42)"; g.beginPath(); g.ellipse(0, 3, 22, 5, 0, 0, Math.PI * 2); g.fill();
  }

  var DECOR_PAINTERS = {
    techRelay: { width: 54, height: 80, paint: paintTechRelay },
    holoTerminal: { width: 44, height: 52, paint: paintHoloTerminal },
    ruinColumn: { width: 48, height: 68, paint: paintRuinColumn },
    mineCart: { width: 62, height: 46, paint: paintMineCart },
    specimenTank: { width: 44, height: 62, paint: paintSpecimenTank },
    labConsole: { width: 54, height: 48, paint: paintLabConsole },
    skyBeacon: { width: 58, height: 80, paint: paintSkyBeacon },
    iceSpire: { width: 50, height: 60, paint: paintIceSpire },
    snowHeater: { width: 44, height: 54, paint: paintSnowHeater }
  };

  S.hasDecorationArt = function (decorationOrKind) {
    var kind = typeof decorationOrKind === "string" ? decorationOrKind : (decorationOrKind && decorationOrKind.kind);
    return Boolean(DECOR_PAINTERS[kind]);
  };

  function getSignatureSprite(kind) {
    if (decorSprites[kind]) { return decorSprites[kind]; }
    var art = DECOR_PAINTERS[kind];
    if (!art || typeof document === "undefined" || !document.createElement) { return null; }
    var width = art.width + DECOR_PAD * 2;
    var height = art.height + DECOR_PAD * 2;
    var canvas = makeCanvas(Math.ceil(width * DECOR_SS), Math.ceil(height * DECOR_SS));
    var g = canvas.getContext("2d");
    if (!g) { return null; }
    g.scale(DECOR_SS, DECOR_SS);
    g.translate(DECOR_PAD + art.width / 2, DECOR_PAD + art.height);
    g.lineJoin = "round";
    var random = rng(0x51A7E123 ^ (kind.length * 0x85EBCA6B));
    try { art.paint(g, random, art.width, art.height); }
    catch (error) { S.lastDecorationError = String(error && error.message || error); }
    var sprite = {
      canvas: canvas, offsetX: DECOR_PAD + art.width / 2, offsetY: DECOR_PAD + art.height,
      width: width, height: height, foot: 0
    };
    decorSprites[kind] = sprite;
    return sprite;
  }

  S.drawDecoration = function (ctx, decoration) {
    if (!ctx || !decoration) { return false; }
    var art = DECOR_PAINTERS[decoration.kind];
    if (!art) { return false; }
    var sprite = getSignatureSprite(decoration.kind);
    if (!sprite) { return false; }
    var scale = decoration.scale || 1;
    var k = TankGame.View && TankGame.View.isPitched() ? TankGame.View.k : 1;
    ctx.save();
    ctx.globalAlpha = 0.34;
    ctx.fillStyle = "#020807";
    ctx.beginPath();
    ctx.ellipse(decoration.x + 2, decoration.y + 2, art.width * 0.38 * scale, art.width * 0.14 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.24;
    ctx.beginPath();
    ctx.ellipse(decoration.x + 2, decoration.y + 3, art.width * 0.24 * scale, art.width * 0.075 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(decoration.x, decoration.y);
    if (k < 0.999) { ctx.scale(1, 1 / k); }
    ctx.scale(scale, scale);
    ctx.drawImage(sprite.canvas, -sprite.offsetX, -sprite.offsetY, sprite.width, sprite.height);
    ctx.restore();
    return true;
  };

  // ---------------------------------------------------------------- 中央 BOSS 平台

  var ARENA_TILES = Object.create(null);

  function getArenaTile(ctx, env) {
    if (!ARENA_TILES[env]) {
      var canvas = makeCanvas(256, 256);
      var g = canvas.getContext("2d");
      var p = PALETTES[env] || PALETTES.futureTech;
      if (g) {
        mineralBase(g, 256, p.dark, p.mid, p.light, 1200 + env.length, 1500 + env.length);
        g.fillStyle = rgba(p.seam, 0.26); g.fillRect(0, 0, 256, 256);
        if (env === "futureTech" || env === "forbiddenLab" || env === "frostOutpost" || env === "cloudOcean") {
          // 大块金属甲板
          g.strokeStyle = "rgba(3,12,17,0.72)"; g.lineWidth = 3;
          g.strokeRect(2, 2, 252, 252); g.beginPath(); g.moveTo(128, 0); g.lineTo(128, 256); g.moveTo(0, 128); g.lineTo(256, 128); g.stroke();
          g.strokeStyle = rgba(p.hi, 0.14); g.lineWidth = 1;
          g.beginPath(); g.moveTo(4, 124); g.lineTo(4, 4); g.lineTo(124, 4); g.moveTo(132, 4); g.lineTo(252, 4); g.stroke();
          for (var bx = 0; bx < 2; bx += 1) for (var by = 0; by < 2; by += 1) {
            drawBolt(g, bx * 128 + 12, by * 128 + 12, 2.6, "rgba(2,9,13,0.8)", rgba(p.hi, 0.28));
          }
        } else {
          // 石板 / 石砖
          g.strokeStyle = "rgba(23,17,11,0.58)"; g.lineWidth = 3;
          for (var y = 0; y < 256; y += 64) {
            g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke();
            for (var x = (y / 64) % 2 ? 32 : 0; x < 256; x += 64) {
              g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 64); g.stroke();
            }
          }
          g.strokeStyle = rgba(p.hi, 0.14); g.lineWidth = 1;
          for (var y2 = 3; y2 < 256; y2 += 64) { g.beginPath(); g.moveTo(0, y2); g.lineTo(256, y2); g.stroke(); }
        }
        scatterScratches(g, rng(0xACE000 + env.length), 256, 30, ["rgba(226,235,212,0.08)", "rgba(4,9,8,0.22)"]);
      }
      ARENA_TILES[env] = canvas;
    }
    if (!arenaTiles[env]) { arenaTiles[env] = ctx.createPattern(ARENA_TILES[env], "repeat"); }
    return arenaTiles[env];
  }

  function drawArenaEmblem(ctx, env, cx, cy) {
    var p = PALETTES[env] || PALETTES.futureTech;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.lineJoin = "round";
    if (env === "futureTech") {
      ctx.strokeStyle = rgba(p.accent, 0.24); ctx.lineWidth = 2.4;
      for (var ring = 0; ring < 3; ring += 1) {
        var radius = 62 + ring * 28;
        ctx.beginPath();
        for (var side = 0; side <= 6; side += 1) {
          var angle = side * Math.PI / 3 + ring * 0.12;
          var px = Math.cos(angle) * radius; var py = Math.sin(angle) * radius * 0.62;
          if (side === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.stroke();
      }
      for (var spoke = 0; spoke < 12; spoke += 1) {
        var a = spoke * Math.PI / 6;
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * 78, Math.sin(a) * 48); ctx.lineTo(Math.cos(a) * 142, Math.sin(a) * 88); ctx.stroke();
      }
      ctx.fillStyle = rgba(p.accent, 0.22); ctx.beginPath(); ctx.ellipse(0, 0, 42, 25, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = rgba(p.accent, 0.4); ctx.beginPath(); ctx.ellipse(0, 0, 42, 25, 0, 0, Math.PI * 2); ctx.stroke();
    } else if (env === "ancientRuins") {
      ctx.strokeStyle = rgba(p.accent, 0.27); ctx.lineWidth = 3;
      for (var ar = 0; ar < 3; ar += 1) { ctx.beginPath(); ctx.ellipse(0, 0, 68 + ar * 28, 42 + ar * 17, 0, 0, Math.PI * 2); ctx.stroke(); }
      ctx.fillStyle = rgba(p.accent, 0.10); ctx.beginPath(); ctx.ellipse(0, 0, 50, 31, 0, 0, Math.PI * 2); ctx.fill();
      for (var ray = 0; ray < 16; ray += 1) {
        var angle = ray * Math.PI / 8;
        var long = ray % 2 ? 1 : 1.22;
        ctx.beginPath(); ctx.moveTo(Math.cos(angle) * 76, Math.sin(angle) * 46); ctx.lineTo(Math.cos(angle) * 108 * long, Math.sin(angle) * 66 * long); ctx.stroke();
      }
      ctx.strokeStyle = rgba(p.hi, 0.2); ctx.lineWidth = 2;
      for (var mark = 0; mark < 8; mark += 1) {
        var ma = mark * Math.PI / 4;
        ctx.beginPath(); ctx.arc(Math.cos(ma) * 110, Math.sin(ma) * 68, 5, 0, Math.PI * 2); ctx.stroke();
      }
    } else if (env === "darkTunnel") {
      ctx.fillStyle = "rgba(2,7,9,0.54)"; ctx.beginPath(); ctx.ellipse(0, 0, 76, 48, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = rgba(p.accent, 0.28); ctx.lineWidth = 3;
      for (var ring = 0; ring < 4; ring += 1) { ctx.beginPath(); ctx.ellipse(0, 0, 24 + ring * 15, 15 + ring * 9, 0, 0, Math.PI * 2); ctx.stroke(); }
      ctx.strokeStyle = "rgba(3,8,10,0.8)"; ctx.lineWidth = 3;
      for (var bar = 0; bar < 12; bar += 1) {
        var ba = bar * Math.PI / 6;
        ctx.beginPath(); ctx.moveTo(Math.cos(ba) * 26, Math.sin(ba) * 16); ctx.lineTo(Math.cos(ba) * 78, Math.sin(ba) * 48); ctx.stroke();
      }
      ctx.fillStyle = rgba(p.accent, 0.18); ctx.beginPath(); ctx.ellipse(0, 0, 12, 8, 0, 0, Math.PI * 2); ctx.fill();
    } else if (env === "forbiddenLab") {
      ctx.strokeStyle = rgba(p.accent, 0.26); ctx.lineWidth = 4;
      ctx.setLineDash([18, 8]); ctx.beginPath(); ctx.ellipse(0, 0, 116, 74, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = rgba(p.accent2, 0.24); ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.ellipse(0, 0, 84, 54, 0, 0, Math.PI * 2); ctx.stroke();
      drawBiohazardMark(ctx, 0, 0, 42, rgba(p.accent, 1), 0.26);
      ctx.fillStyle = rgba(p.accent2, 0.14); ctx.beginPath(); ctx.ellipse(0, 0, 34, 22, 0, 0, Math.PI * 2); ctx.fill();
    } else if (env === "cloudOcean") {
      ctx.strokeStyle = rgba(p.accent, 0.34); ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.ellipse(0, 0, 116, 74, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, 0, 82, 52, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = rgba(p.accent, 0.12);
      for (var star = 0; star < 16; star += 1) {
        var sa = star * Math.PI / 8;
        var outer = star % 2 ? 66 : 102;
        ctx.beginPath(); ctx.moveTo(Math.cos(sa - 0.14) * 18, Math.sin(sa - 0.14) * 12); ctx.lineTo(Math.cos(sa) * outer, Math.sin(sa) * outer * 0.64); ctx.lineTo(Math.cos(sa + 0.14) * 18, Math.sin(sa + 0.14) * 12); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      ctx.fillStyle = rgba(p.warm, 0.36); ctx.beginPath(); ctx.ellipse(0, 0, 15, 10, 0, 0, Math.PI * 2); ctx.fill();
    } else if (env === "frostOutpost") {
      ctx.strokeStyle = rgba(p.accent, 0.24); ctx.lineWidth = 2.4;
      for (var fr = 0; fr < 3; fr += 1) { ctx.beginPath(); ctx.ellipse(0, 0, 62 + fr * 28, 38 + fr * 18, 0, 0, Math.PI * 2); ctx.stroke(); }
      for (var crack = 0; crack < 10; crack += 1) {
        var ca = crack * Math.PI / 5 + 0.2;
        ctx.beginPath(); ctx.moveTo(Math.cos(ca) * 34, Math.sin(ca) * 21); ctx.lineTo(Math.cos(ca + 0.06) * 78, Math.sin(ca + 0.06) * 48); ctx.lineTo(Math.cos(ca - 0.04) * 120, Math.sin(ca - 0.04) * 72); ctx.stroke();
      }
      ctx.fillStyle = rgba(p.accent, 0.16); ctx.beginPath(); ctx.ellipse(0, 0, 30, 19, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  S.drawArenaPlatform = function (ctx, worldMap) {
    if (!ctx || !worldMap || !worldMap.bossArena) { return false; }
    var env = worldMap.environmentId || "futureTech";
    var p = PALETTES[env] || PALETTES.futureTech;
    var arena = worldMap.bossArena;
    if (!(arena.width > 0) || !(arena.height > 0)) { return false; }
    var k = TankGame.View && TankGame.View.isPitched() ? TankGame.View.k : 1;
    var boss = Boolean(worldMap.isBossMap);
    var x = arena.x;
    var y = arena.y;
    var width = arena.width;
    var height = arena.height;
    var face = Math.max(8, Math.round(14 / Math.max(0.3, k)));
    var kerb = 24;
    // 1) 南侧落地投影
    ctx.save();
    var shadow = ctx.createLinearGradient(0, y + height - 2, 0, y + height + face + 34);
    shadow.addColorStop(0, "rgba(2,6,7,0.52)"); shadow.addColorStop(0.5, "rgba(2,6,7,0.23)"); shadow.addColorStop(1, "rgba(2,6,7,0)");
    ctx.fillStyle = shadow; ctx.fillRect(x - 18, y + height - 2, width + 36, face + 36);
    ctx.restore();
    // 2) 台基立面：环境材质
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y + height, width, face); ctx.clip();
    ctx.fillStyle = rgba(mix(p.dark, p.mid, 0.55), 1); ctx.fillRect(x, y + height, width, face);
    var wallPattern = S.getWallPattern(ctx, env, "#", x, y + height, boss);
    if (wallPattern) { ctx.globalAlpha = 0.68; ctx.fillStyle = wallPattern; ctx.fillRect(x, y + height, width, face); ctx.globalAlpha = 1; }
    var faceShade = ctx.createLinearGradient(0, y + height, 0, y + height + face);
    faceShade.addColorStop(0, "rgba(255,246,214,0.13)"); faceShade.addColorStop(0.4, "rgba(0,0,0,0.12)"); faceShade.addColorStop(1, "rgba(0,0,0,0.54)");
    ctx.fillStyle = faceShade; ctx.fillRect(x, y + height, width, face);
    ctx.strokeStyle = "rgba(3,8,8,0.45)"; ctx.lineWidth = 1.5;
    for (var joint = 0; joint <= width; joint += 128) { ctx.beginPath(); ctx.moveTo(x + joint, y + height); ctx.lineTo(x + joint, y + height + face); ctx.stroke(); }
    ctx.fillStyle = rgba(p.accent, 0.42); ctx.fillRect(x, y + height + 1, width, 2);
    ctx.fillStyle = "rgba(2,6,7,0.46)"; ctx.fillRect(x, y + height + face - 3, width, 3);
    ctx.restore();
    // 3) 平台顶面：环境材质 + 环境纹章
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, width, height); ctx.clip();
    var arenaPattern = getArenaTile(ctx, env);
    if (arenaPattern) { ctx.fillStyle = arenaPattern; ctx.fillRect(x, y, width, height); }
    else { ctx.fillStyle = rgba(p.mid, 1); ctx.fillRect(x, y, width, height); }
    // 四角压暗 / 中央受光
    var light = ctx.createRadialGradient(arena.centerX, arena.centerY, 20, arena.centerX, arena.centerY, Math.max(width, height) * 0.58);
    light.addColorStop(0, rgba(p.light, 0.12)); light.addColorStop(0.62, rgba(p.light, 0.02)); light.addColorStop(1, rgba(p.seam, 0.42));
    ctx.fillStyle = light; ctx.fillRect(x, y, width, height);
    drawArenaEmblem(ctx, env, arena.centerX, arena.centerY);
    // 4) 压边石 / 金属包边：环境色不同
    ctx.fillStyle = rgba(mix(p.dark, p.seam, 0.35), 0.48);
    ctx.fillRect(x, y, width, kerb); ctx.fillRect(x, y + height - kerb, width, kerb);
    ctx.fillRect(x, y + kerb, kerb, height - kerb * 2); ctx.fillRect(x + width - kerb, y + kerb, kerb, height - kerb * 2);
    ctx.strokeStyle = rgba(p.hi, 0.26); ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(x, y + kerb); ctx.lineTo(x + width, y + kerb); ctx.moveTo(x + kerb, y + kerb); ctx.lineTo(x + kerb, y + height - kerb); ctx.stroke();
    ctx.strokeStyle = rgba(p.seam, 0.62); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y + height - kerb); ctx.lineTo(x + width, y + height - kerb); ctx.moveTo(x + width - kerb, y + kerb); ctx.lineTo(x + width - kerb, y + height - kerb); ctx.stroke();
    // 包边分缝与铆钉
    for (var kx = x + 96; kx < x + width; kx += 96) {
      ctx.strokeStyle = rgba(p.seam, 0.42); ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(kx, y); ctx.lineTo(kx, y + kerb); ctx.moveTo(kx, y + height - kerb); ctx.lineTo(kx, y + height); ctx.stroke();
      drawBolt(ctx, kx - 28, y + kerb * 0.5, 2.2, "rgba(2,8,10,0.8)", rgba(p.hi, 0.36));
      drawBolt(ctx, kx - 28, y + height - kerb * 0.5, 2.2, "rgba(2,8,10,0.8)", rgba(p.hi, 0.28));
    }
    // 西北受光边
    var lit = ctx.createLinearGradient(0, y, 0, y + kerb * 1.8);
    lit.addColorStop(0, "rgba(255,248,220,0.14)"); lit.addColorStop(1, "rgba(255,248,220,0)");
    ctx.fillStyle = lit; ctx.fillRect(x, y, width, kerb * 1.8);
    // 环境专属边饰
    if (env === "ancientRuins") {
      ctx.fillStyle = "rgba(208,175,112,0.2)";
      for (var sand = 0; sand < 9; sand += 1) {
        var sx = x + 40 + sand * (width - 80) / 8;
        ctx.beginPath(); ctx.ellipse(sx, y + height - 3, 36, 8, 0, 0, Math.PI * 2); ctx.fill();
      }
    } else if (env === "frostOutpost") {
      ctx.fillStyle = "rgba(231,248,252,0.32)";
      for (var snow = 0; snow < 8; snow += 1) {
        var snx = x + 50 + snow * (width - 100) / 7;
        ctx.beginPath(); ctx.ellipse(snx, y + 4, 34, 9, 0, 0, Math.PI * 2); ctx.fill();
      }
    } else if (env === "darkTunnel") {
      ctx.fillStyle = "rgba(80,124,80,0.25)";
      for (var moss = 0; moss < 7; moss += 1) {
        var mx = x + 50 + moss * (width - 100) / 6;
        ctx.beginPath(); ctx.ellipse(mx, y + height - 4, 25, 6, 0, 0, Math.PI * 2); ctx.fill();
      }
    } else if (env === "cloudOcean") {
      ctx.fillStyle = "rgba(220,244,248,0.14)";
      for (var wisp = 0; wisp < 6; wisp += 1) {
        var wx = x + 70 + wisp * (width - 140) / 5;
        ctx.beginPath(); ctx.ellipse(wx, y + 5, 42, 9, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
    return true;
  };

  // ---------------------------------------------------------------- 敌人基地（环境专属 2.5D 堡垒）

  var BASE_SS = 2;
  var BASE_W = 380;
  var BASE_H = 360;
  var BASE_ANCHOR_X = 190;
  var BASE_ANCHOR_Y = 300;
  var BASE_BAR_Y = -238;
  var BASE_CORE = {
    futureTech: { x: 0, y: -105, color: [92, 236, 255], radius: 42 },
    ancientRuins: { x: 0, y: -126, color: [255, 198, 98], radius: 44 },
    darkTunnel: { x: 0, y: -102, color: [108, 214, 202], radius: 40 },
    forbiddenLab: { x: 0, y: -112, color: [167, 242, 107], radius: 44 },
    cloudOcean: { x: 0, y: -118, color: [255, 223, 142], radius: 42 },
    frostOutpost: { x: 0, y: -128, color: [159, 222, 255], radius: 46 }
  };

  function polyPath(g, points) {
    g.beginPath();
    g.moveTo(points[0][0], points[0][1]);
    for (var i = 1; i < points.length; i += 1) { g.lineTo(points[i][0], points[i][1]); }
    g.closePath();
  }

  function polyGradient(g, points, top, bottom, stroke, lineWidth) {
    var minY = Infinity, maxY = -Infinity;
    points.forEach(function (p) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); });
    var gradient = g.createLinearGradient(0, minY, 0, maxY);
    gradient.addColorStop(0, top); gradient.addColorStop(1, bottom);
    g.fillStyle = gradient;
    polyPath(g, points); g.fill();
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = lineWidth || 1.5; g.stroke(); }
  }

  function rivetLine(g, x1, y1, x2, y2, count, radius) {
    for (var i = 0; i < count; i += 1) {
      var t = count <= 1 ? 0.5 : i / (count - 1);
      drawBolt(g, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, radius || 2,
        "rgba(2,8,11,0.82)", "rgba(209,231,224,0.34)");
    }
  }

  function paintBaseFoundation(g, env, random) {
    var p = PALETTES[env] || PALETTES.futureTech;
    var deck = [[-66, 5], [-53, -16], [-25, -28], [22, -28], [52, -17], [68, 3], [54, 23], [22, 32], [-22, 30], [-50, 22]];
    var side = deck.map(function (pt) { return [pt[0], pt[1] + 15]; });
    // 地基侧壁
    polyGradient(g, side, rgba(mix(p.dark, p.seam, 0.3), 1), rgba(p.seam, 1), "rgba(1,5,6,0.88)", 2.4);
    // 正面可见的装甲侧板
    var front = [[-50, 22], [-22, 30], [22, 32], [54, 23], [54, 37], [22, 46], [-22, 44], [-50, 36]];
    polyGradient(g, front, rgba(mix(p.mid, p.metal, 0.3), 1), rgba(mix(p.dark, p.seam, 0.4), 1), "rgba(2,7,9,0.7)", 1.5);
    // 顶面
    polyGradient(g, deck, rgba(mix(p.mid, p.light, 0.52), 1), rgba(mix(p.dark, p.mid, 0.48), 1), rgba(p.hi, 0.38), 2);
    // 顶面内嵌装甲带
    g.strokeStyle = rgba(p.seam, 0.66); g.lineWidth = 2;
    polyPath(g, [[-54, 4], [-43, -11], [-21, -20], [19, -20], [43, -11], [56, 3], [44, 17], [19, 24], [-18, 22], [-40, 16]]); g.stroke();
    g.strokeStyle = rgba(p.hi, 0.2); g.lineWidth = 1.2;
    polyPath(g, [[-50, 3], [-40, -9], [-20, -17], [18, -17], [40, -9], [52, 3], [41, 14], [18, 21], [-17, 19], [-37, 14]]); g.stroke();
    // 甲板防滑纹 / 通风口
    for (var slit = 0; slit < 5; slit += 1) {
      g.fillStyle = "rgba(2,8,10,0.56)"; g.fillRect(-44 + slit * 4, 26 + slit * 1.6, 24, 2);
    }
    g.fillStyle = rgba(p.accent, 0.34); g.fillRect(22, 31, 16, 2.4);
    // 周边铆钉
    rivetLine(g, -54, 6, -42, -10, 3, 2.1);
    rivetLine(g, 42, -10, 57, 4, 3, 2.1);
    rivetLine(g, -36, 17, 30, 21, 6, 2);
    // 前沿警示 / 管线
    g.fillStyle = rgba(p.warm, 0.28); g.fillRect(-42, 35, 30, 4);
    g.strokeStyle = "rgba(2,7,9,0.8)"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-58, 18); g.bezierCurveTo(-73, 26, -62, 39, -47, 40); g.stroke();
    // 侧翼
    [[-1, 1], [1, -1]].forEach(function (sideDir) {
      var sx = sideDir[0];
      var wing = [[sx * 48, -6], [sx * 74, -15], [sx * 82, 4], [sx * 61, 19], [sx * 47, 15]];
      polyGradient(g, wing, rgba(mix(p.mid, p.light, 0.42), 1), rgba(mix(p.dark, p.mid, 0.35), 1), rgba(p.hi, 0.3), 1.5);
      g.fillStyle = rgba(p.accent, 0.32); g.fillRect(sx * 60 - (sx > 0 ? 0 : 12), 1, 12, 2.5);
      drawBolt(g, sx * 69, -6, 2.2, "rgba(2,8,10,0.8)", rgba(p.hi, 0.36));
    });
  }

  function paintBaseFuture(g, random) {
    var p = PALETTES.futureTech;
    paintBaseFoundation(g, "futureTech", random);
    // 侧舱 / 导弹发射巢
    [[-50, 0], [50, 0]].forEach(function (side, sideIndex) {
      var sx = side[0];
      polyGradient(g, [[sx - 10, -15], [sx + 10, -19], [sx + 13, -52], [sx - 7, -57]], "#47717b", "#172b33", "#9fe9f2", 1.5);
      for (var cell = 0; cell < 3; cell += 1) {
        g.fillStyle = "rgba(3,12,17,0.8)"; roundedRectPath(g, sx - 5, -51 + cell * 11, 11, 7, 2); g.fill();
        g.fillStyle = sideIndex ? "rgba(255,137,123,0.72)" : "rgba(104,230,245,0.64)";
        g.fillRect(sx - 2.5, -49 + cell * 11, 6, 2.2);
      }
    });
    // 中央指挥塔（六边形切面）
    polyGradient(g, [[-35, -20], [-29, -69], [-11, -92], [13, -92], [30, -69], [35, -20], [20, -11], [-18, -12]], "#3c6d78", "#13262e", "#9ceaf2", 1.8);
    polyGradient(g, [[-24, -24], [-21, -65], [-7, -83], [8, -83], [22, -65], [25, -24], [13, -18], [-13, -18]], "#29525d", "#12252c", "rgba(161,232,239,0.32)", 1.3);
    // 装甲分缝
    g.strokeStyle = "rgba(2,9,13,0.62)"; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(-22, -48); g.lineTo(23, -48); g.moveTo(0, -86); g.lineTo(0, -29); g.stroke();
    // 核心舱
    g.fillStyle = "rgba(3,12,17,0.9)"; roundedRectPath(g, -13, -66, 26, 25, 5); g.fill();
    g.strokeStyle = "rgba(129,231,241,0.46)"; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = "rgba(92,236,255,0.82)"; g.beginPath(); g.arc(0, -54, 6.6, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(229,253,255,0.8)"; g.beginPath(); g.arc(-1.5, -56, 2.4, 0, Math.PI * 2); g.fill();
    // 天线桅杆与雷达
    g.strokeStyle = "#86b8bd"; g.lineWidth = 2.2; g.beginPath(); g.moveTo(0, -92); g.lineTo(-2, -117); g.stroke();
    g.fillStyle = "rgba(124,236,247,0.9)"; g.beginPath(); g.arc(-2, -119, 2.7, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#345c65"; g.strokeStyle = "#9fe9f1"; g.lineWidth = 1.4;
    g.beginPath(); g.ellipse(26, -86, 14, 5, -0.25, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(24, -84); g.lineTo(31, -73); g.stroke();
    // 管线与警示编号
    g.strokeStyle = "rgba(8,24,29,0.9)"; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(-29, -35); g.bezierCurveTo(-42, -32, -37, -18, -50, -15); g.moveTo(29, -35); g.bezierCurveTo(42, -32, 37, -18, 50, -15); g.stroke();
    g.strokeStyle = "rgba(111,218,228,0.26)"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-29, -36); g.bezierCurveTo(-42, -33, -37, -19, -50, -16); g.moveTo(29, -36); g.bezierCurveTo(42, -33, 37, -19, 50, -16); g.stroke();
    g.fillStyle = "rgba(205,237,235,0.34)"; g.font = "700 8px Consolas, monospace"; g.textAlign = "center"; g.fillText("07", 0, -30);
    // 雨痕与磨损
    for (var streak = 0; streak < 10; streak += 1) {
      g.fillStyle = "rgba(2,10,14," + (0.10 + random() * 0.12).toFixed(3) + ")";
      g.fillRect(-28 + random() * 56, -82 + random() * 55, 1 + random() * 2, 6 + random() * 16);
    }
  }

  function paintBaseRuins(g, random) {
    var p = PALETTES.ancientRuins;
    paintBaseFoundation(g, "ancientRuins", random);
    // 阶梯金字塔：三层，越往上越窄
    var tiers = [
      { left: -43, right: 43, top: -38, bottom: -16, colorTop: "#b29869", colorBottom: "#5b452d" },
      { left: -34, right: 34, top: -61, bottom: -38, colorTop: "#bd9e6c", colorBottom: "#695137" },
      { left: -24, right: 24, top: -81, bottom: -61, colorTop: "#caa977", colorBottom: "#71583b" }
    ];
    tiers.forEach(function (tier, index) {
      polyGradient(g, [[tier.left, tier.bottom], [tier.left + 4, tier.top], [tier.right - 4, tier.top], [tier.right, tier.bottom]], tier.colorTop, tier.colorBottom, "rgba(35,26,16,0.72)", 1.7);
      g.fillStyle = "rgba(246,216,154,0.22)"; g.fillRect(tier.left + 5, tier.top + 2, tier.right - tier.left - 10, 2);
      g.strokeStyle = "rgba(45,32,18,0.48)"; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(tier.left + 12, tier.top + 4); g.lineTo(tier.left + 12, tier.bottom - 2); g.moveTo(tier.right - 12, tier.top + 4); g.lineTo(tier.right - 12, tier.bottom - 2); g.stroke();
      // 砖缝与刻纹
      for (var glyph = 0; glyph < 4; glyph += 1) {
        var gx = tier.left + 18 + glyph * (tier.right - tier.left - 36) / 3;
        g.strokeStyle = "rgba(249,214,143,0.24)"; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(gx, tier.top + 11); g.lineTo(gx, tier.bottom - 8); g.moveTo(gx - 3, tier.top + 14); g.lineTo(gx + 3, tier.top + 14); g.stroke();
      }
      if (index === 1) {
        // 日轮核心
        g.fillStyle = "rgba(33,25,16,0.82)"; g.beginPath(); g.arc(0, -50, 14, 0, Math.PI * 2); g.fill();
        g.strokeStyle = "rgba(255,208,112,0.88)"; g.lineWidth = 2.6; g.beginPath(); g.arc(0, -50, 10, 0, Math.PI * 2); g.stroke();
        g.fillStyle = "rgba(255,215,126,0.86)"; g.beginPath(); g.arc(0, -50, 4.6, 0, Math.PI * 2); g.fill();
        for (var ray = 0; ray < 8; ray += 1) {
          var a = ray * Math.PI / 4;
          g.strokeStyle = "rgba(255,208,112,0.6)"; g.lineWidth = 1.5;
          g.beginPath(); g.moveTo(Math.cos(a) * 15, -50 + Math.sin(a) * 15); g.lineTo(Math.cos(a) * 21, -50 + Math.sin(a) * 21); g.stroke();
        }
      }
    });
    // 两侧方尖碑
    [[-52, -22, -70], [52, -22, -74]].forEach(function (o) {
      var sx = o[0];
      polyGradient(g, [[sx - 7, -18], [sx - 4, o[2]], [sx, o[2] - 10], [sx + 4, o[2]], [sx + 7, -18]], "#b99b6a", "#59442d", "rgba(243,211,149,0.42)", 1.4);
      g.fillStyle = "rgba(255,199,101,0.82)"; g.beginPath(); g.moveTo(sx - 2.4, o[2] - 1); g.lineTo(sx, o[2] - 7); g.lineTo(sx + 2.4, o[2] - 1); g.lineTo(sx, o[2] + 3); g.closePath(); g.fill();
      g.strokeStyle = "rgba(255,203,109,0.28)"; g.lineWidth = 1; g.beginPath(); g.moveTo(sx, o[2] + 5); g.lineTo(sx, -23); g.stroke();
    });
    // 裂纹、藤蔓、沙
    g.strokeStyle = "rgba(32,23,14,0.78)"; g.lineWidth = 1.7;
    g.beginPath(); g.moveTo(23, -78); g.lineTo(15, -67); g.lineTo(20, -56); g.lineTo(12, -47); g.stroke();
    g.strokeStyle = "rgba(85,104,57,0.7)"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-39, -20); g.bezierCurveTo(-30, -35, -42, -43, -31, -55); g.bezierCurveTo(-27, -60, -31, -68, -24, -73); g.stroke();
    g.fillStyle = "rgba(106,127,68,0.7)";
    [[-31, -33], [-36, -43], [-30, -55], [-26, -67]].forEach(function (leaf) { g.beginPath(); g.ellipse(leaf[0], leaf[1], 3.3, 1.6, -0.4, 0, Math.PI * 2); g.fill(); });
    g.fillStyle = "rgba(215,180,111,0.24)"; g.beginPath(); g.ellipse(21, 35, 36, 7, 0, 0, Math.PI * 2); g.fill();
  }

  function paintBaseTunnel(g, random) {
    var p = PALETTES.darkTunnel;
    paintBaseFoundation(g, "darkTunnel", random);
    // 矮厚石砌碉堡
    polyGradient(g, [[-44, -15], [-38, -58], [-22, -72], [22, -72], [38, -58], [44, -15], [27, -8], [-26, -8]], "#35494b", "#111d21", "#86b7b1", 1.7);
    // 石缝
    g.strokeStyle = "rgba(2,8,10,0.7)"; g.lineWidth = 1.5;
    for (var row = 0; row < 4; row += 1) {
      var yy = -24 - row * 11;
      g.beginPath(); g.moveTo(-40 + row * 2, yy); g.lineTo(40 - row * 2, yy); g.stroke();
      for (var col = -2; col <= 2; col += 1) {
        var xx = col * 14 + (row % 2 ? 7 : 0);
        g.beginPath(); g.moveTo(xx, yy); g.lineTo(xx, yy - 11); g.stroke();
      }
    }
    // 中央矿道入口
    g.fillStyle = "rgba(2,8,10,0.94)"; roundedRectPath(g, -18, -53, 36, 39, 8); g.fill();
    g.strokeStyle = "rgba(112,202,195,0.5)"; g.lineWidth = 2; g.stroke();
    var tunnel = g.createLinearGradient(0, -50, 0, -16);
    tunnel.addColorStop(0, "rgba(3,9,11,0)"); tunnel.addColorStop(0.62, "rgba(20,76,78,0.4)"); tunnel.addColorStop(1, "rgba(102,218,208,0.52)");
    g.fillStyle = tunnel; roundedRectPath(g, -15, -49, 30, 34, 6); g.fill();
    // 入口两侧木梁
    [[-23, 1], [23, -1]].forEach(function (beam) {
      g.fillStyle = "#4d3b29"; g.strokeStyle = "rgba(200,164,104,0.36)"; g.lineWidth = 1.2;
      g.fillRect(beam[0] - 4, -58, 8, 45); g.strokeRect(beam[0] - 4, -58, 8, 45);
      g.fillStyle = "rgba(225,193,137,0.16)"; g.fillRect(beam[0] - 3, -57, 2, 42);
    });
    g.fillStyle = "#4a3828"; g.fillRect(-31, -63, 62, 7); g.strokeStyle = "rgba(211,174,111,0.32)"; g.strokeRect(-31, -63, 62, 7);
    // 齿轮 / 钻机
    g.fillStyle = "#3a4b4b"; g.strokeStyle = "#9eb9b1"; g.lineWidth = 1.6;
    g.beginPath(); g.arc(0, -72, 15, 0, Math.PI * 2); g.fill(); g.stroke();
    for (var tooth = 0; tooth < 8; tooth += 1) {
      var angle = tooth * Math.PI / 4;
      g.beginPath(); g.moveTo(Math.cos(angle) * 15, -72 + Math.sin(angle) * 15); g.lineTo(Math.cos(angle) * 21, -72 + Math.sin(angle) * 21); g.stroke();
    }
    g.fillStyle = "#17282b"; g.beginPath(); g.arc(0, -72, 5.5, 0, Math.PI * 2); g.fill();
    // 矿灯
    [[-33, -46], [33, -46]].forEach(function (lamp) {
      g.fillStyle = "rgba(255,192,95,0.9)"; g.shadowColor = "#ffb44f"; g.shadowBlur = 10;
      g.beginPath(); g.arc(lamp[0], lamp[1], 3.8, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
      g.strokeStyle = "rgba(32,27,22,0.9)"; g.lineWidth = 1.4; g.strokeRect(lamp[0] - 4.5, lamp[1] - 5.5, 9, 11);
    });
    // 青苔、滴水、管线
    g.fillStyle = "rgba(80,122,76,0.42)";
    g.beginPath(); g.ellipse(-34, -20, 12, 4, 0, 0, Math.PI * 2); g.ellipse(35, -21, 10, 3.5, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "rgba(152,207,201,0.28)"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-30, -61); g.lineTo(-30, -46); g.moveTo(30, -60); g.lineTo(30, -43); g.stroke();
    g.strokeStyle = "rgba(4,12,15,0.9)"; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(39, -27); g.bezierCurveTo(51, -21, 42, -9, 55, -2); g.stroke();
  }

  function paintBaseLab(g, random) {
    var p = PALETTES.forbiddenLab;
    paintBaseFoundation(g, "forbiddenLab", random);
    // 收容塔外框
    polyGradient(g, [[-36, -15], [-31, -68], [-18, -83], [18, -83], [31, -68], [36, -15], [22, -8], [-22, -8]], "#4c5d42", "#18241b", "#b7dc8f", 1.8);
    // 侧排气管
    [[-42, -72], [42, -78]].forEach(function (stack, index) {
      g.fillStyle = "#3c4a38"; g.strokeStyle = "rgba(185,220,140,0.4)"; g.lineWidth = 1.3;
      g.fillRect(stack[0] - 7, stack[1], 14, 55); g.strokeRect(stack[0] - 7, stack[1], 14, 55);
      g.fillStyle = "rgba(5,11,7,0.7)"; g.fillRect(stack[0] - 5, stack[1] + 3, 10, 6);
      g.fillStyle = index ? "rgba(211,130,255,0.55)" : "rgba(167,242,107,0.5)"; g.fillRect(stack[0] - 5, stack[1] + 16, 10, 2);
    });
    // 中央玻璃收容罐
    g.fillStyle = "#14231a"; g.strokeStyle = "#b1d98b"; g.lineWidth = 1.8;
    roundedRectPath(g, -22, -86, 44, 66, 13); g.fill(); g.stroke();
    var liquid = g.createLinearGradient(0, -84, 0, -24);
    liquid.addColorStop(0, "rgba(219,255,157,0.16)"); liquid.addColorStop(0.35, "rgba(159,234,102,0.3)"); liquid.addColorStop(0.7, "rgba(93,169,73,0.48)"); liquid.addColorStop(1, "rgba(40,89,46,0.66)");
    g.fillStyle = liquid; roundedRectPath(g, -18, -82, 36, 58, 10); g.fill();
    g.fillStyle = "rgba(217,253,165,0.3)"; g.beginPath(); g.ellipse(0, -65, 16, 4, 0, 0, Math.PI * 2); g.fill();
    // 标本 / 核心
    g.fillStyle = "rgba(22,53,30,0.78)"; g.beginPath(); g.ellipse(0, -54, 10, 15, 0.08, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "rgba(24,58,34,0.8)"; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(-7, -42); g.bezierCurveTo(-18, -35, -8, -29, -16, -25); g.moveTo(7, -42); g.bezierCurveTo(18, -36, 9, -29, 16, -25); g.stroke();
    g.fillStyle = "rgba(229,255,178,0.92)"; g.beginPath(); g.arc(0, -58, 2.6, 0, Math.PI * 2); g.arc(5, -53, 2, 0, Math.PI * 2); g.arc(-4, -52, 1.8, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(246,255,225,0.28)"; g.fillRect(-13, -78, 3.5, 48);
    // 罐顶机械环与紫色密封
    g.fillStyle = "#3d4c37"; g.strokeStyle = "rgba(195,225,150,0.55)"; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(-25, -82); g.lineTo(-18, -93); g.lineTo(18, -93); g.lineTo(25, -82); g.lineTo(14, -78); g.lineTo(-14, -78); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "rgba(211,130,255,0.66)"; g.fillRect(-9, -90, 18, 3);
    // 警示条与生物危害徽记
    g.save(); g.beginPath(); g.rect(-34, -23, 68, 12); g.clip();
    g.fillStyle = "rgba(204,172,83,0.2)"; g.fillRect(-34, -23, 68, 12);
    g.strokeStyle = "rgba(233,195,96,0.55)"; g.lineWidth = 4;
    for (var stripe = -50; stripe < 70; stripe += 16) { g.beginPath(); g.moveTo(stripe, -11); g.lineTo(stripe + 12, -23); g.stroke(); }
    g.restore();
    drawBiohazardMark(g, 0, 8, 9, "rgba(202,239,155,1)", 0.48);
    // 管线
    g.strokeStyle = "rgba(5,14,8,0.9)"; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(-26, -33); g.bezierCurveTo(-46, -29, -38, -12, -55, -8); g.moveTo(26, -33); g.bezierCurveTo(46, -29, 38, -12, 55, -8); g.stroke();
  }

  function paintBaseSky(g, random) {
    var p = PALETTES.cloudOcean;
    paintBaseFoundation(g, "cloudOcean", random);
    // 舰桥甲板层
    polyGradient(g, [[-39, -13], [-34, -46], [-20, -59], [20, -59], [34, -46], [39, -13], [24, -7], [-24, -7]], "#6f9da9", "#223f4d", "#c5e7eb", 1.8);
    // 舷窗
    for (var win = -2; win <= 2; win += 1) {
      g.fillStyle = "rgba(5,22,30,0.9)"; g.beginPath(); g.arc(win * 13, -25, 5.2, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(255,222,145,0.76)"; g.beginPath(); g.arc(win * 13, -25, 2.7, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(228,204,146,0.56)"; g.lineWidth = 1.2; g.beginPath(); g.arc(win * 13, -25, 5.8, 0, Math.PI * 2); g.stroke();
    }
    // 黄铜观测穹顶
    var dome = g.createLinearGradient(-26, -78, 27, -45);
    dome.addColorStop(0, "#e6cb93"); dome.addColorStop(0.35, "#a88856"); dome.addColorStop(1, "#4e3d28");
    g.fillStyle = dome; g.strokeStyle = "#f1dcae"; g.lineWidth = 1.7;
    g.beginPath(); g.arc(0, -57, 27, Math.PI, 0); g.lineTo(27, -55); g.lineTo(-27, -55); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = "rgba(65,48,26,0.56)"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(0, -84); g.lineTo(0, -55); g.moveTo(-17, -73); g.quadraticCurveTo(0, -65, 17, -73); g.stroke();
    g.fillStyle = "rgba(255,227,157,0.88)"; g.shadowColor = "#ffe28a"; g.shadowBlur = 10;
    g.beginPath(); g.arc(0, -62, 4.4, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    // 桅杆、旗帜、风向标
    g.strokeStyle = "#bfa16a"; g.lineWidth = 2.2; g.beginPath(); g.moveTo(0, -84); g.lineTo(0, -110); g.stroke();
    g.fillStyle = "rgba(241,216,154,0.9)"; g.beginPath(); g.moveTo(1, -107); g.quadraticCurveTo(17, -105, 27, -98); g.lineTo(25, -91); g.quadraticCurveTo(15, -95, 1, -95); g.closePath(); g.fill();
    g.fillStyle = "rgba(109,214,236,0.54)"; g.beginPath(); g.moveTo(1, -107); g.lineTo(11, -104); g.lineTo(11, -94); g.lineTo(1, -95); g.closePath(); g.fill();
    // 两侧翼帆 / 稳定翼
    [[-1, -48, -76], [1, 48, 76]].forEach(function (wing) {
      var sx = wing[0];
      polyGradient(g, [[sx * 34, -44], [sx * 67, -52], [sx * 78, -37], [sx * 66, -22], [sx * 39, -22]], "#80aeba", "#294b59", "#d4eef1", 1.6);
      g.strokeStyle = "rgba(231,203,142,0.6)"; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(sx * 41, -39); g.lineTo(sx * 68, -44); g.stroke();
      g.fillStyle = "rgba(255,222,146,0.72)"; g.beginPath(); g.arc(sx * 58, -36, 3.2, 0, Math.PI * 2); g.fill();
    });
    // 缆绳、甲板边缘、云气
    g.strokeStyle = "rgba(42,34,23,0.84)"; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(-27, -56); g.bezierCurveTo(-45, -51, -51, -39, -63, -30); g.moveTo(27, -56); g.bezierCurveTo(45, -51, 51, -39, 63, -30); g.stroke();
    g.strokeStyle = "rgba(235,208,149,0.58)"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-36, -48); g.lineTo(-34, -46); g.lineTo(-34, -13); g.stroke();
    g.fillStyle = "rgba(230,246,250,0.24)"; g.beginPath(); g.ellipse(-37, 30, 29, 8, 0, 0, Math.PI * 2); g.ellipse(37, 29, 25, 7, 0, 0, Math.PI * 2); g.fill();
  }

  function paintBaseFrost(g, random) {
    var p = PALETTES.frostOutpost;
    paintBaseFoundation(g, "frostOutpost", random);
    // 冻土堡垒
    polyGradient(g, [[-40, -13], [-35, -60], [-21, -75], [21, -75], [35, -60], [40, -13], [24, -7], [-24, -7]], "#7a9eaa", "#243d4a", "#d8f2f8", 1.8);
    // 中央冰晶反应堆
    g.fillStyle = "rgba(6,20,29,0.88)"; roundedRectPath(g, -19, -72, 38, 56, 8); g.fill();
    g.strokeStyle = "rgba(183,230,242,0.62)"; g.lineWidth = 1.8; g.stroke();
    var crystal = g.createLinearGradient(-14, -58, 15, -58);
    crystal.addColorStop(0, "rgba(234,252,255,0.92)"); crystal.addColorStop(0.45, "rgba(142,222,249,0.84)"); crystal.addColorStop(1, "rgba(45,128,171,0.88)");
    g.fillStyle = crystal;
    g.beginPath(); g.moveTo(-13, -25); g.lineTo(-9, -48); g.lineTo(0, -69); g.lineTo(10, -47); g.lineTo(13, -25); g.closePath(); g.fill();
    g.strokeStyle = "rgba(240,253,255,0.62)"; g.lineWidth = 1.2; g.stroke();
    g.strokeStyle = "rgba(251,255,255,0.4)"; g.lineWidth = 1.1; g.beginPath(); g.moveTo(-3, -62); g.lineTo(-5, -32); g.moveTo(0, -69); g.lineTo(2, -28); g.stroke();
    // 加热烟囱（暖色反差）
    g.fillStyle = "#45565c"; g.strokeStyle = "rgba(223,177,123,0.6)"; g.lineWidth = 1.5;
    g.fillRect(32, -81, 13, 52); g.strokeRect(32, -81, 13, 52);
    g.fillStyle = "rgba(255,161,103,0.78)"; g.fillRect(35, -58, 7, 3.2);
    g.fillStyle = "rgba(237,249,252,0.65)"; g.beginPath(); g.ellipse(38, -81, 11, 4, 0, 0, Math.PI * 2); g.fill();
    // 侧冷凝罐
    [[-36, -55], [-46, -48]].forEach(function (tank, index) {
      g.fillStyle = "#314b58"; g.strokeStyle = "rgba(190,230,242,0.46)"; g.lineWidth = 1.3;
      roundedRectPath(g, tank[0] - 6, tank[1], 12, 34, 4); g.fill(); g.stroke();
      g.fillStyle = "rgba(170,225,245,0.4)"; g.fillRect(tank[0] - 3, tank[1] + 5, 6, 2.4);
    });
    // 顶部积雪、冰棱
    g.fillStyle = "rgba(234,249,252,0.64)";
    g.beginPath(); g.moveTo(-34, -60); g.lineTo(-20, -75); g.lineTo(20, -75); g.lineTo(34, -60); g.lineTo(25, -63); g.lineTo(16, -68); g.lineTo(5, -66); g.lineTo(-5, -72); g.lineTo(-16, -67); g.lineTo(-25, -65); g.closePath(); g.fill();
    g.fillStyle = "rgba(223,247,252,0.64)";
    for (var icicle = 0; icicle < 7; icicle += 1) {
      var ix = -25 + icicle * 8;
      g.beginPath(); g.moveTo(ix - 2.2, -58); g.lineTo(ix + 2.2, -58); g.lineTo(ix, -46 - (icicle % 3) * 3); g.closePath(); g.fill();
    }
    // 霜纹
    g.strokeStyle = "rgba(224,247,252,0.3)"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-32, -30); g.lineTo(-22, -22); g.lineTo(-27, -12); g.moveTo(25, -38); g.lineTo(30, -27); g.lineTo(23, -17); g.stroke();
  }

  function paintBaseRuinsDestroyed(g, env, random) {
    var p = PALETTES[env] || PALETTES.futureTech;
    // 塌陷的地基残骸
    polyGradient(g, [[-62, 15], [-51, -4], [-28, -14], [17, -11], [48, -2], [65, 18], [49, 35], [17, 42], [-23, 39], [-48, 31]], "#2e3031", "#131618", "#514c47", 2);
    // 断墙、歪斜的残片
    var pieces = [
      [[-50, -4], [-42, -36], [-29, -28], [-26, -9], [-39, 7]],
      [[-10, -13], [-6, -45], [9, -50], [17, -20], [5, -6]],
      [[28, -3], [39, -34], [51, -24], [55, -1], [43, 13]],
      [[-25, 2], [-6, -10], [14, 0], [9, 17], [-17, 16]]
    ];
    pieces.forEach(function (piece, index) {
      polyGradient(g, piece, rgba(mix(p.mid, p.light, index === 1 ? 0.34 : 0.18), 1), rgba(p.seam, 1), "rgba(5,7,7,0.8)", 1.6);
    });
    // 裂缝、露出的钢筋 / 线缆
    g.strokeStyle = "rgba(5,8,9,0.88)"; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(-38, -30); g.lineTo(-28, -16); g.lineTo(-33, -3); g.moveTo(7, -42); g.lineTo(1, -27); g.lineTo(8, -16); g.moveTo(39, -26); g.lineTo(30, -14); g.lineTo(37, 0); g.stroke();
    g.strokeStyle = "rgba(119,81,52,0.62)"; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(-20, 4); g.bezierCurveTo(-35, 16, -6, 25, 5, 15); g.moveTo(28, 1); g.bezierCurveTo(41, 9, 27, 23, 42, 29); g.stroke();
    // 余烬
    [[-18, 9], [6, 2], [27, 8], [-4, 20]].forEach(function (ember, index) {
      g.fillStyle = "rgba(255,116,54," + (0.42 + index * 0.08).toFixed(3) + ")";
      g.beginPath(); g.arc(ember[0], ember[1], 2.4 + index * 0.3, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(255,194,106,0.56)"; g.beginPath(); g.arc(ember[0] - 0.7, ember[1] - 0.7, 1, 0, Math.PI * 2); g.fill();
    });
    // 烟熏
    for (var soot = 0; soot < 8; soot += 1) {
      var sx = -44 + random() * 88;
      var sy = -36 + random() * 42;
      var gradient = g.createRadialGradient(sx, sy, 1, sx, sy, 22);
      gradient.addColorStop(0, "rgba(5,6,6,0.34)"); gradient.addColorStop(1, "rgba(5,6,6,0)");
      g.fillStyle = gradient; g.fillRect(sx - 24, sy - 24, 48, 48);
    }
  }

  // ---------------------------------------------------------------- 宏伟版基地（第二轮精修）
  // 旧版基地占地约 150×177；本轮扩成带外郭、前阶、侧塔与中央主塔的多层堡垒。
  // 六环境仍共用“地基 + 前阶 + 主塔”的构图骨架，但建筑语言完全独立。

  function paintGrandHalo(g, cx, cy, rx, ry, color, alpha) {
    g.save();
    g.globalCompositeOperation = "lighter";
    g.strokeStyle = rgba(color, alpha);
    g.shadowColor = rgba(color, 1);
    g.shadowBlur = 14;
    g.lineWidth = 3;
    g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 1.3;
    g.beginPath(); g.ellipse(cx, cy, rx * 0.76, ry * 0.76, 0, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
    g.restore();
  }

  function paintGrandBanner(g, x, top, bottom, width, color, trim) {
    g.save();
    g.strokeStyle = "rgba(8,12,13,0.86)"; g.lineWidth = 3;
    g.beginPath(); g.moveTo(x, top - 5); g.lineTo(x, bottom + 3); g.stroke();
    g.fillStyle = color;
    g.beginPath(); g.moveTo(x + 1, top); g.lineTo(x + width, top + 4); g.lineTo(x + width - 3, top + 27); g.lineTo(x + width * 0.62, top + 22); g.lineTo(x + width * 0.42, bottom); g.lineTo(x + 1, bottom - 3); g.closePath(); g.fill();
    g.strokeStyle = trim; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(x + 1, top); g.lineTo(x + width, top + 4); g.stroke();
    g.beginPath(); g.arc(x + width * 0.45, top + 15, 4.2, 0, Math.PI * 2); g.stroke();
    g.restore();
  }

  function paintGrandStairs(g, env, p) {
    for (var step = 4; step >= 0; step -= 1) {
      var half = 44 - step * 4;
      var sy = 44 - step * 4;
      var fill = mix(p.dark, p.light, 0.32 + step * 0.07);
      g.fillStyle = rgba(fill, 1);
      g.fillRect(-half, sy, half * 2, 4.2);
      g.fillStyle = rgba(p.hi, 0.28); g.fillRect(-half, sy, half * 2, 1.2);
      g.fillStyle = rgba(p.seam, 0.62); g.fillRect(-half, sy + 3.4, half * 2, 1.2);
    }
    g.fillStyle = rgba(p.hi, 0.22);
    g.fillRect(-48, 24, 3, 24); g.fillRect(45, 24, 3, 24);
    g.fillStyle = "rgba(2,7,8,0.42)";
    g.beginPath(); g.moveTo(-49, 48); g.lineTo(49, 48); g.lineTo(58, 57); g.lineTo(-58, 57); g.closePath(); g.fill();
    if (env === "frostOutpost") {
      g.fillStyle = "rgba(233,248,252,0.42)";
      for (var snow = 0; snow < 4; snow += 1) {
        g.beginPath(); g.ellipse(-34 + snow * 23, 45 - snow * 4, 17, 4.5, 0, 0, Math.PI * 2); g.fill();
      }
    } else if (env === "ancientRuins") {
      g.fillStyle = "rgba(205,171,108,0.26)";
      g.beginPath(); g.ellipse(-28, 43, 28, 5, 0, 0, Math.PI * 2); g.ellipse(29, 37, 23, 4, 0, 0, Math.PI * 2); g.fill();
    } else if (env === "cloudOcean") {
      g.fillStyle = "rgba(229,246,249,0.18)";
      g.beginPath(); g.ellipse(0, 48, 52, 7, 0, 0, Math.PI * 2); g.fill();
    }
  }

  function paintGrandBaseFoundation(g, env, random) {
    var p = PALETTES[env] || PALETTES.futureTech;
    var deck = [[-108, 4], [-88, -22], [-48, -36], [44, -38], [88, -22], [112, 4], [88, 22], [40, 30], [-42, 28], [-88, 20]];
    var side = deck.map(function (pt) { return [pt[0], pt[1] + 12]; });
    polyGradient(g, side, rgba(mix(p.dark, p.seam, 0.25), 1), rgba(p.seam, 1), "rgba(1,5,6,0.9)", 2.6);
    // 正面装甲 / 基座侧壁
    var front = [[-88, 20], [-42, 28], [40, 30], [88, 22], [88, 35], [40, 43], [-42, 41], [-88, 33]];
    polyGradient(g, front, rgba(mix(p.mid, p.metal, 0.3), 1), rgba(mix(p.dark, p.seam, 0.42), 1), "rgba(2,7,9,0.75)", 1.6);
    // 外郭顶面
    polyGradient(g, deck, rgba(mix(p.mid, p.light, 0.56), 1), rgba(mix(p.dark, p.mid, 0.46), 1), rgba(p.hi, 0.42), 2.2);
    // 外郭镶边 / 内圈装甲带
    polyPath(g, [[-92, 4], [-75, -16], [-42, -28], [40, -30], [75, -16], [96, 4], [75, 18], [35, 25], [-36, 24], [-74, 17]]);
    g.strokeStyle = rgba(p.seam, 0.64); g.lineWidth = 2; g.stroke();
    g.strokeStyle = rgba(p.hi, 0.26); g.lineWidth = 1.1;
    polyPath(g, [[-84, 3], [-68, -12], [-38, -23], [37, -25], [68, -12], [88, 3], [69, 14], [32, 20], [-34, 19], [-68, 13]]); g.stroke();
    // 外郭装甲缝与防滑纹
    for (var seam = -3; seam <= 3; seam += 1) {
      g.strokeStyle = "rgba(2,7,8,0.34)"; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(seam * 24, -25 + Math.abs(seam) * 2); g.lineTo(seam * 28, 24 - Math.abs(seam) * 1.5); g.stroke();
    }
    for (var vent = 0; vent < 4; vent += 1) {
      g.fillStyle = "rgba(2,8,10,0.58)"; g.fillRect(-82 + vent * 6, 28 + vent * 0.6, 22, 2.2);
      g.fillStyle = rgba(p.accent, 0.22); g.fillRect(-79 + vent * 6, 28.5 + vent * 0.6, 15, 1);
    }
    // 外郭铆钉
    rivetLine(g, -82, 6, -66, -12, 3, 2.2);
    rivetLine(g, 66, -12, 82, 6, 3, 2.2);
    rivetLine(g, -62, 20, 56, 22, 7, 2.1);
    drawBolt(g, -100, 5, 2.6, "rgba(2,7,9,0.82)", rgba(p.hi, 0.34));
    drawBolt(g, 100, 5, 2.6, "rgba(2,7,9,0.82)", rgba(p.hi, 0.34));
    // 中央前阶
    paintGrandStairs(g, env, p);
    // 前侧电缆 / 管线
    g.strokeStyle = "rgba(2,8,10,0.86)"; g.lineWidth = 2.6;
    g.beginPath(); g.moveTo(-96, 12); g.bezierCurveTo(-112, 22, -95, 39, -74, 37); g.moveTo(96, 12); g.bezierCurveTo(112, 22, 95, 39, 74, 37); g.stroke();
    g.strokeStyle = rgba(p.hi, 0.2); g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(-96, 11); g.bezierCurveTo(-111, 21, -95, 38, -74, 36); g.stroke();
  }

  function paintGrandBaseFuture(g, random) {
    var p = PALETTES.futureTech;
    paintGrandHalo(g, 0, -148, 92, 29, p.accent, 0.18);
    paintGrandBaseFoundation(g, "futureTech", random);
    // 两侧护盾塔 / 导弹舱
    [-1, 1].forEach(function (side) {
      var sx = side * 86;
      polyGradient(g, [[sx - 15, -20], [sx - 11, -128], [sx - 5, -146], [sx + 5, -146], [sx + 12, -128], [sx + 16, -20], [sx + 8, -12], [sx - 8, -12]], "#4b7c86", "#142c35", "#a2ebf3", 1.6);
      g.strokeStyle = rgba(p.accent, 0.44); g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(sx, -132); g.lineTo(sx, -44); g.stroke();
      g.fillStyle = rgba(p.accent, 0.76); g.shadowColor = rgba(p.accent, 1); g.shadowBlur = 10;
      g.beginPath(); g.arc(sx, -136, 4.2, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
      for (var pod = 0; pod < 3; pod += 1) {
        g.fillStyle = "rgba(3,12,17,0.78)"; roundedRectPath(g, sx - 7, -82 + pod * 13, 14, 8, 2); g.fill();
        g.fillStyle = pod % 2 ? "rgba(255,139,124,0.78)" : rgba(p.accent, 0.78); g.fillRect(sx - 4, -79 + pod * 13, 8, 2.4);
      }
      g.strokeStyle = "rgba(5,16,21,0.86)"; g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(sx + side * 8, -52); g.bezierCurveTo(sx + side * 24, -48, sx + side * 16, -30, sx + side * 28, -24); g.stroke();
      paintGrandBanner(g, side * 98 - (side > 0 ? 0 : 12), -110, -38, 12, "rgba(31,75,88,0.86)", rgba(p.accent, 0.58));
    });
    // 中央主塔：六边形切面的多层指挥堡
    polyGradient(g, [[-52, -28], [-46, -126], [-31, -165], [-9, -180], [12, -180], [31, -165], [46, -126], [52, -28], [32, -16], [-32, -16]], "#447986", "#11252e", "#a5edf4", 2);
    polyGradient(g, [[-37, -35], [-33, -122], [-22, -153], [-7, -167], [7, -167], [22, -153], [33, -122], [37, -35], [23, -25], [-23, -25]], "#2b5662", "#122730", "rgba(169,236,243,0.34)", 1.5);
    // 主塔装甲分缝与导光槽
    g.strokeStyle = "rgba(3,11,15,0.64)"; g.lineWidth = 1.7;
    g.beginPath(); g.moveTo(-32, -86); g.lineTo(32, -86); g.moveTo(-27, -137); g.lineTo(27, -137); g.moveTo(0, -165); g.lineTo(0, -30); g.stroke();
    g.strokeStyle = rgba(p.accent, 0.28); g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(-25, -42); g.lineTo(-25, -112); g.lineTo(-15, -143); g.moveTo(25, -42); g.lineTo(25, -112); g.lineTo(15, -143); g.stroke();
    // 核心舱
    g.fillStyle = "rgba(3,11,16,0.92)"; roundedRectPath(g, -18, -122, 36, 35, 7); g.fill();
    g.strokeStyle = "rgba(139,235,245,0.55)"; g.lineWidth = 1.8; g.stroke();
    g.fillStyle = rgba(p.accent, 0.86); g.shadowColor = rgba(p.accent, 1); g.shadowBlur = 18;
    g.beginPath(); g.arc(0, -105, 9, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    g.fillStyle = "rgba(236,254,255,0.86)"; g.beginPath(); g.arc(-2, -108, 3, 0, Math.PI * 2); g.fill();
    // 高耸桅杆、雷达与顶部信标
    g.strokeStyle = "#86b9bf"; g.lineWidth = 2.8; g.beginPath(); g.moveTo(0, -178); g.lineTo(-2, -224); g.stroke();
    g.fillStyle = rgba(p.accent, 0.94); g.shadowColor = rgba(p.accent, 1); g.shadowBlur = 14;
    g.beginPath(); g.arc(-2, -228, 4, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    g.fillStyle = "#345f68"; g.strokeStyle = "#a4edf4"; g.lineWidth = 1.5;
    g.beginPath(); g.ellipse(31, -157, 17, 6, -0.24, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(29, -155); g.lineTo(37, -141); g.stroke();
    // 裙甲与管线
    g.fillStyle = "rgba(7,23,28,0.84)"; g.fillRect(-30, -48, 60, 14);
    g.strokeStyle = rgba(p.accent, 0.36); g.lineWidth = 1.2; g.strokeRect(-30, -48, 60, 14);
    for (var fin = 0; fin < 4; fin += 1) { g.fillStyle = rgba(p.accent, 0.34); g.fillRect(-24 + fin * 13, -44, 8, 5); }
    g.strokeStyle = "rgba(5,17,22,0.9)"; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(-46, -78); g.bezierCurveTo(-64, -76, -56, -53, -82, -50); g.moveTo(46, -78); g.bezierCurveTo(64, -76, 56, -53, 82, -50); g.stroke();
    g.fillStyle = "rgba(211,239,236,0.34)"; g.font = "700 11px Consolas, monospace"; g.textAlign = "center"; g.fillText("07", 0, -31);
    for (var streak = 0; streak < 12; streak += 1) {
      g.fillStyle = "rgba(2,10,14," + (0.10 + random() * 0.12).toFixed(3) + ")";
      g.fillRect(-38 + random() * 76, -155 + random() * 106, 1 + random() * 2.2, 7 + random() * 20);
    }
  }

  function paintGrandBaseRuins(g, random) {
    var p = PALETTES.ancientRuins;
    paintGrandHalo(g, 0, -150, 98, 30, p.accent, 0.17);
    paintGrandBaseFoundation(g, "ancientRuins", random);
    // 四根方尖碑
    [[-92, -30, -132], [-66, -38, -158], [66, -38, -158], [92, -30, -132]].forEach(function (o, index) {
      var sx = o[0], baseY = o[1], tipY = o[2];
      polyGradient(g, [[sx - 8, baseY], [sx - 5, tipY + 10], [sx, tipY], [sx + 5, tipY + 10], [sx + 8, baseY]], "#c5a875", "#5e472f", "rgba(248,217,158,0.5)", 1.5);
      g.fillStyle = "rgba(255,205,106,0.9)"; g.shadowColor = p.accent; g.shadowBlur = 10;
      g.beginPath(); g.moveTo(sx - 2.6, tipY + 5); g.lineTo(sx, tipY - 3); g.lineTo(sx + 2.6, tipY + 5); g.lineTo(sx, tipY + 10); g.closePath(); g.fill(); g.shadowBlur = 0;
      g.strokeStyle = "rgba(255,209,124,0.28)"; g.lineWidth = 1; g.beginPath(); g.moveTo(sx, tipY + 13); g.lineTo(sx, baseY - 4); g.stroke();
      if (index % 2 === 0) paintGrandBanner(g, sx - 2, tipY + 28, baseY - 4, 13, "rgba(121,66,38,0.8)", "rgba(255,210,124,0.56)");
    });
    // 阶梯金字塔主体
    var tiers = [
      { left: -72, right: 72, top: -62, bottom: -30, topColor: "#b59a6a", bottomColor: "#5a442c" },
      { left: -58, right: 58, top: -96, bottom: -62, topColor: "#c4a775", bottomColor: "#6d5437" },
      { left: -44, right: 44, top: -130, bottom: -96, topColor: "#d0b17e", bottomColor: "#765a3b" },
      { left: -31, right: 31, top: -158, bottom: -130, topColor: "#d6b785", bottomColor: "#7e603f" }
    ];
    tiers.forEach(function (tier, index) {
      polyGradient(g, [[tier.left, tier.bottom], [tier.left + 4, tier.top], [tier.right - 4, tier.top], [tier.right, tier.bottom]], tier.topColor, tier.bottomColor, "rgba(34,25,15,0.78)", 1.9);
      g.fillStyle = "rgba(250,220,158,0.28)"; g.fillRect(tier.left + 5, tier.top + 2, tier.right - tier.left - 10, 2.4);
      g.strokeStyle = "rgba(45,32,18,0.48)"; g.lineWidth = 1.2;
      for (var col = -3; col <= 3; col += 1) {
        var cx = col * (tier.right - tier.left) * 0.12;
        g.beginPath(); g.moveTo(cx, tier.top + 5); g.lineTo(cx, tier.bottom - 2); g.stroke();
      }
      for (var glyph = 0; glyph < 6; glyph += 1) {
        var gx = tier.left + 12 + glyph * (tier.right - tier.left - 24) / 5;
        g.strokeStyle = "rgba(252,216,143,0.26)"; g.lineWidth = 1.3;
        g.beginPath(); g.moveTo(gx, tier.top + 10); g.lineTo(gx, tier.top + 19); g.moveTo(gx - 3, tier.top + 13); g.lineTo(gx + 3, tier.top + 13); g.stroke();
      }
      if (index === 2) {
        // 巨型日轮
        g.fillStyle = "rgba(35,26,15,0.9)"; g.beginPath(); g.arc(0, -113, 20, 0, Math.PI * 2); g.fill();
        g.strokeStyle = "rgba(255,210,114,0.95)"; g.lineWidth = 3.2; g.beginPath(); g.arc(0, -113, 14.5, 0, Math.PI * 2); g.stroke();
        g.fillStyle = "rgba(255,218,131,0.94)"; g.shadowColor = p.accent; g.shadowBlur = 16;
        g.beginPath(); g.arc(0, -113, 6.5, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
        for (var ray = 0; ray < 12; ray += 1) {
          var a = ray * Math.PI / 6;
          g.strokeStyle = "rgba(255,208,112,0.68)"; g.lineWidth = 1.6;
          g.beginPath(); g.moveTo(Math.cos(a) * 21, -113 + Math.sin(a) * 21); g.lineTo(Math.cos(a) * 28, -113 + Math.sin(a) * 28); g.stroke();
        }
      }
    });
    // 顶部圣所与日冕
    polyGradient(g, [[-24, -158], [-16, -188], [16, -188], [24, -158]], "#d9ba86", "#6c5234", "rgba(251,222,162,0.5)", 1.7);
    g.fillStyle = "rgba(255,208,114,0.86)"; g.shadowColor = p.accent; g.shadowBlur = 14;
    g.beginPath(); g.arc(0, -174, 7, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    g.strokeStyle = "rgba(255,214,131,0.42)"; g.lineWidth = 1.6;
    g.beginPath(); g.ellipse(0, -174, 34, 10, 0, 0, Math.PI * 2); g.stroke();
    // 裂纹、藤蔓、沙
    g.strokeStyle = "rgba(31,22,13,0.78)"; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(29, -128); g.lineTo(20, -110); g.lineTo(26, -92); g.lineTo(15, -78); g.stroke();
    g.strokeStyle = "rgba(85,105,58,0.7)"; g.lineWidth = 2.1;
    g.beginPath(); g.moveTo(-52, -34); g.bezierCurveTo(-41, -54, -55, -68, -42, -86); g.bezierCurveTo(-37, -94, -43, -104, -35, -112); g.stroke();
    g.fillStyle = "rgba(106,128,68,0.7)";
    [[-44, -52], [-50, -67], [-42, -85], [-37, -101]].forEach(function (leaf) { g.beginPath(); g.ellipse(leaf[0], leaf[1], 4, 2, -0.4, 0, Math.PI * 2); g.fill(); });
    g.fillStyle = "rgba(218,182,113,0.28)"; g.beginPath(); g.ellipse(22, 36, 44, 8, 0, 0, Math.PI * 2); g.fill();
    paintGrandBanner(g, -82, -78, -24, 15, "rgba(125,66,38,0.82)", "rgba(255,211,126,0.62)");
    paintGrandBanner(g, 67, -78, -24, 15, "rgba(125,66,38,0.82)", "rgba(255,211,126,0.62)");
  }

  function paintGrandBaseTunnel(g, random) {
    var p = PALETTES.darkTunnel;
    paintGrandHalo(g, 0, -148, 92, 29, p.accent, 0.13);
    paintGrandBaseFoundation(g, "darkTunnel", random);
    // 两侧齿轮塔
    [-1, 1].forEach(function (side) {
      var sx = side * 84;
      polyGradient(g, [[sx - 17, -22], [sx - 14, -126], [sx - 5, -144], [sx + 7, -144], [sx + 16, -126], [sx + 18, -22], [sx + 7, -12], [sx - 8, -12]], "#3f5457", "#0f1c20", "#8bbab4", 1.7);
      // 塔顶齿轮
      g.strokeStyle = "#9fb8af"; g.lineWidth = 2; g.fillStyle = "#263a3d";
      g.beginPath(); g.arc(sx, -145, 17, 0, Math.PI * 2); g.fill(); g.stroke();
      for (var tooth = 0; tooth < 10; tooth += 1) {
        var a = tooth * Math.PI / 5;
        g.beginPath(); g.moveTo(sx + Math.cos(a) * 17, -145 + Math.sin(a) * 17); g.lineTo(sx + Math.cos(a) * 24, -145 + Math.sin(a) * 24); g.stroke();
      }
      g.fillStyle = "#142427"; g.beginPath(); g.arc(sx, -145, 6, 0, Math.PI * 2); g.fill();
      // 矿灯
      g.fillStyle = "rgba(255,193,96,0.94)"; g.shadowColor = "#ffb44f"; g.shadowBlur = 12;
      g.beginPath(); g.arc(sx, -98, 4.4, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
      g.strokeStyle = "rgba(31,28,23,0.9)"; g.lineWidth = 1.4; g.strokeRect(sx - 5.5, -100, 11, 13);
      paintGrandBanner(g, sx - 6, -82, -26, 14, "rgba(83,47,30,0.84)", "rgba(190,218,152,0.46)");
    });
    // 中央巨大石砌门楼
    polyGradient(g, [[-62, -26], [-56, -116], [-38, -154], [-18, -168], [18, -168], [38, -154], [56, -116], [62, -26], [38, -14], [-38, -14]], "#46595b", "#101d20", "#8fbcb5", 2);
    // 石块分缝
    g.strokeStyle = "rgba(3,9,11,0.7)"; g.lineWidth = 1.5;
    for (var row = 0; row < 8; row += 1) {
      var yy = -32 - row * 15;
      g.beginPath(); g.moveTo(-54 + row * 2, yy); g.lineTo(54 - row * 2, yy); g.stroke();
      for (var col = -3; col <= 3; col += 1) {
        var xx = col * 16 + (row % 2 ? 8 : 0);
        g.beginPath(); g.moveTo(xx, yy); g.lineTo(xx, yy - 15); g.stroke();
      }
    }
    // 主矿道入口
    g.fillStyle = "rgba(2,8,10,0.96)"; roundedRectPath(g, -30, -108, 60, 74, 12); g.fill();
    g.strokeStyle = "rgba(121,215,205,0.58)"; g.lineWidth = 2.6; g.stroke();
    var tunnel = g.createLinearGradient(0, -104, 0, -38);
    tunnel.addColorStop(0, "rgba(3,9,11,0)"); tunnel.addColorStop(0.55, "rgba(24,82,80,0.46)"); tunnel.addColorStop(1, "rgba(111,225,210,0.58)");
    g.fillStyle = tunnel; roundedRectPath(g, -25, -103, 50, 66, 9); g.fill();
    // 拱门木梁 / 铁箍
    [-38, 38].forEach(function (bx) {
      g.fillStyle = "#523f2c"; g.strokeStyle = "rgba(220,182,119,0.42)"; g.lineWidth = 1.4;
      g.fillRect(bx - 6, -115, 12, 86); g.strokeRect(bx - 6, -115, 12, 86);
      g.fillStyle = "rgba(244,209,147,0.18)"; g.fillRect(bx - 4, -113, 3, 82);
      g.fillStyle = "#2c2e28"; g.fillRect(bx - 7, -88, 14, 5); g.fillRect(bx - 7, -52, 14, 5);
    });
    // 门楣与巨大齿轮
    polyGradient(g, [[-48, -114], [-36, -130], [36, -130], [48, -114], [36, -106], [-36, -106]], "#4a5c5b", "#1a2a2b", "rgba(151,197,187,0.5)", 1.6);
    g.fillStyle = "#293c3e"; g.strokeStyle = "#a1bbb2"; g.lineWidth = 2.2;
    g.beginPath(); g.arc(0, -148, 24, 0, Math.PI * 2); g.fill(); g.stroke();
    for (var tooth2 = 0; tooth2 < 12; tooth2 += 1) {
      var a2 = tooth2 * Math.PI / 6;
      g.beginPath(); g.moveTo(Math.cos(a2) * 24, -148 + Math.sin(a2) * 24); g.lineTo(Math.cos(a2) * 33, -148 + Math.sin(a2) * 33); g.stroke();
    }
    g.fillStyle = "#122326"; g.beginPath(); g.arc(0, -148, 9, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(109,218,206,0.78)"; g.shadowColor = p.accent; g.shadowBlur = 14;
    g.beginPath(); g.arc(0, -148, 4, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    // 青苔、滴水、管线
    g.fillStyle = "rgba(80,124,78,0.44)";
    [[-45, -32, 18, 5], [43, -37, 17, 5], [-24, -102, 14, 4], [30, -66, 11, 3]].forEach(function (moss) { g.beginPath(); g.ellipse(moss[0], moss[1], moss[2], moss[3], 0, 0, Math.PI * 2); g.fill(); });
    g.strokeStyle = "rgba(151,212,204,0.26)"; g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(-30, -104); g.lineTo(-30, -76); g.moveTo(30, -102); g.lineTo(30, -66); g.stroke();
    g.strokeStyle = "rgba(4,12,15,0.9)"; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(52, -60); g.bezierCurveTo(68, -50, 55, -33, 74, -24); g.stroke();
  }

  function paintGrandBaseLab(g, random) {
    var p = PALETTES.forbiddenLab;
    paintGrandHalo(g, 0, -150, 96, 30, p.accent, 0.16);
    paintGrandBaseFoundation(g, "forbiddenLab", random);
    // 两侧实验塔 / 排气塔
    [-1, 1].forEach(function (side) {
      var sx = side * 84;
      polyGradient(g, [[sx - 17, -22], [sx - 13, -130], [sx - 7, -154], [sx + 7, -154], [sx + 13, -130], [sx + 17, -22], [sx + 7, -12], [sx - 7, -12]], "#4f6045", "#17231a", "#b9dc93", 1.7);
      // 玻璃观察窗
      g.fillStyle = "rgba(8,24,12,0.88)"; roundedRectPath(g, sx - 9, -114, 18, 48, 4); g.fill();
      g.strokeStyle = rgba(p.accent, 0.5); g.lineWidth = 1.2; g.stroke();
      var win = g.createLinearGradient(0, -112, 0, -68);
      win.addColorStop(0, "rgba(205,252,147,0.18)"); win.addColorStop(1, "rgba(105,181,77,0.48)");
      g.fillStyle = win; roundedRectPath(g, sx - 7, -112, 14, 44, 3); g.fill();
      g.fillStyle = "rgba(229,255,185,0.66)"; g.beginPath(); g.arc(sx, -95, 2.2, 0, Math.PI * 2); g.fill();
      // 排气烟囱
      g.fillStyle = "#3d4a3b"; g.strokeStyle = "rgba(188,219,148,0.46)"; g.lineWidth = 1.4;
      g.fillRect(sx - 6, -186, 12, 36); g.strokeRect(sx - 6, -186, 12, 36);
      g.fillStyle = "rgba(211,130,255,0.56)"; g.fillRect(sx - 5, -175, 10, 3);
      g.fillStyle = "rgba(203,236,159,0.5)"; g.beginPath(); g.ellipse(sx, -186, 9, 3.5, 0, 0, Math.PI * 2); g.fill();
      paintGrandBanner(g, sx - 6, -74, -25, 13, "rgba(77,93,57,0.86)", "rgba(198,231,153,0.58)");
    });
    // 中央收容塔
    polyGradient(g, [[-54, -28], [-48, -132], [-35, -171], [-17, -188], [17, -188], [35, -171], [48, -132], [54, -28], [34, -15], [-34, -15]], "#526449", "#162319", "#bde29a", 2);
    // 外壳肋条
    g.strokeStyle = "rgba(8,18,10,0.66)"; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(-37, -48); g.lineTo(-31, -150); g.moveTo(37, -48); g.lineTo(31, -150); g.moveTo(0, -188); g.lineTo(0, -30); g.stroke();
    // 中央玻璃收容罐
    g.fillStyle = "#102017"; g.strokeStyle = "#b6de91"; g.lineWidth = 2.2;
    roundedRectPath(g, -26, -166, 52, 118, 16); g.fill(); g.stroke();
    var liquid = g.createLinearGradient(0, -162, 0, -52);
    liquid.addColorStop(0, "rgba(227,255,176,0.18)"); liquid.addColorStop(0.3, "rgba(165,237,108,0.34)"); liquid.addColorStop(0.7, "rgba(91,171,76,0.52)"); liquid.addColorStop(1, "rgba(33,85,44,0.72)");
    g.fillStyle = liquid; roundedRectPath(g, -22, -162, 44, 110, 13); g.fill();
    // 标本 / 核心
    g.fillStyle = "rgba(19,51,28,0.82)"; g.beginPath(); g.ellipse(0, -112, 13, 22, 0.08, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "rgba(22,56,31,0.86)"; g.lineWidth = 2.6;
    g.beginPath(); g.moveTo(-10, -94); g.bezierCurveTo(-25, -84, -11, -73, -22, -64); g.moveTo(10, -94); g.bezierCurveTo(25, -84, 11, -73, 22, -64); g.stroke();
    g.fillStyle = "rgba(234,255,187,0.96)"; g.shadowColor = p.accent; g.shadowBlur = 14;
    g.beginPath(); g.arc(0, -119, 4, 0, Math.PI * 2); g.arc(7, -110, 2.8, 0, Math.PI * 2); g.arc(-6, -109, 2.6, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    g.fillStyle = "rgba(247,255,226,0.3)"; g.fillRect(-18, -158, 4.5, 92);
    for (var bubble = 0; bubble < 9; bubble += 1) {
      g.strokeStyle = "rgba(222,254,182,0.46)"; g.lineWidth = 1;
      g.beginPath(); g.arc(-15 + random() * 30, -60 - random() * 82, 1 + random() * 2.4, 0, Math.PI * 2); g.stroke();
    }
    // 顶部机械密封环
    g.fillStyle = "#40513b"; g.strokeStyle = "rgba(201,232,158,0.6)"; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(-31, -160); g.lineTo(-22, -180); g.lineTo(22, -180); g.lineTo(31, -160); g.lineTo(17, -154); g.lineTo(-17, -154); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "rgba(213,130,255,0.78)"; g.shadowColor = p.accent2; g.shadowBlur = 12; g.fillRect(-12, -176, 24, 4); g.shadowBlur = 0;
    // 基座生物危害标与警戒条
    g.save(); g.beginPath(); g.rect(-44, -23, 88, 14); g.clip();
    g.fillStyle = "rgba(207,174,84,0.22)"; g.fillRect(-44, -23, 88, 14);
    g.strokeStyle = "rgba(235,197,98,0.56)"; g.lineWidth = 4.5;
    for (var stripe = -66; stripe < 86; stripe += 18) { g.beginPath(); g.moveTo(stripe, -9); g.lineTo(stripe + 14, -23); g.stroke(); }
    g.restore();
    drawBiohazardMark(g, 0, 13, 11, "rgba(205,240,159,1)", 0.5);
    // 管线
    g.strokeStyle = "rgba(5,14,8,0.9)"; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(-38, -72); g.bezierCurveTo(-66, -68, -52, -42, -80, -36); g.moveTo(38, -72); g.bezierCurveTo(66, -68, 52, -42, 80, -36); g.stroke();
  }

  function paintGrandBaseSky(g, random) {
    var p = PALETTES.cloudOcean;
    paintGrandHalo(g, 0, -150, 100, 31, p.accent, 0.20);
    paintGrandBaseFoundation(g, "cloudOcean", random);
    // 两侧舰桥翼塔
    [-1, 1].forEach(function (side) {
      var sx = side * 88;
      polyGradient(g, [[sx - 18, -22], [sx - 15, -122], [sx - 6, -150], [sx + 7, -150], [sx + 16, -122], [sx + 19, -22], [sx + 8, -12], [sx - 8, -12]], "#7faeba", "#274653", "#d7f0f3", 1.8);
      // 翼帆
      polyGradient(g, [[sx + side * 10, -82], [sx + side * 40, -122], [sx + side * 48, -98], [sx + side * 37, -62], [sx + side * 12, -52]], "#8ebcc6", "#315362", "#e3f5f5", 1.6);
      g.strokeStyle = "rgba(236,205,138,0.72)"; g.lineWidth = 1.8;
      g.beginPath(); g.moveTo(sx + side * 14, -79); g.lineTo(sx + side * 42, -108); g.stroke();
      g.fillStyle = "rgba(255,224,147,0.86)"; g.beginPath(); g.arc(sx + side * 30, -88, 3.2, 0, Math.PI * 2); g.fill();
      // 舷窗
      for (var win = 0; win < 3; win += 1) {
        g.fillStyle = "rgba(5,22,30,0.88)"; g.beginPath(); g.arc(sx, -42 - win * 18, 5, 0, Math.PI * 2); g.fill();
        g.fillStyle = "rgba(255,224,148,0.86)"; g.beginPath(); g.arc(sx, -42 - win * 18, 2.5, 0, Math.PI * 2); g.fill();
      }
      paintGrandBanner(g, sx - 5, -118, -28, 14, "rgba(44,96,112,0.86)", "rgba(255,223,142,0.62)");
    });
    // 中央舰桥 / 穹顶
    polyGradient(g, [[-62, -28], [-55, -92], [-34, -122], [34, -122], [55, -92], [62, -28], [36, -14], [-36, -14]], "#6d9ca9", "#203e4b", "#d3eef2", 2);
    // 穹顶
    var dome = g.createLinearGradient(-38, -154, 38, -100);
    dome.addColorStop(0, "#f1d8a1"); dome.addColorStop(0.34, "#b69359"); dome.addColorStop(0.72, "#735a35"); dome.addColorStop(1, "#3d3020");
    g.fillStyle = dome; g.strokeStyle = "#f5e1b4"; g.lineWidth = 2;
    g.beginPath(); g.arc(0, -116, 39, Math.PI, 0); g.lineTo(39, -114); g.lineTo(-39, -114); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = "rgba(69,51,27,0.58)"; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(0, -155); g.lineTo(0, -114); g.moveTo(-25, -139); g.quadraticCurveTo(0, -126, 25, -139); g.stroke();
    g.fillStyle = "rgba(255,232,167,0.96)"; g.shadowColor = p.accent; g.shadowBlur = 16;
    g.beginPath(); g.arc(0, -126, 6.5, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    // 桅杆与双旗
    g.strokeStyle = "#c4a66d"; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -155); g.lineTo(0, -221); g.stroke();
    g.fillStyle = "rgba(246,222,160,0.94)";
    g.beginPath(); g.moveTo(2, -216); g.quadraticCurveTo(27, -213, 45, -203); g.lineTo(42, -190); g.quadraticCurveTo(24, -198, 2, -197); g.closePath(); g.fill();
    g.fillStyle = "rgba(108,212,235,0.62)"; g.beginPath(); g.moveTo(2, -216); g.lineTo(19, -212); g.lineTo(18, -196); g.lineTo(2, -197); g.closePath(); g.fill();
    g.fillStyle = "rgba(255,232,166,0.86)"; g.beginPath(); g.arc(0, -222, 3.4, 0, Math.PI * 2); g.fill();
    // 舰桥正面窗列与黄铜镶边
    for (var bridgeWin = -2; bridgeWin <= 2; bridgeWin += 1) {
      g.fillStyle = "rgba(4,20,27,0.9)"; roundedRectPath(g, bridgeWin * 14 - 5, -88, 10, 15, 3); g.fill();
      g.fillStyle = "rgba(255,224,147,0.74)"; g.fillRect(bridgeWin * 14 - 2.5, -85, 5, 8);
    }
    g.strokeStyle = "rgba(244,215,150,0.62)"; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(-55, -64); g.lineTo(55, -64); g.stroke();
    g.fillStyle = "rgba(255,229,165,0.8)";
    g.beginPath(); g.arc(-48, -64, 2.6, 0, Math.PI * 2); g.arc(48, -64, 2.6, 0, Math.PI * 2); g.fill();
    // 缆绳、云气、盐渍
    g.strokeStyle = "rgba(42,34,23,0.84)"; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(-38, -116); g.bezierCurveTo(-68, -108, -78, -84, -100, -70); g.moveTo(38, -116); g.bezierCurveTo(68, -108, 78, -84, 100, -70); g.stroke();
    g.fillStyle = "rgba(231,247,250,0.24)"; g.beginPath(); g.ellipse(-56, 42, 38, 8, 0, 0, Math.PI * 2); g.ellipse(54, 38, 34, 7, 0, 0, Math.PI * 2); g.fill();
    for (var salt = 0; salt < 8; salt += 1) {
      g.fillStyle = "rgba(236,247,248," + (0.10 + salt * 0.012).toFixed(3) + ")";
      g.beginPath(); g.ellipse(-40 + salt * 11, -50 + (salt % 3) * 11, 7, 2.4, 0.2, 0, Math.PI * 2); g.fill();
    }
  }

  function paintGrandBaseFrost(g, random) {
    var p = PALETTES.frostOutpost;
    paintGrandHalo(g, 0, -152, 98, 31, p.accent, 0.19);
    paintGrandBaseFoundation(g, "frostOutpost", random);
    // 两侧暖炉塔
    [-1, 1].forEach(function (side) {
      var sx = side * 84;
      polyGradient(g, [[sx - 18, -22], [sx - 14, -126], [sx - 6, -150], [sx + 7, -150], [sx + 16, -126], [sx + 19, -22], [sx + 8, -12], [sx - 8, -12]], "#779ba7", "#223b48", "#d9f2f8", 1.8);
      g.fillStyle = "#3d4f56"; g.strokeStyle = "rgba(232,188,132,0.56)"; g.lineWidth = 1.5;
      g.fillRect(sx - 6, -194, 12, 48); g.strokeRect(sx - 6, -194, 12, 48);
      g.fillStyle = "rgba(255,161,102,0.9)"; g.shadowColor = "#ff9b62"; g.shadowBlur = 14;
      g.beginPath(); g.ellipse(sx, -188, 7, 3, 0, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
      g.fillStyle = "rgba(237,249,252,0.68)"; g.beginPath(); g.ellipse(sx, -194, 12, 4.2, 0, 0, Math.PI * 2); g.fill();
      // 炉门
      g.fillStyle = "rgba(255,153,87,0.86)"; g.shadowColor = "#ff9b62"; g.shadowBlur = 12;
      roundedRectPath(g, sx - 8, -104, 16, 18, 3); g.fill(); g.shadowBlur = 0;
      g.strokeStyle = "rgba(40,28,22,0.9)"; g.lineWidth = 1.6; g.beginPath(); g.moveTo(sx, -104); g.lineTo(sx, -86); g.stroke();
      paintGrandBanner(g, sx - 6, -72, -24, 14, "rgba(46,79,92,0.86)", "rgba(206,241,250,0.62)");
    });
    // 中央冰雪主堡
    polyGradient(g, [[-56, -28], [-50, -128], [-35, -158], [-17, -172], [17, -172], [35, -158], [50, -128], [56, -28], [35, -15], [-35, -15]], "#7da3b0", "#213b49", "#dbf3f8", 2);
    // 主堡装甲缝 / 冰裂纹
    g.strokeStyle = "rgba(5,19,28,0.62)"; g.lineWidth = 1.7;
    g.beginPath(); g.moveTo(-42, -64); g.lineTo(42, -64); g.moveTo(-34, -124); g.lineTo(34, -124); g.moveTo(0, -172); g.lineTo(0, -28); g.stroke();
    g.strokeStyle = "rgba(225,249,253,0.34)"; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(-34, -142); g.lineTo(-17, -116); g.lineTo(-26, -92); g.lineTo(-9, -66); g.moveTo(30, -140); g.lineTo(18, -118); g.lineTo(27, -94); g.stroke();
    // 中央冰晶反应堆
    g.fillStyle = "rgba(6,20,29,0.92)"; roundedRectPath(g, -25, -160, 50, 112, 12); g.fill();
    g.strokeStyle = "rgba(189,235,246,0.68)"; g.lineWidth = 2.2; g.stroke();
    var crystal = g.createLinearGradient(-22, -120, 23, -120);
    crystal.addColorStop(0, "rgba(245,254,255,0.96)"); crystal.addColorStop(0.4, "rgba(154,229,251,0.92)"); crystal.addColorStop(1, "rgba(40,124,171,0.94)");
    g.fillStyle = crystal; g.strokeStyle = "rgba(244,254,255,0.74)"; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(-21, -52); g.lineTo(-17, -110); g.lineTo(0, -158); g.lineTo(18, -109); g.lineTo(22, -52); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = "rgba(255,255,255,0.46)"; g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(-4, -146); g.lineTo(-7, -60); g.moveTo(0, -158); g.lineTo(4, -54); g.moveTo(0, -120); g.lineTo(17, -98); g.stroke();
    g.fillStyle = "rgba(234,253,255,0.9)"; g.shadowColor = p.accent; g.shadowBlur = 18;
    g.beginPath(); g.arc(0, -128, 5.5, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    // 顶部冰晶簇
    [[-18, -172, 17], [0, -190, 23], [19, -172, 16]].forEach(function (spike) {
      var x = spike[0], tip = spike[1], w = spike[2];
      g.fillStyle = "rgba(203,242,253,0.8)"; g.strokeStyle = "rgba(248,255,255,0.72)"; g.lineWidth = 1.3;
      g.beginPath(); g.moveTo(x - w * 0.5, tip + 22); g.lineTo(x, tip); g.lineTo(x + w * 0.5, tip + 22); g.closePath(); g.fill(); g.stroke();
    });
    // 雪帽 / 冰棱 / 雪堆
    g.fillStyle = "rgba(238,251,254,0.72)";
    g.beginPath(); g.moveTo(-50, -128); g.lineTo(-35, -158); g.lineTo(-17, -172); g.lineTo(17, -172); g.lineTo(35, -158); g.lineTo(50, -128); g.lineTo(39, -132); g.lineTo(26, -146); g.lineTo(11, -151); g.lineTo(0, -145); g.lineTo(-12, -154); g.lineTo(-25, -146); g.lineTo(-39, -131); g.closePath(); g.fill();
    for (var icicle = 0; icicle < 9; icicle += 1) {
      var ix = -42 + icicle * 10.5;
      g.fillStyle = "rgba(228,249,253,0.62)";
      g.beginPath(); g.moveTo(ix - 2.6, -124); g.lineTo(ix + 2.6, -124); g.lineTo(ix, -106 - (icicle % 3) * 4); g.closePath(); g.fill();
    }
    g.fillStyle = "rgba(233,249,252,0.38)";
    g.beginPath(); g.ellipse(-62, 32, 36, 8, 0, 0, Math.PI * 2); g.ellipse(60, 30, 32, 7, 0, 0, Math.PI * 2); g.fill();
    for (var frost = 0; frost < 12; frost += 1) {
      g.fillStyle = "rgba(242,253,255," + (0.10 + frost * 0.012).toFixed(3) + ")";
      g.beginPath(); g.ellipse(-42 + frost * 8, -64 + (frost % 4) * 12, 6, 2.2, 0.2, 0, Math.PI * 2); g.fill();
    }
  }

  function paintGrandBaseRuinsDestroyed(g, env, random) {
    var p = PALETTES[env] || PALETTES.futureTech;
    // 大面积塌陷地基
    polyGradient(g, [[-108, 8], [-86, -16], [-46, -28], [44, -29], [86, -15], [112, 10], [88, 34], [40, 46], [-42, 43], [-88, 30]], "#2f3232", "#101516", "#57534c", 2.4);
    polyGradient(g, [[-88, 20], [-42, 28], [40, 30], [88, 22], [88, 36], [40, 44], [-42, 42], [-88, 34]], "#25292a", "#0c1012", "#464340", 1.6);
    // 断成几截的主塔与侧塔
    var pieces = [
      [[-86, -8], [-78, -78], [-64, -96], [-55, -68], [-52, -4], [-68, 12]],
      [[-44, -16], [-39, -116], [-25, -138], [-13, -112], [-11, -36], [-23, -6]],
      [[-8, -18], [-3, -160], [13, -176], [24, -132], [29, -52], [13, -8]],
      [[27, -12], [34, -92], [50, -112], [61, -76], [66, -4], [47, 15]],
      [[64, -8], [76, -66], [90, -54], [100, -6], [85, 17], [68, 15]]
    ];
    pieces.forEach(function (piece, index) {
      polyGradient(g, piece, rgba(mix(p.mid, p.light, index === 2 ? 0.36 : 0.2), 1), rgba(p.seam, 1), "rgba(5,7,7,0.84)", 1.8);
      g.strokeStyle = "rgba(3,6,7,0.82)"; g.lineWidth = 2.4;
      g.beginPath(); g.moveTo(piece[1][0] + 4, piece[1][1] + 8); g.lineTo(piece[2][0], piece[2][1] + 22); g.lineTo(piece[3][0] - 2, piece[3][1] + 38); g.stroke();
    });
    // 折断的桅杆 / 塔尖
    g.strokeStyle = "rgba(121,86,55,0.72)"; g.lineWidth = 3;
    g.beginPath(); g.moveTo(8, -172); g.lineTo(28, -204); g.lineTo(45, -196); g.moveTo(-30, -130); g.lineTo(-48, -164); g.stroke();
    // 断裂电缆 / 钢筋
    g.strokeStyle = "rgba(4,8,9,0.92)"; g.lineWidth = 3.2;
    g.beginPath(); g.moveTo(-34, -10); g.bezierCurveTo(-56, 8, -16, 30, -4, 16); g.moveTo(34, -14); g.bezierCurveTo(61, 2, 43, 28, 64, 39); g.moveTo(8, -46); g.bezierCurveTo(22, -28, -8, -20, 6, -4); g.stroke();
    // 余烬与烟熏
    [[-34, 12, 5], [-5, 2, 6], [27, 8, 5], [55, 15, 4], [8, 26, 5]].forEach(function (ember, index) {
      g.fillStyle = "rgba(255,119,56," + (0.44 + index * 0.07).toFixed(3) + ")";
      g.beginPath(); g.arc(ember[0], ember[1], ember[2], 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(255,198,112,0.62)"; g.beginPath(); g.arc(ember[0] - 1.2, ember[1] - 1.2, ember[2] * 0.42, 0, Math.PI * 2); g.fill();
    });
    for (var soot = 0; soot < 14; soot += 1) {
      var sx = -88 + random() * 176;
      var sy = -112 + random() * 126;
      var gradient = g.createRadialGradient(sx, sy, 1, sx, sy, 26);
      gradient.addColorStop(0, "rgba(5,6,6,0.36)"); gradient.addColorStop(1, "rgba(5,6,6,0)");
      g.fillStyle = gradient; g.fillRect(sx - 28, sy - 28, 56, 56);
    }
    // 散落碎块
    for (var rubble = 0; rubble < 14; rubble += 1) {
      var rx = -100 + random() * 200;
      var ry = 20 + random() * 28;
      var rr = 4 + random() * 9;
      g.fillStyle = rgba(mix(p.mid, p.light, 0.24), 0.82); g.strokeStyle = "rgba(4,7,8,0.72)"; g.lineWidth = 1;
      g.beginPath(); g.moveTo(rx - rr, ry + rr * 0.3); g.lineTo(rx - rr * 0.4, ry - rr * 0.6); g.lineTo(rx + rr * 0.5, ry - rr * 0.4); g.lineTo(rx + rr, ry + rr * 0.4); g.lineTo(rx + rr * 0.2, ry + rr * 0.7); g.closePath(); g.fill(); g.stroke();
    }
  }

  // ---------------------------------------------------------------- 基地建筑模块（由许多元素堆砌）
  // 基地不再是一张孤立的建筑贴图：中央主堡 + 双翼哨塔 + 城墙 + 正门 + 兵营 + 反应堆 + 护盾塔
  // 各自是独立小图，按 y 深度与坦克混排；模块围绕 base 锚点组成一座大要塞。

  var MODULE_PAD = 8;
  var MODULE_SS = 2;
  var BASE_MODULE_ART = {
    tower: { width: 76, height: 150 },
    wall: { width: 92, height: 72 },
    curtain: { width: 160, height: 90 },
    sideWall: { width: 64, height: 118 },
    gate: { width: 104, height: 116 },
    barracks: { width: 116, height: 94 },
    generator: { width: 76, height: 128 },
    pylon: { width: 60, height: 132 }
  };

  function paintBaseModuleTower(g, env, variant, random) {
    var p = PALETTES[env] || PALETTES.futureTech;
    // 基座
    polyGradient(g, [[-34, 0], [-28, -10], [-18, -16], [18, -16], [28, -10], [34, 0], [18, 5], [-18, 5]], rgba(mix(p.mid, p.light, 0.42), 1), rgba(mix(p.dark, p.seam, 0.25), 1), rgba(p.hi, 0.42), 1.7);
    // 塔身
    polyGradient(g, [[-24, -12], [-21, -108], [21, -108], [24, -12], [14, -6], [-14, -6]], rgba(mix(p.mid, p.light, 0.3), 1), rgba(mix(p.dark, p.seam, 0.1), 1), rgba(p.hi, 0.48), 1.8);
    g.strokeStyle = "rgba(3,8,10,0.6)"; g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(-17, -42); g.lineTo(17, -42); g.moveTo(-15, -82); g.lineTo(15, -82); g.moveTo(0, -106); g.lineTo(0, -16); g.stroke();
    g.strokeStyle = rgba(p.hi, 0.2); g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(-18, -20); g.lineTo(-16, -104); g.stroke();
    // 发光箭窗
    g.fillStyle = "rgba(4,12,15,0.86)"; roundedRectPath(g, -6, -78, 12, 23, 4); g.fill();
    g.fillStyle = rgba(p.accent, 0.78); g.shadowColor = rgba(p.accent, 1); g.shadowBlur = 10;
    g.fillRect(-2.5, -74, 5, 15); g.shadowBlur = 0;
    g.fillStyle = rgba(p.accent, 0.38); g.fillRect(-3, -69, 6, 2);
    // 塔顶 / 环境屋顶
    if (env === "futureTech") {
      polyGradient(g, [[-25, -108], [-18, -123], [18, -123], [25, -108]], "#52808a", "#19343e", rgba(p.hi, 0.5), 1.6);
      g.strokeStyle = "#9bcbd0"; g.lineWidth = 2.2; g.beginPath(); g.moveTo(0, -122); g.lineTo(-1, -148); g.stroke();
      g.fillStyle = rgba(p.accent, 0.95); g.shadowColor = rgba(p.accent, 1); g.shadowBlur = 12;
      g.beginPath(); g.arc(-1, -150, 3.4, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    } else if (env === "ancientRuins") {
      polyGradient(g, [[-26, -106], [-22, -120], [22, -120], [26, -106], [15, -100], [-15, -100]], "#c8a875", "#6a5034", "rgba(250,219,159,0.52)", 1.6);
      g.fillStyle = "rgba(255,211,118,0.9)"; g.shadowColor = p.accent; g.shadowBlur = 12;
      g.beginPath(); g.arc(0, -113, 5.5, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
      g.strokeStyle = "rgba(255,211,118,0.58)"; g.lineWidth = 1.2;
      for (var ray = 0; ray < 8; ray += 1) { var a = ray * Math.PI / 4; g.beginPath(); g.moveTo(Math.cos(a) * 8, -113 + Math.sin(a) * 8); g.lineTo(Math.cos(a) * 13, -113 + Math.sin(a) * 13); g.stroke(); }
      g.strokeStyle = "rgba(85,105,58,0.7)"; g.lineWidth = 2; g.beginPath(); g.moveTo(17, -14); g.bezierCurveTo(10, -34, 21, -52, 13, -72); g.stroke();
    } else if (env === "darkTunnel") {
      polyGradient(g, [[-26, -108], [-20, -122], [20, -122], [26, -108]], "#465b5d", "#132225", rgba(p.hi, 0.42), 1.5);
      g.fillStyle = "#263b3e"; g.strokeStyle = "#9db8b0"; g.lineWidth = 1.6;
      g.beginPath(); g.arc(0, -122, 15, 0, Math.PI * 2); g.fill(); g.stroke();
      for (var tooth = 0; tooth < 8; tooth += 1) { var ta = tooth * Math.PI / 4; g.beginPath(); g.moveTo(Math.cos(ta) * 15, -122 + Math.sin(ta) * 15); g.lineTo(Math.cos(ta) * 20, -122 + Math.sin(ta) * 20); g.stroke(); }
      g.fillStyle = rgba(p.accent, 0.78); g.beginPath(); g.arc(0, -122, 4.2, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(82,123,76,0.5)"; g.beginPath(); g.ellipse(-14, -12, 12, 4, 0, 0, Math.PI * 2); g.fill();
    } else if (env === "forbiddenLab") {
      polyGradient(g, [[-25, -108], [-19, -124], [19, -124], [25, -108]], "#526348", "#18251a", rgba(p.hi, 0.46), 1.5);
      g.save(); g.beginPath(); g.rect(-21, -121, 42, 9); g.clip();
      g.fillStyle = "rgba(204,170,81,0.2)"; g.fillRect(-21, -121, 42, 9);
      g.strokeStyle = "rgba(232,195,96,0.62)"; g.lineWidth = 3.6;
      for (var stripe = -34; stripe < 42; stripe += 11) { g.beginPath(); g.moveTo(stripe, -112); g.lineTo(stripe + 9, -121); g.stroke(); }
      g.restore();
      g.fillStyle = rgba(p.accent2, 0.72); g.shadowColor = p.accent2; g.shadowBlur = 9; g.fillRect(-8, -125, 16, 3); g.shadowBlur = 0;
    } else if (env === "cloudOcean") {
      polyGradient(g, [[-26, -106], [-23, -123], [0, -139], [23, -123], [26, -106], [15, -100], [-15, -100]], "#d9bc83", "#705633", "#f6e4b5", 1.6);
      g.strokeStyle = "rgba(65,48,26,0.55)"; g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, -137); g.lineTo(0, -103); g.stroke();
      g.strokeStyle = "#c4a66d"; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -137); g.lineTo(0, -150); g.stroke();
      g.fillStyle = "rgba(246,222,160,0.92)"; g.beginPath(); g.moveTo(1, -148); g.lineTo(18, -144); g.lineTo(14, -136); g.lineTo(1, -138); g.closePath(); g.fill();
      g.fillStyle = "rgba(255,231,164,0.9)"; g.shadowColor = p.accent; g.shadowBlur = 9; g.beginPath(); g.arc(0, -115, 4.2, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    } else if (env === "frostOutpost") {
      polyGradient(g, [[-25, -108], [-19, -123], [19, -123], [25, -108]], "#7fa4af", "#243f4c", rgba(p.hi, 0.52), 1.5);
      g.fillStyle = "rgba(237,250,253,0.72)"; g.beginPath(); g.moveTo(-26, -112); g.lineTo(-19, -124); g.lineTo(0, -129); g.lineTo(19, -124); g.lineTo(26, -112); g.lineTo(15, -115); g.lineTo(0, -120); g.lineTo(-15, -115); g.closePath(); g.fill();
      g.fillStyle = "rgba(225,248,252,0.6)";
      for (var icicle = 0; icicle < 4; icicle += 1) { var ix = -15 + icicle * 10; g.beginPath(); g.moveTo(ix - 2, -106); g.lineTo(ix + 2, -106); g.lineTo(ix, -92 - icicle * 2); g.closePath(); g.fill(); }
      g.fillStyle = rgba(p.accent, 0.8); g.shadowColor = p.accent; g.shadowBlur = 10; g.beginPath(); g.arc(0, -80, 3.4, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    }
    // 砖缝 / 旧化 / 铆钉
    rivetLine(g, -17, -32, 17, -32, 4, 1.7);
    for (var streak = 0; streak < 5; streak += 1) { g.fillStyle = "rgba(3,10,13," + (0.1 + random() * 0.12).toFixed(3) + ")"; g.fillRect(-14 + random() * 28, -96 + random() * 65, 1 + random() * 1.8, 6 + random() * 14); }
    if (variant % 2 === 1) paintGrandBanner(g, 18, -98, -34, 12, "rgba(46,67,73,0.86)", rgba(p.accent, 0.58));
  }

  function paintBaseModuleWall(g, env, variant, random) {
    var p = PALETTES[env] || PALETTES.futureTech;
    // 墙基
    polyGradient(g, [[-45, 0], [-39, -8], [39, -8], [45, 0], [35, 4], [-35, 4]], rgba(p.dark, 1), rgba(p.seam, 1), rgba(p.hi, 0.36), 1.5);
    // 墙身
    polyGradient(g, [[-41, -5], [-38, -43], [38, -43], [41, -5]], rgba(mix(p.mid, p.light, 0.36), 1), rgba(mix(p.dark, p.seam, 0.2), 1), rgba(p.hi, 0.46), 1.7);
    // 墙顶
    polyGradient(g, [[-42, -43], [-36, -51], [36, -51], [42, -43]], rgba(mix(p.mid, p.light, 0.55), 1), rgba(p.dark, 1), rgba(p.hi, 0.4), 1.4);
    // 垛口
    [-38, -18, 2, 22].forEach(function (cx) {
      g.fillStyle = rgba(mix(p.mid, p.light, 0.46), 1); g.strokeStyle = rgba(p.hi, 0.36); g.lineWidth = 1;
      g.fillRect(cx, -57, 12, 14); g.strokeRect(cx, -57, 12, 14);
      g.fillStyle = "rgba(3,8,10,0.34)"; g.fillRect(cx, -57, 12, 2);
    });
    // 墙缝 / 金属带
    g.strokeStyle = "rgba(3,8,10,0.56)"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-36, -28); g.lineTo(36, -28); g.moveTo(-20, -41); g.lineTo(-20, -7); g.moveTo(14, -41); g.lineTo(14, -7); g.stroke();
    g.fillStyle = rgba(p.accent, 0.32); g.fillRect(-30, -24, 22, 2.2); g.fillRect(19, -24, 14, 2.2);
    // 中央徽记
    g.strokeStyle = rgba(p.hi, 0.42); g.lineWidth = 1.7;
    g.beginPath(); g.arc(0, -21, 8, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(-5, -21); g.lineTo(5, -21); g.moveTo(0, -26); g.lineTo(0, -16); g.stroke();
    // 环境细节
    if (env === "futureTech") {
      g.strokeStyle = rgba(p.accent, 0.5); g.lineWidth = 1.2; g.beginPath(); g.moveTo(-31, -11); g.lineTo(-19, -11); g.lineTo(-13, -16); g.lineTo(12, -16); g.stroke();
    } else if (env === "ancientRuins") {
      g.fillStyle = "rgba(91,112,62,0.5)"; g.beginPath(); g.ellipse(-26, -4, 15, 4, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(40,28,17,0.65)"; g.lineWidth = 1.1; g.beginPath(); g.moveTo(25, -43); g.lineTo(19, -32); g.lineTo(27, -22); g.stroke();
    } else if (env === "darkTunnel") {
      g.fillStyle = "rgba(79,122,76,0.5)"; g.beginPath(); g.ellipse(27, -5, 14, 4, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(255,193,95,0.82)"; g.shadowColor = "#ffb44f"; g.shadowBlur = 8; g.beginPath(); g.arc(-29, -29, 2.8, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    } else if (env === "forbiddenLab") {
      g.save(); g.beginPath(); g.rect(-38, -18, 76, 12); g.clip();
      g.fillStyle = "rgba(204,170,81,0.18)"; g.fillRect(-38, -18, 76, 12);
      g.strokeStyle = "rgba(231,194,96,0.55)"; g.lineWidth = 3.6;
      for (var stripe = -52; stripe < 48; stripe += 12) { g.beginPath(); g.moveTo(stripe, -6); g.lineTo(stripe + 10, -18); g.stroke(); }
      g.restore();
    } else if (env === "cloudOcean") {
      g.strokeStyle = "rgba(244,216,151,0.56)"; g.lineWidth = 2; g.beginPath(); g.moveTo(-39, -44); g.lineTo(39, -44); g.stroke();
      g.fillStyle = "rgba(255,226,151,0.72)"; g.beginPath(); g.arc(-31, -44, 2.2, 0, Math.PI * 2); g.arc(31, -44, 2.2, 0, Math.PI * 2); g.fill();
    } else if (env === "frostOutpost") {
      g.fillStyle = "rgba(238,251,254,0.66)"; g.beginPath(); g.moveTo(-38, -44); g.lineTo(-34, -54); g.lineTo(34, -54); g.lineTo(38, -44); g.lineTo(20, -47); g.lineTo(0, -49); g.lineTo(-20, -47); g.closePath(); g.fill();
    }
    if (variant % 2 === 1) { g.fillStyle = rgba(p.accent, 0.3); g.fillRect(-36, -7, 18, 2); }
    rivetLine(g, -34, -34, 34, -34, 5, 1.7);
    for (var nick = 0; nick < 5; nick += 1) { g.fillStyle = "rgba(2,7,9," + (0.14 + random() * 0.14).toFixed(3) + ")"; g.fillRect(-32 + random() * 64, -39 + random() * 27, 2 + random() * 4, 1 + random() * 2); }
  }

  // 连续城墙（横向）：宽 160，用于围出真正的矩形要塞外墙。
  function paintBaseModuleCurtain(g, env, variant, random) {
    var p = PALETTES[env] || PALETTES.futureTech;
    // 墙基
    polyGradient(g, [[-82, 0], [-75, -7], [75, -7], [82, 0], [68, 5], [-68, 5]], rgba(p.dark, 1), rgba(p.seam, 1), rgba(p.hi, 0.34), 1.5);
    // 墙身
    polyGradient(g, [[-78, -4], [-76, -58], [76, -58], [78, -4], [64, 2], [-64, 2]], rgba(mix(p.mid, p.light, 0.34), 1), rgba(mix(p.dark, p.seam, 0.18), 1), rgba(p.hi, 0.48), 1.9);
    // 墙顶步道
    polyGradient(g, [[-80, -58], [-74, -70], [74, -70], [80, -58], [70, -52], [-70, -52]], rgba(mix(p.mid, p.light, 0.56), 1), rgba(p.dark, 1), rgba(p.hi, 0.42), 1.5);
    // 垛口（五组，顶到 -88）
    [-80, -48, -16, 16, 48].forEach(function (cx) {
      g.fillStyle = rgba(mix(p.mid, p.light, 0.48), 1); g.strokeStyle = rgba(p.hi, 0.38); g.lineWidth = 1.1;
      g.fillRect(cx, -88, 24, 19); g.strokeRect(cx, -88, 24, 19);
      g.fillStyle = "rgba(3,8,10,0.36)"; g.fillRect(cx, -88, 24, 2.4);
      g.fillStyle = rgba(p.hi, 0.2); g.fillRect(cx + 2, -86, 20, 1.4);
    });
    // 墙面分缝 / 金属压条
    g.strokeStyle = "rgba(3,8,10,0.56)"; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(-74, -28); g.lineTo(74, -28); g.stroke();
    for (var col = -2; col <= 2; col += 1) { g.beginPath(); g.moveTo(col * 28, -56); g.lineTo(col * 31, -5); g.stroke(); }
    g.fillStyle = rgba(p.accent, 0.3); g.fillRect(-62, -23, 36, 2.4); g.fillRect(26, -23, 34, 2.4);
    // 中央徽记
    g.fillStyle = "rgba(4,11,14,0.72)"; g.beginPath(); g.arc(0, -38, 12, 0, Math.PI * 2); g.fill();
    g.strokeStyle = rgba(p.hi, 0.6); g.lineWidth = 1.8; g.stroke();
    g.beginPath(); g.moveTo(-6, -38); g.lineTo(6, -38); g.moveTo(0, -44); g.lineTo(0, -32); g.stroke();
    // 环境细节
    if (env === "futureTech") {
      g.strokeStyle = rgba(p.accent, 0.46); g.lineWidth = 1.3; g.beginPath(); g.moveTo(-64, -13); g.lineTo(-40, -13); g.lineTo(-32, -18); g.lineTo(28, -18); g.lineTo(36, -13); g.lineTo(58, -13); g.stroke();
      g.fillStyle = rgba(p.accent, 0.46); g.beginPath(); g.arc(-40, -13, 2, 0, Math.PI * 2); g.arc(36, -13, 2, 0, Math.PI * 2); g.fill();
    } else if (env === "ancientRuins") {
      g.fillStyle = "rgba(92,113,63,0.5)"; g.beginPath(); g.ellipse(-56, -4, 19, 4.5, 0, 0, Math.PI * 2); g.ellipse(55, -5, 15, 4, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(41,29,17,0.66)"; g.lineWidth = 1.2; g.beginPath(); g.moveTo(51, -58); g.lineTo(43, -45); g.lineTo(51, -34); g.stroke();
    } else if (env === "darkTunnel") {
      g.fillStyle = "rgba(80,124,78,0.5)"; g.beginPath(); g.ellipse(-53, -4, 18, 4.5, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(255,193,96,0.88)"; g.shadowColor = "#ffb44f"; g.shadowBlur = 9;
      g.beginPath(); g.arc(-60, -46, 3.2, 0, Math.PI * 2); g.arc(60, -46, 3.2, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    } else if (env === "forbiddenLab") {
      g.save(); g.beginPath(); g.rect(-72, -17, 144, 11); g.clip();
      g.fillStyle = "rgba(205,172,84,0.18)"; g.fillRect(-72, -17, 144, 11);
      g.strokeStyle = "rgba(232,195,97,0.56)"; g.lineWidth = 3.4;
      for (var st = -82; st < 82; st += 13) { g.beginPath(); g.moveTo(st, -6); g.lineTo(st + 10, -17); g.stroke(); }
      g.restore();
    } else if (env === "cloudOcean") {
      g.strokeStyle = "rgba(246,218,154,0.66)"; g.lineWidth = 2.2; g.beginPath(); g.moveTo(-77, -58); g.lineTo(77, -58); g.stroke();
      g.fillStyle = "rgba(255,229,158,0.78)";
      g.beginPath(); g.arc(-66, -58, 2.2, 0, Math.PI * 2); g.arc(-34, -58, 2.2, 0, Math.PI * 2); g.arc(34, -58, 2.2, 0, Math.PI * 2); g.arc(66, -58, 2.2, 0, Math.PI * 2); g.fill();
    } else if (env === "frostOutpost") {
      g.fillStyle = "rgba(237,251,254,0.68)"; g.beginPath(); g.moveTo(-78, -58); g.lineTo(-74, -72); g.lineTo(-24, -74); g.lineTo(0, -70); g.lineTo(24, -74); g.lineTo(74, -72); g.lineTo(78, -58); g.lineTo(48, -62); g.lineTo(0, -64); g.lineTo(-48, -62); g.closePath(); g.fill();
      for (var ic = 0; ic < 5; ic += 1) { var ix = -56 + ic * 28; g.fillStyle = "rgba(227,249,253,0.56)"; g.beginPath(); g.moveTo(ix - 2.2, -58); g.lineTo(ix + 2.2, -58); g.lineTo(ix, -46 - (ic % 2) * 3); g.closePath(); g.fill(); }
    }
    rivetLine(g, -66, -10, 66, -10, 8, 1.8);
    for (var nick = 0; nick < 8; nick += 1) { g.fillStyle = "rgba(2,7,9," + (0.12 + random() * 0.13).toFixed(3) + ")"; g.fillRect(-68 + random() * 136, -54 + random() * 42, 2 + random() * 5, 1 + random() * 2.5); }
  }

  // 侧向城墙：沿 y 轴方向连续排布，形成矩形要塞的左右墙。
  function paintBaseModuleSideWall(g, env, variant, random) {
    var p = PALETTES[env] || PALETTES.futureTech;
    polyGradient(g, [[-32, 0], [-26, -7], [26, -7], [32, 0], [18, 5], [-18, 5]], rgba(p.dark, 1), rgba(p.seam, 1), rgba(p.hi, 0.34), 1.5);
    polyGradient(g, [[-28, -2], [-26, -96], [26, -96], [28, -2], [16, 3], [-16, 3]], rgba(mix(p.mid, p.light, 0.36), 1), rgba(mix(p.dark, p.seam, 0.18), 1), rgba(p.hi, 0.48), 1.8);
    polyGradient(g, [[-30, -96], [-24, -106], [24, -106], [30, -96], [20, -90], [-20, -90]], rgba(mix(p.mid, p.light, 0.54), 1), rgba(p.dark, 1), rgba(p.hi, 0.42), 1.4);
    // 侧面垛口
    [-26, -8, 10].forEach(function (cx) {
      g.fillStyle = rgba(mix(p.mid, p.light, 0.46), 1); g.strokeStyle = rgba(p.hi, 0.38); g.lineWidth = 1;
      g.fillRect(cx, -118, 14, 14); g.strokeRect(cx, -118, 14, 14);
      g.fillStyle = "rgba(3,8,10,0.34)"; g.fillRect(cx, -118, 14, 2);
    });
    g.strokeStyle = "rgba(3,8,10,0.56)"; g.lineWidth = 1.2;
    for (var row = 0; row < 4; row += 1) { g.beginPath(); g.moveTo(-25 + row, -24 - row * 22); g.lineTo(25 - row, -24 - row * 22); g.stroke(); }
    g.beginPath(); g.moveTo(0, -96); g.lineTo(0, -4); g.stroke();
    g.fillStyle = rgba(p.accent, 0.3); g.fillRect(-16, -55, 32, 2.4);
    g.strokeStyle = rgba(p.hi, 0.42); g.lineWidth = 1.4; g.beginPath(); g.arc(0, -38, 7, 0, Math.PI * 2); g.stroke();
    if (env === "futureTech") {
      g.strokeStyle = rgba(p.accent, 0.44); g.lineWidth = 1.2; g.beginPath(); g.moveTo(-20, -13); g.lineTo(-8, -13); g.lineTo(-2, -18); g.lineTo(12, -18); g.stroke();
    } else if (env === "ancientRuins") {
      g.fillStyle = "rgba(92,113,63,0.48)"; g.beginPath(); g.ellipse(-13, -3, 12, 3.8, 0, 0, Math.PI * 2); g.fill();
    } else if (env === "darkTunnel") {
      g.fillStyle = "rgba(80,124,78,0.5)"; g.beginPath(); g.ellipse(13, -3, 12, 3.8, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(255,193,96,0.86)"; g.shadowColor = "#ffb44f"; g.shadowBlur = 8; g.beginPath(); g.arc(0, -72, 2.8, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    } else if (env === "forbiddenLab") {
      g.save(); g.beginPath(); g.rect(-26, -18, 52, 10); g.clip();
      g.fillStyle = "rgba(205,172,84,0.18)"; g.fillRect(-26, -18, 52, 10);
      g.strokeStyle = "rgba(232,195,97,0.56)"; g.lineWidth = 3.2;
      for (var st = -34; st < 34; st += 10) { g.beginPath(); g.moveTo(st, -8); g.lineTo(st + 8, -18); g.stroke(); }
      g.restore();
    } else if (env === "cloudOcean") {
      g.strokeStyle = "rgba(246,218,154,0.66)"; g.lineWidth = 2; g.beginPath(); g.moveTo(-27, -96); g.lineTo(27, -96); g.stroke();
      g.fillStyle = "rgba(255,229,158,0.76)"; g.beginPath(); g.arc(-19, -96, 2.2, 0, Math.PI * 2); g.arc(19, -96, 2.2, 0, Math.PI * 2); g.fill();
    } else if (env === "frostOutpost") {
      g.fillStyle = "rgba(237,251,254,0.68)"; g.beginPath(); g.moveTo(-28, -96); g.lineTo(-24, -108); g.lineTo(0, -110); g.lineTo(24, -108); g.lineTo(28, -96); g.lineTo(14, -100); g.lineTo(0, -102); g.lineTo(-14, -100); g.closePath(); g.fill();
    }
    rivetLine(g, -20, -86, 20, -86, 3, 1.6);
    for (var nick = 0; nick < 5; nick += 1) { g.fillStyle = "rgba(2,7,9," + (0.12 + random() * 0.13).toFixed(3) + ")"; g.fillRect(-20 + random() * 40, -88 + random() * 68, 2 + random() * 3, 2 + random() * 4); }
  }

  function paintBaseModuleGate(g, env, variant, random) {
    var p = PALETTES[env] || PALETTES.futureTech;
    // 门道台阶
    for (var step = 2; step >= 0; step -= 1) {
      var half = 48 - step * 5;
      g.fillStyle = rgba(mix(p.dark, p.light, 0.34 + step * 0.08), 1); g.fillRect(-half, 2 - step * 4, half * 2, 4);
      g.fillStyle = rgba(p.hi, 0.25); g.fillRect(-half, 2 - step * 4, half * 2, 1);
    }
    // 左右门柱
    [-1, 1].forEach(function (side) {
      var sx = side * 35;
      polyGradient(g, [[sx - 16, -2], [sx - 13, -80], [sx - 5, -102], [sx + 7, -102], [sx + 15, -80], [sx + 17, -2], [sx + 7, 4], [sx - 7, 4]], rgba(mix(p.mid, p.light, 0.38), 1), rgba(mix(p.dark, p.seam, 0.15), 1), rgba(p.hi, 0.48), 1.8);
      g.strokeStyle = "rgba(3,8,10,0.56)"; g.lineWidth = 1.3;
      g.beginPath(); g.moveTo(sx - 12, -30); g.lineTo(sx + 13, -30); g.moveTo(sx - 10, -61); g.lineTo(sx + 11, -61); g.stroke();
      g.fillStyle = rgba(p.accent, 0.66); g.shadowColor = rgba(p.accent, 1); g.shadowBlur = 8;
      g.fillRect(sx - 2.5, -77, 5, 12); g.shadowBlur = 0;
      paintGrandBanner(g, sx + (side > 0 ? 7 : -19), -76, -22, 12, "rgba(47,66,71,0.86)", rgba(p.accent, 0.56));
    });
    // 门洞
    g.fillStyle = "rgba(2,7,9,0.94)"; roundedRectPath(g, -25, -77, 50, 73, 10); g.fill();
    g.strokeStyle = rgba(p.hi, 0.52); g.lineWidth = 2; g.stroke();
    // 门扇 / 能量闸
    var gateGlow = g.createLinearGradient(0, -73, 0, -8);
    gateGlow.addColorStop(0, rgba(p.accent, 0.08)); gateGlow.addColorStop(1, rgba(p.accent, 0.42));
    g.fillStyle = gateGlow; roundedRectPath(g, -21, -73, 42, 65, 8); g.fill();
    g.strokeStyle = rgba(p.accent, 0.62); g.lineWidth = 2;
    for (var bar = -15; bar <= 15; bar += 10) { g.beginPath(); g.moveTo(bar, -70); g.lineTo(bar, -11); g.stroke(); }
    g.strokeStyle = "rgba(255,242,208,0.38)"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-19, -47); g.lineTo(19, -47); g.stroke();
    // 门楣 / 徽记
    polyGradient(g, [[-46, -92], [-35, -110], [35, -110], [46, -92], [32, -84], [-32, -84]], rgba(mix(p.mid, p.light, 0.45), 1), rgba(mix(p.dark, p.seam, 0.15), 1), rgba(p.hi, 0.5), 1.8);
    g.fillStyle = "rgba(3,10,13,0.82)"; g.beginPath(); g.arc(0, -99, 10, 0, Math.PI * 2); g.fill();
    g.strokeStyle = rgba(p.accent, 0.8); g.lineWidth = 2; g.stroke();
    g.fillStyle = rgba(p.accent, 0.86); g.shadowColor = rgba(p.accent, 1); g.shadowBlur = 12;
    g.beginPath(); g.arc(0, -99, 3.6, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    // 环境材质
    if (env === "ancientRuins") {
      g.fillStyle = "rgba(92,113,63,0.55)"; g.beginPath(); g.ellipse(-34, 0, 15, 4, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(41,29,17,0.68)"; g.lineWidth = 1.3; g.beginPath(); g.moveTo(36, -90); g.lineTo(27, -77); g.lineTo(34, -64); g.stroke();
    } else if (env === "darkTunnel") {
      g.fillStyle = "rgba(82,124,78,0.5)"; g.beginPath(); g.ellipse(35, -4, 15, 4, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(255,192,96,0.9)"; g.shadowColor = "#ffb44f"; g.shadowBlur = 10; g.beginPath(); g.arc(-36, -92, 3.4, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    } else if (env === "frostOutpost") {
      g.fillStyle = "rgba(236,250,253,0.62)"; g.beginPath(); g.moveTo(-37, -106); g.lineTo(-33, -113); g.lineTo(33, -113); g.lineTo(37, -106); g.lineTo(16, -108); g.lineTo(0, -111); g.lineTo(-16, -108); g.closePath(); g.fill();
    } else if (env === "forbiddenLab") {
      g.save(); g.beginPath(); g.rect(-31, -85, 62, 10); g.clip();
      g.fillStyle = "rgba(205,172,84,0.2)"; g.fillRect(-31, -85, 62, 10);
      g.strokeStyle = "rgba(232,195,97,0.58)"; g.lineWidth = 3.2;
      for (var st = -42; st < 42; st += 11) { g.beginPath(); g.moveTo(st, -75); g.lineTo(st + 8, -85); g.stroke(); }
      g.restore();
    } else if (env === "cloudOcean") {
      g.fillStyle = "rgba(255,228,159,0.74)"; g.beginPath(); g.arc(-36, -87, 2.2, 0, Math.PI * 2); g.arc(36, -87, 2.2, 0, Math.PI * 2); g.fill();
    }
    for (var rivet = 0; rivet < 4; rivet += 1) { drawBolt(g, -42 + rivet * 28, -88, 1.8, "rgba(2,8,10,0.78)", rgba(p.hi, 0.32)); }
    for (var streak = 0; streak < 4; streak += 1) { g.fillStyle = "rgba(3,9,11," + (0.12 + random() * 0.1).toFixed(3) + ")"; g.fillRect(-38 + random() * 76, -82 + random() * 48, 1 + random() * 2, 6 + random() * 12); }
  }

  function paintBaseModuleBarracks(g, env, variant, random) {
    var p = PALETTES[env] || PALETTES.futureTech;
    polyGradient(g, [[-56, 0], [-50, -7], [50, -7], [56, 0], [44, 5], [-44, 5]], rgba(p.dark, 1), rgba(p.seam, 1), rgba(p.hi, 0.34), 1.5);
    // 兵营主体
    polyGradient(g, [[-48, -4], [-44, -48], [44, -48], [48, -4], [34, 2], [-34, 2]], rgba(mix(p.mid, p.light, 0.32), 1), rgba(mix(p.dark, p.seam, 0.15), 1), rgba(p.hi, 0.44), 1.7);
    // 屋顶
    polyGradient(g, [[-52, -48], [-38, -76], [38, -76], [52, -48], [36, -43], [-36, -43]], rgba(mix(p.mid, p.light, 0.54), 1), rgba(mix(p.dark, p.mid, 0.2), 1), rgba(p.hi, 0.42), 1.7);
    g.strokeStyle = "rgba(3,8,10,0.48)"; g.lineWidth = 1.2;
    for (var roofSeam = -2; roofSeam <= 2; roofSeam += 1) { g.beginPath(); g.moveTo(roofSeam * 18, -75); g.lineTo(roofSeam * 23, -45); g.stroke(); }
    // 大门 / 窗
    g.fillStyle = "rgba(3,9,12,0.9)"; roundedRectPath(g, -12, -37, 24, 32, 4); g.fill();
    g.strokeStyle = rgba(p.accent, 0.6); g.lineWidth = 1.6; g.stroke();
    g.fillStyle = rgba(p.accent, 0.6); g.fillRect(-8, -32, 16, 2);
    [-31, 31].forEach(function (wx) {
      g.fillStyle = "rgba(3,10,13,0.82)"; roundedRectPath(g, wx - 7, -35, 14, 14, 3); g.fill();
      g.fillStyle = rgba(p.accent, 0.7); g.fillRect(wx - 4, -32, 8, 7);
      g.strokeStyle = rgba(p.hi, 0.38); g.lineWidth = 1.2; g.strokeRect(wx - 7, -35, 14, 14);
    });
    // 屋顶徽记
    g.fillStyle = "rgba(4,11,14,0.72)"; g.beginPath(); g.arc(0, -60, 9, 0, Math.PI * 2); g.fill();
    g.strokeStyle = rgba(p.hi, 0.58); g.lineWidth = 1.6; g.stroke();
    g.beginPath(); g.moveTo(-5, -60); g.lineTo(5, -60); g.moveTo(0, -65); g.lineTo(0, -55); g.stroke();
    // 烟囱 / 通风口
    g.fillStyle = rgba(mix(p.dark, p.mid, 0.55), 1); g.strokeStyle = rgba(p.hi, 0.4); g.lineWidth = 1.2;
    g.fillRect(32, -91, 9, 21); g.strokeRect(32, -91, 9, 21);
    g.fillStyle = "rgba(2,7,9,0.56)"; g.fillRect(34, -87, 5, 4);
    // 环境材质
    if (env === "futureTech") {
      g.strokeStyle = rgba(p.accent, 0.48); g.lineWidth = 1.2; g.beginPath(); g.moveTo(-42, -17); g.lineTo(-24, -17); g.lineTo(-18, -22); g.lineTo(22, -22); g.stroke();
      g.fillStyle = rgba(p.accent, 0.44); g.fillRect(-32, -5, 24, 2);
    } else if (env === "ancientRuins") {
      g.fillStyle = "rgba(94,115,64,0.5)"; g.beginPath(); g.ellipse(-39, -3, 15, 4, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(41,29,17,0.65)"; g.lineWidth = 1.2; g.beginPath(); g.moveTo(41, -45); g.lineTo(33, -35); g.lineTo(40, -25); g.stroke();
    } else if (env === "darkTunnel") {
      g.fillStyle = "rgba(80,124,77,0.52)"; g.beginPath(); g.ellipse(38, -3, 14, 4, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(255,193,97,0.88)"; g.shadowColor = "#ffb44f"; g.shadowBlur = 9; g.beginPath(); g.arc(-34, -46, 3.2, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    } else if (env === "forbiddenLab") {
      g.save(); g.beginPath(); g.rect(-44, -17, 88, 10); g.clip();
      g.fillStyle = "rgba(206,173,85,0.19)"; g.fillRect(-44, -17, 88, 10);
      g.strokeStyle = "rgba(232,195,97,0.56)"; g.lineWidth = 3.2;
      for (var st = -56; st < 54; st += 12) { g.beginPath(); g.moveTo(st, -7); g.lineTo(st + 9, -17); g.stroke(); }
      g.restore();
      g.fillStyle = rgba(p.accent2, 0.62); g.fillRect(-6, -46, 12, 2.4);
    } else if (env === "cloudOcean") {
      g.strokeStyle = "rgba(246,218,154,0.66)"; g.lineWidth = 2; g.beginPath(); g.moveTo(-47, -48); g.lineTo(47, -48); g.stroke();
      g.fillStyle = "rgba(255,229,158,0.78)"; g.beginPath(); g.arc(-38, -48, 2.2, 0, Math.PI * 2); g.arc(38, -48, 2.2, 0, Math.PI * 2); g.fill();
    } else if (env === "frostOutpost") {
      g.fillStyle = "rgba(237,251,254,0.68)"; g.beginPath(); g.moveTo(-50, -49); g.lineTo(-37, -77); g.lineTo(0, -80); g.lineTo(37, -77); g.lineTo(50, -49); g.lineTo(33, -54); g.lineTo(0, -58); g.lineTo(-33, -54); g.closePath(); g.fill();
      g.fillStyle = "rgba(226,248,252,0.58)"; g.beginPath(); g.moveTo(-51, -51); g.lineTo(51, -51); g.lineTo(45, -42); g.lineTo(20, -45); g.lineTo(0, -42); g.lineTo(-22, -45); g.lineTo(-45, -42); g.closePath(); g.fill();
    }
    if (variant % 2 === 1) { g.fillStyle = rgba(p.accent, 0.34); g.fillRect(-36, -10, 14, 2); }
    rivetLine(g, -38, -9, 38, -9, 5, 1.7);
    for (var soot = 0; soot < 4; soot += 1) { g.fillStyle = "rgba(3,9,11," + (0.1 + random() * 0.12).toFixed(3) + ")"; g.fillRect(-30 + random() * 60, -40 + random() * 28, 1 + random() * 2, 5 + random() * 10); }
  }

  function paintBaseModuleGenerator(g, env, variant, random) {
    var p = PALETTES[env] || PALETTES.futureTech;
    polyGradient(g, [[-34, 0], [-27, -10], [-17, -16], [17, -16], [27, -10], [34, 0], [18, 5], [-18, 5]], rgba(mix(p.mid, p.light, 0.42), 1), rgba(mix(p.dark, p.seam, 0.2), 1), rgba(p.hi, 0.42), 1.7);
    // 主罐体
    polyGradient(g, [[-23, -10], [-20, -88], [-12, -103], [12, -103], [20, -88], [23, -10], [12, -5], [-12, -5]], rgba(mix(p.mid, p.light, 0.28), 1), rgba(mix(p.dark, p.seam, 0.12), 1), rgba(p.hi, 0.46), 1.8);
    // 中央能量窗
    g.fillStyle = "rgba(4,12,15,0.9)"; roundedRectPath(g, -9, -82, 18, 52, 6); g.fill();
    g.strokeStyle = rgba(p.accent, 0.5); g.lineWidth = 1.4; g.stroke();
    var energy = g.createLinearGradient(0, -80, 0, -32);
    energy.addColorStop(0, rgba(p.accent, 0.16)); energy.addColorStop(1, rgba(p.accent, 0.62));
    g.fillStyle = energy; roundedRectPath(g, -6, -79, 12, 46, 4); g.fill();
    // 线圈 / 管道
    for (var coil = 0; coil < 4; coil += 1) {
      g.strokeStyle = coil % 2 ? rgba(p.hi, 0.42) : rgba(p.metal, 0.72); g.lineWidth = 2.2;
      g.beginPath(); g.ellipse(0, -24 - coil * 10, 17, 4.4, 0, 0, Math.PI * 2); g.stroke();
    }
    // 顶部
    g.fillStyle = rgba(mix(p.mid, p.light, 0.46), 1); g.strokeStyle = rgba(p.hi, 0.52); g.lineWidth = 1.5;
    g.beginPath(); g.ellipse(0, -103, 15, 5.5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = rgba(p.accent, 0.9); g.shadowColor = rgba(p.accent, 1); g.shadowBlur = 14;
    g.beginPath(); g.ellipse(0, -105, 6.4, 3, 0, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    g.strokeStyle = "#9bbfc1"; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -103); g.lineTo(0, -124); g.stroke();
    g.fillStyle = rgba(p.accent, 0.94); g.beginPath(); g.arc(0, -126, 2.8, 0, Math.PI * 2); g.fill();
    // 侧管
    g.strokeStyle = "rgba(5,14,17,0.9)"; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(-20, -70); g.bezierCurveTo(-34, -67, -28, -47, -39, -42); g.moveTo(20, -70); g.bezierCurveTo(34, -67, 28, -47, 39, -42); g.stroke();
    g.strokeStyle = rgba(p.hi, 0.22); g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(-20, -71); g.bezierCurveTo(-34, -68, -28, -48, -39, -43); g.moveTo(20, -71); g.bezierCurveTo(34, -68, 28, -48, 39, -43); g.stroke();
    // 环境细节
    if (env === "ancientRuins") {
      g.strokeStyle = "rgba(255,211,118,0.55)"; g.lineWidth = 1.5; g.beginPath(); g.arc(0, -48, 12, 0, Math.PI * 2); g.stroke();
      g.fillStyle = "rgba(92,112,62,0.48)"; g.beginPath(); g.ellipse(-24, -7, 13, 4, 0, 0, Math.PI * 2); g.fill();
    } else if (env === "darkTunnel") {
      g.fillStyle = "rgba(80,124,77,0.5)"; g.beginPath(); g.ellipse(24, -7, 13, 4, 0, 0, Math.PI * 2); g.fill();
    } else if (env === "forbiddenLab") {
      g.save(); g.beginPath(); g.rect(-18, -27, 36, 9); g.clip();
      g.fillStyle = "rgba(205,172,84,0.22)"; g.fillRect(-18, -27, 36, 9);
      g.strokeStyle = "rgba(232,195,97,0.56)"; g.lineWidth = 3;
      for (var st = -26; st < 24; st += 9) { g.beginPath(); g.moveTo(st, -18); g.lineTo(st + 7, -27); g.stroke(); }
      g.restore();
    } else if (env === "cloudOcean") {
      g.strokeStyle = "rgba(246,218,154,0.66)"; g.lineWidth = 2; g.beginPath(); g.moveTo(-21, -34); g.lineTo(21, -34); g.stroke();
      g.fillStyle = "rgba(255,228,157,0.78)"; g.beginPath(); g.arc(-16, -34, 2.2, 0, Math.PI * 2); g.arc(16, -34, 2.2, 0, Math.PI * 2); g.fill();
    } else if (env === "frostOutpost") {
      g.fillStyle = "rgba(234,249,253,0.58)"; g.beginPath(); g.ellipse(-11, -102, 14, 4, 0, 0, Math.PI * 2); g.fill();
    }
    rivetLine(g, -15, -13, 15, -13, 4, 1.7);
    for (var streak = 0; streak < 4; streak += 1) { g.fillStyle = "rgba(3,9,11," + (0.1 + random() * 0.12).toFixed(3) + ")"; g.fillRect(-15 + random() * 30, -88 + random() * 60, 1 + random() * 2, 5 + random() * 12); }
  }

  function paintBaseModulePylon(g, env, variant, random) {
    var p = PALETTES[env] || PALETTES.futureTech;
    polyGradient(g, [[-28, 0], [-22, -10], [-12, -16], [12, -16], [22, -10], [28, 0], [14, 5], [-14, 5]], rgba(mix(p.mid, p.light, 0.42), 1), rgba(mix(p.dark, p.seam, 0.22), 1), rgba(p.hi, 0.42), 1.7);
    // 塔身
    polyGradient(g, [[-10, -14], [-7, -90], [7, -90], [10, -14], [5, -8], [-5, -8]], rgba(mix(p.mid, p.light, 0.3), 1), rgba(mix(p.dark, p.seam, 0.1), 1), rgba(p.hi, 0.46), 1.6);
    g.strokeStyle = "rgba(3,8,10,0.58)"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-8, -38); g.lineTo(8, -38); g.moveTo(-7, -65); g.lineTo(7, -65); g.stroke();
    // 顶部能量核心 / 环
    g.strokeStyle = rgba(p.accent, 0.68); g.lineWidth = 2; g.beginPath(); g.ellipse(0, -104, 17, 6, 0, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = rgba(p.hi, 0.42); g.lineWidth = 1.4; g.beginPath(); g.ellipse(0, -104, 23, 8, 0, 0, Math.PI * 2); g.stroke();
    g.fillStyle = rgba(p.accent, 0.88); g.shadowColor = rgba(p.accent, 1); g.shadowBlur = 15;
    g.beginPath(); g.arc(0, -108, 5.2 + Math.sin(variant + 0.4) * 0.4, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    // 顶部环境轮廓
    if (env === "futureTech") {
      g.strokeStyle = "#9fdbe2"; g.lineWidth = 1.8; g.beginPath(); g.moveTo(0, -112); g.lineTo(0, -130); g.stroke();
      g.fillStyle = rgba(p.accent, 0.9); g.beginPath(); g.arc(0, -131, 2.2, 0, Math.PI * 2); g.fill();
    } else if (env === "ancientRuins") {
      polyGradient(g, [[-8, -91], [-4, -124], [0, -134], [4, -124], [8, -91]], "#c4a775", "#654d32", "rgba(251,220,160,0.5)", 1.3);
    } else if (env === "darkTunnel") {
      g.fillStyle = "rgba(255,193,96,0.9)"; g.shadowColor = "#ffb44f"; g.shadowBlur = 10; g.beginPath(); g.arc(0, -98, 4.4, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    } else if (env === "forbiddenLab") {
      g.strokeStyle = "rgba(210,130,255,0.7)"; g.lineWidth = 1.6; g.beginPath(); g.arc(0, -100, 12, 0, Math.PI * 2); g.stroke();
    } else if (env === "cloudOcean") {
      g.fillStyle = "rgba(245,220,156,0.9)"; g.beginPath(); g.moveTo(1, -110); g.lineTo(16, -114); g.lineTo(13, -102); g.lineTo(1, -103); g.closePath(); g.fill();
    } else if (env === "frostOutpost") {
      g.fillStyle = "rgba(226,249,254,0.82)"; g.beginPath(); g.moveTo(-7, -92); g.lineTo(0, -132); g.lineTo(7, -92); g.closePath(); g.fill();
    }
    // 底部线缆 / 苔 / 雪
    g.strokeStyle = "rgba(5,14,17,0.9)"; g.lineWidth = 2.2; g.beginPath(); g.moveTo(-8, -16); g.bezierCurveTo(-24, -12, -18, 0, -32, 3); g.stroke();
    if (env === "frostOutpost") { g.fillStyle = "rgba(237,251,254,0.6)"; g.beginPath(); g.ellipse(-12, 1, 13, 4, 0, 0, Math.PI * 2); g.fill(); }
    else if (env === "ancientRuins") { g.fillStyle = "rgba(92,113,63,0.48)"; g.beginPath(); g.ellipse(13, 1, 12, 3.6, 0, 0, Math.PI * 2); g.fill(); }
  }

  function getBaseModuleSprite(env, kind, variant) {
    var id = PALETTES[env] ? env : "futureTech";
    var key = id + "|" + kind + "|" + (variant | 0);
    if (baseModuleSprites[key]) { return baseModuleSprites[key]; }
    var art = BASE_MODULE_ART[kind];
    if (!art || typeof document === "undefined" || !document.createElement) { return null; }
    var width = art.width + MODULE_PAD * 2;
    var height = art.height + MODULE_PAD * 2;
    var canvas = makeCanvas(Math.ceil(width * MODULE_SS), Math.ceil(height * MODULE_SS));
    var g = canvas.getContext("2d");
    if (!g) { return null; }
    g.scale(MODULE_SS, MODULE_SS);
    g.translate(MODULE_PAD + art.width / 2, MODULE_PAD + art.height);
    g.lineJoin = "round";
    var random = rng(0xBA5E4D00 ^ (id.length * 0x9E3779B1) ^ (kind.length * 0x85EBCA6B) ^ ((variant | 0) * 0x27D4EB2D));
    try {
      if (kind === "tower") { paintBaseModuleTower(g, id, variant | 0, random); }
      else if (kind === "wall") { paintBaseModuleWall(g, id, variant | 0, random); }
      else if (kind === "curtain") { paintBaseModuleCurtain(g, id, variant | 0, random); }
      else if (kind === "sideWall") { paintBaseModuleSideWall(g, id, variant | 0, random); }
      else if (kind === "gate") { paintBaseModuleGate(g, id, variant | 0, random); }
      else if (kind === "barracks") { paintBaseModuleBarracks(g, id, variant | 0, random); }
      else if (kind === "generator") { paintBaseModuleGenerator(g, id, variant | 0, random); }
      else if (kind === "pylon") { paintBaseModulePylon(g, id, variant | 0, random); }
    } catch (error) { S.lastBaseModuleError = String(error && error.message || error); }
    var sprite = { canvas: canvas, width: width, height: height, anchorX: MODULE_PAD + art.width / 2, anchorY: MODULE_PAD + art.height, artWidth: art.width };
    baseModuleSprites[key] = sprite;
    return sprite;
  }

  function baseCompoundLayout(env, x, y) {
    var sx = env === "darkTunnel" ? 0.96 : 1;
    var modules = [];
    // 后墙：三段连续城墙 + 两座后角塔（画在庭院主堡之后）。
    modules.push({ kind: "tower", variant: 0, x: x - 220, y: y - 130, scale: 0.9 * sx });
    modules.push({ kind: "tower", variant: 1, x: x + 220, y: y - 130, scale: 0.9 * sx });
    [-140, 0, 140].forEach(function (dx, index) {
      modules.push({ kind: "curtain", variant: index % 2, x: x + dx, y: y - 130, scale: 1 * sx });
    });
    // 左右侧墙：各三段，沿 y 轴形成连续围墙；前角塔压住墙脚。
    [-1, 1].forEach(function (side) {
      [-70, 0, 70].forEach(function (dy, index) {
        modules.push({ kind: "sideWall", variant: (index + (side > 0 ? 1 : 0)) % 2, x: x + side * 220, y: y + dy, scale: 0.95 * sx });
      });
    });
    // 庭院内：中央主堡（单独深度项）+ 兵营 / 反应堆 + 后方护盾塔。
    modules.push({ kind: "pylon", variant: 0, x: x - 78, y: y - 80, scale: 0.58 * sx });
    modules.push({ kind: "pylon", variant: 1, x: x + 78, y: y - 80, scale: 0.58 * sx });
    modules.push({ kind: "barracks", variant: 0, x: x - 100, y: y + 45, scale: 0.68 * sx });
    modules.push({ kind: "generator", variant: 0, x: x + 104, y: y + 45, scale: 0.68 * sx });
    // 前墙：左右两段城墙 + 中央正门 + 两座前角塔。
    modules.push({ kind: "curtain", variant: 0, x: x - 140, y: y + 130, scale: 1 * sx });
    modules.push({ kind: "curtain", variant: 1, x: x + 140, y: y + 130, scale: 1 * sx });
    modules.push({ kind: "gate", variant: 0, x: x, y: y + 132, scale: 1 * sx });
    modules.push({ kind: "tower", variant: 0, x: x - 220, y: y + 130, scale: 0.92 * sx });
    modules.push({ kind: "tower", variant: 1, x: x + 220, y: y + 130, scale: 0.92 * sx });
    return modules;
  }

  function getBaseGlowSprite(env) {
    var id = PALETTES[env] ? env : "futureTech";
    if (baseGlowSprites[id]) { return baseGlowSprites[id]; }
    var p = PALETTES[id];
    var canvas = makeCanvas(64, 64);
    var g = canvas.getContext("2d");
    if (!g) { return null; }
    var gradient = g.createRadialGradient(32, 32, 1, 32, 32, 32);
    gradient.addColorStop(0, rgba(p.accent, 0.72));
    gradient.addColorStop(0.34, rgba(p.accent, 0.3));
    gradient.addColorStop(1, rgba(p.accent, 0));
    g.fillStyle = gradient; g.fillRect(0, 0, 64, 64);
    baseGlowSprites[id] = canvas;
    return canvas;
  }

  S.prewarmBaseCompound = function (env) {
    ["tower", "wall", "pylon", "curtain", "sideWall"].forEach(function (kind) {
      getBaseModuleSprite(env, kind, 0);
      getBaseModuleSprite(env, kind, 1);
    });
    ["gate", "barracks", "generator"].forEach(function (kind) { getBaseModuleSprite(env, kind, 0); });
    getBaseGlowSprite(env);
  };

  function drawBaseModule(context, env, module, base) {
    var sprite = getBaseModuleSprite(env, module.kind, module.variant);
    if (!sprite) { return; }
    var lift = TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0;
    var k = TankGame.View && TankGame.View.isPitched() ? TankGame.View.k : 1;
    var scale = module.scale || 1;
    var time = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
    // 接地阴影留在世界地面坐标里（随俯仰压扁）。
    context.save();
    context.globalAlpha = 0.34;
    context.fillStyle = "#020707";
    context.beginPath(); context.ellipse(module.x + 2, module.y + 3, sprite.artWidth * 0.46 * scale, sprite.artWidth * 0.16 * scale, 0, 0, Math.PI * 2); context.fill();
    context.restore();
    context.save();
    context.translate(module.x, module.y - lift);
    if (k < 0.999) { context.scale(1, 1 / k); }
    context.scale(scale, scale);
    context.drawImage(sprite.canvas, -sprite.anchorX, -sprite.anchorY, sprite.width, sprite.height);
    // 反应堆 / 护盾塔的轻量呼吸光（不是固定烘焙，避免看起来像死贴图）。
    if (module.kind === "generator" || module.kind === "pylon") {
      var p = PALETTES[env] || PALETTES.futureTech;
      var pulse = 0.55 + Math.sin(time * 4.2 + module.x * 0.02) * 0.2;
      context.save();
      context.globalCompositeOperation = "lighter";
      var gy = module.kind === "generator" ? -105 : -108;
      var glowSprite = getBaseGlowSprite(env);
      if (glowSprite) {
        context.globalAlpha = pulse;
        context.drawImage(glowSprite, -27, gy - 27, 54, 54);
      }
      context.restore();
    }
    if (base && base.hitFlash > 0) {
      context.save(); context.globalCompositeOperation = "lighter"; context.globalAlpha = 0.16;
      context.fillStyle = "#e8fbff"; context.beginPath(); context.ellipse(0, -40, sprite.artWidth * 0.4, 48, 0, 0, Math.PI * 2); context.fill(); context.restore();
    }
    context.restore();
  }
  S.drawBaseModule = drawBaseModule;

  S.baseCompoundLayout = baseCompoundLayout;
  S.getBaseModuleSprite = getBaseModuleSprite;

  function drawBaseHealthBar(game, context) {
    var base = game && game.enemyBase;
    if (!base) { return; }
    var env = (game.worldMap && game.worldMap.environmentId) || "futureTech";
    var p = PALETTES[env] || PALETTES.futureTech;
    var lift = TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0;
    var ratio = clamp(base.health / Math.max(1, base.maxHealth), 0, 1);
    context.save();
    context.translate(base.x, base.y - lift);
    if (TankGame.View && TankGame.View.isPitched()) { context.scale(1, 1 / TankGame.View.k); }
    context.fillStyle = "rgba(4,10,12,0.94)"; roundedRectPath(context, -86, -246, 172, 15, 4); context.fill();
    context.fillStyle = ratio > 0.5 ? "#ffb15c" : "#ff715c"; context.fillRect(-81, -241, 162 * ratio, 6);
    context.strokeStyle = rgba(p.accent, 0.6); context.lineWidth = 1.1; roundedRectPath(context, -86, -246, 172, 15, 4); context.stroke();
    context.fillStyle = "#ffe7bd"; context.font = "700 11px Consolas, monospace"; context.textAlign = "center";
    context.fillText("ENEMY CITADEL · " + Math.ceil(base.health), 0, -251);
    context.restore();
  }
  S.drawBaseHealthBar = drawBaseHealthBar;

  // 城墙围起来的庭院地面：先于模块 / 坦克 / 机关绘制，让围墙里外有明确分界。
  S.drawBaseCompoundGround = function (context, game) {
    var base = game && game.enemyBase;
    if (!base || !base.alive || !context) { return false; }
    var env = (game.worldMap && game.worldMap.environmentId) || "futureTech";
    var p = PALETTES[env] || PALETTES.futureTech;
    var x = base.x - 224, y = base.y - 134, width = 448, height = 268;
    context.save();
    // 整体落地阴影
    context.fillStyle = "rgba(1,5,6,0.30)";
    roundedRectPath(context, x - 10, y - 6, width + 20, height + 22, 26); context.fill();
    context.save();
    roundedRectPath(context, x, y, width, height, 18); context.clip();
    context.fillStyle = rgba(mix(p.dark, p.seam, 0.25), 0.92); context.fillRect(x, y, width, height);
    var pattern = getArenaTile(context, env);
    if (pattern) { context.save(); context.globalAlpha = 0.62; context.fillStyle = pattern; context.fillRect(x, y, width, height); context.restore(); }
    // 庭院受光：后方略暗，中间略亮，前缘压暗
    var shade = context.createLinearGradient(0, y, 0, y + height);
    shade.addColorStop(0, "rgba(3,9,12,0.44)"); shade.addColorStop(0.42, rgba(p.light, 0.05)); shade.addColorStop(0.78, "rgba(3,9,12,0.12)"); shade.addColorStop(1, "rgba(3,9,12,0.4)");
    context.fillStyle = shade; context.fillRect(x, y, width, height);
    // 庭院铺装分缝
    context.strokeStyle = "rgba(3,8,10,0.3)"; context.lineWidth = 1.4;
    for (var gx = x + 64; gx < x + width; gx += 64) { context.beginPath(); context.moveTo(gx, y); context.lineTo(gx, y + height); context.stroke(); }
    for (var gy = y + 54; gy < y + height; gy += 54) { context.beginPath(); context.moveTo(x, gy); context.lineTo(x + width, gy); context.stroke(); }
    // 中央轴线 / 内圈警戒线
    context.strokeStyle = rgba(p.accent, 0.2); context.lineWidth = 3;
    roundedRectPath(context, x + 28, y + 24, width - 56, height - 48, 12); context.stroke();
    context.strokeStyle = rgba(p.hi, 0.12); context.lineWidth = 1.2;
    roundedRectPath(context, x + 36, y + 32, width - 72, height - 64, 9); context.stroke();
    // 中央徽记（庭院正中的地纹，不抢主堡）
    context.save();
    context.translate(base.x, base.y + 4);
    context.strokeStyle = rgba(p.accent, 0.2); context.lineWidth = 3;
    context.beginPath(); context.ellipse(0, 0, 72, 38, 0, 0, Math.PI * 2); context.stroke();
    context.beginPath(); context.ellipse(0, 0, 44, 23, 0, 0, Math.PI * 2); context.stroke();
    for (var spoke = 0; spoke < 12; spoke += 1) {
      var a = spoke * Math.PI / 6;
      context.beginPath(); context.moveTo(Math.cos(a) * 50, Math.sin(a) * 26); context.lineTo(Math.cos(a) * 68, Math.sin(a) * 36); context.stroke();
    }
    context.fillStyle = rgba(p.accent, 0.14); context.beginPath(); context.ellipse(0, 0, 22, 12, 0, 0, Math.PI * 2); context.fill();
    context.restore();
    // 前缘警戒 / 导光带
    context.fillStyle = rgba(p.accent, 0.26); context.fillRect(x + 30, y + height - 26, width - 60, 3);
    context.fillStyle = "rgba(2,7,9,0.35)"; context.fillRect(x + 30, y + height - 21, width - 60, 2);
    context.restore();
    context.strokeStyle = rgba(p.accent, 0.3); context.lineWidth = 2.4;
    roundedRectPath(context, x, y, width, height, 18); context.stroke();
    context.strokeStyle = rgba(p.seam, 0.55); context.lineWidth = 1.4;
    roundedRectPath(context, x + 5, y + 5, width - 10, height - 10, 15); context.stroke();
    context.restore();
    return true;
  };

  S.appendBaseDepthItems = function (game, context, depthItems) {
    var base = game && game.enemyBase;
    if (!base || !depthItems) { return false; }
    var env = (game.worldMap && game.worldMap.environmentId) || "futureTech";
    if (!base.alive) {
      depthItems.push({ depth: base.y + 26, draw: function () { S.drawEnemyBase(game, context, { scale: 0.82, drawBar: false }); } });
      return true;
    }
    var layout = base._compoundLayout || (base._compoundLayout = baseCompoundLayout(env, base.x, base.y));
    layout.forEach(function (module) {
      depthItems.push({
        depth: module.y + (module.kind === "gate" ? 8 : 0),
        draw: function () { drawBaseModule(context, env, module, base); }
      });
    });
    // 中央主堡缩到 0.82 作为要塞核心；模块围在四周，整体占地约 400×260。
    depthItems.push({ depth: base.y + 20, draw: function () { S.drawEnemyBase(game, context, { scale: 0.68, drawBar: false }); } });
    // 血条永远画在要塞最上层（独立深度项，不与墙 / 塔抢前后）。
    depthItems.push({ depth: base.y + 1000, draw: function () { drawBaseHealthBar(game, context); } });
    return true;
  };

  function getBaseSprite(env, destroyed) {
    var key = (env || "futureTech") + (destroyed ? "|ruins" : "|alive");
    if (baseSprites[key]) { return baseSprites[key]; }
    if (typeof document === "undefined" || !document.createElement) { return null; }
    var canvas = makeCanvas(BASE_W * BASE_SS, BASE_H * BASE_SS);
    var g = canvas.getContext("2d");
    if (!g) { return null; }
    g.scale(BASE_SS, BASE_SS);
    g.translate(BASE_ANCHOR_X, BASE_ANCHOR_Y);
    g.lineJoin = "round";
    var random = rng(0xBA5E2026 ^ (env.length * 0x9E3779B1) ^ (destroyed ? 0x71 : 0));
    try {
      if (destroyed) { paintGrandBaseRuinsDestroyed(g, env, random); }
      else if (env === "ancientRuins") { paintGrandBaseRuins(g, random); }
      else if (env === "darkTunnel") { paintGrandBaseTunnel(g, random); }
      else if (env === "forbiddenLab") { paintGrandBaseLab(g, random); }
      else if (env === "cloudOcean") { paintGrandBaseSky(g, random); }
      else if (env === "frostOutpost") { paintGrandBaseFrost(g, random); }
      else { paintGrandBaseFuture(g, random); }
    } catch (error) { S.lastBaseError = String(error && error.message || error); }
    var sprite = { canvas: canvas, width: BASE_W, height: BASE_H, anchorX: BASE_ANCHOR_X, anchorY: BASE_ANCHOR_Y };
    baseSprites[key] = sprite;
    return sprite;
  }

  S.getBaseSprite = getBaseSprite;
  S.baseCore = BASE_CORE;

  function drawBaseDamage(ctx, env, ratio, time) {
    ctx.save();
    if (ratio < 0.66) {
      ctx.strokeStyle = "rgba(4,7,8,0.86)"; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(-38, -34); ctx.lineTo(-25, -57); ctx.lineTo(-31, -82); ctx.lineTo(-17, -104); ctx.moveTo(39, -42); ctx.lineTo(27, -66); ctx.lineTo(33, -91); ctx.lineTo(21, -112); ctx.stroke();
      // 裂缝边缘受光
      ctx.strokeStyle = "rgba(210,233,228,0.18)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-37, -35); ctx.lineTo(-24, -58); ctx.lineTo(-30, -82); ctx.stroke();
    }
    if (ratio < 0.33) {
      var flicker = 0.55 + Math.sin(time * 9) * 0.25;
      ctx.globalCompositeOperation = "lighter";
      [[-40, -48, 9], [36, -60, 8], [-4, -132, 7], [56, -42, 6]].forEach(function (spot) {
        var grad = ctx.createRadialGradient(spot[0], spot[1], 0, spot[0], spot[1], spot[2] * 3.2);
        grad.addColorStop(0, "rgba(255,200,112," + (flicker * 0.82).toFixed(3) + ")");
        grad.addColorStop(0.45, "rgba(255,108,38," + (flicker * 0.34).toFixed(3) + ")");
        grad.addColorStop(1, "rgba(255,90,24,0)");
        ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(spot[0], spot[1], spot[2] * 3.2, 0, Math.PI * 2); ctx.fill();
      });
    }
    ctx.restore();
  }

  S.drawEnemyBase = function (game, context, options) {
    var base = game && game.enemyBase;
    if (!base) { return; }
    options = options || {};
    var baseScale = options.scale || 1;
    var drawBar = options.drawBar !== false;
    var env = (game.worldMap && game.worldMap.environmentId) || "futureTech";
    var p = PALETTES[env] || PALETTES.futureTech;
    var theme = (game.worldMap && game.worldMap.endlessTheme) || {};
    var lift = TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0;
    var k = TankGame.View && TankGame.View.isPitched() ? TankGame.View.k : 1;
    var ratio = clamp(base.health / Math.max(1, base.maxHealth), 0, 1);
    var destroyed = !base.alive;
    var flash = base.hitFlash > 0;
    var time = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
    var core = BASE_CORE[env] || BASE_CORE.futureTech;
    // 地面阴影与出兵预警圈（留在地面空间，随 2.5D 压扁）
    context.save();
    var shadow = context.createRadialGradient(base.x, base.y + 8, 8, base.x, base.y + 8, 130 * baseScale);
    shadow.addColorStop(0, "rgba(1,5,6,0.62)"); shadow.addColorStop(0.56, "rgba(1,5,6,0.32)"); shadow.addColorStop(1, "rgba(1,5,6,0)");
    context.fillStyle = shadow; context.beginPath(); context.ellipse(base.x, base.y + 8, 132 * baseScale, 58 * baseScale, 0, 0, Math.PI * 2); context.fill();
    if (base.alive !== false) {
      // 外郭气场环：强调「这是一座堡垒」，同时给占地一个清晰的地面边界。
      context.strokeStyle = rgba(p.accent, 0.26); context.lineWidth = 2.2;
      context.beginPath(); context.ellipse(base.x, base.y + 6, 124 * baseScale, 55 * baseScale, 0, 0, Math.PI * 2); context.stroke();
      context.strokeStyle = rgba(p.accent, 0.13); context.lineWidth = 1.4; context.setLineDash([10, 8]);
      context.beginPath(); context.ellipse(base.x, base.y + 6, 106 * baseScale, 47 * baseScale, 0, 0, Math.PI * 2); context.stroke(); context.setLineDash([]);
    }
    if (base.spawnFlash > 0) {
      var spawnProgress = 1 - base.spawnFlash / 0.7;
      context.strokeStyle = "rgba(255,177,92," + (0.88 * (1 - spawnProgress * 0.4)).toFixed(3) + ")";
      context.lineWidth = 4;
      context.beginPath(); context.arc(base.lastSpawnX, base.lastSpawnY, 18 + spawnProgress * 32, 0, Math.PI * 2); context.stroke();
      context.strokeStyle = "rgba(255,231,184," + (0.5 * (1 - spawnProgress)).toFixed(3) + ")";
      context.lineWidth = 2; context.beginPath(); context.arc(base.lastSpawnX, base.lastSpawnY, 8 + spawnProgress * 42, 0, Math.PI * 2); context.stroke();
    }
    context.restore();
    var sprite = getBaseSprite(env, destroyed);
    if (!sprite) { return; }
    context.save();
    context.translate(base.x, base.y - lift);
    if (k < 0.999) { context.scale(1, 1 / k); }
    if (baseScale !== 1) { context.scale(baseScale, baseScale); }
    context.drawImage(sprite.canvas, -sprite.anchorX, -sprite.anchorY, sprite.width, sprite.height);
    if (flash) {
      context.save();
      context.globalCompositeOperation = "lighter";
      context.globalAlpha = 0.5;
      context.fillStyle = "#e6fbff";
      context.beginPath(); context.ellipse(0, -90, 98, 112, 0, 0, Math.PI * 2); context.fill();
      context.restore();
    }
    if (!destroyed) {
      // 动态核心呼吸光
      var pulse = 0.55 + Math.sin(time * 4.4) * 0.24 + Math.sin(time * 8.1) * 0.06;
      context.save();
      context.globalCompositeOperation = "lighter";
      var glow = context.createRadialGradient(core.x, core.y, 1, core.x, core.y, core.radius);
      glow.addColorStop(0, rgba(core.color, 0.62 * pulse)); glow.addColorStop(0.32, rgba(core.color, 0.28 * pulse)); glow.addColorStop(1, rgba(core.color, 0));
      context.fillStyle = glow; context.beginPath(); context.arc(core.x, core.y, core.radius, 0, Math.PI * 2); context.fill();
      context.restore();
      // 环境小动态：科技 / 实验室扫描环；云端风帆光；霜哨热管烟
      if (env === "futureTech" || env === "forbiddenLab") {
        context.save();
        context.strokeStyle = rgba(core.color, 0.28); context.lineWidth = 1.4;
        context.beginPath(); context.ellipse(core.x, core.y, 28 + Math.sin(time * 3) * 2, 10, 0, 0, Math.PI * 2); context.stroke();
        context.restore();
      } else if (env === "frostOutpost") {
        context.save();
        for (var smoke = 0; smoke < 6; smoke += 1) {
          var phase = (time * 0.24 + smoke * 0.17) % 1;
          var smokeX = smoke % 2 ? 84 : -84;
          context.globalAlpha = (1 - phase) * 0.22;
          context.fillStyle = "rgba(218,235,238,1)";
          context.beginPath(); context.ellipse(smokeX + Math.sin(time + smoke) * 4, -198 - phase * 34, 5 + phase * 9, 4 + phase * 7, 0, 0, Math.PI * 2); context.fill();
        }
        context.restore();
      }
      drawBaseDamage(context, env, ratio, time);
      if (drawBar) {
        // 血条与名称：始终在世界坐标顶部，保持可读
        var barY = BASE_BAR_Y;
        context.fillStyle = "rgba(4,10,12,0.92)"; roundedRectPath(context, -75, barY - 5, 150, 14, 4); context.fill();
        context.fillStyle = ratio > 0.5 ? "#ffb15c" : "#ff715c"; context.fillRect(-71, barY, 142 * ratio, 6);
        context.strokeStyle = "rgba(255,239,205,0.64)"; context.lineWidth = 1; roundedRectPath(context, -75, barY - 5, 150, 14, 4); context.stroke();
        context.fillStyle = "#ffe7bd"; context.font = "700 11px Consolas, monospace"; context.textAlign = "center";
        context.fillText("ENEMY BASE · " + Math.ceil(base.health), 0, barY - 10);
      }
    } else {
      // 摧毁后的烟与余烬
      context.save();
      for (var ember = 0; ember < 9; ember += 1) {
        var phase2 = (time * (0.35 + ember * 0.04) + ember * 0.23) % 1;
        context.globalAlpha = (1 - phase2) * 0.8;
        context.fillStyle = ember % 2 ? "#ffb15c" : "#ff6d36";
        context.beginPath(); context.arc(-68 + ember * 17 + Math.sin(time * 2 + ember) * 6, -16 - phase2 * 72, 1.5 + (1 - phase2) * 1.3, 0, Math.PI * 2); context.fill();
      }
      context.restore();
    }
    context.restore();
  };

  // ---------------------------------------------------------------- 钥匙 / 逃生通道

  S.drawEndlessKey = function (game, context) {
    var key = game && game.worldMap && game.worldMap.key;
    if (!key || !key.active || key.picked) { return; }
    var lift = TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0;
    var time = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
    var bob = Math.sin(time * 3.2) * 4;
    var pulse = 0.5 + Math.sin(time * 4.2) * 0.16;
    // 地面光斑与旋纹（贴地，随俯仰压扁）
    context.save();
    var groundGlow = context.createRadialGradient(key.x, key.y + 4, 2, key.x, key.y + 4, 50);
    groundGlow.addColorStop(0, "rgba(255,212,104,0.42)"); groundGlow.addColorStop(0.5, "rgba(255,186,62,0.16)"); groundGlow.addColorStop(1, "rgba(255,170,36,0)");
    context.fillStyle = groundGlow; context.beginPath(); context.ellipse(key.x, key.y + 4, 50, 25, 0, 0, Math.PI * 2); context.fill();
    context.strokeStyle = "rgba(255,214,120,0.58)"; context.lineWidth = 2; context.setLineDash([8, 7]); context.lineDashOffset = -time * 12;
    context.beginPath(); context.ellipse(key.x, key.y + 4, 32, 16, 0, 0, Math.PI * 2); context.stroke(); context.setLineDash([]);
    context.restore();
    // 钥匙本体：billboard + 缓慢悬浮旋转
    context.save();
    context.translate(key.x, key.y - lift - 10 + bob);
    if (TankGame.View) { TankGame.View.billboard(context); }
    context.rotate(-0.44 + Math.sin(time * 1.7) * 0.12);
    // 背后光晕
    context.save();
    context.globalCompositeOperation = "lighter";
    var aura = context.createRadialGradient(-4, 0, 2, -4, 0, 42);
    aura.addColorStop(0, "rgba(255,226,139," + (0.48 * pulse).toFixed(3) + ")"); aura.addColorStop(1, "rgba(255,177,45,0)");
    context.fillStyle = aura; context.beginPath(); context.arc(-4, 0, 42, 0, Math.PI * 2); context.fill();
    context.restore();
    // 厚度暗边
    context.save(); context.translate(1.8, 2.6);
    context.strokeStyle = "rgba(93,49,9,0.88)"; context.lineWidth = 7.6; context.lineCap = "round";
    context.beginPath(); context.arc(-16, 0, 11.4, 0, Math.PI * 2); context.stroke();
    context.fillStyle = "rgba(93,49,9,0.88)"; context.fillRect(-4, -3.8, 37, 7.6); context.fillRect(19, 2, 6, 12); context.fillRect(28, 2, 5, 9);
    context.restore();
    // 钥匙弓（环）
    var gold = context.createLinearGradient(-30, -14, 12, 14);
    gold.addColorStop(0, "#fff1b2"); gold.addColorStop(0.28, "#ffd166"); gold.addColorStop(0.62, "#d4922a"); gold.addColorStop(1, "#7a4710");
    context.strokeStyle = gold; context.lineWidth = 4.8; context.lineCap = "round";
    context.beginPath(); context.arc(-16, 0, 11.4, 0, Math.PI * 2); context.stroke();
    context.strokeStyle = "rgba(255,248,206,0.82)"; context.lineWidth = 1.2;
    context.beginPath(); context.arc(-16, 0, 13.1, Math.PI * 1.04, Math.PI * 1.72); context.stroke();
    // 钥匙杆与齿
    context.fillStyle = gold;
    roundedRectPath(context, -5, -3.5, 36, 7, 2.5); context.fill();
    roundedRectPath(context, 19, 1.5, 6, 13, 1.5); context.fill();
    roundedRectPath(context, 28, 1.5, 5, 10, 1.5); context.fill();
    roundedRectPath(context, 11, 1.5, 4, 8, 1.2); context.fill();
    context.strokeStyle = "rgba(82,43,8,0.72)"; context.lineWidth = 1.2;
    context.beginPath(); context.moveTo(-2, 3.2); context.lineTo(29, 3.2); context.stroke();
    // 高光与宝石
    context.strokeStyle = "rgba(255,251,220,0.78)"; context.lineWidth = 1.3;
    context.beginPath(); context.moveTo(0, -2.1); context.lineTo(28, -2.1); context.stroke();
    context.fillStyle = "rgba(255,250,223,0.92)"; context.beginPath(); context.moveTo(-16, -4); context.lineTo(-12.6, 0); context.lineTo(-16, 4); context.lineTo(-19.4, 0); context.closePath(); context.fill();
    context.strokeStyle = "rgba(120,68,17,0.66)"; context.lineWidth = 1; context.stroke();
    // 小光点
    for (var spark = 0; spark < 6; spark += 1) {
      var angle = time * 0.9 + spark * Math.PI / 3;
      var radius = 28 + (spark % 2) * 10;
      var sx = Math.cos(angle) * radius;
      var sy = Math.sin(angle) * radius * 0.6 - 5;
      context.globalAlpha = 0.34 + Math.abs(Math.sin(time * 3 + spark)) * 0.55;
      context.fillStyle = "#fff5c2";
      context.beginPath(); context.arc(sx, sy, 1.4 + (spark % 2) * 0.7, 0, Math.PI * 2); context.fill();
    }
    context.restore();
  };

  var GATE_SS = 2;
  var GATE_W = 260;
  var GATE_H = 240;
  var GATE_ANCHOR_X = 130;
  var GATE_ANCHOR_Y = 214;
  var gateSprites = Object.create(null);

  function paintGateFrame(g, env, random) {
    var p = PALETTES[env] || PALETTES.futureTech;
    // 底座侧影
    polyGradient(g, [[-84, 2], [-72, -11], [-52, -13], [-43, 0], [-48, 12], [-76, 13]], rgba(p.mid, 1), rgba(p.seam, 1), rgba(p.hi, 0.32), 1.5);
    polyGradient(g, [[42, 2], [48, -12], [68, -12], [83, 1], [76, 13], [49, 12]], rgba(p.mid, 1), rgba(p.seam, 1), rgba(p.hi, 0.32), 1.5);
    // 两根门柱
    [-1, 1].forEach(function (side) {
      var sx = side;
      var pillar = [[sx * 50, -8], [sx * 64, -16], [sx * 64, -105], [sx * 54, -116], [sx * 42, -106], [sx * 42, -8]];
      polyGradient(g, pillar, rgba(mix(p.mid, p.light, 0.45), 1), rgba(mix(p.dark, p.seam, 0.2), 1), rgba(p.hi, 0.45), 1.8);
      // 分段装甲
      g.strokeStyle = "rgba(2,7,9,0.72)"; g.lineWidth = 1.6;
      for (var seg = 0; seg < 4; seg += 1) {
        var sy = -21 - seg * 23;
        g.beginPath(); g.moveTo(sx * 45, sy); g.lineTo(sx * 62, sy - 2); g.stroke();
      }
      g.strokeStyle = rgba(p.hi, 0.2); g.lineWidth = 1.1;
      g.beginPath(); g.moveTo(sx * 47, -104); g.lineTo(sx * 47, -14); g.stroke();
      // 柱脚
      g.fillStyle = rgba(p.metal, 0.75); g.fillRect(sx * 53 - 13, -16, 26, 10);
      g.strokeStyle = rgba(p.hi, 0.4); g.lineWidth = 1.3; g.strokeRect(sx * 53 - 13, -16, 26, 10);
      // 环境识别件
      if (env === "futureTech") {
        g.strokeStyle = "rgba(108,230,243,0.42)"; g.lineWidth = 1.4;
        g.beginPath(); g.moveTo(sx * 53, -98); g.lineTo(sx * 53, -74); g.stroke();
        g.fillStyle = "rgba(92,236,255,0.5)"; g.fillRect(sx * 53 - 2, -68, 4, 8);
      } else if (env === "ancientRuins") {
        g.strokeStyle = "rgba(251,214,144,0.38)"; g.lineWidth = 1.5;
        for (var glyph = 0; glyph < 4; glyph += 1) {
          g.beginPath(); g.arc(sx * 53, -92 + glyph * 18, 5, 0, Math.PI * 2); g.stroke();
        }
        g.fillStyle = "rgba(83,97,51,0.38)"; g.beginPath(); g.ellipse(sx * 51, -17, 12, 4, 0, 0, Math.PI * 2); g.fill();
      } else if (env === "darkTunnel") {
        g.strokeStyle = "rgba(144,208,200,0.32)"; g.lineWidth = 1.4;
        g.beginPath(); g.moveTo(sx * 53, -92); g.lineTo(sx * 53, -72); g.stroke();
        g.fillStyle = "rgba(84,126,78,0.5)"; g.beginPath(); g.ellipse(sx * 55, -22, 11, 4, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = "rgba(109,218,207,0.32)"; g.beginPath(); g.arc(sx * 53, -80, 3, 0, Math.PI * 2); g.fill();
      } else if (env === "forbiddenLab") {
        g.save(); g.beginPath(); g.rect(sx * 53 - 11, -37, 22, 15); g.clip();
        g.fillStyle = "rgba(210,177,85,0.18)"; g.fillRect(sx * 53 - 11, -37, 22, 15);
        g.strokeStyle = "rgba(230,193,93,0.55)"; g.lineWidth = 4;
        for (var st = -20; st < 20; st += 10) { g.beginPath(); g.moveTo(sx * 53 + st, -22); g.lineTo(sx * 53 + st + 8, -37); g.stroke(); }
        g.restore();
        drawBiohazardMark(g, sx * 53, -75, 8, "rgba(194,235,148,1)", 0.38);
      } else if (env === "cloudOcean") {
        g.strokeStyle = "rgba(244,216,151,0.45)"; g.lineWidth = 2;
        g.beginPath(); g.moveTo(sx * 47, -101); g.lineTo(sx * 59, -101); g.lineTo(sx * 59, -86); g.stroke();
        g.fillStyle = "rgba(255,223,142,0.42)"; g.beginPath(); g.arc(sx * 53, -81, 3, 0, Math.PI * 2); g.fill();
      } else if (env === "frostOutpost") {
        g.fillStyle = "rgba(228,247,251,0.5)"; g.beginPath(); g.ellipse(sx * 54, -111, 10, 4, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = "rgba(218,244,251,0.46)";
        for (var ic = 0; ic < 3; ic += 1) { var ix = sx * 53 - 6 + ic * 6; g.beginPath(); g.moveTo(ix - 2, -104); g.lineTo(ix + 2, -104); g.lineTo(ix, -92 - ic * 2); g.closePath(); g.fill(); }
      }
    });
    // 顶梁 / 拱
    polyGradient(g, [[-61, -108], [-50, -123], [-23, -128], [0, -131], [23, -128], [50, -123], [61, -108], [48, -105], [22, -111], [0, -114], [-22, -111], [-48, -105]], rgba(mix(p.mid, p.light, 0.46), 1), rgba(p.dark, 1), rgba(p.hi, 0.46), 1.8);
    // 顶梁正中锁徽底座
    g.fillStyle = "rgba(4,10,12,0.82)"; g.beginPath(); g.arc(0, -118, 12, 0, Math.PI * 2); g.fill();
    g.strokeStyle = rgba(p.hi, 0.48); g.lineWidth = 1.5; g.stroke();
    // 顶部管线与铆钉
    rivetLine(g, -42, -119, -14, -124, 3, 2);
    rivetLine(g, 14, -124, 42, -119, 3, 2);
    // 底部警示条
    g.fillStyle = rgba(p.warm, 0.26); g.fillRect(-32, 1, 64, 4);
    // 飘落的雪 / 藤蔓 / 云气 / 雨痕
    if (env === "ancientRuins") {
      g.strokeStyle = "rgba(84,104,57,0.66)"; g.lineWidth = 1.8;
      g.beginPath(); g.moveTo(-58, -18); g.bezierCurveTo(-47, -38, -58, -52, -49, -71); g.stroke();
    } else if (env === "cloudOcean") {
      g.fillStyle = "rgba(222,245,249,0.25)"; g.beginPath(); g.ellipse(-67, 10, 20, 6, 0, 0, Math.PI * 2); g.fill();
    } else if (env === "frostOutpost") {
      g.fillStyle = "rgba(233,249,252,0.45)"; g.beginPath(); g.ellipse(-63, -2, 15, 5, 0, 0, Math.PI * 2); g.fill();
    }
  }

  function getGateSprite(env) {
    if (gateSprites[env]) { return gateSprites[env]; }
    if (typeof document === "undefined" || !document.createElement) { return null; }
    var canvas = makeCanvas(GATE_W * GATE_SS, GATE_H * GATE_SS);
    var g = canvas.getContext("2d");
    if (!g) { return null; }
    g.scale(GATE_SS, GATE_SS);
    g.translate(GATE_ANCHOR_X, GATE_ANCHOR_Y);
    g.lineJoin = "round";
    try { paintGateFrame(g, env, rng(0x6A7E2026 ^ env.length)); }
    catch (error) { S.lastGateError = String(error && error.message || error); }
    var sprite = { canvas: canvas, width: GATE_W, height: GATE_H, anchorX: GATE_ANCHOR_X, anchorY: GATE_ANCHOR_Y };
    gateSprites[env] = sprite;
    return sprite;
  }
  S.getGateSprite = getGateSprite;

  function drawGateLabel(context, text, color, y) {
    context.save();
    context.font = "700 11px Consolas, monospace";
    context.textAlign = "center";
    context.textBaseline = "middle";
    var width = context.measureText(text).width + 20;
    context.fillStyle = "rgba(4,10,12,0.84)";
    roundedRectPath(context, -width / 2, y - 10, width, 20, 5); context.fill();
    context.strokeStyle = color; context.lineWidth = 1.2; context.stroke();
    context.fillStyle = color; context.fillText(text, 0, y + 0.5);
    context.restore();
  }

  S.drawEscapeGate = function (game, context) {
    var gate = game && game.worldMap && game.worldMap.escapeGate;
    if (!gate) { return; }
    var env = (game.worldMap && game.worldMap.environmentId) || "futureTech";
    var lift = TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0;
    var time = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
    var open = Boolean(gate.open);
    var progress = open ? clamp(gate.animation || 0.001, 0.001, 1) : 0;
    var color = open ? "#8cf6c3" : "#ff6b6b";
    // 地面法阵 / 危险圈（贴地）
    context.save();
    var ground = context.createRadialGradient(gate.x, gate.y + 6, 4, gate.x, gate.y + 6, 90);
    ground.addColorStop(0, open ? "rgba(104,240,202,0.30)" : "rgba(255,86,86,0.20)"); ground.addColorStop(0.58, open ? "rgba(70,220,180,0.10)" : "rgba(255,86,86,0.06)"); ground.addColorStop(1, "rgba(70,200,170,0)");
    context.fillStyle = ground; context.beginPath(); context.ellipse(gate.x, gate.y + 6, 90, 44, 0, 0, Math.PI * 2); context.fill();
    context.strokeStyle = open ? "rgba(140,246,195,0.62)" : "rgba(255,118,108,0.58)";
    context.lineWidth = 3; context.setLineDash(open ? [] : [12, 9]); context.lineDashOffset = -time * 14;
    context.beginPath(); context.ellipse(gate.x, gate.y + 6, 82, 40, 0, 0, Math.PI * 2); context.stroke();
    context.setLineDash([]);
    context.strokeStyle = open ? "rgba(185,255,228,0.42)" : "rgba(255,170,144,0.36)"; context.lineWidth = 1.4;
    context.beginPath(); context.ellipse(gate.x, gate.y + 6, 64, 31, 0, 0, Math.PI * 2); context.stroke();
    context.restore();
    // 门体
    context.save();
    context.translate(gate.x, gate.y - lift);
    if (TankGame.View) { TankGame.View.billboard(context); }
    var sprite = getGateSprite(env);
    if (sprite) { context.drawImage(sprite.canvas, -sprite.anchorX, -sprite.anchorY, sprite.width, sprite.height); }
    // 锁徽 / 能量核心
    context.save();
    context.translate(0, -118);
    if (open) {
      context.fillStyle = "rgba(140,246,195,0.92)"; context.shadowColor = "#8cf6c3"; context.shadowBlur = 14;
      context.beginPath(); context.arc(0, 0, 5.6, 0, Math.PI * 2); context.fill();
    } else {
      context.fillStyle = "rgba(255,107,107,0.9)"; context.shadowColor = "#ff6b6b"; context.shadowBlur = 12;
      context.fillRect(-5.5, -2, 11, 9); context.beginPath(); context.arc(0, -2, 4, Math.PI, 0); context.strokeStyle = "rgba(255,107,107,0.9)"; context.lineWidth = 2; context.stroke();
    }
    context.restore();
    // 门洞：关闭时红色能量栅；开启时绿色旋涡
    context.save();
    context.beginPath(); context.rect(-42, -110, 84, 112); context.clip();
    if (!open) {
      var field = context.createLinearGradient(0, -106, 0, -4);
      field.addColorStop(0, "rgba(255,112,112,0.05)"); field.addColorStop(0.5, "rgba(255,88,88,0.2)"); field.addColorStop(1, "rgba(255,96,76,0.28)");
      context.fillStyle = field; context.fillRect(-42, -110, 84, 112);
      var flicker = 0.55 + Math.sin(time * 5.2) * 0.2;
      context.strokeStyle = "rgba(255,145,128," + (0.62 * flicker + 0.22).toFixed(3) + ")";
      context.shadowColor = "#ff5c5c"; context.shadowBlur = 12; context.lineWidth = 2.4;
      for (var bar = -34; bar <= 34; bar += 11) {
        context.beginPath(); context.moveTo(bar + Math.sin(time * 2 + bar) * 1.5, -105); context.lineTo(bar - Math.sin(time * 2 + bar) * 1.5, -5); context.stroke();
      }
      context.strokeStyle = "rgba(255,188,153,0.5)"; context.lineWidth = 1.4;
      context.beginPath(); context.moveTo(-39, -84); context.lineTo(39, -86); context.moveTo(-39, -44); context.lineTo(39, -40); context.stroke();
      context.shadowBlur = 0;
      // 锁链交叉
      context.strokeStyle = "rgba(255,178,143,0.56)"; context.lineWidth = 2.2;
      context.beginPath(); context.moveTo(-34, -92); context.lineTo(34, -22); context.moveTo(34, -92); context.lineTo(-34, -22); context.stroke();
    } else {
      // 旋涡：多层旋转椭圆 + 中心亮核
      var vortex = context.createRadialGradient(0, -55, 1, 0, -55, 58);
      vortex.addColorStop(0, "rgba(236,255,244,0.92)"); vortex.addColorStop(0.24, "rgba(121,246,202,0.74)"); vortex.addColorStop(0.6, "rgba(56,189,164,0.3)"); vortex.addColorStop(1, "rgba(15,55,52,0)");
      context.fillStyle = vortex; context.beginPath(); context.ellipse(0, -55, 42 * progress, 56 * progress, 0, 0, Math.PI * 2); context.fill();
      context.globalCompositeOperation = "lighter";
      for (var ring = 0; ring < 4; ring += 1) {
        context.strokeStyle = ring % 2 ? "rgba(216,255,237,0.78)" : "rgba(86,235,189,0.62)";
        context.lineWidth = 2.4 - ring * 0.3;
        context.beginPath();
        context.ellipse(0, -55, (12 + ring * 9) * progress, (21 + ring * 10) * progress, time * (ring % 2 ? -0.9 : 0.9), ring * 0.6, Math.PI * 2 + ring * 0.6);
        context.stroke();
      }
      // 向上飞散的光点
      for (var mote = 0; mote < 9; mote += 1) {
        var phase = (time * 0.45 + mote * 0.13) % 1;
        context.globalAlpha = (1 - phase) * 0.8;
        context.fillStyle = mote % 2 ? "#e2fff2" : "#7ef0cc";
        context.beginPath(); context.arc(Math.sin(time * 2 + mote) * 28, -12 - phase * 90, 1.2 + (1 - phase) * 1.4, 0, Math.PI * 2); context.fill();
      }
    }
    context.restore();
    // 状态铭牌
    drawGateLabel(context, open ? "逃生通道 · 开启" : "通道封锁", color, -148);
    context.restore();
  };

  // 供 trap-art.js 复用的基础绘制工具（无规则依赖）。
  S.utils = {
    hash: hash, rng: rng, clamp: clamp, mix: mix, rgba: rgba, makeCanvas: makeCanvas,
    roundedRectPath: roundedRectPath, polyPath: polyPath, polyGradient: polyGradient,
    drawBolt: drawBolt, drawBiohazardMark: drawBiohazardMark
  };

  // 接管 Game 原型上的绘制入口（scene-art.js 在 game.js 之后加载）。
  if (TankGame.Game && TankGame.Game.prototype) {
    TankGame.Game.prototype.drawEnemyBase = function (context) { S.drawEnemyBase(this, context); };
    TankGame.Game.prototype.drawEndlessKey = function (context) { S.drawEndlessKey(this, context); };
    TankGame.Game.prototype.drawEndlessEscapeGate = function (context) { S.drawEscapeGate(this, context); };
  }

})(window);
