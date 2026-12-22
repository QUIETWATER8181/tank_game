"use strict";

var assert = require("assert");
var path = require("path");

global.window = global;
global.Image = function () { this.complete = false; this.naturalWidth = 0; };
global.localStorage = {
  _data: Object.create(null),
  getItem: function (key) { return this._data[key] || null; },
  setItem: function (key, value) { this._data[key] = String(value); }
};

var root = path.resolve(__dirname, "..");
["config", "collision", "entities", "cinematic", "map", "ai", "effects"].forEach(function (name) {
  require(path.join(root, "js", name + ".js"));
});
TankGame.Audio = {
  play: function () {},
  playBurning: function () { return {}; },
  stopAllBurning: function () {},
  setMusicTrack: function () {},
  startCinematicAudio: function () {},
  stopCinematicAudio: function () {}
};
require(path.join(root, "js", "game.js"));
require(path.join(root, "js", "shop.js"));
require(path.join(root, "js", "result.js"));
require(path.join(root, "js", "boss.js"));
require(path.join(root, "js", "field-skills.js"));

function createGame(mode) {
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { down: false, pressed: false, inside: false },
    isDown: function () { return false; },
    reset: function () {},
    setCamera: function () {}
  };
  var game = new TankGame.Game(canvas, input);
  game.setMode(mode);
  game.start();
  if (game.state === TankGame.Config.states.CINEMATIC) { game.finishBossCinematic(); }
  game.state = TankGame.Config.states.PLAYING;
  return game;
}

function createBossGame() {
  var game = createGame("challenge");
  game.challengeLevel = 3;
  game.challengeStagesCleared = 2;
  game.challengeEnvironmentId = "futureTech";
  game.resetWorld(true);
  game.state = TankGame.Config.states.PLAYING;
  var boss = game.findLevelBoss();
  assert.ok(boss);
  game.worldMap.obstacles = [];
  game.worldMap.obstacleGrid = null;
  boss.x = 1000;
  boss.y = 1000;
  game.player.x = 1300;
  game.player.y = 1000;
  game.player.health = 100;
  game.player.maxHealth = 100;
  game.player.alive = true;
  game.player.invulnerable = 0;
  game.player.levelShield = false;
  game.player.shieldCharges = 0;
  game.player.shieldTimer = 0;
  boss.overloaded = false;
  boss.mode.enemySpeed = boss.bossBaseSpeed;
  boss.bossBulletSpeedMultiplier = 1;
  boss.skillDecisionTimer = 99;
  game.bullets = [];
  game.bossLasers = [];
  game.bossMeteors = [];
  return { game: game, boss: boss };
}

function setSkills(boss, skills) {
  boss.boss_skills = skills.slice();
  boss.skill_states = {};
  skills.forEach(function (skill) { boss.skill_states[skill] = { state: "ready", timer: 0, phase: "ready" }; });
  boss.active_skill = null;
  boss.skillDecisionTimer = 99;
}

function step(game, seconds, dt) {
  var count = Math.ceil(seconds / dt - 0.000001);
  for (var index = 0; index < count; index += 1) { game.updateBossEnemies(dt); }
}

function near(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < 0.00001, (message || "数值不符") + "：" + actual + " vs " + expected);
}

var setup = createBossGame();
var game = setup.game;
var boss = setup.boss;

// 新底盘：体型 1.35、HP×8、伤害×1.75（四舍五入）、2层盾。
assert.strictEqual(boss.health, 800);
assert.strictEqual(boss.maxHealth, 800);
assert.strictEqual(boss.bulletDamage, 44);
assert.strictEqual(boss.radius, 31.05);
assert.strictEqual(boss.visualScale, 1.35);
assert.strictEqual(boss.bossShieldCharges, 2);
assert.strictEqual(boss.boss_skills.length, 3);
assert.strictEqual(new Set(boss.boss_skills).size, 3);
assert.strictEqual(game.getBossSkillPool().length, 5);

// 主炮：每 射击间隔×1.2 发 3 发 ±12° 扇形，每发伤害=BOSS伤害×0.5，速度760。
assert.strictEqual(game.getEnemyFireCooldown(boss, boss.mode), boss.mode.fireCooldown * 1.2);
game.bullets = [];
boss.turretAngle = 0;
game.fireBossMainGun(boss);
assert.strictEqual(game.bullets.length, 3);
assert.strictEqual(game.bullets[0].damage, 22);
assert.strictEqual(game.bullets[0].speed, 760);
near(game.bullets[0].angle, -12 * Math.PI / 180);
near(game.bullets[1].angle, 0);
near(game.bullets[2].angle, 12 * Math.PI / 180);
assert.ok(game.bullets.every(function (bullet) { return bullet.bossMainGun && bullet.sourceEnemy === boss; }));

