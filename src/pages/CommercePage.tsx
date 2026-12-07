/**
 * M7.5 Commerce and Retail Sales Connectors. Every rule lives in
 * `src/data/enterprise/commerce.ts`; this page holds the URL state and hands each tab
 * its reads. X7 at /integrations stays the connector registry and M5.3 at /connectors
 * holds channel results, so this page links to both rather than repeating them.
 */

import { useSearchParams } from "react-router-dom";

import { CatalogueTab } from "@/components/commerce/CatalogueTab";
import { EventsTab } from "@/components/commerce/EventsTab";
import { FeedsTab } from "@/components/commerce/FeedsTab";
import { OrdersTab } from "@/components/commerce/OrdersTab";
import { ReconciliationTab } from "@/components/commerce/ReconciliationTab";
import { ScopeEmpty } from "@/components/commerce/shared";
import { useCommerceEnv } from "@/components/commerce/useCommerceEnv";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { SimulatedChip } from "@/components/programs/shared";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ROLE_NOTE, commerceTabs, type CommerceTab } from "@/data/enterprise/commerce";

function CommerceContent() {
  const env = useCommerceEnv();
  const [params, setParams] = useSearchParams();

  /* An Executive who follows a link to another tab lands on reconciliation. */
  const allowed = commerceTabs(env.role);
  const rawTab = params.get("tab") as CommerceTab | null;
  const tab: CommerceTab = rawTab && allowed.includes(rawTab) ? rawTab : allowed[0];

  const openTab = (next: string) => {
    const updated = new URLSearchParams(params);
    updated.set("tab", next);
    setParams(updated, { replace: true });
  };

  const count = (value: number, word: string) => (value > 0 ? ` (${value} ${word})` : "");
  const { consumer, partner } = env.view;
  const labels: Record<CommerceTab, string> = {
    feeds: `Connector status${count(env.failed.length, "failed")}`,
    catalogue: `Product feeds${count(env.excluded.length, "excluded")}`,
    reconciliation: `Reconciliation${count(env.flagged.length, "flagged")}`,
    events: `${consumer ? "Checkout events" : "Partner order events"}${count(env.unmapped.length, "unmapped")}`,
    orders: consumer && partner ? "Orders" : consumer ? "Purchase history" : "Partner orders",
  };

  return (
    <div className="space-y-4 p-6">
      <PageHeader title="Commerce connectors" description={`Scope: ${env.scopeLabel}`} />

      <div data-page-info className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <SimulatedChip />
        <span>No live storefront, retailer or ad platform is connected. Syncs, retries and feeds write local records only.</span>
      </div>
      <p data-page-info className="text-xs text-muted-foreground">{ROLE_NOTE}</p>
      <ExternalSourcesStrip module="M7.5" />
      {env.scope.regionId && (
        <p className="text-xs text-muted-foreground">Catalogues and events are held per brand, so the region filter narrows feeds, sales and orders only.</p>
      )}

      {env.brandIds.length === 0 ? (
        <ScopeEmpty title="No brand of yours is in this scope. Feeds, sales and orders show only for brands you are assigned." />
      ) : (
        <Tabs value={tab} onValueChange={openTab}>
          <TabsList className="h-auto flex-wrap justify-start">
            {allowed.map((id) => <TabsTrigger key={id} value={id}>{labels[id]}</TabsTrigger>)}
          </TabsList>
          <TabsContent value="feeds"><FeedsTab env={env} /></TabsContent>
          <TabsContent value="catalogue"><CatalogueTab env={env} /></TabsContent>
          <TabsContent value="reconciliation"><ReconciliationTab env={env} /></TabsContent>
          <TabsContent value="events"><EventsTab env={env} /></TabsContent>
          <TabsContent value="orders"><OrdersTab env={env} /></TabsContent>
        </Tabs>
      )}
    </div>
  );
}

export default function CommercePage() {
  return (
    <ErrorBoundary>
      <CommerceContent />
    </ErrorBoundary>
  );
}
