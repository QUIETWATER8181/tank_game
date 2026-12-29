"use strict";

// 2.5D 纵向压扁回归测试
//
// 规则：贴在某个世界坐标上的「竖直物体 / 文字 / 护盾」必须抵消相机俯仰造成的
// scale(1, k)；贴地的投影（阴影、预警圈、履带）必须跟着地面一起压扁。
// 这里用一个记录变换矩阵的假 2D context，直接断言绘制时的有效矩阵，
// 不依赖浏览器截图，也不依赖任何美术资源。

var assert = require("assert");
var path = require("path");

global.window = global;
global.Image = function () {
  this.onload = null; this.onerror = null;
  this.complete = true; this.naturalWidth = 512; this.naturalHeight = 512;
  this.width = 512; this.height = 512;
};
global.localStorage = {
  getItem: function () { return null; },
  setItem: function () {}
};

var root = path.resolve(__dirname, "..");

// ---------------------------------------------------------------- 假 context

function multiply(m, n) {
  return {
    a: m.a * n.a + m.c * n.b,
    b: m.b * n.a + m.d * n.b,
    c: m.a * n.c + m.c * n.d,
    d: m.b * n.c + m.d * n.d,
    e: m.a * n.e + m.c * n.f + m.e,
    f: m.b * n.e + m.d * n.f + m.f
  };
}

function applyMatrix(m, x, y) {
  return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f };
}

function gradientStub() {
  return { addColorStop: function () {} };
}

function makeContext(label) {
  var current = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  var stack = [];
  var target = {
    calls: [],
    canvas: { width: 1440, height: 900 },
    fillStyle: "#000",
    strokeStyle: "#000",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    shadowColor: "transparent",
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    font: "10px sans-serif",
    textAlign: "start",
    textBaseline: "alphabetic",
    imageSmoothingEnabled: true,
    filter: "none"
  };
  var recording = ["fillRect", "strokeRect", "fillText", "strokeText", "drawImage", "arc", "ellipse", "moveTo", "lineTo", "rect"];
  recording.forEach(function (name) {
    target[name] = function () {
      target.calls.push({
        name: name,
        args: Array.prototype.slice.call(arguments),
        matrix: { a: current.a, b: current.b, c: current.c, d: current.d, e: current.e, f: current.f },
        label: label || ""
      });
    };
  });
  target.save = function () {
    stack.push({ a: current.a, b: current.b, c: current.c, d: current.d, e: current.e, f: current.f });
  };
  target.restore = function () {
    if (stack.length) { current = stack.pop(); }
  };
  target.translate = function (x, y) {
    current = multiply(current, { a: 1, b: 0, c: 0, d: 1, e: x || 0, f: y || 0 });
  };
  target.scale = function (x, y) {
    current = multiply(current, { a: x, b: 0, c: 0, d: y === undefined ? x : y, e: 0, f: 0 });
  };
  target.rotate = function (angle) {
    var cos = Math.cos(angle);
    var sin = Math.sin(angle);
    current = multiply(current, { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 });
  };
  target.setTransform = function (a, b, c, d, e, f) {
    current = { a: a, b: b, c: c, d: d, e: e, f: f };
  };
  target.resetTransform = function () {
    current = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  };
  target.createLinearGradient = gradientStub;
  target.createRadialGradient = gradientStub;
  target.createPattern = function () { return {}; };
  target.createImageData = function (width, height) {
    return { width: width, height: height, data: new Uint8ClampedArray(width * height * 4) };
  };
  target.getImageData = function (x, y, width, height) {
    return { width: width, height: height, data: new Uint8ClampedArray(width * height * 4) };
  };
  target.measureText = function (text) { return { width: String(text).length * 7 }; };
  target.getTransform = function () { return { a: current.a, b: current.b, c: current.c, d: current.d, e: current.e, f: current.f }; };

  // 未显式实现的方法一律当无操作，避免新增绘制代码把测试打挂
  return new Proxy(target, {
    get: function (object, property) {
      if (property in object) { return object[property]; }
      if (typeof property === "symbol") { return undefined; }
      return function () {};
    }
  });
}

function makeCanvasStub() {
  return {
    width: 0,
    height: 0,
    getContext: function () { return makeContext("sprite"); }
  };
}

global.document = {
  createElement: function (tag) {
    if (tag === "canvas") { return makeCanvasStub(); }
    return {};
  },
  getElementById: function () { return null; }
};

// ---------------------------------------------------------------- 加载模块

["config", "view", "collision", "entities", "map", "battlefield", "ai", "effects"].forEach(function (name) {
  require(path.join(root, "js", name + ".js"));
});
TankGame.Audio = {
  play: function () {},
  playBurning: function () { return {}; },
  stopAllBurning: function () {}
};
require(path.join(root, "js", "game.js"));
require(path.join(root, "js", "shop.js"));
require(path.join(root, "js", "result.js"));
require(path.join(root, "js", "boss.js"));
require(path.join(root, "js", "field-skills.js"));
require(path.join(root, "js", "rework-config.js"));
require(path.join(root, "js", "rework-rules.js"));
require(path.join(root, "js", "rework-traps.js"));
require(path.join(root, "js", "siege-art.js"));

