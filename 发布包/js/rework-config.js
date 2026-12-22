// 《无尽重装》冻结规则数据表。
// 这是新 2D 规则的单一数据源：config.js 继续保留旧对象以兼容其他系统，
// 重装逻辑只读本文件；运行时不要修改这里的任何对象。
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  root.TankGame = root.TankGame || {};
  root.TankGame.ReworkConfig = api;
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  function deepFreeze(value) {
    if (!value || typeof value !== "object" || Object.isFrozen(value)) { return value; }
    Object.keys(value).forEach(function (key) { deepFreeze(value[key]); });
    return Object.freeze(value);
  }

  var config = {
    id: "endless-rework",
    version: 1,
    rulesDate: "2026-12-21",
    // 按键映射集中在这里，main.js / 测试都不要散写 KeyG。
    controls: {
      fieldSkillKey: "KeyG"
    },
    player: {
      normal: {
        health: 100,
        damage: 25
      },
      endless: {
        health: 125,
        damage: 30
      }
    },
    scoring: {
      wall: 0,
      energyCan: 1,
      normal: 3,
      turret: 4,
      elite: 8,
      boss: 30,
      drone: 0,
      bossClone: 0,
      revived: 0
    },
    energy: {
      max: 100,
      autoGain: 1,
      autoInterval: 10,
      killGain: 10,
      hitGain: 2,
      energyCanGain: 20,
      energyCanScore: 1,
      // 开工单 §3.1 对“受击”的最终口径待定；M1 按建议只计直接攻击，持续伤害不计。
      // 如需改口径，只改这里，不改逻辑。
      hitSources: {
        projectiles: true,
        directSpecial: true,
        damageOverTime: false
      }
    },
    normal: {
      normalCount: 5,
      eliteCount: 1,
      total: 6,
      enemyHealth: 50,
      enemyDamage: 20,
      enemySpeed: 66,
      enemyTurnSpeed: 1.45,
      detectionRange: 720,
      attackRange: 510,
      reactionTime: 0.7,
      pathInterval: 1.25,
      fireCooldown: 1.85,
      aimError: 0.12,
      strafeChance: 0.35,
      preferredRange: 345,
      environment: null
    },
    challenge: {
      normalCount: 6,
      base: {
        enemyHealth: 100,
        enemyDamage: 25,
        enemySpeed: 102,
        enemyTurnSpeed: 2.3,
        detectionRange: 1120,
        attackRange: 700,
        reactionTime: 0.18,
        pathInterval: 0.38,
        fireCooldown: 1.05,
        aimError: 0.035,
        strafeChance: 0.62
      },
      levels: [
        { level: 1, normalCount: 6, eliteCount: 1, bossCount: 0, total: 7, speedScale: 1.02, reactionScale: 0.92, fireScale: 0.94, aimScale: 0.9, strafeChance: 0.62 },
        { level: 2, normalCount: 6, eliteCount: 2, bossCount: 0, total: 8, speedScale: 1.1, reactionScale: 0.7, fireScale: 0.77, aimScale: 0.65, strafeChance: 0.86 },
        { level: 3, normalCount: 6, eliteCount: 2, bossCount: 1, total: 9, speedScale: 1.3, reactionScale: 0.4, fireScale: 0.5, aimScale: 0.4, strafeChance: 0.95 }
      ],
      stageParts: [10, 50, 240]
    },
    endless: {
      levelsPerEnvironment: 6,
      base: {
        enemySpeed: 102,
        enemyTurnSpeed: 2.3,
        detectionRange: 1120,
        attackRange: 700,
        reactionTime: 0.18,
        pathInterval: 0.38,
        fireCooldown: 1.05,
        aimError: 0.035,
        strafeChance: 0.62
      },
      growth: {
        baseCount: 4,
        maxCount: 12,
        baseHealth: 100,
        healthPerLayer: 15,
        baseDamage: 20,
        damagePerLayer: 5,
        speedBase: 0.85,
        speedStep: 0.05,
        speedMax: 1.10,
        reactionBase: 1.45,
        reactionStep: 0.15,
        reactionMin: 0.70,
        fireBase: 1.45,
        fireStep: 0.136,
        fireMin: 0.77,
        aimBase: 1.60,
        aimStep: 0.19,
        aimMin: 0.65,
        strafeBase: 0.62,
        strafeStep: 0.048,
        strafeMax: 0.86
      },
      // 每层按“环境内第几关”取配额；精英/BOSS 都是额外单位，不占普通名额。
      quotas: {
        1: { normalElite: 0, environmentElite: 0, boss: 0 },
        2: { normalElite: 1, environmentElite: 0, boss: 0 },
        3: { normalElite: 1, environmentElite: 1, boss: 0 },
        4: { normalElite: 1, environmentElite: 1, boss: 0 },
        5: { normalElite: 1, environmentElite: 1, boss: 0 },
        6: { normalElite: 1, environmentElite: 1, boss: 1 }
      }
    },
    environments: [
      { id: "futureTech", label: "未来科技", skillId: "mechanicalAscension", theme: "科幻实验室 / 电磁设施" },
      { id: "ancientRuins", label: "古老遗迹", skillId: "undyingTotem", theme: "沙漠古墓 / 石质遗迹" },
      { id: "darkTunnel", label: "阴暗地道", skillId: "trumpCard", theme: "狭窄黑暗的地下通道" },
      { id: "forbiddenLab", label: "禁区密所", skillId: "voodooBullet", theme: "地下毒药研究工厂" },
      { id: "cloudOcean", label: "云端海洋", skillId: "paradiseMade", theme: "天空云海" },
      { id: "frostOutpost", label: "寒霜前哨", skillId: "bitterWinter", theme: "冰封前哨 / 雪原" }
    ],
    // 无尽环境顺序在开工单 §10 仍待定；M1 暂按表序循环，便于稳定测试。
    endlessEnvironmentOrder: ["futureTech", "ancientRuins", "darkTunnel", "forbiddenLab", "cloudOcean", "frostOutpost"],
    fieldSkills: {
      mechanicalAscension: {
        id: "mechanicalAscension", label: "机械飞升", environmentId: "futureTech", cost: 60,
        oncePerLevel: true, healRatio: 0.2, shieldGain: 1,
        attackMultiplier: 1.1, moveSpeedMultiplier: 1.1, attackSpeedMultiplier: 1.2,
        bulletSpeedMultiplier: 1.1, obstacleDamageMultiplier: 2
      },
      undyingTotem: {
        id: "undyingTotem", label: "不死图腾", environmentId: "ancientRuins",
        activeCost: 30, activeHealRatio: 0.1, activeShieldGain: 1,
        passiveEnergyCost: 85, passiveReviveHealthRatio: 0.5, passiveInvulnerable: 3, passiveOncePerLevel: true
      },
      trumpCard: {
        id: "trumpCard", label: "密命王牌", environmentId: "darkTunnel",
        slashCost: 10, slashDamageRatio: 0.1, slashLength: 360, slashHalfWidth: 90,
        domainEnergyCost: 100, domainDuration: 30
      },
      voodooBullet: {
        id: "voodooBullet", label: "巫毒子弹", environmentId: "forbiddenLab",
        activateCost: 25, drainPerSecond: 2, poisonDuration: 3,
        poisonMaxStacks: 5, poisonDamagePerStackPerSecond: 0.01
      },
      paradiseMade: {
        id: "paradiseMade", label: "天堂制造", environmentId: "cloudOcean",
        cost: 70, duration: 20, teleportCooldown: 2, safeRadiusMin: 90, safeRadiusMax: 240
      },
      bitterWinter: {
        id: "bitterWinter", label: "凛冽寒冬", environmentId: "frostOutpost",
        cost: 50, buildDuration: 3, holdDuration: 2, thawDuration: 10, totalDuration: 15, bossDurationScale: 0.5
      }
    },
    fixedTurret: {
      health: 200,
      healthGrowth: 0,
      projectileSpeedMultiplier: 0.8,
      projectileSpeed: 608,
      attackRangeMultiplier: 2,
      fireCooldownMultiplier: 0.85,
      weaponBreakpoints: { bullet: 0.1, bomb: 0.6 },
      bombRadius: 120,
      mortarRadius: 120,
      mortarWarningRadius: 50,
      mortarWarningDuration: 0.7,
      // 生成机制等胜利条件定稿后再接；M1 明确禁用旧的 15% 随机生成。
      autoSpawn: false,
      occupiesNormalSlot: true
    },
    eliteTank: {
      scale: 1.1,
      collisionRadius: 23,
      healthMultiplier: 2.5,
      damageMultiplier: 1,
      burstInterval: 8,
      burstBulletCount: 16,
      burstDamageMultiplier: 0.25,
      burstSpeedMultiplier: 0.8,
      maxActiveBurstBullets: 32,
      switchThreshold: 0.6,
      switchDelay: 2,
      switchChanceEach: 0.5,
      bomb: { speed: 440, explosionRadius: 90, damageMultiplier: 1.25 },
      mortar: { warningRadius: 90, explosionRadius: 100, damageMultiplier: 1.25, projectileSpeed: 440, warningDuration: 0.7 },
      bounceBurst: {
        interval: 30,
        splitCount: 8,
        // 单精英上限（开工单 §2.6）；全局预算为 M1 暂定，超出移除最早。
        perEliteMax: { large: 1, medium: 16, small: 64 },
        globalBudget: { large: 9, medium: 32, small: 96 },
        large: { radius: 26, speed: 260, damageMultiplier: 2.5, lifetime: 6, wallBounces: 0, splitsInto: "medium" },
        medium: { radius: 14, speed: 300, damageMultiplier: 1.5, lifetime: 5, wallBounces: 0, splitsInto: "small" },
        small: { radius: 7, speed: 340, damageMultiplier: 0.5, lifetime: 4, wallBounces: 1, splitsInto: null }
      }
    },
    bossTank: {
      scale: 1.35,
      collisionRadius: 31.05,
      healthMultiplier: 8,
      damageMultiplier: 1.75,
      initialShieldCharges: 2,
      controlResistance: 0.5,
      phaseTwoThreshold: 0.66,
      phaseThreeThreshold: 0.33,
      phaseTwoShieldGain: 1,
      overloadCooldownMultiplier: 0.75,
      overloadMoveSpeedMultiplier: 1.15,
      overloadBulletSpeedMultiplier: 1.1,
      moveSpeedMultiplier: 0.85,
      mainGun: { cooldownMultiplier: 1.2, bulletCount: 3, halfSpreadRadians: 12 * Math.PI / 180, damageMultiplier: 0.5, speed: 760 },
      skillCount: 3,
      skillDecisionDelay: 2,
      skillPool: ["volley", "bombard", "charge", "laser", "emergencyShield"],
      skills: {
        volley: {
          id: "volley", label: "震荡齐射", cooldown: 12, warning: 1.2,
          waves: 3, bulletsPerWave: 7, halfSpreadRadians: 35 * Math.PI / 180,
          damageMultiplier: 0.35, speed: 608, waveInterval: 0.35
        },
        bombard: {
          id: "bombard", label: "锁定轰炸", cooldown: 16, warning: 1.2,
          markRadius: 90, barrageWindow: 1.5, shellCount: 3, scatterRadius: 120,
          explosionRadius: 80, damageMultiplier: 1.25, projectileSpeed: 608
        },
        charge: {
          id: "charge", label: "重装冲撞", cooldown: 12, warning: 1,
          speedMultiplier: 3, distance: 380, damageMultiplier: 1.5,
          knockbackDistance: 90, recovery: 1
        },
        laser: {
          id: "laser", label: "轨道激光", cooldown: 20, warning: 1.5,
          length: 900, width: 24, duration: 0.7, damageMultiplier: 1.8
        },
        emergencyShield: {
          id: "emergencyShield", label: "应急护盾", cooldown: 24, warning: 1,
          shieldGain: 1
        }
      }
    },
    // ------------------------------------------------------------------ M2 环境机关 / 能量罐
    // 开工单 §4.4/§4.5/§10 的机关数值大多仍是提案或待定。下面所有机关的具体伤害/HP/周期
    // 都是“可运行的暂定值”，统一标 provisional:true；确认后只改本表，不改机关逻辑。
    energyCans: {
      countPerLevel: 2,
      maxActive: 2,
      respawnInterval: 18,
      health: 40,
      size: 44,
      score: 1,
      energyGain: 20,
      avoidPlayerRadius: 360,
      avoidEnemyRadius: 180,
      avoidAnchorRadius: 240,
      minSpacing: 140,
      maxSpawnAttempts: 160,
      provisional: true
    },
    trapPlacement: {
      avoidAnchorRadius: 230,
      avoidBossArenaRadius: 260,
      minSpacing: 92,
      maxAttempts: 240
    },
    traps: {
      // ---- 未来科技 ----
      electromagneticField: {
        id: "electromagneticField", label: "电磁场", environmentId: "futureTech",
        destructible: false, radius: 110, cycle: 5, warning: 1, active: 1.2,
        tickInterval: 0.25, damagePerTick: 2, electromagnetic: true, dot: true, provisional: true
      },
      electromagneticBarrier: {
        id: "electromagneticBarrier", label: "电磁栏杆", environmentId: "futureTech",
        destructible: true, pillarHealth: 180, pillarRadius: 18, halfLength: 60,
        tickInterval: 0.25, damagePerTick: 2, electromagnetic: true, dot: true, provisional: true
      },
      highVoltageCapacitor: {
        id: "highVoltageCapacitor", label: "高压电容箱", environmentId: "futureTech",
        destructible: true, health: 120, hitRadius: 24, effectRadius: 150,
        enemyDamage: 60, playerDamage: 20, enemyStun: 3, playerStun: 1.5,
        shortCircuit: 5, electromagnetic: true, provisional: true
      },
      proximityMine: {
        id: "proximityMine", label: "感应地雷", environmentId: "futureTech",
        destructible: true, health: 40, hitRadius: 16, triggerRadius: 70,
        warning: 0.8, explosionRadius: 100, damage: 30, provisional: true
      },
      magneticConveyor: {
        id: "magneticConveyor", label: "磁力传送带", environmentId: "futureTech",
        destructible: true, health: 80, hitRadius: 18, length: 120, width: 60,
        tankPushSpeed: 45, bulletPushSpeed: 120, provisional: true
      },
      droneStation: {
        id: "droneStation", label: "无人机站点", environmentId: "futureTech",
        destructible: true, health: 120, hitRadius: 28, spawnInterval: 10,
        maxDrones: 3, droneHealth: 1, droneRadius: 14, droneSpeed: 100,
        droneFireInterval: 2, droneRange: 420, droneBulletDamage: 5, droneBulletSpeed: 400,
        droneOrbitRadius: 90, scoreReward: 4, energyReward: 12, provisional: true
      },

      // ---- 古老遗迹（§4.4 提案数值，显式暂定） ----
      fallingTile: {
        id: "fallingTile", label: "陷落地砖", environmentId: "ancientRuins",
        destructible: false, radius: 30, warning: 0.6, recover: 8,
        damagePercent: 0.2, slowMultiplier: 0.6, slowDuration: 2, provisional: true
      },
      poisonArrowWall: {
        id: "poisonArrowWall", label: "毒箭墙", environmentId: "ancientRuins",
        destructible: true, health: 120, hitRadius: 22, laneHalfWidth: 45, range: 650,
        cooldown: 2.5, arrowSpeed: 520, initialDamagePercent: 0.08,
        poisonDuration: 3, poisonTickPercent: 0.02, provisional: true
      },
      stonePendulum: {
        id: "stonePendulum", label: "石摆锤", environmentId: "ancientRuins",
        destructible: true, health: 160, hitRadius: 22, armLength: 90, period: 2.4,
        amplitude: 1.0, centerAngle: Math.PI / 2, headRadius: 24,
        damagePercent: 0.18, knockback: 90, hitCooldown: 0.8, provisional: true
      },
      rollingStone: {
        id: "rollingStone", label: "滚石机关", environmentId: "ancientRuins",
        destructible: true, health: 80, hitRadius: 26, triggerRadius: 36,
        warning: 0.7, speed: 260, travelDistance: 360, reset: 8,
        damagePercent: 0.25, knockback: 100, provisional: true
      },
      sacredBrazier: {
        id: "sacredBrazier", label: "圣火盆", environmentId: "ancientRuins",
        destructible: true, health: 80, hitRadius: 22, radius: 90,
        tickInterval: 0.5, damagePercent: 0.04, dot: true, provisional: true
      },
      sacrificeAltar: {
        id: "sacrificeAltar", label: "献祭祭坛", environmentId: "ancientRuins",
        destructible: false, radius: 34, chargeTime: 0.5,
        healthCostPercent: 0.15, energyGain: 15, provisional: true
      },
      resurrectionAltar: {
        id: "resurrectionAltar", label: "复活祭坛", environmentId: "ancientRuins",
        destructible: true, health: 160, hitRadius: 26, radius: 180,
        interval: 10, healPercent: 0.04, provisional: true
      },
      sarcophagus: {
        id: "sarcophagus", label: "石棺", environmentId: "ancientRuins",
        destructible: true, health: 120, hitRadius: 26, radius: 180,
        delay: 1, reviveHealthPercent: 0.5, shieldGain: 1, provisional: true
      },
      quicksand: {
        id: "quicksand", label: "流沙坑", environmentId: "ancientRuins",
        destructible: false, radius: 90, slowMultiplier: 0.6, pullSpeed: 70, provisional: true
      },

      // ---- 阴暗地道 ----
      spikeTrap: {
        id: "spikeTrap", label: "地刺", environmentId: "darkTunnel",
        destructible: false, radius: 48, cycle: 4, warning: 0.5, active: 0.7,
        damagePercent: 0.2, provisional: true
      },
      gasBarrel: {
        id: "gasBarrel", label: "瓦斯桶", environmentId: "darkTunnel",
        destructible: true, health: 60, hitRadius: 22, explosionRadius: 120,
        playerDamagePercent: 0.25, enemyDamage: 60, provisional: true
      },

      // ---- 禁区密所 ----
      poisonPool: {
        id: "poisonPool", label: "毒液池", environmentId: "forbiddenLab",
        destructible: false, radius: 90, tickInterval: 0.5, damagePercent: 0.02, dot: true, provisional: true
      },
      acidDrip: {
        id: "acidDrip", label: "酸液滴落", environmentId: "forbiddenLab",
        destructible: false, radius: 45, cycle: 3.5, warning: 0.8,
        damagePercent: 0.15, dot: true, provisional: true
      },
      gasVent: {
        id: "gasVent", label: "毒气喷口", environmentId: "forbiddenLab",
        destructible: false, radius: 100, cycle: 5, warning: 0.7, active: 2,
        tickInterval: 0.5, damagePercent: 0.02, dot: true, provisional: true
      },
      explosiveBarrel: {
        id: "explosiveBarrel", label: "化学爆炸桶", environmentId: "forbiddenLab",
        destructible: true, health: 60, hitRadius: 22, explosionRadius: 130,
        playerDamagePercent: 0.25, enemyDamage: 80, provisional: true
      },

      // ---- 云端海洋 ----
      thunderCloud: {
        id: "thunderCloud", label: "雷云", environmentId: "cloudOcean",
        destructible: false, radius: 80, cycle: 6, warning: 1,
        damagePercent: 0.25, damagesEnemies: true, removedByParadise: true, provisional: true
      },
      whirlpool: {
        id: "whirlpool", label: "漩涡", environmentId: "cloudOcean",
        destructible: false, radius: 100, pullSpeed: 55, slowMultiplier: 0.75,
        removedByParadise: true, provisional: true
      },
      windZone: {
        id: "windZone", label: "狂风带", environmentId: "cloudOcean",
        destructible: false, length: 160, width: 70, tankPushSpeed: 35, bulletPushSpeed: 80, provisional: true
      },

      // ---- 寒霜前哨 ----
      icePatch: {
        id: "icePatch", label: "冰面", environmentId: "frostOutpost",
        destructible: false, radius: 90, turnSlowMultiplier: 0.4, provisional: true
      },
      icicle: {
        id: "icicle", label: "落冰", environmentId: "frostOutpost",
        destructible: false, radius: 48, cycle: 4, warning: 0.75,
        damagePercent: 0.18, provisional: true
      },
      heater: {
        id: "heater", label: "取暖器", environmentId: "frostOutpost",
        destructible: true, health: 100, hitRadius: 22, radius: 140, provisional: true
      }
    },
    environmentTrapPools: {
      futureTech: [
        { type: "electromagneticField", count: 2 },
        { type: "electromagneticBarrier", count: 1 },
        { type: "highVoltageCapacitor", count: 1 },
        { type: "proximityMine", count: 2 },
        { type: "magneticConveyor", count: 1 },
        { type: "droneStation", count: 1 }
      ],
      ancientRuins: [
        { type: "fallingTile", count: 3 },
        { type: "poisonArrowWall", count: 1 },
        { type: "stonePendulum", count: 1 },
        { type: "rollingStone", count: 1 },
        { type: "sacredBrazier", count: 1 },
        { type: "sacrificeAltar", count: 1 },
        { type: "resurrectionAltar", count: 1 },
        { type: "sarcophagus", count: 1 },
        { type: "quicksand", count: 1 }
      ],
      darkTunnel: [
        { type: "spikeTrap", count: 3 },
        { type: "gasBarrel", count: 2 }
      ],
      forbiddenLab: [
        { type: "poisonPool", count: 2 },
        { type: "acidDrip", count: 2 },
        { type: "gasVent", count: 1 },
        { type: "explosiveBarrel", count: 2 }
      ],
      cloudOcean: [
        { type: "thunderCloud", count: 2 },
        { type: "whirlpool", count: 1 },
        { type: "windZone", count: 1 }
      ],
      frostOutpost: [
        { type: "icePatch", count: 3 },
        { type: "icicle", count: 2 },
        { type: "heater", count: 1 }
      ]
    },
    // 环境精英 2 个占位变体 + 1 个环境 BOSS 占位；名字/专属技能/词条仍待用户给，
    // M2 只提供稳定 id/字段，不伪造未确认的专属技能数值。
    environmentVariants: {
      futureTech: {
        eliteVariants: [
          { id: "futureTech.elite.arc", label: "电磁精英（占位）", status: "placeholder", activeSkill: null, affix: null },
          { id: "futureTech.elite.overload", label: "过载精英（占位）", status: "placeholder", activeSkill: null, affix: null }
        ],
        boss: { id: "futureTech.boss", label: "未来科技环境 BOSS（占位）", status: "placeholder", activeSkill: null, affixes: [] }
      },
      ancientRuins: {
        eliteVariants: [
          { id: "ancientRuins.elite.venom", label: "毒祭精英（占位）", status: "placeholder", activeSkill: null, affix: null },
          { id: "ancientRuins.elite.stone", label: "石卫精英（占位）", status: "placeholder", activeSkill: null, affix: null }
        ],
        boss: { id: "ancientRuins.boss", label: "古老遗迹环境 BOSS（占位）", status: "placeholder", activeSkill: null, affixes: [] }
      },
      darkTunnel: {
        eliteVariants: [
          { id: "darkTunnel.elite.ambush", label: "伏击精英（占位）", status: "placeholder", activeSkill: null, affix: null },
          { id: "darkTunnel.elite.gas", label: "瓦斯精英（占位）", status: "placeholder", activeSkill: null, affix: null }
        ],
        boss: { id: "darkTunnel.boss", label: "阴暗地道环境 BOSS（占位）", status: "placeholder", activeSkill: null, affixes: [] }
      },
      forbiddenLab: {
        eliteVariants: [
          { id: "forbiddenLab.elite.toxin", label: "剧毒精英（占位）", status: "placeholder", activeSkill: null, affix: null },
          { id: "forbiddenLab.elite.acid", label: "酸蚀精英（占位）", status: "placeholder", activeSkill: null, affix: null }
        ],
        boss: { id: "forbiddenLab.boss", label: "禁区密所环境 BOSS（占位）", status: "placeholder", activeSkill: null, affixes: [] }
      },
      cloudOcean: {
        eliteVariants: [
          { id: "cloudOcean.elite.storm", label: "雷暴精英（占位）", status: "placeholder", activeSkill: null, affix: null },
          { id: "cloudOcean.elite.gale", label: "疾风精英（占位）", status: "placeholder", activeSkill: null, affix: null }
        ],
        boss: { id: "cloudOcean.boss", label: "云端海洋环境 BOSS（占位）", status: "placeholder", activeSkill: null, affixes: [] }
      },
      frostOutpost: {
        eliteVariants: [
          { id: "frostOutpost.elite.frost", label: "霜甲精英（占位）", status: "placeholder", activeSkill: null, affix: null },
          { id: "frostOutpost.elite.ice", label: "冰锥精英（占位）", status: "placeholder", activeSkill: null, affix: null }
        ],
        boss: { id: "frostOutpost.boss", label: "寒霜前哨环境 BOSS（占位）", status: "placeholder", activeSkill: null, affixes: [] }
      }
    },
    // ------------------------------------------------------------------ M3 经济 / 改装 / 皮肤 / 排行榜 mock
    // 开工单 §5.3–§5.5 中仍待定的数值（改装树/价格、皮肤加成、排行榜细节）同样是显式暂定。
    economy: {
      storageKey: "xpz-tank-rework-economy",
      leaderboardStorageKey: "xpz-tank-leaderboard-mock",
      idle: {
        maxHours: 8,
        partsPerCycle: 24,
        upgradeHoursPerLevel: 2,
        upgradePartsPerLevel: 6,
        maxUpgradeLevel: 4,
        upgradeBaseCost: 1200,
        upgradeCostStep: 800,
        claimMode: "manual",
        provisional: true
      },
      battleTime: {
        timezone: "Asia/Shanghai",
        daily: { intervalMinutes: 10, partsPerInterval: 2, maxMinutes: 60, maxParts: 12 },
        lifetime: {
          tiers: [
            { minutes: 60, parts: 5 },
            { minutes: 300, parts: 10 },
            { minutes: 720, parts: 15 },
            { minutes: 1440, parts: 20 }
          ],
          recurringMinutes: 720,
          recurringParts: 20
        },
        countStates: ["PLAYING"],
        countModes: ["normal", "challenge", "endless", "brave", "blast"],
        claimMode: "manual",
        provisional: true
      },
      refit: {
        category: { id: "refit", label: "改装" },
        fieldSkill: {
          maxLevel: 5,
          unlockCost: 1200,
          upgradeBaseCost: 900,
          upgradeCostStep: 600,
          costReductionPerLevel: 2,
          provisional: true,
          levelBonuses: {
            mechanicalAscension: { healRatioPerLevel: 0.02, attackMultiplierPerLevel: 0.02, moveSpeedMultiplierPerLevel: 0.02, bulletSpeedMultiplierPerLevel: 0.02, attackSpeedMultiplierPerLevel: 0.02 },
            undyingTotem: { activeHealRatioPerLevel: 0.02, passiveReviveHealthRatioPerLevel: 0.03, passiveInvulnerablePerLevel: 0.25 },
            trumpCard: { slashDamageRatioPerLevel: 0.01, domainDurationPerLevel: 2 },
            voodooBullet: { drainReductionPerLevel: 0.15 },
            paradiseMade: { durationPerLevel: 1, teleportCooldownReductionPerLevel: 0.1 },
            bitterWinter: {}
          }
        }
      },
      leaderboard: {
        mode: "endless",
        maxScore: 100000000,
        submitCooldownMs: 10000,
        pollIntervalMs: 12000,
        topLimit: 20,
        mockBotCount: 12,
        nicknameMaxLength: 12,
        // M4：留空端点时继续用上面的 localStorage mock；填 Worker origin 后走全服榜。
        remote: {
          defaultEndpoint: "",
          endpointStorageKey: "xpz-tank-leaderboard-endpoint",
          storageKey: "xpz-tank-leaderboard-remote",
          metaName: "steel-leaderboard-endpoint",
          timeoutMs: 6000
        },
        // 每日战报广场：沿用现有 playerId/nickname；社交数据只走 Worker + D1。
        // 管理员口令只放 Worker secret（ADMIN_TOKEN）与浏览器 sessionStorage，不进远程缓存。
        plaza: {
          entryLimit: 30,
          maxEntryLimit: 100,
          historyDays: 14,
          sortModes: ["rank", "likes", "new"],
          commentMaxLength: 120,
          commentLimit: 100,
          commentCooldownMs: 5000,
          announcementMaxLength: 500,
          announcementLimit: 20,
          adminSessionStorageKey: "xpz-tank-plaza-admin-token"
        },
        dailyRewards: [
          { minRank: 1, maxRank: 1, parts: 100, effect: "shopFullUnlock", label: "商店暂时全解锁" },
          { minRank: 2, maxRank: 2, parts: 90, effect: "purchaseCards5", label: "5 张临时商品购买卡" },
          { minRank: 3, maxRank: 3, parts: 80, effect: "purchaseCards3", label: "3 张临时商品购买卡" },
          { minRank: 4, maxRank: 10, parts: 60, effect: "purchaseCards1", label: "1 张临时商品购买卡" },
          { minRank: 11, maxRank: 30, parts: 50, effect: "frenzyNextBattle", label: "次日单次对局狂暴效果" },
          { minRank: 31, maxRank: 100, parts: 30, effect: null, label: "" },
          { minRank: 101, maxRank: 500, parts: 10, effect: null, label: "" },
          { minRank: 501, maxRank: 1000, parts: 5, effect: null, label: "" }
        ],
        provisional: true
      }
    },
    // 坦克是角色；旧 8 款皮肤暂映射到两个角色。旧 equippedSkin 迁移规则：
    // futureTech/silverTank/lavaCore → prototype；default/red/yellow/blue/green → standard。
    characters: [
      { id: "standard", label: "标准型", description: "经典车体；红/黄/蓝/绿涂装属于该角色。", skins: ["default", "red", "yellow", "blue", "green"] },
      { id: "prototype", label: "原型车", description: "高级车体；未来科技、银色战车、熔岩核心属于该角色。", skins: ["default", "futureTech", "silverTank", "lavaCore"] }
    ],
    // 皮肤只能加纯数值，不加机制。具体数值待用户确认，当前全部为 0，结构已接通。
    skinBonuses: {
      default: { healthPct: 0, damagePct: 0, speedPct: 0, pending: true },
      red: { healthPct: 0, damagePct: 0, speedPct: 0, pending: true },
      yellow: { healthPct: 0, damagePct: 0, speedPct: 0, pending: true },
      blue: { healthPct: 0, damagePct: 0, speedPct: 0, pending: true },
      green: { healthPct: 0, damagePct: 0, speedPct: 0, pending: true },
      futureTech: { healthPct: 0, damagePct: 0, speedPct: 0, pending: true },
      silverTank: { healthPct: 0, damagePct: 0, speedPct: 0, pending: true },
      lavaCore: { healthPct: 0, damagePct: 0, speedPct: 0, pending: true }
    },
    contracts: {
      stealth: {
        id: "stealth", label: "潜入契约", legacyName: "普通契约",
        deathRetainsEarnedParts: true, usesUnderlyingModeRules: true
      },
      blast: {
        id: "blast", label: "爆破契约",
        scoreDivisor: 100, baseLevelParts: false, onlyExtractAfterEnvironment: true,
        deathLosesRunRewards: true
      }
    },
    parts: {
      normal: { victoryBase: 3, scoreDivisor: 10 },
      challenge: { stageRewards: [10, 50, 240] },
      brave: { firstStageReward: 5, incrementPerStage: 1 },
      endless: { stageClearReward: 1, environmentClearReward: 5, scoreDivisor: 200, doubleScoreAfterEnvironment: true },
      blast: { scoreDivisor: 100 },
      online: { scoreDivisor: 10 }
    },
    // 开工单里仍标为待定、但 M1 必须有可运行行为的地方；后续用户拍板后只改这里。
    provisional: [
      "无尽六环境顺序暂按环境表顺序循环；挑战每关随机且暂允许重复。",
      "无尽分数/200 暂在整轮结束或主动撤离时按当前累计分数结算；每环境末关通过时先翻倍分数。",
      "挑战失败暂不发放已通过关的零件；潜入契约失败时保留已通过关的奖励。",
      "受击 +2% 暂计敌方子弹、BOSS/精英直接攻击，不计火焰/毒等持续伤害。",
      "爆破契约暂只结算分数/100，死亡丢失本局暂存；撤离后不再继续。",
      "BOSS 轰炸每波间隔、精英分裂弹全局预算、斩杀范围等未逐条确认的内部常量见本表。",
      "M2 全部机关/陷阱的 HP、伤害、周期、半径、击退/减速/传送数值均为可运行暂定值，逐项标在 traps.*.provisional；§4.4 提案数值与 §4.5 方向尚未逐条确认。",
      "能量罐暂定每关初始 2 个、最多 2 个、击破后 18s 刷新、HP 40、体积 44；§4.3 无人机站点 HP120/每10s一只/最多3只/无人机5伤害为暂定。",
      "环境精英每环境 2 个占位变体、BOSS 1 个占位；专属技能与词条尚未给值，当前共用 M1 底盘并带 variantId，不伪造专属效果。",
      "天堂制造仅移除雷云与漩涡；其余环境陷阱翻转为待定，当前不变。寒霜取暖器保护半径 140、HP100 为暂定。",
      "M3 挂机暂定手动领取、离线也累计、8h/24 零件、4 级后勤扩容每级 +2h/+6 零件；每日/累计战斗时长暂只计 PLAYING 状态的所有单机/爆破/联机模式并手动领取，按 Asia/Shanghai 00:00 重置日数据。",
      "M3 坦克改装暂为 6 个场地技能解锁/升至5级 + 后勤扩容；解锁1200、升级900起每级+600、技能每级耗能-2；技能等级数值加成为暂定。",
      "M3 皮肤映射暂为 standard（默认/红黄蓝绿）与 prototype（默认/未来科技/银色战车/熔岩核心）；皮肤数值加成全部暂为 0，仅接通纯数值倍率结构。",
      "M3 排行榜暂为本地 mock：只收无尽模式每日最高分、10s提交冷却、12个本地种子机器人、每日奖励按名次表发放零件并记录次日效果字段；全解锁/购买卡/狂暴效果的具体消费语义仍待确认。",
      "M4 排行榜后端为 Cloudflare Worker + D1 + Cron（2026-12-22 已真实部署到自定义域名 sj-leaderboard.quietwater-ds.xyz，远程应用 0001+0002 迁移；index.html 端点已填并同步发布包，但 GitHub Pages 尚未推送）；未配置 remote 端点时默认仍走本地 mock。服务端只做基础限制（无尽/分数上限/10s提交冷却/昵称过滤），客户端上报分数仍可伪造；服务端领取只发每日奖励记录，次日效果消费语义仍未接。",
      "M4 每日战报广场按 2026-12-22 用户拍板：沿用现有 playerId/nickname 与 Worker+D1 分数权威，新增每日历史战报卡（含可选上报的最高关卡）、点赞、120 字评论、管理员公告/置顶、评论屏蔽/恢复/删除。管理员口令仅通过 Worker secret ADMIN_TOKEN 配置；评论治理是违禁词/5s 冷却/管理员人工处理的轻量方案，不是实名认证或完备反作弊；2026-12-22 已完成真实部署与端点 smoke。"
    ]
  };

  return deepFreeze(config);
}));
