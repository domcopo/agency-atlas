import {
  ArrowRight,
  BadgeDollarSign,
  CalendarCheck,
  CheckCircle2,
  FileText,
  MessagesSquare,
  NotebookPen,
  PauseCircle,
  ShieldCheck,
  Sprout,
  TrendingUp,
  UserPlus,
  Users,
} from "lucide-react";
import Link from "next/link";
import { autoMessageSummaries, autoPublishOwnerSummary, autoRefreshLeads, autoSyncGhl, autoWatchRound, recordHealthSnapshot } from "@/app/actions";
import { TodayPlan } from "@/components/sales/TodayPlan";
import { WalkInsToday } from "@/components/scout/WalkInsToday";
import { isLead } from "@/lib/roles";
import { lastTouchByLead, nyDay, splitLeadFollowUps, targetProgress, todaysPlan, touchesOn } from "@/lib/sales";
import { AiMeter } from "@/components/cards/AiMeter";
import { AtlasAsks } from "@/components/cards/AtlasAsks";
import { BriefingCard } from "@/components/cards/BriefingCard";
import { OpsBriefingCard } from "@/components/cards/OpsBriefingCard";
import type { Briefing } from "@/lib/types";
import { BriefingButton } from "@/components/forms/AiButtons";
import { ConversationRow } from "@/components/cards/ConversationRow";
import { DetectionRadar } from "@/components/cards/DetectionRadar";
import { FollowUpList } from "@/components/cards/FollowUpList";
import { GlassCard } from "@/components/cards/GlassCard";
import { HomeTabs } from "@/components/cards/HomeTabs";
import { KpiTile } from "@/components/cards/KpiTile";
import { ProspectCard } from "@/components/cards/ProspectCard";
import { PriorityList, priorityTone } from "@/components/cards/ActionRow";
import { PulseStrip, type PulseTile } from "@/components/cards/PulseStrip";
import { Fold } from "@/components/shell/Fold";
import { workloadRows } from "@/lib/ops";
import { DeveloperHome } from "@/components/cards/DeveloperHome";
import { clientCareView, HOME_LAYOUT_LABEL, salesView, workLeadView } from "@/lib/home-layouts";
import { HomeSwitcher } from "@/components/home/HomeSwitcher";
import { ClientCareHome } from "@/components/home/ClientCareHome";
import { getCareToday, getJourneys, getOpenEscalations, getVaRequests } from "@/lib/data-source";
import { VaRequests } from "@/components/cards/VaRequests";
import { NeedsYou } from "@/components/cards/NeedsYou";
import { touchesDue } from "@/lib/journey";
import { WorkLeadHome } from "@/components/home/WorkLeadHome";
import { SalesHome } from "@/components/home/SalesHome";
import { Pill, Provenance } from "@/components/labels/labels";
import { Column, Columns } from "@/components/shell/Columns";
import { PageHeader, SectionTitle } from "@/components/shell/PageHeader";
import {
  getAiStatus,
  getAtlasQuestions,
  getSales,
  getBilling,
  getLatestBriefing,
  getDeveloperViewer,
  getMember,
  usesDatabase,
  getConversations,
  getCoachHints,
  getDetections,
  getDeveloperWork,
  getHomeLayout,
  getUpcomingAppointments,
  getToday,
  getCompletions,
  getContactLog,
  getGhlSummary,
  getMissionControl,
  getOps,
  getTeam,
  getProspects,
  getProspectsToWork,
  getRosterSummary,
  getTrends,
  showsSamples,
  getWatch,
} from "@/lib/data-source";
import { formatShortDate, formatUsd, formatUsdExact } from "@/lib/format";
import { stateNote } from "@/lib/billing";
import type { ActivityKind } from "@/lib/types";

const activityIcon: Record<ActivityKind, { icon: typeof CalendarCheck; color: string }> = {
  client_signed: { icon: UserPlus, color: "text-lime bg-lime/12" },
  client_paused: { icon: PauseCircle, color: "text-amber bg-amber/12" },
  call_booked: { icon: CalendarCheck, color: "text-teal bg-teal/12" },
  proposal_sent: { icon: FileText, color: "text-violet bg-violet/12" },
  work_done: { icon: CheckCircle2, color: "text-sky bg-sky/12" },
  note_added: { icon: NotebookPen, color: "text-sky bg-sky/12" },
};

function SeeAll({ href, children }: { href: string; children: string }) {
  return (
    <Link
      href={href}
      className="pressable flex min-h-11 items-center justify-center gap-1 border-t border-line text-sm font-semibold text-violet"
    >
      {children}
      <ArrowRight aria-hidden className="size-4" />
    </Link>
  );
}

