// 《无尽重装》M4 排行榜纯规则（Worker 侧，零 Node/DOM 依赖）。
// 数值必须与 js/rework-config.js 的 economy.leaderboard 保持一致；
// tests/leaderboard-backend.test.mjs 会做逐项对齐断言，改数值时两边一起改。

export const RULES = Object.freeze({
  mode: "endless",
  maxScore: 100000000,
  submitCooldownMs: 10000,
  nicknameMaxLength: 12,
  topLimit: 20,
  maxTopLimit: 100,
  defaultNickname: "本机指挥官",
  rewardRanks: 1000,
  dailyRewards: Object.freeze([
    Object.freeze({ minRank: 1, maxRank: 1, parts: 100, effect: "shopFullUnlock", label: "商店暂时全解锁" }),
    Object.freeze({ minRank: 2, maxRank: 2, parts: 90, effect: "purchaseCards5", label: "5 张临时商品购买卡" }),
    Object.freeze({ minRank: 3, maxRank: 3, parts: 80, effect: "purchaseCards3", label: "3 张临时商品购买卡" }),
    Object.freeze({ minRank: 4, maxRank: 10, parts: 60, effect: "purchaseCards1", label: "1 张临时商品购买卡" }),
    Object.freeze({ minRank: 11, maxRank: 30, parts: 50, effect: "frenzyNextBattle", label: "次日单次对局狂暴效果" }),
    Object.freeze({ minRank: 31, maxRank: 100, parts: 30, effect: null, label: "" }),
    Object.freeze({ minRank: 101, maxRank: 500, parts: 10, effect: null, label: "" }),
    Object.freeze({ minRank: 501, maxRank: 1000, parts: 5, effect: null, label: "" })
  ])
});

const PLAYER_ID_PATTERN = /^[A-Za-z0-9_-]{3,64}$/;
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// 北京时间没有夏令时，固定 UTC+8 比依赖运行环境 ICU 更可预测。
export function beijingDateKey(now) {
  const value = Number(now);
  const shifted = new Date((Number.isFinite(value) ? value : Date.now()) + 8 * 3600000);
  return shifted.getUTCFullYear() + "-" +
    String(shifted.getUTCMonth() + 1).padStart(2, "0") + "-" +
    String(shifted.getUTCDate()).padStart(2, "0");
}

export function previousDateKey(dayKey) {
  const base = Date.parse(dayKey + "T00:00:00+08:00");
  return beijingDateKey(base - 1);
}

export function isValidDateKey(value) {
  if (typeof value !== "string" || !DATE_KEY_PATTERN.test(value)) { return false; }
  const parsed = Date.parse(value + "T00:00:00+08:00");
  return Number.isFinite(parsed) && beijingDateKey(parsed) === value;
}

export function isValidPlayerId(value) {
  return typeof value === "string" && PLAYER_ID_PATTERN.test(value);
}

export function sanitizeNickname(value) {
  return String(value === undefined || value === null ? "" : value)
    .replace(/[<>&"'`\u0000-\u001f]/g, "")
    .trim()
    .slice(0, RULES.nicknameMaxLength);
}

export function normalizeNickname(value) {
  return sanitizeNickname(value) || RULES.defaultNickname;
}

export function parseScore(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) { return null; }
  const score = Math.floor(number);
  if (score < 0 || score > RULES.maxScore) { return null; }
  return score;
}

export function getLeaderboardReward(rank) {
  const value = Math.max(1, Math.floor(Number(rank) || 1));
  const row = RULES.dailyRewards.find(function (band) {
    return value >= band.minRank && value <= band.maxRank;
  });
  return row ? { parts: row.parts, effect: row.effect, label: row.label } : { parts: 0, effect: null, label: "" };
}

export function rankRows(rows) {
  return (rows || []).slice().sort(function (a, b) {
    if (Number(b.score) !== Number(a.score)) { return Number(b.score) - Number(a.score); }
    if (Number(a.updatedAt) !== Number(b.updatedAt)) { return Number(a.updatedAt) - Number(b.updatedAt); }
    return String(a.id).localeCompare(String(b.id));
  }).map(function (row, index) { return Object.assign({}, row, { rank: index + 1 }); });
}

