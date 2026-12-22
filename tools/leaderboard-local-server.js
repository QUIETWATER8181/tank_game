// M4 本地联调：用 Node 内置 node:sqlite 模拟 D1，直接跑真正的 Worker 路由。
// 用法：node tools/leaderboard-local-server.js --port=8787 [--db=path] [--dev-control]
// 仅 --dev-control 时开放 /__dev/advance（推进内存时钟）与 /__dev/settle，供浏览器探针跨日测试。
"use strict";

var http = require("http");
var fs = require("fs");
var path = require("path");
var { pathToFileURL } = require("url");
var { DatabaseSync } = require("node:sqlite");

var ROOT = path.resolve(__dirname, "..");
var MIGRATIONS_DIR = path.join(ROOT, "cloudflare", "leaderboard-worker", "migrations");

function parseArgs(argv) {
  var args = {};
  argv.forEach(function (arg) {
    if (arg.indexOf("--") !== 0) { return; }
    var index = arg.indexOf("=");
    if (index === -1) { args[arg.slice(2)] = true; }
    else { args[arg.slice(2, index)] = arg.slice(index + 1); }
  });
  return args;
}

function wrapDatabase(db) {
  function Statement(sql, params) {
    this.sql = sql;
    this.params = params || [];
  }
  Statement.prototype.bind = function () {
    return new Statement(this.sql, Array.prototype.slice.call(arguments));
  };
  Statement.prototype.first = async function () {
    var statement = db.prepare(this.sql);
    var row = statement.get.apply(statement, this.params);
    return row ? Object.assign({}, row) : null;
  };
  Statement.prototype.all = async function () {
    var statement = db.prepare(this.sql);
    var rows = statement.all.apply(statement, this.params);
    return { success: true, results: rows.map(function (row) { return Object.assign({}, row); }) };
  };
  Statement.prototype.run = async function () {
    var statement = db.prepare(this.sql);
    var result = statement.run.apply(statement, this.params);
    return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  };
  return {
    prepare: function (sql) { return new Statement(sql); },
    batch: async function (statements) {
      db.exec("BEGIN");
      try {
        var results = [];
        for (var index = 0; index < statements.length; index += 1) {
          results.push(await statements[index].run());
        }
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
  };
}

function readRequestBody(request) {
  return new Promise(function (resolve, reject) {
    var chunks = [];
    request.on("data", function (chunk) { chunks.push(chunk); });
    request.on("end", function () { resolve(Buffer.concat(chunks)); });
    request.on("error", reject);
  });
}

async function main() {
  var args = parseArgs(process.argv.slice(2));
  var port = Number(args.port || 8787);
  var dbPath = args.db || ":memory:";
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(path.resolve(ROOT, dbPath)), { recursive: true });
    dbPath = path.resolve(ROOT, dbPath);
  }
  var db = new DatabaseSync(dbPath);
  db.exec("CREATE TABLE IF NOT EXISTS _local_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
  var applied = new Set(db.prepare("SELECT name FROM _local_migrations").all().map(function (row) { return row.name; }));
  fs.readdirSync(MIGRATIONS_DIR).filter(function (name) { return /\.sql$/i.test(name); }).sort().forEach(function (name) {
    if (applied.has(name)) { return; }
    db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, name), "utf8"));
    db.prepare("INSERT INTO _local_migrations (name, applied_at) VALUES (?, ?)").run(name, Date.now());
  });
  var D1 = wrapDatabase(db);
  var worker = await import(pathToFileURL(path.join(ROOT, "cloudflare", "leaderboard-worker", "src", "index.js")).href);
  var env = { DB: D1, ALLOWED_ORIGIN: "*" };
  if (args["admin-token"]) { env.ADMIN_TOKEN = String(args["admin-token"]); }
  var clockOffset = 0;
  function nowProvider() { return Date.now() + clockOffset; }

  var server = http.createServer(async function (request, response) {
    try {
      var url = new URL(request.url, "http://127.0.0.1:" + port);
      if (args["dev-control"] && url.pathname === "/__dev/advance" && request.method === "POST") {
        var advanceBody = await readRequestBody(request);
        var parsed = advanceBody.length ? JSON.parse(advanceBody.toString("utf8")) : {};
        var delta = Number(parsed.ms);
        if (!Number.isFinite(delta)) { delta = 0; }
        clockOffset += delta;
        response.writeHead(200, { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" });
        response.end(JSON.stringify({ ok: true, offset: clockOffset, now: nowProvider() }));
        return;
      }
      if (args["dev-control"] && url.pathname === "/__dev/settle" && request.method === "POST") {
        var settled = await worker.settlePastDays(D1, nowProvider());
        response.writeHead(200, { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" });
        response.end(JSON.stringify(settled));
        return;
      }
      var body = await readRequestBody(request);
      var headers = {};
      Object.keys(request.headers).forEach(function (key) { headers[key] = request.headers[key]; });
      var workerRequest = new Request(url.href, {
        method: request.method,
        headers: headers,
        body: ["GET", "HEAD"].indexOf(request.method) === -1 && body.length ? body : undefined
      });
      var result = await worker.handleRequest(workerRequest, env, nowProvider);
      var outHeaders = {};
      result.headers.forEach(function (value, key) { outHeaders[key] = value; });
      response.writeHead(result.status, outHeaders);
      response.end(Buffer.from(await result.arrayBuffer()));
    } catch (error) {
      response.writeHead(500, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ ok: false, error: "local_server_error", detail: String(error && error.message || error) }));
    }
  });

  server.listen(port, "127.0.0.1", function () {
    process.stdout.write("leaderboard local server listening on http://127.0.0.1:" + port +
      " (db=" + dbPath + (args["dev-control"] ? ", dev-control=on" : "") +
      (env.ADMIN_TOKEN ? ", admin=on" : ", admin=off") + ")\n");
  });
  function close() {
    server.close(function () { try { db.close(); } catch (error) { /* already closed */ } });
  }
  process.on("SIGINT", close);
  process.on("SIGTERM", close);
}

main().catch(function (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
