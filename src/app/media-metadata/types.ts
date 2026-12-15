export type MediaType =
  "audio" | "text" | "video" | "image" | "sticker" | "flow";

export type MediaTypeCounts = Record<MediaType, number>;

// Fixed display order, matching pp-sketch's VALID_MEDIA_TYPES. "flow" is a
// WhatsApp Flow message (comprehension question) — payload JSON in .text, no
// S3 object, no WhatsApp preload.
export const ALL_MEDIA_TYPES: MediaType[] = [
  "audio",
  "text",
  "video",
  "image",
  "sticker",
  "flow",
];

// HARDCODED list of the non-lesson state_transition_ids (onboarding, notifications,
// re-engagement, quota). These are NOT covered by the /coverage grid, which only
// enumerates lesson STIDs (letter/word prefix × machine-suffix). This list is
// duplicated from pp-sketch code and will DRIFT if a new non-lesson STID is added
// there. The real fix is a `state_transitions` table in the database that both
// pp-sketch and this dashboard read from; until that exists, keep this in sync by
// hand.
export const NON_LESSON_STIDS: string[] = [
  "welcome-message",
  // Parent onboarding prompts (pp-sketch src/onboarding/onboarding.machine.ts,
  // ONBOARDING_STIDS — keep in sync). Every one must be seeded: an unseeded
  // prompt sends nothing for that turn.
  "onboarding-ask-guardian",
  "onboarding-ask-guardian-retry",
  "onboarding-ask-consent",
  "onboarding-consent-info",
  "onboarding-consent-refused",
  "onboarding-declined",
  "onboarding-ask-name",
  "onboarding-ask-age",
  "onboarding-ask-month",
  "onboarding-complete",
  "onboarding-unintelligible",
  // "What is LIFTeracy?" explainer clip: sent to parents over WhatsApp and
  // linked from the teacher dashboard, which resolves it by this stid
  // (pp-sketch EXPLAINER_VIDEO_STATE_TRANSITION_ID). Unseeded → the
  // dashboard omits the link.
  "lifteracy-explainer",
  "audio-only-request",
  // Field-device trigger replies (pp-sketch trigger-phrases.ts — keep in
  // sync). timer-set: sent once after a `timerN` text. mute-active: sent to
  // every message during the mute window. Unseeded → a text fallback is sent.
  "timer-set",
  "mute-active",
  "stale-lesson-restart",
  "hail-mary",
  // Daily active-minute milestones (see ACTIVE_MINUTE_THRESHOLDS in pp-sketch
  // inbound.processor.ts — keep in sync).
  ...[5, 10, 15, 20, 25, 30, 45, 60].map(
    (m) => `threshold-reached-${m}-active-minutes-today`,
  ),
  // All-time active-hour milestones (see ACTIVE_HOUR_THRESHOLDS in pp-sketch
  // inbound.processor.ts — keep in sync). The `_` row is the generic fallback
  // serving every threshold; specific rows override it.
  "_-active-hours-total",
  ...[1, 2, 5, 10, 20, 50, 100].map((h) => `${h}-active-hours-total`),
  "evening_notification_message",
  "morning_notification_message",
  // Sentence-lesson prompts (fixed `sentence` prefix — the /coverage grid only
  // enumerates per-letter/per-word prefixes; the per-word drill stid
  // `{word}-sentence-word-drillWord` DOES live in the grid). Keep in sync with
  // literacy-lesson.machine.ts in pp-sketch. A correct read of a level-9+
  // passage leads into the comprehension state, whose dynamic
  // `${passageId}-…`/`${answerId}-…` stids live in the comprehension table
  // below the grid, not here.
  "sentence-start-sentence-initial",
  "sentence-sentence-complete-maxErrors",
  // Comprehension flow tap outcome (pp-sketch
  // COMPREHENSION_ANSWER_{CORRECT,INCORRECT}_STATE_TRANSITION_ID — keep in
  // sync): sent right after the tapped option's
  // `${answerId}-comprehension-complete` explanation, whichever option it
  // was. Upload the right/wrong feedback (e.g. a sticker) here ONCE; several
  // rows of a type → one picked at random. Unseeded → nothing extra is sent.
  "comprehension-answer-correct",
  "comprehension-answer-incorrect",
  // Level-8 passages (<10 words, 2026-08) skip comprehension: a correct read
  // ends the lesson with the runtime stid
  // `${passageId}-sentence-complete-correct-{first,retry}`, which pp-sketch's
  // findMediaByStateTransitionId resolves to these fixed rows (specific) and
  // the `_-…` rows (generic fallback). Upload media here.
  "sentence-sentence-complete-correct-first",
  "sentence-sentence-complete-correct-retry",
  "_-sentence-complete-correct-first",
  "_-sentence-complete-correct-retry",
  // Sentence failed but no teachable drill word (conjunct/nukta) — retry.
  "sentence-sentence-wrong-retry",
  "sentence-word-sentence-correct-retrySentence",
  // First ASER test (run 1), first word wrong → letter image (pp-sketch
  // aser.ts ASER_*_STID — keep in sync). skipToLetters: the image of
  // र ल म क ज + "say any letter". letterImage-correct: praise, followed by
  // the letter test's own `${letter}-word-routeWrongLetter-drillLetters`.
  // letterImage-incorrect / letters-failed: the game link (text), followed
  // by the next lesson's `${word}-start-word-initial`.
  "word-aser-skipToLetters",
  "aser-letterImage-correct",
  "aser-letterImage-incorrect",
  "aser-letters-failed",
];

