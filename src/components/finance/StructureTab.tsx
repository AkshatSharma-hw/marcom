/** FR-X8.01 and SC-14. The budget lines. A brand approver approves that brand's own lines. */

import { HELD_CURRENCY } from "@/lib/money";
import { useState } from "react";
import { Layers, Plus } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { plural } from "@/lib/format";
import { approvedMaximum, percentShares } from "@/data/enterprise/channels";
import { isOwnDecision } from "@/data/enterprise/orgApproval";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import {
  BUDGET_CATEGORIES, RELEASED_LABEL, RELEASE_PENDING_LABEL, approvalBlockers, approveLine, brandPosition, defaultForecastRow,
  OWN_LINE_REFUSAL, fmtAmount, lineBudget, lineFlags, lineLimitBlock, releaseCancelledLine,
  type BudgetLine,
} from "@/data/enterprise/finance";
import { usePlanFlow } from "@/components/planning/usePlanFlow";
import type { PlanLine } from "@/data/enterprise/planning";
import { LineDialog } from "./LineDialog";
import { LineSheet } from "./LineSheet";
import { fmtPctValue } from "./labels";
import { BrandCurrency, CategoryBadge, LineStatusBadge, Money, OpenRowButton } from "./shared";
import type { FinanceEnv } from "./useFinanceEnv";

const blockersOf = (env: FinanceEnv, line: BudgetLine): string[] => {
  const blockers = approvalBlockers(
    line,
    brandPosition(line.brandId, env.allocations.records, env.lines, env.allMoves),
    env.allMoves,
    env.currencyOfBrand(line.brandId),
  );
  /* Report R24: above the approval limit the line waits on the CFO, and the row says so. */
  const overLimit = line.status === "Approved" ? null : lineLimitBlock(line, env.role, env.allMoves, env.approvalLimit, env.currencyOfBrand(line.brandId));
  return overLimit ? [...blockers, overLimit] : blockers;
};

function FlagCell({ env, line, onOpenTab }: { env: FinanceEnv; line: BudgetLine; onOpenTab: (tab: string) => void }) {
  const flags = lineFlags(line, env.sources);
  if (!flags.flagged) return <span className="text-xs text-muted-foreground">None</span>;
  const why = [
    flags.unreconciledMonths.length > 0 ? `SAP difference in ${flags.unreconciledMonths.join(", ")}` : "",
    flags.invoiceIds.length > 0 ? `Invoice ${flags.invoiceIds.join(", ")} above tolerance` : "",
  ].filter(Boolean).join(". ");
  return (
    <button type="button" className="rounded-full text-left transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onOpenTab("spend")} title={why} aria-label={`Flagged: ${why}`}>
      <StatusBadge status="Off track">Unreconciled</StatusBadge>
    </button>
  );
}

