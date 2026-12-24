"use strict";

// 皮肤特效（2026-12-25）：熔岩灼烧 / 陨石、未来科技电磁盾 / 闪电连锁。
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
var Rework = TankGame.ReworkConfig;
var Config = TankGame.Config;

function createGame(mode, skin) {
  Object.keys(storage).forEach(function (key) { delete storage[key]; });
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { x: 900, y: 450, down: false, pressed: false, inside: false },
    isDown: function () { return false; },
    reset: function () {},
    setCamera: function () {}
  };
  var game = new TankGame.Game(canvas, input);
  game.setMode(mode || "endless");
  if (skin) {
    game.shopData.skins[skin] = true;
    game.shopData.equippedSkin = skin;
  }
  game.start();
  game.state = Config.states.PLAYING;
  return game;
}

function enemy(x, y, health, kind) {
  var target = TankGame.Entities.createTank(x, y, "enemy");
  target.health = health || 100;
  target.maxHealth = health || 100;
  target.mode = Object.assign({}, Config.modes.endless);
  if (kind === "boss") { target.isBoss = true; }
  if (kind === "elite") { target.isElite = true; }
  return target;
}

function withRandom(value, callback) {
  var original = Math.random;
  Math.random = function () { return value; };
  try { return callback(); } finally { Math.random = original; }
}

// ---------------------------------------------------------------- 配置
assert.strictEqual(Rework.skinEffects.lavaCore.burn.tickInterval, 0.5);
assert.strictEqual(Rework.skinEffects.lavaCore.burn.damage, 2);
assert.strictEqual(Rework.skinEffects.lavaCore.burn.duration, 3);
assert.strictEqual(Rework.skinEffects.lavaCore.meteor.chance, 0.1);
assert.strictEqual(Rework.skinEffects.lavaCore.meteor.cooldown, 0.5);
assert.strictEqual(Rework.skinEffects.lavaCore.meteor.radius, 120);
assert.strictEqual(Rework.skinEffects.lavaCore.meteor.damage, 40);
assert.strictEqual(Rework.skinEffects.futureTech.chain.chance, 0.3);
assert.strictEqual(Rework.skinEffects.futureTech.chain.radius, 220);
assert.deepStrictEqual(Rework.skinEffects.futureTech.chain.jumps, [0.2, 0.1]);
assert.strictEqual(Rework.skinEffects.futureTech.emShield.chargesPerLevel, 1);

// ---------------------------------------------------------------- 灼烧：刷新不叠加、每 0.5 秒 2 伤害、持续 3 秒
var lava = createGame("endless", "lavaCore");
var burnTarget = enemy(500, 500, 100);
lava.enemies = [burnTarget];
withRandom(0.99, function () { lava.onPlayerHitEnemy(burnTarget, 10); });
assert.ok(burnTarget.skinBurn, "熔岩命中后进入灼烧");
assert.strictEqual(burnTarget.skinBurn.remaining, 3);
assert.strictEqual(burnTarget.skinBurn.tickTimer, 0.5);
lava.updateSkinEffects(0.49);
assert.strictEqual(burnTarget.health, 100, "未到 0.5 秒不跳伤");
lava.updateSkinEffects(0.01);
assert.strictEqual(burnTarget.health, 98, "首次灼烧 2 伤害");
withRandom(0.99, function () { lava.onPlayerHitEnemy(burnTarget, 10); });
assert.strictEqual(burnTarget.skinBurn.remaining, 3, "再次命中只刷新持续时间");
assert.strictEqual(burnTarget.skinBurn.tickTimer, 0.5, "不重置跳伤节奏，也不新增层数");
assert.ok(!Array.isArray(burnTarget.skinBurn), "灼烧状态唯一，不叠加");
lava.updateSkinEffects(0.5);
assert.strictEqual(burnTarget.health, 96, "刷新后按原节奏继续 2 伤害");
for (var burnTick = 0; burnTick < 5; burnTick += 1) { lava.updateSkinEffects(0.5); }
assert.strictEqual(burnTarget.health, 86, "刷新后共 6 次跳伤：12 点，不是两层 24 点");
assert.strictEqual(burnTarget.skinBurn, undefined, "3 秒结束清除灼烧");

