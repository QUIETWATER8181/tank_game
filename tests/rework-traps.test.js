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
require(path.join(root, "js", "rework-traps.js"));

function createGame(environmentId, mode) {
  localStorage._data = Object.create(null);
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
  return game;
}

function clearObstacles(game) {
  game.worldMap.obstacles = [];
  game.worldMap.obstacleGrid = null;
  game.worldMap._obstacleGridCount = 0;
}

function preparePlayer(game, health) {
  var player = game.player;
  player.alive = true;
  player.health = health || player.maxHealth;
  player.invulnerable = 0;
  player.levelShield = false;
  player.shieldCharges = 0;
  player.shieldTimer = 0;
  player.frontShieldCharges = 0;
  player.stunTimer = 0;
  player.slowTimer = 0;
  player.slipperyTimer = 0;
  player.poisonTimer = 0;
  player.poisonTickTimer = 0;
  player.x = 1000;
  player.y = 1000;
  return player;
}

function trap(game, type) {
  var found = game.traps.find(function (item) { return item.type === type && item.alive; });
  assert.ok(found, "missing trap " + type);
  return found;
}

function near(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) <= (tolerance || 0.000001), (message || "数值不符") + "：" + actual + " vs " + expected);
}

// ---------------------------------------------------------------- 数据与生成
assert.strictEqual(Object.isFrozen(TankGame.ReworkConfig.traps), true);
assert.strictEqual(TankGame.ReworkConfig.energyCans.energyGain, 20);
assert.strictEqual(TankGame.ReworkConfig.energyCans.score, 1);
var expectedCounts = {
  futureTech: { electromagneticField: 2, electromagneticBarrier: 1, highVoltageCapacitor: 2, proximityMine: 4, magneticConveyor: 1, droneStation: 1 },
  ancientRuins: { fallingTile: 5, poisonArrowWall: 2, stonePendulum: 1, rollingStone: 1, sacredBrazier: 1, sacrificeAltar: 1, resurrectionAltar: 1, sarcophagus: 1, quicksand: 1 },
  darkTunnel: { spikeTrap: 5, gasBarrel: 3 },
  forbiddenLab: { poisonPool: 2, acidDrip: 4, gasVent: 2, explosiveBarrel: 2 },
  cloudOcean: { thunderCloud: 2, whirlpool: 3, windZone: 2 },
  frostOutpost: { icePatch: 5, icicle: 3, heater: 1 }
};
TankGame.ReworkConfig.environments.forEach(function (environment) {
  var game = createGame(environment.id);
  var counts = {};
  game.traps.forEach(function (item) { counts[item.type] = (counts[item.type] || 0) + 1; });
  assert.deepStrictEqual(counts, expectedCounts[environment.id], environment.id + " 机关池");
  assert.strictEqual(game.traps.filter(function (trap) { return trap.baseDefense === true; }).length, 2, environment.id + " 基地外围固定防御机关 2 个");
  assert.strictEqual(game.energyCans.length, 2, "即使没解锁场地技能，每个环境关卡仍有 2 个能量罐实体");
  assert.strictEqual(game.worldMap.obstacles.filter(function (obstacle) { return obstacle.kind === "C"; }).length, 2);
  assert.strictEqual(game.endlessFieldSkill, null, "生成机关/能量罐不要求解锁技能");
  var variants = TankGame.ReworkConfig.environmentVariants[environment.id];
  assert.ok(variants.eliteVariants.length >= 2 && variants.eliteVariants.length <= 3, "每环境 2–3 个环境精英变体");
  assert.strictEqual(variants.boss.id.indexOf(environment.id + ".boss"), 0);
  assert.ok(variants.eliteVariants.every(function (variant) { return variant.status === "active" && variant.activeSkill && variant.affix; }));
});
var variantGame = createGame("futureTech");
variantGame.endlessLevel = 3;
variantGame.resetWorld(true);
variantGame.state = TankGame.Config.states.PLAYING;
var envElite = variantGame.enemies.find(function (enemy) { return enemy.eliteVariant === "environment"; });
assert.ok(envElite && envElite.variantId && envElite.variantStatus === "active", "环境精英带稳定 variantId 并可运行");
variantGame.endlessLevel = 6;
variantGame.resetWorld(true);
var envBoss = variantGame.findLevelBoss();
assert.ok(envBoss && envBoss.variantId === "futureTech.boss" && envBoss.variantStatus === "active", "环境 BOSS 带稳定 variantId 并可运行");

