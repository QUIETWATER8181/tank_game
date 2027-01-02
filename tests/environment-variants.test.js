"use strict";

// T4 环境精英（2026-12-25）：6 环境 × 2 变体全部可运行；仅在无尽生成。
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
var Config = TankGame.Config;
var Rework = TankGame.ReworkConfig;
var Rules = TankGame.ReworkRules;
var Entities = TankGame.Entities;

function createGame(mode, level, environmentId) {
  Object.keys(storage).forEach(function (key) { delete storage[key]; });
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { x: 900, y: 450, down: false, pressed: false, inside: false },
    isDown: function () { return false; }, reset: function () {}, setCamera: function () {}
  };
  var game = new TankGame.Game(canvas, input);
  if (environmentId) { game.environmentOverride = environmentId; }
  game.setMode(mode || "endless");
  // 2027-01-02：环境顺序按本局种子洗牌；测试固定为默认固定顺序（洗牌由 rework-rules 单测覆盖），
  // 保持无 override 关卡的环境相关断言确定性。
  game.endlessEnvironmentOrder = TankGame.ReworkConfig.endlessEnvironmentOrder.slice();
  if ((mode || "endless") === "endless") { game.endlessLevel = level || 1; }
  game.resetWorld(false);
  game.state = Config.states.PLAYING;
  return game;
}

function openWorld(game) {
  game.worldMap.obstacles = [];
  game.worldMap.obstacleGrid = Array.from({ length: TankGame.Map.rows }, function () { return []; });
  game.worldMap._obstacleGridCount = 0;
  game.enemyBase = null;
  game.worldMap.enemyBase = null;
  game.bullets = [];
  game.enemyHazards = [];
  game.enemySkillFx = [];
  game.player.health = game.player.maxHealth;
  game.player.invulnerable = 0;
  game.player.levelShield = false;
  game.player.shieldCharges = 0;
  game.player.shieldTimer = 0;
  game.player.emShieldCharges = 0;
  game.player.blueShieldActive = false;
  game.player.slowTimer = 0;
  game.player.slowMultiplier = 1;
  game.player.eliteVenomTimer = 0;
  game.player.eliteVenomTickTimer = 0;
}

function makeElite(game, environmentId, index, x, y) {
  var definition = Rules.getEnvironmentVariant(environmentId, "elite", index);
  var enemy = Entities.createTank(x || 1000, y || 1000, "enemy");
  enemy.mode = Object.assign({}, game.getEnemyMode(game.getActiveLevelConfig()));
  enemy.health = 1000; enemy.maxHealth = 1000; enemy.baseHealth = 1000;
  enemy.bulletDamage = 20; enemy.baseDamage = 20;
  enemy.spawnRole = "environmentElite";
  enemy.eliteVariant = "environment";
  enemy.environmentId = environmentId;
  enemy.variantId = definition.id;
  enemy.variantLabel = definition.label;
  enemy.variantStatus = definition.status;
  TankGame.AI.initialize(enemy, 0, enemy.mode);
  game.makeEliteEnemy(enemy);
  game.configureEnvironmentElite(enemy, definition);
  game.enemies = [enemy];
  return enemy;
}

// ---------------------------------------------------------------- 配置：12 个变体全部可运行
var expectedIds = [
  ["futureTech.elite.arc", "futureTech.elite.overload"],
  ["ancientRuins.elite.venom", "ancientRuins.elite.stone"],
  ["darkTunnel.elite.ambush", "darkTunnel.elite.gas"],
  ["forbiddenLab.elite.toxin", "forbiddenLab.elite.acid"],
  ["cloudOcean.elite.storm", "cloudOcean.elite.gale"],
  ["frostOutpost.elite.frost", "frostOutpost.elite.ice"]
];
var envOrder = Object.keys(Rework.environmentVariants);
assert.strictEqual(envOrder.length, 6);
envOrder.forEach(function (environmentId, envIndex) {
  var variants = Rework.environmentVariants[environmentId];
  assert.strictEqual(variants.eliteVariants.length, 2);
  assert.deepStrictEqual(variants.eliteVariants.map(function (v) { return v.id; }), expectedIds[envIndex]);
  variants.eliteVariants.forEach(function (variant) {
    assert.notStrictEqual(variant.status, "placeholder");
    assert.ok(variant.status === "active");
    assert.ok(variant.label && variant.label.indexOf("占位") === -1);
    assert.ok(variant.activeSkill && typeof variant.activeSkill === "object");
    assert.ok(variant.activeSkill.type, "主动技能有可运行类型");
    assert.ok(variant.affix && typeof variant.affix === "object", "词条已填实");
  });
});