var View = TankGame.View;

// ---------------------------------------------------------------- 断言工具

function ratio(matrix) {
  // 纵向 / 横向缩放比：1 = 没被压扁，k = 跟着地面压扁
  return Math.abs(matrix.d) / Math.abs(matrix.a);
}

function assertClose(actual, expected, message, tolerance) {
  var limit = tolerance === undefined ? 1e-6 : tolerance;
  assert.ok(Math.abs(actual - expected) <= limit,
    message + "（期望 " + expected.toFixed(4) + "，实际 " + actual.toFixed(4) + "）");
}

function assertIsotropic(matrix, message) {
  assertClose(ratio(matrix), 1, message + "：不应被纵向压扁", 1e-6);
}

function assertGroundSquashed(matrix, k, message) {
  assertClose(ratio(matrix), k, message + "：应跟随地面压扁", 1e-6);
}

function findCall(context, name, predicate) {
  var matches = context.calls.filter(function (call) {
    return call.name === name && (!predicate || predicate(call));
  });
  return matches.length ? matches[matches.length - 1] : null;
}

var failures = 0;
function check(name, body) {
  try {
    body();
    console.log("  ok  " + name);
  } catch (error) {
    failures += 1;
    console.log("  FAIL " + name + " → " + error.message);
  }
}

// ---------------------------------------------------------------- 用例

var PITCH = 48;
View.setPitch(PITCH, false);
var K = View.k;
assert.ok(K < 0.9, "48° 俯仰应产生明显的纵向压缩");

check("View.billboard 在 2.5D 下把纵向拉回 1:1，2D 下不动", function () {
  var pitched = makeContext("billboard");
  pitched.scale(1, K);
  pitched.save();
  View.billboard(pitched);
  pitched.translate(10, 20);
  pitched.moveTo(0, 0);
  var probe = findCall(pitched, "moveTo");
  assert.ok(probe, "应记录到绘制调用");
  assertIsotropic(probe.matrix, "立牌补偿");

  View.setPitch(0, false);
  var flat = makeContext("flat");
  flat.save();
  View.billboard(flat);
  flat.translate(10, 20);
  flat.moveTo(0, 0);
  var flatProbe = findCall(flat, "moveTo");
  assertIsotropic(flatProbe.matrix, "2D 下应保持恒等");
  View.setPitch(PITCH, false);
});

check("2.5D 装饰物：贴图不被压扁，脚底落在地面点上", function () {
  var context = makeContext("decor");
  context.scale(1, K);
  var decoration = { x: 1234, y: 567, kind: "rock", scale: 1 };
  TankGame.Map.drawDecoration(context, decoration, { seed: 1, decorations: [decoration] }, true);
  var draw = findCall(context, "drawImage");
  assert.ok(draw, "装饰物应通过 drawImage 画出来");
  assertIsotropic(draw.matrix, "装饰物立牌");
  // 贴图矩形的「底边中点」往上让出透明边，必须落回装饰物的地面坐标
  var pad = TankGame.Battlefield.decorationPad;
  var bottomCenter = applyMatrix(draw.matrix,
    draw.args[1] + draw.args[3] / 2,
    draw.args[2] + draw.args[4] - pad);
  assertClose(bottomCenter.x, decoration.x, "装饰物脚底 X 应贴在地面点", 0.5);
  assertClose(bottomCenter.y, decoration.y * K, "装饰物脚底 Y 应贴在地面点", 0.5);
});

check("2.5D 矮墙贴着高墙：高墙露出来的那段立面要补画，不能整段消失", function () {
  var Battlefield = TankGame.Battlefield;
  var steelHeight = Battlefield.getWallHeight("#");
  var brickHeight = Battlefield.getWallHeight("B");
  assert.ok(steelHeight > brickHeight, "钢墙应比砖墙高，否则这个用例没有意义");

  // 立面 clip 的高度就是「高墙 - 南侧矮墙」露出来的那一段
  function facadeClipHeights(cells) {
    var context = makeContext("wall");
    context.scale(1, K);
    Battlefield.drawObstacle(context, { x: 0, y: 0, column: 0, row: 0, kind: "#", width: 60, height: 60 },
      { cells: cells, isBossMap: false }, true);
    return context.calls.filter(function (call) { return call.name === "rect"; })
      .map(function (call) { return call.args[3]; });
  }

  var expected = (steelHeight - brickHeight) / K;
  var withBrick = facadeClipHeights([["#"], ["B"]]);
  var withSteel = facadeClipHeights([["#"], ["#"]]);
  var withNothing = facadeClipHeights([["#"], [" "]]);

  assert.ok(withBrick.some(function (height) { return Math.abs(height - expected) < 0.6; }),
    "砖墙在前时钢墙应补画 " + expected.toFixed(1) + "px 立面，实际 clip 高度 " + JSON.stringify(withBrick));
  assert.ok(withSteel.every(function (height) { return Math.abs(height - expected) >= 0.6; }),
    "同高墙相邻时不该出现这段立面，实际 " + JSON.stringify(withSteel));
  var full = steelHeight / K;
  assert.ok(withNothing.some(function (height) { return Math.abs(height - full) < 0.6; }),
    "南侧空着时应画完整立面 " + full.toFixed(1) + "px，实际 " + JSON.stringify(withNothing));
});

