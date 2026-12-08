"use client";
// Results (BR-12): the final output, one row per check. Export Excel (BR-13).
// 26 Nov 2026: Payor Address column removed from this table (all roles) and from the Excel export.
// 01 Dec 2026: check image in each row (click for a larger view next to the values) and Batch Number column
// (also in the Excel export) - Reviewers compare the check with the extracted data here, not in Extraction.
// 01 Dec 2026: a filter on every column; Export writes exactly the rows shown (e.g. one batch of the day).
// The filters live only in this page: leaving the Results tab clears them. The date range is kept for the session.
// 02 Dec 2026: the check image column became a "View check" link; Batch Number is filtered from a filter icon in its
// header (searchable list, one or more batches); Page has no filter.
// 07 Dec 2026 (Option A): no page title; the list (All / Auto-approved / Manually approved / Pending review) is chosen in
// the Results tab's menu; the Check column is gone - the whole row opens the check; newest first, 50 rows per page.
// Column order (07 Dec 2026): Batch Number, Processed At, File Name, then the rest; the file name is plain text.
// 07 Dec 2026 (later): no "click any row" hint; for a manually approved check the check view has a "Why reviewed" list
// next to Status.
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, download, errMsg } from "@/lib/api";
import { fmtCheckDate, fmtD, fmtDT, pct, rLabel, usd, short, todayRange, type Range } from "@/lib/format";
import type { ExtView, FieldKey } from "@/lib/types";
import { DateRange } from "@/components/daterange";
import { SmallModal } from "@/components/modal";
import { useApp } from "@/components/providers";
import { ReviewDialog } from "@/components/review";
import { NewBar, Pager, SearchBox, Showing, Toolbar, useLive, usePager, useView } from "@/components/ui";

const STATUS_KEYS = ["all", "auto", "manual", "pending"] as const;
type S = typeof STATUS_KEYS[number];
const STATUS_LABEL: Record<S, string> = { all: "All", auto: "Auto-approved", manual: "Manually approved", pending: "Pending review" };
interface Res { from: string; to: string; counts: Record<S | "error", number>; rows: ExtView[] }
const PILL: Record<string, [string, string]> = {
  auto: ["p-auto", "Auto-approved"], manual: ["p-manual", "Manually approved"], pending: ["p-pending", "Pending review"],
  queued: ["p-pending", "Pending review"], error: ["p-excluded", "Error"],
};
const statusText = (e: ExtView) => (PILL[e.status] || ["", e.status_label])[1];

// ---- column filters --------------------------------------------------------------------------------------
// 02 Dec 2026: every column (except Check and Page) is filtered from a filter icon in its header: a searchable
// list of the values shown, one or more can be ticked.
type ListKey = "batch" | "file" | "payor" | "pay_to" | "check_no" | "check_date" | "amount" | "status" | "by" | "processed";
interface Filters { lists: Record<ListKey, string[]> }
const BLANK = "(blank)";
const LIST_VALUE: Record<ListKey, (e: ExtView) => string> = {
  batch: (e) => e.batch, file: (e) => e.file, payor: (e) => e.values.payor || BLANK, pay_to: (e) => e.values.pay_to || BLANK,
  check_no: (e) => e.values.check_no || BLANK, check_date: (e) => fmtCheckDate(e.values.check_date) || BLANK,
  amount: (e) => (e.values.amount ? usd(e.values.amount) : BLANK), status: statusText, by: (e) => e.reviewed_by || "(none)",
  processed: (e) => fmtDT(e.processed_at),
};
const LIST_LABEL: Record<ListKey, string> = {
  batch: "Batch Number", file: "File Name", payor: "Payor Name", pay_to: "Pay To", check_no: "Check Number",
  check_date: "Check Date", amount: "Check Amount", status: "Status", by: "Reviewed By", processed: "Processed At",
};
const KEYS = Object.keys(LIST_LABEL) as ListKey[];
const NO_FILTERS: Filters = { lists: Object.fromEntries(KEYS.map((k) => [k, []])) as unknown as Record<ListKey, string[]> };
// The list order: amounts by value, dates by date, the rest A-Z.
const num = (v: string) => Number(v.replace(/[^0-9.-]/g, "")) || 0;
const when = (v: string) => Date.parse(v) || 0;
const SORT: Partial<Record<ListKey, (a: string, b: string) => number>> = {
  amount: (a, b) => num(a) - num(b), check_date: (a, b) => when(a) - when(b), processed: (a, b) => when(b) - when(a),
};

function matches(e: ExtView, fl: Filters) {
  for (const k of KEYS)
    if (fl.lists[k].length && !fl.lists[k].includes(LIST_VALUE[k](e))) return false;
  return true;
}

