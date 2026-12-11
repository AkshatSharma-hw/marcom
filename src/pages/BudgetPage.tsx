/**
 * Budget — per-BU budget vs committed spend (blueprint Part 5, module 17).
 *
 * XC-007 / BUDG-001: every figure reads the one budget book
 * (src/data/enterprise/budgetBook.ts): the Budget governance finance lines as they
 * stand after applied moves. A BU's planned money is its lines, a campaign's
 * allocation is its line, committed is purchase orders plus media bookings, and the
 * whole-company "Total planned" is the /finance total budget. A scoped view reads the
 * lines in its scope and names it. Scope-aware via useScope and the person's access.
 *
 * BUDG-002: only the CMO reforecasts (`decideReforecast`). The reforecast is held on
 * the BU's Budget row in the "budgets" collection, over the lines, so the card, the
 * total, utilization and remaining move at once and after reload; it is logged on the
 * card and in the audit trail, and the finance analysts and the BU's brand managers are
 * notified. Open Budget approvals (e.g. APR-015 on BUD-001)
 * surface as a "Pending approval" chip derived from the shared "approvals"
 * collection — deciding the approval in the inbox clears the chip.
 *
 * Planning depth:
 *  - FR-PP-08 — scenario comparison: conservative / base / aggressive cases
 *    per measured campaign, every off-plan figure expressed as a delta from
 *    the base case, plus a marginal-cost sensitivity read.
 *  - FR-PP-10 — spend thresholds: allocations above CMO_APPROVAL_THRESHOLD_USD
 *    route to CMO approval; the threshold is stated in the approval copy.
 *  - FR-PP-12 — plan vs actual: planned allocation, committed spend and
 *    attributed value per campaign, with deviations beyond
 *    MATERIAL_VARIANCE_THRESHOLD flagged as a material variance.
 */

import { HELD_CURRENCY, fmtMoneyIn, heldToShown, shownCurrency, shownToHeld } from "@/lib/money";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { BAR_LABEL } from "@/components/platform/chartKit";
import {
  Building2,
  ChevronDown,
  ChevronRight,
  Gauge,
  Hourglass,
  PiggyBank,
  Receipt,
  RefreshCcw,
  Scale,
  ShieldCheck,
  Target,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { KpiTile, type KpiTone } from "@/components/marcomm/KpiTile";
import { ShortMoney } from "@/components/platform/ShortMoney";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { SectionHeading } from "@/components/platform/SectionHeading";
import {
  StatusFilterCards,
  type StatusFilterOption,
} from "@/components/platform/StatusFilterCards";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { PageSkeleton } from "@/components/marcomm/PageSkeleton";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";

import { useHeldCollection, useLiveDBWith, useStoreScope, useStoreScopedDB } from "@/data/useLiveDB";
import { getPlanningSeed, type PlanLine } from "@/data/enterprise/planning";
import { storeHeld } from "@/data/enterprise/stores";
import { routablePeople } from "@/data/enterprise/access";
import {
  campaignAllocation,
  campaignCommitted,
  canReforecast as canReforecastRole,
  canReforecastUnit,
  decideReforecast,
  decideReforecastRequest,
  reforecastNeedsSecond,
  REFORECAST_LIMIT_PCT,
  reforecastLog,
  reforecastNotices,
  scopeTotal,
  unitPlan,
  type BookLine,
  type BookScope,
  type BudgetBook,
  type UnitPlan,
} from "@/data/enterprise/budgetBook";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { scopeText } from "@/data/enterprise/programs";
import { getSeedDB } from "@/data/seed";
import { useBudgetBook } from "@/components/finance/useBudgetBook";
import { useAuditLogger, useCollection } from "@/store/DataStore";
import {
  applyScope,
  campaignRoi,
  campaignsInScope,
  roiSummary,
  type RoiSummary,
  type Scope,
} from "@/data/selectors";
import type {
  Approval,
  Budget,
  BudgetScenario,
  BudgetScenarioKind,
  BusinessUnit,
  Campaign,
  Notification,
  SeedDB,
} from "@/data/types";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtCurrency, fmtCurrencyShort, fmtDate, fmtPct, plural } from "@/lib/format";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";
import { StoreBudgetCard } from "@/components/finance/StoreBudgetCard";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { CMO_APPROVAL_THRESHOLD_USD, amountProblem } from "@/lib/approvalLimits";

/* ------------------------------------------------------------------ */
/* Formatting & chart styling — theme tokens only, no raw hex          */
/* ------------------------------------------------------------------ */

const compactCurrency = { format: (value: number): string => fmtMoneyIn(value, HELD_CURRENCY, { notation: "compact", maximumFractionDigits: 1 }) };

const PRIMARY = CHART_PRIMARY;
const MUTED = CHART_MUTED;

const CHART_TOOLTIP_STYLE = {
  backgroundColor: "hsl(var(--popover))",
  border: "1px solid hsl(var(--border))",
  borderRadius: "0.5rem",
  fontSize: "12px",
  color: "hsl(var(--popover-foreground))",
} as const;

const AXIS_TICK = { fill: MUTED, fontSize: 11 } as const;

/** The platform grid header: a light grey row in small grey text. */
const GRID_HEAD = "bg-muted/50 hover:bg-muted/50 [&>th]:h-9 [&>th]:text-xs";
/** A campaign name in a grid is a link in the app's link style. */
const RECORD_LINK =
  "rounded-sm text-sm font-medium text-info hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
/** A row's trailing "open the record" link. */
const ROW_OPEN =
  "inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/* ------------------------------------------------------------------ */
/* Pure derivations over the SeedDB (page-local, no literals)          */
/* ------------------------------------------------------------------ */

interface AllocationRow {
  campaign: Campaign;
  /** The campaign's finance line after applied moves, or null when it has none. */
  allocation: number | null;
  /** Purchase orders plus media bookings on the campaign's line. */
  committed: number;
  /** committed / allocation as a 0–1 fraction, or null without an allocation. */
  utilization: number | null;
}

interface BuRollup {
  bu: BusinessUnit;
  budget: Budget | null;
  /** The BU's finance lines in scope after moves, plus the CMO's reforecast (unitPlan). */
  planned: number;
  /** The BU's plan from the budget book: lines, reforecast and committed. */
  plan: UnitPlan;
  /** Sum of allocation amounts across the rows below. */
  allocated: number;
  /** Purchase orders plus media bookings on the BU's lines — the one committed number. */
  committed: number;
  /** committed / planned as a 0–1 fraction (0 when unplanned). */
  utilization: number;
  /** planned − committed; negative means over budget. */
  variance: number;
  /** Estimated ROI over the BU's measured campaigns — shared roiSummary selector. */
  roi: RoiSummary;
  rows: AllocationRow[];
}

/**
 * One reconciling rollup per BU: card, table rows, and totals share these sums, and
 * every money figure is the budget book's (BUDG-001).
 */
function buRollups(db: SeedDB, book: BudgetBook, scope: BookScope): BuRollup[] {
  const units = db.businessUnits.filter(
    (bu) => !scope.businessUnitId || bu.id === scope.businessUnitId,
  );
  return units
    .map((bu) => {
      const budget = db.budgets.find((b) => b.businessUnitId === bu.id) ?? null;
      const plan = unitPlan(book, bu.id, scope);
      const campaigns = applyScope(db.campaigns, { ...scope, businessUnitId: bu.id });
      const rows: AllocationRow[] = campaigns.map((campaign) => {
        const allocation = campaignAllocation(book, campaign.id);
        const committed = campaignCommitted(book, campaign.id);
        return {
          campaign,
          allocation,
          committed,
          utilization: allocation && allocation > 0 ? committed / allocation : null,
        };
      });
      const planned = plan.planned;
      const allocated = rows.reduce((sum, r) => sum + (r.allocation ?? 0), 0);
      const committed = plan.committed;
      return {
        bu,
        budget,
        planned,
        plan,
        allocated,
        committed,
        utilization: planned > 0 ? committed / planned : 0,
        variance: planned - committed,
        // Same selector as the Performance page, scoped to this BU, so the
        // two surfaces reconcile by construction.
        roi: roiSummary(db, { ...scope, businessUnitId: bu.id }),
        rows,
      };
    })
    .filter((r) => r.plan.lines.length > 0 || r.rows.length > 0);
}

