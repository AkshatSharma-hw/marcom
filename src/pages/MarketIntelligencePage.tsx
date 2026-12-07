/**
 * M3.1 Market and Competitive Intelligence. Every rule lives in
 * `src/data/enterprise/market.ts`; this page holds the URL state and hands each
 * tab its reads. The overview stays the read-only market panel. Positioning,
 * messaging and the campaigns laddering up to them stay on the Ideation hub,
 * because they are authored rather than observed.
 */

import { Link, useSearchParams } from "react-router-dom";
import { BookMarked, GitPullRequest, Hash, Rss } from "lucide-react";

import { AnalysisTab } from "@/components/market/AnalysisTab";
import { CompetitorsTab } from "@/components/market/CompetitorsTab";
import { ExecutiveTab } from "@/components/market/ExecutiveTab";
import { RefinementTab } from "@/components/market/RefinementTab";
import { SizingTab } from "@/components/market/SizingTab";
import { SourceLogTab } from "@/components/market/SourceLogTab";
import { useMarketEnv } from "@/components/market/useMarketEnv";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { MarketIntelPanel } from "@/components/marcomm/MarketIntelPanel";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MARKET_ROLE_NOTE, isFeedItemHighlighted } from "@/data/enterprise/market";

const TABS = ["overview", "executive", "analysis", "sizing", "competitors", "sources", "refinement"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function MarketContent() {
  const env = useMarketEnv();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "overview";

  const openTab = (next: string) => {
    const nextParams = new URLSearchParams();
    nextParams.set("tab", next);
    setParams(nextParams, { replace: true });
  };

  const unreviewed = env.scopedFeed.filter(isFeedItemHighlighted).length;
  const flagged = env.figureRows.filter((r) => r.flagged).length;
  const inReview = env.scopedProposals.filter((p) => p.status === "In review").length;
  const staleSources = env.sourceRows.filter((r) => r.stale).length;

  return (
    <div className="space-y-4 p-6">
      <PageHeader title="Market intelligence" description={`Scope: ${env.scopeLabel}. ${env.lens.title}.`} />
      <p data-page-info className="text-sm text-muted-foreground">
        Positioning, messaging and the campaigns laddering up to each strategy live on the{" "}
        <Link to="/ideas" className="text-info hover:underline">GTM strategy tab of the Ideation hub</Link>.
      </p>
      <p data-page-info className="text-xs text-muted-foreground">
        Figures are held per category and shared by the brands in it. {MARKET_ROLE_NOTE}
      </p>
      <ExternalSourcesStrip module="M3.1" />

      {/* The same counts the tab labels carry, each with what it is measured against. */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="market-headline">
        <KpiTile
          label="Competitor changes to review"
          value={unreviewed}
          tone={unreviewed > 0 ? "warning" : "neutral"}
          icon={<Rss />}
          sub={`of ${env.scopedFeed.length} in the change feed · ${env.scopedProfiles.length} competitors tracked`}
        />
        <KpiTile
          label="Stale sources"
          value={staleSources}
          tone={staleSources > 0 ? "destructive" : "neutral"}
          icon={<BookMarked />}
          sub={`of ${env.sourceRows.length} on the source log · past their refresh cycle`}
        />
        <KpiTile
          label="Figures with no source"
          value={flagged}
          tone={flagged > 0 ? "destructive" : "neutral"}
          icon={<Hash />}
          sub={`of ${env.figureRows.length} figures in scope`}
        />
        <KpiTile
          label="Proposals in review"
          value={inReview}
          tone={inReview > 0 ? "warning" : "neutral"}
          icon={<GitPullRequest />}
          sub={`of ${env.scopedProposals.length} proposed changes to market figures`}
        />
      </div>

      <Tabs value={tab} onValueChange={openTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="executive">Executive view</TabsTrigger>
          <TabsTrigger value="analysis">PESTEL and SWOT</TabsTrigger>
          <TabsTrigger value="sizing">Market sizing</TabsTrigger>
          <TabsTrigger value="competitors">Competitors{unreviewed > 0 ? ` (${unreviewed} to review)` : ""}</TabsTrigger>
          <TabsTrigger value="sources">Source log{flagged > 0 ? ` (${flagged} flagged)` : ""}</TabsTrigger>
          <TabsTrigger value="refinement">Refinement{inReview > 0 ? ` (${inReview} in review)` : ""}</TabsTrigger>
        </TabsList>
        <TabsContent value="overview"><MarketIntelPanel /></TabsContent>
        <TabsContent value="executive"><ExecutiveTab env={env} /></TabsContent>
        <TabsContent value="analysis"><AnalysisTab env={env} /></TabsContent>
        <TabsContent value="sizing"><SizingTab env={env} /></TabsContent>
        <TabsContent value="competitors"><CompetitorsTab env={env} /></TabsContent>
        <TabsContent value="sources">
          <SourceLogTab env={env} sourceParam={params.get("source")} figureParam={params.get("figure")} />
        </TabsContent>
        <TabsContent value="refinement"><RefinementTab env={env} figureParam={params.get("figure")} /></TabsContent>
      </Tabs>
    </div>
  );
}

export default function MarketIntelligencePage() {
  return (
    <ErrorBoundary>
      <MarketContent />
    </ErrorBoundary>
  );
}
