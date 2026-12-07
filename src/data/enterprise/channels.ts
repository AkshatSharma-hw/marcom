/**
 * M5.1 Channel Strategy and Mix Planning.
 *
 * The register itself is the shared record in `channelCreative.ts`. This file holds
 * what only the planner needs: channel lines, segment budgets, the brand,
 * performance and test reserve split, and the period facts the comparison reads.
 *
 * One rule carries the money: `allocateSegment`. Stage totals, segment totals,
 * shares and channel budgets all come from it, so they cannot disagree. An approved
 * line holds its amount and the open lines share what is left by weight, which is
 * why M7.3 can treat `budget` on an approved line as a fixed maximum.
 *
 * Seeded states exist so each acceptance check has something to show, on every
 * brand of every pack:
 *   - a line with no review date, which receives no budget (FR-5.1.03)
 *   - a channel above the reserve limit, waiting on an approver (FR-5.1.04)
 *   - a segment with no budget yet, when the brand has four or more (FR-5.1.02)
 *   - lines set for one persona (Scenario Coverage, M5.1)
 */

import { usdPerUnit } from '@/lib/money';
import { convertsForDisplay, fmtMoneyIn } from '@/lib/money';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import { demoQuarterStart, quarterLabelOf } from '@/lib/demoClock';
import type { AppRole, Notification, SeedDB, Stakeholder } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDate, fmtDateShort } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { canSeeBudgetLine } from '@/lib/budgetAccess';
import { withOrgRights } from '@/lib/orgRoles';
import { OWN_DECISION_REFUSAL, isOwnDecision } from './orgApproval';
import { fmtMoney } from './accounts';
import { planFundingSegments, type TargetSegment } from './brandMarket';
import { PACK_PROFILES } from './packProfiles';
import {
  canUseInPlan,
  getChannelCreativeSeed,
  selectableChannels,
  type ChannelRegisterEntry,
} from './channelCreative';
import { businessModelOf, channelAppliesTo, getEnterpriseDB, kpisForBrand } from './index';
import { ENTERPRISE_CURRENCY, trendFor, type GovernedTileView } from './scorecard';
import { segmentInScope } from './stp';
import { splitExact, stableFraction } from './strategy';
import type { BusinessModel, ChannelProfile, EnterpriseDB, ModelApplicability, PesoClass } from './types';
import { TRADE_ONLY_CHANNEL_KINDS, sellsThroughRetail } from './vocabulary';

/** Fixed so M7.3 and M5.3 can read the lines. */
export const CHANNEL_COLLECTIONS = {
  lines: 'channels.lines',
  segmentBudgets: 'channels.segmentBudgets',
  splits: 'channels.splits',
  limits: 'channels.reserveLimits',
  signoffs: 'channels.signoffs',
} as const;

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's demand generation director, shown as the budget approver (CHAN-004): approves lines and channel budgets. */
export const DEMAND_GEN_DIRECTOR_ROLE: AppRole = 'CMO';
/** The spec's paid media lead: edits any channel's plan. */
export const PAID_MEDIA_LEAD_ROLE: AppRole = 'Campaign Manager';
/** The spec's finance partner: reviews, and changes nothing else. */
export const FINANCE_PARTNER_ROLE: AppRole = 'Executive';
/** WF-010 step 1: the Marketing Finance Analyst hears of each split change. */
export const SPLIT_FINANCE_ROLE: AppRole = 'Finance Analyst';

export const ROLE_NOTE =
  "The budget approver is the CMO and the paid media lead is the Campaign Manager. A channel lead is that channel's owner in the register. The finance partner is the Executive.";

/**
 * The Brand Manager adds and edits channel plans. The Assistant Brand Manager and the Trade
 * Marketing Specialist read them only (CHAN-002, CHAN-006): their rows carry channels V.
 */
const CHANNEL_CREATE_ROLES: readonly AppRole[] = withOrgRights<AppRole>([DEMAND_GEN_DIRECTOR_ROLE, PAID_MEDIA_LEAD_ROLE], 'channels', 'C');
/**
 * CHAN-010 (**Assumption**): the Paid Media Manager buys the paid media the plan funds, so it
 * edits a held brand's paid media lines (programmatic, retail media, paid social) and no
 * other channel's. Its channels E right is read through `PAID_MEDIA_KINDS`, not this list.
 */
export const PAID_MEDIA_MANAGER_ROLE: AppRole = 'Paid Media Manager';
export const PAID_MEDIA_KINDS: readonly string[] = ['programmatic', 'retail-media', 'social'];
const CHANNEL_EDIT_ROLES: readonly AppRole[] = withOrgRights<AppRole>([DEMAND_GEN_DIRECTOR_ROLE, PAID_MEDIA_LEAD_ROLE], 'channels', 'E')
  .filter((role) => role !== PAID_MEDIA_MANAGER_ROLE);
/** M5.1: the VP of Retail decides trade plans, the VP of Digital Marketing digital ones. */
const CHANNEL_APPROVER_ROLES: readonly AppRole[] = withOrgRights<AppRole>([DEMAND_GEN_DIRECTOR_ROLE], 'channels', 'A');

/** The CMO holds every brand. Everyone else sees the brands they are assigned (SC-04). */
export function visibleBrandIds(
  role: AppRole,
  actorBrandIds: readonly string[],
  brands: readonly { id: string }[],
): string[] {
  return brands.map((b) => b.id).filter((id) => role === DEMAND_GEN_DIRECTOR_ROLE || actorBrandIds.includes(id));
}

export interface ChannelScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

/**
 * The brands a plan can be opened for. A plan belongs to a brand, so business unit
 * and region narrow the brands on offer, through where each brand has campaigns.
 */
export function brandsInScope(
  held: readonly string[],
  scope: ChannelScope,
  campaigns: Pick<SeedDB['campaigns'][number], 'brandId' | 'businessUnitId' | 'regionIds'>[],
): string[] {
  const { brandId, businessUnitId, regionId } = scope;
  return held.filter((id) => {
    if (brandId && id !== brandId) return false;
    if (!businessUnitId && !regionId) return true;
    return campaigns.some(
      (c) =>
        c.brandId === id &&
        (!businessUnitId || c.businessUnitId === businessUnitId) &&
        (!regionId || c.regionIds.includes(regionId)),
    );
  });
}

export function canAddChannel(role: AppRole): boolean {
  return CHANNEL_CREATE_ROLES.includes(role);
}

/** Whether this person is the register's channel lead for this channel. */
const leadsChannel = (channel: Pick<ChannelRegisterEntry, 'ownerStakeholderId'>, actorId: string): boolean =>
  isOwnDecision(actorId, channel.ownerStakeholderId);

/**
 * CHAN-012. A register channel is shared by every brand that plans from it, so only its
 * channel lead (the owner in the register) and the CMO change it. A role's channels E
 * right does not reach the register: that right is for a brand's own plan, below.
 */
export function canEditChannel(
  role: AppRole,
  channel: Pick<ChannelRegisterEntry, 'ownerStakeholderId'>,
  actorId: string,
): boolean {
  return role === DEMAND_GEN_DIRECTOR_ROLE || leadsChannel(channel, actorId);
}

/** "Not classified · ask Campaign Manager, Meridian Marketing", for whoever may not classify it. */
export const askOwnerText = (ownerName: string): string => `Not classified · ask ${ownerName}`;

export const REGISTER_EDIT_REFUSAL = "Only this channel's owner and the CMO change a register channel.";

/**
 * CHAN-002, CHAN-006. The one owner rule for a brand's plan: its lines, their weights and
 * each channel's split. The plan belongs to the brand's Brand Manager, the Campaign
 * Manager as paid media lead and the CMO, each on a brand they hold; a channel lead also
 * edits the lines on their own channel. A role that reads the plan's money masked never
 * gets an edit form, since it would edit figures it cannot see.
 */
export function canEditLine(
  role: AppRole,
  channel: Pick<ChannelRegisterEntry, 'ownerStakeholderId'> & { kind?: string },
  actorId: string,
  brandId: string,
  actorBrandIds: readonly string[],
): boolean {
  if (!canSeeBudgetLine(role)) return false;
  if (role === DEMAND_GEN_DIRECTOR_ROLE) return true;
  if (!actorBrandIds.includes(brandId)) return false;
  if (role === PAID_MEDIA_MANAGER_ROLE) return PAID_MEDIA_KINDS.includes(channel.kind ?? '') || leadsChannel(channel, actorId);
  return CHANNEL_EDIT_ROLES.includes(role) || leadsChannel(channel, actorId);
}

export const PLAN_EDIT_REFUSAL = "Only this brand's Brand Manager, the Campaign Manager and the CMO change its channel plan.";

export function canSetBudget(role: AppRole, brandId: string, actorBrandIds: readonly string[]): boolean {
  return role === DEMAND_GEN_DIRECTOR_ROLE || (role === PAID_MEDIA_LEAD_ROLE && actorBrandIds.includes(brandId));
}

export function canApprove(role: AppRole): boolean {
  return CHANNEL_APPROVER_ROLES.includes(role);
}

export function canReviewBudget(role: AppRole): boolean {
  return role === FINANCE_PARTNER_ROLE;
}

/**
 * CHAN-001, CHAN-009. The page names the CMO as the approver above the reserve limit, so
 * only the CMO signs there, and only the CMO moves the limit: a VP who decides lines
 * cannot lift the limit and so remove the CMO's sign-off.
 */
export const RESERVE_APPROVER_ROLE: AppRole = DEMAND_GEN_DIRECTOR_ROLE;

export function canApproveAboveLimit(role: AppRole): boolean {
  return role === RESERVE_APPROVER_ROLE;
}

export function canSetReserveLimit(role: AppRole): boolean {
  return role === RESERVE_APPROVER_ROLE;
}

