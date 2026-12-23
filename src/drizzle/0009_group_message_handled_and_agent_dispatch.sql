ALTER TABLE group_messages ADD COLUMN handled INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE group_messages ADD COLUMN spawn_error TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE group_messages ADD COLUMN dispatch_ids TEXT NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE dispatches ADD COLUMN agent_handled INTEGER NOT NULL DEFAULT 0;
