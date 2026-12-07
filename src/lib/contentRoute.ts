/**
 * CONT-005: a content item's approval route, stage by stage.
 *
 * The item's workflow names its stages in order. Price-promotion copy (a price-off, a
 * percentage off, a multi-buy) also passes a Claims review by Claims Counsel before the
 * brand approval, so price copy never reaches a shelf without legal review. Approving a
 * stage opens the next one and the item stays In Review; only the last stage approves it.
 */
import type { Approval, Content, Notification, Stakeholder, Workflow, WorkflowStage } from '@/data/types';
import { narrowestHolder } from '@/data/enterprise/orgApproval';

/** The claims stage, held by the legal reviewer (Meridian's seed). Only a pack that defines it routes to it. */
export const CLAIMS_REVIEW_STAGE_ID = 'WFS-030';

const PRICE_PROMOTION = /price[- ]?off|\d+\s?%\s?off|multi[- ]?buy|buy \d+,? get|half price/i;

/** Copy that states a price or a promotion mechanic. */
export function isPricePromotion(content: Pick<Content, 'title'>, body = ''): boolean {
  return PRICE_PROMOTION.test(`${content.title} ${body}`);
}

/** The stages this item passes, in order. */
export function contentRoute(
  content: Pick<Content, 'title' | 'workflowId'>,
  body: string,
  workflows: readonly Workflow[],
  stages: readonly WorkflowStage[],
): WorkflowStage[] {
  const workflow = workflows.find((w) => w.id === content.workflowId);
  const route = (workflow?.stageIds ?? [])
    .map((id) => stages.find((s) => s.id === id))
    .filter((s): s is WorkflowStage => Boolean(s));
  const claims = stages.find((s) => s.id === CLAIMS_REVIEW_STAGE_ID);
  if (!claims || !isPricePromotion(content, body) || route.some((s) => s.id === claims.id)) return route;
  /* Before the brand approval, which is the last stage. */
  const at = Math.max(route.length - 1, 0);
  return [...route.slice(0, at), claims, ...route.slice(at)];
}

/** The stage after this one on the item's route, or undefined when it was the last. */
export function nextContentStage(route: readonly WorkflowStage[], stageId: string): WorkflowStage | undefined {
  const at = route.findIndex((s) => s.id === stageId);
  return at < 0 ? undefined : route[at + 1];
}

/** "Claims review (Claims Counsel)": the stage and who holds it. */
export const stageWithHolder = (stage: Pick<WorkflowStage, 'name'>, holderName?: string): string =>
  holderName ? `${stage.name} (${holderName.split(',')[0]})` : stage.name;

/** The person the next stage reaches: the narrowest holder of its role on the brand. */
export function stageApprover<T extends Pick<Stakeholder, 'id' | 'role' | 'brandIds'>>(
  stage: Pick<WorkflowStage, 'assigneeRole'>,
  brandId: string,
  people: readonly T[],
  ownerId?: string,
): T | undefined {
  return narrowestHolder(people.filter((p) => p.role === stage.assigneeRole && p.brandIds.includes(brandId) && p.id !== ownerId));
}

/** The approval row that opens the next stage, at `now`. */
export function nextStageApproval(input: {
  previous: Pick<Approval, 'subjectEntity' | 'subjectId' | 'subjectVersionId'>;
  stage: WorkflowStage;
  approverId: string;
  now: string;
}): Omit<Approval, 'id'> {
  const { previous, stage, approverId, now } = input;
  return {
    subjectEntity: previous.subjectEntity,
    subjectId: previous.subjectId,
    ...(previous.subjectVersionId ? { subjectVersionId: previous.subjectVersionId } : {}),
    workflowStageId: stage.id,
    approverStakeholderId: approverId,
    status: 'Requested',
    slaDueAt: new Date(Date.parse(now) + stage.slaHours * 3_600_000).toISOString(),
    createdAt: now,
    updatedAt: now,
  };
}

/** CONT-005: the bell prefix for a content stage that opened on its approver. */
export const CONTENT_STAGE_NOTICE_PREFIX = 'NTF-CNT-STAGE-';

/**
 * CONT-005 (decided). The approver of the stage that opens next is told on their bell, so
 * Claims Counsel hears of the Claims review on price-promotion copy: "CNT-024 Silk Hair 2+1
 * shelf talker is waiting on your Claims review." It opens Approvals.
 */
export function contentStageNotice(input: {
  approvalId: string;
  approverId: string;
  content: Pick<Content, 'id' | 'title'>;
  stage: Pick<WorkflowStage, 'name'>;
  now: string;
}): Notification {
  const { approvalId, approverId, content, stage, now } = input;
  return {
    id: `${CONTENT_STAGE_NOTICE_PREFIX}${approvalId}`,
    recipientStakeholderId: approverId,
    notifKind: 'approval-due',
    subjectEntity: 'Approval',
    subjectId: approvalId,
    message: `${content.id} ${content.title} is waiting on your ${stage.name}.`,
    read: false,
    at: now,
    createdAt: now,
    updatedAt: now,
  };
}