export const RESERVE_APPROVER_REFUSAL = `Only the ${RESERVE_APPROVER_ROLE} approves a channel budget above the reserve limit.`;
export const RESERVE_LIMIT_REFUSAL = `Only the ${RESERVE_APPROVER_ROLE} sets the reserve limit.`;
export const RESERVE_REASON_REQUIRED = 'Say why this channel may go above the reserve limit.';

/* ------------------------------------------------------------------ */
/* FR-5.1.01 Channel register                                          */
/* ------------------------------------------------------------------ */

export const PESO_CLASSES: readonly PesoClass[] = ['Paid', 'Earned', 'Shared', 'Owned'];

export const CHANNEL_STATUSES: readonly ChannelRegisterEntry['status'][] = ['Active', 'Planned'];

export const APPLIES_OPTIONS: readonly { value: ModelApplicability; label: string }[] = [
  { value: 'both', label: 'B2B and B2C' },
  { value: 'B2B', label: 'B2B only' },
  { value: 'B2C', label: 'B2C only' },
];

/** The sixteen kinds FR-5.1.01 names, then the channels SC-09 and M5.1's coverage add. */
export const CHANNEL_KINDS: readonly { value: string; label: string }[] = [
  { value: 'email', label: 'Email' },
  { value: 'social', label: 'Social' },
  { value: 'web', label: 'Web' },
  { value: 'press', label: 'Press' },
  { value: 'intranet', label: 'Intranet' },
  { value: 'event', label: 'Event' },
  { value: 'SMS', label: 'SMS' },
  { value: 'print', label: 'Print' },
  { value: 'ads', label: 'Ads' },
  { value: 'programmatic', label: 'Programmatic' },
  { value: 'retail-media', label: 'Retail media' },
  { value: 'podcast', label: 'Podcast' },
  { value: 'affiliate', label: 'Affiliate' },
  { value: 'out-of-home', label: 'Out-of-home' },
  { value: 'direct-mail', label: 'Direct mail' },
  { value: 'sampling', label: 'Sampling' },
  { value: 'influencer', label: 'Influencer' },
  { value: 'abm', label: 'Account-based marketing' },
  { value: 'webinar', label: 'Webinar' },
  { value: 'trade-show', label: 'Trade show' },
  { value: 'analyst-relations', label: 'Analyst relations' },
  { value: 'loyalty', label: 'Loyalty' },
  { value: 'subscription', label: 'Subscription' },
  { value: 'partner', label: 'Partner' },
];

export const kindLabel = (kind: string): string => CHANNEL_KINDS.find((k) => k.value === kind)?.label ?? kind;

/**
 * CHAN-007. The kinds a new or edited channel may take. A company that sells through
 * retailers offers no B2B-only kind but trade shows; a channel keeps the kind it has.
 */
export function kindOptions(current = '', pack: DemoPackId = activeDemoPackId()): readonly { value: string; label: string }[] {
  if (!sellsThroughRetail(pack)) return CHANNEL_KINDS;
  return CHANNEL_KINDS.filter((k) => k.value === current || fixedApplies(k.value, pack) !== 'B2B');
}

const B2B_ONLY_KINDS = ['abm', 'webinar', 'trade-show', 'analyst-relations'];
const B2C_ONLY_KINDS = ['retail-media', 'sampling', 'loyalty', 'subscription'];

/**
 * SC-09. Some kinds carry their tag, so a new trade show cannot be tagged for B2C. CHAN-007:
 * a company that sells through retailers runs trade shows for every brand, as a trade channel.
 */
export function fixedApplies(kind: string, pack: DemoPackId = activeDemoPackId()): ModelApplicability | null {
  if (TRADE_ONLY_CHANNEL_KINDS.includes(kind) && sellsThroughRetail(pack)) return 'both';
  if (B2B_ONLY_KINDS.includes(kind)) return 'B2B';
  if (B2C_ONLY_KINDS.includes(kind)) return 'B2C';
  return null;
}

/** SC-09. A brand does not see a channel that does not apply to it. */
export function registerRows(
  channels: readonly ChannelRegisterEntry[],
  model?: BusinessModel,
): ChannelRegisterEntry[] {
  return channels.filter((c) => !model || channelAppliesTo(c as ChannelProfile, model));
}

export type DraftErrors = Record<string, string | undefined>;

export const hasErrors = (errors: DraftErrors): boolean => Object.values(errors).some(Boolean);

export interface ChannelDraft {
  name: string;
  kind: string;
  peso: PesoClass | '';
  applies: ModelApplicability;
  status: ChannelRegisterEntry['status'];
  ownerStakeholderId: string;
}

export function emptyChannelDraft(ownerStakeholderId: string): ChannelDraft {
  return { name: '', kind: '', peso: '', applies: 'both', status: 'Planned', ownerStakeholderId };
}

export function draftFromChannel(channel: ChannelRegisterEntry): ChannelDraft {
  const { name, kind, peso, applies, status, ownerStakeholderId } = channel;
  return { name, kind, peso, applies, status, ownerStakeholderId };
}

/** A channel in a plan keeps its class and stays open to every brand planning it. */
export function validateChannelDraft(
  draft: ChannelDraft,
  ctx: {
    channels: readonly ChannelRegisterEntry[];
    lines: readonly ChannelLine[];
    channelId?: string;
    modelOf: (brandId: string) => BusinessModel;
  },
): DraftErrors {
  const errors: DraftErrors = {};
  const name = draft.name.trim().toLowerCase();
  if (!name) errors.name = 'Enter a name.';
  else if (ctx.channels.some((c) => c.id !== ctx.channelId && c.name.trim().toLowerCase() === name)) {
    errors.name = 'A channel already has this name.';
  }
  if (!draft.kind) errors.kind = 'Choose a kind.';
  if (!draft.ownerStakeholderId) errors.ownerStakeholderId = 'Choose an owner.';
  const fixed = fixedApplies(draft.kind);
  if (fixed && draft.applies !== fixed) errors.applies = `A ${kindLabel(draft.kind)} channel is ${fixed} only.`;

  const used = ctx.lines.filter((l) => l.channelId === ctx.channelId);
  if (ctx.channelId && used.length > 0) {
    if (draft.peso === '') {
      errors.peso = `${used.length} plan lines use this channel, so it must keep a PESO class.`;
    }
    const narrowed = used.filter((l) => !channelAppliesTo({ applies: draft.applies } as ChannelProfile, ctx.modelOf(l.brandId)));
    if (narrowed.length > 0) errors.applies = `${narrowed.length} plan lines belong to brands this tag would hide it from.`;
  }
  return errors;
}

export function channelFromDraft(draft: ChannelDraft, id: string, base?: ChannelRegisterEntry): ChannelRegisterEntry {
  return { ...base, ...draft, id, name: draft.name.trim(), applies: fixedApplies(draft.kind) ?? draft.applies };
}

/** CHAN-012. Why this person may not save this register channel, or null. A new channel follows `canAddChannel`. */
export function channelSaveRefusal(role: AppRole, actorId: string, channel?: Pick<ChannelRegisterEntry, 'ownerStakeholderId'>): string | null {
  if (!channel) return canAddChannel(role) ? null : 'Your role does not add channels to the register.';
  return canEditChannel(role, channel, actorId) ? null : REGISTER_EDIT_REFUSAL;
}

/** "PESO class none → Paid", one part per field that changed. */
export function channelChanges(
  before: ChannelRegisterEntry,
  after: ChannelRegisterEntry,
  personName: (id: string) => string,
): string[] {
  const fields: { label: string; of: (c: ChannelRegisterEntry) => string }[] = [
    { label: 'Name', of: (c) => c.name },
    { label: 'Kind', of: (c) => kindLabel(c.kind) },
    { label: 'PESO class', of: (c) => c.peso || 'none' },
    { label: 'Applies to', of: (c) => APPLIES_OPTIONS.find((o) => o.value === c.applies)?.label ?? c.applies },
    { label: 'Status', of: (c) => c.status },
    { label: 'Owner', of: (c) => personName(c.ownerStakeholderId) },
  ];
  return fields.filter((f) => f.of(before) !== f.of(after)).map((f) => `${f.label} ${f.of(before)} → ${f.of(after)}`);
}

/**
 * CHAN-012. The owner's bell entry when someone else changes a channel they hold:
 * "<actor> changed Partner marketplace on Oct 31, 2026: PESO class none → Paid."
 * Null when the owner made the change or nothing changed.
 */
export function channelChangeNotice(input: {
  before: ChannelRegisterEntry;
  after: ChannelRegisterEntry;
  actorId: string;
  actorName: string;
  personName: (id: string) => string;
  existingIds: readonly string[];
  at: string;
}): Notification | null {
  const { before, after, actorId, actorName, personName, existingIds, at } = input;
  const owner = before.ownerStakeholderId;
  if (!owner || isOwnDecision(actorId, owner)) return null;
  const changes = channelChanges(before, after, personName);
  if (changes.length === 0) return null;
  const base = `NTF-CHN-REG-${before.id}`;
  return {
    id: `${base}-${existingIds.filter((id) => id.startsWith(`${base}-`)).length + 1}`,
    recipientStakeholderId: owner,
    notifKind: 'assignment',
    subjectEntity: 'Channel',
    subjectId: before.id,
    message: `${actorName} changed ${before.name} on ${fmtDate(at)}: ${changes.join('; ')}.`,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  };
}

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

export const MIX_STAGES = ['awareness', 'consideration', 'conversion', 'loyalty'] as const;
export type MixStage = (typeof MIX_STAGES)[number];

export const STAGE_LABELS: Record<MixStage, string> = {
  awareness: 'Awareness',
  consideration: 'Consideration',
  conversion: 'Conversion',
  loyalty: 'Loyalty',
};

/** Line budgets move in steps of this, so a plan reads in round figures. */
export const BUDGET_UNIT = 100;

export interface SuccessCriterion {
  /** KpiDefinition id, so a B2C line cannot be measured on win rate (SC-10). */
  kpiId: string;
  target: number;
}

