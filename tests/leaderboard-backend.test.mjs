import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);
const ReworkConfig = require(path.join(root, "js", "rework-config.js"));
const worker = await import(pathToFileURL(path.join(root, "cloudflare", "leaderboard-worker", "src", "index.js")).href);
const rules = await import(pathToFileURL(path.join(root, "cloudflare", "leaderboard-worker", "src", "leaderboard.js")).href);
const plazaRules = await import(pathToFileURL(path.join(root, "cloudflare", "leaderboard-worker", "src", "plaza.js")).href);
const migrationsDir = path.join(root, "cloudflare", "leaderboard-worker", "migrations");
const migrationSql = fs.readdirSync(migrationsDir).filter((name) => /\.sql$/i.test(name)).sort()
  .map((name) => fs.readFileSync(path.join(migrationsDir, name), "utf8")).join("\n");

function wrapDatabase(db) {
  function Statement(sql, params) {
    this.sql = sql;
    this.params = params || [];
  }
  Statement.prototype.bind = function () {
    return new Statement(this.sql, Array.prototype.slice.call(arguments));
  };
  Statement.prototype.first = async function () {
    const statement = db.prepare(this.sql);
    const row = statement.get.apply(statement, this.params);
    return row ? Object.assign({}, row) : null;
  };
  Statement.prototype.all = async function () {
    const statement = db.prepare(this.sql);
    const rows = statement.all.apply(statement, this.params);
    return { success: true, results: rows.map((row) => Object.assign({}, row)) };
  };
  Statement.prototype.run = async function () {
    const statement = db.prepare(this.sql);
    const result = statement.run.apply(statement, this.params);
    return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  };
  return {
    prepare(sql) { return new Statement(sql); },
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) { results.push(await statement.run()); }
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
  };
}

function newEnvironment() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(migrationSql);
  return { DB: wrapDatabase(raw), raw, ALLOWED_ORIGIN: "*" };
}

async function call(env, pathname, options = {}) {
  const headers = Object.assign({ "content-type": "application/json" }, options.headers || {});
  const init = { method: options.method || "GET", headers };
  if (options.body !== undefined) {
    init.body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
  }
  const response = await worker.handleRequest(new Request("https://leaderboard.test" + pathname, init), env,
    options.now === undefined ? () => Date.now() : () => options.now);
  let data = null;
  try { data = await response.json(); } catch (error) { /* 204 无正文 */ }
  return { status: response.status, data, headers: response.headers };
}

function count(env, sql, ...params) {
  return Number(env.raw.prepare(sql).get(...params).value || 0);
}

test("Worker 规则与客户端 ReworkConfig 完全对齐", () => {
  const client = ReworkConfig.economy.leaderboard;
  for (const key of ["mode", "maxScore", "submitCooldownMs", "topLimit", "nicknameMaxLength", "dailyRewards"]) {
    assert.deepEqual(rules.RULES[key], client[key], "规则不一致：" + key);
  }
  assert.equal(rules.RULES.rewardRanks, 1000);
  assert.equal(rules.beijingDateKey(Date.UTC(2026, 11, 20, 15, 59)), "2026-12-20");
  assert.equal(rules.beijingDateKey(Date.UTC(2026, 11, 20, 16, 0)), "2026-12-21");
  assert.equal(rules.beijingDateKey(Date.UTC(2026, 11, 21, 16, 0)), "2026-12-22");
  assert.equal(rules.previousDateKey("2026-12-22"), "2026-12-21");
  assert.equal(rules.sanitizeNickname("<b>车长&\"x\"</b>"), "b车长x/b");
  assert.equal(rules.normalizeNickname("   "), "本机指挥官");
  assert.equal(rules.isValidDateKey("2026-02-30"), false);
  assert.equal(rules.isValidDateKey("2026-12-21"), true);
  assert.equal(rules.isValidPlayerId("p-abc_123"), true);
  assert.equal(rules.isValidPlayerId("x"), false);
  assert.equal(rules.parseScore("12.9"), 12);
  assert.equal(rules.parseScore(rules.RULES.maxScore + 1), null);
  const plaza = ReworkConfig.economy.leaderboard.plaza;
  for (const key of ["entryLimit", "maxEntryLimit", "historyDays", "sortModes", "commentMaxLength",
    "commentLimit", "commentCooldownMs", "announcementMaxLength", "announcementLimit"]) {
    assert.deepEqual(plazaRules.PLAZA_RULES[key], plaza[key], "广场规则不一致：" + key);
  }
});

