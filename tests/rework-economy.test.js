"use strict";

var assert = require("assert");
var path = require("path");

global.window = global;
global.Image = function () { this.onload = null; this.onerror = null; };
global.localStorage = {
  _data: Object.create(null),
  getItem: function (key) { return this._data[key] || null; },
  setItem: function (key, value) { this._data[key] = String(value); },
  removeItem: function (key) { delete this._data[key]; }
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
require(path.join(root, "js", "rework-traps.js"));
var Economy = require(path.join(root, "js", "rework-economy.js"));
require(path.join(root, "js", "rework-evolution.js"));
var config = TankGame.ReworkConfig;

function createGame(mode, environmentId, keepStorage) {
  if (!keepStorage) { localStorage._data = Object.create(null); }
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { down: false, inside: false, pressed: false, x: 0, y: 0 },
    isDown: function () { return false; },
    reset: function () {},
    setCamera: function () {}
  };
  var game = new TankGame.Game(canvas, input);
  if (environmentId) { game.environmentOverride = environmentId; }
  game.setMode(mode || "endless");
  game.start();
  game.state = TankGame.Config.states.PLAYING;
  game.tickEconomy(0, false);
  return game;
}

function near(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) <= (tolerance || 0.000001), (message || "数值不符") + "：" + actual + " vs " + expected);
}

function withNow(now, callback) {
  var original = Date.now;
  Date.now = function () { return now; };
  try { return callback(); } finally { Date.now = original; }
}

// ---------------------------------------------------------------- 纯函数：北京时间 / 挂机 / 时长 / 奖励表
assert.strictEqual(Economy.beijingDateKey(Date.UTC(2026, 11, 20, 15, 59)), "2026-12-20");
assert.strictEqual(Economy.beijingDateKey(Date.UTC(2026, 11, 20, 16, 0)), "2026-12-21");
assert.strictEqual(Economy.nextDateKey("2026-12-20"), "2026-12-21");
assert.strictEqual(Economy.sanitizeNickname("<b>车长&\"x\"</b>"), "b车长x/b");
var baseNow = Date.UTC(2026, 11, 21, 4, 0, 0);
var idleData = { lastSeenAt: baseNow, idleProgressMs: 0, refit: { idleCapacity: 0 } };
assert.strictEqual(Economy.getIdleCapacity(idleData).maxHours, 8);
assert.strictEqual(Economy.getIdleCapacity(idleData).partsPerCycle, 24);
assert.strictEqual(Economy.getIdleReward(idleData, baseNow + 4 * 3600000).parts, 12, "挂机4h=12零件");
var idleFull = Economy.getIdleReward(idleData, baseNow + 9 * 3600000);
assert.strictEqual(idleFull.parts, 24, "挂机8h封顶24零件");
assert.strictEqual(idleFull.full, true);
assert.strictEqual(Economy.getIdleUpgradeCost(0), 1200);
assert.strictEqual(Economy.getIdleUpgradeCost(1), 2000);
assert.strictEqual(Economy.getIdleUpgradeCost(4), null);
var upgradedIdle = { lastSeenAt: baseNow, idleProgressMs: 0, refit: { idleCapacity: 2 } };
assert.strictEqual(Economy.getIdleCapacity(upgradedIdle).maxHours, 12);
assert.strictEqual(Economy.getIdleCapacity(upgradedIdle).partsPerCycle, 36);

assert.strictEqual(Economy.getDailyBattleStatus(9 * 60000).eligibleParts, 0);
assert.strictEqual(Economy.getDailyBattleStatus(10 * 60000).eligibleParts, 2);
assert.strictEqual(Economy.getDailyBattleStatus(25 * 60000).eligibleParts, 4);
assert.strictEqual(Economy.getDailyBattleStatus(60 * 60000).eligibleParts, 12);
assert.strictEqual(Economy.getDailyBattleStatus(120 * 60000).eligibleParts, 12, "每日最高60min/+12零件");
[
  [59, 0], [60, 5], [300, 15], [720, 30], [1440, 50], [2160, 70], [2880, 90]
].forEach(function (row) {
  assert.strictEqual(Economy.getLifetimeBattleStatus(row[0] * 60000).eligibleParts, row[1], "累计 " + row[0] + "min");
});

