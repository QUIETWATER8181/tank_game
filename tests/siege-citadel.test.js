"use strict";

// 2026-12-25 M1：未来科技无尽攻城城堡（真碰撞、门 / 侧墙 / 绞盘、供能护盾、维修、警报、核心奖励）。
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
require(path.join(root, "js", "siege-art.js"));
var Config = TankGame.Config;
var Rework = TankGame.ReworkConfig;
var Siege = TankGame.SiegeCitadel;
var Map = TankGame.Map;

function createGame(level, environmentId) {
  Object.keys(storage).forEach(function (key) { delete storage[key]; });
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { x: 900, y: 450, down: false, pressed: false, inside: false },
    isDown: function () { return false; }, reset: function () {}, setCamera: function () {}
  };
  var game = new TankGame.Game(canvas, input);
  if (environmentId) { game.environmentOverride = environmentId; }
  game.setMode("endless");
  // 2027-01-02：环境顺序按本局种子洗牌；测试固定为默认固定顺序（洗牌由 rework-rules 单测覆盖），
  // 保持「第 1 关 = futureTech 固定落点」等环境相关断言的确定性。
  game.endlessEnvironmentOrder = TankGame.ReworkConfig.endlessEnvironmentOrder.slice();
  game.endlessLevel = level || 1;
  game.resetWorld(false);
  game.state = Config.states.PLAYING;
  game.player.invulnerable = 0;
  game.player.x = 1000;
  game.player.y = 1000;
  return game;
}

function removeEnemies(game) {
  game.enemies = [];
  return game;
}

function bulletHit(game, x, y, angle, distance, damage) {
  var bullet = TankGame.Entities.createBullet(x, y, angle, "player");
  bullet.speed = 600;
  bullet.damage = damage || 30;
  game.updateBullet(bullet, distance / 600);
  return bullet;
}

// ---------------------------------------------------------------- 初始化：城池、净空、机关、守军
var game = createGame(1);
var citadel = game.siege;
assert.ok(citadel, "未来科技第 1 关启用城堡");
assert.strictEqual(game.worldMap.siege, citadel);
assert.strictEqual(game.worldMap.enemyBase, citadel.core);
assert.strictEqual(game.enemyBase, citadel.core, "enemyBase 兼容句柄指向核心");
assert.strictEqual(citadel.core.maxHealth, 560, "第 1 关核心 HP 沿用 500 + 60×1");
assert.strictEqual(citadel.core.health, 560);
assert.strictEqual(citadel.core.x, 5450);
assert.strictEqual(citadel.core.y, 1390);
assert.strictEqual(citadel.gate.state, "closed");
assert.strictEqual(citadel.breach.alive, true);
assert.strictEqual(citadel.walls.length, 8, "放大后八段外墙（含南面阶梯墙）");
assert.strictEqual(citadel.turrets.length, 3);
assert.strictEqual(game.enemies.filter(function (enemy) { return enemy.spawnRole === "baseTurret"; }).length, 3, "2 门炮塔 + 1 内院炮塔");
assert.strictEqual(game.enemies.filter(function (enemy) { return enemy.spawnRole === "baseTurret" && enemy.turretWeapon === "bullet"; }).length, 3, "第 1 关炮塔都是普通弹");
assert.ok(game.enemies.filter(function (enemy) { return enemy.spawnRole === "baseTurret"; }).every(function (enemy) {
  return enemy.health === Rework.fixedTurret.health && enemy.health === 200 && enemy.isTurret === true;
}), "三座炮塔沿用固定炮台 200 HP 模板");
var garrison = game.enemies.filter(function (enemy) { return enemy.baseGarrison; });
assert.strictEqual(garrison.length, 2);
assert.deepStrictEqual(garrison.map(function (enemy) { return [enemy.x, enemy.y]; }), [[5150, 1620], [5750, 1620]], "常驻守军在内院西 / 东两个固定点");
assert.ok(garrison.every(function (enemy) { return enemy.baseNormal === false && enemy.isBaseDefense === true; }));
assert.strictEqual(game.getBaseOwnedNormalCount(), 1, "开局守卫仍计入自产普通上限");
assert.deepStrictEqual(game.enemies.filter(function (enemy) { return enemy.baseNormal; }).map(function (enemy) { return [enemy.x, enemy.y]; }),
  [[4960, 1920]], "守卫从南门外出兵垫出现");
