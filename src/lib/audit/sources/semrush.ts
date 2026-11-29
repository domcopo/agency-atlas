// Semrush for "Run audit" (approved by the owner 2026-11-28, Phase B; moved to Semrush's
// Version 4 API the same day, because the account's key is a v4 key and Semrush keys only
// work with their own version).
//
// This is the ONLY file that talks to Semrush. It may do exactly one thing: read a website's
// whole-site summary (v4 Domain Analytics "domain-summaries/monthly": positions it ranks for,
// estimated organic visits and their value, US desktop database). The key is read-only on
// Semrush's side too; this module also refuses every other address, so nothing else in the
// account is ever touched. Each lookup costs Semrush API units (10 per website); RUN's cap is
// SEMRUSH_RULES.maxUnitsPerRun.
//
// The key (SEMRUSH_API_KEY) lives in the server's environment (Vercel, "Sensitive"), is only
// read here, travels only in the Authorization header, and is never logged, returned or sent
// to the browser. Answers are untrusted JSON, read field by field. Only a public website
// address is ever sent.

const BASE = "https://api.semrush.com";
const TIMEOUT_MS = 20_000;
const MAX_BYTES = 50_000;

export const SEMRUSH_RULES = {
  /** Units one website's summary costs (Semrush v4 price list, checked 2026-11-28). */
  unitsPerSite: 10,
  /** The most units one audit run may use. */
  maxUnitsPerRun: 200,
} as const;

/** The only Semrush address this app may ask for. */
const ALLOWED_PATHS = new Set(["/apis/v4/domain-analytics/v1/domain-summaries/monthly"]);
const SUMMARY_PATH = "/apis/v4/domain-analytics/v1/domain-summaries/monthly";

export class SemrushError extends Error {
  /** retryable: trying again later may work (their server was busy or slow). */
  constructor(message: string, readonly retryable = false) {
    super(message);
  }
}

const KEY_SHAPE = /^[A-Za-z0-9_-]{10,200}$/;

function key(): string | null {
  const k = process.env.SEMRUSH_API_KEY?.trim();
  if (!k || !KEY_SHAPE.test(k)) return null;
  return k;
}

/** true when the Semrush key is set on the server (never says what it is). */
export function isSemrushConfigured(): boolean {
  return key() !== null;
}

/**
 * Whether the key is usable, for the audit page's note (never says what it is): "missing" =
 * not set; "unreadable" = set but not shaped like a Semrush API key (e.g. pasted with a label
 * or quotes), so Atlas won't send it.
 */
export function semrushKeyStatus(): "ok" | "missing" | "unreadable" {
  if (!process.env.SEMRUSH_API_KEY?.trim()) return "missing";
  return isSemrushConfigured() ? "ok" : "unreadable";
}

const DOMAIN = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

async function call(path: string, params: Record<string, string>): Promise<{ status: number; text: string }> {
  if (!ALLOWED_PATHS.has(path)) throw new SemrushError("Blocked: that Semrush report isn't on the allowed list.");
  const k = key();
  if (!k) throw new SemrushError("Semrush isn't connected yet (the key isn't set on the server).");
  const url = new URL(path, BASE);
  if (url.origin !== BASE) throw new SemrushError("Blocked: unexpected address.");
  for (const [name, v] of Object.entries(params)) url.searchParams.set(name, v);
  let res: Response;
  try {
    res = await fetch(url, { method: "GET", headers: { Accept: "application/json", Authorization: `Apikey ${k}` }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new SemrushError("Couldn't reach Semrush (no answer in 20 seconds).", true);
  }
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new SemrushError("Semrush's answer was unexpectedly large; skipped.");
  return { status: res.status, text };
}

export interface SemrushSite {
  domain: string;
  /** Keyword positions the whole site holds in Google's top 100 (US desktop). */
  keywords: number | null;
  /** Semrush's estimate of monthly organic visits to the whole site (US desktop, all keywords). */
  visits: number | null;
  /** Those visits priced as Google Ads clicks (US dollars). */
  valueUsd: number | null;
}

const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 1e12 ? v : null);
const usd = (v: unknown): number | null => {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  const n = o && (o.currency === undefined || o.currency === "USD") ? o.value : v;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n < 1e12 ? Math.round(n) : null;
};
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Plain words for Semrush's short error text: letters, numbers and simple punctuation, cut short. */
function short(v: unknown): string {
  return typeof v === "string" ? v.replace(/[^A-Za-z0-9 ,.'()-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100) : "";
}

/**
 * A refused or failed answer as a plain message, or null when there is nothing to report
 * (success, or 404 = Semrush has no data for the site). Only the status and Semrush's short
 * message are kept; the key is never in an answer.
 */
export function semrushErrorOf(status: number, text: string): SemrushError | null {
  if (status >= 200 && status < 300) return null;
  if (status === 404) return null;
  let why = "";
  try {
    why = short(obj(obj(JSON.parse(text))?.error)?.message);
  } catch {
    /* not JSON: keep just the status */
  }
  const because = why ? ` (${why})` : "";
  if (status === 401) return new SemrushError(`Semrush refused the key${because}. Check SEMRUSH_API_KEY in Vercel: it must be the key from Semrush's profile → API Keys page.`);
  if (status === 402 || status === 403) return new SemrushError(`Semrush says this account can't use that report yet${because}. It may need Semrush's SEO API access or more API units.`);
  if (status === 429) return new SemrushError("Semrush says too many requests. Try again in a minute.", true);
  return new SemrushError(`Semrush returned an error (${status})${because}.`, status >= 500);
}

/** Reads Semrush's v4 domain summary answer ({ data: { metrics: { … } } }); odd values are null, never guessed. */
export function readDomainSummary(domain: string, status: number, text: string): SemrushSite {
  const empty = { domain, keywords: null, visits: null, valueUsd: null };
  const why = semrushErrorOf(status, text);
  if (why) throw why;
  if (status === 404) return empty;
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return empty;
  }
  const m = obj(obj(obj(body)?.data)?.metrics);
  if (!m) return empty;
  return { domain, keywords: count(m.organic_positions), visits: count(m.organic_traffic), valueUsd: usd(m.organic_traffic_cost) };
}

/** One website's whole-site summary (10 units). */
export async function domainRank(domain: string): Promise<SemrushSite> {
  const d = domain.trim().toLowerCase();
  if (!DOMAIN.test(d)) throw new SemrushError("Blocked: unexpected website.");
  const { status, text } = await call(SUMMARY_PATH, { url: d, scope: "ROOT_DOMAIN", country: "US", device_type: "DESKTOP" });
  return readDomainSummary(d, status, text);
}
