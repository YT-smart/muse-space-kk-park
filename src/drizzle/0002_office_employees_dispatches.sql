DROP TABLE entries;
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
CREATE TABLE employees (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  status_note TEXT NOT NULL,
  current_work TEXT NOT NULL,
  plan TEXT,
  quota_used_pct REAL,
  reset_at TEXT,
  extra_used_pct REAL,
  extra_remaining TEXT,
  video_week_count INTEGER,
  video_week_seconds INTEGER,
  video_rolling_count INTEGER,
  video_rolling_seconds INTEGER,
  video_blocked INTEGER,
  video_note TEXT NOT NULL,
  projects TEXT NOT NULL,
  recent_done TEXT NOT NULL,
  scheduled TEXT NOT NULL,
  source_note TEXT NOT NULL,
  snapshot_at TEXT NOT NULL,
  sort INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE dispatches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  assignee_id TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  priority TEXT NOT NULL,
  deadline TEXT,
  status TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE dispatch_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dispatch_id INTEGER NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