check("2.5D 装饰物整层画在坦克下面", function () {
  var game = new TankGame.Game({
    width: 1440,
    height: 900,
    getContext: function () { return makeContext("render"); }
  }, {
    pointer: { down: false, inside: false },
    isDown: function () { return false; },
    reset: function () {}
  });
  game.start();
  View.setPitch(PITCH, false);

  var order = [];
  var drawDecoration = TankGame.Map.drawDecoration;
  var drawTank = TankGame.Entities.drawTank;
  TankGame.Map.drawDecoration = function () {
    order.push("decor");
    return drawDecoration.apply(this, arguments);
  };
  TankGame.Entities.drawTank = function () {
    order.push("tank");
    return drawTank.apply(this, arguments);
  };
  try {
    game.render(0);
  } finally {
    TankGame.Map.drawDecoration = drawDecoration;
    TankGame.Entities.drawTank = drawTank;
  }

  var lastDecor = order.lastIndexOf("decor");
  var firstTank = order.indexOf("tank");
  assert.ok(lastDecor !== -1, "这一帧应该画到装饰物");
  assert.ok(firstTank !== -1, "这一帧应该画到坦克");
  assert.ok(lastDecor < firstTank,
    "装饰物应全部画在坦克之前（否则草丛/石头会盖住坦克），实际顺序：" + order.join(","));
});

check("2.5D 装饰物的接地阴影仍然跟着地面压扁", function () {
  var context = makeContext("decor-shadow");
  context.scale(1, K);
  var decoration = { x: 400, y: 300, kind: "bush", scale: 1 };
  TankGame.Map.drawDecoration(context, decoration, { seed: 1 }, true);
  var shadow = findCall(context, "ellipse", function (call) {
    // 接地阴影是装饰物这一帧里唯一一个 ellipse
    return true;
  });
  assert.ok(shadow, "应画出接地阴影");
  assertGroundSquashed(shadow.matrix, K, "接地阴影");
});

check("2D 模式不接管装饰物（仍走旧的矢量绘制）", function () {
  var original = TankGame.Battlefield.drawDecoration;
  var called = false;
  TankGame.Battlefield.drawDecoration = function () { called = true; return true; };
  try {
    var context = makeContext("2d-decor");
    TankGame.Map.drawDecoration(context, { x: 200, y: 200, kind: "rock", scale: 1 }, { seed: 1 }, false);
    assert.strictEqual(called, false, "2D 不应调用 battlefield 的立牌绘制");
    assert.ok(context.calls.length > 0, "2D 仍应有绘制调用");
  } finally {
    TankGame.Battlefield.drawDecoration = original;
  }
});

check("联机玩家名字不被压扁", function () {
  var context = makeContext("name");
  context.scale(1, K);
  var tank = TankGame.Entities.createTank(600, 700, "enemy");
  tank.name = "联机玩家A";
  tank.alive = true;
  TankGame.Entities.drawTank(context, tank);
  var text = findCall(context, "fillText", function (call) { return call.args[0] === "联机玩家A"; });
  assert.ok(text, "名字应该被绘制");
  assertIsotropic(text.matrix, "玩家名字");
});

check("敌人血条不被压扁", function () {
  var context = makeContext("healthbar");
  context.scale(1, K);
  var tank = TankGame.Entities.createTank(300, 300, "enemy");
  tank.alive = true;
  tank.health = 25;
  tank.maxHealth = 50;
  TankGame.Entities.drawTank(context, tank);
  // 血条底色：50*scale 宽、6*scale 高
  var bar = findCall(context, "fillRect", function (call) {
    return Math.abs(call.args[2] - 50) < 0.001 && Math.abs(call.args[3] - 6) < 0.001;
  });
  assert.ok(bar, "血条应该被绘制");
  assertIsotropic(bar.matrix, "敌人血条");
});

