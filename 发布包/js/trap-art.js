// 《钢铁征途》2D 无尽重装 · 27 种场景机关精修绘制（2026-12-25）
//
// 规则、碰撞、冷却、伤害全部留在 rework-traps.js；本文件只接管 Game.prototype.drawTraps。
// 首版机关多为「圆 + 矩形 + 描边」的状态图标，和 2.5D 墙体 / 坦克 / 新基地不在一个精度层级。
// 本版按三类重画：
//   · 地面陷阱：先画地面材质 / 投影 / 范围环，再画厚度与高光；
//   · 立式机关：接地阴影留在地面，主体走 View.billboard，避免 2.5D 下被压扁；
//   · 四态：待机、预警、激活、破坏的配色 / 光效 / 形变均可读，不改变任何触发判定。
(function () {
  "use strict";

  var TankGame = window.TankGame = window.TankGame || {};
  var S = TankGame.SceneArt;
  if (!S || !S.utils) { return; }
  var U = S.utils;
  var hash = U.hash, rng = U.rng, clamp = U.clamp, rgba = U.rgba, mix = U.mix;
  var roundedRectPath = U.roundedRectPath, drawBolt = U.drawBolt, drawBiohazardMark = U.drawBiohazardMark;

  var WHITE = [255, 247, 222];
  var AMBER = [255, 207, 108];
  var CYAN = [104, 230, 244];
  var GREEN = [170, 244, 109];
  var RED = [255, 112, 96];
  var ICE = [181, 231, 251];

  function paletteFor(def) {
    return (S.palettes && S.palettes[def.environmentId]) || (S.palettes && S.palettes.futureTech) || {
      dark: [15, 28, 33], mid: [43, 62, 67], light: [91, 114, 113],
      seam: [5, 10, 12], hi: [160, 200, 201], accent: [92, 236, 255], accent2: [255, 126, 150],
      metal: [82, 102, 102], warm: [186, 151, 88], glow: [92, 236, 255]
    };
  }

  function visualState(trap, disabled) {
    if (disabled || trap.broken) { return "broken"; }
    var state = trap.phase || trap.state || "idle";
    if (state === "warning" || state === "armed" || state === "charging") { return "warning"; }
    if (state === "active" || state === "rolling" || state === "collapsed" || state === "triggered") { return "active"; }
    return "idle";
  }

  function groundShadow(ctx, x, y, rx, ry, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha === undefined ? 0.38 : alpha;
    ctx.fillStyle = "#020606";
    ctx.beginPath();
    ctx.ellipse(x + rx * 0.1, y + ry * 0.28, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function groundGlow(ctx, x, y, radius, color, alpha) {
    if (!(radius > 0) || alpha <= 0) { return; }
    ctx.save();
    var gradient = ctx.createRadialGradient(x, y, 1, x, y, radius);
    gradient.addColorStop(0, rgba(color, alpha));
    gradient.addColorStop(0.52, rgba(color, alpha * 0.42));
    gradient.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = gradient;
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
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
    ctx.beginPath(); ctx.ellipse(x, y + 3, radius, radius, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    if (state === "active") {
      ctx.globalAlpha = 0.34 * scale;
      ctx.beginPath(); ctx.ellipse(x, y + 3, radius * 0.78, radius * 0.78, 0, 0, Math.PI * 2); ctx.stroke();
    }
    if (state === "warning") {
      // 预警倒计时刻度：四向短线向内收
      var pulse = 0.6 + Math.sin(time * 8) * 0.24;
      ctx.globalAlpha = pulse * scale;
      ctx.lineWidth = 2;
      for (var tick = 0; tick < 8; tick += 1) {
        var angle = tick * Math.PI / 4;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(angle) * radius * 0.82, y + 3 + Math.sin(angle) * radius * 0.82);
        ctx.lineTo(x + Math.cos(angle) * radius * 0.95, y + 3 + Math.sin(angle) * radius * 0.95);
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

  function electricArc(ctx, x1, y1, x2, y2, seed, color, width) {
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = width || 2; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath(); ctx.moveTo(x1, y1);
    var segments = 5;
    for (var i = 1; i < segments; i += 1) {
      var t = i / segments;
      var nx = -(y2 - y1); var ny = x2 - x1;
      var len = Math.hypot(nx, ny) || 1;
      var jitter = (hash(seed, i, 2901) - 0.5) * 16;
      ctx.lineTo(x1 + (x2 - x1) * t + nx / len * jitter, y1 + (y2 - y1) * t + ny / len * jitter);
    }
    ctx.lineTo(x2, y2); ctx.stroke();
    ctx.restore();
  }

  function hazardStrip(ctx, x, y, width, height, color, alpha, spacing) {
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, width, height); ctx.clip();
    ctx.fillStyle = rgba(color, alpha * 0.4); ctx.fillRect(x, y, width, height);
    ctx.strokeStyle = rgba(color, alpha); ctx.lineWidth = Math.max(2, height * 0.3);
    var step = spacing || 12;
    for (var sx = x - height; sx < x + width + height; sx += step) {
      ctx.beginPath(); ctx.moveTo(sx, y + height); ctx.lineTo(sx + height, y); ctx.stroke();
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- 未来科技

  function drawElectromagneticField(ctx, trap, def, state, time, env, p, game) {
    var active = state === "active";
    var warning = state === "warning";
    var radius = def.radius || 110;
    groundGlow(ctx, trap.x, trap.y, radius, active ? CYAN : (warning ? AMBER : [80, 126, 144]), active ? 0.20 : (warning ? 0.10 : 0.06));
    stateRing(ctx, trap.x, trap.y, radius, state, CYAN, time);
    ctx.save();
    ctx.strokeStyle = active ? rgba(CYAN, 0.8) : (warning ? rgba(AMBER, 0.66) : "rgba(130,189,204,0.38)");
    ctx.lineWidth = active ? 3 : 2;
    ctx.beginPath(); ctx.ellipse(trap.x, trap.y, radius * 0.68, radius * 0.68, 0, 0, Math.PI * 2); ctx.stroke();
    // 六向场节点
    for (var node = 0; node < 6; node += 1) {
      var angle = node * Math.PI / 3 + (active ? time * 0.6 : 0);
      var nx = trap.x + Math.cos(angle) * radius * 0.68;
      var ny = trap.y + Math.sin(angle) * radius * 0.68;
      ctx.fillStyle = active ? "#d9fbff" : (warning ? "#ffe6ad" : "rgba(145,203,217,0.56)");
      ctx.beginPath(); ctx.arc(nx, ny, active ? 3.6 : 2.6, 0, Math.PI * 2); ctx.fill();
    }
    if (active) {
      // 内圈电弧：随机跳向三个方向，画在贴地层里
      for (var arc = 0; arc < 4; arc += 1) {
        var a = time * 1.4 + arc * Math.PI / 2;
        electricArc(ctx, trap.x, trap.y, trap.x + Math.cos(a) * radius * 0.82, trap.y + Math.sin(a) * radius * 0.82, Math.floor(time * 18) + arc * 7, "rgba(212,251,255,0.84)", 2);
      }
      ctx.strokeStyle = "rgba(225,253,255,0.55)"; ctx.lineWidth = 2;
      for (var ring = 0; ring < 2; ring += 1) {
        ctx.beginPath(); ctx.arc(trap.x, trap.y, radius * (0.32 + ring * 0.2), time * 2 + ring * 2.2, time * 2 + ring * 2.2 + 1.25); ctx.stroke();
      }
    } else if (warning) {
      ctx.strokeStyle = "rgba(255,213,127,0.5)"; ctx.lineWidth = 2;
      ctx.setLineDash([5, 6]); ctx.lineDashOffset = time * 20;
      ctx.beginPath(); ctx.arc(trap.x, trap.y, radius * 0.45, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.restore();
    // 中心发射器：低矮 2.5D 地钉
    billboardAt(ctx, trap.x, trap.y, function (g) {
      g.fillStyle = "rgba(2,8,11,0.82)"; g.beginPath(); g.ellipse(0, 2, 15, 6, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = p.dark; g.strokeStyle = rgba(active ? CYAN : (warning ? AMBER : p.hi), 0.62); g.lineWidth = 1.6;
      roundedRectPath(g, -11, -8, 22, 10, 3); g.fill(); g.stroke();
      g.fillStyle = active ? "#d8fbff" : (warning ? "#ffdf99" : "#4c7f8d");
      g.beginPath(); g.arc(0, -8, 4 + (active ? Math.sin(time * 8) * 0.8 : 0), 0, Math.PI * 2); g.fill();
    });
  }

  function drawEnergyPillar(g, alive, color, time, p) {
    if (!alive) {
      g.fillStyle = "#262d2e"; g.strokeStyle = "#626d6c"; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(-11, 0); g.lineTo(-8, -18); g.lineTo(-2, -25); g.lineTo(5, -15); g.lineTo(10, -5); g.lineTo(12, 2); g.lineTo(-4, 4); g.closePath(); g.fill(); g.stroke();
      return;
    }
    // 基座
    g.fillStyle = "rgba(3,9,11,0.8)"; g.beginPath(); g.moveTo(-17, 2); g.lineTo(-12, -5); g.lineTo(12, -5); g.lineTo(17, 2); g.lineTo(6, 5); g.lineTo(-7, 5); g.closePath(); g.fill();
    g.fillStyle = p.dark; g.strokeStyle = rgba(color, 0.52); g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(-13, -1); g.lineTo(-10, -8); g.lineTo(10, -8); g.lineTo(13, -1); g.lineTo(5, 2); g.lineTo(-5, 2); g.closePath(); g.fill(); g.stroke();
    // 立柱
    var grad = g.createLinearGradient(-8, 0, 9, 0);
    grad.addColorStop(0, rgba(mix(p.mid, p.hi, 0.38), 1)); grad.addColorStop(0.55, rgba(p.mid, 1)); grad.addColorStop(1, rgba(p.dark, 1));
    g.fillStyle = grad; g.strokeStyle = rgba(p.hi, 0.46); g.lineWidth = 1.4;
    g.fillRect(-7, -49, 14, 42); g.strokeRect(-7, -49, 14, 42);
    for (var coil = 0; coil < 4; coil += 1) {
      g.strokeStyle = rgba(color, 0.56 + coil * 0.06); g.lineWidth = 1.8;
      g.beginPath(); g.ellipse(0, -16 - coil * 8, 9.5, 3, 0, 0, Math.PI * 2); g.stroke();
    }
    g.fillStyle = rgba(color, 0.82); g.shadowColor = rgba(color, 1); g.shadowBlur = 8;
    g.beginPath(); g.arc(0, -53, 4.2 + Math.sin(time * 5) * 0.7, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
  }

  function drawElectromagneticBarrier(ctx, trap, def, state, time, env, p, game) {
    var pillars = trap.parts || [];
    var alive = pillars.length >= 2 && pillars[0].alive && pillars[1].alive && !trap.broken && !(trap.disabledTimer > 0);
    if (pillars.length >= 2) {
      var a = pillars[0], b = pillars[1];
      groundGlow(ctx, (a.x + b.x) / 2, (a.y + b.y) / 2, 74, CYAN, alive ? 0.10 : 0.03);
      ctx.save();
      ctx.strokeStyle = alive ? "rgba(143,240,255,0.58)" : "rgba(107,123,125,0.28)";
      ctx.lineWidth = 1.6; ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]);
      ctx.restore();
      if (alive) {
        // 连接两柱的能量弧（主弧 + 随机抖动副弧）
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        for (var layer = 0; layer < 2; layer += 1) {
          ctx.strokeStyle = layer === 0 ? "rgba(92,236,255,0.44)" : "rgba(228,253,255,0.9)";
          ctx.lineWidth = layer === 0 ? 7 : 2.2; ctx.lineCap = "round";
          ctx.beginPath(); ctx.moveTo(a.x, a.y - 30);
          for (var seg = 1; seg < 8; seg += 1) {
            var t = seg / 8;
            ctx.lineTo(a.x + (b.x - a.x) * t + (hash(seg, Math.floor(time * 14), 3001 + layer) - 0.5) * 10, a.y + (b.y - a.y) * t - 30 + (hash(seg, Math.floor(time * 14), 3011 + layer) - 0.5) * 10);
          }
          ctx.lineTo(b.x, b.y - 30); ctx.stroke();
        }
        ctx.restore();
      }
      pillars.forEach(function (pillar) {
        billboardAt(ctx, pillar.x, pillar.y, function (g) { drawEnergyPillar(g, pillar.alive, CYAN, time, p); });
      });
    }
    stateRing(ctx, trap.x, trap.y, 52, alive ? "active" : "broken", CYAN, time, 0.6);
  }

  function drawHighVoltageCapacitor(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var color = broken ? [120, 112, 102] : (state === "warning" ? AMBER : (state === "active" ? CYAN : [116, 198, 214]));
    groundShadow(ctx, trap.x, trap.y, 40, 16, 0.44);
    groundGlow(ctx, trap.x, trap.y, state === "active" ? 78 : 48, color, broken ? 0.02 : (state === "active" ? 0.24 : (state === "warning" ? 0.12 : 0.05)));
    stateRing(ctx, trap.x, trap.y, 35, state, color, time);
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        // 焦黑底座 + 歪倒的线圈残段 + 烟
        g.save(); g.rotate(-0.08);
        g.fillStyle = "#242727"; g.strokeStyle = "#595450"; g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(-28, 2); g.lineTo(-22, -14); g.lineTo(-10, -18); g.lineTo(17, -17); g.lineTo(28, -7); g.lineTo(23, 4); g.lineTo(-10, 7); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = "#3e3d36"; g.fillRect(-15, -34, 10, 18); g.strokeRect(-15, -34, 10, 18);
        g.fillStyle = "#4b4136"; g.beginPath(); g.ellipse(7, -14, 13, 7, 0.4, 0, Math.PI * 2); g.fill(); g.stroke();
        g.strokeStyle = "#8a6b43"; g.lineWidth = 1.8;
        for (var c = 0; c < 3; c += 1) { g.beginPath(); g.ellipse(-10, -29 + c * 5, 7, 2.4, 0.3, 0, Math.PI * 2); g.stroke(); }
        g.fillStyle = "rgba(13,12,11,0.52)"; g.beginPath(); g.ellipse(11, -5, 16, 5, 0, 0, Math.PI * 2); g.fill();
        for (var smoke = 0; smoke < 3; smoke += 1) {
          var ph = (time * 0.3 + smoke * 0.28) % 1;
          g.globalAlpha = (1 - ph) * 0.28; g.fillStyle = "#6e6a62";
          g.beginPath(); g.arc(-8 + Math.sin(time + smoke) * 5, -38 - ph * 34, 5 + ph * 8, 0, Math.PI * 2); g.fill();
        }
        g.restore(); return;
      }
      // 金属基座（梯形 + 侧面）
      var base = g.createLinearGradient(-30, -16, 30, 8);
      base.addColorStop(0, rgba(mix(p.mid, p.light, 0.44), 1)); base.addColorStop(0.5, rgba(p.mid, 1)); base.addColorStop(1, rgba(p.dark, 1));
      g.fillStyle = base; g.strokeStyle = rgba(p.hi, 0.46); g.lineWidth = 1.8;
      g.beginPath(); g.moveTo(-30, 1); g.lineTo(-23, -14); g.lineTo(-15, -20); g.lineTo(16, -20); g.lineTo(25, -13); g.lineTo(31, 1); g.lineTo(17, 8); g.lineTo(-17, 7); g.closePath(); g.fill(); g.stroke();
      // 基座上的警示条 / 散热槽
      hazardStrip(g, -21, -7, 34, 8, AMBER, 0.46, 9);
      g.fillStyle = "rgba(3,10,13,0.7)"; g.fillRect(17, -10, 9, 10);
      for (var vent = 0; vent < 3; vent += 1) { g.fillStyle = rgba(color, 0.42); g.fillRect(19, -8 + vent * 3, 5, 1.4); }
      drawBolt(g, -19, -13, 2.2, "rgba(2,8,11,0.82)", "rgba(204,234,231,0.44)");
      drawBolt(g, 20, -13, 2.2, "rgba(2,8,11,0.82)", "rgba(204,234,231,0.44)");
      drawBolt(g, -19, 1, 2.2, "rgba(2,8,11,0.82)", "rgba(204,234,231,0.34)");
      // 两侧陶瓷绝缘柱
      [-20, 20].forEach(function (side) {
        g.fillStyle = "#3d4e50"; g.strokeStyle = rgba(p.hi, 0.32); g.lineWidth = 1.2;
        roundedRectPath(g, side - 4, -39, 8, 24, 2); g.fill(); g.stroke();
        for (var rib = 0; rib < 4; rib += 1) { g.fillStyle = "rgba(166,204,198,0.3)"; g.fillRect(side - 5, -36 + rib * 5, 10, 1.4); }
      });
      // 主线圈
      var coil = g.createLinearGradient(-15, 0, 16, 0);
      coil.addColorStop(0, "#799597"); coil.addColorStop(0.38, "#4a6165"); coil.addColorStop(1, "#17282d");
      g.fillStyle = coil; g.strokeStyle = "rgba(182,220,217,0.4)"; g.lineWidth = 1.3;
      roundedRectPath(g, -15, -51, 30, 34, 5); g.fill(); g.stroke();
      // 铜线圈叠层
      for (var ring = 0; ring < 6; ring += 1) {
        var ry = -17 - ring * 5.5;
        var ringGrad = g.createLinearGradient(-15, ry, 15, ry);
        ringGrad.addColorStop(0, "rgba(227,174,95,0.92)"); ringGrad.addColorStop(0.4, "rgba(147,104,55,0.95)"); ringGrad.addColorStop(1, "rgba(63,45,28,0.95)");
        g.strokeStyle = ringGrad; g.lineWidth = 2.8;
        g.beginPath(); g.ellipse(0, ry, 15, 3.6, 0, 0, Math.PI * 2); g.stroke();
        if (state === "active" || state === "warning") {
          g.strokeStyle = rgba(color, state === "active" ? 0.55 : 0.34); g.lineWidth = 1.1;
          g.beginPath(); g.ellipse(0, ry - 0.8, 14, 3.2, 0, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
        }
      }
      // 顶部电极环
      g.fillStyle = "#263a3e"; g.strokeStyle = rgba(color, 0.72); g.lineWidth = 2;
      g.beginPath(); g.ellipse(0, -53, 17, 6, 0, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = rgba(color, 0.9); g.shadowColor = rgba(color, 1); g.shadowBlur = state === "active" ? 16 : 6;
      g.beginPath(); g.ellipse(0, -55, 7.4 + Math.sin(time * 6) * 0.8, 3.4, 0, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
      // 警示灯
      g.fillStyle = state === "warning" ? "rgba(255,209,102,0.95)" : rgba(color, 0.76);
      g.beginPath(); g.arc(0, -24, 2.4, 0, Math.PI * 2); g.fill();
      // 电弧
      if (state === "warning" || state === "active") {
        var arcs = state === "active" ? 5 : 2;
        for (var a = 0; a < arcs; a += 1) {
          var side = a % 2 ? 1 : -1;
          electricArc(g, side * 4, -54, side * (20 + a * 2), -40 + (a % 3) * 8, Math.floor(time * 18) + a * 9, state === "active" ? "rgba(218,253,255,0.9)" : "rgba(255,223,142,0.78)", state === "active" ? 2 : 1.4);
        }
        if (state === "active") {
          g.strokeStyle = "rgba(214,252,255,0.76)"; g.lineWidth = 2.2;
          g.beginPath(); g.ellipse(0, -55, 23 + Math.sin(time * 5) * 2, 8, 0, 0, Math.PI * 2); g.stroke();
        }
      }
      // 侧电缆
      g.strokeStyle = "rgba(5,14,17,0.9)"; g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(15, -20); g.bezierCurveTo(29, -21, 27, -8, 29, -2); g.moveTo(-15, -20); g.bezierCurveTo(-27, -19, -25, -8, -27, -1); g.stroke();
    });
  }

  function drawProximityMine(ctx, trap, def, state, time, env, p, game) {
    var warning = state === "warning";
    var color = warning ? RED : AMBER;
    groundGlow(ctx, trap.x, trap.y, warning ? def.explosionRadius : def.triggerRadius * 0.7, color, warning ? 0.12 : 0.04);
    if (warning) {
      stateRing(ctx, trap.x, trap.y, def.explosionRadius, "warning", RED, time);
      stateRing(ctx, trap.x, trap.y, def.explosionRadius * (0.34 + ((time * 1.2) % 1) * 0.66), "active", RED, time, 0.5);
    }
    groundShadow(ctx, trap.x, trap.y, 21, 9, 0.46);
    // 地雷：多层同心金属壳
    ctx.save();
    ctx.translate(trap.x, trap.y);
    var outer = ctx.createLinearGradient(-18, -15, 18, 12);
    outer.addColorStop(0, "#6e7977"); outer.addColorStop(0.46, "#394747"); outer.addColorStop(1, "#101b1e");
    ctx.fillStyle = outer; ctx.strokeStyle = warning ? "rgba(255,138,116,0.9)" : "rgba(197,196,158,0.56)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, 19, 12, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#1d2b2e"; ctx.beginPath(); ctx.ellipse(0, -2, 12, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(146,170,162,0.45)"; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.ellipse(0, -2, 12, 7, 0, 0, Math.PI * 2); ctx.stroke();
    // 引信脚
    for (var prong = 0; prong < 5; prong += 1) {
      var a = prong * Math.PI * 2 / 5 + 0.3;
      var px = Math.cos(a) * 16; var py = Math.sin(a) * 9 - 1;
      ctx.fillStyle = "#7b8d88"; ctx.beginPath(); ctx.arc(px, py, 2.2, 0, Math.PI * 2); ctx.fill();
    }
    var blink = warning ? (Math.floor(time * 9) % 2 === 0) : (Math.sin(time * 3.1) > 0.2);
    ctx.fillStyle = warning && blink ? "#ffb4a2" : (blink ? "#ffd166" : "#8e5b2c");
    ctx.shadowColor = warning ? "#ff5b4f" : "#ffb347"; ctx.shadowBlur = warning && blink ? 16 : 6;
    ctx.beginPath(); ctx.ellipse(0, -3, 4.4, 2.8, 0, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(255,241,197,0.56)"; ctx.beginPath(); ctx.ellipse(-5, -8, 4, 1.4, -0.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawMagneticConveyor(ctx, trap, def, state, time, env, p, game) {
    var disabled = state === "broken";
    var zone = trap.zone || { x: trap.x - 60, y: trap.y - 30, width: 120, height: 60 };
    var cx = zone.x + zone.width / 2, cy = zone.y + zone.height / 2;
    var angle = trap.angle || 0;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    // 轨道底座
    var base = ctx.createLinearGradient(0, -zone.height / 2, 0, zone.height / 2);
    base.addColorStop(0, disabled ? "#3a4040" : "#3e6169"); base.addColorStop(0.5, disabled ? "#262b2b" : "#223e45"); base.addColorStop(1, disabled ? "#161a1a" : "#10252b");
    roundedRectPath(ctx, -zone.width / 2, -zone.height / 2, zone.width, zone.height, 9); ctx.fillStyle = base; ctx.fill();
    ctx.strokeStyle = disabled ? "rgba(126,126,126,0.48)" : "rgba(123,226,238,0.58)"; ctx.lineWidth = 2; ctx.stroke();
    // 两端滚轴
    for (var end = -1; end <= 1; end += 2) {
      var rx = end * (zone.width / 2 - 7);
      var roller = ctx.createLinearGradient(0, -zone.height / 2 + 5, 0, zone.height / 2 - 5);
      roller.addColorStop(0, "#91a6a4"); roller.addColorStop(0.5, "#41585c"); roller.addColorStop(1, "#182a2e");
      ctx.fillStyle = roller; roundedRectPath(ctx, rx - 5, -zone.height / 2 + 5, 10, zone.height - 10, 4); ctx.fill();
      ctx.strokeStyle = "rgba(7,17,20,0.8)"; ctx.lineWidth = 1; ctx.stroke();
    }
    // 履带板与流动磁纹
    var inset = 13;
    ctx.save(); roundedRectPath(ctx, -zone.width / 2 + inset, -zone.height / 2 + 5, zone.width - inset * 2, zone.height - 10, 4); ctx.clip();
    var flow = disabled ? 0 : (time * 42) % 22;
    for (var x = -zone.width / 2 + inset - 24; x < zone.width / 2; x += 22) {
      var px = x + flow;
      ctx.fillStyle = "rgba(7,22,27,0.56)"; ctx.fillRect(px, -zone.height / 2 + 5, 3, zone.height - 10);
      ctx.fillStyle = disabled ? "rgba(130,130,130,0.16)" : "rgba(130,230,240,0.24)";
      ctx.beginPath(); ctx.moveTo(px + 7, -10); ctx.lineTo(px + 15, 0); ctx.lineTo(px + 7, 10); ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 2.2; ctx.stroke();
    }
    ctx.restore();
    // 发光边条
    if (!disabled) {
      ctx.fillStyle = "rgba(112,231,244,0.32)"; ctx.fillRect(-zone.width / 2 + 10, -zone.height / 2 + 2, zone.width - 20, 2);
      ctx.fillRect(-zone.width / 2 + 10, zone.height / 2 - 4, zone.width - 20, 2);
    }
    ctx.restore();
    // 控制箱
    var control = trap.parts && trap.parts[0];
    if (control) {
      billboardAt(ctx, control.x, control.y, function (g) {
        g.fillStyle = "rgba(3,10,13,0.8)"; g.beginPath(); g.ellipse(0, 3, 17, 6, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = control.alive && !disabled ? "#2a4b53" : "#303737"; g.strokeStyle = control.alive && !disabled ? "rgba(116,224,237,0.64)" : "#666"; g.lineWidth = 1.5;
        roundedRectPath(g, -13, -19, 26, 21, 4); g.fill(); g.stroke();
        g.fillStyle = "rgba(4,13,17,0.8)"; g.fillRect(-8, -15, 16, 7);
        g.fillStyle = control.alive && !disabled ? "rgba(115,232,244,0.82)" : "rgba(130,130,130,0.5)"; g.fillRect(-6, -13, 12, 1.6); g.fillRect(-6, -10, 8, 1.4);
        g.fillStyle = disabled ? "#777" : (Math.sin(time * 4) > 0 ? "#ffd166" : "#8e6d2f"); g.beginPath(); g.arc(8, -2, 2, 0, Math.PI * 2); g.fill();
      });
    }
  }

  function drawDroneStation(ctx, trap, def, state, time, env, p, game) {
    var disabled = state === "broken";
    var color = disabled ? [120, 120, 120] : (env === "futureTech" ? CYAN : p.accent);
    groundGlow(ctx, trap.x, trap.y, def.hitRadius * 2.2, color, disabled ? 0.02 : 0.12);
    stateRing(ctx, trap.x, trap.y, def.hitRadius + 9, disabled ? "broken" : "active", color, time, 0.62);
    groundShadow(ctx, trap.x, trap.y, 39, 16, 0.42);
    billboardAt(ctx, trap.x, trap.y, function (g) {
      // 起降平台
      g.fillStyle = "rgba(3,10,13,0.9)"; g.beginPath(); g.ellipse(0, 2, 35, 12, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = disabled ? "#323b3c" : "#23434a"; g.strokeStyle = rgba(color, disabled ? 0.3 : 0.62); g.lineWidth = 1.6;
      g.beginPath(); g.ellipse(0, 0, 31, 10, 0, 0, Math.PI * 2); g.fill(); g.stroke();
      g.beginPath(); g.ellipse(0, 0, 21, 6.5, 0, 0, Math.PI * 2); g.strokeStyle = rgba(color, disabled ? 0.22 : 0.36); g.lineWidth = 1.2; g.stroke();
      // 中心充电塔
      var tower = g.createLinearGradient(-10, 0, 12, 0);
      tower.addColorStop(0, disabled ? "#4b5352" : "#567a7e"); tower.addColorStop(0.55, disabled ? "#313838" : "#2a4a51"); tower.addColorStop(1, "#14272d");
      g.fillStyle = tower; g.strokeStyle = rgba(color, disabled ? 0.3 : 0.55); g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(-13, -2); g.lineTo(-9, -37); g.lineTo(-4, -45); g.lineTo(5, -45); g.lineTo(10, -37); g.lineTo(14, -2); g.closePath(); g.fill(); g.stroke();
      // 侧充电臂
      [-1, 1].forEach(function (side) {
        g.strokeStyle = disabled ? "#555" : "#6e9294"; g.lineWidth = 3;
        g.beginPath(); g.moveTo(side * 8, -27); g.lineTo(side * 22, -33); g.lineTo(side * 26, -27); g.stroke();
        g.fillStyle = disabled ? "#666" : rgba(color, 0.82); g.shadowColor = rgba(color, 1); g.shadowBlur = disabled ? 0 : 8;
        g.beginPath(); g.arc(side * 26, -26, 3.4, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
      });
      // 顶部旋翼与机库罩
      g.fillStyle = "#2c4448"; g.strokeStyle = rgba(color, disabled ? 0.28 : 0.54); g.lineWidth = 1.4;
      g.beginPath(); g.ellipse(0, -46, 26, 8, 0, 0, Math.PI * 2); g.fill(); g.stroke();
      g.strokeStyle = disabled ? "#5b5b5b" : "rgba(179,233,236,0.62)"; g.lineWidth = 2;
      g.beginPath(); g.moveTo(-30, -49); g.lineTo(30, -49); g.stroke();
      // 停靠的无人机剪影
      g.fillStyle = "#192a2d"; g.beginPath(); g.ellipse(0, -25, 8, 4.4, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = disabled ? "#555" : "#8ac6c9"; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(-8, -25); g.lineTo(-17, -29); g.moveTo(8, -25); g.lineTo(17, -29); g.stroke();
      g.fillStyle = disabled ? "#777" : rgba(color, 0.88); g.shadowColor = rgba(color, 1); g.shadowBlur = disabled ? 0 : 9;
      g.beginPath(); g.arc(0, -26, 2.7 + Math.sin(time * 4.6) * 0.6, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
      // 小天线与电缆
      g.strokeStyle = disabled ? "#555" : "#91b6b8"; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(5, -44); g.lineTo(7, -59); g.stroke();
      g.fillStyle = disabled ? "#666" : rgba(color, 0.9); g.beginPath(); g.arc(7, -60, 2.1, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(4,12,15,0.9)"; g.lineWidth = 2;
      g.beginPath(); g.moveTo(-11, -5); g.bezierCurveTo(-27, -2, -20, 4, -33, 4); g.stroke();
      // 旧化
      for (var s = 0; s < 5; s += 1) {
        g.fillStyle = "rgba(4,14,18," + (0.12 + s * 0.02).toFixed(3) + ")";
        g.fillRect(-8 + s * 4, -36 + s * 5, 1.4, 6 + s * 2);
      }
    });
  }

  // ---------------------------------------------------------------- 古老遗迹

  function drawFallingTile(ctx, trap, def, state, time, env, p, game) {
    var size = (def.radius || 30) * 1.8;
    var collapsed = state === "active" || trap.state === "collapsed";
    var warning = state === "warning";
    groundShadow(ctx, trap.x, trap.y, size * 0.56, size * 0.2, 0.35);
    if (warning) stateRing(ctx, trap.x, trap.y, size * 0.68, "warning", AMBER, time);
    ctx.save();
    var jitterX = warning ? Math.sin(time * 43) * 1.3 : 0;
    var jitterY = warning ? Math.cos(time * 37) * 0.8 : 0;
    ctx.translate(trap.x + jitterX, trap.y + jitterY);
    if (collapsed) {
      // 塌陷坑：不规则黑口 + 崩边石屑
      ctx.fillStyle = "rgba(10,7,4,0.9)";
      ctx.beginPath();
      for (var i = 0; i < 12; i += 1) {
        var a = i * Math.PI / 6;
        var r = size * (0.45 + hash(i, trap.column || 0, 3501) * 0.1);
        var x = Math.cos(a) * r, y = Math.sin(a) * r * 0.62;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "rgba(120,92,57,0.56)"; ctx.lineWidth = 2.2; ctx.stroke();
      for (var chip = 0; chip < 7; chip += 1) {
        var ca = chip * 0.9 + 0.3;
        var cx = Math.cos(ca) * size * 0.56;
        var cy = Math.sin(ca) * size * 0.34;
        ctx.fillStyle = "rgba(124,99,64,0.72)";
        ctx.beginPath(); ctx.ellipse(cx, cy, 5 + chip % 3, 2.8, ca, 0, Math.PI * 2); ctx.fill();
      }
      // 塌陷后缓缓飘出的尘
      for (var dust = 0; dust < 4; dust += 1) {
        var ph = (time * 0.36 + dust * 0.25) % 1;
        ctx.globalAlpha = (1 - ph) * 0.2; ctx.fillStyle = "#c7a16d";
        ctx.beginPath(); ctx.arc(Math.sin(dust * 2 + time) * 13, -ph * 28, 6 + ph * 8, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore(); return;
    }
    // 活动石板：砂岩 + 边角缺口 + 裂纹
    var slab = [[-size * 0.47, -size * 0.24], [-size * 0.34, -size * 0.38], [size * 0.36, -size * 0.36], [size * 0.48, -size * 0.2], [size * 0.45, size * 0.22], [size * 0.28, size * 0.33], [-size * 0.3, size * 0.31], [-size * 0.46, size * 0.18]];
    var grad = ctx.createLinearGradient(-size * 0.4, -size * 0.4, size * 0.4, size * 0.4);
    grad.addColorStop(0, warning ? "#d4b273" : "#b49767"); grad.addColorStop(0.55, "#876d47"); grad.addColorStop(1, "#4f3c27");
    ctx.fillStyle = grad; ctx.strokeStyle = warning ? "rgba(255,214,126,0.88)" : "rgba(42,31,19,0.82)"; ctx.lineWidth = warning ? 2.6 : 2;
    ctx.beginPath(); ctx.moveTo(slab[0][0], slab[0][1]); slab.slice(1).forEach(function (pt) { ctx.lineTo(pt[0], pt[1]); }); ctx.closePath(); ctx.fill(); ctx.stroke();
    // 受光边 / 内嵌刻纹
    ctx.strokeStyle = "rgba(246,216,155,0.36)"; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-size * 0.36, -size * 0.28); ctx.lineTo(size * 0.32, -size * 0.27); ctx.stroke();
    ctx.strokeStyle = "rgba(53,37,21,0.68)"; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-size * 0.06, -size * 0.32); ctx.lineTo(size * 0.05, -size * 0.08); ctx.lineTo(-size * 0.04, size * 0.08); ctx.lineTo(size * 0.1, size * 0.28); ctx.stroke();
    ctx.strokeStyle = warning ? "rgba(255,229,158,0.76)" : "rgba(232,196,127,0.28)"; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 0, size * 0.17, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-size * 0.17, 0); ctx.lineTo(size * 0.17, 0); ctx.moveTo(0, -size * 0.17); ctx.lineTo(0, size * 0.17); ctx.stroke();
    // 灰尘 / 预警火星
    if (warning) {
      for (var ember = 0; ember < 7; ember += 1) {
        var angle = time * 2 + ember * 0.9;
        ctx.fillStyle = "rgba(255,208,118,0.74)";
        ctx.beginPath(); ctx.arc(Math.cos(angle) * size * (0.45 + (ember % 2) * 0.12), Math.sin(angle) * size * 0.25 - ((time * 24 + ember * 7) % 15), 1.6, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawPoisonArrowWall(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    groundShadow(ctx, trap.x, trap.y, 34, 14, 0.4);
    groundGlow(ctx, trap.x, trap.y, 54, GREEN, broken ? 0.02 : 0.09);
    if (broken) stateRing(ctx, trap.x, trap.y, 36, "broken", GREEN, time);
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        g.fillStyle = "#3b3227"; g.strokeStyle = "#776347"; g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(-25, 0); g.lineTo(-21, -15); g.lineTo(-10, -9); g.lineTo(-2, -23); g.lineTo(7, -10); g.lineTo(19, -16); g.lineTo(27, 0); g.lineTo(9, 5); g.lineTo(-10, 5); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = "rgba(72,103,53,0.5)"; g.lineWidth = 2; g.beginPath(); g.moveTo(-12, -6); g.bezierCurveTo(-2, 4, 8, 5, 15, 3); g.stroke();
        return;
      }
      // 厚石墙座：正面 + 顶部斜面
      var wall = g.createLinearGradient(0, -62, 0, 0);
      wall.addColorStop(0, "#9d835b"); wall.addColorStop(0.46, "#705b3d"); wall.addColorStop(1, "#3d3020");
      g.fillStyle = wall; g.strokeStyle = "rgba(245,213,150,0.42)"; g.lineWidth = 1.7;
      g.beginPath(); g.moveTo(-25, 0); g.lineTo(-22, -53); g.lineTo(-14, -62); g.lineTo(15, -62); g.lineTo(23, -53); g.lineTo(25, 0); g.lineTo(12, 5); g.lineTo(-12, 5); g.closePath(); g.fill(); g.stroke();
      // 压顶石 / 柱脚
      g.fillStyle = "#b89b6a"; g.strokeStyle = "rgba(247,219,164,0.5)"; g.lineWidth = 1.3;
      g.beginPath(); g.moveTo(-27, -57); g.lineTo(-16, -66); g.lineTo(17, -66); g.lineTo(27, -57); g.lineTo(15, -52); g.lineTo(-15, -52); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = "#4f3d29"; g.fillRect(-26, -4, 52, 8);
      // 箭槽：三个黑孔，内有毒绿箭头
      [-13, 0, 13].forEach(function (sx) {
        g.fillStyle = "rgba(10,9,7,0.94)"; roundedRectPath(g, sx - 4.2, -47, 8.4, 26, 3); g.fill();
        g.strokeStyle = "rgba(207,176,118,0.28)"; g.lineWidth = 1; g.stroke();
        g.fillStyle = "rgba(176,246,105,0.9)"; g.shadowColor = "#9df45a"; g.shadowBlur = 7;
        g.beginPath(); g.moveTo(sx, -29); g.lineTo(sx - 3, -36); g.lineTo(sx + 3, -36); g.closePath(); g.fill(); g.shadowBlur = 0;
        g.fillStyle = "rgba(214,255,165,0.62)"; g.fillRect(sx - 1, -44, 2, 7);
      });
      // 两侧蛇形雕纹与青苔
      g.strokeStyle = "rgba(237,203,140,0.28)"; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(-19, -10); g.bezierCurveTo(-10, -18, -19, -26, -18, -34); g.moveTo(19, -10); g.bezierCurveTo(10, -18, 19, -26, 18, -34); g.stroke();
      g.fillStyle = "rgba(84,105,56,0.46)"; g.beginPath(); g.ellipse(-17, -5, 9, 3.4, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(40,29,17,0.68)"; g.lineWidth = 1.2; g.beginPath(); g.moveTo(8, -59); g.lineTo(4, -50); g.lineTo(10, -42); g.stroke();
    });
  }

  function drawStonePendulum(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var hx = typeof trap.headX === "number" ? trap.headX : trap.x;
    var hy = typeof trap.headY === "number" ? trap.headY : trap.y + (def.armLength || 90);
    groundShadow(ctx, trap.x, trap.y, 36, 15, 0.4);
    groundGlow(ctx, trap.x, trap.y, 62, AMBER, broken ? 0.02 : 0.07);
    // 摆动轨迹
    if (!broken) {
      ctx.save();
      ctx.strokeStyle = "rgba(229,197,134,0.24)"; ctx.lineWidth = 2; ctx.setLineDash([5, 8]);
      ctx.beginPath(); ctx.arc(trap.x, trap.y, def.armLength || 90, Math.PI * 0.22, Math.PI * 0.78); ctx.stroke(); ctx.setLineDash([]);
      ctx.restore();
      groundShadow(ctx, hx, hy, 30, 11, 0.42);
      // 铁链 / 摆臂
      ctx.save();
      ctx.strokeStyle = "rgba(15,19,19,0.88)"; ctx.lineWidth = 5; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(trap.x, trap.y - 63); ctx.lineTo(hx, hy - 6); ctx.stroke();
      ctx.strokeStyle = "rgba(198,171,119,0.5)"; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(trap.x, trap.y - 64); ctx.lineTo(hx, hy - 7); ctx.stroke();
      ctx.restore();
    }
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        g.fillStyle = "#4d4030"; g.strokeStyle = "#88704e"; g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(-27, 0); g.lineTo(-21, -22); g.lineTo(-7, -15); g.lineTo(3, -29); g.lineTo(13, -10); g.lineTo(27, -16); g.lineTo(29, 0); g.lineTo(8, 5); g.lineTo(-10, 5); g.closePath(); g.fill(); g.stroke();
        return;
      }
      // 石制支架
      var post = g.createLinearGradient(-26, 0, 26, 0);
      post.addColorStop(0, "#a98e63"); post.addColorStop(0.5, "#715b3d"); post.addColorStop(1, "#3d3020");
      g.fillStyle = post; g.strokeStyle = "rgba(245,215,155,0.42)"; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(-28, 0); g.lineTo(-23, -68); g.lineTo(-14, -75); g.lineTo(14, -75); g.lineTo(23, -68); g.lineTo(28, 0); g.lineTo(15, 4); g.lineTo(-15, 4); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = "#2b2116"; g.fillRect(-17, -57, 34, 10);
      g.strokeStyle = "rgba(248,215,151,0.3)"; g.lineWidth = 1.5;
      g.beginPath(); g.arc(0, -38, 10, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(0, -38, 3, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = "rgba(39,28,17,0.65)"; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(-9, -67); g.lineTo(-2, -56); g.lineTo(-8, -46); g.stroke();
      g.fillStyle = "rgba(84,107,58,0.42)"; g.beginPath(); g.ellipse(-18, -3, 10, 3.4, 0, 0, Math.PI * 2); g.fill();
    });
    if (!broken) {
      billboardAt(ctx, hx, hy, function (g) {
        // 石摆锤：球体 + 铁箍 + 刻纹
        var r = def.headRadius || 24;
        var ball = g.createRadialGradient(-r * 0.34, -r * 0.46, r * 0.08, 0, 0, r * 1.1);
        ball.addColorStop(0, "#c7b38c"); ball.addColorStop(0.4, "#887757"); ball.addColorStop(0.82, "#4c4131"); ball.addColorStop(1, "#26231e");
        g.fillStyle = ball; g.strokeStyle = "rgba(27,23,18,0.84)"; g.lineWidth = 2;
        g.beginPath(); g.arc(0, -r, r, 0, Math.PI * 2); g.fill(); g.stroke();
        g.strokeStyle = "rgba(38,33,26,0.9)"; g.lineWidth = 3.4;
        g.beginPath(); g.ellipse(0, -r, r, r * 0.3, 0, 0, Math.PI * 2); g.stroke();
        g.strokeStyle = "rgba(205,177,120,0.46)"; g.lineWidth = 1.3;
        g.beginPath(); g.arc(0, -r, r - 4, Math.PI * 1.08, Math.PI * 1.72); g.stroke();
        g.strokeStyle = "rgba(38,28,18,0.72)"; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(-r * 0.25, -r * 1.55); g.lineTo(r * 0.02, -r * 1.25); g.lineTo(-r * 0.18, -r * 0.95); g.lineTo(r * 0.08, -r * 0.6); g.stroke();
        // 运动拖影
        g.strokeStyle = "rgba(228,200,146,0.24)"; g.lineWidth = 2;
        g.beginPath(); g.arc(0, -r, r + 5, Math.PI * 1.25, Math.PI * 1.75); g.stroke();
      });
    }
  }

  function drawRollingStone(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var warning = state === "warning";
    var rolling = trap.state === "rolling";
    groundShadow(ctx, trap.x, trap.y, 36, 15, 0.36);
    // 压力板 / 石座
    ctx.save();
    ctx.translate(trap.x, trap.y);
    var plate = ctx.createLinearGradient(-30, -18, 30, 18);
    plate.addColorStop(0, "#6b5c43"); plate.addColorStop(0.55, "#3e3527"); plate.addColorStop(1, "#211c15");
    ctx.fillStyle = plate; ctx.strokeStyle = warning ? "rgba(255,214,127,0.8)" : "rgba(214,188,134,0.42)"; ctx.lineWidth = warning ? 2.4 : 1.6;
    ctx.beginPath(); ctx.moveTo(-31, 0); ctx.lineTo(-19, -19); ctx.lineTo(14, -21); ctx.lineTo(32, -2); ctx.lineTo(22, 17); ctx.lineTo(-13, 20); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = warning ? "rgba(255,221,144,0.72)" : "rgba(217,190,133,0.28)"; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(0, -1, 16, 10, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(0, -1, 6, 3.6, 0, 0, Math.PI * 2); ctx.stroke();
    for (var rune = 0; rune < 6; rune += 1) {
      var a = rune * Math.PI / 3;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * 21, -1 + Math.sin(a) * 13); ctx.lineTo(Math.cos(a) * 26, -1 + Math.sin(a) * 16); ctx.stroke();
    }
    ctx.restore();
    if (warning) stateRing(ctx, trap.x, trap.y, 42, "warning", AMBER, time);
    if (broken) { stateRing(ctx, trap.x, trap.y, 36, "broken", AMBER, time); return; }
    if (rolling) {
      var sx = trap.stoneX, sy = trap.stoneY;
      groundShadow(ctx, sx, sy, 32, 12, 0.42);
      // 滚动轨迹与尘
      ctx.save();
      ctx.strokeStyle = "rgba(207,177,115,0.22)"; ctx.lineWidth = 8; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(trap.x, trap.y); ctx.lineTo(sx, sy); ctx.stroke();
      ctx.strokeStyle = "rgba(241,216,161,0.24)"; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(trap.x, trap.y - 6); ctx.lineTo(sx, sy - 6); ctx.stroke();
      for (var dust = 0; dust < 5; dust += 1) {
        var ph = (time * 1.2 + dust * 0.2) % 1;
        ctx.globalAlpha = (1 - ph) * 0.2; ctx.fillStyle = "#c5a774";
        ctx.beginPath(); ctx.arc(sx - Math.cos(trap.direction || 0) * (12 + ph * 30) + Math.sin(dust * 3 + time) * 10, sy + 6 + Math.cos(dust) * 8 - ph * 12, 5 + ph * 7, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      billboardAt(ctx, sx, sy, function (g) {
        var r = def.hitRadius || 26;
        g.save(); g.rotate(((trap.traveled || 0) / Math.max(1, r)) * 0.9);
        var ball = g.createRadialGradient(-r * 0.34, -r * 0.5, r * 0.08, 0, -r, r * 1.12);
        ball.addColorStop(0, "#c2ad85"); ball.addColorStop(0.42, "#8a7758"); ball.addColorStop(0.8, "#504433"); ball.addColorStop(1, "#29241c");
        g.fillStyle = ball; g.strokeStyle = "rgba(29,24,18,0.86)"; g.lineWidth = 2;
        g.beginPath(); g.arc(0, -r, r, 0, Math.PI * 2); g.fill(); g.stroke();
        g.strokeStyle = "rgba(54,43,28,0.66)"; g.lineWidth = 2.2;
        g.beginPath(); g.arc(0, -r, r * 0.6, 0.3, 2.4); g.stroke();
        g.beginPath(); g.arc(0, -r, r * 0.34, 3.2, 5.4); g.stroke();
        g.strokeStyle = "rgba(235,209,155,0.28)"; g.lineWidth = 1.4;
        g.beginPath(); g.arc(0, -r, r - 4, Math.PI * 1.05, Math.PI * 1.62); g.stroke();
        g.restore();
      });
    }
  }

  function paintFlame(g, x, y, scale, time, seed, colorTop, colorBottom) {
    var sway = Math.sin(time * 7 + seed) * scale * 0.16;
    var h = scale * (1 + Math.sin(time * 9 + seed * 1.7) * 0.08);
    var grad = g.createLinearGradient(x, y, x + sway, y - h);
    grad.addColorStop(0, colorBottom); grad.addColorStop(0.55, colorTop); grad.addColorStop(1, "rgba(255,230,155,0)");
    g.fillStyle = grad;
    g.beginPath(); g.moveTo(x - scale * 0.38, y);
    g.bezierCurveTo(x - scale * 0.52, y - h * 0.42, x + sway - scale * 0.14, y - h * 0.66, x + sway, y - h);
    g.bezierCurveTo(x + sway + scale * 0.24, y - h * 0.62, x + scale * 0.52, y - h * 0.4, x + scale * 0.36, y);
    g.closePath(); g.fill();
  }

  function drawSacredBrazier(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    groundShadow(ctx, trap.x, trap.y, 35, 14, 0.42);
    groundGlow(ctx, trap.x, trap.y, def.radius || 90, [255, 150, 60], broken ? 0.02 : 0.12);
    if (broken) stateRing(ctx, trap.x, trap.y, 36, "broken", AMBER, time);
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        g.fillStyle = "#3e3228"; g.strokeStyle = "#7c6650"; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(-22, 0); g.lineTo(-14, -19); g.lineTo(-4, -12); g.lineTo(7, -22); g.lineTo(17, -11); g.lineTo(25, -2); g.lineTo(9, 5); g.lineTo(-9, 5); g.closePath(); g.fill(); g.stroke();
        for (var smoke = 0; smoke < 3; smoke += 1) {
          var ph = (time * 0.25 + smoke * 0.27) % 1;
          g.globalAlpha = (1 - ph) * 0.24; g.fillStyle = "#777069";
          g.beginPath(); g.arc(Math.sin(time + smoke) * 5, -22 - ph * 35, 5 + ph * 7, 0, Math.PI * 2); g.fill();
        }
        return;
      }
      // 石柱底座
      var pedestal = g.createLinearGradient(-24, 0, 25, 0);
      pedestal.addColorStop(0, "#ad9366"); pedestal.addColorStop(0.46, "#705b3d"); pedestal.addColorStop(1, "#392c1e");
      g.fillStyle = pedestal; g.strokeStyle = "rgba(245,214,153,0.4)"; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(-22, 0); g.lineTo(-16, -30); g.lineTo(-12, -38); g.lineTo(13, -38); g.lineTo(17, -30); g.lineTo(23, 0); g.lineTo(12, 5); g.lineTo(-12, 5); g.closePath(); g.fill(); g.stroke();
      g.strokeStyle = "rgba(255,206,120,0.34)"; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(-12, -22); g.lineTo(12, -22); g.moveTo(-8, -11); g.lineTo(8, -11); g.stroke();
      // 青铜火盆
      var bowl = g.createLinearGradient(-28, -58, 28, -36);
      bowl.addColorStop(0, "#d6b36d"); bowl.addColorStop(0.42, "#886439"); bowl.addColorStop(1, "#3d2b1c");
      g.fillStyle = bowl; g.strokeStyle = "rgba(245,217,157,0.46)"; g.lineWidth = 1.7;
      g.beginPath(); g.moveTo(-28, -52); g.quadraticCurveTo(-24, -35, 0, -34); g.quadraticCurveTo(24, -35, 28, -52); g.lineTo(20, -56); g.lineTo(-20, -56); g.closePath(); g.fill(); g.stroke();
      g.beginPath(); g.ellipse(0, -55, 23, 7, 0, 0, Math.PI * 2); g.fillStyle = "#352419"; g.fill(); g.stroke();
      // 火舌：外焰、内焰、白芯
      g.save(); g.globalCompositeOperation = "lighter";
      var scale = 22 + Math.sin(time * 5) * 2;
      paintFlame(g, 0, -53, scale * 1.3, time, 1.2, "rgba(255,139,43,0.86)", "rgba(210,52,14,0.75)");
      paintFlame(g, -8, -52, scale * 0.86, time + 0.7, 2.4, "rgba(255,195,83,0.9)", "rgba(255,100,23,0.75)");
      paintFlame(g, 8, -52, scale * 0.76, time + 1.4, 3.1, "rgba(255,205,100,0.9)", "rgba(255,111,26,0.7)");
      paintFlame(g, 0, -52, scale * 0.6, time + 0.3, 4.3, "rgba(255,247,203,0.95)", "rgba(255,188,75,0.74)");
      for (var spark = 0; spark < 9; spark += 1) {
        var phase = (time * 0.6 + spark * 0.17) % 1;
        g.globalAlpha = (1 - phase) * 0.86; g.fillStyle = spark % 2 ? "#ffe4a0" : "#ff9f45";
        g.beginPath(); g.arc(Math.sin(time * 2 + spark) * 13 * phase, -62 - phase * 44, 1.1 + (1 - phase) * 1.3, 0, Math.PI * 2); g.fill();
      }
      g.restore();
    });
  }

  function drawSacrificeAltar(ctx, trap, def, state, time, env, p, game) {
    var used = Boolean(trap.used) || state === "broken";
    var charging = !used && trap.standTimer > 0;
    groundGlow(ctx, trap.x, trap.y, (def.radius || 34) * 1.55, [255, 140, 78], used ? 0.02 : (charging ? 0.22 : 0.08));
    // 地面献祭法阵
    ctx.save();
    ctx.translate(trap.x, trap.y);
    ctx.strokeStyle = used ? "rgba(126,104,82,0.32)" : (charging ? "rgba(255,200,108,0.86)" : "rgba(234,157,91,0.54)");
    ctx.lineWidth = charging ? 2.4 : 1.6;
    ctx.beginPath(); ctx.ellipse(0, 0, 34, 22, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(0, 0, 25, 16, 0, 0, Math.PI * 2); ctx.stroke();
    for (var rune = 0; rune < 6; rune += 1) {
      var a = rune * Math.PI / 3 + (charging ? time * 0.7 : 0);
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * 29, Math.sin(a) * 18); ctx.lineTo(Math.cos(a + 0.16) * 33, Math.sin(a + 0.16) * 21); ctx.stroke();
    }
    ctx.restore();
    billboardAt(ctx, trap.x, trap.y, function (g) {
      // 石祭台
      var top = used ? "#4d463d" : "#7c644a";
      var bottom = used ? "#27231e" : "#38281d";
      var grad = g.createLinearGradient(0, -38, 0, 4);
      grad.addColorStop(0, top); grad.addColorStop(0.5, mixColorString(top, bottom, 0.5)); grad.addColorStop(1, bottom);
      g.fillStyle = grad; g.strokeStyle = used ? "rgba(138,130,118,0.5)" : "rgba(247,194,114,0.52)"; g.lineWidth = 1.7;
      g.beginPath(); g.moveTo(-30, 2); g.lineTo(-24, -12); g.lineTo(-19, -24); g.lineTo(-16, -33); g.lineTo(16, -33); g.lineTo(20, -23); g.lineTo(25, -12); g.lineTo(30, 2); g.lineTo(15, 6); g.lineTo(-15, 6); g.closePath(); g.fill(); g.stroke();
      // 台面石板与金边
      g.fillStyle = used ? "#3e3a34" : "#9a805b"; g.strokeStyle = used ? "#666" : "rgba(255,213,139,0.56)"; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(-25, -29); g.lineTo(-18, -38); g.lineTo(19, -38); g.lineTo(26, -29); g.lineTo(16, -25); g.lineTo(-16, -25); g.closePath(); g.fill(); g.stroke();
      // 血槽 / 符文
      g.strokeStyle = used ? "rgba(103,96,85,0.5)" : "rgba(255,130,86,0.62)"; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(0, -23); g.lineTo(0, -6); g.moveTo(-7, -15); g.lineTo(7, -15); g.stroke();
      // 金杯 / 红宝石
      if (!used) {
        g.fillStyle = "#cfa75e"; g.strokeStyle = "#ffe3a1"; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(-8, -40); g.quadraticCurveTo(-8, -31, 0, -31); g.quadraticCurveTo(8, -31, 8, -40); g.closePath(); g.fill(); g.stroke();
        g.fillRect(-1.6, -31, 3.2, 6); g.fillRect(-5, -25, 10, 2.2);
        g.fillStyle = "rgba(255,104,78,0.92)"; g.shadowColor = "#ff6c4a"; g.shadowBlur = charging ? 14 : 7;
        g.beginPath(); g.arc(0, -42, 3.6 + (charging ? Math.sin(time * 8) * 1.1 : 0), 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
      } else {
        g.fillStyle = "rgba(67,62,55,0.9)"; g.beginPath(); g.moveTo(-8, -39); g.lineTo(-2, -31); g.lineTo(8, -37); g.lineTo(4, -30); g.closePath(); g.fill();
      }
      // 边缘裂纹 / 干涸血迹
      g.strokeStyle = "rgba(29,21,15,0.7)"; g.lineWidth = 1.3;
      g.beginPath(); g.moveTo(17, -27); g.lineTo(12, -18); g.lineTo(18, -10); g.stroke();
    });
  }

  function mixColorString(a, b, t) {
    function parse(s) { return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)]; }
    var ca = parse(a), cb = parse(b);
    var c = mix(ca, cb, t);
    return "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")";
  }

  function drawResurrectionAltar(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var pulse = trap.pulseFx > 0 ? trap.pulseFx / 0.6 : 0;
    groundGlow(ctx, trap.x, trap.y, 76 + pulse * 30, [92, 207, 255], broken ? 0.02 : 0.12 + pulse * 0.14);
    stateRing(ctx, trap.x, trap.y, 46 + pulse * 12, broken ? "broken" : "active", CYAN, time, 0.72);
    if (trap.pulseFx > 0) {
      ctx.save(); ctx.strokeStyle = "rgba(191,245,255," + (0.3 + pulse * 0.5).toFixed(3) + ")"; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.ellipse(trap.x, trap.y + 2, 60 + (1 - pulse) * 50, 60 + (1 - pulse) * 50, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        g.fillStyle = "#2e4149"; g.strokeStyle = "#66828b"; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(-26, 0); g.lineTo(-18, -16); g.lineTo(-6, -10); g.lineTo(3, -24); g.lineTo(12, -9); g.lineTo(25, -16); g.lineTo(28, 0); g.lineTo(8, 5); g.lineTo(-10, 5); g.closePath(); g.fill(); g.stroke();
        return;
      }
      // 石基座
      var base = g.createLinearGradient(-27, 0, 28, 0);
      base.addColorStop(0, "#6f8b92"); base.addColorStop(0.5, "#3c555e"); base.addColorStop(1, "#162c35");
      g.fillStyle = base; g.strokeStyle = "rgba(167,224,237,0.46)"; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(-27, 1); g.lineTo(-20, -17); g.lineTo(-14, -27); g.lineTo(15, -27); g.lineTo(21, -16); g.lineTo(28, 1); g.lineTo(13, 5); g.lineTo(-13, 5); g.closePath(); g.fill(); g.stroke();
      // 环形石拱 / 托架
      g.strokeStyle = "rgba(175,224,235,0.46)"; g.lineWidth = 5;
      g.beginPath(); g.arc(0, -44, 22, Math.PI * 0.12, Math.PI * 0.88, true); g.stroke();
      g.strokeStyle = "rgba(12,35,43,0.8)"; g.lineWidth = 1.5;
      g.beginPath(); g.arc(0, -44, 26, Math.PI * 0.1, Math.PI * 0.9, true); g.stroke();
      // 悬浮水晶
      var bob = Math.sin(time * 2.6) * 2.4 + pulse * -3;
      g.save(); g.translate(0, -58 + bob);
      var crystal = g.createLinearGradient(-11, 0, 12, 0);
      crystal.addColorStop(0, "rgba(236,253,255,0.98)"); crystal.addColorStop(0.44, "rgba(116,220,249,0.95)"); crystal.addColorStop(1, "rgba(36,119,159,0.94)");
      g.fillStyle = crystal; g.strokeStyle = "rgba(219,250,255,0.82)"; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(0, -22); g.lineTo(11, -3); g.lineTo(4, 19); g.lineTo(-5, 20); g.lineTo(-11, -3); g.closePath(); g.fill(); g.stroke();
      g.strokeStyle = "rgba(255,255,255,0.55)"; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(0, -20); g.lineTo(-3, 18); g.moveTo(0, -20); g.lineTo(6, -2); g.stroke();
      g.shadowColor = "#72cfff"; g.shadowBlur = 16 + pulse * 18;
      g.fillStyle = "rgba(223,251,255,0.9)"; g.beginPath(); g.arc(0, -3, 3 + pulse * 1.5, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
      g.restore();
      // 基座刻纹
      g.strokeStyle = "rgba(180,231,242,0.38)"; g.lineWidth = 1.4;
      g.beginPath(); g.arc(0, -9, 8, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(-12, -17); g.lineTo(12, -17); g.stroke();
      // 上升光粒
      for (var mote = 0; mote < 7; mote += 1) {
        var ph = (time * 0.42 + mote * 0.15) % 1;
        g.globalAlpha = (1 - ph) * 0.74; g.fillStyle = mote % 2 ? "#dffbff" : "#7ad9f6";
        g.beginPath(); g.arc(Math.sin(time * 2 + mote * 1.7) * 20, -45 - ph * 42, 1.3, 0, Math.PI * 2); g.fill();
      }
    });
  }

  function drawSarcophagus(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var pending = trap.pendingRevive;
    var used = Boolean(trap.used);
    groundShadow(ctx, trap.x, trap.y, 40, 17, 0.44);
    groundGlow(ctx, trap.x, trap.y, 48, pending ? CYAN : [255, 203, 119], broken ? 0.02 : (pending ? 0.16 : 0.05));
    if (pending) {
      var ratio = clamp(pending.timer / Math.max(0.001, def.delay || 1), 0, 1);
      ctx.save(); ctx.strokeStyle = "rgba(115,220,255,0.82)"; ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.arc(trap.x, trap.y, 42, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio); ctx.stroke(); ctx.restore();
    }
    if (broken) stateRing(ctx, trap.x, trap.y, 38, "broken", AMBER, time);
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        g.fillStyle = "#3b3630"; g.strokeStyle = "#736a5e"; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(-28, 0); g.lineTo(-18, -16); g.lineTo(-6, -9); g.lineTo(5, -21); g.lineTo(17, -8); g.lineTo(28, -13); g.lineTo(27, 2); g.lineTo(8, 5); g.lineTo(-10, 5); g.closePath(); g.fill(); g.stroke();
        return;
      }
      // 石棺：底座 + 棺身 + 棺盖
      var body = g.createLinearGradient(0, -31, 0, 4);
      body.addColorStop(0, used ? "#5b5851" : "#9a8969"); body.addColorStop(0.55, used ? "#393632" : "#62543e"); body.addColorStop(1, used ? "#1e1c1a" : "#2e251c");
      g.fillStyle = body; g.strokeStyle = pending ? "rgba(135,230,255,0.8)" : "rgba(244,210,149,0.46)"; g.lineWidth = pending ? 2 : 1.6;
      g.beginPath(); g.moveTo(-29, 2); g.lineTo(-24, -20); g.lineTo(-16, -31); g.lineTo(17, -31); g.lineTo(25, -19); g.lineTo(30, 2); g.lineTo(16, 6); g.lineTo(-16, 6); g.closePath(); g.fill(); g.stroke();
      // 棺盖
      g.fillStyle = used ? "#4b4944" : "#b29b75"; g.strokeStyle = pending ? "rgba(187,243,255,0.8)" : "rgba(250,222,168,0.52)"; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(-27, -22); g.lineTo(-16, -38); g.lineTo(17, -38); g.lineTo(27, -22); g.lineTo(15, -18); g.lineTo(-16, -18); g.closePath(); g.fill(); g.stroke();
      // 盖面浮雕：安卡 / 圣甲虫抽象
      g.strokeStyle = used ? "rgba(128,123,114,0.46)" : "rgba(247,215,155,0.44)"; g.lineWidth = 1.6;
      g.beginPath(); g.ellipse(0, -28, 5, 7, 0, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(0, -21); g.lineTo(0, -35); g.moveTo(-7, -25); g.lineTo(7, -25); g.stroke();
      // 侧面金边、裂纹
      g.fillStyle = used ? "rgba(127,121,111,0.36)" : "rgba(238,192,109,0.46)"; g.fillRect(-22, -16, 44, 2.4);
      g.strokeStyle = "rgba(31,23,15,0.7)"; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(13, -35); g.lineTo(8, -27); g.lineTo(15, -21); g.lineTo(10, -12); g.stroke();
      if (pending) {
        g.strokeStyle = "rgba(139,232,255,0.78)"; g.lineWidth = 2;
        g.beginPath(); g.moveTo(-17, -35); g.lineTo(0, -40); g.lineTo(17, -35); g.stroke();
        g.fillStyle = "rgba(129,229,255,0.72)"; g.shadowColor = "#72cfff"; g.shadowBlur = 13;
        g.beginPath(); g.arc(0, -28, 3.5 + Math.sin(time * 8) * 0.8, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
      }
    });
  }

  function drawQuicksand(ctx, trap, def, state, time, env, p, game) {
    var radius = def.radius || 90;
    var broken = state === "broken";
    groundGlow(ctx, trap.x, trap.y, radius * 1.05, [164, 121, 71], broken ? 0.04 : 0.22);
    // 外缘湿沙 / 下陷坑
    ctx.save();
    var rim = ctx.createRadialGradient(trap.x, trap.y, radius * 0.15, trap.x, trap.y, radius);
    rim.addColorStop(0, "rgba(49,35,21,0.66)"); rim.addColorStop(0.42, "rgba(109,80,45,0.52)"); rim.addColorStop(0.82, "rgba(168,132,79,0.25)"); rim.addColorStop(1, "rgba(176,142,89,0)");
    ctx.fillStyle = rim; ctx.beginPath(); ctx.arc(trap.x, trap.y, radius, 0, Math.PI * 2); ctx.fill();
    // 旋转的流沙纹（不规则椭圆环）
    for (var ring = 0; ring < 6; ring += 1) {
      var rr = radius * (0.14 + ring * 0.125);
      var spin = time * (ring % 2 ? -0.55 : 0.7) + ring * 0.8;
      ctx.strokeStyle = ring % 2 ? "rgba(224,191,132,0.34)" : "rgba(74,52,30,0.42)";
      ctx.lineWidth = ring < 2 ? 2.2 : 1.5;
      ctx.beginPath(); ctx.ellipse(trap.x, trap.y, rr, rr * 0.68, -0.12, spin, spin + Math.PI * 1.42); ctx.stroke();
    }
    // 被吸入的小石子 / 碎骨
    for (var pebble = 0; pebble < 7; pebble += 1) {
      var angle = time * (0.36 + pebble * 0.02) + pebble * 1.2;
      var dist = radius * (0.25 + (pebble % 4) * 0.14) * (0.8 + Math.sin(time + pebble) * 0.08);
      var px = trap.x + Math.cos(angle) * dist;
      var py = trap.y + Math.sin(angle) * dist * 0.68;
      ctx.fillStyle = pebble % 3 ? "rgba(218,186,128,0.5)" : "rgba(205,198,170,0.5)";
      ctx.beginPath(); ctx.ellipse(px, py, 3.4, 1.8, angle, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    stateRing(ctx, trap.x, trap.y, radius, broken ? "broken" : "idle", [213, 178, 114], time, 0.8);
  }

  // ---------------------------------------------------------------- 阴暗地道

  function drawSpikeTrap(ctx, trap, def, state, time, env, p, game) {
    var active = state === "active";
    var warning = state === "warning";
    var broken = state === "broken";
    var radius = def.radius || 48;
    groundShadow(ctx, trap.x, trap.y, radius * 0.9, radius * 0.34, 0.34);
    groundGlow(ctx, trap.x, trap.y, radius * 1.15, active ? RED : (warning ? AMBER : [72, 102, 102]), active ? 0.12 : (warning ? 0.09 : 0.03));
    if (warning) stateRing(ctx, trap.x, trap.y, radius, "warning", AMBER, time);
    // 地刺井盖：铸铁圆盘 + 八个出刺孔
    ctx.save();
    ctx.translate(trap.x, trap.y);
    var plate = ctx.createLinearGradient(-radius, -radius * 0.4, radius, radius * 0.4);
    plate.addColorStop(0, broken ? "#3b4141" : "#4e5f60"); plate.addColorStop(0.5, broken ? "#252b2c" : "#273739"); plate.addColorStop(1, "#10191c");
    ctx.fillStyle = plate; ctx.strokeStyle = broken ? "rgba(113,119,116,0.45)" : "rgba(149,194,190,0.48)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, radius * 0.78, radius * 0.56, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = "rgba(4,11,13,0.8)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, radius * 0.6, radius * 0.43, 0, 0, Math.PI * 2); ctx.stroke();
    for (var bolt = 0; bolt < 8; bolt += 1) {
      var ba = bolt * Math.PI / 4 + 0.2;
      drawBolt(ctx, Math.cos(ba) * radius * 0.68, Math.sin(ba) * radius * 0.48, 2, "rgba(2,8,10,0.8)", "rgba(189,215,207,0.34)");
    }
    // 出刺孔（暗孔 + 金属圈）
    for (var hole = 0; hole < 8; hole += 1) {
      var a = hole * Math.PI / 4;
      var hx = Math.cos(a) * radius * 0.42;
      var hy = Math.sin(a) * radius * 0.3;
      ctx.fillStyle = "rgba(1,5,7,0.94)"; ctx.beginPath(); ctx.ellipse(hx, hy, 7.2, 4.4, a, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = warning ? "rgba(255,210,114,0.78)" : (active ? "rgba(255,145,119,0.7)" : "rgba(117,151,147,0.4)"); ctx.lineWidth = 1.4; ctx.stroke();
      if (warning) {
        ctx.fillStyle = "rgba(255,214,130," + (0.3 + Math.sin(time * 10 + hole) * 0.22).toFixed(3) + ")";
        ctx.beginPath(); ctx.ellipse(hx, hy, 4.2, 2.2, a, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
    if (!broken) {
      // 八根立刺：竖直物体走 billboard，按活跃状态伸缩
      for (var spike = 0; spike < 8; spike += 1) {
        var angle = spike * Math.PI / 4;
        var sx = trap.x + Math.cos(angle) * radius * 0.42;
        var sy = trap.y + Math.sin(angle) * radius * 0.3;
        var height = active ? 31 + (spike % 3) * 5 : (warning ? 9 : 3);
        billboardAt(ctx, sx, sy, function (g) {
          var width = active ? 6.2 : 4.2;
          var grad = g.createLinearGradient(-width, 0, width, -height);
          grad.addColorStop(0, active ? "#c8d4ce" : "#7e8b86"); grad.addColorStop(0.45, active ? "#7e9290" : "#4b5b5a"); grad.addColorStop(1, active ? "#e7f4ef" : "#91a09c");
          g.fillStyle = grad; g.strokeStyle = "rgba(5,12,14,0.82)"; g.lineWidth = 1.2;
          g.beginPath(); g.moveTo(-width, 0); g.lineTo(0, -height); g.lineTo(width, 0); g.closePath(); g.fill(); g.stroke();
          g.strokeStyle = "rgba(246,255,252,0.64)"; g.lineWidth = 1;
          g.beginPath(); g.moveTo(-width * 0.3, -height * 0.24); g.lineTo(0, -height * 0.9); g.stroke();
          if (active) {
            g.fillStyle = "rgba(255,235,214,0.62)"; g.beginPath(); g.arc(width * 0.25, -height * 0.56, 1.1, 0, Math.PI * 2); g.fill();
          }
        });
      }
    }
  }

  function drawGasBarrel(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    groundShadow(ctx, trap.x, trap.y, 26, 11, 0.44);
    groundGlow(ctx, trap.x, trap.y, broken ? 46 : 36, [174, 211, 91], broken ? 0.06 : 0.05);
    if (broken) stateRing(ctx, trap.x, trap.y, 42, "broken", [183, 218, 106], time);
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        // 破裂的桶底 / 残片
        g.fillStyle = "rgba(4,8,5,0.8)"; g.beginPath(); g.ellipse(0, 3, 27, 9, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#403a27"; g.strokeStyle = "#8d7e4a"; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(-22, 0); g.lineTo(-15, -13); g.lineTo(-2, -7); g.lineTo(9, -17); g.lineTo(18, -5); g.lineTo(23, 1); g.lineTo(9, 6); g.lineTo(-9, 6); g.closePath(); g.fill(); g.stroke();
        for (var smoke = 0; smoke < 4; smoke += 1) {
          var ph = (time * 0.32 + smoke * 0.23) % 1;
          g.globalAlpha = (1 - ph) * 0.26; g.fillStyle = "#a8bd6e";
          g.beginPath(); g.arc(Math.sin(time + smoke * 2) * 12, -12 - ph * 32, 5 + ph * 8, 0, Math.PI * 2); g.fill();
        }
        return;
      }
      // 瓦斯桶：圆筒 + 顶盖 + 箍 + 阀
      var half = 16, top = -55, bottom = 0;
      var body = g.createLinearGradient(-half, 0, half, 0);
      body.addColorStop(0, "#8c8c54"); body.addColorStop(0.34, "#6b7046"); body.addColorStop(0.72, "#42482d"); body.addColorStop(1, "#222619");
      g.fillStyle = body; g.strokeStyle = "rgba(9,14,9,0.86)"; g.lineWidth = 1.8;
      g.beginPath(); g.moveTo(-half, -5); g.lineTo(-half, top + 5); g.quadraticCurveTo(-half, top, -half * 0.7, top); g.lineTo(half * 0.7, top); g.quadraticCurveTo(half, top, half, top + 5); g.lineTo(half, -5); g.quadraticCurveTo(half, 1, half * 0.72, 1); g.lineTo(-half * 0.72, 1); g.quadraticCurveTo(-half, 1, -half, -5); g.closePath(); g.fill(); g.stroke();
      // 顶盖椭圆
      g.fillStyle = "#8a8c56"; g.strokeStyle = "rgba(229,225,162,0.42)"; g.lineWidth = 1.3;
      g.beginPath(); g.ellipse(0, top + 3, half, 5.6, 0, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = "#303726"; g.beginPath(); g.ellipse(0, top + 3, half * 0.62, 3.2, 0, 0, Math.PI * 2); g.fill();
      // 阀 / 表盘
      g.fillStyle = "#7e8d7c"; g.fillRect(-4, top - 10, 8, 11); g.strokeStyle = "#c4d1bd"; g.lineWidth = 1.1; g.strokeRect(-4, top - 10, 8, 11);
      g.fillStyle = "#c7d1bd"; g.beginPath(); g.arc(0, top - 12, 4.4, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(39,44,30,0.9)"; g.beginPath(); g.moveTo(0, top - 12); g.lineTo(2.6, top - 14); g.stroke();
      // 桶箍
      g.strokeStyle = "rgba(20,24,15,0.72)"; g.lineWidth = 2.4;
      [-41, -24, -8].forEach(function (ry) { g.beginPath(); g.ellipse(0, ry, half, 4, 0, 0, Math.PI * 2); g.stroke(); });
      // 毒气标志：黄黑三角 + 气团
      g.fillStyle = "rgba(219,213,118,0.78)"; g.beginPath(); g.moveTo(0, -38); g.lineTo(11, -20); g.lineTo(-11, -20); g.closePath(); g.fill();
      g.strokeStyle = "rgba(39,43,24,0.82)"; g.lineWidth = 1.4; g.stroke();
      g.fillStyle = "rgba(39,43,24,0.9)"; g.beginPath(); g.arc(0, -27, 2.4, 0, Math.PI * 2); g.fill();
      for (var puff = 0; puff < 3; puff += 1) { g.beginPath(); g.arc(-4 + puff * 4, -21 - puff * 1.5, 3.2, 0, Math.PI * 2); g.fill(); }
      // 锈斑、掉漆、高光
      g.strokeStyle = "rgba(236,226,164,0.3)"; g.lineWidth = 1.6; g.beginPath(); g.moveTo(-half + 4, -50); g.lineTo(-half + 4, -10); g.stroke();
      for (var rust = 0; rust < 5; rust += 1) { g.fillStyle = "rgba(133,76,39," + (0.2 + rust * 0.035).toFixed(3) + ")"; g.fillRect(-half + 4 + rust * 5, -46 + rust * 4, 2 + rust * 0.6, 6 + rust * 2); }
      // 侧管
      g.strokeStyle = "rgba(12,18,11,0.86)"; g.lineWidth = 2; g.beginPath(); g.moveTo(half - 2, -39); g.bezierCurveTo(half + 10, -37, half + 4, -24, half + 12, -19); g.stroke();
    });
  }

  // ---------------------------------------------------------------- 禁区密所

  function drawPoisonPool(ctx, trap, def, state, time, env, p, game) {
    var radius = def.radius || 90;
    var broken = state === "broken";
    groundGlow(ctx, trap.x, trap.y, radius * 1.04, GREEN, broken ? 0.02 : 0.17);
    // 不规则毒液池
    ctx.save();
    ctx.translate(trap.x, trap.y);
    var blob = [];
    for (var i = 0; i < 18; i += 1) {
      var a = i * Math.PI / 9;
      var r = radius * (0.72 + hash(i, 7, 4101) * 0.22);
      blob.push([Math.cos(a) * r, Math.sin(a) * r * 0.67]);
    }
    var grad = ctx.createRadialGradient(-radius * 0.16, -radius * 0.14, 2, 0, 0, radius);
    grad.addColorStop(0, "rgba(207,255,131,0.56)"); grad.addColorStop(0.35, "rgba(116,203,77,0.48)"); grad.addColorStop(0.75, "rgba(44,110,48,0.46)"); grad.addColorStop(1, "rgba(17,46,25,0.2)");
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.moveTo(blob[0][0], blob[0][1]); blob.slice(1).forEach(function (pt) { ctx.lineTo(pt[0], pt[1]); }); ctx.closePath(); ctx.fill();
    // 池边泡沫 / 亮边
    ctx.strokeStyle = broken ? "rgba(120,125,107,0.34)" : "rgba(203,255,134,0.48)"; ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = "rgba(31,79,34,0.6)"; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(blob[0][0], blob[0][1]); blob.slice(1).forEach(function (pt) { ctx.lineTo(pt[0], pt[1]); }); ctx.closePath(); ctx.stroke();
    if (!broken) {
      // 毒液纹路：旋转的黏稠弧
      for (var swirl = 0; swirl < 4; swirl += 1) {
        var rr = radius * (0.2 + swirl * 0.14);
        var start = time * (swirl % 2 ? -0.36 : 0.42) + swirl;
        ctx.strokeStyle = "rgba(224,255,158,0.26)"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(0, 0, rr, rr * 0.62, 0, start, start + Math.PI * 1.25); ctx.stroke();
      }
      // 冒泡
      for (var bubble = 0; bubble < 9; bubble += 1) {
        var ba = bubble * 2.1 + Math.sin(time * 0.4 + bubble) * 0.3;
        var br = radius * (0.18 + (bubble % 5) * 0.12);
        var bx = Math.cos(ba) * br, by = Math.sin(ba) * br * 0.62;
        var phase = (time * (0.5 + (bubble % 3) * 0.15) + bubble * 0.23) % 1;
        var size = 2.2 + (bubble % 4) * 1.2;
        ctx.strokeStyle = "rgba(225,255,165," + ((1 - phase) * 0.66 + 0.14).toFixed(3) + ")"; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(bx, by - phase * 8, size * (0.6 + phase * 0.5), 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = "rgba(236,255,194," + ((1 - phase) * 0.38).toFixed(3) + ")";
        ctx.beginPath(); ctx.arc(bx - size * 0.25, by - phase * 8 - size * 0.3, 1.2, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
    stateRing(ctx, trap.x, trap.y, radius, broken ? "broken" : "idle", GREEN, time, 0.8);
  }

  function drawAcidDrip(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var warning = state === "warning";
    groundShadow(ctx, trap.x, trap.y, 24, 10, 0.36);
    groundGlow(ctx, trap.x, trap.y, 36, GREEN, broken ? 0.01 : 0.07);
    // 地面酸液小滩
    ctx.save(); ctx.fillStyle = broken ? "rgba(53,57,49,0.6)" : "rgba(131,220,81,0.3)";
    ctx.beginPath(); ctx.ellipse(trap.x, trap.y + 1, 24, 11, 0.1, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = broken ? "rgba(116,120,110,0.4)" : "rgba(212,255,155,0.44)"; ctx.lineWidth = 1.4; ctx.stroke(); ctx.restore();
    if (warning) {
      var tx = trap.targetX === undefined ? trap.x : trap.targetX;
      var ty = trap.targetY === undefined ? trap.y : trap.targetY;
      groundGlow(ctx, tx, ty, (def.radius || 45) * 1.1, GREEN, 0.12);
      stateRing(ctx, tx, ty, def.radius || 45, "warning", GREEN, time);
      // 落下的酸滴
      var progress = clamp(1 - trap.warningTimer / Math.max(0.01, def.warning || 0.8), 0, 1);
      billboardAt(ctx, tx, ty, function (g) {
        g.fillStyle = "rgba(201,255,132,0.94)"; g.shadowColor = "#b6ff5a"; g.shadowBlur = 12;
        g.beginPath(); g.moveTo(0, -26 - (1 - progress) * 46); g.quadraticCurveTo(5, -8, 0, 0); g.quadraticCurveTo(-5, -8, 0, -26 - (1 - progress) * 46); g.fill(); g.shadowBlur = 0;
      });
    }
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        g.fillStyle = "#333a35"; g.strokeStyle = "#65746c"; g.lineWidth = 1.3;
        g.beginPath(); g.moveTo(-14, -7); g.lineTo(-4, -24); g.lineTo(6, -8); g.lineTo(13, -3); g.closePath(); g.fill(); g.stroke();
        return;
      }
      // 倒悬的酸蚀钟乳石
      var rock = g.createLinearGradient(-17, 0, 16, 0);
      rock.addColorStop(0, "#7e8d78"); rock.addColorStop(0.4, "#455849"); rock.addColorStop(1, "#1d2a23");
      g.fillStyle = rock; g.strokeStyle = "rgba(202,228,181,0.38)"; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(-19, -70); g.lineTo(17, -69); g.lineTo(11, -49); g.lineTo(3, -31); g.lineTo(-4, -35); g.lineTo(-12, -52); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = "rgba(167,242,107,0.52)"; g.beginPath(); g.ellipse(1, -32, 4.4, 3.4, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(216,247,174,0.48)"; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(-9, -65); g.lineTo(-3, -41); g.stroke();
      // 缓慢滴落
      var phase = (time * 0.46) % 1;
      g.fillStyle = "rgba(186,248,109," + (0.45 + (1 - phase) * 0.4).toFixed(3) + ")";
      g.beginPath(); g.ellipse(1, -28 + phase * 29, 2.2, 3.8, 0, 0, Math.PI * 2); g.fill();
    });
  }

  function drawGasVent(ctx, trap, def, state, time, env, p, game) {
    var active = state === "active";
    var warning = state === "warning";
    var broken = state === "broken";
    var radius = def.radius || 100;
    groundGlow(ctx, trap.x, trap.y, radius, active ? GREEN : (warning ? AMBER : [123, 148, 102]), active ? 0.19 : (warning ? 0.08 : 0.04));
    // 大范围毒气云（激活时）：多层半透明气团 + 上升气流
    if (active) {
      ctx.save();
      for (var cloud = 0; cloud < 10; cloud += 1) {
        var a = cloud * 2.399 + time * (cloud % 2 ? 0.22 : -0.16);
        var dist = radius * (0.24 + (cloud % 5) * 0.12);
        var cx = trap.x + Math.cos(a) * dist;
        var cy = trap.y + Math.sin(a) * dist * 0.6 - ((time * 16 + cloud * 13) % 26);
        var r = 24 + (cloud % 4) * 9 + Math.sin(time * 1.7 + cloud) * 4;
        var puff = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
        puff.addColorStop(0, "rgba(197,255,130,0.26)"); puff.addColorStop(0.55, "rgba(126,222,92,0.15)"); puff.addColorStop(1, "rgba(87,181,70,0)");
        ctx.fillStyle = puff; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = "rgba(202,255,143,0.30)"; ctx.lineWidth = 2;
      for (var wisp = 0; wisp < 5; wisp += 1) {
        var wx = trap.x - 28 + wisp * 14;
        var startY = trap.y - 14 - ((time * 30 + wisp * 15) % 32);
        ctx.beginPath(); ctx.moveTo(wx, startY); ctx.quadraticCurveTo(wx + Math.sin(time * 2 + wisp) * 10, startY - 12, wx + Math.sin(time * 2 + wisp) * 6, startY - 24); ctx.stroke();
      }
      ctx.restore();
    }
    // 通风井口：同心铸铁环 + 扇形格栅 + 螺栓
    ctx.save();
    ctx.translate(trap.x, trap.y);
    ctx.fillStyle = "rgba(2,6,5,0.42)"; ctx.beginPath(); ctx.ellipse(3, 5, 33, 19, 0, 0, Math.PI * 2); ctx.fill();
    var outer = ctx.createLinearGradient(-28, -18, 28, 18);
    outer.addColorStop(0, broken ? "#55594f" : "#657367"); outer.addColorStop(0.46, broken ? "#383d37" : "#3b4b42"); outer.addColorStop(1, "#17221d");
    ctx.fillStyle = outer; ctx.strokeStyle = broken ? "rgba(131,135,124,0.42)" : "rgba(197,217,176,0.48)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, 31, 19, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // 外环警示色
    ctx.strokeStyle = warning ? "rgba(255,209,102,0.86)" : (active ? "rgba(185,250,119,0.78)" : "rgba(121,151,108,0.46)"); ctx.lineWidth = 3;
    ctx.setLineDash(warning ? [7, 5] : [9, 7]); ctx.lineDashOffset = warning ? -time * 18 : time * 6;
    ctx.beginPath(); ctx.ellipse(0, 0, 25, 15, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    // 井口暗腔
    ctx.fillStyle = "rgba(2,7,4,0.92)"; ctx.beginPath(); ctx.ellipse(0, 0, 18, 10.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(3,9,5,0.8)"; ctx.lineWidth = 2.4;
    for (var louver = -12; louver <= 12; louver += 8) {
      ctx.beginPath(); ctx.moveTo(louver - 3, -8.4); ctx.lineTo(louver + 3, 8.4); ctx.stroke();
    }
    // 中心阀芯 / 灯
    ctx.fillStyle = active ? "rgba(201,255,142,0.9)" : (warning ? "rgba(255,214,127,0.9)" : "rgba(121,147,113,0.6)");
    ctx.shadowColor = active ? "#b6ff5a" : (warning ? "#ffd166" : "rgba(128,160,120,0.5)");
    ctx.shadowBlur = active ? 15 : (warning ? 9 : 3);
    ctx.beginPath(); ctx.ellipse(0, -1, 5.2 + (active ? Math.sin(time * 7) * 0.8 : 0), 3.2, 0, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
    for (var bolt = 0; bolt < 8; bolt += 1) {
      var ba = bolt * Math.PI / 4 + 0.25;
      drawBolt(ctx, Math.cos(ba) * 28.5, Math.sin(ba) * 17.3, 2.1, "rgba(2,7,4,0.84)", "rgba(209,227,185,0.34)");
    }
    ctx.restore();
    // 预警 / 激活的状态环
    if (warning) {
      stateRing(ctx, trap.x, trap.y, radius, "warning", AMBER, time, 0.82);
      // 向心箭头
      ctx.save(); ctx.strokeStyle = "rgba(255,212,120,0.6)"; ctx.lineWidth = 2;
      for (var arrow = 0; arrow < 4; arrow += 1) {
        var aa = arrow * Math.PI / 2 + Math.PI / 4;
        var ar = 44 + Math.sin(time * 6 + arrow) * 4;
        var ax = trap.x + Math.cos(aa) * ar, ay = trap.y + Math.sin(aa) * ar * 0.64;
        ctx.beginPath(); ctx.moveTo(ax + Math.cos(aa) * 8, ay + Math.sin(aa) * 8 * 0.64); ctx.lineTo(ax, ay); ctx.lineTo(ax - Math.sin(aa) * 6, ay + Math.cos(aa) * 6 * 0.64); ctx.stroke();
      }
      ctx.restore();
    } else if (active) {
      stateRing(ctx, trap.x, trap.y, radius * 0.9, "active", GREEN, time, 0.7);
    } else if (broken) {
      stateRing(ctx, trap.x, trap.y, radius * 0.7, "broken", GREEN, time, 0.6);
    }
    // 井口上升的小气泡 / 余气
    if (!broken) {
      for (var bubble = 0; bubble < 5; bubble += 1) {
        var phase = (time * (active ? 0.8 : 0.28) + bubble * 0.2) % 1;
        ctx.globalAlpha = (1 - phase) * (active ? 0.6 : 0.3);
        ctx.fillStyle = active ? "#c9ff8e" : "#94a787";
        ctx.beginPath(); ctx.arc(trap.x - 12 + bubble * 6 + Math.sin(time * 2 + bubble) * 4, trap.y - 10 - phase * (active ? 42 : 18), 1.6 + phase * 2, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  function drawExplosiveBarrel(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    groundShadow(ctx, trap.x, trap.y, 26, 11, 0.44);
    groundGlow(ctx, trap.x, trap.y, broken ? 54 : 36, broken ? [255, 132, 74] : [255, 103, 92], broken ? 0.08 : 0.05);
    if (broken) stateRing(ctx, trap.x, trap.y, 44, "broken", RED, time);
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        g.fillStyle = "rgba(5,6,5,0.82)"; g.beginPath(); g.ellipse(0, 3, 27, 9, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#4e352e"; g.strokeStyle = "#9b6b55"; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(-21, 0); g.lineTo(-14, -13); g.lineTo(-3, -6); g.lineTo(8, -17); g.lineTo(18, -4); g.lineTo(22, 1); g.lineTo(8, 5); g.lineTo(-9, 5); g.closePath(); g.fill(); g.stroke();
        // 火苗余烬
        g.save(); g.globalCompositeOperation = "lighter";
        paintFlame(g, -4, 0, 11 + Math.sin(time * 7) * 2, time, 2.3, "rgba(255,176,88,0.76)", "rgba(255,91,44,0.7)");
        g.restore();
        return;
      }
      // 化学桶：暗红钢桶 + 橙色警示带 + 紫色危险标志
      var half = 16, top = -56;
      var body = g.createLinearGradient(-half, 0, half, 0);
      body.addColorStop(0, "#b56b5e"); body.addColorStop(0.34, "#87453e"); body.addColorStop(0.72, "#552c2c"); body.addColorStop(1, "#28191b");
      g.fillStyle = body; g.strokeStyle = "rgba(15,8,9,0.86)"; g.lineWidth = 1.8;
      g.beginPath(); g.moveTo(-half, -5); g.lineTo(-half, top + 5); g.quadraticCurveTo(-half, top, -half * 0.7, top); g.lineTo(half * 0.7, top); g.quadraticCurveTo(half, top, half, top + 5); g.lineTo(half, -5); g.quadraticCurveTo(half, 1, half * 0.72, 1); g.lineTo(-half * 0.72, 1); g.quadraticCurveTo(-half, 1, -half, -5); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = "#a45e50"; g.strokeStyle = "rgba(255,197,165,0.46)"; g.lineWidth = 1.3;
      g.beginPath(); g.ellipse(0, top + 3, half, 5.6, 0, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = "#341f20"; g.beginPath(); g.ellipse(0, top + 3, half * 0.62, 3.2, 0, 0, Math.PI * 2); g.fill();
      // 桶箍
      g.strokeStyle = "rgba(20,11,11,0.7)"; g.lineWidth = 2.4;
      [-42, -25, -8].forEach(function (ry) { g.beginPath(); g.ellipse(0, ry, half, 4, 0, 0, Math.PI * 2); g.stroke(); });
      // 警示带与紫色化学标志
      hazardStrip(g, -15, -22, 30, 12, [242, 184, 86], 0.56, 9);
      g.fillStyle = "rgba(207,126,247,0.8)"; g.beginPath(); g.arc(0, -40, 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(46,22,50,0.9)"; g.beginPath(); g.arc(0, -40, 3, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(234,186,255,0.52)"; g.lineWidth = 1.2; g.beginPath(); g.arc(0, -40, 8, 0, Math.PI * 2); g.stroke();
      // 顶阀、侧管、锈
      g.fillStyle = "#8a7d77"; g.fillRect(-3, top - 9, 6, 10); g.fillStyle = "#c7c0b7"; g.beginPath(); g.arc(0, top - 11, 4.2, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(12,7,8,0.86)"; g.lineWidth = 2; g.beginPath(); g.moveTo(half - 2, -42); g.bezierCurveTo(half + 11, -39, half + 4, -27, half + 13, -22); g.stroke();
      g.strokeStyle = "rgba(247,204,177,0.28)"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-half + 4, -51); g.lineTo(-half + 4, -11); g.stroke();
      for (var rust = 0; rust < 5; rust += 1) { g.fillStyle = "rgba(54,35,24," + (0.2 + rust * 0.035).toFixed(3) + ")"; g.fillRect(-half + 4 + rust * 5, -49 + rust * 4, 2 + rust * 0.5, 6 + rust * 2); }
      // 警示小灯
      g.fillStyle = "rgba(255,165,100," + (0.58 + Math.sin(time * 5) * 0.25).toFixed(3) + ")"; g.shadowColor = "#ff8e57"; g.shadowBlur = 8;
      g.beginPath(); g.arc(0, top - 11, 2, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    });
  }

  // ---------------------------------------------------------------- 云端海洋

  function drawThunderCloud(ctx, trap, def, state, time, env, p, game) {
    var warning = state === "warning";
    var broken = state === "broken";
    var radius = def.radius || 80;
    groundShadow(ctx, trap.x, trap.y, 46, 16, 0.28);
    groundGlow(ctx, trap.x, trap.y, warning ? radius : 44, warning ? [255, 229, 120] : [121, 162, 188], warning ? 0.14 : 0.04);
    // 浮空雷云本体：多层云团，billboard 抬到空中
    billboardAt(ctx, trap.x, trap.y - 48, function (g) {
      if (broken) { return; }
      var drift = Math.sin(time * 0.8 + trap.x * 0.01) * 5;
      g.translate(drift, 0);
      var puffs = [[-27, 4, 19], [-10, -7, 25], [12, -9, 27], [31, 3, 20], [5, 11, 25], [-19, 12, 18]];
      puffs.forEach(function (puff, index) {
        var grad = g.createRadialGradient(puff[0] - puff[2] * 0.3, puff[1] - puff[2] * 0.4, puff[2] * 0.1, puff[0], puff[1], puff[2] * 1.2);
        grad.addColorStop(0, warning ? "rgba(230,238,232,0.96)" : "rgba(123,151,171,0.94)");
        grad.addColorStop(0.52, warning ? "rgba(137,157,178,0.94)" : "rgba(69,95,117,0.94)");
        grad.addColorStop(1, warning ? "rgba(68,86,111,0.76)" : "rgba(27,46,66,0.7)");
        g.fillStyle = grad; g.beginPath(); g.arc(puff[0], puff[1], puff[2], 0, Math.PI * 2); g.fill();
      });
      // 内部电弧
      if (warning || Math.sin(time * 2.2) > 0.6) {
        electricArc(g, -22, -4, 19, 5, Math.floor(time * 12), "rgba(255,244,173,0.88)", 2.2);
        electricArc(g, 7, -13, 25, 12, Math.floor(time * 12) + 4, "rgba(218,242,255,0.8)", 1.6);
        g.fillStyle = "rgba(255,245,185,0.75)"; g.shadowColor = "#ffe66d"; g.shadowBlur = 16;
        g.beginPath(); g.arc(0, 0, 4, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
      }
      // 雨丝
      if (warning) {
        g.strokeStyle = "rgba(192,222,240,0.44)"; g.lineWidth = 1.4;
        for (var rain = 0; rain < 8; rain += 1) {
          var rx = -30 + rain * 8;
          var ry = 18 + ((time * 44 + rain * 7) % 26);
          g.beginPath(); g.moveTo(rx, ry); g.lineTo(rx - 4, ry + 9); g.stroke();
        }
      }
    });
    if (warning) {
      var tx = trap.targetX === undefined ? trap.x : trap.targetX;
      var ty = trap.targetY === undefined ? trap.y : trap.targetY;
      groundGlow(ctx, tx, ty, radius * 1.15, AMBER, 0.12);
      stateRing(ctx, tx, ty, radius, "warning", AMBER, time);
      var progress = clamp(1 - (trap.warningTimer || 0) / Math.max(0.01, def.warning || 1), 0, 1);
      ctx.save(); ctx.strokeStyle = "rgba(255,244,173,0.84)"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(tx, ty, radius * 0.7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress); ctx.stroke(); ctx.restore();
      // 云到目标的细电弧
      electricArc(ctx, trap.x, trap.y - 56, tx, ty, Math.floor(time * 16), "rgba(255,242,161,0.48)", 1.8);
    }
  }

  function drawWhirlpool(ctx, trap, def, state, time, env, p, game) {
    var radius = def.radius || 100;
    var broken = state === "broken";
    groundGlow(ctx, trap.x, trap.y, radius * 1.05, [72, 172, 213], broken ? 0.03 : 0.16);
    ctx.save();
    ctx.translate(trap.x, trap.y);
    // 水面底色
    var water = ctx.createRadialGradient(-radius * 0.2, -radius * 0.2, 2, 0, 0, radius);
    water.addColorStop(0, "rgba(8,39,64,0.88)"); water.addColorStop(0.36, "rgba(20,82,119,0.7)"); water.addColorStop(0.72, "rgba(50,135,172,0.44)"); water.addColorStop(1, "rgba(95,184,215,0)");
    ctx.fillStyle = water; ctx.beginPath(); ctx.ellipse(0, 0, radius, radius * 0.67, 0, 0, Math.PI * 2); ctx.fill();
    // 旋转的涡臂：6 条弧线向中心收束
    for (var arm = 0; arm < 6; arm += 1) {
      var base = arm * Math.PI / 3 + time * 0.72;
      ctx.strokeStyle = arm % 2 ? "rgba(203,242,251,0.58)" : "rgba(102,208,236,0.58)";
      ctx.lineWidth = arm % 2 ? 2.6 : 3.4;
      ctx.beginPath();
      for (var step = 0; step <= 24; step += 1) {
        var t = step / 24;
        var angle = base + t * 2.5;
        var r = radius * (0.92 - t * 0.82);
        var px = Math.cos(angle) * r, py = Math.sin(angle) * r * 0.67;
        if (step === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    // 中心黑洞与反光
    ctx.fillStyle = "rgba(3,20,36,0.82)"; ctx.beginPath(); ctx.ellipse(0, 0, radius * 0.16, radius * 0.11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(210,247,255,0.56)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, radius * 0.28, radius * 0.18, 0, time * 2, time * 2 + Math.PI * 1.2); ctx.stroke();
    // 白沫碎点
    for (var foam = 0; foam < 12; foam += 1) {
      var fa = foam * 0.55 + time * 0.6;
      var fr = radius * (0.24 + (foam % 4) * 0.16);
      ctx.fillStyle = "rgba(224,250,255," + (0.2 + (foam % 3) * 0.12).toFixed(3) + ")";
      ctx.beginPath(); ctx.ellipse(Math.cos(fa) * fr, Math.sin(fa) * fr * 0.66, 3.4, 1.3, fa, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    stateRing(ctx, trap.x, trap.y, radius, broken ? "broken" : "active", CYAN, time, 0.78);
  }

  function drawWindZone(ctx, trap, def, state, time, env, p, game) {
    var disabled = state === "broken";
    var zone = trap.zone || { x: trap.x - 80, y: trap.y - 35, width: 160, height: 70 };
    var cx = zone.x + zone.width / 2, cy = zone.y + zone.height / 2;
    var angle = trap.angle || 0;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    var w = zone.width, h = zone.height;
    // 风道底色：半透明青白 + 边线
    var grad = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    grad.addColorStop(0, disabled ? "rgba(120,130,130,0.08)" : "rgba(186,235,247,0.07)"); grad.addColorStop(0.5, disabled ? "rgba(110,120,120,0.16)" : "rgba(171,232,246,0.15)"); grad.addColorStop(1, disabled ? "rgba(100,110,110,0.06)" : "rgba(161,225,241,0.04)");
    roundedRectPath(ctx, -w / 2, -h / 2, w, h, 18); ctx.fillStyle = grad; ctx.fill();
    ctx.strokeStyle = disabled ? "rgba(130,140,140,0.35)" : "rgba(213,247,255,0.46)"; ctx.lineWidth = 1.8; ctx.setLineDash([10, 8]); ctx.lineDashOffset = -time * 24; ctx.stroke(); ctx.setLineDash([]);
    if (!disabled) {
      // 流线：多条从一端吹向另一端
      for (var line = 0; line < 7; line += 1) {
        var lane = -h * 0.36 + line * h * 0.12;
        var phase = ((time * (1.2 + line * 0.08) + line * 0.13) % 1);
        var startX = -w / 2 + phase * w - 20;
        ctx.strokeStyle = line % 2 ? "rgba(229,251,255,0.5)" : "rgba(142,225,244,0.46)"; ctx.lineWidth = line % 3 === 0 ? 2.4 : 1.5; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(startX, lane); ctx.bezierCurveTo(startX + 18, lane - 8, startX + 32, lane + 7, startX + 56, lane - 1); ctx.stroke();
        if (line % 2 === 0) { ctx.fillStyle = "rgba(226,250,255,0.42)"; ctx.beginPath(); ctx.arc(startX + 56, lane - 1, 1.8, 0, Math.PI * 2); ctx.fill(); }
      }
      // 风向箭头
      for (var arrow = -1; arrow <= 1; arrow += 1) {
        var ax = arrow * w * 0.28 + Math.sin(time * 1.6 + arrow) * 8;
        ctx.strokeStyle = "rgba(234,252,255,0.7)"; ctx.lineWidth = 3; ctx.lineJoin = "round";
        ctx.beginPath(); ctx.moveTo(ax - 8, -10); ctx.lineTo(ax + 6, 0); ctx.lineTo(ax - 8, 10); ctx.stroke();
      }
      // 被风卷起的叶片
      for (var leaf = 0; leaf < 3; leaf += 1) {
        var lp = (time * 0.5 + leaf * 0.27) % 1;
        var lx = -w / 2 + lp * w;
        var ly = -h * 0.2 + Math.sin(time * 3 + leaf) * h * 0.22;
        ctx.save(); ctx.translate(lx, ly); ctx.rotate(time * 3 + leaf); ctx.fillStyle = "rgba(202,232,171,0.5)"; ctx.beginPath(); ctx.ellipse(0, 0, 5, 2.2, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- 寒霜前哨

  function drawIcePatch(ctx, trap, def, state, time, env, p, game) {
    var radius = def.radius || 90;
    var broken = state === "broken";
    groundGlow(ctx, trap.x, trap.y, radius * 1.04, [173, 230, 251], broken ? 0.03 : 0.13);
    ctx.save();
    ctx.translate(trap.x, trap.y);
    // 不规则冰面
    var pts = [];
    for (var i = 0; i < 20; i += 1) {
      var a = i * Math.PI / 10;
      var r = radius * (0.76 + hash(i, 3, 5101) * 0.2);
      pts.push([Math.cos(a) * r, Math.sin(a) * r * 0.66]);
    }
    var ice = ctx.createLinearGradient(-radius * 0.7, -radius * 0.45, radius * 0.7, radius * 0.45);
    ice.addColorStop(0, "rgba(230,251,255,0.48)"); ice.addColorStop(0.34, "rgba(147,220,247,0.4)"); ice.addColorStop(0.7, "rgba(85,164,202,0.35)"); ice.addColorStop(1, "rgba(35,88,124,0.3)");
    ctx.fillStyle = ice; ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); pts.slice(1).forEach(function (pt) { ctx.lineTo(pt[0], pt[1]); }); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "rgba(222,248,255,0.68)"; ctx.lineWidth = 2.2; ctx.stroke();
    ctx.strokeStyle = "rgba(15,53,78,0.42)"; ctx.lineWidth = 2.2; ctx.stroke();
    // 冰裂纹与反光带
    ctx.strokeStyle = "rgba(238,252,255,0.58)"; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-radius * 0.5, -radius * 0.08); ctx.lineTo(-radius * 0.14, -radius * 0.22); ctx.lineTo(radius * 0.05, radius * 0.03); ctx.lineTo(radius * 0.36, -radius * 0.18); ctx.lineTo(radius * 0.58, radius * 0.08);
    ctx.moveTo(radius * 0.05, radius * 0.03); ctx.lineTo(radius * 0.15, radius * 0.32); ctx.lineTo(radius * 0.42, radius * 0.4); ctx.stroke();
    // 高光斜纹
    for (var glint = 0; glint < 4; glint += 1) {
      var gx = -radius * 0.52 + glint * radius * 0.24;
      var grad = ctx.createLinearGradient(gx, -radius * 0.3, gx + 36, radius * 0.1);
      grad.addColorStop(0, "rgba(255,255,255,0)"); grad.addColorStop(0.5, "rgba(244,254,255,0.30)"); grad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.strokeStyle = grad; ctx.lineWidth = 4 + glint; ctx.beginPath(); ctx.moveTo(gx, -radius * 0.26); ctx.lineTo(gx + 32, radius * 0.08); ctx.stroke();
    }
    // 雪边碎晶
    for (var crystal = 0; crystal < 8; crystal += 1) {
      var ca = crystal * 0.78 + 0.4;
      var cr = radius * (0.8 + hash(crystal, 4, 5102) * 0.08);
      ctx.strokeStyle = "rgba(245,254,255,0.58)"; ctx.lineWidth = 1.2;
      var cx = Math.cos(ca) * cr, cy = Math.sin(ca) * cr * 0.66;
      ctx.beginPath(); ctx.moveTo(cx - 3, cy); ctx.lineTo(cx + 3, cy); ctx.moveTo(cx, cy - 3); ctx.lineTo(cx, cy + 3); ctx.stroke();
    }
    ctx.restore();
    stateRing(ctx, trap.x, trap.y, radius, broken ? "broken" : "idle", ICE, time, 0.72);
  }

  function drawIcicle(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var warning = state === "warning";
    groundShadow(ctx, trap.x, trap.y, 24, 10, 0.32);
    groundGlow(ctx, trap.x, trap.y, 34, ICE, broken ? 0.01 : 0.06);
    ctx.save(); ctx.fillStyle = broken ? "rgba(100,115,120,0.3)" : "rgba(190,235,248,0.28)";
    ctx.beginPath(); ctx.ellipse(trap.x, trap.y + 1, 21, 9, 0.05, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = "rgba(235,252,255,0.42)"; ctx.lineWidth = 1.2; ctx.stroke(); ctx.restore();
    if (warning) {
      var tx = trap.targetX === undefined ? trap.x : trap.targetX;
      var ty = trap.targetY === undefined ? trap.y : trap.targetY;
      groundGlow(ctx, tx, ty, (def.radius || 45) * 1.08, ICE, 0.11);
      stateRing(ctx, tx, ty, def.radius || 45, "warning", ICE, time);
      var progress = clamp(1 - (trap.warningTimer || 0) / Math.max(0.01, def.warning || 0.8), 0, 1);
      billboardAt(ctx, tx, ty, function (g) {
        g.save(); g.translate(0, -26 - (1 - progress) * 42); g.rotate(0.15);
        var grad = g.createLinearGradient(-5, 0, 5, 0); grad.addColorStop(0, "rgba(246,254,255,0.96)"); grad.addColorStop(0.5, "rgba(147,222,250,0.9)"); grad.addColorStop(1, "rgba(63,144,190,0.9)");
        g.fillStyle = grad; g.strokeStyle = "rgba(231,250,255,0.76)"; g.lineWidth = 1.1;
        g.beginPath(); g.moveTo(0, -15); g.lineTo(6, -2); g.lineTo(2, 14); g.lineTo(-5, 12); g.lineTo(-7, -2); g.closePath(); g.fill(); g.stroke(); g.restore();
      });
    }
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        g.fillStyle = "rgba(156,208,229,0.5)"; g.strokeStyle = "rgba(233,251,255,0.48)"; g.lineWidth = 1.1;
        g.beginPath(); g.moveTo(-14, 0); g.lineTo(-6, -10); g.lineTo(4, -4); g.lineTo(15, -11); g.lineTo(19, 0); g.closePath(); g.fill(); g.stroke();
        return;
      }
      // 悬挂冰锥群
      var spikes = [[-12, -47, 11], [1, -72, 15], [12, -51, 10], [-3, -43, 8]];
      spikes.forEach(function (spike, index) {
        var grad = g.createLinearGradient(spike[0] - spike[2], 0, spike[0] + spike[2], 0);
        grad.addColorStop(0, "rgba(242,253,255,0.95)"); grad.addColorStop(0.38, "rgba(167,228,250,0.9)"); grad.addColorStop(0.78, "rgba(81,164,205,0.88)"); grad.addColorStop(1, "rgba(33,100,141,0.9)");
        g.fillStyle = grad; g.strokeStyle = "rgba(234,251,255,0.7)"; g.lineWidth = 1.3;
        g.beginPath(); g.moveTo(spike[0] - spike[2] * 0.52, -52); g.lineTo(spike[0] + spike[2] * 0.52, -52); g.lineTo(spike[0] + spike[2] * 0.28, spike[1] * 0.7 - 10); g.lineTo(spike[0], spike[1] * 0.4); g.lineTo(spike[0] - spike[2] * 0.3, spike[1] * 0.7 - 10); g.closePath(); g.fill(); g.stroke();
        g.strokeStyle = "rgba(255,255,255,0.6)"; g.lineWidth = 1.2; g.beginPath(); g.moveTo(spike[0] - spike[2] * 0.16, -48); g.lineTo(spike[0] - spike[2] * 0.05, spike[1] * 0.68 - 8); g.stroke();
      });
      // 顶部岩座 / 冰霜
      g.fillStyle = "#58717d"; g.strokeStyle = "rgba(225,247,252,0.52)"; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(-22, -50); g.lineTo(-14, -61); g.lineTo(13, -62); g.lineTo(22, -52); g.lineTo(12, -47); g.lineTo(-12, -47); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = "rgba(235,250,253,0.56)"; g.beginPath(); g.ellipse(-4, -59, 15, 4, 0, 0, Math.PI * 2); g.fill();
      // 缓慢滴落的水珠
      var phase = (time * 0.4) % 1;
      g.fillStyle = "rgba(224,249,255," + (0.4 + (1 - phase) * 0.4).toFixed(3) + ")"; g.beginPath(); g.arc(0, -12 + phase * 18, 2, 2.8, 0, Math.PI * 2); g.fill();
    });
  }

  function drawHeater(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var warm = Boolean(game && game.fieldWinterActive);
    var intensity = warm ? 1 : 0.55;
    groundShadow(ctx, trap.x, trap.y, 28, 11, 0.42);
    groundGlow(ctx, trap.x, trap.y, (def.radius || 80) * 0.9, [255, 158, 82], broken ? 0.02 : 0.08 * intensity);
    if (broken) stateRing(ctx, trap.x, trap.y, 42, "broken", [255, 168, 108], time);
    // 地面余温环
    if (!broken) {
      ctx.save(); ctx.strokeStyle = "rgba(255,176,108," + (0.2 * intensity + Math.sin(time * 3) * 0.05).toFixed(3) + ")"; ctx.lineWidth = 2; ctx.setLineDash([5, 7]); ctx.lineDashOffset = -time * 8;
      ctx.beginPath(); ctx.arc(trap.x, trap.y, 38 + Math.sin(time * 2) * 3, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); ctx.restore();
    }
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        g.fillStyle = "#3a302c"; g.strokeStyle = "#776358"; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(-20, 0); g.lineTo(-15, -17); g.lineTo(-3, -10); g.lineTo(8, -21); g.lineTo(17, -9); g.lineTo(23, 0); g.lineTo(8, 5); g.lineTo(-9, 5); g.closePath(); g.fill(); g.stroke();
        return;
      }
      // 铸铁取暖炉：圆筒 + 炉门 + 烟囱 + 雪帽
      var body = g.createLinearGradient(-17, 0, 18, 0);
      body.addColorStop(0, "#9a705b"); body.addColorStop(0.36, "#68473c"); body.addColorStop(0.75, "#3d2b29"); body.addColorStop(1, "#211c20");
      g.fillStyle = body; g.strokeStyle = "rgba(235,185,136,0.46)"; g.lineWidth = 1.7;
      roundedRectPath(g, -16, -39, 32, 36, 4); g.fill(); g.stroke();
      g.fillStyle = "rgba(14,10,10,0.72)"; g.fillRect(-13, -33, 26, 3.2); g.fillRect(-13, -12, 26, 3.2);
      // 炉门火光
      g.fillStyle = "rgba(255,154,73," + (0.72 + 0.2 * intensity + Math.sin(time * 6) * 0.08).toFixed(3) + ")";
      g.shadowColor = "#ff8d45"; g.shadowBlur = 15 * intensity;
      roundedRectPath(g, -9, -26, 18, 12, 2); g.fill(); g.shadowBlur = 0;
      g.strokeStyle = "rgba(38,25,21,0.92)"; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(-9, -20); g.lineTo(9, -20); g.moveTo(-1, -26); g.lineTo(-1, -14); g.stroke();
      // 烟囱
      g.fillStyle = "#443b39"; g.strokeStyle = "rgba(224,174,128,0.42)"; g.lineWidth = 1.4;
      g.fillRect(-4.5, -58, 9, 19); g.strokeRect(-4.5, -58, 9, 19);
      g.fillStyle = "rgba(235,249,253,0.64)"; g.beginPath(); g.ellipse(0, -58, 10, 4, 0, 0, Math.PI * 2); g.fill();
      // 侧把手
      g.strokeStyle = "rgba(24,23,23,0.88)"; g.lineWidth = 2.2; g.beginPath(); g.moveTo(16, -29); g.lineTo(23, -29); g.lineTo(23, -14); g.lineTo(16, -14); g.stroke();
      // 顶部积雪
      g.fillStyle = "rgba(231,248,252,0.58)"; g.beginPath(); g.ellipse(-10, -39, 12, 4, 0.1, 0, Math.PI * 2); g.fill();
      // 热浪
      g.strokeStyle = "rgba(255,183,119," + (0.28 * intensity).toFixed(3) + ")"; g.lineWidth = 1.8;
      for (var wave = 0; wave < 3; wave += 1) {
        var wy = -63 - ((time * 22 + wave * 14) % 28);
        g.beginPath(); g.moveTo(-14 + wave * 11, wy); g.bezierCurveTo(-7 + wave * 11, wy - 6, 5 + wave * 11, wy + 6, 12 + wave * 11, wy - 2); g.stroke();
      }
    });
  }



  var TRAP_PAINTERS = {
    electromagneticField: drawElectromagneticField,
    electromagneticBarrier: drawElectromagneticBarrier,
    highVoltageCapacitor: drawHighVoltageCapacitor,
    proximityMine: drawProximityMine,
    magneticConveyor: drawMagneticConveyor,
    droneStation: drawDroneStation,
    fallingTile: drawFallingTile,
    poisonArrowWall: drawPoisonArrowWall,
    stonePendulum: drawStonePendulum,
    rollingStone: drawRollingStone,
    sacredBrazier: drawSacredBrazier,
    sacrificeAltar: drawSacrificeAltar,
    resurrectionAltar: drawResurrectionAltar,
    sarcophagus: drawSarcophagus,
    quicksand: drawQuicksand,
    spikeTrap: drawSpikeTrap,
    gasBarrel: drawGasBarrel,
    poisonPool: drawPoisonPool,
    acidDrip: drawAcidDrip,
    gasVent: drawGasVent,
    explosiveBarrel: drawExplosiveBarrel,
    thunderCloud: drawThunderCloud,
    whirlpool: drawWhirlpool,
    windZone: drawWindZone,
    icePatch: drawIcePatch,
    icicle: drawIcicle,
    heater: drawHeater
  };
  S.trapPainters = TRAP_PAINTERS;

  function drawAllTraps(game, context) {
    if (!game || !context) { return; }
    var traps = game.traps || [];
    var elapsed = game.elapsed || 0;
    for (var index = 0; index < traps.length; index += 1) {
      var trap = traps[index];
      if (!trap.alive && !trap.broken) { continue; }
      var definition = TankGame.ReworkConfig && TankGame.ReworkConfig.traps && TankGame.ReworkConfig.traps[trap.type];
      if (!definition && TankGame.ReworkRules && TankGame.ReworkRules.getTrapDefinition) {
        definition = TankGame.ReworkRules.getTrapDefinition(trap.type);
      }
      if (!definition) { continue; }
      var painter = TRAP_PAINTERS[trap.type];
      if (!painter) { continue; }
      var disabled = trap.disabledTimer > 0 || trap.broken;
      var state = visualState(trap, disabled);
      var env = definition.environmentId || (game.worldMap && game.worldMap.environmentId) || "futureTech";
      context.save();
      if (trap.hitFlash > 0) { context.globalAlpha = 0.86; }
      try {
        painter(context, trap, definition, state, elapsed, env, paletteFor(definition), game);
      } catch (error) {
        S.lastTrapError = { type: trap.type, message: String(error && error.message || error) };
      }
      context.restore();
    }
  }

  // 接管绘制入口：保留 rework-traps.js 的原始 drawTraps 作为回退。
  if (TankGame.Game && TankGame.Game.prototype) {
    TankGame.Game.prototype.drawTraps = function (context) { drawAllTraps(this, context); };
  }
})(window);
