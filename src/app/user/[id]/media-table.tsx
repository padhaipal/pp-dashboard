"use client";

import { useState, useCallback, useEffect, useRef } from "react";

import {
  kindOf,
  onboardingSaved,
  onboardingStateLabel,
  onboardingUnderstood,
  ROW_TINT,
  type MediaRow,
  type Transcript,
} from "./interaction-rows";

// Direction of this lesson's difficulty cap relative to the previous
// (chronologically older) lesson. Rows render newest-first, so the previous
// lesson is the next row down. Null on either side (pre-migration rows) →
// nothing to compare.
export function levelDirection(
  current: number | null,
  previous: number | null,
): "up" | "down" | "same" | "none" {
  if (current === null || previous === null) return "none";
  if (current > previous) return "up";
  if (current < previous) return "down";
  return "same";
}

const LEVEL_DIRECTION_CLASS: Record<
  ReturnType<typeof levelDirection>,
  string
> = {
  up: "text-green-600",
  down: "text-red-600",
  same: "text-zinc-700",
  none: "text-zinc-700",
};

interface UserInfo {
  name: string | null;
  phone: string;
}

function formatIST(iso: string) {
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
}

export function formatLatency(audioCreatedAt: string, transcriptCreatedAt: string): string | null {
  const ms = new Date(transcriptCreatedAt).getTime() - new Date(audioCreatedAt).getTime();
  if (ms < 0 || !isFinite(ms)) return null;
  if (ms < 1000) return `${ms}ms`;
  const s = ms / 1000;
  
  if (s < 59.95) return `${s.toFixed(1)}s`;
  const totalsec = Math.round(s);
  const m = Math.floor(totalsec / 60);
  const rem = totalsec % 60;
  return `${m}m${rem}s`;
}

