// 结算：关卡完成 / 失败后的计分、零件发放、纪录写入与礼包兑换
// （2026-12-13 从 js/game.js 拆出）
// 加载顺序：必须在 game.js 之后（挂到 TankGame.Game.prototype 上），main.js 之前。
// 注意：loadParts / saveParts / loadRecords / sanitizeRecords 仍留在 game.js —— 构造函数直接调用。
(function () {
  "use strict";

  var TankGame = window.TankGame = window.TankGame || {};
  var Config = TankGame.Config;
  var Game = TankGame.Game;

  Game.prototype.redeemGiftCode = function (code) {
    var normalized = String(code || "").trim().toUpperCase();
    if (normalized !== "QUIETWATER") { return { ok: false, reason: "invalid" }; }
    this.parts += 10000;
    this.saveParts();
    return { ok: true, amount: 10000 };
  };

  Game.prototype.getPartsReward = function (modeId, score, isVictory) {
    var settlement = Config.partsSettlement[modeId];
    var adjustedScore = Math.max(0, Math.floor(Number(score) || 0));
    var reward;
    if (!settlement) { return 0; }
    reward = Math.floor(adjustedScore / settlement.scorePerParts) * settlement.partsPerStep;
    if (modeId === "normal" && isVictory) { reward += settlement.victoryBonus; }
    if (modeId === "challenge" && isVictory) { reward *= settlement.victoryMultiplier; }
    return reward;
  };

  Game.prototype.settleParts = function (isVictory) {
    var totalReward = this.getPartsReward(this.selectedMode, this.score, isVictory);
    this.partsTotalReward = totalReward;
    this.partsReward = Math.max(0, totalReward - this.partsGrantedTotal);
    this.partsGrantedTotal = Math.max(this.partsGrantedTotal, totalReward);
    if (this.partsReward > 0) {
      this.parts += this.partsReward;
      this.saveParts();
    }
    return this.partsReward;
  };

  Game.prototype.settleFinalParts = function () {
    // Final defeat still settles the accumulated score; only the ungranted
    // difference is added because earlier level clears may have paid already.
    return this.settleParts(false);
  };

  Game.prototype.saveRecord = function () {
    var record = this.records[this.selectedMode] || { highScore: 0, bestTime: null };
    record.highScore = Math.max(record.highScore || 0, this.score);
    if (this.state === Config.states.VICTORY && (!record.bestTime || this.elapsed < record.bestTime)) {
      record.bestTime = this.elapsed;
    }
    this.records[this.selectedMode] = record;
    try { window.localStorage.setItem("xpz-tank-records", JSON.stringify(this.records)); } catch (error) { }
  };

  Game.prototype.completeLevel = function () {
    if (this.completionHandled) { return; }
    this.completionHandled = true;
    this.score += Math.max(100, 500 - Math.floor(this.levelElapsed * 5));
    this.resultLevel = this.selectedMode === "endless" ? this.endlessLevel :
      (this.selectedMode === "brave" ? this.braveLevel : this.challengeLevel);
    if (this.selectedMode === "endless") {
      if (this.endlessLevel % Config.partsSettlement.endless.scoreMultiplierInterval === 0) {
        this.score = Math.floor(this.score * Config.partsSettlement.endless.scoreMultiplier);
      }
      this.settleParts(true);
      this.rewardLevel = this.endlessLevel;
      this.rewardStage = "primary";
      this.rewardOptions = this.ensureEarlySurvivalReward(this.createRewardOptions(Config.endlessRewards.base, 3));
      this.setState(Config.states.REWARD);
      return;
    }
    if (this.selectedMode === "challenge" && this.challengeLevel < this.maxChallengeLevel) {
      this.lastCompletedLevel = this.challengeLevel;
      this.setState(Config.states.LEVEL_CLEAR);
      TankGame.Audio.play("levelClear");
      return;
    }
    if (this.selectedMode === "brave") {
      if (!this.braveLevelDamaged) { this.braveRevives += 1; }
      this.score = Math.floor(this.score * Config.partsSettlement.brave.scoreMultiplier);
      this.settleParts(true);
      this.lastCompletedLevel = this.braveLevel;
      this.setState(Config.states.LEVEL_CLEAR);
      TankGame.Audio.play("levelClear");
      return;
    }
    if (this.selectedMode === "challenge") {
      this.lastCompletedLevel = this.maxChallengeLevel;
    }
    this.settleParts(true);
    this.setState(Config.states.VICTORY);
    this.saveRecord();
    TankGame.Audio.play("victory");
  };

}());