// ---------------------------------------------------------------- 能量罐实体
var canGame = createGame("futureTech");
clearObstacles(canGame);
preparePlayer(canGame);
canGame.score = 0;
canGame.fieldEnergy = 0;
var can = canGame.energyCans[0];
can.x = 100; can.y = 100; can.width = 44; can.height = 44; can.hp = 40; can.maxHp = 40; can.alive = true;
canGame.worldMap.obstacles = [can];
canGame.worldMap.obstacleGrid = null;
canGame.worldMap._obstacleGridCount = 1;
var canBullet = TankGame.Entities.createBullet(80, 122, 0, "player");
canGame.updateBullet(canBullet, 0.1);
assert.strictEqual(canBullet.alive, false, "子弹会被能量罐实体挡住");
assert.strictEqual(can.hp, 15, "能量罐 HP40 吃 25 伤害");
assert.strictEqual(can.alive, true);
var canBullet2 = TankGame.Entities.createBullet(80, 122, 0, "player");
canGame.updateBullet(canBullet2, 0.1);
assert.strictEqual(can.alive, false, "第二发击破能量罐");
assert.strictEqual(canGame.score, 1, "击破能量罐 +1 分");
assert.strictEqual(canGame.fieldEnergy, 20, "击破能量罐 +20% 能量");
assert.strictEqual(canGame.worldMap.obstacles.indexOf(can), -1, "击破后障碍物移除");

var enemyCan = canGame.spawnEnergyCan();
assert.ok(enemyCan, "可以刷新能量罐");
enemyCan.hp = 1;
canGame.score = 0; canGame.fieldEnergy = 0;
canGame.onEnergyCanHit(enemyCan, { team: "enemy", damage: 10 });
assert.strictEqual(enemyCan.alive, false);
assert.strictEqual(canGame.score, 0, "敌方击破能量罐不给玩家分数");
assert.strictEqual(canGame.fieldEnergy, 0);
var respawnGame = createGame("futureTech");
var firstCan = respawnGame.energyCans[0];
respawnGame.breakEnergyCan(firstCan, true);
assert.strictEqual(respawnGame.energyCans.length, 1);
respawnGame._energyCanTimer = 0.01;
respawnGame.updateEnergyCans(0.02);
assert.strictEqual(respawnGame.energyCans.length, 2, "能量罐会按间隔刷新回上限");

// ---------------------------------------------------------------- 未来科技
var tech = createGame("futureTech");
clearObstacles(tech);
tech.enemies = [];
var techPlayer = preparePlayer(tech);
var field = trap(tech, "electromagneticField");
techPlayer.x = field.x; techPlayer.y = field.y;
field.cycleTimer = TankGame.ReworkConfig.traps.electromagneticField.warning - 0.01;
var hpBeforeField = techPlayer.health;
tech.updateTraps(0.02);
assert.strictEqual(field.phase, "active");
assert.strictEqual(techPlayer.health, hpBeforeField - 2, "电磁场激活每 0.25s 造成暂定 2 点持续伤害");
assert.strictEqual(tech.fieldEnergy, 0, "持续伤害不加受击能量");
tech.fieldMechanicalActive = true;
techPlayer.levelShield = true;
techPlayer.shieldCharges = 1;
field.tickTimer = 0;
var hpWithShield = techPlayer.health;
tech.updateTraps(0.01);
assert.strictEqual(techPlayer.health, hpWithShield, "机械飞升后护盾存在时免疫电磁伤害");
tech.fieldMechanicalActive = false;

