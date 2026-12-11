/**
 * X3 Workflow, Approvals, and Governance: every rule the page shows, as pure
 * functions, and the records only this module owns.
 *
 * Classification is not new here. `assessAsset` and `riskTierOf` (execution.ts) and
 * `assetRoute` (guardrails.ts) decide the tier and the route; this module only says
 * what facts an asset or a content item feeds them.
 *
 * A governed item (`GovItem`) is the fuller path. Its steps are carried by ordinary
 * `Approval` rows, so the inbox, the record page, the blocker line and `decide()`
 * all work on them unchanged. `decideStep` is what stops one approval moving the
 * subject while other reviewers are still to answer.
 *
 * The demo clock never moves, so sample windows and deadlines run on `GovClock`,
 * an offset only the Platform Admin adds to, from Administration (AGOV-001). Every timer here takes
 * `nowMs`, and every sweep is idempotent against what is already stored, the
 * pattern of `connectorAlertsDue`.
 */

import { routablePeople } from '@/data/enterprise/access';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import type {
  Approval, ApprovalStatus, Campaign, Content, ContentVersion, EntityName, Notification, SeedDB, Stakeholder, Workflow, WorkflowStage,
} from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDate } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { NEW_ORG_ROLES, orgRoleOf, withOrgRights } from '@/lib/orgRoles';
import type { AppRole } from '@/lib/rbac';
import { getBrandMarketSeed } from './brandMarket';
import { getChannelCreativeSeed, type ManagedAsset } from './channelCreative';
import { ASSET_KINDS, assetCheckInput, assetStatusOf, getDamSeed, versionId, type AssetVersion, type DamAsset } from './dam';
import {
  ALL_BRAND_ROLES, BRAND_APPROVER_ROLE, CAMPAIGN_MANAGER_ROLE, EXECUTION_AUTHOR_ROLES, LEGAL_APPROVER_ROLE, PMO_ROLE,
  RISK_TIERS, assessAsset, getExecutionSeed, riskTierOf,
  type AssetAssessment, type ExecutionApproval, type ExecutionScope, type RiskContext, type RiskTier,
} from './execution';
import {
  BLANK_ASSET_CLAIMS, assetInputOf, getGuardrailsSeed,
  type AssetClaimsInput, type AssetClaimsRecord, type AssetRouteKind, type ClaimRecord,
} from './guardrails';
import { businessModelOf, getEnterpriseDB } from './index';
import { CLAIM_SIGNERS, narrowestHolder } from './orgApproval';
import type { DraftErrors } from './programs';
import type { GovernedTileView } from './scorecard';
import { stableFraction } from './strategy';
import type { EnterpriseDB } from './types';

export const APPROVAL_GOV_COLLECTIONS = {
  chains: 'approvalGov.chains',
  items: 'approvalGov.items',
  records: 'approvalGov.records',
  pauses: 'approvalGov.pauses',
  escalations: 'approvalGov.escalations',
  clock: 'approvalGov.clock',
} as const;

const HOUR_MS = 3_600_000;
const isoOf = (ms: number): string => new Date(ms).toISOString();
const hoursAfter = (iso: string, hours: number): string => isoOf(Date.parse(iso) + hours * HOUR_MS);

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The legal and brand approvers are M7.1's. Finance has no role of its own. */
export const FINANCE_APPROVER_ROLE: AppRole = 'Executive';
/** The campaign manager submits; the roles that may author a campaign. XC-020: not the Platform Admin. */
export const SUBMIT_ROLES: readonly AppRole[] = EXECUTION_AUTHOR_ROLES;
/**
 * Chains are set for a brand by the people who answer for it: the CMO, and the Head of
 * Brand. AGOV-004: the Platform Admin sees chains read-only, and of the Brand Manager role
 * only the Head of Brand edits (`canEditChain`); a one-brand Brand Manager is a reviewer
 * on the chain, not its editor. An edit is a proposal until approved (chainChange.ts).
 */
export const CHAIN_EDIT_ROLES: readonly AppRole[] = ['CMO', BRAND_APPROVER_ROLE];

export const GOV_ROLE_NOTE =
  'Legal approvers are the Legal/Compliance Reviewer, brand approvers the Brand Manager and finance approvers the Executive. The Campaign Manager and the CMO submit; the Platform Admin reads. The Executive also stands in for the PMO and monitors every brand.';

/**
 * No record names a person's manager, so the step up is by role. A brand with no
 * named reviewer gets the CMO, and the CMO and the Executive escalate to each other.
 */
export const MANAGER_ROLE_OF: Partial<Record<AppRole, AppRole>> = {
  /* The structure states every line, so its roles step up the way the document has them. */
  ...Object.fromEntries(NEW_ORG_ROLES.map((role) => [role, orgRoleOf(role)?.reportsTo as AppRole])),
  [LEGAL_APPROVER_ROLE]: 'Executive',
  [BRAND_APPROVER_ROLE]: 'CMO',
  [CAMPAIGN_MANAGER_ROLE]: 'CMO',
  [PMO_ROLE]: 'CMO',
  CMO: 'Executive',
  'Corporate Comms Manager': 'CMO',
  'Content Manager': 'CMO',
  'PR Manager': 'Corporate Comms Manager',
  'Internal Comms Manager': 'Corporate Comms Manager',
};

type Person = Pick<Stakeholder, 'id' | 'role' | 'brandIds'>;

/**
 * AGOV-002. A one-brand holder of a role steps up first to the person in the same role
 * who holds all of its brands and more: a business-unit Brand Manager's approvals go to
 * the Head of Brand after the SLA, not to the CMO. Of several, the narrowest of them.
 */
function wideHolderOf<T extends Person>(person: Person, stakeholders: readonly T[]): T | undefined {
  const wider = stakeholders.filter(
    (s) =>
      s.id !== person.id &&
      s.role === person.role &&
      s.brandIds.length > person.brandIds.length &&
      person.brandIds.every((b) => s.brandIds.includes(b)),
  );
  return narrowestHolder(wider);
}

export function managerOf<T extends Person>(stakeholderId: string, stakeholders: readonly T[]): T | undefined {
  const person = stakeholders.find((s) => s.id === stakeholderId);
  if (!person) return undefined;
  if (person.role === BRAND_APPROVER_ROLE) {
    const head = wideHolderOf(person, stakeholders);
    if (head) return head;
  }
  const role = MANAGER_ROLE_OF[person.role] ?? 'CMO';
  return stakeholders.find((s) => s.role === role && s.id !== person.id);
}

export interface GovActor {
  role: AppRole;
  stakeholderId: string;
  brandIds: readonly string[];
}

export const canSubmit = (role: AppRole): boolean => SUBMIT_ROLES.includes(role);

/** The leads and VPs who decide what lands in their inbox. A stage assignee does so by stage. */
const QUEUE_ROLES: readonly AppRole[] = withOrgRights<AppRole>([], 'approvals', 'A');
export const canDecideQueue = (role: AppRole): boolean => QUEUE_ROLES.includes(role);

/** SC-16: a role is granted per brand, so holding the role on one brand gives nothing on another. */
export const holdsBrand = (actor: Pick<GovActor, 'role' | 'brandIds'>, brandId: string): boolean =>
  ALL_BRAND_ROLES.includes(actor.role) || actor.brandIds.includes(brandId);

/**
 * AGOV-004. The Head of Brand: the pack's own Brand Manager who holds every brand. The
 * Brand Manager role is also the base role of the one-brand Brand Managers, so the edit
 * right is tested on the person, not the role. Empty where the pack has no such person.
 */
export function headOfBrandId(pack: DemoPackId = activeDemoPackId()): string {
  const db = getPackDB(pack);
  return db.stakeholders.find((s) => s.role === BRAND_APPROVER_ROLE && db.brands.every((b) => s.brandIds.includes(b.id)))?.id ?? '';
}

export const canEditChain = (
  actor: Pick<GovActor, 'role' | 'brandIds' | 'stakeholderId'>,
  brandId: string,
  headId: string = headOfBrandId(),
): boolean => {
  if (!CHAIN_EDIT_ROLES.includes(actor.role) || !holdsBrand(actor, brandId)) return false;
  return actor.role !== BRAND_APPROVER_ROLE || (actor.stakeholderId !== '' && actor.stakeholderId === headId);
};

export const CHAIN_EDIT_REFUSAL = 'Only the CMO and the Head of Brand change a chain, for brands they hold.';

/* ------------------------------------------------------------------ */
/* The simulated clock                                                 */
/* ------------------------------------------------------------------ */

export interface GovClock {
  id: string;
  offsetHours: number;
}

export const CLOCK_ID = 'CLOCK';
/** Time only moves forward, as it would for real. */
export const SIMULATE_STEPS: readonly number[] = [4, 24, 72];

export const clockMs = (clock: readonly Pick<GovClock, 'offsetHours'>[]): number =>
  DEMO_NOW_MS + (clock[0]?.offsetHours ?? 0) * HOUR_MS;
export const clockIso = (clock: readonly Pick<GovClock, 'offsetHours'>[]): string => isoOf(clockMs(clock));

/**
 * AGOV-001. The clock is shared: moving it escalates every overdue approval, on every
 * brand, for everyone. Only the Platform Admin moves it, from Administration, and only
 * after a confirm. The approval governance page shows it and nothing more.
 */
export const CLOCK_ROLE: AppRole = 'Platform Admin';
export const canMoveClock = (role: AppRole): boolean => role === CLOCK_ROLE;
export const CLOCK_REFUSAL = 'Only the Platform Admin moves the demo clock, from Administration.';

export type ClockMove = { ok: true; offsetHours: number } | { ok: false; reason: string };

export function moveClock(role: AppRole, clock: readonly Pick<GovClock, 'offsetHours'>[], hours: number): ClockMove {
  if (!canMoveClock(role)) return { ok: false, reason: CLOCK_REFUSAL };
  if (!Number.isFinite(hours) || hours <= 0) return { ok: false, reason: 'The clock only goes forward.' };
  return { ok: true, offsetHours: (clock[0]?.offsetHours ?? 0) + hours };
}

/** The confirm Administration shows before the clock moves. */
export const clockMoveObject = (hours: number): string => `the demo clock ${hours} hours for everyone`;
export const CLOCK_MOVE_CONSEQUENCE = 'Overdue approvals will escalate.';

/* ------------------------------------------------------------------ */
/* FR-X3.01 Risk classification                                        */
/* ------------------------------------------------------------------ */

const PRICE_TAG = 'price-shown';
/** A currency amount, or a percentage off. */
const PRICE_PATTERN = /[$£€¥]\s?\d|\b\d+(?:\.\d+)?\s?%\s?off\b/i;

/** An asset's claims are on its DAM record and on any M4.2 overlay, so both are read. */
export const classifyAsset = (
  asset: DamAsset,
  overlay: AssetClaimsRecord | undefined,
  ctx: RiskContext,
): AssetAssessment => assessAsset({ brandId: asset.brandId }, assetCheckInput(asset, overlay ? assetInputOf(overlay) : undefined), ctx);

/**
 * What a content item feeds the same rule check: its copy, the claims that copy
 * quotes, and any price it shows. An embedded asset that is approved has cleared its
 * claims on its own record; one that has not brings them into this item.
 */
export function contentOverlay(
  version: Pick<ContentVersion, 'body' | 'assetIds'>,
  claims: readonly Pick<ClaimRecord, 'id' | 'wording'>[],
  assets: readonly Pick<ManagedAsset, 'id' | 'status' | 'expiryDate' | 'claimIds'>[],
): AssetClaimsInput {
  const text = version.body.toLowerCase();
  const quoted = claims.filter((c) => c.wording.trim() && text.includes(c.wording.toLowerCase())).map((c) => c.id);
  const uncleared = (version.assetIds ?? []).flatMap((id) => {
    const asset = assets.find((a) => a.id === id);
    return asset && assetStatusOf(asset) !== 'Approved' ? asset.claimIds : [];
  });
  return {
    ...BLANK_ASSET_CLAIMS,
    claimIds: [...new Set([...quoted, ...uncleared])],
    usageTags: PRICE_PATTERN.test(version.body) ? [PRICE_TAG] : [],
    copy: version.body,
  };
}

/** A workflow with a legal stage is the regulated path, such as medical, legal and regulatory review. */
export const regulatedWorkflow = (
  workflowId: string,
  stages: readonly Pick<WorkflowStage, 'workflowId' | 'assigneeRole'>[],
): boolean => stages.some((s) => s.workflowId === workflowId && s.assigneeRole === LEGAL_APPROVER_ROLE);