export type ChannelLineStatus = 'Draft' | 'Approved';

/**
 * One channel funded for one segment and stage. M7.3 and M5.3 read these.
 * `budget` is in the brand's reporting currency. While a line is `Approved` it does
 * not move, so it is the maximum a campaign may spend; read it with `approvedMaximum`.
 */
export interface ChannelLine {
  id: string;
  brandId: string;
  /** Who added the line. They do not approve it. */
  raisedByStakeholderId?: string;
  /** TargetSegment id. */
  segmentId: string;
  stage: MixStage;
  /** ChannelRegisterEntry id. */
  channelId: string;
  /** Empty applies to every persona in the segment. */
  personaId: string;
  /** Relative share among the segment's open lines. */
  weight: number;
  /** Always the output of `allocateSegment`, never typed in. */
  budget: number;
  hypothesis: string;
  criteria: SuccessCriterion[];
  /** ISO date. Empty keeps the line from receiving budget. */
  reviewDate: string;
  status: ChannelLineStatus;
  approverStakeholderId: string;
  approvedOn: string;
}

/** Budgets are per brand; the channel accounts behind them are shared. */
export interface SegmentBudget {
  id: string;
  brandId: string;
  segmentId: string;
  total: number;
}

/** FR-5.1.04, from X8. The three percentages add up to 100. */
export interface ChannelSplit {
  id: string;
  brandId: string;
  channelId: string;
  brandPct: number;
  performancePct: number;
  testPct: number;
}

/** FR-5.1.04. The most one channel may hold in a brand's plan without an approver. */
export interface ReserveLimit {
  id: string;
  brandId: string;
  amount: number;
}

/** Who signed a channel's budget, and for how much. A larger budget needs signing again. */
export interface ChannelSignoff {
  id: string;
  brandId: string;
  channelId: string;
  approvedAmount: number;
  approverStakeholderId: string;
  approvedOn: string;
  /** CHAN-001. Why the approver let the channel go above the limit. */
  approvalReason?: string;
  reviewedAmount: number;
  reviewerStakeholderId: string;
  reviewedOn: string;
  /** CHAN-002. The split changed after submission; cleared when the approver signs again. */
  splitChange?: SplitChange;
  /** CHAN-002. Set by a change after submission, so finance is asked to look again. */
  reviewRequestedOn?: string;
}

/** CHAN-002. What a split read before and after a change made while it waited on, or held, a signature. */
export interface SplitChange {
  byStakeholderId: string;
  on: string;
  from: Pick<ChannelSplit, 'brandPct' | 'performancePct' | 'testPct'>;
  to: Pick<ChannelSplit, 'brandPct' | 'performancePct' | 'testPct'>;
}

/** A sign-off with nothing signed yet, for a channel that has no record. */
export const BLANK_SIGNOFF: Omit<ChannelSignoff, 'id' | 'brandId' | 'channelId'> = {
  approvedAmount: 0, approverStakeholderId: '', approvedOn: '',
  reviewedAmount: 0, reviewerStakeholderId: '', reviewedOn: '',
};

/** What one channel delivered for one brand in one period. */
export interface ChannelPeriodFact {
  id: string;
  brandId: string;
  channelId: string;
  periodId: string;
  spend: number;
  reach: number;
  reachedTargets: number;
}

/** What the plan assumes a channel delivers, so plan reach follows the live budget. */
export interface ChannelPlanRate {
  id: string;
  brandId: string;
  channelId: string;
  costPerReached: number;
  /** Share of reach that lands on the target, 0 to 1. */
  targetShare: number;
}

/* ------------------------------------------------------------------ */
/* FR-5.1.03 Success criteria                                          */
/* ------------------------------------------------------------------ */

/** What stops a line receiving budget. Empty means it can. */
export function budgetBlockers(line: Pick<ChannelLine, 'hypothesis' | 'criteria' | 'reviewDate'>): string[] {
  const blockers: string[] = [];
  if (line.hypothesis.trim() === '') blockers.push('Add a hypothesis.');
  if (!line.criteria.some((c) => c.kpiId !== '' && c.target > 0)) {
    blockers.push('Add at least one success criterion with a target.');
  }
  if (line.reviewDate === '') blockers.push('Set a review date.');
  return blockers;
}

export function canReceiveBudget(line: Pick<ChannelLine, 'hypothesis' | 'criteria' | 'reviewDate'>): boolean {
  return budgetBlockers(line).length === 0;
}

export interface LineDraft {
  channelId: string;
  personaId: string;
  weight: string;
  hypothesis: string;
  criteria: { kpiId: string; target: string }[];
  reviewDate: string;
}

export function emptyLineDraft(personaId = ''): LineDraft {
  return { channelId: '', personaId, weight: '10', hypothesis: '', criteria: [{ kpiId: '', target: '' }], reviewDate: '' };
}

export function draftFromLine(line: ChannelLine): LineDraft {
  return {
    channelId: line.channelId,
    personaId: line.personaId,
    weight: String(line.weight),
    hypothesis: line.hypothesis,
    criteria: line.criteria.map((c) => ({ kpiId: c.kpiId, target: String(c.target) })),
    reviewDate: line.reviewDate,
  };
}

export interface LineSlot {
  brandId: string;
  segmentId: string;
  stage: MixStage;
}

export function parseWeight(text: string): number | null {
  const value = Number(text);
  return text.trim() !== '' && Number.isInteger(value) && value > 0 ? value : null;
}

/** FR-5.1.03, FR-5.1.01 and SC-09 at the point of saving. */
export function validateLineDraft(
  draft: LineDraft,
  ctx: {
    slot: LineSlot;
    /** `selectableChannels` for the brand's model. */
    offered: readonly Pick<ChannelRegisterEntry, 'id'>[];
    lines: readonly ChannelLine[];
    segmentPersonaIds: readonly string[];
    lineId?: string;
    today?: string;
  },
): DraftErrors {
  const { slot, offered, lines, segmentPersonaIds, lineId, today = TODAY } = ctx;
  const errors: DraftErrors = {};
  if (!draft.channelId) errors.channelId = 'Choose a channel.';
  else if (!offered.some((c) => c.id === draft.channelId)) {
    errors.channelId = 'This channel cannot be used in this plan.';
  } else if (
    lines.some(
      (l) =>
        l.id !== lineId &&
        l.brandId === slot.brandId &&
        l.segmentId === slot.segmentId &&
        l.stage === slot.stage &&
        l.channelId === draft.channelId &&
        l.personaId === draft.personaId,
    )
  ) {
    errors.channelId = 'This channel is already in this cell.';
  }
  if (draft.personaId && !segmentPersonaIds.includes(draft.personaId)) {
    errors.personaId = 'This persona is not linked to the segment.';
  }
  if (parseWeight(draft.weight) === null) errors.weight = 'Enter a whole number above zero.';
  if (draft.hypothesis.trim() === '') errors.hypothesis = 'Enter a hypothesis.';
  if (draft.criteria.length === 0) errors.criteria = 'Add at least one success criterion with a target.';
  draft.criteria.forEach((row, index) => {
    if (!row.kpiId) errors[`criteria.${index}.kpiId`] = `Choose measure ${index + 1}.`;
    if (!(Number(row.target) > 0)) errors[`criteria.${index}.target`] = `Enter target ${index + 1} above zero.`;
  });
  if (!draft.reviewDate) errors.reviewDate = 'Set a review date.';
  else if (draft.reviewDate <= today) errors.reviewDate = 'Set a review date after today.';
  return errors;
}

export function lineFromDraft(draft: LineDraft, id: string, slot: LineSlot, base?: ChannelLine): ChannelLine {
  return {
    budget: 0,
    status: 'Draft',
    approverStakeholderId: '',
    approvedOn: '',
    ...base,
    ...slot,
    id,
    channelId: draft.channelId,
    personaId: draft.personaId,
    weight: parseWeight(draft.weight) ?? 0,
    hypothesis: draft.hypothesis.trim(),
    criteria: draft.criteria.map((row) => ({ kpiId: row.kpiId, target: Number(row.target) })),
    reviewDate: draft.reviewDate,
  };
}

/* ------------------------------------------------------------------ */
/* FR-5.1.02 Mix planner                                               */
/* ------------------------------------------------------------------ */

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

/** Percentages to one decimal place that add up to exactly 100.0. */
export function percentShares(parts: readonly number[]): number[] {
  if (sum(parts) <= 0) return parts.map(() => 0);
  return splitExact(1000, [...parts], 1).map((tenths) => tenths / 10);
}

export interface SegmentAllocation {
  amounts: Record<string, number>;
  allocated: number;
  unallocated: number;
}

/**
 * The one place a segment's money is divided. Approved lines hold their amount, open
 * lines that pass FR-5.1.03 share the rest by weight, and anything left is unallocated,
 * so the parts always add up to `total`.
 */
export function allocateSegment(
  total: number,
  lines: readonly Pick<ChannelLine, 'id' | 'weight' | 'budget' | 'status' | 'hypothesis' | 'criteria' | 'reviewDate'>[],
): SegmentAllocation {
  const amounts: Record<string, number> = Object.fromEntries(lines.map((l) => [l.id, 0]));
  const held = lines.filter((l) => l.status === 'Approved');
  for (const line of held) amounts[line.id] = line.budget;
  const rest = total - sum(held.map((l) => l.budget));
  /* splitExact shares evenly when every weight is zero, so a zero weight stays out. */
  const open = lines.filter((l) => l.status !== 'Approved' && l.weight > 0 && canReceiveBudget(l));
  if (rest > 0 && open.length > 0) {
    const parts = splitExact(rest, open.map((l) => l.weight), BUDGET_UNIT);
    open.forEach((line, index) => {
      amounts[line.id] = parts[index];
    });
  }
  const allocated = sum(Object.values(amounts));
  return { amounts, allocated, unallocated: total - allocated };
}

