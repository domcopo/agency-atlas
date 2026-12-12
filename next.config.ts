import type { NextConfig } from "next";
import { configuredFrameAncestors } from "./src/lib/frame-ancestors";

const isDev = process.env.NODE_ENV !== "production";

// Content Security Policy: tells the browser what this site may load and talk to.
// The most important line is connect-src 'self' — the page can only send data
// back to this app, never to any other website.
// Known limitation: Next.js needs 'unsafe-inline' scripts unless we use per-request
// nonces. The browser never talks to Supabase, GoHighLevel or the AI directly
// (all of that happens on the server), so connect-src stays 'self'.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`, // dev only: live-reload connection
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  // Only Atlas itself and HighLevel's app (exact addresses) may show Atlas in a frame, so it
  // can open as a HighLevel Custom Page. See src/lib/frame-ancestors.ts.
  configuredFrameAncestors(),
  "manifest-src 'self'",
  "worker-src 'none'", // no service worker = nothing private cached offline
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // No X-Frame-Options: it can't list HighLevel, and DENY would block the Custom Page.
  // The CSP frame-ancestors line above does that job (every current browser obeys it).
  { key: "Referrer-Policy", value: "no-referrer" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  // Private tool: ask search engines never to list any page.
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  // Once hosted: browsers must always use HTTPS for this site (2 years).
  ...(process.env.VERCEL === "1" ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Smart add: photos are shrunk on the phone; one PDF up to 3.5 MB (Vercel caps requests at 4.5 MB).
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  reactStrictMode: true,
  // Audits moved from Sales → Audits to their own area (docs/AUDITS_HUB_ADS_LEADERBOARD_PLAN.md).
  // Old links keep working; the query string (e.g. ?lead=) is carried over.
  async redirects() {
    return [
      { source: "/sales/audits", destination: "/audits", permanent: false },
      { source: "/sales/audits/new", destination: "/audits/seo/new", permanent: false },
      { source: "/sales/audits/:id/edit", destination: "/audits/:id/edit", permanent: false },
      { source: "/sales/audits/:id", destination: "/audits/:id", permanent: false },
      // Work orders live in the Work hub (docs/WORK_HUB_PLAN.md); /work/orders redirects in its page.
      { source: "/work-orders", destination: "/work", permanent: false },
    ];
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
