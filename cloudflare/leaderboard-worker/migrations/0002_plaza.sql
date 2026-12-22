PRAGMA foreign_keys = ON;

-- 战报卡附带当日最高分时的无尽关卡；旧数据 / 旧客户端未上报时为 0（显示为未记录）。
ALTER TABLE scores ADD COLUMN level INTEGER NOT NULL DEFAULT 0;

-- 点赞：同一 playerId 对同一张战报只能点一次。
CREATE TABLE IF NOT EXISTS report_likes (
  day_key TEXT NOT NULL,
  report_player_id TEXT NOT NULL,
  liker_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (day_key, report_player_id, liker_id),
  FOREIGN KEY (day_key, report_player_id) REFERENCES scores(day_key, player_id) ON DELETE CASCADE,
  FOREIGN KEY (liker_id) REFERENCES players(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_report_likes_report
  ON report_likes(day_key, report_player_id);

CREATE INDEX IF NOT EXISTS idx_report_likes_liker
  ON report_likes(liker_id, day_key, report_player_id);

-- 简短评论：软删除 / 管理员屏蔽保留审计信息，公开接口不返回已屏蔽或已删除评论。
CREATE TABLE IF NOT EXISTS report_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day_key TEXT NOT NULL,
  report_player_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  hidden_at INTEGER,
  hidden_by TEXT,
  deleted_at INTEGER,
  deleted_by TEXT,
  FOREIGN KEY (day_key, report_player_id) REFERENCES scores(day_key, player_id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES players(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_report_comments_report
  ON report_comments(day_key, report_player_id, deleted_at, hidden_at, created_at, id);

CREATE INDEX IF NOT EXISTS idx_report_comments_author
  ON report_comments(author_id, created_at);

-- 管理员公告：pinned_at 非空表示置顶；deleted_at 软删除。
CREATE TABLE IF NOT EXISTS plaza_announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  pinned_at INTEGER,
  hidden_at INTEGER,
  hidden_by TEXT,
  deleted_at INTEGER,
  deleted_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_plaza_announcements_order
  ON plaza_announcements(deleted_at, pinned_at DESC, created_at DESC);
