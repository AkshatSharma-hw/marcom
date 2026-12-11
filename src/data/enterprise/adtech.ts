/**
 * M7.3 AdTech and Programmatic Activation: media lines funded from approved channel
 * lines, ad audience uploads, bid and frequency controls, the daily monitor and the
 * conversion return.
 *
 * Every rule and every acceptance check is a pure function here, so a test can prove
 * it and the page only commits the result. Nothing leaves the browser: no ad platform
 * or tracker exists, so uploads, delivery and conversions are local and labelled.
 *
 * Four things are worth knowing before changing this file:
 *   - Money. `approvedMaximum` (M5.1) is the ceiling for a brand and channel, shared
 *     by every media line on it. `budgetVerdict` is the only place that compares
 *     against it, and `deliverableSpend` keeps simulated delivery under it.
 *   - Consent. `uploadAudience` is the ad-upload half of FR-X1.03. Its context carries
 *     the `graphConsent` view, so a withdrawal on a merged profile still stops a row.
 *   - Bid rules. M9.2 has none, so `BidRule` lives here, one per `Program`. A line
 *     reaches its program through its campaign, and with no open program it has no
 *     guardrail, so a bid change is blocked rather than left unchecked.
 *   - Conversions. M8.1 reads `adtech.conversions` as `ConversionRecord` rows. `kind`
 *     is always the output of `classifyConversion`, never typed in.
 */

import { fmtMoneyIn, heldToShown, usdPerUnit } from '@/lib/money';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import type { AppRole, Campaign, Notification, SeedDB, Stakeholder } from '@/data/types';
import { agencyScopeForRole, type AgencyScope } from '@/lib/agencyScope';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDate, fmtDateShort } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { withOrgRights } from '@/lib/orgRoles';
import { OWN_DECISION_REFUSAL, isOwnDecision } from './orgApproval';
import { fmtMoney, getAccountsSeed } from './accounts';
import { getChannelCreativeSeed, type ChannelRegisterEntry } from './channelCreative';
import {
  approvedLines, approvedMaximum, getChannelsSeed, moneyHint, reachUnit, visibleBrandIds,
  type ChannelLine, type DraftErrors,
} from './channels';
import { MASK, filterByConsent, getCustomerDataSeed, type Connector, type EnforcementLogEntry } from './customerData';
import { AGENCY_MASKED_FIELD } from '@/lib/restricted';
import { freezeRefusal, type FreezeIncident, type FreezeSubject } from '@/lib/crisisFreeze';
import {
  activationCheck, audienceMembers, canManageAudiences, cdpDestinations, getCustomersSeed, graphConsent, syncBlockers,
  type AudienceContext, type AudienceRule, type CdpAudience,
} from './customers';
import { businessModelOf, getEnterpriseDB } from './index';
import { getLoopSeed, type Program } from './loop';
import { getPlanningSeed } from './planning';
import { addDays } from './programs';
import { ENTERPRISE_CURRENCY, currencyOf, type GovernedTileView } from './scorecard';
import { splitExact, stableFraction } from './strategy';
import type { BusinessModel, EnterpriseDB } from './types';

/** Fixed so M8.1 can read the conversions. */
export const ADTECH_COLLECTIONS = {
  lines: 'adtech.lines',
  budgetChanges: 'adtech.budgetChanges',
  uploads: 'adtech.uploads',
  bidRules: 'adtech.bidRules',
  dailyFacts: 'adtech.dailyFacts',
  clicks: 'adtech.clicks',
  conversions: 'adtech.conversions',
  feeds: 'adtech.feeds',
  invoices: 'adtech.invoices',
} as const;

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's programmatic specialist: sets up lines, bids and uploads. */
export const PROGRAMMATIC_SPECIALIST_ROLE: AppRole = 'Campaign Manager';
/** The spec's paid media lead, here. M5.1 maps the same words to the Campaign Manager's plan edits. */
export const MEDIA_BUDGET_APPROVER_ROLE: AppRole = 'CMO';
/** The spec's agency buyer: edits in platform, on assigned campaigns only. */
export const AGENCY_BUYER_ROLE: AppRole = 'Agency User';
/** The spec's finance role: reviews invoices. */
export const INVOICE_REVIEWER_ROLE: AppRole = 'Executive';

export const ADTECH_ROLE_NOTE =
  'The Paid Media Manager approves budget changes within brand lines, as do the VP of Digital Marketing and the CMO. The Media Buyer works on bids and placements, and the Performance Marketing Analyst reads results. The programmatic specialist is the Campaign Manager. The agency buyer is the Agency User, on assigned campaigns only. Finance is the Executive, who reviews invoices.';

/**
 * XC-003. What an agency reads in place of the role note: the note names the client's
 * approvers and finance, which an outside agency does not see, as on Campaign execution.
 */
export function adtechAgencyNote(agencyName: string | null): string {
  return `Showing the media lines on campaigns assigned to ${agencyName ?? 'your agency'}. Budget and spend figures are not shown to agencies.`;
}

export interface AdtechAccess {
  role: AppRole;
  actorBrandIds: readonly string[];
  /** Null unless the role is agency-restricted. */
  agency: AgencyScope | null;
  /**
   * ADT-009. Whether the person's agency buys media. A creative agency reads delivery on
   * its campaigns and changes nothing; left out, an agency is taken to buy media.
   */
  agencyBuysMedia?: boolean;
}

/** ADT-009. An agency capability that makes it a media buyer rather than a creative shop. */
const MEDIA_BUYING_CAPABILITIES: readonly string[] = ['media-buying', 'paid-media', 'paid-social', 'retail-media', 'programmatic', 'hcp-programmatic'];

export function agencyBuysMedia(agency: { capabilities: readonly string[] } | undefined): boolean {
  return Boolean(agency?.capabilities.some((c) => MEDIA_BUYING_CAPABILITIES.includes(c)));
}

const holdsBrand = (access: Pick<AdtechAccess, 'role' | 'actorBrandIds'>, brandId: string): boolean =>
  access.role === MEDIA_BUDGET_APPROVER_ROLE || access.actorBrandIds.includes(brandId);

export function canSetUpLine(access: Pick<AdtechAccess, 'role' | 'actorBrandIds'>, brandId: string): boolean {
  return (
    access.role === MEDIA_BUDGET_APPROVER_ROLE ||
    (access.role === PROGRAMMATIC_SPECIALIST_ROLE && holdsBrand(access, brandId))
  );
}

/** M7.3: the VP of Digital Marketing and the Paid Media Manager decide within brand lines. */
const BUDGET_DECISION_ROLES: readonly AppRole[] = withOrgRights<AppRole>([MEDIA_BUDGET_APPROVER_ROLE], 'adtech', 'A');
/** M7.3: the Media Buyer tunes bids and placements, and never a budget line. */
const CONTROL_EDIT_ROLES: readonly AppRole[] = withOrgRights<AppRole>([], 'adtech', 'E');

export function canDecideBudget(role: AppRole): boolean {
  return BUDGET_DECISION_ROLES.includes(role);
}

/** Bids, caps and pausing. The agency buyer has these on assigned campaigns only. */
export function canEditControls(access: AdtechAccess, line: Pick<MediaLine, 'brandId' | 'campaignId'>): boolean {
  if (access.role === AGENCY_BUYER_ROLE) {
    if (access.agencyBuysMedia === false) return false;
    return access.agency?.campaignIds.has(line.campaignId) ?? false;
  }
  if (CONTROL_EDIT_ROLES.includes(access.role)) return access.actorBrandIds.includes(line.brandId);
  return canSetUpLine(access, line.brandId);
}

/**
 * ADT-007 (**Assumption**): the Paid Media Manager pauses and resumes the lines of the brands
 * it holds, as well as everyone who edits the controls. Bids and caps stay with them.
 */
export function canPauseLine(access: AdtechAccess, line: Pick<MediaLine, 'brandId' | 'campaignId'>): boolean {
  if (canEditControls(access, line)) return true;
  return access.role === PAID_MEDIA_APPROVER_ROLE && access.actorBrandIds.includes(line.brandId);
}

export function canSetBidRules(role: AppRole): boolean {
  return role === MEDIA_BUDGET_APPROVER_ROLE;
}

export function canUploadAudience(access: Pick<AdtechAccess, 'role' | 'actorBrandIds'>, brandId: string): boolean {
  const allowed = canManageAudiences(access.role) || access.role === MEDIA_BUDGET_APPROVER_ROLE;
  return allowed && holdsBrand(access, brandId);
}

/** ADT-007 (**Assumption**): the Paid Media Manager retries a failed upload on the brands it holds. */
export function canRetryUpload(access: Pick<AdtechAccess, 'role' | 'actorBrandIds'>, brandId: string): boolean {
  if (canUploadAudience(access, brandId)) return true;
  return access.role === PAID_MEDIA_APPROVER_ROLE && access.actorBrandIds.includes(brandId);
}

export function canReviewInvoices(role: AppRole): boolean {
  return role === INVOICE_REVIEWER_ROLE;
}

/** Agencies get delivery and bids on their campaigns: no audiences, plans or invoices. */
export function agencyHidesTab(role: AppRole): boolean {
  return role === AGENCY_BUYER_ROLE;
}

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

export const BUY_TYPES = ['Account-based ads', 'Professional networks', 'Programmatic', 'Retail media', 'Social'] as const;
export type BuyType = (typeof BUY_TYPES)[number];

const B2B_BUYS: readonly BuyType[] = ['Account-based ads', 'Professional networks'];
const B2C_BUYS: readonly BuyType[] = ['Programmatic', 'Retail media', 'Social'];

/**
 * Scenario coverage: a brand buys the media its business model buys. ADT-004: on a pack
 * that sells through retailers (`tradeAccounts`), a mixed brand's accounts are retail
 * chains, not targets, so it buys consumer media only: no account-based ads.
 */
export function buyTypesFor(model: BusinessModel, tradeAccounts = false): BuyType[] {
  if (model === 'B2B') return [...B2B_BUYS];
  if (model === 'B2C' || tradeAccounts) return [...B2C_BUYS];
  return [...BUY_TYPES];
}

export const BID_STRATEGIES = ['Fixed CPM', 'Target CPA', 'Maximise conversions', 'Maximise reach'] as const;
export type BidStrategy = (typeof BID_STRATEGIES)[number];

export type MediaLineStatus = 'Draft' | 'Active' | 'Paused';

/** One paid media buy on a campaign, drawing on an approved channel line. */
export interface MediaLine {
  id: string;
  /** XC-004: why the line was last paused, as the person who paused it wrote it. */
  pauseReason?: string;
  name: string;
  brandId: string;
  campaignId: string;
  /** ChannelRegisterEntry id. Its approved M5.1 lines are this line's ceiling. */
  channelId: string;
  buyType: BuyType;
  /** Empty when the line sells no one product. */
  productId: string;
  /** CdpAudience id. Empty until one is chosen. */
  audienceId: string;
  /** The approved amount in the brand's reporting currency. Zero until first approved. */
  budget: number;
  /** ISO dates */
  flightStart: string;
  flightEnd: string;
  status: MediaLineStatus;
  bidStrategy: BidStrategy;
  /** Bid ceiling per thousand impressions, in the brand's reporting currency. */
  bidAmount: number;
  dailyCap: number;
  /** Impressions per person per week. */
  frequencyCap: number;
  ownerStakeholderId: string;
}

export type BudgetChangeStatus = 'Pending' | 'Approved' | 'Rejected';

/** A budget moving on a line. The first budget on a new line is one of these too. */
export interface BudgetChange {
  id: string;
  lineId: string;
  brandId: string;
  fromAmount: number;
  toAmount: number;
  reason: string;
  requestedBy: string;
  /** ISO date */
  requestedOn: string;
  status: BudgetChangeStatus;
  decidedBy: string;
  decidedOn: string;
  /** WF-010: the decider's reason. Required on a rejection, and sent to the requester. */
  decisionNote?: string;
}

/** FR-7.3.03. M9.2 holds no bid rules, so they sit here, one per program. */
export interface BidRule {
  id: string;
  /** Program id, from `LOOP_COLLECTIONS.programs`. */
  programId: string;
  maxBid: number;
  maxDailyCap: number;
  maxFrequency: number;
  strategies: BidStrategy[];
}

export type UploadStatus = 'Completed' | 'Failed';

/** One simulated upload of an audience to an ad platform. */
export interface AudienceUpload {
  id: string;
  audienceId: string;
  brandId: string;
  destinationId: string;
  status: UploadStatus;
  /** ISO timestamp on the demo clock */
  at: string;
  attempt: number;
  retryOf?: string;
  checked: number;
  uploaded: number;
  removedForConsent: number;
  /** Built only from what the consent gate allowed. */
  uploadedIds: string[];
  /** Distinct accounts behind the uploaded rows, for SC-07. Zero for a consumer list. */
  accountsCovered: number;
  matched: number;
  /** Null until rows have reached the platform. */
  matchRatePct: number | null;
  failureCode?: string;
  failureReason?: string;
}

/** What one line delivered on one day. */
export interface AdDailyFact {
  id: string;
  lineId: string;
  brandId: string;
  /** ISO date */
  date: string;
  spend: number;
  impressions: number;
  clicks: number;
}

/** A click the simulated tracker kept, so a conversion has something to match. */
export interface AdClick {
  id: string;
  lineId: string;
  /** ISO timestamp */
  at: string;
}

export type ConversionKind = 'Click-through' | 'View-through';

/**
 * FR-7.3.05. One conversion returned by simulated server-side tracking. M8.1 reads
 * these from `adtech.conversions`.
 */
