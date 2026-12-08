"use client";
// 07 Dec 2026 (Option A): Page, Pay to and Check date columns added; "Lowest field" = confidence of the weakest field.
import { fmtCheckDate, fmtDT, pct, short, usd } from "@/lib/format";
import type { ExtView } from "@/lib/types";
import { QueueView } from "@/components/queue";

const search = (e: ExtView) => `${e.file} ${e.batch} ${e.values.payor ?? ""} ${e.values.pay_to ?? ""} ${e.values.check_no ?? ""}`;

export default function ExtractionPage() {
  return (
    <QueueView<ExtView> url="/api/extraction" type="ext" results what="checks" search={search} searchPh="Search payor, check # or file"
      pendingTxt={(n) => `${n} check(s) waiting in Review`}
      cols={["Batch", "Processed", "File", ">Page", "Payor name", "Pay to", "Check #", "Check date", ">Amount", ">Lowest field", "Status"]}
      row={(e) => {
        const st = e.status === "queued" ? "pending" : e.status;
        return (<>
          <td className="batch-id">{e.batch}</td><td className="num">{fmtDT(e.processed_at)}</td>
          <td className="mono" title={e.file}>{short(e.file)}</td><td className="r num">{e.page}</td>
          <td>{e.values.payor}</td><td>{e.values.pay_to}</td>
          <td className="num">{e.values.check_no}</td><td className="num">{fmtCheckDate(e.values.check_date)}</td>
          <td className="r num" style={{ fontWeight: 600 }}>{usd(e.values.amount)}</td>
          <td className="r"><span className={`conf ${st === "pending" ? "low" : ""}`}>{pct(e.min_conf)}</span></td>
          <td><span className={`pill p-${st}`}>{{ auto: "Auto", pending: "Pending", manual: "Manual", error: "Error" }[st]}</span></td>
        </>);
      }} />
  );
}
