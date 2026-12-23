import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();
import { Office3D, type OfficePerson } from "./Office3D";
import avatar2 from "./assets/avatar-2.jpg";
import avatar3 from "./assets/avatar-3.jpg";
import avatar4 from "./assets/avatar-4.jpg";

type Employee = ApiResponse<typeof api, "listEmployees">["employees"][number];
type Dispatch = ApiResponse<typeof api, "listDispatches">["dispatches"][number];
type GroupMessage = ApiResponse<typeof api, "listGroupMessages">["messages"][number];
type Status = Employee["status"];
type DispatchStatus = Dispatch["status"];

const AVATARS: Record<string, string> = {
  "employee-2": avatar2,
  "employee-3": avatar3,
  "employee-4": avatar4,
};
const STATUS_LABEL: Record<Status, string> = { idle: "空闲", busy: "忙碌", unknown: "待回传" };
const STATUS_DOT: Record<Status, string> = { idle: "#34d399", busy: "#fb923c", unknown: "#94a3b8" };
const DSTATUS_LABEL: Record<DispatchStatus, string> = {
  pending: "待办", dispatched: "已派发", in_progress: "在办",
  review: "待审核", done: "已完成", failed: "失败",
};
const BOARD_FILTERS = [
  { key: "all", label: "全部" },
  { key: "todo", label: "待办" },
  { key: "doing", label: "在办" },
  { key: "review", label: "待审核" },
  { key: "done", label: "已完成" },
  { key: "failed", label: "失败" },
] as const;
type BoardFilter = (typeof BOARD_FILTERS)[number]["key"];
function inFilter(d: Dispatch, f: BoardFilter): boolean {
  if (f === "all") return true;
  if (f === "todo") return d.status === "pending" || d.status === "dispatched";
  if (f === "doing") return d.status === "in_progress";
  if (f === "review") return d.status === "review" && d.source === "formal";
  return d.status === f;
}
const PRIORITY_LABEL: Record<Dispatch["priority"], string> = {
  low: "低", normal: "普通", high: "高", urgent: "紧急",
};

function displayName(e: Employee): string {
  return e.role === "manager" ? "Muse 1号 · 总管" : e.name;
}
function videoEst(e: Employee): number | null {
  if (e.videoBlocked) return 0;
  if (e.videoWeekSeconds === null) return null;
  return Math.max(0, 100 - e.videoWeekSeconds);
}
function fmtTime(iso: string | null): string {
  if (!iso) return "待回传";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai", month: "numeric", day: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: false,
  });
}
function countdown(iso: string | null, now: number): string {
  if (!iso) return "待回传";
  const diff = new Date(iso).getTime() - now;
  if (diff <= 0) return "已过重置时间，待总管回写新数据";
  const mins = Math.floor(diff / 60000);
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  return d > 0 ? `还有 ${d} 天 ${h} 小时` : h > 0 ? `还有 ${h} 小时 ${m} 分` : `还有 ${m} 分钟`;
}

function Avatar({ e, size = 52 }: { e: Employee; size?: number }) {
  const src = AVATARS[e.id];
  if (src) {
    return (
      <img src={src} alt={`${e.name} 的头像`} width={size} height={size}
        className="shrink-0 rounded-full border-2 border-amber-200/50 bg-white object-cover"
        style={{ width: size, height: size }} />
    );
  }
  return (
    <div aria-hidden className="flex shrink-0 items-center justify-center rounded-full border-2 border-amber-300/70 bg-gradient-to-br from-[#1e3a5f] to-[#0f766e] font-bold text-amber-200"
      style={{ width: size, height: size, fontSize: size * 0.34 }}>
      1号
    </div>
  );
}

