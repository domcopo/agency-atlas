// Which websites may show Atlas inside a frame (docs/GHL_EMBED_PLAN.md).
//
// Atlas opens as a HighLevel Marketplace app "Custom Page", which is an iframe on
// HighLevel's own site. The browser only allows that when our Content-Security-Policy's
// frame-ancestors line names the parent site. Every other website stays refused, so a
// stranger's page can't load Atlas invisibly and trick someone into clicking in it
// (clickjacking).
//
// - Exact hosts only. No wildcards (owner, 2026-12-12): a wildcard for every HighLevel
//   subdomain would let any HighLevel customer's own pages frame Atlas.
// - GHL_FRAME_ANCESTORS (optional, server only): extra exact addresses separated by spaces,
//   for a white-label HighLevel domain, e.g. "https://app.ouragency.com". A bad entry stops
//   the build with a clear message instead of being quietly ignored.
// - Read only by next.config.ts at build/start. No network calls, nothing else.

/** The fixed parents: Atlas itself and HighLevel's two app addresses. */
export const BASE_FRAME_ANCESTORS = ["'self'", "https://app.gohighlevel.com", "https://app.leadconnectorhq.com"] as const;

/** At most this many extra addresses. */
export const MAX_EXTRA_FRAME_ANCESTORS = 5;

// https:// + host name (letters, digits, dashes, dots; at least one dot) + optional port.
// No path, no "*", no quotes, no semicolons, no spaces, no user:password@.
const EXACT_HTTPS_ORIGIN = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+(?::\d{1,5})?$/;

/** Why one extra address is refused, or null when it's fine. */
export function frameAncestorProblem(entry: string): string | null {
  if (entry.includes("*")) return "wildcards (*) aren't allowed; list each exact address";
  if (/['";,]/.test(entry)) return "remove quote marks, semicolons and commas";
  if (!entry.startsWith("https://")) return "must start with https://";
  if (entry.endsWith("/")) return "remove the slash at the end";
  if (entry !== entry.toLowerCase()) return "use lowercase letters";
  if (!EXACT_HTTPS_ORIGIN.test(entry)) return "must be just https:// and a domain name, like https://app.example.com";
  return null;
}

/**
 * The extra addresses from GHL_FRAME_ANCESTORS, checked. Throws on any bad entry (the
 * message names the entry and the reason; these are public web addresses, not secrets).
 */
export function parseExtraFrameAncestors(raw: string | undefined | null): string[] {
  const entries = (raw ?? "").split(/\s+/).filter(Boolean);
  if (entries.length > MAX_EXTRA_FRAME_ANCESTORS) {
    throw new Error(`GHL_FRAME_ANCESTORS: at most ${MAX_EXTRA_FRAME_ANCESTORS} addresses (found ${entries.length}).`);
  }
  for (const entry of entries) {
    const problem = frameAncestorProblem(entry);
    if (problem) throw new Error(`GHL_FRAME_ANCESTORS: "${entry.slice(0, 80)}" refused: ${problem}.`);
  }
  return [...new Set(entries)].filter((e) => !(BASE_FRAME_ANCESTORS as readonly string[]).includes(e));
}

/** The full CSP line, e.g. "frame-ancestors 'self' https://app.gohighlevel.com https://app.leadconnectorhq.com". */
export function frameAncestorsDirective(raw: string | undefined | null): string {
  return ["frame-ancestors", ...BASE_FRAME_ANCESTORS, ...parseExtraFrameAncestors(raw)].join(" ");
}

/** The directive for this server, from the GHL_FRAME_ANCESTORS setting. */
export function configuredFrameAncestors(): string {
  return frameAncestorsDirective(process.env.GHL_FRAME_ANCESTORS);
}
