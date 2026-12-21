// @vitest-environment node
// TEMPORARY(field-worker): tests for the temporary worker dashboard. Remove
// with src/app/field-worker.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const auth = vi.fn();
const ppSketchFetch = vi.fn();
vi.mock("@/auth", () => ({ auth: () => auth() }));
vi.mock("@/lib/pp-sketch", () => ({ ppSketchFetch: (...a: unknown[]) => ppSketchFetch(...a) }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));

const { GET: page, fieldWorkerHtml } = await import("./route");
const records = await import("./api/records/route");
const { requestsOf, describe: describeRecord, istDayRange, istToday } = await import("./activity/activity-console");

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const as = (role: string, id: string | undefined = ME) => auth.mockResolvedValue({ user: { id, role, external_id: "x" } });
const post = (body: unknown) =>
  records.POST(new NextRequest("http://x/field-worker/api/records", { method: "POST", body: JSON.stringify(body) }));
const rec = (kind: string, over = {}) => ({ record_id: "r", kind, payload: {}, occurred_at: "2026-12-21T10:00:00Z", ...over });
const sentBody = () => JSON.parse((ppSketchFetch.mock.calls[0][1] as RequestInit).body as string);

beforeEach(() => {
  auth.mockReset();
  ppSketchFetch.mockReset();
  ppSketchFetch.mockResolvedValue(new Response(JSON.stringify({ saved: 1 }), { status: 200, headers: { "Content-Type": "application/json" } }));
});

describe("/field-worker page", () => {
  it("sends people without a login to /login and others to /dashboard", async () => {
    auth.mockResolvedValue(null);
    await expect(page()).rejects.toThrow("redirect:/login");
    as("education_official");
    await expect(page()).rejects.toThrow("redirect:/dashboard");
  });

  it("serves the app to admins with who is logged in", async () => {
    as("admin");
    const res = await page();
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    const html = await res.text();
    expect(html).toContain('<base href="/field-worker/">');
    expect(html).toContain(`"id":"${ME}"`);
  });

  it("cannot be broken out of the script tag", () => {
    const html = fieldWorkerHtml({ id: "a", external_id: "</script><b>", role: "admin" });
    expect(html).not.toContain("</script><b>");
  });
});

describe("POST /field-worker/api/records", () => {
  it("needs an admin or dev login", async () => {
    auth.mockResolvedValue(null);
    expect((await post({ records: [rec("click")] })).status).toBe(401);
    as("education_official");
    expect((await post({ records: [rec("click")] })).status).toBe(401);
    expect(ppSketchFetch).not.toHaveBeenCalled();
  });

  it("saves for the logged-in worker, whatever the browser says", async () => {
    as("admin");
    const res = await post({ worker_user_id: ME, records: [rec("click")] });
    expect(res.status).toBe(200);
    expect(ppSketchFetch.mock.calls[0][0]).toBe("field-worker/records");
    expect(sentBody()).toEqual({ worker_user_id: ME, records: [rec("click")] });
  });

  it("never lets a worker answer their own claim", async () => {
    as("admin");
    expect((await post({ records: [rec("decision")] })).status).toBe(400);
    as("dev");
    expect((await post({ records: [rec("decision")] })).status).toBe(400);
  });

  it("lets only a dev answer for a worker, and only with decisions", async () => {
    as("admin");
    expect((await post({ worker_user_id: OTHER, records: [rec("decision")] })).status).toBe(403);
    as("dev");
    expect((await post({ worker_user_id: OTHER, records: [rec("click")] })).status).toBe(403);
    expect((await post({ worker_user_id: "nope", records: [rec("decision")] })).status).toBe(400);
    expect(ppSketchFetch).not.toHaveBeenCalled();
    expect((await post({ worker_user_id: OTHER, records: [rec("decision")] })).status).toBe(200);
    expect(sentBody().worker_user_id).toBe(OTHER);
  });

  it("rejects bad bodies", async () => {
    as("admin");
    expect((await post({ records: [] })).status).toBe(400);
    expect((await post({ records: Array(51).fill(rec("click")) })).status).toBe(400);
    expect((await post({ records: [rec("other")] })).status).toBe(400);
    const res = await records.POST(new NextRequest("http://x/", { method: "POST", body: "{" }));
    expect(res.status).toBe(400);
  });

  it("passes pp-sketch errors on", async () => {
    as("admin");
    ppSketchFetch.mockResolvedValue(new Response("bad", { status: 422 }));
    expect((await post({ records: [rec("click")] })).status).toBe(422);
  });
});