/** The filters in words, for the export popup and the audit log. */
function describe(fl: Filters, status: S, q: string) {
  const parts: string[] = [];
  for (const k of KEYS) if (fl.lists[k].length) parts.push(`${LIST_LABEL[k]}: ${fl.lists[k].join(", ")}`);
  if (status !== "all") parts.push(`List: ${PILL[status][1]}`);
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
  const router = useRouter();
  const f = useView(STATUS_KEYS);
  const [r, setRange] = useState<Range>(savedRange);
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");                     // the search sent to the API, 250 ms after typing stops
  const [fl, setFl] = useState<Filters>(NO_FILTERS);
  const [rev, setRev] = useState<number | null>(null);
  const [exp, setExp] = useState(false);
  const [img, setImg] = useState<ExtView | null>(null);
  useEffect(() => { const t = setTimeout(() => setDq(q), q ? 250 : 0); return () => clearTimeout(t); }, [q]);

  const setR = (v: Range) => {
    setRange(v);
    try { sessionStorage.setItem(RANGE_KEY, JSON.stringify(v)); } catch { /* storage blocked */ }
  };
  // 07 Dec 2026: reloads every 10 seconds; new checks come in on top (newest first).
  const top = useRef<() => boolean>(() => true);
  const live = useLive<Res>(`/api/results?${new URLSearchParams({ from: r.from, to: r.to, status: f, q: dq })}`,
    (d) => d.rows.map((e) => String(e.ext_id)), () => top.current());
  const data = live.data;

  const loaded = useMemo(() => [...(data?.rows || [])].sort((a, b) =>
    (Date.parse(b.processed_at) || 0) - (Date.parse(a.processed_at) || 0) || b.page - a.page || b.ext_id - a.ext_id), [data]);
  const rows = useMemo(() => loaded.filter((e) => matches(e, fl)), [loaded, fl]);
  const pg = usePager(rows, `${r.from}|${r.to}|${f}|${dq}|${JSON.stringify(fl)}`);
  top.current = pg.atTop;
  const options = useMemo(() => {
    const o = {} as Record<ListKey, string[]>;
    for (const k of KEYS) o[k] = [...new Set(loaded.map(LIST_VALUE[k]))].sort(SORT[k] || ((a, b) => a.localeCompare(b)));
    return o;
  }, [loaded]);
  const colActive = JSON.stringify(fl) !== JSON.stringify(NO_FILTERS);
  const anyFilter = colActive || f !== "all" || !!q.trim();
  const all = data?.counts.all ?? 0;
  const setList = (k: ListKey, v: string[]) => setFl((x) => ({ ...x, lists: { ...x.lists, [k]: v } }));
  const clearAll = () => { setFl(NO_FILTERS); setQ(""); if (f !== "all") router.replace("/results?f=all", { scroll: false }); };
  const head = (label: string, k?: ListKey, cls?: string) => (
    <th className={cls}>{k ? <span className="th-filter">{label}
      <MultiFilter label={label} options={options[k]} value={fl.lists[k]} onChange={(v) => setList(k, v)} /></span> : label}</th>
  );
  // 07 Dec 2026: the whole row opens the check (a pending check opens the review screen); no separate Check column.
  const openRow = (e: ExtView) => (e.status === "pending" ? setRev(e.ext_id) : setImg(e));

  return (<>
    <section className="card">
      <Toolbar
        left={<><Showing label={STATUS_LABEL[f]} n={data ? (colActive ? rows.length : data.counts[f]) : null} />
          {!!data?.counts.pending && <span className="alert">· {data.counts.pending} still pending review</span>}</>}
        right={<>
          {anyFilter && <button className="btn" onClick={clearAll}>✕ Clear filters</button>}
          <SearchBox value={q} onChange={setQ} placeholder="Search payor, check #, file or batch" />
          <DateRange value={r} onChange={setR} />
          <button className="btn primary" onClick={() => setExp(true)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
            Export Excel{anyFilter ? " (filtered)" : ""}</button>
        </>} />
      <NewBar n={live.newCount} what="checks" onShow={() => { live.showNew(); pg.go(1); }} />
      <div className="table-wrap scroll" ref={pg.wrap}><table className="data res"><thead><tr>
        {head("Batch Number", "batch")}{head("Processed At ↓", "processed")}{head("File Name", "file")}{head("Page", undefined, "r")}
        {head("Payor Name", "payor")}{head("Pay To", "pay_to")}{head("Check Number", "check_no")}{head("Check Date", "check_date")}
        {head("Check Amount", "amount", "r")}{head("Status", "status")}{head("Reviewed By", "by")}<th />
      </tr></thead><tbody>
        {pg.rows.map((e) => {
          const pend = e.status === "pending";
          const lo = (k: FieldKey) => (pend && e.low_fields.includes(k) ? { background: "var(--warn-soft)" } : undefined);
          const st = PILL[e.status] || ["", e.status_label];
          return (
            <tr key={e.ext_id} className={`go${live.fresh.has(String(e.ext_id)) ? " new" : ""}`} onClick={() => openRow(e)}
              title={pend ? "Open the review screen" : "Open the check"} tabIndex={0}
              onKeyDown={(ev) => { if (ev.key === "Enter") openRow(e); }}>
              <td className="batch-id">{e.batch}</td>
              <td className="num muted">{fmtDT(e.processed_at)}</td>
              <td className="mono" title={e.file}>{short(e.file)}</td>
              <td className="r num">{e.page}</td>
              <td style={lo("payor")}>{e.values.payor}</td>
              <td style={lo("pay_to")}>{e.values.pay_to}</td>
              <td className="num" style={lo("check_no")}>{e.values.check_no}</td>
              <td className="num" style={lo("check_date")}>{fmtCheckDate(e.values.check_date)}</td>
              <td className="r num" style={{ fontWeight: 600, ...lo("amount") }}>{usd(e.values.amount)}</td>
              <td><span className={`pill ${st[0]}`}>{st[1]}</span></td>
              <td className="muted">{e.reviewed_by || ""}</td>
              <td className="r go-arrow" aria-hidden="true">›</td>
            </tr>
          );
        })}
        {data && !rows.length && <tr><td colSpan={12} className="empty">
          {!all ? `No checks were processed on ${rLabel(r)}.` : "No checks match these filters."}</td></tr>}
        {!data && <tr><td colSpan={12} className="empty">Loading…</td></tr>}
      </tbody></table></div>
      <Pager pg={pg} />
    </section>
    {rev != null && <ReviewDialog start={{ type: "ext", id: rev }} onClose={() => { setRev(null); live.reload(); }} />}
    {img && <CheckModal e={img} onClose={() => setImg(null)} />}
    {exp && <ExportModal range={r} rows={rows} filtered={anyFilter} desc={describe(fl, f, q)}
      batch={fl.lists.batch.length === 1 ? fl.lists.batch[0] : null} onClose={() => setExp(false)} />}
  </>);
}

/** Column filter: a filter icon in the header opens a searchable tick-box list of the column's values. The list
 *  opens over the table (fixed position, so the table's scroll box does not cut it off) and closes on a click
 *  outside, Esc or scrolling. */
function MultiFilter({ label, options, value, onChange }: {
  label: string; options: string[]; value: string[]; onChange: (v: string[]) => void;
}) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [find, setFind] = useState("");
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
    setFind("");
    const b = btn.current!.getBoundingClientRect();
    setPos({ top: b.bottom + 4, left: Math.max(8, Math.min(b.left, window.innerWidth - 268)) });
  };
  const toggle = (o: string) => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o]);
  const shown = options.filter((o) => o.toLowerCase().includes(find.trim().toLowerCase()));
  return (<>
    <button ref={btn} type="button" className={`th-icon ${value.length ? "on" : ""}`} onClick={open} aria-haspopup="listbox"
      aria-expanded={!!pos} aria-label={`Filter ${label}`} title={value.length ? `${label}: ${value.join(", ")}` : `Filter ${label}`}>
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h18l-7 8.5V19l-4 2v-8.5z" fill="currentColor" /></svg>
      {!!value.length && <b className="num">{value.length}</b>}
    </button>
    {pos && <div ref={box} className="multi-pop" style={{ top: pos.top, left: pos.left }} role="listbox" aria-multiselectable="true" aria-label={label}>
      <input className="input col-filter multi-find" autoFocus value={find} onChange={(ev) => setFind(ev.target.value)}
        placeholder={`Search ${label.toLowerCase()}…`} aria-label={`Search ${label}`} />
      <div className="multi-acts">
        <button className="btn sm" onClick={() => onChange([...new Set([...value, ...shown])])} disabled={!shown.length}>Select all</button>
        <button className="btn sm" onClick={() => onChange([])} disabled={!value.length}>Clear</button>
      </div>
      {!options.length && <div className="faint" style={{ padding: "6px 4px" }}>No values for these dates</div>}
      {!!options.length && !shown.length && <div className="faint" style={{ padding: "6px 4px" }}>No match for “{find.trim()}”</div>}
      {shown.map((o) => (
        <label key={o} className="multi-opt"><input type="checkbox" checked={value.includes(o)} onChange={() => toggle(o)} /><span>{o}</span></label>
      ))}
      {value.filter((v) => !options.includes(v)).map((o) => (     // picked earlier, not in these dates
        <label key={o} className="multi-opt faint"><input type="checkbox" checked onChange={() => toggle(o)} /><span>{o} (not in these dates)</span></label>
      ))}
    </div>}
  </>);
}

