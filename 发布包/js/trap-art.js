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

  // 2026-12-27 M2 重画：电磁场 = 六线圈柱阵列 + 中心桅杆浮环 + 激活时的场 dome。
  // 只改绘制；周期 / 伤害 / 供电判定仍在 rework-traps.js。
  function drawElectromagneticField(ctx, trap, def, state, time, env, p, game) {
    var active = state === "active";
    var warning = state === "warning";
    var broken = state === "broken";
    var radius = def.radius || 110;
    groundGlow(ctx, trap.x, trap.y, radius, active ? CYAN : (warning ? AMBER : [80, 126, 144]), active ? 0.20 : (warning ? 0.10 : 0.05));
    stateRing(ctx, trap.x, trap.y, radius, state, CYAN, time);
    ctx.save();
    ctx.strokeStyle = active ? rgba(CYAN, 0.75) : (warning ? rgba(AMBER, 0.6) : "rgba(130,189,204,0.34)");
    ctx.lineWidth = active ? 3 : 2;
    ctx.beginPath(); ctx.ellipse(trap.x, trap.y, radius * 0.68, radius * 0.68, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    // 六向线圈柱：接地阴影 + 短柱 + 三层线圈 + 顶端灯
    for (var node = 0; node < 6; node += 1) {
      var angle = node * Math.PI / 3 + (active ? time * 0.5 : 0);
      var nx = trap.x + Math.cos(angle) * radius * 0.68;
      var ny = trap.y + Math.sin(angle) * radius * 0.68;
      groundShadow(ctx, nx, ny, 7, 3, 0.42);
      ctx.save();
      ctx.translate(nx, ny);
      ctx.fillStyle = broken ? "#3a4244" : (active ? "#7fc4d4" : (warning ? "#c9a86a" : "#5b7a84"));
      ctx.strokeStyle = "rgba(8,16,19,0.8)";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-3.5, 0); ctx.lineTo(-2.5, -14); ctx.lineTo(2.5, -14); ctx.lineTo(3.5, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      for (var coil = 0; coil < 3; coil += 1) {
        ctx.strokeStyle = broken ? "rgba(120,120,120,0.5)" : rgba(active ? CYAN : (warning ? AMBER : [120, 170, 185]), 0.75);
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.ellipse(0, -5 - coil * 4, 4.5, 1.6, 0, 0, Math.PI * 2); ctx.stroke();
      }
      var lampOn = !broken && (active || warning || Math.sin(time * 2 + node) > 0.4);
      ctx.fillStyle = broken ? "#5a5f5e" : (active ? "#d9fbff" : (warning ? "#ffe6ad" : "rgba(145,203,217,0.7)"));
      if (lampOn) { ctx.shadowColor = active ? "#69dcff" : "#ffd166"; ctx.shadowBlur = 8; }
      ctx.beginPath(); ctx.arc(0, -16, active ? 3 : 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.restore();
      if (active) {
        electricArc(ctx, nx, ny - 14, trap.x, trap.y - 10, Math.floor(time * 16) + node * 5, "rgba(212,251,255,0.8)", 1.8);
      }
    }
    // 激活时的贴地场 dome
    if (active) {
      ctx.save();
      var dome = ctx.createRadialGradient(trap.x, trap.y - 18, 8, trap.x, trap.y - 18, radius * 0.9);
      dome.addColorStop(0, "rgba(150,240,255,0.16)");
      dome.addColorStop(0.7, "rgba(90,210,240,0.08)");
      dome.addColorStop(1, "rgba(90,210,240,0)");
      ctx.fillStyle = dome;
      ctx.beginPath(); ctx.ellipse(trap.x, trap.y - 12, radius * 0.86, radius * 0.6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    // 中心桅杆 + 浮空聚焦环
    billboardAt(ctx, trap.x, trap.y, function (g) {
      g.fillStyle = "rgba(2,8,11,0.82)";
      g.beginPath(); g.ellipse(0, 2, 16, 6, 0, 0, Math.PI * 2); g.fill();
      var mast = g.createLinearGradient(-5, 0, 6, 0);
      mast.addColorStop(0, broken ? "#4a5252" : "#6f8d94");
      mast.addColorStop(1, broken ? "#2c3333" : "#22424b");
      g.fillStyle = mast;
      g.strokeStyle = rgba(broken ? [120, 120, 120] : CYAN, 0.5);
      g.lineWidth = 1.3;
      g.beginPath(); g.moveTo(-5, 0); g.lineTo(-3, -20); g.lineTo(3, -20); g.lineTo(5, 0); g.closePath(); g.fill(); g.stroke();
      var ringY = -26 + (broken ? 4 : Math.sin(time * 2.2) * 2);
      g.strokeStyle = broken ? "rgba(110,110,110,0.5)" : (active ? "rgba(216,251,255,0.95)" : (warning ? "rgba(255,223,153,0.8)" : "rgba(140,190,205,0.55)"));
      g.lineWidth = active ? 3 : 2;
      if (active) { g.shadowColor = "#69dcff"; g.shadowBlur = 10; }
      g.beginPath(); g.ellipse(0, ringY, 10, 4, 0, 0, Math.PI * 2); g.stroke();
      g.shadowBlur = 0;
      if (warning) {
        g.strokeStyle = "rgba(255,213,127,0.6)";
        g.lineWidth = 1.6;
        g.setLineDash([5, 5]);
        g.lineDashOffset = time * 18;
        g.beginPath(); g.ellipse(0, ringY, 14, 5.5, 0, 0, Math.PI * 2); g.stroke();
        g.setLineDash([]);
      }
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

  // 2026-12-27 M2 重画：高压电容箱 = 钢橇底座 + 三只瓷绝缘电容罐 + 顶部铜母线。
  // 电荷观察窗按待机 / 预警 / 激活换色；破坏态中罐裂开、母线下垂、冒烟。
  function drawHighVoltageCapacitor(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var warning = state === "warning";
    var active = state === "active";
    var color = broken ? [120, 112, 102] : (warning ? AMBER : (active ? CYAN : [116, 198, 214]));
    groundShadow(ctx, trap.x, trap.y, 42, 16, 0.46);
    groundGlow(ctx, trap.x, trap.y, active ? 84 : 50, color, broken ? 0.02 : (active ? 0.26 : (warning ? 0.13 : 0.06)));
    stateRing(ctx, trap.x, trap.y, 36, state, color, time);
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        // 焦黑橇座 + 裂开的中罐 + 歪斜母线 + 烟
        g.save();
        g.rotate(-0.06);
        g.fillStyle = "#202424"; g.strokeStyle = "#57534e"; g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(-32, 3); g.lineTo(-27, -8); g.lineTo(27, -8); g.lineTo(32, 3); g.lineTo(22, 7); g.lineTo(-22, 7); g.closePath(); g.fill(); g.stroke();
        g.fillStyle = "rgba(10,9,8,0.6)"; g.beginPath(); g.ellipse(2, 2, 24, 6, 0, 0, Math.PI * 2); g.fill();
        // 左 / 右罐歪倒
        g.save(); g.translate(-19, -6); g.rotate(0.5);
        g.fillStyle = "#3c4a4a"; g.strokeStyle = "#6b675f"; g.lineWidth = 1.3;
        roundedRectPath(g, -7, -26, 14, 26, 3); g.fill(); g.stroke();
        g.restore();
        g.save(); g.translate(19, -4); g.rotate(-0.7);
        g.fillStyle = "#384444"; g.strokeStyle = "#6b675f"; g.lineWidth = 1.3;
        roundedRectPath(g, -7, -24, 14, 24, 3); g.fill(); g.stroke();
        g.restore();
        // 中罐裂成两半
        g.save(); g.translate(-4, -8); g.rotate(0.22);
        g.fillStyle = "#2b3333"; g.strokeStyle = "#66625a"; g.lineWidth = 1.3;
        g.beginPath(); g.moveTo(-7, 0); g.lineTo(-6, -22); g.lineTo(0, -26); g.lineTo(1, 0); g.closePath(); g.fill(); g.stroke();
        g.restore();
        g.save(); g.translate(6, -6); g.rotate(-0.3);
        g.beginPath(); g.moveTo(-1, 0); g.lineTo(0, -24); g.lineTo(6, -21); g.lineTo(7, 0); g.closePath(); g.fill(); g.stroke();
        g.restore();
        // 下垂母线
        g.strokeStyle = "#7a5c36"; g.lineWidth = 2;
        g.beginPath(); g.moveTo(-19, -30); g.quadraticCurveTo(0, -14, 19, -26); g.stroke();
        for (var smoke = 0; smoke < 3; smoke += 1) {
          var ph = (time * 0.3 + smoke * 0.28) % 1;
          g.globalAlpha = (1 - ph) * 0.28; g.fillStyle = "#6e6a62";
          g.beginPath(); g.arc(-6 + Math.sin(time + smoke) * 5, -34 - ph * 32, 5 + ph * 8, 0, Math.PI * 2); g.fill();
        }
        g.globalAlpha = 1;
        g.restore();
        return;
      }
      // 钢橇底座（顶面 + 前侧面厚度）
      g.fillStyle = "#0c1619";
      g.beginPath(); g.moveTo(-34, 5); g.lineTo(-30, -7); g.lineTo(30, -7); g.lineTo(34, 5); g.lineTo(24, 9); g.lineTo(-24, 9); g.closePath(); g.fill();
      var skid = g.createLinearGradient(0, -9, 0, 9);
      skid.addColorStop(0, rgba(mix(p.mid, p.light, 0.5), 1));
      skid.addColorStop(1, rgba(p.dark, 1));
      g.fillStyle = skid;
      g.strokeStyle = rgba(p.hi, 0.5);
      g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(-31, 3); g.lineTo(-27, -8); g.lineTo(27, -8); g.lineTo(31, 3); g.lineTo(22, 6); g.lineTo(-22, 6); g.closePath(); g.fill(); g.stroke();
      hazardStrip(g, -22, -3, 44, 6, AMBER, 0.5, 8);
      drawBolt(g, -27, 1, 2, "rgba(2,8,11,0.82)", "rgba(204,234,231,0.4)");
      drawBolt(g, 27, 1, 2, "rgba(2,8,11,0.82)", "rgba(204,234,231,0.4)");
      // 三只电容罐
      [-19, 0, 19].forEach(function (cx, idx) {
        var canTop = -44 - (idx === 1 ? 5 : 0);
        var canH = -8 - canTop;
        var can = g.createLinearGradient(cx - 8, 0, cx + 8, 0);
        can.addColorStop(0, "#93a8a5");
        can.addColorStop(0.45, "#54676a");
        can.addColorStop(1, "#1f3339");
        g.fillStyle = can;
        g.strokeStyle = "rgba(190,220,215,0.4)";
        g.lineWidth = 1.2;
        roundedRectPath(g, cx - 8, canTop, 16, canH, 3);
        g.fill(); g.stroke();
        for (var rib = 0; rib < 3; rib += 1) {
          g.fillStyle = "rgba(214,236,230,0.2)";
          g.fillRect(cx - 8, canTop + 9 + rib * 9, 16, 2.2);
        }
        // 电荷观察窗
        g.fillStyle = "rgba(4,12,15,0.85)";
        g.fillRect(cx - 4.5, canTop + 6, 9, canH - 12);
        var charge = active ? 0.95 : (warning ? 0.4 + Math.sin(time * 7 + idx * 2.1) * 0.22 : 0.26);
        var winH = canH - 14;
        g.fillStyle = rgba(color, 0.35 + charge * 0.6);
        g.fillRect(cx - 3, canTop + 7 + winH * (1 - charge), 6, winH * charge);
        // 罐顶金属帽
        g.fillStyle = "#31464a";
        g.strokeStyle = rgba(color, 0.6);
        g.lineWidth = 1.2;
        g.beginPath(); g.ellipse(cx, canTop, 8, 3, 0, 0, Math.PI * 2); g.fill(); g.stroke();
      });
      // 顶部铜母线 + 三个弧形端子球
      g.strokeStyle = "#a97e46";
      g.lineWidth = 2.4;
      g.beginPath(); g.moveTo(-19, -49); g.lineTo(0, -54); g.lineTo(19, -49); g.stroke();
      [-19, 0, 19].forEach(function (cx, idx) {
        var ty = idx === 1 ? -54 : -49;
        g.fillStyle = "#c98f4e";
        g.beginPath(); g.arc(cx, ty, 2.6, 0, Math.PI * 2); g.fill();
      });
      // 状态灯 + 侧电缆
      g.fillStyle = warning ? "rgba(255,209,102,0.95)" : rgba(color, 0.8);
      g.beginPath(); g.arc(0, -14, 2.4, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(5,14,17,0.9)";
      g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(27, -4); g.bezierCurveTo(38, -6, 36, 4, 38, 8); g.moveTo(-27, -4); g.bezierCurveTo(-38, -6, -36, 4, -38, 8); g.stroke();
      // 预警 / 激活：端子球之间跳弧
      if (warning || active) {
        var arcs = active ? 4 : 2;
        for (var a = 0; a < arcs; a += 1) {
          var from = (a % 3) - 1;
          var to = ((a + 1) % 3) - 1;
          if (from === to) { to = from + 1; }
          electricArc(g, from * 19, (from === 0 ? -54 : -49), to * 19, (to === 0 ? -54 : -49), Math.floor(time * 18) + a * 9,
            active ? "rgba(218,253,255,0.9)" : "rgba(255,223,142,0.78)", active ? 2 : 1.4);
        }
        if (active) {
          g.strokeStyle = "rgba(214,252,255,0.7)";
          g.lineWidth = 2.2;
          g.beginPath(); g.ellipse(0, -52, 26 + Math.sin(time * 5) * 2, 9, 0, 0, Math.PI * 2); g.stroke();
        }
      }
    });
  }

  // 2026-12-27 M2 重画：感应地雷 = 三脚支架 + 鼓形金属壳 + 压力盘 + 引信指示灯。
  // 待机给弱触发环；预警红闪 + 爆心扩散环；破坏态为焦黑坑 + 弹片 + 歪盖 + 余烟。
  function drawProximityMine(ctx, trap, def, state, time, env, p, game) {
    var warning = state === "warning";
    var broken = state === "broken";
    var active = state === "active";
    var trigger = def.triggerRadius || 70;
    var blast = def.explosionRadius || 100;
    if (broken) {
      groundShadow(ctx, trap.x, trap.y, 26, 11, 0.4);
      ctx.save();
      ctx.translate(trap.x, trap.y);
      var scorch = ctx.createRadialGradient(0, 0, 2, 0, 0, 30);
      scorch.addColorStop(0, "rgba(8,6,4,0.85)");
      scorch.addColorStop(0.7, "rgba(24,16,10,0.5)");
      scorch.addColorStop(1, "rgba(24,16,10,0)");
      ctx.fillStyle = scorch;
      ctx.beginPath(); ctx.ellipse(0, 0, 30, 15, 0, 0, Math.PI * 2); ctx.fill();
      for (var chunk = 0; chunk < 6; chunk += 1) {
        var ca = chunk * 1.05 + 0.4;
        var cr = 14 + hash(chunk, trap.column || 0, 4101) * 12;
        ctx.save();
        ctx.translate(Math.cos(ca) * cr, Math.sin(ca) * cr * 0.5);
        ctx.rotate(ca * 1.7);
        ctx.fillStyle = chunk % 2 ? "#3a4240" : "#242c2b";
        ctx.strokeStyle = "rgba(150,160,150,0.35)";
        ctx.lineWidth = 1;
        ctx.fillRect(-4, -2.5, 8, 5);
        ctx.strokeRect(-4, -2.5, 8, 5);
        ctx.restore();
      }
      ctx.save();
      ctx.translate(-7, -4);
      ctx.rotate(-0.5);
      ctx.fillStyle = "#2c3634";
      ctx.strokeStyle = "rgba(190,200,190,0.4)";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(0, 0, 12, 6, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
      for (var smoke = 0; smoke < 3; smoke += 1) {
        var ph = (time * 0.3 + smoke * 0.31) % 1;
        ctx.globalAlpha = (1 - ph) * 0.22;
        ctx.fillStyle = "#6e6a62";
        ctx.beginPath(); ctx.arc(4 + Math.sin(time + smoke) * 4, -10 - ph * 26, 4 + ph * 7, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.restore();
      return;
    }
    groundGlow(ctx, trap.x, trap.y, warning ? blast : trigger * 0.8, warning ? RED : AMBER, warning ? 0.14 : 0.05);
    if (warning) {
      stateRing(ctx, trap.x, trap.y, blast, "warning", RED, time);
      stateRing(ctx, trap.x, trap.y, blast * (0.34 + ((time * 1.2) % 1) * 0.66), "active", RED, time, 0.5);
    } else {
      stateRing(ctx, trap.x, trap.y, trigger, "idle", AMBER, time, 0.8);
    }
    if (active) {
      groundGlow(ctx, trap.x, trap.y, blast, WHITE, 0.3);
    }
    groundShadow(ctx, trap.x, trap.y, 22, 9, 0.5);
    ctx.save();
    ctx.translate(trap.x, trap.y);
    if (warning) { ctx.translate(Math.sin(time * 42) * 0.8, 0); }
    // 三脚支架
    ctx.strokeStyle = "#39443f";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    [[-15, 7], [15, 7], [0, 10]].forEach(function (leg) {
      ctx.beginPath(); ctx.moveTo(leg[0] * 0.35, -2); ctx.lineTo(leg[0], leg[1]); ctx.stroke();
    });
    // 鼓形金属壳
    var shell = ctx.createLinearGradient(-18, -14, 16, 10);
    shell.addColorStop(0, "#77837f");
    shell.addColorStop(0.45, "#414f4d");
    shell.addColorStop(1, "#141f22");
    ctx.fillStyle = shell;
    ctx.strokeStyle = warning ? "rgba(255,138,116,0.95)" : "rgba(205,205,165,0.6)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, 18, 11, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // 压力盘 + 防滑纹
    ctx.fillStyle = "#22302f";
    ctx.beginPath(); ctx.ellipse(0, -3, 11, 6.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(150,175,165,0.5)";
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(0, -3, 11, 6.5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = "rgba(120,140,132,0.4)";
    ctx.lineWidth = 1;
    for (var groove = 0; groove < 3; groove += 1) {
      ctx.beginPath(); ctx.moveTo(-8 + groove * 6, -6); ctx.lineTo(-5 + groove * 6, 0); ctx.stroke();
    }
    // 引信指示灯
    var blink = warning ? (Math.floor(time * 9) % 2 === 0) : (Math.sin(time * 3.1) > 0.2);
    ctx.fillStyle = warning && blink ? "#ffb4a2" : (blink ? "#ffd166" : "#8e5b2c");
    ctx.shadowColor = warning ? "#ff5b4f" : "#ffb347";
    ctx.shadowBlur = warning && blink ? 16 : 6;
    ctx.beginPath(); ctx.ellipse(0, -4, 4.2, 2.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    // 边缘磨损高光
    ctx.fillStyle = "rgba(255,241,197,0.5)";
    ctx.beginPath(); ctx.ellipse(-6, -8, 4.5, 1.5, -0.2, 0, Math.PI * 2); ctx.fill();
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

  // 2026-12-27 M2 重画：无人机站点 = 八角起降坪（厚度 + 六边标记 + 四角灯）+
  // 充电桅杆 / 对接臂 + 停靠无人机；激活态机库空、发射环亮；破坏态坪裂、桅杆歪、冒烟。
  function drawDroneStation(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var warning = state === "warning";
    var active = state === "active";
    var color = broken ? [120, 120, 120] : (env === "futureTech" ? CYAN : p.accent);
    groundGlow(ctx, trap.x, trap.y, def.hitRadius * 2.4, color, broken ? 0.02 : (active ? 0.2 : 0.1));
    stateRing(ctx, trap.x, trap.y, def.hitRadius + 10, broken ? "broken" : (active ? "active" : "idle"), color, time, 0.62);
    groundShadow(ctx, trap.x, trap.y, 40, 16, 0.44);
    var padPts = [];
    for (var pi = 0; pi < 8; pi += 1) {
      var pa = pi * Math.PI / 4 + Math.PI / 8;
      padPts.push([Math.cos(pa) * 32, Math.sin(pa) * 11]);
    }
    billboardAt(ctx, trap.x, trap.y, function (g) {
      // 坪侧厚度 + 顶面
      g.fillStyle = "#0a1417";
      g.beginPath();
      padPts.forEach(function (pt, idx) { if (idx === 0) { g.moveTo(pt[0], pt[1] + 5); } else { g.lineTo(pt[0], pt[1] + 5); } });
      g.closePath(); g.fill();
      var pad = g.createLinearGradient(0, -12, 0, 12);
      pad.addColorStop(0, broken ? "#3a4243" : (active ? "#2c565e" : "#23434a"));
      pad.addColorStop(1, broken ? "#20282a" : "#132b31");
      g.fillStyle = pad;
      g.strokeStyle = rgba(color, broken ? 0.3 : 0.6);
      g.lineWidth = 1.6;
      g.beginPath();
      padPts.forEach(function (pt, idx) { if (idx === 0) { g.moveTo(pt[0], pt[1]); } else { g.lineTo(pt[0], pt[1]); } });
      g.closePath(); g.fill(); g.stroke();
      // 六边起降标记
      g.strokeStyle = rgba(color, broken ? 0.25 : 0.5);
      g.lineWidth = 1.4;
      g.beginPath();
      for (var h = 0; h < 6; h += 1) {
        var ha = h * Math.PI / 3;
        var hx = Math.cos(ha) * 14, hy = Math.sin(ha) * 5.5;
        if (h === 0) { g.moveTo(hx, hy); } else { g.lineTo(hx, hy); }
      }
      g.closePath(); g.stroke();
      // 四角起降灯
      [[-24, -6], [24, -6], [-24, 6], [24, 6]].forEach(function (lp, li) {
        var on = !broken && (active || (warning && Math.floor(time * 6 + li) % 2 === 0) || (!warning && !active && Math.sin(time * 3 + li * 1.7) > 0.3));
        g.fillStyle = broken ? "#565b5a" : (warning ? "#ffd166" : (active ? "#8ff2ff" : "rgba(110,160,170,0.6)"));
        if (on) { g.shadowColor = warning ? "#ffd166" : "#69dcff"; g.shadowBlur = 7; }
        g.beginPath(); g.arc(lp[0], lp[1], 2.2, 0, Math.PI * 2); g.fill();
        g.shadowBlur = 0;
      });
      // 充电桅杆 + 对接臂 + 天线（破坏态整体歪斜）
      g.save();
      if (broken) { g.rotate(-0.16); g.translate(0, 3); }
      var mastGrad = g.createLinearGradient(-7, 0, 8, 0);
      mastGrad.addColorStop(0, broken ? "#4b5352" : "#5d8286");
      mastGrad.addColorStop(1, broken ? "#2b3232" : "#16303a");
      g.fillStyle = mastGrad;
      g.strokeStyle = rgba(color, broken ? 0.3 : 0.55);
      g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(-7, -2); g.lineTo(-4, -38); g.lineTo(4, -38); g.lineTo(7, -2); g.closePath(); g.fill(); g.stroke();
      g.strokeStyle = broken ? "#555" : "#6e9294";
      g.lineWidth = 3;
      g.beginPath(); g.moveTo(5, -28); g.lineTo(20, -33); g.lineTo(24, -27); g.stroke();
      g.fillStyle = broken ? "#666" : rgba(color, 0.85);
      if (!broken) { g.shadowColor = rgba(color, 1); g.shadowBlur = 8; }
      g.beginPath(); g.arc(24, -26, 3.2, 0, Math.PI * 2); g.fill();
      g.shadowBlur = 0;
      g.strokeStyle = broken ? "#555" : "#91b6b8";
      g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(-4, -38); g.lineTo(-6, -52); g.stroke();
      g.fillStyle = broken ? "#666" : (warning ? "#ffd166" : rgba(color, 0.95));
      if (!broken) { g.shadowColor = rgba(color, 1); g.shadowBlur = 8; }
      g.beginPath(); g.arc(-6, -53, 2.2 + (warning ? Math.sin(time * 8) * 0.6 : 0), 0, Math.PI * 2); g.fill();
      g.shadowBlur = 0;
      // 停靠的无人机（激活态 = 已起飞，对接臂空）
      if (!broken && !active) {
        g.save();
        g.translate(24, -30);
        if (warning) { g.translate(Math.sin(time * 40) * 0.7, Math.cos(time * 37) * 0.5); }
        g.fillStyle = "#192a2d";
        g.strokeStyle = "#8ac6c9";
        g.lineWidth = 1.3;
        g.beginPath(); g.ellipse(0, 0, 7, 3.6, 0, 0, Math.PI * 2); g.fill(); g.stroke();
        g.strokeStyle = warning ? "rgba(214,252,255,0.85)" : "rgba(138,198,201,0.7)";
        g.lineWidth = warning ? 1.6 : 1.2;
        [-1, 1].forEach(function (side) {
          g.beginPath();
          if (warning) { g.ellipse(side * 8, -2, 6, 1.6, 0, 0, Math.PI * 2); }
          else { g.moveTo(side * 5, -1); g.lineTo(side * 11, -4); }
          g.stroke();
        });
        g.fillStyle = rgba(color, 0.9);
        g.beginPath(); g.arc(0, -1, 1.8, 0, Math.PI * 2); g.fill();
        g.restore();
      }
      if (active) {
        g.strokeStyle = "rgba(150,240,255,0.7)";
        g.lineWidth = 2;
        g.beginPath(); g.ellipse(24, -26, 8 + Math.sin(time * 6) * 2, 4, 0, 0, Math.PI * 2); g.stroke();
      }
      g.restore();
      // 破坏态：坪面裂纹 + 余烟
      if (broken) {
        g.strokeStyle = "rgba(10,10,10,0.8)";
        g.lineWidth = 1.4;
        g.beginPath(); g.moveTo(-16, -3); g.lineTo(-5, 2); g.lineTo(6, -2); g.lineTo(15, 4); g.stroke();
        for (var smoke = 0; smoke < 3; smoke += 1) {
          var ph = (time * 0.3 + smoke * 0.3) % 1;
          g.globalAlpha = (1 - ph) * 0.26;
          g.fillStyle = "#6e6a62";
          g.beginPath(); g.arc(18 + Math.sin(time + smoke) * 4, -30 - ph * 26, 4 + ph * 7, 0, Math.PI * 2); g.fill();
        }
        g.globalAlpha = 1;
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


  // ================================================================
  // 2026-12-28 M2.5 未来科技机关精修
  // 用户反馈「机关好廉价」。旧机关是 40~70px 的细线矢量图标，和场景精度不在一个层级；
  // 本段只改绘制：放大体量、补 2.5D 厚度 / 金属渐变 / 陶瓷绝缘子 / 铜母线 / 散热片 /
  // 警示条 / 磨损，并保持待机 / 预警 / 激活 / 破坏四态可读。
  // 触发、伤害、冷却、供电判定全部不动（仍在 rework-traps.js）。
  // ================================================================

  function ftHex(hex, alpha) {
    var value = parseInt(hex.slice(1), 16);
    return "rgba(" + ((value >> 16) & 255) + "," + ((value >> 8) & 255) + "," + (value & 255) + "," + alpha + ")";
  }

  function ftRadial(g, x, y, r, hex, alpha) {
    var gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, ftHex(hex, alpha));
    gr.addColorStop(0.5, ftHex(hex, alpha * 0.42));
    gr.addColorStop(1, ftHex(hex, 0));
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  function ftBolt(g, x, y, r) {
    g.fillStyle = "rgba(2,8,10,0.9)";
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(215,240,245,0.38)";
    g.beginPath();
    g.arc(x - r * 0.3, y - r * 0.34, Math.max(0.6, r * 0.42), 0, Math.PI * 2);
    g.fill();
  }

  // 通用特斯拉线圈塔：电磁场六柱 / 电磁栏杆两柱共用。
  // 基座（前立面 + 顶板）→ 立柱 → 玻璃能量芯 → 铜线圈 → 顶端等离子球。
  function ftCoilTower(g, height, width, baseWidth, color, alive, time, phase) {
    var hex = color === CYAN ? "#74e8ff" : (color === AMBER ? "#ffd166" : "#8c8c84");
    if (!alive) {
      g.fillStyle = "rgba(2,6,8,0.55)";
      g.beginPath();
      g.ellipse(0, 3, baseWidth * 0.6, 5, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#1b2324";
      roundedRectPath(g, -baseWidth / 2, -6, baseWidth, 14, 3);
      g.fill();
      g.strokeStyle = "#4a5250";
      g.lineWidth = 1.3;
      g.stroke();
      g.save();
      g.translate(0, -6);
      g.rotate(-0.32);
      g.fillStyle = "#2a3435";
      g.beginPath();
      g.moveTo(-width * 0.55, 0);
      g.lineTo(-width * 0.4, -height * 0.42);
      g.lineTo(-width * 0.05, -height * 0.52);
      g.lineTo(width * 0.2, -height * 0.3);
      g.lineTo(width * 0.55, 0);
      g.closePath();
      g.fill();
      g.strokeStyle = "#4c5654";
      g.lineWidth = 1.2;
      g.stroke();
      g.strokeStyle = "rgba(160,120,70,0.55)";
      g.lineWidth = 2;
      g.beginPath();
      g.ellipse(0, -height * 0.3, width * 0.8, width * 0.26, 0, 0, Math.PI);
      g.stroke();
      g.restore();
      g.fillStyle = "rgba(255,120,50,0.6)";
      g.beginPath();
      g.arc(-3, -8, 1.4, 0, Math.PI * 2);
      g.fill();
      return;
    }
    // 接地阴影
    g.fillStyle = "rgba(2,6,8,0.55)";
    g.beginPath();
    g.ellipse(0, 4, baseWidth * 0.64, 5.5, 0, 0, Math.PI * 2);
    g.fill();
    // 基座前立面
    var baseFront = g.createLinearGradient(0, -2, 0, 10);
    baseFront.addColorStop(0, "#3a555e");
    baseFront.addColorStop(0.5, "#1c3138");
    baseFront.addColorStop(1, "#071317");
    g.fillStyle = baseFront;
    roundedRectPath(g, -baseWidth / 2, -3, baseWidth, 13, 3);
    g.fill();
    g.strokeStyle = "rgba(2,8,10,0.9)";
    g.lineWidth = 1.4;
    g.stroke();
    hazardStrip(g, -baseWidth / 2 + 3, 5, baseWidth - 6, 3.4, AMBER, 0.5, 5);
    ftBolt(g, -baseWidth / 2 + 4, 1, 1.5);
    ftBolt(g, baseWidth / 2 - 4, 1, 1.5);
    // 基座顶板
    var baseTop = g.createLinearGradient(-baseWidth / 2, -14, baseWidth / 2, -2);
    baseTop.addColorStop(0, "#88a4ac");
    baseTop.addColorStop(0.45, "#48646d");
    baseTop.addColorStop(1, "#172b32");
    g.fillStyle = baseTop;
    roundedRectPath(g, -baseWidth / 2 + 1.5, -12, baseWidth - 3, 10, 3);
    g.fill();
    g.strokeStyle = "rgba(2,8,10,0.85)";
    g.lineWidth = 1.3;
    g.stroke();
    g.fillStyle = "rgba(220,246,250,0.28)";
    g.fillRect(-baseWidth / 2 + 4, -11.2, baseWidth - 8, 1.2);
    // 立柱
    var colTop = -height;
    var col = g.createLinearGradient(-width / 2, 0, width / 2, 0);
    col.addColorStop(0, "#b3cbd0");
    col.addColorStop(0.3, "#7a979f");
    col.addColorStop(0.62, "#3c5861");
    col.addColorStop(1, "#12252c");
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(-width * 0.58, -9);
    g.lineTo(-width * 0.38, colTop);
    g.lineTo(width * 0.38, colTop);
    g.lineTo(width * 0.58, -9);
    g.closePath();
    g.fill();
    g.strokeStyle = "rgba(2,8,10,0.9)";
    g.lineWidth = 1.5;
    g.stroke();
    // 玻璃能量芯
    g.save();
    g.shadowColor = hex;
    g.shadowBlur = 9;
    var tube = g.createLinearGradient(-width * 0.2, 0, width * 0.2, 0);
    tube.addColorStop(0, "#eefdff");
    tube.addColorStop(0.45, hex);
    tube.addColorStop(1, "#1a6377");
    g.fillStyle = tube;
    g.fillRect(-width * 0.16, colTop + 4, width * 0.32, Math.max(4, height - 16));
    g.restore();
    // 铜线圈
    for (var coil = 0; coil < 4; coil += 1) {
      var cy = -height + 9 + coil * ((height - 18) / 3);
      g.strokeStyle = "rgba(36,22,8,0.9)";
      g.lineWidth = 3.6;
      g.beginPath();
      g.ellipse(0, cy, width * 0.86, width * 0.3, 0, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = "#d6a35c";
      g.lineWidth = 2.2;
      g.beginPath();
      g.ellipse(0, cy, width * 0.86, width * 0.3, 0, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = "rgba(255,238,196,0.6)";
      g.lineWidth = 0.9;
      g.beginPath();
      g.ellipse(0, cy, width * 0.86, width * 0.3, 0, 0, Math.PI);
      g.stroke();
    }
    // 顶端等离子球
    var oy = -height - 6;
    ftRadial(g, 0, oy, 18, hex, 0.5);
    var orb = g.createRadialGradient(-2, oy - 2, 0.5, 0, oy, 6);
    orb.addColorStop(0, "#ffffff");
    orb.addColorStop(0.45, hex);
    orb.addColorStop(1, "#155468");
    g.fillStyle = orb;
    g.beginPath();
    g.arc(0, oy, 5.2, 0, Math.PI * 2);
    g.fill();
    if (Math.sin(time * 5 + phase) > -0.4) {
      g.strokeStyle = ftHex(hex, 0.75);
      g.lineWidth = 1.4;
      g.beginPath();
      g.ellipse(0, oy, 11 + Math.sin(time * 7 + phase) * 1.5, 3.4, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.save();
    g.shadowColor = hex;
    g.shadowBlur = 6;
    g.fillStyle = "#e9fdff";
    g.beginPath();
    g.arc(0, -height * 0.5, 1.6, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  // ---------------------------------------------------------------- 感应地雷（M2.5）
  function drawProximityMineM25(ctx, trap, def, state, time, env, p, game) {
    var warning = state === "warning";
    var broken = state === "broken";
    var active = state === "active";
    var trigger = def.triggerRadius || 70;
    var blast = def.explosionRadius || 100;
    if (broken) {
      groundShadow(ctx, trap.x, trap.y, 34, 13, 0.44);
      ctx.save();
      ctx.translate(trap.x, trap.y);
      var scorch = ctx.createRadialGradient(0, 0, 2, 0, 0, 38);
      scorch.addColorStop(0, "rgba(8,6,4,0.88)");
      scorch.addColorStop(0.62, "rgba(24,16,10,0.56)");
      scorch.addColorStop(1, "rgba(24,16,10,0)");
      ctx.fillStyle = scorch;
      ctx.beginPath();
      ctx.ellipse(0, 0, 38, 19, 0, 0, Math.PI * 2);
      ctx.fill();
      // 坑沿
      ctx.strokeStyle = "rgba(120,92,62,0.5)";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(0, 1, 23, 11, 0, 0, Math.PI * 2);
      ctx.stroke();
      // 弹片 / 碎壳
      for (var chunk = 0; chunk < 9; chunk += 1) {
        var ca = chunk * 0.72 + 0.4;
        var cr = 16 + hash(chunk, trap.column || 0, 4101) * 18;
        ctx.save();
        ctx.translate(Math.cos(ca) * cr, Math.sin(ca) * cr * 0.5);
        ctx.rotate(ca * 1.7);
        ctx.fillStyle = chunk % 2 ? "#3a4240" : "#242c2b";
        ctx.strokeStyle = "rgba(150,160,150,0.4)";
        ctx.lineWidth = 1;
        ctx.fillRect(-5, -3, 10, 6);
        ctx.strokeRect(-5, -3, 10, 6);
        ctx.restore();
      }
      // 掀翻的盖板
      ctx.save();
      ctx.translate(-9, -5);
      ctx.rotate(-0.5);
      ctx.fillStyle = "#2c3634";
      ctx.strokeStyle = "rgba(190,200,190,0.45)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(0, 0, 14, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "rgba(10,14,14,0.8)";
      ctx.beginPath();
      ctx.ellipse(0, 0, 8, 4, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      // 余烬
      ctx.fillStyle = "rgba(255,130,60,0.7)";
      for (var ember = 0; ember < 3; ember += 1) {
        ctx.beginPath();
        ctx.arc(-4 + ember * 6, 2 + (ember % 2) * 3, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
      for (var smoke = 0; smoke < 3; smoke += 1) {
        var ph = (time * 0.3 + smoke * 0.31) % 1;
        ctx.globalAlpha = (1 - ph) * 0.22;
        ctx.fillStyle = "#6e6a62";
        ctx.beginPath();
        ctx.arc(4 + Math.sin(time + smoke) * 4, -10 - ph * 26, 4 + ph * 7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.restore();
      return;
    }
    groundGlow(ctx, trap.x, trap.y, warning ? blast : trigger * 0.8, warning ? RED : AMBER, warning ? 0.14 : 0.05);
    if (warning) {
      stateRing(ctx, trap.x, trap.y, blast, "warning", RED, time);
      stateRing(ctx, trap.x, trap.y, blast * (0.34 + ((time * 1.2) % 1) * 0.66), "active", RED, time, 0.5);
    } else {
      stateRing(ctx, trap.x, trap.y, trigger, "idle", AMBER, time, 0.8);
    }
    if (active) { groundGlow(ctx, trap.x, trap.y, blast, WHITE, 0.3); }
    groundShadow(ctx, trap.x, trap.y, 36, 14, 0.56);
    ctx.save();
    ctx.translate(trap.x, trap.y);
    if (warning) { ctx.translate(Math.sin(time * 42) * 0.8, 0); }
    // 四条稳定支腿
    for (var leg = 0; leg < 4; leg += 1) {
      var la = Math.PI / 4 + leg * Math.PI / 2;
      var x0 = Math.cos(la) * 20;
      var y0 = Math.sin(la) * 10;
      var x1 = Math.cos(la) * 37;
      var y1 = Math.sin(la) * 20;
      ctx.strokeStyle = "#0a1518";
      ctx.lineWidth = 5.4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.strokeStyle = "rgba(150,192,200,0.34)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x0, y0 - 1.6);
      ctx.lineTo(x1, y1 - 1.6);
      ctx.stroke();
      ctx.fillStyle = "#1d2c31";
      ctx.beginPath();
      ctx.ellipse(x1, y1, 5.6, 3, la, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(180,220,228,0.36)";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    // 裙边
    ctx.fillStyle = "#0a1417";
    ctx.beginPath();
    ctx.ellipse(0, 5, 35, 17.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.85)";
    ctx.lineWidth = 2;
    ctx.stroke();
    // 裙边警示环
    ctx.save();
    ctx.strokeStyle = "rgba(255,196,102,0.6)";
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 7]);
    ctx.lineDashOffset = time * 4;
    ctx.beginPath();
    ctx.ellipse(0, 5, 31.5, 15.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    // 主壳体（下沿厚度 + 顶面）
    var side = ctx.createLinearGradient(0, -8, 0, 22);
    side.addColorStop(0, "#3d5660");
    side.addColorStop(0.5, "#1b2c32");
    side.addColorStop(1, "#081216");
    ctx.fillStyle = side;
    ctx.beginPath();
    ctx.ellipse(0, 4.5, 29.5, 15.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(2,8,10,0.9)";
    ctx.lineWidth = 2.2;
    ctx.stroke();
    var top = ctx.createLinearGradient(0, -16, 0, 15);
    top.addColorStop(0, "#c2d5d9");
    top.addColorStop(0.3, "#88a3aa");
    top.addColorStop(0.62, "#48626a");
    top.addColorStop(1, "#182a31");
    ctx.fillStyle = top;
    ctx.beginPath();
    ctx.ellipse(0, 0, 29.5, 15.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(2,8,10,0.92)";
    ctx.lineWidth = 2.4;
    ctx.stroke();
    // 内圈加强环
    ctx.strokeStyle = "rgba(225,248,252,0.3)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, 25, 12.6, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(0,0,0,0.4)";
    ctx.beginPath();
    ctx.ellipse(0, 0.8, 24, 11.8, 0, 0, Math.PI * 2);
    ctx.stroke();
    // 顶面高光弧
    ctx.strokeStyle = "rgba(255,255,255,0.42)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 23, 11, 0, Math.PI * 1.05, Math.PI * 1.55);
    ctx.stroke();
    // 外圈铆钉
    for (var bolt = 0; bolt < 10; bolt += 1) {
      var ba = bolt * Math.PI / 5 + 0.2;
      ftBolt(ctx, Math.cos(ba) * 25.5, Math.sin(ba) * 13, 1.8);
    }
    // 压力盘
    var plate = ctx.createRadialGradient(-5, -5, 1, 0, -2, 17);
    plate.addColorStop(0, "#7b969d");
    plate.addColorStop(0.55, "#3a545c");
    plate.addColorStop(1, "#12242a");
    ctx.fillStyle = plate;
    ctx.beginPath();
    ctx.ellipse(0, -2, 16, 8.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(2,8,10,0.9)";
    ctx.lineWidth = 1.8;
    ctx.stroke();
    // 压力盘防滑纹
    for (var groove = 0; groove < 8; groove += 1) {
      var ga = groove * Math.PI / 4 + 0.2;
      ctx.strokeStyle = "rgba(3,10,13,0.7)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ga) * 7, Math.sin(ga) * 3.6 - 2);
      ctx.lineTo(Math.cos(ga) * 14, Math.sin(ga) * 7.4 - 2);
      ctx.stroke();
      ctx.strokeStyle = "rgba(210,240,245,0.22)";
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ga) * 7, Math.sin(ga) * 3.6 - 2.8);
      ctx.lineTo(Math.cos(ga) * 14, Math.sin(ga) * 7.4 - 2.8);
      ctx.stroke();
    }
    // 中心引信座
    ctx.fillStyle = "#1a2a30";
    ctx.beginPath();
    ctx.ellipse(0, -3, 7.5, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#c9a05c";
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = "#0a1417";
    ctx.beginPath();
    ctx.ellipse(0, -3, 4.6, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();
    // 引信指示灯
    var blink = warning ? (Math.floor(time * 9) % 2 === 0) : (Math.sin(time * 3.1) > 0.2);
    ctx.save();
    ctx.shadowColor = warning ? "#ff5b4f" : "#ffb347";
    ctx.shadowBlur = warning && blink ? 18 : 7;
    ctx.fillStyle = warning && blink ? "#ffc0ae" : (blink ? "#ffe09a" : "#8e5b2c");
    ctx.beginPath();
    ctx.ellipse(0, -3.6, 4.6, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // 侧边信号线
    ctx.strokeStyle = "rgba(6,12,14,0.85)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(28, 3);
    ctx.bezierCurveTo(36, 4, 32, 12, 38, 14);
    ctx.stroke();
    ctx.fillStyle = "rgba(255,196,102,0.6)";
    ctx.beginPath();
    ctx.ellipse(27, 2, 3.4, 1.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // ---------------------------------------------------------------- 高压电容箱（M2.5）
  function ftBrokenCan(g, cx, cy, w, h, rot) {
    g.save();
    g.translate(cx, cy);
    g.rotate(rot);
    var grad = g.createLinearGradient(-w / 2, 0, w / 2, 0);
    grad.addColorStop(0, "#6a7775");
    grad.addColorStop(0.5, "#3b4949");
    grad.addColorStop(1, "#182222");
    g.fillStyle = grad;
    roundedRectPath(g, -w / 2, -h, w, h, 4);
    g.fill();
    g.strokeStyle = "rgba(120,124,116,0.7)";
    g.lineWidth = 1.4;
    g.stroke();
    for (var rib = 0; rib < 3; rib += 1) {
      g.fillStyle = "rgba(190,200,194,0.5)";
      g.fillRect(-w / 2 - 1, -h + 6 + rib * 6, w + 2, 2.4);
    }
    g.fillStyle = "rgba(4,10,12,0.9)";
    g.fillRect(-w * 0.16, -h + 24, w * 0.32, Math.max(4, h - 36));
    g.restore();
  }

  function drawHighVoltageCapacitorM25(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var warning = state === "warning";
    var active = state === "active";
    var color = broken ? [120, 112, 102] : (warning ? AMBER : (active ? CYAN : [116, 198, 214]));
    var hex = broken ? "#8a8378" : (warning ? "#ffd166" : (active ? "#74e8ff" : "#8fd4e2"));
    groundShadow(ctx, trap.x, trap.y, 48, 18, 0.5);
    groundGlow(ctx, trap.x, trap.y, active ? 96 : 58, color, broken ? 0.02 : (active ? 0.28 : (warning ? 0.14 : 0.06)));
    stateRing(ctx, trap.x, trap.y, 40, state, color, time);
    billboardAt(ctx, trap.x, trap.y, function (g) {
      if (broken) {
        g.fillStyle = "rgba(2,6,8,0.5)";
        g.beginPath();
        g.ellipse(0, 8, 46, 11, 0, 0, Math.PI * 2);
        g.fill();
        // 焦黑撬座
        g.save();
        g.rotate(-0.05);
        g.fillStyle = "#161c1c";
        g.beginPath();
        g.moveTo(-44, 4);
        g.lineTo(-38, -10);
        g.lineTo(38, -10);
        g.lineTo(44, 4);
        g.lineTo(34, 14);
        g.lineTo(-34, 14);
        g.closePath();
        g.fill();
        g.strokeStyle = "#4e4c46";
        g.lineWidth = 1.6;
        g.stroke();
        g.fillStyle = "rgba(10,9,8,0.6)";
        g.beginPath();
        g.ellipse(0, 3, 30, 8, 0, 0, Math.PI * 2);
        g.fill();
        hazardStrip(g, -30, 8, 60, 4, AMBER, 0.22, 6);
        g.restore();
        // 歪倒的左右罐
        ftBrokenCan(g, -30, -4, 20, 40, 0.62);
        ftBrokenCan(g, 31, -2, 20, 36, -0.72);
        // 中间罐裂成两半
        g.save();
        g.translate(-5, -6);
        g.rotate(0.24);
        g.fillStyle = "#2b3333";
        g.strokeStyle = "#66625a";
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(-10, 0);
        g.lineTo(-9, -32);
        g.lineTo(-2, -42);
        g.lineTo(1, 0);
        g.closePath();
        g.fill();
        g.stroke();
        g.restore();
        g.save();
        g.translate(8, -4);
        g.rotate(-0.32);
        g.fillStyle = "#2f3a3a";
        g.strokeStyle = "#66625a";
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(-1, 0);
        g.lineTo(0, -36);
        g.lineTo(9, -30);
        g.lineTo(10, 0);
        g.closePath();
        g.fill();
        g.stroke();
        g.restore();
        // 下垂的铜母线
        g.strokeStyle = "rgba(30,20,8,0.9)";
        g.lineWidth = 4.2;
        g.beginPath();
        g.moveTo(-28, -34);
        g.quadraticCurveTo(-4, -10, 28, -28);
        g.stroke();
        g.strokeStyle = "#8a6a3c";
        g.lineWidth = 2.2;
        g.beginPath();
        g.moveTo(-28, -34);
        g.quadraticCurveTo(-4, -10, 28, -28);
        g.stroke();
        // 瓷片
        [[-14, 6, 0.3], [12, 9, -0.4], [24, 4, 0.8]].forEach(function (shard) {
          g.save();
          g.translate(shard[0], shard[1]);
          g.rotate(shard[2]);
          g.fillStyle = "#aab3ad";
          g.fillRect(-3, -1.6, 6, 3.2);
          g.restore();
        });
        // 余烟 / 火花
        for (var smoke = 0; smoke < 3; smoke += 1) {
          var ph = (time * 0.3 + smoke * 0.28) % 1;
          g.globalAlpha = (1 - ph) * 0.28;
          g.fillStyle = "#6e6a62";
          g.beginPath();
          g.arc(-4 + Math.sin(time + smoke) * 5, -40 - ph * 32, 5 + ph * 8, 0, Math.PI * 2);
          g.fill();
        }
        g.globalAlpha = 1;
        return;
      }
      // 接地阴影
      g.fillStyle = "rgba(2,6,8,0.5)";
      g.beginPath();
      g.ellipse(0, 8, 48, 11, 0, 0, Math.PI * 2);
      g.fill();
      // 钢撬底座（下沿 + 前立面 + 顶板）
      g.fillStyle = "#0a1417";
      g.beginPath();
      g.moveTo(-46, 4);
      g.lineTo(-40, -10);
      g.lineTo(40, -10);
      g.lineTo(46, 4);
      g.lineTo(36, 14);
      g.lineTo(-36, 14);
      g.closePath();
      g.fill();
      var frontFace = g.createLinearGradient(0, 4, 0, 15);
      frontFace.addColorStop(0, "#3b5760");
      frontFace.addColorStop(0.5, "#1e343b");
      frontFace.addColorStop(1, "#0a171b");
      g.fillStyle = frontFace;
      g.beginPath();
      g.moveTo(-40, 4);
      g.lineTo(40, 4);
      g.lineTo(36, 14);
      g.lineTo(-36, 14);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(2,8,10,0.9)";
      g.lineWidth = 1.6;
      g.stroke();
      hazardStrip(g, -34, 8, 68, 4, AMBER, 0.55, 6);
      // 顶板
      var top = g.createLinearGradient(-40, -10, 40, 8);
      top.addColorStop(0, "#a4bdc4");
      top.addColorStop(0.4, "#5a7780");
      top.addColorStop(1, "#1b3138");
      g.fillStyle = top;
      g.beginPath();
      g.moveTo(-40, -10);
      g.lineTo(40, -10);
      g.lineTo(44, 4);
      g.lineTo(34, 8);
      g.lineTo(-34, 8);
      g.lineTo(-44, 4);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(2,8,10,0.85)";
      g.lineWidth = 1.6;
      g.stroke();
      g.fillStyle = "rgba(225,248,252,0.3)";
      g.fillRect(-38, -9, 76, 1.4);
      ftBolt(g, -37, 2, 2);
      ftBolt(g, 37, 2, 2);
      ftBolt(g, -29, -6, 1.8);
      ftBolt(g, 29, -6, 1.8);
      // 侧电缆
      g.strokeStyle = "rgba(4,10,12,0.9)";
      g.lineWidth = 3.6;
      g.beginPath();
      g.moveTo(-43, 2);
      g.bezierCurveTo(-54, 0, -50, 10, -54, 15);
      g.stroke();
      g.beginPath();
      g.moveTo(43, 2);
      g.bezierCurveTo(54, 0, 50, 10, 54, 15);
      g.stroke();
      g.strokeStyle = "rgba(150,200,210,0.24)";
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(-43, 1);
      g.bezierCurveTo(-54, -1, -50, 9, -54, 14);
      g.stroke();
      // 三只电容罐
      [-25, 0, 25].forEach(function (cx, idx) {
        var h = idx === 1 ? 66 : 58;
        var w = idx === 1 ? 24 : 22;
        var topY = -8 - h;
        g.fillStyle = "#16272d";
        roundedRectPath(g, cx - w / 2 - 1, -14, w + 2, 8, 3);
        g.fill();
        g.strokeStyle = "rgba(2,8,10,0.85)";
        g.lineWidth = 1.2;
        g.stroke();
        var can = g.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
        can.addColorStop(0, "#dbe7e5");
        can.addColorStop(0.22, "#93a9a8");
        can.addColorStop(0.55, "#4a6268");
        can.addColorStop(0.85, "#20353c");
        can.addColorStop(1, "#0f1e23");
        g.fillStyle = can;
        roundedRectPath(g, cx - w / 2, topY, w, h - 4, 5);
        g.fill();
        g.strokeStyle = "rgba(2,8,10,0.9)";
        g.lineWidth = 1.6;
        g.stroke();
        g.fillStyle = "rgba(255,255,255,0.28)";
        g.fillRect(cx - w / 2 + 3, topY + 6, 2.2, h - 16);
        // 瓷绝缘裙
        for (var rib = 0; rib < 4; rib += 1) {
          var ry = topY + 8 + rib * 5;
          g.fillStyle = "rgba(226,236,232,0.92)";
          roundedRectPath(g, cx - w / 2 - 2, ry, w + 4, 3, 1.5);
          g.fill();
          g.fillStyle = "rgba(0,0,0,0.38)";
          g.fillRect(cx - w / 2 - 2, ry + 3, w + 4, 1);
          g.fillStyle = "rgba(255,255,255,0.4)";
          g.fillRect(cx - w / 2 - 1, ry + 0.4, w + 2, 0.8);
        }
        // 电荷观察窗
        var winTop = topY + 32;
        var winH = h - 46;
        g.fillStyle = "rgba(3,10,13,0.92)";
        roundedRectPath(g, cx - 4.5, winTop, 9, winH, 3);
        g.fill();
        g.strokeStyle = "rgba(200,235,240,0.22)";
        g.lineWidth = 1;
        g.stroke();
        var charge = active ? 0.96 : (warning ? 0.38 + Math.sin(time * 7 + idx * 2.1) * 0.22 : 0.28);
        var fillH = winH * charge;
        var wg = g.createLinearGradient(0, winTop + winH - fillH, 0, winTop + winH);
        wg.addColorStop(0, ftHex(hex, 0.95));
        wg.addColorStop(1, ftHex(hex, 0.35));
        g.save();
        g.shadowColor = hex;
        g.shadowBlur = active ? 9 : 4;
        g.fillStyle = wg;
        roundedRectPath(g, cx - 3, winTop + winH - fillH, 6, fillH, 2);
        g.fill();
        g.restore();
        // 顶帽 + 接线柱
        g.fillStyle = "#b99252";
        roundedRectPath(g, cx - w / 2 + 2, topY - 4, w - 4, 6, 2);
        g.fill();
        g.strokeStyle = "rgba(2,8,10,0.85)";
        g.lineWidth = 1.2;
        g.stroke();
        g.fillStyle = "#d7b06a";
        g.fillRect(cx - 2.5, topY - 9, 5, 6);
        g.fillStyle = "rgba(255,240,200,0.5)";
        g.fillRect(cx - 2.5, topY - 9, 1.2, 6);
        g.fillStyle = "#e9d9b6";
        g.beginPath();
        g.ellipse(cx, topY - 10, 4.4, 2, 0, 0, Math.PI * 2);
        g.fill();
      });
      // 铜母线
      var bar = function (g) {
        g.beginPath();
        g.moveTo(-25, -76);
        g.quadraticCurveTo(-12, -92, 0, -84);
        g.quadraticCurveTo(12, -78, 25, -76);
      };
      g.strokeStyle = "rgba(30,20,8,0.9)";
      g.lineWidth = 4.6;
      bar(g);
      g.stroke();
      g.strokeStyle = "#d09a52";
      g.lineWidth = 2.6;
      bar(g);
      g.stroke();
      g.strokeStyle = "rgba(255,235,190,0.6)";
      g.lineWidth = 0.9;
      bar(g);
      g.stroke();
      [[-25, -76], [0, -84], [25, -76]].forEach(function (tp) {
        g.fillStyle = "#d7a65c";
        g.beginPath();
        g.arc(tp[0], tp[1], 3.2, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "rgba(255,245,210,0.62)";
        g.beginPath();
        g.arc(tp[0] - 1, tp[1] - 1, 1.1, 0, Math.PI * 2);
        g.fill();
      });
      // 基座状态灯
      g.save();
      g.shadowColor = hex;
      g.shadowBlur = 6;
      g.fillStyle = "#e8fdff";
      g.beginPath();
      g.arc(0, 8, 2.2, 0, Math.PI * 2);
      g.fill();
      g.restore();
      // 预警 / 激活电弧
      if (warning || active) {
        var arcs = active ? 4 : 2;
        for (var a = 0; a < arcs; a += 1) {
          var from = (a % 3) - 1;
          var to = ((a + 1) % 3) - 1;
          if (from === to) { to = from + 1; }
          var fy = from === 0 ? -84 : -76;
          var ty = to === 0 ? -84 : -76;
          electricArc(g, from * 25, fy, to * 25, ty, Math.floor(time * 18) + a * 9,
            active ? "rgba(218,253,255,0.92)" : "rgba(255,223,142,0.8)", active ? 2 : 1.4);
        }
        if (active) {
          g.strokeStyle = "rgba(214,252,255,0.7)";
          g.lineWidth = 2.2;
          g.beginPath();
          g.ellipse(0, -86, 34 + Math.sin(time * 5) * 2, 12, 0, 0, Math.PI * 2);
          g.stroke();
        }
      }
    });
  }

  // 2026-12-28：电磁场 M25 的线圈柱比旧版高，且可能正好落在己方炮塔 / 建筑脚下。
  // 这里只做视觉避让：柱位与己方炮塔 / 结构占地重叠时，不画这根柱（导管 / 插座一并跳过）；
  // 规则、触发半径与伤害判定完全不动（电磁场只伤害玩家，不伤害己方炮塔 / 建筑）。
  function ftFieldBlockers(game) {
    var list = [];
    var siege = game && game.siege;
    if (!siege) { return list; }
    (siege.turrets || []).forEach(function (turret) {
      var entity = turret && turret.entity ? turret.entity : turret;
      if (!entity || entity.alive === false) { return; }
      list.push({ x: entity.x, y: entity.y, radius: 46 });
    });
    [siege.core, siege.pylon, siege.repairBeacon, siege.winch, siege.gate, siege.breach].forEach(function (structure) {
      if (!structure) { return; }
      list.push({ x: structure.x, y: structure.y, halfW: structure.width / 2, halfH: structure.height / 2 });
    });
    (siege.walls || []).forEach(function (wall) {
      if (!wall) { return; }
      list.push({ x: wall.x, y: wall.y, halfW: wall.width / 2, halfH: wall.height / 2 });
    });
    return list;
  }

  function ftFieldBlocked(blockers, x, y, radius) {
    for (var i = 0; i < blockers.length; i += 1) {
      var b = blockers[i];
      if (b.radius) {
        if (Math.hypot(x - b.x, y - b.y) < b.radius + radius) { return true; }
      } else if (Math.abs(x - b.x) < b.halfW + radius && Math.abs(y - b.y) < b.halfH + radius) {
        return true;
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- 电磁场（M2.5）
  function drawElectromagneticFieldM25(ctx, trap, def, state, time, env, p, game) {
    var active = state === "active";
    var warning = state === "warning";
    var broken = state === "broken";
    var radius = def.radius || 110;
    var hex = broken ? "#7c7c74" : (warning ? "#ffd166" : (active ? "#74e8ff" : "#6aa6b8"));
    var blockers = ftFieldBlockers(game);
    var blockedNodes = [];
    for (var bn = 0; bn < 6; bn += 1) {
      var ba = bn * Math.PI / 3 + Math.PI / 6;
      blockedNodes.push(ftFieldBlocked(blockers, trap.x + Math.cos(ba) * radius * 0.7,
        trap.y + Math.sin(ba) * radius * 0.7, 14));
    }
    groundGlow(ctx, trap.x, trap.y, radius, active ? CYAN : (warning ? AMBER : [80, 126, 144]), active ? 0.20 : (warning ? 0.10 : 0.05));
    stateRing(ctx, trap.x, trap.y, radius, state, CYAN, time);
    // 地面发射平台
    ctx.save();
    ctx.translate(trap.x, trap.y);
    ctx.fillStyle = "rgba(0,0,0,0.38)";
    ctx.beginPath();
    ctx.ellipse(0, 5, 72, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    var plat = ctx.createRadialGradient(-14, -6, 6, 0, 0, 70);
    plat.addColorStop(0, "#2b4a54");
    plat.addColorStop(0.55, "#17323b");
    plat.addColorStop(1, "#0a1c22");
    ctx.fillStyle = plat;
    ctx.beginPath();
    ctx.ellipse(0, 0, 68, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(2,8,10,0.9)";
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.strokeStyle = "rgba(150,210,222,0.3)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(0, 0, 63, 23, 0, 0, Math.PI * 2);
    ctx.stroke();
    // 八块扇形装甲板
    for (var plate = 0; plate < 8; plate += 1) {
      var pa0 = plate * Math.PI / 4 + 0.06;
      var pa1 = (plate + 1) * Math.PI / 4 - 0.06;
      ctx.beginPath();
      ctx.ellipse(0, 0, 63, 23, 0, pa0, pa1);
      ctx.ellipse(0, 0, 30, 11, 0, pa1, pa0, true);
      ctx.closePath();
      ctx.fillStyle = plate % 2 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.10)";
      ctx.fill();
      ctx.strokeStyle = "rgba(2,8,10,0.7)";
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    // 六向导管 + 插座
    for (var k = 0; k < 6; k += 1) {
      if (blockedNodes[k]) { continue; }
      var ang = k * Math.PI / 3 + Math.PI / 6;
      var x1 = Math.cos(ang) * 30;
      var y1 = Math.sin(ang) * 11;
      var x2 = Math.cos(ang) * 66;
      var y2 = Math.sin(ang) * 24;
      ctx.strokeStyle = "rgba(2,8,10,0.85)";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.save();
      ctx.shadowColor = hex;
      ctx.shadowBlur = active ? 8 : 3;
      ctx.strokeStyle = ftHex(hex, broken ? 0.25 : (active ? 0.9 : 0.55));
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = "#0b1a1f";
      ctx.beginPath();
      ctx.ellipse(x2, y2 + 2, 10, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(150,210,222,0.28)";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.strokeStyle = ftHex(hex, active ? 0.8 : 0.35);
    ctx.lineWidth = active ? 2.6 : 1.6;
    ctx.beginPath();
    ctx.ellipse(0, 0, 30, 11, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(200,240,248,0.16)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(0, 0, 18, 6.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    // 六根线圈柱
    for (var node = 0; node < 6; node += 1) {
      if (blockedNodes[node]) { continue; }
      var na = node * Math.PI / 3 + Math.PI / 6;
      var nx = trap.x + Math.cos(na) * radius * 0.7;
      var ny = trap.y + Math.sin(na) * radius * 0.7;
      (function (nx, ny, node) {
        billboardAt(ctx, nx, ny, function (g) {
          ftCoilTower(g, 42, 12, 24, broken ? [110, 110, 104] : (warning ? AMBER : CYAN), !broken, time, node * 1.7);
        });
        if (active && !broken) {
          electricArc(ctx, nx, ny - 48, trap.x, trap.y - 64, Math.floor(time * 16) + node * 5, "rgba(212,251,255,0.82)", 1.8);
        }
      }(nx, ny, node));
    }
    // 激活时的场 dome
    if (active) {
      ctx.save();
      var dome = ctx.createRadialGradient(trap.x, trap.y - 18, 8, trap.x, trap.y - 18, radius * 0.9);
      dome.addColorStop(0, "rgba(150,240,255,0.18)");
      dome.addColorStop(0.7, "rgba(90,210,240,0.09)");
      dome.addColorStop(1, "rgba(90,210,240,0)");
      ctx.fillStyle = dome;
      ctx.beginPath();
      ctx.ellipse(trap.x, trap.y - 12, radius * 0.86, radius * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // 中央主桅
    billboardAt(ctx, trap.x, trap.y, function (g) {
      g.fillStyle = "rgba(2,6,8,0.5)";
      g.beginPath();
      g.ellipse(0, 4, 30, 9, 0, 0, Math.PI * 2);
      g.fill();
      if (broken) {
        g.fillStyle = "#1b2324";
        roundedRectPath(g, -26, -8, 52, 22, 5);
        g.fill();
        g.strokeStyle = "#4e5250";
        g.lineWidth = 1.5;
        g.stroke();
        g.save();
        g.translate(0, -8);
        g.rotate(-0.36);
        g.fillStyle = "#2a3334";
        g.beginPath();
        g.moveTo(-10, 0);
        g.lineTo(-6, -40);
        g.lineTo(2, -46);
        g.lineTo(8, -30);
        g.lineTo(10, 0);
        g.closePath();
        g.fill();
        g.strokeStyle = "#4c5654";
        g.lineWidth = 1.4;
        g.stroke();
        g.strokeStyle = "rgba(160,120,70,0.5)";
        g.lineWidth = 2.4;
        g.beginPath();
        g.ellipse(0, -22, 12, 3.6, 0, 0, Math.PI);
        g.stroke();
        g.restore();
        g.strokeStyle = "rgba(110,110,110,0.5)";
        g.lineWidth = 2.2;
        g.beginPath();
        g.ellipse(20, 10, 14, 4.5, 0.3, 0, Math.PI * 1.6);
        g.stroke();
        return;
      }
      // 底座
      var baseFront = g.createLinearGradient(0, -6, 0, 14);
      baseFront.addColorStop(0, "#3f5c66");
      baseFront.addColorStop(0.5, "#1d343c");
      baseFront.addColorStop(1, "#081418");
      g.fillStyle = baseFront;
      roundedRectPath(g, -28, -8, 56, 22, 6);
      g.fill();
      g.strokeStyle = "rgba(2,8,10,0.9)";
      g.lineWidth = 1.6;
      g.stroke();
      hazardStrip(g, -24, 6, 48, 4, AMBER, 0.5, 6);
      var baseTop = g.createLinearGradient(-28, -16, 28, -2);
      baseTop.addColorStop(0, "#93aeb5");
      baseTop.addColorStop(0.45, "#4f6d76");
      baseTop.addColorStop(1, "#172b32");
      g.fillStyle = baseTop;
      roundedRectPath(g, -26, -16, 52, 12, 5);
      g.fill();
      g.strokeStyle = "rgba(2,8,10,0.85)";
      g.lineWidth = 1.4;
      g.stroke();
      ftBolt(g, -21, -10, 1.8);
      ftBolt(g, 21, -10, 1.8);
      // 主桅立柱
      var mast = g.createLinearGradient(-9, 0, 9, 0);
      mast.addColorStop(0, "#c0d5da");
      mast.addColorStop(0.3, "#809ca4");
      mast.addColorStop(0.65, "#3c5861");
      mast.addColorStop(1, "#10242b");
      g.fillStyle = mast;
      g.beginPath();
      g.moveTo(-10, -12);
      g.lineTo(-6, -62);
      g.lineTo(6, -62);
      g.lineTo(10, -12);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(2,8,10,0.9)";
      g.lineWidth = 1.6;
      g.stroke();
      // 玻璃能量芯
      g.save();
      g.shadowColor = hex;
      g.shadowBlur = 10;
      var tube = g.createLinearGradient(-4, 0, 4, 0);
      tube.addColorStop(0, "#eefdff");
      tube.addColorStop(0.5, hex);
      tube.addColorStop(1, "#155468");
      g.fillStyle = tube;
      g.fillRect(-3.2, -60, 6.4, 48);
      g.restore();
      // 五层线圈
      for (var coil = 0; coil < 5; coil += 1) {
        var cy = -20 - coil * 9;
        g.strokeStyle = "rgba(36,22,8,0.9)";
        g.lineWidth = 4.4;
        g.beginPath();
        g.ellipse(0, cy, 14 - coil * 0.8, 4.2, 0, 0, Math.PI * 2);
        g.stroke();
        g.strokeStyle = "#d6a35c";
        g.lineWidth = 2.6;
        g.beginPath();
        g.ellipse(0, cy, 14 - coil * 0.8, 4.2, 0, 0, Math.PI * 2);
        g.stroke();
      }
      // 顶端等离子球
      var orbY = -66;
      ftRadial(g, 0, orbY, 22, hex, 0.55);
      var orb = g.createRadialGradient(-2, orbY - 2, 1, 0, orbY, 9);
      orb.addColorStop(0, "#ffffff");
      orb.addColorStop(0.45, hex);
      orb.addColorStop(1, "#155468");
      g.fillStyle = orb;
      g.beginPath();
      g.arc(0, orbY, 7.4, 0, Math.PI * 2);
      g.fill();
      // 浮空聚焦环
      var ringY = -82 + Math.sin(time * 2.2) * 2.5;
      g.save();
      g.shadowColor = hex;
      g.shadowBlur = active ? 14 : 6;
      g.strokeStyle = ftHex(hex, active ? 0.98 : (warning ? 0.85 : 0.62));
      g.lineWidth = active ? 3.4 : 2.4;
      g.beginPath();
      g.ellipse(0, ringY, 19, 6.8, 0, 0, Math.PI * 2);
      g.stroke();
      g.restore();
      g.strokeStyle = ftHex(hex, 0.45);
      g.lineWidth = 1.6;
      g.beginPath();
      g.ellipse(0, ringY + 6, 12, 4, 0, time * 1.4, time * 1.4 + Math.PI * 1.4);
      g.stroke();
      if (warning) {
        g.strokeStyle = "rgba(255,213,127,0.65)";
        g.lineWidth = 1.6;
        g.setLineDash([5, 5]);
        g.lineDashOffset = time * 18;
        g.beginPath();
        g.ellipse(0, ringY, 25, 9, 0, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
      }
    });
  }

  // ---------------------------------------------------------------- 无人机站点（M2.5）
  function drawDroneStationM25(ctx, trap, def, state, time, env, p, game) {
    var broken = state === "broken";
    var warning = state === "warning";
    var active = state === "active";
    var color = broken ? [120, 120, 120] : CYAN;
    var hex = broken ? "#8a8a84" : (warning ? "#ffd166" : "#74e8ff");
    // 视觉光晕仍按重绘时的尺寸（≈73px），不随命中圈放大而膨胀。
    groundGlow(ctx, trap.x, trap.y, Math.max(72, def.hitRadius * 1.8), color, broken ? 0.02 : (active ? 0.22 : 0.10));
    stateRing(ctx, trap.x, trap.y, 52, broken ? "broken" : (active ? "active" : "idle"), color, time, 0.6);
    groundShadow(ctx, trap.x, trap.y, 52, 20, 0.5);
    billboardAt(ctx, trap.x, trap.y, function (g) {
      function pad(rx, ry, oy) {
        g.beginPath();
        for (var i = 0; i < 8; i += 1) {
          var a = i * Math.PI / 4 + Math.PI / 8;
          var px = Math.cos(a) * rx;
          var py = Math.sin(a) * ry + oy;
          if (i === 0) { g.moveTo(px, py); } else { g.lineTo(px, py); }
        }
        g.closePath();
      }
      // 坪侧厚度
      pad(46, 19, 8);
      g.fillStyle = "#061013";
      g.fill();
      g.strokeStyle = "rgba(0,0,0,0.85)";
      g.lineWidth = 1.5;
      g.stroke();
      // 坪顶面
      pad(46, 19, 0);
      var top = g.createLinearGradient(0, -20, 0, 20);
      top.addColorStop(0, broken ? "#3a4243" : "#3a5f68");
      top.addColorStop(0.5, broken ? "#262e30" : "#203f47");
      top.addColorStop(1, broken ? "#141b1d" : "#0f2329");
      g.fillStyle = top;
      g.fill();
      g.strokeStyle = ftHex(hex, broken ? 0.35 : 0.65);
      g.lineWidth = 2;
      g.stroke();
      // 内沿倒角
      pad(40, 15.5, 0);
      g.strokeStyle = "rgba(200,240,248,0.24)";
      g.lineWidth = 1.2;
      g.stroke();
      // 径向分缝
      for (var seam = 0; seam < 8; seam += 1) {
        var sa = seam * Math.PI / 4 + Math.PI / 8;
        g.strokeStyle = "rgba(2,8,10,0.55)";
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(Math.cos(sa) * 16, Math.sin(sa) * 6.5);
        g.lineTo(Math.cos(sa) * 44, Math.sin(sa) * 18);
        g.stroke();
      }
      // 警示环
      g.save();
      pad(44, 17.5, 0);
      g.clip();
      g.strokeStyle = "rgba(255,196,102,0.52)";
      g.lineWidth = 4;
      g.setLineDash([8, 8]);
      g.lineDashOffset = time * 6;
      g.beginPath();
      g.ellipse(0, 0, 44, 17.5, 0, 0, Math.PI * 2);
      g.stroke();
      g.restore();
      // 六边起降标记 + 内环
      g.strokeStyle = ftHex(hex, broken ? 0.3 : 0.62);
      g.lineWidth = 1.8;
      g.beginPath();
      for (var h = 0; h < 6; h += 1) {
        var ha = h * Math.PI / 3;
        var hx = Math.cos(ha) * 20;
        var hy = Math.sin(ha) * 8;
        if (h === 0) { g.moveTo(hx, hy); } else { g.lineTo(hx, hy); }
      }
      g.closePath();
      g.stroke();
      g.strokeStyle = ftHex(hex, 0.4);
      g.lineWidth = 1.2;
      g.beginPath();
      g.ellipse(0, 0, 12, 5, 0, 0, Math.PI * 2);
      g.stroke();
      // 四角灯
      [[-33, -9], [33, -9], [-33, 9], [33, 9]].forEach(function (lp, li) {
        var on = !broken && (active || (warning && Math.floor(time * 6 + li) % 2 === 0) || Math.sin(time * 3 + li * 1.7) > 0.3);
        g.save();
        if (on) { g.shadowColor = hex; g.shadowBlur = 8; }
        g.fillStyle = broken ? "#565b5a" : (on ? "#d9fbff" : ftHex(hex, 0.45));
        g.beginPath();
        g.arc(lp[0], lp[1], 2.6, 0, Math.PI * 2);
        g.fill();
        g.restore();
      });
      // 坪面铆钉 + 编号
      [[-42, 0], [42, 0], [0, -17], [0, 17]].forEach(function (bp) { ftBolt(g, bp[0], bp[1], 2); });
      g.save();
      g.fillStyle = ftHex(hex, 0.45);
      g.font = "700 9px Consolas, monospace";
      g.textAlign = "center";
      g.fillText("D-01", 0, 17);
      g.restore();
      if (broken) {
        g.strokeStyle = "rgba(8,10,10,0.85)";
        g.lineWidth = 1.8;
        g.beginPath();
        g.moveTo(-26, -4);
        g.lineTo(-10, 2);
        g.lineTo(4, -3);
        g.lineTo(22, 6);
        g.stroke();
        g.beginPath();
        g.moveTo(-4, -12);
        g.lineTo(2, -2);
        g.lineTo(-6, 8);
        g.stroke();
      }
      // 充电桅杆
      g.save();
      if (broken) { g.translate(26, 2); g.rotate(0.35); g.translate(-26, -2); }
      g.fillStyle = "#1a2c32";
      roundedRectPath(g, 22, -8, 14, 16, 3);
      g.fill();
      g.strokeStyle = "rgba(2,8,10,0.85)";
      g.lineWidth = 1.4;
      g.stroke();
      var mg = g.createLinearGradient(24, 0, 34, 0);
      mg.addColorStop(0, "#a9c2c7");
      mg.addColorStop(0.5, "#54727b");
      mg.addColorStop(1, "#172b32");
      g.fillStyle = mg;
      g.beginPath();
      g.moveTo(25, -8);
      g.lineTo(26, -58);
      g.lineTo(32, -58);
      g.lineTo(34, -8);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(2,8,10,0.85)";
      g.lineWidth = 1.4;
      g.stroke();
      // 对接臂
      g.strokeStyle = "#3b5861";
      g.lineWidth = 4.2;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(29, -50);
      g.lineTo(10, -44);
      g.stroke();
      g.strokeStyle = "rgba(200,240,248,0.3)";
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(29, -51);
      g.lineTo(10, -45);
      g.stroke();
      // 桅顶灯 + 天线
      g.save();
      if (!broken) { g.shadowColor = hex; g.shadowBlur = 9; }
      g.fillStyle = broken ? "#666" : "#e9fdff";
      g.beginPath();
      g.arc(29, -60, 3, 0, Math.PI * 2);
      g.fill();
      g.restore();
      g.strokeStyle = "#7fa0a7";
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(30, -58);
      g.lineTo(34, -78);
      g.stroke();
      g.fillStyle = broken ? "#666" : (warning ? "#ffd166" : ftHex(hex, 0.9));
      g.beginPath();
      g.arc(34, -79, 2, 0, Math.PI * 2);
      g.fill();
      // 充电线
      g.strokeStyle = "rgba(6,12,14,0.85)";
      g.lineWidth = 2.4;
      g.beginPath();
      g.moveTo(10, -44);
      g.bezierCurveTo(4, -30, 14, -20, 8, -8);
      g.stroke();
      g.restore();
      // 停靠的四旋翼无人机
      if (!broken && !active) {
        g.save();
        g.translate(-2, -26 + Math.sin(time * 2.2) * 2);
        if (warning) { g.translate(Math.sin(time * 40) * 0.7, Math.cos(time * 37) * 0.5); }
        g.fillStyle = "#13262c";
        g.beginPath();
        g.ellipse(0, 0, 11, 6, 0, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "rgba(190,235,242,0.68)";
        g.lineWidth = 1.5;
        g.stroke();
        g.fillStyle = "rgba(160,220,230,0.3)";
        g.beginPath();
        g.ellipse(-2, -2, 7, 3, 0, 0, Math.PI * 2);
        g.fill();
        [[-14, -7], [14, -7], [-14, 7], [14, 7]].forEach(function (rp, ri) {
          g.strokeStyle = "#55767e";
          g.lineWidth = 2.4;
          g.beginPath();
          g.moveTo(rp[0] * 0.5, rp[1] * 0.4);
          g.lineTo(rp[0], rp[1]);
          g.stroke();
          var spin = warning ? time * 40 + ri : time * 8 + ri * 1.6;
          g.strokeStyle = warning ? "rgba(220,252,255,0.9)" : "rgba(150,205,215,0.62)";
          g.lineWidth = warning ? 1.8 : 1.3;
          g.beginPath();
          g.ellipse(rp[0], rp[1], 7, 2.2, spin, 0, Math.PI * 2);
          g.stroke();
          g.fillStyle = "#0a171b";
          g.beginPath();
          g.arc(rp[0], rp[1], 1.6, 0, Math.PI * 2);
          g.fill();
        });
        g.fillStyle = "#081216";
        g.beginPath();
        g.arc(0, 4, 3, 0, Math.PI * 2);
        g.fill();
        g.save();
        g.shadowColor = hex;
        g.shadowBlur = 6;
        g.fillStyle = "#d8fbff";
        g.beginPath();
        g.arc(0, 4, 1.5, 0, Math.PI * 2);
        g.fill();
        g.restore();
        g.fillStyle = warning ? "#ffd166" : "#8ff2ff";
        g.beginPath();
        g.arc(-11, 0, 1.5, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        g.arc(11, 0, 1.5, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      if (active && !broken) {
        g.strokeStyle = "rgba(150,240,255,0.72)";
        g.lineWidth = 2;
        g.beginPath();
        g.ellipse(0, -6, 26 + Math.sin(time * 6) * 3, 10 + Math.sin(time * 6) * 1.2, 0, 0, Math.PI * 2);
        g.stroke();
        g.strokeStyle = "rgba(150,240,255,0.35)";
        g.lineWidth = 1.4;
        g.beginPath();
        g.ellipse(0, -6, 36 + Math.sin(time * 6 + 1) * 3, 14, 0, 0, Math.PI * 2);
        g.stroke();
      }
      if (broken) {
        // 坠毁无人机
        g.save();
        g.translate(-6, -12);
        g.rotate(0.4);
        g.fillStyle = "#1a2a2e";
        g.beginPath();
        g.ellipse(0, 0, 11, 5.5, 0, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "rgba(120,140,140,0.55)";
        g.lineWidth = 1.4;
        g.stroke();
        g.strokeStyle = "#4c5a5c";
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(-6, 0);
        g.lineTo(-16, -4);
        g.moveTo(6, 0);
        g.lineTo(15, 5);
        g.stroke();
        g.restore();
        for (var smoke = 0; smoke < 3; smoke += 1) {
          var ph = (time * 0.3 + smoke * 0.3) % 1;
          g.globalAlpha = (1 - ph) * 0.26;
          g.fillStyle = "#6e6a62";
          g.beginPath();
          g.arc(20 + Math.sin(time + smoke) * 4, -30 - ph * 30, 4 + ph * 8, 0, Math.PI * 2);
          g.fill();
        }
        g.globalAlpha = 1;
      }
    });
  }

  // ---------------------------------------------------------------- 电磁栏杆（M2.5）
  function drawElectromagneticBarrierM25(ctx, trap, def, state, time, env, p, game) {
    var pillars = trap.parts || [];
    var alive = pillars.length >= 2 && pillars[0].alive && pillars[1].alive && !trap.broken && !(trap.disabledTimer > 0);
    if (pillars.length >= 2) {
      var a = pillars[0];
      var b = pillars[1];
      groundGlow(ctx, (a.x + b.x) / 2, (a.y + b.y) / 2, 90, CYAN, alive ? 0.12 : 0.03);
      ctx.save();
      ctx.strokeStyle = alive ? "rgba(110,230,250,0.55)" : "rgba(107,123,125,0.28)";
      ctx.lineWidth = 3.4;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -time * 16;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y + 2);
      ctx.lineTo(b.x, b.y + 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      pillars.forEach(function (pillar, idx) {
        billboardAt(ctx, pillar.x, pillar.y, function (g) {
          ftCoilTower(g, 56, 14, 28, alive ? CYAN : [110, 110, 104],
            pillar.alive && !trap.broken && !(trap.disabledTimer > 0), time, idx * 2.1);
        });
      });
      if (alive) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        for (var layer = 0; layer < 3; layer += 1) {
          ctx.strokeStyle = layer === 0 ? "rgba(92,236,255,0.32)" : (layer === 1 ? "rgba(160,245,255,0.55)" : "rgba(232,253,255,0.92)");
          ctx.lineWidth = layer === 0 ? 9 : (layer === 1 ? 4 : 1.8);
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(a.x, a.y - 68);
          for (var seg = 1; seg < 10; seg += 1) {
            var t = seg / 10;
            ctx.lineTo(a.x + (b.x - a.x) * t + (hash(seg, Math.floor(time * 14), 3001 + layer) - 0.5) * 12,
              a.y + (b.y - a.y) * t - 68 + (hash(seg, Math.floor(time * 14), 3011 + layer) - 0.5) * 12);
          }
          ctx.lineTo(b.x, b.y - 68);
          ctx.stroke();
        }
        ctx.strokeStyle = "rgba(110,235,255,0.25)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y + 4);
        ctx.lineTo(b.x, b.y + 4);
        ctx.stroke();
        ctx.restore();
      }
    }
    stateRing(ctx, trap.x, trap.y, 58, alive ? "active" : "broken", CYAN, time, 0.55);
  }

  // ---------------------------------------------------------------- 磁力传送带（M2.5）
  function drawMagneticConveyorM25(ctx, trap, def, state, time, env, p, game) {
    var disabled = state === "broken";
    var zone = trap.zone || { x: trap.x - 60, y: trap.y - 30, width: 120, height: 60 };
    var cx = zone.x + zone.width / 2;
    var cy = zone.y + zone.height / 2;
    var angle = trap.angle || 0;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    var halfW = zone.width / 2;
    var halfH = zone.height / 2;
    // 投影
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    roundedRectPath(ctx, -halfW - 2, -halfH + 4, zone.width + 4, zone.height + 6, 12);
    ctx.fill();
    // 外框
    var frame = ctx.createLinearGradient(0, -halfH, 0, halfH);
    frame.addColorStop(0, disabled ? "#4a5050" : "#7d9aa2");
    frame.addColorStop(0.26, disabled ? "#343a3a" : "#45626b");
    frame.addColorStop(0.72, disabled ? "#202626" : "#223c44");
    frame.addColorStop(1, disabled ? "#111616" : "#0c1d22");
    ctx.fillStyle = frame;
    roundedRectPath(ctx, -halfW, -halfH, zone.width, zone.height, 10);
    ctx.fill();
    ctx.strokeStyle = "rgba(2,8,10,0.9)";
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.strokeStyle = "rgba(200,240,248,0.24)";
    ctx.lineWidth = 1.2;
    roundedRectPath(ctx, -halfW + 4, -halfH + 4, zone.width - 8, zone.height - 8, 7);
    ctx.stroke();
    // 警示侧条
    hazardStrip(ctx, -halfW + 10, -halfH + 2, zone.width - 20, 5, AMBER, disabled ? 0.22 : 0.5, 7);
    hazardStrip(ctx, -halfW + 10, halfH - 7, zone.width - 20, 5, AMBER, disabled ? 0.22 : 0.5, 7);
    // 两端滚轴
    [-1, 1].forEach(function (end) {
      var rx = end * (halfW - 9);
      var roller = ctx.createLinearGradient(0, -halfH + 8, 0, halfH - 8);
      roller.addColorStop(0, disabled ? "#6a7070" : "#c2d6da");
      roller.addColorStop(0.4, disabled ? "#434949" : "#74919a");
      roller.addColorStop(1, disabled ? "#1c2121" : "#1a3037");
      ctx.fillStyle = roller;
      roundedRectPath(ctx, rx - 7, -halfH + 9, 14, zone.height - 18, 5);
      ctx.fill();
      ctx.strokeStyle = "rgba(2,8,10,0.85)";
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = "#c9a05c";
      ctx.beginPath();
      ctx.ellipse(rx, -halfH + 12, 5, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(rx, halfH - 12, 5, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
      var spin = disabled ? 0 : (time * 30 * end) % 12;
      ctx.strokeStyle = "rgba(200,240,248,0.35)";
      ctx.lineWidth = 1.4;
      for (var rb = 0; rb < 4; rb += 1) {
        var ry = -halfH + 18 + rb * 12 + spin;
        if (ry > halfH - 18) { continue; }
        ctx.beginPath();
        ctx.moveTo(rx - 5, ry);
        ctx.lineTo(rx + 5, ry);
        ctx.stroke();
      }
    });
    // 履带
    var beltTop = -halfH + 10;
    var beltH = zone.height - 20;
    ctx.save();
    roundedRectPath(ctx, -halfW + 16, beltTop, zone.width - 32, beltH, 4);
    ctx.clip();
    var belt = ctx.createLinearGradient(0, beltTop, 0, beltTop + beltH);
    belt.addColorStop(0, disabled ? "#2e3434" : "#223a42");
    belt.addColorStop(0.5, disabled ? "#1c2222" : "#102227");
    belt.addColorStop(1, disabled ? "#0e1313" : "#071316");
    ctx.fillStyle = belt;
    ctx.fillRect(-halfW + 16, beltTop, zone.width - 32, beltH);
    var flow = disabled ? 0 : (time * 46) % 22;
    for (var x = -halfW + 16 - 22; x < halfW - 16 + 22; x += 22) {
      var px = x + flow;
      ctx.fillStyle = disabled ? "rgba(120,120,120,0.16)" : "rgba(130,220,235,0.10)";
      ctx.fillRect(px, beltTop, 12, beltH);
      ctx.fillStyle = "rgba(2,8,10,0.55)";
      ctx.fillRect(px + 12, beltTop, 3, beltH);
      ctx.strokeStyle = disabled ? "rgba(130,130,130,0.22)" : "rgba(130,230,242,0.55)";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(px + 14, beltTop + 4);
      ctx.lineTo(px + 22, beltTop + beltH / 2);
      ctx.lineTo(px + 14, beltTop + beltH - 4);
      ctx.stroke();
    }
    ctx.restore();
    // 磁力导轨
    if (!disabled) {
      ctx.save();
      ctx.shadowColor = "rgba(80,225,255,0.9)";
      ctx.shadowBlur = 8;
      ctx.fillStyle = "rgba(110,232,246,0.6)";
      ctx.fillRect(-halfW + 16, beltTop, zone.width - 32, 2);
      ctx.fillRect(-halfW + 16, beltTop + beltH - 2, zone.width - 32, 2);
      ctx.restore();
    }
    [[-halfW + 6, -halfH + 6], [halfW - 6, -halfH + 6], [-halfW + 6, halfH - 6], [halfW - 6, halfH - 6]].forEach(function (bp) {
      ftBolt(ctx, bp[0], bp[1], 2);
    });
    ctx.restore();
    // 控制箱
    var control = trap.parts && trap.parts[0];
    if (control) {
      billboardAt(ctx, control.x, control.y, function (g) {
        g.fillStyle = "rgba(2,6,8,0.55)";
        g.beginPath();
        g.ellipse(0, 3, 18, 6, 0, 0, Math.PI * 2);
        g.fill();
        var box = g.createLinearGradient(-14, 0, 14, 0);
        box.addColorStop(0, control.alive && !disabled ? "#7c9ca4" : "#3a4242");
        box.addColorStop(0.5, control.alive && !disabled ? "#45626b" : "#242c2c");
        box.addColorStop(1, control.alive && !disabled ? "#1b3038" : "#151c1c");
        g.fillStyle = box;
        roundedRectPath(g, -14, -26, 28, 28, 4);
        g.fill();
        g.strokeStyle = "rgba(2,8,10,0.9)";
        g.lineWidth = 1.6;
        g.stroke();
        g.fillStyle = "rgba(3,10,13,0.9)";
        roundedRectPath(g, -9, -22, 18, 10, 2);
        g.fill();
        if (control.alive && !disabled) {
          g.strokeStyle = "rgba(110,235,250,0.85)";
          g.lineWidth = 1.2;
          g.beginPath();
          g.moveTo(-7, -17);
          g.lineTo(-4, -19);
          g.lineTo(-1, -15);
          g.lineTo(2, -18);
          g.lineTo(5, -16);
          g.lineTo(7, -18);
          g.stroke();
        }
        var lampOn = control.alive && !disabled;
        g.save();
        if (lampOn) { g.shadowColor = "#ffd166"; g.shadowBlur = 6; }
        g.fillStyle = lampOn ? (Math.sin(time * 4) > 0 ? "#ffd166" : "#8e6d2f") : "#555";
        g.beginPath();
        g.arc(-6, -7, 2, 0, Math.PI * 2);
        g.fill();
        g.restore();
        g.fillStyle = lampOn ? "#8ff2ff" : "#555";
        g.beginPath();
        g.arc(0, -7, 2, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = lampOn ? "#9bf0b0" : "#555";
        g.beginPath();
        g.arc(6, -7, 2, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "#7fa0a7";
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(8, -26);
        g.lineTo(10, -38);
        g.stroke();
        g.fillStyle = lampOn ? "#8ff2ff" : "#555";
        g.beginPath();
        g.arc(10, -39, 1.6, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "rgba(6,12,14,0.85)";
        g.lineWidth = 2.2;
        g.beginPath();
        g.moveTo(-10, -1);
        g.quadraticCurveTo(-18, 2, -22, 8);
        g.stroke();
      });
    }
  }

  var TRAP_PAINTERS = {
    electromagneticField: drawElectromagneticFieldM25,
    electromagneticBarrier: drawElectromagneticBarrierM25,
    highVoltageCapacitor: drawHighVoltageCapacitorM25,
    proximityMine: drawProximityMineM25,
    magneticConveyor: drawMagneticConveyorM25,
    droneStation: drawDroneStationM25,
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

  function drawTrapInstance(game, context, trap, elapsed) {
    if (!trap) { return; }
    if (!trap.alive && !trap.broken) { return; }
    var definition = TankGame.ReworkConfig && TankGame.ReworkConfig.traps && TankGame.ReworkConfig.traps[trap.type];
    if (!definition && TankGame.ReworkRules && TankGame.ReworkRules.getTrapDefinition) {
      definition = TankGame.ReworkRules.getTrapDefinition(trap.type);
    }
    if (!definition) { return; }
    var painter = TRAP_PAINTERS[trap.type];
    if (!painter) { return; }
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

  function drawAllTraps(game, context) {
    if (!game || !context) { return; }
    var traps = game.traps || [];
    var elapsed = game.elapsed || 0;
    for (var index = 0; index < traps.length; index += 1) {
      drawTrapInstance(game, context, traps[index], elapsed);
    }
  }

  // 2026-12-28：M2.5 重画后电容箱 / 电磁场 / 无人机站点 / 电磁栏杆明显长高，
  // 继续整批画在坦克下面会出现「坦克压住线圈柱」。2.5D 下把这四类挂进深度队列，
  // 与坦克 / 城墙按 baseY 混排；地雷、传送带等贴地机关仍在预绘制阶段画。
  var DEPTH_TRAP_TYPES = {
    highVoltageCapacitor: true,
    electromagneticField: true,
    droneStation: true,
    electromagneticBarrier: true,
    // 2026-12-28 夜班：其余五环境的立式 / 高机关也进入 2.5D 深度排序。
    spikeTrap: true,
    poisonArrowWall: true,
    stonePendulum: true,
    sacredBrazier: true,
    sacrificeAltar: true,
    resurrectionAltar: true,
    sarcophagus: true,
    gasBarrel: true,
    acidDrip: true,
    explosiveBarrel: true,
    thunderCloud: true,
    icicle: true,
    heater: true
  };
  S.appendTrapDepthItems = function (game, context, depthItems) {
    if (!game || !context || !depthItems || typeof depthItems.push !== "function") { return false; }
    var traps = game.traps || [];
    var elapsed = game.elapsed || 0;
    for (var index = 0; index < traps.length; index += 1) {
      var trap = traps[index];
      if (!trap || (!trap.alive && !trap.broken)) { continue; }
      if (DEPTH_TRAP_TYPES[trap.type]) {
        (function (instance) {
          depthItems.push({
            depth: instance.y + 8,
            draw: function () {
              if (TankGame.Native25D && TankGame.Native25D.drawTrap && TankGame.Native25D.drawTrap(context, instance)) { return; }
              drawTrapInstance(game, context, instance, elapsed);
            }
          });
        }(trap));
      } else {
        drawTrapInstance(game, context, trap, elapsed);
      }
    }
    return true;
  };

  // 接管绘制入口：保留 rework-traps.js 的原始 drawTraps 作为回退。
  if (TankGame.Game && TankGame.Game.prototype) {
    TankGame.Game.prototype.drawTraps = function (context) { drawAllTraps(this, context); };
  }
})(window);
