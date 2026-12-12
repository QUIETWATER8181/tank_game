"use strict";

// 音量持久化回归测试（2026-12-12）：setMusicVolume 落盘 xpz-tank-volume，
// 重新加载模块（模拟刷新）读回；坏值/空值回退默认 70。
// 桩样式与 cinematic-audio.test.js 一致（FakeAudio），但这里的 localStorage 是可读写的。

var assert = require("assert");
var path = require("path");

global.window = global;

var store = {};
global.localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem: function (k, v) { store[k] = String(v); },
  removeItem: function (k) { delete store[k]; }
};

function FakeAudio(source) {
  this.src = source;
  this.loop = false;
  this.preload = "";
  this.volume = 1;
  this.currentTime = 0;
  this.paused = true;
}
FakeAudio.prototype.addEventListener = function () {};
FakeAudio.prototype.play = function () { this.paused = false; return Promise.resolve(); };
FakeAudio.prototype.pause = function () { this.paused = true; };
FakeAudio.prototype.cloneNode = function () {
  var clone = new FakeAudio(this.src);
  clone.volume = this.volume;
  return clone;
};
global.Audio = FakeAudio;

var root = path.resolve(__dirname, "..");
require(path.join(root, "js", "config.js"));
var audioPath = path.join(root, "js", "audio.js");

function reloadAudio() {
  delete require.cache[require.resolve(audioPath)];
  require(audioPath);
}

require(audioPath);

// 1) 空存储 → 默认 70
assert.strictEqual(TankGame.Audio.getMusicVolume(), 70, "空存储应默认 70");

// 2) 调整音量 → 立即落盘
assert.strictEqual(TankGame.Audio.setMusicVolume(42), 42);
assert.strictEqual(store["xpz-tank-volume"], "42", "setMusicVolume 应写入 xpz-tank-volume");

// 3) 重新加载模块（模拟刷新）→ 读回 42
reloadAudio();
assert.strictEqual(TankGame.Audio.getMusicVolume(), 42, "刷新后应读回存储的音量");

// 4) 越界值钳制到 100，并落盘
assert.strictEqual(TankGame.Audio.setMusicVolume(150), 100);
assert.strictEqual(store["xpz-tank-volume"], "100");

// 5) 存储里是坏值 → 回退默认 70，不抛错
store["xpz-tank-volume"] = "abc";
reloadAudio();
assert.strictEqual(TankGame.Audio.getMusicVolume(), 70, "坏值应回退 70");

// 6) 空字符串视为无值
store["xpz-tank-volume"] = "";
reloadAudio();
assert.strictEqual(TankGame.Audio.getMusicVolume(), 70, "空串应视为无值");

// 7) localStorage 完全不可用（隐私模式等）→ 不抛错，正常用默认值
var saved = global.localStorage;
global.localStorage = undefined;
reloadAudio();
assert.strictEqual(TankGame.Audio.getMusicVolume(), 70, "无 localStorage 应用默认值");
assert.strictEqual(TankGame.Audio.setMusicVolume(55), 55, "无 localStorage 时 setMusicVolume 不应抛错");
global.localStorage = saved;

console.log("Volume persistence tests: PASS");