assert.strictEqual(Map.queryObstacles(game.worldMap, 4800, 1140, 6119, 2159).length, 0, "攻城净空无静态障碍");
assert.ok(game.worldMap.keyCandidates.every(function (point) {
  return point.x < 4800 || point.x > 6120 || point.y < 1140 || point.y > 2160;
}), "钥匙候选不落在城堡净空");
assert.strictEqual(Map.validate(game.worldMap).siegeRoutesClear, true, "四条路线与实体外墙保持净距");
assert.strictEqual(Map.validate(game.worldMap).routeCount, 4);

var fixedTraps = game.traps.filter(function (trap) { return trap.siegeTrap; });
assert.strictEqual(fixedTraps.length, 3, "第 1 关：2 基地防御 + 1 第二层电容箱");
assert.strictEqual(game.traps.filter(function (trap) { return trap.baseDefense; }).length, 2);
assert.deepStrictEqual(fixedTraps.filter(function (trap) { return trap.baseDefense; }).map(function (trap) { return [trap.type, trap.x, trap.y]; }),
  [["proximityMine", 5060, 1878], ["proximityMine", 5110, 1725]], "两个地雷在门外 / 内门固定落点");
var capacitor = fixedTraps.find(function (trap) { return trap.type === "highVoltageCapacitor"; });
assert.ok(capacitor && capacitor.x === 5020 && capacitor.y === 1420, "第二层电容箱在 W 点");
assert.strictEqual(capacitor.baseDefense, undefined, "第二层机关不冒充 2 个 baseDefenseTraps");
assert.strictEqual(game.traps.length, 15, "未来科技第 1 关总机关 15：基础随机 8 + 方案A额外 4 + 基地 2 + 第二层 1");
assert.strictEqual(Rework.environmentTrapPools.futureTech.reduce(function (sum, entry) { return sum + entry.count; }, 0), 8, "基础随机池配额保持 8，额外数量由方案A配置叠加");
assert.deepStrictEqual(Rework.trapPlacement.randomTrapScaling, { enabled: true, baseExtra: 4, extraPerLayer: 2, maxExtra: 12 }, "方案A配置");
assert.strictEqual(game._randomTrapLayer, 1);
assert.strictEqual(game._randomTrapExtra, 4);
assert.ok(game.traps.filter(function (trap) { return !trap.siegeTrap; }).every(function (trap) {
  var reserve = game.worldMap.siegeReserve;
  return trap.x < reserve.x || trap.x > reserve.x + reserve.width || trap.y < reserve.y || trap.y > reserve.y + reserve.height;
}), "额外随机机关仍只落在城堡净空之外");

var stageThree = createGame(3);
var stageThreeFixed = stageThree.traps.filter(function (trap) { return trap.siegeTrap; });
assert.strictEqual(stageThreeFixed.length, 4, "第 3 关再加电磁场");
assert.strictEqual(stageThreeFixed.find(function (trap) { return trap.type === "electromagneticField"; }).powerRequired, true);
assert.strictEqual(stageThree.traps.length, 16, "未来科技第 3 关总机关 16：随机 12 + 基地 2 + 第二层 2");
assert.strictEqual(stageThree.enemies.find(function (enemy) { return enemy.siegeTurretId === "inner"; }).turretWeapon, "mortar", "内院炮塔第 3 关用迫击炮");
var stageFive = createGame(5);
assert.strictEqual(stageFive.traps.filter(function (trap) { return trap.siegeTrap; }).length, 5, "第 5 关再加无人机站点");
assert.strictEqual(stageFive.traps.length, 17, "未来科技第 5 关总机关 17：随机 12 + 基地 2 + 第二层 3");
assert.strictEqual(stageFive.traps.find(function (trap) { return trap.type === "droneStation" && trap.secondLayer; }).powerRequired, true);

