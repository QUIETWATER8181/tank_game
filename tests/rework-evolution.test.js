"use strict";

// 《无尽重装》进化树 v1（2026-12-24）：纯逻辑 + 运行期 + 旧强化迁移。
var assert = require("assert");
var path = require("path");

global.window = global;
global.Image = function () { this.onload = null; this.onerror = null; };
global.localStorage = {
  _data: Object.create(null),
  getItem: function (key) { return this._data[key] || null; },
  setItem: function (key, value) { this._data[key] = String(value); },
  removeItem: function (key) { delete this._data[key]; }
};

var root = path.resolve(__dirname, "..");
["config", "rework-config", "rework-rules", "view", "audio", "collision", "entities", "map", "ai", "effects"].forEach(function (name) {
  require(path.join(root, "js", name + ".js"));
});
require(path.join(root, "js", "game.js"));
require(path.join(root, "js", "shop.js"));
require(path.join(root, "js", "result.js"));
require(path.join(root, "js", "boss.js"));
require(path.join(root, "js", "field-skills.js"));
require(path.join(root, "js", "rework-traps.js"));
var Economy = require(path.join(root, "js", "rework-economy.js"));
var Evolution = require(path.join(root, "js", "rework-evolution.js"));
var Rework = TankGame.ReworkConfig;
var Config = TankGame.Config;
var evo = Rework.evolution;

function createGame(mode, keepStorage) {
  if (!keepStorage) { localStorage._data = Object.create(null); }
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { down: false, inside: false, pressed: false, x: 0, y: 0 },
    isDown: function () { return false; },
    reset: function () {},
    setCamera: function () {}
  };
  var game = new TankGame.Game(canvas, input);
  game.setMode(mode || "endless");
  return game;
}

function near(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) <= (tolerance || 0.000001), (message || "数值不符") + "：" + actual + " vs " + expected);
}

function buyAll(game) {
  game.parts = 1000000;
  var guard = 0;
  while (guard < 100) {
    guard += 1;
    var next = game.getEvolutionTree().nodes.filter(function (node) { return node.status === "available"; })[0];
    if (!next) { break; }
    var result = game.purchaseEvolutionNode(next.id);
    assert.strictEqual(result.ok, true, "应可点亮 " + next.id);
  }
  return guard;
}

// ---------------------------------------------------------------- 配置：路线、节点、价格、上限
assert.strictEqual(evo.branches.length, 3, "三条属性路线：装甲 / 火力 / 机动");
assert.strictEqual(evo.nodes.length, 15, "3 条路线 × 5 阶 = 15 个节点");
assert.deepStrictEqual(evo.branches.map(function (branch) { return branch.id; }), ["armor", "firepower", "mobility"]);
assert.deepStrictEqual(evo.branches.map(function (branch) { return [branch.base, branch.cap, branch.perNode]; }), [[125, 225, 20], [30, 50, 4], [100, 110, 2]]);
assert.deepStrictEqual(evo.statModes, ["endless", "brave", "blast"], "属性进化只作用于无尽 / 勇者 / 爆破");
assert.strictEqual(evo.tierUnlockCount, 2, "上一层任意点亮 2 个节点解锁下一层");
var branchCosts = { armor: 0, firepower: 0, mobility: 0 };
evo.nodes.forEach(function (node) {
  assert.ok(node.id && node.name && node.flavor && node.cost > 0, "节点字段完整");
  assert.ok(evo.branches.some(function (branch) { return branch.id === node.branch; }), "节点路线存在");
  assert.ok(node.tier >= 1 && node.tier <= 5, "节点阶段 1-5");
  branchCosts[node.branch] += node.cost;
});
assert.deepStrictEqual(branchCosts, { armor: 3720, firepower: 6200, mobility: 4650 }, "v1 定价表");
assert.strictEqual(branchCosts.armor + branchCosts.firepower + branchCosts.mobility, 14570, "全树总价");
var tierCosts = [0, 0, 0, 0, 0];
evo.nodes.forEach(function (node) { tierCosts[node.tier - 1] += node.cost; });
assert.deepStrictEqual(tierCosts, [470, 940, 1880, 3760, 7520], "每阶总价约翻倍");