test("健康检查、CORS 预检、错误方法与坏 JSON", async () => {
  const env = newEnvironment();
  const health = await call(env, "/health");
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  assert.equal(health.headers.get("access-control-allow-origin"), "*");
  const options = await call(env, "/api/leaderboard/submit", { method: "OPTIONS" });
  assert.equal(options.status, 204);
  assert.match(options.headers.get("access-control-allow-methods"), /POST/);
  const wrongMethod = await call(env, "/api/leaderboard/submit");
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.data.error, "method");
  const badJson = await call(env, "/api/leaderboard/submit", { method: "POST", body: "not-json" });
  assert.equal(badJson.status, 400);
  assert.equal(badJson.data.error, "bad_json");
  const missing = await call(env, "/api/nope");
  assert.equal(missing.status, 404);
});

test("提交校验、每日最高分、并列排序、冷却与榜单读取", async () => {
  const env = newEnvironment();
  let now = Date.parse("2026-12-21T12:00:00+08:00");
  const submit = (body) => call(env, "/api/leaderboard/submit", { method: "POST", body, now });

  let result = await submit({ playerId: "p-alpha", nickname: "  <b>甲&</b>  ", score: 120, mode: "endless" });
  assert.equal(result.status, 200);
  assert.equal(result.data.ok, true);
  assert.equal(result.data.rank, 1);
  assert.equal(result.data.nickname, "b甲/b");
  now += 1000;
  result = await submit({ playerId: "p-beta", nickname: "乙", score: 120, mode: "endless" });
  assert.equal(result.data.rank, 2, "同分先看更早的更新时间");
  now += 1000;
  result = await submit({ playerId: "p-gamma", nickname: "丙", score: 150, mode: "endless" });
  assert.equal(result.data.rank, 1);
  now += 1000;
  result = await submit({ playerId: "p-delta", nickname: "123456789012345", score: 1, mode: "endless" });
  assert.equal(result.data.nickname, "123456789012", "昵称截到 12 字");

  now += 11000;
  result = await submit({ playerId: "p-alpha", nickname: "甲", score: 50, mode: "endless" });
  assert.equal(result.data.ok, true);
  assert.equal(result.data.score, 120, "更低分不覆盖当日最高分");
  assert.equal(result.data.rank, 2, "alpha 的原始 updatedAt 更早，仍排在 beta 前");
  assert.equal(result.data.improved, false);
  now += 11000;
  result = await submit({ playerId: "p-alpha", nickname: "甲", score: 160, mode: "endless" });
  assert.equal(result.data.score, 160);
  assert.equal(result.data.rank, 1);
  assert.equal(result.data.improved, true);
  now += 1000;
  result = await submit({ playerId: "p-alpha", nickname: "甲", score: 170, mode: "endless" });
  assert.equal(result.status, 429);
  assert.equal(result.data.error, "rate");
  assert.equal(result.data.retryAt, now - 1000 + rules.RULES.submitCooldownMs);

  assert.equal((await submit({ playerId: "x", nickname: "坏", score: 1 })).data.error, "player");
  assert.equal((await submit({ playerId: "p-x1", nickname: "坏", score: 1, mode: "challenge" })).data.error, "mode");
  assert.equal((await submit({ playerId: "p-x2", nickname: "坏", score: -1 })).data.error, "score");
  assert.equal((await submit({ playerId: "p-x3", nickname: "坏", score: 100000001 })).data.error, "score");
  assert.equal((await submit({ playerId: "p-x4", nickname: "坏", score: "NaN" })).data.error, "score");

  const top = await call(env, "/api/leaderboard/top?limit=2", { now });
  assert.equal(top.status, 200);
  assert.equal(top.data.dayKey, "2026-12-21");
  assert.deepEqual(top.data.entries.map((entry) => entry.id), ["p-alpha", "p-gamma"]);
  assert.deepEqual(top.data.entries.map((entry) => entry.rank), [1, 2]);
  assert.equal(top.data.total, 4);
  assert.equal((await call(env, "/api/leaderboard/top?day=2026-02-30", { now })).status, 400);
  assert.equal((await call(env, "/api/leaderboard/top?limit=999", { now })).data.entries.length, 4);

  const me = await call(env, "/api/leaderboard/me?playerId=p-beta", { now });
  assert.equal(me.data.rank, 3);
  assert.equal(me.data.entry.score, 120);
  assert.deepEqual(me.data.pendingRewards, []);
  assert.equal((await call(env, "/api/leaderboard/me?playerId=x", { now })).status, 400);
  const nobody = await call(env, "/api/leaderboard/me?playerId=p-nobody", { now });
  assert.equal(nobody.data.rank, null);
  assert.equal(nobody.data.entry, null);
});

