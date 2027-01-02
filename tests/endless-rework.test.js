"use strict";

// 无尽胜利规则 / 专用 2.5D 地图 / 小地图安全红线（2026-12-25）。
var assert = require("assert");
var path = require("path");
var storage = Object.create(null);
global.window = global;
global.Image = function () {};
global.localStorage = {
  getItem: function (key) { return Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : null; },
  setItem: function (key, value) { storage[key] = String(value); },
  removeItem: function (key) { delete storage[key]; }
};
var root = path.resolve(__dirname, "..");
["config", "rework-config", "rework-rules", "view", "collision", "entities", "map", "ai", "effects"].forEach(function (name) {
  require(path.join(root, "js", name + ".js"));
});
TankGame.Audio = {
  play: function () {},
  playBurning: function () { return {}; },
  stopAllBurning: function () {},
  stopCinematicAudio: function () {},
  setMusicTrack: function () {}
};
require(path.join(root, "js", "game.js"));
require(path.join(root, "js", "shop.js"));
require(path.join(root, "js", "result.js"));
require(path.join(root, "js", "boss.js"));
require(path.join(root, "js", "field-skills.js"));
require(path.join(root, "js", "rework-traps.js"));
var Config = TankGame.Config;
var Map = TankGame.Map;

function createGame() {
  Object.keys(storage).forEach(function (key) { delete storage[key]; });
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { x: 900, y: 450, down: false, pressed: false, inside: false },
    isDown: function () { return false; },
    reset: function () {},
    setCamera: function () {}
  };
  return new TankGame.Game(canvas, input);
}

function startEndless(game, level) {
  game.setMode("endless");
  // 2027-01-02：环境顺序按本局种子洗牌；测试固定为默认固定顺序（洗牌由 rework-rules 单测覆盖）。
  game.endlessEnvironmentOrder = TankGame.ReworkConfig.endlessEnvironmentOrder.slice();
  game.endlessLevel = level || 1;
  game.resetWorld(false);
  game.state = Config.states.PLAYING;
  return game;
}

function makeRecordingContext() {
  var calls = [];
  var target = { calls: calls };
  return new Proxy(target, {
    get: function (object, property) {
      if (property in object) { return object[property]; }
      return function () {
        calls.push({ name: String(property), args: Array.prototype.slice.call(arguments) });
      };
    },
    set: function (object, property, value) { object[property] = value; return true; }
  });
}

