// 离线预渲染 3/4 视角坦克 / 炮台图集：npm run prerender:tanks
//
//   node tools/prerender-tank/build.js                      # 导出图集 + manifest + js 常量
//   node tools/prerender-tank/build.js --contact=tmp.png    # 只出一张相机角度对照图（调参用）
//   node tools/prerender-tank/build.js --elevation=60 --ppm=12.5 --contact=tmp.png
//
// 为什么走无头 Chrome 而不是 node-canvas：模型走的是 js/three/tank-model.mjs 的
// Three.js 材质 / 光照 / 阴影，和 3D 模式里看到的是同一个模型；浏览器里出图最接近实机。
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawn, execFileSync } = require("node:child_process");
const esbuild = require("esbuild");

const ROOT = path.resolve(__dirname, "..", "..");
const TOOL_DIR = __dirname;
const CHROME_CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe"
];
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".png": "image/png", ".json": "application/json" };

function parseArgs(argv) {
  const args = {};
  for (const arg of argv) {
    if (!arg.startsWith("--")) continue;
    const index = arg.indexOf("=");
    if (index === -1) args[arg.slice(2)] = true;
    else args[arg.slice(2, index)] = arg.slice(index + 1);
  }
  return args;
}

function findChrome() {
  for (const candidate of CHROME_CANDIDATES) if (fs.existsSync(candidate)) return candidate;
  throw new Error("chrome/edge not found");
}

function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

function startServer(port) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
      const urlPath = decodeURIComponent(request.url.split("?")[0]);
      const filePath = path.join(TOOL_DIR, urlPath === "/" ? "page.html" : urlPath);
      if (filePath.indexOf(TOOL_DIR) !== 0) { response.writeHead(403); response.end(); return; }
      fs.readFile(filePath, (error, data) => {
        if (error) { response.writeHead(404); response.end("not found"); return; }
        response.writeHead(200, { "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
        response.end(data);
      });
    });
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

async function waitForDevtools(port, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch("http://127.0.0.1:" + port + "/json/list");
      const targets = await response.json();
      const page = targets.find(target => target.type === "page");
      if (page && page.webSocketDebuggerUrl) return page;
    } catch (error) { /* not ready */ }
    await delay(120);
  }
  throw new Error("devtools did not start");
}

function createClient(socket) {
  let nextId = 1;
  const pending = new Map();
  const events = [];
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const entry = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message));
      else entry.resolve(message.result);
      return;
    }
    if (message.method) events.push(message);
  });
  return {
    send(method, params) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params: params || {} }));
      });
    },
    events
  };
}

async function evaluate(client, expression) {
  const result = await client.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) {
    const detail = result.exceptionDetails.exception ? result.exceptionDetails.exception.description : result.exceptionDetails.text;
    throw new Error("page error: " + detail);
  }
  return result.result.value;
}

function decodeDataUrl(dataUrl) {
  const comma = dataUrl.indexOf(",");
  return Buffer.from(dataUrl.slice(comma + 1), "base64");
}

