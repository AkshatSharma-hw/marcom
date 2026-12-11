/**
 * M2.3 Targeting and Account-Based Marketing, plus the parts of SC-02 accounts
 * need: an account is an organisation with a parent-child hierarchy, sites and
 * contacts. This module is B2B only: accounts sit on brands that pass
 * `showsAccounts`, and a B2C brand in scope shows none of them (SC-01).
 *
 * Seed builders and every rule behind the page live here as pure functions, so
 * each acceptance check can be proved without mounting anything. Pipeline and
 * audience sync are simulated: no Salesforce or CDP connector exists, so both
 * write local records and the page labels them as simulated.
 *
 * Determinism: `stableFraction` hashes record keys and dates count from the
 * demo clock, so a pack always seeds the same records.
 */

import { usdPerUnit } from '@/lib/money';
import { convertsForDisplay, fmtMoneyIn, heldToShown, shownCurrency } from '@/lib/money';
import { getPackDB } from '@/data/seed';
import { TRADE_ACCOUNTS as CPG_TRADE_ACCOUNTS } from '@/data/seed/packs/cpg/tradeAccounts';
import { TODAY } from '@/data/selectors/campaignSelectors';
import type { AppRole, AuditRecord, Campaign, Notification, SeedDB, Stakeholder } from '@/data/types';
import { activeDemoPackId, type DemoPackId, namesNoIndividuals } from '@/lib/demoPack';
import { fmtDate, fmtDateShort } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { withOrgRights } from '@/lib/orgRoles';
import { isOrgRole } from '@/lib/orgRoles';
import { canSeeNav } from '@/lib/rbac';
import { OWN_DECISION_REFUSAL, narrowestHolder, stepDecisionRefusal, stepWaitingLine, type RoutedStep } from './orgApproval';
import {
  businessModelOf,
  channelsForBrand,
  getEnterpriseDB,
  showsAccounts,
  type ChannelProfile,
  type EnterpriseDB,
} from './index';
import { stableFraction } from './strategy';
import { brandLabel } from '@/data/enterprise/accessUsers';
import { canSeePii } from '@/data/enterprise/customerData';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export const ACCOUNT_TIERS = ['Tier 1', 'Tier 2', 'Tier 3'] as const;
export type AccountTier = (typeof ACCOUNT_TIERS)[number];

/** FR-2.3.02, in card order. */
export const BUYING_ROLES = [
  'Economic buyer',
  'Champion',
  'Technical evaluator',
  'End user',
] as const;
export type BuyingRole = (typeof BUYING_ROLES)[number];

export type EngagementStatus = 'Engaged' | 'Warming' | 'Not engaged';

export interface AccountSite {
  id: string;
  name: string;
  city: string;
  country: string;
  kind: 'Headquarters' | 'Regional office' | 'Operations site';
}

/** SC-02. Shared across brands where `brandIds` holds more than one. */
export interface Account {
  id: string;
  name: string;
  industry: string;
  employees: number;
  fitScore: number;
  intentScore: number;
  /** Six weekly readings, oldest first; the last equals `intentScore`. */
  intentTrend: number[];
  tier: AccountTier;
  ownerStakeholderId: string;
  /** ISO date of the newest touch. */
  lastActivity: string;
  brandIds: string[];
  businessUnitId: string;
  regionId: string;
  parentAccountId?: string;
  sites: AccountSite[];
}

export interface AccountContact {
  id: string;
  accountId: string;
  name: string;
  title: string;
  email: string;
  /** Null for a contact who is not on the buying committee. */
  buyingRole: BuyingRole | null;
  /** The persona record this buying role maps to. */
  personaId?: string;
  engagement: EngagementStatus;
  /** ISO date; null until the first touch. */
  lastTouch: string | null;
}

export interface PlanMilestone {
  id: string;
  title: string;
  /** ISO date */
  dueDate: string;
  /** ISO date; null while open. */
  completedOn: string | null;
}

export interface AccountPlan {
  id: string;
  accountId: string;
  objective: string;
  ownerStakeholderId: string;
  /** AccountContact ids. */
  targetStakeholderIds: string[];
  milestones: PlanMilestone[];
  /** ISO date */
  lastReviewedOn: string;
}

export const PLAY_KINDS = ['Ads', 'Email', 'Event invitation', 'Sales outreach'] as const;
export type PlayKind = (typeof PLAY_KINDS)[number];

/**
 * ACC-002. Who decides a task of a paid play: the brand's Brand Manager approves the ad
 * creative, then Claims Counsel clears its claims. Absent, the task is the play owner's.
 */
export type PlayApprover = 'brand' | 'legal';

export interface PlayTaskTemplate {
  title: string;
  dueInDays: number;
  approver?: PlayApprover;
}

export interface Play {
  id: string;
  name: string;
  kind: PlayKind;
  description: string;
  /** Channel kinds the account audience syncs to, resolved per brand. */
  destinationKinds: string[];
  taskTemplates: PlayTaskTemplate[];
}

export interface PlayAssignment {
  id: string;
  accountId: string;
  playId: string;
  /** SC scenario: a shared account carries each brand's own plays. */
  brandId: string;
  ownerStakeholderId: string;
  /** ISO date */
  assignedOn: string;
  status: 'Active' | 'Removed';
  removedOn?: string;
  /** XC-004. Why it was removed, and by whom. */
  removedReason?: string;
  removedBy?: string;
  /** ACC-002. Who started it, so they never approve its creative. */
  startedBy?: string;
  /** ACC-002. The budget line of a paid play, held in USD. */
  budgetUsd?: number;
  /** XC-004. The starter's note from the confirm of a paid play. */
  startNote?: string;
}

export interface PlayTask {
  id: string;
  accountId: string;
  assignmentId: string;
  ownerStakeholderId: string;
  title: string;
  /** ISO date */
  dueDate: string;
  status: 'Open' | 'Done' | 'Cancelled';
  /** ACC-002. 1 is the Brand Manager's creative approval, 2 the Claims Counsel's after it. */
  approvalStep?: 1 | 2;
  /** ISO date the owner completed it. */
  doneOn?: string;
  note?: string;
}

export type SyncStatus = 'Syncing' | 'Stopping' | 'Stopped';

/** One simulated audience push to one destination channel. */
export interface AudienceSync {
  id: string;
  accountId: string;
  assignmentId: string;
  brandId: string;
  /** ChannelProfile id. */
  destinationId: string;
  destinationName: string;
  status: SyncStatus;
  members: number;
  cyclesRun: number;
  /** ISO timestamp */
  startedAt: string;
  /** ISO timestamp; null until the first cycle has run. */
  lastSyncAt: string | null;
  stoppedAt?: string;
}

export const OPEN_STAGES = ['Discovery', 'Qualification', 'Proposal', 'Negotiation'] as const;
export const OPPORTUNITY_STAGES = [...OPEN_STAGES, 'Closed won', 'Closed lost'] as const;
export type OpportunityStage = (typeof OPPORTUNITY_STAGES)[number];
export type OpportunityStatus = 'Open' | 'Won' | 'Lost';

export interface Opportunity {
  id: string;
  accountId: string;
  brandId: string;
  name: string;
  stage: OpportunityStage;
  /** In `currency`, the brand's reporting currency. */
  value: number;
  currency: string;
  /** ISO date */
  closeDate: string;
  /** Simulated Salesforce record reference. */
  crmRef: string;
}

export const TOUCH_CHANNELS = ['email', 'social', 'web', 'event', 'sales'] as const;
export type TouchChannel = (typeof TOUCH_CHANNELS)[number];

export const TOUCH_CHANNEL_LABELS: Record<TouchChannel, string> = {
  email: 'Email',
  social: 'Paid social',
  web: 'Web',
  event: 'Event',
  sales: 'Sales outreach',
};

export interface AccountTouch {
  id: string;
  accountId: string;
  brandId: string;
  channel: TouchChannel;
  /** ISO date */
  date: string;
  summary: string;
  campaignId?: string;
  contactId: string | null;
  buyingRole: BuyingRole | null;
  /** ACC-003. A customer meeting the account owner logged, and who logged it. */
  kind?: 'meeting';
  loggedBy?: string;
  nextStep?: string;
}

/* ACC-001. A company that sells through retailers works trade accounts, not B2B buyers. */

export type ListingStatus = 'Listed' | 'Proposed' | 'Not listed';

export interface TradeListing {
  sku: string;
  product: string;
  status: ListingStatus;
}

/** "Sell-in and trade terms": the contract, and planned against agreed volume and spend. */
export interface TradeTerms {
  contractRef: string;
  kind: string;
  /** ISO date */
  expiry: string;
  status: string;
  /** Held in USD; null where the account trades on its parent's terms. */
  annualValueUsd: number | null;
  /** The period the planned and agreed figures cover. */
  period: string;
  plannedUnits: number;
  /** Null until agreed with the customer. */
  agreedUnits: number | null;
  plannedSpendUsd: number;
  agreedSpendUsd: number | null;
}

export interface TradePromotion {
  id: string;
  mechanic: string;
  /** ISO dates */
  start: string;
  end: string;
  status: 'Proposed' | 'Agreed' | 'Run';
  plannedSpendUsd: number;
  actualSpendUsd: number | null;
  upliftPct: number | null;
}

export interface TradeOrder {
  /** YYYY-MM */
  period: string;
  units: number;
  valueUsd: number;
}

/** One trade account as a pack writes it, keyed by account name. */
export interface TradeAccountRow {
  accountName: string;
  /** The retailer or distributor record in the company's data. */
  partnerRef: string;
  channel: string;
  distributor: boolean;
  numericDistributionPct: number;
  listings: TradeListing[];
  terms: TradeTerms;
  promotions: TradePromotion[];
  orders: TradeOrder[];
}

export interface TradeAccountFacts extends Omit<TradeAccountRow, 'accountName'> {
  accountId: string;
}

export interface AccountsSeed {
  accounts: Account[];
  contacts: AccountContact[];
  plans: AccountPlan[];
  playLibrary: Play[];
  assignments: PlayAssignment[];
  tasks: PlayTask[];
  syncs: AudienceSync[];
  opportunities: Opportunity[];
  touches: AccountTouch[];
  /** Buying role to persona id (SC scenario: roles map to persona records). */
  personaByRole: Partial<Record<BuyingRole, string>>;
  /** ACC-001. Trade facts per account; empty for a company that sells B2B. */
  trade: TradeAccountFacts[];
}

/** A row-level change, so the page can write it through `updateIn`. */
export interface RecordPatch<T> {
  id: string;
  patch: Partial<T>;
}

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

/** FR-2.3.06. Points gained over the six-week window that count as rising. */
export const RISING_INTENT_POINTS = 10;

/** FR-2.3.03. "Reviewed monthly." */
export const PLAN_REVIEW_DAYS = 30;

/** FR-2.3.04. How often the simulated audience sync runs. */
export const SYNC_CYCLE_MINUTES = 15;

export const PIPELINE_SOURCE = 'Salesforce (simulated)';

/** When the simulated Salesforce feed last ran. */
export const PIPELINE_LAST_SYNC = `${TODAY}T06:00:00Z`;

/** XC-006: the one rate, in src/lib/money.ts. */


const DAY_MS = 86_400_000;

/** ISO date `days` after `iso`. */
export function addDays(iso: string, days: number): string {
  const ms = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) + days * DAY_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

/** Next ids after the highest one in `existing`, for writes made in one tick. */
export function nextRecordIds(
  existing: ReadonlyArray<{ id: string }>,
  prefix: string,
  count: number,
): string[] {
  const highest = existing.reduce((max, row) => {
    const match = row.id.startsWith(prefix) ? row.id.slice(prefix.length).match(/^\d+$/) : null;
    return match ? Math.max(max, Number(match[0])) : max;
  }, 0);
  return Array.from(
    { length: count },
    (_, index) => `${prefix}${String(highest + index + 1).padStart(3, '0')}`,
  );
}

export function applyPatches<T extends { id: string }>(
  rows: T[],
  patches: RecordPatch<T>[],
): T[] {
  return rows.map((row) => {
    const change = patches.find((p) => p.id === row.id);
    return change ? { ...row, ...change.patch } : row;
  });
}

/* ------------------------------------------------------------------ */
/* SC-01 scope                                                         */
/* ------------------------------------------------------------------ */

export type AccountScopeMode = 'all' | 'accounts' | 'mixed' | 'individuals';

export function accountScopeMode(
  brandId: string | undefined,
  edb: EnterpriseDB = getEnterpriseDB(),
): AccountScopeMode {
  if (!brandId) return 'all';
  const model = businessModelOf(brandId, edb);
  if (!showsAccounts(model)) return 'individuals';
  return model === 'mixed' ? 'mixed' : 'accounts';
}

export interface AccountScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

/** A B2C brand in scope shows no account, whatever else is selected. */
export function accountsInScope(
  accounts: Account[],
  scope: AccountScope,
  edb: EnterpriseDB = getEnterpriseDB(),
): Account[] {
  if (accountScopeMode(scope.brandId, edb) === 'individuals') return [];
  return accounts.filter(
    (a) =>
      (!scope.brandId || a.brandIds.includes(scope.brandId)) &&
      (!scope.businessUnitId || a.businessUnitId === scope.businessUnitId) &&
      (!scope.regionId || a.regionId === scope.regionId),
  );
}

/** SC-01 acceptance check: what a B2C brand shows in place of accounts. */
export function individualsEmptyState(brandName: string): { title: string; hint: string } {
  return {
    title: `${brandName} has no accounts`,
    hint: `${brandName} is a B2C brand, so high-value individuals use audience tiers instead of accounts and buying committees.`,
  };
}

/** SC-01: a mixed brand shows both record types, with a label. */
export function mixedBrandLabel(brandName: string): string {
  return `${brandName} is a mixed brand: accounts show here, individuals and households show in Audiences.`;
}

/* ------------------------------------------------------------------ */
/* ACC-001 per-pack flavour: B2B accounts or trade accounts            */
/* ------------------------------------------------------------------ */

/**
 * `b2b` is account-based marketing: fit, intent, a buying committee and pipeline.
 * `trade` is a consumer-goods company's retailer and distributor accounts: listings,
 * distribution, trade terms, promotions and sell-in. Each pack says which it runs.
 */
export type AccountsFlavour = 'b2b' | 'trade';

export function accountsFlavour(pack: DemoPackId = activeDemoPackId()): AccountsFlavour {
  return PACK_LANGUAGE[pack].flavour ?? 'b2b';
}

/** The words the page uses for one flavour. */
export interface AccountsWords {
  committeeTab: string;
  committeeHeading: string;
  /** Card and filter label for each contact role. */
  roles: Record<BuyingRole, string>;
  /** A contact who holds none of the four roles. */
  otherRole: string;
  /** Card order. */
  roleOrder: readonly BuyingRole[];
  planTab: string;
  plansAreFor: string;
  joins: (accountName: string) => string;
  addSubmit: string;
  emptyScopeHint: (scopeText: string) => string;
  playsHint: string;
  playKinds: Record<PlayKind, string>;
  searchPlaceholder: string;
}