/** Developers: a way into the SEO Watcher when a client they work on is watched (the database decides which). */
async function DeveloperRankingsLink() {
  const watch = await getWatch();
  const mine = watch.clients.filter((c) => c.active);
  if (!watch.ready || !mine.length) return null;
  return (
    <Link href="/growth/watcher" className="pressable glass mt-3 flex min-h-12 items-center justify-between gap-2 rounded-3xl px-4 text-sm">
      <span>
        <span className="font-semibold">Rankings</span> <span className="text-muted">for {mine.length === 1 ? mine[0]!.name : `${mine.length} of your clients`}</span>
      </span>
      <ArrowRight aria-hidden className="size-4 text-violet" />
    </Link>
  );
}

export default async function MissionControlPage() {
  // Developers (or the owner/a manager previewing one) get a short "Today" summary of
  // their own work; the work itself is on the Work tab. The database limits what they read.
  const dev = await getDeveloperViewer();
  const me = dev ? null : usesDatabase() ? await getMember() : null;
  if (dev) {
    const items = (await getDeveloperWork()).map((i) => i.action!).filter(Boolean);
    return (
      <>
        <PageHeader title={`Hi, ${dev.name}`} subtitle="Today" action={dev.preview ? undefined : <a href="/account" className="pressable glass flex min-h-11 items-center rounded-2xl px-3 text-xs font-semibold">Account</a>} />
        {dev.staffId ? (
          <>
            <DeveloperHome items={items} today={getToday()} readOnly={dev.preview} />
            {!dev.preview && <DeveloperRankingsLink />}
          </>
        ) : (
          <p className="glass rounded-3xl px-4 py-3 text-sm text-muted">Your login isn&apos;t linked to your team profile yet. Ask the owner to link it.</p>
        )}
      </>
    );
  }
  // Salespeople: "Today's plan" (the sales coach). The database gives them only open
  // sales-pipeline leads, their own target and lead follow-ups.
  // VAs (0033): the client care view only (touches due, needs attention, today's goal) and their requests.
  if (me?.role === "va") {
    const [ops, team, journeys, goal, mine] = await Promise.all([getOps(), getTeam(), getJourneys(), getCareToday(), getVaRequests()]);
    const view = clientCareView({ clients: ops.clients, health: ops.health, checkIns: ops.checkIns, actions: ops.actions, priorities: ops.priorities, staffId: me.staffId, today: ops.today });
    const touches = journeys.ready ? touchesDue(ops.clients, journeys.bySlug, me.staffId, ops.today) : null;
    return (
      <>
        <PageHeader title={`Hi, ${me.name}`} subtitle="Client care" action={<a href="/account" className="pressable glass flex min-h-11 items-center rounded-2xl px-3 text-xs font-semibold">Account</a>} />
        <VaRequests items={mine} canDecide={false} />
        <ClientCareHome view={view} staff={team.members.map((m) => ({ id: m.id, name: m.name }))} canEdit={false} today={ops.today} linked={Boolean(me.staffId)} touches={touches} goal={goal} />
      </>
    );
  }
  if (me?.role === "sales") {
    // Refreshes the leads at most hourly, alongside this page (the next visit shows the result).
    const refresh = autoRefreshLeads().catch(() => undefined);
    const sales = await getSales();
    const day = nyDay(new Date().toISOString());
    const plan = todaysPlan({ leads: sales.leads, touches: sales.touches, followUps: sales.followUps, pipelines: sales.pipelines, today: day, mine: me.ghlUserId, myStaffId: me.staffId });
    const progress = targetProgress(touchesOn(sales.touches, me.userId, day), sales.myTarget, day);
    const configured = sales.pipelines.some((p) => p.active);
    await refresh;
    return (
      <>
        <PageHeader title={`Hi, ${me.name}`} subtitle="Today's plan" action={<a href="/account" className="pressable glass flex min-h-11 items-center rounded-2xl px-3 text-xs font-semibold">Account</a>} />
        {!sales.ready ? (
          <p className="glass rounded-3xl px-4 py-3 text-sm text-muted">Sales isn&apos;t set up yet. Ask the owner.</p>
        ) : !configured ? (
          <p className="glass rounded-3xl px-4 py-3 text-sm text-muted">The owner hasn&apos;t picked the sales pipelines yet.</p>
        ) : (
          <TodayPlan items={plan} progress={progress} lastByLead={lastTouchByLead(sales.touches)} today={day} />
        )}
        <WalkInsToday />
        {sales.ready && !me.ghlUserId && (
          <p className="mt-3 px-1 text-[11px] text-faint">Your login isn&apos;t linked to your GoHighLevel user yet, so this plan covers everyone&apos;s leads. Ask the owner to link it.</p>
        )}
        <Link href="/sales" className="pressable glass mt-3 flex min-h-12 items-center justify-center gap-1 rounded-2xl text-sm font-semibold text-violet">
          All leads and follow-ups <ArrowRight aria-hidden className="size-4" />
        </Link>
        <p className="mt-2 px-1 text-[11px] text-faint">Call and text in GoHighLevel, then tap what you did here. Atlas never contacts anyone.</p>
      </>
    );
  }
  // Saves today's health scores once a day (owner/manager only; checked on the server).
  // Then (owner only, at most hourly) refreshes the summary your personal dashboard reads.
  // Alongside: keeps the sales leads fresh (at most hourly; owner and managers), and
  // (owner only) re-reads GoHighLevel call/message times in the background once a day.
  const snapshot = Promise.all([
    me?.role === "owner" ? autoSyncGhl().catch(() => undefined) : undefined,
    recordHealthSnapshot()
      .catch(() => undefined)
      .then(() => autoPublishOwnerSummary())
      .catch(() => undefined),
    me && isLead(me.role) ? autoRefreshLeads().catch(() => undefined) : undefined,
    // SEO Watcher catch-up (0041): one due check, in the background, inside the monthly cap.
    me && isLead(me.role) ? autoWatchRound().catch(() => undefined) : undefined,
    // Client Pulse (0049): automatic message summaries for switched-on clients, at most hourly each.
    me?.role === "owner" || me?.role === "manager" ? autoMessageSummaries().catch(() => undefined) : undefined,
  ]);
  // Independent reads run at the same time (each is also shared within this request).
  const [data, summary, coach, ai, briefing, ghl, ops, contacts, team, detections, atlasQuestions] = await Promise.all([
    getMissionControl(),
    getRosterSummary(),
    getCoachHints(),
    getAiStatus(),
    getLatestBriefing(),
    getGhlSummary(),
    getOps(),
    getContactLog(14, 5),
    getTeam(),
    getDetections(),
    getAtlasQuestions(3),
  ]);
  const completions = showsSamples() ? [] : await getCompletions();
  // Owner only (null for everyone else; the database also returns them nothing).
  const billing = await getBilling();
  await snapshot;
  // Home by job (owner and managers): a layout only arranges what they can already see.
  const homeLayout = await getHomeLayout();
  const safetyLink = (
    <Link href="/safety" aria-label="Data Safety" className="pressable glass flex size-11 items-center justify-center rounded-2xl text-lime">
      <ShieldCheck aria-hidden className="size-5" />
    </Link>
  );
  if (homeLayout && homeLayout.layout !== "everything" && !showsSamples()) {
    const staffList = team.members.map((m) => ({ id: m.id, name: m.name }));
    const linked = Boolean(homeLayout.staffId);
    let body;
    if (homeLayout.layout === "client_care") {
      const view = clientCareView({ clients: ops.clients, health: ops.health, checkIns: ops.checkIns, actions: ops.actions, priorities: ops.priorities, staffId: homeLayout.staffId, today: ops.today });
      // Journey touches due (0028): mine as main person, plus overdue ones I back up.
      const journeys = await getJourneys();
      const touches = journeys.ready ? touchesDue(ops.clients, journeys.bySlug, homeLayout.staffId, ops.today) : null;
      const [goal, aiNow] = await Promise.all([getCareToday(), getAiStatus()]);
      const canUseAi = Boolean(me && isLead(me.role) && aiNow.configured && aiNow.tablesReady && aiNow.level !== "blocked");
      body = <ClientCareHome view={view} staff={staffList} canEdit={Boolean(me)} today={ops.today} linked={linked} touches={touches} goal={goal} canUseAi={canUseAi} />;
    } else if (homeLayout.layout === "work_lead") {
      body = <WorkLeadHome view={workLeadView(ops.actions, ops.today)} workload={workloadRows({ actions: ops.actions, staff: staffList, today: ops.today })} staff={staffList} today={ops.today} />;
    } else {
      const [appointments, sales] = await Promise.all([getUpcomingAppointments(), getSales()]);
      const view = salesView({ actions: ops.actions, leads: sales.leads, touches: sales.touches, appointments, today: ops.today, now: new Date(), tzDay: nyDay });
      const leadItems = splitLeadFollowUps(ops.priorities, (p) => p.action?.leadGhlId, new Set(sales.leads.map((l) => l.ghlId))).sales;
      const setup = !sales.ready ? "needs_sql" : sales.pipelines.some((p) => p.active) ? "ready" : "no_pipelines";
      body = <SalesHome view={view} leadItems={leadItems} staff={staffList} canEdit={Boolean(me)} setup={setup} owner={me?.role === "owner"} pipelines={sales.pipelines} lastByLead={lastTouchByLead(sales.touches)} today={ops.today} />;
    }
    return (
      <>
        <PageHeader title={HOME_LAYOUT_LABEL[homeLayout.layout]} subtitle={data.weekLabel} action={safetyLink} />
        <HomeSwitcher current={homeLayout.layout} />
        {me?.role === "owner" && <NeedsYou items={await getOpenEscalations()} />}
        {me && isLead(me.role) && <VaRequests items={await getVaRequests()} canDecide />}
        {body}
      </>
    );
  }
  const localDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA");
  const overdueCount = ops.priorities.filter((p) => p.when === "overdue").length;
  const reviewWaiting = ops.actions.filter((a) => a.status === "review").length;
  const doneToday = completions.filter((x) => localDay(x.at) === localDay(new Date().toISOString())).length;
  const prospects = getProspects();
  const prospectById = Object.fromEntries(prospects.map((p) => [p.id, p]));
  const toWork = getProspectsToWork();
  const needsReply = getConversations().filter((c) => c.needsReply);
  const trends = getTrends();
  const real = summary.source !== "demo";
  const member = me;
  const canUseAi = Boolean(member && isLead(member.role) && ai.configured && ai.tablesReady);
  const samples = showsSamples();
  const staff = team.members.map((m) => ({ id: m.id, name: m.name }));
  const canWork = Boolean(member && isLead(member.role));
  const openIssues = ops.actions
    .filter((a) => a.kind === "issue" && a.status !== "done")
    .sort((x, y) => (x.priority === y.priority ? (x.dueOn ?? "9999").localeCompare(y.dueOn ?? "9999") : ["critical", "high", "normal", "low"].indexOf(x.priority) - ["critical", "high", "normal", "low"].indexOf(y.priority)));
  const kindWord = { check_in: "Check-in", call: "Call", message: "Message", email: "Email", meeting: "Meeting", note: "Note" } as const;
  const briefingIsToday = Boolean(briefing && new Date(briefing.createdAt).toDateString() === new Date().toDateString());

  const resultsTab = {
    id: "results",
    label: "Results",
    icon: <BadgeDollarSign aria-hidden />,
    // Amounts are owner-only (0025): everyone else sees counts.
    stat: summary.moneyShown ? `$${(summary.activeMrr / 1000).toFixed(1)}k` : String(summary.activeCount),
    statLabel: summary.moneyShown ? `a month from ${summary.activeCount} active clients` : "active clients",
    panel: (
      <div className="space-y-3">
        <GlassCard className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold">Your clients</p>
            <Provenance kind={real ? "real" : "demo"} />
          </div>
          {summary.moneyShown && (
          <div className="grid grid-cols-3 gap-2 text-center">
            {(["high", "mid", "low"] as const).map((t) => (
              <Link key={t} href={`/clients#${t}`} className="pressable rounded-2xl bg-white/[0.04] px-1 py-2">
                <span className="block font-display text-lg font-bold">{summary.tiers[t].count}</span>
                <span className="block text-[10px] text-muted">
                  {t === "high" ? "$500+" : t === "mid" ? "$150–499" : "Under $150"}
                </span>
                <span className="block text-[11px] font-semibold">{formatUsdExact(summary.tiers[t].mrr)}</span>
              </Link>
            ))}
          </div>
          )}
          <p className="text-xs text-muted">
            {summary.activeCount} active · {summary.pausedCount} paused{summary.moneyShown ? ` (${formatUsdExact(summary.pausedMrr)}/mo on hold)` : ""} · avg{" "}
            {summary.avgMonthsActive} months with you
          </p>
        </GlassCard>
        {data.clientResults.length > 0 && (
          <>
            <div className="flex items-center justify-between px-1">
              <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-muted">Lead results</p>
              <Provenance kind="sample" />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {data.clientResults.map((kpi) => (
                <KpiTile key={kpi.id} kpi={kpi} />
              ))}
            </div>
            <p className="px-1 text-[11px] text-faint">Sample numbers, shown only in the demo.</p>
          </>
        )}
      </div>
    ),
  };
  const casesTab = {
    id: "case",
    label: "Cases",
    icon: <Sprout aria-hidden />,
    stat: String(trends.length),
    statLabel: "growth trends",
    panel: (
      <div className="glass overflow-hidden rounded-3xl">
        <ul className="divide-y divide-line">
          {trends.slice(0, 3).map((t) => (
            <li key={t.id}>
              <Link href={`/growth#${t.id}`} className="pressable block px-4 py-3 hover:bg-white/[0.03]">
                <p className="text-sm font-semibold">{t.title}</p>
                <p className="mt-0.5 line-clamp-2 text-xs text-muted">{t.finding}</p>
              </Link>
            </li>
          ))}
        </ul>
        <p className="border-t border-line px-4 py-2 text-[11px] text-faint">Sample trends from the Business Dex.</p>
        <SeeAll href="/growth">Open Growth Lab</SeeAll>
      </div>
    ),
  };
  const leadsTab = {
    id: "followups",
    label: "Leads",
    icon: <Users aria-hidden />,
    stat: String(toWork.all.length),
    statLabel: "prospects to work",
    attention: toWork.overdue.length > 0,
    coachSignature: coach.leads.signature,
    panel: (
      <div className="glass overflow-hidden rounded-3xl">
        <div className="grid grid-cols-3 divide-x divide-line border-b border-line text-center">
          <p className="px-2 py-3">
            <span className="block font-display text-xl font-bold text-rose">{toWork.overdue.length}</span>
            <span className="text-[11px] text-muted">Overdue</span>
          </p>
          <p className="px-2 py-3">
            <span className="block font-display text-xl font-bold">{toWork.dueToday.length}</span>
            <span className="text-[11px] text-muted">Due today</span>
          </p>
          <p className="px-2 py-3">
            <span className="block font-display text-xl font-bold text-violet">{toWork.uncontacted.length}</span>
            <span className="text-[11px] text-muted">Never contacted</span>
          </p>
        </div>
        <ul className="space-y-2 p-3">
          {toWork.all.slice(0, 4).map((p) => (
            <li key={p.id}>
              <ProspectCard prospect={p} today={data.today} />
            </li>
          ))}
        </ul>
        <SeeAll href="/sales">All prospects</SeeAll>
      </div>
    ),
  };
  const chatsTab = {
    id: "conversations",
    label: "Chats",
    icon: <MessagesSquare aria-hidden />,
    stat: String(needsReply.length),
    statLabel: "need a reply",
    attention: needsReply.length > 0,
    coachSignature: coach.chats.signature,
    panel: (
      <div className="glass overflow-hidden rounded-3xl">
        <ul className="divide-y divide-line">
          {needsReply.slice(0, 3).map((c) => (
            <ConversationRow key={c.id} conversation={c} name={prospectById[c.prospectId]?.name ?? "Unknown"} />
          ))}
        </ul>
        <p className="border-t border-line px-4 py-2 text-[11px] text-faint">
          Sample messages. Read-only: reply in GoHighLevel; this app never sends.
        </p>
        <SeeAll href="/sales#conversations">All conversations</SeeAll>
      </div>
    ),
  };

  // Real pipeline from GoHighLevel (read-only copy). Replaces the sample Leads tab.
  const pipelineTab = {
    id: "pipeline",
    label: "Leads",
    icon: <Users aria-hidden />,
    stat: ghl.lastSync ? String(ghl.open.count) : "–",
    statLabel: ghl.lastSync ? "open deals in GoHighLevel" : "GoHighLevel not synced",
    attention: ops.newLeads.length > 0,
    coachSignature: coach.leads.signature,
    panel: ghl.lastSync ? (
      <div className="glass overflow-hidden rounded-3xl">
        <div className="grid grid-cols-3 divide-x divide-line border-b border-line text-center">
          <p className="px-2 py-3">
            <span className="block font-display text-xl font-bold">{ghl.newThisMonth}</span>
            <span className="text-[11px] text-muted">New this month</span>
          </p>
          <p className="px-2 py-3">
            <span className="block font-display text-xl font-bold text-lime">{ghl.wonThisMonth.count}</span>
            <span className="text-[11px] text-muted">Won this month</span>
          </p>
          <p className="px-2 py-3">
            <span className="block font-display text-xl font-bold">{ghl.upcoming7}</span>
            <span className="text-[11px] text-muted">Calls next 7 days</span>
          </p>
        </div>
        <ul className="divide-y divide-line">
          {ghl.byStage.map((st) => (
            <li key={st.stage} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <span className="min-w-0 truncate">{st.stage}</span>
              <span className="shrink-0 text-muted">
                {st.count}
                {st.value > 0 && ` · ${formatUsd(st.value)}`}
              </span>
            </li>
          ))}
        </ul>
        <p className="border-t border-line px-4 py-2 text-[11px] text-faint">Real · copied read-only from GoHighLevel.</p>
        <SeeAll href="/sales">Your pipeline</SeeAll>
      </div>
    ) : (
      <GlassCard className="text-sm text-muted">
        No pipeline yet. Press Sync on the Data Safety screen to copy it from GoHighLevel (read-only).
      </GlassCard>
    ),
  };

  // Cases = open client issues (real).
  const issuesTab = {
    id: "issues",
    label: "Cases",
    icon: <Sprout aria-hidden />,
    stat: ops.ready ? String(openIssues.length) : "–",
    statLabel: ops.ready ? "open client issues" : "issues not set up yet",
    attention: openIssues.some((i) => i.priority === "critical" || (i.dueOn !== null && i.dueOn < ops.today)),
    panel: (
      <div className="glass overflow-hidden rounded-3xl">
        {openIssues.length ? (
          <ul className="divide-y divide-line">
            {openIssues.slice(0, 5).map((i) => (
              <li key={i.id}>
                <Link href={i.client ? `/clients/${i.client.slug}#next` : "/"} className="pressable flex items-start gap-2.5 px-4 py-3 hover:bg-white/[0.03]">
                  <span className={`mt-1.5 size-2 shrink-0 rounded-full ${priorityTone[i.priority].dot}`} />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{i.client ? `${i.client.name}: ` : ""}{i.title}</span>
                    <span className="block text-xs text-muted">
                      {i.status === "in_progress" ? "In progress" : i.status === "waiting" ? "Waiting" : "Open"} · {i.ownerName ?? "no owner"}
                      {i.dueOn ? ` · due ${i.dueOn}` : ""}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-3 text-sm text-muted">
            {ops.ready ? "No open issues. Open one from a client's page when something breaks." : "Run the 0006 setup step to start tracking issues."}
          </p>
        )}
      </div>
    ),
  };

  // Chats = the communication log your team records (real). GoHighLevel messages come later.
  const contactsTab = {
    id: "contacts",
    label: "Chats",
    icon: <MessagesSquare aria-hidden />,
    stat: String(contacts.count),
    statLabel: "contacts logged (14 days)",
    panel: (
      <div className="glass overflow-hidden rounded-3xl">
        {contacts.recent.length ? (
          <ul className="divide-y divide-line">
            {contacts.recent.map((r, i) => (
              <li key={`${r.date}-${i}`}>
                <Link href={r.client ? `/clients/${r.client.slug}` : "/clients"} className="pressable block px-4 py-3 hover:bg-white/[0.03]">
                  <span className="block text-sm font-semibold">
                    {r.client?.name ?? "Client"} <span className="font-normal text-muted">· {kindWord[r.kind]} · {formatShortDate(`${r.date}T12:00:00Z`)}</span>
                  </span>
                  {r.note && <span className="mt-0.5 line-clamp-2 block break-words text-xs text-muted">{r.note}</span>}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-3 text-sm text-muted">No contacts logged in the last 14 days. Log calls, messages and check-ins on a client&apos;s page.</p>
        )}
        <p className="border-t border-line px-4 py-2 text-[11px] text-faint">Logged by your team. GoHighLevel messages aren&apos;t connected.</p>
      </div>
    ),
  };

  const tabs = samples ? [resultsTab, casesTab, leadsTab, chatsTab] : [resultsTab, issuesTab, pipelineTab, contactsTab];

  // Top numbers (real data only). Each names its source; "–" = not connected or not synced yet.
  const overdueItems = ops.actions.filter((a) => a.status !== "done" && a.dueOn !== null && a.dueOn < ops.today).length;
  const synced = Boolean(ghl.lastSync);
  const pulse: PulseTile[] = [
    summary.moneyShown
      ? { label: "Monthly plans", value: `$${(summary.activeMrr / 1000).toFixed(1)}k`, source: "Client plans · not payments", href: "/clients", tone: "teal" }
      : { label: "Paused clients", value: String(summary.pausedCount), source: "Client list", href: "/clients#paused", tone: "teal" },
    { label: "Active clients", value: String(summary.activeCount), source: "Client list", href: "/clients" },
    { label: "Overdue items", value: ops.ready ? String(overdueItems) : "–", source: "Follow-ups + issues", href: "/work", tone: overdueItems ? "rose" : "plain" },
    { label: "At-risk clients", value: String(ops.counts.at_risk), source: "Health rules", href: "/clients#list", tone: ops.counts.at_risk ? "rose" : "plain" },
  ];
  // Hidden until tapped: sales numbers matter less than client work on Home.
  const pulseHidden: PulseTile[] = [
    { label: "Pipeline value", value: synced ? formatUsd(ghl.open.value) : "–", source: synced ? "Open deals · not revenue" : "Not synced", href: "/sales", tone: "amber" },
  ];

  const radar = <DetectionRadar detections={detections} coachSignature={coach.radar.signature} healthyCount={samples ? undefined : ops.counts.healthy} />;

  return (
    <>
      {/* Wide screens: header, numbers, tabs and today's lists on the left; the radar, Atlas asks
          and follow-ups on the right, both starting at the top. Phones: one column, same order as
          before (the radar shows after the tabs, so it's placed twice and each copy shows on one
          screen size only). */}
      <Columns layout="main">
      <Column>
      <PageHeader title="Mission Control" subtitle={data.weekLabel} action={safetyLink} />
      {homeLayout && !samples && <HomeSwitcher current={homeLayout.layout} />}
      {me?.role === "owner" && <NeedsYou items={await getOpenEscalations()} />}
      {me && isLead(me.role) && <VaRequests items={await getVaRequests()} canDecide />}

      {ai.tablesReady && (ai.level === "warning" || ai.level === "blocked") && (
        <Link href="/safety#ai" className="mb-3 block rounded-2xl border border-rose/40 bg-rose/10 p-3 text-sm">
          <span className="font-semibold text-rose">{ai.level === "blocked" ? "AI budget used up." : `AI budget ${ai.pct}% used.`}</span>{" "}
          <span className="text-muted">
            ${ai.spentUsd.toFixed(2)} of ${ai.budgetUsd.toFixed(2)} this month.{ai.level === "blocked" ? " AI is paused until the 1st." : ""} Tap to review.
          </span>
        </Link>
      )}

      {!samples && <PulseStrip tiles={pulse} hidden={pulseHidden} hiddenLabel="pipeline value" />}

      <div>
      {billing && (
        <Link href="/billing" className="pressable glass mb-3 block rounded-2xl p-3 text-sm lg:p-4">
          <span className="flex items-center justify-between gap-2">
            <span className="font-semibold">Billing</span>
            <span className="text-[11px] text-faint">Owner only · read-only</span>
          </span>
          {billing.state.known ? (
            <span className="mt-1 grid grid-cols-3 gap-2 text-center">
              <span>
                <span className="block font-display text-lg font-bold text-lime">{formatUsd(billing.totals.collectedThisMonthUsd ?? 0)}</span>
                <span className="block text-[10px] text-muted">collected this month</span>
              </span>
              <span>
                <span className={`block font-display text-lg font-bold ${billing.totals.overdueCount ? "text-rose" : ""}`}>{formatUsd(billing.totals.overdueUsd ?? 0)}</span>
                <span className="block text-[10px] text-muted">overdue ({billing.totals.overdueCount ?? 0})</span>
              </span>
              <span>
                <span className={`block font-display text-lg font-bold ${billing.totals.failedThisMonth ? "text-rose" : ""}`}>{billing.totals.failedThisMonth ?? 0}</span>
                <span className="block text-[10px] text-muted">failed this month</span>
              </span>
            </span>
          ) : (
            <span className="mt-1 block text-xs text-amber">Unknown · {stateNote(billing.state)}</span>
          )}
          {billing.alerts.length > 0 && (
            <span className="mt-2 block text-xs">
              <span className={billing.alerts.some((a) => a.severity === "urgent") ? "font-semibold text-rose" : "font-semibold text-amber"}>
                {billing.alerts.length} payment {billing.alerts.length === 1 ? "problem" : "problems"}:
              </span>{" "}
              <span className="text-muted">{billing.alerts.slice(0, 2).map((a) => a.name).join(", ")}{billing.alerts.length > 2 ? "…" : ""}</span>
            </span>
          )}
        </Link>
      )}

      {reviewWaiting > 0 && (
        <Link href="/work/orders" className="mb-3 block self-start rounded-2xl border border-violet/40 bg-violet/10 p-3 text-sm lg:p-4">
          <span className="font-semibold text-violet">{reviewWaiting} waiting for your review.</span> <span className="text-muted">Approve or send back on Work orders.</span>
        </Link>
      )}
      </div>

      <HomeTabs tabs={tabs} />

      <div className="mt-3 lg:hidden">{radar}</div>

      {!samples && (
        <Fold
          label="Today's priorities"
          title="Today's priorities"
          summary={
            ops.ready
              ? ops.priorities[0]
                ? <>Next: <span className="font-semibold">{ops.priorities[0].title}</span></>
                : "Nothing needs action right now."
              : "Turns on after the 0006 setup step."
          }
          badge={
            <>
              <span className={overdueCount ? "font-semibold text-rose" : ""}>{overdueCount} overdue</span> · {doneToday} done
            </>
          }
        >
          {ops.ready ? (
            <PriorityList items={ops.priorities} staff={staff} canEdit={canWork} limit={5} empty="Nothing needs action right now." />
          ) : (
            <p className="glass rounded-3xl px-4 py-3 text-sm text-muted">
              Owners and next actions turn on after one setup step: run{" "}
              <span className="font-mono text-xs">0006_owners_and_next_actions.sql</span> in Supabase.
            </p>
          )}
        </Fold>
      )}

      {(canUseAi || briefing) && (
        <Fold
          label="AI briefing"
          title="AI briefing"
          summary={
            briefing
              ? <>{briefingIsToday ? "" : "Earlier: "}{briefing.content.headline}</>
              : "No briefing yet today."
          }
          badge={ai.tablesReady ? `$${ai.spentUsd.toFixed(2)} / $${ai.budgetUsd.toFixed(0)}` : undefined}
        >
          {ai.tablesReady && (
            <Link href="/safety#ai" className="mb-2.5 block">
              <AiMeter ai={ai} compact />
            </Link>
          )}
          {briefing &&
            ("version" in briefing.content && briefing.content.version === 2 ? (
              <OpsBriefingCard
                briefing={briefing.content}
                createdAt={briefing.createdAt}
                isToday={briefingIsToday}
                owners={new Map(ops.clients.map((c) => [c.id, c.ownerName]))}
                existing={new Set(ops.actions.filter((a) => a.status !== "done" && a.client).map((a) => `${a.client!.slug}|${a.title.toLowerCase()}`))}
                canAdd={canWork && ops.ready}
              />
            ) : (
              <BriefingCard briefing={briefing.content as Briefing} createdAt={briefing.createdAt} isToday={briefingIsToday} />
            ))}
          {canUseAi && (
            <div className={briefing ? "mt-2.5" : ""}>
              <BriefingButton label={briefingIsToday ? "Refresh today's briefing" : "Get today's briefing"} disabled={ai.level === "blocked"} />
            </div>
          )}
        </Fold>
      )}

      </Column>
      <Column className="lg:pt-8">
      <div className="hidden lg:block">{radar}</div>
      <AtlasAsks questions={atlasQuestions} today={data.today} />

      {data.followUps.length > 0 && (
        <>
          <SectionTitle aside="Internal only, never sent">Top follow-ups today</SectionTitle>
          <FollowUpList
            items={data.followUps.slice(0, 3)}
            today={data.today}
            prospects={Object.fromEntries(
              data.followUps.map((f) => [
                f.prospectId,
                { name: prospectById[f.prospectId]?.name ?? "Unknown", grade: prospectById[f.prospectId]?.grade.letter ?? "D" },
              ]),
            )}
          />
        </>
      )}

      {samples && (
        <>
          <SectionTitle>Recent activity</SectionTitle>
          <ol className="glass divide-y divide-line rounded-3xl">
            {data.activity.slice(0, 5).map((item) => {
              const { icon: Icon, color } = activityIcon[item.kind];
              const body = (
                <>
                  <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${color}`}>
                    <Icon aria-hidden className="size-4.5" />
                  </span>
                  <p className="min-w-0 flex-1 text-sm">{item.title}</p>
                  {!item.isSynthetic && real && <Pill color="teal">Real</Pill>}
                  <time dateTime={item.at} className="shrink-0 text-xs text-faint">
                    {formatShortDate(item.at)}
                  </time>
                </>
              );
              return (
                <li key={item.id}>
                  {item.href ? (
                    <Link href={item.href} className="pressable flex items-center gap-3 px-4 py-3 hover:bg-white/[0.03]">
                      {body}
                    </Link>
                  ) : (
                    <div className="flex items-center gap-3 px-4 py-3">{body}</div>
                  )}
                </li>
              );
            })}
          </ol>
          <p className="mt-2 flex items-center gap-1 px-1 text-[11px] text-faint">
            <TrendingUp aria-hidden className="size-3" />{" "}
            {samples ? "Real items come from your client list; others are samples." : "From your client list."}
          </p>
        </>
      )}
      </Column>
      </Columns>
    </>
  );
}
