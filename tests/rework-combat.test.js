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

function createGame(mode) {
  localStorage._data = Object.create(null);
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { down: false, pressed: false, inside: false },
    isDown: function () { return false; },
    reset: function () {},
    setCamera: function () {}
  };
  var game = new TankGame.Game(canvas, input);
  game.setMode(mode || "endless");
  game.start();
  game.state = TankGame.Config.states.PLAYING;
  return game;
}

function makeWorld(obstacles) {
  var cells = Array.from({ length: TankGame.Map.rows }, function () {
    return Array.from({ length: TankGame.Map.columns }, function () { return "."; });
  });
  obstacles.forEach(function (obstacle) { cells[obstacle.row][obstacle.column] = obstacle.kind; });
  var worldMap = { cells: cells, obstacles: [], obstacleGrid: [], navigationRevision: 0, isLargeWorld: true };
  TankGame.Map.rebuildObstacles(worldMap);
  return worldMap;
}

// ------------------------------------------------------------------ 爆破契约
var blast = createGame("blast");
assert.strictEqual(blast.mode.label, "爆破契约");
assert.strictEqual(blast.getEffectiveContract(), "blast");
assert.strictEqual(blast.enemies.length, 4, "爆破契约沿用无尽环境循环");
assert.strictEqual(blast.player.maxHealth, 125);
blast.score = 12345;
blast.endlessLevel = 6;
blast.endlessStagesCleared = 5;
blast.completeLevel();
assert.strictEqual(blast.state, TankGame.Config.states.REWARD);
assert.strictEqual(blast.score, 24690, "通过环境最后一关分数翻倍");
assert.strictEqual(blast.parts, 0, "爆破契约不发放每关 +1 / 环境末 +5 的基础零件");
assert.strictEqual(blast.blastExtractionAvailable, true);
assert.strictEqual(blast.canExtractBlastContract(), true);
assert.strictEqual(blast.extractBlastContract(), 246, "撤离结算 分数/100，翻倍后的分数生效");
assert.strictEqual(blast.parts, 246);
assert.strictEqual(blast.state, TankGame.Config.states.VICTORY);
assert.strictEqual(blast.extractBlastContract(), 0, "撤离只能结算一次");

var notYet = createGame("blast");
notYet.score = 9999;
notYet.completeLevel();
assert.strictEqual(notYet.state, TankGame.Config.states.REWARD);
assert.strictEqual(notYet.canExtractBlastContract(), false, "环境第 1 关后不能撤离");
assert.strictEqual(notYet.extractBlastContract(), 0);
assert.strictEqual(notYet.parts, 0);
notYet.rewardOptions = [TankGame.Config.endlessRewards.base[0]];
notYet.chooseEndlessReward(0);
assert.strictEqual(notYet.endlessLevel, 2, "不撤离可继续下一关");
assert.strictEqual(notYet.state, TankGame.Config.states.COUNTDOWN);

var blastDeath = createGame("blast");
blastDeath.parts = 500;
blastDeath.score = 88888;
blastDeath.endlessStagesCleared = 3;
blastDeath.player.alive = false;
blastDeath.updatePlayerLifeCycle(0.016);
assert.strictEqual(blastDeath.state, TankGame.Config.states.DEFEAT);
assert.strictEqual(blastDeath.parts, 500, "中途死亡只丢本局暂存，不扣已有永久零件");
assert.strictEqual(blastDeath.partsTotalReward, 0);
assert.strictEqual(blastDeath.partsReward, 0);

// ------------------------------------------------------------------ 新计分表
var scoreGame = createGame("endless");
scoreGame.enemies = [];
scoreGame.bullets = [];
scoreGame.score = 0;
scoreGame.fieldEnergy = 0;
var scoringEnemies = [];
["normal", "turret", "elite", "boss"].forEach(function (kind) {
  var enemy = TankGame.Entities.createTank(0, 0, "enemy");
  if (kind === "turret") { enemy.isTurret = true; }
  if (kind === "elite") { enemy.isElite = true; }
  if (kind === "boss") { enemy.isBoss = true; }
  scoringEnemies.push(enemy);
  scoreGame.registerEnemyKill(enemy);
});
assert.strictEqual(scoreGame.score, 3 + 4 + 8 + 30);
assert.strictEqual(scoreGame.fieldEnergy, 40, "四种敌方坦克击破各 +10%");
scoreGame.registerEnemyKill(scoringEnemies[0]);
assert.strictEqual(scoreGame.fieldEnergy, 40, "同一个敌人不重复发击杀奖励");
var drone = TankGame.Entities.createTank(0, 0, "enemy");
drone.isDrone = true;
var beforeDroneScore = scoreGame.score;
var beforeDroneEnergy = scoreGame.fieldEnergy;
scoreGame.registerEnemyKill(drone);
assert.strictEqual(scoreGame.score, beforeDroneScore, "无人机不加分");
assert.strictEqual(scoreGame.fieldEnergy, beforeDroneEnergy, "无人机不加能量");
var revived = TankGame.Entities.createTank(0, 0, "enemy");
revived.rewardSuppressed = true;
scoreGame.registerEnemyKill(revived);
assert.strictEqual(scoreGame.score, beforeDroneScore, "被石棺复活的敌人不再给分/能量");
assert.strictEqual(scoreGame.fieldEnergy, beforeDroneEnergy);

