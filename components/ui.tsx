"use client";
// 07 Dec 2026 (Option A layout): pieces shared by every list screen.
// - Toolbar: the first row inside a table card (what is shown, search, buttons); there is no page title any more.
// - usePager / Pager: 50 rows per page (25 / 50 / 100), page buttons under the table.
// - useLive: the list reloads by itself; new rows appear on top with a short green highlight. When the user is on
//   page 2+ or has scrolled down, the list does not jump: a "N new … · Show" bar appears instead.
// - useRunningFile: the file being processed right now, shown as a grey "Processing…" row on top of the list.
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { showClass, type BatchView } from "@/lib/types";

/* ---- toolbar ------------------------------------------------------------------------------------------- */
export function Toolbar({ left, right }: { left: React.ReactNode; right?: React.ReactNode }) {
  return <div className="tbar"><div className="tbar-l">{left}</div>{right && <div className="tbar-r">{right}</div>}</div>;
}

export function Showing({ label, n }: { label: string; n?: number | null }) {
  return <><span>Showing</span><span className="showing">{label}{n != null && <b className="num">{n}</b>}</span></>;
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="sbox">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {value && <button type="button" className="sbox-x" onClick={() => onChange("")} aria-label="Clear search">×</button>}
    </label>
  );
}

/** The list chosen in the tab's menu (?f=…). An unknown value falls back to the first one. */
export function useView<K extends string>(keys: readonly K[], param = "f"): K {
  const v = useSearchParams().get(param);
  return keys.includes(v as K) ? (v as K) : keys[0];
}

/** Class of a page as a coloured label: Front Check green, Back Check purple, Non-Check sky blue (09 Dec 2026: was grey;
 *  shown names from showClass). */
export function ClassPill({ label }: { label: string | null }) {
  if (!label) return <span className="pill p-pending">Review</span>;
  const c = label === "Check (front)" ? "p-front" : label === "Back of check" ? "p-back" : label === "Non-check" ? "p-nonchk" : "p-non";
  return <span className={`pill ${c}`}>{showClass(label)}</span>;
}

/* ---- paging -------------------------------------------------------------------------------------------- */
const SIZE_KEY = "ais-rows-per-page";
const SIZES = [25, 50, 100];

export interface Paged<T> {
  rows: T[]; total: number; page: number; pages: number; size: number; from: number; to: number;
  go: (p: number) => void; setSize: (n: number) => void; wrap: React.RefObject<HTMLDivElement | null>; atTop: () => boolean;
}

/** Splits rows into pages. The page goes back to 1 when resetKey changes (other list, dates or search). */
export function usePager<T>(all: T[], resetKey: string): Paged<T> {
  const [page, setPage] = useState(1);
  const [size, setSizeState] = useState(50);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try { const n = Number(localStorage.getItem(SIZE_KEY)); if (SIZES.includes(n)) setSizeState(n); } catch { /* storage blocked */ }
  }, []);
  useEffect(() => { setPage(1); }, [resetKey]);
  const pages = Math.max(1, Math.ceil(all.length / size));
  const p = Math.min(page, pages);
  const st = useRef({ p });
  st.current.p = p;
  const top = () => { if (wrap.current) wrap.current.scrollTop = 0; };
  const go = (n: number) => { setPage(Math.max(1, Math.min(n, pages))); top(); };
  const setSize = (n: number) => {
    setSizeState(n); setPage(1); top();
    try { localStorage.setItem(SIZE_KEY, String(n)); } catch { /* storage blocked */ }
  };
  const atTop = useCallback(() => st.current.p === 1 && (wrap.current?.scrollTop ?? 0) < 40 && window.scrollY < 200, []);
  const from = all.length ? (p - 1) * size + 1 : 0;
  const to = Math.min(p * size, all.length);
  return { rows: all.slice((p - 1) * size, p * size), total: all.length, page: p, pages, size, from, to, go, setSize, wrap, atTop };
}

export function Pager({ pg, order = "newest first" }: { pg: Paged<unknown>; order?: string }) {
  if (!pg.total) return null;
  const nums: number[] = [];
  const a = Math.max(1, Math.min(pg.page - 2, pg.pages - 4));
  for (let i = a; i <= Math.min(pg.pages, a + 4); i++) nums.push(i);
  return (
    <div className="pager">
      <span>Showing <b className="num">{pg.from}–{pg.to}</b> of <b className="num">{pg.total}</b>{order ? ` · ${order}` : ""}</span>
      <div className="pg">
        <button type="button" onClick={() => pg.go(pg.page - 1)} disabled={pg.page === 1} aria-label="Previous page">‹</button>
        {nums.map((n) => <button key={n} type="button" aria-current={n === pg.page ? "page" : undefined} onClick={() => pg.go(n)}>{n}</button>)}
        <button type="button" onClick={() => pg.go(pg.page + 1)} disabled={pg.page === pg.pages} aria-label="Next page">›</button>
      </div>
      <label className="pg-size">Rows per page
        <select value={pg.size} onChange={(e) => pg.setSize(Number(e.target.value))}>{SIZES.map((n) => <option key={n}>{n}</option>)}</select>
      </label>
    </div>
  );
}