assert.strictEqual(Economy.getFieldSkillUpgradeCost({ unlockedFieldSkills: {}, fieldSkillLevels: {} }, "mechanicalAscension"), 1200);
assert.strictEqual(Economy.getFieldSkillUpgradeCost({ unlockedFieldSkills: { mechanicalAscension: true }, fieldSkillLevels: { mechanicalAscension: 1 } }, "mechanicalAscension"), 900);
assert.strictEqual(Economy.getFieldSkillUpgradeCost({ unlockedFieldSkills: { mechanicalAscension: true }, fieldSkillLevels: { mechanicalAscension: 4 } }, "mechanicalAscension"), 2700);
assert.strictEqual(Economy.getFieldSkillUpgradeCost({ unlockedFieldSkills: { mechanicalAscension: true }, fieldSkillLevels: { mechanicalAscension: 5 } }, "mechanicalAscension"), null);

assert.strictEqual(Economy.getCharacterForSkin("red"), "standard");
assert.strictEqual(Economy.getCharacterForSkin("futureTech"), "prototype");
assert.strictEqual(Economy.getCharacter("prototype").skins.indexOf("lavaCore") !== -1, true);
assert.strictEqual(Economy.getSkinBonuses("futureTech").attackFlat, 10, "未来科技固定攻击 +10");
assert.strictEqual(Economy.getSkinBonuses("futureTech").attackSpeedPct, 3, "未来科技攻速 +3%");
assert.strictEqual(Economy.getSkinBonuses("futureTech").moveSpeedPct, 5, "未来科技移速 +5%");
assert.strictEqual(Economy.getSkinBonuses("silverTank").moveSpeedPct, -2, "银色战车移速 -2%");
assert.strictEqual("pending" in Economy.getSkinBonuses("futureTech"), false, "皮肤数值已定稿，不再标 pending");

[
  [1, 100, "shopFullUnlock"], [2, 90, "purchaseCards5"], [3, 80, "purchaseCards3"],
  [5, 60, "purchaseCards1"], [10, 60, "purchaseCards1"], [11, 50, "frenzyNextBattle"],
  [30, 50, "frenzyNextBattle"], [31, 30, null], [100, 30, null], [101, 10, null],
  [500, 10, null], [501, 5, null], [1000, 5, null], [1001, 0, null]
].forEach(function (row) {
  var reward = Economy.getLeaderboardReward(row[0]);
  assert.strictEqual(reward.parts, row[1], "榜单名次 " + row[0] + " 零件");
  assert.strictEqual(reward.effect, row[2]);
});
var ranked = Economy.rankEntries([
  { id: "a", score: 100, updatedAt: 20 }, { id: "b", score: 100, updatedAt: 10 }, { id: "c", score: 200, updatedAt: 30 }
]);
assert.deepStrictEqual(ranked.map(function (entry) { return [entry.id, entry.rank]; }), [["c", 1], ["b", 2], ["a", 3]]);
var mockA = Economy.generateMockEntries("2026-12-21", "me", "车长", 12, baseNow);
var mockB = Economy.generateMockEntries("2026-12-21", "me", "车长", 12, baseNow);
assert.strictEqual(mockA.length, 13);
assert.deepStrictEqual(mockA, mockB, "mock 机器人按日期种子可复现");

