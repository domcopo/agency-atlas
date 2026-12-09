"use client";

// 27-touch timeline (client drawer): the months already behind the client fold away behind
// one "Show earlier months" button, closed by default. A real <button> with aria-expanded,
// so it works with the keyboard and screen readers. Display only: nothing is saved.

import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/format";

export function EarlierMonths({ count, children }: { count: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="mt-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="pressable flex min-h-11 items-center gap-1.5 text-xs font-semibold text-violet"
      >
        <ChevronDown aria-hidden className={cn("size-4 transition-transform motion-reduce:transition-none", open && "rotate-180")} />
        {open ? "Hide earlier months" : `Show earlier months (${count})`}
      </button>
      <div id={id} hidden={!open}>
        {children}
      </div>
    </div>
  );
}
