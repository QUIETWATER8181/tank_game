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

function createGame(environmentId, skillId) {
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { down: false, inside: false, pressed: false, x: 0, y: 0 },
    isDown: function () { return false; },
    reset: function () {},
    setCamera: function () {}
  };
  var game = new TankGame.Game(canvas, input);
  if (environmentId) { game.environmentOverride = environmentId; }
  if (skillId) { game.unlockFieldSkill(skillId); }
  game.setMode("endless");
  game.start();
  // 2027-01-02：环境顺序按本局种子洗牌；测试固定为默认固定顺序（洗牌由 rework-rules 单测覆盖），
  // 保持「第 1 层 = futureTech / 第 7 层 = ancientRuins」等环境相关断言的确定性。
  game.endlessEnvironmentOrder = TankGame.ReworkConfig.endlessEnvironmentOrder.slice();
  game.resetWorld(true);
  game.state = TankGame.Config.states.PLAYING;
  return game;
}

function near(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) <= (tolerance || 0.000001), (message || "数值不符") + "：" + actual + " vs " + expected);
}

function quotaEnemies(game) {
  return game.enemies.filter(function (enemy) {
    return ["baseGuard", "baseMinion", "baseTurret", "baseGarrison", "suicideCar", "engineer", "repairTruck"].indexOf(enemy.spawnRole) === -1;
  });
}

assert.strictEqual(TankGame.Config.fieldSkills.length, 6);
assert.deepStrictEqual(TankGame.Config.fieldSkills.map(function (skill) { return skill.label; }), [
  "机械飞升", "不死图腾", "密命王牌", "巫毒子弹", "天堂制造", "凛冽寒冬"
]);

// 未解锁：没有场地技能、没有旧站点/轮盘、没有能量读数；能量数值本身仍可积累（能量罐仍存在）。
localStorage._data = Object.create(null);
var locked = createGame();
assert.strictEqual(locked.state, TankGame.Config.states.PLAYING);
assert.strictEqual(locked.activeEnvironmentId, "futureTech");
assert.strictEqual(locked.getActiveFieldSkill(), null);
assert.strictEqual(locked.getFieldSkillLabel(), "--");
assert.strictEqual(locked.activateFieldSkill(), false);
assert.strictEqual(locked.fieldSite, null);
assert.strictEqual(locked.endlessFieldSkillLevel, 1);
locked.fieldEnergy = 0;
locked.updateFieldSkills(10.01);
assert.strictEqual(locked.fieldEnergy, 1);
assert.strictEqual(locked.unlockFieldSkill("not-a-skill"), false);
assert.strictEqual(locked.unlockFieldSkill("mechanicalAscension"), true);
assert.strictEqual(locked.getActiveFieldSkill().id, "mechanicalAscension");
assert.strictEqual(JSON.parse(localStorage.getItem("xpz-tank-rework")).unlockedFieldSkills.mechanicalAscension, true);
var reloaded = createGame();
assert.strictEqual(reloaded.isFieldSkillUnlocked("mechanicalAscension"), true, "永久解锁写入 xpz-tank-rework");