export interface ConversionRecord {
  id: string;
  lineId: string;
  brandId: string;
  campaignId: string;
  /** ChannelRegisterEntry id, so attribution reads the same channel as M5.1. */
  channelId: string;
  /** Empty when the line sells no one product. */
  productId: string;
  /** ISO timestamp */
  at: string;
  /** The click id the event carried. Empty when it carried none. */
  clickId: string;
  /** The output of `classifyConversion`. */
  kind: ConversionKind;
  /** In the brand's reporting currency. */
  value: number;
  /** SC-07. */
  unit: 'account' | 'individual';
  /** Account id on an account-counted row, otherwise empty. */
  accountId: string;
  source: string;
}

export type FeedState = 'Live' | 'Held';

/** Scenario coverage: product feeds run per product. */
export interface ProductFeed {
  id: string;
  productId: string;
  brandId: string;
  items: number;
  /** ISO timestamp */
  lastSyncAt: string;
}

export type InvoiceStatus = 'Awaiting review' | 'Reviewed' | 'Queried';

/** A supplier's bill for a line, for the finance review. */
export interface MediaInvoice {
  id: string;
  lineId: string;
  brandId: string;
  supplier: string;
  /** ISO date. Delivery up to and including this day is what the bill covers. */
  periodEnd: string;
  amount: number;
  status: InvoiceStatus;
  reviewerStakeholderId: string;
  reviewedOn: string;
  /** FIN-018. Why finance accepted the variance or queried the supplier. */
  reviewNote?: string;
}

/* ------------------------------------------------------------------ */
/* Access and scope                                                    */
/* ------------------------------------------------------------------ */

/** SC-04 and FR-X5.04. An agency sees its assigned campaigns and nothing else. */
export function linesVisibleTo(
  lines: readonly MediaLine[],
  access: AdtechAccess,
  brands: readonly { id: string }[],
): MediaLine[] {
  if (access.role === AGENCY_BUYER_ROLE) {
    return lines.filter((l) => access.agency?.campaignIds.has(l.campaignId) ?? false);
  }
  const held = new Set(visibleBrandIds(access.role, access.actorBrandIds, brands));
  return lines.filter((l) => held.has(l.brandId));
}

export interface AdtechScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

/** A line carries its unit and region through its campaign. */
export function lineInScope(
  line: Pick<MediaLine, 'brandId' | 'campaignId'>,
  scope: AdtechScope,
  campaigns: readonly Pick<Campaign, 'id' | 'businessUnitId' | 'regionIds'>[],
): boolean {
  if (scope.brandId && line.brandId !== scope.brandId) return false;
  if (!scope.businessUnitId && !scope.regionId) return true;
  const campaign = campaigns.find((c) => c.id === line.campaignId);
  if (!campaign) return false;
  if (scope.businessUnitId && campaign.businessUnitId !== scope.businessUnitId) return false;
  return !scope.regionId || campaign.regionIds.includes(scope.regionId);
}

/* ------------------------------------------------------------------ */
/* FR-7.3.01 Campaign budget set-up                                    */
/* ------------------------------------------------------------------ */

const toNumber = (text: string): number | null => {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
};

const total = (values: readonly number[]): number => values.reduce((n, v) => n + v, 0);

export interface FundingOption {
  channelId: string;
  name: string;
  maximum: number;
}

/**
 * What can fund media for a brand: a paid channel holding an approved line. A plan
 * line approved in M5.1 appears here at once, and a reopened one drops out.
 */
export function fundingOptions(
  channelLines: readonly ChannelLine[],
  channels: readonly Pick<ChannelRegisterEntry, 'id' | 'name' | 'peso'>[],
  brandId: string,
): FundingOption[] {
  const ids = [...new Set(approvedLines(channelLines, brandId).map((l) => l.channelId))];
  return ids.flatMap((channelId) => {
    const channel = channels.find((c) => c.id === channelId);
    if (channel?.peso !== 'Paid') return [];
    return [{ channelId, name: channel.name, maximum: approvedMaximum(channelLines, brandId, channelId) }];
  });
}

/**
 * ADT-003. The register channel kind each buy is paid from: a programmatic line from
 * programmatic display, retail media from retail media, social from paid social.
 */
export const BUY_CHANNEL_KIND: Record<BuyType, string> = {
  'Account-based ads': 'abm',
  'Professional networks': 'social',
  Programmatic: 'programmatic',
  'Retail media': 'retail-media',
  Social: 'social',
};

/** ADT-003. The funding options that are the buy's own paid channel. */
export function fundingForBuy(
  options: readonly FundingOption[],
  channels: readonly Pick<ChannelRegisterEntry, 'id' | 'kind'>[],
  buyType: BuyType,
): FundingOption[] {
  const kind = BUY_CHANNEL_KIND[buyType];
  return options.filter((o) => channels.find((c) => c.id === o.channelId)?.kind === kind);
}

export interface BudgetContext {
  channelLines: readonly ChannelLine[];
  mediaLines: readonly MediaLine[];
  changes: readonly BudgetChange[];
}

/** A line holds its budget or what it is asking for, whichever is larger. */
function heldBy(line: MediaLine, changes: readonly BudgetChange[]): number {
  const asked = changes.filter((c) => c.lineId === line.id && c.status === 'Pending').map((c) => c.toAmount);
  return Math.max(line.budget, ...asked);
}

/** What other media lines already hold of this brand and channel's maximum. */
export function committedElsewhere(
  ctx: Pick<BudgetContext, 'mediaLines' | 'changes'>,
  brandId: string,
  channelId: string,
  lineId?: string,
): number {
  return total(
    ctx.mediaLines
      .filter((l) => l.brandId === brandId && l.channelId === channelId && l.id !== lineId)
      .map((l) => heldBy(l, ctx.changes)),
  );
}

export interface BudgetVerdict {
  allowed: boolean;
  /** `approvedMaximum`, as the acceptance check shows it. */
  maximum: number;
  committed: number;
  available: number;
  message: string;
}

/** FR-7.3.01. The one comparison against the approved line. */
export function budgetVerdict(
  amount: number,
  ctx: BudgetContext,
  target: { brandId: string; channelId: string; lineId?: string; currency: string },
): BudgetVerdict {
  const { brandId, channelId, lineId, currency } = target;
  const maximum = approvedMaximum(ctx.channelLines, brandId, channelId);
  const committed = committedElsewhere(ctx, brandId, channelId, lineId);
  const available = Math.max(0, maximum - committed);
  const money = (value: number) => fmtMoney(value, currency);
  const held = committed > 0 ? ` ${money(committed)} is on other lines, so ${money(available)} is left.` : '';
  if (maximum === 0) {
    return { allowed: false, maximum, committed, available, message: 'Rejected: this channel has no approved line.' };
  }
  if (amount > available) {
    return {
      allowed: false,
      maximum,
      committed,
      available,
      message: `Rejected: above the approved line. The approved maximum is ${money(maximum)}.${held}`,
    };
  }
  return { allowed: true, maximum, committed, available, message: `Within the approved maximum of ${money(maximum)}.${held}` };
}

/** Set when M5.1 has taken the money away from under a running line. */
export function fundingProblem(
  line: MediaLine,
  ctx: Pick<BudgetContext, 'channelLines' | 'mediaLines'>,
  currency: string,
  budgetHidden = false,
): string | null {
  const maximum = approvedMaximum(ctx.channelLines, line.brandId, line.channelId);
  if (maximum === 0) return 'Blocked: the channel line is no longer approved in the channel plan.';
  const held = total(
    ctx.mediaLines.filter((l) => l.brandId === line.brandId && l.channelId === line.channelId).map((l) => l.budget),
  );
  if (held <= maximum) return null;
  return budgetHidden
    ? 'Blocked: lines on this channel hold more than the approved maximum.'
    : `Blocked: lines on this channel hold ${fmtMoney(held, currency)}, above the approved maximum of ${fmtMoney(maximum, currency)}.`;
}

export interface LineDraft {
  name: string;
  brandId: string;
  campaignId: string;
  channelId: string;
  buyType: BuyType | '';
  productId: string;
  audienceId: string;
  budget: string;
  flightStart: string;
  flightEnd: string;
}

export function emptyLineDraft(brandId = ''): LineDraft {
  return {
    name: '',
    brandId,
    campaignId: '',
    channelId: '',
    buyType: '',
    productId: '',
    audienceId: '',
    budget: '',
    flightStart: '',
    flightEnd: '',
  };
}

export interface LineFormContext extends BudgetContext {
  campaigns: readonly Pick<Campaign, 'id' | 'brandId' | 'startDate' | 'endDate'>[];
  model: BusinessModel;
  /** ADT-004. The pack sells through retailers, so a mixed brand buys consumer media. */
  tradeAccounts?: boolean;
  currency: string;
  /** Product ids with a live feed. */
  liveFeedProductIds: readonly string[];
  /** ADT-003. The register, so a buy is funded from its own channel when the plan approves one. */
  channels?: readonly Pick<ChannelRegisterEntry, 'id' | 'name' | 'kind' | 'peso'>[];
}

export function validateLineDraft(draft: LineDraft, ctx: LineFormContext): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.name.trim()) errors.name = 'Name the line.';
  if (!draft.brandId) errors.brandId = 'Choose a brand.';
  const campaign = ctx.campaigns.find((c) => c.id === draft.campaignId && c.brandId === draft.brandId);
  if (!campaign) errors.campaignId = 'Choose a campaign of this brand.';
  if (!draft.channelId) errors.channelId = 'Choose the approved channel line that funds this.';
  if (!draft.buyType) errors.buyType = 'Choose how this is bought.';
  else if (!buyTypesFor(ctx.model, ctx.tradeAccounts).includes(draft.buyType)) errors.buyType = `${draft.buyType} does not apply to a ${ctx.model} brand.`;
  else if (draft.buyType === 'Retail media' && !ctx.liveFeedProductIds.includes(draft.productId)) {
    errors.productId = 'Retail media needs a product with a live feed.';
  }
  if (draft.buyType && draft.channelId && ctx.channels) {
    const own = fundingForBuy(fundingOptions(ctx.channelLines, ctx.channels, draft.brandId), ctx.channels, draft.buyType);
    if (own.length > 0 && !own.some((o) => o.channelId === draft.channelId)) {
      errors.channelId = `Fund a ${draft.buyType.toLowerCase()} line from ${own.map((o) => o.name).join(' or ')}.`;
    }
  }
  if (!draft.flightStart || !draft.flightEnd) errors.flightEnd = 'Set the flight dates.';
  else if (draft.flightEnd < draft.flightStart) errors.flightEnd = 'The flight ends before it starts.';
  else if (campaign && (draft.flightStart < campaign.startDate || draft.flightEnd > campaign.endDate)) {
    errors.flightEnd = `The flight has to sit inside the campaign, ${fmtDateShort(campaign.startDate)} to ${fmtDateShort(campaign.endDate)}.`;
  }
  const amount = toNumber(draft.budget);
  if (amount === null || amount <= 0) errors.budget = 'Enter a budget above zero.';
  else if (draft.channelId) {
    const verdict = budgetVerdict(amount, ctx, { brandId: draft.brandId, channelId: draft.channelId, currency: ctx.currency });
    if (!verdict.allowed) errors.budget = verdict.message;
  }
  return errors;
}

export interface BudgetChangeDraft {
  amount: string;
  reason: string;
}

export function validateBudgetChange(
  draft: BudgetChangeDraft,
  line: MediaLine,
  spent: number,
  ctx: BudgetContext,
  currency: string,
): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.reason.trim()) errors.reason = 'Say why the budget is changing.';
  if (ctx.changes.some((c) => c.lineId === line.id && c.status === 'Pending')) {
    errors.amount = 'A change on this line is already waiting for the paid media lead.';
    return errors;
  }
  const amount = toNumber(draft.amount);
  if (amount === null || amount <= 0) errors.amount = 'Enter a budget above zero.';
  else if (amount === line.budget) errors.amount = 'This is the budget the line already has.';
  else if (amount < spent) errors.amount = `The line has already spent ${fmtMoney(spent, currency)}.`;
  else {
    const verdict = budgetVerdict(amount, ctx, { brandId: line.brandId, channelId: line.channelId, lineId: line.id, currency });
    if (!verdict.allowed) errors.amount = verdict.message;
  }
  return errors;
}

export interface BudgetPlan {
  change: BudgetChange;
  /** Set when the change takes effect now. */
  linePatch?: Pick<MediaLine, 'budget'>;
}

/**
 * Anyone's change waits for a decision. The document has nobody decide their own, so a
 * decider's change takes effect at once only where no one else on the brand can decide it.
 */
export function planBudgetChange(
  input: {
    id: string;
    line: Pick<MediaLine, 'id' | 'brandId' | 'budget'>;
    toAmount: number;
    reason: string;
    role: AppRole;
    actorId: string;
    /** Someone else on this brand can decide it. Then a decider's own change waits too. */
    hasBudgetApprover?: boolean;
  },
  today: string = TODAY,
): BudgetPlan {
  const { id, line, toAmount, reason, role, actorId, hasBudgetApprover = false } = input;
  const decided = canDecideBudget(role) && !hasBudgetApprover;
  return {
    change: {
      id,
      lineId: line.id,
      brandId: line.brandId,
      fromAmount: line.budget,
      toAmount,
      reason,
      requestedBy: actorId,
      requestedOn: today,
      status: decided ? 'Approved' : 'Pending',
      decidedBy: decided ? actorId : '',
      decidedOn: decided ? today : '',
    },
    linePatch: decided ? { budget: toAmount } : undefined,
  };
}

/** Rechecked here: the approved line can move between the request and the decision. */
export function approvalVerdict(change: BudgetChange, line: MediaLine, ctx: BudgetContext, currency: string): BudgetVerdict {
  return budgetVerdict(change.toAmount, ctx, { brandId: line.brandId, channelId: line.channelId, lineId: line.id, currency });
}