const B2B_WORDS: AccountsWords = {
  committeeTab: 'Buying committee',
  committeeHeading: 'Committee roles',
  roles: { 'Economic buyer': 'Economic buyer', Champion: 'Champion', 'Technical evaluator': 'Technical evaluator', 'End user': 'End user' },
  otherRole: 'Not on committee',
  roleOrder: BUYING_ROLES,
  planTab: 'Account plan',
  plansAreFor: 'Account plans are for tier one accounts',
  joins: (accountName) => `The contact joins the buying committee at ${accountName}.`,
  addSubmit: 'Add to committee',
  emptyScopeHint: (scopeText) => `This list holds target organisations for B2B brands, and none matches ${scopeText}.`,
  playsHint: 'Plays reach the buying committee through ads, email, events and sales outreach.',
  playKinds: { Ads: 'Ads', Email: 'Email', 'Event invitation': 'Event invitation', 'Sales outreach': 'Sales outreach' },
  searchPlaceholder: 'Search account or industry',
};

/** XC-B2B: buying committee becomes customer contacts, joint success plan the joint business plan. */
const TRADE_WORDS: AccountsWords = {
  committeeTab: 'Customer contacts',
  committeeHeading: 'Contact roles',
  roles: {
    'Economic buyer': 'Category head',
    Champion: 'Category buyer',
    'Technical evaluator': 'Replenishment manager',
    'End user': 'Store operations',
  },
  otherRole: 'Trade finance',
  roleOrder: ['Champion', 'Economic buyer', 'Technical evaluator', 'End user'],
  planTab: 'Joint business plan',
  plansAreFor: 'Joint business plans are for tier one accounts',
  joins: (accountName) => `The contact joins the customer contacts at ${accountName}.`,
  addSubmit: 'Add contact',
  emptyScopeHint: (scopeText) => `This list holds the retailer and distributor accounts, and none matches ${scopeText}.`,
  playsHint: "Plays reach the account's customer contacts and shoppers through ads, email, events and account team visits.",
  playKinds: { Ads: 'Ads', Email: 'Email', 'Event invitation': 'Event invitation', 'Sales outreach': 'Account team visits' },
  searchPlaceholder: 'Search account or channel',
};

export function accountsWords(pack: DemoPackId = activeDemoPackId()): AccountsWords {
  return accountsFlavour(pack) === 'trade' ? TRADE_WORDS : B2B_WORDS;
}

/** The trade facts of one account, if its pack keeps them. */
export function tradeFactsOf(
  trade: readonly TradeAccountFacts[],
  accountId: string,
): TradeAccountFacts | undefined {
  return trade.find((t) => t.accountId === accountId);
}

export const listedCount = (facts: Pick<TradeAccountFacts, 'listings'>): number =>
  facts.listings.filter((l) => l.status === 'Listed').length;

/** "1 of 2": SKUs listed against the target range at the account. */
export const listingText = (facts: Pick<TradeAccountFacts, 'listings'>): string =>
  `${listedCount(facts)} of ${facts.listings.length}`;

/** "Active, to Mar 31, 2027" or "Expired, operating without a signed contract, Mar 31, 2026". */
export function termsText(terms: Pick<TradeTerms, 'status' | 'expiry'>): string {
  const lapsed = terms.status.startsWith('Expired');
  return `${terms.status}, ${lapsed ? '' : 'to '}${fmtDate(terms.expiry)}`;
}

/** The next promotion still to start, on or after `today`. */
export function nextPromotion(
  facts: Pick<TradeAccountFacts, 'promotions'>,
  today: string = TODAY,
): TradePromotion | undefined {
  return facts.promotions
    .filter((p) => p.start >= today)
    .sort((a, b) => a.start.localeCompare(b.start, DEFAULT_LOCALE))[0];
}

export function nextPromotionText(facts: Pick<TradeAccountFacts, 'promotions'>, today: string = TODAY): string {
  const next = nextPromotion(facts, today);
  return next ? `${next.mechanic}, ${fmtDateShort(next.start)}` : 'None planned';
}

export function lastOrder(facts: Pick<TradeAccountFacts, 'orders'>): TradeOrder | undefined {
  return facts.orders.slice().sort((a, b) => b.period.localeCompare(a.period, DEFAULT_LOCALE))[0];
}

/** Sell-in over the months the orders cover, held in USD. */
export const sellInUsd = (facts: Pick<TradeAccountFacts, 'orders'>): number =>
  facts.orders.reduce((sum, o) => sum + o.valueUsd, 0);

/** A promotion run as agreed: its actual spend within this share of the planned spend. */
export const PROMO_COMPLIANCE_TOLERANCE = 0.1;

export function promoCompliant(promotion: TradePromotion): boolean | null {
  if (promotion.status !== 'Run' || promotion.actualSpendUsd === null) return null;
  return Math.abs(promotion.actualSpendUsd - promotion.plannedSpendUsd) <= promotion.plannedSpendUsd * PROMO_COMPLIANCE_TOLERANCE;
}

/* ------------------------------------------------------------------ */
/* Access                                                              */
/* ------------------------------------------------------------------ */

/** XC-020: the Platform Admin reads accounts; the ABM leads and brand owners edit them. */
const ABM_LEAD_ROLES: readonly AppRole[] = ['CMO', 'Campaign Manager'];
/** These work only the accounts on a brand they hold. */
const BRAND_ACCOUNT_ROLES: readonly AppRole[] = withOrgRights<AppRole>(['Brand Manager'], 'accounts', 'C', 'E');
/** Report R58: the structure's distributor account lead, who works distributors, not retailers. */
const DISTRIBUTOR_LEAD_ROLE: AppRole = 'Distributor Account Lead';

/** Whether the pack knows this account as a retailer (a trade account that is not a distributor). */
function isRetailerAccount(accountId: string | undefined, pack: DemoPackId): boolean {
  if (!accountId) return false;
  const trade = getAccountsSeed(pack).trade.find((t) => t.accountId === accountId);
  return trade !== undefined && !trade.distributor;
}

/**
 * ABM leads edit every account. A brand manager edits an account they own or
 * one on a brand they hold, so a Solara brand manager has no rights on a
 * GridWorks account they do not own (SC-04). Everyone else reads.
 */
export function canEditAccount(
  role: AppRole,
  account: Pick<Account, 'brandIds' | 'ownerStakeholderId'> & { id?: string },
  actor?: Pick<Stakeholder, 'id' | 'brandIds'>,
  pack: DemoPackId = activeDemoPackId(),
): boolean {
  /* ACC-001: a role the company keeps off the page (Meridian's Brand Managers) edits none of it. */
  if (!canSeeNav(role, 'accounts', pack)) return false;
  if (ABM_LEAD_ROLES.includes(role)) return true;
  /* ACC-003: the account owner edits their own account, whatever their role. */
  if (actor && actor.id !== "" && account.ownerStakeholderId === actor.id) return true;
  if (!BRAND_ACCOUNT_ROLES.includes(role) || !actor) return false;
  /* Report R58: a distributor's account lead works distributor accounts. A retailer's account
     is its Key Account Executive's: anyone else on the brand reads it unless they own it. */
  if (role === DISTRIBUTOR_LEAD_ROLE && isRetailerAccount(account.id, pack)) return false;
  return (
    account.ownerStakeholderId === actor.id ||
    account.brandIds.some((brandId) => actor.brandIds.includes(brandId))
  );
}

/**
 * ACC-003. The plays on an account, and the responses to their tasks, are the account
 * owner's. On a trade account only the owner runs them (the ABM leads keep their programme
 * right); everyone else reads them, with the owner named. A B2B company keeps its rule:
 * whoever edits the account runs its plays.
 */
export function canRunPlays(
  role: AppRole,
  account: Pick<Account, 'brandIds' | 'ownerStakeholderId'>,
  actor?: Pick<Stakeholder, 'id' | 'brandIds'>,
  pack: DemoPackId = activeDemoPackId(),
): boolean {
  if (!canEditAccount(role, account, actor, pack)) return false;
  if (accountsFlavour(pack) !== 'trade') return true;
  return ABM_LEAD_ROLES.includes(role) || isAccountOwner(account, actor?.id ?? '');
}

/** ACC-003. Whether this person owns the account. */
export const isAccountOwner = (account: Pick<Account, 'ownerStakeholderId'>, actorId: string): boolean =>
  actorId !== '' && account.ownerStakeholderId === actorId;

/** ACC-003: what everyone but the owner reads on the Plays tab. */
export const playsReadOnlyLine = (ownerName: string): string =>
  `Read only. Plays and responses on this account are run by the account owner, ${ownerName}.`;

/** ACC-003. A customer meeting the account owner logs. */
export interface MeetingDraft {
  date: string;
  contactId: string;
  summary: string;
  nextStep: string;
}

export const MEETING_SUMMARY_MIN = 10;

export function validateMeetingDraft(draft: MeetingDraft, today: string = TODAY): FieldErrors<keyof MeetingDraft> {
  const errors: FieldErrors<keyof MeetingDraft> = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) errors.date = 'Enter the date of the meeting.';
  else if (draft.date > today) errors.date = 'A meeting is logged once it has taken place.';
  if (draft.summary.trim().length < MEETING_SUMMARY_MIN) errors.summary = `Say what was discussed, in at least ${MEETING_SUMMARY_MIN} characters.`;
  return errors;
}

/**
 * ACC-003. Only the account owner logs a customer meeting. It is kept as an engagement
 * touch on the account (channel "Sales outreach", kind "meeting"), with who logged it.
 */
export function logCustomerMeeting(
  account: Pick<Account, 'id' | 'brandIds' | 'ownerStakeholderId'>,
  draft: MeetingDraft,
  actorId: string,
  contacts: readonly Pick<AccountContact, 'id' | 'accountId' | 'buyingRole'>[],
  touches: readonly Pick<AccountTouch, 'id'>[],
  today: string = TODAY,
): { ok: true; touch: AccountTouch } | { ok: false; errors: FieldErrors<keyof MeetingDraft | 'owner'> } {
  if (!isAccountOwner(account, actorId)) return { ok: false, errors: { owner: 'Only the account owner logs a customer meeting.' } };
  const errors = validateMeetingDraft(draft, today);
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const contact = contacts.find((c) => c.id === draft.contactId && c.accountId === account.id);
  return {
    ok: true,
    touch: {
      id: nextRecordIds(touches, 'TCH-', 1)[0],
      accountId: account.id,
      brandId: account.brandIds[0] ?? '',
      channel: 'sales',
      date: draft.date,
      summary: draft.summary.trim(),
      contactId: contact?.id ?? null,
      buyingRole: contact?.buyingRole ?? null,
      kind: 'meeting',
      loggedBy: actorId,
      ...(draft.nextStep.trim() ? { nextStep: draft.nextStep.trim() } : {}),
    },
  };
}

/**
 * An account contact is a customer's email under another name, so the structure's roles
 * read it by the customer rule: masked unless they manage customer records. That closes
 * the gap where /accounts showed an address /customers masked. Outside the structure,
 * sales keep their own accounts' contacts, and only the view-only role is restricted.
 */
export function canSeeContactEmail(role: AppRole): boolean {
  return isOrgRole(role) ? canSeePii(role) : role !== 'Executive';
}

export { maskEmail } from '@/data/enterprise/customerData';

/* ------------------------------------------------------------------ */
/* FR-2.3.01 account list                                              */
/* ------------------------------------------------------------------ */

export const ACCOUNT_COLUMNS = [
  { key: 'industry', label: 'Industry', defaultOn: true },
  { key: 'size', label: 'Size', defaultOn: true },
  { key: 'fit', label: 'Fit score', defaultOn: true },
  { key: 'intent', label: 'Intent score', defaultOn: true },
  { key: 'tier', label: 'Tier', defaultOn: true },
  { key: 'owner', label: 'Owner', defaultOn: true },
  { key: 'lastActivity', label: 'Last activity', defaultOn: true },
  { key: 'brands', label: 'Brands', defaultOn: false },
  { key: 'region', label: 'Region', defaultOn: false },
  { key: 'openPipeline', label: 'Open pipeline', defaultOn: false },
] as const;

/** ACC-001. A trade account's list: no size band, fit or intent. */
export const TRADE_ACCOUNT_COLUMNS = [
  { key: 'channel', label: 'Channel', defaultOn: true },
  { key: 'listings', label: 'Listing status', defaultOn: true },
  { key: 'distribution', label: 'Numeric distribution (%)', defaultOn: true },
  { key: 'terms', label: 'Trade terms', defaultOn: true },
  { key: 'nextPromotion', label: 'Next promotion', defaultOn: true },
  { key: 'lastOrder', label: 'Last order', defaultOn: true },
  { key: 'owner', label: 'Owner', defaultOn: true },
  { key: 'tier', label: 'Tier', defaultOn: false },
  { key: 'sellIn', label: 'Sell-in value', defaultOn: false },
  { key: 'brands', label: 'Brands', defaultOn: false },
  { key: 'region', label: 'Region', defaultOn: false },
] as const;

export type AccountColumn =
  | (typeof ACCOUNT_COLUMNS)[number]['key']
  | (typeof TRADE_ACCOUNT_COLUMNS)[number]['key'];
export type AccountSortKey = 'name' | AccountColumn;

export interface AccountColumnDef {
  key: AccountColumn;
  label: string;
  defaultOn: boolean;
}

export function accountColumns(flavour: AccountsFlavour = accountsFlavour()): readonly AccountColumnDef[] {
  return flavour === 'trade' ? TRADE_ACCOUNT_COLUMNS : ACCOUNT_COLUMNS;
}

/** The list as it opens: the flavour's columns, by intent for B2B and by name for trade. */
export function defaultAccountView(flavour: AccountsFlavour = accountsFlavour()): AccountListView {
  if (flavour === 'b2b') return DEFAULT_ACCOUNT_VIEW;
  return {
    ...DEFAULT_ACCOUNT_VIEW,
    sortKey: 'name',
    sortDir: 'asc',
    columns: TRADE_ACCOUNT_COLUMNS.filter((c) => c.defaultOn).map((c) => c.key),
  };
}

/** One object holds filters and sort, so a re-sort cannot lose a filter. */
export interface AccountListView {
  search: string;
  tiers: AccountTier[];
  ownerIds: string[];
  /** Only accounts showing the FR-2.3.06 suggestion. */
  suggestedOnly: boolean;
  sortKey: AccountSortKey;
  sortDir: 'asc' | 'desc';
  columns: AccountColumn[];
}

export const DEFAULT_ACCOUNT_VIEW: AccountListView = {
  search: '',
  tiers: [],
  ownerIds: [],
  suggestedOnly: false,
  sortKey: 'intent',
  sortDir: 'desc',
  columns: ACCOUNT_COLUMNS.filter((c) => c.defaultOn).map((c) => c.key),
};

export interface AccountListContext {
  ownerName: (stakeholderId: string) => string;
  brandName: (brandId: string) => string;
  regionName: (regionId: string) => string;
  openPipelineUsd: (accountId: string) => number;
  suggestedIds: ReadonlySet<string>;
  /** ACC-001. A trade account's facts, where the pack keeps them. */
  trade?: (accountId: string) => TradeAccountFacts | undefined;
}

export function sizeBand(employees: number): string {
  if (employees >= 10_000) return 'Enterprise';
  if (employees >= 1_000) return 'Large';
  return 'Mid-market';
}

