// One tracked target (0041): a business we don't work for, or a market watch (keywords in
// cities, no website). Owner/managers only; the database returns nothing to anyone else.
// Never shown in client reports, and nobody is contacted.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setWatchTargetActive } from "@/app/actions";
import { GlassCard } from "@/components/cards/GlassCard";
import { PageHeader, SectionTitle } from "@/components/shell/PageHeader";
import { RoleNotice } from "@/components/shell/RoleNotice";
import { shortDate } from "@/components/watcher/Board";
import { ClientDetail } from "@/components/watcher/ClientDetail";
import { ScheduleCard, WatchLists } from "@/components/watcher/Lists";
import { getMember, getWatch, usesDatabase, type WatchLive } from "@/lib/data-source";
import { isLead } from "@/lib/roles";
import { nyToday } from "@/lib/watch/rounds";
import { buildClient } from "@/lib/watch/view";

export const metadata: Metadata = { title: "Tracked" };

export default async function TrackedPage({ params }: { params: Promise<{ id: string }> }) {
  const me = usesDatabase() ? await getMember() : null;
  if (!usesDatabase() || !isLead(me?.role)) return <RoleNotice title="SEO Watcher" />;
  const { id } = await params;
  const watch = await getWatch();
  const target = watch.targets.find((t) => t.id === id);
  if (!watch.ready || !target) notFound();
  const side = (
    <>
      {target.active && <ScheduleCard watch={watch} id={target.id} everyDays={target.everyDays} domain={target.domain} />}
      <WatchLists watch={watch} clientId={target.id} audits={target.kind === "business"} />
      <SectionTitle>Tracking</SectionTitle>
      <GlassCard>
        <form action={setWatchTargetActive} className="flex items-center justify-between gap-2">
          <input type="hidden" name="id" value={target.id} />
          <input type="hidden" name="active" value={String(!target.active)} />
          <p className="text-sm text-muted">{target.active ? "Pausing stops the checks; the history stays." : "Paused. The history is kept."}</p>
          <button type="submit" className="pressable min-h-11 rounded-xl border border-line px-4 text-sm">
            {target.active ? "Pause" : "Resume"}
          </button>
        </form>
      </GlassCard>
    </>
  );
  const kindLabel = target.kind === "market" ? "Market watch" : "Tracked business";
  const view = target.active && target.kind === "business" ? buildClient(watch.tracked, target.id, nyToday()) : null;

  return (
    <>
      <PageHeader title={target.label} subtitle={`${kindLabel} · ${target.niche}${target.domain ? ` · ${target.domain}` : ""}${target.active ? "" : " · paused"}`} backHref="/growth/watcher" backLabel="SEO Watcher" />
      {view ? (
        <ClientDetail view={view} side={side} />
      ) : (
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:gap-6">
          <div>{target.active && <MarketTop watch={watch} id={target.id} />}</div>
          <div>{side}</div>
        </div>
      )}
    </>
  );
}

/** A market watch: who holds the top 3 for each keyword in each city at the latest check. */
function MarketTop({ watch, id }: { watch: WatchLive; id: string }) {
  const data = watch.tracked;
  const keywords = data.keywords.filter((k) => k.clientId === id);
  const markets = data.markets.filter((m) => m.clientId === id);
  const latest = new Map<string, (typeof data.checks)[number]>();
  for (const c of data.checks) {
    const k = `${c.keywordId}|${c.marketId}`;
    const was = latest.get(k);
    if (!was || was.date < c.date) latest.set(k, c);
  }
  // Latest month per keyword × city.
  const vol = new Map<string, { month: string; volume: number | null }>();
  for (const v of data.volumes) {
    const k = `${v.marketId}|${v.keyword}`;
    if ((vol.get(k)?.month ?? "") < v.month) vol.set(k, { month: v.month, volume: v.volume });
  }
  if (!keywords.length || !markets.length) {
    return <p className="glass rounded-3xl p-4 text-sm text-muted">Add keywords and cities, then run the first check to see who holds the top spots.</p>;
  }
  return (
    <>
      {markets.map((m) => (
        <section key={m.id}>
          <SectionTitle>
            {m.city}, {m.state}
          </SectionTitle>
          <GlassCard>
            <ul className="divide-y divide-line">
              {keywords.map((k) => {
                const c = latest.get(`${k.id}|${m.id}`);
                const top = (c?.others ?? []).slice().sort((a, b) => a.position - b.position).slice(0, 3);
                const searches = vol.get(`${m.id}|${k.keyword}`)?.volume;
                return (
                  <li key={k.id} className="py-2 text-sm">
                    <p className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate font-semibold">{k.keyword}</span>
                      <span className="shrink-0 text-[11px] text-faint">{searches != null ? `${searches.toLocaleString()} searches/mo` : ""}</span>
                    </p>
                    {c ? (
                      <p className="mt-0.5 text-xs text-muted">
                        {top.length ? top.map((t) => `#${t.position} ${t.domain}`).join(" · ") : "No websites read"}
                        <span className="text-faint"> · {shortDate(c.date)}</span>
                      </p>
                    ) : (
                      <p className="mt-0.5 text-xs text-faint">Not checked yet</p>
                    )}
                  </li>
                );
              })}
            </ul>
          </GlassCard>
        </section>
      ))}
    </>
  );
}
