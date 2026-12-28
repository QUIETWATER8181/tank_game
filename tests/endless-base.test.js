"use strict";

// 无尽敌人基地（2026-12-25）：HP、受击、出兵、上限、摧毁停兵、+100 分、基地炮台。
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
// 2026-12-28 夜班：六环境无尽已全部走新城堡；本文件保留旧单点基地的回归，
// 通过测试专用开关强制走旧基地路径，不改变运行期配置。
TankGame.SiegeCitadel.isEnabled = function () { return false; };
var Config = TankGame.Config;
var Rework = TankGame.ReworkConfig;
var Map = TankGame.Map;

function createGame(mode, level) {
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
  if ((mode || "endless") === "endless") {
    game.endlessLevel = level || 1;
    // 本文件是旧「单点基地」的回归；未来科技已改走新城堡，由 tests/siege-citadel.test.js 覆盖。
    game.environmentOverride = "ancientRuins";
  }
  game.resetWorld(false);
  game.state = Config.states.PLAYING;
  return game;
}

function baseUnits(game) {
  return game.enemies.filter(function (enemy) { return enemy.baseNormal === true; });
}

// ---------------------------------------------------------------- 生成范围 / 锚点约束
assert.strictEqual(Rework.fixedTurret.autoSpawn, "explicit");
assert.strictEqual(Rework.fixedTurret.spawnEntry, "spawnEndlessBaseTurret");
["normal", "challenge", "brave", "blast"].forEach(function (mode) {
  var game = createGame(mode, 1);
  assert.strictEqual(game.enemyBase, null, mode + " 不生成敌人基地");
  assert.strictEqual(game.enemies.some(function (enemy) { return enemy.isBase; }), false);
});

var game = createGame("endless", 1);
var base = game.enemyBase;
assert.ok(base && base.isBase && base.alive && base.destroyed === false);
assert.strictEqual(game.worldMap.enemyBase, base, "地图与运行期共享同一基地实体");
assert.strictEqual(game.enemies.indexOf(base), -1, "基地不是清空敌人计数里的普通单位");
assert.strictEqual(base.maxHealth, 500 + 1 * 60, "第 1 关基地 HP = 560");
assert.strictEqual(base.health, base.maxHealth);
assert.ok(Math.hypot(base.x - game.worldMap.playerSpawn.x, base.y - game.worldMap.playerSpawn.y) >= 600, "基地距玩家出生点 ≥600");
assert.ok(base.y < Config.worldHeight / 2, "基地位于敌人半区");
assert.ok(base.x > Config.worldWidth / 2, "基地在敌人半区侧翼");
assert.strictEqual(game.worldMap.cells[base.row][base.column], ".", "基地锚点位于可行走格");
assert.ok(game.worldMap.enemySpawns.every(function (spawn) { return Math.hypot(spawn.x - base.x, spawn.y - base.y) > 100; }), "基地不与敌人出生点重叠");
assert.ok(Math.hypot(game.worldMap.escapeGateAnchor.x - base.x, game.worldMap.escapeGateAnchor.y - base.y) > 200, "基地不与逃生通道重叠");
assert.ok(game.worldMap.keyCandidates.every(function (point) { return Math.hypot(point.x - base.x, point.y - base.y) >= 300; }), "基地不与钥匙候选重叠");
assert.strictEqual(Map.circleCollides(game.worldMap, { x: base.x, y: base.y, radius: 23 }), true, "基地可碰撞");
assert.strictEqual(game.getBaseOwnedNormalCount(), 1, "开局基地自带 1 个守卫并计入上限");
var guard = baseUnits(game)[0];
assert.ok(guard && guard.spawnRole === "baseGuard" && guard.fromBase, "守卫是基地产生的普通敌坦");
assert.strictEqual(guard.health, 100, "第 1 关守卫属性沿用关卡普通敌坦");
assert.strictEqual(guard.bulletDamage, 20);
var garrison = game.enemies.filter(function (enemy) { return enemy.spawnRole === "baseGarrison"; });
assert.strictEqual(garrison.length, 2, "大要塞外围有 2 名常驻守军");
assert.ok(garrison.every(function (enemy) { return enemy.baseGarrison === true && enemy.isBaseDefense === true && enemy.baseNormal === false && enemy.baseOwned === false; }), "常驻守军标记为基地防御，但不占基地自产普通敌坦上限");
assert.ok(garrison.every(function (enemy) { return Math.hypot(enemy.x - game.enemyBase.x, enemy.y - game.enemyBase.y) < 260; }), "常驻守军布置在要塞外围");
assert.strictEqual(game.getBaseOwnedNormalCount(), 1, "额外守军不改变基地自产普通敌坦计数");

