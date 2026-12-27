// 《无尽重装》M5 能量罐表现探针：真实帧循环里验 HUD 图标、专用拾取音与 2.5D 渲染。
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
      try { if (predicate()) { return Date.now() - startedAt; } } catch (error) { /* 继续等 */ }
      await sleep(60);
    }
    throw new Error('等待超时：' + what);
  };

  ['xpz-tank-rework', 'xpz-tank-parts', 'xpz-tank-shop', 'xpz-tank-records', 'xpz-tank-leaderboard-mock'].forEach((key) => localStorage.removeItem(key));
  if (window.__steel2d && !window.__steel2d.loaded) { await window.__steel2d.load(); }
  assert(window.__steel2d.files.indexOf('js/audio.js') !== -1, 'boot FILES 缺 audio.js');
  assert(window.__steel2d.files.indexOf('js/rework-traps.js') !== -1, 'boot FILES 缺 rework-traps.js');

  const originalUpdate = TankGame.Game.prototype.update;
  TankGame.Game.prototype.update = function () {
    window.__energyFxProbeGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__energyFxProbeGame, 5000, '捕获主循环 Game 实例');
  const game = window.__energyFxProbeGame;

  const hudIcon = document.querySelector('#crystalHud .energy-can-hud-icon');
  assert(hudIcon && hudIcon.tagName.toLowerCase() === 'svg', 'HUD 能量前有同款 SVG 罐体图标');
  assert(hudIcon.querySelector('rect') && hudIcon.querySelectorAll('path').length >= 2, 'HUD 图标包含玻璃窗、闪电与金属轮廓');
  assert(document.querySelector('#crystalHud .energy-hud-label').textContent.replace(/\s+/g, '') === '能量', 'HUD 标签仍为能量');

  document.getElementById('singlePlayerButton').click();
  await waitFor(() => visible('singleModePanel'), 8000, '单打面板打开');
  document.querySelector('#singleModeSelector [data-mode="endless"]').click();
  await waitFor(() => text('modeValue') === '无尽', 5000, '选中无尽模式');
  document.getElementById('startButton').click();
  await waitFor(() => game.selectedMode === 'endless' && game.endlessLevel === 1 && game.traps.length === 10 && game.energyCans.length === 2, 8000, '未来科技开局');
  await waitFor(() => game.state === 'PLAYING', 15000, '倒计时结束进入真实战斗帧循环');
  game.player.invulnerable = 999;
  game.unlockFieldSkill('mechanicalAscension');
  document.getElementById('pauseButton').click();
  await waitFor(() => visible('pausePanel'), 3000, '暂停面板打开');
  document.getElementById('resumeButton').click();
  await waitFor(() => game.state === 'PLAYING' && visible('fieldSkillHud') && visible('crystalHud'), 3000, '解锁后显示能量 HUD');

  const iconRect = hudIcon.getBoundingClientRect();
  assert(iconRect.width >= 10 && iconRect.height >= 10, 'HUD 能量罐图标实际可见且有尺寸');
  assert(hudIcon.closest('#crystalHud').querySelector('.energy-hud-label') !== null, '图标位于能量标签前');
  assert(TankGame.Audio && typeof TankGame.Audio.playEnergyCanPickup === 'function', 'Audio 已提供能量罐专用拾取音入口');
  assert(TankGame.Audio.context && TankGame.Audio.context.state !== 'closed', '点击开战后 AudioContext 已初始化');

  const audio = TankGame.Audio;
  const originalSynth = audio.playEnergyCanPickup;
  const originalPlay = audio.play;
  const synthResults = [];
  const genericSounds = [];
  audio.playEnergyCanPickup = function () {
    const result = originalSynth.apply(this, arguments);
    synthResults.push(result);
    return result;
  };
  audio.play = function (name) {
    genericSounds.push(name);
    return originalPlay.apply(this, arguments);
  };

  // 第一颗：真实击破路径，HUD 能量从 0% 变 20%；专用合成音接上，普通 pickup.wav 不触发。
  game.onEnergyCanHit(game.energyCans[0], { team: 'player', damage: 999 });
  await waitFor(() => game.energyCans.length === 1 && game.score === 1 && game.fieldEnergy === 20, 2500, '第一颗能量罐击破奖励');
  await waitFor(() => text('crystalValue') === '20%', 2000, 'HUD 能量更新为 20%');
  assert(synthResults.length === 1 && synthResults[0] === true, '真实浏览器里调度了能量罐合成音');
  assert(audio.lastEnergyPickupStep === 0, '第一颗从基础调起音');
  assert(genericSounds.indexOf('pickup') === -1, '能量罐击破不触发普通 pickup');
  assert(TankGame.Effects.particles.some((particle) => particle.kind === 'ring'), '拾取后出现青色冲击环');
  assert(TankGame.Effects.particles.some((particle) => particle.kind === 'spark' && particle.vx !== 0), '拾取后出现磁吸火花');

  // 第二颗：连续拾取升半音，并且刷新后的音效仍走同一个专用入口。
  game.onEnergyCanHit(game.energyCans[0], { team: 'player', damage: 999 });
  await waitFor(() => game.energyCans.length === 0 && game.score === 2 && game.fieldEnergy === 40, 2500, '第二颗能量罐击破奖励');
  assert(synthResults.length === 2 && synthResults[1] === true, '第二颗同样调度成功');
  assert(audio.lastEnergyPickupStep === 1, '连续拾取升一个半音');
  assert(genericSounds.indexOf('pickup') === -1, '连续拾取仍未触发普通 pickup');

  // 重置一关后再渲染一颗能量罐做 2.5D 截图：冻结镜头在罐体附近，避免随机出生点让它落在屏幕边缘。
  game.resetWorld(true);
  game.state = 'PLAYING';
  game.player.invulnerable = 999;
  await waitFor(() => game.traps.length === 10 && game.energyCans.length === 2, 4000, '重置后能量罐刷新');
  assert(audio.lastEnergyPickupStep === -1, '新一关重置连击音');
  // 只冻结模拟，不暂停渲染：清场避免敌人/陷阱挡住展示，也避免空场触发过关奖励面板。
  game.update = function () {};
  game.enemies = [];
  game.bullets = [];
  game.trapProjectiles = [];
  game.traps.forEach((trap) => { trap.alive = false; trap.broken = false; });
  game.updateCamera = function () {};
  TankGame.View.setPitch(48, false);
  const focusCan = game.energyCans.slice().sort((a, b) => {
    const da = Math.abs(a.x - 3600) + Math.abs(a.y - 2400);
    const db = Math.abs(b.x - 3600) + Math.abs(b.y - 2400);
    return da - db;
  })[0];
  const canX = focusCan.x + focusCan.width / 2;
  const canY = focusCan.y + focusCan.height / 2;
  const viewK = TankGame.View.k;
  game.camera.x = Math.max(0, Math.min(TankGame.Config.worldWidth - 1440, canX - 720));
  game.camera.y = Math.max(0, Math.min(TankGame.Config.worldHeight - 900 / viewK, canY - 450 / viewK));
  const screenX = canX - game.camera.x;
  const screenY = (canY - game.camera.y) * viewK;
  assert(screenX > 80 && screenX < 1360 && screenY > 120 && screenY < 820, '待截图能量罐位于视口内');
  await sleep(420);
  assert(game.energyCans.length === 2 && visible('crystalHud'), '截图定格时能量罐与 HUD 仍在');
  assert(game.state === 'PLAYING' && !visible('rewardPanel'), '截图定格在战斗画面，没有过关奖励面板遮挡');
  assert(TankGame.View.isPitched(), '截图处于 2.5D 斜俯视');

  return {
    passed: true,
    hudIcon: true,
    energyCanPickupSynth: synthResults,
    streakStep: audio.lastEnergyPickupStep,
    genericPickupCalls: genericSounds.filter((name) => name === 'pickup').length,
    pickupFx: true,
    view: '2.5D',
    focusedCan: { x: Math.round(screenX), y: Math.round(screenY) }
  };
})()
