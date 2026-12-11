/**
 * M7.1 Campaign Execution and Workflow: every rule the page shows, as pure
 * functions, and the records only this module owns.
 *
 * A campaign stays where it is. Focus area, goal, personas, partner brands and
 * milestones sit in an overlay keyed by campaign id, because `Campaign` has no
 * such fields. Tasks are seeded from `campaignActivities` plus this module's own.
 *
 * X3 is not built, so `riskTierOf` classifies an asset from M4.2's rule check and
 * `assetRoute`. A later wave can reuse it unchanged.
 *
 * The transition gates live in `transitionBlockReason` in src/lib/campaignRules.ts,
 * which reads `focusAreaMissing` and `closeOutState` from here, so the record page
 * and this module can never disagree.
 */

import { MASKED_FIELD } from '@/lib/restricted';
import { routablePeople } from '@/data/enterprise/access';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import type { Asset, Campaign, CampaignActivityStatus, CampaignStatus, CampaignType, Notification, SeedDB, Stakeholder } from '@/data/types';
import type { AgencyScope } from '@/lib/agencyScope';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDate } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { isNewOrgRole, withOrgRights } from '@/lib/orgRoles';
import { canSeeBudgetLine } from '@/lib/budgetAccess';
import { decisionCommentRequirement, leadFor, narrowestHolder } from './orgApproval';
import type { AppRole } from '@/lib/rbac';
import { getAccountsSeed } from './accounts';
import { getBrandMarketSeed, type BrandCard, type BrandMarketSeed, type Claim } from './brandMarket';
import {
  BLANK_ASSET_CLAIMS, assetInputOf, assetRoute, checkAsset, claimCategoryOf, getGuardrailsSeed,
  type AssetCheckContext, type AssetClaimsInput, type AssetClaimsRecord, type AssetConflict, type AssetRouteKind,
  type ClaimCategory, type ClaimRecord, type RuleRecord,
} from './guardrails';
import { businessModelOf, getEnterpriseDB, kpisForBrand } from './index';
import type { LearningReview } from './learning';
import {
  YEAR_TO_DATE, actualForPeriod, getPlanningSeed, reconcile, sapForPeriod, varianceOf,
  type PlanLine, type SapExtractRow,
} from './planning';
import { addDays, type DraftErrors } from './programs';
import type { GovernedTileView } from './scorecard';
import { stableFraction } from './strategy';
import type { BusinessModel, EnterpriseDB, Goal } from './types';

export const EXECUTION_COLLECTIONS = {
  records: 'execution.records',
  tasks: 'execution.tasks',
  taskLog: 'execution.taskLog',
  approvals: 'execution.approvals',
  healthLog: 'execution.healthLog',
} as const;

/* ------------------------------------------------------------------ */
/* Roles and who sees what                                             */
/* ------------------------------------------------------------------ */

/** The spec's roles that do not exist map to their nearest `AppRole`. */
export const CAMPAIGN_MANAGER_ROLE: AppRole = 'Campaign Manager';
export const PMO_ROLE: AppRole = 'Executive';
export const BRAND_APPROVER_ROLE: AppRole = 'Brand Manager';
export const LEGAL_APPROVER_ROLE: AppRole = 'Legal/Compliance Reviewer';

/** The roles that may author a campaign on its record page. XC-020: the Platform Admin reads execution only. */
export const EXECUTION_AUTHOR_ROLES: readonly AppRole[] = [CAMPAIGN_MANAGER_ROLE, 'CMO'];
/** M7.1: the Brand Manager, the Assistant, and the store roles on their own displays and events. */
export const EXECUTION_EDIT_ROLES: readonly AppRole[] = withOrgRights<AppRole>(EXECUTION_AUTHOR_ROLES, 'execution', 'C', 'E');
/** M7.1: a Store Manager submits a request, and edits nothing. */
const EXECUTION_SUBMIT_ROLES: readonly AppRole[] = withOrgRights<AppRole>([], 'execution', 'S');
/** Everyone an approval can route to by role. The Store Marketing Manager decides local plans. */
const EXECUTION_APPROVER_ROLES: readonly AppRole[] = withOrgRights<AppRole>([BRAND_APPROVER_ROLE, LEGAL_APPROVER_ROLE], 'execution', 'A');
/** "PMO (view all)". These roles hold every brand; everyone else holds their own (SC-04). */
export const ALL_BRAND_ROLES: readonly AppRole[] = ['CMO', PMO_ROLE, 'Platform Admin'];

/** EXEC-009: the page note in the company's own roles. */
export const ROLE_NOTE =
  'Campaign Manager edits. Task owners update their own tasks. Brand Manager and Claims Counsel approve by risk tier. Late alerts go to the campaign owner and the Brand Manager.';

/** XC-019: the one word for a masked field. */
export const MASKED_LABEL = MASKED_FIELD;

export interface ExecutionActor {
  role: AppRole;
  stakeholderId: string;
  brandIds: readonly string[];
  /** Set for an Agency User, whose reach is its assigned campaigns only. */
  agency: AgencyScope | null;
  /** EXEC-004: the people reporting to this one (the Creative Lead's team), whose tasks it follows. */
  reportIds?: readonly string[];
}

export const canEditExecution = (actor: Pick<ExecutionActor, 'role' | 'agency'>): boolean =>
  actor.agency === null && EXECUTION_EDIT_ROLES.includes(actor.role);
export const canSubmitExecutionRequest = (role: AppRole): boolean => EXECUTION_SUBMIT_ROLES.includes(role);

/** Whoever may send a task for approval: its editors, and a Store Manager on a brand they hold. */
export function canSubmitTask(
  task: Pick<ExecutionTask, 'ownerStakeholderId' | 'agencyId'>,
  actor: ExecutionActor,
  brandId: string,
): boolean {
  return canUpdateTask(task, actor) || (canSubmitExecutionRequest(actor.role) && actor.brandIds.includes(brandId));
}
export const canDecideExecution = (role: AppRole): boolean => EXECUTION_APPROVER_ROLES.includes(role);

export interface ExecutionScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

const CLOSED_STATUSES: readonly CampaignStatus[] = ['Completed', 'Archived', 'Cancelled'];
export const isClosedStatus = (status: CampaignStatus): boolean => CLOSED_STATUSES.includes(status);

/** A partner brand and a task owner can reach a campaign they do not lead. */
export function campaignVisibleTo(
  campaign: Pick<Campaign, 'id' | 'brandId' | 'ownerStakeholderId'>,
  record: Pick<ExecutionRecord, 'partnerBrandIds'> | undefined,
  actor: ExecutionActor,
  tasks: readonly Pick<ExecutionTask, 'campaignId' | 'ownerStakeholderId'>[],
): boolean {
  if (actor.agency) return actor.agency.campaignIds.has(campaign.id);
  if (ALL_BRAND_ROLES.includes(actor.role)) return true;
  return (
    actor.brandIds.includes(campaign.brandId) ||
    (record?.partnerBrandIds ?? []).some((id) => actor.brandIds.includes(id)) ||
    campaign.ownerStakeholderId === actor.stakeholderId ||
    tasks.some((t) => t.campaignId === campaign.id && t.ownerStakeholderId === actor.stakeholderId)
  );
}

/** SC-04 and the blueprint: an agency sees no budget, and a partner brand not the lead's. */
export function budgetVisibleTo(
  campaign: Pick<Campaign, 'brandId' | 'ownerStakeholderId'>,
  actor: ExecutionActor,
): boolean {
  if (actor.agency || !canSeeBudgetLine(actor.role)) return false;
  if (ALL_BRAND_ROLES.includes(actor.role)) return true;
  return actor.brandIds.includes(campaign.brandId) || campaign.ownerStakeholderId === actor.stakeholderId;
}

/** A cross-brand campaign shows under its partner brands as well as its lead. */
export function campaignInScope(
  campaign: Pick<Campaign, 'brandId' | 'businessUnitId' | 'regionIds'>,
  record: Pick<ExecutionRecord, 'partnerBrandIds'> | undefined,
  scope: ExecutionScope,
): boolean {
  const { brandId, businessUnitId, regionId } = scope;
  return (
    (!brandId || campaign.brandId === brandId || (record?.partnerBrandIds ?? []).includes(brandId)) &&
    (!businessUnitId || campaign.businessUnitId === businessUnitId) &&
    (!regionId || campaign.regionIds.includes(regionId))
  );
}

/* ------------------------------------------------------------------ */
/* FR-7.1.01 Campaign record                                           */
/* ------------------------------------------------------------------ */

/** B2B carries account plan milestones, B2C product launch and seasonal calendars. */
export type CalendarKind = 'Account plan' | 'Product launch' | 'Seasonal';

export interface Milestone {
  id: string;
  name: string;
  calendar: CalendarKind;
  /** ISO date */
  dueOn: string;
  /** ISO date; null while open. */
  reachedOn: string | null;
  /** The account plan an account plan milestone belongs to. */
  accountPlanId?: string;
  /** Set by the simulate control, because the demo clock can never pass a date. */
  simulated?: boolean;
}

/** Overlay keyed by campaign id: `id` is the campaign's id. */
export interface ExecutionRecord {
  id: string;
  /** Empty when the campaign has no focus area, which blocks activation. */
  focusAreaId: string;
  goalId: string;
  /** The personas this campaign works for. Each needs a task owner. */
  personaIds: string[];
  /** Other brands on a cross-brand campaign. The campaign's own brand leads it. */
  partnerBrandIds: string[];
  milestones: Milestone[];
}

export const blankRecord = (campaignId: string): ExecutionRecord => ({
  id: campaignId, focusAreaId: '', goalId: '', personaIds: [], partnerBrandIds: [], milestones: [],
});

/** A campaign created at runtime has no overlay yet, and reads as blank. */
export const recordOf = (campaignId: string, records: readonly ExecutionRecord[]): ExecutionRecord =>
  records.find((r) => r.id === campaignId) ?? blankRecord(campaignId);

/**
 * FR-7.1.01. Fails closed: no overlay counts as missing, and so does an id whose
 * focus area has since been removed from the strategy, when the list is passed.
 */
export function focusAreaMissing(
  campaignId: string,
  records: readonly Pick<ExecutionRecord, 'id' | 'focusAreaId'>[],
  focusAreas?: readonly { id: string }[],
): boolean {
  const focusAreaId = records.find((r) => r.id === campaignId)?.focusAreaId ?? '';
  if (!focusAreaId) return true;
  return focusAreas !== undefined && !focusAreas.some((f) => f.id === focusAreaId);
}

/** One owning brand, always: the lead of a cross-brand campaign is the brand that owns it. */
export const leadBrandOf = (campaign: Pick<Campaign, 'brandId'>): string => campaign.brandId;
export const isCrossBrand = (record: Pick<ExecutionRecord, 'partnerBrandIds'>): boolean => record.partnerBrandIds.length > 0;

