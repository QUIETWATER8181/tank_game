// 《无尽重装》进化树 v1（2026-12-24）：属性强化节点的纯逻辑 + Game 运行期方法。
// 数据表在 js/rework-config.js 的 evolution；本文件不碰 DOM，可在 Node 直接 require。
// 加载顺序：必须在 game.js 之后（往 Game.prototype 挂方法）、main.js 之前。
(function (root) {
  "use strict";

  var TankGame = root.TankGame = root.TankGame || {};
  var config = TankGame.ReworkConfig || (typeof require === "function" ? require("./rework-config.js") : null);
  if (!config) { throw new Error("《无尽重装》配置模块未加载"); }
  var api = factory(config);
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  TankGame.ReworkEvolution = api;
  if (TankGame.Game) { attachRuntime(TankGame.Game, api, config); }

  function factory(config) {
    var evolution = config.evolution;
    if (!evolution || !evolution.branches || !evolution.nodes) {
      throw new Error("ReworkConfig.evolution 缺失");
    }
    var branchesById = {};
    var nodesById = {};
    evolution.branches.forEach(function (branch) {
      branchesById[branch.id] = branch;
    });
    evolution.nodes.forEach(function (node) {
      nodesById[node.id] = node;
    });

    function clampLevel(value, maxTier) {
      var number = Math.floor(Number(value) || 0);
      return Math.max(0, Math.min(maxTier, number));
    }

    function normalizeState(raw) {
      var state = {};
      evolution.branches.forEach(function (branch) {
        state[branch.id] = clampLevel(raw && raw[branch.id], evolution.maxTier);
      });
      return state;
    }

    function readLevel(state, branchId) {
      var branch = branchesById[branchId];
      if (!branch) { return 0; }
      return clampLevel(state && state[branchId], evolution.maxTier);
    }

    function getBranchLevel(state, branchId) {
      return readLevel(state, branchId);
    }

    function getTierCount(state, tier) {
      var count = 0;
      evolution.branches.forEach(function (branch) {
        if (readLevel(state, branch.id) >= tier) { count += 1; }
      });
      return count;
    }

    function isTierUnlocked(state, tier) {
      if (tier <= 1) { return true; }
      return getTierCount(state, tier - 1) >= evolution.tierUnlockCount;
    }

    function getNodeStatus(state, nodeId) {
      var node = nodesById[nodeId];
      if (!node) { return "invalid"; }
      var level = readLevel(state, node.branch);
      if (level >= node.tier) { return "owned"; }
      if (node.tier > 1 && !isTierUnlocked(state, node.tier)) { return "locked-tier"; }
      if (level < node.tier - 1) { return "locked-prereq"; }
      return "available";
    }

    function getPurchaseBlocker(state, nodeId) {
      var status = getNodeStatus(state, nodeId);
      if (status === "owned") { return "owned"; }
      if (status === "locked-tier") { return "locked-tier"; }
      if (status === "locked-prereq") { return "locked-prereq"; }
      if (status === "invalid") { return "invalid"; }
      return null;
    }

    function purchase(state, nodeId) {
      var node = nodesById[nodeId];
      var blocker = getPurchaseBlocker(state, nodeId);
      if (blocker) { return { ok: false, reason: blocker }; }
      var next = normalizeState(state);
      next[node.branch] = readLevel(next, node.branch) + 1;
      return {
        ok: true,
        nodeId: node.id,
        branch: node.branch,
        tier: node.tier,
        cost: node.cost,
        level: next[node.branch],
        state: next
      };
    }

    function getBonuses(state) {
      var bonuses = {};
      evolution.branches.forEach(function (branch) {
        bonuses[branch.stat] = readLevel(state, branch.id) * branch.perNode;
      });
      return bonuses;
    }

    function getTotals(state) {
      var bonuses = getBonuses(state);
      var totals = {};
      evolution.branches.forEach(function (branch) {
        totals[branch.stat] = branch.base + (bonuses[branch.stat] || 0);
      });
      return totals;
    }

    function getNextNodeId(state, branchId) {
      var branch = branchesById[branchId];
      if (!branch) { return null; }
      var level = readLevel(state, branchId);
      if (level >= evolution.maxTier) { return null; }
      for (var i = 0; i < evolution.nodes.length; i += 1) {
        var node = evolution.nodes[i];
        if (node.branch === branchId && node.tier === level + 1) { return node.id; }
      }
      return null;
    }

    // 旧商店强化（xpz-tank-shop.upgrades）→ 新进化树节点。
    // 规则：旧加成换算成新节点数并向上取整（保证不低于旧收益，最高 5 节点）；
    // 旧等级里超过新上限的已买等级，按旧价格公式（baseCost + level×costStep）逐级全额退还零件。
    function migrateLegacyUpgrades(legacyUpgrades, legacyItems) {
      var state = normalizeState(null);
      var refund = 0;
      var migrated = false;
      var itemsById = {};
      (legacyItems || []).forEach(function (item) { itemsById[item.id] = item; });
      Object.keys(evolution.legacyUpgrades || {}).forEach(function (legacyId) {
        var legacy = evolution.legacyUpgrades[legacyId];
        var branch = branchesById[legacy.branch];
        if (!branch) { return; }
        var raw = Number(legacyUpgrades && legacyUpgrades[legacyId]);
        var oldLevel = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
        if (oldLevel <= 0) { return; }
        migrated = true;
        var oldPerLevel = legacy.perLevel || 0;
        if (oldPerLevel <= 0) { return; }
        var newCapBonus = evolution.maxTier * branch.perNode;
        var coveredOldLevels = Math.min(oldLevel, Math.floor(newCapBonus / oldPerLevel));
        var nodes = Math.min(evolution.maxTier, Math.ceil(oldLevel * oldPerLevel / branch.perNode));
        state[legacy.branch] = Math.max(state[legacy.branch], nodes);
        var item = itemsById[legacyId];
        if (item && oldLevel > coveredOldLevels) {
          for (var level = coveredOldLevels; level < oldLevel; level += 1) {
            refund += (Number(item.baseCost) || 0) + level * (Number(item.costStep) || 0);
          }
        }
      });
      return { state: state, refund: refund, migrated: migrated };
    }

    // 旧炸弹 / 迫击炮库存 → 永久解锁 + 超出一件的旧价退款。
    // 旧库存每件都是消耗品；迁移时第一件换永久解锁，其余数量逐件全额退款。
    // 迁移后的存档不再带旧库存，所以重复读取不会再次退款。
    function normalizeOrdnanceState(rawUnlocks, rawMode) {
      var unlocks = {
        bomb: Boolean(rawUnlocks && rawUnlocks.bomb === true),
        mortar: Boolean(rawUnlocks && rawUnlocks.mortar === true)
      };
      var mode = rawMode === "bomb" || rawMode === "mortar" || rawMode === "standard" ? rawMode : "standard";
      if (mode === "bomb" && !unlocks.bomb) { mode = "standard"; }
      if (mode === "mortar" && !unlocks.mortar) { mode = "standard"; }
      return { weaponUnlocks: unlocks, weaponMode: mode };
    }

    function migrateLegacyOrdnance(legacyItems, rawUnlocks, rawMode) {
      var normalized = normalizeOrdnanceState(rawUnlocks, rawMode);
      var unlocks = normalized.weaponUnlocks;
      var refund = 0;
      var migrated = false;
      ["bomb", "mortar"].forEach(function (id) {
        var quantity = Math.floor(Number(legacyItems && legacyItems[id]) || 0);
        if (!Number.isFinite(quantity) || quantity <= 0) { return; }
        migrated = true;
        unlocks[id] = true;
        refund += Math.max(0, quantity - 1) * (Number(config.ordnance.legacyPrices[id]) || 0);
      });
      var mode = normalized.weaponMode;
      if (migrated && (rawMode !== "bomb" && rawMode !== "mortar" && rawMode !== "standard")) {
        mode = unlocks.bomb ? "bomb" : (unlocks.mortar ? "mortar" : "standard");
      }
      return {
        weaponUnlocks: unlocks,
        weaponMode: mode,
        refund: refund,
        migrated: migrated
      };
    }

    return Object.freeze({
      getBranches: function () { return evolution.branches.slice(); },
      getNodes: function () { return evolution.nodes.slice(); },
      getBranch: function (branchId) { return branchesById[branchId] || null; },
      getNode: function (nodeId) { return nodesById[nodeId] || null; },
      getDefaultState: function () { return normalizeState(null); },
      normalizeState: normalizeState,
      getBranchLevel: getBranchLevel,
      getTierCount: getTierCount,
      isTierUnlocked: isTierUnlocked,
      getNodeStatus: getNodeStatus,
      getPurchaseBlocker: getPurchaseBlocker,
      getNextNodeId: getNextNodeId,
      purchase: purchase,
      getBonuses: getBonuses,
      getTotals: getTotals,
      migrateLegacyUpgrades: migrateLegacyUpgrades,
      normalizeOrdnanceState: normalizeOrdnanceState,
      migrateLegacyOrdnance: migrateLegacyOrdnance,
      maxTier: evolution.maxTier,
      tierUnlockCount: evolution.tierUnlockCount,
      statModes: evolution.statModes.slice()
    });
  }

  function attachRuntime(Game, api, config) {
    var evolution = config.evolution;

    Game.prototype.getEvolutionState = function () {
      if (!this.shopData) { this.shopData = this.loadShopData(); }
      if (!this.shopData.evolution || typeof this.shopData.evolution !== "object") {
        this.shopData.evolution = api.getDefaultState();
      } else {
        this.shopData.evolution = api.normalizeState(this.shopData.evolution);
      }
      return this.shopData.evolution;
    };

    Game.prototype.getEvolutionBonuses = function () {
      return api.getBonuses(this.getEvolutionState());
    };

    Game.prototype.getEvolutionTotals = function () {
      return api.getTotals(this.getEvolutionState());
    };

    Game.prototype.getEvolutionNode = function (nodeId) {
      var node = api.getNode(nodeId);
      if (!node) { return null; }
      var state = this.getEvolutionState();
      return {
        id: node.id,
        branch: node.branch,
        tier: node.tier,
        name: node.name,
        flavor: node.flavor || "",
        cost: node.cost,
        status: api.getNodeStatus(state, nodeId)
      };
    };

    Game.prototype.getEvolutionTree = function () {
      var state = this.getEvolutionState();
      var nodes = api.getNodes().map(function (node) {
        return {
          id: node.id,
          branch: node.branch,
          tier: node.tier,
          name: node.name,
          flavor: node.flavor || "",
          cost: node.cost,
          status: api.getNodeStatus(state, node.id)
        };
      });
      var owned = 0;
      var spent = 0;
      nodes.forEach(function (node) {
        if (node.status === "owned") {
          owned += 1;
          spent += node.cost;
        }
      });
      var branches = evolution.branches.map(function (branch) {
        var level = api.getBranchLevel(state, branch.id);
        var nextNodeId = api.getNextNodeId(state, branch.id);
        var nextNode = nextNodeId ? api.getNode(nextNodeId) : null;
        return {
          id: branch.id,
          label: branch.label,
          glyph: branch.glyph,
          stat: branch.stat,
          statLabel: branch.statLabel,
          shortStat: branch.shortStat || branch.statLabel,
          perNode: branch.perNode,
          base: branch.base,
          cap: branch.cap,
          unit: branch.unit || "",
          level: level,
          maxLevel: evolution.maxTier,
          current: branch.base + level * branch.perNode,
          nextNodeId: nextNodeId,
          nextCost: nextNode ? nextNode.cost : null
        };
      });
      var tiers = [];
      for (var tier = 1; tier <= evolution.maxTier; tier += 1) {
        tiers.push({
          tier: tier,
          name: evolution.tierNames[tier - 1] || ("阶段 " + tier),
          unlocked: api.isTierUnlocked(state, tier),
          count: tier > 1 ? api.getTierCount(state, tier - 1) : evolution.branches.length,
          required: tier > 1 ? evolution.tierUnlockCount : 0
        });
      }
      return {
        state: api.normalizeState(state),
        branches: branches,
        nodes: nodes,
        tiers: tiers,
        owned: owned,
        total: nodes.length,
        spent: spent,
        totals: api.getTotals(state),
        bonuses: api.getBonuses(state),
        maxTier: evolution.maxTier,
        tierUnlockCount: evolution.tierUnlockCount,
        statModes: evolution.statModes.slice()
      };
    };

    Game.prototype.purchaseEvolutionNode = function (nodeId) {
      var state = this.getEvolutionState();
      var blocker = api.getPurchaseBlocker(state, nodeId);
      var node = api.getNode(nodeId);
      if (blocker) { return { ok: false, reason: blocker, nodeId: nodeId }; }
      if (this.parts < node.cost) {
        return { ok: false, reason: "parts", cost: node.cost, shortfall: node.cost - this.parts, nodeId: nodeId };
      }
      var result = api.purchase(state, nodeId);
      if (!result.ok) { return result; }
      this.parts -= result.cost;
      this.shopData.evolution = result.state;
      this.saveParts();
      this.saveShopData();
      return {
        ok: true,
        nodeId: node.id,
        branch: node.branch,
        tier: node.tier,
        cost: result.cost,
        level: result.level,
        state: api.normalizeState(result.state)
      };
    };

    // ---------------------------------------------------------------- 军械切换（无等级）
    Game.prototype.getOrdnanceState = function () {
      if (!this.shopData) { this.shopData = this.loadShopData(); }
      var normalized = api.normalizeOrdnanceState(this.shopData.weaponUnlocks, this.shopData.weaponMode);
      this.shopData.weaponUnlocks = normalized.weaponUnlocks;
      this.shopData.weaponMode = normalized.weaponMode;
      var mode = normalized.weaponMode;
      var unlocks = normalized.weaponUnlocks;
      return {
        mode: mode,
        unlocks: unlocks,
        nodes: config.ordnance.nodes.map(function (node) {
          var unlocked = node.id === "standard" || unlocks[node.id] === true;
          return {
            id: node.id,
            label: node.label,
            glyph: node.glyph || "",
            cost: node.cost,
            description: node.description || "",
            unlocked: unlocked,
            active: node.id === mode,
            status: node.id === mode ? "active" : (unlocked ? "unlocked" : "locked")
          };
        })
      };
    };

    Game.prototype.setWeaponMode = function (mode) {
      var state = this.getOrdnanceState();
      var node = config.ordnance.nodes.find(function (candidate) { return candidate.id === mode; });
      if (!node) { return { ok: false, reason: "invalid", mode: state.mode }; }
      if (mode !== "standard" && !state.unlocks[mode]) { return { ok: false, reason: "locked", mode: state.mode }; }
      this.shopData.weaponMode = mode;
      this.saveShopData();
      return { ok: true, mode: mode, cost: 0, unlocked: true, switched: true };
    };

    Game.prototype.purchaseOrdnance = function (mode) {
      var state = this.getOrdnanceState();
      var node = config.ordnance.nodes.find(function (candidate) { return candidate.id === mode; });
      if (!node) { return { ok: false, reason: "invalid", mode: state.mode }; }
      var alreadyUnlocked = mode === "standard" || state.unlocks[mode] === true;
      if (mode !== "standard" && !state.unlocks[mode]) {
        if (this.parts < node.cost) {
          return { ok: false, reason: "parts", cost: node.cost, shortfall: node.cost - this.parts, mode: state.mode };
        }
        this.parts -= node.cost;
        this.shopData.weaponUnlocks[mode] = true;
        this.saveParts();
      }
      this.shopData.weaponMode = mode;
      this.saveShopData();
      return {
        ok: true,
        mode: mode,
        unlocked: true,
        cost: alreadyUnlocked ? 0 : node.cost,
        switched: state.mode !== mode
      };
    };
  }
}(typeof window !== "undefined" ? window : globalThis));