test("改昵称立即影响榜单显示，资料校验与昵称过滤", async () => {
  const env = newEnvironment();
  const now = Date.parse("2026-12-21T13:00:00+08:00");
  let result = await call(env, "/api/leaderboard/profile", { method: "POST", now, body: { playerId: "p-name", nickname: "  <i>旧名字</i> " } });
  assert.equal(result.data.ok, true);
  assert.equal(result.data.nickname, "i旧名字/i");
  result = await call(env, "/api/leaderboard/profile", { method: "POST", now, body: { playerId: "p-name", nickname: "新名字" } });
  assert.equal(result.data.nickname, "新名字");
  await call(env, "/api/leaderboard/submit", { method: "POST", now, body: { playerId: "p-name", nickname: "新名字", score: 777 } });
  result = await call(env, "/api/leaderboard/top", { now });
  assert.equal(result.data.entries[0].name, "新名字");
  assert.equal((await call(env, "/api/leaderboard/profile", { method: "POST", now, body: { playerId: "x", nickname: "a" } })).data.error, "player");
});

test("Cron 跨日结算、奖励表、幂等重跑与领取幂等", async () => {
  const env = newEnvironment();
  let now = Date.parse("2026-12-21T12:00:00+08:00");
  for (let index = 1; index <= 12; index += 1) {
    const id = "p-rank" + String(index).padStart(2, "0");
    const result = await call(env, "/api/leaderboard/submit", {
      method: "POST", now: now + index * 100,
      body: { playerId: id, nickname: "车长" + index, score: 1300 - index * 10, mode: "endless" }
    });
    assert.equal(result.data.ok, true);
  }
  // 北京 2026-12-22 00:00:01，正好是 UTC 16:00 的 Cron 时刻之后。
  now = Date.parse("2026-12-22T00:00:01+08:00");
  let waited = null;
  await worker.default.scheduled({ scheduledTime: now }, env, { waitUntil(promise) { waited = promise; } });
  assert.ok(waited, "scheduled() 把结算交给 waitUntil");
  await waited;
  const rows = env.raw.prepare("SELECT player_id, rank, parts, effect, label, claimed_at FROM daily_rewards WHERE day_key = ? ORDER BY rank").all("2026-12-21");
  assert.equal(rows.length, 12);
  assert.deepEqual(rows.slice(0, 3).map((row) => [row.rank, row.parts, row.effect]), [
    [1, 100, "shopFullUnlock"], [2, 90, "purchaseCards5"], [3, 80, "purchaseCards3"]
  ]);
  assert.equal(rows[3].parts, 60);
  assert.equal(rows[3].effect, "purchaseCards1");
  assert.equal(rows[9].parts, 60);
  assert.equal(rows[10].parts, 50);
  assert.equal(rows[10].effect, "frenzyNextBattle");
  assert.equal(rows[11].parts, 50);
  assert.equal(rows.every((row) => row.claimed_at === null), true);
  assert.equal(count(env, "SELECT COUNT(*) AS value FROM daily_settlements WHERE day_key = ?", "2026-12-21"), 1);

  await worker.default.scheduled({ scheduledTime: now + 60000 }, env, { waitUntil(promise) { waited = promise; } });
  await waited;
  assert.equal(count(env, "SELECT COUNT(*) AS value FROM daily_rewards WHERE day_key = ?", "2026-12-21"), 12, "重复 Cron 不重复发奖");
  assert.equal(count(env, "SELECT COUNT(*) AS value FROM daily_settlements WHERE day_key = ?", "2026-12-21"), 1);

  const me = await call(env, "/api/leaderboard/me?playerId=p-rank01", { now });
  assert.equal(me.data.rank, null, "新的一天还没有今日成绩");
  assert.deepEqual(me.data.pendingRewards.map((reward) => [reward.day, reward.rank, reward.parts, reward.effect]), [
    ["2026-12-21", 1, 100, "shopFullUnlock"]
  ]);
  let claimed = await call(env, "/api/leaderboard/claim", { method: "POST", now: now + 1000, body: { playerId: "p-rank01" } });
  assert.equal(claimed.status, 200);
  assert.equal(claimed.data.ok, true);
  assert.equal(claimed.data.parts, 100);
  assert.equal(claimed.data.effect, "shopFullUnlock");
  assert.equal(claimed.data.day, "2026-12-21");
  const again = await call(env, "/api/leaderboard/claim", { method: "POST", now: now + 2000, body: { playerId: "p-rank01" } });
  assert.equal(again.status, 200);
  assert.equal(again.data.error, "none");
  const explicitAgain = await call(env, "/api/leaderboard/claim", { method: "POST", now: now + 2000, body: { playerId: "p-rank01", dayKey: "2026-12-21" } });
  assert.equal(explicitAgain.status, 409);
  assert.equal(explicitAgain.data.error, "claimed");
  assert.equal((await call(env, "/api/leaderboard/me?playerId=p-rank01", { now: now + 3000 })).data.pendingRewards.length, 0);

  const second = await call(env, "/api/leaderboard/claim", { method: "POST", now: now + 3000, body: { playerId: "p-rank02", dayKey: "2026-12-21" } });
  assert.equal(second.data.parts, 90);
  assert.equal(second.data.effect, "purchaseCards5");
  assert.equal((await call(env, "/api/leaderboard/claim", { method: "POST", now, body: { playerId: "p-rank12", dayKey: "bad-day" } })).status, 400);
});

