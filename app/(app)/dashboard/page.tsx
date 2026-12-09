"use client";
// Dashboard: totals and items waiting for review for a date range (everyone). Administrators also see
// Pipeline by stage and Processing status; the API sends those only to Administrators.
// 07 Dec 2026 (Option A): no page title; tiles with icons in two rows, plus two accuracy tiles and accuracy per field:
// - Auto-approved accuracy = average field confidence of the auto-approved checks (nobody re-checks those, so this is
//   the model's own confidence, not a measured accuracy).
// - Manually approved accuracy = share of fields the reviewer kept unchanged (first extracted value = approved value).
// Both are worked out here from the Results rows of the same dates (/api/results), so the API is unchanged.
// 07 Dec 2026 (user): the two accuracy tiles were removed; the field accuracy panel below stays.
// 09 Dec 2026: the six tiles in one row of equal boxes (tiles6); Files processed teal, Checks found violet.
// 09 Dec 2026: "PDFs uploaded per day" bar chart (everyone), from /api/dashboard's daily list (by upload date; one day
// picked -> the 14 days ending that day). Hover or focus a bar for the day's details; "Show as table" lists the numbers.
// 09 Dec 2026: + "PDFs uploaded per batch" (same days, latest 30 batches); both charts side by side in one row.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { fmtDT, pct, rLabel, todayRange, type Range } from "@/lib/format";
import { FIELDS, type ExtView, type FieldKey } from "@/lib/types";
import { DateRange } from "@/components/daterange";
import { useApp } from "@/components/providers";

type C = { auto: number; pending: number; manual: number };
interface Dash {
  files: number; errors: number; pages: number; checks: number; auto: number; manual: number; waiting: number;
  waiting_cls: number; waiting_ext: number;
  // Administrators only
  queue?: number; cls_threshold?: number; ext_threshold?: number;
  stages?: { ocr: number; classification: C; extraction: C }; last_batch?: { id: string; uploaded_at: string } | null;
  daily?: Day[]; daily_batches?: BatchDay[];
}
type Day = { day: string; uploaded: number; processed: number; errors: number; duplicates: number; checks: number };

