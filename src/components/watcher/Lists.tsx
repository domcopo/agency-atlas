// SEO Watcher: the editing pieces shared by a watched client's page and a tracked target's page
// (owner/managers only; the database checks roles and limits again). Server components.

import { setWatchCompetitor, setWatchKeyword, setWatchMarket, setWatchSchedule } from "@/app/actions";
import { GlassCard } from "@/components/cards/GlassCard";
import { SectionTitle } from "@/components/shell/PageHeader";
import { getWatchAuditChoices, type WatchLive } from "@/lib/data-source";
import { roomNotice } from "@/lib/watch/compute";
import { everyLabel, nextCheckOn, planLiveRound } from "@/lib/watch/live";
import { nyToday, volumesDue } from "@/lib/watch/rounds";
import { RoomLine } from "./Bits";
import { shortDate } from "./Board";
import { AddCityForm, AddCompetitorForm, AddKeywordsForm, EverySelect, ImportAuditForm, RunNowForm } from "./Forms";

const chip = "pressable min-h-9 rounded-lg border border-line px-2.5 text-[11px]";

/** Owner/managers: the three lists, with pause/resume and add forms. `id` = client or target id. */
export async function WatchLists({ watch, clientId, audits = true }: { watch: WatchLive; clientId: string; audits?: boolean }) {
  const s = watch.settings!;
  const choices = audits ? await getWatchAuditChoices() : [];
  const kws = watch.keywords.filter((k) => k.clientId === clientId);
  const mks = watch.markets.filter((m) => m.clientId === clientId);
  const cps = watch.competitors.filter((c) => c.clientId === clientId);
  const used = { kw: kws.filter((k) => k.active).length, mk: mks.filter((m) => m.active).length, cp: cps.filter((c) => c.active).length };
  const notices = [roomNotice("Keywords", used.kw, s.keywordsPerClient), roomNotice("Cities", used.mk, s.marketsPerClient), roomNotice("Competitors", used.cp, s.competitorsPerClient)].filter((n) => n.level !== "ok");

  return (
    <>
      <SectionTitle aside={`${used.kw}/${s.keywordsPerClient}`}>Keywords</SectionTitle>
      <GlassCard className="space-y-3">
        {kws.length > 0 && (
          <ul className="divide-y divide-line">
            {kws.map((k) => (
              <li key={k.id} className={`flex items-center gap-2 py-1.5 text-sm ${k.active ? "" : "text-faint line-through"}`}>
                <span className="min-w-0 flex-1 truncate">{k.keyword}</span>
                <form action={setWatchKeyword}>
                  <input type="hidden" name="id" value={k.id} />
                  <input type="hidden" name="field" value="money" />
                  <input type="hidden" name="value" value={String(!k.money)} />
                  <button type="submit" aria-pressed={k.money} aria-label={`${k.keyword}: money keyword`} className={`${chip} ${k.money ? "border-lime/50 bg-lime/15 text-lime" : "text-muted"}`}>
                    money
                  </button>
                </form>
                <form action={setWatchKeyword}>
                  <input type="hidden" name="id" value={k.id} />
                  <input type="hidden" name="field" value="active" />
                  <input type="hidden" name="value" value={String(!k.active)} />
                  <button type="submit" className={`${chip} text-muted`}>{k.active ? "Pause" : "Resume"}</button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <AddKeywordsForm clientId={clientId} left={Math.max(0, s.keywordsPerClient - used.kw)} />
      </GlassCard>

      <SectionTitle aside={`${used.mk}/${s.marketsPerClient}`}>Cities</SectionTitle>
      <GlassCard className="space-y-3">
        {mks.length > 0 && (
          <ul className="divide-y divide-line">
            {mks.map((m) => (
              <li key={m.id} className={`flex items-center gap-2 py-1.5 text-sm ${m.active ? "" : "text-faint line-through"}`}>
                <span className="min-w-0 flex-1 truncate">
                  {m.city}, {m.state}
                  <span className="ml-1.5 text-[11px] text-faint">{m.lat === null ? "map spot after first round" : "on the map"}</span>
                </span>
                <form action={setWatchMarket}>
                  <input type="hidden" name="id" value={m.id} />
                  <input type="hidden" name="active" value={String(!m.active)} />
                  <button type="submit" className={`${chip} text-muted`}>{m.active ? "Pause" : "Resume"}</button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <AddCityForm clientId={clientId} left={Math.max(0, s.marketsPerClient - used.mk)} />
      </GlassCard>

      <SectionTitle aside={`${used.cp}/${s.competitorsPerClient}`}>Competitors to track</SectionTitle>
      <GlassCard className="space-y-3">
        {cps.length > 0 && (
          <ul className="divide-y divide-line">
            {cps.map((c) => (
              <li key={c.id} className={`flex items-center gap-2 py-1.5 text-sm ${c.active ? "" : "text-faint line-through"}`}>
                <span className="min-w-0 flex-1 truncate">{c.domain}</span>
                <form action={setWatchCompetitor}>
                  <input type="hidden" name="id" value={c.id} />
                  <input type="hidden" name="active" value={String(!c.active)} />
                  <button type="submit" className={`${chip} text-muted`}>{c.active ? "Pause" : "Resume"}</button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <AddCompetitorForm clientId={clientId} left={Math.max(0, s.competitorsPerClient - used.cp)} />
      </GlassCard>

      {notices.length > 0 && (
        <div className="mt-2.5 space-y-1 px-1">
          {notices.map((n) => (
            <RoomLine key={n.text} notice={n} />
          ))}
          <p className="text-[11px] text-faint">{watch.isOwner ? "You can raise the limits on Watched clients." : "Only the owner can raise the limits."}</p>
        </div>
      )}

      {audits && (
        <>
          <SectionTitle>Copy from an audit</SectionTitle>
          <GlassCard>
            <ImportAuditForm clientId={clientId} audits={choices} />
          </GlassCard>
        </>
      )}
    </>
  );
}

/** How often it's checked, the last and next check, and "Run now" (owner/managers, 0041). */
export function ScheduleCard({ watch, id, everyDays, domain }: { watch: WatchLive; id: string; everyDays: number | null; domain: string | null }) {
  const today = nyToday();
  const last = watch.lastChecked[id] ?? null;
  const next = nextCheckOn(everyDays, last, today);
  const running = watch.runs.find((r) => r.status === "planned" && r.mode !== "prompt" && (r.clientIds.includes(id) || r.targetIds.includes(id)));
  const plan = planLiveRound(
    {
      id,
      domain,
      competitors: [],
      keywords: watch.keywords.filter((k) => k.clientId === id && k.active).map((k) => ({ id: k.id, keyword: k.keyword })),
      markets: watch.markets.filter((m) => m.clientId === id && m.active).map((m) => ({ id: m.id, city: m.city, state: m.state })),
    },
    volumesDue(watch.lastVolumeMonth[id] ?? null, today),
  );
  const left = Math.max(0, (watch.settings?.capUsd ?? 0) - watch.spentThisMonthUsd);
  return (
    <>
      <SectionTitle>Checks</SectionTitle>
      <GlassCard className="space-y-3">
        <p className="text-sm">
          {everyLabel(everyDays)}
          <span className="text-muted">
            {" · "}last {last ? shortDate(last) : "never"}
            {next ? ` · next ${next <= today ? "when someone opens Atlas" : shortDate(next)}` : ""}
          </span>
        </p>
        <form action={setWatchSchedule} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={id} />
          <label className="block min-w-48 flex-1 text-xs text-muted">
            How often to check
            <EverySelect value={everyDays} />
          </label>
          <button type="submit" className="pressable min-h-11 rounded-xl border border-line px-4 text-sm">
            Save
          </button>
        </form>
        {running ? (
          <p className="text-sm text-amber">A round is running now. The rankings update when it finishes.</p>
        ) : plan.pairs === 0 ? (
          <p className="text-xs text-faint">Add at least one keyword and one city to run checks.</p>
        ) : (
          <>
            <RunNowForm id={id} estimateUsd={plan.estimateUsd} disabled={plan.estimateUsd > left} />
            <p className="text-[11px] text-faint">
              {plan.pairs} keyword × city check{plan.pairs === 1 ? "" : "s"}
              {plan.lookups.length > plan.pairs ? " + this month's search volumes" : ""}. The amount is the most it could cost (usually much less); the real cost is counted once it finishes. ${left.toFixed(2)} of this month&apos;s cap is left.
            </p>
          </>
        )}
      </GlassCard>
    </>
  );
}
