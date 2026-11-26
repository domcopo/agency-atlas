// Colored offer badges: Website = teal, SEO = purple, Google Ads = amber (src/lib/offers.ts).

import { Pill } from "@/components/labels/labels";
import { asOffer, offerInfo } from "@/lib/offers";

export function OfferBadges({ offers, size = "normal" }: { offers: readonly string[]; size?: "normal" | "small" }) {
  const known = offers.map((o) => asOffer(o)).filter((o): o is NonNullable<typeof o> => o !== null);
  if (!known.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {known.map((id) => {
        const o = offerInfo(id);
        return (
          <Pill key={id} color={o.color} className={size === "small" ? "px-1.5 py-0 text-[10px]" : undefined}>
            {o.label}
          </Pill>
        );
      })}
    </span>
  );
}
