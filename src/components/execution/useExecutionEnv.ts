/** The module's shared reads, rights and writes, built once and handed to each tab. */

import { useMemo } from "react";
import { toast } from "sonner";

import { businessModelOf, getEnterpriseDB, kpiUnitLabel, type FocusArea, type Goal } from "@/data/enterprise";
import { APPROVAL_GOV_COLLECTIONS, getApprovalGovSeed, type EscalationRecord } from "@/data/enterprise/approvalGov";
import { BRAND_COLLECTIONS, getBrandMarketSeed, type BrandCard, type PersonaProfile } from "@/data/enterprise/brandMarket";
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed } from "@/data/enterprise/channelCreative";
import { assetCheckInput, type DamAsset } from "@/data/enterprise/dam";
import {
  EXECUTION_COLLECTIONS, activityStatusOf, approvalOverdue, assessAsset, blankRecord, budgetVisibleTo, campaignHealthOf, campaignInScope,
  campaignTeam, campaignVisibleTo, canEditExecution, canReassignTask, reportsOf, canSubmitTask, canUpdateTask, closeOutState, decideApproval, getExecutionSeed, incompleteDependencies,
  moveBlockReason, moveTask, recordOf, submitForApproval, taskBlockedNotices, taskFieldsFromDraft, taskOverdueDays, taskOwnerNotice,
  type ApprovalDecision, type DecideResult, type ExecutionActor, type ExecutionApproval, type ExecutionRecord,
  type ExecutionScope, type ExecutionTask, type HealthLogEntry, type MoveResult, type MoveVia, type RiskContext,
  type SubmitResult, type TaskDraft, type TaskLogEntry, type TaskStatus,
} from "@/data/enterprise/execution";
import {
  GUARDRAILS_COLLECTIONS, assetInputOf, getGuardrailsSeed,
  type AssetClaimsRecord, type ClaimRecord, type RuleRecord,
} from "@/data/enterprise/guardrails";
import { LEARNING_COLLECTIONS, getLearningSeed, type LearningReview } from "@/data/enterprise/learning";
import { YEAR_TO_DATE, getPlanningSeed, toleranceFor, type PlanLine, type PlanningSettings } from "@/data/enterprise/planning";
import { scopeText } from "@/data/enterprise/programs";
import { getSeedDB } from "@/data/seed";
import type { Campaign, CampaignActivity, Notification } from "@/data/types";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { useLiveDB, useHeldCollection, useHeldSeed, useStoreScope, useStoreScopedDB } from "@/data/useLiveDB";
import { agencyScopeForRole } from "@/lib/agencyScope";
import { useRole } from "@/lib/rbac";
import { useScope } from "@/lib/scope";
import { useCollection } from "@/store/DataStore";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

