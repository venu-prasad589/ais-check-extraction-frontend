"use client";
// Upload Checks > batch history: all uploads (everyone); files in Error with Retry (Administrators only,
// permission matrix). Shown under the upload card; this was the separate Batches tab.
// 07 Dec 2026 (Option A): one card with the toolbar inside, search, 50 rows per page, newest batch on top.
// Click a batch to open it in place: each file with its result and, when it has no check, why (back of check only,
// non-check page, waiting for review, duplicate, error step). Uses "classes"/"checks" per file from the API
// (routes_files.file_classes, 07 Dec 2026); an older API without them still shows the result.
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { api, errMsg, post } from "@/lib/api";
import { fmtDT, short } from "@/lib/format";
import type { BatchView, FileRow } from "@/lib/types";
import { useApp } from "@/components/providers";
import { Pager, SearchBox, Toolbar, usePager } from "@/components/ui";

// Batch status (API routes_files.batch_status) -> how it is shown, and what it means.
const STATUS: Record<string, { cls: string; tip: string }> = {
  "Processing": { cls: "p-proc", tip: "Files are still being processed" },
  "Needs review": { cls: "p-pending", tip: "Pages or checks are waiting in the Review tab" },
  "Failed": { cls: "p-error", tip: "No file of this batch could be processed" },
  "Finished with errors": { cls: "p-error", tip: "Some files could not be processed; the rest finished" },
  "Duplicate - not processed": { cls: "p-excluded", tip: "Every file was a duplicate and was not processed" },
  "No checks found": { cls: "p-non", tip: "Processed, but no checks were found - nothing to export" },
  "Finished": { cls: "p-auto", tip: "All checks are approved" },
};

function BatchStatus({ s }: { s: string }) {
  const st = STATUS[s] || { cls: "p-excluded", tip: s };
  return <span className={`pill ${st.cls}`} title={st.tip}>{s}</span>;
}

type FileX = FileRow & { classes?: Record<string, number>; checks?: number };
const STEP: Record<string, string> = { split: "splitting pages", ocr: "OCR step", classify: "classifying pages", classified: "waiting for extraction", extract: "extracting fields" };

/** Result and reason of one file of a batch. */
function fileResult(f: FileX): { pill: string; text: string; why: string } {
  const c = f.classes || {};
  const summary = Object.entries(c).map(([k, n]) => `${k} ${n}`).join(" · ");
  if (f.stage === "queued") return { pill: "p-excluded", text: "Waiting", why: "Waiting in the queue to be processed" };
  if (STEP[f.stage]) return { pill: "p-proc", text: "Processing…", why: `Now: ${STEP[f.stage]}` };
  if (f.stage === "error") return { pill: "p-error", text: "Error", why: f.error || "Could not be processed" };
  if (f.stage === "duplicate") return { pill: "p-pending", text: "Duplicate · waiting in Review", why: f.duplicate_of ? `Same file as #${f.duplicate_of}` : "Same file was uploaded before" };
  if (f.stage === "rejected") return { pill: "p-excluded", text: "Duplicate · not processed", why: f.duplicate_of ? `Same file as #${f.duplicate_of}` : "Same file was uploaded before" };
  if (f.state?.hold === "classify") return { pill: "p-pending", text: "In Review · classification", why: "A page's class is below the confidence threshold" };
  if (f.state?.hold === "extract") return { pill: "p-pending", text: "In Review · extraction", why: "A check's fields are below the confidence threshold or need a check" };
  if (f.checks == null) return { pill: "p-auto", text: "Complete", why: summary };
  if (f.checks > 0) return { pill: "p-auto", text: `Complete · ${f.checks} check${f.checks > 1 ? "s" : ""} found`, why: summary };
  const back = c["Back of check"] || 0, non = c["Non-check"] || 0, total = Object.values(c).reduce((a, b) => a + b, 0);
  if (!total) return { pill: "p-non", text: "No check · no pages", why: "No page could be read from the file" };
  if (back === total) return { pill: "p-back", text: "No check · back of check only", why: total > 1 ? `All ${total} pages are the back of a check` : "The only page is the back of a check" };
  if (non === total) return { pill: "p-non", text: "No check · non-check page", why: total > 1 ? `None of the ${total} pages is a check (letter, form…)` : "The only page is not a check (letter, form…)" };
  return { pill: "p-non", text: "No check found", why: summary };
}

const SHOW_FIRST = 5;

