// Same-origin check for route handlers (route.ts) that change anything (docs/GHL_EMBED_PLAN.md).
//
// Why: hosted, Atlas's cookies are SameSite=None (so they work inside HighLevel's frame),
// which means the browser also sends them on requests started by OTHER websites. Server
// actions are protected by Next.js's own Origin check. Route handlers are not, so any
// route.ts that answers POST/PUT/PATCH/DELETE (or a GET that changes data) and trusts the
// sign-in cookie must call rejectCrossOrigin(request) first. tests/guardrails.test.ts
// enforces that. Routes that outside services call (webhooks, cron, the owner's dashboard,
// the invite email link) can't send Atlas's Origin; they keep their own secret check instead
// and are listed by name in the guardrail.
//
// Rule: the Origin header must be present and exactly this server's own origin
// (https://<host>, or http:// only for 127.0.0.1/localhost on this computer). Missing,
// "null" or any other origin is refused. If the browser also says Sec-Fetch-Site, it must be
// "same-origin". Pure function + a tiny wrapper; no network, no database.

export interface OriginFacts {
  origin: string | null;
  /** x-forwarded-host if set (Vercel), else host. */
  host: string | null;
  secFetchSite: string | null;
}

const LOCAL_HOST = /^(127\.0\.0\.1|localhost)(:\d{1,5})?$/;
const HOST = /^[a-z0-9.-]+(:\d{1,5})?$/;

/** Why a request is refused, or null when it comes from Atlas's own pages. */
export function crossOriginProblem(f: OriginFacts): string | null {
  const host = (f.host ?? "").split(",")[0]?.trim().toLowerCase() ?? "";
  if (!host || !HOST.test(host)) return "no host";
  if (!f.origin || f.origin === "null") return "no origin";
  let url: URL;
  try {
    url = new URL(f.origin);
  } catch {
    return "bad origin";
  }
  // An Origin header is only scheme://host[:port]; anything more is not a real browser origin.
  if (url.origin !== f.origin) return "bad origin";
  const scheme = url.protocol === "https:" ? "https:" : url.protocol === "http:" && LOCAL_HOST.test(host) ? "http:" : null;
  if (!scheme) return "not https";
  if (url.host !== host) return "other origin";
  if (f.secFetchSite !== null && f.secFetchSite !== "same-origin") return "other site";
  return null;
}

/**
 * For a GET that must be opened from outside (the invite email link): refuse anything that
 * isn't someone opening the page in a tab (an <img>, a fetch, a frame on another site).
 * Browsers say so in Sec-Fetch-Mode / Sec-Fetch-Dest; an old browser that sends neither is
 * let through (the link's one-time token is the real lock).
 */
export function notAPageVisit(request: Request): boolean {
  const mode = request.headers.get("sec-fetch-mode");
  const dest = request.headers.get("sec-fetch-dest");
  return (mode !== null && mode !== "navigate") || (dest !== null && dest !== "document");
}

/** The facts from a request's headers. */
export function originFacts(request: Request): OriginFacts {
  const h = request.headers;
  return { origin: h.get("origin"), host: h.get("x-forwarded-host") ?? h.get("host"), secFetchSite: h.get("sec-fetch-site") };
}

/** Call first in any route handler that changes data: returns a 403 to send back, or null to go on. */
export function rejectCrossOrigin(request: Request): Response | null {
  const problem = crossOriginProblem(originFacts(request));
  if (!problem) return null;
  console.warn(`Cross-origin request refused: ${problem}`); // never logs headers or cookies
  return new Response(JSON.stringify({ error: "forbidden" }), {
    status: 403,
    headers: { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8" },
  });
}