// ---------------------------------------------------------------- 运行时：挂机 / 扩容
var idleGame = createGame("endless");
idleGame.parts = 0;
idleGame.economyData.lastSeenAt = baseNow;
idleGame.economyData.idleProgressMs = 0;
idleGame.economyData.refit.idleCapacity = 0;
var idleStatus = idleGame.getIdleStatus(baseNow + 4 * 3600000);
assert.strictEqual(idleStatus.parts, 12);
assert.strictEqual(idleGame.claimIdleReward(baseNow + 4 * 3600000).parts, 12);
assert.strictEqual(idleGame.parts, 12);
assert.strictEqual(idleGame.claimIdleReward(baseNow + 4 * 3600000).ok, false);
idleGame.parts = 5000;
var idleUpgrade1 = idleGame.purchaseRefitItem("idleCapacity");
assert.strictEqual(idleUpgrade1.ok, true);
assert.strictEqual(idleUpgrade1.cost, 1200);
assert.strictEqual(idleGame.getIdleCapacity().maxHours, 10);
assert.strictEqual(idleGame.getIdleCapacity().partsPerCycle, 30);
var idleUpgrade2 = idleGame.purchaseRefitItem("idleCapacity");
assert.strictEqual(idleUpgrade2.ok, true);
assert.strictEqual(idleUpgrade2.cost, 2000);
assert.strictEqual(idleGame.getIdleCapacity().maxHours, 12);
assert.strictEqual(idleGame.parts, 1800);

// ---------------------------------------------------------------- 运行时：每日/累计战斗时长
var timeGame = createGame("endless");
timeGame.economyData.battle = { dailyDate: Economy.beijingDateKey(baseNow), dailyMs: 0, lifetimeMs: 0, dailyClaimedParts: 0, lifetimeClaimedParts: 0 };
timeGame.economyData.lastSeenAt = baseNow;
timeGame.parts = 0;
withNow(baseNow, function () { timeGame.tickEconomy(600, true); });
assert.strictEqual(timeGame.economyData.battle.dailyMs, 600000);
assert.strictEqual(timeGame.economyData.battle.lifetimeMs, 600000);
assert.strictEqual(timeGame.getDailyBattleStatus(baseNow).claimableParts, 2);
assert.strictEqual(timeGame.claimDailyBattleParts(baseNow).parts, 2);
assert.strictEqual(timeGame.claimDailyBattleParts(baseNow).ok, false);
timeGame.economyData.battle.dailyMs = 60 * 60000;
assert.strictEqual(timeGame.getDailyBattleStatus(baseNow).claimableParts, 10, "已领2，60min总额12，只补10");
assert.strictEqual(timeGame.claimDailyBattleParts(baseNow).parts, 10);
assert.strictEqual(timeGame.parts, 12);
timeGame.economyData.battle.dailyMs = 120 * 60000;
assert.strictEqual(timeGame.getDailyBattleStatus(baseNow).claimableParts, 0);

var nextDay = baseNow + 86400000;
var resetDaily = timeGame.getDailyBattleStatus(nextDay);
assert.strictEqual(resetDaily.minutes, 0, "北京时间跨日重置当日战斗时长");
assert.strictEqual(resetDaily.claimableParts, 0);
assert.strictEqual(timeGame.economyData.battle.lifetimeMs, 10 * 60000, "跨日不清累计时长");
timeGame.economyData.battle.lifetimeMs = 60 * 60000;
assert.strictEqual(timeGame.getLifetimeBattleStatus().claimableParts, 5);
assert.strictEqual(timeGame.claimLifetimeBattleParts(nextDay).parts, 5);
timeGame.economyData.battle.lifetimeMs = 5 * 3600000;
assert.strictEqual(timeGame.getLifetimeBattleStatus().claimableParts, 10);
assert.strictEqual(timeGame.claimLifetimeBattleParts(nextDay).parts, 10);
timeGame.economyData.battle.lifetimeMs = 12 * 3600000;
assert.strictEqual(timeGame.claimLifetimeBattleParts(nextDay).parts, 15);
timeGame.economyData.battle.lifetimeMs = 24 * 3600000;
assert.strictEqual(timeGame.claimLifetimeBattleParts(nextDay).parts, 20);
timeGame.economyData.battle.lifetimeMs = 36 * 3600000;
assert.strictEqual(timeGame.getLifetimeBattleStatus().claimableParts, 20, "24h后每12h可重复领20");
assert.strictEqual(timeGame.claimLifetimeBattleParts(nextDay).parts, 20);
assert.strictEqual(timeGame.claimLifetimeBattleParts(nextDay).ok, false);
assert.strictEqual(timeGame.parts, 12 + 5 + 10 + 15 + 20 + 20);