/** The raw value of a cell; sorting and CSV export both read this. */
export function accountCellValue(
  account: Account,
  key: AccountSortKey,
  ctx: AccountListContext,
): string | number {
  switch (key) {
    case 'name':
      return account.name;
    case 'industry':
      return account.industry;
    case 'size':
      return account.employees;
    case 'fit':
      return account.fitScore;
    case 'intent':
      return account.intentScore;
    case 'tier':
      return account.tier;
    case 'owner':
      return ctx.ownerName(account.ownerStakeholderId);
    case 'lastActivity':
      return account.lastActivity;
    case 'brands':
      return account.brandIds.map(ctx.brandName).join(', ');
    case 'region':
      return ctx.regionName(account.regionId);
    case 'openPipeline':
      return ctx.openPipelineUsd(account.id);
  }
  const facts = ctx.trade?.(account.id);
  if (!facts) return '';
  switch (key) {
    case 'channel':
      return facts.channel;
    case 'listings':
      return listingText(facts);
    case 'distribution':
      return facts.numericDistributionPct;
    case 'terms':
      return termsText(facts.terms);
    case 'nextPromotion':
      return nextPromotionText(facts);
    case 'lastOrder':
      return lastOrder(facts)?.period ?? '';
    case 'sellIn':
      /* XC-CURRENCY: in the currency the company reports in, as the tile shows it. */
      return Math.round(heldToShown(sellInUsd(facts), 'USD'));
  }
}

export function filterAccounts(
  accounts: Account[],
  view: AccountListView,
  suggestedIds: ReadonlySet<string>,
  /** More text a search matches, such as a trade account's channel. */
  alsoMatches: (account: Account) => string = (a) => a.industry,
): Account[] {
  const search = view.search.trim().toLowerCase();
  return accounts.filter(
    (a) =>
      (view.tiers.length === 0 || view.tiers.includes(a.tier)) &&
      (view.ownerIds.length === 0 || view.ownerIds.includes(a.ownerStakeholderId)) &&
      (!view.suggestedOnly || suggestedIds.has(a.id)) &&
      (search === '' ||
        a.name.toLowerCase().includes(search) ||
        alsoMatches(a).toLowerCase().includes(search)),
  );
}

export function sortAccounts(
  accounts: Account[],
  key: AccountSortKey,
  dir: 'asc' | 'desc',
  ctx: AccountListContext,
): Account[] {
  const sign = dir === 'asc' ? 1 : -1;
  return accounts.slice().sort((a, b) => {
    const left = accountCellValue(a, key, ctx);
    const right = accountCellValue(b, key, ctx);
    const order =
      typeof left === 'number' && typeof right === 'number'
        ? left - right
        : `${left}`.localeCompare(`${right}`, DEFAULT_LOCALE);
    return sign * order || a.name.localeCompare(b.name, DEFAULT_LOCALE);
  });
}

/** The owners of a set of accounts, as filter options sorted by name. */
export function ownerOptions(
  accounts: Account[],
  ownerName: (stakeholderId: string) => string,
): { value: string; label: string }[] {
  return [...new Set(accounts.map((a) => a.ownerStakeholderId))]
    .map((value) => ({ value, label: ownerName(value) }))
    .sort((a, b) => a.label.localeCompare(b.label, DEFAULT_LOCALE));
}

/** Filter first, then sort: FR-2.3.01's acceptance check rests on this order. */
export function queryAccounts(
  accounts: Account[],
  view: AccountListView,
  ctx: AccountListContext,
): Account[] {
  const channel = (a: Account): string => ctx.trade?.(a.id)?.channel ?? a.industry;
  return sortAccounts(
    filterAccounts(accounts, view, ctx.suggestedIds, ctx.trade ? channel : undefined),
    view.sortKey,
    view.sortDir,
    ctx,
  );
}

/** Clicking a header flips or moves the sort and touches nothing else. */
export function toggleSort(view: AccountListView, key: AccountSortKey): AccountListView {
  if (view.sortKey === key) {
    return { ...view, sortDir: view.sortDir === 'asc' ? 'desc' : 'asc' };
  }
  const textual = (['name', 'industry', 'owner', 'tier', 'channel', 'terms', 'nextPromotion'] as AccountSortKey[]).includes(key);
  return { ...view, sortKey: key, sortDir: textual ? 'asc' : 'desc' };
}

/** The KPI tiles above the list, each with its unit and hover definition. */
export function accountListTiles(
  inScope: Account[],
  ctx: AccountListContext,
): { label: string; value: string | number; unit: string; definition: string }[] {
  const openUsd = inScope.reduce((total, a) => total + ctx.openPipelineUsd(a.id), 0);
  return [
    {
      label: 'Accounts',
      value: inScope.length,
      unit: 'Per account',
      definition: 'Target accounts in the active scope. B2C brands hold none.',
    },
    {
      label: 'Tier 1 accounts',
      value: inScope.filter((a) => a.tier === 'Tier 1').length,
      unit: 'Per account',
      definition: 'Accounts in the top tier. Each one carries an account plan, reviewed monthly.',
    },
    {
      label: 'Rising, no pipeline',
      value: ctx.suggestedIds.size,
      unit: 'Per account',
      definition: `Intent up ${RISING_INTENT_POINTS} points or more over six weeks, with no open opportunity.`,
    },
    {
      label: 'Open pipeline',
      value: fmtMoney(openUsd, 'USD'),
      unit: `${shownCurrency('USD')}, Salesforce`,
      definition: convertsForDisplay()
        ? `Value of open opportunities, in ${shownCurrency('USD')}.`
        : 'Value of open opportunities, converted to USD at simulated rates.',
    },
  ];
}

/** "Oct 2026" for "2026-10". */
export const monthLabel = (period: string): string =>
  new Date(`${period}-01T00:00:00Z`).toLocaleDateString(DEFAULT_LOCALE, { month: 'short', year: 'numeric', timeZone: 'UTC' });

/**
 * ACC-001. The tiles above a trade account list: sell-in, listings, distribution and promo
 * compliance. Money is held in USD and shown in the company's reporting currency.
 */
export function tradeListTiles(
  inScope: Account[],
  trade: (accountId: string) => TradeAccountFacts | undefined,
): { label: string; value: string | number; unit: string; definition: string }[] {
  const facts = inScope.flatMap((a) => trade(a.id) ?? []);
  const periods = [...new Set(facts.flatMap((f) => f.orders.map((o) => o.period)))].sort();
  const span = periods.length === 0 ? 'no orders yet' : periods.length === 1 ? monthLabel(periods[0]) : `${monthLabel(periods[0])} to ${monthLabel(periods[periods.length - 1])}`;
  const listed = facts.reduce((sum, f) => sum + listedCount(f), 0);
  const target = facts.reduce((sum, f) => sum + f.listings.length, 0);
  const distribution = facts.length === 0 ? null : Math.round(facts.reduce((sum, f) => sum + f.numericDistributionPct, 0) / facts.length);
  const run = facts.flatMap((f) => f.promotions).map(promoCompliant).filter((c): c is boolean => c !== null);
  const compliance = run.length === 0 ? null : Math.round((100 * run.filter(Boolean).length) / run.length);
  return [
    {
      label: 'Accounts',
      value: inScope.length,
      unit: 'Per account',
      definition: 'Retailer and distributor accounts in the active scope.',
    },
    {
      label: 'Sell-in value',
      value: fmtMoney(facts.reduce((sum, f) => sum + sellInUsd(f), 0), 'USD'),
      unit: `${shownCurrency('USD')}, ${span}`,
      definition: 'Value of what we shipped to the accounts in scope (sell-in), from their orders.',
    },
    {
      label: 'Listings',
      value: `${listed} of ${target}`,
      unit: 'SKUs listed of the target range',
      definition: 'SKUs each account lists, against the range we want it to carry.',
    },
    {
      label: 'Distribution',
      value: distribution === null ? 'None' : `${distribution}%`,
      unit: 'Numeric distribution, average per account',
      definition: "Share of the account's stores that stock the brand, averaged over the accounts in scope.",
    },
    {
      label: 'Promo compliance',
      value: compliance === null ? 'None run' : `${compliance}%`,
      unit: `${run.length} promotions run`,
      definition: `Promotions run as agreed: actual trade spend within ${PROMO_COMPLIANCE_TOLERANCE * 100}% of the agreed spend.`,
    },
  ];
}

/** CSV rows for the scoped, filtered list. Holds no contact data, so no masking. */
export function accountCsvRows(
  accounts: Account[],
  columns: AccountColumn[],
  ctx: AccountListContext,
): Record<string, string | number>[] {
  const b2b = columns.every((key) => ACCOUNT_COLUMNS.some((c) => c.key === key));
  const shown = accountColumns(b2b ? 'b2b' : 'trade').filter((c) => columns.includes(c.key));
  return accounts.map((account) => ({
    Account: account.name,
    ...Object.fromEntries(shown.map((c) => [c.label, accountCellValue(account, c.key, ctx)])),
  }));
}

/* ------------------------------------------------------------------ */
/* SC-02 hierarchy                                                     */
/* ------------------------------------------------------------------ */

/** Parent chain nearest first, and direct children. Safe against a cycle. */
export function accountHierarchy(
  accounts: Account[],
  accountId: string,
): { ancestors: Account[]; children: Account[] } {
  const ancestors: Account[] = [];
  const seen = new Set([accountId]);
  let parentId = accounts.find((a) => a.id === accountId)?.parentAccountId;
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = accounts.find((a) => a.id === parentId);
    if (!parent) break;
    ancestors.push(parent);
    parentId = parent.parentAccountId;
  }
  return { ancestors, children: accounts.filter((a) => a.parentAccountId === accountId) };
}

/* ------------------------------------------------------------------ */
/* FR-2.3.02 buying committee                                          */
/* ------------------------------------------------------------------ */

export interface CommitteeCard {
  role: BuyingRole;
  contact: AccountContact | null;
}

/** Always four cards in role order; `contact: null` is the empty card. */
export function committeeCards(
  contacts: AccountContact[],
  accountId: string,
  order: readonly BuyingRole[] = BUYING_ROLES,
): CommitteeCard[] {
  return order.map((role) => ({
    role,
    contact: contacts.find((c) => c.accountId === accountId && c.buyingRole === role) ?? null,
  }));
}

/** SC-01 acceptance check: a B2C brand in scope gets no committee cards. */
export function committeeForScope(
  contacts: AccountContact[],
  accountId: string,
  brandId: string | undefined,
  edb: EnterpriseDB = getEnterpriseDB(),
  order: readonly BuyingRole[] = BUYING_ROLES,
): CommitteeCard[] {
  if (accountScopeMode(brandId, edb) === 'individuals') return [];
  return committeeCards(contacts, accountId, order);
}

export function missingBuyingRoles(contacts: AccountContact[], accountId: string): BuyingRole[] {
  return committeeCards(contacts, accountId)
    .filter((card) => card.contact === null)
    .map((card) => card.role);
}

export interface ContactDraft {
  name: string;
  title: string;
  email: string;
}

export type FieldErrors<K extends string> = Partial<Record<K, string>>;

export function validateContactDraft(draft: ContactDraft): FieldErrors<keyof ContactDraft> {
  const errors: FieldErrors<keyof ContactDraft> = {};
  if (draft.name.trim() === '') errors.name = 'Enter the contact name.';
  if (draft.title.trim() === '') errors.title = 'Enter the job title.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())) {
    errors.email = 'Enter a valid email address.';
  }
  return errors;
}

/** The new contact for an empty card. A new contact has had no touch yet. */
export function contactFromDraft(
  accountId: string,
  /** Null for a contact outside the four roles (a trade account's trade finance contact). */
  role: BuyingRole | null,
  draft: ContactDraft,
  existing: AccountContact[],
  personaId: string | undefined,
): AccountContact {
  return {
    id: nextRecordIds(existing, 'CON-', 1)[0],
    accountId,
    name: draft.name.trim(),
    title: draft.title.trim(),
    email: draft.email.trim(),
    buyingRole: role,
    personaId,
    engagement: 'Not engaged',
    lastTouch: null,
  };
}

/** Engagement follows how recently the contact was touched. */
export function engagementFor(lastTouch: string | null, today: string = TODAY): EngagementStatus {
  if (!lastTouch) return 'Not engaged';
  const days = (Date.parse(today) - Date.parse(lastTouch)) / DAY_MS;
  if (days <= 21) return 'Engaged';
  return days <= 60 ? 'Warming' : 'Not engaged';
}

/* ------------------------------------------------------------------ */
/* FR-2.3.03 account plan                                              */
/* ------------------------------------------------------------------ */

export type MilestoneState = 'Done' | 'Overdue' | 'Upcoming';

/** An overdue milestone turns amber: a person has to act on it. */
export function milestoneState(milestone: PlanMilestone, today: string = TODAY): MilestoneState {
  if (milestone.completedOn) return 'Done';
  return milestone.dueDate < today ? 'Overdue' : 'Upcoming';
}

export function overdueMilestones(plan: AccountPlan, today: string = TODAY): PlanMilestone[] {
  return plan.milestones.filter((m) => milestoneState(m, today) === 'Overdue');
}

export function nextReviewOn(plan: Pick<AccountPlan, 'lastReviewedOn'>): string {
  return addDays(plan.lastReviewedOn, PLAN_REVIEW_DAYS);
}

export function isPlanReviewDue(
  plan: Pick<AccountPlan, 'lastReviewedOn'>,
  today: string = TODAY,
): boolean {
  return nextReviewOn(plan) <= today;
}

export type PlanDraft = Pick<
  AccountPlan,
  'objective' | 'ownerStakeholderId' | 'targetStakeholderIds' | 'milestones'
>;

/** FR-2.3.03 acceptance check: a plan with no owner cannot be saved. */
export function validatePlanDraft(
  draft: PlanDraft,
): FieldErrors<'objective' | 'ownerStakeholderId' | 'milestones'> {
  const errors: FieldErrors<'objective' | 'ownerStakeholderId' | 'milestones'> = {};
  if (draft.objective.trim() === '') errors.objective = 'Enter the plan objective.';
  if (draft.ownerStakeholderId.trim() === '') errors.ownerStakeholderId = 'Choose a plan owner.';
  if (draft.milestones.some((m) => m.title.trim() === '' || m.dueDate === '')) {
    errors.milestones = 'Every milestone needs a title and a due date.';
  }
  return errors;
}

/** Gives new milestones an id; null when the draft may not be saved. */
export function planFromDraft(
  planId: string,
  accountId: string,
  draft: PlanDraft,
  lastReviewedOn: string = TODAY,
): AccountPlan | null {
  if (Object.keys(validatePlanDraft(draft)).length > 0) return null;
  const taken = draft.milestones.map((m) => Number(m.id.split('-M')[1]) || 0);
  let next = Math.max(0, ...taken);
  return {
    id: planId,
    accountId,
    lastReviewedOn,
    objective: draft.objective.trim(),
    ownerStakeholderId: draft.ownerStakeholderId,
    targetStakeholderIds: draft.targetStakeholderIds,
    milestones: draft.milestones.map((m) => {
      if (m.id !== '') return { ...m, title: m.title.trim() };
      next += 1;
      return { ...m, id: `${planId}-M${next}`, title: m.title.trim() };
    }),
  };
}

/** Tier one accounts each have a plan. Empty on a healthy dataset. */
export function tierOneWithoutPlan(accounts: Account[], plans: AccountPlan[]): Account[] {
  return accounts.filter(
    (a) => a.tier === 'Tier 1' && !plans.some((plan) => plan.accountId === a.id),
  );
}

/* ------------------------------------------------------------------ */
/* FR-2.3.04 plays and audience sync                                   */
/* ------------------------------------------------------------------ */

