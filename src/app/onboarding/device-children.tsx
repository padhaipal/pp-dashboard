"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { parseChildrenSheet, type SheetChild } from "./children-sheet";

// "Children on this phone": the list behind the WhatsApp `Swap` command on a
// field device or a teacher's phone. Backend: pp-sketch device-children
// (src/docs/field-devices.md there).

type HomeOutcome = "linked" | "waiting" | "confirm" | "refused";
type ChildRow = {
  id: string;
  name: string;
  age: number | null;
  home_phone: string | null;
  home_status: "linked" | "confirm" | "waiting" | "none";
  home_account_name: string | null;
  level: number | null;
  aser_level: number | null;
  school_messages: number;
  home_messages: number;
  last_used_at: string | null;
  reading_now: boolean;
};
type Overview = { teacher: { id: string; name: string | null } | null; children: ChildRow[] };
type ImportResponse = {
  results: { name: string; status: "added" | "already_listed" | "error"; home: HomeOutcome | null; error?: string }[];
  removed: number;
};

const ASER_LABEL = ["Beginner", "Letters", "Words", "Paragraph", "Story"];
const WHATSAPP_LIST_ROWS = 10;

const inputCls =
  "border border-zinc-300 rounded px-2 py-1 text-sm bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500 disabled:bg-zinc-100";
const primaryBtnCls = "text-sm px-3 py-1 bg-emerald-500 text-white rounded hover:bg-emerald-600 disabled:opacity-40";
const smallBtnCls = "rounded border border-zinc-300 px-1.5 text-[11px] text-zinc-600 hover:bg-zinc-50 disabled:opacity-40";