// 未来科技 · 机械飞升：60%，每关一次，回复20% + 本关纯数值强化 + 1层盾 + 护盾期间免疫电磁。
var mech = createGame("futureTech", "mechanicalAscension");
mech.fieldEnergy = 60;
mech.player.health = 50;
var baseMove = mech.player.moveSpeedMultiplier;
var baseFire = mech.player.fireRateMultiplier;
assert.strictEqual(mech.activateFieldSkill(), true);
assert.strictEqual(mech.fieldEnergy, 0);
assert.strictEqual(mech.player.health, 75);
assert.strictEqual(mech.player.shieldCharges, 1);
assert.strictEqual(mech.player.levelShield, true);
assert.strictEqual(mech.player.moveSpeedMultiplier, baseMove * 1.1);
assert.strictEqual(mech.player.fireRateMultiplier, baseFire / 1.2);
assert.strictEqual(mech.isElectromagneticImmune(), true);
mech.bullets = [];
mech.player.turretAngle = 0;
mech.fire(mech.player);
assert.strictEqual(mech.bullets.length, 1);
near(mech.bullets[0].damage, 33, 0.000001, "攻击力 +10%");
near(mech.bullets[0].speed, 836, 0.000001, "子弹速度 +10%");
assert.strictEqual(mech.bullets[0].fieldObstacleDamageMultiplier, 2);
assert.strictEqual(mech.getFieldObstacleDamageMultiplier(), 2);
var healthBeforeElectromagnetic = mech.player.health;
assert.strictEqual(mech.damagePlayerFromSpecial(20, mech.player.x - 50, mech.player.y, { electromagnetic: true }), false);
assert.strictEqual(mech.player.health, healthBeforeElectromagnetic, "有护盾时免疫电磁伤害");
assert.strictEqual(mech.consumeTemporaryShield(mech.player, mech.player.x, mech.player.y), true);
assert.strictEqual(mech.isElectromagneticImmune(), false, "护盾耗尽免疫结束");
assert.strictEqual(mech.damagePlayerFromSpecial(10, mech.player.x - 50, mech.player.y, { electromagnetic: true }), true);
assert.strictEqual(mech.player.health, healthBeforeElectromagnetic - 10);
mech.fieldEnergy = 100;
assert.strictEqual(mech.activateFieldSkill(), false, "机械飞升每关最多一次");
assert.strictEqual(mech.fieldEnergy, 100, "失败不扣能量");

// 古老遗迹 · 不死图腾：主动30%叠盾+回10%；死亡时≥85%能量原地复活50%生命+3s无敌，每关一次。
var totem = createGame("ancientRuins", "undyingTotem");
totem.fieldEnergy = 90;
totem.player.health = 50;
assert.strictEqual(totem.activateFieldSkill(), true);
assert.strictEqual(totem.fieldEnergy, 60);
assert.strictEqual(totem.player.health, 62.5);
assert.strictEqual(totem.player.shieldCharges, 1);
totem.fieldEnergy = 90;
totem.player.health = 0;
totem.player.alive = false;
totem.updatePlayerLifeCycle(0.016);
assert.strictEqual(totem.player.alive, true);
assert.strictEqual(totem.player.health, 62.5);
assert.strictEqual(totem.player.invulnerable, 3);
assert.strictEqual(totem.fieldEnergy, 5);
assert.strictEqual(totem.fieldTotemPassiveUsed, true);
assert.strictEqual(totem.lives, 1, "图腾被动不消耗命数");
totem.fieldEnergy = 90;
totem.player.alive = false;
totem.updatePlayerLifeCycle(0.016);
assert.strictEqual(totem.player.alive, false, "每关只能被动复活一次");
assert.strictEqual(totem.state, TankGame.Config.states.DEFEAT);

// 阴暗地道 · 密命王牌：<100% 每次10%宽广无限穿透斩击；=100% 清空能量展开30s领域。
var trump = createGame("darkTunnel", "trumpCard");
trump.fieldEnergy = 25;
trump.player.turretAngle = 0;
var frontTarget = trump.enemies[0];
var backTarget = trump.enemies[1];
frontTarget.x = trump.player.x + 100; frontTarget.y = trump.player.y;
backTarget.x = trump.player.x - 100; backTarget.y = trump.player.y;
assert.strictEqual(trump.activateFieldSkill(), true);
assert.strictEqual(trump.fieldEnergy, 15);
assert.strictEqual(frontTarget.health, 97, "斩击造成自身攻击力10%的伤害");
assert.strictEqual(backTarget.health, 100);
assert.strictEqual(trump.fieldSlashes.length, 1);
trump.score = 0;
frontTarget.alive = true; frontTarget.health = 1; frontTarget.maxHealth = 1; frontTarget._killRewarded = false;
trump.fieldEnergy = 25;
assert.strictEqual(trump.activateFieldSkill(), true);
assert.strictEqual(frontTarget.alive, false);
assert.strictEqual(trump.score, 3, "击杀只按新得分表 +3，不再有密命王牌 ×1.1 增分");

