// The owner summary route's key check and simple rate limit (server only).
// The key is compared by its SHA-256 fingerprint, in constant time; the key itself is
// never stored or logged.

import { createHash, timingSafeEqual } from "node:crypto";

/** The fingerprint from OWNER_SUMMARY_TOKEN_SHA256, or null when the feature is off. */
export function expectedFingerprint(): string | null {
  const v = process.env.OWNER_SUMMARY_TOKEN_SHA256?.trim().toLowerCase() ?? "";
  return /^[0-9a-f]{64}$/.test(v) ? v : null;
}

/** The key from "Authorization: Bearer <key>" (32–200 visible characters), or null. */
export function bearerKey(header: string | null): string | null {
  return /^Bearer ([\x21-\x7e]{32,200})$/.exec(header ?? "")?.[1] ?? null;
}

/** Constant-time comparison of the key's fingerprint with the expected one. */
export function keyMatches(key: string, expectedHex: string): boolean {
  const got = createHash("sha256").update(key, "utf8").digest();
  const want = Buffer.from(expectedHex, "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

// Per-server limits, kept apart so wrong keys can never lock out the owner: requests with a
// wrong or missing key have their own counter, and requests with the right key have theirs
// (the database has its own limit for those too).
const WINDOW_MS = 10 * 60_000;
export const MAX_PER_WINDOW = 60;
export type LimitBucket = "right_key" | "wrong_key";
const windows: Record<LimitBucket, { start: number; hits: number }> = {
  right_key: { start: 0, hits: 0 },
  wrong_key: { start: 0, hits: 0 },
};

export function overLimit(bucket: LimitBucket, now = Date.now()): boolean {
  const w = windows[bucket];
  if (now - w.start > WINDOW_MS) {
    w.start = now;
    w.hits = 0;
  }
  w.hits++;
  return w.hits > MAX_PER_WINDOW;
}

/** Tests only: start a fresh window. */
export function resetLimit() {
  for (const w of Object.values(windows)) {
    w.start = 0;
    w.hits = 0;
  }
}