export function calendarOf(model: BusinessModel, campaignType: CampaignType): CalendarKind {
  if (campaignType === 'product-launch' && model !== 'B2B') return 'Product launch';
  if (model === 'B2B') return 'Account plan';
  if (model === 'B2C' || campaignType === 'seasonal') return 'Seasonal';
  return 'Account plan';
}

export interface RecordDraft {
  focusAreaId: string;
  goalId: string;
  personaIds: string[];
  partnerBrandIds: string[];
}

export const draftFromRecord = (record: ExecutionRecord): RecordDraft => ({
  focusAreaId: record.focusAreaId,
  goalId: record.goalId,
  personaIds: [...record.personaIds],
  partnerBrandIds: [...record.partnerBrandIds],
});

export function validateRecordDraft(
  draft: RecordDraft,
  campaign: Pick<Campaign, 'brandId' | 'status'>,
  goals: readonly Pick<Goal, 'id' | 'focusAreaId'>[],
): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.focusAreaId && (campaign.status === 'Live' || campaign.status === 'Paused')) {
    errors.focusAreaId = 'A running campaign must keep its focus area.';
  }
  const goal = goals.find((g) => g.id === draft.goalId);
  if (draft.goalId && goal?.focusAreaId !== draft.focusAreaId) {
    errors.goalId = 'Choose a goal under this focus area.';
  }
  if (draft.partnerBrandIds.includes(leadBrandOf(campaign))) {
    errors.partnerBrandIds = 'The lead brand cannot also be a partner brand.';
  }
  return errors;
}

export interface MilestoneDraft {
  name: string;
  dueOn: string;
}

export function validateMilestoneDraft(draft: MilestoneDraft, campaign: Pick<Campaign, 'startDate' | 'endDate'>): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.name.trim()) errors.name = 'Name the milestone.';
  if (!draft.dueOn) errors.dueOn = 'Set a due date.';
  else if (draft.dueOn < campaign.startDate || draft.dueOn > campaign.endDate) {
    errors.dueOn = `Choose a date from ${fmtDate(campaign.startDate)} to ${fmtDate(campaign.endDate)}.`;
  }
  return errors;
}

const trailingNumber = (id: string): number => Number(/(\d+)$/.exec(id)?.[1] ?? 0);

export function milestoneFromDraft(draft: MilestoneDraft, record: ExecutionRecord, calendar: CalendarKind): Milestone {
  const next = Math.max(0, ...record.milestones.map((m) => trailingNumber(m.id))) + 1;
  return { id: `${record.id}-M${next}`, name: draft.name.trim(), calendar, dueOn: draft.dueOn, reachedOn: null };
}

export const byDueDate = (a: Pick<Milestone, 'dueOn'>, b: Pick<Milestone, 'dueOn'>): number => {
  const [left, right] = [a.dueOn, b.dueOn];
  return left.localeCompare(right, DEFAULT_LOCALE);
};

/** Marks a milestone reached on the demo clock. */
export const reachMilestone = (milestones: readonly Milestone[], id: string, today: string = TODAY): Milestone[] =>
  milestones.map((m) => (m.id === id ? { ...m, reachedOn: today } : m));

/**
 * The clock never moves, so a due date cannot pass by itself. This moves the next
 * open milestone to yesterday and marks it simulated, so the slip stays visible.
 */
export function simulateMissedMilestone(milestones: readonly Milestone[], today: string = TODAY): Milestone[] | null {
  const next = [...milestones].filter((m) => !m.reachedOn).sort(byDueDate)[0];
  if (!next) return null;
  return milestones.map((m) => (m.id === next.id ? { ...m, dueOn: addDays(today, -1), simulated: true } : m));
}

/** Personas with no task owner on this campaign. The scenario text wants every one covered. */
export function uncoveredPersonas(
  record: Pick<ExecutionRecord, 'id' | 'personaIds'>,
  tasks: readonly Pick<ExecutionTask, 'campaignId' | 'personaId' | 'ownerStakeholderId'>[],
): string[] {
  const covered = new Set(
    tasks.filter((t) => t.campaignId === record.id && t.ownerStakeholderId).map((t) => t.personaId),
  );
  return record.personaIds.filter((id) => !covered.has(id));
}

/* ------------------------------------------------------------------ */
/* FR-7.1.02 Tasks, board and timeline                                 */
/* ------------------------------------------------------------------ */

export const TASK_STATUSES = ['To do', 'In progress', 'In approval', 'Blocked', 'Done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export interface ReturnedNote {
  approvalId: string;
  comment: string;
  byStakeholderId: string;
  /** ISO timestamp */
  at: string;
}

export interface ExecutionTask {
  id: string;
  campaignId: string;
  title: string;
  ownerStakeholderId: string;
  /** Empty when the task serves no one persona. */
  personaId: string;
  status: TaskStatus;
  /** ISO date */
  startDate: string;
  /** ISO date */
  dueDate: string;
  /** Task ids on the same campaign that must be done first. */
  dependsOn: string[];
  /** The activity this task was seeded from. */
  activityId?: string;
  agencyId?: string;
  assetId?: string;
  /** Set when an approver rejects the asset, and cleared when it is resubmitted. */
  returned?: ReturnedNote;
}

export type MoveVia = 'Drag' | 'Keyboard' | 'Approval';

export interface TaskLogEntry {
  id: string;
  taskId: string;
  campaignId: string;
  from: TaskStatus;
  to: TaskStatus;
  via: MoveVia;
  actorStakeholderId: string;
  /** ISO timestamp */
  at: string;
  note?: string;
}

export const statusFromActivity = (status: CampaignActivityStatus): TaskStatus =>
  ({ Planned: 'To do', 'In Progress': 'In progress', Completed: 'Done', Blocked: 'Blocked' } as const)[status];

/** An agency updates its own assigned tasks; a person the ones they own. */
export function canUpdateTask(
  task: Pick<ExecutionTask, 'ownerStakeholderId' | 'agencyId'>,
  actor: ExecutionActor,
): boolean {
  if (canEditExecution(actor)) return true;
  if (actor.agency) return task.agencyId !== undefined && task.agencyId === actor.agency.agencyId;
  /* EXEC-004: a lead updates its reports' tasks as well as its own. */
  return task.ownerStakeholderId === actor.stakeholderId || (actor.reportIds ?? []).includes(task.ownerStakeholderId);
}

/**
 * EXEC-004. Who may hand a task to someone else: an editor, to anyone on the team; a lead
 * (the Creative Lead), between itself and its reports, on a task one of them owns.
 */
export function canReassignTask(
  task: Pick<ExecutionTask, 'ownerStakeholderId' | 'agencyId'>,
  actor: ExecutionActor,
  ownerStakeholderId?: string,
): boolean {
  if (canEditExecution(actor)) return true;
  const own = [actor.stakeholderId, ...(actor.reportIds ?? [])].filter(Boolean);
  if (actor.agency || (actor.reportIds ?? []).length === 0) return false;
  return own.includes(task.ownerStakeholderId) && (ownerStakeholderId === undefined || own.includes(ownerStakeholderId));
}

/** EXEC-004: the roles on a campaign's team, beside its owner and the agencies working on it. */
export const CAMPAIGN_TEAM_ROLES: readonly AppRole[] = ['Brand Manager', 'Assistant Brand Manager', 'Campaign Manager', 'Creative Lead'];

/**
 * EXEC-004. Who may own a task on this campaign: its owner, the Brand Managers, Assistant
 * Brand Manager and Creative Lead holding its brand, the Campaign Manager, and the users of
 * an agency working on it. Nobody outside the campaign (counsel, sales, the executive).
 */
export function campaignTeam<P extends Pick<Stakeholder, 'id' | 'role' | 'brandIds' | 'agencyId' | 'reportsToStakeholderId'>>(
  campaign: Pick<Campaign, 'brandId' | 'ownerStakeholderId'>,
  people: readonly P[],
  agencyIds: readonly string[] = [],
): P[] {
  const core = people.filter((p) =>
    p.id === campaign.ownerStakeholderId ||
    (p.agencyId ? agencyIds.includes(p.agencyId) : CAMPAIGN_TEAM_ROLES.includes(p.role as AppRole) && p.brandIds.includes(campaign.brandId)));
  /* EXEC-004: the reports of a lead on the team (the Creative Lead's Copywriter, Graphic
     Designer and Multimedia Specialist) who hold the campaign's brand. */
  const leads = new Set(core.filter((p) => !p.agencyId).map((p) => p.id));
  return people.filter((p) =>
    core.includes(p) ||
    (!p.agencyId && p.reportsToStakeholderId !== undefined && leads.has(p.reportsToStakeholderId) && p.brandIds.includes(campaign.brandId)));
}

/** EXEC-004. The people who report to this one, by the pack's reporting lines. */
export function reportsOf(
  leadId: string,
  people: readonly Pick<Stakeholder, 'id' | 'reportsToStakeholderId'>[],
): string[] {
  return leadId ? people.filter((p) => p.reportsToStakeholderId === leadId).map((p) => p.id) : [];
}

/** EXEC-003: "Owner changed to <person>" goes to the new owner as well. */
export function taskOwnerNotice(input: {
  task: Pick<ExecutionTask, 'id' | 'title'>;
  campaign: Pick<Campaign, 'id' | 'name'>;
  ownerStakeholderId: string;
  actorName: string;
  actorStakeholderId: string;
  at: string;
}): Notification | null {
  const { task, campaign, ownerStakeholderId, actorName, actorStakeholderId, at } = input;
  if (!ownerStakeholderId || ownerStakeholderId === actorStakeholderId) return null;
  return {
    id: `NTF-TSK-OWN-${task.id}-${ownerStakeholderId}-${at}`,
    recipientStakeholderId: ownerStakeholderId,
    notifKind: 'assignment',
    subjectEntity: 'Campaign',
    subjectId: campaign.id,
    message: `${actorName} made you the owner of ${task.title} on ${campaign.name}.`,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  };
}

/** EXEC-006: whole days a task is past its due date, or 0. */
export const taskOverdueDays = (task: Pick<ExecutionTask, 'status' | 'dueDate'>, today: string = TODAY): number =>
  task.status !== 'Done' && task.dueDate < today ? daysBetween(task.dueDate, today) : 0;

/** A dependency that no longer exists stays incomplete, so nothing slips past it. */
export function incompleteDependencies(
  task: Pick<ExecutionTask, 'dependsOn'>,
  tasks: readonly ExecutionTask[],
): { id: string; title: string }[] {
  return task.dependsOn.flatMap((id) => {
    const found = tasks.find((t) => t.id === id);
    if (found?.status === 'Done') return [];
    return [{ id, title: found?.title ?? id }];
  });
}