export function segmentTotal(budgets: readonly SegmentBudget[], brandId: string, segmentId: string): number {
  return budgets.find((b) => b.brandId === brandId && b.segmentId === segmentId)?.total ?? 0;
}

/** Every stored `budget` that no longer matches `allocateSegment`. */
export function budgetPatches(
  lines: readonly ChannelLine[],
  budgets: readonly SegmentBudget[],
): { id: string; budget: number }[] {
  const groups = new Map<string, ChannelLine[]>();
  for (const line of lines) {
    const key = `${line.brandId}|${line.segmentId}`;
    groups.set(key, [...(groups.get(key) ?? []), line]);
  }
  return [...groups.values()].flatMap((group) => {
    const { amounts } = allocateSegment(segmentTotal(budgets, group[0].brandId, group[0].segmentId), group);
    return group.filter((l) => l.budget !== amounts[l.id]).map((l) => ({ id: l.id, budget: amounts[l.id] }));
  });
}

/** The same lines with `allocateSegment` applied, for a plan not saved yet. */
export function withAllocatedBudgets(lines: readonly ChannelLine[], budgets: readonly SegmentBudget[]): ChannelLine[] {
  const patches = new Map(budgetPatches(lines, budgets).map((p) => [p.id, p.budget]));
  return lines.map((line) => ({ ...line, budget: patches.get(line.id) ?? line.budget }));
}

type SegmentRow = Pick<TargetSegment, 'id' | 'name' | 'brandIds' | 'applies' | 'isTarget' | 'personaIds'>;

/** The planner's rows: the brand's own and shared segments, targets first. */
export function planRows<T extends SegmentRow>(segments: readonly T[], brandId: string, model: BusinessModel): T[] {
  return segments
    .filter((s) => segmentInScope(s, [brandId]) && (model === 'mixed' || s.applies === 'both' || s.applies === model))
    .sort((a, b) => Number(b.isTarget) - Number(a.isTarget));
}

/** A brand's lines, leaving out any whose segment has since gone. */
export function brandLines(
  lines: readonly ChannelLine[],
  brandId: string,
  rows: readonly Pick<TargetSegment, 'id'>[],
): ChannelLine[] {
  return lines.filter((l) => l.brandId === brandId && rows.some((r) => r.id === l.segmentId));
}

export interface MixChip {
  line: ChannelLine;
  channelName: string;
  peso: string;
  amount: number;
  /** Share of the segment budget. */
  sharePct: number;
  blockers: string[];
}

export interface MixCell {
  chips: MixChip[];
  total: number;
}

export interface MixRow {
  segment: SegmentRow;
  hasBudget: boolean;
  segmentBudget: number;
  /** The row's total: the segment budget, or the persona's part of it. */
  budget: number;
  cells: Record<MixStage, MixCell>;
  unallocated: number;
}

export interface MixGrid {
  rows: MixRow[];
  stageTotals: Record<MixStage, number>;
  unallocated: number;
  budgetTotal: number;
}

/**
 * FR-5.1.02. The whole table from one pass over `allocateSegment`. With a persona the
 * table narrows to the lines set for that persona, and its totals become that
 * persona's part of each segment budget.
 */
export function mixGrid(input: {
  rows: readonly SegmentRow[];
  brandId: string;
  lines: readonly ChannelLine[];
  budgets: readonly SegmentBudget[];
  channels: readonly ChannelRegisterEntry[];
  personaId?: string;
}): MixGrid {
  const { brandId, lines, budgets, channels, personaId } = input;
  const rows = input.rows.map((segment): MixRow => {
    const segmentLines = lines.filter((l) => l.brandId === brandId && l.segmentId === segment.id);
    const segmentBudget = segmentTotal(budgets, brandId, segment.id);
    const { amounts, unallocated } = allocateSegment(segmentBudget, segmentLines);
    const shares = percentShares([...segmentLines.map((l) => amounts[l.id]), unallocated]);
    const chips = segmentLines.map((line, index): MixChip => {
      const channel = channels.find((c) => c.id === line.channelId);
      return {
        line,
        channelName: channel?.name ?? line.channelId,
        peso: channel?.peso ?? '',
        amount: amounts[line.id],
        sharePct: shares[index],
        blockers: budgetBlockers(line),
      };
    });
    const shown = personaId ? chips.filter((chip) => chip.line.personaId === personaId) : chips;
    const cells = Object.fromEntries(
      MIX_STAGES.map((stage) => {
        const inCell = shown.filter((chip) => chip.line.stage === stage);
        return [stage, { chips: inCell, total: sum(inCell.map((chip) => chip.amount)) }];
      }),
    ) as Record<MixStage, MixCell>;
    return {
      segment,
      hasBudget: budgets.some((b) => b.brandId === brandId && b.segmentId === segment.id),
      segmentBudget,
      budget: personaId ? sum(shown.map((chip) => chip.amount)) : segmentBudget,
      cells,
      unallocated: personaId ? 0 : unallocated,
    };
  });
  return {
    rows,
    stageTotals: Object.fromEntries(
      MIX_STAGES.map((stage) => [stage, sum(rows.map((row) => row.cells[stage].total))]),
    ) as Record<MixStage, number>,
    unallocated: sum(rows.map((row) => row.unallocated)),
    budgetTotal: sum(rows.map((row) => row.budget)),
  };
}

/** FR-5.1.02's acceptance check, for each row and for the table. */
export function gridBalances(grid: MixGrid): boolean {
  const adds = (cells: number[], unallocated: number, budget: number) => sum(cells) + unallocated === budget;
  return (
    adds(MIX_STAGES.map((s) => grid.stageTotals[s]), grid.unallocated, grid.budgetTotal) &&
    grid.rows.every((row) => adds(MIX_STAGES.map((s) => row.cells[s].total), row.unallocated, row.budget))
  );
}

/** Approved lines hold their money, so a segment cannot go below them. */
export function validateSegmentBudget(text: string, approved: readonly Pick<ChannelLine, 'budget'>[]): string | undefined {
  const value = Number(text);
  if (text.trim() === '' || !Number.isInteger(value) || value < 0) return 'Enter a whole amount.';
  const held = sum(approved.map((l) => l.budget));
  return value < held ? `Approved lines hold ${held.toLocaleString(DEFAULT_LOCALE)}. Reopen one to go lower.` : undefined;
}

/* ------------------------------------------------------------------ */
/* FR-5.1.04 Budget split and the reserve limit                        */
/* ------------------------------------------------------------------ */

export const SPLIT_PARTS = [
  { key: 'brand', pct: 'brandPct', label: 'Brand' },
  { key: 'performance', pct: 'performancePct', label: 'Performance' },
  { key: 'test', pct: 'testPct', label: 'Test reserve' },
] as const;

type SplitPcts = Pick<ChannelSplit, 'brandPct' | 'performancePct' | 'testPct'>;

const DEFAULT_SPLIT: Record<PesoClass, SplitPcts> = {
  Paid: { brandPct: 30, performancePct: 60, testPct: 10 },
  Owned: { brandPct: 55, performancePct: 35, testPct: 10 },
  Earned: { brandPct: 75, performancePct: 15, testPct: 10 },
  Shared: { brandPct: 40, performancePct: 50, testPct: 10 },
};

export function defaultSplit(peso: PesoClass | ''): SplitPcts {
  return peso ? DEFAULT_SPLIT[peso] : DEFAULT_SPLIT.Paid;
}

/** The three amounts add up to the channel budget exactly. */
export function splitAmounts(budget: number, pcts: SplitPcts): { brand: number; performance: number; test: number } {
  const keys = SPLIT_PARTS.filter((part) => pcts[part.pct] > 0);
  const parts = budget > 0 ? splitExact(budget, keys.map((part) => pcts[part.pct]), BUDGET_UNIT) : [];
  const amounts = { brand: 0, performance: 0, test: 0 };
  keys.forEach((part, index) => {
    amounts[part.key] = parts[index] ?? 0;
  });
  return amounts;
}

export function validateSplitDraft(draft: Record<keyof SplitPcts, string>): DraftErrors {
  const errors: DraftErrors = {};
  for (const part of SPLIT_PARTS) {
    const value = Number(draft[part.pct]);
    if (draft[part.pct].trim() === '' || !(value >= 0 && value <= 100)) {
      errors[part.pct] = `Enter ${part.label.toLowerCase()} from 0 to 100.`;
    }
  }
  const total = sum(SPLIT_PARTS.map((part) => Number(draft[part.pct])));
  if (!hasErrors(errors) && Math.abs(total - 100) > 0.001) errors.total = `The three parts add up to ${total}%, not 100%.`;
  return errors;
}

export type ReserveState = 'Within limit' | 'Needs approver' | 'Approved above limit';

/** FR-5.1.04. A budget above the limit needs a signature that covers it. */
export function reserveState(
  budget: number,
  limit: number,
  signoff?: Pick<ChannelSignoff, 'approvedAmount'>,
): ReserveState {
  if (budget <= limit) return 'Within limit';
  return signoff && signoff.approvedAmount >= budget ? 'Approved above limit' : 'Needs approver';
}

export type ReviewState = 'Not reviewed' | 'Waiting on review' | 'Reviewed' | 'Changed since review';

export function reviewState(budget: number, signoff?: Pick<ChannelSignoff, 'reviewedAmount' | 'reviewRequestedOn'>): ReviewState {
  if (!signoff || signoff.reviewedAmount === 0) return signoff?.reviewRequestedOn ? 'Waiting on review' : 'Not reviewed';
  return signoff.reviewedAmount === budget ? 'Reviewed' : 'Changed since review';
}

export interface ChannelBudgetRow extends SplitPcts {
  id: string;
  channelName: string;
  peso: PesoClass | '';
  budget: number;
  usesDefaultSplit: boolean;
  parts: ReturnType<typeof splitAmounts>;
  reserve: ReserveState;
  review: ReviewState;
  signoff?: ChannelSignoff;
}