var barrier = trap(tech, "electromagneticBarrier");
techPlayer.x = barrier.x; techPlayer.y = barrier.y;
techPlayer.invulnerable = 0; techPlayer.levelShield = false; techPlayer.shieldCharges = 0;
barrier.tickTimer = 0.01;
var hpBeforeBarrier = techPlayer.health;
tech.updateTraps(0.02);
assert.strictEqual(techPlayer.health, hpBeforeBarrier - 2, "穿过电磁栏杆受持续电磁伤害");
barrier.parts[0].hp = 1;
tech.bullets = [TankGame.Entities.createBullet(barrier.parts[0].x, barrier.parts[0].y, 0, "player")];
tech.bullets[0].previousX = tech.bullets[0].x; tech.bullets[0].previousY = tech.bullets[0].y;
tech.handleTrapBulletHits();
assert.strictEqual(barrier.broken, true, "打掉一根电缆柱后栏杆失效");
barrier.tickTimer = 0.01;
var hpAfterBrokenBarrier = techPlayer.health;
tech.updateTraps(0.02);
assert.strictEqual(techPlayer.health, hpAfterBrokenBarrier);

var capacitor = trap(tech, "highVoltageCapacitor");
techPlayer.x = capacitor.x + 40; techPlayer.y = capacitor.y;
techPlayer.health = techPlayer.maxHealth;
techPlayer.levelShield = false; techPlayer.shieldCharges = 0; techPlayer.invulnerable = 0;
var enemyNearCap = TankGame.Entities.createTank(capacitor.x + 50, capacitor.y, "enemy");
enemyNearCap.health = 500; enemyNearCap.maxHealth = 500; enemyNearCap.bulletDamage = 20; enemyNearCap.alive = true;
tech.enemies = [enemyNearCap];
var nearbyTrap = field;
nearbyTrap.x = capacitor.x + 80; nearbyTrap.y = capacitor.y;
nearbyTrap.disabledTimer = 0;
tech.destroyTrap(capacitor, true);
assert.strictEqual(capacitor.alive, false);
assert.strictEqual(techPlayer.health, techPlayer.maxHealth - 20, "高压电容箱对范围内玩家造成暂定20伤害");
assert.strictEqual(techPlayer.stunTimer, 1.5, "玩家被暂停1.5s");
assert.strictEqual(enemyNearCap.health, 440, "范围内敌人受到暂定60伤害");
assert.strictEqual(enemyNearCap.stunTimer, 3, "敌人被暂停3s");
assert.strictEqual(nearbyTrap.disabledTimer, 5, "附近陷阱短路5s");

var mine = trap(tech, "proximityMine");
techPlayer.x = mine.x + 8; techPlayer.y = mine.y;
techPlayer.health = techPlayer.maxHealth; techPlayer.invulnerable = 0; techPlayer.stunTimer = 0;
mine.state = "armed";
tech.updateTraps(0.01);
assert.strictEqual(mine.state, "warning", "地雷靠近后先预警");
assert.strictEqual(techPlayer.health, techPlayer.maxHealth, "预警期间不立即爆炸");
tech.updateTraps(0.81);
assert.strictEqual(mine.alive, false);
assert.strictEqual(techPlayer.health, techPlayer.maxHealth - 30, "延迟后爆炸造成暂定30伤害");

var conveyor = trap(tech, "magneticConveyor");
techPlayer.x = conveyor.x; techPlayer.y = conveyor.y;
var conveyorStart = conveyor.angle === 0 ? techPlayer.x : techPlayer.y;
tech.updateTraps(0.1);
var conveyorAfter = conveyor.angle === 0 ? techPlayer.x : techPlayer.y;
assert.ok(conveyorAfter > conveyorStart, "传送带把坦克向指定方向推");
var pushedBullet = TankGame.Entities.createBullet(conveyor.x, conveyor.y, Math.PI, "player");
var bulletStartX = pushedBullet.x, bulletStartY = pushedBullet.y;
tech.bullets = [pushedBullet];
tech.updateTraps(0.1);
assert.ok(pushedBullet.x !== bulletStartX || pushedBullet.y !== bulletStartY, "传送带也推动子弹");
conveyor.parts[0].hp = 1;
var conveyorBullet = TankGame.Entities.createBullet(conveyor.parts[0].x, conveyor.parts[0].y, 0, "player");
conveyorBullet.previousX = conveyorBullet.x; conveyorBullet.previousY = conveyorBullet.y;
tech.bullets = [conveyorBullet];
tech.handleTrapBulletHits();
assert.strictEqual(conveyor.broken, true, "打掉控制箱后传送带停用");
techPlayer.x = conveyor.x; techPlayer.y = conveyor.y;
var stoppedX = techPlayer.x, stoppedY = techPlayer.y;
tech.updateTraps(0.1);
assert.strictEqual(techPlayer.x, stoppedX);
assert.strictEqual(techPlayer.y, stoppedY);