// 只有 PLAYING 才累计；暂停/菜单传 wasPlaying=false 不增加。
var beforePaused = timeGame.economyData.battle.lifetimeMs;
withNow(nextDay, function () { timeGame.tickEconomy(300, false); });
assert.strictEqual(timeGame.economyData.battle.lifetimeMs, beforePaused);
timeGame.saveEconomyData(nextDay);
var reloadedTime = createGame("endless", null, true);
assert.ok(reloadedTime.economyData.battle.lifetimeMs >= 24 * 3600000, "战斗时长跨实例保存");

// ---------------------------------------------------------------- 运行时：坦克改装 / 技能等级
var refit = createGame("endless", "futureTech");
refit.parts = 20000;
assert.strictEqual(refit.getFieldSkillLevel("mechanicalAscension"), 0);
assert.strictEqual(refit.getRefitItems().length, 7, "6 场地技能 + 后勤扩容");
var unlock = refit.purchaseRefitItem("fieldSkill:mechanicalAscension");
assert.deepStrictEqual({ ok: unlock.ok, cost: unlock.cost, level: unlock.level }, { ok: true, cost: 1200, level: 1 });
assert.strictEqual(refit.reworkData.unlockedFieldSkills.mechanicalAscension, true);
assert.strictEqual(refit.getActiveFieldSkill().id, "mechanicalAscension");
var upgrade2 = refit.purchaseRefitItem("fieldSkill:mechanicalAscension");
assert.strictEqual(upgrade2.cost, 900);
assert.strictEqual(upgrade2.level, 2);
assert.strictEqual(refit.endlessFieldSkillLevel, 2);
assert.strictEqual(refit.getFieldSkillLabel(), "机械飞升 Lv.2");
assert.strictEqual(refit.getFieldSkillCost("mechanicalAscension"), 58, "每级耗能-2");
refit.purchaseRefitItem("fieldSkill:mechanicalAscension");
refit.purchaseRefitItem("fieldSkill:mechanicalAscension");
var levelFive = refit.purchaseRefitItem("fieldSkill:mechanicalAscension");
assert.strictEqual(levelFive.level, 5);
assert.strictEqual(refit.getFieldSkillUpgradeCost("mechanicalAscension"), null);
assert.strictEqual(refit.purchaseRefitItem("fieldSkill:mechanicalAscension").reason, "max");
assert.strictEqual(refit.parts, 20000 - 1200 - 900 - 1500 - 2100 - 2700);
var reloadedRefit = createGame("endless", "futureTech", true);
assert.strictEqual(reloadedRefit.getFieldSkillLevel("mechanicalAscension"), 5, "技能等级跨实例保存");

var leveled = createGame("endless", "futureTech");
leveled.parts = 5000;
leveled.unlockFieldSkill("mechanicalAscension");
leveled.upgradeFieldSkill("mechanicalAscension"); // Lv.2
leveled.fieldEnergy = leveled.getFieldSkillCost("mechanicalAscension");
leveled.player.health = 50;
assert.strictEqual(leveled.activateFieldSkill(), true);
near(leveled.player.health, 50 + 125 * 0.22, 0.001, "Lv.2 机械飞升回复22%");
near(leveled.player.moveSpeedMultiplier, 1.12, 0.000001);
near(leveled.player.fireRateMultiplier, 1 / 1.22, 0.000001);
leveled.bullets = [];
leveled.player.turretAngle = 0;
leveled.fire(leveled.player);
near(leveled.bullets[0].damage, 30 * 1.12, 0.000001);
near(leveled.bullets[0].speed, 760 * 1.12, 0.000001);

var undying = createGame("endless", "ancientRuins");
undying.parts = 5000;
undying.unlockFieldSkill("undyingTotem");
undying.upgradeFieldSkill("undyingTotem");
assert.strictEqual(undying.getFieldSkillCost("undyingTotem"), 28);
undying.fieldEnergy = 28;
undying.player.health = 50;
assert.strictEqual(undying.activateFieldSkill(), true);
near(undying.player.health, 50 + 125 * 0.12, 0.001, "Lv.2 不死图腾主动回复12%");

