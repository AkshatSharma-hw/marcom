/**
 * X8 Finance and Budget Governance, with SC-14. Every rule lives in
 * `src/data/enterprise/finance.ts`; this page holds the URL state and hands each tab
 * its reads. Nothing reaches a finance system: SAP and the media platforms are seeded
 * records, and each tab that reads them says so. `/budget` stays as it is.
 */

import { Link, useSearchParams } from "react-router-dom";
import { Wallet } from "lucide-react";

import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { ForecastTab } from "@/components/finance/ForecastTab";
import { ReallocationTab } from "@/components/finance/ReallocationTab";
import { ReserveTab } from "@/components/finance/ReserveTab";
import { SpendTab } from "@/components/finance/SpendTab";
import { StructureTab } from "@/components/finance/StructureTab";
import { TotalTab } from "@/components/finance/TotalTab";
import { useFinanceEnv } from "@/components/finance/useFinanceEnv";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { financeRoleNote, financeTiles } from "@/data/enterprise/finance";
import { canDecideMoveGate } from "@/data/enterprise/finance";

const TABS = ["structure", "total", "forecast", "reallocation", "spend", "reserve"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function FinanceContent() {
  const env = useFinanceEnv();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "structure";

  const openTab = (next: string) => {
    const updated = new URLSearchParams(params);
    updated.set("tab", next);
    setParams(updated, { replace: true });
  };

  const waiting = env.scopedMoves.filter(
    (m) => m.status === "In approval" && m.approvals.some((a) => a.status === "Pending" && canDecideMoveGate(env.role, a.gate)),
  ).length;
  const blocked = env.reserveSpends.records.filter(
    (s) => s.status === "Blocked" && env.scopedBrands.includes(s.brandId),
  ).length;
  const approved = env.approvedInScope.Brand + env.approvedInScope.Performance + env.approvedInScope.Reserve;
  const tiles = financeTiles({
    fiscalYear: env.fiscalYear,
    total: env.seesEnterprise ? env.total : null,
    pct: env.pct,
    benchmark: env.benchmark,
    approved,
    approvedReserve: env.approvedInScope.Reserve,
    drafts: env.scopedLines.filter((l) => l.status !== "Approved").length,
    allocated: env.positions.filter((p) => env.scopedBrands.includes(p.brandId)).reduce((sum, p) => sum + p.allocated, 0),
    flaggedLines: env.flagged.length,
    forecast: env.forecastSum,
    reserve: env.reserveSum,
    currency: env.scopeCurrency,
    lastSyncAt: env.lastSyncAt,
  });

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Budget governance"
        description={`Scope: ${env.scopeLabel}`}
        actions={
          <Button asChild size="sm" variant="outline">
            <Link to="/budget"><Wallet className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Open budget page</Link>
          </Button>
        }
      />
      <p data-page-info data-testid="finance-role-note" className="text-xs text-muted-foreground">{financeRoleNote(env.approvalLimit, env.db.stakeholders)}</p>
      {/* FIN-015: no external benchmark is held, so the strip claims none. */}
      <ExternalSourcesStrip module="X8" without={env.benchmark.external ? [] : ["x8-benchmark"]} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>

      <Tabs value={tab} onValueChange={openTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="structure">Budget structure</TabsTrigger>
          <TabsTrigger value="total">Total and allocation</TabsTrigger>
          <TabsTrigger value="forecast">Forecast</TabsTrigger>
          <TabsTrigger value="reallocation">Reallocation{waiting > 0 ? ` (${waiting} to decide)` : ""}</TabsTrigger>
          <TabsTrigger value="spend">Spend tracking{env.flagged.length > 0 ? ` (${env.flagged.length} flagged)` : ""}</TabsTrigger>
          <TabsTrigger value="reserve">Test reserve{blocked > 0 ? ` (${blocked} blocked)` : ""}</TabsTrigger>
        </TabsList>
        <TabsContent value="structure"><StructureTab env={env} onOpenTab={openTab} /></TabsContent>
        <TabsContent value="total"><TotalTab env={env} /></TabsContent>
        <TabsContent value="forecast"><ForecastTab env={env} /></TabsContent>
        <TabsContent value="reallocation"><ReallocationTab env={env} /></TabsContent>
        <TabsContent value="spend"><SpendTab env={env} /></TabsContent>
        <TabsContent value="reserve"><ReserveTab env={env} /></TabsContent>
      </Tabs>
    </div>
  );
}

export default function FinancePage() {
  return (
    <ErrorBoundary>
      <FinanceContent />
    </ErrorBoundary>
  );
}
