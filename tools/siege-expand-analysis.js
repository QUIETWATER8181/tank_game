"use strict";
// 阵地放大设计辅助：计算四条路线格位置、与候选墙体净距、enemySpawns / 钥匙区相对位置。
var assert = require("assert");
var path = require("path");
var storage = Object.create(null);
global.window = global;
global.Image = function () {};
global.localStorage = {
  getItem: function (key) { return Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : null; },
  setItem: function (key, value) { storage[key] = String(value); },
  removeItem: function (key) { delete storage[key]; }
};
var root = path.resolve(__dirname, "..");
["config", "rework-config", "rework-rules", "view", "collision", "entities", "map", "ai", "effects"].forEach(function (name) {
  require(path.join(root, "js", name + ".js"));
});
TankGame.Audio = { play: function () {}, playBurning: function () { return {}; }, stopAllBurning: function () {}, stopCinematicAudio: function () {}, setMusicTrack: function () {} };
var Map = TankGame.Map;
var Rework = TankGame.ReworkConfig;
var tile = Map.tileSize;

var map = Map.create({ seed: 7, level: 1, mode: "endless", environmentId: "futureTech" });

function distancePointToRect(x, y, rectangle) {
  var closestX = Math.max(rectangle.x, Math.min(x, rectangle.x + rectangle.width));
  var closestY = Math.max(rectangle.y, Math.min(y, rectangle.y + rectangle.height));
  return Math.hypot(x - closestX, y - closestY);
}
function rectOf(wall) {
  return { x: wall.x - wall.width / 2, y: wall.y - wall.height / 2, width: wall.width, height: wall.height };
}

// 1) 路线格：全部 + 靠近城堡区域（x>4400, y<2400）的
var nearCells = [];
map.routes.forEach(function (route) {
  route.cells.forEach(function (cell) {
    var x = (cell.column + 0.5) * tile;
    var y = (cell.row + 0.5) * tile;
    if (x >= 4400 && y <= 2500) {
      nearCells.push({ route: route.id, column: cell.column, row: cell.row, x: x, y: y });
    }
  });
});
nearCells.sort(function (a, b) { return a.x - b.x || a.y - b.y; });
console.log("== 城堡附近路线格（x>=4400, y<=2500）==");
nearCells.forEach(function (cell) {
  console.log(cell.route, "col", cell.column, "row", cell.row, "=>", cell.x, cell.y);
});

// 2) 当前墙体：路线格净距
var siege = Rework.siege;
console.log("\n== 当前墙体与路线格最小净距 ==");
siege.walls.concat([siege.gate, siege.breach]).forEach(function (wall) {
  var min = Infinity; var who = "";
  nearCells.forEach(function (cell) {
    var d = distancePointToRect(cell.x, cell.y, rectOf(wall));
    if (d < min) { min = d; who = cell.route + " (" + cell.x + "," + cell.y + ")"; }
  });
  console.log(wall.id, "minDist=", Math.round(min * 10) / 10, "nearest:", who);
});

// 3) enemySpawns / 钥匙区 / BOSS 竞技场 相对当前 reserve
console.log("\n== enemySpawns（城堡半区附近）==");
map.enemySpawns.forEach(function (spawn) {
  if (spawn.x >= 4200 && spawn.y <= 2600) console.log(spawn.x, spawn.y, "col", Math.floor(spawn.x / tile), "row", Math.floor(spawn.y / tile));
});
console.log("\n== keyCandidateZones ==");
map.keyCandidateZones.forEach(function (zone) {
  console.log(zone.id, "px x", zone.left * tile, "..", (zone.right + 1) * tile, "y", zone.top * tile, "..", (zone.bottom + 1) * tile);
});
console.log("\n== 当前 siege 配置 ==");
console.log("anchor", JSON.stringify(siege.anchor));
console.log("bounds", JSON.stringify(siege.bounds));
console.log("reserve", JSON.stringify(siege.reserve));
console.log("reserveCells", JSON.stringify(siege.reserveCells));

// 4) 候选扩展方案的墙体净距检查（命令行传入新墙）
if (process.argv[2] === "--check") {
  var candidateWalls = JSON.parse(process.argv[3]);
  console.log("\n== 候选墙体与路线格净距 ==");
  var ok = true;
  candidateWalls.forEach(function (wall) {
    var min = Infinity; var who = "";
    nearCells.forEach(function (cell) {
      var d = distancePointToRect(cell.x, cell.y, rectOf(wall));
      if (d < min) { min = d; who = cell.route + " (" + cell.x + "," + cell.y + ")"; }
    });
    var pass = min >= 60;
    if (!pass) ok = false;
    console.log((pass ? "OK " : "FAIL"), wall.id, "minDist=", Math.round(min * 10) / 10, "nearest:", who);
  });
  console.log(ok ? "ALL PASS" : "SOME FAIL");
}