var station = trap(tech, "droneStation");
tech.enemies = [];
tech.bullets = [];
station.spawnTimer = 0.01;
tech.updateTraps(0.02);
assert.strictEqual(station.drones.length, 1, "无人机站点开始放无人机");
var drone = station.drones[0];
assert.strictEqual(drone.isDrone, true);
assert.strictEqual(drone.health, 1);
assert.strictEqual(drone.bulletDamage, 5);
for (var droneIndex = 0; droneIndex < 3; droneIndex += 1) {
  station.spawnTimer = 0.01;
  tech.updateTraps(0.02);
}
assert.strictEqual(station.drones.filter(function (item) { return item.alive; }).length, 3, "附近最多3个无人机");
techPlayer.x = drone.x + 80; techPlayer.y = drone.y;
drone.droneFireTimer = 0.01;
tech.updateDrones(0.02);
assert.ok(tech.bullets.some(function (bullet) { return bullet.isDroneBullet && bullet.damage === 5; }), "无人机发射暂定5伤害子弹");
var scoreBeforeStation = tech.score;
var energyBeforeStation = tech.fieldEnergy;
tech.destroyTrap(station, true);
assert.strictEqual(tech.score, scoreBeforeStation + 4, "击破无人机站点 +4分");
assert.strictEqual(tech.fieldEnergy, Math.min(100, energyBeforeStation + 12), "击破无人机站点 +12%能量");
var dronesAfterStation = tech.enemies.filter(function (enemy) { return enemy.isDrone && enemy.alive; }).length;
station.spawnTimer = 0.01;
tech.updateTraps(0.02);
assert.strictEqual(tech.enemies.filter(function (enemy) { return enemy.isDrone && enemy.alive; }).length, dronesAfterStation, "站点被毁后不再产生无人机");
var scoreBeforeDroneKill = tech.score;
var energyBeforeDroneKill = tech.fieldEnergy;
tech.registerEnemyKill(drone);
assert.strictEqual(tech.score, scoreBeforeDroneKill, "无人机不给分");
assert.strictEqual(tech.fieldEnergy, energyBeforeDroneKill, "无人机不给能量");
var droneOnly = createGame("futureTech");
droneOnly.enemies = [drone];
droneOnly.state = TankGame.Config.states.PLAYING;
droneOnly.update(1 / 60);
assert.strictEqual(droneOnly.state, TankGame.Config.states.PLAYING, "无尽新规则下清场不自动过关");
droneOnly.worldMap.key.picked = true;
droneOnly.player.x = droneOnly.worldMap.playerSpawn.x;
droneOnly.player.y = droneOnly.worldMap.playerSpawn.y;
droneOnly.updateEndlessObjectives(0);
assert.strictEqual(droneOnly.state, TankGame.Config.states.REWARD, "无人机不影响钥匙 + 出生点通关判定");

// ---------------------------------------------------------------- 古老遗迹
var ruins = createGame("ancientRuins");
clearObstacles(ruins);
ruins.enemies = [];
var ruinsPlayer = preparePlayer(ruins);
var tile = trap(ruins, "fallingTile");
ruinsPlayer.x = tile.x; ruinsPlayer.y = tile.y;
ruins.updateTraps(0.01);
assert.strictEqual(tile.state, "warning");
ruins.updateTraps(0.61);
assert.strictEqual(tile.state, "collapsed");
near(ruinsPlayer.health, 125 * 0.8, 0.001, "陷落地砖造成20%最大生命伤害");
assert.strictEqual(ruinsPlayer.slowTimer, 2);
assert.strictEqual(ruinsPlayer.slowMultiplier, 0.6);
ruins.updateTraps(8.01);
assert.strictEqual(tile.state, "idle", "8s后地砖恢复");

