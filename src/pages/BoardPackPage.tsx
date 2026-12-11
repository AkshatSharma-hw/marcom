/**
 * Board pack — print-optimized leadership report.
 *
 * Every figure derives from selectors over the frozen SeedDB (no literals);
 * the narrative opener comes from aiService.summarize. The page respects the
 * topbar scope and is restricted to leadership roles. `window.print()` plus
 * the inline @media print styles produce a clean PDF: chrome (sidebar,
 * topbar, help rail) is hidden, background goes white, and sections avoid
 * page breaks.
 *
 * ABAC (blueprint rule, mirrors CommunicationsPage): 'Restricted' crisis
 * incidents render masked unless the signed-in role may read restricted rows.
 */

import { useMemo } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckSquare,
  FileText,
  Layers,
  Lock,
  Printer,
  ShieldAlert,
  Wallet,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AttainmentChart, BudgetChart } from "@/components/boardpack/PackCharts";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { CardHeading } from "@/components/platform/CardHeading";
import { CountChip } from "@/components/platform/CountChip";
import type { SectionTone } from "@/components/platform/SectionHeading";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";

import { useHeldCollection, useLiveDB } from "@/data/useLiveDB";
import { EXECUTION_COLLECTIONS, getExecutionSeed, type ExecutionRecord } from "@/data/enterprise/execution";
import { campaignsAtRiskWatch } from "@/data/selectors/atRiskWatch";
import { useOpenApprovals } from "@/components/approvals/useOpenApprovals";
import { kpiResults, kpiStatusCounts, kpiStatusRows } from "@/data/selectors/kpiStatus";
import {
  applyScope,
  campaignKpiIds,
  campaignsInScope,
  kpiAttainment,
  kpiSummary,
  totalReachText,
  pipelineByStatus,
  TODAY,
  type Rag,
  type Scope,
} from "@/data/selectors";
import type {
  Approval,
  ApprovalStatus,
  CrisisIncident,
  EntityName,
  SeedDB,
} from "@/data/types";
import { aiService } from "@/services/ai";
import { fmtCompact, fmtCurrency, fmtDate, fmtUnitMoney, plural } from "@/lib/format";
import { isMoneyUnit } from "@/lib/money";
import { Masked } from "@/components/marcomm/Masked";
import { useRole, type AppRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { useBudgetBook } from "@/components/finance/useBudgetBook";
import {
  campaignAllocation, campaignBurn, reasonsWithBookBurn, scopeTotal, unitPlan, type BookScope,
} from "@/data/enterprise/budgetBook";
import { scopeLabelOf } from "@/data/enterprise/scopeLabel";
import { canSeeBudgetLine } from "@/lib/budgetAccess";

/* ------------------------------------------------------------------ */
/* Access control                                                      */
/* ------------------------------------------------------------------ */

/** Roles who may open the board pack — leadership only. */
const BOARD_PACK_ROLES: readonly AppRole[] = [
  "CMO",
  "Executive",
  "Corporate Comms Manager",
  "Platform Admin",
];

/** Roles who may read 'Restricted' rows unmasked (mirrors CommunicationsPage). */
const RESTRICTED_READ_ROLES: readonly AppRole[] = [
  "Corporate Comms Manager",
  "CMO",
  "Executive",
  "Platform Admin",
];

const MASKED_INCIDENT_TITLE = "Restricted incident";
const MASKED_INCIDENT_SUMMARY = "Details restricted to authorized roles.";

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

function formatPct(value: number, digits = 0): string {
  return `${value.toFixed(digits)}%`;
}

/** Actual/target rendered in the KPI's own unit. */
function formatKpiValue(value: number, unit: string): string {
  if (unit === "%") return formatPct(value, 1);
  if (isMoneyUnit(unit)) return fmtUnitMoney(value, unit);
  return fmtCompact(value);
}

/* ------------------------------------------------------------------ */
/* RAG chip (print-safe borders + text, no reliance on bg printing)    */
/* ------------------------------------------------------------------ */

const RAG_STYLES: Record<Rag, string> = {
  green: "border-emerald-600/30 bg-emerald-600/10 text-emerald-700 dark:text-emerald-400",
  amber: "border-amber-600/30 bg-amber-600/10 text-amber-700 dark:text-amber-400",
  red: "border-rose-600/30 bg-rose-600/10 text-rose-700 dark:text-rose-400",
};

const RAG_LABELS: Record<Rag, string> = {
  green: "On track",
  amber: "At risk",
  red: "Off track",
};

function RagChip({ rag }: { rag: Rag }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium",
        RAG_STYLES[rag],
      )}
    >
      {RAG_LABELS[rag]}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Shared bits                                                         */
