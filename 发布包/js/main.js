// 2D 引擎的启动入口：由 js/boot.js 在 19 个脚本全部到位后调用一次。
// （以前这里是个立即执行的 IIFE，落地页一进来就建 Game、跑 rAF；现在只有玩家真去点 2D 才启动。）
window.__steel2dBoot = function () {
  "use strict";

  var TankGame = window.TankGame;
  var Config = TankGame.Config;
  var canvas = document.getElementById("gameCanvas");
  var mobileControls = document.getElementById("mobileControls");
  var input = new TankGame.InputManager(canvas);
  var game = new TankGame.Game(canvas, input);
  if (TankGame.Quality) { TankGame.Quality.init(canvas); }
  // 路线A 原生2.5D 试点：仅 ?render=native25d 时启用；默认路径不受影响。
  if (TankGame.Native25D && TankGame.Native25D.attach) { TankGame.Native25D.attach(game); }
  var statsEnabled = false;
  try { statsEnabled = /[?&]stats=1/.test(window.location.search); } catch (error) { statsEnabled = false; }
  var statsEl = null;
  var statsRenderMs = 0;
  var statsFrames = 0;
  var statsLastUpdate = 0;
  if (statsEnabled && document.body) {
    statsEl = document.createElement("div");
    statsEl.id = "perfStats";
    statsEl.style.cssText = "position:fixed;left:12px;top:12px;z-index:9999;pointer-events:none;" +
      "font:12px/1.45 Consolas,monospace;color:#d8f3e6;background:rgba(6,12,10,.66);" +
      "border:1px solid rgba(180,240,210,.22);border-radius:4px;padding:6px 8px;white-space:pre;";
    document.body.appendChild(statsEl);
    var originalRender = game.render;
    game.render = function (delta) {
      var started = performance.now();
      originalRender.call(game, delta);
      statsRenderMs += performance.now() - started;
      statsFrames += 1;
    };
  }
  if (TankGame.Audio.preloadAllAssets) {
    var audioStatusEl = document.getElementById("audioStatus");
    (window.requestIdleCallback || function (callback) { window.setTimeout(callback, 180); })(function () {
      TankGame.Audio.preloadAllAssets(function (progress) {
        if (!audioStatusEl) { return; }
        if (progress.done >= progress.total) {
          audioStatusEl.hidden = true;
          return;
        }
        audioStatusEl.hidden = false;
        audioStatusEl.textContent = "音频加载中 " + progress.done + "/" + progress.total;
      });
    });
  }
  var menuPanel = document.getElementById("menuPanel");
  var singlePanel = document.getElementById("singleModePanel");
  var onlinePanel = document.getElementById("onlineModePanel");
  var roomPanel = document.getElementById("roomPanel");
  var onlineButton = document.getElementById("onlineButton");
  var singlePlayerButton = document.getElementById("singlePlayerButton");
  var singleBackButton = document.getElementById("singleBackButton");
  var singleModeSelector = document.getElementById("singleModeSelector");
  var onlineBackButton = document.getElementById("onlineBackButton");
  var fieldModeButton = document.getElementById("fieldModeButton");
  var roomBackButton = document.getElementById("roomBackButton");
  var roomForm = document.getElementById("roomForm");
  var playerNameInput = document.getElementById("playerNameInput");
  var roomCodeInput = document.getElementById("roomCodeInput");
  var hostRoomButton = document.getElementById("hostRoomButton");
  var joinRoomButton = document.getElementById("joinRoomButton");
  var quickMatchButton = document.getElementById("quickMatchButton");
  var cancelMatchButton = document.getElementById("cancelMatchButton");
  var roomStatus = document.getElementById("roomStatus");
  var roomLobby = document.getElementById("roomLobby");
  var roomCodeValue = document.getElementById("roomCodeValue");
  var roomMembersValue = document.getElementById("roomMembersValue");
  var roomMembersList = document.getElementById("roomMembersList");
  var startRoomButton = document.getElementById("startRoomButton");
  var onlineView = null;
  var singleView = false;
  var pausePanel = document.getElementById("pausePanel");
  var countdownPanel = document.getElementById("countdownPanel");
  var countdownValue = document.getElementById("countdownValue");
  var countdownLabel = document.getElementById("countdownLabel");
  var levelClearPanel = document.getElementById("levelClearPanel");
  var levelClearEyebrow = levelClearPanel.querySelector(".eyebrow");
  var levelClearWarning = levelClearPanel.querySelector(".level-warning");
  var rewardPanel = document.getElementById("rewardPanel");
  var fieldSkillRollPanel = document.getElementById("fieldSkillRollPanel");
  var fieldSkillWheelDisc = document.getElementById("fieldSkillWheelDisc");
  var fieldSkillRollButton = document.getElementById("fieldSkillRollButton");
  var fieldSkillRollStatus = document.getElementById("fieldSkillRollStatus");
  var rewardEyebrow = document.getElementById("rewardEyebrow");
  var rewardTitle = document.getElementById("rewardTitle");
  var rewardSummary = document.getElementById("rewardSummary");
  var rewardOptions = document.getElementById("rewardOptions");
  var blastExtractButton = document.getElementById("blastExtractButton");
  var levelClearSummary = document.getElementById("levelClearSummary");
  var levelProgress = document.getElementById("levelProgress");
  var nextLevelButton = document.getElementById("nextLevelButton");
  var levelHud = document.getElementById("levelHud");
  var levelValue = document.getElementById("levelValue");
  var fieldSkillHud = document.getElementById("fieldSkillHud");
  var fieldSkillValue = document.getElementById("fieldSkillValue");
  var crystalHud = document.getElementById("crystalHud");
  var crystalValue = document.getElementById("crystalValue");
  var victoryPanel = document.getElementById("victoryPanel");
  var defeatPanel = document.getElementById("defeatPanel");
  var startButton = document.getElementById("startButton");
  var partsValue = document.getElementById("partsValue");
  var shopButton = document.getElementById("shopButton");
  var refitEntryButton = document.getElementById("refitEntryButton");
  var leaderboardEntryButton = document.getElementById("leaderboardEntryButton");
  var musicButton = document.getElementById("musicButton");
  var musicVolumePanel = document.getElementById("musicVolumePanel");
  var musicVolumeSlider = document.getElementById("musicVolumeSlider");
  var musicVolumeValue = document.getElementById("musicVolumeValue");
  var muteButton = document.getElementById("muteButton");
  var fullscreenButton = document.getElementById("fullscreenButton");
  var viewButton = document.getElementById("viewButton");
  var viewMenuButton = document.getElementById("viewMenuButton");
  var viewMenu = document.getElementById("viewMenu");
  var viewMenuOptions = viewMenu ? Array.prototype.slice.call(viewMenu.querySelectorAll("[data-pitch]")) : [];
  var modeOptions = singleModeSelector.querySelectorAll(".mode-option");
  var pauseButton = document.getElementById("pauseButton");
  var pauseGiftButton = document.getElementById("pauseGiftButton");
  var resetButton = document.getElementById("resetButton");
  var helpButton = document.getElementById("helpButton");
  var helpPanel = document.getElementById("helpPanel");
  var helpCloseButton = document.getElementById("helpCloseButton");
  var helpPreviousButton = document.getElementById("helpPreviousButton");
  var helpNextButton = document.getElementById("helpNextButton");
  var helpPageIndicator = document.getElementById("helpPageIndicator");
  var helpPages = document.querySelectorAll(".help-page");
  var helpPageIndex = 0;
  var shopPanel = document.getElementById("shopPanel");
  var shopDialog = shopPanel.querySelector(".shop-dialog");
  var shopCloseButton = document.getElementById("shopCloseButton");
  var shopBackButton = document.getElementById("shopBackButton");
  var shopEyebrow = document.getElementById("shopEyebrow");
  var shopSubTabs = document.getElementById("shopSubTabs");
  var shopTitle = document.getElementById("shopTitle");
  var shopItems = document.getElementById("shopItems");
  var economySummary = document.getElementById("economySummary");
  var shopStatus = document.getElementById("shopStatus");
  var shopPartsValue = document.getElementById("shopPartsValue");
  var shopCategory = "shop";
  var shopSubCategory = "boosts";
  var lastLeaderboardRevision = 0;
  var plazaUi = {
    comments: Object.create(null),
    adminToken: readPlazaAdminToken(),
    adminVerified: false,
    adminChecking: false
  };
  var resumeButton = document.getElementById("resumeButton");
  var pauseRestartButton = document.getElementById("pauseRestartButton");
  var pauseMenuButton = document.getElementById("pauseMenuButton");
  var giftPanel = document.getElementById("giftPanel");
  var giftForm = document.getElementById("giftForm");
  var giftCodeInput = document.getElementById("giftCodeInput");
  var giftCloseButton = document.getElementById("giftCloseButton");
  var giftStatus = document.getElementById("giftStatus");
  var giftPanelOpen = false;
  var statusText = document.getElementById("statusText");
  // 左上角那排战斗数值（命数/生命/敌军/得分…）。主菜单里它正好压在「零件 + 商店」那一行上，
  // 所以 MENU / SHOP 状态直接整排隐藏，只在战斗相关状态显示。
  var hud = document.querySelector(".hud");
  var endlessMinimap = document.getElementById("endlessMinimap");
  var endlessMinimapContext = endlessMinimap && endlessMinimap.getContext ? endlessMinimap.getContext("2d") : null;
  var objectiveHud = document.getElementById("objectiveHud");
  var objectiveValue = document.getElementById("objectiveValue");
  var healthValue = document.getElementById("healthValue");
  var healthHud = healthValue.parentElement;
  var modeValue = document.getElementById("modeValue");
  var livesValue = document.getElementById("livesValue");
  var enemyValue = document.getElementById("enemyValue");
  var scoreValue = document.getElementById("scoreValue");
  var comboValue = document.getElementById("comboValue");
  var comboHud = comboValue.parentElement;
  var cooldownValue = document.getElementById("cooldownValue");
  var powerValue = document.getElementById("powerValue");
  var victoryScore = document.getElementById("victoryScore");
  var defeatScore = document.getElementById("defeatScore");
  var victoryMode = document.getElementById("victoryMode");
  var defeatMode = document.getElementById("defeatMode");
  var victoryStats = document.getElementById("victoryStats");
  var defeatStats = document.getElementById("defeatStats");
  var onlineLeaderboard = document.getElementById("onlineLeaderboard");
  var onlineLeaderboardDefeat = document.getElementById("onlineLeaderboardDefeat");
  var victoryContinueButton = document.getElementById("victoryContinueButton");
  var victoryCloseRoomButton = document.getElementById("victoryCloseRoomButton");
  var defeatContinueButton = document.getElementById("defeatContinueButton");
  var defeatCloseRoomButton = document.getElementById("defeatCloseRoomButton");
  var recordSummary = document.getElementById("recordSummary");
  var retryButtons = document.querySelectorAll(".retry-button");
  var menuButtons = document.querySelectorAll(".menu-button");
  var accumulator = 0;
  var previousTime = performance.now();
  var lastCountdownDisplay = null;
  var mobileDevice = Boolean((navigator && navigator.maxTouchPoints > 0) ||
    (window.matchMedia && window.matchMedia("(max-width: 640px)").matches));
  updateMusicVolumeInterface(TankGame.Audio.getMusicVolume());

  function syncInterface() {
    var state = game.state;
    document.getElementById("gameStage").classList.toggle("is-cinematic", state === Config.states.CINEMATIC);
    mobileControls.classList.toggle("is-active", mobileDevice &&
      [Config.states.PLAYING, Config.states.COUNTDOWN].indexOf(state) !== -1);
    menuPanel.hidden = state !== Config.states.MENU || Boolean(onlineView) || singleView;
    singlePanel.hidden = state !== Config.states.MENU || !singleView;
    onlinePanel.hidden = state !== Config.states.MENU || onlineView !== "modes";
    roomPanel.hidden = state !== Config.states.MENU || onlineView !== "room";
    shopPanel.hidden = state !== Config.states.SHOP;
    if (hud) { hud.hidden = state === Config.states.MENU || state === Config.states.SHOP; }
    pausePanel.hidden = state !== Config.states.PAUSED;
    giftPanel.hidden = !giftPanelOpen || state !== Config.states.PAUSED;
    countdownPanel.hidden = state !== Config.states.COUNTDOWN;
    levelClearPanel.hidden = state !== Config.states.LEVEL_CLEAR;
    rewardPanel.hidden = state !== Config.states.REWARD;
    fieldSkillRollPanel.hidden = state !== Config.states.FIELD_ROLL;
    victoryPanel.hidden = state !== Config.states.VICTORY;
    defeatPanel.hidden = state !== Config.states.DEFEAT;
    victoryPanel.classList.toggle("online-result-active", game.selectedMode === "online");
    defeatPanel.classList.toggle("online-result-active", game.selectedMode === "online");
    levelHud.hidden = ["challenge", "endless", "brave", "blast"].indexOf(game.selectedMode) === -1;
    var activeFieldSkill = game.getActiveFieldSkill ? game.getActiveFieldSkill() : null;
    fieldSkillHud.hidden = !activeFieldSkill;
    crystalHud.hidden = !activeFieldSkill;
    fieldSkillValue.textContent = game.getFieldSkillLabel ? game.getFieldSkillLabel() : "--";
    crystalValue.textContent = Math.floor(game.fieldEnergy || 0) + "%";
    levelValue.textContent = (game.selectedMode === "endless" || game.selectedMode === "blast") ? "第 " + game.endlessLevel + " 关" :
      (game.selectedMode === "brave" ? "第 " + game.braveLevel + " 关" : game.challengeLevel + " / " + game.maxChallengeLevel);
    var objectiveText = game.getEndlessObjectiveText ? game.getEndlessObjectiveText() : "";
    if (objectiveHud) { objectiveHud.hidden = !objectiveText; }
    if (objectiveValue) { objectiveValue.textContent = objectiveText || "--"; }
    countdownLabel.textContent = game.selectedMode === "challenge" ? "第 " + game.challengeLevel + " 关 · 准备战斗" :
      ((game.selectedMode === "endless" || game.selectedMode === "blast") ? (game.mode.label + " · 第 " + game.endlessLevel + " 关") :
        (game.selectedMode === "brave" ? "勇者行动 · 第 " + game.braveLevel + " 关" : "准备战斗"));
    pauseButton.hidden = game.selectedMode === "online";
    pauseButton.disabled = game.selectedMode === "online" || (state !== Config.states.PLAYING && state !== Config.states.PAUSED);
    pauseButton.textContent = state === Config.states.PAUSED ? "▶" : "Ⅱ";
    pauseButton.title = state === Config.states.PAUSED ? "继续" : "暂停";
    pauseButton.setAttribute("aria-label", pauseButton.title);
    var onlineRoom = TankGame.Multiplayer.getRoom && TankGame.Multiplayer.getRoom();
    retryButtons.forEach(function (button) {
      button.hidden = game.selectedMode === "online";
      button.textContent = game.selectedMode === "online" ? "房主重开本局" : (button.id === "victoryRetryButton" ? "再次挑战" : "重新出击");
    });
    menuButtons.forEach(function (button) { button.hidden = game.selectedMode === "online"; });
    [victoryContinueButton, defeatContinueButton].forEach(function (button) {
      if (button) { button.hidden = game.selectedMode !== "online" || !onlineRoom || !onlineRoom.result; }
    });
    [victoryCloseRoomButton, defeatCloseRoomButton].forEach(function (button) {
      if (button) { button.hidden = game.selectedMode !== "online" || !onlineRoom || !onlineRoom.result; }
    });
    if (game.selectedMode === "online" && onlineRoom) {
      [victoryContinueButton, defeatContinueButton].forEach(function (button) { if (button) { button.textContent = "继续游戏"; } });
      [victoryCloseRoomButton, defeatCloseRoomButton].forEach(function (button) { if (button) { button.textContent = onlineRoom.host ? "关房" : "退出房间"; } });
    }

    if (state === Config.states.MENU) {
      statusText.textContent = "准备就绪";
    } else if (state === Config.states.FIELD_ROLL) {
      statusText.textContent = "抽取场地技能";
    } else if (state === Config.states.COUNTDOWN) {
      statusText.textContent = "战斗准备";
    } else if (state === Config.states.CINEMATIC) {
      statusText.textContent = "BOSS 投放中";
    } else if (state === Config.states.PAUSED) {
      statusText.textContent = "战斗暂停";
    } else if (state === Config.states.LEVEL_CLEAR) {
      statusText.textContent = "关卡完成";
    } else if (state === Config.states.REWARD) {
      statusText.textContent = "选择强化";
    } else if (state === Config.states.VICTORY) {
      statusText.textContent = "战斗胜利";
    } else if (state === Config.states.DEFEAT) {
      statusText.textContent = "战斗失败";
    } else {
      statusText.textContent = "战场运行中";
    }
    partsValue.textContent = String(game.parts);
    shopPartsValue.textContent = String(game.parts);
    victoryScore.textContent = String(game.score).padStart(4, "0");
    defeatScore.textContent = String(game.score).padStart(4, "0");
    victoryMode.textContent = game.selectedMode === "challenge" ? "挑战模式 · 三关通关" : game.mode.label;
    defeatMode.textContent = game.selectedMode === "challenge" ? "挑战模式 · 第 " + game.resultLevel + " 关" :
      (game.selectedMode === "endless" ? "无尽模式 · 第 " + game.resultLevel + " 关" :
        (game.selectedMode === "brave" ? "勇者行动 · 第 " + game.resultLevel + " 关" : game.mode.label));
    renderStats(victoryStats);
    renderStats(defeatStats);
    renderOnlineLeaderboard();
    renderShop();
    updateRecordSummary();
    if (state === Config.states.REWARD) {
      if (game.getEffectiveContract && game.getEffectiveContract() === "blast") {
        rewardEyebrow.textContent = "爆破契约 · 本局奖励暂存";
        rewardTitle.textContent = game.canExtractBlastContract() ? "环境已肃清 · 可立即撤离" : "选择强化，或继续深入下一环境";
        rewardSummary.textContent = "第 " + game.rewardLevel + " 关完成 · 当前分数 " + game.score + " · 撤离可得 " + Math.floor(game.score / 100) + " 零件（中途死亡全部失去）";
      } else {
        rewardEyebrow.textContent = game.rewardStage === "permanent" ? "每两关一次 · 永久效果" : "每关一次 · 基础数值或临时增益";
        rewardTitle.textContent = game.rewardStage === "permanent" ? "选择一项永久效果" : "选择一项强化";
        rewardSummary.textContent = "第 " + game.rewardLevel + " 关完成 · 获得零件 +" + (game.partsReward || 0) + " · 随机三选一";
      }
      rewardOptions.innerHTML = game.rewardOptions.map(function (reward, index) {
        var level = game.endlessPermanent[reward.id] || 0;
        var detail = reward.id === "maxHealth" ? "+" + game.getEndlessRewardAmount(reward.id, game.rewardLevel) + " 生命上限" : reward.id === "attack" ? "+" + game.getEndlessRewardAmount(reward.id, game.rewardLevel) + " 攻击力" : reward.id === "splitBullet" ? "选择后发射 " + (level + 2) + " 颗子弹，每颗 70% 伤害" : reward.id === "explosive" ? "碎片伤害 " + Math.round((0.25 + level * 0.05) * 100) + "%" : reward.id === "speed" ? "移速提升 " + (40 + level * 5) + "%" : reward.id === "supportCall" ? "支援冷却 " + game.getSupportCooldown().toFixed(1) + " 秒" : reward.description;
        return "<button class=\"reward-option\" type=\"button\" data-reward-index=\"" + index + "\"><strong>" + reward.label + "</strong><span>" + detail + "</span>" + (level ? "<em>Lv." + level + "</em>" : "") + "</button>";
      }).join("");
    }
    if (blastExtractButton) {
      var canExtract = state === Config.states.REWARD && game.canExtractBlastContract && game.canExtractBlastContract();
      blastExtractButton.hidden = !canExtract;
      blastExtractButton.textContent = canExtract ? "立即撤离 · 领取 " + Math.floor(game.score / 100) + " 零件" : "爆破契约 · 立即撤离";
    }
    if (state === Config.states.LEVEL_CLEAR) {
      if (game.selectedMode === "brave") {
        levelClearEyebrow.textContent = "勇者行动 · BOSS 已击破";
        levelClearSummary.textContent = "第 " + game.resultLevel + " 关已突破 · 获得零件 +" + (game.partsReward || 0) + " · 下一关对应无尽第 " + ((game.braveLevel + 1) * 6) + " 关";
        nextLevelButton.textContent = "挑战第 " + (game.braveLevel + 1) + " 关";
        levelClearWarning.textContent = "下一关重新补满生命，失败后从第一关重新开始";
        levelProgress.innerHTML = "<span class=\"level-step is-complete\">" + game.braveLevel + "</span><i></i><span class=\"level-step is-next\">" + (game.braveLevel + 1) + "</span>";
      } else {
        levelClearEyebrow.textContent = "挑战进度";
        levelClearWarning.textContent = "下一关重新补满生命，失败将从第一关重来";
        levelClearSummary.textContent = "第 " + game.resultLevel + " 关已突破 · 获得零件 +" + (game.partsReward || 0) + " · 下一关敌军将更强";
        nextLevelButton.textContent = "进入第 " + (game.challengeLevel + 1) + " 关";
        levelProgress.innerHTML = game.mode.levels.map(function (level) {
          var className = level.level <= game.lastCompletedLevel ? "is-complete" : (level.level === game.challengeLevel + 1 ? "is-next" : "");
          return "<span class=\"level-step " + className + "\">" + level.level + "</span>";
        }).join("<i></i>");
      }
    }
  }

  function formatTime(seconds) {
    if (!seconds && seconds !== 0) { return "--"; }
    var minutes = Math.floor(seconds / 60);
    var remaining = Math.floor(seconds % 60);
    return minutes + ":" + String(remaining).padStart(2, "0");
  }

  function renderStats(container) {
    var accuracy = game.stats.shots > 0 ? Math.round(game.stats.hits / game.stats.shots * 100) : 0;
    var record = game.records[game.selectedMode] || {};
    var displayedPartsReward = container === defeatStats ? (game.partsTotalReward || game.partsReward || 0) : (game.partsReward || 0);
    var values = [
      ["战斗用时", formatTime(game.elapsed)],
      ["命中率", accuracy + "%"],
      ["击毁敌军", String(game.stats.kills)],
      game.selectedMode === "challenge" ? ["到达关卡", game.resultLevel + " / " + game.maxChallengeLevel] :
        (["endless", "brave"].indexOf(game.selectedMode) !== -1 ? ["到达关卡", "第 " + game.resultLevel + " 关"] : ["剩余命数", String(game.lives)]),
      ["最高得分", String(record.highScore || game.score).padStart(4, "0")],
      ["最佳时间", formatTime(record.bestTime)],
      [container === defeatStats ? "本局累计零件" : "本次零件", "+" + String(displayedPartsReward)]
    ];
    container.innerHTML = values.map(function (value) {
      return '<div class="result-stat"><span>' + value[0] + '</span><strong>' + value[1] + '</strong></div>';
    }).join("");
  }

  function updateRecordSummary() {
    var record = game.records[game.selectedMode] || {};
    recordSummary.textContent = "本机纪录：最高 " + String(record.highScore || 0).padStart(4, "0") + " · 最快 " + formatTime(record.bestTime);
  }

  var shopTabLabels = { shop: "商店", refit: "进化树", leaderboard: "排行榜", plaza: "战报广场" };
  var shopEyebrowLabels = { shop: "零件整备中心", refit: "永久进化", leaderboard: "每日无尽竞速", plaza: "每日战报" };
  var EVO_TIER_ROMAN = ["I", "II", "III", "IV", "V"];

  function shopTabStatus(category) {
    if (category === "refit") { return "点亮进化节点"; }
    if (category === "leaderboard") { return "每日排行榜"; }
    if (category === "plaza") { return "每日战报广场"; }
    return "选择一项商品";
  }

  function shopItemCategory() {
    return shopCategory === "shop" ? shopSubCategory : shopCategory;
  }

  function dailyPerksMarkup() {
    if (!game.getDailyPerkStatus) { return ""; }
    var status = game.getDailyPerkStatus();
    var parts = [];
    if (status.fullUnlock) {
      parts.push("今日全解锁 · 每件商品可免费购买 1 次（已用 " + Object.keys(status.fullUnlockUsed || {}).length + " 件）");
    }
    if (status.purchaseCards > 0) { parts.push("临时商品购买卡 ×" + status.purchaseCards + " · 今日有效"); }
    if (status.frenzyNextBattle) { parts.push("下场狂暴 · 今日首场单机对局生效（攻击 +15% · 移速 +5%）"); }
    if (!parts.length) { return ""; }
    return '<div class="economy-line economy-perk-line" id="dailyPerkStatus"><strong>今日效果</strong><span>' + parts.join(" · ") + '</span></div>';
  }

  function economyClaimsMarkup(summary) {
    var idleMinutes = Math.floor(summary.idle.progressMs / 60000);
    return '<div class="economy-summary-head"><strong>零件补给</strong><span>挂机与战斗时长奖励</span></div>' + dailyPerksMarkup() +
      '<div class="economy-line"><strong>挂机</strong><span>' + idleMinutes + " / " + (summary.idle.maxHours * 60) + " 分钟 · 可领 " + summary.idle.parts + ' 零件</span><button type="button" class="secondary-button economy-claim-button" data-economy-action="claim-idle" ' + (summary.idle.parts <= 0 ? "disabled" : "") + '>领取挂机</button></div>' +
      '<div class="economy-line"><strong>今日战斗</strong><span>' + summary.daily.countedMinutes + " / " + summary.daily.maxMinutes + " 分钟 · 可领 " + summary.daily.claimableParts + ' 零件</span><button type="button" class="secondary-button economy-claim-button" data-economy-action="claim-daily" ' + (summary.daily.claimableParts <= 0 ? "disabled" : "") + '>领取今日</button></div>' +
      '<div class="economy-line"><strong>累计战斗</strong><span>' + summary.lifetime.hours + " 小时 · 可领 " + summary.lifetime.claimableParts + ' 零件</span><button type="button" class="secondary-button economy-claim-button" data-economy-action="claim-lifetime" ' + (summary.lifetime.claimableParts <= 0 ? "disabled" : "") + '>领取累计</button></div>';
  }

  function leaderboardSummaryMarkup(summary, connection) {
    var remote = Boolean(connection && connection.remote);
    var leaderboard = summary.leaderboard;
    var rankText = leaderboard.rank ? (remote ? "全服第 " : "无尽第 ") + leaderboard.rank + " 名" : "暂无排名";
    var syncText = remote ? leaderboardSyncText(connection) : "";
    return '<div class="economy-line"><strong id="leaderboardTitle">' + (remote ? "全服排行榜" : "本机排行榜") + '</strong><span id="leaderboardRankSummary">' + rankText + " · 待领每日奖励 " + summary.leaderboardPendingParts + " 零件" + syncText + '</span><button type="button" class="secondary-button economy-claim-button" data-economy-action="claim-leaderboard" ' + (summary.leaderboardPendingParts <= 0 ? "disabled" : "") + '>领取榜单</button></div>' +
      (remote ? '<div class="economy-line leaderboard-nickname-line"><strong>车长昵称</strong><span class="leaderboard-nickname-field"><input id="leaderboardNicknameInput" type="text" maxlength="' + TankGame.ReworkConfig.economy.leaderboard.nicknameMaxLength + '" value="' + escapeHtml(game.economyData.profile.nickname) + '" aria-label="车长昵称" autocomplete="off"><button type="button" class="secondary-button economy-claim-button" data-economy-action="save-nickname">保存昵称</button></span></div><div id="leaderboardBoard" class="leaderboard-board">' + leaderboardBoardMarkup() + '</div><div class="economy-line leaderboard-plaza-entry"><strong>每日战报广场</strong><span>战报卡 · 点赞 · 简短评论 · 管理员公告</span><button type="button" class="secondary-button economy-claim-button" data-economy-action="open-plaza">进入广场</button></div>' : '<p class="economy-note">离线本机榜：由本地成绩与本地机器人生成，不与其他玩家联网比较。</p>');
  }

  var EVO_SKILL_BLURBS = {
    mechanicalAscension: "回血 20% · 护盾 +1 · 攻击 / 移速 / 攻速 / 弹速提升",
    undyingTotem: "主动回血 + 护盾；倒下时消耗能量复活",
    trumpCard: "斩击 / 领域两种用法；每级降低耗能",
    voodooBullet: "毒弹：持续耗能，叠加毒伤",
    paradiseMade: "持续 20 秒，受击自动传送闪避",
    bitterWinter: "冻结敌军 15 秒，BOSS 冻结时长减半"
  };

  function evolutionPips(level, maxLevel) {
    var html = "";
    for (var i = 1; i <= maxLevel; i += 1) {
      html += '<i class="' + (i <= level ? "is-on" : "") + '"></i>';
    }
    return '<span class="evo-pips" aria-hidden="true">' + html + '</span>';
  }

  function evolutionNodeMarkup(node, tree, branchById, slotById, parts) {
    var branch = branchById[node.branch];
    var statusClass = node.status === "owned" ? "is-owned" : (node.status === "available" ? "is-available" : "is-locked");
    var tier = tree.tiers[node.tier - 1];
    var stateText;
    if (node.status === "owned") {
      stateText = "已点亮";
    } else if (node.status === "available") {
      stateText = "点亮 · " + node.cost + " 零件";
    } else if (node.status === "locked-tier") {
      stateText = "阶段未开 · " + (tier ? tier.count + "/" + tier.required : "");
    } else {
      var previous = slotById[node.branch + (node.tier - 1)];
      stateText = previous ? "需先点亮 " + previous.name : "未解锁";
    }
    var unaffordable = node.status === "available" && parts < node.cost;
    var disabled = node.status !== "available";
    var effect = "+" + branch.perNode + branch.unit + " " + branch.statLabel;
    return '<button type="button" class="evo-node ' + statusClass + (unaffordable ? " is-unaffordable" : "") + '" data-evo-node="' + node.id + '" data-evo-status="' + node.status + '"' + (disabled ? " disabled" : "") + ' title="' + escapeHtml(node.name + " · " + node.flavor + " · " + effect) + '">' +
      '<span class="evo-node-tier">阶段 ' + EVO_TIER_ROMAN[node.tier - 1] + '</span>' +
      '<strong class="evo-node-name">' + node.name + '</strong>' +
      '<span class="evo-node-flavor">' + node.flavor + '</span>' +
      '<span class="evo-node-effect">' + effect + '</span>' +
      '<span class="evo-node-state">' + stateText + '</span>' +
      '</button>';
  }

  function evolutionTreeMarkup() {
    var tree = game.getEvolutionTree();
    var Rework = TankGame.ReworkConfig;
    var branchById = {};
    var slotById = {};
    tree.branches.forEach(function (branch) { branchById[branch.id] = branch; });
    tree.nodes.forEach(function (node) { slotById[node.branch + node.tier] = node; });

    var statCards = tree.branches.map(function (branch) {
      var progress = branch.cap > branch.base ? (branch.current - branch.base) / (branch.cap - branch.base) : 0;
      return '<div class="evo-stat is-' + branch.id + '">' +
        '<div class="evo-stat-head"><span>' + branch.statLabel + '</span><small>基础 ' + branch.base + branch.unit + '</small></div>' +
        '<strong>' + branch.current + '<small>' + branch.unit + ' / ' + branch.cap + branch.unit + '</small></strong>' +
        '<div class="evo-meter"><i style="width:' + Math.round(progress * 100) + '%"></i></div>' +
        '<small>每节点 +' + branch.perNode + branch.unit + ' · Lv.' + branch.level + ' / ' + branch.maxLevel + '</small>' +
        '</div>';
    }).join("");

    var tierHeads = '<div class="evo-tree-root"><span class="evo-root-mark">◈</span><span><strong>底盘核心</strong><small>三条进化路线</small></span></div>' + tree.tiers.map(function (tier) {
      var label = tier.tier === 1 ? "起始层 · 开放" : (tier.unlocked ? "已开启" : "上一层 " + tier.count + " / " + tier.required);
      return '<div class="evo-tier-head ' + (tier.unlocked ? "is-open" : "is-locked") + '"><strong>阶段 ' + EVO_TIER_ROMAN[tier.tier - 1] + '</strong><small>' + label + '</small></div>';
    }).join("");

    var lanes = tree.branches.map(function (branch) {
      var laneNodes = tree.nodes.filter(function (node) { return node.branch === branch.id; }).sort(function (a, b) { return a.tier - b.tier; });
      return '<div class="evo-lane is-' + branch.id + '">' +
        '<div class="evo-lane-title"><span class="evo-lane-glyph">' + branch.glyph + '</span><span><strong>' + branch.label + '</strong><small>每节点 +' + branch.perNode + branch.unit + ' ' + branch.shortStat + '</small></span></div>' +
        laneNodes.map(function (node) { return evolutionNodeMarkup(node, tree, branchById, slotById, game.parts); }).join("") +
        '</div>';
    }).join("");

    var envLabels = {};
    Rework.environments.forEach(function (environment) { envLabels[environment.id] = environment.label; });
    var refitItems = game.getRefitItems();
    var skillCards = refitItems.filter(function (item) { return item.kind === "fieldSkill"; }).map(function (item) {
      var skill = Rework.fieldSkills[item.skillId] || {};
      var environmentLabel = envLabels[skill.environmentId] || "";
      var action = item.cost === null ? "已满级" : (item.level === 0 ? "解锁 · " + item.cost + " 零件" : "升级 · " + item.cost + " 零件");
      var cardClass = item.level === 0 ? "is-locked" : (item.cost === null ? "is-max" : "is-unlocked");
      return '<article class="evo-skill-card ' + cardClass + '">' +
        '<div class="evo-skill-head"><span class="evo-skill-glyph">' + (item.level === 0 ? "◇" : "◆") + '</span><div><h4>' + item.label + '</h4><small>' + environmentLabel + ' · Lv.' + item.level + ' / ' + item.maxLevel + '</small></div></div>' +
        evolutionPips(item.level, item.maxLevel) +
        '<p class="evo-skill-blurb">' + (EVO_SKILL_BLURBS[item.skillId] || "") + '</p>' +
        '<p class="evo-skill-desc">' + item.description + '</p>' +
        '<button type="button" class="shop-buy-button evo-buy-button" data-refit-id="' + item.id + '" aria-label="' + (item.level === 0 ? "解锁" : "升级") + ' ' + item.label + '"' + (item.cost === null ? " disabled" : "") + '>' + action + '</button>' +
        '</article>';
    }).join("");

    var idleItem = refitItems.filter(function (item) { return item.kind === "idle"; })[0];
    var logistics = "";
    if (idleItem) {
      var idleAction = idleItem.cost === null ? "已满级" : (idleItem.level === 0 ? "解锁 · " + idleItem.cost + " 零件" : "扩容 · " + idleItem.cost + " 零件");
      logistics = '<article class="evo-logi-card">' +
        '<div class="evo-logi-copy"><div class="evo-skill-head"><span class="evo-skill-glyph">⚙</span><div><h4>' + idleItem.label + ' <small>Lv.' + idleItem.level + ' / ' + idleItem.maxLevel + '</small></h4><small>挂机产出扩容 · 独立于三条属性路线</small></div></div>' +
        evolutionPips(idleItem.level, idleItem.maxLevel) +
        '<p class="evo-skill-desc">' + idleItem.description + '</p></div>' +
        '<button type="button" class="shop-buy-button evo-buy-button" data-refit-id="' + idleItem.id + '" aria-label="' + (idleItem.level === 0 ? "解锁" : "扩容") + ' ' + idleItem.label + '"' + (idleItem.cost === null ? " disabled" : "") + '>' + idleAction + '</button>' +
        '</article>';
    }

    return '<div id="evolutionTree" class="evo-shell">' +
      '<div class="evo-summary">' +
        '<div class="evo-summary-head"><div><strong>底盘进化图谱</strong><span>点亮节点，永久强化属性 · 仅在无尽 / 勇者 / 爆破生效</span></div>' +
        '<div class="evo-summary-count"><b>' + tree.owned + '</b> / ' + tree.total + ' 节点已点亮<small>已投入 ' + tree.spent + ' 零件</small></div></div>' +
        '<div class="evo-stats">' + statCards + '</div>' +
      '</div>' +
      '<div class="evo-tree-scroll"><div class="evo-tree" role="group" aria-label="属性进化树">' +
        '<div class="evo-tree-head">' + tierHeads + '</div>' + lanes +
      '</div></div>' +
      '<p class="evo-swipe-hint">左右滑动查看完整进化树</p>' +
      '<div class="evo-legend"><span><i class="evo-dot is-owned"></i>已点亮</span><span><i class="evo-dot is-available"></i>可点亮</span><span><i class="evo-dot is-locked"></i>未解锁</span><span class="evo-legend-rule">路线规则：同线逐阶点亮；上一阶段任意点亮 2 个节点后，下一阶段开放。</span></div>' +
      ordnanceMarkup() +
      '<section class="evo-section evo-skills" aria-label="环境专精">' +
        '<div class="evo-section-head"><div><h3>环境专精</h3><p>六条场地技能进化线 · 解锁后进入对应环境自动生效 · G 键触发</p></div><small>永久解锁 · 每级耗能 -2</small></div>' +
        '<div class="evo-skill-grid">' + skillCards + '</div>' +
      '</section>' +
      '<section class="evo-section evo-logistics" aria-label="后勤线">' +
        '<div class="evo-section-head"><div><h3>后勤线</h3><p>挂机产出扩容 · 独立于三条属性路线</p></div></div>' +
        logistics +
      '</section>' +
      '</div>';
  }

  function ordnanceMarkup() {
    var state = game.getOrdnanceState ? game.getOrdnanceState() : null;
    if (!state) { return ""; }
    var cards = state.nodes.map(function (node) {
      var active = node.active;
      var locked = !node.unlocked;
      var unaffordable = locked && node.cost > game.parts;
      var action = active ? "使用中" : (locked ? "解锁 · " + node.cost + " 零件" : "切换");
      return '<article class="evo-ordnance-card ' + (active ? "is-active" : (locked ? "is-locked" : "is-unlocked")) + '">' +
        '<div class="evo-ordnance-copy"><span class="evo-ordnance-glyph" aria-hidden="true">' + node.glyph + '</span><div><h4>' + node.label + '</h4><p>' + node.description + '</p></div></div>' +
        '<button type="button" class="shop-buy-button evo-ordnance-button' + (unaffordable ? " is-unaffordable" : "") + '" data-ordnance-id="' + node.id + '" data-ordnance-status="' + node.status + '"' + (active ? " disabled" : "") + '>' + action + '</button>' +
        '</article>';
    }).join("");
    return '<section class="evo-section evo-ordnance" aria-label="军械切换">' +
      '<div class="evo-section-head"><div><h3>军械切换</h3><p>三选一 · 解锁后永久切换 · 没有等级或概率成长</p></div><small>仅无尽 / 勇者 · 与红弹可并存</small></div>' +
      '<div class="evo-ordnance-grid">' + cards + '</div>' +
      '</section>';
  }

  function skinBonusSummary(skinId) {
    var bonus = game.getSkinBonuses ? game.getSkinBonuses(skinId) : ((TankGame.ReworkConfig.skinBonuses || {})[skinId] || {});
    var parts = [];
    var signed = function (value) { return (value > 0 ? "+" : "") + value; };
    if (bonus.healthFlat) { parts.push(signed(bonus.healthFlat) + " 生命"); }
    if (bonus.attackFlat) { parts.push(signed(bonus.attackFlat) + " 攻击"); }
    if (bonus.attackSpeedPct) { parts.push("攻速 " + signed(bonus.attackSpeedPct) + "%"); }
    if (bonus.moveSpeedPct) { parts.push("移速 " + signed(bonus.moveSpeedPct) + "%"); }
    if (bonus.healthPct) { parts.push("生命 " + signed(Math.round(bonus.healthPct * 100)) + "%"); }
    if (bonus.damagePct) { parts.push("攻击 " + signed(Math.round(bonus.damagePct * 100)) + "%"); }
    if (bonus.speedPct) { parts.push("移速 " + signed(Math.round(bonus.speedPct * 100)) + "%"); }
    return parts.join(" · ");
  }

  function renderShop() {
    var Rework = TankGame.ReworkConfig;
    var leaderboardConnection = game.getLeaderboardConnection ? game.getLeaderboardConnection() : { remote: false, online: true, lastSyncAt: 0 };
    var leaderboardRemote = Boolean(leaderboardConnection.remote);
    if (shopCategory === "plaza" && !leaderboardRemote) { shopCategory = "shop"; }
    if (shopCategory === "shop" && !Config.shop.categories.some(function (category) { return category.id === shopSubCategory; })) {
      shopSubCategory = Config.shop.categories[0].id;
    }
    shopItems.classList.toggle("is-evolution", shopCategory === "refit");
    if (shopDialog) { shopDialog.dataset.view = shopCategory; }
    if (shopTitle) { shopTitle.textContent = shopTabLabels[shopCategory] || "商店"; }
    if (shopEyebrow) { shopEyebrow.textContent = shopEyebrowLabels[shopCategory] || "零件整备中心"; }
    if (shopBackButton) { shopBackButton.hidden = shopCategory !== "plaza"; }
    if (shopSubTabs) {
      if (shopCategory === "shop") {
        shopSubTabs.hidden = false;
        shopSubTabs.innerHTML = Config.shop.categories.map(function (category) {
          return '<button class="shop-subtab ' + (category.id === shopSubCategory ? "is-active" : "") + '" type="button" data-shop-subcategory="' + category.id + '"' + (category.id === shopSubCategory ? ' aria-current="page"' : '') + '>' + category.label + '</button>';
        }).join("");
      } else {
        shopSubTabs.hidden = true;
        shopSubTabs.innerHTML = "";
      }
    }
    if (economySummary) {
      economySummary.classList.toggle("is-plaza", shopCategory === "plaza");
      economySummary.classList.toggle("is-leaderboard", shopCategory === "leaderboard");
      if (shopCategory === "shop") {
        economySummary.hidden = false;
        economySummary.innerHTML = economyClaimsMarkup(game.getEconomySummary());
      } else if (shopCategory === "leaderboard") {
        economySummary.hidden = false;
        economySummary.innerHTML = leaderboardSummaryMarkup(game.getEconomySummary(), leaderboardConnection);
      } else if (shopCategory === "plaza") {
        economySummary.hidden = false;
        economySummary.innerHTML = plazaMarkup();
      } else {
        economySummary.hidden = true;
        economySummary.innerHTML = "";
      }
    }
    if (shopCategory === "plaza" || shopCategory === "leaderboard") {
      shopItems.hidden = true;
      shopItems.innerHTML = "";
      return;
    }
    shopItems.hidden = false;
    if (shopCategory === "refit") {
      shopItems.innerHTML = evolutionTreeMarkup();
      return;
    }
    var itemCategory = shopItemCategory();
    if (itemCategory === "skins") {
      var characterId = game.shopData.equippedCharacter || "standard";
      var characters = Rework.characters;
      var skinItems = game.getCharacterSkins(characterId);
      var picker = '<label class="skin-character-picker"><span>坦克角色</span><select id="skinCharacterSelect">' + characters.map(function (character) {
        return '<option value="' + character.id + '" ' + (character.id === characterId ? "selected" : "") + '>' + character.label + '</option>';
      }).join("") + '</select><small>' + ((game.getCharacter(characterId) || {}).description || "") + '</small></label>';
      var cardsLeft = game.getDailyPerkStatus ? game.getDailyPerkStatus().purchaseCards : 0;
      shopItems.innerHTML = picker + skinItems.map(function (item) {
        var owned = Boolean(game.shopData.skins[item.id]);
        var equipped = game.shopData.equippedSkin === item.id && game.shopData.equippedCharacter === characterId;
        var freeNow = !owned && game.hasShopFullUnlockFor && game.hasShopFullUnlockFor("skins", item.id);
        var action = equipped ? "已装备" : (owned ? "装备" : (freeNow ? "今日免费" : (item.price + " 零件")));
        var image = item.image ? '<img src="' + item.image + '" alt="" aria-hidden="true">' : '<span class="shop-item-glyph">◆</span>';
        var cardButton = (!owned && !freeNow && cardsLeft > 0) ? '<button class="shop-buy-button shop-card-button" type="button" data-shop-card-id="' + item.id + '" aria-label="用卡购买 ' + item.label + '">用卡免费</button>' : '';
        var bonusSummary = skinBonusSummary(item.id) || "无属性加成";
        return '<article class="shop-item ' + (equipped ? "is-equipped" : "") + '">' + image + '<div class="shop-item-copy"><h3>' + item.label + '</h3><p>' + item.description + '</p><span>' + (owned ? "已解锁" : "未解锁") + '</span><small>角色皮肤 · ' + bonusSummary + '</small></div><button class="shop-buy-button" type="button" data-shop-id="' + item.id + '" aria-label="皮肤 ' + item.label + '" ' + (equipped ? "disabled" : "") + '>' + action + '</button>' + cardButton + '</article>';
      }).join("");
      return;
    }
    var cardsLeft = game.getDailyPerkStatus ? game.getDailyPerkStatus().purchaseCards : 0;
    var items = Config.shop[itemCategory] || [];
    shopItems.innerHTML = items.map(function (item) {
      var level = game.getShopLevel(itemCategory, item.id);
      var capped = level >= item.maxLevel;
      var available = ["boosts", "items"].indexOf(itemCategory) === -1 || game.isShopItemAvailable(itemCategory, item.id);
      var freeNow = !capped && available && game.hasShopFullUnlockFor && game.hasShopFullUnlockFor(itemCategory, item.id);
      var action = !available ? "切换模式" : (capped ? "已满级" : (freeNow ? "今日免费" : (game.getShopCost(itemCategory, item.id) + " 零件")));
      var image = item.image ? '<img src="' + item.image + '" alt="" aria-hidden="true">' : '<span class="shop-item-glyph">◆</span>';
      var modeText = item.allowedModes ? "适用：" + item.allowedModes.map(function (modeId) { return Config.modes[modeId].label.replace("模式", ""); }).join(" / ") : "适用：所有模式";
      var disabled = !available || capped;
      var cardButton = (!capped && available && !freeNow && cardsLeft > 0) ? '<button class="shop-buy-button shop-card-button" type="button" data-shop-card-id="' + item.id + '" aria-label="用卡购买 ' + item.label + '">用卡免费</button>' : '';
      return '<article class="shop-item">' + image + '<div class="shop-item-copy"><h3>' + item.label + '</h3><p>' + item.description + '</p><span>' + (level ? "持有 " + level + " / " + item.maxLevel : "未购买") + '</span><small>' + modeText + '</small></div><button class="shop-buy-button" type="button" data-shop-id="' + item.id + '" title="普通点击购买 1 次；按住 Shift 点击可尽可能多购买" aria-label="购买 ' + item.label + '" ' + (disabled ? "disabled" : "") + '>' + action + '</button>' + cardButton + '</article>';
    }).join("");
  }

  function escapeHtml(value) {
    return String(value === undefined || value === null ? "" : value).replace(/[&<>"']/g, function (character) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character];
    });
  }

  function leaderboardSyncText(connection) {
    if (!connection || !connection.remote) { return ""; }
    if (!connection.online) { return connection.lastSyncAt ? " · 离线 · 使用缓存" : " · 正在同步…"; }
    if (!connection.lastSyncAt) { return " · 正在同步…"; }
    var date = new Date(connection.lastSyncAt);
    return " · 已同步 " + String(date.getHours()).padStart(2, "0") + ":" +
      String(date.getMinutes()).padStart(2, "0") + ":" + String(date.getSeconds()).padStart(2, "0");
  }

  function leaderboardBoardMarkup() {
    var connection = game.getLeaderboardConnection ? game.getLeaderboardConnection() : null;
    if (!connection || !connection.remote) { return ""; }
    var top = game.getLeaderboardTop(5) || [];
    var rows = top.length ? top.map(function (entry) {
      var isMe = entry.id === game.economyData.profile.playerId;
      return '<li class="leaderboard-row' + (isMe ? " is-me" : "") + '"><span class="leaderboard-rank">#' + entry.rank +
        '</span><span class="leaderboard-name">' + escapeHtml(entry.name) + '</span><strong class="leaderboard-score">' +
        String(entry.score).padStart(4, "0") + '</strong></li>';
    }).join("") : '<li class="leaderboard-empty">' + (connection.online ? "今日暂无成绩，来抢第一" : "等待全服数据…") + '</li>';
    return '<div class="leaderboard-board-head"><strong>全服榜 · 今日无尽</strong><span>' +
      leaderboardSyncText(connection).replace(/^ · /, "") + '</span></div><ol class="leaderboard-rows">' + rows + '</ol>';
  }

  function readPlazaAdminToken() {
    try {
      return window.sessionStorage.getItem(TankGame.ReworkConfig.economy.leaderboard.plaza.adminSessionStorageKey) || "";
    } catch (error) { return ""; }
  }

  function writePlazaAdminToken(token) {
    try {
      var key = TankGame.ReworkConfig.economy.leaderboard.plaza.adminSessionStorageKey;
      if (token) { window.sessionStorage.setItem(key, token); }
      else { window.sessionStorage.removeItem(key); }
    } catch (error) { /* 隐私模式/存储不可用，仅保留内存态 */ }
  }

  function plazaConfig() {
    return TankGame.ReworkConfig.economy.leaderboard.plaza;
  }

  function plazaReasonText(reason) {
    var labels = {
      network: "网络不可用",
      unauthorized: "管理员口令无效",
      admin_unconfigured: "服务端尚未配置管理员口令",
      rate: "操作太快，请稍后再试",
      blocked: "内容包含不允许的词",
      too_long: "内容过长",
      empty: "内容不能为空",
      forbidden: "只能删除自己的评论",
      report_not_found: "该战报已不存在",
      not_found: "内容不存在或已删除",
      pending: "操作进行中",
      invalid_day: "日期无效",
      invalid_sort: "排序方式无效",
      mock: "当前是离线本机模式"
    };
    return labels[reason] || String(reason || "未知错误");
  }

  function formatPlazaClock(timestamp) {
    var value = Number(timestamp);
    if (!value) { return "--:--"; }
    var date = new Date(value + 8 * 3600000);
    return String(date.getUTCHours()).padStart(2, "0") + ":" + String(date.getUTCMinutes()).padStart(2, "0");
  }

  function formatPlazaDateTime(timestamp) {
    var value = Number(timestamp);
    if (!value) { return ""; }
    var date = new Date(value + 8 * 3600000);
    return String(date.getUTCMonth() + 1).padStart(2, "0") + "-" + String(date.getUTCDate()).padStart(2, "0") + " " + formatPlazaClock(value);
  }

  function plazaKey(dayKey, targetId) {
    return String(dayKey || "") + "|" + String(targetId || "");
  }

  function plazaEditing() {
    var root = document.getElementById("plazaRoot");
    var active = document.activeElement;
    return Boolean(root && active && root.contains(active) && /^(INPUT|TEXTAREA)$/.test(active.tagName));
  }

  function renderPlazaNow() {
    if (shopCategory !== "plaza" || shopPanel.hidden || !economySummary) { return; }
    economySummary.hidden = false;
    economySummary.innerHTML = plazaMarkup();
  }

  function plazaMarkup() {
    var connection = game.getLeaderboardConnection ? game.getLeaderboardConnection() : { remote: false, online: true, lastSyncAt: 0 };
    var plaza = game.getPlazaData ? game.getPlazaData() : null;
    var view = game.getPlazaView ? game.getPlazaView() : { sort: "rank" };
    var sort = view.sort || "rank";
    var cfg = plazaConfig();
    var html = '<div id="plazaRoot" class="plaza-root">';
    html += '<div class="plaza-head"><div><strong>每日战报广场</strong><small>' +
      (plaza ? escapeHtml(plaza.dayKey) + " · " + (plaza.dayKey === plaza.today ? "今日" : "历史战报") : "正在同步…") +
      '</small></div><div class="plaza-head-actions"><span class="plaza-sync">' +
      escapeHtml(leaderboardSyncText(connection).replace(/^ · /, "") || "已连接") +
      '</span><button type="button" class="plaza-mini-button" data-plaza-action="refresh">刷新</button></div></div>';

    var days = plaza && Array.isArray(plaza.days) ? plaza.days.slice() : [];
    if (plaza && plaza.dayKey && !days.some(function (day) { return day.dayKey === plaza.dayKey; })) {
      days.unshift({ dayKey: plaza.dayKey, players: plaza.total || 0, settled: false });
    }
    var dayOptions = days.length ? days.map(function (day) {
      var isToday = plaza && day.dayKey === plaza.today;
      var label = (isToday ? "今日 · " : "") + day.dayKey + "（" + day.players + " 人" + (day.settled ? " · 已结算" : "") + "）";
      return '<option value="' + escapeHtml(isToday ? "" : day.dayKey) + '"' +
        (plaza && day.dayKey === plaza.dayKey ? " selected" : "") + '>' + escapeHtml(label) + '</option>';
    }).join("") : '<option value="">等待同步…</option>';
    var sortLabels = { rank: "按名次", likes: "按点赞", new: "最新成绩" };
    html += '<div class="plaza-toolbar"><label class="plaza-day-picker"><span>战报日期</span><select id="plazaDaySelect">' +
      dayOptions + '</select></label><div class="plaza-sorts" role="group" aria-label="战报排序">' +
      (cfg.sortModes || []).map(function (mode) {
        return '<button type="button" class="plaza-sort-button' + (sort === mode ? " is-active" : "") +
          '" data-plaza-sort="' + mode + '">' + (sortLabels[mode] || mode) + '</button>';
      }).join("") + '</div><span class="plaza-total">' +
      (plaza ? "共 " + plaza.total + " 份战报" : "") + '</span></div>';
    if (connection.plazaError) {
      html += '<p class="plaza-warning">广场同步失败：' + escapeHtml(plazaReasonText(connection.plazaError)) +
        '。' + (plaza ? "当前显示上次缓存。" : "") + '</p>';
    }
    html += plazaAnnouncementsMarkup(plaza);
    html += plazaAdminMarkup();
    html += plazaCardsMarkup(plaza, connection);
    html += '</div>';
    return html;
  }

  function plazaAnnouncementsMarkup(plaza) {
    if (!plaza || !Array.isArray(plaza.announcements) || !plaza.announcements.length) { return ""; }
    var items = plaza.announcements.map(function (announcement) {
      var actions = "";
      if (plazaUi.adminVerified) {
        actions = '<span class="plaza-announcement-actions">' +
          '<button type="button" class="plaza-mini-button" data-plaza-admin-action="announcement" data-announcement-id="' +
          announcement.id + '" data-announcement-action="' + (announcement.pinned ? "unpin" : "pin") + '">' +
          (announcement.pinned ? "取消置顶" : "置顶") + '</button>' +
          '<button type="button" class="plaza-mini-button is-danger" data-plaza-admin-action="announcement" data-announcement-id="' +
          announcement.id + '" data-announcement-action="delete">删除</button></span>';
      }
      return '<article class="plaza-announcement' + (announcement.pinned ? " is-pinned" : "") + '">' +
        '<div class="plaza-announcement-meta"><span class="plaza-badge' + (announcement.pinned ? " is-pinned" : "") + '">' +
        (announcement.pinned ? "置顶公告" : "公告") + '</span><span>' + formatPlazaDateTime(announcement.createdAt) +
        '</span>' + actions + '</div><p>' + escapeHtml(announcement.content) + '</p></article>';
    }).join("");
    return '<section class="plaza-announcements" aria-label="管理员公告">' + items + '</section>';
  }

  function plazaAdminMarkup() {
    var cfg = plazaConfig();
    if (!plazaUi.adminVerified) {
      return '<form class="plaza-admin plaza-admin-login" data-plaza-form="admin-login">' +
        '<label for="plazaAdminTokenInput">管理员</label>' +
        '<input id="plazaAdminTokenInput" type="password" maxlength="200" autocomplete="off" placeholder="输入管理员口令（仅本次会话）">' +
        '<button type="submit" class="plaza-mini-button" ' + (plazaUi.adminChecking ? "disabled" : "") + '>' +
        (plazaUi.adminChecking ? "验证中…" : "验证口令") + '</button>' +
        (plazaUi.adminToken ? '<small>已保存本次会话口令，点验证启用管理。</small>' : "") + '</form>';
    }
    return '<div class="plaza-admin plaza-admin-panel"><div class="plaza-admin-bar"><strong>管理员模式</strong>' +
      '<span>公告 · 置顶 · 评论审核</span><button type="button" class="plaza-mini-button" data-plaza-action="admin-logout">退出管理</button></div>' +
      '<form class="plaza-announcement-form" data-plaza-form="announcement">' +
      '<textarea id="plazaAnnouncementInput" maxlength="' + cfg.announcementMaxLength + '" rows="2" placeholder="发布公告（最多 ' +
      cfg.announcementMaxLength + ' 字，新公告默认置顶）"></textarea>' +
      '<button type="submit" class="plaza-primary-button">发布公告</button></form></div>';
  }

  function plazaCardsMarkup(plaza, connection) {
    if (!plaza) {
      return '<div class="leaderboard-empty plaza-loading">' + (connection && connection.plazaError ? "战报广场暂时离线。" : "正在读取每日战报…") + '</div>';
    }
    if (!plaza.entries.length) {
      return '<div class="leaderboard-empty plaza-empty">' +
        (connection && connection.online ? "这一天还没有战报。完成一局无尽模式，留下第一份记录。" : "暂时离线，且没有这一天的缓存。") +
        '</div>';
    }
    var playerId = game.economyData.profile.playerId;
    return '<ol id="plazaCards" class="plaza-cards">' + plaza.entries.map(function (entry) {
      var isMe = entry.id === playerId;
      var key = plazaKey(plaza.dayKey, entry.id);
      var commentState = plazaUi.comments[key];
      var isOpen = Boolean(commentState && commentState.open);
      return '<li class="plaza-card' + (isMe ? " is-me" : "") + '" data-plaza-card="' + escapeHtml(entry.id) + '">' +
        '<div class="plaza-card-head"><span class="plaza-rank">#' + entry.rank + '</span>' +
        '<div class="plaza-card-main"><strong class="plaza-card-name">' + escapeHtml(entry.name) +
        (isMe ? ' <em>我</em>' : "") + '</strong><span class="plaza-card-meta">' +
        (entry.level > 0 ? "第 " + entry.level + " 关" : "关卡未记录") + " · " + formatPlazaClock(entry.updatedAt) +
        '</span></div><strong class="plaza-card-score">' + String(entry.score).padStart(4, "0") + '</strong></div>' +
        '<div class="plaza-card-actions">' +
        '<button type="button" class="plaza-action-button' + (entry.likedByMe ? " is-liked" : "") +
        '" data-plaza-action="like" data-plaza-target="' + escapeHtml(entry.id) + '" aria-pressed="' +
        (entry.likedByMe ? "true" : "false") + '" aria-label="' + (entry.likedByMe ? "取消点赞" : "点赞") + '">' +
        (entry.likedByMe ? "♥" : "♡") + " " + entry.likeCount + '</button>' +
        '<button type="button" class="plaza-action-button" data-plaza-action="toggle-comments" data-plaza-target="' +
        escapeHtml(entry.id) + '" aria-expanded="' + (isOpen ? "true" : "false") + '">评论 ' + entry.commentCount + '</button>' +
        (isMe ? '<span class="plaza-card-flag">我的战报</span>' : "") + '</div>' +
        (isOpen ? plazaCommentsMarkup(key, entry) : "") + '</li>';
    }).join("") + '</ol>';
  }

  function plazaCommentsMarkup(key, entry) {
    var state = plazaUi.comments[key] || { loading: false, loaded: false, items: [], error: null };
    var cfg = plazaConfig();
    var html = '<div class="plaza-comments">';
    if (state.loading) {
      html += '<p class="plaza-comments-state">评论读取中…</p>';
    } else if (state.error) {
      html += '<p class="plaza-comments-state">评论读取失败：' + escapeHtml(plazaReasonText(state.error)) +
        ' <button type="button" class="plaza-link-button" data-plaza-action="reload-comments" data-plaza-target="' +
        escapeHtml(entry.id) + '">重试</button></p>';
    } else if (!state.items.length) {
      html += '<p class="plaza-comments-state">还没有评论，来说一句。</p>';
    } else {
      html += '<div class="plaza-comment-list">' + state.items.map(plazaCommentMarkup).join("") + '</div>';
    }
    html += '<form class="plaza-comment-form" data-plaza-form="comment" data-plaza-target="' + escapeHtml(entry.id) + '">' +
      '<input name="plazaComment" type="text" maxlength="' + cfg.commentMaxLength +
      '" placeholder="简短评论（最多 ' + cfg.commentMaxLength + ' 字）" aria-label="评论 ' + escapeHtml(entry.name) +
      ' 的战报" autocomplete="off"><button type="submit" class="plaza-mini-button">发送</button></form></div>';
    return html;
  }

  function plazaCommentMarkup(comment) {
    var mine = comment.authorId === game.economyData.profile.playerId;
    var actions = "";
    if (plazaUi.adminVerified) {
      actions += comment.hidden ?
        '<button type="button" class="plaza-link-button" data-plaza-admin-action="comment" data-comment-id="' + comment.id + '" data-comment-action="unhide">恢复</button>' :
        '<button type="button" class="plaza-link-button" data-plaza-admin-action="comment" data-comment-id="' + comment.id + '" data-comment-action="hide">屏蔽</button>';
      actions += '<button type="button" class="plaza-link-button is-danger" data-plaza-admin-action="comment" data-comment-id="' +
        comment.id + '" data-comment-action="delete">删除</button>';
    } else if (mine) {
      actions += '<button type="button" class="plaza-link-button" data-plaza-action="delete-comment" data-comment-id="' +
        comment.id + '">删除</button>';
    }
    return '<article class="plaza-comment' + (comment.hidden ? " is-hidden" : "") + '">' +
      '<div class="plaza-comment-meta"><strong>' + escapeHtml(comment.name) + '</strong><span>' +
      formatPlazaClock(comment.createdAt) + '</span></div><p>' + escapeHtml(comment.content) + '</p>' +
      '<div class="plaza-comment-actions">' + (comment.hidden ? '<span class="plaza-badge is-hidden">已屏蔽</span>' : "") +
      actions + '</div></article>';
  }

  function loadPlazaComments(targetId, force) {
    var plaza = game.getPlazaData ? game.getPlazaData() : null;
    if (!plaza) { return; }
    var key = plazaKey(plaza.dayKey, targetId);
    var state = plazaUi.comments[key];
    if (!state) {
      state = { open: true, loading: false, loaded: false, items: [], error: null };
      plazaUi.comments[key] = state;
    }
    if (!force && (state.loading || state.loaded)) { return; }
    state.loading = true;
    state.error = null;
    if (shopCategory === "plaza") { renderPlazaNow(); }
    game.getPlazaComments(plaza.dayKey, targetId, {
      includeHidden: plazaUi.adminVerified, adminToken: plazaUi.adminToken
    }).then(function (result) {
      state.loading = false;
      if (result.ok) {
        state.loaded = true;
        state.items = result.comments || [];
        state.error = null;
      } else {
        state.loaded = false;
        state.error = result.reason || "network";
      }
      if (shopCategory === "plaza") { renderPlazaNow(); }
    });
  }

  function togglePlazaComments(targetId) {
    var plaza = game.getPlazaData ? game.getPlazaData() : null;
    if (!plaza) { return; }
    var key = plazaKey(plaza.dayKey, targetId);
    var state = plazaUi.comments[key];
    if (!state) {
      state = { open: false, loading: false, loaded: false, items: [], error: null };
      plazaUi.comments[key] = state;
    }
    state.open = !state.open;
    if (state.open) { loadPlazaComments(targetId, true); }
    else { renderPlazaNow(); }
  }

  function clearPlazaAdminSession() {
    plazaUi.adminToken = "";
    plazaUi.adminVerified = false;
    plazaUi.adminChecking = false;
    writePlazaAdminToken("");
  }

  function reloadOpenPlazaComments() {
    Object.keys(plazaUi.comments).forEach(function (key) {
      var state = plazaUi.comments[key];
      if (!state || !state.open) { return; }
      var parts = key.split("|");
      if (parts.length !== 2) { return; }
      state.loaded = false;
      loadPlazaComments(parts[1], true);
    });
  }

  function handlePlazaAdminFailure(result) {
    if (result && (result.reason === "unauthorized" || result.status === 401)) {
      clearPlazaAdminSession();
      shopStatus.textContent = "管理员口令无效，已退出管理员模式";
      reloadOpenPlazaComments();
    } else if (result && result.reason === "admin_unconfigured") {
      shopStatus.textContent = "服务端尚未配置管理员口令（ADMIN_TOKEN）";
    } else {
      shopStatus.textContent = "管理员操作失败：" + plazaReasonText(result && result.reason);
    }
  }

  function ensurePlazaAdminVerified() {
    if (!plazaUi.adminToken || plazaUi.adminVerified || plazaUi.adminChecking || !game.verifyPlazaAdmin) { return; }
    plazaUi.adminChecking = true;
    if (shopCategory === "plaza") { renderPlazaNow(); }
    game.verifyPlazaAdmin(plazaUi.adminToken).then(function (result) {
      plazaUi.adminChecking = false;
      if (result.ok) {
        plazaUi.adminVerified = true;
        reloadOpenPlazaComments();
      } else if (result.reason === "unauthorized" || result.status === 401) {
        clearPlazaAdminSession();
      }
      if (shopCategory === "plaza") { renderPlazaNow(); }
    });
  }

  function openPlazaView() {
    if (!game.isLeaderboardRemote || !game.isLeaderboardRemote()) { return; }
    if (shopCategory === "plaza") { renderPlazaNow(); }
    ensurePlazaAdminVerified();
    if (game.refreshPlaza) { game.refreshPlaza({ force: true }); }
  }

  function refreshPlazaView(force) {
    if (!game.refreshPlaza) { return; }
    shopStatus.textContent = "正在刷新战报广场…";
    game.refreshPlaza({ force: Boolean(force) }).then(function (result) {
      if (shopCategory !== "plaza") { return; }
      shopStatus.textContent = result.ok ? "战报广场已刷新" :
        (result.reason === "mock" ? "当前为离线本机模式" : "广场同步失败：" + plazaReasonText(result.reason));
      renderPlazaNow();
    });
  }

  function handlePlazaClick(button) {
    if (button.dataset.plazaSort) {
      game.setPlazaView({ sort: button.dataset.plazaSort }).then(function (result) {
        if (!result.ok) { shopStatus.textContent = "切换排序失败：" + plazaReasonText(result.reason); }
        renderPlazaNow();
      });
      renderPlazaNow();
      return true;
    }
    var action = button.dataset.plazaAction;
    if (action === "refresh") { refreshPlazaView(true); return true; }
    if (action === "admin-logout") {
      clearPlazaAdminSession();
      shopStatus.textContent = "已退出管理员模式";
      reloadOpenPlazaComments();
      renderPlazaNow();
      return true;
    }
    if (action === "like") {
      var plaza = game.getPlazaData ? game.getPlazaData() : null;
      if (!plaza) { return true; }
      game.togglePlazaLike({ dayKey: plaza.dayKey, targetId: button.dataset.plazaTarget }).then(function (result) {
        if (!result.ok && result.reason !== "pending") {
          shopStatus.textContent = "点赞失败：" + plazaReasonText(result.reason);
          renderPlazaNow();
        }
      });
      return true;
    }
    if (action === "toggle-comments") {
      togglePlazaComments(button.dataset.plazaTarget);
      return true;
    }
    if (action === "reload-comments") {
      loadPlazaComments(button.dataset.plazaTarget, true);
      return true;
    }
    if (action === "delete-comment") {
      var card = button.closest("[data-plaza-card]");
      var targetId = card ? card.dataset.plazaCard : "";
      shopStatus.textContent = "正在删除评论…";
      game.deletePlazaComment({ commentId: Number(button.dataset.commentId) }).then(function (result) {
        if (result.ok) {
          shopStatus.textContent = "评论已删除";
          loadPlazaComments(targetId, true);
          game.refreshPlaza({ force: true });
        } else {
          shopStatus.textContent = "删除失败：" + plazaReasonText(result.reason);
        }
        renderPlazaNow();
      });
      return true;
    }
    var adminAction = button.dataset.plazaAdminAction;
    if (adminAction === "comment") {
      var adminCard = button.closest("[data-plaza-card]");
      var adminTargetId = adminCard ? adminCard.dataset.plazaCard : "";
      var commentAction = button.dataset.commentAction;
      game.adminModeratePlazaComment(plazaUi.adminToken, {
        action: commentAction, commentId: Number(button.dataset.commentId)
      }).then(function (result) {
        if (result.ok) {
          shopStatus.textContent = commentAction === "hide" ? "评论已屏蔽" :
            (commentAction === "unhide" ? "评论已恢复" : "评论已删除");
          loadPlazaComments(adminTargetId, true);
          game.refreshPlaza({ force: true });
        } else {
          handlePlazaAdminFailure(result);
        }
        renderPlazaNow();
      });
      return true;
    }
    if (adminAction === "announcement") {
      var announcementAction = button.dataset.announcementAction;
      game.adminManagePlazaAnnouncement(plazaUi.adminToken, {
        action: announcementAction, id: Number(button.dataset.announcementId)
      }).then(function (result) {
        if (result.ok) {
          shopStatus.textContent = announcementAction === "pin" ? "公告已置顶" :
            (announcementAction === "unpin" ? "公告已取消置顶" : "公告已删除");
          game.refreshPlaza({ force: true });
        } else {
          handlePlazaAdminFailure(result);
        }
        renderPlazaNow();
      });
      return true;
    }
    return false;
  }

  function submitPlazaForm(form) {
    var formType = form.dataset.plazaForm;
    if (formType === "comment") {
      var targetId = form.dataset.plazaTarget;
      var input = form.querySelector('input[name="plazaComment"]');
      var content = input ? input.value : "";
      var submitButton = form.querySelector('button[type="submit"]');
      if (submitButton) { submitButton.disabled = true; }
      var plaza = game.getPlazaData ? game.getPlazaData() : null;
      if (!plaza) { return; }
      shopStatus.textContent = "正在发布评论…";
      game.postPlazaComment({ dayKey: plaza.dayKey, targetId: targetId, content: content }).then(function (result) {
        if (result.ok) {
          shopStatus.textContent = "评论已发布";
          loadPlazaComments(targetId, true);
          game.refreshPlaza({ force: true });
        } else {
          shopStatus.textContent = "评论失败：" + plazaReasonText(result.reason);
          if (input) { input.value = content; }
          if (submitButton) { submitButton.disabled = false; }
        }
      });
      return;
    }
    if (formType === "announcement") {
      var textarea = form.querySelector("#plazaAnnouncementInput");
      var announcementText = textarea ? textarea.value : "";
      var publishButton = form.querySelector('button[type="submit"]');
      if (publishButton) { publishButton.disabled = true; }
      shopStatus.textContent = "正在发布公告…";
      game.adminManagePlazaAnnouncement(plazaUi.adminToken, {
        action: "create", content: announcementText, pinned: true
      }).then(function (result) {
        if (result.ok) {
          shopStatus.textContent = "公告已发布并置顶";
          game.refreshPlaza({ force: true });
          renderPlazaNow();
        } else {
          handlePlazaAdminFailure(result);
          if (!plazaUi.adminVerified) { renderPlazaNow(); }
          else if (publishButton) { publishButton.disabled = false; }
        }
      });
      return;
    }
    if (formType === "admin-login") {
      var tokenInput = document.getElementById("plazaAdminTokenInput");
      var token = tokenInput ? tokenInput.value.trim() : "";
      if (!token) { shopStatus.textContent = "请输入管理员口令"; return; }
      plazaUi.adminChecking = true;
      renderPlazaNow();
      game.verifyPlazaAdmin(token).then(function (result) {
        plazaUi.adminChecking = false;
        if (result.ok) {
          plazaUi.adminToken = token;
          writePlazaAdminToken(token);
          plazaUi.adminVerified = true;
          shopStatus.textContent = "管理员模式已开启";
          reloadOpenPlazaComments();
          game.refreshPlaza({ force: true });
        } else if (result.reason === "admin_unconfigured") {
          shopStatus.textContent = "服务端尚未配置管理员口令（ADMIN_TOKEN）";
        } else {
          shopStatus.textContent = "管理员口令无效";
        }
        renderPlazaNow();
      });
    }
  }

  function refreshLeaderboardUi() {
    if (!economySummary || economySummary.hidden || !game.getLeaderboardConnection) { return; }
    if (shopCategory === "plaza") {
      if (!plazaEditing()) { renderPlazaNow(); }
      return;
    }
    if (shopCategory !== "leaderboard") { return; }
    var summary = game.getEconomySummary();
    var connection = game.getLeaderboardConnection();
    var titleEl = document.getElementById("leaderboardTitle");
    var rankEl = document.getElementById("leaderboardRankSummary");
    var claimButton = economySummary.querySelector('[data-economy-action="claim-leaderboard"]');
    var boardEl = document.getElementById("leaderboardBoard");
    if (titleEl) { titleEl.textContent = connection.remote ? "全服排行榜" : "本机排行榜"; }
    if (rankEl) {
      var rankText = summary.leaderboard.rank ? (connection.remote ? "全服第 " : "无尽第 ") + summary.leaderboard.rank + " 名" : "暂无排名";
      rankEl.textContent = rankText + " · 待领每日奖励 " + summary.leaderboardPendingParts + " 零件" +
        (connection.remote ? leaderboardSyncText(connection) : "");
    }
    if (claimButton) { claimButton.disabled = summary.leaderboardPendingParts <= 0; }
    if (boardEl) { boardEl.innerHTML = leaderboardBoardMarkup(); }
  }

  function showEconomyClaimResult(claimed) {
    if (claimed && claimed.ok) {
      // 补领很久以前的榜时，次日效果可能已经过期；别只说「商店暂时全解锁」让玩家误会。
      var expiredNote = "";
      if (claimed.effect && claimed.day && window.TankGame && TankGame.ReworkEconomy) {
        var effectDay = TankGame.ReworkEconomy.nextDateKey(claimed.day);
        var todayKey = TankGame.ReworkEconomy.beijingDateKey(Date.now());
        if (effectDay < todayKey) { expiredNote = "（该效果已过期）"; }
      }
      shopStatus.textContent = "已领取 " + claimed.parts + " 零件" + (claimed.label ? " · " + claimed.label + expiredNote : "");
    } else if (claimed && claimed.reason === "network") {
      shopStatus.textContent = "全服榜暂时离线，奖励尚未领取";
    } else if (claimed && claimed.reason === "pending") {
      shopStatus.textContent = "奖励正在领取中";
    } else {
      shopStatus.textContent = "暂无可领取奖励";
    }
  }

  function runEconomyAction(action) {
    if (action === "open-plaza") {
      shopCategory = "plaza";
      shopStatus.textContent = "每日战报广场";
      renderShop();
      openPlazaView();
      return;
    }
    if (action === "save-nickname") {
      var nicknameInput = document.getElementById("leaderboardNicknameInput");
      var saved = game.saveLeaderboardNickname(nicknameInput ? nicknameInput.value : "");
      if (saved && typeof saved.then === "function") {
        shopStatus.textContent = "正在保存昵称…";
        saved.then(function (result) {
          shopStatus.textContent = result.ok ? "昵称已保存：" + result.nickname :
            (result.localSaved ? "昵称已本地保存，联网后生效" : "昵称不能为空");
          refreshLeaderboardUi();
        });
      } else {
        shopStatus.textContent = saved.ok ? "昵称已保存：" + saved.nickname : "昵称不能为空";
        refreshLeaderboardUi();
      }
      return;
    }
    var claimed = action === "claim-idle" ? game.claimIdleReward() :
      (action === "claim-daily" ? game.claimDailyBattleParts() :
        (action === "claim-lifetime" ? game.claimLifetimeBattleParts() : game.claimLeaderboardReward()));
    if (claimed && typeof claimed.then === "function") {
      shopStatus.textContent = "正在领取奖励…";
      claimed.then(function (result) {
        showEconomyClaimResult(result);
        renderShop();
        syncInterface();
      });
    } else {
      showEconomyClaimResult(claimed);
      renderShop();
      syncInterface();
    }
  }

  function getVolumeColor(volume) {
    var ratio;
    var red;
    var green;
    if (volume <= 50) {
      ratio = volume / 50;
      red = 255;
      green = Math.round(255 * ratio);
    } else {
      ratio = (volume - 50) / 50;
      red = Math.round(255 * (1 - ratio));
      green = 255;
    }
    return "rgb(" + red + ", " + green + ", 0)";
  }

  function updateMusicVolumeInterface(volume) {
    var color = getVolumeColor(volume);
    musicVolumeSlider.value = String(volume);
    musicVolumeValue.value = String(volume);
    musicVolumeValue.textContent = String(volume);
    musicVolumeSlider.style.accentColor = color;
    musicButton.textContent = volume === 0 ? "×" : "♫";
    musicButton.style.color = color;
    musicButton.style.borderColor = color;
    musicButton.title = "音乐音量 " + volume + "%";
    musicButton.setAttribute("aria-label", "调节音乐音量，当前 " + volume + "%");
  }

  function setMusicVolumePanel(open) {
    musicVolumePanel.hidden = !open;
    musicButton.setAttribute("aria-expanded", String(open));
    if (open) { musicVolumeSlider.focus(); }
  }

  function renderOnlineLeaderboard() {
    var result = game.onlineResult;
    var containers = [onlineLeaderboard, onlineLeaderboardDefeat].filter(Boolean);
    if (!containers.length) { return; }
    if (game.selectedMode !== "online" || !result || !result.standings) {
      containers.forEach(function (container) { container.hidden = true; container.innerHTML = ""; });
      return;
    }
    var html = "<h3>野战结算 · 存活排行</h3><table><thead><tr><th>排名</th><th>玩家</th><th>存活时长</th><th>击杀</th></tr></thead><tbody>" +
      result.standings.map(function (entry, index) {
        return "<tr><td>" + (index + 1) + "</td><td>" + String(entry.name || "玩家").replace(/[&<>\"']/g, "") + "</td><td>" + formatTime(entry.survivalTime) + "</td><td>" + Number(entry.kills || 0) + "</td></tr>";
      }).join("") + "</tbody></table>";
    containers.forEach(function (container) { container.hidden = false; container.innerHTML = html; });
  }

  function updateFullscreenButtonLabel() {
    var landscape = window.matchMedia && window.matchMedia("(orientation: landscape)").matches;
    var shell = document.querySelector(".game-shell");
    landscape = landscape || shell.classList.contains("is-landscape-fallback");
    var label = mobileDevice ? (landscape ? "退出横屏锁定" : "切换横屏") :
      (document.fullscreenElement ? "退出全屏" : "全屏");
    fullscreenButton.textContent = mobileDevice ? (landscape ? "↕" : "⛶") :
      (document.fullscreenElement ? "×" : "⛶");
    fullscreenButton.title = label;
    fullscreenButton.setAttribute("aria-label", label);
  }

  function syncViewButton() {
    if (!viewButton || !TankGame.View) { return; }
    var view = TankGame.View;
    var pitched = view.isPitched();
    var preset = view.presetLabel();
    viewButton.textContent = pitched ? "◈" : "◇";
    var label = pitched
      ? ("视角：" + preset + "（" + Math.round(view.pitchDeg) + "°），点击切回 2D")
      : "视角：2D 平铺，点击开启 2.5D";
    viewButton.title = label;
    viewButton.setAttribute("aria-label", label);
    viewButton.setAttribute("aria-pressed", pitched ? "true" : "false");
    if (viewMenuButton) {
      viewMenuButton.title = "选择视角，当前 " + preset;
      viewMenuButton.setAttribute("aria-label", "选择视角，当前 " + preset);
    }
    viewMenuOptions.forEach(function (option) {
      var active = Math.abs(Number(option.dataset.pitch) - view.pitchDeg) < 0.6;
      option.classList.toggle("is-active", active);
      option.setAttribute("aria-checked", active ? "true" : "false");
    });
    var stage = document.getElementById("gameStage");
    if (stage) { stage.classList.toggle("is-25d", pitched); }
    // 预渲染 3/4 图集：引擎就绪 / 切视角时就开始下载当前档位（懒加载仍在，图集未就绪时走旧渲染）。
    if (TankGame.TankPrerender && TankGame.TankPrerender.preload) { TankGame.TankPrerender.preload(); }
  }

  function toggleView() {
    if (!TankGame.View) { return; }
    TankGame.View.toggle();
    if (game.updateCamera) { game.updateCamera(0, true); }
    syncViewButton();
  }

  function setViewPitch(degrees) {
    if (!TankGame.View) { return; }
    TankGame.View.setPitch(degrees);
    if (game.updateCamera) { game.updateCamera(0, true); }
    syncViewButton();
  }

  function toggleMobileLandscape() {
    var target = document.getElementById("gameStage");
    var shell = document.querySelector(".game-shell");
    var orientation = window.screen && window.screen.orientation;
    var isLandscape = function () {
      return Boolean(window.matchMedia && window.matchMedia("(orientation: landscape)").matches);
    };
    var landscape = isLandscape();
    var lockLandscape = function () {
      var lock;
      if (!orientation || !orientation.lock) { return Promise.reject(new Error("orientation lock unavailable")); }
      lock = function (value) { return orientation.lock(value); };
      return lock("landscape-primary").catch(function () { return lock("landscape"); });
    };
    var exitFullscreen = function () {
      if (!document.fullscreenElement || !document.exitFullscreen) { return Promise.resolve(); }
      try {
        return Promise.resolve(document.exitFullscreen()).catch(function () {});
      } catch (error) {
        return Promise.resolve();
      }
    };
    var confirmLandscape = function () {
      if (isLandscape()) { return Promise.resolve(); }
      return new Promise(function (resolve) {
        var timer;
        var finish = function () {
          window.removeEventListener("orientationchange", check);
          window.removeEventListener("resize", check);
          window.clearTimeout(timer);
          resolve();
        };
        var check = function () {
          if (isLandscape()) { finish(); }
        };
        window.addEventListener("orientationchange", check);
        window.addEventListener("resize", check);
        timer = window.setTimeout(finish, 1200);
      }).then(function () {
        if (!isLandscape()) { return Promise.reject(new Error("landscape lock did not rotate viewport")); }
      });
    };
    var usePortraitFallback = function () {
      return exitFullscreen().then(function () {
        shell.classList.add("is-landscape-fallback");
        updateFullscreenButtonLabel();
      });
    };
    if (landscape || shell.classList.contains("is-landscape-fallback")) {
      if (orientation && orientation.unlock) { orientation.unlock(); }
      return exitFullscreen().then(function () {
        shell.classList.remove("is-landscape-fallback");
        updateFullscreenButtonLabel();
      });
    }
    var requestTarget = target.requestFullscreen ? target : document.documentElement;
    var fullscreenPromise = document.fullscreenElement ? Promise.resolve() :
      (requestTarget && requestTarget.requestFullscreen ? requestTarget.requestFullscreen() : Promise.reject(new Error("fullscreen unavailable")));
    var afterFullscreen = fullscreenPromise.then(function () {
      return lockLandscape().then(confirmLandscape);
    });
    afterFullscreen.then(function () {
      shell.classList.remove("is-landscape-fallback");
      updateFullscreenButtonLabel();
    }, usePortraitFallback);
  }

  function setHelpPanel(open) {
    if (open) {
      TankGame.Audio.initialize();
      setHelpPage(0, false);
    }
    helpPanel.hidden = !open;
    helpButton.setAttribute("aria-expanded", String(open));
    if (open) { helpCloseButton.focus(); } else { helpButton.focus(); }
  }

  function setHelpPage(nextIndex, playSound) {
    var previousIndex = helpPageIndex;
    helpPageIndex = Math.max(0, Math.min(helpPages.length - 1, nextIndex));
    if (playSound && helpPageIndex !== previousIndex) {
      if (TankGame.Audio.playPageTurn) { TankGame.Audio.playPageTurn(); } else { TankGame.Audio.play("pageTurn"); }
    }
    helpPages.forEach(function (page, index) {
      page.classList.toggle("is-active", index === helpPageIndex);
      page.hidden = index !== helpPageIndex;
    });
    helpPreviousButton.disabled = helpPageIndex === 0;
    helpNextButton.disabled = helpPageIndex === helpPages.length - 1;
    helpPageIndicator.textContent = "第 " + (helpPageIndex + 1) + " / " + helpPages.length + " 页";
    var content = helpPanel.querySelector(".help-content");
    if (content) { content.scrollTop = 0; }
  }

  function togglePause() {
    if (game.selectedMode === "online") { return; }
    if (game.state === Config.states.PLAYING) {
      game.pause();
    } else if (game.state === Config.states.PAUSED) {
      game.resume();
    }
    syncInterface();
  }

  function shopMenuButton() {
    if (shopCategory === "refit") { return refitEntryButton; }
    if (shopCategory === "leaderboard" || shopCategory === "plaza") { return leaderboardEntryButton; }
    return shopButton;
  }

  function openShopView(view) {
    if (game.state !== Config.states.MENU) { return; }
    shopCategory = view;
    game.openShop();
    shopStatus.textContent = shopTabStatus(shopCategory);
    syncInterface();
    if (shopCategory === "plaza") { openPlazaView(); }
    shopCloseButton.focus();
  }

  function closeShopView() {
    var returnButton = shopMenuButton();
    game.closeShop();
    syncInterface();
    returnButton.focus();
  }

  shopButton.addEventListener("click", function () { openShopView("shop"); });
  refitEntryButton.addEventListener("click", function () { openShopView("refit"); });
  leaderboardEntryButton.addEventListener("click", function () { openShopView("leaderboard"); });
  shopCloseButton.addEventListener("click", closeShopView);
  if (shopBackButton) {
    shopBackButton.addEventListener("click", function () {
      shopCategory = "leaderboard";
      shopStatus.textContent = shopTabStatus(shopCategory);
      renderShop();
      syncInterface();
      shopCloseButton.focus();
    });
  }
  if (shopSubTabs) {
    shopSubTabs.addEventListener("click", function (event) {
      var tab = event.target.closest("[data-shop-subcategory]");
      if (!tab) { return; }
      shopSubCategory = tab.dataset.shopSubcategory;
      shopStatus.textContent = shopTabStatus("shop");
      renderShop();
    });
  }
  if (economySummary) {
    economySummary.addEventListener("click", function (event) {
      var button = event.target.closest("[data-economy-action]");
      if (button) { runEconomyAction(button.dataset.economyAction); return; }
      var plazaButton = event.target.closest("[data-plaza-action], [data-plaza-sort], [data-plaza-admin-action]");
      if (plazaButton) { handlePlazaClick(plazaButton); }
    });
    economySummary.addEventListener("submit", function (event) {
      var form = event.target.closest("form[data-plaza-form]");
      if (!form) { return; }
      event.preventDefault();
      submitPlazaForm(form);
    });
    economySummary.addEventListener("change", function (event) {
      if (!event.target || event.target.id !== "plazaDaySelect") { return; }
      var selectedDay = event.target.value;
      shopStatus.textContent = "正在读取战报…";
      game.setPlazaView({ dayKey: selectedDay }).then(function (result) {
        if (result.ok) {
          shopStatus.textContent = selectedDay ? "已切换到 " + selectedDay : "已切换到今日战报";
        } else {
          shopStatus.textContent = "读取战报失败：" + plazaReasonText(result.reason);
        }
        renderPlazaNow();
      });
    });
  }
  shopItems.addEventListener("click", function (event) {
    var economyButton = event.target.closest("[data-economy-action]");
    var evoButton = event.target.closest("[data-evo-node]");
    var ordnanceButton = event.target.closest("[data-ordnance-id]");
    var refitButton = event.target.closest("[data-refit-id]");
    var refitItem;
    var refitResult;
    if (economyButton) {
      runEconomyAction(economyButton.dataset.economyAction);
      return;
    }
    if (ordnanceButton) {
      var ordnanceResult = game.purchaseOrdnance(ordnanceButton.dataset.ordnanceId);
      var ordnanceNode = TankGame.ReworkConfig.ordnance.nodes.find(function (node) { return node.id === ordnanceButton.dataset.ordnanceId; });
      if (ordnanceResult.ok) {
        shopStatus.textContent = (ordnanceResult.cost > 0 ? "已解锁并切换为 " : "已切换为 ") + (ordnanceNode ? ordnanceNode.label : ordnanceResult.mode);
      } else if (ordnanceResult.reason === "parts") {
        shopStatus.textContent = "零件不足，还需要 " + ordnanceResult.shortfall + " 零件";
      } else {
        shopStatus.textContent = "无法切换该军械";
      }
      renderShop();
      syncInterface();
      return;
    }
    if (evoButton) {
      var evoNode = game.getEvolutionNode(evoButton.dataset.evoNode);
      var evoResult = game.purchaseEvolutionNode(evoButton.dataset.evoNode);
      if (evoResult.ok && evoNode) {
        var evoBranch = TankGame.ReworkEvolution.getBranch(evoResult.branch);
        shopStatus.textContent = "已点亮 " + evoNode.name + " · " + evoBranch.statLabel + " +" + evoBranch.perNode + evoBranch.unit;
      } else if (evoResult.reason === "parts") {
        shopStatus.textContent = "零件不足，还需要 " + evoResult.shortfall + " 零件";
      } else if (evoResult.reason === "locked-tier") {
        shopStatus.textContent = "上一阶段尚未点亮 2 个节点，阶段未开启";
      } else if (evoResult.reason === "locked-prereq") {
        shopStatus.textContent = "需要先点亮同线的上一阶节点";
      } else if (evoResult.reason === "owned") {
        shopStatus.textContent = "该节点已点亮";
      } else {
        shopStatus.textContent = "无法点亮该节点";
      }
      renderShop();
      syncInterface();
      return;
    }
    if (refitButton) {
      refitItem = game.getRefitItem(refitButton.dataset.refitId);
      refitResult = game.purchaseRefitItem(refitButton.dataset.refitId);
      if (refitResult.ok) {
        shopStatus.textContent = (refitResult.level === 1 && refitItem && refitItem.kind === "fieldSkill" ? "已永久解锁 " : "已升级 ") + (refitItem ? refitItem.label : "改装") + " · Lv." + refitResult.level;
      } else if (refitResult.reason === "parts") {
        shopStatus.textContent = "零件不足，还需要 " + (refitResult.cost - game.parts) + " 零件";
      } else {
        shopStatus.textContent = refitResult.reason === "max" ? "已达到上限" : "无法改装";
      }
      renderShop();
      syncInterface();
      return;
    }
    var cardButton = event.target.closest("[data-shop-card-id]");
    if (cardButton) {
      var cardCategory = shopItemCategory();
      var cardItem = game.getShopItem(cardCategory, cardButton.dataset.shopCardId);
      var cardResult = game.purchaseShopItem(cardCategory, cardButton.dataset.shopCardId, { useCard: true });
      shopStatus.textContent = cardResult.ok ? "已用购买卡免费获得 " + (cardItem ? cardItem.label : "商品") :
        (cardResult.reason === "no-card" ? "今日没有可用的购买卡" : "无法用卡购买该商品");
      renderShop();
      syncInterface();
      return;
    }
    var button = event.target.closest("[data-shop-id]");
    var item;
    var result;
    var bulk;
    if (!button) { return; }
    var itemCategory = shopItemCategory();
    item = game.getShopItem(itemCategory, button.dataset.shopId);
    if (itemCategory === "skins" && game.shopData.skins[button.dataset.shopId]) {
      game.equipSkin(button.dataset.shopId, game.shopData.equippedCharacter);
      shopStatus.textContent = "已装备 " + item.label;
    } else {
      result = event.shiftKey ? game.purchaseShopItemMax(itemCategory, button.dataset.shopId) : game.purchaseShopItem(itemCategory, button.dataset.shopId);
      if (event.shiftKey && result.purchased) {
        shopStatus.textContent = "已购买 " + item.label + " ×" + result.purchased + "，共消耗 " + result.cost + " 零件";
        bulk = true;
      }
      if (!bulk) {
        shopStatus.textContent = result.ok ? "已获得 " + item.label + (result.free ? "（今日全解锁免费）" : "") : (result.reason === "parts" ? "零件不足，还需要 " + ((result.nextCost !== undefined ? result.nextCost : result.cost) - game.parts) + " 零件" : (result.reason === "mode" ? "当前模式不可使用该商品" : "该商品已达到上限"));
      }
    }
    renderShop();
    syncInterface();
  });
  shopItems.addEventListener("change", function (event) {
    if (!event.target || event.target.id !== "skinCharacterSelect") { return; }
    game.equipCharacter(event.target.value);
    shopStatus.textContent = "已切换坦克角色：" + (game.getCharacter(event.target.value) || {}).label;
    renderShop();
    syncInterface();
  });

  startButton.addEventListener("click", function () {
    if (TankGame.Audio.startMusicFromGesture) { TankGame.Audio.startMusicFromGesture(); }
    else { TankGame.Audio.initialize(); }
    singleView = false;
    game.start();
    syncInterface();
    canvas.focus();
  });


  fieldSkillRollButton.addEventListener("click", function () {
    if (game.state !== Config.states.FIELD_ROLL || fieldSkillRollButton.disabled) { return; }
    var skills = game.getFieldSkillRollOptions();
    var selectedIndex = Math.floor(Math.random() * skills.length);
    var turns = 5 + Math.floor(Math.random() * 3);
    var segmentAngle = 360 / skills.length;
    var targetRotation = turns * 360 - selectedIndex * segmentAngle;
    fieldSkillRollButton.disabled = true;
    fieldSkillRollButton.textContent = "抽取中";
    fieldSkillRollStatus.textContent = "轮盘转动中";
    fieldSkillWheelDisc.classList.add("is-spinning");
    fieldSkillWheelDisc.style.transform = "rotate(" + targetRotation + "deg)";
    window.setTimeout(function () {
      if (game.state !== Config.states.FIELD_ROLL) {
        fieldSkillRollButton.disabled = false;
        fieldSkillRollButton.textContent = "开始";
        fieldSkillWheelDisc.classList.remove("is-spinning");
        fieldSkillWheelDisc.style.transform = "rotate(0deg)";
        fieldSkillRollStatus.textContent = "每十关重新抽取一次";
        return;
      }
      var selected = skills[selectedIndex];
      fieldSkillRollStatus.textContent = "获得 " + selected.label + " · Lv." + Math.max(1, Math.ceil(game.fieldSkillRollLevel / 10));
      fieldSkillWheelDisc.classList.remove("is-spinning");
      window.setTimeout(function () {
        game.completeFieldSkillRoll(selected.id);
        fieldSkillRollButton.disabled = false;
        fieldSkillRollButton.textContent = "开始";
        fieldSkillWheelDisc.style.transform = "rotate(0deg)";
        fieldSkillRollStatus.textContent = "每十关重新抽取一次";
        syncInterface();
        canvas.focus();
      }, 850);
    }, 3200);
  });
  rewardOptions.addEventListener("click", function (event) {
    var button = event.target.closest("[data-reward-index]");
    if (!button) { return; }
    game.chooseEndlessReward(Number(button.dataset.rewardIndex));
    syncInterface();
    canvas.focus();
  });
  if (blastExtractButton) {
    blastExtractButton.addEventListener("click", function () {
      if (!game.canExtractBlastContract || !game.canExtractBlastContract()) { return; }
      game.extractBlastContract();
      syncInterface();
      canvas.focus();
    });
  }

  nextLevelButton.addEventListener("click", function () {
    if (game.selectedMode === "brave") { game.startNextBraveLevel(); } else { game.startNextChallengeLevel(); }
    syncInterface();
    canvas.focus();
  });

  muteButton.addEventListener("click", function () {
    var muted = TankGame.Audio.toggleMuted();
    muteButton.textContent = muted ? "×" : "♪";
    muteButton.title = muted ? "开启音效" : "关闭音效";
    muteButton.setAttribute("aria-label", muteButton.title);
    muteButton.setAttribute("aria-pressed", String(!muted));
  });

  musicButton.addEventListener("click", function (event) {
    event.stopPropagation();
    if (TankGame.Audio.startMusicFromGesture) { TankGame.Audio.startMusicFromGesture(); }
    else { TankGame.Audio.initialize(); }
    setMusicVolumePanel(musicVolumePanel.hidden);
  });

  musicVolumePanel.addEventListener("click", function (event) {
    event.stopPropagation();
  });

  musicVolumeSlider.addEventListener("input", function () {
    TankGame.Audio.initialize();
    updateMusicVolumeInterface(TankGame.Audio.setMusicVolume(musicVolumeSlider.value));
  });

  document.addEventListener("click", function () {
    setMusicVolumePanel(false);
  });

  fullscreenButton.addEventListener("click", function () {
    if (mobileDevice) {
      toggleMobileLandscape();
      return;
    }
    var target = document.getElementById("gameStage");
    if (!document.fullscreenElement) {
      if (target.requestFullscreen) {
        var fullscreenPromise = target.requestFullscreen();
        if (fullscreenPromise && fullscreenPromise.catch) { fullscreenPromise.catch(function () {}); }
      }
    } else if (document.exitFullscreen) {
      document.exitFullscreen();
    }
  });

  if (viewButton) {
    viewButton.addEventListener("click", function () {
      toggleView();
      canvas.focus();
    });
  }

  if (viewMenuButton && viewMenu) {
    viewMenuButton.addEventListener("click", function (event) {
      event.stopPropagation();
      var open = viewMenu.hidden;
      viewMenu.hidden = !open;
      viewMenuButton.setAttribute("aria-expanded", open ? "true" : "false");
    });
    viewMenuOptions.forEach(function (option) {
      option.addEventListener("click", function (event) {
        event.stopPropagation();
        setViewPitch(Number(option.dataset.pitch));
        viewMenu.hidden = true;
        viewMenuButton.setAttribute("aria-expanded", "false");
        canvas.focus();
      });
    });
    document.addEventListener("click", function () {
      if (!viewMenu.hidden) {
        viewMenu.hidden = true;
        viewMenuButton.setAttribute("aria-expanded", "false");
      }
    });
  }

  document.addEventListener("fullscreenchange", function () {
    updateFullscreenButtonLabel();
  });

  window.addEventListener("orientationchange", updateFullscreenButtonLabel);
  updateFullscreenButtonLabel();

  modeOptions.forEach(function (option) {
    option.addEventListener("click", function () {
      game.setMode(option.dataset.mode);
      modeOptions.forEach(function (candidate) {
        var selected = candidate === option;
        candidate.classList.toggle("is-selected", selected);
        candidate.setAttribute("aria-checked", String(selected));
      });
      syncInterface();
    });
  });

  function showOnlineView(view) {
    onlineView = view;
    if (view) { singleView = false; }
    syncInterface();
  }
  var peerLoadPromise = null;
  var PEER_SOURCES = [
    "js/vendor/peerjs.min.js?v=20261031-merge-scan",
    "https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js"
  ];
  function loadPeerScript(src) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.fetchPriority = "low";
      script.dataset.peerjs = "true";
      script.addEventListener("load", function () {
        if (window.Peer) { resolve(); } else { reject(new Error("PeerJS missing in " + src)); }
      }, { once: true });
      script.addEventListener("error", function () { reject(new Error("cannot load " + src)); }, { once: true });
      document.head.appendChild(script);
    });
  }
  function loadPeerJS() {
    if (window.Peer) { return Promise.resolve(); }
    if (peerLoadPromise) { return peerLoadPromise; }
    peerLoadPromise = loadPeerScript(PEER_SOURCES[0]).catch(function () {
      return loadPeerScript(PEER_SOURCES[1]);
    });
    return peerLoadPromise;
  }
  function normalizeName(value) { return String(value || "").trim(); }
  function validName() { return /^[\u4e00-\u9fa5A-Za-z0-9_\-·]{1,8}$/.test(normalizeName(playerNameInput.value)); }
  function quickRoomLabel(room) {
    var slot = Number(String(room.code || "").split("-").pop());
    return Number.isFinite(slot) ? "快速房 #" + (slot + 1) : "快速房";
  }
  function updateRoomLobby(room) {
    if (!room) {
      roomLobby.hidden = true;
      if (cancelMatchButton) { cancelMatchButton.hidden = true; }
      return;
    }
    if (room.matching) {
      roomLobby.hidden = true;
      if (cancelMatchButton) { cancelMatchButton.hidden = false; }
      roomStatus.textContent = "正在寻找在线对手……";
      return;
    }
    if (room.closed) {
      roomLobby.hidden = true;
      if (cancelMatchButton) { cancelMatchButton.hidden = true; }
      roomStatus.textContent = room.error || "房间已关闭";
      return;
    }
    if (cancelMatchButton) { cancelMatchButton.hidden = true; }
    roomLobby.hidden = false;
    roomCodeValue.textContent = room.quick ? quickRoomLabel(room) : room.code;
    roomMembersValue.textContent = room.names.length + " / " + (Number(room.maxPlayers) || 10);
    roomMembersList.textContent = room.names.map(function (name) {
      return name + ((room.readyNames || []).indexOf(name) !== -1 ? " · 已确认" : "");
    }).join("  ·  ");
    startRoomButton.hidden = !room.host;
    if (room.error) {
      roomStatus.textContent = room.error;
    } else if (room.started) {
      roomStatus.textContent = "战场已开启，正在进入……";
    } else if (!room.connected) {
      roomStatus.textContent = "正在连接联机服务……";
    } else if (room.phase === "lobby" && room.result) {
      roomStatus.textContent = room.host ? "选择继续游戏的玩家将加入下一局" : "等待房主开启下一局";
    } else if (room.quick) {
      roomStatus.textContent = (room.host ? "已开设快速房，等待陌生人加入" : "匹配成功，等待房主开启") + (room.note || "");
    } else {
      roomStatus.textContent = room.host ? "等待队友加入后开启战场" : "已加入房间，等待房主开启";
    }
    startRoomButton.textContent = room.host && room.phase === "lobby" && room.result ? "房主开启下一局" : "房主开启战场";
  }
  onlineButton.addEventListener("click", function () { showOnlineView("modes"); });
  singlePlayerButton.addEventListener("click", function () {
    singleView = true;
    onlineView = null;
    syncInterface();
    singleBackButton.focus();
  });
  singleBackButton.addEventListener("click", function () {
    singleView = false;
    syncInterface();
    singlePlayerButton.focus();
  });
  onlineBackButton.addEventListener("click", function () { showOnlineView(null); });
  fieldModeButton.addEventListener("click", function () { showOnlineView("room"); });
  roomBackButton.addEventListener("click", function () {
    if (TankGame.Multiplayer.isMatching && TankGame.Multiplayer.isMatching()) { TankGame.Multiplayer.cancelQuickMatch(); }
    showOnlineView("modes");
  });
  roomForm.addEventListener("submit", function (event) { event.preventDefault(); });
  if (quickMatchButton) {
    quickMatchButton.addEventListener("click", function () {
      var name = normalizeName(playerNameInput.value);
      if (!validName()) { roomStatus.textContent = "昵称需为 1-8 个中英文、数字或下划线字符"; playerNameInput.focus(); return; }
      roomStatus.textContent = "正在连接联机服务……";
      if (cancelMatchButton) { cancelMatchButton.hidden = false; }
      loadPeerJS().catch(function () {}).then(function () { updateRoomLobby(TankGame.Multiplayer.quickMatch(name)); });
    });
  }
  if (cancelMatchButton) {
    cancelMatchButton.addEventListener("click", function () {
      if (TankGame.Multiplayer.cancelQuickMatch) { TankGame.Multiplayer.cancelQuickMatch(); }
      cancelMatchButton.hidden = true;
      roomLobby.hidden = true;
      roomStatus.textContent = "已取消匹配";
    });
  }
  hostRoomButton.addEventListener("click", function () {
    var name = normalizeName(playerNameInput.value);
    if (!validName()) { roomStatus.textContent = "昵称需为 1-8 个中英文、数字或下划线字符"; playerNameInput.focus(); return; }
    roomStatus.textContent = "正在连接联机服务……";
    loadPeerJS().catch(function () {}).then(function () { updateRoomLobby(TankGame.Multiplayer.host(name)); });
  });
  joinRoomButton.addEventListener("click", function () {
    var name = normalizeName(playerNameInput.value);
    var code = roomCodeInput.value.trim();
    if (!validName()) { roomStatus.textContent = "昵称需为 1-8 个中英文、数字或下划线字符"; playerNameInput.focus(); return; }
    if (!/^\d{6}$/.test(code)) { roomStatus.textContent = "请输入 6 位房间号"; roomCodeInput.focus(); return; }
    roomStatus.textContent = "正在连接联机服务……";
    loadPeerJS().catch(function () {}).then(function () { updateRoomLobby(TankGame.Multiplayer.join(code, name)); });
  });
  startRoomButton.addEventListener("click", function () {
    var room = TankGame.Multiplayer.getRoom();
    if (!room || !room.host) { return; }
    if (!TankGame.Multiplayer.start()) { roomStatus.textContent = room.result ? "至少需要 2 名玩家选择继续游戏" : "至少需要 2 名玩家才能开始"; }
  });
  function returnToOnlineLobby(room) {
    if (!room || game.selectedMode !== "online") { return; }
    if (game.returnToOnlineLobby) { game.returnToOnlineLobby(); }
    onlineView = "room";
    syncInterface();
    canvas.focus();
  }
  function closeOnlineRoom() {
    var room = TankGame.Multiplayer.getRoom && TankGame.Multiplayer.getRoom();
    if (!room) { return; }
    if (room.host && TankGame.Multiplayer.close) { TankGame.Multiplayer.close(); }
    else if (TankGame.Multiplayer.leave) { TankGame.Multiplayer.leave(); }
    game.reset();
    onlineView = null;
    singleView = false;
    syncInterface();
  }
  function continueOnlineGame() {
    if (!TankGame.Multiplayer.continueGame || !TankGame.Multiplayer.continueGame()) { return; }
    returnToOnlineLobby(TankGame.Multiplayer.getRoom());
  }
  [victoryContinueButton, defeatContinueButton].forEach(function (button) {
    if (button) { button.addEventListener("click", continueOnlineGame); }
  });
  [victoryCloseRoomButton, defeatCloseRoomButton].forEach(function (button) {
    if (button) { button.addEventListener("click", closeOnlineRoom); }
  });
  TankGame.Multiplayer.onChange(function (room) {
    if (!room) {
      roomLobby.hidden = true;
      if (cancelMatchButton) { cancelMatchButton.hidden = true; }
      return;
    }
    updateRoomLobby(room);
    if (room.closed || room.excluded) {
      if (game.selectedMode === "online" && game.state !== Config.states.MENU) {
        game.reset();
        onlineView = "room";
      }
      syncInterface();
      return;
    }
    if (room.phase === "lobby" && game.selectedMode === "online" && game.state !== Config.states.MENU) {
      returnToOnlineLobby(room);
      return;
    }
    if (room.ended && room.result && game.selectedMode === "online" && game.state === Config.states.PLAYING) {
      game.finishOnlineMatch(room.result);
      syncInterface();
      return;
    }
    if (room.started && game.state === Config.states.MENU && !room.excluded) {
      game.configureOnline(room);
      game.start();
      onlineView = null;
      syncInterface();
      canvas.focus();
    }
    if (room.started && game.selectedMode === "online" && Number(room.round || 0) !== Number(game.onlineRound || 0) && game.state !== Config.states.MENU) {
      game.configureOnline(room);
      game.start();
      onlineView = null;
      syncInterface();
      canvas.focus();
      return;
    }
    if (game.selectedMode === "online") {
      game.remotePlayers = Object.keys(room.remote || {}).map(function (key) { return room.remote[key]; }).filter(function (player) { return player && player.remoteId !== room.localId && !player.ghost; });
    }
  });
  TankGame.Multiplayer.onHit(function (message) {
    if (game.selectedMode !== "online" || game.state !== Config.states.PLAYING || !game.player.alive || game.player.ghost) { return; }
    var damage = message && typeof message === "object" ? message.damage : message;
    game.player.health = Math.max(0, game.player.health - game.getPlayerDamage(Number(damage || 4), game.player));
    game.player.hitFlash = 0.16;
    game.shake = Math.max(game.shake || 0, 8);
    TankGame.Effects.burst(game.player.x, game.player.y, "#ff5b4f", 18, 190);
    TankGame.Audio.play("hit");
    if (game.player.health <= 0) {
      game.player.alive = false;
      game.player.deathAt = game.getOnlineNow ? game.getOnlineNow() : Date.now();
      game.player.survivalTime = Math.max(0, (game.player.deathAt - game.onlineCombatStart) / 1000);
    }
    TankGame.Multiplayer.publish(game.player);
  });
  if (TankGame.Multiplayer.onKill) {
    TankGame.Multiplayer.onKill(function (message) {
      var selfId = TankGame.Multiplayer.getSelfId ? TankGame.Multiplayer.getSelfId() : "";
      if (game.selectedMode !== "online" || !message || (selfId && message.from === selfId)) { return; }
      var killerId = message.killerId || "";
      var isMine = (killerId && selfId && killerId === selfId) || (!killerId && message.killer === game.player.name);
      if (isMine) {
        game.onlineKills = Math.max(game.onlineKills, Number(message.kills) || 0);
        game.stats.kills = game.onlineKills;
      }
    });
  }
  TankGame.Multiplayer.onShot(function (shot) {
    var activeRoom = TankGame.Multiplayer.getRoom && TankGame.Multiplayer.getRoom();
    if (game.selectedMode !== "online" || game.state !== Config.states.PLAYING || !shot || (activeRoom && shot.from === activeRoom.localId)) { return; }
    var bullet = TankGame.Entities.createBullet(Number(shot.x), Number(shot.y), Number(shot.angle), "player");
    bullet.damage = Number(shot.damage) || 4;
    bullet.speed = Number(shot.speed) || Config.bulletSpeed;
    bullet.remote = true;
    game.bullets.push(bullet);
  });

  pauseButton.addEventListener("click", togglePause);

  pauseGiftButton.addEventListener("click", function () {
    giftPanelOpen = true;
    giftStatus.textContent = "输入兑换码后兑换礼包";
    syncInterface();
    giftCodeInput.focus();
  });

  function closeGiftPanel() {
    giftPanelOpen = false;
    syncInterface();
    pauseGiftButton.focus();
  }

  giftCloseButton.addEventListener("click", closeGiftPanel);
  giftPanel.addEventListener("click", function (event) {
    if (event.target === giftPanel) { closeGiftPanel(); }
  });
  giftForm.addEventListener("submit", function (event) {
    var result;
    event.preventDefault();
    if (game.state !== Config.states.PAUSED) { return; }
    result = game.redeemGiftCode(giftCodeInput.value);
    if (result.ok) {
      giftStatus.textContent = "兑换成功，获得 " + result.amount + " 零件";
      giftCodeInput.value = "";
    } else {
      giftStatus.textContent = result.reason === "used" ? "该兑换码已使用过" : "兑换码无效";
      giftCodeInput.select();
    }
    syncInterface();
    giftCodeInput.focus();
  });

  resumeButton.addEventListener("click", function () {
    game.resume();
    syncInterface();
  });

  pauseRestartButton.addEventListener("click", function () {
    game.start();
    syncInterface();
    canvas.focus();
  });

  pauseMenuButton.addEventListener("click", function () {
    game.reset();
    onlineView = null;
    singleView = false;
    syncInterface();
  });

  resetButton.addEventListener("click", function () {
    game.reset();
    onlineView = null;
    singleView = false;
    syncInterface();
  });

  document.addEventListener("pointerdown", function () {
    TankGame.Audio.initialize();
  }, { capture: true });
  document.addEventListener("click", function () {
    if (TankGame.Audio.startMusicFromGesture) { TankGame.Audio.startMusicFromGesture(); }
  }, { capture: true });
  helpButton.addEventListener("click", function (event) {
    event.stopPropagation();
    setHelpPanel(helpPanel.hidden);
  });

  helpCloseButton.addEventListener("click", function () {
    setHelpPanel(false);
  });

  helpPanel.addEventListener("click", function (event) {
    if (event.target === helpPanel) { setHelpPanel(false); }
  });

  helpPreviousButton.addEventListener("click", function () {
    TankGame.Audio.initialize();
    setHelpPage(helpPageIndex - 1, true);
  });

  helpNextButton.addEventListener("click", function () {
    TankGame.Audio.initialize();
    setHelpPage(helpPageIndex + 1, true);
  });

  retryButtons.forEach(function (button) {
    button.addEventListener("click", function () {
      if (game.selectedMode === "online") {
        var room = TankGame.Multiplayer.getRoom && TankGame.Multiplayer.getRoom();
        if (room && room.host && TankGame.Multiplayer.restart) { TankGame.Multiplayer.restart(); }
        return;
      }
      game.start();
      TankGame.Audio.initialize();
      syncInterface();
      canvas.focus();
    });
  });

  menuButtons.forEach(function (button) {
    button.addEventListener("click", function () {
      game.reset();
      onlineView = null;
      singleView = false;
      syncInterface();
    });
  });

  window.addEventListener("keydown", function (event) {
    if (event.code === "Escape" && !helpPanel.hidden) {
      setHelpPanel(false);
      event.preventDefault();
      return;
    }
    if (!helpPanel.hidden && (event.code === "ArrowLeft" || event.code === "ArrowRight")) {
      TankGame.Audio.initialize();
      setHelpPage(helpPageIndex + (event.code === "ArrowRight" ? 1 : -1), true);
      event.preventDefault();
      return;
    }
    if (event.code === "Escape" && !musicVolumePanel.hidden) {
      setMusicVolumePanel(false);
      musicButton.focus();
      event.preventDefault();
      return;
    }
    if (event.code === "Escape" && game.state === Config.states.SHOP) {
      closeShopView();
      event.preventDefault();
      return;
    }
    if (event.code === "Escape" && giftPanelOpen) {
      closeGiftPanel();
      event.preventDefault();
      return;
    }
    if (event.code === "Escape" && singleView) {
      singleView = false;
      syncInterface();
      singlePlayerButton.focus();
      event.preventDefault();
      return;
    }
    if ((event.code === "Escape" || event.code === "KeyP") && game.state !== Config.states.MENU && game.selectedMode !== "online") {
      event.preventDefault();
      togglePause();
    }

    if (event.code === "KeyV" && !/^(INPUT|TEXTAREA|SELECT)$/.test(event.target && event.target.tagName)) {
      event.preventDefault();
      toggleView();
    }

    var fieldSkillKey = TankGame.ReworkConfig && TankGame.ReworkConfig.controls.fieldSkillKey;
    if (event.code === fieldSkillKey && !event.repeat && game.state === Config.states.PLAYING &&
        game.selectedMode !== "online" && !/^(INPUT|TEXTAREA|SELECT)$/.test(event.target && event.target.tagName)) {
      event.preventDefault();
      if (game.activateFieldSkill()) { syncInterface(); }
      return;
    }

    if (event.code === "KeyR" && game.state !== Config.states.MENU) {
      game.reset();
      syncInterface();
    }
  });

  window.addEventListener("blur", function () {
    if (game.state === Config.states.PLAYING && game.selectedMode !== "online") {
      game.pause();
      syncInterface();
    }
  });

  document.addEventListener("visibilitychange", function () {
    if (game.selectedMode !== "online" || !game.player) { return; }
    // Reconcile absolute timers immediately when a throttled tab becomes visible.
    if (game.syncOnlineClock) { game.syncOnlineClock(); }
    if (TankGame.Multiplayer.publish) { game.player.onlineKills = game.onlineKills; TankGame.Multiplayer.publish(game.player); }
    if (TankGame.Multiplayer.checkEnd) { TankGame.Multiplayer.checkEnd(); }
    syncInterface();
  });

  function frame(currentTime) {
    var frameStart = performance.now();
    var frameTime = Math.min((currentTime - previousTime) / 1000, Config.maxFrameTime);
    previousTime = currentTime;
    accumulator += frameTime;

    // 掉帧时最多补 3 个固定步，避免一次卡顿后越补越卡。
    var steps = 0;
    while (accumulator >= Config.fixedStep && steps < 3) {
      var stateBeforeUpdate = game.state;
      game.update(Config.fixedStep);
      if (game.state !== stateBeforeUpdate) { syncInterface(); }
      accumulator -= Config.fixedStep;
      steps += 1;
    }
    if (accumulator > Config.fixedStep * 3) { accumulator = 0; }

    game.render(accumulator / Config.fixedStep);
    var minimapVisible = game.selectedMode === "endless" && game.worldMap && game.worldMap.isEndlessLayout &&
      [Config.states.COUNTDOWN, Config.states.PLAYING, Config.states.PAUSED].indexOf(game.state) !== -1;
    if (endlessMinimap) {
      endlessMinimap.hidden = !minimapVisible;
      if (minimapVisible && endlessMinimapContext) { game.drawEndlessMinimap(endlessMinimapContext, 160, 110); }
    }
    if (objectiveHud) {
      objectiveHud.hidden = !minimapVisible;
      if (minimapVisible && objectiveValue) { objectiveValue.textContent = game.getEndlessObjectiveText(); }
    }
    if (statsEl) {
      if (!statsLastUpdate) { statsLastUpdate = currentTime; }
      var statsElapsed = currentTime - statsLastUpdate;
      if (statsElapsed >= 500) {
        var statsFps = statsFrames * 1000 / statsElapsed;
        var statsAvg = statsRenderMs / Math.max(1, statsFrames);
        statsEl.textContent = "FPS " + Math.round(statsFps) + "  render " + statsAvg.toFixed(2) + "ms\n" +
          "敌人 " + (game.enemies ? game.enemies.length : 0) +
          "  子弹 " + (game.bullets ? game.bullets.length : 0) +
          "  粒子 " + TankGame.Effects.particles.length + "\n" +
          "装饰 " + (game.worldMap && game.worldMap.decorations ? game.worldMap.decorations.length : 0) +
          "  " + (TankGame.View && TankGame.View.isPitched() ? "2.5D" : "2D") +
          "  scale " + (TankGame.Quality ? TankGame.Quality.renderScale.toFixed(2) : "1.00");
        statsFrames = 0;
        statsRenderMs = 0;
        statsLastUpdate = currentTime;
      }
    }
    if (game.selectedMode === "online" && game.player) {
      game.player.onlineKills = game.onlineKills;
      TankGame.Multiplayer.publish(game.player);
      if (TankGame.Multiplayer.checkEnd) { TankGame.Multiplayer.checkEnd(); }
      var activeRoom = TankGame.Multiplayer.getRoom();
      if (activeRoom) { game.remotePlayers = Object.keys(activeRoom.remote || {}).map(function (key) { return activeRoom.remote[key]; }).filter(function (player) { return player && player.remoteId !== activeRoom.localId && !player.ghost; }); }
    }
    if (game.selectedMode === "online" && game.player.ghost) { statusText.textContent = "观战中 · 幽灵坦克"; }
    var countdownDisplay = game.getCountdownDisplay ? game.getCountdownDisplay() :
      (game.countdown > 0.3 ? String(Math.ceil(Math.max(0, game.countdown))) : "GO");
    if (countdownDisplay !== lastCountdownDisplay) {
      countdownValue.textContent = countdownDisplay;
      countdownValue.classList.remove("is-changing");
      void countdownValue.offsetWidth;
      countdownValue.classList.add("is-changing");
      lastCountdownDisplay = countdownDisplay;
    }
    countdownLabel.textContent = game.selectedMode === "challenge" ? "第 " + game.challengeLevel + " 关 · 准备战斗" :
      ((game.selectedMode === "endless" || game.selectedMode === "blast") ? (game.mode.label + " · 第 " + game.endlessLevel + " 关") :
        (game.selectedMode === "brave" ? "勇者行动 · 第 " + game.braveLevel + " 关" : "准备战斗"));
    levelValue.textContent = (game.selectedMode === "endless" || game.selectedMode === "blast") ? "第 " + game.endlessLevel + " 关" :
      (game.selectedMode === "brave" ? "第 " + game.braveLevel + " 关" : game.challengeLevel + " / " + game.maxChallengeLevel);
    modeValue.textContent = game.selectedMode === "online" ? "野战" : (game.selectedMode === "challenge" ? "挑战" :
      (game.selectedMode === "endless" ? "无尽" : (game.selectedMode === "brave" ? "勇者" : (game.selectedMode === "blast" ? "爆破" : "普通"))));
    var displayedLives = game.selectedMode === "brave" ? game.braveRevives : game.lives;
    if (game.selectedMode === "endless") { displayedLives += game.endlessFieldRevives || 0; }
    livesValue.textContent = String(displayedLives);
    fieldSkillValue.textContent = game.getFieldSkillLabel ? game.getFieldSkillLabel() : "--";
    crystalValue.textContent = Math.floor(game.fieldEnergy || 0) + "%";
    healthValue.textContent = String(Math.max(0, game.player.health));
    healthHud.classList.toggle("is-warning", game.player.health > 30 && game.player.health <= 60);
    healthHud.classList.toggle("is-danger", game.player.health <= 30);
    enemyValue.textContent = String(game.enemies.filter(function (enemy) { return enemy.alive && !enemy.isDrone; }).length);
    scoreValue.textContent = String(game.score).padStart(4, "0");
    comboValue.textContent = game.comboCount > 1 ? game.comboCount + "x" : "--";
    comboHud.classList.toggle("is-active", game.comboCount > 1);
    cooldownValue.textContent = game.player.fireCooldown <= 0 ? "READY" : (Math.ceil(game.player.fireCooldown * 10) / 10).toFixed(1);
    if (game.player.levelShield && game.player.shieldCharges > 0) {
      powerValue.textContent = "护盾 " + game.player.shieldCharges + "层";
    } else if (game.player.shieldTimer > 0 && game.player.shieldCharges > 0) {
      powerValue.textContent = "护盾 " + game.player.shieldCharges + "层 " + Math.ceil(game.player.shieldTimer);
    } else if (game.player.levelRapid) {
      powerValue.textContent = "速射";
    } else if (game.player.rapidTimer > 0) {
      powerValue.textContent = "速射 " + Math.ceil(game.player.rapidTimer);
    } else if (game.player.levelPerspective) {
      powerValue.textContent = "透视";
    } else if (game.player.perspectiveTimer > 0) {
      powerValue.textContent = "透视 " + Math.ceil(game.player.perspectiveTimer);
    } else if (game.player.levelRepair) {
      powerValue.textContent = "维修待命";
    } else if (game.runShop.blueShield) {
      powerValue.textContent = "蓝盾 · 单次上限 20%";
    } else if (game.runShop.airSupport > 0 && game.airSupportTimer > 0) {
      powerValue.textContent = "空援 " + Math.ceil(game.airSupportTimer) + "秒";
    } else if (game.selectedMode === "endless" && game.endlessPermanent.splitBullet) {
      powerValue.textContent = "分裂弹 " + (game.endlessPermanent.splitBullet + 1) + "发";
    } else {
      powerValue.textContent = "--";
    }
    if (game.leaderboardRevision && game.leaderboardRevision !== lastLeaderboardRevision) {
      lastLeaderboardRevision = game.leaderboardRevision;
      if (!shopPanel.hidden && (shopCategory === "leaderboard" || shopCategory === "plaza")) { refreshLeaderboardUi(); }
    }
    if (TankGame.Quality) { TankGame.Quality.sample(performance.now() - frameStart, currentTime); }
    requestAnimationFrame(frame);
  }

  syncViewButton();
  syncInterface();
  requestAnimationFrame(frame);
};