// 离开 BOSS 火区不影响皮肤灼烧（独立字段，不依赖 burning 状态）。
var burnBoss = enemy(800, 500, 1000, "boss");
var burnElite = enemy(900, 500, 1000, "elite");
lava.enemies = [burnBoss, burnElite];
lava.worldMap.isBossMap = true;
lava.worldMap.firePatches = [];
lava.bossFirePits = [];
withRandom(0.99, function () {
  lava.onPlayerHitEnemy(burnBoss, 10);
  lava.onPlayerHitEnemy(burnElite, 10);
});
assert.strictEqual(Boolean(burnBoss.burning), false, "灼烧与火区 burning 解耦");
lava.updateSkinEffects(0.5);
assert.strictEqual(burnBoss.health, 998, "灼烧对 BOSS 生效");
assert.strictEqual(burnElite.health, 998, "灼烧对精英生效");

// ---------------------------------------------------------------- 陨石：10% 严格边界、0.5 秒内置冷却、半径 120 全体伤害
function meteorTrigger(roll) {
  var game = createGame("endless", "lavaCore");
  var target = enemy(500, 500, 1000);
  game.enemies = [target];
  withRandom(roll, function () { game.onPlayerHitEnemy(target, 10); });
  return game.lavaMeteors.length;
}
assert.strictEqual(meteorTrigger(0.099999), 1, "10% 以内触发陨石");
assert.strictEqual(meteorTrigger(0.1), 0, "10% 边界不触发陨石");

var meteorGame = createGame("endless", "lavaCore");
var meteorTarget = enemy(500, 500, 1000);
var meteorInside = enemy(620, 500, 1000, "elite");
var meteorBoss = enemy(500, 600, 1000, "boss");
var meteorOutside = enemy(621, 500, 1000);
meteorGame.enemies = [meteorTarget, meteorInside, meteorBoss, meteorOutside];
withRandom(0.099, function () { meteorGame.onPlayerHitEnemy(meteorTarget, 10); });
assert.strictEqual(meteorGame.lavaMeteors.length, 1);
assert.deepStrictEqual([meteorGame.lavaMeteors[0].x, meteorGame.lavaMeteors[0].y], [500, 500], "陨石落在被命中目标位置");
assert.strictEqual(meteorGame.lavaMeteors[0].radius, 120);
assert.strictEqual(meteorGame.lavaMeteors[0].damage, 40);
withRandom(0.0, function () { meteorGame.onPlayerHitEnemy(meteorTarget, 10); });
assert.strictEqual(meteorGame.lavaMeteors.length, 1, "0.5 秒内置冷却阻止连续触发");
meteorGame.updateSkinEffects(0.45 + 0.001);
assert.strictEqual(meteorGame.lavaMeteors.length, 0, "陨石落地后移除");
assert.strictEqual(meteorTarget.health, 960, "目标受 40 伤害");
assert.strictEqual(meteorInside.health, 960, "半径边缘 120 的精英也受伤");
assert.strictEqual(meteorBoss.health, 960, "BOSS 也受伤");
assert.strictEqual(meteorOutside.health, 1000, "半径外 121 的敌人不受伤");
meteorGame.updateSkinEffects(0.5);
withRandom(0.0, function () { meteorGame.onPlayerHitEnemy(meteorTarget, 10); });
assert.strictEqual(meteorGame.lavaMeteors.length, 1, "冷却结束后可再次触发");