// 夜班试点：阴暗地道启用新城堡，使用同一套几何但环境 ID 跟随地图。
var tunnelGame = createGame(1, "darkTunnel");
assert.ok(tunnelGame.siege, "阴暗地道启用新城堡");
assert.strictEqual(tunnelGame.siege.environmentId, "darkTunnel");
assert.strictEqual(tunnelGame.siege.id, "darkTunnel-citadel");
assert.strictEqual(tunnelGame.worldMap.siege, tunnelGame.siege);
assert.strictEqual(tunnelGame.traps.filter(function (trap) { return trap.siegeTrap; }).length, 3, "阴暗地道第 1 关：2 基地防御 + 1 瓦斯桶");
assert.strictEqual(tunnelGame.traps.length, 12, "阴暗地道第 1 关：随机 5 + 方案A额外 4 + 基地 2 + 第二层 1");
assert.deepStrictEqual(tunnelGame.traps.filter(function (trap) { return trap.baseDefense; }).map(function (trap) { return trap.type; }),
  ["spikeTrap", "spikeTrap"], "阴暗地道基地防御仍为双地刺");
assert.strictEqual(tunnelGame.traps.find(function (trap) { return trap.secondLayer; }).type, "gasBarrel");

var cloudGame = createGame(1, "cloudOcean");
assert.ok(cloudGame.siege, "云端海洋启用新城堡");
assert.strictEqual(cloudGame.siege.environmentId, "cloudOcean");
assert.strictEqual(cloudGame.siege.id, "cloudOcean-citadel");
assert.strictEqual(cloudGame.traps.filter(function (trap) { return trap.siegeTrap; }).length, 3, "云端海洋第 1 关：2 漩涡 + 1 狂风带");
assert.strictEqual(cloudGame.traps.length, 11, "云端海洋第 1 关：随机 4 + 方案A额外 4 + 基地 2 + 第二层 1");
assert.deepStrictEqual(cloudGame.traps.filter(function (trap) { return trap.baseDefense; }).map(function (trap) { return trap.type; }),
  ["whirlpool", "whirlpool"], "云端海洋基地防御仍为双漩涡");
assert.strictEqual(cloudGame.traps.find(function (trap) { return trap.secondLayer; }).type, "windZone");

var frostGame = createGame(1, "frostOutpost");
assert.ok(frostGame.siege, "寒霜前哨启用新城堡");
assert.strictEqual(frostGame.siege.environmentId, "frostOutpost");
assert.strictEqual(frostGame.siege.id, "frostOutpost-citadel");
assert.strictEqual(frostGame.traps.filter(function (trap) { return trap.siegeTrap; }).length, 3, "寒霜前哨第 1 关：2 冰面 + 1 冰锥");
assert.strictEqual(frostGame.traps.length, 13, "寒霜前哨第 1 关：随机 6 + 方案A额外 4 + 基地 2 + 第二层 1");
assert.deepStrictEqual(frostGame.traps.filter(function (trap) { return trap.baseDefense; }).map(function (trap) { return trap.type; }),
  ["icePatch", "icePatch"], "寒霜前哨基地防御仍为双冰面");
assert.strictEqual(frostGame.traps.find(function (trap) { return trap.secondLayer; }).type, "icicle");

var labGame = createGame(1, "forbiddenLab");
assert.ok(labGame.siege, "禁区密所启用新城堡");
assert.strictEqual(labGame.siege.environmentId, "forbiddenLab");
assert.strictEqual(labGame.siege.id, "forbiddenLab-citadel");
assert.strictEqual(labGame.traps.filter(function (trap) { return trap.siegeTrap; }).length, 3, "禁区密所第 1 关：2 酸液滴落 + 1 毒气喷口");
assert.strictEqual(labGame.traps.length, 14, "禁区密所第 1 关：随机 7 + 方案A额外 4 + 基地 2 + 第二层 1");
assert.deepStrictEqual(labGame.traps.filter(function (trap) { return trap.baseDefense; }).map(function (trap) { return trap.type; }),
  ["acidDrip", "acidDrip"], "禁区密所基地防御仍为双酸液滴落");
assert.strictEqual(labGame.traps.find(function (trap) { return trap.secondLayer; }).type, "gasVent");

