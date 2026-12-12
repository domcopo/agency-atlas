// Display preferences saved by the page itself (light/dark theme, BizToad mode). Plain
// cookies, no personal data; the server only reads them to draw the page.
//
// Over HTTPS (hosted) they use the same rules as the sign-in cookie (src/lib/supabase/server.ts):
// SameSite=None; Secure; Partitioned, so they also work when Atlas is open inside HighLevel's
// Custom Page (docs/GHL_EMBED_PLAN.md). Before saving, the old unpartitioned copy (same
// name, saved before this change) is removed so the browser doesn't keep two.
// On this computer's plain http://127.0.0.1 they stay SameSite=Lax, as before.
// Pure functions (tested in tests/ghl-embed.test.ts).

const YEAR_SECONDS = 31_536_000;

/** The cookie lines to write, in order. Names and values are simple words only. */
export function prefCookieLines(name: string, value: string, https: boolean): string[] {
  if (!/^[a-z_]+$/.test(name) || !/^[a-z_]+$/.test(value)) return [];
  if (!https) return [`${name}=${value}; path=/; max-age=${YEAR_SECONDS}; samesite=lax`];
  return [
    `${name}=; path=/; max-age=0; samesite=lax; secure`, // the old unpartitioned copy
    `${name}=${value}; path=/; max-age=${YEAR_SECONDS}; samesite=none; secure; partitioned`,
  ];
}

/** Save one preference in this browser (call from a click handler only). */
export function savePrefCookie(name: string, value: string): void {
  for (const line of prefCookieLines(name, value, window.location.protocol === "https:")) document.cookie = line;
}
