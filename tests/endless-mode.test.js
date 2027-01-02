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

function createGame() {
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { down: false, inside: false, pressed: false, x: 0, y: 0 },
    isDown: function () { return false; },
    reset: function () {},
    setCamera: function () {}
  };
  return new TankGame.Game(canvas, input);
}

function near(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < 0.000001, (message || "数值不符") + "：" + actual + " vs " + expected);
}

function reward(id) {
  return TankGame.Config.endlessRewards.base.concat(TankGame.Config.endlessRewards.permanent)
    .find(function (item) { return item.id === id; });
}

function setLevel(game, level) {
  game.endlessLevel = level;
  game.resetWorld(true);
  game.state = TankGame.Config.states.PLAYING;
}

function quotaEnemies(game) {
  return game.enemies.filter(function (enemy) {
    return ["baseGuard", "baseMinion", "baseTurret", "baseGarrison", "suicideCar", "engineer", "repairTruck"].indexOf(enemy.spawnRole) === -1;
  });
}

function assertNormals(game, count, health, damage, speed, reaction, fire, aim, strafe) {
  var normals = game.enemies.filter(function (enemy) { return enemy.spawnRole === "normal"; });
  assert.strictEqual(normals.length, count);
  normals.forEach(function (enemy) {
    assert.strictEqual(enemy.health, health);
    assert.strictEqual(enemy.maxHealth, health);
    assert.strictEqual(enemy.bulletDamage, damage);
    assert.strictEqual(enemy.radius, 23);
    if (speed !== undefined) {
      near(enemy.mode.enemySpeed, speed);
      near(enemy.mode.reactionTime, reaction);
      near(enemy.mode.fireCooldown, fire);
      near(enemy.mode.aimError, aim);
      near(enemy.mode.strafeChance, strafe);
    }
  });
  return normals;
}

// 开局：第 1 层第 1 关，4 个普通敌坦；不再进旧 FIELD_ROLL，也不再随机塞炮台。
var game = createGame();
game.setMode("endless");
game.start();
// 2027-01-02：无尽环境顺序按本局种子洗牌——先验证洗牌性质，再固定为默认固定顺序，
// 保持后续「未来科技城堡 / 第 2 层古老遗迹」等环境相关断言的确定性（洗牌行为由 rework-rules 单测覆盖）。
var shuffledOrder = game.endlessEnvironmentOrder;
assert.ok(Array.isArray(shuffledOrder) && shuffledOrder.length === TankGame.ReworkConfig.endlessEnvironmentOrder.length,
  "环境顺序是六环境的洗牌数组");
assert.deepStrictEqual(shuffledOrder.slice().sort(), TankGame.ReworkConfig.endlessEnvironmentOrder.slice().sort(),
  "洗牌是六环境的一个排列");
game.resetWorld(true);
assert.strictEqual(game.endlessEnvironmentOrder, shuffledOrder, "同局内顺序稳定不重洗");
game.endlessEnvironmentOrder = TankGame.ReworkConfig.endlessEnvironmentOrder.slice();
game.resetWorld(true);
assert.strictEqual(game.selectedMode, "endless");
assert.strictEqual(game.state, TankGame.Config.states.COUNTDOWN);
assert.strictEqual(game.lives, 1);
assert.strictEqual(game.player.maxHealth, 125);
assert.strictEqual(game.player.health, 125);
assert.strictEqual(game.player.bulletDamage, 30);
assert.strictEqual(quotaEnemies(game).length, 4);
assert.strictEqual(quotaEnemies(game).filter(function (enemy) { return enemy.isElite || enemy.isBoss || enemy.isTurret; }).length, 0);
assert.ok(game.enemyBase && game.enemyBase.alive, "无尽每关有敌人基地");
assert.strictEqual(game.enemies.filter(function (enemy) { return enemy.spawnRole === "baseGuard"; }).length, 1, "基地开局自带 1 个守卫");
assert.strictEqual(game.enemies.filter(function (enemy) { return enemy.spawnRole === "baseTurret"; }).length, 3, "未来科技城堡有 2 座门炮塔 + 1 座内院炮塔");
assertNormals(game, 4, 100, 20, 86.7, 0.261, 1.5225, 0.056, 0.62);
assert.strictEqual(game.activeEnvironmentId, "futureTech");
assert.strictEqual(game.endlessFieldSkill, null, "开局没有场地技能，必须永久解锁");
assert.strictEqual(game.getFieldSkillLabel(), "--");
assert.strictEqual(game.fieldEnergy, 0);
assert.strictEqual(game.fieldSite, null, "旧 3×3 场地站点已移除");
assert.strictEqual(game.getEndlessRewardAmount("maxHealth", 1), 18);
assert.strictEqual(game.getEndlessRewardAmount("attack", 1), 8);