var domain = createGame("darkTunnel", "trumpCard");
domain.player.turretAngle = 0;
domain.bullets = [];
domain.fieldEnergy = 100;
domain.fire(domain.player);
assert.strictEqual(domain.bullets.length, 1);
assert.strictEqual(domain.activateFieldSkill(), true);
assert.strictEqual(domain.fieldEnergy, 0);
assert.strictEqual(domain.fieldTrumpDomainTimer, 30);
assert.ok(quotaEnemies(domain).every(function (enemy) { return enemy.health === 70; }), "在飞子弹命中全图每个配额敌人各一次");
assert.strictEqual(domain.bullets[0].alive, false);
domain.fieldEnergy = 100;
domain.fire(domain.player);
assert.ok(quotaEnemies(domain).every(function (enemy) { return enemy.health === 40; }), "领域期间新发射的子弹同样必中");
domain.fieldEnergy = 100;
assert.strictEqual(domain.activateFieldSkill(), true, "领域期间再次充满能量可再次释放");
assert.strictEqual(domain.fieldTrumpDomainTimer, 30);
assert.strictEqual(domain.fieldEnergy, 0);
domain.updateFieldSkills(30.1);
assert.strictEqual(domain.fieldTrumpDomainTimer, 0);

// 禁区密所 · 巫毒子弹：25%启动，平均2%/s消耗；命中叠毒最多5层，每层每秒1%最大生命，关闭后仍生效。
var voodoo = createGame("forbiddenLab", "voodooBullet");
voodoo.fieldEnergy = 50;
assert.strictEqual(voodoo.activateFieldSkill(), true);
assert.strictEqual(voodoo.fieldEnergy, 25);
assert.strictEqual(voodoo.fieldVoodooActive, true);
var poisoned = voodoo.enemies[0];
voodoo.onPlayerBulletHit(poisoned, {});
assert.strictEqual(poisoned.poisonStacks, 1);
assert.strictEqual(poisoned.poisonTimer, 3);
voodoo.updateFieldSkills(1);
assert.strictEqual(poisoned.health, 99);
assert.strictEqual(voodoo.fieldEnergy, 23, "1s 消耗2%");
for (var poisonHit = 0; poisonHit < 5; poisonHit += 1) { voodoo.onPlayerBulletHit(poisoned, {}); }
assert.strictEqual(poisoned.poisonStacks, 5, "满5层不再加层");
assert.strictEqual(poisoned.poisonTimer, 3, "重复命中刷新持续时间");
voodoo.updateFieldSkills(1);
assert.strictEqual(poisoned.health, 94, "5层每秒扣最大生命5%");
assert.strictEqual(voodoo.fieldEnergy, 21);
assert.strictEqual(voodoo.activateFieldSkill(), true);
assert.strictEqual(voodoo.fieldVoodooActive, false, "G 再按关闭，不退款");
voodoo.updateFieldSkills(1);
assert.strictEqual(poisoned.health, 89, "关闭后已有毒继续生效");
assert.strictEqual(voodoo.fieldEnergy, 21, "关闭后停止持续耗能");

