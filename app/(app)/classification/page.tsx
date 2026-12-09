"use client";
// 07 Dec 2026: the class is a coloured label - Check (front) green, Back of check purple, Non-check grey.
// 09 Dec 2026: shown as Front Check / Back Check / Non-Check, Non-Check in sky blue (ClassPill).
import { fmtDT, pct, short } from "@/lib/format";
import type { ClsView } from "@/lib/types";
import { QueueView } from "@/components/queue";
import { ClassPill } from "@/components/ui";

const search = (p: ClsView) => `${p.file} ${p.batch} ${p.label ?? ""}`;

export default function ClassificationPage() {
  return (
    <QueueView<ClsView> url="/api/classification" type="cls" what="pages" search={search} searchPh="Search file or batch"
      pendingTxt={(n) => `${n} page(s) waiting in Review for a class`}
      cols={["Batch", "Processed", "File", ">Page", "Class", ">Confidence", "Status"]}
      row={(p) => (<>
        <td className="batch-id">{p.batch}</td><td className="num">{fmtDT(p.processed_at)}</td>
        <td className="mono" title={p.file}>{short(p.file)}</td><td className="r num">{p.page}</td>
        <td><ClassPill label={p.label} /></td>
        <td className="r"><span className={`conf ${p.status === "pending" ? "low" : ""}`}>{pct(p.conf)}</span></td>
        <td><span className={`pill p-${p.status}`}>{{ auto: "Auto", pending: "Pending", manual: "Manual" }[p.status]}</span></td>
      </>)} />
  );
}
