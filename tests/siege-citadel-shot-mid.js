// 攻城城堡浏览器截图辅助：真实主菜单进入无尽后，把城堡推进到「门开、西墙破、供能塔毁、核心受损、警报增援已出」的中盘状态。
// 2026-12-25 阵地放大后：镜头与玩家落点同步东移 / 南移。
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
    window.__siegeMidGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__siegeMidGame, 5000, '捕获 Game');
  const game = window.__siegeMidGame;
  document.getElementById('singlePlayerButton').click();
  await waitFor(() => !document.getElementById('singleModePanel').hidden, 5000, '单打面板');
  document.querySelector('#singleModeSelector [data-mode="endless"]').click();
  document.getElementById('startButton').click();
  await waitFor(() => game.selectedMode === 'endless' && game.state === 'PLAYING', 12000, '无尽开战');
  const artEnv = new URLSearchParams(location.search).get('artEnv') || 'futureTech';
  const baseLevel = { futureTech: 6, ancientRuins: 12, darkTunnel: 18, forbiddenLab: 24, cloudOcean: 30, frostOutpost: 36 }[artEnv] || 6;
  game.environmentOverride = artEnv;
  game.setMode('endless');
  game.endlessLevel = baseLevel - 3;
  game.resetWorld(false);
  game.countdown = 0.05;
  game.countdownTick = 1;
  game.state = 'COUNTDOWN';
  await waitFor(() => game.state === 'PLAYING', 15000, '目标环境中盘关进入战斗');
  game.state = 'PAUSED';
  game.updateCamera = function () {};
  game.player.invulnerable = 9999;
  const Siege = TankGame.SiegeCitadel;
  const siege = game.siege;
  // 中盘：拆绞盘开门 + 打穿西墙 + 拆供能塔触发警报 + 核心掉到 360。
  Siege.damageStructure(game, siege.winch, 999, {});
  Siege.update(siege, game, 1.6);
  Siege.damageStructure(game, siege.breach, 999, {});
  Siege.damageStructure(game, siege.pylon, 999, {});
  Siege.update(siege, game, 1.2);
  Siege.damageStructure(game, siege.core, 200, {});
  [siege.gate, siege.breach, siege.winch, siege.pylon, siege.repairBeacon, siege.core].forEach((structure) => { structure.hitFlash = 0; });
  siege.walls.forEach((wall) => { wall.hitFlash = 0; });
  game.player.x = 5230;
  game.player.y = 1690;
  game.player.bodyAngle = -Math.PI / 2;
  game.player.turretAngle = -Math.PI / 2;
  game.camera.x = 5450 - 720;
  game.camera.y = 1120;
  await sleep(350);
  return {
    screenshot: 'mid',
    gate: siege.gate.state,
    breach: siege.breach.alive ? 'intact' : 'broken',
    pylon: siege.pylon.alive ? 'alive' : 'destroyed',
    shielded: Siege.isShielded(siege),
    coreHp: siege.core.health,
    alarmGuards: game.enemies.filter((enemy) => enemy.alarmGuard).length,
    camera: game.camera,
    viewport: [window.innerWidth, window.innerHeight]
  };
})()
