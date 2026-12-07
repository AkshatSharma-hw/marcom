/**
 * X6 People and Capability. Every rule lives in `src/data/enterprise/people.ts`; this
 * page holds the URL state and hands each tab its reads. Skill levels, roles and
 * plans are seeded and local: nothing reaches an HR system or an applicant tracker.
 */

import { useSearchParams } from "react-router-dom";
import { UserRound } from "lucide-react";

import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { CapabilityTab } from "@/components/people/CapabilityTab";
import { CareerTab } from "@/components/people/CareerTab";
import { DevelopmentTab } from "@/components/people/DevelopmentTab";
import { GapTab } from "@/components/people/GapTab";
import { HiringTab } from "@/components/people/HiringTab";
import { PeopleTab } from "@/components/people/PeopleTab";
import { ProfileSheet } from "@/components/people/ProfileSheet";
import { usePeopleEnv } from "@/components/people/usePeopleEnv";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ROLE_NOTE } from "@/data/enterprise/people";

const TABS = ["capability", "gaps", "hiring", "people", "development", "career"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function PeopleContent() {
  const env = usePeopleEnv();
  const { me } = env;
  const [params, setParams] = useSearchParams();
  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "capability";
  const personId = params.get("person");

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };
  const openProfile = (id: string) => update({ person: id });

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="People & capability"
        description={`Scope: ${env.scopeLabel}`}
        actions={
          me ? (
            <Button variant="outline" size="sm" onClick={() => openProfile(me.id)}>
              <UserRound className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> My profile
            </Button>
          ) : undefined
        }
      />
      <ExternalSourcesStrip module="X6" />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {env.tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>
      <p className="text-xs text-muted-foreground">{ROLE_NOTE}</p>

      <Tabs value={tab} onValueChange={(next) => update({ tab: next })}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="capability">Capability map</TabsTrigger>
          <TabsTrigger value="gaps">Gap report</TabsTrigger>
          <TabsTrigger value="hiring">Hiring plan</TabsTrigger>
          <TabsTrigger value="people">People</TabsTrigger>
          <TabsTrigger value="development">Development plans</TabsTrigger>
          <TabsTrigger value="career">Career paths</TabsTrigger>
        </TabsList>
        <TabsContent value="capability"><CapabilityTab env={env} /></TabsContent>
        <TabsContent value="gaps"><GapTab env={env} /></TabsContent>
        <TabsContent value="hiring"><HiringTab env={env} /></TabsContent>
        <TabsContent value="people"><PeopleTab env={env} onOpen={openProfile} /></TabsContent>
        <TabsContent value="development"><DevelopmentTab env={env} onOpen={openProfile} /></TabsContent>
        <TabsContent value="career"><CareerTab env={env} /></TabsContent>
      </Tabs>

      {personId && <ProfileSheet env={env} personId={personId} onClose={() => update({ person: null })} />}
    </div>
  );
}

export default function PeoplePage() {
  return (
    <ErrorBoundary>
      <PeopleContent />
    </ErrorBoundary>
  );
}
