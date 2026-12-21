// TEMPORARY(field-worker): part of the temporary worker dashboard. Remove with
// src/app/field-worker and public/field-worker.
//
// /field-worker: the worker app (Tom's prototype, in public/field-worker).
// Served from here rather than as a static file so that only admins and devs
// get it, and so the page knows who is logged in. The page itself holds no
// data: lists come from /api/proxy/field-worker/contacts, records go to
// /field-worker/api/records.
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { canUseFieldWorker } from "./shared";

export const dynamic = "force-dynamic";

// JSON inside <script>: "<" escaped so no value can close the tag.
const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

export function fieldWorkerHtml(user: { id: string; external_id: string; role: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#12684a">
<meta name="robots" content="noindex">
<base href="/field-worker/">
<title>PadhaiPal field</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500..800&family=Hind:wght@400;500;600&family=IBM+Plex+Mono:wght@400;600&display=swap">
<link rel="stylesheet" href="css/app.css">
</head>
<body>
<div class="shell">
  <header class="top" id="top">
    <div class="brand"><i id="statusDot"></i>PadhaiPal field</div>
    <div class="row" id="topRight"></div>
  </header>
  <main class="main" id="main"><p class="empty">Loading…</p></main>
</div>
<nav class="tabs" aria-label="Sections"><div class="tabs-in" id="tabs"></div></nav>
<div id="layer"></div>
<script>window.FW_USER = ${scriptJson({ id: user.id, external_id: user.external_id, role: user.role })};</script>
<script type="module" src="js/app.js"></script>
</body>
</html>`;
}

export async function GET() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (!canUseFieldWorker(session.user.role) || !session.user.id) redirect("/dashboard");
  return new Response(fieldWorkerHtml(session.user), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}
