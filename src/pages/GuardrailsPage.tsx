/**
 * M4.2 Brand Guardrails and Brand Health. Every rule lives in
 * `src/data/enterprise/guardrails.ts`, `guardrailRequests.ts` and
 * `guardrailsHealth.ts`; this page holds the URL state and hands each tab its
 * reads. Tone and policy stay in the rulebook, which this page links to.
 */

import { Link, useSearchParams } from "react-router-dom";

import { BrandHealthTile } from "@/components/guardrails/BrandHealthTile";
import { AssetCheckTab } from "@/components/guardrails/AssetCheckTab";
import { ClaimsTab } from "@/components/guardrails/ClaimsTab";
import { IndexTab } from "@/components/guardrails/IndexTab";
import { RulesTab } from "@/components/guardrails/RulesTab";
import { TrackerTab } from "@/components/guardrails/TrackerTab";
import { useGuardrailsEnv } from "@/components/guardrails/useGuardrailsEnv";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { roleNote } from "@/data/enterprise/guardrails";
import { canReachPath } from "@/lib/rbac";

const TABS = ["rules", "claims", "assets", "tracker", "index"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function GuardrailsContent() {
  const env = useGuardrailsEnv();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "rules";

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };

  const waiting = env.scopedRequests.filter((r) => r.status === "In review").length;

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Guardrails & brand health"
        description={`Scope: ${env.scopeLabel}`}
        actions={
          canReachPath(env.role, "/rulebook") ? (
            <Button asChild variant="outline" size="sm"><Link to="/rulebook">Tone and policy in the rulebook</Link></Button>
          ) : undefined
        }
      />
      <p data-page-info className="text-xs text-muted-foreground" data-testid="role-note">{roleNote(env.role)}</p>
      <ExternalSourcesStrip module="M4.2" />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <BrandHealthTile />
        {env.tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>

      <Tabs value={tab} onValueChange={(next) => update({ tab: next })}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="rules">Rules</TabsTrigger>
          <TabsTrigger value="claims">Claim library{waiting > 0 ? ` (${waiting} in review)` : ""}</TabsTrigger>
          <TabsTrigger value="assets">Asset check</TabsTrigger>
          <TabsTrigger value="tracker">Brand health tracker</TabsTrigger>
          <TabsTrigger value="index">Brand health index</TabsTrigger>
        </TabsList>
        <TabsContent value="rules">
          <RulesTab env={env} assetLink={(asset) => `/guardrails?tab=assets&asset=${asset}`} />
        </TabsContent>
        <TabsContent value="claims"><ClaimsTab env={env} /></TabsContent>
        <TabsContent value="assets">
          <AssetCheckTab env={env} assetId={params.get("asset")} onOpen={(asset) => update({ asset })} />
        </TabsContent>
        <TabsContent value="tracker">
          <TrackerTab env={env} studyId={params.get("study")} onPick={(study) => update({ study })} />
        </TabsContent>
        <TabsContent value="index"><IndexTab env={env} /></TabsContent>
      </Tabs>
    </div>
  );
}

export default function GuardrailsPage() {
  return (
    <ErrorBoundary>
      <GuardrailsContent />
    </ErrorBoundary>
  );
}
