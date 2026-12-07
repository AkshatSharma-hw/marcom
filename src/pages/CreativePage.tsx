/**
 * M6.1 Creative Briefing and Testing. Every rule lives in `src/data/enterprise/creative.ts`;
 * this page holds the URL state and hands each tab its reads. Test results are simulated
 * because no panel exists.
 */

import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";

import { BriefDialog } from "@/components/creative/BriefDialog";
import { BriefsTab } from "@/components/creative/BriefsTab";
import { ClaimsTab } from "@/components/creative/ClaimsTab";
import { ConceptsTab } from "@/components/creative/ConceptsTab";
import { DecisionsTab } from "@/components/creative/DecisionsTab";
import { PositioningTab } from "@/components/creative/PositioningTab";
import { ResultsTab } from "@/components/creative/ResultsTab";
import { TestsTab } from "@/components/creative/TestsTab";
import { useCreativeEnv } from "@/components/creative/useCreativeEnv";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { creativeRoleNote } from "@/data/enterprise/creative";

const TABS = ["briefs", "concepts", "tests", "results", "decisions", "claims", "positioning"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function CreativeContent() {
  const env = useCreativeEnv();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const rawTab = params.get("tab");
  const asked: TabId = isTab(rawTab) ? rawTab : "briefs";
  /* An agency has no audience strategy, so its tab and any link to it fall back. */
  const tab: TabId = asked === "positioning" && !env.seesPositioning ? "briefs" : asked;

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };

  /* SC-04: a link to a brief or test this user may not see opens nothing. */
  const opened = env.briefOf(params.get("open") ?? "");
  const brief = env.briefOf(params.get("brief") ?? "") ?? env.scopedBriefs.find((b) => env.scopedConcepts.some((c) => c.briefId === b.id));
  const test = env.testOf(params.get("test") ?? "");

  const running = env.scopedTests.filter((t) => t.status === "Running").length;
  const undecided = env.scopedBriefs.filter((b) => b.stage === "Concept" && !b.decision).length;
  const reviews = env.scopedBriefs.filter((b) => env.needsClaimReview(b) && b.claimReview.state === "Awaiting review").length;
  const waiting = env.scopedRecords.filter((r) => !r.outcome).length;

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Briefs & testing"
        description={`Scope: ${env.scopeLabel}`}
        actions={env.canCreate ? (
          <Button size="sm" onClick={() => setCreating(true)}><Plus className="mr-1 h-3 w-3" aria-hidden="true" /> New brief</Button>
        ) : undefined}
      />
      <p data-page-info className="text-xs text-muted-foreground" data-testid="role-note">{creativeRoleNote(env.role, env.orgNames)}</p>
      <ExternalSourcesStrip module="M6.1" />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {env.tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>

      <Tabs value={tab} onValueChange={(next) => update({ tab: next })}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="briefs">Briefs</TabsTrigger>
          <TabsTrigger value="concepts">Concept board</TabsTrigger>
          <TabsTrigger value="tests">Tests{running > 0 ? ` (${running} running)` : ""}</TabsTrigger>
          <TabsTrigger value="results">Results</TabsTrigger>
          <TabsTrigger value="decisions">Decisions{undecided > 0 ? ` (${undecided} open)` : ""}</TabsTrigger>
          <TabsTrigger value="claims">Claims review{reviews > 0 ? ` (${reviews} waiting)` : ""}</TabsTrigger>
          {env.seesPositioning && <TabsTrigger value="positioning">Positioning tests{waiting > 0 ? ` (${waiting} waiting)` : ""}</TabsTrigger>}
        </TabsList>
        <TabsContent value="briefs">
          <BriefsTab env={env} onOpen={(id) => update({ open: id })} onNew={() => setCreating(true)} />
        </TabsContent>
        <TabsContent value="concepts">
          <ConceptsTab env={env} brief={brief} onPick={(id) => update({ brief: id })} onBriefs={() => update({ tab: "briefs" })} />
        </TabsContent>
        <TabsContent value="tests">
          <TestsTab env={env} startBriefId={brief?.id ?? ""} onResults={(id) => update({ tab: "results", test: id })} />
        </TabsContent>
        <TabsContent value="results">
          <ResultsTab env={env} test={test} onPick={(id) => update({ test: id })} onTests={() => update({ tab: "tests" })} />
        </TabsContent>
        <TabsContent value="decisions">
          <DecisionsTab env={env} onConcepts={() => update({ tab: "concepts" })} />
        </TabsContent>
        <TabsContent value="claims">
          <ClaimsTab env={env} onBriefs={() => update({ tab: "briefs" })} />
        </TabsContent>
        {env.seesPositioning && (
          <TabsContent value="positioning">
            <PositioningTab env={env} onTests={() => update({ tab: "tests" })} />
          </TabsContent>
        )}
      </Tabs>

      {opened && <BriefDialog key={opened.id} env={env} brief={opened} onClose={() => update({ open: null })} />}
      {creating && <BriefDialog env={env} onClose={() => setCreating(false)} />}
    </div>
  );
}

export default function CreativePage() {
  return (
    <ErrorBoundary>
      <CreativeContent />
    </ErrorBoundary>
  );
}
