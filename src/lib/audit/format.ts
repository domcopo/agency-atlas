// Display helpers for the audit pages. A null always prints as "not found".

import { roundMoney } from "./compute";

export const NOT_FOUND = "not found";

export function fmtNum(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return NOT_FOUND;
  return v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtUsd(v: number | null | undefined, opts: { exact?: boolean; cents?: boolean } = {}): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return NOT_FOUND;
  if (opts.cents) return `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const r = opts.exact ? Math.round(v) : roundMoney(v);
  return `${r < 0 ? "-" : ""}$${Math.abs(r).toLocaleString("en-US")}`;
}

export function fmtPct(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return NOT_FOUND;
  return `${(v * 100).toFixed(digits)}%`;
}

/** "2026-11-17" → "Nov 17, 2026" (no time zone surprises: parsed as plain parts). */
export function fmtDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  if (!y || !m || !d || m < 1 || m > 12) return iso;
  return `${months[m - 1]} ${d}, ${y}`;
}

/**
 * Short, unique column labels for competitor names: the first word, or more words when
 * two names would start the same ("Summit Ridge" vs "Summit Valley").
 */
export function shortLabels(names: string[]): string[] {
  // A website as the name ("greenvillehomebuyers.com") becomes its main part, at most 14 letters,
  // so table headings stay one line.
  const site = (n: string) => (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(n) ? n.replace(/^(www|call|go|get)\./i, "").split(".")[0]! : n);
  const cut = (n: string) => (n.length > 14 ? `${n.slice(0, 13)}…` : n);
  const words = names.map((n) => site(n.replace(/\s*\((sample|fictional)\)$/i, "")).split(/\s+/).filter(Boolean).map(cut));
  const take = words.map(() => 1);
  for (let round = 0; round < 4; round++) {
    const labels = words.map((w, i) => w.slice(0, take[i]).join(" "));
    let changed = false;
    labels.forEach((l, i) => {
      if (labels.filter((x) => x === l).length > 1 && take[i]! < words[i]!.length) {
        take[i]! += 1;
        changed = true;
      }
    });
    if (!changed) break;
  }
  return words.map((w, i) => w.slice(0, take[i]).join(" ") || names[i]!);
}
