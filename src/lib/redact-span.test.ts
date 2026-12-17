import { describe, expect, it, vi } from "vitest";
import type { ReadableSpan } from "@opentelemetry/sdk-trace-base";
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from "@opentelemetry/sdk-trace-base";
import { JsonTraceSerializer } from "@opentelemetry/otlp-transformer";
import { RedactingSpanExporter, redactSpan, redactUrlish } from "./redact-span";

function span(name: string, attributes: Record<string, unknown>): ReadableSpan {
  const ctx = {
    traceId: "t".repeat(32),
    spanId: "s".repeat(16),
    traceFlags: 1,
  };
  return {
    name,
    attributes,
    spanContext: () => ctx,
    events: [],
  } as unknown as ReadableSpan;
}

describe("redactUrlish", () => {
  it("hides the number in a referral link", () => {
    expect(redactUrlish("/r/919999990001")).toBe("/r/REDACTED");
    expect(redactUrlish("https://x.test/r/919999990001?a=1")).toBe(
      "https://x.test/r/REDACTED?a=1",
    );
  });

  it("keeps the route template", () => {
    expect(redactUrlish("/r/[externalId]")).toBe("/r/[externalId]");
  });

  it("hides phone-like numbers elsewhere in a URL", () => {
    expect(redactUrlish("/api/proxy/users/919999990001/scores")).toBe(
      "/api/proxy/users/REDACTED/scores",
    );
  });

  it("leaves short numbers and uuids alone", () => {
    const u = "/user/3f2b8c1e-0000-4000-8000-000000000000/media?offset=20";
    expect(redactUrlish(u)).toBe(u);
  });
});

describe("redactSpan", () => {
  it("redacts url attributes but keeps ids and other attributes", () => {
    const s = span("GET /r/[externalId]", {
      "http.target": "/r/919999990001",
      "url.path": "/r/919999990001",
      "http.route": "/r/[externalId]",
      "http.status_code": 302,
      "user.note": "919999990001",
    });
    const out = redactSpan(s);
    expect(out.attributes["http.target"]).toBe("/r/REDACTED");
    expect(out.attributes["url.path"]).toBe("/r/REDACTED");
    expect(out.attributes["http.route"]).toBe("/r/[externalId]");
    expect(out.attributes["http.status_code"]).toBe(302);
    expect(out.attributes["user.note"]).toBe("919999990001");
    expect(out.spanContext().spanId).toBe("s".repeat(16));
    expect(s.attributes["http.target"]).toBe("/r/919999990001");
  });

  it("returns the same span when nothing needs hiding", () => {
    const s = span("GET /login", { "http.target": "/login" });
    expect(redactSpan(s)).toBe(s);
  });
});

describe("RedactingSpanExporter", () => {
  it("passes redacted spans to the real exporter", () => {
    const inner = { export: vi.fn(), shutdown: vi.fn(async () => {}) };
    const exp = new RedactingSpanExporter(inner);
    const cb = vi.fn();
    exp.export([span("GET", { "http.target": "/r/919999990001" })], cb);
    const [sent, passedCb] = inner.export.mock.calls[0];
    expect(sent[0].attributes["http.target"]).toBe("/r/REDACTED");
    expect(passedCb).toBe(cb);
  });
});

describe("with the real tracing library", () => {
  it("a real span still serialises, with the number gone", () => {
    const mem = new InMemorySpanExporter();
    const p = new BasicTracerProvider({
      spanProcessors: [new SimpleSpanProcessor(new RedactingSpanExporter(mem))],
    });
    const s = p
      .getTracer("t")
      .startSpan("GET /r/919999990001", {
        attributes: {
          "http.target": "/r/919999990001",
          "http.route": "/r/[externalId]",
        },
      });
    s.addEvent("e");
    s.end();
    const [out] = mem.getFinishedSpans();
    const json = new TextDecoder().decode(
      JsonTraceSerializer.serializeRequest([out]),
    );
    expect(json).not.toContain("919999990001");
    expect(json).toContain("/r/REDACTED");
    expect(json).toContain("[externalId]");
    expect(out.duration[0] + out.duration[1]).toBeGreaterThanOrEqual(0);
    expect(out.spanContext().traceId).toBe(s.spanContext().traceId);
    expect(out.instrumentationScope.name).toBe("t");
  });
});