check("等级护盾环不被压扁", function () {
  var context = makeContext("shield");
  context.scale(1, K);
  var tank = TankGame.Entities.createTank(500, 500, "player");
  tank.alive = true;
  tank.shieldCharges = 2;
  tank.shieldTimer = 3;
  TankGame.Entities.drawTank(context, tank);
  var ring = findCall(context, "arc", function (call) {
    return Math.abs(call.args[2] - 35) < 4 && call.args[3] === 0;
  });
  assert.ok(ring, "护盾环应该被绘制");
  assertIsotropic(ring.matrix, "等级护盾");
});

check("2.5D 普通子弹保持圆形，拖尾仍对准上一帧屏幕位置", function () {
  var context = makeContext("bullet");
  context.scale(1, K);
  var bullet = {
    x: 320, y: 240, previousX: 300, previousY: 220,
    angle: 0, team: "player", radius: 6
  };
  TankGame.Entities.drawBullet(context, bullet);
  var head = findCall(context, "arc");
  assert.ok(head, "应画出子弹弹头");
  assertIsotropic(head.matrix, "普通子弹");
  assertClose(head.args[2], 6, "子弹半径应按世界半径等比绘制", 1e-6);
  var headPoint = applyMatrix(head.matrix, head.args[0], head.args[1]);
  assertClose(headPoint.x, bullet.x, "子弹屏幕 X", 1e-6);
  assertClose(headPoint.y, (bullet.y - View.lift) * K, "子弹屏幕 Y 应抬到炮口高度", 1e-6);
  var tail = findCall(context, "moveTo");
  var tailPoint = applyMatrix(tail.matrix, tail.args[0], tail.args[1]);
  assertClose(tailPoint.x, bullet.previousX, "拖尾上一帧屏幕 X", 1e-6);
  assertClose(tailPoint.y, (bullet.previousY - View.lift) * K, "拖尾上一帧屏幕 Y", 1e-6);
});

check("2.5D 迫击炮弹保持圆形（不再画成竖向椭圆）", function () {
  var context = makeContext("mortar-bullet");
  context.scale(1, K);
  var bullet = {
    x: 420, y: 300, previousX: 420, previousY: 300, angle: -Math.PI / 2,
    team: "player", radius: 4, mortarProjectile: true, flightTimer: 0.5, flightDuration: 1
  };
  TankGame.Entities.drawBullet(context, bullet);
  var arcs = context.calls.filter(function (call) { return call.name === "arc"; });
  assert.ok(arcs.length >= 2, "迫击炮弹应有弹头与高光两个圆");
  arcs.forEach(function (call) { assertIsotropic(call.matrix, "迫击炮弹"); });
  assertClose(arcs[0].args[2], bullet.radius * 4, "迫击炮弹半径", 1e-6);
});

check("2.5D 精英弹跳弹保持圆形", function () {
  var context = makeContext("bounce-bullet");
  context.scale(1, K);
  var fakeGame = { bounceBullets: [{ alive: true, x: 380, y: 260, radius: 9, life: 1, tier: "medium" }] };
  TankGame.Game.prototype.drawEliteBounceBullets.call(fakeGame, context);
  var arcs = context.calls.filter(function (call) { return call.name === "arc"; });
  assert.ok(arcs.length >= 2, "弹跳弹应有弹头与高光");
  arcs.forEach(function (call) { assertIsotropic(call.matrix, "精英弹跳弹"); });
  assertClose(arcs[0].args[2], 9, "弹跳弹半径", 1e-6);
});

check("2.5D 机关飞弹箭头不压扁，旋转方向跟随屏幕投影", function () {
  var context = makeContext("trap-projectile");
  context.scale(1, K);
  var fakeGame = { trapProjectiles: [{ alive: true, x: 250, y: 260, vx: 100, vy: 100 }] };
  TankGame.Game.prototype.drawTrapProjectiles.call(fakeGame, context);
  var arrow = findCall(context, "lineTo");
  assert.ok(arrow, "应画出机关飞弹箭头");
  assertIsotropic(arrow.matrix, "机关飞弹箭头");
  var angle = Math.atan2(arrow.matrix.b, arrow.matrix.a);
  assertClose(angle, Math.atan2(100 * K, 100), "箭头应沿屏幕投影方向", 1e-6);
});

check("场地技能斩击：世界坐标绘制；旧 3×3 站点已移除", function () {
  var context = makeContext("field-slash");
  var fakeGame = {
    fieldSlashes: [{ x: 100, y: 200, angle: 0, length: 360, halfWidth: 90, life: 0.28, maxLife: 0.28 }]
  };
  TankGame.Game.prototype.drawFieldSlashes.call(fakeGame, context);
  var slashEnd = findCall(context, "lineTo", function (call) {
    return Math.abs(call.args[0] - 460) < 0.001 && Math.abs(call.args[1] - 200) < 0.001;
  });
  assert.ok(slashEnd, "密命王牌斩击应沿炮口方向延伸到配置长度");
  assert.strictEqual(TankGame.Game.prototype.drawFieldSite, undefined, "旧 3×3 场地站点绘制已移除");
  assert.strictEqual(typeof TankGame.Game.prototype.activateFieldSkill, "function");
  assert.strictEqual(typeof TankGame.Game.prototype.drawFieldOverlay, "function");
});

