/**
 * One media line, opened from the monitor or the budget list: its flight, its
 * pacing, its controls and what has come back from it. Read only.
 *
 * It shows a role nothing the tabs do not. Budget and spend go through the same
 * mask as the grids, and an agency, which has no brand-wide tabs, gets no
 * audience, channel ceiling or invoice here either.
 */

import { Code, DetailSection, Fact, FactGrid } from "@/components/automation/detailKit";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { fmtMoney } from "@/data/enterprise/accounts";
import { budgetHistory, conversionSummary, fmtBid, historyLine, monitorRows, type MediaLine } from "@/data/enterprise/adtech";
import { fmtDateShort, plural } from "@/lib/format";
import { InvoiceBadge, LineStatusBadge, Money, PaceBadge, PaceBar } from "./shared";
import type { AdtechEnv } from "./useAdtechEnv";

export function LineDetailSheet({ env, line, onClose }: { env: AdtechEnv; line: MediaLine; onClose: () => void }) {
  const currency = env.currencyFor(line.brandId);
  /* Flight to date, as the monitor paces it. A draft has not started, so it has no row. */
  const monitor = monitorRows([line], env.facts.records, env.conversions.records, "flight", env.asOf)[0];
  const funding = env.budgetList.find((r) => r.line.id === line.id);
  const returned = conversionSummary(env.scopedConversions.filter((c) => c.lineId === line.id));
  const invoices = env.scopedInvoices.filter((i) => i.lineId === line.id);
  const resolved = env.ruleFor(line);
  const money = (value: number) => <Money value={value} currency={currency} hidden={env.budgetHidden} />;
  const history = budgetHistory(env.changes.records, line.id);
  /* The channel plan's figures stay budget figures (ADT-006). */
  const planMoney = (value: number) => <Money value={value} currency={currency} hidden={env.planHidden} />;

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" data-testid="line-detail">
        <SheetHeader>
          <SheetTitle>{line.name}</SheetTitle>
          <SheetDescription>
            <Code>{line.id}</Code> · {env.brandName(line.brandId)}, {line.buyType}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <LineStatusBadge status={line.status} frozen={env.freezeOf(line)} />
            {monitor && <PaceBadge pace={monitor.pace} />}
          </div>

          <FactGrid>
            <Fact label="Campaign">{env.campaignName(line.campaignId)}</Fact>
            <Fact label="Funded from">{env.channelName(line.channelId)}</Fact>
            <Fact label="Flight">{fmtDateShort(line.flightStart)} to {fmtDateShort(line.flightEnd)}</Fact>
            <Fact label="Owner">{env.personName(line.ownerStakeholderId)}</Fact>
            <Fact label="Product feed">{env.productName(line.productId)}</Fact>
            {!env.hidesBrandTabs && <Fact label="Audience">{env.audienceName(line.audienceId)}</Fact>}
          </FactGrid>

          <DetailSection title="Budget and pacing" chip={`to ${fmtDateShort(env.asOf)}`}>
            <FactGrid>
              <Fact label="Budget">{money(line.budget)}</Fact>
              <Fact label="Spent">{money(monitor?.spent ?? funding?.spent ?? 0)}</Fact>
              {monitor && (
                <Fact label="Pacing, flight to date" wide>
                  <PaceBar spent={monitor.spent} expected={monitor.pace.expected} budget={line.budget} />
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {money(monitor.spent)} of {money(Math.round(monitor.pace.expected))} planned
                  </span>
                </Fact>
              )}
              {!env.hidesBrandTabs && funding && (
                <>
                  <Fact label="Approved maximum">{planMoney(funding.maximum)}</Fact>
                  <Fact label="Left on channel">
                    {planMoney(funding.left)}
                    {funding.heldForChange > 0 && !env.planHidden && (
                      <span className="block text-xs text-muted-foreground">{fmtMoney(funding.heldForChange, currency)} held for a waiting change</span>
                    )}
                  </Fact>
                  <Fact label="Budget change" wide>
                    {funding.pending
                      ? <>Change waiting{env.budgetHidden ? "" : `, to ${fmtMoney(funding.pending.toAmount, currency)}`}: {funding.pending.reason}</>
                      : "None waiting"}
                  </Fact>
                </>
              )}
            </FactGrid>
            {!env.hidesBrandTabs && funding?.problem && <p className="text-xs text-destructive">{funding.problem}</p>}
          </DetailSection>

          {/* ADT-002: who asked, who decided and why, newest first. */}
          {!env.hidesBrandTabs && !env.budgetHidden && history.length > 0 && (
            <DetailSection title="Budget history" chip={plural(history.length, "change")}>
              <ul className="space-y-1 text-xs text-muted-foreground" data-testid="budget-history">
                {history.map((change) => (
                  <li key={change.id}>{historyLine(change, env.personName, (value) => fmtMoney(value, currency))}</li>
                ))}
              </ul>
            </DetailSection>
          )}

          <DetailSection title="Bid and frequency controls" chip={resolved ? resolved.program.name : "No open program"}>
            <FactGrid>
              <Fact label="Strategy">{line.bidStrategy}</Fact>
              <Fact label="Bid ceiling"><span className="tabular-nums">{fmtBid(line.bidAmount, currency)}</span></Fact>
              <Fact label="Daily cap"><span className="tabular-nums">{fmtMoney(line.dailyCap, currency)}</span></Fact>
              <Fact label="Frequency cap"><span className="tabular-nums">{line.frequencyCap}</span> a week</Fact>
            </FactGrid>
          </DetailSection>

          <DetailSection title="Conversions returned" chip={plural(returned.total, "conversion")}>
            <p className="text-xs text-muted-foreground">
              {returned.total === 0
                ? "No conversion has returned for this line yet."
                : `${returned.clickThrough} click-through, ${returned.viewThrough} view-through. Simulated server-side events.`}
            </p>
          </DetailSection>

          {!env.hidesBrandTabs && (
            <DetailSection title="Supplier invoices" chip={plural(invoices.length, "invoice")}>
              {invoices.length === 0 ? (
                <p className="text-xs text-muted-foreground">No bill has arrived for this line.</p>
              ) : (
                <ul className="divide-y rounded-md border">
                  {invoices.map((invoice) => (
                    <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5 text-xs">
                      <span>
                        <Code>{invoice.id}</Code>
                        <span className="ml-2 text-muted-foreground">{invoice.supplier}, delivery to {fmtDateShort(invoice.periodEnd)}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="tabular-nums">{money(invoice.amount)}</span>
                        <InvoiceBadge status={invoice.status} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </DetailSection>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
