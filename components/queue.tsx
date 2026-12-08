"use client";
// Shared layout of the Classification and Extraction tabs (Administrators): All / Auto / Pending /
// Manual lists, one row per item, Open in Review.
// 07 Dec 2026 (Option A): the list is chosen in the tab's menu (?f=); no page title - what is shown, search and the
// buttons are in the first row of the table card. Newest on top, 50 rows per page, reloads every 10 seconds (new rows
// get a short green highlight, or a "N new … · Show" bar when you are on page 2+ or scrolled down), and the file
// being processed right now is a grey "Processing…" row on top.
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { ReviewDialog, type Target } from "./review";
import { NewBar, Pager, ProcessingRow, SearchBox, Showing, Toolbar, useLive, usePager, useRunningFile, useView } from "./ui";

const KEYS = ["all", "auto", "pending", "manual"] as const;
type S = typeof KEYS[number];
const LABEL: Record<S, string> = { all: "All", auto: "Auto", pending: "Pending", manual: "Manual" };
export interface QueueRow { id: number; status: string; ext_id?: number }
type Data<R> = { counts: Record<S, number>; rows: R[] };

export function QueueView<R extends QueueRow>({ url, type, pendingTxt, cols, row, results, search, searchPh, what }: {
  url: string; type: "cls" | "ext"; pendingTxt: (n: number) => string;
  cols: string[]; row: (r: R) => React.ReactNode; results?: boolean;
  search: (r: R) => string; searchPh: string; what: string;
}) {
  const f = useView(KEYS);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<{ t: Target; seq: boolean } | null>(null);
  const idOf = (r: R) => (type === "ext" ? r.ext_id! : r.id);
  const keyOf = (r: R) => String(idOf(r));
  const top = useRef<() => boolean>(() => true);      // set below, once the pager exists
  const live = useLive<Data<R>>(`${url}?status=${f}`, (d) => d.rows.map(keyOf), () => top.current());
  const data = live.data;
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data?.rows || []).filter((r) => !t || search(r).toLowerCase().includes(t));
  }, [data, q, search]);
  const pg = usePager(shown, `${f}|${q}`);
  top.current = pg.atTop;
  const running = useRunningFile();
  const np = data?.counts.pending ?? 0;
  const ncols = cols.length + 1;

  return (<>
    <section className="card">
      <Toolbar
        left={<><Showing label={LABEL[f]} n={data?.counts[f] ?? null} />{np > 0 && <span className="alert">· {pendingTxt(np)}</span>}</>}
        right={<>
          <SearchBox value={q} onChange={setQ} placeholder={searchPh} />
          <Link className="btn primary" href="/review" aria-disabled={!np}
            onClick={(e) => { if (!np) e.preventDefault(); }} style={np ? undefined : { opacity: .45, pointerEvents: "none" }}>Open in Review ({np})</Link>
          {results && <Link className="btn" href="/results">See all results</Link>}
        </>} />
      <NewBar n={live.newCount} what={what} onShow={() => { live.showNew(); pg.go(1); }} />
      <div className="table-wrap scroll" ref={pg.wrap}><table className="data nw"><thead><tr>
        {cols.map((h) => <th key={h} className={h.startsWith(">") ? "r" : ""}>{h.replace(">", "")}</th>)}<th />
      </tr></thead><tbody>
        {pg.page === 1 && f === "all" && !q && <ProcessingRow f={running} cols={ncols} />}
        {pg.rows.map((r) => (
          <tr key={r.id} className={live.fresh.has(keyOf(r)) ? "new" : undefined}>{row(r)}<td className="r">
            {r.status === "pending"
              ? <button className="btn sm outline-accent" onClick={() => setOpen({ t: { type, id: idOf(r) }, seq: false })}>Review</button>
              : <button className="btn sm" onClick={() => setOpen({ t: { type, id: idOf(r) }, seq: false })}>View</button>}
          </td></tr>
        ))}
        {data && !shown.length && <tr><td colSpan={ncols} className="empty">{q ? `No row matches “${q.trim()}”.` : "Nothing here in this list."}</td></tr>}
        {!data && <tr><td colSpan={ncols} className="empty">Loading…</td></tr>}
      </tbody></table></div>
      <Pager pg={pg} />
    </section>
    {open && <ReviewDialog start={open.t} filter={type} sequence={open.seq} onClose={() => { setOpen(null); live.reload(); }} />}
  </>);
}