// Every reading-speed stid the audio-reply path can emit for a completed
// level-8+ sentence lesson — synced with inbound.processor.ts in pp-sketch.
// 203 entries, generic first: the `_` row is the generic fallback that
// serves every integer at send time (specific-beats-generic merge); 0 and
// 200plus are the corrupt-duration sentinels. Rendered in their own
// scrollable table (stid-family-table.tsx), NOT in NON_LESSON_STIDS.
export const READING_SPEED_STIDS: string[] = [
  "_-wpm-reading-speed",
  "0-wpm-reading-speed",
  ...Array.from({ length: 200 }, (_, i) => `${i + 1}-wpm-reading-speed`),
  "200plus-wpm-reading-speed",
];

// Every day-streak stid the audio-reply path can emit — synced with
// MAX_STREAK_DAYS in inbound.processor.ts in pp-sketch. 100 entries, generic
// first: the `_` row serves every streak length at send time
// (specific-beats-generic merge); streaks run 2–100 days, longer ones are
// silent. Rendered in its own scrollable table like READING_SPEED_STIDS.
export const DAY_STREAK_STIDS: string[] = [
  "_-day-streak",
  ...Array.from({ length: 99 }, (_, i) => `${i + 2}-day-streak`),
];

// One row of the paginated comprehension-stid table (dynamic
// `${passageId}-sentence-comprehension` flow rows and
// `${answerId}-comprehension-complete` explanation rows). level /
// passage_type / question_type are resolved server-side from the stid's
// passage family; null when the family is partially deleted.
export interface ComprehensionStidRow {
  state_transition_id: string;
  media_count: number;
  created_at: string;
  level: number | null;
  passage_type: string | null;
  question_type: string | null;
}

export interface ComprehensionStidsResponse {
  rows: ComprehensionStidRow[];
  total: number;
  limit: number;
  offset: number;
}

// Filter vocabularies — mirror pp-sketch's VALID_PASSAGE_TYPES /
// VALID_QUESTION_TYPES (llm-generate.dto.ts) and VALID_MEDIA_TYPES
// (media-meta-data.dto.ts).
export const PASSAGE_TYPES = ["narrative", "expository"] as const;
export const MEDIA_TYPES = [
  "audio",
  "text",
  "video",
  "image",
  "sticker",
  "flow",
] as const;
export const QUESTION_TYPE_CODES = [
  "R1.1",
  "R1.2",
  "R1.3",
  "R2.1",
  "R2.2",
  "R2.3",
  "R3.1",
  "R3.2",
] as const;

