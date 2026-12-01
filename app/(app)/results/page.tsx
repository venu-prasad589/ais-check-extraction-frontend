"use client";
// Results (BR-12): the final output, one row per check. Export Excel (BR-13).
// 26 Nov 2026: Payor Address column removed from this table (all roles) and from the Excel export.
// 01 Dec 2026: check image in each row (click for a larger view next to the values) and Batch Number column
// (also in the Excel export) - Reviewers compare the check with the extracted data here, not in Extraction.
// 01 Dec 2026: a filter on every column; Export writes exactly the rows shown (e.g. one batch of the day).
// The filters live only in this page: leaving the Results tab clears them. The date range is kept for the session.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, download, errMsg } from "@/lib/api";
import { fmtCheckDate, fmtD, fmtDT, rLabel, usd, short, todayRange, type Range } from "@/lib/format";
import type { ExtView, FieldKey } from "@/lib/types";
import { DateRange } from "@/components/daterange";
import { SmallModal } from "@/components/modal";
import { useApp } from "@/components/providers";
import { ReviewDialog } from "@/components/review";

type S = "all" | "auto" | "manual" | "pending";
interface Res { from: string; to: string; counts: Record<S | "error", number>; rows: ExtView[] }
const PILL: Record<string, [string, string]> = {
  auto: ["p-auto", "Auto-approved"], manual: ["p-manual", "Manually approved"], pending: ["p-pending", "Pending review"],
  queued: ["p-pending", "Pending review"], error: ["p-excluded", "Error"],
};
const statusText = (e: ExtView) => (PILL[e.status] || ["", e.status_label])[1];

// ---- column filters --------------------------------------------------------------------------------------
type ListKey = "batch" | "page" | "status" | "by";
type TextKey = "file" | "payor" | "pay_to" | "check_no" | "check_date" | "processed";
interface Filters { lists: Record<ListKey, string[]>; text: Record<TextKey, string>; min: string; max: string }
const NO_FILTERS: Filters = {
  lists: { batch: [], page: [], status: [], by: [] },
  text: { file: "", payor: "", pay_to: "", check_no: "", check_date: "", processed: "" },
  min: "", max: "",
};
const LIST_VALUE: Record<ListKey, (e: ExtView) => string> = {
  batch: (e) => e.batch, page: (e) => String(e.page), status: statusText, by: (e) => e.reviewed_by || "(none)",
};
const TEXT_VALUE: Record<TextKey, (e: ExtView) => string> = {
  file: (e) => e.file, payor: (e) => e.values.payor || "", pay_to: (e) => e.values.pay_to || "",
  check_no: (e) => e.values.check_no || "", check_date: (e) => fmtCheckDate(e.values.check_date), processed: (e) => fmtDT(e.processed_at),
};
const LIST_LABEL: Record<ListKey, string> = { batch: "Batch Number", page: "Page", status: "Status", by: "Reviewed By" };
const TEXT_LABEL: Record<TextKey, string> = {
  file: "File Name", payor: "Payor Name", pay_to: "Pay To", check_no: "Check Number", check_date: "Check Date", processed: "Processed At",
};

function matches(e: ExtView, fl: Filters) {
  for (const k of Object.keys(fl.lists) as ListKey[])
    if (fl.lists[k].length && !fl.lists[k].includes(LIST_VALUE[k](e))) return false;
  for (const k of Object.keys(fl.text) as TextKey[]) {
    const t = fl.text[k].trim().toLowerCase();
    if (t && !TEXT_VALUE[k](e).toLowerCase().includes(t)) return false;
  }
  const a = Number(e.values.amount);
  if (fl.min.trim() !== "" && !(a >= Number(fl.min))) return false;
  if (fl.max.trim() !== "" && !(a <= Number(fl.max))) return false;
  return true;
}

/** The filters in words, for the export popup and the audit log. */
function describe(fl: Filters, status: S, q: string) {
  const parts: string[] = [];
  for (const k of Object.keys(fl.lists) as ListKey[]) if (fl.lists[k].length) parts.push(`${LIST_LABEL[k]}: ${fl.lists[k].join(", ")}`);
  for (const k of Object.keys(fl.text) as TextKey[]) if (fl.text[k].trim()) parts.push(`${TEXT_LABEL[k]} contains “${fl.text[k].trim()}”`);
  if (fl.min.trim()) parts.push(`Check Amount ≥ ${usd(fl.min)}`);
  if (fl.max.trim()) parts.push(`Check Amount ≤ ${usd(fl.max)}`);
  if (status !== "all") parts.push(`Status button: ${PILL[status][1]}`);
  if (q.trim()) parts.push(`Search: “${q.trim()}”`);
  return parts;
}