var levelSix = createGame("endless", 6);
assert.ok(levelSix.enemyBase && levelSix.enemyBase.alive, "BOSS 关也有基地");
assert.strictEqual(levelSix.enemyBase.health, 500 + 6 * 60, "BOSS 关基地 HP 随无尽关数成长");
assert.strictEqual(levelSix.enemyBase.health, 860);
assert.strictEqual(levelSix.enemies.filter(function (enemy) { return enemy.baseNormal; }).length, 1);
var levelThirtySix = createGame("endless", 36);
assert.strictEqual(levelThirtySix.enemyBase.maxHealth, 500 + 36 * 60, "第 36 关基地 HP = 2660");
assert.strictEqual(levelThirtySix.enemyBase.health, 2660);

// ---------------------------------------------------------------- 固定炮台：每基地一座、明确入口、不走旧随机
[1, 2, 3, 4, 6].forEach(function (level) {
  var turretGame = createGame("endless", level);
  var turrets = turretGame.enemies.filter(function (enemy) { return enemy.spawnRole === "baseTurret"; });
  assert.strictEqual(turrets.length, 1, "第 " + level + " 关基地旁恰好 1 座固定炮台");
  var turret = turrets[0];
  assert.strictEqual(turret.isTurret, true);
  assert.strictEqual(turret.isBaseDefense, true);
  assert.strictEqual(turret.canMove, false);
  assert.strictEqual(turret.health, 200, "沿用 fixedTurret HP 200");
  assert.strictEqual(turret.maxHealth, 200);
  assert.strictEqual(turret.attackRangeMultiplier, 2, "射程 ×2");
  assert.strictEqual(turret.projectileSpeed, Config.bulletSpeed * 0.8, "弹速沿用 0.8 倍");
  assert.strictEqual(turret.turretWeapon, ["bullet", "bomb", "mortar"][(level - 1) % 3], "炮台武器由关卡明确循环指定");
  assert.ok(Math.hypot(turret.x - turretGame.enemyBase.x, turret.y - turretGame.enemyBase.y) < 240, "炮台紧邻基地");
  assert.strictEqual(turretGame.enemyBase.turret, undefined, "炮台不是旧随机自动生成的产物");
});

// ---------------------------------------------------------------- 直接子弹 / 瞬杀无效
var bulletGame = createGame("endless", 1);
var bulletBase = bulletGame.enemyBase;
bulletBase.x = 2400;
bulletBase.y = 2400;
bulletGame.worldMap.enemyBase = bulletBase;
bulletGame.enemies = bulletGame.enemies.filter(function (enemy) { return enemy.spawnRole !== "baseTurret" && enemy.spawnRole !== "baseGuard"; });
// 清掉目标弹道附近可能存在的静态墙（基地实际落点在已清空锚点内）。
bulletGame.worldMap.obstacles = [];
bulletGame.worldMap.obstacleGrid = Array.from({ length: Map.rows }, function () { return []; });
bulletGame.worldMap._obstacleGridCount = 0;
var bullet = TankGame.Entities.createBullet(bulletBase.x - 100, bulletBase.y, 0, "player");
bullet.speed = 600;
bullet.damage = 25;
bulletGame.updateBullet(bullet, 0.2);
assert.strictEqual(bullet.alive, false);
assert.strictEqual(bulletBase.health, bulletBase.maxHealth - 25, "玩家子弹命中基地扣血");
assert.strictEqual(bulletGame.stats.hits, 1);
bulletGame.runShop.instantKill = 1;
var originalRandom = Math.random;
Math.random = function () { return 0; };
try {
  var instantBullet = TankGame.Entities.createBullet(bulletBase.x - 100, bulletBase.y, 0, "player");
  instantBullet.speed = 600;
  instantBullet.damage = 1;
  bulletGame.updateBullet(instantBullet, 0.2);
} finally { Math.random = originalRandom; }
assert.strictEqual(bulletBase.alive, true, "瞬杀不对基地生效");
assert.strictEqual(bulletBase.health, bulletBase.maxHealth - 26, "瞬杀骰子不改变基地普通扣血");

