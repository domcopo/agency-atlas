// The pipeline on the Sales page and on /sales/pipeline: filters (rep for the owner, county,
// offer), then the board. Read through data-source, so the database decides which cards
// come back (a salesperson: their own + the unclaimed pool). Filters are a plain GET form.

import { Plus } from "lucide-react";
import Link from "next/link";
import { PipelineBoard } from "@/components/pipeline/PipelineBoard";
import { Provenance } from "@/components/labels/labels";
import { SectionTitle } from "@/components/shell/PageHeader";
import { getPipeline } from "@/lib/data-source";
import { SALES_OFFERS } from "@/lib/offers";
import { buildBoard, type BoardFilter } from "@/lib/pipeline";

const select = "min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-white/5 px-3 text-sm text-ink sm:flex-none";

export interface PipelineParams {
  rep?: string;
  county?: string;
  offer?: string;
}

export async function PipelineSection({ params, path, limit, full = false }: { params: PipelineParams; path: string; limit: number; full?: boolean }) {
  const data = await getPipeline();
  if (data.source === "none") {
    return (
      <section>
        <SectionTitle>Pipeline</SectionTitle>
        <p className="glass rounded-3xl px-4 py-3 text-sm text-muted">The pipeline needs Scout set up first (0024 SQL).</p>
      </section>
    );
  }
  const owner = data.role === "owner";
  const filter: BoardFilter = {
    rep: owner && params.rep && (params.rep === "pool" || data.reps.some((r) => r.id === params.rep)) ? params.rep : null,
    county: params.county && data.counties.includes(params.county) ? params.county : null,
    offer: params.offer && SALES_OFFERS.some((o) => o.id === params.offer) ? params.offer : null,
  };
  const columns = buildBoard(data.cards, filter);
  const filtered = Boolean(filter.rep || filter.county || filter.offer);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const qs = new URLSearchParams(Object.entries(filter).filter((e): e is [string, string] => Boolean(e[1]))).toString();

  return (
    <section>
      <SectionTitle
        aside={
          data.source === "sample" ? (
            <Provenance kind="sample" />
          ) : full ? (
            owner ? <Link href="/sales/setup" className="font-semibold text-violet">Set up Sales</Link> : undefined
          ) : (
            <Link href={`/sales/pipeline${qs ? `?${qs}` : ""}`} className="font-semibold text-violet">Full board</Link>
          )
        }
      >
        Pipeline
      </SectionTitle>
      <form method="get" action={path} className="mb-2 flex flex-wrap items-center gap-2">
        {owner && data.reps.length > 0 && (
          <select name="rep" defaultValue={filter.rep ?? ""} aria-label="Filter by rep" className={select}>
            <option value="">Every rep</option>
            <option value="pool">Not given out</option>
            {data.reps.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        )}
        {data.counties.length > 0 && (
          <select name="county" defaultValue={filter.county ?? ""} aria-label="Filter by county" className={select}>
            <option value="">Every county</option>
            {data.counties.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
        <select name="offer" defaultValue={filter.offer ?? ""} aria-label="Filter by offer" className={select}>
          <option value="">Every offer</option>
          {SALES_OFFERS.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
        <button type="submit" className="pressable min-h-11 rounded-xl border border-line bg-white/5 px-4 text-sm font-semibold">
          Filter
        </button>
        {filtered && (
          <Link href={path} className="pressable inline-flex min-h-11 items-center px-2 text-xs font-semibold text-violet">
            Clear
          </Link>
        )}
      </form>
      {data.cards.length === 0 ? (
        <div className="glass rounded-3xl px-4 py-5 text-sm text-muted">
          <p>No prospects yet. Start a Scout run to fill the board.</p>
          <Link href="/sales/scout/new" className="pressable mt-3 inline-flex min-h-11 items-center gap-1 rounded-xl bg-violet-deep px-4 text-sm font-semibold text-ink">
            <Plus aria-hidden className="size-4" /> Start a run
          </Link>
        </div>
      ) : (
        <>
          {data.source === "real" && !data.canMove && <p className="mb-1 px-1 text-[11px] text-amber">Moving cards needs one setup step first (0042 SQL). The board is read-only until then.</p>}
          {data.source === "sample" && <p className="mb-1 px-1 text-[11px] text-faint">Demo mode: fictional cards, and they don&apos;t move.</p>}
          <PipelineBoard columns={columns} role={data.role} me={data.me} names={data.names} canMove={data.canMove} sample={data.source === "sample"} today={today} limit={limit} fullHref={full ? undefined : `/sales/pipeline${qs ? `?${qs}` : ""}`} />
          <p className="mt-1 px-1 text-[11px] text-faint">
            Scout prospects only; GoHighLevel leads keep their own stages there. {data.role === "sales" ? "You see your cards and the shared pool." : "Drag on a computer, or use Move to… on any card."} Values are list prices unless the owner set one.
          </p>
        </>
      )}
    </section>
  );
}
