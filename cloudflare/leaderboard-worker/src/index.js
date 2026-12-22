import {
  RULES,
  beijingDateKey,
  getLeaderboardReward,
  isValidDateKey,
  isValidPlayerId,
  normalizeNickname,
  parseScore
} from "./leaderboard.js";
import {
  PLAZA_RULES,
  normalizeSort,
  parseLevel,
  parsePositiveId,
  validateAnnouncement,
  validateComment
} from "./plaza.js";

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store"
};

function responseHeaders(env, extra) {
  const origin = env && env.ALLOWED_ORIGIN ? String(env.ALLOWED_ORIGIN) : "*";
  return Object.assign({}, JSON_HEADERS, {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, authorization",
    "access-control-max-age": "86400"
  }, extra || {});
}

function json(data, status, env) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: responseHeaders(env)
  });
}

async function readJson(request) {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 8192) { return null; }
  try {
    const body = await request.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch (error) {
    return null;
  }
}

function adminTokenFrom(request) {
  const header = String(request.headers.get("authorization") || "").trim();
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : "";
}

function constantTimeEqual(left, right) {
  const a = String(left || "");
  const b = String(right || "");
  if (!a || !b) { return false; }
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    diff |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  }
  return diff === 0;
}

function authorizeAdmin(request, env) {
  const expected = env && typeof env.ADMIN_TOKEN === "string" ? env.ADMIN_TOKEN : "";
  if (!expected) { return { ok: false, status: 503, error: "admin_unconfigured" }; }
  const provided = adminTokenFrom(request);
  if (!provided || !constantTimeEqual(provided, expected)) {
    return { ok: false, status: 401, error: "unauthorized" };
  }
  return { ok: true };
}

async function upsertPlayer(DB, playerId, nickname, now) {
  const normalized = normalizeNickname(nickname);
  await DB.prepare(
    "INSERT INTO players (id, nickname, created_at, updated_at, last_submit_at) VALUES (?, ?, ?, ?, 0) " +
    "ON CONFLICT(id) DO UPDATE SET nickname = excluded.nickname, updated_at = excluded.updated_at"
  ).bind(playerId, normalized, now, now).run();
  return normalized;
}

async function reportExists(DB, dayKey, playerId) {
  const row = await DB.prepare("SELECT 1 AS found FROM scores WHERE day_key = ? AND player_id = ?")
    .bind(dayKey, playerId).first();
  return Boolean(row);
}

async function getVisibleCommentCount(DB, dayKey, targetId) {
  const row = await DB.prepare(
    "SELECT COUNT(*) AS total FROM report_comments " +
    "WHERE day_key = ? AND report_player_id = ? AND deleted_at IS NULL AND hidden_at IS NULL"
  ).bind(dayKey, targetId).first();
  return Number(row && row.total || 0);
}

async function getRank(DB, dayKey, playerId, score, updatedAt) {
  const row = await DB.prepare(
    "SELECT COUNT(*) AS better FROM scores WHERE day_key = ? AND (" +
    "score > ? OR (score = ? AND (updated_at < ? OR (updated_at = ? AND player_id < ?))))"
  ).bind(dayKey, score, score, updatedAt, updatedAt, playerId).first();
  return Number(row && row.better || 0) + 1;
}

