"use client";

// TEMPORARY(field-worker): part of the temporary worker dashboard. Remove with
// src/app/field-worker and public/field-worker.
//
// Reads GET field-worker/records through /api/proxy (devs pass the proxy
// without an allowlist entry); writes answers through /field-worker/api/records.
// Names of the people a worker contacted are looked up by pp-sketch at view
// time: the records hold only ids.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Decision, FieldWorkerRecord, FieldWorkerRecordsResponse, FieldWorkerSummary } from "../shared";

const IST = "Asia/Kolkata";
const DAY_MS = 86_400_000;

// "2026-12-21" for today in India.
export function istToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: IST }).format(now);
}
// [start, end) of an IST day as instants.
export function istDayRange(day: string): { from: string; to: string } {
  const start = new Date(`${day}T00:00:00+05:30`);
  return { from: start.toISOString(), to: new Date(start.getTime() + DAY_MS).toISOString() };
}
const time = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { timeZone: IST, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
const rupees = (v: unknown) => `₹${Math.round(num(v)).toLocaleString("en-IN")}`;

export type Request = { kind: "claim" | "leave"; record: FieldWorkerRecord; decision: (Decision & { at: string }) | null; cancelled: boolean };

// Claims and leave with their answers (decision record_id = "<kind>:<record_id>").
export function requestsOf(records: FieldWorkerRecord[]): Request[] {
  const decisions = new Map(records.filter((r) => r.kind === "decision").map((r) => [r.record_id, r]));
  const cancelled = new Set(records.filter((r) => r.kind === "leave_cancel").map((r) => r.record_id));
  return records
    .filter((r): r is FieldWorkerRecord & { kind: "claim" | "leave" } => r.kind === "claim" || r.kind === "leave")
    .map((r) => {
      const d = decisions.get(`${r.kind}:${r.record_id}`);
      return {
        kind: r.kind,
        record: r,
        decision: d ? { status: d.payload.status as Decision["status"], note: str(d.payload.note), at: d.occurred_at } : null,
        cancelled: r.kind === "leave" && cancelled.has(r.record_id),
      };
    })
    .sort((a, b) => Number(!!a.decision || a.cancelled) - Number(!!b.decision || b.cancelled) || b.record.occurred_at.localeCompare(a.record.occurred_at));
}

// One line of the day timeline.
export function describe(r: FieldWorkerRecord, people: Record<string, string | null>): string {
  const p = r.payload;
  switch (r.kind) {
    case "click":
      return `Opened WhatsApp: ${people[str(p.person_id)] ?? "unknown person"}${p.list ? ` (${str(p.list)})` : ""}`;
    case "clock_in":
      return p.type === "end"
        ? `Ended day${p.km != null ? ` · ${num(p.km).toFixed(1)} km home (est.)` : ""}`
        : `Clocked in: ${str(p.place) || "unnamed place"}${p.type === "school" ? (p.udise ? ` (UDISE ${str(p.udise)})` : "") : " (not a listed school)"}${p.km != null ? ` · +${num(p.km).toFixed(1)} km (est.)` : ""}${p.simulated ? " · SIMULATED" : ""}`;
    case "location":
      return `Location ${num(p.lat).toFixed(4)}, ${num(p.lon).toFixed(4)}${p.acc != null ? ` ±${num(p.acc)} m` : ""}${p.simulated ? " · SIMULATED" : ""}`;
    case "plan": {
      const rows = Array.isArray(p.rows) ? (p.rows as Record<string, unknown>[]) : [];
      return `Confirmed plan for ${str(p.day)}: ${rows
        .map((row) => {
          const ids = Array.isArray(row.person_ids) ? (row.person_ids as string[]) : [];
          const names = ids.map((id) => people[id] ?? "?").join(", ");
          return `${String(Math.floor(num(row.start) / 60)).padStart(2, "0")}:${String(num(row.start) % 60).padStart(2, "0")} ${str(row.title)}${names ? ` (${names})` : ""}`;
        })
        .join(" · ")}`;
    }
    case "block":
      return `Chose block ${str(p.name)}${p.district ? `, ${str(p.district)}` : ""}`;
    case "expense":
      return `Expense ${rupees(p.amount)} · ${str(p.category)}${p.note ? ` · ${str(p.note)}` : ""}`;
    default:
      return r.kind;
  }
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`${res.status} ${await res.text().catch(() => "")}`.trim());
  return (await res.json()) as T;
}

