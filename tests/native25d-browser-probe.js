// 路线A 原生2.5D 主游戏实机试点探针（普通模式 + ?render=native25d）：
// 1) 模式 / 环境 / 相机 / 图集加载；
// 2) 实际渲染时图集 drawImage 被调用，且调用时 transform 是屏幕空间（a=d，不被 k 压扁）；
// 3) 精英 / 切视角回退旧路径；
// 4) 逻辑口径（炮口 / 足迹）与旧 2D 对齐。
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const waitFor = async (predicate, timeoutMs, what) => {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      try { if (predicate()) return; } catch (error) { /* wait */ }
      await sleep(60);
    }
    throw new Error("等待超时：" + what);
  };
  const failures = [];
  const expect = (condition, message) => { if (!condition) failures.push(message); };

  if (window.__steel2d && !window.__steel2d.loaded) { await window.__steel2d.load(); }
  await waitFor(() => window.TankGame && TankGame.Game, 8000, "2D 引擎脚本");
  const native = TankGame.Native25D;
  if (!native) throw new Error("TankGame.Native25D 未加载");
  const originalUpdate = TankGame.Game.prototype.update;
  TankGame.Game.prototype.update = function () {
    window.__native25dProbeGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__native25dProbeGame, 5000, "捕获 Game");
  const game = window.__native25dProbeGame;
  const view = TankGame.View;

  document.getElementById("singlePlayerButton").click();
  await waitFor(() => !document.getElementById("singleModePanel").hidden, 5000, "单打面板");
  const normalButton = document.querySelector('#singleModeSelector [data-mode="normal"]');
  if (normalButton) normalButton.click();
  document.getElementById("startButton").click();
  await waitFor(() => game.state === "COUNTDOWN" || game.state === "CINEMATIC" || game.state === "PLAYING", 8000, "进入普通模式");
  game.setMode("normal");
  game.environmentOverride = "futureTech";
  game.mapRunSeed = 0x25D25D;
  game.resetWorld(false);
  game.countdown = 0.05;
  game.countdownTick = 1;
  game.state = "COUNTDOWN";
  await waitFor(() => game.state === "PLAYING", 10000, "普通模式开战");
  game.state = "PAUSED";
  game.player.invulnerable = 9999;
  game.enemies.forEach((enemy) => {
    if (enemy && enemy.mode) { enemy.mode.enemySpeed *= 0.05; enemy.fireCooldown = 999; }
  });
  await waitFor(() => native.info().loaded.length >= 6 && native.info().loaded.every((item) => item.ready), 12000, "e50 图集加载");

  const info = native.info();
  expect(native.mode === "native25d", "mode 应为 native25d，实际 " + native.mode);
  expect(info.enabled === true, "普通模式 futureTech 应启用 native");
  expect(info.elevation === 50 && Math.abs(info.k - 0.766) < 0.002, "相机应为仰角 50° / k=0.766");
  expect(Math.abs(view.pitchDeg - 40) < 0.01, "View.pitchDeg 应为 40，实际 " + view.pitchDeg);
  expect(game.selectedMode === "normal", "应处于普通模式");
  expect(game.activeEnvironmentId === "futureTech", "activeEnvironmentId 应为 futureTech");
  expect(game.worldMap && game.worldMap.environmentId === "futureTech", "worldMap.environmentId 应为 futureTech");
  expect(game.worldMap && game.worldMap.isEndlessLayout === true, "试点地面应切到 futureTech 主题");
  expect(Boolean(game.worldMap && game.worldMap.endlessTheme), "worldMap.endlessTheme 应存在");

  const meta = TankGame.Native25DAtlas.sets.e50.meta;
  expect(Math.abs(meta.player.muzzleDistance - 44) < 0.01, "玩家炮口应为 44");
  expect(Math.abs(meta.enemy.muzzleDistance - 46) < 0.01, "敌坦炮口应为 46");
  expect(meta.player.halfLength > 30 && meta.player.halfLength < 33, "玩家半长应接近旧口径 31.6");
  expect(meta.enemy.halfLength > 32 && meta.enemy.halfLength < 35, "敌坦半长应接近旧口径 33.7");
  expect(meta.turret.halfLength > 38 && meta.turret.halfLength < 41, "炮台基座半径应接近 40");
  expect(Math.abs(native.wallFacadeScale() - Math.cos(50 * Math.PI / 180)) < 0.01, "墙体立面缩放应为 cos(50°)");

  // 真实渲染一次，记录图集 drawImage 的 transform
  const proto = CanvasRenderingContext2D.prototype;
  const recordAtlasCalls = (drawFn) => {
    const original = proto.drawImage;
    const calls = [];
    proto.drawImage = function (image) {
      if (image && typeof image.src === "string" && image.src.indexOf("assets/images/native25d/") !== -1) {
        const matrix = this.getTransform();
        calls.push({
          src: image.src.split("/").pop(),
          sw: arguments[3], sh: arguments[4],
          a: matrix.a, b: matrix.b, c: matrix.c, d: matrix.d
        });
      }
      return original.apply(this, arguments);
    };
    try { drawFn(); } finally { proto.drawImage = original; }
    return calls;
  };
  const atlasCalls = recordAtlasCalls(() => game.render(0));
  expect(atlasCalls.length > 0, "实机渲染应调用 native25d 图集 drawImage");
  expect(atlasCalls.some((call) => call.src === "player-hull.png"), "应绘制玩家车体图集");
  expect(atlasCalls.some((call) => call.src === "player-turret.png"), "应绘制玩家炮塔图集");
  expect(atlasCalls.every((call) => call.sw === 224 && call.sh === 256), "图集帧应为 224×256");
  expect(atlasCalls.every((call) => Math.abs(call.a - call.d) < 0.001 && Math.abs(call.b) < 0.001 && Math.abs(call.c) < 0.001),
    "图集绘制时 transform 应为屏幕空间（a=d），不能被 k 压扁");

  // 精英回退旧路径
  const normalEnemy = game.enemies.find((enemy) => enemy.alive && !enemy.isTurret && !enemy.isElite && !enemy.isBoss && !enemy.isBossClone);
  expect(Boolean(normalEnemy), "应有普通敌坦");
  if (normalEnemy) {
    const fakeElite = Object.assign({}, normalEnemy, { isElite: true });
    expect(native.drawTank(game.context, fakeElite) === false, "精英应回退旧路径");
    expect(native.drawTank(game.context, normalEnemy) === true, "普通敌坦应走 native");
  }

  // 固定炮台：普通模式不刷，但绘制路径必须能在实机里接管（探针注入 1 座验证）
  const turret = TankGame.Entities.createTank(game.player.x + 180, game.player.y, "enemy");
  turret.environmentId = "futureTech";
  turret.health = 120;
  turret.maxHealth = 120;
  turret.bulletDamage = 10;
  turret.baseDamage = 10;
  game.makeFixedTurret(turret);
  turret.turretWeapon = "bullet";
  turret.bodyAngle = Math.PI / 2;
  turret.turretAngle = 0;
  turret.fireCooldown = 999;
  if (TankGame.AI && TankGame.AI.initialize) {
    TankGame.AI.initialize(turret, game.enemies.length, Object.assign({}, game.getEnemyMode(game.getActiveLevelConfig() || {})));
  }
  game.enemies.push(turret);
  expect(native.drawTank(game.context, turret) === true, "固定炮台应走 native");
  const turretCalls = recordAtlasCalls(() => game.render(0));
  expect(turretCalls.some((call) => call.src === "turret-base.png"), "应绘制炮台基座图集");
  expect(turretCalls.some((call) => call.src === "turret-gun.png"), "应绘制炮台炮管图集");
  expect(turretCalls.every((call) => Math.abs(call.a - call.d) < 0.001), "炮台图集也应为屏幕空间 transform");

  // 高压电容箱：普通模式不刷机关，但绘制路径必须能在实机里接管（探针注入 1 个验证）
  const trap = game.createTrap("highVoltageCapacitor", { x: game.player.x - 160, y: game.player.y, row: 0, column: 0 }, Math.random);
  expect(Boolean(trap), "应能创建高压电容箱");
  if (trap) {
    trap.alive = true;
    game.traps.push(trap);
    expect(native.drawTrap(game.context, trap) === true, "高压电容箱应走 native");
    const originalDrawTrap = native.drawTrap;
    let trapDrawn = 0;
    native.drawTrap = function (ctx, instance) {
      if (instance === trap) trapDrawn += 1;
      return originalDrawTrap.call(native, ctx, instance);
    };
    try { game.render(0); } finally { native.drawTrap = originalDrawTrap; }
    expect(trapDrawn > 0, "深度队列应调用 native drawTrap");
  }

  // 切到 30° 应回退；回 40° 再启用
  view.setPitch(30, false);
  expect(native.isEnabled() === false, "pitch 30 时应回退旧路径");
  view.setPitch(40, false);
  expect(native.isEnabled() === true, "pitch 40 时应重新启用 native");

  // N 键 / setActive 切换：关闭即回旧路径，再开恢复 native
  native.setActive(false);
  expect(native.isEnabled() === false, "setActive(false) 后应回退旧路径");
  native.setActive(true);
  expect(native.isEnabled() === true, "setActive(true) 后应恢复 native");
  window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyN", key: "n" }));
  expect(native.isEnabled() === false, "N 键应切到旧路径");
  window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyN", key: "n" }));
  expect(native.isEnabled() === true, "N 键应切回 native");

  // 回退边界：非默认皮肤 / BOSS / 非试点机关 / 无尽模式
  expect(native.drawTank(game.context, Object.assign({}, game.player, { skin: "futureTech" })) === false, "非默认皮肤应回退旧路径");
  expect(native.drawTank(game.context, Object.assign({}, normalEnemy, { isBoss: true })) === false, "BOSS 应回退旧路径");
  if (trap) {
    expect(native.drawTrap(game.context, Object.assign({}, trap, { type: "proximityMine" })) === false, "非试点机关应回退旧路径");
  }
  const previousMode = game.selectedMode;
  game.selectedMode = "endless";
  expect(native.isEnabled() === false, "无尽模式应回退旧路径");
  game.selectedMode = previousMode;
  expect(native.isEnabled() === true, "回普通模式应重新启用 native");

  return {
    passed: failures.length === 0,
    failures,
    info,
    atlasCalls: atlasCalls.length,
    atlasSources: Array.from(new Set(atlasCalls.map((call) => call.src))),
    turretCalls: turretCalls.length,
    turretSources: Array.from(new Set(turretCalls.map((call) => call.src))),
    enemies: game.enemies.length,
    obstacles: game.worldMap.obstacles.length,
    hasBase: Boolean(game.enemyBase),
    traps: (game.traps || []).length
  };
})()