/** Why this person cannot decide this change, or null. It is held per brand (SC-16). */
export function budgetDecisionBlock(
  change: Pick<BudgetChange, 'requestedBy' | 'brandId'>,
  access: Pick<AdtechAccess, 'role' | 'actorBrandIds'>,
  actorId: string,
): string | null {
  if (!canDecideBudget(access.role)) return `Only the ${BUDGET_DECISION_ROLES.join(' or ')} decides a budget change.`;
  if (!holdsBrand(access, change.brandId)) return 'You do not hold this brand.';
  return isOwnDecision(actorId, change.requestedBy) ? OWN_DECISION_REFUSAL : null;
}

export function budgetDecision(
  decision: 'Approved' | 'Rejected',
  actorId: string,
  today: string = TODAY,
): Pick<BudgetChange, 'status' | 'decidedBy' | 'decidedOn'> {
  return { status: decision, decidedBy: actorId, decidedOn: today };
}

/* ------------------------------------------------------------------ */
/* WF-010 Hand-offs: who a budget change waits on, and who is told      */
/* ------------------------------------------------------------------ */

/** The first approver of a line budget change (WF-010 step 3). */
export const PAID_MEDIA_APPROVER_ROLE: AppRole = 'Paid Media Manager';
/** Works the line once its budget moves (WF-010 steps 4 and 5). */
export const MEDIA_BUYER_ROLE: AppRole = 'Media Buyer';
/** WF-010 step 3, an assumption of the fix list: the VP of Digital Marketing and the CMO see a change left this long. */
export const BUDGET_ESCALATION_HOURS = 48;
export const REJECT_REASON_REQUIRED = 'Say why this budget change is rejected.';
export const PAUSE_REASON_REQUIRED = 'Say why the line is paused.';
export const ALREADY_DECIDED = 'This budget change has already been decided.';

/** Who can be told or asked: a person with a role and the brands they hold. */
export type MediaPerson = Pick<Stakeholder, 'id' | 'name' | 'role' | 'brandIds'>;

const holds = (person: MediaPerson, brandId: string) => holdsBrand({ role: person.role, actorBrandIds: person.brandIds }, brandId);
const nameIn = (people: readonly MediaPerson[], id: string) => people.find((p) => p.id === id)?.name ?? id;
const sentence = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);
const hoursBetween = (fromDay: string, to: string) => (Date.parse(to) - Date.parse(`${fromDay.slice(0, 10)}T00:00:00Z`)) / 3_600_000;

/** The Paid Media Managers on the brand, other than the requester. */
function firstApprovers(change: Pick<BudgetChange, 'brandId' | 'requestedBy'>, people: readonly MediaPerson[]): MediaPerson[] {
  return people.filter((p) => p.role === PAID_MEDIA_APPROVER_ROLE && holds(p, change.brandId) && !isOwnDecision(p.id, change.requestedBy));
}

/**
 * WF-010 step 3. A waiting change sits in the Paid Media Manager's Approvals. The VP of Digital
 * Marketing and the CMO see it once it has waited 48 hours, or at once on a brand no Paid Media
 * Manager holds. Nobody sees their own request.
 */
export function budgetChangeWaitsOn(
  change: Pick<BudgetChange, 'brandId' | 'requestedBy' | 'requestedOn' | 'status'>,
  person: MediaPerson,
  people: readonly MediaPerson[],
  now: string = DEMO_NOW_ISO,
): boolean {
  if (change.status !== 'Pending' || isOwnDecision(person.id, change.requestedBy)) return false;
  if (!canDecideBudget(person.role) || !holds(person, change.brandId)) return false;
  if (person.role === PAID_MEDIA_APPROVER_ROLE) return true;
  const first = firstApprovers(change, people);
  return first.length === 0 || hoursBetween(change.requestedOn, now) >= BUDGET_ESCALATION_HOURS;
}

const adtechNotice = (
  id: string, recipientId: string, kind: Notification['notifKind'], subjectId: string, message: string, at: string,
): Notification => ({
  id, recipientStakeholderId: recipientId, notifKind: kind, subjectEntity: 'Campaign', subjectId, message, read: false, at, createdAt: at, updatedAt: at,
});

/** One id per recipient, numbered past any already in the bell. */
const noticeId = (base: string, recipientId: string, existingIds: readonly string[]) => {
  const stem = `${base}-${recipientId}`;
  const count = existingIds.filter((id) => id === stem || id.startsWith(`${stem}-`)).length;
  return count === 0 ? stem : `${stem}-${count + 1}`;
};

/** "Budget change waiting: <line> €1,260 → €1,800, requested by Campaign Manager, Meridian Marketing." */
export function budgetRequestText(change: Pick<BudgetChange, 'fromAmount' | 'toAmount' | 'requestedBy'>, lineName: string, currency: string, people: readonly MediaPerson[]): string {
  return `Budget change waiting: ${lineName} ${fmtMoney(change.fromAmount, currency)} → ${fmtMoney(change.toAmount, currency)}, requested by ${nameIn(people, change.requestedBy)}.`;
}

/** WF-010 step 3: the Paid Media Manager is asked, or the other deciders on a brand no Paid Media Manager holds. */
export function budgetRequestNotices(input: {
  change: BudgetChange;
  line: Pick<MediaLine, 'name' | 'campaignId'>;
  currency: string;
  people: readonly MediaPerson[];
  existingIds: readonly string[];
  at: string;
}): Notification[] {
  const { change, line, currency, people, existingIds, at } = input;
  if (change.status !== 'Pending') return [];
  const message = budgetRequestText(change, line.name, currency, people);
  return people
    .filter((p) => budgetChangeWaitsOn(change, p, people, `${change.requestedOn.slice(0, 10)}T00:00:00Z`))
    .map((p) => adtechNotice(noticeId(`NTF-ADT-ASK-${change.id}`, p.id, existingIds), p.id, 'approval-due', line.campaignId, message, at));
}

export type BudgetDecisionOutcome =
  | { ok: true; patch: Pick<BudgetChange, 'status' | 'decidedBy' | 'decidedOn' | 'decisionNote'>; linePatch?: Pick<MediaLine, 'budget'>; notices: Notification[] }
  | { ok: false; error: string };

/**
 * WF-010 step 4. One decision rule for the AdTech page and Approvals: only a decider on the brand,
 * never on their own request; a rejection says why; an approval is rechecked against the channel.
 * The requester and the brand's Media Buyers are told.
 */
export function decideBudgetChange(input: {
  change: BudgetChange;
  line: MediaLine;
  decision: 'Approved' | 'Rejected';
  note: string;
  access: Pick<AdtechAccess, 'role' | 'actorBrandIds'>;
  actorId: string;
  ctx: BudgetContext;
  currency: string;
  people: readonly MediaPerson[];
  existingIds: readonly string[];
  at: string;
}): BudgetDecisionOutcome {
  const { change, line, decision, access, actorId, ctx, currency, people, existingIds, at } = input;
  const note = input.note.trim();
  if (change.status !== 'Pending') return { ok: false, error: ALREADY_DECIDED };
  const blocked = budgetDecisionBlock(change, access, actorId);
  if (blocked) return { ok: false, error: blocked };
  if (decision === 'Rejected' && !note) return { ok: false, error: REJECT_REASON_REQUIRED };
  if (decision === 'Approved') {
    const verdict = approvalVerdict(change, line, ctx, currency);
    if (!verdict.allowed) return { ok: false, error: verdict.message };
  }
  const decider = nameIn(people, actorId);
  const money = (value: number) => fmtMoney(value, currency);
  const message =
    decision === 'Approved'
      ? `Budget change approved: ${line.name} now ${money(change.toAmount)} (was ${money(change.fromAmount)}), by ${decider}, ${fmtDate(at)}.`
      : `Budget change on ${line.name} (${money(change.fromAmount)} → ${money(change.toAmount)}) was rejected by ${decider}: ${sentence(note)}`;
  const told = [
    change.requestedBy,
    ...people.filter((p) => p.role === MEDIA_BUYER_ROLE && p.brandIds.includes(line.brandId)).map((p) => p.id),
  ].filter((id, i, all) => id && id !== actorId && all.indexOf(id) === i);
  return {
    ok: true,
    patch: { ...budgetDecision(decision, actorId, at.slice(0, 10)), decisionNote: note || undefined },
    linePatch: decision === 'Approved' ? { budget: change.toAmount } : undefined,
    notices: told.map((id) => adtechNotice(noticeId(`NTF-ADT-DEC-${change.id}`, id, existingIds), id, 'assignment', line.campaignId, message, at)),
  };
}

/** WF-010 step 5: the brand's Paid Media Managers and the line's owner hear what the buyer did. */
function lineWatchers(line: Pick<MediaLine, 'brandId' | 'ownerStakeholderId'>, actorId: string, people: readonly MediaPerson[]): string[] {
  return [
    ...people.filter((p) => p.role === PAID_MEDIA_APPROVER_ROLE && p.brandIds.includes(line.brandId)).map((p) => p.id),
    line.ownerStakeholderId,
  ].filter((id, i, all) => id && id !== actorId && all.indexOf(id) === i);
}

export type PauseOutcome = { ok: true; patch: Pick<MediaLine, 'status' | 'pauseReason'>; notices: Notification[] } | { ok: false; error: string };

/** XC-004, WF-010 step 5. A pause needs the controls right and a reason; the reason is kept and sent. */
export function pauseLine(input: {
  line: MediaLine;
  reason: string;
  access: AdtechAccess;
  actorId: string;
  people: readonly MediaPerson[];
  existingIds: readonly string[];
  at: string;
}): PauseOutcome {
  const { line, access, actorId, people, existingIds, at } = input;
  const reason = input.reason.trim();
  if (!canPauseLine(access, line)) return { ok: false, error: 'You cannot pause this line.' };
  if (line.status === 'Paused') return { ok: false, error: 'This line is already paused.' };
  if (!reason) return { ok: false, error: PAUSE_REASON_REQUIRED };
  const message = `${nameIn(people, actorId)} paused ${line.name}: ${sentence(reason)}`;
  return {
    ok: true,
    patch: { ...PAUSE_PATCH, pauseReason: reason },
    notices: lineWatchers(line, actorId, people).map((id) =>
      adtechNotice(noticeId(`NTF-ADT-PAU-${line.id}`, id, existingIds), id, 'assignment', line.campaignId, message, at)),
  };
}

/** ADT-009. A resume is told to the same people as the pause it ends. */
export function resumeNotices(input: {
  line: MediaLine;
  actorId: string;
  people: readonly MediaPerson[];
  existingIds: readonly string[];
  at: string;
}): Notification[] {
  const { line, actorId, people, existingIds, at } = input;
  const message = `${nameIn(people, actorId)} resumed ${line.name}.`;
  return lineWatchers(line, actorId, people).map((id) =>
    adtechNotice(noticeId(`NTF-ADT-PAU-${line.id}`, id, existingIds), id, 'assignment', line.campaignId, message, at));
}

/** WF-010 step 2: "You own <line> (€1,590), from Nov 1." to the brand's Media Buyers, other than the person who set it up. */
export function lineOwnerNotices(input: {
  line: Pick<MediaLine, 'id' | 'name' | 'brandId' | 'campaignId' | 'budget' | 'flightStart'>;
  currency: string;
  actorId: string;
  people: readonly MediaPerson[];
  existingIds: readonly string[];
  at: string;
}): Notification[] {
  const { line, currency, actorId, people, existingIds, at } = input;
  const message = `You own ${line.name} (${fmtMoney(line.budget, currency)}), from ${fmtDateShort(line.flightStart)}.`;
  return people
    .filter((p) => p.role === MEDIA_BUYER_ROLE && p.brandIds.includes(line.brandId) && p.id !== actorId)
    .map((p) => adtechNotice(noticeId(`NTF-ADT-OWN-${line.id}`, p.id, existingIds), p.id, 'assignment', line.campaignId, message, at));
}

/** WF-010 step 6. The id of the bell entry a failed upload raises. */
export const UPLOAD_NOTICE_PREFIX = 'NTF-ADT-UPL-';

/** "rate limit reached" out of "Meta Ads refused the upload: rate limit reached (simulated)." */
function failureCause(upload: Pick<AudienceUpload, 'failureReason'>): string {
  const text = (upload.failureReason ?? 'the platform refused it').replace(/\s*\(simulated\)/i, '').replace(/[.!]+$/, '').trim();
  const cause = text.includes(': ') ? text.slice(text.indexOf(': ') + 2) : text;
  return cause.charAt(0).toLowerCase() + cause.slice(1);
}

/**
 * WF-010 step 6, ADT-007. The newest attempt of an audience on a platform failed: its owner is
 * told once, "Meta Ads refused the upload of Sparkle Dish loyal customers: rate limit reached.
 * Retry." A later attempt that succeeds leaves nothing to tell.
 */
export function uploadFailureNotices(input: {
  uploads: readonly AudienceUpload[];
  audiences: readonly Pick<CdpAudience, 'id' | 'name' | 'ownerStakeholderId'>[];
  destinations: readonly Pick<Connector, 'id' | 'name'>[];
  existingIds: readonly string[];
  at: string;
}): Notification[] {
  const { uploads, audiences, destinations, existingIds, at } = input;
  const newest = new Map<string, AudienceUpload>();
  for (const u of uploads) {
    const key = `${u.audienceId}|${u.destinationId}`;
    const held = newest.get(key);
    if (!held || u.at > held.at || (u.at === held.at && u.attempt > held.attempt)) newest.set(key, u);
  }
  return [...newest.values()].flatMap((u) => {
    const audience = audiences.find((a) => a.id === u.audienceId);
    const id = `${UPLOAD_NOTICE_PREFIX}${u.id}`;
    if (u.status !== 'Failed' || !audience?.ownerStakeholderId || existingIds.includes(id)) return [];
    const destination = destinations.find((d) => d.id === u.destinationId)?.name ?? u.destinationId;
    const message = `${destination} refused the upload of ${audience.name}: ${failureCause(u)}. Retry.`;
    return [{ ...adtechNotice(id, audience.ownerStakeholderId, 'assignment', u.audienceId, message, at), subjectEntity: 'Audience' as const }];
  });
}

