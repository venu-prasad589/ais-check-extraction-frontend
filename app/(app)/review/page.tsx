"use client";
// Review: every pending classification, extraction and duplicate-file item in one list (BR-09, BR-05).
// 07 Dec 2026 (Option A): the list (All / Classification / Extraction / Duplicates) is chosen in the Review tab's menu;
// no page title, Start Review sits in the table card. Review stays oldest first (work the queue in order).
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { fmtDT, short } from "@/lib/format";
import type { ReviewItem } from "@/lib/types";
import { ReviewDialog, type Target } from "@/components/review";
import { Pager, Showing, Toolbar, usePager, useView } from "@/components/ui";

const KEYS = ["all", "cls", "ext", "dup"] as const;
type F = typeof KEYS[number];
const TYPE_LABEL = { cls: "Classification", ext: "Extraction", dup: "Duplicate file" };
const TYPE_PILL = { cls: "p-non", ext: "p-proc", dup: "p-pending" };
const VIEW_LABEL: Record<F, string> = { all: "All", cls: "Classification", ext: "Extraction", dup: "Duplicates" };

export default function ReviewPage() {
  const f = useView(KEYS);
  const [data, setData] = useState<{ counts: Record<F, number>; items: ReviewItem[] } | null>(null);
  const [open, setOpen] = useState<{ t: Target; seq: boolean } | null>(null);

  const load = useCallback(() => api<{ counts: Record<F, number>; items: ReviewItem[] }>(`/api/review?type=${f}`).then(setData).catch(() => {}), [f]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (open) return; const t = setInterval(load, 8000); return () => clearInterval(t); }, [load, open]);

  const items = data?.items || [];
  const pg = usePager(items, f);
  const startable = items.filter((i) => !(i.lock && !i.lock.mine) && !i.queued);

  return (<>
    <section className="card">
      <Toolbar left={<Showing label={VIEW_LABEL[f]} n={data?.counts[f] ?? null} />}
        right={<button className="btn primary" disabled={!startable.length}
          onClick={() => setOpen({ t: { type: startable[0].type, id: startable[0].id }, seq: true })}>Start Review ({startable.length})</button>} />
      <div className="table-wrap scroll" ref={pg.wrap}><table className="data nw"><thead><tr>
        <th>Review type</th><th>Batch</th><th>Processed</th><th>File</th><th className="r">Page</th><th />
      </tr></thead><tbody>
        {pg.rows.map((x) => (
          <tr key={x.type + x.id}>
            <td><span className={`pill ${TYPE_PILL[x.type]}`}>{TYPE_LABEL[x.type]}</span></td>
            <td className="batch-id">{x.batch}</td>
            <td className="num">{fmtDT(x.processed_at)}</td>
            <td className="mono" title={x.file}>{short(x.file)}</td>
            <td className="r num">{x.page ?? "—"}</td>
            <td className="r"><button className="btn sm outline-accent" disabled={x.queued}
              onClick={() => setOpen({ t: { type: x.type, id: x.id }, seq: true })}>Review</button></td>
          </tr>
        ))}
        {!items.length && <tr><td colSpan={6} className="empty">{data ? "Nothing waiting in this list. New items appear here as files are processed." : "Loading…"}</td></tr>}
      </tbody></table></div>
      <Pager pg={pg} order="oldest first" />
    </section>
    {open && <ReviewDialog start={open.t} filter={f} sequence={open.seq} onClose={() => { setOpen(null); load(); }} />}
  </>);
}