// 能量：上限 100、每 10s +1%、击破 +10%、受击 +2%、能量罐 +20%/+1 分。
game.state = TankGame.Config.states.PLAYING;
game.fieldEnergy = 0;
game.updateFieldSkills(10.01);
assert.strictEqual(game.fieldEnergy, 1);
game.addEnergy(50);
assert.strictEqual(game.fieldEnergy, 51);
game.addEnergy(100);
assert.strictEqual(game.fieldEnergy, 100, "超出上限浪费");
game.fieldEnergy = 0;
var healthBeforeHit = game.player.health;
assert.strictEqual(game.damagePlayerFromSpecial(5, game.player.x - 80, game.player.y), true);
assert.strictEqual(game.player.health, healthBeforeHit - 5);
assert.strictEqual(game.fieldEnergy, 2, "直接受击 +2%");
game.registerPlayerDamage(false);
assert.strictEqual(game.fieldEnergy, 2, "持续伤害不触发受击回能");
var energyTarget = TankGame.Entities.createTank(300, 300, "enemy");
energyTarget.health = 1; energyTarget.maxHealth = 1; energyTarget.bulletDamage = 20;
game.registerEnemyKill(energyTarget);
assert.strictEqual(game.score, 3, "普通坦克 +3 分");
assert.strictEqual(game.fieldEnergy, 12, "击破 +10%");
var canScore = game.score;
game.collectEnergyCan({ x: game.player.x, y: game.player.y });
assert.strictEqual(game.fieldEnergy, 32, "能量罐 +20%");
assert.strictEqual(game.score, canScore + 1, "能量罐 +1 分");
game.fieldEnergy = 95;
game.collectEnergyCan({ x: game.player.x, y: game.player.y });
assert.strictEqual(game.fieldEnergy, 100);

// 跨关保留：同一环境内进入下一关能量不清零；旧 3×3/十关重抽不恢复。
game.unlockFieldSkill("mechanicalAscension");
assert.strictEqual(game.getFieldSkillLabel(), "机械飞升");
game.state = TankGame.Config.states.PLAYING;
game.fieldEnergy = 50;
game.score = 0;
game.completeLevel();
assert.strictEqual(game.state, TankGame.Config.states.REWARD);
assert.strictEqual(game.rewardLevel, 1);
assert.strictEqual(game.partsTotalReward, 1, "第 1 关通过 +1 零件，不加旧过关分");
assert.strictEqual(game.score, 0, "过关分已取消");
game.rewardOptions = [reward("maxHealth")];
game.chooseEndlessReward(0);
assert.strictEqual(game.state, TankGame.Config.states.COUNTDOWN);
assert.strictEqual(game.endlessLevel, 2);
assert.strictEqual(game.endlessBaseStats.maxHealth, 143);
assert.strictEqual(game.player.maxHealth, 143);
assert.strictEqual(game.player.health, 143);
assert.strictEqual(game.activeEnvironmentId, "futureTech");
assert.strictEqual(game.fieldEnergy, 50, "同环境跨关能量保留");
assert.strictEqual(game.endlessFieldSkill, "mechanicalAscension");

