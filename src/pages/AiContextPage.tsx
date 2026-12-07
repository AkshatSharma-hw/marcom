/**
 * X2 Enterprise AI Context Layer. Every rule lives in
 * `src/data/enterprise/aiContext.ts`; this page holds the URL state and hands each
 * tab its reads. The assistant itself is the "Ask MarCom" panel, a deterministic
 * router and not a model, so nothing here calls out.
 */

import { useSearchParams } from "react-router-dom";

import { AccessTab } from "@/components/aicontext/AccessTab";
import { FlagsTab } from "@/components/aicontext/FlagsTab";
import { ReviewTab } from "@/components/aicontext/ReviewTab";
import { SourcesTab } from "@/components/aicontext/SourcesTab";
import { useAiContextEnv } from "@/components/aicontext/useAiContextEnv";
import { isUnreadFlag } from "@/data/enterprise/aiContext";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const TABS = ["sources", "review", "flags", "access"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function AiContextContent() {
  const env = useAiContextEnv();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "sources";

  const openTab = (next: string) => {
    const updated = new URLSearchParams(params);
    updated.set("tab", next);
    setParams(updated, { replace: true });
  };

  const waiting = env.scopedReviews.filter((r) => r.status === "Awaiting review").length;
  const unread = env.scopedFlags.filter(isUnreadFlag).length;

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="AI context"
        description={`Scope: ${env.scopeLabel}. Ask MarCom is simulated: a rule-based router, not a model.`}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {env.tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>

      <Tabs value={tab} onValueChange={openTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="sources">Sources</TabsTrigger>
          <TabsTrigger value="review">Output review{waiting > 0 ? ` (${waiting})` : ""}</TabsTrigger>
          <TabsTrigger value="flags">Confidence flags{unread > 0 ? ` (${unread} unread)` : ""}</TabsTrigger>
          <TabsTrigger value="access">Access</TabsTrigger>
        </TabsList>
        <TabsContent value="sources"><SourcesTab env={env} /></TabsContent>
        <TabsContent value="review"><ReviewTab env={env} onOpenSources={() => openTab("sources")} /></TabsContent>
        <TabsContent value="flags"><FlagsTab env={env} onOpenSources={() => openTab("sources")} /></TabsContent>
        <TabsContent value="access"><AccessTab env={env} /></TabsContent>
      </Tabs>
    </div>
  );
}

export default function AiContextPage() {
  return (
    <ErrorBoundary>
      <AiContextContent />
    </ErrorBoundary>
  );
}
