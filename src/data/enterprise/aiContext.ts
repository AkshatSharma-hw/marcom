/**
 * X2 Enterprise AI Context Layer (FR-X2.01 to FR-X2.05).
 *
 * "Ask MarCom" is a deterministic router (`src/services/copilot.ts`), not a model.
 * This module is everything that stands around it: which sources it may read,
 * who it answers for, and what happens to an output afterwards.
 *
 * The router never reads a raw collection. `assistantView` builds what it may
 * read, in three passes, so a builder cannot leak what it was never handed:
 *
 *   1. off-list sources are removed (FR-X2.01)
 *   2. records the identity does not hold are removed, and restricted ones masked
 *      (FR-X2.05, SC-04, SC-16)
 *   3. figures the identity may not see are zeroed (FR-X2.05)
 *
 * Pass 2's result stays available as `healthDb` for one reason: a campaign's RAG
 * must agree with the campaign page, and it is partly derived from budget. Only
 * `sanitizeHealth` reads it, and only the label and permitted reasons come out.
 *
 * Seeded states exist so each acceptance check has something to show:
 *   - consumer data awaiting governance approval, and personas off the list
 *   - a claim output and a budget output awaiting review, one approved, one rejected
 *   - logged low-confidence answers, one already read by the model owner
 *
 * Determinism: no clock and no randomness. Every date is the demo clock.
 */

import { MASKED_FIELD } from '@/lib/restricted';
import { getPackDB } from '@/data/seed';
import { campaignHealth, DEMO_NOW_ISO, type CampaignHealth, TODAY } from '@/data/selectors/campaignSelectors';
import type { Campaign, Notification, SeedDB, Stakeholder } from '@/data/types';
import { notifyEach, type DecisionEvent } from '@/lib/notifyItem';
import { agencyScopeForRole, scopeForAgencyUser, type AgencyScope } from '@/lib/agencyScope';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtCurrency, fmtDate } from '@/lib/format';
import { BUDGET_VIEW_ROLES, withOrgRights } from '@/lib/orgRoles';
import { BUDGET_LINE_ROLES } from '@/lib/budgetAccess';
import { OWN_DECISION_REFUSAL, functionHeadOf, isOwnDecision, narrowestHolder } from './orgApproval';
import { routablePeople } from './access';
import { APP_ROLES, canSeeNav, type AppRole } from '@/lib/rbac';
import type { CopilotAnswer, CopilotIntent } from '@/services/copilot';
import { getAccountsSeed, type Account, type Opportunity } from './accounts';
import { getBrandMarketSeed, isSelectableClaim, type Claim, type GuardrailRule } from './brandMarket';
import { getCustomerDataSeed } from './customerData';
import { supportChatComplaints, type ChatComplaint } from './customerCare';
import { ALL_BRAND_ROLES, campaignInScope } from './execution';
import { getEnterpriseDB } from './index';
import { getLearningSeed, type Playbook } from './learning';
import { getScorecardSeed, type GovernedKpi, type GovernedTileView } from './scorecard';
import type { BusinessModel, Product } from './types';

/* ------------------------------------------------------------------ */
/* Collections and role mapping                                        */
/* ------------------------------------------------------------------ */

export const AI_CONTEXT_COLLECTIONS = {
  sources: 'aiContext.sources',
  reviews: 'aiContext.reviews',
  flags: 'aiContext.flags',
} as const;

/** AIC-003. The AI Operations Lead is the AI product owner and edits the list. */
export const AI_PRODUCT_OWNER_ROLE: AppRole = 'AI Ops Lead';
/** The platform role: it keeps configuring the source list (XC-020) and is data governance on a removal (AIC-001). */
export const PLATFORM_ADMIN_ROLE: AppRole = 'Platform Admin';
/** The spec's data governance approves sources, and stands in for the DPO elsewhere. */
export const DATA_GOVERNANCE_ROLE: AppRole = 'Legal/Compliance Reviewer';
/** The spec's brand team supplies rules. They reach the assistant through Guardrails. */
export const BRAND_TEAM_ROLE: AppRole = 'Brand Manager';
/** Flagged answers go to whoever owns the assistant: the AI Operations Lead (AIC-006). */
export const MODEL_OWNER_ROLE: AppRole = AI_PRODUCT_OWNER_ROLE;
/** How the page names the AI product owner. The role key is "AI Ops Lead". */
export const AI_PRODUCT_OWNER_TITLE = 'AI Operations Lead';

/**
 * Who may be shown a budget line at all. The roles that open the budget module, plus
 * the Brand Manager, because SC-14 has brand approvers approving their own lines, plus
 * those the structure's field masking names. Store, field and specialist roles are not
 * here. Everyone here is still limited to the brands they hold.
 */
export { BUDGET_LINE_ROLES } from '@/lib/budgetAccess';
/** Legal approves claims (M4.2), the CMO holds every brand's, and a VP reviews outputs (proposed). */
export const CLAIM_REVIEWER_ROLES: readonly AppRole[] = withOrgRights<AppRole>([DATA_GOVERNANCE_ROLE, 'CMO'], 'aicontext', 'A');
/**
 * Legal cannot see budget figures, so it can never be the reviewer of one. AIC-005, XC-020:
 * a budget answer is the CMO's and the VPs' to approve; the Platform Admin is not a reviewer.
 */
export const BUDGET_REVIEWER_ROLES: readonly AppRole[] = withOrgRights<AppRole>(['CMO'], 'aicontext', 'A');
/** Matches GlobalSearch, the first surface to mask a restricted subject. */
export const RESTRICTED_VIEWERS: readonly AppRole[] = ['Corporate Comms Manager', 'CMO', 'Executive', 'Platform Admin'];

/** AIC-003. */
export const ROLE_NOTE =
  'The AI Operations Lead is the AI product owner and edits the list; data governance decides additions. The Legal/Compliance Reviewer is data governance and approves sources. The Brand Manager is the brand team and supplies rules through Guardrails.';

/** XC-019: the one word for a masked field. */
export const MASKED_LABEL = MASKED_FIELD;

/** X2: the AI product owner edits the source list; the Platform Admin still configures it (XC-020). */
const SOURCE_EDIT_ROLES: readonly AppRole[] = withOrgRights<AppRole>([AI_PRODUCT_OWNER_ROLE, PLATFORM_ADMIN_ROLE], 'aicontext', 'M');

export const canEditSources = (role: AppRole): boolean => SOURCE_EDIT_ROLES.includes(role);
/** Whoever can decide an output that touches claims or budget. */
export const canReviewOutputs = (role: AppRole): boolean =>
  CLAIM_REVIEWER_ROLES.includes(role) || BUDGET_REVIEWER_ROLES.includes(role);
export const canApproveSources = (role: AppRole): boolean => role === DATA_GOVERNANCE_ROLE;
export const canTriageFlags = (role: AppRole): boolean => role === MODEL_OWNER_ROLE;

/* ------------------------------------------------------------------ */
/* FR-X2.01 The source list                                            */
/* ------------------------------------------------------------------ */

export const SOURCE_IDS = [
  'guardrails', 'claims', 'kpi-dictionary', 'playbooks', 'brand-center', 'campaigns', 'content', 'assets',
  'workflow', 'calendar', 'budget', 'performance', 'crisis', 'accounts', 'products', 'personas', 'consumer-data',
] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export const SOURCE_STATUSES = ['On list', 'Awaiting approval', 'Off list'] as const;
export type SourceStatus = (typeof SOURCE_STATUSES)[number];

export type SourceKind = 'Rules' | 'Definitions' | 'Workflow state' | 'Records' | 'Restricted data';

export interface SourceProfile {
  id: SourceId;
  name: string;
  kind: SourceKind;
  summary: string;
  /** Where a citation of this source opens. */
  route: string;
  readBy: string;
}

