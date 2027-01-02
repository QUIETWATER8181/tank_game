"use strict";

var assert = require("assert");
var path = require("path");

var root = path.resolve(__dirname, "..");
var config = require(path.join(root, "js", "rework-config.js"));
var rules = require(path.join(root, "js", "rework-rules.js"));

function near(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < 0.000001, (message || "数值不符") + "：期望 " + expected + "，实际 " + actual);
}

// M0：冻结的数据表和纯函数，不依赖浏览器 / Canvas / localStorage。
assert.strictEqual(Object.isFrozen(config), true);
assert.strictEqual(Object.isFrozen(config.endless.growth), true);
assert.strictEqual(Object.isFrozen(config.environments[0]), true);
assert.strictEqual(config.environments.length, 6);
assert.strictEqual(Object.keys(config.fieldSkills).length, 6);
assert.strictEqual(config.controls.fieldSkillKey, "KeyG");
assert.strictEqual(config.fixedTurret.autoSpawn, "explicit", "旧 15% 随机炮台生成已关闭，改为明确入口");
assert.strictEqual(config.fixedTurret.spawnEntry, "spawnEndlessBaseTurret");

// 普通：5 普通 + 1 额外精英，无环境。
var normal = rules.getNormalConfig();
assert.strictEqual(normal.enemyCount, 5);
assert.strictEqual(normal.normalEliteCount, 1);
assert.strictEqual(normal.totalUnits, 6);
assert.strictEqual(normal.environmentEliteCount, 0);
assert.strictEqual(normal.bossCount, 0);
assert.strictEqual(rules.getEliteStats(50, 20).health, 125);
assert.strictEqual(rules.getEliteStats(50, 20).damage, 20);

// 挑战：6 普通 + 额外精英/BOSS，三关系数表逐项核对。
var challengeRows = [
  { level: 1, total: 7, elite: 1, boss: 0, speed: 104.04, reaction: 0.1656, fire: 0.987, aim: 0.0315, path: 0.3496, strafe: 0.62 },
  { level: 2, total: 8, elite: 2, boss: 0, speed: 112.2, reaction: 0.126, fire: 0.8085, aim: 0.02275, path: 0.266, strafe: 0.86 },
  { level: 3, total: 9, elite: 2, boss: 1, speed: 132.6, reaction: 0.072, fire: 0.525, aim: 0.014, path: 0.152, strafe: 0.95 }
];
challengeRows.forEach(function (expected) {
  var row = rules.getChallengeLevelConfig(expected.level);
  assert.strictEqual(row.enemyCount, 6);
  assert.strictEqual(row.enemyHealth, 100);
  assert.strictEqual(row.enemyDamage, 25);
  assert.strictEqual(row.totalUnits, expected.total);
  assert.strictEqual(row.normalEliteCount, expected.elite);
  assert.strictEqual(row.bossCount, expected.boss);
  near(row.enemySpeed, expected.speed);
  near(row.reactionTime, expected.reaction);
  near(row.fireCooldown, expected.fire);
  near(row.aimError, expected.aim);
  near(row.pathInterval, expected.path);
  near(row.strafeChance, expected.strafe);
});
assert.strictEqual(rules.getEliteStats(100, 25).health, 250);
var challengeBoss = rules.getBossStats(100, 25);
assert.strictEqual(challengeBoss.health, 800);
assert.strictEqual(challengeBoss.damage, 44);
assert.strictEqual(challengeBoss.shieldCharges, 2);
near(challengeBoss.radius, 31.05);
assert.strictEqual(challengeBoss.visualScale, 1.35);

