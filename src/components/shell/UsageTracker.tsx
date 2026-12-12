"use client";

// Owner-only usage tracking (0050, docs/USAGE_TRACKING_PLAN.md). When the page changes, works
// out which AREA of Atlas it belongs to (one word from a fixed list, src/lib/usage.ts) and
// records just that word through the logUsage server action. The page address, ids and
// anything typed never leave this file. Off while previewing a developer's view.
// Draws nothing.

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { logUsage } from "@/app/actions";
import { USAGE_RULES, usageFeature, type UsageFeature } from "@/lib/usage";

// This tab's last report per area, so quick back-and-forth sends nothing (the database also
// skips repeats within the same 10 minutes).
const lastSent = new Map<UsageFeature, number>();

export function UsageTracker({ off }: { off: boolean }) {
  const pathname = usePathname();
  useEffect(() => {
    if (off) return;
    const feature = usageFeature(pathname);
    if (!feature) return;
    const now = Date.now();
    const last = lastSent.get(feature);
    if (last !== undefined && now - last < USAGE_RULES.repeatMinutes * 60_000) return;
    lastSent.set(feature, now);
    // A missed record doesn't matter; never bother the person with it.
    logUsage(feature).catch(() => {});
  }, [pathname, off]);
  return null;
}
