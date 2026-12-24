"use strict";

var assert = require("assert");
var path = require("path");

global.window = global;
global.Image = function () {};
var root = path.resolve(__dirname, "..");
require(path.join(root, "js", "config.js"));
require(path.join(root, "js", "collision.js"));
require(path.join(root, "js", "map.js"));

var maps = [];
assert.strictEqual(TankGame.Config.worldWidth, 7200);
assert.strictEqual(TankGame.Config.worldHeight, 4800);
assert.strictEqual(TankGame.Map.columns, 120);
assert.strictEqual(TankGame.Map.rows, 80);
for (var level = 1; level <= 100; level += 1) {
  // 2026-12-25：无尽改用专用堡垒布局；这里保留旧生成器的 100 关回归，改用同样走旧规则的爆破契约。
  var worldMap = TankGame.Map.create({ seed: 0x1000 + level * 7919, level: level, mode: "blast" });
  var validation = TankGame.Map.validate(worldMap);
  assert.strictEqual(validation.valid, true, "generated map must be valid at level " + level);
  assert.strictEqual(worldMap.usedFallback, false, "normal generation should pass at level " + level);
  assert.strictEqual(worldMap.bossArena.width, 14 * TankGame.Map.tileSize);
  assert.strictEqual(worldMap.bossArena.height, 10 * TankGame.Map.tileSize);
  // 无尽每 6 关（每个环境最后一关）与勇者全部关卡共用 BOSS 图。
  assert.strictEqual(worldMap.isBossMap, level % 6 === 0, "BOSS 图应覆盖爆破契约第 6/12/… 关");
  assert.strictEqual(TankGame.Map.queryObstacles(
    worldMap,
    worldMap.bossArena.x,
    worldMap.bossArena.y,
    worldMap.bossArena.x + worldMap.bossArena.width - 1,
    worldMap.bossArena.y + worldMap.bossArena.height - 1
  ).length, 0);
  maps.push(worldMap.cells.map(function (row) { return row.join(""); }).join("\n"));
}

assert.ok(new Set(maps).size > 90, "different seeds should produce different terrain");
var repeatA = TankGame.Map.create({ seed: 123456, level: 12, mode: "blast" });
var repeatB = TankGame.Map.create({ seed: 123456, level: 12, mode: "blast" });
assert.deepStrictEqual(repeatA.cells, repeatB.cells, "same seed and level must be deterministic");

var challengeBossMap = TankGame.Map.create({ seed: 123, level: 3, mode: "challenge" });
assert.strictEqual(challengeBossMap.isBossMap, true, "挑战第 3 关使用 BOSS 图");
assert.strictEqual(TankGame.Map.create({ seed: 123, level: 2, mode: "challenge" }).isBossMap, false);
assert.strictEqual(TankGame.Map.create({ seed: 123, level: 7, mode: "blast" }).enemySpawns.length >= 14, true,
  "旧生成器第 6 层第 6 关需要至少 14 个普通单位出生点（BOSS 另用 bossSpawn）");

console.log("Map generation tests: PASS");