/** "6 campaign lines €1.2M · 1 request line €74.7K · test reserve €67.2K" for a BU card. */
function linesText(lines: readonly BookLine[]): string {
  const parts: string[] = [];
  const of = (kind: BookLine["kind"]) => lines.filter((l) => l.kind === kind);
  const total = (rows: readonly BookLine[]) => rows.reduce((sum, l) => sum + l.current, 0);
  const campaignLines = of("Campaign");
  const requestLines = of("Request");
  const reserveLines = of("Reserve");
  if (campaignLines.length) parts.push(`${plural(campaignLines.length, "campaign line")} ${fmtCurrency(total(campaignLines))}`);
  if (requestLines.length) parts.push(`${plural(requestLines.length, "request line")} ${fmtCurrency(total(requestLines))}`);
  if (reserveLines.length) parts.push(`test reserve ${fmtCurrency(total(reserveLines))}`);
  return parts.join(" · ");
}

/** '+42%' / '-13%' from a fraction — ROI is always shown signed. */
function fmtSignedPct(fraction: number): string {
  const pct = Math.round(fraction * 100);
  return `${pct > 0 ? "+" : ""}${pct}%`;
}

/** Emerald for break-even or better, rose for value-destructive spend. */
function roiToneClass(roi: number): string {
  return roi >= 0
    ? "text-emerald-700 dark:text-emerald-400"
    : "text-rose-700 dark:text-rose-400";
}

/* ------------------------------------------------------------------ */
/* FR-PP-08 — scenario comparison (conservative / base / aggressive)   */
/* ------------------------------------------------------------------ */

/** Left-to-right column order; the base case sits in the middle as the plan of record. */
const SCENARIO_ORDER: readonly BudgetScenarioKind[] = [
  "conservative",
  "base",
  "aggressive",
] as const;

const SCENARIO_LABEL: Record<BudgetScenarioKind, string> = {
  conservative: "Conservative",
  base: "Base (plan of record)",
  aggressive: "Aggressive",
};

interface ScenarioColumn {
  scenario: BudgetScenario;
  isBase: boolean;
  /** Signed difference from the base case. */
  spendDelta: number;
  spendDeltaFraction: number;
  conversionsDelta: number;
  conversionsDeltaFraction: number;
  /** Expected-ROI difference from base, in multiples (e.g. −0.8x). */
  roiDelta: number;
  /**
   * Incremental spend per incremental conversion against base — the marginal
   * rate, not the average. Null when the two cases expect equal conversions.
   */
  marginalCostPerConversion: number | null;
}

interface ScenarioComparison {
  campaign: Campaign;
  base: BudgetScenario;
  /** Base-case spend per expected conversion — the yardstick for the margin. */
  baseCostPerConversion: number | null;
  columns: ScenarioColumn[];
  /** One sensitivity line per off-plan case, read against the base column. */
  sensitivity: string[];
}

/** '3.6x' — expected ROI is a multiple, unlike the signed realised ROI above. */
function fmtMultiple(value: number): string {
  return `${value.toFixed(1)}x`;
}

/** '+42%' / '−27%' from a fraction, using a true minus sign. */
function fmtDeltaPct(fraction: number): string {
  const pct = Math.round(fraction * 100);
  return pct >= 0 ? `+${pct}%` : `−${Math.abs(pct)}%`;
}

function fmtDeltaCurrency(value: number): string {
  return value >= 0 ? `+${fmtCurrency(value)}` : `−${fmtCurrency(-value)}`;
}

function fmtDeltaCount(value: number): string {
  const abs = Math.abs(value).toLocaleString("en-US");
  return value >= 0 ? `+${abs}` : `−${abs}`;
}

/** One sentence per off-plan case: what the money buys or releases at the margin. */
function sensitivityLine(column: ScenarioColumn, baseCostPerConversion: number | null): string {
  const { scenario, spendDelta, spendDeltaFraction, conversionsDelta } = column;
  const label = scenario.kind === "aggressive" ? "Aggressive" : "Conservative";
  const marginal = column.marginalCostPerConversion;
  const direction =
    spendDelta >= 0
      ? `adds ${fmtCurrency(spendDelta)} (${fmtDeltaPct(spendDeltaFraction)}) for ${fmtDeltaCount(conversionsDelta)} expected conversions`
      : `releases ${fmtCurrency(-spendDelta)} (${fmtDeltaPct(spendDeltaFraction)}) and gives up ${Math.abs(conversionsDelta).toLocaleString("en-US")} expected conversions`;
  const margin =
    marginal === null || baseCostPerConversion === null
      ? ""
      : ` — ${fmtCurrency(marginal)} per conversion at the margin against ${fmtCurrency(baseCostPerConversion)} on the base plan (${fmtDeltaPct(marginal / baseCostPerConversion - 1)})`;
  return `${label} ${direction}${margin}. Expected ROI ${fmtMultiple(scenario.expectedRoi)} (${column.roiDelta >= 0 ? "+" : "−"}${Math.abs(column.roiDelta).toFixed(1)}x vs base).`;
}

/**
 * One comparison per in-scope campaign that has been scenario-modelled. Every
 * off-plan figure is expressed against the campaign's own base case, so the
 * three columns are read as a spread rather than three unrelated plans.
 */
function scenarioComparisons(db: SeedDB, scope: Scope): ScenarioComparison[] {
  return campaignsInScope(db, scope)
    .map((campaign) => {
      const scenarios = db.budgetScenarios.filter((s) => s.campaignId === campaign.id);
      const base = scenarios.find((s) => s.kind === "base");
      if (!base) return null;

      const baseCostPerConversion =
        base.expectedConversions > 0 ? base.spend / base.expectedConversions : null;

      const columns: ScenarioColumn[] = SCENARIO_ORDER.flatMap((kind) => {
        const scenario = scenarios.find((s) => s.kind === kind);
        if (!scenario) return [];
        const spendDelta = scenario.spend - base.spend;
        const conversionsDelta = scenario.expectedConversions - base.expectedConversions;
        return [
          {
            scenario,
            isBase: kind === "base",
            spendDelta,
            spendDeltaFraction: base.spend > 0 ? spendDelta / base.spend : 0,
            conversionsDelta,
            conversionsDeltaFraction:
              base.expectedConversions > 0
                ? conversionsDelta / base.expectedConversions
                : 0,
            roiDelta: scenario.expectedRoi - base.expectedRoi,
            marginalCostPerConversion:
              conversionsDelta !== 0 ? spendDelta / conversionsDelta : null,
          },
        ];
      });

      return {
        campaign,
        base,
        baseCostPerConversion,
        columns,
        sensitivity: columns
          .filter((c) => !c.isBase)
          .map((c) => sensitivityLine(c, baseCostPerConversion)),
      };
    })
    .filter((c): c is ScenarioComparison => c !== null);
}

/* ------------------------------------------------------------------ */
/* FR-PP-12 — plan vs actual with material-variance flagging           */
/* ------------------------------------------------------------------ */

/**
 * Committed spend may deviate from the planned allocation by this fraction
 * before the row is called out. Beyond it, the variance is material and the
 * owner is expected to explain or reforecast rather than absorb it.
 */
