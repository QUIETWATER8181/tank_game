// 钢铁征途 · 无尽未来科技攻城城堡 2.5D 白盒 / 表现层（M1/M2）
// 只读 worldMap.siege 的规则状态；不复制数值、不调用旧 21 结构模块 painter。
(function () {
  "use strict";
  var TankGame = window.TankGame = window.TankGame || {};
  var Art = {};
  var LIFT = 32;

  function roundedPath(context, x, y, width, height, radius) {
    var r = Math.max(0, Math.min(radius, width / 2, height / 2));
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

  function topRect(structure, lift) {
    return {
      x: structure.x - structure.width / 2,
      y: structure.y - structure.height / 2 - lift,
      width: structure.width,
      height: structure.height
    };
  }

  function drawShadow(context, structure) {
    context.save();
    context.fillStyle = "rgba(0, 0, 0, 0.34)";
    context.fillRect(structure.x - structure.width / 2 + 8, structure.y + structure.height / 2 - 5,
      structure.width + 4, Math.max(10, structure.height * 0.42));
    context.restore();
  }

  function drawBlock(context, structure, options) {
    options = options || {};
    var lift = options.lift || LIFT;
    var w = structure.width;
    var h = structure.height;
    var left = structure.x - w / 2;
    var top = structure.y - h / 2;
    var flash = structure.hitFlash > 0;
    var healed = structure.repairedFlash > 0;
    drawShadow(context, structure);
    context.save();
    var front = context.createLinearGradient(0, top + h - lift, 0, top + h);
    front.addColorStop(0, options.frontTop || "#1f4d5d");
    front.addColorStop(1, options.frontBottom || "#0b222b");
    context.fillStyle = front;
    context.fillRect(left, top + h - lift, w, lift);
    var face = context.createLinearGradient(left, top, left + w, top + h);
    face.addColorStop(0, flash ? "#d6f7ff" : (options.faceTop || "#2d6475"));
    face.addColorStop(1, flash ? "#8fdff1" : (options.faceBottom || "#183f4f"));
    context.fillStyle = face;
    context.fillRect(left, top - lift, w, h);
    context.strokeStyle = flash ? "#e9fdff" : (options.edge || "#74e2f6");
    context.lineWidth = options.edgeWidth || 2.2;
    context.strokeRect(left + 1, top - lift + 1, w - 2, h - 2);
    // 2026-12-25 反馈轮：维修不再把整面冲淡成浅绿白（曾被当成贴图 BUG），
    // 改为保留原材质 + 半透明绿调 + 绿描边，治疗反馈仍然可读。
    if (healed && !flash) {
      context.globalAlpha = 0.24;
      context.fillStyle = "#8ee8b9";
      context.fillRect(left, top - lift, w, h);
      context.globalAlpha = 0.9;
      context.strokeStyle = "#9fe8c0";
      context.lineWidth = 2;
      context.strokeRect(left + 1, top - lift + 1, w - 2, h - 2);
      context.globalAlpha = 1;
    }
    context.globalAlpha = 0.42;
    context.strokeStyle = options.panel || "#9cecff";
    context.lineWidth = 1;
    if (w >= h) {
      for (var px = left + 24; px < left + w - 8; px += 44) {
        context.beginPath();
        context.moveTo(px, top - lift + 5);
        context.lineTo(px, top + h - lift - 5);
        context.stroke();
      }
    } else {
      for (var py = top - lift + 24; py < top + h - lift - 8; py += 44) {
        context.beginPath();
        context.moveTo(left + 5, py);
        context.lineTo(left + w - 5, py);
        context.stroke();
      }
    }
    context.globalAlpha = 1;
    context.strokeStyle = "rgba(180,245,255,0.32)";
    context.lineWidth = 1.2;
    context.beginPath();
    context.moveTo(left + 3, top + h - lift);
    context.lineTo(left + w - 3, top + h - lift);
    context.stroke();
    context.restore();
  }

  function drawBar(context, structure, color, label) {
    if (!structure || !structure.alive || !isFinite(structure.maxHealth) || structure.maxHealth <= 0) { return; }
    var width = Math.max(56, Math.min(118, structure.width + 14));
    var x = structure.x - width / 2;
    var y = structure.y - structure.height / 2 - LIFT - 17;
    var ratio = Math.max(0, Math.min(1, structure.health / structure.maxHealth));
    context.save();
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
      context.fillText(label, structure.x, y - 4);
    }
    context.restore();
  }

  // 2026-12-27：已毁结构的统一残骸表现（焦黑锯齿 + 焦痕 + 余烟），替代「完好色块」。
  function drawDestroyedRemains(context, structure) {
    var time = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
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
    for (var smoke = 0; smoke < 3; smoke += 1) {
      var ph = (time * 0.3 + smoke * 0.31) % 1;
      context.globalAlpha = (1 - ph) * 0.24;
      context.fillStyle = "#6e6a62";
      context.beginPath();
      context.arc(structure.x - 6 + Math.sin(time + smoke) * 5, top + h - LIFT - 10 - ph * 30, 5 + ph * 8, 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;
    context.restore();
  }

  function drawCore(context, citadel, structure) {
    var shielded = citadel.pylon && citadel.pylon.alive && structure.alive;
    var time = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
    if (shielded) {
      context.save();
      var pulse = 0.5 + Math.sin(time * 3.2) * 0.12;
      context.globalAlpha = (structure.shieldFlash > 0 ? 0.55 : 0.22) + pulse * 0.18;
      context.fillStyle = "rgba(89, 222, 255, 0.22)";
      context.beginPath();
      context.arc(structure.x, structure.y, 155, 0, Math.PI * 2);
      context.fill();
      context.globalAlpha = structure.shieldFlash > 0 ? 1 : 0.74;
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
    drawBlock(context, structure, {
      lift: 44, faceTop: "#715a2c", faceBottom: "#3e341d", frontTop: "#4f3c20", frontBottom: "#1d1810",
      edge: structure.alive ? "#ffe08b" : "#7c7564", panel: "#ffe7a5", edgeWidth: 2.8
    });
    if (structure.alive) {
      context.save();
      context.translate(structure.x, structure.y - 34);
      context.fillStyle = "rgba(255, 221, 124, 0.92)";
      context.strokeStyle = "#fff5c9";
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(0, -22); context.lineTo(16, -8); context.lineTo(10, 16); context.lineTo(-10, 16); context.lineTo(-16, -8);
      context.closePath();
      context.fill();
      context.stroke();
      context.fillStyle = "#523d18";
      context.beginPath();
      context.arc(0, -1, 5 + Math.sin(time * 4) * 1.1, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
    drawBar(context, structure, structure.alive ? (shielded ? "#69dcff" : "#ffd166") : "#777777",
      shielded ? "核心 · 护盾在线" : (structure.alive ? "核心" : "核心已毁"));
  }

  function drawPylon(context, citadel, structure) {
    if (!structure.alive) {
      drawDestroyedRemains(context, structure);
      drawBar(context, structure, "#777777", "供能塔已毁");
      return;
    }
    drawBlock(context, structure, {
      lift: 38, faceTop: "#2c7189", faceBottom: "#173d4d", frontTop: "#1b5167", frontBottom: "#0b1d26",
      edge: structure.alive ? "#7beeff" : "#526b74", panel: "#a7f3ff", edgeWidth: 2.5
    });
    if (structure.alive) {
      context.save();
      context.translate(structure.x, structure.y - 38);
      context.strokeStyle = "#d7fbff";
      context.fillStyle = "#7fe9ff";
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(3, -21); context.lineTo(-11, 2); context.lineTo(-1, 2); context.lineTo(-7, 21); context.lineTo(12, -5); context.lineTo(2, -5);
      context.closePath();
      context.fill();
      context.stroke();
      context.globalAlpha = 0.35 + Math.sin(Date.now() / 160) * 0.1;
      context.beginPath();
      context.arc(0, 0, 34, 0, Math.PI * 2);
      context.stroke();
      context.restore();
    }
    drawBar(context, structure, structure.alive ? "#69dcff" : "#777777", structure.alive ? "供能塔" : "供能塔已毁");
  }

  function drawRepairBeacon(context, structure) {
    if (!structure.alive) {
      drawDestroyedRemains(context, structure);
      drawBar(context, structure, "#777777", "维修信标已毁");
      return;
    }
    drawBlock(context, structure, {
      lift: 26, faceTop: "#2d6b57", faceBottom: "#173d35", frontTop: "#1c4e43", frontBottom: "#0a1d1a",
      edge: structure.alive ? "#91e8b9" : "#586d68", panel: "#c5ffe1", edgeWidth: 2.3
    });
    if (structure.alive) {
      context.save();
      context.translate(structure.x, structure.y - 27);
      context.strokeStyle = "#e1fff0";
      context.lineWidth = 4;
      context.lineCap = "round";
      context.beginPath();
      context.moveTo(0, -11); context.lineTo(0, 11);
      context.moveTo(-11, 0); context.lineTo(11, 0);
      context.stroke();
      context.restore();
    }
    drawBar(context, structure, structure.alive ? "#8ee8b9" : "#777777", structure.alive ? "维修信标" : "维修信标已毁");
  }

  function drawWinch(context, structure) {
    if (!structure.alive) {
      drawDestroyedRemains(context, structure);
      drawBar(context, structure, "#777777", "绞盘已毁");
      return;
    }
    drawBlock(context, structure, {
      lift: 18, faceTop: "#81672c", faceBottom: "#493918", frontTop: "#5e4c24", frontBottom: "#211b0d",
      edge: structure.alive ? "#ffd166" : "#716a59", panel: "#ffeab0", edgeWidth: 2
    });
    if (structure.alive) {
      context.save();
      context.translate(structure.x, structure.y - 18);
      context.strokeStyle = "#fff0b5";
      context.lineWidth = 2;
      context.beginPath();
      context.arc(0, 0, 9, 0, Math.PI * 2);
      context.stroke();
      for (var i = 0; i < 4; i += 1) {
        var angle = i * Math.PI / 4;
        context.beginPath();
        context.moveTo(Math.cos(angle) * 12, Math.sin(angle) * 12);
        context.lineTo(Math.cos(angle) * 16, Math.sin(angle) * 16);
        context.stroke();
      }
      context.restore();
    }
    drawBar(context, structure, structure.alive ? "#ffd166" : "#777777", structure.alive ? "绞盘" : "绞盘已毁");
  }

  function drawBreach(context, structure) {
    if (!structure.alive) {
      context.save();
      context.fillStyle = "rgba(14, 32, 40, 0.7)";
      context.fillRect(structure.x - structure.width / 2 - 8, structure.y - structure.height / 2, structure.width + 16, structure.height);
      context.fillStyle = "#8e5d45";
      [[-12, -42, 14, 11], [7, -15, 18, 13], [-4, 18, 15, 10], [11, 44, 12, 9]].forEach(function (r) {
        context.save();
        context.translate(structure.x + r[0], structure.y + r[1]);
        context.rotate(r[0] * 0.08);
        context.fillRect(-r[2] / 2, -r[3] / 2, r[2], r[3]);
        context.restore();
      });
      context.restore();
      return;
    }
    drawBlock(context, structure, {
      lift: LIFT, faceTop: "#a9543f", faceBottom: "#642e27", frontTop: "#74382d", frontBottom: "#281311",
      edge: "#ff9d72", panel: "#ffd0b5", edgeWidth: 2.4
    });
    context.save();
    context.strokeStyle = "rgba(255, 221, 191, 0.75)";
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(structure.x - 5, structure.y - structure.height / 2 + 10);
    context.lineTo(structure.x + 4, structure.y - 20);
    context.lineTo(structure.x - 3, structure.y + 10);
    context.lineTo(structure.x + 5, structure.y + structure.height / 2 - 10);
    context.stroke();
    context.restore();
    drawBar(context, structure, "#ff9d72", "西侧爆破点");
  }

  function drawGate(context, citadel, structure) {
    var left = structure.x - structure.width / 2;
    var right = structure.x + structure.width / 2;
    var top = structure.y - structure.height / 2;
    var bottom = structure.y + structure.height / 2;
    context.save();
    // 门框
    context.fillStyle = "#14323e";
    context.fillRect(left - 10, top - LIFT - 4, 12, structure.height + LIFT + 8);
    context.fillRect(right - 2, top - LIFT - 4, 12, structure.height + LIFT + 8);
    context.strokeStyle = "#70dff4";
    context.lineWidth = 1.7;
    context.strokeRect(left - 10, top - LIFT - 4, 12, structure.height + LIFT + 8);
    context.strokeRect(right - 2, top - LIFT - 4, 12, structure.height + LIFT + 8);
    if (structure.state === "closed" || structure.state === "opening") {
      var progress = structure.state === "opening" ? Math.max(0, Math.min(1, 1 - structure.stateTimer / structure.openDuration)) : 0;
      var doorLift = progress * 44;
      context.globalAlpha = 1 - progress * 0.35;
      drawBlock(context, {
        x: structure.x, y: structure.y, width: structure.width, height: structure.height,
        hitFlash: structure.hitFlash, repairedFlash: structure.repairedFlash
      }, {
        lift: 32 - doorLift * 0.5, faceTop: "#a55e2c", faceBottom: "#593418", frontTop: "#6b3f22", frontBottom: "#26150c",
        edge: "#ffc46b", panel: "#ffe6a8", edgeWidth: 2.4
      });
      context.globalAlpha = 1 - progress * 0.25;
      context.strokeStyle = "rgba(255, 215, 150, 0.7)";
      context.lineWidth = 2;
      for (var bar = left + 12; bar < right - 5; bar += 14) {
        context.beginPath();
        context.moveTo(bar, top - 25);
        context.lineTo(bar, bottom - 8);
        context.stroke();
      }
      context.globalAlpha = 1;
      drawBar(context, structure, "#ffc46b", structure.state === "opening" ? "正门 · 开启中" : "正门");
    } else {
      context.fillStyle = "rgba(4, 15, 21, 0.62)";
      context.fillRect(left, top - 5, structure.width, structure.height + 8);
      context.strokeStyle = "rgba(255, 196, 107, 0.55)";
      context.lineWidth = 2;
      context.setLineDash([6, 6]);
      context.beginPath();
      context.moveTo(left, bottom + 4); context.lineTo(right, bottom + 4);
      context.stroke();
      context.setLineDash([]);
    }
    context.restore();
  }

  function drawStructure(context, citadel, structure) {
    if (structure === citadel.core) { drawCore(context, citadel, structure); return; }
    if (structure === citadel.gate) { drawGate(context, citadel, structure); return; }
    if (structure === citadel.breach) { drawBreach(context, structure); return; }
    if (structure === citadel.winch) { drawWinch(context, structure); return; }
    if (structure === citadel.pylon) { drawPylon(context, citadel, structure); return; }
    if (structure === citadel.repairBeacon) { drawRepairBeacon(context, structure); return; }
    drawBlock(context, structure, { lift: LIFT });
  }

  function drawGround(context, game) {
    var citadel = game && game.siege;
    if (!citadel) { return; }
    var b = citadel.bounds;
    var time = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
    context.save();
    // 城外施工带 / 集火区底纹
    context.fillStyle = "rgba(26, 72, 87, 0.10)";
    context.fillRect(citadel.reserve.x, citadel.reserve.y, citadel.reserve.width, citadel.reserve.height);
    context.strokeStyle = "rgba(102, 225, 247, 0.20)";
    context.lineWidth = 2;
    context.setLineDash([16, 14]);
    context.strokeRect(citadel.reserve.x + 4, citadel.reserve.y + 4, citadel.reserve.width - 8, citadel.reserve.height - 8);
    context.setLineDash([]);
    // 城墙根阴影：按每段墙投影（阵地放大后外轮廓是 L 形，不能再用整块外框矩形）
    context.fillStyle = "rgba(0, 0, 0, 0.22)";
    citadel.walls.forEach(function (wall) {
      context.fillRect(wall.x - wall.width / 2 - 7, wall.y + wall.height / 2 - 2, wall.width + 14, wall.height + 12);
    });
    // 内院合金地台：L 形（北殿 + 东南扩展院）；无 court 配置时回退旧整块外框
    var courts = Array.isArray(citadel.court) && citadel.court.length ? citadel.court : [{
      x: b.x + 30, y: b.y + 30, width: b.width - 60, height: b.height - 60
    }];
    courts.forEach(function (court) {
      context.fillStyle = "#102f3a";
      context.fillRect(court.x, court.y, court.width, court.height);
      context.fillStyle = "rgba(47, 116, 132, 0.18)";
      context.fillRect(court.x, court.y, court.width, Math.min(150, court.height));
      context.strokeStyle = "rgba(111, 226, 247, 0.14)";
      context.lineWidth = 1;
      for (var gx = court.x + 30; gx < court.x + court.width - 10; gx += 60) {
        context.beginPath(); context.moveTo(gx, court.y); context.lineTo(gx, court.y + court.height); context.stroke();
      }
      for (var gy = court.y + 30; gy < court.y + court.height - 10; gy += 60) {
        context.beginPath(); context.moveTo(court.x, gy); context.lineTo(court.x + court.width, gy); context.stroke();
      }
    });
    // 核心→正门导引（L 形折线，替代旧中轴直线）
    context.strokeStyle = "rgba(255, 221, 124, 0.16)";
    context.lineWidth = 3;
    context.setLineDash([8, 12]);
    var axisMidY = Math.round((citadel.core.y + citadel.gate.y) / 2);
    context.beginPath();
    context.moveTo(citadel.core.x, citadel.core.y + citadel.core.height / 2 + 16);
    context.lineTo(citadel.core.x, axisMidY);
    context.lineTo(citadel.gate.x, axisMidY);
    context.lineTo(citadel.gate.x, citadel.gate.y - citadel.gate.height / 2 - 8);
    context.stroke();
    context.setLineDash([]);
    if (citadel.pylon.alive) {
      context.strokeStyle = "rgba(102, 225, 247, " + (0.15 + Math.sin(time * 2.4) * 0.04).toFixed(3) + ")";
      context.lineWidth = 5;
      context.beginPath();
      context.arc(citadel.pylon.x, citadel.pylon.y, 58, 0, Math.PI * 2);
      context.stroke();
    }
    context.restore();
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

  Art.prewarm = function () { return true; };
  Art.drawGround = drawGround;
  Art.appendDepthItems = appendDepthItems;
  Art.drawFlat = drawFlat;
  Art.drawStructure = drawStructure;
  TankGame.SiegeArt = Art;
}());