// 云端海洋 · 天堂制造：70%直接消耗，20s内即将被攻击命中时瞬移到附近安全点，内置冷却2s。
var paradise = createGame("cloudOcean", "paradiseMade");
paradise.fieldEnergy = 70;
paradise.player.maxHealth = 100;
paradise.player.health = 100;
paradise.enemies.forEach(function (enemy) { enemy.x = 100; enemy.y = 100; });
paradise.player.x = 1000; paradise.player.y = 1000;
assert.strictEqual(paradise.activateFieldSkill(), true);
assert.strictEqual(paradise.fieldEnergy, 0);
assert.strictEqual(paradise.fieldParadiseTimer, 20);
var startX = paradise.player.x;
var startY = paradise.player.y;
assert.strictEqual(paradise.damagePlayerFromSpecial(10, paradise.player.x - 80, paradise.player.y), false);
assert.strictEqual(paradise.player.health, 100, "瞬移规避本次伤害");
assert.ok(Math.hypot(paradise.player.x - startX, paradise.player.y - startY) >= 90, "瞬移到附近安全位置");
assert.strictEqual(paradise.fieldParadiseCooldown, 2);
assert.strictEqual(paradise.fieldParadiseDodgeCount, 1);
assert.strictEqual(paradise.damagePlayerFromSpecial(10, paradise.player.x - 80, paradise.player.y), true, "2s内置冷却内不能连续瞬移");
assert.strictEqual(paradise.player.health, 90);
paradise.updateFieldSkills(2.01);
assert.strictEqual(paradise.fieldParadiseCooldown, 0);
assert.strictEqual(paradise.damagePlayerFromSpecial(10, paradise.player.x - 80, paradise.player.y), false);
assert.strictEqual(paradise.fieldParadiseDodgeCount, 2);
paradise.updateFieldSkills(20);
assert.strictEqual(paradise.fieldParadiseTimer, 0, "天堂制造只持续20s");

// 寒霜前哨 · 凛冽寒冬：50%，3s冻结→2s完全冻结→10s解冻；冻结期间敌坦不行动。
var winter = createGame("frostOutpost", "bitterWinter");
winter.fieldEnergy = 50;
var frozenTarget = winter.enemies[0];
var normalSpeed = frozenTarget.mode.enemySpeed;
assert.strictEqual(winter.activateFieldSkill(), true);
assert.strictEqual(winter.fieldEnergy, 0);
assert.strictEqual(winter.fieldWinterActive, true);
winter.updateFieldSkills(1.5);
near(frozenTarget.mode.enemySpeed, normalSpeed * 0.5, 0.0001, "冻结过程逐渐减速");
assert.strictEqual(frozenTarget.winterFrozen, false);
winter.updateFieldSkills(2);
assert.strictEqual(frozenTarget.winterFrozen, true);
assert.strictEqual(frozenTarget.mode.enemySpeed, 0);
var frozenX = frozenTarget.x;
var frozenY = frozenTarget.y;
frozenTarget.reactionTimer = -1;
frozenTarget.fireCooldown = 0;
winter.player.x = frozenTarget.x + 100;
winter.player.y = frozenTarget.y;
winter.bullets = [];
TankGame.AI.updateEnemy(winter, frozenTarget, 0.5);
assert.strictEqual(frozenTarget.x, frozenX);
assert.strictEqual(frozenTarget.y, frozenY);
assert.strictEqual(winter.bullets.length, 0, "完全冻结时不移动不攻击");
winter.updateFieldSkills(6);
assert.strictEqual(frozenTarget.winterFrozen, false);
near(frozenTarget.mode.enemySpeed, normalSpeed * 0.45, 0.0001, "解冻阶段逐渐恢复");
winter.updateFieldSkills(6);
assert.strictEqual(winter.fieldWinterActive, false);
assert.strictEqual(frozenTarget.mode.enemySpeed, normalSpeed);
assert.strictEqual(frozenTarget.winterFrozen, false);

// 换环境：机械飞升等本关状态不会跨环境保留；能量也清零。
var envSwap = createGame("futureTech", "mechanicalAscension");
envSwap.fieldEnergy = 60;
envSwap.activateFieldSkill();
assert.strictEqual(envSwap.fieldMechanicalActive, true);
envSwap.fieldEnergy = 40;
envSwap.environmentOverride = null;
envSwap.reworkData.unlockedFieldSkills.undyingTotem = false;
envSwap.endlessLevel = 7;
envSwap.resetWorld(true);
envSwap.state = TankGame.Config.states.PLAYING;
assert.strictEqual(envSwap.activeEnvironmentId, "ancientRuins");
assert.strictEqual(envSwap.fieldEnergy, 0);
assert.strictEqual(envSwap.fieldMechanicalActive, false);
assert.strictEqual(envSwap.getActiveFieldSkill(), null, "古老遗迹未解锁时不能自动使用未来科技技能");

console.log("Field skill tests: PASS");