// ---------------------------------------------------------------- 新布局：固定 120×80、四路线、六环境同骨架
var envIds = ["futureTech", "ancientRuins", "darkTunnel", "forbiddenLab", "cloudOcean", "frostOutpost"];
var referenceCells = null;
envIds.forEach(function (environmentId, index) {
  var map = Map.create({ seed: 111 + index, level: (index + 1) * 6, mode: "endless", environmentId: environmentId });
  assert.strictEqual(map.isEndlessLayout, true);
  assert.strictEqual(map.columns, undefined, "Map.columns 是全局 120 列");
  assert.strictEqual(map.cells.length, 80);
  assert.strictEqual(map.cells[0].length, 120);
  assert.strictEqual(map.isBossMap, true, "每个环境第 6 关是一张 BOSS 图");
  assert.strictEqual(map.usedFallback, false);
  assert.strictEqual(map.environmentId, environmentId);
  assert.ok(map.endlessTheme && map.endlessTheme.accent, "环境主题配色存在");
  var validation = Map.validate(map);
  assert.strictEqual(validation.valid, true, environmentId + " 新地图验证通过");
  assert.strictEqual(validation.routeCount, 4, "至少四条可绕行路线");
  assert.strictEqual(validation.routesClear, true);
  assert.ok(map.routes.every(function (route) { return route.cells.length > 20; }));
  assert.ok(map.enemySpawns.length >= 14, "足够敌军出生点");
  assert.ok(map.keyCandidates.length > 100, "有足够钥匙候选");
  var minDecorationGap = Infinity;
  for (var d1 = 0; d1 < map.decorations.length; d1 += 1) {
    for (var d2 = d1 + 1; d2 < map.decorations.length; d2 += 1) {
      minDecorationGap = Math.min(minDecorationGap, Math.hypot(map.decorations[d1].x - map.decorations[d2].x, map.decorations[d1].y - map.decorations[d2].y));
    }
  }
  assert.ok(map.decorations.length === 0 || minDecorationGap >= 85.9, environmentId + " 装饰物之间保留间距（不再叠成组合物）：" + minDecorationGap);
  assert.deepStrictEqual(Array.from(new Set(map.keyCandidates.map(function (point) { return point.zoneId; }))).sort(),
    ["northeast", "northwest", "southeast", "southwest"], "四个候选区都可用");
  assert.ok(Math.hypot(map.enemyBaseAnchor.x - map.playerSpawn.x, map.enemyBaseAnchor.y - map.playerSpawn.y) >= 600, "基地距玩家 ≥600");
  assert.ok(map.enemyBaseAnchor.y < Config.worldHeight / 2, "基地在敌人半区");
  assert.strictEqual(map.bossArena.width, 14 * Map.tileSize);
  assert.strictEqual(map.bossArena.height, 10 * Map.tileSize);
  assert.strictEqual(Map.queryObstacles(map, map.bossArena.x, map.bossArena.y, map.bossArena.x + map.bossArena.width - 1, map.bossArena.y + map.bossArena.height - 1).length, 0);
  assert.ok(map.escapeGateAnchor && Math.hypot(map.escapeGateAnchor.x - map.bossArena.centerX, map.escapeGateAnchor.y - map.bossArena.centerY) > 0, "通道在竞技场边缘");
  assert.ok(map.escapeGateAnchor.y > map.bossArena.y + map.bossArena.height, "通道位于竞技场下边缘外");
  if (TankGame.ReworkConfig.siege.enabledEnvironments.indexOf(environmentId) !== -1) {
    assert.strictEqual(map.siegeEnabled, true, environmentId + " 启用攻城城堡净空");
    var reserve = map.siegeReserve;
    assert.strictEqual(Map.queryObstacles(map, reserve.x, reserve.y, reserve.x + reserve.width - 1, reserve.y + reserve.height - 1).length, 0,
      environmentId + " 城堡净空内没有静态障碍");
    assert.ok(map.keyCandidates.every(function (point) {
      return point.x < reserve.x || point.x > reserve.x + reserve.width || point.y < reserve.y || point.y > reserve.y + reserve.height;
    }), environmentId + " 钥匙候选不进入城堡净空");
  } else {
    var serialized = map.cells.map(function (row) { return row.join(""); }).join("\n");
    if (referenceCells === null) { referenceCells = serialized; }
    assert.strictEqual(serialized, referenceCells, environmentId + " 与其他非攻城环境共用原布局");
  }
});
var futureMap = Map.create({ seed: 7, level: 1, mode: "endless", environmentId: "futureTech" });
var frostMap = Map.create({ seed: 8, level: 5, mode: "endless", environmentId: "frostOutpost" });
assert.notStrictEqual(futureMap.endlessTheme.accent, frostMap.endlessTheme.accent, "六环境换配色");
assert.notDeepStrictEqual(futureMap.endlessTheme.decorations, frostMap.endlessTheme.decorations, "装饰主题随环境变化");
assert.strictEqual(futureMap.isBossMap, false);
assert.strictEqual(futureMap.siegeEnabled, true, "未来科技第 1 关启用城堡净空");
assert.strictEqual(Map.create({ seed: 9, level: 2, mode: "normal" }).isEndlessLayout, undefined, "普通模式不启用新布局");

// ---------------------------------------------------------------- 普通无尽关：钥匙约束与重置
var game = startEndless(createGame(), 1);
assert.strictEqual(game.worldMap.isEndlessLayout, true);
for (var placementAttempt = 0; placementAttempt < 5; placementAttempt += 1) {
  if (placementAttempt > 0) { game.resetWorld(true); }
  var key = game.worldMap.key;
  assert.ok(key && key.active && key.picked === false, "普通关生成一把未拾取钥匙");
  assert.strictEqual(game.endlessKey, key);
  assert.ok(Math.hypot(key.x - game.worldMap.playerSpawn.x, key.y - game.worldMap.playerSpawn.y) >= 1200, "钥匙距出生点 ≥1200");
  assert.ok(Math.hypot(key.x - game.worldMap.enemyBaseAnchor.x, key.y - game.worldMap.enemyBaseAnchor.y) >= 300, "钥匙距基地 ≥300");
  assert.strictEqual(game.worldMap.cells[key.row][key.column], ".", "钥匙落在可行走格");
  assert.strictEqual(Map.circleCollides(game.worldMap, { x: key.x, y: key.y, radius: 28 }), false, "钥匙不在墙 / 机关 / 罐体内");
  assert.ok(game.worldMap.enemySpawns.every(function (spawn) { return Math.hypot(spawn.x - key.x, spawn.y - key.y) >= 100; }), "钥匙不在敌人出生点");
  assert.ok(game.traps.every(function (trap) { return Math.hypot(trap.x - key.x, trap.y - key.y) >= Math.max(76, (trap.radius || 30) + 36); }), "钥匙不落在机关");
  assert.ok(game.energyCans.every(function (can) { return Math.hypot(can.x + can.width / 2 - key.x, can.y + can.height / 2 - key.y) >= 90; }), "钥匙不落在能量罐");
}

