// 2D 引擎的按需加载器。
//
// 为什么要有它：落地页（index.html）的主按钮是 2D「单打模式」（2026-12-18 用户拍板先玩 2D），
// 但 3D 空间入口是 <a href="mode3d.html">，看 3D 的人不该为 2D 付下载。
// 2D 引擎的脚本仍然只在玩家真的点 2D 按钮时才拉——
// 以前它们全是 defer 加载，等于每个来看 3D 的人先替 2D 付一次下载与解析。
// 现在：HTML 只引这一个文件（约 3 KB），玩家一碰 2D 的按钮才把引擎拉下来，
// 拉完自动重放那次点击——对他来说只是「点了之后多等半秒」。
//
// 约定：
// - FILES 的顺序就是 index.html 以前的加载顺序，**不能重排**
//   （`field-skills.js` 必须在 `game.js` 之后，它往 Game.prototype 上挂方法）。
// - 版本号：动态插入的 <script> 拿不到 HTML 里的 ?v=，所以下面 VERSIONS 那张表
//   由 tools/stamp-versions.js 按内容哈希生成，**不要手改**。
// - 引擎启动入口是 main.js 里的 window.__steel2dBoot（main.js 原来是个立即执行的 IIFE，
//   现在包成函数，等脚本全部到位再调用）。
(function () {
  "use strict";

  // 顺序 = 旧 index.html 的脚本顺序。
  var FILES = [
    "js/config.js",
    "js/rework-config.js",
    "js/rework-rules.js",
    "js/view.js",
    "js/tank-prerender-atlas.js",
    "js/tank-prerender.js",
    "js/native25d-atlas.js",
    "js/native25d.js",
    "js/quality.js",
    "js/audio.js",
    "js/input.js",
    "js/collision.js",
    "js/entities.js",
    "js/cinematic.js",
    "js/map.js",
    "js/siege-citadel.js",
    "js/battlefield.js",
    "js/ai.js",
    "js/effects.js",
    "js/game.js",
    "js/shop.js",
    "js/result.js",
    "js/boss.js",
    "js/multiplayer.js",
    "js/field-skills.js",
    "js/rework-traps.js",
    "js/scene-art.js",
    "js/tank-art.js",
    "js/trap-art.js",
    "js/trap-art-m25.js",
    "js/siege-art.js",
    "js/rework-economy.js",
    "js/rework-evolution.js",
    "js/rework-leaderboard.js",
    "js/main.js"
  ];

  // @generated-begin 由 tools/stamp-versions.js 写入（内容哈希），不要手改
  var VERSIONS = {
    "js/config.js": "de0f7421",
    "js/rework-config.js": "3325359a",
    "js/rework-rules.js": "ed7b8fc0",
    "js/view.js": "c180d8b1",
    "js/tank-prerender-atlas.js": "267143a1",
    "js/tank-prerender.js": "2c901de6",
    "js/native25d-atlas.js": "d9334705",
    "js/native25d.js": "2b80fa6f",
    "js/quality.js": "0707f36d",
    "js/audio.js": "b2026ae7",
    "js/input.js": "c62cf2b6",
    "js/collision.js": "f535e4cc",
    "js/entities.js": "165768af",
    "js/cinematic.js": "d1665e54",
    "js/map.js": "01adc15d",
    "js/siege-citadel.js": "395151c7",
    "js/battlefield.js": "a680ca92",
    "js/ai.js": "7caa7df0",
    "js/effects.js": "c2ad9c70",
    "js/game.js": "1c5f62a9",
    "js/shop.js": "2951f184",
    "js/result.js": "060f9a10",
    "js/boss.js": "e49d1d58",
    "js/multiplayer.js": "61cd2c98",
    "js/field-skills.js": "c0e3d363",
    "js/rework-traps.js": "8ceb82d1",
    "js/scene-art.js": "ace2a605",
    "js/tank-art.js": "f56f2520",
    "js/trap-art.js": "1c45ff23",
    "js/trap-art-m25.js": "72c3c90b",
    "js/siege-art.js": "3a045c16",
    "js/rework-economy.js": "2fe0b769",
    "js/rework-evolution.js": "61447216",
    "js/rework-leaderboard.js": "0089ce88",
    "js/main.js": "8a432abd"
  };
  // @generated-end

  // 精灵图：以前写在 index.html 的 <link rel=preload> 里，等于替没玩 2D 的人先下一遍。
  // 现在跟引擎一起、在真正要玩的时候才注入（和脚本并行拉，不拖慢启动）。
  // 每个资源只留一个 URL——以前过场图在 preload / cinematic.js / game.js 里是三个不同地址，
  // 同一张 60 KB 的图最多下三遍。
  var PRELOAD_IMAGES = [
    "assets/images/cinematic/helicopter-body.png",
    "assets/images/tanks/player-hull.png",
    "assets/images/tanks/player-turret.png",
    "assets/images/tanks/enemy-hull.png",
    "assets/images/tanks/enemy-turret.png",
    "assets/images/tanks/future-tech-hull.png",
    "assets/images/tanks/future-tech-turret.png",
    "assets/images/tanks/silver-tank-hull.png",
    "assets/images/tanks/silver-tank-turret.png",
    "assets/images/tanks/lava-core-hull.png",
    "assets/images/tanks/lava-core-turret.png"
  ];

  var state = { loaded: false, loading: null, booted: false, replaying: false, pending: null };
  var shell = document.querySelector(".game-shell");
  var statusEl = document.getElementById("statusText");

  function setStatus(text) {
    if (statusEl) { statusEl.textContent = text; }
  }

  function setEnginePhase(phase) {
    if (shell) { shell.dataset.engine = phase; }
  }

  function versioned(src) {
    var version = VERSIONS[src];
    return version ? src + "?v=" + version : src;
  }

  function load() {
    if (state.loaded) { return Promise.resolve(); }
    if (state.loading) { return state.loading; }
    setEnginePhase("loading");
    setStatus("正在载入战场…");
    PRELOAD_IMAGES.forEach(function (href) {
      var link = document.createElement("link");
      link.rel = "preload";
      link.as = "image";
      link.href = href;
      document.head.appendChild(link);
    });
    state.loading = new Promise(function (resolve, reject) {
      var remaining = FILES.length;
      var settled = false;
      var finish = function () {
        if (settled) { return; }
        settled = true;
        if (typeof window.__steel2dBoot === "function" && !state.booted) {
          state.booted = true;
          window.__steel2dBoot();
        }
        state.loaded = true;
        setEnginePhase("live");
        resolve();
      };
      FILES.forEach(function (src) {
        var script = document.createElement("script");
        script.src = versioned(src);
        // 动态插入的脚本设 async=false 表示「按插入顺序执行」，这样既并行下载又不乱序。
        script.async = false;
        script.onload = function () {
          remaining -= 1;
          if (remaining === 0) { finish(); }
        };
        script.onerror = function () {
          if (settled) { return; }
          settled = true;
          reject(new Error("2D 引擎脚本加载失败：" + src));
        };
        document.body.appendChild(script);
      });
    }).catch(function (error) {
      state.loading = null;
      setEnginePhase("error");
      setStatus("载入失败，刷新页面重试");
      throw error;
    });
    return state.loading;
  }

  // 加载完成后重放玩家真正想点的那一下（第一下被拦下来，否则会点在还没挂上的监听器上）。
  function replay(target) {
    if (!target || !target.isConnected) { return; }
    state.replaying = true;
    try { target.click(); } finally { state.replaying = false; }
  }

  function isEngineEntry(target) {
    if (!target || !target.closest) { return false; }
    if (target.closest("a[href]")) { return false; }        // 3D 入口是链接，直接跳转，不加载 2D
    return Boolean(target.closest("button, [data-key]"));
  }

  document.addEventListener("pointerdown", function (event) {
    if (state.loaded || !isEngineEntry(event.target)) { return; }
    load().catch(function () {});
  }, true);

  document.addEventListener("click", function (event) {
    if (state.replaying || state.loaded) { return; }
    if (!isEngineEntry(event.target)) { return; }
    var target = event.target.closest("button, [data-key]");
    event.preventDefault();
    event.stopPropagation();
    state.pending = target;
    load().then(function () {
      var pending = state.pending;
      state.pending = null;
      replay(pending);
    }).catch(function () { state.pending = null; });
  }, true);

  window.__steel2d = {
    load: load,
    get loaded() { return state.loaded; },
    files: FILES.slice()
  };
}());