// 炸弹 / 迫击炮 / 爆炸伤害。
var explosiveGame = createGame("endless", 1);
var explosiveBase = explosiveGame.enemyBase;
var explosiveStart = explosiveBase.health;
assert.strictEqual(explosiveGame.detonatePlayerBomb({ x: explosiveBase.x, y: explosiveBase.y, damage: 40, explosionRadius: 80, playerBomb: true, bossBomb: true }), true);
assert.strictEqual(explosiveBase.health, explosiveStart - 40, "炸弹爆炸伤害基地");
assert.strictEqual(explosiveGame.detonatePlayerBomb({ x: explosiveBase.x, y: explosiveBase.y, damage: 55, explosionRadius: 90, playerMortar: true, bossBomb: true }), true);
assert.strictEqual(explosiveBase.health, explosiveStart - 95, "迫击炮爆炸伤害基地");
assert.strictEqual(explosiveGame.detonatePlayerBomb({ x: explosiveBase.x + 130, y: explosiveBase.y, damage: 40, explosionRadius: 80, playerBomb: true, bossBomb: true }), true);
assert.strictEqual(explosiveBase.health, explosiveStart - 95, "爆炸范围外不伤害基地");
assert.strictEqual(explosiveGame.detonatePlayerBomb({ x: explosiveBase.x, y: explosiveBase.y, damage: 20, explosionRadius: 0, radius: 4, mortarFragment: true, playerMortar: true, bossBomb: true }), true);
assert.strictEqual(explosiveBase.health, explosiveStart - 115, "迫击炮碎片爆炸伤害基地");

// ---------------------------------------------------------------- 出兵：每 10 秒、仅普通上限 2、初始守卫计入
var spawnGame = createGame("endless", 3);
var spawnBase = spawnGame.enemyBase;
assert.strictEqual(spawnGame.getBaseOwnedNormalCount(), 1);
spawnGame.updateEnemyBase(9.9);
assert.strictEqual(spawnGame.getBaseOwnedNormalCount(), 1, "未满 10 秒不出兵");
spawnGame.updateEnemyBase(0.11);
assert.strictEqual(spawnGame.getBaseOwnedNormalCount(), 2, "10 秒时生成 1 个普通敌坦");
assert.strictEqual(spawnBase.spawnCount, 3, "开局守卫 + 首次普通出兵 + 第 3 关起同周期的自爆车");
assert.ok(spawnBase.spawnFlash > 0, "出兵触发可辨识生成特效计时");
var spawned = baseUnits(spawnGame).find(function (enemy) { return enemy.spawnRole === "baseMinion"; });
assert.ok(spawned, "新兵标记为基地普通敌坦");
assert.ok(spawnGame.worldMap.enemyBaseSpawnCells.some(function (cell) { return cell.x === spawned.x && cell.y === spawned.y; }), "从基地相邻可行走格生成");
var spawnCell = spawnGame.worldMap.enemyBaseSpawnCells.find(function (cell) { return cell.x === spawned.x && cell.y === spawned.y; });
assert.strictEqual(spawnGame.worldMap.cells[spawnCell.row][spawnCell.column], ".", "出兵格可行走");
assert.strictEqual(spawned.health, 100, "第 3 关基地小兵沿用该关普通敌坦 HP");
spawnGame.updateEnemyBase(10);
assert.strictEqual(spawnGame.getBaseOwnedNormalCount(), 2, "基地自己产生的存活普通敌坦上限 2");
assert.strictEqual(spawnBase.spawnCount, 3, "达到上限后不再生成普通敌坦");
spawnGame.updateEnemyBase(10);
assert.strictEqual(spawnGame.getBaseOwnedNormalCount(), 2, "上限持续生效");
var firstMinion = baseUnits(spawnGame).find(function (enemy) { return enemy.spawnRole === "baseMinion"; });
firstMinion.alive = false;
spawnGame.updateEnemyBase(10);
assert.strictEqual(spawnGame.getBaseOwnedNormalCount(), 2, "腾出名额后下一次 10 秒周期补充");
assert.strictEqual(spawnBase.spawnCount, 4);