export function classifyContent(
  content: Pick<Content, 'brandId' | 'workflowId'>,
  version: Pick<ContentVersion, 'body' | 'assetIds'>,
  ctx: RiskContext,
  assets: readonly Pick<ManagedAsset, 'id' | 'status' | 'expiryDate' | 'claimIds'>[],
  stages: readonly Pick<WorkflowStage, 'workflowId' | 'assigneeRole'>[],
): AssetAssessment {
  const overlay = contentOverlay(version, ctx.claims, assets);
  const assessment = assessAsset({ brandId: content.brandId }, overlay, ctx);
  if (assessment.tier === 'high' || !regulatedWorkflow(content.workflowId, stages)) return assessment;
  return {
    ...assessment,
    tier: riskTierOf({ conflicts: assessment.conflicts, claimIds: overlay.claimIds, regulated: true }),
    reasons: ['Runs on a regulated workflow.', ...assessment.reasons.filter((r) => r !== 'No claim, price or conflict.')],
    route: 'Full review',
    routeReason: 'Fast track is for low risk only, and regulated content is high risk.',
  };
}

export const CLASSIFICATION_RULES: readonly { tier: RiskTier; rule: string }[] = [
  { tier: 'high', rule: 'A conflict with the rule check, a compliance or safety claim, or content on a regulated workflow.' },
  { tier: 'medium', rule: 'Any other claim, a price, or a brand with no approved brand card. An asset with a claim is never low.' },
  { tier: 'low', rule: 'None of the above. A low-risk item takes the fast track.' },
];

/* ------------------------------------------------------------------ */
/* Approval chains, per brand                                          */
/* ------------------------------------------------------------------ */

export type ReviewMode = 'Sequence' | 'Parallel';
export const REVIEW_MODES: readonly ReviewMode[] = ['Sequence', 'Parallel'];
export type ChainSide = 'B2B' | 'B2C';

export const CHAIN_CATEGORIES = {
  B2B: ['Proposal legal review', 'Proposal procurement review'],
  B2C: ['Claims', 'Pricing', 'Promotion'],
} as const;
export type ChainCategory = (typeof CHAIN_CATEGORIES)[ChainSide][number];

export interface ChainReviewer {
  label: string;
  role: AppRole;
  stakeholderId: string;
}

export interface ApprovalChain {
  id: string;
  brandId: string;
  side: ChainSide;
  category: ChainCategory;
  mode: ReviewMode;
  reviewers: ChainReviewer[];
  /** Each reviewer has this long from the moment their step opens. */
  deadlineHours: number;
  /** How long before the deadline the reminder goes. */
  reminderHours: number;
  /** The set time for a fast-track sample. */
  sampleHours: number;
  samplerStakeholderId: string;
}

const CHAIN_SHAPES: Record<ChainCategory, { mode: ReviewMode; roles: readonly (readonly [string, AppRole])[] }> = {
  'Proposal legal review': { mode: 'Sequence', roles: [['Legal review', LEGAL_APPROVER_ROLE], ['Brand review', BRAND_APPROVER_ROLE]] },
  'Proposal procurement review': { mode: 'Parallel', roles: [['Procurement review', FINANCE_APPROVER_ROLE], ['Legal review', LEGAL_APPROVER_ROLE]] },
  Claims: { mode: 'Sequence', roles: [['Claims review', LEGAL_APPROVER_ROLE], ['Brand review', BRAND_APPROVER_ROLE]] },
  Pricing: { mode: 'Parallel', roles: [['Pricing review', FINANCE_APPROVER_ROLE], ['Brand review', BRAND_APPROVER_ROLE]] },
  Promotion: { mode: 'Sequence', roles: [['Promotion review', BRAND_APPROVER_ROLE], ['Legal review', LEGAL_APPROVER_ROLE]] },
};

/** The role a chain's stage was built for, whoever is named on it now. */
export const stageRoleOf = (category: ChainCategory, index: number): AppRole | undefined => CHAIN_SHAPES[category]?.roles[index]?.[1];

/** Who holds a role on a brand, or the CMO where nobody does. */
export function reviewerFor<T extends Person>(
  role: AppRole,
  brandId: string,
  excludedIds: readonly string[],
  stakeholders: readonly T[],
): T | undefined {
  const free = stakeholders.filter((s) => !excludedIds.includes(s.id));
  return narrowestHolder(free.filter((s) => s.role === role && s.brandIds.includes(brandId))) ?? free.find((s) => s.role === 'CMO' && s.brandIds.includes(brandId));
}

/**
 * APPR-003. Where the company says its Chief Executive takes escalations only, a chain's
 * finance step (pricing, procurement) goes to the finance analyst who holds the brand, and
 * the Executive is left to the SLA escalations that reach it. Elsewhere the Executive stays
 * the finance approver.
 */
const FINANCE_REVIEWER_ROLE_IN: Readonly<Partial<Record<DemoPackId, AppRole>>> = { cpg: 'Finance Analyst' };

function financeReviewerFor<T extends Person>(brandId: string, people: readonly T[], pack: DemoPackId): T | undefined {
  const role = FINANCE_REVIEWER_ROLE_IN[pack];
  return role ? narrowestHolder(people.filter((p) => p.role === role && p.brandIds.includes(brandId))) : undefined;
}

/**
 * APPR-003. Who answers for a brand's asset approvals: its own Brand Manager, the Head of
 * Brand only where no one-brand Brand Manager holds it.
 */
export const brandOwnerOf = <T extends Person>(brandId: string, people: readonly T[]): T | undefined =>
  narrowestHolder(people.filter((p) => p.role === BRAND_APPROVER_ROLE && p.brandIds.includes(brandId)));

/**
 * APPR-003. What an approval escalated to this person says about where it came from:
 * "Escalated from Chief Marketing Officer". Null when it was not escalated to them.
 */
export function escalatedFromLine(
  rowId: string,
  toStakeholderId: string,
  escalations: readonly Pick<EscalationRecord, 'rowId' | 'toStakeholderId' | 'fromStakeholderId'>[],
  nameOf: (stakeholderId: string) => string,
): string | null {
  const escalation = escalations.find((e) => e.rowId === rowId && e.toStakeholderId === toStakeholderId);
  return escalation ? `Escalated from ${nameOf(escalation.fromStakeholderId).split(',')[0].trim()}` : null;
}

/** SC-16: only someone who holds the brand can be named on its chain. */
export const reviewerOptions = <T extends Person>(brandId: string, stakeholders: readonly T[]): T[] =>
  stakeholders.filter((s) => s.brandIds.includes(brandId) && s.role !== 'Agency User');

const sidesOf = (brandId: string, edb: EnterpriseDB): readonly ChainSide[] => {
  const model = businessModelOf(brandId, edb);
  return model === 'mixed' ? ['B2B', 'B2C'] : [model];
};

function buildChains(db: SeedDB, edb: EnterpriseDB, pack: DemoPackId): ApprovalChain[] {
  /* AGOV-002: a brand's own Brand Manager is an overlay person, so route over everyone. */
  const people = routablePeople(pack);
  return db.brands.flatMap((brand) =>
    sidesOf(brand.id, edb).flatMap((side) =>
      CHAIN_CATEGORIES[side].map((category): ApprovalChain => {
        const shape = CHAIN_SHAPES[category];
        const reviewers = shape.roles.flatMap(([label, role]) => {
          const person = (role === FINANCE_APPROVER_ROLE ? financeReviewerFor(brand.id, people, pack) : undefined) ?? reviewerFor(role, brand.id, [], people);
          return person ? [{ label, role: person.role, stakeholderId: person.id }] : [];
        });
        const sampler = reviewerFor(BRAND_APPROVER_ROLE, brand.id, [], people);
        return {
          id: `CHN-${brand.id}-${category.replace(/\s+/g, '-').toUpperCase()}`,
          brandId: brand.id,
          side,
          category,
          mode: shape.mode,
          reviewers,
          deadlineHours: 48,
          reminderHours: 24,
          sampleHours: 24,
          samplerStakeholderId: sampler?.id ?? '',
        };
      }),
    ),
  );
}

export interface ChainDraft {
  mode: ReviewMode;
  reviewerIds: string[];
  deadlineHours: string;
  reminderHours: string;
  sampleHours: string;
  samplerStakeholderId: string;
}

export const draftFromChain = (chain: ApprovalChain): ChainDraft => ({
  mode: chain.mode,
  reviewerIds: chain.reviewers.map((r) => r.stakeholderId),
  deadlineHours: String(chain.deadlineHours),
  reminderHours: String(chain.reminderHours),
  sampleHours: String(chain.sampleHours),
  samplerStakeholderId: chain.samplerStakeholderId,
});

const positive = (text: string): boolean => Number.isFinite(Number(text)) && Number(text) > 0;

export function validateChainDraft(draft: ChainDraft, brandId: string, stakeholders: readonly Person[]): DraftErrors {
  const errors: DraftErrors = {};
  const holders = reviewerOptions(brandId, stakeholders).map((s) => s.id);
  if (draft.reviewerIds.some((id) => !id)) errors.reviewers = 'Name a reviewer for every step.';
  else if (new Set(draft.reviewerIds).size < draft.reviewerIds.length) errors.reviewers = 'Name a different reviewer for each step.';
  else if (draft.reviewerIds.some((id) => !holders.includes(id))) errors.reviewers = 'Every reviewer must hold this brand.';
  if (!positive(draft.deadlineHours)) errors.deadlineHours = 'Enter the deadline in hours, above zero.';
  if (!positive(draft.reminderHours)) errors.reminderHours = 'Enter the reminder in hours, above zero.';
  else if (positive(draft.deadlineHours) && Number(draft.reminderHours) >= Number(draft.deadlineHours)) {
    errors.reminderHours = 'The reminder must go before the deadline, so keep it shorter.';
  }
  if (!positive(draft.sampleHours)) errors.sampleHours = 'Enter the sample window in hours, above zero.';
  if (!holders.includes(draft.samplerStakeholderId)) errors.sampler = 'Choose a sample reviewer who holds this brand.';
  return errors;
}

export function chainPatchFromDraft(draft: ChainDraft, chain: ApprovalChain, stakeholders: readonly Person[]): Partial<ApprovalChain> {
  return {
    mode: draft.mode,
    reviewers: chain.reviewers.map((reviewer, index) => {
      const id = draft.reviewerIds[index];
      return { ...reviewer, stakeholderId: id, role: stakeholders.find((s) => s.id === id)?.role ?? reviewer.role };
    }),
    deadlineHours: Number(draft.deadlineHours),
    reminderHours: Number(draft.reminderHours),
    sampleHours: Number(draft.sampleHours),
    samplerStakeholderId: draft.samplerStakeholderId,
  };
}

/** A mixed brand reads its side from the asset's kind, and otherwise runs the B2C chains. */
export function sideFor(brandId: string, edb: EnterpriseDB, assetKind?: string): ChainSide {
  const sides = sidesOf(brandId, edb);
  if (sides.length === 1) return sides[0];
  return assetKind && (ASSET_KINDS.B2B as readonly string[]).includes(assetKind) ? 'B2B' : 'B2C';
}

/** Scenario coverage: B2B is legal and procurement on proposals, B2C is claims, pricing and promotion. */
export function categoryFor(side: ChainSide, overlay: Pick<AssetClaimsInput, 'claimIds' | 'usageTags'>): ChainCategory {
  const priced = overlay.usageTags.includes(PRICE_TAG);
  if (side === 'B2B') return priced ? 'Proposal procurement review' : 'Proposal legal review';
  if (priced) return 'Pricing';
  return overlay.claimIds.length > 0 ? 'Claims' : 'Promotion';
}

export const chainOf = (brandId: string, category: ChainCategory, chains: readonly ApprovalChain[]): ApprovalChain | undefined =>
  chains.find((c) => c.brandId === brandId && c.category === category);

/* ------------------------------------------------------------------ */
/* Governed items and their steps                                      */
/* ------------------------------------------------------------------ */

export type GovSubjectEntity = Extract<EntityName, 'Content' | 'Asset'>;
export type StepKind = 'Owner' | 'Sample' | 'Review';
export type StepState = 'Waiting' | 'Active' | 'Approved' | 'Changes requested' | 'Rejected' | 'Withdrawn' | 'Lapsed';
export type ItemState = 'Awaiting owner' | 'Awaiting sample' | 'In review' | 'Waiting on requester' | 'Approved' | 'Rejected';

export interface GovStep {
  order: number;
  kind: StepKind;
  label: string;
  role: AppRole;
  reviewerStakeholderId: string;
  managerStakeholderId: string;
  state: StepState;
  /** The `Approval` row that carries this step. Empty until it opens. */
  approvalId: string;
  activatedAt: string;
  dueAt: string;
  decidedAt: string;
}

export interface GovItem {
  id: string;
  subjectEntity: GovSubjectEntity;
  subjectId: string;
  title: string;
  brandId: string;
  /** Empty when the item belongs to no campaign. */
  campaignId: string;
  side: ChainSide;
  category: ChainCategory;
  chainId: string;
  tier: RiskTier;
  route: AssetRouteKind;
  routeReason: string;
  reasons: string[];
  ownerStakeholderId: string;
  requesterStakeholderId: string;
  samplerStakeholderId: string;
  versionId: string;
  versionLabel: string;
  mode: ReviewMode;
  deadlineHours: number;
  reminderHours: number;
  sampleHours: number;
  round: number;
  steps: GovStep[];
  state: ItemState;
  raisedAt: string;
  /** Set when a fast-track item missed its sample and went back to the queue. */
  returnedToQueueAt: string;
  /** Empty while the item is open. */
  closedAt: string;
}

