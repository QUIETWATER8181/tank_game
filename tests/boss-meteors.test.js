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
["config", "collision", "entities", "cinematic", "map", "ai", "effects"].forEach(function (name) {
  require(path.join(root, "js", name + ".js"));
});
TankGame.Audio = {
  play: function () {},
  playBurning: function () { return {}; },
  stopAllBurning: function () {},
  setMusicTrack: function () {},
  startCinematicAudio: function () {},
  stopCinematicAudio: function () {}
};
require(path.join(root, "js", "game.js"));
require(path.join(root, "js", "shop.js"));
require(path.join(root, "js", "result.js"));
require(path.join(root, "js", "boss.js"));
require(path.join(root, "js", "field-skills.js"));

function createGame(mode, level) {
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { down: false, pressed: false, inside: false },
    isDown: function () { return false; },
    reset: function () {},
    setCamera: function () {}
  };
  var game = new TankGame.Game(canvas, input);
  game.setMode(mode);
  game.start();
  if (level) {
    game.endlessLevel = level;
    game.resetWorld(true);
  }
  if (game.state === TankGame.Config.states.CINEMATIC) { game.finishBossCinematic(); }
  game.state = TankGame.Config.states.PLAYING;
  return game;
}

function step(game, seconds, dt) {
  var count = Math.ceil(seconds / dt - 0.000001);
  for (var index = 0; index < count; index += 1) { game.updateBossEnemies(dt); }
}

var game = createGame("endless", 6);
var boss = game.findLevelBoss();
assert.ok(boss, "无尽第 6 关必须有环境 BOSS");
assert.ok(game.worldMap.bossArena);
assert.strictEqual(game.isBossBattleActive(), true);
var config = game.getBossSkillConfig("bombard");
assert.strictEqual(config.cooldown, 16);
assert.strictEqual(config.warning, 1.2);
assert.strictEqual(config.markRadius, 90);
assert.strictEqual(config.barrageWindow, 1.5);
assert.strictEqual(config.shellCount, 3);
assert.strictEqual(config.scatterRadius, 120);
assert.strictEqual(config.explosionRadius, 80);
assert.strictEqual(config.damageMultiplier, 1.25);
assert.strictEqual(config.projectileSpeed, 608);

game.worldMap.obstacles = [];
game.worldMap.obstacleGrid = null;
boss.x = 100; boss.y = 100;
game.player.x = 1300; game.player.y = 1000;
game.player.health = 100; game.player.maxHealth = 100;
game.player.invulnerable = 0; game.player.levelShield = false; game.player.shieldCharges = 0; game.player.shieldTimer = 0;
boss.boss_skills = ["bombard"];
boss.skill_states = { bombard: { state: "ready", timer: 0, phase: "ready" } };
boss.active_skill = null;
boss.skillDecisionTimer = 99;
game.bossMeteors = [];

assert.strictEqual(game.startBossSkill(boss, "bombard"), true);
assert.strictEqual(boss.active_skill, "bombard");
assert.strictEqual(boss.skill_states.bombard.phase, "warning");
assert.strictEqual(boss.skill_states.bombard.timer, 1.2);
assert.strictEqual(boss.skill_states.bombard.centerX, 1300, "锁定轰炸标记的是施放时玩家当前位置");
assert.strictEqual(boss.skill_states.bombard.centerY, 1000);

step(game, 1.15, 0.05);
assert.strictEqual(game.bossMeteors.length, 0, "1.2s 预警期间不会提前落弹");
assert.strictEqual(boss.skill_states.bombard.phase, "warning");
var originalRandom = Math.random;
Math.random = function () { return 0.5; };
step(game, 0.05, 0.05);
assert.strictEqual(boss.skill_states.bombard.phase, "effect");
assert.strictEqual(game.bossMeteors.length, 1);
step(game, 0.5, 0.05);
assert.strictEqual(game.bossMeteors.length, 2);
step(game, 0.5, 0.05);
assert.strictEqual(game.bossMeteors.length, 3, "1.5s 内落下 3 发");
Math.random = originalRandom;
step(game, 0.5, 0.05);
assert.strictEqual(boss.active_skill, null, "轰炸调度完成，进入冷却");
assert.strictEqual(boss.skill_states.bombard.state, "cooldown");
assert.ok(boss.skill_states.bombard.timer >= 15.9 && boss.skill_states.bombard.timer <= 16);

var meteors = game.bossMeteors.slice();
assert.strictEqual(meteors.length, 3);
assert.strictEqual(meteors[0].x, 1300);
assert.strictEqual(meteors[0].y, 1000);
meteors.forEach(function (meteor) {
  assert.strictEqual(meteor.radius, 80, "爆炸半径 80");
  assert.strictEqual(meteor.damage, 44, "无尽第 1 层 BOSS 伤害 35 ×1.25 四舍五入");
  assert.ok(Math.hypot(meteor.x - 1300, meteor.y - 1000) <= 120.000001, "落点在标记中心及周围 ≤120px");
  assert.ok(Math.abs(meteor.flightTime - Math.hypot(meteor.x - boss.x, meteor.y - boss.y) / 608) < 0.000001, "飞行时间 = 距离 / 弹速");
  assert.ok(meteor.timer > 0 && meteor.timer <= meteor.delay + meteor.flightTime + 0.000001);
});
assert.strictEqual(meteors[0].delay, 0);
assert.strictEqual(meteors[1].delay, 0.5);
assert.strictEqual(meteors[2].delay, 1);
var healthBefore = game.player.health;
step(game, 5, 0.05);
assert.strictEqual(game.bossMeteors.length, 0, "落地后全部清理");
assert.ok(game.player.health < healthBefore, "玩家留在爆炸范围会被命中");
assert.ok(Array.isArray(game.bossFirePits) && game.bossFirePits.length === 0, "新锁定轰炸不再生成旧火坑");

game.bossMeteors.push({ x: 1, y: 1, alive: true, sourceEnemy: boss, radius: 80, timer: 1 });
game.deactivateBossThreats(boss);
assert.strictEqual(game.bossMeteors.length, 0, "BOSS 死亡/清理时移除其未落地炮弹");

var normal = createGame("normal");
assert.strictEqual(normal.isBossBattleActive(), false);
assert.strictEqual(normal.findLevelBoss(), null);

console.log("Boss meteor tests: PASS");
