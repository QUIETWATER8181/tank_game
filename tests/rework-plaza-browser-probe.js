// 《无尽重装》每日战报广场浏览器探针：真实页面 + 本地 Worker/D1 模拟服务。
// 覆盖：战报卡/关卡、乐观点赞与按赞排序、评论发布/作者删除、管理员登录、
// 评论屏蔽/恢复/删除、公告发布/置顶/取消置顶、跨日后查看历史战报。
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
  try { sessionStorage.removeItem('xpz-tank-plaza-admin-token'); } catch (error) { /* ignore */ }
  if (window.__steel2d && !window.__steel2d.loaded) { await window.__steel2d.load(); }
  assert(window.__steel2d.files.indexOf('js/rework-leaderboard.js') !== -1, 'boot FILES 缺 rework-leaderboard.js');
  assert(TankGame.ReworkLeaderboard && typeof TankGame.ReworkLeaderboard.createRemoteClient === 'function', '远程适配纯函数未加载');

  const originalUpdate = TankGame.Game.prototype.update;
  TankGame.Game.prototype.update = function () {
    window.__plazaProbeGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__plazaProbeGame, 5000, '捕获主循环 Game 实例');
  const game = window.__plazaProbeGame;
  const playerId = game.economyData.profile.playerId;
  assert(game.isLeaderboardRemote() === true, '配置端点后自动切到远程');

  async function api(pathname, body) {
    const init = { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json' } };
    if (body !== undefined) { init.body = JSON.stringify(body); }
    const response = await fetch(endpoint + pathname, init);
    return response.json();
  }
  const card = (id) => document.querySelector('.plaza-card[data-plaza-card="' + id + '"]');
  const cards = () => Array.from(document.querySelectorAll('#plazaCards .plaza-card'));
  const cardIds = () => cards().map((item) => item.dataset.plazaCard);

  const nickname = await game.saveLeaderboardNickname('铁骑侦察');
  assert(nickname.ok && nickname.nickname === '铁骑侦察', '保存车长昵称');
  let result = await api('/api/leaderboard/submit', {
    playerId: 'probe-rival', nickname: '北境对手', score: 9999, level: 8, mode: 'endless'
  });
  assert(result.ok && result.rank === 1, '对手 9999 分登顶');
  result = await api('/api/leaderboard/submit', {
    playerId: 'probe-third', nickname: '灰烬车长', score: 7777, level: 6, mode: 'endless'
  });
  assert(result.ok && result.rank === 2, '第三名 7777 分');
  result = await game.submitLeaderboardScore('endless', 4321, undefined, 5);
  assert(result.ok && result.rank === 3, '本机 4321 分排第 3');

  document.getElementById('leaderboardEntryButton').click();
  await waitFor(() => visible('shopPanel') && text('shopTitle') === '排行榜' && visible('leaderboardBoard'), 6000, '从主菜单打开排行榜界面');
  const plazaEntry = document.querySelector('[data-economy-action="open-plaza"]');
  assert(plazaEntry, '排行榜界面提供进入战报广场的入口');
  plazaEntry.click();
  await waitFor(() => visible('shopPanel') && text('shopTitle') === '战报广场' && document.getElementById('plazaRoot') && cards().length === 3, 7000, '加载三张战报卡');
  assert(visible('shopBackButton'), '战报广场界面提供返回排行榜按钮');
  assert(cardIds().join(',') === 'probe-rival,probe-third,' + playerId, '战报卡按名次排序');
  const initialRankOrder = cardIds();
  assert(card('probe-rival').textContent.indexOf('北境对手') !== -1 && card('probe-rival').textContent.indexOf('第 8 关') !== -1, '第一张战报卡显示昵称与最高关卡');
  assert(card('probe-rival').querySelector('.plaza-rank').textContent.trim() === '#1', '第一名显示 #1');
  assert(card(playerId).classList.contains('is-me') && card(playerId).textContent.indexOf('铁骑侦察') !== -1, '本机战报卡高亮');
  const today = game.getPlazaData().dayKey;
  assert(today, '广场返回当天日期');

  // 点赞：本机点赞对手，服务端确认；随后让第三名拿到 2 个赞验证按赞排序。
  card('probe-rival').querySelector('[data-plaza-action="like"]').click();
  await waitFor(() => {
    const button = card('probe-rival').querySelector('[data-plaza-action="like"]');
    return button.classList.contains('is-liked') && /♥\s*1/.test(button.textContent);
  }, 5000, '乐观点赞成功');
  let plaza = await api('/api/leaderboard/plaza?day=' + encodeURIComponent(today) + '&playerId=' + encodeURIComponent(playerId));
  let rivalEntry = plaza.entries.find((entry) => entry.id === 'probe-rival');
  assert(rivalEntry.likedByMe === true && rivalEntry.likeCount === 1, '服务端记录本机点赞');
  await api('/api/leaderboard/plaza/like', { playerId: 'probe-rival', nickname: '北境对手', dayKey: today, targetId: 'probe-third', liked: true });
  await api('/api/leaderboard/plaza/like', { playerId, nickname: '铁骑侦察', dayKey: today, targetId: 'probe-third', liked: true });
  document.querySelector('[data-plaza-sort="likes"]').click();
  await waitFor(() => cardIds()[0] === 'probe-third' && card('probe-third').querySelector('.plaza-rank').textContent.trim() === '#2',
    6000, '按点赞排序把第 2 名移到卡片首位');
  document.querySelector('[data-plaza-sort="new"]').click();
  await waitFor(() => cardIds()[0] === playerId, 6000, '最新成绩排序把本机置顶');
  document.querySelector('[data-plaza-sort="rank"]').click();
  await waitFor(() => cardIds()[0] === 'probe-rival', 6000, '切回按名次排序');

  // 评论：预置对手评论 → 本机发布 → 删除自己的评论 → 管理员屏蔽/恢复/删除。
  result = await api('/api/leaderboard/plaza/comment', {
    playerId: 'probe-rival', nickname: '北境对手', dayKey: today, targetId: 'probe-rival', content: '北境守擂，等你来战'
  });
  assert(result.ok, '对手预置评论成功');
  card('probe-rival').querySelector('[data-plaza-action="toggle-comments"]').click();
  await waitFor(() => card('probe-rival').querySelector('.plaza-comment') && /北境守擂/.test(card('probe-rival').textContent), 6000, '展开评论');
  let commentInput = card('probe-rival').querySelector('input[name="plazaComment"]');
  assert(commentInput && commentInput.maxLength === 120, '评论输入框限制 120 字');
  commentInput.value = '应战，北境见';
  card('probe-rival').querySelector('.plaza-comment-form button[type="submit"]').click();
  await waitFor(() => {
    const current = card('probe-rival');
    return current.querySelectorAll('.plaza-comment').length === 2 && /应战，北境见/.test(current.textContent) &&
      /评论 2/.test(current.querySelector('[data-plaza-action="toggle-comments"]').textContent);
  }, 7000, '发布本机评论');
  const ownComment = Array.from(card('probe-rival').querySelectorAll('.plaza-comment')).find((item) => /应战，北境见/.test(item.textContent));
  assert(ownComment && ownComment.querySelector('[data-plaza-action="delete-comment"]'), '自己的评论显示删除按钮');
  ownComment.querySelector('[data-plaza-action="delete-comment"]').click();
  await waitFor(() => {
    const current = card('probe-rival');
    return current.querySelectorAll('.plaza-comment').length === 1 && !/应战，北境见/.test(current.textContent) &&
      /评论 1/.test(current.querySelector('[data-plaza-action="toggle-comments"]').textContent);
  }, 7000, '作者删除自己的评论');

  const tokenInput = document.getElementById('plazaAdminTokenInput');
  assert(tokenInput, '广场提供管理员口令输入');
  tokenInput.value = 'probe-admin-secret';
  tokenInput.closest('form').querySelector('button[type="submit"]').click();
  await waitFor(() => document.getElementById('plazaAnnouncementInput') && /管理员模式已开启/.test(text('shopStatus') || ''), 6000, '管理员验证');
  let rivalComment = Array.from(card('probe-rival').querySelectorAll('.plaza-comment')).find((item) => /北境守擂/.test(item.textContent));
  assert(rivalComment && rivalComment.querySelector('[data-comment-action="hide"]'), '管理员看到屏蔽按钮');
  rivalComment.querySelector('[data-comment-action="hide"]').click();
  await waitFor(() => {
    const hidden = card('probe-rival').querySelector('.plaza-comment.is-hidden');
    return hidden && /已屏蔽/.test(hidden.textContent) && /北境守擂/.test(hidden.textContent);
  }, 7000, '管理员屏蔽评论后仍可见屏蔽态');
  let publicComments = await api('/api/leaderboard/plaza/comments?day=' + encodeURIComponent(today) + '&playerId=probe-rival');
  assert(publicComments.comments.length === 0, '公开评论接口隐藏被屏蔽评论');
  card('probe-rival').querySelector('.plaza-comment.is-hidden [data-comment-action="unhide"]').click();
  await waitFor(() => {
    const restored = card('probe-rival').querySelector('.plaza-comment');
    return restored && !restored.classList.contains('is-hidden') && /北境守擂/.test(restored.textContent);
  }, 7000, '管理员恢复评论');
  card('probe-rival').querySelector('.plaza-comment [data-comment-action="delete"]').click();
  await waitFor(() => !card('probe-rival').querySelector('.plaza-comment') && /还没有评论/.test(card('probe-rival').textContent) &&
    /评论 0/.test(card('probe-rival').querySelector('[data-plaza-action="toggle-comments"]').textContent), 7000, '管理员删除评论');

  // 公告：发布（默认置顶）→ 取消置顶 → 重新置顶。
  const announcementInput = document.getElementById('plazaAnnouncementInput');
  assert(announcementInput && announcementInput.maxLength === 500, '公告输入框限制 500 字');
  announcementInput.value = '今晚 22:00 北境演习\n欢迎各位车长挑战';
  announcementInput.closest('form').querySelector('button[type="submit"]').click();
  await waitFor(() => {
    const item = document.querySelector('.plaza-announcement.is-pinned');
    return item && /今晚 22:00 北境演习/.test(item.textContent) && /置顶公告/.test(item.textContent);
  }, 7000, '管理员发布置顶公告');
  document.querySelector('.plaza-announcement.is-pinned [data-announcement-action="unpin"]').click();
  await waitFor(() => {
    const item = document.querySelector('.plaza-announcement');
    return item && !item.classList.contains('is-pinned') && /公告/.test(item.textContent);
  }, 6000, '取消置顶公告');
  document.querySelector('.plaza-announcement [data-announcement-action="pin"]').click();
  await waitFor(() => document.querySelector('.plaza-announcement.is-pinned'), 6000, '重新置顶公告');
  plaza = await api('/api/leaderboard/plaza?day=' + encodeURIComponent(today));
  assert(plaza.announcements.length === 1 && plaza.announcements[0].pinned === true, '公开广场接口返回置顶公告');

  // 跨日后当前日为空，历史日仍可查看战报卡/点赞态；补一条评论后重新展开验证刷新。
  const previousDay = today;
  result = await api('/__dev/advance', { ms: 86400000 });
  assert(result.ok, '本地 Worker 时钟推进一天');
  document.querySelector('[data-plaza-action="refresh"]').click();
  await waitFor(() => {
    const current = game.getPlazaData();
    return current && current.dayKey !== previousDay && current.days.some((day) => day.dayKey === previousDay && day.settled);
  }, 8000, '跨日后刷新出已结算历史日');
  await waitFor(() => /这一天还没有战报/.test(document.querySelector('.plaza-empty') ? document.querySelector('.plaza-empty').textContent : ''), 6000, '新的一天暂无战报');
  result = await api('/api/leaderboard/plaza/comment', {
    playerId: 'probe-third', nickname: '灰烬车长', dayKey: previousDay, targetId: 'probe-rival', content: '历史由胜者书写'
  });
  assert(result.ok, '给历史日补一条评论');
  const daySelect = document.getElementById('plazaDaySelect');
  assert(daySelect && Array.from(daySelect.options).some((option) => option.value === previousDay), '日期选择器包含历史日');
  daySelect.value = previousDay;
  daySelect.dispatchEvent(new Event('change', { bubbles: true }));
  await waitFor(() => {
    const header = document.querySelector('.plaza-head small');
    return header && header.textContent.indexOf(previousDay) !== -1 && /历史战报/.test(header.textContent) && cards().length === 3;
  }, 8000, '切换到历史战报');
  assert(card('probe-rival').querySelector('[data-plaza-action="like"]').classList.contains('is-liked'), '历史日保留本机点赞态');
  assert(card('probe-rival').querySelector('.plaza-comment') === null, '重新切换历史日后评论区默认收起');
  if (card('probe-rival').querySelector('.plaza-comment-form')) {
    card('probe-rival').querySelector('[data-plaza-action="toggle-comments"]').click();
    await waitFor(() => !card('probe-rival').querySelector('.plaza-comment-form'), 3000, '收起历史日评论区');
  }
  card('probe-rival').querySelector('[data-plaza-action="toggle-comments"]').click();
  await waitFor(() => {
    const comment = card('probe-rival').querySelector('.plaza-comment');
    return comment && /历史由胜者书写/.test(comment.textContent);
  }, 6000, '重新展开历史日评论并读取到新评论');
  assert(document.querySelector('.plaza-announcement.is-pinned'), '历史日仍展示置顶公告');

  // 返回排行榜界面：战报广场是独立界面，不是商店里的页签。
  document.getElementById('shopBackButton').click();
  await waitFor(() => text('shopTitle') === '排行榜' && visible('leaderboardBoard') && !visible('shopBackButton'), 4000, '战报广场返回排行榜界面');

  return {
    passed: true,
    playerId,
    today: previousDay,
    cards: 3,
    rankOrder: initialRankOrder,
    likeSortVerified: true,
    commentFlow: 'post/delete-own/admin-hide/unhide/delete',
    announcementFlow: 'create/pin/unpin/pin',
    historicalDay: previousDay,
    admin: true
  };
})()
