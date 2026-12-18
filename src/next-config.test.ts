// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

async function loadConfig() {
  vi.resetModules();
  return (await import("../next.config")).default;
}

describe("next.config redirects", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sends every page on each old host to the same path on www.lifteracy.ai, except /api", async () => {
    const rules = await (await loadConfig()).redirects!();
    expect(rules).toHaveLength(2);
    expect(rules.map((r) => r.has?.[0])).toEqual([
      { type: "host", value: "dashboard.padhaipal.com" },
      { type: "host", value: "dashboard.lifteracy.ai" },
    ]);
    for (const rule of rules) {
      expect(rule.destination).toBe("https://www.lifteracy.ai/:path");
      expect(rule.source).toBe("/:path((?!api/).*)");
      expect(rule.source).toContain("(?!api/)");
    }
  });

  it("is temporary (307) by default", async () => {
    vi.stubEnv("DASHBOARD_REDIRECT_PERMANENT", "");
    const rules = await (await loadConfig()).redirects!();
    for (const rule of rules) expect(rule.permanent).toBe(false);
  });

  it("is permanent (308) when DASHBOARD_REDIRECT_PERMANENT=1", async () => {
    vi.stubEnv("DASHBOARD_REDIRECT_PERMANENT", "1");
    const rules = await (await loadConfig()).redirects!();
    for (const rule of rules) expect(rule.permanent).toBe(true);
  });
});

describe("next.config rewrites", () => {
  it("still serves the three policy PDFs at plain URLs", async () => {
    expect(await (await loadConfig()).rewrites!()).toEqual([
      { source: "/privacy", destination: "/legal/privacy-policy.pdf" },
      { source: "/terms", destination: "/legal/terms-of-use.pdf" },
      { source: "/child-protection", destination: "/legal/child-protection-policy.pdf" },
    ]);
  });
});
