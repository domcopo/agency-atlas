// Audit requests (docs/AUDIT_REQUESTS_PLAN.md, 0043). Owner and managers see all; a salesperson
// the ones they asked for; a developer only the ones assigned to them (the database decides).

import type { Metadata } from "next";
import { RequestList } from "@/components/audit/requests/RequestList";
import { PageHeader, SectionTitle } from "@/components/shell/PageHeader";
import { RoleNotice } from "@/components/shell/RoleNotice";
import { isOpenRequest } from "@/lib/audit/request";
import { getAuditRequests, getMember, getToday, usesDatabase } from "@/lib/data-source";
import { isLead } from "@/lib/roles";

export const metadata: Metadata = { title: "Audit requests" };

export default async function AuditRequestsPage() {
  const me = usesDatabase() ? await getMember() : null;
  if (!me || (!isLead(me.role) && me.role !== "sales" && me.role !== "developer")) return <RoleNotice title="Audit requests" />;
  const { ready, items } = await getAuditRequests();
  const today = getToday();
  const open = items.filter((i) => isOpenRequest(i.status));
  const closed = items.filter((i) => !isOpenRequest(i.status)).slice(0, 30);
  const dev = me.role === "developer";
  return (
    <div className="lg:max-w-4xl">
      <PageHeader
        title="Audit requests"
        subtitle={dev ? "Full audits to run in the Claude Project. Copy the brief, run it, add the Drive link." : "Full audits run in the Claude Project. Ask from a saved SEO audit."}
        backHref={dev ? "/work" : "/audits"}
        backLabel={dev ? "Work" : "Audits"}
      />
      {!ready ? (
        <p className="glass rounded-3xl px-4 py-3 text-sm text-muted">Audit requests need one setup step first (0043 SQL).</p>
      ) : (
        <>
          <RequestList items={open} today={today} empty={dev ? "Nothing to run right now." : "No open requests. Open a saved SEO audit and tap Request full audit."} />
          {closed.length > 0 && (
            <>
              <SectionTitle>Done and cancelled</SectionTitle>
              <RequestList items={closed} today={today} empty="" />
            </>
          )}
        </>
      )}
    </div>
  );
}