export const OPEN_ITEM_STATES: readonly ItemState[] = ['Awaiting owner', 'Awaiting sample', 'In review', 'Waiting on requester'];
export const isOpenItem = (item: Pick<GovItem, 'state'>): boolean => OPEN_ITEM_STATES.includes(item.state);

export const stepRowId = (item: Pick<GovItem, 'id' | 'round'>, step: Pick<GovStep, 'order'>): string =>
  `APR-${item.id}-R${item.round}-S${step.order}`;

export const itemOfApproval = <T extends Pick<GovItem, 'steps'>>(approvalId: string, items: readonly T[]): T | undefined =>
  items.find((item) => item.steps.some((s) => s.approvalId === approvalId));

export const stepOfApproval = (item: Pick<GovItem, 'steps'>, approvalId: string): GovStep | undefined =>
  item.steps.find((s) => s.approvalId === approvalId);

const stepHours = (item: Pick<GovItem, 'deadlineHours' | 'sampleHours'>, kind: StepKind): number =>
  kind === 'Sample' ? item.sampleHours : item.deadlineHours;

function openStep(item: Pick<GovItem, 'id' | 'round' | 'deadlineHours' | 'sampleHours'>, step: GovStep, at: string): GovStep {
  return { ...step, state: 'Active', approvalId: stepRowId(item, step), activatedAt: at, dueAt: hoursAfter(at, stepHours(item, step.kind)) };
}

/** Parallel steps all open together. A sequence opens one at a time, in order. */
function openNextSteps(item: Pick<GovItem, 'id' | 'round' | 'mode' | 'deadlineHours' | 'sampleHours'>, steps: readonly GovStep[], at: string): GovStep[] {
  const waiting = steps.filter((s) => s.state === 'Waiting');
  const toOpen = item.mode === 'Parallel' ? waiting : waiting.slice(0, 1);
  return steps.map((s) => (toOpen.includes(s) ? openStep(item, s, at) : s));
}

const blankStep = (order: number, kind: StepKind, label: string, reviewer: Person, stakeholders: readonly Person[]): GovStep => ({
  order, kind, label,
  role: reviewer.role,
  reviewerStakeholderId: reviewer.id,
  managerStakeholderId: managerOf(reviewer.id, stakeholders)?.id ?? '',
  state: 'Waiting', approvalId: '', activatedAt: '', dueAt: '', decidedAt: '',
});

/**
 * The document's second reviewer. Claims and pricing also need a Creative Lead and the
 * VP of Brand, on top of whoever the chain names, wherever those two hold the brand.
 */
const SECOND_REVIEW_CATEGORIES: readonly ChainCategory[] = ['Claims', 'Pricing'];

function secondReviewSteps(chain: ApprovalChain, taken: readonly string[], stakeholders: readonly Person[], from: number): GovStep[] {
  if (!SECOND_REVIEW_CATEGORIES.includes(chain.category)) return [];
  const people = CLAIM_SIGNERS.flatMap((role) => {
    const person = narrowestHolder(stakeholders.filter((s) => s.role === role && s.brandIds.includes(chain.brandId) && !taken.includes(s.id)));
    return person ? [person] : [];
  });
  return people.map((person, index) => blankStep(from + index, 'Review', `${person.role} review`, person, stakeholders));
}

/** GR-09: a named reviewer who owns or submitted the work gives way to someone else. */
function reviewStepsOf(chain: ApprovalChain, excludedIds: readonly string[], stakeholders: readonly Person[]): GovStep[] | null {
  const named: GovStep[] = [];
  for (const reviewer of chain.reviewers) {
    const usable = !excludedIds.includes(reviewer.stakeholderId) ? stakeholders.find((s) => s.id === reviewer.stakeholderId) : undefined;
    const taken = [...excludedIds, ...named.map((s) => s.reviewerStakeholderId)];
    const person = usable && !taken.includes(usable.id) ? usable : reviewerFor(reviewer.role, chain.brandId, taken, stakeholders);
    if (!person) return null;
    named.push(blankStep(named.length + 1, 'Review', reviewer.label, person, stakeholders));
  }
  if (named.length === 0) return null;
  const taken = [...excludedIds, ...named.map((s) => s.reviewerStakeholderId)];
  return [...named, ...secondReviewSteps(chain, taken, stakeholders, named.length + 1)];
}

/** The owner approves and a reviewer samples, who can never be the owner or the submitter. */
function fastTrackStepsOf(chain: ApprovalChain, ownerId: string, requesterId: string, stakeholders: readonly Person[]): GovStep[] | null {
  const owner = stakeholders.find((s) => s.id === ownerId);
  const excluded = [ownerId, requesterId];
  const named = excluded.includes(chain.samplerStakeholderId) ? undefined : stakeholders.find((s) => s.id === chain.samplerStakeholderId);
  const sampler = named ?? reviewerFor(BRAND_APPROVER_ROLE, chain.brandId, excluded, stakeholders) ?? reviewerFor(LEGAL_APPROVER_ROLE, chain.brandId, excluded, stakeholders);
  if (!owner || !sampler) return null;
  return [blankStep(1, 'Owner', 'Owner approval', owner, stakeholders), blankStep(2, 'Sample', 'Sample check', sampler, stakeholders)];
}

/** Which workflow stage a row sits at: the subject's own, on the stage for this role if it has one. */
export function stageFor(
  workflowId: string | undefined,
  role: AppRole,
  workflows: readonly Pick<Workflow, 'id' | 'appliesTo'>[],
  stages: readonly Pick<WorkflowStage, 'id' | 'workflowId' | 'order' | 'assigneeRole'>[],
): string {
  const id = workflowId ?? workflows.find((w) => w.appliesTo === 'Content')?.id;
  const own = stages.filter((s) => s.workflowId === id).slice().sort((a, b) => a.order - b.order);
  return (own.find((s) => s.assigneeRole === role) ?? own[own.length - 1] ?? stages[0])?.id ?? '';
}

/**
 * APPR-003. A legal step reads "Legal review" and a finance step its own label ("Pricing
 * review"): the content workflow has no stage for either role, so the row would otherwise
 * read as its last stage, "Brand approval". Brand and owner steps keep the workflow's stage.
 */
export function stageLabelOf(step: Pick<GovStep, 'role' | 'label' | 'kind'>): string | undefined {
  if (step.kind !== 'Review') return undefined;
  if (step.role === LEGAL_APPROVER_ROLE) return 'Legal review';
  return step.role === FINANCE_APPROVER_ROLE || step.role === 'Finance Analyst' ? step.label : undefined;
}

/** The row that carries an open step. It is an ordinary approval from here on. */
export function rowForStep(item: GovItem, step: GovStep, workflowStageId: string): Approval {
  const stageLabel = stageLabelOf(step);
  return {
    id: step.approvalId,
    subjectEntity: item.subjectEntity,
    subjectId: item.subjectId,
    subjectVersionId: item.versionId,
    workflowStageId,
    ...(stageLabel ? { stageLabel } : {}),
    approverStakeholderId: step.reviewerStakeholderId,
    status: 'Requested',
    slaDueAt: step.dueAt,
    comment: `${step.label} of ${item.versionLabel} (${item.tier} risk, ${item.route.toLowerCase()}).`,
    createdAt: step.activatedAt,
    updatedAt: step.activatedAt,
  };
}

/** Seeded items hold open steps with no row yet, so the watcher writes them once. */
export function approvalRowsDue(
  items: readonly GovItem[],
  approvals: readonly Pick<Approval, 'id'>[],
  stageOf: (item: GovItem, step: GovStep) => string,
): Approval[] {
  const stored = new Set(approvals.map((a) => a.id));
  return items.flatMap((item) =>
    item.steps
      .filter((s) => s.state === 'Active' && s.approvalId !== '' && !stored.has(s.approvalId))
      .map((s) => rowForStep(item, s, stageOf(item, s))),
  );
}

/* ------------------------------------------------------------------ */
/* Raising an approval                                                 */
/* ------------------------------------------------------------------ */

export interface RaiseSubject {
  entity: GovSubjectEntity;
  id: string;
  title: string;
  brandId: string;
  campaignId: string;
  ownerStakeholderId: string;
}

const CLOSED_CONTENT: readonly string[] = ['Published', 'Retired', 'Archived', 'Discarded'];

export const raisableContent = (status: string): boolean => !CLOSED_CONTENT.includes(status);

/** Why this person cannot raise an approval on this item, or null. */
export function raiseBlockReason(
  subject: Pick<RaiseSubject, 'entity' | 'id' | 'brandId'>,
  version: VersionRef | null,
  actor: GovActor,
  openRows: readonly Pick<QueueRow, 'subjectEntity' | 'subjectId' | 'open'>[],
): string | null {
  if (!canSubmit(actor.role)) return 'Only the Campaign Manager and the CMO submit for approval. The Executive monitors as the PMO, and the Platform Admin reads.';
  if (!holdsBrand(actor, subject.brandId)) return 'You do not hold this brand, so you cannot submit for it.';
  if (!version) return 'This item has no version yet, so there is nothing to approve.';
  const open = openRows.some((r) => r.open && r.subjectEntity === subject.entity && r.subjectId === subject.id);
  return open ? 'An approval is already open on this item.' : null;
}

export interface RaiseInput {
  /** The next item id, read from the store. */
  id: string;
  subject: RaiseSubject;
  version: VersionRef | null;
  assessment: AssetAssessment;
  chain: ApprovalChain | undefined;
  actor: GovActor;
  openRows: readonly Pick<QueueRow, 'subjectEntity' | 'subjectId' | 'open'>[];
  stakeholders: readonly Person[];
  at: string;
  stageOf: (item: GovItem, step: GovStep) => string;
}

export type RaiseResult = { ok: true; item: GovItem; rows: Approval[] } | { ok: false; reason: string };

/** FR-X3.01 to 03: the tier sets the route, and the brand's chain names who reviews. */
export function raiseApproval(input: RaiseInput): RaiseResult {
  const { id, subject, version, assessment, chain, actor, openRows, stakeholders, at, stageOf } = input;
  const blocked = raiseBlockReason(subject, version, actor, openRows);
  if (blocked) return { ok: false, reason: blocked };
  if (!chain || !version) return { ok: false, reason: 'This brand has no approval chain for that kind of item.' };

  const excluded = [subject.ownerStakeholderId, actor.stakeholderId];
  const fastTrack = assessment.route === 'Fast track';
  const planned = fastTrack ? fastTrackStepsOf(chain, subject.ownerStakeholderId, actor.stakeholderId, stakeholders) : reviewStepsOf(chain, excluded, stakeholders);
  if (!planned) return { ok: false, reason: 'The chain has no reviewer left once the owner and the submitter are set aside.' };

  const shell: GovItem = {
    id,
    subjectEntity: subject.entity,
    subjectId: subject.id,
    title: subject.title,
    brandId: subject.brandId,
    campaignId: subject.campaignId,
    side: chain.side,
    category: chain.category,
    chainId: chain.id,
    tier: assessment.tier,
    route: assessment.route,
    routeReason: assessment.routeReason,
    reasons: assessment.reasons,
    ownerStakeholderId: subject.ownerStakeholderId,
    requesterStakeholderId: actor.stakeholderId,
    samplerStakeholderId: planned.find((s) => s.kind === 'Sample')?.reviewerStakeholderId ?? chain.samplerStakeholderId,
    versionId: version.id,
    versionLabel: version.label,
    mode: fastTrack ? 'Sequence' : chain.mode,
    deadlineHours: chain.deadlineHours,
    reminderHours: chain.reminderHours,
    sampleHours: chain.sampleHours,
    round: 1,
    steps: planned,
    state: fastTrack ? 'Awaiting owner' : 'In review',
    raisedAt: at,
    returnedToQueueAt: '',
    closedAt: '',
  };
  const item = { ...shell, steps: openNextSteps(shell, planned, at) };
  return { ok: true, item, rows: approvalRowsDue([item], [], stageOf) };
}

export const nextItemId = (items: readonly Pick<GovItem, 'id'>[]): string => {
  const highest = items.reduce((max, item) => Math.max(max, Number(item.id.replace('GOV-', '')) || 0), 0);
  return `GOV-${String(highest + 1).padStart(3, '0')}`;
};

/* ------------------------------------------------------------------ */
/* FR-X3.02 and FR-X3.03 Deciding a step                               */
/* ------------------------------------------------------------------ */

export type StepDecision = Extract<ApprovalStatus, 'Approved' | 'Changes Requested' | 'Rejected'>;