var ruinsGame = createGame(7, "ancientRuins");
assert.ok(ruinsGame.siege, "古老遗迹启用新城堡");
assert.strictEqual(ruinsGame.siege.environmentId, "ancientRuins");
assert.strictEqual(ruinsGame.siege.id, "ancientRuins-citadel");
assert.strictEqual(ruinsGame.enemyBase, ruinsGame.siege.core, "enemyBase 兼容句柄指向核心");
assert.strictEqual(ruinsGame.traps.length, 20, "古老遗迹第 2 层第 1 关：随机 11 + 方案A额外 6 + 基地 2 + 第二层 1");
assert.strictEqual(ruinsGame._randomTrapLayer, 2);
assert.strictEqual(ruinsGame._randomTrapExtra, 6);
assert.deepStrictEqual(ruinsGame.traps.filter(function (trap) { return trap.baseDefense; }).map(function (trap) { return trap.type; }),
  ["fallingTile", "fallingTile"], "古老遗迹基地防御仍为双陷落地砖");
assert.strictEqual(ruinsGame.traps.find(function (trap) { return trap.secondLayer; }).type, "poisonArrowWall");

// 六环境全部启用：无尽六环境都走新城堡，旧基地不再被无尽调用。
var layerOneTotals = { futureTech: 15, ancientRuins: 18, darkTunnel: 12, forbiddenLab: 14, cloudOcean: 11, frostOutpost: 13 };
["futureTech", "ancientRuins", "darkTunnel", "forbiddenLab", "cloudOcean", "frostOutpost"].forEach(function (environmentId) {
  assert.strictEqual(Rework.siege.enabledEnvironments.indexOf(environmentId) !== -1, true, environmentId + " 在启用列表");
  var envGame = createGame(1, environmentId);
  assert.ok(envGame.siege, environmentId + " 无尽走新城堡");
  assert.strictEqual(envGame.siege.environmentId, environmentId);
  assert.strictEqual(envGame.siege.id, environmentId + "-citadel");
  assert.strictEqual(envGame.worldMap.siege, envGame.siege);
  assert.strictEqual(envGame.enemyBase, envGame.siege.core);
  assert.strictEqual(envGame.traps.filter(function (trap) { return trap.siegeTrap; }).length, 3, environmentId + " 第 1 关基地防御 2 + 第二层 1");
  assert.strictEqual(envGame.traps.length, layerOneTotals[environmentId], environmentId + " 方案A第 1 层总机关数");
});
var maxLayerGame = createGame(43, "futureTech");
assert.strictEqual(maxLayerGame._randomTrapLayer, 8);
assert.strictEqual(maxLayerGame._randomTrapExtra, 12, "方案A额外随机机关封顶 +12");
assert.strictEqual(maxLayerGame.traps.length, 23, "未来科技第 8 层第 1 关：随机 20 + 基地 2 + 第二层 1");
// 各环境自然首次出现层：额外随机机关随层数递增，且所有额外机关都能成功落点。
[
  ["futureTech", 1, 4, 15],
  ["ancientRuins", 7, 6, 20],
  ["darkTunnel", 13, 8, 16],
  ["forbiddenLab", 19, 10, 20],
  ["cloudOcean", 25, 12, 19],
  ["frostOutpost", 31, 12, 21]
].forEach(function (entry) {
  var scaledGame = createGame(entry[1], entry[0]);
  assert.strictEqual(scaledGame._randomTrapExtra, entry[2], entry[0] + " 第 " + scaledGame._randomTrapLayer + " 层额外随机机关");
  assert.strictEqual(scaledGame.traps.length, entry[3], entry[0] + " 自然首次出现层总机关数");
});
assert.deepStrictEqual(Rework.siege.trapSchedule.futureTech.map(function (entry) { return entry.powerRequired; }), [undefined, true, true], "未来科技供能依赖保持");
["ancientRuins", "darkTunnel", "forbiddenLab", "cloudOcean", "frostOutpost"].forEach(function (environmentId) {
  assert.ok(Rework.siege.trapSchedule[environmentId].every(function (entry) { return !entry.powerRequired; }), environmentId + " 不新增供能依赖");
});
assert.deepStrictEqual(Rework.siege.baseDefenseSitesByEnv.cloudOcean, [{ x: 5110, y: 1905 }, { x: 5110, y: 1725 }], "大体型基地防御落点覆盖");
assert.deepStrictEqual(Rework.siege.baseDefenseTrapSites, [{ x: 5060, y: 1878 }, { x: 5110, y: 1725 }], "未来科技地雷固定落点不变");
assert.strictEqual(Rework.siege.secondLayerSitesByEnv.darkTunnel.center.x, 5320, "地刺避开内院炮塔");

