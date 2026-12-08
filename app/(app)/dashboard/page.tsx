"use client";
// Dashboard: totals and items waiting for review for a date range (everyone). Administrators also see
// Pipeline by stage and Processing status; the API sends those only to Administrators.
// 07 Dec 2026 (Option A): no page title; tiles with icons in two rows, plus two accuracy tiles and accuracy per field:
// - Auto-approved accuracy = average field confidence of the auto-approved checks (nobody re-checks those, so this is
//   the model's own confidence, not a measured accuracy).
// - Manually approved accuracy = share of fields the reviewer kept unchanged (first extracted value = approved value).
// Both are worked out here from the Results rows of the same dates (/api/results), so the API is unchanged.
// 07 Dec 2026 (user): the two accuracy tiles were removed; the field accuracy panel below stays.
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
      <div className="tiles4">
        <Tile label="Files processed" v={d.files} sub={d.errors ? `${d.errors} in Error` : "in the selected days"} tone="blue" icon={I.file} />
        <Tile label="Pages processed" v={d.pages} sub="all pages of all files" tone="blue" icon={I.page} />
        <Tile label="Checks found" v={d.checks} sub="check fronts" tone="blue" icon={I.check} />
        <Tile label="Waiting for review" v={d.waiting} sub={`Classification ${d.waiting_cls} · Extraction ${d.waiting_ext}`} tone="amber" icon={I.wait} />
      </div>
      <div className="tiles4">
        <Tile label="Auto-approved" v={d.auto} sub={of(d.auto)} tone="green" icon={I.ok} />
        <Tile label="Manually approved" v={d.manual} sub={of(d.manual)} tone="indigo" icon={I.hand} />
      </div>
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