// 清光敌人但没钥匙 / 没回出生点 → 不能过关。
game = startEndless(createGame(), 1);
game.enemies = [];
game.worldMap.key.picked = false;
game.update(0.016);
assert.strictEqual(game.state, Config.states.PLAYING, "杀光敌人但未拿钥匙不能过关");
assert.strictEqual(game.completionHandled, false);

// 拾取边界 ≤28；HUD 只给状态文字，不含方向 / 距离。
var currentKey = game.worldMap.key;
game.player.x = currentKey.x + 28.01;
game.player.y = currentKey.y;
game.updateEndlessObjectives(0.016);
assert.strictEqual(currentKey.picked, false, "距离 28.01 不拾取");
game.player.x = currentKey.x + 28;
game.updateEndlessObjectives(0.016);
assert.strictEqual(currentKey.picked, true, "距离 28 拾取");
assert.strictEqual(game.getEndlessObjectiveText(), "已取得钥匙 · 返回出生点");
assert.strictEqual(/[0-9]|米|px|箭头|[↑↓←→↖↗↘↙]/.test(game.getEndlessObjectiveText()), false, "HUD 不显示距离 / 方向");
assert.strictEqual(game.state, Config.states.PLAYING, "拾取后未回出生点不能过关");
game.enemies = [];
game.update(0.016);
assert.strictEqual(game.state, Config.states.PLAYING, "拿钥匙但仍在原地不能过关");

// 返回出生点 ≤90 → completeLevel；91 不行。
game.player.x = game.worldMap.playerSpawn.x + 91;
game.player.y = game.worldMap.playerSpawn.y;
game.updateEndlessObjectives(0.016);
assert.strictEqual(game.state, Config.states.PLAYING, "距出生点 91 不能过关");
game.player.x = game.worldMap.playerSpawn.x + 90;
game.updateEndlessObjectives(0.016);
assert.strictEqual(game.state, Config.states.REWARD, "钥匙 + 距出生点 ≤90 过关进入奖励");
assert.strictEqual(game.endlessStagesCleared, 1);

// 每关 / 重开都重置钥匙与拾取状态。
game.resetWorld(true);
assert.ok(game.worldMap.key && !game.worldMap.key.picked && game.worldMap.key.active, "下一关重新生成未拾取钥匙");
assert.notStrictEqual(game.worldMap.key, currentKey);
assert.strictEqual(game.getEndlessObjectiveText(), "寻找钥匙");
game.worldMap.key.picked = true;
game.resetWorld(false);
assert.strictEqual(game.worldMap.key.picked, false, "失败重开重置拾取状态");

// ---------------------------------------------------------------- BOSS 无尽关：关门阻挡 / 击败才开 / 进入才过关
var bossGame = startEndless(createGame(), 6);
assert.strictEqual(bossGame.worldMap.isBossMap, true);
assert.strictEqual(bossGame.worldMap.key, null, "BOSS 关不生成钥匙");
var gate = bossGame.worldMap.escapeGate;
assert.ok(gate && gate.open === false && gate.locked === true, "逃生通道初始关闭");
assert.strictEqual(bossGame.getEndlessObjectiveText(), "击败 BOSS 开启逃生通道");
assert.strictEqual(Map.circleCollides(bossGame.worldMap, { x: gate.x, y: gate.y, radius: 23 }), true, "关闭的通道有碰撞");
bossGame.player.x = gate.x;
bossGame.player.y = gate.y;
bossGame.updateEndlessObjectives(0.016);
assert.strictEqual(gate.open, false);
assert.strictEqual(bossGame.state, Config.states.PLAYING, "BOSS 未死碰到通道不过关");
assert.strictEqual(bossGame.fieldPopup && bossGame.fieldPopup.text, "击败 BOSS 才能开启", "碰到关闭通道给出提示");

