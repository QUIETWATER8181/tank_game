// 主游戏实机试点探针：普通模式 + ?render=native25d，返回模式 / 环境 / 视角 / 原生模块状态。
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
  if (window.__steel2d && !window.__steel2d.loaded) { await window.__steel2d.load(); }
  await waitFor(() => window.TankGame && TankGame.Game, 8000, "2D 引擎脚本");
  const originalUpdate = TankGame.Game.prototype.update;
  TankGame.Game.prototype.update = function () {
    window.__nativeGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__nativeGame, 5000, "主循环 Game 实例");
  const game = window.__nativeGame;
  document.getElementById("singlePlayerButton").click();
  await waitFor(() => !document.getElementById("singleModePanel").hidden, 5000, "单打模式面板");
  const modeButton = document.querySelector('#singleModeSelector [data-mode="normal"]');
  if (modeButton) modeButton.click();
  document.getElementById("startButton").click();
  await waitFor(() => game.state === "COUNTDOWN" || game.state === "CINEMATIC" || game.state === "PLAYING", 6000, "进入倒计时");
  game.setMode("normal");
  game.environmentOverride = "futureTech";
  game.mapRunSeed = 0x25D25D;
  game.resetWorld(false);
  // 原生模式由 Native25D 的 resetWorld 包装自动切 futureTech 地面；旧路径 A/B 这里手动切同一主题。
  if (game.worldMap && !(TankGame.Native25D && TankGame.Native25D.isEnabled())) {
    game.worldMap.environmentId = "futureTech";
    game.worldMap.terrainStyle = "endless-futureTech";
    game.worldMap.isEndlessLayout = true;
    if (TankGame.Map && TankGame.Map.endlessThemes) {
      game.worldMap.endlessTheme = TankGame.Map.endlessThemes.futureTech;
    }
  }
  game.countdown = 0.05;
  game.countdownTick = 1;
  game.state = "COUNTDOWN";
  await waitFor(() => game.state === "PLAYING", 8000, "进入战斗");
  game.player.invulnerable = 0;
  game.enemies.forEach((enemy) => {
    if (enemy && enemy.mode) { enemy.mode.enemySpeed *= 0.12; enemy.fireCooldown = 999; }
  });
  // 把玩家挪到最近一辆普通敌坦附近，方便并排截图（不改任何规则 / 数值）。
  var nearest = null;
  game.enemies.forEach((enemy) => {
    if (!enemy || !enemy.alive || enemy.isTurret) return;
    if (!nearest || Math.hypot(enemy.x - game.player.x, enemy.y - game.player.y) < Math.hypot(nearest.x - game.player.x, nearest.y - game.player.y)) nearest = enemy;
  });
  if (nearest) {
    var offsets = [[-230, 0], [230, 0], [0, -230], [0, 230], [-180, -160], [180, 160], [-180, 160], [180, -160]];
    for (var i = 0; i < offsets.length; i += 1) {
      var px = nearest.x + offsets[i][0];
      var py = nearest.y + offsets[i][1];
      if (!TankGame.Map.circleCollides(game.worldMap, { x: px, y: py, radius: 30 })) {
        game.player.x = px;
        game.player.y = py;
        game.player.bodyAngle = 0;
        game.player.turretAngle = 0;
        break;
      }
    }
  }
  await sleep(800);
  return {
    mode: game.selectedMode,
    env: game.activeEnvironmentId,
    pitch: TankGame.View.pitchDeg,
    k: Number(TankGame.View.k.toFixed(4)),
    native: TankGame.Native25D.info(),
    enemies: game.enemies.length,
    turrets: game.enemies.filter((enemy) => enemy && enemy.isTurret).length,
    obstacles: game.worldMap.obstacles.length,
    traps: (game.traps || []).length,
    hasBase: Boolean(game.enemyBase)
  };
})()
