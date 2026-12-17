import type { ExportResult } from "@opentelemetry/core";
import type { ReadableSpan, SpanExporter } from "@opentelemetry/sdk-trace-base";

// Referral links are /r/<phone number>, and tracing records request URLs.
// Phone numbers must not reach Grafana, so every span passes through here on
// its way out. Trace and span ids are untouched, so traces still link up.

// Attributes that hold a URL or part of one (url.full, url.path, http.target,
// http.url, http.route, next.route, referer headers, ...).
const URLISH_KEY = /url|target|path|route|referer|uri/i;
const REFERRAL = /\/r\/[^/?#\s]+/g;
const PHONE = /(?<![\w.-])\+?\d{10,15}(?![\w.-])/g;

export function redactUrlish(value: string): string {
  return value
    .replace(REFERRAL, (m) => (m === "/r/[externalId]" ? m : "/r/REDACTED"))
    .replace(PHONE, "REDACTED");
}

export function redactSpan(span: ReadableSpan): ReadableSpan {
  let attributes: ReadableSpan["attributes"] | null = null;
  for (const [key, value] of Object.entries(span.attributes)) {
    if (typeof value !== "string" || !URLISH_KEY.test(key)) continue;
    const clean = redactUrlish(value);
    if (clean === value) continue;
    attributes ??= { ...span.attributes };
    attributes[key] = clean;
  }
  const name = redactUrlish(span.name);
  if (!attributes && name === span.name) return span;
  // Everything else (ids, timing, events, methods) is read through the
  // prototype chain from the original span.
  return Object.create(span, {
    attributes: { value: attributes ?? span.attributes, enumerable: true },
    name: { value: name, enumerable: true },
  }) as ReadableSpan;
}

export class RedactingSpanExporter implements SpanExporter {
  constructor(private readonly inner: SpanExporter) {}

  export(
    spans: ReadableSpan[],
    resultCallback: (result: ExportResult) => void,
  ): void {
    this.inner.export(spans.map(redactSpan), resultCallback);
  }

  shutdown(): Promise<void> {
    return this.inner.shutdown();
  }

  forceFlush(): Promise<void> {
    return this.inner.forceFlush?.() ?? Promise.resolve();
  }
}