// 受击能量：直接攻击 +2%，持续伤害选项不加；护盾吸收不算实际受伤。
scoreGame.fieldEnergy = 0;
scoreGame.player.health = 125;
scoreGame.player.maxHealth = 125;
scoreGame.player.invulnerable = 0;
scoreGame.player.levelShield = false;
scoreGame.player.shieldCharges = 0;
scoreGame.player.shieldTimer = 0;
assert.strictEqual(scoreGame.damagePlayerFromSpecial(10, scoreGame.player.x - 60, scoreGame.player.y, { dot: true }), true);
assert.strictEqual(scoreGame.fieldEnergy, 0, "毒/火等持续伤害不触发受击 +2%");
assert.strictEqual(scoreGame.damagePlayerFromSpecial(10, scoreGame.player.x - 60, scoreGame.player.y), true);
assert.strictEqual(scoreGame.fieldEnergy, 2, "直接攻击 +2%");
scoreGame.player.shieldCharges = 1;
scoreGame.player.shieldTimer = 10;
assert.strictEqual(scoreGame.damagePlayerFromSpecial(10, scoreGame.player.x - 60, scoreGame.player.y), false);
assert.strictEqual(scoreGame.fieldEnergy, 2, "护盾吸收不扣血也不加受击能量");

// ------------------------------------------------------------------ 精英弹射爆裂弹运行时
var bounceGame = createGame("endless");
bounceGame.enemies = [];
bounceGame.bullets = [];
bounceGame.player.x = 2000;
bounceGame.player.y = 2000;
bounceGame.player.health = 100;
bounceGame.player.maxHealth = 100;
bounceGame.player.invulnerable = 0;
bounceGame.player.levelShield = false;
bounceGame.player.shieldCharges = 0;
bounceGame.player.shieldTimer = 0;
bounceGame.worldMap = makeWorld([{ column: 5, row: 2, kind: "#" }]); // x=300..360, y=120..180
var fakeElite = { x: 100, y: 150, baseDamage: 20, bulletDamage: 20 };
bounceGame.bounceBullets = [];
var large = bounceGame.spawnEliteBounce(fakeElite, "large", 100, 150, 0, 20);
assert.ok(large);
bounceGame.updateEliteBounceBullets(0.8);
assert.strictEqual(bounceGame.bounceBullets.some(function (ball) { return ball.tier === "large"; }), false, "大球撞墙消失");
var mediumBalls = bounceGame.bounceBullets.filter(function (ball) { return ball.tier === "medium"; });
assert.strictEqual(mediumBalls.length, 8, "大球撞墙分裂8个中球");
assert.ok(mediumBalls.every(function (ball) { return ball.damage === 30 && ball.radius === 14 && ball.speed === 300; }));

// 中球命中玩家：造成×1.5伤害并分裂8个小球。
bounceGame.worldMap = makeWorld([]);
bounceGame.bounceBullets = [];
bounceGame.player.x = 200; bounceGame.player.y = 150;
bounceGame.player.health = 100; bounceGame.player.invulnerable = 0;
var medium = bounceGame.spawnEliteBounce(fakeElite, "medium", 150, 150, 0, 20);
bounceGame.updateEliteBounceBullets(0.1);
assert.strictEqual(bounceGame.player.health, 70, "中球命中玩家 20×1.5=30 伤害");
assert.strictEqual(bounceGame.bounceBullets.some(function (ball) { return ball === medium; }), false);
assert.strictEqual(bounceGame.bounceBullets.filter(function (ball) { return ball.tier === "small"; }).length, 8, "中球命中后分裂8个小球");

// 小球命中玩家：造成×0.5伤害并消失，不分裂。
bounceGame.bounceBullets = [];
bounceGame.player.x = 200; bounceGame.player.y = 150;
bounceGame.player.health = 100; bounceGame.player.invulnerable = 0;
bounceGame.fieldEnergy = 0;
var small = bounceGame.spawnEliteBounce(fakeElite, "small", 150, 150, 0, 20);
bounceGame.updateEliteBounceBullets(0.1);
assert.strictEqual(bounceGame.player.health, 90, "小球命中玩家 20×0.5=10 伤害");
assert.strictEqual(bounceGame.bounceBullets.length, 0, "小球命中玩家不分裂");
assert.strictEqual(bounceGame.fieldEnergy, 2, "被弹射爆裂弹命中触发直接受击 +2%");

// 小球撞墙：第1次反弹，第2次消失。
bounceGame.worldMap = makeWorld([{ column: 5, row: 2, kind: "#" }]);
bounceGame.player.x = 2000; bounceGame.player.y = 2000;
bounceGame.bounceBullets = [];
var bouncing = bounceGame.spawnEliteBounce(fakeElite, "small", 200, 150, 0, 20);
bounceGame.updateEliteBounceBullets(0.3);
assert.ok(bouncing.alive, "小球第一次撞墙存活");
assert.strictEqual(bouncing.wallBounces, 1);
assert.ok(Math.abs(Math.abs(bouncing.angle) - Math.PI) < 0.000001, "小球第一次撞墙后水平反向");
assert.ok(bouncing.x < 293, "小球没有穿墙");
bouncing.x = 280; bouncing.y = 150; bouncing.angle = 0; // 以相同方向再次撞同一堵墙
bounceGame.updateEliteBounceBullets(0.1);
assert.strictEqual(bouncing.alive, false, "小球第二次撞墙消失");
assert.strictEqual(bounceGame.bounceBullets.length, 0);

// 寿命到期直接消失；大球寿命6s、中球5s、小球4s。
bounceGame.worldMap = makeWorld([]);
bounceGame.bounceBullets = [];
var expiring = bounceGame.spawnEliteBounce(fakeElite, "large", 100, 100, 0, 20);
assert.strictEqual(expiring.life, 6);
bounceGame.updateEliteBounceBullets(6.01);
assert.strictEqual(bounceGame.bounceBullets.length, 0);

console.log("Rework combat integration tests: PASS");