function writePng(file, dataUrl) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, decodeDataUrl(dataUrl));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  // 1) bundle（每次重建，保证用的是最新模型）
  //    注意：本机 esbuild 子进程写 tools/ 会被拒绝（Access denied），所以 write:false
  //    拿回内存内容后由本进程写盘；不影响产物。
  const bundleResult = esbuild.buildSync({
    absWorkingDir: ROOT,
    entryPoints: ["tools/prerender-tank/entry.mjs"],
    outfile: "tools/prerender-tank/prerender.bundle.js",
    bundle: true,
    format: "iife",
    target: ["es2022"],
    legalComments: "none",
    logLevel: "warning",
    write: false
  });
  fs.writeFileSync(path.join(TOOL_DIR, "prerender.bundle.js"), bundleResult.outputFiles[0].contents);

  const options = {};
  if (args.elevation !== undefined) options.elevationDeg = Number(args.elevation);
  for (const key of ["elevationDeg", "ppm", "frameW", "frameH", "anchorX", "anchorY", "directions", "weaponZScale", "weaponZShift"]) {
    if (args[key] !== undefined) options[key] = Number(args[key]);
  }

  // 2) server + chrome
  const port = Number(args.port || 8137);
  const debugPort = Number(args.debugPort || 9347);
  const server = await startServer(port);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "tank-prerender-"));
  const chrome = spawn(findChrome(), [
    "--headless=new",
    "--remote-debugging-port=" + debugPort,
    "--user-data-dir=" + profile,
    "--window-size=1280,900",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--enable-unsafe-swiftshader",
    "--force-device-scale-factor=1",
    "about:blank"
  ], { stdio: "ignore" });

  let client = null;
  try {
    const page = await waitForDevtools(debugPort, 20000);
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.addEventListener("open", resolve); socket.addEventListener("error", reject); });
    client = createClient(socket);
    await client.send("Runtime.enable");
    await client.send("Page.enable");
    await client.send("Page.navigate", { url: "http://127.0.0.1:" + port + "/page.html" });
    const started = Date.now();
    while (Date.now() - started < 30000) {
      try { if (await evaluate(client, "Boolean(window.__tankPrerender)")) break; } catch (error) { /* page loading */ }
      await delay(150);
    }
    if (!(await evaluate(client, "Boolean(window.__tankPrerender)"))) {
      throw new Error("prerender page never became ready");
    }

    if (args.contact) {
      const sheet = await evaluate(client, "window.__tankPrerender.renderContactSheet(" + JSON.stringify(options) + ")");
      const out = path.resolve(ROOT, args.contact);
      writePng(out, sheet.dataUrl);
      console.log(JSON.stringify({ contact: out, camera: sheet.result.camera, meta: sheet.result.meta }, null, 2));
    } else {
      // 每个俯仰档位一套图集（相机仰角 = 90° - 游戏 pitch，k = cos(pitch) = sin(elevation)）。
      // 运行时按当前 pitch 选对应的一套，保证「地面压扁比例」与「精灵出图角度」严格一致。
      const pitches = args.pitch !== undefined
        ? [Number(args.pitch)]
        : (args.pitches !== undefined ? String(args.pitches).split(",").map(Number) : [24, 30, 48]);
      const manifest = { version: 2, sets: {} };
      for (const pitch of pitches) {
        const setOptions = { ...options, elevationDeg: 90 - pitch };
        const result = await evaluate(client, "window.__tankPrerender.renderAll(" + JSON.stringify(setOptions) + ")");
        const setKey = String(pitch);
        const outDir = path.join(ROOT, "assets/images/tanks-prerender/futureTech-p" + pitch);
        fs.mkdirSync(outDir, { recursive: true });
        const set = { camera: result.camera, options: result.options, meta: result.meta, atlases: {} };
        for (const [name, atlas] of Object.entries(result.atlases)) {
          const rel = "assets/images/tanks-prerender/futureTech-p" + pitch + "/" + name + ".png";
          writePng(path.join(ROOT, rel), atlas.dataUrl);
          const { dataUrl, ...meta } = atlas;
          set.atlases[name] = { file: rel, ...meta };
          console.log("wrote", rel, (decodeDataUrl(atlas.dataUrl).length / 1024).toFixed(1) + " KB", atlas.frames + " frames");
        }
        manifest.sets[setKey] = set;
      }
      fs.writeFileSync(path.join(ROOT, "assets/images/tanks-prerender/manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
      // 可选：用 Pillow 把 RGBA 图集量化为 64 色调色板 PNG（体积约 1/4，保留 alpha）。
      // 需要指定 Python（本机没有系统 python；DSH 自带 Python 有 Pillow）：
      //   --python=<python.exe>  或环境变量 TANK_PRERENDER_PYTHON
      const python = args.python || process.env.TANK_PRERENDER_PYTHON;
      if (python) {
        for (const pitch of pitches) {
          execFileSync(python, [path.join(TOOL_DIR, "quantize.py"), path.join(ROOT, "assets/images/tanks-prerender/futureTech-p" + pitch), "--colors=" + (args.quantize || 64)], { stdio: "inherit" });
        }
      } else {
        console.log("提示：未指定 --python / TANK_PRERENDER_PYTHON，图集保持 32 位 RGBA（体积约为量化后的 4 倍）。");
      }
      // 运行期常量（避免 file:// 下 fetch 失败）：只写元数据，不写 dataUrl
      const generated = [
        "// @generated 由 tools/prerender-tank/build.js 写入；不要手改。",
        "(function () {",
        "  \"use strict\";",
        "  window.TankGame = window.TankGame || {};",
        "  window.TankGame.TankPrerenderAtlas = " + JSON.stringify(manifest, null, 2).replace(/\n/g, "\n  ") + ";",
        "}());",
        ""
      ].join("\n");
      fs.writeFileSync(path.join(ROOT, "js/tank-prerender-atlas.js"), generated, "utf8");
      console.log("wrote js/tank-prerender-atlas.js", Object.keys(manifest.sets).join(", "));
    }

    const consoleErrors = client.events
      .filter(event => event.method === "Runtime.exceptionThrown" || (event.method === "Runtime.consoleAPICalled" && event.params.type === "error"))
      .map(event => event.method === "Runtime.exceptionThrown"
        ? (event.params.exceptionDetails.exception ? event.params.exceptionDetails.exception.description : event.params.exceptionDetails.text)
        : (event.params.args || []).map(arg => arg.value || arg.description).join(" "));
    if (consoleErrors.length) console.log("consoleErrors:", consoleErrors);
  } finally {
    try { if (client) await Promise.race([client.send("Browser.close"), delay(800)]); } catch (error) { /* ignore */ }
    chrome.kill();
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (error) { /* ignore */ }
  }
}

main().catch(error => { console.error(error.stack || String(error)); process.exit(1); });