// ---------------------------------------------------------------- 纯逻辑：状态 / 前置 / 价格 / 上限
var state = Evolution.normalizeState(null);
assert.deepStrictEqual(state, { armor: 0, firepower: 0, mobility: 0 });
assert.deepStrictEqual(Evolution.normalizeState({ armor: 99, firepower: -3, mobility: "2" }), { armor: 5, firepower: 0, mobility: 2 }, "坏值夹紧");
assert.strictEqual(Evolution.getNodeStatus(state, "armor1"), "available");
assert.strictEqual(Evolution.getNodeStatus(state, "armor2"), "locked-tier");
assert.strictEqual(Evolution.getNodeStatus(state, "missing"), "invalid");
var p1 = Evolution.purchase(state, "armor1");
assert.strictEqual(p1.ok, true);
assert.strictEqual(p1.cost, 120);
assert.deepStrictEqual(p1.state, { armor: 1, firepower: 0, mobility: 0 });
assert.deepStrictEqual(state, { armor: 0, firepower: 0, mobility: 0 }, "纯函数不修改入参");
assert.strictEqual(Evolution.purchase(p1.state, "armor1").reason, "owned", "已点亮不可重复购买");
assert.strictEqual(Evolution.purchase(p1.state, "armor2").reason, "locked-tier", "上一层只有 1 个节点时下一层未开");
assert.strictEqual(Evolution.getNodeStatus(p1.state, "firepower1"), "available");
var p2 = Evolution.purchase(p1.state, "mobility1");
assert.strictEqual(p2.ok, true);
assert.strictEqual(Evolution.isTierUnlocked(p2.state, 2), true, "上一层点亮 2 个节点后阶段 II 开启");
assert.strictEqual(Evolution.getNodeStatus(p2.state, "armor2"), "available", "同线前置已满足（装甲 I）");
assert.strictEqual(Evolution.getNodeStatus(p2.state, "mobility2"), "available");
assert.strictEqual(Evolution.getNodeStatus(p2.state, "firepower2"), "locked-prereq", "阶段已开但火力 I 未点亮");
assert.strictEqual(Evolution.purchase(p2.state, "firepower2").reason, "locked-prereq");
assert.strictEqual(Evolution.getNodeStatus(p2.state, "armor3"), "locked-tier", "阶段 III 仍需上一层 2 个节点");
assert.strictEqual(Evolution.getNextNodeId(p2.state, "armor"), "armor2");
assert.strictEqual(Evolution.getNextNodeId(Evolution.normalizeState({ armor: 5 }), "armor"), null);
assert.deepStrictEqual(Evolution.getBonuses(p2.state), { health: 20, attack: 0, speedPct: 2 });
assert.deepStrictEqual(Evolution.getTotals(p2.state), { health: 145, attack: 30, speedPct: 102 });
assert.strictEqual(Evolution.getPurchaseBlocker(state, "nope"), "invalid");

// ---------------------------------------------------------------- 运行时：购买 / 阶段 / 持久化 / 上限
var game = createGame("endless");
assert.deepStrictEqual(game.getEvolutionState(), { armor: 0, firepower: 0, mobility: 0 });
game.parts = 100;
var short = game.purchaseEvolutionNode("armor1");
assert.strictEqual(short.ok, false);
assert.strictEqual(short.reason, "parts");
assert.strictEqual(short.shortfall, 20);
assert.strictEqual(game.parts, 100);
game.parts = 500;
var first = game.purchaseEvolutionNode("armor1");
assert.strictEqual(first.ok, true);
assert.strictEqual(first.cost, 120);
assert.strictEqual(first.level, 1);
assert.strictEqual(game.parts, 380);
assert.deepStrictEqual(game.shopData.evolution, { armor: 1, firepower: 0, mobility: 0 });
assert.strictEqual(JSON.parse(localStorage.getItem("xpz-tank-shop")).evolution.armor, 1, "节点写入 xpz-tank-shop");
assert.strictEqual(game.purchaseEvolutionNode("armor2").reason, "locked-tier");
assert.strictEqual(game.purchaseEvolutionNode("armor1").reason, "owned");
assert.strictEqual(game.purchaseEvolutionNode("mobility1").ok, true);
assert.strictEqual(game.parts, 230);
assert.strictEqual(game.getEvolutionNode("armor2").status, "available");
var insufficient = game.purchaseEvolutionNode("armor2");
assert.strictEqual(insufficient.ok, false);
assert.strictEqual(insufficient.reason, "parts");
assert.strictEqual(insufficient.shortfall, 10);
assert.strictEqual(game.parts, 230, "零件不足不扣款");
game.parts = 1000;
assert.strictEqual(game.purchaseEvolutionNode("armor2").ok, true);
assert.strictEqual(game.parts, 760);
assert.strictEqual(game.getEvolutionNode("firepower2").status, "locked-prereq", "火力线未点亮 I 时不能直接买 II");
assert.strictEqual(game.getEvolutionNode("armor3").status, "locked-tier", "阶段 II 只有 1 个节点，阶段 III 未开");
assert.strictEqual(game.purchaseEvolutionNode("mobility2").ok, true);
assert.strictEqual(game.parts, 460);
assert.strictEqual(game.getEvolutionNode("armor3").status, "available");