// 2层护盾吸收任意方向攻击；每层只挡一次，不扣血。
game.bullets = [];
var shieldHit = TankGame.Entities.createBullet(boss.x + 80, boss.y, Math.PI, "player");
shieldHit.previousX = shieldHit.x;
shieldHit.x = boss.x;
game.updateBullet(shieldHit, 0);
assert.strictEqual(boss.bossShieldCharges, 1);
assert.strictEqual(boss.health, 800);
game.damageEnemy(boss, 100, boss.x, boss.y);
assert.strictEqual(boss.bossShieldCharges, 0);
assert.strictEqual(boss.health, 800);

// <66% 装甲展开：立刻 +1 层盾，每只一次；<33% 超载：技能冷却×0.75、移速×1.15、子弹速度×1.1。
var speedBeforeOverload = boss.mode.enemySpeed;
boss.health = boss.maxHealth * 0.65;
game.updateBossPhase(boss);
assert.strictEqual(boss.bossPhase, 2);
assert.strictEqual(boss.bossShieldCharges, 1);
game.updateBossPhase(boss);
assert.strictEqual(boss.bossShieldCharges, 1, "装甲展开只触发一次");
boss.health = boss.maxHealth * 0.32;
game.updateBossPhase(boss);
assert.strictEqual(boss.bossPhase, 3);
assert.strictEqual(boss.overloaded, true);
near(boss.mode.enemySpeed, speedBeforeOverload * 1.15);
assert.strictEqual(boss.bossBulletSpeedMultiplier, 1.1);
setSkills(boss, ["volley"]);
assert.strictEqual(game.startBossSkill(boss, "volley"), true);
game.finishBossSkill(boss, "volley");
assert.strictEqual(boss.skill_states.volley.timer, 9, "震荡齐射 12s ×0.75");
game.bullets = [];
boss.turretAngle = 0;
game.fireBossMainGun(boss);
assert.ok(Math.abs(game.bullets[0].speed - 836) < 0.000001, "超载时主炮子弹速度 ×1.1");

// 震荡齐射：1.2s 预警 → 连续3波、每波7发、±35°、伤害×0.35、速度608。
setup = createBossGame(); game = setup.game; boss = setup.boss;
setSkills(boss, ["volley"]);
assert.strictEqual(game.startBossSkill(boss, "volley"), true);
assert.strictEqual(boss.skill_states.volley.phase, "warning");
assert.strictEqual(boss.skill_states.volley.timer, 1.2);
step(game, 1.15, 0.05);
assert.strictEqual(game.bullets.length, 0);
step(game, 0.05, 0.05);
assert.strictEqual(boss.skill_states.volley.phase, "effect");
assert.strictEqual(game.bullets.length, 7);
assert.ok(game.bullets.every(function (bullet) {
  return bullet.bossVolley && bullet.damage === 15 && bullet.speed === 608 && bullet.sourceEnemy === boss;
}));
step(game, 0.35, 0.05);
assert.strictEqual(game.bullets.length, 14);
step(game, 0.35, 0.05);
assert.strictEqual(game.bullets.length, 21);
assert.strictEqual(boss.active_skill, null);
assert.strictEqual(boss.skill_states.volley.state, "cooldown");
assert.ok(boss.skill_states.volley.timer >= 11.9 && boss.skill_states.volley.timer <= 12);
game.bullets.forEach(function (bullet) {
  var relative = Math.atan2(Math.sin(bullet.angle), Math.cos(bullet.angle));
  assert.ok(Math.abs(relative) <= 35 * Math.PI / 180 + 0.000001, "齐射扇形 ±35°");
});

