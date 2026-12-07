/**
 * M6.2 Content Management and Headless DXP. Every rule lives in
 * `src/data/enterprise/dxp.ts`; this page holds the URL state and hands each tab
 * its reads. The content studio at /content stays as it is and links back here.
 */

import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { DeliveryTab } from "@/components/dxp/DeliveryTab";
import { EntriesTab } from "@/components/dxp/EntriesTab";
import { EntryEditor } from "@/components/dxp/EntryEditor";
import { ModelsTab } from "@/components/dxp/ModelsTab";
import { NewEntryDialog } from "@/components/dxp/NewEntryDialog";
import { SeoTab } from "@/components/dxp/SeoTab";
import { useDxpEnv, type DxpActions } from "@/components/dxp/useDxpEnv";
import { WorkflowTab } from "@/components/dxp/WorkflowTab";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { modelReading, roleNote } from "@/data/enterprise/dxp";

const TABS = ["entries", "models", "workflow", "delivery", "seo"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function DxpContent() {
  const env = useDxpEnv();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);

  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "entries";
  const entryParam = params.get("entry");
  /* Scope still applies to a link: an entry out of scope is not shown. */
  const entry = env.scopedEntries.find((e) => e.id === entryParam);

  const actions = useMemo<DxpActions>(
    () => ({
      openEntry: (entryId) => setParams({ tab: "entries", entry: entryId }, { replace: true }),
      openTab: (next) => setParams({ tab: next }, { replace: true }),
      newEntry: () => setCreating(true),
    }),
    [setParams],
  );

  return (
    <div className="space-y-4 p-6">
      <PageHeader title="Headless content" description={`Scope: ${env.scopeLabel}`} />
      <div data-page-info className="space-y-0.5 text-xs text-muted-foreground">
        <p data-testid="model-reading">{modelReading(env.scopeBrandId ? env.modelOf(env.scopeBrandId) : null, env.companyModels)}</p>
        <p data-testid="role-note">{roleNote(env.role, env.noteContext)}</p>
      </div>
      <ExternalSourcesStrip module="M6.2" />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {env.tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>

      <Tabs value={tab} onValueChange={actions.openTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="entries">Entries ({env.scopedEntries.length})</TabsTrigger>
          <TabsTrigger value="models">Content models</TabsTrigger>
          <TabsTrigger value="workflow">Workflow</TabsTrigger>
          <TabsTrigger value="delivery">Delivery{env.failures.length > 0 ? ` (${env.failures.length} failed)` : ""}</TabsTrigger>
          <TabsTrigger value="seo">SEO and performance</TabsTrigger>
        </TabsList>
        <TabsContent value="entries">
          {entry ? (
            <EntryEditor key={entry.id} env={env} entry={entry} onBack={() => actions.openTab("entries")} />
          ) : (
            <EntriesTab env={env} actions={actions} />
          )}
        </TabsContent>
        <TabsContent value="models"><ModelsTab env={env} /></TabsContent>
        <TabsContent value="workflow"><WorkflowTab env={env} actions={actions} /></TabsContent>
        <TabsContent value="delivery"><DeliveryTab env={env} actions={actions} /></TabsContent>
        <TabsContent value="seo"><SeoTab env={env} actions={actions} /></TabsContent>
      </Tabs>

      {creating && (
        <NewEntryDialog
          env={env}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            actions.openEntry(id);
          }}
        />
      )}
    </div>
  );
}

export default function DxpPage() {
  return (
    <ErrorBoundary>
      <DxpContent />
    </ErrorBoundary>
  );
}
