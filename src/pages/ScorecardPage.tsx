/**
 * M8.3 Performance Scorecard and Dashboards. The rules live in
 * src/data/enterprise/scorecard.ts; the tabs live in src/components/scorecard.
 * The page holds the shell: scope, last refresh, the stale warning and the tabs.
 */

import { Link, useSearchParams } from "react-router-dom";
import { TriangleAlert } from "lucide-react";

import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { BrandComparisonTab } from "@/components/scorecard/BrandComparisonTab";
import { DictionaryTab } from "@/components/scorecard/DictionaryTab";
import { RefreshTab } from "@/components/scorecard/RefreshTab";
import { ScorecardTab } from "@/components/scorecard/ScorecardTab";
import { TilesTab } from "@/components/scorecard/TilesTab";
import { useRetryRefresh, useScorecard, type ScorecardModel } from "@/components/scorecard/useScorecard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DIMENSIONS,
  canCompareBrands,
  canRetryRefresh,
  scorecardScopeLabel,
  type ScorecardDimension,
} from "@/data/enterprise/scorecard";
import { fmtDate, fmtStamp } from "@/lib/format";
import { BrandHealthSummary } from "@/components/guardrails/BrandHealthSummary";
import { PublishedFigures } from "@/components/scorecard/PublishedFigures";
import { canReachPath } from "@/lib/rbac";

const TABS = ["scorecard", "tiles", "compare", "dictionary", "refresh"] as const;
type TabId = (typeof TABS)[number];

function StaleBanner({ model }: { model: ScorecardModel }) {
  const retry = useRetryRefresh(model);
  const canRetry = canRetryRefresh(model.role);
  return (
    <>
      {model.staleFeeds.map(({ feed, state, kpis }) => (
        <div
          key={feed.id}
          role="alert"
          data-testid="stale-banner"
          className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            {feed.source} is stale.{" "}
            {state.missedRun ? `The ${feed.cadence} refresh due ${fmtDate(state.missedRun.scheduledFor)} was missed. ` : ""}
            Last successful refresh {state.lastRefreshAt ? `${fmtStamp(state.lastRefreshAt)} UTC` : "not recorded"}. Affects{" "}
            {kpis.map((k) => k.name).join(", ")}.
          </span>
          {canRetry ? (
            <Button size="sm" variant="outline" onClick={() => retry(feed)}>Retry (simulated)</Button>
          ) : (
            <span className="text-xs">A platform admin can retry this.</span>
          )}
        </div>
      ))}
    </>
  );
}

function ScorecardContent() {
  const model = useScorecard();
  const { db, scope, role, access, lastRefreshAt } = model;
  const [params, setParams] = useSearchParams();

  const tabParam = params.get("tab") as TabId | null;
  /* SCORE-004: no Brand comparison tab for a view holding one brand. */
  const compare = canCompareBrands(model.ctx);
  const tab: TabId = tabParam && TABS.includes(tabParam) && (tabParam !== "compare" || compare) ? tabParam : "scorecard";
  const setTab = (value: string) => {
    const next = new URLSearchParams(params);
    next.set("tab", value);
    setParams(next, { replace: true });
  };
  const rowsParam = params.get("rows") as ScorecardDimension | null;
  const initialDimension = DIMENSIONS.some((d) => d.id === rowsParam) ? (rowsParam as ScorecardDimension) : undefined;

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Scorecard"
        description={`One governed scorecard with KPIs by stage, channel and brand. Scope: ${scorecardScopeLabel(scope, db)}.`}
        actions={
          canReachPath(role, "/performance") ? (
            <Button asChild variant="outline" size="sm">
              <Link to="/performance">Campaign detail</Link>
            </Button>
          ) : undefined
        }
      />

      <div data-page-info className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="outline" className="font-normal text-muted-foreground">Simulated</Badge>
        <span data-testid="last-refresh">Last refresh {lastRefreshAt ? `${fmtStamp(lastRefreshAt)} UTC` : "not recorded"}.</span>
        <span data-testid="role-view">{access.label}.</span>
        <span>Figures are seeded and no feed is live.</span>
      </div>
      <ExternalSourcesStrip module="M8.3" />

      <StaleBanner model={model} />
      {/* One row: the brand health tile takes a third and the published figures
          the rest. The tile used to sit alone on a row at a third of the width. */}
      <div className="grid gap-3 lg:grid-cols-3">
        <BrandHealthSummary />
        <div className="lg:col-span-2 [&>*]:h-full"><PublishedFigures /></div>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="scorecard">Scorecard</TabsTrigger>
          <TabsTrigger value="tiles">Tiles</TabsTrigger>
          {compare && <TabsTrigger value="compare">Brand comparison</TabsTrigger>}
          <TabsTrigger value="dictionary">KPI dictionary</TabsTrigger>
          <TabsTrigger value="refresh">Refresh log</TabsTrigger>
        </TabsList>

        {/* Kept mounted, so the chosen rows, period and filters survive a look at another tab. */}
        <TabsContent value="scorecard" forceMount hidden={tab !== "scorecard"} className="mt-4">
          <ScorecardTab model={model} initialDimension={initialDimension} />
        </TabsContent>
        <TabsContent value="tiles" className="mt-4">
          <TilesTab model={model} />
        </TabsContent>
        <TabsContent value="compare" className="mt-4">
          <BrandComparisonTab model={model} onOpenScorecard={() => setTab("scorecard")} />
        </TabsContent>
        <TabsContent value="dictionary" className="mt-4">
          <DictionaryTab model={model} />
        </TabsContent>
        <TabsContent value="refresh" className="mt-4">
          <RefreshTab model={model} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function ScorecardPage() {
  return (
    <ErrorBoundary>
      <ScorecardContent />
    </ErrorBoundary>
  );
}