var reloaded = createGame("endless", true);
assert.deepStrictEqual(reloaded.getEvolutionState(), { armor: 2, firepower: 0, mobility: 2 }, "节点跨实例持久化");
assert.strictEqual(reloaded.parts, 460, "零件跨实例持久化");
assert.deepStrictEqual(reloaded.getEvolutionTotals(), { health: 165, attack: 30, speedPct: 104 });
assert.strictEqual(reloaded.getEvolutionTree().owned, 4);
assert.strictEqual(reloaded.getEvolutionTree().spent, 120 + 150 + 240 + 300);

// 全树点满：所有节点可购买，最终达到上限 225 / 50 / 110%。
var maxGame = createGame("endless");
var rounds = buyAll(maxGame);
assert.strictEqual(rounds, 16, "循环 15 次点亮 + 1 次退出");
assert.deepStrictEqual(maxGame.getEvolutionState(), { armor: 5, firepower: 5, mobility: 5 });
assert.deepStrictEqual(maxGame.getEvolutionBonuses(), { health: 100, attack: 20, speedPct: 10 });
assert.deepStrictEqual(maxGame.getEvolutionTotals(), { health: 225, attack: 50, speedPct: 110 });
assert.strictEqual(maxGame.getEvolutionTree().owned, 15);
assert.strictEqual(maxGame.getEvolutionTree().spent, 14570);
assert.ok(maxGame.getEvolutionTree().nodes.every(function (node) { return node.status === "owned"; }));
assert.strictEqual(maxGame.purchaseEvolutionNode("armor5").reason, "owned", "已满后不可继续加");
assert.deepStrictEqual(maxGame.getEvolutionTotals(), { health: 225, attack: 50, speedPct: 110 }, "上限不可突破");

// 属性实际生效：无尽 / 勇者 / 爆破；普通 / 挑战保持原样；不叠加到联机。
maxGame.setMode("endless");
maxGame.start();
assert.strictEqual(maxGame.player.maxHealth, 225, "无尽生命上限 225");
assert.strictEqual(maxGame.player.bulletDamage, 50, "无尽攻击 50");
near(maxGame.player.moveSpeedMultiplier, 1.10, 0.000001, "无尽移速 110%");

["brave", "blast"].forEach(function (mode) {
  var modeGame = createGame(mode);
  buyAll(modeGame);
  modeGame.start();
  assert.strictEqual(modeGame.player.maxHealth, 225, mode + " 生命 225");
  assert.strictEqual(modeGame.player.bulletDamage, 50, mode + " 攻击 50");
  near(modeGame.player.moveSpeedMultiplier, 1.10, 0.000001, mode + " 移速 110%");
});

["normal", "challenge"].forEach(function (mode) {
  var baseGame = createGame(mode);
  buyAll(baseGame);
  baseGame.start();
  assert.strictEqual(baseGame.player.maxHealth, 100, mode + " 不吃属性进化生命");
  assert.strictEqual(baseGame.player.bulletDamage, Config.bulletDamage, mode + " 不吃属性进化攻击");
  near(baseGame.player.moveSpeedMultiplier, 1, 0.000001, mode + " 不吃属性进化移速");
});

var partialGame = createGame("endless");
partialGame.parts = 500;
partialGame.purchaseEvolutionNode("armor1");
partialGame.start();
assert.strictEqual(partialGame.player.maxHealth, 145, "只点装甲 I：125 + 20 = 145");
assert.strictEqual(partialGame.player.bulletDamage, 30);
near(partialGame.player.moveSpeedMultiplier, 1, 0.000001);

