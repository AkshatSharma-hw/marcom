/**
 * M3.2 Segmentation, Targeting, and Positioning. Every rule lives in
 * `src/data/enterprise/stp.ts`; this page holds the URL state and hands each tab
 * its reads. No panel is connected, so a concept test is a local, labelled simulation.
 */

import { useSearchParams } from "react-router-dom";

import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { PositioningTab } from "@/components/stp/PositioningTab";
import { ScoringTab } from "@/components/stp/ScoringTab";
import { SegmentsTab } from "@/components/stp/SegmentsTab";
import { useStpEnv } from "@/components/stp/useStpEnv";
import { WorksheetTab } from "@/components/stp/WorksheetTab";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { stpRoleNote } from "@/data/enterprise/stp";

const TABS = ["segments", "scoring", "worksheet", "positioning"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function StpContent() {
  const env = useStpEnv();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "segments";

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };
  const openTab = (next: string) => update({ tab: next });

  return (
    <div className="space-y-4 p-6">
      <PageHeader title="Segmentation & positioning" description={`Scope: ${env.scopeLabel}`} />
      <p data-page-info className="text-xs text-muted-foreground">{stpRoleNote()}</p>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {env.tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>

      <Tabs value={tab} onValueChange={openTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="segments">Segments</TabsTrigger>
          <TabsTrigger value="scoring">Scoring model</TabsTrigger>
          <TabsTrigger value="worksheet">STP worksheet</TabsTrigger>
          <TabsTrigger value="positioning">Positioning</TabsTrigger>
        </TabsList>
        <TabsContent value="segments"><SegmentsTab env={env} /></TabsContent>
        <TabsContent value="scoring"><ScoringTab env={env} onOpenTab={openTab} /></TabsContent>
        <TabsContent value="worksheet"><WorksheetTab env={env} onOpenTab={openTab} /></TabsContent>
        <TabsContent value="positioning">
          <PositioningTab env={env} selectedId={params.get("positioning")} onSelect={(positioning) => update({ positioning })} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function StpPage() {
  return (
    <ErrorBoundary>
      <StpContent />
    </ErrorBoundary>
  );
}
