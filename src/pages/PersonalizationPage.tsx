/**
 * M9.1 Real-Time Decisioning and Personalization. Every rule lives in
 * `src/data/enterprise/personalization.ts`; this page holds the tab in the URL and
 * hands each tab its reads. Nothing here calls out, so traffic is simulated.
 */

import { useSearchParams } from "react-router-dom";

import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { BanditTab } from "@/components/personalization/BanditTab";
import { GuardrailsTab } from "@/components/personalization/GuardrailsTab";
import { IntegrationTab } from "@/components/personalization/IntegrationTab";
import { LiftTab } from "@/components/personalization/LiftTab";
import { RulesTab } from "@/components/personalization/RulesTab";
import { SimulationTab } from "@/components/personalization/SimulationTab";
import { usePersonalizationEnv } from "@/components/personalization/usePersonalizationEnv";
import { VariantsTab } from "@/components/personalization/VariantsTab";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { variantHits } from "@/data/enterprise/personalization";

const TABS = ["rules", "simulation", "variants", "bandit", "lift", "guardrails", "integration"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function PersonalizationContent() {
  const env = usePersonalizationEnv();
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab");
  const tab: TabId = isTab(raw) ? raw : "rules";
  const open = (next: string) => {
    const updated = new URLSearchParams(params);
    updated.set("tab", next);
    setParams(updated, { replace: true });
  };
  const blocked = env.scopedVariants.filter((v) => variantHits(v, env.ctx).length > 0).length;

  return (
    <div className="space-y-4 p-6">
      <PageHeader title="Personalization" description={`Scope: ${env.scopeLabel}`} />
      <p data-page-info className="text-xs text-muted-foreground" data-testid="role-note">{env.roleText}</p>
      <ExternalSourcesStrip module="M9.1" />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {env.tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>

      <Tabs value={tab} onValueChange={open}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="rules">Decision rules</TabsTrigger>
          <TabsTrigger value="simulation">Simulation</TabsTrigger>
          <TabsTrigger value="variants">Variants</TabsTrigger>
          <TabsTrigger value="bandit">Bandit tests</TabsTrigger>
          <TabsTrigger value="lift">Lift report</TabsTrigger>
          <TabsTrigger value="guardrails">Guardrails{blocked > 0 ? ` (${blocked} blocked)` : ""}</TabsTrigger>
          <TabsTrigger value="integration">Integration</TabsTrigger>
        </TabsList>
        <TabsContent value="rules"><RulesTab env={env} /></TabsContent>
        <TabsContent value="simulation"><SimulationTab env={env} /></TabsContent>
        <TabsContent value="variants"><VariantsTab env={env} /></TabsContent>
        <TabsContent value="bandit"><BanditTab env={env} /></TabsContent>
        <TabsContent value="lift"><LiftTab env={env} /></TabsContent>
        <TabsContent value="guardrails"><GuardrailsTab env={env} /></TabsContent>
        <TabsContent value="integration"><IntegrationTab env={env} /></TabsContent>
      </Tabs>
    </div>
  );
}

export default function PersonalizationPage() {
  return (
    <ErrorBoundary>
      <PersonalizationContent />
    </ErrorBoundary>
  );
}