// 无尽：层=环境，1–6 关同配置，每层成长，6 层封顶；第 9 层起数量封顶。
var endlessExpectations = [
  { level: 1, layer: 1, stage: 1, count: 4, health: 100, damage: 20, speed: 86.7, reaction: 0.261, fire: 1.5225, aim: 0.056, strafe: 0.62, total: 4 },
  { level: 2, layer: 1, stage: 2, count: 4, health: 100, damage: 20, total: 5 },
  { level: 3, layer: 1, stage: 3, count: 4, health: 100, damage: 20, total: 6 },
  { level: 6, layer: 1, stage: 6, count: 4, health: 100, damage: 20, total: 7 },
  { level: 7, layer: 2, stage: 1, count: 5, health: 115, damage: 25, speed: 91.8, reaction: 0.234, fire: 1.3797, aim: 0.04935, strafe: 0.668, total: 5 },
  { level: 13, layer: 3, stage: 1, count: 6, health: 130, damage: 30, speed: 96.9, reaction: 0.207, fire: 1.2369, aim: 0.0427, strafe: 0.716, total: 6 },
  { level: 19, layer: 4, stage: 1, count: 7, health: 145, damage: 35, speed: 102, reaction: 0.18, fire: 1.0941, aim: 0.03605, strafe: 0.764, total: 7 },
  { level: 25, layer: 5, stage: 1, count: 8, health: 160, damage: 40, speed: 107.1, reaction: 0.153, fire: 0.9513, aim: 0.0294, strafe: 0.812, total: 8 },
  { level: 31, layer: 6, stage: 1, count: 9, health: 175, damage: 45, speed: 112.2, reaction: 0.126, fire: 0.8085, aim: 0.02275, strafe: 0.86, total: 9 },
  { level: 36, layer: 6, stage: 6, count: 9, health: 175, damage: 45, total: 12 },
  { level: 37, layer: 7, stage: 1, count: 10, health: 190, damage: 50, total: 10 },
  { level: 49, layer: 9, stage: 1, count: 12, health: 220, damage: 60, total: 12 },
  { level: 61, layer: 11, stage: 1, count: 12, health: 250, damage: 70, total: 12 }
];
endlessExpectations.forEach(function (expected) {
  var row = rules.getEndlessLevelConfig(expected.level);
  assert.strictEqual(row.layer, expected.layer, "层 " + expected.level);
  assert.strictEqual(row.stage, expected.stage, "环境内关 " + expected.level);
  assert.strictEqual(row.enemyCount, expected.count);
  assert.strictEqual(row.enemyHealth, expected.health);
  assert.strictEqual(row.enemyDamage, expected.damage);
  assert.strictEqual(row.totalUnits, expected.total);
  if (expected.speed !== undefined) {
    near(row.enemySpeed, expected.speed);
    near(row.reactionTime, expected.reaction);
    near(row.fireCooldown, expected.fire);
    near(row.aimError, expected.aim);
    near(row.strafeChance, expected.strafe);
  }
});
assert.strictEqual(rules.getEndlessLevelConfig(6).environmentId, "futureTech");
assert.strictEqual(rules.getEndlessLevelConfig(7).environmentId, "ancientRuins");
assert.strictEqual(rules.getEndlessLevelConfig(31).environmentId, "frostOutpost");
assert.strictEqual(rules.getEndlessLevelConfig(37).environmentId, "futureTech");
assert.strictEqual(rules.getEndlessLevelConfig(31).enemySpeed, 112.2, "第 6 层起属性封顶");
assert.strictEqual(rules.getEndlessLevelConfig(37).enemySpeed, 112.2);
assert.strictEqual(rules.getEndlessLevelConfig(37).fireCooldown, 0.8085);
assert.strictEqual(rules.getEndlessLevelConfig(37).aimError, 0.02275);

// 每层精英/BOSS 配额：9 精英 = 5 普通精英 + 4 环境精英，再加 1 环境 BOSS。
assert.deepStrictEqual(rules.getEliteQuota(1), { normalElite: 0, environmentElite: 0, boss: 0 });
assert.deepStrictEqual(rules.getEliteQuota(2), { normalElite: 1, environmentElite: 0, boss: 0 });
assert.deepStrictEqual(rules.getEliteQuota(3), { normalElite: 1, environmentElite: 1, boss: 0 });
assert.deepStrictEqual(rules.getEliteQuota(6), { normalElite: 1, environmentElite: 1, boss: 1 });
var layerTotals = { normalElite: 0, environmentElite: 0, boss: 0 };
for (var stage = 1; stage <= 6; stage += 1) {
  var quota = rules.getEliteQuota(stage);
  layerTotals.normalElite += quota.normalElite;
  layerTotals.environmentElite += quota.environmentElite;
  layerTotals.boss += quota.boss;
}
assert.deepStrictEqual(layerTotals, { normalElite: 5, environmentElite: 4, boss: 1 });
assert.strictEqual(rules.getEndlessLevelConfig(6).totalUnits, 7, "第 1 层第 6 关：4 普通 + 普通精英 + 环境精英 + BOSS");
assert.strictEqual(rules.getEndlessLevelConfig(36).totalUnits, 12, "第 6 层第 6 关：9 普通 + 普通精英 + 环境精英 + BOSS");

