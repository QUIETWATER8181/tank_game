"use strict";

// M4 客户端远程排行榜适配层：端点解析、远程请求、缓存、领取幂等与 mock 回退。
var assert = require("assert");
var path = require("path");

global.window = global;
global.Image = function () { this.onload = null; this.onerror = null; };
global.localStorage = {
  _data: Object.create(null),
  getItem: function (key) { return this._data[key] || null; },
  setItem: function (key, value) { this._data[key] = String(value); },
  removeItem: function (key) { delete this._data[key]; }
};

var root = path.resolve(__dirname, "..");
["config", "collision", "entities", "map", "ai", "effects"].forEach(function (name) {
  require(path.join(root, "js", name + ".js"));
});
TankGame.Audio = {
  play: function () {},
  playBurning: function () { return {}; },
  stopAllBurning: function () {},
  stopCinematicAudio: function () {},
  setMusicTrack: function () {}
};
require(path.join(root, "js", "game.js"));
require(path.join(root, "js", "shop.js"));
require(path.join(root, "js", "result.js"));
require(path.join(root, "js", "boss.js"));
require(path.join(root, "js", "field-skills.js"));
require(path.join(root, "js", "rework-traps.js"));
var Economy = require(path.join(root, "js", "rework-economy.js"));
var Leaderboard = require(path.join(root, "js", "rework-leaderboard.js"));
var config = TankGame.ReworkConfig;

function createGame(mode, keepStorage) {
  if (!keepStorage) { localStorage._data = Object.create(null); }
  var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
  var input = {
    pointer: { down: false, inside: false, pressed: false, x: 0, y: 0 },
    isDown: function () { return false; },
    reset: function () {},
    setCamera: function () {}
  };
  var game = new TankGame.Game(canvas, input);
  game.setMode(mode || "endless");
  game.start();
  game.state = TankGame.Config.states.PLAYING;
  game.tickEconomy(0, false);
  return game;
}

function response(status, data) {
  return {
    ok: status >= 200 && status < 300,
    status: status,
    json: function () { return Promise.resolve(data); }
  };
}