// ---------------------------------------------------------------- 真碰撞：门 / 墙 / 内部建筑
assert.strictEqual(Map.circleCollides(game.worldMap, { x: 5110, y: 1850, radius: 23 }), true, "关闭的正门挡玩家");
assert.strictEqual(Map.circleCollides(game.worldMap, { x: 5300, y: 1700, radius: 23 }), false, "内院可进入");
assert.strictEqual(Map.circleCollides(game.worldMap, { x: 4905, y: 1480, radius: 23 }), true, "完好的爆破点挡路");
assert.strictEqual(Map.circleCollides(game.worldMap, { x: 5990, y: 1400, radius: 23 }), true, "东墙挡路");
assert.strictEqual(Siege.isCellBlocked(game.worldMap, 85, 30), true, "AI 寻路把关闭的城门格视为不可走");
assert.strictEqual(Siege.isCellBlocked(game.worldMap, 92, 27), false, "内院格可走");
assert.strictEqual(Siege.segmentBlocked(game.worldMap, 4995, 1868, 4995, 2060, 3), false, "门炮塔向门外玩家看时不被自己的炮塔碰撞挡住视线");
var pathGame = createGame(1);
pathGame.enemies = [];
var pathEnemy = TankGame.Entities.createTank(5120, 1920, "enemy");
pathEnemy.health = 100; pathEnemy.maxHealth = 100; pathEnemy.bulletDamage = 20;
TankGame.AI.initialize(pathEnemy, 0, Object.assign({}, pathGame.getEnemyMode(pathGame.getActiveLevelConfig())));
pathEnemy.reactionTimer = 0; pathEnemy.pathTimer = 0; pathEnemy.aiState = TankGame.AI.states.CHASE;
pathGame.enemies = [pathEnemy];
pathGame.player.x = 5110; pathGame.player.y = 1700;
TankGame.AI.update(pathGame, 0.016);
assert.strictEqual(pathEnemy.path.length, 0, "关门时城内无路，AI 不穿墙");
Siege.damageStructure(pathGame, pathGame.siege.winch, 999, {});
Siege.update(pathGame.siege, pathGame, 1.6);
pathEnemy.path = []; pathEnemy.pathTimer = 0; pathEnemy.aiState = TankGame.AI.states.CHASE;
TankGame.AI.update(pathGame, 0.016);
assert.ok(pathEnemy.path.length > 0 && pathEnemy.path.some(function (point) { return point.x === 5130 && point.y === 1830; }), "开门后 AI 通过城门格寻路进入内院");

// 直接子弹：先命中门，不能隔门打到内院。
var gateBefore = citadel.gate.health;
var gateBullet = bulletHit(game, 5110, 1848, -Math.PI / 2, 80, 30);
assert.strictEqual(gateBullet.alive, false, "玩家子弹被门吃掉");
assert.strictEqual(citadel.gate.health, gateBefore - 30, "普通子弹对门扣 30");
assert.strictEqual(citadel.pylon.health, citadel.pylon.maxHealth, "隔门没有伤到供能塔");

// 敌方子弹也被关闭的门挡住，但不伤己方门。
var gateBeforeEnemy = citadel.gate.health;
var enemyBullet = TankGame.Entities.createBullet(5110, 1848, -Math.PI / 2, "enemy");
enemyBullet.speed = 600;
game.updateBullet(enemyBullet, 80 / 600);
assert.strictEqual(enemyBullet.alive, false);
assert.strictEqual(citadel.gate.health, gateBeforeEnemy, "敌方炮弹不破坏己方城防");

// 绞盘 -> opening 1.5 秒 -> open，之后人和子弹可通过。
Siege.damageStructure(game, citadel.winch, 999, {});
assert.strictEqual(citadel.winch.alive, false);
assert.strictEqual(citadel.gate.state, "opening");
Siege.update(citadel, game, 1.4);
assert.strictEqual(citadel.gate.state, "opening");
assert.strictEqual(Map.circleCollides(game.worldMap, { x: 5110, y: 1815, radius: 23 }), true, "opening 期间仍挡路");
Siege.update(citadel, game, 0.2);
assert.strictEqual(citadel.gate.state, "open");
assert.strictEqual(citadel.gate.alive, false);
assert.strictEqual(Map.circleCollides(game.worldMap, { x: 5110, y: 1815, radius: 23 }), false, "open 后不再挡路");
assert.strictEqual(Siege.isCellBlocked(game.worldMap, 85, 30), false, "门开后 AI 城门格可走");

