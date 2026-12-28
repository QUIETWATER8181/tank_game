"use strict";

// 六环境场景美术层（scene-art.js / trap-art.js）的结构与冒烟回归。
// 目标不是像素比对，而是保证：每个环境确实拿到独立材质、27 个机关都有新绘制入口、
// 六环境基地 / 通道贴图能生成、任意机关状态绘制不抛错、2.5D 仍走 billboard。

var assert = require("assert");
var path = require("path");

global.window = global;
global.Image = function () { this.onload = null; this.onerror = null; };
global.localStorage = {
  getItem: function () { return null; },
  setItem: function () {}
};

var root = path.resolve(__dirname, "..");

function gradientStub() { return { addColorStop: function () {} }; }

function makeContext() {
  var target = {
    canvas: { width: 1440, height: 900 },
    fillStyle: "#000", strokeStyle: "#000", lineWidth: 1, lineCap: "butt", lineJoin: "miter",
    globalAlpha: 1, globalCompositeOperation: "source-over", shadowColor: "transparent", shadowBlur: 0,
    font: "10px sans-serif", textAlign: "start", textBaseline: "alphabetic", filter: "none",
    calls: [],
    createLinearGradient: gradientStub,
    createRadialGradient: gradientStub,
    createPattern: function () { return {}; },
    createImageData: function (width, height) {
      return { width: width, height: height, data: new Uint8ClampedArray(width * height * 4) };
    },
    measureText: function (text) { return { width: String(text).length * 7 }; }
  };
  ["fillRect", "strokeRect", "fillText", "strokeText", "drawImage", "arc", "ellipse", "moveTo", "lineTo",
    "rect", "beginPath", "closePath", "fill", "stroke", "save", "restore", "translate", "scale", "rotate",
    "quadraticCurveTo", "bezierCurveTo", "setLineDash", "clip", "putImageData", "setTransform", "resetTransform"
  ].forEach(function (name) {
    target[name] = function () { target.calls.push({ name: name, args: Array.prototype.slice.call(arguments) }); };
  });
  return new Proxy(target, {
    get: function (object, property) {
      if (property in object) { return object[property]; }
      if (typeof property === "symbol") { return undefined; }
      return function () {};
    },
    set: function (object, property, value) { object[property] = value; return true; }
  });
}

var createdCanvases = [];
global.document = {
  createElement: function (tag) {
    if (tag !== "canvas") { return {}; }
    var canvas = {
      width: 0, height: 0, _context: null,
      getContext: function () {
        if (!this._context) { this._context = makeContext(); }
        return this._context;
      }
    };
    createdCanvases.push(canvas);
    return canvas;
  },
  getElementById: function () { return null; }
};

[
  "config", "view", "collision", "entities", "map", "battlefield", "ai", "effects", "game", "shop",
  "result", "boss", "field-skills", "rework-config", "rework-rules", "rework-traps", "scene-art", "tank-art", "trap-art", "trap-art-m25"
].forEach(function (name) { require(path.join(root, "js", name + ".js")); });

var TankGame = global.TankGame;
var SceneArt = TankGame.SceneArt;
var ENVS = ["futureTech", "ancientRuins", "darkTunnel", "forbiddenLab", "cloudOcean", "frostOutpost"];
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

check("六环境各自拥有独立调色板、地表与墙体材质", function () {
  var ground = [], walls = [];
  ENVS.forEach(function (env) {
    assert.ok(SceneArt.palettes[env], env + " 缺调色板");
    assert.ok(SceneArt.getGroundTile(env), env + " 缺地表材质");
    assert.ok(SceneArt.getWallTile(env, "#", false), env + " 缺墙体材质");
    ground.push(SceneArt.getGroundTile(env));
    walls.push(SceneArt.getWallTile(env, "#", false));
  });
  assert.strictEqual(new Set(ground).size, 6, "六个环境的地表不应共用同一张画布");
  assert.strictEqual(new Set(walls).size, 6, "六个环境的墙体不应共用同一张画布");
  assert.notStrictEqual(SceneArt.getGroundTile("futureTech"), SceneArt.getGroundTile("ancientRuins"));
});

check("六环境都有环境专属地标与可生成的基地 / 逃生通道贴图", function () {
  ENVS.forEach(function (env) {
    assert.ok(SceneArt.signatureDecor[env] && SceneArt.signatureDecor[env].length >= 1, env + " 缺专属地标");
    SceneArt.signatureDecor[env].forEach(function (kind) {
      if (kind === "rubble" || kind === "drum") { return; }
      assert.ok(SceneArt.hasDecorationArt(kind), env + " 地标 " + kind + " 未注册绘制");
    });
    assert.ok(SceneArt.getBaseSprite(env, false), env + " 基地贴图生成失败");
    assert.ok(SceneArt.getBaseSprite(env, true), env + " 基地摧毁贴图生成失败");
    assert.ok(SceneArt.getGateSprite(env), env + " 逃生通道贴图生成失败");
  });
});

check("27 种机关全部注册了独立精修绘制器", function () {
  var traps = Object.keys(TankGame.ReworkConfig.traps);
  assert.strictEqual(traps.length, 27);
  traps.forEach(function (type) {
    assert.strictEqual(typeof SceneArt.trapPainters[type], "function", type + " 缺绘制器");
  });
  assert.strictEqual(Object.keys(SceneArt.trapPainters).length, 27);
});