/** One row per funded channel, largest first. `lines` is already the brand's. */
export function channelBudgetRows(input: {
  lines: readonly ChannelLine[];
  brandId: string;
  channels: readonly ChannelRegisterEntry[];
  splits: readonly ChannelSplit[];
  limit: number;
  signoffs: readonly ChannelSignoff[];
}): ChannelBudgetRow[] {
  const { lines, brandId, channels, splits, limit, signoffs } = input;
  const totals = new Map<string, number>();
  for (const line of lines) totals.set(line.channelId, (totals.get(line.channelId) ?? 0) + line.budget);
  return [...totals.entries()]
    .filter(([, budget]) => budget > 0)
    .map(([channelId, budget]): ChannelBudgetRow => {
      const channel = channels.find((c) => c.id === channelId);
      const saved = splits.find((s) => s.brandId === brandId && s.channelId === channelId);
      const { brandPct, performancePct, testPct } = saved ?? defaultSplit(channel?.peso ?? '');
      const signoff = signoffs.find((s) => s.brandId === brandId && s.channelId === channelId);
      return {
        id: channelId,
        channelName: channel?.name ?? channelId,
        peso: channel?.peso ?? '',
        budget,
        brandPct,
        performancePct,
        testPct,
        usesDefaultSplit: !saved,
        parts: splitAmounts(budget, { brandPct, performancePct, testPct }),
        reserve: reserveState(budget, limit, signoff),
        review: reviewState(budget, signoff),
        signoff,
      };
    })
    .sort((a, b) => b.budget - a.budget);
}

/* CHAN-001 and CHAN-009: the CMO's decisions on the reserve limit. */

interface ReserveActor {
  id: string;
  role: AppRole;
}

export type ReserveOutcome<T> = { ok: true; value: T } | { ok: false; error: string };

/** Who raised the lines that make up a channel's budget. None of them signs it. */
export function channelRaisers(
  lines: readonly Pick<ChannelLine, 'channelId' | 'raisedByStakeholderId'>[],
  channelId: string,
): string[] {
  return lines.flatMap((l) => (l.channelId === channelId && l.raisedByStakeholderId ? [l.raisedByStakeholderId] : []));
}

/** Why this person cannot sign this channel's budget above the limit, or null. */
export function channelBudgetBlock(
  row: Pick<ChannelBudgetRow, 'reserve'>,
  actor: ReserveActor,
  raisedBy: readonly string[],
): string | null {
  if (row.reserve !== 'Needs approver') return 'This channel budget is not waiting on a signature.';
  if (!canApproveAboveLimit(actor.role)) return RESERVE_APPROVER_REFUSAL;
  return isOwnDecision(actor.id, ...raisedBy) ? OWN_DECISION_REFUSAL : null;
}

/** The sign-off a decision writes, or why it is refused. A reason is required. */
export function approveChannelBudget(
  row: Pick<ChannelBudgetRow, 'reserve' | 'budget'>,
  actor: ReserveActor,
  raisedBy: readonly string[],
  reason: string,
  today: string = TODAY,
): ReserveOutcome<Partial<ChannelSignoff>> {
  const blocked = channelBudgetBlock(row, actor, raisedBy);
  if (blocked) return { ok: false, error: blocked };
  if (!reason.trim()) return { ok: false, error: RESERVE_REASON_REQUIRED };
  return {
    ok: true,
    /* CHAN-002: signing again settles a split changed after submission. */
    value: {
      approvedAmount: row.budget, approverStakeholderId: actor.id, approvedOn: today, approvalReason: reason.trim(), splitChange: undefined,
    },
  };
}

/* CHAN-002: a split edit, by the plan's owners only, and never past a signature unseen. */

export const CHANGED_AFTER_SUBMISSION = 'Changed after submission — needs re-approval';

type SplitPctsOf = Pick<ChannelSplit, 'brandPct' | 'performancePct' | 'testPct'>;

const splitText = (pcts: SplitPctsOf): string => `${pcts.brandPct}/${pcts.performancePct}/${pcts.testPct}`;

/** "Split changed by Brand Manager, Home Care on Oct 31: 30/63/7 → 10/85/5" */
export function splitChangeText(change: SplitChange, personName: (id: string) => string): string {
  return `Split changed by ${personName(change.byStakeholderId)} on ${fmtDateShort(change.on)}: ${splitText(change.from)} → ${splitText(change.to)}`;
}

/** A budget waiting on the approver, or one they signed, is a submitted split. */
export const splitIsSubmitted = (row: Pick<ChannelBudgetRow, 'reserve'>): boolean => row.reserve !== 'Within limit';

export interface SplitSave {
  pcts: SplitPctsOf;
  /** The sign-off patch a change after submission writes, or null when nothing was submitted. */
  signoff: Partial<ChannelSignoff> | null;
}

/**
 * The split to write, or why it is refused. On a submitted budget a change takes the
 * signature away, so the approver signs the split as it now reads, and asks finance to
 * review it again. The first split submitted stays the "before" across later changes.
 */
export function saveSplit(input: {
  row: Pick<ChannelBudgetRow, 'reserve' | 'brandPct' | 'performancePct' | 'testPct' | 'signoff'>;
  pcts: SplitPctsOf;
  allowed: boolean;
  actorId: string;
  today?: string;
}): ReserveOutcome<SplitSave> {
  const { row, pcts, allowed, actorId, today = TODAY } = input;
  if (!allowed) return { ok: false, error: PLAN_EDIT_REFUSAL };
  const current: SplitPctsOf = { brandPct: row.brandPct, performancePct: row.performancePct, testPct: row.testPct };
  const same = SPLIT_PARTS.every((part) => current[part.pct] === pcts[part.pct]);
  if (same || !splitIsSubmitted(row)) return { ok: true, value: { pcts, signoff: null } };
  const change: SplitChange = { byStakeholderId: actorId, on: today, from: row.signoff?.splitChange?.from ?? current, to: pcts };
  return {
    ok: true,
    value: {
      pcts,
      signoff: {
        ...BLANK_SIGNOFF,
        approvalReason: undefined,
        splitChange: change,
        reviewRequestedOn: today,
      },
    },
  };
}

/** The approver's bell entry for a split changed after submission, or null when they changed it. */
export function splitChangeNotice(input: {
  change: SplitChange;
  approverId: string | undefined;
  channelId: string;
  channelName: string;
  brandId: string;
  brandName: string;
  personName: (id: string) => string;
  existingIds: readonly string[];
  at: string;
}): Notification | null {
  const { change, approverId, channelId, channelName, brandId, brandName, personName, existingIds, at } = input;
  if (!approverId || isOwnDecision(approverId, change.byStakeholderId)) return null;
  const base = `NTF-CHN-SPL-${brandId}-${channelId}`;
  const count = existingIds.filter((id) => id.startsWith(`${base}-`)).length;
  return {
    id: `${base}-${count + 1}`,
    recipientStakeholderId: approverId,
    notifKind: 'approval-due',
    subjectEntity: 'Budget',
    subjectId: channelId,
    message: `${splitChangeText(change, personName)} on ${channelName}, ${brandName} plan. ${CHANGED_AFTER_SUBMISSION}.`,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  };
}

/** The new limit, or why it is refused. Only the CMO moves it, to a whole amount above zero. */
export function reserveLimitChange(role: AppRole, current: number, text: string): ReserveOutcome<number> {
  if (!canSetReserveLimit(role)) return { ok: false, error: RESERVE_LIMIT_REFUSAL };
  const value = Number(text);
  if (text.trim() === '' || !Number.isInteger(value) || value <= 0) return { ok: false, error: 'Enter a whole amount above zero.' };
  if (value === current) return { ok: false, error: 'That is the limit already.' };
  return { ok: true, value };
}

/** The confirm a limit change asks, in the plan's money. */
export function reserveLimitQuestion(brandName: string, from: number, to: number, money: (value: number) => string): string {
  const effect = to > from
    ? 'Lines above the old limit will no longer need sign-off.'
    : 'Channels above the new limit will need sign-off.';
  return `Change the ${brandName} reserve limit from ${money(from)} to ${money(to)}? ${effect}`;
}

/** The audit line a limit change writes. */
export function reserveLimitAuditDetail(
  personName: string, brandName: string, from: number, to: number, money: (value: number) => string, today: string = TODAY,
): string {
  return `${personName} changed the ${brandName} reserve limit from ${money(from)} to ${money(to)} on ${fmtDate(today)}`;
}

/** One channel budget waiting on the CMO, as the approvals page lists it. */
export interface ReserveQueueItem {
  key: string;
  brandId: string;
  channelId: string;
  channelName: string;
  budget: number;
  limit: number;
  raisedBy: string[];
  /** CHAN-002. The split changed after it was submitted, so the CMO sees before and after. */
  splitChange?: SplitChange;
}

/** CHAN-001. Every channel above its brand's limit with no signature that covers it. */
export function reserveQueue(input: {
  brandIds: readonly string[];
  modelOf: (brandId: string) => BusinessModel;
  segments: readonly SegmentRow[];
  lines: readonly ChannelLine[];
  channels: readonly ChannelRegisterEntry[];
  splits: readonly ChannelSplit[];
  limits: readonly ReserveLimit[];
  signoffs: readonly ChannelSignoff[];
}): ReserveQueueItem[] {
  const { brandIds, modelOf, segments, lines, channels, splits, limits, signoffs } = input;
  return brandIds.flatMap((brandId) => {
    const plan = brandLines(lines, brandId, planRows(segments, brandId, modelOf(brandId)));
    const limit = limits.find((l) => l.brandId === brandId)?.amount ?? 0;
    return channelBudgetRows({ lines: plan, brandId, channels, splits, limit, signoffs })
      .filter((row) => row.reserve === 'Needs approver')
      .map((row): ReserveQueueItem => ({
        key: `${brandId}:${row.id}`,
        brandId,
        channelId: row.id,
        channelName: row.channelName,
        budget: row.budget,
        limit,
        raisedBy: channelRaisers(plan, row.id),
        ...(row.signoff?.splitChange ? { splitChange: row.signoff.splitChange } : {}),
      }));
  });
}