(async function () {
  // ---------------------------------------------------------------- 端点解析优先级
  assert.strictEqual(Leaderboard.normalizeEndpoint(" https://example.com/// "), "https://example.com");
  assert.strictEqual(Leaderboard.normalizeEndpoint("/leaderboard/"), "/leaderboard");
  assert.strictEqual(Leaderboard.normalizeEndpoint("javascript:alert(1)"), "");
  assert.strictEqual(Leaderboard.resolveEndpoint({ search: "?leaderboardEndpoint=https://a.example/", storage: null, metaContent: "", config: config }), "https://a.example");
  assert.strictEqual(Leaderboard.resolveEndpoint({ search: "?leaderboard=mock&leaderboardEndpoint=https://a.example", storage: null, metaContent: "", config: config }), "", "?leaderboard=mock 强制离线 mock");
  assert.strictEqual(Leaderboard.resolveEndpoint({ search: "", storage: { getItem: function () { return "https://b.example"; } }, metaContent: "", config: config }), "https://b.example");
  assert.strictEqual(Leaderboard.resolveEndpoint({ search: "", storage: null, metaContent: "https://m.example/", config: config }), "https://m.example");
  assert.strictEqual(Leaderboard.resolveEndpoint({ search: "?leaderboardEndpoint=javascript:bad", storage: null, metaContent: "", config: config }), "");

  // ---------------------------------------------------------------- 远程 HTTP 客户端
  var seen = [];
  var fakeTransport = function (url, init) {
    seen.push({ url: String(url), method: init.method, body: init.body ? JSON.parse(init.body) : null });
    if (String(url).indexOf("/top") !== -1) { return Promise.resolve(response(200, { ok: true, entries: [] })); }
    if (String(url).indexOf("/me") !== -1) { return Promise.resolve(response(200, { ok: true, rank: 3, entry: null, pendingRewards: [] })); }
    if (String(url).indexOf("/submit") !== -1) { return Promise.resolve(response(429, { ok: false, error: "rate", retryAt: 12345 })); }
    return Promise.resolve(response(200, { ok: true }));
  };
  var client = Leaderboard.createRemoteClient({ endpoint: "https://api.example/", fetchImpl: fakeTransport, timeoutMs: 200 });
  await client.top(5);
  assert.strictEqual(seen[0].url, "https://api.example/api/leaderboard/top?limit=5");
  assert.strictEqual(seen[0].method, "GET");
  await client.me("p-测试");
  assert.ok(seen[1].url.indexOf("playerId=p-%E6%B5%8B%E8%AF%95") !== -1, "playerId 会 URL 编码");
  var limited = await client.submit({ playerId: "p-test", nickname: "甲", score: 123, mode: "endless" });
  assert.strictEqual(limited.ok, false);
  assert.strictEqual(limited.reason, "rate");
  assert.strictEqual(limited.status, 429);
  assert.strictEqual(limited.retryAt, 12345);
  assert.strictEqual(seen[2].method, "POST");
  assert.strictEqual(seen[2].body.score, 123);
  var offline = Leaderboard.createRemoteClient({
    endpoint: "https://api.example", timeoutMs: 100,
    fetchImpl: function () { return Promise.reject(new Error("offline")); }
  });
  var failed = await offline.top();
  assert.strictEqual(failed.ok, false);
  assert.strictEqual(failed.reason, "network");

  // ---------------------------------------------------------------- Game 远程适配
  var remote = {
    dayKey: "2026-12-21", calls: [], fail: false, top: [], me: null,
    submitResult: null, profileResult: null, claimResult: null,
    plazaData: null, commentsResult: null, likeResult: null, commentResult: null,
    deleteResult: null, adminVerifyResult: null, adminCommentResult: null,
    adminAnnouncementResult: null, holdLike: false, pendingLike: null, failLike: false
  };
  function fakeRemoteFetch(url, init) {
    var pathname = new URL(String(url)).pathname;
    var body = init.body ? JSON.parse(init.body) : null;
    remote.calls.push({ path: pathname, url: String(url), method: init.method, body: body, headers: init.headers || {} });
    if (remote.fail) { return Promise.reject(new Error("offline")); }
    if (pathname.endsWith("/top")) {
      return Promise.resolve(response(200, { ok: true, dayKey: remote.dayKey, entries: remote.top, total: remote.top.length }));
    }
    if (pathname.endsWith("/me")) {
      var me = remote.me || { rank: null, entry: null, pendingRewards: [] };
      return Promise.resolve(response(200, Object.assign({ ok: true, dayKey: remote.dayKey }, me)));
    }
    if (pathname.endsWith("/submit")) {
      return Promise.resolve(response(200, remote.submitResult || { ok: true, rank: 1, score: body.score, updatedAt: Date.now(), dayKey: remote.dayKey, nickname: body.nickname, improved: true }));
    }
    if (pathname.endsWith("/profile")) {
      return Promise.resolve(response(200, remote.profileResult || { ok: true, playerId: body.playerId, nickname: body.nickname }));
    }
    if (pathname.endsWith("/claim")) {
      return Promise.resolve(response(200, remote.claimResult || { ok: false, error: "none" }));
    }
    if (pathname.endsWith("/plaza")) {
      return Promise.resolve(response(200, remote.plazaData || {
        ok: true, dayKey: remote.dayKey, today: remote.dayKey, sort: "rank", total: 0,
        entries: [], announcements: [], days: []
      }));
    }
    if (pathname.endsWith("/plaza/comments")) {
      return Promise.resolve(response(200, remote.commentsResult || { ok: true, comments: [], total: 0 }));
    }
    if (pathname.endsWith("/plaza/like")) {
      if (remote.failLike) { return Promise.reject(new Error("like offline")); }
      if (remote.holdLike) {
        return new Promise(function (resolve) { remote.pendingLike = resolve; });
      }
      return Promise.resolve(response(200, remote.likeResult || { ok: true, liked: body.liked, likeCount: body.liked ? 1 : 0 }));
    }
    if (pathname.endsWith("/plaza/comment")) {
      return Promise.resolve(response(200, remote.commentResult || { ok: false, error: "none" }));
    }
    if (pathname.endsWith("/plaza/comment/delete")) {
      return Promise.resolve(response(200, remote.deleteResult || { ok: false, error: "none" }));
    }
    if (pathname.endsWith("/plaza/admin/verify")) {
      return Promise.resolve(response(200, remote.adminVerifyResult || { ok: false, error: "unauthorized" }));
    }
    if (pathname.endsWith("/plaza/admin/comment")) {
      return Promise.resolve(response(200, remote.adminCommentResult || { ok: false, error: "unauthorized" }));
    }
    if (pathname.endsWith("/plaza/admin/announcement")) {
      return Promise.resolve(response(200, remote.adminAnnouncementResult || { ok: false, error: "unauthorized" }));
    }
    return Promise.resolve(response(404, { ok: false, error: "not_found" }));
  }

  global.fetch = fakeRemoteFetch;
  var base = Date.parse("2026-12-21T12:00:00+08:00");
  var game = createGame("endless");
  TankGame.LeaderboardEndpoint = "https://leaderboard.example/";
  assert.strictEqual(game.isLeaderboardRemote(), true, "设置全局端点后切到远程");
  assert.deepStrictEqual(game.getLeaderboardTop(5, base), [], "首次同步前没有伪造榜单");
  assert.strictEqual(game.getLeaderboardMe(base).rank, null);
  var playerId = game.economyData.profile.playerId;
  remote.top = [
    { id: "p-rival", name: "对手", score: 9999, updatedAt: base - 1000, rank: 1 },
    { id: playerId, name: "本机指挥官", score: 4321, updatedAt: base - 500, rank: 2 }
  ];
  remote.me = { rank: 2, entry: remote.top[1], pendingRewards: [] };
  remote.calls.length = 0;
  var refreshed = await game.refreshLeaderboard({ now: base });
  assert.strictEqual(refreshed.ok, true);
  assert.deepStrictEqual(remote.calls.map(function (call) { return call.path; }).sort(), [
    "/api/leaderboard/me", "/api/leaderboard/top"
  ]);
  assert.strictEqual(game.getLeaderboardTop(5, base).length, 2);
  assert.strictEqual(game.getLeaderboardTop(1, base)[0].name, "对手");
  assert.strictEqual(game.getLeaderboardMe(base).rank, 2);
  assert.strictEqual(game.getLeaderboardConnection().remote, true);
  assert.strictEqual(game.getLeaderboardConnection().online, true);
  assert.ok(JSON.parse(localStorage.getItem("xpz-tank-leaderboard-remote")).top.length === 2, "远程缓存写入 localStorage");

  // 提交：最高分由服务端确认；本地冷却、模式/分数校验不发请求。
  remote.calls.length = 0;
  remote.submitResult = { ok: true, rank: 1, score: 4321, updatedAt: base, dayKey: "2026-12-21", nickname: game.economyData.profile.nickname, improved: true };
  remote.top = [{ id: playerId, name: game.economyData.profile.nickname, score: 4321, updatedAt: base, rank: 1 }];
  remote.me = { rank: 1, entry: remote.top[0], pendingRewards: [] };
  var submitted = await game.submitLeaderboardScore("endless", 4321, base, 5);
  assert.strictEqual(submitted.ok, true);
  var submitCall = remote.calls.find(function (call) { return call.path.endsWith("/submit"); });
  assert.strictEqual(submitCall.body.mode, "endless");
  assert.strictEqual(submitCall.body.score, 4321);
  assert.strictEqual(submitCall.body.level, 5, "最高关卡随提交上报");
  assert.strictEqual(submitCall.body.playerId, playerId);
  assert.strictEqual(game.getLeaderboardMe(base).rank, 1);
  assert.strictEqual(game.getLeaderboardMe(base).entry.score, 4321);
  var callsBeforeRate = remote.calls.length;
  var rate = await game.submitLeaderboardScore("endless", 5000, base + 1000);
  assert.strictEqual(rate.ok, false);
  assert.strictEqual(rate.reason, "rate");
  assert.strictEqual(remote.calls.length, callsBeforeRate, "本地冷却拦截，不发请求");
  assert.strictEqual((await game.submitLeaderboardScore("challenge", 5000, base + 11000)).reason, "mode");
  assert.strictEqual((await game.submitLeaderboardScore("endless", -1, base + 11000)).reason, "score");

  // 昵称：本地清洗 + 远程 profile；即时更新缓存条目。
  remote.calls.length = 0;
  var nickname = await game.saveLeaderboardNickname("  <b>新名字&</b>  ");
  assert.strictEqual(nickname.ok, true);
  assert.strictEqual(nickname.nickname, "b新名字/b");
  assert.strictEqual(game.economyData.profile.nickname, "b新名字/b");
  var profileCall = remote.calls.find(function (call) { return call.path.endsWith("/profile"); });
  assert.strictEqual(profileCall.body.nickname, "b新名字/b");
  assert.strictEqual(game.getLeaderboardMe(base).entry.name, "b新名字/b");
  await new Promise(function (resolve) { setTimeout(resolve, 0); });

  // 领取：服务端只发一次，本地记录 claimedDays，零件只加一次，perks 与 mock 镜像。
  remote.me = {
    rank: 1, entry: remote.top[0],
    pendingRewards: [{ day: "2026-12-20", rank: 1, parts: 100, effect: "shopFullUnlock", label: "商店暂时全解锁" }]
  };
  await game.refreshLeaderboard({ now: base });
  assert.strictEqual(game.getLeaderboardMe(base).pendingRewards.length, 1);
  var partsBefore = game.parts;
  remote.claimResult = { ok: true, day: "2026-12-20", rank: 1, parts: 100, effect: "shopFullUnlock", label: "商店暂时全解锁", claimedAt: base };
  var claimed = await game.claimLeaderboardReward(base, "2026-12-20");
  assert.strictEqual(claimed.ok, true);
  assert.strictEqual(claimed.parts, 100);
  assert.strictEqual(game.parts, partsBefore + 100);
  assert.strictEqual(game.getLeaderboardMe(base).pendingRewards.length, 0);
  assert.ok(game.leaderboardRemote.claimedDays["2026-12-20"], "远程已领取日志落盘");
  assert.strictEqual(game.leaderboardRemote.perks.shopFullUnlockDate, "2026-12-21");
  assert.strictEqual(game.leaderboardMock.perks.shopFullUnlockDate, "2026-12-21", "次日效果字段与 mock 镜像");
  var callsBeforeRepeat = remote.calls.length;
  var repeated = await game.claimLeaderboardReward(base, "2026-12-20");
  assert.strictEqual(repeated.ok, false);
  assert.strictEqual(repeated.reason, "claimed");
  assert.strictEqual(game.parts, partsBefore + 100, "重复领取不再加零件");
  assert.strictEqual(remote.calls.length, callsBeforeRepeat, "本地已领取日志阻止重复请求");
  await new Promise(function (resolve) { setTimeout(resolve, 0); });

  // 每日战报广场：独立刷新、历史日/排序、乐观点赞与失败回滚、评论、管理员请求。
  remote.calls.length = 0;
  remote.plazaData = {
    ok: true, dayKey: "2026-12-21", today: "2026-12-21", sort: "rank", total: 2,
    entries: [
      { id: "p-rival", name: "对手", score: 9999, level: 8, updatedAt: base - 1000, rank: 1, likeCount: 2, commentCount: 1, likedByMe: false },
      { id: playerId, name: game.economyData.profile.nickname, score: 4321, level: 5, updatedAt: base - 500, rank: 2, likeCount: 1, commentCount: 0, likedByMe: true }
    ],
    announcements: [{ id: 1, content: "欢迎来到战报广场", createdAt: base, updatedAt: base, pinnedAt: base, pinned: true }],
    days: [{ dayKey: "2026-12-21", players: 2, highScore: 9999, lastUpdatedAt: base, settled: false }]
  };
  var todayPlazaData = remote.plazaData;
  var plazaRefreshed = await game.refreshPlaza({ force: true });
  assert.strictEqual(plazaRefreshed.ok, true, "独立广场刷新成功");
  var plazaCall = remote.calls.find(function (call) { return call.path.endsWith("/plaza"); });
  assert.ok(plazaCall && /sort=rank/.test(plazaCall.url) && /limit=30/.test(plazaCall.url) &&
    plazaCall.url.indexOf("playerId=" + encodeURIComponent(playerId)) !== -1, "广场请求携带排序/上限/本机身份");
  var plazaData = game.getPlazaData();
  assert.strictEqual(plazaData.entries.length, 2);
  assert.strictEqual(plazaData.entries[0].level, 8, "战报卡保留最高关卡");
  assert.strictEqual(plazaData.entries[0].likeCount, 2);
  assert.strictEqual(plazaData.entries[1].likedByMe, true);
  assert.strictEqual(plazaData.announcements[0].pinned, true);
  assert.strictEqual(plazaData.days[0].settled, false);
  assert.strictEqual(game.getLeaderboardConnection().plazaError, null);

  remote.holdLike = true;
  remote.pendingLike = null;
  var likePromise = game.togglePlazaLike({ dayKey: "2026-12-21", targetId: "p-rival" });
  assert.strictEqual(game.getPlazaData().entries[0].likedByMe, true, "点赞先乐观置为已赞");
  assert.strictEqual(game.getPlazaData().entries[0].likeCount, 3, "点赞先乐观 +1");
  await new Promise(function (resolve) { setTimeout(resolve, 0); });
  assert.ok(remote.pendingLike, "点赞请求已发出并等待服务端");
  var likeCall = remote.calls[remote.calls.length - 1];
  assert.strictEqual(likeCall.path, "/api/leaderboard/plaza/like");
  assert.strictEqual(likeCall.body.liked, true);
  assert.strictEqual(likeCall.body.targetId, "p-rival");
  remote.pendingLike(response(200, { ok: true, liked: true, likeCount: 3 }));
  var liked = await likePromise;
  assert.strictEqual(liked.ok, true);
  assert.strictEqual(game.getPlazaData().entries[0].likeCount, 3);
  remote.holdLike = false;
  remote.pendingLike = null;

  remote.failLike = true;
  var rollbackPromise = game.togglePlazaLike({ dayKey: "2026-12-21", targetId: "p-rival" });
  assert.strictEqual(game.getPlazaData().entries[0].likedByMe, false, "取消赞也先乐观更新");
  assert.strictEqual(game.getPlazaData().entries[0].likeCount, 2);
  var rollback = await rollbackPromise;
  assert.strictEqual(rollback.ok, false);
  assert.strictEqual(rollback.reason, "network");
  assert.strictEqual(game.getPlazaData().entries[0].likedByMe, true, "点赞失败回滚已赞状态");
  assert.strictEqual(game.getPlazaData().entries[0].likeCount, 3, "点赞失败回滚计数");
  remote.failLike = false;
  await game.refreshLeaderboard({ force: true });
  assert.strictEqual(game.getLeaderboardConnection().online, true, "恢复在线状态");

  remote.calls.length = 0;
  remote.commentsResult = {
    ok: true, dayKey: "2026-12-21", total: 1,
    comments: [{ id: 7, authorId: playerId, name: "铁骑", content: "应战", createdAt: base, hidden: false }]
  };
  var comments = await game.getPlazaComments("2026-12-21", "p-rival", {});
  assert.strictEqual(comments.ok, true);
  assert.strictEqual(comments.comments[0].content, "应战");
  var commentCall = remote.calls[remote.calls.length - 1];
  assert.ok(commentCall.url.indexOf("day=2026-12-21") !== -1 && commentCall.url.indexOf("playerId=p-rival") !== -1);
  assert.strictEqual(commentCall.headers.Authorization, undefined, "公开评论请求不带管理员口令");
  remote.commentsResult.comments.push({ id: 8, authorId: "p-rival", name: "对手", content: "已屏蔽", createdAt: base + 1, hidden: true });
  var hiddenComments = await game.getPlazaComments("2026-12-21", "p-rival", { includeHidden: true, adminToken: "secret-token" });
  assert.strictEqual(hiddenComments.comments.length, 2);
  assert.strictEqual(hiddenComments.comments[1].hidden, true);
  commentCall = remote.calls[remote.calls.length - 1];
  assert.strictEqual(commentCall.headers.Authorization, "Bearer secret-token", "管理员读取隐藏评论携带 Bearer 口令");
  assert.ok(/includeHidden=1/.test(commentCall.url));

  remote.commentResult = {
    ok: true, dayKey: "2026-12-21", targetId: "p-rival", commentCount: 2,
    comment: { id: 9, authorId: playerId, name: game.economyData.profile.nickname, content: "冲榜", createdAt: base + 2, hidden: false }
  };
  var postedComment = await game.postPlazaComment({ dayKey: "2026-12-21", targetId: "p-rival", content: "冲榜" });
  assert.strictEqual(postedComment.ok, true);
  assert.strictEqual(game.getPlazaData().entries[0].commentCount, 2, "发评论后同步卡片评论数");
  var postCall = remote.calls[remote.calls.length - 1];
  assert.strictEqual(postCall.path, "/api/leaderboard/plaza/comment");
  assert.strictEqual(postCall.body.content, "冲榜");
  assert.strictEqual(postCall.body.playerId, playerId);
  remote.deleteResult = { ok: true, deleted: true, commentId: 9, dayKey: "2026-12-21", targetId: "p-rival", commentCount: 1 };
  var deletedComment = await game.deletePlazaComment({ commentId: 9 });
  assert.strictEqual(deletedComment.ok, true);
  assert.strictEqual(game.getPlazaData().entries[0].commentCount, 1, "删评论后同步卡片评论数");

  remote.adminVerifyResult = { ok: true, admin: true, capabilities: ["announce"] };
  var verifiedAdmin = await game.verifyPlazaAdmin("secret-token");
  assert.strictEqual(verifiedAdmin.ok, true);
  assert.strictEqual(remote.calls[remote.calls.length - 1].headers.Authorization, "Bearer secret-token");
  remote.adminCommentResult = {
    ok: true, action: "hide", commentId: 7, hidden: true, deleted: false,
    dayKey: "2026-12-21", targetId: "p-rival", commentCount: 0
  };
  var moderated = await game.adminModeratePlazaComment("secret-token", { action: "hide", commentId: 7 });
  assert.strictEqual(moderated.ok, true);
  assert.strictEqual(game.getPlazaData().entries[0].commentCount, 0, "管理员屏蔽后同步公开评论数");
  var adminCall = remote.calls[remote.calls.length - 1];
  assert.strictEqual(adminCall.headers.Authorization, "Bearer secret-token");
  assert.strictEqual(adminCall.body.action, "hide");
  remote.adminAnnouncementResult = {
    ok: true, action: "create",
    announcement: { id: 2, content: "新公告", createdAt: base + 3, updatedAt: base + 3, pinnedAt: base + 3, pinned: true }
  };
  var announced = await game.adminManagePlazaAnnouncement("secret-token", { action: "create", content: "新公告" });
  assert.strictEqual(announced.ok, true);
  assert.strictEqual(announced.announcement.pinned, true);
  assert.strictEqual(remote.calls[remote.calls.length - 1].headers.Authorization, "Bearer secret-token");

  remote.plazaData = {
    ok: true, dayKey: "2026-12-20", today: "2026-12-21", sort: "likes", total: 1,
    entries: [{ id: "p-rival", name: "对手", score: 8888, level: 7, updatedAt: base - 90000, rank: 1, likeCount: 9, commentCount: 4, likedByMe: true }],
    announcements: todayPlazaData.announcements,
    days: [
      { dayKey: "2026-12-21", players: 2, highScore: 9999, lastUpdatedAt: base, settled: false },
      { dayKey: "2026-12-20", players: 1, highScore: 8888, lastUpdatedAt: base - 90000, settled: true }
    ]
  };
  var historical = await game.setPlazaView({ dayKey: "2026-12-20", sort: "likes" });
  assert.strictEqual(historical.ok, true);
  assert.strictEqual(game.getPlazaData().dayKey, "2026-12-20");
  assert.strictEqual(game.getPlazaData().days[1].settled, true);
  var viewCall = remote.calls[remote.calls.length - 1];
  assert.ok(/sort=likes/.test(viewCall.url) && /day=2026-12-20/.test(viewCall.url), "历史日/排序请求参数正确");
  assert.deepStrictEqual(game.getPlazaView(), { dayKey: "2026-12-20", sort: "likes" });
  remote.plazaData = todayPlazaData;
  await game.setPlazaView({ dayKey: "", sort: "rank" });

  // 离线：保留缓存并标记 offline，不把假数据混进全服榜。
  remote.fail = true;
  var failedRefresh = await game.refreshLeaderboard({ now: base + 12000 });
  assert.strictEqual(failedRefresh.ok, false);
  assert.strictEqual(failedRefresh.reason, "network");
  assert.strictEqual(game.getLeaderboardTop(5, base).length, 1, "离线保留上次全服缓存");
  assert.strictEqual(game.getLeaderboardConnection().online, false);
  assert.strictEqual(game.getLeaderboardConnection().lastError, "network");
  var failedPlaza = await game.refreshPlaza({ force: true });
  assert.strictEqual(failedPlaza.ok, false);
  assert.strictEqual(failedPlaza.reason, "network");
  assert.strictEqual(game.getPlazaData().entries.length, 2, "离线保留上次广场缓存");
  assert.strictEqual(game.getLeaderboardConnection().plazaError, "network");
  remote.fail = false;

  // 缓存跨实例：新 Game 先读回，再同步。
  TankGame.LeaderboardEndpoint = "";
  var reloaded = createGame("endless", true);
  TankGame.LeaderboardEndpoint = "https://leaderboard.example/";
  assert.strictEqual(reloaded.isLeaderboardRemote(), true);
  assert.strictEqual(reloaded.getLeaderboardTop(5, base).length, 1, "远程缓存跨实例读回");
  assert.ok(reloaded.leaderboardRemote.claimedDays["2026-12-20"], "已领取日志跨实例读回");
  assert.strictEqual(reloaded.getPlazaData().entries.length, 2, "广场缓存跨实例读回");
  assert.strictEqual(reloaded.getPlazaData().announcements[0].pinned, true);

  // 无端点：完整回落到 M3 本地 mock，同步 API 语义不变。
  TankGame.LeaderboardEndpoint = "";
  remote.calls.length = 0;
  var mockGame = createGame("endless");
  assert.strictEqual(mockGame.isLeaderboardRemote(), false);
  assert.ok(mockGame.getLeaderboardTop(5, base).length > 0, "mock 回退有本地机器人榜");
  var mockSubmit = mockGame.submitLeaderboardScore("endless", 12345, base);
  assert.strictEqual(typeof mockSubmit.then, "undefined", "mock 仍返回同步结果");
  assert.strictEqual(mockSubmit.ok, true);
  var mockClaim = mockGame.claimLeaderboardReward(base);
  assert.strictEqual(typeof mockClaim.then, "undefined", "mock 领取仍同步");
  assert.strictEqual(mockGame.getLeaderboardConnection().remote, false);
  assert.strictEqual(remote.calls.length, 0, "mock 模式不发起网络请求");

  delete global.fetch;
  console.log("PASS rework-leaderboard: 端点解析 / HTTP 客户端 / 远程缓存 / 昵称 / 领取幂等 / 战报广场 / mock 回退");
}()).catch(function (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
