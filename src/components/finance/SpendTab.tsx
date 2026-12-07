/** FR-X8.05. Committed and actual spend from SAP and the media platforms, reconciled monthly. */

import { HELD_CURRENCY } from "@/lib/money";
import { useState } from "react";
import { CalendarDays, CalendarRange, FileText, Receipt } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CardHeading } from "@/components/platform/CardHeading";
import { CountChip } from "@/components/platform/CountChip";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { Field, PickList, SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { routablePeople } from "@/data/enterprise/access";
import {
  INVOICE_TOLERANCE_PCT, canSettleInvoice, invoiceCheck, settleInvoice, varianceText, type InvoiceSettlement,
} from "@/data/enterprise/adtech";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";
import {
  invoiceRows, nextFinanceId, reconciliationMonths, reconciliationRun, spendRow, unapprovedSpendFlag,
  type InvoiceRow, type SpendRow,
} from "@/data/enterprise/finance";
import { YEAR_TO_DATE, actualsFromExtract, closedPeriods, validateTolerance } from "@/data/enterprise/planning";
import { Input } from "@/components/ui/input";
import { fmtStamp, plural } from "@/lib/format";
import { FiscalCalendar } from "./FiscalCalendar";
import { fmtSignedPct, monthLabel } from "./labels";
import { Money, ReconciliationBadge } from "./shared";
import type { FinanceEnv } from "./useFinanceEnv";

export function SpendTab({ env }: { env: FinanceEnv }) {
  const periods = closedPeriods();
  const [period, setPeriod] = useState(periods[periods.length - 1]);
  const months = reconciliationMonths(env.scopedLines, env.runs.records, env.sources);
  const rows = env.scopedLines.map((line) => spendRow(line, period, env.sources));
  const invoices = invoiceRows(env.scopedLines, env.sources);
  const chosen = months.find((m) => m.period === period);
  const flaggedRows = rows.filter((r) => r.flagged).length;
  const flaggedInvoices = invoices.filter((r) => r.flagged).length;
  const unapprovedRows = rows.filter((r) => r.unapproved > 0).length;
  const unapprovedFlag = (r: SpendRow) => unapprovedSpendFlag(r.unapproved, env.currencyOfBrand(r.line.brandId));

  /* FIN-018: finance accepts the variance or queries the supplier; the Paid Media Manager is told. */
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const [settling, setSettling] = useState<{ row: InvoiceRow; action: InvoiceSettlement } | null>(null);
  const settles = canSettleInvoice(env.role);
  const checkOf = (r: InvoiceRow) => invoiceCheck(r.invoice, env.sources.dailyFacts);
  const settle = (row: InvoiceRow, action: InvoiceSettlement, reason: string) => {
    setSettling(null);
    const outcome = settleInvoice({
      invoice: row.invoice, check: checkOf(row), action, reason, role: env.role, actorId: env.actorId,
      currency: env.currencyOfBrand(row.line.brandId), people: routablePeople(),
      existingIds: notifications.records.map((n) => n.id), at: DEMO_NOW_ISO,
    });
    if (outcome.ok === false) return void toast.error(outcome.error);
    env.invoices.updateIn(row.invoice.id, outcome.patch);
    for (const notice of outcome.notices) notifications.createIn(notice);
    toast.success(action === "Accept variance" ? `${row.id} variance accepted` : `${row.id} queried with the supplier`);
  };

  /* FIN-017: finance sets the tolerance and reloads actuals here, where it reconciles. */
  const [tolerance, setTolerance] = useState(String(env.sources.tolerancePct));
  const [toleranceError, setToleranceError] = useState<string | undefined>();
  const saveTolerance = () => {
    const value = Number(tolerance);
    const error = validateTolerance(value);
    setToleranceError(error);
    const settings = env.settings.records[0];
    if (error || !settings) return;
    env.settings.updateIn(settings.id, { tolerancePct: value });
    toast.success(`Tolerance set to ${value.toFixed(1)}%`);
  };
  /* Simulated: there is no connector, so this reloads the seeded extract and writes a sync record. */
  const reload = () => {
    const extract = env.sources.extract;
    const stale = env.planLines.records.filter((l) => JSON.stringify(l.actuals) !== JSON.stringify(actualsFromExtract([...extract], l.id)));
    for (const line of stale) env.planLines.updateIn(line.id, { actuals: actualsFromExtract([...extract], line.id) });
    env.syncs.createIn({ at: DEMO_NOW_ISO, kind: "Manual", actorStakeholderId: env.actorId, linesUpdated: stale.length }, "SYN-");
    toast.success(`Reloaded the simulated extract: ${plural(stale.length, "line")} updated`);
  };

  const run = () => {
    const record = reconciliationRun(period, env.lines, env.sources, {
      id: nextFinanceId("RCN", env.runs.records),
      actorId: env.actorId,
    });
    env.runs.createIn(record);
    const flagged = record.flaggedLineIds.length;
    if (flagged > 0) toast.warning(`${monthLabel(period)} ran with ${flagged} flagged`, { description: "Simulated run. The flag stays on the line until actuals match SAP." });
    else toast.success(`${monthLabel(period)} reconciled`, { description: "Simulated run." });
  };

  const money = (row: SpendRow, value: number) => <Money held={value} currency={env.currencyOfBrand(row.line.brandId)} />;
  const columns: Column<SpendRow>[] = [
    { key: "name", label: "Line", sort: (r) => r.line.name, csv: (r) => r.line.name, cell: (r) => <span className="font-medium">{r.line.name}</span> },
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.line.brandId), csv: (r) => env.brandName(r.line.brandId), cell: (r) => env.brandName(r.line.brandId) },
    { key: "po", label: "Committed, SAP", right: true, money: HELD_CURRENCY, sort: (r) => r.purchaseOrders, csv: (r) => r.purchaseOrders, cell: (r) => money(r, r.purchaseOrders) },
    { key: "media-committed", label: "Committed, media", right: true, money: HELD_CURRENCY, sort: (r) => r.mediaBookings, csv: (r) => r.mediaBookings, cell: (r) => money(r, r.mediaBookings) },
    { key: "actual", label: "Actual", right: true, money: HELD_CURRENCY, sort: (r) => r.reconciliation.actual, csv: (r) => r.reconciliation.actual, cell: (r) => money(r, r.reconciliation.actual) },
    { key: "sap", label: "SAP extract", right: true, money: HELD_CURRENCY, sort: (r) => r.reconciliation.sap, csv: (r) => r.reconciliation.sap, cell: (r) => money(r, r.reconciliation.sap) },
    { key: "media", label: "Media platforms", right: true, money: HELD_CURRENCY, sort: (r) => r.media, csv: (r) => r.media, cell: (r) => money(r, r.media) },
    { key: "difference", label: "Difference", right: true, money: HELD_CURRENCY, sort: (r) => r.reconciliation.difference, csv: (r) => r.reconciliation.difference, cell: (r) => money(r, r.reconciliation.difference) },
    { key: "pct", label: "Difference %", right: true, sort: (r) => r.reconciliation.differencePct ?? 0, csv: (r) => fmtSignedPct(r.reconciliation.differencePct), cell: (r) => (r.reconciliation.differencePct === null ? "No SAP figure" : fmtSignedPct(r.reconciliation.differencePct)) },
    {
      key: "state", label: "State", sort: (r) => (r.unapproved > 0 ? 2 : r.flagged ? 1 : 0),
      csv: (r) => [r.unapproved > 0 ? unapprovedFlag(r) : "", r.flagged ? "Unreconciled" : "Within tolerance"].filter(Boolean).join("; "),
      cell: (r) => (
        <div className="flex flex-wrap gap-1">
          {r.unapproved > 0 && <StatusBadge status="Off track">{unapprovedFlag(r)}</StatusBadge>}
          <ReconciliationBadge state={r.flagged ? "Unreconciled" : "Reconciled"} />
        </div>
      ),
    },
  ];

  const invoiceColumns: Column<InvoiceRow>[] = [
    { key: "id", label: "Invoice", sort: (r) => r.id, csv: (r) => r.id, cell: (r) => <span className="font-mono text-xs">{r.id}</span> },
    { key: "supplier", label: "Supplier", sort: (r) => r.invoice.supplier, csv: (r) => r.invoice.supplier, cell: (r) => r.invoice.supplier },
    { key: "line", label: "Budget line", sort: (r) => r.line.name, csv: (r) => r.line.name, cell: (r) => r.line.name },
    { key: "amount", label: "Billed", right: true, money: HELD_CURRENCY, sort: (r) => r.amount, csv: (r) => r.amount, cell: (r) => <Money held={r.amount} currency={env.currencyOfBrand(r.line.brandId)} /> },
    { key: "delivered", label: "Delivered", right: true, money: HELD_CURRENCY, sort: (r) => r.delivered, csv: (r) => r.delivered, cell: (r) => <Money held={r.delivered} currency={env.currencyOfBrand(r.line.brandId)} /> },
    { key: "pct", label: "Difference %", right: true, sort: (r) => r.differencePct, csv: (r) => fmtSignedPct(r.differencePct), cell: (r) => fmtSignedPct(r.differencePct) },
    {
      key: "state", label: "State", sort: (r) => (r.flagged ? 1 : 0), csv: (r) => (r.flagged ? "Above tolerance" : r.invoice.status),
      cell: (r) => <StatusBadge status={r.flagged ? "Off track" : "Completed"}>{r.flagged ? "Above tolerance" : "Within tolerance"}</StatusBadge>,
    },
    ...(settles
      ? [{
          key: "actions",
          label: "Actions",
          cell: (r: InvoiceRow) => {
            if (!r.flagged) {
              return r.invoice.reviewNote
                ? <span className="block max-w-48 text-xs text-muted-foreground">Accepted: {r.invoice.reviewNote}</span>
                : null;
            }
            return (
              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="outline" onClick={() => setSettling({ row: r, action: "Accept variance" })}>Accept variance</Button>
                {r.invoice.status === "Queried"
                  ? <span className="block max-w-48 text-xs text-muted-foreground">Queried: {r.invoice.reviewNote}</span>
                  : <Button size="sm" variant="ghost" onClick={() => setSettling({ row: r, action: "Query supplier" })}>Query supplier</Button>}
              </div>
            );
          },
        } satisfies Column<InvoiceRow>]
      : []),
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <ExternalDataLabel feed="x8-sap-spend" />
            <ExternalDataLabel feed="x8-media-spend" />
            <SimulatedChip>Simulated SAP and media feeds</SimulatedChip>
            <span>Tolerance {env.sources.tolerancePct.toFixed(1)}%, set by finance.</span>
            <span>Last SAP sync {env.lastSyncAt ? `${fmtStamp(env.lastSyncAt)} UTC` : "not run"}.</span>
          </div>
          {env.canManageActuals && (
            <div className="flex flex-wrap items-end gap-3" data-testid="spend-actuals-controls">
              <div className="w-44">
                <Field id="spend-tolerance" label="Tolerance (%)" error={toleranceError}>
                  <div className="flex gap-1">
                    <Input id="spend-tolerance" type="number" min={0} step={0.1} value={tolerance} onChange={(e) => setTolerance(e.target.value)} />
                    <Button size="sm" variant="outline" onClick={saveTolerance}>Set</Button>
                  </div>
                </Field>
              </div>
              <Button size="sm" variant="outline" onClick={reload}>Reload actuals</Button>
            </div>
          )}
          <div className="flex flex-wrap gap-2" data-testid="month-strip">
            {months.map((m) => (
              <button
                key={m.period}
                type="button"
                className={`rounded-md border p-2 text-left text-xs transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${m.period === period ? "border-primary ring-1 ring-primary" : ""}`}
                aria-pressed={m.period === period}
                onClick={() => setPeriod(m.period)}
              >
                <span className="mb-1 block font-medium">{monthLabel(m.period)}</span>
                <ReconciliationBadge state={m.state} />
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-48">
              <PickList
                label="Period"
                value={period}
                onChange={setPeriod}
                options={[...periods.map((p) => ({ value: p, label: monthLabel(p) })), { value: YEAR_TO_DATE, label: "Year to date" }]}
              />
            </div>
            {env.canRunReconciliation && chosen && !chosen.run && (
              <Button size="sm" onClick={run}>Run reconciliation (simulated)</Button>
            )}
            {chosen?.run && <span className="text-xs text-muted-foreground">Run on {chosen.run.runOn} by {env.personName(chosen.run.runByStakeholderId)}.</span>}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeading
          icon={<CalendarDays />}
          title={<>Fiscal calendar, {env.fiscalYear}</>}
          description="Each closed month by its reconciliation state, with the days a month-end run was made and budget moved. Runs are simulated. Select a closed month to load it below."
          right={<CountChip className="shrink-0">{months.length} of 12 months closed</CountChip>}
          className="pb-2"
        />
        <CardContent>
          <FiscalCalendar env={env} months={months} onSelectPeriod={setPeriod} />
        </CardContent>
      </Card>
      <SectionHeading
        icon={<CalendarRange />}
        title={`Spend by line, ${period === YEAR_TO_DATE ? "year to date" : monthLabel(period)}`}
        tone={flaggedRows > 0 || unapprovedRows > 0 ? "destructive" : "neutral"}
        summary={`${plural(rows.length, "line")} · ${flaggedRows} unreconciled${unapprovedRows > 0 ? ` · ${unapprovedRows} committed while unapproved` : ""} · tolerance ${env.sources.tolerancePct.toFixed(1)}%`}
      />
      <DataList
        id="finance-spend"
        rows={rows}
        columns={columns}
        text={(r) => `${r.line.name} ${env.brandName(r.line.brandId)}`}
        statusOf={(r) => (r.flagged ? "Unreconciled" : "Within tolerance")}
        statusLabel="states"
        empty={<EmptyState icon={Receipt} title="No spend in this scope" hint="Committed and actual spend read here for each budget line." />}
      />
      <div className="space-y-2">
        <SectionHeading
          icon={<FileText />}
          title="Media invoices against delivered spend"
          tone={flaggedInvoices > 0 ? "destructive" : "neutral"}
          summary={`${plural(invoices.length, "invoice")} · ${flaggedInvoices} above tolerance`}
          action={<ExternalDataLabel feed="x8-media-invoices" />}
        />
        <p className="text-xs text-muted-foreground">A bill more than {INVOICE_TOLERANCE_PCT.toFixed(1)}% from delivered spend is flagged on its budget line until finance reviews it here.</p>
        <DataList
          id="finance-invoices"
          rows={invoices}
          columns={invoiceColumns}
          text={(r) => `${r.id} ${r.invoice.supplier} ${r.line.name}`}
          statusOf={(r) => (r.flagged ? "Above tolerance" : "Within tolerance")}
          statusLabel="states"
          empty={<EmptyState icon={Receipt} title="No media invoices in this scope" hint="Bills from the media platforms read here against what was delivered." />}
        />
      </div>
      {settling && (
        <DecisionConfirm
          open
          verb={settling.action}
          object={settling.row.id}
          title={`${settling.action === "Accept variance" ? "Accept the variance on" : "Query the supplier on"} ${settling.row.id}?`}
          consequence={settling.action === "Accept variance"
            ? `${settling.row.id} (${varianceText(checkOf(settling.row), env.currencyOfBrand(settling.row.line.brandId))}) is cleared and its budget line loses the flag. The Paid Media Manager is told.`
            : `${settling.row.id} stays flagged while ${settling.row.invoice.supplier} answers. The Paid Media Manager is told.`}
          reasonRequired
          reasonLabel={settling.action === "Accept variance" ? "Why the variance is accepted" : "What to ask the supplier"}
          onConfirm={(reason) => settle(settling.row, settling.action, reason)}
          onCancel={() => setSettling(null)}
        />
      )}
    </div>
  );
}