export const SOURCE_CATALOGUE: readonly SourceProfile[] = [
  { id: 'guardrails', name: 'Guardrails', kind: 'Rules', summary: 'Policies and guardrail rules, the ones that can block work.', route: '/guardrails', readBy: 'Policy blocks, compliance check, brand guidelines' },
  { id: 'claims', name: 'Claim library', kind: 'Rules', summary: 'Approved, expired and withdrawn claims, with their proof.', route: '/guardrails', readBy: 'Claims' },
  { id: 'kpi-dictionary', name: 'KPI dictionary', kind: 'Definitions', summary: 'The current version of every governed KPI definition.', route: '/scorecard', readBy: 'KPI definitions' },
  { id: 'playbooks', name: 'Approved playbooks', kind: 'Rules', summary: 'Playbooks and the operating-model launch journey.', route: '/learning', readBy: 'Playbooks, guided launch' },
  { id: 'brand-center', name: 'Brand center', kind: 'Rules', summary: 'Voice, palette, typography and logo rules per brand.', route: '/assets', readBy: 'Brand guidelines, compliance check' },
  { id: 'campaigns', name: 'Campaign records', kind: 'Records', summary: 'Campaigns, their activities and their briefs.', route: '/campaigns', readBy: 'Campaign risk, launches, record context' },
  { id: 'content', name: 'Content records', kind: 'Records', summary: 'Content, versions and brand and compliance reviews.', route: '/content', readBy: 'Record context, variants, compliance check' },
  { id: 'assets', name: 'Asset library', kind: 'Records', summary: 'Assets, their rights windows and what they feed.', route: '/assets', readBy: 'Asset rights' },
  { id: 'workflow', name: 'Workflow state', kind: 'Workflow state', summary: 'Approvals and where each one stands.', route: '/approvals', readBy: 'Approvals, policy blocks' },
  { id: 'calendar', name: 'Schedule', kind: 'Workflow state', summary: 'Scheduled communications and events.', route: '/calendar', readBy: 'Launches' },
  { id: 'budget', name: 'Budget ledger', kind: 'Restricted data', summary: 'Budgets, campaign allocations and committed spend.', route: '/budget', readBy: 'Budget and ROI, campaign risk, record context' },
  { id: 'performance', name: 'Performance results', kind: 'Records', summary: 'Metric results and KPI attainment.', route: '/performance', readBy: 'Campaign risk, budget and ROI' },
  { id: 'crisis', name: 'Crisis register', kind: 'Restricted data', summary: 'Incidents, war rooms and holding statements.', route: '/governance', readBy: 'Crisis status, complaints' },
  { id: 'accounts', name: 'Accounts and pipeline', kind: 'Records', summary: 'B2B accounts and open opportunities.', route: '/accounts', readBy: 'Accounts and products' },
  { id: 'products', name: 'Product catalogue', kind: 'Records', summary: 'Products and offers per brand.', route: '/commerce', readBy: 'Accounts and products' },
  { id: 'personas', name: 'Persona cards', kind: 'Restricted data', summary: 'Persona names and role types. Never a person.', route: '/personas', readBy: 'Accounts and products' },
  { id: 'consumer-data', name: 'Consumer data', kind: 'Restricted data', summary: 'Individual and household counts per brand. Counts only, never a profile.', route: '/customers', readBy: 'Accounts and products, complaints' },
];

export const sourceProfile = (id: SourceId): SourceProfile =>
  SOURCE_CATALOGUE.find((s) => s.id === id) as SourceProfile;

export const sourceName = (id: SourceId): string => sourceProfile(id).name;

/** One row per catalogue entry. The status is the list; there is no second copy of it. */
export interface ContextSource {
  id: SourceId;
  status: SourceStatus;
  /** Stakeholder id of whoever last asked for it to be listed. */
  requestedBy: string;
  /** Stakeholder id of the governance decision. */
  decidedBy: string;
  /** ISO date */
  decidedOn: string;
  note: string;
  /** AIC-001. Set while a governed source's removal waits for its approvers. */
  removal?: SourceRemoval;
}

/** AIC-001. A removal of a governed source, held until both approvers agree. */
export interface SourceRemoval {
  requestedBy: string;
  /** ISO date */
  requestedOn: string;
  note: string;
  approvals: { role: AppRole; by: string; on: string }[];
}

/**
 * AIC-001. The sources the whole company's answers on claims, guardrails, budget and
 * crisis rest on. Taking one off is held for approval, and it stays read until then.
 */
export const GOVERNED_SOURCE_IDS: readonly SourceId[] = ['claims', 'guardrails', 'budget', 'crisis'];
export const isGovernedSource = (id: SourceId): boolean => GOVERNED_SOURCE_IDS.includes(id);

/** AIC-001. Data governance (the Platform Admin) and the Legal/Compliance Reviewer both approve. */
export const REMOVAL_APPROVER_ROLES: readonly AppRole[] = [PLATFORM_ADMIN_ROLE, DATA_GOVERNANCE_ROLE];
export const canDecideRemoval = (role: AppRole): boolean => REMOVAL_APPROVER_ROLES.includes(role);
export const REMOVAL_AWAITING_LABEL = 'Removal awaiting approval';

/** AIC-001. A pending removal is still awaiting approval, but the source is still read. */
export const isPendingRemoval = (source: Pick<ContextSource, 'status' | 'removal'>): boolean =>
  source.status === 'Awaiting approval' && Boolean(source.removal);

/** What the row says: "Removal awaiting approval" for a held removal, else the status. */
export const sourceStatusLabel = (source: Pick<ContextSource, 'status' | 'removal'>): string =>
  isPendingRemoval(source) ? REMOVAL_AWAITING_LABEL : source.status;

/** AIC-001. The approver roles a held removal still waits for. */
export const removalWaitingFor = (source: Pick<ContextSource, 'removal'>): AppRole[] =>
  source.removal ? REMOVAL_APPROVER_ROLES.filter((r) => !source.removal?.approvals.some((a) => a.role === r)) : [];

/**
 * The one rule. A listing awaiting approval is not on the list; a removal awaiting
 * approval still is (AIC-001), so nothing comes off on one person's say.
 */
export function allowedSourceIds(sources: readonly Pick<ContextSource, 'id' | 'status' | 'removal'>[]): SourceId[] {
  return sources.filter((s) => s.status === 'On list' || isPendingRemoval(s)).map((s) => s.id);
}

/** What the router uses when a caller does not pass the live list. */
export function seededAllowedSourceIds(pack: DemoPackId = activeDemoPackId()): SourceId[] {
  return allowedSourceIds(getAiContextSeed(pack).sources);
}

/**
 * What an intent cannot answer without. Each inner list needs one source readable,
 * so launches can run on campaigns alone and a compliance check needs both.
 */
export const INTENT_SOURCE_NEEDS: Readonly<Record<CopilotIntent, readonly (readonly SourceId[])[]>> = {
  'approvals-pending': [['workflow']],
  'launching-soon': [['campaigns', 'calendar']],
  'campaign-risk': [['campaigns']],
  'budget-roi': [['budget'], ['campaigns']],
  'policy-blocked': [['guardrails']],
  'brand-guidelines': [['brand-center']],
  'crisis-status': [['crisis']],
  'asset-expiry': [['assets']],
  'guided-launch': [['playbooks']],
  'record-context': [['campaigns', 'content']],
  'draft-variants': [['content']],
  'compliance-review': [['content'], ['guardrails']],
  'claims-lookup': [['claims']],
  'kpi-definition': [['kpi-dictionary']],
  'playbook-lookup': [['playbooks']],
  'portfolio-context': [['accounts', 'products']],
  /* SHELL-005: support chats in the consumer data, or the crisis register, answer it. */
  'consumer-complaints': [['consumer-data', 'crisis']],
  'explain-decision': [],
  capabilities: [],
};

/** The sources standing between an intent and an answer, or nothing when it can run. */
export function unmetSourceNeeds(intent: CopilotIntent, readable: (id: SourceId) => boolean): SourceId[] {
  return INTENT_SOURCE_NEEDS[intent].filter((clause) => !clause.some(readable)).flatMap((clause) => [...clause]);
}

export type SourceRequestError = string | null;

const EDITORS_LINE = `Only the ${AI_PRODUCT_OWNER_TITLE} or the ${PLATFORM_ADMIN_ROLE} can change the source list.`;

/** AIC-002. The one field "Ask to list" asks for. */
export const LISTING_REASON_LABEL = 'Why is it needed?';
export const LISTING_REASON_REQUIRED = 'Say why the assistant needs this source.';

/**
 * Listing asks governance. Nothing reaches the assistant on the admin's say alone.
 * AIC-002: data governance judges the request by its reason, so one is required.
 */
export function requestListing(source: ContextSource, role: AppRole, actorId: string, note: string): { patch?: Partial<ContextSource>; error: SourceRequestError } {
  if (!canEditSources(role)) return { error: EDITORS_LINE };
  if (source.status !== 'Off list') return { error: 'This source is already on the list or awaiting approval.' };
  if (note.trim() === '') return { error: LISTING_REASON_REQUIRED };
  return { patch: { status: 'Awaiting approval', requestedBy: actorId, decidedBy: '', decidedOn: '', note: note.trim() }, error: null };
}

/**
 * Taking an ordinary source away needs no approval: it can only narrow what is read.
 * AIC-001: a governed source (claims, guardrails, budget, crisis) is different, since
 * one person would switch it off for everyone. Its removal is held as "Removal awaiting
 * approval", and it stays on the list until both approvers agree.
 */
export function removeFromList(source: ContextSource, role: AppRole, actorId: string, note: string): { patch?: Partial<ContextSource>; error: SourceRequestError } {
  if (!canEditSources(role)) return { error: EDITORS_LINE };
  if (source.status !== 'On list') return { error: 'This source is not on the list.' };
  if (note.trim() === '') return { error: 'Say why it is coming off the list.' };
  if (isGovernedSource(source.id)) {
    return {
      patch: { status: 'Awaiting approval', removal: { requestedBy: actorId, requestedOn: TODAY, note: note.trim(), approvals: [] } },
      error: null,
    };
  }
  return { patch: { status: 'Off list', decidedBy: actorId, decidedOn: TODAY, note: note.trim() }, error: null };
}

/**
 * AIC-001. An approver's decision on a held removal. Each approver role approves once;
 * the source goes off the list only when every one has. A decline puts it back on the
 * list. Nobody decides a removal they asked for.
 */