const MATERIAL_VARIANCE_THRESHOLD = 0.15;

interface PlanVsActualRow {
  campaign: Campaign;
  /** The campaign's finance line after applied moves, or null when it has none. */
  planned: number | null;
  /** Purchase orders plus media bookings on the campaign's line. */
  committed: number;
  /** Σ business-tier attributed value (campaignRoi), or null when unmeasured. */
  attributedValue: number | null;
  /** committed − planned; negative means underspend against plan. */
  variance: number | null;
  /** variance / planned as a signed fraction. */
  varianceFraction: number | null;
  /** |varianceFraction| > MATERIAL_VARIANCE_THRESHOLD. */
  material: boolean;
}

/** Plan vs actual across the scope — one row per campaign carrying money. */
function planVsActualRows(db: SeedDB, book: BudgetBook, scope: Scope): PlanVsActualRow[] {
  return campaignsInScope(db, scope)
    .map((campaign) => {
      const planned = campaignAllocation(book, campaign.id);
      const committed = campaignCommitted(book, campaign.id);
      const roi = campaignRoi(db, campaign.id);
      const variance = planned !== null ? committed - planned : null;
      const varianceFraction =
        planned !== null && planned > 0 ? (committed - planned) / planned : null;
      return {
        campaign,
        planned,
        committed,
        attributedValue: roi.roi !== null ? roi.attributedValue : null,
        variance,
        varianceFraction,
        material:
          varianceFraction !== null &&
          Math.abs(varianceFraction) > MATERIAL_VARIANCE_THRESHOLD,
      };
    })
    .filter((row) => row.planned !== null || row.committed > 0);
}

/* ------------------------------------------------------------------ */
/* Budget approvals — open Approval rows against a Budget subject      */
/* ------------------------------------------------------------------ */

const OPEN_APPROVAL_STATUSES: ReadonlyArray<Approval["status"]> = [
  "Requested",
  "In Review",
  "Escalated",
];

/**
 * Configurable spend threshold (FR-PP-10). A campaign allocation at or below
 * this figure is signed off by the business-unit marketing lead; anything
 * above it routes to CMO approval. Held as a named constant and stated in the
 * approval copy, so the delegation rule is visible where the money is rather
 * than buried in an admin screen.
 */
/* Report R01/R02: one threshold, shared with planning and campaigns (src/lib/approvalLimits.ts). */

/** The open approval gating a budget (e.g. APR-015 on BUD-001), if any. */
function pendingBudgetApproval(
  approvals: Approval[],
  budgetId: string,
): Approval | undefined {
  return approvals.find(
    (a) =>
      a.subjectEntity === "Budget" &&
      a.subjectId === budgetId &&
      OPEN_APPROVAL_STATUSES.includes(a.status),
  );
}

/**
 * The route an open budget approval is on, from the workflow its stage belongs
 * to. The approval names one stage; the stages ordered before it are behind the
 * record and the ones after it are still to come.
 */
function approvalRoute(db: SeedDB, approval: Approval): WorkflowStep[] {
  const stage = db.workflowStages.find((s) => s.id === approval.workflowStageId);
  if (!stage) return [];
  const approver = db.stakeholders.find((s) => s.id === approval.approverStakeholderId)?.name;
  return db.workflowStages
    .filter((s) => s.workflowId === stage.workflowId)
    .sort((a, b) => a.order - b.order)
    .map((s) => ({
      id: s.id,
      label: s.name,
      state: s.order < stage.order ? "done" : s.id === stage.id ? "current" : "upcoming",
      owner: s.id === stage.id && approver ? `${approver}, ${s.assigneeRole}` : s.assigneeRole,
      meta:
        s.id === stage.id
          ? `${approval.status} · due ${fmtDate(approval.slaDueAt)}`
          : `SLA ${s.slaHours} h`,
    }));
}

function PendingApprovalChip({ approval }: { approval: Approval }) {
  return (
    <Link
      to="/approvals"
      title={`${approval.comment} — allocations above ${fmtCurrency(
        CMO_APPROVAL_THRESHOLD_USD,
      )} route to CMO approval.`}
      className="inline-flex items-center gap-1 rounded-full border border-warning/20 bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning transition-colors hover:border-warning/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Hourglass className="h-3 w-3" />
      Pending approval · {approval.id}
    </Link>
  );
}

/**
 * FR-PP-10 — the routing rule behind the chip, in words. Renders next to the
 * pending-approval chip (and on its own when nothing is pending) so the reader
 * always knows which allocations here need a CMO signature and why.
 */
function SpendThresholdNote({
  rows,
  approval,
}: {
  rows: AllocationRow[];
  approval?: Approval;
}) {
  const above = rows.filter(
    (row) => (row.allocation ?? 0) > CMO_APPROVAL_THRESHOLD_USD,
  );
  return (
    <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
      <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        Spend threshold — allocations above{" "}
        <span className="font-medium tabular-nums text-foreground">
          {fmtCurrency(CMO_APPROVAL_THRESHOLD_USD)}
        </span>{" "}
        route to CMO approval; at or below it the business unit's marketing lead signs
        off.{" "}
        {above.length === 0
          ? "No allocation in this business unit is above the threshold."
          : `${above.length} of ${rows.length} allocations here ${
              above.length === 1 ? "is" : "are"
            } above it: ${above.map((row) => row.campaign.name).join(", ")}.`}
        {approval
          ? ` ${approval.id} is the open decision on this budget — deciding it in the approvals inbox clears the chip.`
          : ""}
      </span>
    </p>
  );
}

/* ------------------------------------------------------------------ */
/* Reforecast dialog — CMO / Platform Admin update amountPlanned       */
/* ------------------------------------------------------------------ */

interface ReforecastTarget {
  budget: Budget;
  buName: string;
  /** The card's planned figure and the lines it stands on (unitPlan). */
  planned: number;
  linesTotal: number;
  /** Sum of the campaign allocations shown under the card. */
  allocated: number;
  /** Report R26. What is committed in the unit: a reforecast never goes below it. */
  committed: number;
  /** The brands whose campaigns run in the unit. */
  unitBrandIds: string[];
}

