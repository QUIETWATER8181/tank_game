// 《无尽重装》每日战报广场的纯规则（Worker 侧，零 Node/DOM 依赖）。
// 数值与 js/rework-config.js 的 economy.leaderboard.plaza 保持一致；
// tests/leaderboard-backend.test.mjs 会逐项对齐断言。

export const PLAZA_RULES = Object.freeze({
  entryLimit: 30,
  maxEntryLimit: 100,
  historyDays: 14,
  sortModes: Object.freeze(["rank", "likes", "new"]),
  commentMaxLength: 120,
  commentLimit: 100,
  commentCooldownMs: 5000,
  announcementMaxLength: 500,
  announcementLimit: 20,
  // 只做基础内容治理，不替代人工审核；管理员仍可屏蔽/删除评论。
  bannedWords: Object.freeze([
    "加微信", "刷单", "博彩", "代考", "代写", "招嫖", "裸聊",
    "赌博", "色情", "毒品", "诈骗", "办证", "返利"
  ])
});

export function normalizeSort(value) {
  const sort = String(value === undefined || value === null ? "" : value).trim().toLowerCase();
  return PLAZA_RULES.sortModes.indexOf(sort) === -1 ? null : sort;
}

export function normalizePlazaText(value, multiline) {
  let text = String(value === undefined || value === null ? "" : value).replace(/\r\n?/g, "\n");
  if (!multiline) {
    text = text.replace(/\s+/g, " ");
  } else {
    text = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  }
  return text.replace(/\u0000/g, "").trim();
}

export function textLength(text) {
  return Array.from(String(text === undefined || text === null ? "" : text)).length;
}

function moderationKey(text) {
  return String(text || "").toLowerCase().replace(/[\s\u200b-\u200d\ufeff.,，。!！?？、;；:：'"“”‘’()（）【】\[\]<>《》_\-~`]+/g, "");
}

export function containsBlockedContent(text) {
  const key = moderationKey(text);
  return PLAZA_RULES.bannedWords.some(function (word) {
    return key.indexOf(moderationKey(word)) !== -1;
  });
}

export function validateComment(value) {
  const content = normalizePlazaText(value, false);
  if (!content) { return { ok: false, error: "empty" }; }
  if (textLength(content) > PLAZA_RULES.commentMaxLength) { return { ok: false, error: "too_long" }; }
  if (containsBlockedContent(content)) { return { ok: false, error: "blocked" }; }
  return { ok: true, content: content };
}

export function validateAnnouncement(value) {
  const content = normalizePlazaText(value, true);
  if (!content) { return { ok: false, error: "empty" }; }
  if (textLength(content) > PLAZA_RULES.announcementMaxLength) { return { ok: false, error: "too_long" }; }
  if (containsBlockedContent(content)) { return { ok: false, error: "blocked" }; }
  return { ok: true, content: content };
}

export function parseLevel(value) {
  if (value === undefined || value === null || value === "") { return null; }
  const number = Number(value);
  if (!Number.isFinite(number)) { return null; }
  const level = Math.floor(number);
  if (level < 0 || level > 1000000) { return null; }
  return level;
}

export function parsePositiveId(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) { return null; }
  return Math.floor(number);
}