function BatchFiles({ id }: { id: string }) {
  const [b, setB] = useState<BatchView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => { api<BatchView>(`/api/batches/${id}`).then(setB).catch((e) => setErr(errMsg(e))); }, [id]);
  if (err) return <div className="rejected">{err}</div>;
  if (!b) return <div className="muted" style={{ padding: "8px 0" }}><span className="spin" /> Loading files…</div>;
  const files = (b.files || []) as FileX[];
  const shown = all ? files : files.slice(0, SHOW_FIRST);
  return (<>
    <table className="inner"><thead><tr><th>File</th><th style={{ textAlign: "right" }}>Pages</th><th>Result</th><th>Why</th></tr></thead><tbody>
      {shown.map((f) => {
        const r = fileResult(f);
        return (
          <tr key={f.id}>
            <td className="mono" title={f.name}>{short(f.name)}</td>
            <td className="num" style={{ textAlign: "right" }}>{f.pages ?? "—"}</td>
            <td><span className={`pill ${r.pill}`}>{r.text}</span></td>
            <td className="muted">{r.why}</td>
          </tr>
        );
      })}
      {!files.length && <tr><td colSpan={4} className="muted">No files in this batch.</td></tr>}
    </tbody></table>
    {files.length > SHOW_FIRST && <div style={{ marginTop: 6, fontSize: 13 }}>
      <button className="link" onClick={() => setAll((x) => !x)}>{all ? "Show fewer files" : `Show all ${files.length} files`}</button></div>}
  </>);
}

export function BatchHistory({ admin }: { admin: boolean }) {
  const { toast } = useApp();
  const [rows, setRows] = useState<BatchView[] | null>(null);
  const [failed, setFailed] = useState<FileRow[]>([]);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    api<BatchView[]>("/api/batches").then(setRows).catch(() => {});
    if (admin) api<FileRow[]>("/api/files/failed").then(setFailed).catch(() => {});
  }, [admin]);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 5000); return () => clearInterval(t); }, [load]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (rows || []).filter((b) => !t || `${b.id} ${b.uploaded_by} ${b.status}`.toLowerCase().includes(t));
  }, [rows, q]);
  const pg = usePager(shown, q);

  const retry = async (f: FileRow) => {
    try { await post(`/api/files/${f.id}/retry`); toast(`${f.name} queued again`); load(); } catch (e) { toast(errMsg(e)); }
  };

  return (<>
    <section className="card" id="all-batches" style={{ scrollMarginTop: 80 }}>
      <Toolbar left={<><h2>All batches</h2><span>· click a batch to see its files</span></>}
        right={<SearchBox value={q} onChange={setQ} placeholder="Search batch, user or status" />} />
      <div className="table-wrap scroll" ref={pg.wrap}><table className="data"><thead><tr>
        <th>Batch</th><th>Uploaded ↓</th><th>Uploaded by</th><th className="r">Files</th><th className="r">Pages</th><th className="r">Checks</th>
        <th className="r">Auto-approved</th><th className="r">Waiting review</th><th className="r">Errors</th><th className="r">Total time (min)</th><th>Status</th>
      </tr></thead><tbody>
        {pg.rows.map((b) => {
          const isOpen = open === b.id;
          const toggle = () => setOpen(isOpen ? null : b.id);
          return (
            <Fragment key={b.id}>
              <tr className={`go${isOpen ? " open" : ""}`} onClick={toggle} tabIndex={0} aria-expanded={isOpen}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } }}>
                <td><span className="caret">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>{b.id}</span></td>
                <td className="num">{fmtDT(b.uploaded_at)}</td><td>{b.uploaded_by}</td>
                <td className="r num">{b.files_count}</td><td className="r num">{b.pages}</td><td className="r num">{b.checks}</td>
                <td className="r num">{b.auto}</td>
                <td className="r num">{b.waiting ? <span style={{ color: "var(--warn)", fontWeight: 600 }}>{b.waiting}</span> : 0}</td>
                <td className="r num">{b.errors ? <span style={{ color: "var(--bad)", fontWeight: 600 }}>{b.errors}</span> : 0}</td>
                <td className="r num" title="From upload to the last file processed">{b.status === "Processing" ? <span className="faint">…</span>
                  : b.minutes != null ? b.minutes.toFixed(1) : <span className="faint">—</span>}</td>
                <td><BatchStatus s={b.status} /></td>
              </tr>
              {isOpen && <tr className="open"><td colSpan={11} className="sub"><BatchFiles id={b.id} /></td></tr>}
            </Fragment>
          );
        })}
        {rows && !shown.length && <tr><td colSpan={11} className="empty">{q ? `No batch matches “${q.trim()}”.` : "No batches uploaded yet."}</td></tr>}
        {!rows && <tr><td colSpan={11} className="empty">Loading…</td></tr>}
      </tbody></table></div>
      <Pager pg={pg} />
    </section>

    {admin && (
      <section className="card">
        <Toolbar left={<><h2>Files in Error</h2><span>· could not be processed; the rest of their batch went on</span></>} />
        <div className="table-wrap"><table className="data"><thead><tr><th>Batch</th><th>File</th><th>When</th><th>Reason</th><th /></tr></thead><tbody>
          {failed.map((f) => (
            <tr key={f.id}><td className="batch-id">{f.batch}</td><td className="mono" title={f.name}>{short(f.name)}</td>
              <td className="num muted">{fmtDT(f.processed_at)}</td><td style={{ whiteSpace: "normal", fontSize: 13 }}>{f.error}</td>
              <td className="r"><button className="btn sm" onClick={() => retry(f)}>Retry</button></td></tr>
          ))}
          {!failed.length && <tr><td colSpan={5} className="empty">No files in Error.</td></tr>}
        </tbody></table></div>
      </section>
    )}
  </>);
}