/* FIN-018, WF-010 step 8: finance clears or queries an invoice above tolerance. */

/** The Marketing Finance Analyst acts on invoices above tolerance, on Spend tracking. */
export const INVOICE_FINANCE_ROLE: AppRole = 'Finance Analyst';
export const canSettleInvoice = (role: AppRole): boolean => role === INVOICE_FINANCE_ROLE;
export const VARIANCE_REASON_REQUIRED = 'Say why the variance is accepted or queried.';

export type InvoiceSettlement = 'Accept variance' | 'Query supplier';

export type InvoiceSettleOutcome =
  | { ok: true; patch: Pick<MediaInvoice, 'status' | 'reviewerStakeholderId' | 'reviewedOn' | 'reviewNote'>; notices: Notification[] }
  | { ok: false; error: string };

/** "+6.0%, €60" */
export function varianceText(check: Pick<InvoiceCheck, 'difference' | 'differencePct'>, currency: string): string {
  const sign = check.differencePct >= 0 ? '+' : '−';
  return `${sign}${Math.abs(check.differencePct).toFixed(1)}%, ${fmtMoney(Math.abs(check.difference), currency)}`;
}

/**
 * FIN-018. Accepting the variance clears the invoice (and so the budget line's flag); a query
 * keeps it flagged. Either needs a reason, and the brand's Paid Media Manager is told:
 * "INV-002 (+6.0%, €60) accepted by Marketing Finance Analyst, Meridian on Oct 31."
 */
export function settleInvoice(input: {
  invoice: MediaInvoice;
  check: Pick<InvoiceCheck, 'difference' | 'differencePct' | 'aboveTolerance'>;
  action: InvoiceSettlement;
  reason: string;
  role: AppRole;
  actorId: string;
  currency: string;
  people: readonly MediaPerson[];
  existingIds: readonly string[];
  at: string;
  today?: string;
}): InvoiceSettleOutcome {
  const { invoice, check, action, role, actorId, currency, people, existingIds, at, today = TODAY } = input;
  const reason = input.reason.trim();
  if (!canSettleInvoice(role)) return { ok: false, error: 'Only the Marketing Finance Analyst settles an invoice above tolerance.' };
  if (!check.aboveTolerance) return { ok: false, error: 'This invoice is within tolerance.' };
  if (invoice.status === 'Reviewed') return { ok: false, error: 'This invoice has already been reviewed.' };
  if (!reason) return { ok: false, error: VARIANCE_REASON_REQUIRED };
  const accepted = action === 'Accept variance';
  const head = `${invoice.id} (${varianceText(check, currency)})`;
  const message = accepted
    ? `${head} accepted by ${nameIn(people, actorId)} on ${fmtDateShort(today)}.`
    : `${head} queried with ${invoice.supplier} by ${nameIn(people, actorId)}: ${sentence(reason)}`;
  return {
    ok: true,
    patch: { status: accepted ? 'Reviewed' : 'Queried', reviewerStakeholderId: actorId, reviewedOn: today, reviewNote: reason },
    notices: people
      .filter((p) => p.role === PAID_MEDIA_APPROVER_ROLE && p.brandIds.includes(invoice.brandId) && p.id !== actorId)
      .map((p) => ({
        ...adtechNotice(noticeId(`NTF-ADT-INV-${invoice.id}`, p.id, existingIds), p.id, 'assignment', invoice.id, message, at),
        subjectEntity: 'Budget' as const,
      })),
  };
}