// 各层实际生成值：第 2 层起成长，6 层封顶，9 层起数量封顶。
setLevel(game, 7);
assert.strictEqual(game.activeEnvironmentId, "ancientRuins");
assert.strictEqual(game.fieldEnergy, 0, "换环境能量清零");
assert.strictEqual(quotaEnemies(game).length, 5);
assertNormals(game, 5, 115, 25, 91.8, 0.234, 1.3797, 0.04935, 0.668);
setLevel(game, 13);
assert.strictEqual(quotaEnemies(game).length, 6);
assertNormals(game, 6, 130, 30, 96.9, 0.207, 1.2369, 0.0427, 0.716);
setLevel(game, 31);
assert.strictEqual(quotaEnemies(game).length, 9);
assertNormals(game, 9, 175, 45, 112.2, 0.126, 0.8085, 0.02275, 0.86);
setLevel(game, 37);
assert.strictEqual(quotaEnemies(game).length, 10);
assertNormals(game, 10, 190, 50, 112.2, 0.126, 0.8085, 0.02275, 0.86);
setLevel(game, 49);
assert.strictEqual(quotaEnemies(game).length, 12);
assertNormals(game, 12, 220, 60, 112.2, 0.126, 0.8085, 0.02275, 0.86);

// 每层配额：第 1 关无额外单位；第 2 关普通精英；第 3–5 关普通+环境精英；第 6 关再加环境 BOSS。
setLevel(game, 2);
assert.strictEqual(quotaEnemies(game).length, 5);
assert.strictEqual(game.enemies.filter(function (enemy) { return enemy.isElite; }).length, 1);
assert.strictEqual(game.enemies.find(function (enemy) { return enemy.isElite; }).eliteVariant, "normal");
setLevel(game, 3);
assert.strictEqual(quotaEnemies(game).length, 6);
var normalElite = game.enemies.find(function (enemy) { return enemy.spawnRole === "normalElite"; });
var environmentElite = game.enemies.find(function (enemy) { return enemy.spawnRole === "environmentElite"; });
assert.ok(normalElite && environmentElite, "普通精英和环境精英同场");
assert.strictEqual(normalElite.eliteVariant, "normal");
assert.strictEqual(environmentElite.eliteVariant, "environment");
assert.strictEqual(environmentElite.environmentId, game.activeEnvironmentId);
[normalElite, environmentElite].forEach(function (elite) {
  assert.strictEqual(elite.health, 250);
  assert.strictEqual(elite.maxHealth, 250);
  assert.strictEqual(elite.bulletDamage, 20);
  assert.strictEqual(elite.radius, 23);
  assert.strictEqual(elite.visualScale, 1.1);
  assert.strictEqual(elite.mode.enemySpeed, normalElite.mode.enemySpeed);
  assert.strictEqual(elite.mode.fireCooldown, normalElite.mode.fireCooldown);
  assert.strictEqual(elite.eliteState, "idle");
});
setLevel(game, 6);
assert.strictEqual(quotaEnemies(game).length, 7);
assert.strictEqual(game.enemies.filter(function (enemy) { return enemy.isElite; }).length, 2);
var boss = game.findLevelBoss();
assert.ok(boss instanceof TankGame.Entities.BossEnemy);
assert.strictEqual(boss.health, 800);
assert.strictEqual(boss.maxHealth, 800);
assert.strictEqual(boss.bulletDamage, 35);
assert.strictEqual(boss.bossShieldCharges, 2);
assert.strictEqual(boss.radius, 31.05);
assert.strictEqual(boss.visualScale, 1.35);
assert.strictEqual(boss.boss_skills.length, 3);
assert.strictEqual(new Set(boss.boss_skills).size, 3);
var bossVariant = TankGame.ReworkRules.getEnvironmentVariant(game.activeEnvironmentId, "boss");
assert.strictEqual(boss.boss_skills[0], bossVariant.activeSkill.id, "环境 BOSS 专属技能占第一个轮转槽");
assert.ok(boss.boss_skills.slice(1).every(function (skill) { return TankGame.ReworkConfig.bossTank.skillPool.indexOf(skill) !== -1; }), "其余两个来自通用技能池");
assert.strictEqual(game.worldMap.isBossMap, true);
setLevel(game, 36);
assert.strictEqual(quotaEnemies(game).length, 12, "第 6 层第 6 关：9 普通 + 2 精英 + BOSS");
var layerSixBoss = game.findLevelBoss();
assert.strictEqual(layerSixBoss.health, 1400);
assert.strictEqual(layerSixBoss.bulletDamage, 79);
assert.strictEqual(layerSixBoss.bossShieldCharges, 2);

