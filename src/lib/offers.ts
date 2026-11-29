// The agency's three offers (docs/SALES_COMMAND_CENTER_PLAN.md). One list used everywhere:
// badges, monthly value, MRR, commission. Prices are the published monthly prices; the
// owner can override a deal's monthly value. Pure.

export const SALES_OFFERS = [
  { id: "website", label: "Website", monthlyUsd: 97, color: "teal" },
  { id: "seo", label: "SEO", monthlyUsd: 297, color: "violet" },
  { id: "ads", label: "Google Ads", monthlyUsd: 1500, color: "amber" },
] as const;

export type OfferId = (typeof SALES_OFFERS)[number]["id"];
export const OFFER_IDS: readonly OfferId[] = SALES_OFFERS.map((o) => o.id);

export function asOffer(v: string): OfferId | null {
  return (OFFER_IDS as readonly string[]).includes(v) ? (v as OfferId) : null;
}

export function offerInfo(id: OfferId) {
  return SALES_OFFERS.find((o) => o.id === id)!;
}

/** Known offers only, no repeats, in the standard order. */
export function cleanOffers(values: readonly string[]): OfferId[] {
  const set = new Set(values.map((v) => asOffer(v)).filter((v): v is OfferId => v !== null));
  return OFFER_IDS.filter((id) => set.has(id));
}

/** Monthly value of a deal: the owner's override when set, else the sum of its offers' prices. */
export function dealMonthlyUsd(offers: readonly OfferId[], overrideUsd: number | null = null): number {
  if (overrideUsd !== null && Number.isFinite(overrideUsd) && overrideUsd >= 0) return Math.round(overrideUsd * 100) / 100;
  return offers.reduce((n, id) => n + offerInfo(id).monthlyUsd, 0);
}

/** "$1,894/mo" */
export function formatMonthly(usd: number): string {
  return `$${Math.round(usd).toLocaleString("en-US")}/mo`;
}
