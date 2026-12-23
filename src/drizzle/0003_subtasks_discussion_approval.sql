ALTER TABLE dispatches ADD COLUMN parent_id INTEGER;
--> statement-breakpoint
ALTER TABLE dispatches ADD COLUMN result TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE discussion_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dispatch_id INTEGER NOT NULL,
  author TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
