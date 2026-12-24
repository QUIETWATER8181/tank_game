"use strict";

var assert = require("assert");
var path = require("path");

global.window = global;
global.Image = function () { this.complete = false; this.naturalWidth = 0; };
global.localStorage = {
  getItem: function () { return null; },
  setItem: function () {}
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

function createGame() {
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { down: false, pressed: false, inside: false, x: 0, y: 0 },
    isDown: function () { return false; },
    reset: function () {},
    setCamera: function () {}
  };
  return new TankGame.Game(canvas, input);
}

var game = createGame();

assert.strictEqual(game.player.name, "", "单人模式玩家坦克上方不应显示 XPZ 名字");

assert.strictEqual(game.redeemGiftCode("quietwater").ok, true);
assert.strictEqual(game.redeemGiftCode("quietwater").reason, "used", "兑换码每个存档只能兑一次");
assert.strictEqual(game.redeemGiftCode(" QUIETWATER ").reason, "used");
assert.strictEqual(game.parts, 1000, "兑换码 2026-12-22 定稿：一次性 1000 零件");
assert.strictEqual(game.redeemGiftCode("wrong-code").reason, "invalid");

assert.strictEqual(game.getPartsReward("normal", 500, false), 0);
assert.strictEqual(game.getPartsReward("normal", 500, true), 53, "普通通关 = 3 + 分数/10");
assert.strictEqual(game.getPartsReward("challenge", 600, false), 0);
assert.strictEqual(game.getPartsReward("challenge", 600, true), 300, "挑战 +10/+50/+240 与分数脱钩");
assert.strictEqual(game.getPartsReward("endless", 1000, false), 5, "无尽分数/200");
assert.strictEqual(game.getPartsReward("brave", 150, false), 0, "勇者零件只看已通过关");

game.setMode("normal");
game.parts = 0;
game.score = 500;
assert.strictEqual(game.settleParts(false), 0, "普通模式失败不再发放零件");
assert.strictEqual(game.parts, 0);
assert.strictEqual(game.settleParts(false), 0, "同一局重复结算不能重复发放");
assert.strictEqual(game.settleParts(true), 53, "普通通关才发放 3 + 分数/10");
assert.strictEqual(game.parts, 53);
assert.strictEqual(game.settleParts(true), 0, "同一局不能重复发放通关零件");

game.parts = 10000;
game.shopData = game.loadShopData();
game.setMode("endless");
assert.deepStrictEqual(TankGame.Config.shop.categories.map(function (category) { return category.id; }), ["boosts", "items", "skins"], "2026-12-24：强化迁入进化树，商店保留 增益 / 道具 / 皮肤");
assert.strictEqual(game.purchaseShopItem("upgrades", "health").reason, "moved", "商店不再出售旧强化");
assert.strictEqual(game.parts, 10000, "旧强化购买被拒绝且不扣款");
assert.strictEqual(game.purchaseShopItem("boosts", "healing").ok, true, "增益仍可购买");
assert.strictEqual(game.parts, 9500);
assert.strictEqual(game.getShopItem("boosts", "rapidBullet").price, 4000, "急速炮弹售价应为 4000 零件");
assert.strictEqual(game.isShopItemAvailable("boosts", "rapidBullet", "normal"), true, "急速炮弹应适用于所有模式");
assert.strictEqual(game.getShopItem("skins", "futureTech").price, 100000, "未来科技皮肤售价应为 100000 零件");
assert.strictEqual(game.getShopItem("skins", "silverTank").price, 30000, "银色战车售价应为 30000 零件");
assert.strictEqual(game.getShopItem("skins", "silverTank").image, "assets/images/tanks/silver-tank-preview.png", "银色战车应使用独立预览图");
assert.strictEqual(game.getShopItem("items", "airSupport").price, 100000, "空中支援售价应为 100000 零件");
assert.strictEqual(game.getShopItem("items", "airSupport").maxLevel, 30, "空中支援上限应为 30 次");