/** WF-010 step 1. The id stem of the CMO's bell entry for a channel above the reserve limit. */
export const RESERVE_NOTICE_PREFIX = 'NTF-CHN-RSV-';

/**
 * CHAN-001, WF-010 step 1. Each channel budget waiting on the CMO is in their bell once per
 * amount: "Sparkle Dish channel budget is waiting on your approval: Paid and organic social
 * €265,200, €140,200 above the €125,000 reserve limit." A new amount asks again.
 */
export function reserveNotices(input: {
  items: readonly ReserveQueueItem[];
  approverId: string | undefined;
  brandName: (brandId: string) => string;
  money: (brandId: string) => (value: number) => string;
  existingIds: readonly string[];
  at: string;
}): Notification[] {
  const { items, approverId, brandName, money, existingIds, at } = input;
  if (!approverId) return [];
  return items.flatMap((item): Notification[] => {
    const id = `${RESERVE_NOTICE_PREFIX}${item.brandId}-${item.channelId}-${Math.round(item.budget)}`;
    if (existingIds.includes(id)) return [];
    const m = money(item.brandId);
    return [{
      id,
      recipientStakeholderId: approverId,
      notifKind: 'approval-due',
      subjectEntity: 'Budget',
      subjectId: item.channelId,
      message: `${brandName(item.brandId)} channel budget is waiting on your approval: ${item.channelName} ${m(item.budget)}, ${m(item.budget - item.limit)} above the ${m(item.limit)} reserve limit.`,
      read: false,
      at,
      createdAt: at,
      updatedAt: at,
    }];
  });
}

/** WF-010 step 1. The id stem of finance's bell entry for a changed split. */
export const SPLIT_FINANCE_PREFIX = 'NTF-CHN-FIN-';

/**
 * CHAN-002, WF-010 step 1. Every split change tells the Marketing Finance Analysts who hold the
 * brand: "Sparkle Dish Corporate web split changed 55/30/15 → 60/25/15 by Brand Manager, Home Care."
 * Nothing when the split did not move, and never the person who changed it.
 */
export function splitFinanceNotices(input: {
  from: SplitPctsOf;
  to: SplitPctsOf;
  actorId: string;
  brandId: string;
  brandName: string;
  channelId: string;
  channelName: string;
  people: readonly Pick<Stakeholder, 'id' | 'role' | 'brandIds'>[];
  personName: (id: string) => string;
  existingIds: readonly string[];
  at: string;
}): Notification[] {
  const { from, to, actorId, brandId, brandName, channelId, channelName, people, personName, existingIds, at } = input;
  if (splitText(from) === splitText(to)) return [];
  const base = `${SPLIT_FINANCE_PREFIX}${brandId}-${channelId}`;
  const count = existingIds.filter((id) => id.startsWith(`${base}-`)).length;
  return people
    .filter((p) => p.role === SPLIT_FINANCE_ROLE && p.brandIds.includes(brandId) && p.id !== actorId)
    .map((p, i) => ({
      id: `${base}-${count + i + 1}`,
      recipientStakeholderId: p.id,
      notifKind: 'assignment' as const,
      subjectEntity: 'Budget' as const,
      subjectId: channelId,
      message: `${brandName} ${channelName} split changed ${splitText(from)} → ${splitText(to)} by ${personName(actorId)}.`,
      read: false,
      at,
      createdAt: at,
      updatedAt: at,
    }));
}

/** "Paid and organic social budget, Sparkle Dish plan — €265,200, €140,200 above the €125,000 reserve limit". */
export function reserveQueueTitle(item: ReserveQueueItem, brandName: string, money: (value: number) => string): string {
  return `${item.channelName} budget, ${brandName} plan — ${money(item.budget)}, ${money(item.budget - item.limit)} above the ${money(item.limit)} reserve limit`;
}

export type LineState = 'Blocked' | 'Needs approver' | 'Draft' | 'Approved';

export function lineState(line: ChannelLine, rows: readonly ChannelBudgetRow[]): LineState {
  if (line.status === 'Approved') return 'Approved';
  if (!canReceiveBudget(line)) return 'Blocked';
  return rows.find((r) => r.id === line.channelId)?.reserve === 'Needs approver' ? 'Needs approver' : 'Draft';
}

/** What stops a line being approved. Empty means it can be. */
export function approvalBlockers(line: ChannelLine, rows: readonly ChannelBudgetRow[]): string[] {
  const blockers = budgetBlockers(line);
  const row = rows.find((r) => r.id === line.channelId);
  if (blockers.length === 0 && line.budget <= 0) blockers.push('This line has no budget to approve.');
  if (row?.reserve === 'Needs approver') {
    blockers.push(`${row.channelName} is above the reserve limit, so its budget needs an approver first.`);
  }
  return blockers;
}

/** The document: nobody approves a budget line they raised. */
export const canApproveLine = (role: AppRole, line: Pick<ChannelLine, 'raisedByStakeholderId'>, actorId: string): boolean =>
  canApprove(role) && !isOwnDecision(actorId, line.raisedByStakeholderId);

export const lineApproval = (actorId: string, today: string = TODAY): Partial<ChannelLine> => ({
  status: 'Approved',
  approverStakeholderId: actorId,
  approvedOn: today,
});

export const LINE_REOPENED: Partial<ChannelLine> = { status: 'Draft', approverStakeholderId: '', approvedOn: '' };

/** FR-7.3.01. Approved lines only: what a campaign may draw on. */
export function approvedLines(lines: readonly ChannelLine[], brandId?: string): ChannelLine[] {
  return lines.filter((l) => l.status === 'Approved' && (brandId === undefined || l.brandId === brandId));
}

/** FR-7.3.01. The most a campaign on this brand and channel may spend. */
export function approvedMaximum(lines: readonly ChannelLine[], brandId: string, channelId: string): number {
  return sum(approvedLines(lines, brandId).filter((l) => l.channelId === channelId).map((l) => l.budget));
}

/* ------------------------------------------------------------------ */
/* FR-5.1.05 Mix comparison                                            */
/* ------------------------------------------------------------------ */

/** Newest first: today's quarter and the four before it. The current quarter counts what is spent and committed so far. */
export const MIX_PERIODS: readonly { id: string; label: string }[] = [0, -1, -2, -3, -4].map((quarters) => {
  const label = quarterLabelOf(demoQuarterStart(quarters));
  const [quarter, year] = label.split(' ');
  return { id: `${year}-${quarter}`, label };
});

export const CURRENT_MIX_PERIOD = MIX_PERIODS[0];
export const COMPARISON_PERIODS = MIX_PERIODS.slice(1);

export interface MixMeasures {
  spend: number;
  reach: number | null;
  reachedTargets: number | null;
  costPerReached: number | null;
  sharePct: number;
}

export interface MixComparisonRow {
  id: string;
  channelName: string;
  current: MixMeasures;
  comparison: MixMeasures;
  plan: MixMeasures;
}

export interface MixComparison {
  periodLabel: string;
  rows: MixComparisonRow[];
  totals: { current: MixMeasures; comparison: MixMeasures; plan: MixMeasures };
}

const measure = (spend: number, reach: number | null, reachedTargets: number | null, sharePct = 0): MixMeasures => ({
  spend,
  reach,
  reachedTargets,
  costPerReached: reachedTargets ? spend / reachedTargets : null,
  sharePct,
});

function columnTotal(column: MixMeasures[]): MixMeasures {
  const measured = column.filter((m) => m.reachedTargets !== null);
  const reach = sum(measured.map((m) => m.reach ?? 0));
  const reached = sum(measured.map((m) => m.reachedTargets ?? 0));
  const total = measure(sum(measured.map((m) => m.spend)), reach, reached, column.some((m) => m.spend > 0) ? 100 : 0);
  return { ...total, spend: sum(column.map((m) => m.spend)) };
}

/**
 * FR-5.1.05. All three measures, for the current mix, the chosen period and the plan,
 * in one pass. Period figures are seeded facts. The plan's spend is the live lines, so
 * a change in the planner shows here, and its reach follows from the planning rates.
 */
export function mixComparison(input: {
  facts: readonly ChannelPeriodFact[];
  rates: readonly ChannelPlanRate[];
  /** The brand's lines. */
  lines: readonly ChannelLine[];
  channels: readonly Pick<ChannelRegisterEntry, 'id' | 'name'>[];
  brandId: string;
  periodId: string;
}): MixComparison {
  const { facts, rates, lines, channels, brandId, periodId } = input;
  const factOf = (period: string, channelId: string) =>
    facts.find((f) => f.brandId === brandId && f.periodId === period && f.channelId === channelId);
  const planned = (channelId: string) => sum(lines.filter((l) => l.channelId === channelId).map((l) => l.budget));

  const ids = [
    ...new Set([
      ...facts
        .filter((f) => f.brandId === brandId && (f.periodId === CURRENT_MIX_PERIOD.id || f.periodId === periodId))
        .map((f) => f.channelId),
      ...lines.filter((l) => l.budget > 0).map((l) => l.channelId),
    ]),
  ];

  const fromFacts = (period: string): MixMeasures[] =>
    ids.map((id) => {
      const fact = factOf(period, id);
      return measure(fact?.spend ?? 0, fact?.reach ?? 0, fact?.reachedTargets ?? 0);
    });
  const fromPlan: MixMeasures[] = ids.map((id) => {
    const spend = planned(id);
    const rate = rates.find((r) => r.brandId === brandId && r.channelId === id);
    if (spend === 0) return measure(0, 0, 0);
    if (!rate) return measure(spend, null, null);
    const reached = Math.round(spend / rate.costPerReached);
    return measure(spend, Math.round(reached / rate.targetShare), reached);
  });

  const withShares = (column: MixMeasures[]): MixMeasures[] => {
    const shares = percentShares(column.map((m) => m.spend));
    return column.map((m, index) => ({ ...m, sharePct: shares[index] }));
  };
  const current = withShares(fromFacts(CURRENT_MIX_PERIOD.id));
  const comparison = withShares(fromFacts(periodId));
  const plan = withShares(fromPlan);

  const rows = ids
    .map((id, index): MixComparisonRow => ({
      id,
      channelName: channels.find((c) => c.id === id)?.name ?? id,
      current: current[index],
      comparison: comparison[index],
      plan: plan[index],
    }))
    .sort((a, b) => b.current.spend - a.current.spend || b.plan.spend - a.plan.spend);

  return {
    periodLabel: MIX_PERIODS.find((p) => p.id === periodId)?.label ?? periodId,
    rows,
    totals: { current: columnTotal(current), comparison: columnTotal(comparison), plan: columnTotal(plan) },
  };
}

