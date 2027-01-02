// 《无尽重装》纯规则函数：不读 DOM、不读 localStorage、不改入参。
// Node 测试可直接 require；浏览器里挂在 TankGame.ReworkRules。
(function (root, factory) {
  "use strict";
  var config = root.TankGame && root.TankGame.ReworkConfig;
  if (!config && typeof module !== "undefined" && module.exports) {
    config = require("./rework-config.js");
  }
  var api = factory(config);
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  root.TankGame = root.TankGame || {};
  root.TankGame.ReworkRules = api;
}(typeof window !== "undefined" ? window : globalThis, function (config) {
  "use strict";

  function round(value, digits) {
    var power = Math.pow(10, digits === undefined ? 6 : digits);
    return Math.round((Number(value) + Number.EPSILON) * power) / power;
  }

  function clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, value));
  }

  function positiveInt(value, fallback) {
    var number = Math.floor(Number(value));
    return Number.isFinite(number) && number >= 1 ? number : (fallback || 1);
  }

  function getEnvironment(environmentId) {
    return config.environments.find(function (environment) { return environment.id === environmentId; }) || null;
  }

  function getEndlessLayer(level) {
    return Math.floor((positiveInt(level) - 1) / config.endless.levelsPerEnvironment) + 1;
  }

  function getEndlessStage(level) {
    return (positiveInt(level) - 1) % config.endless.levelsPerEnvironment + 1;
  }

  function getEndlessEnvironmentId(level, order) {
    var sequence = order && order.length ? order : config.endlessEnvironmentOrder;
    var layer = getEndlessLayer(level);
    return sequence[(layer - 1) % sequence.length];
  }

  // 2027-01-02：无尽环境顺序由「固定循环」改为「按局种子洗牌」（落地《无尽重装-开工单》待定项）。
  // 纯函数：同种子同顺序；种子非法返回固定顺序的副本（测试与直调的稳定兜底）。
  // 带种子 Fisher-Yates + mulberry32 系 RNG（与 map.js createRng 同款），不改入参。
  function shuffledEndlessEnvironmentOrder(seed) {
    var base = config.endlessEnvironmentOrder.slice();
    if (base.length < 2 || !Number.isFinite(Number(seed))) { return base; }
    var value = Number(seed) >>> 0;
    var next = function () {
      value += 0x6D2B79F5;
      var result = value;
      result = Math.imul(result ^ result >>> 15, result | 1);
      result ^= result + Math.imul(result ^ result >>> 7, result | 61);
      return ((result ^ result >>> 14) >>> 0) / 4294967296;
    };
    for (var index = base.length - 1; index > 0; index -= 1) {
      var swapIndex = Math.floor(next() * (index + 1));
      var held = base[index];
      base[index] = base[swapIndex];
      base[swapIndex] = held;
    }
    return base;
  }

  function getEliteQuota(stage) {
    var quota = config.endless.quotas[positiveInt(stage)] || config.endless.quotas[1];
    return { normalElite: quota.normalElite, environmentElite: quota.environmentElite, boss: quota.boss };
  }

  function getEndlessLevelConfig(level) {
    var actualLevel = positiveInt(level);
    var layer = getEndlessLayer(actualLevel);
    var stage = getEndlessStage(actualLevel);
    var base = config.endless.base;
    var growth = config.endless.growth;
    var quota = getEliteQuota(stage);
    var speedScale = Math.min(growth.speedMax, growth.speedBase + growth.speedStep * (layer - 1));
    var reactionScale = Math.max(growth.reactionMin, growth.reactionBase - growth.reactionStep * (layer - 1));
    var fireScale = Math.max(growth.fireMin, growth.fireBase - growth.fireStep * (layer - 1));
    var aimScale = Math.max(growth.aimMin, growth.aimBase - growth.aimStep * (layer - 1));
    var strafeChance = Math.min(growth.strafeMax, growth.strafeBase + growth.strafeStep * (layer - 1));
    return {
      level: actualLevel,
      layer: layer,
      stage: stage,
      enemyCount: Math.min(growth.maxCount, growth.baseCount + (layer - 1)),
      enemyHealth: growth.baseHealth + growth.healthPerLayer * (layer - 1),
      enemyDamage: growth.baseDamage + growth.damagePerLayer * (layer - 1),
      speedScale: round(speedScale, 6),
      reactionScale: round(reactionScale, 6),
      fireScale: round(fireScale, 6),
      aimScale: round(aimScale, 6),
      strafeChance: round(strafeChance, 6),
      enemySpeed: round(base.enemySpeed * speedScale, 4),
      reactionTime: round(base.reactionTime * reactionScale, 6),
      fireCooldown: round(base.fireCooldown * fireScale, 6),
      aimError: round(base.aimError * aimScale, 6),
      pathInterval: round(base.pathInterval * reactionScale, 6),
      normalEliteCount: quota.normalElite,
      environmentEliteCount: quota.environmentElite,
      bossCount: quota.boss,
      totalUnits: Math.min(growth.maxCount, growth.baseCount + (layer - 1)) + quota.normalElite + quota.environmentElite + quota.boss,
      environmentId: getEndlessEnvironmentId(actualLevel)
    };
  }

  function getChallengeLevelConfig(level) {
    var actualLevel = clamp(positiveInt(level), 1, config.challenge.levels.length);
    var base = config.challenge.base;
    var row = config.challenge.levels[actualLevel - 1];
    return {
      level: actualLevel,
      enemyCount: row.normalCount,
      enemyHealth: base.enemyHealth,
      enemyDamage: base.enemyDamage,
      speedScale: row.speedScale,
      reactionScale: row.reactionScale,
      fireScale: row.fireScale,
      aimScale: row.aimScale,
      strafeChance: row.strafeChance,
      enemySpeed: round(base.enemySpeed * row.speedScale, 4),
      reactionTime: round(base.reactionTime * row.reactionScale, 6),
      fireCooldown: round(base.fireCooldown * row.fireScale, 6),
      aimError: round(base.aimError * row.aimScale, 6),
      pathInterval: round(base.pathInterval * row.reactionScale, 6),
      normalEliteCount: row.eliteCount,
      environmentEliteCount: 0,
      eliteCount: row.eliteCount,
      bossCount: row.bossCount,
      totalUnits: row.total
    };
  }

  function getNormalConfig() {
    return {
      enemyCount: config.normal.normalCount,
      enemyHealth: config.normal.enemyHealth,
      enemyDamage: config.normal.enemyDamage,
      speedScale: 1,
      reactionScale: 1,
      fireScale: 1,
      aimScale: 1,
      strafeChance: config.normal.strafeChance,
      normalEliteCount: config.normal.eliteCount,
      environmentEliteCount: 0,
      eliteCount: config.normal.eliteCount,
      bossCount: 0,
      totalUnits: config.normal.total
    };
  }

  function getEliteStats(baseHealth, baseDamage) {
    var elite = config.eliteTank;
    return {
      health: (Number(baseHealth) || 0) * elite.healthMultiplier,
      damage: (Number(baseDamage) || 0) * elite.damageMultiplier,
      radius: elite.collisionRadius,
      visualScale: elite.scale
    };
  }

  function getBossStats(baseHealth, baseDamage) {
    var boss = config.bossTank;
    return {
      health: (Number(baseHealth) || 0) * boss.healthMultiplier,
      damage: Math.round((Number(baseDamage) || 0) * boss.damageMultiplier),
      radius: boss.collisionRadius,
      visualScale: boss.scale,
      shieldCharges: boss.initialShieldCharges
    };
  }

  function getBounceBulletStats(baseDamage, tier) {
    var bounce = config.eliteTank.bounceBurst;
    var definition = bounce[tier];
    if (!definition) { return null; }
    return {
      tier: tier,
      radius: definition.radius,
      speed: definition.speed,
      damage: Math.max(1, Math.round((Number(baseDamage) || 0) * definition.damageMultiplier)),
      lifetime: definition.lifetime,
      wallBounces: definition.wallBounces,
      splitsInto: definition.splitsInto
    };
  }

  function getBossPhase(healthRatio) {
    var ratio = Number(healthRatio);
    if (!Number.isFinite(ratio)) { return 1; }
    if (ratio < config.bossTank.phaseThreeThreshold) { return 3; }
    if (ratio < config.bossTank.phaseTwoThreshold) { return 2; }
    return 1;
  }

  function getBossSkillCooldown(baseCooldown, overloaded) {
    return overloaded ? round(baseCooldown * config.bossTank.overloadCooldownMultiplier, 6) : baseCooldown;
  }

  function getWinterFreezeState(elapsed, isBoss) {
    var winter = config.fieldSkills.bitterWinter;
    var scale = isBoss ? winter.bossDurationScale : 1;
    var time = Math.max(0, Number(elapsed) || 0);
    var build = winter.buildDuration * scale;
    var hold = winter.holdDuration * scale;
    var thaw = winter.thawDuration * scale;
    var total = winter.totalDuration * scale;
    var progress;
    var done = time >= total;
    if (time <= build) { progress = time / build; }
    else if (time <= build + hold) { progress = 1; }
    else if (time < total) { progress = 1 - (time - build - hold) / thaw; }
    else { progress = 0; }
    progress = clamp(progress, 0, 1);
    return {
      elapsed: time,
      progress: round(progress, 6),
      frozen: !done && progress >= 0.999999,
      speedMultiplier: round(1 - progress, 6),
      done: done,
      totalDuration: total
    };
  }

  function getEnergyAfterGain(current, amount) {
    var maximum = config.energy.max;
    return round(clamp((Number(current) || 0) + Math.max(0, Number(amount) || 0), 0, maximum), 6);
  }

  function applyEnergyCost(current, cost) {
    var available = Math.max(0, Number(current) || 0);
    var needed = Math.max(0, Number(cost) || 0);
    if (available + 0.000001 < needed) { return { ok: false, energy: round(available, 6), spent: 0 }; }
    return { ok: true, energy: round(Math.max(0, available - needed), 6), spent: needed };
  }

  function getFieldSkillCost(skillId, currentEnergy) {
    if (skillId === "trumpCard") {
      return (Number(currentEnergy) || 0) >= config.energy.max ? config.fieldSkills.trumpCard.domainEnergyCost : config.fieldSkills.trumpCard.slashCost;
    }
    if (skillId === "undyingTotem") { return config.fieldSkills.undyingTotem.activeCost; }
    var skill = config.fieldSkills[skillId];
    return skill ? (skill.cost || skill.activateCost || 0) : 0;
  }

  function getScoreForKill(kind, options) {
    if (options && (options.revived || options.rewardSuppressed)) { return config.scoring.revived; }
    return Object.prototype.hasOwnProperty.call(config.scoring, kind) ? config.scoring[kind] : 0;
  }

  function getChallengeStageReward(stage) {
    return config.challenge.stageParts[positiveInt(stage) - 1] || 0;
  }

  function getBraveStageReward(stage) {
    return config.parts.brave.firstStageReward + (positiveInt(stage) - 1) * config.parts.brave.incrementPerStage;
  }

  function getEndlessStageReward(stage) {
    return positiveInt(stage) % config.endless.levelsPerEnvironment === 0 ?
      config.parts.endless.environmentClearReward : config.parts.endless.stageClearReward;
  }

  function sumEndlessStageRewards(stagesCleared) {
    var total = 0;
    for (var index = 1; index <= Math.max(0, Math.floor(Number(stagesCleared) || 0)); index += 1) {
      total += getEndlessStageReward(index);
    }
    return total;
  }

  function sumChallengeRewards(stagesCleared) {
    var count = clamp(Math.floor(Number(stagesCleared) || 0), 0, config.challenge.stageParts.length);
    var total = 0;
    for (var index = 0; index < count; index += 1) { total += config.challenge.stageParts[index]; }
    return total;
  }

  function sumBraveRewards(stagesCleared) {
    var total = 0;
    for (var index = 1; index <= Math.max(0, Math.floor(Number(stagesCleared) || 0)); index += 1) {
      total += getBraveStageReward(index);
    }
    return total;
  }

  // options:
  //   stagesCleared / stages  —— 已通过关数（无尽按全场累计，跨环境按 6 关周期）
  //   outcome                 —— "extracted" / "dead" / "failed"（爆破契约）
  //   retainFailedRewards     —— 潜入契约 / 失败保留（挑战）
  //   underlyingMode          —— 潜入契约继承的模式
  function getPartsReward(modeId, score, isVictory, options) {
    options = options || {};
    var safeScore = Math.max(0, Math.floor(Number(score) || 0));
    if (modeId === "normal") {
      return isVictory ? config.parts.normal.victoryBase + Math.floor(safeScore / config.parts.normal.scoreDivisor) : 0;
    }
    if (modeId === "challenge") {
      var stages = options.stagesCleared;
      if (stages === undefined) { stages = isVictory ? config.challenge.stageParts.length : 0; }
      // 2026-12-22 定稿：已通过关的奖励每关立即入账，之后失败不收回（不再需要 retainFailedRewards）。
      return sumChallengeRewards(stages);
    }
    if (modeId === "brave") {
      var braveStages = options.stagesCleared;
      if (braveStages === undefined) { braveStages = isVictory ? 1 : 0; }
      return sumBraveRewards(braveStages);
    }
    if (modeId === "endless") {
      var cleared = options.stagesCleared || 0;
      var scoreParts = options.includeScoreParts === false ? 0 : Math.floor(safeScore / config.parts.endless.scoreDivisor);
      return sumEndlessStageRewards(cleared) + scoreParts;
    }
    if (modeId === "blast") {
      var extracted = isVictory || options.outcome === "extracted";
      return extracted ? Math.floor(safeScore / config.parts.blast.scoreDivisor) : 0;
    }
    if (modeId === "stealth") {
      var underlying = options.underlyingMode || "normal";
      var stealthOptions = Object.assign({}, options, { retainFailedRewards: true, underlyingMode: undefined });
      return getPartsReward(underlying, safeScore, isVictory, stealthOptions);
    }
    if (modeId === "online") {
      return Math.floor(safeScore / config.parts.online.scoreDivisor);
    }
    return 0;
  }

  function normalizeUnlockedFieldSkills(raw) {
    var unlocked = {};
    Object.keys(config.fieldSkills).forEach(function (id) {
      unlocked[id] = Boolean(raw && raw[id] === true);
    });
    return unlocked;
  }

  function getActiveFieldSkillId(environmentId, unlocked) {
    var environment = getEnvironment(environmentId);
    if (!environment || !environment.skillId) { return null; }
    return unlocked && unlocked[environment.skillId] === true ? environment.skillId : null;
  }

  function getTrapDefinition(type) {
    return config.traps && config.traps[type] ? config.traps[type] : null;
  }

  function getEnvironmentVariant(environmentId, kind, index) {
    var variants = config.environmentVariants && config.environmentVariants[environmentId];
    if (!variants) { return null; }
    if (kind === "boss") { return variants.boss || null; }
    var list = variants.eliteVariants || [];
    if (!list.length) { return null; }
    return list[Math.abs(Math.floor(Number(index) || 0)) % list.length];
  }

  function getPercentDamage(maxHealth, percent) {
    var health = Math.max(0, Number(maxHealth) || 0);
    var ratio = Math.max(0, Number(percent) || 0);
    return health > 0 && ratio > 0 ? Math.max(1, round(health * ratio, 3)) : 0;
  }

  return Object.freeze({
    config: config,
    clamp: clamp,
    round: round,
    getEnvironment: getEnvironment,
    getEndlessLayer: getEndlessLayer,
    getEndlessStage: getEndlessStage,
    getEndlessEnvironmentId: getEndlessEnvironmentId,
    shuffledEndlessEnvironmentOrder: shuffledEndlessEnvironmentOrder,
    getEliteQuota: getEliteQuota,
    getEndlessLevelConfig: getEndlessLevelConfig,
    getChallengeLevelConfig: getChallengeLevelConfig,
    getNormalConfig: getNormalConfig,
    getEliteStats: getEliteStats,
    getBossStats: getBossStats,
    getBounceBulletStats: getBounceBulletStats,
    getBossPhase: getBossPhase,
    getBossSkillCooldown: getBossSkillCooldown,
    getWinterFreezeState: getWinterFreezeState,
    getEnergyAfterGain: getEnergyAfterGain,
    applyEnergyCost: applyEnergyCost,
    getFieldSkillCost: getFieldSkillCost,
    getScoreForKill: getScoreForKill,
    getChallengeStageReward: getChallengeStageReward,
    getBraveStageReward: getBraveStageReward,
    getEndlessStageReward: getEndlessStageReward,
    sumEndlessStageRewards: sumEndlessStageRewards,
    sumChallengeRewards: sumChallengeRewards,
    sumBraveRewards: sumBraveRewards,
    getPartsReward: getPartsReward,
    normalizeUnlockedFieldSkills: normalizeUnlockedFieldSkills,
    getActiveFieldSkillId: getActiveFieldSkillId,
    getTrapDefinition: getTrapDefinition,
    getEnvironmentVariant: getEnvironmentVariant,
    getPercentDamage: getPercentDamage
  });
}));