// BOSS 派生值和阶段阈值。
var boss1 = rules.getBossStats(100, 20);
assert.strictEqual(boss1.health, 800);
assert.strictEqual(boss1.damage, 35);
var boss6 = rules.getBossStats(175, 45);
assert.strictEqual(boss6.health, 1400);
assert.strictEqual(boss6.damage, 79);
var boss9 = rules.getBossStats(220, 60);
assert.strictEqual(boss9.health, 1760);
assert.strictEqual(boss9.damage, 105);
assert.strictEqual(rules.getBossPhase(1), 1);
assert.strictEqual(rules.getBossPhase(0.66), 1, "恰好 66% 尚未进入装甲展开");
assert.strictEqual(rules.getBossPhase(0.659), 2);
assert.strictEqual(rules.getBossPhase(0.33), 2);
assert.strictEqual(rules.getBossPhase(0.329), 3);
assert.strictEqual(rules.getBossSkillCooldown(12, false), 12);
assert.strictEqual(rules.getBossSkillCooldown(12, true), 9);
assert.strictEqual(config.bossTank.skillCount, 3);
assert.strictEqual(config.bossTank.skillPool.length, 5);
assert.deepStrictEqual(config.bossTank.skillPool.slice().sort(), ["bombard", "charge", "emergencyShield", "laser", "volley"]);

// 精英弹射爆裂弹：成长伤害四舍五入与三层规格。
var bounceCases = [
  [20, 50, 30, 10],
  [25, 63, 38, 13],
  [30, 75, 45, 15],
  [45, 113, 68, 23],
  [60, 150, 90, 30]
];
bounceCases.forEach(function (row) {
  assert.strictEqual(rules.getBounceBulletStats(row[0], "large").damage, row[1]);
  assert.strictEqual(rules.getBounceBulletStats(row[0], "medium").damage, row[2]);
  assert.strictEqual(rules.getBounceBulletStats(row[0], "small").damage, row[3]);
});
assert.deepStrictEqual(
  { radius: rules.getBounceBulletStats(20, "large").radius, speed: rules.getBounceBulletStats(20, "large").speed, lifetime: rules.getBounceBulletStats(20, "large").lifetime },
  { radius: 26, speed: 260, lifetime: 6 }
);
assert.deepStrictEqual(
  { radius: rules.getBounceBulletStats(20, "medium").radius, speed: rules.getBounceBulletStats(20, "medium").speed, lifetime: rules.getBounceBulletStats(20, "medium").lifetime },
  { radius: 14, speed: 300, lifetime: 5 }
);
assert.deepStrictEqual(
  { radius: rules.getBounceBulletStats(20, "small").radius, speed: rules.getBounceBulletStats(20, "small").speed, lifetime: rules.getBounceBulletStats(20, "small").lifetime, wallBounces: rules.getBounceBulletStats(20, "small").wallBounces },
  { radius: 7, speed: 340, lifetime: 4, wallBounces: 1 }
);
assert.strictEqual(config.eliteTank.bounceBurst.splitCount, 8);
assert.deepStrictEqual(config.eliteTank.bounceBurst.perEliteMax, { large: 1, medium: 16, small: 64 });
assert.strictEqual(config.eliteTank.collisionRadius, 23);
assert.strictEqual(config.eliteTank.burstBulletCount, 16);
assert.strictEqual(config.eliteTank.maxActiveBurstBullets, 32);
assert.strictEqual(config.eliteTank.switchDelay, 2);

// 能量：上限、溢出浪费、消耗、受击/击杀口径。
assert.strictEqual(config.energy.max, 100);
assert.strictEqual(rules.getEnergyAfterGain(99, 10), 100);
assert.strictEqual(rules.getEnergyAfterGain(100, 20), 100);
assert.strictEqual(rules.getEnergyAfterGain(0, 10), 10);
assert.strictEqual(rules.getEnergyAfterGain(0, 2), 2);
assert.strictEqual(rules.getEnergyAfterGain(0, 20), 20);
assert.strictEqual(rules.getEnergyAfterGain(0, -5), 0);
assert.deepStrictEqual(rules.applyEnergyCost(59.5, 60), { ok: false, energy: 59.5, spent: 0 });
assert.deepStrictEqual(rules.applyEnergyCost(60, 60), { ok: true, energy: 0, spent: 60 });
assert.strictEqual(rules.getFieldSkillCost("mechanicalAscension", 100), 60);
assert.strictEqual(rules.getFieldSkillCost("undyingTotem", 100), 30);
assert.strictEqual(rules.getFieldSkillCost("trumpCard", 99), 10);
assert.strictEqual(rules.getFieldSkillCost("trumpCard", 100), 100);
assert.strictEqual(rules.getFieldSkillCost("voodooBullet", 100), 25);
assert.strictEqual(rules.getFieldSkillCost("paradiseMade", 100), 70);
assert.strictEqual(rules.getFieldSkillCost("bitterWinter", 100), 50);
assert.strictEqual(rules.getWinterFreezeState(0, false).speedMultiplier, 1);
assert.strictEqual(rules.getWinterFreezeState(1.5, false).progress, 0.5);
assert.strictEqual(rules.getWinterFreezeState(1.5, false).frozen, false);
assert.strictEqual(rules.getWinterFreezeState(3, false).frozen, true);
assert.strictEqual(rules.getWinterFreezeState(5, false).frozen, true);
assert.strictEqual(rules.getWinterFreezeState(10, false).speedMultiplier, 0.5);
assert.strictEqual(rules.getWinterFreezeState(15, false).done, true);
assert.strictEqual(rules.getWinterFreezeState(15, false).speedMultiplier, 1);
assert.strictEqual(rules.getWinterFreezeState(3, true).totalDuration, 7.5, "BOSS 控制时间减半");
assert.strictEqual(rules.getWinterFreezeState(2, true).frozen, true);
assert.strictEqual(rules.getWinterFreezeState(3, true).frozen, false);
assert.strictEqual(rules.getWinterFreezeState(4, true).frozen, false);