/** SC-07. B2B counts accounts reached; B2C and mixed brands count individuals. */
export function reachUnit(model: BusinessModel): 'account' | 'individual' {
  return model === 'B2B' ? 'account' : 'individual';
}

export function fmtShare(pct: number): string {
  return `${pct.toFixed(1)}%`;
}

export function fmtCost(value: number | null, currency: string): string {
  if (value === null) return 'No data';
  return fmtMoneyIn(value, currency, { maximumFractionDigits: 2 });
}

export function fmtReach(value: number | null): string {
  return value === null ? 'No rate yet' : Math.round(value).toLocaleString(DEFAULT_LOCALE);
}

/** Global convention: the converted value on hover. */
export function moneyHint(value: number, currency: string): string | undefined {
  if (currency === ENTERPRISE_CURRENCY || convertsForDisplay()) return undefined;
  const rate = usdPerUnit(currency);
  return `${fmtMoney(value * rate, ENTERPRISE_CURRENCY)} at an illustrative ${rate} ${ENTERPRISE_CURRENCY} per ${currency}`;
}

/** A larger share is neither good nor bad, so its trend stays out of the green. */
const neutral = (trend: ReturnType<typeof trendFor>) => trend && { ...trend, improving: null };

/** The three governed tiles, each with its definition, unit, period and source. */
export function comparisonTiles(comparison: MixComparison, unit: string, currency: string): GovernedTileView[] {
  const { current, comparison: prior, plan } = comparison.totals;
  const largest = comparison.rows.reduce<MixComparisonRow | null>(
    (top, row) => (top === null || row.current.sharePct > top.current.sharePct ? row : top),
    null,
  );
  const base = {
    version: 1,
    confidence: 'Modelled' as const,
    periodLabel: `${CURRENT_MIX_PERIOD.label} against ${comparison.periodLabel}`,
    lastRefreshAt: DEMO_NOW_ISO,
    sourceLabel: 'Seeded period facts; plan from live channel lines',
    stale: false,
  };
  const within = (actual: number | null, target: number | null, ok: (ratio: number) => boolean) =>
    actual === null || !target ? ('No target' as const) : ok(actual / target) ? ('On track' as const) : ('At risk' as const);
  return [
    {
      ...base,
      name: 'Reach',
      definition: `${unit === 'account' ? 'Accounts' : 'Individuals'} reached across the mix, added channel by channel and not de-duplicated.`,
      formula: 'Sum of channel reach',
      unitLabel: `${unit}s reached`,
      valueText: fmtReach(current.reach),
      targetText: fmtReach(plan.reach),
      status: within(current.reach, plan.reach, (ratio) => ratio >= 0.95),
      trend: trendFor({ direction: 'up' }, current.reach, prior.reach),
    },
    {
      ...base,
      name: 'Cost per reached target',
      definition: `Spend divided by the ${unit}s reached that sit in the target segments.`,
      formula: 'Spend / reached targets',
      unitLabel: `per reached ${unit}`,
      valueText: fmtCost(current.costPerReached, currency),
      valueHint: current.costPerReached === null ? undefined : moneyHint(current.costPerReached, currency),
      targetText: fmtCost(plan.costPerReached, currency),
      status: within(current.costPerReached, plan.costPerReached, (ratio) => ratio <= 1.05),
      trend: trendFor({ direction: 'down' }, current.costPerReached, prior.costPerReached),
    },
    {
      ...base,
      name: 'Largest channel share',
      definition: `The largest channel's share of spend${largest ? `: ${largest.channelName}` : ''}. Shares add up to 100.0%.`,
      formula: 'Channel spend / mix spend',
      unitLabel: largest ? `of spend, ${largest.channelName}` : 'of spend',
      valueText: fmtShare(largest?.current.sharePct ?? 0),
      targetText: largest ? fmtShare(largest.plan.sharePct) : undefined,
      status: within(largest?.current.sharePct ?? null, largest?.plan.sharePct ?? null, (ratio) => ratio <= 1.15),
      trend: neutral(trendFor({ direction: 'up' }, largest?.current.sharePct ?? null, largest?.comparison.sharePct ?? null)),
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface ChannelsSeed {
  lines: ChannelLine[];
  segmentBudgets: SegmentBudget[];
  splits: ChannelSplit[];
  limits: ReserveLimit[];
  signoffs: ChannelSignoff[];
  periodFacts: ChannelPeriodFact[];
  planRates: ChannelPlanRate[];
}

/** No single channel holds more than this share of a brand's plan without an approver. */
export const SEEDED_LIMIT_SHARE = 0.25;

/** Which kinds suit a stage, most typical first. A brand takes those it may select. */
const STAGE_KINDS: Record<MixStage, string[]> = {
  awareness: ['social', 'press', 'podcast', 'influencer', 'analyst-relations', 'out-of-home', 'retail-media'],
  consideration: ['web', 'webinar', 'sampling', 'event', 'influencer', 'direct-mail'],
  conversion: ['social', 'abm', 'retail-media', 'affiliate', 'trade-show', 'direct-mail'],
  loyalty: ['email', 'loyalty', 'subscription', 'event'],
};

const STAGE_WEIGHTS: Record<MixStage, [number, number]> = {
  awareness: [30, 12],
  consideration: [18, 8],
  conversion: [24, 10],
  loyalty: [12, 6],
};

/** Illustrative cost of reaching one target, before the per-channel spread. */
const COST_BY_PESO: Record<PesoClass, number> = { Paid: 6, Shared: 3, Earned: 2, Owned: 1.5 };
const ACCOUNT_COST_FACTOR = 40;

const pad = (value: number, width = 3): string => String(value).padStart(width, '0');

const isoFromToday = (days: number): string =>
  new Date(Date.parse(TODAY) + days * 86_400_000).toISOString().slice(0, 10);

function brandPlanTotal(db: SeedDB, brandId: string): number {
  const campaigns = sum(db.campaigns.filter((c) => c.brandId === brandId).map((c) => c.budgetAllocation));
  return Math.max(200_000, Math.round(campaigns / 20_000) * 10_000);
}

/** The last row of a long plan stays unfunded, so a live segment with no budget shows. */
const fundedRows = <T>(rows: T[]): T[] => (rows.length >= 4 ? rows.slice(0, -1) : rows);

const segmentWeight = (s: TargetSegment): number => 1 + s.scores.fit + s.scores.size;

/** ADT-003. The pack's stage order and media channels, or the default plan's. */
interface PlanMix {
  stageKinds: Record<MixStage, string[]>;
  mediaKinds: readonly string[];
  approvedMedia: readonly { brandId: string; segmentId: string; kind: string; amount: number }[];
}

function planMixOf(pack: DemoPackId): PlanMix {
  const mix = PACK_PROFILES[pack].channelMix;
  return {
    stageKinds: { ...STAGE_KINDS, ...mix?.stageKinds },
    mediaKinds: mix?.mediaKinds ?? [],
    approvedMedia: mix?.approvedMedia ?? [],
  };
}

function buildBrandLines(
  brandId: string,
  rows: TargetSegment[],
  offered: ChannelRegisterEntry[],
  edb: EnterpriseDB,
  firstId: number,
  mix: PlanMix,
): ChannelLine[] {
  const kpis = kpisForBrand(brandId, edb);
  const optionsFor = (stage: MixStage) =>
    mix.stageKinds[stage].flatMap((kind) => offered.filter((channel) => channel.kind === kind));
  const lines: ChannelLine[] = [];
  const push = (
    segment: TargetSegment,
    stage: MixStage,
    channel: ChannelRegisterEntry,
    weight: number,
    personaId: string,
    reviewDate: string,
  ) => {
    const index = firstId + lines.length;
    const kpi = kpis[index % kpis.length];
    lines.push({
      id: `CLN-${pad(index)}`,
      brandId,
      segmentId: segment.id,
      stage,
      channelId: channel.id,
      personaId,
      weight,
      budget: 0,
      hypothesis: `${channel.name} moves ${segment.name} through ${STAGE_LABELS[stage].toLowerCase()} at a lower cost than the last plan.`,
      criteria: [{ kpiId: kpi.id, target: Math.max(1, kpi.sampleTarget) }],
      reviewDate,
      status: 'Draft',
      approverStakeholderId: '',
      approvedOn: '',
    });
  };

  rows.forEach((segment, row) => {
    MIX_STAGES.forEach((stage, column) => {
      const [primary, ...others] = optionsFor(stage);
      const [primaryWeight, otherWeight] = STAGE_WEIGHTS[stage];
      const review = isoFromToday(45 + 7 * ((row + column) % 6));
      push(segment, stage, primary, primaryWeight, '', review);
      if ((row + column) % 2 === 0 && others.length > 0) {
        const persona = segment.personaIds[(row + column) % Math.max(1, segment.personaIds.length)] ?? '';
        push(segment, stage, others[(row + column) % others.length], otherWeight, persona, review);
      }
    });
  });

  /* ADT-003: the first segment plans every media channel the brand may select, at the stage that lists it. */
  const first = rows[0];
  for (const kind of first ? mix.mediaKinds : []) {
    const channel = offered.find((c) => c.kind === kind);
    if (!channel || lines.some((l) => l.segmentId === first.id && l.channelId === channel.id)) continue;
    const stage = MIX_STAGES.find((s) => mix.stageKinds[s].includes(kind)) ?? 'conversion';
    push(first, stage, channel, STAGE_WEIGHTS[stage][1], '', isoFromToday(45));
  }

  /* FR-5.1.03's seeded case: everything but the review date, so it gets nothing. */
  const others = optionsFor('consideration').slice(1);
  if (rows.length > 0 && others.length > 0) {
    push(rows[0], 'consideration', others[others.length - 1], 10, '', '');
  }
  return lines;
}

/** The first segment's lines are approved, except on a channel still waiting for a signature. */
function withApprovals(
  lines: ChannelLine[],
  budgets: SegmentBudget[],
  limit: number,
  firstSegmentId: string,
  approverId: string,
): ChannelLine[] {
  const channelBudget = (channelId: string) => sum(lines.filter((l) => l.channelId === channelId).map((l) => l.budget));
  const approved = lines.map((line) =>
    line.segmentId === firstSegmentId && canReceiveBudget(line) && channelBudget(line.channelId) <= limit
      ? { ...line, ...lineApproval(approverId, isoFromToday(-12)) }
      : line,
  );
  return withAllocatedBudgets(approved, budgets);
}

/**
 * WF-010 / ADT-005. The paid media lines the pack approves at a set amount, so the plan's
 * media bookings fit their channels. Each stays inside its segment: the segment's open
 * lines share what is left, so the plan total does not move.
 */
function withApprovedMedia(
  lines: ChannelLine[],
  budgets: SegmentBudget[],
  approved: PlanMix['approvedMedia'],
  offered: ChannelRegisterEntry[],
  approverId: string,
): ChannelLine[] {
  if (approved.length === 0) return lines;
  const kindOf = (line: ChannelLine) => offered.find((c) => c.id === line.channelId)?.kind;
  const amounts = new Map<string, number>();
  for (const media of approved) {
    const line = lines.find((l) => l.segmentId === media.segmentId && kindOf(l) === media.kind && canReceiveBudget(l));
    if (line) amounts.set(line.id, media.amount);
  }
  const set = lines.map((line) => {
    const amount = amounts.get(line.id);
    return amount === undefined ? line : { ...line, ...lineApproval(approverId, isoFromToday(-12)), budget: amount };
  });
  return withAllocatedBudgets(set, budgets);
}

function buildFacts(
  brandId: string,
  lines: ChannelLine[],
  offered: ChannelRegisterEntry[],
  planTotal: number,
  model: BusinessModel,
  firstId: number,
): { facts: ChannelPeriodFact[]; rates: ChannelPlanRate[] } {
  const used = [...new Set(lines.map((l) => l.channelId))].flatMap((id) => offered.filter((c) => c.id === id));
  /* A channel the mix has since dropped, so a period can differ in shape, not only size. */
  const dropped = offered.find((c) => !used.includes(c));
  const factor = model === 'B2B' ? ACCOUNT_COST_FACTOR : 1;
  const costOf = (channel: ChannelRegisterEntry) => COST_BY_PESO[channel.peso || 'Paid'] * factor;
  const facts: ChannelPeriodFact[] = [];
  const rates: ChannelPlanRate[] = [];

  for (const channel of [...used, ...(dropped ? [dropped] : [])]) {
    const key = `${brandId}-${channel.id}`;
    const planned = sum(lines.filter((l) => l.channelId === channel.id).map((l) => l.budget));
    const base = planned > 0 ? planned : Math.round(planTotal * 0.06);
    const targetShare = 0.35 + 0.4 * stableFraction(`${key}-target`);
    if (planned > 0) {
      rates.push({
        id: `CPR-${pad(firstId + rates.length)}`,
        brandId,
        channelId: channel.id,
        costPerReached: Math.round(costOf(channel) * (0.9 + 0.2 * stableFraction(`${key}-rate`)) * 100) / 100,
        targetShare: Math.round(targetShare * 100) / 100,
      });
    }
    MIX_PERIODS.forEach((period, index) => {
      if (index === 0 && planned === 0) return;
      const spread = stableFraction(`${key}-${period.id}-spend`);
      const spend = Math.round((base * (index === 0 ? 0.9 + 0.2 * spread : 0.6 + 0.7 * spread)) / BUDGET_UNIT) * BUDGET_UNIT;
      const cost = costOf(channel) * (0.8 + 0.4 * stableFraction(`${key}-${period.id}-cost`));
      const reachedTargets = Math.round(spend / cost);
      facts.push({
        id: `CPF-${pad(firstId * 5 + facts.length, 4)}`,
        brandId,
        channelId: channel.id,
        periodId: period.id,
        spend,
        reach: Math.round(reachedTargets / (targetShare * (0.9 + 0.2 * stableFraction(`${key}-${period.id}-reach`)))),
        reachedTargets,
      });
    });
  }
  return { facts, rates };
}

function build(pack: DemoPackId): ChannelsSeed {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const { channels } = getChannelCreativeSeed(pack);
  /* ARCH-003: funded against the segments as seeded, so a card's target leaves the money where it was. */
  const targetSegments = planFundingSegments(pack);
  const approverId = db.stakeholders.find((s) => s.role === DEMAND_GEN_DIRECTOR_ROLE)?.id ?? db.stakeholders[0].id;
  const mix = planMixOf(pack);

  const seed: ChannelsSeed = {
    lines: [],
    segmentBudgets: [],
    splits: [],
    limits: [],
    signoffs: [],
    periodFacts: [],
    planRates: [],
  };

  db.brands.forEach((brand) => {
    const model = businessModelOf(brand.id, edb);
    const offered = selectableChannels(channels, model);
    const rows = planRows(targetSegments, brand.id, model);
    const funded = fundedRows(rows);
    const total = brandPlanTotal(db, brand.id);
    const parts = splitExact(total, funded.map(segmentWeight));
    const budgets = funded.map((segment, index): SegmentBudget => ({
      id: `SGB-${pad(seed.segmentBudgets.length + index + 1)}`,
      brandId: brand.id,
      segmentId: segment.id,
      total: parts[index],
    }));

    const limit = Math.round((total * SEEDED_LIMIT_SHARE) / 1000) * 1000;
    const drafted = withAllocatedBudgets(buildBrandLines(brand.id, funded, offered, edb, seed.lines.length + 1, mix), budgets);
    const lines = withApprovedMedia(
      withApprovals(drafted, budgets, limit, funded[0]?.id ?? '', approverId),
      budgets,
      mix.approvedMedia.filter((m) => m.brandId === brand.id),
      offered,
      approverId,
    );
    const { facts, rates } = buildFacts(brand.id, lines, offered, total, model, seed.periodFacts.length + 1);

    const planned = [...new Set(lines.map((l) => l.channelId))];
    const splits = planned.map((channelId, index): ChannelSplit => {
      const peso = offered.find((c) => c.id === channelId)?.peso ?? '';
      const { brandPct } = defaultSplit(peso);
      /* Between 5 and 15, so the reserve differs channel by channel. */
      const reserve = 5 + Math.floor(stableFraction(`${brand.id}-${channelId}-test`) * 11);
      return {
        id: `CSP-${pad(seed.splits.length + index + 1)}`,
        brandId: brand.id,
        channelId,
        brandPct,
        performancePct: 100 - brandPct - reserve,
        testPct: reserve,
      };
    });

    seed.lines.push(...lines);
    seed.segmentBudgets.push(...budgets);
    seed.splits.push(...splits);
    seed.limits.push({ id: `RLM-${brand.id}`, brandId: brand.id, amount: limit });
    seed.periodFacts.push(...facts);
    seed.planRates.push(...rates);
  });
  return seed;
}

const cache = new Map<DemoPackId, ChannelsSeed>();

export function getChannelsSeed(pack: DemoPackId = activeDemoPackId()): ChannelsSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const built = build(pack);
  cache.set(pack, built);
  return built;
}

/** Every link in this module's seed. Empty means healthy. */
export function assertChannelLinks(
  seed: ChannelsSeed,
  db: Pick<SeedDB, 'brands' | 'customerPersonas'>,
  channels: readonly ChannelRegisterEntry[],
  segments: readonly TargetSegment[],
): string[] {
  const problems: string[] = [];
  const has = (rows: readonly { id: string }[], id: string) => rows.some((row) => row.id === id);
  for (const line of seed.lines) {
    if (!has(db.brands, line.brandId)) problems.push(`${line.id} -> brand`);
    if (!has(channels, line.channelId)) problems.push(`${line.id} -> channel`);
    if (!has(segments, line.segmentId)) problems.push(`${line.id} -> segment`);
    if (line.personaId && !has(db.customerPersonas, line.personaId)) problems.push(`${line.id} -> persona`);
  }
  for (const budget of seed.segmentBudgets) {
    if (!has(db.brands, budget.brandId)) problems.push(`${budget.id} -> brand`);
    if (!has(segments, budget.segmentId)) problems.push(`${budget.id} -> segment`);
  }
  for (const fact of seed.periodFacts) {
    if (!has(channels, fact.channelId)) problems.push(`${fact.id} -> channel`);
  }
  return problems;
}

/** Whether a channel is ready for a plan, in words for the register. */
export function planReadiness(channel: Pick<ChannelRegisterEntry, 'peso'>): string {
  return canUseInPlan(channel) ? 'Yes' : 'No: needs a PESO class';
}
