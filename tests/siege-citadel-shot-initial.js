// 攻城城堡浏览器截图辅助：从真实主菜单进入无尽，把镜头放到未来科技城堡南侧，冻结在初始状态。
// 2026-12-25 阵地放大后：外框 1120×930，镜头与玩家落点同步东移 / 南移。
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
    window.__siegeShotGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__siegeShotGame, 5000, '捕获 Game');
  const game = window.__siegeShotGame;
  document.getElementById('singlePlayerButton').click();
  await waitFor(() => !document.getElementById('singleModePanel').hidden, 5000, '单打面板');
  document.querySelector('#singleModeSelector [data-mode="endless"]').click();
  document.getElementById('startButton').click();
  await waitFor(() => game.selectedMode === 'endless' && game.state === 'PLAYING', 10000, '无尽开战');
  game.player.invulnerable = 9999;
  game.player.x = 5110;
  game.player.y = 1895;
  game.player.bodyAngle = -Math.PI / 2;
  game.player.turretAngle = -Math.PI / 2;
  game.state = 'PAUSED';
  game.updateCamera = function () {};
  game.camera.x = 5450 - 720;
  game.camera.y = 1120;
  await sleep(350);
  return {
    screenshot: 'initial',
    level: game.endlessLevel,
    siege: Boolean(game.siege),
    core: game.siege && { x: game.siege.core.x, y: game.siege.core.y, hp: game.siege.core.health, shielded: TankGame.SiegeCitadel.isShielded(game.siege) },
    camera: game.camera,
    viewport: [window.innerWidth, window.innerHeight]
  };
})()