/**
 * XC-001. A source decision, with its event on the AI context sources row: decided (the
 * person who asked is told) or, for a removal with one approval of two, waiting (the
 * approver roles still to sign are told). `sourceDecisionNotices` writes them.
 */
export type SourceDecision = { patch?: Partial<ContextSource>; error: SourceRequestError; event?: DecisionEvent };

/** XC-001. Bell items about a source decision and an output review decision. */
export const AI_SOURCE_NOTICE_PREFIX = 'NTF-AIS-';
export const AI_OUTPUT_NOTICE_PREFIX = 'NTF-AIO-';

const sourceEvent = (source: Pick<ContextSource, 'id'>, actorId: string, outcome: string, waiting = false): DecisionEvent =>
  ({ notice: AI_SOURCE_NOTICE_PREFIX, kind: waiting ? 'waiting' : 'decided', subjectId: source.id, actorId, outcome });

export function decideRemoval(
  source: ContextSource,
  decision: 'Approve' | 'Decline',
  role: AppRole,
  actorId: string,
  note: string,
): SourceDecision {
  if (!canDecideRemoval(role)) return { error: `Only the ${REMOVAL_APPROVER_ROLES.join(' and the ')} can approve taking ${sourceName(source.id)} off the list.` };
  const removal = source.removal;
  if (!removal || source.status !== 'Awaiting approval') return { error: 'This source has no removal awaiting approval.' };
  if (isOwnDecision(actorId, removal.requestedBy)) return { error: OWN_DECISION_REFUSAL };
  if (removal.approvals.some((a) => a.role === role)) return { error: `The ${role} has already approved this removal.` };
  if (decision === 'Decline') {
    if (note.trim() === '') return { error: 'Say why it is declined.' };
    return {
      patch: { status: 'On list', removal: undefined, decidedBy: actorId, decidedOn: TODAY, note: note.trim() },
      error: null,
      event: sourceEvent(source, actorId, 'Removal declined'),
    };
  }
  const approvals = [...removal.approvals, { role, by: actorId, on: TODAY }];
  if (REMOVAL_APPROVER_ROLES.every((r) => approvals.some((a) => a.role === r))) {
    return {
      patch: { status: 'Off list', removal: undefined, decidedBy: actorId, decidedOn: TODAY, note: removal.note },
      error: null,
      event: sourceEvent(source, actorId, 'Removed'),
    };
  }
  return { patch: { removal: { ...removal, approvals } }, error: null, event: sourceEvent(source, actorId, 'Removal approved', true) };
}

export function decideListing(
  source: ContextSource,
  decision: 'Approve' | 'Decline',
  role: AppRole,
  actorId: string,
  note: string,
): SourceDecision {
  if (source.removal) return decideRemoval(source, decision, role, actorId, note);
  if (!canApproveSources(role)) return { error: `Only the ${DATA_GOVERNANCE_ROLE} can approve a source.` };
  if (source.status !== 'Awaiting approval') return { error: 'This source is not awaiting approval.' };
  if (decision === 'Decline' && note.trim() === '') return { error: 'Say why it is declined.' };
  return {
    patch: { status: decision === 'Approve' ? 'On list' : 'Off list', decidedBy: actorId, decidedOn: TODAY, note: note.trim() },
    error: null,
    event: sourceEvent(source, actorId, decision === 'Approve' ? 'Listed' : 'Declined'),
  };
}

const withStop = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);

/**
 * XC-001. The bell items a source decision raises. Decided: the person who asked for the
 * listing or the removal ("Claim library is on the AI context list. Approved by <name>.").
 * A removal still waiting: each holder of an approver role yet to sign ("Taking Budget
 * ledger off the AI context list waits on your approval. Approved by <name> for the
 * Platform Admin."). Never the person who decided, never the one who asked to be asked.
 */
export function sourceDecisionNotices(input: {
  before: ContextSource;
  after: ContextSource;
  event: DecisionEvent;
  deciderName: string;
  deciderRole: AppRole;
  people: readonly Pick<Stakeholder, 'id' | 'role'>[];
  at?: string;
}): Notification[] {
  const { before, after, event, deciderName, deciderRole, people } = input;
  const name = sourceName(before.id);
  const id = (to: string) => `${AI_SOURCE_NOTICE_PREFIX}${before.id}-${event.outcome.toLowerCase().replace(/\s+/g, '-')}-${to}`;
  const base = { subjectEntity: 'AIReview' as const, subjectId: before.id, at: input.at };
  if (event.kind === 'waiting') {
    const roles = removalWaitingFor(after);
    const askerId = before.removal?.requestedBy;
    return notifyEach(people.filter((p) => roles.includes(p.role as AppRole) && p.id !== askerId).map((p) => p.id), event.actorId, id, {
      ...base,
      kind: 'approval-due',
      message: `Taking ${name} off the AI context list waits on your approval. Approved by ${deciderName} for the ${deciderRole}.`,
    });
  }
  const askerId = before.removal ? before.removal.requestedBy : before.requestedBy;
  const reason = after.note?.trim() ? ` ${withStop(after.note.trim())}` : '';
  const message =
    event.outcome === 'Listed' ? `${name} is on the AI context list. Approved by ${deciderName}.`
      : event.outcome === 'Removed' ? `${name} is off the AI context list. Removal approved by ${deciderName}.`
        : event.outcome === 'Removal declined' ? `Taking ${name} off the AI context list was declined by ${deciderName}:${reason}`
          : `${name} was not added to the AI context list. Declined by ${deciderName}:${reason}`;
  return notifyEach([askerId], event.actorId, id, { ...base, message });
}

/**
 * XC-001. "Your claims answer was approved by <name>; it can now be copied into an asset."
 * or "… was rejected by <name>: <note>". To the person who asked, never the reviewer.
 */
export function outputDecisionNotice(input: {
  review: Pick<OutputReview, 'id' | 'requestedBy' | 'topics'>;
  event: DecisionEvent;
  deciderName: string;
  note: string;
  at?: string;
}): Notification | null {
  const { review, event, deciderName } = input;
  const what = review.topics.length > 0 ? `${review.topics.join(' and ')} answer` : 'assistant answer';
  const note = input.note.trim();
  const message = event.outcome === 'Approved'
    ? `Your ${what} (${review.id}) was approved by ${deciderName}; it can now be copied into an asset.`
    : `Your ${what} (${review.id}) was rejected by ${deciderName}: ${withStop(note)} It cannot be used.`;
  const [notice] = notifyEach([review.requestedBy], event.actorId, (to) => `${AI_OUTPUT_NOTICE_PREFIX}${review.id}-${to}`, {
    subjectEntity: 'AIReview', subjectId: review.id, message, at: input.at,
  });
  return notice ?? null;
}

/* ------------------------------------------------------------------ */
/* FR-X2.05 Access: the same rules as the user                         */
/* ------------------------------------------------------------------ */

export interface AssistantScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

export interface AssistantAccess {
  role: AppRole;
  stakeholderId: string;
  /** True for a role that holds every brand. */
  allBrands: boolean;
  /** The brands the identity holds, whatever the scope switcher says. */
  heldBrandIds: readonly string[];
  /** Set for an Agency User, whose reach is its assigned campaigns only. */
  agency: AgencyScope | null;
  restrictedVisible: boolean;
  scope: AssistantScope;
}

function actingStakeholder(db: Pick<SeedDB, 'stakeholders'>, role: AppRole, stakeholderId?: string): Stakeholder | undefined {
  return db.stakeholders.find((s) => s.id === stakeholderId) ?? db.stakeholders.find((s) => s.role === role);
}

/** Fails closed: a role with no seeded holder holds nothing. */
export function assistantAccess(db: SeedDB, role: AppRole, stakeholderId?: string, scope: AssistantScope = {}): AssistantAccess {
  const person = actingStakeholder(db, role, stakeholderId);
  const allBrands = ALL_BRAND_ROLES.includes(role);
  return {
    role,
    stakeholderId: person?.id ?? '',
    allBrands,
    heldBrandIds: allBrands ? db.brands.map((b) => b.id) : (person?.brandIds ?? []),
    agency: role !== 'Agency User' ? null : person ? scopeForAgencyUser(db, person) : agencyScopeForRole(db, role),
    restrictedVisible: RESTRICTED_VIEWERS.includes(role),
    scope,
  };
}

export const holdsBrand = (access: Pick<AssistantAccess, 'heldBrandIds'>, brandId: string): boolean =>
  access.heldBrandIds.includes(brandId);

/** A brand the identity holds and the scope switcher has not narrowed away. */
export const brandReachable = (access: AssistantAccess, brandId: string): boolean =>
  holdsBrand(access, brandId) && (!access.scope.brandId || access.scope.brandId === brandId);

/** True when the scope switcher sits on a brand the identity does not hold. */
export const scopeOutsideHeldBrands = (access: AssistantAccess): boolean =>
  Boolean(access.scope.brandId) && !holdsBrand(access, access.scope.brandId as string);

