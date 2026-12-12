// 商店与零件经济（2026-12-13 从 js/game.js 拆出）
// 加载顺序：必须在 game.js 之后（挂到 TankGame.Game.prototype 上），main.js 之前。
// 依赖：this.shopData / this.parts / this.selectedMode / Config.shop / localStorage("xpz-tank-shop")
(function () {
  "use strict";

  var TankGame = window.TankGame = window.TankGame || {};
  var Config = TankGame.Config;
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
    return this.shopData[category] && this.shopData[category][id] || 0;
  };

  Game.prototype.getShopCost = function (category, id) {
    var item = this.getShopItem(category, id);
    var level = this.getShopLevel(category, id);
    return item && item.baseCost !== undefined ? item.baseCost + level * item.costStep : (item ? item.price : 0);
  };

  Game.prototype.isShopItemAvailable = function (category, id, modeId) {
    var item = this.getShopItem(category, id);
    return Boolean(item && (!item.allowedModes || item.allowedModes.indexOf(modeId || this.selectedMode) !== -1));
  };

  Game.prototype.purchaseShopItem = function (category, id) {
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
    cost = this.getShopCost(category, id);
    if (this.parts < cost) { return { ok: false, reason: "parts", cost: cost }; }
    this.parts -= cost;
    if (category === "skins") { this.shopData.skins[id] = true; this.shopData.equippedSkin = id; }
    else { this.shopData[category][id] = level + 1; }
    this.saveParts();
    this.saveShopData();
    return { ok: true, cost: cost };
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

  Game.prototype.equipSkin = function (id) {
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
    this.shopHealingTimer = 10;
    this.saveShopData();
  };


}());
