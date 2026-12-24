"use strict";

// 前车之鉴彻底移除（2026-12-25）：奖励池、运行期字段 / 方法 / 触发分支都不保留。
var assert = require("assert");
var fs = require("fs");
var path = require("path");
var storage = Object.create(null);
global.window = global;
global.Image = function () {};
global.localStorage = {
  getItem: function (key) { return storage[key] || null; },
  setItem: function (key, value) { storage[key] = String(value); }
};
var root = path.resolve(__dirname, "..");
["config", "rework-config", "rework-rules", "collision", "entities", "map", "ai", "effects"].forEach(function (name) {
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

var Config = TankGame.Config;
assert.strictEqual(Config.endlessRewards.permanent.some(function (reward) { return reward.id === "frontStep"; }), false, "永久奖励池不含前车之鉴");
assert.strictEqual(Config.endlessRewards.permanent.some(function (reward) { return /前车之鉴/.test(reward.label || ""); }), false);
assert.strictEqual(TankGame.ReworkConfig.endlessRewards, undefined);

var source = fs.readFileSync(path.join(root, "js", "game.js"), "utf8");
assert.strictEqual(/frontStep|FrontStep|movePlayerSafely/.test(source), false, "game.js 中相关字段 / 函数 / 分支清零");

var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
var input = {
  pointer: { x: 900, y: 450, down: false, pressed: false, inside: false },
  isDown: function () { return false; },
  reset: function () {},
  setCamera: function () {}
};
var game = new TankGame.Game(canvas, input);
game.setMode("endless");
game.start();
game.state = Config.states.PLAYING;
game.worldMap.obstacles = [];
game.worldMap.obstacleGrid = [];
game.enemies = [];
game.bullets = [];
// 模拟旧档残留字段：不能读取，也不能在开局 / 开火后恢复出前冲或拖尾。
game.endlessPermanent = { frontStep: 1 };
game.player.bodyAngle = 0;
game.player.turretAngle = 0;
game.player.x = 600;
game.player.y = 600;
var beforeX = game.player.x;
var beforeY = game.player.y;
game.fire(game.player);
assert.strictEqual(game.player.x, beforeX, "旧档 frontStep 不触发前冲");
assert.strictEqual(game.player.y, beforeY);
assert.strictEqual(Object.prototype.hasOwnProperty.call(game, "frontStepTrails"), false, "不再创建拖尾字段");
assert.strictEqual(game.updateFrontStepTrails, undefined);
assert.strictEqual(game.drawFrontStepTrails, undefined);
assert.strictEqual(game.spawnFrontStepTrails, undefined);
assert.strictEqual(game.movePlayerSafely, undefined);
game.update(0.016);
assert.strictEqual(Object.prototype.hasOwnProperty.call(game, "frontStepTrails"), false, "update 不恢复拖尾状态");

console.log("Front step removal tests: PASS");