export const openDependents = (taskId: string, tasks: readonly ExecutionTask[]): ExecutionTask[] =>
  tasks.filter((t) => t.status === 'Done' && t.dependsOn.includes(taskId));

export const openApprovalOf = (
  taskId: string,
  approvals: readonly ExecutionApproval[],
): ExecutionApproval | undefined => approvals.find((a) => a.taskId === taskId && a.status === 'Pending');

export const latestApprovalOf = (
  taskId: string,
  approvals: readonly ExecutionApproval[],
): ExecutionApproval | undefined =>
  approvals.filter((a) => a.taskId === taskId).sort((a, b) => trailingNumber(b.id) - trailingNumber(a.id))[0];

/** Report R36. A store task that proves the shelf with a photo: its title says so. */
export const isPhotoTask = (task: Pick<ExecutionTask, 'title'>): boolean => /\bphoto\b/i.test(task.title);

export const PHOTO_TASK_NEEDS_PHOTO =
  'Cannot mark done: a store photo task needs its photo attached and sent for approval. The approver\'s decision moves it.';

export interface MoveContext {
  tasks: readonly ExecutionTask[];
  approvals: readonly ExecutionApproval[];
  campaignStatus: CampaignStatus;
}

/** Why a task cannot move, or null. The drag and the keyboard both go through here. */
export function moveBlockReason(task: ExecutionTask, to: TaskStatus, ctx: MoveContext): string | null {
  if (isClosedStatus(ctx.campaignStatus)) return `This campaign is ${ctx.campaignStatus.toLowerCase()}, so its tasks are read-only.`;
  if (openApprovalOf(task.id, ctx.approvals)) return 'An approval is open on this task, so the approver\'s decision moves it.';
  if (to === 'In approval') {
    return task.assetId
      ? 'Use "Submit for approval" on the task: that is what routes the asset by risk tier.'
      : 'This task has no asset, so there is nothing to approve.';
  }
  /* EXEC-012 (decided): open dependencies do not refuse Done; the board asks "Mark done anyway?" (dependencyWarning). */
  if (to === 'Done') {
    /* Report R36: a store photo task is done when its photo is attached and approved, never by a move alone. */
    if (isPhotoTask(task) && !task.assetId) return PHOTO_TASK_NEEDS_PHOTO;
    if (task.assetId && latestApprovalOf(task.id, ctx.approvals)?.status !== 'Approved') {
      return 'Cannot mark done: the asset on this task has not been approved.';
    }
  }
  if (task.status === 'Done') {
    const dependents = openDependents(task.id, ctx.tasks);
    if (dependents.length > 0) return `Cannot reopen: ${dependents.map((t) => t.title).join(', ')} already depends on this task being done.`;
  }
  return null;
}

/**
 * EXEC-012. Moving to In progress or Done while dependencies are open is a warning, not a
 * refusal: "2 tasks this depends on are not done. Mark done anyway?" Null when none is open.
 */
export function dependencyWarning(task: ExecutionTask, to: TaskStatus, tasks: readonly ExecutionTask[]): string | null {
  if (to !== 'In progress' && to !== 'Done') return null;
  const waiting = incompleteDependencies(task, tasks).length;
  if (waiting === 0) return null;
  const count = waiting === 1 ? '1 task this depends on is' : `${waiting} tasks this depends on are`;
  return `${count} not done. ${to === 'Done' ? 'Mark done anyway?' : 'Start anyway?'}`;
}

export type MoveResult =
  | { ok: true; patch: Pick<ExecutionTask, 'status'>; log: Omit<TaskLogEntry, 'id'> }
  | { ok: false; reason: string };

/** EXEC-012. What a move to Blocked asks. */
export const BLOCKED_QUESTION = 'What is blocking it?';

/**
 * A move always writes the status and its log entry together. EXEC-012: a move to
 * Blocked says what blocks it, and the reason is kept on the log entry.
 */
export function moveTask(
  task: ExecutionTask,
  to: TaskStatus,
  ctx: MoveContext,
  actorStakeholderId: string,
  via: MoveVia,
  note = '',
): MoveResult {
  const reason = moveBlockReason(task, to, ctx);
  if (reason) return { ok: false, reason };
  if (to === 'Blocked' && !note.trim()) return { ok: false, reason: `${BLOCKED_QUESTION} Say why before moving it to Blocked.` };
  return {
    ok: true,
    patch: { status: to },
    log: {
      taskId: task.id, campaignId: task.campaignId, from: task.status, to, via, actorStakeholderId, at: DEMO_NOW_ISO,
      ...(note.trim() ? { note: note.trim() } : {}),
    },
  };
}

/**
 * EXEC-011. A task seeded from a campaign activity writes its status back to it, so the
 * campaign page and the Calendar read what the team says. The activity has no review
 * state, so In approval reads In Progress.
 */
export const activityStatusOf = (status: TaskStatus): CampaignActivityStatus =>
  ({ 'To do': 'Planned', 'In progress': 'In Progress', 'In approval': 'In Progress', Blocked: 'Blocked', Done: 'Completed' } as const)[status];

/**
 * EXEC-012, WF-002 step 10. "Multi-buy season social on Sparkle Dish Multi-buy Season —
 * India is blocked: <reason>." To the campaign owner and the task owner, never to the
 * person who moved it.
 */
export function taskBlockedNotices(input: {
  task: Pick<ExecutionTask, 'id' | 'title' | 'ownerStakeholderId'>;
  campaign: Pick<Campaign, 'id' | 'name' | 'ownerStakeholderId'>;
  reason: string;
  actorStakeholderId: string;
  at: string;
}): Notification[] {
  const { task, campaign, reason, actorStakeholderId, at } = input;
  const text = reason.trim().replace(/[.!?]$/, '');
  return [...new Set([campaign.ownerStakeholderId, task.ownerStakeholderId])]
    .filter((id) => id && id !== actorStakeholderId)
    .map((id) => ({
      id: `NTF-TSK-BLK-${task.id}-${id}-${at}`,
      recipientStakeholderId: id,
      notifKind: 'assignment' as const,
      subjectEntity: 'Campaign' as const,
      subjectId: campaign.id,
      message: `${task.title} on ${campaign.name} is blocked: ${text}.`,
      read: false,
      at,
      createdAt: at,
      updatedAt: at,
    }));
}

/** Whether these dependencies would make the task wait on itself, however indirectly. */
export function hasDependencyCycle(
  taskId: string,
  dependsOn: readonly string[],
  tasks: readonly Pick<ExecutionTask, 'id' | 'dependsOn'>[],
): boolean {
  const seen = new Set<string>();
  const walk = (id: string): boolean => {
    if (id === taskId) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return (tasks.find((t) => t.id === id)?.dependsOn ?? []).some(walk);
  };
  return dependsOn.some(walk);
}

export interface TaskDraft {
  title: string;
  ownerStakeholderId: string;
  personaId: string;
  startDate: string;
  dueDate: string;
  dependsOn: string[];
  assetId: string;
}

export const emptyTaskDraft = (campaign: Pick<Campaign, 'ownerStakeholderId' | 'startDate' | 'endDate'>): TaskDraft => ({
  title: '', ownerStakeholderId: campaign.ownerStakeholderId, personaId: '',
  startDate: campaign.startDate, dueDate: campaign.endDate, dependsOn: [], assetId: '',
});

export const draftFromTask = (task: ExecutionTask): TaskDraft => ({
  title: task.title, ownerStakeholderId: task.ownerStakeholderId, personaId: task.personaId,
  startDate: task.startDate, dueDate: task.dueDate, dependsOn: [...task.dependsOn], assetId: task.assetId ?? '',
});

export function validateTaskDraft(
  draft: TaskDraft,
  taskId: string | null,
  status: TaskStatus,
  tasks: readonly ExecutionTask[],
): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.title.trim()) errors.title = 'Name the task.';
  if (!draft.ownerStakeholderId) errors.ownerStakeholderId = 'Choose an owner.';
  if (!draft.startDate) errors.startDate = 'Set a start date.';
  if (!draft.dueDate) errors.dueDate = 'Set a due date.';
  else if (draft.startDate && draft.dueDate < draft.startDate) errors.dueDate = 'The due date cannot be before the start date.';
  if (taskId !== null && hasDependencyCycle(taskId, draft.dependsOn, tasks)) {
    errors.dependsOn = 'These dependencies would make the task wait on itself.';
  } else if (status === 'Done' && incompleteDependencies(draft, tasks).some((t) => !(tasks.find((x) => x.id === taskId)?.dependsOn ?? []).includes(t.id))) {
    /* EXEC-012: a task marked done anyway keeps its open dependencies; only a new one is refused. */
    errors.dependsOn = 'This task is done, so it cannot depend on an incomplete task.';
  }
  return errors;
}

export const taskFieldsFromDraft = (draft: TaskDraft): Omit<ExecutionTask, 'id' | 'campaignId' | 'status' | 'activityId' | 'agencyId' | 'returned'> => ({
  title: draft.title.trim(),
  ownerStakeholderId: draft.ownerStakeholderId,
  personaId: draft.personaId,
  startDate: draft.startDate,
  dueDate: draft.dueDate,
  dependsOn: [...draft.dependsOn],
  assetId: draft.assetId || undefined,
});

/** What assigning a task reads from the agency's record in `agencies.records` (X5). */
export interface AgencyAssignee {
  id: string;
  name: string;
  contractReference: string;
  status: string;
  scope: readonly { brandId: string }[];
}

/** FR-X5.01. Null when the agency may receive a new task on this campaign. */
export function agencyTaskBlockReason(
  agency: AgencyAssignee | undefined,
  campaign: Pick<Campaign, 'brandId' | 'status'>,
): string | null {
  if (!agency) return 'This agency has no record, so it cannot receive tasks.';
  if (agency.contractReference.trim() === '') {
    return `${agency.name} has no contract reference, so it cannot receive new campaign tasks.`;
  }
  if (agency.status === 'Inactive') return `${agency.name} is inactive, so it cannot receive new campaign tasks.`;
  if (!agency.scope.some((line) => line.brandId === campaign.brandId)) {
    return `${agency.name} is not in scope for this campaign's brand.`;
  }
  return isClosedStatus(campaign.status) ? 'This campaign is closed, so it takes no new tasks.' : null;
}

export type AgencyTaskResult =
  | { ok: true; task: Omit<ExecutionTask, 'id'> }
  | { ok: false; reason: string | null; errors: DraftErrors };

/** FR-X5.01. Every new `execution.tasks` row that names an agency is built here. */
export function assignAgencyTask(
  draft: TaskDraft,
  agency: AgencyAssignee | undefined,
  campaign: Pick<Campaign, 'id' | 'brandId' | 'status'>,
  tasks: readonly ExecutionTask[],
): AgencyTaskResult {
  const reason = agencyTaskBlockReason(agency, campaign);
  const errors = validateTaskDraft(draft, null, 'To do', tasks);
  if (reason !== null || !agency || Object.keys(errors).length > 0) return { ok: false, reason, errors };
  return { ok: true, task: { ...taskFieldsFromDraft(draft), campaignId: campaign.id, status: 'To do', agencyId: agency.id } };
}

