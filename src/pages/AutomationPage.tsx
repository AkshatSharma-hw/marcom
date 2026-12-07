/**
 * M7.2 Lifecycle and Marketing Automation. Every rule lives in
 * `src/data/enterprise/automation.ts`; this page holds the URL state and hands
 * each tab its reads. Nothing here reaches a real system: a trigger run, a
 * Salesforce response and a clock advance are all local and labelled simulated.
 */

import { ConfigHoldNote } from "@/components/approvals/ConfigHoldNote";
import { useSearchParams } from "react-router-dom";

import { RoutingTab } from "@/components/automation/RoutingTab";
import { SlaBreachWatcher } from "@/components/automation/SlaBreachWatcher";
import { SlaTab } from "@/components/automation/SlaTab";
import { StagesTab } from "@/components/automation/StagesTab";
import { MyPendingChanges } from "@/components/automation/MyPendingChanges";
import { TriggersTab } from "@/components/automation/TriggersTab";
import { useAutomationEnv } from "@/components/automation/useAutomationEnv";
import { VelocityTab } from "@/components/automation/VelocityTab";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const TABS = ["triggers", "routing", "sla", "stages", "velocity"] as const;
type TabId = (typeof TABS)[number];
/* AUTO-001: a consumer lifecycle has no lead routing, sales SLA or pipeline velocity. */
const CONSUMER_TABS: readonly TabId[] = ["triggers", "stages"];

const isTab = (value: string | null, tabs: readonly TabId[]): value is TabId => tabs.includes(value as TabId);

function AutomationContent() {
  const env = useAutomationEnv();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get("tab");
  const tabs = env.consumerLifecycle ? CONSUMER_TABS : TABS;
  const tab: TabId = isTab(rawTab, tabs) ? rawTab : "triggers";

  const openTab = (next: string) => {
    const updated = new URLSearchParams(params);
    updated.set("tab", next);
    setParams(updated, { replace: true });
  };

  const breached = env.scopedSlaRows.filter((r) => r.status.state === "Breached").length;

  return (
    <div className="space-y-4 p-6">
      <SlaBreachWatcher env={env} />
      <PageHeader title="Lifecycle automation" description={`Scope: ${env.scopeLabel}`} />
      <ConfigHoldNote area="Automation" />
      <MyPendingChanges env={env} />
      <ExternalSourcesStrip module="M7.2" />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="automation-tiles">
        {env.tiles.map((view) => <GovernedKpiTile key={view.name} {...view} />)}
      </div>

      <Tabs value={tab} onValueChange={openTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="triggers">Triggers ({env.scopedTriggers.length})</TabsTrigger>
          {!env.consumerLifecycle && <TabsTrigger value="routing">Lead routing</TabsTrigger>}
          {!env.consumerLifecycle && <TabsTrigger value="sla">SLA{breached > 0 ? ` (${breached} breached)` : ""}</TabsTrigger>}
          <TabsTrigger value="stages">Lifecycle stages</TabsTrigger>
          {!env.consumerLifecycle && <TabsTrigger value="velocity">Velocity</TabsTrigger>}
        </TabsList>
        <TabsContent value="triggers"><TriggersTab env={env} /></TabsContent>
        {!env.consumerLifecycle && <TabsContent value="routing"><RoutingTab env={env} onOpenTab={openTab} /></TabsContent>}
        {!env.consumerLifecycle && <TabsContent value="sla"><SlaTab env={env} onOpenTab={openTab} /></TabsContent>}
        <TabsContent value="stages"><StagesTab env={env} onOpenTab={openTab} /></TabsContent>
        {!env.consumerLifecycle && <TabsContent value="velocity"><VelocityTab env={env} onOpenTab={openTab} /></TabsContent>}
      </Tabs>
    </div>
  );
}

export default function AutomationPage() {
  return (
    <ErrorBoundary>
      <AutomationContent />
    </ErrorBoundary>
  );
}