check("地面类特效（迫击炮预警圈）保持压扁", function () {
  var context = makeContext("warning");
  context.scale(1, K);
  var fakeGame = { mortarWarnings: [{ x: 100, y: 120, radius: 40, alive: true }] };
  TankGame.Game.prototype.drawMortarWarnings.call(fakeGame, context);
  var ring = findCall(context, "arc", function (call) { return Math.abs(call.args[2] - 40) < 0.001; });
  assert.ok(ring, "预警圈应该被绘制");
  assertGroundSquashed(ring.matrix, K, "地面预警圈");
});

check("所有装饰物变体都能画出来且不报错", function () {
  var kinds = TankGame.Battlefield.decorationKinds();
  assert.ok(kinds.length >= 10, "装饰物种类应覆盖自然物 + 军事道具");
  var context = makeContext("decor-all");
  context.scale(1, K);
  kinds.forEach(function (entry) {
    for (var variant = 0; variant < entry.variants; variant += 1) {
      // 用不同的坐标逼出不同变体，同时保证脚底断言可复算
      var decoration = { x: 100 + variant * 37, y: 200 + variant * 53, kind: entry.kind, scale: 0.85 + variant * 0.1 };
      context.calls.length = 0;
      TankGame.Map.drawDecoration(context, decoration, { seed: 1 }, true);
      var draw = findCall(context, "drawImage");
      assert.ok(draw, entry.kind + " 变体 " + variant + " 应画出贴图");
      assertIsotropic(draw.matrix, entry.kind + " 立牌");
      var pad = TankGame.Battlefield.decorationPad;
      var foot = applyMatrix(draw.matrix,
        draw.args[1] + draw.args[3] / 2,
        draw.args[2] + draw.args[4] - pad);
      assertClose(foot.x, decoration.x, entry.kind + " 脚底 X", 0.5);
      assertClose(foot.y, decoration.y * K, entry.kind + " 脚底 Y", 0.5);
    }
  });
  assert.strictEqual(TankGame.Battlefield.lastDecorationError, undefined,
    "装饰贴图生成不应抛异常：" + JSON.stringify(TankGame.Battlefield.lastDecorationError || null));
});

check("2.5D 中央石台：石板按地面画，台基立面朝南", function () {
  var context = makeContext("platform");
  context.scale(1, K);
  var worldMap = {
    isBossMap: false,
    bossArena: { x: 200, y: 300, width: 840, height: 600, centerX: 620, centerY: 600 }
  };
  var drawn = TankGame.Battlefield.drawStonePlatform(context, worldMap);
  assert.strictEqual(drawn, true, "2.5D 石台应交给 battlefield 绘制");
  var floor = findCall(context, "fillRect", function (call) {
    return Math.abs(call.args[0] - 200) < 0.001 && Math.abs(call.args[1] - 300) < 0.001 &&
      Math.abs(call.args[2] - 840) < 0.001 && Math.abs(call.args[3] - 600) < 0.001;
  });
  assert.ok(floor, "石板地面应铺满整个竞技场");
  assertGroundSquashed(floor.matrix, K, "石板地面");
});

check("2.5D 坦克遗骸：车体顶面随地面压扁、侧壁挤出，地面焦土跟着地面压扁", function () {
  var context = makeContext("wreck");
  context.scale(1, K);
  var wreck = { x: 900, y: 640, bodyAngle: 0.4, visualScale: 1, wreckParticles: [] };
  var drawn = TankGame.Battlefield.drawWreck(context, wreck, { life: 3, variant: 0 });
  assert.strictEqual(drawn, true, "遗骸应交给 battlefield 绘制");
  var images = context.calls.filter(function (call) { return call.name === "drawImage"; });
  assert.ok(images.length >= 2, "遗骸应有侧壁与顶面贴图");
  var draw = images[images.length - 1];
  assertGroundSquashed(draw.matrix, K, "遗骸车体顶面");
  // 贴图中心要抬到车体高度（和坦克同一套 lift 约定），否则遗骸会陷进地面
  assertClose(draw.matrix.f, (wreck.y - View.lift) * K, "遗骸贴图中心应抬到车体高度", 0.5);
  // 焦土画在遗骸自己的世界坐标上（火焰里的烟圈不在这个位置，别抓错）
  var scorch = findCall(context, "arc", function (call) {
    return call.args[2] > 55 && Math.abs(call.args[0] - wreck.x) < 0.001;
  });
  assert.ok(scorch, "应有地面焦土");
  assertGroundSquashed(scorch.matrix, K, "遗骸地面焦土");
});