async function call<T>(path: string, init?: { method: string; body?: unknown }): Promise<T> {
  const res = await fetch(`/api/proxy/device-children/${path}`, {
    method: init?.method ?? "GET",
    ...(init?.body !== undefined && {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(init.body),
    }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
    const message = Array.isArray(body?.message) ? body.message.join("; ") : body?.message;
    throw new Error(message ?? `HTTP ${res.status}`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export function DeviceChildren({ deviceId, fieldDevice }: { deviceId: string; fieldDevice: boolean }) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let cancelled = false;
    call<Overview>(deviceId)
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setError(null);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [deviceId, version]);

  return (
    <section className="space-y-3 border-t border-zinc-200 pt-3" aria-label="Children on this phone">
      <div>
        <h3 className="text-sm font-medium text-zinc-800">Children on this phone</h3>
        <p className="mt-1 text-xs text-zinc-500">
          On the phone&apos;s WhatsApp chat with PadhaiPal, type <code>Swap</code> to pick who is reading,{" "}
          <code>Child Insha 6</code> to add a child, or <code>New child</code> for a child whose results should not be
          saved.
        </p>
      </div>
      {error && <p className="text-sm text-red-600">Could not load the children — {error}</p>}
      {!data && !error && <p className="text-sm text-zinc-400">Loading…</p>}
      {data && (
        <>
          {fieldDevice && (
            <p className="text-xs text-zinc-600">
              {data.teacher
                ? `New children join the class of ${data.teacher.name ?? "(no name)"}.`
                : "No teacher is set, so new children count toward no school. Give the teacher's number with an upload to set one."}
            </p>
          )}
          <ChildrenTable deviceId={deviceId} rows={data.children} onChanged={reload} />
          <UploadSheet deviceId={deviceId} fieldDevice={fieldDevice} onDone={reload} />
        </>
      )}
    </section>
  );
}

function ChildrenTable({ deviceId, rows, onChanged }: { deviceId: string; rows: ChildRow[]; onChanged: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const act = async (run: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await run();
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (rows.length === 0) return <p className="text-sm text-zinc-500">No children yet.</p>;
  const th = "px-2 py-1 text-left font-medium text-zinc-500";
  const td = "px-2 py-1 align-top";
  return (
    <div className="space-y-1">
      {rows.length > WHATSAPP_LIST_ROWS && (
        <p className="text-xs text-amber-700">
          WhatsApp shows at most {WHATSAPP_LIST_ROWS} rows at a time, so with {rows.length} children the phone needs
          &ldquo;More names&rdquo; to reach some of them.
        </p>
      )}
      {error && <p className="text-sm text-red-600">Not saved — {error}</p>}
      <div className="overflow-x-auto rounded border border-zinc-200">
        <table className="w-full text-xs">
          <thead className="bg-zinc-50">
            <tr>
              <th className={th}>Child</th>
              <th className={th}>Age</th>
              <th className={th}>Level</th>
              <th className={th}>ASER</th>
              <th className={th} title="Voice notes sent on a shared school phone / on the home phone">
                Voice notes: school / home
              </th>
              <th className={th}>Home number</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {rows.map((c) => (
              <tr key={c.id}>
                <td className={td}>
                  <a href={`/user/${c.id}`} className="text-emerald-700 underline decoration-emerald-300">
                    {c.name}
                  </a>
                  {c.reading_now && (
                    <span className="ml-1.5 rounded bg-emerald-100 px-1 text-[11px] text-emerald-800">reading now</span>
                  )}
                </td>
                <td className={td}>{c.age ?? "—"}</td>
                <td className={td}>{c.level ?? "—"}</td>
                <td className={td}>{c.aser_level === null ? "—" : ASER_LABEL[c.aser_level]}</td>
                <td className={td}>
                  {c.school_messages} / {c.home_messages}
                </td>
                <td className={td}>
                  <HomeNumber
                    child={c}
                    busy={busy}
                    onLink={(home_phone, join) =>
                      act(() => call(`${deviceId}/${c.id}/link-home`, { method: "POST", body: { home_phone, join } }))
                    }
                  />
                </td>
                <td className={td}>
                  <button
                    type="button"
                    className={smallBtnCls}
                    disabled={busy}
                    title="Takes the child off this phone's list. Their results are kept."
                    aria-label={`Take ${c.name} off this phone`}
                    onClick={() => act(() => call(`${deviceId}/${c.id}`, { method: "DELETE" }))}
                  >
                    Take off list
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Joining a school record to a home account cannot be undone, so it takes a
// second click that names both.
function HomeNumber({ child, busy, onLink }: { child: ChildRow; busy: boolean; onLink: (phone: string, join: boolean) => void }) {
  const [phone, setPhone] = useState("");
  const [confirming, setConfirming] = useState(false);
  if (child.home_status === "linked") {
    return (
      <span>
        {child.home_phone} <span className="text-emerald-700">linked</span>
      </span>
    );
  }
  if (child.home_status === "confirm" && child.home_phone) {
    const account = child.home_account_name ?? "(no name)";
    return (
      <div className="space-y-1">
        <span>
          {child.home_phone} has an account: {account}
        </span>
        {confirming ? (
          <div className="rounded border border-amber-300 bg-amber-50 p-1.5 text-amber-900">
            <p>
              Is {child.name} at school the same child as {account} at home? Their results will be joined. This cannot be
              undone.
            </p>
            <div className="mt-1 flex gap-1.5">
              <button type="button" className={smallBtnCls} disabled={busy} onClick={() => onLink(child.home_phone!, true)}>
                Yes, join them
              </button>
              <button type="button" className={smallBtnCls} onClick={() => setConfirming(false)}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className={smallBtnCls} disabled={busy} onClick={() => setConfirming(true)}>
            Join…
          </button>
        )}
      </div>
    );
  }
  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (phone.trim()) onLink(phone.trim(), false);
      }}
    >
      {child.home_status === "waiting" && (
        <span title="Linked by itself when this number first messages PadhaiPal">{child.home_phone} waiting</span>
      )}
      <input
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        inputMode="tel"
        placeholder={child.home_status === "waiting" ? "Change" : "Add number"}
        aria-label={`Home number for ${child.name}`}
        className={`${inputCls} w-28 !text-xs`}
      />
      <button type="submit" className={smallBtnCls} disabled={busy || !phone.trim()}>
        Save
      </button>
    </form>
  );
}

function UploadSheet({ deviceId, fieldDevice, onDone }: { deviceId: string; fieldDevice: boolean; onDone: () => void }) {
  const uid = useId();
  const [children, setChildren] = useState<SheetChild[] | null>(null);
  const [replace, setReplace] = useState(false);
  const [teacher, setTeacher] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportResponse | null>(null);

  const pick = async (file: File | undefined) => {
    setChildren(null);
    setError(null);
    setReport(null);
    if (!file) return;
    try {
      // Loaded on demand: only this panel needs it.
      const { readSheet } = await import("read-excel-file/browser");
      const parsed = parseChildrenSheet(await readSheet(file));
      if ("error" in parsed) setError(parsed.error);
      else setChildren(parsed.children);
    } catch {
      setError("That file could not be read. Save it as an Excel workbook (.xlsx) and try again.");
    }
  };

  const upload = async () => {
    if (!children) return;
    setBusy(true);
    setError(null);
    try {
      const body = { children, replace, ...(teacher.trim() && { teacher_phone: teacher.trim() }) };
      setReport(await call<ImportResponse>(`${deviceId}/import`, { method: "POST", body }));
      setChildren(null);
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const count = (status: string) => report?.results.filter((r) => r.status === status).length ?? 0;
  const problems = report?.results.filter((r) => r.status === "error" || r.home === "confirm" || r.home === "refused") ?? [];

  return (
    <div className="space-y-2 rounded border border-zinc-200 bg-zinc-50 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={`${uid}-file`} className="font-medium text-zinc-700">
          Upload an Excel list
        </label>
        <input
          id={`${uid}-file`}
          type="file"
          accept=".xlsx"
          disabled={busy}
          onChange={(e) => {
            void pick(e.target.files?.[0]);
            // So that the same file can be picked again after a correction.
            e.target.value = "";
          }}
          className="text-xs"
        />
        <a href="/children-on-phone-template.xlsx" download className="text-xs text-emerald-700 underline">
          Download the template
        </a>
      </div>
      <p className="text-xs text-zinc-500">Columns: Name, Age, and (optional) Home WhatsApp number.</p>
      {children && (
        <div className="space-y-2">
          <p className="text-zinc-800">
            {children.length} {children.length === 1 ? "child" : "children"} in the file:{" "}
            {children
              .slice(0, 5)
              .map((c) => c.name || "(no name)")
              .join(", ")}
            {children.length > 5 ? "…" : ""}
          </p>
          {fieldDevice && (
            <label className="flex items-center gap-2 text-xs text-zinc-700">
              Teacher&apos;s WhatsApp number (optional)
              <input value={teacher} onChange={(e) => setTeacher(e.target.value)} inputMode="tel" className={`${inputCls} w-36`} />
            </label>
          )}
          <label className="flex items-center gap-1.5 text-xs text-zinc-700">
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
            Take children who are not in this file off the phone (their results are kept)
          </label>
          <button type="button" className={primaryBtnCls} disabled={busy} onClick={() => void upload()}>
            {busy ? "Uploading…" : "Add these children"}
          </button>
        </div>
      )}
      {error && <p className="text-red-600">{error}</p>}
      {report && (
        <div className="space-y-1" role="status">
          <p className="text-emerald-800">
            {count("added")} added, {count("already_listed")} already on the phone
            {report.removed > 0 ? `, ${report.removed} taken off` : ""}.
          </p>
          {problems.length > 0 && (
            <ul className="list-disc pl-5 text-xs text-amber-800">
              {problems.map((r, i) => (
                <li key={i}>
                  {r.name || "(no name)"}:{" "}
                  {r.error ??
                    (r.home === "confirm"
                      ? "the home number already has an account — press Join… in the table if it is the same child"
                      : "added, but the home number was not linked (it belongs to another child here, or to staff)")}
                </li>
              ))}
            </ul>
          )}
          {count("error") > 0 && replace && (
            <p className="text-xs text-amber-800">Nobody was taken off the phone, because some rows had problems.</p>
          )}
        </div>
      )}
    </div>
  );
}