export function ActivityConsole() {
  const [workers, setWorkers] = useState<FieldWorkerSummary[] | null>(null);
  const [error, setError] = useState("");
  const [block, setBlock] = useState("");
  const [day, setDay] = useState(istToday());
  const [selected, setSelected] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  // The detail shown, and which worker/day/reload it was fetched for.
  const [detail, setDetail] = useState<{ key: string; data: FieldWorkerRecordsResponse } | null>(null);
  const detailKey = `${selected}|${day}|${reload}`;

  useEffect(() => {
    let live = true;
    getJson<FieldWorkerRecordsResponse>("/api/proxy/field-worker/records")
      .then((d) => live && (setWorkers(d.workers), setError("")))
      .catch((e: Error) => live && setError(`Could not load workers: ${e.message}`));
    return () => {
      live = false;
    };
  }, [reload]);

  useEffect(() => {
    if (!selected) return;
    let live = true;
    const { from, to } = istDayRange(day);
    const qs = new URLSearchParams({ worker_user_id: selected, from, to });
    const key = `${selected}|${day}|${reload}`;
    getJson<FieldWorkerRecordsResponse>(`/api/proxy/field-worker/records?${qs}`)
      .then((d) => live && (setDetail({ key, data: d }), setError("")))
      .catch((e: Error) => live && setError(`Could not load activity: ${e.message}`));
    return () => {
      live = false;
    };
  }, [selected, day, reload]);
  const loadingDetail = detail?.key !== detailKey;

  const blocks = useMemo(() => [...new Set((workers ?? []).map((w) => w.block_name).filter((b): b is string => !!b))].sort(), [workers]);
  const shown = (workers ?? []).filter((w) => !block || w.block_name === block);
  const worker = workers?.find((w) => w.id === selected) ?? null;

  const decide = useCallback(
    async (req: Request, status: Decision["status"], note: string) => {
      if (!selected) return;
      const res = await fetch("/field-worker/api/records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          worker_user_id: selected,
          records: [
            {
              record_id: `${req.kind}:${req.record.record_id}`,
              kind: "decision",
              payload: { status, note: note.trim() },
              occurred_at: new Date().toISOString(),
            },
          ],
        }),
      });
      if (!res.ok) {
        setError(`Could not save: ${res.status} ${await res.text().catch(() => "")}`);
        return;
      }
      setReload((n) => n + 1);
    },
    [selected],
  );

  return (
    <div className="space-y-6">
      {error && <p className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap items-end gap-4 text-sm">
        <label className="flex flex-col gap-1">
          <span className="text-zinc-500">Block</span>
          <select value={block} onChange={(e) => setBlock(e.target.value)} className="rounded border border-zinc-300 bg-white px-2 py-1">
            <option value="">All blocks</option>
            {blocks.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-zinc-500">Day (India time)</span>
          <input type="date" value={day} max={istToday()} onChange={(e) => e.target.value && setDay(e.target.value)} className="rounded border border-zinc-300 bg-white px-2 py-1" />
        </label>
        <button onClick={() => setReload((n) => n + 1)} className="rounded border border-zinc-300 bg-white px-3 py-1 hover:bg-zinc-100">
          Refresh
        </button>
      </div>

      <div className="overflow-x-auto rounded border border-zinc-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 text-left text-zinc-500">
            <tr>
              <th className="px-3 py-2">Worker</th>
              <th className="px-3 py-2">Block</th>
              <th className="px-3 py-2">Last active</th>
              <th className="px-3 py-2">WhatsApp opens today / 7 days</th>
              <th className="px-3 py-2">Last clock-in</th>
              <th className="px-3 py-2">Waiting for you</th>
            </tr>
          </thead>
          <tbody>
            {workers === null && !error && (
              <tr>
                <td colSpan={6} className="px-3 py-4 text-zinc-500">
                  Loading…
                </td>
              </tr>
            )}
            {workers?.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-4 text-zinc-500">
                  No worker has used the field app yet.
                </td>
              </tr>
            )}
            {shown.map((w) => (
              <tr key={w.id} onClick={() => setSelected(w.id)} className={`cursor-pointer border-t border-zinc-100 hover:bg-zinc-50 ${w.id === selected ? "bg-emerald-50" : ""}`}>
                <td className="px-3 py-2">
                  <div className="font-medium text-zinc-900">{w.name || "(no name)"}</div>
                  <div className="text-xs text-zinc-500">{w.external_id}</div>
                </td>
                <td className="px-3 py-2">{w.block_name ?? "—"}</td>
                <td className="px-3 py-2">{time(w.last_active_at)}</td>
                <td className="px-3 py-2">
                  {w.clicks_today} / {w.clicks_7d}
                </td>
                <td className="px-3 py-2">
                  {time(w.last_clock_in_at)}
                  {w.last_clock_in_place ? <div className="text-xs text-zinc-500">{w.last_clock_in_place}</div> : null}
                </td>
                <td className="px-3 py-2">{w.pending ? <span className="rounded bg-amber-100 px-2 py-0.5 text-amber-800">{w.pending}</span> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {worker && (
        <WorkerDetail key={worker.id} worker={worker} day={day} detail={detail?.data ?? null} loading={loadingDetail} onDecide={decide} />
      )}
    </div>
  );
}

function WorkerDetail({
  worker,
  day,
  detail,
  loading,
  onDecide,
}: {
  worker: FieldWorkerSummary;
  day: string;
  detail: FieldWorkerRecordsResponse | null;
  loading: boolean;
  onDecide: (req: Request, status: Decision["status"], note: string) => Promise<void>;
}) {
  const records = detail?.records ?? [];
  const { from, to } = istDayRange(day);
  const timeline = records
    .filter((r) => !["claim", "leave", "leave_cancel", "decision"].includes(r.kind) && r.occurred_at >= from && r.occurred_at < to)
    .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  const requests = requestsOf(records);
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="rounded border border-zinc-200 bg-white p-4">
        <h2 className="mb-3 font-semibold text-zinc-900">
          {worker.name || worker.external_id} · {day}
        </h2>
        {loading && <p className="text-sm text-zinc-500">Loading…</p>}
        {!loading && timeline.length === 0 && <p className="text-sm text-zinc-500">Nothing recorded this day.</p>}
        <ol className="space-y-1 text-sm">
          {timeline.map((r) => (
            <li key={`${r.kind}:${r.record_id}`} className="flex gap-3">
              <span className="w-12 shrink-0 font-mono text-zinc-500">
                {new Date(r.occurred_at).toLocaleTimeString("en-IN", { timeZone: IST, hour: "2-digit", minute: "2-digit", hour12: false })}
              </span>
              <span className="text-zinc-800">{describe(r, detail?.people ?? {})}</span>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-zinc-500">A WhatsApp open means the worker tapped the button; it does not show that a call happened.</p>
      </section>
      <section className="rounded border border-zinc-200 bg-white p-4">
        <h2 className="mb-3 font-semibold text-zinc-900">Claims and leave</h2>
        {requests.length === 0 && <p className="text-sm text-zinc-500">None yet.</p>}
        <ul className="space-y-3">
          {requests.map((req) => (
            <RequestRow key={`${req.kind}:${req.record.record_id}`} req={req} onDecide={onDecide} />
          ))}
        </ul>
      </section>
    </div>
  );
}

function RequestRow({ req, onDecide }: { req: Request; onDecide: (req: Request, status: Decision["status"], note: string) => Promise<void> }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const p = req.record.payload;
  const summary =
    req.kind === "claim"
      ? `Week of ${str(p.week)}: ${rupees(p.total)} (${num(p.km).toFixed(1)} km est. × ₹${num(p.rate)} = ${rupees(p.travel_amount)}, expenses ${rupees(p.expense_amount)})${p.auto ? " · sent automatically" : ""}${p.checked ? " · checked by worker" : ""}`
      : `Leave ${str(p.from)}${p.to !== p.from ? ` to ${str(p.to)}` : ""}${p.reason ? ` · ${str(p.reason)}` : ""}`;
  const act = async (status: Decision["status"]) => {
    setBusy(true);
    await onDecide(req, status, note);
    setBusy(false);
  };
  return (
    <li className="rounded border border-zinc-100 p-3 text-sm">
      <div className="text-zinc-800">{summary}</div>
      {req.kind === "claim" && p.note ? <div className="text-zinc-500">Worker note: {str(p.note)}</div> : null}
      <div className="mt-1 text-xs text-zinc-500">Sent {time(req.record.occurred_at)}</div>
      {req.cancelled ? (
        <div className="mt-2 text-zinc-500">Cancelled by the worker</div>
      ) : req.decision ? (
        <div className="mt-2">
          <span className={req.decision.status === "approved" ? "text-emerald-700" : "text-red-700"}>{req.decision.status === "approved" ? "Approved" : "Rejected"}</span>{" "}
          <span className="text-xs text-zinc-500">{time(req.decision.at)}</span>
          {req.decision.note ? <div className="text-zinc-600">“{req.decision.note}”</div> : null}
          <button disabled={busy} onClick={() => act(req.decision!.status === "approved" ? "rejected" : "approved")} className="ml-2 text-xs underline text-zinc-500">
            Change to {req.decision.status === "approved" ? "rejected" : "approved"}
          </button>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Note for the worker (optional)" className="min-w-0 flex-1 rounded border border-zinc-300 px-2 py-1" />
          <button disabled={busy} onClick={() => act("approved")} className="rounded bg-emerald-700 px-3 py-1 text-white disabled:opacity-50">
            Approve
          </button>
          <button disabled={busy} onClick={() => act("rejected")} className="rounded bg-red-700 px-3 py-1 text-white disabled:opacity-50">
            Reject
          </button>
        </div>
      )}
    </li>
  );
}