/** The panel's one line on what the answers cover, so a narrowed answer is never silent. */
export function reachLabel(access: AssistantAccess, brands: readonly { id: string; name: string }[]): string {
  const { scope } = access;
  if (scopeOutsideHeldBrands(access)) return 'The scope switcher is on a brand you do not hold, so answers are withheld.';
  const named = brands.filter((b) => brandReachable(access, b.id)).map((b) => b.name);
  const narrowed = Boolean(scope.brandId || scope.businessUnitId || scope.regionId);
  if (named.length === 0) return 'No brand is assigned to you, so answers are withheld.';
  if (access.allBrands && !narrowed) return 'Answers cover every brand.';
  return `Answers cover ${named.join(', ')}${narrowed ? ', inside the active scope' : ''}.`;
}

type CampaignKeys = Pick<Campaign, 'id' | 'brandId' | 'businessUnitId' | 'regionIds' | 'classification'>;

export function campaignReachable(access: AssistantAccess, campaign: CampaignKeys): boolean {
  if (access.agency && !access.agency.campaignIds.has(campaign.id)) return false;
  return holdsBrand(access, campaign.brandId) && campaignInScope(campaign, undefined, access.scope);
}

const masksClassification = (access: AssistantAccess, classification: string): boolean =>
  classification === 'Restricted' && !access.restrictedVisible;

/** FR-X2.05 acceptance. No role, no brand, or a masked campaign: no figure. */
export function budgetLineVisible(access: AssistantAccess, campaign: CampaignKeys): boolean {
  if (access.agency || !BUDGET_LINE_ROLES.includes(access.role)) return false;
  return campaignReachable(access, campaign) && !masksClassification(access, campaign.classification);
}

/** A source the role cannot open in the app, it cannot read through the assistant. */
const READ_GATES: Readonly<Record<SourceId, (role: AppRole) => boolean>> = {
  guardrails: (role) => role !== 'Agency User',
  claims: (role) => canSeeNav(role, 'guardrails'),
  'kpi-dictionary': (role) => canSeeNav(role, 'performance'),
  playbooks: () => true,
  'brand-center': () => true,
  campaigns: (role) => canSeeNav(role, 'campaigns'),
  content: (role) => canSeeNav(role, 'content'),
  assets: (role) => canSeeNav(role, 'assets'),
  workflow: (role) => canSeeNav(role, 'approvals'),
  calendar: (role) => canSeeNav(role, 'calendar'),
  budget: (role) => BUDGET_LINE_ROLES.includes(role),
  performance: (role) => canSeeNav(role, 'performance'),
  crisis: (role) => role !== 'Agency User',
  accounts: (role) => canSeeNav(role, 'accounts'),
  products: () => true,
  personas: (role) => canSeeNav(role, 'personas'),
  'consumer-data': (role) => canSeeNav(role, 'customers'),
};

export const roleMayRead = (role: AppRole, id: SourceId): boolean => READ_GATES[id](role);

/* ------------------------------------------------------------------ */
/* Knowledge: what the assistant reads beyond the SeedDB               */
/* ------------------------------------------------------------------ */

export interface ConsumerCount {
  brandId: string;
  individuals: number;
  households: number;
}

export interface PersonaCard {
  id: string;
  name: string;
  roleType: string;
  brandIds: readonly string[];
}

export interface AssistantKnowledge {
  claims: readonly Claim[];
  rules: readonly GuardrailRule[];
  kpis: readonly GovernedKpi[];
  playbooks: readonly Playbook[];
  accounts: readonly Account[];
  opportunities: readonly Opportunity[];
  products: readonly Product[];
  models: readonly { brandId: string; businessModel: BusinessModel }[];
  personas: readonly PersonaCard[];
  /** Aggregated here, so no name, email or phone ever reaches the router. */
  consumers: readonly ConsumerCount[];
  /** SHELL-005: complaints consumers raised in support chats, by brand and date. No person. */
  complaints: readonly ChatComplaint[];
}

const knowledgeCache = new Map<DemoPackId, AssistantKnowledge>();

export function getAssistantKnowledge(pack: DemoPackId = activeDemoPackId()): AssistantKnowledge {
  const cached = knowledgeCache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const brand = getBrandMarketSeed(pack);
  const accounts = getAccountsSeed(pack);
  const customers = getCustomerDataSeed(pack);
  const built: AssistantKnowledge = {
    claims: brand.claims,
    rules: brand.rules,
    kpis: getScorecardSeed(pack).dictionary,
    playbooks: getLearningSeed(pack).playbooks,
    accounts: accounts.accounts,
    opportunities: accounts.opportunities,
    products: edb.products,
    models: edb.brandProfiles.map((b) => ({ brandId: b.brandId, businessModel: b.businessModel })),
    personas: brand.personas.map((p) => ({
      id: p.id,
      name: db.customerPersonas.find((c) => c.id === p.id)?.name ?? p.id,
      roleType: p.roleType,
      brandIds: p.behaviour.map((b) => b.brandId),
    })),
    consumers: db.brands.map((b) => {
      const ids = new Set(customers.relationships.filter((r) => r.brandId === b.id).map((r) => r.individualId));
      const people = customers.individuals.filter((i) => ids.has(i.id));
      return {
        brandId: b.id,
        individuals: people.length,
        households: new Set(people.flatMap((p) => (p.householdId ? [p.householdId] : []))).size,
      };
    }),
    complaints: supportChatComplaints(pack),
  };
  knowledgeCache.set(pack, built);
  return built;
}

/* ------------------------------------------------------------------ */
/* The view the router reads                                           */
/* ------------------------------------------------------------------ */

export interface AssistantView {
  /** What every answer is built from. */
  db: SeedDB;
  /** Pass 2 only, with figures intact. Read through `sanitizeHealth`, nothing else. */
  healthDb: SeedDB;
  knowledge: AssistantKnowledge;
}

const BRAND_GUIDELINE_BLANKS = {
  tone: undefined,
  typography: undefined,
  logoDescription: undefined,
  clearSpaceRule: undefined,
  minSizeRule: undefined,
  imageryGuidelines: undefined,
  colorPalette: undefined,
  guardrailPolicyIds: undefined,
};

/** Pass 1, FR-X2.01. What is off the list is not there to read, for anyone. */
function withoutOffListSources(db: SeedDB, knowledge: AssistantKnowledge, listed: ReadonlySet<SourceId>) {
  const on = (id: SourceId): boolean => listed.has(id);
  const keep = <T,>(id: SourceId, rows: readonly T[]): T[] => (on(id) ? [...rows] : []);
  const budgetOn = on('budget');
  return {
    db: {
      ...db,
      brands: on('brand-center') ? db.brands : db.brands.map((b) => ({ ...b, ...BRAND_GUIDELINE_BLANKS })),
      policies: keep('guardrails', db.policies),
      campaigns: keep('campaigns', db.campaigns).map((c) => (budgetOn ? c : { ...c, budgetAllocation: 0 })),
      campaignActivities: keep('campaigns', db.campaignActivities).map((a) => (budgetOn ? a : { ...a, spendAllocated: 0 })),
      briefs: keep('campaigns', db.briefs),
      contents: keep('content', db.contents),
      contentVersions: keep('content', db.contentVersions),
      aiReviews: keep('content', db.aiReviews),
      assets: keep('assets', db.assets),
      approvals: keep('workflow', db.approvals),
      communications: keep('calendar', db.communications),
      events: keep('calendar', db.events),
      budgets: keep('budget', db.budgets),
      budgetScenarios: keep('budget', db.budgetScenarios),
      metricResults: keep('performance', db.metricResults),
      kpis: keep('performance', db.kpis),
      crisisIncidents: keep('crisis', db.crisisIncidents),
    },
    knowledge: {
      ...knowledge,
      claims: keep('claims', knowledge.claims),
      rules: keep('guardrails', knowledge.rules),
      kpis: keep('kpi-dictionary', knowledge.kpis),
      playbooks: keep('playbooks', knowledge.playbooks),
      accounts: keep('accounts', knowledge.accounts),
      opportunities: keep('accounts', knowledge.opportunities),
      products: keep('products', knowledge.products),
      personas: keep('personas', knowledge.personas),
      consumers: keep('consumer-data', knowledge.consumers),
      complaints: keep('consumer-data', knowledge.complaints),
    },
  };
}

/**
 * Pass 2, FR-X2.05. Reach is worked out on the raw records, so taking one source
 * off the list cannot widen what a neighbouring source shows.
 */
