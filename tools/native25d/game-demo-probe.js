// 演练模式截图 / 探针：?render=native25d&nativeDemo=1，普通模式玩家出生点附近自动注入 1 炮台 + 1 高压电容箱。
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
    window.__nativeDemoGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__nativeDemoGame, 5000, "捕获 Game");
  const game = window.__nativeDemoGame;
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
  game.player.invulnerable = 9999;
  game.enemies.forEach((enemy) => {
    if (enemy && enemy.mode) { enemy.mode.enemySpeed *= 0.05; }
  });
  await sleep(900);
  game.state = "PAUSED";
  return {
    mode: game.selectedMode,
    env: game.activeEnvironmentId,
    enemies: game.enemies.length,
    turrets: game.enemies.filter((enemy) => enemy && enemy.isTurret).length,
    traps: (game.traps || []).length,
    trapTypes: (game.traps || []).map((trap) => trap.type),
    native: TankGame.Native25D.info()
  };
})()
