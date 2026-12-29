// 《无尽重装》M2 浏览器探针：真实帧循环里跑六环境机关、能量罐实体、机械飞升联动与渲染。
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

  ['xpz-tank-rework', 'xpz-tank-parts', 'xpz-tank-shop', 'xpz-tank-records'].forEach((key) => localStorage.removeItem(key));
  if (window.__steel2d && !window.__steel2d.loaded) { await window.__steel2d.load(); }
  assert(window.__steel2d.files.indexOf('js/rework-traps.js') !== -1, 'boot FILES 缺 rework-traps.js');
  assert(TankGame.ReworkConfig.traps && TankGame.ReworkConfig.energyCans, 'M2 机关数据表未加载');
  const originalUpdate = TankGame.Game.prototype.update;
  TankGame.Game.prototype.update = function () {
    window.__trapsProbeGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__trapsProbeGame, 5000, '捕获主循环 Game 实例');
  const game = window.__trapsProbeGame;

  document.getElementById('singlePlayerButton').click();
  await waitFor(() => visible('singleModePanel'), 8000, '单打面板打开');
  document.querySelector('#singleModeSelector [data-mode="endless"]').click();
  await waitFor(() => text('modeValue') === '无尽', 5000, '选中无尽模式');
  document.getElementById('startButton').click();
  await waitFor(() => game.selectedMode === 'endless' && game.endlessLevel === 1 && game.traps.length === 15, 8000, '未来科技机关生成（含方案A额外随机机关与城堡第二层电容箱）');
  assert(game.energyCans.length === 2, '未解锁场地技能时仍生成 2 个能量罐实体');
  assert(game.worldMap.obstacles.filter((obstacle) => obstacle.kind === 'C').length === 2, '能量罐是实体障碍物');
  assert(game.getActiveFieldSkill() === null && !visible('fieldSkillHud') && !visible('crystalHud'), '未解锁时仍隐藏能量 UI');
  assert(game.traps.filter((trap) => trap.type === 'droneStation').length === 1, '未来科技包含无人机站点');
  // 2026-12-27：无头 Chrome 下倒计时→PLAYING 偶尔超时，预算放宽到 15 秒。
  await waitFor(() => game.state === 'PLAYING', 15000, '倒计时结束进入真实战斗帧循环');
  game.player.invulnerable = 999;

  // 能量罐：击破 +20% / +1 分；稍后刷新回上限；HUD 此时仍隐藏。
  const firstCan = game.energyCans[0];
  game.onEnergyCanHit(firstCan, { team: 'player', damage: 999 });
  await waitFor(() => game.energyCans.length === 1 && game.score === 1 && game.fieldEnergy === 20, 2500, '击破能量罐奖励');
  await waitFor(() => text('scoreValue') === '0001', 2000, 'HUD 得分更新为 1');
  game._energyCanTimer = 0.1;
  await waitFor(() => game.energyCans.length === 2, 3500, '能量罐刷新回上限');
  assert(game.fieldEnergy === 20, '未解锁场地技能时能量数值仍可积累，只是不显示 UI');

  game.player.invulnerable = 999;
  game.player.health = game.player.maxHealth;
  game.unlockFieldSkill('mechanicalAscension');
  game.fieldEnergy = 60;
  assert(game.activateFieldSkill() === true, '机械飞升通过运行时入口触发');
  assert(game.fieldMechanicalActive === true && game.player.shieldCharges === 1, '机械飞升激活并获得护盾');

  // 机械飞升的“对障碍物伤害×2”同样作用于可破坏机关。
  game.traps.forEach((trap) => { trap.disabledTimer = 999; });
  const capacitor = game.traps.find((trap) => trap.type === 'highVoltageCapacitor');
  capacitor.disabledTimer = 0;
  const capacitorPart = capacitor.parts[0];
  const originalCapHp = capacitorPart.hp;
  const shot = TankGame.Entities.createBullet(capacitorPart.x - 12, capacitorPart.y, 0, 'player');
  shot.previousX = shot.x; shot.previousY = shot.y;
  game.bullets.push(shot);
  await waitFor(() => capacitorPart.hp < originalCapHp, 2500, '玩家子弹命中高压电容箱');
  assert(originalCapHp - capacitorPart.hp === 50, '机械飞升下 25 伤害子弹对机关造成 50（×2）');

  // 机械飞升后的护盾存在时免疫电磁场；护盾耗尽后恢复受伤。
  const field = game.traps.find((trap) => trap.type === 'electromagneticField');
  field.disabledTimer = 0;
  field.cycleTimer = TankGame.ReworkConfig.traps.electromagneticField.warning - 0.01;
  field.tickTimer = 0;
  game.player.x = field.x; game.player.y = field.y;
  game.player.health = game.player.maxHealth;
  game.player.invulnerable = 0;
  await waitFor(() => field.phase === 'active', 2500, '电磁场进入激活');
  await sleep(350);
  assert(game.player.health === game.player.maxHealth, '护盾存在时免疫电磁伤害');
  game.consumeTemporaryShield(game.player, game.player.x, game.player.y);
  field.cycleTimer = TankGame.ReworkConfig.traps.electromagneticField.warning - 0.01;
  field.tickTimer = 0;
  await waitFor(() => game.player.health < game.player.maxHealth, 2500, '护盾耗尽后电磁场造成伤害');

  // 六个环境逐个重置并真实跑帧，覆盖所有机关的更新与 Canvas 绘制路径。
  const expectedCounts = {
    futureTech: 15, ancientRuins: 18, darkTunnel: 12, forbiddenLab: 14, cloudOcean: 11, frostOutpost: 13
  };
  const rendered = {};
  for (const environmentId of Object.keys(expectedCounts)) {
    game.environmentOverride = environmentId;
    game.resetWorld(true);
    game.state = 'PLAYING';
    game.player.invulnerable = 999;
    await waitFor(() => game.traps.length === expectedCounts[environmentId] && game.energyCans.length === 2, 4000, environmentId + ' 机关/能量罐生成');
    await sleep(260);
    rendered[environmentId] = { traps: game.traps.length, energyCans: game.energyCans.length };
    assert(game.traps.every((trap) => TankGame.ReworkConfig.traps[trap.type]), environmentId + ' 机关类型已配置');
    assert(game.traps.filter((trap) => trap.baseDefense === true).length === 2, environmentId + ' 基地外围固定防御机关 2 个');
  }
  assert(rendered.ancientRuins.traps === 18 && rendered.frostOutpost.traps === 13, '六环境循环均完成');

  // 最后停在未来科技的电磁场旁，让截图能直接看到机关与能量罐的 Canvas 绘制。
  game.environmentOverride = 'futureTech';
  game.resetWorld(true);
  game.state = 'PLAYING';
  game.player.invulnerable = 999;
  await waitFor(() => game.traps.length === 15 && game.energyCans.length === 2, 4000, '未来科技视觉定格');
  const focusField = game.traps.find((trap) => trap.type === 'electromagneticField');
  game.player.x = focusField.x;
  game.player.y = focusField.y + 110;
  await sleep(320);

  return {
    passed: true,
    energyCanReward: true,
    energyCanRespawn: true,
    mechanicalTrapDamageDouble: true,
    electromagneticShieldImmunity: true,
    rendered
  };
})()