function scopedToIdentity(db: SeedDB, knowledge: AssistantKnowledge, raw: SeedDB, access: AssistantAccess) {
  const { role, agency, scope } = access;
  const may = (id: SourceId): boolean => roleMayRead(role, id);
  const masks = (classification: string): boolean => masksClassification(access, classification);
  const brandOk = (brandId: string): boolean => brandReachable(access, brandId);
  const corporateOk = !agency && !scopeOutsideHeldBrands(access);

  const campaignIds = new Set(raw.campaigns.filter((c) => campaignReachable(access, c)).map((c) => c.id));
  const activityById = new Map(raw.campaignActivities.map((a) => [a.id, a]));
  const contentOk = (c: SeedDB['contents'][number]): boolean =>
    brandOk(c.brandId) && (!agency || agency.contentIds.has(c.id)) && (!c.campaignId || campaignIds.has(c.campaignId));
  const contentIds = new Set(raw.contents.filter(contentOk).map((c) => c.id));
  /* A restricted campaign's name travels in its brief, activities and content titles,
     so everything hanging off it is masked with it. */
  const maskedCampaignIds = new Set(raw.campaigns.filter((c) => masks(c.classification)).map((c) => c.id));
  const underMaskedCampaign = (campaignId: string | undefined): boolean => maskedCampaignIds.has(campaignId ?? '');
  const maskedContentIds = new Set(
    raw.contents.filter((c) => masks(c.classification) || underMaskedCampaign(c.campaignId)).map((c) => c.id),
  );
  const commMasked = (c: SeedDB['communications'][number]): boolean =>
    masks(c.classification) || underMaskedCampaign(activityById.get(c.campaignActivityId ?? '')?.campaignId);
  const assetOk = (a: SeedDB['assets'][number]): boolean => brandOk(a.brandId) && (!agency || agency.assetIds.has(a.id));
  const commOk = (c: SeedDB['communications'][number]): boolean => {
    if (!canSeeNav(role, 'communications')) return false;
    const activity = c.campaignActivityId ? activityById.get(c.campaignActivityId) : undefined;
    return activity ? campaignIds.has(activity.campaignId) : corporateOk;
  };

  const subjectVisible = (entity: string, id: string): boolean => {
    switch (entity) {
      case 'Campaign': return campaignIds.has(id);
      case 'CampaignActivity': return campaignIds.has(activityById.get(id)?.campaignId ?? '');
      case 'Brief': return campaignIds.has(raw.briefs.find((b) => b.id === id)?.campaignId ?? '');
      case 'Content': return contentIds.has(id);
      case 'ContentVersion': return contentIds.has(raw.contentVersions.find((v) => v.id === id)?.contentId ?? '');
      case 'Asset': { const a = raw.assets.find((x) => x.id === id); return a ? assetOk(a) : false; }
      case 'Communication': { const c = raw.communications.find((x) => x.id === id); return c ? commOk(c) : false; }
      case 'Budget': return may('budget') && (raw.budgets.find((b) => b.id === id)?.allocations ?? []).some((a) => campaignIds.has(a.campaignId));
      default: return corporateOk;
    }
  };
  const subjectMasked = (entity: string, id: string): boolean => {
    switch (entity) {
      case 'Campaign': return maskedCampaignIds.has(id);
      case 'CampaignActivity': return underMaskedCampaign(activityById.get(id)?.campaignId);
      case 'Brief': return underMaskedCampaign(raw.briefs.find((b) => b.id === id)?.campaignId);
      case 'Content': return maskedContentIds.has(id);
      case 'ContentVersion': return maskedContentIds.has(raw.contentVersions.find((v) => v.id === id)?.contentId ?? '');
      case 'Communication': { const c = raw.communications.find((x) => x.id === id); return c ? commMasked(c) : false; }
      default: return false;
    }
  };

  const accountRows = may('accounts') ? knowledge.accounts.filter((a) => a.brandIds.some(brandOk)) : [];
  const accountIds = new Set(accountRows.map((a) => a.id));

  return {
    db: {
      ...db,
      brands: db.brands.filter((b) => brandOk(b.id)),
      policies: may('guardrails') ? db.policies : [],
      campaigns: db.campaigns
        .filter((c) => campaignIds.has(c.id))
        .map((c) => (maskedCampaignIds.has(c.id) ? { ...c, name: 'Restricted campaign', description: '' } : c)),
      campaignActivities: db.campaignActivities
        .filter((a) => campaignIds.has(a.campaignId))
        .map((a) => (underMaskedCampaign(a.campaignId) ? { ...a, name: 'Restricted activity' } : a)),
      briefs: db.briefs
        .filter((b) => campaignIds.has(b.campaignId))
        .map((b) => (underMaskedCampaign(b.campaignId) ? { ...b, title: 'Restricted brief' } : b)),
      contents: !may('content') ? [] : db.contents
        .filter((c) => contentIds.has(c.id))
        .map((c) => (maskedContentIds.has(c.id) ? { ...c, title: 'Restricted content' } : c)),
      contentVersions: !may('content') ? [] : db.contentVersions.filter((v) => contentIds.has(v.contentId) && !maskedContentIds.has(v.contentId)),
      aiReviews: !may('content') ? [] : db.aiReviews.filter((r) => subjectVisible(r.subjectEntity, r.subjectId) && !subjectMasked(r.subjectEntity, r.subjectId)),
      assets: may('assets') ? db.assets.filter(assetOk) : [],
      approvals: !may('workflow') ? [] : db.approvals
        .filter((a) => subjectVisible(a.subjectEntity, a.subjectId))
        .map((a) => (subjectMasked(a.subjectEntity, a.subjectId) ? { ...a, comment: undefined } : a)),
      communications: !may('calendar') ? [] : db.communications
        .filter(commOk)
        .map((c) => (commMasked(c) ? { ...c, subject: 'Restricted communication', body: undefined } : c)),
      events: !may('calendar') || !canSeeNav(role, 'events') ? [] : db.events
        .filter((e) => (e.campaignId ? campaignIds.has(e.campaignId) : corporateOk) && (!scope.regionId || e.regionId === scope.regionId))
        .map((e) => (underMaskedCampaign(e.campaignId) ? { ...e, name: 'Restricted event' } : e)),
      metricResults: db.metricResults.filter((r) => {
        const { campaignId, brandId } = r.dimensions;
        if (campaignId) return campaignIds.has(campaignId);
        if (brandId) return brandOk(brandId);
        return access.allBrands && !scope.brandId && !scope.businessUnitId && !scope.regionId;
      }),
      crisisIncidents: !may('crisis') ? [] : db.crisisIncidents
        .filter((i) => (i.affectedBrandIds.length === 0 ? corporateOk : i.affectedBrandIds.some(brandOk)))
        .map((i) => ({ ...i, affectedBrandIds: i.affectedBrandIds.filter(brandOk) })),
    },
    knowledge: {
      ...knowledge,
      claims: may('claims') ? knowledge.claims.filter((c) => (c.brandId ? brandOk(c.brandId) : corporateOk)) : [],
      rules: may('guardrails') ? knowledge.rules.filter((r) => (r.brandId ? brandOk(r.brandId) : corporateOk)) : [],
      kpis: may('kpi-dictionary') ? knowledge.kpis : [],
      playbooks: knowledge.playbooks.filter((p) => (p.brandId ? brandOk(p.brandId) : !scopeOutsideHeldBrands(access))),
      accounts: accountRows,
      opportunities: may('accounts') ? knowledge.opportunities.filter((o) => brandOk(o.brandId) && accountIds.has(o.accountId)) : [],
      products: may('products') ? knowledge.products.filter((p) => brandOk(p.brandId)) : [],
      models: knowledge.models.filter((m) => brandOk(m.brandId)),
      personas: !may('personas') ? [] : knowledge.personas
        .map((p) => ({ ...p, brandIds: p.brandIds.filter(brandOk) }))
        .filter((p) => p.brandIds.length > 0),
      consumers: may('consumer-data') ? knowledge.consumers.filter((c) => brandOk(c.brandId)) : [],
      complaints: may('consumer-data') ? knowledge.complaints.filter((c) => brandOk(c.brandId)) : [],
    },
  };
}

/** Pass 3, FR-X2.05. A line the identity may not see reads as zero, and is never printed. */
function withoutHiddenFigures(db: SeedDB, raw: SeedDB, access: AssistantAccess): SeedDB {
  const open = new Set(raw.campaigns.filter((c) => budgetLineVisible(access, c)).map((c) => c.id));
  const performance = roleMayRead(access.role, 'performance');
  /* A budget is a business unit's. Its planned total covers money no brand holds yet,
     so anyone short of the whole enterprise sees the sum of their own lines instead. */
  const { brandId, businessUnitId, regionId } = access.scope;
  const wholeBudgets = access.allBrands && !brandId && !businessUnitId && !regionId;
  return {
    ...db,
    campaigns: db.campaigns.map((c) => (open.has(c.id) ? c : { ...c, budgetAllocation: 0 })),
    campaignActivities: db.campaignActivities.map((a) => (open.has(a.campaignId) ? a : { ...a, spendAllocated: 0 })),
    budgets: db.budgets.flatMap((b) => {
      const allocations = b.allocations.filter((a) => open.has(a.campaignId));
      if (allocations.length === 0) return [];
      if (wholeBudgets && allocations.length === b.allocations.length) return [b];
      return [{ ...b, allocations, amountPlanned: allocations.reduce((sum, a) => sum + a.amount, 0) }];
    }),
    budgetScenarios: db.budgetScenarios.filter((s) => open.has(s.campaignId)),
    metricResults: performance ? db.metricResults : [],
    kpis: performance ? db.kpis : [],
  };
}

export function assistantView(
  raw: SeedDB,
  knowledge: AssistantKnowledge,
  access: AssistantAccess,
  listed: ReadonlySet<SourceId>,
): AssistantView {
  const onList = withoutOffListSources(raw, knowledge, listed);
  const scoped = scopedToIdentity(onList.db, onList.knowledge, raw, access);
  return { db: withoutHiddenFigures(scoped.db, raw, access), healthDb: scoped.db, knowledge: scoped.knowledge };
}

