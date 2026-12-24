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

  const entryLabels = ['shopButton', 'refitEntryButton', 'leaderboardEntryButton'].map((id) => {
    const button = document.getElementById(id);
    assert(button, '主菜单缺少独立入口按钮 ' + id);
    return button.textContent.trim();
  });
  assert(entryLabels.join('/') === '商店/进化树/排行榜', '主菜单应分别提供 商店 / 进化树 / 排行榜 三个入口，实际：' + entryLabels.join('/'));
  assert(!document.getElementById('shopTabs'), '不应再有把三者混在一起的顶层页签栏');

  document.getElementById('shopButton').click();
  await waitFor(() => visible('shopPanel') && text('shopTitle') === '商店' && text('shopStatus') === '选择一项商品', 5000, '打开商店界面');
  const subTabLabels = Array.from(document.querySelectorAll('#shopSubTabs .shop-subtab')).map((tab) => tab.textContent.trim());
  assert(subTabLabels.join('/') === '增益/道具/皮肤', '商店页只剩 增益/道具/皮肤 三栏（强化已迁入进化树），实际：' + subTabLabels.join('/'));
  assert(visible('economySummary') && /挂机/.test(text('economySummary')) && /今日战斗/.test(text('economySummary')) && !/排行榜/.test(text('economySummary')), '商店页只显示零件补给摘要，不混入排行榜');
  assert(document.querySelectorAll('#shopItems .evo-node').length === 0 && document.querySelectorAll('#shopItems .shop-item').length === 5, '商店页默认显示 5 项增益，不混入进化树节点');

  // 排行榜是独立界面：关闭商店后从主菜单的「排行榜」入口直接打开，不混入商品或改装项。
  document.getElementById('shopCloseButton').click();
  await waitFor(() => !visible('shopPanel'), 1500, '关闭商店界面');
  document.getElementById('leaderboardEntryButton').click();
  await waitFor(() => visible('shopPanel') && text('shopTitle') === '排行榜' && /本机排行榜/.test(text('economySummary')), 3000, '从主菜单直接打开排行榜界面');
  assert(document.querySelectorAll('#shopItems .shop-item').length === 0, '排行榜界面不显示商品');
  assert(!visible('shopSubTabs'), '排行榜界面不显示商店子栏目');
  assert(text('shopEyebrow') === '每日无尽竞速', '排行榜界面使用独立标题区');

  // 进化树也是独立界面：从主菜单的「进化树」入口直接打开，显示 15 个属性节点 + 6 条环境专精 + 后勤线。
  document.getElementById('shopCloseButton').click();
  await sleep(80);
  document.getElementById('refitEntryButton').click();
  await waitFor(() => visible('shopPanel') && text('shopTitle') === '进化树' && document.querySelectorAll('#shopItems .evo-node').length === 15, 3000, '从主菜单直接打开进化树界面');
  assert(!visible('economySummary') && !visible('shopSubTabs'), '进化树界面不混入经济摘要与商店子栏目');
  assert(document.querySelectorAll('#shopItems .evo-node').length === 15, '属性进化树应有 3 条路线 × 5 阶 = 15 个节点');
  assert(document.querySelectorAll('#shopItems .evo-node.is-available').length === 3, '初始只开放阶段 I 的 3 个节点');
  assert(document.querySelectorAll('#shopItems .evo-skill-card').length === 6, '环境专精应有 6 个场地技能');
  const mechanicalCard = document.querySelector('#shopItems [data-refit-id="fieldSkill:mechanicalAscension"]');
  assert(mechanicalCard && /1200/.test(mechanicalCard.textContent), '机械飞升初始未解锁，解锁价 1200');

  // 购买/升级：永久解锁场地技能并刷新 UI、存档。
  game.parts = 10000;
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
  document.getElementById('shopCloseButton').click();
  await sleep(80);
  document.getElementById('shopButton').click();
  await waitFor(() => visible('shopPanel') && text('shopTitle') === '商店' && /可领 12 零件/.test(text('economySummary')), 2500, '挂机4小时显示可领12');
  const idleClaimButton = document.querySelector('[data-economy-action="claim-idle"]');
  assert(idleClaimButton && !idleClaimButton.disabled, '挂机领取按钮应可点击');
  idleClaimButton.click();
  await waitFor(() => game.parts === 7912 && /已领取 12 零件/.test(text('shopStatus')), 2500,
    '领取挂机12零件 [parts=' + game.parts + ' status=' + text('shopStatus') + ' idle=' + JSON.stringify(game.getIdleStatus()) + ']');

  // 今日战斗时长：10min→2 零件；累计战斗只读同一存档，跨日清零由 Node 单测覆盖。
  game.tickEconomy(600, true);
  await waitFor(() => game.getDailyBattleStatus().claimableParts === 2, 2000, '累计10min战斗时长');
  document.getElementById('shopCloseButton').click();
  await sleep(80);
  document.getElementById('shopButton').click();
  await waitFor(() => visible('shopPanel') && text('shopTitle') === '商店' && /今日战斗/.test(text('economySummary')) && /可领 2 零件/.test(text('economySummary')), 2500, '今日战斗显示可领2');
  document.querySelector('[data-economy-action="claim-daily"]').click();
  await waitFor(() => game.parts === 7914 && /已领取 2 零件/.test(text('shopStatus')), 2500, '领取今日战斗2零件');

  // 角色 + 皮肤下拉：标准型 5 款 → 原型车 4 款。
  document.querySelector('#shopSubTabs [data-shop-subcategory="skins"]').click();
  await waitFor(() => document.getElementById('skinCharacterSelect'), 2500, '皮肤子栏目显示角色下拉');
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
  document.getElementById('shopCloseButton').click();
  await sleep(80);
  document.getElementById('leaderboardEntryButton').click();
  await waitFor(() => visible('shopPanel') && text('shopTitle') === '排行榜' && /待领每日奖励 100 零件/.test(text('economySummary')), 2500, '排行榜界面显示待领100');
  document.querySelector('[data-economy-action="claim-leaderboard"]').click();
  await waitFor(() => game.parts === 8014 && /已领取 100 零件/.test(text('shopStatus')), 2500, '领取榜单奖励100零件');
  assert(game.leaderboardMock.perks.shopFullUnlockDate === today, 'mock 记录次日全解锁效果字段');
  game.setMode('endless'); // 道具 / 增益按模式可购；无尽下测试全解锁与购买卡

  // 2026-12-22 定稿：奖励消费在真实界面里接上（全解锁每件免费一次 / 购买卡 / 狂暴状态条）。
  document.getElementById('shopCloseButton').click();
  await sleep(80);
  document.getElementById('shopButton').click();
  await waitFor(() => visible('shopPanel') && text('shopTitle') === '商店' && /今日全解锁/.test(text('economySummary')), 3000, '商店显示今日全解锁状态条');
  document.querySelector('#shopSubTabs [data-shop-subcategory="items"]').click();
  await waitFor(() => document.querySelector('#shopItems [data-shop-id="airSupport"]') && /今日免费/.test(document.querySelector('#shopItems [data-shop-id="airSupport"]').textContent), 2500, '全解锁当天按钮显示今日免费');
  const partsBeforeFree = game.parts;
  document.querySelector('#shopItems [data-shop-id="airSupport"]').click();
  await waitFor(() => game.parts === partsBeforeFree && game.getShopLevel('items', 'airSupport') === 1, 2500, '全解锁免费购买一次');
  assert(/今日全解锁免费/.test(text('shopStatus')), '提示今日全解锁免费');
  assert(!/今日免费/.test(document.querySelector('#shopItems [data-shop-id="airSupport"]').textContent) && /600/.test(document.querySelector('#shopItems [data-shop-id="airSupport"]').textContent), '同一商品免费一次后恢复原价');

  game.leaderboardMock.perks = { purchaseCards: { date: today, remaining: 1 } };
  document.getElementById('shopCloseButton').click();
  await sleep(80);
  document.getElementById('shopButton').click();
  await waitFor(() => /临时商品购买卡 ×1/.test(text('economySummary')), 2500, '显示购买卡状态条');
  await waitFor(() => document.querySelector('#shopItems .shop-card-button'), 2500, '显示用卡免费按钮');
  const partsBeforeCard = game.parts;
  document.querySelector('#shopItems .shop-card-button').click();
  await waitFor(() => game.getDailyPerkStatus().purchaseCards === 0 && game.parts === partsBeforeCard, 2500, '用卡免费购买');
  assert(/已用购买卡免费获得/.test(text('shopStatus')), '用卡提示');

  game.leaderboardMock.perks = { frenzyNextBattleDate: today };
  document.getElementById('shopCloseButton').click();
  await sleep(80);
  document.getElementById('shopButton').click();
  await waitFor(() => /下场狂暴/.test(text('economySummary')), 2500, '显示下场狂暴状态条');
  document.getElementById('shopCloseButton').click();
  await sleep(80);
  game.start();
  assert(game.runShop.frenzy === 1, '次日狂暴在首场对局开局消费');
  assert(game.leaderboardMock.perks.frenzyNextBattleDate === '', '次日狂暴字段已清空');

  return {
    passed: true,
    entryButtons: entryLabels,
    subTabs: subTabLabels,
    evolutionNodes: 15,
    evolutionSkillCards: 6,
    fieldSkillUnlockedAndUpgraded: true,
    idlePartsClaimed: 12,
    dailyBattlePartsClaimed: 2,
    characterSkins: { standard: 5, prototype: 4 },
    leaderboardDailyPartsClaimed: 100,
    finalParts: game.parts
  };
})()