// 西侧爆破点：240 HP 后出现缺口。
var breachGame = createGame(1);
Siege.damageStructure(breachGame, breachGame.siege.breach, 239, {});
assert.strictEqual(breachGame.siege.breach.alive, true, "差 1 HP 时墙仍完好");
assert.strictEqual(Map.circleCollides(breachGame.worldMap, { x: 4905, y: 1480, radius: 23 }), true);
Siege.damageStructure(breachGame, breachGame.siege.breach, 1, {});
assert.strictEqual(breachGame.siege.breach.alive, false);
assert.strictEqual(breachGame.siege.breach.state, "broken");
assert.strictEqual(Map.circleCollides(breachGame.worldMap, { x: 4905, y: 1480, radius: 23 }), false, "打穿后出现缺口");

// ---------------------------------------------------------------- 供能塔：护盾、断电、警报只一次
var powerGame = createGame(5);
removeEnemies(powerGame);
powerGame.siege.turrets.forEach(function (turret) { turret.entity = null; });
Siege.refreshNavigation(powerGame.siege, true);
var powerCitadel = powerGame.siege;
assert.strictEqual(Siege.isShielded(powerCitadel), true);
var shieldHitsBefore = powerCitadel.core.health;
assert.strictEqual(Siege.damageStructure(powerGame, powerCitadel.core, 500, {}), false, "护盾在线时核心完全免伤");
assert.strictEqual(powerCitadel.core.health, shieldHitsBefore);
var fieldTrap = powerGame.traps.find(function (trap) { return trap.type === "electromagneticField" && trap.powerRequired; });
assert.ok(fieldTrap && fieldTrap.powerRequired, "第 5 关有供能电磁场");
powerGame.updateTraps(0.1);
assert.strictEqual(fieldTrap.powered, true, "供能塔存活时电磁场工作");
var station = powerGame.traps.find(function (trap) { return trap.type === "droneStation" && trap.secondLayer; });
assert.ok(station && station.powerRequired);
station.spawnTimer = 0.01;
powerGame.updateTraps(0.02);
assert.strictEqual(station.drones.length, 1, "供能无人机站点可生成无人机");
var drone = station.drones[0];
assert.ok(drone && drone.alive);
Siege.damageStructure(powerGame, powerCitadel.pylon, 999, {});
assert.strictEqual(powerCitadel.pylon.alive, false);
assert.strictEqual(Siege.isShielded(powerCitadel), false);
assert.strictEqual(powerCitadel.alarm.pending > 0, true, "塔毁后先进入 1 秒警报延迟");
Siege.update(powerCitadel, powerGame, 0.5);
assert.strictEqual(powerCitadel.alarm.triggered, false);
Siege.update(powerCitadel, powerGame, 0.6);
assert.strictEqual(powerCitadel.alarm.triggered, true);
assert.strictEqual(powerGame.enemies.filter(function (enemy) { return enemy.alarmGuard; }).length, 2, "警报增援恰好 2 名");
assert.ok(powerGame.enemies.filter(function (enemy) { return enemy.alarmGuard; }).every(function (enemy) {
  return enemy.baseNormal === false && enemy.baseGarrison === false;
}), "警报增援不占基地普通名额");
Siege.update(powerCitadel, powerGame, 5);
assert.strictEqual(powerGame.enemies.filter(function (enemy) { return enemy.alarmGuard; }).length, 2, "警报不会重复触发");
powerGame.updateTraps(0.1);
assert.strictEqual(fieldTrap.powered, false, "塔毁后电磁场断电");
assert.strictEqual(fieldTrap.phase, "offline");
powerGame.updateDrones(1.6);
assert.strictEqual(drone.alive, false, "断电无人机 1.5 秒后失效");
var afterPylon = powerCitadel.core.health;
assert.strictEqual(Siege.damageStructure(powerGame, powerCitadel.core, 50, {}), true, "塔毁后核心可受伤");
assert.strictEqual(powerCitadel.core.health, afterPylon - 50);