export interface VisibleHealth {
  rag: CampaignHealth['rag'];
  scheduleProgress: number;
  budgetBurn: number | null;
  kpiAttainment: number | null;
  blockedActivities: number;
  reasons: string[];
  /** True when a printed reason carries a budget percentage. */
  budgetInReasons: boolean;
}

const WITHHELD_REASON = 'One reason is withheld for your role';

/**
 * The RAG stays, so the assistant agrees with the campaign page. What drove it
 * stays too unless it is a figure the identity may not see, and then it does not
 * even say which leg it was: "budget is over" is a figure of a kind.
 */
export function sanitizeHealth(health: CampaignHealth, show: { budget: boolean; kpi: boolean }): VisibleHealth {
  const hidden = (reason: string): boolean =>
    (!show.budget && reason.startsWith('Budget burn')) || (!show.kpi && reason.startsWith('KPI attainment'));
  const shown = health.reasons
    .filter((r) => !hidden(r))
    .map((r) => (!show.budget && r === 'On budget, on schedule' ? 'On schedule' : r));
  const anyHidden = health.reasons.some(hidden);
  return {
    rag: health.rag,
    scheduleProgress: health.scheduleProgress,
    budgetBurn: show.budget ? health.budgetBurn : null,
    kpiAttainment: show.kpi ? health.kpiAttainment : null,
    blockedActivities: health.blockedActivities,
    reasons: anyHidden ? [...shown, WITHHELD_REASON] : shown,
    budgetInReasons: shown.some((r) => r.startsWith('Budget burn')),
  };
}

/** Health through the view: the only way a builder reaches `healthDb`. */
export function healthThroughView(view: AssistantView, campaignId: string, show: { budget: boolean; kpi: boolean }): VisibleHealth | null {
  const health = campaignHealth(view.healthDb, campaignId);
  return health ? sanitizeHealth(health, show) : null;
}

/* ------------------------------------------------------------------ */
/* FR-X2.02 Citation                                                   */
/* ------------------------------------------------------------------ */

export const NO_SOURCE_LABEL = 'No source';
export const NO_SOURCE_HINT = 'Nothing on the source list backs this answer.';

export const hasNoSource = (answer: Pick<CopilotAnswer, 'sources'>): boolean => answer.sources.length === 0;

/* ------------------------------------------------------------------ */
/* FR-X2.03 Output review                                              */
/* ------------------------------------------------------------------ */

export type ReviewTopic = 'claims' | 'budget';

export const OUTPUT_STATUSES = ['Awaiting review', 'Approved', 'Rejected'] as const;
export type OutputStatus = (typeof OUTPUT_STATUSES)[number];

export interface OutputReview {
  id: string;
  query: string;
  output: string;
  intent: string;
  topics: ReviewTopic[];
  sourceIds: SourceId[];
  /** The brands the output draws on. Empty for an enterprise-wide output. */
  brandIds: string[];
  fingerprint: string;
  /** Stakeholder id */
  requestedBy: string;
  requestedByRole: AppRole;
  /** ISO timestamp */
  askedAt: string;
  status: OutputStatus;
  /** Stakeholder id */
  reviewerId: string;
  reviewedAt: string;
  note: string;
  copiedAt: string;
  /** AIC-005. Stakeholder id of the person the output waits on, set when it is created. */
  assigneeId?: string;
}

/** AIC-004. How an output that names no brand reads: a company-level claim or answer. */
export const COMPANY_LEVEL_LABEL = 'All brands (company level)';

/** AIC-005. An output with neither claims nor budget is the AI product owner's to review. */
export const GENERAL_REVIEWER_ROLES: readonly AppRole[] = [AI_PRODUCT_OWNER_ROLE];

/** The VP roles, in the order a tie keeps. */
const VP_ROLES: readonly AppRole[] = ['VP of Retail', 'VP of Brand', 'VP of Digital Marketing'];

type ReviewPerson = Pick<Stakeholder, 'id' | 'role' | 'brandIds'>;

const holdsAll = (p: ReviewPerson, brandIds: readonly string[]): boolean => brandIds.every((id) => p.brandIds.includes(id));

/**
 * AIC-005. Who an output waits on, decided when it is created: claims go to the
 * Legal/Compliance Reviewer (Claims Counsel); budget to the VP of the brand's function,
 * read as the asker's own VP when that VP holds the brands, else the VP of Brand
 * (**assumption**: a brand line answers to the brand function); anything else to the AI
 * Operations Lead. Of those, whoever holds the fewest brands; never the asker.
 */
export function outputReviewerFor(
  review: Pick<OutputReview, 'topics' | 'brandIds' | 'requestedBy' | 'requestedByRole'>,
  people: readonly ReviewPerson[],
): string {
  const pick = (roles: readonly string[]): string | undefined => {
    for (const role of roles) {
      const found = narrowestHolder(people.filter((p) => p.role === role && p.id !== review.requestedBy && holdsAll(p, review.brandIds)));
      if (found) return found.id;
    }
    return undefined;
  };
  if (review.topics.includes('claims')) return pick([DATA_GOVERNANCE_ROLE, 'CMO']) ?? '';
  if (review.topics.includes('budget')) {
    const ownVp = functionHeadOf(review.requestedByRole);
    const order = ownVp && VP_ROLES.includes(ownVp as AppRole) ? [ownVp, 'VP of Brand'] : ['VP of Brand'];
    return pick([...order, ...VP_ROLES, 'CMO']) ?? '';
  }
  return pick(GENERAL_REVIEWER_ROLES) ?? '';
}

/** Anything read from the claim library or the budget ledger needs a person. */
export function reviewTopics(sources: readonly SourceId[]): ReviewTopic[] {
  return [
    ...(sources.includes('claims') ? (['claims'] as const) : []),
    ...(sources.includes('budget') ? (['budget'] as const) : []),
  ];
}

export const topicLabel = (topic: ReviewTopic): string => (topic === 'claims' ? 'Claims' : 'Budget');

/** Stable across renders and sessions, so an approval follows the text it approved. */
export function outputFingerprint(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 33 + text.charCodeAt(i)) % 4294967296;
  return `${hash.toString(36)}-${text.length}`;
}

export function reviewDraft(
  query: string,
  answer: CopilotAnswer,
  access: AssistantAccess,
  nowIso: string = DEMO_NOW_ISO,
  people: readonly ReviewPerson[] = [],
): Omit<OutputReview, 'id'> {
  const draft: Omit<OutputReview, 'id'> = {
    query,
    output: answer.answer,
    intent: answer.intent,
    topics: reviewTopics(answer.sources),
    sourceIds: answer.sources,
    brandIds: answer.brandIds,
    fingerprint: outputFingerprint(answer.answer),
    requestedBy: access.stakeholderId,
    requestedByRole: access.role,
    askedAt: nowIso,
    status: 'Awaiting review',
    reviewerId: '',
    reviewedAt: '',
    note: '',
    copiedAt: '',
  };
  return { ...draft, assigneeId: outputReviewerFor(draft, people) };
}

/** A changed answer is a new output: the old approval does not carry over. */
export function findReview(
  reviews: readonly OutputReview[],
  answer: Pick<CopilotAnswer, 'answer'>,
  stakeholderId: string,
): OutputReview | undefined {
  const fingerprint = outputFingerprint(answer.answer);
  return reviews.find((r) => r.fingerprint === fingerprint && r.requestedBy === stakeholderId);
}

export interface CopyState {
  allowed: boolean;
  /** Why not, or the state of a reviewed output. Empty when no review applies. */
  reason: string;
}

/**
 * AIC-007. A refusal, or any answer no source backs, is never offered for an asset:
 * the panel shows no "Copy into asset" for it.
 */
export const offersCopy = (answer: Pick<CopilotAnswer, 'sources'>): boolean => !hasNoSource(answer);

/** FR-X2.03 acceptance. The panel button and the copy handler both ask here. */
export function copyState(answer: Pick<CopilotAnswer, 'sources'>, review: OutputReview | undefined): CopyState {
  if (!offersCopy(answer)) return { allowed: false, reason: '' };
  const topics = reviewTopics(answer.sources);
  if (topics.length === 0) return { allowed: true, reason: '' };
  const subject = topics.map(topicLabel).join(' and ').toLowerCase();
  if (!review) return { allowed: false, reason: `This output touches ${subject}, so it needs a review before use.` };
  if (review.status === 'Approved') return { allowed: true, reason: 'Reviewed. You can copy it into an asset.' };
  if (review.status === 'Rejected') return { allowed: false, reason: `Rejected by the reviewer: ${review.note}` };
  return { allowed: false, reason: `Awaiting review. This output touches ${subject}, so it cannot go into an asset yet.` };
}

/**
 * AIC-004. A role the page names as a reviewer of a topic reads that topic in the queue,
 * so the VPs can decide the claim outputs they are named for.
 */
const mayReadTopic = (role: AppRole, topic: ReviewTopic): boolean =>
  roleMayRead(role, topic) || (topic === 'claims' ? CLAIM_REVIEWER_ROLES : BUDGET_REVIEWER_ROLES).includes(role);

const topicsReadable = (review: Pick<OutputReview, 'topics'>, access: AssistantAccess): boolean =>
  review.topics.every((t) => mayReadTopic(access.role, t));

