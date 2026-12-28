// M2 机关美术重画对照专用：把未来科技 4 个优先机关（感应地雷 / 高压电容箱 / 电磁场 / 无人机站点）
// 各按 待机 / 预警 / 激活 / 破坏 四态排成 4×4 特写，冻结画面供 shoot.js 截图。
// 只摆造型与状态，不改动任何触发判定与数值。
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
  const params = new URLSearchParams(location.search);
  if (window.__steel2d && !window.__steel2d.loaded) { await window.__steel2d.load(); }
  await waitFor(() => window.TankGame && TankGame.Game, 8000, '2D 引擎脚本');
  const originalUpdate = TankGame.Game.prototype.update;
  TankGame.Game.prototype.update = function () {
    window.__siegeTrapShotGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__siegeTrapShotGame, 5000, '主循环 Game 实例');
  const game = window.__siegeTrapShotGame;
  document.getElementById('singlePlayerButton').click();
  await waitFor(() => !document.getElementById('singleModePanel').hidden, 5000, '单打模式面板');
  document.querySelector('#singleModeSelector [data-mode="endless"]').click();
  document.getElementById('startButton').click();
  await waitFor(() => game.state === 'COUNTDOWN' || game.state === 'CINEMATIC' || game.state === 'PLAYING', 8000, '进入倒计时');
  const artEnv = new URLSearchParams(location.search).get('artEnv') || 'futureTech';
  const baseLevel = { futureTech: 6, ancientRuins: 12, darkTunnel: 18, forbiddenLab: 24, cloudOcean: 30, frostOutpost: 36 }[artEnv] || 6;
  game.environmentOverride = artEnv;
  game.setMode('endless');
  game.endlessLevel = baseLevel;
  game.resetWorld(false);
  game.countdown = 0.05;
  game.countdownTick = 1;
  game.state = 'COUNTDOWN';
  await waitFor(() => game.state === 'PLAYING', 8000, '跳过开场倒计时进入战斗');
  game.player.invulnerable = 9999;
  game.player.health = game.player.maxHealth;
  game.enemies = [];
  game.enemyBase = null;
  game.worldMap.enemyBase = null;
  game.siege = null;
  game.worldMap.siege = null;
  game.traps = [];
  const px = game.player.x;
  const py = game.player.y;
  // 2026-12-28 M2.5：机关重画后立柱 / 电容罐更高，行距从 160 拉到 200，整体再上移 60，
  // 既避免上下行互相遮挡，又保证四行都落在 1440×900 实机画面内。
  const rowsByEnv = {
    futureTech: ['proximityMine', 'highVoltageCapacitor', 'electromagneticField', 'droneStation'],
    ancientRuins: ['fallingTile', 'poisonArrowWall', 'stonePendulum', 'rollingStone', 'sacredBrazier', 'sacrificeAltar', 'resurrectionAltar', 'sarcophagus', 'quicksand'],
    darkTunnel: ['spikeTrap', 'gasBarrel'],
    forbiddenLab: ['poisonPool', 'acidDrip', 'gasVent', 'explosiveBarrel'],
    cloudOcean: ['thunderCloud', 'whirlpool', 'windZone'],
    frostOutpost: ['icePatch', 'icicle', 'heater']
  };
  const types = rowsByEnv[artEnv] || rowsByEnv.futureTech;
  const gap = types.length > 5 ? 112 : (types.length > 3 ? 180 : 230);
  const startDy = -((types.length - 1) * gap) / 2;
  const states = ['idle', 'warning', 'active', 'broken'];
  const positions = [];
  if (types.length > 5) {
    // 古老遗迹 9 类：3 个类型组 × 每组 4 个状态，避免 9 行在 900 高画面里被裁掉。
    const groups = Math.ceil(types.length / 3);
    types.forEach(function (type, index) {
      const group = Math.floor(index / 3);
      const within = index % 3;
      const groupCenter = (group - (groups - 1) / 2) * 440;
      states.forEach(function (state, stateIndex) {
        positions.push({ type: type, state: state, dx: groupCenter + (stateIndex - 1.5) * 108, dy: -230 + within * 225 });
      });
    });
  } else {
    types.forEach(function (type, rowIndex) {
      states.forEach(function (state, stateIndex) {
        positions.push({ type: type, state: state, dx: [-450, -150, 150, 450][stateIndex], dy: startDy + rowIndex * gap });
      });
    });
  }
  positions.forEach(function (item) {
    const tx = px + item.dx;
    const ty = py + item.dy;
    const cell = { x: tx, y: ty, column: Math.floor(tx / TankGame.Map.tileSize), row: Math.floor(ty / TankGame.Map.tileSize) };
    const trap = game.createTrap(item.type, cell, function () { return 0.42; });
    if (!trap) { return; }
    trap.x = tx; trap.y = ty;
    const state = item.state;
    trap.phase = state;
    trap.state = state;
    trap.broken = state === 'broken';
    trap.alive = true;
    trap.warningTimer = 0.5;
    trap.timer = 0.5;
    trap.cycleTimer = state === 'active' ? 0.2 : (state === 'warning' ? 0.4 : 1.2);
    trap.disabledTimer = state === 'broken' ? 1 : 0;
    if (trap.parts) {
      trap.parts.forEach(function (part) {
        part.x = tx + (part.x - cell.x);
        part.y = ty + (part.y - cell.y);
        part.alive = state !== 'broken';
      });
    }
    game.traps.push(trap);
  });
  game.state = 'PAUSED';
  // 2026-12-28：行距拉大后整体下移 500（相机跟随），把四行都推进可视区。
  game.player.y += (types.length > 5 ? 620 : 500);
  game.updateCamera(0, true);
  await sleep(400);
  return {
    prepared: true,
    rows: types,
    trapCount: game.traps.length,
    width: window.innerWidth,
    height: window.innerHeight
  };
})()