check("2.5D 固定炮台：基座与炮塔顶面随地面压扁，侧壁挤出，接地投影压扁", function () {
  var context = makeContext("turret");
  context.scale(1, K);
  var turret = {
    x: 700, y: 500, turretAngle: 0.5, visualScale: 1,
    isTurret: true, health: 40, maxHealth: 50
  };
  var drawn = TankGame.Battlefield.drawFixedTurret(context, turret, turret.y - View.lift);
  assert.strictEqual(drawn, true, "炮台应交给 battlefield 绘制");
  var images = context.calls.filter(function (call) { return call.name === "drawImage"; });
  assert.ok(images.length >= 2, "基座和炮塔都应画出来（实际 " + images.length + " 次）");
  images.forEach(function (call) { assertGroundSquashed(call.matrix, K, "炮台贴图"); });
  var shadow = findCall(context, "ellipse");
  assert.ok(shadow, "应有接地投影");
  assertGroundSquashed(shadow.matrix, K, "炮台接地投影");
});

check("炮台的炮口距离与当前模式的炮管长度对齐", function () {
  var art = TankGame.Battlefield.turretArt;
  View.setPitch(48, false);
  var pitched = TankGame.Entities.getMuzzleDistance({ isTurret: true, visualScale: 1 });
  // 2.5D 的炮口要落在贴图画出来的炮管口上，否则炮弹会从炮管中段冒出来
  assertClose(pitched, art.barrelTip * art.scale, "2.5D 炮口距离应等于炮管口位置", 0.5);
  View.setPitch(0, false);
  var flat = TankGame.Entities.getMuzzleDistance({ isTurret: true, visualScale: 1 });
  assertClose(flat, 46, "2D 仍用原版短炮管的 46", 0.01);
  View.setPitch(48, false);
});

check("2.5D 坦克车体 / 炮塔贴图随地面压扁，不再反向拉伸成立牌", function () {
  var context = makeContext("tank-sprites");
  context.scale(1, K);
  var tank = TankGame.Entities.createTank(400, 300, "enemy");
  tank.alive = true;
  tank.bodyAngle = 0.5;
  tank.turretAngle = 1.1;
  TankGame.Entities.drawTank(context, tank);
  var images = context.calls.filter(function (call) { return call.name === "drawImage"; });
  assert.ok(images.length >= 2, "应画出车体与炮塔贴图");
  images.forEach(function (call) { assertGroundSquashed(call.matrix, K, "坦克贴图"); });
});

check("命中口径：炮台基座 40px + 炮管胶囊；坦克命中圈贴合可见足迹", function () {
  var turret = TankGame.Entities.createTank(700, 500, "enemy");
  turret.isTurret = true;
  turret.turretAngle = 0;
  turret.visualScale = 1;
  TankGame.Game.prototype.makeFixedTurret.call({}, turret);
  assert.strictEqual(turret.radius, 40, "炮台基座半径应等于可见外接圆 40");
  var C = TankGame.Collision;
  assert.ok(C.segmentIntersectsTank(662, 440, 662, 560, turret, 0), "基座边缘应命中");
  assert.ok(C.segmentIntersectsTank(762, 480, 762, 520, turret, 0), "炮管末端应命中");
  assert.ok(!C.segmentIntersectsTank(700, 420, 700, 440, turret, 0), "基座和炮管之外不应命中");
  var enemy = TankGame.Entities.createTank(300, 300, "enemy");
  assert.strictEqual(TankGame.Entities.getHitRadius(enemy), 30);
  assert.ok(TankGame.Entities.getHitRadius(enemy) > enemy.radius, "命中圈应大于旧的移动半径 23");
  assert.ok(TankGame.Entities.getDepthY(enemy) > enemy.y, "深度排序锚在足迹南端");
});

check("机关命中圈与 M2.5 重绘后的可见足迹对齐", function () {
  var traps = TankGame.ReworkConfig.traps;
  assert.ok(traps.highVoltageCapacitor.hitRadius >= 40, "电容箱命中圈应覆盖 92px 宽的三罐基座");
  assert.ok(traps.proximityMine.hitRadius >= 30, "地雷命中圈应覆盖 70px 宽的裙边");
  assert.ok(traps.droneStation.hitRadius >= 40, "无人机站点命中圈应覆盖 92px 宽的起降坪");
  assert.ok(traps.poisonArrowWall.hitRadius >= 30, "毒箭墙命中圈应覆盖墙面");
});