/* ------------------------------------------------------------------ */

/** Severity sort for crisis incidents — most severe first. */
const SEVERITY_ORDER: Record<CrisisIncident["severity"], number> = {
  Critical: 0,
  High: 1,
  Medium: 2,
  Low: 3,
};

/** Readable title for an approval's subject row, by entity kind. */
function approvalSubjectTitle(db: SeedDB, entity: EntityName, id: string): string {
  switch (entity) {
    case "Campaign":
      return db.campaigns.find((r) => r.id === id)?.name ?? id;
    case "CampaignActivity":
      return db.campaignActivities.find((r) => r.id === id)?.name ?? id;
    case "Brief":
      return db.briefs.find((r) => r.id === id)?.title ?? id;
    case "Content":
      return db.contents.find((r) => r.id === id)?.title ?? id;
    case "ContentVersion": {
      const version = db.contentVersions.find((r) => r.id === id);
      const head = version
        ? db.contents.find((c) => c.id === version.contentId)
        : undefined;
      return head ? `${head.title} ${version?.versionNumber ?? ""}`.trim() : id;
    }
    case "Communication":
      return db.communications.find((r) => r.id === id)?.subject ?? id;
    case "Asset":
      return db.assets.find((r) => r.id === id)?.filename ?? id;
    case "CrisisIncident":
      return db.crisisIncidents.find((r) => r.id === id)?.title ?? id;
    default:
      return id;
  }
}

function SectionCard({
  number,
  title,
  icon,
  summary,
  tone,
  children,
}: {
  number: number;
  title: string;
  icon: React.ReactNode;
  /** The section's own total, so it can be read without the tables under it. */
  summary: React.ReactNode;
  tone?: SectionTone;
  children: React.ReactNode;
}) {
  return (
    <section className="board-pack-section">
      <Card>
        <CardHeading
          title={
            <>
              <span className="mr-2 text-muted-foreground tabular-nums">{number}.</span>
              {title}
            </>
          }
          icon={icon}
          tone={tone}
          right={<span className="text-xs text-muted-foreground tabular-nums">{summary}</span>}
          className="pb-2"
        />
        <CardContent>{children}</CardContent>
      </Card>
    </section>
  );
}

/** A table's own heading inside a section: its name, and how many rows it holds. */
function TableHeading({ icon, title, count }: { icon?: React.ReactNode; title: string; count?: string }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-3">
      <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
        {icon}
        {title}
      </div>
      {count && <CountChip>{count}</CountChip>}
    </div>
  );
}

/** Inline print stylesheet — hides app chrome and keeps sections whole. */
const PRINT_STYLES = `
@media print {
  /* Hide app chrome: sidebar, topbar, help rail and any panels after main. */
  aside, header, main ~ * { display: none !important; }
  /* Unlock the app shell's fixed-height scroll container for pagination. */
  .h-screen { height: auto !important; }
  .overflow-hidden, .overflow-y-auto { overflow: visible !important; height: auto !important; }
  /* White page, dark ink. */
  html, body { background: white !important; }
  #board-pack { background: white !important; color: rgb(17 17 17) !important; }
  #board-pack .text-muted-foreground { color: rgb(85 85 85) !important; }
  #board-pack .bg-card, #board-pack .bg-background { background: white !important; }
  /* Keep each report section on one page where possible. */
  #board-pack section { break-inside: avoid; page-break-inside: avoid; }
  #board-pack tr { break-inside: avoid; page-break-inside: avoid; }
  /* Controls that make no sense on paper. */
  .board-pack-no-print { display: none !important; }
}
`;

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function BoardPackPage() {
  return (
    <ErrorBoundary>
      <BoardPackContent />
    </ErrorBoundary>
  );
}

