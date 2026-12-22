// 结算：计分 / 关卡完成 / 零件发放 / 契约暂存 / 纪录。
// 必须在 game.js 之后加载。所有公式集中在 rework-rules.js，本文件只负责把对局状态喂给规则。
(function () {
  "use strict";

  var TankGame = window.TankGame = window.TankGame || {};
  var Config = TankGame.Config;
  var Rework = TankGame.ReworkConfig || (typeof require === "function" ? require("./rework-config.js") : null);
  var Rules = TankGame.ReworkRules || (typeof require === "function" ? require("./rework-rules.js") : null);
  var Game = TankGame.Game;

  Game.prototype.redeemGiftCode = function (code) {
    var normalized = String(code || "").trim().toUpperCase();
    if (normalized !== "QUIETWATER") { return { ok: false, reason: "invalid" }; }
    // 2026-12-22 定稿：每个存档只能兑换一次，金额 1000 零件（新经济下 10000 太大且原本可无限重复兑）。
    var key = "xpz-tank-gift-codes";
    var redeemed = this.redeemedGiftCodes || {};
    try {
      var stored = JSON.parse(window.localStorage.getItem(key) || "null");
      if (stored && typeof stored === "object") {
        Object.keys(stored).forEach(function (id) { if (stored[id] === true) { redeemed[id] = true; } });
      }
    } catch (error) { /* 坏值忽略 */ }
    this.redeemedGiftCodes = redeemed;
    if (redeemed[normalized]) { return { ok: false, reason: "used" }; }
    redeemed[normalized] = true;
    try { window.localStorage.setItem(key, JSON.stringify(redeemed)); } catch (error) { /* 存储不可用也允许本次兑换 */ }
    this.parts += 1000;
    this.saveParts();
    return { ok: true, amount: 1000 };
  };

  Game.prototype.getEffectiveContract = function () {
    if (this.contract) { return this.contract; }
    if (this.selectedMode === "blast") { return "blast"; }
    if (this.selectedMode === "stealth") { return "stealth"; }
    return null;
  };

  Game.prototype.setContract = function (contractId) {
    if (contractId === null || contractId === undefined || contractId === "") {
      this.contract = null;
      return true;
    }
    if (!Rework.contracts[contractId]) { return false; }
    this.contract = contractId;
    return true;
  };

  Game.prototype.getSettlementModeId = function () {
    var contract = this.getEffectiveContract();
    if (contract === "blast") { return "blast"; }
    if (contract === "stealth") { return "stealth"; }
    return this.selectedMode;
  };

  Game.prototype.getPartsOptions = function (isVictory, extraOptions) {
    var options = Object.assign({
      stagesCleared: 0,
      underlyingMode: this.selectedMode,
      outcome: isVictory ? "extracted" : "dead",
      retainFailedRewards: false
    }, extraOptions || {});
    if (this.selectedMode === "challenge") {
      options.stagesCleared = this.challengeStagesCleared || 0;
    } else if (this.selectedMode === "endless" || this.selectedMode === "blast") {
      options.stagesCleared = this.endlessStagesCleared || 0;
    } else if (this.selectedMode === "brave") {
      options.stagesCleared = this.braveStagesCleared || 0;
    }
    if (this.getEffectiveContract() === "stealth") { options.retainFailedRewards = true; }
    return options;
  };

  Game.prototype.getPartsReward = function (modeId, score, isVictory, options) {
    return Rules.getPartsReward(modeId, score, isVictory, options || {});
  };

  Game.prototype.settleParts = function (isVictory, extraOptions) {
    var settlementMode = this.getSettlementModeId();
    var options = this.getPartsOptions(isVictory, extraOptions);
    var totalReward = Rules.getPartsReward(settlementMode, this.score, isVictory, options);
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
    // 爆破契约中途死亡：本局一分不发；普通/无尽按各自规则只补发尚未入账的差额。
    if (this.getEffectiveContract() === "blast") {
      this.partsTotalReward = 0;
      this.partsReward = 0;
      return 0;
    }
    return this.settleParts(false);
  };

  Game.prototype.canExtractBlastContract = function () {
    if (this.getEffectiveContract() !== "blast" || this.state !== Config.states.REWARD) { return false; }
    if (!this.player || !this.player.alive || this.blastExtracted) { return false; }
    return Boolean(this.blastExtractionAvailable || Rules.getEndlessStage(this.endlessLevel) === Rework.endless.levelsPerEnvironment);
  };

  Game.prototype.extractBlastContract = function () {
    if (!this.canExtractBlastContract()) { return 0; }
    this.blastExtracted = true;
    this.blastExtractionAvailable = false;
    var reward = this.settleParts(true, { outcome: "extracted" });
    this.lastCompletedLevel = this.endlessLevel;
    this.setState(Config.states.VICTORY);
    this.saveRecord();
    TankGame.Audio.play("victory");
    return reward;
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
    // 旧版“过关分 / 连击分 / 时间奖励 / 无尽每 5 关 ×1.2”已按新计分表移除。
    this.resultLevel = this.selectedMode === "endless" || this.selectedMode === "blast" ? this.endlessLevel :
      (this.selectedMode === "brave" ? this.braveLevel : this.challengeLevel);

    if (this.selectedMode === "endless" || this.selectedMode === "blast") {
      this.endlessStagesCleared = (this.endlessStagesCleared || 0) + 1;
      var stage = Rules.getEndlessStage(this.endlessLevel);
      if (stage === Rework.endless.levelsPerEnvironment) {
        // 暂定口径：环境末关通过时先翻倍分数，分数/200 留到整轮结束时按累计分结算。
        this.score = Math.floor(this.score * 2);
      }
      if (this.getEffectiveContract() === "blast") {
        this.blastExtractionAvailable = stage === Rework.endless.levelsPerEnvironment;
      } else {
        this.settleParts(true, { includeScoreParts: false });
      }
      this.rewardLevel = this.endlessLevel;
      this.rewardStage = "primary";
      this.rewardOptions = this.ensureEarlySurvivalReward(this.createRewardOptions(Config.endlessRewards.base, 3));
      this.setState(Config.states.REWARD);
      return;
    }

    if (this.selectedMode === "challenge") {
      this.challengeStagesCleared = Math.max(this.challengeStagesCleared || 0, this.challengeLevel);
      this.lastCompletedLevel = this.challengeLevel;
      // 2026-12-22 定稿：每过一关立即入账（+10 / +50 / +240），之后失败不收回。
      // settleParts 只补发「总奖励 − 已发」的差额，重复调用不会重复发放。
      this.settleParts(true);
      if (this.challengeLevel < this.maxChallengeLevel) {
        this.setState(Config.states.LEVEL_CLEAR);
        TankGame.Audio.play("levelClear");
        return;
      }
      this.settleParts(true);
      this.setState(Config.states.VICTORY);
      this.saveRecord();
      TankGame.Audio.play("victory");
      return;
    }

    if (this.selectedMode === "brave") {
      this.braveStagesCleared = (this.braveStagesCleared || 0) + 1;
      if (!this.braveLevelDamaged) { this.braveRevives += 1; }
      // 勇者分数仅供观赏：不再 ×2，也不再参与零件。
      this.settleParts(true);
      this.lastCompletedLevel = this.braveLevel;
      this.setState(Config.states.LEVEL_CLEAR);
      TankGame.Audio.play("levelClear");
      return;
    }

    if (this.selectedMode === "normal" || this.selectedMode === "stealth") {
      this.settleParts(true);
      this.setState(Config.states.VICTORY);
      this.saveRecord();
      TankGame.Audio.play("victory");
    }
  };

}());
