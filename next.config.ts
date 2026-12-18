import type { NextConfig } from "next";

// Old hosts → www.lifteracy.ai (2026-12): every page moves, path + query
// kept, so WhatsApp links already sent still land. dashboard.padhaipal.com
// (moved to dashboard.lifteracy.ai in 2026-10) now goes straight to www.
// /api stays on all hosts (a cross-origin redirect would break POSTs).
// Temporary (307) until DASHBOARD_REDIRECT_PERMANENT=1 at build time,
// because browsers cache permanent redirects.
const OLD_HOSTS = ["dashboard.padhaipal.com", "dashboard.lifteracy.ai"];
const NEW_HOST = "www.lifteracy.ai";
const PERMANENT = process.env.DASHBOARD_REDIRECT_PERMANENT === "1";

const nextConfig: NextConfig = {
  async redirects() {
    return OLD_HOSTS.map((host) => ({
      source: "/:path((?!api/).*)",
      has: [{ type: "host" as const, value: host }],
      destination: `https://${NEW_HOST}/:path`,
      permanent: PERMANENT,
    }));
  },
  // the donor page's policies at plain URLs (the PDFs live in public/legal)
  async rewrites() {
    return [
      { source: "/privacy", destination: "/legal/privacy-policy.pdf" },
      { source: "/terms", destination: "/legal/terms-of-use.pdf" },
      { source: "/child-protection", destination: "/legal/child-protection-policy.pdf" },
    ];
  },
};

export default nextConfig;
