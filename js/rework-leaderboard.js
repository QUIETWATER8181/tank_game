// 《无尽重装》M4：排行榜远程适配层（Cloudflare Worker + D1 + Cron）。
// 必须在 rework-economy.js 之后、main.js 之前加载。
// 没配置端点（或 ?leaderboard=mock）时，全部调用回落到 M3 的 localStorage mock。
(function (root) {
  "use strict";
  var TankGame = root.TankGame = root.TankGame || {};
  var config = TankGame.ReworkConfig || (typeof require === "function" ? require("./rework-config.js") : null);
  var Economy = TankGame.ReworkEconomy || (typeof require === "function" ? require("./rework-economy.js") : null);
  var api = factory(config, Economy);
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  TankGame.ReworkLeaderboard = api;
  if (TankGame.Game && Economy) { attachRuntime(TankGame.Game, api, config, Economy); }

  function readQueryValue(search, name) {
    var text = String(search || "").replace(/^\?/, "");
    if (!text) { return ""; }
    var pairs = text.split("&");
    for (var index = 0; index < pairs.length; index += 1) {
      var pair = pairs[index];
      if (!pair) { continue; }
      var eq = pair.indexOf("=");
      var key = decodeURIComponent(eq === -1 ? pair : pair.slice(0, eq));
      if (key !== name) { continue; }
      try { return decodeURIComponent(eq === -1 ? "" : pair.slice(eq + 1).replace(/\+/g, " ")); }
      catch (error) { return ""; }
    }
    return "";
  }

  function normalizeEndpoint(value) {
    var text = String(value === undefined || value === null ? "" : value).trim();
    if (!text) { return ""; }
    if (!/^(https?:\/\/[^\s]+|\/[^\s]*)$/i.test(text)) { return ""; }
    return text.replace(/\/+$/, "");
  }

  function safeStorage() {
    try { return root.localStorage || null; } catch (error) { return null; }
  }

  function readMetaContent(name) {
    try {
      if (!name || !root.document || !root.document.querySelector) { return ""; }
      var meta = root.document.querySelector('meta[name="' + String(name).replace(/"/g, "") + '"]');
      return meta ? (meta.getAttribute("content") || "") : "";
    } catch (error) { return ""; }
  }

  function resolveEndpoint(options) {
    options = options || {};
    var cfg = options.config || config;
    var remote = cfg.economy.leaderboard.remote || {};
    var search = options.search !== undefined ? options.search : (root.location && root.location.search || "");
    var forced = readQueryValue(search, "leaderboard").toLowerCase();
    if (forced === "mock" || forced === "local" || forced === "off" || forced === "0") { return ""; }
    var candidates = [
      readQueryValue(search, "leaderboardEndpoint"),
      TankGame.LeaderboardEndpoint,
      root.STEEL_LEADERBOARD_ENDPOINT
    ];
    var storage = options.storage !== undefined ? options.storage : safeStorage();
    if (storage && remote.endpointStorageKey) {
      try { candidates.push(storage.getItem(remote.endpointStorageKey)); } catch (error) { /* ignore */ }
    }
    candidates.push(options.metaContent !== undefined ? options.metaContent : readMetaContent(remote.metaName));
    candidates.push(remote.defaultEndpoint);
    for (var index = 0; index < candidates.length; index += 1) {
      var endpoint = normalizeEndpoint(candidates[index]);
      if (endpoint) { return endpoint; }
    }
    return "";
  }

  function createRemoteClient(options) {
    options = options || {};
    var endpoint = normalizeEndpoint(options.endpoint);
    var fetchImpl = options.fetchImpl;
    if (!fetchImpl) {
      if (typeof root.fetch === "function") { fetchImpl = root.fetch.bind(root); }
      else if (typeof fetch === "function") { fetchImpl = fetch; }
    }
    var timeoutMs = Number(options.timeoutMs);
    if (!Number.isFinite(timeoutMs) || timeoutMs < 0) { timeoutMs = 6000; }

    function request(pathname, method, body, query, options) {
      if (!endpoint || !fetchImpl) { return Promise.resolve({ ok: false, reason: "unconfigured" }); }
      var url = endpoint + pathname;
      if (query) {
        var parts = [];
        Object.keys(query).forEach(function (key) {
          if (query[key] === undefined || query[key] === null) { return; }
          parts.push(encodeURIComponent(key) + "=" + encodeURIComponent(String(query[key])));
        });
        if (parts.length) { url += "?" + parts.join("&"); }
      }
      var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      var timer = null;
      var init = { method: method, headers: { Accept: "application/json" } };
      if (options && options.adminToken) { init.headers.Authorization = "Bearer " + options.adminToken; }
      if (body !== undefined) {
        init.headers["Content-Type"] = "application/json";
        init.body = JSON.stringify(body);
      }
      if (controller) {
        init.signal = controller.signal;
        timer = setTimeout(function () { try { controller.abort(); } catch (error) { /* ignore */ } }, timeoutMs);
        if (timer && timer.unref) { timer.unref(); }
      }
      return Promise.resolve().then(function () { return fetchImpl(url, init); }).then(function (response) {
        if (timer) { clearTimeout(timer); }
        return response.json().catch(function () { return {}; }).then(function (data) {
          data = data && typeof data === "object" ? data : {};
          if (!response.ok || data.ok === false) {
            var reason = data.error || data.reason || (response.status === 429 ? "rate" : "http_" + response.status);
            return Object.assign({ ok: false, reason: reason, status: response.status }, data);
          }
          return data;
        });
      }, function (error) {
        if (timer) { clearTimeout(timer); }
        return { ok: false, reason: "network", detail: String(error && error.message || error) };
      });
    }

    return {
      endpoint: endpoint,
      top: function (limit) {
        return request("/api/leaderboard/top", "GET", undefined, { limit: limit || config.economy.leaderboard.topLimit });
      },
      me: function (playerId) {
        return request("/api/leaderboard/me", "GET", undefined, { playerId: playerId });
      },
      submit: function (payload) {
        var body = {
          playerId: payload.playerId, nickname: payload.nickname, score: payload.score, mode: payload.mode
        };
        if (payload.level !== undefined && payload.level !== null) { body.level = payload.level; }
        return request("/api/leaderboard/submit", "POST", body);
      },
      profile: function (payload) {
        return request("/api/leaderboard/profile", "POST", {
          playerId: payload.playerId, nickname: payload.nickname
        });
      },
      claim: function (payload) {
        var body = { playerId: payload.playerId };
        if (payload.dayKey) { body.dayKey = payload.dayKey; }
        return request("/api/leaderboard/claim", "POST", body);
      },
      plaza: function (query) {
        query = query || {};
        var params = { sort: query.sort, limit: query.limit, playerId: query.playerId };
        if (query.day) { params.day = query.day; }
        return request("/api/leaderboard/plaza", "GET", undefined, params);
      },
      plazaComments: function (query) {
        query = query || {};
        return request("/api/leaderboard/plaza/comments", "GET", undefined, {
          day: query.day, playerId: query.playerId,
          includeHidden: query.includeHidden ? 1 : undefined
        }, { adminToken: query.adminToken });
      },
      like: function (payload) {
        return request("/api/leaderboard/plaza/like", "POST", {
          playerId: payload.playerId, nickname: payload.nickname,
          dayKey: payload.dayKey, targetId: payload.targetId, liked: Boolean(payload.liked)
        });
      },
      comment: function (payload) {
        return request("/api/leaderboard/plaza/comment", "POST", {
          playerId: payload.playerId, nickname: payload.nickname,
          dayKey: payload.dayKey, targetId: payload.targetId, content: payload.content
        });
      },
      deleteComment: function (payload) {
        return request("/api/leaderboard/plaza/comment/delete", "POST", {
          playerId: payload.playerId, commentId: payload.commentId
        });
      },
      adminVerify: function (token) {
        return request("/api/leaderboard/plaza/admin/verify", "POST", undefined, undefined, { adminToken: token });
      },
      adminComment: function (token, payload) {
        return request("/api/leaderboard/plaza/admin/comment", "POST", {
          action: payload.action, commentId: payload.commentId
        }, undefined, { adminToken: token });
      },
      adminAnnouncement: function (token, payload) {
        return request("/api/leaderboard/plaza/admin/announcement", "POST", payload, undefined, { adminToken: token });
      }
    };
  }

  function factory(cfg, economyApi) {
    return Object.freeze({
      normalizeEndpoint: normalizeEndpoint,
      resolveEndpoint: resolveEndpoint,
      createRemoteClient: createRemoteClient
    });
  }

  function attachRuntime(Game, api, cfg, Economy) {
    var lb = cfg.economy.leaderboard;
    var originalGetTop = Game.prototype.getLeaderboardTop;
    var originalGetMe = Game.prototype.getLeaderboardMe;
    var originalSubmit = Game.prototype.submitLeaderboardScore;
    var originalClaim = Game.prototype.claimLeaderboardReward;
    var originalUpdate = Game.prototype.update;

    function nowMs(now) {
      var value = Number(now);
      return Number.isFinite(value) ? value : Date.now();
    }

    function normalizeEntry(entry) {
      if (!entry || typeof entry !== "object") { return null; }
      return {
        id: String(entry.id || ""),
        name: Economy.sanitizeNickname(entry.name) || "指挥官",
        score: Math.max(0, Math.floor(Number(entry.score) || 0)),
        level: Math.max(0, Math.floor(Number(entry.level) || 0)),
        updatedAt: Number(entry.updatedAt) || 0,
        rank: Math.max(1, Math.floor(Number(entry.rank) || 1))
      };
    }

    function normalizeReward(reward) {
      if (!reward || typeof reward !== "object") { return null; }
      return {
        day: String(reward.day || reward.dayKey || ""),
        rank: Math.max(1, Math.floor(Number(reward.rank) || 1)),
        parts: Math.max(0, Math.floor(Number(reward.parts) || 0)),
        effect: reward.effect || null,
        label: String(reward.label || "")
      };
    }

    function normalizePlazaAnnouncement(item) {
      if (!item || typeof item !== "object") { return null; }
      return {
        id: Math.max(0, Math.floor(Number(item.id) || 0)),
        content: String(item.content || ""),
        createdAt: Number(item.createdAt) || 0,
        updatedAt: Number(item.updatedAt) || 0,
        pinnedAt: item.pinnedAt === null || item.pinnedAt === undefined ? null : Number(item.pinnedAt) || 0,
        pinned: Boolean(item.pinned)
      };
    }

    function normalizePlazaDay(day) {
      if (!day || typeof day !== "object" || !day.dayKey) { return null; }
      return {
        dayKey: String(day.dayKey),
        players: Math.max(0, Math.floor(Number(day.players) || 0)),
        highScore: Math.max(0, Math.floor(Number(day.highScore) || 0)),
        lastUpdatedAt: Number(day.lastUpdatedAt) || 0,
        settled: Boolean(day.settled)
      };
    }

    function normalizePlaza(raw) {
      if (!raw || typeof raw !== "object") { return null; }
      var entries = Array.isArray(raw.entries) ? raw.entries.map(function (entry) {
        var normalized = normalizeEntry(entry);
        if (!normalized) { return null; }
        normalized.likeCount = Math.max(0, Math.floor(Number(entry.likeCount) || 0));
        normalized.commentCount = Math.max(0, Math.floor(Number(entry.commentCount) || 0));
        normalized.likedByMe = Boolean(entry.likedByMe);
        return normalized;
      }).filter(Boolean) : [];
      return {
        dayKey: String(raw.dayKey || ""),
        today: String(raw.today || raw.dayKey || ""),
        sort: String(raw.sort || "rank"),
        entries: entries,
        total: Math.max(0, Math.floor(Number(raw.total) || 0)),
        announcements: Array.isArray(raw.announcements) ? raw.announcements.map(normalizePlazaAnnouncement).filter(Boolean) : [],
        days: Array.isArray(raw.days) ? raw.days.map(normalizePlazaDay).filter(Boolean) : [],
        viewerId: raw.viewerId ? String(raw.viewerId) : null,
        serverTime: Number(raw.serverTime) || 0,
        fetchedAt: Number(raw.fetchedAt) || Date.now()
      };
    }

    function ensure(game) {
      if (game._reworkLeaderboardReady) { return; }
      if (!game.economyData && game.getIdleCapacity) {
        try { game.getIdleCapacity(); } catch (error) { /* rework-economy ensure */ }
      }
      game._reworkLeaderboardReady = true;
      game.leaderboardRemote = game.loadLeaderboardRemoteData();
      game.leaderboardRevision = Number(game.leaderboardRevision) || 0;
      game._leaderboardRefreshPromise = null;
      game._leaderboardLastPollAt = 0;
      game._leaderboardSubmitInFlight = false;
      game._plazaRefreshPromise = null;
      game._plazaLikeInFlight = {};
      game.plazaSelectedDay = "";
      game.plazaSort = "rank";
    }

    function syncEndpointState(game) {
      ensure(game);
      var endpoint = api.resolveEndpoint();
      var state = game.leaderboardRemote;
      if (state.endpoint !== endpoint) {
        state.endpoint = endpoint;
        state.top = [];
        state.me = null;
        state.pendingRewards = [];
        state.lastSyncAt = 0;
        state.lastError = null;
        state.online = false;
        state.lastSubmitAt = 0;
        state.plaza = null;
        state.plazaError = null;
        game._plazaRefreshPromise = null;
      }
      return endpoint;
    }

    Game.prototype.loadLeaderboardRemoteData = function () {
      var endpoint = api.resolveEndpoint();
      var data = {
        version: 1, endpoint: endpoint, dayKey: Economy.beijingDateKey(Date.now()),
        top: [], me: null, pendingRewards: [], lastSyncAt: 0, lastError: null,
        online: false, lastSubmitAt: 0, claimedDays: {}, perks: {},
        plaza: null, plazaError: null
      };
      try {
        var parsed = JSON.parse((safeStorage() && safeStorage().getItem(lb.remote.storageKey)) || "null");
        if (parsed && typeof parsed === "object") {
          data.endpoint = typeof parsed.endpoint === "string" ? parsed.endpoint : endpoint;
          data.dayKey = typeof parsed.dayKey === "string" ? parsed.dayKey : data.dayKey;
          data.top = Array.isArray(parsed.top) ? parsed.top.map(normalizeEntry).filter(Boolean) : [];
          data.me = parsed.me && typeof parsed.me === "object" ? parsed.me : null;
          data.pendingRewards = Array.isArray(parsed.pendingRewards) ? parsed.pendingRewards.map(normalizeReward).filter(Boolean) : [];
          data.lastSyncAt = Number(parsed.lastSyncAt) || 0;
          data.lastError = parsed.lastError ? String(parsed.lastError) : null;
          data.online = Boolean(parsed.online);
          data.lastSubmitAt = Number(parsed.lastSubmitAt) || 0;
          data.claimedDays = parsed.claimedDays && typeof parsed.claimedDays === "object" ? parsed.claimedDays : {};
          data.perks = parsed.perks && typeof parsed.perks === "object" ? parsed.perks : {};
          data.plaza = normalizePlaza(parsed.plaza);
          data.plazaError = parsed.plazaError ? String(parsed.plazaError) : null;
        }
      } catch (error) { /* 坏缓存回退默认 */ }
      return data;
    };

    Game.prototype.saveLeaderboardRemoteData = function () {
      ensure(this);
      try {
        var storage = safeStorage();
        if (storage) { storage.setItem(lb.remote.storageKey, JSON.stringify(this.leaderboardRemote)); }
      } catch (error) { /* 隐私模式/存储满，保留内存态 */ }
      this.leaderboardRevision = (Number(this.leaderboardRevision) || 0) + 1;
    };

    Game.prototype.isLeaderboardRemote = function () {
      ensure(this);
      return Boolean(syncEndpointState(this));
    };

    Game.prototype.getLeaderboardConnection = function () {
      ensure(this);
      var endpoint = syncEndpointState(this);
      var state = this.leaderboardRemote;
      return {
        remote: Boolean(endpoint), endpoint: endpoint,
        online: endpoint ? Boolean(state.online) : true,
        lastSyncAt: state.lastSyncAt || 0, lastError: state.lastError || null,
        plazaError: state.plazaError || null
      };
    };

    Game.prototype.getLeaderboardTop = function (limit, now) {
      if (!this.isLeaderboardRemote()) { return originalGetTop.apply(this, arguments); }
      ensure(this);
      var maximum = Math.max(1, Math.floor(Number(limit) || lb.topLimit));
      var state = this.leaderboardRemote;
      var today = Economy.beijingDateKey(now);
      if (state.dayKey !== today) { return []; }
      return state.top.slice(0, maximum);
    };

    Game.prototype.getLeaderboardMe = function (now) {
      if (!this.isLeaderboardRemote()) { return originalGetMe.apply(this, arguments); }
      ensure(this);
      var state = this.leaderboardRemote;
      var today = Economy.beijingDateKey(now);
      var pending = (state.pendingRewards || []).slice();
      if (state.me && state.me.dayKey === today) {
        return { rank: state.me.rank === undefined ? null : state.me.rank, entry: state.me.entry || null, dayKey: today, pendingRewards: pending };
      }
      return { rank: null, entry: null, dayKey: today, pendingRewards: pending };
    };

    Game.prototype.refreshLeaderboard = function (options) {
      ensure(this);
      if (!syncEndpointState(this)) { return Promise.resolve({ ok: false, reason: "mock" }); }
      var self = this;
      if (this._leaderboardRefreshPromise) {
        if (!(options && options.force)) { return this._leaderboardRefreshPromise; }
        return this._leaderboardRefreshPromise.then(function () { return self.refreshLeaderboard(options); });
      }
      var state = this.leaderboardRemote;
      var client = api.createRemoteClient({ endpoint: state.endpoint, fetchImpl: root.fetch, timeoutMs: lb.remote.timeoutMs });
      var playerId = this.economyData.profile.playerId;
      var promise = Promise.all([client.top(lb.topLimit), client.me(playerId)]).then(function (results) {
        var topResult = results[0] || { ok: false, reason: "network" };
        var meResult = results[1] || { ok: false, reason: "network" };
        if (topResult.ok) {
          state.top = (topResult.entries || []).map(normalizeEntry).filter(Boolean);
          state.dayKey = topResult.dayKey || state.dayKey;
        }
        if (meResult.ok) {
          state.me = { rank: meResult.rank === undefined ? null : meResult.rank, entry: meResult.entry || null, dayKey: meResult.dayKey || state.dayKey };
          state.pendingRewards = (meResult.pendingRewards || []).map(normalizeReward).filter(Boolean);
          state.dayKey = meResult.dayKey || state.dayKey;
        }
        var ok = Boolean(topResult.ok && meResult.ok);
        state.online = ok;
        state.lastError = ok ? null : (topResult.reason || meResult.reason || "network");
        if (ok) { state.lastSyncAt = Date.now(); }
        self.saveLeaderboardRemoteData();
        return { ok: ok, reason: ok ? undefined : state.lastError, top: state.top, pendingRewards: state.pendingRewards };
      }).catch(function () {
        state.online = false;
        state.lastError = "network";
        self.saveLeaderboardRemoteData();
        return { ok: false, reason: "network" };
      });
      this._leaderboardRefreshPromise = promise;
      promise.then(function () {
        if (self._leaderboardRefreshPromise === promise) { self._leaderboardRefreshPromise = null; }
      }, function () {
        if (self._leaderboardRefreshPromise === promise) { self._leaderboardRefreshPromise = null; }
      });
      return promise;
    };

    Game.prototype.getPlazaData = function () {
      ensure(this);
      return this.leaderboardRemote.plaza || null;
    };

    Game.prototype.getPlazaView = function () {
      ensure(this);
      return { dayKey: this.plazaSelectedDay || "", sort: this.plazaSort || "rank" };
    };

    Game.prototype.setPlazaView = function (options) {
      ensure(this);
      options = options || {};
      if (options.dayKey !== undefined) { this.plazaSelectedDay = options.dayKey ? String(options.dayKey) : ""; }
      if (options.sort !== undefined) {
        var sort = String(options.sort);
        this.plazaSort = lb.plaza.sortModes.indexOf(sort) === -1 ? "rank" : sort;
      }
      return this.refreshPlaza({ force: true });
    };

    Game.prototype.refreshPlaza = function (options) {
      ensure(this);
      if (!syncEndpointState(this)) { return Promise.resolve({ ok: false, reason: "mock" }); }
      var self = this;
      if (this._plazaRefreshPromise) {
        if (!(options && options.force)) { return this._plazaRefreshPromise; }
        return this._plazaRefreshPromise.then(function () { return self.refreshPlaza(options); });
      }
      var state = this.leaderboardRemote;
      var endpoint = state.endpoint;
      var playerId = this.economyData.profile.playerId;
      var query = { sort: this.plazaSort || "rank", limit: lb.plaza.entryLimit, playerId: playerId };
      if (this.plazaSelectedDay) { query.day = this.plazaSelectedDay; }
      var client = api.createRemoteClient({ endpoint: endpoint, fetchImpl: root.fetch, timeoutMs: lb.remote.timeoutMs });
      var promise = client.plaza(query).then(function (result) {
        if (state.endpoint !== endpoint) { return { ok: false, reason: "endpoint_changed" }; }
        if (result.ok) {
          state.plaza = normalizePlaza(result);
          state.plazaError = null;
        } else {
          state.plazaError = result.reason || "network";
        }
        self.saveLeaderboardRemoteData();
        return result.ok ? { ok: true, plaza: state.plaza } : { ok: false, reason: state.plazaError };
      }).catch(function () {
        if (state.endpoint !== endpoint) { return { ok: false, reason: "endpoint_changed" }; }
        state.plazaError = "network";
        self.saveLeaderboardRemoteData();
        return { ok: false, reason: "network" };
      });
      this._plazaRefreshPromise = promise;
      promise.then(function () {
        if (self._plazaRefreshPromise === promise) { self._plazaRefreshPromise = null; }
      }, function () {
        if (self._plazaRefreshPromise === promise) { self._plazaRefreshPromise = null; }
      });
      return promise;
    };

    Game.prototype.togglePlazaLike = function (payload) {
      ensure(this);
      if (!this.isLeaderboardRemote()) { return Promise.resolve({ ok: false, reason: "mock" }); }
      payload = payload || {};
      var state = this.leaderboardRemote;
      var plaza = state.plaza;
      if (!plaza) { return Promise.resolve({ ok: false, reason: "not_loaded" }); }
      var dayKey = String(payload.dayKey || plaza.dayKey);
      var targetId = String(payload.targetId || "");
      if (plaza.dayKey !== dayKey) { return Promise.resolve({ ok: false, reason: "day_mismatch" }); }
      var entry = plaza.entries.find(function (item) { return item.id === targetId; });
      if (!entry) { return Promise.resolve({ ok: false, reason: "not_found" }); }
      var key = dayKey + "|" + targetId;
      if (this._plazaLikeInFlight[key]) { return Promise.resolve({ ok: false, reason: "pending" }); }
      var desired = !entry.likedByMe;
      var previous = { likedByMe: entry.likedByMe, likeCount: entry.likeCount };
      entry.likedByMe = desired;
      entry.likeCount = Math.max(0, entry.likeCount + (desired ? 1 : -1));
      this._plazaLikeInFlight[key] = true;
      this.saveLeaderboardRemoteData();
      var self = this;
      var profile = this.economyData.profile;
      var client = api.createRemoteClient({ endpoint: state.endpoint, fetchImpl: root.fetch, timeoutMs: lb.remote.timeoutMs });
      function currentEntry() {
        var current = self.leaderboardRemote.plaza;
        if (!current || current.dayKey !== dayKey) { return null; }
        return current.entries.find(function (item) { return item.id === targetId; }) || null;
      }
      function rollback() {
        var current = currentEntry();
        if (!current) { return; }
        current.likedByMe = previous.likedByMe;
        current.likeCount = previous.likeCount;
      }
      return client.like({
        playerId: profile.playerId, nickname: profile.nickname,
        dayKey: dayKey, targetId: targetId, liked: desired
      }).then(function (result) {
        delete self._plazaLikeInFlight[key];
        if (result.ok) {
          var current = currentEntry();
          if (current) {
            current.likedByMe = Boolean(result.liked);
            current.likeCount = Math.max(0, Math.floor(Number(result.likeCount) || 0));
          }
          self.leaderboardRemote.online = true;
          self.leaderboardRemote.lastError = null;
          self.saveLeaderboardRemoteData();
          return result;
        }
        rollback();
        if (result.reason === "network") {
          self.leaderboardRemote.online = false;
          self.leaderboardRemote.lastError = "network";
        }
        self.saveLeaderboardRemoteData();
        return result;
      }, function () {
        delete self._plazaLikeInFlight[key];
        rollback();
        self.leaderboardRemote.online = false;
        self.leaderboardRemote.lastError = "network";
        self.saveLeaderboardRemoteData();
        return { ok: false, reason: "network" };
      });
    };

    Game.prototype.getPlazaComments = function (dayKey, targetId, options) {
      ensure(this);
      if (!this.isLeaderboardRemote()) { return Promise.resolve({ ok: false, reason: "mock" }); }
      options = options || {};
      var state = this.leaderboardRemote;
      var day = dayKey || (state.plaza && state.plaza.dayKey) || "";
      var client = api.createRemoteClient({ endpoint: state.endpoint, fetchImpl: root.fetch, timeoutMs: lb.remote.timeoutMs });
      return client.plazaComments({
        day: day, playerId: targetId, includeHidden: Boolean(options.includeHidden), adminToken: options.adminToken
      }).then(function (result) {
        if (result.ok) {
          var comments = Array.isArray(result.comments) ? result.comments.map(function (comment) {
            return {
              id: Math.max(0, Math.floor(Number(comment.id) || 0)),
              authorId: String(comment.authorId || ""),
              name: Economy.sanitizeNickname(comment.name) || "指挥官",
              content: String(comment.content || ""),
              createdAt: Number(comment.createdAt) || 0,
              hidden: Boolean(comment.hidden)
            };
          }) : [];
          return {
            ok: true, dayKey: String(result.dayKey || day), targetId: String(targetId || ""),
            comments: comments, total: Math.max(0, Math.floor(Number(result.total) || 0))
          };
        }
        return result;
      }).catch(function () { return { ok: false, reason: "network" }; });
    };

    function updatePlazaCommentCount(game, dayKey, targetId, count) {
      var plaza = game.leaderboardRemote.plaza;
      if (!plaza || plaza.dayKey !== dayKey) { return; }
      var entry = plaza.entries.find(function (item) { return item.id === targetId; });
      if (!entry) { return; }
      entry.commentCount = Math.max(0, Math.floor(Number(count) || 0));
      game.saveLeaderboardRemoteData();
    }

    Game.prototype.postPlazaComment = function (payload) {
      ensure(this);
      if (!this.isLeaderboardRemote()) { return Promise.resolve({ ok: false, reason: "mock" }); }
      payload = payload || {};
      var state = this.leaderboardRemote;
      var profile = this.economyData.profile;
      var dayKey = String(payload.dayKey || (state.plaza && state.plaza.dayKey) || "");
      var targetId = String(payload.targetId || "");
      var client = api.createRemoteClient({ endpoint: state.endpoint, fetchImpl: root.fetch, timeoutMs: lb.remote.timeoutMs });
      var self = this;
      return client.comment({
        playerId: profile.playerId, nickname: profile.nickname,
        dayKey: dayKey, targetId: targetId, content: payload.content
      }).then(function (result) {
        if (result.ok) {
          updatePlazaCommentCount(self, dayKey, targetId, result.commentCount);
          state.online = true;
          state.lastError = null;
        }
        return result;
      }).catch(function () { return { ok: false, reason: "network" }; });
    };

    Game.prototype.deletePlazaComment = function (payload) {
      ensure(this);
      if (!this.isLeaderboardRemote()) { return Promise.resolve({ ok: false, reason: "mock" }); }
      payload = payload || {};
      var state = this.leaderboardRemote;
      var profile = this.economyData.profile;
      var client = api.createRemoteClient({ endpoint: state.endpoint, fetchImpl: root.fetch, timeoutMs: lb.remote.timeoutMs });
      var self = this;
      return client.deleteComment({ playerId: profile.playerId, commentId: payload.commentId }).then(function (result) {
        if (result.ok) {
          updatePlazaCommentCount(self, result.dayKey, result.targetId, result.commentCount);
          state.online = true;
          state.lastError = null;
        }
        return result;
      }).catch(function () { return { ok: false, reason: "network" }; });
    };

    Game.prototype.verifyPlazaAdmin = function (token) {
      ensure(this);
      if (!this.isLeaderboardRemote()) { return Promise.resolve({ ok: false, reason: "mock" }); }
      var client = api.createRemoteClient({ endpoint: this.leaderboardRemote.endpoint, fetchImpl: root.fetch, timeoutMs: lb.remote.timeoutMs });
      return client.adminVerify(token).then(function (result) {
        return result.ok ? result : { ok: false, reason: result.reason || "network", status: result.status };
      }, function () { return { ok: false, reason: "network" }; });
    };

    Game.prototype.adminModeratePlazaComment = function (token, payload) {
      ensure(this);
      if (!this.isLeaderboardRemote()) { return Promise.resolve({ ok: false, reason: "mock" }); }
      payload = payload || {};
      var state = this.leaderboardRemote;
      var client = api.createRemoteClient({ endpoint: state.endpoint, fetchImpl: root.fetch, timeoutMs: lb.remote.timeoutMs });
      var self = this;
      return client.adminComment(token, { action: payload.action, commentId: payload.commentId }).then(function (result) {
        if (result.ok) { updatePlazaCommentCount(self, result.dayKey, result.targetId, result.commentCount); }
        return result;
      }).catch(function () { return { ok: false, reason: "network" }; });
    };

    Game.prototype.adminManagePlazaAnnouncement = function (token, payload) {
      ensure(this);
      if (!this.isLeaderboardRemote()) { return Promise.resolve({ ok: false, reason: "mock" }); }
      var client = api.createRemoteClient({ endpoint: this.leaderboardRemote.endpoint, fetchImpl: root.fetch, timeoutMs: lb.remote.timeoutMs });
      return client.adminAnnouncement(token, payload || {}).then(function (result) {
        return result;
      }, function () { return { ok: false, reason: "network" }; });
    };

    Game.prototype.pollLeaderboard = function (now, force) {
      ensure(this);
      if (!syncEndpointState(this)) { return null; }
      var current = nowMs(now);
      if (!force && this._leaderboardLastPollAt && current >= this._leaderboardLastPollAt &&
          current - this._leaderboardLastPollAt < lb.pollIntervalMs) { return null; }
      this._leaderboardLastPollAt = current;
      var result = this.refreshLeaderboard({ now: current });
      this.refreshPlaza({ now: current });
      return result;
    };

    Game.prototype.submitLeaderboardScore = function (modeId, score, now, level) {
      if (!this.isLeaderboardRemote()) { return originalSubmit.apply(this, arguments); }
      ensure(this);
      var current = nowMs(now);
      if (modeId !== lb.mode) { return Promise.resolve({ ok: false, reason: "mode" }); }
      var value = Math.floor(Number(score) || 0);
      if (value < 0 || value > lb.maxScore) { return Promise.resolve({ ok: false, reason: "score" }); }
      var state = this.leaderboardRemote;
      if (state.lastSubmitAt && current >= state.lastSubmitAt && current - state.lastSubmitAt < lb.submitCooldownMs) {
        return Promise.resolve({ ok: false, reason: "rate", nextAt: state.lastSubmitAt + lb.submitCooldownMs });
      }
      if (this._leaderboardSubmitInFlight) { return Promise.resolve({ ok: false, reason: "pending" }); }
      this._leaderboardSubmitInFlight = true;
      var self = this;
      var profile = this.economyData.profile;
      var client = api.createRemoteClient({ endpoint: state.endpoint, fetchImpl: root.fetch, timeoutMs: lb.remote.timeoutMs });
      var payload = { playerId: profile.playerId, nickname: profile.nickname, score: value, mode: modeId };
      var reportedLevel = Math.floor(Number(level));
      if (Number.isFinite(reportedLevel) && reportedLevel > 0 && reportedLevel <= 1000000) {
        payload.level = reportedLevel;
      }
      return client.submit(payload).then(function (result) {
        if (result.ok) {
          state.lastSubmitAt = current;
          state.dayKey = result.dayKey || state.dayKey;
          state.me = {
            rank: result.rank, dayKey: state.dayKey,
            entry: {
              id: profile.playerId, name: result.nickname || profile.nickname,
              score: result.score, level: Number(result.level) || 0,
              updatedAt: result.updatedAt, rank: result.rank
            }
          };
          state.online = true;
          state.lastError = null;
          self.saveLeaderboardRemoteData();
          return self.refreshLeaderboard({ now: current, force: true }).then(function () { return result; });
        }
        if (result.reason === "rate" && result.retryAt) {
          state.lastSubmitAt = Number(result.retryAt) - lb.submitCooldownMs;
        }
        if (result.reason === "network") {
          state.online = false;
          state.lastError = "network";
          self.saveLeaderboardRemoteData();
        }
        return result;
      }).catch(function () {
        return { ok: false, reason: "network" };
      }).then(function (result) {
        self._leaderboardSubmitInFlight = false;
        return result;
      }, function () {
        self._leaderboardSubmitInFlight = false;
        return { ok: false, reason: "network" };
      });
    };

    function applyPerks(game, reward) {
      var nextDay = Economy.nextDateKey(reward.day);
      [game.leaderboardRemote, game.leaderboardMock].forEach(function (holder) {
        if (!holder) { return; }
        if (!holder.perks) { holder.perks = {}; }
        if (reward.effect === "shopFullUnlock") { holder.perks.shopFullUnlockDate = nextDay; }
        else if (reward.effect && reward.effect.indexOf("purchaseCards") === 0) {
          holder.perks.purchaseCards = { date: nextDay, remaining: Number(reward.effect.replace("purchaseCards", "")) || 0 };
        } else if (reward.effect === "frenzyNextBattle") { holder.perks.frenzyNextBattleDate = nextDay; }
      });
    }

    Game.prototype.claimLeaderboardReward = function (now, dayKey) {
      if (!this.isLeaderboardRemote()) { return originalClaim.apply(this, arguments); }
      ensure(this);
      var current = nowMs(now);
      var state = this.leaderboardRemote;
      if (dayKey && state.claimedDays && state.claimedDays[dayKey]) { return Promise.resolve({ ok: false, reason: "claimed" }); }
      var self = this;
      var client = api.createRemoteClient({ endpoint: state.endpoint, fetchImpl: root.fetch, timeoutMs: lb.remote.timeoutMs });
      return client.claim({ playerId: this.economyData.profile.playerId, dayKey: dayKey }).then(function (result) {
        if (!result.ok) {
          if (result.reason === "network") {
            state.online = false;
            state.lastError = "network";
            self.saveLeaderboardRemoteData();
          }
          return result;
        }
        var day = String(result.day || "");
        state.claimedDays = state.claimedDays || {};
        if (state.claimedDays[day]) { return { ok: false, reason: "claimed" }; }
        state.claimedDays[day] = {
          parts: Number(result.parts) || 0, effect: result.effect || null,
          label: result.label || "", rank: result.rank, claimedAt: current
        };
        state.pendingRewards = (state.pendingRewards || []).filter(function (reward) { return reward.day !== day; });
        var parts = Number(result.parts) || 0;
        self.parts += parts;
        if (self.saveParts) { self.saveParts(); }
        applyPerks(self, { day: day, effect: result.effect || null });
        self.saveLeaderboardRemoteData();
        if (self.saveLeaderboardMockData) { self.saveLeaderboardMockData(); }
        self.refreshLeaderboard({ now: current, force: true });
        return { ok: true, parts: parts, effect: result.effect || null, label: result.label || "", rank: result.rank, day: day };
      }).catch(function () {
        return { ok: false, reason: "network" };
      });
    };

    Game.prototype.saveLeaderboardNickname = function (name) {
      ensure(this);
      var nickname = Economy.sanitizeNickname(name);
      if (!nickname) { return { ok: false, reason: "empty" }; }
      this.economyData.profile.nickname = nickname;
      if (this.saveEconomyData) { this.saveEconomyData(); }
      var state = this.leaderboardRemote;
      if (state && state.me && state.me.entry) { state.me.entry.name = nickname; }
      if (state && state.plaza && Array.isArray(state.plaza.entries)) {
        state.plaza.entries.forEach(function (entry) {
          if (entry.id === this.economyData.profile.playerId) { entry.name = nickname; }
        }, this);
      }
      if (!this.isLeaderboardRemote()) {
        if (this.leaderboardMock && Array.isArray(this.leaderboardMock.entries)) {
          this.leaderboardMock.entries.forEach(function (entry) {
            if (entry.id === this.economyData.profile.playerId) { entry.name = nickname; }
          }, this);
          if (this.saveLeaderboardMockData) { this.saveLeaderboardMockData(); }
        }
        return { ok: true, nickname: nickname };
      }
      var self = this;
      var client = api.createRemoteClient({ endpoint: state.endpoint, fetchImpl: root.fetch, timeoutMs: lb.remote.timeoutMs });
      return client.profile({ playerId: this.economyData.profile.playerId, nickname: nickname }).then(function (result) {
        if (result.ok) {
          state.online = true;
          state.lastError = null;
          self.saveLeaderboardRemoteData();
          self.refreshLeaderboard({ force: true });
          if (state.plaza) { self.refreshPlaza({ force: true }); }
          return { ok: true, nickname: result.nickname || nickname };
        }
        return { ok: false, reason: result.reason || "network", nickname: nickname, localSaved: true };
      }).catch(function () {
        return { ok: false, reason: "network", nickname: nickname, localSaved: true };
      });
    };

    Game.prototype.update = function () {
      originalUpdate.apply(this, arguments);
      if (this.isLeaderboardRemote && this.isLeaderboardRemote()) { this.pollLeaderboard(); }
    };
  }
}(typeof window !== "undefined" ? window : globalThis));