function BoardPackContent() {
  const { role } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();

  const db = useLiveDB();

  const scope = useMemo<Scope>(
    () => ({ brandId, businessUnitId, regionId }),
    [brandId, businessUnitId, regionId],
  );

  const allowed = BOARD_PACK_ROLES.includes(role);
  const canReadRestricted = RESTRICTED_READ_ROLES.includes(role);

  /* ---- Derived figures (all selector-driven) ---- */

  const scopedCampaigns = useMemo(() => campaignsInScope(db, scope), [db, scope]);

  /* XC-007: budget figures read the one budget book (the finance lines after applied
     moves, committed = purchase orders + media bookings), for the same scope the Command
     center and /budget read, so the three agree. */
  const budgetBookEnv = useBudgetBook();
  const bookScope = useMemo<BookScope>(() => ({ ...scope, ...budgetBookEnv.limits }), [scope, budgetBookEnv.limits]);
  const scopedUnits = useMemo(
    () => db.businessUnits.filter((bu) => !scope.businessUnitId || bu.id === scope.businessUnitId),
    [db.businessUnits, scope.businessUnitId],
  );
  const bookTotal = useMemo(
    () => scopeTotal(budgetBookEnv.book, bookScope, scopedUnits.map((bu) => bu.id)),
    [budgetBookEnv.book, bookScope, scopedUnits],
  );
  const summary = useMemo(
    () => ({ ...kpiSummary(db, scope), budgetUtilizationPct: bookTotal.utilization * 100 }),
    [db, scope, bookTotal],
  );
  const reach = useMemo(() => totalReachText(summary), [summary]);
  const pipeline = useMemo(() => pipelineByStatus(db, scope), [db, scope]);
  const pipelineRows = useMemo(
    () => (Object.entries(pipeline) as [string, number][]).filter(([, n]) => n > 0),
    [pipeline],
  );
  const pipelineTotal = useMemo(
    () => pipelineRows.reduce((sum, [, n]) => sum + n, 0),
    [pipelineRows],
  );

  /* The rating is the health rule's; its budget-burn reason quotes the book (XC-007),
     as the campaign page and the Command center at-risk card do. */
  const showBudgetMoney = canSeeBudgetLine(role);
  /* DASH-002: the Command center's at-risk list, late campaigns included, so the risk watch
     counts what the dashboard card counts (src/data/selectors/atRiskWatch.ts). */
  const executionRecords = useHeldCollection<ExecutionRecord>(EXECUTION_COLLECTIONS.records, getExecutionSeed().records);
  const atRisk = useMemo(
    () =>
      campaignsAtRiskWatch(db, scope, executionRecords.records, TODAY).map(({ campaign, health, late }) => ({
        campaign,
        health: {
          ...health,
          reasons: [
            ...late,
            ...reasonsWithBookBurn(
              health.reasons,
              campaignBurn(budgetBookEnv.book, campaign.id),
              health.scheduleProgress,
              showBudgetMoney ? fmtCurrency : null,
            ),
          ],
        },
      })),
    [db, scope, executionRecords.records, budgetBookEnv.book, showBudgetMoney],
  );
  const ragByCampaignId = useMemo(
    () => new Map(atRisk.map(({ campaign, health }) => [campaign.id, health.rag])),
    [atRisk],
  );

  /** Campaign portfolio grouped by brand (brand order = seed order). */
  const portfolioRows = useMemo(
    () =>
      db.brands
        .map((brand) => ({
          brand,
          campaigns: scopedCampaigns
            .filter((c) => c.brandId === brand.id)
            .slice()
            .sort((a, b) => a.name.localeCompare(b.name, DEFAULT_LOCALE)),
        }))
        .filter((group) => group.campaigns.length > 0),
    [db, scopedCampaigns],
  );

  /* XC-007, BOARD-001: every KPI in scope, read by the same selector Performance uses, so
     "KPI attainment" here and "KPIs on track" there count the same KPIs. §3 lists those
     with a result; the mean is taken across them. */
  const kpiStatus = useMemo(() => kpiStatusRows(db, scopedCampaigns), [db, scopedCampaigns]);
  const kpiOnTrack = useMemo(() => kpiStatusCounts(kpiStatus)["On track"], [kpiStatus]);
  const kpiRows = useMemo(
    () =>
      kpiResults(kpiStatus)
        .rows.map(({ kpi, attainment }) => ({
          kpi,
          result: attainment,
          campaign: scopedCampaigns.find((c) => c.id === kpi.attachedTo?.campaignId) ?? null,
        }))
        .sort(
          (a, b) =>
            (a.campaign?.name ?? "").localeCompare(b.campaign?.name ?? "", DEFAULT_LOCALE) ||
            a.kpi.name.localeCompare(b.kpi.name, DEFAULT_LOCALE),
        ),
    [kpiStatus, scopedCampaigns],
  );

  const attainmentMeanPct = useMemo(() => {
    const mean = kpiResults(kpiStatus).mean;
    return mean === null ? null : mean * 100;
  }, [kpiStatus]);

  /** Per-BU planned vs committed from the budget book, as /budget reads them. */
  const buRows = useMemo(
    () =>
      scopedUnits
        .map((bu) => {
          const plan = unitPlan(budgetBookEnv.book, bu.id, bookScope);
          const allocated = applyScope(db.campaigns, { ...scope, businessUnitId: bu.id }).reduce(
            (sum, c) => sum + (campaignAllocation(budgetBookEnv.book, c.id) ?? 0),
            0,
          );
          return {
            bu,
            utilization: {
              amountPlanned: plan.planned,
              allocated,
              committed: plan.committed,
              utilizationPct: plan.planned > 0 ? (plan.committed / plan.planned) * 100 : 0,
            },
          };
        })
        .filter(({ utilization }) => utilization.amountPlanned > 0 || utilization.committed > 0),
    [scopedUnits, budgetBookEnv.book, bookScope, db.campaigns, scope],
  );
  /* The Total row is the scope's total, the figure §1 and the Command center show. For the
     whole company that is the /finance total, part of which is in no budget line yet. */
  const buTotals = useMemo(
    () => ({
      amountPlanned: bookTotal.planned,
      allocated: buRows.reduce((sum, { utilization }) => sum + utilization.allocated, 0),
      committed: bookTotal.committed,
    }),
    [bookTotal, buRows],
  );
  const notInUnitLines = Math.max(
    0,
    bookTotal.planned - buRows.reduce((sum, { utilization }) => sum + utilization.amountPlanned, 0),
  );
  const buUtilizationPct = bookTotal.utilization * 100;

  /** Active crisis incidents, most severe first, ABAC-masked as needed. */
  const activeCrises = useMemo(
    () =>
      db.crisisIncidents
        .filter((c) => c.status === "Active")
        .slice()
        .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]),
    [db],
  );

  /* XC-007: open approvals past SLA, counted by the one rule Governance and the Command
     center use (pending, due before the end of the demo's today, both approval stores). */
  const overdueApprovals = useOpenApprovals(undefined).counts.pastSla;

  const liveCampaignCount = useMemo(
    () => scopedCampaigns.filter((c) => c.status === "Live").length,
    [scopedCampaigns],
  );

  /** Deterministic narrative — opener from aiService.summarize, then derived clauses. */
  const narrative = useMemo(() => {
    const opener = aiService.summarize(
      "Campaign",
      scopedCampaigns as unknown as Record<string, unknown>[],
    );
    const attainmentClause =
      attainmentMeanPct !== null
        ? `mean KPI attainment stands at ${formatPct(attainmentMeanPct)}`
        : "KPI attainment is not yet reported";
    const performance = `${liveCampaignCount} campaign${liveCampaignCount === 1 ? " is" : "s are"} live, ${attainmentClause}, and budget utilization is at ${formatPct(summary.budgetUtilizationPct)} of plan.`;
    const delivered = reach.phrase
      ? `The portfolio delivered ${reach.phrase}.`
      : "No impressions are recorded in your scope.";
    const reachClause = `${delivered} Conversions reported to date: ${fmtCompact(summary.conversions)}.`;
    const risk = `Risk watch: ${atRisk.length} campaign${atRisk.length === 1 ? "" : "s"} at risk in scope; organization-wide, ${activeCrises.length} active crisis incident${activeCrises.length === 1 ? "" : "s"} and ${overdueApprovals.length} pending approval${overdueApprovals.length === 1 ? "" : "s"} past SLA.`;
    return `${opener} ${performance} ${reachClause} ${risk}`;
  }, [
    scopedCampaigns,
    attainmentMeanPct,
    liveCampaignCount,
    summary,
    reach,
    atRisk,
    activeCrises,
    overdueApprovals,
  ]);

  const stakeholderName = (id: string): string =>
    db.stakeholders.find((s) => s.id === id)?.name ?? id;

  const stageName = (id: string): string =>
    db.workflowStages.find((ws) => ws.id === id)?.name ?? id;

  const approvalIsMasked = (approval: Approval): boolean => {
    if (canReadRestricted) return false;
    if (approval.subjectEntity !== "CrisisIncident") return false;
    const incident = db.crisisIncidents.find((c) => c.id === approval.subjectId);
    return incident?.classification === "Restricted";
  };

  /* ---- Access gate ---- */

  if (!allowed) {
    return (
      <div className="p-6">
        <PageHeader
          title="Board pack"
          description={`Leadership report for ${db.org.name}`}
        />
        <div className="mt-4">
          <EmptyState
            icon={Lock}
            title="Available to leadership roles"
            hint="The board pack is limited to the CMO, Executives, the Corporate Comms Manager, and Platform Admins."
          />
        </div>
      </div>
    );
  }

  return (
    <div id="board-pack" className="space-y-4 p-6">
      <style>{PRINT_STYLES}</style>

      <PageHeader
        title="Board pack"
        description={`Leadership report for ${db.org.name} — as of ${fmtDate(TODAY)}`}
        actions={
          <Button
            className="board-pack-no-print"
            onClick={() => window.print()}
          >
            <Printer className="mr-2 h-4 w-4" aria-hidden="true" />
            Print or save as PDF
          </Button>
        }
      />

      {/* 1. Executive summary */}
      <SectionCard
        number={1}
        title="Executive summary"
        icon={<FileText />}
        summary={`${plural(scopedCampaigns.length, "campaign")} in scope · ${liveCampaignCount} live`}
      >
        <p className="text-sm leading-relaxed">{narrative}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <KpiTile
            className="shadow-none"
            label="Total reach"
            value={reach.value}
            sub={reach.sub}
          />
          <KpiTile
            className="shadow-none"
            label="Conversions"
            value={fmtCompact(summary.conversions)}
            sub="Reported against conversion KPIs, campaigns in scope, to date"
          />
          <KpiTile
            className="shadow-none"
            label="KPI attainment"
            value={attainmentMeanPct !== null ? formatPct(attainmentMeanPct) : "—"}
            sub={
              kpiRows.length > 0
                ? `${kpiOnTrack} of ${plural(kpiRows.length, "KPI")} on track · mean across the ${plural(kpiRows.length, "KPI")} with results in §3`
                : "No KPI results reported in scope yet"
            }
          />
          <KpiTile
            className="shadow-none"
            label="Budget utilization"
            value={formatPct(summary.budgetUtilizationPct)}
            sub={`${bookTotal.isCompanyTotal ? "Committed vs total budget" : "Committed vs planned"}, ${scopeLabelOf(scope, db)}`}
          />
        </div>
      </SectionCard>

      {/* 2. Portfolio */}
      <SectionCard
        number={2}
        title="Portfolio"
        icon={<Layers />}
        summary={`${plural(pipelineTotal, "campaign")} · ${plural(portfolioRows.length, "brand")} · ${plural(pipelineRows.length, "status", "statuses")}`}
      >
        {pipelineTotal === 0 ? (
          <EmptyState
            icon={FileText}
            title="No campaigns in scope"
            hint="Widen the brand, business unit, or region filters to include campaigns."
          />
        ) : (
          <div className="space-y-5">
            <div>
              <TableHeading title="Pipeline by status" count={plural(pipelineRows.length, "status", "statuses")} />
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Campaigns</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pipelineRows.map(([status, count]) => (
                    <TableRow key={status}>
                      <TableCell>{status}</TableCell>
                      <TableCell className="text-right tabular-nums">{count}</TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="font-medium">
                    <TableCell>Total</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {pipelineTotal}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>

            <div>
              <TableHeading title="Campaigns by brand" count={plural(pipelineTotal, "campaign")} />
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Brand</TableHead>
                    <TableHead>Campaign</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Window</TableHead>
                    <TableHead className="text-right">Budget</TableHead>
                    <TableHead>Health</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {portfolioRows.flatMap(({ brand, campaigns }) =>
                    campaigns.map((campaign, i) => (
                      <TableRow key={campaign.id}>
                        <TableCell className="text-muted-foreground">
                          {i === 0 ? brand.name : ""}
                        </TableCell>
                        <TableCell className="font-medium">{campaign.name}</TableCell>
                        <TableCell>
                          <StatusBadge status={campaign.status} />
                        </TableCell>
                        <TableCell className="tabular-nums text-muted-foreground">
                          {fmtDate(campaign.startDate)} – {fmtDate(campaign.endDate)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <Masked field="budget.line" value={fmtCurrency(campaign.budgetAllocation)} />
                        </TableCell>
                        <TableCell>
                          <RagChip rag={ragByCampaignId.get(campaign.id) ?? "green"} />
                        </TableCell>
                      </TableRow>
                    )),
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
      </SectionCard>

      {/* 3. Performance */}
      <SectionCard
        number={3}
        title="Performance"
        icon={<BarChart3 />}
        summary={
          attainmentMeanPct !== null
            ? `${kpiOnTrack} of ${plural(kpiRows.length, "KPI")} on track · mean attainment ${formatPct(attainmentMeanPct)} across ${plural(kpiRows.length, "KPI")} with results`
            : "No KPI results reported"
        }
      >
        {kpiRows.length === 0 ? (
          <EmptyState
            icon={CheckSquare}
            title="No KPI results in scope"
            hint="No metric results are reported yet for the KPIs in scope."
          />
        ) : (
          <div className="space-y-5">
          <AttainmentChart
            meanPct={attainmentMeanPct}
            rows={kpiRows.map(({ campaign, kpi, result }) => ({
              id: `${campaign?.id ?? "enterprise"}-${kpi.id}`,
              label: kpi.name,
              attainmentPct: result.attainment * 100,
            }))}
          />
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>KPI</TableHead>
                <TableHead>Campaign</TableHead>
                <TableHead className="text-right">Target</TableHead>
                <TableHead className="text-right">Actual</TableHead>
                <TableHead className="text-right">Attainment</TableHead>
                <TableHead className="text-right">Weeks reported</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {kpiRows.map(({ campaign, kpi, result }) => (
                <TableRow key={`${campaign?.id ?? "enterprise"}-${kpi.id}`}>
                  <TableCell className="font-medium">{kpi.name}</TableCell>
                  <TableCell className="text-muted-foreground">{campaign?.name ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatKpiValue(result.target, kpi.unit)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatKpiValue(result.actual, kpi.unit)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatPct(result.attainment * 100)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {result.weeksReported}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
        )}
      </SectionCard>

      {/* 4. Budget */}
      <SectionCard
        number={4}
        title="Budget"
        icon={<Wallet />}
        summary={`${formatPct(buUtilizationPct)} of plan committed · ${plural(buRows.length, "business unit")}`}
      >
        {buRows.length > 0 && (
          <div className="mb-5">
            <BudgetChart
              utilizationPct={buUtilizationPct}
              rows={buRows.map(({ bu, utilization }) => ({
                id: bu.id,
                name: bu.name,
                planned: utilization.amountPlanned,
                committed: utilization.committed,
              }))}
            />
          </div>
        )}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Business unit</TableHead>
              <TableHead className="text-right">Planned</TableHead>
              <TableHead className="text-right">Allocated</TableHead>
              <TableHead className="text-right">Committed</TableHead>
              <TableHead className="text-right">Utilization</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {buRows.map(({ bu, utilization }) => (
              <TableRow key={bu.id}>
                <TableCell className="font-medium">{bu.name}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {fmtCurrency(utilization.amountPlanned)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {fmtCurrency(utilization.allocated)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {fmtCurrency(utilization.committed)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatPct(utilization.utilizationPct)}
                </TableCell>
              </TableRow>
            ))}
            {notInUnitLines > 0 && (
              <TableRow>
                <TableCell className="text-muted-foreground">Not yet in a budget line</TableCell>
                <TableCell className="text-right tabular-nums">{fmtCurrency(notInUnitLines)}</TableCell>
                <TableCell className="text-right tabular-nums">—</TableCell>
                <TableCell className="text-right tabular-nums">—</TableCell>
                <TableCell className="text-right tabular-nums">—</TableCell>
              </TableRow>
            )}
            <TableRow className="font-medium">
              <TableCell>Total</TableCell>
              <TableCell className="text-right tabular-nums">
                {fmtCurrency(buTotals.amountPlanned)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {fmtCurrency(buTotals.allocated)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {fmtCurrency(buTotals.committed)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatPct(buUtilizationPct)}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
        <p className="mt-2 text-xs text-muted-foreground">
          From the budget book, as on Budget: finance lines after applied moves, in the report
          scope ({scopeLabelOf(scope, db)}). Committed is purchase orders plus media bookings;
          allocated is what the campaigns' lines stand at.
        </p>
      </SectionCard>

      {/* 5. Risk & governance */}
      <SectionCard
        number={5}
        title="Risk & governance"
        icon={<ShieldAlert />}
        tone={atRisk.length + activeCrises.length + overdueApprovals.length > 0 ? "warning" : "success"}
        summary={`${atRisk.length} at risk in scope · ${activeCrises.length} active ${activeCrises.length === 1 ? "incident" : "incidents"} and ${overdueApprovals.length} past SLA organization-wide`}
      >
        <div className="space-y-5">
          <div>
            <TableHeading
              icon={<AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
              title="At-risk campaigns"
              count={atRisk.length > 0 ? plural(atRisk.length, "campaign") : undefined}
            />
            {atRisk.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Every campaign in scope is green on budget burn, KPI attainment, and blocked activities.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Campaign</TableHead>
                    <TableHead>Health</TableHead>
                    <TableHead>Reasons</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {atRisk.map(({ campaign, health }) => (
                    <TableRow key={campaign.id}>
                      <TableCell className="font-medium">{campaign.name}</TableCell>
                      <TableCell>
                        <RagChip rag={health.rag} />
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {health.reasons.join(" · ")}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>

          <div>
            <TableHeading
              icon={<ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />}
              title="Active crisis incidents"
              count={activeCrises.length > 0 ? plural(activeCrises.length, "incident") : undefined}
            />
            {activeCrises.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No active crisis incidents.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Incident</TableHead>
                    <TableHead>Severity</TableHead>
                    <TableHead>Declared</TableHead>
                    <TableHead>Summary</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {activeCrises.map((incident) => {
                    const masked =
                      incident.classification === "Restricted" && !canReadRestricted;
                    return (
                      <TableRow key={incident.id}>
                        <TableCell className="font-medium">
                          {masked ? (
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              <Lock className="h-3 w-3" aria-hidden="true" />
                              {MASKED_INCIDENT_TITLE}
                            </span>
                          ) : (
                            incident.title
                          )}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={incident.severity} />
                        </TableCell>
                        <TableCell className="tabular-nums text-muted-foreground">
                          {fmtDate(incident.declaredAt)}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {masked ? MASKED_INCIDENT_SUMMARY : incident.summary}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </div>

          <div>
            <TableHeading
              icon={<CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />}
              title="Pending approvals past SLA"
              count={overdueApprovals.length > 0 ? plural(overdueApprovals.length, "approval") : undefined}
            />
            {overdueApprovals.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No pending approvals are past their SLA.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Subject</TableHead>
                    <TableHead>Stage</TableHead>
                    <TableHead>Approver</TableHead>
                    <TableHead>Was due</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {overdueApprovals.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-medium">
                        {item.approval && approvalIsMasked(item.approval)
                          ? MASKED_INCIDENT_TITLE
                          : approvalSubjectTitle(
                              db,
                              item.subjectEntity,
                              item.subjectId,
                            )}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {item.approval ? (item.approval.stageLabel ?? stageName(item.approval.workflowStageId)) : "Campaign asset approval"}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {stakeholderName(item.approverStakeholderId)}
                      </TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">
                        {fmtDate(item.dueAt)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={item.status} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Active crisis incidents and pending approvals past SLA are counted across the
          whole organization, whatever brand, business unit, or region is selected.
          At-risk campaigns follow the report scope.
        </p>
      </SectionCard>

      <footer className="border-t pt-3 text-center text-xs text-muted-foreground">
        Generated from live data · {fmtDate(TODAY)} · {db.org.name}
      </footer>
    </div>
  );
}