// 精英：HP×2.5、伤害×1、环形齐射 16 发 ×25%、608 速、场上最多 32 发。
setLevel(game, 3);
var elite = game.enemies.find(function (enemy) { return enemy.spawnRole === "normalElite"; });
game.bullets = [];
elite.burstTimer = 0.01;
game.updateEliteEnemies(0.02);
assert.strictEqual(game.bullets.length, 16);
assert.ok(game.bullets.every(function (bullet) {
  return bullet.eliteBurst && bullet.team === "enemy" && bullet.damage === 5 && bullet.speed === 608 && bullet.sourceEnemy === elite;
}));
for (var burstIndex = 0; burstIndex < 16; burstIndex += 1) {
  near(game.bullets[burstIndex].angle, Math.PI * 2 * burstIndex / 16);
}
game.bullets = Array.from({ length: 28 }, function () {
  var bullet = TankGame.Entities.createBullet(0, 0, 0, "enemy");
  bullet.eliteBurst = true;
  return bullet;
});
game.spawnEliteBurst(elite);
assert.strictEqual(game.bullets.length, 28, "加入后超过 32 发则本次不发射");

// 首次低于 60% 血量：2s 空挡（不移动/不攻击、齐射与爆裂弹计时暂停），随后 50/50 切换武器。
game.bullets = [];
elite.health = elite.maxHealth * 0.59;
elite.burstTimer = 5;
elite.bounceTimer = 20;
game.updateEliteEnemies(0.01);
assert.strictEqual(elite.eliteSwitchTriggered, true);
assert.ok(Math.abs(elite.eliteSwitchDelay - 1.99) < 0.000001);
assert.strictEqual(elite.specialMovementLocked, true);
assert.strictEqual(elite.burstTimer, 5, "空挡期间齐射计时暂停");
assert.strictEqual(elite.bounceTimer, 20, "空挡期间爆裂弹计时暂停");
var lockedX = elite.x;
var lockedY = elite.y;
TankGame.AI.updateEnemy(game, elite, 1.5);
assert.strictEqual(elite.x, lockedX);
assert.strictEqual(elite.y, lockedY);
assert.strictEqual(game.bullets.length, 0);
var originalRandom = Math.random;
Math.random = function () { return 0.1; };
game.updateEliteEnemies(2.01);
Math.random = originalRandom;
assert.strictEqual(elite.eliteSwitchDelay, 0);
assert.strictEqual(elite.eliteWeapon, "bomb");
assert.strictEqual(elite.specialMovementLocked, false);
game.bullets = [];
elite.turretAngle = 0;
game.fire(elite);
assert.strictEqual(game.bullets.length, 1);
var eliteBomb = game.bullets[0];
assert.strictEqual(eliteBomb.eliteBomb, true);
assert.strictEqual(eliteBomb.bossBomb, true);
assert.strictEqual(eliteBomb.speed, 440);
assert.strictEqual(eliteBomb.explosionRadius, 90);
assert.strictEqual(eliteBomb.damage, 25);

