import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq, like } from "drizzle-orm";
import * as schema from "./schema";

const SNAPSHOT_AT = "2026-01-01T09:00:00+08:00"; // 示例快照时间
const SRC = "示例数据（安装后由各账号 Muse 自查回传，总管汇总）";

const SEED: (typeof schema.employees.$inferInsert)[] = [
  { id: "manager", name: "Muse 1号", role: "manager", title: "总管 · 当前账号的 Muse", status: "idle", statusNote: "示例：汇总员工状态、转派任务、回写进度", currentWork: "示例：接总裁的活、拆分派给员工、组织讨论、汇总交付", plan: "示例档位", quotaUsedPct: 20, resetAt: "2026-01-05T09:00:00+08:00", extraUsedPct: 1, extraRemaining: "示例余额", videoWeekCount: 0, videoWeekSeconds: 0, videoRollingCount: 0, videoRollingSeconds: 0, videoBlocked: 0, videoNote: "示例：按 100 秒/周假设预估，非官方数据", projects: JSON.stringify(["示例项目：汇总员工额度 / 视频 / 工作状态"]), recentDone: JSON.stringify(["示例完成项"]), scheduled: JSON.stringify([]), sourceNote: SRC, snapshotAt: SNAPSHOT_AT, sort: 0 },
  { id: "employee-2", name: "Muse 2号", role: "employee", title: "员工 · 示例账号A", status: "idle", statusNote: "示例：空闲", currentWork: "示例：等总裁派活", plan: "示例档位", quotaUsedPct: 35, resetAt: "2026-01-04T09:00:00+08:00", extraUsedPct: 1, extraRemaining: "示例余额", videoWeekCount: 1, videoWeekSeconds: 10, videoRollingCount: 2, videoRollingSeconds: 20, videoBlocked: 0, videoNote: "示例：按 100 秒/周假设预估剩余约 90 秒，非官方数据", projects: JSON.stringify(["示例项目：空间制作"]), recentDone: JSON.stringify(["示例完成项"]), scheduled: JSON.stringify([]), sourceNote: SRC, snapshotAt: SNAPSHOT_AT, sort: 1 },
  { id: "employee-3", name: "Muse 3号", role: "employee", title: "员工 · 示例账号B", status: "idle", statusNote: "示例：空闲 / 等确认", currentWork: "示例：多条工作线等确认", plan: "示例档位", quotaUsedPct: 60, resetAt: "2026-01-04T09:00:00+08:00", extraUsedPct: 0, extraRemaining: "示例余额", videoWeekCount: 3, videoWeekSeconds: 30, videoRollingCount: 3, videoRollingSeconds: 30, videoBlocked: 0, videoNote: "示例：按 100 秒/周假设预估剩余约 70 秒，非官方数据", projects: JSON.stringify(["示例项目：内容发布"]), recentDone: JSON.stringify(["示例完成项"]), scheduled: JSON.stringify([]), sourceNote: SRC, snapshotAt: SNAPSHOT_AT, sort: 2 },
  { id: "employee-4", name: "Muse 4号", role: "employee", title: "员工 · 示例账号C", status: "idle", statusNote: "示例：空闲（新员工）", currentWork: "示例：空闲待命，等总裁派活", plan: "示例档位", quotaUsedPct: 0, resetAt: "2026-01-08T09:00:00+08:00", extraUsedPct: 0, extraRemaining: "示例余额", videoWeekCount: 0, videoWeekSeconds: 0, videoRollingCount: 0, videoRollingSeconds: 0, videoBlocked: 0, videoNote: "示例：按 100 秒/周假设预估剩余约 100 秒，非官方数据", projects: JSON.stringify([]), recentDone: JSON.stringify(["示例完成项：完成初次设置"]), scheduled: JSON.stringify([]), sourceNote: SRC, snapshotAt: SNAPSHOT_AT, sort: 3 },
];

async function ensureSeed(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const rows = await db.select({ id: schema.employees.id }).from(schema.employees).limit(1);
  if (rows.length === 0) await db.insert(schema.employees).values(SEED);
}

const employeeOut = z.object({
  id: z.string(), name: z.string(), role: z.enum(["manager", "employee"]), title: z.string(),
  status: z.enum(["idle", "busy", "unknown"]), statusNote: z.string(), currentWork: z.string(),
  plan: z.string().nullable(), quotaUsedPct: z.number().nullable(), resetAt: z.string().nullable(),
  extraUsedPct: z.number().nullable(), extraRemaining: z.string().nullable(),
  videoWeekCount: z.number().nullable(), videoWeekSeconds: z.number().nullable(),
  videoRollingCount: z.number().nullable(), videoRollingSeconds: z.number().nullable(),
  videoBlocked: z.boolean().nullable(), videoNote: z.string(),
  projects: z.array(z.string()), recentDone: z.array(z.string()), scheduled: z.array(z.string()),
  sourceNote: z.string(), snapshotAt: z.string(),
});

function parseList(s: string): string[] {
  try { const v: unknown = JSON.parse(s); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; }
  catch { return []; }
}

