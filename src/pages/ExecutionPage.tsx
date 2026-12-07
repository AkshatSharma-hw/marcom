/**
 * M7.1 Campaign Execution and Workflow. Every rule lives in
 * `src/data/enterprise/execution.ts`; this page holds the URL state and hands each
 * tab its reads. An Agency User sees assigned campaigns only (src/lib/agencyScope.ts).
 */

import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import { AgencyWorkspace } from "@/components/agencies/AgencyWorkspace";
import { ApprovalDialog } from "@/components/execution/ApprovalDialog";
import { ApprovalsTab } from "@/components/execution/ApprovalsTab";
import { BoardTab } from "@/components/execution/BoardTab";
import { CampaignsTab } from "@/components/execution/CampaignsTab";
import { CloseOutTab } from "@/components/execution/CloseOutTab";
import { ExecutionTiles } from "@/components/execution/ExecutionTiles";
import { HealthTab } from "@/components/execution/HealthTab";
import { RecordDialog } from "@/components/execution/RecordDialog";
import { StoreChecklistTab } from "@/components/execution/StoreChecklistTab";
import { useStoreChecklists } from "@/components/execution/useStoreChecklists";
import { TaskDialog } from "@/components/execution/TaskDialog";
import { TimelineTab } from "@/components/execution/TimelineTab";
import { ALL_CAMPAIGNS } from "@/components/execution/shared";
import { useExecutionEnv } from "@/components/execution/useExecutionEnv";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ROLE_NOTE, focusCampaignOf, type ExecutionTask } from "@/data/enterprise/execution";

/* `workspace` is FR-X5.04: an Agency User cannot open /agencies, so it lives here. */
/* `store` is WF-007 (EXEC-005): store activation checklists, shown to whoever reads one. */
const TABS = ["campaigns", "board", "timeline", "approvals", "health", "closeout", "workspace", "store"] as const;
type TabId = (typeof TABS)[number];

const isTab = (value: string | null): value is TabId => TABS.includes(value as TabId);

interface TaskTarget {
  campaignId: string;
  taskId: string | null;
}

function ExecutionContent() {
  const env = useExecutionEnv();
  const [params, setParams] = useSearchParams();
  const [pickedRecord, setPickedRecord] = useState<string | null>(null);
  const [taskTarget, setTaskTarget] = useState<TaskTarget | null>(null);
  const [approvalId, setApprovalId] = useState<string | null>(null);

  const store = useStoreChecklists();
  const hasStore = store.visible.length > 0;
  /* A Store Manager's work here is its store's checklists, so that is where it lands. */
  const storeOwner = store.visible.some((c) => c.ownerStakeholderId === store.me?.id);
  const rawTab = params.get("tab");
  const tab: TabId =
    isTab(rawTab) && (rawTab !== "workspace" || env.agency !== null) && (rawTab !== "store" || hasStore)
      ? rawTab
      : storeOwner ? "store" : "campaigns";
  const campaignParam = params.get("campaign");

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };
  const openTab = (next: string) => update({ tab: next });
  const openBoard = () => openTab("board");
  const pickCampaign = (campaign: string) => update({ campaign });

  /* A board opens on the campaign that most needs attention, not on everything. */
  const focusId = focusCampaignOf(env.rows)?.id ?? "";
  const known = campaignParam === ALL_CAMPAIGNS || env.rows.some((r) => r.id === campaignParam);
  const boardCampaign = known && campaignParam ? campaignParam : focusId;
  const timelineCampaign = boardCampaign === ALL_CAMPAIGNS ? focusId : boardCampaign;

  /* The campaign page's link lands here with the record open. */
  const recordParam = params.get("record");
  const recordRow = env.rows.find((r) => r.id === (pickedRecord ?? recordParam));
  const closeRecord = () => {
    setPickedRecord(null);
    if (recordParam) update({ record: null });
  };

  const openTask = (task: ExecutionTask) => setTaskTarget({ campaignId: task.campaignId, taskId: task.id });
  const targetCampaign = taskTarget ? env.campaignOf(taskTarget.campaignId) : undefined;
  const approval = env.scopedApprovals.find((a) => a.id === approvalId);
  const late = env.rows.filter((r) => r.health.status === "Late").length;

  return (
    <div className="space-y-4 p-6">
      <PageHeader title="Campaign execution" description={`Scope: ${env.scopeLabel}`} />
      <p data-page-info className="text-xs text-muted-foreground">
        {env.agency
          ? `Showing the campaigns assigned to ${env.agency.agencyName ?? "your agency"}. Budget and KPI figures are not shown to agencies.`
          : ROLE_NOTE}
      </p>
      <ExecutionTiles env={env} />

      <Tabs value={tab} onValueChange={openTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="campaigns">Campaign records</TabsTrigger>
          <TabsTrigger value="board">Task board</TabsTrigger>
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
          {/* XC-007: the same open approvals the Command center and Approvals count, held to
              campaign assets, and the label says so. */}
          <TabsTrigger value="approvals">Approvals on campaign assets ({env.pendingApprovals.length})</TabsTrigger>
          <TabsTrigger value="health">Status and alerts{late > 0 ? ` (${late} late)` : ""}</TabsTrigger>
          <TabsTrigger value="closeout">Close-out</TabsTrigger>
          {env.agency && <TabsTrigger value="workspace">Agency workspace</TabsTrigger>}
          {hasStore && <TabsTrigger value="store">Store checklists ({store.visible.length})</TabsTrigger>}
        </TabsList>
        <TabsContent value="campaigns"><CampaignsTab env={env} onOpen={setPickedRecord} /></TabsContent>
        <TabsContent value="board">
          <BoardTab
            env={env}
            campaignId={boardCampaign}
            onPickCampaign={pickCampaign}
            onOpenTask={openTask}
            onNewTask={(campaignId) => setTaskTarget({ campaignId, taskId: null })}
          />
        </TabsContent>
        <TabsContent value="timeline">
          <TimelineTab env={env} campaignId={timelineCampaign} onPickCampaign={pickCampaign} onOpenTask={openTask} onOpenBoard={openBoard} />
        </TabsContent>
        <TabsContent value="approvals"><ApprovalsTab env={env} onOpen={setApprovalId} onOpenBoard={openBoard} /></TabsContent>
        <TabsContent value="health"><HealthTab env={env} onOpenBoard={openBoard} /></TabsContent>
        <TabsContent value="closeout"><CloseOutTab env={env} onOpenBoard={openBoard} /></TabsContent>
        {env.agency && <TabsContent value="workspace"><AgencyWorkspace /></TabsContent>}
        {hasStore && <TabsContent value="store"><StoreChecklistTab /></TabsContent>}
      </Tabs>

      {recordRow && <RecordDialog key={recordRow.id} env={env} row={recordRow} onClose={closeRecord} />}
      {taskTarget && targetCampaign && (
        <TaskDialog
          key={taskTarget.taskId ?? "new"}
          env={env}
          campaign={targetCampaign}
          task={taskTarget.taskId ? (env.taskOf(taskTarget.taskId) ?? null) : null}
          onClose={() => setTaskTarget(null)}
        />
      )}
      {approval && <ApprovalDialog key={approval.id} env={env} approval={approval} onClose={() => setApprovalId(null)} />}
    </div>
  );
}

export default function ExecutionPage() {
  return (
    <ErrorBoundary>
      <ExecutionContent />
    </ErrorBoundary>
  );
}
