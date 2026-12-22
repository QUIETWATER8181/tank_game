// 《无尽重装》M3 浏览器探针：坦克改装购买/升级、挂机与时长领取、角色皮肤下拉、排行榜 mock 每日奖励。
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

  ['xpz-tank-rework', 'xpz-tank-rework-economy', 'xpz-tank-leaderboard-mock', 'xpz-tank-parts', 'xpz-tank-shop', 'xpz-tank-records'].forEach((key) => localStorage.removeItem(key));
  if (window.__steel2d && !window.__steel2d.loaded) { await window.__steel2d.load(); }
  assert(window.__steel2d.files.indexOf('js/rework-economy.js') !== -1, 'boot FILES 缺 rework-economy.js');
  assert(TankGame.ReworkEconomy && TankGame.ReworkConfig.economy, 'M3 经济纯函数/数据表未加载');
  const originalUpdate = TankGame.Game.prototype.update;
  TankGame.Game.prototype.update = function () {
    window.__economyProbeGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__economyProbeGame, 5000, '捕获主循环 Game 实例');
  const game = window.__economyProbeGame;

  document.getElementById('shopButton').click();
  await waitFor(() => visible('shopPanel') && text('shopStatus') === '选择一项商品', 5000, '打开商店/改装界面');
  const tabLabels = Array.from(document.querySelectorAll('#shopTabs .shop-tab')).map((tab) => tab.textContent.trim());
  assert(tabLabels[0] === '改装' && tabLabels[tabLabels.length - 1] === '皮肤', '商店栏目为改装+旧四栏');
  assert(visible('economySummary') && /挂机/.test(text('economySummary')) && /今日战斗/.test(text('economySummary')) && /本机排行榜/.test(text('economySummary')), '改装页显示经济摘要');
  const refitCards = document.querySelectorAll('#shopItems .refit-item');
  assert(refitCards.length === 7, '坦克改装初始应有 6 个场地技能 + 后勤扩容共 7 项');
  assert(/未解锁/.test(refitCards[0].textContent) && /1200/.test(refitCards[0].textContent), '机械飞升初始未解锁，解锁价 1200 暂定');

  // 购买/升级：永久解锁场地技能并刷新 UI、存档。
  game.parts = 10000;
  document.querySelector('#shopTabs [data-shop-category="refit"]').click();
  await sleep(100);
  document.querySelector('#shopItems [data-refit-id="fieldSkill:mechanicalAscension"]').click();
  await waitFor(() => game.getFieldSkillLevel('mechanicalAscension') === 1 && game.parts === 8800, 2500, '解锁机械飞升');
  assert(/永久解锁/.test(text('shopStatus')) && /Lv\.1/.test(text('shopStatus')), '解锁成功状态提示');
  assert(JSON.parse(localStorage.getItem('xpz-tank-rework')).unlockedFieldSkills.mechanicalAscension === true, '永久解锁写入 xpz-tank-rework');
  document.querySelector('#shopItems [data-refit-id="fieldSkill:mechanicalAscension"]').click();
  await waitFor(() => game.getFieldSkillLevel('mechanicalAscension') === 2 && game.parts === 7900, 2500, '升级机械飞升至 Lv.2');
  assert(/Lv\.2/.test(text('shopStatus')), '升级成功状态提示');
  assert(game.reworkData.fieldSkillLevels.mechanicalAscension === 2, '技能等级写入 xpz-tank-rework');

  // 挂机领取：4 小时可领 12 零件（8h/24 的暂定比例）。
  game.economyData.lastSeenAt = Date.now() - 4 * 3600000;
  game.economyData.idleProgressMs = 0;
  document.querySelector('#shopTabs [data-shop-category="refit"]').click();
  await waitFor(() => /可领 12 零件/.test(text('economySummary')), 2500, '挂机4小时显示可领12');
  const idleClaimButton = document.querySelector('[data-economy-action="claim-idle"]');
  assert(idleClaimButton && !idleClaimButton.disabled, '挂机领取按钮应可点击');
  idleClaimButton.click();
  await waitFor(() => game.parts === 7912 && /已领取 12 零件/.test(text('shopStatus')), 2500,
    '领取挂机12零件 [parts=' + game.parts + ' status=' + text('shopStatus') + ' idle=' + JSON.stringify(game.getIdleStatus()) + ']');

  // 今日战斗时长：10min→2 零件；累计战斗只读同一存档，跨日清零由 Node 单测覆盖。
  game.tickEconomy(600, true);
  await waitFor(() => game.getDailyBattleStatus().claimableParts === 2, 2000, '累计10min战斗时长');
  document.querySelector('#shopTabs [data-shop-category="refit"]').click();
  await waitFor(() => /今日战斗/.test(text('economySummary')) && /可领 2 零件/.test(text('economySummary')), 2000, '今日战斗显示可领2');
  document.querySelector('[data-economy-action="claim-daily"]').click();
  await waitFor(() => game.parts === 7914 && /已领取 2 零件/.test(text('shopStatus')), 2500, '领取今日战斗2零件');

  // 角色 + 皮肤下拉：标准型 5 款 → 原型车 4 款。
  document.querySelector('#shopTabs [data-shop-category="skins"]').click();
  await waitFor(() => document.getElementById('skinCharacterSelect') && !visible('economySummary'), 2500, '皮肤页显示角色下拉');
  const characterSelect = document.getElementById('skinCharacterSelect');
  assert(Array.from(characterSelect.options).map((option) => option.value).join(',') === 'standard,prototype', '角色下拉有标准型/原型车');
  assert(document.querySelectorAll('#shopItems .shop-item').length === 5, '标准型显示 5 款皮肤');
  characterSelect.value = 'prototype';
  characterSelect.dispatchEvent(new Event('change', { bubbles: true }));
  await waitFor(() => game.shopData.equippedCharacter === 'prototype' && document.querySelectorAll('#shopItems .shop-item').length === 4, 2500, '切换原型车显示4款皮肤');
  assert(game.shopData.equippedSkin === 'default' && /原型车/.test(text('shopStatus')), '切角色使用该角色自己的已装备皮肤');

  // 排行榜 mock：把昨天设为本地第1名，跨日滚动生成待领 +100 零件奖励，再由 UI 领取。
  const ReworkEconomy = TankGame.ReworkEconomy;
  const yesterday = ReworkEconomy.beijingDateKey(Date.now() - 86400000);
  const today = ReworkEconomy.beijingDateKey(Date.now());
  game.leaderboardMock.dayKey = yesterday;
  game.leaderboardMock.entries = [
    { id: game.economyData.profile.playerId, name: game.economyData.profile.nickname, score: 99999, updatedAt: Date.now() - 1000 },
    { id: 'bot-low', name: '机器人', score: 100, updatedAt: Date.now() - 2000 }
  ];
  game.leaderboardMock.pending = {};
  game.saveLeaderboardMockData();
  const rolled = game.getLeaderboardMe();
  assert(rolled.dayKey === today && rolled.pendingRewards.length === 1 && rolled.pendingRewards[0].rank === 1 && rolled.pendingRewards[0].parts === 100, '跨日滚动生成第1名待领奖励100');
  document.querySelector('#shopTabs [data-shop-category="refit"]').click();
  await waitFor(() => /待领每日奖励 100 零件/.test(text('economySummary')), 2500, '经济摘要显示榜单待领100');
  document.querySelector('[data-economy-action="claim-leaderboard"]').click();
  await waitFor(() => game.parts === 8014 && /已领取 100 零件/.test(text('shopStatus')), 2500, '领取榜单奖励100零件');
  assert(game.leaderboardMock.perks.shopFullUnlockDate === today, 'mock 记录次日全解锁效果字段');

  return {
    passed: true,
    tabs: tabLabels,
    refitCards: 7,
    fieldSkillUnlockedAndUpgraded: true,
    idlePartsClaimed: 12,
    dailyBattlePartsClaimed: 2,
    characterSkins: { standard: 5, prototype: 4 },
    leaderboardDailyPartsClaimed: 100,
    finalParts: game.parts
  };
})()