// 得分：墙 0 / 能量罐 1 / 普通 3 / 炮台 4 / 精英 8 / BOSS 30。
assert.strictEqual(rules.getScoreForKill("wall"), 0);
assert.strictEqual(rules.getScoreForKill("energyCan"), 1);
assert.strictEqual(rules.getScoreForKill("normal"), 3);
assert.strictEqual(rules.getScoreForKill("turret"), 4);
assert.strictEqual(rules.getScoreForKill("elite"), 8);
assert.strictEqual(rules.getScoreForKill("boss"), 30);
assert.strictEqual(rules.getScoreForKill("drone"), 0);
assert.strictEqual(rules.getScoreForKill("normal", { revived: true }), 0);

// 各模式零件。
assert.strictEqual(rules.getPartsReward("normal", 500, false), 0);
assert.strictEqual(rules.getPartsReward("normal", 500, true), 53);
assert.strictEqual(rules.getPartsReward("normal", 49, true), 7);
assert.strictEqual(rules.getPartsReward("challenge", 99999, true), 300, "挑战零件与分数脱钩");
assert.strictEqual(rules.getPartsReward("challenge", 0, true), 300);
assert.strictEqual(rules.getPartsReward("challenge", 99999, false), 0);
assert.strictEqual(rules.getPartsReward("challenge", 0, false, { retainFailedRewards: true, stagesCleared: 2 }), 60);
assert.strictEqual(rules.getPartsReward("brave", 99999, true, { stagesCleared: 3 }), 18);
assert.strictEqual(rules.getPartsReward("brave", 99999, false), 0);
assert.strictEqual(rules.getPartsReward("endless", 0, true, { stagesCleared: 6 }), 10);
assert.strictEqual(rules.getPartsReward("endless", 0, true, { stagesCleared: 7 }), 11);
assert.strictEqual(rules.getPartsReward("endless", 199, true, { stagesCleared: 0 }), 0);
assert.strictEqual(rules.getPartsReward("endless", 200, true, { stagesCleared: 0 }), 1);
assert.strictEqual(rules.getPartsReward("endless", 500, true, { stagesCleared: 6 }), 12);
assert.strictEqual(rules.getPartsReward("endless", 500, true, { stagesCleared: 6, includeScoreParts: false }), 10,
  "无尽过关时先只发每关/环境基础零件，分数/200 留到整轮结束");
assert.strictEqual(rules.getPartsReward("blast", 999, false), 0);
assert.strictEqual(rules.getPartsReward("blast", 999, true), 9);
assert.strictEqual(rules.getPartsReward("blast", 999, false, { outcome: "extracted" }), 9);
assert.strictEqual(rules.getPartsReward("stealth", 500, true, { underlyingMode: "normal" }), 53);
assert.strictEqual(rules.getPartsReward("stealth", 0, false, { underlyingMode: "challenge", stagesCleared: 1 }), 10);
assert.strictEqual(rules.getPartsReward("endless", 1000, false), 5);
assert.strictEqual(rules.getPartsReward("unknown", 1000, true), 0);
assert.strictEqual(rules.sumEndlessStageRewards(12), 20, "两个环境：10×1 + 2×5");
assert.strictEqual(rules.sumChallengeRewards(3), 300);
assert.strictEqual(rules.sumBraveRewards(3), 18);

