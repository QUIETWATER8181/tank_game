/* 钢铁征途 · 攻城灰盒 v0.1（独立原型，不接主游戏运行期） */
(function () {
  "use strict";

  const WORLD_W = 1280;
  const WORLD_H = 800;
  const TAU = Math.PI * 2;
  const UI_FONT = '"Microsoft YaHei", "Noto Sans SC", "Segoe UI", sans-serif';
  const MONO_FONT = 'Consolas, "Cascadia Code", "SFMono-Regular", monospace';

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const resultOverlay = document.getElementById("resultOverlay");
  const resultStats = document.getElementById("resultStats");
  const againButton = document.getElementById("againButton");
  const structureList = document.getElementById("structureList");
  const eventLog = document.getElementById("eventLog");
  const objectiveBreach = document.getElementById("objectiveBreach");
  const objectiveShield = document.getElementById("objectiveShield");
  const objectiveCore = document.getElementById("objectiveCore");
  const objectiveBreachState = document.getElementById("objectiveBreachState");
  const objectiveShieldState = document.getElementById("objectiveShieldState");
  const objectiveCoreState = document.getElementById("objectiveCoreState");
  const routeButton = document.getElementById("routeButton");
  const collisionButton = document.getElementById("collisionButton");
  const resetButton = document.getElementById("resetButton");

  const COLORS = {
    cyan: "#69e3f5",
    cyanSoft: "rgba(105, 227, 245, 0.16)",
    amber: "#ffb35c",
    red: "#ff7a62",
    green: "#86e4a7",
    blue: "#63bde8",
    text: "#d9edf0",
    muted: "#88a8b0",
    dim: "#5d7b84",
    wall: "#2b4751",
    wallEdge: "#5f8a95"
  };

  // 城墙只负责“实体边界”；正门 / 西侧爆破点是可被摧毁的动态墙段。
  const WALL_RECTS = [
    { id: "wallTop", kind: "wall", x: 250, y: 80, w: 780, h: 28 },
    { id: "wallLeftUpper", kind: "wall", x: 250, y: 108, w: 28, h: 222 },
    { id: "wallLeftLower", kind: "wall", x: 250, y: 430, w: 28, h: 190 },
    { id: "wallRight", kind: "wall", x: 1002, y: 108, w: 28, h: 512 },
    { id: "wallBottomLeft", kind: "wall", x: 278, y: 592, w: 312, h: 28 },
    { id: "wallBottomRight", kind: "wall", x: 690, y: 592, w: 312, h: 28 }
  ];

  const BUILDING_RECTS = [
    { id: "barracks", kind: "building", label: "兵营", x: 330, y: 170, w: 120, h: 112 },
    { id: "armory", kind: "building", label: "军械库", x: 840, y: 160, w: 120, h: 110 }
  ];
  const FLAME_ZONE = { x: 842, y: 420, w: 84, h: 78 };

  const view = { showRoutes: true, showColliders: false, paused: false };
  const input = {
    keys: new Set(),
    mouse: { x: 640, y: 300, inside: false, down: false }
  };

  let state = createState();
  let renderedLogVersion = -1;
  let uiTimer = 0;

  // ---------------------------------------------------------------------------
  // 基础工具
  // ---------------------------------------------------------------------------

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function centerOf(rect) {
    return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
  }

  function pointInRect(x, y, rect) {
    return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
  }

  function circleRectHit(cx, cy, radius, rect) {
    const nx = clamp(cx, rect.x, rect.x + rect.w);
    const ny = clamp(cy, rect.y, rect.y + rect.h);
    const dx = cx - nx;
    const dy = cy - ny;
    return dx * dx + dy * dy <= radius * radius;
  }

  function circleCircleHit(x1, y1, r1, x2, y2, r2) {
    const dx = x1 - x2;
    const dy = y1 - y2;
    const rr = r1 + r2;
    return dx * dx + dy * dy <= rr * rr;
  }

  function roundRectPath(context, x, y, w, h, r) {
    const radius = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    context.beginPath();
    context.moveTo(x + radius, y);
    context.lineTo(x + w - radius, y);
    context.quadraticCurveTo(x + w, y, x + w, y + radius);
    context.lineTo(x + w, y + h - radius);
    context.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    context.lineTo(x + radius, y + h);
    context.quadraticCurveTo(x, y + h, x, y + h - radius);
    context.lineTo(x, y + radius);
    context.quadraticCurveTo(x, y, x + radius, y);
    context.closePath();
  }

  function formatTime(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
  }

  function labelFont(size, weight) {
    return (weight || 600) + " " + size + "px " + UI_FONT;
  }

  function monoFont(size, weight) {
    return (weight || 600) + " " + size + "px " + MONO_FONT;
  }

  // ---------------------------------------------------------------------------
  // 灰盒对象
  // ---------------------------------------------------------------------------

  function makeTurret(id, label, x, y, radius, hp, range, fireInterval, cooldown, ignoreLOS, damage) {
    return {
      kind: "turret",
      id: id,
      label: label,
      x: x,
      y: y,
      radius: radius,
      hp: hp,
      maxHp: hp,
      alive: true,
      angle: Math.PI / 2,
      range: range,
      fireInterval: fireInterval,
      cooldown: cooldown,
      ignoreLOS: ignoreLOS,
      damage: damage,
      hitFlash: 0
    };
  }

  function makeGuard(id, x, y, waypoints) {
    return {
      kind: "guard",
      id: id,
      label: "内城守军",
      x: x,
      y: y,
      radius: 15,
      hp: 65,
      maxHp: 65,
      alive: true,
      angle: -Math.PI / 2,
      turretAngle: -Math.PI / 2,
      cooldown: 1.25,
      fireInterval: 1.1,
      damage: 6,
      range: 430,
      waypoints: waypoints,
      waypointIndex: 0,
      hitFlash: 0
    };
  }

  function createState() {
    const gate = {
      kind: "gate",
      id: "gate",
      label: "正门",
      x: 590,
      y: 592,
      w: 100,
      h: 28,
      hp: 280,
      maxHp: 280,
      state: "closed",
      openT: 0,
      openDur: 1.1,
      hitFlash: 0
    };
    const breach = {
      kind: "breach",
      id: "breach",
      label: "西侧爆破点",
      x: 250,
      y: 330,
      w: 28,
      h: 100,
      hp: 160,
      maxHp: 160,
      state: "intact",
      hitFlash: 0
    };
    const winch = {
      kind: "winch",
      id: "winch",
      label: "闸门绞盘",
      x: 1080,
      y: 450,
      w: 44,
      h: 34,
      hp: 70,
      maxHp: 70,
      state: "alive",
      hitFlash: 0
    };
    const pylon = {
      kind: "pylon",
      id: "pylon",
      label: "护盾供能塔",
      x: 864,
      y: 352,
      w: 52,
      h: 64,
      hp: 110,
      maxHp: 110,
      state: "alive",
      hitFlash: 0
    };
    const core = {
      kind: "core",
      id: "core",
      label: "主堡核心",
      x: 570,
      y: 170,
      w: 140,
      h: 130,
      hp: 460,
      maxHp: 460,
      state: "alive",
      hitFlash: 0
    };
    const repair = {
      kind: "repair",
      id: "repair",
      label: "维修信标",
      x: 330,
      y: 470,
      w: 56,
      h: 44,
      hp: 80,
      maxHp: 80,
      state: "alive",
      hitFlash: 0,
      timer: 0.8
    };

    return {
      mode: "playing",
      time: 0,
      deadTimer: 0,
      shake: 0,
      shieldPulse: 0,
      player: {
        x: 640,
        y: 744,
        radius: 16,
        hp: 160,
        maxHp: 160,
        alive: true,
        bodyAngle: -Math.PI / 2,
        aimAngle: -Math.PI / 2,
        fireCooldown: 0,
        invuln: 1.2,
        hitFlash: 0
      },
      gate: gate,
      breach: breach,
      winch: winch,
      pylon: pylon,
      core: core,
      repair: repair,
      flameTrap: {
        phase: "idle",
        timer: 0,
        cooldown: 0,
        tickTimer: 0,
        warnedOnce: false
      },
      alarmTriggered: false,
      alarmPending: 0,
      alarmTimer: 0,
      turrets: [
        makeTurret("gateL", "左门炮塔", 548, 636, 21, 80, 520, 1.55, 1.0, true, 8),
        makeTurret("gateR", "右门炮塔", 732, 636, 21, 80, 520, 1.55, 1.45, true, 8),
        makeTurret("innerTurret", "内院炮塔", 640, 408, 20, 95, 430, 1.35, 0.8, false, 9)
      ],
      guards: [
        makeGuard("guardWest", 470, 480, [{ x: 470, y: 520 }, { x: 470, y: 350 }]),
        makeGuard("guardEast", 800, 480, [{ x: 800, y: 520 }, { x: 800, y: 350 }])
      ],
      bullets: [],
      particles: [],
      floats: [],
      rings: [],
      stats: {
        time: 0,
        shotsFired: 0,
        shotsHit: 0,
        deaths: 0,
        turretsDestroyed: 0,
        guardsDestroyed: 0,
        gateRoute: null,
        breachOpen: false,
        pylonDown: false
      },
      logVersion: 1,
      log: [
        { text: "v0.2 开始：维修信标会自修城防；供能塔驱动喷火机关；护盾失效会触发增援。", tone: "warn" }
      ]
    };
  }

  function resetGame() {
    state = createState();
    input.keys.clear();
    input.mouse.down = false;
    renderedLogVersion = -1;
    resultOverlay.hidden = true;
    view.paused = false;
    syncUI(true);
  }

  function pushLog(text, tone) {
    state.log.unshift({ text: text, tone: tone || "info" });
    if (state.log.length > 6) state.log.length = 6;
    state.logVersion += 1;
  }

  // ---------------------------------------------------------------------------
  // 碰撞与射线
  // ---------------------------------------------------------------------------

  function getBlockingColliders() {
    const list = WALL_RECTS.concat(BUILDING_RECTS);
    if (state.breach.state === "intact") list.push(state.breach);
    if (state.gate.state === "closed" || state.gate.state === "opening") list.push(state.gate);
    if (state.pylon.state === "alive") list.push(state.pylon);
    if (state.winch.state === "alive") list.push(state.winch);
    if (state.repair.state === "alive") list.push(state.repair);
    if (state.core.state === "alive") list.push(state.core);
    for (const turret of state.turrets) {
      if (turret.alive) list.push({ kind: "turret", x: turret.x, y: turret.y, radius: turret.radius });
    }
    return list;
  }

  function circleHitsWorld(x, y, radius) {
    const colliders = getBlockingColliders();
    for (const collider of colliders) {
      if (typeof collider.radius === "number") {
        if (circleCircleHit(x, y, radius, collider.x, collider.y, collider.radius)) return true;
      } else if (circleRectHit(x, y, radius, collider)) {
        return true;
      }
    }
    return false;
  }

  function moveCircle(entity, dx, dy, radius) {
    const nx = clamp(entity.x + dx, radius + 8, WORLD_W - radius - 8);
    if (!circleHitsWorld(nx, entity.y, radius)) entity.x = nx;
    const ny = clamp(entity.y + dy, radius + 8, WORLD_H - radius - 8);
    if (!circleHitsWorld(entity.x, ny, radius)) entity.y = ny;
  }

  function getSightBlockers() {
    const list = WALL_RECTS.concat(BUILDING_RECTS);
    if (state.breach.state === "intact") list.push(state.breach);
    if (state.gate.state === "closed" || state.gate.state === "opening") list.push(state.gate);
    if (state.pylon.state === "alive") list.push(state.pylon);
    if (state.winch.state === "alive") list.push(state.winch);
    if (state.repair.state === "alive") list.push(state.repair);
    if (state.core.state === "alive") list.push(state.core);
    return list;
  }

  function hasLineOfSight(x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const distance = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(distance / 14));
    const blockers = getSightBlockers();
    for (let index = 1; index < steps; index += 1) {
      const t = index / steps;
      const x = x1 + dx * t;
      const y = y1 + dy * t;
      for (const rect of blockers) {
        if (pointInRect(x, y, rect)) return false;
      }
    }
    return true;
  }

  // ---------------------------------------------------------------------------
  // 伤害、状态推进与特效
  // ---------------------------------------------------------------------------

  function addFloat(text, x, y, color, size) {
    state.floats.push({
      text: text,
      x: x,
      y: y,
      vy: -30,
      life: 0.8,
      maxLife: 0.8,
      color: color || COLORS.text,
      size: size || 12
    });
  }

  function spawnSparks(x, y, color, count) {
    for (let index = 0; index < count; index += 1) {
      const angle = Math.random() * TAU;
      const speed = 45 + Math.random() * 170;
      state.particles.push({
        x: x,
        y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.2 + Math.random() * 0.28,
        maxLife: 0.48,
        size: 1.2 + Math.random() * 2.1,
        color: color
      });
    }
    if (state.particles.length > 500) state.particles.splice(0, state.particles.length - 500);
  }

  function burst(x, y, color, count) {
    for (let index = 0; index < count; index += 1) {
      const angle = Math.random() * TAU;
      const speed = 90 + Math.random() * 280;
      state.particles.push({
        x: x,
        y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.45 + Math.random() * 0.55,
        maxLife: 1,
        size: 1.5 + Math.random() * 3.4,
        color: color
      });
    }
    if (state.particles.length > 500) state.particles.splice(0, state.particles.length - 500);
  }

  function addRing(x, y, r0, r1, color, life) {
    state.rings.push({ x: x, y: y, r0: r0, r1: r1, color: color, life: life, maxLife: life });
  }

  function addShake(amount) {
    state.shake = Math.min(14, state.shake + amount);
  }

  function damageObject(object, amount, hitX, hitY) {
    if (!object) return;
    if (object.kind === "core" && state.pylon.state === "alive") {
      state.shieldPulse = 1;
      addFloat("护盾吸收", hitX, hitY - 10, "#8ff3ff", 13);
      spawnSparks(hitX, hitY, "#7ce7ff", 6);
      addRing(centerOf(state.core).x, centerOf(state.core).y, 112, 130, "rgba(124, 231, 255, 0.7)", 0.28);
      addShake(0.8);
      return;
    }
    if (object.kind === "gate" && (object.state === "open" || object.state === "broken")) return;
    if (object.kind === "breach" && object.state === "broken") return;
    if (object.kind === "pylon" && object.state !== "alive") return;
    if (object.kind === "winch" && object.state !== "alive") return;
    if (object.kind === "repair" && object.state !== "alive") return;
    if (object.kind === "core" && object.state !== "alive") return;
    if (object.kind === "turret" && !object.alive) return;
    if (object.kind === "guard" && !object.alive) return;

    object.hp = Math.max(0, object.hp - amount);
    object.hitFlash = 0.14;
    addFloat("-" + Math.round(amount), hitX + (Math.random() * 10 - 5), hitY - 7, "#ffe0a3", 12);
    spawnSparks(hitX, hitY, object.kind === "core" ? "#ffbd7d" : "#ffd28d", 4);

    if (object.hp <= 0) destroyObject(object);
  }

  function destroyObject(object) {
    const center = typeof object.radius === "number" ? { x: object.x, y: object.y } : centerOf(object);

    if (object.kind === "gate") {
      object.state = "broken";
      object.hp = 0;
      if (!state.stats.gateRoute) state.stats.gateRoute = "breach";
      addShake(9);
      burst(center.x, center.y, "#ffd08a", 36);
      addRing(center.x, center.y, 18, 105, "rgba(255, 200, 130, 0.85)", 0.55);
      pushLog("正门被炸开：正面通路出现。", "good");
      return;
    }

    if (object.kind === "breach") {
      object.state = "broken";
      object.hp = 0;
      state.stats.breachOpen = true;
      addShake(9);
      burst(center.x, center.y, "#ffd08a", 38);
      addRing(center.x, center.y, 18, 110, "rgba(255, 200, 130, 0.85)", 0.55);
      pushLog("西侧爆破点被炸开：第二条入城路线出现。", "good");
      return;
    }

    if (object.kind === "winch") {
      object.state = "dead";
      object.hp = 0;
      addShake(5);
      burst(center.x, center.y, "#ffbf75", 24);
      addRing(center.x, center.y, 8, 64, "rgba(255, 191, 117, 0.8)", 0.45);
      if (state.gate.state === "closed") {
        state.gate.state = "opening";
        state.gate.openT = state.gate.openDur;
        if (!state.stats.gateRoute) state.stats.gateRoute = "winch";
        pushLog("闸门绞盘被毁：正门正在开启……", "good");
      } else {
        pushLog("闸门绞盘被毁，但正门已经不再需要它。", "info");
      }
      return;
    }

    if (object.kind === "pylon") {
      object.state = "dead";
      object.hp = 0;
      state.stats.pylonDown = true;
      state.shieldPulse = 1.6;
      addShake(8);
      burst(center.x, center.y, "#7fe9fb", 38);
      addRing(center.x, center.y, 16, 130, "rgba(127, 233, 251, 0.9)", 0.6);
      pushLog("护盾供能塔被毁：主堡护盾失效。", "good");
      triggerAlarm();
      return;
    }

    if (object.kind === "repair") {
      object.state = "dead";
      object.hp = 0;
      addShake(4);
      burst(center.x, center.y, "#91efb4", 24);
      addRing(center.x, center.y, 8, 70, "rgba(145, 239, 180, 0.85)", 0.45);
      pushLog("维修信标被毁：城防停止自修。", "good");
      return;
    }

    if (object.kind === "core") {
      object.state = "dead";
      object.hp = 0;
      state.mode = "victory";
      input.mouse.down = false;
      addShake(14);
      burst(center.x, center.y, "#ffd08a", 70);
      burst(center.x, center.y, "#ff8a5f", 50);
      addRing(center.x, center.y, 20, 220, "rgba(255, 190, 120, 0.95)", 0.9);
      pushLog("主堡核心被毁：城池陷落。", "good");
      showVictory();
      return;
    }

    if (object.kind === "turret") {
      object.alive = false;
      object.hp = 0;
      state.stats.turretsDestroyed += 1;
      addShake(4);
      burst(center.x, center.y, "#ffad70", 26);
      addRing(center.x, center.y, 8, 58, "rgba(255, 173, 112, 0.8)", 0.4);
      pushLog(object.label + "被摧毁。", "good");
      return;
    }

    if (object.kind === "guard") {
      object.alive = false;
      object.hp = 0;
      state.stats.guardsDestroyed += 1;
      addShake(3);
      burst(center.x, center.y, "#ffad70", 22);
      pushLog("内城守军被击毁。", "good");
    }
  }

  function triggerAlarm() {
    if (state.alarmTriggered) return;
    state.alarmTriggered = true;
    state.alarmPending = 2;
    state.alarmTimer = 1.0;
    pushLog("护盾失效，警报启动：兵营增援即将出动！", "warn");
  }

  function spawnAlarmGuards() {
    const spots = [{ x: 392, y: 322 }, { x: 438, y: 322 }];
    let created = 0;
    for (let index = 0; index < spots.length; index += 1) {
      const spot = spots[index];
      if (circleHitsWorld(spot.x, spot.y, 15)) continue;
      const guard = makeGuard("alarmGuard" + (index + 1), spot.x, spot.y, [
        { x: spot.x, y: 390 },
        { x: 520, y: 420 }
      ]);
      guard.label = "警报增援";
      guard.hp = 75;
      guard.maxHp = 75;
      guard.damage = 7;
      guard.fireInterval = 0.95;
      guard.cooldown = 0.6 + index * 0.25;
      state.guards.push(guard);
      addRing(spot.x, spot.y, 10, 60, "rgba(255, 179, 92, 0.85)", 0.45);
      created += 1;
    }
    if (created > 0) pushLog("兵营增援出动：注意侧翼！", "bad");
  }

  function damagePlayer(amount) {
    if (state.mode !== "playing" || !state.player.alive) return;
    if (state.player.invuln > 0) {
      spawnSparks(state.player.x, state.player.y, "#8fefff", 2);
      return;
    }
    state.player.hp = Math.max(0, state.player.hp - amount);
    state.player.hitFlash = 0.16;
    addShake(2.4);
    addFloat("-" + amount, state.player.x + (Math.random() * 12 - 6), state.player.y - 26, "#ffb09b", 13);
    spawnSparks(state.player.x, state.player.y, "#ff9a7b", 5);
    if (state.player.hp <= 0) {
      state.player.alive = false;
      state.mode = "dead";
      state.deadTimer = 2.2;
      state.stats.deaths += 1;
      input.mouse.down = false;
      burst(state.player.x, state.player.y, "#ffb36b", 26);
      addRing(state.player.x, state.player.y, 10, 72, "rgba(255, 170, 110, 0.85)", 0.5);
      addShake(8);
      pushLog("坦克被击毁，2 秒后重新部署。", "bad");
    }
  }

  function respawnPlayer() {
    const player = state.player;
    player.x = 640;
    player.y = 744;
    player.hp = player.maxHp;
    player.alive = true;
    player.bodyAngle = -Math.PI / 2;
    player.aimAngle = -Math.PI / 2;
    player.fireCooldown = 0.35;
    player.invuln = 1.5;
    player.hitFlash = 0;
    state.mode = "playing";
    state.deadTimer = 0;
    state.bullets = state.bullets.filter(function (bullet) { return bullet.owner === "player"; });
    addRing(player.x, player.y, 12, 82, "rgba(105, 227, 245, 0.8)", 0.5);
    pushLog("重新部署完成。", "info");
  }

  // ---------------------------------------------------------------------------
  // 开火与弹道
  // ---------------------------------------------------------------------------

  function firePlayerBullet() {
    const player = state.player;
    const angle = player.aimAngle;
    const muzzleX = player.x + Math.cos(angle) * 23;
    const muzzleY = player.y + Math.sin(angle) * 23;
    state.bullets.push({
      owner: "player",
      x: muzzleX,
      y: muzzleY,
      vx: Math.cos(angle) * 980,
      vy: Math.sin(angle) * 980,
      r: 3.4,
      life: 1.35,
      damage: 20
    });
    state.stats.shotsFired += 1;
    player.fireCooldown = 0.22;
    addShake(0.35);
    spawnSparks(muzzleX, muzzleY, "#ffe7a6", 2);
  }

  function fireEnemyBullet(source, angle, speed, damage) {
    const radius = source.radius || 15;
    const x = source.x + Math.cos(angle) * (radius + 9);
    const y = source.y + Math.sin(angle) * (radius + 9);
    state.bullets.push({
      owner: "enemy",
      x: x,
      y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      r: 4.2,
      life: 2.8,
      damage: damage
    });
    spawnSparks(x, y, "#ffac72", 2);
  }

  function targetHitTest(object, x, y, radius) {
    if (object.kind === "turret" || object.kind === "guard") {
      return circleCircleHit(x, y, radius, object.x, object.y, object.radius);
    }
    return circleRectHit(x, y, radius, object);
  }

  function findPlayerBulletTarget(x, y, radius) {
    for (const turret of state.turrets) {
      if (turret.alive && targetHitTest(turret, x, y, radius)) return turret;
    }
    for (const guard of state.guards) {
      if (guard.alive && targetHitTest(guard, x, y, radius)) return guard;
    }
    if ((state.gate.state === "closed" || state.gate.state === "opening") && targetHitTest(state.gate, x, y, radius)) return state.gate;
    if (state.breach.state === "intact" && targetHitTest(state.breach, x, y, radius)) return state.breach;
    if (state.winch.state === "alive" && targetHitTest(state.winch, x, y, radius)) return state.winch;
    if (state.repair.state === "alive" && targetHitTest(state.repair, x, y, radius)) return state.repair;
    if (state.pylon.state === "alive" && targetHitTest(state.pylon, x, y, radius)) return state.pylon;
    if (state.core.state === "alive" && targetHitTest(state.core, x, y, radius)) return state.core;
    return null;
  }

  function findBulletBlocker(x, y, radius) {
    const colliders = getBlockingColliders();
    for (const collider of colliders) {
      if (typeof collider.radius === "number") {
        if (circleCircleHit(x, y, radius, collider.x, collider.y, collider.radius)) return collider;
      } else if (circleRectHit(x, y, radius, collider)) {
        return collider;
      }
    }
    return null;
  }

  function updateBullets(deltaTime) {
    for (const bullet of state.bullets) {
      if (bullet.dead) continue;
      bullet.life -= deltaTime;
      if (bullet.life <= 0) {
        bullet.dead = true;
        continue;
      }
      const speed = Math.hypot(bullet.vx, bullet.vy);
      const steps = Math.max(1, Math.ceil((speed * deltaTime) / 7));
      const stepX = (bullet.vx * deltaTime) / steps;
      const stepY = (bullet.vy * deltaTime) / steps;

      for (let step = 0; step < steps && !bullet.dead; step += 1) {
        bullet.x += stepX;
        bullet.y += stepY;

        if (bullet.owner === "player") {
          const target = findPlayerBulletTarget(bullet.x, bullet.y, bullet.r);
          if (target) {
            state.stats.shotsHit += 1;
            damageObject(target, bullet.damage, bullet.x, bullet.y);
            bullet.dead = true;
            break;
          }
          const blocker = findBulletBlocker(bullet.x, bullet.y, bullet.r);
          if (blocker) {
            spawnSparks(bullet.x, bullet.y, "#ffd79a", 3);
            bullet.dead = true;
            break;
          }
        } else {
          const player = state.player;
          if (state.mode === "playing" && player.alive && circleCircleHit(bullet.x, bullet.y, bullet.r, player.x, player.y, player.radius)) {
            damagePlayer(bullet.damage);
            bullet.dead = true;
            break;
          }
          const blocker = findBulletBlocker(bullet.x, bullet.y, bullet.r);
          if (blocker) {
            spawnSparks(bullet.x, bullet.y, "#ffb15c", 2);
            bullet.dead = true;
            break;
          }
        }

        if (bullet.x < -24 || bullet.x > WORLD_W + 24 || bullet.y < -24 || bullet.y > WORLD_H + 24) {
          bullet.dead = true;
          break;
        }
      }
    }
    state.bullets = state.bullets.filter(function (bullet) { return !bullet.dead; });
  }

  // ---------------------------------------------------------------------------
  // 每帧更新
  // ---------------------------------------------------------------------------

  function updatePlayer(deltaTime) {
    const player = state.player;
    player.fireCooldown = Math.max(0, player.fireCooldown - deltaTime);
    player.invuln = Math.max(0, player.invuln - deltaTime);
    player.hitFlash = Math.max(0, player.hitFlash - deltaTime);

    let dx = 0;
    let dy = 0;
    if (input.keys.has("KeyA") || input.keys.has("ArrowLeft")) dx -= 1;
    if (input.keys.has("KeyD") || input.keys.has("ArrowRight")) dx += 1;
    if (input.keys.has("KeyW") || input.keys.has("ArrowUp")) dy -= 1;
    if (input.keys.has("KeyS") || input.keys.has("ArrowDown")) dy += 1;
    if (dx !== 0 || dy !== 0) {
      const length = Math.hypot(dx, dy);
      dx /= length;
      dy /= length;
      moveCircle(player, dx * 190 * deltaTime, dy * 190 * deltaTime, player.radius);
      player.bodyAngle = Math.atan2(dy, dx);
    }

    player.aimAngle = Math.atan2(input.mouse.y - player.y, input.mouse.x - player.x);
    if ((input.mouse.down || input.keys.has("Space")) && player.fireCooldown <= 0) {
      firePlayerBullet();
    }
  }

  function updateTurrets(deltaTime) {
    const player = state.player;
    for (const turret of state.turrets) {
      turret.hitFlash = Math.max(0, turret.hitFlash - deltaTime);
      if (!turret.alive) continue;
      turret.cooldown -= deltaTime;
      const dx = player.x - turret.x;
      const dy = player.y - turret.y;
      const distance = Math.hypot(dx, dy);
      const canSee = distance <= turret.range && (turret.ignoreLOS || hasLineOfSight(turret.x, turret.y, player.x, player.y));
      if (canSee) {
        turret.angle = Math.atan2(dy, dx);
        if (turret.cooldown <= 0) {
          fireEnemyBullet(turret, turret.angle, 420, turret.damage);
          turret.cooldown = turret.fireInterval * (0.9 + Math.random() * 0.2);
        }
      } else {
        turret.angle += deltaTime * 0.35;
      }
    }
  }

  function updateGuards(deltaTime) {
    const player = state.player;
    for (const guard of state.guards) {
      guard.hitFlash = Math.max(0, guard.hitFlash - deltaTime);
      if (!guard.alive) continue;
      guard.cooldown -= deltaTime;
      const dx = player.x - guard.x;
      const dy = player.y - guard.y;
      const distance = Math.hypot(dx, dy);
      const canSee = distance <= guard.range && hasLineOfSight(guard.x, guard.y, player.x, player.y);

      if (canSee) {
        guard.turretAngle = Math.atan2(dy, dx);
        if (distance > 170) {
          guard.angle = Math.atan2(dy, dx);
          moveCircle(guard, Math.cos(guard.angle) * 76 * deltaTime, Math.sin(guard.angle) * 76 * deltaTime, guard.radius);
        }
        if (guard.cooldown <= 0) {
          fireEnemyBullet(guard, guard.turretAngle, 380, guard.damage);
          guard.cooldown = guard.fireInterval * (0.9 + Math.random() * 0.2);
        }
      } else {
        const waypoint = guard.waypoints[guard.waypointIndex];
        const wx = waypoint.x - guard.x;
        const wy = waypoint.y - guard.y;
        const waypointDistance = Math.hypot(wx, wy);
        if (waypointDistance < 10) {
          guard.waypointIndex = (guard.waypointIndex + 1) % guard.waypoints.length;
        } else {
          guard.angle = Math.atan2(wy, wx);
          guard.turretAngle = guard.angle;
          moveCircle(guard, Math.cos(guard.angle) * 52 * deltaTime, Math.sin(guard.angle) * 52 * deltaTime, guard.radius);
        }
      }
    }
  }

  function updateGate(deltaTime) {
    const gate = state.gate;
    if (gate.state === "opening") {
      gate.openT -= deltaTime;
      if (gate.openT <= 0) {
        gate.openT = 0;
        gate.state = "open";
        const center = centerOf(gate);
        addRing(center.x, center.y, 16, 86, "rgba(134, 228, 167, 0.8)", 0.5);
        pushLog("正门已开启：内院入口打开。", "good");
      }
    }
  }

  function updateRepair(deltaTime) {
    const repair = state.repair;
    if (repair.state !== "alive") return;
    repair.timer -= deltaTime;
    if (repair.timer > 0) return;
    repair.timer = 0.75;

    const candidates = [];
    if ((state.gate.state === "closed" || state.gate.state === "opening") && state.gate.hp < state.gate.maxHp) candidates.push(state.gate);
    if (state.breach.state === "intact" && state.breach.hp < state.breach.maxHp) candidates.push(state.breach);
    if (state.pylon.state === "alive" && state.pylon.hp < state.pylon.maxHp) candidates.push(state.pylon);
    if (state.winch.state === "alive" && state.winch.hp < state.winch.maxHp) candidates.push(state.winch);
    if (state.core.state === "alive" && state.core.hp < state.core.maxHp) candidates.push(state.core);
    for (const turret of state.turrets) {
      if (turret.alive && turret.hp < turret.maxHp) candidates.push(turret);
    }

    let best = null;
    let missing = 0;
    for (const candidate of candidates) {
      const gap = candidate.maxHp - candidate.hp;
      if (gap > missing) {
        best = candidate;
        missing = gap;
      }
    }
    if (!best) return;

    const heal = Math.min(10, missing);
    best.hp = Math.min(best.maxHp, best.hp + heal);
    const point = typeof best.radius === "number" ? { x: best.x, y: best.y } : centerOf(best);
    addFloat("+" + heal, point.x, point.y - 9, "#91efb4", 12);
    spawnSparks(point.x, point.y, "#91efb4", 4);
    addRing(point.x, point.y, 6, 30, "rgba(145, 239, 180, 0.72)", 0.25);
  }

  function updateFlameTrap(deltaTime) {
    const trap = state.flameTrap;
    if (state.pylon.state !== "alive") {
      trap.phase = "idle";
      trap.timer = 0;
      trap.cooldown = 0;
      trap.tickTimer = 0;
      return;
    }

    if (trap.phase === "cooldown") {
      trap.cooldown -= deltaTime;
      if (trap.cooldown <= 0) {
        trap.cooldown = 0;
        trap.phase = "idle";
      }
      return;
    }

    const player = state.player;
    const overlapping = circleRectHit(player.x, player.y, player.radius, FLAME_ZONE);

    if (trap.phase === "idle") {
      if (overlapping) {
        trap.phase = "warning";
        trap.timer = 0.65;
        addRing(FLAME_ZONE.x + FLAME_ZONE.w / 2, FLAME_ZONE.y + FLAME_ZONE.h / 2, 12, 58, "rgba(255, 179, 92, 0.8)", 0.4);
        if (!trap.warnedOnce) {
          trap.warnedOnce = true;
          pushLog("喷火机关预热——离开警戒区！", "warn");
        }
      }
      return;
    }

    if (trap.phase === "warning") {
      trap.timer -= deltaTime;
      if (trap.timer <= 0) {
        trap.phase = "burning";
        trap.timer = 1.05;
        trap.tickTimer = 0;
        addShake(2);
      }
      return;
    }

    if (trap.phase === "burning") {
      trap.timer -= deltaTime;
      trap.tickTimer -= deltaTime;
      if (overlapping && trap.tickTimer <= 0) {
        trap.tickTimer = 0.3;
        damagePlayer(14);
      }
      if (trap.timer <= 0) {
        trap.phase = "cooldown";
        trap.cooldown = 2.0;
        trap.timer = 0;
        trap.tickTimer = 0;
      }
    }
  }

  function updateAlarm(deltaTime) {
    if (!state.alarmTriggered || state.alarmPending <= 0) return;
    state.alarmTimer -= deltaTime;
    if (state.alarmTimer <= 0) {
      state.alarmPending = 0;
      spawnAlarmGuards();
    }
  }

  function updateEffects(deltaTime) {
    for (const particle of state.particles) {
      particle.x += particle.vx * deltaTime;
      particle.y += particle.vy * deltaTime;
      particle.vx *= 0.96;
      particle.vy *= 0.96;
      particle.life -= deltaTime;
    }
    state.particles = state.particles.filter(function (particle) { return particle.life > 0; });

    for (const float of state.floats) {
      float.y += float.vy * deltaTime;
      float.life -= deltaTime;
    }
    state.floats = state.floats.filter(function (float) { return float.life > 0; });

    for (const ring of state.rings) ring.life -= deltaTime;
    state.rings = state.rings.filter(function (ring) { return ring.life > 0; });

    for (const object of [state.gate, state.breach, state.winch, state.pylon, state.core, state.repair, state.player]) {
      if (object.hitFlash > 0) object.hitFlash = Math.max(0, object.hitFlash - deltaTime);
    }

    state.shieldPulse = Math.max(0, state.shieldPulse - deltaTime * 1.7);
    state.shake = Math.max(0, state.shake - deltaTime * 26);
  }

  function updateGame(deltaTime) {
    state.time += deltaTime;
    state.stats.time += deltaTime;
    updatePlayer(deltaTime);
    updateTurrets(deltaTime);
    updateGuards(deltaTime);
    updateGate(deltaTime);
    updateRepair(deltaTime);
    updateFlameTrap(deltaTime);
    updateAlarm(deltaTime);
    updateBullets(deltaTime);
  }

  function update(deltaTime) {
    if (view.paused) return;
    if (state.mode === "playing") {
      updateGame(deltaTime);
    } else if (state.mode === "dead") {
      state.deadTimer -= deltaTime;
      if (state.deadTimer <= 0) respawnPlayer();
    }
    updateEffects(deltaTime);
  }

  // ---------------------------------------------------------------------------
  // 绘制
  // ---------------------------------------------------------------------------

  function drawBackground(context) {
    context.fillStyle = "#071217";
    context.fillRect(-30, -30, WORLD_W + 60, WORLD_H + 60);

    const glow = context.createRadialGradient(640, 320, 40, 640, 320, 760);
    glow.addColorStop(0, "rgba(41, 90, 102, 0.22)");
    glow.addColorStop(0.5, "rgba(14, 40, 48, 0.16)");
    glow.addColorStop(1, "rgba(3, 10, 13, 0)");
    context.fillStyle = glow;
    context.fillRect(0, 0, WORLD_W, WORLD_H);

    context.save();
    context.strokeStyle = "rgba(77, 134, 146, 0.095)";
    context.lineWidth = 1;
    for (let x = 0; x <= WORLD_W; x += 40) {
      context.beginPath();
      context.moveTo(x + 0.5, 0);
      context.lineTo(x + 0.5, WORLD_H);
      context.stroke();
    }
    for (let y = 0; y <= WORLD_H; y += 40) {
      context.beginPath();
      context.moveTo(0, y + 0.5);
      context.lineTo(WORLD_W, y + 0.5);
      context.stroke();
    }
    context.strokeStyle = "rgba(77, 134, 146, 0.16)";
    for (let x = 0; x <= WORLD_W; x += 200) {
      context.beginPath();
      context.moveTo(x + 0.5, 0);
      context.lineTo(x + 0.5, WORLD_H);
      context.stroke();
    }
    for (let y = 0; y <= WORLD_H; y += 200) {
      context.beginPath();
      context.moveTo(0, y + 0.5);
      context.lineTo(WORLD_W, y + 0.5);
      context.stroke();
    }
    context.restore();

    // 城外进场道路
    context.save();
    context.fillStyle = "rgba(42, 73, 82, 0.34)";
    context.fillRect(556, 620, 168, 180);
    context.strokeStyle = "rgba(112, 164, 176, 0.16)";
    context.lineWidth = 1;
    for (let y = 636; y < 800; y += 26) {
      context.beginPath();
      context.moveTo(568, y + 0.5);
      context.lineTo(712, y + 0.5);
      context.stroke();
    }
    context.setLineDash([13, 10]);
    context.strokeStyle = "rgba(105, 227, 245, 0.22)";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(640, 650);
    context.lineTo(640, 800);
    context.stroke();
    context.setLineDash([]);
    context.fillStyle = "rgba(140, 183, 192, 0.38)";
    context.font = labelFont(11, 600);
    context.textAlign = "center";
    context.fillText("攻方部署区", 640, 788);
    context.restore();
  }

  function drawCourtyard(context) {
    context.save();
    context.beginPath();
    context.rect(278, 108, 724, 484);
    context.clip();
    context.fillStyle = "#10262d";
    context.fillRect(278, 108, 724, 484);

    const light = context.createLinearGradient(0, 108, 0, 592);
    light.addColorStop(0, "rgba(67, 123, 136, 0.16)");
    light.addColorStop(0.55, "rgba(28, 62, 72, 0.06)");
    light.addColorStop(1, "rgba(2, 8, 10, 0.18)");
    context.fillStyle = light;
    context.fillRect(278, 108, 724, 484);

    context.strokeStyle = "rgba(102, 158, 170, 0.12)";
    context.lineWidth = 1;
    for (let x = 278; x <= 1002; x += 36) {
      context.beginPath();
      context.moveTo(x + 0.5, 108);
      context.lineTo(x + 0.5, 592);
      context.stroke();
    }
    for (let y = 108; y <= 592; y += 36) {
      context.beginPath();
      context.moveTo(278, y + 0.5);
      context.lineTo(1002, y + 0.5);
      context.stroke();
    }
    context.strokeStyle = "rgba(105, 227, 245, 0.075)";
    for (let x = 278 - 484; x < 1002; x += 48) {
      context.beginPath();
      context.moveTo(x, 592);
      context.lineTo(x + 484, 108);
      context.stroke();
    }

    // 内院地纹 / 主堡区
    const coreCenter = centerOf(state.core);
    context.strokeStyle = "rgba(255, 179, 92, 0.16)";
    context.lineWidth = 2;
    context.beginPath();
    context.arc(coreCenter.x, coreCenter.y, 150, 0, TAU);
    context.stroke();
    context.strokeStyle = "rgba(105, 227, 245, 0.13)";
    context.lineWidth = 1;
    context.beginPath();
    context.arc(coreCenter.x, coreCenter.y, 136, 0, TAU);
    context.stroke();
    for (let index = 0; index < 12; index += 1) {
      const angle = (index / 12) * TAU;
      context.beginPath();
      context.moveTo(coreCenter.x + Math.cos(angle) * 138, coreCenter.y + Math.sin(angle) * 138);
      context.lineTo(coreCenter.x + Math.cos(angle) * 148, coreCenter.y + Math.sin(angle) * 148);
      context.stroke();
    }
    context.fillStyle = "rgba(139, 181, 190, 0.23)";
    context.font = monoFont(11, 500);
    context.textAlign = "left";
    context.fillText("INNER COURT / 内院", 300, 574);
    context.textAlign = "right";
    context.fillText("FORTIFIED ZONE", 984, 134);
    context.restore();

    context.save();
    context.strokeStyle = "rgba(116, 168, 180, 0.28)";
    context.lineWidth = 1.5;
    context.strokeRect(278.5, 108.5, 723, 483);
    context.restore();
  }

  function drawWallBlock(context, rect) {
    context.save();
    context.fillStyle = COLORS.wall;
    context.fillRect(rect.x, rect.y, rect.w, rect.h);

    context.fillStyle = "rgba(147, 197, 207, 0.19)";
    context.fillRect(rect.x, rect.y, rect.w, 3);
    context.fillRect(rect.x, rect.y, 3, rect.h);
    context.fillStyle = "rgba(0, 0, 0, 0.25)";
    context.fillRect(rect.x, rect.y + rect.h - 3, rect.w, 3);
    context.fillRect(rect.x + rect.w - 3, rect.y, 3, rect.h);

    context.strokeStyle = "rgba(119, 171, 183, 0.33)";
    context.lineWidth = 1;
    context.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1);

    context.strokeStyle = "rgba(9, 23, 28, 0.42)";
    context.lineWidth = 1;
    if (rect.w >= rect.h) {
      for (let x = rect.x + 34; x < rect.x + rect.w - 8; x += 34) {
        context.beginPath();
        context.moveTo(x + 0.5, rect.y + 4);
        context.lineTo(x + 0.5, rect.y + rect.h - 4);
        context.stroke();
      }
    } else {
      for (let y = rect.y + 34; y < rect.y + rect.h - 8; y += 34) {
        context.beginPath();
        context.moveTo(rect.x + 4, y + 0.5);
        context.lineTo(rect.x + rect.w - 4, y + 0.5);
        context.stroke();
      }
    }
    context.restore();
  }

  function drawFortressWalls(context) {
    context.save();
    context.fillStyle = "rgba(0, 0, 0, 0.25)";
    for (const rect of WALL_RECTS) {
      context.fillRect(rect.x + 4, rect.y + 6, rect.w, rect.h);
    }
    context.restore();
    for (const rect of WALL_RECTS) drawWallBlock(context, rect);

    // 纯视觉的角堡压边，不额外增加碰撞。
    context.save();
    context.fillStyle = "#1f3841";
    context.strokeStyle = "rgba(132, 184, 194, 0.34)";
    context.lineWidth = 1;
    const corners = [
      [250, 80], [1002, 80], [250, 592], [1002, 592]
    ];
    for (const corner of corners) {
      context.fillRect(corner[0] - 7, corner[1] - 7, 42, 42);
      context.strokeRect(corner[0] - 6.5, corner[1] - 6.5, 41, 41);
      context.strokeStyle = "rgba(9, 23, 28, 0.5)";
      context.beginPath();
      context.moveTo(corner[0] + 10, corner[1] - 5);
      context.lineTo(corner[0] + 10, corner[1] + 33);
      context.stroke();
      context.strokeStyle = "rgba(132, 184, 194, 0.34)";
    }
    context.restore();

    // 顶部垛口
    context.save();
    context.fillStyle = "#203a43";
    context.strokeStyle = "rgba(125, 177, 188, 0.28)";
    context.lineWidth = 1;
    for (let x = 286; x < 1000; x += 44) {
      context.fillRect(x, 73, 20, 9);
      context.strokeRect(x + 0.5, 73.5, 19, 8);
    }
    context.restore();
  }

  function drawInnerBuildings(context) {
    for (const building of BUILDING_RECTS) {
      const center = centerOf(building);
      context.save();
      context.fillStyle = "rgba(0, 0, 0, 0.25)";
      context.fillRect(building.x + 4, building.y + 5, building.w, building.h);
      context.fillStyle = "#183039";
      context.fillRect(building.x, building.y, building.w, building.h);
      context.fillStyle = "rgba(136, 190, 200, 0.12)";
      context.fillRect(building.x + 7, building.y + 7, building.w - 14, 5);
      context.strokeStyle = "rgba(107, 157, 169, 0.35)";
      context.lineWidth = 1.2;
      context.strokeRect(building.x + 0.5, building.y + 0.5, building.w - 1, building.h - 1);
      context.strokeStyle = "rgba(9, 23, 28, 0.5)";
      for (let y = building.y + 27; y < building.y + building.h - 8; y += 22) {
        context.beginPath();
        context.moveTo(building.x + 8, y + 0.5);
        context.lineTo(building.x + building.w - 8, y + 0.5);
        context.stroke();
      }
      context.fillStyle = "rgba(170, 206, 213, 0.52)";
      context.font = labelFont(11, 600);
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(building.label, center.x, center.y);
      context.restore();
    }
  }

  function drawGate(context) {
    const gate = state.gate;
    const center = centerOf(gate);
    const progress = gate.state === "opening" ? 1 - gate.openT / gate.openDur : gate.state === "open" ? 1 : 0;

    context.save();
    if (gate.state === "broken") {
      context.fillStyle = "rgba(4, 11, 14, 0.9)";
      context.fillRect(gate.x, gate.y, gate.w, gate.h);
      context.fillStyle = "rgba(112, 77, 49, 0.85)";
      context.beginPath();
      context.moveTo(gate.x, gate.y + 4);
      context.lineTo(gate.x + 18, gate.y + 14);
      context.lineTo(gate.x + 7, gate.y + 27);
      context.lineTo(gate.x, gate.y + 27);
      context.closePath();
      context.fill();
      context.beginPath();
      context.moveTo(gate.x + gate.w, gate.y + 4);
      context.lineTo(gate.x + gate.w - 18, gate.y + 14);
      context.lineTo(gate.x + gate.w - 7, gate.y + 27);
      context.lineTo(gate.x + gate.w, gate.y + 27);
      context.closePath();
      context.fill();
    } else if (gate.state === "open" || gate.state === "opening") {
      context.fillStyle = "rgba(4, 11, 14, 0.78)";
      context.fillRect(gate.x, gate.y, gate.w, gate.h);
      const leafWidth = 50;
      const slide = progress * 44;
      drawGateLeaf(context, gate.x - slide, gate.y, leafWidth, gate.h, gate.hitFlash);
      drawGateLeaf(context, gate.x + 50 + slide, gate.y, leafWidth, gate.h, gate.hitFlash);
      context.fillStyle = "rgba(105, 227, 245, 0.11)";
      context.fillRect(gate.x + 48, gate.y + 2, 4, gate.h - 4);
    } else {
      drawGateLeaf(context, gate.x, gate.y, 50, gate.h, gate.hitFlash);
      drawGateLeaf(context, gate.x + 50, gate.y, 50, gate.h, gate.hitFlash);
    }
    context.restore();

    if (gate.state === "broken") {
      drawLabelBar(context, center.x, 578, 100, 0, COLORS.green, "正门 · 已炸开", true);
    } else if (gate.state === "open") {
      drawLabelBar(context, center.x, 578, 100, 0, COLORS.green, "正门 · 已开启", true);
    } else if (gate.state === "opening") {
      drawLabelBar(context, center.x, 578, 100, gate.hp / gate.maxHp, COLORS.amber, "正门 · 开启中", false);
    } else {
      drawLabelBar(context, center.x, 578, 100, gate.hp / gate.maxHp, COLORS.amber, "正门 · HP " + Math.ceil(gate.hp), false);
    }
  }

  function drawGateLeaf(context, x, y, width, height, hitFlash) {
    context.save();
    context.fillStyle = hitFlash > 0 ? "#ffdda5" : "#6d5639";
    context.fillRect(x, y, width, height);
    context.strokeStyle = "rgba(24, 19, 14, 0.8)";
    context.lineWidth = 1;
    context.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
    context.strokeStyle = "rgba(255, 203, 131, 0.4)";
    for (let bx = x + 8; bx < x + width; bx += 9) {
      context.beginPath();
      context.moveTo(bx + 0.5, y + 4);
      context.lineTo(bx + 0.5, y + height - 4);
      context.stroke();
    }
    context.fillStyle = "rgba(9, 18, 21, 0.52)";
    context.fillRect(x + 2, y + height / 2 - 2, width - 4, 4);
    context.restore();
  }

  function drawBreach(context) {
    const breach = state.breach;
    const center = centerOf(breach);
    if (breach.state === "broken") {
      context.save();
      context.fillStyle = "rgba(4, 11, 14, 0.88)";
      context.fillRect(breach.x, breach.y, breach.w, breach.h);
      context.fillStyle = "rgba(112, 77, 49, 0.86)";
      for (let index = 0; index < 4; index += 1) {
        const yy = breach.y + 10 + index * 25;
        context.fillRect(breach.x - 7 + (index % 2) * 5, yy, 16, 13);
        context.fillRect(breach.x + breach.w - 8 - (index % 2) * 4, yy + 6, 16, 12);
      }
      context.restore();
      drawLabelBar(context, 172, 380, 116, 0, COLORS.green, "西侧缺口 · 已打开", true);
      return;
    }

    drawWallBlock(context, breach);
    context.save();
    context.strokeStyle = "rgba(255, 179, 92, 0.6)";
    context.lineWidth = 1.2;
    context.setLineDash([5, 5]);
    context.strokeRect(breach.x - 3.5, breach.y - 3.5, breach.w + 7, breach.h + 7);
    context.setLineDash([]);
    context.strokeStyle = "rgba(7, 18, 22, 0.8)";
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(breach.x + 15, breach.y + 8);
    context.lineTo(breach.x + 8, breach.y + 27);
    context.lineTo(breach.x + 19, breach.y + 42);
    context.lineTo(breach.x + 9, breach.y + 59);
    context.lineTo(breach.x + 17, breach.y + 78);
    context.lineTo(breach.x + 10, breach.y + 93);
    context.stroke();
    context.fillStyle = breach.hitFlash > 0 ? "rgba(255, 238, 185, 0.35)" : "rgba(255, 179, 92, 0.08)";
    context.fillRect(breach.x, breach.y, breach.w, breach.h);
    context.restore();

    drawLabelBar(context, 172, 380, 116, breach.hp / breach.maxHp, COLORS.amber, "西侧爆破点 · HP " + Math.ceil(breach.hp), false);
  }

  function drawWinch(context) {
    const winch = state.winch;
    const center = centerOf(winch);
    context.save();
    context.fillStyle = "rgba(0, 0, 0, 0.3)";
    context.fillRect(winch.x + 3, winch.y + 4, winch.w, winch.h);
    if (winch.state === "alive") {
      const pulse = 0.5 + 0.5 * Math.sin(state.time * 4.2);
      context.fillStyle = "#26353b";
      context.fillRect(winch.x, winch.y, winch.w, winch.h);
      context.strokeStyle = "rgba(255, 179, 92, " + (0.55 + pulse * 0.3) + ")";
      context.lineWidth = 1.4;
      context.strokeRect(winch.x + 0.5, winch.y + 0.5, winch.w - 1, winch.h - 1);
      context.save();
      context.translate(center.x, center.y);
      context.rotate(state.time * 1.6);
      context.strokeStyle = "#ffc477";
      context.lineWidth = 2.4;
      context.beginPath();
      context.arc(0, 0, 11, 0, TAU);
      context.stroke();
      for (let index = 0; index < 4; index += 1) {
        const angle = (index / 4) * TAU;
        context.beginPath();
        context.moveTo(Math.cos(angle) * 3, Math.sin(angle) * 3);
        context.lineTo(Math.cos(angle) * 11, Math.sin(angle) * 11);
        context.stroke();
      }
      context.fillStyle = "#ffcb86";
      context.beginPath();
      context.arc(0, 0, 2.5, 0, TAU);
      context.fill();
      context.restore();
      drawLabelBar(context, center.x, winch.y - 10, 76, winch.hp / winch.maxHp, COLORS.amber, "闸门绞盘 · HP " + Math.ceil(winch.hp), false);
    } else {
      context.fillStyle = "#172429";
      context.fillRect(winch.x, winch.y, winch.w, winch.h);
      context.strokeStyle = "rgba(255, 179, 92, 0.28)";
      context.lineWidth = 1.4;
      context.strokeRect(winch.x + 0.5, winch.y + 0.5, winch.w - 1, winch.h - 1);
      context.strokeStyle = "rgba(180, 202, 207, 0.3)";
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(winch.x + 12, winch.y + 8);
      context.lineTo(winch.x + winch.w - 12, winch.y + winch.h - 8);
      context.moveTo(winch.x + winch.w - 12, winch.y + 8);
      context.lineTo(winch.x + 12, winch.y + winch.h - 8);
      context.stroke();
      drawLabelBar(context, center.x, winch.y - 10, 76, 0, COLORS.green, "闸门绞盘 · 已损毁", true);
    }
    context.restore();
  }

  function drawPylon(context) {
    const pylon = state.pylon;
    const center = centerOf(pylon);
    context.save();
    context.fillStyle = "rgba(0, 0, 0, 0.32)";
    context.fillRect(pylon.x + 4, pylon.y + 5, pylon.w, pylon.h);
    if (pylon.state === "alive") {
      const pulse = 0.5 + 0.5 * Math.sin(state.time * 3.6);
      context.fillStyle = "#193039";
      context.fillRect(pylon.x, pylon.y, pylon.w, pylon.h);
      context.strokeStyle = "rgba(105, 227, 245, 0.68)";
      context.lineWidth = 1.4;
      context.strokeRect(pylon.x + 0.5, pylon.y + 0.5, pylon.w - 1, pylon.h - 1);
      context.fillStyle = "rgba(105, 227, 245, 0.08)";
      context.fillRect(pylon.x + 6, pylon.y + 6, pylon.w - 12, pylon.h - 12);
      context.save();
      context.translate(center.x, center.y);
      context.rotate(state.time * 1.2);
      context.strokeStyle = "rgba(105, 227, 245, " + (0.5 + pulse * 0.4) + ")";
      context.lineWidth = 2;
      context.beginPath();
      context.arc(0, 0, 16, 0, TAU);
      context.stroke();
      for (let index = 0; index < 3; index += 1) {
        const angle = (index / 3) * TAU;
        context.beginPath();
        context.moveTo(Math.cos(angle) * 7, Math.sin(angle) * 7);
        context.lineTo(Math.cos(angle) * 20, Math.sin(angle) * 20);
        context.stroke();
      }
      context.fillStyle = "rgba(172, 247, 255, " + (0.65 + pulse * 0.3) + ")";
      context.beginPath();
      context.arc(0, 0, 6, 0, TAU);
      context.fill();
      context.restore();

      // 供能束：主堡护盾在线时可见。
      const coreCenter = centerOf(state.core);
      context.save();
      context.strokeStyle = "rgba(105, 227, 245, 0.3)";
      context.lineWidth = 1.5;
      context.setLineDash([5, 7]);
      context.lineDashOffset = -state.time * 18;
      context.beginPath();
      context.moveTo(center.x, center.y);
      context.lineTo(coreCenter.x, coreCenter.y);
      context.stroke();
      context.restore();

      drawLabelBar(context, center.x, 342, 88, pylon.hp / pylon.maxHp, COLORS.cyan, "护盾供能塔 · HP " + Math.ceil(pylon.hp), false);
    } else {
      context.fillStyle = "#17252b";
      context.fillRect(pylon.x, pylon.y, pylon.w, pylon.h);
      context.strokeStyle = "rgba(105, 227, 245, 0.24)";
      context.lineWidth = 1.4;
      context.strokeRect(pylon.x + 0.5, pylon.y + 0.5, pylon.w - 1, pylon.h - 1);
      context.strokeStyle = "rgba(180, 202, 207, 0.28)";
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(center.x - 14, center.y - 14);
      context.lineTo(center.x + 12, center.y + 15);
      context.moveTo(center.x + 14, center.y - 14);
      context.lineTo(center.x - 12, center.y + 15);
      context.stroke();
      drawLabelBar(context, center.x, 342, 88, 0, COLORS.green, "护盾供能塔 · 已摧毁", true);
    }
    context.restore();
  }

  function drawRepair(context) {
    const repair = state.repair;
    const center = centerOf(repair);
    context.save();
    context.fillStyle = "rgba(0, 0, 0, 0.32)";
    context.fillRect(repair.x + 3, repair.y + 4, repair.w, repair.h);

    if (repair.state === "alive") {
      const pulse = 0.5 + 0.5 * Math.sin(state.time * 4.6);
      context.fillStyle = "#17352c";
      context.fillRect(repair.x, repair.y, repair.w, repair.h);
      context.strokeStyle = "rgba(145, 239, 180, " + (0.58 + pulse * 0.28) + ")";
      context.lineWidth = 1.5;
      context.strokeRect(repair.x + 0.5, repair.y + 0.5, repair.w - 1, repair.h - 1);
      context.fillStyle = "rgba(145, 239, 180, 0.09)";
      context.fillRect(repair.x + 5, repair.y + 5, repair.w - 10, repair.h - 10);

      context.save();
      context.translate(center.x, center.y);
      context.strokeStyle = "rgba(145, 239, 180, " + (0.6 + pulse * 0.3) + ")";
      context.lineWidth = 2;
      context.beginPath();
      context.arc(0, 0, 12, 0, TAU);
      context.stroke();
      context.beginPath();
      context.arc(0, 0, 18, state.time * 0.9, state.time * 0.9 + Math.PI * 1.2);
      context.stroke();
      context.fillStyle = "#a9f5c2";
      context.fillRect(-2.5, -8, 5, 16);
      context.fillRect(-8, -2.5, 16, 5);
      context.restore();
      drawLabelBar(context, center.x, repair.y - 10, 90, repair.hp / repair.maxHp, COLORS.green, "维修信标 · HP " + Math.ceil(repair.hp), false);
    } else {
      context.fillStyle = "#162822";
      context.fillRect(repair.x, repair.y, repair.w, repair.h);
      context.strokeStyle = "rgba(145, 239, 180, 0.24)";
      context.lineWidth = 1.5;
      context.strokeRect(repair.x + 0.5, repair.y + 0.5, repair.w - 1, repair.h - 1);
      context.strokeStyle = "rgba(180, 202, 207, 0.3)";
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(center.x - 13, center.y - 13);
      context.lineTo(center.x + 13, center.y + 13);
      context.moveTo(center.x + 13, center.y - 13);
      context.lineTo(center.x - 13, center.y + 13);
      context.stroke();
      drawLabelBar(context, center.x, repair.y - 10, 90, 0, COLORS.green, "维修信标 · 已摧毁", true);
    }
    context.restore();
  }

  function drawFlameTrap(context) {
    const trap = state.flameTrap;
    const zone = FLAME_ZONE;
    const powered = state.pylon.state === "alive";
    const centerX = zone.x + zone.w / 2;
    const centerY = zone.y + zone.h / 2;

    context.save();
    context.fillStyle = powered ? "rgba(255, 150, 72, 0.075)" : "rgba(86, 105, 110, 0.08)";
    context.fillRect(zone.x, zone.y, zone.w, zone.h);
    context.strokeStyle = powered ? "rgba(255, 179, 92, 0.45)" : "rgba(110, 135, 142, 0.25)";
    context.lineWidth = 1.2;
    context.setLineDash([7, 5]);
    context.strokeRect(zone.x + 0.5, zone.y + 0.5, zone.w - 1, zone.h - 1);
    context.setLineDash([]);

    // 两个喷口
    for (let index = 0; index < 2; index += 1) {
      const vx = zone.x + 10 + index * 44;
      const vy = zone.y + 10;
      context.fillStyle = powered ? "#3a2d24" : "#222b2d";
      context.fillRect(vx, vy, 20, 10);
      context.strokeStyle = powered ? "rgba(255, 179, 92, 0.65)" : "rgba(110, 135, 142, 0.35)";
      context.lineWidth = 1;
      context.strokeRect(vx + 0.5, vy + 0.5, 19, 9);
      for (let line = 0; line < 3; line += 1) {
        context.beginPath();
        context.moveTo(vx + 4 + line * 5, vy + 2);
        context.lineTo(vx + 4 + line * 5, vy + 8);
        context.stroke();
      }
    }

    if (powered && trap.phase === "warning") {
      const blink = 0.45 + 0.45 * Math.abs(Math.sin(state.time * 18));
      context.strokeStyle = "rgba(255, 179, 92, " + blink + ")";
      context.lineWidth = 2.5;
      context.strokeRect(zone.x - 3, zone.y - 3, zone.w + 6, zone.h + 6);
      context.fillStyle = "rgba(255, 222, 160, 0.92)";
      context.font = labelFont(11, 700);
      context.textAlign = "center";
      context.fillText("预热", centerX, centerY - 2);
    }

    if (powered && trap.phase === "burning") {
      context.save();
      context.globalCompositeOperation = "lighter";
      const flame = context.createLinearGradient(0, zone.y + zone.h, 0, zone.y);
      flame.addColorStop(0, "rgba(255, 84, 38, 0.62)");
      flame.addColorStop(0.55, "rgba(255, 151, 61, 0.52)");
      flame.addColorStop(1, "rgba(255, 225, 150, 0.16)");
      context.fillStyle = flame;
      context.fillRect(zone.x, zone.y, zone.w, zone.h);
      for (let index = 0; index < 9; index += 1) {
        const fx = zone.x + 8 + index * 8.5;
        const height = 24 + 12 * Math.abs(Math.sin(state.time * 9 + index * 1.7));
        context.fillStyle = index % 2 === 0 ? "rgba(255, 174, 78, 0.68)" : "rgba(255, 105, 48, 0.55)";
        context.beginPath();
        context.moveTo(fx - 5, zone.y + zone.h - 4);
        context.quadraticCurveTo(fx - 2, zone.y + zone.h - height * 0.6, fx + Math.sin(state.time * 12 + index) * 3, zone.y + zone.h - height);
        context.quadraticCurveTo(fx + 3, zone.y + zone.h - height * 0.55, fx + 5, zone.y + zone.h - 4);
        context.closePath();
        context.fill();
      }
      context.restore();
    }

    if (!powered) {
      context.fillStyle = "rgba(131, 157, 163, 0.62)";
      context.font = labelFont(10, 600);
      context.textAlign = "center";
      context.fillText("喷火机关 · 已断电", centerX, centerY + 3);
    } else if (trap.phase !== "burning" && trap.phase !== "warning") {
      context.fillStyle = "rgba(255, 179, 92, 0.58)";
      context.font = labelFont(10, 600);
      context.textAlign = "center";
      context.fillText("喷火机关", centerX, centerY + 3);
    }
    context.restore();
  }

  function drawAlarm(context) {
    if (!state.alarmTriggered) return;
    const barracks = BUILDING_RECTS[0];
    const pulse = 0.5 + 0.5 * Math.sin(state.time * 8.5);
    context.save();
    context.strokeStyle = "rgba(255, 122, 98, " + (0.35 + pulse * 0.45) + ")";
    context.lineWidth = 2;
    context.strokeRect(barracks.x - 4.5, barracks.y - 4.5, barracks.w + 9, barracks.h + 9);
    context.fillStyle = "rgba(255, 177, 137, 0.92)";
    context.font = labelFont(11, 700);
    context.textAlign = "center";
    context.lineWidth = 3;
    context.strokeStyle = "rgba(3, 9, 11, 0.88)";
    const text = state.alarmPending > 0 ? "警报：增援出动中" : "警报：增援已出动";
    context.strokeText(text, barracks.x + barracks.w / 2, barracks.y - 11);
    context.fillText(text, barracks.x + barracks.w / 2, barracks.y - 11);
    context.restore();
  }

  function drawShield(context) {
    if (state.pylon.state !== "alive" || state.core.state !== "alive") return;
    const center = centerOf(state.core);
    const pulse = 0.5 + 0.5 * Math.sin(state.time * 3.8);
    const intensity = 0.13 + pulse * 0.035 + state.shieldPulse * 0.22;
    context.save();
    const gradient = context.createRadialGradient(center.x, center.y, 52, center.x, center.y, 124);
    gradient.addColorStop(0, "rgba(105, 227, 245, 0)");
    gradient.addColorStop(0.68, "rgba(105, 227, 245, " + (intensity * 0.42) + ")");
    gradient.addColorStop(0.9, "rgba(105, 227, 245, " + intensity + ")");
    gradient.addColorStop(1, "rgba(105, 227, 245, 0)");
    context.fillStyle = gradient;
    context.beginPath();
    context.arc(center.x, center.y, 124, 0, TAU);
    context.fill();

    context.strokeStyle = "rgba(121, 233, 250, " + (0.38 + pulse * 0.15 + state.shieldPulse * 0.25) + ")";
    context.lineWidth = 1.8;
    context.setLineDash([18, 9]);
    context.lineDashOffset = -state.time * 28;
    context.beginPath();
    context.arc(center.x, center.y, 116, 0, TAU);
    context.stroke();
    context.setLineDash([]);
    context.strokeStyle = "rgba(121, 233, 250, 0.16)";
    context.lineWidth = 1;
    context.beginPath();
    context.arc(center.x, center.y, 102, 0, TAU);
    context.stroke();
    context.restore();
  }

  function drawCore(context) {
    const core = state.core;
    const center = centerOf(core);
    const shielded = state.pylon.state === "alive";
    context.save();
    context.fillStyle = "rgba(0, 0, 0, 0.34)";
    context.fillRect(core.x + 5, core.y + 7, core.w, core.h);

    if (core.state === "alive") {
      context.fillStyle = "#2c2322";
      context.fillRect(core.x, core.y, core.w, core.h);
      context.fillStyle = "rgba(255, 190, 125, 0.08)";
      context.fillRect(core.x + 8, core.y + 8, core.w - 16, core.h - 16);
      context.strokeStyle = shielded ? "rgba(112, 190, 206, 0.55)" : "rgba(255, 154, 108, 0.68)";
      context.lineWidth = 2;
      context.strokeRect(core.x + 1, core.y + 1, core.w - 2, core.h - 2);
      context.strokeStyle = "rgba(255, 178, 112, 0.26)";
      context.lineWidth = 1;
      context.strokeRect(core.x + 12, core.y + 12, core.w - 24, core.h - 24);

      // 主堡中心反应堆
      const pulse = 0.5 + 0.5 * Math.sin(state.time * 3.1);
      context.save();
      context.translate(center.x, center.y);
      context.fillStyle = "rgba(255, 158, 91, " + (0.18 + pulse * 0.08) + ")";
      context.beginPath();
      context.arc(0, 0, 35, 0, TAU);
      context.fill();
      context.strokeStyle = shielded ? "rgba(127, 232, 249, 0.55)" : "rgba(255, 180, 111, 0.8)";
      context.lineWidth = 2;
      context.beginPath();
      context.arc(0, 0, 22, 0, TAU);
      context.stroke();
      context.fillStyle = shielded ? "rgba(151, 241, 255, " + (0.6 + pulse * 0.25) + ")" : "rgba(255, 208, 141, " + (0.75 + pulse * 0.2) + ")";
      context.beginPath();
      context.arc(0, 0, 9, 0, TAU);
      context.fill();
      context.strokeStyle = "rgba(255, 193, 127, 0.4)";
      context.lineWidth = 2;
      for (let index = 0; index < 4; index += 1) {
        const angle = (index / 4) * TAU + Math.PI / 4;
        context.beginPath();
        context.moveTo(Math.cos(angle) * 25, Math.sin(angle) * 25);
        context.lineTo(Math.cos(angle) * 34, Math.sin(angle) * 34);
        context.stroke();
      }
      context.restore();

      // 两侧翼墙
      context.fillStyle = "#201a1a";
      context.fillRect(core.x - 14, core.y + 34, 14, core.h - 68);
      context.fillRect(core.x + core.w, core.y + 34, 14, core.h - 68);
      context.strokeStyle = "rgba(255, 165, 105, 0.3)";
      context.lineWidth = 1;
      context.strokeRect(core.x - 14 + 0.5, core.y + 34 + 0.5, 13, core.h - 69);
      context.strokeRect(core.x + core.w + 0.5, core.y + 34 + 0.5, 13, core.h - 69);

      if (core.hitFlash > 0) {
        context.fillStyle = "rgba(255, 248, 220, " + clamp(core.hitFlash * 4, 0, 0.6) + ")";
        context.fillRect(core.x, core.y, core.w, core.h);
      }
      drawLabelBar(context, center.x, 158, 162, core.hp / core.maxHp, shielded ? COLORS.cyan : COLORS.red, "主堡核心 · " + (shielded ? "护盾保护" : "可攻击"), false);
    } else {
      context.fillStyle = "#181f22";
      context.fillRect(core.x, core.y, core.w, core.h);
      context.strokeStyle = "rgba(140, 162, 167, 0.3)";
      context.lineWidth = 2;
      context.strokeRect(core.x + 1, core.y + 1, core.w - 2, core.h - 2);
      context.strokeStyle = "rgba(6, 14, 16, 0.9)";
      context.lineWidth = 2.5;
      context.beginPath();
      context.moveTo(core.x + 20, core.y + 14);
      context.lineTo(core.x + 49, core.y + 55);
      context.lineTo(core.x + 34, core.y + 78);
      context.lineTo(core.x + 66, core.y + 110);
      context.moveTo(core.x + 104, core.y + 20);
      context.lineTo(core.x + 81, core.y + 49);
      context.lineTo(core.x + 101, core.y + 80);
      context.stroke();
      drawLabelBar(context, center.x, 158, 162, 0, COLORS.green, "主堡核心 · 已摧毁", true);
    }
    context.restore();
  }

  function drawTurrets(context) {
    for (const turret of state.turrets) {
      context.save();
      context.fillStyle = "rgba(0, 0, 0, 0.34)";
      context.beginPath();
      context.ellipse(turret.x + 2, turret.y + 5, turret.radius + 5, turret.radius + 1, 0, 0, TAU);
      context.fill();

      if (turret.alive) {
        context.fillStyle = "#352421";
        context.beginPath();
        context.arc(turret.x, turret.y, turret.radius, 0, TAU);
        context.fill();
        context.strokeStyle = "rgba(255, 139, 100, 0.62)";
        context.lineWidth = 2;
        context.beginPath();
        context.arc(turret.x, turret.y, turret.radius - 1, 0, TAU);
        context.stroke();
        context.fillStyle = "#572c26";
        context.beginPath();
        context.arc(turret.x, turret.y, turret.radius * 0.6, 0, TAU);
        context.fill();

        context.save();
        context.translate(turret.x, turret.y);
        context.rotate(turret.angle);
        context.fillStyle = turret.hitFlash > 0 ? "#fff0ca" : "#bd6647";
        context.fillRect(-3.5, -5, turret.radius + 17, 10);
        context.fillStyle = "#ffbd83";
        context.fillRect(turret.radius + 9, -6, 5, 12);
        context.restore();

        context.fillStyle = "rgba(255, 206, 143, 0.85)";
        context.beginPath();
        context.arc(turret.x, turret.y, 3, 0, TAU);
        context.fill();
        if (turret.hitFlash > 0) {
          context.fillStyle = "rgba(255, 246, 210, " + clamp(turret.hitFlash * 4, 0, 0.65) + ")";
          context.beginPath();
          context.arc(turret.x, turret.y, turret.radius, 0, TAU);
          context.fill();
        }
        drawLabelBar(context, turret.x, turret.y - turret.radius - 11, 52, turret.hp / turret.maxHp, COLORS.red, turret.label + " " + Math.ceil(turret.hp), false);
      } else {
        context.fillStyle = "#1a2427";
        context.beginPath();
        context.arc(turret.x, turret.y, turret.radius, 0, TAU);
        context.fill();
        context.strokeStyle = "rgba(125, 148, 154, 0.32)";
        context.lineWidth = 1.5;
        context.beginPath();
        context.arc(turret.x, turret.y, turret.radius - 1, 0, TAU);
        context.stroke();
        context.strokeStyle = "rgba(7, 16, 18, 0.9)";
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(turret.x - 9, turret.y - 9);
        context.lineTo(turret.x + 9, turret.y + 9);
        context.moveTo(turret.x + 9, turret.y - 9);
        context.lineTo(turret.x - 9, turret.y + 9);
        context.stroke();
      }
      context.restore();
    }
  }

  function drawTank(context, tank, palette, label, showBar) {
    const radius = tank.radius || 16;
    context.save();
    context.fillStyle = "rgba(0, 0, 0, 0.38)";
    context.beginPath();
    context.ellipse(tank.x + 2, tank.y + 5, radius * 1.3, radius * 0.92, 0, 0, TAU);
    context.fill();

    let alpha = 1;
    if (tank.invuln > 0) alpha = 0.64 + 0.36 * Math.abs(Math.sin(state.time * 14));
    context.globalAlpha = alpha;
    context.translate(tank.x, tank.y);
    context.rotate((tank.bodyAngle || -Math.PI / 2) + Math.PI / 2);

    context.fillStyle = palette.tread;
    roundRectPath(context, -radius - 3, -radius + 1, 7, radius * 2 - 2, 2);
    context.fill();
    roundRectPath(context, radius - 4, -radius + 1, 7, radius * 2 - 2, 2);
    context.fill();
    context.strokeStyle = "rgba(4, 12, 15, 0.55)";
    context.lineWidth = 1;
    for (let yy = -radius + 5; yy < radius - 3; yy += 5) {
      context.beginPath();
      context.moveTo(-radius - 2, yy + 0.5);
      context.lineTo(-radius + 3, yy + 0.5);
      context.moveTo(radius - 3, yy + 0.5);
      context.lineTo(radius + 2, yy + 0.5);
      context.stroke();
    }

    context.fillStyle = palette.hull;
    roundRectPath(context, -radius + 1, -radius + 2, radius * 2 - 2, radius * 2 - 4, 4);
    context.fill();
    context.strokeStyle = palette.edge;
    context.lineWidth = 1.4;
    context.stroke();
    context.fillStyle = palette.highlight;
    context.beginPath();
    context.moveTo(0, -radius + 3);
    context.lineTo(radius * 0.42, -radius + 10);
    context.lineTo(0, -radius + 8);
    context.lineTo(-radius * 0.42, -radius + 10);
    context.closePath();
    context.fill();

    // 炮塔与炮管：炮塔方向独立于车体。
    context.save();
    context.rotate((tank.turretAngle || tank.aimAngle || tank.angle || -Math.PI / 2) - (tank.bodyAngle || -Math.PI / 2));
    context.fillStyle = palette.barrel;
    roundRectPath(context, -3.2, -radius - 17, 6.4, radius + 13, 2);
    context.fill();
    context.fillStyle = palette.turret;
    context.beginPath();
    context.arc(0, 0, radius * 0.6, 0, TAU);
    context.fill();
    context.strokeStyle = palette.edge;
    context.lineWidth = 1.2;
    context.stroke();
    context.fillStyle = palette.highlight;
    context.beginPath();
    context.arc(0, 0, radius * 0.2, 0, TAU);
    context.fill();
    context.restore();

    if (tank.hitFlash > 0) {
      context.fillStyle = "rgba(255, 247, 220, " + clamp(tank.hitFlash * 4, 0, 0.55) + ")";
      context.beginPath();
      context.arc(0, 0, radius + 2, 0, TAU);
      context.fill();
    }
    context.restore();

    if (showBar) {
      const ratio = tank.hp / tank.maxHp;
      context.save();
      context.globalAlpha = alpha;
      context.fillStyle = "rgba(4, 12, 15, 0.8)";
      context.fillRect(tank.x - 31, tank.y - radius - 24, 62, 4);
      context.fillStyle = palette.bar;
      context.fillRect(tank.x - 30, tank.y - radius - 23, 60 * clamp(ratio, 0, 1), 2);
      context.font = labelFont(10, 600);
      context.textAlign = "center";
      context.lineWidth = 3;
      context.strokeStyle = "rgba(3, 9, 11, 0.86)";
      context.strokeText(label, tank.x, tank.y - radius - 29);
      context.fillStyle = palette.label;
      context.fillText(label, tank.x, tank.y - radius - 29);
      context.restore();
    }
  }

  function drawGuards(context) {
    for (const guard of state.guards) {
      if (!guard.alive) {
        context.save();
        context.fillStyle = "rgba(27, 32, 34, 0.9)";
        context.beginPath();
        context.arc(guard.x, guard.y, guard.radius + 1, 0, TAU);
        context.fill();
        context.strokeStyle = "rgba(120, 130, 132, 0.25)";
        context.lineWidth = 1;
        context.beginPath();
        context.arc(guard.x, guard.y, guard.radius, 0, TAU);
        context.stroke();
        context.restore();
        continue;
      }
      drawTank(context, guard, {
        hull: "#69392c",
        tread: "#2b1d1b",
        turret: "#a34d37",
        barrel: "#f0a36d",
        edge: "rgba(255, 165, 110, 0.72)",
        highlight: "#ffc08c",
        bar: "#ff8a68",
        label: "#ffd0b1"
      }, guard.label || "守军", true);
    }
  }

  function drawPlayer(context) {
    const player = state.player;
    if (!player.alive) return;
    // 瞄准辅助线
    context.save();
    context.strokeStyle = "rgba(105, 227, 245, 0.22)";
    context.lineWidth = 1;
    context.setLineDash([4, 7]);
    context.beginPath();
    context.moveTo(player.x + Math.cos(player.aimAngle) * 30, player.y + Math.sin(player.aimAngle) * 30);
    context.lineTo(player.x + Math.cos(player.aimAngle) * 95, player.y + Math.sin(player.aimAngle) * 95);
    context.stroke();
    context.restore();

    drawTank(context, {
      x: player.x,
      y: player.y,
      radius: player.radius,
      bodyAngle: player.bodyAngle,
      turretAngle: player.aimAngle,
      hp: player.hp,
      maxHp: player.maxHp,
      invuln: player.invuln,
      hitFlash: player.hitFlash
    }, {
      hull: "#1f6072",
      tread: "#0d2b32",
      turret: "#38a9c1",
      barrel: "#b7f5ff",
      edge: "rgba(154, 241, 255, 0.86)",
      highlight: "#a4f3ff",
      bar: "#69e3f5",
      label: "#c4f8ff"
    }, "攻方", true);
  }

  function drawBullets(context) {
    for (const bullet of state.bullets) {
      const length = Math.hypot(bullet.vx, bullet.vy) || 1;
      const ux = bullet.vx / length;
      const uy = bullet.vy / length;
      context.save();
      context.strokeStyle = bullet.owner === "player" ? "rgba(255, 230, 150, 0.5)" : "rgba(255, 124, 96, 0.48)";
      context.lineWidth = bullet.owner === "player" ? 2 : 2.5;
      context.beginPath();
      context.moveTo(bullet.x - ux * 16, bullet.y - uy * 16);
      context.lineTo(bullet.x, bullet.y);
      context.stroke();
      context.fillStyle = bullet.owner === "player" ? "#fff2b4" : "#ff9c7f";
      context.shadowColor = bullet.owner === "player" ? "#ffd666" : "#ff745e";
      context.shadowBlur = 10;
      context.beginPath();
      context.arc(bullet.x, bullet.y, bullet.owner === "player" ? 3.2 : 4.2, 0, TAU);
      context.fill();
      context.restore();
    }
  }

  function drawEffects(context) {
    for (const particle of state.particles) {
      context.save();
      context.globalAlpha = clamp(particle.life / particle.maxLife, 0, 1);
      context.fillStyle = particle.color;
      context.beginPath();
      context.arc(particle.x, particle.y, particle.size, 0, TAU);
      context.fill();
      context.restore();
    }

    for (const ring of state.rings) {
      const progress = 1 - ring.life / ring.maxLife;
      context.save();
      context.globalAlpha = clamp(ring.life / ring.maxLife, 0, 1) * 0.8;
      context.strokeStyle = ring.color;
      context.lineWidth = 2;
      context.beginPath();
      context.arc(ring.x, ring.y, lerp(ring.r0, ring.r1, progress), 0, TAU);
      context.stroke();
      context.restore();
    }

    for (const float of state.floats) {
      context.save();
      context.globalAlpha = clamp(float.life / float.maxLife, 0, 1);
      context.font = labelFont(float.size, 700);
      context.textAlign = "center";
      context.lineWidth = 3;
      context.strokeStyle = "rgba(2, 8, 10, 0.86)";
      context.strokeText(float.text, float.x, float.y);
      context.fillStyle = float.color;
      context.fillText(float.text, float.x, float.y);
      context.restore();
    }
  }

  function drawLabelBar(context, cx, y, width, ratio, color, label, done) {
    const barHeight = 5;
    context.save();
    context.font = labelFont(11, 600);
    context.textAlign = "center";
    context.textBaseline = "alphabetic";
    context.lineWidth = 3;
    context.strokeStyle = "rgba(2, 8, 10, 0.88)";
    context.strokeText(label, cx, y - 6);
    context.fillStyle = done ? "#b7ecd0" : COLORS.text;
    context.fillText(label, cx, y - 6);

    context.fillStyle = "rgba(4, 12, 15, 0.82)";
    context.fillRect(cx - width / 2 - 1, y - 1, width + 2, barHeight + 2);
    context.fillStyle = color;
    context.fillRect(cx - width / 2, y, width * clamp(ratio, 0, 1), barHeight);
    context.strokeStyle = "rgba(119, 171, 183, 0.34)";
    context.lineWidth = 1;
    context.strokeRect(cx - width / 2 - 0.5, y - 0.5, width + 1, barHeight + 1);
    context.restore();
  }

  function drawArrow(context, points, color, label) {
    context.save();
    context.strokeStyle = color;
    context.fillStyle = color;
    context.lineWidth = 2;
    context.setLineDash([10, 9]);
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (let index = 1; index < points.length; index += 1) {
      context.lineTo(points[index].x, points[index].y);
    }
    context.stroke();
    context.setLineDash([]);

    const end = points[points.length - 1];
    const before = points[points.length - 2];
    const angle = Math.atan2(end.y - before.y, end.x - before.x);
    context.beginPath();
    context.moveTo(end.x, end.y);
    context.lineTo(end.x - Math.cos(angle - 0.55) * 13, end.y - Math.sin(angle - 0.55) * 13);
    context.lineTo(end.x - Math.cos(angle + 0.55) * 13, end.y - Math.sin(angle + 0.55) * 13);
    context.closePath();
    context.fill();

    if (label) {
      context.font = monoFont(11, 600);
      context.textAlign = "center";
      context.lineWidth = 3;
      context.strokeStyle = "rgba(2, 8, 10, 0.86)";
      context.strokeText(label, points[0].x, points[0].y + 18);
      context.fillText(label, points[0].x, points[0].y + 18);
    }
    context.restore();
  }

  function drawRoutes(context) {
    const alpha = 0.55;
    const color = "rgba(105, 227, 245, " + alpha + ")";
    drawArrow(context, [
      { x: 640, y: 700 },
      { x: 640, y: 668 }
    ], color, "A 正面");
    drawArrow(context, [
      { x: 560, y: 760 },
      { x: 176, y: 760 },
      { x: 176, y: 392 },
      { x: 222, y: 392 }
    ], color, "B 侧翼");
    drawArrow(context, [
      { x: 720, y: 760 },
      { x: 1182, y: 760 },
      { x: 1182, y: 520 },
      { x: 1138, y: 478 }
    ], color, "C 绞盘");
    context.save();
    context.fillStyle = "rgba(105, 227, 245, 0.6)";
    context.font = monoFont(10, 500);
    context.textAlign = "left";
    context.fillText("GATE / 正门", 1044, 610);
    context.fillText("BREACH / 爆破点", 96, 318);
    context.restore();
  }

  function drawColliders(context) {
    const colliders = getBlockingColliders();
    context.save();
    for (const collider of colliders) {
      const destructible = collider.kind === "gate" || collider.kind === "breach" || collider.kind === "pylon" || collider.kind === "winch" || collider.kind === "core" || collider.kind === "repair" || collider.kind === "turret";
      const stroke = destructible ? "rgba(255, 179, 92, 0.85)" : "rgba(134, 228, 167, 0.68)";
      const fill = destructible ? "rgba(255, 179, 92, 0.08)" : "rgba(134, 228, 167, 0.06)";
      context.strokeStyle = stroke;
      context.fillStyle = fill;
      context.lineWidth = 1.2;
      if (typeof collider.radius === "number") {
        context.beginPath();
        context.arc(collider.x, collider.y, collider.radius, 0, TAU);
        context.fill();
        context.stroke();
      } else {
        context.fillRect(collider.x, collider.y, collider.w, collider.h);
        context.strokeRect(collider.x + 0.5, collider.y + 0.5, collider.w - 1, collider.h - 1);
      }
    }
    // 玩家碰撞圆
    context.strokeStyle = "rgba(105, 227, 245, 0.8)";
    context.beginPath();
    context.arc(state.player.x, state.player.y, state.player.radius, 0, TAU);
    context.stroke();
    context.fillStyle = "rgba(105, 227, 245, 0.8)";
    context.font = monoFont(11, 600);
    context.textAlign = "left";
    context.fillText("COLLIDERS / 碰撞体", 300, 66);
    context.restore();
  }

  function drawDeathBanner(context) {
    if (state.mode !== "dead") return;
    context.save();
    context.fillStyle = "rgba(3, 10, 13, 0.42)";
    context.fillRect(0, 0, WORLD_W, WORLD_H);
    context.fillStyle = "rgba(9, 24, 30, 0.94)";
    context.strokeStyle = "rgba(255, 122, 98, 0.55)";
    context.lineWidth = 1.5;
    roundRectPath(context, 430, 330, 420, 132, 12);
    context.fill();
    context.stroke();
    context.textAlign = "center";
    context.fillStyle = "#ffb09b";
    context.font = labelFont(22, 700);
    context.fillText("坦克被击毁", 640, 378);
    context.fillStyle = "#b7d2d7";
    context.font = labelFont(13, 500);
    context.fillText("重新部署中  " + Math.max(0, state.deadTimer).toFixed(1) + "s", 640, 410);
    context.fillStyle = "#78969e";
    context.font = labelFont(11, 500);
    context.fillText("已造成的城墙 / 机关伤害不会重置", 640, 438);
    context.restore();
  }

  function drawModeNote(context) {
    if (state.mode === "victory") return;
    context.save();
    context.fillStyle = "rgba(134, 228, 167, 0.7)";
    context.font = monoFont(10, 500);
    context.textAlign = "left";
    context.fillText("SIEGE GRAYBOX v0.2 / HARDENED", 22, 26);
    context.fillStyle = "rgba(138, 168, 176, 0.7)";
    context.fillText("独立原型 · 不改主游戏", 22, 42);
    context.restore();
  }

  function render() {
    ctx.clearRect(0, 0, WORLD_W, WORLD_H);
    ctx.save();
    if (state.shake > 0.01) {
      ctx.translate((Math.random() * 2 - 1) * state.shake, (Math.random() * 2 - 1) * state.shake);
    }
    drawBackground(ctx);
    drawCourtyard(ctx);
    drawFortressWalls(ctx);
    drawInnerBuildings(ctx);
    drawFlameTrap(ctx);
    drawAlarm(ctx);
    drawGate(ctx);
    drawBreach(ctx);
    drawCore(ctx);
    drawShield(ctx);
    drawWinch(ctx);
    drawRepair(ctx);
    drawPylon(ctx);
    drawTurrets(ctx);
    drawGuards(ctx);
    drawPlayer(ctx);
    drawBullets(ctx);
    drawEffects(ctx);
    if (view.showRoutes) drawRoutes(ctx);
    if (view.showColliders) drawColliders(ctx);
    drawModeNote(ctx);
    drawDeathBanner(ctx);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 侧栏 UI
  // ---------------------------------------------------------------------------

  const STRUCTURE_DEFS = [
    { key: "gate", label: "正门", tag: "可破门" },
    { key: "breach", label: "西侧爆破点", tag: "可炸开" },
    { key: "winch", label: "闸门绞盘", tag: "机关 · 开闸" },
    { key: "pylon", label: "护盾供能塔", tag: "机关 · 护盾/喷火" },
    { key: "core", label: "主堡核心", tag: "最终目标" },
    { key: "repair", label: "维修信标", tag: "机关 · 自修" },
    { key: "turrets", label: "炮塔", tag: "3 座" },
    { key: "guards", label: "内城守军", tag: "2 常驻 + 警报增援" }
  ];

  const structureRows = {};

  function initStructureRows() {
    for (const def of STRUCTURE_DEFS) {
      const row = document.createElement("div");
      row.className = "structure";
      const head = document.createElement("div");
      head.className = "structureHead";
      const name = document.createElement("span");
      name.className = "structureName";
      name.appendChild(document.createTextNode(def.label));
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = def.tag;
      name.appendChild(tag);
      const value = document.createElement("span");
      value.className = "structureValue";
      head.appendChild(name);
      head.appendChild(value);
      const bar = document.createElement("div");
      bar.className = "bar";
      const fill = document.createElement("i");
      bar.appendChild(fill);
      row.appendChild(head);
      row.appendChild(bar);
      structureList.appendChild(row);
      structureRows[def.key] = { row: row, value: value, bar: bar, fill: fill };
    }
  }

  function setStructureRow(key, info) {
    const row = structureRows[key];
    if (!row) return;
    row.value.textContent = info.value;
    row.fill.style.width = Math.round(clamp(info.ratio, 0, 1) * 100) + "%";
    row.fill.style.background = info.color || "";
    row.bar.className = "bar" + (info.barClass ? " " + info.barClass : "");
    row.row.classList.toggle("is-dead", Boolean(info.dead));
    row.row.classList.toggle("is-done", Boolean(info.done));
  }

  function syncButtons() {
    routeButton.textContent = "路线示意：" + (view.showRoutes ? "开" : "关");
    routeButton.setAttribute("aria-pressed", view.showRoutes ? "true" : "false");
    collisionButton.textContent = "碰撞体：" + (view.showColliders ? "开" : "关");
    collisionButton.setAttribute("aria-pressed", view.showColliders ? "true" : "false");
  }

  function syncLog() {
    if (renderedLogVersion === state.logVersion) return;
    renderedLogVersion = state.logVersion;
    eventLog.textContent = "";
    for (const entry of state.log.slice(0, 4)) {
      const item = document.createElement("li");
      item.className = entry.tone || "info";
      item.textContent = entry.text;
      eventLog.appendChild(item);
    }
  }

  function syncUI(force) {
    syncButtons();
    syncLog();

    const gate = state.gate;
    const breach = state.breach;
    const winch = state.winch;
    const pylon = state.pylon;
    const core = state.core;
    const repair = state.repair;
    const gateOpen = gate.state === "open" || gate.state === "broken";
    const breachDone = breach.state === "broken";
    const winchDead = winch.state !== "alive";
    const pylonDead = pylon.state !== "alive";
    const coreDead = core.state !== "alive";
    const repairDead = repair.state !== "alive";
    const breached = gateOpen || gate.state === "opening" || breachDone;
    const aliveTurrets = state.turrets.filter(function (turret) { return turret.alive; }).length;
    const aliveGuards = state.guards.filter(function (guard) { return guard.alive; }).length;

    objectiveBreach.classList.toggle("done", breached);
    objectiveShield.classList.toggle("done", pylonDead);
    objectiveCore.classList.toggle("done", coreDead);
    if (gate.state === "opening") objectiveBreachState.textContent = "开闸中";
    else if (gate.state === "open") objectiveBreachState.textContent = "正门已开";
    else if (gate.state === "broken") objectiveBreachState.textContent = "正门已破";
    else if (breachDone) objectiveBreachState.textContent = "侧墙已破";
    else objectiveBreachState.textContent = "未突破";
    objectiveShieldState.textContent = pylonDead ? "已失效" : "在线";
    if (coreDead) objectiveCoreState.textContent = "已摧毁";
    else objectiveCoreState.textContent = pylonDead ? "可攻击" : "受保护";

    setStructureRow("gate", {
      value: gate.state === "closed" || gate.state === "opening" ? "HP " + Math.ceil(gate.hp) + " / " + gate.maxHp : gate.state === "open" ? "已开启" : "已炸开",
      ratio: gateOpen ? 0 : gate.hp / gate.maxHp,
      color: gateOpen ? COLORS.green : COLORS.amber,
      barClass: gateOpen ? "is-good" : "",
      done: gateOpen,
      dead: gate.state === "broken"
    });
    setStructureRow("breach", {
      value: breachDone ? "已炸开" : "HP " + Math.ceil(breach.hp) + " / " + breach.maxHp,
      ratio: breachDone ? 0 : breach.hp / breach.maxHp,
      color: breachDone ? COLORS.green : COLORS.amber,
      barClass: breachDone ? "is-good" : "",
      done: breachDone,
      dead: breachDone
    });
    setStructureRow("winch", {
      value: winchDead ? "已损毁" : "HP " + Math.ceil(winch.hp) + " / " + winch.maxHp,
      ratio: winchDead ? 0 : winch.hp / winch.maxHp,
      color: winchDead ? COLORS.green : COLORS.amber,
      barClass: winchDead ? "is-good" : "",
      done: winchDead,
      dead: winchDead
    });
    setStructureRow("pylon", {
      value: pylonDead ? "已摧毁" : "HP " + Math.ceil(pylon.hp) + " / " + pylon.maxHp,
      ratio: pylonDead ? 0 : pylon.hp / pylon.maxHp,
      color: pylonDead ? COLORS.green : COLORS.cyan,
      barClass: pylonDead ? "is-good" : "is-shield",
      done: pylonDead,
      dead: pylonDead
    });
    setStructureRow("core", {
      value: coreDead ? "已摧毁" : (pylonDead ? "HP " + Math.ceil(core.hp) + " / " + core.maxHp : "护盾保护 · HP " + Math.ceil(core.hp)),
      ratio: coreDead ? 0 : core.hp / core.maxHp,
      color: coreDead ? COLORS.green : (pylonDead ? COLORS.red : COLORS.cyan),
      barClass: coreDead ? "is-good" : (pylonDead ? "" : "is-shield"),
      done: coreDead,
      dead: coreDead
    });
    setStructureRow("repair", {
      value: repairDead ? "已摧毁" : "HP " + Math.ceil(repair.hp) + " / " + repair.maxHp,
      ratio: repairDead ? 0 : repair.hp / repair.maxHp,
      color: repairDead ? COLORS.green : COLORS.green,
      barClass: repairDead ? "is-good" : "",
      done: repairDead,
      dead: repairDead
    });
    setStructureRow("turrets", {
      value: aliveTurrets + " / " + state.turrets.length + " 存活",
      ratio: aliveTurrets / state.turrets.length,
      color: aliveTurrets === 0 ? COLORS.green : COLORS.red,
      barClass: aliveTurrets === 0 ? "is-good" : "",
      done: aliveTurrets === 0,
      dead: aliveTurrets === 0
    });
    setStructureRow("guards", {
      value: aliveGuards + " / " + state.guards.length + " 存活",
      ratio: state.guards.length ? aliveGuards / state.guards.length : 0,
      color: aliveGuards === 0 ? COLORS.green : COLORS.red,
      barClass: aliveGuards === 0 ? "is-good" : "",
      done: aliveGuards === 0,
      dead: aliveGuards === 0
    });
  }

  function showVictory() {
    const stats = state.stats;
    const routes = [];
    if (stats.gateRoute === "winch") routes.push("绞盘开闸");
    if (stats.gateRoute === "breach") routes.push("正面破门");
    if (stats.breachOpen) routes.push("西侧爆破");
    const routeText = routes.length ? routes.join(" + ") : "特殊路径";
    const accuracy = stats.shotsFired > 0 ? Math.round((stats.shotsHit / stats.shotsFired) * 100) + "%" : "—";
    const rows = [
      ["用时", formatTime(stats.time)],
      ["入城路线", routeText],
      ["摧毁炮塔", stats.turretsDestroyed + " / 3"],
      ["击毁守军", stats.guardsDestroyed + " / " + state.guards.length],
      ["主堡护盾", stats.pylonDown ? "已关闭" : "未关闭"],
      ["阵亡次数", String(stats.deaths)],
      ["命中率", accuracy]
    ];
    resultStats.textContent = "";
    for (const row of rows) {
      const item = document.createElement("div");
      item.className = "resultStat";
      const label = document.createElement("span");
      label.textContent = row[0];
      const value = document.createElement("b");
      value.textContent = row[1];
      item.appendChild(label);
      item.appendChild(value);
      resultStats.appendChild(item);
    }
    resultOverlay.hidden = false;
    syncUI(true);
  }

  // ---------------------------------------------------------------------------
  // 输入
  // ---------------------------------------------------------------------------

  function updateMouseFromEvent(event) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    input.mouse.x = clamp(((event.clientX - rect.left) / rect.width) * WORLD_W, 0, WORLD_W);
    input.mouse.y = clamp(((event.clientY - rect.top) / rect.height) * WORLD_H, 0, WORLD_H);
    input.mouse.inside = true;
  }

  function isTextInput(target) {
    if (!target) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
  }

  function toggleRoutes() {
    view.showRoutes = !view.showRoutes;
    syncUI(true);
  }

  function toggleColliders() {
    view.showColliders = !view.showColliders;
    syncUI(true);
  }

  function blurButton(button) {
    if (button && button.blur) button.blur();
  }

  canvas.addEventListener("pointermove", function (event) {
    updateMouseFromEvent(event);
  });
  canvas.addEventListener("pointerdown", function (event) {
    if (event.button !== undefined && event.button !== 0) return;
    updateMouseFromEvent(event);
    input.mouse.down = true;
    try { canvas.setPointerCapture(event.pointerId); } catch (error) { /* ignore */ }
    canvas.focus({ preventScroll: true });
    event.preventDefault();
  });
  window.addEventListener("pointerup", function () { input.mouse.down = false; });
  window.addEventListener("pointercancel", function () { input.mouse.down = false; });
  canvas.addEventListener("contextmenu", function (event) { event.preventDefault(); });

  window.addEventListener("keydown", function (event) {
    if (isTextInput(event.target)) return;
    if (event.target && event.target.tagName === "BUTTON" && (event.code === "Space" || event.code === "Enter")) return;

    if (event.code === "KeyR" && !event.repeat) {
      event.preventDefault();
      resetGame();
      return;
    }
    if (event.code === "KeyC" && !event.repeat) {
      event.preventDefault();
      toggleColliders();
      return;
    }
    if (event.code === "KeyT" && !event.repeat) {
      event.preventDefault();
      toggleRoutes();
      return;
    }
    if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].indexOf(event.code) !== -1) {
      event.preventDefault();
      input.keys.add(event.code);
    }
  });

  window.addEventListener("keyup", function (event) {
    input.keys.delete(event.code);
  });

  window.addEventListener("blur", function () {
    input.keys.clear();
    input.mouse.down = false;
  });

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      input.keys.clear();
      input.mouse.down = false;
    }
  });

  routeButton.addEventListener("click", function () { toggleRoutes(); blurButton(routeButton); });
  collisionButton.addEventListener("click", function () { toggleColliders(); blurButton(collisionButton); });
  resetButton.addEventListener("click", function () { resetGame(); blurButton(resetButton); canvas.focus({ preventScroll: true }); });
  againButton.addEventListener("click", function () { resetGame(); blurButton(againButton); canvas.focus({ preventScroll: true }); });

  // ---------------------------------------------------------------------------
  // 调试 / 自动验收接口
  // ---------------------------------------------------------------------------

  function findObjectById(id) {
    const all = [state.gate, state.breach, state.winch, state.pylon, state.core, state.repair].concat(state.turrets, state.guards);
    for (const object of all) if (object.id === id) return object;
    return null;
  }

  function snapshot() {
    return {
      mode: state.mode,
      time: Number(state.stats.time.toFixed(3)),
      player: {
        x: Number(state.player.x.toFixed(2)),
        y: Number(state.player.y.toFixed(2)),
        hp: state.player.hp,
        maxHp: state.player.maxHp,
        alive: state.player.alive,
        invuln: Number(state.player.invuln.toFixed(2))
      },
      gate: { state: state.gate.state, hp: state.gate.hp, maxHp: state.gate.maxHp },
      breach: { state: state.breach.state, hp: state.breach.hp, maxHp: state.breach.maxHp },
      winch: { state: state.winch.state, hp: state.winch.hp, maxHp: state.winch.maxHp },
      pylon: { state: state.pylon.state, hp: state.pylon.hp, maxHp: state.pylon.maxHp },
      repair: { state: state.repair.state, hp: state.repair.hp, maxHp: state.repair.maxHp },
      flameTrap: { phase: state.flameTrap.phase, powered: state.pylon.state === "alive" },
      alarm: { triggered: state.alarmTriggered, pending: state.alarmPending, timer: Number(state.alarmTimer.toFixed(2)) },
      core: { state: state.core.state, hp: state.core.hp, maxHp: state.core.maxHp, shielded: state.pylon.state === "alive" },
      turretsAlive: state.turrets.filter(function (turret) { return turret.alive; }).length,
      guardsAlive: state.guards.filter(function (guard) { return guard.alive; }).length,
      bullets: state.bullets.length,
      stats: JSON.parse(JSON.stringify(state.stats)),
      logs: state.log.map(function (entry) { return entry.text; }),
      view: { showRoutes: view.showRoutes, showColliders: view.showColliders, paused: view.paused }
    };
  }

  window.__siegeGraybox = {
    version: "0.2",
    get state() { return state; },
    getSnapshot: snapshot,
    reset: resetGame,
    pause: function (value) {
      view.paused = value !== false;
      return view.paused;
    },
    step: function (seconds) {
      const wasPaused = view.paused;
      view.paused = false;
      let remaining = Math.max(0, Number(seconds) || 0);
      while (remaining > 0) {
        const dt = Math.min(0.02, remaining);
        update(dt);
        remaining -= dt;
      }
      view.paused = wasPaused;
      render();
      syncUI(true);
      return snapshot();
    },
    teleport: function (x, y) {
      state.player.x = clamp(Number(x), 20, WORLD_W - 20);
      state.player.y = clamp(Number(y), 20, WORLD_H - 20);
      state.player.invuln = Math.max(state.player.invuln, 0.5);
      render();
      return snapshot();
    },
    setAim: function (x, y) {
      input.mouse.x = Number(x);
      input.mouse.y = Number(y);
      if (state.player) {
        state.player.aimAngle = Math.atan2(input.mouse.y - state.player.y, input.mouse.x - state.player.x);
      }
      render();
      return snapshot();
    },
    fire: function () {
      if (state.mode === "playing" && state.player.fireCooldown <= 0) firePlayerBullet();
      return snapshot();
    },
    damage: function (id, amount) {
      const object = findObjectById(id);
      if (object) {
        const point = typeof object.radius === "number" ? { x: object.x, y: object.y } : centerOf(object);
        damageObject(object, Number(amount) || 0, point.x, point.y);
        syncUI(true);
      }
      return snapshot();
    },
    toggleRoutes: toggleRoutes,
    toggleColliders: toggleColliders
  };

  // ---------------------------------------------------------------------------
  // 启动
  // ---------------------------------------------------------------------------

  initStructureRows();
  syncUI(true);

  let lastFrameTime = 0;
  function frame(now) {
    if (!lastFrameTime) lastFrameTime = now;
    const deltaTime = Math.min(0.033, (now - lastFrameTime) / 1000);
    lastFrameTime = now;
    if (!view.paused) update(deltaTime);
    render();
    uiTimer += deltaTime;
    if (uiTimer >= 0.08) {
      syncUI();
      uiTimer = 0;
    }
    window.requestAnimationFrame(frame);
  }
  window.requestAnimationFrame(frame);

  // 给自动化验收脚本一个明确的“已启动”信号。
  window.__siegeGrayboxReady = true;
})();