function ReforecastDialog({
  target,
  onOpenChange,
  onSave,
}: {
  /** The budget + BU being reforecast, with what its card reads now, or null when closed. */
  target: ReforecastTarget | null;
  onOpenChange: (open: boolean) => void;
  onSave: (target: ReforecastTarget, amountPlanned: number) => void;
}) {
  const [amount, setAmount] = useState("");

  // Reset the field each time the dialog opens on a (possibly different) budget.
  useEffect(() => {
    if (target) setAmount(String(Math.round(heldToShown(target.planned, HELD_CURRENCY))));
  }, [target]);

  const parsed = Number(amount);
  /* Report R26: the ceiling and the committed floor are checked here, before the confirm step,
     so the confirm never says a trillion "goes to the CFO". decideReforecast checks them again. */
  const bounds = Number.isFinite(parsed) && parsed > 0 && target
    ? amountProblem(Math.round(shownToHeld(parsed, HELD_CURRENCY)), { floor: target.committed, floorWhat: "already committed in this business unit" })
    : null;
  const valid = Number.isFinite(parsed) && parsed > 0 && bounds === null;
  const allocated = target?.allocated ?? 0;

  return (
    <Dialog open={target !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Reforecast {target?.buName}</DialogTitle>
          <DialogDescription>
            Updates {target?.budget.name} ({target?.budget.fiscalYear}) planned
            budget. Utilization, variance, and the KPI strip re-derive from the
            new figure immediately.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5 py-1">
          <Label htmlFor="reforecast-amount">
            New planned amount ({shownCurrency(HELD_CURRENCY)})
            <span className="text-destructive" aria-hidden="true"> *</span>
          </Label>
          <Input
            id="reforecast-amount"
            type="number"
            min={0}
            step={10000}
            required
            autoFocus
            aria-invalid={!valid}
            aria-describedby="reforecast-amount-help"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          {!valid && (
            <p className="text-xs text-destructive">{bounds ?? "Enter an amount above zero."}</p>
          )}
          <p id="reforecast-amount-help" className="text-xs text-muted-foreground">
            Current {target ? fmtCurrency(target.planned) : ""} ·{" "}
            {fmtCurrency(allocated)} already allocated to campaigns
          </p>
          {valid && parsed < allocated && (
            <p className="text-xs text-warning">
              Below current campaign allocations — the BU will show over-allocated.
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!valid}
            onClick={() => target && onSave(target, Math.round(shownToHeld(parsed, HELD_CURRENCY)))}
          >
            <RefreshCcw className="mr-1.5 h-4 w-4" />
            Save reforecast
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Variance chip — over budget = rose, under = emerald                 */
/* ------------------------------------------------------------------ */

function VarianceChip({ variance }: { variance: number }) {
  const over = variance < 0;
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums",
        over
          ? "border-rose-600/20 bg-rose-600/10 text-rose-700 dark:text-rose-400"
          : "border-emerald-600/20 bg-emerald-600/10 text-emerald-700 dark:text-emerald-400",
      )}
    >
      {over ? `Over by ${fmtCurrency(-variance)}` : `Under by ${fmtCurrency(variance)}`}
    </span>
  );
}

/**
 * FR-PP-12 — deviation of committed spend from the planned allocation. Beyond
 * MATERIAL_VARIANCE_THRESHOLD the row is called out as a material variance;
 * inside it the deviation is shown but read as normal in-flight movement.
 */
function PlanVarianceChip({ row }: { row: PlanVsActualRow }) {
  if (row.varianceFraction === null || row.variance === null) {
    return <span className="text-xs text-muted-foreground">Unallocated</span>;
  }
  const over = row.variance > 0;
  const label = `${over ? "Over" : "Under"} plan ${fmtDeltaPct(row.varianceFraction)}`;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums",
        !row.material
          ? "border-border bg-muted text-muted-foreground"
          : over
            ? "border-rose-600/20 bg-rose-600/10 text-rose-700 dark:text-rose-400"
            : "border-amber-600/20 bg-amber-600/10 text-amber-700 dark:text-amber-400",
      )}
      title={
        row.material
          ? `Deviation exceeds the ${fmtPct(MATERIAL_VARIANCE_THRESHOLD)} material-variance threshold.`
          : `Within the ${fmtPct(MATERIAL_VARIANCE_THRESHOLD)} tolerance.`
      }
    >
      {row.material && <TriangleAlert className="h-3 w-3" aria-hidden="true" />}
      {row.material ? `Material variance · ${label}` : label}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Scenario comparison card (FR-PP-08)                                 */
/* ------------------------------------------------------------------ */

