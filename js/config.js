(function () {
  "use strict";

  window.TankGame = window.TankGame || {};
  window.TankGame.Config = Object.freeze({
    viewportWidth: 1440,
    viewportHeight: 900,
    // 120 x 80 tiles: a shared battlefield with room for larger encounters.
    worldWidth: 7200,
    worldHeight: 4800,
    fixedStep: 1 / 60,
    maxFrameTime: 0.25,
    title: "钢铁征途 坦克大战",
    identity: "钢铁征途",
    // 曲目只写路径，不带查询串：缓存号统一由 AudioSystem.resolveMediaPath() 按 releaseVersion 加，
    // 否则同一首歌会有两个不同的 URL（一个带旧 ?v=、一个带 releaseVersion）。
    backgroundMusic: "music/MEGALOVANIA-Toby Fox.mp3",
    challengeBackgroundMusic: "music/xkl.mp3",
    shopBackgroundMusic: "music/shop.mp3",
    bossBackgroundMusic: "music/boss-legacy-theme.mp3",
    // 场景专属 BGM：按当前环境覆盖模式默认选曲（BOSS 主题优先级更高）。
    // 2026-12-31：未来科技「危机逼近」接入；2027-01-01：古老遗迹接入。
    // 2027-01-02 轮换：未来科技改用场景3（crisis-futureTech.mp3 内容更换，releaseVersion 已升号）；
    // 场景1 改投阴暗地道（crisis-darkTunnel.mp3）。
    // 2027-01-02：禁区密所接入（场景4）。
    // 源曲 320 kbps 均按项目惯例重编码为 80 kbps 立体声 48 kHz。其余环境出新曲后按环境 id 追加即可。
    environmentBackgroundMusic: Object.freeze({
      futureTech: "music/crisis-futureTech.mp3",
      ancientRuins: "music/crisis-ancientRuins.mp3",
      darkTunnel: "music/crisis-darkTunnel.mp3",
      forbiddenLab: "music/crisis-forbiddenLab.mp3"
    }),
    bossMeteor: Object.freeze({
      damage: 100,
      radius: 100,
      minimumInterval: 2,
      maximumInterval: 30,
      minimumCount: 1,
      maximumCount: 3,
      duration: 2
    }),
    cinematicSoundEffects: Object.freeze({
      rotor: "assets/audio/cinematic/helicopter-rotor.mp3",
      pilot: "assets/audio/cinematic/helicopter-pilot.mp3"
    }),
    soundEffects: Object.freeze({
      begin: "music/begin.mp3",
      again: "music/again.mp3",
      shoot: "music/bullet.mp3",
      defeat: "music/defeat.mp3",
      explode: "music/explosion.mp3",
      pickup: "assets/audio/energy-pickup.wav",
      boostPickup: "music/Get a boost.mp3",
      hit: "music/Got hurt.mp3",
      victory: "music/win.mp3",
      burn: "assets/audio/burn.wav",
      pageTurn: "assets/audio/page-turn.wav",
      trumpCardSlash: "assets/audio/trump-card-slash.mp3"
    }),
    tileSize: 60,
    playerSpeed: 190,
    playerReverseSpeed: 125,
    playerTurnSpeed: 2.65,
    bulletSpeed: 760,
    bulletRadius: 5,
    bulletDamage: 25,
    bulletLifetime: 2.5,
    playerFireCooldown: 0.38,
    enemyFireCooldown: 1.45,
    fixedTurret: Object.freeze({
      spawnChance: 0.15,
      healthMultiplier: 1.3,
      attackRangeMultiplier: 2,
      fireCooldownMultiplier: 0.85,
      bombRadius: 120,
      mortarRadius: 120,
      projectileSpeedMultiplier: 0.58,
      mortarWarningDuration: 0.7,
      mortarFlightDuration: 0.7,
      mortarWarningRadius: 50,
      weaponBreakpoints: Object.freeze({ bullet: 0.1, bomb: 0.6 })
    }),
    eliteTank: Object.freeze({
      scale: 1.1,
      healthMultiplier: 2,
      damageMultiplier: 1.25,
      burstInterval: 8,
      burstBulletCount: 16,
      burstDamageMultiplier: 0.25,
      burstSpeedMultiplier: 0.8,
      maxActiveBurstBullets: 32,
      chargePrepareTime: 1.8,
      chargeCooldown: 10,
      chargeDistance: 420,
      chargeSpeedMultiplier: 6
    }),
    bossTank: Object.freeze({
      scale: 1.1,
      healthMultiplier: 3,
      damageMultiplier: 1.25,
      burstInterval: 7,
      burstBulletCount: 18,
      burstDamageMultiplier: 0.25,
      burstSpeedMultiplier: 0.8,
      maxActiveBurstBullets: 36,
      chargePrepareTime: 1.5,
      chargeCooldown: 10,
      chargeDistance: 420,
      chargeSpeedMultiplier: 6,
      skillDecisionDelay: 2,
      gatling: Object.freeze({ charge: 2, duration: 6, cooldown: 25, cooldownStep: 0.2, minimumCooldown: 16, fireScale: 0.22 }),
      bomb: Object.freeze({ charge: 0.5, duration: 10, cooldown: 18, radius: 80, radiusStep: 5, maximumRadius: 135, range: 420, rangeStep: 60 }),
      mortar: Object.freeze({ charge: 3, duration: 10, cooldown: 18, radius: 80, radiusStep: 5, maximumRadius: 135, range: 420, rangeStep: 60 }),
      leap: Object.freeze({
        duration: 0.45, cooldown: 3, minimumDistance: 30, maximumDistance: 280,
        distanceStep: 40, maximumDistanceLimit: 440, distantTriggerRange: 500,
        dodgeChance: 1, repositionCheckInterval: 1.25, repositionChance: 0.28
      }),
      laser: Object.freeze({ charge: 3, fireDelay: 0.5, cooldown: 32, damageMultiplier: 1.75, damageStep: 0.05 }),
      clone: Object.freeze({ duration: 10, durationStep: 1, cooldown: 22, minimumDistance: 100, maximumDistance: 200 })
    }),
    modes: Object.freeze({
      normal: Object.freeze({
        id: "normal", label: "普通模式", lives: 2,
        enemyCount: 4,
        enemyHealth: 50, enemyDamage: 25, enemySpeed: 66, enemyTurnSpeed: 1.45,
        detectionRange: 720, attackRange: 510, reactionTime: 0.7,
        pathInterval: 1.25, fireCooldown: 1.85, aimError: 0.12
      }),
      challenge: Object.freeze({
        id: "challenge", label: "挑战模式", lives: 1,
        enemyHealth: 75, enemyDamage: 25, enemySpeed: 102, enemyTurnSpeed: 2.3,
        detectionRange: 1120, attackRange: 700, reactionTime: 0.18,
        pathInterval: 0.38, fireCooldown: 1.05, aimError: 0.035,
        levels: Object.freeze([
          Object.freeze({ level: 1, enemyCount: 4, enemyHealth: 75, speedScale: 0.92, reactionScale: 1.15, fireScale: 1.12, aimScale: 1.2, strafeChance: 0.35 }),
          Object.freeze({ level: 2, enemyCount: 6, enemyHealth: 100, speedScale: 1, reactionScale: 0.92, fireScale: 0.94, aimScale: 0.9, strafeChance: 0.62 }),
          Object.freeze({ level: 3, enemyCount: 8, enemyHealth: 125, speedScale: 1.1, reactionScale: 0.72, fireScale: 0.8, aimScale: 0.65, strafeChance: 0.86 })
        ])
      }),
      endless: Object.freeze({
        id: "endless", label: "无尽模式", lives: 1,
        enemyCount: 5, enemyHealth: 60, enemyDamage: 20,
        enemySpeed: 102, enemyTurnSpeed: 2.3,
        detectionRange: 1120, attackRange: 700, reactionTime: 0.18,
        pathInterval: 0.38, fireCooldown: 1.05, aimError: 0.035,
        strafeChance: 0.62, preferredRange: 350
      }),
      // 爆破契约：沿用无尽的环境循环，但零件与撤离规则由 ReworkConfig.contracts.blast 接管。
      blast: Object.freeze({
        id: "blast", label: "爆破契约", lives: 1,
        enemyCount: 5, enemyHealth: 60, enemyDamage: 20,
        enemySpeed: 102, enemyTurnSpeed: 2.3,
        detectionRange: 1120, attackRange: 700, reactionTime: 0.18,
        pathInterval: 0.38, fireCooldown: 1.05, aimError: 0.035,
        strafeChance: 0.62, preferredRange: 350
      }),
      brave: Object.freeze({
        id: "brave", label: "勇者行动", lives: 1,
        enemyCount: 1, enemyHealth: 60, enemyDamage: 20,
        enemySpeed: 102, enemyTurnSpeed: 2.3,
        detectionRange: 1120, attackRange: 700, reactionTime: 0.18,
        pathInterval: 0.38, fireCooldown: 1.05, aimError: 0.035,
        strafeChance: 0.62, preferredRange: 350
      }),
      online: Object.freeze({
        id: "online", label: "野战", lives: 1, enemyCount: 4, enemyHealth: 50, enemyDamage: 25,
        enemySpeed: 66, enemyTurnSpeed: 1.45, detectionRange: 720, attackRange: 510,
        reactionTime: 0.7, pathInterval: 1.25, fireCooldown: 1.85, aimError: 0.12
      })
    }),
    partsSettlement: Object.freeze({
      normal: Object.freeze({ scorePerParts: 100, partsPerStep: 10, victoryBonus: 30 }),
      challenge: Object.freeze({ scorePerParts: 1, partsPerStep: 1, victoryMultiplier: 10 }),
      endless: Object.freeze({ scorePerParts: 500, partsPerStep: 10, scoreMultiplierInterval: 5, scoreMultiplier: 1.2 }),
      brave: Object.freeze({ scorePerParts: 100, partsPerStep: 10, scoreMultiplier: 2 }),
      online: Object.freeze({ scorePerParts: 100, partsPerStep: 10, victoryBonus: 0 })
    }),
    shop: Object.freeze({
      categories: Object.freeze([
        Object.freeze({ id: "boosts", label: "增益" }),
        Object.freeze({ id: "items", label: "道具" }),
        Object.freeze({ id: "skins", label: "皮肤" })
      ]),
      // 2026-12-24：强化（血量 / 攻击 / 移速）已迁入 ReworkConfig.evolution 进化树。
      // 这段旧表只用于读取旧存档时换算进化节点与退还超上限的已花零件，商店不再出售。
      upgrades: Object.freeze([
        Object.freeze({ id: "health", label: "基础血量", description: "无尽模式和勇者行动中，基础血量 +25。", baseCost: 100, costStep: 25, maxLevel: 9999, allowedModes: ["endless", "brave"], effect: "+25 生命" }),
        Object.freeze({ id: "attack", label: "基础攻击力", description: "无尽模式和勇者行动中，基础攻击力 +1。", baseCost: 300, costStep: 10, maxLevel: 9999, allowedModes: ["endless", "brave"], effect: "+1 攻击" }),
        Object.freeze({ id: "speed", label: "基础移速", description: "无尽模式和勇者行动中，基础移速 +1%，最高 20%。", baseCost: 1000, costStep: 1000, maxLevel: 20, allowedModes: ["endless", "brave"], effect: "+1% 移速" })
      ]),
      boosts: Object.freeze([
        Object.freeze({ id: "healing", label: "治疗", description: "单次无尽模式或勇者行动中，每 10 秒回复 100 生命。", price: 100, maxLevel: 1, allowedModes: ["endless", "brave"], effect: "每 10 秒 +100 生命" }),
        Object.freeze({ id: "frenzy", label: "狂暴", description: "单次无尽模式或勇者行动中，攻击力 +15%，移速 +5%。", price: 400, maxLevel: 1, allowedModes: ["endless", "brave"], effect: "攻击 +15% · 移速 +5%" }),
        Object.freeze({ id: "instantKill", label: "瞬杀", description: "单次无尽模式或勇者行动中，击中普通坦克或炮台时有 5% 概率瞬杀；对 BOSS、精英和 BOSS 克隆不生效。", price: 250, maxLevel: 1, allowedModes: ["endless", "brave"], chance: 0.05, effect: "单次对局 · 5% 瞬杀（BOSS / 精英无效）" }),
        Object.freeze({ id: "blueShield", label: "蓝盾", description: "无尽模式和勇者行动中，玩家单次承受伤害最高为生命上限的 20%。", price: 2000, maxLevel: 1, allowedModes: ["endless", "brave"], effect: "单次伤害上限 · 生命上限 20%" }),
        Object.freeze({ id: "rapidBullet", label: "急速炮弹", description: "消耗品。适用于所有模式；本局玩家发射的所有类型子弹飞行速度提升至原来的 200%。", price: 300, maxLevel: 1, effect: "本局消耗 · 子弹速度 200%" })
      ]),
      items: Object.freeze([
        // 2026-12-25：炸弹 / 迫击炮已迁入进化树的军械切换，商店只保留本局消耗品。
        Object.freeze({ id: "redBullet", label: "红色子弹", description: "消耗品。本局发射的子弹全部变为红色子弹，攻击力翻倍。", price: 800, maxLevel: 1, allowedModes: ["endless", "brave"], effect: "本局消耗 · 全部子弹攻击翻倍" }),
        Object.freeze({ id: "airSupport", label: "空中支援", description: "消耗品。所有模式本局每隔 45 秒自动获得一次随机临时增益；每次购买使本局冷却缩短 1 秒。", price: 600, maxLevel: 30, effect: "本局消耗 · 每级 -1 秒" })
      ]),
      skins: Object.freeze([
        Object.freeze({ id: "default", label: "原皮", description: "出厂涂装，已解锁。无属性加成。", price: 0, image: "assets/images/tanks/player-hull.png" }),
        Object.freeze({ id: "red", label: "红皮", description: "红色涂装。攻击 +5。", price: 2000, image: "assets/images/tanks/red.webp" }),
        Object.freeze({ id: "yellow", label: "黄皮", description: "黄色涂装。攻击速度 +3%。", price: 2000, image: "assets/images/tanks/yellow.webp" }),
        Object.freeze({ id: "blue", label: "蓝皮", description: "蓝色涂装。移动速度 +3%。", price: 2000, image: "assets/images/tanks/blue.webp" }),
        Object.freeze({ id: "green", label: "绿皮", description: "绿色涂装。最大生命 +20。", price: 2000, image: "assets/images/tanks/green.webp" }),
        Object.freeze({ id: "futureTech", label: "未来科技", description: "蓝紫复合装甲与量子反应堆，伴随电路辉光和能量环特效。攻击 +10，攻速 +3%，移速 +5%；每关 1 层电磁盾，命中 30% 触发闪电连锁。", price: 25000, image: "assets/images/tanks/future-tech-preview.png" }),
        Object.freeze({ id: "silverTank", label: "银色战车", description: "银白复合装甲、枪灰履带与金属十字徽记。最大生命 +25，攻击 +5，攻速 +2%，移速 -2%。", price: 5000, image: "assets/images/tanks/silver-tank-preview.png" }),
        Object.freeze({ id: "lavaCore", label: "熔岩核心", description: "黑曜石装甲与炽热裂隙构成的火山战车。最大生命 +50，攻击 +10，攻速 +1%；命中灼烧 3 秒，10% 召唤陨石。", price: 25000, image: "assets/images/tanks/lava-core-preview.png" })
      ])
    }),
    endlessRewards: Object.freeze({
      base: Object.freeze([
        Object.freeze({ id: "maxHealth", label: "钢铁意志", description: "生命上限提升，当前层数越高，提升越多。" }),
        Object.freeze({ id: "attack", label: "火力强化", description: "攻击力提升，当前层数越高，提升越多。" }),
        Object.freeze({ id: "fireRate", label: "快速装填", description: "射速提升 10%。可重复选择。" }),
        Object.freeze({ id: "repair", label: "战地维修", description: "本关首次受伤时自动恢复生命上限的 40%。" }),
        Object.freeze({ id: "shield", label: "临时护盾", description: "获得可抵挡 3 次攻击的整关护盾。" }),
        Object.freeze({ id: "rapid", label: "临时速射", description: "速射效果持续整整一关。" }),
        Object.freeze({ id: "perspective", label: "透视", description: "用绿色箭头标记屏幕外敌人，效果持续整整一关。" })
      ]),
      permanent: Object.freeze([
        Object.freeze({ id: "tracking", label: "追踪弹", description: "子弹自动追踪敌人，初始持续 2 秒，最高 5 秒。", maxLevel: 7 }),
        Object.freeze({ id: "splitBullet", label: "分裂弹", description: "同时射出多颗扇形子弹，每颗造成当前攻击力 70% 的伤害，最多 5 颗。", maxLevel: 4 }),
        Object.freeze({ id: "explosive", label: "爆裂弹", description: "命中后发射碎片，初始造成攻击力 25% 的伤害，每级提高 5%，最高 50%。", maxLevel: 6 }),
        Object.freeze({ id: "jammer", label: "信号干扰器", description: "每次干扰敌人 0.65 秒；升级缩短冷却，最低 6 秒。", maxLevel: 21 }),
        Object.freeze({ id: "speed", label: "你跑不过我", description: "初始提升 40% 移速，每级提高 5%，最高 60%。", maxLevel: 5 }),
        Object.freeze({ id: "braveShield", label: "勇者无畏", description: "每关开始获得一次性前方护盾，等级提升抵挡次数。" }),
        Object.freeze({ id: "rearShot", label: "后顾之忧", description: "每 2 秒向尾部发射消弹方块，方块停止运动在距车尾 100 像素处，最多消除 1～5 颗敌方子弹。", maxLevel: 5 }),
        Object.freeze({ id: "supportCall", label: "呼叫支援", description: "支援飞机定期空投随机临时增益，初始冷却 20 秒，每级降低 3 秒，最低 2 秒。", maxLevel: 9 }),
        Object.freeze({ id: "voidWalker", label: "虚空行者", description: "可以穿墙，但本局最多在墙内停留 5 秒。" })
      ])
    }),
    fieldSkills: Object.freeze([
      Object.freeze({ id: "mechanicalAscension", label: "机械飞升", color: "#8cf6c3", icon: "field-skill-icons/mechanical-ascension.svg", iconFront: "field-skill-icons/mechanical-ascension-front.svg" }),
      Object.freeze({ id: "undyingTotem", label: "不死图腾", color: "#72cfff", icon: "field-skill-icons/undying-totem.svg", iconFront: "field-skill-icons/undying-totem-front.svg" }),
      Object.freeze({ id: "trumpCard", label: "密命王牌", color: "#ffd166", icon: "field-skill-icons/trump-card.svg", iconFront: "field-skill-icons/trump-card-front.svg" }),
      Object.freeze({ id: "voodooBullet", label: "巫毒子弹", color: "#d88cff", icon: "field-skill-icons/voodoo-bullet.svg", iconFront: "field-skill-icons/voodoo-bullet-front.svg" }),
      Object.freeze({ id: "paradiseMade", label: "天堂制造", color: "#fff0a8", icon: "field-skill-icons/paradise-made.svg", iconFront: "field-skill-icons/paradise-made-front.svg" }),
      Object.freeze({ id: "bitterWinter", label: "凛冽寒冬", color: "#9edcff", icon: "field-skill-icons/bitter-winter.svg", iconFront: "field-skill-icons/bitter-winter-front.svg" })
    ]),
    online: Object.freeze({
      // 协议版本：客户端与房主不一致时拒绝加入，避免旧客户端混进新房间。
      protocol: 2,
      maxPlayers: 10,
      quickMaxPlayers: 4,
      // 快速匹配的固定槽位：陌生人不需要房间号，直接抢占/加入这些全局 peer id。
      quickSlots: 12,
      quickSlotPrefix: "xpz-tank-qp-",
      quickProbeTimeout: 4500,
      hostCodeAttempts: 4,
      disconnectGrace: 15000,
      // PeerJS 默认只有 Google STUN，国内经常拿不到候选地址；这里补上国内与 Cloudflare 的 STUN。
      // 若要启用 TURN，把 { urls, username, credential } 填进 turn 即可（凭证不能长期写死在前端）。
      iceServers: Object.freeze([
        Object.freeze({ urls: Object.freeze(["stun:stun.miwifi.com:3478", "stun:stun.chat.bilibili.com:3478"]) }),
        Object.freeze({ urls: "stun:stun.cloudflare.com:3478" }),
        Object.freeze({ urls: "stun:stun.l.google.com:19302" })
      ]),
      turn: null
    }),
    states: Object.freeze({
      MENU: "MENU",
      FIELD_ROLL: "FIELD_ROLL",
      PLAYING: "PLAYING",
      COUNTDOWN: "COUNTDOWN",
      CINEMATIC: "CINEMATIC",
      PAUSED: "PAUSED",
      SHOP: "SHOP",
      LEVEL_CLEAR: "LEVEL_CLEAR",
      REWARD: "REWARD",
      VICTORY: "VICTORY",
      DEFEAT: "DEFEAT"
    })
  });
}());