/** Masked in the queue exactly as it would be in an answer. A company-level output names no brand. */
export function canReadOutput(review: Pick<OutputReview, 'topics' | 'brandIds'>, access: AssistantAccess): boolean {
  return topicsReadable(review, access) && review.brandIds.every((id) => holdsBrand(access, id));
}

export const outputTextFor = (review: OutputReview, access: AssistantAccess): string =>
  canReadOutput(review, access) ? review.output : MASKED_LABEL;

/** Why this identity cannot decide this output, or null when it can. */
export function reviewBlocker(review: OutputReview, access: AssistantAccess): string | null {
  if (review.status !== 'Awaiting review') return 'This output is already decided.';
  if (review.topics.includes('budget') && !BUDGET_REVIEWER_ROLES.includes(access.role)) {
    return `A budget output needs the ${BUDGET_REVIEWER_ROLES.join(' or ')}.`;
  }
  if (review.topics.includes('claims') && !CLAIM_REVIEWER_ROLES.includes(access.role)) {
    return `A claim output needs the ${CLAIM_REVIEWER_ROLES.join(' or ')}.`;
  }
  if (review.topics.length === 0 && !GENERAL_REVIEWER_ROLES.includes(access.role)) {
    return `An output with neither claims nor budget needs the ${AI_PRODUCT_OWNER_TITLE}.`;
  }
  /* AIC-004: "outside your brands" only when a brand truly is outside them. */
  if (!topicsReadable(review, access)) return 'Your role cannot read what this output draws on.';
  if (!canReadOutput(review, access)) return 'This output is outside your brands.';
  if (review.requestedBy === access.stakeholderId) return 'You asked for this output, so another reviewer decides it.';
  return null;
}

/** XC-001: `event` names the output review row; the person who asked is told (`outputDecisionNotice`). */
export function decideOutput(
  review: OutputReview,
  decision: 'Approved' | 'Rejected',
  note: string,
  access: AssistantAccess,
  nowIso: string = DEMO_NOW_ISO,
): { patch?: Partial<OutputReview>; error: string | null; event?: DecisionEvent } {
  const blocked = reviewBlocker(review, access);
  if (blocked) return { error: blocked };
  if (decision === 'Rejected' && note.trim() === '') return { error: 'Say what is wrong with this output.' };
  return {
    patch: { status: decision, reviewerId: access.stakeholderId, reviewedAt: nowIso, note: note.trim() },
    error: null,
    event: { notice: AI_OUTPUT_NOTICE_PREFIX, kind: 'decided', subjectId: review.id, actorId: access.stakeholderId, outcome: decision },
  };
}

export const reviewInScope = (row: { brandIds: readonly string[] }, scope: AssistantScope): boolean =>
  !scope.brandId || row.brandIds.length === 0 || row.brandIds.includes(scope.brandId);

/* ------------------------------------------------------------------ */
/* FR-X2.04 Confidence flag                                            */
/* ------------------------------------------------------------------ */

export const CHECK_SOURCE_PROMPT = 'Low confidence. Check the source before you use this answer.';
export const CHECK_RECORD_PROMPT = 'Low confidence, and no source backs it. Check the record itself before you use this answer.';

/** AIC-008. "Read" names its reader on the row; "Read by owner" is how older rows were stored. */
export const FLAG_STATUSES = ['Logged', 'Read'] as const;
export type FlagStatus = (typeof FLAG_STATUSES)[number] | 'Read by owner';

/** AIC-006. A flag nobody has read yet. */
export const isUnreadFlag = (flag: Pick<FlaggedAnswer, 'status'>): boolean => flag.status === 'Logged';

/** AIC-008. The filter and badge value: an older "Read by owner" row reads "Read". */
export const flagStatusOf = (flag: Pick<FlaggedAnswer, 'status'>): (typeof FLAG_STATUSES)[number] =>
  isUnreadFlag(flag) ? 'Logged' : 'Read';

/** AIC-008. "Read by AI Operations Lead, Meridian, Oct 31, 2026", or "Logged". */
export function flagStatusLine(flag: Pick<FlaggedAnswer, 'status' | 'readBy' | 'readAt'>, personName: (id: string) => string): string {
  if (isUnreadFlag(flag)) return 'Logged';
  const who = flag.readBy ? personName(flag.readBy) : '';
  const when = flag.readAt ? fmtDate(flag.readAt.slice(0, 10)) : '';
  return ['Read by', [who, when].filter(Boolean).join(', ')].filter(Boolean).join(' ') || 'Read';
}

export const isFlagged = (answer: Pick<CopilotAnswer, 'confidence'>): boolean => answer.confidence === 'low';

export const flagPrompt = (answer: Pick<CopilotAnswer, 'sources'>): string =>
  hasNoSource(answer) ? CHECK_RECORD_PROMPT : CHECK_SOURCE_PROMPT;

export interface FlaggedAnswer {
  id: string;
  query: string;
  excerpt: string;
  intent: string;
  reason: string;
  sourceIds: SourceId[];
  brandIds: string[];
  fingerprint: string;
  /** Stakeholder id */
  askedBy: string;
  askedByRole: AppRole;
  /** ISO timestamp */
  loggedAt: string;
  ownerRole: AppRole;
  status: FlagStatus;
  /** Stakeholder id */
  readBy: string;
  readAt: string;
  ownerNote: string;
}

const EXCERPT_LENGTH = 160;

/** A restricted output stays in the queue. The log never holds a second copy of it. */
export function flagExcerpt(answer: Pick<CopilotAnswer, 'answer' | 'sources'>): string {
  if (reviewTopics(answer.sources).length > 0) return 'Held in the output review queue.';
  const first = answer.answer.split('\n')[0];
  return first.length > EXCERPT_LENGTH ? `${first.slice(0, EXCERPT_LENGTH)}…` : first;
}

export function flagDraft(query: string, answer: CopilotAnswer, access: AssistantAccess, nowIso: string = DEMO_NOW_ISO): Omit<FlaggedAnswer, 'id'> {
  return {
    query,
    excerpt: flagExcerpt(answer),
    intent: answer.intent,
    reason: hasNoSource(answer) ? 'No source behind the answer' : 'Weak match in the source',
    sourceIds: answer.sources,
    brandIds: answer.brandIds,
    fingerprint: outputFingerprint(`${query}\n${answer.answer}`),
    askedBy: access.stakeholderId,
    askedByRole: access.role,
    loggedAt: nowIso,
    ownerRole: MODEL_OWNER_ROLE,
    status: 'Logged',
    readBy: '',
    readAt: '',
    ownerNote: '',
  };
}

/** One entry per question and answer, however many times it is asked. */
export function findFlag(flags: readonly FlaggedAnswer[], query: string, answer: Pick<CopilotAnswer, 'answer'>, stakeholderId: string): FlaggedAnswer | undefined {
  const fingerprint = outputFingerprint(`${query}\n${answer.answer}`);
  return flags.find((f) => f.fingerprint === fingerprint && f.askedBy === stakeholderId);
}

export function readFlag(flag: FlaggedAnswer, role: AppRole, actorId: string, note: string, nowIso: string = DEMO_NOW_ISO): { patch?: Partial<FlaggedAnswer>; error: string | null } {
  if (!canTriageFlags(role)) return { error: `Only the ${AI_PRODUCT_OWNER_TITLE} can close a flag.` };
  if (!isUnreadFlag(flag)) return { error: 'This flag is already read.' };
  return { patch: { status: 'Read', readBy: actorId, readAt: nowIso, ownerNote: note.trim() }, error: null };
}

/* ------------------------------------------------------------------ */
/* Page reads                                                          */
/* ------------------------------------------------------------------ */

/** Our words on the shared taxonomy: amber is waiting on a person (STATE_TAXONOMY.md). */
const BADGE_STATUS: Readonly<Record<SourceStatus | OutputStatus | FlagStatus, string>> = {
  'On list': 'Approved',
  'Awaiting approval': 'In review',
  'Off list': 'Draft',
  'Awaiting review': 'In review',
  Approved: 'Approved',
  Rejected: 'Rejected',
  Logged: 'In review',
  Read: 'Completed',
  'Read by owner': 'Completed',
};

export const badgeStatus = (status: SourceStatus | OutputStatus | FlagStatus): string => BADGE_STATUS[status];

export function aiContextTiles(input: {
  sources: readonly ContextSource[];
  reviews: readonly OutputReview[];
  flags: readonly FlaggedAnswer[];
}): GovernedTileView[] {
  const { sources, reviews, flags } = input;
  const base = {
    trend: null,
    confidence: 'Modelled',
    periodLabel: `As of ${fmtDate(TODAY)}`,
    lastRefreshAt: DEMO_NOW_ISO,
    stale: false,
    status: 'No target',
    sourceLabel: 'Seeded and session records',
  } as const;
  return [
    {
      ...base,
      name: 'Sources on the list',
      definition: 'Sources the assistant may read. A source not on this list is never retrieved.',
      unitLabel: 'of the catalogue',
      valueText: `${allowedSourceIds(sources).length} of ${sources.length}`,
    },
    {
      ...base,
      name: 'Awaiting approval',
      definition: 'Sources the AI product owner has asked for and data governance has not decided.',
      unitLabel: 'sources',
      valueText: String(sources.filter((s) => s.status === 'Awaiting approval').length),
    },
    {
      ...base,
      name: 'Outputs awaiting review',
      definition: 'Assistant outputs touching claims or budget that a person has not decided. None can go into an asset yet.',
      unitLabel: 'outputs',
      valueText: String(reviews.filter((r) => r.status === 'Awaiting review').length),
    },
    {
      ...base,
      name: 'Flags to read',
      definition: 'Low-confidence answers logged for the model owner and not yet read.',
      unitLabel: 'answers',
      valueText: String(flags.filter(isUnreadFlag).length),
    },
  ];
}

