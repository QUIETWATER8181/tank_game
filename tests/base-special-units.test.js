"use strict";

// T4 新兵种（2026-12-25）：自爆无人车 / 工程维修车 / 固定炮台 / 无人机。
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
  play: function () {}, playBurning: function () { return {}; }, stopAllBurning: function () {},
  stopCinematicAudio: function () {}, setMusicTrack: function () {}
};
require(path.join(root, "js", "game.js"));
require(path.join(root, "js", "shop.js"));
require(path.join(root, "js", "result.js"));
require(path.join(root, "js", "boss.js"));
require(path.join(root, "js", "field-skills.js"));
require(path.join(root, "js", "rework-traps.js"));
// 2026-12-28 夜班：六环境无尽已全部走新城堡；本文件保留旧单点基地的兵种节奏回归，
// 通过测试专用开关强制旧基地路径，不改变运行期配置。
TankGame.SiegeCitadel.isEnabled = function () { return false; };
var Config = TankGame.Config;
var Rework = TankGame.ReworkConfig;

function createGame(mode, level) {
  Object.keys(storage).forEach(function (key) { delete storage[key]; });
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { x: 900, y: 450, down: false, pressed: false, inside: false },
    isDown: function () { return false; }, reset: function () {}, setCamera: function () {}
  };
  var game = new TankGame.Game(canvas, input);
  game.setMode(mode || "endless");
  if ((mode || "endless") === "endless") {
    game.endlessLevel = level || 1;
    // 本文件回归旧单点基地的兵种节奏；未来科技新城堡的兵种由 siege-citadel.test.js 覆盖。
    game.environmentOverride = "ancientRuins";
  }
  game.resetWorld(false);
  game.state = Config.states.PLAYING;
  game.player.invulnerable = 0;
  game.player.levelShield = false;
  game.player.shieldCharges = 0;
  game.player.shieldTimer = 0;
  game.player.emShieldCharges = 0;
  game.player.blueShieldActive = false;
  game.player.health = game.player.maxHealth;
  return game;
}

function specials(game, unitType) {
  return game.enemies.filter(function (enemy) { return enemy.alive && enemy.unitType === unitType; });
}

// ---------------------------------------------------------------- 出现关卡 / 数量上限
var levelTwo = createGame("endless", 2);
levelTwo.updateEnemyBase(25);
assert.strictEqual(specials(levelTwo, "suicideCar").length, 0, "第 1–2 关不生成自爆无人车");
assert.strictEqual(specials(levelTwo, "engineer").length, 0, "第 1–2 关不生成工程维修车");

var levelThree = createGame("endless", 3);
levelThree.updateEnemyBase(9.9);
assert.strictEqual(specials(levelThree, "suicideCar").length, 0, "第 3 关未到 10 秒不生成自爆车");
levelThree.updateEnemyBase(0.11);
var car = specials(levelThree, "suicideCar")[0];
assert.ok(car, "第 3 关起基地生成自爆无人车");
assert.strictEqual(specials(levelThree, "suicideCar").length, 1);
assert.strictEqual(car.isSuicideCar, true);
assert.strictEqual(car.health, 60);
assert.strictEqual(car.maxHealth, 60);
assert.strictEqual(car.mode.enemySpeed, 260);
assert.strictEqual(car.bulletDamage, 0, "自爆车无炮");
assert.strictEqual(car.baseNormal, false, "特殊兵种不占基地普通敌坦上限");
assert.strictEqual(specials(levelThree, "engineer").length, 0, "第 3 关不生成工程车");
levelThree.updateEnemyBase(10);
assert.strictEqual(specials(levelThree, "suicideCar").length, 1, "自爆车最多同时 1 辆");
levelThree.updateEnemyBase(10);
assert.strictEqual(specials(levelThree, "suicideCar").length, 1, "存活期间不重复生成");

var levelFive = createGame("endless", 5);
levelFive.updateEnemyBase(25);
assert.strictEqual(specials(levelFive, "engineer").length, 0, "第 5 关不生成工程维修车");

var levelSix = createGame("endless", 6);
levelSix.updateEnemyBase(14.9);
assert.strictEqual(specials(levelSix, "engineer").length, 0, "第 6 关未到 15 秒不生成工程车");
levelSix.updateEnemyBase(0.11);
var engineer = specials(levelSix, "engineer")[0];
assert.ok(engineer, "第 6 关起基地生成工程维修车");
assert.strictEqual(specials(levelSix, "engineer").length, 1);
assert.strictEqual(engineer.isEngineer, true);
assert.strictEqual(engineer.health, 180);
assert.strictEqual(engineer.maxHealth, 180);
assert.strictEqual(engineer.mode.enemySpeed, 120);
assert.strictEqual(engineer.bulletDamage, 0, "工程车无炮不攻击");
assert.strictEqual(engineer.priorityTarget, true, "工程车标记为优先击杀目标");
assert.strictEqual(engineer.baseNormal, false, "工程车不占普通上限");
levelSix.updateEnemyBase(15);
assert.strictEqual(specials(levelSix, "engineer").length, 1, "工程车最多同时 1 辆");

