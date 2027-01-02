"use strict";

// T4 环境 BOSS（2026-12-25）：6 个专属主动技能 + 各 2 个通用技能；仅无尽启用。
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

function createGame(mode, level) {
  Object.keys(storage).forEach(function (key) { delete storage[key]; });
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { x: 900, y: 450, down: false, pressed: false, inside: false },
    isDown: function () { return false; }, reset: function () {}, setCamera: function () {}
  };
  var game = new TankGame.Game(canvas, input);
  game.setMode(mode || "endless");
  // 2027-01-02：环境顺序按本局种子洗牌；测试固定为默认固定顺序（洗牌由 rework-rules 单测覆盖），
  // 保持「第 6 关 = futureTech、第 12 关 = ancientRuins」等环境相关断言的确定性。
  game.endlessEnvironmentOrder = TankGame.ReworkConfig.endlessEnvironmentOrder.slice();
  if ((mode || "endless") === "endless" || (mode || "endless") === "blast") { game.endlessLevel = level || 1; }
  if ((mode || "endless") === "challenge") { game.challengeLevel = level || 3; }
  game.resetWorld(false);
  game.state = Config.states.PLAYING;
  return game;
}

function prepareBossFight(game) {
  game.worldMap.obstacles = [];
  game.worldMap.obstacleGrid = Array.from({ length: TankGame.Map.rows }, function () { return []; });
  game.worldMap._obstacleGridCount = 0;
  game.enemyBase = null;
  game.worldMap.enemyBase = null;
  game.enemies = game.enemies.filter(function (enemy) { return enemy.isBoss; });
  game.bullets = [];
  game.enemyHazards = [];
  game.enemySkillFx = [];
  game.player.health = 125;
  game.player.maxHealth = 125;
  game.player.alive = true;
  game.player.invulnerable = 0;
  game.player.levelShield = false;
  game.player.shieldCharges = 0;
  game.player.shieldTimer = 0;
  game.player.emShieldCharges = 0;
  game.player.blueShieldActive = false;
  game.player.slowTimer = 0;
  game.player.slowMultiplier = 1;
  game.player.frontShieldCharges = 0;
  return game.findLevelBoss();
}

// ---------------------------------------------------------------- 配置 + 无尽实例
var bossCases = [
  { level: 6, environmentId: "futureTech", id: "futureTech.boss", label: "天穹主机", skillId: "futureTech.boss.skyStorm", type: "electromagneticStorm" },
  { level: 12, environmentId: "ancientRuins", id: "ancientRuins.boss", label: "遗迹巨像", skillId: "ancientRuins.boss.rocks", type: "fallingRocks" },
  { level: 18, environmentId: "darkTunnel", id: "darkTunnel.boss", label: "掘进巨兽", skillId: "darkTunnel.boss.gas", type: "gasEruption" },
  { level: 24, environmentId: "forbiddenLab", id: "forbiddenLab.boss", label: "酸蚀母体", skillId: "forbiddenLab.boss.acid", type: "acidBarrage" },
  { level: 30, environmentId: "cloudOcean", id: "cloudOcean.boss", label: "雷鲸", skillId: "cloudOcean.boss.thunder", type: "chainLightning" },
  { level: 36, environmentId: "frostOutpost", id: "frostOutpost.boss", label: "冰河暴君", skillId: "frostOutpost.boss.ice", type: "iceRain" }
];
bossCases.forEach(function (testCase) {
  var definition = Rework.environmentVariants[testCase.environmentId].boss;
  assert.strictEqual(definition.id, testCase.id);
  assert.strictEqual(definition.label, testCase.label);
  assert.strictEqual(definition.status, "active");
  assert.ok(definition.activeSkill && definition.activeSkill.id === testCase.skillId && definition.activeSkill.type === testCase.type);
  assert.ok(definition.affixes.length >= 2, "affixes 已填实");
  assert.strictEqual(definition.generalSkills.length, 2);
  assert.ok(definition.generalSkills.every(function (id) { return Rework.bossTank.skillPool.indexOf(id) !== -1; }));

  var game = createGame("endless", testCase.level);
  var boss = game.findLevelBoss();
  assert.ok(boss, testCase.id + " 出现在对应无尽 BOSS 关");
  assert.strictEqual(boss.variantId, testCase.id);
  assert.strictEqual(boss.variantStatus, "active");
  assert.strictEqual(boss.boss_skills.length, 3);
  assert.strictEqual(boss.boss_skills[0], testCase.skillId, "专属技能进入现有 BOSS 技能轮转");
  assert.strictEqual(new Set(boss.boss_skills).size, 3);
  assert.ok(boss.boss_skills.slice(1).every(function (id) { return Rework.bossTank.skillPool.indexOf(id) !== -1; }), "另外两个来自现有通用技能池");
  assert.strictEqual(Object.keys(boss.skill_states).length, 3);
  assert.strictEqual(boss.bossShieldCharges, 2, "保留通用 BOSS 护盾框架");
  assert.strictEqual(boss.bossPhase, 1, "保留通用 BOSS 阶段框架");
  assert.ok(game.getBossSkillConfig(testCase.skillId), "专属技能配置可被 BOSS 调度器读取");
});

