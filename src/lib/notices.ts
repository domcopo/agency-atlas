// Where a notice points (Notices page). Pure and shared: the page uses it to show which notices
// go somewhere, and openNotice (src/app/actions.ts) uses it on the STORED notice, so the
// destination never comes from the browser. null = nowhere to go (stay on Notices).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function noticeHref(kind: string, actionId: string | null): string | null {
  if (kind === "audit_request" || kind === "audit_ready") return "/audits/requests";
  // A work order reassigned away can't be opened any more, so it isn't a link.
  if (kind === "unassigned") return null;
  return actionId && UUID.test(actionId) ? `/work/orders/${actionId}` : null;
}
