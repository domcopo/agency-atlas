// Owner-only usage tracking (docs/USAGE_TRACKING_PLAN.md, 0050): who uses Atlas and which areas.
//
// What is recorded: one word for the AREA of Atlas a team member opened (from the fixed list
// below), who opened it and when. Never the page address, ids, client names or anything typed.
// The word is worked out from the address in the browser and checked again on the server
// and by the database (the same list is in the 0050 check rule; a test keeps them equal).
// Pure functions only (no database, no network), tested in tests/usage.test.ts.

export const USAGE_FEATURES = [
  "home",
  "clients",
  "work",
  "sales",
  "audits",
  "growth",
  "kit",
  "notifications",
  "account",
  "billing",
  "trash",
  "safety",
] as const;
export type UsageFeature = (typeof USAGE_FEATURES)[number];

export const USAGE_LABEL: Record<UsageFeature, string> = {
  home: "Home",
  clients: "Clients",
  work: "Work",
  sales: "Sales",
  audits: "Audits",
  growth: "Growth",
  kit: "Kit",
  notifications: "Notifications",
  account: "Account",
  billing: "Billing",
  trash: "Trash",
  safety: "Data Safety",
};

export const USAGE_RULES = {
  /** The owner's page looks back this many days. */
  windowDays: 30,
  /** The same person + area is recorded at most once in this many minutes (the database enforces it too). */
  repeatMinutes: 10,
  /** Areas shown per person. */
  topFeatures: 3,
} as const;

/** One of the fixed words, or null. */
export function asUsageFeature(value: unknown): UsageFeature | null {
  return typeof value === "string" && (USAGE_FEATURES as readonly string[]).includes(value) ? (value as UsageFeature) : null;
}

/** First part of an address that belongs to each area. Anything else (sign-in, audit decks…) records nothing. */
const AREA_BY_SEGMENT: Record<string, UsageFeature> = {
  "": "home",
  clients: "clients",
  work: "work",
  "work-orders": "work",
  sales: "sales",
  audits: "audits",
  growth: "growth",
  kit: "kit",
  notifications: "notifications",
  account: "account",
  billing: "billing",
  trash: "trash",
  safety: "safety",
};

/** The area for a page address (path only), or null. Only the first part of the path is looked at. */
export function usageFeature(pathname: string | null | undefined): UsageFeature | null {
  if (typeof pathname !== "string" || !pathname.startsWith("/")) return null;
  const first = pathname.split(/[/?#]/)[1] ?? "";
  return Object.prototype.hasOwnProperty.call(AREA_BY_SEGMENT, first) ? (AREA_BY_SEGMENT[first] ?? null) : null;
}

export interface UsageRow {
  userId: string;
  feature: UsageFeature;
  createdAt: string;
}

export interface UsagePerson {
  userId: string;
  name: string;
  role: string | null;
  lastSeen: string | null;
  daysActive: number;
  visits: number;
  top: { feature: UsageFeature; visits: number }[];
}

export interface UsageFeatureRow {
  feature: UsageFeature;
  visits: number;
  people: number;
}

export interface UsageSummary {
  people: UsagePerson[];
  features: UsageFeatureRow[];
  totalVisits: number;
}

/** Calendar day in New York (the agency's day), YYYY-MM-DD. */
function nyDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

/**
 * Per person (everyone on the team, even with no visits) and per area, from rows already
 * limited to the window. People with visits come first, most recent first.
 */
export function summarizeUsage(rows: UsageRow[], team: { userId: string; name: string; role: string | null }[]): UsageSummary {
  const byPerson = new Map<string, UsageRow[]>();
  const byFeature = new Map<UsageFeature, { visits: number; people: Set<string> }>();
  for (const r of rows) {
    if (!asUsageFeature(r.feature)) continue;
    byPerson.set(r.userId, [...(byPerson.get(r.userId) ?? []), r]);
    const f = byFeature.get(r.feature) ?? { visits: 0, people: new Set<string>() };
    f.visits += 1;
    f.people.add(r.userId);
    byFeature.set(r.feature, f);
  }
  const known = new Map(team.map((t) => [t.userId, t]));
  // Rows from someone no longer on the team still count, under a neutral name.
  const ids = [...new Set([...team.map((t) => t.userId), ...byPerson.keys()])];
  const people: UsagePerson[] = ids.map((userId) => {
    const mine = byPerson.get(userId) ?? [];
    const counts = new Map<UsageFeature, number>();
    for (const r of mine) counts.set(r.feature, (counts.get(r.feature) ?? 0) + 1);
    const top = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || USAGE_FEATURES.indexOf(a[0]) - USAGE_FEATURES.indexOf(b[0]))
      .slice(0, USAGE_RULES.topFeatures)
      .map(([feature, visits]) => ({ feature, visits }));
    const lastSeen = mine.reduce<string | null>((max, r) => (max === null || r.createdAt > max ? r.createdAt : max), null);
    const person = known.get(userId);
    return {
      userId,
      name: person?.name ?? "Former team member",
      role: person?.role ?? null,
      lastSeen,
      daysActive: new Set(mine.map((r) => nyDay(r.createdAt))).size,
      visits: mine.length,
      top,
    };
  });
  people.sort((a, b) => (b.lastSeen ?? "").localeCompare(a.lastSeen ?? "") || a.name.localeCompare(b.name));
  const features: UsageFeatureRow[] = [...byFeature.entries()]
    .map(([feature, f]) => ({ feature, visits: f.visits, people: f.people.size }))
    .sort((a, b) => b.visits - a.visits || USAGE_FEATURES.indexOf(a.feature) - USAGE_FEATURES.indexOf(b.feature));
  return { people, features, totalVisits: rows.filter((r) => asUsageFeature(r.feature)).length };
}