var airSupportGame = createGame();
airSupportGame.parts = 3000000;
airSupportGame.setMode("normal");
assert.strictEqual(airSupportGame.purchaseShopItemMax("items", "airSupport").purchased, 30, "空中支援应可一次购买至 30 次上限");
assert.strictEqual(airSupportGame.shopData.items.airSupport, 30);
airSupportGame.start();
assert.strictEqual(airSupportGame.getAirSupportCooldown(), 15, "30 次空中支援应将局内冷却降至 15 秒");
assert.strictEqual(airSupportGame.airSupportTimer, 15, "空中支援应在开局初始化冷却");
assert.strictEqual(airSupportGame.shopData.items.airSupport, 0, "空中支援作为道具应在开局消耗库存");
assert.strictEqual(airSupportGame.runShop.airSupport, 30, "空中支援购买次数应转入当前对局");
airSupportGame.airSupportTimer = 0;
airSupportGame.supportAircraft = [];
airSupportGame.updateSupportAircraft(0.016);
assert.strictEqual(airSupportGame.supportAircraft.length, 0, "空中支援自动增益不应生成飞机");
assert.ok(["repair", "shield", "rapid", "perspective"].indexOf(airSupportGame.grantRandomAirSupport()) !== -1, "空中支援应直接获得随机增益");

var blueShieldGame = createGame();
blueShieldGame.setMode("endless");
blueShieldGame.parts = 1000000;
assert.strictEqual(blueShieldGame.purchaseShopItem("boosts", "blueShield").ok, true, "蓝盾应可购买");
blueShieldGame.start();
blueShieldGame.player.health = blueShieldGame.player.maxHealth;
blueShieldGame.damagePlayerFromSpecial(blueShieldGame.player.maxHealth, blueShieldGame.player.x, blueShieldGame.player.y);
assert.strictEqual(blueShieldGame.player.health, blueShieldGame.player.maxHealth * 0.8, "蓝盾应将单次高额伤害限制为生命上限 20%");
blueShieldGame.player.health = blueShieldGame.player.maxHealth;
blueShieldGame.damagePlayerFromSpecial(10, blueShieldGame.player.x, blueShieldGame.player.y);
assert.strictEqual(blueShieldGame.player.health, blueShieldGame.player.maxHealth - 10, "蓝盾不应削弱低于 20% 上限的伤害");

var normalShieldGame = createGame();
normalShieldGame.setMode("normal");
normalShieldGame.runShop.blueShield = 1;
assert.strictEqual(normalShieldGame.getPlayerDamage(1000, { maxHealth: 100 }), 1000, "蓝盾不应在普通模式生效");

var endlessEffectGame = createGame();
endlessEffectGame.setMode("endless");
endlessEffectGame.endlessPermanent.jammer = 21;
endlessEffectGame.endlessPermanent.supportCall = 9;
assert.strictEqual(endlessEffectGame.getJammerCooldown(), 6, "信号干扰器最低冷却应为 6 秒");
assert.strictEqual(endlessEffectGame.getSupportCooldown(), 2, "呼叫支援最低冷却应为 2 秒");

var bulkGame = createGame();
bulkGame.setMode("endless");
bulkGame.parts = 10000;
var bulkResult = bulkGame.purchaseShopItemMax("items", "bomb");
assert.strictEqual(bulkResult.ok, true);
assert.strictEqual(bulkResult.purchased, 3, "一键购买应尽可能多买");
assert.strictEqual(bulkResult.cost, 2608 * 3);
assert.strictEqual(bulkGame.shopData.items.bomb, 3);
assert.strictEqual(bulkGame.parts, 10000 - 2608 * 3);
bulkGame.parts = 0;
bulkResult = bulkGame.purchaseShopItemMax("boosts", "healing");
assert.strictEqual(bulkResult.purchased, 0, "没有足够零件时不能购买");
assert.strictEqual(bulkResult.nextCost, 500, "零件不足时应返回下一次购买价格");

var cappedBulkGame = createGame();
cappedBulkGame.setMode("endless");
cappedBulkGame.parts = 100000;
cappedBulkGame.shopData.items.mortar = 99;
bulkResult = cappedBulkGame.purchaseShopItemMax("items", "mortar");
assert.strictEqual(bulkResult.purchased, 1, "一键购买不能超过物品上限");
assert.strictEqual(cappedBulkGame.shopData.items.mortar, 100);
assert.strictEqual(cappedBulkGame.purchaseShopItemMax("items", "mortar").reason, "max");

