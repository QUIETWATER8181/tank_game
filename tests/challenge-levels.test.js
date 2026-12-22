"use strict";

var assert = require("assert");
var path = require("path");

global.window = global;
global.Image = function () { this.onload = null; this.onerror = null; };
global.localStorage = {
  _data: Object.create(null),
  getItem: function (key) { return this._data[key] || null; },
  setItem: function (key, value) { this._data[key] = String(value); }
};

var root = path.resolve(__dirname, "..");
["config", "collision", "entities", "map", "ai", "effects"].forEach(function (name) {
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

function createGame() {
  localStorage._data = Object.create(null);
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { down: false, inside: false, pressed: false },
    isDown: function () { return false; },
    reset: function () {},
    setCamera: function () {}
  };
  return new TankGame.Game(canvas, input);
}

function near(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < 0.000001, (message || "数值不符") + "：" + actual + " vs " + expected);
}

function assertWave(game, expected) {
  var normal = game.enemies.filter(function (enemy) { return !enemy.isElite && !enemy.isBoss; });
  var elites = game.enemies.filter(function (enemy) { return enemy.isElite; });
  var bosses = game.enemies.filter(function (enemy) { return enemy.isBoss; });
  assert.strictEqual(game.enemies.length, expected.total);
  assert.strictEqual(normal.length, 6);
  assert.strictEqual(elites.length, expected.elites);
  assert.strictEqual(bosses.length, expected.bosses);
  normal.forEach(function (enemy) {
    assert.strictEqual(enemy.health, 100);
    assert.strictEqual(enemy.bulletDamage, 25);
    near(enemy.mode.enemySpeed, expected.speed);
    near(enemy.mode.reactionTime, expected.reaction);
    near(enemy.mode.fireCooldown, expected.fire);
    near(enemy.mode.aimError, expected.aim);
    near(enemy.mode.pathInterval, expected.path);
    near(enemy.mode.strafeChance, expected.strafe);
  });
  elites.forEach(function (enemy) {
    assert.strictEqual(enemy.health, 250);
    assert.strictEqual(enemy.maxHealth, 250);
    assert.strictEqual(enemy.bulletDamage, 25);
    assert.strictEqual(enemy.radius, 23, "精英碰撞半径仍为 23");
    assert.strictEqual(enemy.visualScale, 1.1);
  });
}

var game = createGame();
game.setMode("challenge");
game.start();
assert.strictEqual(game.challengeLevel, 1);
assert.strictEqual(game.lives, 1);
assert.strictEqual(game.player.maxHealth, 100);
assert.strictEqual(game.player.bulletDamage, 25);
assert.ok(TankGame.ReworkConfig.environments.some(function (environment) { return environment.id === game.activeEnvironmentId; }),
  "挑战每关必须抽到一个环境");
assertWave(game, { total: 7, elites: 1, bosses: 0, speed: 104.04, reaction: 0.1656, fire: 0.987, aim: 0.0315, path: 0.3496, strafe: 0.62 });
var firstEnvironment = game.activeEnvironmentId;

game.score = 4321;
game.completeLevel();
assert.strictEqual(game.state, TankGame.Config.states.LEVEL_CLEAR);
assert.strictEqual(game.lastCompletedLevel, 1);
assert.strictEqual(game.challengeStagesCleared, 1);
assert.strictEqual(game.partsTotalReward, 10, "挑战每过一关立即入账 +10（2026-12-22 定稿）");
assert.strictEqual(game.parts, 10, "第 1 关 +10 已到账");
game.startNextChallengeLevel();
assert.strictEqual(game.challengeLevel, 2);
assert.strictEqual(game.lives, 1);
assert.strictEqual(game.challengeStagesCleared, 1, "进入下一关不能清空已通过关记录");
assertWave(game, { total: 8, elites: 2, bosses: 0, speed: 112.2, reaction: 0.126, fire: 0.8085, aim: 0.02275, path: 0.266, strafe: 0.86 });

game.completeLevel();
game.startNextChallengeLevel();
assert.strictEqual(game.challengeLevel, 3);
assert.strictEqual(game.lives, 1);
assertWave(game, { total: 9, elites: 2, bosses: 1, speed: 132.6, reaction: 0.072, fire: 0.525, aim: 0.014, path: 0.152, strafe: 0.95 });
var boss = game.findLevelBoss();
assert.ok(boss);
assert.strictEqual(boss.health, 800);
assert.strictEqual(boss.maxHealth, 800);
assert.strictEqual(boss.bulletDamage, 44);
assert.strictEqual(boss.bossShieldCharges, 2);
assert.strictEqual(boss.boss_skills.length, 3);
assert.strictEqual(new Set(boss.boss_skills).size, 3);
assert.strictEqual(game.worldMap.isBossMap, true, "挑战第 3 关有 BOSS 图");

