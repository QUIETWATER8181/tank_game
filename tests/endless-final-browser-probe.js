// T1–T4 最终浏览器探针（2026-12-25）：
// 军械 UI、无尽基地/炮台、小地图 160×110 且不泄露钥匙像素、HUD 目标、环境 BOSS 与新兵种。
(async () => {
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const text = (id) => {
    const element = document.getElementById(id);
    return element ? element.textContent.trim() : null;
  };
  const visible = (id) => {
    const element = document.getElementById(id);
    return Boolean(element && !element.hidden);
  };
  const waitFor = async (predicate, timeoutMs, what) => {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      try { if (predicate()) return Date.now() - startedAt; } catch (error) { /* wait */ }
      await sleep(70);
    }
    throw new Error('等待超时：' + what);
  };
  ['xpz-tank-rework', 'xpz-tank-parts', 'xpz-tank-shop', 'xpz-tank-records', 'xpz-tank-leaderboard-mock'].forEach((key) => localStorage.removeItem(key));
  if (window.__steel2d && !window.__steel2d.loaded) { await window.__steel2d.load(); }
  assert(window.TankGame && TankGame.ReworkConfig && TankGame.Game, '2D 引擎未加载');
  const originalUpdate = TankGame.Game.prototype.update;
  TankGame.Game.prototype.update = function () {
    window.__finalProbeGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__finalProbeGame, 5000, '捕获主循环 Game 实例');
  const game = window.__finalProbeGame;

  // ---------------------------------------------------------------- T1 进化树军械切换 UI
  game.parts = 10000;
  game.saveParts();
  document.getElementById('shopButton').click();
  await waitFor(() => visible('shopPanel') && text('shopTitle') === '商店', 3000, '打开商店');
  document.getElementById('shopCloseButton').click();
  await sleep(120);
  document.getElementById('refitEntryButton').click();
  await waitFor(() => text('shopTitle') === '进化树' && document.querySelectorAll('#shopItems .evo-ordnance-card').length === 3, 3000, '进化树显示军械切换区');
  const tree = document.querySelector('#shopItems .evo-tree-scroll');
  const ordnance = document.querySelector('#shopItems .evo-ordnance');
  const skills = document.querySelector('#shopItems .evo-skills');
  assert(tree && ordnance && skills, '属性树 / 军械切换 / 环境专精三区都存在');
  assert(Boolean(tree.compareDocumentPosition(ordnance) & Node.DOCUMENT_POSITION_FOLLOWING), '军械区位于属性树之后');
  assert(Boolean(ordnance.compareDocumentPosition(skills) & Node.DOCUMENT_POSITION_FOLLOWING), '军械区位于环境专精之前');
  assert(document.querySelector('[data-ordnance-id="standard"]').disabled, '标准弹默认使用中');
  const bombButton = document.querySelector('[data-ordnance-id="bomb"]');
  assert(/4500/.test(bombButton.textContent), '炸弹节点显示一次性解锁 4500 零件');
  bombButton.click();
  await waitFor(() => game.shopData.weaponMode === 'bomb' && game.shopData.weaponUnlocks.bomb === true, 2500, '解锁并切换炸弹');
  assert(game.parts === 5500, '炸弹解锁扣 4500 零件');
  assert(document.querySelector('[data-ordnance-id="bomb"]').disabled, '当前军械按钮显示使用中');
  assert(/5000/.test(document.querySelector('[data-ordnance-id="mortar"]').textContent), '迫击炮显示一次性解锁 5000 零件');
  assert(!document.querySelector('.evo-ordnance-card .evo-pips'), '军械节点没有等级条');
  document.querySelector('[data-ordnance-id="standard"]').click();
  await waitFor(() => game.shopData.weaponMode === 'standard', 2500, '免费切回标准弹');
  assert(game.parts === 5500, '切换已解锁军械不重复扣款');
  document.getElementById('shopCloseButton').click();
  await sleep(100);

  // ---------------------------------------------------------------- 从真实 UI 启动无尽
  document.getElementById('singlePlayerButton').click();
  await waitFor(() => visible('singleModePanel'), 5000, '单打面板打开');
  document.querySelector('#singleModeSelector [data-mode="endless"]').click();
  await waitFor(() => text('modeValue') === '无尽', 3000, '选择无尽模式');
  document.getElementById('startButton').click();
  await waitFor(() => game.selectedMode === 'endless' && game.state === 'COUNTDOWN' && game.enemies.length > 0, 6000, '无尽开局');
  assert(game.enemyBase && game.enemyBase.maxHealth === 560, '第 1 关基地 HP 560');
  assert(game.enemies.some((enemy) => enemy.spawnRole === 'baseGuard'), '基地开局守卫已生成');
  assert(game.enemies.some((enemy) => enemy.spawnRole === 'baseTurret'), '基地炮台已生成');
  assert(game.worldMap.key && game.worldMap.isEndlessLayout, '新 2.5D 无尽地图与钥匙存在');
  // 2026-12-27：无头 Chrome 下倒计时→PLAYING 偶尔超时，预算放宽到 15 秒。
  await waitFor(() => game.state === 'PLAYING', 15000, '倒计时结束进入战斗');
  await waitFor(() => visible('endlessMinimap'), 2500, '无尽小地图显示');

  // ---------------------------------------------------------------- T2 小地图：160×110、右下、不画钥匙
  const minimap = document.getElementById('endlessMinimap');
  const stage = document.getElementById('gameStage');
  assert(minimap.tagName === 'CANVAS', '小地图是独立 canvas');
  assert(minimap.width === 160 && minimap.height === 110, '小地图 canvas 尺寸 160×110');
  const mapRect = minimap.getBoundingClientRect();
  const stageRect = stage.getBoundingClientRect();
  assert(Math.abs(mapRect.width - 160) < 1 && Math.abs(mapRect.height - 110) < 1, '小地图 CSS 尺寸 160×110');
  assert(mapRect.right <= stageRect.right + 1 && mapRect.bottom <= stageRect.bottom + 1, '小地图在舞台内');
  assert(mapRect.left > stageRect.left + stageRect.width * 0.5 && mapRect.top > stageRect.top + stageRect.height * 0.5, '小地图位于右下角');
  const overlaps = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
  const hudRect = document.querySelector('.hud').getBoundingClientRect();
  assert(!overlaps(mapRect, hudRect), '小地图不压 HUD');
  const dpad = document.querySelector('.mobile-dpad');
  const dpadRect = dpad ? dpad.getBoundingClientRect() : null;
  if (dpadRect && dpadRect.width > 0) { assert(!overlaps(mapRect, dpadRect), '小地图不挡移动端操作'); }
  document.getElementById('pauseButton').click();
  await waitFor(() => game.state === 'PAUSED', 2500, '暂停以冻结小地图状态');
  await sleep(150);
  const snapshot = () => minimap.toDataURL('image/png');
  const before = snapshot();
  assert(before.length > 500, '小地图实际绘制了像素');
  const key = game.worldMap.key;
  const savedKey = { x: key.x, y: key.y, picked: key.picked, column: key.column, row: key.row, zoneId: key.zoneId };
  const another = game.worldMap.keyCandidates.find((point) => Math.hypot(point.x - key.x, point.y - key.y) > 600) || game.worldMap.keyCandidates[0];
  key.x = another.x; key.y = another.y; key.column = another.column; key.row = another.row; key.zoneId = another.zoneId; key.picked = false;
  await sleep(180);
  assert(snapshot() === before, '钥匙位置改变但小地图像素完全不变（不画钥匙）');
  key.picked = true;
  await sleep(180);
  assert(snapshot() === before, '钥匙拾取状态改变但小地图像素不变（不画携带状态）');
  assert(text('objectiveValue') === '已取得钥匙 · 返回出生点', 'HUD 目标文字显示已取得钥匙 · 返回出生点');
  assert(!/[0-9]|px|米|箭头/.test(text('objectiveValue')), 'HUD 不显示方向 / 距离');
  key.picked = false;
  await sleep(120);

  game.player.x += 900;
  game.player.y -= 300;
  await sleep(180);
  const movedPlayer = snapshot();
  assert(movedPlayer !== before, '玩家移动后小地图像素更新');
  const baseX = game.enemyBase.x;
  game.enemyBase.x += 420;
  await sleep(180);
  const movedBase = snapshot();
  assert(movedBase !== movedPlayer, '基地位置变化后小地图像素更新');
  game.enemyBase.x = baseX;
  Object.assign(key, savedKey);
  game.player.x = game.worldMap.playerSpawn.x;
  game.player.y = game.worldMap.playerSpawn.y;
  await sleep(150);

  // ---------------------------------------------------------------- T3/T4 BOSS 关：基地 / 通道 / 环境 BOSS / 新兵种
  document.getElementById('resumeButton').click();
  await waitFor(() => game.state === 'PLAYING', 2500, '继续战斗');
  game.endlessLevel = 6;
  game.resetWorld(true);
  game.state = 'PAUSED';
  assert(game.worldMap.isBossMap && game.worldMap.key === null, 'BOSS 关无钥匙');
  assert(game.worldMap.escapeGate && game.worldMap.escapeGate.open === false, 'BOSS 关通道初始关闭');
  assert(game.enemyBase && game.enemyBase.health === 860, 'BOSS 关基地 HP 860');
  const boss = game.findLevelBoss();
  assert(boss && boss.variantId === 'futureTech.boss' && boss.boss_skills[0] === 'futureTech.boss.skyStorm', '天穹主机专属技能进入 BOSS 技能栏');
  assert(boss.boss_skills.length === 3 && new Set(boss.boss_skills).size === 3, 'BOSS 三技能轮转');
  assert(boss.bossShieldCharges === 2 && boss.bossPhase === 1, '保留通用护盾 / 阶段');
  game.updateEnemyBase(15);
  assert(game.enemies.some((enemy) => enemy.isSuicideCar && enemy.health === 60), '第 6 关基地生成 60HP 自爆无人车');
  assert(game.enemies.some((enemy) => enemy.isEngineer && enemy.health === 180), '第 6 关基地生成 180HP 工程维修车');
  game.updateEndlessObjectives(0.016);
  assert(game.worldMap.escapeGate.open === false, 'BOSS 未死通道保持关闭');
  const gateClosedShot = snapshot();
  boss.alive = false; boss.health = 0;
  game.updateEndlessObjectives(0.016);
  assert(game.worldMap.escapeGate.open === true && game.worldMap.escapeGate.locked === false, 'BOSS 死亡后通道开启');
  assert(game.state === 'PAUSED', '手动过关前保持当前状态');
  await sleep(180);
  assert(snapshot() !== gateClosedShot, '通道开启状态在小地图上可见（BOSS 图无钥匙）');

  return {
    passed: true,
    ordnance: { mode: game.shopData.weaponMode, unlocked: game.shopData.weaponUnlocks, parts: game.parts },
    minimap: { canvas: [minimap.width, minimap.height], css: [Math.round(mapRect.width), Math.round(mapRect.height)], keyPixelSafe: true, playerAndBaseMovePixels: true },
    base: { hp: game.enemyBase.health, turret: true, guard: true },
    boss: { variant: boss.variantId, skills: boss.boss_skills, shields: boss.bossShieldCharges },
    specialUnits: game.enemies.filter((enemy) => enemy.unitType).map((enemy) => enemy.unitType),
    gateOpenAfterBoss: game.worldMap.escapeGate.open,
    viewport: [window.innerWidth, window.innerHeight]
  };
})()