// 仅无尽：挑战 / 勇者 / 爆破 BOSS 保持通用单位与通用三技能。
[["challenge", 3], ["brave", 1], ["blast", 6]].forEach(function (entry) {
  var game = createGame(entry[0], entry[1]);
  var boss = game.findLevelBoss();
  assert.ok(boss, entry[0] + " BOSS 仍存在");
  assert.strictEqual(boss.variantId, undefined, entry[0] + " 不使用环境 BOSS 变体");
  assert.strictEqual(boss.boss_skills.length, 3);
  assert.ok(boss.boss_skills.every(function (id) { return Rework.bossTank.skillPool.indexOf(id) !== -1; }), entry[0] + " 保持通用技能池");
});

// ---------------------------------------------------------------- 1 天穹主机 · 电磁风暴
var game = createGame("endless", 6);
var boss = prepareBossFight(game);
var skill = Rework.environmentVariants.futureTech.boss.activeSkill;
assert.strictEqual(game.startBossSkill(boss, skill.id), true);
assert.strictEqual(game.enemyHazards.length, 2, "玩家附近 2 个电磁圈");
assert.ok(game.enemyHazards.every(function (h) { return h.type === "emStorm" && h.radius === 150 && h.duration === 3 && h.delay === 1 && h.tickInterval === 0.5 && h.damage === 2 && h.slowMultiplier === 0.8; }));
game.updateActiveBossSkill(boss, skill.warning + 0.01);
assert.strictEqual(boss.active_skill, null);
assert.strictEqual(boss.skill_states[skill.id].state, "cooldown");
game.updateEnemyHazards(skill.warning + 0.01);
assert.strictEqual(game.player.health, 125, "1 秒预警期间不受伤");
game.updateEnemyHazards(0.5);
assert.strictEqual(game.player.health, 123, "电磁风暴每 0.5 秒 2 伤害");
assert.ok(Math.abs(game.player.slowMultiplier - 0.8) < 0.000001, "减速 20%");
game.updateEnemyHazards(3);
assert.strictEqual(game.player.health, 113, "3 秒持续共 6 跳 ×2 = 12 伤害");
assert.strictEqual(game.enemyHazards.length, 0);

// ---------------------------------------------------------------- 2 遗迹巨像 · 落石阵
game = createGame("endless", 12);
boss = prepareBossFight(game);
skill = Rework.environmentVariants.ancientRuins.boss.activeSkill;
assert.strictEqual(game.startBossSkill(boss, skill.id), true);
assert.strictEqual(game.enemyHazards.length, 3, "3 个落石圈");
assert.ok(game.enemyHazards.every(function (h) { return h.type === "fallingRock" && h.radius === 100 && h.damage === 20 && h.delay === 1 && h.once; }));
game.updateActiveBossSkill(boss, 1.01);
game.updateEnemyHazards(1.01);
assert.strictEqual(game.player.health, 105, "落石命中 20 伤害");
assert.strictEqual(game.enemyHazards.length, 0, "一次性落石全部结算");

