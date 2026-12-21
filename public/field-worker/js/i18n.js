/* TEMPORARY(field-worker): part of the temporary worker dashboard. Remove with public/field-worker. */
/* Hindi for the whole app. The screens are written in English; when Hindi is on, every piece of text that
   appears on screen (and placeholders, labels and toasts) is swapped for its Hindi version from js/hi.js as
   soon as it is drawn. Names, notes, transcripts and anything typed by people are left as they are: only
   text found in the dictionary changes. Switching language reloads the page. */
import { HI, HI_PATTERNS, HI_WORDS } from './hi.js';

export let LANG = 'en';
try { LANG = localStorage.getItem('lang') === 'hi' ? 'hi' : 'en'; } catch { }
export const isHi = () => LANG === 'hi';
export function setLang(l) {
  try { localStorage.setItem('lang', l === 'hi' ? 'hi' : 'en'); } catch { }
  location.reload();
}

/* Lookup without case or end punctuation differences ("Close", "Close." and "close" are one entry). */
const KEY = s => s.trim().replace(/\s+/g, ' ').toLowerCase();
const DICT = new Map(Object.entries(HI).map(([k, v]) => [KEY(k), v]));
const PREFIXES = Object.keys(HI).filter(k => k.length >= 5).sort((a, b) => b.length - a.length);
const missing = new Set();
if (typeof window !== 'undefined') window.__i18nMissing = missing;

function exact(core) {
  if (!core) return null;
  let v = DICT.get(KEY(core));
  if (v != null) return v;
  const m = core.match(/^([\s\S]*?)\s*([.:?!…,;·]+)$/);          // "Saved." → "सेव हो गया।"
  if (m && (v = DICT.get(KEY(m[1]))) != null) return v + (m[2] === '.' ? '' : (m[2] === '·' ? ' ·' : m[2]));
  const l = core.match(/^([.:,;·]+\s*)([\s\S]+)$/);                 // ". Names and …"
  if (l && (v = exact(l[2])) != null) return l[1] + v;
  const e = core.match(/^([\p{Emoji_Presentation}\p{Extended_Pictographic}✅▶+]+\s*)([\s\S]+)$/u);   // "📝 Log a call…"
  if (e && (v = exact(e[2])) != null) return e[1] + v;
  return null;
}

/** Translate one string; returns null when nothing in it is known. */
export function tr(text, depth = 0) {
  if (!text || depth > 4) return null;
  const lead = text.match(/^\s*/)[0], trail = text.match(/\s*$/)[0], core = text.trim();
  if (!/[A-Za-z]{2}/.test(core)) return null;
  let v = exact(core);
  if (v == null) for (const [re, rep] of HI_PATTERNS) {
    const m = core.match(re);
    if (m) { v = typeof rep === 'function' ? rep(m, s => tr(s, depth + 1) ?? s) : core.replace(re, rep); break; }
  }
  for (const sep of [' · ', '; ', '. ']) {                     // pieces: "Teacher · P.S. Gwalpur", "128 min; next: 98 min"
    if (v != null || !core.includes(sep)) continue;
    const parts = core.split(sep), out = parts.map(p => tr(p, depth + 1));
    if (out.some(x => x != null)) v = parts.map((p, i) => out[i] ?? p).join(sep === '. ' ? '। ' : sep);
  }
  if (v == null) {                                              // a known phrase, then a value: "Next step: call Friday"
    for (const p of PREFIXES) {
      if (/[:?]$/.test(p) && core.length > p.length + 1 && core.startsWith(p) && core[p.length] === ' ') {
        const rest = core.slice(p.length); v = HI[p] + ' ' + (tr(rest.trim(), depth + 1) ?? rest.trim()); break;
      }
    }
  }
  if (v == null && /^[\w\s,:.–-]+$/.test(core) && core.split(/[\s,]+/).every(w => !w || /^\d/.test(w) || HI_WORDS[w] || /^[–-]$/.test(w))) {
    v = core.replace(/[A-Za-z]+/g, w => HI_WORDS[w] ?? w);        // dates: "Fri, 21 Nov" → "शुक्र, 21 नव॰"
  }
  if (v == null) { if (depth === 0 && core.length < 200 && !/[\u0900-\u097F]/.test(core)) missing.add(core); return null; }
  return lead + v + trail;
}

const SKIP = 'script,style,textarea,.transcript,[data-raw],[contenteditable]';
const ATTRS = ['placeholder', 'aria-label', 'title'];
function translateNode(n) {
  if (n.nodeType === 3) {
    const p = n.parentElement; if (!p || p.closest(SKIP)) return;
    const v = tr(n.nodeValue); if (v != null && v !== n.nodeValue) n.nodeValue = v;
  } else if (n.nodeType === 1) {
    if (n.closest(SKIP)) return;
    for (const a of ATTRS) if (n.hasAttribute(a)) { const v = tr(n.getAttribute(a)); if (v != null) n.setAttribute(a, v); }
    if (n.tagName === 'OPTION' || (n.tagName === 'INPUT' && /^(button|submit)$/.test(n.type))) { const v = tr(n.tagName === 'OPTION' ? n.textContent : n.value); if (v != null) { if (n.tagName === 'OPTION') n.textContent = v; else n.value = v; } }
    const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let x = w.nextNode(); x; x = w.nextNode()) {
      if (x.nodeType === 1) { if (x.matches(SKIP)) continue; for (const a of ATTRS) if (x.hasAttribute(a)) { const v = tr(x.getAttribute(a)); if (v != null) x.setAttribute(a, v); } }
      else translateNode(x);
    }
  }
}

/** Start translating everything drawn on the page (call once at start-up). */
export function startI18n() {
  document.documentElement.lang = LANG;
  if (LANG !== 'hi') return;
  document.title = 'PadhaiPal फ़ील्ड';
  translateNode(document.body);
  new MutationObserver(list => {
    for (const m of list) {
      if (m.type === 'characterData') translateNode(m.target);
      else if (m.type === 'attributes') { const v = tr(m.target.getAttribute(m.attributeName) || ''); if (v != null) m.target.setAttribute(m.attributeName, v); }
      else m.addedNodes.forEach(translateNode);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
/** For text built in code that never reaches the page as-is (e.g. a WhatsApp share caption). */
export const t = s => (LANG === 'hi' ? tr(s) ?? s : s);