export interface PlayLedger {
  assignments: PlayAssignment[];
  tasks: PlayTask[];
  syncs: AudienceSync[];
}

/** The active channels a play syncs to for a brand. */
export function playDestinations(
  play: Pick<Play, 'destinationKinds'>,
  brandId: string,
  edb: EnterpriseDB = getEnterpriseDB(),
): ChannelProfile[] {
  return channelsForBrand(brandId, edb).filter(
    (c) => c.status === 'Active' && play.destinationKinds.includes(c.kind),
  );
}

export interface PlayDraft {
  playId: string;
  brandId: string;
  ownerStakeholderId: string;
}

export function validatePlayDraft(
  draft: PlayDraft,
  account: Pick<Account, 'id' | 'brandIds'>,
  assignments: PlayAssignment[],
): FieldErrors<keyof PlayDraft> {
  const errors: FieldErrors<keyof PlayDraft> = {};
  if (draft.playId === '') errors.playId = 'Choose a play from the library.';
  if (!account.brandIds.includes(draft.brandId)) errors.brandId = 'Choose a brand on this account.';
  if (draft.ownerStakeholderId === '') errors.ownerStakeholderId = 'Choose a task owner.';
  const running = assignments.some(
    (a) =>
      a.accountId === account.id &&
      a.playId === draft.playId &&
      a.brandId === draft.brandId &&
      a.status === 'Active',
  );
  if (running) errors.playId = 'This play is already running for this brand.';
  return errors;
}

export interface AssignPlayInput {
  account: Pick<Account, 'id' | 'name'>;
  play: Play;
  brandId: string;
  ownerStakeholderId: string;
  /** Size of the account audience being synced. */
  memberCount: number;
  assignedOn: string;
  /** ACC-002. Who starts it, and a paid play's budget line and approvers. */
  startedBy?: string;
  budgetUsd?: number;
  approvers?: Record<PlayApprover, string>;
}

/**
 * FR-2.3.04. One assignment, a task per template for the owner, and a sync per
 * destination channel. Ids are explicit because the store derives an id from a
 * render-time snapshot, which repeats across writes made in the same tick.
 */
export function assignPlay(
  input: AssignPlayInput,
  ledger: PlayLedger,
  edb: EnterpriseDB = getEnterpriseDB(),
): { assignment: PlayAssignment; tasks: PlayTask[]; syncs: AudienceSync[] } {
  const { account, play, brandId, ownerStakeholderId, memberCount, assignedOn, startedBy, budgetUsd, approvers } = input;
  const [assignmentId] = nextRecordIds(ledger.assignments, 'PAS-', 1);
  const taskIds = nextRecordIds(ledger.tasks, 'TSK-', play.taskTemplates.length);
  const destinations = playDestinations(play, brandId, edb);
  const syncIds = nextRecordIds(ledger.syncs, 'SYN-', destinations.length);
  return {
    assignment: {
      id: assignmentId,
      accountId: account.id,
      playId: play.id,
      brandId,
      ownerStakeholderId,
      assignedOn,
      status: 'Active',
      ...(startedBy ? { startedBy } : {}),
      ...(budgetUsd !== undefined ? { budgetUsd } : {}),
    },
    tasks: play.taskTemplates.map((template, index): PlayTask => {
      /* ACC-002: an approval goes to its approver, never to the play owner. */
      const approver = template.approver && approvers ? approvers[template.approver] : undefined;
      return {
        id: taskIds[index],
        accountId: account.id,
        assignmentId,
        ownerStakeholderId: approver ?? ownerStakeholderId,
        title: template.title,
        dueDate: addDays(assignedOn, template.dueInDays),
        status: 'Open',
        ...(approver ? { approvalStep: template.approver === 'brand' ? (1 as const) : (2 as const) } : {}),
      };
    }),
    syncs: destinations.map((channel, index) => ({
      id: syncIds[index],
      accountId: account.id,
      assignmentId,
      brandId,
      destinationId: channel.id,
      destinationName: channel.name,
      status: 'Syncing',
      members: memberCount,
      cyclesRun: 0,
      startedAt: `${assignedOn}T09:00:00Z`,
      lastSyncAt: null,
    })),
  };
}

/* ------------------------------------------------------------------ */
/* ACC-002 paid plays: budget, approval route, no ads on distributors  */
/* ------------------------------------------------------------------ */

/** Ads spend money on paid media; the other plays use owned channels. */
export const isPaidPlay = (play: Pick<Play, 'kind'>): boolean => play.kind === 'Ads';

/** A company whose accounts are trade accounts governs paid plays. */
export const governsPaidPlays = (pack: DemoPackId = activeDemoPackId()): boolean => accountsFlavour(pack) === 'trade';

export const PAID_PLAY_DISTRIBUTOR_REFUSAL = 'Paid plays do not run on distributor accounts.';
export const PAID_PLAY_BUDGET_REFUSAL = 'Enter the budget line for this paid play.';
export const PAID_PLAY_NO_ROUTE = 'No Brand Manager and Claims Counsel hold this brand, so the ad creative has no approver.';

/** The plays one account can start. A distributor account has no paid play. */
export function playsForAccount(
  library: readonly Play[],
  facts: Pick<TradeAccountFacts, 'distributor'> | undefined,
): Play[] {
  return facts?.distributor ? library.filter((p) => !isPaidPlay(p)) : [...library];
}

interface RoutedPerson {
  id: string;
  role: string;
  brandIds: readonly string[];
}

export interface PaidPlayRoute {
  /** Approves the ad creative first. */
  brand: string;
  /** Clears its claims after the Brand Manager. */
  legal: string;
  /** Told of the play; null when no one holds the role for the brand, or they started it. */
  trade: string | null;
}

/**
 * The brand's own Brand Manager (the narrowest holder, before a head who holds every brand),
 * then Claims Counsel. Nobody approves a play they started (XC-SELFAPP).
 */
export function paidPlayRoute(
  brandId: string,
  starterId: string,
  people: readonly RoutedPerson[],
): PaidPlayRoute | null {
  const holder = (role: string, others = true) =>
    narrowestHolder(people.filter((p) => p.role === role && p.brandIds.includes(brandId) && (!others || p.id !== starterId)));
  const brand = holder('Brand Manager');
  const legal = holder('Legal/Compliance Reviewer');
  if (!brand || !legal) return null;
  const trade = holder('Trade Marketing Specialist');
  return { brand: brand.id, legal: legal.id, trade: trade?.id ?? null };
}

export interface StartPlayInput extends Omit<AssignPlayInput, 'approvers' | 'startedBy' | 'budgetUsd'> {
  starterId: string;
  /** The typed budget line, held in USD; null when none was entered. */
  budgetUsd: number | null;
  facts?: Pick<TradeAccountFacts, 'distributor'>;
  people: readonly RoutedPerson[];
}

export type StartPlayResult =
  | { ok: true; made: ReturnType<typeof assignPlay>; route: PaidPlayRoute | null }
  | { ok: false; reason: string };

/**
 * ACC-002. Starting a play. Where the company governs paid plays, an ad play is refused on a
 * distributor account and without a budget line, and its creative goes to the brand's Brand
 * Manager and then Claims Counsel, never to the person who started it.
 */
export function startPlay(
  input: StartPlayInput,
  ledger: PlayLedger,
  edb: EnterpriseDB = getEnterpriseDB(),
  pack: DemoPackId = activeDemoPackId(),
): StartPlayResult {
  const { starterId, budgetUsd, facts, people, ...rest } = input;
  const governed = governsPaidPlays(pack) && isPaidPlay(input.play);
  if (!governed) {
    return { ok: true, made: assignPlay({ ...rest, startedBy: starterId }, ledger, edb), route: null };
  }
  if (facts?.distributor) return { ok: false, reason: PAID_PLAY_DISTRIBUTOR_REFUSAL };
  if (budgetUsd === null || !(budgetUsd > 0)) return { ok: false, reason: PAID_PLAY_BUDGET_REFUSAL };
  const route = paidPlayRoute(input.brandId, starterId, people);
  if (!route) return { ok: false, reason: PAID_PLAY_NO_ROUTE };
  const made = assignPlay(
    { ...rest, startedBy: starterId, budgetUsd, approvers: { brand: route.brand, legal: route.legal } },
    ledger,
    edb,
  );
  return { ok: true, made, route };
}

export const PLAY_TASK_NOT_YOURS = 'Only the person this task is assigned to can complete it.';
export const PLAY_TASK_WAITS_ON_BRAND = 'The Brand Manager approves the ad creative first.';

/** XC-002. A play's approval task as a routed step: its owner decides, never the play's starter. */
export const playTaskStep = (task: Pick<PlayTask, 'ownerStakeholderId'>, assignment: Pick<PlayAssignment, 'startedBy'> | undefined): RoutedStep => ({
  routedTo: task.ownerStakeholderId,
  raisedBy: assignment?.startedBy,
});

/** What anyone but the routed person reads on an open approval task, or null. */
export function playTaskWaitingLine(
  task: PlayTask,
  assignment: Pick<PlayAssignment, 'startedBy'> | undefined,
  viewerId: string,
  name: (id: string) => string,
): string | null {
  if (!task.approvalStep || task.status !== 'Open') return null;
  return stepWaitingLine(playTaskStep(task, assignment), viewerId, name(task.ownerStakeholderId));
}

/** Why this person cannot complete this play task, or null. */
export function playTaskBlock(
  task: PlayTask,
  assignment: Pick<PlayAssignment, 'startedBy'> | undefined,
  tasks: readonly PlayTask[],
  actorId: string,
): string | null {
  if (task.status !== 'Open') return 'This task is already closed.';
  if (task.approvalStep) {
    /* XC-002: an approval step is the routed person's, never the starter's. */
    const refused = stepDecisionRefusal(playTaskStep(task, assignment), actorId);
    if (refused) return refused === OWN_DECISION_REFUSAL ? refused : PLAY_TASK_NOT_YOURS;
  } else if (task.ownerStakeholderId !== actorId) return PLAY_TASK_NOT_YOURS;
  if (task.approvalStep === 2) {
    const first = tasks.find((t) => t.assignmentId === task.assignmentId && t.approvalStep === 1);
    if (first && first.status !== 'Done') return PLAY_TASK_WAITS_ON_BRAND;
  }
  return null;
}

export function completePlayTask(
  task: PlayTask,
  assignment: Pick<PlayAssignment, 'startedBy'> | undefined,
  tasks: readonly PlayTask[],
  actorId: string,
  note: string,
  on: string = TODAY,
): { ok: true; patch: Partial<PlayTask> } | { ok: false; reason: string } {
  const blocked = playTaskBlock(task, assignment, tasks, actorId);
  if (blocked) return { ok: false, reason: blocked };
  return { ok: true, patch: { status: 'Done', doneOn: on, ...(note ? { note } : {}) } };
}

/** Whether a play has routed an open task on this account to this person. */
export const holdsOpenPlayTask = (tasks: readonly PlayTask[], accountId: string, personId: string): boolean =>
  tasks.some((t) => t.accountId === accountId && t.ownerStakeholderId === personId && t.status === 'Open');

/** NTF-PLY-<account>-<assignment>-<recipient>: the bell opens the account it names. */
export const playNoticeId = (accountId: string, assignmentId: string, recipientId: string, suffix = ''): string =>
  `NTF-PLY-${accountId}-${assignmentId}-${recipientId}${suffix}`;

export function playNoticeAccountId(noticeId: string): string | null {
  return /^NTF-PLY-(ACC-\d+)-/.exec(noticeId)?.[1] ?? null;
}

const playNotice = (id: string, recipientId: string, brandId: string, kind: Notification['notifKind'], message: string, at: string): Notification => ({
  id,
  recipientStakeholderId: recipientId,
  notifKind: kind,
  /* An account is not an entity of its own; the notice files under its brand, so scope holds. */
  subjectEntity: 'Brand',
  subjectId: brandId,
  message,
  read: false,
  at,
  createdAt: at,
  updatedAt: at,
});

/** XC-NOTIF: the Brand Manager and Claims Counsel are asked, the Trade Marketing Specialist told. */
export function paidPlayNotices(input: {
  accountId: string;
  accountName: string;
  assignment: Pick<PlayAssignment, 'id' | 'brandId'>;
  playName: string;
  route: PaidPlayRoute;
  starterId: string;
  name: (id: string) => string;
  budgetText: string;
  at: string;
}): Notification[] {
  const { accountId, accountName, assignment, playName, route, starterId, name, budgetText, at } = input;
  const id = (recipient: string) => playNoticeId(accountId, assignment.id, recipient);
  const started = `${name(starterId)} started ${playName} on ${accountName}, budget ${budgetText}`;
  const notices = [
    playNotice(id(route.brand), route.brand, assignment.brandId, 'approval-due', `${started}. Approve the ad creative.`, at),
    playNotice(id(route.legal), route.legal, assignment.brandId, 'approval-due', `${started}. Clear the ad claims once ${name(route.brand)} approves the creative.`, at),
  ];
  if (route.trade && route.trade !== starterId) {
    notices.push(
      playNotice(id(route.trade), route.trade, assignment.brandId, 'assignment', `${started}. The creative goes to ${name(route.brand)}, then ${name(route.legal)}.`, at),
    );
  }
  return notices;
}

/** The hand-off: once the creative is approved, Claims Counsel's step is open. */
export function creativeApprovedNotice(input: {
  accountId: string;
  accountName: string;
  assignment: Pick<PlayAssignment, 'id' | 'brandId'>;
  playName: string;
  counselId: string;
  approverName: string;
  at: string;
}): Notification {
  const { accountId, accountName, assignment, playName, counselId, approverName, at } = input;
  return playNotice(
    playNoticeId(accountId, assignment.id, counselId, '-approved'),
    counselId,
    assignment.brandId,
    'approval-due',
    `${approverName} approved the ad creative for ${playName} on ${accountName}. Clear the ad claims.`,
    at,
  );
}

export interface PlayRemoval {
  assignment: RecordPatch<PlayAssignment>;
  tasks: RecordPatch<PlayTask>[];
  syncs: RecordPatch<AudienceSync>[];
}

/** Marks the play removed, cancels its open tasks and flags its syncs to stop. The reason stays on the play (XC-004). */
export function removePlay(assignmentId: string, ledger: PlayLedger, on: string, reason = '', by = ''): PlayRemoval {
  const why = reason.trim();
  return {
    assignment: {
      id: assignmentId,
      patch: { status: 'Removed', removedOn: on, ...(why ? { removedReason: why } : {}), ...(by ? { removedBy: by } : {}) },
    },
    tasks: ledger.tasks
      .filter((t) => t.assignmentId === assignmentId && t.status === 'Open')
      .map((t) => ({ id: t.id, patch: { status: 'Cancelled' } })),
    syncs: ledger.syncs
      .filter((s) => s.assignmentId === assignmentId && s.status === 'Syncing')
      .map((s) => ({ id: s.id, patch: { status: 'Stopping' } })),
  };
}

function nextCycleAt(sync: AudienceSync): string {
  const from = Date.parse(sync.lastSyncAt ?? sync.startedAt);
  return new Date(from + SYNC_CYCLE_MINUTES * 60_000).toISOString();
}

/**
 * One sync cycle. A running sync pushes its audience; a stopping one pushes
 * nothing and stops, which is the "within one sync cycle" of FR-2.3.04.
 */