function DashboardTranscript({
  mediaId,
  existing,
  onUpdate,
}: {
  mediaId: string;
  existing: Transcript | null;
  onUpdate: (t: Transcript | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(existing?.text ?? "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!text.trim()) return;
    setSaving(true);
    try {
      const method = existing ? "PATCH" : "POST";
      const res = await fetch(
        `/api/proxy/media-meta-data/${mediaId}/dashboard-transcript`,
        {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: text.trim() }),
        }
      );
      if (!res.ok) return;
      onUpdate({ text: text.trim(), source: "dashboard" });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setSaving(true);
    try {
      const res = await fetch(
        `/api/proxy/media-meta-data/${mediaId}/dashboard-transcript`,
        { method: "DELETE" }
      );
      if (!res.ok) return;
      onUpdate(null);
      setText("");
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {/* "+ add" button in top-right of cell */}
      {!existing && !editing && (
        <button
          onClick={() => setEditing(true)}
          className="absolute top-2 right-3 text-xs text-zinc-400 hover:text-zinc-600 transition-colors"
        >
          + add
        </button>
      )}

      {/* Existing dashboard transcript display */}
      {existing && !editing && (
        <div className="text-sm flex items-start gap-1 group">
          <span className="text-xs font-medium text-zinc-400 mr-1">dashboard:</span>
          <span className="text-zinc-700">{existing.text}</span>
          <button
            onClick={() => {
              setText(existing.text ?? "");
              setEditing(true);
            }}
            className="text-xs text-zinc-300 hover:text-zinc-500 opacity-0 group-hover:opacity-100 transition-opacity ml-1"
          >
            edit
          </button>
        </div>
      )}

      {/* Editing form */}
      {editing && (
        <div className="flex items-center gap-1 mt-1">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save()}
            className="border border-zinc-300 rounded px-1.5 py-0.5 text-sm w-40 focus:outline-none focus:border-zinc-500"
            autoFocus
            disabled={saving}
          />
          <button
            onClick={save}
            disabled={saving || !text.trim()}
            className="text-xs text-emerald-600 hover:text-emerald-700 disabled:opacity-40"
          >
            save
          </button>
          {existing && (
            <button
              onClick={remove}
              disabled={saving}
              className="text-xs text-red-500 hover:text-red-600 disabled:opacity-40"
            >
              del
            </button>
          )}
          <button
            onClick={() => setEditing(false)}
            disabled={saving}
            className="text-xs text-zinc-400 hover:text-zinc-500"
          >
            cancel
          </button>
        </div>
      )}
    </>
  );
}

function AudioCell({ mediaId }: { mediaId: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [duration, setDuration] = useState<number | null>(null);

  return (
    <div className="flex items-center gap-2">
      <audio
        ref={audioRef}
        controls
        preload="metadata"
        className="h-8 w-64"
        src={`/api/proxy/media-meta-data/${mediaId}/audio`}
        onLoadedMetadata={() => {
          const d = audioRef.current?.duration;
          if (d && isFinite(d)) setDuration(d);
        }}
      />
      {duration !== null && (
        <span className="text-xs text-zinc-400 whitespace-nowrap">
          {duration.toFixed(1)}s
        </span>
      )}
    </div>
  );
}

export function MediaTable({
  userId,
  onUserLoaded,
}: {
  userId: string;
  onUserLoaded: (user: UserInfo) => void;
}) {
  const [rows, setRows] = useState<MediaRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [hasMore, setHasMore] = useState(true);

  const loadMore = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        // onboarding=1: include the parent-onboarding voice notes. The proxy
        // forwards the flag for staff sessions only.
        `/api/proxy/users/${userId}/media?offset=${rows.length}&onboarding=1`
      );
      if (!res.ok) return;
      const data = await res.json();
      const media: MediaRow[] = data.media;
      if (data.user) onUserLoaded(data.user);
      setRows((prev) => [...prev, ...media]);
      if (media.length < 100) setHasMore(false);
      setLoaded(true);
    } finally {
      setLoading(false);
    }
  }, [userId, rows.length, onUserLoaded]);

  useEffect(() => {
    loadMore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    // overflow-x-auto + min-w on the table: with 10 columns the browser
    // otherwise crushes/clips the trailing ones (Level was invisible on
    // laptop widths) — scroll sideways instead.
    // One row per interaction: a voice note, a comprehension flow tap (sky
    // tint, no audio) or a parent-onboarding voice note (amber tint — what
    // the reply was taken to mean and what it saved).
    <div className="w-full overflow-x-auto">
      <table className="w-full min-w-[1100px] text-sm text-left">
        <thead>
          <tr className="border-b border-zinc-200 text-zinc-500 text-xs uppercase tracking-wide">
            <th className="py-3 px-4 font-medium">Timestamp</th>
            <th className="py-3 px-4 font-medium">Starting State</th>
            <th className="py-3 px-4 font-medium">Student Audio</th>
            <th className="py-3 px-4 font-medium">Transcript</th>
            <th className="py-3 px-4 font-medium">Correct Answer</th>
            <th className="py-3 px-4 font-medium">Answer Status</th>
            <th className="py-3 px-4 font-medium">Score Change</th>
            <th className="py-3 px-4 font-medium">Final State</th>
            <th className="py-3 px-4 font-medium">Level</th>
            <th className="py-3 px-4 font-medium">WPM</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const kind = kindOf(row);
            const turn = kind === "onboarding" ? (row.onboarding ?? null) : null;
            const understood = turn ? onboardingUnderstood(turn) : null;
            const saved = turn ? onboardingSaved(turn) : [];
            return (
            <tr
              key={row.id}
              data-kind={kind}
              className={`border-b border-zinc-100 hover:bg-zinc-50 align-top ${ROW_TINT[kind]}`}
            >
              <td className="py-2.5 px-4 text-zinc-600 whitespace-nowrap">
                {formatIST(row.created_at)}
              </td>
              <td className="py-2.5 px-4">
                {turn ? (
                  <span className="text-zinc-700 text-xs">
                    {onboardingStateLabel(turn.question)}
                  </span>
                ) : row.starting_state ? (
                  <span className="text-zinc-700 text-xs">{row.starting_state}</span>
                ) : (
                  <span className="text-zinc-400 italic text-xs">--</span>
                )}
              </td>
              <td className="py-2.5 px-4">
                {kind === "tap" ? (
                  <span className="inline-block rounded bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-700">
                    Flow tap
                  </span>
                ) : (
                  <div className="flex flex-col gap-1">
                    {kind === "onboarding" && (
                      <span className="self-start rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
                        Onboarding
                      </span>
                    )}
                    {row.has_audio ? (
                      <AudioCell mediaId={row.id} />
                    ) : (
                      <span className="text-zinc-400 italic text-xs">
                        No audio
                      </span>
                    )}
                  </div>
                )}
              </td>
              {kind === "tap" ? (
                <td className="py-2.5 px-4">
                  <div className="flex flex-col gap-1 text-sm">
                    <div>
                      <span className="text-xs font-medium text-zinc-400 mr-1">
                        question:
                      </span>
                      <span className="text-zinc-700">
                        {row.tap?.question ?? (
                          <em className="text-zinc-400">unknown</em>
                        )}
                      </span>
                    </div>
                    <div>
                      <span className="text-xs font-medium text-zinc-400 mr-1">
                        chose:
                      </span>
                      <span className="text-zinc-700">
                        {row.tap?.chosen ?? (
                          <em className="text-zinc-400">unknown</em>
                        )}
                      </span>
                    </div>
                  </div>
                </td>
              ) : (
              <td className="py-2.5 px-4 relative">
                <div className="flex flex-col gap-1">
                  {row.transcripts
                    .filter((t) => t.source !== "dashboard")
                    .map((t, j) => {
                      const latency = t.created_at ? formatLatency(row.created_at, t.created_at) : null;
                      return (
                        <div key={j} className="text-sm flex items-baseline gap-1">
                          <span className="text-xs font-medium text-zinc-400 mr-1">
                            {t.source}:
                          </span>
                          <span className="text-zinc-700">
                            {t.text || <em className="text-zinc-400">empty</em>}
                          </span>
                          {latency && (
                            <span className="text-[10px] text-zinc-300 ml-1" title="Transcription latency">
                              {latency}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  {row.transcripts.filter((t) => t.source !== "dashboard").length === 0 && (
                    <span className="text-zinc-400 italic text-xs">
                      No transcripts
                    </span>
                  )}
                  <DashboardTranscript
                    mediaId={row.id}
                    existing={row.transcripts.find((t) => t.source === "dashboard") ?? null}
                    onUpdate={(t) => {
                      setRows((prev) =>
                        prev.map((r) => {
                          if (r.id !== row.id) return r;
                          const others = r.transcripts.filter((x) => x.source !== "dashboard");
                          return { ...r, transcripts: t ? [...others, t] : others };
                        })
                      );
                    }}
                  />
                </div>
              </td>
              )}
              {turn ? (
                // Onboarding turn: what the reply was taken to mean and what
                // it put in the database, across the three answer columns.
                <td className="py-2.5 px-4" colSpan={3}>
                  <div className="flex flex-col gap-0.5 text-sm">
                    <div>
                      <span className="text-xs font-medium text-zinc-400 mr-1">
                        understood:
                      </span>
                      {understood !== null ? (
                        <span className="text-zinc-700">{understood}</span>
                      ) : (
                        <span className="text-zinc-400 italic">
                          not interpreted
                        </span>
                      )}
                    </div>
                    <div>
                      <span className="text-xs font-medium text-zinc-400 mr-1">
                        saved:
                      </span>
                      {saved.length > 0 ? (
                        <span className="text-zinc-700">{saved.join(" · ")}</span>
                      ) : (
                        <span className="text-zinc-400 italic">nothing</span>
                      )}
                    </div>
                    {turn.completed && row.word && (
                      <div>
                        <span className="text-xs font-medium text-zinc-400 mr-1">
                          lesson 1 started:
                        </span>
                        <span className="text-zinc-700">{row.word}</span>
                      </div>
                    )}
                  </div>
                </td>
              ) : (
              <>
              <td className="py-2.5 px-4">
                {row.answer ? (
                  <span className="text-zinc-700">{row.answer}</span>
                ) : (
                  <span className="text-zinc-400 italic">--</span>
                )}
              </td>
              <td className="py-2.5 px-4">
                {row.answer_correct === true && (
                  <span className="text-emerald-600 font-medium">Correct</span>
                )}
                {row.answer_correct === false && (
                  <span className="text-red-500 font-medium">Incorrect</span>
                )}
                {row.answer_correct === null &&
                  (kind === "tap" ? (
                    // A tap the lesson was not waiting for: nothing recorded.
                    <span className="text-zinc-400 italic">Not counted</span>
                  ) : (
                    <span className="text-zinc-400 italic">--</span>
                  ))}
              </td>
              <td className="py-2.5 px-4">
                {row.score_changes && row.score_changes.length > 0 ? (
                  <div className="flex flex-col gap-0.5">
                    {row.score_changes.map((sc, j) => {
                      const delta =
                        sc.prev_score !== null ? sc.score - sc.prev_score : 0;
                      const colorClass =
                        delta > 0
                          ? "text-emerald-600"
                          : delta < 0
                          ? "text-red-500"
                          : "text-zinc-600";
                      return (
                        <div key={j} className="text-sm flex items-center gap-1">
                          <span className="text-zinc-700 font-medium">{sc.grapheme}</span>
                          <span className={`text-xs ${colorClass} opacity-60`}>
                            {sc.prev_score !== null ? sc.prev_score.toFixed(1) : "—"}
                          </span>
                          <span className={`text-[10px] ${colorClass}`}>→</span>
                          <span className={`text-xs font-medium ${colorClass}`}>
                            {sc.score.toFixed(1)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <span className="text-zinc-400 italic text-xs">--</span>
                )}
              </td>
              </>
              )}
              <td className="py-2.5 px-4">
                {turn ? (
                  <span className="text-zinc-700 text-xs">
                    {turn.next ? onboardingStateLabel(turn.next) : "--"}
                  </span>
                ) : row.final_state ? (
                  <span className="text-zinc-700 text-xs">{row.final_state}</span>
                ) : (
                  <span className="text-zinc-400 italic text-xs">--</span>
                )}
              </td>
              <td className="py-2.5 px-4">
                {row.level !== null ? (
                  <span
                    className={`text-xs font-medium ${
                      LEVEL_DIRECTION_CLASS[
                        levelDirection(row.level, rows[i + 1]?.level ?? null)
                      ]
                    }`}
                  >
                    {row.level}
                  </span>
                ) : (
                  <span className="text-zinc-400 italic text-xs">--</span>
                )}
              </td>
              <td className="py-2.5 px-4">
                {row.wpm !== null ? (
                  <span className="text-zinc-700 text-xs tabular-nums">
                    {row.wpm}
                  </span>
                ) : (
                  <span className="text-zinc-400 italic text-xs">--</span>
                )}
              </td>
            </tr>
            );
          })}
          {loading && (
            <tr>
              <td colSpan={10} className="py-6 text-center text-zinc-400">
                Loading...
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {hasMore && loaded && (
        <div className="flex justify-center py-4">
          <button
            onClick={loadMore}
            disabled={loading}
            className="px-4 py-2 text-sm bg-zinc-100 hover:bg-zinc-200 text-zinc-700 rounded-md transition-colors disabled:opacity-40"
          >
            {loading ? "Loading..." : "Load more"}
          </button>
        </div>
      )}
      {!hasMore && loaded && rows.length > 0 && (
        <p className="text-center py-4 text-xs text-zinc-400">
          All media loaded
        </p>
      )}
      {!loading && loaded && rows.length === 0 && (
        <p className="text-center py-8 text-zinc-400">
          No WhatsApp media found for this user
        </p>
      )}
    </div>
  );
}