describe("GET /field-worker/api/records", () => {
  const get = (q: string) => records.GET(new NextRequest(`http://x/field-worker/api/records${q}`));

  it("returns only the worker's own answers", async () => {
    as("admin");
    ppSketchFetch.mockResolvedValue(Response.json({ workers: [{ id: OTHER }], records: [rec("decision")], people: { a: "b" } }));
    const res = await get("?kind=decision");
    expect(await res.json()).toEqual({ records: [rec("decision")] });
    const url = new URL(`http://x/${ppSketchFetch.mock.calls[0][0]}`);
    expect(url.searchParams.get("worker_user_id")).toBe(ME);
    expect(url.searchParams.get("kind")).toBe("decision");
  });

  it("refuses other kinds and strangers", async () => {
    as("admin");
    expect((await get("?kind=click")).status).toBe(400);
    expect((await get("")).status).toBe(400);
    auth.mockResolvedValue(null);
    expect((await get("?kind=decision")).status).toBe(401);
    as("admin", "");
    expect((await get("?kind=decision")).status).toBe(401);
  });
});

describe("activity helpers", () => {
  it("pairs claims and leave with their answers, open ones first", () => {
    const list = requestsOf([
      rec("claim", { record_id: "2026-12-14", occurred_at: "2026-12-14T00:00:00Z" }),
      rec("decision", { record_id: "claim:2026-12-14", payload: { status: "approved", note: "ok" } }),
      rec("leave", { record_id: "l1", occurred_at: "2026-12-01T00:00:00Z" }),
      rec("leave", { record_id: "l2", occurred_at: "2026-12-02T00:00:00Z" }),
      rec("leave_cancel", { record_id: "l2" }),
      rec("click"),
    ]);
    expect(list.map((r) => [r.record.record_id, r.decision?.status ?? null, r.cancelled])).toEqual([
      ["l1", null, false],
      ["2026-12-14", "approved", false],
      ["l2", null, true],
    ]);
  });

  it("names people from the view-time lookup", () => {
    expect(describeRecord(rec("click", { payload: { person_id: "p", list: "top-students" } }), { p: "Ravi" })).toBe(
      "Opened WhatsApp: Ravi (top-students)",
    );
    expect(describeRecord(rec("clock_in", { payload: { type: "other", place: "BRC" } }), {})).toBe("Clocked in: BRC (not a listed school)");
    expect(
      describeRecord(rec("plan", { payload: { day: "2026-12-22", rows: [{ start: 900, title: "Calls", person_ids: ["p"] }] } }), { p: "Ravi" }),
    ).toBe("Confirmed plan for 2026-12-22: 15:00 Calls (Ravi)");
  });

  it("uses India days", () => {
    expect(istToday(new Date("2026-12-20T19:00:00Z"))).toBe("2026-12-21");
    expect(istDayRange("2026-12-21")).toEqual({ from: "2026-12-20T18:30:00.000Z", to: "2026-12-21T18:30:00.000Z" });
  });
});

describe("wiring", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
  it("lets admins read the call lists through the proxy, but not records", () => {
    const proxy = read("src/app/api/proxy/[...path]/route.ts");
    expect(proxy).toContain('{ pattern: /^field-worker\\/contacts$/, methods: ["GET"] }');
    expect(proxy).not.toMatch(/field-worker\\\/records/);
    expect(read("src/app/api/proxy/[...path]/public-allowlist.ts")).not.toContain("field-worker");
  });
  it("puts the user id in the session", () => {
    expect(read("src/auth.ts")).toContain("session.user.id = token.sub");
  });
});