export interface StepOutcome {
  patch: Partial<GovItem>;
  /** Steps that open as a result. Each needs its row. */
  opened: GovStep[];
  /** Rows of parallel reviewers whose answer is no longer needed. */
  withdrawn: string[];
  /** What happens to the subject, or null while reviewers are still to answer. */
  subject: StepDecision | null;
  /** Set when the item starts waiting on the requester. */
  pause: Omit<ApprovalPause, 'id'> | null;
}

const STEP_STATE_OF: Record<StepDecision, StepState> = { Approved: 'Approved', 'Changes Requested': 'Changes requested', Rejected: 'Rejected' };

/**
 * One decision on one step. The subject moves only when the chain is finished: every
 * reviewer has approved, or one has sent it back. A sample that fails sends it back
 * too, and a fast-track owner's approval stands only until the sample says otherwise.
 */
export function decideStep(item: GovItem, approvalId: string, decision: StepDecision, at: string): StepOutcome | null {
  const step = stepOfApproval(item, approvalId);
  if (!step || step.state !== 'Active') return null;
  const decided = item.steps.map((s) => (s === step ? { ...s, state: STEP_STATE_OF[decision], decidedAt: at } : s));

  if (decision !== 'Approved') {
    const others = decided.filter((s) => s.state === 'Active');
    const steps = decided.map((s) => (s.state === 'Active' || s.state === 'Waiting' ? { ...s, state: 'Withdrawn' as const } : s));
    const rejected = decision === 'Rejected';
    return {
      patch: { steps, state: rejected ? 'Rejected' : 'Waiting on requester', closedAt: rejected ? at : '' },
      opened: [],
      withdrawn: others.map((s) => s.approvalId),
      subject: decision,
      pause: rejected ? null : { ref: item.id, reason: `${step.label}: changes requested.`, from: at, to: '' },
    };
  }

  if (step.kind === 'Owner') {
    const steps = openNextSteps(item, decided, at);
    return {
      patch: { steps, state: 'Awaiting sample' },
      opened: steps.filter((s) => s.kind === 'Sample' && s.state === 'Active'),
      withdrawn: [], subject: 'Approved', pause: null,
    };
  }
  if (step.kind === 'Sample') {
    return { patch: { steps: decided, state: 'Approved', closedAt: at }, opened: [], withdrawn: [], subject: null, pause: null };
  }
  const finished = decided.filter((s) => s.kind === 'Review').every((s) => s.state === 'Approved');
  if (finished) return { patch: { steps: decided, state: 'Approved', closedAt: at }, opened: [], withdrawn: [], subject: 'Approved', pause: null };
  const steps = item.mode === 'Sequence' ? openNextSteps(item, decided, at) : decided;
  const opened = steps.filter((s) => s.state === 'Active' && !decided.some((d) => d.order === s.order && d.state === 'Active'));
  return { patch: { steps }, opened, withdrawn: [], subject: null, pause: null };
}

export type ResubmitResult = { ok: true; patch: Partial<GovItem>; rows: Approval[]; closePauseFrom: string } | { ok: false; reason: string };

/** The requester answers: the wait ends, and every reviewer sees the new version. */
export function resubmitItem(
  item: GovItem,
  version: VersionRef | null,
  actor: Pick<GovActor, 'stakeholderId'>,
  at: string,
  stageOf: (item: GovItem, step: GovStep) => string,
): ResubmitResult {
  if (item.state !== 'Waiting on requester') return { ok: false, reason: 'This item is not waiting on the requester.' };
  if (actor.stakeholderId !== item.requesterStakeholderId && actor.stakeholderId !== item.ownerStakeholderId) {
    return { ok: false, reason: 'Only the requester or the owner can resubmit this item.' };
  }
  const round = item.round + 1;
  /* An item that missed its sample stays on the reviewer it went back to. */
  const kept = item.returnedToQueueAt ? item.steps.filter((s) => s.kind === 'Review') : item.steps;
  const reset = kept.map((s): GovStep => ({ ...s, state: 'Waiting', approvalId: '', activatedAt: '', dueAt: '', decidedAt: '' }));
  const next = { ...item, round, versionId: version?.id ?? item.versionId, versionLabel: version?.label ?? item.versionLabel };
  const steps = openNextSteps(next, reset, at);
  const patch: Partial<GovItem> = {
    round, steps, versionId: next.versionId, versionLabel: next.versionLabel,
    state: item.route === 'Fast track' && item.returnedToQueueAt === '' ? 'Awaiting owner' : 'In review',
  };
  return { ok: true, patch, rows: approvalRowsDue([{ ...next, ...patch } as GovItem], [], stageOf), closePauseFrom: at };
}

/**
 * FR-X3.04. A chain approves one version. If the item changes part way, a reviewer
 * who has already approved has not seen what the next one is being asked to approve.
 */
export function staleVersionReason(item: Pick<GovItem, 'versionId' | 'versionLabel'>, live: VersionRef | null): string | null {
  if (!live || live.id === item.versionId) return null;
  return `This item changed after it was raised: ${item.versionLabel} went to review and ${live.label} is now current. Request changes, so every reviewer sees the new version.`;
}

/* ------------------------------------------------------------------ */
/* Decision comments                                                   */
/* ------------------------------------------------------------------ */

export const COMMENT_REQUIRED: readonly ApprovalStatus[] = ['Rejected', 'Changes Requested'];

/**
 * FR-X3.04: a decision that sends work back must say why. APPR-001: so must any decision
 * on an escalated or high-risk item, which `required` names (from
 * `decisionCommentRequirement`).
 */
export function decisionCommentError(status: ApprovalStatus, comment: string, required: string | null = null): string | null {
  if (comment.trim()) return null;
  if (COMMENT_REQUIRED.includes(status)) {
    return status === 'Rejected' ? 'Say why this is rejected. The owner sees this comment.' : 'Say what needs to change. The owner sees this comment.';
  }
  return required;
}

/** FR-7.1.03: work sent back reaches its owner with the comment. */
export function returnedAlert(
  approval: Pick<Approval, 'id' | 'subjectEntity' | 'subjectId'>,
  ownerId: string,
  title: string,
  comment: string,
  at: string,
): Notification {
  return notificationOf(`NTF-GOV-RET-${approval.id}`, ownerId, 'assignment', approval.subjectEntity, approval.subjectId, `${title} came back from approval: ${comment.trim()}`, at);
}

/** A request note, such as a proposed tone, stays above the decision's comment. */
export function mergedComment(existing: string | undefined, comment: string): string | undefined {
  const typed = comment.trim();
  if (!typed) return existing;
  return existing ? `${existing}\n\n${typed}` : typed;
}

/* ------------------------------------------------------------------ */
/* Versions                                                            */
/* ------------------------------------------------------------------ */

export interface VersionRef {
  id: string;
  label: string;
}

export interface VersionSources {
  contents: readonly Pick<Content, 'id' | 'currentVersionId'>[];
  contentVersions: readonly Pick<ContentVersion, 'id' | 'contentId' | 'versionNumber'>[];
  assets: readonly Pick<ManagedAsset, 'id' | 'version'>[];
}

/**
 * APPR-001. What a decision on a subject with no versions covers: the record as it stands
 * on the demo day, said in words rather than "Not versioned".
 */
export const unversionedDecisionLabel = (today: string = TODAY): string =>
  `No version: decision applies to the record as of ${fmtDate(today)}`;

/** The version in force now. Null for a subject that has no versions, such as a campaign. */
export function versionRefOf(entity: EntityName, id: string, src: VersionSources): VersionRef | null {
  if (entity === 'Asset') {
    const asset = src.assets.find((a) => a.id === id);
    return asset ? { id: versionId(asset.id, asset.version), label: `V${asset.version}` } : null;
  }
  const contentId = entity === 'ContentVersion' ? src.contentVersions.find((v) => v.id === id)?.contentId : entity === 'Content' ? id : undefined;
  const content = src.contents.find((c) => c.id === contentId);
  if (!content) return null;
  const versions = src.contentVersions.filter((v) => v.contentId === content.id);
  const current = versions.find((v) => v.id === content.currentVersionId) ?? versions[versions.length - 1];
  return current ? { id: current.id, label: current.versionNumber } : null;
}

/** The asset version in force at an instant, from its history. */
export function assetVersionAt(
  assetId: string,
  iso: string,
  versions: readonly Pick<AssetVersion, 'id' | 'assetId' | 'version' | 'changedOn'>[],
): VersionRef | null {
  const held = versions
    .filter((v) => v.assetId === assetId && Date.parse(v.changedOn) <= Date.parse(iso))
    .sort((a, b) => b.version - a.version)[0];
  return held ? { id: held.id, label: `V${held.version}` } : null;
}

const versionLabelOf = (subjectVersionId: string, src: VersionSources): string =>
  src.contentVersions.find((v) => v.id === subjectVersionId)?.versionNumber ?? subjectVersionId;

/* ------------------------------------------------------------------ */
/* One queue                                                           */
/* ------------------------------------------------------------------ */

export type QueueSource = 'Approvals' | 'Execution';
export type QueueRoute = AssetRouteKind | 'Single approver';

export interface ApprovalPause {
  id: string;
  /** The approval or governed item that is waiting. */
  ref: string;
  reason: string;
  from: string;
  /** Empty while the wait goes on. */
  to: string;
}

export interface EscalationRecord {
  id: string;
  /** The queue row that went past its deadline. */
  rowId: string;
  source: QueueSource;
  subjectId: string;
  title: string;
  brandId: string;
  campaignId: string;
  fromStakeholderId: string;
  toStakeholderId: string;
  dueAt: string;
  raisedAt: string;
}

export interface QueueRow {
  id: string;
  source: QueueSource;
  subjectEntity: EntityName;
  subjectId: string;
  title: string;
  /** Empty for a record no brand owns, which every brand may see. */
  brandId: string;
  campaignId: string;
  tier: RiskTier | null;
  /** What the rule check reads now, where it reads higher than the row was routed. */
  raisedTier: RiskTier | null;
  route: QueueRoute;
  approverStakeholderId: string;
  requesterStakeholderId: string;
  escalatedToStakeholderId: string;
  status: string;
  open: boolean;
  paused: boolean;
  requestedAt: string;
  dueAt: string;
  decidedAt: string;
  reminderHours: number;
  /** The governed item this row carries a step of. */
  itemId: string;
  stepKind: StepKind | null;
  href: string;
}

export interface SubjectGraph {
  contents: readonly Pick<Content, 'id' | 'brandId' | 'campaignId'>[];
  contentVersions: readonly Pick<ContentVersion, 'id' | 'contentId'>[];
  campaigns: readonly Pick<Campaign, 'id' | 'brandId'>[];
  briefs: readonly { id: string; campaignId: string }[];
  communications: readonly { id: string; campaignActivityId?: string; contentId?: string }[];
  campaignActivities: readonly { id: string; campaignId: string }[];
  assets: readonly Pick<ManagedAsset, 'id' | 'brandId'>[];
}

/** The brand and campaign behind a subject, where it has them. */
export function subjectLinks(entity: EntityName, id: string, g: SubjectGraph): { brandId: string; campaignId: string } {
  const viaCampaign = (campaignId: string | undefined) => ({
    brandId: g.campaigns.find((c) => c.id === campaignId)?.brandId ?? '',
    campaignId: campaignId ?? '',
  });
  const viaContent = (contentId: string | undefined) => {
    const content = g.contents.find((c) => c.id === contentId);
    return { brandId: content?.brandId ?? '', campaignId: content?.campaignId ?? '' };
  };
  switch (entity) {
    case 'Content': return viaContent(id);
    case 'ContentVersion': return viaContent(g.contentVersions.find((v) => v.id === id)?.contentId);
    case 'Campaign': return viaCampaign(id);
    case 'CampaignActivity': return viaCampaign(g.campaignActivities.find((a) => a.id === id)?.campaignId);
    case 'Brief': return viaCampaign(g.briefs.find((b) => b.id === id)?.campaignId);
    case 'Communication': {
      const comm = g.communications.find((c) => c.id === id);
      const activity = g.campaignActivities.find((a) => a.id === comm?.campaignActivityId);
      return activity ? viaCampaign(activity.campaignId) : viaContent(comm?.contentId);
    }
    case 'Asset': return { brandId: g.assets.find((a) => a.id === id)?.brandId ?? '', campaignId: '' };
    case 'Brand': return { brandId: id, campaignId: '' };
    default: return { brandId: '', campaignId: '' };
  }
}

type TitleSources = Pick<SeedDB, 'briefs' | 'contents' | 'contentVersions' | 'campaigns' | 'communications' | 'assets' | 'budgets' | 'brands'>;