var arrowWall = trap(ruins, "poisonArrowWall");
ruinsPlayer.x = arrowWall.x + 200; ruinsPlayer.y = arrowWall.y;
ruinsPlayer.alive = true; ruinsPlayer.health = ruinsPlayer.maxHealth; ruinsPlayer.invulnerable = 0; ruinsPlayer.poisonTimer = 0;
ruins.trapProjectiles = [];
ruins.updateTraps(0.01);
assert.strictEqual(ruins.trapProjectiles.length, 1, "同行触发毒箭");
assert.strictEqual(arrowWall.cooldown, 2.5);
ruins.updateTrapProjectiles(0.2);
ruins.updateTrapProjectiles(0.2);
near(ruinsPlayer.health, 125 * 0.92, 0.001, "毒箭命中造成8%最大生命伤害");
assert.strictEqual(ruinsPlayer.poisonTimer, 3);
var hpBeforePoisonTick = ruinsPlayer.health;
ruins.updatePlayerStatusEffects(1.01);
near(ruinsPlayer.health, hpBeforePoisonTick - 125 * 0.02, 0.001, "毒每秒2%最大生命");

var pendulum = trap(ruins, "stonePendulum");
ruinsPlayer.alive = true; ruinsPlayer.health = ruinsPlayer.maxHealth; ruinsPlayer.invulnerable = 0; ruinsPlayer.stunTimer = 0;
pendulum.swingTime = TankGame.ReworkConfig.traps.stonePendulum.period * 0.25;
pendulum.playerHitCooldown = 0;
ruins.updateTraps(0.000001);
ruinsPlayer.x = pendulum.headX; ruinsPlayer.y = pendulum.headY;
ruins.updateTraps(0.01);
near(ruinsPlayer.health, 125 * 0.82, 0.001, "石摆锤命中造成18%最大生命伤害");
assert.ok(pendulum.playerHitCooldown > 0, "同一目标0.8s内不重复受伤");

var stone = trap(ruins, "rollingStone");
stone.direction = 0;
ruinsPlayer.x = stone.x + 5; ruinsPlayer.y = stone.y;
ruinsPlayer.alive = true; ruinsPlayer.health = ruinsPlayer.maxHealth; ruinsPlayer.invulnerable = 0;
ruins.updateTraps(0.01);
assert.strictEqual(stone.state, "warning");
ruins.updateTraps(0.71);
assert.strictEqual(stone.state, "rolling");
ruins.updateTraps(0.1);
near(ruinsPlayer.health, 125 * 0.75, 0.001, "滚石命中造成25%最大生命伤害");
ruins.updateTraps(1.5);
assert.strictEqual(stone.state, "recovering");
ruins.updateTraps(8.01);
assert.strictEqual(stone.state, "idle", "滚石8s重置");

var brazier = trap(ruins, "sacredBrazier");
ruinsPlayer.x = brazier.x; ruinsPlayer.y = brazier.y;
ruinsPlayer.alive = true; ruinsPlayer.health = ruinsPlayer.maxHealth; ruinsPlayer.invulnerable = 0;
brazier.tickTimer = 0;
ruins.updateTraps(0.01);
near(ruinsPlayer.health, 125 * 0.96, 0.001, "圣火盆每0.5s扣4%最大生命");

var sacrifice = trap(ruins, "sacrificeAltar");
ruinsPlayer.x = sacrifice.x; ruinsPlayer.y = sacrifice.y;
ruinsPlayer.health = 100; ruinsPlayer.maxHealth = 100;
ruinsPlayer.levelShield = true; ruinsPlayer.shieldCharges = 2; ruinsPlayer.invulnerable = 999;
ruins.fieldEnergy = 0;
ruins.updateTraps(0.51);
assert.strictEqual(sacrifice.used, true);
near(ruinsPlayer.health, 85, 0.001, "献祭扣15%最大生命且不经过护盾/无敌");
assert.strictEqual(ruinsPlayer.shieldCharges, 2, "护盾不吸收献祭扣血");
assert.strictEqual(ruins.fieldEnergy, 15, "献祭获得15%能量");
assert.strictEqual(sacrifice.destructible, false, "献祭祭坛不可破坏");
var lowSacrifice = trap(createGame("ancientRuins"), "sacrificeAltar");
assert.strictEqual(lowSacrifice.destructible, false);
ruins.updateTraps(0.6);
assert.strictEqual(ruins.fieldEnergy, 15, "每个祭坛只能用一次");