const dLabel = (s: string) => { const [y, m, d] = s.split("-"); return `${m}/${d}/${y}`; };   // MM/dd/yyyy
const n0 = (n: number) => n.toLocaleString();
function niceTop(n: number) {           // a round axis top at or above the highest bar
  if (n <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(n)), f = n / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

type Counts = { uploaded: number; processed: number; errors: number; duplicates: number; checks: number };
type BatchDay = Counts & { batch: string; uploaded_at: string; day: string; by: string };
interface Bar extends Counts { key: string; x: string; title: string; sub?: string }

// 09 Dec 2026: one bar chart for "PDFs uploaded per day" and "PDFs uploaded per batch" (side by side, half width each)
function UploadChart({ title, note, empty, first, bars }: { title: string; note: string; empty: string; first: string; bars: Bar[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const total = bars.reduce((a, x) => a + x.uploaded, 0);
  const peak = Math.max(0, ...bars.map((x) => x.uploaded));
  const peakAt = bars.findIndex((x) => x.uploaded === peak);
  const top = niceTop(peak);
  const labelAll = bars.length <= 16;                       // few bars: a count on each; many: highest and latest only
  const step = Math.max(1, Math.ceil(bars.length / 6));     // half width: at most about 6 labels under the bars
  const h = hover == null ? null : bars[hover];
  const at = hover == null ? 0 : (hover + 0.5) / Math.max(1, bars.length);
  return (
    <section className="card card-body">
      <div className="chart-head">
        <h2>{title}</h2>
        <button className="link" style={{ marginLeft: "auto" }} onClick={() => setTable((x) => !x)}>{table ? "Show chart" : "Show as table"}</button>
        <span className="muted" style={{ flexBasis: "100%" }}>{note} · <b className="num">{n0(total)}</b> in total</span>
      </div>
      {table ? (
        <div className="table-wrap vc-scroll"><table className="data vc-table"><thead><tr><th>{first}</th><th>Uploaded</th><th>Processed</th>
          <th>In Error</th><th>Duplicates</th><th>Checks found</th></tr></thead><tbody>
          {bars.map((x) => <tr key={x.key}><td className="num">{x.title}{x.sub && <div className="faint" style={{ fontSize: 12 }}>{x.sub}</div>}</td>
            <td className="num">{n0(x.uploaded)}</td><td className="num">{n0(x.processed)}</td>
            <td className="num">{n0(x.errors)}</td><td className="num">{n0(x.duplicates)}</td><td className="num">{n0(x.checks)}</td></tr>)}
          {bars.length === 0 && <tr><td colSpan={6} className="muted">{empty}</td></tr>}
        </tbody></table></div>
      ) : (
        <div className="vchart">
          <div className="vc-y" aria-hidden="true"><span style={{ top: 0 }}>{n0(top)}</span><span style={{ top: "50%" }}>{n0(top / 2)}</span><span style={{ top: "100%" }}>0</span></div>
          <div className="vc-plot" onMouseLeave={() => setHover(null)}>
            <div className="vc-grid" aria-hidden="true"><i style={{ top: 0 }} /><i style={{ top: "50%" }} /></div>
            {bars.map((x, i) => (
              <button key={x.key} className="vc-col" data-on={hover === i}
                aria-label={`${x.title}: ${x.uploaded} PDFs uploaded, ${x.processed} processed, ${x.errors} in Error, ${x.checks} checks found`}
                onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}>
                <span className="vc-bar" style={{ height: `${(x.uploaded / top) * 100}%` }}>
                  {x.uploaded > 0 && (labelAll || i === peakAt || i === bars.length - 1) && <span className="vc-val num">{n0(x.uploaded)}</span>}
                </span>
              </button>
            ))}
            {h && (
              <div className="vc-tip" role="status" style={{ left: `${at * 100}%`, transform: `translateX(${at < 0.2 ? "-10%" : at > 0.8 ? "-90%" : "-50%"})` }}>
                <b>{h.title}</b>
                {h.sub && <span className="faint">{h.sub}</span>}
                <span>Uploaded <b className="num">{n0(h.uploaded)}</b></span>
                <span>Processed <b className="num">{n0(h.processed)}</b></span>
                <span>In Error <b className="num">{n0(h.errors)}</b></span>
                <span>Duplicates <b className="num">{n0(h.duplicates)}</b></span>
                <span>Checks found <b className="num">{n0(h.checks)}</b></span>
              </div>
            )}
          </div>
          <div className="vc-x" aria-hidden="true">
            {bars.map((x, i) => <span key={x.key}>{i % step === 0 || i === bars.length - 1 ? x.x : ""}</span>)}
          </div>
          {total === 0 && <div className="vc-empty muted">{empty}</div>}
        </div>
      )}
    </section>
  );
}

function UploadCharts({ days, batches }: { days: Day[]; batches: BatchDay[] }) {
  if (!days.length) return null;
  const span = `${dLabel(days[0].day)} – ${dLabel(days[days.length - 1].day)}`;
  return (
    <div className="grid2">
      <UploadChart title="PDFs uploaded per day" first="Day" note={`${span} · by upload date`}
        empty="No PDFs were uploaded in these days."
        bars={days.map((x) => ({ ...x, key: x.day, x: dLabel(x.day), title: dLabel(x.day) }))} />
      <UploadChart title="PDFs uploaded per batch" first="Batch" empty="No batches were uploaded in these days."
        note={`${span}${batches.length >= 30 ? " · latest 30 batches" : ""} · ${batches.length} batch${batches.length === 1 ? "" : "es"}`}
        bars={batches.map((b) => ({ ...b, key: b.batch, x: b.batch, title: b.batch, sub: `${fmtDT(b.uploaded_at)}${b.by ? ` · ${b.by}` : ""}` }))} />
    </div>
  );
}

interface Acc { auto: number | null; manual: number | null; perField: Record<FieldKey, number | null>; reviewed: number }

const same = (a: unknown, b: unknown) => String(a ?? "").trim() === String(b ?? "").trim();

function accuracy(rows: ExtView[]): Acc {
  const autos = rows.filter((e) => e.status === "auto");
  const confs = autos.flatMap((e) => Object.values(e.conf || {}).filter((v): v is number => typeof v === "number"));
  const manual = rows.filter((e) => e.status === "manual" && e.original && Object.keys(e.original).length);
  let kept = 0, total = 0;
  const perField = {} as Record<FieldKey, number | null>;
  for (const [k] of FIELDS) {
    let fk = 0, ft = 0;
    for (const e of manual) {
      if (!(k in (e.original || {}))) continue;
      ft++; if (same(e.original[k], e.values[k])) fk++;
    }
    perField[k] = ft ? fk / ft : null;
    kept += fk; total += ft;
  }
  return { auto: confs.length ? confs.reduce((a, b) => a + b, 0) / confs.length : null, manual: total ? kept / total : null, perField, reviewed: manual.length };
}

const I = {
  file: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4" /></>,
  page: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 8h6M9 12h6M9 16h4" /></>,
  check: <><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M7 14h6" /></>,
  ok: <path d="M5 12l5 5 9-10" />,
  wait: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  hand: <path d="M4 20l4-1 11-11-3-3L5 16z" />,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" /></>,
};

function Tile({ label, v, sub, tone, icon }: { label: string; v: React.ReactNode; sub?: string; tone: string; icon: React.ReactNode }) {
  return (
    <div className="card stat">
      <span className={`ic ${tone}`}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">{icon}</svg></span>
      <div><div className="lb">{label}</div><div className="v num">{v}</div>{sub && <div className="sub">{sub}</div>}</div>
    </div>
  );
}

export default function DashboardPage() {
  const { me } = useApp();
  const admin = me?.role === "Administrator";
  const [r, setR] = useState<Range>(todayRange);
  const [d, setD] = useState<Dash | null>(null);
  const [acc, setAcc] = useState<Acc | null>(null);
  useEffect(() => {
    const load = () => {
      api<Dash>(`/api/dashboard?from=${r.from}&to=${r.to}`).then(setD).catch(() => {});
      api<{ rows: ExtView[] }>(`/api/results?from=${r.from}&to=${r.to}&status=all`).then((x) => setAcc(accuracy(x.rows))).catch(() => {});
    };
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 10000);
    return () => clearInterval(t);
  }, [r]);
  const of = (n: number) => (d?.checks ? `${pct(n / d.checks)} of checks` : "");
  const row = (n: string, c: C) => (
    <tr><td>{n}</td><td className="r num">{c.auto}</td>
      <td className="r num">{c.pending ? <span style={{ color: "var(--warn)", fontWeight: 600 }}>{c.pending}</span> : 0}</td>
      <td className="r num">{c.manual}</td></tr>
  );
  return (<>
    <div className="dash-top">
      {d && !d.pages && <span className="alert">No checks were processed on {rLabel(r)}</span>}
      <div className="period"><span>Period</span><DateRange value={r} onChange={setR} /></div>
    </div>
    {d && <>
      <div className="tiles6">
        <Tile label="Files processed" v={d.files} sub={d.errors ? `${d.errors} in Error` : "in the selected days"} tone="teal" icon={I.file} />
        <Tile label="Pages processed" v={d.pages} sub="all pages of all files" tone="blue" icon={I.page} />
        <Tile label="Checks found" v={d.checks} sub="check fronts" tone="violet" icon={I.check} />
        <Tile label="Waiting for review" v={d.waiting} sub={`Classification ${d.waiting_cls} · Extraction ${d.waiting_ext}`} tone="amber" icon={I.wait} />
        <Tile label="Auto-approved" v={d.auto} sub={of(d.auto)} tone="green" icon={I.ok} />
        <Tile label="Manually approved" v={d.manual} sub={of(d.manual)} tone="indigo" icon={I.hand} />
      </div>
      {d.daily && <UploadCharts days={d.daily} batches={d.daily_batches ?? []} />}
      <section className="card card-body">
        <h2 style={{ marginBottom: 12 }}>Field accuracy on reviewed checks{acc ? <span className="muted" style={{ fontWeight: 400, fontSize: 13 }}> · {acc.reviewed} manually approved check(s) in {rLabel(r)}</span> : null}</h2>
        <div className="fields6">
          {FIELDS.map(([k, label]) => {
            const v = acc?.perField[k] ?? null;
            return (
              <div key={k}><div className="lb">{label}</div><div className="v num">{pct(v)}</div>
                <div className="bar"><i style={{ width: `${v == null ? 0 : Math.round(v * 100)}%` }} /></div></div>
            );
          })}
        </div>
      </section>
    </>}
    {admin && d?.stages && <div className="grid2">
      <div className="panel"><div className="panel-head"><h2>Pipeline by stage · {rLabel(r)}</h2></div>
        <div className="table-wrap"><table className="data"><thead><tr><th>Stage</th><th className="r">Auto</th><th className="r">Pending</th><th className="r">Manual</th></tr></thead><tbody>
          <tr><td>OCR <span className="faint" style={{ fontSize: 12 }}>(no review)</span></td><td className="r num">{d.stages.ocr}</td><td className="r faint">—</td><td className="r faint">—</td></tr>
          {row("Classification", d.stages.classification)}{row("Extraction", d.stages.extraction)}
        </tbody></table></div></div>
      <div className="panel"><div className="panel-head"><h2>Processing status</h2></div>
        <div className="table-wrap"><table className="data"><tbody>
          <tr><td className="muted">Files waiting to be processed (now)</td><td className="r num">{d.queue}</td></tr>
          <tr><td className="muted">Last batch uploaded</td><td className="r">{d.last_batch ? <><span className="mono">{d.last_batch.id}</span> · {fmtDT(d.last_batch.uploaded_at)}</> : "—"}</td></tr>
          <tr><td className="muted">OCR model</td><td className="r">Nemotron OCR v2</td></tr>
          <tr><td className="muted">Classifier</td><td className="r">TF-IDF + Logistic Regression</td></tr>
          <tr><td className="muted">Extraction model</td><td className="r">Granite Vision 4.1</td></tr>
          <tr><td className="muted">Auto-approve threshold · Classification</td><td className="r num">{pct(d.cls_threshold ?? 0)}</td></tr>
          <tr><td className="muted">Auto-approve threshold · Extraction (each field)</td><td className="r num">{pct(d.ext_threshold ?? 0)}</td></tr>
        </tbody></table></div></div>
    </div>}
  </>);
}
