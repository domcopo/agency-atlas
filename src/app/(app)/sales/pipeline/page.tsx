// The full pipeline board (docs/SALES_COMMAND_CENTER_PLAN.md piece 1): every card, with
// filters. The Sales page shows the same board with fewer cards per column.

import type { Metadata } from "next";
import { PipelineSection, type PipelineParams } from "@/components/pipeline/PipelineSection";
import { PageHeader } from "@/components/shell/PageHeader";
import { RoleNotice } from "@/components/shell/RoleNotice";
import { getMember, usesDatabase } from "@/lib/data-source";
import { isLead } from "@/lib/roles";

export const metadata: Metadata = { title: "Pipeline" };

export default async function PipelinePage({ searchParams }: { searchParams: Promise<PipelineParams> }) {
  const me = usesDatabase() ? await getMember() : null;
  if (usesDatabase() && !isLead(me?.role) && me?.role !== "sales") return <RoleNotice title="Pipeline" />;
  const params = await searchParams;
  return (
    <>
      <PageHeader title="Pipeline" subtitle="Every Scout prospect, from scouted to won." backHref="/sales" backLabel="Sales" />
      <PipelineSection params={params} path="/sales/pipeline" limit={60} full />
    </>
  );
}