// ---------------------------------------------------------------- 维修信标：每 1 秒 12 HP，不复活已毁件
var repairGame = createGame(1);
var repairCitadel = repairGame.siege;
Siege.damageStructure(repairGame, repairCitadel.gate, 100, {});
var gateDamaged = repairCitadel.gate.health;
Siege.update(repairCitadel, repairGame, 1.0);
assert.strictEqual(repairCitadel.gate.health, gateDamaged + 12, "维修信标每秒回 12 HP");
Siege.damageStructure(repairGame, repairCitadel.breach, 999, {});
assert.strictEqual(repairCitadel.breach.alive, false);
Siege.update(repairCitadel, repairGame, 3.0);
assert.strictEqual(repairCitadel.breach.alive, false, "维修不复活已毁侧墙");
assert.strictEqual(repairCitadel.breach.health, 0);
Siege.damageStructure(repairGame, repairCitadel.repairBeacon, 999, {});
var gateBeforeNoRepair = repairCitadel.gate.health;
Siege.update(repairCitadel, repairGame, 2.0);
assert.strictEqual(repairCitadel.gate.health, gateBeforeNoRepair, "拆掉信标后停止维修");
var selfRepairGame = createGame(1);
Siege.damageStructure(selfRepairGame, selfRepairGame.siege.repairBeacon, 20, {});
Siege.update(selfRepairGame.siege, selfRepairGame, 1.0);
assert.strictEqual(selfRepairGame.siege.repairBeacon.health, 100, "维修信标不维修自己");

// ---------------------------------------------------------------- 炸弹 / 迫击炮：爆炸不穿完整外墙
var blastGame = createGame(1);
removeEnemies(blastGame);
var blastCitadel = blastGame.siege;
Siege.damageBlast(blastGame, 5110, 1860, 600, 40, { source: "testBlast" });
assert.strictEqual(blastCitadel.gate.health, 360 - 40, "门外爆炸伤到门本体");
assert.strictEqual(blastCitadel.pylon.health, 180, "完整外墙 / 门挡住门外爆炸，不伤内侧供能塔");
assert.strictEqual(blastCitadel.repairBeacon.health, 120, "门外爆炸不穿墙伤维修信标");
assert.strictEqual(blastCitadel.core.health, 560, "核心既有护盾又隔墙，不受门外爆炸伤害");
Siege.damageStructure(blastGame, blastCitadel.gate, 999, {});
Siege.damageBlast(blastGame, 5350, 1600, 600, 40, { source: "testBlast" });
assert.strictEqual(blastCitadel.pylon.health, 180 - 40, "门破后内院爆炸伤到供能塔");
assert.strictEqual(blastCitadel.repairBeacon.health, 120 - 40, "内院爆炸伤到维修信标");
assert.strictEqual(blastCitadel.core.health, 560, "供能塔仍在时核心护盾拦截爆炸");
Siege.damageStructure(blastGame, blastCitadel.pylon, 999, {});
Siege.damageBlast(blastGame, 5450, 1520, 200, 40, { source: "testBlast" });
assert.strictEqual(blastCitadel.core.health, 560 - 40, "塔毁后内院爆炸可伤核心");
var blastEnemyGame = createGame(1);
var insideGuard = blastEnemyGame.enemies.find(function (enemy) { return enemy.baseGarrison; });
var insideGuardHealth = insideGuard.health;
blastEnemyGame.detonatePlayerBomb({ x: 5110, y: 1860, damage: 40, explosionRadius: 600, playerBomb: true, bossBomb: true });
assert.strictEqual(insideGuard.health, insideGuardHealth, "门外爆炸不穿完整城墙伤到内院守军");

