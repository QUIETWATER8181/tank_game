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
      // 2026-12-22 定稿（B1）：只计敌方子弹 + BOSS/精英直接攻击，持续伤害不计。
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
    // 2026-12-25：无尽基地实体。hp = 500 + 无尽关数 × 60；普通守卫上限只算基地自己产生的敌坦。
    enemyBase: {
      healthBase: 500,
      healthPerLevel: 60,
      radius: 36,
      spawnInterval: 10,
      maxOwnedNormals: 2,
      initialGuardCount: 1,
      // 2026-12-25 晚：基地由「一座建筑」升级为「一座由许多模块堆砌的大要塞」，
      // 外围布置 2 名常驻守军（不占基地自产普通上限）与 2 个环境专属防御机关。
      garrisonCount: 2,
      garrisonRole: "baseGarrison",
      garrisonOffsets: [{ dx: -150, dy: 112 }, { dx: 150, dy: 112 }],
      baseDefenseTraps: {
        futureTech: ["proximityMine", "proximityMine"],
        ancientRuins: ["fallingTile", "fallingTile"],
        darkTunnel: ["spikeTrap", "spikeTrap"],
        forbiddenLab: ["acidDrip", "acidDrip"],
        cloudOcean: ["whirlpool", "whirlpool"],
        frostOutpost: ["icePatch", "icePatch"]
      },
      baseDefenseTrapOffsets: [{ dx: -78, dy: 138 }, { dx: 78, dy: 138 }],
      destroyScore: 100,
      spawnRoles: ["baseGuard", "baseMinion"],
      turretSpawnEntry: "spawnEndlessBaseTurret",
      turretWeaponCycle: ["bullet", "bomb", "mortar"]
    },
    // 2026-12-25 M1：未来科技无尽攻城城堡。数值是《关卡改造计划 v1》的建议起点，
    // 与旧 enemyBase 的灰盒 / 单点实现分开；其它环境在 M3 前继续走旧 enemyBase。
    // 2026-12-25 深夜阵地放大（用户反馈「阵地太小、敌人太密集」）：
    // 外框 840×600 → 1120×930，净空 1080×840 → 1320×1020；南面改为阶梯形（西南角被
    // east-inner 路线与 (4710,1830) 敌军出生点顶住，只能向东、向南扩），内院落点全部重排，
    // 任意两个活动单位间距 ≥90px。胜利条件 / +100 / 出兵周期 / 上限 2 / 机关数值均未动。
    siege: {
      enabledEnvironments: ["futureTech", "ancientRuins", "darkTunnel", "forbiddenLab", "cloudOcean", "frostOutpost"],
      anchor: { x: 5310, y: 1530, column: 88, row: 25 },
      bounds: { x: 4890, y: 1185, width: 1120, height: 930 },
      reserve: { x: 4800, y: 1140, width: 1320, height: 1020 },
      reserveCells: { left: 80, top: 19, right: 101, bottom: 35 },
      // 内院地面（L 形）：北殿 + 东南扩展院；仅供 siege-art 画地台，不参与规则。
      court: [
        { x: 4920, y: 1215, width: 1060, height: 585 },
        { x: 5350, y: 1800, width: 630, height: 285 }
      ],
      walls: [
        { id: "wallTop", x: 5450, y: 1200, width: 1120, height: 30 },
        { id: "wallLeftUpper", x: 4905, y: 1315, width: 30, height: 200 },
        { id: "wallLeftLower", x: 4905, y: 1687.5, width: 30, height: 285 },
        { id: "wallBottomWestA", x: 4990, y: 1815, width: 140, height: 30 },
        { id: "wallBottomWestB", x: 5240, y: 1815, width: 160, height: 30 },
        { id: "wallStep", x: 5335, y: 1965, width: 30, height: 300 },
        { id: "wallBottomEast", x: 5665, y: 2100, width: 630, height: 30 },
        { id: "wallRight", x: 5995, y: 1665, width: 30, height: 900 }
      ],
      core: { x: 5450, y: 1390, width: 150, height: 140 },
      gate: { x: 5110, y: 1815, width: 100, height: 30, health: 360, openDuration: 1.5 },
      breach: { x: 4905, y: 1480, width: 30, height: 130, health: 240 },
      winch: { x: 6060, y: 1500, width: 44, height: 34, health: 90 },
      pylon: { x: 5650, y: 1560, width: 50, height: 60, health: 180 },
      repairBeacon: { x: 5040, y: 1560, width: 50, height: 40, health: 120, interval: 1, healAmount: 12 },
      turrets: [
        { id: "gateLeft", label: "左门炮塔", x: 4995, y: 1868, radius: 20, weapon: "bullet" },
        { id: "gateRight", label: "右门炮塔", x: 5225, y: 1868, radius: 20, weapon: "bullet" },
        { id: "inner", label: "内院炮塔", x: 5450, y: 1650, radius: 22, weaponCycle: ["bullet", "bomb", "mortar"] }
      ],
      garrisonPoints: [{ x: 5150, y: 1620 }, { x: 5750, y: 1620 }],
      spawnPoints: [{ x: 4960, y: 1920 }, { x: 5040, y: 1920 }, { x: 5120, y: 1920 }, { x: 5200, y: 1920 }],
      alarmSpawnPoints: [{ x: 5330, y: 1470 }, { x: 5570, y: 1470 }],
      engineerSpawnPoints: [{ x: 5330, y: 1290 }, { x: 5570, y: 1290 }],
      alarm: { delay: 1, count: 2 },
      baseDefenseTrapSites: [{ x: 5060, y: 1878 }, { x: 5110, y: 1725 }],
      // 2026-12-28 夜班：其余五环境的基地防御机关体型差异大（漩涡 / 冰面 / 地刺 / 陷落地砖），
      // 门左落点会压到左门炮塔基座；仅对非未来科技使用按环境覆盖，未来科技坐标保持不变。
      baseDefenseSitesByEnv: {
        ancientRuins: [{ x: 5110, y: 1905 }, { x: 5110, y: 1725 }],
        darkTunnel: [{ x: 5110, y: 1905 }, { x: 5110, y: 1725 }],
        forbiddenLab: [{ x: 5110, y: 1905 }, { x: 5110, y: 1725 }],
        cloudOcean: [{ x: 5110, y: 1905 }, { x: 5110, y: 1725 }],
        frostOutpost: [{ x: 5110, y: 1905 }, { x: 5110, y: 1725 }]
      },
      secondLayerSites: {
        west: { x: 5020, y: 1420 },
        center: { x: 5400, y: 1600 },
        east: { x: 5800, y: 1720 }
      },
      // 大体型 / 高机关避开内院炮塔、核心与信标；只覆盖指定环境，未来科技落点不动。
      secondLayerSitesByEnv: {
        ancientRuins: { center: { x: 5320, y: 1530 } },
        darkTunnel: { center: { x: 5320, y: 1540 } },
        forbiddenLab: { west: { x: 5020, y: 1370 }, center: { x: 5280, y: 1530 } },
        cloudOcean: { center: { x: 5320, y: 1540 } },
        frostOutpost: { center: { x: 5320, y: 1540 } }
      },
      trapSchedule: {
        futureTech: [
          { type: "highVoltageCapacitor", site: "west", minStage: 1 },
          { type: "electromagneticField", site: "center", minStage: 3, powerRequired: true },
          { type: "droneStation", site: "east", minStage: 5, powerRequired: true }
        ],
        darkTunnel: [
          { type: "gasBarrel", site: "west", minStage: 1 },
          { type: "spikeTrap", site: "center", minStage: 3 },
          { type: "gasBarrel", site: "east", minStage: 5 }
        ],
        cloudOcean: [
          { type: "windZone", site: "west", minStage: 1 },
          { type: "thunderCloud", site: "center", minStage: 3 },
          { type: "whirlpool", site: "east", minStage: 5 }
        ],
        frostOutpost: [
          { type: "icicle", site: "west", minStage: 1 },
          { type: "heater", site: "center", minStage: 3 },
          { type: "icePatch", site: "east", minStage: 5 }
        ],
        forbiddenLab: [
          { type: "gasVent", site: "west", minStage: 1 },
          { type: "poisonPool", site: "center", minStage: 3 },
          { type: "explosiveBarrel", site: "east", minStage: 5 }
        ],
        ancientRuins: [
          { type: "poisonArrowWall", site: "west", minStage: 1 },
          { type: "stonePendulum", site: "center", minStage: 3 },
          { type: "sacredBrazier", site: "east", minStage: 5 }
        ]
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
      // 2026-12-25：不再走旧 15% 随机生成；无尽改由 spawnEndlessBaseTurret 明确生成，每基地一座。
      autoSpawn: "explicit",
      spawnEntry: "spawnEndlessBaseTurret",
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
        // 单精英上限（开工单 §2.6）；全局预算为 2026-12-22 定稿值（B13），超出移除最早。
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
    // 2026-12-22 用户按《docs/待定项决策清单.md》确认「全部按推荐」：下面所有机关 / 能量罐数值
    // 定稿（B7–B12）。改数值只改本表，不改机关逻辑。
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
    },
  trapPlacement: {
    avoidAnchorRadius: 230,
    avoidBossArenaRadius: 260,
    minSpacing: 92,
    maxAttempts: 240,
    // 2026-12-29 方案 A：仅无尽模式增加全图随机机关数量，仍只出本环境机关。
    // 基础额外 +4，每深入一层 +2，上限 +12；不修改任何单个机关的规则 / 数值。
    randomTrapScaling: {
      enabled: true,
      baseExtra: 4,
      extraPerLayer: 2,
      maxExtra: 12
    }
  },
    traps: {
      // ---- 未来科技 ----
      electromagneticField: {
        id: "electromagneticField", label: "电磁场", environmentId: "futureTech",
        destructible: false, radius: 110, cycle: 5, warning: 1, active: 1.2,
        tickInterval: 0.25, damagePerTick: 2, electromagnetic: true, dot: true
      },
      electromagneticBarrier: {
        id: "electromagneticBarrier", label: "电磁栏杆", environmentId: "futureTech",
        destructible: true, pillarHealth: 180, pillarRadius: 18, halfLength: 60,
        tickInterval: 0.25, damagePerTick: 2, electromagnetic: true, dot: true
      },
      highVoltageCapacitor: {
        id: "highVoltageCapacitor", label: "高压电容箱", environmentId: "futureTech",
        destructible: true, health: 120, hitRadius: 40, effectRadius: 150,
        enemyDamage: 60, playerDamage: 20, enemyStun: 3, playerStun: 1.5,
        shortCircuit: 5, electromagnetic: true
      },
      proximityMine: {
        id: "proximityMine", label: "感应地雷", environmentId: "futureTech",
        destructible: true, health: 40, hitRadius: 30, triggerRadius: 70,
        warning: 0.8, explosionRadius: 100, damage: 30
      },
      magneticConveyor: {
        id: "magneticConveyor", label: "磁力传送带", environmentId: "futureTech",
        destructible: true, health: 80, hitRadius: 18, length: 120, width: 60,
        tankPushSpeed: 45, bulletPushSpeed: 120
      },
      droneStation: {
        id: "droneStation", label: "无人机站点", environmentId: "futureTech",
        destructible: true, health: 120, hitRadius: 40, spawnInterval: 10,
        maxDrones: 3, droneHealth: 1, droneRadius: 14, droneSpeed: 100,
        droneFireInterval: 2, droneRange: 420, droneBulletDamage: 5, droneBulletSpeed: 400,
        droneOrbitRadius: 90, scoreReward: 4, energyReward: 12
      },

      // ---- 古老遗迹（§4.4 数值，2026-12-22 定稿 B8） ----
      fallingTile: {
        id: "fallingTile", label: "陷落地砖", environmentId: "ancientRuins",
        destructible: false, radius: 30, warning: 0.6, recover: 8,
        damagePercent: 0.2, slowMultiplier: 0.6, slowDuration: 2
      },
      poisonArrowWall: {
        id: "poisonArrowWall", label: "毒箭墙", environmentId: "ancientRuins",
        destructible: true, health: 120, hitRadius: 30, laneHalfWidth: 45, range: 650,
        cooldown: 2.5, arrowSpeed: 520, initialDamagePercent: 0.08,
        poisonDuration: 3, poisonTickPercent: 0.02
      },
      stonePendulum: {
        id: "stonePendulum", label: "石摆锤", environmentId: "ancientRuins",
        destructible: true, health: 160, hitRadius: 24, armLength: 90, period: 2.4,
        amplitude: 1.0, centerAngle: Math.PI / 2, headRadius: 24,
        damagePercent: 0.18, knockback: 90, hitCooldown: 0.8
      },
      rollingStone: {
        id: "rollingStone", label: "滚石机关", environmentId: "ancientRuins",
        destructible: true, health: 80, hitRadius: 26, triggerRadius: 36,
        warning: 0.7, speed: 260, travelDistance: 360, reset: 8,
        damagePercent: 0.25, knockback: 100
      },
      sacredBrazier: {
        id: "sacredBrazier", label: "圣火盆", environmentId: "ancientRuins",
        destructible: true, health: 80, hitRadius: 30, radius: 90,
        tickInterval: 0.5, damagePercent: 0.04, dot: true
      },
      sacrificeAltar: {
        id: "sacrificeAltar", label: "献祭祭坛", environmentId: "ancientRuins",
        destructible: false, radius: 34, chargeTime: 0.5,
        healthCostPercent: 0.15, energyGain: 15
      },
      resurrectionAltar: {
        id: "resurrectionAltar", label: "复活祭坛", environmentId: "ancientRuins",
        destructible: true, health: 160, hitRadius: 34, radius: 180,
        interval: 10, healPercent: 0.04
      },
      sarcophagus: {
        id: "sarcophagus", label: "石棺", environmentId: "ancientRuins",
        destructible: true, health: 120, hitRadius: 32, radius: 180,
        delay: 1, reviveHealthPercent: 0.5, shieldGain: 1
      },
      quicksand: {
        id: "quicksand", label: "流沙坑", environmentId: "ancientRuins",
        destructible: false, radius: 90, slowMultiplier: 0.6, pullSpeed: 70
      },

      // ---- 阴暗地道 ----
      spikeTrap: {
        id: "spikeTrap", label: "地刺", environmentId: "darkTunnel",
        destructible: false, radius: 48, cycle: 4, warning: 0.5, active: 0.7,
        damagePercent: 0.2
      },
      gasBarrel: {
        id: "gasBarrel", label: "瓦斯桶", environmentId: "darkTunnel",
        destructible: true, health: 60, hitRadius: 26, explosionRadius: 120,
        playerDamagePercent: 0.25, enemyDamage: 60
      },

      // ---- 禁区密所 ----
      poisonPool: {
        id: "poisonPool", label: "毒液池", environmentId: "forbiddenLab",
        destructible: false, radius: 90, tickInterval: 0.5, damagePercent: 0.02, dot: true
      },
      acidDrip: {
        id: "acidDrip", label: "酸液滴落", environmentId: "forbiddenLab",
        destructible: false, radius: 45, cycle: 3.5, warning: 0.8,
        damagePercent: 0.15, dot: true
      },
      gasVent: {
        id: "gasVent", label: "毒气喷口", environmentId: "forbiddenLab",
        destructible: false, radius: 100, cycle: 5, warning: 0.7, active: 2,
        tickInterval: 0.5, damagePercent: 0.02, dot: true
      },
      explosiveBarrel: {
        id: "explosiveBarrel", label: "化学爆炸桶", environmentId: "forbiddenLab",
        destructible: true, health: 60, hitRadius: 26, explosionRadius: 130,
        playerDamagePercent: 0.25, enemyDamage: 80
      },

      // ---- 云端海洋 ----
      thunderCloud: {
        id: "thunderCloud", label: "雷云", environmentId: "cloudOcean",
        destructible: false, radius: 80, cycle: 6, warning: 1,
        damagePercent: 0.25, damagesEnemies: true, removedByParadise: true
      },
      whirlpool: {
        id: "whirlpool", label: "漩涡", environmentId: "cloudOcean",
        destructible: false, radius: 100, pullSpeed: 55, slowMultiplier: 0.75,
        removedByParadise: true
      },
      windZone: {
        id: "windZone", label: "狂风带", environmentId: "cloudOcean",
        destructible: false, length: 160, width: 70, tankPushSpeed: 35, bulletPushSpeed: 80
      },

      // ---- 寒霜前哨 ----
      icePatch: {
        id: "icePatch", label: "冰面", environmentId: "frostOutpost",
        destructible: false, radius: 90, turnSlowMultiplier: 0.4
      },
      icicle: {
        id: "icicle", label: "落冰", environmentId: "frostOutpost",
        destructible: false, radius: 48, cycle: 4, warning: 0.75,
        damagePercent: 0.18
      },
      heater: {
        id: "heater", label: "取暖器", environmentId: "frostOutpost",
        destructible: true, health: 100, hitRadius: 28, radius: 140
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
    // 2026-12-25：用户授权设计的 6×2 环境精英 + 6 环境 BOSS。
    // 所有数值集中在这里；activeSkill / affix / affixes 均为可运行定义，不再是 placeholder。
    // 仅 selectedMode === "endless" 时生成；普通 / 挑战 / 勇者 / 联机 / 爆破继续用通用单位。
    environmentVariants: {
      futureTech: {
        eliteVariants: [
          {
            id: "futureTech.elite.arc", label: "电弧精英", status: "active", color: "#5cecff",
            activeSkill: { id: "arcJump", type: "arcJump", label: "电弧跳跃", range: 180, damageRatio: 0.5, cooldown: 4 },
            affix: { id: "arcConductor", label: "电弧导体", description: "射击附带一次电弧跳跃；单人无第二目标时回跳原目标。" }
          },
          {
            id: "futureTech.elite.overload", label: "过载精英", status: "active", color: "#ff8a65",
            activeSkill: { id: "overloadCore", type: "overload", label: "过载核心", healthThreshold: 0.5, attackSpeedPct: 50 },
            affix: { id: "fragileCircuits", label: "脆弱电路", description: "生命低于 50% 时攻速 +50%，但受到伤害 +20%。", damageTakenPct: 20 }
          }
        ],
        boss: {
          id: "futureTech.boss", label: "天穹主机", status: "active", color: "#5cecff",
          activeSkill: { id: "futureTech.boss.skyStorm", label: "电磁风暴", type: "electromagneticStorm", cooldown: 14, warning: 1, circleCount: 2, radius: 150, duration: 3, tickInterval: 0.5, damage: 2, slowMultiplier: 0.8, slowDuration: 0.7, spreadDistance: 175 },
          affixes: [
            { id: "skyCore", label: "天穹反应炉", description: "专属主动技能与两枚通用 BOSS 技能共同轮转。" },
            { id: "overchargedPlating", label: "过载镀层", description: "保留通用 BOSS 三阶段与护盾框架。" }
          ],
          generalSkills: ["volley", "emergencyShield"]
        }
      },
      ancientRuins: {
        eliteVariants: [
          {
            id: "ancientRuins.elite.venom", label: "毒祭精英", status: "active", color: "#a7e05f",
            activeSkill: { id: "venomOnHit", type: "onHitPoison", label: "毒祭", duration: 3, damagePerSecond: 2, tickInterval: 1 },
            affix: { id: "venomTank", label: "毒祭油箱", description: "命中附加 3 秒毒，每秒 2 伤害。" }
          },
          {
            id: "ancientRuins.elite.stone", label: "石卫精英", status: "active", color: "#e2c282",
            activeSkill: { id: "stoneArmor", type: "passive", label: "石甲", maxDamagePerHit: 40 },
            affix: { id: "stoneArmor", label: "石甲", description: "每次受击最多损失 40 生命。", maxDamagePerHit: 40 }
          }
        ],
        boss: {
          id: "ancientRuins.boss", label: "遗迹巨像", status: "active", color: "#e2c282",
          activeSkill: { id: "ancientRuins.boss.rocks", label: "落石阵", type: "fallingRocks", cooldown: 15, warning: 1, count: 3, radius: 100, damage: 20, spreadRadius: 150 },
          affixes: [
            { id: "colossusCore", label: "巨像核心", description: "落石阵与两枚通用 BOSS 技能共同轮转。" },
            { id: "ancientPlating", label: "遗迹石板", description: "保留通用 BOSS 三阶段与护盾框架。" }
          ],
          generalSkills: ["bombard", "charge"]
        }
      },
      darkTunnel: {
        eliteVariants: [
          {
            id: "darkTunnel.elite.ambush", label: "伏击精英", status: "active", color: "#79d9d2",
            activeSkill: { id: "ambushCharge", type: "stealthCharge", label: "伏击冲锋", cooldown: 6, stealthDuration: 2, speedMultiplier: 1.8 },
            affix: { id: "ambushCloak", label: "暗影披风", description: "每 6 秒隐身 2 秒并冲锋，移速 ×1.8。" }
          },
          {
            id: "darkTunnel.elite.gas", label: "瓦斯精英", status: "active", color: "#b6e36d",
            activeSkill: { id: "deathGasCloud", type: "deathCloud", label: "死亡毒气", radius: 90, duration: 4, tickInterval: 0.5, damage: 2 },
            affix: { id: "gasCanisters", label: "双联瓦斯罐", description: "死亡留下 4 秒毒气云，每 0.5 秒 2 伤害。" }
          }
        ],
        boss: {
          id: "darkTunnel.boss", label: "掘进巨兽", status: "active", color: "#79d9d2",
          activeSkill: { id: "darkTunnel.boss.gas", label: "毒气喷发", type: "gasEruption", cooldown: 15, warning: 0.8, count: 3, radius: 95, duration: 4, tickInterval: 0.5, damage: 2, spreadRadius: 150 },
          affixes: [
            { id: "tunnelerCore", label: "掘进核心", description: "毒气喷发与两枚通用 BOSS 技能共同轮转。" },
            { id: "reinforcedTunnels", label: "加固地道", description: "保留通用 BOSS 三阶段与护盾框架。" }
          ],
          generalSkills: ["charge", "laser"]
        }
      },
      forbiddenLab: {
        eliteVariants: [
          {
            id: "forbiddenLab.elite.toxin", label: "剧毒精英", status: "active", color: "#a7f26b",
            activeSkill: { id: "toxinTrail", type: "poisonTrail", label: "剧毒轨迹", radius: 45, duration: 2, tickInterval: 0.5, damage: 2, dropInterval: 0.3 },
            affix: { id: "toxinTank", label: "毒液储罐", description: "移动留下 2 秒毒迹，每 0.5 秒 2 伤害。" }
          },
          {
            id: "forbiddenLab.elite.acid", label: "酸蚀精英", status: "active", color: "#d382ff",
            activeSkill: { id: "acidSlow", type: "onHitSlow", label: "酸蚀", slowMultiplier: 0.7, slowDuration: 2 },
            affix: { id: "acidNozzle", label: "酸液喷嘴", description: "命中使玩家移速 -30%，持续 2 秒。" }
          }
        ],
        boss: {
          id: "forbiddenLab.boss", label: "酸蚀母体", status: "active", color: "#a7f26b",
          activeSkill: { id: "forbiddenLab.boss.acid", label: "酸液弹幕", type: "acidBarrage", cooldown: 13, warning: 0.8, count: 5, halfSpreadRadians: 30 * Math.PI / 180, damage: 12, speed: 430, bulletRadius: 8, slowMultiplier: 0.75, slowDuration: 2 },
          affixes: [
            { id: "acidMotherCore", label: "酸蚀母巢", description: "酸液弹幕与两枚通用 BOSS 技能共同轮转。" },
            { id: "corrosivePlating", label: "腐蚀装甲", description: "保留通用 BOSS 三阶段与护盾框架。" }
          ],
          generalSkills: ["bombard", "volley"]
        }
      },
      cloudOcean: {
        eliteVariants: [
          {
            id: "cloudOcean.elite.storm", label: "雷暴精英", status: "active", color: "#ffe28a",
            activeSkill: { id: "stormStrike", type: "lightningStrike", label: "雷暴落雷", cooldown: 5, warning: 1, radius: 80, damage: 15 },
            affix: { id: "stormAntenna", label: "引雷天线", description: "每 5 秒在玩家位置预警 1 秒，落雷半径 80，造成 15 伤害。" }
          },
          {
            id: "cloudOcean.elite.gale", label: "疾风精英", status: "active", color: "#78dcff",
            activeSkill: { id: "galeGust", type: "onHitKnockback", label: "疾风冲击", knockback: 60 },
            affix: { id: "tailwind", label: "顺风翼", description: "移速 ×1.3；命中击退玩家 60 px。", speedMultiplier: 1.3 }
          }
        ],
        boss: {
          id: "cloudOcean.boss", label: "雷鲸", status: "active", color: "#ffe28a",
          activeSkill: { id: "cloudOcean.boss.thunder", label: "连环雷暴", type: "chainLightning", cooldown: 16, warning: 1, count: 5, radius: 80, damage: 18, interval: 0.22, spreadRadius: 160 },
          affixes: [
            { id: "thunderWhaleCore", label: "雷鲸核心", description: "连环雷暴与两枚通用 BOSS 技能共同轮转。" },
            { id: "stormHide", label: "雷暴皮膜", description: "保留通用 BOSS 三阶段与护盾框架。" }
          ],
          generalSkills: ["laser", "volley"]
        }
      },
      frostOutpost: {
        eliteVariants: [
          {
            id: "frostOutpost.elite.frost", label: "霜甲精英", status: "active", color: "#9edcff",
            activeSkill: { id: "frostArmor", type: "passive", label: "霜甲", damageTakenMultiplier: 0.7 },
            affix: { id: "frostArmor", label: "霜甲", description: "受到伤害 -30%。", damageTakenMultiplier: 0.7 }
          },
          {
            id: "frostOutpost.elite.ice", label: "冰锥精英", status: "active", color: "#d9fbff",
            activeSkill: { id: "iceVolley", type: "iceVolley", label: "冰锥扇射", cooldown: 3, count: 3, halfSpreadRadians: 28 * Math.PI / 180, damage: 8, speed: 480, slowMultiplier: 0.8, slowDuration: 1.5 },
            affix: { id: "iceCrown", label: "寒冰冠刺", description: "每 3 秒扇形 3 枚冰锥，每枚 8 伤害并减速 20% 1.5 秒。" }
          }
        ],
        boss: {
          id: "frostOutpost.boss", label: "冰河暴君", status: "active", color: "#9edcff",
          activeSkill: { id: "frostOutpost.boss.ice", label: "冰锥雨", type: "iceRain", cooldown: 15, warning: 1, count: 6, radius: 52, damage: 15, slowMultiplier: 0.6, slowDuration: 2, spreadRadius: 135 },
          affixes: [
            { id: "glacierCore", label: "冰河核心", description: "冰锥雨与两枚通用 BOSS 技能共同轮转。" },
            { id: "permafrostPlating", label: "永冻装甲", description: "保留通用 BOSS 三阶段与护盾框架。" }
          ],
          generalSkills: ["bombard", "emergencyShield"]
        }
      }
    },
    // ------------------------------------------------------------------ M3 经济 / 改装 / 皮肤 / 排行榜 mock
    // 开工单 §5.3–§5.5 的挂机 / 战斗时长 / 改装 / 排行榜数值已于 2026-12-22 定稿（B14–B21）；
    // 皮肤数值加成（B18）暂保持 0，C 组设计项仍未定。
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
      },
      refit: {
        category: { id: "refit", label: "改装" },
        fieldSkill: {
          maxLevel: 5,
          unlockCost: 1200,
          upgradeBaseCost: 900,
          upgradeCostStep: 600,
          costReductionPerLevel: 2,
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
      }
    },
    // ------------------------------------------------------------------ 2026-12-24 进化树 v1
    // 用户方向：强化（血量 / 攻击 / 移速）进进化树；增益 / 道具留在商店。
    // 上限：血量 225、攻击 50、移速 110%；基础值 125 / 30 / 100%（无尽 / 勇者 / 爆破）。
    // 属性节点只加永久数值；局内奖励、消耗品、狂暴、皮肤倍率仍按原规则叠加。
    // 三条主路线各 5 阶：每阶 1 个节点；下一阶需上一层任意 2 个节点 + 同线前置。
    // 价格为 v1 提案（2026-12-24）：每阶约翻倍，装甲最便宜、火力最贵、机动居中。
    evolution: {
      version: 1,
      maxTier: 5,
      tierUnlockCount: 2,
      statModes: ["endless", "brave", "blast"],
      tierNames: ["起始层", "强化层", "精研层", "突破层", "终极层"],
      branches: [
        { id: "armor", label: "装甲线", glyph: "甲", stat: "health", statLabel: "最大生命", shortStat: "生命", perNode: 20, base: 125, cap: 225, unit: "" },
        { id: "firepower", label: "火力线", glyph: "火", stat: "attack", statLabel: "基础攻击", shortStat: "攻击", perNode: 4, base: 30, cap: 50, unit: "" },
        { id: "mobility", label: "机动线", glyph: "机", stat: "speedPct", statLabel: "基础移速", shortStat: "移速", perNode: 2, base: 100, cap: 110, unit: "%" }
      ],
      // 旧商店强化等级的迁移依据：每级旧加成 / 对应新路线。旧价格读 Config.shop.upgrades。
      legacyUpgrades: {
        health: { branch: "armor", perLevel: 25 },
        attack: { branch: "firepower", perLevel: 1 },
        speed: { branch: "mobility", perLevel: 1 }
      },
      nodes: [
        { id: "armor1", branch: "armor", tier: 1, name: "装甲 I", flavor: "加厚装甲", cost: 120 },
        { id: "armor2", branch: "armor", tier: 2, name: "装甲 II", flavor: "复合装甲", cost: 240 },
        { id: "armor3", branch: "armor", tier: 3, name: "装甲 III", flavor: "间隙装甲", cost: 480 },
        { id: "armor4", branch: "armor", tier: 4, name: "装甲 IV", flavor: "反应装甲", cost: 960 },
        { id: "armor5", branch: "armor", tier: 5, name: "装甲 V", flavor: "泰坦装甲", cost: 1920 },
        { id: "firepower1", branch: "firepower", tier: 1, name: "火力 I", flavor: "炮膛强化", cost: 200 },
        { id: "firepower2", branch: "firepower", tier: 2, name: "火力 II", flavor: "穿甲弹芯", cost: 400 },
        { id: "firepower3", branch: "firepower", tier: 3, name: "火力 III", flavor: "高能装药", cost: 800 },
        { id: "firepower4", branch: "firepower", tier: 4, name: "火力 IV", flavor: "自动装填", cost: 1600 },
        { id: "firepower5", branch: "firepower", tier: 5, name: "火力 V", flavor: "火控超频", cost: 3200 },
        { id: "mobility1", branch: "mobility", tier: 1, name: "机动 I", flavor: "履带润滑", cost: 150 },
        { id: "mobility2", branch: "mobility", tier: 2, name: "机动 II", flavor: "传动优化", cost: 300 },
        { id: "mobility3", branch: "mobility", tier: 3, name: "机动 III", flavor: "轻量化车体", cost: 600 },
        { id: "mobility4", branch: "mobility", tier: 4, name: "机动 IV", flavor: "涡轮增压", cost: 1200 },
        { id: "mobility5", branch: "mobility", tier: 5, name: "机动 V", flavor: "矢量推进", cost: 2400 }
      ]
    },
    // ------------------------------------------------------------------ 2026-12-25 军械切换
    // 炸弹 / 迫击炮是一次性解锁的纯武器模式，没有等级和概率成长；只沿用旧道具的
    // 无尽 / 勇者作用域。2026-12-25 晚调价：炸弹 4500、迫击炮 5000，永久解锁；
    // 旧库存首件转永久解锁，其余仍按 legacyPrices（旧商店价 2608 / 2604）逐件退款。
    ordnance: {
      modes: ["endless", "brave"],
      defaultMode: "standard",
      legacyPrices: { bomb: 2608, mortar: 2604 },
      nodes: [
        { id: "standard", label: "标准弹", glyph: "●", cost: 0, description: "常规穿甲弹，始终可用。" },
        { id: "bomb", label: "炸弹", glyph: "✹", cost: 4500, description: "玩家子弹 100% 按炸弹发射，范围爆炸。" },
        { id: "mortar", label: "迫击炮", glyph: "◎", cost: 5000, description: "玩家子弹 100% 按迫击炮发射，越过掩体落向准星。" }
      ]
    },
    // 皮肤特效全模式生效。数值集中在这里，命中逻辑只读取本表。
    skinEffects: {
      lavaCore: {
        burn: { tickInterval: 0.5, damage: 2, duration: 3 },
        meteor: { chance: 0.1, cooldown: 0.5, delay: 0.45, radius: 120, damage: 40 }
      },
      futureTech: {
        emShield: { chargesPerLevel: 1 },
        chain: { chance: 0.3, radius: 220, jumps: [0.2, 0.1] }
      }
    },
    // 坦克是角色；旧 8 款皮肤暂映射到两个角色。旧 equippedSkin 迁移规则：
    // futureTech/silverTank/lavaCore → prototype；default/red/yellow/blue/green → standard。
    characters: [
      { id: "standard", label: "标准型", description: "经典车体；红/黄/蓝/绿涂装属于该角色。", skins: ["default", "red", "yellow", "blue", "green"] },
      { id: "prototype", label: "原型车", description: "高级车体；未来科技、银色战车、熔岩核心属于该角色。", skins: ["default", "futureTech", "silverTank", "lavaCore"] }
    ],
    // 2026-12-24 夜用户给定：固定生命 / 攻击、攻速、移速。healthPct / damagePct / speedPct 保留为旧比例字段（当前为 0）。
    // 攻速按冷却倍率处理：fireRateMultiplier /= 1 + attackSpeedPct / 100；移速与现有倍率乘算。
    skinBonuses: {
      default: { healthFlat: 0, attackFlat: 0, attackSpeedPct: 0, moveSpeedPct: 0, healthPct: 0, damagePct: 0, speedPct: 0 },
      red: { healthFlat: 0, attackFlat: 5, attackSpeedPct: 0, moveSpeedPct: 0, healthPct: 0, damagePct: 0, speedPct: 0 },
      yellow: { healthFlat: 0, attackFlat: 0, attackSpeedPct: 3, moveSpeedPct: 0, healthPct: 0, damagePct: 0, speedPct: 0 },
      blue: { healthFlat: 0, attackFlat: 0, attackSpeedPct: 0, moveSpeedPct: 3, healthPct: 0, damagePct: 0, speedPct: 0 },
      green: { healthFlat: 20, attackFlat: 0, attackSpeedPct: 0, moveSpeedPct: 0, healthPct: 0, damagePct: 0, speedPct: 0 },
      futureTech: { healthFlat: 0, attackFlat: 10, attackSpeedPct: 3, moveSpeedPct: 5, healthPct: 0, damagePct: 0, speedPct: 0 },
      silverTank: { healthFlat: 25, attackFlat: 5, attackSpeedPct: 2, moveSpeedPct: -2, healthPct: 0, damagePct: 0, speedPct: 0 },
      lavaCore: { healthFlat: 50, attackFlat: 10, attackSpeedPct: 1, moveSpeedPct: 0, healthPct: 0, damagePct: 0, speedPct: 0 }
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
    // 2026-12-22 晚：用户按《docs/待定项决策清单.md》确认「全部按推荐」——B1–B22 定稿
    // （多数沿用原暂定值；B3 挑战过关即发、B19 兑换码一次性 1000、B15 不含联机）。
    // 仍未定：C 组设计项（环境变体专属技能/词条、商店重做、赛季任务、皮肤数值加成等）。
    confirmed: {
      date: "2026-12-22",
      by: "user",
      decisionDoc: "docs/待定项决策清单.md",
      shopRebalance: { date: "2026-12-24", by: "user", decisionDoc: "交接文档.md" }
    }
  };

  return deepFreeze(config);
}));