var resurrect = trap(ruins, "resurrectionAltar");
var healTarget = TankGame.Entities.createTank(resurrect.x + 30, resurrect.y, "enemy");
healTarget.health = 50; healTarget.maxHealth = 100; healTarget.alive = true;
ruins.enemies = [healTarget];
resurrect.pulseTimer = 0.01;
ruins.updateTraps(0.02);
near(healTarget.health, 54, 0.001, "复活祭坛每10s治疗范围内敌人4%最大生命");

var sarcophagus = trap(ruins, "sarcophagus");
var reviveTarget = TankGame.Entities.createTank(sarcophagus.x + 40, sarcophagus.y, "enemy");
reviveTarget.health = 100; reviveTarget.maxHealth = 100; reviveTarget.bulletDamage = 20; reviveTarget.alive = true;
ruins.enemies = [reviveTarget];
ruins.score = 0; ruins.fieldEnergy = 0;
ruins.damageEnemy(reviveTarget, 9999, reviveTarget.x, reviveTarget.y);
assert.strictEqual(reviveTarget.alive, false);
assert.ok(sarcophagus.pendingRevive && sarcophagus.pendingRevive.enemy === reviveTarget, "首个敌人死亡时石棺预约1s后复活");
var scoreAfterFirstKill = ruins.score;
var energyAfterFirstKill = ruins.fieldEnergy;
ruins.updateTraps(1.01);
assert.strictEqual(reviveTarget.alive, true, "1s后复活");
near(reviveTarget.health, 50, 0.001, "复活为50%最大生命");
assert.strictEqual(reviveTarget.extraShieldCharges, 1, "复活带1层护盾");
assert.strictEqual(sarcophagus.used, true);
ruins.damageEnemy(reviveTarget, 10, reviveTarget.x, reviveTarget.y);
assert.strictEqual(reviveTarget.extraShieldCharges, 0, "额外护盾抵挡一次伤害");
near(reviveTarget.health, 50, 0.001);
ruins.damageEnemy(reviveTarget, 9999, reviveTarget.x, reviveTarget.y);
assert.strictEqual(ruins.score, scoreAfterFirstKill, "复活后的敌人再次被击破不再给分");
assert.strictEqual(ruins.fieldEnergy, energyAfterFirstKill, "复活后的敌人再次被击破不再给能量");
assert.strictEqual(sarcophagus.pendingRevive, null, "同一敌人不会被第二次复活");

var quicksand = trap(ruins, "quicksand");
ruinsPlayer.x = quicksand.x + 60; ruinsPlayer.y = quicksand.y;
ruinsPlayer.health = 100; ruinsPlayer.maxHealth = 100; ruinsPlayer.invulnerable = 0;
var sandDistance = Math.hypot(ruinsPlayer.x - quicksand.x, ruinsPlayer.y - quicksand.y);
ruins.updateTraps(0.1);
assert.ok(Math.hypot(ruinsPlayer.x - quicksand.x, ruinsPlayer.y - quicksand.y) < sandDistance, "流沙向中心牵引");
assert.strictEqual(ruinsPlayer.slowMultiplier, 0.6);

// ---------------------------------------------------------------- 阴暗地道 / 禁区密所
var tunnel = createGame("darkTunnel");
clearObstacles(tunnel);
tunnel.enemies = [];
var tunnelPlayer = preparePlayer(tunnel);
var spikes = trap(tunnel, "spikeTrap");
spikes.cycleTimer = TankGame.ReworkConfig.traps.spikeTrap.warning - 0.01;
tunnelPlayer.x = spikes.x; tunnelPlayer.y = spikes.y;
tunnel.updateTraps(0.02);
assert.strictEqual(spikes.phase, "active");
near(tunnelPlayer.health, 125 * 0.8, 0.001, "地刺造成20%最大生命伤害");
var healthAfterSpike = tunnelPlayer.health;
tunnel.updateTraps(0.05);
assert.strictEqual(tunnelPlayer.health, healthAfterSpike, "同一轮地刺只命中一次");

