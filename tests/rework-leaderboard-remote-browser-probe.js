// 《无尽重装》M4 浏览器探针：真实页面 + 本地 Worker/D1 模拟服务，跑通全服榜、昵称、跨日结算与领取。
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

  const endpoint = new URLSearchParams(location.search).get('leaderboardEndpoint');
  assert(endpoint === 'http://127.0.0.1:8787', '探针必须通过 ?leaderboardEndpoint 指向本地 Worker 服务');
  ['xpz-tank-rework', 'xpz-tank-rework-economy', 'xpz-tank-leaderboard-mock', 'xpz-tank-leaderboard-remote',
    'xpz-tank-leaderboard-endpoint', 'xpz-tank-parts', 'xpz-tank-shop', 'xpz-tank-records'].forEach((key) => localStorage.removeItem(key));
  if (window.__steel2d && !window.__steel2d.loaded) { await window.__steel2d.load(); }
  assert(window.__steel2d.files.indexOf('js/rework-leaderboard.js') !== -1, 'boot FILES 缺 rework-leaderboard.js');
  assert(TankGame.ReworkLeaderboard && typeof TankGame.ReworkLeaderboard.createRemoteClient === 'function', 'M4 远程适配纯函数未加载');

  const originalUpdate = TankGame.Game.prototype.update;
  TankGame.Game.prototype.update = function () {
    window.__leaderboardProbeGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__leaderboardProbeGame, 5000, '捕获主循环 Game 实例');
  const game = window.__leaderboardProbeGame;
  assert(game.isLeaderboardRemote() === true, '配置端点后自动切到远程全服榜');
  assert(game.getLeaderboardConnection().endpoint === endpoint, '端点解析正确');

  document.getElementById('leaderboardEntryButton').click();
  await waitFor(() => visible('shopPanel') && text('shopTitle') === '排行榜', 5000, '从主菜单打开排行榜界面');
  await game.refreshLeaderboard();
  await waitFor(() => /全服排行榜/.test(text('economySummary') || '') && visible('leaderboardBoard'), 4000, '排行榜界面显示全服排行榜 UI');
  const nicknameInput = document.getElementById('leaderboardNicknameInput');
  assert(nicknameInput && nicknameInput.value === '本机指挥官', '全服榜提供可编辑车长昵称');
  assert(document.querySelector('#leaderboardBoard .leaderboard-empty'), '空榜显示等待/暂无成绩文案');

  // 昵称：输入框 → 保存按钮 → 服务端 profile → UI 状态。
  nicknameInput.value = '铁骑侦察';
  document.querySelector('[data-economy-action="save-nickname"]').click();
  await waitFor(() => game.economyData.profile.nickname === '铁骑侦察' && /昵称已保存/.test(text('shopStatus') || ''), 5000, '保存昵称');
  await sleep(150);

  // 本机提交 4321 分；另一个玩家直接 POST Worker，拿 9999 分排第一。
  const submitted = await game.submitLeaderboardScore('endless', 4321);
  assert(submitted.ok && submitted.rank === 1, '远程提交本机成绩成功并暂列第 1');
  const rivalResponse = await fetch(endpoint + '/api/leaderboard/submit', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: 'probe-rival', nickname: '北境对手', score: 9999, mode: 'endless' })
  });
  const rival = await rivalResponse.json();
  assert(rival.ok && rival.rank === 1, '第二个玩家提交后登顶');
  await sleep(100);
  const refreshed = await game.refreshLeaderboard();
  assert(refreshed.ok, '全服榜刷新成功');
  const top = game.getLeaderboardTop(5);
  assert(top.length === 2 && top[0].name === '北境对手' && top[0].score === 9999, '全服榜显示对手第 1');
  assert(top[1].id === game.economyData.profile.playerId && top[1].name === '铁骑侦察' && top[1].score === 4321, '全服榜显示本机第 2 与改后的昵称');
  await waitFor(() => /全服第 2 名/.test(text('leaderboardRankSummary') || '') &&
    /北境对手/.test(text('leaderboardBoard') || '') && /铁骑侦察/.test(text('leaderboardBoard') || ''), 4000,
    '轮询修订触发榜单 UI 更新');
  assert(/已同步/.test(text('leaderboardRankSummary') || ''), '摘要显示同步时间');
  assert(document.querySelector('#leaderboardBoard .leaderboard-row.is-me'), '榜单高亮本机行');

  // 本地 Worker 的内存时钟推进一天：me 请求触发懒结算，第 2 名应得 90 零件 + 5 张购买卡。
  const advanceResponse = await fetch(endpoint + '/__dev/advance', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ms: 86400000 })
  });
  assert((await advanceResponse.json()).ok, '本地 Worker 时钟推进成功');
  await sleep(100);
  const rolled = await game.refreshLeaderboard();
  assert(rolled.ok, '跨日后刷新成功');
  const me = game.getLeaderboardMe();
  assert(me.rank === null && me.pendingRewards.length === 1, '新的一天暂无排名，但拿到上一天待领奖励');
  assert(me.pendingRewards[0].rank === 2 && me.pendingRewards[0].parts === 90 &&
    me.pendingRewards[0].effect === 'purchaseCards5', '第 2 名每日奖励为 90 零件 + 5 张购买卡');
  const pendingDay = me.pendingRewards[0].day;
  await waitFor(() => /待领每日奖励 90 零件/.test(text('leaderboardRankSummary') || '') &&
    document.querySelector('[data-economy-action="claim-leaderboard"]:not(:disabled)'), 4000, 'UI 显示 90 零件待领并可点');

  const partsBefore = game.parts;
  document.querySelector('[data-economy-action="claim-leaderboard"]').click();
  await waitFor(() => game.parts === partsBefore + 90 && /已领取 90 零件/.test(text('shopStatus') || ''), 5000, '点击领取 90 零件');
  assert(/5 张临时商品购买卡/.test(text('shopStatus') || ''), '领取提示展示次日效果');
  assert(game.leaderboardRemote.claimedDays[pendingDay] && game.leaderboardRemote.claimedDays[pendingDay].parts === 90, '已领取日志写入远程缓存');
  assert(game.leaderboardRemote.perks.purchaseCards && game.leaderboardRemote.perks.purchaseCards.remaining === 5, '远程缓存记录 5 张购买卡效果字段');
  assert(game.leaderboardMock.perks.purchaseCards && game.leaderboardMock.perks.purchaseCards.remaining === 5, '次日效果字段与 mock 层镜像');
  await waitFor(() => {
    const button = document.querySelector('[data-economy-action="claim-leaderboard"]');
    return button && button.disabled && !/待领每日奖励 90 零件/.test(text('leaderboardRankSummary') || '');
  }, 4000, '领取后按钮禁用、待领摘要清空');

  return {
    passed: true,
    remote: true,
    endpoint,
    submittedScore: 4321,
    rankBeforeRollover: 2,
    nickname: '铁骑侦察',
    dailyPartsClaimed: 90,
    effect: 'purchaseCards5',
    finalParts: game.parts
  };
})()