// 普通兵种上限与特殊兵种独立：基地普通敌坦仍只有 2，特殊车另算。
assert.strictEqual(levelSix.getBaseOwnedNormalCount(), 2);
assert.strictEqual(specials(levelSix, "suicideCar").length, 1);
assert.strictEqual(specials(levelSix, "engineer").length, 1);
assert.strictEqual(levelSix.enemies.some(function (enemy) { return enemy.spawnRole === "baseTurret"; }), true, "固定炮台仍独立存在");

// ---------------------------------------------------------------- 自爆车：接触爆炸 / 被打爆也爆炸，半径 80 / 20 伤害
var contactGame = createGame("endless", 3);
contactGame.updateEnemyBase(10.01);
var contactCar = specials(contactGame, "suicideCar")[0];
contactGame.player.x = contactCar.x;
contactGame.player.y = contactCar.y;
contactGame.player.health = contactGame.player.maxHealth;
contactGame.updateSpecialBaseUnits(0.016);
assert.strictEqual(contactCar.exploded, true);
assert.strictEqual(contactCar.alive, false, "接触玩家即爆炸");
assert.strictEqual(contactGame.player.health, contactGame.player.maxHealth - 20, "接触爆炸造成 20 伤害");

var rangeGame = createGame("endless", 3);
rangeGame.updateEnemyBase(10.01);
var rangeCar = specials(rangeGame, "suicideCar")[0];
rangeGame.player.x = rangeCar.x + 80;
rangeGame.player.y = rangeCar.y;
rangeGame.player.health = rangeGame.player.maxHealth;
rangeGame.explodeSuicideCar(rangeCar);
assert.strictEqual(rangeGame.player.health, rangeGame.player.maxHealth - 20, "半径 80 边缘仍受 20 伤害");
var outsideGame = createGame("endless", 3);
outsideGame.updateEnemyBase(10.01);
var outsideCar = specials(outsideGame, "suicideCar")[0];
outsideGame.player.x = outsideCar.x + 80.01;
outsideGame.player.y = outsideCar.y;
outsideGame.player.health = outsideGame.player.maxHealth;
outsideGame.explodeSuicideCar(outsideCar);
assert.strictEqual(outsideGame.player.health, outsideGame.player.maxHealth, "半径 80 外不受伤");

var shotCarGame = createGame("endless", 3);
shotCarGame.updateEnemyBase(10.01);
var shotCar = specials(shotCarGame, "suicideCar")[0];
shotCarGame.player.x = shotCar.x + 50;
shotCarGame.player.y = shotCar.y;
shotCarGame.player.health = shotCarGame.player.maxHealth;
shotCarGame.damageEnemy(shotCar, 999, shotCar.x, shotCar.y);
assert.strictEqual(shotCar.alive, false);
assert.strictEqual(shotCar.exploded, true, "自爆车被击毁时同样爆炸");
assert.strictEqual(shotCarGame.player.health, shotCarGame.player.maxHealth - 20, "被打爆的爆炸也造成 20 伤害");

// 自爆车被毁后下一周期可补充，但不超过 1 辆。
var respawnGame = createGame("endless", 3);
respawnGame.updateEnemyBase(10.01);
var firstCar = specials(respawnGame, "suicideCar")[0];
respawnGame.player.x = firstCar.x + 500;
respawnGame.player.y = firstCar.y;
respawnGame.damageEnemy(firstCar, 999, firstCar.x, firstCar.y);
respawnGame.updateEnemyBase(10);
assert.strictEqual(specials(respawnGame, "suicideCar").length, 1, "被毁后下一周期补充");
assert.notStrictEqual(specials(respawnGame, "suicideCar")[0], firstCar);

// 自爆车 / 工程车跳过普通 AI 的巡逻开火。
var aiGame = createGame("endless", 6);
aiGame.updateEnemyBase(15);
var aiCar = specials(aiGame, "suicideCar")[0];
var aiEngineer = specials(aiGame, "engineer")[0];
aiGame.bullets = [];
TankGame.AI.updateEnemy(aiGame, aiCar, 0.1);
TankGame.AI.updateEnemy(aiGame, aiEngineer, 0.1);
assert.strictEqual(aiGame.bullets.length, 0, "两种新兵种都不发射子弹");