// ---------------------------------------------------------------- 闪电连锁：30% 严格边界、最近优先、不重复、最多 2 跳
function chainTrigger(roll) {
  var game = createGame("endless", "futureTech");
  var first = enemy(100, 100, 1000);
  var next = enemy(200, 100, 1000);
  game.enemies = [first, next];
  withRandom(roll, function () { game.onPlayerHitEnemy(first, 100); });
  return { game: game, next: next };
}
var chainBoundary = chainTrigger(0.299999);
assert.strictEqual(chainBoundary.next.health, 980, "30% 以内触发第一跳 20%");
assert.strictEqual(chainBoundary.game.chainLightningFx.length, 1);
chainBoundary = chainTrigger(0.3);
assert.strictEqual(chainBoundary.next.health, 1000, "30% 边界不触发连锁");
assert.strictEqual(chainBoundary.game.chainLightningFx.length, 0);

var chainGame = createGame("endless", "futureTech");
var chainFirst = enemy(100, 100, 1000);
var chainNear = enemy(200, 100, 1000);
var chainDrone = enemy(250, 100, 1000);
chainDrone.isDrone = true;
var chainFar = enemy(100, 300, 1000);
var chainOutside = enemy(100, 321, 1000);
var chainSecondCandidate = enemy(300, 100, 1000);
chainGame.enemies = [chainFirst, chainNear, chainDrone, chainFar, chainOutside, chainSecondCandidate];
var skinHitCalls = 0;
var originalHitHandler = chainGame.onPlayerHitEnemy;
chainGame.onPlayerHitEnemy = function () {
  skinHitCalls += 1;
  return originalHitHandler.apply(this, arguments);
};
var originalRandom = Math.random;
Math.random = function () { return 0.1; };
try { chainGame.onPlayerHitEnemy(chainFirst, 100); } finally { Math.random = originalRandom; }
assert.strictEqual(skinHitCalls, 1, "连锁伤害不经过命中特效入口 / 不触发新连锁");
assert.strictEqual(chainNear.health, 980, "第一跳 20% = 20 伤害");
assert.strictEqual(chainDrone.health, 990, "第二跳 10 伤害可跳无人机");
assert.strictEqual(chainFar.health, 1000, "最多两跳，不继续跳第三个");
assert.strictEqual(chainOutside.health, 1000);
assert.strictEqual(chainSecondCandidate.health, 1000);
assert.strictEqual(chainGame.chainLightningFx.length, 1);
assert.deepStrictEqual(chainGame.chainLightningFx[0].points, [
  { x: 100, y: 100 }, { x: 200, y: 100 }, { x: 250, y: 100 }
], "依次选择最近的未命中目标，不重复同一目标");
assert.strictEqual(chainFirst.health, 1000, "连锁不回头伤害本次命中目标");

var chainShort = createGame("endless", "futureTech");
var chainOnly = enemy(100, 100, 1000);
chainShort.enemies = [chainOnly];
withRandom(0.1, function () { chainShort.onPlayerHitEnemy(chainOnly, 100); });
assert.strictEqual(chainShort.chainLightningFx.length, 0, "半径 220 内无目标时不产生连锁");

