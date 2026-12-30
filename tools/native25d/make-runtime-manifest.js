// 路线A P2 主游戏试点：把 e50 图集从 tools/native25d/out 同步到运行期 assets，
// 并生成 js/native25d-atlas.js（只含 e50 一套，默认不启用、不下载）。
// 用法：node tools/native25d/make-runtime-manifest.js
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..", "..");
const manifestPath = path.join(ROOT, "tools", "native25d", "out", "atlases", "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const set = manifest.sets.e50;
if (!set) throw new Error("manifest 缺 e50");

const srcDir = path.join(ROOT, "tools", "native25d", "out", "atlases", "futureTech-e50");
const dstDir = path.join(ROOT, "assets", "images", "native25d", "futureTech-e50");
fs.mkdirSync(dstDir, { recursive: true });
for (const info of Object.values(set.atlases)) {
  const name = path.basename(info.file);
  fs.copyFileSync(path.join(srcDir, name), path.join(dstDir, name));
  info.file = "assets/images/native25d/futureTech-e50/" + name;
}

const output = [
  "// @generated tools/native25d/make-runtime-manifest.js（路线A P2 主游戏试点只带 e50 一套；不要手改）",
  "(function () {",
  "  \"use strict\";",
  "  window.TankGame = window.TankGame || {};",
  "  window.TankGame.Native25DAtlas = " + JSON.stringify({ version: 1, style: "A-native25d", sets: { e50: set } }, null, 2).replace(/\n/g, "\n  ") + ";",
  "}());",
  ""
].join("\n");
fs.writeFileSync(path.join(ROOT, "js", "native25d-atlas.js"), output, "utf8");
console.log("wrote assets/images/native25d/futureTech-e50 + js/native25d-atlas.js");
