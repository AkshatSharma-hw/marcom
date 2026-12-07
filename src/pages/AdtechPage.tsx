/**
 * M7.3 AdTech and Programmatic Activation. Every rule lives in
 * `src/data/enterprise/adtech.ts`; this page holds the URL state and hands each tab
 * its reads. No ad platform or tracker exists, so delivery is simulated and labelled.
 */

import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import { AudienceTab } from "@/components/adtech/AudienceTab";
import { BidPanel } from "@/components/adtech/BidPanel";
import { BidTab } from "@/components/adtech/BidTab";
import { BudgetTab } from "@/components/adtech/BudgetTab";
import { ConversionTab } from "@/components/adtech/ConversionTab";
import { FeedsTab } from "@/components/adtech/FeedsTab";
import { InvoiceTab } from "@/components/adtech/InvoiceTab";
import { LineDialog } from "@/components/adtech/LineDialog";
import { MonitorTab } from "@/components/adtech/MonitorTab";
import { useAdtechEnv } from "@/components/adtech/useAdtechEnv";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ADTECH_ROLE_NOTE, adtechAgencyNote } from "@/data/enterprise/adtech";

const TABS = ["monitor", "budgets", "audiences", "bids", "conversions", "feeds", "invoices"] as const;
type TabId = (typeof TABS)[number];

/* Agencies see delivery and bids on assigned campaigns, and nothing brand-wide. */
const AGENCY_TABS: readonly TabId[] = ["monitor", "bids", "conversions"];

function AdtechContent() {
  const env = useAdtechEnv();
  const [params, setParams] = useSearchParams();
  const [settingUp, setSettingUp] = useState(false);

  const allowed = env.hidesBrandTabs ? AGENCY_TABS : TABS;
  const rawTab = params.get("tab") as TabId | null;
  const tab: TabId = rawTab && allowed.includes(rawTab) ? rawTab : "monitor";
  const controlsLine = env.scopedLines.find((l) => l.id === params.get("line"));

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };
  const openControls = (line: string) => update({ line });
  const offPace = env.tiles.find((t) => t.name === "Lines off pace")?.valueText ?? "0";
  const waiting = env.budgetList.filter((r) => r.pending).length;

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="AdTech & paid media"
        description={`Scope: ${env.scopeLabel}${env.agency ? `. Assigned campaigns only${env.agency.agencyName ? `, ${env.agency.agencyName}` : ""}` : ""}`}
      />
      <p data-page-info className="text-xs text-muted-foreground">
        {env.agency ? adtechAgencyNote(env.agency.agencyName) : ADTECH_ROLE_NOTE}
      </p>
      <ExternalSourcesStrip module="M7.3" />

      {/* Five across only where a tile still has room for its sub-figures. */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 min-[1700px]:grid-cols-5">
        {env.tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>

      <Tabs value={tab} onValueChange={(next) => update({ tab: next })}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="monitor">Daily monitor ({offPace} off pace)</TabsTrigger>
          {!env.hidesBrandTabs && <TabsTrigger value="budgets">Budget set-up{waiting > 0 ? ` (${waiting} waiting)` : ""}</TabsTrigger>}
          {!env.hidesBrandTabs && <TabsTrigger value="audiences">Audience sync</TabsTrigger>}
          <TabsTrigger value="bids">Bid and frequency</TabsTrigger>
          <TabsTrigger value="conversions">Conversion return</TabsTrigger>
          {!env.hidesBrandTabs && <TabsTrigger value="feeds">Product feeds</TabsTrigger>}
          {!env.hidesBrandTabs && <TabsTrigger value="invoices">Invoices</TabsTrigger>}
        </TabsList>
        <TabsContent value="monitor">
          <MonitorTab env={env} onOpenControls={openControls} onOpenBudgets={() => update({ tab: "budgets" })} />
        </TabsContent>
        <TabsContent value="budgets"><BudgetTab env={env} onSetUp={() => setSettingUp(true)} /></TabsContent>
        <TabsContent value="audiences"><AudienceTab env={env} /></TabsContent>
        <TabsContent value="bids"><BidTab env={env} onOpenControls={openControls} /></TabsContent>
        <TabsContent value="conversions"><ConversionTab env={env} /></TabsContent>
        <TabsContent value="feeds"><FeedsTab env={env} /></TabsContent>
        <TabsContent value="invoices"><InvoiceTab env={env} /></TabsContent>
      </Tabs>

      {settingUp && <LineDialog env={env} onClose={() => setSettingUp(false)} />}
      {controlsLine && (
        <BidPanel key={controlsLine.id} env={env} line={controlsLine} onClose={() => update({ line: null })} />
      )}
    </div>
  );
}

export default function AdtechPage() {
  return (
    <ErrorBoundary>
      <AdtechContent />
    </ErrorBoundary>
  );
}