export function runSyncCycle(syncs: AudienceSync[]): RecordPatch<AudienceSync>[] {
  return syncs.flatMap((sync): RecordPatch<AudienceSync>[] => {
    if (sync.status === 'Stopped') return [];
    const at = nextCycleAt(sync);
    return [
      sync.status === 'Stopping'
        ? { id: sync.id, patch: { status: 'Stopped', stoppedAt: at } }
        : { id: sync.id, patch: { cyclesRun: sync.cyclesRun + 1, lastSyncAt: at } },
    ];
  });
}

/** A shared account carries each brand's own plays. */
export function assignmentsForBrand(
  assignments: PlayAssignment[],
  accountId: string,
  brandId: string | undefined,
): PlayAssignment[] {
  return assignments.filter(
    (a) => a.accountId === accountId && (!brandId || a.brandId === brandId),
  );
}

/* ------------------------------------------------------------------ */
/* FR-2.3.05 engagement timeline                                       */
/* ------------------------------------------------------------------ */

export interface TouchFilter {
  channel: TouchChannel | 'all';
  role: BuyingRole | 'all';
  brandId?: string;
}

/** Newest first. A filter on one channel leaves only that channel's touches. */
export function timelineFor(
  touches: AccountTouch[],
  accountId: string,
  filter: TouchFilter,
): AccountTouch[] {
  return touches
    .filter(
      (t) =>
        t.accountId === accountId &&
        (filter.channel === 'all' || t.channel === filter.channel) &&
        (filter.role === 'all' || t.buyingRole === filter.role) &&
        (!filter.brandId || t.brandId === filter.brandId),
    )
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date, DEFAULT_LOCALE) || a.id.localeCompare(b.id, DEFAULT_LOCALE),
    );
}

/* ------------------------------------------------------------------ */
/* FR-2.3.06 pipeline                                                  */
/* ------------------------------------------------------------------ */

export function opportunityStatus(stage: OpportunityStage): OpportunityStatus {
  if (stage === 'Closed won') return 'Won';
  return stage === 'Closed lost' ? 'Lost' : 'Open';
}

export function toUsd(value: number, currency: string): number {
  return Math.round(value * usdPerUnit(currency));
}

export function fmtMoney(value: number, currency: string): string {
  return fmtMoneyIn(value, currency);
}

export function intentDelta(account: Pick<Account, 'intentTrend'>): number {
  const { intentTrend } = account;
  return intentTrend.length < 2 ? 0 : intentTrend[intentTrend.length - 1] - intentTrend[0];
}

export function isIntentRising(account: Pick<Account, 'intentTrend'>): boolean {
  return intentDelta(account) >= RISING_INTENT_POINTS;
}

export function opportunitiesFor(
  opportunities: Opportunity[],
  accountId: string,
  brandId?: string,
): Opportunity[] {
  return opportunities.filter(
    (o) => o.accountId === accountId && (!brandId || o.brandId === brandId),
  );
}

/** FR-2.3.06: rising intent and no open pipeline. Gone once one is open. */
export function showsPipelineSuggestion(
  account: Pick<Account, 'id' | 'intentTrend'>,
  opportunities: Opportunity[],
  brandId?: string,
): boolean {
  const open = opportunitiesFor(opportunities, account.id, brandId).some(
    (o) => opportunityStatus(o.stage) === 'Open',
  );
  return isIntentRising(account) && !open;
}

export interface PipelineTotals {
  count: number;
  usd: number;
}

export function pipelineSummary(
  opportunities: Opportunity[],
): Record<OpportunityStatus, PipelineTotals> {
  const totals: Record<OpportunityStatus, PipelineTotals> = {
    Open: { count: 0, usd: 0 },
    Won: { count: 0, usd: 0 },
    Lost: { count: 0, usd: 0 },
  };
  for (const opportunity of opportunities) {
    const bucket = totals[opportunityStatus(opportunity.stage)];
    bucket.count += 1;
    bucket.usd += toUsd(opportunity.value, opportunity.currency);
  }
  return totals;
}

export interface OpportunityDraft {
  name: string;
  brandId: string;
  stage: OpportunityStage;
  value: string;
  closeDate: string;
}

export function validateOpportunityDraft(
  draft: OpportunityDraft,
): FieldErrors<'name' | 'brandId' | 'value' | 'closeDate'> {
  const errors: FieldErrors<'name' | 'brandId' | 'value' | 'closeDate'> = {};
  if (draft.name.trim() === '') errors.name = 'Enter the opportunity name.';
  if (draft.brandId === '') errors.brandId = 'Choose a brand.';
  if (!(Number(draft.value) > 0)) errors.value = 'Enter a value above zero.';
  if (draft.closeDate === '') errors.closeDate = 'Enter the expected close date.';
  return errors;
}

/** A local record standing in for the Salesforce create call. */
export function opportunityFromDraft(
  accountId: string,
  draft: OpportunityDraft,
  existing: Opportunity[],
  edb: EnterpriseDB = getEnterpriseDB(),
): Opportunity {
  const id = nextRecordIds(existing, 'OPP-', 1)[0];
  return {
    id,
    accountId,
    brandId: draft.brandId,
    name: draft.name.trim(),
    stage: draft.stage,
    value: Number(draft.value),
    currency: reportingCurrency(draft.brandId, edb),
    closeDate: draft.closeDate,
    crmRef: `SF-${id.slice(4)}`,
  };
}

function reportingCurrency(brandId: string, edb: EnterpriseDB): string {
  return edb.brandProfiles.find((b) => b.brandId === brandId)?.reportingCurrency ?? 'USD';
}

/* ------------------------------------------------------------------ */
/* Change history                                                      */
/* ------------------------------------------------------------------ */

/** Every record id that belongs to an account, for its change history. */
export function accountRecordIds(
  accountId: string,
  rows: PlayLedger & {
    contacts: AccountContact[];
    plans: AccountPlan[];
    opportunities: Opportunity[];
    /** ACC-003: a logged customer meeting is part of the account's history. */
    touches?: AccountTouch[];
  },
): Set<string> {
  const owned = [
    ...rows.contacts,
    ...rows.plans,
    ...rows.assignments,
    ...rows.tasks,
    ...rows.syncs,
    ...rows.opportunities,
    ...(rows.touches ?? []),
  ].filter((row) => row.accountId === accountId);
  return new Set([accountId, ...owned.map((row) => row.id)]);
}

/** The audited changes to those records, newest first. */
export function accountAuditEntries(
  records: AuditRecord[],
  recordIds: ReadonlySet<string>,
): AuditRecord[] {
  return records
    .filter((r) => r.action.startsWith('accounts.') && recordIds.has(r.entityId))
    .sort((a, b) => b.at.localeCompare(a.at, DEFAULT_LOCALE));
}

/* ------------------------------------------------------------------ */
/* Per-pack language                                                   */
/* ------------------------------------------------------------------ */

type RegionCode = 'AMER' | 'EMEA' | 'APAC' | 'MENA';

interface AccountRow {
  name: string;
  industry: string;
  staff: number;
  region: RegionCode;
  city: string;
  country: string;
  tier: 1 | 2 | 3;
  /** Name of an earlier row in the table. */
  parent?: string;
  /** ACC-004. A domestic chain's second site, in its own country, in place of the regional pick. */
  secondCity?: string;
}

interface PackLanguage {
  accounts: AccountRow[];
  titles: Record<BuyingRole, string> & { other: string };
  /** Persona names, resolved to that pack's ids when seeding. */
  personas: Partial<Record<BuyingRole, string>>;
  /** `{brand}` and `{account}` are filled in per plan. */
  objective: string;
  /** ACC-001. B2B unless the pack's accounts are trade accounts. */
  flavour?: AccountsFlavour;
  /** Plan milestones in date order, where the pack's differ from the B2B ones. */
  milestones?: readonly string[];
  /** Trade facts per account name. */
  trade?: readonly TradeAccountRow[];
}

