/**
 * FR-X8.01. One budget line, read only: every field the grid keeps behind its
 * column chooser, the line's way to approval, its reconciliation flags and the
 * moves that touch it.
 *
 * Nothing here writes. Editing and approving stay in the grid, where the rights
 * and the blockers are checked; this is the place to read why a line stands
 * where it does. Figures come through the same `Money` cell as the grid, in the
 * brand's reporting currency.
 */

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { approvalBlockers, brandPosition, lineBudget, lineFlags, type BudgetLine } from "@/data/enterprise/finance";
import { fmtDate, plural } from "@/lib/format";
import { monthLabel } from "./labels";
import { CategoryBadge, DetailSection, Fact, LineStatusBadge, Money, MoveStatusBadge } from "./shared";
import type { FinanceEnv } from "./useFinanceEnv";

const SOURCE_LABEL: Record<BudgetLine["source"], string> = {
  Plan: "From the annual plan",
  Reserve: "From the test reserve",
  Manual: "Raised by hand",
};

/** Drafted, cleared of blockers, approved: the three things an approval needs, from the line itself. */
function lineRoute(env: FinanceEnv, line: BudgetLine, blockers: readonly string[]): WorkflowStep[] {
  const approved = line.status === "Approved";
  return [
    {
      id: "drafted",
      label: "Drafted",
      state: "done",
      owner: line.raisedByStakeholderId ? env.personName(line.raisedByStakeholderId) : undefined,
      meta: SOURCE_LABEL[line.source],
    },
    {
      id: "ready",
      label: "Ready to approve",
      state: approved || blockers.length === 0 ? "done" : "blocked",
      meta: approved || blockers.length === 0 ? "A category, a budget, and room in the brand's allocation" : undefined,
      note: approved ? undefined : blockers.join(" ") || undefined,
    },
    {
      id: "approved",
      label: "Approved",
      state: approved ? "done" : blockers.length === 0 ? "current" : "upcoming",
      owner: line.approverStakeholderId ? env.personName(line.approverStakeholderId) : undefined,
      meta: approved ? (line.approvedOn ? fmtDate(line.approvedOn) : "Approved") : "Then it changes only through reallocation",
    },
  ];
}

export function LineSheet({ env, line, onClose, onOpenTab }: { env: FinanceEnv; line: BudgetLine; onClose: () => void; onOpenTab: (tab: string) => void }) {
  const currency = env.currencyOfBrand(line.brandId);
  const budget = lineBudget(line, env.allMoves);
  const flags = lineFlags(line, env.sources);
  const blockers = line.status === "Approved"
    ? []
    : approvalBlockers(line, brandPosition(line.brandId, env.allocations.records, env.lines, env.allMoves), env.allMoves, currency);
  const moves = env.scopedMoves.filter((m) => m.sourceLineId === line.id || m.targetLineId === line.id);

  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="pr-6 text-base font-medium">{line.name}</SheetTitle>
          <SheetDescription>
            <span className="font-mono text-xs">{line.id}</span>
            {" · "}
            {SOURCE_LABEL[line.source]}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <LineStatusBadge status={line.status} />
            <CategoryBadge category={line.category} />
            {flags.flagged && <StatusBadge status="Off track">Unreconciled</StatusBadge>}
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Fact label="Brand">{env.brandName(line.brandId)}</Fact>
            <Fact label="Product">{env.productName(line.productId)}</Fact>
            <Fact label="Business unit">{env.unitName(line.businessUnitId)}</Fact>
            <Fact label="Region">{env.regionNames(line.regionIds)}</Fact>
            <Fact label="Channel">{env.channelName(line.channelId)}</Fact>
            <Fact label="Basis">{line.basis}</Fact>
            <Fact label="Budget"><Money held={budget.current} currency={currency} /></Fact>
            <Fact label="Set at"><Money held={budget.set} currency={currency} /></Fact>
            <Fact label="Moved in"><Money held={budget.movedIn} currency={currency} /></Fact>
            <Fact label="Moved out"><Money held={budget.movedOut} currency={currency} /></Fact>
            {budget.released > 0 && <Fact label="Released to the pool"><Money held={budget.released} currency={currency} /></Fact>}
            <Fact label="Owner">{env.personName(line.ownerStakeholderId)}</Fact>
            <Fact label="Approved on"><span className="tabular-nums">{line.status === "Approved" && line.approvedOn ? fmtDate(line.approvedOn) : "Not approved"}</span></Fact>
          </dl>

          <DetailSection title="Way to approval">
            <WorkflowPreview label={`Way to approval for ${line.name}`} orientation="vertical" steps={lineRoute(env, line, blockers)} />
          </DetailSection>

          <DetailSection title="Reconciliation flags" chip={<CountChip>{flags.flagged ? plural(flags.unreconciledMonths.length + flags.invoiceIds.length, "flag") : "None"}</CountChip>}>
            {flags.flagged ? (
              <div className="space-y-2 text-sm">
                {flags.unreconciledMonths.length > 0 && (
                  <p>Actuals differ from the SAP extract in {flags.unreconciledMonths.map(monthLabel).join(", ")}.</p>
                )}
                {flags.invoiceIds.length > 0 && (
                  <p>
                    Above tolerance against delivery:{" "}
                    {flags.invoiceIds.map((id, index) => (
                      <span key={id}>{index > 0 && ", "}<span className="font-mono text-xs">{id}</span></span>
                    ))}
                    .
                  </p>
                )}
                <Button size="sm" variant="outline" onClick={() => { onClose(); onOpenTab("spend"); }}>Open spend tracking</Button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Actuals match the SAP extract in every closed month, and no media invoice is above tolerance.</p>
            )}
          </DetailSection>

          <DetailSection title="Moves on this line" chip={<CountChip>{moves.length === 0 ? "None" : plural(moves.length, "move")}</CountChip>}>
            {moves.length === 0 ? (
              <p className="text-xs text-muted-foreground">No move gives to or takes from this line in the current scope.</p>
            ) : (
              <ul className="divide-y rounded-md border">
                {moves.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="font-mono text-xs">{m.id}</span>
                      <span className="ml-2 text-xs text-muted-foreground">{m.sourceLineId === line.id ? "Out of this line" : "Into this line"}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <Money held={m.amount} currency={env.currencyOfBrand(m.sourceBrandId)} />
                      <MoveStatusBadge status={m.status} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </DetailSection>
        </div>
      </SheetContent>
    </Sheet>
  );
}