// ---------------------------------------------------------------- 3 掘进巨兽 · 毒气喷发
game = createGame("endless", 18);
boss = prepareBossFight(game);
skill = Rework.environmentVariants.darkTunnel.boss.activeSkill;
assert.strictEqual(game.startBossSkill(boss, skill.id), true);
assert.strictEqual(game.enemyHazards.length, 3, "玩家周围 3 团毒气");
assert.ok(game.enemyHazards.every(function (h) { return h.type === "gasEruption" && h.radius === 95 && h.duration === 4 && h.damage === 2 && h.delay === 0.8 && h.tickInterval === 0.5; }));
game.updateActiveBossSkill(boss, 0.81);
game.updateEnemyHazards(0.81);
assert.strictEqual(game.player.health, 125);
game.updateEnemyHazards(0.5);
assert.strictEqual(game.player.health, 123, "毒气每 0.5 秒 2 伤害");
game.updateEnemyHazards(4);
assert.strictEqual(game.player.health, 109, "4 秒持续共 8 跳 ×2 = 16 伤害");
assert.strictEqual(game.enemyHazards.length, 0);

// ---------------------------------------------------------------- 4 酸蚀母体 · 酸液弹幕
game = createGame("endless", 24);
boss = prepareBossFight(game);
skill = Rework.environmentVariants.forbiddenLab.boss.activeSkill;
game.player.x = boss.x + 100;
game.player.y = boss.y;
assert.strictEqual(game.startBossSkill(boss, skill.id), true);
assert.strictEqual(game.bullets.length, 0, "预警阶段尚未发射");
game.updateActiveBossSkill(boss, skill.warning + 0.01);
var acidShots = game.bullets.filter(function (bullet) { return bullet.bossAcidShot; });
assert.strictEqual(acidShots.length, 5, "5 发扇形酸弹");
assert.ok(acidShots.every(function (bullet) { return bullet.damage === 12 && bullet.speed === 430 && bullet.radius === 8 && bullet.slowMultiplier === 0.75 && bullet.slowDuration === 2; }));
assert.ok(acidShots[0].angle < acidShots[2].angle && acidShots[2].angle < acidShots[4].angle, "扇形展开");
var centerAcid = acidShots[2];
game.updateBullet(centerAcid, 0.1);
assert.strictEqual(game.player.health, 113, "酸弹命中 12 伤害");
assert.ok(Math.abs(game.player.slowMultiplier - 0.75) < 0.000001, "酸弹减速 25%");
assert.ok(Math.abs(game.player.slowTimer - 2) < 0.000001, "酸弹减速持续 2 秒");

// ---------------------------------------------------------------- 5 雷鲸 · 连环雷暴
game = createGame("endless", 30);
boss = prepareBossFight(game);
skill = Rework.environmentVariants.cloudOcean.boss.activeSkill;
assert.strictEqual(game.startBossSkill(boss, skill.id), true);
assert.strictEqual(game.enemyHazards.length, 5, "5 道落雷");
assert.ok(game.enemyHazards.every(function (h) { return h.type === "lightningStrike" && h.radius === 80 && h.damage === 18 && h.once; }));
assert.strictEqual(game.enemyHazards[0].delay, 1);
assert.ok(game.enemyHazards[4].delay > game.enemyHazards[1].delay, "连环落雷依次延迟");
game.updateActiveBossSkill(boss, 1.01);
game.updateEnemyHazards(1.01);
assert.strictEqual(game.player.health, 107, "第一道落雷 18 伤害");
assert.strictEqual(game.enemyHazards.length, 4, "后续落雷仍在连环预警中");
game.updateEnemyHazards(1.2);
assert.strictEqual(game.player.health, 107, "玩家在原位时后续落点不命中");

// ---------------------------------------------------------------- 6 冰河暴君 · 冰锥雨
game = createGame("endless", 36);
boss = prepareBossFight(game);
skill = Rework.environmentVariants.frostOutpost.boss.activeSkill;
assert.strictEqual(game.startBossSkill(boss, skill.id), true);
assert.strictEqual(game.enemyHazards.length, 6, "玩家周围 6 枚冰锥");
assert.ok(game.enemyHazards.every(function (h) { return h.type === "iceRain" && h.radius === 52 && h.damage === 15 && h.slowMultiplier === 0.6 && h.slowDuration === 2 && h.once; }));
game.updateActiveBossSkill(boss, 1.01);
game.updateEnemyHazards(1.01);
assert.strictEqual(game.player.health, 110, "冰锥命中 15 伤害");
assert.ok(Math.abs(game.player.slowMultiplier - 0.6) < 0.000001, "冰锥减速 40%");
assert.ok(Math.abs(game.player.slowTimer - 2) < 0.000001, "冰锥减速持续 2 秒");
assert.strictEqual(game.enemyHazards.length, 5);

console.log("Environment boss variant tests: PASS");
