/**
 * M2.2 Customer Data Infrastructure and CDP. Every rule lives in
 * `src/data/enterprise/customers.ts`; this page holds the URL state and the
 * module header. One identity graph sits behind every tab, with consent and
 * persona held per brand.
 */

import { ConfigHoldNote } from "@/components/approvals/ConfigHoldNote";
import { useParams, useSearchParams } from "react-router-dom";
import { Plug, ShieldCheck, TriangleAlert, Users, UsersRound } from "lucide-react";

import { ActivationTab } from "@/components/customers/ActivationTab";
import { AudiencesTab } from "@/components/customers/AudiencesTab";
import { IdentityTab } from "@/components/customers/IdentityTab";
import { ProfileDetail } from "@/components/customers/ProfileDetail";
import { ProfilesTab } from "@/components/customers/ProfilesTab";
import { QualityTab } from "@/components/customers/QualityTab";
import { SourcesTab } from "@/components/customers/SourcesTab";
import { useCustomersEnv } from "@/components/customers/useCustomersEnv";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader, RoleHomeSlot } from "@/components/marcomm/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { failedSources, headerTone, profileRows } from "@/data/enterprise/customers";
import { fmtStamp, plural } from "@/lib/format";
import { cn } from "@/lib/utils";

/** CUST-003: only configuration waits for a VP; a merge reversal applies when it is confirmed. */
const CUSTOMER_HOLD_NOTE = "Trigger, audience and mapping changes wait for a VP's approval. Merge reversals apply at once.";

const TABS = ["sources", "identity", "profiles", "audiences", "activation", "quality"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function CustomersContent() {
  const env = useCustomersEnv();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "sources";

  const openTab = (next: string) => {
    const updated = new URLSearchParams(params);
    updated.set("tab", next);
    setParams(updated, { replace: true });
  };

  const tone = headerTone(env.scopedSources);
  const failed = failedSources(env.scopedSources);

  /* The headline row reads the same lists the tabs under it do, so each figure
     agrees with the "x of y" line of its own tab and follows the scope switcher. */
  const healthy = env.scopedSources.filter((s) => s.status === "Healthy").length;
  const delayed = env.scopedSources.filter((s) => s.status === "Delayed").length;
  const profileCount = profileRows(env.scoped.individuals, env.scoped.relationships, env.accounts).length;
  const activeAudiences = env.scopedAudiences.filter((a) => a.status === "Active").length;
  const openIncidents = env.incidents.records.filter((i) => i.status === "Open").length;

  return (
    <div className="space-y-4 p-6">
      <div
        data-testid="customers-header"
        data-tone={tone}
        className={cn("rounded-lg", tone === "amber" && "border border-warning/40 bg-warning/10 p-3")}
      >
        <PageHeader title="Customer data" description={`Scope: ${env.scopeLabel}`} home={false} />
        <ConfigHoldNote area="Customer data" text={CUSTOMER_HOLD_NOTE} />
        {failed.map((source) => (
          <p key={source.id} className="mt-1 flex items-start gap-1.5 text-sm text-warning" data-testid="failed-source">
            <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {source.name} failed. Last successful sync {fmtStamp(source.lastSuccessAt)} UTC. Waiting on {source.ownerStakeholderId ? env.personName(source.ownerStakeholderId) : "an owner"}.
          </p>
        ))}
      </div>
      {!id && <RoleHomeSlot />}
      <ExternalSourcesStrip module="M2.2" />

      {id ? (
        <ProfileDetail env={env} id={id} />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="customers-headline">
            <KpiTile
              label="Healthy sources"
              value={`${healthy} / ${env.scopedSources.length}`}
              tone={tone === "amber" ? "warning" : "neutral"}
              alert={tone === "amber"}
              icon={<Plug />}
              sub={
                env.scopedSources.length === 0
                  ? "No source feeds this scope"
                  : `${failed.length} failed · ${delayed} delayed · feeding this scope`
              }
            />
            <KpiTile
              label="Unified profiles"
              value={profileCount}
              icon={<Users />}
              sub={`In scope · ${plural(env.scoped.relationships.length, "brand relationship")} across ${plural(env.brandIds.length, "brand")}`}
            />
            <KpiTile
              label="Active audiences"
              value={activeAudiences}
              icon={<UsersRound />}
              sub={`of ${env.scopedAudiences.length} saved in scope · minimum size ${env.minimum}`}
            />
            <KpiTile
              label="Open quality incidents"
              value={openIncidents}
              tone={openIncidents > 0 ? "destructive" : "neutral"}
              icon={<ShieldCheck />}
              sub={`of ${env.incidents.records.length} recorded · read on the whole graph`}
            />
          </div>
          <Tabs value={tab} onValueChange={openTab}>
            <TabsList className="h-auto flex-wrap justify-start">
              <TabsTrigger value="sources">Sources</TabsTrigger>
              <TabsTrigger value="identity">Identity</TabsTrigger>
              <TabsTrigger value="profiles">Profiles</TabsTrigger>
              <TabsTrigger value="audiences">Audiences</TabsTrigger>
              <TabsTrigger value="activation">Activation</TabsTrigger>
              <TabsTrigger value="quality">Data quality</TabsTrigger>
            </TabsList>
            <TabsContent value="sources"><SourcesTab env={env} /></TabsContent>
            <TabsContent value="identity"><IdentityTab env={env} /></TabsContent>
            <TabsContent value="profiles"><ProfilesTab env={env} /></TabsContent>
            <TabsContent value="audiences"><AudiencesTab env={env} /></TabsContent>
            <TabsContent value="activation"><ActivationTab env={env} /></TabsContent>
            <TabsContent value="quality"><QualityTab env={env} /></TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}

export default function CustomersPage() {
  return (
    <ErrorBoundary>
      <CustomersContent />
    </ErrorBoundary>
  );
}