check("27 种机关在待机 / 预警 / 激活 / 破坏态绘制不抛错", function () {
  var context = makeContext();
  var game = { traps: [], elapsed: 1.25, worldMap: { environmentId: "futureTech" }, fieldWinterActive: true };
  SceneArt.lastTrapError = null;
  Object.keys(TankGame.ReworkConfig.traps).forEach(function (type) {
    ["idle", "warning", "active", "broken"].forEach(function (state) {
      var trap = {
        type: type, x: 300, y: 300, alive: true, phase: state, state: state, broken: state === "broken",
        warningTimer: 0.3, timer: 0.3, cycleTimer: 0.3, standTimer: 0.2, used: false, pulseFx: state === "active" ? 0.3 : 0,
        headX: 330, headY: 380, stoneX: 320, stoneY: 340, targetX: 360, targetY: 320, traveled: 20,
        pendingRevive: state === "active" ? { timer: 0.4 } : null,
        parts: [
          { x: 280, y: 300, alive: state !== "broken", hp: 1, maxHp: 1 },
          { x: 360, y: 300, alive: state !== "broken", hp: 1, maxHp: 1 }
        ],
        zone: { x: 260, y: 280, width: 120, height: 60 }, angle: 0.2, direction: 0.4
      };
      game.traps = [trap];
      TankGame.Game.prototype.drawTraps.call(game, context);
      assert.ok(!SceneArt.lastTrapError, type + " / " + state + " 绘制抛错：" + JSON.stringify(SceneArt.lastTrapError));
    });
  });
});

check("基地 / 钥匙 / 通道接管绘制：2.5D 下主体走 billboard", function () {
  TankGame.View.setPitch(48, false);
  var context = makeContext();
  var gate = { x: 500, y: 400, radius: 80, open: false, animation: 0 };
  var game = {
    elapsed: 1,
    worldMap: { environmentId: "futureTech", key: { x: 500, y: 400, active: true, picked: false }, escapeGate: gate },
    enemyBase: { x: 500, y: 400, health: 560, maxHealth: 560, alive: true, spawnFlash: 0, hitFlash: 0 }
  };
  SceneArt.drawEnemyBase(game, context);
  SceneArt.drawEndlessKey(game, context);
  SceneArt.drawEscapeGate(game, context);
  assert.ok(context.calls.some(function (call) { return call.name === "scale" && call.args[1] > 1.1; }), "2.5D 立牌应出现纵向反向缩放");
  assert.strictEqual(typeof TankGame.Game.prototype.drawTraps, "function");
});

check("坦克材质层：六环境有不同积尘 / 倒角贴图，且增强图按原图缓存", function () {
  var TankArt = TankGame.TankArt;
  assert.ok(TankArt && typeof TankArt.getEnhancedSprite === "function", "TankArt 未加载");
  var dirtColors = {};
  ENVS.forEach(function (env) {
    var patina = TankArt.patinaFor({ team: "enemy", environmentId: env });
    assert.ok(patina && patina.dirt && patina.rim && patina.grime, env + " 缺坦克材质参数");
    dirtColors[patina.dirt] = true;
  });
  assert.ok(Object.keys(dirtColors).length >= 5, "六环境坦克应使用不同尘土 / 苔 / 霜配色");
  TankArt.resetCache();
  var fakeImage = { complete: true, naturalWidth: 512, src: "fake://tank-hull.png" };
  var enhanced = TankArt.getEnhancedSprite(fakeImage, { team: "enemy", environmentId: "futureTech" });
  assert.notStrictEqual(enhanced, fakeImage, "应返回增强后的缓存画布");
  assert.ok(TankArt.cacheSize() >= 1, "增强贴图应进入缓存");
  assert.ok(!TankArt.lastError, "坦克材质生成抛错：" + TankArt.lastError);
});

check("基地大要塞：六环境八类建筑模块可生成，连续城墙围成军事基地", function () {
  var kinds = ["tower", "wall", "curtain", "sideWall", "gate", "barracks", "generator", "pylon"];
  ENVS.forEach(function (env) {
    kinds.forEach(function (kind) {
      assert.ok(SceneArt.getBaseModuleSprite(env, kind, 0), env + " 缺基地模块 " + kind);
    });
  });
  var layout = SceneArt.baseCompoundLayout("futureTech", 500, 500);
  assert.ok(layout.length >= 20, "要塞应由至少 20 个模块围成");
  assert.ok(layout.filter(function (item) { return item.kind === "curtain"; }).length >= 5, "应有连续的前 / 后横向城墙");
  assert.ok(layout.filter(function (item) { return item.kind === "sideWall"; }).length >= 6, "应有左右两侧连续城墙");
  assert.ok(layout.filter(function (item) { return item.kind === "tower"; }).length >= 4, "四角应有角塔");
  var context = makeContext();
  var items = [];
  var game = {
    enemyBase: { x: 500, y: 500, alive: true, health: 560, maxHealth: 560, hitFlash: 0 },
    worldMap: { environmentId: "futureTech" }
  };
  assert.strictEqual(SceneArt.appendBaseDepthItems(game, context, items), true);
  assert.ok(items.length >= 11, "模块 + 中央主堡 + 独立血条都应进入深度队列");
  assert.ok(items.some(function (item) { return item.depth >= 1500; }), "血条应有独立最上层深度");
  items.forEach(function (item) { item.draw(); });
  assert.ok(!SceneArt.lastBaseModuleError, "基地模块绘制抛错：" + SceneArt.lastBaseModuleError);
});

if (failures) {
  console.error("scene-art tests failed: " + failures);
  process.exitCode = 1;
} else {
  console.log("scene-art tests passed");
}