const PACK_LANGUAGE: Record<DemoPackId, PackLanguage> = {
  default: {
    objective: 'Land {brand} across {account} and reach a signed multi-year agreement by year end',
    titles: {
      'Economic buyer': 'Chief Information Officer',
      Champion: 'Head of Security Operations',
      'Technical evaluator': 'Principal Security Architect',
      'End user': 'Network Operations Lead',
      other: 'Procurement Manager',
    },
    personas: {
      'Economic buyer': 'Security-first Sanjay',
      Champion: 'Evaluating Elke',
      'Technical evaluator': 'Evaluating Elke',
    },
    accounts: [
      { name: 'Meridian Trust Bank', industry: 'Banking', staff: 38_000, region: 'EMEA', city: 'Frankfurt', country: 'Germany', tier: 1 },
      { name: 'Meridian Trust Insurance', industry: 'Insurance', staff: 6_200, region: 'EMEA', city: 'Vienna', country: 'Austria', tier: 2, parent: 'Meridian Trust Bank' },
      { name: 'Halden Freight Systems', industry: 'Logistics', staff: 21_000, region: 'EMEA', city: 'Rotterdam', country: 'Netherlands', tier: 1 },
      { name: 'Castellan Health Network', industry: 'Healthcare', staff: 54_000, region: 'AMER', city: 'Boston', country: 'United States', tier: 1 },
      { name: 'Ironbridge Manufacturing', industry: 'Industrial manufacturing', staff: 17_500, region: 'AMER', city: 'Pittsburgh', country: 'United States', tier: 1 },
      { name: 'Ironbridge Robotics', industry: 'Industrial automation', staff: 2_400, region: 'AMER', city: 'Detroit', country: 'United States', tier: 3, parent: 'Ironbridge Manufacturing' },
      { name: 'Nordhaven Port Authority', industry: 'Public sector', staff: 3_100, region: 'EMEA', city: 'Gothenburg', country: 'Sweden', tier: 2 },
      { name: 'Bluepeak Telecom', industry: 'Telecommunications', staff: 12_800, region: 'APAC', city: 'Singapore', country: 'Singapore', tier: 2 },
      { name: 'Arclight Aerospace', industry: 'Aerospace and defence', staff: 26_000, region: 'AMER', city: 'Seattle', country: 'United States', tier: 2 },
      { name: 'Sablewood Energy', industry: 'Utilities', staff: 8_700, region: 'APAC', city: 'Melbourne', country: 'Australia', tier: 2 },
      { name: 'Kaito Semiconductor', industry: 'Semiconductors', staff: 14_200, region: 'APAC', city: 'Osaka', country: 'Japan', tier: 3 },
      { name: 'Tessera Retail Holdings', industry: 'Retail', staff: 31_000, region: 'EMEA', city: 'Milan', country: 'Italy', tier: 3 },
      { name: 'Orchard Street Capital', industry: 'Asset management', staff: 950, region: 'AMER', city: 'Toronto', country: 'Canada', tier: 3 },
      { name: 'Copper Ridge Mining', industry: 'Mining', staff: 7_600, region: 'APAC', city: 'Perth', country: 'Australia', tier: 3 },
    ],
  },
  renewable: {
    objective: 'Secure {account} as a named {brand} partner before the next procurement round',
    titles: {
      'Economic buyer': 'Chief Investment Officer',
      Champion: 'Director of Procurement',
      'Technical evaluator': 'Head of Grid Engineering',
      'End user': 'Asset Operations Manager',
      other: 'Commercial Counsel',
    },
    personas: {
      'Economic buyer': 'Sovereign Development Authority',
      Champion: 'Utility Procurement Lead',
      'Technical evaluator': 'Utility Procurement Lead',
    },
    accounts: [
      { name: 'Al-Qasr Development Authority', industry: 'Sovereign development', staff: 4_200, region: 'MENA', city: 'Riyadh', country: 'Saudi Arabia', tier: 1 },
      { name: 'Al-Qasr Water and Power', industry: 'Utilities', staff: 9_600, region: 'MENA', city: 'Jeddah', country: 'Saudi Arabia', tier: 2, parent: 'Al-Qasr Development Authority' },
      { name: 'Nordlys Transmission', industry: 'Grid operations', staff: 5_400, region: 'EMEA', city: 'Oslo', country: 'Norway', tier: 1 },
      { name: 'Iberia Sol Utilities', industry: 'Utilities', staff: 11_800, region: 'EMEA', city: 'Madrid', country: 'Spain', tier: 1 },
      { name: 'Cascadia Public Power', industry: 'Utilities', staff: 7_300, region: 'AMER', city: 'Portland', country: 'United States', tier: 1 },
      { name: 'Lone Mesa Electric Cooperative', industry: 'Utility cooperative', staff: 860, region: 'AMER', city: 'Albuquerque', country: 'United States', tier: 3 },
      { name: 'Rheintal Stadtwerke', industry: 'Municipal utilities', staff: 2_100, region: 'EMEA', city: 'Freiburg', country: 'Germany', tier: 2 },
      { name: 'Hoshi Grid Services', industry: 'Grid operations', staff: 6_100, region: 'APAC', city: 'Fukuoka', country: 'Japan', tier: 2 },
      { name: 'Pilbara Range Mining', industry: 'Mining', staff: 15_400, region: 'APAC', city: 'Perth', country: 'Australia', tier: 2 },
      { name: 'Tasman Renewables Trust', industry: 'Independent power production', staff: 640, region: 'APAC', city: 'Auckland', country: 'New Zealand', tier: 3 },
      { name: 'Hyperion Data Campus', industry: 'Data centres', staff: 3_300, region: 'AMER', city: 'Phoenix', country: 'United States', tier: 2 },
      { name: 'Hyperion Data Campus Ireland', industry: 'Data centres', staff: 420, region: 'EMEA', city: 'Dublin', country: 'Ireland', tier: 3, parent: 'Hyperion Data Campus' },
      { name: 'Red Sea Industrial Zone', industry: 'Industrial parks', staff: 1_800, region: 'MENA', city: 'Yanbu', country: 'Saudi Arabia', tier: 3 },
      { name: 'Atlas Steel Works', industry: 'Heavy industry', staff: 9_200, region: 'MENA', city: 'Casablanca', country: 'Morocco', tier: 3 },
    ],
  },
  cloud: {
    objective: 'Move core workloads at {account} to {brand} under an executive-sponsored migration plan',
    titles: {
      'Economic buyer': 'Chief Information Officer',
      Champion: 'VP Engineering',
      'Technical evaluator': 'Principal Platform Engineer',
      'End user': 'Site Reliability Lead',
      other: 'FinOps Manager',
    },
    personas: {
      'Economic buyer': 'CISO',
      Champion: 'VP Engineering',
      'Technical evaluator': 'Platform Engineer',
      'End user': 'Platform Engineer',
    },
    accounts: [
      { name: 'Najd Digital Authority', industry: 'Public sector', staff: 5_200, region: 'MENA', city: 'Riyadh', country: 'Saudi Arabia', tier: 1 },
      { name: 'Najd National Health Cloud', industry: 'Public health', staff: 1_400, region: 'MENA', city: 'Riyadh', country: 'Saudi Arabia', tier: 2, parent: 'Najd Digital Authority' },
      { name: 'Fenwick Mutual Bank', industry: 'Banking', staff: 24_000, region: 'EMEA', city: 'Edinburgh', country: 'United Kingdom', tier: 1 },
      { name: 'Brightline Payments', industry: 'Financial technology', staff: 3_600, region: 'AMER', city: 'Austin', country: 'United States', tier: 1 },
      { name: 'Quillon Software', industry: 'Software', staff: 1_900, region: 'AMER', city: 'Toronto', country: 'Canada', tier: 2 },
      { name: 'Tidewater Retail Group', industry: 'Retail', staff: 47_000, region: 'AMER', city: 'Charlotte', country: 'United States', tier: 1 },
      { name: 'Tidewater Logistics', industry: 'Logistics', staff: 8_200, region: 'AMER', city: 'Savannah', country: 'United States', tier: 3, parent: 'Tidewater Retail Group' },
      { name: 'Oku Mobility', industry: 'Automotive', staff: 19_000, region: 'APAC', city: 'Nagoya', country: 'Japan', tier: 2 },
      { name: 'Aarau Private Bank', industry: 'Private banking', staff: 2_300, region: 'EMEA', city: 'Zurich', country: 'Switzerland', tier: 2 },
      { name: 'Pan-Sahel Telecom', industry: 'Telecommunications', staff: 9_800, region: 'EMEA', city: 'Dakar', country: 'Senegal', tier: 3 },
      { name: 'Harbourline Media', industry: 'Media', staff: 2_700, region: 'APAC', city: 'Sydney', country: 'Australia', tier: 2 },
      { name: 'Cobalt Genomics', industry: 'Life sciences', staff: 1_200, region: 'AMER', city: 'San Diego', country: 'United States', tier: 3 },
      { name: 'Aster Aviation', industry: 'Aviation', staff: 13_500, region: 'MENA', city: 'Doha', country: 'Qatar', tier: 3 },
      { name: 'Wendelstein Re', industry: 'Reinsurance', staff: 3_100, region: 'EMEA', city: 'Munich', country: 'Germany', tier: 3 },
    ],
  },
  lifesciences: {
    objective: 'Secure formulary and programme access for {brand} at {account} this financial year',
    titles: {
      'Economic buyer': 'Chief Medical Officer',
      Champion: 'Head of Clinical Services',
      'Technical evaluator': 'Formulary Pharmacist',
      'End user': 'Clinical Nurse Specialist',
      other: 'Procurement Officer',
    },
    personas: {
      'Economic buyer': 'Hospital Formulary Payer',
      Champion: 'Treating Oncologist',
      'Technical evaluator': 'Hospital Formulary Payer',
      'End user': 'Treating Oncologist',
    },
    accounts: [
      { name: 'Al-Nakheel National Immunisation Programme', industry: 'Public health', staff: 2_600, region: 'MENA', city: 'Riyadh', country: 'Saudi Arabia', tier: 1 },
      { name: 'Al-Nakheel Central Hospital', industry: 'Hospitals', staff: 7_100, region: 'MENA', city: 'Riyadh', country: 'Saudi Arabia', tier: 2, parent: 'Al-Nakheel National Immunisation Programme' },
      { name: 'St Brennan University Hospital', industry: 'Academic medical centre', staff: 9_400, region: 'EMEA', city: 'Dublin', country: 'Ireland', tier: 1 },
      { name: 'Institut Belledonne', industry: 'Cancer centre', staff: 3_200, region: 'EMEA', city: 'Grenoble', country: 'France', tier: 1 },
      { name: 'Great Lakes Oncology Network', industry: 'Oncology network', staff: 5_800, region: 'AMER', city: 'Chicago', country: 'United States', tier: 1 },
      { name: 'Great Lakes Cancer Center Detroit', industry: 'Cancer centre', staff: 1_100, region: 'AMER', city: 'Detroit', country: 'United States', tier: 3, parent: 'Great Lakes Oncology Network' },
      { name: 'Pacific Crest Health System', industry: 'Integrated delivery network', staff: 28_000, region: 'AMER', city: 'Portland', country: 'United States', tier: 2 },
      { name: 'Keystone Health Purchasing Alliance', industry: 'Group purchasing', staff: 640, region: 'AMER', city: 'Philadelphia', country: 'United States', tier: 2 },
      { name: 'Nordic Vaccine Procurement Office', industry: 'Public procurement', staff: 180, region: 'EMEA', city: 'Copenhagen', country: 'Denmark', tier: 2 },
      { name: 'Sakura Medical University', industry: 'Academic medical centre', staff: 6_300, region: 'APAC', city: 'Kyoto', country: 'Japan', tier: 2 },
      { name: 'Straits Public Health Agency', industry: 'Public health', staff: 2_900, region: 'APAC', city: 'Singapore', country: 'Singapore', tier: 3 },
      { name: 'Southern Cross Oncology', industry: 'Oncology network', staff: 1_500, region: 'APAC', city: 'Brisbane', country: 'Australia', tier: 3 },
      { name: 'Gulf Health Procurement Cooperative', industry: 'Public procurement', staff: 240, region: 'MENA', city: 'Manama', country: 'Bahrain', tier: 3 },
      { name: 'Western Cape Provincial Health', industry: 'Public health', staff: 12_000, region: 'EMEA', city: 'Cape Town', country: 'South Africa', tier: 3 },
    ],
  },
  /*
   * Meridian: retailer trade accounts for Sparkle Dish, the one mixed brand (consumer SKUs
   * plus retailer trade accounts, per the Marketing Tool Demo tab). Only partners that list
   * Sparkle Dish in Master Data are here; tiers follow their contract values in the Legal
   * register. The two child accounts (an online and a convenience banner) and every staff
   * count and city are invented. The data set has no B2B personas yet, so none are named.
   */
  cpg: {
    flavour: 'trade',
    milestones: ['Range review agreed', 'Promotion calendar agreed', 'Joint business plan signed', 'New SKU listing approved'],
    trade: CPG_TRADE_ACCOUNTS,
    objective: 'Agree the {brand} listings, promotion calendar and joint business plan with {account} for the festive season',
    titles: {
      'Economic buyer': 'Head of Category, Home Care',
      Champion: 'Category Buyer, Dishwash',
      'Technical evaluator': 'Replenishment and Supply Manager',
      'End user': 'Store Operations Lead',
      other: 'Trade Finance Manager',
    },
    personas: {},
    accounts: [
      { name: 'Bazaar Square', industry: 'Modern trade retail', staff: 38_000, region: 'APAC', city: 'Mumbai', country: 'India', tier: 1, secondCity: 'Pune' },
      { name: 'Daily Fresh Grocers', industry: 'Grocery retail', staff: 52_000, region: 'EMEA', city: 'Leeds', country: 'United Kingdom', tier: 1, secondCity: 'Bristol' },
      { name: 'ValuePoint Discount', industry: 'Discount retail', staff: 21_000, region: 'EMEA', city: 'Birmingham', country: 'United Kingdom', tier: 1, secondCity: 'Glasgow' },
      { name: 'Bazaar Square Online', industry: 'Online grocery', staff: 2_400, region: 'APAC', city: 'Bengaluru', country: 'India', tier: 2, parent: 'Bazaar Square', secondCity: 'Hyderabad' },
      { name: 'Daily Fresh Express', industry: 'Convenience retail', staff: 9_000, region: 'EMEA', city: 'Manchester', country: 'United Kingdom', tier: 2, parent: 'Daily Fresh Grocers', secondCity: 'Liverpool' },
      { name: 'Shree Ganesh Distributors', industry: 'Traditional trade distribution', staff: 900, region: 'APAC', city: 'Pune', country: 'India', tier: 3, secondCity: 'Nashik' },
    ],
  },
  /*
   * Harbourline: corporate accounts (Aster Residences, RT-CRP) and MICE clients (Meridian
   * Meetings, RT-CRP and RT-GDS) in the data set's markets. The data set names no
   * account, so the companies, industries, sizes and tiers are invented and fictional.
   * Persona names are the data set's (PS-B2B-01 to PS-B2B-03); it has no technical
   * evaluator persona, so that role maps to none. All five markets are EMEA in this
   * module's region codes.
   */
  hospitality: {
    objective: 'Contract {account} for {brand} with an agreed rate and a room-night or event commitment by year end',
    titles: {
      'Economic buyer': 'Head of Travel and Procurement',
      Champion: 'Events and Offsites Manager',
      'Technical evaluator': 'Travel Risk and Compliance Lead',
      'End user': 'Frequent Business Traveller',
      other: 'Executive Assistant',
    },
    personas: {
      'Economic buyer': 'Corporate travel buyer',
      Champion: 'Event champion',
      'End user': 'Conference delegate',
    },
    accounts: [
      { name: 'Elbstrand Logistics', industry: 'Logistics', staff: 9_400, region: 'EMEA', city: 'Hamburg', country: 'Germany', tier: 1 },
      { name: 'Elbstrand Port Services', industry: 'Port services', staff: 1_800, region: 'EMEA', city: 'Bremen', country: 'Germany', tier: 3, parent: 'Elbstrand Logistics' },
      { name: 'Kanaalzicht Insurance', industry: 'Insurance', staff: 6_200, region: 'EMEA', city: 'Amsterdam', country: 'Netherlands', tier: 1 },
      { name: 'Thamesgate Consulting', industry: 'Professional services', staff: 4_300, region: 'EMEA', city: 'London', country: 'United Kingdom', tier: 1 },
      { name: 'Bramley Medical Devices', industry: 'Medical devices', staff: 3_100, region: 'EMEA', city: 'Cambridge', country: 'United Kingdom', tier: 2 },
      { name: 'Limmatquai Private Bank', industry: 'Private banking', staff: 2_400, region: 'EMEA', city: 'Zurich', country: 'Switzerland', tier: 1 },
      { name: 'Limmatquai Asset Management', industry: 'Asset management', staff: 600, region: 'EMEA', city: 'Geneva', country: 'Switzerland', tier: 3, parent: 'Limmatquai Private Bank' },
      { name: 'Birsfeld Pharma', industry: 'Pharmaceuticals', staff: 12_500, region: 'EMEA', city: 'Basel', country: 'Switzerland', tier: 1 },
      { name: 'Spreebogen Mobility', industry: 'Automotive', staff: 18_000, region: 'EMEA', city: 'Berlin', country: 'Germany', tier: 2 },
      { name: 'Polderwerk Engineering', industry: 'Engineering', staff: 5_200, region: 'EMEA', city: 'Rotterdam', country: 'Netherlands', tier: 2 },
      { name: 'Andalucia Tech Association', industry: 'Industry association', staff: 300, region: 'EMEA', city: 'Malaga', country: 'Spain', tier: 3 },
      { name: 'Carver Street Legal', industry: 'Legal services', staff: 1_100, region: 'EMEA', city: 'London', country: 'United Kingdom', tier: 2 },
      { name: 'Noordzee Energy Traders', industry: 'Energy trading', staff: 2_900, region: 'EMEA', city: 'Amsterdam', country: 'Netherlands', tier: 3 },
      { name: 'Glarner Precision Watches', industry: 'Luxury goods', staff: 1_500, region: 'EMEA', city: 'Zurich', country: 'Switzerland', tier: 2 },
    ],
  },
  /*
   * Halvern: the data set's customers RT-01 to RT-04, distributors DS-01 and DS-02 and
   * prospects ACC-101 to ACC-103 (Marketing Tool Demo, SC-02). Industry, staff, city and
   * tier are invented; the data set gives none of them. The four markets are all EMEA in
   * this module's region codes. ACC-101 stays blocked until LR-005 closes.
   */
  itservices: {
    objective: 'Grow {brand} at {account} through the monthly service review and a signed renewal by year end',
    titles: {
      'Economic buyer': 'Head of Procurement',
      Champion: 'Head of IT Operations',
      'Technical evaluator': 'Infrastructure Architect',
      'End user': 'Service Desk Lead',
      other: 'IT Finance Manager',
    },
    personas: {
      'Economic buyer': 'Procurement buyer',
      Champion: 'IT champion',
      'Technical evaluator': 'Technical evaluator',
      'End user': 'Operations end user',
    },
    accounts: [
      { name: 'Nordlicht Industrie AG', industry: 'Industrial manufacturing', staff: 18_500, region: 'EMEA', city: 'Hanover', country: 'Germany', tier: 1 },
      { name: 'Seine Logistique SAS', industry: 'Logistics', staff: 9_200, region: 'EMEA', city: 'Rouen', country: 'France', tier: 1 },
      { name: 'Zeeland Health NV', industry: 'Healthcare', staff: 6_400, region: 'EMEA', city: 'Middelburg', country: 'Netherlands', tier: 1 },
      { name: 'Thames Retail Group Ltd', industry: 'Retail', staff: 22_000, region: 'EMEA', city: 'London', country: 'United Kingdom', tier: 1 },
      { name: 'Brightpath Distribution GmbH', industry: 'IT distribution', staff: 1_100, region: 'EMEA', city: 'Düsseldorf', country: 'Germany', tier: 2 },
      { name: 'Rivage Channel SARL', industry: 'IT distribution', staff: 640, region: 'EMEA', city: 'Nantes', country: 'France', tier: 2 },
      { name: 'French public sector body', industry: 'Public sector', staff: 4_800, region: 'EMEA', city: 'Paris', country: 'France', tier: 3 },
      { name: 'Dutch healthcare group', industry: 'Healthcare', staff: 7_900, region: 'EMEA', city: 'Rotterdam', country: 'Netherlands', tier: 2 },
      { name: 'German manufacturer', industry: 'Industrial manufacturing', staff: 3_300, region: 'EMEA', city: 'Stuttgart', country: 'Germany', tier: 3 },
    ],
  },
};

const NAME_POOLS: Record<RegionCode, { first: string[]; last: string[] }> = {
  AMER: {
    first: ['Olivia', 'Marcus', 'Camila', 'Ethan', 'Renee', 'Mateus', 'Dana', 'Luis'],
    last: ['Bennett', 'Carvalho', 'Hughes', 'Ortega', 'Sinclair', 'Tran', 'Whitaker', 'Zamora'],
  },
  EMEA: {
    first: ['Anneliese', 'Pieter', 'Claire', 'Matteo', 'Freya', 'Tomasz', 'Nia', 'Lars'],
    last: ['Brandt', 'De Vries', 'Fontaine', 'Lindqvist', 'Moretti', 'Nowak', 'Osei', 'Vogel'],
  },
  APAC: {
    first: ['Haruto', 'Mei', 'Arjun', 'Sakura', 'Liam', 'Ananya', 'Jia', 'Kenji'],
    last: ['Chua', 'Fujimoto', 'Iyer', 'Kwon', 'Nguyen', 'Sato', 'Tan', 'Walker'],
  },
  MENA: {
    first: ['Layla', 'Omar', 'Rana', 'Tariq', 'Huda', 'Yousef', 'Salma', 'Karim'],
    last: ['Al-Amri', 'Al-Harthy', 'Bin Saleh', 'Darwish', 'El-Sayed', 'Mansour', 'Nasser', 'Rahman'],
  },
};

const SECOND_SITE: Record<RegionCode, { city: string; country: string }[]> = {
  AMER: [{ city: 'Denver', country: 'United States' }, { city: 'Mexico City', country: 'Mexico' }],
  EMEA: [{ city: 'Lisbon', country: 'Portugal' }, { city: 'Warsaw', country: 'Poland' }],
  APAC: [{ city: 'Seoul', country: 'South Korea' }, { city: 'Bengaluru', country: 'India' }],
  MENA: [{ city: 'Abu Dhabi', country: 'United Arab Emirates' }, { city: 'Amman', country: 'Jordan' }],
};