export function StructureTab({ env, onOpenTab }: { env: FinanceEnv; onOpenTab: (tab: string) => void }) {
  const [editing, setEditing] = useState<BudgetLine | "new" | null>(null);
  /* The id, not the line, so the sheet follows an approval or a move made while it is open. */
  const [detailId, setDetailId] = useState<string | null>(null);
  const [releasing, setReleasing] = useState<BudgetLine | null>(null);
  /* PLAN-001 and WF-001: a line M1.2 raised is funded by the planning rule, here as on /planning. */
  const flow = usePlanFlow();
  const [funding, setFunding] = useState<PlanLine | null>(null);
  /* FIN-007: finance returns a plan line to its requester with a reason. */
  const [returning, setReturning] = useState<PlanLine | null>(null);
  const fundsByPlan = (line: BudgetLine): PlanLine | undefined => {
    const plan = line.planLineId ? env.planLines.records.find((p) => p.id === line.planLineId) : undefined;
    return plan && !plan.budgetApproved && line.status !== "Approved" ? plan : undefined;
  };
  const fund = (plan: PlanLine) => {
    const result = flow.approveLine(plan);
    if (result.ok === false) return void toast.error(result.error);
    toast.success(result.toast);
  };
  const detail = env.scopedLines.find((l) => l.id === detailId) ?? null;
  const canAdd = env.db.brands.some((b) => env.visibleBrands.includes(b.id) && env.canEditLine(b.id));

  const approve = (line: BudgetLine) => {
    const result = approveLine(line, {
      role: env.role,
      actorId: env.actorId,
      actorBrandIds: env.held,
      position: brandPosition(line.brandId, env.allocations.records, env.lines, env.allMoves),
      moves: env.allMoves,
      currency: env.currencyOfBrand(line.brandId),
      limit: env.approvalLimit,
    });
    if (result.ok === false) {
      toast.error(result.error);
      return;
    }
    env.storedLines.updateIn(line.id, result.patch);
    /* A draft held no forecast, so an approved line starts spread over the open months. */
    if (!env.forecast.records.some((r) => r.lineId === line.id)) env.forecast.createIn(defaultForecastRow(line));
    /* M1.2 reads the same approval, so the two pages cannot disagree. */
    if (line.planLineId) env.planLines.updateIn(line.planLineId, { budgetApproved: true });
    toast.success(`${line.name} approved`);
  };

  /* FIN-010: the release is confirmed first, since it moves money to the pool. */
  const release = (line: BudgetLine) => {
    const result = releaseCancelledLine(line, {
      role: env.role,
      actorId: env.actorId,
      campaigns: env.db.campaigns,
      moves: env.allMoves,
      sources: env.sources,
      pool: env.pool.records,
    });
    if (result.ok === false) {
      toast.error(result.error);
      return;
    }
    env.storedLines.updateIn(line.id, result.patch);
    env.pool.createIn(result.entry);
    toast.success(`${fmtAmount(result.entry.amount, env.currencyOfBrand(line.brandId))} released to the pool`);
  };
  const statusText = (l: BudgetLine): string => {
    const state = env.releaseOf(l);
    return state ? (state.status === "Pending" ? RELEASE_PENDING_LABEL : RELEASED_LABEL) : l.status;
  };

  const budgetOf = (line: BudgetLine): number => lineBudget(line, env.allMoves).current;
  const money = (line: BudgetLine, value: number) => <Money held={value} currency={env.currencyOfBrand(line.brandId)} />;

  const columns: Column<BudgetLine>[] = [
    { key: "id", label: "Line", sort: (l) => l.id, csv: (l) => l.id, cell: (l) => <span className="font-mono text-xs">{l.id}</span> },
    {
      key: "name", label: "Name", sort: (l) => l.name, csv: (l) => l.name,
      cell: (l) => <span className="font-medium">{l.name}</span>,
    },
    { key: "brand", label: "Brand", sort: (l) => env.brandName(l.brandId), csv: (l) => env.brandName(l.brandId), cell: (l) => env.brandName(l.brandId) },
    { key: "product", label: "Product", sort: (l) => env.productName(l.productId), csv: (l) => env.productName(l.productId), cell: (l) => env.productName(l.productId) },
    { key: "unit", label: "Business unit", sort: (l) => env.unitName(l.businessUnitId), csv: (l) => env.unitName(l.businessUnitId), cell: (l) => env.unitName(l.businessUnitId) },
    { key: "region", label: "Region", sort: (l) => env.regionNames(l.regionIds), csv: (l) => env.regionNames(l.regionIds), cell: (l) => env.regionNames(l.regionIds) },
    { key: "channel", label: "Channel", sort: (l) => env.channelName(l.channelId), csv: (l) => env.channelName(l.channelId), cell: (l) => env.channelName(l.channelId) },
    { key: "category", label: "Category", sort: (l) => l.category, csv: (l) => l.category || "None", cell: (l) => <CategoryBadge category={l.category} /> },
    { key: "basis", label: "Basis", sort: (l) => l.basis, csv: (l) => l.basis, cell: (l) => l.basis },
    { key: "budget", label: "Budget", right: true, money: HELD_CURRENCY, sort: budgetOf, csv: budgetOf, cell: (l) => money(l, budgetOf(l)) },
    {
      key: "maximum", label: "Channel approved maximum", right: true, money: (l) => env.currencyOfBrand(l.brandId),
      sort: (l) => approvedMaximum(env.channelLines.records, l.brandId, l.channelId),
      csv: (l) => approvedMaximum(env.channelLines.records, l.brandId, l.channelId),
      cell: (l) => (l.channelId ? <BrandCurrency value={approvedMaximum(env.channelLines.records, l.brandId, l.channelId)} currency={env.currencyOfBrand(l.brandId)} /> : "Not by channel"),
    },
    {
      key: "status", label: "Status", sort: statusText, csv: statusText,
      cell: (l) => {
        /* FIN-010: a cancelled campaign's line says so, pending its release or after it. */
        const release = env.releaseOf(l);
        const plan = fundsByPlan(l);
        if (!release && plan) {
          return (
            <span className="inline-flex flex-wrap items-center gap-1">
              <LineStatusBadge status={l.status} />
              <span className="text-xs text-muted-foreground" data-testid="line-finance-state">{flow.lineState(plan).status}</span>
            </span>
          );
        }
        if (!release) return <LineStatusBadge status={l.status} />;
        return release.status === "Pending"
          ? <StatusBadge status="In approval" className="whitespace-normal">{RELEASE_PENDING_LABEL}</StatusBadge>
          : <StatusBadge status="Completed" className="whitespace-normal">{RELEASED_LABEL}</StatusBadge>;
      },
    },
    {
      key: "flags", label: "Flags",
      sort: (l) => (lineFlags(l, env.sources).flagged ? 1 : 0),
      csv: (l) => (lineFlags(l, env.sources).flagged ? "Unreconciled" : "None"),
      cell: (l) => <FlagCell env={env} line={l} onOpenTab={onOpenTab} />,
    },
    {
      key: "actions", label: "Actions",
      cell: (l) => {
        const release = env.releaseOf(l);
        if (release?.status === "Pending") {
          return env.canRelease ? (
            <Button size="sm" className="h-7" onClick={() => setReleasing(l)} aria-label={`Release ${l.name} to the pool`}>
              Release {fmtAmount(release.amount, env.currencyOfBrand(l.brandId))} to the pool
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground">Waiting on the CFO or the Finance Analyst</span>
          );
        }
        if (l.status === "Approved") return <span className="text-xs text-muted-foreground">Moves through reallocation</span>;
        const plan = fundsByPlan(l);
        if (plan) {
          const state = flow.lineState(plan);
          const mine = flow.rights.canApproveBudget && state.stepRole === env.role;
          return (
            <div className="space-y-1">
              <div className="flex gap-1">
                {env.canEditLine(l.brandId) && <Button size="sm" variant="outline" className="h-7" onClick={() => setEditing(l)}>Edit</Button>}
                {mine && (
                  <Button size="sm" className="h-7" disabled={state.block !== null} onClick={() => setFunding(plan)} aria-label={`Approve ${l.name}`}>Approve line</Button>
                )}
                {mine && (
                  <Button size="sm" variant="outline" className="h-7" onClick={() => setReturning(plan)} aria-label={`Return ${l.name}`}>Return</Button>
                )}
              </div>
              {state.stage === "returned"
                ? <p data-testid="line-returned" className="max-w-56 text-xs text-muted-foreground">Returned to requester: {plan.financeReturn?.reason} The requester edits and resubmits it.</p>
                : mine
                  ? state.block && <p data-testid="line-blocker" className="max-w-56 text-xs text-destructive">{state.block}</p>
                  : <p className="max-w-56 text-xs text-muted-foreground">{state.status}: the Finance Analyst approves, and above {fmtAmount(flow.limit, env.currencyOfBrand(l.brandId))} the CFO funds it.</p>}
            </div>
          );
        }
        /* FIN-006: the person who raised a line cannot approve it, and the row says so. */
        const own = env.canApproveLine(l.brandId) && isOwnDecision(env.actorId, l.raisedByStakeholderId);
        const blockers = own ? [OWN_LINE_REFUSAL, ...blockersOf(env, l)] : blockersOf(env, l);
        return (
          <div className="space-y-1">
            <div className="flex gap-1">
              {env.canEditLine(l.brandId) && <Button size="sm" variant="outline" className="h-7" onClick={() => setEditing(l)}>Edit</Button>}
              {env.canApproveLine(l.brandId) && (
                <Button size="sm" className="h-7" disabled={blockers.length > 0} onClick={() => approve(l)} aria-label={`Approve ${l.name}`}>Approve</Button>
              )}
            </div>
            {blockers.map((b) => <p key={b} data-testid="line-blocker" className="max-w-56 text-xs text-destructive">{b}</p>)}
          </div>
        );
      },
    },
    { key: "open", label: "Details", cell: (l) => <OpenRowButton label={`Open details for ${l.name}`} onClick={() => setDetailId(l.id)} /> },
  ];

  const approvedCount = env.scopedLines.filter((l) => l.status === "Approved").length;
  /* FIN-020: the shares round as the model table on Total does, so one share reads one value. */
  const shares = percentShares(BUDGET_CATEGORIES.map((c) => env.approvedInScope[c]));

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        {BUDGET_CATEGORIES.map((category) => (
          <div key={category} data-testid={`category-${category}`}>
            <KpiTile
              className="h-full"
              label={category}
              value={<Money held={env.approvedInScope[category]} currency={env.scopeCurrency} />}
              count={plural(env.scopedLines.filter((l) => l.category === category && l.status === "Approved").length, "line")}
              sub={`${fmtPctValue(shares[BUDGET_CATEGORIES.indexOf(category)])} of approved lines in this scope`}
            />
          </div>
        ))}
      </div>
      <SectionHeading
        icon={<Layers />}
        title="Budget lines"
        tone={env.flagged.length > 0 ? "destructive" : "neutral"}
        summary={`${plural(env.scopedLines.length, "line")} · ${approvedCount} approved · ${env.scopedLines.length - approvedCount} draft · ${env.flagged.length} unreconciled`}
      />
      <DataList
        id="finance-lines"
        rows={env.scopedLines}
        columns={columns}
        text={(l) => `${l.id} ${l.name} ${env.brandName(l.brandId)} ${l.category}`}
        statusOf={(l) => (l.category === "" ? "No category" : l.status)}
        statusLabel="states"
        defaultHidden={["id", "product", "unit", "maximum"]}
        actions={canAdd ? <Button size="sm" onClick={() => setEditing("new")}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Add line</Button> : undefined}
        empty={
          <EmptyState
            icon={Layers}
            title="No budget lines in this scope"
            hint="Budget lines set money by brand, business unit, region, channel and category."
            action={canAdd ? { label: "Add line", onClick: () => setEditing("new") } : undefined}
          />
        }
      />
      {editing && <LineDialog env={env} line={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
      {detail && <LineSheet env={env} line={detail} onClose={() => setDetailId(null)} onOpenTab={onOpenTab} />}
      {funding && (
        <DecisionConfirm
          open
          verb="Approve"
          object={`plan line ${funding.name}, ${fmtAmount(funding.planned, env.currencyOfBrand(funding.brandId))}`}
          consequence={!funding.financeApprovedBy && funding.planned > flow.limit
            ? `Above ${fmtAmount(flow.limit, env.currencyOfBrand(funding.brandId))} the line then goes to the CFO, who funds it and is told now.`
            : "It becomes funded. The requester and the CMO are told."}
          onConfirm={() => {
            const plan = funding;
            setFunding(null);
            fund(plan);
          }}
          onCancel={() => setFunding(null)}
        />
      )}
      {returning && (
        <DecisionConfirm
          open
          verb="Return"
          object={`plan line ${returning.name}, ${fmtAmount(returning.planned, env.currencyOfBrand(returning.brandId))}`}
          consequence="It goes back to the requester to edit and resubmit, with your reason. It comes back to finance when resubmitted."
          onConfirm={(reason) => {
            const plan = returning;
            setReturning(null);
            const result = flow.returnLine(plan, reason);
            if (result.ok === false) return void toast.error(result.error);
            toast.success(result.toast);
          }}
          onCancel={() => setReturning(null)}
        />
      )}
      {releasing && (
        <DecisionConfirm
          open
          verb="Release to the pool"
          object={releasing.name}
          consequence={`${fmtAmount(env.releaseOf(releasing)?.amount ?? 0, env.currencyOfBrand(releasing.brandId))} leaves this line, whose campaign is cancelled, and joins the central pool. The line keeps only what was spent or promised.`}
          reasonRequired={false}
          onConfirm={() => {
            const line = releasing;
            setReleasing(null);
            release(line);
          }}
          onCancel={() => setReleasing(null)}
        />
      )}
    </div>
  );
}
