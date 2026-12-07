/**
 * M5.3 Channel Connectors. Every rule lives in `src/data/enterprise/connectors.ts`; this
 * page holds the URL state and hands each tab its reads. X7 at /integrations stays the
 * platform registry, so this page links to it rather than repeating it.
 */

import { Link, useSearchParams } from "react-router-dom";

import { ChannelViewTab, DEFAULT_MODEL } from "@/components/connectors/ChannelViewTab";
import { CodesTab } from "@/components/connectors/CodesTab";
import { ImportTab } from "@/components/connectors/ImportTab";
import { RetailTab } from "@/components/connectors/RetailTab";
import { SetupTab } from "@/components/connectors/SetupTab";
import { NoBrandInScope } from "@/components/connectors/shared";
import { useConnectorsEnv } from "@/components/connectors/useConnectorsEnv";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CURRENT_MIX_PERIOD, MIX_PERIODS } from "@/data/enterprise/channels";
import { ROLE_NOTE, outsideWindowUses } from "@/data/enterprise/connectors";
import { canSeeNav } from "@/lib/rbac";
import { ATTRIBUTION_MODELS, type AttributionModelKey } from "@/services/attribution";

const TABS = ["setup", "codes", "import", "retail", "channels"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function ConnectorsContent() {
  const [params, setParams] = useSearchParams();
  const env = useConnectorsEnv(params.get("brand"));

  /* An agency comes here to upload, so that is where it lands. */
  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : env.agency ? "import" : "setup";
  const rawPeriod = params.get("period");
  const periodId = MIX_PERIODS.find((p) => p.id === rawPeriod)?.id ?? CURRENT_MIX_PERIOD.id;
  const rawModel = params.get("model");
  const modelKey: AttributionModelKey = ATTRIBUTION_MODELS.find((m) => m.key === rawModel)?.key ?? DEFAULT_MODEL;

  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const rejected = env.visibleResults.filter((r) => r.status === "Rejected").length;
  const unmatched = env.visibleRetailRows.filter((r) => !r.campaignId).length;
  const flagged = env.visibleCodes.filter((c) => outsideWindowUses(c, env.campaignOf(c.campaignId)).length > 0).length;
  const count = (value: number) => (value > 0 ? ` (${value})` : "");

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Channel connectors"
        description={`Scope: ${env.scopeLabel}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SimulatedChip>All feeds simulated</SimulatedChip>
            {canSeeNav(env.role, "integrations") && (
              <Button asChild variant="outline" size="sm"><Link to="/integrations">Platform connectors</Link></Button>
            )}
          </div>
        }
      />
      <ExternalSourcesStrip module="M5.3" />

      {env.brandId ? (
        <Tabs value={tab} onValueChange={(next) => update("tab", next)}>
          <TabsList className="h-auto flex-wrap justify-start">
            <TabsTrigger value="setup">Connector setup</TabsTrigger>
            <TabsTrigger value="codes">Codes and links{count(flagged)}</TabsTrigger>
            <TabsTrigger value="import">Results import{count(rejected)}</TabsTrigger>
            <TabsTrigger value="retail">Retail media feed{count(unmatched)}</TabsTrigger>
            <TabsTrigger value="channels">Channel view</TabsTrigger>
          </TabsList>
          <TabsContent value="setup"><SetupTab env={env} /></TabsContent>
          <TabsContent value="codes"><CodesTab env={env} /></TabsContent>
          <TabsContent value="import"><ImportTab env={env} /></TabsContent>
          <TabsContent value="retail"><RetailTab env={env} /></TabsContent>
          <TabsContent value="channels">
            <ChannelViewTab
              env={env}
              channelId={params.get("channel") ?? ""}
              periodId={periodId}
              modelKey={modelKey}
              onOpen={(channelId) => update("channel", channelId)}
              onParam={update}
            />
          </TabsContent>
        </Tabs>
      ) : (
        <NoBrandInScope env={env} />
      )}

      <p className="text-xs text-muted-foreground">{ROLE_NOTE}</p>
    </div>
  );
}

export default function ConnectorsPage() {
  return (
    <ErrorBoundary>
      <ConnectorsContent />
    </ErrorBoundary>
  );
}