// 只在无尽生成：普通 / 挑战 / 勇者 / 爆破不出现环境精英。
["normal", "challenge", "brave", "blast"].forEach(function (mode) {
  var game = createGame(mode, 1, "futureTech");
  assert.strictEqual(game.enemies.some(function (enemy) { return enemy.eliteVariant === "environment" || enemy.variantId; }), false, mode + " 不生成环境精英 / 变体 BOSS");
});
var endlessLevel3 = createGame("endless", 3, "futureTech");
var envElite = endlessLevel3.enemies.find(function (enemy) { return enemy.eliteVariant === "environment"; });
assert.ok(envElite && envElite.variantId === "futureTech.elite.arc", "第 3 关出现本环境第 1 个变体（电弧）");
var endlessLevel4 = createGame("endless", 4, "futureTech");
var envElite2 = endlessLevel4.enemies.find(function (enemy) { return enemy.eliteVariant === "environment"; });
assert.ok(envElite2 && envElite2.variantId === "futureTech.elite.overload", "第 4 关出现本环境第 2 个变体（过载）");

// ---------------------------------------------------------------- 1 电弧精英：射击附带电弧，50% 伤害，4s 冷却
var game = createGame("endless", 1);
openWorld(game);
var arc = makeElite(game, "futureTech", 0, 1000, 1000);
game.player.x = 1200; game.player.y = 1000; game.player.health = 125;
arc.turretAngle = 0;
game.fire(arc);
assert.strictEqual(game.bullets.length, 1);
assert.strictEqual(game.bullets[0].eliteArcSource, arc, "冷却就绪的射击附带一次电弧");
assert.strictEqual(arc.arcCooldown, 4);
var arcHealth = game.player.health;
game.applyEnemyEliteOnHit(arc, 20, game.bullets[0]);
assert.strictEqual(game.player.health, arcHealth - 10, "电弧对另一目标（单人回跳）造成本次最终伤害的 50%");
assert.strictEqual(game.enemySkillFx.length, 1);
assert.strictEqual(game.enemySkillFx[0].type, "arc");
game.bullets = [];
game.fire(arc);
assert.strictEqual(game.bullets[0].eliteArcSource, undefined, "4 秒冷却内不再附带");
game.updateEnvironmentElite(arc, 3.9);
assert.ok(arc.arcCooldown > 0);
game.updateEnvironmentElite(arc, 0.11);
assert.strictEqual(arc.arcCooldown, 0);
game.bullets = [];
game.fire(arc);
assert.strictEqual(game.bullets[0].eliteArcSource, arc, "4 秒后可再次触发");

// ---------------------------------------------------------------- 2 过载精英：<50% 攻速 +50%，受到伤害 +20%
game = createGame("endless", 1); openWorld(game);
var overload = makeElite(game, "futureTech", 1, 1000, 1000);
var baseCooldown = game.getEnemyFireCooldown(overload, overload.mode);
assert.strictEqual(game.getEnemyDamageTaken(overload, 100), 100);
overload.health = overload.maxHealth * 0.5;
game.updateEnvironmentElite(overload, 0.01);
assert.strictEqual(overload.overloadActive, false, "恰好 50% 不触发");
assert.strictEqual(game.getEnemyDamageTaken(overload, 100), 100);
overload.health = overload.maxHealth * 0.49;
game.updateEnvironmentElite(overload, 0.01);
assert.strictEqual(overload.overloadActive, true);
assert.ok(Math.abs(game.getEnemyFireCooldown(overload, overload.mode) - baseCooldown / 1.5) < 0.000001, "攻速 +50% 按冷却 /1.5");
assert.ok(Math.abs(game.getEnemyDamageTaken(overload, 100) - 120) < 0.000001, "受到伤害 +20%");

// ---------------------------------------------------------------- 3 毒祭精英：命中 3s 毒，2 伤害/秒
game = createGame("endless", 1); openWorld(game);
var venom = makeElite(game, "ancientRuins", 0, 1000, 1000);
game.player.x = 1300; game.player.y = 1000; game.player.health = 125;
game.applyEnemyEliteOnHit(venom, 20, {});
assert.strictEqual(game.player.eliteVenomTimer, 3);
game.updateEnvironmentEliteEffects(1);
assert.strictEqual(game.player.health, 123, "1 秒后 -2");
game.updateEnvironmentEliteEffects(1);
assert.strictEqual(game.player.health, 121);
game.updateEnvironmentEliteEffects(1);
assert.strictEqual(game.player.health, 119, "3 秒共 6 伤害");
assert.strictEqual(game.player.eliteVenomTimer, 0);
game.updateEnvironmentEliteEffects(1);
assert.strictEqual(game.player.health, 119, "毒结束后不再扣血");

