"use strict";

// 军械切换（2026-12-25）：一次性解锁、无等级、持久化、旧库存退款。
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
var Evolution = require(path.join(root, "js", "rework-evolution.js"));
var Rework = TankGame.ReworkConfig;
var Config = TankGame.Config;

function clearStorage() { Object.keys(storage).forEach(function (key) { delete storage[key]; }); }

function createGame(mode, keepStorage) {
  if (!keepStorage) { clearStorage(); }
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

// ---------------------------------------------------------------- 配置
assert.deepStrictEqual(Rework.ordnance.modes, ["endless", "brave"]);
assert.deepStrictEqual(Rework.ordnance.nodes.map(function (node) { return [node.id, node.cost]; }), [["standard", 0], ["bomb", 2608], ["mortar", 2604]]);
assert.deepStrictEqual(Rework.ordnance.legacyPrices, { bomb: 2608, mortar: 2604 });
assert.strictEqual(Config.shop.items.some(function (item) { return item.id === "bomb" || item.id === "mortar"; }), false);

// ---------------------------------------------------------------- 默认状态 / 解锁 / 切换
var game = createGame("endless");
assert.deepStrictEqual(game.getOrdnanceState().unlocks, { bomb: false, mortar: false });
assert.strictEqual(game.getOrdnanceState().mode, "standard");
assert.strictEqual(game.setWeaponMode("bomb").reason, "locked", "未解锁不可切换");
game.parts = 3000;
var bomb = game.purchaseOrdnance("bomb");
assert.strictEqual(bomb.ok, true);
assert.strictEqual(bomb.cost, 2608);
assert.strictEqual(bomb.unlocked, true);
assert.strictEqual(game.parts, 392);
assert.strictEqual(game.shopData.weaponMode, "bomb");
assert.strictEqual(game.getOrdnanceState().unlocks.bomb, true);
assert.strictEqual(game.getOrdnanceState().nodes.find(function (node) { return node.id === "bomb"; }).active, true);
var again = game.purchaseOrdnance("bomb");
assert.strictEqual(again.ok, true);
assert.strictEqual(again.cost, 0, "已解锁节点只切换，不重复收费");
assert.strictEqual(game.parts, 392);
assert.strictEqual(game.purchaseOrdnance("mortar").reason, "parts");
assert.strictEqual(game.purchaseOrdnance("mortar").shortfall, 2604 - 392);
assert.strictEqual(game.getOrdnanceState().mode, "bomb", "余额不足不改变当前模式");
game.parts = 3000;
var mortar = game.purchaseOrdnance("mortar");
assert.strictEqual(mortar.ok, true);
assert.strictEqual(mortar.cost, 2604);
assert.strictEqual(game.parts, 396);
assert.strictEqual(game.shopData.weaponMode, "mortar");
assert.deepStrictEqual(game.getOrdnanceState().unlocks, { bomb: true, mortar: true });
assert.strictEqual(game.purchaseOrdnance("standard").cost, 0, "标准弹默认解锁且免费");
assert.strictEqual(game.getOrdnanceState().mode, "standard");
assert.strictEqual(game.setWeaponMode("mortar").ok, true, "已解锁可自由切回");
assert.strictEqual(game.getOrdnanceState().mode, "mortar");
assert.strictEqual(game.setWeaponMode("standard").ok, true);
assert.strictEqual(game.setWeaponMode("nope").reason, "invalid");
assert.strictEqual(game.getOrdnanceState().nodes.every(function (node) { return !Object.prototype.hasOwnProperty.call(node, "level"); }), true, "军械节点没有等级字段");
assert.strictEqual(game.shopData.weaponUnlocks.bomb, true);

// 重开一局 / 新实例保持上次选择。
game.start();
assert.strictEqual(game.getOrdnanceState().mode, "standard");
game.setWeaponMode("bomb");
game.start();
assert.strictEqual(game.getOrdnanceState().mode, "bomb");
var reloaded = createGame("endless", true);
assert.strictEqual(reloaded.getOrdnanceState().mode, "bomb", "重开实例保持上次选择");
assert.deepStrictEqual(reloaded.getOrdnanceState().unlocks, { bomb: true, mortar: true });
assert.strictEqual(reloaded.parts, 396);

// ---------------------------------------------------------------- 旧库存迁移：首件转永久解锁、其余退款
clearStorage();
localStorage.setItem("xpz-tank-parts", "10");
localStorage.setItem("xpz-tank-shop", JSON.stringify({
  items: { bomb: 3, mortar: 2, redBullet: 1 },
  boosts: { healing: 1 },
  skins: { default: true }
}));
var migrated = createGame("endless", true);
assert.deepStrictEqual(migrated.shopData.weaponUnlocks, { bomb: true, mortar: true });
assert.strictEqual(migrated.shopData.weaponMode, "bomb", "两者都有旧库存时默认激活炸弹");
assert.strictEqual(migrated.parts, 10 + (3 - 1) * 2608 + (2 - 1) * 2604, "旧库存首件换解锁，其余逐件按旧价退款");
assert.strictEqual(migrated.shopData.items.bomb, undefined, "迁移后旧炸弹库存清零");
assert.strictEqual(migrated.shopData.items.mortar, undefined, "迁移后旧迫击炮库存清零");
assert.strictEqual(migrated.shopData.items.redBullet, 1, "旧红弹不受军械迁移影响");
assert.strictEqual(migrated.shopData.boosts.healing, 1);
var saved = JSON.parse(localStorage.getItem("xpz-tank-shop"));
assert.strictEqual(saved.weaponUnlocks.bomb, true);
assert.strictEqual(saved.weaponMode, "bomb");
assert.ok(!saved.items || (saved.items.bomb === undefined && saved.items.mortar === undefined), "写回的存档不再含旧军械库存");
var migratedAgain = createGame("endless", true);
assert.strictEqual(migratedAgain.parts, migrated.parts, "再次读取不重复退款");
assert.deepStrictEqual(migratedAgain.shopData.weaponUnlocks, { bomb: true, mortar: true });
assert.strictEqual(migratedAgain.shopData.weaponMode, "bomb");

// 仅迫击炮：解锁迫击炮并默认激活；多余数量退款。
clearStorage();
localStorage.setItem("xpz-tank-shop", JSON.stringify({ items: { mortar: 4 } }));
var mortarOnly = createGame("endless", true);
assert.deepStrictEqual(mortarOnly.shopData.weaponUnlocks, { bomb: false, mortar: true });
assert.strictEqual(mortarOnly.shopData.weaponMode, "mortar");
assert.strictEqual(mortarOnly.parts, 3 * 2604);

// 仅一件：不退款，只换永久解锁。
clearStorage();
localStorage.setItem("xpz-tank-shop", JSON.stringify({ items: { bomb: 1 } }));
var single = createGame("endless", true);
assert.deepStrictEqual(single.shopData.weaponUnlocks, { bomb: true, mortar: false });
assert.strictEqual(single.shopData.weaponMode, "bomb");
assert.strictEqual(single.parts, 0);

// 新存档：保留上次模式，不因同时解锁而重置成炸弹。
clearStorage();
localStorage.setItem("xpz-tank-shop", JSON.stringify({
  weaponUnlocks: { bomb: true, mortar: true },
  weaponMode: "mortar"
}));
var modern = createGame("endless", true);
assert.strictEqual(modern.shopData.weaponMode, "mortar", "新存档保持迫击炮选择");
assert.strictEqual(modern.parts, 0);
assert.deepStrictEqual(Evolution.normalizeOrdnanceState({ bomb: true }, "mortar"), { weaponUnlocks: { bomb: true, mortar: false }, weaponMode: "standard" }, "损坏/未解锁模式回落标准弹");

console.log("Weapon mode tests: PASS");