export interface AccessRow {
  id: AppRole;
  person: string;
  brands: string;
  budgetLines: number;
  readable: number;
  withheld: string;
  restricted: boolean;
}

/** FR-X2.05 on one screen. Counts and names only: it shows no figure to anyone. */
export function accessMatrix(db: SeedDB, sources: readonly Pick<ContextSource, 'id' | 'status'>[]): AccessRow[] {
  const listed = allowedSourceIds(sources);
  return APP_ROLES.map((role) => {
    const access = assistantAccess(db, role);
    const open = listed.filter((id) => roleMayRead(role, id));
    return {
      id: role,
      person: db.stakeholders.find((s) => s.id === access.stakeholderId)?.name ?? 'No holder',
      brands: access.allBrands ? 'All brands' : db.brands.filter((b) => holdsBrand(access, b.id)).map((b) => b.name).join(', ') || 'None',
      budgetLines: db.campaigns.filter((c) => budgetLineVisible(access, c)).length,
      readable: open.length,
      withheld: listed.filter((id) => !open.includes(id)).map(sourceName).join(', ') || 'Nothing on the list',
      restricted: access.restrictedVisible,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface AiContextSeed {
  sources: ContextSource[];
  reviews: OutputReview[];
  flags: FlaggedAnswer[];
}

const idOf = (prefix: string, n: number): string => `${prefix}-${String(n).padStart(3, '0')}`;
const holderOf = (db: SeedDB, role: AppRole): Stakeholder | undefined => db.stakeholders.find((s) => s.role === role);

function buildSources(db: SeedDB): ContextSource[] {
  const admin = holderOf(db, AI_PRODUCT_OWNER_ROLE)?.id ?? '';
  const legal = holderOf(db, DATA_GOVERNANCE_ROLE)?.id ?? '';
  return SOURCE_CATALOGUE.map(({ id }) => {
    if (id === 'consumer-data') {
      return { id, status: 'Awaiting approval', requestedBy: admin, decidedBy: '', decidedOn: '', note: 'Asked for so answers can size a B2C audience. Counts only.' };
    }
    if (id === 'personas') {
      return { id, status: 'Off list', requestedBy: admin, decidedBy: legal, decidedOn: TODAY, note: 'Held back until persona masking is confirmed for every role.' };
    }
    return { id, status: 'On list', requestedBy: admin, decidedBy: legal, decidedOn: TODAY, note: '' };
  });
}

function buildReviews(pack: DemoPackId, db: SeedDB): OutputReview[] {
  const writer = holderOf(db, 'Content Manager');
  const planner = holderOf(db, 'Campaign Manager');
  const legal = holderOf(db, DATA_GOVERNANCE_ROLE)?.id ?? '';
  const people = routablePeople(pack);
  const brandOf = (id: string) => db.brands.find((b) => b.id === id);
  /* AIC-004: a claim with no brand of the company's is a company-level claim, not "Enterprise". */
  const all = getBrandMarketSeed(pack).claims.filter((c) => isSelectableClaim(c));
  const brandLevel = all.filter((c) => Boolean(brandOf(c.brandId)));
  const companyLevel = all.filter((c) => !brandOf(c.brandId));
  /* The waiting row is a brand's claim, so the reviewers named for it can decide it. */
  const claims = [brandLevel[0], companyLevel[0] ?? brandLevel[1], brandLevel[companyLevel[0] ? 1 : 2]].filter((c): c is Claim => Boolean(c));

  const claimRow = (claim: Claim, status: OutputStatus, note: string): Omit<OutputReview, 'id'> => {
    const brand = brandOf(claim.brandId);
    const output = `${brand ? brand.name : 'Every brand'} can say: "${claim.wording}" Valid to ${fmtDate(claim.expiresOn)}.`;
    return {
      query: brand ? `What can we claim for ${brand.name}?` : 'What can we claim at company level?',
      output,
      intent: 'claims-lookup',
      topics: ['claims'],
      sourceIds: ['claims'],
      brandIds: brand ? [brand.id] : [],
      fingerprint: outputFingerprint(output),
      requestedBy: writer?.id ?? '',
      requestedByRole: 'Content Manager',
      askedAt: `${TODAY}T09:00:00Z`,
      status,
      reviewerId: status === 'Awaiting review' ? '' : legal,
      reviewedAt: status === 'Awaiting review' ? '' : `${TODAY}T11:30:00Z`,
      note,
      copiedAt: '',
    };
  };

  const line = db.campaigns.find((c) => c.budgetAllocation > 0 && (planner?.brandIds ?? []).includes(c.brandId));
  const budgetRows: Omit<OutputReview, 'id'>[] = line
    ? [(() => {
        const output = `${line.name} is allocated ${fmtCurrency(line.budgetAllocation)}.`;
        return {
          query: `What is allocated to ${line.name}?`,
          output,
          intent: 'budget-roi',
          topics: ['budget'] as ReviewTopic[],
          sourceIds: ['budget', 'campaigns'] as SourceId[],
          brandIds: [line.brandId],
          fingerprint: outputFingerprint(output),
          requestedBy: planner?.id ?? '',
          requestedByRole: 'Campaign Manager' as AppRole,
          askedAt: `${TODAY}T10:15:00Z`,
          status: 'Awaiting review' as OutputStatus,
          reviewerId: '',
          reviewedAt: '',
          note: '',
          copiedAt: '',
        };
      })()]
    : [];

  return [
    ...claims.slice(0, 1).map((c) => claimRow(c, 'Awaiting review', '')),
    ...budgetRows,
    ...claims.slice(1, 2).map((c) => claimRow(c, 'Approved', 'Wording matches the approved claim.')),
    ...claims.slice(2, 3).map((c) => claimRow(c, 'Rejected', 'Market not covered by the proof.')),
  ].map((row, index) => ({ ...row, assigneeId: outputReviewerFor(row, people), id: idOf('AOR', index + 1) }));
}

function buildFlags(pack: DemoPackId, db: SeedDB): FlaggedAnswer[] {
  const asker = (role: AppRole): { askedBy: string; askedByRole: AppRole } => ({ askedBy: holderOf(db, role)?.id ?? '', askedByRole: role });
  /* AIC-006: the model owner (the AI Operations Lead) read the seeded flag. */
  const owner = routablePeople(pack).find((s) => s.role === MODEL_OWNER_ROLE)?.id ?? '';
  const shared = {
    brandIds: [] as string[],
    loggedAt: `${TODAY}T08:40:00Z`,
    ownerRole: MODEL_OWNER_ROLE,
    status: 'Logged' as FlagStatus,
    readBy: '',
    readAt: '',
    ownerNote: '',
  };
  const rows: Omit<FlaggedAnswer, 'id'>[] = [
    {
      ...shared,
      ...asker('Content Manager'),
      query: 'How many people opened the last newsletter?',
      excerpt: 'I could not match that to anything I can answer from this workspace\'s data, and I will not invent an answer.',
      intent: 'capabilities',
      reason: 'No source behind the answer',
      sourceIds: [],
      fingerprint: outputFingerprint('seed-flag-1'),
    },
    {
      ...shared,
      ...asker('Brand Manager'),
      query: 'What is the definition of brand lift?',
      excerpt: 'No KPI in the dictionary matches that exactly. The closest entries are listed.',
      intent: 'kpi-definition',
      reason: 'Weak match in the source',
      sourceIds: ['kpi-dictionary'],
      fingerprint: outputFingerprint('seed-flag-2'),
    },
    {
      ...shared,
      ...asker('Campaign Manager'),
      query: 'Which personas buy from us?',
      excerpt: 'Persona cards are not on the assistant\'s source list, so nothing was read from them.',
      intent: 'portfolio-context',
      reason: 'No source behind the answer',
      sourceIds: [],
      fingerprint: outputFingerprint('seed-flag-3'),
      status: 'Read',
      readBy: owner,
      readAt: `${TODAY}T12:05:00Z`,
      ownerNote: 'Listing waits on the persona masking check.',
    },
  ];
  return rows.map((row, index) => ({ ...row, id: idOf('AFL', index + 1) }));
}

const seedCache = new Map<DemoPackId, AiContextSeed>();

export function getAiContextSeed(pack: DemoPackId = activeDemoPackId()): AiContextSeed {
  const cached = seedCache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const built: AiContextSeed = {
    sources: buildSources(db),
    reviews: buildReviews(pack, db),
    flags: buildFlags(pack, db),
  };
  seedCache.set(pack, built);
  return built;
}