// ---------------------------------------------------------------- 电磁盾：每关 1 层、优先消耗、所有模式生效
["endless", "brave", "blast", "normal", "challenge", "online"].forEach(function (mode) {
  var shielded = createGame(mode, "futureTech");
  assert.strictEqual(shielded.player.emShieldCharges, 1, mode + " 开局获得 1 层电磁盾");
  shielded.player.shieldCharges = 2;
  shielded.player.shieldTimer = 20;
  shielded.player.levelShield = true;
  shielded.player.blueShieldActive = true;
  shielded.player.health = shielded.player.maxHealth;
  shielded.player.invulnerable = 0;
  var beforeHealth = shielded.player.health;
  assert.strictEqual(shielded.damagePlayerFromSpecial(10, shielded.player.x - 40, shielded.player.y), false);
  assert.strictEqual(shielded.player.emShieldCharges, 0, "任意伤害先消耗电磁盾");
  assert.strictEqual(shielded.player.shieldCharges, 2, "电磁盾优先于普通护盾");
  assert.strictEqual(shielded.player.health, beforeHealth, "电磁盾完全抵挡本次伤害");
  shielded.damagePlayerFromSpecial(10, shielded.player.x - 40, shielded.player.y);
  assert.strictEqual(shielded.player.shieldCharges, 1, "电磁盾耗尽后才消耗普通护盾");
  shielded.player.shieldCharges = 0;
  shielded.player.shieldTimer = 0;
  shielded.player.levelShield = false;
  shielded.player.blueShieldActive = false;
  shielded.player.health = shielded.player.maxHealth;
  shielded.player.invulnerable = 0;
  shielded.damagePlayerFromSpecial(10, shielded.player.x - 40, shielded.player.y);
  assert.strictEqual(shielded.player.health, beforeHealth - 10, "没有电磁盾后正常受伤");
  shielded.resetWorld(true);
  assert.strictEqual(shielded.player.emShieldCharges, 1, mode + " 下一关重新获得电磁盾");
});

var emBullet = createGame("endless", "futureTech");
emBullet.enemies = [];
emBullet.player.invulnerable = 0;
emBullet.player.shieldCharges = 2;
emBullet.player.shieldTimer = 20;
emBullet.player.health = emBullet.player.maxHealth;
var emShot = TankGame.Entities.createBullet(emBullet.player.x - 60, emBullet.player.y, 0, "enemy");
emBullet.updateBullet(emShot, 0.1);
assert.strictEqual(emBullet.player.emShieldCharges, 0, "敌方子弹也优先消耗电磁盾");
assert.strictEqual(emBullet.player.shieldCharges, 2);
assert.strictEqual(emBullet.player.health, emBullet.player.maxHealth);
emBullet.player.emShieldCharges = 1;
emBullet.applyFireDamage(emBullet.player);
assert.strictEqual(emBullet.player.emShieldCharges, 0, "火区持续伤害同样消耗电磁盾");
assert.strictEqual(emBullet.player.health, emBullet.player.maxHealth);

var nonFuture = createGame("endless", "default");
assert.strictEqual(nonFuture.player.emShieldCharges, 0, "非未来科技皮肤没有电磁盾");

// ---------------------------------------------------------------- 实际子弹命中触发 + 所有模式生效
var normalLava = createGame("normal", "lavaCore");
normalLava.worldMap.obstacles = [];
normalLava.worldMap.obstacleGrid = [];
normalLava.worldMap.obstacleGrid = Array.from({ length: TankGame.Map.rows }, function () { return []; });
var hitTarget = enemy(700, 500, 1000);
normalLava.enemies = [hitTarget];
normalLava.bullets = [];
normalLava.player.x = 100;
normalLava.player.y = 100;
normalLava.player.turretAngle = 0;
normalLava.stats = { shots: 0, hits: 0, kills: 0 };
var shot = TankGame.Entities.createBullet(640, 500, 0, "player");
shot.speed = 600;
shot.damage = 25;
withRandom(0.99, function () { normalLava.updateBullet(shot, 0.1); });
assert.strictEqual(hitTarget.health, 975, "普通模式实际子弹命中仍按原伤害结算");
assert.ok(hitTarget.skinBurn, "皮肤特效在普通模式也生效");
normalLava.updateSkinEffects(0.5);
assert.strictEqual(hitTarget.health, 973, "普通模式灼烧跳伤生效");

var normalChain = createGame("normal", "futureTech");
var ncFirst = enemy(300, 300, 1000);
var ncNear = enemy(400, 300, 1000);
normalChain.enemies = [ncFirst, ncNear];
withRandom(0.1, function () { normalChain.onPlayerHitEnemy(ncFirst, 100); });
assert.strictEqual(ncNear.health, 980, "普通模式连锁也生效");

console.log("Skin effects tests: PASS");