test("无 Cron 时由 me 懒结算，且奖励只取前 1000 名", async () => {
  const env = newEnvironment();
  const dayOne = "2026-12-21";
  let now = Date.parse("2026-12-21T15:00:00+08:00");
  const insertPlayer = env.raw.prepare("INSERT INTO players (id, nickname, created_at, updated_at, last_submit_at) VALUES (?, ?, ?, ?, ?)");
  const insertScore = env.raw.prepare("INSERT INTO scores (day_key, player_id, score, updated_at) VALUES (?, ?, ?, ?)");
  env.raw.exec("BEGIN");
  for (let index = 1; index <= 1005; index += 1) {
    const id = "p-bulk-" + String(index).padStart(4, "0");
    insertPlayer.run(id, "批量" + index, now, now, now);
    insertScore.run(dayOne, id, 200000 - index, now + index);
  }
  env.raw.exec("COMMIT");

  const nextDay = Date.parse("2026-12-22T00:00:02+08:00");
  const beforeMidnight = await call(env, "/api/leaderboard/me?playerId=p-bulk-0001", { now: Date.parse("2026-12-21T23:59:59+08:00") });
  assert.deepEqual(beforeMidnight.data.pendingRewards, [], "跨日前不结算");
  const lazy = await call(env, "/api/leaderboard/me?playerId=p-bulk-0001", { now: nextDay });
  assert.equal(lazy.data.pendingRewards.length, 1, "me 请求自动补结算");
  assert.equal(lazy.data.pendingRewards[0].parts, 100);
  assert.equal(count(env, "SELECT COUNT(*) AS value FROM daily_rewards WHERE day_key = ?", dayOne), 1000, "只结算前 1000 名");
  const last = env.raw.prepare("SELECT rank, parts FROM daily_rewards WHERE day_key = ? AND player_id = ?").get(dayOne, "p-bulk-1000");
  assert.equal(last.rank, 1000);
  assert.equal(last.parts, 5);
  assert.equal(env.raw.prepare("SELECT rank FROM daily_rewards WHERE day_key = ? AND player_id = ?").get(dayOne, "p-bulk-1001"), undefined);
});