// 环境与场地技能解锁：一开始都没有，只有对应环境才自动生效。
assert.deepStrictEqual(rules.normalizeUnlockedFieldSkills(null), {
  mechanicalAscension: false, undyingTotem: false, trumpCard: false,
  voodooBullet: false, paradiseMade: false, bitterWinter: false
});
var unlocked = rules.normalizeUnlockedFieldSkills({ mechanicalAscension: true, trumpCard: true });
assert.strictEqual(rules.getActiveFieldSkillId("futureTech", unlocked), "mechanicalAscension");
assert.strictEqual(rules.getActiveFieldSkillId("ancientRuins", unlocked), null);
assert.strictEqual(rules.getActiveFieldSkillId("darkTunnel", unlocked), "trumpCard");
assert.strictEqual(rules.getActiveFieldSkillId("futureTech", null), null);

// 六个环境与六个场地技能一一对应。
var skillEnvironmentPairs = {
  futureTech: "mechanicalAscension",
  ancientRuins: "undyingTotem",
  darkTunnel: "trumpCard",
  forbiddenLab: "voodooBullet",
  cloudOcean: "paradiseMade",
  frostOutpost: "bitterWinter"
};
Object.keys(skillEnvironmentPairs).forEach(function (environmentId) {
  var environment = rules.getEnvironment(environmentId);
  assert.ok(environment);
  assert.strictEqual(environment.skillId, skillEnvironmentPairs[environmentId]);
  assert.strictEqual(config.fieldSkills[environment.skillId].environmentId, environmentId);
});

// M2：机关数据表与环境变体占位也走冻结配置/纯函数。
assert.strictEqual(config.energyCans.energyGain, 20);
assert.strictEqual(config.energyCans.score, 1);
assert.strictEqual(rules.getTrapDefinition("electromagneticField").destructible, false);
assert.strictEqual(rules.getTrapDefinition("highVoltageCapacitor").destructible, true);
assert.strictEqual(rules.getTrapDefinition("not-a-trap"), null);
assert.strictEqual(rules.getPercentDamage(125, 0.2), 25);
assert.strictEqual(rules.getPercentDamage(125, 0.08), 10);
assert.strictEqual(rules.getPercentDamage(0, 0.2), 0);
Object.keys(skillEnvironmentPairs).forEach(function (environmentId) {
  var variants = config.environmentVariants[environmentId];
  assert.ok(variants.eliteVariants.length >= 2 && variants.eliteVariants.length <= 3);
  assert.strictEqual(variants.boss.status, "active");
  assert.ok(variants.boss.activeSkill && variants.boss.activeSkill.id);
  assert.ok(variants.boss.affixes.length >= 2);
  assert.strictEqual(rules.getEnvironmentVariant(environmentId, "boss").id, variants.boss.id);
  assert.strictEqual(rules.getEnvironmentVariant(environmentId, "elite", 0).status, "active");
  assert.ok(rules.getEnvironmentVariant(environmentId, "elite", 0).activeSkill);
});

// 2027-01-02：无尽环境顺序按局洗牌（落地《无尽重装-开工单》待定项）。
var baseOrder = config.endlessEnvironmentOrder;
var orderSameA = rules.shuffledEndlessEnvironmentOrder(20270102);
var orderSameB = rules.shuffledEndlessEnvironmentOrder(20270102);
assert.deepStrictEqual(orderSameA, orderSameB, "同种子 → 同顺序");
assert.deepStrictEqual(orderSameA.slice().sort(), baseOrder.slice().sort(), "洗牌是六环境的一个排列");
assert.notStrictEqual(orderSameA, baseOrder, "返回副本，不返回原数组");
assert.deepStrictEqual(rules.shuffledEndlessEnvironmentOrder(undefined), baseOrder, "种子缺失 → 固定顺序副本（稳定兜底）");
assert.deepStrictEqual(rules.shuffledEndlessEnvironmentOrder("abc"), baseOrder, "非法种子 → 固定顺序副本");
assert.notDeepStrictEqual(rules.shuffledEndlessEnvironmentOrder(1), rules.shuffledEndlessEnvironmentOrder(2), "不同种子 → 不同顺序");
// 自定义顺序下的层映射：层 = ⌊(关-1)/6⌋+1，环境 = order[(层-1) % 6]
assert.strictEqual(rules.getEndlessEnvironmentId(1, orderSameA), orderSameA[0], "第 1 层用洗牌顺序首位");
assert.strictEqual(rules.getEndlessEnvironmentId(7, orderSameA), orderSameA[1], "第 2 层用洗牌顺序次位");
assert.strictEqual(rules.getEndlessEnvironmentId(37, orderSameA), orderSameA[0], "第 37 关回到第 1 层循环");

console.log("Rework rules tests: PASS");
