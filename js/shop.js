// 商店与零件经济（2026-12-13 从 js/game.js 拆出）
// 加载顺序：必须在 game.js 之后（挂到 TankGame.Game.prototype 上），main.js 之前。
// 依赖：this.shopData / this.parts / this.selectedMode / Config.shop / localStorage("xpz-tank-shop")
(function () {
  "use strict";

  var TankGame = window.TankGame = window.TankGame || {};
  var Config = TankGame.Config;
  var Rework = TankGame.ReworkConfig || (typeof require === "function" ? require("./rework-config.js") : null);
  var Game = TankGame.Game;

  Game.prototype.saveShopData = function () {
    try { window.localStorage.setItem("xpz-tank-shop", JSON.stringify(this.shopData)); } catch (error) { }
  };

  Game.prototype.getShopItem = function (category, id) {
    var list = Config.shop[category] || [];
    return list.find(function (item) { return item.id === id; }) || null;
  };

  Game.prototype.getShopLevel = function (category, id) {
    if (category === "skins") { return this.shopData.skins[id] ? 1 : 0; }
    return (this.shopData[category] && this.shopData[category][id]) || 0;
  };

  Game.prototype.getShopCost = function (category, id, now) {
    var item = this.getShopItem(category, id);
    var level = this.getShopLevel(category, id);
    // A1 商店暂时全解锁：当天每件商品免费一次（hasShopFullUnlockFor 只在有消费逻辑时存在）。
    if (this.hasShopFullUnlockFor && this.hasShopFullUnlockFor(category, id, now)) { return 0; }
    return item && item.baseCost !== undefined ? item.baseCost + level * item.costStep : (item ? item.price : 0);
  };

  Game.prototype.isShopItemAvailable = function (category, id, modeId) {
    var item = this.getShopItem(category, id);
    return Boolean(item && (!item.allowedModes || item.allowedModes.indexOf(modeId || this.selectedMode) !== -1));
  };

  Game.prototype.purchaseShopItem = function (category, id, options) {
    options = options || {};
    // 2026-12-24：强化已迁入进化树（game.purchaseEvolutionNode），商店不再出售。
    if (category === "upgrades") { return { ok: false, reason: "moved" }; }
    var now = options.now;
    var useCard = Boolean(options.useCard);
    var freeByUnlock = false;
    var item = this.getShopItem(category, id);
    var level = this.getShopLevel(category, id);
    var cost;
    if (!item || level >= item.maxLevel || (category === "skins" && this.shopData.skins[id])) { return { ok: false, reason: "max" }; }
    if (["boosts", "items"].indexOf(category) !== -1 && !this.isShopItemAvailable(category, id)) { return { ok: false, reason: "mode" }; }
    if (category === "items" && ["bomb", "mortar", "redBullet"].indexOf(id) !== -1 &&
      ["bomb", "mortar", "redBullet"].some(function (weaponId) {
        return weaponId !== id && this.shopData.items[weaponId] > 0;
      }, this)) {
      return { ok: false, reason: "exclusive" };
    }
    if (useCard) {
      if (!this.getDailyPerkStatus || this.getDailyPerkStatus(now).purchaseCards <= 0) { return { ok: false, reason: "no-card" }; }
      cost = 0;
    } else {
      freeByUnlock = Boolean(this.hasShopFullUnlockFor && this.hasShopFullUnlockFor(category, id, now));
      cost = this.getShopCost(category, id, now);
    }
    if (this.parts < cost) { return { ok: false, reason: "parts", cost: cost }; }
    this.parts -= cost;
    if (category === "skins") {
      this.shopData.skins[id] = true;
      var character = Rework.characters.find(function (item) { return item.skins.indexOf(id) !== -1; });
      if (character) {
        this.shopData.equippedCharacter = character.id;
        if (!this.shopData.equippedSkins) { this.shopData.equippedSkins = {}; }
        this.shopData.equippedSkins[character.id] = id;
      }
      this.shopData.equippedSkin = id;
    }
    else { this.shopData[category][id] = level + 1; }
    if (useCard) { this.consumePurchaseCard(now); }
    else if (freeByUnlock) { this.markShopFullUnlockUsed(category, id, now); }
    this.saveParts();
    this.saveShopData();
    return { ok: true, cost: cost, free: freeByUnlock, usedCard: useCard };
  };

  Game.prototype.purchaseShopItemMax = function (category, id) {
    var purchased = 0;
    var totalCost = 0;
    var result = { ok: false, reason: "max" };
    if (!this.getShopItem(category, id)) { return { ok: false, purchased: 0, cost: 0, reason: "invalid" }; }
    do {
      result = this.purchaseShopItem(category, id);
      if (!result.ok) { break; }
      purchased += 1;
      totalCost += result.cost;
    } while (true);
    return {
      ok: purchased > 0,
      purchased: purchased,
      cost: totalCost,
      reason: result.reason,
      nextCost: result.cost
    };
  };

  Game.prototype.equipSkin = function (id, characterId) {
    if (!this.shopData.skins[id]) { return false; }
    var character = Rework.characters.find(function (item) {
      return item.skins.indexOf(id) !== -1 && (!characterId || item.id === characterId);
    });
    if (!character) { return false; }
    if (!this.shopData.equippedSkins) { this.shopData.equippedSkins = {}; }
    this.shopData.equippedCharacter = character.id;
    this.shopData.equippedSkins[character.id] = id;
    this.shopData.equippedSkin = id;
    this.saveShopData();
    return true;
  };

  Game.prototype.equipCharacter = function (characterId) {
    var character = Rework.characters.find(function (item) { return item.id === characterId; });
    if (!character) { return false; }
    if (!this.shopData.equippedSkins) { this.shopData.equippedSkins = {}; }
    var skinId = this.shopData.equippedSkins[characterId];
    if (!skinId || !this.shopData.skins[skinId] || character.skins.indexOf(skinId) === -1) {
      skinId = character.skins.indexOf("default") !== -1 ? "default" : character.skins[0];
      this.shopData.equippedSkins[characterId] = skinId;
    }
    this.shopData.equippedCharacter = characterId;
    this.shopData.equippedSkin = skinId;
    this.saveShopData();
    return true;
  };

  Game.prototype.getCharacterSkins = function (characterId) {
    var character = Rework.characters.find(function (item) { return item.id === characterId; });
    if (!character) { return []; }
    return character.skins.map(function (skinId) {
      return Config.shop.skins.find(function (item) { return item.id === skinId; }) || null;
    }).filter(Boolean);
  };

  Game.prototype.getSkinCharacter = function (skinId) {
    var character = Rework.characters.find(function (item) { return item.skins.indexOf(skinId) !== -1; });
    return character ? character.id : null;
  };

  Game.prototype.equipSkinLegacy = function (id) {
    if (this.shopData.skins[id]) { this.shopData.equippedSkin = id; this.saveShopData(); return true; }
    return false;
  };

  Game.prototype.openShop = function () {
    if (this.state !== Config.states.MENU) { return; }
    this.setState(Config.states.SHOP);
    if (TankGame.Audio.setMusicTrack) { TankGame.Audio.setMusicTrack(Config.shopBackgroundMusic, false); }
  };

  Game.prototype.closeShop = function () {
    if (this.state !== Config.states.SHOP) { return; }
    this.setState(Config.states.MENU);
    this.updateLevelMusic();
  };

  Game.prototype.activateRunShop = function () {
    var allowed = ["endless", "brave"].indexOf(this.selectedMode) !== -1;
    this.runShop = { healing: 0, frenzy: 0, instantKill: 0, blueShield: 0, rapidBullet: 0, mudTruck: 0, bomb: 0, mortar: 0, redBullet: 0, airSupport: 0 };
    if (allowed) {
      ["healing", "frenzy", "instantKill", "blueShield"].forEach(function (id) {
        this.runShop[id] = this.shopData.boosts[id] || 0;
        this.shopData.boosts[id] = 0;
      }, this);
    }
    this.runShop.rapidBullet = this.shopData.boosts.rapidBullet || 0;
    this.shopData.boosts.rapidBullet = 0;
    this.normalizeWeaponShopItems(this.shopData);
    Config.shop.items.forEach(function (item) {
      if (!this.isShopItemAvailable("items", item.id)) { return; }
      this.runShop[item.id] = this.shopData.items[item.id] || 0;
      this.shopData.items[item.id] = 0;
    }, this);
    // A3 次日单次对局狂暴：榜单日次日的首场单机对局（不含联机）开局消费，整局有效；
    // 与已有 runShop.frenzy 不叠加（取最大值 1 层）。
    if (this.selectedMode !== "online" && this.consumeFrenzyPerk && this.consumeFrenzyPerk()) {
      this.runShop.frenzy = Math.max(this.runShop.frenzy || 0, 1);
    }
    this.shopHealingTimer = 10;
    this.saveShopData();
  };


}());