/** A subject's name, whichever field its entity keeps it in. */
export function subjectTitleOf(entity: EntityName, id: string, db: TitleSources): string {
  const pools: Partial<Record<EntityName, readonly { id: string }[]>> = {
    Brief: db.briefs,
    Content: db.contents,
    ContentVersion: db.contentVersions,
    Campaign: db.campaigns,
    Communication: db.communications,
    Asset: db.assets,
    Budget: db.budgets,
    Brand: db.brands,
  };
  const row = pools[entity]?.find((r) => r.id === id) as Record<string, unknown> | undefined;
  if (!row) return id;
  /* ASSET-010: the only approval raised on a brand is a proposed tone change. */
  if (entity === 'Brand' && typeof row.name === 'string') return `Brand tone change: ${row.name}`;
  for (const key of ['title', 'name', 'subject', 'filename']) {
    const value = row[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return id;
}

const OPEN_STATUSES: readonly ApprovalStatus[] = ['Requested', 'In Review', 'Escalated'];
export const DEFAULT_REMINDER_HOURS = 24;

/** A row with a short window gets its reminder half way, not before it opens. */
function reminderHoursOf(requestedAt: string, dueAt: string, chainHours: number | undefined): number {
  const window = (Date.parse(dueAt) - Date.parse(requestedAt)) / HOUR_MS;
  return chainHours ?? Math.min(DEFAULT_REMINDER_HOURS, Math.max(0, window) / 2);
}

const higherTier = (live: RiskTier | null | undefined, routed: RiskTier | null): RiskTier | null =>
  live && routed && RISK_TIERS.indexOf(live) > RISK_TIERS.indexOf(routed) ? live : null;

export interface QueueInput {
  approvals: readonly Approval[];
  executionApprovals: readonly ExecutionApproval[];
  items: readonly GovItem[];
  pauses: readonly Pick<ApprovalPause, 'ref' | 'to'>[];
  escalations: readonly Pick<EscalationRecord, 'rowId' | 'toStakeholderId'>[];
  graph: SubjectGraph;
  titleOf: (entity: EntityName, id: string) => string;
  /** The live classification of a subject, or null if it is not an asset or content item. */
  assess: (entity: EntityName, id: string) => AssetAssessment | null;
}

/** Seed approvals, M7.1's approvals and governed steps, read live into one list. */
export function buildQueue(input: QueueInput): QueueRow[] {
  const { approvals, executionApprovals, items, pauses, escalations, graph, titleOf, assess } = input;
  const escalatedTo = (id: string) => escalations.find((e) => e.rowId === id)?.toStakeholderId ?? '';
  const paused = (ref: string) => pauses.some((p) => p.ref === ref && p.to === '');

  const fromApprovals = approvals.map((a): QueueRow => {
    const item = itemOfApproval(a.id, items);
    const step = item && stepOfApproval(item, a.id);
    const links = item ? { brandId: item.brandId, campaignId: item.campaignId } : subjectLinks(a.subjectEntity, a.subjectId, graph);
    const live = assess(a.subjectEntity, a.subjectId);
    return {
      id: a.id,
      source: 'Approvals',
      subjectEntity: a.subjectEntity,
      subjectId: a.subjectId,
      title: titleOf(a.subjectEntity, a.subjectId),
      ...links,
      tier: item?.tier ?? live?.tier ?? null,
      raisedTier: item ? higherTier(live?.tier, item.tier) : null,
      route: item?.route ?? 'Single approver',
      approverStakeholderId: a.approverStakeholderId,
      requesterStakeholderId: item?.requesterStakeholderId ?? '',
      escalatedToStakeholderId: escalatedTo(a.id),
      status: a.status,
      open: OPEN_STATUSES.includes(a.status),
      paused: paused(a.id),
      requestedAt: a.createdAt,
      dueAt: a.slaDueAt,
      decidedAt: a.decidedAt ?? '',
      reminderHours: reminderHoursOf(a.createdAt, a.slaDueAt, item?.reminderHours),
      itemId: item?.id ?? '',
      stepKind: step?.kind ?? null,
      href: `/approvals/${a.id}`,
    };
  });

  const fromExecution = executionApprovals.map((e): QueueRow => ({
    id: e.id,
    source: 'Execution',
    subjectEntity: 'Asset',
    subjectId: e.assetId,
    title: titleOf('Asset', e.assetId),
    brandId: e.brandId,
    campaignId: e.campaignId,
    tier: e.tier,
    raisedTier: higherTier(assess('Asset', e.assetId)?.tier, e.tier),
    route: e.route,
    approverStakeholderId: e.approverStakeholderId,
    requesterStakeholderId: e.requesterStakeholderId,
    escalatedToStakeholderId: escalatedTo(e.id),
    status: e.status !== 'Pending' ? e.status : escalatedTo(e.id) ? 'Escalated' : 'In Review',
    open: e.status === 'Pending',
    paused: paused(e.id),
    requestedAt: e.submittedAt,
    dueAt: e.dueAt,
    decidedAt: e.decidedAt ?? '',
    reminderHours: reminderHoursOf(e.submittedAt, e.dueAt, undefined),
    itemId: '',
    stepKind: null,
    href: '/execution?tab=approvals',
  }));

  return [...fromApprovals, ...fromExecution].sort((a, b) => a.dueAt.localeCompare(b.dueAt, DEFAULT_LOCALE));
}

/**
 * SC-04: a row of another brand stays hidden unless it waits on this person. A budget
 * belongs to no brand, so it is not open to all of them: only the enterprise roles see it.
 */
export function rowVisibleTo(
  row: Pick<QueueRow, 'brandId' | 'approverStakeholderId' | 'requesterStakeholderId' | 'escalatedToStakeholderId'> & { subjectEntity?: EntityName },
  actor: GovActor,
): boolean {
  const open = row.subjectEntity === 'Budget' ? ALL_BRAND_ROLES.includes(actor.role) : !row.brandId || holdsBrand(actor, row.brandId);
  return open || [row.approverStakeholderId, row.requesterStakeholderId, row.escalatedToStakeholderId].includes(actor.stakeholderId);
}

export interface ScopeSources {
  campaigns: readonly Pick<Campaign, 'id' | 'businessUnitId' | 'regionIds'>[];
  assets: readonly Pick<ManagedAsset, 'id' | 'markets'>[];
}

/**
 * Region and business unit live on the campaign, and an asset carries its own
 * markets. A record that carries neither stays in view.
 */
export function rowInScope(row: { brandId: string; campaignId: string; subjectId?: string }, scope: ExecutionScope, src: ScopeSources): boolean {
  if (scope.brandId && row.brandId && row.brandId !== scope.brandId) return false;
  const markets = src.assets.find((a) => a.id === row.subjectId)?.markets ?? [];
  if (scope.regionId && markets.length > 0 && !markets.includes(scope.regionId)) return false;
  const campaign = src.campaigns.find((c) => c.id === row.campaignId);
  if (!campaign) return true;
  return (!scope.businessUnitId || campaign.businessUnitId === scope.businessUnitId) && (!scope.regionId || campaign.regionIds.includes(scope.regionId));
}

export const isMine = (row: Pick<QueueRow, 'approverStakeholderId' | 'escalatedToStakeholderId'>, stakeholderId: string): boolean =>
  stakeholderId !== '' && (row.approverStakeholderId === stakeholderId || row.escalatedToStakeholderId === stakeholderId);

/** AGOV-005. Why /approvals/<id> stays closed: who has it, by name, never the reader's base role. */
export const approvalWithSentence = (approverName: string): string =>
  `This approval is with ${approverName}. You can open it once it is assigned to you or you own its subject.`;

/** Whole hours to a deadline. Negative once it has passed. */
export const hoursUntil = (iso: string, nowMs: number): number => Math.round((Date.parse(iso) - nowMs) / HOUR_MS);

/** Only the person a row waits on can stop its clock, and only while it is open. */
export function pauseBlockReason(row: Pick<QueueRow, 'open' | 'paused' | 'approverStakeholderId' | 'escalatedToStakeholderId'>, stakeholderId: string): string | null {
  if (!row.open) return 'This approval is closed.';
  if (row.paused) return 'This approval is already waiting on the requester.';
  return isMine(row, stakeholderId) ? null : 'Only the approver can put this on hold for the requester.';
}

/* ------------------------------------------------------------------ */
/* Timers: sample windows, reminders, escalation                       */
/* ------------------------------------------------------------------ */

/** Merged, so a second pause over the same hours is not taken off twice. */
export function pausedMs(refs: string | readonly string[], fromIso: string, toIso: string, pauses: readonly ApprovalPause[], nowMs: number): number {
  const [start, end] = [Date.parse(fromIso), Date.parse(toIso)];
  const spans = pauses
    .filter((p) => refs === p.ref || refs.includes(p.ref))
    .map((p) => [Math.max(start, Date.parse(p.from)), Math.min(end, p.to ? Date.parse(p.to) : nowMs)] as const)
    .filter(([from, to]) => to > from)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let reached = start;
  for (const [from, to] of spans) {
    total += Math.max(0, to - Math.max(from, reached));
    reached = Math.max(reached, to);
  }
  return total;
}

/** Hours on hold push the deadline back by the same amount. */
export function effectiveDueMs(row: Pick<QueueRow, 'id' | 'requestedAt' | 'dueAt'>, pauses: readonly ApprovalPause[], nowMs: number): number {
  return Date.parse(row.dueAt) + pausedMs(row.id, row.requestedAt, isoOf(nowMs), pauses, nowMs);
}

export const rowOverdue = (row: Pick<QueueRow, 'id' | 'open' | 'paused' | 'requestedAt' | 'dueAt'>, pauses: readonly ApprovalPause[], nowMs: number): boolean =>
  row.open && !row.paused && effectiveDueMs(row, pauses, nowMs) < nowMs;

/** The deadline as it now stands, for a row that has been on hold. */
export const effectiveDueIso = (row: Pick<QueueRow, 'id' | 'requestedAt' | 'dueAt'>, pauses: readonly ApprovalPause[], nowMs: number): string =>
  isoOf(effectiveDueMs(row, pauses, nowMs));

const reminderId = (rowId: string): string => `NTF-GOV-REM-${rowId}`;
const escalationAlertId = (rowId: string): string => `NTF-GOV-ESC-${rowId}`;
export const escalationId = (rowId: string): string => `ESC-${rowId}`;

const notificationOf = (id: string, recipient: string, kind: Notification['notifKind'], entity: EntityName, subjectId: string, message: string, at: string): Notification => ({
  id, recipientStakeholderId: recipient, notifKind: kind, subjectEntity: entity, subjectId, message, read: false, at, createdAt: at, updatedAt: at,
});

/** FR-X3.03. One reminder per open row, once it is inside the reminder window. */
export function remindersDue(
  rows: readonly QueueRow[],
  notifications: readonly Pick<Notification, 'id'>[],
  pauses: readonly ApprovalPause[],
  nowMs: number,
): Notification[] {
  const sent = new Set(notifications.map((n) => n.id));
  return rows.flatMap((row) => {
    if (!row.open || row.paused || sent.has(reminderId(row.id))) return [];
    const due = effectiveDueMs(row, pauses, nowMs);
    const remindAt = due - row.reminderHours * HOUR_MS;
    if (nowMs < remindAt || nowMs >= due) return [];
    return [notificationOf(reminderId(row.id), row.approverStakeholderId, 'approval-due', row.subjectEntity, row.subjectId, `Reminder: ${row.title} needs your decision by ${fmtDate(isoOf(due))}.`, isoOf(remindAt))];
  });
}

/**
 * FR-X3.03. A reviewer who has not answered by the deadline escalates to their
 * manager, once. A fast-track step never escalates: its owner is not a reviewer, and
 * a sample that lapses goes back to the queue instead.
 */
export function escalationsDue(
  rows: readonly QueueRow[],
  escalations: readonly Pick<EscalationRecord, 'id'>[],
  pauses: readonly ApprovalPause[],
  stakeholders: readonly Person[],
  nowMs: number,
): EscalationRecord[] {
  const logged = new Set(escalations.map((e) => e.id));
  return rows.flatMap((row) => {
    const fastTrack = row.route === 'Fast track' && row.stepKind !== 'Review';
    if (!row.open || row.paused || fastTrack || logged.has(escalationId(row.id))) return [];
    const due = effectiveDueMs(row, pauses, nowMs);
    const manager = managerOf(row.approverStakeholderId, stakeholders);
    if (due >= nowMs || !manager) return [];
    return [{
      id: escalationId(row.id),
      rowId: row.id,
      source: row.source,
      subjectId: row.subjectId,
      title: row.title,
      brandId: row.brandId,
      campaignId: row.campaignId,
      fromStakeholderId: row.approverStakeholderId,
      toStakeholderId: manager.id,
      dueAt: row.dueAt,
      raisedAt: isoOf(due),
    }];
  });
}

export function escalationAlertsDue(
  escalations: readonly EscalationRecord[],
  rows: readonly Pick<QueueRow, 'id' | 'open' | 'subjectEntity' | 'subjectId'>[],
  notifications: readonly Pick<Notification, 'id'>[],
  nameOf: (stakeholderId: string) => string,
): Notification[] {
  const sent = new Set(notifications.map((n) => n.id));
  return escalations.flatMap((e) => {
    const row = rows.find((r) => r.id === e.rowId);
    if (!row?.open || sent.has(escalationAlertId(e.rowId))) return [];
    /* WF-012: a campaign approval is its go-live sign-off, and the alert opens Approvals, where it is decided. */
    if (row.subjectEntity === 'Campaign') {
      return [notificationOf(escalationAlertId(e.rowId), e.toStakeholderId, 'sla-breach', 'Approval', e.rowId, `${row.subjectId} go-live sign-off is past SLA with ${nameOf(e.fromStakeholderId)}. It is escalated to you.`, e.raisedAt)];
    }
    return [notificationOf(escalationAlertId(e.rowId), e.toStakeholderId, 'sla-breach', row.subjectEntity, row.subjectId, `${nameOf(e.fromStakeholderId)} did not respond in time on ${e.title}. It is escalated to you.`, e.raisedAt)];
  });
}

/** WF-012, AGOV-002. Ids of the notices that tell the people left behind of an escalation. */
export const ESCALATION_FOLLOW_UP_PREFIX = 'NTF-GOV-ESCF-';

/**
 * WF-012, AGOV-002. An escalation is news to the approver it passed over, and to a
 * campaign's owner: "CMP-002 go-live was escalated to Chief Executive, Meridian Consumer
 * Group after the SLA." Anyone already told of this lapse (a seeded note on the approval
 * or its subject) is not told twice. Written at the SLA time, like the escalation.
 */
export function escalationFollowUpsDue(
  escalations: readonly EscalationRecord[],
  rows: readonly Pick<QueueRow, 'id' | 'open' | 'subjectEntity' | 'subjectId'>[],
  notifications: readonly Pick<Notification, 'id' | 'recipientStakeholderId' | 'notifKind' | 'subjectId'>[],
  nameOf: (stakeholderId: string) => string,
  ownerOf: (row: Pick<QueueRow, 'subjectEntity' | 'subjectId'>) => string | undefined,
): Notification[] {
  const told = (recipient: string, row: Pick<QueueRow, 'id' | 'subjectId'>) =>
    notifications.some(
      (n) =>
        n.id.startsWith(`${ESCALATION_FOLLOW_UP_PREFIX}${row.id}-${recipient}`) ||
        (n.recipientStakeholderId === recipient && n.notifKind === 'sla-breach' && (n.subjectId === row.id || n.subjectId === row.subjectId)),
    );
  return escalations.flatMap((e) => {
    const row = rows.find((r) => r.id === e.rowId);
    if (!row?.open) return [];
    const campaign = row.subjectEntity === 'Campaign';
    const message = campaign
      ? `${row.subjectId} go-live was escalated to ${nameOf(e.toStakeholderId)} after the SLA.`
      : `${e.title} was escalated to ${nameOf(e.toStakeholderId)} after the SLA.`;
    const recipients = [...new Set([e.fromStakeholderId, campaign ? ownerOf(row) : undefined])].filter(
      (id): id is string => Boolean(id) && id !== e.toStakeholderId,
    );
    return recipients
      .filter((id) => !told(id, row))
      .map((id) => notificationOf(`${ESCALATION_FOLLOW_UP_PREFIX}${row.id}-${id}`, id, 'sla-breach', 'Approval', row.id, message, e.raisedAt));
  });
}

/**
 * WF-012, APPR-006. Once an approval is decided, the reminders and escalation notices
 * about it are spent, for everyone: the ids of the ones to take down.
 */
export function spentApprovalNotices(
  approvalId: string,
  subject: { entity: EntityName; id: string },
  notifications: readonly Pick<Notification, 'id' | 'notifKind' | 'subjectEntity' | 'subjectId'>[],
): string[] {
  const ours = [reminderId(approvalId), escalationAlertId(approvalId)];
  return notifications
    .filter(
      (n) =>
        ours.includes(n.id) ||
        n.id.startsWith(`${ESCALATION_FOLLOW_UP_PREFIX}${approvalId}-`) ||
        ((n.notifKind === 'sla-breach' || n.notifKind === 'approval-due') &&
          ((n.subjectEntity === 'Approval' && n.subjectId === approvalId) ||
            (n.subjectEntity === subject.entity && n.subjectId === subject.id && n.notifKind === 'sla-breach'))),
    )
    .map((n) => n.id);
}

/**
 * WF-002 step 11, WF-012 step 1. The approver of a campaign's go-live hears it: "Glow Pure
 * Lightweight Serum Launch — India (CMP-002) is waiting on your go-live approval, due Nov 1."
 */
export function goLiveRequestNotice(input: {
  approvalId: string;
  campaign: Pick<Campaign, 'id' | 'name'>;
  approverId: string;
  dueAt: string;
  at: string;
}): Notification {
  const { approvalId, campaign, approverId, dueAt, at } = input;
  return notificationOf(`NTF-GOV-ASK-${approvalId}`, approverId, 'approval-due', 'Approval', approvalId,
    `${campaign.name} (${campaign.id}) is waiting on your go-live approval, due ${fmtDate(dueAt)}.`, at);
}

/**
 * WF-012, APPR-006. A decided go-live tells the approver it was escalated from and the
 * campaign's owner: "Chief Executive approved CMP-002 go-live (escalated from you)." and
 * "CMP-002 Glow Pure Lightweight Serum Launch — India was approved by the Chief Executive
 * on Oct 31, 2026." Without an escalation the owner hears "CMO approved go-live of …".
 */
export function goLiveDecisionNotices(input: {
  approvalId: string;
  campaign: Pick<Campaign, 'id' | 'name' | 'ownerStakeholderId'>;
  decision: StepDecision;
  decider: { id: string; role: string; title: string };
  /** The approver the escalation passed over, when there was one. */
  escalatedFromId?: string;
  comment: string;
  at: string;
}): Notification[] {
  const { approvalId, campaign, decision, decider, escalatedFromId, comment, at } = input;
  const verb = decision === 'Approved' ? 'approved' : decision === 'Rejected' ? 'rejected' : 'requested changes on';
  const why = decision === 'Approved' || !comment.trim() ? '' : `: ${comment.trim().replace(/[.!?]$/, '')}`;
  const notices: Notification[] = [];
  if (escalatedFromId && escalatedFromId !== decider.id) {
    notices.push(notificationOf(`NTF-GOV-DEC-${approvalId}-${escalatedFromId}`, escalatedFromId, 'assignment', 'Campaign', campaign.id,
      `${decider.title} ${verb} ${campaign.id} go-live (escalated from you)${why}.`, at));
  }
  const owner = campaign.ownerStakeholderId;
  if (owner && owner !== decider.id && owner !== escalatedFromId) {
    const message = escalatedFromId
      ? decision === 'Approved'
        ? `${campaign.id} ${campaign.name} was approved by the ${decider.title} on ${fmtDate(at)}.`
        : `${campaign.id} ${campaign.name} go-live was ${verb === 'requested changes on' ? 'sent back' : verb} by the ${decider.title}${why}.`
      : decision === 'Approved'
        ? `${decider.title} approved go-live of ${campaign.name} on ${fmtDate(at)}.`
        : `${decider.title} ${verb} go-live of ${campaign.name}${why}.`;
    notices.push(notificationOf(`NTF-GOV-DEC-${approvalId}-${owner}`, owner, 'assignment', 'Campaign', campaign.id, message, at));
  }
  return notices;
}

export interface SampleLapse {
  itemId: string;
  subjectEntity: GovSubjectEntity;
  subjectId: string;
  patch: Partial<GovItem>;
  /** The sample row, which expires. */
  expiredApprovalId: string;
  /** The reviewer's step, which puts the item back in the queue. */
  opened: GovStep;
  notification: Notification;
}

/** FR-X3.02. A fast-track item not sampled in the set time goes back to the queue. */
export function sampleLapsesDue(items: readonly GovItem[], nowMs: number): SampleLapse[] {
  return items.flatMap((item) => {
    const sample = item.steps.find((s) => s.kind === 'Sample' && s.state === 'Active');
    if (item.state !== 'Awaiting sample' || !sample || Date.parse(sample.dueAt) >= nowMs) return [];
    const at = sample.dueAt;
    const review: GovStep = { ...sample, order: item.steps.length + 1, kind: 'Review', label: 'Review after a missed sample', state: 'Waiting', approvalId: '', activatedAt: '', dueAt: '', decidedAt: '' };
    const opened = openStep(item, review, at);
    return [{
      itemId: item.id,
      subjectEntity: item.subjectEntity,
      subjectId: item.subjectId,
      patch: {
        state: 'In review',
        returnedToQueueAt: at,
        steps: [...item.steps.map((s): GovStep => (s === sample ? { ...s, state: 'Lapsed', decidedAt: at } : s)), opened],
      },
      expiredApprovalId: sample.approvalId,
      opened,
      notification: notificationOf(`NTF-GOV-SMP-${item.id}-R${item.round}`, sample.reviewerStakeholderId, 'approval-due', item.subjectEntity, item.subjectId, `${item.title} was not sampled in time, so it is back in your queue.`, at),
    }];
  });
}

/* ------------------------------------------------------------------ */
/* FR-X3.04 Approval record                                            */
/* ------------------------------------------------------------------ */

export interface ApprovalRecord {
  id: string;
  /** The row that was decided. */
  approvalId: string;
  source: QueueSource;
  subjectEntity: EntityName;
  subjectId: string;
  title: string;
  brandId: string;
  campaignId: string;
  decision: StepDecision;
  approverStakeholderId: string;
  decidedAt: string;
  comment: string;
  /** Empty for a subject that has no versions. */
  versionId: string;
  versionLabel: string;
}

export const recordId = (approvalId: string): string => `REC-${approvalId}`;

const RECORDED: readonly ApprovalStatus[] = ['Approved', 'Rejected', 'Changes Requested'];

export interface DecisionInput {
  approval: Pick<Approval, 'id' | 'subjectEntity' | 'subjectId'>;
  decision: StepDecision;
  approverStakeholderId: string;
  decidedAt: string;
  comment: string;
  version: VersionRef | null;
  title: string;
  brandId: string;
  campaignId: string;
}

export const VERB_OF: Record<StepDecision, string> = { Approved: 'Approved', 'Changes Requested': 'Requested changes on', Rejected: 'Rejected' };

/** One row per decision: approver, date, comment and the version it covers. */
export const recordOfDecision = (input: DecisionInput): ApprovalRecord => ({
  id: recordId(input.approval.id),
  approvalId: input.approval.id,
  source: 'Approvals',
  subjectEntity: input.approval.subjectEntity,
  subjectId: input.approval.subjectId,
  title: input.title,
  brandId: input.brandId,
  campaignId: input.campaignId,
  decision: input.decision,
  approverStakeholderId: input.approverStakeholderId,
  decidedAt: input.decidedAt,
  comment: input.comment.trim(),
  versionId: input.version?.id ?? '',
  versionLabel: input.version?.label ?? 'Not versioned',
});

export interface RecordSources {
  logged: readonly ApprovalRecord[];
  approvals: readonly Approval[];
  executionApprovals: readonly ExecutionApproval[];
  graph: SubjectGraph;
  versions: VersionSources;
  assetVersions: readonly Pick<AssetVersion, 'id' | 'assetId' | 'version' | 'changedOn'>[];
  titleOf: (entity: EntityName, id: string) => string;
}

/**
 * Every decision, newest first. Decisions from before this log, and those taken on
 * /execution, are read from their own rows, so nothing is left out of the record.
 */
export function decisionRecords(src: RecordSources): ApprovalRecord[] {
  const known = new Set(src.logged.map((r) => r.approvalId));
  const fromApprovals = src.approvals.flatMap((a): ApprovalRecord[] => {
    if (known.has(a.id) || !a.decidedAt || !RECORDED.includes(a.status)) return [];
    const version = a.subjectVersionId ? { id: a.subjectVersionId, label: versionLabelOf(a.subjectVersionId, src.versions) } : null;
    return [recordOfDecision({
      approval: a, decision: a.status as StepDecision, approverStakeholderId: a.approverStakeholderId, decidedAt: a.decidedAt,
      comment: a.comment ?? '', version, title: src.titleOf(a.subjectEntity, a.subjectId), ...subjectLinks(a.subjectEntity, a.subjectId, src.graph),
    })];
  });
  const fromExecution = src.executionApprovals.flatMap((e): ApprovalRecord[] => {
    if (known.has(e.id) || !e.decidedAt || e.status === 'Pending') return [];
    return [{
      ...recordOfDecision({
        approval: { id: e.id, subjectEntity: 'Asset', subjectId: e.assetId }, decision: e.status, approverStakeholderId: e.decidedBy ?? e.approverStakeholderId,
        decidedAt: e.decidedAt, comment: e.comment, version: assetVersionAt(e.assetId, e.decidedAt, src.assetVersions),
        title: src.titleOf('Asset', e.assetId), brandId: e.brandId, campaignId: e.campaignId,
      }),
      source: 'Execution',
    }];
  });
  return [...src.logged, ...fromApprovals, ...fromExecution].sort((a, b) => b.decidedAt.localeCompare(a.decidedAt, DEFAULT_LOCALE));
}

export type RecordState = 'Current' | 'Re-approval needed' | 'Superseded' | 'Not approved' | 'Not versioned';

/** Is what was approved still what is there? */
export function recordStateOf(record: ApprovalRecord, all: readonly ApprovalRecord[], src: VersionSources): RecordState {
  if (record.decision !== 'Approved') return 'Not approved';
  if (!record.versionId) return 'Not versioned';
  const later = all.some((r) => r.subjectId === record.subjectId && r.subjectEntity === record.subjectEntity && r.id !== record.id && r.decidedAt > record.decidedAt);
  if (later) return 'Superseded';
  return versionRefOf(record.subjectEntity, record.subjectId, src)?.id === record.versionId ? 'Current' : 'Re-approval needed';
}

export interface ReapprovalDue {
  record: ApprovalRecord;
  version: VersionRef;
  row: Approval;
  notification: Notification;
}

/**
 * FR-X3.04. The latest word on a subject is an approval, and the subject has since
 * changed: the approval no longer covers it, so a new one opens on the new version.
 * The open row is what makes this run once.
 */
export function reapprovalsDue(input: {
  records: readonly ApprovalRecord[];
  sources: VersionSources;
  rows: readonly Pick<QueueRow, 'id' | 'open' | 'subjectEntity' | 'subjectId'>[];
  stageOf: (record: ApprovalRecord) => string;
  at: string;
  /** APPR-003. Who decides the new version; the last approver where this names nobody. */
  approverOf?: (record: ApprovalRecord) => string | undefined;
}): ReapprovalDue[] {
  const { records, sources, rows, stageOf, at } = input;
  const raised = new Set<string>();
  return records.flatMap((record) => {
    if (recordStateOf(record, records, sources) !== 'Re-approval needed') return [];
    const version = versionRefOf(record.subjectEntity, record.subjectId, sources);
    const id = `APR-RE-${version?.id}`;
    const covered = rows.some((r) => r.id === id || (r.open && r.subjectEntity === record.subjectEntity && r.subjectId === record.subjectId));
    /* Reviewers in parallel can leave two records of one version; it reopens once. */
    if (!version || covered || raised.has(id)) return [];
    raised.add(id);
    const note = `Re-approval: ${record.versionLabel} was approved, and ${version.label} is now current.`;
    const approver = input.approverOf?.(record) || record.approverStakeholderId;
    return [{
      record,
      version,
      row: {
        id,
        subjectEntity: record.subjectEntity,
        subjectId: record.subjectId,
        subjectVersionId: version.id,
        workflowStageId: stageOf({ ...record, approverStakeholderId: approver }),
        approverStakeholderId: approver,
        status: 'Requested',
        slaDueAt: hoursAfter(at, 48),
        comment: note,
        createdAt: at,
        updatedAt: at,
      },
      notification: notificationOf(`NTF-GOV-RE-${version.id}`, approver, 'approval-due', record.subjectEntity, record.subjectId, `${record.title} changed after approval. ${note}`, at),
    }];
  });
}

/* ------------------------------------------------------------------ */
/* FR-X3.05 Escalation and metrics                                     */
/* ------------------------------------------------------------------ */

export interface CycleRow {
  id: string;
  brandId: string;
  campaignId: string;
  route: QueueRoute;
  requestedAt: string;
  decidedAt: string;
  /** What a wait can be logged against: the item, or any of the rows that carried it. */
  pauseRefs: readonly string[];
}

/** Every closed approval once: a governed item counts as itself, not as its steps. */
export function cycleRows(
  rows: readonly QueueRow[],
  items: readonly GovItem[],
): CycleRow[] {
  const closed = (status: string) => status === 'Approved' || status === 'Rejected';
  const plain = rows.filter((r) => r.itemId === '' && closed(r.status) && r.decidedAt !== '').map((r): CycleRow => ({
    id: r.id, brandId: r.brandId, campaignId: r.campaignId, route: r.route, requestedAt: r.requestedAt, decidedAt: r.decidedAt, pauseRefs: [r.id],
  }));
  const governed = items.filter((i) => i.closedAt !== '').map((i): CycleRow => ({
    id: i.id,
    brandId: i.brandId,
    campaignId: i.campaignId,
    /* An item that missed its sample was decided by a reviewer, so it did not stay on the fast track. */
    route: i.route === 'Fast track' && i.returnedToQueueAt === '' ? 'Fast track' : 'Full review',
    requestedAt: i.raisedAt,
    decidedAt: i.closedAt,
    pauseRefs: [i.id, ...i.steps.map((s) => s.approvalId)],
  }));
  return [...plain, ...governed];
}

/** Request to decision, less any time it was waiting for the requester. */
export function netCycleHours(row: Pick<CycleRow, 'pauseRefs' | 'requestedAt' | 'decidedAt'>, pauses: readonly ApprovalPause[], nowMs: number): number {
  const gross = Date.parse(row.decidedAt) - Date.parse(row.requestedAt);
  return Math.max(0, gross - pausedMs(row.pauseRefs, row.requestedAt, row.decidedAt, pauses, nowMs)) / HOUR_MS;
}

export interface MonthlyMetric {
  id: string;
  label: string;
  decided: number;
  /** Mean hours from request to decision, the requester's wait taken out. */
  netHours: number;
  /** The same, with that wait left in, so the exclusion can be seen. */
  grossHours: number;
  fastTrack: number;
  /** A fraction from 0 to 1. */
  fastTrackShare: number;
  escalations: number;
}

const monthLabel = (month: string): string =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString(DEFAULT_LOCALE, { month: 'long', year: 'numeric', timeZone: 'UTC' });

const mean = (values: readonly number[]): number => (values.length === 0 ? 0 : values.reduce((sum, v) => sum + v, 0) / values.length);

export function monthlyMetrics(
  rows: readonly CycleRow[],
  escalations: readonly Pick<EscalationRecord, 'raisedAt'>[],
  pauses: readonly ApprovalPause[],
  nowMs: number,
): MonthlyMetric[] {
  const months = [...new Set([...rows.map((r) => r.decidedAt.slice(0, 7)), ...escalations.map((e) => e.raisedAt.slice(0, 7))])].sort();
  return months.map((month) => {
    const decided = rows.filter((r) => r.decidedAt.startsWith(month));
    const fastTrack = decided.filter((r) => r.route === 'Fast track').length;
    return {
      id: month,
      label: monthLabel(month),
      decided: decided.length,
      netHours: mean(decided.map((r) => netCycleHours(r, pauses, nowMs))),
      grossHours: mean(decided.map((r) => (Date.parse(r.decidedAt) - Date.parse(r.requestedAt)) / HOUR_MS)),
      fastTrack,
      fastTrackShare: decided.length === 0 ? 0 : fastTrack / decided.length,
      escalations: escalations.filter((e) => e.raisedAt.startsWith(month)).length,
    };
  });
}

export const fmtHours = (hours: number): string => `${hours.toFixed(1)} h`;
export const fmtShare = (fraction: number): string => `${(fraction * 100).toFixed(1)}%`;

const CYCLE_DEFINITION = 'Mean hours from request to decision for approvals decided in the month. Time the item was waiting for the requester is left out.';
const SHARE_DEFINITION = 'Share of approvals decided in the month that closed on the fast track. An item that missed its sample does not count.';
const ESCALATION_DEFINITION = 'Reviewers who did not respond by the deadline in the month, each escalated once to their manager.';

export function govTiles(monthly: readonly MonthlyMetric[], open: number, overdue: number, nowIso: string): GovernedTileView[] {
  const latest = monthly[monthly.length - 1];
  const common = {
    version: 1, trend: null, confidence: 'Modelled',
    periodLabel: latest?.label ?? 'No decisions yet',
    lastRefreshAt: nowIso,
    sourceLabel: 'Seeded records, simulated clock',
    stale: false,
  } as const;
  return [
    { ...common, name: 'Approval cycle time', definition: CYCLE_DEFINITION, unitLabel: 'mean hours per approval', valueText: latest ? fmtHours(latest.netHours) : 'No decisions', status: 'No target' },
    { ...common, name: 'Fast-track share', definition: SHARE_DEFINITION, unitLabel: 'per decided approval', valueText: latest ? fmtShare(latest.fastTrackShare) : 'No decisions', status: 'No target' },
    { ...common, name: 'Escalations', definition: ESCALATION_DEFINITION, unitLabel: 'per month', valueText: String(latest?.escalations ?? 0), status: (latest?.escalations ?? 0) > 0 ? 'At risk' : 'On track' },
    {
      ...common,
      name: 'Open approvals',
      definition: 'Approvals in this view still waiting on a person, from every source. Overdue means past the deadline on the simulated clock.',
      unitLabel: overdue > 0 ? `per approval, ${overdue} overdue` : 'per approval',
      valueText: String(open),
      periodLabel: 'Now',
      status: overdue > 0 ? 'Off track' : open > 0 ? 'At risk' : 'On track',
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface ApprovalGovSeed {
  chains: ApprovalChain[];
  items: GovItem[];
  records: ApprovalRecord[];
  pauses: ApprovalPause[];
  escalations: EscalationRecord[];
  clock: GovClock[];
}

const hoursAgo = (hours: number): string => isoOf(DEMO_NOW_MS - hours * HOUR_MS);

/** Noon on a day some months before the demo month, so history lands in earlier reports. */
function monthsAgoIso(monthsBack: number, day: number): string {
  const [year, month] = TODAY.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 - monthsBack, day, 12)).toISOString();
}

interface SeedSubject extends RaiseSubject {
  version: VersionRef;
  assessment: AssetAssessment;
  overlay: Pick<AssetClaimsInput, 'claimIds' | 'usageTags'>;
  side: ChainSide;
}

function seedActor(brandId: string, db: SeedDB): GovActor {
  const managers = db.stakeholders.filter((s) => s.role === CAMPAIGN_MANAGER_ROLE);
  const person = managers.find((s) => s.brandIds.includes(brandId)) ?? managers[0] ?? db.stakeholders[0];
  return { role: CAMPAIGN_MANAGER_ROLE, stakeholderId: person.id, brandIds: [brandId] };
}

/** One seeded item raised through the same rule a person would use. */
function seedRaise(id: string, subject: SeedSubject, chain: ApprovalChain | undefined, db: SeedDB, at: string): GovItem | null {
  /* AGOV-002: the seeded people plus whoever the chain names, such as a brand's own Brand
     Manager from the overlay. Overlay signers the chain does not name (DAM-001, GRD-001)
     are left to those fixes, so seeded states keep their shape. */
  const core = getPackDB(activeDemoPackId()).stakeholders;
  const named = db.stakeholders.filter((s) => !core.some((c) => c.id === s.id) && chain?.reviewers.some((r) => r.stakeholderId === s.id));
  const result = raiseApproval({
    id, subject, version: subject.version, assessment: subject.assessment, chain, actor: seedActor(subject.brandId, db), openRows: [],
    stakeholders: [...core.filter((c) => db.stakeholders.some((s) => s.id === c.id)), ...named], at, stageOf: () => '',
  });
  return result.ok ? result.item : null;
}

/** Walks a seeded item forward through the same rule a decision uses. */
function seedDecide(item: GovItem, step: number, decision: StepDecision, at: string): { item: GovItem; outcome: StepOutcome } | null {
  const target = item.steps[step];
  const outcome = decideStep(item, target?.approvalId ?? '', decision, at);
  return outcome ? { item: { ...item, ...outcome.patch }, outcome } : null;
}

const recordOfStep = (item: GovItem, step: GovStep, decision: StepDecision, at: string, comment: string): ApprovalRecord =>
  recordOfDecision({
    approval: { id: step.approvalId, subjectEntity: item.subjectEntity, subjectId: item.subjectId },
    decision, approverStakeholderId: step.reviewerStakeholderId, decidedAt: at, comment,
    version: { id: item.versionId, label: item.versionLabel }, title: item.title, brandId: item.brandId, campaignId: item.campaignId,
  });

/** Interleaves by brand, so the first few subjects are not all one brand's. */
function spreadByBrand<T extends { brandId: string }>(subjects: readonly T[]): T[] {
  const brands = [...new Set(subjects.map((s) => s.brandId))];
  const lanes = brands.map((b) => subjects.filter((s) => s.brandId === b));
  const longest = Math.max(0, ...lanes.map((l) => l.length));
  return Array.from({ length: longest }, (_, i) => lanes.flatMap((lane) => (lane[i] ? [lane[i]] : []))).flat();
}

function subjectPools(pack: DemoPackId, db: SeedDB, edb: EnterpriseDB) {
  const market = getBrandMarketSeed(pack);
  const assets = getChannelCreativeSeed(pack).assets as DamAsset[];
  const overlays = getGuardrailsSeed(pack).assetClaims;
  const ctx: RiskContext = { rules: market.rules, claims: market.claims, brandCards: market.brandCards, edb };
  const openIds = new Set(db.approvals.filter((a) => OPEN_STATUSES.includes(a.status)).map((a) => a.subjectId));
  const inExecution = new Set(getExecutionSeed(pack).approvals.map((a) => a.assetId));

  const content = db.contents.flatMap((c): (SeedSubject & { status: string })[] => {
    const version = db.contentVersions.find((v) => v.id === c.currentVersionId);
    if (!version || openIds.has(c.id)) return [];
    const overlay = contentOverlay(version, market.claims, assets);
    return [{
      entity: 'Content', id: c.id, title: c.title, brandId: c.brandId, campaignId: c.campaignId ?? '', ownerStakeholderId: c.ownerStakeholderId,
      version: { id: version.id, label: version.versionNumber },
      assessment: classifyContent(c, version, ctx, assets, db.workflowStages),
      overlay, side: sideFor(c.brandId, edb), status: c.status,
    }];
  });
  const asset = assets.flatMap((a): SeedSubject[] => {
    if (openIds.has(a.id) || inExecution.has(a.id) || assetStatusOf(a) !== 'Approved') return [];
    const overlay = assetInputOf(overlays.find((o) => o.id === a.id));
    const version = { id: versionId(a.id, a.version), label: `V${a.version}` };
    return [{
      entity: 'Asset', id: a.id, title: a.name, brandId: a.brandId, campaignId: '', ownerStakeholderId: a.uploadedByStakeholderId ?? '',
      version, assessment: classifyAsset(a, overlays.find((o) => o.id === a.id), ctx),
      overlay: { claimIds: [...a.claimIds, ...overlay.claimIds], usageTags: [...(a.usageTags ?? []), ...overlay.usageTags] },
      side: sideFor(a.brandId, edb, a.kind),
    }];
  });
  const low = content.filter((s) => s.assessment.tier === 'low');
  return {
    /* An item still being worked on can sit in the owner's hands. */
    draftLow: low.filter((s) => s.status === 'Draft' || s.status === 'Rework' || s.status === 'In Review'),
    /* Already approved, so its owner's approval is what the sample is checking. */
    approvedLow: low.filter((s) => s.status === 'Approved'),
    closedLow: low.filter((s) => s.status === 'Approved' || s.status === 'Published'),
    fullReview: spreadByBrand(asset.filter((s) => s.assessment.route === 'Full review')),
    assets: assets.filter((a) => !openIds.has(a.id) && !inExecution.has(a.id)),
  };
}

const modeChain = (chains: readonly ApprovalChain[], subject: SeedSubject, mode: ReviewMode): ApprovalChain | undefined =>
  chains.find((c) => c.brandId === subject.brandId && c.side === subject.side && c.mode === mode);

function buildItems(pack: DemoPackId, db: SeedDB, edb: EnterpriseDB, chains: readonly ApprovalChain[]) {
  /* AGOV-002: items are raised over everyone, so a chain naming a brand's own Brand Manager finds them. */
  const routed: SeedDB = { ...db, stakeholders: routablePeople(pack) };
  const { draftLow, approvedLow, closedLow, fullReview, assets } = subjectPools(pack, db, edb);
  const items: GovItem[] = [];
  const records: ApprovalRecord[] = [];
  const pauses: ApprovalPause[] = [];
  const escalations: EscalationRecord[] = [];
  const nextId = () => nextItemId(items);
  const chainFor = (s: SeedSubject) => chainOf(s.brandId, categoryFor(s.side, s.overlay), chains);

  /* The owner has not approved yet. */
  const waiting = draftLow[0];
  const owner = waiting && seedRaise(nextId(), waiting, chainFor(waiting), routed, hoursAgo(5));
  if (owner) items.push(owner);

  /* Owner approved, sample running: six hours left, so one step of the control lapses it. */
  const sampling = approvedLow[0] ?? closedLow[0] ?? draftLow[1];
  const raised = sampling && seedRaise(nextId(), sampling, chainFor(sampling), routed, hoursAgo(20));
  const sampled = raised && seedDecide(raised, 0, 'Approved', hoursAgo(18));
  if (sampled) {
    items.push(sampled.item);
    records.push(recordOfStep(sampled.item, sampled.item.steps[0], 'Approved', hoursAgo(18), 'Low-risk variant, approved as owner.'));
  }

  /* The item sent back waits on its requester, so it goes on a brand a Campaign Manager
     (the seeded requester) holds, or the requester could not see what to fix. */
  const requesterHolds = (s: SeedSubject) =>
    db.stakeholders.some((p) => p.role === CAMPAIGN_MANAGER_ROLE && p.brandIds.includes(s.brandId));
  const [sequenced, parallel] = fullReview;
  const rest = fullReview.slice(2);
  const returned = rest.find(requesterHolds) ?? rest[0];
  const overdue = rest.find((s) => s !== returned);

  /* Sequence: the first reviewer has approved and the second has the item. */
  const first = sequenced && seedRaise(nextId(), sequenced, modeChain(chains, sequenced, 'Sequence'), routed, hoursAgo(26));
  const second = first && seedDecide(first, 0, 'Approved', hoursAgo(10));
  if (second) {
    items.push(second.item);
    records.push(recordOfStep(second.item, second.item.steps[0], 'Approved', hoursAgo(10), 'Cleared for this step.'));
  }

  /* Parallel: both reviewers open, inside the reminder window. */
  const both = parallel && seedRaise(nextId(), parallel, modeChain(chains, parallel, 'Parallel'), routed, hoursAgo(30));
  if (both) items.push(both);

  /* Sent back: the clock is stopped until the requester answers. */
  const sentBack = returned && seedRaise(nextId(), returned, modeChain(chains, returned, 'Sequence'), routed, hoursAgo(40));
  const waitingOn = sentBack && seedDecide(sentBack, 0, 'Changes Requested', hoursAgo(20));
  if (waitingOn) {
    items.push(waitingOn.item);
    records.push(recordOfStep(waitingOn.item, waitingOn.item.steps[0], 'Changes Requested', hoursAgo(20), 'Add the source for the headline figure, then resubmit.'));
    if (waitingOn.outcome.pause) pauses.push({ ...waitingOn.outcome.pause, id: `PAU-${waitingOn.item.id}` });
  }

  /* Past its deadline with no answer, so the first sweep escalates it. */
  const late = overdue && seedRaise(nextId(), overdue, modeChain(chains, overdue, 'Sequence'), routed, hoursAgo(60));
  if (late) items.push(late);

  /* Approved on an earlier version than the one now current. */
  const later = rest.filter((s) => s !== returned && s !== overdue);
  const changed = assets.find((a) => a.version > 1 && later.some((s) => s.id === a.id));
  const changedSubject = later.find((s) => s.id === changed?.id);
  if (changed && changedSubject) {
    const version = { id: versionId(changed.id, changed.version - 1), label: `V${changed.version - 1}` };
    const at = hoursAgo(24 * 9);
    const open = seedRaise(nextId(), { ...changedSubject, version }, modeChain(chains, changedSubject, 'Parallel'), routed, hoursAgo(24 * 11));
    let current = open;
    for (const index of [0, 1]) {
      const done = current && seedDecide(current, index, 'Approved', at);
      if (done) {
        records.push(recordOfStep(done.item, done.item.steps[index], 'Approved', at, 'Approved as submitted.'));
        current = done.item;
      }
    }
    if (current) items.push(current);
  }

  /* History for the monthly report: a fast-track and a full review close each month. */
  const history = later.filter((s) => s.id !== changed?.id);
  const pastLow = closedLow.filter((s) => s.id !== waiting?.id && s.id !== sampling?.id);
  for (let monthsBack = 0; monthsBack <= 5; monthsBack += 1) {
    /* The demo month is part run, so its items close early enough to have closed by now. */
    const [fastDay, fullDay] = monthsBack === 0 ? [3, 5] : [8, 14];
    const fast = pastLow[monthsBack % Math.max(1, pastLow.length)];
    const raisedAt = monthsAgoIso(monthsBack, fastDay);
    const opened = fast && seedRaise(nextId(), fast, chainFor(fast), routed, raisedAt);
    const approvedAt = opened && hoursAfter(raisedAt, 3 + Math.round(stableFraction(`${opened.id}-o`) * 9));
    const owned = opened && approvedAt && seedDecide(opened, 0, 'Approved', approvedAt);
    const sampledAt = owned && approvedAt && hoursAfter(approvedAt, 4 + Math.round(stableFraction(`${opened.id}-s`) * 16));
    const closed = owned && sampledAt && seedDecide(owned.item, 1, 'Approved', sampledAt);
    if (closed && sampledAt && approvedAt) {
      items.push(closed.item);
      records.push(recordOfStep(closed.item, closed.item.steps[0], 'Approved', approvedAt, ''));
      records.push(recordOfStep(closed.item, closed.item.steps[1], 'Approved', sampledAt, 'Sample check passed.'));
    }

    const full = history[monthsBack % Math.max(1, history.length)] ?? fullReview[monthsBack % Math.max(1, fullReview.length)];
    const reviewAt = monthsAgoIso(monthsBack, fullDay);
    const review = full && seedRaise(nextId(), full, modeChain(chains, full, 'Parallel'), routed, reviewAt);
    if (review) {
      /* The second reviewer takes longer, and on alternate months a request for proof stops the clock. */
      const paused = monthsBack % 2 === 1;
      const hours = 30 + Math.round(stableFraction(`${review.id}-h`) * 40) + (paused ? 36 : 0);
      const midAt = hoursAfter(reviewAt, 18);
      const endAt = hoursAfter(reviewAt, hours);
      const mid = seedDecide(review, 0, 'Approved', midAt);
      const end = mid && seedDecide(mid.item, 1, 'Approved', endAt);
      if (mid && end) {
        items.push(end.item);
        records.push(recordOfStep(end.item, end.item.steps[0], 'Approved', midAt, 'Cleared.'));
        records.push(recordOfStep(end.item, end.item.steps[1], 'Approved', endAt, 'Cleared.'));
        if (paused) pauses.push({ id: `PAU-${review.id}`, ref: review.id, reason: 'Waiting for the requester to supply the proof.', from: hoursAfter(reviewAt, 20), to: hoursAfter(reviewAt, 56) });
        if (hours > review.deadlineHours) {
          const step = end.item.steps[1];
          escalations.push({
            id: escalationId(step.approvalId), rowId: step.approvalId, source: 'Approvals', subjectId: end.item.subjectId, title: end.item.title, brandId: end.item.brandId, campaignId: end.item.campaignId,
            fromStakeholderId: step.reviewerStakeholderId, toStakeholderId: step.managerStakeholderId, dueAt: step.dueAt, raisedAt: step.dueAt,
          });
        }
      }
    }
  }
  return { items, records, pauses, escalations };
}

/** Some decided rows waited on their requester for part of their life. */
function buildPauses(db: SeedDB): ApprovalPause[] {
  return db.approvals.flatMap((a) => {
    if ((a.status !== 'Approved' && a.status !== 'Rejected') || !a.decidedAt || stableFraction(`${a.id}-wait`) > 0.35) return [];
    const [start, end] = [Date.parse(a.createdAt), Date.parse(a.decidedAt)];
    if (end - start < 12 * HOUR_MS) return [];
    return [{ id: `PAU-${a.id}`, ref: a.id, reason: 'Waiting for the requester to answer a question.', from: isoOf(start + (end - start) * 0.25), to: isoOf(start + (end - start) * 0.6) }];
  });
}

/** A row already marked escalated, or decided after its deadline, went up the line. */
function buildEscalations(db: SeedDB): EscalationRecord[] {
  const graph: SubjectGraph = { ...db };
  return db.approvals.flatMap((a) => {
    const late = a.decidedAt !== undefined && a.decidedAt > a.slaDueAt && (a.status === 'Approved' || a.status === 'Rejected');
    const manager = managerOf(a.approverStakeholderId, db.stakeholders);
    if ((a.status !== 'Escalated' && !late) || !manager) return [];
    return [{
      id: escalationId(a.id), rowId: a.id, source: 'Approvals' as const, subjectId: a.subjectId, title: subjectTitleOf(a.subjectEntity, a.subjectId, db), ...subjectLinks(a.subjectEntity, a.subjectId, graph),
      fromStakeholderId: a.approverStakeholderId, toStakeholderId: manager.id, dueAt: a.slaDueAt,
      raisedAt: a.slaDueAt < a.updatedAt ? a.slaDueAt : a.updatedAt,
    }];
  });
}

const cache = new Map<DemoPackId, ApprovalGovSeed>();

export function getApprovalGovSeed(pack: DemoPackId = activeDemoPackId()): ApprovalGovSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const chains = buildChains(db, edb, pack);
  const { items, records, pauses, escalations } = buildItems(pack, db, edb, chains);
  const built: ApprovalGovSeed = {
    chains,
    items,
    records,
    pauses: [...pauses, ...buildPauses(db)],
    escalations: [...escalations, ...buildEscalations(db)],
    clock: [{ id: CLOCK_ID, offsetHours: 0 }],
  };
  cache.set(pack, built);
  return built;
}
