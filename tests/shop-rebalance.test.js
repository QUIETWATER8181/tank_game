"use strict";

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
["config", "collision", "entities", "map", "ai", "effects"].forEach(function (name) {
  require(path.join(root, "js", name + ".js"));
});
TankGame.Audio = {
  play: function () {},
  playBurning: function () { return {}; },
  stopAllBurning: function () {},
  setMusicTrack: function () {}
};
require(path.join(root, "js", "game.js"));
require(path.join(root, "js", "shop.js"));
require(path.join(root, "js", "result.js"));
require(path.join(root, "js", "boss.js"));

var Config = TankGame.Config;
var Rework = TankGame.ReworkConfig;

function clearStorage() {
  Object.keys(storage).forEach(function (key) { delete storage[key]; });
}

function createGame(mode, saved) {
  clearStorage();
  if (saved) { localStorage.setItem("xpz-tank-shop", JSON.stringify(saved)); }
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { x: 900, y: 450, down: false, pressed: false, inside: false },
    isDown: function () { return false; },
    reset: function () {},
    setCamera: function () {}
  };
  var game = new TankGame.Game(canvas, input);
  game.setMode(mode || "normal");
  return game;
}

function near(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) <= 1e-9, (message || "数值不符") + "：" + actual + " vs " + expected);
}

function startWithSkin(skinId, mode) {
  var saved = { skins: { default: true }, equippedSkin: "default" };
  saved.skins[skinId] = true;
  saved.equippedSkin = skinId;
  var game = createGame(mode || "normal", saved);
  game.start();
  return game;
}

function shopItem(category, id) {
  return Config.shop[category].find(function (item) { return item.id === id; }) || null;
}

// ---------------------------------------------------------------- 已明确的商店数值
assert.strictEqual(shopItem("boosts", "healing").price, 100);
assert.strictEqual(shopItem("boosts", "frenzy").price, 400);
assert.strictEqual(shopItem("boosts", "instantKill").price, 250);
assert.strictEqual(shopItem("boosts", "instantKill").maxLevel, 1, "瞬杀只有一级");
assert.strictEqual(shopItem("boosts", "instantKill").chance, 0.05, "瞬杀概率 5%");
assert.strictEqual(shopItem("boosts", "blueShield").price, 2000);
assert.strictEqual(shopItem("boosts", "rapidBullet").price, 300);
assert.strictEqual(shopItem("items", "mudTruck"), null, "泥头车已从商店永久删除");
assert.strictEqual(shopItem("items", "redBullet").price, 800);
assert.strictEqual(shopItem("items", "airSupport").price, 600);
assert.strictEqual(shopItem("skins", "red").price, 2000);
assert.strictEqual(shopItem("skins", "yellow").price, 2000);
assert.strictEqual(shopItem("skins", "blue").price, 2000);
assert.strictEqual(shopItem("skins", "green").price, 2000);
assert.strictEqual(shopItem("skins", "silverTank").price, 5000);
assert.strictEqual(shopItem("skins", "lavaCore").price, 25000);
assert.strictEqual(shopItem("skins", "futureTech").price, 25000);

// ---------------------------------------------------------------- 旧存档：瞬杀收拢为 1 级，泥头车忽略
var oldSaveGame = createGame("endless", {
  boosts: { instantKill: 25 },
  items: { mudTruck: 1, redBullet: 2 },
  skins: { default: true },
  equippedSkin: "default"
});
assert.strictEqual(oldSaveGame.shopData.boosts.instantKill, 1, "旧瞬杀等级收拢为 1 级");
assert.strictEqual(Object.prototype.hasOwnProperty.call(oldSaveGame.shopData.items, "mudTruck"), false, "旧泥头车库存被丢弃");
assert.strictEqual(oldSaveGame.shopData.items.redBullet, 2, "无关道具不受影响");
oldSaveGame.start();
assert.strictEqual(Object.prototype.hasOwnProperty.call(oldSaveGame.runShop, "mudTruck"), false, "开局不再生成泥头车状态");
assert.strictEqual(oldSaveGame.runShop.redBullet, 2);

// ---------------------------------------------------------------- 瞬杀：5% 概率、非 BOSS/精英
function hitEnemyWithInstantKill(roll, mark) {
  var game = createGame("endless");
  game.start();
  game.state = Config.states.PLAYING;
  game.worldMap.obstacles = [];
  game.worldMap.obstacleGrid = [];
  game.runShop.instantKill = 1;
  game.updateBossPhase = null;
  var target = TankGame.Entities.createTank(700, 450, "enemy");
  target.health = 1000;
  target.maxHealth = 1000;
  if (mark) { mark(target); }
  game.enemies = [target];
  var bullet = TankGame.Entities.createBullet(600, 450, 0, "player");
  bullet.speed = 1000;
  bullet.lifetime = 2;
  bullet.damage = 1;
  var originalRandom = Math.random;
  Math.random = function () { return roll; };
  try {
    game.updateBullet(bullet, 0.1);
  } finally {
    Math.random = originalRandom;
  }
  return target.health;
}