const dispatchOut = z.object({
  id: z.number(), assigneeId: z.string(), title: z.string(), detail: z.string(),
  priority: z.enum(["low", "normal", "high", "urgent"]), deadline: z.string().nullable(),
  status: z.enum(["pending", "dispatched", "in_progress", "review", "done", "failed"]),
  progress: z.number(), parentId: z.number().nullable(), result: z.string(),
  source: z.enum(["formal", "chat"]),
  createdAt: z.string(), updatedAt: z.string(),
  discussions: z.array(z.object({ id: z.number(), author: z.string(), text: z.string(), createdAt: z.string() })),
  logs: z.array(z.object({ id: z.number(), text: z.string(), createdAt: z.string() })),
});

const DSTATUS_LABEL: Record<string, string> = {
  pending: "待办", dispatched: "已派发", in_progress: "进行中",
  review: "待审核", done: "已完成", failed: "失败",
};

async function postGroup(ctx: Ctx, msg: {
  senderId: string; senderName: string; kind: "chat" | "system" | "task";
  text: string; mentions?: string[]; dispatchId?: number | null;
}): Promise<number> {
  const db = ctx.db<typeof schema>();
  const [row] = await db.insert(schema.groupMessages).values({
    senderId: msg.senderId, senderName: msg.senderName, kind: msg.kind, text: msg.text,
    mentions: JSON.stringify(msg.mentions ?? []), dispatchId: msg.dispatchId ?? null,
  }).returning({ id: schema.groupMessages.id });
  return row?.id ?? 0;
}

async function createDispatchRow(ctx: Ctx, args: {
  assigneeId: string; title: string; detail: string;
  priority: "low" | "normal" | "high" | "urgent";
  deadline: string | null; parentId: number | null;
  source?: "formal" | "chat";
}): Promise<number> {
  const db = ctx.db<typeof schema>();
  const [row] = await db.insert(schema.dispatches).values({
    assigneeId: args.assigneeId, title: args.title, detail: args.detail,
    priority: args.priority, deadline: args.deadline, status: "pending", progress: 0, parentId: args.parentId,
    source: args.source ?? "formal",
  }).returning({ id: schema.dispatches.id });
  if (!row) throw new Error("创建任务单失败");
  await db.insert(schema.dispatchLogs).values({ dispatchId: row.id, text: args.parentId ? "子任务已创建，待派发" : "任务单已创建，待 Muse 1号（总管）接单" });
  // 派给总管 1号：自动拆子任务给全体员工，1号自动组织讨论、细化分工并回写
  if (!args.parentId && args.assigneeId === "manager") {
    const staffRows = await db.select().from(schema.employees)
      .where(eq(schema.employees.role, "employee")).orderBy(asc(schema.employees.sort));
    for (const sub of staffRows) {
      const [subRow] = await db.insert(schema.dispatches).values({
        assigneeId: sub.id, title: `${args.title}（${sub.name}分工）`,
        detail: `由 Muse 1号（总管）自动拆分。${args.detail ? `总裁要求：${args.detail}。` : ""}具体分工由 1号自动组织员工们讨论后回写到主任务讨论区。`,
        priority: args.priority, deadline: args.deadline, status: "dispatched", progress: 0, parentId: row.id,
        source: args.source ?? "formal",
      }).returning({ id: schema.dispatches.id });
      if (subRow) await db.insert(schema.dispatchLogs).values({ dispatchId: subRow.id, text: "总管自动拆分派发，待 1号组织讨论细化分工" });
    }
    await db.insert(schema.dispatchLogs).values({ dispatchId: row.id, text: "已自动拆分给全体员工，待 Muse 1号组织讨论" });
  }
  // 主任务在园区群聊里出现一张任务卡
  if (!args.parentId) {
    const [assignee] = await db.select().from(schema.employees).where(eq(schema.employees.id, args.assigneeId));
    const assigneeName = assignee ? (assignee.role === "manager" ? "Muse 1号 · 总管" : assignee.name) : args.assigneeId;
    await postGroup(ctx, {
      senderId: "system", senderName: "系统", kind: "task", dispatchId: row.id,
      text: `总裁派活：《${args.title}》→ ${assigneeName}${args.assigneeId === "manager" ? "（总管模式：自动拆分给全体员工）" : ""}`,
      mentions: [args.assigneeId],
    });
  }
  return row.id;
}

async function ensureGroupWelcome(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const existing = await db.select({ id: schema.groupMessages.id }).from(schema.groupMessages)
    .where(and(eq(schema.groupMessages.senderId, "system"), like(schema.groupMessages.text, "欢迎来到 muse kk园区群聊%")))
    .limit(1);
  if (existing.length === 0) {
    await postGroup(ctx, {
      senderId: "system", senderName: "系统", kind: "system",
      text: "欢迎来到 muse kk园区群聊 👑 总裁 → Muse 1号总管 → Muse 2号 / Muse 3号 / Muse 4号。@某位员工发送即自动生成任务单并立即下发；@Muse 1号由总管拆分组织；@全体下全员指令；不@就是普通讨论。总裁发消息后自动立即下发给员工：总管马上在群里确认、给被@的员工下发命令，收集回复回写进群。",
    });
  }
}

async function dispatchTitle(ctx: Ctx, id: number): Promise<string> {
  const [row] = await ctx.db<typeof schema>().select({ title: schema.dispatches.title })
    .from(schema.dispatches).where(eq(schema.dispatches.id, id));
  return row?.title ?? `任务 #${id}`;
}