export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export interface TimelineBar {
  task: ExecutionTask;
  row: number;
  leftPct: number;
  widthPct: number;
}

export interface TimelineLink {
  fromId: string;
  toId: string;
  fromRow: number;
  toRow: number;
  /** Right edge of the task waited on. */
  fromPct: number;
  /** Left edge of the task waiting. */
  toPct: number;
  /** True while the task waited on is not done. */
  open: boolean;
}

export interface TimelineMark {
  milestone: Milestone;
  pct: number;
}

export interface TimelineView {
  start: string;
  end: string;
  bars: TimelineBar[];
  links: TimelineLink[];
  marks: TimelineMark[];
  /** Null when today is outside the window. */
  todayPct: number | null;
}

/** Bars, dependency lines and milestones for one campaign, ordered by start date. */
export function timelineOf(
  tasks: readonly ExecutionTask[],
  milestones: readonly Milestone[],
  window: Pick<Campaign, 'startDate' | 'endDate'>,
  today: string = TODAY,
): TimelineView {
  const dates = [window.startDate, window.endDate, ...tasks.flatMap((t) => [t.startDate, t.dueDate]), ...milestones.map((m) => m.dueOn)].sort();
  const [start, end] = [dates[0], dates[dates.length - 1]];
  const span = Math.max(1, daysBetween(start, end));
  const pct = (iso: string): number => (daysBetween(start, iso) / span) * 100;
  const ordered = [...tasks].sort((a, b) => {
    const [left, right] = [a.startDate, b.startDate];
    return left.localeCompare(right, DEFAULT_LOCALE) || trailingNumber(a.id) - trailingNumber(b.id);
  });
  const bars = ordered.map((task, row) => ({
    task, row, leftPct: pct(task.startDate), widthPct: Math.max(1, pct(task.dueDate) - pct(task.startDate)),
  }));
  const links = bars.flatMap((bar) =>
    bar.task.dependsOn.flatMap((id) => {
      const from = bars.find((b) => b.task.id === id);
      if (!from) return [];
      return [{
        fromId: id, toId: bar.task.id, fromRow: from.row, toRow: bar.row,
        fromPct: from.leftPct + from.widthPct, toPct: bar.leftPct, open: from.task.status !== 'Done',
      }];
    }),
  );
  return {
    start, end, bars, links,
    marks: [...milestones].sort(byDueDate).map((milestone) => ({ milestone, pct: pct(milestone.dueOn) })),
    todayPct: today >= start && today <= end ? pct(today) : null,
  };
}

/* ------------------------------------------------------------------ */
/* FR-7.1.03 Approval routing                                          */
/* ------------------------------------------------------------------ */

export type RiskTier = 'low' | 'medium' | 'high';
export const RISK_TIERS: readonly RiskTier[] = ['low', 'medium', 'high'];

/** What FR-X3.01 classifies on: claims, pricing, new brand, regulated content. */
export interface RiskFacts {
  /** The asset's conflicts from `checkAsset`. */
  conflicts: readonly unknown[];
  claimIds: readonly string[];
  pricing?: boolean;
  newBrand?: boolean;
  regulated?: boolean;
}

/**
 * FR-X3.01. An asset with a claim is never low, and a conflict is always high, so
 * it can never take the fast track that FR-4.2.03 forbids it.
 */
export function riskTierOf(facts: RiskFacts): RiskTier {
  if (facts.conflicts.length > 0 || facts.regulated) return 'high';
  if (facts.claimIds.length > 0 || facts.pricing || facts.newBrand) return 'medium';
  return 'low';
}

export function riskReasons(facts: RiskFacts): string[] {
  const reasons: string[] = [];
  if (facts.conflicts.length > 0) reasons.push('Conflicts with the rule check.');
  if (facts.regulated) reasons.push('Carries a compliance or safety claim.');
  if (facts.claimIds.length > 0 && !facts.regulated) reasons.push('Carries a claim.');
  if (facts.pricing) reasons.push('Shows a price.');
  if (facts.newBrand) reasons.push('The brand has no approved brand card yet.');
  return reasons.length > 0 ? reasons : ['No claim, price or conflict.'];
}

const REGULATED_CATEGORIES: readonly ClaimCategory[] = ['Compliance', 'Safety'];
const PRICE_TAG = 'price-shown';

export interface RiskContext extends AssetCheckContext {
  claims: readonly ClaimRecord[];
  brandCards: readonly Pick<BrandCard, 'brandId' | 'status'>[];
  edb: EnterpriseDB;
}

export function riskFactsOf(
  asset: Pick<Asset, 'brandId'>,
  overlay: AssetClaimsInput,
  conflicts: readonly AssetConflict[],
  ctx: RiskContext,
): RiskFacts {
  const categories = overlay.claimIds.flatMap((id) => {
    const claim = ctx.claims.find((c) => c.id === id);
    return claim ? [claimCategoryOf(claim, ctx.edb)] : [];
  });
  return {
    conflicts,
    claimIds: overlay.claimIds,
    pricing: overlay.usageTags.includes(PRICE_TAG) || categories.includes('Pricing'),
    regulated: categories.some((c) => REGULATED_CATEGORIES.includes(c)),
    newBrand: !ctx.brandCards.some((c) => c.brandId === asset.brandId && c.status === 'Approved'),
  };
}

export interface AssetAssessment {
  conflicts: AssetConflict[];
  tier: RiskTier;
  reasons: string[];
  route: AssetRouteKind;
  routeReason: string;
}

/** The rule check, the tier and the route, read together so they cannot disagree. */
export function assessAsset(asset: Pick<Asset, 'brandId'>, overlay: AssetClaimsInput, ctx: RiskContext): AssetAssessment {
  const conflicts = checkAsset(asset, overlay, ctx);
  const facts = riskFactsOf(asset, overlay, conflicts, ctx);
  const tier = riskTierOf(facts);
  const base = assetRoute(conflicts);
  const held = !base.fastTrackBlocked && tier !== 'low';
  return {
    conflicts,
    tier,
    reasons: riskReasons(facts),
    route: held ? 'Full review' : base.route,
    routeReason: held ? `Fast track is for low risk only, and this asset is ${tier} risk.` : base.reason,
  };
}

/** The first role with someone on the brand decides. Hours run from submission. */
export const TIER_ROUTES: Record<RiskTier, { approvers: readonly AppRole[]; deadlineHours: number }> = {
  low: { approvers: [BRAND_APPROVER_ROLE, LEGAL_APPROVER_ROLE], deadlineHours: 24 },
  medium: { approvers: [BRAND_APPROVER_ROLE, LEGAL_APPROVER_ROLE], deadlineHours: 48 },
  high: { approvers: [LEGAL_APPROVER_ROLE, BRAND_APPROVER_ROLE], deadlineHours: 72 },
};

/**
 * Nobody decides their own work (GR-09), and an approver must hold the brand (SC-04).
 * A structure role's submission follows its reporting line first. A role with no line
 * here, or a line nobody on the brand fills, takes the tier's route.
 */
export function approverFor(
  tier: RiskTier,
  brandId: string,
  excludedIds: readonly string[],
  stakeholders: readonly Pick<Stakeholder, 'id' | 'role' | 'brandIds'>[],
  submitter?: Pick<Stakeholder, 'id' | 'role'>,
): { stakeholderId: string; role: AppRole } | null {
  const free = stakeholders.filter((s) => !excludedIds.includes(s.id));
  const lead = submitter && isNewOrgRole(submitter.role) ? leadFor(submitter, brandId, free) : undefined;
  if (lead) return { stakeholderId: lead.id, role: lead.role };
  for (const role of TIER_ROUTES[tier].approvers) {
    const found = narrowestHolder(stakeholders.filter((s) => s.role === role && s.brandIds.includes(brandId) && !excludedIds.includes(s.id)));
    if (found) return { stakeholderId: found.id, role };
  }
  return null;
}

export type ApprovalState = 'Pending' | 'Approved' | 'Rejected';

export interface ExecutionApproval {
  id: string;
  taskId: string;
  campaignId: string;
  assetId: string;
  /** The lead brand, which is the brand that answers for the campaign. */
  brandId: string;
  tier: RiskTier;
  route: AssetRouteKind;
  routeReason: string;
  /** The rule check as it stood at submission. */
  conflicts: AssetConflict[];
  approverRole: AppRole;
  approverStakeholderId: string;
  requesterStakeholderId: string;
  /** ISO timestamp */
  submittedAt: string;
  /** ISO timestamp */
  dueAt: string;
  status: ApprovalState;
  decidedAt?: string;
  decidedBy?: string;
  comment: string;
}

const hoursAfter = (iso: string, hours: number): string => new Date(Date.parse(iso) + hours * 3_600_000).toISOString();

export const approvalOverdue = (approval: Pick<ExecutionApproval, 'status' | 'dueAt'>, nowMs: number = DEMO_NOW_MS): boolean =>
  approval.status === 'Pending' && Date.parse(approval.dueAt) < nowMs;

export interface SubmitInput {
  task: ExecutionTask;
  asset: Pick<Asset, 'id' | 'brandId'>;
  overlay: AssetClaimsInput;
  ctx: RiskContext;
  /** The lead brand. */
  brandId: string;
  campaignStatus: CampaignStatus;
  stakeholders: readonly Pick<Stakeholder, 'id' | 'role' | 'brandIds'>[];
  approvals: readonly ExecutionApproval[];
  actorStakeholderId: string;
}

export type SubmitResult =
  | { ok: true; approval: Omit<ExecutionApproval, 'id'>; taskPatch: Pick<ExecutionTask, 'status' | 'returned'>; log: Omit<TaskLogEntry, 'id'> }
  | { ok: false; reason: string };