elite.eliteWeapon = "mortar";
elite.x = 500; elite.y = 450;
game.player.x = 800; game.player.y = 450;
game.player.alive = true;
game.bullets = [];
game.mortarWarnings = [];
game.fire(elite);
assert.strictEqual(game.mortarWarnings.length, 1);
var eliteWarning = game.mortarWarnings[0];
assert.strictEqual(eliteWarning.radius, 90);
assert.strictEqual(eliteWarning.explosionRadius, 100);
assert.strictEqual(eliteWarning.damage, 25);
assert.strictEqual(eliteWarning.flightSpeed, 440);
assert.strictEqual(eliteWarning.timer, 0.7);
game.updateMortarWarnings(0.7);
assert.strictEqual(game.bullets.length, 1);
var eliteMortar = game.bullets[0];
near(eliteMortar.flightDuration, Math.hypot(eliteWarning.x - eliteMortar.startX, eliteWarning.y - eliteMortar.startY) / 440, 0.001);

// 弹射爆裂弹：1→8→8 分裂、成长伤害、寿命/半径/速度与单精英 + 全局预算。
game.bounceBullets = [];
var largeBall = game.spawnEliteBounce(elite, "large");
assert.ok(largeBall);
assert.deepStrictEqual(
  { radius: largeBall.radius, speed: largeBall.speed, damage: largeBall.damage, life: largeBall.life },
  { radius: 26, speed: 260, damage: 50, life: 6 }
);
assert.strictEqual(game.spawnEliteBounce(elite, "large"), null, "单精英最多 1 颗大球");
game.handleEliteBounceImpact(largeBall, false);
assert.strictEqual(game.bounceBullets.length, 8);
assert.ok(game.bounceBullets.every(function (ball) {
  return ball.tier === "medium" && ball.radius === 14 && ball.speed === 300 && ball.damage === 30 && ball.life === 5;
}));
var firstMedium = game.bounceBullets[0];
game.handleEliteBounceImpact(firstMedium, true);
assert.strictEqual(game.bounceBullets.filter(function (ball) { return ball.tier === "small"; }).length, 8);
assert.ok(game.bounceBullets.filter(function (ball) { return ball.tier === "small"; }).every(function (ball) {
  return ball.radius === 7 && ball.speed === 340 && ball.damage === 10 && ball.life === 4 && ball.maxWallBounces === 1;
}));
game.bounceBullets = [];
for (var mediumIndex = 0; mediumIndex < 20; mediumIndex += 1) { game.spawnEliteBounce(elite, "medium"); }
assert.strictEqual(game.bounceBullets.length, 16, "单精英中球最多 16");
game.bounceBullets = [];
for (var smallIndex = 0; smallIndex < 80; smallIndex += 1) { game.spawnEliteBounce(elite, "small"); }
assert.strictEqual(game.bounceBullets.length, 64, "单精英小球最多 64");
game.bounceBullets = [];
var owners = [{ baseDamage: 20 }, { baseDamage: 20 }, { baseDamage: 20 }];
owners.forEach(function (owner) {
  for (var index = 0; index < 20; index += 1) { game.spawnEliteBounce(owner, "medium"); }
});
assert.strictEqual(game.bounceBullets.length, 32, "全局中球预算 32，超出移除最早");
game.bounceBullets = [];
for (var largeOwnerIndex = 0; largeOwnerIndex < 12; largeOwnerIndex += 1) {
  game.spawnEliteBounce({ baseDamage: 20 }, "large");
}
assert.strictEqual(game.bounceBullets.length, 9, "全局大球预算 9");

// 重置新一局：永久构筑、关卡、能量、临时状态清空；基础玩家数值恢复。
game.start();
assert.strictEqual(game.endlessLevel, 1);
assert.deepStrictEqual(game.endlessPermanent, {});
assert.deepStrictEqual(game.endlessBaseStats, { maxHealth: 125, attack: 30, fireRate: 1 });
assert.strictEqual(game.player.maxHealth, 125);
assert.strictEqual(game.player.bulletDamage, 30);
assert.strictEqual(game.player.trackingTime, 0);
assert.strictEqual(game.fieldEnergy, 0);
assert.strictEqual(game.endlessStagesCleared, 0);

var sanitized = game.sanitizeRecords({ endless: { highScore: "900", bestTime: null } });
assert.deepStrictEqual(sanitized.endless, { highScore: 900, bestTime: null });

console.log("Endless mode tests: PASS");