// 小怪清光但 BOSS 还在 → 不能过关、通道仍关。
bossGame.enemies = bossGame.enemies.filter(function (enemy) { return enemy.isBoss; });
bossGame.update(0.016);
assert.strictEqual(gate.open, false);
assert.strictEqual(bossGame.state, Config.states.PLAYING, "BOSS 未死不能过关");

// BOSS 死亡 → 立即开门（即使还有小怪），但不会自动过关。
bossGame.enemies.forEach(function (enemy) { if (enemy.isBoss) { enemy.alive = false; enemy.health = 0; } });
var minion = TankGame.Entities.createTank(gate.x + 400, gate.y + 400, "enemy");
minion.health = 100; minion.maxHealth = 100; minion.mode = Object.assign({}, Config.modes.endless);
bossGame.enemies.push(minion);
bossGame.player.x = bossGame.worldMap.playerSpawn.x;
bossGame.player.y = bossGame.worldMap.playerSpawn.y;
bossGame.updateEndlessObjectives(0.016);
assert.strictEqual(gate.open, true, "BOSS 死亡后通道开启");
assert.strictEqual(gate.locked, false);
assert.ok(gate.animation > 0, "开门动画开始");
assert.strictEqual(bossGame.getEndlessObjectiveText(), "进入逃生通道");
assert.strictEqual(bossGame.state, Config.states.PLAYING, "BOSS 死亡不自动过关");
assert.strictEqual(Map.circleCollides(bossGame.worldMap, { x: gate.x, y: gate.y, radius: 23 }), false, "开启后的通道不再阻挡");
bossGame.updateEndlessObjectives(0.2);
assert.ok(gate.animation > 0.1, "开门动画推进");

// 距通道 81 不行，≤80 才 completeLevel；小怪仍活着也允许过关。
bossGame.player.x = gate.x + 81;
bossGame.player.y = gate.y;
bossGame.updateEndlessObjectives(0.016);
assert.strictEqual(bossGame.state, Config.states.PLAYING, "距通道 81 不过关");
bossGame.player.x = gate.x + 80;
bossGame.updateEndlessObjectives(0.016);
assert.strictEqual(bossGame.state, Config.states.REWARD, "进入通道范围过关");
assert.strictEqual(bossGame.endlessStagesCleared, 1);

// BOSS 失败重开：通道恢复关闭。
bossGame.endlessLevel = 6;
bossGame.resetWorld(false);
assert.strictEqual(bossGame.worldMap.escapeGate.open, false, "BOSS 关重开恢复关闭通道");
assert.strictEqual(bossGame.worldMap.key, null);

// ---------------------------------------------------------------- 小地图：无钥匙访问、玩家位置更新
var minimapGame = startEndless(createGame(), 1);
var minimapMap = minimapGame.worldMap;
var originalKey = minimapMap.key;
var touchedKey = false;
Object.defineProperty(minimapMap, "key", {
  configurable: true,
  get: function () { touchedKey = true; throw new Error("minimap must not read key"); }
});
var recording = makeRecordingContext();
try {
  minimapGame.drawEndlessMinimap(recording, 160, 110);
} finally {
  Object.defineProperty(minimapMap, "key", { configurable: true, writable: true, value: originalKey });
}
assert.strictEqual(touchedKey, false, "小地图绘制路径不访问钥匙对象");
assert.ok(recording.calls.some(function (call) { return call.name === "fillRect"; }), "小地图绘制了地形");
assert.ok(recording.calls.some(function (call) { return call.name === "fillText"; }), "小地图绘制了目标提示文字");
assert.ok(recording.calls.every(function (call) { return call.name !== "fillText" || String(call.args[0]).indexOf("钥匙") === -1; }), "小地图目标文字不含钥匙");
function lastPlayerArcPoint(calls) {
  var arcs = calls.filter(function (call) { return call.name === "arc"; });
  var arc = arcs[arcs.length - 1];
  return { x: arc.args[0], y: arc.args[1] };
}
var beforePoint = lastPlayerArcPoint(recording.calls);
minimapGame.player.x += 1800;
minimapGame.player.y -= 900;
var movedRecording = makeRecordingContext();
minimapGame.drawEndlessMinimap(movedRecording, 160, 110);
var afterPoint = lastPlayerArcPoint(movedRecording.calls);
assert.notDeepStrictEqual(afterPoint, beforePoint, "小地图玩家标记随位置更新");

console.log("Endless rework tests: PASS");
