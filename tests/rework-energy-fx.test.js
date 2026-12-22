"use strict";

// M5 能量罐表现与音效：不依赖浏览器的纯绘制/合成单测。
var assert = require("assert");
var path = require("path");

global.window = global;
global.Image = function () { this.onload = null; this.onerror = null; };
global.localStorage = {
  _data: Object.create(null),
  getItem: function (key) { return this._data[key] || null; },
  setItem: function (key, value) { this._data[key] = String(value); }
};

var root = path.resolve(__dirname, "..");
["config", "rework-config", "rework-rules", "view", "audio", "collision", "entities", "map", "ai", "effects"].forEach(function (name) {
  require(path.join(root, "js", name + ".js"));
});
require(path.join(root, "js", "game.js"));
require(path.join(root, "js", "shop.js"));
require(path.join(root, "js", "result.js"));
require(path.join(root, "js", "boss.js"));
require(path.join(root, "js", "field-skills.js"));
require(path.join(root, "js", "rework-traps.js"));

function gradientStub(calls, name) {
  var gradient = { stops: [], addColorStop: function (offset, color) { gradient.stops.push({ offset: offset, color: color }); } };
  calls.push({ name: name, args: [], gradient: gradient });
  return gradient;
}

function makeDrawingContext() {
  var target = {
    calls: [],
    canvas: { width: 1440, height: 900 },
    fillStyle: "#000",
    strokeStyle: "#000",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    shadowColor: "transparent",
    shadowBlur: 0,
    font: "10px sans-serif"
  };
  ["beginPath", "closePath", "moveTo", "lineTo", "quadraticCurveTo", "arc", "ellipse", "rect",
    "fill", "stroke", "fillRect", "strokeRect", "clip", "save", "restore", "translate", "scale", "rotate",
    "setTransform", "resetTransform"].forEach(function (name) {
    target[name] = function () { target.calls.push({ name: name, args: Array.prototype.slice.call(arguments) }); };
  });
  target.createLinearGradient = function () { return gradientStub(target.calls, "createLinearGradient"); };
  target.createRadialGradient = function () { return gradientStub(target.calls, "createRadialGradient"); };
  target.getTransform = function () { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; };
  return new Proxy(target, {
    set: function (object, property, value) {
      if (property === "shadowBlur" && Number(value) !== 0) {
        object.calls.push({ name: "shadowBlur", args: [value] });
      }
      if (property === "globalAlpha" || property === "globalCompositeOperation") {
        object.calls.push({ name: "set:" + property, args: [value] });
      }
      object[property] = value;
      return true;
    }
  });
}

// ---------------------------------------------------------------- 能量罐绘制
var drawCalls = 0;
var originalDrawCircle = null;
var can = { alive: true, x: 100, y: 100, width: 44, height: 44, pulse: 0, hitFlash: 0 };
var flatContext = makeDrawingContext();
TankGame.View.setPitch(0, false);
TankGame.Game.prototype.drawEnergyCans.call({ energyCans: [can] }, flatContext);
assert.ok(flatContext.calls.length > 60, "能量罐每帧应绘制金属罐体、核心、符号与磁力轨迹，而不是几个矩形");
assert.ok(flatContext.calls.filter(function (call) { return call.name === "createLinearGradient"; }).length >= 3, "罐体/帽盖/底圈使用金属渐变");
assert.ok(flatContext.calls.filter(function (call) { return call.name === "createRadialGradient"; }).length >= 1, "青色核心有径向发光");
assert.ok(flatContext.calls.filter(function (call) { return call.name === "ellipse"; }).length >= 4, "磁力轨迹与原子轨道使用椭圆弧");
assert.ok(flatContext.calls.filter(function (call) { return call.name === "lineTo"; }).length >= 8, "闪电符号由折线构成");
assert.ok(flatContext.calls.some(function (call) { return call.name === "set:globalCompositeOperation" && call.args[0] === "lighter"; }), "磁力轨迹用加色混合");
assert.ok(flatContext.calls.some(function (call) { return call.name === "fillRect" && call.args[2] === 3 && call.args[3] === 38; }), "罐体有金属高光条");
assert.strictEqual(flatContext.calls.filter(function (call) { return call.name === "shadowBlur"; }).length, 0, "逐帧绘制不得使用 shadowBlur");

// 轻微浮动：pulse=π/2 时罐身整体上浮 2.3px；阴影不跟着浮起。
var floating = { alive: true, x: 100, y: 100, width: 44, height: 44, pulse: Math.PI / 2, hitFlash: 0 };
var floatContext = makeDrawingContext();
TankGame.Game.prototype.drawEnergyCans.call({ energyCans: [floating] }, floatContext);
var bodyTranslate = floatContext.calls.filter(function (call) { return call.name === "translate"; })[1];
assert.strictEqual(bodyTranslate.args[0], 122, "罐身保持水平中心");
assert.ok(Math.abs(bodyTranslate.args[1] - (122 - 2.3)) < 0.0001, "罐身随 pulse 轻微上浮");
var shadowTranslate = floatContext.calls.filter(function (call) { return call.name === "translate"; })[0];
assert.strictEqual(shadowTranslate.args[1], 144, "接地阴影留在固定地面位置");

