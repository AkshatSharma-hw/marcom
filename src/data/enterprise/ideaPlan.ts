/**
 * WF-001 variant (IDEA-001, IDEA-002). A promoted idea enters the same chain as a planning
 * request: its draft campaign carries the idea's own focus area, goal and KPI and is owned by
 * the brand's Brand Manager, and a plan request is raised for the budget estimate. Promoted by
 * the CMO, the promotion is the CMO's decision, so the request enters the annual plan at once
 * and its line waits on finance (FIN-007); promoted by anyone else, it waits on the CMO like
 * any submitted request. The rules for the steps after that are the planning ones.
 */

import type { Idea, Notification, Stakeholder } from '@/data/types';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import {
  NEUTRAL_SCORES, PLAN_APPROVER_ROLE, holderOfRole, scoreRequest,
  type PlanRequest, type ScoreWeights,
} from './planning';
import { linkableGoals } from './strategy';
import type { FocusArea, Goal } from './types';

/** Seen on the request and the plan line it opens. */
export const IDEA_OUTPUT_TYPE = 'Campaign from an idea';

/**
 * IDEA-001: the idea's own strategy link. The focus area its brand and market plan under
 * (IDE-009, Sparkle Dish in the UK: "Multi-buy reduction in UK grocery"), or the brand's one
 * focus area; the first active goal under it. Empty when the brand plans none.
 */
export function ideaPlanLinks(
  idea: Pick<Idea, 'brandId' | 'regionId'>,
  focusAreas: readonly Pick<FocusArea, 'id' | 'planBrandId' | 'planRegionId'>[],
  goals: Goal[],
): { focusAreaId: string; goalId: string } {
  const own = focusAreas.filter((f) => f.planBrandId === idea.brandId);
  const focus = own.find((f) => f.planRegionId === idea.regionId) ?? (own.length === 1 ? own[0] : undefined);
  const goal = focus ? linkableGoals(goals).find((g) => g.focusAreaId === focus.id) : undefined;
  return { focusAreaId: focus?.id ?? '', goalId: goal?.id ?? '' };
}

type Person = Pick<Stakeholder, 'id' | 'role' | 'name' | 'brandIds'>;

/** IDEA-002: who may own a promoted campaign: the brand's Brand Managers and Campaign Managers. */
export function ideaOwnerOptions<T extends Person>(people: readonly T[], brandId: string): T[] {
  return people.filter((p) => (p.role === 'Brand Manager' || p.role === 'Campaign Manager') && p.brandIds.includes(brandId))
    .sort((a, b) => (a.role === b.role ? a.brandIds.length - b.brandIds.length : a.role === 'Brand Manager' ? -1 : 1));
}

/** IDEA-002: the brand's Brand Manager (the one holding the fewest brands) owns it by default. */
export function defaultIdeaOwner(people: readonly Person[], brandId: string, promoterId: string): string {
  return holderOfRole(people, 'Brand Manager', brandId)?.id ?? promoterId;
}

export interface IdeaRequestInput {
  name: string;
  /** Held. */
  budget: number;
  ownerId: string;
  promoterId: string;
  promoterRole: string;
  campaignId: string;
  focusAreaId: string;
  goalId: string;
  /** ISO date: the campaign's start, which the money is needed by. */
  requiredBy: string;
  weights: ScoreWeights;
  at?: string;
}

/**
 * The plan request a promoted idea raises. The CMO's own promotion is the CMO's decision, so
 * it is Approved and carries its plan line; anyone else's is Submitted and waits on the CMO.
 */
export function requestFromIdea(
  idea: Pick<Idea, 'id' | 'brandId' | 'regionId'>,
  input: IdeaRequestInput,
): { request: Omit<PlanRequest, 'id'>; approved: boolean } {
  const at = input.at ?? DEMO_NOW_ISO;
  const approved = input.promoterRole === PLAN_APPROVER_ROLE;
  const base: Omit<PlanRequest, 'id'> = {
    name: input.name,
    goalId: input.goalId,
    focusAreaId: input.focusAreaId,
    outputType: IDEA_OUTPUT_TYPE,
    requestedBudget: input.budget,
    ownerStakeholderId: input.ownerId,
    requesterStakeholderId: input.promoterId,
    requiredBy: input.requiredBy,
    brandId: idea.brandId,
    regionIds: [idea.regionId],
    status: 'Submitted',
    scores: { ...NEUTRAL_SCORES },
    attachments: [],
    channelKind: '',
    locked: false,
    ideaId: idea.id,
    campaignId: input.campaignId,
    savedAt: at,
  };
  if (!approved) return { request: base, approved };
  return {
    request: { ...base, status: 'Approved', decidedBy: input.promoterId, decidedAt: at, scoreAtDecision: scoreRequest(base.scores, input.weights) },
    approved,
  };
}

/** Opens the campaign, like the other campaign notices (subject Campaign). */
export const IDEA_CAMPAIGN_PREFIX = 'NTF-CMP-IDE-';

/**
 * WF-001 variant. The owner is told: "<campaign> was created from idea <title> by <promoter>.
 * It is a draft owned by you." Nobody is told of their own campaign.
 */
export function ideaCampaignNotice(input: {
  campaignId: string;
  campaignName: string;
  ideaTitle: string;
  creatorId: string;
  creatorName: string;
  ownerId: string;
  at?: string;
}): Notification | null {
  const { campaignId, campaignName, ideaTitle, creatorId, creatorName, ownerId, at = DEMO_NOW_ISO } = input;
  if (!ownerId || ownerId === creatorId) return null;
  return {
    id: `${IDEA_CAMPAIGN_PREFIX}${campaignId}-${ownerId}`,
    recipientStakeholderId: ownerId,
    notifKind: 'assignment',
    subjectEntity: 'Campaign',
    subjectId: campaignId,
    message: `${campaignName} was created from idea ${ideaTitle} by ${creatorName}. It is a draft owned by you.`,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  };
}
