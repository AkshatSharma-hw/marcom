/**
 * X3 Workflow, Approvals, and Governance. Every rule lives in
 * `src/data/enterprise/approvalGov.ts`; this page holds the URL state and hands each
 * tab its reads. Decisions go through `useApprovalDecisions`, the one path the inbox
 * and the record page use, so no surface here is a way around it.
 */

import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";

import { ChainsTab } from "@/components/approvalgov/ChainsTab";
import { ClassificationTab } from "@/components/approvalgov/ClassificationTab";
import { FastTrackTab } from "@/components/approvalgov/FastTrackTab";
import { FullReviewTab } from "@/components/approvalgov/FullReviewTab";
import { MetricsTab } from "@/components/approvalgov/MetricsTab";
import { QueueTab } from "@/components/approvalgov/QueueTab";
import { RaiseDialog } from "@/components/approvalgov/RaiseDialog";
import { RecordTab } from "@/components/approvalgov/RecordTab";
import { DecisionDialog, SimulatedClockChip } from "@/components/approvalgov/shared";
import { useApprovalGovEnv, type ApprovalGovEnv } from "@/components/approvalgov/useApprovalGovEnv";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CLOCK_REFUSAL, GOV_ROLE_NOTE, canSubmit, type QueueRow, type StepDecision } from "@/data/enterprise/approvalGov";
import { fmtStamp } from "@/lib/format";

const TABS = ["queue", "risk", "fast-track", "full-review", "records", "metrics", "chains"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

/**
 * The clock sample windows and deadlines run on. AGOV-001: it is shared, so moving it
 * escalates approvals for everyone; only the Platform Admin does, from Administration.
 */
function GovClockLine({ env }: { env: ApprovalGovEnv }) {
  return (
    <div role="group" aria-label="Approval clock" className="flex flex-wrap items-center gap-2 rounded-md border p-2" data-testid="gov-clock">
      <SimulatedClockChip offsetHours={env.gov.offsetHours} />
      <span className="text-xs text-muted-foreground">
        It reads {fmtStamp(env.gov.nowIso)} UTC. Sample windows, reminders and deadlines run on this clock. {CLOCK_REFUSAL}
      </span>
    </div>
  );
}

function ApprovalGovContent() {
  const env = useApprovalGovEnv();
  const [params, setParams] = useSearchParams();
  const [picked, setPicked] = useState<{ row: QueueRow; status: StepDecision } | null>(null);
  const [raising, setRaising] = useState(false);

  const rawTab = params.get("tab");
  const tab: TabId = isTab(rawTab) ? rawTab : "queue";
  const raiseParam = params.get("raise");

  const openTab = (next: string) => {
    const nextParams = new URLSearchParams(params);
    nextParams.set("tab", next);
    setParams(nextParams, { replace: true });
  };

  const closeRaise = () => {
    setRaising(false);
    if (raiseParam) {
      const nextParams = new URLSearchParams(params);
      nextParams.delete("raise");
      setParams(nextParams, { replace: true });
    }
  };

  const onDecide = (row: QueueRow, status: StepDecision) => setPicked({ row, status });
  const submitter = canSubmit(env.role);
  /* XC-020: only a submitter is offered a raise, empty states included; a reader sees none. */
  const onRaise = submitter ? () => setRaising(true) : undefined;
  const openQueue = () => openTab("queue");
  const waitingOnMe = env.open.filter((r) => env.canDecide(r)).length;

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Approval governance"
        description={`Scope: ${env.scopeLabel}`}
        actions={submitter ? <Button size="sm" onClick={onRaise}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Raise an approval</Button> : undefined}
      />
      <p data-page-info className="text-xs text-muted-foreground">{GOV_ROLE_NOTE}</p>
      <GovClockLine env={env} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {env.tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>

      <Tabs value={tab} onValueChange={openTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="queue">Queue ({env.open.length}{waitingOnMe > 0 ? `, ${waitingOnMe} yours` : ""})</TabsTrigger>
          <TabsTrigger value="risk">Risk tiers</TabsTrigger>
          <TabsTrigger value="fast-track">Fast track</TabsTrigger>
          <TabsTrigger value="full-review">Full review</TabsTrigger>
          <TabsTrigger value="records">Approval record</TabsTrigger>
          <TabsTrigger value="metrics">Metrics</TabsTrigger>
          <TabsTrigger value="chains">Chains</TabsTrigger>
        </TabsList>
        <TabsContent value="queue"><QueueTab env={env} onDecide={onDecide} onRaise={onRaise} /></TabsContent>
        <TabsContent value="risk"><ClassificationTab env={env} onRaise={onRaise} /></TabsContent>
        <TabsContent value="fast-track"><FastTrackTab env={env} onDecide={onDecide} onRaise={onRaise} /></TabsContent>
        <TabsContent value="full-review"><FullReviewTab env={env} onDecide={onDecide} onRaise={onRaise} /></TabsContent>
        <TabsContent value="records"><RecordTab env={env} onOpenQueue={openQueue} /></TabsContent>
        <TabsContent value="metrics"><MetricsTab env={env} onOpenQueue={openQueue} /></TabsContent>
        <TabsContent value="chains"><ChainsTab env={env} onOpenQueue={openQueue} /></TabsContent>
      </Tabs>

      {picked && (
        <DecisionDialog
          key={`${picked.row.id}-${picked.status}`}
          title={picked.row.title}
          status={picked.status}
          versionLabel={env.gov.versionOf(picked.row.subjectEntity, picked.row.subjectId)?.label ?? null}
          onConfirm={(comment) => env.decide(picked.row, picked.status, comment)}
          onClose={() => setPicked(null)}
        />
      )}
      {(raising || raiseParam) && submitter && <RaiseDialog env={env} initialId={raiseParam} onClose={closeRaise} />}
    </div>
  );
}

export default function ApprovalGovernancePage() {
  return (
    <ErrorBoundary>
      <ApprovalGovContent />
    </ErrorBoundary>
  );
}
