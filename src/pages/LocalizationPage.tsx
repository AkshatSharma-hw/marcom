/**
 * M6.4 Localization and Translation. Every rule lives in
 * `src/data/enterprise/localization.ts`; this page holds the URL state and hands each
 * tab its reads. The Request localization action on Content detail stays as it is.
 */

import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { DeliveryTab } from "@/components/localization/DeliveryTab";
import { EditorTab } from "@/components/localization/EditorTab";
import { GlossaryTab } from "@/components/localization/GlossaryTab";
import { RequestDialog } from "@/components/localization/RequestDialog";
import { RequestsTab } from "@/components/localization/RequestsTab";
import { ReviewersTab } from "@/components/localization/ReviewersTab";
import { ReviewTab } from "@/components/localization/ReviewTab";
import { StatusTab } from "@/components/localization/StatusTab";
import { useLocalizationEnv, type LocalizationActions } from "@/components/localization/useLocalizationEnv";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { glossaryReading, localizationRoleNote } from "@/data/enterprise/localization";

const TABS = ["requests", "editor", "review", "status", "delivery", "glossary", "reviewers"] as const;
type TabId = (typeof TABS)[number];

/* A vendor sees its assigned work, so local review and the reviewer map are not for it. */
const VENDOR_HIDDEN: readonly TabId[] = ["review", "reviewers"];

function LocalizationContent() {
  const env = useLocalizationEnv();
  const [params, setParams] = useSearchParams();
  const [requesting, setRequesting] = useState<{ entryId?: string } | null>(null);

  const rawTab = params.get("tab") as TabId | null;
  const open = (id: TabId): boolean => !(env.isVendor && VENDOR_HIDDEN.includes(id));
  const tab: TabId = rawTab && TABS.includes(rawTab) && open(rawTab) ? rawTab : "requests";
  const taskId = params.get("task");
  const reviewCount = env.visibleTasks.filter((t) => t.status === "In review").length;

  const actions = useMemo<LocalizationActions>(
    () => ({
      /* The open task follows you, so the editor, review and delivery read as one piece of work. */
      openTab: (next) =>
        setParams((current) => {
          const task = current.get("task");
          return task ? { tab: next, task } : { tab: next };
        }, { replace: true }),
      openTask: (next, id) => setParams({ tab: next, task: id }, { replace: true }),
      newRequest: (entryId) => setRequesting({ entryId }),
    }),
    [setParams],
  );

  return (
    <div className="space-y-4 p-6">
      <PageHeader title="Localization" description={`Scope: ${env.scopeLabel}`} />
      <div data-page-info className="space-y-0.5 text-xs text-muted-foreground">
        <p data-testid="model-reading">{glossaryReading(env.scopeBrandId ? env.modelOf(env.scopeBrandId) : null, env.companyModels)}</p>
        <p data-testid="role-note">{localizationRoleNote(env.role, env.noteContext)}</p>
      </div>
      <ExternalSourcesStrip module="M6.4" />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {env.tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>

      <Tabs value={tab} onValueChange={actions.openTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="requests">Requests ({env.visibleTasks.length})</TabsTrigger>
          <TabsTrigger value="editor">Editor</TabsTrigger>
          {open("review") && <TabsTrigger value="review">Local review{reviewCount > 0 ? ` (${reviewCount})` : ""}</TabsTrigger>}
          <TabsTrigger value="status">Market status</TabsTrigger>
          <TabsTrigger value="delivery">Delivery{env.failures.length > 0 ? ` (${env.failures.length} failed)` : ""}</TabsTrigger>
          <TabsTrigger value="glossary">Glossary and tone</TabsTrigger>
          {open("reviewers") && <TabsTrigger value="reviewers">Reviewer map</TabsTrigger>}
        </TabsList>
        <TabsContent value="requests"><RequestsTab env={env} actions={actions} /></TabsContent>
        <TabsContent value="editor"><EditorTab env={env} actions={actions} taskId={taskId} /></TabsContent>
        <TabsContent value="review"><ReviewTab env={env} actions={actions} taskId={taskId} /></TabsContent>
        <TabsContent value="status"><StatusTab env={env} actions={actions} /></TabsContent>
        <TabsContent value="delivery"><DeliveryTab env={env} actions={actions} taskId={taskId} /></TabsContent>
        <TabsContent value="glossary"><GlossaryTab env={env} /></TabsContent>
        <TabsContent value="reviewers"><ReviewersTab env={env} /></TabsContent>
      </Tabs>

      {requesting && <RequestDialog env={env} entryId={requesting.entryId} onClose={() => setRequesting(null)} />}
    </div>
  );
}

export default function LocalizationPage() {
  return (
    <ErrorBoundary>
      <LocalizationContent />
    </ErrorBoundary>
  );
}