/** FR-4.2.03: the rule check runs here, at submission, and decides the route. */
export function submitForApproval(input: SubmitInput): SubmitResult {
  const { task, asset, overlay, ctx, brandId, campaignStatus, stakeholders, approvals, actorStakeholderId } = input;
  if (isClosedStatus(campaignStatus)) return { ok: false, reason: 'This campaign is closed, so nothing can be submitted.' };
  if (openApprovalOf(task.id, approvals)) return { ok: false, reason: 'An approval is already open on this task.' };
  const assessment = assessAsset(asset, overlay, ctx);
  const submitter = stakeholders.find((s) => s.id === actorStakeholderId);
  const approver = approverFor(assessment.tier, brandId, [task.ownerStakeholderId, actorStakeholderId], stakeholders, submitter);
  if (!approver) return { ok: false, reason: 'No Brand Manager or Legal/Compliance Reviewer holds this brand, so it cannot be routed.' };
  return {
    ok: true,
    approval: {
      taskId: task.id,
      campaignId: task.campaignId,
      assetId: asset.id,
      brandId,
      tier: assessment.tier,
      route: assessment.route,
      routeReason: assessment.routeReason,
      conflicts: assessment.conflicts,
      approverRole: approver.role,
      approverStakeholderId: approver.stakeholderId,
      requesterStakeholderId: actorStakeholderId,
      submittedAt: DEMO_NOW_ISO,
      dueAt: hoursAfter(DEMO_NOW_ISO, TIER_ROUTES[assessment.tier].deadlineHours),
      status: 'Pending',
      comment: '',
    },
    taskPatch: { status: 'In approval', returned: undefined },
    log: {
      taskId: task.id, campaignId: task.campaignId, from: task.status, to: 'In approval',
      via: 'Approval', actorStakeholderId, at: DEMO_NOW_ISO, note: `Routed as ${assessment.tier} risk to ${approver.role}.`,
    },
  };
}

/** Why this person cannot decide this approval, or null. */
export function decisionBlockReason(
  approval: ExecutionApproval,
  task: Pick<ExecutionTask, 'ownerStakeholderId'>,
  actor: ExecutionActor,
  /** The routed approver's name, for the read-only line. */
  approverName?: string,
): string | null {
  if (approval.status !== 'Pending') return 'This approval has already been decided.';
  if (actor.agency) return 'An agency cannot decide approvals.';
  if (actor.stakeholderId === approval.requesterStakeholderId || actor.stakeholderId === task.ownerStakeholderId) {
    return 'Segregation of duties: you own or submitted this work, so another approver must decide it.';
  }
  if (actor.role !== approval.approverRole) return `This ${approval.tier} risk asset is routed to the ${approval.approverRole}.`;
  /* EXEC-001: only the person it was routed to decides, not anyone else with the role. */
  if (approval.approverStakeholderId && actor.stakeholderId !== approval.approverStakeholderId) {
    return `Read only: routed to ${approverName ?? `the ${approval.approverRole}`}.`;
  }
  if (!actor.brandIds.includes(approval.brandId)) return 'You do not hold the lead brand of this campaign.';
  return null;
}

export type ApprovalDecision = 'Approved' | 'Rejected';

export interface DecideInput {
  approval: ExecutionApproval;
  task: ExecutionTask;
  tasks: readonly ExecutionTask[];
  decision: ApprovalDecision;
  comment: string;
  actor: ExecutionActor;
  /** The rule check now. An asset that has got riskier needs routing again. */
  liveTier?: RiskTier;
  /** APPR-001. The approval went past its deadline to the approver's manager. */
  escalated?: boolean;
}

export type DecideResult =
  | {
      ok: true;
      approvalPatch: Pick<ExecutionApproval, 'status' | 'decidedAt' | 'decidedBy' | 'comment'>;
      taskPatch: Pick<ExecutionTask, 'status' | 'returned'>;
      log: Omit<TaskLogEntry, 'id'>;
      notification: Notification | null;
    }
  | { ok: false; errors: DraftErrors };

/**
 * FR-7.1.03. A rejection needs a comment and puts the task back with its owner.
 * An approval cannot walk a task past an unfinished dependency: it stops at
 * In progress until the dependency is done.
 */
export function decideApproval(input: DecideInput): DecideResult {
  const { approval, task, tasks, decision, actor, liveTier } = input;
  const comment = input.comment.trim();
  const blocked = decisionBlockReason(approval, task, actor);
  if (blocked) return { ok: false, errors: { decision: blocked } };
  if (decision === 'Rejected' && !comment) {
    return { ok: false, errors: { comment: 'Say what must change. The owner sees this comment on the task.' } };
  }
  /* APPR-001: a high-risk or escalated asset is never decided without a word on why. */
  const required = decisionCommentRequirement({ escalated: input.escalated, tier: approval.tier });
  if (required && !comment) return { ok: false, errors: { comment: required } };
  if (decision === 'Approved' && liveTier && RISK_TIERS.indexOf(liveTier) > RISK_TIERS.indexOf(approval.tier)) {
    return { ok: false, errors: { decision: `The rule check now reads ${liveTier} risk, higher than it was routed. Reject it so it can be routed again.` } };
  }
  const at = DEMO_NOW_ISO;
  const approvalPatch = { status: decision, decidedAt: at, decidedBy: actor.stakeholderId, comment };
  const log = { taskId: task.id, campaignId: task.campaignId, from: task.status, via: 'Approval', actorStakeholderId: actor.stakeholderId, at } as const;
  if (decision === 'Rejected') {
    return {
      ok: true,
      approvalPatch,
      taskPatch: { status: 'In progress', returned: { approvalId: approval.id, comment, byStakeholderId: actor.stakeholderId, at } },
      log: { ...log, to: 'In progress', note: `Rejected: ${comment}` },
      notification: {
        id: `NTF-EXE-REJ-${approval.id}`,
        recipientStakeholderId: task.ownerStakeholderId,
        notifKind: 'assignment',
        subjectEntity: 'Campaign',
        subjectId: task.campaignId,
        message: `${task.title} came back from approval: ${comment}`,
        read: false,
        at,
        createdAt: at,
        updatedAt: at,
      },
    };
  }
  const to: TaskStatus = incompleteDependencies(task, tasks).length === 0 ? 'Done' : 'In progress';
  return {
    ok: true,
    approvalPatch,
    taskPatch: { status: to, returned: undefined },
    log: { ...log, to, note: comment ? `Approved: ${comment}` : 'Approved.' },
    notification: null,
  };
}

/* ------------------------------------------------------------------ */
/* FR-7.1.04 Status and alerts                                         */
/* ------------------------------------------------------------------ */

export const HEALTH_STATUSES = ['On track', 'At risk', 'Late'] as const;
export type HealthStatus = (typeof HEALTH_STATUSES)[number];

/** SC-13: every brand shown is read by this one version of the rule. */
export const HEALTH_RULE_VERSION = 1;
export const MILESTONE_WARNING_DAYS = 7;
export const BUDGET_RISK_PCT = 5;

export const HEALTH_RULE_TEXT =
  `Late: a milestone is past its date, or the campaign is running past its end date. At risk: a milestone falls due within ${MILESTONE_WARNING_DAYS} days, any task is past its due date, there is no focus area and no goal (it cannot go live), the forecast is more than ${BUDGET_RISK_PCT}.0% over plan, or there is no budget line. Otherwise on track.`;

/** EXEC-006: a campaign with neither a focus area nor a goal cannot go live. */
export const CANNOT_GO_LIVE_TEXT = 'At risk: no focus area, no goal — cannot go live.';

export interface HealthReason {
  /** A budget reason is withheld from anyone who cannot see the budget. */
  kind: 'milestone' | 'budget';
  text: string;
}

export interface CampaignHealthRow {
  /** The campaign's id. */
  id: string;
  status: HealthStatus;
  reasons: HealthReason[];
  /** The next open milestone, if any. */
  next: Milestone | null;
  planned: number;
  forecast: number;
  /** Forecast against plan. Null with no plan. */
  variancePct: number | null;
}

/**
 * FR-7.1.04. Reads milestones and the budget line. EXEC-006: a task past its due date, and
 * a campaign with no focus area and no goal, also count as at risk (never as late).
 */
export function campaignHealthOf(
  campaign: Pick<Campaign, 'id' | 'status' | 'endDate'>,
  record: Pick<ExecutionRecord, 'milestones'> & Partial<Pick<ExecutionRecord, 'focusAreaId' | 'goalId'>>,
  lines: readonly Pick<PlanLine, 'campaignId' | 'planned' | 'forecast'>[],
  today: string = TODAY,
  tasks: readonly Pick<ExecutionTask, 'campaignId' | 'status' | 'dueDate'>[] = [],
): CampaignHealthRow {
  const own = lines.filter((l) => l.campaignId === campaign.id);
  const planned = own.reduce((total, l) => total + l.planned, 0);
  const forecast = own.reduce((total, l) => total + l.forecast, 0);
  const variancePct = varianceOf(planned, forecast).pct;
  const open = record.milestones.filter((m) => !m.reachedOn).sort(byDueDate);
  const next = open[0] ?? null;
  const base = { id: campaign.id, next, planned, forecast, variancePct };

  if (isClosedStatus(campaign.status)) {
    return { ...base, next: null, status: 'On track', reasons: [{ kind: 'milestone', text: `${campaign.status}, so nothing is being tracked.` }] };
  }

  const overdue = open.filter((m) => m.dueOn < today);
  const pastEnd = campaign.status === 'Live' && campaign.endDate < today;
  const reasons: HealthReason[] = [
    ...overdue.map((m): HealthReason => ({ kind: 'milestone', text: `${m.name} was due ${fmtDate(m.dueOn)}.` })),
    ...(pastEnd ? [{ kind: 'milestone', text: `Still live after its end date of ${fmtDate(campaign.endDate)}.` } as HealthReason] : []),
  ];
  const late = reasons.length > 0;

  const soon = open.filter((m) => m.dueOn >= today && m.dueOn <= addDays(today, MILESTONE_WARNING_DAYS));
  reasons.push(...soon.map((m): HealthReason => ({ kind: 'milestone', text: `${m.name} is due ${fmtDate(m.dueOn)}.` })));
  const overdueDays = tasks.filter((t) => t.campaignId === campaign.id).map((t) => taskOverdueDays(t, today)).filter((d) => d > 0);
  if (overdueDays.length > 0) {
    const n = overdueDays.length;
    reasons.push({ kind: 'milestone', text: `At risk: ${n} ${n === 1 ? 'task is' : 'tasks are'} past the due date, overdue up to ${Math.max(...overdueDays)} days.` });
  }
  if ('focusAreaId' in record && !record.focusAreaId && !record.goalId) reasons.push({ kind: 'milestone', text: CANNOT_GO_LIVE_TEXT });
  if (own.length === 0) reasons.push({ kind: 'budget', text: 'No budget line is linked.' });
  else if (variancePct !== null && variancePct > BUDGET_RISK_PCT) {
    reasons.push({ kind: 'budget', text: `Forecast is ${variancePct.toFixed(1)}% over plan.` });
  }

  return { ...base, status: late ? 'Late' : reasons.length > 0 ? 'At risk' : 'On track', reasons };
}

/** The campaign a board opens on: the one most in need of attention. */
export function focusCampaignOf<T extends { id: string; campaign: Pick<Campaign, 'status'>; health: Pick<CampaignHealthRow, 'status'> }>(
  rows: readonly T[],
): T | undefined {
  const open = rows.filter((r) => !isClosedStatus(r.campaign.status));
  return open.find((r) => r.health.status === 'Late') ?? open.find((r) => r.health.status === 'At risk') ?? open[0] ?? rows[0];
}