// 结算所有早于北京今天的成绩日；幂等，Cron 漏跑时由下一次 API 请求补结算。
export async function settlePastDays(DB, now) {
  const today = beijingDateKey(now);
  const days = await DB.prepare(
    "SELECT DISTINCT day_key FROM scores WHERE day_key < ? ORDER BY day_key ASC"
  ).bind(today).all();
  const settled = [];
  for (const item of days.results || []) {
    const dayKey = item.day_key;
    const done = await DB.prepare("SELECT day_key FROM daily_settlements WHERE day_key = ?").bind(dayKey).first();
    if (done) { continue; }
    const ranked = await DB.prepare(
      "SELECT player_id, score, updated_at FROM scores WHERE day_key = ? " +
      "ORDER BY score DESC, updated_at ASC, player_id ASC LIMIT ?"
    ).bind(dayKey, RULES.rewardRanks).all();
    const rows = ranked.results || [];
    const statements = [];
    rows.forEach(function (row, index) {
      const reward = getLeaderboardReward(index + 1);
      if (!reward.parts && !reward.effect) { return; }
      statements.push(DB.prepare(
        "INSERT OR IGNORE INTO daily_rewards " +
        "(day_key, player_id, rank, parts, effect, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).bind(dayKey, row.player_id, index + 1, reward.parts, reward.effect, reward.label, now));
    });
    statements.push(DB.prepare(
      "INSERT OR IGNORE INTO daily_settlements (day_key, settled_at, players) VALUES (?, ?, ?)"
    ).bind(dayKey, now, rows.length));
    // 最多 1000 名 + 1 条结算记录；分块写入，避免单次 batch 过大。整段幂等，重跑安全。
    for (let offset = 0; offset < statements.length; offset += 100) {
      await DB.batch(statements.slice(offset, offset + 100));
    }
    settled.push(dayKey);
  }
  return { ok: true, settled: settled };
}

async function handleSubmit(request, env, now) {
  const body = await readJson(request);
  if (!body) { return json({ ok: false, error: "bad_json" }, 400, env); }
  const mode = body.mode === undefined ? RULES.mode : String(body.mode);
  if (mode !== RULES.mode) { return json({ ok: false, error: "mode" }, 400, env); }
  if (!isValidPlayerId(body.playerId)) { return json({ ok: false, error: "player" }, 400, env); }
  const score = parseScore(body.score);
  if (score === null) { return json({ ok: false, error: "score" }, 400, env); }
  const playerId = body.playerId;
  const nickname = normalizeNickname(body.nickname);
  const incomingLevel = parseLevel(body.level);
  const dayKey = beijingDateKey(now);
  const DB = env.DB;

  const existing = await DB.prepare("SELECT nickname, last_submit_at FROM players WHERE id = ?").bind(playerId).first();
  if (existing && Number(existing.last_submit_at) > 0) {
    const elapsed = now - Number(existing.last_submit_at);
    if (elapsed >= 0 && elapsed < RULES.submitCooldownMs) {
      return json({
        ok: false,
        error: "rate",
        retryAt: Number(existing.last_submit_at) + RULES.submitCooldownMs
      }, 429, env);
    }
  }
  await DB.prepare(
    "INSERT INTO players (id, nickname, created_at, updated_at, last_submit_at) VALUES (?, ?, ?, ?, ?) " +
    "ON CONFLICT(id) DO UPDATE SET nickname = excluded.nickname, updated_at = excluded.updated_at, " +
    "last_submit_at = excluded.last_submit_at"
  ).bind(playerId, nickname, now, now, now).run();

  const previous = await DB.prepare(
    "SELECT score, updated_at, level FROM scores WHERE day_key = ? AND player_id = ?"
  ).bind(dayKey, playerId).first();
  let finalScore = previous ? Number(previous.score) : score;
  let finalUpdatedAt = previous ? Number(previous.updated_at) : now;
  let finalLevel = previous ? Number(previous.level) || 0 : 0;
  let improved = !previous;
  if (!previous || score >= Number(previous.score)) {
    improved = !previous || score > Number(previous.score);
    finalScore = score;
    finalUpdatedAt = now;
    if (incomingLevel !== null) {
      finalLevel = previous && score === Number(previous.score) ?
        Math.max(Number(previous.level) || 0, incomingLevel) : incomingLevel;
    }
    await DB.prepare(
      "INSERT INTO scores (day_key, player_id, score, updated_at, level) VALUES (?, ?, ?, ?, ?) " +
      "ON CONFLICT(day_key, player_id) DO UPDATE SET score = excluded.score, " +
      "updated_at = excluded.updated_at, level = excluded.level"
    ).bind(dayKey, playerId, finalScore, finalUpdatedAt, finalLevel).run();
  }
  const rank = await getRank(DB, dayKey, playerId, finalScore, finalUpdatedAt);
  return json({
    ok: true, rank: rank, score: finalScore, updatedAt: finalUpdatedAt,
    dayKey: dayKey, nickname: nickname, improved: improved, level: finalLevel
  }, 200, env);
}

async function handleTop(url, env, now) {
  const dayParam = url.searchParams.get("day");
  if (dayParam !== null && !isValidDateKey(dayParam)) {
    return json({ ok: false, error: "invalid_day" }, 400, env);
  }
  const dayKey = dayParam || beijingDateKey(now);
  const rawLimit = Number(url.searchParams.get("limit"));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ?
    Math.min(RULES.maxTopLimit, Math.floor(rawLimit)) : RULES.topLimit;
  const DB = env.DB;
  await settlePastDays(DB, now);
  const rows = await DB.prepare(
    "SELECT s.player_id AS id, p.nickname AS name, s.score AS score, s.level AS level, s.updated_at AS updatedAt " +
    "FROM scores s JOIN players p ON p.id = s.player_id WHERE s.day_key = ? " +
    "ORDER BY s.score DESC, s.updated_at ASC, s.player_id ASC LIMIT ?"
  ).bind(dayKey, limit).all();
  const totalRow = await DB.prepare("SELECT COUNT(*) AS total FROM scores WHERE day_key = ?").bind(dayKey).first();
  const entries = (rows.results || []).map(function (row, index) {
    return {
      id: String(row.id),
      name: normalizeNickname(row.name),
      score: Number(row.score),
      level: Number(row.level) || 0,
      updatedAt: Number(row.updatedAt),
      rank: index + 1
    };
  });
  return json({
    ok: true, dayKey: dayKey, entries: entries,
    total: Number(totalRow && totalRow.total || 0), serverTime: now
  }, 200, env);
}

async function handleMe(url, env, now) {
  const playerId = url.searchParams.get("playerId");
  if (!isValidPlayerId(playerId)) { return json({ ok: false, error: "player" }, 400, env); }
  const DB = env.DB;
  await settlePastDays(DB, now);
  const dayKey = beijingDateKey(now);
  const row = await DB.prepare(
    "SELECT s.score AS score, s.level AS level, s.updated_at AS updatedAt, p.nickname AS nickname " +
    "FROM scores s JOIN players p ON p.id = s.player_id WHERE s.day_key = ? AND s.player_id = ?"
  ).bind(dayKey, playerId).first();
  let entry = null;
  let rank = null;
  if (row) {
    const score = Number(row.score);
    const updatedAt = Number(row.updatedAt);
    rank = await getRank(DB, dayKey, playerId, score, updatedAt);
    entry = {
      id: playerId, name: normalizeNickname(row.nickname), score: score,
      level: Number(row.level) || 0, updatedAt: updatedAt, rank: rank
    };
  }
  const pending = await DB.prepare(
    "SELECT day_key AS day, rank, parts, effect, label FROM daily_rewards " +
    "WHERE player_id = ? AND claimed_at IS NULL ORDER BY day_key ASC"
  ).bind(playerId).all();
  const pendingRewards = (pending.results || []).map(function (reward) {
    return {
      day: reward.day, rank: Number(reward.rank), parts: Number(reward.parts),
      effect: reward.effect || null, label: reward.label || ""
    };
  });
  return json({
    ok: true, dayKey: dayKey, rank: rank, entry: entry,
    pendingRewards: pendingRewards, serverTime: now
  }, 200, env);
}

async function handleProfile(request, env, now) {
  const body = await readJson(request);
  if (!body) { return json({ ok: false, error: "bad_json" }, 400, env); }
  if (!isValidPlayerId(body.playerId)) { return json({ ok: false, error: "player" }, 400, env); }
  const nickname = normalizeNickname(body.nickname);
  await env.DB.prepare(
    "INSERT INTO players (id, nickname, created_at, updated_at, last_submit_at) VALUES (?, ?, ?, ?, 0) " +
    "ON CONFLICT(id) DO UPDATE SET nickname = excluded.nickname, updated_at = excluded.updated_at"
  ).bind(body.playerId, nickname, now, now).run();
  return json({ ok: true, playerId: body.playerId, nickname: nickname }, 200, env);
}

async function handleClaim(request, env, now) {
  const body = await readJson(request);
  if (!body) { return json({ ok: false, error: "bad_json" }, 400, env); }
  if (!isValidPlayerId(body.playerId)) { return json({ ok: false, error: "player" }, 400, env); }
  if (body.dayKey !== undefined && body.dayKey !== null && !isValidDateKey(body.dayKey)) {
    return json({ ok: false, error: "invalid_day" }, 400, env);
  }
  const DB = env.DB;
  await settlePastDays(DB, now);
  let row;
  if (body.dayKey) {
    row = await DB.prepare(
      "SELECT day_key, rank, parts, effect, label, claimed_at FROM daily_rewards " +
      "WHERE player_id = ? AND day_key = ?"
    ).bind(body.playerId, body.dayKey).first();
  } else {
    row = await DB.prepare(
      "SELECT day_key, rank, parts, effect, label, claimed_at FROM daily_rewards " +
      "WHERE player_id = ? AND claimed_at IS NULL ORDER BY day_key ASC LIMIT 1"
    ).bind(body.playerId).first();
  }
  if (!row) { return json({ ok: false, error: "none" }, 200, env); }
  if (row.claimed_at) { return json({ ok: false, error: "claimed" }, 409, env); }
  const updated = await DB.prepare(
    "UPDATE daily_rewards SET claimed_at = ? WHERE day_key = ? AND player_id = ? AND claimed_at IS NULL"
  ).bind(now, row.day_key, body.playerId).run();
  if (!updated.meta || !updated.meta.changes) {
    return json({ ok: false, error: "claimed" }, 409, env);
  }
  return json({
    ok: true, day: row.day_key, rank: Number(row.rank), parts: Number(row.parts),
    effect: row.effect || null, label: row.label || "", claimedAt: now
  }, 200, env);
}

function announcementFromRow(row) {
  if (!row) { return null; }
  return {
    id: Number(row.id),
    content: String(row.content || ""),
    createdAt: Number(row.createdAt) || 0,
    updatedAt: Number(row.updatedAt) || 0,
    pinnedAt: row.pinnedAt === null || row.pinnedAt === undefined ? null : Number(row.pinnedAt),
    pinned: row.pinnedAt !== null && row.pinnedAt !== undefined
  };
}

async function loadAnnouncements(DB, limit) {
  const rows = await DB.prepare(
    "SELECT id, content, created_at AS createdAt, updated_at AS updatedAt, pinned_at AS pinnedAt " +
    "FROM plaza_announcements WHERE deleted_at IS NULL AND hidden_at IS NULL " +
    "ORDER BY CASE WHEN pinned_at IS NULL THEN 1 ELSE 0 END ASC, pinned_at DESC, created_at DESC, id DESC LIMIT ?"
  ).bind(limit).all();
  return (rows.results || []).map(announcementFromRow);
}

async function loadAnnouncementById(DB, id) {
  const row = await DB.prepare(
    "SELECT id, content, created_at AS createdAt, updated_at AS updatedAt, pinned_at AS pinnedAt " +
    "FROM plaza_announcements WHERE id = ?"
  ).bind(id).first();
  return announcementFromRow(row);
}

async function loadPlazaDays(DB, today) {
  const rows = await DB.prepare(
    "SELECT s.day_key AS dayKey, COUNT(*) AS players, MAX(s.score) AS highScore, " +
    "MAX(s.updated_at) AS lastUpdatedAt, CASE WHEN ds.day_key IS NULL THEN 0 ELSE 1 END AS settled " +
    "FROM scores s LEFT JOIN daily_settlements ds ON ds.day_key = s.day_key " +
    "GROUP BY s.day_key ORDER BY s.day_key DESC LIMIT ?"
  ).bind(PLAZA_RULES.historyDays).all();
  let days = (rows.results || []).map(function (row) {
    return {
      dayKey: String(row.dayKey),
      players: Number(row.players) || 0,
      highScore: Number(row.highScore) || 0,
      lastUpdatedAt: Number(row.lastUpdatedAt) || 0,
      settled: Boolean(Number(row.settled))
    };
  });
  if (!days.some(function (day) { return day.dayKey === today; })) {
    days.unshift({ dayKey: today, players: 0, highScore: 0, lastUpdatedAt: 0, settled: false });
  }
  return days.slice(0, PLAZA_RULES.historyDays);
}

async function handlePlaza(url, env, now) {
  const DB = env.DB;
  const dayParam = url.searchParams.get("day");
  if (dayParam !== null && dayParam !== "" && !isValidDateKey(dayParam)) {
    return json({ ok: false, error: "invalid_day" }, 400, env);
  }
  const sortParam = url.searchParams.get("sort");
  const sort = sortParam === null || sortParam === "" ? "rank" : normalizeSort(sortParam);
  if (!sort) { return json({ ok: false, error: "invalid_sort" }, 400, env); }
  const viewerRaw = url.searchParams.get("playerId");
  let viewerId = "";
  if (viewerRaw !== null && viewerRaw !== "") {
    if (!isValidPlayerId(viewerRaw)) { return json({ ok: false, error: "player" }, 400, env); }
    viewerId = viewerRaw;
  }
  const rawLimit = Number(url.searchParams.get("limit"));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ?
    Math.min(PLAZA_RULES.maxEntryLimit, Math.floor(rawLimit)) : PLAZA_RULES.entryLimit;
  const today = beijingDateKey(now);
  const dayKey = dayParam || today;
  await settlePastDays(DB, now);
  const orderBy = sort === "likes" ? "likeCount DESC, rank ASC" :
    (sort === "new" ? "updatedAt DESC, rank ASC" : "rank ASC");
  const rows = await DB.prepare(
    "SELECT id, name, score, level, updatedAt, rank, likeCount, commentCount, likedByMe FROM (" +
    "SELECT s.player_id AS id, p.nickname AS name, s.score AS score, s.level AS level, " +
    "s.updated_at AS updatedAt, ROW_NUMBER() OVER " +
    "(ORDER BY s.score DESC, s.updated_at ASC, s.player_id ASC) AS rank, " +
    "(SELECT COUNT(*) FROM report_likes l WHERE l.day_key = s.day_key AND l.report_player_id = s.player_id) AS likeCount, " +
    "(SELECT COUNT(*) FROM report_comments c WHERE c.day_key = s.day_key AND c.report_player_id = s.player_id " +
    "AND c.deleted_at IS NULL AND c.hidden_at IS NULL) AS commentCount, " +
    "CASE WHEN ? <> '' AND EXISTS (SELECT 1 FROM report_likes l2 WHERE l2.day_key = s.day_key " +
    "AND l2.report_player_id = s.player_id AND l2.liker_id = ?) THEN 1 ELSE 0 END AS likedByMe " +
    "FROM scores s JOIN players p ON p.id = s.player_id WHERE s.day_key = ?" +
    ") q ORDER BY " + orderBy + " LIMIT ?"
  ).bind(viewerId, viewerId, dayKey, limit).all();
  const entries = (rows.results || []).map(function (row) {
    return {
      id: String(row.id),
      name: normalizeNickname(row.name),
      score: Number(row.score) || 0,
      level: Number(row.level) || 0,
      updatedAt: Number(row.updatedAt) || 0,
      rank: Number(row.rank) || 1,
      likeCount: Number(row.likeCount) || 0,
      commentCount: Number(row.commentCount) || 0,
      likedByMe: Boolean(Number(row.likedByMe))
    };
  });
  const totalRow = await DB.prepare("SELECT COUNT(*) AS total FROM scores WHERE day_key = ?").bind(dayKey).first();
  return json({
    ok: true, dayKey: dayKey, today: today, sort: sort,
    entries: entries, total: Number(totalRow && totalRow.total || 0),
    announcements: await loadAnnouncements(DB, PLAZA_RULES.announcementLimit),
    days: await loadPlazaDays(DB, today),
    viewerId: viewerId || null, serverTime: now
  }, 200, env);
}

async function handlePlazaComments(request, url, env, now) {
  const DB = env.DB;
  const dayParam = url.searchParams.get("day");
  if (dayParam !== null && dayParam !== "" && !isValidDateKey(dayParam)) {
    return json({ ok: false, error: "invalid_day" }, 400, env);
  }
  const targetId = url.searchParams.get("playerId");
  if (!isValidPlayerId(targetId)) { return json({ ok: false, error: "player" }, 400, env); }
  const includeHidden = url.searchParams.get("includeHidden") === "1";
  if (includeHidden) {
    const auth = authorizeAdmin(request, env);
    if (!auth.ok) { return json({ ok: false, error: auth.error }, auth.status, env); }
  }
  const dayKey = dayParam || beijingDateKey(now);
  if (!await reportExists(DB, dayKey, targetId)) {
    return json({ ok: false, error: "report_not_found" }, 404, env);
  }
  let sql = "SELECT c.id AS id, c.author_id AS authorId, p.nickname AS name, c.content AS content, " +
    "c.created_at AS createdAt, c.hidden_at AS hiddenAt, c.hidden_by AS hiddenBy " +
    "FROM report_comments c LEFT JOIN players p ON p.id = c.author_id " +
    "WHERE c.day_key = ? AND c.report_player_id = ? AND c.deleted_at IS NULL";
  if (!includeHidden) { sql += " AND c.hidden_at IS NULL"; }
  sql = "SELECT * FROM (" + sql + " ORDER BY c.created_at DESC, c.id DESC LIMIT ?) " +
    "ORDER BY createdAt ASC, id ASC";
  const rows = await DB.prepare(sql).bind(dayKey, targetId, PLAZA_RULES.commentLimit).all();
  const comments = (rows.results || []).map(function (row) {
    return {
      id: Number(row.id),
      authorId: String(row.authorId),
      name: normalizeNickname(row.name),
      content: String(row.content || ""),
      createdAt: Number(row.createdAt) || 0,
      hidden: row.hiddenAt !== null && row.hiddenAt !== undefined
    };
  });
  return json({
    ok: true, dayKey: dayKey, playerId: targetId, comments: comments,
    total: await getVisibleCommentCount(DB, dayKey, targetId), serverTime: now
  }, 200, env);
}

async function handlePlazaLike(request, env, now) {
  const body = await readJson(request);
  if (!body) { return json({ ok: false, error: "bad_json" }, 400, env); }
  if (!isValidPlayerId(body.playerId)) { return json({ ok: false, error: "player" }, 400, env); }
  if (!isValidPlayerId(body.targetId)) { return json({ ok: false, error: "target" }, 400, env); }
  if (body.dayKey !== undefined && body.dayKey !== null && !isValidDateKey(body.dayKey)) {
    return json({ ok: false, error: "invalid_day" }, 400, env);
  }
  if (typeof body.liked !== "boolean") { return json({ ok: false, error: "liked" }, 400, env); }
  const dayKey = body.dayKey || beijingDateKey(now);
  const DB = env.DB;
  if (!await reportExists(DB, dayKey, body.targetId)) {
    return json({ ok: false, error: "report_not_found" }, 404, env);
  }
  await upsertPlayer(DB, body.playerId, body.nickname, now);
  if (body.liked) {
    await DB.prepare(
      "INSERT OR IGNORE INTO report_likes (day_key, report_player_id, liker_id, created_at) VALUES (?, ?, ?, ?)"
    ).bind(dayKey, body.targetId, body.playerId, now).run();
  } else {
    await DB.prepare(
      "DELETE FROM report_likes WHERE day_key = ? AND report_player_id = ? AND liker_id = ?"
    ).bind(dayKey, body.targetId, body.playerId).run();
  }
  const countRow = await DB.prepare(
    "SELECT COUNT(*) AS total FROM report_likes WHERE day_key = ? AND report_player_id = ?"
  ).bind(dayKey, body.targetId).first();
  return json({
    ok: true, dayKey: dayKey, targetId: body.targetId, liked: body.liked,
    likeCount: Number(countRow && countRow.total || 0)
  }, 200, env);
}

async function handlePlazaComment(request, env, now) {
  const body = await readJson(request);
  if (!body) { return json({ ok: false, error: "bad_json" }, 400, env); }
  if (!isValidPlayerId(body.playerId)) { return json({ ok: false, error: "player" }, 400, env); }
  if (!isValidPlayerId(body.targetId)) { return json({ ok: false, error: "target" }, 400, env); }
  if (body.dayKey !== undefined && body.dayKey !== null && !isValidDateKey(body.dayKey)) {
    return json({ ok: false, error: "invalid_day" }, 400, env);
  }
  const checked = validateComment(body.content);
  if (!checked.ok) { return json({ ok: false, error: checked.error }, 400, env); }
  const dayKey = body.dayKey || beijingDateKey(now);
  const DB = env.DB;
  if (!await reportExists(DB, dayKey, body.targetId)) {
    return json({ ok: false, error: "report_not_found" }, 404, env);
  }
  const nickname = await upsertPlayer(DB, body.playerId, body.nickname, now);
  const last = await DB.prepare(
    "SELECT created_at FROM report_comments WHERE author_id = ? ORDER BY created_at DESC, id DESC LIMIT 1"
  ).bind(body.playerId).first();
  if (last) {
    const elapsed = now - Number(last.created_at);
    if (elapsed >= 0 && elapsed < PLAZA_RULES.commentCooldownMs) {
      return json({
        ok: false, error: "rate", retryAt: Number(last.created_at) + PLAZA_RULES.commentCooldownMs
      }, 429, env);
    }
  }
  const inserted = await DB.prepare(
    "INSERT INTO report_comments (day_key, report_player_id, author_id, content, created_at) VALUES (?, ?, ?, ?, ?)"
  ).bind(dayKey, body.targetId, body.playerId, checked.content, now).run();
  const id = Number(inserted.meta && (inserted.meta.last_row_id !== undefined ?
    inserted.meta.last_row_id : inserted.meta.lastRowId));
  return json({
    ok: true, dayKey: dayKey, targetId: body.targetId,
    comment: {
      id: id, authorId: body.playerId, name: nickname, content: checked.content,
      createdAt: now, hidden: false
    },
    commentCount: await getVisibleCommentCount(DB, dayKey, body.targetId)
  }, 200, env);
}

async function handlePlazaCommentDelete(request, env, now) {
  const body = await readJson(request);
  if (!body) { return json({ ok: false, error: "bad_json" }, 400, env); }
  if (!isValidPlayerId(body.playerId)) { return json({ ok: false, error: "player" }, 400, env); }
  const commentId = parsePositiveId(body.commentId);
  if (!commentId) { return json({ ok: false, error: "comment" }, 400, env); }
  const DB = env.DB;
  const row = await DB.prepare(
    "SELECT id, day_key, report_player_id, author_id, deleted_at FROM report_comments WHERE id = ?"
  ).bind(commentId).first();
  if (!row || row.deleted_at) { return json({ ok: false, error: "not_found" }, 404, env); }
  if (String(row.author_id) !== body.playerId) { return json({ ok: false, error: "forbidden" }, 403, env); }
  const updated = await DB.prepare(
    "UPDATE report_comments SET deleted_at = ?, deleted_by = ? WHERE id = ? AND author_id = ? AND deleted_at IS NULL"
  ).bind(now, body.playerId, commentId, body.playerId).run();
  if (!updated.meta || !updated.meta.changes) { return json({ ok: false, error: "not_found" }, 404, env); }
  return json({
    ok: true, deleted: true, commentId: commentId,
    dayKey: row.day_key, targetId: row.report_player_id,
    commentCount: await getVisibleCommentCount(DB, row.day_key, row.report_player_id)
  }, 200, env);
}

async function handleAdminVerify(request, env) {
  const auth = authorizeAdmin(request, env);
  if (!auth.ok) { return json({ ok: false, error: auth.error }, auth.status, env); }
  return json({
    ok: true, admin: true,
    capabilities: ["announce", "pin", "unpin", "hide_comment", "unhide_comment", "delete_comment", "delete_announcement"]
  }, 200, env);
}

async function handleAdminComment(request, env, now) {
  const auth = authorizeAdmin(request, env);
  if (!auth.ok) { return json({ ok: false, error: auth.error }, auth.status, env); }
  const body = await readJson(request);
  if (!body) { return json({ ok: false, error: "bad_json" }, 400, env); }
  const action = String(body.action || "");
  if (["hide", "unhide", "delete"].indexOf(action) === -1) {
    return json({ ok: false, error: "action" }, 400, env);
  }
  const commentId = parsePositiveId(body.commentId);
  if (!commentId) { return json({ ok: false, error: "comment" }, 400, env); }
  const DB = env.DB;
  const row = await DB.prepare(
    "SELECT id, day_key, report_player_id, hidden_at, deleted_at FROM report_comments WHERE id = ?"
  ).bind(commentId).first();
  if (!row || row.deleted_at) { return json({ ok: false, error: "not_found" }, 404, env); }
  if (action === "hide") {
    await DB.prepare(
      "UPDATE report_comments SET hidden_at = COALESCE(hidden_at, ?), hidden_by = COALESCE(hidden_by, 'admin') " +
      "WHERE id = ? AND deleted_at IS NULL"
    ).bind(now, commentId).run();
  } else if (action === "unhide") {
    await DB.prepare(
      "UPDATE report_comments SET hidden_at = NULL, hidden_by = NULL WHERE id = ? AND deleted_at IS NULL"
    ).bind(commentId).run();
  } else {
    await DB.prepare(
      "UPDATE report_comments SET deleted_at = ?, deleted_by = 'admin' WHERE id = ? AND deleted_at IS NULL"
    ).bind(now, commentId).run();
  }
  return json({
    ok: true, action: action, commentId: commentId,
    hidden: action === "hide" ? true : (action === "unhide" ? false : Boolean(row.hidden_at)),
    deleted: action === "delete",
    dayKey: row.day_key, targetId: row.report_player_id,
    commentCount: await getVisibleCommentCount(DB, row.day_key, row.report_player_id)
  }, 200, env);
}

async function handleAdminAnnouncement(request, env, now) {
  const auth = authorizeAdmin(request, env);
  if (!auth.ok) { return json({ ok: false, error: auth.error }, auth.status, env); }
  const body = await readJson(request);
  if (!body) { return json({ ok: false, error: "bad_json" }, 400, env); }
  const action = String(body.action || "");
  if (["create", "pin", "unpin", "delete"].indexOf(action) === -1) {
    return json({ ok: false, error: "action" }, 400, env);
  }
  const DB = env.DB;
  if (action === "create") {
    const checked = validateAnnouncement(body.content);
    if (!checked.ok) { return json({ ok: false, error: checked.error }, 400, env); }
    const pinned = body.pinned !== false;
    const inserted = await DB.prepare(
      "INSERT INTO plaza_announcements (content, created_at, updated_at, pinned_at) VALUES (?, ?, ?, ?)"
    ).bind(checked.content, now, now, pinned ? now : null).run();
    const id = Number(inserted.meta && (inserted.meta.last_row_id !== undefined ?
      inserted.meta.last_row_id : inserted.meta.lastRowId));
    return json({ ok: true, action: action, announcement: await loadAnnouncementById(DB, id) }, 200, env);
  }
  const id = parsePositiveId(body.id);
  if (!id) { return json({ ok: false, error: "announcement" }, 400, env); }
  const existing = await DB.prepare("SELECT id, deleted_at FROM plaza_announcements WHERE id = ?").bind(id).first();
  if (!existing || existing.deleted_at) { return json({ ok: false, error: "not_found" }, 404, env); }
  if (action === "pin") {
    await DB.prepare(
      "UPDATE plaza_announcements SET pinned_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
    ).bind(now, now, id).run();
    return json({ ok: true, action: action, announcement: await loadAnnouncementById(DB, id) }, 200, env);
  }
  if (action === "unpin") {
    await DB.prepare(
      "UPDATE plaza_announcements SET pinned_at = NULL, updated_at = ? WHERE id = ? AND deleted_at IS NULL"
    ).bind(now, id).run();
    return json({ ok: true, action: action, announcement: await loadAnnouncementById(DB, id) }, 200, env);
  }
  await DB.prepare(
    "UPDATE plaza_announcements SET deleted_at = ?, deleted_by = 'admin', updated_at = ? " +
    "WHERE id = ? AND deleted_at IS NULL"
  ).bind(now, now, id).run();
  return json({ ok: true, action: action, id: id, deleted: true }, 200, env);
}

export async function handleRequest(request, env, nowProvider) {
  const now = typeof nowProvider === "function" ? nowProvider() : Date.now();
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: responseHeaders(env) });
  }
  if (path === "/health" && request.method === "GET") {
    return json({ ok: true, service: "steel-journey-leaderboard", serverTime: now }, 200, env);
  }
  if (!env || !env.DB) { return json({ ok: false, error: "db_unavailable" }, 500, env); }
  try {
    if (path === "/api/leaderboard/submit") {
      if (request.method !== "POST") { return json({ ok: false, error: "method" }, 405, env); }
      return await handleSubmit(request, env, now);
    }
    if (path === "/api/leaderboard/top") {
      if (request.method !== "GET") { return json({ ok: false, error: "method" }, 405, env); }
      return await handleTop(url, env, now);
    }
    if (path === "/api/leaderboard/me") {
      if (request.method !== "GET") { return json({ ok: false, error: "method" }, 405, env); }
      return await handleMe(url, env, now);
    }
    if (path === "/api/leaderboard/profile") {
      if (request.method !== "POST") { return json({ ok: false, error: "method" }, 405, env); }
      return await handleProfile(request, env, now);
    }
    if (path === "/api/leaderboard/claim") {
      if (request.method !== "POST") { return json({ ok: false, error: "method" }, 405, env); }
      return await handleClaim(request, env, now);
    }
    if (path === "/api/leaderboard/plaza") {
      if (request.method !== "GET") { return json({ ok: false, error: "method" }, 405, env); }
      return await handlePlaza(url, env, now);
    }
    if (path === "/api/leaderboard/plaza/comments") {
      if (request.method !== "GET") { return json({ ok: false, error: "method" }, 405, env); }
      return await handlePlazaComments(request, url, env, now);
    }
    if (path === "/api/leaderboard/plaza/like") {
      if (request.method !== "POST") { return json({ ok: false, error: "method" }, 405, env); }
      return await handlePlazaLike(request, env, now);
    }
    if (path === "/api/leaderboard/plaza/comment") {
      if (request.method !== "POST") { return json({ ok: false, error: "method" }, 405, env); }
      return await handlePlazaComment(request, env, now);
    }
    if (path === "/api/leaderboard/plaza/comment/delete") {
      if (request.method !== "POST") { return json({ ok: false, error: "method" }, 405, env); }
      return await handlePlazaCommentDelete(request, env, now);
    }
    if (path === "/api/leaderboard/plaza/admin/verify") {
      if (request.method !== "POST") { return json({ ok: false, error: "method" }, 405, env); }
      return await handleAdminVerify(request, env);
    }
    if (path === "/api/leaderboard/plaza/admin/comment") {
      if (request.method !== "POST") { return json({ ok: false, error: "method" }, 405, env); }
      return await handleAdminComment(request, env, now);
    }
    if (path === "/api/leaderboard/plaza/admin/announcement") {
      if (request.method !== "POST") { return json({ ok: false, error: "method" }, 405, env); }
      return await handleAdminAnnouncement(request, env, now);
    }
    if (path === "/") {
      return json({ ok: true, service: "steel-journey-leaderboard", endpoints: [
        "POST /api/leaderboard/submit", "GET /api/leaderboard/top", "GET /api/leaderboard/me",
        "POST /api/leaderboard/profile", "POST /api/leaderboard/claim",
        "GET /api/leaderboard/plaza", "GET /api/leaderboard/plaza/comments",
        "POST /api/leaderboard/plaza/like", "POST /api/leaderboard/plaza/comment",
        "POST /api/leaderboard/plaza/comment/delete",
        "POST /api/leaderboard/plaza/admin/verify", "POST /api/leaderboard/plaza/admin/comment",
        "POST /api/leaderboard/plaza/admin/announcement"
      ] }, 200, env);
    }
    return json({ ok: false, error: "not_found" }, 404, env);
  } catch (error) {
    console.error("leaderboard worker error", error && error.stack ? error.stack : error);
    return json({ ok: false, error: "internal" }, 500, env);
  }
}

export default {
  async fetch(request, env, ctx) {
    return handleRequest(request, env, Date.now);
  },
  async scheduled(event, env, ctx) {
    const now = Number(event && event.scheduledTime) || Date.now();
    const task = settlePastDays(env.DB, now);
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(task);
      return;
    }
    return task;
  }
};
