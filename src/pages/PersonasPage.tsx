/**
 * M3.3 Behaviour Analytics and Personas. Every rule lives in
 * `src/data/enterprise/personas.ts`; this page holds the URL state and hands each
 * tab its reads. The persona definitions themselves stay on the audiences page.
 */

import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";

import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { CardsTab } from "@/components/personas/CardsTab";
import { DriftTab } from "@/components/personas/DriftTab";
import { EventsTab } from "@/components/personas/EventsTab";
import { ScoringTab } from "@/components/personas/ScoringTab";
import { AudiencesLink } from "@/components/personas/shared";
import { TimelineTab } from "@/components/personas/TimelineTab";
import { usePersonasEnv, type PersonasActions } from "@/components/personas/usePersonasEnv";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { checkAgainstPlan, openAlerts } from "@/data/enterprise/personas";

const TABS = ["cards", "events", "timeline", "drift", "scoring"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function PersonasContent() {
  const env = usePersonasEnv();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "cards";

  const actions = useMemo<PersonasActions>(
    () => ({
      openTab: (next) => {
        const updated = new URLSearchParams(params);
        updated.set("tab", next);
        setParams(updated, { replace: true });
      },
      openTimeline: (personaId, brandId) => {
        const updated = new URLSearchParams(params);
        updated.set("tab", "timeline");
        updated.set("persona", personaId);
        updated.set("brand", brandId);
        setParams(updated, { replace: true });
      },
    }),
    [params, setParams],
  );

  const alerts = openAlerts(env.scopedCases).length;
  const warnings = env.scopedEvents.filter((e) => checkAgainstPlan(e, env.seed.trackingPlan).warning).length;

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Persona behaviour"
        description={`Scope: ${env.scopeLabel}`}
        actions={<AudiencesLink className="text-sm" />}
      />
      <ExternalSourcesStrip module="M3.3" />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="persona-tiles">
        {env.tiles.map((view) => <GovernedKpiTile key={view.name} {...view} />)}
      </div>

      {env.scope.regionId && (
        <p className="text-xs text-muted-foreground">A persona carries no region, so the region scope filters leads only.</p>
      )}

      <Tabs value={tab} onValueChange={actions.openTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="cards">Personas ({env.views.length})</TabsTrigger>
          <TabsTrigger value="events">Events{warnings > 0 ? ` (${warnings} to fix)` : ""}</TabsTrigger>
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
          <TabsTrigger value="drift">Drift{alerts > 0 ? ` (${alerts} waiting)` : ""}</TabsTrigger>
          <TabsTrigger value="scoring">Lead scoring</TabsTrigger>
        </TabsList>
        <TabsContent value="cards"><CardsTab env={env} actions={actions} /></TabsContent>
        <TabsContent value="events"><EventsTab env={env} /></TabsContent>
        <TabsContent value="timeline">
          <TimelineTab
            env={env}
            actions={actions}
            personaId={params.get("persona")}
            brandId={params.get("brand")}
            onPick={actions.openTimeline}
          />
        </TabsContent>
        <TabsContent value="drift"><DriftTab env={env} actions={actions} /></TabsContent>
        <TabsContent value="scoring"><ScoringTab env={env} /></TabsContent>
      </Tabs>
    </div>
  );
}

export default function PersonasPage() {
  return (
    <ErrorBoundary>
      <PersonasContent />
    </ErrorBoundary>
  );
}
