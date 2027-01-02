(function () {
  "use strict";

  var TankGame = window.TankGame = window.TankGame || {};

  // Node 测试里 window=global，定时器不 unref 就会让进程测完不退出
  // （mortar-skill 等 2D 测试挂起过的根因；浏览器里 setTimeout 返回数字，
  // 没有 unref，此守卫自动跳过，行为不变）。与 multiplayer.js 心跳同款处理。
  function unrefTimer(timer) {
    if (timer && timer.unref) { timer.unref(); }
    return timer;
  }

  // 音量持久化（2026-12-12）：键 xpz-tank-volume，与 xpz-tank-parts 等同族。
  // 有的测试不 stub localStorage（如 cinematic-audio.test.js），全程守卫 undefined。
  var VOLUME_STORAGE_KEY = "xpz-tank-volume";
  function readStoredMusicVolume() {
    try {
      if (!window.localStorage) { return null; }
      var raw = window.localStorage.getItem(VOLUME_STORAGE_KEY);
      if (raw === null || raw === "") { return null; }
      var n = Math.round(Number(raw));
      if (!Number.isFinite(n)) { return null; }
      return Math.max(0, Math.min(100, n));
    } catch (error) { return null; }
  }
  function saveMusicVolume(volume) {
    try {
      if (window.localStorage) { window.localStorage.setItem(VOLUME_STORAGE_KEY, String(volume)); }
    } catch (error) { /* 隐私模式 / 存储满，忽略 */ }
  }

  // M5 能量罐拾取音：零资源的 WebAudio 混合音，和普通拾取（pickup.wav）分开。
  // 金属 clink 起音 → 上行晶体/玻璃音 → 电流尾音；连续击破时每颗升高一个半音。
  var ENERGY_PICKUP = {
    streakWindow: 2.4,
    maxStep: 8,
    clink: [
      { from: 1860, duration: 0.055, volume: 0.034, type: "triangle", attack: 0.002, offset: 0 },
      { from: 2775, duration: 0.075, volume: 0.022, type: "sine", attack: 0.002, offset: 0.003 },
      { from: 4150, duration: 0.06, volume: 0.014, type: "sine", attack: 0.002, offset: 0.007 }
    ],
    crystal: [
      { from: 540, to: 1120, duration: 0.16, volume: 0.09, type: "sine", attack: 0.012, offset: 0.006 },
      { from: 810, to: 1680, duration: 0.13, volume: 0.035, type: "triangle", attack: 0.01, offset: 0.018 }
    ]
  };

  function schedulePickupTone(context, destination, spec, startAt, ratio) {
    var start = startAt + spec.offset;
    var duration = spec.duration;
    var attack = Math.min(spec.attack || 0.008, duration * 0.45);
    var oscillator = context.createOscillator();
    var gain = context.createGain();
    oscillator.type = spec.type || "sine";
    oscillator.frequency.setValueAtTime(spec.from * ratio, start);
    if (spec.to && spec.to !== spec.from) {
      oscillator.frequency.exponentialRampToValueAtTime(spec.to * ratio, start + duration);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, spec.volume), start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain);
    gain.connect(destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
    return oscillator;
  }

  function schedulePickupNoise(context, destination, start, duration, frequency, volume) {
    if (!context.createBuffer || !context.createBufferSource || !context.sampleRate) { return false; }
    var frames = Math.max(1, Math.floor(context.sampleRate * duration));
    var buffer = context.createBuffer(1, frames, context.sampleRate);
    var data = buffer.getChannelData(0);
    var smooth = 0;
    for (var index = 0; index < frames; index += 1) {
      smooth = smooth * 0.32 + (Math.random() * 2 - 1) * 0.68;
      data[index] = smooth * (1 - index / frames);
    }
    var source = context.createBufferSource();
    source.buffer = buffer;
    var gain = context.createGain();
    var tail = source;
    if (context.createBiquadFilter) {
      var filter = context.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(frequency, start);
      if (filter.Q && filter.Q.setValueAtTime) { filter.Q.setValueAtTime(0.8, start); }
      source.connect(filter);
      tail = filter;
    }
    tail.connect(gain);
    gain.connect(destination);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.start(start);
    source.stop(start + duration + 0.01);
    return true;
  }

  function AudioSystem() {
    this.context = null;
    this.master = null;
    this.muted = false;
    this.music = null;
    this.musicPath = null;
    this.musicEnabled = true;
    var storedVolume = readStoredMusicVolume();
    this.musicVolume = storedVolume === null ? 70 : storedVolume;
    this.musicBlocked = false;
    // 媒体缓存号：改了 music/ 或 assets/audio/ 里的文件就把这个值换掉。
    // 2026-12-17：4 首 BGM 从 112 kbps 重编码到 96 kbps（10.41 → 8.91 MB）。
    // 2026-12-18：用户拍板「都要做」，4 首 BGM 从 112k 原件重编到 80 kbps（8.91 → 7.43 MiB）。
    // 2027-01-02：场景曲轮换——crisis-futureTech.mp3 内容换成场景3（同名换内容，必须升号），
    // 场景1 改名为 crisis-darkTunnel.mp3（新文件名本身无旧缓存）。
    this.releaseVersion = "20270102-scene3";
    this.soundEffects = {};
    this.failedSoundEffects = {};
    this.activeSoundEffects = [];
    this.maxSoundChannels = 16;
    this.burningSounds = [];
    this.cinematicSounds = [];
    this.prewarmScheduled = false;
    this.pooledCinematic = {};
    this.prefetchedMusic = {};
    this.preloadStarted = false;
    this.preloadProgress = { done: 0, total: 0 };
    this.energyPickupStreak = -1;
    this.energyPickupLastAt = -Infinity;
    this.lastEnergyPickupStep = -1;
  }

  AudioSystem.prototype.initialize = function () {
    this.initializeMusic();
    if (this.context) {
      if (this.context.state === "suspended" && this.context.resume) {
        try { this.context.resume(); } catch (error) {}
      }
      return;
    }
    var AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) { return; }
    try {
      this.context = new AudioContextClass();
      this.master = this.context.createGain();
      this.master.gain.value = this.muted ? 0 : 0.22;
      this.master.connect(this.context.destination);
    } catch (error) {
      this.context = null;
      this.master = null;
    }
    if (this.context && this.context.state === "suspended" && this.context.resume) {
      try { this.context.resume(); } catch (resumeError) {}
    }
  };

  AudioSystem.prototype.resolveMediaPath = function (path) {
    if (!path || !window.location || !/^https?:$/.test(window.location.protocol)) { return path; }
    return path + (path.indexOf("?") === -1 ? "?" : "&") + "v=" + this.releaseVersion;
  };

  AudioSystem.prototype.initializeSoundEffects = function (name) {
    var self = this;
    var configured = TankGame.Config.soundEffects || {};
    if (!name || !configured[name]) { return; }
    [name].forEach(function (effectName) {
      if (self.soundEffects[effectName] || self.failedSoundEffects[effectName] || !window.Audio) { return; }
      var sound = new window.Audio(self.resolveMediaPath(configured[effectName]));
      sound.preload = "auto";
      sound.volume = {
        begin: 0.62, again: 0.62, shoot: 0.55, defeat: 0.68,
        explode: 0.68, pickup: 0.62, pageTurn: 0.3, boostPickup: 0.62, hit: 0.56, victory: 0.68, burn: 0.22, trumpCardSlash: 0.72
      }[effectName] || 0.45;
      sound.addEventListener("error", function () {
        delete self.soundEffects[effectName];
        self.failedSoundEffects[effectName] = true;
      });
      self.soundEffects[effectName] = sound;
    });
  };

  AudioSystem.prototype.prewarmCriticalAssets = function () {
    var self = this;
    var names = ["begin", "again", "shoot", "hit", "explode", "boostPickup"];
    if (this.prewarmScheduled || !window.Audio) { return; }
    this.prewarmScheduled = true;
    names.forEach(function (name) { self.initializeSoundEffects(name); });
  };

  // 就绪判定：readyState >= 3（HAVE_FUTURE_DATA）才能不缓冲直接起播。
  // Node 测试桩没有 readyState，视为就绪，保持旧测试语义。
  AudioSystem.prototype.isSoundReady = function (sound) {
    if (!sound) { return false; }
    if (typeof sound.readyState !== "number") { return true; }
    return sound.readyState >= 3;
  };

  AudioSystem.prototype.poolCinematic = function (name) {
    var configured = TankGame.Config.cinematicSoundEffects || {};
    if (!configured[name]) { return null; }
    if (!this.pooledCinematic[name] && window.Audio) {
      var sound = new window.Audio(this.resolveMediaPath(configured[name]));
      sound.preload = "auto";
      this.pooledCinematic[name] = sound;
    }
    return this.pooledCinematic[name] || null;
  };

  // 菜单界面期间并行预加载「开战前一定会用到」的音效 + 过场音频（约 1.2 MB），onProgress 回调报进度。
  // 这里刻意**不**再预取音乐与 trumpCardSlash：落地页上绝大多数玩家点的是「开始游戏 → 3D」，
  // 以前菜单期会后台拉 4 首 BGM（约 10.5 MB）+ 6 MB 的打击音，等于替没发生的一局游戏付费。
  // 现在音乐按首取（第一次真正播放时才下载，播起来之后再空档预下其余首），
  // trumpCardSlash 由 play() 首次触发时按需初始化（第一次静默、之后正常，见 play()）。
  AudioSystem.prototype.preloadAllAssets = function (onProgress) {
    var self = this;
    if (this.preloadStarted || !window.Audio) { return; }
    this.preloadStarted = true;
    var names = Object.keys(TankGame.Config.soundEffects || {}).filter(function (name) {
      return name !== "trumpCardSlash";
    });
    var cinematicNames = Object.keys(TankGame.Config.cinematicSoundEffects || {});
    var total = names.length + cinematicNames.length;
    this.preloadProgress = { done: 0, total: total };
    var report = function () {
      self.preloadProgress.done += 1;
      if (onProgress) { onProgress(self.preloadProgress); }
    };
    var watch = function (sound) {
      if (!sound) { report(); return; }
      sound.addEventListener("canplay", report, { once: true });
      sound.addEventListener("error", report, { once: true });
    };
    names.forEach(function (name) { self.initializeSoundEffects(name); watch(self.soundEffects[name]); });
    cinematicNames.forEach(function (name) { watch(self.poolCinematic(name)); });
  };

  // 音乐按首取：在用的那首随场景按需下载；它**真的播起来之后**再把其余首预加载好
  // （由 initializeMusic 的 "playing" 监听触发）。菜单期不预下任何 BGM。
  // 省流量模式（navigator.connection.saveData）下连这一步也跳过。
  AudioSystem.prototype.prefetchMusicTracks = function () {
    var self = this;
    if (!window.Audio) { return; }
    var connection = window.navigator && window.navigator.connection;
    if (connection && connection.saveData) { return; }
    var paths = [TankGame.Config.backgroundMusic, TankGame.Config.challengeBackgroundMusic,
      TankGame.Config.shopBackgroundMusic, TankGame.Config.bossBackgroundMusic];
    // 场景专属曲（如未来科技「危机逼近」）也纳入按首预取。
    var environmentTracks = TankGame.Config.environmentBackgroundMusic || {};
    Object.keys(environmentTracks).forEach(function (environmentId) { paths.push(environmentTracks[environmentId]); });
    paths.forEach(function (path) {
      if (!path || path === self.musicPath || self.prefetchedMusic[path]) { return; }
      var probe = new window.Audio(self.resolveMediaPath(path));
      probe.preload = "auto";
      self.prefetchedMusic[path] = probe;
    });
  };

  AudioSystem.prototype.playLoaded = function (name, onFailure, maxDuration) {
    var self = this;
    var aliases = { enemyShoot: "shoot" };
    var source = this.soundEffects[aliases[name] || name];
    var instance;
    var promise;
    var durationTimer;
    if (!source || this.muted) { return false; }
    while (this.activeSoundEffects.length >= this.maxSoundChannels) {
      this.activeSoundEffects.shift().pause();
    }
    instance = source.cloneNode(true);
    instance.volume = source.volume;
    var staleTimer = null;
    instance.addEventListener("playing", function () {
      if (staleTimer) { window.clearTimeout(staleTimer); }
    }, { once: true });
    instance.addEventListener("ended", function () {
      var index = self.activeSoundEffects.indexOf(instance);
      if (index !== -1) { self.activeSoundEffects.splice(index, 1); }
      if (durationTimer) { window.clearTimeout(durationTimer); }
      if (staleTimer) { window.clearTimeout(staleTimer); }
    }, { once: true });
    this.activeSoundEffects.push(instance);
    try {
      promise = instance.play();
    } catch (error) {
      this.activeSoundEffects.splice(this.activeSoundEffects.indexOf(instance), 1);
      return false;
    }
    if (promise && promise.catch) {
      promise.catch(function () {
        var index = self.activeSoundEffects.indexOf(instance);
        if (index !== -1) { self.activeSoundEffects.splice(index, 1); }
        if (onFailure) { onFailure(); }
      });
    }
    if (maxDuration > 0) {
      durationTimer = unrefTimer(window.setTimeout(function () {
        instance.pause();
        var index = self.activeSoundEffects.indexOf(instance);
        if (index !== -1) { self.activeSoundEffects.splice(index, 1); }
      }, maxDuration));
    }
    // 时效截止：触发后 250ms 仍未真正起播（还在下载）就丢弃，
    // 绝不让"几秒前点的声音"在加载完成那一刻齐射。
    staleTimer = unrefTimer(window.setTimeout(function () {
      if (typeof instance.readyState !== "number" || instance.readyState >= 3) { return; }
      instance.pause();
      var index = self.activeSoundEffects.indexOf(instance);
      if (index !== -1) { self.activeSoundEffects.splice(index, 1); }
    }, 250));
    return true;
  };

  AudioSystem.prototype.startBurning = function () {
    var self = this;
    var sound;
    var stopTimer;
    if (this.muted) { return null; }
    if (this.soundEffects.burn) {
      sound = this.soundEffects.burn.cloneNode(true);
      sound.loop = true;
      sound.volume = this.soundEffects.burn.volume;
      sound.currentTime = 0;
      sound.play().catch(function () {});
      var handle = { sound: sound, stopTimer: null };
      this.burningSounds.push(handle);
      stopTimer = unrefTimer(window.setTimeout(function () { self.stopBurning(handle); }, 3250));
      handle.stopTimer = stopTimer;
      return handle;
    }
    if (!this.context || !this.master) { return null; }
    sound = { fallback: true, timers: [] };
    sound.timers.push(unrefTimer(window.setInterval(function () {
      self.tone(72 + Math.random() * 48, 0.08 + Math.random() * 0.08, "sawtooth", 0.018, 42);
    }, 155)));
    sound.timers.push(unrefTimer(window.setTimeout(function () { self.stopBurning(sound); }, 3250)));
    this.burningSounds.push(sound);
    return sound;
  };

  AudioSystem.prototype.stopBurning = function (handle) {
    var index;
    if (!handle) { return; }
    if (handle.stopTimer) { window.clearTimeout(handle.stopTimer); }
    if (handle.timers) {
      handle.timers.forEach(function (timer) {
        window.clearTimeout(timer);
        window.clearInterval(timer);
      });
    }
    if (handle.sound) {
      handle.sound.pause();
      handle.sound.currentTime = 0;
    }
    index = this.burningSounds.indexOf(handle);
    if (index !== -1) { this.burningSounds.splice(index, 1); }
  };

  AudioSystem.prototype.stopAllBurning = function () {
    var self = this;
    this.burningSounds.slice().forEach(function (handle) { self.stopBurning(handle); });
  };

  AudioSystem.prototype.initializeMusic = function () {
    var self = this;
    var desiredPath = this.musicPath || TankGame.Config.backgroundMusic;
    if (this.music || !window.Audio || !desiredPath) { return; }
    this.musicPath = desiredPath;
    this.music = new window.Audio(this.resolveMediaPath(desiredPath));
    this.music.loop = true;
    this.music.preload = "auto";
    this.music.volume = this.musicVolume / 100;
    this.music.addEventListener("playing", function () {
      self.musicBlocked = false;
      self.prefetchMusicTracks();
    });
    this.music.addEventListener("error", function () {
      self.musicBlocked = true;
    });
  };

  AudioSystem.prototype.startMusicFromGesture = function () {
    this.initialize();
    this.playMusic();
  };

  AudioSystem.prototype.setMusicTrack = function (path, restart) {
    var desiredPath = path || TankGame.Config.backgroundMusic;
    if (this.music && this.musicPath === desiredPath) {
      if (restart) { this.music.currentTime = 0; }
      this.playMusic();
      return;
    }
    if (this.music) {
      this.music.pause();
      this.music.currentTime = 0;
    }
    this.music = null;
    this.musicPath = desiredPath;
    this.initializeMusic();
    this.playMusic();
  };

  AudioSystem.prototype.startCinematicAudio = function () {
    var self = this;
    var configured = TankGame.Config.cinematicSoundEffects || {};
    var volumes = { rotor: 0.58, pilot: 0.74 };
    this.stopCinematicAudio();
    if (!window.Audio) { return; }
    Object.keys(configured).forEach(function (name) {
      var sound = self.poolCinematic(name);
      if (!sound) { return; }
      var playPromise;
      sound.loop = true;
      sound.preload = "auto";
      sound.currentTime = 0;
      sound.cinematicVolume = volumes[name] || 0.6;
      sound.volume = self.muted ? 0 : sound.cinematicVolume;
      self.cinematicSounds.push(sound);
      playPromise = sound.play();
      if (playPromise && playPromise.catch) { playPromise.catch(function () {}); }
    });
  };

  AudioSystem.prototype.stopCinematicAudio = function () {
    this.cinematicSounds.forEach(function (sound) {
      sound.pause();
      sound.currentTime = 0;
    });
    this.cinematicSounds = [];
  };

  AudioSystem.prototype.setMusicVolume = function (value) {
    var numericValue = Number(value);
    this.musicVolume = Math.max(0, Math.min(100, Number.isFinite(numericValue) ? Math.round(numericValue) : 70));
    saveMusicVolume(this.musicVolume);
    this.initializeMusic();
    if (this.music) { this.music.volume = this.musicVolume / 100; }
    if (this.musicVolume > 0) {
      this.musicEnabled = true;
      this.playMusic();
    } else if (this.music) {
      this.musicEnabled = false;
      this.music.pause();
    }
    return this.musicVolume;
  };

  AudioSystem.prototype.getMusicVolume = function () {
    return this.musicVolume;
  };

  AudioSystem.prototype.playMusic = function () {
    var self = this;
    var playPromise;
    if (!this.musicEnabled || this.musicVolume <= 0) { return; }
    this.initializeMusic();
    if (!this.music) { return; }
    try {
      playPromise = this.music.play();
    } catch (error) {
      this.musicBlocked = true;
      return;
    }
    if (playPromise && playPromise.then) {
      playPromise.then(function () {
        self.musicBlocked = false;
      }).catch(function () {
        self.musicBlocked = true;
      });
    }
  };

  AudioSystem.prototype.setMusicEnabled = function (enabled) {
    this.musicEnabled = enabled;
    if (enabled) {
      this.playMusic();
    } else if (this.music) {
      this.music.pause();
    }
  };

  AudioSystem.prototype.toggleMusic = function () {
    this.setMusicEnabled(!this.musicEnabled);
    return this.musicEnabled;
  };

  AudioSystem.prototype.setMuted = function (muted) {
    this.muted = muted;
    if (this.master && this.context) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.22, this.context.currentTime, 0.03);
    }
    if (muted) {
      this.activeSoundEffects.forEach(function (sound) { sound.pause(); });
      this.activeSoundEffects = [];
      this.stopAllBurning();
    }
    this.cinematicSounds.forEach(function (sound) {
      sound.volume = muted ? 0 : sound.cinematicVolume;
    });
  };

  AudioSystem.prototype.toggleMuted = function () {
    this.setMuted(!this.muted);
    return this.muted;
  };

  AudioSystem.prototype.tone = function (frequency, duration, type, volume, slide) {
    if (!this.context || !this.master || this.muted) { return; }
    var now = this.context.currentTime;
    var oscillator = this.context.createOscillator();
    var gain = this.context.createGain();
    oscillator.type = type || "square";
    oscillator.frequency.setValueAtTime(frequency, now);
    if (slide) { oscillator.frequency.exponentialRampToValueAtTime(Math.max(30, slide), now + duration); }
    gain.gain.setValueAtTime(volume || 0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    oscillator.connect(gain);
    gain.connect(this.master);
    oscillator.start(now);
    oscillator.stop(now + duration);
  };

  AudioSystem.prototype.resetEnergyPickupStreak = function () {
    this.energyPickupStreak = -1;
    this.energyPickupLastAt = -Infinity;
    this.lastEnergyPickupStep = -1;
  };

  // 能量罐专用拾取音。nowOverride 仅用于确定性测试；浏览器不传，取 AudioContext 时钟。
  AudioSystem.prototype.playEnergyCanPickup = function (nowOverride) {
    var context = this.context;
    if (this.muted || !context || !this.master || context.state === "closed" ||
        !context.createOscillator || !context.createGain) { return false; }
    if (context.state === "suspended" && context.resume) {
      try { context.resume(); } catch (error) { /* 等用户下一次手势 */ }
    }
    var now = typeof nowOverride === "number" && isFinite(nowOverride) ? nowOverride :
      (typeof context.currentTime === "number" ? context.currentTime : 0);
    var continuous = now >= this.energyPickupLastAt && now - this.energyPickupLastAt <= ENERGY_PICKUP.streakWindow;
    var step = continuous ? Math.min(ENERGY_PICKUP.maxStep, Math.max(0, this.energyPickupStreak + 1)) : 0;
    this.energyPickupStreak = step;
    this.energyPickupLastAt = now;
    this.lastEnergyPickupStep = step;
    var ratio = Math.pow(2, step / 12);
    try {
      ENERGY_PICKUP.clink.forEach(function (spec) { schedulePickupTone(context, this.master, spec, now, ratio); }, this);
      ENERGY_PICKUP.crystal.forEach(function (spec) { schedulePickupTone(context, this.master, spec, now, ratio); }, this);
      schedulePickupTone(context, this.master,
        { from: 160, to: 58, duration: 0.2, volume: 0.022, type: "sawtooth", attack: 0.02, offset: 0.055 }, now, ratio);
      schedulePickupNoise(context, this.master, now + 0.04, 0.14, 4200 * ratio, 0.025);
    } catch (error) {
      return false;
    }
    return true;
  };

  AudioSystem.prototype.play = function (name) {
    var self = this;
    var aliases = { enemyShoot: "shoot" };
    var key = aliases[name] || name;
    var configured = TankGame.Config.soundEffects || {};
    this.initializeSoundEffects(key);
    if (configured[key]) {
      // 有文件的音效：下载完成才播；过期即丢弃并静默——
      // 不放合成备用音，也绝不补放迟到的 WAV（齐射炸耳的根因）。
      if (this.muted) { return; }
      if (!this.isSoundReady(this.soundEffects[key])) { return; }
      this.playLoaded(name, null, name === "trumpCardSlash" ? 1000 : 0);
      return;
    }
    // 没有文件的音效（count / go / levelClear），合成音就是主音，保留。
    if (name === "count") { this.tone(330, 0.12, "square", 0.07, 300); }
    if (name === "go") { this.tone(660, 0.25, "square", 0.1, 900); }
    if (name === "levelClear") { this.tone(392, 0.14, "triangle", 0.08, 523); window.setTimeout(function () { self.tone(523, 0.2, "triangle", 0.08, 659); }, 130); }
  };

  AudioSystem.prototype.playPageTurnTone = function () {
    var self = this;
    var playTone = function () {
      if (!self.context || !self.master || self.muted || self.context.state === "closed") { return; }
      // Schedule the first oscillator immediately. Waiting for resume()'s
      // promise loses the user-gesture window in file:// browser sessions.
      self.tone(520, 0.075, "triangle", 0.095, 700);
      window.setTimeout(function () {
        if (!self.muted && self.context && self.context.state !== "closed") {
          self.tone(700, 0.095, "triangle", 0.075, 900);
        }
      }, 42);
    };
    if (!this.context || !this.master || this.muted) { return false; }
    if (this.context.state === "suspended" && this.context.resume) {
      try {
        // Resume is still requested in the gesture, but the tone is queued
        // before its promise settles so local-file playback remains audible.
        this.context.resume();
      } catch (error) {}
    }
    playTone();
    return true;
  };

  AudioSystem.prototype.playPageTurn = function () {
    var source;
    var promise;
    var tonePlayed;
    if (this.muted) { return false; }

    // Keep context creation/resume inside the page-turn user gesture. This is
    // important when the game is opened directly through file://.
    this.initialize();
    // A second resume call is intentional. In Chromium, the first call can
    // happen while the help panel is opening and finish after the click
    // handler. Calling it again here keeps this exact gesture associated with
    // the audio context used for the page-turn cue.
    if (this.context && this.context.state === "suspended" && this.context.resume) {
      try { this.context.resume(); } catch (error) {}
    }
    // Start the fallback tone first, synchronously. A local audio element can
    // be present but still be blocked or unloaded when index.html is opened
    // directly from disk.
    tonePlayed = this.playPageTurnTone();
    this.initializeSoundEffects("pageTurn");
    source = this.soundEffects.pageTurn;

    // The Web Audio cue above is the guaranteed cue. The WAV is an optional
    // richer layer and must never be allowed to replace or delay it.
    if (source) {
      try {
        source.pause();
        source.currentTime = 0;
        source.volume = Math.max(source.volume || 0, 0.42);
        promise = source.play();
        if (promise && promise.catch) { promise.catch(function () {}); }
      } catch (error) {
        // The Web Audio cue already played, so an element failure is harmless.
      }
    }
    return Boolean(tonePlayed || source);
  };
  AudioSystem.prototype.playBurning = function () {
    this.initializeSoundEffects("burn");
    return this.startBurning();
  };

  AudioSystem.prototype.stopBurningSound = function (sound) {
    this.stopBurning(sound);
  };


  TankGame.Audio = new AudioSystem();
}());
