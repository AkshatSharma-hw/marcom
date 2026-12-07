/**
 * X1 Data Governance, Privacy and Consent. Every rule lives in
 * `src/data/enterprise/privacy.ts`, and the consent rule itself in `customerData.ts`;
 * this page holds the URL state and hands each tab its reads. No live connector
 * exists, so a preference change, a request or a retention run writes a local record.
 */

import { useSearchParams } from "react-router-dom";

import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { AuditTab } from "@/components/privacy/AuditTab";
import { DsrDeadlineWatcher } from "@/components/privacy/DsrDeadlineWatcher";
import { EnforcementTab } from "@/components/privacy/EnforcementTab";
import { PreferenceTab } from "@/components/privacy/PreferenceTab";
import { RegisterTab } from "@/components/privacy/RegisterTab";
import { RequestsTab } from "@/components/privacy/RequestsTab";
import { RetentionTab } from "@/components/privacy/RetentionTab";
import { usePrivacyEnv } from "@/components/privacy/usePrivacyEnv";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requestTimer } from "@/data/enterprise/privacy";

const TABS = ["register", "preferences", "enforcement", "requests", "retention", "audit"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function PrivacyContent() {
  const env = usePrivacyEnv();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "register";

  const openTab = (next: string) => {
    const updated = new URLSearchParams(params);
    updated.set("tab", next);
    setParams(updated, { replace: true });
  };

  const overdue = env.scopedRequests.filter((r) => requestTimer(r, env.clock.nowMs).state === "Overdue").length;

  return (
    <div className="space-y-4 p-6">
      <DsrDeadlineWatcher nowMs={env.clock.nowMs} />
      <PageHeader className="privacy-no-print" title="Privacy & consent" description={`Scope: ${env.scopeLabel}`} />
      <ExternalSourcesStrip module="X1" className="privacy-no-print" />

      <div className="privacy-no-print grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {env.tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>

      <Tabs value={tab} onValueChange={openTab}>
        <TabsList className="privacy-no-print h-auto flex-wrap justify-start">
          <TabsTrigger value="register">Consent register</TabsTrigger>
          <TabsTrigger value="preferences">Preference centre</TabsTrigger>
          <TabsTrigger value="enforcement">Enforcement</TabsTrigger>
          <TabsTrigger value="requests">Requests{overdue > 0 ? ` (${overdue} overdue)` : ""}</TabsTrigger>
          <TabsTrigger value="retention">Retention</TabsTrigger>
          <TabsTrigger value="audit">Audit report</TabsTrigger>
        </TabsList>
        <TabsContent value="register"><RegisterTab env={env} /></TabsContent>
        <TabsContent value="preferences"><PreferenceTab env={env} /></TabsContent>
        <TabsContent value="enforcement"><EnforcementTab env={env} /></TabsContent>
        <TabsContent value="requests"><RequestsTab env={env} /></TabsContent>
        <TabsContent value="retention"><RetentionTab env={env} /></TabsContent>
        <TabsContent value="audit"><AuditTab env={env} /></TabsContent>
      </Tabs>
    </div>
  );
}

export default function PrivacyPage() {
  return (
    <ErrorBoundary>
      <PrivacyContent />
    </ErrorBoundary>
  );
}