// ---------------------------------------------------------------- 角色 + 皮肤迁移 / 纯数值倍率结构
localStorage._data = Object.create(null);
localStorage.setItem("xpz-tank-shop", JSON.stringify({ skins: { default: true, red: true, futureTech: true }, equippedSkin: "futureTech" }));
var skins = createGame("normal", null, true);
assert.strictEqual(skins.shopData.equippedCharacter, "prototype");
assert.strictEqual(skins.shopData.equippedSkin, "futureTech");
assert.strictEqual(skins.shopData.equippedSkins.prototype, "futureTech");
assert.strictEqual(skins.shopData.equippedSkins.standard, "default");
assert.strictEqual(skins.player.character, "prototype");
assert.strictEqual(skins.player.skin, "futureTech");
assert.deepStrictEqual(skins.getCharacterSkins("standard").map(function (item) { return item.id; }), ["default", "red", "yellow", "blue", "green"]);
assert.deepStrictEqual(skins.getCharacterSkins("prototype").map(function (item) { return item.id; }), ["default", "futureTech", "silverTank", "lavaCore"]);
assert.strictEqual(skins.equipCharacter("standard"), true);
assert.strictEqual(skins.shopData.equippedSkin, "default");
assert.strictEqual(skins.equipSkin("red", "standard"), true);
assert.strictEqual(skins.shopData.equippedSkin, "red");
skins.start();
assert.strictEqual(skins.player.skin, "red");
assert.strictEqual(skins.player.character, "standard");
assert.strictEqual(skins.equipCharacter("prototype"), true);
assert.strictEqual(skins.shopData.equippedSkin, "futureTech", "切回角色恢复该角色上次皮肤");
assert.strictEqual(skins.getSkinStatMultiplier("healthPct"), 1, "旧百分比字段保留兼容，当前为 0");
skins.parts = 5000;
assert.strictEqual(skins.purchaseShopItem("skins", "silverTank").ok, true);
assert.strictEqual(skins.shopData.equippedCharacter, "prototype");
assert.strictEqual(skins.shopData.equippedSkin, "silverTank");
assert.strictEqual(skins.equipSkin("red", "prototype"), false, "red 属于标准型，不能挂到原型车");

// ---------------------------------------------------------------- 排行榜 localStorage mock
var lbGame = createGame("endless");
lbGame.parts = 0;
lbGame.economyData.profile.nickname = "测试车长";
lbGame.leaderboardMock = {
  dayKey: Economy.beijingDateKey(baseNow),
  entries: lbGame.createMockLeaderboardDay(Economy.beijingDateKey(baseNow), baseNow),
  pending: {}, lastSubmitAt: 0, perks: {}
};
lbGame.saveLeaderboardMockData();
var top = lbGame.getLeaderboardTop(20, baseNow);
assert.strictEqual(top.length, 13);
assert.strictEqual(top[0].rank, 1);
assert.strictEqual(top.every(function (entry, index) { return index === 0 || top[index - 1].score >= entry.score; }), true);
var submitted = lbGame.submitLeaderboardScore("endless", 50000, baseNow);
assert.strictEqual(submitted.ok, true);
assert.strictEqual(submitted.rank, 1);
assert.strictEqual(lbGame.getLeaderboardMe(baseNow).entry.score, 50000);
assert.strictEqual(lbGame.submitLeaderboardScore("endless", 51000, baseNow + 1000).reason, "rate", "10s提交冷却");
assert.strictEqual(lbGame.submitLeaderboardScore("challenge", 51000, baseNow + 11000).reason, "mode");
assert.strictEqual(lbGame.submitLeaderboardScore("endless", 200000000, baseNow + 11000).reason, "score");
var nextDayTime = baseNow + 86400000;
var rolled = lbGame.getLeaderboardMe(nextDayTime);
assert.strictEqual(rolled.dayKey, Economy.beijingDateKey(nextDayTime));
assert.strictEqual(rolled.pendingRewards.length, 1);
assert.strictEqual(rolled.pendingRewards[0].rank, 1);
assert.strictEqual(rolled.pendingRewards[0].parts, 100);
assert.strictEqual(rolled.pendingRewards[0].effect, "shopFullUnlock");
var claimed = lbGame.claimLeaderboardReward(nextDayTime);
assert.strictEqual(claimed.ok, true);
assert.strictEqual(claimed.parts, 100);
assert.strictEqual(lbGame.parts, 100);
assert.strictEqual(lbGame.leaderboardMock.perks.shopFullUnlockDate, Economy.beijingDateKey(nextDayTime));
assert.strictEqual(lbGame.getLeaderboardMe(nextDayTime).pendingRewards.length, 0);
assert.strictEqual(lbGame.claimLeaderboardReward(nextDayTime).ok, false);

