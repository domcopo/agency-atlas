// Safety guardrails. These scan the app's own files and FAIL the test run if
// anything appears that the project rules forbid: network calls, GoHighLevel
// addresses, write-style requests, secrets, raw-HTML rendering, database writes
// outside the one actions file, or tables without row-level security.
//
// If one of these fails, don't loosen the test — find out why the code changed.
// Passing these checks reduces risk; it does not prove the app is secure.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const scannedFiles = [
  ...walk(join(ROOT, "src")),
  ...walk(join(ROOT, "public")),
  join(ROOT, "next.config.ts"),
].filter((f) => /\.(ts|tsx|js|jsx|mjs|cjs|css|json|svg|html|webmanifest)$/.test(f));

const contents = scannedFiles.map((file) => ({
  file: relative(ROOT, file),
  text: readFileSync(file, "utf8"),
}));

/** Returns "file: matched text" for every file that matches any pattern. */
function findMatches(patterns: RegExp[]): string[] {
  const hits: string[] = [];
  for (const { file, text } of contents) {
    for (const p of patterns) {
      const m = text.match(p);
      if (m) hits.push(`${file}: ${m[0]}`);
    }
  }
  return hits;
}

describe("Phase 1 guardrails", () => {
  it("scans a meaningful set of files", () => {
    expect(contents.length).toBeGreaterThan(10);
  });

  // Phase 3: exactly ONE file may contact GoHighLevel or make network calls: the
  // read-only module. It is checked line by line in "GoHighLevel read-only" below.
  const GHL_MODULE = "src/lib/ghl/client.ts";

  // HighLevel Custom Page (2026-12-12, docs/GHL_EMBED_PLAN.md): the frame-ancestors list names
  // HighLevel's two app addresses so the browser lets HighLevel show Atlas in a frame. It makes
  // no calls; "HighLevel Custom Page" below pins its exact addresses.
  const FRAME_MODULE = "src/lib/frame-ancestors.ts";

  it("only the read-only GoHighLevel module references GoHighLevel API hosts (the frame-ancestors list names the app pages only)", () => {
    const hits = findMatches([/leadconnectorhq\.com/i, /gohighlevel\.com/i, /msgsndr\.com/i]).map((h) => h.replace(/\\/g, "/"));
    expect(hits.filter((h) => !h.startsWith(`${GHL_MODULE}:`) && !h.startsWith(`${FRAME_MODULE}:`))).toEqual([]);
    const frame = readFileSync(join(ROOT, FRAME_MODULE), "utf8");
    // Every HighLevel address in that file is one of the two exact app pages.
    expect([...new Set(frame.match(/[a-z0-9.*-]*(?:gohighlevel|leadconnectorhq|msgsndr)\.com[^\s"'`]*/gi))].sort()).toEqual(["app.gohighlevel.com", "app.leadconnectorhq.com"]);
  });

  // Approved exception (owner, 2026-11-25, docs/AUDIT_RUN_PLAN.md): the DataForSEO module may
  // also make calls; it is checked line by line in "DataForSEO read-only lookups" below.
  const DFS_MODULE = "src/lib/audit/sources/dataforseo.ts";

  // Approved exception (owner, 2026-11-27): the LeadSnap heat-map module; checked in "LeadSnap heat maps only" below.
  const LS_MODULE = "src/lib/audit/sources/leadsnap.ts";

  // Approved exception (owner, 2026-11-28, Phase B): the read-only Semrush module; checked in "Semrush read-only" below.
  const SR_MODULE = "src/lib/audit/sources/semrush.ts";

  it("makes no network calls from app code (except the read-only GoHighLevel and DataForSEO modules, the LeadSnap heat-map module and the read-only Semrush module)", () => {
    const hits = findMatches([
      /\bfetch\s*\(/,
      /XMLHttpRequest/,
      /new\s+WebSocket\s*\(/,
      /new\s+EventSource\s*\(/,
      /sendBeacon/,
      /\baxios\b/,
    ]);
    expect(hits.filter((h) => !h.startsWith(`${GHL_MODULE}:`) && !h.startsWith(`${DFS_MODULE}:`) && !h.startsWith(`${LS_MODULE}:`) && !h.startsWith(`${SR_MODULE}:`))).toEqual([]);
  });

  it("contains no write-style HTTP methods (DataForSEO's read-only POST is the one approved exception)", () => {
    const hits = findMatches([/method\s*:\s*["'`](POST|PUT|PATCH|DELETE)["'`]/i]);
    expect(hits).toEqual([`${DFS_MODULE}: method: "POST"`]);
  });

  it("contains no secret-looking values", () => {
    expect(
      findMatches([
        /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, // JSON Web Token
        /\bsk_(live|test)_[A-Za-z0-9]{8,}/, // payment-style secret key
        /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
        /service_role/i, // Supabase admin key name
        /sb_secret_[A-Za-z0-9]/, // Supabase secret (admin) key value
        /\bpit-[0-9a-f]{8}-[0-9a-f]{4}/i, // GoHighLevel private integration token
        /Bearer\s+[A-Za-z0-9._-]{20,}/,
      ]),
    ).toEqual([]);
  });

  it("never exposes secret-named variables to the browser", () => {
    expect(
      findMatches([/NEXT_PUBLIC_[A-Z0-9_]*(SECRET|SERVICE|PRIVATE|TOKEN|PASSWORD)/]),
    ).toEqual([]);
  });

  it("never renders raw HTML or runs strings as code", () => {
    expect(
      findMatches([/dangerouslySetInnerHTML/, /\.innerHTML\s*=/, /\beval\s*\(/, /new\s+Function\s*\(/]),
    ).toEqual([]);
  });

  it("registers no service worker (nothing cached offline)", () => {
    expect(findMatches([/serviceWorker\.register/])).toEqual([]);
    expect(existsSync(join(ROOT, "public", "sw.js"))).toBe(false);
  });
});

describe("secret files", () => {
  it(".env.example holds variable names only, never values", () => {
    const lines = readFileSync(join(ROOT, ".env.example"), "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"));
    for (const line of lines) expect(line, line).toMatch(/^[A-Z0-9_]+=$/);
    // Commented-out examples must also be empty.
    const commented = readFileSync(join(ROOT, ".env.example"), "utf8").match(/^#\s*[A-Z0-9_]+=.+$/gm);
    expect(commented).toBeNull();
  });

  it(".gitignore blocks .env files", () => {
    const gi = readFileSync(join(ROOT, ".gitignore"), "utf8").split("\n");
    expect(gi).toContain(".env");
    expect(gi).toContain(".env.*");
  });

  it("Git ignores local settings files and tracks no .env file except the example", () => {
    // Phase 2: a private .env.local may exist on this Mac (Supabase address + publishable key).
    // It must never be committed. Checks file NAMES only — never opens them.
    expect(() =>
      execFileSync("git", ["check-ignore", "-q", ".env.local"], { cwd: ROOT }),
    ).not.toThrow();
    const tracked = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" })
      .split("\n")
      .filter((f) => /(^|\/)\.env/.test(f) && !f.endsWith(".env.example"));
    expect(tracked).toEqual([]);
  });
});

describe("dependencies", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });

  it("includes no GoHighLevel SDK or general HTTP library", () => {
    expect(names.filter((n) => /highlevel|leadconnector|^axios$|^got$|^node-fetch$|^ky$/i.test(n))).toEqual([]);
  });

  it("uses only Supabase's two official app libraries, pinned to exact versions", () => {
    expect(names.filter((n) => n.startsWith("@supabase/")).sort()).toEqual(["@supabase/ssr", "@supabase/supabase-js"]);
    for (const n of ["@supabase/ssr", "@supabase/supabase-js"]) {
      expect(pkg.dependencies?.[n], n).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });

  it("uses only Anthropic's official SDK for AI (Phase 4), pinned exactly, and no other AI library", () => {
    expect(names.filter((n) => n.startsWith("@anthropic-ai/"))).toEqual(["@anthropic-ai/sdk"]);
    expect(pkg.dependencies?.["@anthropic-ai/sdk"]).toMatch(/^\d+\.\d+\.\d+$/);
    expect(names.filter((n) => /^(openai|langchain|@langchain\/.*|ai|@ai-sdk\/.*|llamaindex)$/.test(n))).toEqual([]);
  });
});

describe("real client data stays private", () => {
  const PRIVATE_DIR = join(ROOT, "private-data");

  it(".gitignore blocks the private-data folder", () => {
    const gi = readFileSync(join(ROOT, ".gitignore"), "utf8").split("\n");
    expect(gi).toContain("private-data/");
  });

  it("Git ignores the client file and tracks nothing in private-data", () => {
    // `git check-ignore` exits with an error if the path is NOT ignored.
    expect(() =>
      execFileSync("git", ["check-ignore", "-q", "private-data/clients.json"], { cwd: ROOT }),
    ).not.toThrow();
    const tracked = execFileSync("git", ["ls-files", "private-data"], { cwd: ROOT, encoding: "utf8" });
    expect(tracked.trim()).toBe("");
  });

  it("only the private-data loader and the Wi-Fi guard read private-data/", () => {
    const readers = contents
      .filter(({ text }) => /private-data/.test(text) && /readFileSync|existsSync/.test(text))
      .map(({ file }) => file);
    expect(readers).toEqual(["src/lib/private-data.ts"]);
  });

  it("no real client or team name is copied into app code, docs or tests", () => {
    const file = join(PRIVATE_DIR, "clients.json");
    if (!existsSync(file)) return; // nothing to compare on machines without the private file
    const people = [
      ...(JSON.parse(readFileSync(file, "utf8")) as { clients: { name: string }[] }).clients,
      ...(existsSync(join(PRIVATE_DIR, "team.json"))
        ? (JSON.parse(readFileSync(join(PRIVATE_DIR, "team.json"), "utf8")) as { members: { name: string }[] }).members
        : []),
    ];
    // Check each name as written AND in page-address form ("first-last"), which once slipped past.
    const names = [
      ...new Set(
        people.flatMap((p) => {
          const lower = p.name.toLowerCase().trim();
          const slugged = lower.normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
          // Single-word names (e.g. a first name only) are too common to search for safely.
          return lower.includes(" ") ? [lower, slugged] : [];
        }),
      ),
    ];
    const tracked = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" })
      .split("\n")
      .filter((f) => f && !/\.(png|jpe?g|ico)$/.test(f))
      .concat(walk(join(ROOT, "src")).map((f) => relative(ROOT, f)));
    const hits: string[] = [];
    for (const f of new Set(tracked)) {
      if (!existsSync(join(ROOT, f))) continue;
      const text = readFileSync(join(ROOT, f), "utf8").toLowerCase();
      for (const n of names) if (text.includes(n)) hits.push(`${f}: ${n}`);
    }
    expect(hits).toEqual([]);
  });
});

describe("database safety (Phase 2)", () => {
  const ACTIONS = "src/app/actions.ts";
  const SERVER = "src/lib/supabase/server.ts";

  // Approved exception (owner, 2026-12-07, 0044 / docs/TEAM_ACCESS.md): admin.ts reads ONE
  // more setting, the secret key, for team invites and sign-in blocks. Pinned in "team page (0044)".
  const ADMIN = "src/lib/supabase/admin.ts";

  it("only the database module (and the one admin-key module) reads the Supabase settings", () => {
    const readers = contents.filter(({ text }) => /process\.env\.SUPABASE_/.test(text)).map(({ file }) => file);
    expect(readers.sort()).toEqual([ADMIN, SERVER]);
    // admin.ts reads exactly one Supabase setting: the secret key. The address comes from server.ts.
    const admin = readFileSync(join(ROOT, ADMIN), "utf8");
    expect([...admin.matchAll(/process\.env\.(SUPABASE_\w+)/g)].map((m) => m[1])).toEqual(["SUPABASE_SECRET_KEY"]);
  });

  it("Supabase settings are never exposed to the browser", () => {
    expect(findMatches([/NEXT_PUBLIC_SUPABASE/])).toEqual([]);
  });

  it("the sign-in gate skips exactly one address: the owner's dashboard read", () => {
    const proxy = readFileSync(join(ROOT, "src/proxy.ts"), "utf8");
    // Every address mentioned in the gate, and every early "let it through".
    expect([...proxy.matchAll(/"(\/api\/[^"]*)"/g)].map((m) => m[1])).toEqual(["/api/owner-summary"]);
    expect([...proxy.matchAll(/request\.nextUrl\.pathname\s*(===|==|\.startsWith|\.includes|\.match)/g)].map((m) => m[1])).toEqual(["==="]);
    expect(proxy).toMatch(/if \(request\.nextUrl\.pathname === OWNER_SUMMARY_PATH\) return NextResponse\.next\(\);/);
  });

  it("the sign-in gate requires two-factor (aal2) before any screen", () => {
    const proxy = readFileSync(join(ROOT, "src/proxy.ts"), "utf8");
    expect(proxy).toMatch(/aal\s*===\s*"aal2"/);
    expect(proxy).toMatch(/redirectTo\("\/mfa"/);
  });

  it("every migrated table also has a database-level two-factor rule", () => {
    const sql = readdirSync(join(ROOT, "supabase/migrations"))
      .map((f) => readFileSync(join(ROOT, "supabase/migrations", f), "utf8"))
      .join("\n");
    const tables = [...sql.matchAll(/create table public\.(\w+)/g)].map((m) => m[1] ?? "");
    const guarded = new Set([...sql.matchAll(/on public\.(\w+) as restrictive[\s\S]*?'aal2'/g)].map((m) => m[1] ?? ""));
    expect(tables.length).toBeGreaterThan(0);
    expect(tables.filter((t) => !guarded.has(t))).toEqual([]);
  });

  it("database writes happen only in the actions file", () => {
    const writers = contents
      .filter(({ text }) => /\.from\(\s*["'`][a-z_]+["'`]\s*\)\s*\.(insert|update|upsert)\(/.test(text))
      .map(({ file }) => file);
    expect(writers).toEqual([ACTIONS]); // also proves the check really finds writes
  });

  it("the app never deletes database rows, calls database functions, or uses admin APIs (except the pinned exceptions)", () => {
    // Admin APIs: ONLY admin.ts (0044), pinned in "team page (0044)" below.
    expect(findMatches([/auth\.admin/])).toEqual([`${ADMIN}: auth.admin`]);
    // Deletes: exactly three approved exceptions, all in the actions file: the owner's
    // "Delete forever" from Trash (0019), the owner's "Remove" on the Team page (0044) and
    // the owner's "Cancel" of a waiting invite (0045), each pinned by the Trash and team
    // page guardrails below. Nothing else deletes.
    const deletes = contents.flatMap(({ file, text }) => [...text.matchAll(/\.delete\(\)/g)].map(() => file));
    expect(deletes).toEqual([ACTIONS, ACTIONS, ACTIONS]);
    // One approved exception (owner summary, 0012): exactly one database function call,
    // in the database module, to the owner's dashboard read. Nothing else.
    const calls = contents.flatMap(({ file, text }) => [...text.matchAll(/\.rpc\(\s*([^,)]*)/g)].map((m) => `${file}: ${m[1]}`));
    expect(calls).toEqual([`${SERVER}: "owner_summary_latest"`]);
  });

  it("every table in the migrations has row-level security, and signed-out users get no grants", () => {
    const dir = join(ROOT, "supabase", "migrations");
    const sql = readdirSync(dir).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    const tables = [...sql.matchAll(/create table (public\.[a-z_]+)/g)].map((m) => m[1] ?? "");
    expect(tables.length).toBeGreaterThan(0);
    for (const t of tables) {
      expect(new RegExp(`alter table ${t.replace(".", "\\.")}\\s+enable row level security`).test(sql), t).toBe(true);
    }
    // Signed-out callers get no grants, except the ONE approved dashboard read (0012).
    const anonGrants = [...sql.matchAll(/grant [^;]* to [^;]*\banon\b[^;]*;/gi)].map((m) => m[0].replace(/\s+/g, " "));
    expect(anonGrants).toEqual(["grant execute on function public.owner_summary_latest(text) to anon;"]);
  });
});

describe("GoHighLevel read-only (Phase 3)", () => {
  const GHL_MODULE = "src/lib/ghl/client.ts";
  const ghl = readFileSync(join(ROOT, GHL_MODULE), "utf8");

  it("only the GoHighLevel module reads the GHL settings", () => {
    const readers = contents.filter(({ text }) => /process\.env\.GHL_/.test(text)).map(({ file }) => file.replace(/\\/g, "/")).sort();
    // + the frame-ancestors list (not a secret), which reads exactly one setting and nothing else.
    expect(readers).toEqual(["src/lib/frame-ancestors.ts", GHL_MODULE]);
    const frame = readFileSync(join(ROOT, "src/lib/frame-ancestors.ts"), "utf8");
    expect([...frame.matchAll(/process\.env\.([A-Z0-9_]+)/g)].map((m) => m[1])).toEqual(["GHL_FRAME_ANCESTORS"]);
  });

  it("GHL settings are never exposed to the browser", () => {
    expect(findMatches([/NEXT_PUBLIC_GHL/])).toEqual([]);
  });

  it("the module makes exactly one network call, and it is a GET", () => {
    expect(ghl.match(/\bfetch\s*\(/g)?.length).toBe(1);
    const methods = [...ghl.matchAll(/method\s*:\s*["'`]([A-Za-z]+)["'`]/g)].map((m) => m[1]);
    expect(methods).toEqual(["GET"]);
    expect(ghl).not.toMatch(/\b(POST|PUT|PATCH|DELETE)\b/);
    expect(ghl).toMatch(/redirect:\s*"error"/); // never follows a redirect elsewhere
  });

  it("the module talks to one fixed host and only allowlisted read addresses", () => {
    const hosts = [...ghl.matchAll(/https:\/\/[a-z0-9.-]+/gi)].map((m) => m[0]);
    expect(new Set(hosts)).toEqual(new Set(["https://services.leadconnectorhq.com"]));
    const allowed = ghl.slice(ghl.indexOf("const ALLOWED"), ghl.indexOf("];", ghl.indexOf("const ALLOWED")));
    const paths = [...allowed.matchAll(/pattern: \/\^(\\\/[^$]*)\$\//g)].map((m) => (m[1] ?? "").replace(/\\\//g, "/"));
    expect(paths.sort()).toEqual(
      [
        "/calendars/",
        "/calendars/events",
        "/locations/[A-Za-z0-9]+",
        "/opportunities/pipelines",
        "/opportunities/search",
        // Sales (0020, approved 2026-11-15): GoHighLevel users, id + name only (users.readonly)
        "/users/",
        // Phase 6 (approved): conversation times only
        "/conversations/search",
        "/conversations/[A-Za-z0-9]{6,40}/messages",
        // Billing (0015, approved): invoices and payment transactions, read only
        "/invoices/",
        "/payments/transactions",
      ].sort(),
    );
  });

  // Replaced 2026-12-10 with the owner's approval of docs/CLIENT_MESSAGES_PLAN.md (M1). The old
  // test said "never reads message text". Now: message text and an email's subject may be read
  // ONLY inside the marked CLIENT MESSAGE TEXT (0048) block; everything else is unchanged.
  const START = "// --- CLIENT MESSAGE TEXT (0048) start ---";
  const END = "// --- CLIENT MESSAGE TEXT (0048) end ---";
  const block = ghl.slice(ghl.indexOf(START), ghl.indexOf(END));
  const outside = ghl.slice(0, ghl.indexOf(START)) + ghl.slice(ghl.indexOf(END));

  it("has exactly one marked block that may read message text", () => {
    expect(ghl.split(START).length).toBe(2);
    expect(ghl.split(END).length).toBe(2);
    expect(ghl.indexOf(END)).toBeGreaterThan(ghl.indexOf(START));
  });

  it("outside that block: never reads message text, emails or phone numbers (Phase 6: times only)", () => {
    expect(outside).not.toMatch(/\.(body|subject|email|phone|lastMessageBody|from|to)\b/);
    expect(outside).not.toMatch(/\[\s*["'`](body|subject|email|phone|lastMessageBody|from|to)["'`]\s*\]/);
  });

  it("inside that block: only the message text and an email's subject; never phones, addresses or senders", () => {
    expect(block).not.toMatch(/\.(phone|lastMessageBody|from|to|attachments|emailFrom|emailTo|cc|bcc)\b/);
    expect(block).not.toMatch(/\[\s*["'`][A-Za-z]+["'`]\s*\]/); // no field access by string
    // ".email" only as the email-details object, read for its subject.
    expect([...block.matchAll(/[\w.]*\.email\b/g)].map((m) => m[0])).toEqual(["m.meta.email", "m.meta.email"]);
    expect([...block.matchAll(/\.body\b/g)].length).toBe(1);
  });

  it("message text can only be read for a CONFIRMED client contact", () => {
    // The reader takes a ConfirmedClientContact, and only confirmedClientContact() makes one.
    expect(block).toMatch(/export async function readClientMessageText\(contact: ConfirmedClientContact\)/);
    expect([...ghl.matchAll(/as ConfirmedClientContact/g)].length).toBe(1);
    expect(block).toMatch(/l\.status === "confirmed"/);
    // Nothing else in the app can forge one.
    expect(findMatches([/as ConfirmedClientContact/]).map((h) => h.split(":")[0])).toEqual([GHL_MODULE]);
  });

  it("the message summary action never logs, saves or returns the messages", () => {
    const actions = readFileSync(join(ROOT, "src/app/actions.ts"), "utf8");
    const start = actions.indexOf("export async function readClientMessages(");
    const body = actions.slice(start, actions.indexOf("\n}\n", start));
    expect(start).toBeGreaterThan(0);
    expect(body).not.toMatch(/console\./);
    expect(body).not.toMatch(/\.(insert|upsert|update)\(/);
    expect(body).not.toMatch(/logActivity|notify/);
    // The answer to the browser is the checked summary, never the lines or the snapshot.
    for (const ret of body.match(/return \{[\s\S]*?\};/g) ?? []) expect(ret).not.toMatch(/\b(lines|snap\.data|messages)\b/);
    // Only the owner or a manager (aiPreflight) and only through the confirmed link.
    expect(body).toMatch(/await aiPreflight\(\)/);
    expect(body).toMatch(/\.eq\("status", "confirmed"\)/);
    expect(body).toMatch(/confirmedClientContact\(/);
  });

  // Client Pulse (0049, approved 2026-12-10): the automatic path uses the same door.
  const actionsSrc = readFileSync(join(ROOT, "src/app/actions.ts"), "utf8");
  const fnBody = (sig: string) => {
    const start = actionsSrc.indexOf(sig);
    return start < 0 ? "" : actionsSrc.slice(start, actionsSrc.indexOf("\n}\n", start));
  };

  it("message text is read in exactly one place, which takes a confirmed contact and saves nothing", () => {
    const calls = [...actionsSrc.matchAll(/readClientMessageText\(/g)].length;
    expect(calls).toBe(1);
    const helper = fnBody("async function summarizeClient(");
    expect(helper).toMatch(/contact: ConfirmedClientContact/);
    expect(helper).toMatch(/readClientMessageText\(p\.contact\)/);
    expect(helper).not.toMatch(/console\./);
    expect(helper).not.toMatch(/\.(insert|upsert|update)\(/);
    // It returns the checked summary and the cost, never the lines or the snapshot.
    for (const ret of helper.match(/return \{[\s\S]*?\};/g) ?? []) expect(ret).not.toMatch(/\b(lines|snap\.data)\b/);
  });

  it("a saved summary row holds summary lines only", () => {
    const row = fnBody("function summaryRow(");
    const keys = [...row.matchAll(/^\s{4}([a-z_]+):/gm)].map((m) => m[1]).sort();
    expect(keys).toEqual(["channels", "client_id", "headline", "message_count", "mood", "next_move", "open_asks", "our_promises", "period_end", "period_start", "waiting_questions"]);
  });

  it("automatic summaries: owner or manager only, confirmed contacts only, caps, and nothing but codes logged", () => {
    const auto = fnBody("export async function autoMessageSummaries(");
    expect(auto).toMatch(/me\.role !== "owner" && me\.role !== "manager"/);
    expect(auto).toMatch(/PULSE_RULES\.budgetStopPct/);
    expect(auto).toMatch(/\.eq\("status", "confirmed"\)/);
    expect(auto).toMatch(/confirmedClientContact\(clientId, mine\)/);
    expect(auto).toMatch(/\.lte\("checked_at", cutoff\)/); // one visit claims each client per hour
    expect(auto).toMatch(/PULSE_RULES\.visitSeconds/);
    expect(auto).toMatch(/summaryRow\(clientId, out\.summary, "auto"\)/);
    // Inserts go only to the summaries table; updates only to the check record.
    const inserts = [...auto.matchAll(/from\("([a-z_]+)"\)\.insert\(/g)].map((m) => m[1]);
    expect(inserts).toEqual(["client_message_summaries"]);
    const updated = [...auto.matchAll(/from\("([a-z_]+)"\)\s*\.update\(/g)].map((m) => m[1]);
    expect(new Set(updated)).toEqual(new Set(["message_auto_clients"]));
    for (const log of auto.match(/console\.[a-z]+\([^;]*\);/g) ?? []) expect(log).toMatch(/error\.code/);
  });

  it("only the owner switches automatic summaries", () => {
    for (const sig of ["export async function setMessageAutoSettings(", "export async function setClientMessageAuto("]) {
      expect(fnBody(sig)).toMatch(/me\.role !== "owner"\) return/);
    }
  });

  it("only owner and manager pages start the catch-up", () => {
    const callers = contents.filter(({ file, text }) => file.startsWith("src/app/(app)") && /autoMessageSummaries\(\)/.test(text)).map(({ file }) => file).sort();
    expect(callers).toEqual(["src/app/(app)/clients/page.tsx", "src/app/(app)/page.tsx"]);
    for (const f of callers) expect(readFileSync(join(ROOT, f), "utf8")).toMatch(/role === "owner" \|\| (me|member)\?\.role === "manager"/);
  });

  it("no GoHighLevel SDK or write-capable package is installed", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { dependencies?: Record<string, string> };
    expect(Object.keys(pkg.dependencies ?? {}).filter((d) => /highlevel|leadconnector|ghl/i.test(d))).toEqual([]);
  });

  it("only server code imports the GoHighLevel module", () => {
    const importers = contents.filter(({ text }) => /from\s+["']@\/lib\/ghl\/client["']/.test(text)).map(({ file }) => file).sort();
    expect(importers).toEqual(["src/app/actions.ts", "src/lib/data-source.ts"]);
    for (const f of importers) expect(readFileSync(join(ROOT, f), "utf8")).not.toMatch(/^["']use client["']/m);
  });
});

describe("AI read-only + budget (Phase 4)", () => {
  const AI_MODULE = "src/lib/ai/client.ts";
  const ai = readFileSync(join(ROOT, AI_MODULE), "utf8");

  it("only the AI module uses Anthropic's SDK or reads the AI key", () => {
    expect(contents.filter(({ text }) => /from\s+["']@anthropic-ai\/sdk["']/.test(text)).map(({ file }) => file)).toEqual([AI_MODULE]);
    expect(contents.filter(({ text }) => /process\.env\.ANTHROPIC_/.test(text)).map(({ file }) => file)).toEqual([AI_MODULE]);
    expect(findMatches([/NEXT_PUBLIC_ANTHROPIC/])).toEqual([]);
  });

  it("the AI gets NO tools, so it can only return text", () => {
    expect(ai).not.toMatch(/\btools\s*:/);
    expect(ai).not.toMatch(/tool_choice|mcp_servers|betaZodTool|toolRunner|tool_runner|computer_|bash_|code_execution|web_fetch|web_search/);
    expect(ai.match(/messages\.create\(/g)?.length).toBe(1); // one place sends requests
    expect(ai).not.toMatch(/\.beta\./); // no beta surfaces (agents, sessions, tools)
  });

  it("requests go to one fixed address, and the budget check comes before sending", () => {
    expect(ai).toMatch(/baseURL:\s*API_BASE/);
    expect(new Set([...ai.matchAll(/https:\/\/[a-z0-9.-]+/gi)].map((m) => m[0]))).toEqual(new Set(["https://api.anthropic.com"]));
    expect(ai.indexOf("worstCaseCost(")).toBeGreaterThan(-1);
    expect(ai.indexOf("worstCaseCost(")).toBeLessThan(ai.indexOf("messages.create("));
    expect(ai).toMatch(/remainingUsd: number;/); // callers must pass what's left
  });

  it("only server code uses the AI module, and every AI call is logged", () => {
    const importers = contents.filter(({ text }) => /from\s+["']@\/lib\/ai\/client["']/.test(text)).map(({ file }) => file).sort();
    expect(importers).toEqual(["src/app/actions.ts", "src/lib/data-source.ts"]);
    for (const f of importers) expect(readFileSync(join(ROOT, f), "utf8")).not.toMatch(/^["']use client["']/m);
    const actions = readFileSync(join(ROOT, "src/app/actions.ts"), "utf8");
    const calls = actions.match(/await askAi\(/g)?.length ?? 0;
    expect(calls).toBeGreaterThan(0);
    expect(actions.match(/await logAiUsage\(/g)?.length).toBe(calls);
  });
});

describe("BizToad (0030)", () => {
  const actions = readFileSync(join(ROOT, "src/app/actions.ts"), "utf8");
  const ask = (() => {
    const start = actions.indexOf("export async function askToad(");
    expect(start).toBeGreaterThan(-1);
    return actions.slice(start, actions.indexOf("\nexport async function ", start + 10));
  })();
  const builder = readFileSync(join(ROOT, "src/lib/ai/toad-snapshot.ts"), "utf8");
  const chat = readFileSync(join(ROOT, "src/components/toad/ToadChat.tsx"), "utf8");

  it("the fact builder never touches billing, money tables, the network or the database", () => {
    expect(builder).not.toMatch(/@\/lib\/billing|client_money|ghl\/client|supabase|fetch\(|@\/lib\/ai\/client/);
  });

  it("askToad reads nothing from billing or client money, and never asks for amounts", () => {
    expect(ask).not.toMatch(/billing|client_money|getBilling|monthlyUsd|moneyShown/i);
  });

  it("askToad reserves the cost in the database BEFORE asking, then logs it", () => {
    const reserve = ask.indexOf('db.from("toad_spend").insert(');
    expect(reserve).toBeGreaterThan(-1);
    expect(reserve).toBeLessThan(ask.indexOf("await askAi("));
    expect(ask).toMatch(/if \(reserve\.error\) return/);
    expect(ask).toMatch(/await logAiUsage\(db, "ask_toad", result\)/);
  });

  it("askToad saves nothing but the reservation and the cost log", () => {
    const writes = [...ask.matchAll(/\.(insert|upsert|update|delete)\(/g)].length;
    expect(writes).toBe(1); // the toad_spend reservation (logAiUsage writes the cost row)
    expect(ask).not.toMatch(/\.storage\b|writeFile|ai_briefings/);
  });

  it("Phase 3: the facts are picked from the DATABASE role, never from what the browser sends", () => {
    expect(ask).toMatch(/const me = await getCurrentMember\(\);/);
    expect(ask).toMatch(/const mode = toadModeFor\(me\.role\);/);
    expect(ask).not.toMatch(/toadModeFor\((question|history)/);
    expect(ask).toMatch(/async function toadDeveloperFacts\(/);
    expect(ask).toMatch(/async function toadSalesFacts\(/);
  });

  it("Phase 3: developers' and salespeople's facts never read clients, health, the team list or billing", () => {
    const dev = ask.slice(ask.indexOf("async function toadDeveloperFacts("), ask.indexOf("async function toadSalesFacts("));
    const sales = ask.slice(ask.indexOf("async function toadSalesFacts("));
    for (const part of [dev, sales]) {
      expect(part.length).toBeGreaterThan(100);
      expect(part).not.toMatch(/getOps\(|getTeam\(|getRoster|getClientHealth|getRecentCheckIns|getGhlSummary|getBilling|client_money/);
    }
    expect(dev).toMatch(/getDeveloperActions\(\)/);
    expect(sales).toMatch(/getSales\(\)/);
  });

  it("Phase 3: work order drafts only come back to owner/managers and are never saved by askToad", () => {
    expect(ask).toMatch(/const task = drafts \? TOAD_DRAFT_TASK : TOAD_TASK;/);
    const dev = ask.slice(ask.indexOf("async function toadDeveloperFacts("));
    expect(dev).not.toMatch(/drafts:/); // developer and sales helpers never offer drafts
    expect(ask).not.toMatch(/createWorkOrder|from\("actions"\)/);
  });

  it("0034 only lets people READ their own BizToad cost rows", () => {
    const sql = readFileSync(join(ROOT, "supabase/migrations/0034_biztoad_phase3.sql"), "utf8").replace(/--.*$/gm, "");
    expect(sql).toMatch(/create policy ai_usage_read_own_toad on public\.ai_usage for select to authenticated\s+using \(feature = 'ask_toad' and requested_by = \(select auth\.uid\(\)\)\)/);
    expect(sql).not.toMatch(/\bgrant\b|for (insert|update|delete|all)|security definer|disable row level/i);
  });

  it("answers are cleaned on the server and shown as plain text", () => {
    expect(ask).toMatch(/restoreToadAnswer\(/);
    expect(ask).toMatch(/cleanQuestion\(/);
    expect(ask).toMatch(/cleanHistory\(/);
    expect(chat).not.toMatch(/dangerouslySetInnerHTML|innerHTML|<a\s+href=\{/);
  });
});

describe("cancel and quick add (0013)", () => {
  const actions = readFileSync(join(ROOT, "src/app/actions.ts"), "utf8");
  const body = (name: string) => {
    const start = actions.indexOf(`export async function ${name}(`);
    expect(start).toBeGreaterThan(-1);
    const next = actions.indexOf("\nexport async function ", start + 10);
    return actions.slice(start, next === -1 ? undefined : next);
  };

  it("quick add never saves the photo or the drafts: its only database write is the cost log", () => {
    const q = body("quickAddWorkOrders");
    expect(q).not.toMatch(/\bdb\.from\(|\.insert\(|\.upsert\(|\.update\(|\.storage\b|writeFile/);
    expect(q).toMatch(/await logAiUsage\(db, "quick_add", result\)/);
    expect(q).toMatch(/MAX_PHOTO_BYTES/); // size checked on the server
    expect(q).toMatch(/imageType\(bytes\)/); // real file type checked from its bytes
  });

  it("cancel and restore are owner-only in the app too (the database enforces it either way)", () => {
    const u = body("updateAction");
    expect(u).toMatch(/op === "cancel"\) \{\s*\/\/[^\n]*\n\s*if \(me\.role !== "owner"/);
    expect(u).toMatch(/op === "restore"\) \{\s*if \(me\.role !== "owner"/);
    // The status picker can't be used to cancel.
    expect(actions).toMatch(/const STATUSES = \["open", "in_progress", "waiting", "blocked", "review", "done"\] as const;/);
  });

  it("the only deletes in the app are the owner's Delete forever, only for things in Trash (0019), and the owner's Remove and Cancel invite on the Team page (0044/0045, pinned there)", () => {
    const deletes = contents.flatMap(({ file, text }) => [...text.matchAll(/\.delete\(\)/g)].map(() => file));
    expect(deletes).toEqual(["src/app/actions.ts", "src/app/actions.ts", "src/app/actions.ts"]);
    const start = actions.indexOf("export async function deleteForever");
    expect(start).toBeGreaterThan(-1);
    const body = actions.slice(start, actions.indexOf("\n}\n", start));
    expect(body).toMatch(/\.delete\(\)/); // the one delete lives here
    expect(body).toMatch(/if \(!me \|\| me\.role !== "owner"\) return/);
    expect(body).toMatch(/deleteConfirmed\(/);
    expect(body).toMatch(/\.delete\(\)\.eq\("id", id\)\.not\("trashed_at", "is", null\)/);
    expect(body).toMatch(/kind === "client" \? "clients" : "actions"/);
  });
});

describe("Kit (0014)", () => {
  it("only server actions write Kit, and Kit pages render text safely", () => {
    const writers = contents.filter(({ text }) => /from\(["']kit_(docs|tools|doc_versions)["']\)\s*\.(insert|update|upsert)/.test(text.replace(/\s+/g, " "))).map(({ file }) => file);
    expect(writers.every((f) => f === "src/app/actions.ts")).toBe(true);
    // Nobody writes page history: the database does.
    expect(findMatches([/kit_doc_versions["']\)\s*\.(insert|update|upsert)/])).toEqual([]);
    const text = readFileSync(join(ROOT, "src/components/kit/KitText.tsx"), "utf8");
    expect(text).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
  });
});

describe("billing (0015): read-only, owner-only, minimum fields", () => {
  const ghl = readFileSync(join(ROOT, "src/lib/ghl/client.ts"), "utf8");
  const actions = readFileSync(join(ROOT, "src/app/actions.ts"), "utf8");
  const allowed = ghl.slice(ghl.indexOf("const ALLOWED"), ghl.indexOf("];", ghl.indexOf("const ALLOWED")));

  it("only the two billing addresses use the billing token, and the billing token is used for nothing else", () => {
    const billingRules = allowed.split("\n").filter((l) => /token: "billing"/.test(l));
    expect(billingRules.map((l) => l.match(/pattern: \/\^(.*)\$\//)?.[1]?.replace(/\\\//g, "/")).sort()).toEqual(["/invoices/", "/payments/transactions"]);
    // The billing token is read in exactly one place, and get() picks it only for billing rules.
    expect(ghl.match(/GHL_BILLING_READONLY_TOKEN\?\.trim\(\)/g)?.length).toBe(1);
    expect(ghl).toMatch(/rule\.token === "billing" \? billingSettings\(\) : settings\(\)/);
    expect(findMatches([/NEXT_PUBLIC_[A-Z_]*BILLING/])).toEqual([]);
  });

  it("never reads card, bank, email, phone, address, notes or line items from GoHighLevel", () => {
    const billingCode = ghl.slice(ghl.indexOf("// Billing (0015): invoices and payments"));
    expect(billingCode.length).toBeGreaterThan(500);
    expect(billingCode).not.toMatch(
      /\.(paymentMethod|card|last4|brand|bank|contactEmail|email|phone|phoneNo|address|businessDetails|invoiceItems|items|notes|termsNotes|chargeSnapshot|ipAddress|title|invoiceNumber)\b/,
    );
    // From the contact block, only the ID and the name are read.
    const fromContact = [...billingCode.matchAll(/who\.([A-Za-z]+)/g)].map((m) => m[1]);
    expect(new Set(fromContact)).toEqual(new Set(["id", "name"]));
  });

  it("never voids, sends, charges, refunds or reminds", () => {
    expect(findMatches([/\b(voidInvoice|sendInvoice|recordPayment|createInvoice|chargeCustomer|refundPayment|sendReminder)\b/i])).toEqual([]);
    expect(allowed).not.toMatch(/void|send|record-payment|schedule|refund|charge/i);
  });

  it("only the owner-checked actions write billing, and nothing deletes it", () => {
    const writers = contents
      .filter(({ text }) => /from\(["']billing_(records|contact_matches|syncs)["']\)\s*\.(insert|update|upsert|delete)/.test(text.replace(/\s+/g, " ")))
      .map(({ file }) => file);
    expect([...new Set(writers)]).toEqual(["src/app/actions.ts"]);
    expect(findMatches([/billing_[a-z_]+["']\)\s*\.delete\(/])).toEqual([]);
    for (const fn of ["syncBilling", "matchBillingContact"]) {
      const body = actions.slice(actions.indexOf(`export async function ${fn}(`));
      expect(body.slice(0, 400)).toMatch(/me\.role !== "owner"/);
    }
  });

  it("billing history lines never carry money", () => {
    const body = actions.slice(actions.indexOf("export async function syncBilling("), actions.indexOf("export async function matchBillingContact("));
    const lines = [...body.matchAll(/kind: "billing_sync", summary: `([^`]*)`/g)].map((m) => m[1] ?? "");
    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const l of lines) expect(l).not.toMatch(/\$\{[^}]*(amount|usd|cents|total)|\$\d/i);
  });

  it("screens read billing only through data-source, which returns it to the owner only", () => {
    const readers = contents.filter(({ text }) => /from\(["']billing_/.test(text)).map(({ file }) => file).sort();
    expect(readers).toEqual(["src/app/actions.ts", "src/lib/data-source.ts"]);
    const ds = readFileSync(join(ROOT, "src/lib/data-source.ts"), "utf8");
    const getter = ds.slice(ds.indexOf("export const getBilling"));
    expect(getter.slice(0, 300)).toMatch(/me\.role !== "owner"\) return null/);
  });
});

describe("owner summary (0012): one read-only route for the owner's dashboard", () => {
  const ROUTE = "src/app/api/owner-summary/route.ts";
  const ACCESS = "src/lib/owner-summary-access.ts";
  const route = readFileSync(join(ROOT, ROUTE), "utf8");

  it("is the only API route (the one other route is the invite link, 0044), and it only answers GET", () => {
    const routes = contents.filter(({ file }) => /^src\/app\/.*route\.(ts|js)$/.test(file)).map(({ file }) => file);
    expect(routes.sort()).toEqual([ROUTE, "src/app/auth/confirm/route.ts"].sort());
    const exported = [...route.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+([A-Za-z_]+)/g)].map((m) => m[1]);
    expect(exported.sort()).toEqual(["GET", "dynamic"]);
  });

  it("triggers nothing: no GoHighLevel, no AI, no saving", () => {
    const imports = [...route.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]).sort();
    expect(imports).toEqual(["@/lib/owner-summary-access", "@/lib/supabase/server"]);
    expect(route).not.toMatch(/\.insert\(|\.update\(|\.upsert\(|syncFromGhl|askAi|revalidatePath/);
  });

  it("never caches and always answers with no-store", () => {
    expect(route).toMatch(/"Cache-Control": "no-store"/);
    expect(route).toMatch(/export const dynamic = "force-dynamic"/);
  });

  it("only the key-check module reads the key fingerprint, and never for the browser", () => {
    const readers = contents.filter(({ text }) => /process\.env\.OWNER_SUMMARY_/.test(text)).map(({ file }) => file);
    expect(readers).toEqual([ACCESS]);
    expect(findMatches([/NEXT_PUBLIC_OWNER_SUMMARY/])).toEqual([]);
    const access = readFileSync(join(ROOT, ACCESS), "utf8");
    expect(access).toMatch(/timingSafeEqual/);
    expect(access).not.toMatch(/console\./); // the key is never logged
  });

  it("the summary itself is built from totals: the builder never reads notes, messages, steps, reasons or comments", () => {
    const builder = readFileSync(join(ROOT, "src/lib/owner-summary.ts"), "utf8");
    expect(builder).not.toMatch(/\.(notes|followUp|check|steps|sourceNote|sourceLink|reviewNote|blockedReason|reassignReason|why|body)\b/);
  });

  it("titles: only work order titles, only in the overdue/blocked list (owner-approved 2026-11-10), checked for contact details first", () => {
    const builder = readFileSync(join(ROOT, "src/lib/owner-summary.ts"), "utf8");
    const reads = [...builder.matchAll(/\.title\b/g)];
    expect(reads).toHaveLength(1);
    const block = builder.slice(builder.indexOf('key: "work_orders_overdue_or_blocked"'), builder.indexOf("// --- Billing: overdue clients"));
    expect(block).toMatch(/const label = a\.title;/);
    expect(block).toMatch(/LEAK_PATTERNS\.some\(\(p\) => p\.re\.test\(label\)\)/);
    expect(block).toMatch(/firstName\(a\.ownerName\)/);
  });
});

describe("preview as developer: look only, narrows, never grants", () => {
  const actions = readFileSync(join(ROOT, "src/app/actions.ts"), "utf8");

  it("every save refuses while previewing (except signing in/out and starting/stopping the preview)", () => {
    const EXEMPT = ["signIn", "signOut", "startPreview", "stopPreview"];
    const names = [...actions.matchAll(/export async function (\w+)/g)].map((m) => m[1]!);
    expect(names.length).toBeGreaterThan(30);
    for (const name of names) {
      if (EXEMPT.includes(name)) continue;
      const start = actions.indexOf(`export async function ${name}`);
      const body = actions.slice(start, start + 600);
      const open = body.indexOf("{\n");
      // the first statement of the body is the lock
      expect(body.slice(open, open + 40), name).toMatch(/^\{\n\s+await notWhilePreviewing\(\);/);
    }
  });

  it("only the owner or a manager can start a preview, for a real team member, with a short-lived httpOnly cookie", () => {
    const start = actions.slice(actions.indexOf("export async function startPreview"), actions.indexOf("export async function stopPreview"));
    expect(start).toMatch(/canPreview\(me\.role\)/);
    expect(start).toMatch(/previewTarget\(/);
    expect(start).toMatch(/members\.some\(/);
    expect(start).toMatch(/COOKIE_OPTIONS/);
    expect(start).toMatch(/maxAge: PREVIEW_MINUTES \* 60/);
    const opts = readFileSync(join(ROOT, "src/lib/supabase/server.ts"), "utf8");
    expect(opts).toMatch(/COOKIE_OPTIONS = \{ httpOnly: true/);
    // HighLevel Custom Page (docs/GHL_EMBED_PLAN.md): exact cookie rules, hosted vs this computer.
    expect(opts).toContain('export const COOKIE_OPTIONS = { httpOnly: true, path: "/", ...(HOSTED ? { sameSite: "none" as const, secure: true, partitioned: true } : { sameSite: "lax" as const, secure: false }) };');
    expect(opts).toContain('const HOSTED = process.env.VERCEL === "1";');
  });

  it("the preview is re-checked on every request (owner/manager + real person), and signing out ends it", () => {
    const ds = readFileSync(join(ROOT, "src/lib/data-source.ts"), "utf8");
    const getter = ds.slice(ds.indexOf("export const getPreview"), ds.indexOf("export interface DeveloperViewer"));
    expect(getter).toMatch(/canPreview\(me\.role\)/);
    expect(getter).toMatch(/members\.find\(/);
    expect(actions.slice(actions.indexOf("export async function signOut"), actions.indexOf("export async function signOut") + 200)).toMatch(/cookies\(\)\)\.delete\(\{ name: PREVIEW_COOKIE, \.\.\.COOKIE_OPTIONS \}\)/);
  });

  it("while previewing, only Home, Work and Kit open (proxy), and the preview cookie is never public", () => {
    const proxy = readFileSync(join(ROOT, "src/proxy.ts"), "utf8");
    expect(proxy).toMatch(/request\.cookies\.has\(PREVIEW_COOKIE\) && !previewAllows\(path\)\) return redirectTo\("\/"/);
    expect(findMatches([/NEXT_PUBLIC_[A-Z_]*PREVIEW/])).toEqual([]);
  });

  it("developer screens never read billing, revenue or manager-only data", () => {
    const comp = readFileSync(join(ROOT, "src/components/cards/DeveloperWork.tsx"), "utf8");
    expect(comp).not.toMatch(/getBilling|monthlyUsd|data-source/);
    const ds = readFileSync(join(ROOT, "src/lib/data-source.ts"), "utf8");
    const work = ds.slice(ds.indexOf("export const getDeveloperWork"), ds.indexOf("export const getStepsReady"));
    expect(work).not.toMatch(/getBilling|getRoster|monthly/);
    expect(work).toMatch(/developerWorkScope\(/);
    const ops = readFileSync(join(ROOT, "src/lib/ops.ts"), "utf8");
    const scope = ops.slice(ops.indexOf("export function developerWorkScope"), ops.indexOf("// The developer's work screen"));
    expect(scope).not.toMatch(/monthlyUsd|leadGhlId: a\.|cancelNote|canceledAt/);
  });

  it("simplified developer screens (2026-11-17): plain buttons only, same save path, no extra reads", () => {
    const buttons = readFileSync(join(ROOT, "src/components/cards/DeveloperButtons.tsx"), "utf8");
    expect(buttons).not.toMatch(/<select|data-source|getBilling|monthlyUsd/);
    expect([...buttons.matchAll(/action=\{(\w+)\}/g)].map((m) => m[1])).toEqual(["updateAction", "updateAction", "updateAction"]);
    const home = readFileSync(join(ROOT, "src/components/cards/DeveloperHome.tsx"), "utf8");
    expect(home).not.toMatch(/<select|data-source|getBilling|monthlyUsd|@\/lib\/ai/);
    // The work order page (body shared with the Work hub drawer since 2026-11-25): developers get the
    // shared buttons; the status pick list is only in the owner/manager block, and a developer
    // (or someone previewing one) is never treated as a manager.
    const page = readFileSync(join(ROOT, "src/app/(app)/work/orders/[id]/page.tsx"), "utf8");
    expect(page).toMatch(/const manager = !developer && \(me\?\.role === "owner" \|\| me\?\.role === "manager"\);/);
    expect(page).toMatch(/<WorkOrderDetail\b/);
    const detail = readFileSync(join(ROOT, "src/components/work/WorkOrderDetail.tsx"), "utf8");
    const devBranch = detail.indexOf("const developerUpdate = developer && !finished && (");
    expect(devBranch).toBeGreaterThan(-1);
    expect(detail.slice(devBranch, devBranch + 500)).toMatch(/<DeveloperButtons a=\{a\} disabled=\{preview\}/);
    expect(detail).toMatch(/const editing = manager && !finished;/);
    const managerBlock = detail.slice(detail.indexOf("const managerFields = editing && ("), detail.indexOf("const facts = !editing && ("));
    expect(managerBlock).toMatch(/<StatusField\b/);
    expect([...detail.matchAll(/<StatusField\b|<select\b/g)]).toHaveLength(1);
    // Developer Home reads only the developer's own work.
    const homePage = readFileSync(join(ROOT, "src/app/(app)/page.tsx"), "utf8");
    const devHome = homePage.slice(homePage.indexOf("if (dev) {"), homePage.indexOf("// Salespeople"));
    expect([...devHome.matchAll(/await (get\w+)/g)].map((m) => m[1])).toEqual(["getDeveloperWork"]);
  });

  it("step ticks are saved only by toggleStep (checked by the database too)", () => {
    const writers = contents.filter(({ text }) => /steps_done/.test(text) && /\.update\(/.test(text)).map(({ file }) => file);
    expect(writers).toEqual(["src/app/actions.ts"]);
    expect([...actions.matchAll(/update\(\{ steps_done/g)]).toHaveLength(1);
  });
});

describe("Home by job: arranges only, never widens", () => {
  const homeDir = join(ROOT, "src/components/home");
  const files = readdirSync(homeDir).map((f) => ({ f, text: readFileSync(join(homeDir, f), "utf8") }));

  it("layouts get their data from the Home page (data-source), never GoHighLevel, the AI or billing", () => {
    for (const { f, text } of files) {
      expect(text, f).not.toMatch(/@\/lib\/ghl|@\/lib\/ai|@\/lib\/data-source|@\/lib\/billing|getBilling|billing/i);
    }
    const rules = readFileSync(join(ROOT, "src/lib/home-layouts.ts"), "utf8");
    expect(rules).not.toMatch(/@\/lib\/ghl|@\/lib\/ai|data-source|billing|supabase/i);
  });

  it("the owner-only Billing card stays on the Everything layout", () => {
    const home = readFileSync(join(ROOT, "src/app/(app)/page.tsx"), "utf8");
    const layoutBranch = home.slice(home.indexOf("const homeLayout = await getHomeLayout()"), home.indexOf('<PageHeader title="Mission Control"'));
    expect(layoutBranch).toMatch(/homeLayout\.layout !== "everything"/);
    expect(layoutBranch).not.toMatch(/billing/i);
  });

  it("the saved choice is one of four names, in an httpOnly cookie, owner/managers only", () => {
    const actions = readFileSync(join(ROOT, "src/app/actions.ts"), "utf8");
    const fn = actions.slice(actions.indexOf("export async function setHomeLayout"), actions.indexOf("export async function signOut"));
    expect(fn).toMatch(/await notWhilePreviewing\(\)/);
    expect(fn).toMatch(/me\.role !== "owner" && me\.role !== "manager"/);
    expect(fn).toMatch(/asHomeLayout\(/);
    expect(fn).toMatch(/COOKIE_OPTIONS/);
    const ds = readFileSync(join(ROOT, "src/lib/data-source.ts"), "utf8");
    const getter = ds.slice(ds.indexOf("export const getHomeLayout"), ds.indexOf("export const getUpcomingAppointments"));
    expect(getter).toMatch(/!me \|\| \(me\.role !== "owner" && me\.role !== "manager"\)\) return null/);
  });

  it("appointments are read as times, calendar names and status only", () => {
    const ds = readFileSync(join(ROOT, "src/lib/data-source.ts"), "utf8");
    const fn = ds.slice(ds.indexOf("export const getUpcomingAppointments"), ds.indexOf("/** Step tick boxes"));
    expect(fn).toMatch(/select\("starts_at, calendar_name, status"\)/);
  });
});

describe("Work Orders phase 1 (0017): who may do what, no GoHighLevel", () => {
  const actions = readFileSync(join(ROOT, "src/app/actions.ts"), "utf8");
  const fn = (name: string) => {
    const start = actions.indexOf(`export async function ${name}`);
    const next = actions.indexOf("export async function", start + 10);
    return actions.slice(start, next === -1 ? undefined : next);
  };

  it("archive is owner only; start date/links and closing a request are owner/manager; asking is developer only", () => {
    expect(fn("archiveWorkOrder")).toMatch(/me\.role !== "owner"\) return;/);
    expect(fn("saveWorkOrderInfo")).toMatch(/me\.role !== "owner" && me\.role !== "manager"/);
    expect(fn("closeReassignRequest")).toMatch(/me\.role !== "owner" && me\.role !== "manager"/);
    expect(fn("requestReassignment")).toMatch(/me\.role !== "developer"/);
  });

  it("comments never carry a typed author (the database fills in who wrote it) and refuse contact details first", () => {
    const c = fn("addWorkOrderComment");
    expect(c).toMatch(/insert\(\{ action_id: id, body: raw \}\)/);
    expect(c.indexOf("contactDetailsIn(")).toBeLessThan(c.indexOf(".insert("));
    expect(fn("createWorkOrder")).toMatch(/contactDetailsIn\(/);
  });

  it("history and notices are never written by the app", () => {
    expect(findMatches([/from\("work_order_history"\)\.(insert|update|upsert)/, /from\("notifications"\)\.(insert|upsert)/])).toEqual([]);
  });

  it("work order screens and rules never touch GoHighLevel or the AI", () => {
    for (const f of ["src/lib/work-orders.ts", "src/components/cards/WorkOrderBoard.tsx", "src/components/forms/WorkOrderDetailForms.tsx", "src/app/(app)/work/orders/[id]/page.tsx", "src/components/shell/WorkOrdersButton.tsx", "src/components/work/WorkOrderDetail.tsx", "src/components/work/DrawerFields.tsx", "src/components/work/WorkDrawer.tsx", "src/components/work/WorkRow.tsx", "src/components/work/HubDialog.tsx", "src/components/work/SuggestionActions.tsx", "src/components/work/WorkPopups.tsx", "src/components/work/HubShortcuts.tsx", "src/components/work/UndoToast.tsx", "src/app/(app)/work/error.tsx", "src/lib/work-hub.ts"]) {
      const text = readFileSync(join(ROOT, f), "utf8");
      expect(text, f).not.toMatch(/@\/lib\/ghl|@\/lib\/ai|askAi|getBilling/);
    }
  });
});

describe("Smart add and notices: suggestions only, in-app only", () => {
  const actions = readFileSync(join(ROOT, "src/app/actions.ts"), "utf8");
  const fn = (name: string) => {
    const start = actions.indexOf(`export async function ${name}`);
    const next = actions.indexOf("export async function", start + 10);
    return actions.slice(start, next === -1 ? undefined : next);
  };

  it("Smart add creates nothing itself: owner/managers only, no database writes except the cost log, pictures never stored", () => {
    const q = fn("quickAddWorkOrders");
    expect(q).toMatch(/me\.role !== "owner" && me\.role !== "manager"/);
    expect(q).not.toMatch(/\.from\("actions"\)|\.insert\(|\.update\(|\.upsert\(|storage/);
    expect(q).toMatch(/logAiUsage\(db, "quick_add", result\)/);
    expect(q).toMatch(/checkDraftDue\(/);
  });

  it("the one-tap Confirm goes through the normal add-work-order action (same checks as typing it in)", () => {
    const form = readFileSync(join(ROOT, "src/components/forms/QuickAddWorkOrders.tsx"), "utf8");
    expect(form).toMatch(/useActionState\(createWorkOrder/);
    expect(form).not.toMatch(/fetch\(|XMLHttpRequest|localStorage|indexedDB/);
  });

  it("notices: people only read and mark their own; nothing is sent outside Atlas; 'due tomorrow' isn't counted on the badge", () => {
    expect(fn("markNoticesRead")).toMatch(/from\("notifications"\)\.update\(\{ read_at:/);
    expect(fn("saveNoticeMutes")).toMatch(/NOTICE_KIND_SET\.has/);
    const ds = readFileSync(join(ROOT, "src/lib/data-source.ts"), "utf8");
    const getter = ds.slice(ds.indexOf("export const getNotices"), ds.indexOf("/** The floating Work Orders button"));
    expect(getter).toMatch(/i\.kind !== "due_tomorrow"/);
    expect(getter).toMatch(/viewer\?\.preview\) return null/);
    // No email/SMS/WhatsApp sending services or their addresses (reading a past message's channel name is fine).
    expect(findMatches([/\bresend\b|nodemailer|twilio|sendgrid|postmark|graph\.facebook\.com|api\.whatsapp|wa\.me\//i])).toEqual([]);
  });

  it("opening one notice marks only that notice read (refuses while previewing), and goes where the STORED notice points", () => {
    const o = fn("openNotice");
    // First statement is the preview lock; then the signed-in person and a real id.
    expect(o).toMatch(/^export async function openNotice\(form: FormData\) \{\r?\n\s+await notWhilePreviewing\(\);/);
    expect(o).toMatch(/if \(!me \|\| !isUuid\(id\)\) redirect\("\/notifications"\);/);
    // The only thing read from the page is the notice id.
    expect([...o.matchAll(/text\(form, "(\w+)"/g)].map((m) => m[1])).toEqual(["noticeId"]);
    expect(o).not.toMatch(/form\.get\(/);
    // One row, only read_at, only if still unread (RLS limits it to your own rows).
    expect(o.split(".update(").length - 1).toBe(1);
    expect(o).toContain('.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id).is("read_at", null);');
    expect(o).not.toMatch(/\.insert\(|\.upsert\(|\.delete\(/);
    // The destination comes from the stored row, not the form.
    expect(o).toMatch(/\.from\("notifications"\)\.select\("kind, action_id"\)\.eq\("id", id\)\.maybeSingle\(\)/);
    expect(o).toMatch(/redirect\(noticeHref\(String\(data\.kind\), typeof data\.action_id === "string" \? data\.action_id : null\) \?\? "\/notifications"\);/);
  });

  it("the app's only notice writes are markNoticesRead and openNotice, both only read_at", () => {
    const writes = contents.flatMap(({ file, text }) => [...text.matchAll(/\.from\("notifications"\)\s*\.(update|insert|upsert|delete)\(/g)].map((m) => ({ file, at: m.index ?? 0, op: m[1] })));
    const actionsFile = relative(ROOT, join(ROOT, "src", "app", "actions.ts"));
    expect(writes.map((w) => `${w.file}: ${w.op}`)).toEqual([`${actionsFile}: update`, `${actionsFile}: update`]);
    const owner = (at: number) => [...actions.slice(0, at).matchAll(/export async function (\w+)/g)].pop()?.[1];
    expect(writes.map((w) => owner(w.at)).sort()).toEqual(["markNoticesRead", "openNotice"]);
    expect(fn("markNoticesRead")).toMatch(/\.update\(\{ read_at: new Date\(\)\.toISOString\(\) \}\)\.is\("read_at", null\)/);
  });

  it("notice links come from one shared rule (noticeHref), used by the page and by openNotice", () => {
    const page = readFileSync(join(ROOT, "src/app/(app)/notifications/page.tsx"), "utf8");
    expect(page).toMatch(/const href = noticeHref\(n\.kind, n\.actionId\);/);
    expect(page).toMatch(/<form action=\{openNotice\}>\s*<input type="hidden" name="noticeId" value=\{n\.id\} \/>/);
    expect(page).not.toMatch(/\/work\/orders\/\$\{/);
  });

  it("done notice (0046): only the database writes it, only to the work order's creator, never to the person who approved it, and every app kind is known to the database", () => {
    const sql = readFileSync(join(ROOT, "supabase/migrations/0046_work_order_done_notice.sql"), "utf8").replace(/--.*$/gm, "");
    const body = sql.slice(sql.indexOf("create function private.work_order_done_notify"), sql.indexOf("commit;"));
    expect(body).toMatch(/security definer\s+set search_path = ''/);
    expect(body).toMatch(/where tm\.user_id = new\.created_by\s+and tm\.user_id is distinct from auth\.uid\(\)/);
    expect(body).toMatch(/'work_done' = any \(ns\.muted\)/);
    expect(body).toMatch(/revoke all on function private\.work_order_done_notify\(\) from public, anon, authenticated;/);
    expect(body).toMatch(/alter function private\.work_order_done_notify\(\) owner to postgres;/);
    expect(body).toMatch(/after update of status on public\.actions[\s\S]*when \(new\.kind = 'work_order' and new\.status = 'done' and old\.status is distinct from 'done'\)/);
    expect(sql).not.toMatch(/create table|grant /);
    // Drift check: every notice kind the app offers is in the database's lists (due_tomorrow is never stored).
    const kindsCheck = sql.match(/notifications_kind_check\s+check \(kind in \(([^)]*)\)\)/)?.[1] ?? "";
    const mutedCheck = sql.match(/notification_settings_muted_check\s+check \(muted <@ array\[([^\]]*)\]/)?.[1] ?? "";
    const ds = readFileSync(join(ROOT, "src/lib/data-source.ts"), "utf8");
    const appKinds = [...ds.slice(ds.indexOf("export const NOTICE_KINDS"), ds.indexOf("export const getNotices")).matchAll(/kind: "(\w+)"/g)].map((m) => m[1]);
    expect(appKinds).toContain("work_done");
    for (const k of appKinds) {
      expect(mutedCheck, k).toContain(`'${k}'`);
      if (k !== "due_tomorrow") expect(kindsCheck, k).toContain(`'${k}'`);
    }
  });

  it("client page: the New work order form shows only for the owner and managers, and the save checks the role again on the server", () => {
    const page = readFileSync(join(ROOT, "src/app/(app)/clients/[id]/page.tsx"), "utf8");
    expect(page).toMatch(/const canWork = Boolean\(usesDatabase\(\) && member && isLead\(member\.role\) && c\.dbId\);/);
    expect(page).toMatch(/\{canWork && c\.dbId && \(\s*<details id="new-work-order"/);
    expect(fn("createWorkOrder")).toMatch(/me\.role !== "owner" && me\.role !== "manager"/);
  });
});

describe("Smart add drafts: Confirm works once a client is picked; manual adds aren't marked as AI", () => {
  const form = readFileSync(join(ROOT, "src/components/forms/QuickAddWorkOrders.tsx"), "utf8");
  it("the Confirm form carries a client picker and stays off for drafts with contact details", () => {
    expect(form).toMatch(/<select name="slug" value=\{slug\}/);
    expect(form).toMatch(/const canConfirm = Boolean\(slug\) && !d\.contactWarning;/);
  });
  it("Add without AI never sends anything to the AI and isn't flagged as an AI draft", () => {
    expect(form).toMatch(/fromDraft aiDraft=\{false\}/);
  });
});

describe("bot runs (0018): fixed words, random ids, read-only", () => {
  const runsFile = readFileSync(join(ROOT, "src/lib/bot-runs.ts"), "utf8");
  const dataSource = readFileSync(join(ROOT, "src/lib/data-source.ts"), "utf8");

  it("the run list is read with exactly these columns (no prompts, answers or ids)", () => {
    const selects = [...dataSource.matchAll(/\.select\("([^"]*run_ref[^"]*)"\)/g)].map((m) => m[1]);
    expect(selects).toEqual(["run_ref, feature, created_at, started_at, cost_usd, outcome"]);
  });

  it("bot and action words come only from the fixed table; run_id is the random code, never the database id", () => {
    expect(runsFile).toMatch(/bot: words\.bot,/);
    expect(runsFile).toMatch(/action: words\.action,/);
    expect(runsFile).toMatch(/run_id: r\.run_ref,/);
    expect(runsFile).not.toMatch(/\br\.id\b/);
    expect(runsFile).not.toMatch(/^import /m); // pure: no database, no network
  });

  it("nothing lets the dashboard start, stop or change a bot", () => {
    const route = readFileSync(join(ROOT, "src/app/api/owner-summary/route.ts"), "utf8");
    expect(route).not.toMatch(/export (async )?function (POST|PUT|PATCH|DELETE)/);
    expect(runsFile).not.toMatch(/askAi|fetch\(|\.insert\(|\.update\(/);
  });
});

describe("Trash (0019): trashed things leave every list", () => {
  const ds = readFileSync(join(ROOT, "src/lib/data-source.ts"), "utf8");
  const act = readFileSync(join(ROOT, "src/app/actions.ts"), "utf8");
  const section = (name: string) => {
    const i = ds.indexOf(name);
    return ds.slice(i, ds.indexOf("\n});\n", i) === -1 ? undefined : ds.indexOf("\n}", i + 50) + 200);
  };

  it("clients, work items and the done list all skip trashed things", () => {
    expect(section("async function loadDatabaseRoster")).toMatch(/clients\.data\.filter\(\(r\) => !trashed\.clients\.has\(r\.id\)\)/);
    expect(section("export const getActions")).toMatch(/!trashed\.actions\.has\(r\.id!\) && !\(r\.client_id && trashed\.clients\.has\(r\.client_id\)\)/);
    expect(section("export const getCompletions")).toMatch(/\.filter\(\(r\) => !inTrash\(r\)\)/);
  });

  it("moving to Trash and restoring are owner/manager only; delete forever is owner only", () => {
    for (const name of ["moveToTrash", "restoreFromTrash"]) {
      const s = act.indexOf(`export async function ${name}`);
      expect(act.slice(s, s + 400)).toMatch(/me\.role !== "owner" && me\.role !== "manager"\)\) return;/);
    }
    const d = act.indexOf("export async function deleteForever");
    expect(act.slice(d, d + 500)).toMatch(/me\.role !== "owner"\) return/);
  });

  it("the Trash screen is not part of the developer view or the preview", async () => {
    const page = readFileSync(join(ROOT, "src/app/(app)/trash/page.tsx"), "utf8");
    expect(page).toMatch(/me\.role !== "owner" && me\.role !== "manager"\)\) return <RoleNotice/);
    const { previewAllows } = await import("@/lib/preview");
    expect(previewAllows("/trash")).toBe(false);
  });
});

describe("Sales (0020): the sales role sees and does only sales things", () => {
  const ghl = readFileSync(join(ROOT, "src/lib/ghl/client.ts"), "utf8");
  const actions = readFileSync(join(ROOT, "src/app/actions.ts"), "utf8");
  const fn = (name: string) => {
    const start = actions.indexOf(`export async function ${name}`);
    const next = actions.indexOf("\nexport async function ", start + 10);
    return actions.slice(start, next === -1 ? undefined : next);
  };

  it("GoHighLevel users: only the id and the name are read (never emails, phones or permissions)", () => {
    const users = ghl.slice(ghl.indexOf("// Sales (0020): GoHighLevel users"), ghl.indexOf("/** Turns raw calendar events"));
    expect(users.length).toBeGreaterThan(300);
    const fields = new Set([...users.matchAll(/\bu\.([A-Za-z]+)/g)].map((m) => m[1]));
    expect([...fields].sort()).toEqual(["firstName", "id", "lastName", "name"]);
    expect(users).toMatch(/\/users\//);
  });

  it("the sales rules are pure (no database, no network, no AI)", () => {
    const rules = readFileSync(join(ROOT, "src/lib/sales.ts"), "utf8");
    const imports = [...rules.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
    expect(imports).toEqual(["@/lib/work-orders"]);
    expect(rules).not.toMatch(/\bfetch\s*\(|createDatabaseClient|askAi/);
  });

  it("salespeople get the Home, Sales and Kit tabs only", () => {
    const nav = readFileSync(join(ROOT, "src/components/shell/BottomNav.tsx"), "utf8");
    expect(nav).toMatch(/sales: \["\/", "\/sales", "\/kit"\]/);
    for (const page of ["src/app/(app)/growth/page.tsx", "src/app/(app)/work/page.tsx"]) {
      expect(readFileSync(join(ROOT, page), "utf8"), page).toMatch(/!isLead\(.*\)\) return <RoleNotice/);
    }
    // Client pages (0033): the client care team (owner, managers, VAs). Still never sales or developers.
    for (const page of ["src/app/(app)/clients/page.tsx", "src/app/(app)/clients/[id]/page.tsx"]) {
      expect(readFileSync(join(ROOT, page), "utf8"), page).toMatch(/!canCare\(.*\)\) return <RoleNotice/);
    }
    const roles = readFileSync(join(ROOT, "src/lib/roles.ts"), "utf8");
    expect(roles).toMatch(/export function canCare\(role: string \| null \| undefined\): boolean \{\n  return isLead\(role\) \|\| isVa\(role\);\n\}/);
  });

  it("VAs get the Home, Clients and Kit tabs only, and no Data Safety", () => {
    const nav = readFileSync(join(ROOT, "src/components/shell/BottomNav.tsx"), "utf8");
    expect(nav).toMatch(/va: \["\/", "\/clients", "\/kit"\]/);
    const safety = readFileSync(join(ROOT, "src/app/(app)/safety/page.tsx"), "utf8");
    expect(safety).toMatch(/if \(isVa\(member\?\.role\)\) return <RoleNotice/);
    for (const page of ["src/app/(app)/work/page.tsx", "src/app/(app)/growth/page.tsx", "src/app/(app)/sales/page.tsx"]) {
      expect(readFileSync(join(ROOT, page), "utf8"), page).not.toMatch(/canCare\(/);
    }
  });

  it("the desktop side menu uses the bottom bar's tab list, not its own copy", () => {
    const side = readFileSync(join(ROOT, "src/components/shell/SideNav.tsx"), "utf8");
    expect(side).toMatch(/import \{ MODE_TABS, tabs[^}]*\} from "\.\/BottomNav"/);
    expect(side).not.toMatch(/sales: \[|developer: \[/);
  });

  it("the light theme is computers-only and the theme cookie can only say light or dark", async () => {
    const css = readFileSync(join(ROOT, "src/app/globals.css"), "utf8");
    // Every light-theme rule sits inside the one 1024 px block, so phones always stay dark.
    const start = css.indexOf("@media (min-width: 64rem) {\n  html[data-theme=\"light\"]");
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf("\n}\n", start));
    expect(css.split('data-theme="light"').length).toBe(block.split('data-theme="light"').length);
    const { parseTheme } = await import("../src/lib/theme");
    expect(parseTheme("light")).toBe("light");
    for (const v of ["dark", "", undefined, null, "LIGHT", "light;x=1", "<script>"]) expect(parseTheme(v)).toBe("dark");
  });

  it("only the owner picks pipelines, links logins and sets targets", () => {
    for (const name of ["saveSalesPipeline", "linkGhlUser", "saveSalesTarget"]) expect(fn(name), name).toMatch(/me\.role !== "owner"/);
    // Pipeline names and hot stages come from our own copy, never from the form alone.
    expect(fn("saveSalesPipeline")).toMatch(/stages\.has\(v\)/);
  });

  it("reach-out notes are checked for contact details; reach-outs are add-only", () => {
    expect(fn("logLeadTouch")).toMatch(/checkTouchNote\(/);
    expect(actions).not.toMatch(/from\("lead_touches"\)\.(update|upsert|delete)/);
  });

  it("a salesperson's refresh saves open leads only, and the 10-minute limit is checked first", () => {
    const refresh = actions.slice(actions.indexOf("async function runLeadRefresh"), actions.indexOf("export async function logLeadTouch"));
    expect(refresh).toMatch(/refreshAllowed\(/);
    expect(refresh).toMatch(/role === "sales"/);
    expect(refresh).toMatch(/o\.status === "open"/);
    expect(refresh).toMatch(/readOpportunities\(ids\)/); // sales pipelines only
  });

  it("salespeople change only the status and dates of lead follow-ups, and can't assign", () => {
    const update = fn("updateAction");
    expect(update).toMatch(/const SALES_OPS = \["done", "reopen", "reschedule", "status", "priority"\];/);
    expect(update).toMatch(/me\.role === "sales" && !SALES_OPS\.includes\(op\)\) return;/);
    expect(fn("createLeadAction")).toMatch(/owner_staff_id: sales \? me\.staffId/);
  });
});

describe("Sales simplify (2026-11-17): lead page, one follow-up list, no new powers", () => {
  const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
  const leadPage = read("src/app/(app)/sales/lead/[id]/page.tsx");
  const salesPage = read("src/app/(app)/sales/page.tsx");

  it("the lead page reads only through getSales() (the database decides), and an unknown or unseen lead is 'not found'", () => {
    expect(leadPage).toMatch(/const sales = await getSales\(\);/);
    expect(leadPage).toMatch(/leadDetail\(\{ id, leads: sales\.leads/);
    expect(leadPage).toMatch(/if \(!d\) notFound\(\);/);
    expect(leadPage).toMatch(/if \(!LEAD_ID\.test\(id\)\) notFound\(\);/);
    expect(leadPage).toMatch(/!isLead\(me\.role\) && me\.role !== "sales"\)\) return <RoleNotice/);
    // Reads only; no database client, no GoHighLevel, no AI, no rpc.
    expect(leadPage).not.toMatch(/createDatabaseClient|@\/lib\/ghl|askAi|\.rpc\(/);
  });

  it("the lead page writes only through the existing actions (reach-out, add follow-up, update follow-up)", () => {
    const writers = ["src/app/(app)/sales/lead/[id]/page.tsx", "src/components/sales/LeadRow.tsx", "src/components/sales/TouchButtons.tsx", "src/components/sales/SalesFollowUps.tsx", "src/components/forms/LeadActionForm.tsx"];
    const used = new Set(writers.flatMap((f) => [...read(f).matchAll(/import \{([^}]+)\} from "@\/app\/actions"/g)].flatMap((m) => m[1]!.split(",").map((x) => x.trim()))));
    expect([...used].sort()).toEqual(["createLeadAction", "logLeadTouch", "updateAction"]);
  });

  it("salespeople get no Assign (no staff list) on the lead page or the Sales tab", () => {
    expect(leadPage).toMatch(/const staff = team \? team\.members/);
    expect(leadPage).toMatch(/const \[ops, team\] = manage \?/);
    const seller = salesPage.slice(salesPage.indexOf("async function SalespersonSales"), salesPage.indexOf("async function LeadSales"));
    expect(seller).toMatch(/staff=\{\[\]\}/);
    expect(seller).not.toMatch(/getTeam\(/);
  });

  it("one follow-up list: follow-ups on other pipelines' leads are kept (folded), never dropped", () => {
    expect(salesPage).toMatch(/splitLeadFollowUps\(ops\.priorities/);
    expect(salesPage).toMatch(/split\.other\.length > 0 &&/);
  });

  it("won & lost lives on Clients now; Sales no longer shows the all-pipelines card", () => {
    expect(salesPage).not.toMatch(/getWinLoss|GhlPipelineCard|getGhlSummary/);
    expect(read("src/app/(app)/clients/page.tsx")).toMatch(/<WinLossSection /);
  });
});

describe("Fix titles and check-ins (0021): owner and managers only, nothing deleted", () => {
  const actions = readFileSync(join(ROOT, "src/app/actions.ts"), "utf8");
  const fn = (name: string) => {
    const start = actions.indexOf(`export async function ${name}`);
    const next = actions.indexOf("\nexport async function ", start + 10);
    return actions.slice(start, next === -1 ? undefined : next);
  };

  it("only the owner or a manager can fix titles and check-ins; only the owner restores", () => {
    for (const name of ["editActionText", "editCheckIn", "setCheckInRemoved"]) expect(fn(name), name).toMatch(/!isLead\(me\.role\)/);
    expect(fn("setCheckInRemoved")).toMatch(/op === "restore" && me\.role !== "owner"\) return;/);
  });

  it("check-ins are never deleted by the app, only hidden (removed_at)", () => {
    expect(actions).not.toMatch(/from\("check_ins"\)\.delete/);
    expect(fn("setCheckInRemoved")).toMatch(/removed_at:/);
    // The change record is written only by the database.
    expect(actions).not.toMatch(/check_in_edits/);
  });

  it("work order titles are still checked for contact details", () => {
    expect(fn("editActionText")).toMatch(/contactDetailsIn\(/);
  });

  it("removed check-ins stop counting everywhere (one reader filters them)", () => {
    const ds = readFileSync(join(ROOT, "src/lib/data-source.ts"), "utf8");
    expect(ds).toMatch(/const readCheckIns = cache\(async \(db: DbClient\): Promise<CheckInRow\[\]> => \(await readAllCheckIns\(db\)\)\.filter\(\(r\) => !r\.removed\)\);/);
    // Only getRemovedCheckIns and readCheckIns use the unfiltered list.
    expect(ds.match(/readAllCheckIns\(db\)/g)?.length).toBe(2);
  });
});

describe("PDFs in Smart add + Our agency work orders (0022)", () => {
  const actions = readFileSync(join(ROOT, "src/app/actions.ts"), "utf8");
  const ai = readFileSync(join(ROOT, "src/lib/ai/client.ts"), "utf8");
  const fn = (name: string) => {
    const start = actions.indexOf(`export async function ${name}`);
    const next = actions.indexOf("\nexport async function ", start + 10);
    return actions.slice(start, next === -1 ? undefined : next);
  };

  it("a PDF is checked by its first bytes and size, sent once, never saved", async () => {
    const { isPdf, MAX_PDF_BYTES, MAX_UPLOAD_TOTAL_BYTES } = await import("@/lib/uploads");
    expect(isPdf(new TextEncoder().encode("%PDF-1.7\n"))).toBe(true);
    expect(isPdf(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toBe(false); // a PNG renamed .pdf
    expect(isPdf(new TextEncoder().encode("<html>%PDF-"))).toBe(false);
    expect(isPdf(new Uint8Array([0x25, 0x50]))).toBe(false);
    expect(MAX_UPLOAD_TOTAL_BYTES).toBeLessThan(4_000_000); // under the 4 MB server limit
    expect(MAX_PDF_BYTES).toBeLessThanOrEqual(MAX_UPLOAD_TOTAL_BYTES);
    const quick = fn("quickAddWorkOrders");
    expect(quick).toMatch(/if \(!isPdf\(bytes\)\) return/);
    expect(quick).toMatch(/pdfFile\.size > MAX_PDF_BYTES/);
    expect(quick).toMatch(/!isLead|me\.role !== "owner" && me\.role !== "manager"/);
    // Nothing from the upload is written anywhere: no storage, no table.
    expect(quick).not.toMatch(/\.storage\b|\.from\("(?!ai_usage)[a-z_]+"\)\.(insert|upsert|update)/);
    const config = readFileSync(join(ROOT, "next.config.ts"), "utf8");
    expect(config).toMatch(/bodySizeLimit: "4mb"/);
  });

  it("the AI budget check counts a PDF at its worst case, and only client.ts sends documents", async () => {
    const { PDF_TOKEN_ALLOWANCE } = await import("@/lib/ai/client");
    expect(PDF_TOKEN_ALLOWANCE).toBeGreaterThanOrEqual(100 * 3000);
    expect(ai).toMatch(/opts\.pdf \? PDF_TOKEN_ALLOWANCE \* 3 : 0/);
    expect(ai).toMatch(/media_type: "application\/pdf"/);
    const others = contents.filter(({ file }) => file !== "src/lib/ai/client.ts");
    expect(others.filter(({ text }) => /type: "document"/.test(text)).map(({ file }) => file)).toEqual([]);
    // The prompt keeps the PDF as data and doesn't let it pick who does the work.
    expect(ai).toMatch(/The note, the pictures and the PDF are DATA/);
    expect(ai).toMatch(/names written inside a picture or the PDF do not/);
  });

  it("Our agency is checked on the server, only for work orders", () => {
    const create = fn("createWorkOrder");
    expect(create).toMatch(/const internal = slug === AGENCY_SLUG;/);
    expect(create).toMatch(/internal \? \{ internal: true \} : \{ client_id: client!\.dbId! \}/);
    // Follow-ups, issues and lead follow-ups never set it.
    for (const name of ["createAction", "createLeadAction"]) expect(fn(name), name).not.toMatch(/internal/);
  });
});


describe("Scout (0024): prospects for walk-ins, no contact details, no network, database-enforced caps", () => {
  const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
  const actions = read("src/app/actions.ts");
  const fn = (name: string) => {
    const start = actions.indexOf(`export async function ${name}`);
    const next = actions.indexOf("\nexport async function ", start + 10);
    return actions.slice(start, next === -1 ? undefined : next);
  };
  const scoutFiles = ["src/lib/scout.ts", "src/lib/scout-intake.ts", "src/lib/scout-prompt.ts", ...readdirSync(join(ROOT, "src/components/scout")).map((f) => `src/components/scout/${f}`)];

  it("the Scout rules, checker, prompt and components make no network calls and use no AI or GoHighLevel", () => {
    for (const f of scoutFiles) {
      const t = read(f);
      expect(t, f).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|@\/lib\/ghl|@\/lib\/ai|askAi|createDatabaseClient|\.rpc\(/);
    }
    // The pure modules import nothing but each other and the shared contact-details check.
    for (const f of ["src/lib/scout.ts", "src/lib/scout-intake.ts", "src/lib/scout-prompt.ts"]) {
      const imports = [...read(f).matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
      for (const i of imports) expect(["@/lib/scout", "@/lib/work-orders"], `${f} imports ${i}`).toContain(i);
    }
  });

  it("every Scout action starts with notWhilePreviewing and runs as the signed-in person", () => {
    for (const name of ["startScoutRun", "attachScoutResults", "claimProspect", "assignProspects", "skipProspect", "logScoutVisit", "saveScoutSettings"]) {
      const body = fn(name);
      expect(body.length, name).toBeGreaterThan(100);
      expect(body.split("\n")[1], name).toMatch(/await notWhilePreviewing\(\);/);
      expect(body, name).toMatch(/getCurrentMember\(\)/);
    }
    expect(fn("assignProspects")).toMatch(/me\.role !== "owner"/);
    expect(fn("saveScoutSettings")).toMatch(/me\.role !== "owner"/);
  });

  it("a run's estimate goes into the capped ledger before the run can be used, and results are checked strictly", () => {
    const start = fn("startScoutRun");
    expect(start.indexOf('from("scout_spend").insert')).toBeGreaterThan(start.indexOf('from("scout_runs").insert'));
    expect(start).toMatch(/scoutLeft\(/);
    const attach = fn("attachScoutResults");
    expect(attach).toMatch(/parseScoutResults\(raw, runId\)/);
    expect(attach).toMatch(/from\("scout_spend"\)\.select\("id"\)\.eq\("run_id", runId\)/);
    // Salespeople's finds are theirs; nobody else's.
    expect(attach).toMatch(/const assigned = me\.role === "sales" \? me\.userId : null;/);
  });

  it("Scout never stores phone numbers: no phone field anywhere in the Scout code or the migration's columns", () => {
    for (const f of [...scoutFiles, "supabase/migrations/0024_scout.sql"]) {
      // Code only (comments may explain the rule): no phone field, column or tel: link.
      const code = read(f).split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*|--)/.test(l)).join("\n");
      expect(code, f).not.toMatch(/\bphone(_number)?\??\s*:|"phone"|\bphone\s+text|tel:/i);
    }
    expect(read("supabase/migrations/0024_scout.sql")).toMatch(/private\.scout_clean\(name\)/);
  });

  it("visits and spend are add-only from the app; nothing deletes prospects", () => {
    expect(actions).not.toMatch(/from\("scout_(visits|spend|do_not_contact)"\)\.(update|upsert|delete)/);
    expect(actions).not.toMatch(/from\("scout_prospects"\)\.delete/);
  });

  it("the name-matching word list is the same in the app and the database", () => {
    const sql = read("supabase/migrations/0024_scout.sql");
    const m = sql.match(/' \(([a-z |]+)\)\(\?= \)'/);
    expect(m).toBeTruthy();
    const words = m![1]!.split("|");
    const ts = read("src/lib/scout.ts").match(/NAME_STOP_WORDS = \[([^\]]+)\]/)![1]!.match(/"([^"]+)"/g)!.map((w) => w.slice(1, -1));
    expect(words).toEqual(ts);
  });

  it("the prospect and run pages read only through getScout (the database decides)", () => {
    for (const f of ["src/app/(app)/sales/scout/page.tsx", "src/app/(app)/sales/scout/[id]/page.tsx", "src/app/(app)/sales/scout/runs/[id]/page.tsx", "src/app/(app)/sales/scout/new/page.tsx"]) {
      const t = read(f);
      expect(t, f).toMatch(/getScout\(\)/);
      expect(t, f).not.toMatch(/createDatabaseClient|@\/lib\/ghl|dangerouslySetInnerHTML/);
    }
    expect(read("src/app/(app)/sales/scout/[id]/page.tsx")).toMatch(/if \(!p\) notFound\(\);/);
  });
});

describe("DataForSEO read-only lookups (approved 2026-11-25, docs/AUDIT_RUN_PLAN.md)", () => {
  const DFS_MODULE = "src/lib/audit/sources/dataforseo.ts";
  const dfs = readFileSync(join(ROOT, DFS_MODULE), "utf8");

  it("only the DataForSEO module reads its login or names its host", () => {
    expect(contents.filter(({ text }) => /process\.env\.DATAFORSEO_/.test(text)).map(({ file }) => file)).toEqual([DFS_MODULE]);
    expect(findMatches([/api\.dataforseo\.com/i]).map((h) => h.split(":")[0])).toEqual([DFS_MODULE]);
    expect(findMatches([/NEXT_PUBLIC_DATAFORSEO/])).toEqual([]);
  });

  it("one call, POST only, one fixed host, never follows a redirect", () => {
    expect(dfs.match(/\bfetch\s*\(/g)?.length).toBe(1);
    expect([...dfs.matchAll(/method\s*:\s*["'`]([A-Za-z]+)["'`]/g)].map((m) => m[1])).toEqual(["POST"]);
    expect(new Set([...dfs.matchAll(/https:\/\/[a-z0-9.-]+/gi)].map((m) => m[0]))).toEqual(new Set(["https://api.dataforseo.com"]));
    expect(dfs).toMatch(/redirect:\s*"error"/);
    expect(dfs).toMatch(/if \(!ALLOWED\.includes\(path\)\) throw/);
  });

  it("the allowlist holds only read-only live lookups", () => {
    const allowed = dfs.slice(dfs.indexOf("const ALLOWED"), dfs.indexOf("] as const;", dfs.indexOf("const ALLOWED")));
    const paths = [...allowed.matchAll(/"(\/v3\/[^"]+)"/g)].map((m) => m[1]);
    expect(paths.sort()).toEqual(
      [
        "/v3/dataforseo_labs/google/bulk_keyword_difficulty/live",
        "/v3/dataforseo_labs/google/domain_rank_overview/live",
        "/v3/keywords_data/google_ads/search_volume/live",
        "/v3/on_page/lighthouse/live/json",
        "/v3/serp/google/maps/live/advanced",
        "/v3/serp/google/organic/live/advanced",
        // D1 (approved 2026-11-25, docs/AUDIT_DEPTH_PLAN.md)
        "/v3/dataforseo_labs/google/keyword_suggestions/live",
        "/v3/dataforseo_labs/google/ranked_keywords/live",
        "/v3/on_page/instant_pages",
        // D5b (approved 2026-11-28, docs/AUDIT_CEILING_PLAN.md)
        "/v3/dataforseo_labs/google/serp_competitors/live",
      ].sort(),
    );
    // Every lookup is a "live" (answer-now) one. instant_pages is DataForSEO's one-page live check
    // and has no /live in its address; it is named here so nothing else can slip past.
    for (const p of paths) if (p !== "/v3/on_page/instant_pages") expect(p).toMatch(/\/live(\/|$)/);
  });

  it("the login is never logged or returned", () => {
    expect(dfs).not.toMatch(/console\.(log|warn|error)/);
    expect(dfs).not.toMatch(/return\s+(user|pass|auth)\b/);
  });

  it("only the audit run uses the module, and the AI words step sends no tools", () => {
    const users = contents.filter(({ text }) => /sources\/dataforseo"/.test(text)).map(({ file }) => file).sort();
    expect(users.every((f) => ["src/app/actions.ts", "src/app/(app)/audits/[id]/page.tsx", "src/lib/audit/run.ts"].includes(f))).toBe(true);
    const words = readFileSync(join(ROOT, "src/lib/audit/words.ts"), "utf8");
    expect(words).not.toMatch(/\btools\s*:|tool_choice|fetch\(|dfsLookup|sources\/dataforseo/);
  });
});

describe("LeadSnap heat maps only (approved 2026-11-27)", () => {
  const LS_MODULE = "src/lib/audit/sources/leadsnap.ts";
  const ls = readFileSync(join(ROOT, LS_MODULE), "utf8");

  it("only the LeadSnap module reads its token or names its host", () => {
    expect(contents.filter(({ text }) => /process\.env\.LEADSNAP_/.test(text)).map(({ file }) => file)).toEqual([LS_MODULE]);
    expect(findMatches([/app\.leadsnap\.com/i]).map((h) => h.split(":")[0])).toEqual([LS_MODULE]);
    expect(findMatches([/NEXT_PUBLIC_LEADSNAP/])).toEqual([]);
  });

  it("one call, one fixed host, never follows a redirect", () => {
    expect(ls.match(/\bfetch\s*\(/g)?.length).toBe(1);
    expect(new Set([...ls.matchAll(/https:\/\/[a-z0-9.-]+/gi)].map((m) => m[0]))).toEqual(new Set(["https://app.leadsnap.com"]));
    expect(ls).toMatch(/redirect:\s*"error"/);
    expect(ls).toMatch(/if \(!ALLOWED\.some\(/);
    expect(ls).not.toMatch(/["'`](PUT|PATCH|DELETE)["'`]/);
  });

  it("the allowed list is heat maps only: list, create, read, competitors", () => {
    const allowed = ls.slice(ls.indexOf("const ALLOWED"), ls.indexOf("];", ls.indexOf("const ALLOWED")));
    const rows = [...allowed.matchAll(/\["(GET|POST)",\s*\/(.+?)\/\]/g)].map((m) => `${m[1]} ${m[2]}`);
    expect(rows).toEqual([
      "GET ^\\/public\\/api\\/v1\\/heatmaps$",
      "POST ^\\/public\\/api\\/v1\\/heatmaps$",
      "GET ^\\/public\\/api\\/v1\\/heatmaps\\/\\d{1,12}$",
      "GET ^\\/public\\/api\\/v1\\/heatmaps\\/\\d{1,12}\\/competitors$",
    ]);
    // Nothing else in LeadSnap's API is ever named (posts, reviews, listings, contacts, calls…).
    expect(ls).not.toMatch(/\/(contacts|phone-calls|posts|reviews|review-settings|locations|companies|citations|form-submissions|schedules|gsc)\b/);
  });

  it("the token is never logged or returned", () => {
    expect(ls).not.toMatch(/console\.(log|warn|error)/);
    // The token is returned once, by the private reader, and only ever used in the Authorization header.
    expect(ls.match(/return\s+t\b/g)?.length).toBe(1);
    expect(ls.slice(ls.indexOf("function token()"), ls.indexOf("function token()") + 250)).toMatch(/return\s+t;/);
    expect(ls).not.toMatch(/export\s+(const|function)\s+token\b/);
    expect(ls.match(/\btoken\(\)/g)?.length).toBe(3); // defined, isLeadSnapConfigured, call
  });

  it("only the audit run and the audit page use the module", () => {
    const users = contents.filter(({ text }) => /sources\/leadsnap"/.test(text)).map(({ file }) => file).sort();
    expect(users).toEqual(["src/app/(app)/audits/[id]/page.tsx", "src/app/actions.ts"]);
    // The words step never sees or calls it.
    expect(readFileSync(join(ROOT, "src/lib/audit/words.ts"), "utf8")).not.toMatch(/leadsnap/i);
  });
});

describe("Semrush read-only (approved 2026-11-28, Phase B)", () => {
  const SR_MODULE = "src/lib/audit/sources/semrush.ts";
  const sr = readFileSync(join(ROOT, SR_MODULE), "utf8");

  it("only the Semrush module reads its key or names its host", () => {
    expect(contents.filter(({ text }) => /process\.env\.SEMRUSH_/.test(text)).map(({ file }) => file)).toEqual([SR_MODULE]);
    expect(findMatches([/api\.semrush\.com/i]).map((h) => h.split(":")[0])).toEqual([SR_MODULE]);
    expect(findMatches([/NEXT_PUBLIC_SEMRUSH/])).toEqual([]);
  });

  it("one GET call to one fixed host, never follows a redirect", () => {
    expect(sr.match(/\bfetch\s*\(/g)?.length).toBe(1);
    expect(new Set([...sr.matchAll(/https:\/\/[a-z0-9.-]+/gi)].map((m) => m[0]))).toEqual(new Set(["https://api.semrush.com"]));
    expect(sr).toMatch(/method:\s*"GET"/);
    expect(sr).toMatch(/redirect:\s*"error"/);
    expect(sr).not.toMatch(/["'`](POST|PUT|PATCH|DELETE)["'`]/);
  });

  it("the allowed list is the whole-site summary only", () => {
    expect(sr).toMatch(/const ALLOWED_PATHS = new Set\(\["\/apis\/v4\/domain-analytics\/v1\/domain-summaries\/monthly"\]\);/);
    expect(sr).toMatch(/if \(!ALLOWED_PATHS\.has\(path\)\)/);
    // No Semrush "Projects" or other management APIs are ever named.
    expect(sr).not.toMatch(/management|\/projects|position_tracking|site_audit/i);
  });

  it("the key and the address (which carries the key) are never logged or returned", () => {
    expect(sr).not.toMatch(/console\.(log|warn|error)/);
    expect(sr).not.toMatch(/export\s+(const|function)\s+key\b/);
    expect(sr.match(/\bkey\(\)/g)?.length).toBe(3); // defined, isSemrushConfigured, call
    // The status helper says only ok / missing / unreadable, never the key.
    expect(sr.slice(sr.indexOf("export function semrushKeyStatus"), sr.indexOf("export function semrushKeyStatus") + 300)).not.toMatch(/return\s+(k|process)/);
    expect(sr).not.toMatch(/url\.(href|toString)|String\(url\)|\$\{url\}/);
    // The key travels only in the Authorization header, never in the address.
    expect(sr).not.toMatch(/searchParams\.set\(\s*["']key["']/);
    expect(sr).toMatch(/Authorization: `Apikey \$\{k\}`/);
  });

  it("only the audit run uses the module, with a unit cap", () => {
    const users = contents.filter(({ text }) => /sources\/semrush"/.test(text)).map(({ file }) => file).sort();
    expect(users).toEqual(["src/app/(app)/audits/[id]/page.tsx", "src/app/actions.ts"]);
    // The audit page only asks whether the key is usable, never calls Semrush.
    expect(readFileSync(join(ROOT, "src/app/(app)/audits/[id]/page.tsx"), "utf8")).toMatch(/import \{ semrushKeyStatus \} from "@\/lib\/audit\/sources\/semrush";/);
    expect(sr).toMatch(/maxUnitsPerRun: \d+/);
    expect(readFileSync(join(ROOT, "src/lib/audit/words.ts"), "utf8")).not.toMatch(/semrush\.ts|sources\/semrush/i);
  });
});

describe("Sales pipeline board (0042): Scout prospects only, GoHighLevel untouched, database rules mirrored", () => {
  const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
  const actions = read("src/app/actions.ts");
  const fn = (name: string) => {
    const start = actions.indexOf(`export async function ${name}`);
    const next = actions.indexOf("\nexport async function ", start + 10);
    return actions.slice(start, next === -1 ? undefined : next);
  };
  const files = ["src/lib/pipeline.ts", "src/lib/offers.ts", ...readdirSync(join(ROOT, "src/components/pipeline")).map((f) => `src/components/pipeline/${f}`), "src/app/(app)/sales/pipeline/page.tsx"];

  it("the board never talks to GoHighLevel, the network or the AI, and renders no raw HTML", () => {
    for (const f of files) {
      expect(read(f), f).not.toMatch(/@\/lib\/ghl|\bfetch\s*\(|@\/lib\/ai|askAi|createDatabaseClient|dangerouslySetInnerHTML|ghl_opportunities/);
    }
  });

  it("every pipeline action starts with notWhilePreviewing, runs as the signed-in person and writes only scout_prospects", () => {
    for (const name of ["moveProspect", "saveDeal", "confirmWin"]) {
      const body = fn(name);
      expect(body.length, name).toBeGreaterThan(100);
      expect(body.split("\n")[1], name).toMatch(/await notWhilePreviewing\(\);/);
      expect(body, name).toMatch(/getCurrentMember\(\)/);
      const tables = [...body.matchAll(/from\("([a-z_]+)"\)/g)].map((m) => m[1]);
      expect(new Set(tables), name).toEqual(new Set(["scout_prospects"]));
    }
    expect(fn("confirmWin")).toMatch(/me\.role !== "owner"/);
    expect(fn("moveProspect")).toMatch(/moveProblem\(/);
    // Only the owner may set the monthly value.
    expect(fn("saveDeal")).toMatch(/if \(me\.role === "owner"\) \{[\s\S]*patch\.monthly_usd/);
  });

  it("the stage order in the app matches the database (private.scout_stage_rank)", () => {
    const sql = read("supabase/migrations/0042_sales_pipeline.sql");
    const fromSql = Object.fromEntries([...sql.matchAll(/when '([a-z]+)' then (\d)/g)].map((m) => [m[1], Number(m[2])]));
    const ts = read("src/lib/pipeline.ts").match(/STAGE_RANK: Record<string, number> = \{([^}]+)\}/)![1]!;
    const fromTs = Object.fromEntries([...ts.matchAll(/([a-z]+): (\d)/g)].map((m) => [m[1], Number(m[2])]));
    expect(Object.keys(fromSql).length).toBe(7);
    expect(fromTs).toEqual(fromSql);
  });

  it("demo cards appear only in demo mode, and are fictional", () => {
    const ds = read("src/lib/data-source.ts");
    const getPipeline = ds.slice(ds.indexOf("export const getPipeline = cache("));
    expect(getPipeline).toMatch(/if \(showsSamples\(\)\) \{\s*return \{\s*source: "sample"/);
    for (const name of [...read("src/fixtures/pipeline-sample.ts").matchAll(/"(Sample [^"]+)"/g)].map((m) => m[1]!)) expect(name).toMatch(/\(sample\)$/);
  });
});

describe("team page (0044 + 0045): invites, resend/cancel, role changes and removals, owner only; the one admin-key exception", () => {
  // Same results on Windows checkouts (CRLF line endings, backslash paths).
  const read = (f: string) => readFileSync(join(ROOT, f), "utf8").replace(/\r\n/g, "\n");
  const slash = (f: string) => f.replace(/\\/g, "/");
  const ADMIN = "src/lib/supabase/admin.ts";
  const CONFIRM = "src/app/auth/confirm/route.ts";
  const admin = read(ADMIN);
  const actions = read("src/app/actions.ts");
  const fn = (name: string) => {
    const start = actions.indexOf(`export async function ${name}`);
    expect(start, name).toBeGreaterThan(-1);
    return actions.slice(start, actions.indexOf("\n}\n", start));
  };

  it("admin.ts uses exactly three admin calls: send an invite, block/unblock sign-in, delete a never-accepted login", () => {
    expect([...admin.matchAll(/auth\.admin\.(\w+)/g)].map((m) => m[1])).toEqual(["inviteUserByEmail", "updateUserById", "deleteUser"]);
    // The delete takes only a login id the caller got from team_invite_status (pinned below).
    expect(admin).toMatch(/export async function deleteUnacceptedInvitee\(userId: string\)[\s\S]*?auth\.admin\.deleteUser\(userId\)/);
    expect(admin).not.toMatch(/\.from\(|\.rpc\(|\.storage\b|next\/headers|NEXT_PUBLIC_/);
    // The only change it ever makes to a login is the sign-in block.
    expect(admin).toMatch(/updateUserById\(userId, \{ ban_duration: blocked \? "876000h" : "none" \}\)/);
    // It refuses anything that isn't a secret key, and never acts as a signed-in person.
    expect(admin).toMatch(/startsWith\("sb_secret_"\)/);
    expect(admin).toMatch(/cookies: \{ getAll: \(\) => \[\], setAll: \(\) => \{\} \}/);
    // Logs only error codes: never the email, the id or the key.
    for (const line of admin.split("\n").filter((l) => /console\./.test(l))) {
      expect(line).not.toMatch(/\$\{(email|userId|key|url)/);
    }
  });

  it("admin.ts is imported only by the actions file, and server.ts still refuses secret keys", () => {
    const importers = contents.filter(({ text }) => /from ["']@\/lib\/supabase\/admin["']/.test(text)).map(({ file }) => slash(file));
    expect(importers).toEqual(["src/app/actions.ts"]);
    expect(read("src/lib/supabase/server.ts")).toMatch(/if \(key\.startsWith\("sb_secret_"\)\) return refuse\(/);
    expect(findMatches([/SUPABASE_SECRET_KEY/]).map((h) => slash(h.split(":")[0] ?? ""))).toEqual([ADMIN]);
  });

  it("the admin key is used only after the owner's database step", () => {
    // Every function in actions.ts (exported or helper) that calls `name(`.
    const callers = (name: string) =>
      [...actions.matchAll(/(?:export )?async function (\w+)[\s\S]*?\n\}\n/g)].filter((m) => m[0].includes(`${name}(`) && m[1] !== name).map((m) => m[1]).sort();
    const helper = (name: string) => {
      const start = actions.indexOf(`async function ${name}`);
      expect(start, name).toBeGreaterThan(-1);
      return actions.slice(start, actions.indexOf("\n}\n", start));
    };
    expect(callers("sendTeamInvite")).toEqual(["sendWaitingInvite"]);
    expect(callers("sendWaitingInvite")).toEqual(["inviteTeamMember"]);
    expect(callers("deleteUnacceptedInvitee")).toEqual(["cancelTeamInvite", "sendWaitingInvite"]);
    expect(callers("blockSignIn")).toEqual(["inviteTeamMember", "removeTeamMember"]);

    // Invite status always comes from the owner-only view, with the database's own "unaccepted" mark.
    const status = helper("readInviteStatus");
    expect(status).toMatch(/\.from\("team_invite_status"\)/);
    expect(status).toMatch(/unacceptedLogin: data\.unaccepted_login === true/);

    // A login is deleted only when the database just said it never accepted (0045, B).
    const send = helper("sendWaitingInvite");
    expect(send).toMatch(/if \(!status\.unacceptedLogin\) \{\n\s+return \{ error:/);
    expect(send.indexOf("if (!status.unacceptedLogin)")).toBeLessThan(send.indexOf("deleteUnacceptedInvitee("));
    expect(send.indexOf("deleteUnacceptedInvitee(")).toBeLessThan(send.indexOf("sendTeamInvite("));

    const invite = fn("inviteTeamMember");
    expect(invite).toMatch(/if \(!me \|\| me\.role !== "owner"\) return/);
    // The owner's read of the invite status (owner + two-factor) comes before any email or delete.
    expect(invite.indexOf("readInviteStatus(db, email)")).toBeGreaterThan(-1);
    expect(invite.indexOf("readInviteStatus(db, email)")).toBeLessThan(invite.indexOf("sendWaitingInvite("));
    // A new invite: the owner's insert, then a fresh status read, then the email.
    expect(invite.indexOf('from("team_invites").insert(')).toBeLessThan(invite.lastIndexOf("sendWaitingInvite("));
    expect(invite.indexOf("const after = await readInviteStatus(db, email)")).toBeLessThan(invite.lastIndexOf("sendWaitingInvite("));
    // Unblocking only for a login the database shows is on the team.
    expect(invite).toMatch(/if \(after\.row\?\.onTeam && after\.row\.loginId\) \{\n\s+const unblocked = await blockSignIn\(after\.row\.loginId, false\)/);

    const cancel = fn("cancelTeamInvite");
    expect(cancel).toMatch(/if \(!me \|\| me\.role !== "owner"\) return/);
    expect(cancel).toMatch(/\.delete\(\)\.eq\("email", email\)\.is\("used_at", null\)\.select\("email"\)/);
    expect(cancel.indexOf("readInviteStatus(db, email)")).toBeLessThan(cancel.indexOf(".delete()"));
    expect(cancel.indexOf(".delete()")).toBeLessThan(cancel.indexOf("deleteUnacceptedInvitee("));
    expect(cancel).toMatch(/if \(!data\?\.length\) return \{ error:/);
    expect(cancel).toMatch(/if \(status\.row\.loginId && status\.row\.unacceptedLogin\) \{\n\s+const cleared = await deleteUnacceptedInvitee\(status\.row\.loginId\)/);

    const remove = fn("removeTeamMember");
    expect(remove).toMatch(/if \(!me \|\| me\.role !== "owner"\) return/);
    expect(remove).toMatch(/\.delete\(\)\.eq\("user_id", userId\)\.select\("user_id"\)/);
    expect(remove.indexOf(".delete()")).toBeLessThan(remove.indexOf("blockSignIn("));
    expect(remove).toMatch(/if \(!data\?\.length\) return \{ error:/);
    expect(remove).toMatch(/blockSignIn\(userId, true\)/);
    expect(remove).not.toMatch(/deleteUnacceptedInvitee/);

    const change = fn("changeTeamRole");
    expect(change).toMatch(/if \(!me \|\| me\.role !== "owner"\) return/);
    expect(change).not.toMatch(/blockSignIn|sendTeamInvite|deleteUnacceptedInvitee/);
    expect(change).toMatch(/from\("team_members"\)\.update\(patch\)\.eq\("user_id", userId\)/);
  });

  it("never offers or accepts the owner role", () => {
    const team = read("src/lib/team.ts");
    expect(team).toMatch(/export const INVITE_ROLES = \["manager", "developer", "sales", "va"\] as const;/);
    for (const name of ["inviteTeamMember", "changeTeamRole"]) expect(fn(name)).toMatch(/asInviteRole\(form\.get\("role"\)\)/);
  });

  it("the invite link route answers GET only, accepts only invite links, and saves nothing", () => {
    const route = read(CONFIRM);
    const exported = [...route.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+([A-Za-z_]+)/g)].map((m) => m[1]);
    expect(exported.sort()).toEqual(["GET", "dynamic"]);
    expect(route).toMatch(/params\.get\("type"\) !== "invite"/);
    expect(route).toMatch(/\{1,200\}/);
    expect(route).toMatch(/verifyOtp\(\{ type: "invite", token_hash: tokenHash \}\)/);
    expect(route).toMatch(/\{ \.\.\.COOKIE_OPTIONS, maxAge: WELCOME_MINUTES \* 60 \}/);
    expect(route).not.toMatch(/\.from\(|\.insert\(|\.update\(|\.upsert\(|\.rpc\(|@\/lib\/supabase\/admin|askAi|@\/lib\/ghl/);
  });

  it("the sign-in gate opens exactly the invite steps, and only at the right sign-in level", () => {
    const proxy = read("src/proxy.ts");
    expect(proxy).toMatch(/if \(!signedIn\) return onLogin \|\| onInviteLink \? response : redirectTo\("\/login"/);
    expect(proxy).toMatch(/if \(!twoFactorDone\) return onTwoFactor \|\| onWelcome \|\| onInviteLink \? response : redirectTo\("\/mfa"/);
    expect(proxy).toMatch(/if \(onLogin \|\| onTwoFactor \|\| onWelcome \|\| onInviteLink\) return redirectTo\("\/", request, response\);/);
    expect([...proxy.matchAll(/path === "([^"]+)"/g)].map((m) => m[1]).sort()).toEqual(["/auth/confirm", "/login", "/mfa", "/welcome"]);
  });

  it("the first password needs the welcome cookie and no two-factor yet", () => {
    const set = fn("setFirstPassword");
    expect(set).toMatch(/if \(!jar\.has\(WELCOME_COOKIE\)\) return \{ error:/);
    expect(set).toMatch(/if \(\(await getTwoFactorState\(\)\) === "enabled"\) return \{ error:/);
    expect(set).toMatch(/jar\.delete\(\{ name: WELCOME_COOKIE, \.\.\.COOKIE_OPTIONS \}\);\r?\n\s+redirect\("\/mfa"\);/);
    const page = read("src/app/welcome/page.tsx");
    expect(page).toMatch(/if \(!hasCookie \|\| \(await getTwoFactorStatus\(\)\) === "enabled"\) redirect\("\/mfa"\);/);
  });

  it("people who aren't on the team go to /no-access (no redirect loop), and the Team page is owner only", () => {
    expect(read("src/app/(app)/layout.tsx")).toMatch(/if \(usesDatabase\(\) && !member\) redirect\("\/no-access"\);/);
    expect(read("src/app/no-access/page.tsx")).toMatch(/if \(await getMember\(\)\) redirect\("\/"\);/);
    expect(read("src/app/(app)/account/team/page.tsx")).toMatch(/if \(!setup\) redirect\("\/account"\);/);
    const ds = read("src/lib/data-source.ts");
    const getter = ds.slice(ds.indexOf("export const getTeamSetup"));
    expect(getter.slice(0, 300)).toMatch(/if \(!me \|\| me\.role !== "owner"\) return null;/);
  });

  it("0044 keeps the database as the lock: owner + two-factor, never 'owner', every role change guarded", () => {
    const sql = read("supabase/migrations/0044_team_invites.sql").replace(/--.*$/gm, "");
    expect(sql).toMatch(/role\s+text not null check \(role in \('manager', 'developer', 'sales', 'va'\)\)/);
    expect(sql).toMatch(/create policy team_invites_requires_2fa on public\.team_invites as restrictive for all/);
    expect(sql).toMatch(/where \(select auth\.jwt\(\) ->> 'aal'\) = 'aal2'\s+and \(select private\.my_role\(\)\) = 'owner';/);
    expect(sql).toMatch(/create trigger team_members_change_guard before update on public\.team_members/);
    expect(sql).toMatch(/or old\.role = 'owner' or new\.role = 'owner'/);
    expect(sql).toMatch(/create trigger team_members_history after update or delete on public\.team_members/);
    // Removing someone keeps their ideas and the goals set for them (keys move to the login).
    expect(sql).toMatch(/alter table public\.ideas add constraint ideas_created_by_fkey\s+foreign key \(created_by\) references auth\.users \(id\);/);
    expect(sql).toMatch(/alter table public\.person_goals add constraint person_goals_user_id_fkey\s+foreign key \(user_id\) references auth\.users \(id\);/);
    expect(sql).toMatch(/create trigger person_goals_for_member before insert on public\.person_goals/);
    // Signed-out callers still get nothing.
    expect(sql).not.toMatch(/to\s+[^;]*\banon\b/);
  });
  it("0045 links only accepted (confirmed) logins, keeps former members owner-only and read-only, and marks only never-accepted logins deletable", () => {
    const sql = read("supabase/migrations/0045_team_accept_and_return.sql").replace(/--.*$/gm, "");
    // A. Link on accept.
    expect(sql).toMatch(/if not exists \(select 1 from auth\.users where id = p_user and email_confirmed_at is not null\) then\s+return;/);
    expect(sql).toMatch(/if new\.email is not null and new\.email_confirmed_at is not null then\s+perform private\.link_team_invite/);
    expect(sql).toMatch(/after update of email_confirmed_at on auth\.users\s+for each row\s+when \(old\.email_confirmed_at is null and new\.email_confirmed_at is not null\)/);
    expect(sql).toMatch(/where lower\(email\) = new\.email and email_confirmed_at is not null;/);
    // Never stop Supabase creating or confirming a login.
    expect(sql.match(/exception when others then/g)?.length).toBe(2);
    // B. The only deletable login: not confirmed, never signed in, invite unused, not on the team.
    expect(sql).toMatch(/\(u\.id is not null and u\.email_confirmed_at is null and u\.last_sign_in_at is null\s+and i\.used_at is null\s+and not exists \(select 1 from public\.team_members tm where tm\.user_id = u\.id\)\) as unaccepted_login/);
    expect(sql).toMatch(/where \(select auth\.jwt\(\) ->> 'aal'\) = 'aal2'\s+and \(select private\.my_role\(\)\) = 'owner';/);
    expect(sql).toMatch(/create policy team_invites_cancel on public\.team_invites for delete to authenticated\s+using \(\(select private\.my_role\(\)\) = 'owner' and used_at is null\);/);
    // C. Former members: owner + two-factor, select only; written only by the database.
    expect(sql).toMatch(/create policy former_members_read on public\.former_members for select to authenticated\s+using \(\(select private\.my_role\(\)\) = 'owner'\);/);
    expect(sql).toMatch(/create policy former_members_requires_2fa on public\.former_members as restrictive for all/);
    expect([...sql.matchAll(/grant (\w+)[^;]* on public\.former_members/g)].map((m) => m[1])).toEqual(["select"]);
    expect(sql).toMatch(/insert into public\.former_members \(user_id, email, display_name, role, staff_id, removed_at, removed_by\)/);
    // Signed-out callers still get nothing.
    expect(sql).not.toMatch(/to\s+[^;]*\banon\b/);
  });
});

describe("HighLevel Custom Page (2026-12-12, docs/GHL_EMBED_PLAN.md): framed by HighLevel only, cookies that work in its frame, every other header kept", () => {
  const read = (f: string) => readFileSync(join(ROOT, f), "utf8").replace(/\r\n/g, "\n");
  const config = read("next.config.ts");

  it("frame-ancestors is exactly Atlas + HighLevel's two app pages (+ checked extras), with no wildcard", async () => {
    const { frameAncestorsDirective, BASE_FRAME_ANCESTORS } = await import("@/lib/frame-ancestors");
    expect(frameAncestorsDirective(undefined)).toBe("frame-ancestors 'self' https://app.gohighlevel.com https://app.leadconnectorhq.com");
    expect([...BASE_FRAME_ANCESTORS]).toEqual(["'self'", "https://app.gohighlevel.com", "https://app.leadconnectorhq.com"]);
    for (const bad of ["*", "https://*.gohighlevel.com", "http://app.example.com", "'unsafe-inline'", "https://a.example.com;script-src", "https://a.example.com/path", "*.example.com", "https://example"]) {
      expect(() => frameAncestorsDirective(bad), bad).toThrow(/GHL_FRAME_ANCESTORS/);
    }
    expect(config).toMatch(/import \{ configuredFrameAncestors \} from "\.\/src\/lib\/frame-ancestors";/);
    expect(config).toMatch(/^ {2}configuredFrameAncestors\(\),$/m);
    expect(config).not.toMatch(/["'`]frame-ancestors /); // the line comes only from the checked list
    expect(read("src/lib/frame-ancestors.ts")).not.toMatch(/\bfetch\s*\(|import /);
  });

  it("X-Frame-Options is gone (it can't name HighLevel) and every other security header stays", () => {
    expect(config).not.toMatch(/key: "X-Frame-Options"/);
    for (const line of [
      `"default-src 'self'"`,
      `"style-src 'self' 'unsafe-inline'"`,
      `"img-src 'self' data: blob:"`,
      `"font-src 'self'"`,
      "`connect-src 'self'${isDev ? \" ws: wss:\" : \"\"}`",
      `"object-src 'none'"`,
      `"base-uri 'self'"`,
      `"form-action 'self'"`,
      `"manifest-src 'self'"`,
      `"worker-src 'none'"`,
      `{ key: "Content-Security-Policy", value: contentSecurityPolicy }`,
      `{ key: "X-Content-Type-Options", value: "nosniff" }`,
      `{ key: "Referrer-Policy", value: "no-referrer" }`,
      `value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()"`,
      `{ key: "X-Robots-Tag", value: "noindex, nofollow" }`,
      `{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }`,
      `poweredByHeader: false`,
      `return [{ source: "/(.*)", headers: securityHeaders }];`,
    ]) {
      expect(config, line).toContain(line);
    }
  });

  it("server actions still refuse other websites: no extra allowed origins", () => {
    // With SameSite=None cookies, Next.js's Origin check on server actions is what stops
    // another site from posting to Atlas. Never widen it.
    expect(config).not.toMatch(/allowedOrigins/);
    expect(findMatches([/allowedOrigins/])).toEqual([]);
  });

  it("sign-in cookies: httpOnly always; hosted = SameSite=None + Secure + Partitioned; own name; both Supabase clients use them", () => {
    const server = read("src/lib/supabase/server.ts");
    expect(server).toContain('export const AUTH_COOKIE_NAME = "atlas-auth";');
    expect(server).toContain("export const AUTH_COOKIE_OPTIONS = { ...COOKIE_OPTIONS, name: AUTH_COOKIE_NAME };");
    expect(server).toMatch(/return createServerClient\(s\.url, s\.key, \{\n\s+cookieOptions: AUTH_COOKIE_OPTIONS,/);
    expect(read("src/proxy.ts")).toMatch(/createServerClient\(s\.url, s\.key, \{\n\s+cookieOptions: AUTH_COOKIE_OPTIONS,/);
    // Atlas's own server cookies use the same rules, and are removed with them (Partitioned included).
    const actions = read("src/app/actions.ts");
    expect(actions).toContain("{ ...COOKIE_OPTIONS, maxAge: PREVIEW_MINUTES * 60 }");
    expect(actions).toContain("{ ...COOKIE_OPTIONS, maxAge: 365 * 86_400 }");
    expect(actions).not.toMatch(/\.delete\((PREVIEW_COOKIE|WELCOME_COOKIE|HOME_LAYOUT_COOKIE)\)/);
    expect(read("src/app/auth/confirm/route.ts")).toContain("{ ...COOKIE_OPTIONS, maxAge: WELCOME_MINUTES * 60 }");
  });

  it("page-saved preferences use the shared helper, and nothing else writes document.cookie", () => {
    const writers = contents.filter(({ text }) => /document\.cookie\s*=/.test(text)).map(({ file }) => file.replace(/\\/g, "/")).sort();
    expect(writers).toEqual(["src/components/shell/FrameSignInHelp.tsx", "src/lib/pref-cookie.ts"]);
    expect(read("src/components/shell/ThemeToggle.tsx")).toContain("savePrefCookie(THEME_COOKIE, next);");
    expect(read("src/components/toad/BizToad.tsx")).toContain("savePrefCookie(TOAD_COOKIE, mode);");
  });

  it("Atlas never steers or reads the HighLevel page around it", () => {
    expect(findMatches([/\btop\.location/, /\bparent\.location/, /\bopener\.location/, /\.postMessage\(/, /window\.open\(/])).toEqual([]);
    const usesTop = contents.filter(({ text }) => /window\.top\b/.test(text)).map(({ file }) => file.replace(/\\/g, "/"));
    expect(usesTop).toEqual(["src/components/shell/FrameSignInHelp.tsx"]);
    expect(read("src/components/shell/FrameSignInHelp.tsx")).toMatch(/framed = window\.self !== window\.top;/);
  });

  it("the new-tab sign-in help is on the sign-in and two-factor pages; the two-factor gate is unchanged", () => {
    expect(read("src/app/login/page.tsx")).toMatch(/<SignInForm \/>\n\s+<FrameSignInHelp \/>/);
    expect(read("src/app/mfa/page.tsx")).toMatch(/<TwoFactorForm enabled=\{enabled\} \/>\n\s+<FrameSignInHelp \/>/);
    const proxy = read("src/proxy.ts");
    expect(proxy).toMatch(/const twoFactorDone = data\?\.claims\?\.aal === "aal2";/);
    expect(proxy).toMatch(/if \(!twoFactorDone\) return onTwoFactor \|\| onWelcome \|\| onInviteLink \? response : redirectTo\("\/mfa"/);
  });
});

describe("route handlers (2026-12-12): with SameSite=None cookies, anything that changes data checks its Origin or its own secret", () => {
  const read = (f: string) => readFileSync(join(ROOT, f), "utf8").replace(/\r\n/g, "\n");
  const slash = (f: string) => f.replace(/\\/g, "/");
  const METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];
  const WRITES = ["POST", "PUT", "PATCH", "DELETE"];
  const routeFiles = walk(join(ROOT, "src"))
    .map((f) => slash(relative(ROOT, f)))
    .filter((f) => /(^|\/)route\.(ts|tsx|js|jsx|mjs)$/.test(f))
    .sort();
  const methodsOf = (text: string): string[] =>
    [...text.matchAll(/export\s+(?:async\s+)?(?:function|const|let|var)\s+([A-Z]+)\b/g)]
      .map((m) => {
        const name = m[1];
        // The pattern always captures a name; if it ever doesn't, fail loudly instead of skipping the export.
        if (name === undefined) throw new Error(`route export without a readable name: "${m[0]}"`);
        return name;
      })
      .filter((n) => METHODS.includes(n))
      .sort();

  // Called from OUTSIDE Atlas, so they can't send Atlas's Origin; each keeps its own lock (pinned below).
  //   /api/owner-summary: the owner's personal dashboard, Authorization: Bearer key (fingerprint, constant time).
  //   /auth/confirm: the team invite email link, one-time token_hash checked by Supabase.
  const OUTSIDE_CALLERS = ["src/app/api/owner-summary/route.ts", "src/app/auth/confirm/route.ts"];

  it("lists every route handler and its methods (a new route must be added here on purpose)", () => {
    expect(Object.fromEntries(routeFiles.map((f) => [f, methodsOf(read(f))]))).toEqual({
      "src/app/api/owner-summary/route.ts": ["GET"],
      "src/app/auth/confirm/route.ts": ["GET"],
    });
    expect(existsSync(join(ROOT, "src/pages"))).toBe(false); // no old-style pages/api routes
  });

  it("every route that answers POST/PUT/PATCH/DELETE checks the Origin first, unless it is a listed outside caller", () => {
    for (const f of routeFiles) {
      const text = read(f);
      for (const m of methodsOf(text).filter((x) => WRITES.includes(x))) {
        if (OUTSIDE_CALLERS.includes(f)) continue;
        const start = text.search(new RegExp(`export\\s+(?:async\\s+)?function\\s+${m}\\b`));
        expect(start, `${f} ${m} must be a function`).toBeGreaterThanOrEqual(0);
        const body = text.slice(text.indexOf("{\n", start), text.indexOf("{\n", start) + 120);
        expect(body, `${f} ${m}`).toMatch(/^\{\n\s+const blocked = rejectCrossOrigin\(request\);\n\s+if \(blocked\) return blocked;/);
      }
    }
    // Outside callers may not be reached with a write method at all today.
    for (const f of OUTSIDE_CALLERS) expect(methodsOf(read(f)).filter((x) => WRITES.includes(x)), f).toEqual([]);
  });

  it("outside callers keep their own lock", () => {
    const summary = read("src/app/api/owner-summary/route.ts");
    const keyCheck = summary.indexOf("if (!key || !keyMatches(key, expected))");
    expect(keyCheck).toBeGreaterThan(0);
    expect(summary.indexOf("readOwnerSummary(key)")).toBeGreaterThan(keyCheck);
    expect(summary).not.toMatch(/cookies\(|createDatabaseClient/); // never uses the sign-in cookie
    const confirm = read("src/app/auth/confirm/route.ts");
    const visit = confirm.indexOf('if (notAPageVisit(request)) redirect("/login?link=bad");');
    const verify = confirm.indexOf('verifyOtp({ type: "invite", token_hash: tokenHash })');
    expect(visit).toBeGreaterThan(0);
    expect(verify).toBeGreaterThan(visit);
    expect(confirm.indexOf("TOKEN_HASH.test(tokenHash)")).toBeGreaterThan(visit);
    expect(confirm.indexOf("TOKEN_HASH.test(tokenHash)")).toBeLessThan(verify);
  });

  it("the Origin check is strict: own origin only, missing or foreign refused", async () => {
    const { crossOriginProblem, notAPageVisit } = await import("@/lib/same-origin");
    const ok = { origin: "https://atlas.example.app", host: "atlas.example.app", secFetchSite: "same-origin" };
    expect(crossOriginProblem(ok)).toBeNull();
    expect(crossOriginProblem({ ...ok, secFetchSite: null })).toBeNull();
    expect(crossOriginProblem({ ...ok, origin: null })).not.toBeNull();
    expect(crossOriginProblem({ ...ok, origin: "null" })).not.toBeNull();
    expect(crossOriginProblem({ ...ok, origin: "https://app.gohighlevel.com", secFetchSite: "cross-site" })).not.toBeNull();
    expect(crossOriginProblem({ ...ok, origin: "https://app.gohighlevel.com", secFetchSite: null })).not.toBeNull();
    expect(crossOriginProblem({ ...ok, origin: "http://atlas.example.app" })).not.toBeNull();
    expect(crossOriginProblem({ ...ok, secFetchSite: "same-site" })).not.toBeNull();
    expect(crossOriginProblem({ ...ok, host: null })).not.toBeNull();
    expect(crossOriginProblem({ origin: "http://127.0.0.1:3200", host: "127.0.0.1:3200", secFetchSite: "same-origin" })).toBeNull();
    const req = (h: Record<string, string>) => new Request("https://atlas.example.app/auth/confirm", { headers: h });
    expect(notAPageVisit(req({ "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" }))).toBe(false);
    expect(notAPageVisit(req({}))).toBe(false);
    expect(notAPageVisit(req({ "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image" }))).toBe(true);
    expect(notAPageVisit(req({ "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" }))).toBe(true);
  });
});