/* ---- live reload ----------------------------------------------------------------------------------------- */
/** Loads `url` now and again every `every` ms. `keys` lists the row keys of a response (to find new rows). */
export function useLive<D>(url: string | null, keys: (d: D) => string[], atTop: () => boolean, every = 10000) {
  const [data, setData] = useState<D | null>(null);
  const [waiting, setWaiting] = useState<D | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const ref = useRef({ data: null as D | null, url, keys, atTop });
  ref.current.data = data; ref.current.keys = keys; ref.current.atTop = atTop;

  const load = useCallback(async (mode: "replace" | "poll") => {
    const u = ref.current.url;
    if (!u) return;
    let d: D;
    try { d = await api<D>(u); } catch { return; }
    if (ref.current.url !== u) return;                    // the user changed list or dates meanwhile
    const cur = ref.current.data;
    if (mode === "replace" || !cur) { setData(d); setWaiting(null); setFresh(new Set()); return; }
    const old = new Set(ref.current.keys(cur));
    const added = ref.current.keys(d).filter((k) => !old.has(k));
    if (!added.length) { setData(d); setWaiting(null); return; }    // only changes of rows already shown
    if (ref.current.atTop()) { setData(d); setWaiting(null); setFresh(new Set(added)); }
    else setWaiting(d);                                              // keep the list still; show the bar
  }, []);

  useEffect(() => { ref.current.url = url; load("replace"); }, [url, load]);
  useEffect(() => {
    if (!url) return;
    const t = setInterval(() => { if (!document.hidden) load("poll"); }, every);
    return () => clearInterval(t);
  }, [url, every, load]);
  useEffect(() => {
    if (!fresh.size) return;
    const t = setTimeout(() => setFresh(new Set()), 5000);
    return () => clearTimeout(t);
  }, [fresh]);

  const newCount = waiting && data ? (() => { const o = new Set(keys(data)); return keys(waiting).filter((k) => !o.has(k)).length; })() : 0;
  const showNew = () => {
    if (!waiting || !data) return;
    const o = new Set(keys(data));
    setFresh(new Set(keys(waiting).filter((k) => !o.has(k))));
    setData(waiting); setWaiting(null);
  };
  return { data, fresh, newCount, showNew, reload: () => load("replace") };
}

export function NewBar({ n, what, onShow }: { n: number; what: string; onShow: () => void }) {
  if (!n) return null;
  return (
    <div className="newbar"><button type="button" onClick={onShow}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
      {n} new {what} · Show</button></div>
  );
}

/* ---- file being processed now ---------------------------------------------------------------------------- */
const RUN_STAGES = ["split", "ocr", "classify", "classified", "extract"];
const STAGE_TXT: Record<string, string> = {
  split: "splitting pages", ocr: "OCR step", classify: "classifying pages", classified: "waiting for extraction", extract: "extracting fields",
};

export function useRunningFile(on = true) {
  const [f, setF] = useState<{ name: string; step: string; left: number } | null>(null);
  useEffect(() => {
    if (!on) return;
    let stop = false;
    const tick = async () => {
      try {
        const b = (await api<BatchView[]>("/api/batches")).find((x) => x.status === "Processing");
        if (!b) { if (!stop) setF(null); return; }
        const d = await api<BatchView>(`/api/batches/${b.id}`);
        const r = d.files?.find((x) => RUN_STAGES.includes(x.stage));
        const left = d.files?.filter((x) => x.stage === "queued").length ?? 0;
        if (!stop) setF(r ? { name: r.name, step: STAGE_TXT[r.stage] || r.stage, left } : null);
      } catch { /* keep */ }
    };
    tick();
    const t = setInterval(() => { if (!document.hidden) tick(); }, 10000);
    return () => { stop = true; clearInterval(t); };
  }, [on]);
  return f;
}

export function ProcessingRow({ f, cols }: { f: { name: string; step: string; left: number } | null; cols: number }) {
  if (!f) return null;
  return (
    <tr className="proc"><td colSpan={cols}>
      <span className="proc-in"><span className="spin" /><b>{f.name}</b> · Processing… {f.step}{f.left ? ` · ${f.left} more file(s) waiting` : ""}</span>
    </td></tr>
  );
}
