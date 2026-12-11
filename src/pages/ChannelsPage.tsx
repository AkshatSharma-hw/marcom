/**
 * M5.1 Channel Strategy and Mix Planning. Every rule lives in
 * `src/data/enterprise/channels.ts`; this page holds the URL state and hands each tab
 * its reads. The register is shared, so it opens without a brand; the other tabs need one.
 */

import type { ReactNode } from "react";
import { useSearchParams } from "react-router-dom";

import { BrandBar, NoBrandInScope } from "@/components/channels/shared";
import { ComparisonTab } from "@/components/channels/ComparisonTab";
import { LinesTab } from "@/components/channels/LinesTab";
import { PlannerTab } from "@/components/channels/PlannerTab";
import { RegisterTab } from "@/components/channels/RegisterTab";
import { SplitTab } from "@/components/channels/SplitTab";
import { TradeTab } from "@/components/channels/TradeTab";
import { useChannelsEnv } from "@/components/channels/useChannelsEnv";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { ExternalSourcesStrip } from "@/components/marcomm/ExternalData";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ROLE_NOTE } from "@/data/enterprise/channels";
import { TRADE_HOME_ROLES } from "@/data/enterprise/tradePlan";

const TABS = ["register", "planner", "lines", "split", "comparison", "trade"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

function ChannelsContent() {
  const [params, setParams] = useSearchParams();
  const env = useChannelsEnv(params.get("brand"));

  const rawTab = params.get("tab");
  /* CHAN-008: the Trade tab is the trade roles' own, and their page opens on it. */
  const allowed = (value: TabId) => value !== "trade" || env.showsTrade;
  const fallback: TabId = env.showsTrade && TRADE_HOME_ROLES.includes(env.role) ? "trade" : "register";
  const tab: TabId = isTab(rawTab) && allowed(rawTab) ? rawTab : fallback;

  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next, { replace: true });
  };
  const openTab = (next: string) => update("tab", next);

  const waiting = env.budgetRows.filter((r) => r.reserve === "Needs approver").length;
  /* CHAN-003: only the named approver is asked; everyone else reads who it waits on. */
  const waitingLabel = env.canApproveAboveLimit
    ? `${waiting} to approve`
    : `${waiting} waiting on ${env.approver?.name ?? "the CMO"}`;

  /* SC-04: without a held brand in scope, nothing below the bar renders. */
  const planTab = (children: ReactNode) =>
    env.brandId ? (
      <div className="space-y-3">
        <BrandBar env={env} onPick={(brandId) => update("brand", brandId)} />
        {children}
      </div>
    ) : (
      <NoBrandInScope env={env} onOpenRegister={() => openTab("register")} />
    );

  return (
    <div className="space-y-4 p-6">
      <PageHeader title="Channel strategy" description={`Scope: ${env.scopeLabel}`} />
      <ExternalSourcesStrip module="M5.1" />

      <Tabs value={tab} onValueChange={openTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="register">Register</TabsTrigger>
          <TabsTrigger value="planner">Mix planner</TabsTrigger>
          <TabsTrigger value="lines">Channel lines</TabsTrigger>
          <TabsTrigger value="split">Budget split{waiting > 0 ? ` (${waitingLabel})` : ""}</TabsTrigger>
          <TabsTrigger value="comparison">Mix comparison</TabsTrigger>
          {env.showsTrade && <TabsTrigger value="trade">Trade split</TabsTrigger>}
        </TabsList>
        <TabsContent value="register"><RegisterTab env={env} /></TabsContent>
        <TabsContent value="planner">{planTab(<PlannerTab key={env.brandId} env={env} onOpenTab={openTab} />)}</TabsContent>
        <TabsContent value="lines">{planTab(<LinesTab env={env} onOpenTab={openTab} />)}</TabsContent>
        <TabsContent value="split">{planTab(<SplitTab env={env} onOpenTab={openTab} />)}</TabsContent>
        <TabsContent value="comparison">{planTab(<ComparisonTab key={env.brandId} env={env} onOpenTab={openTab} />)}</TabsContent>
        {env.showsTrade && (
          <TabsContent value="trade"><TradeTab env={env} planId={params.get("plan")} onPick={(planId) => update("plan", planId)} /></TabsContent>
        )}
      </Tabs>

      <p className="text-xs text-muted-foreground">{ROLE_NOTE}</p>
    </div>
  );
}

export default function ChannelsPage() {
  return (
    <ErrorBoundary>
      <ChannelsContent />
    </ErrorBoundary>
  );
}