// 精英 / BOSS / 炮台 / 特殊兵种都不占“基地普通敌坦上限”的名额。
var quotaBase = spawnGame.enemyBase;
var fakeElite = TankGame.Entities.createTank(quotaBase.x, quotaBase.y + 200, "enemy");
fakeElite.isElite = true; fakeElite.baseOwned = true; fakeElite.alive = true;
var fakeBoss = TankGame.Entities.createTank(quotaBase.x + 200, quotaBase.y, "enemy");
fakeBoss.isBoss = true; fakeBoss.baseOwned = true; fakeBoss.alive = true;
spawnGame.enemies.push(fakeElite, fakeBoss);
assert.strictEqual(spawnGame.getBaseOwnedNormalCount(), 2, "精英 / BOSS 不计入普通上限");

// ---------------------------------------------------------------- 摧毁：+100 分、无零件、停兵、已有敌人继续战斗
var destroyGame = createGame("endless", 1);
var destroyBase = destroyGame.enemyBase;
destroyGame.score = 0;
destroyGame.parts = 0;
destroyGame.fieldEnergy = 0;
var partsBefore = destroyGame.parts;
var killsBefore = destroyGame.stats.kills;
destroyBase.health = 10;
destroyGame.damageEnemy(destroyBase, 10, destroyBase.x, destroyBase.y, { source: "test" });
assert.strictEqual(destroyBase.alive, false);
assert.strictEqual(destroyBase.destroyed, true);
assert.strictEqual(destroyBase.health, 0);
assert.strictEqual(destroyGame.score, 100, "摧毁基地 +100 分");
assert.strictEqual(destroyGame.parts, partsBefore, "摧毁基地不直接发零件");
assert.strictEqual(destroyGame.stats.kills, killsBefore, "基地不计普通击杀");
assert.strictEqual(destroyGame.fieldEnergy, 0, "基地不发放击杀能量");
var existingGuard = baseUnits(destroyGame)[0];
assert.ok(existingGuard && existingGuard.alive, "基地被毁后已有守卫继续存在");
var spawnsAtDeath = destroyBase.spawnCount;
destroyGame.updateEnemyBase(100);
assert.strictEqual(destroyBase.spawnCount, spawnsAtDeath, "基地被毁后立即停止出兵");
assert.strictEqual(destroyGame.getBaseOwnedNormalCount(), 1, "已有敌人保留战斗");
assert.ok(destroyBase.destroyedTimer > 0, "摧毁残骸动画计时推进");

// 基地不参与清空敌人计数 / 不需要拆基地也能过关：普通关仅钥匙回出生点。
var optionalGame = createGame("endless", 1);
optionalGame.enemies = [];
optionalGame.worldMap.key.picked = true;
optionalGame.player.x = optionalGame.worldMap.playerSpawn.x;
optionalGame.player.y = optionalGame.worldMap.playerSpawn.y;
optionalGame.updateEndlessObjectives(0.016);
assert.strictEqual(optionalGame.state, Config.states.REWARD, "不拆基地，拿钥匙回出生点即可过关");

console.log("Endless base tests: PASS");