// 局内奖励仍可叠加（上限只约束永久进化节点）。
maxGame.endlessBaseStats.maxHealth = 150;
maxGame.resetWorld();
assert.strictEqual(maxGame.player.maxHealth, 250, "局内生命奖励仍叠加在进化上限之上");

// ---------------------------------------------------------------- 商店：强化下架；增益 / 道具 / 皮肤保留
assert.deepStrictEqual(Config.shop.categories.map(function (category) { return category.id; }), ["boosts", "items", "skins"], "商店只剩 增益 / 道具 / 皮肤");
assert.strictEqual(Config.shop.boosts.length, 5, "增益仍 5 项");
assert.strictEqual(Config.shop.items.length, 2, "炸弹 / 迫击炮迁入进化树后商店只剩红弹 / 空援");
assert.strictEqual(Config.shop.skins.length, 8, "皮肤仍 8 项");
assert.strictEqual(Config.shop.upgrades.length, 3, "旧强化表只留作迁移");
var shopGame = createGame("endless");
shopGame.parts = 5000;
assert.strictEqual(shopGame.purchaseShopItem("upgrades", "health").reason, "moved", "商店不再出售强化");
assert.strictEqual(shopGame.getShopLevel("upgrades", "health"), 0);
assert.strictEqual(shopGame.parts, 5000);
assert.strictEqual(shopGame.purchaseShopItem("boosts", "healing").ok, true, "增益仍在商店可买");
assert.strictEqual(shopGame.getShopItem("items", "bomb"), null, "炸弹不再由商店出售");
assert.strictEqual(shopGame.purchaseShopItem("items", "redBullet").ok, true, "红弹仍在商店可买");

// ---------------------------------------------------------------- 旧存档迁移：强化等级 → 进化节点 + 超上限退款
var legacy = Evolution.migrateLegacyUpgrades({ health: 1, attack: 5, speed: 3 }, Config.shop.upgrades);
assert.deepStrictEqual(legacy.state, { armor: 2, firepower: 2, mobility: 2 }, "旧等级按同值向上取整迁移");
assert.strictEqual(legacy.refund, 0, "未超过新上限不退款");
assert.strictEqual(legacy.migrated, true);
var legacyOver = Evolution.migrateLegacyUpgrades({ health: 6, attack: 25, speed: 15 }, Config.shop.upgrades);
assert.deepStrictEqual(legacyOver.state, { armor: 5, firepower: 5, mobility: 5 });
assert.strictEqual(legacyOver.refund, 425 + 2600 + 65000, "超上限旧等级按旧价格逐级全额退款");
assert.deepStrictEqual(Evolution.migrateLegacyUpgrades({}, Config.shop.upgrades).state, { armor: 0, firepower: 0, mobility: 0 });

localStorage._data = Object.create(null);
localStorage.setItem("xpz-tank-parts", "7");
localStorage.setItem("xpz-tank-shop", JSON.stringify({
  upgrades: { health: 6, attack: 25, speed: 15 },
  boosts: { healing: 1 },
  items: { bomb: 2 },
  skins: { default: true }
}));
var migrated = createGame("endless", true);
assert.deepStrictEqual(migrated.getEvolutionState(), { armor: 5, firepower: 5, mobility: 5 }, "旧档迁移到满节点");
assert.strictEqual(migrated.parts, 7 + 68025 + 2608, "超上限强化与旧炸弹库存都按旧价退款到零件");
assert.strictEqual(migrated.shopData.boosts.healing, 1, "旧档增益保留");
assert.strictEqual(migrated.shopData.weaponUnlocks.bomb, true, "旧炸弹库存首件转永久解锁");
assert.strictEqual(migrated.shopData.weaponMode, "bomb", "仅解锁炸弹时默认激活炸弹");
assert.strictEqual(migrated.shopData.items.bomb, undefined, "迁移后旧库存清零");
var savedShop = JSON.parse(localStorage.getItem("xpz-tank-shop"));
assert.ok(savedShop.evolution && !savedShop.upgrades, "迁移后写回 evolution，不再保留 upgrades");
assert.ok(!savedShop.items || !savedShop.items.bomb, "迁移后旧库存不写回");
var migratedAgain = createGame("endless", true);
assert.strictEqual(migratedAgain.parts, 7 + 68025 + 2608, "再次读取不会重复退款");
assert.deepStrictEqual(migratedAgain.getEvolutionState(), { armor: 5, firepower: 5, mobility: 5 });

console.log("Rework evolution tests: PASS");
