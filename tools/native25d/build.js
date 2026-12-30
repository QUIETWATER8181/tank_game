// 路线 A · P1 出图脚本：node tools/native25d/build.js --contact=tools/native25d/out/xxx.png --elevation=50
// 无头 Chrome + esbuild（与 tools/prerender-tank/build.js 同一套离线出图方式）。
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawn } = require("node:child_process");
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
      const filePath = path.join(ROOT, urlPath === "/" ? "tools/native25d/page.html" : urlPath);
      if (filePath.indexOf(ROOT) !== 0) { response.writeHead(403); response.end(); return; }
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
  const bundleResult = esbuild.buildSync({
    absWorkingDir: ROOT,
    entryPoints: ["tools/native25d/entry.mjs"],
    outfile: "tools/native25d/native25d.bundle.js",
    bundle: true,
    format: "iife",
    target: ["es2022"],
    legalComments: "none",
    logLevel: "warning",
    write: false
  });
  fs.writeFileSync(path.join(TOOL_DIR, "native25d.bundle.js"), bundleResult.outputFiles[0].contents);

  const options = {};
  if (args.elevation !== undefined) options.elevationDeg = Number(args.elevation);
  for (const key of ["elevationDeg", "ppm", "frameW", "frameH", "anchorX", "anchorY", "directions", "weaponZScale", "weaponZShift", "outline", "grain", "levels"]) {
    if (args[key] !== undefined) options[key] = Number(args[key]);
  }

  const port = Number(args.port || 8141);
  const debugPort = Number(args.debugPort || 9351);
  const server = await startServer(port);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "native25d-"));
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
    await client.send("Page.navigate", { url: "http://127.0.0.1:" + port + "/tools/native25d/page.html" });
    const started = Date.now();
    while (Date.now() - started < 30000) {
      try { if (await evaluate(client, "Boolean(window.__native25d)")) break; } catch (error) { /* page loading */ }
      await delay(150);
    }
    if (!(await evaluate(client, "Boolean(window.__native25d)"))) throw new Error("native25d page never became ready");

    if (args.contact) {
      const sheet = await evaluate(client, "window.__native25d.renderContactSheet(" + JSON.stringify(options) + ")");
      const out = path.resolve(ROOT, args.contact);
      writePng(out, sheet.dataUrl);
      console.log(JSON.stringify({ contact: out, camera: sheet.result.camera, meta: sheet.result.meta }, null, 2));
    } else if (args.elevations) {
      // 多仰角图集：每个仰角一套 32 向 PNG + manifest。
      const elevations = String(args.elevations).split(",").map(Number);
      const manifest = { version: 1, style: "A-native25d", sets: {} };
      for (const elevation of elevations) {
        const setOptions = { ...options, elevationDeg: elevation };
        const result = await evaluate(client, "window.__native25d.renderAll(" + JSON.stringify(setOptions) + ")");
        const setKey = "e" + elevation;
        const outDir = path.join(ROOT, "tools/native25d/out/atlases/futureTech-" + setKey);
        fs.mkdirSync(outDir, { recursive: true });
        const set = { camera: result.camera, options: result.options, meta: result.meta, atlases: {} };
        for (const [name, atlas] of Object.entries(result.atlases)) {
          const rel = "tools/native25d/out/atlases/futureTech-" + setKey + "/" + name + ".png";
          writePng(path.join(ROOT, rel), atlas.dataUrl);
          const { dataUrl, ...meta } = atlas;
          set.atlases[name] = { file: rel, ...meta };
          console.log("wrote", rel, (decodeDataUrl(atlas.dataUrl).length / 1024).toFixed(1) + " KB", atlas.frames + " frames");
        }
        manifest.sets[setKey] = set;
      }
      fs.mkdirSync(path.join(ROOT, "tools/native25d/out/atlases"), { recursive: true });
      fs.writeFileSync(path.join(ROOT, "tools/native25d/out/atlases/manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
      fs.writeFileSync(path.join(ROOT, "tools/native25d/out/atlases/manifest.js"),
        "// @generated tools/native25d/build.js\nwindow.__NATIVE25D_MANIFEST__ = " + JSON.stringify(manifest) + ";\n", "utf8");
    } else {
      console.log("nothing to do: pass --contact=... or --elevations=42,50,60");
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
