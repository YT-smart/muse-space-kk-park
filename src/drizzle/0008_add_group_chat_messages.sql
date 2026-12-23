CREATE TABLE group_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'chat',
  text TEXT NOT NULL,
  mentions TEXT NOT NULL DEFAULT '[]',
  dispatch_id INTEGER,
  created_at INTEGER NOT NULL
);