// 持久化：新 Game 重新读取经济/改装/排行榜 mock。
var reloaded = createGame("endless", null, true);
assert.ok(reloaded.getLeaderboardMe(baseNow).dayKey, "mock 排行榜跨实例保存");
assert.strictEqual(reloaded.leaderboardMock.perks.shopFullUnlockDate, Economy.beijingDateKey(nextDayTime), "mock perks 刷新后仍在（2026-12-22 修）");
assert.strictEqual(reloaded.getDailyPerkStatus(nextDayTime).fullUnlock, true, "全解锁刷新后仍生效");
assert.strictEqual(typeof reloaded.getEconomySummary(baseNow).idle.parts, "number");

// ---------------------------------------------------------------- 2026-12-22 用户拍板定稿：每日奖励消费（A0–A3）
var perkNow = Date.UTC(2026, 11, 22, 4, 0, 0); // 北京时间 2026-12-22 12:00
var perkDay = Economy.beijingDateKey(perkNow);
var perkNext = perkNow + 86400000;

// A1 商店暂时全解锁：榜单日次日、商店三个页签每件商品免费购买 1 次；不含进化树；跨日失效。
var fullGame = createGame("endless");
fullGame.parts = 0;
fullGame.leaderboardMock.perks = { shopFullUnlockDate: perkDay };
assert.strictEqual(fullGame.getDailyPerkStatus(perkNow).fullUnlock, true);
withNow(perkNow, function () {
  assert.strictEqual(fullGame.getShopCost("boosts", "healing"), 0, "全解锁当天第一件免费");
  var freeBuy = fullGame.purchaseShopItem("boosts", "healing");
  assert.strictEqual(freeBuy.ok, true);
  assert.strictEqual(freeBuy.free, true);
  assert.strictEqual(freeBuy.cost, 0);
  assert.strictEqual(fullGame.parts, 0, "免费不扣零件");
  assert.strictEqual(fullGame.getShopLevel("boosts", "healing"), 1);
  assert.strictEqual(fullGame.getShopCost("boosts", "healing"), 100, "同一件商品免费一次后恢复原价");
  assert.strictEqual(fullGame.getShopCost("items", "airSupport"), 0, "其他商品仍然免费");
  assert.strictEqual(fullGame.purchaseShopItem("items", "airSupport").free, true, "消耗品也适用");
  assert.strictEqual(fullGame.getShopLevel("items", "airSupport"), 1);
  assert.strictEqual(fullGame.getShopCost("items", "airSupport"), 600, "已用过的道具恢复原价");
  assert.strictEqual(fullGame.purchaseShopItem("items", "airSupport").reason, "parts", "已用过的商品不再免费");
  assert.strictEqual(fullGame.purchaseShopItem("skins", "red").free, true, "皮肤也适用");
  assert.strictEqual(fullGame.shopData.skins.red, true);
  assert.strictEqual(fullGame.getRefitItem("fieldSkill:mechanicalAscension").cost, 1200, "进化树不免费");
  assert.strictEqual(fullGame.purchaseEvolutionNode("armor1").reason, "parts", "进化树节点不吃商店全解锁");
  assert.strictEqual(Object.keys(fullGame.getDailyPerkStatus(perkNow).fullUnlockUsed).length, 3);
});
withNow(perkNext, function () {
  assert.strictEqual(fullGame.getShopCost("items", "airSupport"), 600, "全解锁次日失效");
  assert.strictEqual(fullGame.getShopCost("boosts", "healing"), 100);
});
var fullReloaded = createGame("endless", null, true);
assert.strictEqual(fullReloaded.getDailyPerkStatus(perkNow).fullUnlock, true, "全解锁刷新后仍生效");
assert.strictEqual(Object.keys(fullReloaded.getDailyPerkStatus(perkNow).fullUnlockUsed).length, 3, "已用 3 件的记录刷新后仍在");

