// M1 真实浏览器探针：从主菜单进入无尽，验证未来科技城堡的碰撞、门 / 绞盘 / 侧墙、供能护盾、警报、核心奖励与胜利不变。
(async () => {
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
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
  assert(window.TankGame && TankGame.Game && TankGame.SiegeCitadel && TankGame.SiegeArt, '2D 引擎 / 攻城模块未加载');
  const originalUpdate = TankGame.Game.prototype.update;
  TankGame.Game.prototype.update = function () {
    window.__siegeProbeGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__siegeProbeGame, 5000, '捕获 Game');
  const game = window.__siegeProbeGame;
  document.getElementById('singlePlayerButton').click();
  await waitFor(() => !document.getElementById('singleModePanel').hidden, 5000, '单打面板');
  document.querySelector('#singleModeSelector [data-mode="endless"]').click();
  await waitFor(() => document.getElementById('modeValue').textContent.trim() === '无尽', 3000, '选择无尽');
  document.getElementById('startButton').click();
  await waitFor(() => game.selectedMode === 'endless' && game.state === 'PLAYING', 12000, '无尽开战');
  game.state = 'PAUSED';
  game.updateCamera = function () {};
  game.player.invulnerable = 9999;

  const Siege = TankGame.SiegeCitadel;
  const Map = TankGame.Map;
  const Entities = TankGame.Entities;
  let siege = game.siege;
  assert(siege && game.worldMap.siege === siege, '未来科技第 1 关启用城堡');
  assert(game.enemyBase === siege.core && siege.core.maxHealth === 560 && siege.core.health === 560, '第 1 关核心 560 HP');
  assert(game.enemies.filter((enemy) => enemy.spawnRole === 'baseTurret').length === 3, '真实开局有 3 座炮塔');
  assert(game.enemies.filter((enemy) => enemy.baseGarrison).length === 2, '真实开局有 2 名常驻守军');
  assert(game.traps.filter((trap) => trap.siegeTrap).length === 3 && game.traps.length === 15, '真实开局有 2 地雷 + 电容箱 + 方案A额外随机机关，共 15 机关');
  assert(Map.validate(game.worldMap).valid && Map.validate(game.worldMap).siegeRoutesClear, '城堡净空后地图 / 四路线仍验证通过');
  assert(Map.circleCollides(game.worldMap, { x: 5110, y: 1850, radius: 23 }), '关闭的正门挡玩家');
  assert(!Map.circleCollides(game.worldMap, { x: 5300, y: 1700, radius: 23 }), '内院可进入');

  // 真实移动循环：玩家向上顶关闭的门，被挡住。
  game.player.x = 5110;
  game.player.y = 1860;
  game.player.bodyAngle = -Math.PI / 2;
  const moveInput = { isDown: (key) => key === 'KeyW', pointer: { inside: false } };
  for (let i = 0; i < 20; i += 1) { Entities.updatePlayer(game.player, moveInput, game.worldMap, 0.1, [], null); }
  assert(game.player.y > 1830, '真实玩家移动被关闭的正门挡住，y=' + game.player.y);

  // 真实子弹路由：先打门，不能穿门打供能塔 / 核心。
  const gateBefore = siege.gate.health;
  const pylonBefore = siege.pylon.health;
  const coreBefore = siege.core.health;
  const bullet = Entities.createBullet(5110, 1848, -Math.PI / 2, 'player');
  bullet.speed = 600;
  bullet.damage = 30;
  game.updateBullet(bullet, 80 / 600);
  assert(!bullet.alive && siege.gate.health === gateBefore - 30, '真实玩家子弹命中门并扣 30');
  assert(siege.pylon.health === pylonBefore && siege.core.health === coreBefore, '子弹没有穿门伤到内院');

  // 绞盘 -> opening 1.5s -> open；玩家真实移动通过。
  Siege.damageStructure(game, siege.winch, 999, {});
  assert(!siege.winch.alive && siege.gate.state === 'opening', '绞盘毁后正门 opening');
  Siege.update(siege, game, 1.6);
  assert(siege.gate.state === 'open' && !siege.gate.alive, '1.5 秒后正门 open');
  for (let i = 0; i < 12; i += 1) { Entities.updatePlayer(game.player, moveInput, game.worldMap, 0.1, [], null); }
  assert(game.player.y < 1800, '正门打开后玩家真实移动进入内院，y=' + game.player.y);

  // 西侧爆破点：打穿后可通过。
  assert(Map.circleCollides(game.worldMap, { x: 4905, y: 1480, radius: 23 }), '完好爆破点挡路');
  Siege.damageStructure(game, siege.breach, 999, {});
  assert(!siege.breach.alive && !Map.circleCollides(game.worldMap, { x: 4905, y: 1480, radius: 23 }), '打穿后出现西侧缺口');

  // 供能塔护盾 -> 塔毁 -> 核心可伤 -> 1 秒警报 2 人。
  assert(Siege.isShielded(siege), '初始核心护盾在线');
  const shieldedBefore = siege.core.health;
  Siege.damageStructure(game, siege.core, 200, {});
  assert(siege.core.health === shieldedBefore, '护盾在线核心免伤');
  const alarmBefore = game.enemies.filter((enemy) => enemy.alarmGuard).length;
  Siege.damageStructure(game, siege.pylon, 999, {});
  assert(!Siege.isShielded(siege) && siege.alarm.pending > 0, '塔毁护盾失效并进入警报延迟');
  Siege.update(siege, game, 0.5);
  assert(game.enemies.filter((enemy) => enemy.alarmGuard).length === alarmBefore, '0.5 秒尚未出警报增援');
  Siege.update(siege, game, 0.7);
  assert(game.enemies.filter((enemy) => enemy.alarmGuard).length === alarmBefore + 2, '1 秒后恰好出 2 名警报增援');
  Siege.update(siege, game, 5);
  assert(game.enemies.filter((enemy) => enemy.alarmGuard).length === alarmBefore + 2, '警报只触发一次');
  Siege.damageStructure(game, siege.core, 50, {});
  assert(siege.core.health === shieldedBefore - 50, '塔毁后核心正常掉血');

  // 第 3 关阶段机关：电磁场由供能塔供电，塔毁断电。
  game.endlessLevel = 3;
  game.resetWorld(true);
  game.state = 'PAUSED';
  game.player.invulnerable = 9999;
  siege = game.siege;
  const fieldTrap = game.traps.find((trap) => trap.type === 'electromagneticField' && trap.powerRequired);
  assert(fieldTrap && game.traps.length === 16, '第 3 关有供能电磁场，总机关 16');
  game.updateTraps(0.1);
  assert(fieldTrap.powered === true, '供能塔存活时电磁场供电');
  Siege.damageStructure(game, siege.pylon, 999, {});
  game.updateTraps(0.1);
  assert(fieldTrap.powered === false && fieldTrap.phase === 'offline', '供能塔毁后电磁场断电');

  // 核心陷落：+100 只一次、停兵、不自动过关；仍要钥匙回出生点。
  game.endlessLevel = 1;
  game.resetWorld(true);
  game.state = 'PAUSED';
  game.player.invulnerable = 9999;
  siege = game.siege;
  const scoreBefore = game.score;
  const partsBefore = game.parts;
  Siege.damageStructure(game, siege.pylon, 999, {});
  Siege.update(siege, game, 1.1);
  Siege.damageStructure(game, siege.core, 99999, {});
  assert(!siege.core.alive && siege.fallen, '核心归零，城池陷落');
  assert(game.score === scoreBefore + 100 && game.parts === partsBefore, '毁核心只 +100 分、不发零件');
  Siege.damageStructure(game, siege.core, 99999, {});
  assert(game.score === scoreBefore + 100, '核心奖励只发一次');
  const spawnsAtFall = siege.core.spawnCount;
  game.updateEnemyBase(30);
  assert(siege.core.spawnCount === spawnsAtFall, '核心毁后停止出兵');
  assert(game.state === 'PAUSED', '毁核心不自动过关');
  game.worldMap.key.picked = true;
  game.player.x = game.worldMap.playerSpawn.x;
  game.player.y = game.worldMap.playerSpawn.y;
  game.updateEndlessObjectives(0.016);
  assert(game.state === 'REWARD', '拿钥匙回出生点仍正常过关');

  return {
    passed: true,
    coreHp: 560,
    turrets: 3,
    garrison: 2,
    fixedTraps: 3,
    totalTraps: 15,
    stage3Traps: 16,
    gate: 'closed -> opening -> open',
    breach: 'intact -> broken',
    shield: 'on -> off',
    alarmGuards: 2,
    coreReward: 100,
    victory: 'key + spawn still required'
  };
})()
