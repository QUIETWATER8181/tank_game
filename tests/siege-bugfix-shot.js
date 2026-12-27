// 视觉修复轮截图：把镜头放到最近的中继塔旁，并在旁边放一个补给空投，
// 用于确认「侧挂电池不再像贴纸」「装饰不重叠」「补给读法明确」。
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
    window.__bugfixShotGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__bugfixShotGame, 5000, '捕获 Game');
  const game = window.__bugfixShotGame;
  document.getElementById('singlePlayerButton').click();
  await waitFor(() => !document.getElementById('singleModePanel').hidden, 5000, '单打面板');
  document.querySelector('#singleModeSelector [data-mode="endless"]').click();
  document.getElementById('startButton').click();
  await waitFor(() => game.selectedMode === 'endless' && game.state === 'PLAYING', 12000, '无尽开战');
  game.state = 'PAUSED';
  game.updateCamera = function () {};
  game.player.invulnerable = 9999;
  const relay = (game.worldMap.decorations || []).find(function (decoration) { return decoration.kind === 'techRelay'; }) ||
    (game.worldMap.decorations || [])[0];
  if (!relay) { throw new Error('地图没有装饰物'); }
  game.player.x = relay.x + 40;
  game.player.y = relay.y + 90;
  game.supplies.length = 0;
  game.supplies.push({ x: relay.x + 150, y: relay.y + 40, type: 'shield', pulse: 0.6, dropHeight: 0, airborne: false });
  game.camera.x = relay.x - 720 + 150;
  game.camera.y = relay.y - 450;
  await sleep(350);
  // 诊断：先正常渲染一帧，再临时清空装饰重渲染一帧，对比像素差异范围，
  // 用来判断镜头里的「半透明青绿箱」到底是不是装饰物画出来的。
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  const sample = function () {
    game.render(0);
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  };
  const before = sample();
  const savedDecorations = game.worldMap.decorations.slice();
  game.worldMap.decorations = [];
  const after = sample();
  game.worldMap.decorations = savedDecorations;
  const savedObstacles = game.worldMap.obstacles;
  const savedGrid = game.worldMap.obstacleGrid;
  const savedCount = game.worldMap._obstacleGridCount;
  game.worldMap.obstacles = [];
  game.worldMap.obstacleGrid = null;
  game.worldMap._obstacleGridCount = 0;
  const afterObstacles = sample();
  game.worldMap.obstacles = savedObstacles;
  game.worldMap.obstacleGrid = savedGrid;
  game.worldMap._obstacleGridCount = savedCount;
  // 2026-12-27 鬼影排查扩展：补给 / 能量罐 / 机关 / 城堡 单层开关逐层 diff。
  const savedSupplies = game.supplies.slice();
  game.supplies.length = 0;
  const afterSupplies = sample();
  game.supplies = savedSupplies;
  const savedCans = (game.energyCans || []).slice();
  game.energyCans = [];
  const afterCans = sample();
  game.energyCans = savedCans;
  const savedTraps = (game.traps || []).slice();
  game.traps = [];
  const afterTraps = sample();
  game.traps = savedTraps;
  const savedSiege = game.siege;
  const savedMapSiege = game.worldMap.siege;
  game.siege = null;
  game.worldMap.siege = null;
  const afterSiege = sample();
  game.siege = savedSiege;
  game.worldMap.siege = savedMapSiege;
  const diffBox = function (a, b) {
    let count = 0;
    let x1 = 1e9, y1 = 1e9, x2 = -1, y2 = -1;
    for (let i = 0; i < a.length; i += 4) {
      const delta = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      if (delta > 24) {
        count += 1;
        const px = (i / 4) % canvas.width;
        const py = Math.floor((i / 4) / canvas.width);
        if (px < x1) { x1 = px; }
        if (px > x2) { x2 = px; }
        if (py < y1) { y1 = py; }
        if (py > y2) { y2 = py; }
      }
    }
    return { pixels: count, box: [x1, y1, x2, y2] };
  };
  const decorDiff = diffBox(before, after);
  const obstacleDiff = diffBox(before, afterObstacles);
  const supplyDiff = diffBox(before, afterSupplies);
  const canDiff = diffBox(before, afterCans);
  const trapDiff = diffBox(before, afterTraps);
  const siegeDiff = diffBox(before, afterSiege);
  let changed = 0;
  let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
  for (let i = 0; i < before.length; i += 4) {
    const delta = Math.abs(before[i] - after[i]) + Math.abs(before[i + 1] - after[i + 1]) + Math.abs(before[i + 2] - after[i + 2]);
    if (delta > 24) {
      changed += 1;
      const px = (i / 4) % canvas.width;
      const py = Math.floor((i / 4) / canvas.width);
      if (px < minX) { minX = px; }
      if (px > maxX) { maxX = px; }
      if (py < minY) { minY = py; }
      if (py > maxY) { maxY = py; }
    }
  }
  game.render(0);
  const k = TankGame.View && TankGame.View.isPitched() ? TankGame.View.k : 1;
  const view = (game.worldMap.decorations || []).filter(function (decoration) {
    const sx = decoration.x - game.camera.x;
    const sy = (decoration.y - game.camera.y) * k;
    return sx >= -60 && sx <= 1500 && sy >= -60 && sy <= 960;
  }).map(function (decoration) {
    return [decoration.kind, Math.round(decoration.x), Math.round(decoration.y), Math.round((decoration.x - game.camera.x)), Math.round((decoration.y - game.camera.y) * k), Number(decoration.scale.toFixed(2))];
  });
  return {
    relay: [Math.round(relay.x), Math.round(relay.y)],
    k: k,
    viewDecorations: view,
    decorDiff: decorDiff,
    obstacleDiff: obstacleDiff,
    supplyDiff: supplyDiff,
    canDiff: canDiff,
    trapDiff: trapDiff,
    siegeDiff: siegeDiff,
    decorErrors: {
      battlefield: TankGame.Battlefield && TankGame.Battlefield.lastDecorationError ? TankGame.Battlefield.lastDecorationError : null,
      sceneArt: TankGame.SceneArt && TankGame.SceneArt.lastDecorationError ? TankGame.SceneArt.lastDecorationError : null
    },
    decorationGapCheck: (() => {
      let min = Infinity;
      const list = game.worldMap.decorations || [];
      for (let i = 0; i < list.length; i += 1) {
        for (let j = i + 1; j < list.length; j += 1) {
          min = Math.min(min, Math.hypot(list[i].x - list[j].x, list[i].y - list[j].y));
        }
      }
      return Number.isFinite(min) ? Math.round(min) : null;
    })(),
    camera: game.camera,
    viewport: [window.innerWidth, window.innerHeight]
  };
})()