export function useExecutionEnv() {
  const seed = getExecutionSeed();
  const planning = getPlanningSeed();
  const market = getBrandMarketSeed();
  const edb = useHeldSeed(getEnterpriseDB());
  /* PLAN-008: a store role works its stores only. */
  const db = useStoreScopedDB(useLiveDB());
  const { storeNames } = useStoreScope();
  const { role, userId } = useRole();
  const { brandId, businessUnitId, regionId } = useScope();
  const scope = useMemo<ExecutionScope>(() => ({ brandId, businessUnitId, regionId }), [brandId, businessUnitId, regionId]);

  const records = useHeldCollection<ExecutionRecord>(EXECUTION_COLLECTIONS.records, seed.records);
  const tasks = useHeldCollection<ExecutionTask>(EXECUTION_COLLECTIONS.tasks, seed.tasks);
  const taskLog = useHeldCollection<TaskLogEntry>(EXECUTION_COLLECTIONS.taskLog, seed.taskLog);
  const approvals = useHeldCollection<ExecutionApproval>(EXECUTION_COLLECTIONS.approvals, seed.approvals);
  const healthLog = useHeldCollection<HealthLogEntry>(EXECUTION_COLLECTIONS.healthLog, seed.healthLog);
  const campaigns = useHeldCollection<Campaign>("campaigns", getSeedDB().campaigns);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const activities = useCollection<CampaignActivity>("campaignActivities", getSeedDB().campaignActivities);
  const focusAreas = useHeldCollection<FocusArea>("strategy.focusAreas", edb.focusAreas).records;
  const goals = useHeldCollection<Goal>("strategy.goals", edb.goals).records;
  const lines = useHeldCollection<PlanLine>("planning.planLines", planning.planLines).records;
  const settings = useHeldCollection<PlanningSettings>("planning.settings", planning.settings).records;
  const reviews = useHeldCollection<LearningReview>(LEARNING_COLLECTIONS.reviews, getLearningSeed().reviews).records;
  const assetClaims = useHeldCollection<AssetClaimsRecord>(GUARDRAILS_COLLECTIONS.assetClaims, getGuardrailsSeed().assetClaims).records;
  const damAssets = useHeldCollection<DamAsset>(CREATIVE_COLLECTIONS.assets, getChannelCreativeSeed().assets).records;
  const rules = useHeldCollection<RuleRecord>(BRAND_COLLECTIONS.rules, market.rules).records;
  const claims = useHeldCollection<ClaimRecord>(BRAND_COLLECTIONS.claims, market.claims).records;
  const brandCards = useHeldCollection<BrandCard>(BRAND_COLLECTIONS.brandCards, market.brandCards).records;
  const personas = useHeldCollection<PersonaProfile>(BRAND_COLLECTIONS.personas, market.personas).records;
  const escalations = useHeldCollection<EscalationRecord>(APPROVAL_GOV_COLLECTIONS.escalations, getApprovalGovSeed().escalations).records;
  /* APPR-001: an approval past its deadline that went to the approver's manager. */
  const escalatedOf = (approvalId: string) => escalations.some((e) => e.rowId === approvalId);
  const claimOf = (claimId: string) => claims.find((c) => c.id === claimId);

  const agency = agencyScopeForRole(db, role);
  const me = signedInPersonIn(db.stakeholders, role, userId);
  /* EXEC-004: a lead (the Creative Lead) follows its reports' tasks. */
  const actor: ExecutionActor = { role, stakeholderId: me?.id ?? "", brandIds: me?.brandIds ?? [], agency, reportIds: reportsOf(me?.id ?? "", db.stakeholders) };
  const canEdit = canEditExecution(actor);

  const personName = (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id;
  const brandName = (id: string) => brandLabel(db.brands, id);
  const personaName = (id: string) => db.customerPersonas.find((p) => p.id === id)?.name ?? id;
  /* SC-06: a persona carries a business model, so a B2C brand offers only B2C personas. */
  const personasFor = (forBrandId: string) => {
    const model = businessModelOf(forBrandId, edb);
    return personas.filter((p) => model === "mixed" || p.businessModel === model).map((p) => ({ id: p.id, label: personaName(p.id) }));
  };
  const budgetLinked = (campaignId: string) => lines.some((l) => l.campaignId === campaignId);
  const focusName = (id: string) => focusAreas.find((f) => f.id === id)?.name ?? "";
  const campaignOf = (id: string) => db.campaigns.find((c) => c.id === id);
  const campaignName = (id: string) => campaignOf(id)?.name ?? id;
  const assetOf = (id: string) => db.assets.find((a) => a.id === id);
  const taskOf = (id: string) => tasks.records.find((t) => t.id === id);
  const taskTitle = (id: string) => taskOf(id)?.title ?? id;
  const channelsOf = (campaignId: string) => {
    const ids = new Set(db.campaignActivities.filter((a) => a.campaignId === campaignId).map((a) => a.channelId));
    return db.channels.filter((c) => ids.has(c.id)).map((c) => c.name);
  };
  const goalText = (goalId: string) => {
    const goal = goals.find((g) => g.id === goalId);
    if (!goal) return "";
    const kpi = edb.kpiDefinitions.find((k) => k.id === goal.kpiId);
    return kpi ? `${goal.title} (${kpiUnitLabel(kpi)})` : goal.title;
  };

  /* SC-04 and the agency scope, then the scope switcher. */
  const rows = db.campaigns.flatMap((campaign) => {
    const stored = records.records.find((r) => r.id === campaign.id);
    if (!campaignVisibleTo(campaign, stored, actor, tasks.records) || !campaignInScope(campaign, stored, scope)) return [];
    const record = recordOf(campaign.id, records.records);
    return [{ id: campaign.id, campaign, record, health: campaignHealthOf(campaign, record, lines, undefined, tasks.records) }];
  });
  const scopedIds = new Set(rows.map((r) => r.id));
  /* FR-X5.04: an agency sees its own tasks on a campaign, not everyone else's. */
  const scopedTasks = tasks.records.filter((t) => scopedIds.has(t.campaignId) && (!agency || t.agencyId === agency.agencyId));
  const canSeeAsset = (assetId: string) => !agency || agency.assetIds.has(assetId) || scopedTasks.some((t) => t.assetId === assetId && t.agencyId === agency.agencyId);
  const scopedApprovals = approvals.records.filter((a) => scopedIds.has(a.campaignId) && canSeeAsset(a.assetId));

  const riskContext: RiskContext = {
    rules, claims, brandCards, edb,
    marketName: (id) => db.regions.find((r) => r.id === id)?.name ?? id,
    personaName,
  };
  /* Read as X3 reads it, so an asset cannot be low risk here and high risk in the queue. */
  const overlayOf = (assetId: string) => {
    const input = assetInputOf(assetClaims.find((o) => o.id === assetId));
    const dam = damAssets.find((a) => a.id === assetId);
    return dam ? assetCheckInput(dam, input) : input;
  };
  const assessmentOf = (assetId: string) => {
    const asset = assetOf(assetId);
    return asset ? assessAsset(asset, overlayOf(assetId), riskContext) : null;
  };

  const closeOutOf = (campaignId: string) =>
    closeOutState(campaignId, { reviews, lines, extract: planning.sapExtract, tolerancePct: toleranceFor(settings[0], YEAR_TO_DATE) });

  const saveRecord = (campaignId: string, patch: Partial<ExecutionRecord>) => {
    if (records.records.some((r) => r.id === campaignId)) records.updateIn(campaignId, patch);
    else records.createIn({ ...blankRecord(campaignId), ...patch });
  };

  /**
   * The drag and the keyboard both land here, so neither has its own rules. EXEC-011: the
   * task's activity takes the new status, so the campaign page and the Calendar follow.
   * EXEC-012: a move to Blocked carries its reason to the campaign and task owners.
   */
  const move = (task: ExecutionTask, to: TaskStatus, via: MoveVia, note = ""): MoveResult => {
    if (!canUpdateTask(task, actor)) return { ok: false, reason: "You can update only your own tasks." };
    const campaign = campaignOf(task.campaignId);
    const result = moveTask(
      task, to,
      { tasks: tasks.records, approvals: approvals.records, campaignStatus: campaign?.status ?? "Draft" },
      actor.stakeholderId, via, note,
    );
    if (result.ok) {
      tasks.updateIn(task.id, result.patch);
      taskLog.createIn(result.log, "TLG-");
      if (task.activityId && activities.records.some((a) => a.id === task.activityId)) {
        activities.updateIn(task.activityId, { status: activityStatusOf(to), updatedAt: DEMO_NOW_ISO });
      }
      if (to === "Blocked" && campaign) {
        for (const notice of taskBlockedNotices({ task, campaign, reason: note, actorStakeholderId: actor.stakeholderId, at: DEMO_NOW_ISO })) {
          notifications.createIn(notice);
        }
      }
    }
    return result;
  };

  /** EXEC-012: why a move would be refused before its reason is asked for, or null. */
  const moveRefusal = (task: ExecutionTask, to: TaskStatus): string | null => {
    if (!canUpdateTask(task, actor)) return "You can update only your own tasks.";
    return moveBlockReason(task, to, { tasks: tasks.records, approvals: approvals.records, campaignStatus: campaignOf(task.campaignId)?.status ?? "Draft" });
  };

  const submit = (task: ExecutionTask): SubmitResult => {
    const asset = task.assetId ? assetOf(task.assetId) : undefined;
    const campaign = campaignOf(task.campaignId);
    if (!asset || !campaign) return { ok: false, reason: "This task has no asset to submit." };
    if (!canSubmitTask(task, actor, campaign.brandId)) return { ok: false, reason: "You can update only your own tasks." };
    const result = submitForApproval({
      task, asset, brandId: campaign.brandId, campaignStatus: campaign.status,
      overlay: overlayOf(asset.id),
      ctx: riskContext, stakeholders: db.stakeholders, approvals: approvals.records, actorStakeholderId: actor.stakeholderId,
    });
    if (result.ok) {
      approvals.createIn(result.approval, "EXA-");
      tasks.updateIn(task.id, result.taskPatch);
      taskLog.createIn(result.log, "TLG-");
    }
    return result;
  };

  const decide = (approval: ExecutionApproval, decision: ApprovalDecision, comment: string): DecideResult => {
    const task = taskOf(approval.taskId);
    if (!task) return { ok: false, errors: { decision: "The task behind this approval no longer exists." } };
    const result = decideApproval({
      approval, task, tasks: tasks.records, decision, comment, actor, liveTier: assessmentOf(approval.assetId)?.tier,
      escalated: escalatedOf(approval.id),
    });
    if (result.ok) {
      approvals.updateIn(approval.id, result.approvalPatch);
      tasks.updateIn(task.id, result.taskPatch);
      taskLog.createIn(result.log, "TLG-");
      if (result.notification) notifications.createIn(result.notification);
    }
    return result;
  };

  /* EXEC-004: the owner of a new task is told, unless they made it. */
  const createTask = (campaignId: string, draft: TaskDraft) => {
    const id = tasks.createIn({ ...taskFieldsFromDraft(draft), campaignId, status: "To do" }, "TSK-");
    const campaign = campaignOf(campaignId);
    const notice = campaign && taskOwnerNotice({
      task: { id, title: draft.title }, campaign, ownerStakeholderId: draft.ownerStakeholderId,
      actorName: personName(actor.stakeholderId), actorStakeholderId: actor.stakeholderId, at: DEMO_NOW_ISO,
    });
    if (notice) notifications.createIn(notice);
    return id;
  };
  const updateTask = (taskId: string, draft: TaskDraft) => tasks.updateIn(taskId, taskFieldsFromDraft(draft));

  /** EXEC-004: who may own a task on this campaign. */
  const teamFor = (campaign: Campaign) => {
    const agencyIds = db.campaignActivities.flatMap((a) => (a.campaignId === campaign.id && a.agencyId ? [a.agencyId] : []));
    return campaignTeam(campaign, db.stakeholders, agencyIds);
  };
  /** EXEC-003: an editor's owner change saves at once, and the new owner is told. */
  const reassign = (task: ExecutionTask, ownerStakeholderId: string): boolean => {
    const campaign = campaignOf(task.campaignId);
    if (!canReassignTask(task, actor, ownerStakeholderId) || !campaign || ownerStakeholderId === task.ownerStakeholderId) return false;
    tasks.updateIn(task.id, { ownerStakeholderId });
    const notice = taskOwnerNotice({
      task, campaign, ownerStakeholderId, actorName: personName(actor.stakeholderId), actorStakeholderId: actor.stakeholderId, at: DEMO_NOW_ISO,
    });
    if (notice) notifications.createIn(notice);
    toast.success(`Owner changed to ${personName(ownerStakeholderId)}`);
    return true;
  };

  const notifyBlocked = (reason: string) => toast.error("Not moved", { description: reason });

  return {
    seed, planning, edb, db, role, scope, me, actor, agency, canEdit,
    records, tasks, taskLog, approvals, healthLog, campaigns, notifications,
    focusAreas, goals, lines, reviews,
    scopeLabel: scopeText(scope, db, storeNames),
    rows, scopedTasks, scopedApprovals,
    pendingApprovals: scopedApprovals.filter((a) => a.status === "Pending"),
    overdueApprovals: scopedApprovals.filter((a) => approvalOverdue(a)),
    waitingTasks: scopedTasks.filter((t) => t.status !== "Done" && incompleteDependencies(t, tasks.records).length > 0),
    overdueTasks: scopedTasks.filter((t) => taskOverdueDays(t) > 0),
    budgetVisible: (campaign: Campaign) => budgetVisibleTo(campaign, actor),
    personName, brandName, personaName, personasFor, budgetLinked, focusName, campaignOf, campaignName, assetOf, taskOf, taskTitle, channelsOf, goalText,
    canSeeAsset, overlayOf, assessmentOf, escalatedOf, claimOf, closeOutOf, saveRecord, move, moveRefusal, submit, decide, createTask, updateTask, notifyBlocked, teamFor, reassign,
  };
}

export type ExecutionEnv = ReturnType<typeof useExecutionEnv>;
export type ExecutionRow = ExecutionEnv["rows"][number];