game.completeLevel();
assert.strictEqual(game.state, TankGame.Config.states.VICTORY);
assert.strictEqual(game.lastCompletedLevel, 3);
assert.strictEqual(game.partsTotalReward, 300, "挑战完整通关 +10 +50 +240，与分数无关");
assert.strictEqual(game.parts, 300);

// 失败结算：普通挑战暂不发已过关零件；潜入契约死亡保留已获得部分。
var failedSettlement = createGame();
failedSettlement.setMode("challenge");
failedSettlement.start();
failedSettlement.score = 99999;
failedSettlement.player.alive = false;
failedSettlement.updatePlayerLifeCycle(0.016);
assert.strictEqual(failedSettlement.state, TankGame.Config.states.DEFEAT);
assert.strictEqual(failedSettlement.partsTotalReward, 0);
assert.strictEqual(failedSettlement.parts, 0);

var stealth = createGame();
stealth.setContract("stealth");
stealth.setMode("challenge");
stealth.start();
stealth.completeLevel();
stealth.startNextChallengeLevel();
stealth.player.alive = false;
stealth.updatePlayerLifeCycle(0.016);
assert.strictEqual(stealth.state, TankGame.Config.states.DEFEAT);
assert.strictEqual(stealth.parts, 10, "潜入契约失败保留已通过第 1 关的 +10");

var failedRun = createGame();
failedRun.setMode("challenge");
failedRun.start();
failedRun.completeLevel();
failedRun.startNextChallengeLevel();
failedRun.player.alive = false;
failedRun.updatePlayerLifeCycle(0.016);
assert.strictEqual(failedRun.state, TankGame.Config.states.DEFEAT);
assert.strictEqual(failedRun.resultLevel, 2);
assert.strictEqual(failedRun.parts, 10, "挑战中途失败不收回已通过关的 +10");
assert.strictEqual(failedRun.partsTotalReward, 10);
failedRun.start();
assert.strictEqual(failedRun.challengeLevel, 1);
assert.strictEqual(failedRun.challengeStagesCleared, 0);
assertWave(failedRun, { total: 7, elites: 1, bosses: 0, speed: 104.04, reaction: 0.1656, fire: 0.987, aim: 0.0315, path: 0.3496, strafe: 0.62 });

// 胜利条件必须实际清空全部存活单位；只剩遗骸也算已击破全部坦克。
var winCondition = createGame();
winCondition.setMode("challenge");
winCondition.start();
winCondition.state = TankGame.Config.states.PLAYING;
winCondition.enemies.forEach(function (enemy) { enemy.alive = false; enemy.wreck = true; enemy.wreckLife = 3; });
winCondition.update(1 / 60);
assert.strictEqual(winCondition.state, TankGame.Config.states.LEVEL_CLEAR, "全部坦克（含精英/BOSS）被击破才过关");

var aiEnemy = TankGame.Entities.createTank(100, 100, "enemy");
TankGame.AI.initialize(aiEnemy, 2, {
  enemySpeed: 100, enemyTurnSpeed: 2, reactionTime: 0.1, pathInterval: 0.5,
  fireCooldown: 1, aimError: 0.1, detectionRange: 900, attackRange: 700,
  preferredRange: 300, strafeChance: 1
});
var aiAlly = TankGame.Entities.createTank(200, 100, "enemy");
var aiPlayer = TankGame.Entities.createTank(300, 100, "player");
assert.strictEqual(TankGame.AI.isFriendlyFireBlocked(aiEnemy, aiPlayer, [aiEnemy, aiAlly]), true);
aiAlly.y = 180;
assert.strictEqual(TankGame.AI.isFriendlyFireBlocked(aiEnemy, aiPlayer, [aiEnemy, aiAlly]), false);
assert.strictEqual(aiEnemy.tacticalSlot, 2);
assert.strictEqual(typeof aiEnemy.strafeDirection, "number");
assert.strictEqual(aiEnemy.attackManeuver, "hold");

console.log("Challenge campaign tests: PASS");