// GET /media-meta-data/passage-stats
export interface PassageStatsRow {
  level: number | null;
  passage_type: string | null;
  question_type: string | null;
  passages: number;
}

// Per passage level: total live passages and the most distinct live passages
// any one live student has been assigned at that level (runway signal).
export interface PassageLevelRow {
  level: number | null;
  passages: number;
  max_seen: number;
}

export interface PassageStatsResponse {
  rows: PassageStatsRow[];
  // Optional until the backend deploy that adds it lands.
  levels?: PassageLevelRow[];
}

// Per-gate filter states for /passages (quality / judge / solvability).
// Derived server-side from stored media_details; 'skipped' only ever
// matches solvability (non-R1.1–R1.3 questions carry a skipped marker).
export const GATE_FILTER_STATES = [
  "passed",
  "failed",
  "skipped",
  "not_run",
] as const;
export type GateFilterState = (typeof GATE_FILTER_STATES)[number];

// media_details.quality as recorded by the passage-quality gate (and the
// retro sweep) on the PASSAGE row. runs = raw model responses in issue
// order, '[call failed: …]' markers included.
export interface PassageQualityRecord {
  version: number;
  verdict: "pass" | "fail" | "unverified";
  true_votes?: number;
  runs: string[];
  valid_runs: number;
  total_calls: number;
  call_failures: number;
  unparseable: number;
}

// GET /media-meta-data/passages
export interface PassageSearchRow {
  id: string;
  level: number | null;
  passage_type: string | null;
  question_type: string | null;
  model: string | null;
  preview: string;
  created_at: string;
  quality: PassageQualityRecord | null;
}

export interface PassageSearchResponse {
  rows: PassageSearchRow[];
  total: number;
  limit: number;
  offset: number;
}

export interface CoverageRow {
  prefix: string;
  counts: MediaTypeCounts[];
}

export interface CoverageResponse {
  suffixes: string[];
  media_types: MediaType[];
  rows: CoverageRow[];
  letters: string[];
  words: string[];
}

// ElevenLabs voice: "Natasha - Warm, Inviting and Clear" (Hindi, conversational).
export const NATASHA_VOICE_ID = "S2uC1CO2xXot4UtzYX68";

// ── Static-upload guard rules ────────────────────────────────────────────────
// Mirror of the server-side limits in pp-sketch
// (src/media-meta-data/media-meta-data.dto.ts). Kept here only for fast, friendly
// client-side pre-validation — the server remains the source of truth. If the
// server limits change, update these to match.
export const TEXT_MAX_CHARS = 4096;
export const STICKER_DIMENSION = 512;

// Largest server-accepted body (video, 16 MB). There is no separate Railway/Next
// proxy body cap configured, so this per-type ceiling is the effective limit; we
// guard client-side so oversized bodies are never sent.
export const MAX_UPLOAD_BYTES = 16 * 1024 * 1024;

export type UploadKind = "image" | "sticker" | "video";

export const STATIC_MEDIA_RULES: Record<
  UploadKind,
  { accept: string; mimes: string[]; maxBytes: number; hint: string }
> = {
  image: {
    accept: "image/jpeg,image/png",
    mimes: ["image/jpeg", "image/png"],
    maxBytes: 5 * 1024 * 1024,
    hint: "JPEG or PNG, 8-bit sRGB (not CMYK/print), up to 5 MB. (WebP is a sticker — pick Sticker.)",
  },
  sticker: {
    accept: "image/webp",
    mimes: ["image/webp"],
    maxBytes: 500 * 1024,
    hint: "WebP, exactly 512×512. Static up to 100 KB, animated up to 500 KB.",
  },
  video: {
    accept: "video/mp4",
    mimes: ["video/mp4"],
    maxBytes: 16 * 1024 * 1024,
    hint: "MP4 with H.264 video + AAC audio (not HEVC/.mov), up to 16 MB.",
  },
};
