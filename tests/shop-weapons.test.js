"use strict";

// 商店武器收尾（2026-12-25）：炸弹 / 迫击炮下架，红弹保留并与军械模式并存。
var assert = require("assert");
var path = require("path");
var storage = Object.create(null);

global.window = global;
global.Image = function () {};
global.localStorage = {
  getItem: function (key) { return storage[key] || null; },
  setItem: function (key, value) { storage[key] = String(value); }
};

var root = path.resolve(__dirname, "..");
["config", "rework-config", "collision", "entities", "map", "ai", "effects"].forEach(function (name) {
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

function createGame(mode) {
  storage.length = 0;
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { x: 900, y: 450, down: false, pressed: false, inside: false },
    isDown: function () { return false; },
    reset: function () {},
    setCamera: function () {}
  };
  var game = new TankGame.Game(canvas, input);
  game.setMode(mode || "endless");
  return game;
}

var originalRandom = Math.random;
var shopGame = createGame("endless");
assert.strictEqual(shopGame.getShopItem("items", "bomb"), null, "炸弹已从商店移除");
assert.strictEqual(shopGame.getShopItem("items", "mortar"), null, "迫击炮已从商店移除");
shopGame.parts = 5000;
shopGame.shopData.weaponUnlocks.bomb = true;
assert.strictEqual(shopGame.purchaseShopItem("items", "redBullet").ok, true, "红弹仍可购买，且不与已解锁炸弹互斥");
assert.strictEqual(shopGame.purchaseShopItem("items", "redBullet").reason, "max", "红弹仍为单次消耗品");
assert.strictEqual(shopGame.purchaseShopItem("items", "bomb").ok, false, "商店不再出售炸弹");

var rapidGame = createGame("normal");
rapidGame.parts = 4000;
assert.strictEqual(rapidGame.purchaseShopItem("boosts", "rapidBullet").ok, true);
rapidGame.start();
assert.strictEqual(rapidGame.runShop.rapidBullet, 1);
assert.strictEqual(rapidGame.shopData.boosts.rapidBullet, 0);
rapidGame.state = Config.states.PLAYING;
rapidGame.player.turretAngle = 0;
rapidGame.fire(rapidGame.player);
assert.strictEqual(rapidGame.bullets[0].speed, Config.bulletSpeed * 2);

var redGame = createGame("endless");
redGame.shopData.weaponMode = "bomb";
redGame.start();
redGame.state = Config.states.PLAYING;
redGame.runShop.redBullet = 1;
redGame.player.turretAngle = 0;
redGame.fire(redGame.player);
assert.strictEqual(redGame.bullets.length, 1);
assert.strictEqual(redGame.bullets[0].playerBomb, true, "红弹不覆盖炸弹模式");
assert.strictEqual(redGame.bullets[0].redBullet, true);
assert.strictEqual(redGame.bullets[0].damage, redGame.player.bulletDamage * 2, "红弹使炸弹子弹攻击翻倍");
assert.strictEqual(redGame.bullets[0].speed, Config.bulletSpeed * 0.68);

var mortarGame = createGame("endless");
mortarGame.shopData.weaponMode = "mortar";
mortarGame.start();
mortarGame.state = Config.states.PLAYING;
mortarGame.runShop.rapidBullet = 1;
mortarGame.runShop.redBullet = 1;
mortarGame.player.turretAngle = 0;
Math.random = function () { return 0; };
mortarGame.fire(mortarGame.player);
Math.random = originalRandom;
assert.strictEqual(mortarGame.bullets.length, 1);
assert.strictEqual(mortarGame.bullets[0].playerMortar, true);
assert.strictEqual(mortarGame.bullets[0].redBullet, true, "红弹与迫击炮可同时生效");
assert.strictEqual(mortarGame.bullets[0].damage, mortarGame.player.bulletDamage * 2);
assert.strictEqual(mortarGame.bullets[0].speed, Config.bulletSpeed * 2, "急速炮弹使迫击炮飞行速度翻倍");
assert.strictEqual(mortarGame.bullets[0].flightDuration, 0.36);

mortarGame.endlessPermanent = { explosive: 1 };
mortarGame.bullets = [];
mortarGame.spawnFragments(100, 100, 10);
mortarGame.spawnMortarFragments(100, 100, 10);
mortarGame.spawnBombFragments(100, 100, 10);
assert.ok(mortarGame.bullets.every(function (bullet) {
  return bullet.speed === Config.bulletSpeed * 2 ||
    bullet.speed === Config.bulletSpeed * 0.72 * 2 ||
    bullet.speed === Config.bulletSpeed * 0.68 * 2;
}), "急速炮弹应使所有碎片子弹速度翻倍");

var splitGame = createGame("endless");
splitGame.shopData.weaponMode = "standard";
splitGame.start();
splitGame.state = Config.states.PLAYING;
splitGame.runShop.redBullet = 1;
splitGame.endlessPermanent = { splitBullet: 1 };
splitGame.player.turretAngle = 0;
splitGame.fire(splitGame.player);
assert.strictEqual(splitGame.bullets.length, 2, "标准弹保留分裂弹");
assert.ok(splitGame.bullets.every(function (bullet) { return bullet.redBullet && !bullet.playerBomb && !bullet.playerMortar; }));
assert.ok(splitGame.bullets.every(function (bullet) { return bullet.damage === splitGame.player.bulletDamage * 0.7 * 2; }));

var normalGame = createGame("normal");
normalGame.shopData.weaponMode = "bomb";
normalGame.start();
normalGame.state = Config.states.PLAYING;
normalGame.player.turretAngle = 0;
normalGame.fire(normalGame.player);
assert.strictEqual(normalGame.bullets[0].playerBomb, undefined, "普通模式忽略军械模式，保持标准弹");

var blastGame = createGame("blast");
blastGame.shopData.weaponMode = "mortar";
blastGame.start();
blastGame.state = Config.states.PLAYING;
blastGame.player.turretAngle = 0;
blastGame.fire(blastGame.player);
assert.strictEqual(blastGame.bullets[0].playerMortar, undefined, "爆破契约保持旧规则");

var braveGame = createGame("brave");
braveGame.shopData.weaponMode = "bomb";
braveGame.start();
braveGame.state = Config.states.PLAYING;
braveGame.player.turretAngle = 0;
braveGame.fire(braveGame.player);
assert.strictEqual(braveGame.bullets[0].playerBomb, true, "勇者行动沿用军械模式");

console.log("Shop weapon tests: PASS");
