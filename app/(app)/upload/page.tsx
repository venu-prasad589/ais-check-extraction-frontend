"use client";
// Upload Checks (home): drag in one or many PDFs as a batch; each file shows Split > OCR > Classify > Extract.
// Everyone sees the batch history below; Administrators also see files in Error with Retry (was the separate Batches tab).
// 07 Dec 2026 (Option A): no page title; one upload card (drop box + current batch). The current batch's file list
// opens with Show files.
// 09 Dec 2026: the file-count and MB limits come from System settings (/api/upload-limits, read again each time files
// are chosen); the API checks the count again.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errMsg } from "@/lib/api";
import { mb, short } from "@/lib/format";
import type { BatchView, FileRow } from "@/lib/types";
import { useApp } from "@/components/providers";
import { BatchHistory } from "@/components/batches";
import { Toolbar } from "@/components/ui";

const KEY = "ais-current-batch";
const ORDER = ["split", "ocr", "classify", "extract"] as const;
const LBL = { split: "Split", ocr: "OCR", classify: "Classify", extract: "Extract" };
const RUNNING = ["queued", "split", "ocr", "classify", "classified", "extract"];
const DEFAULT_LIMITS = { max_files: 500, max_upload_mb: 25 };   // used until the API answers

export default function UploadPage() {
  const { me, toast, refreshCount } = useApp();
  const [batch, setBatch] = useState<BatchView | null>(null);
  const [rejected, setRejected] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showFiles, setShowFiles] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const [limits, setLimits] = useState(DEFAULT_LIMITS);
  const loadLimits = useCallback(async () => {
    try { const x = await api<typeof DEFAULT_LIMITS>("/api/upload-limits"); setLimits(x); return x; }
    catch { return null; }
  }, []);
  useEffect(() => { loadLimits(); }, [loadLimits]);

  const load = useCallback(async () => {
    let id: string | null = null;
    try { id = sessionStorage.getItem(KEY); } catch { /* storage blocked */ }
    if (id) {
      try { setBatch(await api<BatchView>(`/api/batches/${id}`)); return; } catch { /* gone */ }
    }
    setBatch(null);
  }, []);
  useEffect(() => { load(); }, [load]);

  const processing = !!batch?.files?.some((f) => RUNNING.includes(f.stage));
  const stalled = processing && batch?.worker_running === false;   // files wait, nothing processes them here
  useEffect(() => {
    if (!batch || !processing) return;
    const t = setInterval(async () => {
      try { setBatch(await api<BatchView>(`/api/batches/${batch.id}`)); refreshCount(); } catch { /* keep */ }
    }, stalled ? 15000 : 1500);
    return () => clearInterval(t);
  }, [batch, processing, stalled, refreshCount]);

  const addFiles = async (list: File[]) => {
    if (!list.length) return;
    const bad = list.filter((f) => !/\.pdf$/i.test(f.name));
    const ok = list.filter((f) => /\.pdf$/i.test(f.name));
    setRejected(bad.length ? `Only PDF files can be uploaded. Skipped: ${bad.map((f) => f.name).join(", ")}` : null);
    if (!ok.length) return;
    const maxFiles = ((await loadLimits()) ?? limits).max_files;   // an admin may have changed it since the page opened
    if (ok.length > maxFiles) {
      setRejected(`${ok.length} files chosen - at most ${maxFiles} files can be uploaded at once. Upload them in smaller groups.`);
      return;
    }
    const fd = new FormData();
    ok.forEach((f) => fd.append("files", f, f.name));
    if (batch && processing) fd.append("batch_id", batch.id);
    setUploading(true);
    try {
      const r = await api<{ batch: BatchView | null; accepted: FileRow[]; rejected: { name: string; reason: string }[] }>(
        "/api/uploads", { method: "POST", body: fd });
      if (r.rejected.length) setRejected(r.rejected.map((x) => `${x.name}: ${x.reason}`).join(" · "));
      if (r.batch) {
        setBatch(r.batch);
        try { sessionStorage.setItem(KEY, r.batch.id); } catch { /* storage blocked */ }
        const dups = r.accepted.filter((f) => f.stage === "duplicate").length;
        toast(`${r.accepted.length} file${r.accepted.length > 1 ? "s" : ""} added to batch ${r.batch.id}` +
          (dups ? ` · ${dups} duplicate${dups > 1 ? "s" : ""} sent to Review` : ""));
        refreshCount();
      }
    } catch (e) { setRejected(errMsg(e)); }
    finally { setUploading(false); }
  };

  const files = batch?.files || [];
  const done = batch?.done ?? 0;
  const pctDone = files.length ? Math.round((done / files.length) * 100) : 0;
  return (<>
    <section className="card upl">
      <div className={`drop2 ${over ? "over" : ""}`} tabIndex={0} role="button" aria-label="Choose PDF files to upload"
        onClick={() => pick.current?.click()}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick.current?.click(); } }}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); addFiles([...e.dataTransfer.files]); }}>
        <span className="ic"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></svg></span>
        <span style={{ flex: 1 }}>
          <strong>{uploading ? "Uploading…" : "Drop PDF files here or choose files"}</strong>
          <span className="muted" style={{ display: "block" }}>Up to <b>{limits.max_files} files</b> in one upload · <b>{limits.max_upload_mb} MB</b> per file · PDF only · processed one at a time in upload order</span>
        </span>
        <span className="btn primary" aria-hidden="true">Choose files</span>
      </div>
      <input ref={pick} type="file" accept=".pdf,application/pdf" multiple hidden
        onChange={(e) => { addFiles([...(e.target.files || [])]); e.target.value = ""; }} />
      {batch ? (
        <div className="cur">
          <div style={{ fontWeight: 600 }}>Current batch <span className="mono">{batch.id}</span></div>
          <div className="progress"><i style={{ width: `${pctDone}%` }} /></div>
          <div className="muted num" style={{ fontSize: 13, display: "flex", justifyContent: "space-between", gap: 8 }}>
            <span>{done} of {files.length} files processed</span>
            <span style={{ display: "flex", gap: 10 }}>
              <button className="link" onClick={() => setShowFiles((x) => !x)}>{showFiles ? "Hide files" : "Show files"}</button>
              {!processing && <button className="link" onClick={() => { try { sessionStorage.removeItem(KEY); } catch { /* */ } setShowFiles(false); load(); }}>Clear</button>}
            </span>
          </div>
        </div>
      ) : (
        <div className="cur muted" style={{ fontSize: 13 }}>No batch in progress. Files you add while a batch is processing join that batch.</div>
      )}
      {rejected && <div className="rejected" style={{ flexBasis: "100%", marginTop: 0 }}>{rejected}</div>}
      {stalled && <div className="lockbar" style={{ flexBasis: "100%" }}>
        Processing is not running on this server, so these files are waiting in the queue. They are processed when the
        application runs on the GPU server (worker turned on).</div>}
    </section>

    {batch && showFiles && (
      <section className="card">
        <Toolbar left={<h2>Processing · batch <span className="mono" style={{ fontWeight: 500 }}>{batch.id}</span></h2>}
          right={<span className="muted num">{done} of {files.length} files processed{done < files.length ? " · one file at a time, in upload order" : ""}</span>} />
        <div className="table-wrap"><table className="data"><thead><tr>
          <th style={{ width: 48 }}>#</th><th>File</th><th className="r">Size</th><th className="r">Pages</th><th>Pipeline</th><th>Status</th>
        </tr></thead><tbody>
          {files.map((f, i) => <FileRowView key={f.id} f={f} i={i} />)}
        </tbody></table></div>
      </section>
    )}

    <BatchHistory admin={me?.role === "Administrator"} />
  </>);
}

