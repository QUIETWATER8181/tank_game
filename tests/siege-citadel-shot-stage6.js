// 攻城城堡截图辅助：进入无尽第 6 关（未来科技），冻结在「所有第二层机关已落位」的状态，
// 用来检查高机关（电磁场线圈柱 / 无人机站点）与己方炮塔 / 城墙的视觉叠放。
// 只摆镜头与关卡，不改规则与数值。
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const waitFor = async (predicate, timeoutMs, what) => {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      try { if (predicate()) return; } catch (error) { /* wait */ }
      await sleep(70);
    }
    throw new Error('等待超时：' + what);
  };
  ['xpz-tank-rework', 'xpz-tank-parts', 'xpz-tank-shop', 'xpz-tank-records', 'xpz-tank-leaderboard-mock'].forEach((key) => localStorage.removeItem(key));
  if (window.__steel2d && !window.__steel2d.loaded) { await window.__steel2d.load(); }
  const originalUpdate = TankGame.Game.prototype.update;
  TankGame.Game.prototype.update = function () {
    window.__siegeStage6Game = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__siegeStage6Game, 5000, '捕获 Game');
  const game = window.__siegeStage6Game;
  document.getElementById('singlePlayerButton').click();
  await waitFor(() => !document.getElementById('singleModePanel').hidden, 5000, '单打面板');
  document.querySelector('#singleModeSelector [data-mode="endless"]').click();
  document.getElementById('startButton').click();
  await waitFor(() => game.state === 'COUNTDOWN' || game.state === 'CINEMATIC' || game.state === 'PLAYING', 8000, '进入倒计时');
  const artEnv = new URLSearchParams(location.search).get('artEnv') || 'futureTech';
  const stage6Level = { futureTech: 6, ancientRuins: 12, darkTunnel: 18, forbiddenLab: 24, cloudOcean: 30, frostOutpost: 36 }[artEnv] || 6;
  game.environmentOverride = artEnv;
  game.setMode('endless');
  game.endlessLevel = stage6Level;
  game.resetWorld(false);
  game.countdown = 0.05;
  game.countdownTick = 1;
  game.state = 'COUNTDOWN';
  await waitFor(() => game.state === 'PLAYING', 15000, '跳过开场倒计时进入战斗');
  game.player.invulnerable = 9999;
  game.player.health = game.player.maxHealth;
  game.state = 'PAUSED';
  game.updateCamera = function () {};
  game.camera.x = 5450 - 720;
  game.camera.y = 1120;
  await sleep(400);
  return {
    screenshot: 'stage6',
    level: game.endlessLevel,
    traps: (game.traps || []).map((t) => ({ type: t.type, x: Math.round(t.x), y: Math.round(t.y), site: t.site || '', secondLayer: Boolean(t.secondLayer) })),
    turrets: (game.siege && game.siege.turrets || []).map((t) => ({ id: t.id, x: Math.round(t.x), y: Math.round(t.y) })),
    core: game.siege && { x: game.siege.core.x, y: game.siege.core.y },
    camera: game.camera
  };
})()
