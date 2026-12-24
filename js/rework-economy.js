// 《无尽重装》M3：挂机 / 战斗时长（北京时间）/ 坦克改装 / 角色皮肤迁移 / 排行榜 localStorage mock。
// 纯函数导出为 TankGame.ReworkEconomy（Node 可直接 require）；运行期方法挂到 Game.prototype。
(function (root) {
  "use strict";
  var config = root.TankGame && root.TankGame.ReworkConfig;
  if (!config && typeof require === "function") { config = require("./rework-config.js"); }
  var rules = root.TankGame && root.TankGame.ReworkRules;
  if (!rules && typeof require === "function") { rules = require("./rework-rules.js"); }
  var api = factory(config, rules);
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  root.TankGame = root.TankGame || {};
  root.TankGame.ReworkEconomy = api;
  if (root.TankGame.Game) { attachRuntime(root.TankGame.Game, api, config, rules); }

  function attachRuntime(Game, api, config, rules) {
    var economy = config.economy;
    var REFIT_LEVEL_DESCRIPTIONS = {
      mechanicalAscension: "已解锁；每级耗能 -2%，强化回血 / 攻击 / 移速 / 攻速 / 弹速。",
      undyingTotem: "已解锁；每级耗能 -2%，强化主动回血 / 复活生命 / 无敌时长。",
      trumpCard: "已解锁；每级耗能 -2%，强化斩击伤害 / 领域持续时间。",
      voodooBullet: "已解锁；每级耗能 -2%，降低毒弹的持续耗能。",
      paradiseMade: "已解锁；每级耗能 -2%，延长持续 / 缩短传送冷却。",
      bitterWinter: "已解锁；每级耗能 -2%（无额外等级数值）。"
    };

    function nowMs(now) {
      var value = Number(now);
      return Number.isFinite(value) ? value : Date.now();
    }

    function randomId() {
      return "p-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 0xFFFFFFFF).toString(16);
    }

    function ensure(game) {
      if (game._reworkEconomyReady) { return; }
      game._reworkEconomyReady = true;
      game.economyData = game.loadEconomyData();
      game.leaderboardMock = game.loadLeaderboardMockData();
      game._economySaveAccumulator = 0;
    }

    Game.prototype.loadEconomyData = function () {
      var now = Date.now();
      var data = {
        version: 1,
        lastSeenAt: now,
        idleProgressMs: 0,
        refit: { idleCapacity: 0 },
        battle: { dailyDate: api.beijingDateKey(now), dailyMs: 0, lifetimeMs: 0, dailyClaimedParts: 0, lifetimeClaimedParts: 0 },
        profile: { playerId: randomId(), nickname: "本机指挥官" }
      };
      try {
        var parsed = JSON.parse(window.localStorage.getItem(economy.storageKey) || "null");
        if (parsed && typeof parsed === "object") {
          data.lastSeenAt = Number.isFinite(Number(parsed.lastSeenAt)) ? Number(parsed.lastSeenAt) : now;
          data.idleProgressMs = Math.max(0, Number(parsed.idleProgressMs) || 0);
          data.refit.idleCapacity = Math.max(0, Math.min(economy.idle.maxUpgradeLevel, Math.floor(Number(parsed.refit && parsed.refit.idleCapacity) || 0)));
          if (parsed.battle && typeof parsed.battle === "object") {
            data.battle.dailyDate = typeof parsed.battle.dailyDate === "string" ? parsed.battle.dailyDate : api.beijingDateKey(now);
            data.battle.dailyMs = Math.max(0, Number(parsed.battle.dailyMs) || 0);
            data.battle.lifetimeMs = Math.max(0, Number(parsed.battle.lifetimeMs) || 0);
            data.battle.dailyClaimedParts = Math.max(0, Number(parsed.battle.dailyClaimedParts) || 0);
            data.battle.lifetimeClaimedParts = Math.max(0, Number(parsed.battle.lifetimeClaimedParts) || 0);
          }
          if (parsed.profile && typeof parsed.profile === "object") {
            if (typeof parsed.profile.playerId === "string" && parsed.profile.playerId.length >= 3) { data.profile.playerId = parsed.profile.playerId; }
            data.profile.nickname = api.sanitizeNickname(parsed.profile.nickname) || "本机指挥官";
          }
        }
      } catch (error) { /* 坏值回退默认 */ }
      return data;
    };

    Game.prototype.saveEconomyData = function (now) {
      ensure(this);
      this.economyData.lastSeenAt = nowMs(now);
      try { window.localStorage.setItem(economy.storageKey, JSON.stringify(this.economyData)); } catch (error) { }
    };

    Game.prototype.refreshIdle = function (now) {
      ensure(this);
      var current = nowMs(now);
      var data = this.economyData;
      var capacity = api.getIdleCapacity(data, config);
      var elapsed = Math.max(0, current - (Number(data.lastSeenAt) || current));
      data.idleProgressMs = Math.min(capacity.maxMs, Math.max(0, data.idleProgressMs || 0) + elapsed);
      data.lastSeenAt = current;
      this.refreshBattleDay(current);
      return data;
    };

    Game.prototype.refreshBattleDay = function (now) {
      ensure(this);
      var current = nowMs(now);
      var dayKey = api.beijingDateKey(current);
      if (this.economyData.battle.dailyDate !== dayKey) {
        this.economyData.battle.dailyDate = dayKey;
        this.economyData.battle.dailyMs = 0;
        this.economyData.battle.dailyClaimedParts = 0;
      }
    };

    Game.prototype.tickEconomy = function (deltaTime, wasPlaying) {
      ensure(this);
      var now = Date.now();
      this.refreshIdle(now);
      if (wasPlaying && economy.battleTime.countModes.indexOf(this.selectedMode) !== -1) {
        var ms = Math.max(0, Number(deltaTime) || 0) * 1000;
        this.economyData.battle.dailyMs += ms;
        this.economyData.battle.lifetimeMs += ms;
      }
      this._economySaveAccumulator += Math.max(0, Number(deltaTime) || 0);
      if (this._economySaveAccumulator >= 5) {
        this._economySaveAccumulator = 0;
        this.saveEconomyData(now);
      }
    };

    Game.prototype.getIdleCapacity = function () {
      ensure(this);
      return api.getIdleCapacity(this.economyData, config);
    };

    Game.prototype.getIdleStatus = function (now) {
      ensure(this);
      this.refreshIdle(now);
      return api.getIdleReward(this.economyData, nowMs(now), config);
    };

    Game.prototype.claimIdleReward = function (now) {
      ensure(this);
      var current = nowMs(now);
      this.refreshIdle(current);
      var status = api.getIdleReward(this.economyData, current, config);
      if (status.parts <= 0) { return { ok: false, parts: 0 }; }
      this.economyData.idleProgressMs = status.remainingMs;
      this.parts += status.parts;
      this.saveParts();
      this.saveEconomyData(current);
      return { ok: true, parts: status.parts };
    };

    Game.prototype.getDailyBattleStatus = function (now) {
      ensure(this);
      this.refreshBattleDay(now);
      var status = api.getDailyBattleStatus(this.economyData.battle.dailyMs, config);
      status.claimableParts = Math.max(0, status.eligibleParts - (this.economyData.battle.dailyClaimedParts || 0));
      return status;
    };

    Game.prototype.claimDailyBattleParts = function (now) {
      ensure(this);
      var status = this.getDailyBattleStatus(now);
      if (status.claimableParts <= 0) { return { ok: false, parts: 0 }; }
      this.economyData.battle.dailyClaimedParts = status.eligibleParts;
      this.parts += status.claimableParts;
      this.saveParts();
      this.saveEconomyData(now);
      return { ok: true, parts: status.claimableParts };
    };

    Game.prototype.getLifetimeBattleStatus = function () {
      ensure(this);
      var status = api.getLifetimeBattleStatus(this.economyData.battle.lifetimeMs, config);
      status.claimableParts = Math.max(0, status.eligibleParts - (this.economyData.battle.lifetimeClaimedParts || 0));
      return status;
    };

    Game.prototype.claimLifetimeBattleParts = function (now) {
      ensure(this);
      var status = this.getLifetimeBattleStatus();
      if (status.claimableParts <= 0) { return { ok: false, parts: 0 }; }
      this.economyData.battle.lifetimeClaimedParts = status.eligibleParts;
      this.parts += status.claimableParts;
      this.saveParts();
      this.saveEconomyData(now);
      return { ok: true, parts: status.claimableParts };
    };

    // ------------------------------------------------------------------ 坦克改装 / 场地技能等级
    Game.prototype.getFieldSkillLevel = function (skillId) {
      this.ensureFieldSkillState();
      if (!this.reworkData.unlockedFieldSkills[skillId]) { return 0; }
      var level = Math.floor(Number(this.reworkData.fieldSkillLevels && this.reworkData.fieldSkillLevels[skillId]) || 1);
      return Math.max(1, Math.min(economy.refit.fieldSkill.maxLevel, level));
    };

    Game.prototype.getFieldSkillUpgradeCost = function (skillId) {
      if (!config.fieldSkills[skillId]) { return null; }
      return api.getFieldSkillUpgradeCost({
        unlockedFieldSkills: this.reworkData.unlockedFieldSkills,
        fieldSkillLevels: this.reworkData.fieldSkillLevels
      }, skillId, config);
    };

    Game.prototype.upgradeFieldSkill = function (skillId) {
      ensure(this);
      this.ensureFieldSkillState();
      if (!config.fieldSkills[skillId]) { return { ok: false, reason: "invalid" }; }
      if (!this.reworkData.fieldSkillLevels) { this.reworkData.fieldSkillLevels = {}; }
      var cost = this.getFieldSkillUpgradeCost(skillId);
      if (cost === null) { return { ok: false, reason: "max" }; }
      if (this.parts < cost) { return { ok: false, reason: "parts", cost: cost }; }
      this.parts -= cost;
      var wasUnlocked = Boolean(this.reworkData.unlockedFieldSkills[skillId]);
      if (!wasUnlocked) {
        this.reworkData.unlockedFieldSkills[skillId] = true;
        this.reworkData.fieldSkillLevels[skillId] = 1;
      } else {
        this.reworkData.fieldSkillLevels[skillId] = Math.min(economy.refit.fieldSkill.maxLevel, this.getFieldSkillLevel(skillId) + 1);
      }
      this.saveParts();
      this.saveReworkData();
      this.syncActiveFieldSkill();
      return { ok: true, cost: cost, level: this.reworkData.fieldSkillLevels[skillId], unlocked: true };
    };

    Game.prototype.getRefitItems = function () {
      ensure(this);
      var items = Object.keys(config.fieldSkills).map(function (skillId) {
        var skill = config.fieldSkills[skillId];
        var level = this.getFieldSkillLevel(skillId);
        var cost = this.getFieldSkillUpgradeCost(skillId);
        return {
          id: "fieldSkill:" + skillId, kind: "fieldSkill", skillId: skillId,
          label: skill.label, level: level, maxLevel: economy.refit.fieldSkill.maxLevel,
          cost: cost, status: "confirmed",
          description: level === 0 ? "永久解锁；在对应环境自动生效，G 键触发。" : (REFIT_LEVEL_DESCRIPTIONS[skillId] || "已解锁；每级耗能 -2%。")
        };
      }, this);
      var idleLevel = this.economyData.refit.idleCapacity || 0;
      var idleCost = api.getIdleUpgradeCost(idleLevel, config);
      var idleCapacity = api.getIdleCapacity(this.economyData, config);
      items.push({
        id: "idleCapacity", kind: "idle", skillId: null,
        label: "后勤扩容", level: idleLevel, maxLevel: economy.idle.maxUpgradeLevel,
        cost: idleCost, status: "confirmed",
        description: "挂机上限 " + idleCapacity.maxHours + "h / " + idleCapacity.partsPerCycle + " 零件；下一级 +" + economy.idle.upgradeHoursPerLevel + "h / +" + economy.idle.upgradePartsPerLevel + " 零件。"
      });
      return items;
    };

    Game.prototype.getRefitItem = function (id) {
      return this.getRefitItems().find(function (item) { return item.id === id; }) || null;
    };

    Game.prototype.purchaseRefitItem = function (id) {
      var item = this.getRefitItem(id);
      if (!item) { return { ok: false, reason: "invalid" }; }
      if (item.kind === "fieldSkill") { return this.upgradeFieldSkill(item.skillId); }
      if (item.cost === null) { return { ok: false, reason: "max" }; }
      if (this.parts < item.cost) { return { ok: false, reason: "parts", cost: item.cost }; }
      this.parts -= item.cost;
      this.economyData.refit.idleCapacity = Math.min(economy.idle.maxUpgradeLevel, item.level + 1);
      this.saveParts();
      this.saveEconomyData();
      return { ok: true, cost: item.cost, level: this.economyData.refit.idleCapacity };
    };

    // ------------------------------------------------------------------ 角色 + 皮肤 / 纯数值加成
    Game.prototype.getCharacter = function (characterId) {
      return api.getCharacter(characterId, config);
    };

    Game.prototype.getCharacterForSkin = function (skinId) {
      return api.getCharacterForSkin(skinId, config);
    };

    Game.prototype.getSkinBonuses = function (skinId) {
      return api.getSkinBonuses(skinId, config);
    };

    Game.prototype.getSkinStatMultiplier = function (stat) {
      var bonus = api.getSkinBonuses(this.shopData && this.shopData.equippedSkin, config);
      var pct = Number(bonus[stat]) || 0;
      return 1 + Math.max(-0.95, pct);
    };

    // ------------------------------------------------------------------ 排行榜 mock 适配层
    Game.prototype.createMockLeaderboardDay = function (dayKey, now) {
      var profile = this.economyData.profile;
      return api.generateMockEntries(dayKey, profile.playerId, profile.nickname, economy.leaderboard.mockBotCount, nowMs(now));
    };

    Game.prototype.loadLeaderboardMockData = function () {
      var now = Date.now();
      var dayKey = api.beijingDateKey(now);
      var data = { dayKey: dayKey, entries: [], pending: {}, lastSubmitAt: 0, perks: {} };
      try {
        var parsed = JSON.parse(window.localStorage.getItem(economy.leaderboardStorageKey) || "null");
        if (parsed && typeof parsed === "object") {
          data.dayKey = typeof parsed.dayKey === "string" ? parsed.dayKey : dayKey;
          data.entries = Array.isArray(parsed.entries) ? parsed.entries.filter(function (entry) {
            return entry && typeof entry.id === "string" && Number.isFinite(Number(entry.score));
          }).map(function (entry) {
            return { id: entry.id, name: api.sanitizeNickname(entry.name) || "指挥官", score: Math.max(0, Math.floor(Number(entry.score) || 0)), updatedAt: Number(entry.updatedAt) || now };
          }) : [];
          data.pending = parsed.pending && typeof parsed.pending === "object" ? parsed.pending : {};
          data.lastSubmitAt = Number(parsed.lastSubmitAt) || 0;
          // 2026-12-22 修：之前 reload 时丢掉了 perks（全解锁 / 购买卡 / 次日狂暴领了刷新就没了）。
          data.perks = parsed.perks && typeof parsed.perks === "object" && !Array.isArray(parsed.perks) ? parsed.perks : {};
        }
      } catch (error) { /* 坏值重建 */ }
      if (data.dayKey !== dayKey) {
        this.leaderboardMock = data;
        this.rollLeaderboardDay(now);
        data = this.leaderboardMock;
      } else if (!data.entries.length) {
        data.entries = this.createMockLeaderboardDay(dayKey, now);
      }
      if (!data.entries.some(function (entry) { return entry.id === this.economyData.profile.playerId; }, this)) {
        data.entries.push({ id: this.economyData.profile.playerId, name: this.economyData.profile.nickname, score: 0, updatedAt: now });
      }
      return data;
    };

    Game.prototype.saveLeaderboardMockData = function () {
      ensure(this);
      try { window.localStorage.setItem(economy.leaderboardStorageKey, JSON.stringify(this.leaderboardMock)); } catch (error) { }
    };

    Game.prototype.rollLeaderboardDay = function (now) {
      ensure(this);
      var current = nowMs(now);
      var dayKey = api.beijingDateKey(current);
      var data = this.leaderboardMock;
      if (!data) { data = { dayKey: dayKey, entries: [], pending: {}, lastSubmitAt: 0 }; this.leaderboardMock = data; }
      if (data.dayKey === dayKey) {
        if (!data.entries.length) { data.entries = this.createMockLeaderboardDay(dayKey, current); }
        return false;
      }
      var previousDay = data.dayKey;
      var ranked = api.rankEntries(data.entries);
      var mine = ranked.find(function (entry) { return entry.id === this.economyData.profile.playerId; }, this);
      if (previousDay && mine && !data.pending[previousDay]) {
        var reward = api.getLeaderboardReward(mine.rank, config);
        data.pending[previousDay] = {
          day: previousDay, rank: mine.rank, parts: reward.parts,
          effect: reward.effect, label: reward.label, claimed: false
        };
      }
      data.dayKey = dayKey;
      data.entries = this.createMockLeaderboardDay(dayKey, current);
      data.lastSubmitAt = 0;
      this.saveLeaderboardMockData();
      return true;
    };

    Game.prototype.submitLeaderboardScore = function (modeId, score, now) {
      ensure(this);
      var current = nowMs(now);
      this.rollLeaderboardDay(current);
      var lb = economy.leaderboard;
      if (modeId !== lb.mode) { return { ok: false, reason: "mode" }; }
      var value = Math.floor(Number(score) || 0);
      if (value < 0 || value > lb.maxScore) { return { ok: false, reason: "score" }; }
      if (this.leaderboardMock.lastSubmitAt && current - this.leaderboardMock.lastSubmitAt < lb.submitCooldownMs) {
        return { ok: false, reason: "rate", nextAt: this.leaderboardMock.lastSubmitAt + lb.submitCooldownMs };
      }
      var entry = this.leaderboardMock.entries.find(function (item) { return item.id === this.economyData.profile.playerId; }, this);
      if (!entry) {
        entry = { id: this.economyData.profile.playerId, name: this.economyData.profile.nickname, score: 0, updatedAt: current };
        this.leaderboardMock.entries.push(entry);
      }
      if (value >= entry.score) {
        entry.score = value;
        entry.name = this.economyData.profile.nickname;
        entry.updatedAt = current;
      }
      this.leaderboardMock.lastSubmitAt = current;
      this.saveLeaderboardMockData();
      var ranked = api.rankEntries(this.leaderboardMock.entries).find(function (item) { return item.id === entry.id; });
      return { ok: true, rank: ranked.rank, score: entry.score };
    };

    Game.prototype.getLeaderboardTop = function (limit, now) {
      ensure(this);
      this.rollLeaderboardDay(now);
      return api.rankEntries(this.leaderboardMock.entries).slice(0, Math.max(1, Math.floor(Number(limit) || economy.leaderboard.topLimit)));
    };

    Game.prototype.getLeaderboardMe = function (now) {
      ensure(this);
      this.rollLeaderboardDay(now);
      var mine = api.rankEntries(this.leaderboardMock.entries).find(function (entry) { return entry.id === this.economyData.profile.playerId; }, this);
      var pending = Object.keys(this.leaderboardMock.pending || {}).map(function (day) { return this.leaderboardMock.pending[day]; }, this)
        .filter(function (reward) { return reward && !reward.claimed; })
        .sort(function (a, b) { return a.day < b.day ? -1 : 1; });
      return { rank: mine ? mine.rank : null, entry: mine || null, dayKey: this.leaderboardMock.dayKey, pendingRewards: pending };
    };

    Game.prototype.claimLeaderboardReward = function (now, dayKey) {
      ensure(this);
      var current = nowMs(now);
      this.rollLeaderboardDay(current);
      var pending = this.leaderboardMock.pending || {};
      var key = dayKey || Object.keys(pending).filter(function (day) { return pending[day] && !pending[day].claimed; }).sort()[0];
      if (!key || !pending[key] || pending[key].claimed) { return { ok: false, reason: "none" }; }
      var reward = pending[key];
      reward.claimed = true;
      reward.claimedAt = current;
      if (reward.parts > 0) {
        this.parts += reward.parts;
        this.saveParts();
      }
      if (!this.leaderboardMock.perks) { this.leaderboardMock.perks = {}; }
      var nextDay = api.nextDateKey(key);
      if (reward.effect === "shopFullUnlock") { this.leaderboardMock.perks.shopFullUnlockDate = nextDay; }
      else if (reward.effect && reward.effect.indexOf("purchaseCards") === 0) {
        var count = Number(reward.effect.replace("purchaseCards", "")) || 0;
        this.leaderboardMock.perks.purchaseCards = { date: nextDay, remaining: count };
      } else if (reward.effect === "frenzyNextBattle") {
        this.leaderboardMock.perks.frenzyNextBattleDate = nextDay;
      }
      this.saveLeaderboardMockData();
      return { ok: true, parts: reward.parts, effect: reward.effect, label: reward.label, rank: reward.rank, day: key };
    };

    Game.prototype.getEconomySummary = function (now) {
      ensure(this);
      var current = nowMs(now);
      var idle = this.getIdleStatus(current);
      var daily = this.getDailyBattleStatus(current);
      var lifetime = this.getLifetimeBattleStatus();
      var leaderboard = this.getLeaderboardMe(current);
      var pendingParts = leaderboard.pendingRewards.reduce(function (sum, reward) { return sum + (Number(reward.parts) || 0); }, 0);
      return { idle: idle, daily: daily, lifetime: lifetime, leaderboard: leaderboard, leaderboardPendingParts: pendingParts };
    };

    // ------------------------------------------------------------------ 每日奖励消费（2026-12-22 用户拍板定稿）
    // 生效日 = 榜单日的次日（北京时间，字段由 claim 时写入）。两类缓存
    // leaderboardRemote.perks / leaderboardMock.perks 镜像同一份字段：
    // 读取取并集 / 最大值；消费时两边一起扣，保证 mock 与远程行为一致。
    function dailyPerkHolders(game) {
      var holders = [];
      if (game.leaderboardMock && game.leaderboardMock.perks) { holders.push(game.leaderboardMock.perks); }
      if (game.leaderboardRemote && game.leaderboardRemote.perks) { holders.push(game.leaderboardRemote.perks); }
      return holders;
    }

    Game.prototype.getDailyPerkStatus = function (now) {
      ensure(this);
      var day = api.beijingDateKey(nowMs(now));
      var holders = dailyPerkHolders(this);
      var fullUnlock = false;
      var used = {};
      var cards = 0;
      var frenzy = false;
      holders.forEach(function (perks) {
        if (perks.shopFullUnlockDate === day) { fullUnlock = true; }
        if (perks.shopFullUnlockUsed && perks.shopFullUnlockUsed.date === day) {
          Object.keys(perks.shopFullUnlockUsed.items || {}).forEach(function (key) { used[key] = true; });
        }
        if (perks.purchaseCards && perks.purchaseCards.date === day) {
          cards = Math.max(cards, Math.max(0, Math.floor(Number(perks.purchaseCards.remaining) || 0)));
        }
        if (perks.frenzyNextBattleDate === day) { frenzy = true; }
      });
      return { day: day, fullUnlock: fullUnlock, fullUnlockUsed: used, purchaseCards: cards, frenzyNextBattle: frenzy };
    };

    // A1 商店暂时全解锁：当天每件商品（四个商店页签）可免费购买 1 次；不含改装 / 补给。
    Game.prototype.hasShopFullUnlockFor = function (category, id, now) {
      var status = this.getDailyPerkStatus(now);
      return Boolean(status.fullUnlock && !status.fullUnlockUsed[category + ":" + id]);
    };

    Game.prototype.markShopFullUnlockUsed = function (category, id, now) {
      var day = api.beijingDateKey(nowMs(now));
      dailyPerkHolders(this).forEach(function (perks) {
        if (perks.shopFullUnlockDate !== day) { return; }
        if (!perks.shopFullUnlockUsed || perks.shopFullUnlockUsed.date !== day) {
          perks.shopFullUnlockUsed = { date: day, items: {} };
        }
        perks.shopFullUnlockUsed.items[category + ":" + id] = true;
      });
      this.saveLeaderboardMockData();
      if (this.saveLeaderboardRemoteData) { this.saveLeaderboardRemoteData(); }
    };

    // A2 临时商品购买卡：每张 = 当天任意商品免费购买 1 次，可叠用；跨日清零（只按 date 判断，不用清）。
    Game.prototype.consumePurchaseCard = function (now) {
      var day = api.beijingDateKey(nowMs(now));
      var consumed = false;
      dailyPerkHolders(this).forEach(function (perks) {
        if (!perks.purchaseCards || perks.purchaseCards.date !== day) { return; }
        var remaining = Math.floor(Number(perks.purchaseCards.remaining) || 0);
        if (remaining <= 0) { return; }
        perks.purchaseCards.remaining = remaining - 1;
        consumed = true;
      });
      if (consumed) {
        this.saveLeaderboardMockData();
        if (this.saveLeaderboardRemoteData) { this.saveLeaderboardRemoteData(); }
      }
      return consumed;
    };

    // A3 次日单次对局狂暴：当天首场单机对局开局消费，整局有效（runShop.frenzy 由 shop.js 读取）。
    Game.prototype.consumeFrenzyPerk = function (now) {
      var day = api.beijingDateKey(nowMs(now));
      var consumed = false;
      dailyPerkHolders(this).forEach(function (perks) {
        if (perks.frenzyNextBattleDate === day) { perks.frenzyNextBattleDate = ""; consumed = true; }
      });
      if (consumed) {
        this.saveLeaderboardMockData();
        if (this.saveLeaderboardRemoteData) { this.saveLeaderboardRemoteData(); }
      }
      return consumed;
    };

    var originalUpdate = Game.prototype.update;
    Game.prototype.update = function (deltaTime) {
      ensure(this);
      var wasPlaying = this.state === "PLAYING";
      originalUpdate.apply(this, arguments);
      this.tickEconomy(deltaTime, wasPlaying);
    };

    var originalSaveRecord = Game.prototype.saveRecord;
    Game.prototype.saveRecord = function () {
      originalSaveRecord.apply(this, arguments);
      if (this.submitLeaderboardScore) {
        var reportedLevel = this.selectedMode === "endless" ? (Number(this.resultLevel || this.endlessLevel) || 0) : 0;
        this.submitLeaderboardScore(this.selectedMode, this.score, undefined, reportedLevel);
      }
    };
  }

  function factory(config, rules) {
    var economy = config.economy;

    function round(value, digits) {
      var power = Math.pow(10, digits === undefined ? 6 : digits);
      return Math.round((Number(value) + Number.EPSILON) * power) / power;
    }

    function beijingDateKey(now) {
      var date = new Date(Number(now) || Date.now());
      try {
        return new Intl.DateTimeFormat("en-CA", {
          timeZone: economy.battleTime.timezone,
          year: "numeric", month: "2-digit", day: "2-digit"
        }).format(date);
      } catch (error) {
        var shifted = new Date(date.getTime() + 8 * 3600000);
        return shifted.getUTCFullYear() + "-" + String(shifted.getUTCMonth() + 1).padStart(2, "0") + "-" + String(shifted.getUTCDate()).padStart(2, "0");
      }
    }

    function nextDateKey(dayKey) {
      var base = new Date(dayKey + "T00:00:00+08:00").getTime();
      return beijingDateKey(base + 86400000);
    }

    function sanitizeNickname(name) {
      return String(name === undefined || name === null ? "" : name)
        .replace(/[<>&"'`\u0000-\u001f]/g, "")
        .trim()
        .slice(0, economy.leaderboard.nicknameMaxLength);
    }

    function getIdleCapacity(economyData, cfg) {
      cfg = cfg || config;
      var idle = cfg.economy.idle;
      var level = Math.max(0, Math.min(idle.maxUpgradeLevel, Math.floor(Number(economyData && economyData.refit && economyData.refit.idleCapacity) || 0)));
      var maxHours = idle.maxHours + level * idle.upgradeHoursPerLevel;
      var partsPerCycle = idle.partsPerCycle + level * idle.upgradePartsPerLevel;
      return { level: level, maxHours: maxHours, partsPerCycle: partsPerCycle, maxMs: maxHours * 3600000, partsPerHour: partsPerCycle / maxHours };
    }

    function getIdleReward(economyData, now, cfg) {
      cfg = cfg || config;
      var capacity = getIdleCapacity(economyData, cfg);
      var last = Number(economyData.lastSeenAt) || Number(now);
      var progress = Math.max(0, Number(economyData.idleProgressMs) || 0) + Math.max(0, Number(now) - last);
      progress = Math.min(capacity.maxMs, progress);
      var parts = Math.floor(progress * capacity.partsPerCycle / capacity.maxMs + 1e-9);
      var remainingMs = Math.max(0, progress - parts * capacity.maxMs / capacity.partsPerCycle);
      return {
        parts: parts, progressMs: progress, remainingMs: remainingMs,
        maxMs: capacity.maxMs, maxHours: capacity.maxHours, partsPerCycle: capacity.partsPerCycle,
        level: capacity.level, full: progress >= capacity.maxMs - 1
      };
    }

    function getIdleUpgradeCost(level, cfg) {
      cfg = cfg || config;
      var idle = cfg.economy.idle;
      var current = Math.max(0, Math.floor(Number(level) || 0));
      if (current >= idle.maxUpgradeLevel) { return null; }
      return idle.upgradeBaseCost + current * idle.upgradeCostStep;
    }

    function getDailyBattleStatus(dailyMs, cfg) {
      cfg = cfg || config;
      var daily = cfg.economy.battleTime.daily;
      var ms = Math.max(0, Number(dailyMs) || 0);
      var countedMs = Math.min(ms, daily.maxMinutes * 60000);
      var intervals = Math.floor(countedMs / (daily.intervalMinutes * 60000) + 1e-9);
      var eligible = Math.min(daily.maxParts, intervals * daily.partsPerInterval);
      return { minutes: round(ms / 60000, 3), countedMinutes: round(countedMs / 60000, 3), eligibleParts: eligible, maxParts: daily.maxParts, maxMinutes: daily.maxMinutes };
    }

    function getLifetimeBattleStatus(lifetimeMs, cfg) {
      cfg = cfg || config;
      var lifetime = cfg.economy.battleTime.lifetime;
      var ms = Math.max(0, Number(lifetimeMs) || 0);
      var minutes = ms / 60000;
      var eligible = 0;
      lifetime.tiers.forEach(function (tier) { if (minutes + 1e-9 >= tier.minutes) { eligible += tier.parts; } });
      var lastTierMinutes = lifetime.tiers[lifetime.tiers.length - 1].minutes;
      if (minutes > lastTierMinutes) {
        eligible += Math.floor((minutes - lastTierMinutes + 1e-9) / lifetime.recurringMinutes) * lifetime.recurringParts;
      }
      return { minutes: round(minutes, 3), hours: round(minutes / 60, 3), eligibleParts: eligible };
    }

    function getFieldSkillUpgradeCost(reworkData, skillId, cfg) {
      cfg = cfg || config;
      var field = cfg.economy.refit.fieldSkill;
      var unlocked = Boolean(reworkData && reworkData.unlockedFieldSkills && reworkData.unlockedFieldSkills[skillId]);
      var level = unlocked ? Math.max(1, Math.min(field.maxLevel, Math.floor(Number(reworkData.fieldSkillLevels && reworkData.fieldSkillLevels[skillId]) || 1))) : 0;
      if (level >= field.maxLevel) { return null; }
      if (level === 0) { return field.unlockCost; }
      return field.upgradeBaseCost + (level - 1) * field.upgradeCostStep;
    }

    function getCharacter(characterId, cfg) {
      cfg = cfg || config;
      return cfg.characters.find(function (character) { return character.id === characterId; }) || null;
    }

    function getCharacterForSkin(skinId, cfg) {
      cfg = cfg || config;
      var character = cfg.characters.find(function (item) { return item.skins.indexOf(skinId) !== -1; });
      return character ? character.id : "standard";
    }

    function getSkinBonuses(skinId, cfg) {
      cfg = cfg || config;
      return cfg.skinBonuses[skinId] || { healthFlat: 0, attackFlat: 0, attackSpeedPct: 0, moveSpeedPct: 0, healthPct: 0, damagePct: 0, speedPct: 0 };
    }

    function getLeaderboardReward(rank, cfg) {
      cfg = cfg || config;
      var value = Math.max(1, Math.floor(Number(rank) || 1));
      var row = cfg.economy.leaderboard.dailyRewards.find(function (band) { return value >= band.minRank && value <= band.maxRank; });
      return row ? { parts: row.parts, effect: row.effect, label: row.label } : { parts: 0, effect: null, label: "" };
    }

    function rankEntries(entries) {
      return (entries || []).slice().sort(function (a, b) {
        if (b.score !== a.score) { return b.score - a.score; }
        if (a.updatedAt !== b.updatedAt) { return a.updatedAt - b.updatedAt; }
        return String(a.id).localeCompare(String(b.id));
      }).map(function (entry, index) { return Object.assign({}, entry, { rank: index + 1 }); });
    }

    var botNames = ["北境车长", "铁砧七号", "云端旅人", "灰烬信标", "雪原回声", "夜航灯塔", "旧城守卫", "长风一号", "边境邮差", "熔炉学徒", "霜港舰长", "远山观测员"];

    function generateMockEntries(dayKey, playerId, nickname, botCount, now) {
      var seed = 0;
      for (var i = 0; i < dayKey.length; i += 1) { seed = (Math.imul(seed, 131) + dayKey.charCodeAt(i)) >>> 0; }
      var rng = function () { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
      var entries = [];
      var count = Math.max(0, Math.floor(Number(botCount) || 0));
      for (var index = 0; index < count; index += 1) {
        var score = Math.floor(400 + rng() * 24000 + rng() * 12000);
        entries.push({ id: "bot-" + index, name: botNames[index % botNames.length], score: score, updatedAt: (Number(now) || Date.now()) - (index + 1) * 60000 });
      }
      entries.push({ id: playerId, name: sanitizeNickname(nickname) || "本机指挥官", score: 0, updatedAt: Number(now) || Date.now() });
      return entries;
    }

    return Object.freeze({
      beijingDateKey: beijingDateKey,
      nextDateKey: nextDateKey,
      sanitizeNickname: sanitizeNickname,
      getIdleCapacity: getIdleCapacity,
      getIdleReward: getIdleReward,
      getIdleUpgradeCost: getIdleUpgradeCost,
      getDailyBattleStatus: getDailyBattleStatus,
      getLifetimeBattleStatus: getLifetimeBattleStatus,
      getFieldSkillUpgradeCost: getFieldSkillUpgradeCost,
      getCharacter: getCharacter,
      getCharacterForSkin: getCharacterForSkin,
      getSkinBonuses: getSkinBonuses,
      getLeaderboardReward: getLeaderboardReward,
      rankEntries: rankEntries,
      generateMockEntries: generateMockEntries
    });
  }
}(typeof window !== "undefined" ? window : globalThis));