const FIT_BANDS: Record<AccountTier, [number, number]> = {
  'Tier 1': [80, 96],
  'Tier 2': [62, 79],
  'Tier 3': [40, 61],
};

const OPPORTUNITY_BASE: Record<AccountTier, number> = {
  'Tier 1': 900_000,
  'Tier 2': 350_000,
  'Tier 3': 120_000,
};

const TOUCHES_PER_TIER: Record<AccountTier, number> = { 'Tier 1': 12, 'Tier 2': 8, 'Tier 3': 5 };

/** Latest touch falls this many days before the demo clock. */
const LAST_TOUCH_DAYS: Record<AccountTier, [number, number]> = {
  'Tier 1': [1, 6],
  'Tier 2': [2, 14],
  'Tier 3': [8, 35],
};

const TOUCH_WINDOW_DAYS = 84;

const TOUCH_COPY: Record<TouchChannel, string[]> = {
  email: ['Opened the nurture email', 'Clicked through from the briefing email'],
  social: ['Engaged with a sponsored post', 'Clicked a sponsored post'],
  web: ['Read the solution overview', 'Viewed the pricing and contact pages'],
  event: ['Attended the session', 'Registered for the session'],
  sales: ['Discovery call with the account team', 'Follow-up call on next steps'],
};

const MILESTONES: { title: string; offsetDays: number }[] = [
  { title: 'Buying committee mapped and sponsor confirmed', offsetDays: -45 },
  { title: 'Executive briefing held', offsetDays: -9 },
  { title: 'Commercial proposal reviewed by the economic buyer', offsetDays: 21 },
  { title: 'Joint success plan signed off', offsetDays: 60 },
];

/* ------------------------------------------------------------------ */
/* Seed builders                                                       */
/* ------------------------------------------------------------------ */

const pad = (n: number, width = 3): string => String(n).padStart(width, '0');

/** A stable integer in [low, high]. */
const between = (key: string, low: number, high: number): number =>
  low + Math.floor(stableFraction(key) * (high - low + 1));

const pickFrom = <T>(items: T[], key: string): T =>
  items[Math.floor(stableFraction(key) * items.length)];

/** Which rows carry the demo situations FR-2.3.02, .03 and .06 need on screen. */
function demoSituations(rows: AccountRow[]) {
  const ofTier = (tier: AccountRow['tier']) =>
    rows.flatMap((row, index) => (row.tier === tier ? [index] : []));
  const [one, two, three] = [ofTier(1), ofTier(2), ofTier(3)];
  return {
    risingWithPipeline: one[0],
    overduePlan: one[1],
    reviewDuePlan: one[2],
    risingNoPipeline: two[0],
    missingRoles: new Map<number, BuyingRole>([
      [one[1], 'Technical evaluator'],
      [two[1], 'Economic buyer'],
      [three[0], 'End user'],
    ]),
  };
}

/** Six weekly readings from `score - rise` to `score`. */
function buildIntentTrend(key: string, score: number, rise: number): number[] {
  return Array.from({ length: 6 }, (_, week) => {
    const edge = week === 0 || week === 5;
    const wobble = edge ? 0 : Math.round((stableFraction(`${key}:${week}`) - 0.5) * 3);
    return score - Math.round((rise * (5 - week)) / 5) + wobble;
  });
}

function unitOfBrand(db: SeedDB, brandId: string): string {
  const counts = new Map<string, number>();
  for (const campaign of db.campaigns) {
    if (campaign.brandId !== brandId) continue;
    counts.set(campaign.businessUnitId, (counts.get(campaign.businessUnitId) ?? 0) + 1);
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return ranked[0]?.[0] ?? db.businessUnits[0].id;
}

/** Owners are people who can open this page, so an owner can act on the record. */
function ownerRotation(db: SeedDB): string[] {
  const holder = (role: AppRole) => db.stakeholders.find((s) => s.role === role)?.id;
  const rotation = (
    ['Campaign Manager', 'Brand Manager', 'Campaign Manager', 'CMO', 'Brand Manager'] as const
  ).flatMap((role) => holder(role) ?? []);
  return rotation.length > 0 ? rotation : [db.stakeholders[0].id];
}

function buildAccounts(pack: DemoPackId, db: SeedDB, edb: EnterpriseDB): Account[] {
  const rows = PACK_LANGUAGE[pack].accounts;
  const situations = demoSituations(rows);
  const eligible = db.brands.map((b) => b.id).filter((id) => showsAccounts(businessModelOf(id, edb)));
  const b2b = eligible.filter((id) => businessModelOf(id, edb) === 'B2B');
  const mixed = eligible.filter((id) => businessModelOf(id, edb) === 'mixed');
  // B2B brands carry most accounts; a pack with one still gets a full list.
  const brandPool = [...b2b, ...b2b, ...b2b, ...mixed];
  const owners = ownerRotation(db);

  const accounts: Account[] = [];
  rows.forEach((row, index) => {
    const id = `ACC-${pad(index + 1)}`;
    const key = `${pack}:${id}`;
    const parent = accounts.find((a) => a.name === row.parent);
    const firstWord = row.name.split(' ')[0];
    const namedInCampaign = db.campaigns.find(
      (c) => c.name.includes(firstWord) && brandPool.includes(c.brandId),
    );
    const primary =
      parent?.brandIds[0] ?? namedInCampaign?.brandId ?? brandPool[index % brandPool.length];
    const partner = brandPool.find((brandId) => brandId !== primary);
    const brandIds = !parent && index % 6 === 0 && partner ? [primary, partner] : [primary];
    const tier = ACCOUNT_TIERS[row.tier - 1];
    const [fitLow, fitHigh] = FIT_BANDS[tier];

    const rising =
      index === situations.risingNoPipeline || index === situations.risingWithPipeline;
    const intentScore = rising ? between(`${key}:intent`, 68, 82) : between(`${key}:intent`, 28, 76);
    const rise = rising ? between(`${key}:rise`, 14, 22) : between(`${key}:rise`, -9, 8);

    /* A company pack's regions are its markets, named by country, not the four world
       regions the rows are written in. The row's country then finds its market. */
    const region =
      db.regions.find((r) => r.code === row.region) ??
      db.regions.find((r) => r.name === row.country) ??
      db.regions[0];
    const second = row.secondCity
      ? { city: row.secondCity, country: row.country }
      : pickFrom(SECOND_SITE[row.region], `${key}:site`);

    accounts.push({
      id,
      name: row.name,
      industry: row.industry,
      employees: row.staff,
      fitScore: between(`${key}:fit`, fitLow, fitHigh),
      intentScore,
      intentTrend: buildIntentTrend(key, intentScore, rise),
      tier,
      ownerStakeholderId: owners[index % owners.length],
      lastActivity: TODAY,
      brandIds,
      businessUnitId: unitOfBrand(db, primary),
      regionId: region.id,
      parentAccountId: parent?.id,
      sites: [
        { id: `${id}-S1`, name: `${row.city} headquarters`, city: row.city, country: row.country, kind: 'Headquarters' },
        {
          id: `${id}-S2`,
          name: `${second.city} office`,
          city: second.city,
          country: second.country,
          kind: row.tier === 1 ? 'Regional office' : 'Operations site',
        },
      ],
    });
  });
  return accounts;
}

function emailFor(name: string, accountName: string): string {
  const slug = (text: string) => text.toLowerCase().replace(/[^a-z]+/g, '');
  const [first, ...rest] = name.split(' ');
  const domain = slug(accountName.split(' ').slice(0, 2).join(''));
  return `${slug(first)}.${slug(rest.join(''))}@${domain}.example`;
}

/** Longest address a role-named contact gets (ACC-004): "category.buyer@grocery.example". */
const ROLE_EMAIL_MAX = 39;

/**
 * ACC-004. A company that names no one gives each contact a role mailbox: the title's first
 * and last word at the account's own word ("Synthetic" dropped, for a company that still uses it), numbered when a title repeats.
 */
function roleEmailFor(title: string, accountName: string, repeat: number): string {
  const slug = (text: string) => text.toLowerCase().replace(/[^a-z]+/g, '');
  const words = title.split(',')[0].split(' ').map(slug).filter(Boolean);
  /* "Grocery Group B" is grocerygroup, its "Convenience" arm groceryconvenience. */
  const own = accountName.split(' ').map(slug).filter((w) => w.length > 1 && w !== 'synthetic');
  const domain = `${own[0] ?? 'account'}${own.length > 1 ? own[own.length - 1] : ''}.example`;
  const suffix = repeat > 0 ? String(repeat + 1) : '';
  const long = `${words[0]}.${words[words.length - 1]}${suffix}`;
  const local = words.length > 1 && long.length + 1 + domain.length <= ROLE_EMAIL_MAX ? long : `${words[words.length - 1]}${suffix}`;
  return `${local}@${domain}`;
}

function buildContacts(
  pack: DemoPackId,
  accounts: Account[],
  db: SeedDB,
  personaByRole: Partial<Record<BuyingRole, string>>,
): AccountContact[] {
  const language = PACK_LANGUAGE[pack];
  const { missingRoles } = demoSituations(language.accounts);
  const perRegion = new Map<RegionCode, number>();
  const contacts: AccountContact[] = [];

  /* ACC-004: two role mailboxes at one company never share an address. */
  const uniqueEmail = (email: string): string => {
    const [local, domain] = email.split('@');
    let candidate = email;
    for (let n = 2; contacts.some((c) => c.email === candidate); n += 1) candidate = `${local}${n}@${domain}`;
    return candidate;
  };
  const add = (account: Account, role: BuyingRole | null): void => {
    const code = language.accounts.find((r) => r.name === account.name)?.region ?? 'AMER';
    const n = perRegion.get(code) ?? 0;
    perRegion.set(code, n + 1);
    const { first, last } = NAME_POOLS[code];
    const title = role ? language.titles[role] : language.titles.other;
    const sameTitle = contacts.filter((c) => c.accountId === account.id && c.title === title).length;
    // Walks all 64 pairings before repeating one.
    const name = namesNoIndividuals(pack)
      ? `${title}, ${account.name}${sameTitle > 0 ? ` (${sameTitle + 1})` : ''}`
      : `${first[n % 8]} ${last[(Math.floor(n / 8) + 3 * n) % 8]}`;
    contacts.push({
      id: `CON-${pad(contacts.length + 1)}`,
      accountId: account.id,
      name,
      title: role ? language.titles[role] : language.titles.other,
      email: namesNoIndividuals(pack) ? uniqueEmail(roleEmailFor(title, account.name, sameTitle)) : emailFor(name, account.name),
      buyingRole: role,
      personaId: role ? personaByRole[role] : undefined,
      engagement: 'Not engaged',
      lastTouch: null,
    });
  };

  accounts.forEach((account, index) => {
    for (const role of BUYING_ROLES) {
      if (missingRoles.get(index) !== role) add(account, role);
    }
    if (account.tier !== 'Tier 3') add(account, null);
  });
  return contacts;
}

function campaignForTouch(
  db: SeedDB,
  account: Account,
  date: string,
  key: string,
  eligibleBrands: Set<string>,
): Campaign | undefined {
  const running = db.campaigns.filter(
    (c) =>
      c.campaignType !== 'internal' &&
      c.startDate <= date &&
      !['Draft', 'Planned', 'Cancelled'].includes(c.status) &&
      eligibleBrands.has(c.brandId),
  );
  const own = running.filter((c) => account.brandIds.includes(c.brandId));
  const local = own.filter((c) => c.regionIds.includes(account.regionId));
  const pool = local.length > 0 ? local : own.length > 0 ? own : running;
  return pool.length > 0 ? pickFrom(pool, key) : undefined;
}

function buildTouches(
  pack: DemoPackId,
  accounts: Account[],
  contacts: AccountContact[],
  db: SeedDB,
  edb: EnterpriseDB,
): AccountTouch[] {
  const eligibleBrands = new Set(
    db.brands.map((b) => b.id).filter((id) => showsAccounts(businessModelOf(id, edb))),
  );
  const { risingNoPipeline } = demoSituations(PACK_LANGUAGE[pack].accounts);
  const touches: AccountTouch[] = [];

  accounts.forEach((account, accountIndex) => {
    const people = contacts.filter((c) => c.accountId === account.id && c.buyingRole !== null);
    const count = TOUCHES_PER_TIER[account.tier];
    const [low, high] = LAST_TOUCH_DAYS[account.tier];
    const newest =
      accountIndex === risingNoPipeline ? 2 : between(`${pack}:${account.id}:recent`, low, high);

    for (let step = 0; step < count; step += 1) {
      const id = `TCH-${pad(touches.length + 1, 4)}`;
      const channel = TOUCH_CHANNELS[(step + accountIndex) % TOUCH_CHANNELS.length];
      const date = addDays(TODAY, -(newest + Math.round((step * TOUCH_WINDOW_DAYS) / count)));
      // Anonymous web visits resolve to the account, not to a person.
      const person = channel === 'web' && step % 2 === 0 ? null : people[step % people.length];
      const campaign = campaignForTouch(db, account, date, `${pack}:${id}`, eligibleBrands);
      touches.push({
        id,
        accountId: account.id,
        brandId:
          campaign && account.brandIds.includes(campaign.brandId)
            ? campaign.brandId
            : account.brandIds[0],
        channel,
        date,
        summary: TOUCH_COPY[channel][step % 2],
        campaignId: campaign?.id,
        contactId: person?.id ?? null,
        buyingRole: person?.buyingRole ?? null,
      });
    }
  });
  return touches;
}

/**
 * ACC-002. A trade account's plays reach its customer contacts and the shoppers in its
 * stores. A paid play's creative goes to the Brand Manager, then Claims Counsel.
 */
function tradePlayLibrary(eventName: string): Play[] {
  const approvals: PlayTaskTemplate[] = [
    { title: 'Approve the ad creative', dueInDays: 7, approver: 'brand' },
    { title: 'Clear the ad claims', dueInDays: 10, approver: 'legal' },
  ];
  return [
    {
      id: 'PLY-001',
      name: 'Shopper ads around the stores',
      kind: 'Ads',
      description: "Paid social aimed at shoppers near the account's stores.",
      destinationKinds: ['social'],
      taskTemplates: [{ title: 'Confirm the target stores', dueInDays: 3 }, ...approvals],
    },
    {
      id: 'PLY-002',
      name: 'Retailer site search ads',
      kind: 'Ads',
      description: "Sponsored listings on the retailer's own site and app.",
      destinationKinds: ['social', 'web'],
      taskTemplates: [{ title: 'Choose the search terms', dueInDays: 3 }, ...approvals],
    },
    {
      id: 'PLY-003',
      name: 'Category buyer briefing email',
      kind: 'Email',
      description: 'A short briefing series for the category buyer and category head.',
      destinationKinds: ['email'],
      taskTemplates: [
        { title: 'Tailor the briefing to the account', dueInDays: 4 },
        { title: 'Confirm send windows with the owner', dueInDays: 8 },
      ],
    },
    {
      id: 'PLY-004',
      name: 'Range review pack',
      kind: 'Email',
      description: 'Sell-out and distribution proof points the category buyer can take to the range review.',
      destinationKinds: ['email'],
      taskTemplates: [{ title: 'Choose the proof points to share', dueInDays: 5 }],
    },
    {
      id: 'PLY-005',
      name: `Invitation to ${eventName}`,
      kind: 'Event invitation',
      description: "A personal invitation for the account's customer contacts.",
      destinationKinds: ['event', 'email'],
      taskTemplates: [
        { title: 'Confirm the invitee list', dueInDays: 3 },
        { title: 'Send personal invitations', dueInDays: 6 },
        { title: 'Book a meeting slot at the event', dueInDays: 14 },
      ],
    },
    {
      id: 'PLY-006',
      name: 'Store visit sequence',
      kind: 'Sales outreach',
      description: 'A coordinated store visit and call sequence from the account team.',
      destinationKinds: ['email', 'web'],
      taskTemplates: [
        { title: 'Brief the account team', dueInDays: 2 },
        { title: 'Log the first store visit', dueInDays: 7 },
      ],
    },
  ];
}

function buildPlayLibrary(db: SeedDB, flavour: AccountsFlavour): Play[] {
  const upcoming = db.events
    .filter((e) => e.startDate >= TODAY)
    .sort((a, b) => a.startDate.localeCompare(b.startDate, DEFAULT_LOCALE))[0];
  const eventName = upcoming?.name ?? 'the next flagship event';
  if (flavour === 'trade') return tradePlayLibrary(eventName);
  return [
    {
      id: 'PLY-001',
      name: 'Buying committee ads',
      kind: 'Ads',
      description: 'Sponsored posts aimed at the named buying committee.',
      destinationKinds: ['social'],
      taskTemplates: [
        { title: 'Confirm the target contact list', dueInDays: 3 },
        { title: 'Approve the ad creative', dueInDays: 7 },
      ],
    },
    {
      id: 'PLY-002',
      name: 'Site retargeting ads',
      kind: 'Ads',
      description: 'Retarget people from this account who visited the site.',
      destinationKinds: ['social', 'web'],
      taskTemplates: [{ title: 'Review the retargeting audience', dueInDays: 5 }],
    },
    {
      id: 'PLY-003',
      name: 'Executive briefing email',
      kind: 'Email',
      description: 'A short briefing series for the economic buyer and champion.',
      destinationKinds: ['email'],
      taskTemplates: [
        { title: 'Tailor the briefing to the account', dueInDays: 4 },
        { title: 'Confirm send windows with the owner', dueInDays: 8 },
      ],
    },
    {
      id: 'PLY-004',
      name: 'Champion nurture sequence',
      kind: 'Email',
      description: 'Proof points the champion can pass around internally.',
      destinationKinds: ['email'],
      taskTemplates: [{ title: 'Choose the proof points to share', dueInDays: 5 }],
    },
    {
      id: 'PLY-005',
      name: `Invitation to ${eventName}`,
      kind: 'Event invitation',
      description: 'A personal invitation for the buying committee.',
      destinationKinds: ['event', 'email'],
      taskTemplates: [
        { title: 'Confirm the invitee list', dueInDays: 3 },
        { title: 'Send personal invitations', dueInDays: 6 },
        { title: 'Book a meeting slot at the event', dueInDays: 14 },
      ],
    },
    {
      id: 'PLY-006',
      name: 'Sales outreach sequence',
      kind: 'Sales outreach',
      description: 'A coordinated call and email sequence from the account team.',
      destinationKinds: ['email', 'web'],
      taskTemplates: [
        { title: 'Brief the account team', dueInDays: 2 },
        { title: 'Log the first outreach call', dueInDays: 7 },
      ],
    },
  ];
}

/** Seeded through the same rules the page calls, so seed and runtime agree. */
function buildPlays(
  pack: DemoPackId,
  accounts: Account[],
  contacts: AccountContact[],
  library: Play[],
  edb: EnterpriseDB,
): PlayLedger {
  const { reviewDuePlan } = demoSituations(PACK_LANGUAGE[pack].accounts);
  const ledger: PlayLedger = { assignments: [], tasks: [], syncs: [] };
  /* ACC-002: a governed company's paid plays start on the page, where the approvers are
     routed, so its seed holds only the plays that need no approval. */
  const seedable = governsPaidPlays(pack) ? library.filter((p) => !isPaidPlay(p)) : library;

  const place = (account: Account, play: Play, brandId: string, daysAgo: number): string => {
    const assignedOn = addDays(TODAY, -daysAgo);
    const made = assignPlay(
      {
        account,
        play,
        brandId,
        ownerStakeholderId: account.ownerStakeholderId,
        memberCount: contacts.filter((c) => c.accountId === account.id).length,
        assignedOn,
      },
      ledger,
      edb,
    );
    ledger.assignments.push(made.assignment);
    ledger.tasks.push(
      ...made.tasks.map((task) => ({
        ...task,
        status: task.dueDate < TODAY ? ('Done' as const) : task.status,
      })),
    );
    ledger.syncs.push(
      ...made.syncs.map((sync) => ({
        ...sync,
        cyclesRun: daysAgo * Math.round(1440 / SYNC_CYCLE_MINUTES),
        lastSyncAt: `${TODAY}T23:45:00Z`,
      })),
    );
    return made.assignment.id;
  };

  accounts.forEach((account, index) => {
    if (account.tier === 'Tier 3') return;
    if (account.tier === 'Tier 2' && index % 2 === 0) return;
    const days = between(`${pack}:${account.id}:play`, 5, 30);
    account.brandIds.forEach((brandId, brandIndex) => {
      place(account, seedable[(index + brandIndex * 2) % seedable.length], brandId, days);
    });
  });

  // One finished example, so a stopped sync is on screen before anyone acts.
  const stopped = accounts[reviewDuePlan];
  const removedId = place(stopped, seedable[seedable.length - 1], stopped.brandIds[0], 40);
  const removedOn = addDays(TODAY, -6);
  const removal = removePlay(removedId, ledger, removedOn);
  ledger.assignments = applyPatches(ledger.assignments, [removal.assignment]);
  ledger.tasks = applyPatches(ledger.tasks, removal.tasks);
  ledger.syncs = applyPatches(
    ledger.syncs,
    removal.syncs.map(({ id, patch }) => ({
      id,
      patch: { ...patch, lastSyncAt: `${removedOn}T08:45:00Z` },
    })),
  );
  ledger.syncs = applyPatches(
    ledger.syncs,
    runSyncCycle(ledger.syncs.filter((s) => s.assignmentId === removedId)),
  );
  return ledger;
}

function buildPlans(
  pack: DemoPackId,
  accounts: Account[],
  contacts: AccountContact[],
  db: SeedDB,
): AccountPlan[] {
  const language = PACK_LANGUAGE[pack];
  const { overduePlan, reviewDuePlan } = demoSituations(language.accounts);
  const brandName = (id: string) => brandLabel(db.brands, id);

  return accounts.flatMap((account, index): AccountPlan[] => {
    if (account.tier !== 'Tier 1') return [];
    const id = `PLN-${pad(index + 1)}`;
    const reviewAge = index === reviewDuePlan ? 41 : between(`${pack}:${id}:review`, 6, 24);
    return [
      {
        id,
        accountId: account.id,
        objective: language.objective
          .replace('{brand}', brandName(account.brandIds[0]))
          .replace('{account}', account.name),
        ownerStakeholderId: account.ownerStakeholderId,
        targetStakeholderIds: contacts
          .filter(
            (c) =>
              c.accountId === account.id &&
              (c.buyingRole === 'Economic buyer' || c.buyingRole === 'Champion'),
          )
          .map((c) => c.id),
        lastReviewedOn: addDays(TODAY, -reviewAge),
        milestones: MILESTONES.map((milestone, step) => {
          const title = language.milestones?.[step] ?? milestone.title;
          const dueDate = addDays(TODAY, milestone.offsetDays);
          const isDue = milestone.offsetDays < 0;
          // The one left open past its date is the amber one on screen.
          const left = index === overduePlan && step === 1;
          return {
            id: `${id}-M${step + 1}`,
            title,
            dueDate,
            completedOn: isDue && !left ? addDays(dueDate, -2) : null,
          };
        }),
      },
    ];
  });
}

function buildOpportunities(
  pack: DemoPackId,
  accounts: Account[],
  db: SeedDB,
  edb: EnterpriseDB,
): Opportunity[] {
  const { risingNoPipeline } = demoSituations(PACK_LANGUAGE[pack].accounts);
  const opportunities: Opportunity[] = [];

  const add = (account: Account, stage: OpportunityStage, label: string): void => {
    const id = `OPP-${pad(opportunities.length + 1)}`;
    const key = `${pack}:${id}`;
    const brandId = account.brandIds[opportunities.length % account.brandIds.length];
    const products = edb.products.filter((p) => p.brandId === brandId && p.status === 'Active');
    const brand = brandLabel(db.brands, brandId);
    const subject = products.length > 0 ? pickFrom(products, `${key}:product`).name : brand;
    const raw = OPPORTUNITY_BASE[account.tier] * (0.6 + stableFraction(`${key}:value`) * 0.9);
    const open = opportunityStatus(stage) === 'Open';
    opportunities.push({
      id,
      accountId: account.id,
      brandId,
      name: `${subject} ${label}`,
      stage,
      value: Math.round(raw / 5_000) * 5_000,
      currency: reportingCurrency(brandId, edb),
      closeDate: addDays(TODAY, open ? between(`${key}:close`, 20, 150) : -between(`${key}:close`, 15, 200)),
      crmRef: `SF-${pad(opportunities.length + 1)}`,
    });
  };

  accounts.forEach((account, index) => {
    if (index === risingNoPipeline) {
      add(account, 'Closed lost', 'pilot');
      return;
    }
    const stage = pickFrom([...OPEN_STAGES], `${pack}:${account.id}:stage`);
    if (account.tier === 'Tier 1') {
      add(account, stage, 'expansion');
      add(account, 'Closed won', 'initial agreement');
    } else if (account.tier === 'Tier 2') {
      if (index % 2 === 0) add(account, stage, 'agreement');
      else add(account, 'Closed lost', 'evaluation');
    } else if (index % 3 === 0) {
      add(account, stage, 'pilot');
    }
  });
  return opportunities;
}

/** ACC-001. The pack's trade rows, joined to the accounts by name. */
function buildTrade(pack: DemoPackId, accounts: Account[]): TradeAccountFacts[] {
  return (PACK_LANGUAGE[pack].trade ?? []).flatMap(({ accountName, ...facts }) => {
    const account = accounts.find((a) => a.name === accountName);
    return account ? [{ accountId: account.id, ...facts }] : [];
  });
}

function resolvePersonas(pack: DemoPackId, db: SeedDB): Partial<Record<BuyingRole, string>> {
  const byRole: Partial<Record<BuyingRole, string>> = {};
  for (const role of BUYING_ROLES) {
    const name = PACK_LANGUAGE[pack].personas[role];
    const persona = db.customerPersonas.find((p) => p.name === name);
    if (persona) byRole[role] = persona.id;
  }
  return byRole;
}

function build(pack: DemoPackId): AccountsSeed {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const personaByRole = resolvePersonas(pack, db);
  const accounts = buildAccounts(pack, db, edb);
  const people = buildContacts(pack, accounts, db, personaByRole);
  const touches = buildTouches(pack, accounts, people, db, edb);

  const newest = (rows: AccountTouch[]): string | null =>
    rows.reduce<string | null>((max, t) => (!max || t.date > max ? t.date : max), null);
  const contacts = people.map((contact) => {
    const lastTouch = newest(touches.filter((t) => t.contactId === contact.id));
    return { ...contact, lastTouch, engagement: engagementFor(lastTouch) };
  });
  const scored = accounts.map((account) => ({
    ...account,
    lastActivity: newest(touches.filter((t) => t.accountId === account.id)) ?? TODAY,
  }));

  const playLibrary = buildPlayLibrary(db, accountsFlavour(pack));
  return {
    accounts: scored,
    contacts,
    plans: buildPlans(pack, scored, contacts, db),
    playLibrary,
    ...buildPlays(pack, scored, contacts, playLibrary, edb),
    opportunities: buildOpportunities(pack, scored, db, edb),
    touches,
    personaByRole,
    trade: buildTrade(pack, scored),
  };
}

const cache = new Map<DemoPackId, AccountsSeed>();

/** The M2.3 seed for a pack, defaulting to the active one. */
export function getAccountsSeed(pack: DemoPackId = activeDemoPackId()): AccountsSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const built = build(pack);
  cache.set(pack, built);
  return built;
}