// 重装冲撞：1s 红线预警，3倍速冲 380px，撞墙停止，结束硬直1s，冷却12s。
setup = createBossGame(); game = setup.game; boss = setup.boss;
game.player.x = 2000;
setSkills(boss, ["charge"]);
var chargeStartX = boss.x;
assert.strictEqual(game.startBossSkill(boss, "charge"), true);
assert.strictEqual(boss.skill_states.charge.phase, "warning");
assert.strictEqual(boss.skill_states.charge.timer, 1);
step(game, 1.0, 0.05);
assert.strictEqual(boss.skill_states.charge.phase, "charging");
step(game, 0.2, 0.05);
assert.ok(boss.x > chargeStartX);
step(game, 0.9, 0.05);
assert.ok(Math.abs((boss.x - chargeStartX) - 380) < 1, "冲撞距离 380px");
assert.strictEqual(boss.skill_states.charge.phase, "recovery");
assert.strictEqual(boss.active_skill, "charge");
step(game, 1.05, 0.05);
assert.strictEqual(boss.active_skill, null);
assert.ok(boss.skill_states.charge.timer >= 11.9 && boss.skill_states.charge.timer <= 12);

setup = createBossGame(); game = setup.game; boss = setup.boss;
game.player.x = 2000;
boss.x = 1000; boss.y = 1000;
game.worldMap.obstacles = [{ x: 1100, y: 900, width: 60, height: 200, kind: "#", column: 0, row: 0 }];
game.worldMap.obstacleGrid = null;
game.worldMap._obstacleGridCount = 0;
setSkills(boss, ["charge"]);
game.startBossSkill(boss, "charge");
step(game, 1.5, 0.05);
assert.ok(boss.x < 1100, "冲撞撞墙停止");
assert.strictEqual(boss.skill_states.charge.phase, "recovery");

// 轨道激光：1.5s 预警，长900宽24，持续0.7s只命中一次，伤害×1.8，被墙挡住。
setup = createBossGame(); game = setup.game; boss = setup.boss;
setSkills(boss, ["laser"]);
assert.strictEqual(game.startBossSkill(boss, "laser"), true);
step(game, 1.5, 0.05);
assert.strictEqual(game.bossLasers.length, 1);
assert.strictEqual(game.bossLasers[0].length, 900);
assert.strictEqual(game.bossLasers[0].width, 24);
assert.strictEqual(game.player.health, 21, "44×1.8 四舍五入=79");
step(game, 0.35, 0.05);
assert.strictEqual(game.player.health, 21, "光束持续期间同一目标只受伤一次");
step(game, 0.4, 0.05);
assert.strictEqual(boss.active_skill, null);
assert.ok(boss.skill_states.laser.timer > 19.5 && boss.skill_states.laser.timer <= 20, "激光结束后进入20s冷却");

setup = createBossGame(); game = setup.game; boss = setup.boss;
game.worldMap.obstacles = [{ x: 1150, y: 900, width: 60, height: 200, kind: "#", column: 0, row: 0 }];
game.worldMap.obstacleGrid = null;
game.worldMap._obstacleGridCount = 0;
setSkills(boss, ["laser"]);
game.startBossSkill(boss, "laser");
step(game, 1.5, 0.05);
assert.ok(game.bossLasers.length === 1 && game.bossLasers[0].length < 200, "激光被墙截断");
assert.strictEqual(game.player.health, 100, "墙后玩家不受激光伤害");

// 应急护盾：仅无盾时使用，1s读条后 +1 层，冷却24s；期间不移动不攻击。
setup = createBossGame(); game = setup.game; boss = setup.boss;
boss.bossShieldCharges = 0;
setSkills(boss, ["emergencyShield"]);
var beforeEmergencyX = boss.x;
assert.strictEqual(game.startBossSkill(boss, "emergencyShield"), true);
game.updateBossEnemies(0);
assert.strictEqual(boss.specialMovementLocked, true);
step(game, 0.5, 0.05);
assert.strictEqual(boss.x, beforeEmergencyX);
assert.strictEqual(game.bullets.length, 0);
step(game, 0.5, 0.05);
assert.strictEqual(boss.bossShieldCharges, 1);
assert.strictEqual(boss.active_skill, null);
assert.strictEqual(boss.skill_states.emergencyShield.timer, 24);
assert.strictEqual(game.startBossSkill(boss, "emergencyShield"), false, "有护盾时不能使用应急护盾");

// 技能池确实五选三，状态机初始为 ready。
setup = createBossGame(); game = setup.game; boss = setup.boss;
assert.strictEqual(boss.boss_skills.length, 3);
assert.strictEqual(new Set(boss.boss_skills).size, 3);
assert.ok(boss.boss_skills.every(function (skill) { return boss.skill_states[skill].state === "ready"; }));

console.log("Boss and turret validation tests: PASS");