function ScenarioComparisonCard({
  comparisons,
}: {
  comparisons: ScenarioComparison[];
}) {
  return (
    <Card>
      <CardHeading
        title="Scenario comparison"
        icon={<Scale />}
        description={
          <>
            Conservative, base and aggressive cases for every scenario-modelled campaign
            in scope. The base case is the plan of record; the other two are shown as
            deltas from it, with the marginal cost of the change called out underneath.
          </>
        }
        right={
          <CountChip className="shrink-0">
            {plural(comparisons.length, "campaign")} modelled
          </CountChip>
        }
        className="pb-2"
      />
      <CardContent className="space-y-5">
        {comparisons.map((comparison) => (
          <div key={comparison.campaign.id} className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Link to={`/campaigns/${comparison.campaign.id}`} className={RECORD_LINK}>
                {comparison.campaign.name}
              </Link>
              <StatusBadge status={comparison.campaign.status} />
              {comparison.baseCostPerConversion !== null && (
                <span className="text-xs text-muted-foreground tabular-nums">
                  base plan {fmtCurrency(comparison.baseCostPerConversion)} per expected
                  conversion
                </span>
              )}
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              {comparison.columns.map((column) => (
                <div
                  key={column.scenario.id}
                  className={cn(
                    "rounded-md border p-3",
                    column.isBase ? "border-primary/40 bg-muted/40" : "border-border",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium">
                      {SCENARIO_LABEL[column.scenario.kind]}
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {column.scenario.id}
                    </span>
                  </div>

                  <dl className="mt-2 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-xs text-muted-foreground">Spend</dt>
                      <dd className="text-sm font-medium tabular-nums">
                        {fmtCurrency(column.scenario.spend)}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-xs text-muted-foreground">
                        Expected conversions
                      </dt>
                      <dd className="text-sm font-medium tabular-nums">
                        {column.scenario.expectedConversions.toLocaleString("en-US")}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-xs text-muted-foreground">Expected ROI</dt>
                      <dd className="text-sm font-medium tabular-nums">
                        {fmtMultiple(column.scenario.expectedRoi)}
                      </dd>
                    </div>
                  </dl>

                  {/* Delta from base — the whole point of the three columns. */}
                  <div className="mt-2 border-t border-border pt-2">
                    {column.isBase ? (
                      <span className="text-[11px] text-muted-foreground">
                        Baseline — every delta on this row is measured against these
                        figures.
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        <DeltaChip
                          label="spend"
                          text={fmtDeltaCurrency(column.spendDelta)}
                          positive={column.spendDelta > 0}
                        />
                        <DeltaChip
                          label="conversions"
                          text={fmtDeltaCount(column.conversionsDelta)}
                          positive={column.conversionsDelta > 0}
                        />
                        <DeltaChip
                          label="ROI"
                          text={`${column.roiDelta >= 0 ? "+" : "−"}${Math.abs(
                            column.roiDelta,
                          ).toFixed(1)}x`}
                          positive={column.roiDelta > 0}
                        />
                      </div>
                    )}
                  </div>

                  <ul className="mt-2 space-y-1">
                    {column.scenario.assumptions.map((assumption) => (
                      <li
                        key={assumption}
                        className="text-[11px] leading-snug text-muted-foreground"
                      >
                        {assumption}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            {/* Sensitivity — returns are non-linear, so read at the margin. */}
            {comparison.sensitivity.length > 0 && (
              <div className="rounded-md border border-border bg-muted/40 p-3">
                <div className="mb-1 text-[11px] uppercase tracking-wider text-muted-foreground">
                  Sensitivity
                </div>
                <ul className="space-y-1">
                  {comparison.sensitivity.map((line) => (
                    <li key={line} className="text-xs leading-snug text-muted-foreground">
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/** Small signed chip used inside the scenario columns. */
function DeltaChip({
  label,
  text,
  positive,
}: {
  label: string;
  text: string;
  positive: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
        positive
          ? "border-emerald-600/20 bg-emerald-600/10 text-emerald-700 dark:text-emerald-400"
          : "border-border bg-muted text-muted-foreground",
      )}
    >
      {text}
      <span className="font-normal">{label}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Plan vs actual card (FR-PP-12)                                      */
/* ------------------------------------------------------------------ */

/** The flag a plan-vs-actual row carries, as PlanVarianceChip draws it. */
type PlanFlag = "over" | "under" | "within" | "unallocated";
type PlanFlagFilter = "all" | PlanFlag;

function planFlagOf(row: PlanVsActualRow): PlanFlag {
  if (row.varianceFraction === null || row.variance === null) return "unallocated";
  if (!row.material) return "within";
  return row.variance > 0 ? "over" : "under";
}

function PlanVsActualCard({ rows }: { rows: PlanVsActualRow[] }) {
  const [flagFilter, setFlagFilter] = useState<PlanFlagFilter>("all");
  const material = rows.filter((row) => row.material);
  const over = material.filter((row) => (row.variance ?? 0) > 0).length;
  const under = material.length - over;
  const countOf = (flag: PlanFlag): number => rows.filter((row) => planFlagOf(row) === flag).length;
  const unallocated = countOf("unallocated");
  /* Red and amber as the Flag column draws them. Unallocated is offered only
     when a campaign in scope carries spend without an allocation. */
  const flagOptions: StatusFilterOption<PlanFlagFilter>[] = [
    { value: "all", label: "All campaigns", count: rows.length },
    { value: "over", label: "Material, over plan", count: over, tone: "destructive" },
    { value: "under", label: "Material, under plan", count: under, tone: "warning" },
    { value: "within", label: "Within tolerance", count: countOf("within"), tone: "success" },
    ...(unallocated > 0
      ? [{ value: "unallocated" as const, label: "Unallocated", count: unallocated }]
      : []),
  ];
  const shown = flagFilter === "all" ? rows : rows.filter((row) => planFlagOf(row) === flagFilter);
  return (
    <Card>
      <CardHeading
        title="Plan vs actual"
        icon={<Target />}
        description={
          <>
            Planned allocation against committed spend and the business value attributed
            back to each campaign. A deviation of more than{" "}
            {fmtPct(MATERIAL_VARIANCE_THRESHOLD)} from plan is flagged as a material
            variance —{" "}
            {material.length === 0
              ? "none in this scope."
              : `${material.length} of ${rows.length} campaigns in this scope (${over} over plan, ${under} under).`}{" "}
            Underspend against a full-period allocation is normal while a campaign is
            still in flight, so it reads amber; over-commitment reads red and needs a
            reforecast.
          </>
        }
        right={<CountChip className="shrink-0">{plural(rows.length, "campaign")}</CountChip>}
        className="pb-2"
      />
      <CardContent className="space-y-3">
        <StatusFilterCards
          label="Filter campaigns by variance flag"
          options={flagOptions}
          value={flagFilter}
          onChange={(value) => setFlagFilter(value)}
        />
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow className={GRID_HEAD}>
                <TableHead>Campaign</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Planned allocation</TableHead>
                <TableHead className="text-right">Committed spend</TableHead>
                <TableHead className="text-right">Attributed value</TableHead>
                <TableHead className="text-right">Variance</TableHead>
                <TableHead>Flag</TableHead>
                <TableHead className="w-10">
                  <span className="sr-only">Open</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="py-8 text-center text-xs text-muted-foreground">
                    No campaign in this scope carries that flag.
                  </TableCell>
                </TableRow>
              )}
              {shown.map((row) => (
                <TableRow key={row.campaign.id}>
                  <TableCell>
                    <Link to={`/campaigns/${row.campaign.id}`} className={RECORD_LINK}>
                      {row.campaign.name}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={row.campaign.status} entity="Campaign" />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.planned !== null ? fmtCurrency(row.planned) : "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {fmtCurrency(row.committed)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.attributedValue !== null ? (
                      fmtCurrency(row.attributedValue)
                    ) : (
                      <span className="text-muted-foreground">not measured</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.variance !== null ? fmtDeltaCurrency(row.variance) : "—"}
                  </TableCell>
                  <TableCell>
                    <PlanVarianceChip row={row} />
                  </TableCell>
                  <TableCell className="w-10 pl-0 text-right">
                    <Link
                      to={`/campaigns/${row.campaign.id}`}
                      aria-label={`Open campaign ${row.campaign.name}`}
                      className={ROW_OPEN}
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <p className="text-xs text-muted-foreground tabular-nums">
          Showing {shown.length} of {rows.length}
        </p>
        <p className="text-[11px] text-muted-foreground">
          Planned is the campaign's finance line after applied moves and committed is its purchase orders plus media bookings; attributed value is the sum of
          business-tier metric results credited to the campaign, so unmeasured campaigns
          show no value rather than a zero.
        </p>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function BudgetPage() {
  return (
    <ErrorBoundary>
      <BudgetContent />
    </ErrorBoundary>
  );
}

function BudgetContent() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 300);
    return () => window.clearTimeout(timer);
  }, []);

  const { brandId, businessUnitId, regionId } = useScope();
  const { role, userId } = useRole();

  // XC-007 — the one budget book: finance lines after moves, with the CMO's
  // reforecasts held on the shared "budgets" collection.
  const { book, budgets, limits, heldRegionIds, fiscalYear } = useBudgetBook();
  const budgetOverride = useMemo(
    () => ({ budgets: budgets.records }),
    [budgets.records],
  );
  /* PLAN-008: a store role reads the budget of its store promotions only. */
  const { storeIds, storeNames } = useStoreScope();
  const storeDb = useStoreScopedDB(useLiveDBWith(budgetOverride));
  const db = useMemo(
    () => (storeIds ? { ...storeDb, campaigns: storeDb.campaigns.filter((c) => storeHeld(c, storeIds)) } : storeDb),
    [storeDb, storeIds],
  );
  const planLines = useHeldCollection<PlanLine>("planning.planLines", getPlanningSeed().planLines).records;
  const storeLine = useMemo(() => {
    if (!storeIds) return undefined;
    const campaignIds = new Set(db.campaigns.map((c) => c.id));
    const planLineIds = new Set(planLines.filter((l) => storeHeld(l, storeIds)).map((l) => l.id));
    return (line: { campaignId?: string; planLineId?: string }) =>
      (line.campaignId !== undefined && campaignIds.has(line.campaignId)) || (line.planLineId !== undefined && planLineIds.has(line.planLineId));
  }, [storeIds, db, planLines]);
  const scope = useMemo<Scope>(
    () => ({ brandId, businessUnitId, regionId }),
    [brandId, businessUnitId, regionId],
  );
  const bookScope = useMemo<BookScope>(() => ({ ...scope, ...limits, ...(storeLine ? { storeLine } : {}) }), [scope, limits, storeLine]);

  const rollups = useMemo(() => buRollups(db, book, bookScope), [db, book, bookScope]);
  // FR-PP-08 / FR-PP-12 — both read the same budget book as the rollups above,
  // so the three surfaces cannot disagree.
  const comparisons = useMemo(() => scenarioComparisons(db, scope), [db, scope]);
  const planRows = useMemo(() => planVsActualRows(db, book, scope), [db, book, scope]);
  const total = useMemo(
    () => scopeTotal(book, bookScope, rollups.map((r) => r.bu.id)),
    [book, bookScope, rollups],
  );
  /* The scope a tile names: the filters, or the regions a region-held person reads. */
  const scopeName = useMemo(() => {
    const filtered = scopeText(scope, db, storeNames);
    if (brandId || businessUnitId || regionId || !heldRegionIds) return filtered;
    return [...heldRegionIds.map((id) => db.regions.find((r) => r.id === id)?.name ?? id), ...storeNames].join(", ");
  }, [scope, db, brandId, businessUnitId, regionId, heldRegionIds, storeNames]);

  /* BUDG-002 — the rule is decideReforecast; the button only follows it. */
  const canReforecast = canReforecastRole(role);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const logAudit = useAuditLogger();
  const [reforecastTarget, setReforecastTarget] = useState<ReforecastTarget | null>(null);

  /* Report R26: the amount is chosen in the dialog, then confirmed with a reason. */
  const [confirming, setConfirming] = useState<{ target: ReforecastTarget; amount: number } | null>(null);
  const [decidingRequest, setDecidingRequest] = useState<{ budget: Budget; buName: string; decision: "Approved" | "Rejected" } | null>(null);
  const actorPerson = db.stakeholders.find((s) => s.id === userId) ?? db.stakeholders.find((s) => s.role === role);
  const unitBrandsOf = (businessUnitId: string): string[] =>
    [...new Set(db.campaigns.filter((c) => c.businessUnitId === businessUnitId).map((c) => c.brandId))];
  const holdsUnit = (businessUnitId: string): boolean =>
    canReforecastUnit(role, actorPerson?.brandIds ?? [], unitBrandsOf(businessUnitId));

  const saveReforecast = (target: ReforecastTarget, amountPlanned: number): void => {
    setReforecastTarget(null);
    setConfirming({ target, amount: amountPlanned });
  };

  const applyReforecast = (reason: string): void => {
    if (!confirming) return;
    const { target, amount: amountPlanned } = confirming;
    setConfirming(null);
    const actor = actorPerson;
    const actorId = actor?.id ?? userId;
    const decision = decideReforecast({
      role,
      plan: { planned: target.planned, linesTotal: target.linesTotal, committed: target.committed },
      amount: amountPlanned,
      actorId,
      at: DEMO_NOW_ISO,
      reason,
      holdsUnit: canReforecastUnit(role, actor?.brandIds ?? [], target.unitBrandIds),
      pending: target.budget.reforecastRequest,
    });
    if (decision.ok === false) {
      toast.error(decision.error);
      return;
    }
    if (decision.pending) {
      budgets.updateIn(target.budget.id, decision.patch);
      const cfo = routablePeople().find((p) => p.role === "Executive");
      const message = `${actor?.name ?? role} asks you to approve a reforecast of ${target.buName} from ${fmtCurrency(target.planned)} to ${fmtCurrency(amountPlanned)}, more than ${REFORECAST_LIMIT_PCT}% of its plan: ${reason}`;
      logAudit({ action: "budget.reforecast.requested", entityType: "Budget", entityId: target.budget.id, detail: message });
      if (cfo && cfo.id !== actorId) {
        notifications.createIn({
          id: `NTF-RFC-ASK-${target.budget.id}-${cfo.id}-${notifications.records.length}`,
          recipientStakeholderId: cfo.id, notifKind: "approval-due", subjectEntity: "Budget", subjectId: target.budget.id,
          message, read: false, at: DEMO_NOW_ISO, createdAt: DEMO_NOW_ISO, updatedAt: DEMO_NOW_ISO,
        });
      }
      toast.info(`Reforecast of ${target.buName} sent to the CFO`, {
        description: `More than ${REFORECAST_LIMIT_PCT}% of the plan, so it waits on a second approver. ${fmtCurrency(target.planned)} stands until then.`,
      });
      return;
    }
    const reforecast = decision.patch.reforecast!;
    const log = reforecastLog({
      reforecast,
      unitName: target.buName,
      byName: actor?.name ?? role,
      fmt: fmtCurrency,
      date: fmtDate,
    });
    budgets.updateIn(target.budget.id, decision.patch);
    logAudit({ action: "budget.reforecast", entityType: "Budget", entityId: target.budget.id, detail: `${log}: ${reason}` });
    for (const notice of reforecastNotices({
      budget: target.budget,
      unitBrandIds: [...new Set(db.campaigns.filter((c) => c.businessUnitId === target.budget.businessUnitId).map((c) => c.brandId))],
      message: `${log}: ${reason}`,
      people: routablePeople(),
      actorId,
      at: DEMO_NOW_ISO,
    })) {
      if (!notifications.records.some((n) => n.id === notice.id)) notifications.createIn(notice);
    }
    toast.success(`Reforecast saved — ${target.buName} planned at ${fmtCurrency(amountPlanned)}`, {
      description: "Utilization, variance, and KPI figures re-derived from the new plan. The finance analyst and the business unit's brand managers were notified.",
    });
  };

  /* Report R26: the CFO approves or rejects a reforecast beyond the limit. */
  const decideRequest = (note: string): void => {
    const asked = decidingRequest;
    setDecidingRequest(null);
    const request = asked?.budget.reforecastRequest;
    if (!asked || !request) return;
    const result = decideReforecastRequest({ role, request, decision: asked.decision, actorId: actorPerson?.id ?? userId, note, at: DEMO_NOW_ISO });
    if (result.ok === false) return void toast.error(result.error);
    budgets.updateIn(asked.budget.id, result.patch);
    const verb = asked.decision === "Approved" ? "approved" : "rejected";
    logAudit({ action: "budget.reforecast." + verb, entityType: "Budget", entityId: asked.budget.id, detail: `${asked.buName}: ${fmtCurrency(request.amount)}${note ? ": " + note : ""}` });
    /* Approved, the plan moved: finance and the unit's brand managers hear it, as on a reforecast within the limit. */
    if (asked.decision === "Approved" && result.patch.reforecast) {
      const log = reforecastLog({
        reforecast: result.patch.reforecast,
        unitName: asked.buName,
        byName: db.stakeholders.find((s) => s.id === request.byStakeholderId)?.name ?? "the CMO",
        fmt: fmtCurrency,
        date: fmtDate,
      });
      for (const notice of reforecastNotices({
        budget: asked.budget,
        unitBrandIds: unitBrandsOf(asked.budget.businessUnitId),
        message: `${log}: ${request.reason}`,
        people: routablePeople(),
        actorId: request.byStakeholderId,
        at: DEMO_NOW_ISO,
      })) {
        if (!notifications.records.some((n) => n.id === notice.id)) notifications.createIn(notice);
      }
    }
    toast.success(`Reforecast of ${asked.buName} ${verb}`);
  };

  /* KPI strip — the scope's total from the budget book: the /finance total for
     the whole company, the BU plans in scope otherwise. */
  const totalPlanned = total.planned;
  const totalCommitted = total.committed;
  const totalUtilization = total.utilization;
  const totalRemaining = totalPlanned - totalCommitted;
  const reforecastUnits = rollups.filter((r) => r.plan.adjustment !== 0).length;
  const totalSub = total.isCompanyTotal
    ? `Company total, as on Budget governance${
        reforecastUnits ? `, with ${plural(reforecastUnits, "reforecast")}` : ""
      } · ${fmtCurrencyShort(total.notInLines)} not yet in a budget line`
    : `${scopeName}: ${[
        total.summary.count.Campaign ? `${plural(total.summary.count.Campaign, "campaign line")} ${fmtCurrencyShort(total.summary.amount.Campaign)}` : "",
        total.summary.count.Request ? `${plural(total.summary.count.Request, "request line")} ${fmtCurrencyShort(total.summary.amount.Request)}` : "",
        total.summary.count.Reserve ? `test reserve ${fmtCurrencyShort(total.summary.amount.Reserve)}` : "",
      ].filter(Boolean).join(" + ")}`;
  /* The tiles take the page's own variance reading: any over-commitment is red,
     as on a business unit's variance chip; an underspend beyond the material
     threshold is amber, as in the plan vs actual table, because it is normal
     while campaigns are in flight but still worth a look. */
  const totalDeviation = totalPlanned > 0 ? (totalCommitted - totalPlanned) / totalPlanned : null;
  const totalTone: KpiTone =
    totalDeviation === null
      ? "neutral"
      : totalDeviation > 0
        ? "destructive"
        : totalDeviation < -MATERIAL_VARIANCE_THRESHOLD
          ? "warning"
          : "neutral";
  const totalReading =
    totalDeviation === null
      ? null
      : totalDeviation > 0
        ? `${fmtPct(totalDeviation)} over plan`
        : totalDeviation < 0
          ? `${fmtPct(-totalDeviation)} under plan`
          : "On plan";
  const fiscalYears = fiscalYear;
  const spendingCampaigns = rollups.reduce(
    (count, r) => count + r.rows.filter((row) => row.committed > 0).length,
    0,
  );
  const openApprovals = rollups.filter(
    (r) => r.budget && pendingBudgetApproval(db.approvals, r.budget.id),
  ).length;

  const chartData = useMemo(
    () =>
      rollups.map((r) => ({
        name: r.bu.name,
        planned: r.planned,
        committed: r.committed,
      })),
    [rollups],
  );

  if (!ready) return <PageSkeleton />;

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Budget"
        description={storeNames.length > 0 ? `Planned budgets vs committed campaign spend. Scope: ${scopeText(scope, db, storeNames)}` : "Planned budgets vs committed campaign spend across the current scope"}
      />

      {rollups.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="No budgets in scope"
          hint="Widen the brand, business unit, or region filters to see budget rollups."
        />
      ) : (
        <>
          {/* KPI strip */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {/* XC-007: the company figure carries /finance's label and exact amount, so the
                two pages read the same; a scoped figure is labelled as planned and names its scope. */}
            <KpiTile
              label={total.isCompanyTotal ? "Total budget" : "Total planned"}
              value={<span data-testid="budget-total">{fmtCurrency(totalPlanned)}</span>}
              icon={<Wallet />}
              count={fiscalYears || undefined}
              sub={totalSub}
            />
            <KpiTile
              label="Total committed"
              value={<ShortMoney value={totalCommitted} />}
              icon={<Receipt />}
              count={`${plural(spendingCampaigns, "campaign")} with spend`}
              sub="Purchase orders plus media bookings on the budget lines"
            />
            <KpiTile
              label="Utilization"
              value={fmtPct(totalUtilization)}
              tone={totalTone}
              alert={totalTone === "destructive"}
              icon={<Gauge />}
              delta={
                totalDeviation !== null && totalReading
                  ? {
                      delta: totalDeviation,
                      direction: totalDeviation > 0 ? "up" : "down",
                      label: totalReading,
                    }
                  : undefined
              }
              sub="Committed as a share of planned"
            />
            <KpiTile
              label="Remaining"
              value={<ShortMoney value={totalRemaining} />}
              tone={totalTone}
              alert={totalTone === "destructive"}
              icon={<PiggyBank />}
              sub={`Planned minus committed${totalReading ? ` · ${totalReading}` : ""}`}
            />
          </div>

          {/* WF-007: store promotion budgets and what their managers have cleared against them. */}
          <StoreBudgetCard />

          {/* Planned vs committed per BU */}
          <ChartCard
            title="Planned vs committed by business unit"
            basis={`Planned budget (finance lines after moves) against committed purchase orders and media bookings${
              fiscalYears ? `, ${fiscalYears}` : ""
            }, for the business units in scope. Hover a bar for the exact amount.`}
            action={
              <CountChip>
                {rollups.length} business {rollups.length === 1 ? "unit" : "units"}
              </CountChip>
            }
            legend={[
              { label: "Planned", colour: MUTED, value: compactCurrency.format(totalPlanned) },
              { label: "Committed", colour: PRIMARY, value: compactCurrency.format(totalCommitted) },
            ]}
          >
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                {/* barGap leaves each bar's amount clear of its neighbour's. */}
                <BarChart data={chartData} margin={{ left: 8, right: 16, top: 20 }} barGap={28}>
                  <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                  <XAxis
                    dataKey="name"
                    tick={AXIS_TICK}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v: number) => compactCurrency.format(v)}
                    tick={AXIS_TICK}
                    axisLine={false}
                    tickLine={false}
                    width={56}
                  />
                  <Tooltip
                    cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }}
                    contentStyle={CHART_TOOLTIP_STYLE}
                    formatter={(value: number, key: string) => [
                      fmtCurrency(value),
                      key === "planned" ? "Planned" : "Committed",
                    ]}
                  />
                  {/* Each bar carries its amount, so plan and spend read without hovering. */}
                  <Bar
                    isAnimationActive={false}
                    dataKey="planned"
                    fill={MUTED}
                    radius={[6, 6, 0, 0]}
                    barSize={24}
                  >
                    <LabelList dataKey="planned" position="top" formatter={(value: number) => compactCurrency.format(value)} {...BAR_LABEL} />
                  </Bar>
                  <Bar
                    isAnimationActive={false}
                    dataKey="committed"
                    fill={PRIMARY}
                    radius={[6, 6, 0, 0]}
                    barSize={24}
                  >
                    <LabelList dataKey="committed" position="top" formatter={(value: number) => compactCurrency.format(value)} {...BAR_LABEL} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>

          {/* Per-BU budget cards */}
          <SectionHeading
            icon={<Building2 />}
            title="Business units"
            tone={openApprovals > 0 ? "warning" : "neutral"}
            summary={[
              `${rollups.length} in scope`,
              `${rollups.filter((r) => r.variance < 0).length} over plan`,
              plural(openApprovals, "open approval"),
            ].join(" · ")}
          />
          {rollups.map((rollup) => {
            const pending = rollup.budget
              ? pendingBudgetApproval(db.approvals, rollup.budget.id)
              : undefined;
            return (
            <Card key={rollup.bu.id}>
              <CardHeading
                title={<>{rollup.bu.name}</>}
                description={
                  <>
                    {rollup.budget
                    ? `${rollup.budget.name} · ${rollup.budget.fiscalYear}`
                    : "No budget defined"}
                    {rollup.plan.lines.length > 0 && (
                      <span className="block text-xs">Finance lines after moves: {linesText(rollup.plan.lines)}</span>
                    )}
                    {rollup.plan.reforecast && (
                      <span className="block text-xs" data-testid={`reforecast-log-${rollup.bu.id}`}>
                        {reforecastLog({
                          reforecast: rollup.plan.reforecast,
                          unitName: rollup.bu.name,
                          byName: db.stakeholders.find((s) => s.id === rollup.plan.reforecast?.byStakeholderId)?.name ?? "the CMO",
                          fmt: fmtCurrency,
                          date: fmtDate,
                        })}
                        {bookScope.brandId || bookScope.regionId || bookScope.limited
                          ? " (the whole business unit; this view shows its lines in scope)"
                          : ""}
                      </span>
                    )}
                  </>
                }
                right={
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      {pending && <PendingApprovalChip approval={pending} />}
                      <VarianceChip variance={rollup.variance} />
                      {canReforecast && rollup.budget && holdsUnit(rollup.bu.id) && !rollup.budget.reforecastRequest && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            /* A reforecast is of the whole unit, whatever filter is on screen. */
                            const whole = unitPlan(book, rollup.bu.id, {});
                            setReforecastTarget({
                              budget: rollup.budget!,
                              buName: rollup.bu.name,
                              planned: whole.planned,
                              linesTotal: whole.linesTotal,
                              allocated: whole.lines
                                .filter((l) => l.kind === "Campaign")
                                .reduce((sum, l) => sum + l.current, 0),
                              committed: whole.committed,
                              unitBrandIds: unitBrandsOf(rollup.bu.id),
                            });
                          }}
                        >
                          <RefreshCcw className="mr-1.5 h-3.5 w-3.5" />
                          Reforecast
                        </Button>
                      )}
                    </div>
                  </>
                }
                className="pb-2"
              />
              <CardContent className="space-y-3">
                {/* Report R26: a reforecast beyond the limit waits on the CFO; the plan stands meanwhile. */}
                {rollup.budget?.reforecastRequest && (
                  <div role="status" data-testid={`reforecast-pending-${rollup.bu.id}`} className="flex flex-wrap items-center gap-2 rounded-md border border-warning/30 bg-warning/10 p-2 text-xs">
                    <span className="min-w-0 flex-1">
                      {`Reforecast to ${fmtCurrency(rollup.budget.reforecastRequest.amount)} asked by ${db.stakeholders.find((s) => s.id === rollup.budget?.reforecastRequest?.byStakeholderId)?.name ?? "the CMO"}: ${rollup.budget.reforecastRequest.reason} It is more than ${REFORECAST_LIMIT_PCT}% of the plan, so it waits on the CFO.`}
                    </span>
                    {role === "Executive" && actorPerson?.id !== rollup.budget.reforecastRequest.byStakeholderId && (
                      <>
                        <Button size="sm" variant="outline" className="h-7" onClick={() => setDecidingRequest({ budget: rollup.budget!, buName: rollup.bu.name, decision: "Approved" })}>Approve reforecast</Button>
                        <Button size="sm" variant="ghost" className="h-7" onClick={() => setDecidingRequest({ budget: rollup.budget!, buName: rollup.bu.name, decision: "Rejected" })}>Reject reforecast</Button>
                      </>
                    )}
                  </div>
                )}
                {/* FR-PP-10 — the delegation rule behind the approval chip. */}
                <SpendThresholdNote rows={rollup.rows} approval={pending} />

                {pending && approvalRoute(db, pending).length > 0 && (
                  <div className="rounded-md border border-border bg-muted/30 p-3">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium">
                        Approval route · <span className="font-mono">{pending.id}</span>
                      </span>
                      <StatusBadge status={pending.status} />
                    </div>
                    <WorkflowPreview
                      label={`Approval route for ${rollup.budget?.name ?? rollup.bu.name}`}
                      steps={approvalRoute(db, pending)}
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
                  <div>
                    <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                      Planned
                    </span>
                    <div className="text-xl font-normal tabular-nums" data-testid={`planned-${rollup.bu.id}`}>
                      {fmtCurrency(rollup.planned)}
                    </div>
                  </div>
                  <div>
                    <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                      Committed
                    </span>
                    <div className="text-xl font-normal tabular-nums" data-testid={`committed-${rollup.bu.id}`}>
                      {fmtCurrency(rollup.committed)}
                    </div>
                  </div>
                  <div>
                    <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                      Utilization
                    </span>
                    <div className="text-xl font-normal tabular-nums">
                      {fmtPct(rollup.utilization)}
                    </div>
                  </div>
                  <div>
                    <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                      Estimated ROI
                    </span>
                    <div
                      className={cn(
                        "text-xl font-normal tabular-nums",
                        rollup.roi.roi !== null && roiToneClass(rollup.roi.roi),
                      )}
                    >
                      {rollup.roi.roi !== null ? fmtSignedPct(rollup.roi.roi) : "—"}
                    </div>
                    {rollup.roi.roi !== null && (
                      <p className="text-[11px] text-muted-foreground">
                        {rollup.roi.measuredCampaignCount} campaign
                        {rollup.roi.measuredCampaignCount === 1 ? "" : "s"} measured
                      </p>
                    )}
                  </div>
                </div>

                <Progress value={Math.min(100, rollup.utilization * 100)} className="h-2" />

                {rollup.rows.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No campaigns in scope for this business unit.
                  </p>
                ) : (
                  <Collapsible>
                    <CollapsibleTrigger className="group flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <ChevronDown className="h-4 w-4 transition-transform group-data-[state=open]:rotate-180" />
                      {rollup.rows.length} campaign{" "}
                      {rollup.rows.length === 1 ? "allocation" : "allocations"}
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="mt-2 overflow-x-auto rounded-md border">
                        <Table>
                          <TableHeader>
                            <TableRow className={GRID_HEAD}>
                              <TableHead>Campaign</TableHead>
                              <TableHead>Status</TableHead>
                              <TableHead className="text-right">Allocation</TableHead>
                              <TableHead className="text-right">Committed</TableHead>
                              <TableHead className="text-right">Utilization</TableHead>
                              <TableHead className="w-10">
                                <span className="sr-only">Open</span>
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {rollup.rows.map((row) => (
                              <TableRow key={row.campaign.id}>
                                <TableCell>
                                  <Link to={`/campaigns/${row.campaign.id}`} className={RECORD_LINK}>
                                    {row.campaign.name}
                                  </Link>
                                </TableCell>
                                <TableCell>
                                  <StatusBadge status={row.campaign.status} entity="Campaign" />
                                </TableCell>
                                <TableCell className="text-right tabular-nums">
                                  {row.allocation !== null
                                    ? fmtCurrency(row.allocation)
                                    : "—"}
                                </TableCell>
                                <TableCell className="text-right tabular-nums">
                                  {fmtCurrency(row.committed)}
                                </TableCell>
                                <TableCell className="text-right tabular-nums">
                                  {row.utilization !== null ? fmtPct(row.utilization) : "—"}
                                </TableCell>
                                <TableCell className="w-10 pl-0 text-right">
                                  <Link
                                    to={`/campaigns/${row.campaign.id}`}
                                    aria-label={`Open campaign ${row.campaign.name}`}
                                    className={ROW_OPEN}
                                  >
                                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                                  </Link>
                                </TableCell>
                              </TableRow>
                            ))}
                            {/* Totals row — matches the card's committed and utilization. */}
                            <TableRow className="font-medium">
                              <TableCell className="text-sm">Total</TableCell>
                              <TableCell />
                              <TableCell className="text-right tabular-nums">
                                {fmtCurrency(rollup.allocated)}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {fmtCurrency(rollup.committed)}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {fmtPct(rollup.utilization)}
                                <span className="ml-1 font-normal text-muted-foreground">
                                  of planned
                                </span>
                              </TableCell>
                              <TableCell />
                            </TableRow>
                          </TableBody>
                        </Table>
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                )}
              </CardContent>
            </Card>
            );
          })}

          {/* FR-PP-12 — plan vs actual with material-variance flagging */}
          {planRows.length > 0 && <PlanVsActualCard rows={planRows} />}

          {/* FR-PP-08 — conservative / base / aggressive with sensitivity */}
          {comparisons.length > 0 && (
            <ScenarioComparisonCard comparisons={comparisons} />
          )}
        </>
      )}

      <ReforecastDialog
        target={reforecastTarget}
        onOpenChange={(open) => {
          if (!open) setReforecastTarget(null);
        }}
        onSave={saveReforecast}
      />
      <DecisionConfirm
        open={confirming !== null}
        verb="Reforecast"
        object={confirming?.target.buName ?? "the business unit"}
        consequence={
          confirming
            ? reforecastNeedsSecond({ planned: confirming.target.planned }, confirming.amount)
              ? `${fmtCurrency(confirming.target.planned)} to ${fmtCurrency(confirming.amount)} is more than ${REFORECAST_LIMIT_PCT}% of the plan, so it goes to the CFO, and the plan stands until it is approved.`
              : `The plan moves from ${fmtCurrency(confirming.target.planned)} to ${fmtCurrency(confirming.amount)}. The finance analysts and the unit's brand managers are told, with your reason.`
            : ""
        }
        reasonRequired
        onConfirm={applyReforecast}
        onCancel={() => setConfirming(null)}
      />
      <DecisionConfirm
        open={decidingRequest !== null}
        verb={decidingRequest?.decision === "Rejected" ? "Reject" : "Approve"}
        object={`the reforecast of ${decidingRequest?.buName ?? "the business unit"}`}
        consequence={decidingRequest?.decision === "Rejected" ? "The plan stands, and the CMO reads your reason." : "The business unit's plan moves to the reforecast amount."}
        reasonRequired={decidingRequest?.decision === "Rejected"}
        destructive={decidingRequest?.decision === "Rejected"}
        onConfirm={decideRequest}
        onCancel={() => setDecidingRequest(null)}
      />
    </div>
  );
}
