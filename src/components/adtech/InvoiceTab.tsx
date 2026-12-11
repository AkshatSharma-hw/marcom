/** Finance reviews each simulated supplier bill against delivered spend. */

import { useState } from "react";
import { Receipt } from "lucide-react";
import { toast } from "sonner";

import { FilteredEmpty } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  INVOICE_TOLERANCE_PCT, invoiceCheck, type InvoiceCheck, type InvoiceStatus, type MediaInvoice,
} from "@/data/enterprise/adtech";
import { fmtDateShort } from "@/lib/format";
import { BlockedLine, InvoiceBadge, Money, TabNote } from "./shared";
import { INVOICE_TONE } from "./tones";
import { adtechActions, type AdtechEnv } from "./useAdtechEnv";

interface InvoiceRow extends MediaInvoice {
  check: InvoiceCheck;
}

const STATUSES = Object.keys(INVOICE_TONE) as InvoiceStatus[];
/** FIN-018: who clears a bill above tolerance, and where. */
const ABOVE_TOLERANCE_NOTE = "Above tolerance: finance settles it with a reason on Budget governance > Spend tracking.";
type InvoiceFilter = "all" | InvoiceStatus;

export function InvoiceTab({ env }: { env: AdtechEnv }) {
  const [status, setStatus] = useState<InvoiceFilter>("all");
  const actions = adtechActions(env);
  const rows: InvoiceRow[] = env.scopedInvoices.map((i) => ({ ...i, check: invoiceCheck(i, env.facts.records) }));
  const shown = status === "all" ? rows : rows.filter((r) => r.status === status);
  const money = (r: InvoiceRow, value: number) => <Money value={value} currency={env.currencyFor(r.brandId)} hidden={env.budgetHidden} />;

  const review = (row: InvoiceRow, status: "Reviewed" | "Queried") => {
    /* FIN-018 (U-54): a bill above tolerance is settled with a reason by finance on Spend tracking,
       which tells the Paid Media Lead. A one-click review here would clear its budget-line flag silently. */
    if (row.check.aboveTolerance) return;
    actions.reviewInvoice(row, status);
    toast.success(`${row.id} ${status.toLowerCase()}`);
  };

  const columns: Column<InvoiceRow>[] = [
    { key: "id", label: "Invoice", sort: (r) => r.id, csv: (r) => r.id, cell: (r) => <span className="font-mono text-xs">{r.id}</span> },
    {
      key: "line",
      label: "Line",
      sort: (r) => env.lineName(r.lineId),
      csv: (r) => env.lineName(r.lineId),
      cell: (r) => (
        <div className="min-w-48">
          <div>{env.lineName(r.lineId)}</div>
          <div className="text-xs text-muted-foreground">{env.brandName(r.brandId)}, {r.supplier}</div>
        </div>
      ),
    },
    { key: "period", label: "Delivery to", sort: (r) => r.periodEnd, csv: (r) => r.periodEnd, cell: (r) => fmtDateShort(r.periodEnd) },
    { key: "amount", label: "Billed", right: true, money: (r) => env.currencyFor(r.brandId), sort: (r) => env.budgetSort(r.amount), csv: (r) => env.budgetCsv(r.amount), cell: (r) => money(r, r.amount) },
    { key: "delivered", label: "Delivered", right: true, money: (r) => env.currencyFor(r.brandId), sort: (r) => env.budgetSort(r.check.delivered), csv: (r) => env.budgetCsv(r.check.delivered), cell: (r) => money(r, r.check.delivered) },
    {
      key: "difference",
      label: "Difference",
      right: true,
      sort: (r) => r.check.differencePct,
      csv: (r) => r.check.differencePct.toFixed(1),
      cell: (r) => (
        <div>
          {r.check.differencePct.toFixed(1)}%
          {r.check.aboveTolerance && <BlockedLine>Above tolerance</BlockedLine>}
        </div>
      ),
    },
    { key: "status", label: "Status", sort: (r) => r.status, csv: (r) => r.status, cell: (r) => <InvoiceBadge status={r.status} /> },
    {
      key: "actions",
      label: "Actions",
      cell: (r) =>
        env.canReview && r.status === "Awaiting review" && r.check.aboveTolerance ? (
          <span className="block max-w-48 text-xs text-muted-foreground">{ABOVE_TOLERANCE_NOTE}</span>
        ) : env.canReview && r.status === "Awaiting review" ? (
          <div className="flex gap-1">
            <Button size="sm" variant="outline" aria-label={`Mark ${r.id} reviewed`} onClick={() => review(r, "Reviewed")}>Reviewed</Button>
            <Button size="sm" variant="ghost" aria-label={`Query ${r.id}`} onClick={() => review(r, "Queried")}>Query</Button>
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">{r.reviewerStakeholderId ? env.personName(r.reviewerStakeholderId) : "Waiting on finance"}</span>
        ),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ExternalDataLabel feed="m7.3-invoices" />
        <SimulatedChip />
      </div>
      <TabNote>Finance reviews bills against delivered spend. A difference above {INVOICE_TOLERANCE_PCT.toFixed(1)}% is flagged. No invoice reaches a finance system from here.</TabNote>
      {rows.length > 0 && (
        <StatusFilterCards<InvoiceFilter>
          label="Filter invoices by review status"
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: "All invoices", count: rows.length },
            ...STATUSES.map((value) => ({
              value,
              label: value,
              count: rows.filter((r) => r.status === value).length,
              // The card takes the colour of the status pill in the grid.
              tone: filterTone(INVOICE_TONE[value]),
            })),
          ]}
        />
      )}
      <DataList
        id="adtech-invoices"
        rows={shown}
        outside={{ total: rows.length, active: status !== "all", onClear: () => setStatus("all") }}
        columns={columns}
        text={(r) => `${r.id} ${env.lineName(r.lineId)} ${r.supplier}`}
        statusOf={(r) => r.status}
        empty={
          rows.length > 0 ? (
            <FilteredEmpty onClear={() => setStatus("all")}>No invoice in this scope is {status.toLowerCase()}.</FilteredEmpty>
          ) : (
            <EmptyState icon={Receipt} title="Supplier bills for media lines appear here for finance to review." />
          )
        }
      />
    </div>
  );
}