// A2 临时商品购买卡：当天任意商品免费一次、可叠用同一商品、跨日清零。
var cardGame = createGame("endless");
cardGame.parts = 0;
cardGame.leaderboardMock.perks = { purchaseCards: { date: perkDay, remaining: 2 } };
assert.strictEqual(cardGame.getDailyPerkStatus(perkNow).purchaseCards, 2);
withNow(perkNow, function () {
  assert.strictEqual(cardGame.purchaseShopItem("items", "airSupport").reason, "parts", "有卡也不会自动扣卡");
  var cardBuy1 = cardGame.purchaseShopItem("items", "airSupport", { useCard: true });
  assert.strictEqual(cardBuy1.ok, true);
  assert.strictEqual(cardBuy1.usedCard, true);
  assert.strictEqual(cardBuy1.cost, 0);
  assert.strictEqual(cardGame.getShopLevel("items", "airSupport"), 1);
  assert.strictEqual(cardGame.getDailyPerkStatus(perkNow).purchaseCards, 1);
  var cardBuy2 = cardGame.purchaseShopItem("items", "airSupport", { useCard: true });
  assert.strictEqual(cardBuy2.ok, true);
  assert.strictEqual(cardGame.getShopLevel("items", "airSupport"), 2, "购买卡可叠用同一商品");
  assert.strictEqual(cardGame.getDailyPerkStatus(perkNow).purchaseCards, 0);
  assert.strictEqual(cardGame.purchaseShopItem("items", "airSupport", { useCard: true }).reason, "no-card");
});
withNow(perkNext, function () {
  assert.strictEqual(cardGame.getDailyPerkStatus(perkNext).purchaseCards, 0, "购买卡跨日失效");
});

// A3 次日单次对局狂暴：任意单机模式首局整局生效，与已有狂暴不叠加，联机不消费。
var frenzyGame = createGame("normal");
var baseNormalDamage = frenzyGame.player.bulletDamage;
frenzyGame.leaderboardMock.perks = { frenzyNextBattleDate: perkDay };
withNow(perkNow, function () { frenzyGame.start(); });
assert.strictEqual(frenzyGame.runShop.frenzy, 1, "普通模式也吃次日狂暴");
assert.strictEqual(frenzyGame.getDailyPerkStatus(perkNow).frenzyNextBattle, false, "开局即消费");
assert.strictEqual(frenzyGame.player.bulletDamage, Math.round(baseNormalDamage * 1.15), "攻击 +15%");
near(frenzyGame.player.moveSpeedMultiplier, 1.05, 0.000001, "普通模式移速 +5%");
withNow(perkNow, function () { frenzyGame.start(); });
assert.strictEqual(frenzyGame.runShop.frenzy, 0, "只生效一场");
assert.strictEqual(frenzyGame.player.bulletDamage, baseNormalDamage);
near(frenzyGame.player.moveSpeedMultiplier, 1, 0.000001, "第二场不再加成");

var stackGame = createGame("endless");
stackGame.shopData.boosts.frenzy = 1;
stackGame.leaderboardMock.perks = { frenzyNextBattleDate: perkDay };
withNow(perkNow, function () { stackGame.start(); });
assert.strictEqual(stackGame.runShop.frenzy, 1, "与已有 runShop.frenzy 不叠加（取 1 层）");

var onlineGame = createGame("normal");
onlineGame.leaderboardMock.perks = { frenzyNextBattleDate: perkDay };
withNow(perkNow, function () { onlineGame.setMode("online"); onlineGame.start(); });
assert.strictEqual(onlineGame.getDailyPerkStatus(perkNow).frenzyNextBattle, true, "联机不消费次日狂暴");
withNow(perkNow, function () { onlineGame.setMode("normal"); onlineGame.start(); });
assert.strictEqual(onlineGame.runShop.frenzy, 1, "回到单机首局才消费");

console.log("Rework economy and M3 tests: PASS");