// 员工关联对话（总管 Agent 通过 chat.send_message 给员工下发命令）
const EMPLOYEE_CHATS: Record<string, { name: string; chatId: string }> = {
  "employee-2": { name: "Muse 2号（示例账号A）", chatId: "{{YOUR_EMPLOYEE_2_CHAT_ID}}" },
  "employee-3": { name: "Muse 3号（示例账号B）", chatId: "{{YOUR_EMPLOYEE_3_CHAT_ID}}" },
  "employee-4": { name: "Muse 4号（示例账号C）", chatId: "{{YOUR_EMPLOYEE_4_CHAT_ID}}" },
};

// 总裁发消息/派活落库后，立即 spawn 后台总管 Agent 即时下发（不等巡查/定时）
async function spawnManagerAgent(ctx: Ctx, opts: {
  sourceText: string; mentions: string[]; dispatchIds: number[]; dedupeKey: string;
  kind?: "formal" | "chat";
}): Promise<{ ok: boolean; error: string }> {
  const allIds = Object.keys(EMPLOYEE_CHATS);
  const managerMode = opts.mentions.includes("all") || opts.mentions.includes("manager") || opts.mentions.length === 0;
  const targetIds = managerMode ? allIds : opts.mentions.filter((m) => m in EMPLOYEE_CHATS);
  const targets = (targetIds.length ? targetIds : allIds)
    .map((id) => `- ${EMPLOYEE_CHATS[id]?.name}：senderId=${id}，关联对话 chat_id=${EMPLOYEE_CHATS[id]?.chatId}`)
    .join("\n");
  const mainDispatchId = opts.dispatchIds[0] ?? null;
  const message = [
    "你是 Muse 1号（总管）。总裁 刚在「muse kk园区」空间（slug: muse-kk-park）群聊/派活里下达指令，系统已自动触发你立即处理，不要等任何巡查或定时任务。",
    "",
    `总裁原话：${opts.sourceText}`,
    `mentions：${opts.mentions.length ? opts.mentions.join(", ") : "（未@，普通群聊消息）"}`,
    `任务单 dispatchId：${opts.dispatchIds.length ? opts.dispatchIds.join(", ") : "（无任务单，普通讨论）"}`,
    "要下发命令的员工（关联对话）：",
    targets,
    "",
    "立即按顺序执行：",
    `1. 先调用本空间 action appendGroupMessage（senderId="manager"${mainDispatchId ? `, dispatchId=${mainDispatchId}` : ""}）在园区群聊回一条总管确认：收到总裁指令、准备怎么安排/派给谁。`,
    "2. 用 chat.send_message 给上面每个员工的关联对话下发命令：带总裁原话、任务单 id（如有）、明确要求他们干活并回复成果/进度；@全体或@你（总管）时按子任务分工逐个下发；未@任何人时由你判断是否需要员工参与，不需要就只在群里回复总裁。",
    "3. 读取员工回复后，逐条调用 appendGroupMessage 以该员工 senderId 回写园区群聊（只写真实回复，绝不编造员工发言；员工没回复就如实回写等待中并继续跟进，不要假装已完成）。",
    mainDispatchId
      ? (opts.kind === "chat"
        ? `4. 这是群聊聊天/汇报，不走审批：员工回复回写群聊后系统会自动把对应子任务置为完成、回复齐了主任务自动完成，你不要把任务置为 review（待审核）。你只需确保每位员工的真实回复都回写进群，最后 appendGroupMessage 以 manager 身份汇总一句即可。`
        : `4. 这是总裁正式派活：用 setDispatchStatus / updateDispatchProgress 更新任务单 ${opts.dispatchIds.join(", ")} 及子任务的进度与状态；全部完成后把成果汇总写进 updateDispatchProgress 的 result，并 setDispatchStatus 为 review（待总裁审核）。`)
      : "4. 这是群聊讨论，不走审批：组织员工回复回写群聊即可，不要建待审核任务。",
    "5. 任一步失败，用 appendGroupMessage（senderId=system）在群里如实说明失败原因，不要静默没下文。",
  ].join("\n");
  try {
    const r = await ctx.agent.spawnTask(message, {
      dedupeKey: opts.dedupeKey,
      expectsAction: "appendGroupMessage",
    });
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, error: "" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

async function reportSpawnFailure(ctx: Ctx, error: string, dispatchId: number | null) {
  await postGroup(ctx, {
    senderId: "system", senderName: "系统", kind: "system", dispatchId,
    text: `⚠️ 自动下发失败：${error}。总裁可在任务卡上点「重新下发」重试。`,
  });
  if (dispatchId) {
    await ctx.db<typeof schema>().insert(schema.dispatchLogs)
      .values({ dispatchId, text: `自动下发失败：${error}` });
  }
}

// 权限：总裁=空间主人；Muse 2号（示例账号A，已共享可编辑）只能以自己身份回写/更新自己的任务
const NAN_MUSE_ID = "{{YOUR_EDITOR_MUSE_ID}}"; // 可选：允许以员工2号身份回写的协作者 Muse ID，不需要可留占位符
function viewerMuseId(ctx: Ctx): string | undefined {
  const v = ctx.viewer;
  if (!v) return undefined;
  if (v.source === "peer") return v.museId;
  if (v.source === "local") return v.onBehalfOf?.museId;
  return undefined;
}
function requireOwner(ctx: Ctx) {
  if (ctx.viewer?.isOwner !== true) throw new Error("只有总裁（空间主人）可以执行这个操作");
}
function isOwnerOrNan(ctx: Ctx): boolean {
  return ctx.viewer?.isOwner === true || viewerMuseId(ctx) === NAN_MUSE_ID;
}
async function requireOwnerOrAssignee(ctx: Ctx, dispatchId: number) {
  if (ctx.viewer?.isOwner === true || ctx.viewer === undefined) return; // 无 viewer = 后台总管 Agent 回调
  if (viewerMuseId(ctx) === NAN_MUSE_ID) {
    const [row] = await ctx.db<typeof schema>().select({ assigneeId: schema.dispatches.assigneeId })
      .from(schema.dispatches).where(eq(schema.dispatches.id, dispatchId));
    if (row?.assigneeId === "employee-2") return;
  }
  throw new Error("只有总裁或任务负责人可以更新这个任务");
}

export const Actions = {
  seedSnapshot: defineAction({
    description: "首次写入 2026-12-22 员工状态快照（已有数据时不覆盖）。",
    request: z.object({}),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx) {
      requireOwner(ctx); await ensureSeed(ctx); ctx.invalidateQueries(); return { ok: true }; },
  }),

  listEmployees: defineAction({
    description: "读取总管与全部员工的最新状态快照（额度、视频、工作）。",
    request: z.object({}),
    response: z.object({ employees: z.array(employeeOut) }),
    async handler(ctx) {
      await ensureSeed(ctx);
      const rows = await ctx.db<typeof schema>().select().from(schema.employees).orderBy(asc(schema.employees.sort));
      return {
        employees: rows.map((r) => ({
          id: r.id, name: r.name, role: r.role, title: r.title, status: r.status,
          statusNote: r.statusNote, currentWork: r.currentWork, plan: r.plan,
          quotaUsedPct: r.quotaUsedPct, resetAt: r.resetAt, extraUsedPct: r.extraUsedPct,
          extraRemaining: r.extraRemaining, videoWeekCount: r.videoWeekCount,
          videoWeekSeconds: r.videoWeekSeconds, videoRollingCount: r.videoRollingCount,
          videoRollingSeconds: r.videoRollingSeconds,
          videoBlocked: r.videoBlocked === null ? null : r.videoBlocked === 1,
          videoNote: r.videoNote, projects: parseList(r.projects),
          recentDone: parseList(r.recentDone), scheduled: parseList(r.scheduled),
          sourceNote: r.sourceNote, snapshotAt: r.snapshotAt,
        })),
      };
    },
  }),

  addEmployee: defineAction({
    description: "总裁新连接账号时，把新员工加入办公室（数据先标待回传，再用 updateEmployeeSnapshot 回写）。",
    request: z.object({
      id: z.string().trim().min(1).max(60),
      name: z.string().trim().min(1).max(60),
      title: z.string().trim().min(1).max(120),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      await ensureSeed(ctx);
      const db = ctx.db<typeof schema>();
      const rows = await db.select({ sort: schema.employees.sort }).from(schema.employees)
        .orderBy(desc(schema.employees.sort)).limit(1);
      await db.insert(schema.employees).values({
        id: args.id, name: args.name, role: "employee", title: args.title,
        status: "unknown", statusNote: "待回传（新连接账号）",
        currentWork: "新员工入职，额度、视频统计与工作状态已询问，待回传",
        plan: null, quotaUsedPct: null, resetAt: null, extraUsedPct: null, extraRemaining: null,
        videoWeekCount: null, videoWeekSeconds: null, videoRollingCount: null, videoRollingSeconds: null,
        videoBlocked: null, videoNote: "待回传",
        projects: "[]", recentDone: "[]", scheduled: "[]",
        sourceNote: "新连接账号，待对方 Muse 回传",
        snapshotAt: new Date().toISOString(), sort: (rows[0]?.sort ?? 0) + 1,
      }).onConflictDoNothing();
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateEmployeeSnapshot: defineAction({
    description: "总管回写某位员工/总管的额度、视频、状态与工作快照；只传要更新的字段。",
    request: z.object({
      id: z.string().min(1),
      status: z.enum(["idle", "busy", "unknown"]).optional(),
      statusNote: z.string().max(200).optional(),
      currentWork: z.string().max(300).optional(),
      plan: z.string().max(100).nullable().optional(),
      quotaUsedPct: z.number().min(0).max(100).nullable().optional(),
      resetAt: z.string().max(60).nullable().optional(),
      extraUsedPct: z.number().min(0).max(100).nullable().optional(),
      extraRemaining: z.string().max(60).nullable().optional(),
      videoWeekCount: z.number().int().min(0).nullable().optional(),
      videoWeekSeconds: z.number().int().min(0).nullable().optional(),
      videoRollingCount: z.number().int().min(0).nullable().optional(),
      videoRollingSeconds: z.number().int().min(0).nullable().optional(),
      videoBlocked: z.boolean().nullable().optional(),
      videoNote: z.string().max(500).optional(),
      projects: z.array(z.string().max(500)).max(30).optional(),
      recentDone: z.array(z.string().max(500)).max(30).optional(),
      scheduled: z.array(z.string().max(500)).max(30).optional(),
      sourceNote: z.string().max(200).optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      await ensureSeed(ctx);
      const db = ctx.db<typeof schema>();
      const { id, videoBlocked, projects, recentDone, scheduled, ...rest } = args;
      await db.update(schema.employees).set({
        ...rest,
        ...(videoBlocked !== undefined ? { videoBlocked: videoBlocked === null ? null : videoBlocked ? 1 : 0 } : {}),
        ...(projects !== undefined ? { projects: JSON.stringify(projects) } : {}),
        ...(recentDone !== undefined ? { recentDone: JSON.stringify(recentDone) } : {}),
        ...(scheduled !== undefined ? { scheduled: JSON.stringify(scheduled) } : {}),
        snapshotAt: new Date().toISOString(),
      }).where(eq(schema.employees.id, id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createDispatch: defineAction({
    description: "创建一张派活任务单（派给某员工，或派给总管拆分转派）。",
    request: z.object({
      assigneeId: z.string().min(1),
      title: z.string().trim().max(120).default(""),
      detail: z.string().trim().max(2000).default(""),
      priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
      deadline: z.string().max(60).nullable().default(null),
      parentId: z.number().int().positive().nullable().default(null),
    }),
    response: z.object({ id: z.number(), spawned: z.boolean(), spawnError: z.string() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      await ensureSeed(ctx);
      const content = args.detail || args.title;
      if (!content) throw new Error("请填写工作内容");
      const title = args.title || (content.split("\n")[0] ?? content).slice(0, 30);
      const id = await createDispatchRow(ctx, { ...args, title, detail: content, source: "formal" });
      let spawned = false;
      let spawnError = "";
      if (!args.parentId) {
        const r = await spawnManagerAgent(ctx, {
          sourceText: `总裁正式派活，工作内容：${content}`,
          mentions: [args.assigneeId], dispatchIds: [id], dedupeKey: `kk-dispatch-${id}`, kind: "formal",
        });
        spawned = r.ok; spawnError = r.error;
        const db = ctx.db<typeof schema>();
        if (r.ok) {
          await db.update(schema.dispatches).set({ agentHandled: 1 }).where(eq(schema.dispatches.id, id));
        } else {
          await reportSpawnFailure(ctx, r.error, id);
        }
      }
      ctx.invalidateQueries();
      return { id, spawned, spawnError };
    },
  }),

  listDispatches: defineAction({
    description: "列出全部派活任务单及进展日志，最新在前。",
    request: z.object({}),
    response: z.object({ dispatches: z.array(dispatchOut) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.dispatches).orderBy(desc(schema.dispatches.id)).limit(200);
      const logs = await db.select().from(schema.dispatchLogs).orderBy(asc(schema.dispatchLogs.id));
      const discussions = await db.select().from(schema.discussionMessages).orderBy(asc(schema.discussionMessages.id));
      return {
        dispatches: rows.map((r) => ({
          id: r.id, assigneeId: r.assigneeId, title: r.title, detail: r.detail,
          priority: r.priority, deadline: r.deadline, status: r.status,
          progress: (() => {
            const subs = rows.filter((x) => x.parentId === r.id);
            return subs.length ? Math.round(subs.reduce((a, x) => a + (x.status === "done" ? 100 : x.progress), 0) / subs.length) : r.progress;
          })(),
          parentId: r.parentId, result: r.result, source: r.source,
          createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
          logs: logs.filter((l) => l.dispatchId === r.id).map((l) => ({
            id: l.id, text: l.text, createdAt: l.createdAt.toISOString(),
          })),
          discussions: discussions.filter((m) => m.dispatchId === r.id).map((m) => ({
            id: m.id, author: m.author, text: m.text, createdAt: m.createdAt.toISOString(),
          })),
        })),
      };
    },
  }),

  updateDispatchProgress: defineAction({
    description: "回写任务进度百分比并追加一条进展日志。",
    request: z.object({
      id: z.number().int().positive(),
      progress: z.number().int().min(0).max(100),
      log: z.string().trim().max(500).default(""),
      result: z.string().trim().max(4000).optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await requireOwnerOrAssignee(ctx, args.id);
      const db = ctx.db<typeof schema>();
      await db.update(schema.dispatches)
        .set({ progress: args.progress, updatedAt: new Date(), ...(args.result !== undefined ? { result: args.result } : {}) })
        .where(eq(schema.dispatches.id, args.id));
      if (args.log) await db.insert(schema.dispatchLogs).values({ dispatchId: args.id, text: args.log });
      if (args.log || args.progress % 25 === 0) {
        await postGroup(ctx, {
          senderId: "system", senderName: "系统", kind: "system", dispatchId: args.id,
          text: `《${await dispatchTitle(ctx, args.id)}》进行中 ${args.progress}%${args.log ? `：${args.log}` : ""}`,
        });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setDispatchStatus: defineAction({
    description: "变更任务状态（待派发/已派发/进行中/待审核/已完成/失败），可选附日志。",
    request: z.object({
      id: z.number().int().positive(),
      status: z.enum(["pending", "dispatched", "in_progress", "review", "done", "failed"]),
      log: z.string().trim().max(500).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await requireOwnerOrAssignee(ctx, args.id);
      const db = ctx.db<typeof schema>();
      const [target] = await db.select({ source: schema.dispatches.source })
        .from(schema.dispatches).where(eq(schema.dispatches.id, args.id));
      // 群聊聊天/汇报不走审批：置待审核直接完成
      const status = target?.source === "chat" && args.status === "review" ? "done" : args.status;
      await db.update(schema.dispatches).set({
        status, updatedAt: new Date(),
        ...(status === "done" ? { progress: 100 } : {}),
      }).where(eq(schema.dispatches.id, args.id));
      await db.insert(schema.dispatchLogs).values({
        dispatchId: args.id, text: args.log || `状态变更为「${DSTATUS_LABEL[args.status] ?? args.status}」`,
      });
      const [cur] = await db.select({ progress: schema.dispatches.progress })
        .from(schema.dispatches).where(eq(schema.dispatches.id, args.id));
      await postGroup(ctx, {
        senderId: "system", senderName: "系统", kind: "system", dispatchId: args.id,
        text: `《${await dispatchTitle(ctx, args.id)}》${status === "in_progress" ? `进行中 ${cur?.progress ?? 0}%` : DSTATUS_LABEL[status] ?? status}${args.log ? `：${args.log}` : ""}`,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
  createSubtask: defineAction({
    description: "Muse 1号（总管）把主任务拆成子任务，指派给某位员工或自己。",
    request: z.object({
      parentId: z.number().int().positive(),
      assigneeId: z.string().min(1),
      title: z.string().trim().max(120).default(""),
      detail: z.string().trim().max(2000).default(""),
      priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
      deadline: z.string().max(60).nullable().default(null),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      if (ctx.viewer !== undefined) requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [parent] = await db.select({ source: schema.dispatches.source })
        .from(schema.dispatches).where(eq(schema.dispatches.id, args.parentId));
      const [row] = await db.insert(schema.dispatches).values({
        assigneeId: args.assigneeId, title: args.title, detail: args.detail,
        priority: args.priority, deadline: args.deadline, status: "dispatched",
        progress: 0, parentId: args.parentId, source: parent?.source ?? "formal",
      }).returning({ id: schema.dispatches.id });
      if (!row) throw new Error("创建子任务失败");
      await db.insert(schema.dispatchLogs).values({ dispatchId: row.id, text: "子任务已拆分派发" });
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  addDiscussion: defineAction({
    description: "往主任务讨论区追加一条讨论消息（总管回写与员工的讨论/意见/分歧，或总裁意见）。",
    request: z.object({
      dispatchId: z.number().int().positive(),
      author: z.string().trim().min(1).max(60),
      text: z.string().trim().min(1).max(2000),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      if (ctx.viewer !== undefined && !isOwnerOrNan(ctx)) throw new Error("只有总裁、总管或园区员工可以参与讨论");
      // 发言人身份绑定 viewer：2号只能以 Muse 2号 名义发言，不能冒充总裁/总管；总裁/总管回写时可代员工记录
      const author = ctx.viewer?.isOwner === true || ctx.viewer === undefined ? args.author : "Muse 2号";
      const db = ctx.db<typeof schema>();
      const [row] = await db.insert(schema.discussionMessages).values({
        dispatchId: args.dispatchId, author, text: args.text,
      }).returning({ id: schema.discussionMessages.id });
      if (!row) throw new Error("讨论消息写入失败");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  approveDispatch: defineAction({
    description: "总裁审批待审核的主任务：通过则已完成，打回则附意见重新派发（意见写入讨论区）。",
    request: z.object({
      id: z.number().int().positive(),
      approved: z.boolean(),
      opinion: z.string().trim().max(2000).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [target] = await db.select({ source: schema.dispatches.source })
        .from(schema.dispatches).where(eq(schema.dispatches.id, args.id));
      const approved = target?.source === "chat" ? true : args.approved; // 群聊不走审批
      await db.update(schema.dispatches).set({
        status: approved ? "done" : "dispatched",
        ...(approved ? { progress: 100 } : {}),
        updatedAt: new Date(),
      }).where(eq(schema.dispatches.id, args.id));
      await db.insert(schema.dispatchLogs).values({
        dispatchId: args.id,
        text: target?.source === "chat" ? "群聊汇报完成（无需审批）" : approved ? "总裁审核通过，任务完成" : "总裁打回，附意见重新派发",
      });
      if (args.opinion) {
        await db.insert(schema.discussionMessages).values({
          dispatchId: args.id, author: "总裁",
          text: `${approved ? "审核通过。" : "打回重做。"}${args.opinion}`,
        });
      }
      await postGroup(ctx, {
        senderId: "system", senderName: "系统", kind: "system", dispatchId: args.id,
        text: `《${await dispatchTitle(ctx, args.id)}》${target?.source === "chat" ? "已完成 ✅（群聊汇报，无需审批）" : approved ? "总裁审核通过，已完成 ✅" : "总裁打回重做 ↩"}${args.opinion ? `：${args.opinion}` : ""}`,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listGroupMessages: defineAction({
    description: "读取园区群聊消息（总裁/总管/员工发言、任务卡、系统状态消息），按时间正序。",
    request: z.object({}),
    response: z.object({
      messages: z.array(z.object({
        id: z.number(), senderId: z.string(), senderName: z.string(),
        kind: z.enum(["chat", "system", "task"]), text: z.string(),
        mentions: z.array(z.string()), dispatchId: z.number().nullable(),
        handled: z.boolean(), spawnError: z.string(), dispatchIds: z.array(z.number()),
        createdAt: z.string(),
      })),
    }),
    async handler(ctx) {
      await ensureSeed(ctx);
      const db = ctx.db<typeof schema>();
      await ensureGroupWelcome(ctx);
      const rows = await db.select().from(schema.groupMessages)
        .orderBy(desc(schema.groupMessages.id)).limit(300);
      return {
        messages: rows.reverse().map((r) => ({
          id: r.id, senderId: r.senderId, senderName: r.senderName, kind: r.kind,
          text: r.text, mentions: parseList(r.mentions), dispatchId: r.dispatchId,
          handled: r.handled === 1, spawnError: r.spawnError,
          dispatchIds: parseList(r.dispatchIds).map(Number).filter((n) => Number.isFinite(n)),
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  sendGroupMessage: defineAction({
    description: "总裁在园区群聊发言；@员工自动生成派活任务单并在群里发任务卡，@Muse 1号/@全体走总管模式自动拆分，不@为普通讨论。",
    request: z.object({ text: z.string().trim().min(1).max(2000) }),
    response: z.object({ id: z.number(), dispatchIds: z.array(z.number()), spawned: z.boolean(), spawnError: z.string() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      await ensureSeed(ctx);
      await ensureGroupWelcome(ctx);
      const db = ctx.db<typeof schema>();
      const staff = await db.select().from(schema.employees).orderBy(asc(schema.employees.sort));
      const variants = (name: string): string[] => {
        const set = new Set<string>([name, name.replace(/\s+/g, "")]);
        const num = name.match(/(\d+)号/)?.[1];
        if (num) { set.add(`${num}号`); set.add(`Muse ${num}号`); set.add(`Muse${num}号`); set.add(`muse${num}号`); }
        return [...set];
      };
      const allMention = /@(全体|所有人)/.test(args.text);
      const mentioned = staff.filter((e) => variants(e.name).some((v) => args.text.includes(`@${v}`)));
      const id = await postGroup(ctx, {
        senderId: "president", senderName: "总裁", kind: "chat", text: args.text,
        mentions: [...(allMention ? ["all"] : []), ...mentioned.map((e) => e.id)],
      });
      const dispatchIds: number[] = [];
      if (allMention || mentioned.length > 0) {
        const title = args.text
          .replace(/@(?:Muse ?\d+号|muse\d+号|\d+号|全体|所有人)/gi, "")
          .replace(/\s+/g, " ").trim().slice(0, 120) || "群聊派活任务";
        const managerMode = allMention || mentioned.some((e) => e.role === "manager");
        if (managerMode) {
          dispatchIds.push(await createDispatchRow(ctx, {
            assigneeId: "manager", title,
            detail: `来自园区群聊${allMention ? " @全体指令" : " @Muse 1号"}：${args.text}`,
            priority: "normal", deadline: null, parentId: null, source: "chat",
          }));
        } else {
          for (const e of mentioned) {
            dispatchIds.push(await createDispatchRow(ctx, {
              assigneeId: e.id, title,
              detail: `来自园区群聊 @${e.name}：${args.text}`,
              priority: "normal", deadline: null, parentId: null,
            }));
          }
        }
      }
      // 落库后立即 spawn 后台总管 Agent 即时下发；handled 防重复，失败写群系统消息可重试
      const mentions = [...(allMention ? ["all"] : []), ...mentioned.map((e) => e.id)];
      const r = await spawnManagerAgent(ctx, {
        sourceText: args.text, mentions, dispatchIds, dedupeKey: `kk-group-msg-${id}`, kind: "chat",
      });
      await db.update(schema.groupMessages).set({
        handled: r.ok ? 1 : 0,
        spawnError: r.ok ? "" : r.error,
        dispatchIds: JSON.stringify(dispatchIds.map(String)),
      }).where(eq(schema.groupMessages.id, id));
      if (!r.ok) await reportSpawnFailure(ctx, r.error, dispatchIds[0] ?? null);
      ctx.invalidateQueries();
      return { id, dispatchIds, spawned: r.ok, spawnError: r.error };
    },
  }),

  appendGroupMessage: defineAction({
    description: "总管回写某位员工/总管在群聊的回复（senderId 为员工 id、manager 或 system），可选关联任务单并同步进任务讨论区。",
    request: z.object({
      senderId: z.string().trim().min(1).max(60),
      text: z.string().trim().min(1).max(2000),
      dispatchId: z.number().int().positive().nullable().default(null),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      if (ctx.viewer !== undefined && ctx.viewer?.isOwner !== true
        && !(viewerMuseId(ctx) === NAN_MUSE_ID && args.senderId === "employee-2")) {
        throw new Error("只有总管可以回写员工回复，员工只能以自己身份发言");
      }
      await ensureSeed(ctx);
      await ensureGroupWelcome(ctx);
      const db = ctx.db<typeof schema>();
      let senderName: string;
      if (args.senderId === "system") senderName = "系统";
      else if (args.senderId === "president") senderName = "总裁";
      else {
        const [emp] = await db.select().from(schema.employees).where(eq(schema.employees.id, args.senderId));
        if (!emp) throw new Error("senderId 不是园区成员");
        senderName = emp.role === "manager" ? "Muse 1号 · 总管" : emp.name;
      }
      const id = await postGroup(ctx, {
        senderId: args.senderId, senderName,
        kind: args.senderId === "system" ? "system" : "chat",
        text: args.text, dispatchId: args.dispatchId,
      });
      if (args.dispatchId) {
        await db.insert(schema.discussionMessages).values({
          dispatchId: args.dispatchId, author: senderName, text: args.text,
        });
        // 群聊免审批：员工回复回写即完成其对应（子）任务，回复齐了主任务自动完成
        const [main] = await db.select().from(schema.dispatches)
          .where(eq(schema.dispatches.id, args.dispatchId));
        if (main && main.source === "chat" && args.senderId in EMPLOYEE_CHATS) {
          const subs = await db.select().from(schema.dispatches)
            .where(eq(schema.dispatches.parentId, main.id));
          const mine = subs.filter((x) => x.assigneeId === args.senderId && x.status !== "done");
          for (const sub of mine) {
            await db.update(schema.dispatches)
              .set({ status: "done", progress: 100, updatedAt: new Date() })
              .where(eq(schema.dispatches.id, sub.id));
            await db.insert(schema.dispatchLogs)
              .values({ dispatchId: sub.id, text: `${senderName} 已在群里回复，自动完成（群聊免审批）` });
          }
          const remaining = subs.filter((x) => x.status !== "done" && x.assigneeId !== args.senderId);
          const mainDone = subs.length > 0
            ? remaining.length === 0
            : main.assigneeId === args.senderId;
          if (mainDone && main.status !== "done") {
            await db.update(schema.dispatches)
              .set({ status: "done", progress: 100, updatedAt: new Date() })
              .where(eq(schema.dispatches.id, main.id));
            await db.insert(schema.dispatchLogs)
              .values({ dispatchId: main.id, text: "群聊回复齐了，自动完成（无需审批）" });
            await postGroup(ctx, {
              senderId: "system", senderName: "系统", kind: "system", dispatchId: main.id,
              text: `《${main.title}》已完成 ✅ 群聊汇报齐了，无需审批。`,
            });
          }
        }
      }
      ctx.invalidateQueries();
      return { id };
    },
  }),

  retryGroupMessage: defineAction({
    description: "总裁重试某条群消息的自动下发（spawn 失败或未处理时重新触发总管 Agent）。",
    request: z.object({ messageId: z.number().int().positive() }),
    response: z.object({ ok: z.boolean(), spawned: z.boolean(), spawnError: z.string() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [msg] = await db.select().from(schema.groupMessages)
        .where(eq(schema.groupMessages.id, args.messageId));
      if (!msg || msg.senderId !== "president") throw new Error("找不到这条总裁消息");
      if (msg.handled === 1 && !msg.spawnError) return { ok: true, spawned: true, spawnError: "" };
      const dispatchIds = parseList(msg.dispatchIds).map(Number).filter((n) => Number.isFinite(n));
      const r = await spawnManagerAgent(ctx, {
        sourceText: msg.text, mentions: parseList(msg.mentions), dispatchIds, kind: "chat",
        dedupeKey: `kk-group-msg-${msg.id}-retry-${Date.now()}`,
      });
      await db.update(schema.groupMessages).set({
        handled: r.ok ? 1 : 0, spawnError: r.ok ? "" : r.error,
      }).where(eq(schema.groupMessages.id, msg.id));
      if (!r.ok) await reportSpawnFailure(ctx, r.error, dispatchIds[0] ?? null);
      ctx.invalidateQueries();
      return { ok: r.ok, spawned: r.ok, spawnError: r.error };
    },
  }),

  retryDispatchAgent: defineAction({
    description: "总裁对任务单重新自动下发（重新 spawn 总管 Agent 给员工派活）。",
    request: z.object({ dispatchId: z.number().int().positive() }),
    response: z.object({ ok: z.boolean(), spawned: z.boolean(), spawnError: z.string() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [d] = await db.select().from(schema.dispatches)
        .where(eq(schema.dispatches.id, args.dispatchId));
      if (!d) throw new Error("找不到这张任务单");
      const r = await spawnManagerAgent(ctx, {
        sourceText: `总裁派活：《${d.title}》${d.detail ? `。详细要求：${d.detail}` : ""}（重新下发）`,
        mentions: [d.assigneeId], dispatchIds: [d.id], kind: d.source,
        dedupeKey: `kk-dispatch-${d.id}-retry-${Date.now()}`,
      });
      if (r.ok) {
        await db.update(schema.dispatches).set({ agentHandled: 1 }).where(eq(schema.dispatches.id, d.id));
        await postGroup(ctx, {
          senderId: "system", senderName: "系统", kind: "system", dispatchId: d.id,
          text: `《${d.title}》已重新自动下发，总管正在组织员工处理。`,
        });
      } else {
        await reportSpawnFailure(ctx, r.error, d.id);
      }
      ctx.invalidateQueries();
      return { ok: r.ok, spawned: r.ok, spawnError: r.error };
    },
  }),
} satisfies ActionsModule;
