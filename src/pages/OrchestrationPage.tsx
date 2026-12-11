/**
 * M5.2 Journey and Cross-Channel Orchestration. Every rule lives in
 * `src/data/enterprise/orchestration.ts`; this page holds the URL state and hands
 * each tab its reads. No message leaves the browser: simulated runs write local rows.
 */

import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Pause, Play, Plus, Rocket, Route } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { ActivateDialog } from "@/components/orchestration/ActivateDialog";
import { CanvasTab } from "@/components/orchestration/CanvasTab";
import { EntryTab } from "@/components/orchestration/EntryTab";
import { GatesTab } from "@/components/orchestration/GatesTab";
import { JourneysTab } from "@/components/orchestration/JourneysTab";
import { LedgerTab } from "@/components/orchestration/LedgerTab";
import { ReportTab } from "@/components/orchestration/ReportTab";
import { CycleBadge, JourneyPicker, JourneyStatusBadge, Note } from "@/components/orchestration/shared";
import { SimulateTab } from "@/components/orchestration/SimulateTab";
import { useOrchestrationEnv, type OrchestrationEnv } from "@/components/orchestration/useOrchestrationEnv";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { brandClockDay, cycleText, journeyFreezeRefusal, nextVersionOf, resumeProblems, type OrchestrationJourney } from "@/data/enterprise/orchestration";
import { nextId } from "@/store/DataStore";

const TABS = ["journeys", "canvas", "entry", "gates", "simulate", "ledger", "report"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

interface JourneyBarProps {
  env: OrchestrationEnv;
  journey: OrchestrationJourney;
  onActivate: () => void;
  onOpen: (journeyId: string) => void;
}

/** What the selected journey is, and the one lifecycle move it allows. */
function JourneyBar({ env, journey, onActivate, onOpen }: JourneyBarProps) {
  const resume = () => {
    /* R42: a crisis freeze holds the journey until the incident lead or the CMO lifts it. */
    const frozen = journeyFreezeRefusal(journey, env.context);
    if (frozen) {
      toast.error(`Cannot resume: ${frozen}`);
      return;
    }
    const problems = resumeProblems(journey, env.context);
    if (problems.length > 0) {
      toast.error(`Cannot resume: ${problems.map((p) => `step ${p.position}, ${p.problems.join(", ")}`).join("; ")}`);
      return;
    }
    env.saveJourney(journey.id, { status: "Active" });
    env.runs.updateIn(journey.id, { day: brandClockDay(journey.brandId, env.runs.records) });
    toast.success(`${journey.name} resumed`);
  };
  const newVersion = () => {
    const id = nextId(env.journeys.records, "JNY-");
    if (!env.createJourney(nextVersionOf(journey, id), journey)) return;
    toast.success(`Version ${journey.version + 1} created as a draft`);
    onOpen(id);
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="journey-bar">
      <JourneyStatusBadge status={journey.status} />
      <CycleBadge steps={journey.steps} />
      <span className="text-muted-foreground">{env.brandName(journey.brandId)}, {cycleText(journey.steps)}, v{journey.version}</span>
      {env.canEditJourney(journey) && (
        <div className="ml-auto flex items-center gap-2">
          {journey.status === "Draft" && (
            <Button size="sm" onClick={onActivate}>
              <Rocket className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Activate
            </Button>
          )}
          {journey.status === "Active" && (
            <Button variant="outline" size="sm" onClick={() => env.saveJourney(journey.id, { status: "Paused" })}>
              <Pause className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Pause
            </Button>
          )}
          {journey.status === "Paused" && (
            <Button size="sm" onClick={resume}>
              <Play className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Resume
            </Button>
          )}
          {journey.status !== "Draft" && (
            <Button variant="outline" size="sm" onClick={newVersion}>
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New version
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function OrchestrationContent() {
  const env = useOrchestrationEnv();
  const [params, setParams] = useSearchParams();
  const [activating, setActivating] = useState(false);

  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "journeys";
  const journey = env.scopedJourneys.find((j) => j.id === params.get("journey")) ?? env.scopedJourneys[0];

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };
  const openJourney = (id: string) => update({ tab: "canvas", journey: id, step: null });

  const pick = (panel: (selected: OrchestrationJourney) => JSX.Element) =>
    journey ? (
      panel(journey)
    ) : (
      <EmptyState icon={Route} title="No journey in this scope" hint="Change the scope, or start a journey for this brand." action={{ label: "Open the journey list", onClick: () => update({ tab: "journeys" }) }} />
    );

  return (
    <div className="space-y-4 p-6">
      <PageHeader title="Journey orchestration" description={`Scope: ${env.scopeLabel}`} />
      <ExternalSourcesStrip module="M5.2" />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {env.tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>

      <Tabs value={tab} onValueChange={(next) => update({ tab: next })}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="journeys">Journeys</TabsTrigger>
          <TabsTrigger value="canvas">Canvas</TabsTrigger>
          <TabsTrigger value="entry">Entry and holdout</TabsTrigger>
          <TabsTrigger value="gates">Caps and consent</TabsTrigger>
          <TabsTrigger value="simulate">Simulate</TabsTrigger>
          <TabsTrigger value="ledger">Send ledger</TabsTrigger>
          <TabsTrigger value="report">Report</TabsTrigger>
        </TabsList>

        {tab !== "journeys" && journey && (
          <div className="mt-3 space-y-2 rounded-md border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <JourneyPicker journeys={env.scopedJourneys} value={journey.id} onChange={(id) => update({ journey: id, step: null })} />
              <Note>{journey.origin}{journey.sourceJourneyId ? `, copied from ${journey.sourceJourneyId}` : ""}</Note>
            </div>
            <JourneyBar env={env} journey={journey} onActivate={() => setActivating(true)} onOpen={openJourney} />
          </div>
        )}

        <TabsContent value="journeys"><JourneysTab env={env} onOpen={openJourney} /></TabsContent>
        <TabsContent value="canvas">
          {pick((j) => <CanvasTab key={j.id} env={env} journey={j} selectedId={params.get("step") ?? ""} onSelect={(step) => update({ step: step || null })} />)}
        </TabsContent>
        <TabsContent value="entry">{pick((j) => <EntryTab key={`${j.id}-${j.status}`} env={env} journey={j} />)}</TabsContent>
        <TabsContent value="gates">{pick((j) => <GatesTab env={env} journey={j} />)}</TabsContent>
        <TabsContent value="simulate">{pick((j) => <SimulateTab key={j.id} env={env} journey={j} />)}</TabsContent>
        <TabsContent value="ledger">{pick((j) => <LedgerTab key={j.id} env={env} journey={j} />)}</TabsContent>
        <TabsContent value="report">{pick((j) => <ReportTab env={env} journey={j} />)}</TabsContent>
      </Tabs>

      {activating && journey && (
        <ActivateDialog
          env={env}
          journey={journey}
          onClose={() => setActivating(false)}
          onPickStep={(step) => update({ tab: "canvas", step })}
        />
      )}
    </div>
  );
}

export default function OrchestrationPage() {
  return (
    <ErrorBoundary>
      <OrchestrationContent />
    </ErrorBoundary>
  );
}
