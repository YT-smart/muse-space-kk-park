import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const employees = sqliteTable("employees", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  role: text("role", { enum: ["manager", "employee"] }).notNull(),
  title: text("title").notNull(),
  status: text("status", { enum: ["idle", "busy", "unknown"] }).notNull(),
  statusNote: text("status_note").notNull(),
  currentWork: text("current_work").notNull(),
  plan: text("plan"),
  quotaUsedPct: real("quota_used_pct"),
  resetAt: text("reset_at"),
  extraUsedPct: real("extra_used_pct"),
  extraRemaining: text("extra_remaining"),
  videoWeekCount: integer("video_week_count"),
  videoWeekSeconds: integer("video_week_seconds"),
  videoRollingCount: integer("video_rolling_count"),
  videoRollingSeconds: integer("video_rolling_seconds"),
  videoBlocked: integer("video_blocked"),
  videoNote: text("video_note").notNull(),
  projects: text("projects").notNull(),
  recentDone: text("recent_done").notNull(),
  scheduled: text("scheduled").notNull(),
  sourceNote: text("source_note").notNull(),
  snapshotAt: text("snapshot_at").notNull(),
  sort: integer("sort").notNull(),
});

export const dispatches = sqliteTable("dispatches", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  assigneeId: text("assignee_id").notNull(),
  title: text("title").notNull(),
  detail: text("detail").notNull(),
  priority: text("priority", { enum: ["low", "normal", "high", "urgent"] }).notNull(),
  deadline: text("deadline"),
  status: text("status", {
    enum: ["pending", "dispatched", "in_progress", "review", "done", "failed"],
  }).notNull(),
  progress: integer("progress").notNull().default(0),
  parentId: integer("parent_id"),
  result: text("result").notNull().default(""),
  agentHandled: integer("agent_handled").notNull().default(0),
  source: text("source", { enum: ["formal", "chat"] }).notNull().default("formal"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const dispatchLogs = sqliteTable("dispatch_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  dispatchId: integer("dispatch_id").notNull(),
  text: text("text").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const groupMessages = sqliteTable("group_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  senderId: text("sender_id").notNull(), // president | system | employee id
  senderName: text("sender_name").notNull(),
  kind: text("kind", { enum: ["chat", "system", "task"] }).notNull().default("chat"),
  text: text("text").notNull(),
  mentions: text("mentions").notNull().default("[]"),
  dispatchId: integer("dispatch_id"),
  handled: integer("handled").notNull().default(0),
  spawnError: text("spawn_error").notNull().default(""),
  dispatchIds: text("dispatch_ids").notNull().default("[]"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const discussionMessages = sqliteTable("discussion_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  dispatchId: integer("dispatch_id").notNull(),
  author: text("author").notNull(),
  text: text("text").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