// 2.5D：罐身走 billboard（竖向拉伸），阴影仍由世界矩阵压扁。
var pitchedContext = makeDrawingContext();
TankGame.View.setPitch(48, false);
TankGame.Game.prototype.drawEnergyCans.call({ energyCans: [can] }, pitchedContext);
assert.ok(pitchedContext.calls.some(function (call) { return call.name === "scale" && call.args[1] > 1.2; }), "2.5D 下罐身按视角反压扁");
TankGame.View.setPitch(0, false);

var flashContext = makeDrawingContext();
TankGame.Game.prototype.drawEnergyCans.call({ energyCans: [{ alive: true, x: 100, y: 100, width: 44, height: 44, pulse: 0, hitFlash: 0.12 }] }, flashContext);
assert.ok(flashContext.calls.some(function (call) { return call.name === "set:globalAlpha" && call.args[0] > 0.5; }), "命中闪白仍是 0.12s 的覆盖反馈");

var deadContext = makeDrawingContext();
TankGame.Game.prototype.drawEnergyCans.call({ energyCans: [{ alive: false, x: 100, y: 100, width: 44, height: 44 }] }, deadContext);
assert.strictEqual(deadContext.calls.length, 0, "已击破的能量罐不再绘制");

// ---------------------------------------------------------------- 磁吸拾取粒子
TankGame.Effects.reset();
TankGame.Effects.magnetPickup(100, 100, 300, 100, "#7ff4ff", 9);
assert.strictEqual(TankGame.Effects.particles.length, 9, "拾取时发射 9 个磁吸光点");
assert.ok(TankGame.Effects.particles.every(function (particle) {
  return particle.kind === "spark" && particle.vx > 0 && Math.abs(particle.vy) < Math.abs(particle.vx) * 0.25 && particle.color === "#7ff4ff";
}), "磁吸光点朝玩家方向飞出并带拖尾");
var beforePull = TankGame.Effects.particles[0].x;
TankGame.Effects.update(0.08);
assert.ok(TankGame.Effects.particles[0].x > beforePull, "磁吸光点向目标推进");
TankGame.Effects.reset();

// ---------------------------------------------------------------- WebAudio 合成拾取音
function audioParam(initial) {
  return {
    value: initial,
    events: [],
    setValueAtTime: function (value, time) { this.events.push({ type: "set", value: value, time: time }); this.value = value; },
    exponentialRampToValueAtTime: function (value, time) { this.events.push({ type: "ramp", value: value, time: time }); this.value = value; }
  };
}

function makeAudioContext() {
  var context = {
    currentTime: 0,
    sampleRate: 48000,
    state: "running",
    destination: { kind: "destination" },
    oscillators: [],
    gains: [],
    buffers: [],
    bufferSources: [],
    filters: [],
    resumeCalls: 0,
    resume: function () { this.resumeCalls += 1; },
    createOscillator: function () {
      var node = {
        kind: "oscillator", type: "sine", frequency: audioParam(440),
        connect: function (target) { this.destination = target; return target; },
        start: function (time) { this.startedAt = time; },
        stop: function (time) { this.stoppedAt = time; }
      };
      this.oscillators.push(node);
      return node;
    },
    createGain: function () {
      var node = {
        kind: "gain", gain: audioParam(1),
        connect: function (target) { this.destination = target; return target; }
      };
      this.gains.push(node);
      return node;
    },
    createBuffer: function (channels, frames, sampleRate) {
      var buffer = { channels: [], sampleRate: sampleRate, getChannelData: function (index) { return this.channels[index]; } };
      for (var index = 0; index < channels; index += 1) { buffer.channels.push(new Float32Array(frames)); }
      this.buffers.push(buffer);
      return buffer;
    },
    createBufferSource: function () {
      var node = {
        kind: "bufferSource", buffer: null,
        connect: function (target) { this.destination = target; return target; },
        start: function (time) { this.startedAt = time; },
        stop: function (time) { this.stoppedAt = time; }
      };
      this.bufferSources.push(node);
      return node;
    },
    createBiquadFilter: function () {
      var node = {
        kind: "filter", type: "lowpass", frequency: audioParam(350), Q: audioParam(1),
        connect: function (target) { this.destination = target; return target; }
      };
      this.filters.push(node);
      return node;
    }
  };
  return context;
}

var audio = TankGame.Audio;
var oldContext = audio.context;
var oldMaster = audio.master;
var oldMuted = audio.muted;
var oldPlay = audio.play;
var genericPickups = [];
audio.play = function (name) { genericPickups.push(name); };
audio.resetEnergyPickupStreak();
audio.context = makeAudioContext();
audio.master = { kind: "master" };
audio.muted = false;

