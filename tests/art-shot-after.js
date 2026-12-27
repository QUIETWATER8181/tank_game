// T5 美术截图专用 after 脚本：从真实 index.html 启动 2D 引擎，切到指定环境 / 场景。
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const waitFor = async (predicate, timeoutMs, what) => {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      try { if (predicate()) return; } catch (error) { /* wait */ }
      await sleep(60);
    }
    throw new Error('等待超时：' + what);
  };
  const params = new URLSearchParams(location.search);
  const environmentId = params.get('artEnv') || 'futureTech';
  const level = Number(params.get('artLevel') || 6);
  const scene = params.get('artScene') || 'gate';
  const mode = params.get('artMode') || 'endless';
  if (window.__steel2d && !window.__steel2d.loaded) { await window.__steel2d.load(); }
  await waitFor(() => window.TankGame && TankGame.Game, 8000, '2D 引擎脚本');
  const originalUpdate = TankGame.Game.prototype.update;
  TankGame.Game.prototype.update = function () {
    window.__artGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__artGame, 5000, '主循环 Game 实例');
  const game = window.__artGame;
  document.getElementById('singlePlayerButton').click();
  await waitFor(() => !document.getElementById('singleModePanel').hidden, 5000, '单打模式面板');
  const modeButton = document.querySelector('#singleModeSelector [data-mode="' + (mode === 'blast' ? 'blast' : 'endless') + '"]');
  if (modeButton) modeButton.click();
  document.getElementById('startButton').click();
  await waitFor(() => game.state === 'COUNTDOWN' || game.state === 'CINEMATIC' || game.state === 'PLAYING', 6000, '进入倒计时');
  game.environmentOverride = environmentId;
  if (mode === 'blast') {
    game.setMode('blast');
    game.endlessLevel = level;
  } else {
    game.setMode('endless');
    game.endlessLevel = level;
  }
  game.resetWorld(false);
  game.countdown = 0.05;
  game.countdownTick = 1;
  game.state = 'COUNTDOWN';
  // 2026-12-27：无头 Chrome 下倒计时→PLAYING 偶尔超时，预算放宽到 8 秒。
  await waitFor(() => game.state === 'PLAYING', 8000, '跳过开场倒计时进入战斗');
  game.player.invulnerable = 0;
  game.player.health = game.player.maxHealth;
  game.enemies.forEach(function (enemy) {
    if (enemy && enemy.mode) { enemy.mode.enemySpeed *= 0.2; enemy.fireCooldown = 999; }
  });
  // 演示特殊单位 / 基地出兵：直接推进基地计时，不改变兵种生成规则。
  if (mode !== 'blast' && game.enemyBase) {
    if (scene === 'base' || scene === 'showcase') { game.updateEnemyBase(level >= 6 ? 15 : (level >= 3 ? 10 : 1)); }
  }
  if (scene === 'base' || scene === 'showcase') {
    // 仅用于对照截图：把基地兵种摆在各自槽位，避免互相遮挡，便于检查 2.5D 造型。
    const base = game.worldMap.enemyBaseAnchor;
    const units = game.enemies.filter(function (enemy) { return enemy.baseOwned && !enemy.isTurret && enemy.alive; });
    const slots = [{ dx: -235, dy: 95 }, { dx: 205, dy: 120 }, { dx: -205, dy: 205 }, { dx: 190, dy: 225 }];
    units.forEach(function (enemy, index) {
      const slot = slots[index % slots.length];
      enemy.x = base.x + slot.dx;
      enemy.y = base.y + slot.dy;
    });
    // 基地精修后外郭更宽，截图里把固定炮台也挪到右翼外侧，避免被堡垒挡住。
    game.enemies.forEach(function (enemy) {
      if (enemy && enemy.isTurret && enemy.alive) { enemy.x = base.x + 215; enemy.y = base.y + 35; }
    });
  }
  if (scene === 'gate') {
    const gate = game.worldMap.escapeGateAnchor;
    game.player.x = gate.x;
    game.player.y = gate.y + 90;
    game.player.bodyAngle = -Math.PI / 2;
    game.player.turretAngle = -Math.PI / 2;
  } else if (scene === 'gate-open') {
    const gate = game.worldMap.escapeGate;
    if (gate) { gate.open = true; gate.locked = false; gate.animation = 1; }
    game.player.x = gate.x;
    game.player.y = gate.y + 90;
    game.player.bodyAngle = -Math.PI / 2;
    game.player.turretAngle = -Math.PI / 2;
  } else if (scene === 'base') {
    const base = game.worldMap.enemyBaseAnchor;
    game.player.x = base.x - 340;
    game.player.y = base.y + 70;
    game.player.bodyAngle = -Math.PI / 4;
    game.player.turretAngle = -Math.PI / 4;
  } else if (scene === 'key') {
    const key = game.worldMap.key;
    game.player.x = key.x + 170;
    game.player.y = key.y + 120;
    game.player.bodyAngle = Math.PI * 0.8;
    game.player.turretAngle = Math.PI * 0.8;
  } else if (scene === 'showcase') {
    const base = game.worldMap.enemyBaseAnchor;
    game.player.x = base.x - 300;
    game.player.y = base.y + 80;
    game.player.bodyAngle = -Math.PI / 4;
    game.player.turretAngle = -Math.PI / 4;
    // 让画面里出现环境精英与两种新兵种；这是美术对照场景，不改变正式生成逻辑。
    const eliteDef = TankGame.ReworkRules.getEnvironmentVariant(environmentId, 'elite', 0);
    if (eliteDef) {
      const elite = TankGame.Entities.createTank(base.x - 420, base.y + 200, 'enemy');
      elite.spawnRole = 'environmentElite'; elite.eliteVariant = 'environment'; elite.environmentId = environmentId;
      elite.variantId = eliteDef.id; elite.variantLabel = eliteDef.label; elite.variantStatus = eliteDef.status;
      elite.health = 250; elite.maxHealth = 250; elite.baseHealth = 100; elite.baseDamage = 20; elite.bulletDamage = 20;
      elite.mode = Object.assign({}, game.getEnemyMode(game.getActiveLevelConfig()));
      TankGame.AI.initialize(elite, 0, elite.mode);
      game.makeEliteEnemy(elite); game.configureEnvironmentElite(elite, eliteDef);
      game.enemies.push(elite);
    }
    if (game.enemyBase && !game.enemies.some(function (e) { return e.isEngineer; })) {
      game.enemyBase.engineerTimer = 0.01; game.updateEnemyBase(0.02);
    }
    if (game.enemyBase && !game.enemies.some(function (e) { return e.isSuicideCar; })) {
      game.enemyBase.suicideTimer = 0.01; game.updateEnemyBase(0.02);
    }
  } else if (scene === 'traps') {
    // 代表机关四态对照：上排高压电容箱（待机/预警/激活/破坏），下排毒气喷口四态。
    const px = game.player.x;
    const py = game.player.y;
    game.enemies = [];
    game.enemyBase = null;
    game.worldMap.enemyBase = null;
    game.traps = [];
    const rows = [{ type: 'highVoltageCapacitor', dy: -230 }, { type: 'gasVent', dy: -100 }];
    const states = ['idle', 'warning', 'active', 'broken'];
    rows.forEach(function (row) {
      [-240, -80, 80, 240].forEach(function (dx, index) {
        const tx = px + dx;
        const ty = py + row.dy;
        const cell = { x: tx, y: ty, column: Math.floor(tx / TankGame.Map.tileSize), row: Math.floor(ty / TankGame.Map.tileSize) };
        const trap = game.createTrap(row.type, cell, function () { return 0.42; });
        trap.x = tx; trap.y = ty;
        const state = states[index];
        trap.phase = state; trap.state = state;
        trap.broken = state === 'broken';
        trap.alive = true;
        if (trap.parts) {
          trap.parts.forEach(function (part) {
            part.x = tx + (part.x - cell.x); part.y = ty + (part.y - cell.y);
            part.alive = state !== 'broken';
          });
        }
        game.traps.push(trap);
      });
    });
    game.state = 'PAUSED';
  } else if (scene === 'traps-gallery') {
    // 某个环境的全部机关同屏展示（用于真实 Canvas 冒烟与美术验收）。
    const px = game.player.x;
    const py = game.player.y;
    game.enemies = [];
    game.enemyBase = null;
    game.worldMap.enemyBase = null;
    game.traps = [];
    const definitions = TankGame.ReworkConfig.traps;
    const types = Object.keys(definitions).filter(function (type) { return definitions[type].environmentId === environmentId; });
    const columns = Math.max(1, Math.min(5, Math.ceil(Math.sqrt(types.length * 1.35))));
    const rows = Math.ceil(types.length / columns);
    const spacingX = 200;
    const spacingY = 150;
    const left = px - (columns - 1) * spacingX / 2;
    const top = py - 285 - (rows - 1) * spacingY / 2;
    const states = ['idle', 'warning', 'active', 'broken'];
    types.forEach(function (type, index) {
      const tx = left + (index % columns) * spacingX;
      const ty = top + Math.floor(index / columns) * spacingY;
      const cell = { x: tx, y: ty, column: Math.floor(tx / TankGame.Map.tileSize), row: Math.floor(ty / TankGame.Map.tileSize) };
      const trap = game.createTrap(type, cell, function () { return 0.42; });
      trap.x = tx; trap.y = ty;
      const state = states[index % states.length];
      trap.phase = state; trap.state = type === 'fallingTile' && state === 'active' ? 'collapsed' : state;
      trap.broken = state === 'broken';
      trap.alive = true;
      trap.warningTimer = 0.5; trap.timer = 0.5; trap.cycleTimer = 0.4;
      trap.targetX = tx; trap.targetY = ty;
      trap.headX = tx + 35; trap.headY = ty + 75;
      if (trap.parts) {
        trap.parts.forEach(function (part) {
          part.x = tx + (part.x - cell.x); part.y = ty + (part.y - cell.y);
          part.alive = state !== 'broken';
        });
      }
      game.traps.push(trap);
    });
    game.state = 'PAUSED';
  }
  game.updateCamera(0, true);
  await sleep(350);
  return { prepared: true, scene: scene, environmentId: environmentId, level: level, mode: mode, width: window.innerWidth, height: window.innerHeight };
})()
