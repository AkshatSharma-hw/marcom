/**
 * X7 Integrations and data connectors. Every rule lives in
 * `src/data/enterprise/integrations.ts`; this page holds the URL state and hands
 * each tab its reads. `?connector=<id>` opens a connector, which is where a failure
 * alert lands. No live connector exists, so everything here writes local records.
 */

import { ConfigHoldNote } from "@/components/approvals/ConfigHoldNote";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import { ChangeDialog } from "@/components/integrations/ChangeDialog";
import { ChangesTab } from "@/components/integrations/ChangesTab";
import { IncomingTab } from "@/components/integrations/IncomingTab";
import { MappingTab } from "@/components/integrations/MappingTab";
import { MonitoringTab } from "@/components/integrations/MonitoringTab";
import { RegistryTab } from "@/components/integrations/RegistryTab";
import { ReplayTab } from "@/components/integrations/ReplayTab";
import { ScheduleChangeDialog } from "@/components/integrations/ScheduleChangeDialog";
import { useIntegrationsEnv } from "@/components/integrations/useIntegrationsEnv";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { SimulatedChip } from "@/components/programs/shared";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { roleNote } from "@/data/enterprise/integrations";

const TABS = ["registry", "mapping", "monitoring", "replay", "changes", "incoming"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function IntegrationsContent() {
  const env = useIntegrationsEnv();
  const [params, setParams] = useSearchParams();
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [proposing, setProposing] = useState<string | null>(null);

  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "registry";
  const connectorId = params.get("connector");
  const picked = env.scoped.find((c) => c.id === connectorId);
  const hidden = connectorId !== null && !picked ? env.connectors.records.find((c) => c.id === connectorId) : undefined;
  const focused = picked ?? env.scoped[0];
  const change = env.changes.records.find((c) => c.id === reviewing);
  const waiting = env.scopedChanges.filter((c) => c.status === "Pending approval").length;
  const failed = env.scoped.filter((c) => c.status === "Failed").length;

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };
  const openTab = (next: string) => update({ tab: next });
  const pick = (id: string) => update({ connector: id });

  return (
    <div className="space-y-4 p-6">
      <PageHeader title="Integrations" description={`Scope: ${env.scopeLabel}`} />
      <ConfigHoldNote area="Integrations" />

      <div data-page-info className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <SimulatedChip />
        <span>No live connector exists. Runs, retries, replays and deployments write local records only.</span>
      </div>
      <p data-page-info className="text-xs text-muted-foreground">{roleNote(env.role)}</p>
      <ExternalSourcesStrip module="X7" />
      {(env.scope.businessUnitId || env.scope.regionId) && (
        <p className="text-xs text-muted-foreground">Connectors are held per brand, so the business unit and region filters do not narrow this page.</p>
      )}
      {hidden && (
        <p data-testid="connector-out-of-scope" className="text-sm text-muted-foreground">
          {hidden.name} does not cover the active brand, so it is not shown. Widen the scope to open it.
        </p>
      )}

      <Tabs value={tab} onValueChange={openTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="registry">Registry{failed > 0 ? ` (${failed} failed)` : ""}</TabsTrigger>
          <TabsTrigger value="mapping">Field mapping</TabsTrigger>
          <TabsTrigger value="monitoring">Monitoring</TabsTrigger>
          <TabsTrigger value="replay">Retry and replay</TabsTrigger>
          <TabsTrigger value="changes">Change control{waiting > 0 ? ` (${waiting} waiting)` : ""}</TabsTrigger>
          <TabsTrigger value="incoming">Incoming data</TabsTrigger>
        </TabsList>
        <TabsContent value="registry">
          <RegistryTab
            env={env}
            picked={picked}
            onOpen={pick}
            onClose={() => update({ connector: null })}
            onOpenTab={openTab}
            onProposeSchedule={setProposing}
          />
        </TabsContent>
        <TabsContent value="mapping"><MappingTab env={env} connector={focused} onPick={pick} onOpenTab={openTab} /></TabsContent>
        <TabsContent value="monitoring"><MonitoringTab env={env} connector={focused} onPick={pick} onOpenTab={openTab} /></TabsContent>
        <TabsContent value="replay"><ReplayTab env={env} connector={focused} onPick={pick} onOpenTab={openTab} /></TabsContent>
        <TabsContent value="changes"><ChangesTab env={env} onReview={setReviewing} onProposeSchedule={setProposing} /></TabsContent>
        <TabsContent value="incoming"><IncomingTab env={env} /></TabsContent>
      </Tabs>

      {change && <ChangeDialog key={change.id} env={env} change={change} onClose={() => setReviewing(null)} />}
      {proposing !== null && <ScheduleChangeDialog env={env} connectorId={proposing} onClose={() => setProposing(null)} />}
    </div>
  );
}

export default function IntegrationsPage() {
  return (
    <ErrorBoundary>
      <IntegrationsContent />
    </ErrorBoundary>
  );
}
