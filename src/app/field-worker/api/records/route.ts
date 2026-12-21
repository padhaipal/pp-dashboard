// TEMPORARY(field-worker): part of the temporary worker dashboard. Remove with
// src/app/field-worker and public/field-worker.
//
// The only way records reach pp-sketch's field_worker_records (POST/GET
// field-worker/records). The worker is always the logged-in user, never a
// value from the browser, except for a dev answering a claim or leave.
import { auth } from "@/auth";
import { ppSketchFetch } from "@/lib/pp-sketch";
import { NextRequest } from "next/server";
import { canUseFieldWorker, MAX_RECORDS, WORKER_KINDS, type FieldWorkerRecordsResponse } from "../../shared";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 86_400_000;

const json = (body: unknown, status = 200) => Response.json(body, { status });

async function staffSession() {
  const session = await auth();
  if (!session?.user || !canUseFieldWorker(session.user.role) || !session.user.id) return null;
  return session.user;
}

async function forward(res: Response): Promise<Response> {
  const text = await res.text();
  return new Response(text, { status: res.status, headers: { "Content-Type": res.headers.get("Content-Type") ?? "application/json" } });
}

// Body: { records } from the worker app, or { worker_user_id, records } of
// kind "decision" from the activity page (devs only).
export async function POST(req: NextRequest) {
  const user = await staffSession();
  if (!user) return json({ message: "Unauthorized" }, 401);
  let body: { worker_user_id?: unknown; records?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ message: "Body must be JSON" }, 400);
  }
  const records = body.records;
  if (!Array.isArray(records) || records.length === 0 || records.length > MAX_RECORDS) {
    return json({ message: `records must hold 1 to ${MAX_RECORDS} items` }, 400);
  }
  const kinds = records.map((r) => (r && typeof r === "object" ? (r as { kind?: unknown }).kind : undefined));
  let worker = user.id;
  if (body.worker_user_id !== undefined && body.worker_user_id !== user.id) {
    if (user.role !== "dev") return json({ message: "Only a manager can answer for a worker" }, 403);
    if (typeof body.worker_user_id !== "string" || !UUID.test(body.worker_user_id)) {
      return json({ message: "worker_user_id must be a uuid" }, 400);
    }
    if (!kinds.every((k) => k === "decision")) return json({ message: "Only decisions can be saved for a worker" }, 403);
    worker = body.worker_user_id;
  } else if (!kinds.every((k) => (WORKER_KINDS as readonly unknown[]).includes(k))) {
    return json({ message: "Unknown record kind" }, 400);
  }
  const res = await ppSketchFetch("field-worker/records", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ worker_user_id: worker, records }),
  });
  return forward(res);
}

// The worker app reads only its own manager answers: ?kind=decision.
export async function GET(req: NextRequest) {
  const user = await staffSession();
  if (!user) return json({ message: "Unauthorized" }, 401);
  const kind = req.nextUrl.searchParams.get("kind");
  if (kind !== "decision") return json({ message: "Only kind=decision can be read here" }, 400);
  const now = Date.now();
  const qs = new URLSearchParams({
    worker_user_id: user.id,
    kind,
    from: new Date(now - 60 * DAY_MS).toISOString(),
    to: new Date(now + DAY_MS).toISOString(),
  });
  const res = await ppSketchFetch(`field-worker/records?${qs}`, { cache: "no-store" });
  if (!res.ok) return forward(res);
  const data = (await res.json()) as FieldWorkerRecordsResponse;
  // Never the summaries (other workers) or names: just this worker's answers.
  return json({ records: data.records });
}