var exclusiveBulkGame = createGame();
exclusiveBulkGame.setMode("endless");
exclusiveBulkGame.parts = 100000;
exclusiveBulkGame.shopData.items.bomb = 1;
bulkResult = exclusiveBulkGame.purchaseShopItemMax("items", "mortar");
assert.strictEqual(bulkResult.purchased, 0);
assert.strictEqual(bulkResult.reason, "exclusive");
assert.strictEqual(exclusiveBulkGame.purchaseShopItemMax("items", "missing").reason, "invalid");

var futureTechGame = createGame();
futureTechGame.shopData.skins.futureTech = true;
futureTechGame.shopData.equippedSkin = "futureTech";
futureTechGame.start();
futureTechGame.fire(futureTechGame.player);
assert.strictEqual(futureTechGame.player.skin, "futureTech");
assert.strictEqual(futureTechGame.bullets[0].futureTech, true, "未来科技皮肤发射的子弹应携带专属拖尾标记");

var silverTankGame = createGame();
silverTankGame.parts = 30000;
assert.strictEqual(silverTankGame.purchaseShopItem("skins", "silverTank").ok, true, "银色战车应可购买");
assert.strictEqual(silverTankGame.shopData.skins.silverTank, true, "购买银色战车后应解锁");
assert.strictEqual(silverTankGame.shopData.equippedSkin, "silverTank", "购买银色战车后应自动装备");
silverTankGame.start();
assert.strictEqual(silverTankGame.player.skin, "silverTank", "开局玩家应使用银色战车皮肤");

var lavaCoreGame = createGame();
lavaCoreGame.parts = 50000;
assert.strictEqual(lavaCoreGame.getShopItem("skins", "lavaCore").price, 50000, "熔岩核心售价应为 50000 零件");
assert.strictEqual(lavaCoreGame.purchaseShopItem("skins", "lavaCore").ok, true, "熔岩核心应可购买");
lavaCoreGame.start();
lavaCoreGame.fire(lavaCoreGame.player);
assert.strictEqual(lavaCoreGame.player.skin, "lavaCore", "开局玩家应使用熔岩核心皮肤");
assert.strictEqual(lavaCoreGame.bullets[0].lavaCore, true, "熔岩核心发射的子弹应携带专属特效标记");

game.shopData.boosts.healing = 1;
game.shopData.items.bomb = 10;
assert.strictEqual(game.purchaseShopItem("boosts", "healing").reason, "max");
assert.strictEqual(game.purchaseShopItem("items", "bomb").reason, "max");
assert.strictEqual(game.isShopItemAvailable("items", "mudTruck", "endless"), true);
assert.strictEqual(game.isShopItemAvailable("items", "mudTruck", "brave"), false);

game.setMode("endless");
game.shopData.boosts.healing = 1;
game.shopData.items.bomb = 1;
game.start();
assert.strictEqual(game.runShop.healing, 1);
assert.strictEqual(game.runShop.bomb, 1);
assert.strictEqual(game.shopData.boosts.healing, 0);
assert.strictEqual(game.shopData.items.bomb, 0);

var endlessFailure = createGame();
endlessFailure.setMode("endless");
endlessFailure.start();
endlessFailure.parts = 0;
endlessFailure.score = 1000;
endlessFailure.player.alive = false;
endlessFailure.updatePlayerLifeCycle(0.016);
assert.strictEqual(endlessFailure.state, TankGame.Config.states.DEFEAT);
assert.strictEqual(endlessFailure.parts, 5, "无尽最终失败按分数/200 结算");

var braveFailure = createGame();
braveFailure.setMode("brave");
braveFailure.start();
braveFailure.parts = 0;
braveFailure.score = 150;
braveFailure.player.alive = false;
braveFailure.updatePlayerLifeCycle(0.016);
assert.strictEqual(braveFailure.state, TankGame.Config.states.DEFEAT);
assert.strictEqual(braveFailure.parts, 0, "勇者失败时分数仅供观赏，未过关不发零件");

console.log("Parts and shop tests: PASS");