function FileRowView({ f, i }: { f: FileRow; i: number }) {
  const st = f.state;
  const idx = f.stage === "queued" || f.stage === "duplicate" || f.stage === "rejected" || f.stage === "error" ? -1
    : f.stage === "done" ? 4 : ORDER.indexOf(f.stage as typeof ORDER[number]);
  const holdIdx = st?.hold === "classify" ? 2 : st?.hold === "extract" ? 3 : -1;
  const status = f.stage === "queued" ? <span className="muted">Pending</span>
    : RUNNING.includes(f.stage) ? <span style={{ color: "var(--accent)", fontWeight: 500 }}>Processing…</span>
      : f.stage === "error" ? <span style={{ color: "var(--bad)", fontWeight: 500 }} title={f.error || ""}>Error</span>
        : st?.kind === "done" ? <span className="pill p-auto">Complete</span>
          : <span className="pill p-pending">{st?.text}</span>;
  return (<>
    <tr className={f.stage === "error" ? "err-row" : ""}>
      <td className="num muted">{i + 1}</td>
      <td className="mono" title={f.name}>{short(f.name)}</td>
      <td className="r num muted">{mb(f.size)}</td>
      <td className="r num">{f.stage === "done" ? f.pages : "—"}</td>
      <td><div className="stages">{ORDER.map((s, j) => {
        let c = j < idx ? "done" : j === idx ? "on" : "";
        if (holdIdx >= 0) c = j < holdIdx ? "done" : j === holdIdx ? "hold" : "";
        return <span key={s} style={{ display: "contents" }}>{j > 0 && <span className="arrow">›</span>}
          <span className={`stg ${c}`}>{c === "done" ? "✓ " : ""}{LBL[s]}</span></span>;
      })}</div></td>
      <td>{status}</td>
    </tr>
    {f.stage === "error" && f.error && <tr><td /><td colSpan={5} style={{ fontSize: 12.5, color: "var(--bad)", paddingTop: 0 }}>{f.error}</td></tr>}
  </>);
}
