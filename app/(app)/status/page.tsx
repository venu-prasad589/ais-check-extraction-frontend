"use client";
// 09 Dec 2026: System Status (Administrators only - top-bar tab, and /api/system-status refuses everyone else).
// Is everything the pipeline needs online right now: GPU, Granite, OCR, worker, API, database, file storage, disk;
// the queue, the files being processed and the last errors. Read-only: nothing here starts or stops anything.
// Checks again every 30 seconds while the page is open and visible.
import { useCallback, useEffect, useState } from "react";
import { api, errMsg } from "@/lib/api";
import { fmtDT } from "@/lib/format";

type St = "online" | "warn" | "offline" | "off";
interface Comp { key: string; name: string; status: St; summary: string; details: [string, string][]; note: string | null }
interface Queue {
  waiting: number; processing: number; waiting_granite: number; page_jobs: number; errors_24h: number;
  oldest_wait_min: number | null; done_today: number; avg_min_today: number | null;
}
interface Busy { id: number; file: string; batch: string; stage: string; stage_name: string; started_at: string | null; minutes: number | null }
interface Problem { id: number; at: string | null; file: string; batch: string; step: string; reason: string }
interface Status {
  checked_at: string; overall: "online" | "warn" | "offline"; headline: string;
  components: Comp[]; queue: Queue | null; current: Busy[]; problems: Problem[];
}

const EVERY = 30;
const LABEL: Record<St, string> = { online: "Online", warn: "Attention", offline: "Offline", off: "Not in use" };
const PILL: Record<St, string> = { online: "p-auto", warn: "p-pending", offline: "p-error", off: "p-excluded" };
const ICON: Record<St, string> = { online: "✓", warn: "!", offline: "✕", off: "–" };
const mins = (m: number | null) => (m == null ? "—" : m < 1 ? "< 1 min" : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`);
const STEP: Record<string, string> = { ocr: "OCR", classify: "Classify", extract: "Extract", "-": "—" };

function StatusPill({ s }: { s: St }) {
  return <span className={`pill st-pill ${PILL[s]}`}><span aria-hidden="true">{ICON[s]}</span> {LABEL[s]}</span>;
}

export default function SystemStatusPage() {
  const [d, setD] = useState<Status | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(EVERY);

  const load = useCallback(async () => {
    setBusy(true);
    try { setD(await api<Status>("/api/system-status")); setErr(null); }
    catch (e) { setErr(errMsg(e)); }
    finally { setBusy(false); setLeft(EVERY); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {                         // count down; check again at 0 (only while the browser tab is visible)
    const t = setInterval(() => {
      if (document.hidden) return;
      setLeft((n) => { if (n <= 1) { load(); return EVERY; } return n - 1; });
    }, 1000);
    return () => clearInterval(t);
  }, [load]);

  const q = d?.queue;
  const checked = d ? new Date(d.checked_at).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";

  return (<div className="ss">
    <section className={`card ss-banner ss-${err ? "offline" : d?.overall ?? "off"}`}>
      <span className="ss-dot" aria-hidden="true" />
      <div className="ss-head">
        <strong>{err ? "Status could not be read" : d ? d.headline : "Checking…"}</strong>
        <small>{err ? err : d ? `Checked ${fmtDT(d.checked_at).split(" ")[0]} ${checked} · next check in ${left}s` : ""}</small>
      </div>
      <button className="btn sm" onClick={load} disabled={busy}>{busy ? "Checking…" : "Check now"}</button>
    </section>

    {d && <>
      <div className="ss-grid">
        {d.components.map((c) => (
          <section key={c.key} className={`card ss-card ss-${c.status}`}>
            <div className="ss-card-head"><h2>{c.name}</h2><StatusPill s={c.status} /></div>
            <p className="ss-sum">{c.summary}</p>
            {c.details.length > 0 && <dl className="ss-kv">
              {c.details.map(([k, v]) => <div key={k}><dt>{k}</dt><dd title={v}>{v}</dd></div>)}
            </dl>}
            {c.note && <p className="ss-note">{c.note}</p>}
          </section>
        ))}
      </div>

      {q && <section className="card">
        <div className="card-head"><h2>Queue</h2><span className="muted">files in the processing queue right now</span></div>
        <div className="ss-q">
          {([
            ["Waiting", q.waiting, "not started yet"],
            ["Processing", q.processing, "split, OCR, classify or extract"],
            ["Waiting for Granite", q.waiting_granite, "OCR done, extraction next"],
            ["Page jobs", q.page_jobs, "single pages sent back by reviewers"],
            ["Oldest waiting", mins(q.oldest_wait_min), "time since upload"],
            ["Errors (24 h)", q.errors_24h, "files that stopped in Error"],
            ["Finished today", q.done_today, "files done since midnight"],
            ["Average time", mins(q.avg_min_today), "per file, today"],
          ] as [string, number | string, string][]).map(([lb, v, sub]) => (
            <div key={lb} className={lb === "Errors (24 h)" && q.errors_24h > 0 ? "bad" : ""}>
              <div className="lb">{lb}</div><div className="v num">{v}</div><div className="sub">{sub}</div>
            </div>
          ))}
        </div>
      </section>}

      <section className="card">
        <div className="card-head"><h2>Being processed now</h2><span className="muted">{d.current.length} file{d.current.length === 1 ? "" : "s"}</span></div>
        {d.current.length === 0 ? <div className="empty">Nothing is being processed right now.</div> :
          <div className="table-wrap"><table className="data"><thead><tr>
            <th>Batch</th><th>File</th><th>Step</th><th>Started</th><th>Running for</th>
          </tr></thead><tbody>
            {d.current.map((f) => <tr key={f.id}>
              <td className="mono">{f.batch}</td><td>{f.file}</td><td><span className="pill p-proc">{f.stage_name}</span></td>
              <td className="num">{f.started_at ? fmtDT(f.started_at) : "—"}</td><td className="num">{mins(f.minutes)}</td>
            </tr>)}
          </tbody></table></div>}
      </section>

      <section className="card">
        <div className="card-head"><h2>Recent problems</h2><span className="muted">last 10 files that stopped in Error</span></div>
        {d.problems.length === 0 ? <div className="empty">No files in Error.</div> :
          <div className="table-wrap"><table className="data"><thead><tr>
            <th>Date &amp; Time</th><th>Batch</th><th>File</th><th>Step</th><th>Reason</th>
          </tr></thead><tbody>
            {d.problems.map((p) => <tr key={p.id}>
              <td className="num">{p.at ? fmtDT(p.at) : "—"}</td><td className="mono">{p.batch}</td><td>{p.file}</td>
              <td>{STEP[p.step] ?? p.step}</td><td className="ss-reason">{p.reason || "—"}</td>
            </tr>)}
          </tbody></table></div>}
      </section>
    </>}
  </div>);
}