export interface HealthLogEntry {
  id: string;
  campaignId: string;
  /** Counts this campaign's changes from 1. */
  sequence: number;
  from: HealthStatus;
  to: HealthStatus;
  /** ISO timestamp */
  at: string;
  reason: string;
}

export function latestHealthEntry(campaignId: string, log: readonly HealthLogEntry[]): HealthLogEntry | undefined {
  return log.filter((e) => e.campaignId === campaignId).sort((a, b) => b.sequence - a.sequence)[0];
}

/**
 * The stored log is what makes "changing to late" a real event: a campaign that
 * stays late while one overdue milestone replaces another logs nothing, and one
 * that recovers and slips again logs a second change. No entry reads as on track.
 */
export function healthChangesDue(
  rows: readonly Pick<CampaignHealthRow, 'id' | 'status' | 'reasons'>[],
  log: readonly HealthLogEntry[],
): HealthLogEntry[] {
  return rows.flatMap((row) => {
    const last = latestHealthEntry(row.id, log);
    const from = last?.to ?? 'On track';
    if (from === row.status) return [];
    const sequence = (last?.sequence ?? 0) + 1;
    return [{
      id: `HLG-${row.id}-${sequence}`,
      campaignId: row.id,
      sequence,
      from,
      to: row.status,
      at: DEMO_NOW_ISO,
      reason: row.reasons.find((r) => r.kind === 'milestone')?.text ?? row.reasons[0]?.text ?? 'Back on plan.',
    }];
  });
}

export const pmoRecipients = (stakeholders: readonly Pick<Stakeholder, 'id' | 'role'>[]): string[] =>
  stakeholders.filter((s) => s.role === PMO_ROLE).map((s) => s.id);

/**
 * EXEC-007. **Assumption** from the fix list: beside the owner and the Chief Executive, a late
 * alert reaches the brand's own Brand Manager, the Assistant Brand Manager on the brand, and
 * the Regional Retail Manager of a region the campaign runs in.
 */
export function lateAlertTeam(
  campaign: Pick<Campaign, 'brandId' | 'regionIds'>,
  people: readonly Pick<Stakeholder, 'id' | 'role' | 'brandIds'>[],
  regionsOf: (stakeholderId: string) => readonly string[] | null,
): string[] {
  const holds = (p: Pick<Stakeholder, 'brandIds'>) => p.brandIds.includes(campaign.brandId);
  const brandManager = narrowestHolder(people.filter((p) => p.role === BRAND_APPROVER_ROLE && holds(p)));
  const assistants = people.filter((p) => p.role === 'Assistant Brand Manager' && holds(p));
  const regional = people.filter((p) => {
    if (p.role !== 'Regional Retail Manager' || !holds(p)) return false;
    const regions = regionsOf(p.id);
    return regions !== null && regions.some((r) => campaign.regionIds.includes(r));
  });
  return [brandManager?.id, ...assistants.map((p) => p.id), ...regional.map((p) => p.id)].filter((id): id is string => !!id);
}

const lateAlertPrefix = (entry: Pick<HealthLogEntry, 'campaignId' | 'sequence'>): string =>
  `NTF-EXE-LATE-${entry.campaignId}-${entry.sequence}-`;

/**
 * FR-7.1.04, in the shape of `connectorAlertsDue`: idempotent against the stored
 * rows. One alert per change to late, however many tasks or milestones are behind
 * it, delivered once to each recipient's bell.
 */
export function lateAlertsDue(
  log: readonly HealthLogEntry[],
  campaigns: readonly Pick<Campaign, 'id' | 'name' | 'ownerStakeholderId'>[],
  pmoIds: readonly string[],
  notifications: readonly Pick<Notification, 'id'>[],
  /** EXEC-007: the campaign's Brand Manager, Assistant Brand Manager and regional lead. */
  teamOf: (campaignId: string) => readonly string[] = () => [],
): Notification[] {
  const sent = new Set(notifications.map((n) => n.id));
  return log
    .filter((entry) => entry.to === 'Late')
    .flatMap((entry) => {
      const campaign = campaigns.find((c) => c.id === entry.campaignId);
      if (!campaign) return [];
      const recipients = [...new Set([campaign.ownerStakeholderId, ...teamOf(campaign.id), ...pmoIds])].filter(Boolean);
      return recipients
        .map((recipientStakeholderId): Notification => ({
          id: `${lateAlertPrefix(entry)}${recipientStakeholderId}`,
          recipientStakeholderId,
          notifKind: 'sla-breach',
          subjectEntity: 'Campaign',
          subjectId: campaign.id,
          message: `${campaign.name} is late. ${entry.reason}`,
          read: false,
          at: entry.at,
          createdAt: entry.at,
          updatedAt: entry.at,
        }))
        .filter((n) => !sent.has(n.id));
    });
}

export interface LateAlertRow {
  id: string;
  campaignId: string;
  message: string;
  at: string;
  recipientIds: string[];
}

/** One row per alert, naming everyone it reached. */
export function lateAlertRows(
  log: readonly HealthLogEntry[],
  notifications: readonly Notification[],
): LateAlertRow[] {
  return log
    .filter((entry) => entry.to === 'Late')
    .flatMap((entry) => {
      const delivered = notifications.filter((n) => n.id.startsWith(lateAlertPrefix(entry)));
      if (delivered.length === 0) return [];
      return [{
        id: entry.id,
        campaignId: entry.campaignId,
        message: delivered[0].message,
        at: entry.at,
        recipientIds: delivered.map((n) => n.recipientStakeholderId),
      }];
    });
}

export interface BrandHealth {
  id: string;
  onTrack: number;
  atRisk: number;
  late: number;
  total: number;
  onTrackPct: number | null;
}

/** SC-13. Side by side on one version of the rule, by lead brand. */
export function healthByBrand(
  rows: readonly { campaign: Pick<Campaign, 'brandId'>; health: Pick<CampaignHealthRow, 'status'> }[],
): BrandHealth[] {
  const brandIds = [...new Set(rows.map((r) => r.campaign.brandId))].sort();
  return brandIds.map((id) => {
    const own = rows.filter((r) => r.campaign.brandId === id);
    const count = (status: HealthStatus): number => own.filter((r) => r.health.status === status).length;
    const onTrack = count('On track');
    return {
      id, onTrack, atRisk: count('At risk'), late: count('Late'), total: own.length,
      onTrackPct: own.length > 0 ? (onTrack / own.length) * 100 : null,
    };
  });
}

/* ------------------------------------------------------------------ */
/* FR-7.1.05 Close-out                                                 */
/* ------------------------------------------------------------------ */

/** EXEC-010: Learning > Post-launch reviews opens its form pre-filled with this campaign for a role that files reviews. */
export const reviewFormHref = (campaignId: string): string => `/learning?tab=reviews&campaign=${campaignId}`;

/**
 * EXEC-010. Someone who cannot file the review asks the campaign owner for it: "Regional
 * Retail Manager, India asks for the post-launch review of Sparkle Dish Multi-buy Season —
 * India (close-out blocked)." One per asker and campaign; asking again refreshes it.
 */
export function reviewReminderNotice(input: {
  campaign: Pick<Campaign, 'id' | 'name' | 'ownerStakeholderId'>;
  askerId: string;
  askerName: string;
  at: string;
}): Notification | null {
  const { campaign, askerId, askerName, at } = input;
  if (!campaign.ownerStakeholderId || campaign.ownerStakeholderId === askerId) return null;
  return {
    id: `NTF-RVW-ASK-${campaign.id}-${askerId}`,
    recipientStakeholderId: campaign.ownerStakeholderId,
    notifKind: 'assignment',
    subjectEntity: 'Campaign',
    subjectId: campaign.id,
    message: `${askerName} asks for the post-launch review of ${campaign.name} (close-out blocked).`,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  };
}
export const BUDGET_RECONCILE_HREF = '/planning';

export interface CloseOutCheck {
  met: boolean;
  detail: string;
}

export interface CloseOutState {
  review: CloseOutCheck;
  budget: CloseOutCheck;
  blocked: boolean;
}

export interface CloseOutContext {
  reviews: readonly Pick<LearningReview, 'campaignId' | 'status' | 'title'>[];
  lines: readonly PlanLine[];
  extract: SapExtractRow[];
  tolerancePct: number;
}

/**
 * A draft review is not a review: it counts once it has been submitted. LRN-003: it is
 * filed for the close-out then, though it reaches planning only once approved.
 */
function reviewCheck(campaignId: string, reviews: CloseOutContext['reviews']): CloseOutCheck {
  const own = reviews.filter((r) => r.campaignId === campaignId);
  const filed = own.find((r) => r.status !== 'Draft');
  if (filed) return { met: true, detail: `Filed: ${filed.title}.` };
  return { met: false, detail: own.length > 0 ? 'A draft exists but has not been submitted.' : 'No post-launch review has been filed.' };
}

/**
 * Final means settled against the finance extract. A line with nothing posted has
 * nothing to reconcile, so zero against zero does not pass.
 */
function budgetCheck(campaignId: string, ctx: CloseOutContext): CloseOutCheck {
  const own = ctx.lines.filter((l) => l.campaignId === campaignId);
  if (own.length === 0) return { met: false, detail: 'No budget line is linked to this campaign.' };
  const rows = own.map((l) => reconcile(actualForPeriod(l, YEAR_TO_DATE), sapForPeriod(ctx.extract, l.id, YEAR_TO_DATE), ctx.tolerancePct));
  if (rows.every((r) => r.actual === 0 && r.sap === 0)) return { met: false, detail: 'Nothing has been posted to reconcile yet.' };
  const out = rows.find((r) => !r.withinTolerance);
  if (out) return { met: false, detail: `Actuals differ from the finance extract by ${Math.abs(out.differencePct ?? 0).toFixed(1)}%, outside the ${ctx.tolerancePct.toFixed(1)}% tolerance.` };
  return { met: true, detail: `Actuals match the finance extract within ${ctx.tolerancePct.toFixed(1)}%.` };
}

/** FR-7.1.05, read by this page and by the transition gate on the campaign record. */
export function closeOutState(campaignId: string, ctx: CloseOutContext): CloseOutState {
  const review = reviewCheck(campaignId, ctx.reviews);
  const budget = budgetCheck(campaignId, ctx);
  return { review, budget, blocked: !review.met || !budget.met };
}

/* ------------------------------------------------------------------ */
/* KPI tiles                                                           */
/* ------------------------------------------------------------------ */

export interface ExecutionTileInput {
  health: readonly Pick<CampaignHealthRow, 'status'>[];
  pendingApprovals: number;
  overdueApprovals: number;
  waitingTasks: number;
  /** EXEC-006: open tasks past their due date. */
  overdueTasks?: number;
}

/** EXEC-008: the share of campaigns on track the tile is held to. */
export const ON_TRACK_TARGET_PCT = 80;