// 07 Dec 2026: field names and shown values for the "Why reviewed" list.
const FIELD_NAME: Record<string, string> = { payor: "Payor Name", address: "Payor Address", pay_to: "Pay To",
  check_no: "Check Number", check_date: "Check Date", amount: "Check Amount" };
const shownValue = (k: string, v: string | null | undefined) =>
  !v ? "(empty)" : k === "amount" ? usd(v) : k === "check_date" ? fmtCheckDate(v) : v;
interface Detail extends ExtView { threshold?: number }

/** 01 Dec 2026: the check (MICR line blacked out by the API) above the extracted values, to compare them.
 *  07 Dec 2026: a manually approved check has a "Why reviewed" list next to Status: the fields that sent it to review
 *  and what the reviewer changed. (Field outlines on the image were tried the same day and removed - the approximate
 *  boxes often landed on the stub instead of the check.) */
function CheckModal({ e, onClose }: { e: ExtView; onClose: () => void }) {
  const [full, setFull] = useState(false);
  const [bad, setBad] = useState(false);
  const [why, setWhy] = useState(false);
  const [d, setD] = useState<Detail | null>(null);
  const manual = e.status === "manual";
  useEffect(() => { if (manual) api<Detail>(`/api/extractions/${e.ext_id}`).then(setD).catch(() => {}); }, [e.ext_id, manual]);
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
        <dt>Check Amount</dt><dd className="num">{usd(v.amount)}</dd>
        <dt>Status</dt><dd>{statusText(e)}
          {manual && <button type="button" className="btn sm why-btn" aria-expanded={why} onClick={() => setWhy((x) => !x)}>
            Why reviewed {why ? "▴" : "▾"}</button>}</dd>
      </dl>
      {why && manual && <WhyReviewed d={d} />}
      <div className="actions" style={{ justifyContent: "space-between" }}>
        <button className="btn" onClick={() => { setBad(false); setFull((x) => !x); }}>{full ? "Show the check only" : "Show the whole page"}</button>
        <button className="btn" onClick={onClose}>Close</button>
      </div>
    </SmallModal>
  );
}