check("2.5D 城堡结构：顶面压扁、南立面保持屏幕高度、血条文字不压扁", function () {
  var core = { id: "core", x: 600, y: 400, width: 180, height: 140, alive: true, health: 560, maxHealth: 560 };
  var citadel = { environmentId: "futureTech", core: core };
  var context = makeContext("structure");
  context.scale(1, K);
  TankGame.SiegeArt.drawStructure(context, citadel, core);
  var images = context.calls.filter(function (call) { return call.name === "drawImage"; });
  assert.ok(images.length >= 2, "顶面与南立面应分两块绘制");
  assertGroundSquashed(images[0].matrix, K, "结构顶面");
  assertIsotropic(images[1].matrix, "结构南立面");
  var bar = context.calls.filter(function (call) {
    return call.name === "fillRect" && Math.abs(call.args[2] - 118) < 0.01;
  })[0];
  assert.ok(bar, "核心血条应画出");
  assertIsotropic(bar.matrix, "结构血条");
  var label = context.calls.filter(function (call) {
    return call.name === "fillText" && String(call.args[0]).indexOf("核心") === 0;
  })[0];
  assert.ok(label, "核心标签应画出");
  assertIsotropic(label.matrix, "结构标签");
});

check("2D 模式不接管遗骸与炮台（仍走原版矢量画法）", function () {
  View.setPitch(0, false);
  try {
    var turretContext = makeContext("turret-2d");
    TankGame.Entities.drawTank(turretContext, {
      x: 500, y: 400, turretAngle: 0, visualScale: 1, isTurret: true,
      team: "enemy", health: 40, maxHealth: 50, bodyAngle: 0
    });
    var turretImages = turretContext.calls.filter(function (call) { return call.name === "drawImage"; });
    assert.strictEqual(turretImages.length, 0, "2D 炮台不应绘制贴图");
    // 原版基座是 76×72 的 fillRect，认它能确认走的是旧路径
    var base = findCall(turretContext, "fillRect", function (call) {
      return Math.abs(call.args[0] + 38) < 0.001 && Math.abs(call.args[1] + 36) < 0.001 &&
        Math.abs(call.args[2] - 76) < 0.001 && Math.abs(call.args[3] - 72) < 0.001;
    });
    assert.ok(base, "2D 炮台应画原版的 76×72 基座");

    var wreckContext = makeContext("wreck-2d");
    TankGame.Entities.drawWreck(wreckContext, { x: 300, y: 300, bodyAngle: 0.2, wreckParticles: [] });
    var wreckImages = wreckContext.calls.filter(function (call) { return call.name === "drawImage"; });
    assert.strictEqual(wreckImages.length, 0, "2D 遗骸不应绘制贴图");
    var body = findCall(wreckContext, "fillRect", function (call) {
      return Math.abs(call.args[0] + 27) < 0.001 && Math.abs(call.args[1] + 24) < 0.001 &&
        Math.abs(call.args[2] - 54) < 0.001 && Math.abs(call.args[3] - 48) < 0.001;
    });
    assert.ok(body, "2D 遗骸应画原版的 54×48 车体");
  } finally {
    View.setPitch(48, false);
  }
});

check("火焰是竖直的：2.5D 下火舌与火星都不被压扁，只有贴地底焰压扁", function () {
  var context = makeContext("fire");
  context.scale(1, K);
  var drawn = TankGame.Battlefield.drawFire(context, 400, 300, { size: 30, intensity: 1, seed: 1, time: 5 });
  assert.strictEqual(drawn, true, "火焰应该画出来");
  var arcs = context.calls.filter(function (call) { return call.name === "arc"; });
  assert.ok(arcs.length > 0, "火焰应至少画出底焰和火星");
  var ground = 0;
  arcs.forEach(function (call) {
    var ratio = call.matrix.d / call.matrix.a;
    if (Math.abs(ratio - 1) < 0.001) { return; }
    // 底焰是贴着残骸摊开的一圈光，本来就该压扁（0.62 是它的固定压扁比）
    assert.ok(Math.abs(ratio - 0.62) < 0.001,
      "火焰里的圆弧只允许两种：竖直的（" + ratio.toFixed(3) + "）或贴地底焰（0.62）");
    ground += 1;
  });
  assert.strictEqual(ground, 1, "贴地底焰只该有一圈");
  assert.ok(arcs.length - ground >= 10, "火星和烟应该保持竖直（实际 " + (arcs.length - ground) + " 个）");
  var tongues = context.calls.filter(function (call) { return call.name === "moveTo"; });
  assert.ok(tongues.length >= 5, "应有多条火舌（实际 " + tongues.length + " 条）");
  tongues.forEach(function (call) { assertIsotropic(call.matrix, "火舌"); });
});

check("火焰根部沿椭圆起伏，不是一条直线", function () {
  var context = makeContext("fire-base");
  TankGame.Battlefield.drawFire(context, 400, 300, { size: 40, intensity: 1, seed: 2, time: 3, spread: 14 });
  // 前三层火舌各 5 条，取第一层的 5 个根部看高度差（后面几条是飘离火体的火舌，不算）
  var bases = context.calls.filter(function (call) { return call.name === "moveTo"; })
    .slice(0, 5).map(function (call) { return call.args[1]; });
  assert.strictEqual(bases.length, 5, "第一层应有 5 条火舌");
  var gap = Math.max.apply(null, bases) - Math.min.apply(null, bases);
  assert.ok(gap > 6, "各条火舌的根部高度应拉开差距（实际 " + gap.toFixed(1) + "px）");
});