export function executionTiles({ health, pendingApprovals, overdueApprovals, waitingTasks, overdueTasks = 0 }: ExecutionTileInput): GovernedTileView[] {
  const late = health.filter((h) => h.status === 'Late').length;
  const onTrack = health.filter((h) => h.status === 'On track').length;
  const onTrackPct = health.length > 0 ? (onTrack / health.length) * 100 : null;
  const common = {
    version: HEALTH_RULE_VERSION,
    trend: null,
    confidence: 'Modelled',
    periodLabel: `As of ${fmtDate(TODAY)}`,
    lastRefreshAt: DEMO_NOW_ISO,
    /* EXEC-008 (XC-DEMO): the tiles carry no source line. */
    sourceLabel: '',
    stale: false,
  } as const;
  return [
    {
      ...common,
      name: 'Campaigns on track',
      definition: `Share of the campaigns in this view that are on track, against a target of ${ON_TRACK_TARGET_PCT}%. ${HEALTH_RULE_TEXT}`,
      unitLabel: `Target ${ON_TRACK_TARGET_PCT}%`,
      valueText: onTrackPct === null ? 'No campaigns' : `${Math.round(onTrackPct)}% (${onTrack} of ${health.length})`,
      status: onTrackPct === null || onTrackPct >= ON_TRACK_TARGET_PCT ? 'On track' : 'At risk',
    },
    {
      ...common,
      name: 'Late campaigns',
      definition: 'Campaigns with a milestone past its date, or running past their end date. Each raises one alert to its owner, the Brand Manager and the Chief Executive.',
      unitLabel: 'per campaign',
      valueText: String(late),
      status: late > 0 ? 'At risk' : 'On track',
    },
    {
      ...common,
      name: 'Approvals awaiting decision',
      definition: 'Assets submitted and not yet decided. Overdue means past the deadline set by the risk tier.',
      unitLabel: overdueApprovals > 0 ? `per approval, ${overdueApprovals} overdue` : 'per approval',
      valueText: String(pendingApprovals),
      status: overdueApprovals > 0 ? 'Off track' : pendingApprovals > 0 ? 'At risk' : 'On track',
    },
    {
      ...common,
      name: 'Tasks waiting on a dependency',
      definition: 'Open tasks that cannot be marked done until another task is.',
      unitLabel: 'per task',
      valueText: String(waitingTasks),
      status: 'No target',
    },
    {
      ...common,
      name: 'Overdue tasks',
      definition: 'Open tasks past their due date. Each one puts its campaign at risk.',
      unitLabel: 'per task',
      valueText: String(overdueTasks),
      status: overdueTasks > 0 ? 'At risk' : 'On track',
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface ExecutionSeed {
  records: ExecutionRecord[];
  tasks: ExecutionTask[];
  taskLog: TaskLogEntry[];
  approvals: ExecutionApproval[];
  healthLog: HealthLogEntry[];
}

const pad = (n: number): string => String(n).padStart(3, '0');
const pickOf = <T>(items: readonly T[], key: string): T | undefined => items[Math.floor(stableFraction(key) * items.length)];

const MILESTONE_PLANS: Record<CalendarKind, readonly { name: string; at: number }[]> = {
  'Account plan': [
    { name: 'Account plan agreed with the buying committee', at: 0.15 },
    { name: 'Account plan mid-point review', at: 0.5 },
    { name: 'Procurement checkpoint', at: 0.75 },
    { name: 'Account plan readout to the sponsor', at: 1 },
  ],
  'Product launch': [
    { name: 'Launch readiness review', at: 0.1 },
    { name: 'Launch day', at: 0.35 },
    { name: 'Channel sell-in complete', at: 0.7 },
    { name: 'Post-launch check', at: 1 },
  ],
  Seasonal: [
    { name: 'Seasonal calendar locked', at: 0.1 },
    { name: 'Season opens', at: 0.3 },
    { name: 'Peak week', at: 0.7 },
    { name: 'Season closes', at: 1 },
  ],
};

const activityCount = (db: SeedDB, campaignId: string): number =>
  db.campaignActivities.filter((a) => a.campaignId === campaignId).length;

/** Busiest first, so the late case has several tasks and one alert still fires. */
function liveByActivity(db: SeedDB): Campaign[] {
  return db.campaigns
    .filter((c) => c.status === 'Live')
    .sort((a, b) => activityCount(db, b.id) - activityCount(db, a.id) || trailingNumber(a.id) - trailingNumber(b.id));
}

const NOT_YET_LIVE: readonly CampaignStatus[] = ['Approved', 'Planned', 'In Approval', 'Draft'];

/** Approved leads because it is one step from Live, where the block shows at once. */
function campaignLeftWithoutFocus(campaigns: readonly Campaign[]): Campaign | undefined {
  for (const status of NOT_YET_LIVE) {
    const pool = campaigns.filter((c) => c.status === status);
    const pick = pool.find((c) => !c.strategyId) ?? pool[0];
    if (pick) return pick;
  }
  return undefined;
}

/** A campaign with no strategy takes a stable focus area, so only the seeded case is left blank. */
function focusAreaFor(campaign: Campaign, edb: EnterpriseDB, pack: DemoPackId): string {
  /* STRAT-004: a company focus area has no strategy, so it is never a campaign's by default. */
  const mapped = campaign.strategyId ? edb.focusAreas.find((f) => f.strategyId === campaign.strategyId) : undefined;
  /* CAMP-007: a campaign with no strategy serves its own brand's focus area (its market's
     first), never another brand's. Only packs whose focus areas name a brand are affected. */
  const ownBrand = edb.focusAreas.filter((f) => f.planBrandId === campaign.brandId);
  const brandMapped = ownBrand.find((f) => f.planRegionId !== undefined && campaign.regionIds.includes(f.planRegionId)) ?? ownBrand[0];
  return (mapped ?? brandMapped ?? pickOf(edb.focusAreas, `${pack}:${campaign.id}:focus`))?.id ?? '';
}

function goalFor(campaign: Campaign, focusAreaId: string, edb: EnterpriseDB, pack: DemoPackId, db: SeedDB): string {
  const applicable = kpisForBrand(campaign.brandId, edb).map((k) => k.id);
  /* CAMP-007: a goal written for another market ("… Silk Hair India net sales budget") is not a US campaign's goal. */
  const otherMarkets = db.regions
    .filter((r) => !campaign.regionIds.includes(r.id))
    .map((r) => new RegExp(`\\b${r.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`));
  const inMarket = (title: string): boolean => !otherMarkets.some((name) => name.test(title));
  const active = edb.goals.filter((g) => g.focusAreaId === focusAreaId && g.status === 'Active');
  const local = active.filter((g) => inMarket(g.title));
  const pool = local.length > 0 ? local : active;
  const fitting = pool.filter((g) => applicable.includes(g.kpiId));
  return pickOf(fitting.length > 0 ? fitting : pool, `${pack}:${campaign.id}:goal`)?.id ?? '';
}

function milestonesFor(campaign: Campaign, calendar: CalendarKind, pack: DemoPackId): Milestone[] {
  const { accounts, plans } = getAccountsSeed(pack);
  const account = accounts.find((a) => a.brandIds.includes(campaign.brandId) && plans.some((p) => p.accountId === a.id));
  const plan = calendar === 'Account plan' ? plans.find((p) => p.accountId === account?.id) : undefined;
  const span = daysBetween(campaign.startDate, campaign.endDate);
  return MILESTONE_PLANS[calendar].map((step, index) => {
    const dueOn = addDays(campaign.startDate, Math.round(span * step.at));
    const reached = isClosedStatus(campaign.status) || dueOn < TODAY;
    return {
      id: `${campaign.id}-M${index + 1}`,
      name: plan ? `${step.name}: ${account?.name}` : step.name,
      calendar,
      dueOn,
      reachedOn: reached ? dueOn : null,
      accountPlanId: plan?.id,
    };
  });
}

function buildRecords(
  pack: DemoPackId,
  db: SeedDB,
  edb: EnterpriseDB,
  market: BrandMarketSeed,
  lateId: string | undefined,
  atRiskId: string | undefined,
): ExecutionRecord[] {
  const unlinked = campaignLeftWithoutFocus(db.campaigns);
  const open = db.campaigns.filter((c) => !isClosedStatus(c.status));
  const crossBrand = open.find((c) => c.status === 'Live' && c.brandId === db.brands[0]?.id) ?? open.find((c) => c.status === 'Live');
  const partner = db.brands.find((b) => b.id !== crossBrand?.brandId);

  return db.campaigns.map((campaign) => {
    const model = businessModelOf(campaign.brandId, edb);
    const focusAreaId = campaign.id === unlinked?.id ? '' : focusAreaFor(campaign, edb, pack);
    const byModel = market.personas.filter((p) => model === 'mixed' || p.businessModel === model);
    /* EXEC-004: a campaign targets its own brand's consumers, where the persona says whom it serves. */
    const served = byModel.filter((p) => db.customerPersonas.find((c) => c.id === p.id)?.servesBrandIds?.includes(campaign.brandId));
    const personas = served.length > 0 ? served : byModel;
    const first = pickOf(personas, `${pack}:${campaign.id}:persona`);
    const second = personas.find((p) => p.id !== first?.id);
    const milestones = milestonesFor(campaign, calendarOf(model, campaign.campaignType), pack);

    if (campaign.id === lateId) {
      const slipped = milestones.filter((m) => m.dueOn < TODAY).pop();
      if (slipped) slipped.reachedOn = null;
    }
    if (campaign.id === atRiskId) {
      const coming = milestones.find((m) => !m.reachedOn);
      if (coming) coming.dueOn = addDays(TODAY, 3);
    }

    return {
      id: campaign.id,
      focusAreaId,
      goalId: focusAreaId ? goalFor(campaign, focusAreaId, edb, pack, db) : '',
      personaIds: [first?.id, second?.id].filter((id): id is string => id !== undefined),
      partnerBrandIds: campaign.id === crossBrand?.id && partner ? [partner.id] : [],
      milestones,
    };
  });
}

function buildTasks(pack: DemoPackId, db: SeedDB, records: readonly ExecutionRecord[]): ExecutionTask[] {
  const tasks: ExecutionTask[] = [];
  const add = (task: Omit<ExecutionTask, 'id'>): ExecutionTask => {
    const built = { ...task, id: `TSK-${pad(tasks.length + 1)}` };
    tasks.push(built);
    return built;
  };
  const unlinked = records.find((r) => !r.focusAreaId)?.id;
  const people = routablePeople(pack);
  /* Added after every other task, so the seeded task ids stay as they were. */
  const photoTasks: Omit<ExecutionTask, 'id'>[] = [];

  for (const campaign of db.campaigns) {
    const record = recordOf(campaign.id, records);
    const closed = isClosedStatus(campaign.status);
    const running = campaign.status === 'Live' || campaign.status === 'Paused';

    /* A Done task never waits on an open one, so the chain skips that link. */
    const chain: ExecutionTask[] = [];
    const activities = db.campaignActivities
      .filter((a) => a.campaignId === campaign.id)
      .sort((a, b) => {
        const [left, right] = [a.startDate, b.startDate];
        return left.localeCompare(right, DEFAULT_LOCALE) || trailingNumber(a.id) - trailingNumber(b.id);
      });
    for (const activity of activities) {
      const status = statusFromActivity(activity.status);
      const previous = chain[chain.length - 1];
      chain.push(add({
        campaignId: campaign.id,
        title: activity.name,
        ownerStakeholderId: activity.ownerStakeholderId,
        personaId: '',
        status,
        startDate: activity.startDate,
        dueDate: activity.endDate,
        dependsOn: previous && (status !== 'Done' || previous.status === 'Done') ? [previous.id] : [],
        activityId: activity.id,
        agencyId: activity.agencyId,
      }));
    }

    /* The scenario text wants task owners across personas. One case stays uncovered. EXEC-004:
       the persona work belongs to the brand's Assistant Brand Manager where there is one, else
       to the campaign owner; never to someone outside the campaign team. */
    const assistant = people.find((s) => s.role === 'Assistant Brand Manager' && s.brandIds.includes(campaign.brandId));
    const covered = campaign.id === unlinked ? record.personaIds.slice(0, 1) : record.personaIds;
    /* PLAN-010: adapting the plan for a persona is campaign work, so a Campaign Manager on the brand takes it. */
    const staff = people.filter((s) => s.brandIds.includes(campaign.brandId) && !s.agencyId && s.role !== PMO_ROLE);
    const planners = staff.filter((s) => s.role === 'Campaign Manager');
    for (const personaId of covered) {
      add({
        campaignId: campaign.id,
        title: `Adapt the plan for ${db.customerPersonas.find((p) => p.id === personaId)?.name ?? personaId}`,
        /* EXEC-004 first (the brand's Assistant Brand Manager, e.g. Silk Hair); else PLAN-010 (a Campaign Manager on the brand). */
        ownerStakeholderId: assistant?.id ?? pickOf(planners.length > 0 ? planners : staff, `${pack}:${campaign.id}:${personaId}`)?.id ?? campaign.ownerStakeholderId,
        personaId,
        status: closed ? 'Done' : running ? 'In progress' : 'To do',
        startDate: campaign.startDate,
        dueDate: addDays(campaign.startDate, Math.round(daysBetween(campaign.startDate, campaign.endDate) / 2)),
        dependsOn: [],
      });
    }

    /* Report R36: a store activation gets its shelf photo task, owned by the store's Store Manager. */
    const storeManager = people.find((p) => p.role === 'Store Manager');
    for (const activity of activities.filter((a) => (a as { storeId?: string }).storeId)) {
      if (!storeManager || closed) continue;
      photoTasks.push({
        campaignId: campaign.id,
        title: `Shelf photo proof: ${activity.name}`,
        ownerStakeholderId: storeManager.id,
        personaId: '',
        status: 'To do',
        startDate: activity.startDate,
        dueDate: activity.endDate,
        dependsOn: [],
        activityId: activity.id,
      });
    }

    const allDone = chain.every((t) => t.status === 'Done');
    add({
      campaignId: campaign.id,
      title: `Prepare the post-launch review for ${campaign.name}`,
      ownerStakeholderId: campaign.ownerStakeholderId,
      personaId: '',
      status: closed && allDone ? 'Done' : 'To do',
      startDate: addDays(campaign.endDate, -7),
      dueDate: campaign.endDate,
      dependsOn: chain.map((t) => t.id),
    });
  }
  for (const task of photoTasks) add(task);
  return tasks;
}

function campaignForAsset(asset: Asset, db: SeedDB): Campaign | undefined {
  const pool = db.campaigns.filter((c) => c.brandId === asset.brandId && !isClosedStatus(c.status));
  const contentIds = new Set(db.contentVersions.filter((v) => v.assetIds?.includes(asset.id)).map((v) => v.contentId));
  const linked = pool.find((c) => db.contents.some((x) => x.campaignId === c.id && contentIds.has(x.id)));
  return linked ?? pool.find((c) => c.status === 'Live') ?? pool[0];
}

/** One asset per tier on every pack, one overdue, and one already rejected with its comment. */
function buildApprovals(
  pack: DemoPackId,
  db: SeedDB,
  edb: EnterpriseDB,
  market: BrandMarketSeed,
  tasks: ExecutionTask[],
): Pick<ExecutionSeed, 'approvals' | 'taskLog'> {
  const ctx: RiskContext = { rules: market.rules as RuleRecord[], claims: market.claims as Claim[], brandCards: market.brandCards, edb };
  const overlays: readonly AssetClaimsRecord[] = getGuardrailsSeed(pack).assetClaims;
  const overlaid = overlays.flatMap((overlay) => {
    const asset = db.assets.find((a) => a.id === overlay.id);
    return asset ? [{ asset, overlay: assetInputOf(overlay) }] : [];
  });
  const plain = db.assets.find(
    (a) =>
      !overlays.some((o) => o.id === a.id) &&
      (a.status === 'Approved' || a.status === 'In Use') &&
      campaignForAsset(a, db) !== undefined &&
      assessAsset(a, BLANK_ASSET_CLAIMS, ctx).tier === 'low',
  );
  const cases = [...overlaid, ...(plain ? [{ asset: plain, overlay: BLANK_ASSET_CLAIMS }] : [])].map((item) => ({
    ...item, assessment: assessAsset(item.asset, item.overlay, ctx),
  }));
  const high = cases.filter((c) => c.assessment.tier === 'high');
  const [overdueCase, rejectedCase] = [high[0], high[high.length - 1]];

  /* EXEC-001: the brand's own Brand Manager is an overlay person, so route over everyone. */
  const people = routablePeople(pack);
  const approvals: ExecutionApproval[] = [];
  const taskLog: TaskLogEntry[] = [];
  const logMove = (entry: Omit<TaskLogEntry, 'id'>): void => {
    taskLog.push({ ...entry, id: `TLG-${pad(taskLog.length + 1)}` });
  };

  for (const item of cases) {
    const { asset, assessment } = item;
    const campaign = campaignForAsset(asset, db);
    /* CAMP-007, EXEC-001: where the brand's own Brand Manager owns the campaign and is also its
       approver, the Campaign Manager submits the release and the Brand Manager decides it. */
    const natural = campaign && approverFor(assessment.tier, campaign.brandId, [], people);
    const runner = db.stakeholders.find((s) => s.role === 'Campaign Manager');
    const submitterId = campaign && natural?.stakeholderId === campaign.ownerStakeholderId && runner ? runner.id : campaign?.ownerStakeholderId ?? '';
    const approver = campaign && approverFor(assessment.tier, campaign.brandId, [submitterId], people);
    if (!campaign || !approver) continue;

    const rejected = item === rejectedCase && high.length > 1;
    const taskId = `TSK-${pad(tasks.length + 1)}`;
    const approvalId = `EXA-${pad(approvals.length + 1)}`;
    const submittedAt = `${addDays(TODAY, item === overdueCase ? -4 : rejected ? -1 : 0)}T09:00:00Z`;
    const decidedAt = `${TODAY}T09:00:00Z`;
    const comment = rejected ? `Fix this before resubmitting. ${assessment.conflicts[0]?.message ?? ''}`.trim() : '';

    tasks.push({
      id: taskId,
      campaignId: campaign.id,
      title: `Clear ${asset.filename} for release`,
      ownerStakeholderId: submitterId,
      personaId: '',
      status: rejected ? 'In progress' : 'In approval',
      startDate: addDays(TODAY, -7),
      dueDate: addDays(TODAY, 7),
      dependsOn: [],
      assetId: asset.id,
      returned: rejected ? { approvalId, comment, byStakeholderId: approver.stakeholderId, at: decidedAt } : undefined,
    });
    approvals.push({
      id: approvalId,
      taskId,
      campaignId: campaign.id,
      assetId: asset.id,
      brandId: campaign.brandId,
      tier: assessment.tier,
      route: assessment.route,
      routeReason: assessment.routeReason,
      conflicts: assessment.conflicts,
      approverRole: approver.role,
      approverStakeholderId: approver.stakeholderId,
      requesterStakeholderId: submitterId,
      submittedAt,
      dueAt: hoursAfter(submittedAt, TIER_ROUTES[assessment.tier].deadlineHours),
      status: rejected ? 'Rejected' : 'Pending',
      decidedAt: rejected ? decidedAt : undefined,
      decidedBy: rejected ? approver.stakeholderId : undefined,
      comment,
    });
    const move = { taskId, campaignId: campaign.id, via: 'Approval', actorStakeholderId: submitterId } as const;
    logMove({ ...move, from: 'In progress', to: 'In approval', at: submittedAt, note: `Routed as ${assessment.tier} risk to ${approver.role}.` });
    if (rejected) logMove({ ...move, from: 'In approval', to: 'In progress', actorStakeholderId: approver.stakeholderId, at: decidedAt, note: `Rejected: ${comment}` });
  }
  return { approvals, taskLog };
}

/**
 * What the log already knows. The late case last read at risk, so its change to
 * late is still to be noticed: the watcher does that once, on first opening.
 */
function buildHealthLog(
  db: SeedDB,
  records: readonly ExecutionRecord[],
  lines: readonly PlanLine[],
  lateId: string | undefined,
): HealthLogEntry[] {
  const at = `${addDays(TODAY, -1)}T09:00:00Z`;
  return db.campaigns.flatMap((campaign) => {
    const health = campaignHealthOf(campaign, recordOf(campaign.id, records), lines);
    if (campaign.id !== lateId && health.status !== 'At risk') return [];
    const reason = campaign.id === lateId ? 'A milestone was coming due.' : (health.reasons[0]?.text ?? '');
    return [{ id: `HLG-${campaign.id}-1`, campaignId: campaign.id, sequence: 1, from: 'On track' as const, to: 'At risk' as const, at, reason }];
  });
}

const cache = new Map<DemoPackId, ExecutionSeed>();

export function getExecutionSeed(pack: DemoPackId = activeDemoPackId()): ExecutionSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const market = getBrandMarketSeed(pack);
  const [late, atRisk] = liveByActivity(db);
  const records = buildRecords(pack, db, edb, market, late?.id, atRisk?.id);
  const tasks = buildTasks(pack, db, records);
  const built: ExecutionSeed = {
    records,
    tasks,
    ...buildApprovals(pack, db, edb, market, tasks),
    healthLog: buildHealthLog(db, records, getPlanningSeed(pack).planLines, late?.id),
  };
  cache.set(pack, built);
  return built;
}
