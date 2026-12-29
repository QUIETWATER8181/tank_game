// 《钢铁征途》2D 无尽重装 · 五环境 21 类机关 M2.5 重绘（2026-12-28 夜班）
// 只替换 SceneArt.trapPainters 的绘制函数：不改触发 / 冷却 / 伤害 / 供电 / 破坏判定。
// 未来科技 6 类 M25 保留在 trap-art.js；本文件只负责其余 21 类。
(function () {
  "use strict";
  var TankGame = window.TankGame = window.TankGame || {};
  var S = TankGame.SceneArt;
  if (!S || !S.trapPainters || !S.utils) { return; }
  var U = S.utils;
  var hash = U.hash, rng = U.rng, clamp = U.clamp, rgba = U.rgba, mix = U.mix;
  var roundedRectPath = U.roundedRectPath, drawBolt = U.drawBolt, drawBiohazardMark = U.drawBiohazardMark;

  var AMBER = [255, 207, 108];
  var GOLD = [255, 218, 130];
  var GREEN = [170, 244, 109];
  var CYAN = [104, 230, 244];
  var RED = [255, 112, 96];
  var ICE = [181, 231, 251];
  var BRASS = "#d4a45c";
  var BRASS_DARK = "#5c3d1c";

  function groundShadow(ctx, x, y, rx, ry, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha === undefined ? 0.4 : alpha;
    ctx.fillStyle = "#020606";
    ctx.beginPath();
    ctx.ellipse(x + rx * 0.08, y + ry * 0.26, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function groundGlow(ctx, x, y, radius, color, alpha) {
    if (!(radius > 0) || !(alpha > 0)) { return; }
    ctx.save();
    var gr = ctx.createRadialGradient(x, y, 1, x, y, radius);
    gr.addColorStop(0, rgba(color, alpha));
    gr.addColorStop(0.55, rgba(color, alpha * 0.42));
    gr.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function stateRing(ctx, x, y, radius, state, color, time, alphaScale) {
    if (!(radius > 0)) { return; }
    var scale = alphaScale === undefined ? 1 : alphaScale;
    ctx.save();
    var ringColor = state === "broken" ? "#807a73" : (state === "warning" ? "#ffd166" : (state === "active" ? rgba(color, 1) : "rgba(208,228,222,0.56)"));
    ctx.globalAlpha = (state === "idle" ? 0.26 : (state === "warning" ? 0.74 : (state === "active" ? 0.78 : 0.38))) * scale;
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = state === "active" ? 2.6 : 1.6;
    if (state === "warning") { ctx.setLineDash([7, 5]); ctx.lineDashOffset = -time * 18; }
    ctx.beginPath();
    ctx.ellipse(x, y + 3, radius, radius * 0.72, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    if (state === "active") {
      ctx.globalAlpha = 0.32 * scale;
      ctx.beginPath();
      ctx.ellipse(x, y + 3, radius * 0.76, radius * 0.55, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (state === "warning") {
      var pulse = 0.6 + Math.sin(time * 8) * 0.24;
      ctx.globalAlpha = pulse * scale;
      ctx.lineWidth = 2;
      for (var tick = 0; tick < 8; tick += 1) {
        var angle = tick * Math.PI / 4;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(angle) * radius * 0.82, y + 3 + Math.sin(angle) * radius * 0.6);
        ctx.lineTo(x + Math.cos(angle) * radius * 0.95, y + 3 + Math.sin(angle) * radius * 0.7);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function billboardAt(ctx, x, y, draw) {
    var lift = TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 0;
    ctx.save();
    ctx.translate(x, y - lift);
    if (TankGame.View && TankGame.View.billboard) { TankGame.View.billboard(ctx); }
    draw(ctx);
    ctx.restore();
  }

  function hazardStrip(ctx, x, y, width, height, color, alpha, spacing) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, width, height);
    ctx.clip();
    ctx.fillStyle = rgba(color, alpha * 0.38);
    ctx.fillRect(x, y, width, height);
    ctx.strokeStyle = rgba(color, alpha);
    ctx.lineWidth = Math.max(2, height * 0.34);
    var step = spacing || 10;
    for (var sx = x - height; sx < x + width + height; sx += step) {
      ctx.beginPath();
      ctx.moveTo(sx, y + height);
      ctx.lineTo(sx + height, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function electricArc(ctx, x1, y1, x2, y2, seed, color, width) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    for (var i = 1; i < 5; i += 1) {
      var t = i / 5;
      var nx = -(y2 - y1), ny = x2 - x1;
      var len = Math.hypot(nx, ny) || 1;
      var jitter = (hash(seed, i, 2901) - 0.5) * 18;
      ctx.lineTo(x1 + (x2 - x1) * t + nx / len * jitter, y1 + (y2 - y1) * t + ny / len * jitter);
    }
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  function smokePuffs(g, x, y, time, count, color, alpha, scale) {
    g.save();
    for (var i = 0; i < count; i += 1) {
      var ph = (time * 0.3 + i * 0.29) % 1;
      g.globalAlpha = (1 - ph) * (alpha === undefined ? 0.26 : alpha);
      g.fillStyle = color || "#7a7469";
      g.beginPath();
      g.arc(x + Math.sin(time * 1.2 + i * 1.9) * 7 * (scale || 1), y - ph * 34 * (scale || 1), (4 + ph * 9) * (scale || 1), 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  function paintFlame(g, x, y, scale, time, seed, colorTop, colorBottom) {
    var sway = Math.sin(time * 7 + seed) * scale * 0.16;
    var h = scale * (1 + Math.sin(time * 9 + seed * 1.7) * 0.08);
    var grad = g.createLinearGradient(x, y, x + sway, y - h);
    grad.addColorStop(0, colorBottom);
    grad.addColorStop(0.55, colorTop);
    grad.addColorStop(1, "rgba(255,230,155,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(x - scale * 0.38, y);
    g.bezierCurveTo(x - scale * 0.52, y - h * 0.42, x + sway - scale * 0.14, y - h * 0.66, x + sway, y - h);
    g.bezierCurveTo(x + sway + scale * 0.24, y - h * 0.62, x + scale * 0.52, y - h * 0.4, x + scale * 0.36, y);
    g.closePath();
    g.fill();
  }

  function rivet(g, x, y, r) {
    g.fillStyle = "rgba(2,7,7,0.88)";
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(232,244,230,0.36)";
    g.beginPath();
    g.arc(x - r * 0.3, y - r * 0.32, Math.max(0.6, r * 0.42), 0, Math.PI * 2);
    g.fill();
  }

  function spark(g, x, y, r, color, alpha) {
    g.save();
    g.globalAlpha = alpha === undefined ? 0.9 : alpha;
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.restore();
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

  // ================================================================ 阴暗地道
  // 地刺：潮湿石板 + 锈铁格栅 + 八根钢刺；预警琥珀、激活危险红、破坏弯刺卡死。
  function drawSpikeTrapM25(ctx, trap, def, state, time, env, p, game) {
    var active = state === "active";
    var warning = state === "warning";
    var broken = state === "broken";
    var radius = def.radius || 48;
    groundShadow(ctx, trap.x, trap.y, radius * 0.98, radius * 0.38, 0.42);
    groundGlow(ctx, trap.x, trap.y, radius * 1.2, active ? RED : (warning ? AMBER : [74, 102, 96]), active ? 0.15 : (warning ? 0.11 : 0.04));
    stateRing(ctx, trap.x, trap.y, radius * (broken ? 0.86 : 1), broken ? "broken" : (warning ? "warning" : (active ? "active" : "idle")), active ? RED : AMBER, time, 0.86);
    ctx.save();
    ctx.translate(trap.x, trap.y);
    // 潮湿石板外圈
    ctx.fillStyle = broken ? "rgba(10,15,13,0.62)" : "rgba(12,26,24,0.48)";
    ctx.beginPath();
    ctx.ellipse(0, 5, radius * 0.96, radius * 0.58, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(130,160,148,0.25)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, 4, radius * 0.9, radius * 0.53, 0, Math.PI * 0.12, Math.PI * 0.86);
    ctx.stroke();
    // 锈铁格栅盘
    var rx = radius * 0.82;
    var ry = radius * 0.5;
    var plate = ctx.createLinearGradient(-rx, -ry, rx, ry);
    if (broken) {
      plate.addColorStop(0, "#434b45"); plate.addColorStop(0.5, "#282e29"); plate.addColorStop(1, "#0d110e");
    } else {
      plate.addColorStop(0, "#7d7862"); plate.addColorStop(0.28, "#4d5145"); plate.addColorStop(0.7, "#26312c"); plate.addColorStop(1, "#0d1513");
    }
    ctx.fillStyle = plate;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(3,8,7,0.9)";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = broken ? "rgba(126,126,108,0.35)" : "rgba(235,212,156,0.32)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx - 4.5, ry - 4.5, 0, Math.PI * 1.04, Math.PI * 1.72);
    ctx.stroke();
    // 内圈与径向格栅
    ctx.strokeStyle = "rgba(5,10,8,0.72)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 0.74, ry * 0.74, 0, 0, Math.PI * 2);
    ctx.stroke();
    for (var spoke = 0; spoke < 8; spoke += 1) {
      var sa = spoke * Math.PI / 4 + Math.PI / 8;
      ctx.strokeStyle = "rgba(5,10,8,0.6)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(sa) * rx * 0.28, Math.sin(sa) * ry * 0.28);
      ctx.lineTo(Math.cos(sa) * rx * 0.98, Math.sin(sa) * ry * 0.98);
      ctx.stroke();
      ctx.strokeStyle = "rgba(210,190,140,0.16)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.cos(sa + 0.05) * rx * 0.32, Math.sin(sa + 0.05) * ry * 0.32);
      ctx.lineTo(Math.cos(sa + 0.05) * rx * 0.95, Math.sin(sa + 0.05) * ry * 0.95);
      ctx.stroke();
    }
    // 锈蚀与苔藓
    for (var rust = 0; rust < 8; rust += 1) {
      var ra = rust * 0.83 + 0.4;
      var rr = radius * (0.28 + hash(rust, trap.column || 0, 3401) * 0.42);
      var rg = ctx.createRadialGradient(Math.cos(ra) * rr, Math.sin(ra) * rr * 0.58, 1, Math.cos(ra) * rr, Math.sin(ra) * rr * 0.58, 11);
      rg.addColorStop(0, "rgba(154,86,38,0.5)");
      rg.addColorStop(1, "rgba(154,86,38,0)");
      ctx.fillStyle = rg;
      ctx.fillRect(Math.cos(ra) * rr - 12, Math.sin(ra) * rr * 0.58 - 12, 24, 24);
    }
    ctx.fillStyle = "rgba(64,92,48,0.48)";
    ctx.beginPath();
    ctx.ellipse(-rx * 0.62, ry * 0.72, 18, 6, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(rx * 0.58, ry * 0.78, 13, 5, 0.3, 0, Math.PI * 2);
    ctx.fill();
    // 八个出刺孔
    for (var hole = 0; hole < 8; hole += 1) {
      var ha = hole * Math.PI / 4;
      var hx = Math.cos(ha) * radius * 0.46;
      var hy = Math.sin(ha) * radius * 0.29;
      ctx.fillStyle = "rgba(1,5,5,0.94)";
      ctx.beginPath();
      ctx.ellipse(hx, hy, 8, 4.8, ha, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = warning ? "rgba(255,214,126,0.88)" : (active ? "rgba(255,150,120,0.85)" : (broken ? "rgba(110,110,100,0.4)" : "rgba(178,160,120,0.42)"));
      ctx.lineWidth = 1.6;
      ctx.stroke();
      if (warning) {
        ctx.fillStyle = "rgba(255,218,138," + (0.32 + Math.sin(time * 10 + hole) * 0.24).toFixed(3) + ")";
        ctx.beginPath();
        ctx.ellipse(hx, hy, 4.8, 2.6, ha, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // 破坏：裂纹 + 被掀起的格栅边
    if (broken) {
      ctx.strokeStyle = "rgba(2,5,4,0.9)";
      ctx.lineWidth = 2;
      [[-30, -8, -12, 4, -18, 18], [8, -20, 20, -4, 14, 12], [24, 6, 34, 18, 26, 26]].forEach(function (c) {
        ctx.beginPath();
        ctx.moveTo(c[0], c[1]);
        ctx.lineTo(c[2], c[3]);
        ctx.lineTo(c[4], c[5]);
        ctx.stroke();
      });
      ctx.strokeStyle = "rgba(176,140,84,0.55)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(8, -20);
      ctx.lineTo(20, -4);
      ctx.lineTo(14, 12);
      ctx.stroke();
    }
    ctx.restore();
    if (!broken) {
      // 立刺：竖立结构走 billboard，四态伸缩
      for (var spike = 0; spike < 8; spike += 1) {
        var angle = spike * Math.PI / 4;
        var sx = trap.x + Math.cos(angle) * radius * 0.46;
        var sy = trap.y + Math.sin(angle) * radius * 0.29;
        var height = active ? 38 + (spike % 3) * 6 : (warning ? 11 : 4);
        billboardAt(ctx, sx, sy, function (g) {
          var width = active ? 7.4 : 4.8;
          var grad = g.createLinearGradient(-width, 0, width, -height);
          grad.addColorStop(0, active ? "#d9ddd2" : "#98a095");
          grad.addColorStop(0.38, active ? "#8e9b92" : "#5b6862");
          grad.addColorStop(0.78, active ? "#c8d2c8" : "#7e8a82");
          grad.addColorStop(1, active ? "#fff6e6" : "#a9b3a8");
          g.fillStyle = grad;
          g.strokeStyle = "rgba(5,10,8,0.86)";
          g.lineWidth = 1.4;
          g.beginPath();
          g.moveTo(-width, 0);
          g.lineTo(-width * 0.42, -height * 0.72);
          g.lineTo(0, -height);
          g.lineTo(width * 0.42, -height * 0.72);
          g.lineTo(width, 0);
          g.closePath();
          g.fill();
          g.stroke();
          // 锈斑与高光
          g.strokeStyle = "rgba(248,255,246,0.62)";
          g.lineWidth = 1.2;
          g.beginPath();
          g.moveTo(-width * 0.26, -height * 0.2);
          g.lineTo(0, -height * 0.88);
          g.stroke();
          g.fillStyle = "rgba(154,86,38,0.38)";
          g.beginPath();
          g.ellipse(width * 0.24, -height * 0.36, width * 0.36, height * 0.14, 0.2, 0, Math.PI * 2);
          g.fill();
          if (active) {
            g.fillStyle = "rgba(255,230,210,0.75)";
            g.beginPath();
            g.arc(width * 0.26, -height * 0.58, 1.3, 0, Math.PI * 2);
            g.fill();
          }
        });
      }
      if (warning) {
        for (var w = 0; w < 4; w += 1) {
          var ph = (time * 1.5 + w * 0.25) % 1;
          spark(ctx, trap.x + Math.sin(w * 2.1 + time * 3) * radius * 0.5, trap.y - ph * 14, 1.2 + (1 - ph), "#ffd78c", (1 - ph) * 0.55);
        }
      }
    } else {
      // 破坏态：弯刺卡在孔里
      [[-radius * 0.46, 0, -0.5, 16], [radius * 0.46, 0, 0.55, 14], [0, -radius * 0.29, 0.2, 12]].forEach(function (sp) {
        billboardAt(ctx, trap.x + sp[0], trap.y + sp[1], function (g) {
          g.rotate(sp[2]);
          g.fillStyle = "#5f6b62";
          g.strokeStyle = "rgba(5,10,8,0.86)";
          g.lineWidth = 1.2;
          g.beginPath();
          g.moveTo(-5, 0);
          g.lineTo(-2, -sp[3] * 0.62);
          g.lineTo(4, -sp[3] * 0.86);
          g.lineTo(3, -sp[3] * 0.28);
          g.lineTo(6, 0);
          g.closePath();
          g.fill();
          g.stroke();
        });
      });
    }
  }

  // 瓦斯桶：锈铁桶 + 黄铜阀 + 绿色观察窗；预警嘶嘶、激活喷气、破坏裂桶余气。
  function drawGasBarrelM25(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var warning = state === "warning";
    var active = state === "active";
    groundShadow(ctx, trap.x, trap.y, 30, 12, 0.48);
    groundGlow(ctx, trap.x, trap.y, broken ? 58 : (warning || active ? 50 : 38), [174, 211, 91], broken ? 0.07 : (warning || active ? 0.12 : 0.05));
    if (broken) { stateRing(ctx, trap.x, trap.y, 44, "broken", [183, 218, 106], time, 0.8); }
    else if (warning) { stateRing(ctx, trap.x, trap.y, 38, "warning", AMBER, time, 0.72); }
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        // 焦黑地坑 + 撕开的桶壳 + 阀盖残件
        var residue = g.createRadialGradient(0, 2, 2, 0, 2, 38);
        residue.addColorStop(0, "rgba(156,222,96,0.34)");
        residue.addColorStop(0.55, "rgba(98,160,66,0.18)");
        residue.addColorStop(1, "rgba(60,110,48,0)");
        g.fillStyle = residue;
        g.beginPath();
        g.ellipse(0, 2, 38, 18, 0, 0, Math.PI * 2);
        g.fill();
        var crater = g.createRadialGradient(0, 2, 2, 0, 2, 34);
        crater.addColorStop(0, "rgba(4,7,4,0.92)");
        crater.addColorStop(0.6, "rgba(18,22,12,0.66)");
        crater.addColorStop(1, "rgba(18,22,12,0)");
        g.fillStyle = crater;
        g.beginPath();
        g.ellipse(0, 2, 34, 14, 0, 0, Math.PI * 2);
        g.fill();
        g.save();
        g.translate(-8, -2);
        g.rotate(-0.26);
        var shell = g.createLinearGradient(-22, -18, 16, 8);
        shell.addColorStop(0, "#b4a678");
        shell.addColorStop(0.5, "#7d7450");
        shell.addColorStop(1, "#342f20");
        g.fillStyle = shell;
        g.strokeStyle = "rgba(201,176,112,0.62)";
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(-24, 2);
        g.lineTo(-18, -18);
        g.lineTo(-7, -12);
        g.lineTo(3, -23);
        g.lineTo(13, -9);
        g.lineTo(23, -15);
        g.lineTo(27, 4);
        g.lineTo(12, 9);
        g.lineTo(-11, 9);
        g.closePath();
        g.fill();
        g.stroke();
        hazardStrip(g, -22, -7, 44, 5, AMBER, 0.62, 7);
        g.strokeStyle = "rgba(26,22,12,0.75)";
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(-16, -12);
        g.lineTo(-2, -3);
        g.lineTo(8, -8);
        g.stroke();
        g.restore();
        g.save();
        g.translate(16, -8);
        g.rotate(0.5);
        g.fillStyle = "#6b5e3c";
        g.strokeStyle = "rgba(222,200,142,0.55)";
        g.lineWidth = 1.3;
        g.beginPath();
        g.moveTo(-9, 0);
        g.lineTo(-5, -9);
        g.lineTo(7, -7);
        g.lineTo(10, 2);
        g.closePath();
        g.fill();
        g.stroke();
        g.restore();
        // 破裂的阀件
        g.fillStyle = "#7d7a5e";
        g.beginPath();
        g.ellipse(-16, 8, 5, 2.6, 0.2, 0, Math.PI * 2);
        g.fill();
        smokePuffs(g, 4, -12, time, 5, "#9dbd6a", 0.24, 0.9);
        return;
      }
      // 桶体
      var half = 19;
      var top = -72;
      var bottom = 0;
      var body = g.createLinearGradient(-half, 0, half, 0);
      body.addColorStop(0, "#aaa471");
      body.addColorStop(0.18, "#85845c");
      body.addColorStop(0.5, "#5e6345");
      body.addColorStop(0.82, "#3a402d");
      body.addColorStop(1, "#1c2118");
      g.fillStyle = body;
      g.strokeStyle = "rgba(8,12,8,0.9)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(-half, bottom - 5);
      g.lineTo(-half, top + 7);
      g.quadraticCurveTo(-half, top, -half * 0.72, top);
      g.lineTo(half * 0.72, top);
      g.quadraticCurveTo(half, top, half, top + 7);
      g.lineTo(half, bottom - 5);
      g.quadraticCurveTo(half, bottom + 2, half * 0.72, bottom + 2);
      g.lineTo(-half * 0.72, bottom + 2);
      g.quadraticCurveTo(-half, bottom + 2, -half, bottom - 5);
      g.closePath();
      g.fill();
      g.stroke();
      // 顶盖
      var lid = g.createLinearGradient(-half, top, half, top + 10);
      lid.addColorStop(0, "#c2b77f");
      lid.addColorStop(0.5, "#8a8559");
      lid.addColorStop(1, "#45462f");
      g.fillStyle = lid;
      g.beginPath();
      g.ellipse(0, top + 3, half, 6.4, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(242,229,164,0.45)";
      g.lineWidth = 1.4;
      g.stroke();
      g.fillStyle = "#2a2f20";
      g.beginPath();
      g.ellipse(0, top + 3, half * 0.62, 3.4, 0, 0, Math.PI * 2);
      g.fill();
      // 黄铜箍带（三道）
      [-58, -37, -16].forEach(function (ry) {
        g.strokeStyle = "rgba(34,25,12,0.86)";
        g.lineWidth = 5.6;
        g.beginPath();
        g.ellipse(0, ry, half + 0.8, 5, 0, 0, Math.PI * 2);
        g.stroke();
        g.strokeStyle = "#c79a52";
        g.lineWidth = 3.4;
        g.beginPath();
        g.ellipse(0, ry, half + 0.8, 5, 0, 0, Math.PI * 2);
        g.stroke();
        g.strokeStyle = "rgba(255,238,190,0.55)";
        g.lineWidth = 1.1;
        g.beginPath();
        g.ellipse(0, ry, half + 0.8, 5, 0, Math.PI * 1.05, Math.PI * 1.55);
        g.stroke();
        rivet(g, -half + 1, ry, 1.8);
        rivet(g, half - 1, ry, 1.8);
      });
      // 绿色观察窗
      g.save();
      g.shadowColor = warning || active ? "rgba(170,255,110,0.95)" : "rgba(130,210,90,0.6)";
      g.shadowBlur = warning || active ? 14 : 7;
      var win = g.createRadialGradient(-3, -37, 1, 0, -33, 13);
      win.addColorStop(0, "#e8ffb8");
      win.addColorStop(0.4, "#9fe06e");
      win.addColorStop(0.82, "#3b7a3b");
      win.addColorStop(1, "#172c18");
      g.fillStyle = win;
      g.beginPath();
      g.ellipse(0, -33, 10.5, 9.5, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
      g.strokeStyle = "#7d6a3d";
      g.lineWidth = 3;
      g.beginPath();
      g.ellipse(0, -33, 10.5, 9.5, 0, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = "rgba(255,244,194,0.5)";
      g.lineWidth = 1;
      g.beginPath();
      g.ellipse(0, -33, 10.5, 9.5, 0, Math.PI * 1.05, Math.PI * 1.55);
      g.stroke();
      // 观察窗内气泡
      for (var b = 0; b < 3; b += 1) {
        var bp = (time * (warning || active ? 0.9 : 0.4) + b * 0.3) % 1;
        g.strokeStyle = "rgba(232,255,180," + (0.3 + (1 - bp) * 0.4).toFixed(3) + ")";
        g.lineWidth = 1;
        g.beginPath();
        g.arc(-4 + b * 4, -28 - bp * 9, 1.2 + bp, 0, Math.PI * 2);
        g.stroke();
      }
      // 警示菱形
      g.fillStyle = "rgba(30,32,18,0.72)";
      g.beginPath();
      g.moveTo(0, -61);
      g.lineTo(9, -51);
      g.lineTo(0, -41);
      g.lineTo(-9, -51);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(232,216,126,0.6)";
      g.lineWidth = 1.3;
      g.stroke();
      g.fillStyle = "#e6d47e";
      g.beginPath();
      g.arc(0, -52, 2.2, 0, Math.PI * 2);
      g.fill();
      g.fillRect(-1, -50, 2, 5);
      // 黄铜阀 / 压力表
      g.fillStyle = BRASS_DARK;
      g.fillRect(-4.5, top - 13, 9, 16);
      g.fillStyle = BRASS;
      g.fillRect(-3.4, top - 12, 6.8, 15);
      g.strokeStyle = "rgba(38,25,10,0.8)";
      g.lineWidth = 1.2;
      g.strokeRect(-3.4, top - 12, 6.8, 15);
      g.save();
      g.translate(0, top - 15);
      g.rotate(warning ? Math.sin(time * 16) * 0.18 : 0);
      g.fillStyle = "#b98d4c";
      g.strokeStyle = "rgba(50,34,14,0.85)";
      g.lineWidth = 1.3;
      g.beginPath();
      g.ellipse(0, 0, 9, 5, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = "#e7cd93";
      g.beginPath();
      g.arc(0, -2, 2.4, 0, Math.PI * 2);
      g.fill();
      g.restore();
      // 侧管
      g.strokeStyle = "rgba(12,18,11,0.9)";
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(half - 2, -48);
      g.bezierCurveTo(half + 12, -46, half + 4, -30, half + 14, -24);
      g.stroke();
      g.strokeStyle = "rgba(211,164,92,0.55)";
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(half - 2, -49);
      g.bezierCurveTo(half + 12, -47, half + 4, -31, half + 14, -25);
      g.stroke();
      // 桶身高光与锈斑
      g.strokeStyle = "rgba(246,236,178,0.3)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(-half + 4, -64);
      g.lineTo(-half + 4, -8);
      g.stroke();
      for (var rust = 0; rust < 7; rust += 1) {
        g.fillStyle = "rgba(138,78,36," + (0.2 + (rust % 3) * 0.08).toFixed(3) + ")";
        g.beginPath();
        g.ellipse(-half + 6 + (rust * 5) % 26, -56 + rust * 5, 3.2, 5.4, rust, 0, Math.PI * 2);
        g.fill();
      }
      // 预警：阀口嘶嘶绿气；激活：侧喷
      if (warning || active) {
        var jet = active ? 22 : 10;
        for (var j = 0; j < 4; j += 1) {
          var jp = (time * 1.5 + j * 0.24) % 1;
          g.globalAlpha = (1 - jp) * (active ? 0.5 : 0.34);
          g.fillStyle = "#c7f58e";
          g.beginPath();
          g.arc((active ? 6 : 0) + jp * jet + Math.sin(j * 2.2) * 4, top - 15 - jp * 14, 2.4 + jp * 5, 0, Math.PI * 2);
          g.fill();
        }
        g.globalAlpha = 1;
      }
    });
  }

  // ================================================================ 云端海洋
  // 雷云：体积云团 + 黄铜引雷针 / 罗盘环 + 内部电弧；预警向目标落雷，破坏散云。
  function drawThunderCloudM25(ctx, trap, def, state, time, env, p, game) {
    var warning = state === "warning";
    var active = state === "active";
    var broken = state === "broken";
    var radius = def.radius || 80;
    var targetX = trap.targetX === undefined ? trap.x : trap.targetX;
    var targetY = trap.targetY === undefined ? trap.y : trap.targetY;
    groundShadow(ctx, trap.x, trap.y, 48, 17, 0.3);
    groundGlow(ctx, trap.x, trap.y, warning || active ? radius * 1.1 : 48, warning || active ? GOLD : [126, 172, 205], broken ? 0.03 : (warning || active ? 0.16 : 0.05));
    if (broken) {
      stateRing(ctx, trap.x, trap.y, 40, "broken", [142, 170, 190], time, 0.7);
      // 散云：几缕薄雾与熄灭的铜针
      billboardAt(ctx, trap.x, trap.y - 24, function (g) {
        for (var i = 0; i < 6; i += 1) {
          var a = i * 1.1 + 0.4;
          var dist = 12 + i * 7;
          var gr = g.createRadialGradient(Math.cos(a) * dist, Math.sin(a) * dist * 0.5, 1, Math.cos(a) * dist, Math.sin(a) * dist * 0.5, 16);
          gr.addColorStop(0, "rgba(170,196,214,0.26)");
          gr.addColorStop(1, "rgba(100,130,155,0)");
          g.fillStyle = gr;
          g.beginPath();
          g.arc(Math.cos(a) * dist, Math.sin(a) * dist * 0.5, 16, 0, Math.PI * 2);
          g.fill();
        }
        g.strokeStyle = "rgba(196,154,88,0.55)";
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(-8, 12);
        g.lineTo(-22, 28);
        g.stroke();
        g.beginPath();
        g.moveTo(4, 10);
        g.lineTo(12, 30);
        g.stroke();
        g.fillStyle = "rgba(255,170,100,0.55)";
        g.beginPath();
        g.arc(-2, 6, 2.2, 0, Math.PI * 2);
        g.fill();
      });
      return;
    }
    // 黄铜罗盘环（悬浮在云底）
    billboardAt(ctx, trap.x, trap.y - 24, function (g) {
      g.save();
      g.globalAlpha = warning || active ? 0.86 : 0.58;
      g.strokeStyle = BRASS;
      g.lineWidth = 3.2;
      g.beginPath();
      g.ellipse(0, 0, 34, 11, 0, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = "rgba(255,236,185,0.55)";
      g.lineWidth = 1.2;
      g.beginPath();
      g.ellipse(0, 0, 34, 11, 0, Math.PI * 1.05, Math.PI * 1.55);
      g.stroke();
      g.strokeStyle = "rgba(52,35,16,0.8)";
      g.lineWidth = 1.8;
      g.beginPath();
      g.ellipse(0, 0, 26, 8, 0, 0, Math.PI * 2);
      g.stroke();
      for (var tick = 0; tick < 8; tick += 1) {
        var ta = tick * Math.PI / 4;
        g.beginPath();
        g.moveTo(Math.cos(ta) * 27, Math.sin(ta) * 8);
        g.lineTo(Math.cos(ta) * 32, Math.sin(ta) * 10);
        g.stroke();
      }
      g.restore();
    });
    // 云体
    billboardAt(ctx, trap.x, trap.y - 56, function (g) {
      var drift = Math.sin(time * 0.8 + trap.x * 0.01) * 5;
      g.translate(drift, warning || active ? Math.sin(time * 16) * 0.8 : 0);
      var puffs = [
        [-38, 4, 22], [-24, -9, 29], [0, -18, 34], [24, -10, 30], [41, 3, 23],
        [8, 12, 30], [-17, 14, 25], [27, 14, 23], [-5, -2, 32]
      ];
      var lit = warning || active;
      puffs.forEach(function (puff, index) {
        var gr = g.createRadialGradient(puff[0] - puff[2] * 0.32, puff[1] - puff[2] * 0.45, puff[2] * 0.1, puff[0], puff[1], puff[2] * 1.16);
        if (lit) {
          gr.addColorStop(0, index % 3 === 0 ? "rgba(255,252,232,0.98)" : "rgba(232,244,246,0.97)");
          gr.addColorStop(0.5, "rgba(150,178,198,0.96)");
          gr.addColorStop(1, "rgba(68,92,116,0.86)");
        } else {
          gr.addColorStop(0, index % 3 === 0 ? "rgba(176,204,222,0.96)" : "rgba(132,162,184,0.95)");
          gr.addColorStop(0.5, "rgba(72,100,126,0.94)");
          gr.addColorStop(1, "rgba(28,50,72,0.82)");
        }
        g.fillStyle = gr;
        g.beginPath();
        g.arc(puff[0], puff[1], puff[2], 0, Math.PI * 2);
        g.fill();
      });
      // 云底阴影与受光
      g.fillStyle = "rgba(16,34,52,0.36)";
      g.beginPath();
      g.ellipse(4, 22, 48, 12, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(235,250,255,0.24)";
      g.lineWidth = 2;
      g.beginPath();
      g.arc(0, -12, 40, Math.PI * 1.1, Math.PI * 1.72);
      g.stroke();
      // 内部电弧
      if (lit || Math.sin(time * 2.2) > 0.56) {
        electricArc(g, -28, 2, 12, -9, Math.floor(time * 13), "rgba(255,246,184,0.92)", 2.4);
        electricArc(g, 5, -13, 32, 12, Math.floor(time * 13) + 4, "rgba(218,244,255,0.85)", 1.8);
        electricArc(g, -16, 14, -4, -20, Math.floor(time * 15) + 7, "rgba(255,236,160,0.6)", 1.4);
        g.save();
        g.shadowColor = "#ffe66d";
        g.shadowBlur = 18;
        g.fillStyle = "rgba(255,248,190,0.85)";
        g.beginPath();
        g.arc(0, 0, 4.5, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      // 黄铜引雷针（穿过云底）
      g.strokeStyle = "rgba(58,38,16,0.9)";
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(0, 16);
      g.lineTo(0, 62);
      g.stroke();
      g.strokeStyle = BRASS;
      g.lineWidth = 3.6;
      g.beginPath();
      g.moveTo(0, 16);
      g.lineTo(0, 62);
      g.stroke();
      g.strokeStyle = "rgba(255,238,190,0.6)";
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(-1, 18);
      g.lineTo(-1, 58);
      g.stroke();
      g.fillStyle = BRASS;
      g.beginPath();
      g.moveTo(0, 74);
      g.lineTo(6, 60);
      g.lineTo(-6, 60);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(58,38,16,0.85)";
      g.lineWidth = 1.4;
      g.stroke();
      // 预警雨丝
      if (warning || active) {
        g.strokeStyle = "rgba(192,224,244,0.46)";
        g.lineWidth = 1.4;
        for (var rain = 0; rain < 10; rain += 1) {
          var rx = -36 + rain * 8;
          var ry = 28 + ((time * 46 + rain * 7) % 28);
          g.beginPath();
          g.moveTo(rx, ry);
          g.lineTo(rx - 4, ry + 10);
          g.stroke();
        }
      }
    });
    if (warning || active) {
      groundGlow(ctx, targetX, targetY, radius * 1.18, AMBER, active ? 0.2 : 0.12);
      stateRing(ctx, targetX, targetY, radius, active ? "active" : "warning", AMBER, time);
      var progress = clamp(1 - (trap.warningTimer || 0) / Math.max(0.01, def.warning || 1), 0, 1);
      ctx.save();
      ctx.strokeStyle = "rgba(255,244,173,0.88)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(targetX, targetY, radius * 0.7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
      ctx.stroke();
      ctx.restore();
      electricArc(ctx, trap.x, trap.y - 82, targetX, targetY, Math.floor(time * 16), "rgba(255,242,161,0.62)", active ? 3.2 : 1.8);
      if (active) { electricArc(ctx, trap.x - 10, trap.y - 74, targetX - 18, targetY + 10, Math.floor(time * 18) + 3, "rgba(220,246,255,0.55)", 1.8); }
    }
  }

  // 漩涡：天空 / 海面旋涡 + 白蓝水纹 + 黄铜边界；预警加速，激活深涡，破坏平息。
  function drawWhirlpoolM25(ctx, trap, def, state, time, env, p, game) {
    var radius = def.radius || 100;
    var broken = state === "broken";
    var warning = state === "warning";
    var active = state === "active";
    groundGlow(ctx, trap.x, trap.y, radius * 1.06, [84, 190, 230], broken ? 0.03 : (active ? 0.2 : 0.14));
    ctx.save();
    ctx.translate(trap.x, trap.y);
    // 黄铜边界环
    ctx.strokeStyle = broken ? "rgba(112,108,96,0.5)" : "rgba(206,164,94,0.82)";
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 0.98, radius * 0.66, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = broken ? "rgba(170,170,150,0.22)" : "rgba(255,232,170,0.48)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 0.98, radius * 0.66, 0, Math.PI * 1.05, Math.PI * 1.55);
    ctx.stroke();
    if (!broken) {
      for (var riv = 0; riv < 16; riv += 1) {
        var ra = riv * Math.PI / 8;
        rivet(ctx, Math.cos(ra) * radius * 0.94, Math.sin(ra) * radius * 0.63, 1.8);
      }
    } else {
      // 破口
      ctx.strokeStyle = "rgba(20,30,36,0.9)";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(0, 0, radius * 0.98, radius * 0.66, 0, Math.PI * 0.15, Math.PI * 0.36);
      ctx.stroke();
    }
    // 水面底色
    var water = ctx.createRadialGradient(-radius * 0.22, -radius * 0.18, 2, 0, 0, radius);
    if (broken) {
      water.addColorStop(0, "rgba(70,96,104,0.5)");
      water.addColorStop(0.6, "rgba(38,66,78,0.4)");
      water.addColorStop(1, "rgba(30,60,74,0)");
    } else {
      water.addColorStop(0, "rgba(4,26,48,0.94)");
      water.addColorStop(0.3, "rgba(14,74,112,0.8)");
      water.addColorStop(0.66, "rgba(46,137,178,0.56)");
      water.addColorStop(1, "rgba(120,205,235,0)");
    }
    ctx.fillStyle = water;
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 0.92, radius * 0.61, 0, 0, Math.PI * 2);
    ctx.fill();
    if (!broken) {
      var spin = warning ? 1.55 : (active ? 1.25 : 0.72);
      // 多层旋臂（粗细渐变，外圈白沫）
      for (var layer = 0; layer < 2; layer += 1) {
        for (var arm = 0; arm < 6; arm += 1) {
          var base = arm * Math.PI / 3 + time * spin * (layer ? -0.72 : 0.82);
          ctx.strokeStyle = layer ? "rgba(224,250,255,0.58)" : (arm % 2 ? "rgba(194,241,253,0.66)" : "rgba(92,202,236,0.66)");
          ctx.lineWidth = layer ? 1.8 : 3.4;
          ctx.beginPath();
          for (var step = 0; step <= 24; step += 1) {
            var t = step / 24;
            var angle = base + t * (2.1 + layer * 0.5);
            var rr = radius * (0.9 - t * (layer ? 0.5 : 0.84));
            var px = Math.cos(angle) * rr;
            var py = Math.sin(angle) * rr * 0.64;
            if (step === 0) { ctx.moveTo(px, py); } else { ctx.lineTo(px, py); }
          }
          ctx.stroke();
        }
      }
      // 中心深涡
      var core = ctx.createRadialGradient(0, 0, 1, 0, 0, radius * 0.26);
      core.addColorStop(0, "rgba(1,10,24,0.96)");
      core.addColorStop(0.55, "rgba(3,26,48,0.82)");
      core.addColorStop(1, "rgba(8,50,80,0)");
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.ellipse(0, 0, radius * 0.3, radius * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(222,250,255,0.62)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, radius * 0.22, radius * 0.14, 0, time * 2.4, time * 2.4 + Math.PI * 1.2);
      ctx.stroke();
      // 白沫 / 水珠
      for (var foam = 0; foam < 16; foam += 1) {
        var fa = foam * 0.55 + time * (0.7 + (foam % 3) * 0.2);
        var fr = radius * (0.22 + (foam % 5) * 0.14);
        ctx.fillStyle = "rgba(230,251,255," + (0.2 + (foam % 3) * 0.12).toFixed(3) + ")";
        ctx.beginPath();
        ctx.ellipse(Math.cos(fa) * fr, Math.sin(fa) * fr * 0.64, 3.8, 1.4, fa, 0, Math.PI * 2);
        ctx.fill();
      }
      // 激活时中心微光 / 警示
      if (active || warning) {
        ctx.strokeStyle = warning ? "rgba(255,220,140,0.72)" : "rgba(159,232,255,0.7)";
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.ellipse(0, 0, radius * 0.68, radius * 0.43, 0, -time * 1.6, -time * 1.6 + Math.PI * 0.85);
        ctx.stroke();
      }
    } else {
      // 平息后的浅水 / 碎沫
      ctx.strokeStyle = "rgba(190,222,230,0.36)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, radius * 0.4, radius * 0.24, 0, 0.2, Math.PI * 1.1);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, 4, radius * 0.18, radius * 0.1, 0, 0, Math.PI * 1.4);
      ctx.stroke();
      for (var foam2 = 0; foam2 < 6; foam2 += 1) {
        ctx.fillStyle = "rgba(208,238,245,0.32)";
        ctx.beginPath();
        ctx.arc(-radius * 0.4 + foam2 * radius * 0.16, radius * 0.2 - (foam2 % 2) * 6, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    stateRing(ctx, trap.x, trap.y, radius, broken ? "broken" : (warning ? "warning" : (active ? "active" : "idle")), CYAN, time, 0.8);
  }

  // 狂风带：云纹风带 + 白色气流线 + 风羽 / 风向标；预警 / 激活增强，破坏平息。
  function drawWindZoneM25(ctx, trap, def, state, time, env, p, game) {
    var disabled = state === "broken";
    var warning = state === "warning";
    var active = state === "active";
    var zone = trap.zone || { x: trap.x - 80, y: trap.y - 35, width: 160, height: 70 };
    var cx = zone.x + zone.width / 2, cy = zone.y + zone.height / 2;
    var angle = trap.angle || 0;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    var w = zone.width, h = zone.height;
    // 风带底：云纹半透明带
    var grad = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    grad.addColorStop(0, disabled ? "rgba(120,130,130,0.06)" : "rgba(210,244,255,0.12)");
    grad.addColorStop(0.5, disabled ? "rgba(110,120,120,0.14)" : "rgba(176,235,250,0.24)");
    grad.addColorStop(1, disabled ? "rgba(100,110,110,0.05)" : "rgba(150,222,242,0.08)");
    roundedRectPath(ctx, -w / 2, -h / 2, w, h, 20);
    ctx.fillStyle = grad;
    ctx.fill();
    // 黄铜端头压条
    ctx.strokeStyle = disabled ? "rgba(120,120,110,0.35)" : "rgba(206,164,94,0.78)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 10, -h / 2 + 5);
    ctx.lineTo(-w / 2 + 10, h / 2 - 5);
    ctx.moveTo(w / 2 - 10, -h / 2 + 5);
    ctx.lineTo(w / 2 - 10, h / 2 - 5);
    ctx.stroke();
    ctx.strokeStyle = disabled ? "rgba(130,140,140,0.3)" : "rgba(218,248,255,0.56)";
    ctx.lineWidth = 1.8;
    ctx.setLineDash([10, 8]);
    ctx.lineDashOffset = -time * 24;
    roundedRectPath(ctx, -w / 2, -h / 2, w, h, 18);
    ctx.stroke();
    ctx.setLineDash([]);
    if (!disabled) {
      var speed = warning ? 1.8 : (active ? 1.55 : 1.1);
      // 多条气流线 + 卷云尾
      for (var line = 0; line < 9; line += 1) {
        var lane = -h * 0.38 + line * h * 0.095;
        var phase = ((time * speed * (0.9 + line * 0.05) + line * 0.13) % 1);
        var startX = -w / 2 + phase * (w + 50) - 40;
        ctx.strokeStyle = line % 2 ? "rgba(238,252,255,0.68)" : "rgba(150,230,248,0.58)";
        ctx.lineWidth = line % 3 === 0 ? 2.6 : 1.6;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(startX, lane);
        ctx.bezierCurveTo(startX + 18, lane - 9, startX + 34, lane + 8, startX + 60, lane - 1);
        ctx.stroke();
        if (line % 2 === 0) {
          ctx.strokeStyle = "rgba(230,250,255,0.46)";
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(startX + 62, lane - 2, 5, Math.PI * 0.1, Math.PI * 1.2);
          ctx.stroke();
        }
      }
      // 风羽 / 风向标：中心三角翼
      for (var feather = 0; feather < 3; feather += 1) {
        var fx = -w * 0.28 + feather * w * 0.28 + Math.sin(time * 1.8 + feather) * 7;
        ctx.strokeStyle = "rgba(236,252,255,0.82)";
        ctx.fillStyle = "rgba(236,252,255,0.32)";
        ctx.lineWidth = 3;
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(fx - 10, -11);
        ctx.lineTo(fx + 8, 0);
        ctx.lineTo(fx - 10, 11);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(fx - 8, -8);
        ctx.lineTo(fx + 5, 0);
        ctx.lineTo(fx - 8, 8);
        ctx.closePath();
        ctx.fill();
      }
      // 被卷起的云絮 / 叶片
      for (var leaf = 0; leaf < 4; leaf += 1) {
        var lp = (time * 0.5 + leaf * 0.27) % 1;
        var lx = -w / 2 + lp * (w + 40) - 20;
        var ly = -h * 0.2 + Math.sin(time * 3 + leaf) * h * 0.22;
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(time * 3 + leaf);
        ctx.fillStyle = leaf % 2 ? "rgba(206,238,190,0.6)" : "rgba(238,252,255,0.55)";
        ctx.beginPath();
        ctx.ellipse(0, 0, 5, 2.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      if (warning || active) {
        ctx.strokeStyle = warning ? "rgba(255,222,150,0.62)" : "rgba(180,244,255,0.65)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 0, w * 0.36, h * 0.3, 0, -time * 1.2, -time * 1.2 + Math.PI * 0.9);
        ctx.stroke();
      }
    } else {
      // 破坏：残风、断羽
      ctx.strokeStyle = "rgba(160,176,182,0.34)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-w * 0.3, -6);
      ctx.quadraticCurveTo(-w * 0.1, 8, w * 0.08, -2);
      ctx.stroke();
      ctx.strokeStyle = "rgba(206,164,94,0.55)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-w * 0.12, 12);
      ctx.lineTo(-w * 0.02, 24);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ================================================================ 寒霜前哨
  // 冰面：冰封甲板 + 冰裂 / 霜花 / 高光；预警冷光，破坏融水碎冰。
  function drawIcePatchM25(ctx, trap, def, state, time, env, p, game) {
    var radius = def.radius || 90;
    var broken = state === "broken";
    var warning = state === "warning";
    var active = state === "active";
    groundGlow(ctx, trap.x, trap.y, radius * 1.04, [173, 230, 251], broken ? 0.03 : (warning || active ? 0.19 : 0.13));
    ctx.save();
    ctx.translate(trap.x, trap.y);
    // 冰面不规则外沿
    var pts = [];
    for (var i = 0; i < 22; i += 1) {
      var a = i * Math.PI / 11;
      var r = radius * (0.75 + hash(i, 3, 5101) * 0.2);
      pts.push([Math.cos(a) * r, Math.sin(a) * r * 0.65]);
    }
    var ice = ctx.createLinearGradient(-radius * 0.7, -radius * 0.45, radius * 0.7, radius * 0.45);
    if (broken) {
      ice.addColorStop(0, "rgba(150,190,205,0.4)");
      ice.addColorStop(0.4, "rgba(94,146,168,0.34)");
      ice.addColorStop(1, "rgba(40,82,104,0.24)");
    } else {
      ice.addColorStop(0, "rgba(238,252,255,0.66)");
      ice.addColorStop(0.28, "rgba(170,232,250,0.56)");
      ice.addColorStop(0.64, "rgba(86,174,212,0.5)");
      ice.addColorStop(1, "rgba(26,80,116,0.38)");
    }
    ctx.fillStyle = ice;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    pts.slice(1).forEach(function (pt) { ctx.lineTo(pt[0], pt[1]); });
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = broken ? "rgba(180,214,224,0.36)" : "rgba(228,250,255,0.8)";
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.strokeStyle = "rgba(10,42,64,0.5)";
    ctx.lineWidth = 2;
    ctx.stroke();
    if (!broken) {
      // 冰面多边形切面
      for (var facet = 0; facet < 8; facet += 1) {
        var fa = facet * 0.8 + 0.2;
        var fx = Math.cos(fa) * radius * 0.48;
        var fy = Math.sin(fa) * radius * 0.31;
        ctx.fillStyle = facet % 2 ? "rgba(255,255,255,0.07)" : "rgba(16,70,100,0.08)";
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(fx, fy);
        ctx.lineTo(fx * 0.72 + Math.cos(fa + 0.5) * radius * 0.24, fy * 0.72 + Math.sin(fa + 0.5) * radius * 0.16);
        ctx.closePath();
        ctx.fill();
      }
      // 主冰裂
      ctx.strokeStyle = "rgba(244,254,255,0.75)";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-radius * 0.54, -radius * 0.08);
      ctx.lineTo(-radius * 0.18, -radius * 0.23);
      ctx.lineTo(radius * 0.04, radius * 0.03);
      ctx.lineTo(radius * 0.34, -radius * 0.19);
      ctx.lineTo(radius * 0.6, radius * 0.08);
      ctx.moveTo(radius * 0.04, radius * 0.03);
      ctx.lineTo(radius * 0.15, radius * 0.32);
      ctx.lineTo(radius * 0.43, radius * 0.4);
      ctx.moveTo(-radius * 0.18, -radius * 0.23);
      ctx.lineTo(-radius * 0.26, -radius * 0.4);
      ctx.stroke();
      ctx.strokeStyle = "rgba(18,66,96,0.55)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-radius * 0.52, -radius * 0.06);
      ctx.lineTo(-radius * 0.18, -radius * 0.21);
      ctx.lineTo(radius * 0.04, radius * 0.05);
      ctx.stroke();
      // 高光斜纹
      for (var glint = 0; glint < 5; glint += 1) {
        var gx = -radius * 0.56 + glint * radius * 0.22;
        var ggrad = ctx.createLinearGradient(gx, -radius * 0.32, gx + 36, radius * 0.1);
        ggrad.addColorStop(0, "rgba(255,255,255,0)");
        ggrad.addColorStop(0.5, "rgba(248,255,255,0.46)");
        ggrad.addColorStop(1, "rgba(255,255,255,0)");
        ctx.strokeStyle = ggrad;
        ctx.lineWidth = 4 + glint * 0.5;
        ctx.beginPath();
        ctx.moveTo(gx, -radius * 0.28);
        ctx.lineTo(gx + 30, radius * 0.07);
        ctx.stroke();
      }
      // 霜花
      for (var crystal = 0; crystal < 9; crystal += 1) {
        var ca = crystal * 0.76 + 0.4;
        var cr = radius * (0.78 + hash(crystal, 4, 5102) * 0.08);
        var cx = Math.cos(ca) * cr, cy = Math.sin(ca) * cr * 0.65;
        ctx.strokeStyle = "rgba(246,254,255,0.72)";
        ctx.lineWidth = 1.2;
        for (var arm = 0; arm < 3; arm += 1) {
          var aa = arm * Math.PI / 3 + crystal * 0.2;
          ctx.beginPath();
          ctx.moveTo(cx - Math.cos(aa) * 4, cy - Math.sin(aa) * 4);
          ctx.lineTo(cx + Math.cos(aa) * 4, cy + Math.sin(aa) * 4);
          ctx.stroke();
        }
      }
      // 预警 / 激活冷光
      if (warning || active) {
        ctx.strokeStyle = warning ? "rgba(255,222,150,0.65)" : "rgba(200,246,255,0.8)";
        ctx.lineWidth = 2.2;
        ctx.setLineDash(warning ? [7, 6] : []);
        ctx.lineDashOffset = -time * 18;
        ctx.beginPath();
        ctx.ellipse(0, 0, radius * 0.62, radius * 0.4, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else {
      // 融水 + 碎冰
      var melt = ctx.createRadialGradient(-radius * 0.1, -radius * 0.08, 2, 0, 0, radius * 0.86);
      melt.addColorStop(0, "rgba(102,150,170,0.46)");
      melt.addColorStop(0.6, "rgba(52,96,116,0.3)");
      melt.addColorStop(1, "rgba(32,70,90,0)");
      ctx.fillStyle = melt;
      ctx.beginPath();
      ctx.ellipse(0, 2, radius * 0.76, radius * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
      for (var shard = 0; shard < 8; shard += 1) {
        var sa = shard * 0.78 + 0.4;
        var sx = Math.cos(sa) * radius * (0.34 + (shard % 3) * 0.12);
        var sy = Math.sin(sa) * radius * (0.2 + (shard % 3) * 0.08);
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(sa * 1.3);
        var sg = ctx.createLinearGradient(-7, -4, 7, 4);
        sg.addColorStop(0, "rgba(238,252,255,0.9)");
        sg.addColorStop(1, "rgba(92,164,196,0.8)");
        ctx.fillStyle = sg;
        ctx.strokeStyle = "rgba(236,252,255,0.7)";
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(-8, 2);
        ctx.lineTo(-3, -7);
        ctx.lineTo(5, -4);
        ctx.lineTo(8, 4);
        ctx.lineTo(0, 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
    stateRing(ctx, trap.x, trap.y, radius, broken ? "broken" : (warning ? "warning" : (active ? "active" : "idle")), ICE, time, 0.76);
  }

  // 冰锥：顶部冰棱 + 冰封钢梁；预警冰裂抖动 / 落锥，破坏碎冰。
  function drawIcicleM25(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var warning = state === "warning";
    var active = state === "active";
    groundShadow(ctx, trap.x, trap.y, 28, 11, 0.36);
    groundGlow(ctx, trap.x, trap.y, 38, ICE, broken ? 0.02 : (warning || active ? 0.14 : 0.07));
    ctx.save();
    ctx.fillStyle = broken ? "rgba(100,124,136,0.34)" : "rgba(194,238,250,0.34)";
    ctx.beginPath();
    ctx.ellipse(trap.x, trap.y + 1, 25, 10, 0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(238,253,255,0.5)";
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.restore();
    if (warning || active) {
      var tx = trap.targetX === undefined ? trap.x : trap.targetX;
      var ty = trap.targetY === undefined ? trap.y : trap.targetY;
      groundGlow(ctx, tx, ty, (def.radius || 45) * 1.1, ICE, 0.13);
      stateRing(ctx, tx, ty, def.radius || 45, active ? "active" : "warning", ICE, time);
      var progress = clamp(1 - (trap.warningTimer || 0) / Math.max(0.01, def.warning || 0.8), 0, 1);
      billboardAt(ctx, tx, ty, function (g) {
        g.save();
        g.translate(0, -32 - (1 - progress) * 48);
        g.rotate(0.16);
        var fg = g.createLinearGradient(-6, 0, 6, 0);
        fg.addColorStop(0, "rgba(250,255,255,0.98)");
        fg.addColorStop(0.5, "rgba(155,228,251,0.94)");
        fg.addColorStop(1, "rgba(62,146,192,0.92)");
        g.fillStyle = fg;
        g.strokeStyle = "rgba(236,252,255,0.82)";
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(0, -20);
        g.lineTo(7, -2);
        g.lineTo(3, 18);
        g.lineTo(-5, 16);
        g.lineTo(-8, -2);
        g.closePath();
        g.fill();
        g.stroke();
        g.strokeStyle = "rgba(255,255,255,0.6)";
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(-1, -16);
        g.lineTo(-2, 12);
        g.stroke();
        g.restore();
      });
    }
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        // 碎冰堆与折断的冰锥
        g.fillStyle = "rgba(168,220,240,0.62)";
        g.strokeStyle = "rgba(238,253,255,0.6)";
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(-22, 1);
        g.lineTo(-12, -12);
        g.lineTo(-3, -5);
        g.lineTo(6, -15);
        g.lineTo(18, -7);
        g.lineTo(24, 1);
        g.lineTo(8, 6);
        g.lineTo(-9, 6);
        g.closePath();
        g.fill();
        g.stroke();
        g.fillStyle = "rgba(218,246,255,0.72)";
        g.beginPath();
        g.moveTo(-7, 1);
        g.lineTo(2, -14);
        g.lineTo(8, 2);
        g.closePath();
        g.fill();
        g.strokeStyle = "rgba(94,164,196,0.62)";
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(10, 5);
        g.lineTo(24, 11);
        g.stroke();
        return;
      }
      g.translate(warning || active ? Math.sin(time * 42) * 1.2 : 0, warning || active ? Math.cos(time * 37) * 0.8 : 0);
      // 顶部冰封钢梁 / 岩座
      var beam = g.createLinearGradient(0, -76, 0, -55);
      beam.addColorStop(0, "#9bb8c2");
      beam.addColorStop(0.4, "#5b7d8a");
      beam.addColorStop(1, "#1b303b");
      g.fillStyle = beam;
      g.strokeStyle = "rgba(2,10,14,0.9)";
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(-30, -55);
      g.lineTo(-22, -70);
      g.lineTo(22, -70);
      g.lineTo(30, -55);
      g.lineTo(18, -48);
      g.lineTo(-18, -48);
      g.closePath();
      g.fill();
      g.stroke();
      // 钢梁铆钉与冰霜
      for (var r = -2; r <= 2; r += 1) { rivet(g, r * 9, -59, 1.6); }
      g.strokeStyle = "rgba(230,250,255,0.72)";
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(-24, -68);
      g.lineTo(22, -68);
      g.stroke();
      // 雪帽
      g.fillStyle = "rgba(238,252,255,0.86)";
      g.beginPath();
      g.ellipse(-6, -70, 21, 5, 0, 0, Math.PI * 2);
      g.fill();
      // 冰锥群（中间长，两侧短）
      var spikes = [[-17, -45, 14], [-5, -82, 19], [9, -61, 16], [20, -42, 13], [-1, -32, 10]];
      spikes.forEach(function (spike, index) {
        var grad = g.createLinearGradient(spike[0] - spike[2], 0, spike[0] + spike[2], 0);
        grad.addColorStop(0, "rgba(250,255,255,0.98)");
        grad.addColorStop(0.34, "rgba(176,236,253,0.96)");
        grad.addColorStop(0.76, "rgba(88,172,212,0.94)");
        grad.addColorStop(1, "rgba(32,102,146,0.94)");
        g.fillStyle = grad;
        g.strokeStyle = "rgba(238,253,255,0.76)";
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(spike[0] - spike[2] * 0.55, -52);
        g.lineTo(spike[0] + spike[2] * 0.55, -52);
        g.lineTo(spike[0] + spike[2] * 0.3, spike[1] * 0.68 - 10);
        g.lineTo(spike[0], spike[1] * 0.36);
        g.lineTo(spike[0] - spike[2] * 0.32, spike[1] * 0.68 - 10);
        g.closePath();
        g.fill();
        g.stroke();
        g.strokeStyle = "rgba(255,255,255,0.66)";
        g.lineWidth = 1.3;
        g.beginPath();
        g.moveTo(spike[0] - spike[2] * 0.16, -48);
        g.lineTo(spike[0] - spike[2] * 0.04, spike[1] * 0.68 - 9);
        g.stroke();
        g.strokeStyle = "rgba(30,98,140,0.5)";
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(spike[0] + spike[2] * 0.26, -44);
        g.lineTo(spike[0] + spike[2] * 0.1, spike[1] * 0.64 - 8);
        g.stroke();
      });
      // 缓慢滴水
      var phase = (time * 0.42) % 1;
      g.fillStyle = "rgba(228,250,255," + (0.45 + (1 - phase) * 0.38).toFixed(3) + ")";
      g.beginPath();
      g.ellipse(0, -10 + phase * 18, 2.2, 3.2, 0, 0, Math.PI * 2);
      g.fill();
    });
  }

  // 暖炉：铸铁炉 + 冰封钢框 + 炉门暖光 / 烟囱积雪；破坏后冷却开裂。
  function drawHeaterM25(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var warning = state === "warning";
    var active = state === "active";
    var warm = Boolean(game && game.fieldWinterActive);
    var intensity = (warm ? 1 : 0.62) * (warning || active ? 1.25 : 1);
    groundShadow(ctx, trap.x, trap.y, 34, 13, 0.48);
    groundGlow(ctx, trap.x, trap.y, (def.radius || 80) * 0.95, [255, 158, 82], broken ? 0.02 : 0.11 * intensity);
    if (broken) { stateRing(ctx, trap.x, trap.y, 44, "broken", [255, 168, 108], time, 0.8); }
    else {
      // 地面余温环
      ctx.save();
      ctx.strokeStyle = "rgba(255,176,108," + (0.22 * intensity + Math.sin(time * 3) * 0.05).toFixed(3) + ")";
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 8]);
      ctx.lineDashOffset = -time * 10;
      ctx.beginPath();
      ctx.ellipse(trap.x, trap.y, 44 + Math.sin(time * 2) * 3, 26, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        // 冷却裂炉：冰壳 + 断烟囱
        var shell = g.createLinearGradient(-22, -42, 20, 4);
        shell.addColorStop(0, "#7f9aa5");
        shell.addColorStop(0.45, "#4e6570");
        shell.addColorStop(1, "#1e2e36");
        g.fillStyle = shell;
        g.strokeStyle = "rgba(232,250,255,0.6)";
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(-22, 2);
        g.lineTo(-18, -20);
        g.lineTo(-12, -34);
        g.lineTo(10, -32);
        g.lineTo(18, -15);
        g.lineTo(24, 2);
        g.lineTo(8, 7);
        g.lineTo(-9, 7);
        g.closePath();
        g.fill();
        g.stroke();
        g.strokeStyle = "rgba(4,10,14,0.85)";
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(-2, -32);
        g.lineTo(6, -14);
        g.lineTo(-4, -2);
        g.lineTo(2, 8);
        g.moveTo(10, -30);
        g.lineTo(16, -12);
        g.stroke();
        g.fillStyle = "rgba(236,252,255,0.7)";
        g.beginPath();
        g.ellipse(-8, -31, 14, 4, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "rgba(40,60,70,0.9)";
        g.fillRect(10, -58, 9, 24);
        g.strokeStyle = "rgba(220,240,246,0.5)";
        g.strokeRect(10, -58, 9, 24);
        return;
      }
      g.translate(warning || active ? Math.sin(time * 34) * 0.7 : 0, 0);
      // 冰封钢框底座
      var base = g.createLinearGradient(0, -8, 0, 8);
      base.addColorStop(0, "#88aab5");
      base.addColorStop(0.5, "#45616d");
      base.addColorStop(1, "#142630");
      g.fillStyle = base;
      g.strokeStyle = "rgba(2,10,14,0.9)";
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(-26, 1);
      g.lineTo(-20, -8);
      g.lineTo(20, -8);
      g.lineTo(26, 1);
      g.lineTo(18, 8);
      g.lineTo(-18, 8);
      g.closePath();
      g.fill();
      g.stroke();
      // 炉体
      var body = g.createLinearGradient(-22, 0, 22, 0);
      body.addColorStop(0, "#c08a66");
      body.addColorStop(0.22, "#95634a");
      body.addColorStop(0.62, "#5d3c33");
      body.addColorStop(1, "#2a1f20");
      g.fillStyle = body;
      g.strokeStyle = "rgba(24,14,12,0.9)";
      g.lineWidth = 2;
      roundedRectPath(g, -20, -54, 40, 48, 5);
      g.fill();
      g.stroke();
      // 炉体钢箍
      g.strokeStyle = "rgba(232,210,178,0.34)";
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(-18, -45);
      g.lineTo(18, -45);
      g.moveTo(-18, -12);
      g.lineTo(18, -12);
      g.stroke();
      for (var b = -2; b <= 2; b += 1) { rivet(g, b * 8, -49, 1.6); }
      // 炉门
      g.fillStyle = "#1a1210";
      roundedRectPath(g, -13, -37, 26, 20, 3);
      g.fill();
      g.strokeStyle = "rgba(255,186,108,0.55)";
      g.lineWidth = 1.4;
      g.stroke();
      g.save();
      g.shadowColor = "#ff8d45";
      g.shadowBlur = 18 * intensity;
      var fire = g.createRadialGradient(0, -27, 1, 0, -27, 14);
      fire.addColorStop(0, "rgba(255,238,170," + (0.82 * intensity + 0.12).toFixed(3) + ")");
      fire.addColorStop(0.55, "rgba(255,150,68," + (0.78 * intensity).toFixed(3) + ")");
      fire.addColorStop(1, "rgba(120,36,12,0.75)");
      g.fillStyle = fire;
      roundedRectPath(g, -10, -34, 20, 14, 2);
      g.fill();
      g.restore();
      g.strokeStyle = "rgba(38,20,16,0.9)";
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(-10, -27);
      g.lineTo(10, -27);
      g.moveTo(-2, -34);
      g.lineTo(-2, -20);
      g.stroke();
      // 炉内火舌
      g.save();
      g.globalCompositeOperation = "lighter";
      paintFlame(g, -4, -25, 8 + Math.sin(time * 6) * 1.2, time, 1.1, "rgba(255,186,80,0.7)", "rgba(255,96,30,0.55)");
      paintFlame(g, 3, -25, 6 + Math.sin(time * 7 + 1) * 1.0, time + 0.6, 2.2, "rgba(255,214,120,0.7)", "rgba(255,112,34,0.5)");
      g.restore();
      // 烟囱（冰封）
      var pipe = g.createLinearGradient(-8, 0, 8, 0);
      pipe.addColorStop(0, "#9db7c1");
      pipe.addColorStop(0.5, "#5a7682");
      pipe.addColorStop(1, "#22333c");
      g.fillStyle = pipe;
      g.strokeStyle = "rgba(2,10,14,0.88)";
      g.lineWidth = 1.6;
      g.fillRect(-6, -78, 12, 26);
      g.strokeRect(-6, -78, 12, 26);
      g.fillStyle = "rgba(238,252,255,0.85)";
      g.beginPath();
      g.ellipse(0, -78, 11, 4, 0, 0, Math.PI * 2);
      g.fill();
      // 顶部积雪
      g.fillStyle = "rgba(234,250,255,0.82)";
      g.beginPath();
      g.ellipse(-8, -54, 16, 5, 0.06, 0, Math.PI * 2);
      g.fill();
      // 侧把手 / 散热片
      g.strokeStyle = "rgba(22,20,20,0.9)";
      g.lineWidth = 2.6;
      g.beginPath();
      g.moveTo(20, -40);
      g.lineTo(28, -40);
      g.lineTo(28, -22);
      g.lineTo(20, -22);
      g.stroke();
      for (var fin = 0; fin < 4; fin += 1) {
        g.fillStyle = "rgba(20,18,18,0.75)";
        g.fillRect(-16, -16 + fin * 3, 32, 1.6);
      }
      // 热浪
      g.strokeStyle = "rgba(255,183,119," + (0.34 * intensity).toFixed(3) + ")";
      g.lineWidth = 2;
      for (var wave = 0; wave < 4; wave += 1) {
        var wy = -80 - ((time * 24 + wave * 14) % 32);
        var wx = -18 + wave * 11;
        g.beginPath();
        g.moveTo(wx, wy);
        g.bezierCurveTo(wx + 7, wy - 6, wx + 18, wy + 6, wx + 26, wy - 2);
        g.stroke();
      }
      // 余烬
      for (var e = 0; e < 4; e += 1) {
        var ep = (time * 0.7 + e * 0.25) % 1;
        spark(g, -12 + e * 8 + Math.sin(time * 2 + e) * 3, -68 - ep * 22, 1.4, "#ffd38a", (1 - ep) * 0.6 * intensity);
      }
    });
  }

  // ================================================================ 禁区密所
  // 毒液池：不锈钢池沿 + 警戒条 + 绿色收容液；预警气泡，破坏排空焦黑。
  function drawPoisonPoolM25(ctx, trap, def, state, time, env, p, game) {
    var radius = def.radius || 90;
    var broken = state === "broken";
    var warning = state === "warning";
    var active = state === "active";
    groundGlow(ctx, trap.x, trap.y, radius * 1.05, GREEN, broken ? 0.02 : (active ? 0.22 : 0.17));
    ctx.save();
    ctx.translate(trap.x, trap.y);
    // 不锈钢池沿
    var rimGrad = ctx.createLinearGradient(-radius, -radius * 0.4, radius, radius * 0.4);
    rimGrad.addColorStop(0, broken ? "#8d9692" : "#d7e3de");
    rimGrad.addColorStop(0.3, broken ? "#59635f" : "#8ea29a");
    rimGrad.addColorStop(0.68, broken ? "#2d3532" : "#465c54");
    rimGrad.addColorStop(1, "#121b18");
    ctx.fillStyle = rimGrad;
    ctx.strokeStyle = "rgba(4,10,8,0.92)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 2, radius * 0.99, radius * 0.67, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "rgba(242,255,248,0.42)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 0.93, radius * 0.6, 0, Math.PI * 1.04, Math.PI * 1.56);
    ctx.stroke();
    // 池沿铆钉与警戒条
    for (var b = 0; b < 20; b += 1) {
      var ba = b * Math.PI / 10;
      rivet(ctx, Math.cos(ba) * radius * 0.9, 2 + Math.sin(ba) * radius * 0.6, 2.1);
    }
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, 2, radius * 0.99, radius * 0.67, 0, 0, Math.PI * 2);
    ctx.ellipse(0, 2, radius * 0.8, radius * 0.52, 0, 0, Math.PI * 2);
    ctx.clip("evenodd");
    ctx.strokeStyle = "rgba(255,205,108,0.55)";
    ctx.lineWidth = 8;
    for (var st = -radius; st < radius; st += 20) {
      ctx.beginPath();
      ctx.moveTo(st, -radius);
      ctx.lineTo(st + radius, radius);
      ctx.stroke();
    }
    ctx.restore();
    // 池内
    if (!broken) {
      var blob = [];
      for (var i = 0; i < 22; i += 1) {
        var a = i * Math.PI / 11;
        var r = radius * (0.7 + hash(i, 7, 4101) * 0.1);
        blob.push([Math.cos(a) * r, Math.sin(a) * r * 0.56]);
      }
      var liquid = ctx.createRadialGradient(-radius * 0.16, -radius * 0.12, 2, 0, 0, radius * 0.84);
      liquid.addColorStop(0, "rgba(228,255,158,0.8)");
      liquid.addColorStop(0.3, "rgba(142,228,88,0.72)");
      liquid.addColorStop(0.68, "rgba(48,128,54,0.7)");
      liquid.addColorStop(1, "rgba(14,44,26,0.62)");
      ctx.fillStyle = liquid;
      ctx.beginPath();
      ctx.moveTo(blob[0][0], blob[0][1]);
      blob.slice(1).forEach(function (pt) { ctx.lineTo(pt[0], pt[1]); });
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(213,255,150,0.56)";
      ctx.lineWidth = 2;
      ctx.stroke();
      // 翻滚黏稠纹路
      var swirlSpeed = active ? 1.2 : (warning ? 0.8 : 0.42);
      for (var swirl = 0; swirl < 5; swirl += 1) {
        var rr = radius * (0.16 + swirl * 0.11);
        var start = time * swirlSpeed * (swirl % 2 ? -0.5 : 0.55) + swirl;
        ctx.strokeStyle = swirl % 2 ? "rgba(234,255,170,0.36)" : "rgba(36,104,44,0.36)";
        ctx.lineWidth = swirl < 2 ? 2.4 : 1.8;
        ctx.beginPath();
        ctx.ellipse(0, 0, rr, rr * 0.56, 0, start, start + Math.PI * 1.25);
        ctx.stroke();
      }
      // 气泡（激活 / 预警更多）
      var bubbleCount = active ? 15 : (warning ? 12 : 9);
      for (var bubble = 0; bubble < bubbleCount; bubble += 1) {
        var bb = bubble * 2.1 + Math.sin(time * 0.4 + bubble) * 0.3;
        var br = radius * (0.16 + (bubble % 5) * 0.11);
        var bx = Math.cos(bb) * br, by = Math.sin(bb) * br * 0.54;
        var phase = (time * (active ? 0.95 : (warning ? 0.7 : 0.46)) + bubble * 0.23) % 1;
        var size = 2.4 + (bubble % 4) * 1.4;
        ctx.strokeStyle = "rgba(232,255,180," + ((1 - phase) * 0.7 + 0.16).toFixed(3) + ")";
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(bx, by - phase * 9, size * (0.6 + phase * 0.55), 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = "rgba(244,255,210," + ((1 - phase) * 0.46).toFixed(3) + ")";
        ctx.beginPath();
        ctx.arc(bx - size * 0.25, by - phase * 9 - size * 0.3, 1.3, 0, Math.PI * 2);
        ctx.fill();
        if (phase > 0.85) {
          ctx.strokeStyle = "rgba(228,255,175," + ((1 - phase) * 1.8).toFixed(3) + ")";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(bx, by - 9, size * 1.15, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      // 浮沫高光
      ctx.fillStyle = "rgba(244,255,206,0.32)";
      ctx.beginPath();
      ctx.ellipse(-radius * 0.22, -radius * 0.14, radius * 0.2, radius * 0.05, -0.3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // 排空后的焦黑池底
      var empty = ctx.createRadialGradient(0, 0, 2, 0, 0, radius * 0.82);
      empty.addColorStop(0, "rgba(10,14,11,0.95)");
      empty.addColorStop(0.62, "rgba(28,36,28,0.86)");
      empty.addColorStop(1, "rgba(54,66,54,0.55)");
      ctx.fillStyle = empty;
      ctx.beginPath();
      ctx.ellipse(0, 0, radius * 0.82, radius * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(206,255,150,0.28)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, radius * 0.58, radius * 0.36, 0, 0.2, Math.PI * 1.15);
      ctx.stroke();
      // 裂纹与残余酸痕
      ctx.strokeStyle = "rgba(0,0,0,0.85)";
      ctx.lineWidth = 2.2;
      [[-radius * 0.5, -6, -radius * 0.12, 8, radius * 0.12, -4], [radius * 0.2, -radius * 0.2, radius * 0.38, 4, radius * 0.56, -2]].forEach(function (c) {
        ctx.beginPath();
        ctx.moveTo(c[0], c[1]);
        ctx.lineTo(c[2], c[3]);
        ctx.lineTo(c[4], c[5]);
        ctx.stroke();
      });
      ctx.strokeStyle = "rgba(170,230,100,0.32)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(-radius * 0.22, radius * 0.12, radius * 0.16, radius * 0.05, 0.1, 0, Math.PI * 2);
      ctx.stroke();
      // 排液管断口
      ctx.fillStyle = "#4a5a54";
      ctx.strokeStyle = "rgba(216,240,230,0.42)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(radius * 0.76, radius * 0.12, 8, 4.4, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // 池沿小生物危害标
    ctx.save();
    ctx.translate(-radius * 0.64, radius * 0.42);
    ctx.scale(0.55, 0.55);
    drawBiohazardMark(ctx, 0, 0, 12, "#d8ffe2", 0.62);
    ctx.restore();
    ctx.restore();
    stateRing(ctx, trap.x, trap.y, radius, broken ? "broken" : (warning ? "warning" : (active ? "active" : "idle")), GREEN, time, 0.8);
  }

  // 酸液滴落：顶部收容管 / 法兰阀 + 绿色酸液；预警滴液，破坏断管酸痕。
  function drawAcidDripM25(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var warning = state === "warning";
    var active = state === "active";
    var targetX = trap.targetX === undefined ? trap.x : trap.targetX;
    var targetY = trap.targetY === undefined ? trap.y : trap.targetY;
    groundShadow(ctx, trap.x, trap.y, 28, 11, 0.42);
    groundGlow(ctx, trap.x, trap.y, 40, GREEN, broken ? 0.01 : 0.08);
    // 地面酸液小滩
    ctx.save();
    var puddle = ctx.createRadialGradient(trap.x - 4, trap.y - 2, 1, trap.x, trap.y + 1, 28);
    if (broken) {
      puddle.addColorStop(0, "rgba(88,96,84,0.52)");
      puddle.addColorStop(1, "rgba(48,54,46,0.2)");
    } else {
      puddle.addColorStop(0, "rgba(214,255,150,0.56)");
      puddle.addColorStop(0.55, "rgba(126,214,78,0.42)");
      puddle.addColorStop(1, "rgba(48,110,50,0.16)");
    }
    ctx.fillStyle = puddle;
    ctx.beginPath();
    ctx.ellipse(trap.x, trap.y + 1, 27, 12, 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = broken ? "rgba(120,124,114,0.42)" : "rgba(216,255,160,0.52)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (!broken) {
      for (var b = 0; b < 3; b += 1) {
        var bp = (time * 0.6 + b * 0.31) % 1;
        ctx.strokeStyle = "rgba(232,255,180," + (0.36 + (1 - bp) * 0.4).toFixed(3) + ")";
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(trap.x - 10 + b * 9, trap.y + 1 - bp * 3, 1.4 + bp * 2, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
    if (warning || active) {
      groundGlow(ctx, targetX, targetY, (def.radius || 45) * 1.14, GREEN, 0.15);
      stateRing(ctx, targetX, targetY, def.radius || 45, active ? "active" : "warning", GREEN, time);
      var progress = clamp(1 - (trap.warningTimer || 0) / Math.max(0.01, def.warning || 0.8), 0, 1);
      billboardAt(ctx, targetX, targetY, function (g) {
        g.fillStyle = "rgba(210,255,150,0.95)";
        g.shadowColor = "#b6ff5a";
        g.shadowBlur = 14;
        g.beginPath();
        g.moveTo(0, -30 - (1 - progress) * 50);
        g.quadraticCurveTo(6, -10, 0, 0);
        g.quadraticCurveTo(-6, -10, 0, -30 - (1 - progress) * 50);
        g.fill();
        g.shadowBlur = 0;
        g.fillStyle = "rgba(246,255,214,0.72)";
        g.beginPath();
        g.ellipse(-1.6, -18 - (1 - progress) * 50, 1.4, 4, 0.1, 0, Math.PI * 2);
        g.fill();
      });
    }
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        // 断管 + 下垂的残管 + 酸痕
        g.fillStyle = "#43544d";
        g.strokeStyle = "rgba(210,236,220,0.42)";
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(-16, -70);
        g.lineTo(17, -68);
        g.lineTo(13, -52);
        g.lineTo(5, -44);
        g.lineTo(-3, -48);
        g.lineTo(-8, -58);
        g.closePath();
        g.fill();
        g.stroke();
        g.strokeStyle = "rgba(158,214,112,0.55)";
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(1, -45);
        g.bezierCurveTo(7, -32, -5, -22, 4, -10);
        g.stroke();
        g.strokeStyle = "rgba(206,238,186,0.3)";
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(-12, -66);
        g.lineTo(-3, -48);
        g.stroke();
        // 落地碎片
        g.fillStyle = "#4d5c55";
        g.beginPath();
        g.moveTo(-8, 0);
        g.lineTo(-2, -7);
        g.lineTo(5, -2);
        g.lineTo(10, 2);
        g.closePath();
        g.fill();
        return;
      }
      // 不锈钢吊管 + 法兰 + 绿色视液管 + 阀轮
      var pipe = g.createLinearGradient(-20, 0, 20, 0);
      pipe.addColorStop(0, "#d9ebe5");
      pipe.addColorStop(0.25, "#95ada4");
      pipe.addColorStop(0.65, "#4a625a");
      pipe.addColorStop(1, "#1c2c27");
      g.fillStyle = pipe;
      g.strokeStyle = "rgba(4,12,9,0.9)";
      g.lineWidth = 2;
      // 顶板
      roundedRectPath(g, -24, -78, 48, 12, 4);
      g.fill();
      g.stroke();
      g.fillStyle = "rgba(242,255,248,0.4)";
      g.fillRect(-20, -76, 40, 1.8);
      // 管身
      g.fillStyle = pipe;
      roundedRectPath(g, -13, -68, 26, 34, 6);
      g.fill();
      g.stroke();
      // 法兰
      [-65, -42].forEach(function (fy) {
        g.fillStyle = "#71867e";
        g.strokeStyle = "rgba(4,12,9,0.88)";
        g.lineWidth = 1.6;
        roundedRectPath(g, -19, fy - 3, 38, 7, 3);
        g.fill();
        g.stroke();
        rivet(g, -15, fy + 0.5, 1.6);
        rivet(g, 15, fy + 0.5, 1.6);
      });
      // 绿色收容视窗
      g.save();
      g.shadowColor = "rgba(170,255,100,0.85)";
      g.shadowBlur = 12;
      var glass = g.createLinearGradient(0, -62, 0, -44);
      glass.addColorStop(0, "#e7ffc0");
      glass.addColorStop(0.4, "#a4ec72");
      glass.addColorStop(1, "#3b873d");
      g.fillStyle = glass;
      roundedRectPath(g, -7, -62, 14, 19, 4);
      g.fill();
      g.restore();
      g.strokeStyle = "rgba(228,248,214,0.6)";
      g.lineWidth = 1.2;
      roundedRectPath(g, -7, -62, 14, 19, 4);
      g.stroke();
      g.fillStyle = "rgba(248,255,230,0.7)";
      g.fillRect(-4.5, -59, 2, 10);
      // 阀轮
      g.save();
      g.translate(0, -56);
      g.strokeStyle = "#c6d6cf";
      g.lineWidth = 2.4;
      g.beginPath();
      g.ellipse(0, 0, 13, 5, 0, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.moveTo(-13, 0);
      g.lineTo(13, 0);
      g.moveTo(0, -5);
      g.lineTo(0, 5);
      g.stroke();
      g.restore();
      // 腐蚀管口
      g.fillStyle = "#2f3a35";
      g.strokeStyle = "rgba(196,232,178,0.5)";
      g.lineWidth = 1.4;
      g.beginPath();
      g.ellipse(0, -32, 10, 4, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = "rgba(177,242,108,0.72)";
      g.beginPath();
      g.ellipse(0, -31, 6, 2.4, 0, 0, Math.PI * 2);
      g.fill();
      // 滴落酸珠
      var phase = (time * (warning || active ? 0.95 : 0.46)) % 1;
      g.fillStyle = "rgba(196,248,116," + (0.5 + (1 - phase) * 0.4).toFixed(3) + ")";
      g.beginPath();
      g.ellipse(0, -28 + phase * 29, 2.4, 4.2, 0, 0, Math.PI * 2);
      g.fill();
      // 酸蚀痕迹
      for (var s = 0; s < 5; s += 1) {
        g.fillStyle = "rgba(130,90,50," + (0.16 + s * 0.03).toFixed(3) + ")";
        g.fillRect(-15 + s * 7, -78 + s * 3, 2, 10 + s * 3);
      }
    });
  }

  // 毒气喷口：不锈钢格栅框 + 黄黑角标；激活绿色气云，破坏格栅弯折焦黑。
  function drawGasVentM25(ctx, trap, def, state, time, env, p, game) {
    var active = state === "active";
    var warning = state === "warning";
    var broken = state === "broken";
    var radius = def.radius || 100;
    groundGlow(ctx, trap.x, trap.y, radius, active ? GREEN : (warning ? AMBER : [123, 148, 102]), active ? 0.2 : (warning ? 0.09 : 0.045));
    // 激活时气云：多层半透明气团（billboard，避免被压扁）
    if (active || warning) {
      billboardAt(ctx, trap.x, trap.y, function (g) {
        var count = active ? 14 : 6;
        for (var cloud = 0; cloud < count; cloud += 1) {
          var a = cloud * 2.399 + time * (cloud % 2 ? 0.25 : -0.18);
          var dist = radius * (0.2 + (cloud % 5) * 0.12);
          var cx = Math.cos(a) * dist;
          var cy = Math.sin(a) * dist * 0.5 - 10 - ((time * (active ? 22 : 10) + cloud * 13) % (active ? 50 : 22));
          var r = (active ? 22 : 14) + (cloud % 4) * 9 + Math.sin(time * 1.7 + cloud) * 4;
          var puff = g.createRadialGradient(cx, cy, 2, cx, cy, r);
          puff.addColorStop(0, active ? "rgba(210,255,150,0.32)" : "rgba(255,220,140,0.18)");
          puff.addColorStop(0.55, active ? "rgba(126,222,92,0.2)" : "rgba(200,190,100,0.1)");
          puff.addColorStop(1, "rgba(87,181,70,0)");
          g.fillStyle = puff;
          g.beginPath();
          g.arc(cx, cy, r, 0, Math.PI * 2);
          g.fill();
        }
      });
    }
    ctx.save();
    ctx.translate(trap.x, trap.y);
    // 接地阴影与方形不锈钢外框（2.5D 斜视：顶面 + 正面）
    ctx.fillStyle = "rgba(2,7,5,0.5)";
    ctx.beginPath();
    ctx.ellipse(4, 6, 38, 21, 0, 0, Math.PI * 2);
    ctx.fill();
    var frame = ctx.createLinearGradient(-34, -22, 34, 22);
    frame.addColorStop(0, broken ? "#8e9792" : "#d7e8e2");
    frame.addColorStop(0.35, broken ? "#5b6560" : "#90a9a0");
    frame.addColorStop(0.7, broken ? "#313b36" : "#4a6159");
    frame.addColorStop(1, "#17231f");
    ctx.fillStyle = frame;
    ctx.strokeStyle = "rgba(3,10,8,0.92)";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-32, -2);
    ctx.lineTo(-22, -20);
    ctx.lineTo(22, -20);
    ctx.lineTo(32, -2);
    ctx.lineTo(32, 10);
    ctx.lineTo(22, 22);
    ctx.lineTo(-22, 22);
    ctx.lineTo(-32, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 顶面（凹入）
    var top = ctx.createLinearGradient(-24, -20, 24, 4);
    top.addColorStop(0, broken ? "#707a75" : "#c4d8d0");
    top.addColorStop(0.5, broken ? "#3d4843" : "#6e8980");
    top.addColorStop(1, "#1c2c26");
    ctx.fillStyle = top;
    ctx.beginPath();
    ctx.moveTo(-23, -4);
    ctx.lineTo(-17, -16);
    ctx.lineTo(17, -16);
    ctx.lineTo(23, -4);
    ctx.lineTo(18, 6);
    ctx.lineTo(-18, 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(240,255,248,0.4)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // 暗腔与格栅
    ctx.fillStyle = "rgba(1,6,4,0.94)";
    ctx.beginPath();
    ctx.ellipse(0, -4, 18, 9.5, 0, 0, Math.PI * 2);
    ctx.fill();
    if (!broken) {
      ctx.strokeStyle = "rgba(154,186,172,0.6)";
      ctx.lineWidth = 2.2;
      for (var bar = -12; bar <= 12; bar += 6) {
        ctx.beginPath();
        ctx.moveTo(bar - 2, -12);
        ctx.lineTo(bar + 2, 4);
        ctx.stroke();
      }
      // 中心阀芯 / 灯
      ctx.save();
      ctx.shadowColor = active ? "#b6ff5a" : (warning ? "#ffd166" : "rgba(128,160,120,0.5)");
      ctx.shadowBlur = active ? 15 : (warning ? 9 : 3);
      ctx.fillStyle = active ? "rgba(212,255,158,0.95)" : (warning ? "rgba(255,218,136,0.95)" : "rgba(140,166,130,0.7)");
      ctx.beginPath();
      ctx.ellipse(0, -4, 5.6 + (active ? Math.sin(time * 7) * 0.8 : 0), 3.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      // 弯折格栅条
      ctx.strokeStyle = "rgba(146,166,156,0.68)";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-13, -9);
      ctx.lineTo(-6, -4);
      ctx.lineTo(-10, 2);
      ctx.moveTo(-2, -12);
      ctx.lineTo(4, -5);
      ctx.lineTo(12, -1);
      ctx.moveTo(7, 0);
      ctx.lineTo(15, 6);
      ctx.stroke();
      // 焦黑
      ctx.fillStyle = "rgba(0,0,0,0.42)";
      ctx.beginPath();
      ctx.ellipse(4, 2, 17, 7, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // 四角警示条
    [[-30, -17], [19, -17], [-30, 9], [19, 9]].forEach(function (corner) {
      ctx.save();
      ctx.translate(corner[0], corner[1]);
      hazardStrip(ctx, 0, 0, 11, 5, AMBER, broken ? 0.24 : 0.62, 5);
      ctx.restore();
    });
    // 外框铆钉
    for (var r = 0; r < 6; r += 1) {
      rivet(ctx, -25 + r * 10, 12, 1.7);
    }
    // 侧面警示灯
    ctx.save();
    ctx.shadowColor = active ? "rgba(180,255,110,0.9)" : (warning ? "rgba(255,196,102,0.9)" : "rgba(120,150,110,0.6)");
    ctx.shadowBlur = 8;
    ctx.fillStyle = active ? "#d6ff9e" : (warning ? "#ffe0a0" : "#8ba67e");
    ctx.beginPath();
    ctx.arc(0, 17, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.restore();
    if (warning) {
      stateRing(ctx, trap.x, trap.y, radius, "warning", AMBER, time, 0.82);
      ctx.save();
      ctx.strokeStyle = "rgba(255,212,120,0.68)";
      ctx.lineWidth = 2;
      for (var arrow = 0; arrow < 4; arrow += 1) {
        var aa = arrow * Math.PI / 2 + Math.PI / 4;
        var ar = 46 + Math.sin(time * 6 + arrow) * 4;
        var ax = trap.x + Math.cos(aa) * ar, ay = trap.y + Math.sin(aa) * ar * 0.64;
        ctx.beginPath();
        ctx.moveTo(ax + Math.cos(aa) * 8, ay + Math.sin(aa) * 8 * 0.64);
        ctx.lineTo(ax, ay);
        ctx.lineTo(ax - Math.sin(aa) * 6, ay + Math.cos(aa) * 6 * 0.64);
        ctx.stroke();
      }
      ctx.restore();
    } else if (active) {
      stateRing(ctx, trap.x, trap.y, radius * 0.92, "active", GREEN, time, 0.72);
    } else if (broken) {
      stateRing(ctx, trap.x, trap.y, radius * 0.7, "broken", GREEN, time, 0.6);
    }
    // 上升小气泡 / 余气
    if (!broken) {
      for (var bubble = 0; bubble < 6; bubble += 1) {
        var phase = (time * (active ? 0.9 : 0.3) + bubble * 0.19) % 1;
        ctx.globalAlpha = (1 - phase) * (active ? 0.65 : 0.3);
        ctx.fillStyle = active ? "#d4ff9e" : "#a4b797";
        ctx.beginPath();
        ctx.arc(trap.x - 14 + bubble * 6 + Math.sin(time * 2 + bubble) * 4, trap.y - 8 - phase * (active ? 46 : 18), 1.6 + phase * 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  // 化学爆炸桶：黄黑警戒钢桶 + 红色引信灯；预警红灯闪，破坏炸开桶壳 / 焦痕。
  function drawExplosiveBarrelM25(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var warning = state === "warning";
    var active = state === "active";
    groundShadow(ctx, trap.x, trap.y, 30, 12, 0.48);
    groundGlow(ctx, trap.x, trap.y, broken ? 60 : 40, broken ? [255, 132, 74] : RED, broken ? 0.1 : (warning ? 0.15 : 0.06));
    if (broken) { stateRing(ctx, trap.x, trap.y, 46, "broken", RED, time, 0.82); }
    else if (warning) { stateRing(ctx, trap.x, trap.y, 40, "warning", RED, time, 0.72); }
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        // 焦黑地坑 + 撕开的黄黑桶壳 + 火光余烬
        var scorch = g.createRadialGradient(0, 2, 2, 0, 2, 38);
        scorch.addColorStop(0, "rgba(6,5,4,0.94)");
        scorch.addColorStop(0.58, "rgba(30,18,12,0.7)");
        scorch.addColorStop(1, "rgba(30,18,12,0)");
        g.fillStyle = scorch;
        g.beginPath();
        g.ellipse(0, 2, 38, 16, 0, 0, Math.PI * 2);
        g.fill();
        // 桶底圈
        g.strokeStyle = "rgba(172,140,86,0.5)";
        g.lineWidth = 3;
        g.beginPath();
        g.ellipse(0, 2, 24, 10, 0.1, 0.2, Math.PI * 1.7);
        g.stroke();
        // 三片卷曲桶壳
        [[-14, -8, -0.4, 0.9], [11, -13, 0.35, 0.78], [2, 8, 0.1, 0.62]].forEach(function (sp, idx) {
          g.save();
          g.translate(sp[0], sp[1]);
          g.rotate(sp[2]);
          g.scale(sp[3], sp[3]);
          var shell = g.createLinearGradient(-24, -20, 20, 10);
          shell.addColorStop(0, "#b19a58");
          shell.addColorStop(0.45, "#6e5c36");
          shell.addColorStop(1, "#2a2118");
          g.fillStyle = shell;
          g.strokeStyle = "rgba(236,204,140,0.58)";
          g.lineWidth = 1.8;
          g.beginPath();
          g.moveTo(-25, 3);
          g.lineTo(-20, -16);
          g.lineTo(-9, -22);
          g.lineTo(-1, -11);
          g.lineTo(10, -18);
          g.lineTo(19, -8);
          g.lineTo(26, 3);
          g.lineTo(12, 10);
          g.lineTo(-12, 10);
          g.closePath();
          g.fill();
          g.stroke();
          // 黄黑警示残条
          hazardStrip(g, -18, -12, 36, 7, AMBER, 0.72, 8);
          g.restore();
        });
        // 引信盖与阀
        g.fillStyle = "#5f5545";
        g.strokeStyle = "rgba(238,210,156,0.5)";
        g.lineWidth = 1.4;
        g.beginPath();
        g.ellipse(21, 9, 8, 4, 0.3, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        // 余烬
        g.save();
        g.globalCompositeOperation = "lighter";
        paintFlame(g, -4, 2, 12 + Math.sin(time * 7) * 2.4, time, 2.3, "rgba(255,180,88,0.78)", "rgba(255,91,44,0.72)");
        paintFlame(g, 6, 3, 8 + Math.sin(time * 8 + 1) * 1.8, time + 0.5, 3.1, "rgba(255,214,120,0.7)", "rgba(255,110,40,0.6)");
        g.restore();
        smokePuffs(g, -6, -14, time, 5, "#6f635a", 0.3, 1.05);
        return;
      }
      // 黄黑警戒钢桶
      var half = 19;
      var top = -72;
      var bottom = 0;
      var body = g.createLinearGradient(-half, 0, half, 0);
      body.addColorStop(0, "#d9bf7d");
      body.addColorStop(0.22, "#a88e50");
      body.addColorStop(0.56, "#6f5b33");
      body.addColorStop(0.84, "#40341f");
      body.addColorStop(1, "#1e1911");
      g.fillStyle = body;
      g.strokeStyle = "rgba(10,8,5,0.9)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(-half, bottom - 5);
      g.lineTo(-half, top + 7);
      g.quadraticCurveTo(-half, top, -half * 0.72, top);
      g.lineTo(half * 0.72, top);
      g.quadraticCurveTo(half, top, half, top + 7);
      g.lineTo(half, bottom - 5);
      g.quadraticCurveTo(half, bottom + 2, half * 0.72, bottom + 2);
      g.lineTo(-half * 0.72, bottom + 2);
      g.quadraticCurveTo(-half, bottom + 2, -half, bottom - 5);
      g.closePath();
      g.fill();
      g.stroke();
      // 顶盖
      g.fillStyle = "#bca35e";
      g.strokeStyle = "rgba(255,232,176,0.5)";
      g.lineWidth = 1.4;
      g.beginPath();
      g.ellipse(0, top + 3, half, 6.4, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = "#30281a";
      g.beginPath();
      g.ellipse(0, top + 3, half * 0.62, 3.4, 0, 0, Math.PI * 2);
      g.fill();
      // 两道黄黑警示带
      [-56, -20].forEach(function (hy) {
        g.save();
        g.beginPath();
        g.rect(-half + 2, hy, half * 2 - 4, 13);
        g.clip();
        g.fillStyle = "rgba(22,18,10,0.88)";
        g.fillRect(-half, hy, half * 2, 13);
        g.strokeStyle = "rgba(255,206,100,0.82)";
        g.lineWidth = 8;
        for (var sx = -half - 10; sx < half + 16; sx += 13) {
          g.beginPath();
          g.moveTo(sx, hy + 13);
          g.lineTo(sx + 13, hy);
          g.stroke();
        }
        g.restore();
      });
      // 桶箍
      [-68, -38, -8].forEach(function (ry) {
        g.strokeStyle = "rgba(28,22,12,0.8)";
        g.lineWidth = 4.2;
        g.beginPath();
        g.ellipse(0, ry, half + 0.6, 4.6, 0, 0, Math.PI * 2);
        g.stroke();
        g.strokeStyle = "rgba(232,200,140,0.42)";
        g.lineWidth = 1.2;
        g.beginPath();
        g.ellipse(0, ry, half + 0.6, 4.6, 0, Math.PI * 1.05, Math.PI * 1.55);
        g.stroke();
      });
      // 中心爆炸危险标（黄菱形 + 黑叹号）
      g.fillStyle = "rgba(255,206,96,0.92)";
      g.strokeStyle = "rgba(34,25,12,0.92)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(0, -49);
      g.lineTo(12, -36);
      g.lineTo(0, -23);
      g.lineTo(-12, -36);
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = "#2a1d0d";
      g.fillRect(-1.8, -43, 3.6, 10);
      g.beginPath();
      g.arc(0, -29, 2.2, 0, Math.PI * 2);
      g.fill();
      // 顶部引信灯 / 阀
      g.fillStyle = "#5d5140";
      g.fillRect(-5, top - 12, 10, 15);
      g.strokeStyle = "rgba(236,210,160,0.55)";
      g.lineWidth = 1.3;
      g.strokeRect(-5, top - 12, 10, 15);
      var blink = warning ? (0.35 + 0.65 * (Math.sin(time * 11) > 0 ? 1 : 0.25)) : (0.68 + Math.sin(time * 4.2) * 0.18);
      g.save();
      g.shadowColor = "rgba(255,80,60,0.95)";
      g.shadowBlur = warning ? 20 : 10;
      g.fillStyle = "rgba(255,150,118," + blink.toFixed(3) + ")";
      g.beginPath();
      g.arc(0, top - 15, 4.4, 0, Math.PI * 2);
      g.fill();
      g.restore();
      g.fillStyle = "rgba(255,236,196,0.8)";
      g.beginPath();
      g.arc(-1.4, top - 16.4, 1.4, 0, Math.PI * 2);
      g.fill();
      // 侧管
      g.strokeStyle = "rgba(12,9,6,0.9)";
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(half - 2, -48);
      g.bezierCurveTo(half + 12, -46, half + 4, -30, half + 15, -24);
      g.stroke();
      g.strokeStyle = "rgba(228,182,104,0.55)";
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(half - 2, -49);
      g.bezierCurveTo(half + 12, -47, half + 4, -31, half + 15, -25);
      g.stroke();
      // 高光、锈斑、磨损
      g.strokeStyle = "rgba(255,244,200,0.32)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(-half + 4, -64);
      g.lineTo(-half + 4, -10);
      g.stroke();
      for (var rust = 0; rust < 6; rust += 1) {
        g.fillStyle = "rgba(110,62,30," + (0.2 + (rust % 3) * 0.08).toFixed(3) + ")";
        g.beginPath();
        g.ellipse(-half + 7 + (rust * 6) % 24, -46 + rust * 6, 3.4, 5.6, rust, 0, Math.PI * 2);
        g.fill();
      }
      // 预警 / 激活：红色警示光晕与电火花
      if (warning || active) {
        g.save();
        g.globalCompositeOperation = "lighter";
        var wg = g.createRadialGradient(0, top - 15, 1, 0, top - 15, 30);
        wg.addColorStop(0, "rgba(255,120,80,0.4)");
        wg.addColorStop(1, "rgba(255,80,50,0)");
        g.fillStyle = wg;
        g.beginPath();
        g.arc(0, top - 15, 30, 0, Math.PI * 2);
        g.fill();
        g.restore();
        for (var s = 0; s < 4; s += 1) {
          var sp = (time * 2 + s * 0.25) % 1;
          spark(g, Math.sin(time * 9 + s * 2.1) * 20, top - 18 - sp * 22, 1.3 + (1 - sp), "#ffd2a0", (1 - sp) * 0.65);
        }
      }
    });
  }

  // ================================================================ 古老遗迹
  // 陷落地砖：日轮纹砂岩板；预警裂纹抖动落尘，激活塌陷坑碎砖，破坏焦黑坑。
  function drawFallingTileM25(ctx, trap, def, state, time, env, p, game) {
    var size = (def.radius || 30) * 1.8;
    var collapsed = state === "active" || trap.state === "collapsed";
    var warning = state === "warning";
    var broken = state === "broken";
    groundShadow(ctx, trap.x, trap.y, size * 0.6, size * 0.23, 0.4);
    if (warning) { stateRing(ctx, trap.x, trap.y, size * 0.7, "warning", AMBER, time); }
    ctx.save();
    var jitterX = warning ? Math.sin(time * 43) * 1.4 : 0;
    var jitterY = warning ? Math.cos(time * 37) * 0.9 : 0;
    ctx.translate(trap.x + jitterX, trap.y + jitterY);
    if (collapsed || broken) {
      // 塌陷 / 焦黑坑：不规则坑口 + 砂岩断面 + 碎砖
      var pit = ctx.createRadialGradient(-size * 0.08, -size * 0.06, 2, 0, 0, size * 0.6);
      if (broken) {
        pit.addColorStop(0, "rgba(7,6,5,0.96)");
        pit.addColorStop(0.58, "rgba(22,16,11,0.88)");
        pit.addColorStop(1, "rgba(54,40,26,0.62)");
      } else {
        pit.addColorStop(0, "rgba(12,8,4,0.96)");
        pit.addColorStop(0.56, "rgba(42,29,17,0.88)");
        pit.addColorStop(1, "rgba(96,70,42,0.64)");
      }
      ctx.fillStyle = pit;
      ctx.beginPath();
      for (var i = 0; i < 14; i += 1) {
        var a = i * Math.PI / 7;
        var r = size * (0.46 + hash(i, trap.column || 0, 3501) * 0.12);
        var x = Math.cos(a) * r, y = Math.sin(a) * r * 0.63;
        if (i === 0) { ctx.moveTo(x, y); } else { ctx.lineTo(x, y); }
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = broken ? "rgba(98,74,48,0.55)" : "rgba(166,128,78,0.62)";
      ctx.lineWidth = 2.4;
      ctx.stroke();
      // 坑沿受光 / 阴影
      ctx.strokeStyle = "rgba(250,218,156,0.32)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, size * 0.43, size * 0.27, 0, Math.PI * 1.05, Math.PI * 1.62);
      ctx.stroke();
      // 碎砖块
      for (var chip = 0; chip < (broken ? 9 : 7); chip += 1) {
        var ca = chip * 0.9 + 0.3;
        var cx = Math.cos(ca) * size * 0.58;
        var cy = Math.sin(ca) * size * 0.36;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(ca * 1.7);
        ctx.fillStyle = broken ? (chip % 2 ? "#4a3b2c" : "#2a221a") : (chip % 2 ? "#b08e5e" : "#80623f");
        ctx.strokeStyle = "rgba(36,24,14,0.7)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-6, 2);
        ctx.lineTo(-4, -3);
        ctx.lineTo(4, -4);
        ctx.lineTo(6, 1);
        ctx.lineTo(2, 4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      // 尘 / 余烬
      for (var dust = 0; dust < 5; dust += 1) {
        var ph = (time * 0.36 + dust * 0.23) % 1;
        ctx.globalAlpha = (1 - ph) * (broken ? 0.24 : 0.2);
        ctx.fillStyle = broken ? "#8a7b6a" : "#d2ad76";
        ctx.beginPath();
        ctx.arc(Math.sin(dust * 2 + time) * size * 0.28, -ph * 30, 6 + ph * 9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (broken) {
        for (var e = 0; e < 4; e += 1) {
          spark(ctx, -10 + e * 7, 2 + (e % 2) * 3, 1.4, "#ff9a58", 0.55 + Math.sin(time * 5 + e) * 0.2);
        }
      }
      ctx.restore();
      return;
    }
    // 完整砂岩地砖（带厚度）
    var slab = [
      [-size * 0.48, -size * 0.2], [-size * 0.36, -size * 0.38], [size * 0.34, -size * 0.37],
      [size * 0.49, -size * 0.18], [size * 0.47, size * 0.2], [size * 0.3, size * 0.34],
      [-size * 0.28, size * 0.33], [-size * 0.47, size * 0.18]
    ];
    // 侧面厚度
    ctx.fillStyle = "#3e2d1b";
    ctx.beginPath();
    ctx.moveTo(slab[0][0], slab[0][1] + 4);
    slab.slice(1).forEach(function (pt) { ctx.lineTo(pt[0], pt[1] + 4); });
    ctx.closePath();
    ctx.fill();
    var grad = ctx.createLinearGradient(-size * 0.4, -size * 0.4, size * 0.4, size * 0.4);
    if (warning) {
      grad.addColorStop(0, "#efd093"); grad.addColorStop(0.45, "#c49e66"); grad.addColorStop(1, "#73542f");
    } else {
      grad.addColorStop(0, "#d8bd89"); grad.addColorStop(0.45, "#a9895b"); grad.addColorStop(1, "#644a2d");
    }
    ctx.fillStyle = grad;
    ctx.strokeStyle = warning ? "rgba(255,224,144,0.9)" : "rgba(40,27,15,0.86)";
    ctx.lineWidth = warning ? 2.8 : 2.2;
    ctx.beginPath();
    ctx.moveTo(slab[0][0], slab[0][1]);
    slab.slice(1).forEach(function (pt) { ctx.lineTo(pt[0], pt[1]); });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 受光棱线
    ctx.strokeStyle = "rgba(255,236,182,0.42)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-size * 0.36, -size * 0.3);
    ctx.lineTo(size * 0.3, -size * 0.3);
    ctx.stroke();
    // 日轮刻纹
    var sun = warning ? "rgba(255,231,160,0.82)" : "rgba(238,201,130,0.42)";
    ctx.save();
    ctx.scale(1, 0.72);
    ctx.strokeStyle = sun;
    ctx.fillStyle = sun;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.07, 0, Math.PI * 2);
    ctx.fill();
    for (var ray = 0; ray < 12; ray += 1) {
      var ra = ray * Math.PI / 6;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ra) * size * 0.21, Math.sin(ra) * size * 0.21);
      ctx.lineTo(Math.cos(ra) * size * 0.27, Math.sin(ra) * size * 0.27);
      ctx.stroke();
    }
    ctx.restore();
    // 边缘缺口与裂纹
    ctx.strokeStyle = "rgba(48,31,16,0.7)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(size * 0.22, -size * 0.33);
    ctx.lineTo(size * 0.12, -size * 0.18);
    ctx.lineTo(size * 0.2, -size * 0.04);
    ctx.stroke();
    if (warning) {
      ctx.strokeStyle = "rgba(255,224,142,0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-size * 0.34, -size * 0.1);
      ctx.lineTo(-size * 0.1, -size * 0.22);
      ctx.lineTo(size * 0.02, -size * 0.08);
      ctx.lineTo(size * 0.26, -size * 0.2);
      ctx.stroke();
      // 落尘 / 预警火星
      for (var dust2 = 0; dust2 < 9; dust2 += 1) {
        var dph = (time * 1.1 + dust2 * 0.19) % 1;
        spark(ctx, Math.sin(dust2 * 2.4 + time) * size * 0.44, size * 0.28 + dph * 14, 1.4 + (1 - dph) * 0.8, "#ffe1a0", (1 - dph) * 0.65);
      }
    }
    ctx.restore();
  }

  // 毒箭墙：砂岩墙面 + 青铜箭槽 / 蛇纹；预警绿光，激活箭矢，破坏裂墙断箭。
  function drawPoisonArrowWallM25(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var warning = state === "warning";
    var active = state === "active";
    groundShadow(ctx, trap.x, trap.y, 36, 15, 0.44);
    groundGlow(ctx, trap.x, trap.y, 56, GREEN, broken ? 0.02 : (warning || active ? 0.16 : 0.08));
    if (broken) { stateRing(ctx, trap.x, trap.y, 38, "broken", GREEN, time, 0.8); }
    else if (warning) { stateRing(ctx, trap.x, trap.y, 40, "warning", GREEN, time, 0.8); }
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        // 断裂的砂岩墙 + 青铜槽 + 断箭
        g.fillStyle = "#4b3d2c";
        g.strokeStyle = "rgba(184,150,100,0.5)";
        g.lineWidth = 1.7;
        g.beginPath();
        g.moveTo(-28, 2);
        g.lineTo(-24, -20);
        g.lineTo(-14, -13);
        g.lineTo(-5, -30);
        g.lineTo(6, -14);
        g.lineTo(17, -22);
        g.lineTo(28, -3);
        g.lineTo(16, 7);
        g.lineTo(-10, 7);
        g.closePath();
        g.fill();
        g.stroke();
        // 青铜槽断片
        g.fillStyle = "#b98a48";
        g.fillRect(-22, -11, 14, 4);
        g.fillRect(6, -9, 15, 4);
        g.strokeStyle = "rgba(255,222,150,0.4)";
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(-22, -11);
        g.lineTo(-8, -11);
        g.stroke();
        // 断箭
        g.strokeStyle = "#7a5b34";
        g.lineWidth = 2.2;
        g.beginPath();
        g.moveTo(-4, -2);
        g.lineTo(15, 7);
        g.stroke();
        g.fillStyle = "#a88a5e";
        g.beginPath();
        g.moveTo(-8, -5);
        g.lineTo(-3, -1);
        g.lineTo(-7, 1);
        g.closePath();
        g.fill();
        // 毒液残痕
        g.fillStyle = "rgba(154,222,94,0.45)";
        g.beginPath();
        g.ellipse(-12, 6, 10, 3, 0.1, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "rgba(80,104,56,0.5)";
        g.beginPath();
        g.ellipse(16, 4, 8, 3, 0, 0, Math.PI * 2);
        g.fill();
        return;
      }
      // 墙体（砂岩大块）
      var wall = g.createLinearGradient(0, -72, 0, 2);
      wall.addColorStop(0, warning || active ? "#d2b379" : "#b99a66");
      wall.addColorStop(0.42, "#8a6d47");
      wall.addColorStop(1, "#45331f");
      g.fillStyle = wall;
      g.strokeStyle = "rgba(42,28,15,0.88)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(-28, 3);
      g.lineTo(-26, -58);
      g.lineTo(-18, -68);
      g.lineTo(17, -68);
      g.lineTo(26, -58);
      g.lineTo(28, 3);
      g.lineTo(14, 8);
      g.lineTo(-14, 8);
      g.closePath();
      g.fill();
      g.stroke();
      // 石砌缝
      g.strokeStyle = "rgba(48,31,16,0.5)";
      g.lineWidth = 1.2;
      [-48, -24].forEach(function (y) {
        g.beginPath();
        g.moveTo(-25, y);
        g.lineTo(25, y);
        g.stroke();
      });
      g.beginPath();
      g.moveTo(-8, -68);
      g.lineTo(-8, -48);
      g.moveTo(10, -48);
      g.lineTo(10, -24);
      g.moveTo(-6, -24);
      g.lineTo(-6, 2);
      g.stroke();
      // 压顶石 + 青铜箍
      var cap = g.createLinearGradient(0, -74, 0, -62);
      cap.addColorStop(0, "#e0c48f");
      cap.addColorStop(0.5, "#a38252");
      cap.addColorStop(1, "#574126");
      g.fillStyle = cap;
      g.strokeStyle = "rgba(250,222,164,0.55)";
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(-31, -62);
      g.lineTo(-19, -72);
      g.lineTo(19, -72);
      g.lineTo(31, -62);
      g.lineTo(17, -56);
      g.lineTo(-17, -56);
      g.closePath();
      g.fill();
      g.stroke();
      // 青铜日轮 / 蛇纹
      g.save();
      g.strokeStyle = "rgba(255,224,150,0.55)";
      g.lineWidth = 2;
      g.beginPath();
      g.arc(0, -64, 6, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.moveTo(-6, -64);
      g.lineTo(6, -64);
      g.moveTo(0, -70);
      g.lineTo(0, -58);
      g.stroke();
      g.restore();
      g.strokeStyle = "rgba(255,226,160,0.3)";
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(-22, -8);
      g.bezierCurveTo(-13, -16, -22, -24, -20, -32);
      g.moveTo(22, -8);
      g.bezierCurveTo(13, -16, 22, -24, 20, -32);
      g.stroke();
      // 青铜箭槽（三孔）
      [-14, 0, 14].forEach(function (sx, index) {
        g.fillStyle = "rgba(9,7,5,0.95)";
        roundedRectPath(g, sx - 5.2, -52, 10.4, 30, 3);
        g.fill();
        g.strokeStyle = "rgba(224,190,126,0.55)";
        g.lineWidth = 1.4;
        g.stroke();
        g.fillStyle = "#b98a48";
        g.fillRect(sx - 6.6, -54, 13.2, 4);
        g.fillStyle = "rgba(255,230,170,0.4)";
        g.fillRect(sx - 6.6, -54, 13.2, 1.2);
        // 槽内绿光 / 毒箭
        var lit = warning || active;
        g.save();
        g.shadowColor = "rgba(170,255,100,0.95)";
        g.shadowBlur = lit ? 12 : 5;
        g.fillStyle = lit ? "rgba(214,255,160,0.96)" : "rgba(154,222,94,0.58)";
        g.beginPath();
        g.moveTo(sx, -29);
        g.lineTo(sx - 3.4, -37);
        g.lineTo(sx + 3.4, -37);
        g.closePath();
        g.fill();
        g.fillRect(sx - 1.2, -47, 2.4, 10);
        g.restore();
        if (lit) {
          var ph = (time * 1.6 + index * 0.25) % 1;
          spark(g, sx + Math.sin(index * 2 + time) * 2, -52 - ph * 22, 1.5, "#d8ff9a", (1 - ph) * 0.6);
        }
      });
      // 青苔 / 裂缝 / 沙尘
      g.fillStyle = "rgba(72,102,48,0.56)";
      g.beginPath();
      g.ellipse(-21, 2, 12, 4, 0, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.ellipse(19, 4, 9, 3.4, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(40,26,14,0.7)";
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(19, -58);
      g.lineTo(14, -46);
      g.lineTo(20, -38);
      g.stroke();
      // 地面毒雾
      if (warning || active) {
        for (var m = 0; m < 4; m += 1) {
          var mp = (time * 0.5 + m * 0.25) % 1;
          g.globalAlpha = (1 - mp) * 0.22;
          g.fillStyle = "#b6f080";
          g.beginPath();
          g.arc(-16 + m * 10 + Math.sin(time + m) * 3, -6 - mp * 12, 3 + mp * 4, 0, Math.PI * 2);
          g.fill();
        }
        g.globalAlpha = 1;
      }
    });
  }

  // 石摆锤：青铜轴 + 石刃摆锤 + 铁链；预警摆动，破坏石刃落地 / 断链。
  function drawStonePendulumM25(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var warning = state === "warning";
    var active = state === "active";
    var hx = typeof trap.headX === "number" ? trap.headX : trap.x;
    var hy = typeof trap.headY === "number" ? trap.headY : trap.y + (def.armLength || 90);
    groundShadow(ctx, trap.x, trap.y, 40, 16, 0.44);
    groundGlow(ctx, trap.x, trap.y, 64, warning || active ? RED : AMBER, broken ? 0.02 : (warning || active ? 0.12 : 0.07));
    if (!broken) {
      // 摆动轨迹弧
      ctx.save();
      ctx.strokeStyle = warning || active ? "rgba(255,190,110,0.4)" : "rgba(229,197,134,0.26)";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 8]);
      ctx.beginPath();
      ctx.ellipse(trap.x, trap.y, (def.armLength || 90) * 0.9, (def.armLength || 90) * 0.72, 0, Math.PI * 0.2, Math.PI * 0.8);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      groundShadow(ctx, hx, hy, 32, 12, 0.46);
    } else {
      stateRing(ctx, trap.x, trap.y, 42, "broken", AMBER, time, 0.8);
      groundShadow(ctx, hx, hy, 36, 14, 0.46);
    }
    // 铁链（从支架顶端到摆锤）
    if (!broken) {
      var px = trap.x, py = trap.y - 86;
      var links = 8;
      ctx.save();
      for (var l = 0; l < links; l += 1) {
        var t = (l + 0.5) / links;
        var lx = px + (hx - px) * t;
        var ly = py + (hy - 8 - py) * t;
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(Math.atan2(hy - 8 - py, hx - px) + Math.PI / 2);
        ctx.strokeStyle = "rgba(18,18,15,0.9)";
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.ellipse(0, 0, 4.2, 6.2, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = "rgba(210,182,124,0.42)";
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.ellipse(-1, -1, 2.8, 4.4, 0, Math.PI * 1.05, Math.PI * 1.55);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }
    // 石制支架（billboard）
    billboardAt(ctx, trap.x, trap.y, function (g) {
      var post = g.createLinearGradient(-28, 0, 28, 0);
      post.addColorStop(0, "#c6aa78");
      post.addColorStop(0.42, "#8c7048");
      post.addColorStop(1, "#3d2d1b");
      g.fillStyle = post;
      g.strokeStyle = "rgba(255,226,165,0.45)";
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(-29, 2);
      g.lineTo(-24, -78);
      g.lineTo(-15, -88);
      g.lineTo(15, -88);
      g.lineTo(24, -78);
      g.lineTo(29, 2);
      g.lineTo(15, 7);
      g.lineTo(-15, 7);
      g.closePath();
      g.fill();
      g.stroke();
      // 石砌分缝与日轮
      g.strokeStyle = "rgba(48,31,16,0.5)";
      g.lineWidth = 1.2;
      [-56, -28].forEach(function (y) {
        g.beginPath();
        g.moveTo(-24, y);
        g.lineTo(24, y);
        g.stroke();
      });
      g.save();
      g.translate(0, -60);
      g.scale(1, 0.75);
      sunDisc(g, 0, 0, 9, "rgba(255,224,148,0.62)", 12, 0.62);
      g.restore();
      // 青铜轴座
      g.fillStyle = "#6d4d24";
      roundedRectPath(g, -22, -84, 44, 10, 4);
      g.fill();
      g.strokeStyle = "rgba(255,224,160,0.5)";
      g.lineWidth = 1.4;
      g.stroke();
      g.fillStyle = "#d4a45c";
      g.beginPath();
      g.arc(-10, -79, 5, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.arc(10, -79, 5, 0, Math.PI * 2);
      g.fill();
      rivet(g, -10, -79, 1.6);
      rivet(g, 10, -79, 1.6);
      // 青苔
      g.fillStyle = "rgba(72,102,48,0.5)";
      g.beginPath();
      g.ellipse(-18, 2, 12, 4, 0, 0, Math.PI * 2);
      g.fill();
      // 裂纹
      g.strokeStyle = "rgba(40,26,14,0.7)";
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(8, -86);
      g.lineTo(2, -72);
      g.lineTo(10, -60);
      g.stroke();
      if (warning || active) {
        g.save();
        g.strokeStyle = "rgba(255,220,140,0.72)";
        g.lineWidth = 2;
        g.beginPath();
        g.arc(0, -79, 16, 0, Math.PI * 2);
        g.stroke();
        g.restore();
      }
    });
    if (broken) {
      // 落地石刃 + 断链
      billboardAt(ctx, hx, hy, function (g) {
        g.translate(0, 4);
        g.rotate(-0.34);
        var blade = g.createLinearGradient(-30, -18, 30, 14);
        blade.addColorStop(0, "#c7b18a");
        blade.addColorStop(0.42, "#8b7553");
        blade.addColorStop(1, "#3c3225");
        g.fillStyle = blade;
        g.strokeStyle = "rgba(30,22,14,0.9)";
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(-32, -2);
        g.lineTo(-22, -20);
        g.lineTo(2, -16);
        g.lineTo(31, -4);
        g.lineTo(20, 8);
        g.lineTo(-14, 11);
        g.closePath();
        g.fill();
        g.stroke();
        g.fillStyle = "rgba(72,102,48,0.45)";
        g.beginPath();
        g.ellipse(-16, 4, 12, 4, 0, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "rgba(255,226,160,0.36)";
        g.lineWidth = 1.3;
        g.beginPath();
        g.moveTo(-23, -17);
        g.lineTo(24, -5);
        g.stroke();
      });
      ctx.save();
      ctx.strokeStyle = "rgba(30,28,22,0.9)";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(trap.x, trap.y - 86);
      ctx.quadraticCurveTo(trap.x + 16, trap.y - 60, trap.x + 8, trap.y - 40);
      ctx.stroke();
      ctx.restore();
      return;
    }
    // 摆锤头：石刃 + 青铜箍 + 铁链环
    billboardAt(ctx, hx, hy, function (g) {
      var r = def.headRadius || 24;
      g.translate(0, -6);
      var stone = g.createRadialGradient(-r * 0.36, -r * 0.46, r * 0.08, 0, 0, r * 1.15);
      stone.addColorStop(0, "#e0caa0");
      stone.addColorStop(0.36, "#a48e68");
      stone.addColorStop(0.76, "#65533b");
      stone.addColorStop(1, "#2a241b");
      g.fillStyle = stone;
      g.strokeStyle = "rgba(28,21,14,0.9)";
      g.lineWidth = 2.2;
      g.beginPath();
      g.ellipse(0, 0, r * 1.1, r * 1.32, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      // 刃口高光
      g.strokeStyle = warning || active ? "rgba(255,232,170,0.86)" : "rgba(248,224,170,0.5)";
      g.lineWidth = 2.4;
      g.beginPath();
      g.arc(0, 0, r * 1.0, Math.PI * 1.08, Math.PI * 1.7);
      g.stroke();
      // 青铜箍
      g.strokeStyle = "#5c3d1c";
      g.lineWidth = 6;
      g.beginPath();
      g.ellipse(0, 0, r * 1.1, r * 0.42, 0, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = "#d4a45c";
      g.lineWidth = 3.4;
      g.beginPath();
      g.ellipse(0, 0, r * 1.1, r * 0.42, 0, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = "rgba(255,236,190,0.55)";
      g.lineWidth = 1.1;
      g.beginPath();
      g.ellipse(0, 0, r * 1.1, r * 0.42, 0, Math.PI * 1.05, Math.PI * 1.55);
      g.stroke();
      // 顶部链环
      g.fillStyle = "#b98a48";
      g.strokeStyle = "rgba(40,25,10,0.85)";
      g.lineWidth = 1.4;
      roundedRectPath(g, -6, -r * 1.36, 12, 10, 3);
      g.fill();
      g.stroke();
      // 刻纹 / 裂纹
      g.save();
      g.scale(1, 0.8);
      sunDisc(g, 0, 4, r * 0.36, "rgba(255,224,150,0.42)", 8, 0.6);
      g.restore();
      g.strokeStyle = "rgba(34,25,16,0.74)";
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(r * 0.2, -r * 1.2);
      g.lineTo(r * 0.02, -r * 0.72);
      g.lineTo(r * 0.22, -r * 0.34);
      g.stroke();
      // 运动拖影
      if (warning || active) {
        g.strokeStyle = "rgba(255,220,150,0.32)";
        g.lineWidth = 2.4;
        g.beginPath();
        g.arc(0, 0, r * 1.28, Math.PI * 1.2, Math.PI * 1.78);
        g.stroke();
        g.beginPath();
        g.arc(0, 0, r * 1.48, Math.PI * 1.3, Math.PI * 1.68);
        g.stroke();
      }
    });
    if (warning || active) {
      for (var s = 0; s < 4; s += 1) {
        var sp = (time * 1.8 + s * 0.25) % 1;
        spark(ctx, hx + Math.sin(time * 8 + s * 2) * 18, hy - 16 - sp * 18, 1.5, "#ffd68a", (1 - sp) * 0.55);
      }
    }
  }

  // 滚石机关：日轮纹石球 + 青铜箍 + 石座；预警震动，激活滚动，破坏碎裂。
  function drawRollingStoneM25(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var warning = state === "warning";
    var active = state === "active" || trap.state === "rolling";
    var r = def.hitRadius || 26;
    var sx = active ? trap.stoneX : trap.x;
    var sy = active ? trap.stoneY : trap.y;
    groundShadow(ctx, trap.x, trap.y, 38, 15, 0.4);
    if (warning) { stateRing(ctx, trap.x, trap.y, 44, "warning", AMBER, time); }
    if (broken) { stateRing(ctx, trap.x, trap.y, 38, "broken", AMBER, time, 0.8); }
    // 石座 / 压力板
    ctx.save();
    ctx.translate(trap.x, trap.y);
    ctx.fillStyle = "rgba(8,6,4,0.5)";
    ctx.beginPath();
    ctx.ellipse(2, 5, 38, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    var plate = ctx.createLinearGradient(-34, -22, 34, 22);
    plate.addColorStop(0, broken ? "#7b6a53" : "#a98c5f");
    plate.addColorStop(0.45, broken ? "#4d4132" : "#735a3b");
    plate.addColorStop(1, "#2a2118");
    ctx.fillStyle = plate;
    ctx.strokeStyle = warning ? "rgba(255,218,132,0.86)" : "rgba(40,27,15,0.9)";
    ctx.lineWidth = warning ? 2.8 : 2.2;
    ctx.beginPath();
    ctx.moveTo(-36, 0);
    ctx.lineTo(-23, -21);
    ctx.lineTo(15, -24);
    ctx.lineTo(36, -3);
    ctx.lineTo(25, 18);
    ctx.lineTo(-15, 22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 日轮刻纹
    ctx.save();
    ctx.translate(0, -1);
    ctx.scale(1, 0.64);
    sunDisc(ctx, 0, 0, 18, warning ? "rgba(255,232,160,0.82)" : "rgba(255,220,140,0.38)", 12, 0.7);
    ctx.restore();
    if (broken) {
      // 裂开的石座与碎石
      ctx.strokeStyle = "rgba(20,14,9,0.9)";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-20, -15);
      ctx.lineTo(-5, -2);
      ctx.lineTo(-14, 12);
      ctx.moveTo(6, -18);
      ctx.lineTo(14, -2);
      ctx.lineTo(4, 16);
      ctx.stroke();
      for (var c = 0; c < 6; c += 1) {
        var ca = c * 1.05 + 0.4;
        ctx.save();
        ctx.translate(Math.cos(ca) * 28, Math.sin(ca) * 15 + 2);
        ctx.rotate(ca);
        ctx.fillStyle = c % 2 ? "#8e7757" : "#5d4c37";
        ctx.strokeStyle = "rgba(40,27,15,0.7)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-7, 1);
        ctx.lineTo(-3, -5);
        ctx.lineTo(6, -4);
        ctx.lineTo(8, 3);
        ctx.lineTo(0, 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
      return;
    }
    ctx.restore();
    // 石球（静止 / 滚动）
    if (active) {
      groundShadow(ctx, sx, sy, 34, 13, 0.48);
      ctx.save();
      ctx.strokeStyle = "rgba(214,184,124,0.24)";
      ctx.lineWidth = 9;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(trap.x, trap.y - 3);
      ctx.lineTo(sx, sy - 3);
      ctx.stroke();
      ctx.strokeStyle = "rgba(246,222,170,0.28)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(trap.x, trap.y - 12);
      ctx.lineTo(sx, sy - 12);
      ctx.stroke();
      // 滚动尘
      for (var dust = 0; dust < 6; dust += 1) {
        var ph = (time * 1.4 + dust * 0.18) % 1;
        ctx.globalAlpha = (1 - ph) * 0.24;
        ctx.fillStyle = "#c9ab76";
        ctx.beginPath();
        ctx.arc(sx - Math.cos(trap.direction || 0) * (14 + ph * 36) + Math.sin(dust * 3 + time) * 11, sy + 7 - ph * 12, 5 + ph * 8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else {
      groundShadow(ctx, trap.x, trap.y - 2, 28, 12, 0.44);
    }
    var jitter = warning ? Math.sin(time * 38) * 1.4 : 0;
    billboardAt(ctx, sx + jitter, sy, function (g) {
      g.save();
      g.translate(0, -r);
      if (active) { g.rotate(((trap.traveled || 0) / Math.max(1, r)) * 0.92); }
      // 石球体积
      var ball = g.createRadialGradient(-r * 0.36, -r * 0.48, r * 0.06, 0, 0, r * 1.16);
      ball.addColorStop(0, "#e5d2aa");
      ball.addColorStop(0.32, "#b7a07a");
      ball.addColorStop(0.7, "#756247");
      ball.addColorStop(1, "#2a241c");
      g.fillStyle = ball;
      g.strokeStyle = "rgba(28,21,15,0.92)";
      g.lineWidth = 2.2;
      g.beginPath();
      g.arc(0, 0, r, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      // 青铜箍（两条）
      g.strokeStyle = "#5a3d1d";
      g.lineWidth = 6;
      g.beginPath();
      g.ellipse(0, 0, r * 0.98, r * 0.3, 0, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = "#d4a45c";
      g.lineWidth = 3.2;
      g.beginPath();
      g.ellipse(0, 0, r * 0.98, r * 0.3, 0, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = "rgba(255,236,188,0.55)";
      g.lineWidth = 1.1;
      g.beginPath();
      g.ellipse(0, 0, r * 0.98, r * 0.3, 0, Math.PI * 1.05, Math.PI * 1.55);
      g.stroke();
      // 日轮刻纹
      sunDisc(g, 0, 0, r * 0.44, "rgba(255,224,148,0.52)", 10, 0.66);
      // 裂纹 / 磨损
      g.strokeStyle = "rgba(40,28,18,0.7)";
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(-r * 0.24, -r * 0.82);
      g.lineTo(-r * 0.04, -r * 0.44);
      g.lineTo(-r * 0.2, -r * 0.08);
      g.stroke();
      g.strokeStyle = "rgba(248,230,188,0.42)";
      g.lineWidth = 2;
      g.beginPath();
      g.arc(0, 0, r - 3.4, Math.PI * 1.08, Math.PI * 1.55);
      g.stroke();
      g.restore();
    });
    if (warning) {
      for (var d = 0; d < 5; d += 1) {
        var dp = (time * 1.5 + d * 0.22) % 1;
        spark(ctx, trap.x + Math.sin(d * 2.2 + time) * 26, trap.y - 6 - dp * 12, 1.4, "#ffe0a0", (1 - dp) * 0.55);
      }
    }
  }

  // 圣火盆：青铜火盆 + 石座 + 余烬 / 火焰 / 热浪；破坏倾倒余烟。
  function drawSacredBrazierM25(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var warning = state === "warning";
    var active = state === "active";
    var lit = warning || active;
    groundShadow(ctx, trap.x, trap.y, 38, 15, 0.46);
    groundGlow(ctx, trap.x, trap.y, def.radius || 90, [255, 150, 60], broken ? 0.02 : (lit ? 0.2 : 0.1));
    if (broken) { stateRing(ctx, trap.x, trap.y, 38, "broken", AMBER, time, 0.8); }
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        // 倾倒的青铜火盆 + 碎石座 + 余烟
        var base = g.createLinearGradient(-26, 0, 26, 0);
        base.addColorStop(0, "#9d855d");
        base.addColorStop(0.5, "#655036");
        base.addColorStop(1, "#2c2218");
        g.fillStyle = base;
        g.strokeStyle = "rgba(214,184,130,0.42)";
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(-25, 2);
        g.lineTo(-18, -18);
        g.lineTo(-6, -13);
        g.lineTo(4, -24);
        g.lineTo(14, -12);
        g.lineTo(26, -4);
        g.lineTo(12, 7);
        g.lineTo(-10, 7);
        g.closePath();
        g.fill();
        g.stroke();
        g.save();
        g.translate(6, -8);
        g.rotate(0.62);
        var bowl = g.createLinearGradient(-26, -12, 26, 12);
        bowl.addColorStop(0, "#d6b36d");
        bowl.addColorStop(0.45, "#8b6739");
        bowl.addColorStop(1, "#3b2a1a");
        g.fillStyle = bowl;
        g.strokeStyle = "rgba(250,222,160,0.46)";
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(-26, -4);
        g.quadraticCurveTo(-18, 13, 0, 14);
        g.quadraticCurveTo(18, 13, 26, -4);
        g.lineTo(18, -8);
        g.lineTo(-18, -8);
        g.closePath();
        g.fill();
        g.stroke();
        g.fillStyle = "#2a1d14";
        g.beginPath();
        g.ellipse(0, -5, 20, 5, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
        // 余烬与余烟
        for (var e = 0; e < 4; e += 1) {
          spark(g, -8 + e * 6, -2 - (e % 2) * 3, 1.6, "#ff9b52", 0.5 + Math.sin(time * 5 + e) * 0.2);
        }
        smokePuffs(g, 4, -14, time, 5, "#777069", 0.3, 0.95);
        return;
      }
      // 石座
      var ped = g.createLinearGradient(-26, 0, 26, 0);
      ped.addColorStop(0, "#c2a676");
      ped.addColorStop(0.42, "#88704a");
      ped.addColorStop(1, "#3a2c1d");
      g.fillStyle = ped;
      g.strokeStyle = "rgba(255,226,164,0.45)";
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(-25, 2);
      g.lineTo(-18, -30);
      g.lineTo(-13, -42);
      g.lineTo(14, -42);
      g.lineTo(19, -30);
      g.lineTo(26, 2);
      g.lineTo(13, 8);
      g.lineTo(-13, 8);
      g.closePath();
      g.fill();
      g.stroke();
      g.strokeStyle = "rgba(255,214,138,0.42)";
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(-15, -24);
      g.lineTo(15, -24);
      g.moveTo(-11, -12);
      g.lineTo(11, -12);
      g.stroke();
      // 日轮
      g.save();
      g.translate(0, -19);
      g.scale(1, 0.8);
      sunDisc(g, 0, 0, 7, "rgba(255,224,150,0.55)", 10, 0.62);
      g.restore();
      // 青铜火盆
      var bowl = g.createLinearGradient(-30, -64, 30, -36);
      bowl.addColorStop(0, "#e8c681");
      bowl.addColorStop(0.38, "#a47a44");
      bowl.addColorStop(1, "#3e2b1b");
      g.fillStyle = bowl;
      g.strokeStyle = "rgba(255,230,170,0.5)";
      g.lineWidth = 1.9;
      g.beginPath();
      g.moveTo(-30, -60);
      g.quadraticCurveTo(-26, -40, 0, -39);
      g.quadraticCurveTo(26, -40, 30, -60);
      g.lineTo(21, -64);
      g.lineTo(-21, -64);
      g.closePath();
      g.fill();
      g.stroke();
      // 盆沿 / 铜环
      g.fillStyle = "#352318";
      g.beginPath();
      g.ellipse(0, -63, 24, 7.4, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "#d4a45c";
      g.lineWidth = 3;
      g.beginPath();
      g.ellipse(0, -63, 24, 7.4, 0, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = "rgba(255,238,190,0.55)";
      g.lineWidth = 1.2;
      g.beginPath();
      g.ellipse(0, -63, 24, 7.4, 0, Math.PI * 1.05, Math.PI * 1.55);
      g.stroke();
      // 盆身兽面 / 铆钉
      for (var b = -2; b <= 2; b += 1) { rivet(g, b * 10, -49 + Math.abs(b) * 1.5, 1.8); }
      // 火舌
      g.save();
      g.globalCompositeOperation = "lighter";
      var scale = (lit ? 30 : 16) + Math.sin(time * 5) * 2;
      paintFlame(g, 0, -60, scale * 1.34, time, 1.2, "rgba(255,139,43,0.9)", "rgba(210,52,14,0.78)");
      paintFlame(g, -10, -60, scale * 0.9, time + 0.7, 2.4, "rgba(255,195,83,0.92)", "rgba(255,100,23,0.78)");
      paintFlame(g, 10, -60, scale * 0.82, time + 1.4, 3.1, "rgba(255,205,100,0.92)", "rgba(255,111,26,0.72)");
      paintFlame(g, 0, -60, scale * 0.62, time + 0.3, 4.3, "rgba(255,247,203,0.96)", "rgba(255,188,75,0.78)");
      if (!lit) {
        // 待机余烬
        for (var ember = 0; ember < 6; ember += 1) {
          var ep = (time * 0.4 + ember * 0.17) % 1;
          spark(g, -12 + ember * 5, -63 - ep * 12, 1.3, "#ffb35c", (1 - ep) * 0.55);
        }
      }
      g.restore();
      if (lit) {
        for (var sparkle = 0; sparkle < 12; sparkle += 1) {
          var phase = (time * 0.68 + sparkle * 0.17) % 1;
          spark(g, Math.sin(time * 2 + sparkle) * 16 * phase, -70 - phase * 52, 1.2 + (1 - phase) * 1.4, sparkle % 2 ? "#ffe4a0" : "#ff9f45", (1 - phase) * 0.86);
        }
        // 热浪
        g.strokeStyle = "rgba(255,196,130,0.24)";
        g.lineWidth = 1.8;
        for (var wave = 0; wave < 3; wave += 1) {
          var wy = -90 - ((time * 20 + wave * 14) % 30);
          g.beginPath();
          g.moveTo(-18 + wave * 9, wy);
          g.bezierCurveTo(-10 + wave * 9, wy - 7, 4 + wave * 9, wy + 7, 14 + wave * 9, wy - 2);
          g.stroke();
        }
      }
    });
  }

  // 献祭祭坛：砂岩祭坛 + 青铜血槽 / 日纹 + 金杯红宝石；预警红光，破坏裂开。
  function drawSacrificeAltarM25(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var used = Boolean(trap.used) || broken;
    var charging = !used && (trap.standTimer > 0 || state === "warning" || state === "active");
    groundGlow(ctx, trap.x, trap.y, (def.radius || 34) * 1.62, [255, 140, 78], used ? 0.02 : (charging ? 0.24 : 0.08));
    // 地面献祭法阵
    ctx.save();
    ctx.translate(trap.x, trap.y);
    ctx.strokeStyle = used ? "rgba(126,104,82,0.32)" : (charging ? "rgba(255,206,112,0.9)" : "rgba(234,157,91,0.58)");
    ctx.lineWidth = charging ? 2.8 : 1.8;
    ctx.beginPath();
    ctx.ellipse(0, 0, 38, 24, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, 0, 28, 18, 0, 0, Math.PI * 2);
    ctx.stroke();
    for (var rune = 0; rune < 8; rune += 1) {
      var a = rune * Math.PI / 4 + (charging ? time * 0.7 : 0);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 32, Math.sin(a) * 20);
      ctx.lineTo(Math.cos(a + 0.16) * 37, Math.sin(a + 0.16) * 23);
      ctx.stroke();
    }
    ctx.restore();
    if (broken) { stateRing(ctx, trap.x, trap.y, 38, "broken", AMBER, time, 0.8); }
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        // 裂开的祭台 + 倒下的金杯
        var st = g.createLinearGradient(-28, -34, 28, 6);
        st.addColorStop(0, "#8f7a5d");
        st.addColorStop(0.5, "#5d4a35");
        st.addColorStop(1, "#2a2017");
        g.fillStyle = st;
        g.strokeStyle = "rgba(200,172,122,0.5)";
        g.lineWidth = 1.7;
        g.beginPath();
        g.moveTo(-30, 4);
        g.lineTo(-24, -18);
        g.lineTo(-14, -33);
        g.lineTo(0, -26);
        g.lineTo(12, -36);
        g.lineTo(25, -16);
        g.lineTo(30, 4);
        g.lineTo(13, 9);
        g.lineTo(-13, 9);
        g.closePath();
        g.fill();
        g.stroke();
        g.strokeStyle = "rgba(18,12,8,0.9)";
        g.lineWidth = 2.4;
        g.beginPath();
        g.moveTo(-2, -28);
        g.lineTo(6, -12);
        g.lineTo(-4, 2);
        g.lineTo(2, 9);
        g.moveTo(18, -30);
        g.lineTo(10, -14);
        g.stroke();
        // 暗红血槽
        g.strokeStyle = "rgba(128,38,28,0.6)";
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(-14, -8);
        g.lineTo(10, -8);
        g.stroke();
        // 倒下的金杯
        g.save();
        g.translate(20, 4);
        g.rotate(1.0);
        g.fillStyle = "#cfa75e";
        g.strokeStyle = "#ffe3a1";
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(-8, -4);
        g.quadraticCurveTo(-8, 5, 0, 5);
        g.quadraticCurveTo(8, 5, 8, -4);
        g.closePath();
        g.fill();
        g.stroke();
        g.restore();
        return;
      }
      // 台阶石座
      var base = g.createLinearGradient(-32, 0, 32, 0);
      base.addColorStop(0, "#c8ad7e");
      base.addColorStop(0.42, "#8d724b");
      base.addColorStop(1, "#3b2c1c");
      g.fillStyle = base;
      g.strokeStyle = "rgba(255,226,164,0.46)";
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(-32, 4);
      g.lineTo(-25, -12);
      g.lineTo(-20, -28);
      g.lineTo(-16, -38);
      g.lineTo(16, -38);
      g.lineTo(21, -27);
      g.lineTo(26, -12);
      g.lineTo(32, 4);
      g.lineTo(15, 9);
      g.lineTo(-15, 9);
      g.closePath();
      g.fill();
      g.stroke();
      // 台面
      var top = g.createLinearGradient(-26, -44, 26, -26);
      top.addColorStop(0, "#dcc08c");
      top.addColorStop(0.5, "#ad8c5b");
      top.addColorStop(1, "#6d5334");
      g.fillStyle = top;
      g.strokeStyle = charging ? "rgba(255,214,140,0.86)" : "rgba(255,226,164,0.5)";
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(-27, -33);
      g.lineTo(-19, -44);
      g.lineTo(20, -44);
      g.lineTo(28, -33);
      g.lineTo(17, -28);
      g.lineTo(-17, -28);
      g.closePath();
      g.fill();
      g.stroke();
      // 青铜血槽（日纹 + 十字槽）
      g.strokeStyle = charging ? "rgba(255,120,84,0.95)" : "rgba(255,120,84,0.62)";
      g.lineWidth = charging ? 3 : 2.2;
      g.save();
      g.shadowColor = charging ? "rgba(255,100,70,0.9)" : "rgba(255,100,70,0.4)";
      g.shadowBlur = charging ? 10 : 4;
      g.beginPath();
      g.moveTo(-20, -36);
      g.lineTo(20, -36);
      g.moveTo(0, -44);
      g.lineTo(0, -28);
      g.stroke();
      g.restore();
      g.save();
      g.translate(0, -36);
      g.scale(1, 0.7);
      sunDisc(g, 0, 0, 6, "rgba(255,190,110,0.6)", 10, 0.62);
      g.restore();
      // 金杯 / 红宝石
      if (!used) {
        g.fillStyle = "#d9b267";
        g.strokeStyle = "#ffe9b0";
        g.lineWidth = 1.3;
        g.beginPath();
        g.moveTo(-9, -47);
        g.quadraticCurveTo(-9, -37, 0, -37);
        g.quadraticCurveTo(9, -37, 9, -47);
        g.closePath();
        g.fill();
        g.stroke();
        g.fillRect(-1.8, -37, 3.6, 6);
        g.fillRect(-6, -31, 12, 2.6);
        g.save();
        g.shadowColor = "#ff6c4a";
        g.shadowBlur = charging ? 18 : 9;
        g.fillStyle = charging ? "rgba(255,150,110,0.98)" : "rgba(255,104,78,0.92)";
        g.beginPath();
        g.arc(0, -49, 4.2 + (charging ? Math.sin(time * 8) * 1.3 : 0), 0, Math.PI * 2);
        g.fill();
        g.restore();
      } else {
        g.fillStyle = "rgba(70,64,55,0.92)";
        g.beginPath();
        g.moveTo(-8, -45);
        g.lineTo(-2, -37);
        g.lineTo(8, -43);
        g.lineTo(4, -36);
        g.closePath();
        g.fill();
      }
      // 裂纹与干涸血迹
      g.strokeStyle = "rgba(29,21,15,0.72)";
      g.lineWidth = 1.3;
      g.beginPath();
      g.moveTo(19, -31);
      g.lineTo(13, -20);
      g.lineTo(20, -10);
      g.moveTo(-18, -26);
      g.lineTo(-11, -16);
      g.stroke();
      g.strokeStyle = "rgba(122,34,24,0.42)";
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(-8, -22);
      g.quadraticCurveTo(-2, -12, 6, -18);
      g.stroke();
      // 献祭光粒
      if (charging) {
        for (var mote = 0; mote < 8; mote += 1) {
          var mp = (time * 0.6 + mote * 0.17) % 1;
          spark(g, Math.sin(time * 2 + mote * 1.7) * 22, -42 - mp * 36, 1.4, mote % 2 ? "#ffd59a" : "#ff9870", (1 - mp) * 0.65);
        }
      }
    });
  }

  // 复活祭坛：日轮 / 复活符文石坛 + 绿金核；破坏后符文熄灭。
  function drawResurrectionAltarM25(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var pulse = trap.pulseFx > 0 ? trap.pulseFx / 0.6 : 0;
    var pulseColor = [180, 255, 170];
    groundGlow(ctx, trap.x, trap.y, 80 + pulse * 34, [130, 244, 150], broken ? 0.02 : 0.14 + pulse * 0.18);
    stateRing(ctx, trap.x, trap.y, 48 + pulse * 12, broken ? "broken" : "active", pulseColor, time, 0.74);
    // 地面符文环
    ctx.save();
    ctx.translate(trap.x, trap.y);
    ctx.strokeStyle = broken ? "rgba(112,122,102,0.3)" : "rgba(255,224,150,0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 42, 27, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = broken ? "rgba(112,122,102,0.2)" : "rgba(160,255,170,0.42)";
    ctx.beginPath();
    ctx.ellipse(0, 0, 32, 20, 0, 0, Math.PI * 2);
    ctx.stroke();
    for (var r = 0; r < 8; r += 1) {
      var ra = r * Math.PI / 4 + (broken ? 0 : time * 0.2);
      ctx.beginPath();
      ctx.moveTo(Math.cos(ra) * 36, Math.sin(ra) * 22);
      ctx.lineTo(Math.cos(ra + 0.12) * 42, Math.sin(ra + 0.12) * 26);
      ctx.stroke();
    }
    ctx.restore();
    if (trap.pulseFx > 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(206,255,190," + (0.3 + pulse * 0.55).toFixed(3) + ")";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(trap.x, trap.y + 2, 62 + (1 - pulse) * 52, 42 + (1 - pulse) * 34, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        // 裂开的石坛 + 熄灭的日轮 + 倒下的水晶
        var base = g.createLinearGradient(-28, -34, 28, 6);
        base.addColorStop(0, "#9a9276");
        base.addColorStop(0.45, "#635f4e");
        base.addColorStop(1, "#2c2d25");
        g.fillStyle = base;
        g.strokeStyle = "rgba(204,202,170,0.5)";
        g.lineWidth = 1.7;
        g.beginPath();
        g.moveTo(-30, 3);
        g.lineTo(-23, -16);
        g.lineTo(-14, -34);
        g.lineTo(-2, -25);
        g.lineTo(10, -36);
        g.lineTo(23, -14);
        g.lineTo(30, 3);
        g.lineTo(14, 9);
        g.lineTo(-14, 9);
        g.closePath();
        g.fill();
        g.stroke();
        // 熄灭的日轮
        g.save();
        g.strokeStyle = "rgba(120,124,104,0.55)";
        g.lineWidth = 2;
        g.beginPath();
        g.arc(0, -13, 13, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.moveTo(-19, -13);
        g.lineTo(19, -13);
        g.moveTo(0, -32);
        g.lineTo(0, 6);
        g.stroke();
        g.restore();
        g.strokeStyle = "rgba(18,16,12,0.86)";
        g.lineWidth = 2.2;
        g.beginPath();
        g.moveTo(-4, -28);
        g.lineTo(5, -12);
        g.lineTo(-3, 1);
        g.lineTo(3, 9);
        g.stroke();
        // 倒在地上的水晶
        g.save();
        g.translate(22, 4);
        g.rotate(1.2);
        g.fillStyle = "rgba(126,142,126,0.8)";
        g.strokeStyle = "rgba(200,220,190,0.4)";
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(0, -16);
        g.lineTo(8, 0);
        g.lineTo(3, 15);
        g.lineTo(-5, 13);
        g.lineTo(-8, -1);
        g.closePath();
        g.fill();
        g.stroke();
        g.restore();
        return;
      }
      // 砂岩八角台
      var base = g.createLinearGradient(-30, 0, 30, 0);
      base.addColorStop(0, "#d2b98a");
      base.addColorStop(0.42, "#947a52");
      base.addColorStop(1, "#3e3020");
      g.fillStyle = base;
      g.strokeStyle = "rgba(255,230,170,0.5)";
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(-28, 3);
      g.lineTo(-22, -18);
      g.lineTo(-14, -32);
      g.lineTo(14, -32);
      g.lineTo(22, -18);
      g.lineTo(28, 3);
      g.lineTo(14, 8);
      g.lineTo(-14, 8);
      g.closePath();
      g.fill();
      g.stroke();
      // 青铜日轮拱架
      g.strokeStyle = "#5c3d1c";
      g.lineWidth = 7;
      g.beginPath();
      g.arc(0, -40, 23, Math.PI * 1.12, Math.PI * 1.88, true);
      g.stroke();
      g.strokeStyle = "#d4a45c";
      g.lineWidth = 4;
      g.beginPath();
      g.arc(0, -40, 23, Math.PI * 1.12, Math.PI * 1.88, true);
      g.stroke();
      g.strokeStyle = "rgba(255,238,190,0.55)";
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc(0, -40, 23, Math.PI * 1.2, Math.PI * 1.55, true);
      g.stroke();
      // 日轮底座刻纹
      g.save();
      g.translate(0, -11);
      g.scale(1, 0.76);
      sunDisc(g, 0, 0, 10, "rgba(255,224,150,0.62)", 12, 0.68);
      g.restore();
      // 悬浮水晶 / 绿金核
      var bob = Math.sin(time * 2.6) * 2.4 - pulse * 4;
      g.save();
      g.translate(0, -62 + bob);
      g.save();
      g.globalCompositeOperation = "lighter";
      var glow = g.createRadialGradient(0, 0, 1, 0, 0, 26 + pulse * 14);
      glow.addColorStop(0, "rgba(214,255,190,0.6)");
      glow.addColorStop(0.5, "rgba(255,226,150,0.28)");
      glow.addColorStop(1, "rgba(180,255,170,0)");
      g.fillStyle = glow;
      g.beginPath();
      g.arc(0, 0, 26 + pulse * 14, 0, Math.PI * 2);
      g.fill();
      g.restore();
      var crystal = g.createLinearGradient(-11, 0, 12, 0);
      crystal.addColorStop(0, "rgba(255,255,232,0.98)");
      crystal.addColorStop(0.38, "rgba(255,222,136,0.96)");
      crystal.addColorStop(0.7, "rgba(148,230,150,0.94)");
      crystal.addColorStop(1, "rgba(44,120,86,0.94)");
      g.fillStyle = crystal;
      g.strokeStyle = "rgba(246,255,214,0.85)";
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(0, -22);
      g.lineTo(11, -4);
      g.lineTo(5, 18);
      g.lineTo(-6, 19);
      g.lineTo(-11, -4);
      g.closePath();
      g.fill();
      g.stroke();
      g.strokeStyle = "rgba(255,255,235,0.6)";
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(0, -20);
      g.lineTo(-3, 17);
      g.moveTo(0, -20);
      g.lineTo(6, -3);
      g.stroke();
      g.fillStyle = "rgba(255,255,225,0.92)";
      g.beginPath();
      g.arc(0, -2, 3.2 + pulse * 1.5, 0, Math.PI * 2);
      g.fill();
      g.restore();
      // 上升光粒
      for (var mote = 0; mote < 9; mote += 1) {
        var mp = (time * 0.42 + mote * 0.15) % 1;
        g.globalAlpha = (1 - mp) * 0.78;
        g.fillStyle = mote % 2 ? "#f4ffd8" : "#a8f4a8";
        g.beginPath();
        g.arc(Math.sin(time * 2 + mote * 1.7) * 21, -46 - mp * 44, 1.4, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
    });
  }

  // 石棺：石棺 + 青铜面具 / 棺盖；预警棺盖震动，复活读条，破坏掀盖碎裂。
  function drawSarcophagusM25(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var pending = trap.pendingRevive;
    var used = Boolean(trap.used);
    groundShadow(ctx, trap.x, trap.y, 42, 17, 0.48);
    groundGlow(ctx, trap.x, trap.y, 52, pending ? [255, 222, 140] : [255, 203, 119], broken ? 0.02 : (pending ? 0.2 : 0.06));
    if (pending) {
      var ratio = clamp(pending.timer / Math.max(0.001, def.delay || 1), 0, 1);
      ctx.save();
      ctx.strokeStyle = "rgba(255,224,140,0.86)";
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.ellipse(trap.x, trap.y, 44, 29, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      ctx.stroke();
      ctx.restore();
    }
    if (broken) { stateRing(ctx, trap.x, trap.y, 40, "broken", AMBER, time, 0.8); }
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        // 掀开的棺盖 + 裂开的棺身 + 青铜面具残片
        var body = g.createLinearGradient(-30, -26, 30, 8);
        body.addColorStop(0, "#8f846d");
        body.addColorStop(0.5, "#5e5544");
        body.addColorStop(1, "#28241e");
        g.fillStyle = body;
        g.strokeStyle = "rgba(214,196,152,0.5)";
        g.lineWidth = 1.8;
        g.beginPath();
        g.moveTo(-30, 4);
        g.lineTo(-25, -16);
        g.lineTo(-16, -28);
        g.lineTo(0, -20);
        g.lineTo(14, -29);
        g.lineTo(25, -14);
        g.lineTo(31, 4);
        g.lineTo(16, 9);
        g.lineTo(-15, 9);
        g.closePath();
        g.fill();
        g.stroke();
        // 棺内暗腔
        g.fillStyle = "rgba(4,5,4,0.88)";
        g.beginPath();
        g.ellipse(0, -8, 18, 9, 0, 0, Math.PI * 2);
        g.fill();
        // 掀翻的棺盖（右后方）
        g.save();
        g.translate(22, -18);
        g.rotate(0.42);
        var lid = g.createLinearGradient(-26, -12, 26, 12);
        lid.addColorStop(0, "#c3ae84");
        lid.addColorStop(0.5, "#8a7654");
        lid.addColorStop(1, "#4b3d2b");
        g.fillStyle = lid;
        g.strokeStyle = "rgba(250,222,168,0.5)";
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(-26, -8);
        g.lineTo(-14, -18);
        g.lineTo(15, -16);
        g.lineTo(26, -4);
        g.lineTo(16, 9);
        g.lineTo(-15, 10);
        g.closePath();
        g.fill();
        g.stroke();
        // 面具裂纹
        g.strokeStyle = "rgba(40,28,16,0.8)";
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(-3, -13);
        g.lineTo(4, -3);
        g.lineTo(-2, 5);
        g.stroke();
        g.restore();
        // 碎块
        for (var s = 0; s < 5; s += 1) {
          var sa = s * 1.15 + 0.4;
          g.save();
          g.translate(Math.cos(sa) * 32, 4 + Math.sin(sa) * 8);
          g.rotate(sa);
          g.fillStyle = s % 2 ? "#8f7a57" : "#5c4c37";
          g.fillRect(-4, -3, 8, 6);
          g.restore();
        }
        smokePuffs(g, -4, -12, time, 4, "#8a8274", 0.26, 0.9);
        return;
      }
      // 石棺底座与棺身
      var base = g.createLinearGradient(0, -6, 0, 8);
      base.addColorStop(0, "#9b8d73");
      base.addColorStop(0.5, "#625744");
      base.addColorStop(1, "#27221c");
      g.fillStyle = base;
      g.strokeStyle = "rgba(2,8,10,0.86)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(-34, 2);
      g.lineTo(-27, -7);
      g.lineTo(27, -7);
      g.lineTo(34, 2);
      g.lineTo(26, 10);
      g.lineTo(-26, 10);
      g.closePath();
      g.fill();
      g.stroke();
      var body = g.createLinearGradient(-30, -34, 30, 4);
      body.addColorStop(0, used ? "#77736a" : "#b39c76");
      body.addColorStop(0.5, used ? "#4c4a43" : "#77664c");
      body.addColorStop(1, "#2a241d");
      g.fillStyle = body;
      g.strokeStyle = pending ? "rgba(255,228,150,0.86)" : "rgba(255,224,160,0.48)";
      g.lineWidth = pending ? 2.4 : 1.8;
      g.beginPath();
      g.moveTo(-30, 0);
      g.lineTo(-25, -24);
      g.lineTo(-17, -36);
      g.lineTo(18, -36);
      g.lineTo(26, -23);
      g.lineTo(31, 0);
      g.lineTo(17, 6);
      g.lineTo(-17, 6);
      g.closePath();
      g.fill();
      g.stroke();
      // 棺身金边 / 铭文
      g.fillStyle = used ? "rgba(130,124,112,0.4)" : "rgba(242,198,112,0.56)";
      g.fillRect(-23, -14, 46, 2.8);
      g.strokeStyle = "rgba(255,224,160,0.42)";
      g.lineWidth = 1.2;
      for (var m = 0; m < 6; m += 1) {
        g.beginPath();
        g.moveTo(-19 + m * 7, -8);
        g.lineTo(-16 + m * 7, -3);
        g.stroke();
      }
      // 棺盖（预警 / 复活读条时震动、微微上浮）
      var lidOffsetY = pending ? Math.sin(time * 32) * 1.4 - 3 - Math.sin(clamp(1 - pending.timer / Math.max(0.001, def.delay || 1), 0, 1) * Math.PI) * 4 : (used ? 2 : 0);
      var lidRot = pending ? Math.sin(time * 26) * 0.018 : 0;
      g.save();
      g.translate(0, lidOffsetY);
      g.rotate(lidRot);
      var lidGrad = g.createLinearGradient(-28, -44, 28, -18);
      lidGrad.addColorStop(0, used ? "#8b8578" : "#d6c195");
      lidGrad.addColorStop(0.5, used ? "#5a564d" : "#9f8863");
      lidGrad.addColorStop(1, "#4a3c2a");
      g.fillStyle = lidGrad;
      g.strokeStyle = pending ? "rgba(255,234,164,0.9)" : "rgba(255,230,176,0.55)";
      g.lineWidth = pending ? 2.2 : 1.6;
      g.beginPath();
      g.moveTo(-28, -26);
      g.lineTo(-16, -44);
      g.lineTo(18, -44);
      g.lineTo(29, -26);
      g.lineTo(16, -21);
      g.lineTo(-16, -21);
      g.closePath();
      g.fill();
      g.stroke();
      // 棺盖日轮纹
      g.save();
      g.translate(0, -33);
      g.scale(1, 0.72);
      sunDisc(g, 0, 0, 8, "rgba(255,224,150,0.62)", 12, 0.64);
      g.restore();
      // 青铜面具（法老式）
      var mask = g.createLinearGradient(-12, -40, 12, -24);
      mask.addColorStop(0, "#f4d998");
      mask.addColorStop(0.45, "#c99b52");
      mask.addColorStop(1, "#755027");
      g.fillStyle = mask;
      g.strokeStyle = "rgba(50,32,12,0.9)";
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(0, -41);
      g.lineTo(11, -36);
      g.lineTo(10, -27);
      g.lineTo(0, -22);
      g.lineTo(-10, -27);
      g.lineTo(-11, -36);
      g.closePath();
      g.fill();
      g.stroke();
      // 面具眼线 / 鼻梁
      g.fillStyle = "rgba(22,32,34,0.92)";
      g.beginPath();
      g.ellipse(-4.6, -34, 2.6, 1.4, -0.2, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.ellipse(4.6, -34, 2.6, 1.4, 0.2, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(72,44,16,0.82)";
      g.lineWidth = 1.3;
      g.beginPath();
      g.moveTo(0, -36);
      g.lineTo(0, -28);
      g.moveTo(-4, -26);
      g.lineTo(4, -26);
      g.stroke();
      // 面具两侧条纹头巾
      g.strokeStyle = "rgba(68,44,18,0.62)";
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(-10, -38);
      g.lineTo(-7, -27);
      g.moveTo(10, -38);
      g.lineTo(7, -27);
      g.stroke();
      // 复活读条发光
      if (pending) {
        g.save();
        g.shadowColor = "rgba(255,210,120,0.95)";
        g.shadowBlur = 14;
        g.fillStyle = "rgba(255,236,170,0.9)";
        g.beginPath();
        g.arc(0, -32, 3.6 + Math.sin(time * 8) * 0.9, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      g.restore();
    });
  }

  // 流沙坑：黄沙旋涡 + 砂岩边缘；预警加速，激活深坑，破坏实心裂沙。
  function drawQuicksandM25(ctx, trap, def, state, time, env, p, game) {
    var radius = def.radius || 90;
    var broken = state === "broken";
    var warning = state === "warning";
    var active = state === "active";
    groundGlow(ctx, trap.x, trap.y, radius * 1.05, [164, 121, 71], broken ? 0.04 : 0.22);
    ctx.save();
    ctx.translate(trap.x, trap.y);
    // 砂岩外沿
    var rim = ctx.createLinearGradient(-radius, -radius * 0.5, radius, radius * 0.5);
    rim.addColorStop(0, broken ? "#b49a6e" : "#d4b27b");
    rim.addColorStop(0.45, "#9a794d");
    rim.addColorStop(1, "#4b3720");
    ctx.fillStyle = rim;
    ctx.strokeStyle = "rgba(38,25,12,0.86)";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (var i = 0; i < 20; i += 1) {
      var a = i * Math.PI / 10;
      var rr = radius * (0.9 + hash(i, 3, 3503) * 0.08);
      var px = Math.cos(a) * rr, py = Math.sin(a) * rr * 0.64;
      if (i === 0) { ctx.moveTo(px, py); } else { ctx.lineTo(px, py); }
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 内圈沙面
    var sand = ctx.createRadialGradient(-radius * 0.12, -radius * 0.08, 2, 0, 0, radius * 0.88);
    if (broken) {
      sand.addColorStop(0, "rgba(196,160,102,0.9)");
      sand.addColorStop(0.62, "rgba(160,124,74,0.86)");
      sand.addColorStop(1, "rgba(100,74,42,0.7)");
    } else {
      sand.addColorStop(0, active ? "rgba(48,30,14,0.96)" : (warning ? "rgba(72,46,22,0.92)" : "rgba(100,68,34,0.86)"));
      sand.addColorStop(0.32, "rgba(128,92,50,0.88)");
      sand.addColorStop(0.68, "rgba(184,146,88,0.84)");
      sand.addColorStop(1, "rgba(206,170,110,0.7)");
    }
    ctx.fillStyle = sand;
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 0.86, radius * 0.54, 0, 0, Math.PI * 2);
    ctx.fill();
    if (broken) {
      // 实心裂沙：干裂 + 无旋涡
      ctx.strokeStyle = "rgba(64,42,20,0.72)";
      ctx.lineWidth = 2;
      for (var c = 0; c < 9; c += 1) {
        var ca = c * 0.72 + 0.3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ca) * radius * 0.2, Math.sin(ca) * radius * 0.13);
        ctx.lineTo(Math.cos(ca + 0.18) * radius * 0.54, Math.sin(ca + 0.18) * radius * 0.34);
        ctx.lineTo(Math.cos(ca + 0.1) * radius * 0.78, Math.sin(ca + 0.1) * radius * 0.5);
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(255,228,170,0.2)";
      ctx.beginPath();
      ctx.ellipse(-radius * 0.2, -radius * 0.14, radius * 0.3, radius * 0.08, -0.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      var spinSpeed = active ? 1.35 : (warning ? 1.0 : 0.58);
      // 旋转流沙纹
      for (var ring = 0; ring < 7; ring += 1) {
        var rr2 = radius * (0.12 + ring * 0.105);
        var spin = time * spinSpeed * (ring % 2 ? -0.72 : 0.86) + ring * 0.8;
        ctx.strokeStyle = ring % 2 ? "rgba(240,208,146,0.48)" : "rgba(78,54,30,0.5)";
        ctx.lineWidth = ring < 2 ? 2.4 : 1.8;
        ctx.beginPath();
        ctx.ellipse(0, 0, rr2, rr2 * 0.62, -0.12, spin, spin + Math.PI * 1.42);
        ctx.stroke();
        if (ring % 2 === 0) {
          ctx.strokeStyle = "rgba(255,232,178,0.28)";
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.ellipse(0, 0, rr2 * 0.94, rr2 * 0.58, -0.12, spin + 0.2, spin + Math.PI * 1.05);
          ctx.stroke();
        }
      }
      // 被吸入的石子 / 碎骨
      for (var pebble = 0; pebble < 9; pebble += 1) {
        var pa = time * spinSpeed * (0.38 + pebble * 0.02) + pebble * 1.2;
        var dist = radius * (0.24 + (pebble % 4) * 0.14) * (0.82 + Math.sin(time + pebble) * 0.07);
        var ppx = Math.cos(pa) * dist;
        var ppy = Math.sin(pa) * dist * 0.64;
        ctx.save();
        ctx.translate(ppx, ppy);
        ctx.rotate(pa);
        ctx.fillStyle = pebble % 3 ? "rgba(224,192,132,0.72)" : "rgba(220,214,186,0.7)";
        ctx.strokeStyle = "rgba(60,40,20,0.55)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(0, 0, 3.6, 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      // 中心深坑
      if (active || warning) {
        var hole = ctx.createRadialGradient(0, 0, 1, 0, 0, radius * 0.26);
        hole.addColorStop(0, "rgba(8,5,3,0.92)");
        hole.addColorStop(0.6, "rgba(40,24,10,0.55)");
        hole.addColorStop(1, "rgba(70,46,20,0)");
        ctx.fillStyle = hole;
        ctx.beginPath();
        ctx.ellipse(0, 0, radius * 0.28, radius * 0.17, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // 流沙尘
      for (var dust = 0; dust < 5; dust += 1) {
        var dp = (time * 0.7 + dust * 0.21) % 1;
        ctx.globalAlpha = (1 - dp) * 0.22;
        ctx.fillStyle = "#e0bd84";
        ctx.beginPath();
        ctx.arc(Math.cos(dust * 1.9 + time) * radius * 0.4, -radius * 0.18 - dp * 18, 5 + dp * 7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    stateRing(ctx, trap.x, trap.y, radius, broken ? "broken" : (warning ? "warning" : (active ? "active" : "idle")), [213, 178, 114], time, 0.8);
  }

  S.trapPainters.spikeTrap = drawSpikeTrapM25;
  S.trapPainters.gasBarrel = drawGasBarrelM25;
  S.trapPainters.thunderCloud = drawThunderCloudM25;
  S.trapPainters.whirlpool = drawWhirlpoolM25;
  S.trapPainters.windZone = drawWindZoneM25;
  S.trapPainters.icePatch = drawIcePatchM25;
  S.trapPainters.icicle = drawIcicleM25;
  S.trapPainters.heater = drawHeaterM25;
  S.trapPainters.poisonPool = drawPoisonPoolM25;
  S.trapPainters.acidDrip = drawAcidDripM25;
  S.trapPainters.gasVent = drawGasVentM25;
  S.trapPainters.explosiveBarrel = drawExplosiveBarrelM25;
  S.trapPainters.fallingTile = drawFallingTileM25;
  S.trapPainters.poisonArrowWall = drawPoisonArrowWallM25;
  S.trapPainters.stonePendulum = drawStonePendulumM25;
  S.trapPainters.rollingStone = drawRollingStoneM25;
  S.trapPainters.sacredBrazier = drawSacredBrazierM25;
  S.trapPainters.sacrificeAltar = drawSacrificeAltarM25;
  S.trapPainters.resurrectionAltar = drawResurrectionAltarM25;
  S.trapPainters.sarcophagus = drawSarcophagusM25;
  S.trapPainters.quicksand = drawQuicksandM25;
})();
