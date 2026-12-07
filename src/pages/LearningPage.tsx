/**
 * M9.3 Learning and Knowledge Base. Every rule lives in
 * `src/data/enterprise/learning.ts`; each tab holds state and calls those
 * functions. Reviews written here feed M1.2 intake and M7.1 campaign setup live.
 *
 * `/learning?tab=stops&program=<id>` opens the stop record form prefilled. M9.2
 * links there when a close is blocked.
 */

import { useSearchParams } from "react-router-dom";

import { LearningTiles } from "@/components/learning/LearningTiles";
import { PlaybooksTab } from "@/components/learning/PlaybooksTab";
import { ReviewsTab } from "@/components/learning/ReviewsTab";
import { StopRecordsTab } from "@/components/learning/StopRecordsTab";
import { useLearning } from "@/components/learning/useLearning";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { learningScopeLabel } from "@/data/enterprise/learning";

const TABS = ["reviews", "stops", "playbooks"] as const;
type TabId = (typeof TABS)[number];

export default function LearningPage() {
  const l = useLearning();
  const [params, setParams] = useSearchParams();
  const asked = params.get("tab") as TabId | null;
  const tab: TabId = asked && TABS.includes(asked) ? asked : "reviews";
  const programId = tab === "stops" ? params.get("program") : null;

  return (
    <div className="space-y-4 p-6">
      <PageHeader title="Learning base" description={`Post-launch reviews, stop records and playbooks, for ${learningScopeLabel(l.scope, l.db)}`} />
      {l.access.restricted && (
        <p className="text-xs text-muted-foreground">Showing your assigned brands and enterprise-wide lessons, which are shared with every brand.</p>
      )}
      <LearningTiles l={l} />
      <Tabs value={tab} onValueChange={(value) => setParams({ tab: value })}>
        <TabsList>
          <TabsTrigger value="reviews">Post-launch reviews</TabsTrigger>
          <TabsTrigger value="stops">Stop records</TabsTrigger>
          <TabsTrigger value="playbooks">Playbooks</TabsTrigger>
        </TabsList>
        <TabsContent value="reviews"><ReviewsTab l={l} campaignId={params.get("campaign")} /></TabsContent>
        <TabsContent value="stops">
          <StopRecordsTab key={programId ?? "list"} l={l} programId={programId} onSettled={() => setParams({ tab: "stops" })} />
        </TabsContent>
        <TabsContent value="playbooks"><PlaybooksTab l={l} /></TabsContent>
      </Tabs>
    </div>
  );
}
