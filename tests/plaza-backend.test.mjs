import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const worker = await import(pathToFileURL(path.join(root, "cloudflare", "leaderboard-worker", "src", "index.js")).href);
const migrationsDir = path.join(root, "cloudflare", "leaderboard-worker", "migrations");
const migrationSql = fs.readdirSync(migrationsDir).filter((name) => /\.sql$/i.test(name)).sort()
  .map((name) => fs.readFileSync(path.join(migrationsDir, name), "utf8")).join("\n");
const ADMIN_TOKEN = "test-admin-token";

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

function newEnvironment(withAdmin = true) {
  const raw = new DatabaseSync(":memory:");
  raw.exec(migrationSql);
  return {
    DB: wrapDatabase(raw), raw, ALLOWED_ORIGIN: "*",
    ...(withAdmin ? { ADMIN_TOKEN } : {})
  };
}

async function call(env, pathname, options = {}) {
  const headers = Object.assign({ "content-type": "application/json" }, options.headers || {});
  if (options.adminToken) { headers.authorization = "Bearer " + options.adminToken; }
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

async function submit(env, now, playerId, nickname, score, level) {
  return call(env, "/api/leaderboard/submit", {
    method: "POST", now,
    body: { playerId, nickname, score, level, mode: "endless" }
  });
}

test("战报卡：最高关卡随最高分保存，支持排名/点赞/最新排序与历史日列表", async () => {
  const env = newEnvironment();
  const base = Date.parse("2026-12-21T12:00:00+08:00");
  let now = base;
  assert.equal((await submit(env, now, "p-alpha", "甲", 300, 7)).data.level, 7);
  now += 1000;
  assert.equal((await submit(env, now, "p-beta", "乙", 500, 4)).data.level, 4);
  now += 1000;
  assert.equal((await submit(env, now, "p-gamma", "丙", 300, 9)).data.level, 9);

  let top = await call(env, "/api/leaderboard/top?day=2026-12-21", { now });
  assert.deepEqual(top.data.entries.map((entry) => [entry.id, entry.level]),
    [["p-beta", 4], ["p-alpha", 7], ["p-gamma", 9]]);
  assert.equal((await call(env, "/api/leaderboard/me?playerId=p-alpha", { now })).data.entry.level, 7);

  now = base + 12000;
  let lower = await submit(env, now, "p-alpha", "甲", 100, 20);
  assert.equal(lower.data.score, 300, "低分不覆盖最高分");
  assert.equal(lower.data.level, 7, "低分也不覆盖最高分时的关卡");
  assert.equal(lower.data.improved, false);
  now += 11000;
  let equal = await submit(env, now, "p-alpha", "甲", 300, 9);
  assert.equal(equal.data.score, 300);
  assert.equal(equal.data.level, 9, "同分时取更高的已上报关卡");
  assert.equal(equal.data.improved, false);

  let result = await call(env, "/api/leaderboard/plaza/like", {
    method: "POST", now: now + 1000,
    body: { playerId: "p-beta", nickname: "乙", dayKey: "2026-12-21", targetId: "p-alpha", liked: true }
  });
  assert.equal(result.data.ok, true);
  assert.equal(result.data.likeCount, 1);
  result = await call(env, "/api/leaderboard/plaza/like", {
    method: "POST", now: now + 1500,
    body: { playerId: "p-beta", nickname: "乙", dayKey: "2026-12-21", targetId: "p-alpha", liked: true }
  });
  assert.equal(result.data.likeCount, 1, "重复点赞幂等");
  await call(env, "/api/leaderboard/plaza/like", {
    method: "POST", now: now + 1600,
    body: { playerId: "p-alpha", nickname: "甲", dayKey: "2026-12-21", targetId: "p-gamma", liked: true }
  });
  await call(env, "/api/leaderboard/plaza/like", {
    method: "POST", now: now + 1700,
    body: { playerId: "p-beta", nickname: "乙", dayKey: "2026-12-21", targetId: "p-gamma", liked: true }
  });

  let plaza = await call(env, "/api/leaderboard/plaza?day=2026-12-21&playerId=p-beta", { now: now + 2000 });
  assert.equal(plaza.data.dayKey, "2026-12-21");
  assert.equal(plaza.data.today, "2026-12-21");
  assert.equal(plaza.data.total, 3);
  assert.deepEqual(plaza.data.entries.map((entry) => [entry.id, entry.rank, entry.level, entry.likeCount, entry.likedByMe]), [
    ["p-beta", 1, 4, 0, false],
    ["p-gamma", 2, 9, 2, true],
    ["p-alpha", 3, 9, 1, true]
  ]);

  plaza = await call(env, "/api/leaderboard/plaza?day=2026-12-21&sort=likes&playerId=p-beta", { now: now + 2000 });
  assert.deepEqual(plaza.data.entries.map((entry) => [entry.id, entry.rank, entry.likeCount]), [
    ["p-gamma", 2, 2], ["p-alpha", 3, 1], ["p-beta", 1, 0]
  ]);
  plaza = await call(env, "/api/leaderboard/plaza?day=2026-12-21&sort=new&limit=2", { now: now + 2000 });
  assert.deepEqual(plaza.data.entries.map((entry) => entry.id), ["p-alpha", "p-gamma"]);

  result = await call(env, "/api/leaderboard/plaza/like", {
    method: "POST", now: now + 3000,
    body: { playerId: "p-beta", dayKey: "2026-12-21", targetId: "p-alpha", liked: false }
  });
  assert.equal(result.data.likeCount, 0);
  plaza = await call(env, "/api/leaderboard/plaza?day=2026-12-21&playerId=p-beta", { now: now + 3000 });
  assert.equal(plaza.data.entries.find((entry) => entry.id === "p-alpha").likedByMe, false);
  assert.equal((await call(env, "/api/leaderboard/plaza?sort=hot", { now })).status, 400);
  assert.equal((await call(env, "/api/leaderboard/plaza?day=2026-02-30", { now })).status, 400);
  assert.equal((await call(env, "/api/leaderboard/plaza?playerId=x", { now })).status, 400);
  assert.equal((await call(env, "/api/leaderboard/plaza/like", {
    method: "POST", now, body: { playerId: "p-beta", targetId: "p-nobody", liked: true }
  })).status, 404);
  assert.equal((await call(env, "/api/leaderboard/plaza/like", {
    method: "POST", now, body: { playerId: "p-beta", targetId: "p-alpha", liked: "yes" }
  })).status, 400);

  const nextDay = Date.parse("2026-12-22T00:00:05+08:00");
  const today = await call(env, "/api/leaderboard/plaza?playerId=p-beta", { now: nextDay });
  assert.equal(today.data.dayKey, "2026-12-22");
  assert.deepEqual(today.data.entries, []);
  const history = today.data.days.find((day) => day.dayKey === "2026-12-21");
  assert.equal(history.players, 3);
  assert.equal(history.highScore, 500);
  assert.equal(history.settled, true, "查询广场会懒结算历史日");
  const past = await call(env, "/api/leaderboard/plaza?day=2026-12-21&limit=1", { now: nextDay });
  assert.equal(past.data.total, 3);
  assert.equal(past.data.entries.length, 1);
  assert.equal(past.data.entries[0].id, "p-beta");
});

test("评论：内容校验、5s 冷却、作者删除、管理员屏蔽/恢复/删除与隐藏读取", async () => {
  const env = newEnvironment();
  const base = Date.parse("2026-12-21T12:00:00+08:00");
  await submit(env, base, "p-alpha", "甲", 300, 3);
  await submit(env, base + 100, "p-beta", "乙", 200, 2);
  let result = await call(env, "/api/leaderboard/plaza/comment", {
    method: "POST", now: base + 1000,
    body: { playerId: "p-beta", nickname: "乙", dayKey: "2026-12-21", targetId: "p-alpha", content: "  加油\n铁骑  " }
  });
  assert.equal(result.status, 200);
  const firstId = result.data.comment.id;
  assert.equal(result.data.comment.content, "加油 铁骑");
  assert.equal(result.data.commentCount, 1);

  result = await call(env, "/api/leaderboard/plaza/comment", {
    method: "POST", now: base + 2000,
    body: { playerId: "p-beta", nickname: "乙", dayKey: "2026-12-21", targetId: "p-alpha", content: "太快" }
  });
  assert.equal(result.status, 429);
  assert.equal(result.data.error, "rate");
  assert.equal(result.data.retryAt, base + 6000);
  for (const [content, error] of [["", "empty"], ["x".repeat(121), "too_long"], ["加 微 信 领福利", "blocked"]]) {
    result = await call(env, "/api/leaderboard/plaza/comment", {
      method: "POST", now: base + 7000,
      body: { playerId: "p-beta", dayKey: "2026-12-21", targetId: "p-alpha", content }
    });
    assert.equal(result.status, 400);
    assert.equal(result.data.error, error);
  }
  result = await call(env, "/api/leaderboard/plaza/comment", {
    method: "POST", now: base + 7000,
    body: { playerId: "p-beta", nickname: "乙", dayKey: "2026-12-21", targetId: "p-alpha", content: "第二条" }
  });
  assert.equal(result.status, 200);
  const secondId = result.data.comment.id;

  let comments = await call(env, "/api/leaderboard/plaza/comments?day=2026-12-21&playerId=p-alpha", { now: base + 7100 });
  assert.deepEqual(comments.data.comments.map((comment) => comment.id), [firstId, secondId]);
  assert.equal((await call(env, "/api/leaderboard/plaza/comment/delete", {
    method: "POST", now: base + 7200, body: { playerId: "p-gamma", commentId: firstId }
  })).status, 403);
  result = await call(env, "/api/leaderboard/plaza/comment/delete", {
    method: "POST", now: base + 7300, body: { playerId: "p-beta", commentId: firstId }
  });
  assert.equal(result.data.ok, true);
  comments = await call(env, "/api/leaderboard/plaza/comments?day=2026-12-21&playerId=p-alpha", { now: base + 7400 });
  assert.deepEqual(comments.data.comments.map((comment) => comment.id), [secondId]);

  result = await call(env, "/api/leaderboard/plaza/comment", {
    method: "POST", now: base + 13000,
    body: { playerId: "p-beta", nickname: "乙", dayKey: "2026-12-21", targetId: "p-alpha", content: "待审核评论" }
  });
  const thirdId = result.data.comment.id;
  assert.equal((await call(env, "/api/leaderboard/plaza/admin/comment", {
    method: "POST", now: base + 13100, body: { action: "hide", commentId: thirdId }
  })).status, 401);
  assert.equal((await call(env, "/api/leaderboard/plaza/admin/comment", {
    method: "POST", now: base + 13100, adminToken: "wrong", body: { action: "hide", commentId: thirdId }
  })).status, 401);
  result = await call(env, "/api/leaderboard/plaza/admin/comment", {
    method: "POST", now: base + 13200, adminToken: ADMIN_TOKEN, body: { action: "hide", commentId: thirdId }
  });
  assert.equal(result.data.ok, true);
  assert.equal(result.data.hidden, true);
  comments = await call(env, "/api/leaderboard/plaza/comments?day=2026-12-21&playerId=p-alpha", { now: base + 13300 });
  assert.deepEqual(comments.data.comments.map((comment) => comment.id), [secondId]);
  assert.equal(comments.data.total, 1);
  assert.equal((await call(env, "/api/leaderboard/plaza/comments?day=2026-12-21&playerId=p-alpha&includeHidden=1", {
    now: base + 13300
  })).status, 401);
  comments = await call(env, "/api/leaderboard/plaza/comments?day=2026-12-21&playerId=p-alpha&includeHidden=1", {
    now: base + 13300, adminToken: ADMIN_TOKEN
  });
  assert.deepEqual(comments.data.comments.map((comment) => [comment.id, comment.hidden]), [[secondId, false], [thirdId, true]]);
  const plaza = await call(env, "/api/leaderboard/plaza?day=2026-12-21", { now: base + 13400 });
  assert.equal(plaza.data.entries.find((entry) => entry.id === "p-alpha").commentCount, 1, "被屏蔽评论不计入公开评论数");

  result = await call(env, "/api/leaderboard/plaza/admin/comment", {
    method: "POST", now: base + 14000, adminToken: ADMIN_TOKEN, body: { action: "unhide", commentId: thirdId }
  });
  assert.equal(result.data.hidden, false);
  comments = await call(env, "/api/leaderboard/plaza/comments?day=2026-12-21&playerId=p-alpha", { now: base + 14100 });
  assert.deepEqual(comments.data.comments.map((comment) => comment.id), [secondId, thirdId]);
  result = await call(env, "/api/leaderboard/plaza/admin/comment", {
    method: "POST", now: base + 14200, adminToken: ADMIN_TOKEN, body: { action: "delete", commentId: thirdId }
  });
  assert.equal(result.data.deleted, true);
  comments = await call(env, "/api/leaderboard/plaza/comments?day=2026-12-21&playerId=p-alpha&includeHidden=1", {
    now: base + 14300, adminToken: ADMIN_TOKEN
  });
  assert.deepEqual(comments.data.comments.map((comment) => comment.id), [secondId]);
  assert.equal((await call(env, "/api/leaderboard/plaza/admin/comment", {
    method: "POST", now: base + 14400, adminToken: ADMIN_TOKEN, body: { action: "hide", commentId: 99999 }
  })).status, 404);
  assert.equal((await call(env, "/api/leaderboard/plaza/comment", {
    method: "POST", now: base + 15000, body: { playerId: "p-beta", targetId: "p-nobody", content: "无战报" }
  })).status, 404);

  const unconfigured = newEnvironment(false);
  assert.equal((await call(unconfigured, "/api/leaderboard/plaza/admin/verify", {
    method: "POST", now: base, adminToken: "anything"
  })).status, 503);
  const preflight = await call(env, "/api/leaderboard/plaza/admin/verify", { method: "OPTIONS", now: base });
  assert.match(preflight.headers.get("access-control-allow-headers"), /authorization/i);
});

test("公告：管理员创建、置顶/取消置顶/删除，公开列表置顶优先且无口令不能管理", async () => {
  const env = newEnvironment();
  const base = Date.parse("2026-12-21T12:00:00+08:00");
  assert.equal((await call(env, "/api/leaderboard/plaza/admin/verify", { method: "POST", now: base })).status, 401);
  assert.equal((await call(env, "/api/leaderboard/plaza/admin/verify", {
    method: "POST", now: base, adminToken: "wrong"
  })).status, 401);
  let result = await call(env, "/api/leaderboard/plaza/admin/verify", {
    method: "POST", now: base, adminToken: ADMIN_TOKEN
  });
  assert.equal(result.data.admin, true);
  assert.ok(result.data.capabilities.includes("hide_comment"));
  assert.ok(result.data.capabilities.includes("announce"));

  result = await call(env, "/api/leaderboard/plaza/admin/announcement", {
    method: "POST", now: base + 1000, adminToken: ADMIN_TOKEN,
    body: { action: "create", content: "第一条公告\n欢迎来到每日战报广场" }
  });
  assert.equal(result.data.ok, true);
  const firstId = result.data.announcement.id;
  assert.equal(result.data.announcement.pinned, true, "新公告默认置顶");
  result = await call(env, "/api/leaderboard/plaza/admin/announcement", {
    method: "POST", now: base + 2000, adminToken: ADMIN_TOKEN,
    body: { action: "create", content: "第二条公告", pinned: false }
  });
  const secondId = result.data.announcement.id;
  assert.equal(result.data.announcement.pinned, false);

  let plaza = await call(env, "/api/leaderboard/plaza", { now: base + 2100 });
  assert.deepEqual(plaza.data.announcements.map((item) => item.id), [firstId, secondId]);
  assert.match(plaza.data.announcements[0].content, /第一条公告\n欢迎/);

  result = await call(env, "/api/leaderboard/plaza/admin/announcement", {
    method: "POST", now: base + 3000, adminToken: ADMIN_TOKEN, body: { action: "pin", id: secondId }
  });
  assert.equal(result.data.announcement.pinned, true);
  plaza = await call(env, "/api/leaderboard/plaza", { now: base + 3100 });
  assert.deepEqual(plaza.data.announcements.map((item) => item.id), [secondId, firstId], "较新置顶优先");
  result = await call(env, "/api/leaderboard/plaza/admin/announcement", {
    method: "POST", now: base + 4000, adminToken: ADMIN_TOKEN, body: { action: "unpin", id: firstId }
  });
  assert.equal(result.data.announcement.pinned, false);
  plaza = await call(env, "/api/leaderboard/plaza", { now: base + 4100 });
  assert.deepEqual(plaza.data.announcements.map((item) => [item.id, item.pinned]), [[secondId, true], [firstId, false]]);
  result = await call(env, "/api/leaderboard/plaza/admin/announcement", {
    method: "POST", now: base + 5000, adminToken: ADMIN_TOKEN, body: { action: "delete", id: secondId }
  });
  assert.equal(result.data.deleted, true);
  plaza = await call(env, "/api/leaderboard/plaza", { now: base + 5100 });
  assert.deepEqual(plaza.data.announcements.map((item) => item.id), [firstId]);

  assert.equal((await call(env, "/api/leaderboard/plaza/admin/announcement", {
    method: "POST", now: base + 6000, body: { action: "create", content: "没有口令" }
  })).status, 401);
  assert.equal((await call(env, "/api/leaderboard/plaza/admin/announcement", {
    method: "POST", now: base + 6000, adminToken: ADMIN_TOKEN, body: { action: "create", content: "x".repeat(501) }
  })).data.error, "too_long");
  assert.equal((await call(env, "/api/leaderboard/plaza/admin/announcement", {
    method: "POST", now: base + 6000, adminToken: ADMIN_TOKEN, body: { action: "create", content: "博彩推广" }
  })).data.error, "blocked");
});