function Ring({ pct, label }: { pct: number | null; label: string }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const remain = pct === null ? null : Math.max(0, 100 - pct);
  return (
    <div className="relative h-[132px] w-[132px]">
      <svg viewBox="0 0 132 132" className="h-full w-full -rotate-90">
        <circle cx="66" cy="66" r={r} fill="none" stroke="#2a3a5f" strokeWidth="13" />
        {remain !== null && (
          <circle cx="66" cy="66" r={r} fill="none"
            stroke={remain < 30 ? "#f87171" : remain < 55 ? "#fb923c" : "#34d399"}
            strokeWidth="13" strokeLinecap="round"
            strokeDasharray={c} strokeDashoffset={c * (1 - remain / 100)} />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className="text-3xl font-bold tabular-nums">{remain === null ? "—" : `${Math.round(remain)}%`}</div>
        <div className="text-xs text-[var(--dim)]">{label}</div>
      </div>
    </div>
  );
}

function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  return (
    <div className="h-3 w-full overflow-hidden rounded-full bg-[#2a3a5f]">
      <div className="h-full rounded-full transition-all" style={{ width: `${Math.min(100, (value / max) * 100)}%`, background: color }} />
    </div>
  );
}

function DispatchForm({ employees, fixedAssignee, onDone }: {
  employees: Employee[];
  fixedAssignee?: string;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [assigneeId, setAssigneeId] = useState(fixedAssignee ?? "manager");
  const [detail, setDetail] = useState("");
  const [priority, setPriority] = useState<Dispatch["priority"]>("normal");
  const [deadline, setDeadline] = useState("");
  const [error, setError] = useState("");
  const create = useMutation({
    mutationFn: () => api.createDispatch({
      assigneeId, detail: detail.trim(), priority,
      deadline: deadline ? new Date(deadline).toISOString() : null,
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dispatches"] });
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "派活失败，请重试"),
  });
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!detail.trim()) { setError("请填写工作内容"); return; }
    setError("");
    create.mutate();
  };
  const inputCls = "w-full rounded-xl border border-[var(--border)] bg-[#0d1730] px-3 py-2.5 text-base text-[var(--text)] outline-none focus:border-amber-400";
  return (
    <form onSubmit={submit} className="space-y-3">
      {!fixedAssignee && (
        <label className="block">
          <span className="mb-1 block text-sm text-[var(--dim)]">派给谁</span>
          <select aria-label="派给谁" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} className={inputCls}>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {displayName(e)}{e.role === "manager" ? "（总管模式：接单拆分、组织讨论、汇总交付）" : `（${e.title.replace("员工 · ", "")}）`}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="block">
        <span className="mb-1 block text-sm text-[var(--dim)]">工作内容 *</span>
        <textarea {...FIELDS.createDispatch.detail} aria-label="工作内容" value={detail} rows={5}
          onChange={(e) => setDetail(e.target.value)}
          placeholder="直接写要干什么活……" className={inputCls} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1 block text-sm text-[var(--dim)]">优先级</span>
          <select aria-label="优先级" value={priority} onChange={(e) => setPriority(e.target.value as Dispatch["priority"])} className={inputCls}>
            <option value="low">低</option>
            <option value="normal">普通</option>
            <option value="high">高</option>
            <option value="urgent">紧急</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm text-[var(--dim)]">截止时间</span>
          <input aria-label="截止时间" type="datetime-local" value={deadline}
            onChange={(e) => setDeadline(e.target.value)} className={inputCls} />
        </label>
      </div>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <button type="submit" disabled={create.isPending}
        className="w-full rounded-xl bg-[var(--accent)] py-3 text-base font-bold text-[var(--on-accent)] disabled:opacity-50">
        {create.isPending ? "派发中…" : "生成任务单"}
      </button>
      <p className="text-xs leading-relaxed text-[var(--dim)]">
        这是正式派活：自动立即下发给员工，总管组织干活/讨论、汇总后待总裁审核。群里聊天汇报不用派活单，直接在群聊 @员工即可，回复齐了自动完成、不走审批。
      </p>
    </form>
  );
}

function DispatchCard({ d, employees, all }: { d: Dispatch; employees: Employee[]; all: Dispatch[] }) {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState(d.progress);
  const [log, setLog] = useState("");
  const [notice, setNotice] = useState("");
  const [showSplit, setShowSplit] = useState(false);
  const [subTitle, setSubTitle] = useState("");
  const [subDetail, setSubDetail] = useState("");
  const [subAssignee, setSubAssignee] = useState("employee-2");
  const [discAuthor, setDiscAuthor] = useState("Muse 1号 · 总管");
  const [discText, setDiscText] = useState("");
  const [opinion, setOpinion] = useState("");
  const [resultText, setResultText] = useState(d.result);
  const subtasks = all.filter((x) => x.parentId === d.id);
  useEffect(() => { setProgress(d.progress); }, [d.progress]);
  const assignee = employees.find((e) => e.id === d.assigneeId);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["dispatches"] });
  const setStatus = useMutation({
    mutationFn: (status: DispatchStatus) => api.setDispatchStatus({ id: d.id, status, log: status === "failed" ? (log.trim() || "执行失败（原因待总管回写）") : "" }),
    onSuccess: invalidate,
    onError: () => setNotice("状态更新失败，请重试"),
  });
  const saveProgress = useMutation({
    mutationFn: () => api.updateDispatchProgress({ id: d.id, progress, log: log.trim(), result: resultText.trim() }),
    onSuccess: () => { setLog(""); setNotice("进度已回写"); invalidate(); },
    onError: () => setNotice("进度回写失败，请重试"),
  });
  const createSub = useMutation({
    mutationFn: () => api.createSubtask({ parentId: d.id, assigneeId: subAssignee, title: subTitle.trim(), detail: subDetail.trim(), priority: "normal", deadline: null }),
    onSuccess: () => { setSubTitle(""); setSubDetail(""); setNotice("子任务已拆分派发"); invalidate(); },
    onError: () => setNotice("子任务创建失败，请重试"),
  });
  const addDisc = useMutation({
    mutationFn: () => api.addDiscussion({ dispatchId: d.id, author: discAuthor, text: discText.trim() }),
    onSuccess: () => { setDiscText(""); invalidate(); },
    onError: () => setNotice("讨论消息发送失败，请重试"),
  });
  const approve = useMutation({
    mutationFn: (approved: boolean) => api.approveDispatch({ id: d.id, approved, opinion: opinion.trim() }),
    onSuccess: () => { setOpinion(""); setNotice("审批结果已记录"); invalidate(); },
    onError: () => setNotice("审批失败，请重试"),
  });
  const statusColor: Record<DispatchStatus, string> = {
    pending: "#94a3b8", dispatched: "#60a5fa", in_progress: "#fb923c",
    review: "#c084fc", done: "#34d399", failed: "#f87171",
  };
  return (
    <article className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-bold break-words">{d.title}</h3>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            → {assignee ? displayName(assignee) : d.assigneeId}
            {" · "}优先级{PRIORITY_LABEL[d.priority]}
            {d.deadline ? ` · 截止 ${fmtTime(d.deadline)}` : ""}
            {" · "}{fmtTime(d.createdAt)} 建单
          </p>
        </div>
        <span className="rounded-full px-2.5 py-1 text-xs font-bold"
          style={{ background: `${statusColor[d.status]}26`, color: statusColor[d.status] }}>
          {DSTATUS_LABEL[d.status]}
        </span>
      </div>
      {d.detail && <p className="mt-2 text-sm whitespace-pre-wrap text-slate-200">{d.detail}</p>}
      <div className="mt-3 flex items-center gap-3">
        <div className="flex-1"><Bar value={d.progress} max={100} color={statusColor[d.status]} /></div>
        <span className="text-sm font-bold tabular-nums">{d.progress}%</span>
      </div>
      <div className="mt-3 grid grid-cols-[1fr_auto] items-end gap-2">
        <label className="block">
          <span className="mb-1 block text-xs text-[var(--dim)]">更新状态</span>
          <select aria-label={`任务「${d.title}」状态`} value={d.status}
            onChange={(e) => setStatus.mutate(e.target.value as DispatchStatus)}
            className="w-full rounded-lg border border-[var(--border)] bg-[#0d1730] px-2 py-2 text-sm">
            {(Object.keys(DSTATUS_LABEL) as DispatchStatus[]).map((s) => (
              <option key={s} value={s}>{DSTATUS_LABEL[s]}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-[var(--dim)]">进度 {progress}%</span>
          <input aria-label={`任务「${d.title}」进度`} type="range" min={0} max={100} step={5}
            value={progress} onChange={(e) => setProgress(Number(e.target.value))} className="w-28 accent-amber-400" />
        </label>
      </div>
      <div className="mt-2 flex gap-2">
        <input {...FIELDS.updateDispatchProgress.log} aria-label={`任务「${d.title}」进展日志`} value={log}
          onChange={(e) => setLog(e.target.value)} placeholder="进展日志（可选）"
          className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[#0d1730] px-3 py-2 text-sm" />
        <button type="button" disabled={saveProgress.isPending} onClick={() => saveProgress.mutate()}
          className="shrink-0 rounded-lg bg-[var(--surface2)] px-3 py-2 text-sm font-bold text-amber-200 disabled:opacity-50">
          回写进度
        </button>
      </div>
      {notice && <p role="status" className="mt-2 text-xs text-[var(--dim)]">{notice}</p>}
      {d.status === "failed" && (
        <div className="mt-3 rounded-xl bg-red-400/10 px-3 py-2.5">
          <div className="text-xs font-bold text-red-300">失败原因</div>
          <p className="mt-1 text-sm">{[...d.logs].reverse().find((l) => l.text.includes("失败"))?.text ?? "原因待总管回写"}</p>
          <button type="button" disabled={setStatus.isPending}
            onClick={() => setStatus.mutate("dispatched")}
            className="mt-2 rounded-lg bg-red-500/85 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            ↻ 重试（重新派发）
          </button>
        </div>
      )}

      {d.result && (
        <div className="mt-3 rounded-xl bg-emerald-400/10 px-3 py-2.5">
          <div className="text-xs font-bold text-emerald-300">成果汇总</div>
          <p className="mt-1 text-sm whitespace-pre-wrap">{d.result}</p>
        </div>
      )}
      <label className="mt-2 block">
        <span className="mb-1 block text-xs text-[var(--dim)]">成果（回写进度时一并保存）</span>
        <textarea {...FIELDS.updateDispatchProgress.result} aria-label={`任务「${d.title}」成果`} value={resultText} rows={2}
          onChange={(e) => setResultText(e.target.value)} placeholder="交付成果、链接、结论……"
          className="w-full rounded-lg border border-[var(--border)] bg-[#0d1730] px-3 py-2 text-sm" />
      </label>
      {d.parentId === null && subtasks.length > 0 && (
        <div className="mt-4 space-y-2">
          <h4 className="text-sm font-bold text-amber-200">子任务（{subtasks.filter((x) => x.status === "done").length}/{subtasks.length} 已完成，主任务进度由子任务汇总）</h4>
          {subtasks.map((sub) => <DispatchCard key={sub.id} d={sub} employees={employees} all={all} />)}
        </div>
      )}
      {d.parentId === null && d.assigneeId === "manager" && (
        <div className="mt-4 rounded-2xl border border-teal-400/30 bg-teal-400/5 p-3">
          <button type="button" onClick={() => setShowSplit(!showSplit)} aria-expanded={showSplit}
            className="w-full text-left font-bold text-teal-200">
            🧩 拆分派发（Muse 1号把主任务拆给员工）{showSplit ? " ▲" : " ▼"}
          </button>
          {showSplit && (
            <div className="mt-3 space-y-2">
              <select aria-label="子任务指派给" value={subAssignee} onChange={(e) => setSubAssignee(e.target.value)}
                className="w-full rounded-lg border border-[var(--border)] bg-[#0d1730] px-2 py-2 text-sm">
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>{displayName(e)}{e.role === "manager" ? "（自己做）" : ""}</option>
                ))}
              </select>
              <input {...FIELDS.createSubtask.title} aria-label="子任务标题" value={subTitle}
                onChange={(e) => setSubTitle(e.target.value)} placeholder="子任务标题 *"
                className="w-full rounded-lg border border-[var(--border)] bg-[#0d1730] px-3 py-2 text-sm" />
              <textarea {...FIELDS.createSubtask.detail} aria-label="子任务要求" value={subDetail} rows={2}
                onChange={(e) => setSubDetail(e.target.value)} placeholder="子任务要求（可选）"
                className="w-full rounded-lg border border-[var(--border)] bg-[#0d1730] px-3 py-2 text-sm" />
              <button type="button" disabled={createSub.isPending || !subTitle.trim()} onClick={() => createSub.mutate()}
                className="w-full rounded-lg bg-teal-500 py-2.5 font-bold text-white disabled:opacity-50">
                拆分并派发子任务
              </button>
            </div>
          )}
        </div>
      )}
      {d.parentId === null && (
        <div className="mt-4 rounded-2xl border border-[var(--border)] bg-[#0d1730] p-3">
          <h4 className="font-bold text-amber-200">💬 讨论区</h4>
          {d.discussions.length === 0
            ? <p className="mt-2 text-sm text-[var(--dim)]">暂无讨论。Muse 1号组织员工讨论后，会把意见与分歧回写到这里，总裁可全程查看。</p>
            : <ul className="mt-2 space-y-2">
                {d.discussions.map((m) => (
                  <li key={m.id} className="rounded-xl bg-[var(--surface)] px-3 py-2">
                    <div className="text-xs font-bold text-teal-200">{m.author} <span className="font-normal text-[var(--dim)]">· {fmtTime(m.createdAt)}</span></div>
                    <p className="mt-0.5 text-sm whitespace-pre-wrap">{m.text}</p>
                  </li>
                ))}
              </ul>}
          <div className="mt-3 flex gap-2">
            <select aria-label="讨论发言人" value={discAuthor} onChange={(e) => setDiscAuthor(e.target.value)}
              className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-2 text-sm">
              <option value="总裁">总裁</option>
              {employees.map((e) => <option key={e.id} value={displayName(e)}>{displayName(e)}</option>)}
            </select>
            <input {...FIELDS.addDiscussion.text} aria-label="讨论内容" value={discText}
              onChange={(e) => setDiscText(e.target.value)} placeholder="发表意见…"
              className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm" />
            <button type="button" disabled={addDisc.isPending || !discText.trim()} onClick={() => addDisc.mutate()}
              className="shrink-0 rounded-lg bg-[var(--surface2)] px-3 py-2 text-sm font-bold text-amber-200 disabled:opacity-50">发送</button>
          </div>
        </div>
      )}
      {d.parentId === null && d.status === "review" && d.source === "formal" && (
        <div className="mt-4 rounded-2xl border border-purple-400/40 bg-purple-400/10 p-3">
          <h4 className="font-bold text-purple-200">👑 待总裁审核</h4>
          <p className="mt-1 text-sm text-[var(--dim)]">Muse 1号已汇总成果（见上方「成果汇总」），请总裁审批。</p>
          <textarea {...FIELDS.approveDispatch.opinion} aria-label="审批意见" value={opinion} rows={2}
            onChange={(e) => setOpinion(e.target.value)} placeholder="审批意见（打回时必填说明改什么）"
            className="mt-2 w-full rounded-lg border border-[var(--border)] bg-[#0d1730] px-3 py-2 text-sm" />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" disabled={approve.isPending} onClick={() => approve.mutate(true)}
              className="rounded-lg bg-emerald-500 py-2.5 font-bold text-white disabled:opacity-50">✓ 通过（已完成）</button>
            <button type="button" disabled={approve.isPending} onClick={() => approve.mutate(false)}
              className="rounded-lg bg-red-500/85 py-2.5 font-bold text-white disabled:opacity-50">↩ 打回重做</button>
          </div>
        </div>
      )}
      {d.logs.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-[var(--border)] pt-2">
          {[...d.logs].reverse().slice(0, 6).map((l) => (
            <li key={l.id} className="text-xs text-[var(--dim)]">
              <span className="tabular-nums">{fmtTime(l.createdAt)}</span> · {l.text}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

const TABS = ["概览", "额度", "视频额度", "最近干的活", "派活"] as const;

function DetailSheet({ e, employees, dispatches, now, onClose }: {
  e: Employee;
  employees: Employee[];
  dispatches: Dispatch[];
  now: number;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("概览");
  const est = videoEst(e);
  const mine = dispatches.filter((d) => d.assigneeId === e.id);
  const kv = (k: string, v: string) => (
    <div className="flex items-baseline justify-between gap-4 border-b border-[var(--border)]/60 py-2.5 last:border-0">
      <span className="shrink-0 text-sm text-[var(--dim)]">{k}</span>
      <span className="text-right font-medium">{v}</span>
    </div>
  );
  const listBlock = (title: string, items: string[]) => (
    <section className="mt-4">
      <h4 className="mb-2 font-bold text-amber-200">{title}</h4>
      {items.length === 0
        ? <p className="text-sm text-[var(--dim)]">待回传</p>
        : <ul className="space-y-2">{items.map((it, i) => (
            <li key={i} className="rounded-xl bg-[#0d1730] px-3 py-2.5 text-sm leading-relaxed">{it}</li>
          ))}</ul>}
    </section>
  );
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/65 backdrop-blur-sm sm:items-center" role="dialog" aria-modal="true" aria-label={`${displayName(e)} 详情`}>
      <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-[var(--border)] bg-[#101a30] p-5 pb-safe sm:rounded-3xl">
        <div className="flex items-start gap-3">
          <Avatar e={e} size={60} />
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold">{displayName(e)}</h2>
            <p className="text-sm text-[var(--dim)]">{e.title}</p>
            <p className="mt-1 flex items-center gap-1.5 text-sm">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: e.videoBlocked ? "#f87171" : STATUS_DOT[e.status] }} />
              {STATUS_LABEL[e.status]} · {e.statusNote}
              {e.videoBlocked ? " · 视频被限制" : ""}
            </p>
          </div>
          <button type="button" aria-label="关闭详情" onClick={onClose}
            className="h-10 w-10 shrink-0 rounded-full bg-[var(--surface2)] text-lg">✕</button>
        </div>

        <div className="mt-4 flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="员工详情页签">
          {TABS.map((tb) => (
            <button key={tb} type="button" role="tab" aria-selected={tab === tb} onClick={() => setTab(tb)}
              className={`shrink-0 rounded-full px-3.5 py-2 text-sm font-bold ${tab === tb ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-[var(--surface2)] text-slate-200"}`}>
              {tb}
            </button>
          ))}
        </div>

        {tab === "概览" && (
          <div className="mt-3">
            <p className="rounded-xl bg-[#0d1730] px-3 py-3 leading-relaxed">{e.currentWork}</p>
            {kv("角色", e.role === "manager" ? "总管（汇总状态、转派任务、回写进度）" : "员工")}
            {kv("订阅", e.plan ?? "待回传")}
            {kv("周额度剩余", e.quotaUsedPct === null ? "待回传" : `${Math.round(100 - e.quotaUsedPct)}%（已用 ${Math.round(e.quotaUsedPct)}%）`)}
            {kv("视频预估剩余", est === null ? "待回传" : `约 ${est} 秒（约 ${Math.floor(est / 10)} 条）`)}
            {kv("手头任务单", `${mine.filter((d) => d.status !== "done" && d.status !== "failed").length} 张未完成 / 共 ${mine.length} 张`)}
            {kv("数据更新", `${fmtTime(e.snapshotAt)} · ${e.sourceNote}`)}
            <button type="button" onClick={() => setTab("派活")}
              className="mt-4 w-full rounded-xl bg-[var(--accent)] py-3 font-bold text-[var(--on-accent)]">
              给{displayName(e)}派活
            </button>
          </div>
        )}

        {tab === "额度" && (
          <div className="mt-3">
            <div className="flex flex-col items-center gap-2 py-2">
              <Ring pct={e.quotaUsedPct} label="周额度剩余" />
              <p className="text-sm text-[var(--dim)]">
                {e.plan ?? "订阅待回传"}
                {e.quotaUsedPct !== null ? ` · 已用 ${Math.round(e.quotaUsedPct)}%` : ""}
              </p>
            </div>
            {kv("重置时间", e.resetAt ? `${fmtTime(e.resetAt)}（北京时间）` : "待回传")}
            {kv("重置倒计时", countdown(e.resetAt, now))}
            {kv("额外 token 已用", e.extraUsedPct === null ? "待回传" : `${e.extraUsedPct}%`)}
            {kv("额外 token 剩余", e.extraRemaining ?? "待回传")}
            {kv("数据更新", `${fmtTime(e.snapshotAt)} · ${e.sourceNote}`)}
          </div>
        )}

        {tab === "视频额度" && (
          <div className="mt-3">
            <div className="rounded-2xl bg-[#0d1730] p-4">
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-[var(--dim)]">本周已生成</span>
                <span className="text-lg font-bold tabular-nums">
                  {e.videoWeekSeconds === null ? "待回传" : `${e.videoWeekSeconds} / 100 秒`}
                </span>
              </div>
              <div className="mt-2">
                <Bar value={e.videoWeekSeconds ?? 0} max={100}
                  color={e.videoBlocked ? "#f87171" : (e.videoWeekSeconds ?? 0) > 70 ? "#fb923c" : "#34d399"} />
              </div>
              <p className="mt-2 text-sm">
                预估剩余：<strong className="tabular-nums">{est === null ? "待回传" : `约 ${est} 秒（约 ${Math.floor(est / 10)} 条）`}</strong>
              </p>
            </div>
            {kv("本周生成", e.videoWeekCount === null ? "待回传" : `${e.videoWeekCount} 条 / ${e.videoWeekSeconds} 秒`)}
            {kv("最近滚动 7 天", e.videoRollingCount === null ? "待回传" : `${e.videoRollingCount} 条 / ${e.videoRollingSeconds} 秒`)}
            {kv("限制状态", e.videoBlocked === null ? "待回传" : e.videoBlocked ? "已被 7 天视频限制拦下（记 0）" : "未被限制拦下")}
            <p className="mt-3 rounded-xl bg-amber-400/10 px-3 py-2.5 text-sm leading-relaxed text-amber-100">{e.videoNote}</p>
            <p className="mt-2 text-xs text-[var(--dim)]">按 100 秒/周假设预估，非官方数据。预估剩余 = max(0, 100 − 本周已生成秒数)，已知被限制拦下记 0。</p>
          </div>
        )}

        {tab === "最近干的活" && (
          <div className="mt-1">
            {listBlock("正在推进", e.projects)}
            {listBlock("最近完成", e.recentDone)}
            {listBlock("定时活儿", e.scheduled)}
            <p className="mt-4 text-xs text-[var(--dim)]">数据更新 {fmtTime(e.snapshotAt)} · {e.sourceNote}</p>
          </div>
        )}

        {tab === "派活" && (
          <div className="mt-3">
            <DispatchForm employees={employees} fixedAssignee={e.id} onDone={() => {}} />
            {mine.length > 0 && (
              <div className="mt-5 space-y-3">
                <h4 className="font-bold text-amber-200">{displayName(e)}的任务单</h4>
                {mine.map((d) => <DispatchCard key={d.id} d={d} employees={employees} all={dispatches} />)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function MentionText({ text }: { text: string }) {
  const parts = text.split(/(@(?:Muse ?\d+号|muse\d+号|\d+号|全体|所有人))/gi);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("@")
          ? <span key={i} className="font-bold text-amber-300">{p}</span>
          : <span key={i}>{p}</span>)}
    </>
  );
}

function ChatTaskCard({ d, employees, all }: { d: Dispatch; employees: Employee[]; all: Dispatch[] }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [opinion, setOpinion] = useState("");
  const [notice, setNotice] = useState("");
  const approve = useMutation({
    mutationFn: (approved: boolean) => api.approveDispatch({ id: d.id, approved, opinion: opinion.trim() }),
    onSuccess: () => {
      setOpinion(""); setNotice("审批结果已记录");
      queryClient.invalidateQueries({ queryKey: ["dispatches"] });
      queryClient.invalidateQueries({ queryKey: ["group"] });
    },
    onError: () => setNotice("审批失败，请重试"),
  });
  const retry = useMutation({
    mutationFn: () => api.retryDispatchAgent({ dispatchId: d.id }),
    onSuccess: (r) => {
      setNotice(r.spawned ? "已重新自动下发，总管正在组织员工处理。" : `⚠️ 重新下发失败：${r.spawnError}`);
      queryClient.invalidateQueries({ queryKey: ["group"] });
      queryClient.invalidateQueries({ queryKey: ["dispatches"] });
    },
    onError: () => setNotice("重新下发失败，请重试"),
  });
  const assignee = employees.find((e) => e.id === d.assigneeId);
  const subs = all.filter((x) => x.parentId === d.id);
  const statusColor: Record<DispatchStatus, string> = {
    pending: "#94a3b8", dispatched: "#60a5fa", in_progress: "#fb923c",
    review: "#c084fc", done: "#34d399", failed: "#f87171",
  };
  return (
    <div className="mx-auto w-full max-w-[92%] rounded-2xl border border-amber-400/35 bg-[#16233f] p-3">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        aria-label={`任务卡《${d.title}》详情`}
        className="w-full text-left">
        <div className="flex items-start justify-between gap-2">
          <span className="min-w-0 font-bold break-words">📋 {d.title}</span>
          <span className="shrink-0 rounded-full px-2 py-0.5 text-xs font-bold"
            style={{ background: `${statusColor[d.status]}26`, color: statusColor[d.status] }}>
            {DSTATUS_LABEL[d.status]}
          </span>
        </div>
        <div className="mt-1 text-xs text-[var(--dim)]">
          → {assignee ? displayName(assignee) : d.assigneeId} · {fmtTime(d.createdAt)} 建单{d.source === "chat" ? " · 群聊汇报（免审批）" : " · 正式派活"} {open ? "▲ 收起" : "▼ 点开详情"}
        </div>
        <div className="mt-2 flex items-center gap-2">
          <div className="flex-1"><Bar value={d.progress} max={100} color={statusColor[d.status]} /></div>
          <span className="text-xs font-bold tabular-nums">{d.progress}%</span>
        </div>
      </button>
      {open && (
        <div className="mt-3 space-y-2 border-t border-[var(--border)] pt-3 text-sm">
          {d.detail && <p className="whitespace-pre-wrap text-slate-200">{d.detail}</p>}
          {subs.length > 0 && (
            <ul className="space-y-1.5">
              {subs.map((s) => {
                const sa = employees.find((e) => e.id === s.assigneeId);
                return (
                  <li key={s.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#0d1730] px-2.5 py-1.5 text-xs">
                    <span className="min-w-0 truncate">{sa ? displayName(sa) : s.assigneeId}：{s.title}</span>
                    <span className="shrink-0 font-bold" style={{ color: statusColor[s.status] }}>
                      {DSTATUS_LABEL[s.status]} {s.progress}%
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {d.result && (
            <div className="rounded-xl bg-emerald-400/10 px-3 py-2">
              <div className="text-xs font-bold text-emerald-300">成果汇总</div>
              <p className="mt-1 whitespace-pre-wrap">{d.result}</p>
            </div>
          )}
          {d.logs.length > 0 && (
            <ul className="space-y-1">
              {[...d.logs].reverse().slice(0, 4).map((l) => (
                <li key={l.id} className="text-xs text-[var(--dim)]">{fmtTime(l.createdAt)} · {l.text}</li>
              ))}
            </ul>
          )}
          {(d.status === "pending" || d.status === "dispatched" || d.status === "failed") && (
            <button type="button" disabled={retry.isPending} onClick={() => retry.mutate()}
              className="w-full rounded-lg bg-[var(--surface2)] py-2 text-sm font-bold text-amber-200 disabled:opacity-50">
              {retry.isPending ? "下发中…" : "↻ 重新下发（自动触发总管）"}
            </button>
          )}
          {d.source === "chat" && d.status === "done" && (
            <p className="text-xs text-emerald-300">✅ 群聊汇报已完成，无需审批</p>
          )}
          {d.status === "review" && d.source === "formal" && (
            <div className="rounded-xl border border-purple-400/40 bg-purple-400/10 p-2.5">
              <div className="text-xs font-bold text-purple-200">👑 待总裁审核</div>
              <textarea {...FIELDS.approveDispatch.opinion} aria-label="群聊审批意见" value={opinion} rows={2}
                onChange={(e) => setOpinion(e.target.value)} placeholder="审批意见（打回时说明改什么）"
                className="mt-2 w-full rounded-lg border border-[var(--border)] bg-[#0d1730] px-2.5 py-2 text-sm" />
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button" disabled={approve.isPending} onClick={() => approve.mutate(true)}
                  className="rounded-lg bg-emerald-500 py-2 font-bold text-white disabled:opacity-50">✓ 通过</button>
                <button type="button" disabled={approve.isPending} onClick={() => approve.mutate(false)}
                  className="rounded-lg bg-red-500/85 py-2 font-bold text-white disabled:opacity-50">↩ 打回</button>
              </div>
            </div>
          )}
          {notice && <p role="status" className="text-xs text-[var(--dim)]">{notice}</p>}
        </div>
      )}
    </div>
  );
}

function GroupChat({ employees, dispatches, messages, statusOf, visible }: {
  employees: Employee[];
  dispatches: Dispatch[];
  messages: GroupMessage[];
  statusOf: (e: Employee) => Status;
  visible: boolean;
}) {
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [picker, setPicker] = useState(false);
  const [notice, setNotice] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const send = useMutation({
    mutationFn: () => api.sendGroupMessage({ text: text.trim() }),
    onSuccess: (r) => {
      setText(""); setPicker(false);
      setNotice(r.spawned
        ? (r.dispatchIds.length > 0
          ? `已生成 ${r.dispatchIds.length} 张任务单并自动立即下发，总管正在群里确认、给员工派活。`
          : "已发送并自动触发总管组织回复。")
        : `⚠️ 自动下发失败：${r.spawnError}。可在任务卡上点「重新下发」重试。`);
      queryClient.invalidateQueries({ queryKey: ["group"] });
      queryClient.invalidateQueries({ queryKey: ["dispatches"] });
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "发送失败，请重试"),
  });
  useEffect(() => {
    const el = listRef.current;
    if (el && visible) el.scrollTop = el.scrollHeight;
  }, [messages.length, visible]);
  const mentionOptions = [
    { label: "全体（全员指令，总管拆分）", insert: "@全体 " },
    ...employees.map((e) => ({
      label: `${displayName(e)}${e.role === "manager" ? "（总管模式）" : ""}`,
      insert: `@${e.name} `,
    })),
  ];
  const pick = (insert: string) => {
    setText((t) => (/@[^@\s]*$/.test(t) ? t.replace(/@[^@\s]*$/, insert) : `${t}${insert}`));
    setPicker(false);
    inputRef.current?.focus();
  };
  const submit = () => {
    if (!text.trim()) { setNotice("先输入消息，@员工即可派活"); return; }
    setNotice("");
    send.mutate();
  };
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-3xl border border-[var(--border)] bg-[#0f1930]">
      <div className="border-b border-[var(--border)] px-4 py-3">
        <h2 className="font-bold">💬 园区群聊</h2>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="flex items-center gap-1.5 text-xs">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-400/20 text-[11px]" aria-hidden>👑</span>
            总裁
            <span className="h-2 w-2 rounded-full bg-emerald-400" aria-label="在线" />
          </span>
          {employees.map((e) => (
            <span key={e.id} className="flex items-center gap-1.5 text-xs">
              <Avatar e={e} size={24} />
              {displayName(e)}
              <span className="h-2 w-2 rounded-full"
                style={{ background: e.videoBlocked ? "#f87171" : STATUS_DOT[statusOf(e)] }}
                aria-label={STATUS_LABEL[statusOf(e)]} />
            </span>
          ))}
        </div>
        <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
          @员工发送即生成任务单；@Muse 1号 / @全体由总管拆分组织。总裁发消息后自动立即下发给员工：总管马上在群里确认、给被@的员工下发命令，收集回复回写进群。
        </p>
      </div>
      <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3" aria-label="群聊消息列表">
        {messages.map((m) => {
          if (m.kind === "system") {
            return (
              <div key={m.id} className="mx-auto w-fit max-w-[94%] rounded-full bg-[var(--surface2)] px-3 py-1.5 text-center text-xs text-slate-300">
                {m.text} <span className="text-[var(--dim)]">{fmtTime(m.createdAt)}</span>
              </div>
            );
          }
          if (m.kind === "task") {
            const d = dispatches.find((x) => x.id === m.dispatchId);
            return d
              ? <ChatTaskCard key={m.id} d={d} employees={employees} all={dispatches} />
              : <div key={m.id} className="mx-auto w-fit max-w-[94%] rounded-full bg-[var(--surface2)] px-3 py-1.5 text-center text-xs text-slate-300">{m.text}</div>;
          }
          const mine = m.senderId === "president";
          const sender = employees.find((e) => e.id === m.senderId);
          return (
            <div key={m.id} className={`flex gap-2 ${mine ? "flex-row-reverse" : ""}`}>
              {mine
                ? <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-400/25" aria-hidden>👑</span>
                : sender
                  ? <Avatar e={sender} size={36} />
                  : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface2)] text-sm" aria-hidden>🤖</span>}
              <div className={`min-w-0 max-w-[80%] ${mine ? "text-right" : ""}`}>
                <div className={`text-xs ${sender?.role === "manager" ? "font-bold text-teal-200" : mine ? "font-bold text-amber-200" : "text-[var(--dim)]"}`}>
                  {m.senderName} <span className="font-normal text-[var(--dim)]">{fmtTime(m.createdAt)}</span>
                </div>
                <div className={`mt-1 inline-block rounded-2xl px-3 py-2 text-left text-sm leading-relaxed whitespace-pre-wrap break-words ${mine ? "rounded-tr-sm bg-amber-400 text-[#2b1c08]" : "rounded-tl-sm bg-[var(--surface2)]"}`}>
                  <MentionText text={m.text} />
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="relative border-t border-[var(--border)] px-3 pt-2 pb-3">
        {picker && (
          <div className="absolute right-3 bottom-full left-3 mb-2 overflow-hidden rounded-2xl border border-[var(--border)] bg-[#16233f] shadow-2xl" role="listbox" aria-label="选择要@的人">
            {mentionOptions.map((o) => (
              <button key={o.insert} type="button" role="option" aria-selected="false" onClick={() => pick(o.insert)}
                className="block w-full px-4 py-2.5 text-left text-sm hover:bg-[var(--surface2)]">
                <span className="font-bold text-amber-300">@</span> {o.label}
              </button>
            ))}
          </div>
        )}
        {notice && <p role="status" className="mb-2 text-xs leading-relaxed text-[var(--dim)]">{notice}</p>}
        <div className="flex items-end gap-2">
          <button type="button" aria-label="@选人派活" onClick={() => setPicker(!picker)}
            className="h-11 w-11 shrink-0 rounded-full bg-[var(--surface2)] text-lg font-bold text-amber-300">@</button>
          <textarea {...FIELDS.sendGroupMessage.text} ref={inputRef} aria-label="群聊消息输入框"
            value={text} rows={2}
            onChange={(e) => { setText(e.target.value); setPicker(/@[^@\s]*$/.test(e.target.value)); }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
            placeholder="发消息… @Muse 2号 做一条视频（回车发送）"
            className="min-w-0 flex-1 resize-none rounded-2xl border border-[var(--border)] bg-[#0d1730] px-3 py-2.5 text-base outline-none focus:border-amber-400" />
          <button type="button" onClick={submit} disabled={send.isPending}
            className="h-11 shrink-0 rounded-full bg-[var(--accent)] px-5 font-bold text-[var(--on-accent)] disabled:opacity-50">
            {send.isPending ? "发送中…" : "发送"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function App() {
  const employeesQ = useQuery({ queryKey: ["employees"], queryFn: () => api.listEmployees({}), refetchInterval: 5000 });
  const dispatchesQ = useQuery({ queryKey: ["dispatches"], queryFn: () => api.listDispatches({}), refetchInterval: 5000 });
  const groupQ = useQuery({ queryKey: ["group"], queryFn: () => api.listGroupMessages({}), refetchInterval: 5000 });
  const [view, setView] = useState<"park" | "chat">("park");
  const [lastSeenId, setLastSeenId] = useState<number>(() => {
    try { return Number(localStorage.getItem("kk-group-last-seen") ?? 0) || 0; } catch { return 0; }
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showDispatch, setShowDispatch] = useState(false);
  const [boardFilter, setBoardFilter] = useState<BoardFilter>("all");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  const employees = useMemo(() => employeesQ.data?.employees ?? [], [employeesQ.data]);
  const dispatches = useMemo(() => dispatchesQ.data?.dispatches ?? [], [dispatchesQ.data]);
  const staff = employees.filter((e) => e.role === "employee");

  const groupMessages = useMemo(() => groupQ.data?.messages ?? [], [groupQ.data]);
  const unread = groupMessages.filter((m) => m.id > lastSeenId && m.senderId !== "president").length;
  useEffect(() => {
    const maxId = groupMessages.reduce((a, m) => Math.max(a, m.id), 0);
    const chatVisible = view === "chat" || window.matchMedia("(min-width: 1024px)").matches;
    if (chatVisible && maxId > lastSeenId) {
      setLastSeenId(maxId);
      try { localStorage.setItem("kk-group-last-seen", String(maxId)); } catch { /* ignore */ }
    }
  }, [groupMessages, view, lastSeenId]);

  const effectiveStatus = (e: Employee): Status => {
    if (dispatches.some((d) => d.assigneeId === e.id
      && (d.status === "pending" || d.status === "dispatched" || d.status === "in_progress"))) return "busy";
    return e.status;
  };

  const people: OfficePerson[] = employees.map((e) => {
    const mine = dispatches.filter((d) => d.assigneeId === e.id);
    const active = mine.find((d) => d.status === "in_progress")
      ?? mine.find((d) => d.status === "dispatched")
      ?? mine.find((d) => d.status === "pending");
    return {
      id: e.id,
      name: e.role === "manager" ? "Muse 1号" : e.name,
      plate: e.role === "manager" ? "Muse 1号·总管" : e.name,
      status: effectiveStatus(e),
      blocked: e.videoBlocked === true,
      work: active
        ? `${active.status === "in_progress" ? "正在做" : "接到任务"}：${active.title}`
        : e.currentWork,
      progress: active && active.status !== "pending" ? active.progress : null,
    };
  });

  const knownQuota = employees.filter((e) => e.quotaUsedPct !== null);
  const avgRemain = knownQuota.length
    ? Math.round(knownQuota.reduce((a, e) => a + (100 - (e.quotaUsedPct ?? 0)), 0) / knownQuota.length)
    : null;
  const knownVideo = employees.map(videoEst).filter((v): v is number => v !== null);
  const videoTotal = knownVideo.length ? knownVideo.reduce((a, b) => a + b, 0) : null;
  const idleCount = employees.filter((e) => effectiveStatus(e) === "idle").length;
  const busyCount = employees.filter((e) => effectiveStatus(e) === "busy").length;
  const latestSnapshot = employees.reduce<string | null>(
    (a, e) => (a === null || e.snapshotAt > a ? e.snapshotAt : a), null);
  const selected = employees.find((e) => e.id === selectedId) ?? null;

  const mainDispatches = dispatches.filter((d) => d.parentId === null);
  const doingCount = dispatches.filter((d) => d.status === "in_progress").length;
  const reviewCount = mainDispatches.filter((d) => d.status === "review" && d.source === "formal").length;
  const stats: [string, string][] = [
    ["在办任务", `${doingCount} 张`],
    ["待审核", `${reviewCount} 张`],
    ["空闲 / 忙碌", `${idleCount} / ${busyCount}`],
    ["平均周额度剩余", avgRemain === null ? "待回传" : `${avgRemain}%`],
    ["视频预估剩余合计", videoTotal === null ? "待回传" : `约 ${videoTotal} 秒`],
    ["数据更新", latestSnapshot ? fmtTime(latestSnapshot) : "—"],
  ];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto max-w-[1440px] px-3 pb-28 sm:px-5 lg:pb-10">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className={view === "chat" ? "hidden lg:block" : ""}>
        {/* hierarchy + overview */}
        <section className="pt-4">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span className="rounded-full bg-amber-400/15 px-3 py-1 font-bold text-amber-200">👑 总裁</span>
            <span className="text-[var(--dim)]">→</span>
            <span className="rounded-full bg-teal-400/15 px-3 py-1 font-bold text-teal-200">Muse 1号 · 总管</span>
            <span className="text-[var(--dim)]">→</span>
            <span className="rounded-full bg-slate-400/15 px-3 py-1 font-bold text-slate-200">员工 {staff.map((e) => e.name).join(" / ")}</span>
            <button type="button" onClick={() => setShowDispatch(true)}
              className="ml-auto rounded-full bg-[var(--accent)] px-4 py-2 font-bold text-[var(--on-accent)]">
              ＋ 派活
            </button>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
            {stats.map(([k, v]) => (
              <div key={k} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-center">
                <div className="truncate text-base font-bold tabular-nums sm:text-lg">{v}</div>
                <div className="mt-0.5 text-xs text-[var(--dim)]">{k}</div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-[var(--dim)]">
            状态灯：<span className="text-emerald-300">● 空闲</span>{" "}
            <span className="text-orange-300">● 忙碌</span>{" "}
            <span className="text-slate-400">● 待回传</span>{" "}
            <span className="text-red-300">● 视频被限制</span>
            。额度为各账号 Muse 自查回传快照，视频按 100 秒/周假设预估，非官方数据。
          </p>
        </section>

        {/* 3D office */}
        <section aria-label="3D muse kk园区" className="mt-3 h-[58dvh] min-h-[380px] overflow-hidden rounded-3xl border border-[var(--border)] shadow-2xl">
          {employeesQ.isPending
            ? <div className="flex h-full items-center justify-center text-[var(--dim)]">园区开灯中…</div>
            : employeesQ.isError
              ? <div className="flex h-full flex-col items-center justify-center gap-3 text-[var(--dim)]">
                  <p>员工数据加载失败</p>
                  <button type="button" onClick={() => employeesQ.refetch()} className="rounded-full bg-[var(--surface2)] px-4 py-2 font-bold text-amber-200">重试</button>
                </div>
              : <Office3D people={people} selectedId={selectedId} onSelect={setSelectedId} />}
        </section>

        {/* employee cards */}
        <section aria-label="员工列表" className="mt-5">
          <h2 className="text-lg font-bold">员工工位</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {employees.map((e) => {
              const st = effectiveStatus(e);
              const est = videoEst(e);
              return (
                <button key={e.id} type="button" onClick={() => setSelectedId(e.id)}
                  aria-label={`查看 ${displayName(e)} 详情`}
                  className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left transition-colors hover:border-amber-400/60">
                  <div className="flex items-center gap-3">
                    <div className="relative">
                      <Avatar e={e} size={56} />
                      <span className="absolute -right-0.5 -bottom-0.5 h-4 w-4 rounded-full border-2 border-[#131d33]"
                        style={{ background: e.videoBlocked ? "#f87171" : STATUS_DOT[st] }} />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate font-bold">{displayName(e)}</div>
                      <div className="truncate text-xs text-[var(--dim)]">{e.title}</div>
                      <div className="text-sm" style={{ color: e.videoBlocked ? "#f87171" : STATUS_DOT[st] }}>
                        {STATUS_LABEL[st]}{e.videoBlocked ? " · 视频被限制" : ""}
                      </div>
                    </div>
                  </div>
                  <p className="mt-3 line-clamp-2 min-h-10 text-sm text-slate-200">{e.currentWork}</p>
                  <div className="mt-3 space-y-2 text-xs text-[var(--dim)]">
                    <div>
                      <div className="mb-1 flex justify-between">
                        <span>周额度剩余</span>
                        <span className="font-bold text-slate-100 tabular-nums">
                          {e.quotaUsedPct === null ? "待回传" : `${Math.round(100 - e.quotaUsedPct)}%`}
                        </span>
                      </div>
                      <Bar value={e.quotaUsedPct === null ? 0 : 100 - e.quotaUsedPct} max={100}
                        color={e.quotaUsedPct === null ? "#475569" : 100 - e.quotaUsedPct < 30 ? "#f87171" : "#34d399"} />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between">
                        <span>视频预估剩余</span>
                        <span className="font-bold text-slate-100 tabular-nums">
                          {est === null ? "待回传" : `约 ${est} 秒 · ${Math.floor(est / 10)} 条`}
                        </span>
                      </div>
                      <Bar value={est ?? 0} max={100} color={e.videoBlocked ? "#f87171" : "#60a5fa"} />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* dispatch board */}
        <section aria-label="派活任务板" className="mt-7">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">派活任务板</h2>
            <button type="button" onClick={() => setShowDispatch(true)}
              className="rounded-full bg-[var(--surface2)] px-4 py-2 text-sm font-bold text-amber-200">
              ＋ 新任务单
            </button>
          </div>
          <p className="mt-1 text-xs text-[var(--dim)]">
            执行链路：总裁派活 → 自动立即下发给员工（派给 1号自动拆子任务给全体员工）→ 总管组织讨论、汇总成果回写 → 待总裁审核（通过 / 打回）。页面每 5 秒自动刷新任务与员工状态。
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="任务状态筛选">
            {BOARD_FILTERS.map((f) => {
              const n = mainDispatches.filter((d) => inFilter(d, f.key)).length;
              return (
                <button key={f.key} type="button" role="tab" aria-selected={boardFilter === f.key}
                  onClick={() => setBoardFilter(f.key)}
                  className={`rounded-full px-3.5 py-2 text-sm font-bold ${boardFilter === f.key ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-[var(--surface2)] text-slate-200"}`}>
                  {f.label} {n}
                </button>
              );
            })}
          </div>
          {dispatchesQ.isPending
            ? <p className="mt-4 text-[var(--dim)]">加载任务单…</p>
            : mainDispatches.length === 0
              ? <div className="mt-4 rounded-3xl border border-dashed border-[var(--border)] p-8 text-center text-[var(--dim)]">
                  <p className="text-3xl" aria-hidden>🗂️</p>
                  <p className="mt-2">还没有任务单。点「派活」，给 Muse 1号（总管）或指定员工安排第一件活儿。</p>
                </div>
              : mainDispatches.filter((d) => inFilter(d, boardFilter)).length === 0
                ? <p className="mt-4 rounded-3xl border border-dashed border-[var(--border)] p-6 text-center text-[var(--dim)]">这个状态下暂无任务单。</p>
                : <div className="mt-4 grid gap-3 lg:grid-cols-2">
                    {mainDispatches.filter((d) => inFilter(d, boardFilter)).map((d) => <DispatchCard key={d.id} d={d} employees={employees} all={dispatches} />)}
                  </div>}
        </section>
        </div>
        <aside aria-label="园区群聊栏"
          className={`${view === "park" ? "hidden lg:block" : ""} h-[calc(100dvh-10.5rem)] pt-4 lg:sticky lg:top-4 lg:h-[calc(100dvh-2rem)]`}>
          <GroupChat employees={employees} dispatches={dispatches} messages={groupMessages}
            statusOf={effectiveStatus} visible={view === "chat"} />
        </aside>
        </div>
      </main>

      {/* mobile bottom tabs */}
      <nav aria-label="园区与群聊切换"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[#0d1730]/95 pb-safe backdrop-blur lg:hidden">
        <div className="grid grid-cols-2">
          <button type="button" onClick={() => setView("park")} aria-pressed={view === "park"}
            className={`py-3 text-base font-bold ${view === "park" ? "text-amber-300" : "text-[var(--dim)]"}`}>
            🏢 园区
          </button>
          <button type="button" onClick={() => setView("chat")} aria-pressed={view === "chat"}
            className={`relative py-3 text-base font-bold ${view === "chat" ? "text-amber-300" : "text-[var(--dim)]"}`}>
            💬 群聊
            {unread > 0 && (
              <span className="absolute top-1.5 ml-1 inline-flex min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-xs font-bold text-white">
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </button>
        </div>
      </nav>

      {selected && (
        <DetailSheet e={selected} employees={employees} dispatches={dispatches} now={now}
          onClose={() => setSelectedId(null)} />
      )}
      {showDispatch && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/65 backdrop-blur-sm sm:items-center" role="dialog" aria-modal="true" aria-label="派活">
          <div className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-[var(--border)] bg-[#101a30] p-5 pb-safe sm:rounded-3xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-xl font-bold">派活</h2>
              <button type="button" aria-label="关闭派活" onClick={() => setShowDispatch(false)}
                className="h-10 w-10 rounded-full bg-[var(--surface2)] text-lg">✕</button>
            </div>
            <DispatchForm employees={employees} onDone={() => setShowDispatch(false)} />
          </div>
        </div>
      )}
    </div>
  );
}