/** Every foreign key in the seed against its pack. Empty means healthy. */
export function assertAccountLinks(seed: AccountsSeed, db: SeedDB, edb: EnterpriseDB): string[] {
  const problems: string[] = [];
  const has = (rows: ReadonlyArray<{ id: string }>, id: string | undefined): boolean =>
    rows.some((row) => row.id === id);
  const accountBound = [
    ...seed.contacts,
    ...seed.plans,
    ...seed.assignments,
    ...seed.tasks,
    ...seed.syncs,
    ...seed.opportunities,
    ...seed.touches,
  ];

  for (const account of seed.accounts) {
    if (!has(db.stakeholders, account.ownerStakeholderId)) problems.push(`${account.id} -> owner`);
    if (!has(db.businessUnits, account.businessUnitId)) problems.push(`${account.id} -> unit`);
    if (!has(db.regions, account.regionId)) problems.push(`${account.id} -> region`);
    if (account.parentAccountId && !has(seed.accounts, account.parentAccountId)) {
      problems.push(`${account.id} -> parent`);
    }
    for (const brandId of account.brandIds) {
      if (!has(db.brands, brandId)) problems.push(`${account.id} -> brand ${brandId}`);
      if (!showsAccounts(businessModelOf(brandId, edb))) {
        problems.push(`${account.id} sits on B2C brand ${brandId}`);
      }
    }
  }
  for (const row of accountBound) {
    if (!has(seed.accounts, row.accountId)) problems.push(`${row.id} -> account`);
  }
  for (const contact of seed.contacts) {
    if (contact.personaId && !has(db.customerPersonas, contact.personaId)) {
      problems.push(`${contact.id} -> persona`);
    }
  }
  for (const plan of seed.plans) {
    if (!has(db.stakeholders, plan.ownerStakeholderId)) problems.push(`${plan.id} -> owner`);
    for (const id of plan.targetStakeholderIds) {
      if (!has(seed.contacts, id)) problems.push(`${plan.id} -> contact ${id}`);
    }
  }
  for (const assignment of seed.assignments) {
    if (!has(seed.playLibrary, assignment.playId)) problems.push(`${assignment.id} -> play`);
    if (!has(db.brands, assignment.brandId)) problems.push(`${assignment.id} -> brand`);
  }
  for (const row of [...seed.tasks, ...seed.syncs]) {
    if (!has(seed.assignments, row.assignmentId)) problems.push(`${row.id} -> assignment`);
  }
  for (const sync of seed.syncs) {
    if (!has(edb.channelProfiles, sync.destinationId)) problems.push(`${sync.id} -> channel`);
  }
  for (const opportunity of seed.opportunities) {
    if (!has(db.brands, opportunity.brandId)) problems.push(`${opportunity.id} -> brand`);
  }
  for (const facts of seed.trade) {
    if (!has(seed.accounts, facts.accountId)) problems.push(`trade ${facts.accountId} -> account`);
  }
  for (const touch of seed.touches) {
    if (touch.campaignId && !has(db.campaigns, touch.campaignId)) {
      problems.push(`${touch.id} -> campaign`);
    }
    if (touch.contactId && !has(seed.contacts, touch.contactId)) {
      problems.push(`${touch.id} -> contact`);
    }
  }
  return problems;
}