const RANGE_KEY = "ais-results-range";
function savedRange(): Range {
  try {
    const v = JSON.parse(sessionStorage.getItem(RANGE_KEY) || "null");
    if (v && /^\d{4}-\d{2}-\d{2}$/.test(v.from) && /^\d{4}-\d{2}-\d{2}$/.test(v.to)) return v;
  } catch { /* storage blocked */ }
  return todayRange();
}

export default function ResultsPage() {
  const [r, setRange] = useState<Range>(savedRange);
  const [f, setF] = useState<S>("all");
  const [q, setQ] = useState("");
  const [fl, setFl] = useState<Filters>(NO_FILTERS);
  const [data, setData] = useState<Res | null>(null);
  const [rev, setRev] = useState<number | null>(null);
  const [exp, setExp] = useState(false);
  const [img, setImg] = useState<ExtView | null>(null);

  const setR = (v: Range) => {
    setRange(v);
    try { sessionStorage.setItem(RANGE_KEY, JSON.stringify(v)); } catch { /* storage blocked */ }
  };
  const load = useCallback(() => {
    const p = new URLSearchParams({ from: r.from, to: r.to, status: f, q });
    api<Res>(`/api/results?${p}`).then(setData).catch(() => {});
  }, [r, f, q]);
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);

  const loaded = useMemo(() => data?.rows || [], [data]);
  const rows = useMemo(() => loaded.filter((e) => matches(e, fl)), [loaded, fl]);
  const options = useMemo(() => {
    const o = {} as Record<ListKey, string[]>;
    for (const k of Object.keys(LIST_VALUE) as ListKey[]) {
      const vals = [...new Set(loaded.map(LIST_VALUE[k]))];
      o[k] = k === "page" ? vals.sort((a, b) => +a - +b) : vals.sort();
    }
    return o;
  }, [loaded]);
  const colActive = JSON.stringify(fl) !== JSON.stringify(NO_FILTERS);
  const anyFilter = colActive || f !== "all" || !!q.trim();
  const all = data?.counts.all ?? 0;
  const setList = (k: ListKey, v: string[]) => setFl((x) => ({ ...x, lists: { ...x.lists, [k]: v } }));
  const setText = (k: TextKey, v: string) => setFl((x) => ({ ...x, text: { ...x.text, [k]: v } }));
  const clearAll = () => { setFl(NO_FILTERS); setF("all"); setQ(""); };
  const txt = (k: TextKey) => (
    <input className="input col-filter" value={fl.text[k]} onChange={(e) => setText(k, e.target.value)}
      placeholder="Filter…" aria-label={`Filter ${TEXT_LABEL[k]}`} />
  );
  const lst = (k: ListKey) => <MultiFilter label={LIST_LABEL[k]} options={options[k]} value={fl.lists[k]} onChange={(v) => setList(k, v)} />;

  return (<>
    <div className="page-head">
      <div><h1>Results</h1>{!!data?.counts.pending && <p className="alert">{data.counts.pending} check(s) still pending review</p>}</div>
      <div className="actions"><DateRange value={r} onChange={setR} />
        <button className="btn primary" onClick={() => setExp(true)}>⤓ Export Excel{anyFilter ? " (filtered)" : ""}</button></div>
    </div>
    <div className="filters">
      {([["all", "All"], ["auto", "Auto-approved"], ["manual", "Manually approved"], ["pending", "Pending review"]] as [S, string][]).map(([k, l]) => (
        <button key={k} className="chip" aria-pressed={f === k} onClick={() => setF(k)}>{l}<b className="num">{data?.counts[k] ?? 0}</b></button>
      ))}
      <span className="spacer" />
      {anyFilter && <button className="btn sm" onClick={clearAll}>✕ Clear filters</button>}
      <input className="input" style={{ maxWidth: 280 }} placeholder="Search payor, check #, file or batch" aria-label="Search results" value={q} onChange={(e) => setQ(e.target.value)} />
    </div>
    <div className="table-wrap"><table className="data res"><thead><tr>
      <th>Check</th><th>Batch Number</th><th>File Name</th><th className="r">Page</th><th>Payor Name</th><th>Pay To</th><th>Check Number</th>
      <th>Check Date</th><th className="r">Check Amount</th><th>Status</th><th>Reviewed By</th><th>Processed At</th>
    </tr><tr className="filter-row">
      <th /><th>{lst("batch")}</th><th>{txt("file")}</th><th>{lst("page")}</th><th>{txt("payor")}</th><th>{txt("pay_to")}</th>
      <th>{txt("check_no")}</th><th>{txt("check_date")}</th>
      <th><div className="amt-filter">
        <input className="input col-filter" inputMode="decimal" placeholder="Min" aria-label="Lowest check amount" value={fl.min} onChange={(e) => setFl((x) => ({ ...x, min: e.target.value }))} />
        <input className="input col-filter" inputMode="decimal" placeholder="Max" aria-label="Highest check amount" value={fl.max} onChange={(e) => setFl((x) => ({ ...x, max: e.target.value }))} />
      </div></th>
      <th>{lst("status")}</th><th>{lst("by")}</th><th>{txt("processed")}</th>
    </tr></thead><tbody>
      {rows.map((e) => {
        const pend = e.status === "pending";
        const lo = (k: FieldKey) => (pend && e.low_fields.includes(k) ? { background: "var(--warn-soft)" } : undefined);
        const st = PILL[e.status] || ["", e.status_label];
        return (
          <tr key={e.ext_id} onClick={pend ? () => setRev(e.ext_id) : undefined} style={pend ? { cursor: "pointer" } : undefined} title={pend ? "Open review" : undefined}>
            <td className="thumb">
              <button className="chk-thumb" title="View the check" aria-label={`View check, ${e.file} page ${e.page}`}
                onClick={(ev) => { ev.stopPropagation(); setImg(e); }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/pages/${e.id}/image?w=264&crop=true`} alt="" loading="lazy" />
              </button>
            </td>
            <td className="batch-id">{e.batch}</td>
            <td className="mono" title={e.file}>{short(e.file)}</td><td className="r num">{e.page}</td>
            <td style={lo("payor")}>{e.values.payor}</td>
            <td style={lo("pay_to")}>{e.values.pay_to}</td>
            <td className="num" style={lo("check_no")}>{e.values.check_no}</td>
            <td className="num" style={lo("check_date")}>{fmtCheckDate(e.values.check_date)}</td>
            <td className="r num" style={lo("amount")}>{usd(e.values.amount)}</td>
            <td><span className={`pill ${st[0]}`}>{st[1]}</span></td>
            <td className="muted">{e.reviewed_by || ""}</td><td className="num muted">{fmtDT(e.processed_at)}</td>
          </tr>
        );
      })}
      {data && !rows.length && <tr><td colSpan={12} className="empty">
        {!all ? `No checks were processed on ${rLabel(r)}.` : "No checks match these filters."}</td></tr>}
      {!data && <tr><td colSpan={12} className="empty">Loading…</td></tr>}
    </tbody></table></div>
    <div className="foot">{rows.length} of {all} check(s) shown · click a check image to enlarge it · pending rows open the review screen when clicked</div>
    {rev != null && <ReviewDialog start={{ type: "ext", id: rev }} onClose={() => { setRev(null); load(); }} />}
    {img && <CheckModal e={img} onClose={() => setImg(null)} />}
    {exp && <ExportModal range={r} rows={rows} filtered={anyFilter} desc={describe(fl, f, q)}
      batch={fl.lists.batch.length === 1 ? fl.lists.batch[0] : null} onClose={() => setExp(false)} />}
  </>);
}

/** Tick-box filter (Batch Number, Page, Status, Reviewed By). The list opens over the table (fixed position,
 *  so the table's scroll box does not cut it off) and closes on a click outside, Esc or scrolling. */
function MultiFilter({ label, options, value, onChange }: { label: string; options: string[]; value: string[]; onChange: (v: string[]) => void }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pos) return;
    const close = (ev: Event) => {
      if (ev.type === "keydown" && (ev as KeyboardEvent).key !== "Escape") return;
      if (ev.type === "mousedown" && (box.current?.contains(ev.target as Node) || btn.current?.contains(ev.target as Node))) return;
      if (ev.type === "scroll" && box.current?.contains(ev.target as Node)) return;
      setPos(null);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close);
      window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close);
    };
  }, [pos]);
  const open = () => {
    if (pos) return setPos(null);
    const b = btn.current!.getBoundingClientRect();
    setPos({ top: b.bottom + 4, left: Math.max(8, Math.min(b.left, window.innerWidth - 268)) });
  };
  const toggle = (o: string) => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o]);
  return (<>
    <button ref={btn} className={`input col-filter multi ${value.length ? "on" : ""}`} onClick={open} aria-haspopup="listbox"
      aria-expanded={!!pos} aria-label={`Filter ${label}`}>
      <span>{!value.length ? "All" : value.length === 1 ? value[0] : `${value.length} selected`}</span><span aria-hidden="true">▾</span>
    </button>
    {pos && <div ref={box} className="multi-pop" style={{ top: pos.top, left: pos.left }} role="listbox" aria-multiselectable="true" aria-label={label}>
      <div className="multi-acts">
        <button className="btn sm" onClick={() => onChange(options)} disabled={!options.length}>Select all</button>
        <button className="btn sm" onClick={() => onChange([])} disabled={!value.length}>Clear</button>
      </div>
      {!options.length && <div className="faint" style={{ padding: "6px 4px" }}>No values for these dates</div>}
      {options.map((o) => (
        <label key={o} className="multi-opt"><input type="checkbox" checked={value.includes(o)} onChange={() => toggle(o)} /><span>{o}</span></label>
      ))}
      {value.filter((v) => !options.includes(v)).map((o) => (     // picked earlier, not in these dates
        <label key={o} className="multi-opt faint"><input type="checkbox" checked onChange={() => toggle(o)} /><span>{o} (not in these dates)</span></label>
      ))}
    </div>}
  </>);
}

/** 01 Dec 2026: the check (MICR line blacked out by the API) above the extracted values, to compare them. */
function CheckModal({ e, onClose }: { e: ExtView; onClose: () => void }) {
  const [full, setFull] = useState(false);
  const [bad, setBad] = useState(false);
  const v = e.values;
  return (
    <SmallModal title="Check image" sub={<>Batch <span className="mono">{e.batch}</span> · {e.file} · page {e.page}</>} width={1000} onClose={onClose}>
      {bad ? <div className="infobar">The page image is not available.</div> : (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="chk-big" src={`/api/pages/${e.id}/image${full ? "" : "?crop=true"}`} alt={`Check, ${e.file} page ${e.page}`} onError={() => setBad(true)} />
      )}
      <dl className="chk-vals">
        <dt>Payor Name</dt><dd>{v.payor}</dd><dt>Pay To</dt><dd>{v.pay_to}</dd>
        <dt>Check Number</dt><dd className="num">{v.check_no}</dd><dt>Check Date</dt><dd className="num">{fmtCheckDate(v.check_date)}</dd>
        <dt>Check Amount</dt><dd className="num">{usd(v.amount)}</dd><dt>Status</dt><dd>{statusText(e)}</dd>
      </dl>
      <div className="actions" style={{ justifyContent: "space-between" }}>
        <button className="btn" onClick={() => { setBad(false); setFull((x) => !x); }}>{full ? "Show the check only" : "Show the whole page"}</button>
        <button className="btn" onClick={onClose}>Close</button>
      </div>
    </SmallModal>
  );
}

/** Export: the date range of the table and exactly the rows shown (all the day's checks when no filter is set). */
function ExportModal({ range, rows, filtered, desc, batch, onClose }: {
  range: Range; rows: ExtView[]; filtered: boolean; desc: string[]; batch: string | null; onClose: () => void;
}) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const pending = rows.filter((e) => e.status === "pending" || e.status === "queued").length;
  const dd = (k: string) => fmtD(k).split("/").map((v) => v.padStart(2, "0")).join(".");
  const name = `Morgan_Check_Results_${dd(range.from)}${range.from === range.to ? "" : "-" + dd(range.to)}` +
    (filtered ? (batch ? `_Batch_${batch}` : "_Filtered") : "") + ".xlsx";
  const go = async () => {
    setBusy(true);
    const p = new URLSearchParams({ from: range.from, to: range.to });
    if (filtered) {
      p.set("ids", rows.map((e) => e.ext_id).join(","));
      if (batch) p.set("batch", batch);
      p.set("filters", desc.join("; ").slice(0, 500));
    }
    try { const d = await download(`/api/results/export?${p}`); toast(`Downloaded ${d.name} · ${d.rows} rows`); onClose(); }
    catch (e) { toast(errMsg(e)); setBusy(false); }
  };
  return (
    <SmallModal title="Export to Excel" sub={filtered ? "The checks shown in the table, with the filters below" : "Every check processed in the selected date range"} onClose={onClose}>
      {!rows.length && <div className="infobar">No checks to export{filtered ? " with these filters" : ` for ${rLabel(range)}`}, so no file is created.</div>}
      {pending > 0 && <div className="lockbar">{pending} of {rows.length} checks still need review. They are included with Status “Pending review”.</div>}
      <div style={{ fontSize: 13, background: "var(--sunk)", borderRadius: 8, padding: "12px 14px", lineHeight: 1.7 }}>
        <strong>Dates</strong> {rLabel(range)}<br />
        <strong>Filters</strong> {filtered ? desc.join(" · ") : "None - all checks"}<br />
        <strong>File</strong> {name}<br /><strong>Rows</strong> <span className="num">{rows.length}</span><br />
        <strong>Columns</strong> Batch Number, File Name, Page, Payor Name, Pay To, Check Number, Check Date, Check Amount, Status, Reviewed By, Processed At
      </div>
      <div className="faint" style={{ fontSize: 12.5 }}>To export other dates, change the dates above the table first.</div>
      <div className="actions" style={{ justifyContent: "flex-end" }}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!rows.length || busy} onClick={go}>{pending ? "Export anyway" : "Export"}</button>
      </div>
    </SmallModal>
  );
}
