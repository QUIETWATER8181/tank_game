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
  if (game.state === TankGame.Config.states.CINEMATIC) { game.finishBossCinematic(); }
  game.state = TankGame.Config.states.PLAYING;
  game.worldMap.obstacles = [];
  game.worldMap.obstacleGrid = null;
  return game;
}

function near(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) <= (tolerance || 0.000001), (message || "数值不符") + "：" + actual + " vs " + expected);
}

// 新 BOSS 技能池固定为 5 个，旧的 gatling/leap/clone/mortar 技能已移除。
var pool = createGame("endless").getBossSkillPool();
assert.deepStrictEqual(pool.slice().sort(), ["bombard", "charge", "emergencyShield", "laser", "volley"]);
assert.strictEqual(pool.indexOf("mortar"), -1);
assert.strictEqual(pool.indexOf("leap"), -1);

// 固定炮台迫击炮：0.7s 预备 + 距离/608 飞行；预警圈保留到落地。
var turretGame = createGame("normal");
var turret = TankGame.Entities.createTurret(100, 100, "enemy", 0.9);
turret.mode = TankGame.Config.modes.normal;
turret.bulletDamage = 20;
turret.turretAngle = 0;
turret.health = 200; turret.maxHealth = 200;
turretGame.enemies = [turret];
turretGame.player.x = 700; turretGame.player.y = 100;
turretGame.player.health = 100; turretGame.player.maxHealth = 100;
turretGame.player.invulnerable = 0;
turretGame.fire(turret);
assert.strictEqual(turretGame.bullets.length, 0);
assert.strictEqual(turretGame.mortarWarnings.length, 1);
var turretWarning = turretGame.mortarWarnings[0];
assert.strictEqual(turretWarning.radius, 50);
assert.strictEqual(turretWarning.timer, 0.7);
turretGame.updateMortarWarnings(0.69);
assert.strictEqual(turretGame.bullets.length, 0);
turretGame.updateMortarWarnings(0.02);
assert.strictEqual(turretGame.bullets.length, 1);
assert.strictEqual(turretGame.mortarWarnings.length, 1);
var turretMortar = turretGame.bullets[0];
var turretDistance = Math.hypot(turretWarning.x - turretMortar.startX, turretWarning.y - turretMortar.startY);
near(turretMortar.flightDuration, turretDistance / 608, 0.000001, "炮台迫击炮飞行时间按距离/608");
assert.strictEqual(turretMortar.damage, 25);
assert.strictEqual(turretMortar.explosionRadius, 120);
turretGame.updateBullet(turretMortar, turretMortar.flightDuration);
assert.strictEqual(turretMortar.bossBombDetonated, true);
assert.strictEqual(turretGame.player.health, 75, "玩家留在落点受到 25 伤害");
turretGame.updateMortarWarnings(turretMortar.flightDuration + 0.01);
assert.strictEqual(turretGame.mortarWarnings.length, 0);

// 通用精英取消旧的等级>30随机武器；改成首次低于60%后2s空挡，再 50/50 选炸弹/迫击炮。
var game = createGame("endless");
game.endlessLevel = 31;
var elite = TankGame.Entities.createTank(500, 450, "enemy");
elite.baseHealth = 175; elite.health = 175; elite.baseDamage = 45; elite.bulletDamage = 45;
game.makeEliteEnemy(elite);
assert.strictEqual(elite.eliteSkill, undefined, "旧 eliteSkill 随机武器已取消");
assert.strictEqual(elite.eliteWeapon, null);
assert.strictEqual(elite.health, 437.5);
game.enemies = [elite];
elite.health = elite.maxHealth * 0.59;
elite.burstTimer = 4;
elite.bounceTimer = 10;
game.updateEliteEnemies(0.01);
assert.ok(Math.abs(elite.eliteSwitchDelay - 1.99) < 0.000001);
assert.strictEqual(elite.eliteWeapon, null);
assert.strictEqual(elite.specialMovementLocked, true);
var originalRandom = Math.random;
Math.random = function () { return 0.9; };
game.updateEliteEnemies(2.01);
Math.random = originalRandom;
assert.strictEqual(elite.eliteWeapon, "mortar", "随机数 >=0.5 选择迫击炮");
assert.strictEqual(elite.burstTimer, 4, "空挡期间环形齐射计时暂停");
assert.strictEqual(elite.bounceTimer, 10, "空挡期间弹射爆裂弹计时暂停");

elite.x = 500; elite.y = 450;
game.player.x = 800; game.player.y = 450;
game.player.health = 125; game.player.maxHealth = 125;
game.player.invulnerable = 0; game.player.levelShield = false; game.player.shieldCharges = 0; game.player.shieldTimer = 0;
game.bullets = [];
game.mortarWarnings = [];
game.fire(elite);
assert.strictEqual(game.bullets.length, 0, "精英迫击炮先进入预警");
assert.strictEqual(game.mortarWarnings.length, 1);
var warning = game.mortarWarnings[0];
assert.strictEqual(warning.eliteMortar, true);
assert.strictEqual(warning.radius, 90);
assert.strictEqual(warning.explosionRadius, 100);
assert.strictEqual(warning.damage, Math.round(45 * 1.25));
assert.strictEqual(warning.flightSpeed, 440);
assert.strictEqual(warning.timer, 0.7);
game.updateMortarWarnings(0.7);
assert.strictEqual(game.bullets.length, 1);
var eliteMortar = game.bullets[0];
assert.strictEqual(eliteMortar.sourceEnemy, elite);
assert.strictEqual(eliteMortar.damage, 56);
assert.strictEqual(eliteMortar.explosionRadius, 100);
near(eliteMortar.flightDuration, Math.hypot(warning.x - eliteMortar.startX, warning.y - eliteMortar.startY) / 440, 0.000001,
  "精英迫击炮飞行时间 = 距离 / 440");
game.updateBullet(eliteMortar, eliteMortar.flightDuration);
assert.strictEqual(game.player.health, 69, "精英迫击炮爆炸伤害为精英伤害×1.25");

// 普通精英首次切换的另一半分支是炸弹（440速、半径90、伤害×1.25）。
var bombElite = TankGame.Entities.createTank(500, 450, "enemy");
bombElite.baseHealth = 175; bombElite.health = 175; bombElite.baseDamage = 45; bombElite.bulletDamage = 45;
game.makeEliteEnemy(bombElite);
bombElite.health = bombElite.maxHealth * 0.59;
game.enemies = [bombElite];
game.updateEliteEnemies(0.01);
Math.random = function () { return 0.1; };
game.updateEliteEnemies(2.01);
Math.random = originalRandom;
assert.strictEqual(bombElite.eliteWeapon, "bomb");
game.bullets = [];
bombElite.turretAngle = 0;
game.fire(bombElite);
assert.strictEqual(game.bullets.length, 1);
assert.strictEqual(game.bullets[0].speed, 440);
assert.strictEqual(game.bullets[0].explosionRadius, 90);
assert.strictEqual(game.bullets[0].damage, 56);

console.log("Mortar and elite weapon tests: PASS");