// ---------------------------------------------------------------- 工程车：不攻击、每 180px 修基地 20HP/s、友军 5HP/s
var repairGame = createGame("endless", 6);
repairGame.updateEnemyBase(15);
var repairEngineer = specials(repairGame, "engineer")[0];
var repairBase = repairGame.enemyBase;
// 本用例只验证 180px 维修半径；旧基地测试开关下地图仍是新城堡清障后的布局，先把工程车放到基地旁。
repairEngineer.x = repairBase.x + 100;
repairEngineer.y = repairBase.y;
var repairAlly = repairGame.enemies.find(function (enemy) { return enemy.spawnRole === "baseGuard"; });
var farAlly = repairGame.enemies.find(function (enemy) { return enemy.spawnRole === "baseTurret"; });
repairAlly.x = repairEngineer.x + 100; repairAlly.y = repairEngineer.y; repairAlly.health = 50; repairAlly.maxHealth = 100;
farAlly.x = repairEngineer.x + 300; farAlly.y = repairEngineer.y; farAlly.health = 50; farAlly.maxHealth = 100;
repairBase.health = repairBase.maxHealth - 100;
repairGame.player.x = repairEngineer.x + 900; repairGame.player.y = repairEngineer.y;
repairGame.bullets = [];
repairGame.updateSpecialBaseUnits(1);
assert.ok(Math.abs(repairBase.health - (repairBase.maxHealth - 80)) < 0.000001, "180px 内基地每秒修 20 HP");
assert.ok(Math.abs(repairAlly.health - 55) < 0.000001, "180px 内友军每秒修 5 HP");
assert.strictEqual(farAlly.health, 50, "180px 外友军不修");
assert.strictEqual(repairGame.bullets.length, 0, "维修车不攻击");
assert.strictEqual(repairEngineer.fireCooldown, 9999, "维修车没有开火节奏");
assert.ok(repairEngineer.repairTargets.indexOf(repairAlly) !== -1, "记录本次修复的友军");

// 友军满血后不会溢出；基地被毁后不能复活。
repairBase.health = repairBase.maxHealth;
repairAlly.health = repairAlly.maxHealth;
repairGame.updateSpecialBaseUnits(1);
assert.strictEqual(repairBase.health, repairBase.maxHealth);
assert.strictEqual(repairAlly.health, repairAlly.maxHealth);
repairBase.health = 1;
repairBase.alive = false;
repairBase.destroyed = true;
repairGame.updateSpecialBaseUnits(1);
assert.strictEqual(repairBase.health, 1, "被毁基地不能被工程车修活");
assert.strictEqual(repairBase.alive, false);

// 工程车被毁后下一周期补充。
repairEngineer.health = 1;
repairGame.player.x = repairEngineer.x + 500;
repairGame.player.y = repairEngineer.y;
repairGame.damageEnemy(repairEngineer, 999, repairEngineer.x, repairEngineer.y);
repairGame.enemyBase.alive = true;
repairGame.enemyBase.destroyed = false;
repairGame.updateEnemyBase(15);
assert.strictEqual(specials(repairGame, "engineer").length, 1, "工程车被毁后下一周期补充");

// ---------------------------------------------------------------- 固定炮台 / 无人机：沿用既有数值
var turretGame = createGame("endless", 3);
var baseTurrets = turretGame.enemies.filter(function (enemy) { return enemy.spawnRole === "baseTurret"; });
assert.strictEqual(baseTurrets.length, 1, "每个基地旁 1 座固定炮台");
assert.strictEqual(baseTurrets[0].health, Rework.fixedTurret.health);
assert.strictEqual(baseTurrets[0].projectileSpeed, Config.bulletSpeed * Rework.fixedTurret.projectileSpeedMultiplier);
assert.strictEqual(baseTurrets[0].attackRangeMultiplier, Rework.fixedTurret.attackRangeMultiplier);
assert.strictEqual(Rework.fixedTurret.autoSpawn, "explicit");

var drone = Rework.traps.droneStation;
assert.strictEqual(drone.health, 120);
assert.strictEqual(drone.droneHealth, 1, "无人机保留 1 HP");
assert.strictEqual(drone.droneBulletDamage, 5, "无人机保留 5 伤害");
assert.strictEqual(drone.droneBulletSpeed, 400, "无人机保留 400 弹速");
assert.strictEqual(drone.droneRange, 420, "无人机保留 420 射程");
assert.strictEqual(drone.maxDrones, 3);
assert.strictEqual(drone.droneFireInterval, 2);

console.log("Base special unit tests: PASS");