var gasBarrel = trap(tunnel, "gasBarrel");
var secondBarrel = tunnel.traps.filter(function (item) { return item.type === "gasBarrel" && item !== gasBarrel; })[0];
secondBarrel.x = gasBarrel.x + 110; secondBarrel.y = gasBarrel.y;
tunnelPlayer.x = gasBarrel.x - 100; tunnelPlayer.y = gasBarrel.y;
tunnelPlayer.health = tunnelPlayer.maxHealth; tunnelPlayer.invulnerable = 0;
var barrelEnemy = TankGame.Entities.createTank(gasBarrel.x - 60, gasBarrel.y, "enemy");
barrelEnemy.health = 200; barrelEnemy.maxHealth = 200; barrelEnemy.alive = true;
tunnel.enemies = [barrelEnemy];
tunnel.score = 0;
tunnel.destroyTrap(gasBarrel, true);
near(tunnelPlayer.health, 125 * 0.75, 0.001, "瓦斯桶爆炸造成25%最大生命伤害");
assert.strictEqual(barrelEnemy.health, 140, "爆炸对范围内敌人造成暂定60伤害");
assert.strictEqual(secondBarrel.alive, false, "邻近爆炸桶连锁爆炸");
assert.strictEqual(tunnel.score, 0, "陷阱爆炸不给玩家分数");

var lab = createGame("forbiddenLab");
clearObstacles(lab);
lab.enemies = [];
var labPlayer = preparePlayer(lab);
var pool = trap(lab, "poisonPool");
labPlayer.x = pool.x; labPlayer.y = pool.y;
pool.tickTimer = 0;
lab.updateTraps(0.01);
near(labPlayer.health, 125 * 0.98, 0.001, "毒液池每0.5s扣2%最大生命");
var drip = trap(lab, "acidDrip");
labPlayer.x = drip.x + 200; labPlayer.y = drip.y + 200;
labPlayer.health = labPlayer.maxHealth; labPlayer.invulnerable = 0;
drip.cycleTimer = 0.01;
lab.updateTraps(0.02);
assert.strictEqual(drip.state, "warning");
assert.strictEqual(drip.targetX, labPlayer.x);
lab.updateTraps(0.81);
near(labPlayer.health, 125 * 0.85, 0.001, "酸液滴落造成15%最大生命伤害");
var vent = trap(lab, "gasVent");
vent.cycleTimer = TankGame.ReworkConfig.traps.gasVent.warning - 0.01;
vent.tickTimer = 0;
labPlayer.x = vent.x; labPlayer.y = vent.y;
labPlayer.health = labPlayer.maxHealth; labPlayer.invulnerable = 0;
lab.updateTraps(0.02);
assert.strictEqual(vent.phase, "active");
near(labPlayer.health, 125 * 0.98, 0.001, "毒气喷口持续伤害");

// ---------------------------------------------------------------- 云端海洋
var cloud = createGame("cloudOcean");
clearObstacles(cloud);
cloud.enemies = [];
var cloudPlayer = preparePlayer(cloud);
var thunder = trap(cloud, "thunderCloud");
cloudPlayer.x = thunder.x + 200; cloudPlayer.y = thunder.y + 200;
cloudPlayer.health = cloudPlayer.maxHealth; cloudPlayer.invulnerable = 0;
var thunderTarget = TankGame.Entities.createTank(cloudPlayer.x, cloudPlayer.y, "enemy");
thunderTarget.health = 100; thunderTarget.maxHealth = 100; thunderTarget.alive = true;
cloud.enemies = [thunderTarget];
thunder.cycleTimer = 0.01;
cloud.updateTraps(0.02);
assert.strictEqual(thunder.state, "warning");
near(cloudPlayer.health, cloudPlayer.maxHealth, 0.001, "雷云预警期间不伤血");
cloud.updateTraps(1.01);
near(cloudPlayer.health, 125 * 0.75, 0.001, "雷云命中玩家25%最大生命");
near(thunderTarget.health, 75, 0.001, "雷云同时伤害范围内敌人25%最大生命");