assert.strictEqual(hitEnemyWithInstantKill(0.049), 0, "5% 以内的命中应瞬杀普通敌人");
assert.strictEqual(hitEnemyWithInstantKill(0.05), 999, "5% 边界外只造成普通伤害");
assert.strictEqual(hitEnemyWithInstantKill(0, function (target) { target.isElite = true; }), 999, "瞬杀对精英无效");
assert.strictEqual(hitEnemyWithInstantKill(0, function (target) { target.isBoss = true; }), 999, "瞬杀对 BOSS 无效");
assert.strictEqual(hitEnemyWithInstantKill(0, function (target) { target.isBossClone = true; }), 999, "瞬杀对 BOSS 克隆无效");

// ---------------------------------------------------------------- 皮肤固定属性与百分比
assert.deepStrictEqual(Rework.skinBonuses.default, {
  healthFlat: 0, attackFlat: 0, attackSpeedPct: 0, moveSpeedPct: 0, healthPct: 0, damagePct: 0, speedPct: 0
});
assert.strictEqual(Rework.skinBonuses.red.attackFlat, 5);
assert.strictEqual(Rework.skinBonuses.yellow.attackSpeedPct, 3);
assert.strictEqual(Rework.skinBonuses.blue.moveSpeedPct, 3);
assert.strictEqual(Rework.skinBonuses.green.healthFlat, 20);
assert.strictEqual(Rework.skinBonuses.silverTank.moveSpeedPct, -2);
assert.strictEqual(Rework.skinBonuses.lavaCore.healthFlat, 50);
assert.strictEqual(Rework.skinBonuses.futureTech.attackFlat, 10);

var defaultSkinGame = startWithSkin("default");
near(defaultSkinGame.player.maxHealth, 100, "默认皮肤生命");
near(defaultSkinGame.player.bulletDamage, 25, "默认皮肤攻击");
near(defaultSkinGame.player.fireRateMultiplier, 1, "默认皮肤攻速");
near(defaultSkinGame.player.moveSpeedMultiplier, 1, "默认皮肤移速");

var redSkinGame = startWithSkin("red");
near(redSkinGame.player.bulletDamage, 30, "红皮 +5 攻击");
var yellowSkinGame = startWithSkin("yellow");
near(yellowSkinGame.player.fireRateMultiplier, 1 / 1.03, "黄皮 +3% 攻速应缩短冷却");
near(yellowSkinGame.player.bulletDamage, 25, "黄皮不改攻击");
var blueSkinGame = startWithSkin("blue");
near(blueSkinGame.player.moveSpeedMultiplier, 1.03, "蓝皮 +3% 移速");
var greenSkinGame = startWithSkin("green");
near(greenSkinGame.player.maxHealth, 120, "绿皮 +20 生命");
near(greenSkinGame.player.health, 120, "绿皮开局满血");

var silverSkinGame = startWithSkin("silverTank");
near(silverSkinGame.player.maxHealth, 125, "银色战车 +25 生命");
near(silverSkinGame.player.bulletDamage, 30, "银色战车 +5 攻击");
near(silverSkinGame.player.fireRateMultiplier, 1 / 1.02, "银色战车 +2% 攻速");
near(silverSkinGame.player.moveSpeedMultiplier, 0.98, "银色战车 -2% 移速");

var lavaSkinGame = startWithSkin("lavaCore");
near(lavaSkinGame.player.maxHealth, 150, "熔岩核心 +50 生命");
near(lavaSkinGame.player.bulletDamage, 35, "熔岩核心 +10 攻击");
near(lavaSkinGame.player.fireRateMultiplier, 1 / 1.01, "熔岩核心 +1% 攻速");

var futureSkinGame = startWithSkin("futureTech");
near(futureSkinGame.player.maxHealth, 100, "未来科技不改生命");
near(futureSkinGame.player.bulletDamage, 35, "未来科技 +10 攻击");
near(futureSkinGame.player.fireRateMultiplier, 1 / 1.03, "未来科技 +3% 攻速");
near(futureSkinGame.player.moveSpeedMultiplier, 1.05, "未来科技 +5% 移速");
near(Config.playerFireCooldown * futureSkinGame.player.fireRateMultiplier, Config.playerFireCooldown / 1.03, "攻速加成方向正确");

console.log("Shop rebalance tests: PASS");
