// One watched client (real data). Everyone who may see it gets the rankings; owner and
// managers also edit the keyword, city and competitor lists, how often it's checked, and can
// run a round now (0041). Developers only reach the clients they work on: the database
// returns nothing else.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GlassCard } from "@/components/cards/GlassCard";
import { PageHeader, SectionTitle } from "@/components/shell/PageHeader";
import { RoleNotice } from "@/components/shell/RoleNotice";
import { ClientDetail } from "@/components/watcher/ClientDetail";
import { WatchClientForm } from "@/components/watcher/Forms";
import { ScheduleCard, WatchLists } from "@/components/watcher/Lists";
import { getMember, getWatch, usesDatabase } from "@/lib/data-source";
import { isLead } from "@/lib/roles";
import { nyToday } from "@/lib/watch/rounds";
import { buildClient } from "@/lib/watch/view";

export const metadata: Metadata = { title: "Watched client" };

export default async function WatchedClientPage({ params }: { params: Promise<{ slug: string }> }) {
  const me = usesDatabase() ? await getMember() : null;
  if (!usesDatabase() || (!isLead(me?.role) && me?.role !== "developer")) return <RoleNotice title="SEO Watcher" />;
  const { slug } = await params;
  const watch = await getWatch();
  const client = watch.clients.find((c) => c.slug === slug);
  if (!watch.ready || !client) notFound();
  const view = client.active ? buildClient(watch.data, client.id, nyToday()) : null;
  const side = watch.canEdit ? (
    <>
      {watch.scheduled && client.active && <ScheduleCard watch={watch} id={client.id} everyDays={client.everyDays} domain={client.domain} />}
      <WatchLists watch={watch} clientId={client.id} />
    </>
  ) : undefined;

  return (
    <>
      <PageHeader title={client.name} subtitle={`${client.niche} · ${client.domain}${client.active ? "" : " · paused"}`} backHref="/growth/watcher" backLabel="SEO Watcher" />
      {view ? <ClientDetail view={view} side={side} /> : side}
      {watch.canEdit && (
        <>
          <SectionTitle>Website and niche</SectionTitle>
          <GlassCard>
            <WatchClientForm clientId={client.id} domain={client.domain} niche={client.niche} submitLabel={client.active ? "Save" : "Save and resume watching"} />
          </GlassCard>
        </>
      )}
    </>
  );
}