// ---------------------------------------------------------------- 核心陷落：+100 只一次、停兵、不自动过关
var endGame = createGame(1);
removeEnemies(endGame);
var endCitadel = endGame.siege;
endGame.score = 0;
endGame.parts = 0;
endGame.stats.kills = 0;
var partsBefore = endGame.parts;
Siege.damageStructure(endGame, endCitadel.core, 9999, {});
assert.strictEqual(endCitadel.core.alive, true, "护盾在线时核心不死");
assert.strictEqual(endCitadel.fallen, false);
Siege.damageStructure(endGame, endCitadel.pylon, 9999, {});
Siege.damageStructure(endGame, endCitadel.core, 9999, {});
assert.strictEqual(endCitadel.core.alive, false);
assert.strictEqual(endCitadel.fallen, true);
assert.strictEqual(endGame.score, 100, "毁核心 +100");
assert.strictEqual(endGame.parts, partsBefore, "毁核心不发零件");
assert.strictEqual(endGame.stats.kills, 0, "核心不计普通击杀");
Siege.damageStructure(endGame, endCitadel.core, 9999, {});
assert.strictEqual(endGame.score, 100, "核心奖励只发一次");
var spawnsAtFall = endCitadel.core.spawnCount;
endGame.updateEnemyBase(60);
assert.strictEqual(endCitadel.core.spawnCount, spawnsAtFall, "核心陷落后停止基地出兵");
assert.notStrictEqual(endGame.state, Config.states.REWARD, "毁核心不自动过关");
endGame.worldMap.key.picked = true;
endGame.player.x = endGame.worldMap.playerSpawn.x;
endGame.player.y = endGame.worldMap.playerSpawn.y;
endGame.updateEndlessObjectives(0.016);
assert.strictEqual(endGame.state, Config.states.REWARD, "仍须拿钥匙回出生点才过关");

// ---------------------------------------------------------------- 出兵节奏 / 上限 / 垫位
var spawnGame = createGame(3);
removeEnemies(spawnGame);
spawnGame.siege.turrets.forEach(function (turret) { turret.entity = null; });
spawnGame.siege.garrisonPoints.forEach(function () {});
assert.strictEqual(spawnGame.getBaseOwnedNormalCount(), 0, "清场后普通上限空");
spawnGame.enemyBase.spawnTimer = 0.01;
spawnGame.updateEnemyBase(0.02);
assert.strictEqual(spawnGame.getBaseOwnedNormalCount(), 1, "到 10 秒周期产生 1 个普通兵");
var spawned = spawnGame.enemies.find(function (enemy) { return enemy.baseNormal; });
assert.ok(spawnGame.siege.spawnPoints.some(function (point) { return point.x === spawned.x && point.y === spawned.y; }), "从南门外垫位出兵");
spawnGame.enemyBase.spawnTimer = 0.01;
spawnGame.updateEnemyBase(0.02);
assert.strictEqual(spawnGame.getBaseOwnedNormalCount(), 2, "自产普通上限仍为 2");
spawnGame.enemyBase.spawnTimer = 0.01;
spawnGame.updateEnemyBase(0.02);
assert.strictEqual(spawnGame.getBaseOwnedNormalCount(), 2, "到上限不再生成");
spawnGame.enemyBase.suicideTimer = 0.01;
spawnGame.updateEnemyBase(0.02);
assert.ok(spawnGame.enemies.some(function (enemy) { return enemy.unitType === "suicideCar"; }), "第 3 关自爆车时间点保持");

// ---------------------------------------------------------------- 绘制：新入口不调用旧 21 模块
function makeContext() {
  var gradient = { addColorStop: function () {} };
  var target = {};
  return new Proxy(target, {
    get: function (object, property) {
      if (property in object) { return object[property]; }
      if (property === "createLinearGradient" || property === "createRadialGradient") { return function () { return gradient; }; }
      return function () {};
    },
    set: function (object, property, value) { object[property] = value; return true; }
  });
}
TankGame.View.setPitch(48, false);
var items = [];
var artGame = createGame(1);
assert.strictEqual(TankGame.SiegeArt.appendDepthItems(artGame, makeContext(), items), true);
assert.ok(items.length >= 12, "六段外墙 + 门 / 侧墙 / 绞盘 / 核心 / 供能塔 / 信标都进深度队列");
items.forEach(function (item) { item.draw(); });
assert.strictEqual(TankGame.SceneArt, undefined, "测试没有加载旧 SceneArt；新城堡也不依赖它");
var drawContext = makeContext();
TankGame.SiegeArt.drawGround(drawContext, artGame);
TankGame.SiegeArt.drawFlat(drawContext, artGame);

console.log("Siege citadel tests: PASS");
