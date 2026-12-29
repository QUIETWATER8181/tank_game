(function () {
  "use strict";

  var TankGame = window.TankGame = window.TankGame || {};
  var Config = TankGame.Config;

  var tankSpriteDefinitions = {
    player: { scale: 0.13, muzzleDistance: 44, pixelated: false },
    enemy: { scale: 0.34, muzzleDistance: 46, pixelated: false },
    elite: { scale: 0.18, muzzleDistance: 49, pixelated: true },
    boss: { scale: 0.27, muzzleDistance: 56, pixelated: false }
  };
  // 贴图内容（alpha 包围盒）在 visualScale = 1 时的地面足迹（世界像素）。
  // 2.5D 斜俯视下车体顶面随地面一起压扁，所以可见足迹的宽 / 深比整张 512 画布小得多；
  // 命中与深度排序都按这里的真实足迹走，不再拿画布尺寸或旧的小圆硬套。
  var tankFootprints = {
    player: { halfWidth: 31.6, halfDepth: 16.1, hitRadius: 32 },
    enemy: { halfWidth: 33.7, halfDepth: 22.4, hitRadius: 30 },
    elite: { halfWidth: 40.2, halfDepth: 27.6, hitRadius: 36 },
    boss: { halfWidth: 43.1, halfDepth: 23.8, hitRadius: 39 }
  };
  var TURRET_HIT_RADIUS = 40;
  var TURRET_HALF_DEPTH = 40;
  var tankSprites = {};
  var futureTechSprites = {};
  var silverTankSprites = {};
  var lavaCoreSprites = {};

  Object.keys(tankSpriteDefinitions).forEach(function (key) {
    var hull = new Image();
    var turret = new Image();
    hull.decoding = "async";
    turret.decoding = "async";
    hull.src = "assets/images/tanks/" + key + "-hull.png";
    turret.src = "assets/images/tanks/" + key + "-turret.png";
    tankSprites[key] = { hull: hull, turret: turret };
  });

  function getFutureTechSprites() {
    if (futureTechSprites.hull && futureTechSprites.turret) { return futureTechSprites; }
    ["hull", "turret"].forEach(function (layer) {
      var image = new Image();
      image.decoding = "async";
      image.src = "assets/images/tanks/future-tech-" + layer + ".png";
      futureTechSprites[layer] = image;
    });
    return futureTechSprites;
  }

  function getSilverTankSprites() {
    if (silverTankSprites.hull && silverTankSprites.turret) { return silverTankSprites; }
    ["hull", "turret"].forEach(function (layer) {
      var image = new Image();
      image.decoding = "async";
      image.src = "assets/images/tanks/silver-tank-" + layer + ".png";
      silverTankSprites[layer] = image;
    });
    return silverTankSprites;
  }

  function getLavaCoreSprites() {
    if (lavaCoreSprites.hull && lavaCoreSprites.turret) { return lavaCoreSprites; }
    ["hull", "turret"].forEach(function (layer) {
      var image = new Image();
      image.decoding = "async";
      image.src = "assets/images/tanks/lava-core-" + layer + ".png";
      lavaCoreSprites[layer] = image;
    });
    return lavaCoreSprites;
  }

  function wrapAngle(angle) {
    while (angle > Math.PI) { angle -= Math.PI * 2; }
    while (angle < -Math.PI) { angle += Math.PI * 2; }
    return angle;
  }

  function getTankSpriteKey(tank) {
    if (tank.team === "player") { return "player"; }
    if (tank.isBoss || tank.isBossClone) { return "boss"; }
    if (tank.isElite) { return "elite"; }
    return "enemy";
  }

  function spriteReady(image) {
    return Boolean(image && image.complete && image.naturalWidth > 0);
  }

  // 坦克侧壁：把贴图剪影按三档色阶预渲染成 256px 的图，绘制时按高度一层层叠出厚度。
  // 用硬切色阶而不是渐变，保持和贴图一致的 2D 手绘感。
  var SIDE_TONES = ["#0a100d", "#141d19", "#233029"];
  var SIDE_STEPS = 6;
  var sideCache = {};

  function getSideSilhouette(image, tone) {
    var key = (image.src || "sprite") + "|" + tone;
    if (Object.prototype.hasOwnProperty.call(sideCache, key)) {
      return sideCache[key];
    }
    var surface = document.createElement("canvas");
    surface.width = 256;
    surface.height = 256;
    var surfaceContext = surface.getContext ? surface.getContext("2d") : null;
    if (!surfaceContext) {
      sideCache[key] = null;
      return null;
    }
    surfaceContext.drawImage(image, 0, 0, 256, 256);
    surfaceContext.globalCompositeOperation = "source-in";
    surfaceContext.fillStyle = tone;
    surfaceContext.fillRect(0, 0, 256, 256);
    sideCache[key] = surface;
    return surface;
  }

  function drawTankSide(context, image, tank, angle, drawY, definition, extrude) {
    var scale = (tank.visualScale || 1) * definition.scale;
    var ghost = tank.ghost ? 0.28 : 1;
    for (var step = 0; step < SIDE_STEPS; step += 1) {
      var tone = SIDE_TONES[Math.min(SIDE_TONES.length - 1, Math.floor(step / SIDE_STEPS * SIDE_TONES.length))];
      var silhouette = getSideSilhouette(image, tone);
      if (!silhouette) { return; }
      context.save();
      context.globalAlpha = ghost;
      context.translate(tank.x, drawY + extrude * (1 - step / SIDE_STEPS));
      context.rotate(angle);
      context.scale(scale, scale);
      context.drawImage(silhouette, -256, -256, 512, 512);
      context.restore();
    }
  }

  // 斜视下的「广告牌」：抵消全局的纵向压扁，让贴在坦克上的精灵保持原比例。
  function billboard(context) {
    if (TankGame.View && TankGame.View.isPitched()) { context.scale(1, 1 / TankGame.View.k); }
  }

  function drawSpriteLayer(context, image, tank, angle, drawY, definition, shadow, extrude) {
    if (!shadow && extrude > 0) {
      drawTankSide(context, image, tank, angle, drawY, definition, extrude);
    }
    context.save();
    context.globalAlpha = shadow ? 0.48 : (tank.stealthed ? 0.18 : (tank.ghost ? 0.28 : 1));
    context.translate(tank.x, drawY);
    context.rotate(angle);
    context.scale((tank.visualScale || 1) * definition.scale, (tank.visualScale || 1) * definition.scale);
    context.imageSmoothingEnabled = !definition.pixelated;
    context.shadowColor = "rgba(0, 0, 0, 0.6)";
    context.shadowBlur = 8 / definition.scale;
    context.shadowOffsetY = 5 / definition.scale;
    if (tank.team === "player" && tank.skin && tank.skin !== "default" && tank.skin !== "futureTech" && tank.skin !== "silverTank" && tank.skin !== "lavaCore") {
      context.filter = tank.skin === "red" ? "hue-rotate(320deg) saturate(1.8)" :
        (tank.skin === "yellow" ? "hue-rotate(28deg) saturate(1.9) brightness(1.12)" :
          (tank.skin === "blue" ? "hue-rotate(175deg) saturate(1.7) brightness(0.96)" : "hue-rotate(72deg) saturate(1.35) brightness(0.9)"));
    }
    if (tank.hitFlash > 0) {
      context.filter = "brightness(1.75) saturate(0.45)";
    } else if (tank.burning) {
      context.filter = "brightness(1.2) saturate(3.4) hue-rotate(-18deg)";
    } else if (tank.team === "enemy" && tank.environmentId && !shadow) {
      context.filter = {
        futureTech: "hue-rotate(170deg) saturate(1.45) brightness(1.12)",
        ancientRuins: "sepia(0.55) saturate(1.25) hue-rotate(-16deg) brightness(1.05)",
        darkTunnel: "brightness(0.68) saturate(0.8) hue-rotate(38deg)",
        forbiddenLab: "hue-rotate(68deg) saturate(1.45) brightness(0.96)",
        cloudOcean: "hue-rotate(182deg) saturate(0.85) brightness(1.22)",
        frostOutpost: "hue-rotate(164deg) saturate(0.58) brightness(1.38)"
      }[tank.environmentId] || "none";
    } else if (shadow) {
      context.filter = "sepia(0.9) saturate(2.2) hue-rotate(225deg) brightness(0.72)";
    }
    // 坦克材质精修：首次绘制时把原版贴图预渲染成带倒角 / 受光 / 积尘 / 划痕的增强图；
    // 阴影剪影仍用原图，避免把增强后的高光也染成阴影色。原版 PNG 文件不变。
    var drawImageSource = (!shadow && TankGame.TankArt && TankGame.TankArt.getEnhancedSprite)
      ? TankGame.TankArt.getEnhancedSprite(image, tank, shadow)
      : image;
    context.drawImage(drawImageSource, -256, -256);
    context.restore();
  }

  function drawFutureTechEffects(context, tank, drawY, foreground) {
    var time = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
    var scale = tank.visualScale || 1;
    var pulse = 0.82 + Math.sin(time * 5.5 + tank.x * 0.01) * 0.18;
    var spin = time * 1.7;
    context.save();
    context.translate(tank.x, drawY);
    billboard(context);
    context.globalAlpha = tank.ghost ? 0.25 : 1;
    context.globalCompositeOperation = "lighter";
    if (!foreground) {
      context.fillStyle = "rgba(35, 73, 255, " + (0.08 + pulse * 0.05) + ")";
      context.shadowColor = "#315dff";
      context.shadowBlur = 24 * scale;
      context.beginPath();
      context.ellipse(0, 3 * scale, 43 * scale, 32 * scale, tank.bodyAngle, 0, Math.PI * 2);
      context.fill();
      context.restore();
      return;
    }
    context.shadowBlur = 18;
    context.shadowColor = "#27dfff";
    context.strokeStyle = "rgba(40, 224, 255, 0.32)";
    context.lineWidth = 1.6 * scale;
    context.beginPath();
    context.arc(0, 0, (34 + pulse * 2) * scale, spin, spin + Math.PI * 1.35);
    context.stroke();
    context.strokeStyle = "rgba(151, 86, 255, 0.62)";
    context.beginPath();
    context.arc(0, 0, 39 * scale, -spin * 0.8, -spin * 0.8 + Math.PI * 1.1);
    context.stroke();
    context.setLineDash([5 * scale, 4 * scale]);
    context.strokeStyle = "rgba(54, 196, 255, 0.78)";
    context.lineWidth = 1.8 * scale;
    context.beginPath();
    context.arc(0, 0, 44 * scale, spin * 0.6, spin * 0.6 + Math.PI * 1.6);
    context.stroke();
    context.setLineDash([]);
    [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5].forEach(function (offset, index) {
      var angle = spin * (index % 2 ? -0.45 : 0.55) + offset;
      var distance = (39 + (index % 2) * 5) * scale;
      context.fillStyle = index % 2 ? "#a472ff" : "#65efff";
      context.shadowColor = context.fillStyle;
      context.shadowBlur = 10 * scale;
      context.beginPath();
      context.arc(Math.cos(angle) * distance, Math.sin(angle) * distance, 1.7 * scale, 0, Math.PI * 2);
      context.fill();
    });
    context.restore();
  }

  function drawFutureTechBulletTrail(context, bullet, x, y) {
    var pitchK = TankGame.View && TankGame.View.isPitched() ? TankGame.View.k : 1;
    var directionX = Math.cos(bullet.angle);
    var directionY = Math.sin(bullet.angle) * pitchK;
    var directionLength = Math.hypot(directionX, directionY) || 1;
    directionX /= directionLength;
    directionY /= directionLength;
    var distances = [10, 21, 35, 52];
    context.save();
    context.translate(x, y);
    billboard(context);
    context.globalCompositeOperation = "lighter";
    context.lineCap = "round";
    distances.forEach(function (distance, index) {
      var alpha = 0.5 - index * 0.095;
      var tailX = -directionX * distance;
      var tailY = -directionY * distance;
      context.strokeStyle = index % 2 ? "rgba(117, 89, 255, " + alpha + ")" : "rgba(38, 207, 255, " + alpha + ")";
      context.lineWidth = Math.max(1, 5 - index);
      context.shadowColor = index % 2 ? "#8d65ff" : "#25d9ff";
      context.shadowBlur = 12;
      context.beginPath();
      context.moveTo(-directionX * Math.max(1, distance - 11), -directionY * Math.max(1, distance - 11));
      context.lineTo(tailX, tailY);
      context.stroke();
      context.fillStyle = "rgba(105, 224, 255, " + (alpha * 0.55) + ")";
      context.beginPath();
      context.arc(tailX, tailY, Math.max(1, bullet.radius * (0.7 - index * 0.11)), 0, Math.PI * 2);
      context.fill();
    });
    context.restore();
  }

  function drawLavaCoreEffects(context, tank, drawY, foreground) {
    var time = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
    var scale = tank.visualScale || 1;
    var pulse = 0.76 + Math.sin(time * 5.2 + tank.x * 0.012) * 0.24;
    context.save();
    context.translate(tank.x, drawY);
    billboard(context);
    context.globalAlpha = tank.ghost ? 0.24 : 1;
    context.globalCompositeOperation = "lighter";
    if (!foreground) {
      context.fillStyle = "rgba(255, 62, 20, " + (0.07 + pulse * 0.05) + ")";
      context.shadowColor = "#ff3c1d";
      context.shadowBlur = 24 * scale;
      context.beginPath();
      context.ellipse(0, 3 * scale, 43 * scale, 32 * scale, tank.bodyAngle, 0, Math.PI * 2);
      context.fill();
      context.restore();
      return;
    }
    context.shadowColor = "#ff4d1f";
    context.shadowBlur = 14 * scale;
    context.strokeStyle = "rgba(255, 101, 32, " + (0.5 + pulse * 0.2) + ")";
    context.lineWidth = 1.8 * scale;
    context.beginPath();
    context.arc(0, 0, (35 + pulse * 2) * scale, time * 1.9, time * 1.9 + Math.PI * 1.25);
    context.stroke();
    context.strokeStyle = "rgba(255, 194, 68, 0.62)";
    context.setLineDash([6 * scale, 5 * scale]);
    context.beginPath();
    context.arc(0, 0, 42 * scale, -time * 1.3, -time * 1.3 + Math.PI * 1.2);
    context.stroke();
    context.setLineDash([]);
    [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5].forEach(function (offset, index) {
      var angle = time * (index % 2 ? -0.5 : 0.62) + offset;
      var distance = (38 + (index % 2) * 5) * scale;
      context.fillStyle = index % 2 ? "#ffd166" : "#ff5722";
      context.shadowColor = context.fillStyle;
      context.shadowBlur = 10 * scale;
      context.beginPath();
      context.arc(Math.cos(angle) * distance, Math.sin(angle) * distance, 1.8 * scale, 0, Math.PI * 2);
      context.fill();
    });
    context.restore();
  }

  function drawLavaCoreBulletTrail(context, bullet, x, y) {
    var pitchK = TankGame.View && TankGame.View.isPitched() ? TankGame.View.k : 1;
    var directionX = Math.cos(bullet.angle);
    var directionY = Math.sin(bullet.angle) * pitchK;
    var directionLength = Math.hypot(directionX, directionY) || 1;
    directionX /= directionLength;
    directionY /= directionLength;
    context.save();
    context.translate(x, y);
    billboard(context);
    context.globalCompositeOperation = "lighter";
    context.lineCap = "round";
    [10, 22, 36, 52].forEach(function (distance, index) {
      var alpha = 0.52 - index * 0.1;
      var tailX = -directionX * distance;
      var tailY = -directionY * distance;
      context.strokeStyle = index % 2 ? "rgba(255, 180, 55, " + alpha + ")" : "rgba(255, 67, 23, " + alpha + ")";
      context.lineWidth = Math.max(1, 5 - index);
      context.shadowColor = index % 2 ? "#ffd166" : "#ff3c1d";
      context.shadowBlur = 13;
      context.beginPath();
      context.moveTo(-directionX * Math.max(1, distance - 12), -directionY * Math.max(1, distance - 12));
      context.lineTo(tailX, tailY);
      context.stroke();
      context.fillStyle = "rgba(255, 113, 39, " + (alpha * 0.6) + ")";
      context.beginPath();
      context.arc(tailX, tailY, Math.max(1, bullet.radius * (0.75 - index * 0.11)), 0, Math.PI * 2);
      context.fill();
    });
    context.restore();
  }

  var ENVIRONMENT_VARIANT_COLORS = {
    futureTech: "#5cecff", ancientRuins: "#e2c282", darkTunnel: "#79d9d2",
    forbiddenLab: "#a7f26b", cloudOcean: "#ffe28a", frostOutpost: "#9edcff"
  };

  // 环境精英 / BOSS 的辨识附件：通用底盘 + 环境色 + 核心 / 肩甲 / 王冠 / 专属部件。
  function drawEnvironmentVariantOverlay(context, tank, drawY) {
    if (!tank || tank.team !== "enemy" || !tank.variantId) { return; }
    var envId = tank.environmentId || String(tank.variantId).split(".")[0];
    var color = tank.variantColor || ENVIRONMENT_VARIANT_COLORS[envId] || "#ffd166";
    var boss = Boolean(tank.isBoss);
    var scale = tank.visualScale || 1;
    var time = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
    context.save();
    context.translate(tank.x, drawY);
    billboard(context);
    context.scale(scale, scale);
    context.globalAlpha = tank.stealthed ? 0.24 : 1;
    context.globalCompositeOperation = "lighter";
    context.strokeStyle = color;
    context.lineWidth = boss ? 3 : 2.2;
    context.shadowColor = color;
    context.shadowBlur = boss ? 18 : 12;
    context.beginPath();
    context.arc(0, 0, (boss ? 40 : 31) + Math.sin(time * 4 + tank.x * 0.01) * 1.5, 0, Math.PI * 2);
    context.stroke();
    context.globalCompositeOperation = "source-over";
    context.shadowBlur = 0;
    // 双肩识别件（至少两个附件）。
    [-1, 1].forEach(function (side) {
      context.save();
      context.translate(side * (boss ? 31 : 24), boss ? -12 : -9);
      context.rotate(side * 0.32);
      context.fillStyle = "#1b262a";
      context.strokeStyle = color;
      context.lineWidth = 1.8;
      context.beginPath();
      context.moveTo(-5, 6); context.lineTo(-3, -8); context.lineTo(5, -11); context.lineTo(8, 4); context.lineTo(2, 10);
      context.closePath();
      context.fill();
      context.stroke();
      context.fillStyle = color;
      context.fillRect(-1, -7, 3, 10);
      context.restore();
    });
    // 环境核心。
    context.fillStyle = color;
    context.shadowColor = color;
    context.shadowBlur = 12;
    context.beginPath();
    context.arc(0, boss ? -3 : -2, boss ? 5 : 3.8, 0, Math.PI * 2);
    context.fill();
    context.shadowBlur = 0;
    if (boss) {
      // BOSS 王冠：三叉冠 + 环境宝石。
      context.fillStyle = "#f7d87c";
      context.strokeStyle = "#553d12";
      context.lineWidth = 1.5;
      context.beginPath();
      context.moveTo(-22, -35); context.lineTo(-17, -47); context.lineTo(-9, -38);
      context.lineTo(0, -52); context.lineTo(9, -38); context.lineTo(17, -47); context.lineTo(22, -35);
      context.lineTo(14, -31); context.lineTo(-14, -31);
      context.closePath();
      context.fill();
      context.stroke();
      context.fillStyle = color;
      context.beginPath();
      context.arc(0, -41, 3.2, 0, Math.PI * 2);
      context.fill();
    }
    var variantKey = String(tank.variantId).split(".").pop();
    if (!boss) {
      if (variantKey === "arc") {
        context.strokeStyle = "#d9fbff";
        context.lineWidth = 1.8;
        [-1, 1].forEach(function (side) {
          context.beginPath();
          context.arc(side * 27, -14, 6, 0, Math.PI * 2);
          context.stroke();
          context.beginPath();
          context.moveTo(side * 27, -20); context.lineTo(side * 30, -25); context.lineTo(side * 24, -28);
          context.stroke();
        });
      } else if (variantKey === "overload") {
        context.fillStyle = "#ff7a45";
        [-1, 1].forEach(function (side) {
          context.fillRect(side * 22 - 2, -4, 4, 10);
          context.fillRect(side * 26 - 2, 2, 4, 8);
        });
      } else if (variantKey === "venom" || variantKey === "gas" || variantKey === "toxin") {
        context.fillStyle = variantKey === "venom" ? "#8be04e" : (variantKey === "gas" ? "#b6e36d" : "#a7f26b");
        [-1, 1].forEach(function (side) {
          context.beginPath();
          context.arc(side * 25, 0, 4.2, 0, Math.PI * 2);
          context.fill();
          context.fillRect(side * 25 - 2, -9, 4, 8);
        });
      } else if (variantKey === "stone") {
        context.fillStyle = "#c9b28a";
        [-1, 1].forEach(function (side) {
          context.fillRect(side * 25 - 4, -13, 8, 17);
          context.fillRect(side * 24 - 3, 4, 6, 7);
        });
      } else if (variantKey === "ambush") {
        context.fillStyle = "rgba(35, 69, 72, 0.85)";
        [-1, 1].forEach(function (side) {
          context.beginPath();
          context.moveTo(side * 18, -16); context.lineTo(side * 34, -7); context.lineTo(side * 20, 8);
          context.closePath();
          context.fill();
        });
      } else if (variantKey === "acid") {
        context.fillStyle = "#d382ff";
        context.beginPath();
        context.arc(24, 4, 5.5, 0, Math.PI * 2);
        context.fill();
        context.fillRect(20, -4, 8, 5);
      } else if (variantKey === "storm") {
        context.strokeStyle = "#ffe66d";
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(0, -20); context.lineTo(0, -30); context.lineTo(-5, -34); context.lineTo(5, -38);
        context.stroke();
        context.fillStyle = "#fff4a8";
        context.beginPath(); context.arc(0, -39, 3.2, 0, Math.PI * 2); context.fill();
      } else if (variantKey === "gale") {
        context.strokeStyle = "#78dcff";
        context.lineWidth = 2;
        [-1, 1].forEach(function (side) {
          context.beginPath();
          context.moveTo(side * 25, 0); context.lineTo(side * 35, -8);
          context.moveTo(side * 25, 2); context.lineTo(side * 35, 10);
          context.stroke();
        });
      } else if (variantKey === "frost") {
        context.fillStyle = "#c9f4ff";
        [-1, 1].forEach(function (side) {
          context.beginPath();
          context.moveTo(side * 24, -13); context.lineTo(side * 29, -23); context.lineTo(side * 31, -10);
          context.closePath();
          context.fill();
        });
      } else if (variantKey === "ice") {
        context.fillStyle = "#d9fbff";
        [-1, 0, 1].forEach(function (offset) {
          context.beginPath();
          context.moveTo(offset * 9 - 3, -17); context.lineTo(offset * 9, -29 - Math.abs(offset) * 2); context.lineTo(offset * 9 + 3, -17);
          context.closePath();
          context.fill();
        });
      }
    } else {
      // 环境 BOSS 专属轮廓：在通用王冠 / 肩甲之外再叠环境标志。
      if (envId === "futureTech") {
        context.strokeStyle = "#5cecff"; context.lineWidth = 2;
        context.beginPath(); context.ellipse(0, 0, 34, 17, time * 0.5, 0, Math.PI * 2); context.stroke();
      } else if (envId === "ancientRuins") {
        context.fillStyle = "#c9b28a";
        [-1, 1].forEach(function (side) { context.fillRect(side * 28 - 5, -24, 10, 34); });
      } else if (envId === "darkTunnel") {
        context.fillStyle = "#62777b";
        context.beginPath(); context.moveTo(-11, 21); context.lineTo(0, 42); context.lineTo(11, 21); context.closePath(); context.fill();
      } else if (envId === "forbiddenLab") {
        context.fillStyle = "#8be04e";
        [-1, 1].forEach(function (side) { context.beginPath(); context.arc(side * 29, -3, 7, 0, Math.PI * 2); context.fill(); });
      } else if (envId === "cloudOcean") {
        context.fillStyle = "rgba(120, 220, 255, 0.7)";
        [-1, 1].forEach(function (side) {
          context.beginPath(); context.moveTo(side * 24, -8); context.lineTo(side * 52, -22); context.lineTo(side * 34, 3); context.closePath(); context.fill();
        });
      } else if (envId === "frostOutpost") {
        context.fillStyle = "#d9fbff";
        [-28, -14, 0, 14, 28].forEach(function (x, index) {
          var height = 15 + (index % 2) * 8;
          context.beginPath(); context.moveTo(x - 4, -34); context.lineTo(x, -34 - height); context.lineTo(x + 4, -34); context.closePath(); context.fill();
        });
      }
    }
    context.restore();
  }

  function drawSpecialUnitHealthBar(context, tank, drawY, color) {
    var scale = tank.visualScale || 1;
    context.save();
    context.translate(tank.x, drawY);
    billboard(context);
    context.fillStyle = "rgba(4, 10, 8, 0.86)";
    context.fillRect(-29 * scale, -39 * scale, 58 * scale, 6);
    context.fillStyle = color;
    context.fillRect(-27 * scale, -37 * scale, 54 * scale * Math.max(0, tank.health / Math.max(1, tank.maxHealth)), 4);
    context.restore();
  }

  function drawSuicideCar(context, tank, drawY) {
    var scale = tank.visualScale || 1;
    var flash = tank.hitFlash > 0;
    var time = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
    context.save();
    context.translate(tank.x, drawY);
    context.rotate(tank.bodyAngle);
    context.scale(scale, scale);
    context.shadowColor = "rgba(0, 0, 0, 0.65)";
    context.shadowBlur = 10;
    context.shadowOffsetY = 6;
    // 四轮与低矮车体：和履带坦克明显不同的独立剪影。
    context.fillStyle = "#111718";
    [[-17, -16], [7, -16], [-17, 9], [7, 9]].forEach(function (wheel) { context.fillRect(wheel[0], wheel[1], 12, 8); });
    context.fillStyle = flash ? "#fff3d0" : "#b73d2d";
    context.beginPath();
    context.moveTo(-24, -11); context.lineTo(14, -12); context.lineTo(28, -6); context.lineTo(31, 6); context.lineTo(14, 12); context.lineTo(-24, 10);
    context.closePath();
    context.fill();
    context.shadowColor = "transparent";
    context.strokeStyle = "#2b1713";
    context.lineWidth = 2;
    context.stroke();
    // 前部尖刺撞角。
    context.fillStyle = "#d8d2be";
    context.beginPath(); context.moveTo(27, -10); context.lineTo(38, 0); context.lineTo(27, 10); context.closePath(); context.fill();
    // 车顶炸药桶与警示灯。
    context.fillStyle = "#2c2925";
    context.beginPath(); context.arc(-3, -4, 10, 0, Math.PI * 2); context.fill();
    context.fillStyle = "#ffb347";
    context.fillRect(-10, -8, 14, 3);
    context.fillRect(-10, 0, 14, 3);
    context.fillStyle = "#ffd166";
    context.shadowColor = "#ff4b1f";
    context.shadowBlur = 14;
    context.beginPath(); context.arc(-3, -16, 3 + Math.sin(time * 10) * 0.8, 0, Math.PI * 2); context.fill();
    context.restore();
    drawSpecialUnitHealthBar(context, tank, drawY, "#ff8a65");
  }

  function drawEngineerTruck(context, tank, drawY) {
    var scale = tank.visualScale || 1;
    var flash = tank.hitFlash > 0;
    var time = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
    context.save();
    context.translate(tank.x, drawY);
    context.rotate(tank.bodyAngle);
    context.scale(scale, scale);
    context.shadowColor = "rgba(0, 0, 0, 0.65)";
    context.shadowBlur = 11;
    context.shadowOffsetY = 6;
    context.fillStyle = "#101817";
    [[-19, -17], [7, -17], [-19, 10], [7, 10]].forEach(function (wheel) { context.fillRect(wheel[0], wheel[1], 12, 8); });
    context.fillStyle = flash ? "#f3ffe8" : "#32745c";
    context.beginPath();
    context.moveTo(-25, -14); context.lineTo(10, -15); context.lineTo(25, -9); context.lineTo(25, 10); context.lineTo(-25, 12);
    context.closePath();
    context.fill();
    context.shadowColor = "transparent";
    context.strokeStyle = "#0f2a21";
    context.lineWidth = 2;
    context.stroke();
    // 绿色十字维修标识。
    context.fillStyle = "#d9ffe9";
    context.fillRect(-12, -10, 6, 18);
    context.fillRect(-18, -4, 18, 6);
    // 尾部吊臂 / 扳手与琥珀信号灯。
    context.strokeStyle = "#e2c282";
    context.lineWidth = 4;
    context.beginPath(); context.moveTo(-17, -9); context.lineTo(-26, -27); context.lineTo(-12, -31); context.stroke();
    context.fillStyle = "#e2c282";
    context.beginPath(); context.arc(-10, -31, 5, 0.3, Math.PI * 1.5); context.stroke();
    context.fillStyle = "#ffd166";
    context.shadowColor = "#ffd166";
    context.shadowBlur = 12;
    context.beginPath(); context.arc(15, -16, 3 + Math.sin(time * 7) * 0.7, 0, Math.PI * 2); context.fill();
    context.restore();
    drawSpecialUnitHealthBar(context, tank, drawY, "#8cf6c3");
  }

  function drawTankSprites(context, tank, drawY, shadow) {
    var key = getTankSpriteKey(tank);
    var definition = tankSpriteDefinitions[key];
    var sprites = tank.team === "player" && tank.skin === "futureTech" ? getFutureTechSprites() :
      (tank.team === "player" && tank.skin === "silverTank" ? getSilverTankSprites() :
        (tank.team === "player" && tank.skin === "lavaCore" ? getLavaCoreSprites() : tankSprites[key]));
    if (!sprites || !spriteReady(sprites.hull) || !spriteReady(sprites.turret)) { return false; }
    var sideExtrude = TankGame.View && TankGame.View.isPitched() ? TankGame.View.lift : 14;
    drawSpriteLayer(context, sprites.hull, tank, tank.bodyAngle, drawY, definition, shadow, sideExtrude);
    drawSpriteLayer(context, sprites.turret, tank, tank.turretAngle, drawY, definition, shadow, 10);
    return true;
  }

  function drawFixedTurret(context, tank, drawY) {
    // 2.5D 用 battlefield.js 里的新炮台贴图（八边形装甲基座 + 可转炮塔 + 侧壁挤出）；
    // 2D 保持原版那套纯矢量画法（用户要求：2D 一律回原样），拿不到贴图也退回矢量。
    if (TankGame.View && TankGame.View.isPitched() &&
        TankGame.Battlefield && TankGame.Battlefield.drawFixedTurret &&
        TankGame.Battlefield.drawFixedTurret(context, tank, drawY)) {
      return;
    }
    var scale = (tank.visualScale || 1) * 1.12;
    var flash = tank.hitFlash > 0;
    var burning = tank.burning;
    var hull = burning ? "#8e3229" : (flash ? "#e4d8c1" : "#8d8573");
    var lightHull = burning ? "#c24c35" : (flash ? "#efe5d0" : "#b6a78d");
    context.save();
    context.translate(tank.x, drawY);
    billboard(context);
    context.scale(scale, scale);
    context.shadowColor = "rgba(0, 0, 0, 0.78)";
    context.shadowBlur = 15;
    context.shadowOffsetY = 9;
    context.fillStyle = "#1f1c1a";
    context.beginPath();
    context.moveTo(-43, -31); context.lineTo(-31, -43); context.lineTo(31, -43); context.lineTo(43, -31);
    context.lineTo(43, 31); context.lineTo(31, 43); context.lineTo(-31, 43); context.lineTo(-43, 31); context.closePath();
    context.fill();
    context.shadowColor = "transparent";
    context.fillStyle = "#4a4740";
    context.fillRect(-38, -36, 76, 72);
    context.fillStyle = hull;
    context.beginPath();
    context.moveTo(-30, -34); context.lineTo(30, -34); context.lineTo(36, -27); context.lineTo(36, 27);
    context.lineTo(28, 34); context.lineTo(-28, 34); context.lineTo(-36, 27); context.lineTo(-36, -27); context.closePath();
    context.fill();
    context.strokeStyle = "#252523"; context.lineWidth = 3; context.stroke();
    context.fillStyle = lightHull;
    context.fillRect(-27, -28, 54, 8);
    context.fillRect(-27, 20, 54, 7);
    context.fillStyle = "#383733";
    context.fillRect(-33, -19, 7, 14); context.fillRect(-33, 6, 7, 14);
    context.fillRect(26, -19, 7, 14); context.fillRect(26, 6, 7, 14);
    context.fillStyle = "#1e201e";
    context.fillRect(-25, -30, 8, 60); context.fillRect(17, -30, 8, 60);
    context.strokeStyle = "rgba(229, 207, 166, 0.45)"; context.lineWidth = 2;
    context.strokeRect(-31, -28, 62, 56);
    [[-30, -28], [30, -28], [30, 28], [-30, 28]].forEach(function (bolt) {
      context.fillStyle = "#171817"; context.beginPath(); context.arc(bolt[0], bolt[1], 3, 0, Math.PI * 2); context.fill();
    });
    context.restore();

    context.save();
    context.translate(tank.x, drawY);
    billboard(context);
    context.rotate(tank.turretAngle);
    context.scale(scale, scale);
    context.shadowColor = "rgba(0, 0, 0, 0.7)";
    context.shadowBlur = 11;
    context.shadowOffsetY = 5;
    context.fillStyle = "#1e1c1a";
    context.beginPath();
    context.moveTo(-25, -22); context.lineTo(10, -25); context.lineTo(28, -14); context.lineTo(31, 14);
    context.lineTo(13, 25); context.lineTo(-25, 21); context.closePath(); context.fill();
    context.shadowColor = "transparent";
    context.fillStyle = hull;
    context.beginPath();
    context.moveTo(-21, -18); context.lineTo(9, -21); context.lineTo(23, -11); context.lineTo(25, 11);
    context.lineTo(11, 20); context.lineTo(-21, 16); context.closePath(); context.fill();
    context.strokeStyle = "#2d2c28"; context.lineWidth = 3; context.stroke();
    context.fillStyle = lightHull;
    context.fillRect(-12, -14, 23, 5);
    context.fillStyle = "#34332e";
    context.fillRect(-13, -7, 23, 14);
    context.strokeStyle = "rgba(230, 211, 174, 0.44)"; context.lineWidth = 2;
    context.strokeRect(-18, -16, 35, 30);
    context.fillStyle = "#171817";
    context.fillRect(6, -9, 31, 18);
    context.fillStyle = "#403f38";
    context.fillRect(10, -6, 26, 12);
    context.fillStyle = "#181918";
    context.fillRect(34, -11, 8, 22);
    context.fillStyle = "#7c7360";
    context.fillRect(35, -7, 5, 14);
    context.fillStyle = "#cb503b";
    context.beginPath(); context.arc(-14, 12, 3.4, 0, Math.PI * 2); context.fill();
    context.restore();
  }
  function drawBurningEffect(context, tank, drawY) {
    if (!tank.burning || !tank.alive) { return; }
    // 新的分层火焰（火舌 + 炽光底焰 + 烟柱 + 火星，2.5D 下自动抵消压扁）
    if (TankGame.Battlefield && TankGame.Battlefield.drawFire) {
      var radius = tank.radius || 23;
      TankGame.Battlefield.drawFire(context, tank.x, drawY + radius * 0.15, {
        size: tank.isTurret ? 36 : radius * 1.05,
        intensity: tank.isTurret ? 1 : 0.85,
        seed: (tank.x * 0.017 + tank.y * 0.011) % 6.28,
        alpha: 0.95,
        smoke: 0.7
      });
      return;
    }
    // 兜底：旧的矢量火苗
    var now = performance.now();
    context.save();
    context.translate(tank.x, drawY);
    billboard(context);
    context.globalAlpha = 0.72;
    context.strokeStyle = "#ff453a";
    context.lineWidth = 4;
    context.shadowColor = "#ff3b18";
    context.shadowBlur = 16;
    context.beginPath();
    context.arc(0, 0, (tank.radius || 23) + 5 + Math.sin(now / 90) * 2, 0, Math.PI * 2);
    context.stroke();
    for (var index = 0; index < 7; index += 1) {
      var angle = index * 0.92 + now / 700;
      var distance = (tank.radius || 23) * (0.35 + (index % 3) * 0.18);
      var x = Math.cos(angle) * distance;
      var y = Math.sin(angle) * distance - 4;
      var height = 9 + (index % 3) * 4 + Math.sin(now / 105 + index) * 2;
      context.globalAlpha = 0.5 + (index % 2) * 0.15;
      context.fillStyle = index % 2 ? "#ff8a24" : "#ffd166";
      context.beginPath();
      context.moveTo(x, y + 7);
      context.quadraticCurveTo(x - 5, y - height * 0.1, x - 1, y - height);
      context.quadraticCurveTo(x + 6, y - height * 0.32, x, y + 7);
      context.fill();
    }
    context.restore();
  }

  function isBoundaryObstacle(obstacle) {
    return obstacle.row === 0 || obstacle.row === TankGame.Map.rows - 1 ||
      obstacle.column === 0 || obstacle.column === TankGame.Map.columns - 1;
  }

  function breakParadiseWalls(tank, worldMap, circle, onWallBroken) {
    if (!tank.paradiseMade || !worldMap || !worldMap.obstacles || !onWallBroken) { return; }
    worldMap.obstacles.slice().forEach(function (obstacle) {
      if (isBoundaryObstacle(obstacle) || obstacle.kind === "W" || !TankGame.Collision.circleIntersectsRectangle(circle, obstacle)) { return; }
      onWallBroken(obstacle);
    });
  }

  function BossEnemy(x, y, skillPool) {
    var tank = TankGame.Entities.createTank(x, y, "enemy");
    var shuffled = (skillPool || []).slice();
    for (var i = shuffled.length - 1; i > 0; i -= 1) {
      var swapIndex = Math.floor(Math.random() * (i + 1));
      var swap = shuffled[i];
      shuffled[i] = shuffled[swapIndex];
      shuffled[swapIndex] = swap;
    }
    Object.assign(this, tank);
    this.isBoss = true;
    this.boss_skills = shuffled.slice(0, Math.min(3, shuffled.length));
    this.skill_states = {};
    this.boss_skills.forEach(function (skill) {
      this.skill_states[skill] = { state: "ready", timer: 0, phase: "ready" };
    }, this);
    this.active_skill = null;
  }

  TankGame.Entities = {
    createTank: function (x, y, team) {
      return {
        type: "tank",
        x: x,
        y: y,
        team: team,
        bodyAngle: 0,
        turretAngle: 0,
        health: 100,
        radius: 23,
        fireCooldown: 0,
        hitFlash: 0,
        alive: true,
        wreck: false,
        wreckLife: 0,
        wreckParticles: []
      };
    },

    chooseTurretWeapon: function (randomValue) {
      var roll = typeof randomValue === "number" ? randomValue : Math.random();
      if (roll < Config.fixedTurret.weaponBreakpoints.bullet) { return "bullet"; }
      if (roll < Config.fixedTurret.weaponBreakpoints.bomb) { return "bomb"; }
      return "mortar";
    },

    createTurret: function (x, y, team, randomValue) {
      var turret = this.createTank(x, y, team);
      turret.isTurret = true;
      turret.canMove = false;
      turret.attackRangeMultiplier = Config.fixedTurret.attackRangeMultiplier;
      turret.turretWeapon = this.chooseTurretWeapon(randomValue);
      return turret;
    },

    updatePlayer: function (tank, input, worldMap, deltaTime, wrecks, onWallBroken) {
      var turn = 0;
      var direction = 0;
      var speed;
      var distance;
      var nextX;
      var nextY;

      if (input.isDown("KeyA")) { turn -= 1; }
      if (input.isDown("KeyD")) { turn += 1; }
      if (input.isDown("KeyW")) { direction += 1; }
      if (input.isDown("KeyS")) { direction -= 1; }

      var turnMultiplier = tank.slipperyTimer > 0 ? 0.4 : 1;
      tank.bodyAngle = wrapAngle(tank.bodyAngle + turn * Config.playerTurnSpeed * deltaTime * turnMultiplier);
      var slowMultiplier = tank.slowTimer > 0 ? (tank.slowMultiplier || 1) : 1;
      speed = (direction >= 0 ? Config.playerSpeed : Config.playerReverseSpeed) * (tank.moveSpeedMultiplier || 1) * slowMultiplier * (tank.ghost ? 5 : 1);
      distance = direction * speed * deltaTime;
      nextX = tank.x + Math.cos(tank.bodyAngle) * distance;
      nextY = tank.y + Math.sin(tank.bodyAngle) * distance;
      if (tank.ghost) {
        nextX = Math.max(tank.radius, Math.min(Config.worldWidth - tank.radius, nextX));
        nextY = Math.max(tank.radius, Math.min(Config.worldHeight - tank.radius, nextY));
      }

      breakParadiseWalls(tank, worldMap, { x: nextX, y: tank.y, radius: tank.radius }, onWallBroken);
      if ((tank.ghost || (tank.voidWalker && !tank.wallLocked) || !TankGame.Map.circleCollides(worldMap, { x: nextX, y: tank.y, radius: tank.radius })) &&
          !TankGame.Collision.tankCollidesWithWreck({ x: nextX, y: tank.y, radius: tank.radius }, wrecks)) {
        tank.x = nextX;
      }
      breakParadiseWalls(tank, worldMap, { x: tank.x, y: nextY, radius: tank.radius }, onWallBroken);
      if ((tank.ghost || (tank.voidWalker && !tank.wallLocked) || !TankGame.Map.circleCollides(worldMap, { x: tank.x, y: nextY, radius: tank.radius })) &&
          !TankGame.Collision.tankCollidesWithWreck({ x: tank.x, y: nextY, radius: tank.radius }, wrecks)) {
        tank.y = nextY;
      }

      if (input.pointer.inside) {
        tank.turretAngle = Math.atan2(input.pointer.y - tank.y, input.pointer.x - tank.x);
      }
      tank.fireCooldown = Math.max(0, tank.fireCooldown - deltaTime);
      tank.hitFlash = Math.max(0, tank.hitFlash - deltaTime);
    },

    drawTank: function (context, tank) {
      var scale = tank.visualScale || 1;
      var elite = tank.team === "enemy" && tank.isElite;
      var boss = tank.team === "enemy" && tank.isBoss;
      var turret = tank.team === "enemy" && tank.isTurret;
      var shadow = tank.team === "enemy" && tank.isShadow;
      var drawY = tank.y - (tank.leapHeight || 0) - (TankGame.View ? TankGame.View.lift : 0);
      if (tank.wreck) {
        this.drawWreck(context, tank);
        return;
      }
      if (tank.isSuicideCar) {
        drawSuicideCar(context, tank, drawY);
        drawBurningEffect(context, tank, drawY);
        return;
      }
      if (tank.isEngineer) {
        drawEngineerTruck(context, tank, drawY);
        drawBurningEffect(context, tank, drawY);
        return;
      }
      if (turret) {
        var prerenderedTurret = Boolean(TankGame.TankPrerender && TankGame.TankPrerender.drawTurret(context, tank));
        if (!prerenderedTurret) { drawFixedTurret(context, tank, drawY); }
        context.save();
        context.translate(tank.x, drawY);
        billboard(context);
        // 新炮台贴图比原版矢量炮台高一截，血条要跟着抬；2D 保持原版的 -51。
        // 预渲染 3/4 炮台以地面为锚点，精灵顶只到地面上方约 36px，血条不用再抬到 66。
        var barTop = prerenderedTurret ? 44 : ((TankGame.View && TankGame.View.isPitched()) ? 66 : 51);
        context.fillStyle = "rgba(20, 18, 14, 0.86)";
        context.fillRect(-33 * scale, -barTop * scale, 66 * scale, 6);
        context.fillStyle = "#d3a448";
        context.fillRect(-32 * scale, -(barTop - 1) * scale, 64 * scale * Math.max(0, tank.health / (tank.maxHealth || 50)), 4);
        context.restore();
        drawBurningEffect(context, tank, drawY);
        return;
      }
      if (tank.team === "player" && tank.skin === "futureTech") { drawFutureTechEffects(context, tank, drawY, false); }
      if (tank.team === "player" && tank.skin === "lavaCore") { drawLavaCoreEffects(context, tank, drawY, false); }
      var prerenderedTank = Boolean(TankGame.TankPrerender && TankGame.TankPrerender.drawTank(context, tank));
      if (!prerenderedTank && !drawTankSprites(context, tank, drawY, shadow)) {
        context.save();
        context.globalAlpha = shadow ? 0.48 : (tank.ghost ? 0.28 : 1);
        context.translate(tank.x, drawY);
        context.rotate(tank.bodyAngle);
        context.scale(scale, scale);
        context.shadowColor = "rgba(0, 0, 0, 0.55)";
        context.shadowBlur = 10;
        context.shadowOffsetY = 6;
        context.fillStyle = "#101815";
        context.fillRect(-27, -25, 54, 50);
        context.fillStyle = tank.burning ? "#b72d28" : (tank.hitFlash > 0 ? "#f1f4d6" : (tank.team === "player" ? "#2f463c" : (boss ? "#8b0000" : (elite ? "#72191d" : (shadow ? "#392a55" : "#5c332f")))));
        context.fillRect(-21, -22, 42, 44);
        context.fillStyle = tank.burning ? "#ff453a" : (tank.team === "player" ? "#8cf6c3" : (boss ? "#ffd700" : (elite ? "#c89b3c" : (shadow ? "#c77dff" : "#ff8e71"))));
        context.fillRect(-28, -25, 9, 50);
        context.fillRect(19, -25, 9, 50);
        if (elite || boss) {
          context.fillStyle = "rgba(242, 196, 91, 0.5)";
          context.fillRect(-14, -20, 5, 40);
          context.fillRect(5, -20, 5, 40);
        }
        context.fillStyle = boss ? "#ffd700" : "#d9eee4";
        context.beginPath();
        context.moveTo(25, 0);
        context.lineTo(12, -14);
        context.lineTo(12, 14);
        context.closePath();
        context.fill();
        context.restore();

        context.save();
        context.globalAlpha = shadow ? 0.48 : (tank.ghost ? 0.28 : 1);
        context.translate(tank.x, drawY);
        context.rotate(tank.turretAngle);
        context.scale(scale, scale);
        context.fillStyle = boss ? "#ffd700" : (elite ? "#e3b957" : "#d9eee4");
        context.fillRect(0, -5, 42, 10);
        context.fillStyle = "#101815";
        context.fillRect(34, -7, 13, 14);
        context.beginPath();
        context.arc(0, 0, 17, 0, Math.PI * 2);
        context.fillStyle = tank.team === "player" ? "#5ed6a6" : (boss ? "#8b0000" : (elite ? "#a91f27" : (shadow ? "#6b4c91" : "#d9614c")));
        context.fill();
        context.strokeStyle = boss ? "#ffd700" : (elite ? "#e3b957" : "#d9eee4");
        context.lineWidth = 3;
        context.stroke();
        // Enemy classes use a compact center marker; player tanks intentionally
        // have no embedded name or label in the canvas fallback.
        if (tank.team !== "player") {
          context.fillStyle = "#10231c";
          context.font = "700 9px Consolas, monospace";
          context.textAlign = "center";
          context.textBaseline = "middle";
          context.fillText(boss ? "B" : (elite ? "EL" : (shadow ? "S" : "EN")), 0, 1);
        }
        context.restore();
      }

      if (!shadow) { drawEnvironmentVariantOverlay(context, tank, drawY); }

      context.save();
      context.globalAlpha = shadow ? 0.48 : (tank.ghost ? 0.28 : 1);
      context.translate(tank.x, drawY);
      billboard(context);
      context.rotate(tank.bodyAngle);
      context.scale(scale, scale);
      context.strokeStyle = tank.team === "player" ? "#58f3ff" : (boss ? "#ffd700" : (elite ? "#ff4b3e" : (shadow ? "#c77dff" : "#ffd75f")));
      context.lineWidth = 5;
      context.lineCap = "round";
      context.shadowColor = context.strokeStyle;
      context.shadowBlur = 12;
      context.beginPath();
      context.arc(0, 0, 32, -0.72, 0.72);
      context.stroke();
      context.restore();


      if (tank.team === "enemy") {
        context.save();
        context.globalAlpha = shadow ? 0.52 : 1;
        // 血条是竖直的 UI，跟着 2.5D 压扁会变成一条细线
        context.translate(tank.x, drawY);
        billboard(context);
        context.fillStyle = "rgba(4, 10, 8, 0.82)";
        context.fillRect(-25 * scale, -38 * scale, 50 * scale, 6);
        context.fillStyle = boss ? "#ffd700" : (elite ? "#e3b957" : (shadow ? "#c77dff" : "#ff8068"));
        context.fillRect(-24 * scale, -37 * scale, 48 * scale * Math.max(0, tank.health / (tank.maxHealth || 50)), 4);
        context.restore();
      }
      if (tank.team === "player" && tank.skin === "futureTech") { drawFutureTechEffects(context, tank, drawY, true); }
      if (tank.team === "player" && tank.skin === "lavaCore") { drawLavaCoreEffects(context, tank, drawY, true); }

      if (tank.name && tank.alive) {
        context.save();
        // 联机昵称是竖直文字：不抵消 2.5D 的纵向压扁就会被压成扁条，几乎没法读
        context.translate(tank.x, drawY);
        billboard(context);
        context.font = "700 13px Consolas, monospace";
        context.textAlign = "center";
        context.textBaseline = "bottom";
        context.fillStyle = tank.team === "player" ? "#d9f4ff" : "#ffd166";
        context.strokeStyle = "rgba(3, 8, 6, 0.9)";
        context.lineWidth = 4;
        context.strokeText(tank.name, 0, -45 * scale);
        context.fillText(tank.name, 0, -45 * scale);
        context.restore();
      }

      if (boss && tank.bossShieldCharges > 0) {
        context.save();
        context.translate(tank.x, drawY);
        billboard(context);
        context.rotate(tank.bodyAngle);
        context.strokeStyle = "rgba(255, 215, 0, 0.9)";
        context.fillStyle = "rgba(255, 215, 0, 0.16)";
        context.lineWidth = 6;
        context.shadowColor = "#ffd700";
        context.shadowBlur = 18;
        context.beginPath();
        context.arc(0, 0, 42, -0.78, 0.78);
        context.lineTo(0, 0);
        context.closePath();
        context.fill();
        context.stroke();
        context.restore();
      }

      if (tank.team === "player" && tank.frontShieldCharges > 0) {
        context.save();
        context.translate(tank.x, drawY);
        billboard(context);
        context.rotate(tank.bodyAngle);
        context.strokeStyle = "#72cfff";
        context.lineWidth = 5;
        context.shadowColor = "#72cfff";
        context.shadowBlur = 14;
        context.beginPath();
        context.arc(0, 0, 39, -0.72, 0.72);
        context.stroke();
        context.restore();
      }

      if (tank.team === "player" && tank.blueShieldActive) {
        context.save();
        context.translate(tank.x, drawY);
        billboard(context);
        context.globalCompositeOperation = "lighter";
        context.strokeStyle = "rgba(58, 218, 255, 0.78)";
        context.lineWidth = 2.5;
        context.shadowColor = "#36dfff";
        context.shadowBlur = 16;
        context.setLineDash([8, 5]);
        context.beginPath();
        context.arc(0, 0, 31 + Math.sin(performance.now() / 140) * 1.5, 0, Math.PI * 2);
        context.stroke();
        context.setLineDash([]);
        context.restore();
      }

      if (tank.team === "player" && tank.emShieldCharges > 0) {
        // 未来科技电磁盾：始终按立牌绘制，2.5D 下不压扁。断续电弧是护盾本身的识别特征。
        var emTime = (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) / 1000;
        context.save();
        context.translate(tank.x, drawY);
        billboard(context);
        context.globalCompositeOperation = "lighter";
        context.strokeStyle = "rgba(112, 244, 255, 0.9)";
        context.lineWidth = 2.4;
        context.shadowColor = "#46dfff";
        context.shadowBlur = 16;
        context.beginPath();
        context.arc(0, 0, 40 + Math.sin(emTime * 5) * 2, 0, Math.PI * 2);
        context.stroke();
        for (var emIndex = 0; emIndex < 4; emIndex += 1) {
          var emAngle = emTime * 1.8 + emIndex * Math.PI / 2;
          context.beginPath();
          context.moveTo(Math.cos(emAngle) * 38, Math.sin(emAngle) * 38);
          context.lineTo(Math.cos(emAngle + 0.12) * 43, Math.sin(emAngle + 0.12) * 43);
          context.lineTo(Math.cos(emAngle + 0.24) * 40, Math.sin(emAngle + 0.24) * 40);
          context.stroke();
        }
        context.restore();
      }

      drawBurningEffect(context, tank, drawY);

      if (tank.team === "player" && tank.shieldCharges > 0 && (tank.levelShield || tank.shieldTimer > 0)) {
        context.save();
        context.translate(tank.x, drawY);
        billboard(context);
        context.strokeStyle = "rgba(114, 207, 255, 0.85)";
        context.lineWidth = 2 + Math.min(3, tank.shieldCharges);
        context.shadowColor = "#72cfff";
        context.shadowBlur = 16;
        context.beginPath();
        context.arc(0, 0, 35 + Math.sin(performance.now() / 110) * 2, 0, Math.PI * 2);
        context.stroke();
        context.restore();
      }
    },

    getMuzzleDistance: function (tank) {
      if (TankGame.TankPrerender && TankGame.TankPrerender.muzzleDistance) {
        var prerenderedMuzzle = TankGame.TankPrerender.muzzleDistance(tank);
        if (prerenderedMuzzle > 0) { return prerenderedMuzzle; }
      }
      // 炮台的炮管长度按模式不同：2.5D 是新贴图的炮管口（182/512），
      // 2D 仍是原版那套短炮管。用错的话炮弹会从炮管中段冒出来。
      if (tank.isTurret) {
        var pitched = TankGame.View && TankGame.View.isPitched();
        return (pitched ? 62 : 46) * (tank.visualScale || 1);
      }
      var definition = tankSpriteDefinitions[getTankSpriteKey(tank)];
      return (definition ? definition.muzzleDistance : 49) * (tank.visualScale || 1);
    },

    // 受击半径（地面投影平面）：与可见车体 / 炮台基座同宽，而不是旧的 23px 小圆。
    // 玩家自己的受击圈保持原 radius（不借这次修复顺手提高难度）。
    getHitRadius: function (tank) {
      if (!tank) { return 0; }
      var scale = tank.visualScale || 1;
      if (tank.isTurret) { return TURRET_HIT_RADIUS * scale; }
      if (tank.isSuicideCar || tank.isEngineer || tank.isDrone) { return tank.radius || 0; }
      if (tank.team === "player") { return tank.hitRadius || tank.radius || 0; }
      if (tank.hitRadius) { return tank.hitRadius * scale; }
      var key = getTankSpriteKey(tank);
      var footprint = tankFootprints[key];
      return footprint ? footprint.hitRadius * scale : (tank.radius || 0);
    },

    // 深度排序用「地面足迹最南端」，和墙体 / 城堡结构的底边同一口径。
    getDepthY: function (tank) {
      if (!tank) { return 0; }
      if (TankGame.TankPrerender && TankGame.TankPrerender.depthY) {
        var prerenderedDepth = TankGame.TankPrerender.depthY(tank);
        if (prerenderedDepth !== null) { return prerenderedDepth; }
      }
      var scale = tank.visualScale || 1;
      if (tank.isTurret) { return tank.y + TURRET_HALF_DEPTH * scale; }
      if (tank.isSuicideCar || tank.isEngineer || tank.isDrone) { return tank.y + (tank.radius || 0) * 0.6; }
      var footprint = tankFootprints[getTankSpriteKey(tank)];
      return tank.y + (footprint ? footprint.halfDepth * scale : (tank.radius || 0) * 0.6);
    },

    drawWreck: function (context, wreck) {
      // 2.5D 用 battlefield.js 里的新遗骸贴图；2D 保持原版的「矩形 + 交叉线」。
      if (TankGame.View && TankGame.View.isPitched() &&
          TankGame.Battlefield && TankGame.Battlefield.drawWreck &&
          TankGame.Battlefield.drawWreck(context, wreck, {
            life: typeof wreck.wreckLife === "number" ? wreck.wreckLife : 3,
            fadeTime: 0.6,
            scale: (wreck.visualScale || 1) * 0.34
          })) {
        return;
      }
      context.save();
      context.translate(wreck.x, wreck.y);
      context.rotate(wreck.bodyAngle);
      context.scale(wreck.visualScale || 1, wreck.visualScale || 1);
      context.shadowColor = "rgba(0, 0, 0, 0.8)";
      context.shadowBlur = 12;
      context.fillStyle = "#171b1a";
      context.fillRect(-27, -24, 54, 48);
      context.fillStyle = "#353b38";
      context.fillRect(-22, -19, 44, 38);
      context.strokeStyle = "#0a0d0c";
      context.lineWidth = 5;
      context.beginPath();
      context.moveTo(-21, -17); context.lineTo(20, 16);
      context.moveTo(20, -17); context.lineTo(-21, 16);
      context.stroke();
      context.restore();

      var now = performance.now();
      context.save();
      context.translate(wreck.x, wreck.y);
      context.rotate(wreck.bodyAngle);
      wreck.wreckParticles.forEach(function (particle) {
        var time = now * particle.speed;
        var flicker = 0.62 + Math.sin(particle.phase + time / 85) * 0.34;
        var rise = Math.abs(Math.sin(particle.phase + time / 155)) * particle.rise;
        var sway = Math.sin(particle.phase * 1.7 + time / 120) * particle.sway;
        var size = particle.size * (0.82 + Math.abs(Math.sin(particle.phase + time / 105)) * 0.32);
        context.save();
        context.globalAlpha = flicker * Math.min(1, wreck.wreckLife / 0.25);
        context.fillStyle = particle.color;
        context.shadowColor = particle.color;
        context.shadowBlur = 14;
        context.fillRect(particle.x + sway - size / 2, particle.y - rise - size / 2, size, size);
        context.restore();
      });
      context.restore();
    },

    createBullet: function (x, y, angle, team) {
      return {
        type: "bullet",
        x: x,
        y: y,
        previousX: x,
        previousY: y,
        angle: angle,
        team: team,
        radius: Config.bulletRadius,
        speed: Config.bulletSpeed,
        damage: Config.bulletDamage,
        lifetime: Config.bulletLifetime,
        trackingRemaining: 0,
        armingTime: 0,
        fragment: false,
        alive: true
      };
    },

    drawBullet: function (context, bullet) {
      // 2.5D：炮弹画在炮口高度，和鼠标/炮塔对齐；碰撞仍用地面坐标。
      var pitched = Boolean(TankGame.View && TankGame.View.isPitched());
      var pitchedLift = pitched ? TankGame.View.lift : 0;
      var pitchK = pitched ? TankGame.View.k : 1;
      var drawY = bullet.y - pitchedLift;
      if (bullet.iceShard) {
        context.save();
        context.translate(bullet.x, drawY);
        billboard(context);
        context.rotate(bullet.angle);
        context.shadowColor = "#9edcff";
        context.shadowBlur = 16;
        context.fillStyle = "#d9fbff";
        context.strokeStyle = "#68cfff";
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(14, 0); context.lineTo(0, -6); context.lineTo(-10, 0); context.lineTo(0, 6);
        context.closePath();
        context.fill();
        context.stroke();
        context.strokeStyle = "rgba(158, 220, 255, 0.55)";
        context.lineWidth = 3;
        context.beginPath(); context.moveTo(-12, 0); context.lineTo(-28, 0); context.stroke();
        context.restore();
        return;
      }
      if (bullet.bossAcidShot) {
        context.save();
        context.translate(bullet.x, drawY);
        billboard(context);
        context.shadowColor = "#a7f26b";
        context.shadowBlur = 18;
        context.fillStyle = "#c7ff7b";
        context.strokeStyle = "#4d8f35";
        context.lineWidth = 2;
        context.beginPath();
        context.arc(0, 0, bullet.radius + 2, 0, Math.PI * 2);
        context.fill();
        context.stroke();
        context.fillStyle = "rgba(255, 255, 255, 0.55)";
        context.beginPath(); context.arc(-2, -2, 2.2, 0, Math.PI * 2); context.fill();
        context.restore();
        return;
      }
      if (bullet.fixedTurretMortar || bullet.mortarProjectile) {
        var progress = 1 - Math.max(0, bullet.flightTimer) / bullet.flightDuration;
        var height = Math.sin(progress * Math.PI) * (bullet.mortarFragment ? 28 : 56);
        if (bullet.futureTech) { drawFutureTechBulletTrail(context, bullet, bullet.x, drawY - height); }
        if (bullet.lavaCore) { drawLavaCoreBulletTrail(context, bullet, bullet.x, drawY - height); }
        context.save();
        context.translate(bullet.x, drawY - height);
        billboard(context);
        context.shadowColor = "#ff6b51";
        context.shadowBlur = 15;
        context.fillStyle = "#d24f3b";
        context.beginPath();
        context.arc(0, 0, bullet.radius * 4, 0, Math.PI * 2);
        context.fill();
        context.fillStyle = "#ffd18a";
        context.beginPath();
        context.arc(-4, -4, Math.max(4, bullet.radius * 0.35), 0, Math.PI * 2);
        context.fill();
        context.restore();
        return;
      }
      if (bullet.futureTech) { drawFutureTechBulletTrail(context, bullet, bullet.x, drawY); }
      if (bullet.lavaCore) { drawLavaCoreBulletTrail(context, bullet, bullet.x, drawY); }
      context.save();
      context.translate(bullet.x, drawY);
      billboard(context);
      context.strokeStyle = bullet.lavaCore ? "rgba(255, 108, 35, 0.92)" : (bullet.futureTech ? "rgba(62, 220, 255, 0.92)" : (bullet.fieldArmor ? "rgba(255, 68, 54, 0.88)" :
        (bullet.redBullet ? "rgba(255, 68, 54, 0.92)" :
          (bullet.team === "player" ? "rgba(183, 255, 220, 0.7)" :
            (bullet.bossBomb ? "rgba(255, 176, 0, 0.82)" :
              (bullet.bossBurst ? "rgba(255, 215, 0, 0.78)" : "rgba(255, 143, 113, 0.72)"))))));
      context.lineWidth = 3;
      context.beginPath();
      // 拖尾按屏幕投影方向对齐，但线宽/弹头大小在等比空间里，不再被纵向压扁。
      context.moveTo(bullet.previousX - bullet.x, (bullet.previousY - bullet.y) * pitchK);
      context.lineTo(0, 0);
      context.stroke();
      context.shadowColor = bullet.lavaCore ? "#ff3b1f" : (bullet.futureTech ? "#28dfff" : (bullet.fieldArmor ? "#ff3b30" : (bullet.redBullet ? "#ff3028" : (bullet.team === "player" ? "#8cf6c3" : (bullet.bossBomb || bullet.bossBurst ? "#ffd700" : "#ff715c")))));
      context.shadowBlur = bullet.bossBomb ? 20 : 12;
      context.fillStyle = bullet.lavaCore ? "#ffd166" : (bullet.futureTech ? "#d9fbff" : (bullet.fieldArmor ? "#ff453a" : (bullet.redBullet ? "#ff3028" : (bullet.bossBomb ? "#ff8c00" : (bullet.bossBurst ? "#fff2a8" : "#fff7cf")))));
      context.beginPath();
      context.arc(0, 0, bullet.radius, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
  };

  TankGame.Entities.BossEnemy = BossEnemy;
}());
