// 真实浏览器命中口径探针（2026-12-29）：
// 1) 炮台：命中圈从旧 23px 扩到可见基座 40px 后，距中心 35px 的子弹应命中并扣血；
// 2) 高压电容箱：hitRadius 从 24px 扩到 40px 后，距中心 30px 的子弹应打掉部件血量。
// 两发都刻意走「新命中圈内、旧命中圈外」的擦边位置，确保测到的是这次修复而不是中心命中。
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
    window.__projectionHitboxGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__projectionHitboxGame, 5000, '捕获 Game');
  const game = window.__projectionHitboxGame;
  document.getElementById('singlePlayerButton').click();
  await waitFor(() => !document.getElementById('singleModePanel').hidden, 5000, '单打面板');
  document.querySelector('#singleModeSelector [data-mode="endless"]').click();
  document.getElementById('startButton').click();
  await waitFor(() => game.selectedMode === 'endless' && game.state === 'PLAYING', 12000, '无尽开战');
  game.state = 'PAUSED';
  game.updateCamera = function () {};

  const saved = {
    enemies: game.enemies,
    bullets: game.bullets,
    wrecks: game.wrecks,
    enemyBase: game.enemyBase,
    siege: game.siege,
    worldSiege: game.worldMap.siege,
    obstacles: game.worldMap.obstacles,
    obstacleGrid: game.worldMap.obstacleGrid
  };

  // ---- 1) 炮台擦边命中：距中心 35px（旧 23px 必 miss，新 40px 必中）
  const spawn = game.worldMap.playerSpawn || { x: 1200, y: 1200 };
  const turret = TankGame.Entities.createTank(spawn.x, spawn.y, 'enemy');
  turret.isTurret = true;
  turret.turretAngle = 0;
  turret.visualScale = 1;
  turret.alive = true;
  game.makeFixedTurret(turret);
  turret.health = 500;
  turret.maxHealth = 500;
  game.enemies = [turret];
  game.bullets = [];
  game.wrecks = [];
  game.enemyBase = null;
  game.siege = null;
  game.worldMap.siege = null;
  game.worldMap.obstacles = [];
  game.worldMap.obstacleGrid = null;
  const bullet = TankGame.Entities.createBullet(spawn.x - 50, spawn.y - 35, 0, 'player');
  bullet.speed = 1000;
  bullet.damage = 25;
  bullet.lifetime = 2;
  bullet.armingTime = 0;
  bullet.previousX = spawn.x - 50;
  bullet.previousY = spawn.y - 35;
  bullet.x = spawn.x - 50;
  bullet.y = spawn.y - 35;
  game.bullets = [bullet];
  game.updateBullet(bullet, 0.1);
  const turretHealthAfter = turret.health;
  const turretDamaged = turretHealthAfter < 500;

  // ---- 2) 电容箱擦边命中：距中心 30px（旧 24px 必 miss，新 40px 必中）
  const trap = game.traps.find((item) => item.type === 'highVoltageCapacitor' && item.parts && item.parts[0] && item.parts[0].alive);
  if (!trap) { throw new Error('没有找到可测试的高压电容箱'); }
  const part = trap.parts[0];
  const partHpBefore = part.hp;
  const trapBullet = TankGame.Entities.createBullet(part.x - 20, part.y - 30, 0, 'player');
  trapBullet.speed = 1000;
  trapBullet.damage = 25;
  trapBullet.lifetime = 2;
  trapBullet.armingTime = 0;
  trapBullet.previousX = part.x - 20;
  trapBullet.previousY = part.y - 30;
  trapBullet.x = part.x + 20;
  trapBullet.y = part.y - 30;
  trapBullet.alive = true;
  game.bullets = [trapBullet];
  game.handleTrapBulletHits();
  const partHpAfter = part.hp;
  const trapDamaged = partHpAfter < partHpBefore;

  game.enemies = saved.enemies;
  game.bullets = saved.bullets;
  game.wrecks = saved.wrecks;
  game.enemyBase = saved.enemyBase;
  game.siege = saved.siege;
  game.worldMap.siege = saved.worldSiege;
  game.worldMap.obstacles = saved.obstacles;
  game.worldMap.obstacleGrid = saved.obstacleGrid;

  const passed = turretDamaged && trapDamaged && turret.radius === 40 &&
    TankGame.ReworkConfig.traps.highVoltageCapacitor.hitRadius === 40;
  return {
    passed,
    turret: {
      radius: turret.radius,
      oldHitRadius: 23,
      bulletOffset: 35,
      healthBefore: 500,
      healthAfter: turretHealthAfter,
      damaged: turretDamaged
    },
    capacitor: {
      hitRadius: TankGame.ReworkConfig.traps.highVoltageCapacitor.hitRadius,
      oldHitRadius: 24,
      bulletOffset: 30,
      partHpBefore: partHpBefore,
      partHpAfter: partHpAfter,
      damaged: trapDamaged
    }
  };
})()