check("炮台遗骸和坦克遗骸不是同一套画法", function () {
  var tankContext = makeContext("wreck-tank");
  tankContext.scale(1, K);
  TankGame.Battlefield.drawWreck(tankContext, { x: 400, y: 300, bodyAngle: 0 }, { life: 3 });
  var turretContext = makeContext("wreck-turret");
  turretContext.scale(1, K);
  TankGame.Battlefield.drawWreck(turretContext, { x: 400, y: 300, bodyAngle: 0, isTurret: true }, { life: 3 });

  function imagesOf(target) {
    return target.calls.filter(function (call) { return call.name === "drawImage"; })
      .map(function (call) { return call.args[0]; });
  }
  var tankImages = imagesOf(tankContext);
  var turretImages = imagesOf(turretContext);
  assert.ok(tankImages.length > 0 && turretImages.length > 0, "两种遗骸都应该画出来");
  tankImages.forEach(function (image) {
    assert.ok(turretImages.indexOf(image) === -1, "炮台遗骸不能复用坦克遗骸的画布");
  });

  // 基座比车体大一圈，焦土也要跟着更大
  var tankScorch = findCall(tankContext, "arc", function (call) {
    return call.args[2] > 55 && Math.abs(call.args[0] - 400) < 0.001;
  });
  var turretScorch = findCall(turretContext, "arc", function (call) {
    return call.args[2] > 55 && Math.abs(call.args[0] - 400) < 0.001;
  });
  assert.ok(tankScorch && turretScorch, "两种遗骸都应有地面焦土");
  assert.ok(turretScorch.args[2] > tankScorch.args[2] * 1.2,
    "炮台遗骸的焦土应该明显更大（" + turretScorch.args[2].toFixed(1) + " vs " + tankScorch.args[2].toFixed(1) + "）");
});

check("BOSS 图墙体走 2.5D 立面，不再画平面栅栏", function () {
  var context = makeContext("boss-wall");
  context.scale(1, K);
  var bossMap = { cells: [["#"], ["B"]], isBossMap: true, seed: 7 };
  var obstacle = { x: 0, y: 0, column: 0, row: 0, kind: "#", width: 60, height: 60 };
  TankGame.Battlefield.drawObstacle(context, obstacle, bossMap, true);
  var clips = context.calls.filter(function (call) { return call.name === "rect"; })
    .map(function (call) { return call.args[3]; });
  assert.ok(clips.some(function (height) { return height > 0; }), "BOSS 墙应有朝南立面 clip");
  var images = context.calls.filter(function (call) { return call.name === "drawImage"; });
  assert.ok(images.length > 0, "BOSS 墙应画出顶面/立面贴图");
  assert.ok(TankGame.Battlefield.patterns.wasteland, "BOSS 图应使用独立荒地材质");
  TankGame.Battlefield.drawObstacle(context, obstacle, bossMap, false);
  var bossCacheKeys = Object.keys(TankGame.Battlefield.wallSpriteCache || {})
    .filter(function (key) { return key.indexOf("boss|") === 0; });
  assert.ok(bossCacheKeys.length > 0, "BOSS 墙体应进入独立的贴图缓存");
});

check("BOSS 图 Map.drawObstacle 委派给 2.5D 墙体", function () {
  var original = TankGame.Battlefield.drawObstacle;
  var called = 0;
  TankGame.Battlefield.ready = true;
  TankGame.Battlefield.drawObstacle = function () { called += 1; };
  try {
    var context = makeContext("boss-delegate");
    TankGame.Map.drawObstacle(context,
      { x: 0, y: 0, column: 0, row: 0, kind: "#", width: 60, height: 60 },
      { isBossMap: true, cells: [["#"]] });
    assert.strictEqual(called, 1, "BOSS 墙应委派给 battlefield.drawObstacle");
  } finally {
    TankGame.Battlefield.drawObstacle = original;
  }
});

check("开场动画远景背景板可以预渲染", function () {
  var worldMap = TankGame.Map.create({ seed: 0x51ED270B, level: 10, mode: "brave" });
  var backdrop = TankGame.Battlefield.buildMapBackdrop(worldMap, 0.2);
  assert.ok(backdrop, "应返回背景板画布");
  assert.ok(backdrop.width > 0 && backdrop.height > 0, "背景板尺寸应大于 0");
});

if (failures > 0) {
  console.error(failures + " 个 2.5D 比例用例失败");
  process.exit(1);
}
console.log("2.5D 比例回归：全部通过");
// 这个用例会建大量离屏 canvas，stdout 是管道时 node 跑完不会自己退出，
// 会把整个测试套件卡在这一行（CPU 归零、永远不结束），所以显式收尾。
setTimeout(function () { process.exit(0); }, 10);