// ---------------------------------------------------------------- 4 石卫精英：每次受击最多损失 40
game = createGame("endless", 1); openWorld(game);
var stone = makeElite(game, "ancientRuins", 1, 1000, 1000);
assert.strictEqual(game.getEnemyDamageTaken(stone, 100), 40);
assert.strictEqual(game.getEnemyDamageTaken(stone, 20), 20);
var stoneBefore = stone.health;
game.damageEnemy(stone, 100, stone.x, stone.y);
assert.strictEqual(stone.health, stoneBefore - 40, "石甲实际扣血封顶 40");

// ---------------------------------------------------------------- 5 伏击精英：每 6s 隐身 2s，移速 ×1.8 冲锋
game = createGame("endless", 1); openWorld(game);
var ambush = makeElite(game, "darkTunnel", 0, 1000, 1000);
var ambushSpeed = ambush.mode.enemySpeed;
assert.strictEqual(ambush.stealthed, false);
game.updateEnvironmentElite(ambush, 5.9);
assert.strictEqual(ambush.stealthed, false);
game.updateEnvironmentElite(ambush, 0.11);
assert.strictEqual(ambush.stealthed, true, "6 秒进入隐身");
assert.strictEqual(ambush.stealthRemaining, 2);
assert.ok(Math.abs(ambush.mode.enemySpeed - ambushSpeed * 1.8) < 0.000001, "冲锋移速 ×1.8");
assert.strictEqual(ambush.aiState, TankGame.AI.states.CHASE, "隐身期间切换为冲锋追击");
game.updateEnvironmentElite(ambush, 1);
assert.strictEqual(ambush.stealthed, true);
game.updateEnvironmentElite(ambush, 1.01);
assert.strictEqual(ambush.stealthed, false, "2 秒后显形");
assert.ok(Math.abs(ambush.mode.enemySpeed - ambushSpeed) < 0.000001, "显形恢复移速");

// ---------------------------------------------------------------- 6 瓦斯精英：死亡留下 4s 毒气云，2 伤害/0.5s
game = createGame("endless", 1); openWorld(game);
var gas = makeElite(game, "darkTunnel", 1, 1000, 1000);
game.player.x = 1000; game.player.y = 1000; game.player.health = 125;
game.damageEnemy(gas, 99999, gas.x, gas.y);
assert.strictEqual(gas.alive, false);
assert.strictEqual(game.enemyHazards.length, 1);
var gasCloud = game.enemyHazards[0];
assert.strictEqual(gasCloud.type, "gasCloud");
assert.strictEqual(gasCloud.radius, 90);
assert.strictEqual(gasCloud.duration, 4);
assert.strictEqual(gasCloud.damage, 2);
assert.strictEqual(gasCloud.tickInterval, 0.5);
game.updateEnemyHazards(0.5);
assert.strictEqual(game.player.health, 123, "毒气第一跳");
game.updateEnemyHazards(3.5);
assert.strictEqual(game.player.health, 109, "4 秒共 8 跳 ×2 = 16");
assert.strictEqual(game.enemyHazards.length, 0, "毒气云到时消散");

// ---------------------------------------------------------------- 7 剧毒精英：移动留下 2s 毒迹
game = createGame("endless", 1); openWorld(game);
var toxin = makeElite(game, "forbiddenLab", 0, 1000, 1000);
game.player.x = 1000; game.player.y = 1000; game.player.health = 125;
game.updateEnvironmentElite(toxin, 0.1);
assert.strictEqual(game.enemyHazards.length, 0, "静止不留毒迹");
toxin.x += 30;
game.updateEnvironmentElite(toxin, 0.02);
assert.strictEqual(game.enemyHazards.length, 1);
var trail = game.enemyHazards[0];
assert.strictEqual(trail.type, "poisonTrail");
assert.strictEqual(trail.radius, 45);
assert.strictEqual(trail.duration, 2);
game.updateEnemyHazards(0.5);
assert.strictEqual(game.player.health, 123);
game.updateEnemyHazards(2.1);
assert.strictEqual(game.player.health, 117, "2 秒共 4 跳 ×2 = 8");
assert.strictEqual(game.enemyHazards.length, 0);

