// 《无尽重装》M1 浏览器探针：真实页面里走无尽开局、HUD 显隐、G 键、跨关能量与换环境清零。
// 运行：node tools/pseudo3d/shoot.js --page=index.html --evalFile=tests/endless-rework-browser-probe.js --debugPort=9444 --port=8124 --wait=4000 --out=tools/pseudo3d/shots/rework.png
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
      await sleep(80);
    }
    throw new Error('等待超时：' + what);
  };

  ['xpz-tank-rework', 'xpz-tank-parts', 'xpz-tank-shop', 'xpz-tank-records'].forEach((key) => localStorage.removeItem(key));
  if (window.__steel2d && !window.__steel2d.loaded) { await window.__steel2d.load(); }
  assert(window.TankGame && TankGame.ReworkConfig && TankGame.ReworkRules, '重装规则模块未加载');
  assert(TankGame.ReworkConfig.controls.fieldSkillKey === 'KeyG', 'G 键映射未集中配置');
  assert(window.__steel2d.files.indexOf('js/rework-config.js') !== -1, 'boot FILES 缺 rework-config.js');
  assert(window.__steel2d.files.indexOf('js/rework-rules.js') !== -1, 'boot FILES 缺 rework-rules.js');

  const originalUpdate = TankGame.Game.prototype.update;
  TankGame.Game.prototype.update = function () {
    window.__reworkProbeGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__reworkProbeGame, 5000, '捕获主循环 Game 实例');
  const game = window.__reworkProbeGame;
  const quotaEnemies = () => game.enemies.filter((enemy) => ['baseGuard', 'baseMinion', 'baseTurret', 'baseGarrison', 'suicideCar', 'engineer'].indexOf(enemy.spawnRole) === -1);

  document.getElementById('singlePlayerButton').click();
  await waitFor(() => visible('singleModePanel'), 8000, '单打面板打开');
  const endlessOption = document.querySelector('#singleModeSelector [data-mode="endless"]');
  assert(endlessOption, '找不到无尽模式按钮');
  endlessOption.click();
  await waitFor(() => text('modeValue') === '无尽', 5000, '选中无尽模式');
  document.getElementById('startButton').click();
  await waitFor(() => game.selectedMode === 'endless' && game.endlessLevel === 1 && quotaEnemies().length === 4, 8000, '无尽第 1 关开局');
  // 2027-01-02：环境顺序按本局种子洗牌；探针固定为默认固定顺序（洗牌由单测覆盖），
  // 保持「第 1 层 = futureTech / 第 7 层 = ancientRuins」断言的确定性。
  game.endlessEnvironmentOrder = TankGame.ReworkConfig.endlessEnvironmentOrder.slice();
  game.resetWorld(true);
  assert(game.state !== 'FIELD_ROLL', '新规则不再进入旧 FIELD_ROLL 轮盘');
  assert(quotaEnemies().every((enemy) => enemy.spawnRole === 'normal' && enemy.health === 100 && enemy.bulletDamage === 20), '第 1 层第 1 关应为 4 辆 100/20 普通敌坦');
  assert(game.enemyBase && game.enemyBase.health === 560 && game.enemies.some((enemy) => enemy.spawnRole === 'baseTurret'), '无尽第 1 关含基地 560HP 与 1 座炮台');
  assert(game.worldMap.key && game.worldMap.isEndlessLayout, '无尽专用 2.5D 地图和钥匙已生成');
  assert(game.player.maxHealth === 125 && game.player.bulletDamage === 30, '无尽玩家 125/30 基础值');
  assert(game.activeEnvironmentId === 'futureTech' && game.getActiveFieldSkill() === null, '未解锁时未来科技不自动给技能');
  assert(!visible('fieldSkillHud') && !visible('crystalHud'), '未解锁场地技能时战斗 UI 不显示技能/能量条');
  assert(game.fieldSite === null, '旧 3×3 场地站点不再生成');
  // 2026-12-27：无头 Chrome 下倒计时→PLAYING 偶尔超过 6 秒（机器负载），预算放宽到 15 秒。
  await waitFor(() => game.state === 'PLAYING', 15000, '倒计时结束进入战斗');

  // 永久解锁后，需要一次界面同步（暂停/继续）才刷新显隐；随后能量读数按百分比显示。
  game.unlockFieldSkill('mechanicalAscension');
  document.getElementById('pauseButton').click();
  await waitFor(() => visible('pausePanel'), 3000, '暂停面板打开');
  document.getElementById('resumeButton').click();
  await waitFor(() => game.state === 'PLAYING', 5000, '继续战斗');
  await waitFor(() => visible('fieldSkillHud') && visible('crystalHud'), 3000, '解锁后显示场地技能/能量');
  assert(text('fieldSkillValue') === '机械飞升', 'HUD 显示当前环境技能');
  assert(text('crystalValue') === '0%', 'HUD 初始能量 0%');
  assert(game.player.shieldCharges === 0 && game.fieldEnergy === 0, '解锁只让技能生效，不预支护盾或能量');

  game.fieldEnergy = 60;
  await waitFor(() => text('crystalValue') === '60%', 2000, 'HUD 能量百分比刷新');
  game.player.alive = true;
  game.player.health = game.player.maxHealth;
  game.player.invulnerable = 999;
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyG', key: 'g', bubbles: true, cancelable: true }));
  await waitFor(() => game.fieldEnergy === 0 && game.fieldMechanicalUsed === true, 2500, 'G 键触发机械飞升');
  assert(game.player.shieldCharges === 1 && game.player.levelShield === true, '机械飞升获得 1 层护盾');
  assert(Math.abs(game.player.fireRateMultiplier - 0.8333333333333334) < 0.000001, '机械飞升攻击速度 +20%');
  assert(game.isElectromagneticImmune() === true, '机械飞升后护盾存在期间免疫电磁');
  game.bullets = [];
  game.player.turretAngle = 0;
  game.fire(game.player);
  assert(game.bullets.length === 1, '机械飞升后可正常开火');
  assert(Math.abs(game.bullets[0].damage - 33) < 0.000001, '机械飞升攻击力 30→33');
  assert(Math.abs(game.bullets[0].speed - 836) < 0.000001, '机械飞升弹速 760→836');
  assert(game.bullets[0].fieldObstacleDamageMultiplier === 2, '机械飞升障碍物伤害 ×2');
  await waitFor(() => text('crystalValue') === '0%', 2000, 'G 消耗后 HUD 回到 0%');

  // 同环境跨关保留：新胜利规则为拿钥匙回出生点（不需要清场）；能量 50 不清零，机械飞升本关状态重置。
  game.fieldEnergy = 50;
  game.score = 0;
  game.player.invulnerable = 999;
  const firstKey = game.worldMap.key;
  game.player.x = firstKey.x; game.player.y = firstKey.y;
  await waitFor(() => firstKey.picked, 2500, '拾取第 1 关钥匙');
  assert(game.enemies.some((enemy) => enemy.alive && !enemy.isDrone), '拿钥匙时仍可有敌人存活');
  assert(text('objectiveValue') === '已取得钥匙 · 返回出生点', 'HUD 显示已取得钥匙 · 返回出生点');
  game.player.x = game.worldMap.playerSpawn.x; game.player.y = game.worldMap.playerSpawn.y;
  await waitFor(() => visible('rewardPanel') && game.state === 'REWARD', 4000, '钥匙 + 出生点进入奖励');
  assert(game.partsTotalReward === 1 && game.score === 0, '第 1 关只发 +1 零件，不加旧过关分');
  const firstReward = document.querySelector('#rewardOptions [data-reward-index]');
  assert(firstReward, '奖励三选一没有渲染');
  firstReward.click();
  await waitFor(() => game.endlessLevel === 2 && text('levelValue') === '第 2 关', 5000, '进入无尽第 2 关');
  assert(game.fieldEnergy === 50, '同一环境跨关保留能量');
  assert(game.activeEnvironmentId === 'futureTech' && game.getActiveFieldSkill().id === 'mechanicalAscension', '同环境仍自动生效已解锁技能');
  assert(game.fieldMechanicalUsed === false && game.fieldMechanicalActive === false, '机械飞升本关状态在下一关重置');

  // 环境末关：分数翻倍；选完两次奖励进入第 7 关，换环境能量清零、对应技能未解锁则 HUD 隐藏。
  game.state = 'PLAYING';
  game.endlessLevel = 6;
  game.resetWorld(true);
  game.state = 'PLAYING';
  game.score = 100;
  game.fieldEnergy = 40;
  game.player.invulnerable = 999;
  const sixthBoss = game.findLevelBoss();
  assert(sixthBoss && game.worldMap.isBossMap && game.worldMap.key === null, '第 6 关 BOSS 图没有钥匙');
  sixthBoss.bossShieldCharges = 0; sixthBoss.health = 1;
  game.damageEnemy(sixthBoss, 99999, sixthBoss.x, sixthBoss.y);
  await waitFor(() => game.worldMap.escapeGate.open, 2500, '击败 BOSS 后逃生通道开启');
  assert(game.state === 'PLAYING', 'BOSS 死亡本身不自动过关');
  game.score = 100; // 去掉击杀 BOSS 的 +30 分，单看环境末关翻倍
  game.player.x = game.worldMap.escapeGate.x; game.player.y = game.worldMap.escapeGate.y;
  await waitFor(() => game.state === 'REWARD' && visible('rewardPanel') && game.rewardLevel === 6, 4000, '进入逃生通道进入奖励');
  assert(game.score === 200, '每闯过一个环境，分数翻倍');
  const rewardSix = document.querySelector('#rewardOptions [data-reward-index]');
  rewardSix.click();
  await waitFor(() => game.rewardStage === 'permanent' && /永久/.test(text('rewardEyebrow')), 3000, '偶数关进入永久强化选择');
  document.querySelector('#rewardOptions [data-reward-index]').click();
  await waitFor(() => game.endlessLevel === 7 && text('levelValue') === '第 7 关', 6000, '进入第 7 关（第二环境）');
  assert(game.activeEnvironmentId === 'ancientRuins', '第 7 关换到古老遗迹环境');
  assert(game.fieldEnergy === 0, '换环境能量清零');
  assert(game.getActiveFieldSkill() === null, '古老遗迹未解锁不死图腾时不自动生效');
  await waitFor(() => !visible('fieldSkillHud') && !visible('crystalHud'), 3000, '换到未解锁环境后隐藏技能/能量 UI');
  await waitFor(() => quotaEnemies().length === 5, 3000, '第 2 层第 1 关 5 个普通敌坦配额');
  await waitFor(() => text('enemyValue') === String(game.enemies.filter((enemy) => enemy.alive && !enemy.isDrone).length), 3000, 'HUD 刷新当前全部敌军（含基地守卫 / 炮台）');
  assert(quotaEnemies().every((enemy) => enemy.health === 115 && enemy.bulletDamage === 25), '第 2 层第 1 关 5 辆 115/25 普通敌坦');

  return {
    passed: true,
    environment: game.activeEnvironmentId,
    level: game.endlessLevel,
    energy: game.fieldEnergy,
    enemies: quotaEnemies().length,
    totalEnemiesIncludingBase: game.enemies.length,
    hudHiddenWithoutUnlockOrEnvironmentSkill: true,
    gKeyMechanicalAscension: true,
    energyRetainedWithinEnvironment: true,
    energyResetOnEnvironmentChange: true,
    scoreDoubledAfterEnvironment: game.score,
  };
})()
