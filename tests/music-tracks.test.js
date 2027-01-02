var assert = require("assert");
var path = require("path");

global.window = global;
global.Image = function () {};
global.localStorage = { getItem: function () { return null; }, setItem: function () {} };

var root = path.resolve(__dirname, "..");
["config", "collision", "entities", "map", "ai", "effects"].forEach(function (name) {
  require(path.join(root, "js", name + ".js"));
});

var tracks = [];
TankGame.Audio = {
  setMusicTrack: function (track) { tracks.push(track); },
  play: function () {},
  playBurning: function () { return {}; },
  stopAllBurning: function () {},
  stopCinematicAudio: function () {}
};
require(path.join(root, "js", "game.js"));
require(path.join(root, "js", "shop.js"));
require(path.join(root, "js", "result.js"));
require(path.join(root, "js", "boss.js"));

var canvas = { width: 1440, height: 900, getContext: function () { return {}; } };
var input = { pointer: { down: false, pressed: false, inside: false }, isDown: function () { return false; }, reset: function () {}, setCamera: function () {} };
var game = new TankGame.Game(canvas, input);

game.setMode("challenge");
assert.strictEqual(tracks[tracks.length - 1], TankGame.Config.challengeBackgroundMusic);

game.setState(TankGame.Config.states.MENU);
game.openShop();
assert.strictEqual(tracks[tracks.length - 1], TankGame.Config.shopBackgroundMusic);
game.closeShop();
assert.strictEqual(tracks[tracks.length - 1], TankGame.Config.challengeBackgroundMusic);

// 场景专属 BGM（2026-12-31）：未来科技环境播专属曲；BOSS 主题优先；无专属曲的环境回退模式曲。
game.activeEnvironmentId = "futureTech";
game.updateLevelMusic();
assert.strictEqual(tracks[tracks.length - 1], TankGame.Config.environmentBackgroundMusic.futureTech,
  "futureTech 环境应播放场景专属曲");

game.activeEnvironmentId = "ancientRuins";
game.updateLevelMusic();
assert.strictEqual(tracks[tracks.length - 1], TankGame.Config.environmentBackgroundMusic.ancientRuins,
  "ancientRuins 环境应播放场景专属曲");

// 2027-01-02 轮换：阴暗地道使用场景1（原未来科技曲）。
game.activeEnvironmentId = "darkTunnel";
game.updateLevelMusic();
assert.strictEqual(tracks[tracks.length - 1], TankGame.Config.environmentBackgroundMusic.darkTunnel,
  "darkTunnel 环境应播放场景专属曲");

game.activeEnvironmentId = "forbiddenLab";
game.updateLevelMusic();
assert.strictEqual(tracks[tracks.length - 1], TankGame.Config.environmentBackgroundMusic.forbiddenLab,
  "forbiddenLab 环境应播放场景专属曲");

game._levelHasBoss = true;
game.updateLevelMusic();
assert.strictEqual(tracks[tracks.length - 1], TankGame.Config.bossBackgroundMusic,
  "BOSS 主题优先于场景曲");

game._levelHasBoss = false;
game.activeEnvironmentId = "frostOutpost";
game.updateLevelMusic();
assert.strictEqual(tracks[tracks.length - 1], TankGame.Config.challengeBackgroundMusic,
  "没有专属曲的环境回退到模式默认曲");

game.activeEnvironmentId = null;

console.log("Music track tests: PASS");