assert.strictEqual(audio.playEnergyCanPickup(1), true, "能量罐拾取音可以调度");
assert.strictEqual(audio.lastEnergyPickupStep, 0, "连续拾取从半音 0 开始");
assert.strictEqual(audio.context.oscillators.length, 6, "合成音包含 3 个金属泛音 + 2 个晶体上滑 + 1 个电流尾音");
assert.strictEqual(audio.context.bufferSources.length, 1, "电流尾音叠加一段带通噪声");
assert.strictEqual(audio.context.filters.length, 1, "尾音噪声经过带通滤波");
assert.ok(audio.context.buffers[0].channels[0].some(function (sample) { return sample !== 0; }), "噪声缓冲有非零采样");
var rise = audio.context.oscillators.find(function (node) { return node.frequency.events.some(function (event) { return event.type === "set" && event.value === 540; }); });
assert.ok(rise, "晶体音从 540Hz 起音");
assert.ok(rise.frequency.events.some(function (event) { return event.type === "ramp" && event.value === 1120; }), "晶体音上行到 1120Hz");
var clink = audio.context.oscillators.find(function (node) { return node.frequency.events.some(function (event) { return event.type === "set" && event.value === 1860; }); });
assert.ok(clink && clink.stoppedAt - clink.startedAt < 0.1, "金属 clink 是短促起音");
var firstGain = audio.context.gains[0];
assert.strictEqual(firstGain.destination, audio.master, "合成节点接入主音量总线");
assert.ok(firstGain.gain.events.some(function (event) { return event.type === "ramp" && event.value > 0.01; }), "每个音层都有音量包络");

var oscillatorsBefore = audio.context.oscillators.length;
assert.strictEqual(audio.playEnergyCanPickup(1.5), true, "短间隔第二颗可继续拾取");
assert.strictEqual(audio.lastEnergyPickupStep, 1, "连续拾取升一个半音");
var secondRise = audio.context.oscillators.slice(oscillatorsBefore).find(function (node) { return node.type === "sine" && node.frequency.events.some(function (event) { return event.type === "ramp" && Math.abs(event.value - 1120 * Math.pow(2, 1 / 12)) < 0.01; }); });
assert.ok(secondRise, "第二颗的上行晶体音按半音升高");

assert.strictEqual(audio.playEnergyCanPickup(5), true, "超过 2.4s 间隔重新起调");
assert.strictEqual(audio.lastEnergyPickupStep, 0, "断连后音高回到基础调");
for (var rapid = 0; rapid < 15; rapid += 1) { audio.playEnergyCanPickup(5.1 + rapid * 0.05); }
assert.strictEqual(audio.lastEnergyPickupStep, 8, "连续拾取最多升 8 个半音");

var nodeCount = audio.context.oscillators.length;
audio.muted = true;
assert.strictEqual(audio.playEnergyCanPickup(6), false, "静音时不调度拾取音");
assert.strictEqual(audio.context.oscillators.length, nodeCount, "静音不创建节点");
audio.muted = false;
audio.context.state = "suspended";
assert.strictEqual(audio.playEnergyCanPickup(6.1), true, "挂起的上下文仍可排队并请求恢复");
assert.strictEqual(audio.context.resumeCalls, 1, "尝试恢复 AudioContext");
audio.context.state = "closed";
assert.strictEqual(audio.playEnergyCanPickup(6.2), false, "已关闭的上下文不调度");
audio.context.state = "running";
audio.resetEnergyPickupStreak();
assert.strictEqual(audio.lastEnergyPickupStep, -1, "重置连击调");
assert.strictEqual(audio.playEnergyCanPickup(7), true);
assert.strictEqual(audio.lastEnergyPickupStep, 0, "重置后第一颗回到基础调");

// collectEnergyCan 必须走新音效，不能误用普通拾取 pickup.wav。
genericPickups.length = 0;
TankGame.Effects.reset();
var fakeGame = Object.assign(Object.create(TankGame.Game.prototype), {
  _fieldSkillStateReady: true, selectedMode: "endless", fieldEnergy: 0, score: 0,
  player: { x: 300, y: 100 }
});
var gained = TankGame.Game.prototype.collectEnergyCan.call(fakeGame, { x: 100, y: 100 });
assert.strictEqual(gained, 20, "拾取仍加 20% 能量");
assert.strictEqual(fakeGame.score, 1, "拾取仍加 1 分");
assert.strictEqual(genericPickups.indexOf("pickup"), -1, "能量罐拾取不再触发普通 pickup");
assert.ok(audio.lastEnergyPickupStep >= 0, "collectEnergyCan 已触发能量罐专用合成音");
assert.ok(TankGame.Effects.particles.length >= 30, "拾取爆散含 26 个能量火花、冲击环与 9 个磁吸光点");
assert.ok(TankGame.Effects.particles.some(function (particle) { return particle.kind === "ring"; }), "拾取爆散带青色冲击环");
assert.ok(TankGame.Effects.particles.some(function (particle) { return particle.vx > 0 && particle.color === "#7ff4ff"; }), "拾取爆散带朝玩家方向的磁吸光点");

audio.play = oldPlay;
audio.context = oldContext;
audio.master = oldMaster;
audio.muted = oldMuted;
TankGame.Effects.reset();

console.log("PASS rework-energy-fx: 金属罐体/浮动/磁吸/拾取爆散 + WebAudio 混合拾取音");