/** 07 Dec 2026: why a manually approved check went to review - the fields below the extraction threshold (or empty),
 *  the extraction notes of the other fields, and the reviewer's changes. Payor Address is optional and never a reason
 *  for review, so it is not listed (neither its confidence nor its notes). */
const REQUIRED: FieldKey[] = ["payor", "pay_to", "check_no", "check_date", "amount"];
const ADDRESS_NOTE = /^\s*payor[_ ]?(address|zip)/i;
function WhyReviewed({ d }: { d: Detail | null }) {
  if (!d) return <div className="why-box faint">Loading…</div>;
  const thr = d.threshold ?? 0.9;
  const low = (d.low_fields || []).filter((k) => REQUIRED.includes(k));
  // Each note once: Granite often writes the same note for several fields and in the general notes too.
  const seen = new Set<string>();
  const once = (text?: string) => (text || "").split("; ").map((t) => t.trim())
    .filter((t) => t && !ADDRESS_NOTE.test(t) && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase())).join("; ");
  const lowNote = Object.fromEntries(low.map((k) => [k, once(d.notes[k])]));
  const noted = REQUIRED.filter((k) => !low.includes(k)).map((k) => [k, once(d.notes[k])] as const).filter(([, t]) => t);
  const general = once(d.notes._general);
  const changes = d.corrections || [];
  return (
    <div className="why-box">
      <div className="why-title">Sent to review because</div>
      <ul>
        {low.map((k) => (
          <li key={k}><strong>{FIELD_NAME[k]}</strong>{" - "}
            {(d.original && k in d.original ? !d.original[k] : !d.conf[k]) ? "not read on the check" : `confidence ${pct(d.conf[k] ?? 0)} (below ${pct(thr)})`}
            {lowNote[k] && <div className="faint">{lowNote[k]}</div>}</li>
        ))}
        {noted.map(([k, t]) => (
          <li key={k}><strong>{FIELD_NAME[k]}</strong>{" - "}{t}</li>
        ))}
        {general && <li>{general}</li>}
        {!low.length && !noted.length && !general && <li className="faint">No reason is recorded for this check (the threshold may have been higher when it was processed).</li>}
      </ul>
      <div className="why-title">Changed by the reviewer</div>
      <ul>
        {changes.map((c, i) => (
          <li key={i}><strong>{FIELD_NAME[c.field] || c.label}</strong>{": "}{shownValue(c.field, c.from)} → {shownValue(c.field, c.to)}</li>
        ))}
        {!changes.length && <li className="faint">No changes - the reviewer confirmed the values as read.</li>}
      </ul>
      {d.reviewed_by && <div className="faint">Approved by {d.reviewed_by}{d.reviewed_at ? " · " + fmtDT(d.reviewed_at) : ""}</div>}
    </div>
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
