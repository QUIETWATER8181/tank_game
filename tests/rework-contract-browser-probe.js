// 《无尽重装》M1 爆破契约浏览器探针：模式入口 → 环境末关奖励 → 撤离按钮 → 胜利结算。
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
  const originalUpdate = TankGame.Game.prototype.update;
  TankGame.Game.prototype.update = function () {
    window.__contractProbeGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__contractProbeGame, 5000, '捕获主循环 Game 实例');
  const game = window.__contractProbeGame;

  document.getElementById('singlePlayerButton').click();
  await waitFor(() => visible('singleModePanel'), 8000, '单打面板打开');
  const blastOption = document.querySelector('#singleModeSelector [data-mode="blast"]');
  assert(blastOption && /爆破契约/.test(blastOption.textContent), '找不到爆破契约模式入口');
  blastOption.click();
  await waitFor(() => game.selectedMode === 'blast' && text('modeValue') === '爆破', 5000, '选中爆破契约');
  document.getElementById('startButton').click();
  await waitFor(() => game.selectedMode === 'blast' && game.enemies.length === 4, 8000, '爆破契约开局');
  assert(game.player.maxHealth === 125 && game.player.bulletDamage === 30, '爆破契约沿用无尽玩家基础值');
  assert(game.enemies.every((enemy) => enemy.health === 100 && enemy.bulletDamage === 20), '爆破契约开局沿用环境普通敌配置');
  assert(!visible('blastExtractButton'), '非奖励界面不显示撤离按钮');

  game.score = 12345;
  game.endlessLevel = 6;
  game.endlessStagesCleared = 5;
  game.enemies = [];
  game.state = 'PLAYING';
  await waitFor(() => game.state === 'REWARD' && visible('rewardPanel') && game.rewardLevel === 6, 5000, '环境末关进入奖励');
  assert(game.score === 24690, '环境末关通过时分数翻倍');
  assert(game.parts === 0, '未撤离前不发放爆破契约零件');
  await waitFor(() => visible('blastExtractButton'), 3000, '环境末关显示撤离按钮');
  assert(/立即撤离/.test(text('blastExtractButton')) && /246/.test(text('blastExtractButton')), '撤离按钮显示预计零件 246');
  assert(/爆破契约/.test(text('rewardEyebrow')) && /中途死亡全部失去/.test(text('rewardSummary')), '奖励面板说明爆破契约暂存与死亡风险');
  document.getElementById('blastExtractButton').click();
  await waitFor(() => game.state === 'VICTORY' && visible('victoryPanel'), 5000, '点击撤离进入胜利结算');
  assert(game.parts === 246 && game.partsTotalReward === 246, '撤离后到账 246 零件');
  assert(game.blastExtracted === true && !visible('blastExtractButton'), '撤离后按钮收起且不能重复领取');
  return {
    passed: true,
    mode: 'blast',
    scoreAfterEnvironmentDouble: game.score,
    partsAwarded: game.partsTotalReward,
    victory: true,
  };
})()
