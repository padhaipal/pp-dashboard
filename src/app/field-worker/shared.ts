// TEMPORARY(field-worker): part of the temporary worker dashboard. Remove
// this whole folder (src/app/field-worker), public/field-worker and the lines
// tagged TEMPORARY(field-worker) elsewhere when the feature is removed.

export type FieldWorkerRole = "admin" | "dev";

// Workers are admins; managers are devs.
export const canUseFieldWorker = (role: string | undefined): role is FieldWorkerRole =>
  role === "admin" || role === "dev";

// What the browser may send (pp-sketch checks the same list). "decision" is a
// manager's answer to a claim or leave and only a dev may write one, for a
// worker, from the activity page.
export const WORKER_KINDS = [
  "block",
  "click",
  "clock_in",
  "location",
  "plan",
  "expense",
  "claim",
  "leave",
  "leave_cancel",
] as const;
export const MAX_RECORDS = 50;

export type FieldWorkerRecord = {
  record_id: string;
  kind: string;
  payload: Record<string, unknown>;
  occurred_at: string;
};

export type FieldWorkerSummary = {
  id: string;
  name: string | null;
  external_id: string;
  block_name: string | null;
  last_active_at: string | null;
  last_clock_in_at: string | null;
  last_clock_in_place: string | null;
  clicks_today: number;
  clicks_7d: number;
  pending: number;
};

export type FieldWorkerRecordsResponse = {
  workers: FieldWorkerSummary[];
  records: FieldWorkerRecord[];
  people: Record<string, string | null>;
};

export type Decision = { status: "approved" | "rejected"; note?: string };
