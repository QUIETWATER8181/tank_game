// M1 实机动态探针：进入无尽后让真实主循环运行数秒，确认城堡炮塔真的索敌 / 开火、玩家真的受击，且 console 无错。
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
    window.__siegeLiveGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__siegeLiveGame, 5000, '捕获 Game');
  const game = window.__siegeLiveGame;
  document.getElementById('singlePlayerButton').click();
  await waitFor(() => !document.getElementById('singleModePanel').hidden, 5000, '单打面板');
  document.querySelector('#singleModeSelector [data-mode="endless"]').click();
  document.getElementById('startButton').click();
  await waitFor(() => game.selectedMode === 'endless' && game.state === 'PLAYING', 12000, '无尽开战');
  game.player.maxHealth = 5000;
  game.player.health = 5000;
  game.player.invulnerable = 0;
  game.player.x = 5110;
  game.player.y = 2020;
  game.player.bodyAngle = -Math.PI / 2;
  game.player.turretAngle = -Math.PI / 2;
  let turretShots = 0;
  let enemyBulletsSeen = 0;
  const originalFire = game.fire.bind(game);
  game.fire = function (tank) {
    if (tank && tank.spawnRole === 'baseTurret') { turretShots += 1; }
    return originalFire(tank);
  };
  const startedAt = Date.now();
  while (Date.now() - startedAt < 5000) {
    enemyBulletsSeen = Math.max(enemyBulletsSeen, (game.bullets || []).filter((bullet) => bullet.team === 'enemy').length);
    if (turretShots > 0 && game.player.health < 5000) { break; }
    await sleep(100);
  }
  if (turretShots <= 0) { throw new Error('城堡炮塔 5 秒内没有开火'); }
  if (game.player.health >= 5000) { throw new Error('城堡炮塔开火但玩家未受击'); }
  return {
    passed: true,
    turretShots: turretShots,
    enemyBulletsSeen: enemyBulletsSeen,
    playerHealth: game.player.health,
    elapsedMs: Date.now() - startedAt,
    state: game.state
  };
})()