var whirlpool = trap(cloud, "whirlpool");
cloudPlayer.x = whirlpool.x + 60; cloudPlayer.y = whirlpool.y;
var whirlDistance = Math.hypot(cloudPlayer.x - whirlpool.x, cloudPlayer.y - whirlpool.y);
cloud.updateTraps(0.1);
assert.ok(Math.hypot(cloudPlayer.x - whirlpool.x, cloudPlayer.y - whirlpool.y) < whirlDistance, "漩涡牵引玩家");
assert.strictEqual(cloudPlayer.slowMultiplier, 0.75);
var wind = trap(cloud, "windZone");
cloudPlayer.x = wind.x; cloudPlayer.y = wind.y;
cloudPlayer.slowTimer = 0; cloudPlayer.slowMultiplier = 1;
var windBefore = wind.angle === 0 ? cloudPlayer.x : cloudPlayer.y;
cloud.updateTraps(0.1);
var windAfter = wind.angle === 0 ? cloudPlayer.x : cloudPlayer.y;
assert.ok(windAfter > windBefore, "狂风带推动坦克");
cloud.fieldParadiseTimer = 1;
cloud.updateEnvironmentContent(0.01);
assert.strictEqual(cloud.traps.some(function (item) { return item.type === "thunderCloud" || item.type === "whirlpool"; }), false, "天堂制造后雷云与漩涡消失");
assert.ok(cloud.traps.some(function (item) { return item.type === "windZone"; }), "其余陷阱翻转仍待定，狂风带保留");

// ---------------------------------------------------------------- 寒霜前哨
var frost = createGame("frostOutpost");
clearObstacles(frost);
frost.enemies = [];
var frostPlayer = preparePlayer(frost);
var ice = trap(frost, "icePatch");
frostPlayer.x = ice.x; frostPlayer.y = ice.y;
frost.updateTraps(0.01);
assert.ok(frostPlayer.slipperyTimer > 0, "冰面施加打滑/转向慢状态");
var icicle = trap(frost, "icicle");
frostPlayer.x = icicle.x + 200; frostPlayer.y = icicle.y + 200;
frostPlayer.health = frostPlayer.maxHealth; frostPlayer.invulnerable = 0;
icicle.cycleTimer = 0.01;
frost.updateTraps(0.02);
frost.updateTraps(0.76);
near(frostPlayer.health, 125 * 0.82, 0.001, "落冰造成18%最大生命伤害");

var heater = trap(frost, "heater");
var nearEnemy = TankGame.Entities.createTank(heater.x + 50, heater.y, "enemy");
var farEnemy = TankGame.Entities.createTank(heater.x + 500, heater.y, "enemy");
[nearEnemy, farEnemy].forEach(function (enemy) {
  enemy.health = 100; enemy.maxHealth = 100; enemy.bulletDamage = 20; enemy.alive = true; enemy.mode = Object.assign({}, frost.getEnemyMode(frost.getActiveLevelConfig()));
});
frost.enemies = [nearEnemy, farEnemy];
frost.unlockFieldSkill("bitterWinter");
frost.fieldEnergy = 50;
assert.strictEqual(frost.activateFieldSkill(), true, "解锁后的凛冽寒冬可用");
assert.strictEqual(frost.fieldWinterActive, true);
frost.updateFieldSkills(3.1);
assert.strictEqual(farEnemy.winterFrozen, true, "取暖器范围外的敌人被冻结");
assert.strictEqual(farEnemy.mode.enemySpeed, 0);
assert.strictEqual(nearEnemy.winterFrozen, false, "取暖器保护附近敌人不被冻结");
assert.ok(nearEnemy.mode.enemySpeed > 0);
var farTrap = trap(frost, "icicle");
farTrap.x = heater.x + 500; farTrap.y = heater.y;
frost.updateTraps(0.01);
assert.strictEqual(farTrap.frozen, true, "凛冬也会冻结取暖器范围外的机关");
assert.strictEqual(heater.frozen, false, "取暖器本体不被冻结");
frost.destroyTrap(heater, true);
frost.updateFieldSkills(0.01);
assert.strictEqual(nearEnemy.winterFrozen, true, "打掉取暖器后附近敌人也被冻结");

console.log("Rework trap and environment tests: PASS");