/** WF-010 step 5: "<buyer> changed bid on <line>: €10.49 → €12.00 CPM." Nothing when the bid did not move. */
export function bidChangeNotices(input: {
  line: MediaLine;
  toBid: number;
  currency: string;
  actorId: string;
  people: readonly MediaPerson[];
  existingIds: readonly string[];
  at: string;
}): Notification[] {
  const { line, toBid, currency, actorId, people, existingIds, at } = input;
  if (toBid === line.bidAmount) return [];
  const from = fmtMoneyIn(line.bidAmount, currency, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const message = `${nameIn(people, actorId)} changed bid on ${line.name}: ${from} → ${fmtBid(toBid, currency)}.`;
  return lineWatchers(line, actorId, people).map((id) =>
    adtechNotice(noticeId(`NTF-ADT-BID-${line.id}`, id, existingIds), id, 'assignment', line.campaignId, message, at));
}

/** What a new line starts on, inside whatever rules cover it. The buyer tunes it afterwards. */
export function defaultControls(
  model: BusinessModel,
  budget: number,
  days: number,
  resolved: ResolvedRule | null,
): Pick<MediaLine, 'bidStrategy' | 'bidAmount' | 'dailyCap' | 'frequencyCap'> {
  const rates = MODEL_RATES[model];
  const rule = resolved?.rule;
  const dailyCap = roundUpTo((budget / Math.max(1, days)) * 1.6, 10);
  return {
    bidStrategy: rule?.strategies[0] ?? rates.strategies[0],
    bidAmount: Math.min(rates.cpm, rule?.maxBid ?? rates.cpm),
    dailyCap: Math.min(dailyCap, rule?.maxDailyCap ?? dailyCap),
    frequencyCap: Math.min(rates.frequency, rule?.maxFrequency ?? rates.frequency),
  };
}

/** A new line holds nothing until its first budget is approved, so it is `Draft` at zero. */
export function planNewLine(input: {
  draft: LineDraft;
  lineId: string;
  changeId: string;
  role: AppRole;
  actorId: string;
  model: BusinessModel;
  resolved: ResolvedRule | null;
}): { line: MediaLine; change: BudgetChange } {
  const { draft, lineId, changeId, role, actorId, model, resolved } = input;
  const amount = Number(draft.budget);
  const blank: MediaLine = {
    id: lineId,
    name: draft.name.trim(),
    brandId: draft.brandId,
    campaignId: draft.campaignId,
    channelId: draft.channelId,
    buyType: draft.buyType as BuyType,
    productId: draft.productId,
    audienceId: draft.audienceId,
    budget: 0,
    flightStart: draft.flightStart,
    flightEnd: draft.flightEnd,
    status: 'Draft',
    ...defaultControls(model, amount, flightDays(draft), resolved),
    ownerStakeholderId: actorId,
  };
  const { change, linePatch } = planBudgetChange({
    id: changeId,
    line: blank,
    toAmount: amount,
    reason: 'First budget on a new line.',
    role,
    actorId,
  });
  return { line: { ...blank, ...linePatch }, change };
}

export interface BudgetRow {
  id: string;
  line: MediaLine;
  maximum: number;
  /** What is left of the maximum after every line on the channel, this one included. */
  left: number;
  spent: number;
  pending?: BudgetChange;
  /** ADT-002. What a waiting change already holds of the channel, above the line's budget. */
  heldForChange: number;
  /** ADT-002. The latest decided change on the line. */
  lastDecision?: BudgetChange;
  problem: string | null;
}

/** ADT-002. Every change on one line, newest first: the line's budget history. */
export function budgetHistory(changes: readonly BudgetChange[], lineId: string): BudgetChange[] {
  return changes
    .filter((c) => c.lineId === lineId)
    .slice()
    .sort((a, b) => (b.decidedOn || b.requestedOn).localeCompare(a.decidedOn || a.requestedOn, DEFAULT_LOCALE) || b.id.localeCompare(a.id, DEFAULT_LOCALE));
}

/** ADT-002. "Decided by Paid Media Lead, Oct 31: approved" or "…: rejected: <reason>". */
export function decisionLine(change: Pick<BudgetChange, 'status' | 'decidedBy' | 'decidedOn' | 'decisionNote'>, name: (id: string) => string): string {
  if (change.status === 'Pending' || !change.decidedBy) return '';
  const when = change.decidedOn ? `, ${fmtDateShort(change.decidedOn)}` : '';
  const what = change.status === 'Approved' ? 'approved' : `rejected${change.decisionNote ? `: ${change.decisionNote}` : ''}`;
  return `Decided by ${name(change.decidedBy)}${when}: ${what}`;
}

/** ADT-002. One history row: "Oct 31: €2,250 → €2,480, requested by …, approved by …". */
export function historyLine(change: BudgetChange, name: (id: string) => string, money: (value: number) => string): string {
  const head = `${fmtDateShort(change.requestedOn)}: ${money(change.fromAmount)} → ${money(change.toAmount)}, requested by ${name(change.requestedBy)}`;
  if (change.status === 'Pending') return `${head}, waiting`;
  const by = change.decidedBy ? ` by ${name(change.decidedBy)}` : '';
  return `${head}, ${change.status.toLowerCase()}${by}${change.decisionNote ? `: ${change.decisionNote}` : ''}`;
}

export function budgetRows(
  lines: readonly MediaLine[],
  ctx: BudgetContext,
  facts: readonly AdDailyFact[],
  currencyFor: (brandId: string) => string,
  budgetHidden = false,
): BudgetRow[] {
  return lines.map((line) => {
    const maximum = approvedMaximum(ctx.channelLines, line.brandId, line.channelId);
    const others = committedElsewhere(ctx, line.brandId, line.channelId, line.id);
    return {
      id: line.id,
      line,
      maximum,
      left: Math.max(0, maximum - others - heldBy(line, ctx.changes)),
      spent: spentToDate(line.id, facts),
      pending: ctx.changes.find((c) => c.lineId === line.id && c.status === 'Pending'),
      heldForChange: Math.max(0, heldBy(line, ctx.changes) - line.budget),
      lastDecision: budgetHistory(ctx.changes, line.id).find((c) => c.status !== 'Pending' && c.decidedBy),
      problem: fundingProblem(line, ctx, currencyFor(line.brandId), budgetHidden),
    };
  });
}

/** Empty means the line may start delivering. */
export function activationBlockers(
  line: MediaLine,
  input: {
    campaign?: Pick<Campaign, 'status'> & { name?: string };
    rule: ResolvedRule | null;
    ctx: Pick<BudgetContext, 'channelLines' | 'mediaLines'>;
    currency: string;
  },
): string[] {
  /* ADT-010: each blocker says what the line waits for, so the first one is the Start hint. */
  const blockers: string[] = [];
  const campaign = input.campaign;
  if (campaign?.status !== 'Live') {
    blockers.push(campaign ? `Starts when ${campaign.name ?? 'the campaign'} goes live (now: ${campaign.status}).` : 'Starts when the campaign goes live.');
  }
  if (line.budget <= 0) blockers.push('Starts once the budget is approved.');
  if (!input.rule) blockers.push('No program rule covers this campaign: ask the Paid Media Lead.');
  const funding = fundingProblem(line, input.ctx, input.currency);
  if (funding) blockers.push(funding);
  return blockers;
}

export function nextId(prefix: string, rows: readonly { id: string }[], width = 3): string {
  const highest = Math.max(0, ...rows.map((r) => Number(/(\d+)$/.exec(r.id)?.[1] ?? 0)));
  return `${prefix}-${String(highest + 1).padStart(width, '0')}`;
}

/* ------------------------------------------------------------------ */
/* FR-7.3.02 Audience sync                                             */
/* ------------------------------------------------------------------ */

/** Below this share of uploaded rows found on the platform, the audience warns. */
export const MATCH_RATE_THRESHOLD_PCT = 60;

/** Ad platforms only: M7.3 uploads to nothing else. */
export function adDestinations(connectors: readonly Connector[]): Connector[] {
  return cdpDestinations(connectors).filter((c) => c.category === 'Ad platform');
}

/**
 * Simulated. A social platform knows people by their login email, so it finds more
 * of a list than a search platform does, and business emails match least well. The
 * small spread is keyed to the pair, so a repeat upload reads the same.
 */
export function simulatedMatchShare(audienceId: string, destination: Pick<Connector, 'id' | 'name'>, model: BusinessModel): number {
  const base = /social/i.test(destination.name) ? 0.78 : 0.54;
  const spread = (stableFraction(`match-${audienceId}-${destination.id}`) - 0.5) * 0.08;
  return base + spread - (model === 'B2B' ? 0.06 : 0);
}

function uploadFailure(destination: Connector): { code: string; reason: string } | null {
  if (!destination.enabled) return { code: 'DESTINATION_DISABLED', reason: `${destination.name} is turned off.` };
  if (destination.status === 'Failed') {
    return { code: 'DESTINATION_UNAVAILABLE', reason: destination.lastError ?? `${destination.name} is failing.` };
  }
  return null;
}

export interface UploadRequest {
  id: string;
  audience: CdpAudience;
  destination: Connector;
  /** `consent` has to be the `graphConsent` view. */
  ctx: AudienceContext;
  model: BusinessModel;
  at?: string;
  attempt?: number;
  retryOf?: string;
  /** Seeded history only. A live upload fails when its connector does. */
  failure?: { code: string; reason: string };
}

/**
 * The ad-upload half of FR-X1.03. Consent is read on every attempt, a retry included,
 * and `uploadedIds` is built only from what the gate allowed, so a person with no ads
 * consent cannot reach a platform. Callers log `removedForConsent`.
 */
export function uploadAudience(request: UploadRequest): AudienceUpload {
  const { id, audience, destination, ctx, model, at = DEMO_NOW_ISO, attempt = 1, retryOf } = request;
  const members = audienceMembers(audience.rule, audience.brandId, ctx);
  const gate = filterByConsent(members, audience.brandId, 'ads', ctx.consent, ctx.notices, ctx.relationships);
  const failure = request.failure ?? uploadFailure(destination);
  const uploadedIds = failure ? [] : gate.allowed;
  const matched = Math.round(uploadedIds.length * simulatedMatchShare(audience.id, destination, model));
  const sent = new Set(uploadedIds);
  const accounts = ctx.relationships.flatMap((r) =>
    r.brandId === audience.brandId && r.accountId && sent.has(r.individualId) ? [r.accountId] : [],
  );
  return {
    id,
    audienceId: audience.id,
    brandId: audience.brandId,
    destinationId: destination.id,
    status: failure ? 'Failed' : 'Completed',
    at,
    attempt,
    retryOf,
    checked: members.length,
    uploaded: uploadedIds.length,
    removedForConsent: gate.removed.length,
    uploadedIds,
    accountsCovered: new Set(accounts).size,
    matched,
    matchRatePct: uploadedIds.length > 0 ? Math.round((matched / uploadedIds.length) * 1000) / 10 : null,
    failureCode: failure?.code,
    failureReason: failure?.reason,
  };
}

/** FR-7.3.02. Exactly at the threshold is fine. */
export function isBelowMatchThreshold(upload: Pick<AudienceUpload, 'matchRatePct'>): boolean {
  return upload.matchRatePct !== null && upload.matchRatePct < MATCH_RATE_THRESHOLD_PCT;
}

export function matchWarning(upload: Pick<AudienceUpload, 'matchRatePct'>): string | null {
  return isBelowMatchThreshold(upload)
    ? `Match rate ${upload.matchRatePct?.toFixed(1)}% is below the ${MATCH_RATE_THRESHOLD_PCT.toFixed(1)}% threshold.`
    : null;
}

/** Not ending in digits, so `nextId` on the shared log cannot arrive at it from another module's rows. */
export function uploadEntryId(uploadId: string): string {
  return `ENF-${uploadId}-upload`;
}

/** FR-X1.03. The row that closes an upload: the gate, and the count it removed. */
export function uploadEnforcementEntry(upload: AudienceUpload, audience: CdpAudience, destination: Connector): EnforcementLogEntry {
  return {
    id: uploadEntryId(upload.id),
    gate: 'Ad upload',
    at: upload.at,
    brandId: audience.brandId,
    channel: 'ads',
    subject: `${audience.name} to ${destination.name}`,
    checked: upload.checked,
    removed: upload.removedForConsent,
  };
}

export interface UploadRow {
  id: string;
  audience: CdpAudience;
  destination: Connector;
  /** The newest attempt, which may have failed. */
  latest: AudienceUpload | null;
  /** The match rate shows from here, so a failed retry does not hide it. */
  lastSuccess: AudienceUpload | null;
  members: number;
  /** What the consent gate would take out if this ran now. */
  wouldRemove: number;
  blockers: string[];
}

const newestFirst = (a: AudienceUpload, b: AudienceUpload): number =>
  Number(/(\d+)$/.exec(b.id)?.[1] ?? 0) - Number(/(\d+)$/.exec(a.id)?.[1] ?? 0);

export function uploadRows(
  audiences: readonly CdpAudience[],
  destinations: readonly Connector[],
  uploads: readonly AudienceUpload[],
  ctx: AudienceContext,
  minimum: number,
): UploadRow[] {
  return audiences.flatMap((audience) =>
    destinations
      .filter((d) => audience.destinationIds.includes(d.id))
      .map((destination): UploadRow => {
        const mine = uploads
          .filter((u) => u.audienceId === audience.id && u.destinationId === destination.id)
          .sort(newestFirst);
        const members = audienceMembers(audience.rule, audience.brandId, ctx);
        const gate = filterByConsent(members, audience.brandId, 'ads', ctx.consent, ctx.notices, ctx.relationships);
        return {
          id: `${audience.id}|${destination.id}`,
          audience,
          destination,
          latest: mine[0] ?? null,
          lastSuccess: mine.find((u) => u.status === 'Completed') ?? null,
          members: members.length,
          wouldRemove: gate.removed.length,
          blockers: syncBlockers(audience, destination, members.length, minimum),
        };
      }),
  );
}

/** Scenario coverage: an audience built from a persona definition. */
export function personaRule(personaId: string): AudienceRule {
  return {
    join: 'AND',
    groups: [{ id: 'G1', join: 'AND', conditions: [{ id: 'C1', field: 'personaId', operator: 'is', value: personaId }] }],
  };
}

export interface PersonaOption {
  personaId: string;
  name: string;
  members: number;
}

/** Personas with anyone behind them for this brand, largest first. */
export function personaOptions(
  brandId: string,
  personas: readonly { id: string; name: string }[],
  ctx: AudienceContext,
): PersonaOption[] {
  return personas
    .map((p) => ({ personaId: p.id, name: p.name, members: audienceMembers(personaRule(p.id), brandId, ctx).length }))
    .filter((p) => p.members > 0)
    .sort((a, b) => b.members - a.members);
}

/** Written to the shared M2.2 collection, so the audience is the same record there. */
export function personaAudience(input: {
  id: string;
  persona: { id: string; name: string };
  brandId: string;
  brandName: string;
  ownerStakeholderId: string;
  destinationIds: string[];
  members: number;
  minimum: number;
}): { audience: CdpAudience | null; message: string } {
  const check = activationCheck(input.members, input.minimum);
  if (!check.allowed) return { audience: null, message: check.message };
  return {
    message: check.message,
    audience: {
      id: input.id,
      name: `${input.brandName} ${input.persona.name} ads`,
      brandId: input.brandId,
      ownerStakeholderId: input.ownerStakeholderId,
      refreshSchedule: 'Daily',
      destinationIds: input.destinationIds,
      rule: personaRule(input.persona.id),
      status: 'Active',
      activatedAt: DEMO_NOW_ISO,
    },
  };
}

/* ------------------------------------------------------------------ */
/* FR-7.3.03 Bid and frequency controls                                */
/* ------------------------------------------------------------------ */

/** A closed program sets no rules for new work. */
export function programForCampaign(programs: readonly Program[], campaignId: string): Program | undefined {
  return programs.find((p) => p.status !== 'Closed' && p.campaignIds.includes(campaignId));
}

export interface ResolvedRule {
  program: Program;
  rule: BidRule;
}

export function ruleForLine(
  line: Pick<MediaLine, 'campaignId'>,
  programs: readonly Program[],
  rules: readonly BidRule[],
): ResolvedRule | null {
  const program = programForCampaign(programs, line.campaignId);
  const rule = program && rules.find((r) => r.programId === program.id);
  return program && rule ? { program, rule } : null;
}

export interface ControlsDraft {
  strategy: BidStrategy | '';
  bid: string;
  dailyCap: string;
  frequencyCap: string;
}

export function draftFromLine(line: MediaLine): ControlsDraft {
  return {
    strategy: line.bidStrategy,
    bid: String(line.bidAmount),
    dailyCap: String(line.dailyCap),
    frequencyCap: String(line.frequencyCap),
  };
}

const NO_RULES = 'Blocked: no open program covers this campaign, so no guardrail applies. Link the campaign to a program first.';

/** FR-7.3.03. A figure above its guardrail is blocked, with the guardrail named. */
export function validateControls(
  draft: ControlsDraft,
  line: Pick<MediaLine, 'budget'>,
  resolved: ResolvedRule | null,
  currency: string,
): DraftErrors {
  if (!resolved) return { bid: NO_RULES };
  const { rule, program } = resolved;
  const errors: DraftErrors = {};
  const bid = toNumber(draft.bid);
  const dailyCap = toNumber(draft.dailyCap);
  const frequency = toNumber(draft.frequencyCap);
  if (!draft.strategy) errors.strategy = 'Choose a bidding strategy.';
  else if (!rule.strategies.includes(draft.strategy)) errors.strategy = `Blocked: ${program.name} does not allow ${draft.strategy}.`;
  if (bid === null || bid <= 0) errors.bid = 'Enter a bid above zero.';
  else if (bid > rule.maxBid) {
    errors.bid = `Blocked: the bid is above the ${fmtBid(rule.maxBid, currency)} guardrail for ${program.name}.`;
  }
  if (dailyCap === null || dailyCap <= 0) errors.dailyCap = 'Enter a daily cap above zero.';
  else if (dailyCap > rule.maxDailyCap) {
    errors.dailyCap = `Blocked: the daily cap is above the ${fmtMoney(rule.maxDailyCap, currency)} guardrail for ${program.name}.`;
  } else if (line.budget > 0 && dailyCap > line.budget) errors.dailyCap = 'The daily cap cannot be more than the whole budget.';
  if (frequency === null || frequency <= 0 || !Number.isInteger(frequency)) errors.frequencyCap = 'Enter a whole number of impressions.';
  else if (frequency > rule.maxFrequency) {
    errors.frequencyCap = `Blocked: the frequency cap is above the guardrail of ${rule.maxFrequency} a week for ${program.name}.`;
  }
  return errors;
}

export function controlsPatch(draft: ControlsDraft): Pick<MediaLine, 'bidStrategy' | 'bidAmount' | 'dailyCap' | 'frequencyCap'> {
  return {
    bidStrategy: draft.strategy as BidStrategy,
    bidAmount: Number(draft.bid),
    dailyCap: Number(draft.dailyCap),
    frequencyCap: Number(draft.frequencyCap),
  };
}

export function fmtBid(value: number, currency: string): string {
  return `${fmtMoneyIn(value, currency, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} CPM`;
}

export interface BidRuleDraft {
  maxBid: string;
  maxDailyCap: string;
  maxFrequency: string;
  strategies: BidStrategy[];
}

export function draftFromRule(rule?: BidRule): BidRuleDraft {
  return {
    maxBid: rule ? String(rule.maxBid) : '',
    maxDailyCap: rule ? String(rule.maxDailyCap) : '',
    maxFrequency: rule ? String(rule.maxFrequency) : '',
    strategies: rule ? [...rule.strategies] : [...BID_STRATEGIES],
  };
}

export function validateBidRule(draft: BidRuleDraft): DraftErrors {
  const errors: DraftErrors = {};
  const positive = (text: string) => (toNumber(text) ?? 0) > 0;
  if (!positive(draft.maxBid)) errors.maxBid = 'Enter a maximum bid above zero.';
  if (!positive(draft.maxDailyCap)) errors.maxDailyCap = 'Enter a maximum daily cap above zero.';
  if (!positive(draft.maxFrequency) || !Number.isInteger(Number(draft.maxFrequency))) {
    errors.maxFrequency = 'Enter a whole number of impressions.';
  }
  if (draft.strategies.length === 0) errors.strategies = 'Allow at least one strategy.';
  return errors;
}

export function ruleFromDraft(draft: BidRuleDraft, programId: string): BidRule {
  return {
    id: `BID-${programId}`,
    programId,
    maxBid: Number(draft.maxBid),
    maxDailyCap: Number(draft.maxDailyCap),
    maxFrequency: Number(draft.maxFrequency),
    strategies: draft.strategies,
  };
}

/* ------------------------------------------------------------------ */
/* FR-7.3.04 Daily monitor                                             */
/* ------------------------------------------------------------------ */

/** A line further than this from its plan is highlighted. Exactly this far is not. */
export const PACE_TOLERANCE_PCT = 15;

const DAY_MS = 86_400_000;
const daysFrom = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

export function flightDays(line: Pick<MediaLine, 'flightStart' | 'flightEnd'>): number {
  return daysFrom(line.flightStart, line.flightEnd) + 1;
}

/** Whole days of the flight that have run by the end of `asOf`. */
export function elapsedDays(line: Pick<MediaLine, 'flightStart' | 'flightEnd'>, asOf: string): number {
  return Math.min(flightDays(line), Math.max(0, daysFrom(line.flightStart, asOf) + 1));
}

export function plannedDaily(line: Pick<MediaLine, 'budget' | 'flightStart' | 'flightEnd'>): number {
  /* A flight that ends before it starts has no days to spread a budget over. */
  const days = flightDays(line);
  return days > 0 && Number.isFinite(line.budget) ? line.budget / days : 0;
}

export type PaceState = 'Over pace' | 'Under pace' | 'On pace' | 'Not started';

export interface PaceReading {
  expected: number;
  actual: number;
  /** Null until any spend was expected. */
  deviationPct: number | null;
  state: PaceState;
  flagged: boolean;
}

/** Straight-line pacing: the budget spread evenly over the flight. */
export function paceReading(line: Pick<MediaLine, 'budget' | 'flightStart' | 'flightEnd'>, actual: number, asOf: string): PaceReading {
  const expected = plannedDaily(line) * elapsedDays(line, asOf);
  if (!(expected > 0)) {
    /* Report R68: spend where none was planned (a zero budget, before the flight, or on a
       flight that ends before it starts) is over pace, not "Not started". */
    return Number.isFinite(actual) && actual > 0
      ? { expected: 0, actual, deviationPct: null, state: 'Over pace', flagged: true }
      : { expected: 0, actual, deviationPct: null, state: 'Not started', flagged: false };
  }
  const deviationPct = Math.round(((actual - expected) / expected) * 100 * 1000) / 1000;
  const flagged = Math.abs(deviationPct) > PACE_TOLERANCE_PCT;
  return {
    expected,
    actual,
    deviationPct,
    flagged,
    state: !flagged ? 'On pace' : deviationPct > 0 ? 'Over pace' : 'Under pace',
  };
}

export function spentToDate(lineId: string, facts: readonly AdDailyFact[], until?: string): number {
  return total(facts.filter((f) => f.lineId === lineId && (!until || f.date <= until)).map((f) => f.spend));
}

/** The newest day with delivery. The demo clock stands still, so a simulated day moves this on. */
export function monitorDate(facts: readonly Pick<AdDailyFact, 'date'>[]): string {
  return facts.reduce((latest, f) => (f.date > latest ? f.date : latest), addDays(TODAY, -1));
}

export const MONITOR_PERIODS = [
  { value: 'day', label: 'Latest day' },
  { value: 'week', label: 'Last 7 days' },
  { value: 'flight', label: 'Flight to date' },
] as const;
export type MonitorPeriod = (typeof MONITOR_PERIODS)[number]['value'];

export interface LineFigures {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  viewThrough: number;
}

const periodFrom = (period: MonitorPeriod, asOf: string): string =>
  period === 'day' ? asOf : period === 'week' ? addDays(asOf, -6) : '';

export function lineFigures(
  lineId: string,
  facts: readonly AdDailyFact[],
  conversions: readonly ConversionRecord[],
  period: MonitorPeriod,
  asOf: string,
): LineFigures {
  const from = periodFrom(period, asOf);
  const days = facts.filter((f) => f.lineId === lineId && f.date >= from && f.date <= asOf);
  const returned = conversions.filter((c) => c.lineId === lineId && c.at.slice(0, 10) >= from && c.at.slice(0, 10) <= asOf);
  return {
    spend: total(days.map((f) => f.spend)),
    impressions: total(days.map((f) => f.impressions)),
    clicks: total(days.map((f) => f.clicks)),
    conversions: returned.length,
    viewThrough: returned.filter((c) => c.kind === 'View-through').length,
  };
}

export interface MonitorRow {
  id: string;
  line: MediaLine;
  figures: LineFigures;
  spent: number;
  pace: PaceReading;
}

/** Draft lines have not started, so the monitor leaves them out. */
export function monitorRows(
  lines: readonly MediaLine[],
  facts: readonly AdDailyFact[],
  conversions: readonly ConversionRecord[],
  period: MonitorPeriod,
  asOf: string,
): MonitorRow[] {
  return lines
    .filter((l) => l.status !== 'Draft')
    .map((line) => {
      const spent = spentToDate(line.id, facts);
      return {
        id: line.id,
        line,
        spent,
        figures: lineFigures(line.id, facts, conversions, period, asOf),
        pace: paceReading(line, spent, asOf),
      };
    });
}

/**
 * FR-7.3.01's "cannot spend above that line", at the point of delivery. What a line
 * may spend today is held by its daily cap, its own budget, and what is left of the
 * approved maximum across every line on the channel.
 */
export function deliverableSpend(input: {
  requested: number;
  dailyCap: number;
  budget: number;
  spent: number;
  maximum: number;
  channelSpent: number;
}): number {
  const { requested, dailyCap, budget, spent, maximum, channelSpent } = input;
  return Math.max(0, Math.floor(Math.min(requested, dailyCap, budget - spent, maximum - channelSpent)));
}

const clickRate = (lineId: string): number => 0.004 + stableFraction(`ctr-${lineId}`) * 0.008;

function factFor(line: MediaLine, date: string, spend: number): AdDailyFact {
  const impressions = Math.round((spend / line.bidAmount) * 1000);
  return {
    id: `ADF-${line.id}-${date}`,
    lineId: line.id,
    brandId: line.brandId,
    date,
    spend,
    impressions,
    clicks: Math.round(impressions * clickRate(line.id)),
  };
}

/**
 * The demo clock never moves, so this stands in for a day passing. Each active line
 * keeps its pace, under `deliverableSpend`. A paused line delivers nothing, and nor does a
 * line a crisis freeze holds (report R08), whatever its status.
 */
export function simulateDay(input: {
  lines: readonly MediaLine[];
  facts: readonly AdDailyFact[];
  channelLines: readonly ChannelLine[];
  /** R08: the lines a crisis freeze holds. */
  frozenLineIds?: ReadonlySet<string>;
}): AdDailyFact[] {
  const { lines, facts, channelLines, frozenLineIds } = input;
  const asOf = monitorDate(facts);
  const date = addDays(asOf, 1);
  const running = new Map<string, number>();
  const channelKey = (l: MediaLine) => `${l.brandId}|${l.channelId}`;
  for (const line of lines) {
    running.set(channelKey(line), (running.get(channelKey(line)) ?? 0) + spentToDate(line.id, facts));
  }
  return lines.flatMap((line) => {
    if (line.status !== 'Active' || frozenLineIds?.has(line.id) || date < line.flightStart || date > line.flightEnd) return [];
    const spent = spentToDate(line.id, facts);
    const pace = paceReading(line, spent, asOf);
    const factor = pace.expected > 0 ? Math.min(1.5, Math.max(0.5, spent / pace.expected)) : 1;
    const spend = deliverableSpend({
      requested: plannedDaily(line) * factor,
      dailyCap: line.dailyCap,
      budget: line.budget,
      spent,
      maximum: approvedMaximum(channelLines, line.brandId, line.channelId),
      channelSpent: running.get(channelKey(line)) ?? 0,
    });
    running.set(channelKey(line), (running.get(channelKey(line)) ?? 0) + spend);
    return [factFor(line, date, spend)];
  });
}

export const PAUSE_PATCH: Pick<MediaLine, 'status'> = { status: 'Paused' };
export const RESUME_PATCH: Pick<MediaLine, 'status'> = { status: 'Active' };

/**
 * Report R08. What the crisis freeze rule (src/lib/crisisFreeze.ts) reads off a media line:
 * its brand, its campaign's markets, and its own and its campaign's names.
 */
export function lineFreezeSubject(
  line: Pick<MediaLine, 'brandId' | 'campaignId' | 'name'>,
  campaigns: readonly Pick<Campaign, 'id' | 'name' | 'regionIds'>[],
): FreezeSubject {
  const campaign = campaigns.find((c) => c.id === line.campaignId);
  return { brandId: line.brandId, regionIds: campaign?.regionIds ?? [], texts: [line.name, campaign?.name] };
}

/** The status a frozen line shows: it spends nothing and cannot resume until the freeze lifts. */
export const FROZEN_LINE_STATUS = 'Frozen';

/** Report R08. Why this line cannot start or resume, or null. */
export const lineFreezeRefusal = (
  line: Pick<MediaLine, 'id' | 'brandId' | 'campaignId' | 'name'>,
  campaigns: readonly Pick<Campaign, 'id' | 'name' | 'regionIds'>[],
  incidents: readonly FreezeIncident[],
): string | null => freezeRefusal(incidents, lineFreezeSubject(line, campaigns), line.name);

/* ------------------------------------------------------------------ */
/* FR-7.3.05 Conversion return                                         */
/* ------------------------------------------------------------------ */

/** How far back a click can still claim a conversion. */
export const CLICK_LOOKBACK_DAYS = 30;

export const TRACKING_SOURCE = 'Server-side tracking (simulated)';

/** A match has the same id on the same line, and came first, inside the lookback. */
export function matchingClick(
  conversion: Pick<ConversionRecord, 'clickId' | 'lineId' | 'at'>,
  clicks: readonly AdClick[],
): AdClick | undefined {
  if (!conversion.clickId) return undefined;
  const at = Date.parse(conversion.at);
  return clicks.find(
    (c) =>
      c.id === conversion.clickId &&
      c.lineId === conversion.lineId &&
      Date.parse(c.at) <= at &&
      at - Date.parse(c.at) <= CLICK_LOOKBACK_DAYS * DAY_MS,
  );
}

/** FR-7.3.05. No matching click makes it a view-through, whatever the event claimed. */
export function classifyConversion(
  conversion: Pick<ConversionRecord, 'clickId' | 'lineId' | 'at'>,
  clicks: readonly AdClick[],
): ConversionKind {
  return matchingClick(conversion, clicks) ? 'Click-through' : 'View-through';
}

/** What the tracker hands over, classified on the way in. */
export function ingestConversion(input: {
  id: string;
  line: Pick<MediaLine, 'id' | 'brandId' | 'campaignId' | 'channelId' | 'productId'>;
  clickId: string;
  clicks: readonly AdClick[];
  value: number;
  model: BusinessModel;
  accountId?: string;
  at?: string;
}): ConversionRecord {
  const { id, line, clickId, clicks, value, model, accountId = '', at = DEMO_NOW_ISO } = input;
  return {
    id,
    lineId: line.id,
    brandId: line.brandId,
    campaignId: line.campaignId,
    channelId: line.channelId,
    productId: line.productId,
    at,
    clickId,
    kind: classifyConversion({ clickId, lineId: line.id, at }, clicks),
    value,
    unit: reachUnit(model),
    accountId,
    source: TRACKING_SOURCE,
  };
}

export interface ConversionSummary {
  total: number;
  clickThrough: number;
  viewThrough: number;
  viewThroughPct: number;
}

export function conversionSummary(records: readonly Pick<ConversionRecord, 'kind'>[]): ConversionSummary {
  const viewThrough = records.filter((r) => r.kind === 'View-through').length;
  return {
    total: records.length,
    clickThrough: records.length - viewThrough,
    viewThrough,
    viewThroughPct: records.length > 0 ? (viewThrough / records.length) * 100 : 0,
  };
}

export function validateConversionValue(text: string): string | undefined {
  const value = toNumber(text);
  return value === null || value <= 0 ? 'Enter a value above zero.' : undefined;
}

/* ------------------------------------------------------------------ */
/* Product feeds and invoices                                          */
/* ------------------------------------------------------------------ */

/** A product that cannot be sold cannot feed an ad. */
export function feedState(product: { status: string } | undefined): FeedState {
  return product?.status === 'Active' ? 'Live' : 'Held';
}

export function liveFeedProductIds(feeds: readonly ProductFeed[], products: readonly { id: string; status: string }[]): string[] {
  return feeds.filter((f) => feedState(products.find((p) => p.id === f.productId)) === 'Live').map((f) => f.productId);
}

/** The difference finance will accept between a bill and delivered spend. */
export const INVOICE_TOLERANCE_PCT = 2;

export interface InvoiceCheck {
  delivered: number;
  difference: number;
  differencePct: number;
  aboveTolerance: boolean;
}

export function invoiceCheck(invoice: Pick<MediaInvoice, 'lineId' | 'amount' | 'periodEnd'>, facts: readonly AdDailyFact[]): InvoiceCheck {
  const delivered = spentToDate(invoice.lineId, facts, invoice.periodEnd);
  const difference = invoice.amount - delivered;
  const differencePct = delivered > 0 ? (difference / delivered) * 100 : 100;
  return { delivered, difference, differencePct, aboveTolerance: Math.abs(differencePct) > INVOICE_TOLERANCE_PCT };
}

export function invoiceDecision(
  status: Extract<InvoiceStatus, 'Reviewed' | 'Queried'>,
  actorId: string,
  today: string = TODAY,
): Pick<MediaInvoice, 'status' | 'reviewerStakeholderId' | 'reviewedOn'> {
  return { status, reviewerStakeholderId: actorId, reviewedOn: today };
}

/* ------------------------------------------------------------------ */
/* KPI tiles                                                           */
/* ------------------------------------------------------------------ */

/** One brand reads in its own currency. Several convert to the enterprise currency. */
export function totalInCurrency(
  rows: readonly { brandId: string; amount: number }[],
  brandIds: readonly string[],
  edb: EnterpriseDB,
): { value: number; currency: string } {
  const currency = currencyOf(brandIds, edb);
  if (brandIds.length === 1) return { value: total(rows.map((r) => r.amount)), currency };
  const rate = (brandId: string) => usdPerUnit(currencyOf([brandId], edb));
  return { value: total(rows.map((r) => r.amount * rate(r.brandId))), currency: ENTERPRISE_CURRENCY };
}

/** SC-07: every conversion tile names what it counts. */
export function conversionUnitLabel(models: readonly BusinessModel[]): string {
  const units = new Set(models.map(reachUnit));
  if (units.size === 0) return 'conversions';
  return `conversions per ${[...units].sort().join(' or ')}`;
}

/** `rows` read flight to date, whatever period the monitor list is showing. */
export function adtechTiles(input: {
  rows: readonly MonitorRow[];
  conversions: readonly ConversionRecord[];
  asOf: string;
  edb: EnterpriseDB;
  /** The role has no budget view, so the spend tile carries no figure at all. */
  budgetHidden?: boolean;
  /** XC-003: an agency reads "Restricted for agencies" in its place, as on Campaign execution. */
  agency?: boolean;
}): GovernedTileView[] {
  const { rows, conversions, asOf, edb, budgetHidden = false, agency = false } = input;
  const masked = agency ? AGENCY_MASKED_FIELD : MASK;
  const brandIds = [...new Set(rows.map((r) => r.line.brandId))];
  const spend = totalInCurrency(rows.map((r) => ({ brandId: r.line.brandId, amount: r.spent })), brandIds, edb);
  const planned = totalInCurrency(rows.map((r) => ({ brandId: r.line.brandId, amount: r.pace.expected })), brandIds, edb);
  const spendOff = planned.value > 0 && (Math.abs(spend.value - planned.value) / planned.value) * 100 > PACE_TOLERANCE_PCT;
  const impressions = total(rows.map((r) => r.figures.impressions));
  const summary = conversionSummary(conversions);
  const offPace = rows.filter((r) => r.pace.flagged).length;
  const models = brandIds.map((id) => businessModelOf(id, edb));
  const base = {
    version: 1,
    trend: null,
    confidence: 'Modelled' as const,
    periodLabel: `Flight to date, to ${fmtDateShort(asOf)}`,
    lastRefreshAt: DEMO_NOW_ISO,
    sourceLabel: 'Seeded daily facts (simulated)',
    stale: false,
  };
  return [
    {
      ...base,
      name: 'Media spend',
      definition: 'Delivered spend on every started line in scope, against straight-line plan to date.',
      formula: 'Sum of daily spend',
      unitLabel: 'spend across lines',
      ...(budgetHidden
        ? { valueText: masked, masked: true, maskedText: masked }
        : {
            valueText: fmtMoney(spend.value, spend.currency),
            valueHint: moneyHint(spend.value, spend.currency),
            targetText: fmtMoney(planned.value, planned.currency),
          }),
      status: rows.length === 0 ? 'No data yet' : spendOff ? 'At risk' : 'On track',
    },
    {
      ...base,
      name: 'Delivery',
      definition: 'Impressions served on every started line in scope.',
      formula: 'Sum of daily impressions',
      unitLabel: 'impressions',
      valueText: impressions.toLocaleString(DEFAULT_LOCALE),
      status: 'No target',
    },
    {
      ...base,
      name: 'Conversions',
      definition: 'Conversions returned by server-side tracking, click-through and view-through together.',
      formula: 'Count of conversion records',
      unitLabel: conversionUnitLabel(models),
      valueText: summary.total.toLocaleString(DEFAULT_LOCALE),
      status: 'No target',
      sourceLabel: TRACKING_SOURCE,
    },
    {
      ...base,
      name: 'View-through share',
      definition: 'Share of returned conversions with no matching click. They count, and they stay labelled.',
      formula: 'View-through conversions / all conversions',
      unitLabel: 'of conversions',
      valueText: `${summary.viewThroughPct.toFixed(1)}%`,
      status: 'No target',
      sourceLabel: TRACKING_SOURCE,
    },
    {
      ...base,
      name: 'Lines off pace',
      definition: `Started lines more than ${PACE_TOLERANCE_PCT} percent over or under straight-line pace.`,
      formula: 'Count where |actual - expected| / expected > 15%',
      unitLabel: `of ${rows.length} lines`,
      valueText: String(offPace),
      status: offPace > 0 ? 'At risk' : 'On track',
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface AdtechSeed {
  lines: MediaLine[];
  budgetChanges: BudgetChange[];
  uploads: AudienceUpload[];
  bidRules: BidRule[];
  dailyFacts: AdDailyFact[];
  clicks: AdClick[];
  conversions: ConversionRecord[];
  feeds: ProductFeed[];
  invoices: MediaInvoice[];
}

const SEED_BUYS: Record<BusinessModel, BuyType[]> = {
  B2B: ['Account-based ads', 'Professional networks'],
  B2C: ['Programmatic', 'Retail media', 'Social'],
  mixed: ['Programmatic', 'Account-based ads'],
};
/** ADT-004. A mixed brand on a pack that sells through retailers buys retail media in place of account-based ads. */
const TRADE_MIXED_BUYS: BuyType[] = ['Programmatic', 'Retail media'];

/**
 * Each line's weight within its campaign's media booking, and, for a campaign whose plan
 * books no media, its share of the channel's maximum. They leave room, so a change can fit.
 */
const LINE_SHARES = [0.3, 0.25, 0.2];
/** ADT-005. A seeded line takes at most this part of its channel's approved maximum, so a change can still fit. */
const CHANNEL_ROOM = 0.8;

/** Illustrative rates. Account-based inventory costs more and is shown less often. */
const MODEL_RATES: Record<BusinessModel, { cpm: number; frequency: number; ruleFrequency: number; strategies: BidStrategy[] }> = {
  B2B: { cpm: 42, frequency: 4, ruleFrequency: 6, strategies: ['Fixed CPM', 'Target CPA'] },
  B2C: { cpm: 9, frequency: 7, ruleFrequency: 10, strategies: [...BID_STRATEGIES] },
  mixed: { cpm: 18, frequency: 5, ruleFrequency: 8, strategies: [...BID_STRATEGIES] },
};

/** The seed's guardrail sits this far above the going rate, so a bid has room to move. */
const GUARDRAIL_HEADROOM = 1.5;
const DAYS_RUN = 20;
const DAYS_LEFT = 9;
const OVER_PACE = 1.25;
const UNDER_PACE = 0.7;

const roundUpTo = (value: number, unit: number): number => Math.ceil(value / unit) * unit;
const twoPlaces = (value: number): number => Math.round(value * 100) / 100;
const latest = (a: string, b: string): string => (a > b ? a : b);
const earliest = (a: string, b: string): string => (a < b ? a : b);
const padded = (prefix: string, n: number, width = 3): string => `${prefix}-${String(n).padStart(width, '0')}`;
const stampDaysAgo = (days: number): string => `${addDays(TODAY, -days)}T09:00:00.000Z`;

/** Live campaigns deliver now. Otherwise a line waits on one still to run. */
function campaignsFor(brandId: string, db: SeedDB, inOpenProgram: (id: string) => boolean, assigned: (id: string) => boolean): Campaign[] {
  const rank = (c: Campaign) => (assigned(c.id) ? 0 : 2) + (inOpenProgram(c.id) ? 0 : 1);
  const open = db.campaigns.filter((c) => c.brandId === brandId && c.endDate > TODAY);
  const live = open.filter((c) => c.status === 'Live').sort((a, b) => rank(a) - rank(b));
  if (live.length > 0) return live;
  return open.filter((c) => ['Approved', 'In Approval', 'Planned', 'Draft'].includes(c.status)).sort((a, b) => rank(a) - rank(b));
}

function seedLines(pack: DemoPackId, agency: AgencyScope | null): MediaLine[] {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const { lines: channelLines } = getChannelsSeed(pack);
  const { channels } = getChannelCreativeSeed(pack);
  const { programs } = getLoopSeed(pack);
  const { audiences } = getCustomersSeed(pack);
  const owner = db.stakeholders.find((s) => s.role === PROGRAMMATIC_SPECIALIST_ROLE)?.id ?? db.stakeholders[0].id;
  const inOpenProgram = (id: string) => programForCampaign(programs, id) !== undefined;
  const assigned = (id: string) => agency?.campaignIds.has(id) ?? false;
  const lines: MediaLine[] = [];

  for (const brand of db.brands) {
    const options = fundingOptions(channelLines, channels, brand.id);
    const picks = campaignsFor(brand.id, db, inOpenProgram, assigned);
    if (options.length === 0 || picks.length === 0) continue;
    /* ADT-003: a buy draws on its own paid channel. A plan that approves none of that kind keeps the brand's first. */
    const fundingOf = (buyType: BuyType) => fundingForBuy(options, channels, buyType)[0] ?? options[0];
    const model = businessModelOf(brand.id, edb);
    const rates = MODEL_RATES[model];
    const buys = model === 'mixed' && edb.tradeAccounts ? TRADE_MIXED_BUYS : SEED_BUYS[model];
    /* An agency whose only campaign has not started still needs a line to bid on. */
    const waiting = db.campaigns.find(
      (c) => c.brandId === brand.id && assigned(c.id) && c.status !== 'Live' && c.startDate > TODAY,
    );
    const products = edb.products.filter((p) => p.brandId === brand.id && p.status === 'Active');
    const brandAudience = audiences.find((a) => a.brandId === brand.id && a.status === 'Active');

    buys.forEach((buyType, index) => {
      const last = index === buys.length - 1;
      const usesAssigned = picks.some((c) => assigned(c.id));
      const campaign = last && waiting && !usesAssigned ? waiting : picks[index % picks.length];
      const active = campaign.status === 'Live';
      const start = active
        ? latest(campaign.startDate, addDays(TODAY, -DAYS_RUN))
        : latest(campaign.startDate, addDays(TODAY, 1));
      const end = earliest(campaign.endDate, active ? addDays(TODAY, DAYS_LEFT) : addDays(start, DAYS_RUN + DAYS_LEFT));
      const id = padded('MDL', lines.length + 1);
      const linked = edb.campaignProducts.find((l) => l.id === campaign.id)?.productId;
      const product = linked && products.some((p) => p.id === linked) ? linked : products[index % Math.max(1, products.length)]?.id;
      const funding = fundingOf(buyType);
      /* Replaced by the campaign's media booking below when its plan books any (ADT-005). */
      const budget = Math.floor((funding.maximum * LINE_SHARES[index]) / 10) * 10;
      lines.push({
        id,
        name: `${campaign.name} ${buyType.toLowerCase()}`,
        brandId: brand.id,
        campaignId: campaign.id,
        channelId: funding.channelId,
        buyType,
        productId: buyType === 'Retail media' ? (product ?? '') : '',
        audienceId: brandAudience?.id ?? '',
        budget,
        flightStart: start,
        flightEnd: end,
        status: active ? 'Active' : 'Draft',
        bidStrategy: rates.strategies[index % rates.strategies.length],
        bidAmount: twoPlaces(rates.cpm * (0.8 + 0.4 * stableFraction(`bid-${id}`))),
        dailyCap: roundUpTo((budget / (daysFrom(start, end) + 1)) * 1.6, 10),
        frequencyCap: rates.frequency,
        ownerStakeholderId: owner,
      });
    });
  }
  return bookedLines(pack, lines, channelLines, edb);
}

/**
 * ADT-005. A campaign's media lines split the media its plan line books (Planning's "Media
 * booking" commitments), in the brand's currency, so the lines add up to the booking shown on
 * Planning. Every line on a channel shares `CHANNEL_ROOM` of that channel's approved maximum
 * equally, so the lines never pass it and a change can still fit; what does not fit a line
 * moves to the campaign's other lines, and what fits nowhere stays unbooked
 * (`campaignMediaBooking` says how much). A campaign whose plan books no media keeps the
 * lines' share of the channel.
 */
function bookedLines(
  pack: DemoPackId,
  lines: readonly MediaLine[],
  channelLines: readonly ChannelLine[],
  edb: EnterpriseDB,
): MediaLine[] {
  const booked = mediaBookedByCampaign(pack);
  const onChannel = (line: MediaLine) => lines.filter((l) => l.brandId === line.brandId && l.channelId === line.channelId).length;
  const capOf = (line: MediaLine) =>
    Math.floor((approvedMaximum(channelLines, line.brandId, line.channelId) * CHANNEL_ROOM) / onChannel(line));
  const budgets = new Map<string, number>();
  for (const campaignId of [...new Set(lines.map((l) => l.campaignId))]) {
    const own = lines.filter((l) => l.campaignId === campaignId);
    const heldAmount = booked.get(campaignId) ?? 0;
    if (heldAmount <= 0) {
      for (const line of own) budgets.set(line.id, Math.min(line.budget, capOf(line)));
      continue;
    }
    const target = Math.round(heldToShown(heldAmount, currencyOf([own[0].brandId], edb)));
    const weights = own.map((line) => LINE_SHARES[lines.filter((l) => l.brandId === line.brandId).indexOf(line)] ?? LINE_SHARES[0]);
    const parts = fillWithin(target, weights, own.map(capOf));
    own.forEach((line, i) => budgets.set(line.id, parts[i]));
  }
  return lines.map((line) => {
    const budget = budgets.get(line.id) ?? line.budget;
    return { ...line, budget, dailyCap: roundUpTo((budget / (daysFrom(line.flightStart, line.flightEnd) + 1)) * 1.6, 10) };
  });
}

/** Split `total` whole units by `weights`, no part above its cap; what a capped part cannot take goes to the others. */
function fillWithin(totalAmount: number, weights: readonly number[], caps: readonly number[]): number[] {
  const parts = weights.map(() => 0);
  let open = weights.map((_, i) => i).filter((i) => caps[i] > 0);
  let left = totalAmount;
  while (left > 0 && open.length > 0) {
    const shares = splitExact(left, open.map((i) => weights[i]), 1);
    left = 0;
    open.forEach((i, k) => {
      const take = Math.min(shares[k], caps[i] - parts[i]);
      parts[i] += take;
      left += shares[k] - take;
    });
    open = open.filter((i) => parts[i] < caps[i]);
  }
  return parts;
}

/** ADT-005. Media each campaign's plan line books (held), from Planning's commitments. */
export function mediaBookedByCampaign(pack: DemoPackId = activeDemoPackId()): ReadonlyMap<string, number> {
  const { planLines, commitments } = getPlanningSeed(pack);
  const byLine = new Map(planLines.map((l) => [l.id, l.campaignId] as const));
  const booked = new Map<string, number>();
  for (const c of commitments) {
    const campaignId = byLine.get(c.planLineId);
    if (c.kind !== 'Media booking' || !campaignId) continue;
    booked.set(campaignId, (booked.get(campaignId) ?? 0) + c.amount);
  }
  return booked;
}

export interface CampaignMediaBooking {
  campaignId: string;
  /** What the plan books, in the brand's currency, as Planning shows it. */
  booked: number;
  /** What the campaign's media lines hold. */
  onLines: number;
  /** Booked on the plan and not on a line: the channel plan approves no more for its channels. */
  unplaced: number;
}

/**
 * ADT-005. The campaign's media booking on Planning against its media lines, in the
 * brand's currency. Null when the plan books no media for it.
 */
export function campaignMediaBooking(
  campaignId: string,
  lines: readonly Pick<MediaLine, 'campaignId' | 'budget'>[],
  heldBooking: number,
  currency: string,
): CampaignMediaBooking | null {
  if (heldBooking <= 0) return null;
  const booked = Math.round(heldToShown(heldBooking, currency));
  const onLines = total(lines.filter((l) => l.campaignId === campaignId).map((l) => l.budget));
  return { campaignId, booked, onLines, unplaced: Math.max(0, booked - onLines) };
}

/**
 * PERF-001. What a campaign's paid media delivered and returned, from AdTech's daily facts
 * and conversion returns: the spend, the purchases, what they were worth (the attributed
 * sales value Attribution credits the same lines with), and the ratios a performance
 * marketer reads. Amounts are held (USD), so Performance formats them like every other
 * figure; `usdPerUnit` turns a brand's own currency into held money.
 */
export interface CampaignMediaReturn {
  campaignId: string;
  spend: number;
  impressions: number;
  conversions: number;
  value: number;
  /** Spend per purchase. Null with no purchase. */
  costPerPurchase: number | null;
  /** Spend per thousand impressions. Null with no impression. */
  cpm: number | null;
  /** Sales value per unit of spend. Null with no spend. */
  roas: number | null;
  /** (value - spend) / spend. Null with no spend or no value. */
  roi: number | null;
}

export function campaignMediaReturn(
  campaignId: string,
  input: {
    lines: readonly Pick<MediaLine, 'id' | 'campaignId' | 'brandId'>[];
    facts: readonly Pick<AdDailyFact, 'lineId' | 'spend' | 'impressions'>[];
    conversions: readonly Pick<ConversionRecord, 'campaignId' | 'brandId' | 'value'>[];
    /** Held money per unit of the brand's currency. */
    heldPerUnit: (brandId: string) => number;
  },
): CampaignMediaReturn {
  const own = input.lines.filter((l) => l.campaignId === campaignId);
  const brandOf = new Map(own.map((l) => [l.id, l.brandId] as const));
  const facts = input.facts.filter((f) => brandOf.has(f.lineId));
  const spend = total(facts.map((f) => f.spend * input.heldPerUnit(brandOf.get(f.lineId) ?? '')));
  const impressions = total(facts.map((f) => f.impressions));
  const returned = input.conversions.filter((c) => c.campaignId === campaignId);
  const value = total(returned.map((c) => c.value * input.heldPerUnit(c.brandId)));
  const conversions = returned.length;
  return {
    campaignId,
    spend,
    impressions,
    conversions,
    value,
    costPerPurchase: conversions > 0 && spend > 0 ? spend / conversions : null,
    cpm: impressions > 0 && spend > 0 ? (spend / impressions) * 1000 : null,
    roas: spend > 0 ? value / spend : null,
    roi: spend > 0 && value > 0 ? (value - spend) / spend : null,
  };
}

/** PERF-001. The returns of several campaigns, summed: the Estimated ROI tile. */
export function mediaReturnTotal(rows: readonly CampaignMediaReturn[]): { spend: number; value: number; roi: number | null; measured: number } {
  const measured = rows.filter((r) => r.roi !== null);
  const spend = total(measured.map((r) => r.spend));
  const value = total(measured.map((r) => r.value));
  return { spend, value, roi: spend > 0 && value > 0 ? (value - spend) / spend : null, measured: measured.length };
}

function seedRules(pack: DemoPackId, lines: readonly MediaLine[]): BidRule[] {
  const edb = getEnterpriseDB(pack);
  const { programs } = getLoopSeed(pack);
  return programs
    .filter((p) => p.status !== 'Closed')
    .map((program): BidRule => {
      const rates = MODEL_RATES[businessModelOf(program.brandId, edb)];
      const covered = lines.filter((l) => program.campaignIds.includes(l.campaignId));
      const largestDaily = Math.max(0, ...covered.map(plannedDaily));
      return {
        id: `BID-${program.id}`,
        programId: program.id,
        maxBid: twoPlaces(rates.cpm * GUARDRAIL_HEADROOM),
        maxDailyCap: Math.max(100, roundUpTo(largestDaily * 3, 10)),
        maxFrequency: rates.ruleFrequency,
        strategies: rates.strategies,
      };
    });
}

/** The lines the demo highlights. Kept on brands the Campaign Manager holds, so both roles see them. */
function pacedLines(
  lines: readonly MediaLine[],
  heldBrands: readonly string[],
  programs: readonly Program[],
): { over?: MediaLine; under?: MediaLine; spare?: MediaLine } {
  const active = lines.filter((l) => l.status === 'Active');
  const held = active.filter((l) => heldBrands.includes(l.brandId));
  const uncovered = (l: MediaLine) => (programForCampaign(programs, l.campaignId) ? 0 : 1);
  /* A line someone is meant to rein in should have a guardrail to work inside. */
  const pool = [...(held.length >= 3 ? held : active)].sort((a, b) => uncovered(a) - uncovered(b));
  const over = pool[0];
  const under = pool.find((l) => l.brandId !== over?.brandId) ?? pool[1];
  return { over, under, spare: pool.find((l) => l !== over && l !== under) };
}

function seedFacts(line: MediaLine, pace: number): AdDailyFact[] {
  const lastDay = addDays(TODAY, -1);
  const days = Array.from({ length: elapsedDays(line, lastDay) }, (_, i) => addDays(line.flightStart, i));
  const target = Math.min(line.budget, Math.round(plannedDaily(line) * days.length * pace));
  const spends = splitExact(target, days.map((d) => 0.9 + 0.2 * stableFraction(`${line.id}-${d}`)), 1);
  return days.map((date, i) => factFor(line, date, spends[i]));
}

/** Every fourth return carries no click, and one carries a click id the log never saw. */
function seedConversions(
  pack: DemoPackId,
  lines: readonly MediaLine[],
  facts: readonly AdDailyFact[],
): { clicks: AdClick[]; conversions: ConversionRecord[] } {
  const edb = getEnterpriseDB(pack);
  const { accounts } = getAccountsSeed(pack);
  const clicks: AdClick[] = [];
  const conversions: ConversionRecord[] = [];
  let staleSeeded = false;
  for (const line of lines.filter((l) => l.status === 'Active')) {
    const days = facts.filter((f) => f.lineId === line.id);
    if (days.length === 0) continue;
    const model = businessModelOf(line.brandId, edb);
    const count = 6 + Math.floor(stableFraction(`conv-${line.id}`) * 14);
    const spent = total(days.map((f) => f.spend));
    const value = Math.max(20, Math.round((spent / count) * (model === 'B2B' ? 6 : 3)));
    const held = reachUnit(model) === 'account' ? accounts.filter((a) => a.brandIds.includes(line.brandId)) : [];
    for (let i = 0; i < count; i += 1) {
      const id = padded('CNV', conversions.length + 1, 4);
      const day = days[Math.floor(stableFraction(`day-${id}`) * days.length)];
      const hour = 8 + Math.floor(stableFraction(`hour-${id}`) * 14);
      const at = `${day.date}T${String(hour).padStart(2, '0')}:00:00.000Z`;
      let clickId = '';
      if (i % 4 !== 3) {
        clickId = padded('CLK', clicks.length + 1, 4);
        clicks.push({ id: clickId, lineId: line.id, at: new Date(Date.parse(at) - (1 + (i % 6)) * 3_600_000).toISOString() });
      } else if (!staleSeeded) {
        clickId = 'CLK-EXPIRED';
        staleSeeded = true;
      }
      conversions.push(
        ingestConversion({
          id,
          line,
          clickId,
          clicks,
          value: Math.round(value * (0.8 + 0.4 * stableFraction(`value-${id}`))),
          model,
          accountId: held[i % Math.max(1, held.length)]?.id ?? '',
          at,
        }),
      );
    }
  }
  return { clicks, conversions };
}

/** Run through the live gate, so the seed cannot show a row consent would have stopped. */
function seedUploads(pack: DemoPackId): AudienceUpload[] {
  const edb = getEnterpriseDB(pack);
  const base = getCustomerDataSeed(pack);
  const customers = getCustomersSeed(pack);
  const { accounts, contacts } = getAccountsSeed(pack);
  const ctx: AudienceContext = {
    pack,
    individuals: base.individuals,
    relationships: base.relationships,
    consent: graphConsent(base.consent, customers.merges),
    notices: base.notices,
    accounts,
    contacts,
  };
  const destinations = adDestinations(base.connectors);
  const pairs = customers.audiences
    .filter((a) => a.status === 'Active')
    .flatMap((audience) =>
      destinations.filter((d) => audience.destinationIds.includes(d.id)).map((destination) => ({ audience, destination })),
    );
  const uploads = pairs.map(({ audience, destination }, index) =>
    uploadAudience({
      id: padded('UPL', index + 1),
      audience,
      destination,
      ctx,
      model: businessModelOf(audience.brandId, edb),
      at: stampDaysAgo(3 + index),
    }),
  );
  /* The newest attempt on the first pair failed, so the retry has a case. */
  const [first] = pairs;
  if (!first) return uploads;
  return [
    ...uploads,
    uploadAudience({
      id: padded('UPL', uploads.length + 1),
      audience: first.audience,
      destination: first.destination,
      ctx,
      model: businessModelOf(first.audience.brandId, edb),
      at: stampDaysAgo(1),
      failure: { code: 'RATE_LIMITED', reason: `${first.destination.system} refused the upload: rate limit reached (simulated).` },
    }),
  ];
}

function seedInvoices(pack: DemoPackId, lines: readonly MediaLine[], facts: readonly AdDailyFact[], reviewerId: string): MediaInvoice[] {
  const periodEnd = addDays(TODAY, -8);
  return lines
    .filter((l) => l.status === 'Active')
    .map((line, index): MediaInvoice => {
      const delivered = spentToDate(line.id, facts, periodEnd);
      /* The second bill runs high, so the tolerance has a case on every pack. */
      const factor = index === 1 ? 1.06 : 1 + (stableFraction(`inv-${line.id}`) - 0.5) * 0.01;
      const reviewed = index === 2;
      return {
        id: padded('INV', index + 1),
        lineId: line.id,
        brandId: line.brandId,
        supplier: `${line.buyType} platform (simulated)`,
        periodEnd,
        amount: Math.round(delivered * factor),
        status: reviewed ? 'Reviewed' : 'Awaiting review',
        reviewerStakeholderId: reviewed ? reviewerId : '',
        reviewedOn: reviewed ? addDays(TODAY, -2) : '',
      };
    });
}

function seedChanges(lines: readonly MediaLine[], spare: MediaLine | undefined, approverId: string, ownerId: string): BudgetChange[] {
  const changes: BudgetChange[] = [];
  const decided = lines.find((l) => l.status === 'Active' && l !== spare);
  if (decided) {
    changes.push({
      id: padded('MBC', 1),
      lineId: decided.id,
      brandId: decided.brandId,
      fromAmount: roundUpTo(decided.budget * 0.9, 10),
      toAmount: decided.budget,
      reason: 'Moved to the flight start after the channel plan was approved.',
      requestedBy: ownerId,
      requestedOn: addDays(TODAY, -24),
      status: 'Approved',
      decidedBy: approverId,
      decidedOn: addDays(TODAY, -23),
    });
  }
  if (spare) {
    changes.push({
      id: padded('MBC', changes.length + 1),
      lineId: spare.id,
      brandId: spare.brandId,
      fromAmount: spare.budget,
      toAmount: roundUpTo(spare.budget * 1.1, 10),
      reason: 'Conversions are running ahead of plan, so the line can take more.',
      requestedBy: ownerId,
      requestedOn: addDays(TODAY, -1),
      status: 'Pending',
      decidedBy: '',
      decidedOn: '',
    });
  }
  return changes;
}

function build(pack: DemoPackId): AdtechSeed {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const specialist = db.stakeholders.find((s) => s.role === PROGRAMMATIC_SPECIALIST_ROLE);
  const approver = db.stakeholders.find((s) => s.role === MEDIA_BUDGET_APPROVER_ROLE);
  const reviewer = db.stakeholders.find((s) => s.role === INVOICE_REVIEWER_ROLE);
  const lines = seedLines(pack, agencyScopeForRole(db, AGENCY_BUYER_ROLE));
  const { over, under, spare } = pacedLines(lines, specialist?.brandIds ?? [], getLoopSeed(pack).programs);
  const paceOf = (line: MediaLine): number => {
    if (line === over) return OVER_PACE;
    if (line === under) return UNDER_PACE;
    return 0.95 + 0.1 * stableFraction(`pace-${line.id}`);
  };
  const dailyFacts = lines.filter((l) => l.status === 'Active').flatMap((l) => seedFacts(l, paceOf(l)));
  return {
    lines,
    budgetChanges: seedChanges(lines, spare, approver?.id ?? db.stakeholders[0].id, specialist?.id ?? db.stakeholders[0].id),
    uploads: seedUploads(pack),
    bidRules: seedRules(pack, lines),
    dailyFacts,
    ...seedConversions(pack, lines, dailyFacts),
    feeds: edb.products.map((product, index): ProductFeed => ({
      id: `FED-${product.id}`,
      productId: product.id,
      brandId: product.brandId,
      items: edb.offers.filter((o) => o.productId === product.id).length,
      lastSyncAt: stampDaysAgo(index % 3),
    })),
    invoices: seedInvoices(pack, lines, dailyFacts, reviewer?.id ?? db.stakeholders[0].id),
  };
}

const cache = new Map<DemoPackId, AdtechSeed>();

export function getAdtechSeed(pack: DemoPackId = activeDemoPackId()): AdtechSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const built = build(pack);
  cache.set(pack, built);
  return built;
}

/** Every link in this module's seed. Empty means healthy. */
export function assertAdtechLinks(seed: AdtechSeed, db: SeedDB, channels: readonly { id: string }[], programs: readonly { id: string }[]): string[] {
  const problems: string[] = [];
  const has = (rows: readonly { id: string }[], id: string) => rows.some((row) => row.id === id);
  for (const line of seed.lines) {
    if (!has(db.brands, line.brandId)) problems.push(`${line.id} -> brand`);
    if (!has(db.campaigns, line.campaignId)) problems.push(`${line.id} -> campaign`);
    if (!has(channels, line.channelId)) problems.push(`${line.id} -> channel`);
    if (!has(db.stakeholders, line.ownerStakeholderId)) problems.push(`${line.id} -> owner`);
  }
  for (const rows of [seed.budgetChanges, seed.dailyFacts, seed.clicks, seed.conversions, seed.invoices]) {
    for (const row of rows) if (!has(seed.lines, row.lineId)) problems.push(`${row.id} -> line`);
  }
  for (const rule of seed.bidRules) if (!has(programs, rule.programId)) problems.push(`${rule.id} -> program`);
  return problems;
}