// ---------------------------------------------------------------- 8 酸蚀精英：命中减速 30% 2s
game = createGame("endless", 1); openWorld(game);
var acid = makeElite(game, "forbiddenLab", 1, 1000, 1000);
game.player.x = 1100; game.player.y = 1000;
game.applyEnemyEliteOnHit(acid, 20, {});
assert.ok(Math.abs(game.player.slowMultiplier - 0.7) < 0.000001);
assert.ok(Math.abs(game.player.slowTimer - 2) < 0.000001);
game.updatePlayerStatusEffects(2.1);
assert.strictEqual(game.player.slowTimer, 0);
assert.strictEqual(game.player.slowMultiplier, 1);

// ---------------------------------------------------------------- 9 雷暴精英：每 5s 玩家位置预警 1s，半径 80 / 15 伤害
game = createGame("endless", 1); openWorld(game);
var storm = makeElite(game, "cloudOcean", 0, 1000, 1000);
game.player.x = 1300; game.player.y = 1000; game.player.health = 125;
storm.stormCooldown = 0;
game.updateEnvironmentElite(storm, 0.01);
assert.strictEqual(storm.stormCooldown, 5);
assert.strictEqual(game.enemyHazards.length, 1);
var strike = game.enemyHazards[0];
assert.strictEqual(strike.type, "lightningStrike");
assert.deepStrictEqual([strike.x, strike.y, strike.radius, strike.damage, strike.delay], [1300, 1000, 80, 15, 1]);
game.updateEnemyHazards(0.5);
assert.strictEqual(game.player.health, 125, "预警期间不受伤");
game.updateEnemyHazards(0.51);
assert.strictEqual(game.player.health, 110, "落雷命中 15 伤害");
assert.strictEqual(game.enemyHazards.length, 0);
game.player.x = 1500;
storm.stormCooldown = 0;
game.updateEnvironmentElite(storm, 0.01);
game.player.x = 1600;
game.updateEnemyHazards(1.01);
assert.strictEqual(game.player.health, 110, "离开半径 80 不受伤");

// ---------------------------------------------------------------- 10 疾风精英：移速 ×1.3，命中击退 60px
game = createGame("endless", 1); openWorld(game);
var gale = makeElite(game, "cloudOcean", 1, 1000, 1000);
var galeBaseSpeed = gale.baseMoveSpeed;
assert.ok(Math.abs(gale.mode.enemySpeed - galeBaseSpeed * 1.3) < 0.000001, "移速 ×1.3");
gale.x = 1000; gale.y = 1000;
game.player.x = 1050; game.player.y = 1000;
game.applyEnemyEliteOnHit(gale, 20, {});
assert.ok(Math.abs(game.player.x - 1110) < 0.000001, "命中沿击退方向推 60px");
assert.strictEqual(game.player.y, 1000);

// ---------------------------------------------------------------- 11 霜甲精英：受到伤害 -30%
game = createGame("endless", 1); openWorld(game);
var frost = makeElite(game, "frostOutpost", 0, 1000, 1000);
assert.ok(Math.abs(game.getEnemyDamageTaken(frost, 100) - 70) < 0.000001);
var frostBefore = frost.health;
game.damageEnemy(frost, 100, frost.x, frost.y);
assert.ok(Math.abs(frost.health - (frostBefore - 70)) < 0.000001, "霜甲实际减伤 30%");

// ---------------------------------------------------------------- 12 冰锥精英：每 3s 扇形 3 枚，8 伤害 + 减速 20% 1.5s
game = createGame("endless", 1); openWorld(game);
var ice = makeElite(game, "frostOutpost", 1, 1000, 1000);
game.player.x = 1300; game.player.y = 1000;
ice.iceVolleyTimer = 0;
game.updateEnvironmentElite(ice, 0.01);
var shards = game.bullets.filter(function (bullet) { return bullet.iceShard; });
assert.strictEqual(shards.length, 3);
assert.ok(shards.every(function (bullet) { return bullet.damage === 8 && bullet.speed === 480 && bullet.sourceEnemy === ice; }));
assert.ok(shards[0].angle < shards[1].angle && shards[1].angle < shards[2].angle, "三枚扇形展开");
assert.ok(Math.abs((shards[2].angle - shards[0].angle) - 56 * Math.PI / 180) < 0.000001);
assert.strictEqual(ice.iceVolleyTimer, 3);
game.applyEnemyEliteOnHit(ice, 8, shards[0]);
assert.ok(Math.abs(game.player.slowMultiplier - 0.8) < 0.000001);
assert.ok(Math.abs(game.player.slowTimer - 1.5) < 0.000001);

console.log("Environment elite variant tests: PASS");
