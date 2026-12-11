/**
 * M5.3 Channel Connectors: the channel-results layer.
 *
 * X7 at /integrations is the platform connector registry. This module sits on top of
 * it and holds what a channel owner needs: tracking templates, promo codes and links,
 * results import, the retail media feed and the channel view.
 *
 * Nothing calls out. A feed run, a portal pull and a retry each write a local record,
 * and the page labels them simulated.
 *
 * One rule carries the totals: `attributionTotals`. The channel view and M8.1 both read
 * it, so the two cannot disagree. It adds three routes: seed deliveries credited by the
 * chosen model, connector results, and AdTech conversions. `compareWithAttribution` says
 * plainly what the comparison covers, and only a channel none of the three can reach is
 * left out of it.
 *
 * Seeded states exist so each acceptance check has something to show, on every brand:
 *   - a connector missing a required tracking field, which cannot go live (FR-5.3.01)
 *   - a promo code used outside its campaign window, flagged (FR-5.3.02)
 *   - a batch with rejected rows to correct inline, and a file rejected for a missing
 *     campaign ID with its row numbers (FR-5.3.03)
 *   - unmatched retail rows waiting for manual mapping, and a failed portal showing its
 *     last successful sync (FR-5.3.04)
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import { demoWeek } from '@/lib/demoClock';
import type { AppRole, Campaign, SeedDB } from '@/data/types';
import { agencyScopeForRole, isAgencyRestricted } from '@/lib/agencyScope';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { isNewOrgRole, withOrgRights } from '@/lib/orgRoles';
import { canSeeBudgetLine } from '@/lib/budgetAccess';
import { MASK } from './customerData';
import { attributeCampaign, type AttributionModelKey } from '@/services/attribution';
import { fmtMoney } from './accounts';
import type { ConversionRecord } from './adtech';
import { getBrandMarketSeed } from './brandMarket';
import { canUseInPlan, getChannelCreativeSeed, type ChannelRegisterEntry } from './channelCreative';
import {
  DEMAND_GEN_DIRECTOR_ROLE,
  FINANCE_PARTNER_ROLE,
  MIX_PERIODS,
  approvedMaximum,
  fmtShare,
  moneyHint,
  registerRows,
  reviewState,
  type ChannelLine,
  type ChannelPeriodFact,
  type ChannelScope,
  type DraftErrors,
  type ReviewState,
} from './channels';
import {
  filterByConsent,
  getCustomerDataSeed,
  type BrandRelationship,
  type ConsentChannel,
  type ConsentNotice,
  type ConsentRecord,
  type Individual,
} from './customerData';
import { personasFor } from './dxp';
import { businessModelOf, getEnterpriseDB } from './index';
import type { GovernedTileView } from './scorecard';
import { stableFraction } from './strategy';
import type { BusinessModel } from './types';

export const CONNECTOR_COLLECTIONS = {
  setups: 'connectors.setups',
  codes: 'connectors.codes',
  batches: 'connectors.batches',
  results: 'connectors.results',
  retailSources: 'connectors.retailSources',
  retailRows: 'connectors.retailRows',
  costReviews: 'connectors.costReviews',
} as const;

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's agency manager: uploads for assigned campaigns only. */
export const AGENCY_MANAGER_ROLE: AppRole = 'Agency User';
/** The spec's finance role: reviews cost, and changes nothing else. */
export const FINANCE_ROLE: AppRole = FINANCE_PARTNER_ROLE;

export const ROLE_NOTE =
  "A channel owner is the owner named in the channel register, and the CMO can stand in for any owner. An agency manager is the Agency User, who uploads for assigned campaigns only. Finance is the Executive, who reviews cost.";

/**
 * M5.3 by function. Each of these edits one kind of channel on a brand they hold, whoever
 * the register names as its owner: events, press, or trade and distributor retail.
 */
const CHANNEL_KINDS_OF: Readonly<Partial<Record<AppRole, readonly string[]>>> = {
  'Corporate Event Manager': ['event', 'trade-show'],
  /* CONN-001: the PR Lead also runs the influencer and event connectors, the trade specialist sampling. */
  'PR Lead / Corporate Communications Manager': ['press', 'analyst-relations', 'influencer', 'event'],
  'Trade Marketing Specialist': ['retail-media', 'sampling'],
  'Distributor Account Lead': ['retail-media'],
};
type ConnectorChannel = Pick<ChannelRegisterEntry, 'ownerStakeholderId'> & Partial<Pick<ChannelRegisterEntry, 'kind'>>;
const FUNCTION_EDIT_ROLES: readonly AppRole[] = withOrgRights<AppRole>([], 'connectors', 'E');
const FUNCTION_CREATE_ROLES: readonly AppRole[] = withOrgRights<AppRole>([], 'connectors', 'C');

/** SC-04 and the role line of M5.3: the channel's owner, on a brand they hold. */
export function canEditResults(
  role: AppRole,
  channel: ConnectorChannel,
  actorId: string,
  brandId: string,
  actorBrandIds: readonly string[],
): boolean {
  if (role === DEMAND_GEN_DIRECTOR_ROLE) return true;
  if (!actorBrandIds.includes(brandId)) return false;
  if (FUNCTION_EDIT_ROLES.includes(role)) return (CHANNEL_KINDS_OF[role] ?? []).includes(channel.kind ?? '');
  return channel.ownerStakeholderId === actorId;
}

/** A new connector. Someone the document gives edit without create keeps to the ones there are. */
export function canAddSetup(
  role: AppRole,
  channel: ConnectorChannel,
  actorId: string,
  brandId: string,
  actorBrandIds: readonly string[],
): boolean {
  if (isNewOrgRole(role) && !FUNCTION_CREATE_ROLES.includes(role)) return false;
  return canEditResults(role, channel, actorId, brandId, actorBrandIds);
}

/** An agency may upload, but `validateRow` holds it to its assigned campaigns. */
export function canUploadResults(
  role: AppRole,
  channel: ConnectorChannel,
  actorId: string,
  brandId: string,
  actorBrandIds: readonly string[],
): boolean {
  if (role === AGENCY_MANAGER_ROLE) return actorBrandIds.includes(brandId);
  return canEditResults(role, channel, actorId, brandId, actorBrandIds);
}

export const canReviewCost = (role: AppRole): boolean => role === FINANCE_ROLE;

/** Agency users have no budget, audience or KPI visibility, so these show masked. */
export const canSeeChannelFigures = (role: AppRole): boolean => !isAgencyRestricted(role);
/** Cost and budget are also closed to a structure role with no budget view. Its results stay open. */
export const canSeeChannelCost = (role: AppRole): boolean => canSeeChannelFigures(role) && canSeeBudgetLine(role);

/* ------------------------------------------------------------------ */
/* FR-5.3.01 Tracking templates                                        */
/* ------------------------------------------------------------------ */

export type FieldType = 'integer' | 'money' | 'text';

export interface TrackingField {
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  /** About the connector, not a weekly measure, so result rows do not carry it. */
  setupOnly?: boolean;
}

export interface TrackingTemplate {
  /** Matches `ChannelRegisterEntry.kind`. */
  kind: string;
  fields: TrackingField[];
  /** The field that adds up as reach. */
  reachKey: string;
  /** The field that adds up as conversions. */
  conversionKey: string;
  /** Multiplied together to give a row's cost. */
  costKeys: string[];
}

const text = (key: string, label: string): TrackingField => ({ key, label, type: 'text', required: true, setupOnly: true });
const count = (key: string, label: string, required = true): TrackingField => ({ key, label, type: 'integer', required });
const money = (key: string, label: string): TrackingField => ({ key, label, type: 'money', required: true });

/** Seven consumer and media channels, then partner, event and webinar for B2B. */
export const TRACKING_TEMPLATES: readonly TrackingTemplate[] = [
  {
    kind: 'retail-media',
    fields: [text('retailer_account', 'Retailer account'), count('impressions', 'Impressions'), count('sales', 'Sales'), money('cost', 'Media cost')],
    reachKey: 'impressions',
    conversionKey: 'sales',
    costKeys: ['cost'],
  },
  {
    kind: 'sampling',
    fields: [
      text('fulfilment_partner', 'Fulfilment partner'),
      count('sampling_units', 'Sampling units'),
      count('trials', 'Trials'),
      money('cost_per_trial', 'Cost per trial'),
      count('repeat_purchases', 'Repeat purchases', false),
    ],
    reachKey: 'sampling_units',
    conversionKey: 'trials',
    costKeys: ['cost_per_trial', 'trials'],
  },
  {
    kind: 'podcast',
    fields: [text('show_name', 'Show'), count('downloads', 'Downloads'), count('code_redemptions', 'Code redemptions'), money('cost', 'Sponsorship cost')],
    reachKey: 'downloads',
    conversionKey: 'code_redemptions',
    costKeys: ['cost'],
  },
  {
    kind: 'affiliate',
    fields: [text('network', 'Affiliate network'), count('clicks', 'Clicks'), count('sales', 'Sales'), money('cost', 'Commission paid')],
    reachKey: 'clicks',
    conversionKey: 'sales',
    costKeys: ['cost'],
  },
  {
    kind: 'out-of-home',
    fields: [
      text('media_owner', 'Media owner'),
      count('panels', 'Panels booked'),
      count('impressions', 'Estimated impressions'),
      count('responses', 'Scans and responses'),
      money('cost', 'Media cost'),
    ],
    reachKey: 'impressions',
    conversionKey: 'responses',
    costKeys: ['cost'],
  },
  {
    kind: 'direct-mail',
    fields: [
      text('mail_house', 'Mail house'),
      count('pieces_mailed', 'Pieces mailed'),
      count('responses', 'Responses'),
      money('cost', 'Print and postage'),
      count('returned', 'Returned pieces', false),
    ],
    reachKey: 'pieces_mailed',
    conversionKey: 'responses',
    costKeys: ['cost'],
  },
  {
    kind: 'influencer',
    fields: [
      text('creator_handle', 'Creator handle'),
      count('reach', 'Reach'),
      count('engagements', 'Engagements'),
      count('sales', 'Code sales'),
      money('cost', 'Creator fee'),
    ],
    reachKey: 'reach',
    conversionKey: 'sales',
    costKeys: ['cost'],
  },
  {
    kind: 'partner',
    fields: [text('partner_account', 'Partner account'), count('partner_leads', 'Partner leads'), count('deals_registered', 'Deals registered'), money('cost', 'Partner funding')],
    reachKey: 'partner_leads',
    conversionKey: 'deals_registered',
    costKeys: ['cost'],
  },
  {
    kind: 'event',
    fields: [
      text('event_name', 'Event'),
      count('attendees', 'Attendees'),
      count('qualified_leads', 'Qualified leads'),
      money('cost', 'Event cost'),
      count('meetings_booked', 'Meetings booked', false),
    ],
    reachKey: 'attendees',
    conversionKey: 'qualified_leads',
    costKeys: ['cost'],
  },
  {
    kind: 'webinar',
    fields: [
      text('platform', 'Webinar platform'),
      count('registrants', 'Registrants'),
      count('attendees', 'Attendees'),
      count('qualified_leads', 'Qualified leads'),
      money('cost', 'Production cost'),
    ],
    reachKey: 'registrants',
    conversionKey: 'qualified_leads',
    costKeys: ['cost'],
  },
];

/**
 * CONN-002, CONN-003, XC-010. A consumer-goods company records an event in trade terms (samples,
 * coupons, units sold, not leads and meetings), and has no B2B partner or webinar connector.
 */
const CPG_EVENT_TEMPLATE: TrackingTemplate = {
  kind: 'event',
  fields: [
    text('event_name', 'Event'),
    count('attendees', 'Attendees'),
    count('samples_distributed', 'Samples distributed'),
    count('coupons_redeemed', 'Coupons redeemed'),
    count('units_sold', 'Units sold'),
    money('cost', 'Event cost'),
  ],
  reachKey: 'attendees',
  conversionKey: 'units_sold',
  costKeys: ['cost'],
};
/**
 * CONN-001. Meridian tracks its press distribution (the PR portal) like any other channel,
 * so the PR Lead has a connector to edit: the wire service, pickups, reach and coverage.
 */
const PRESS_TEMPLATE: TrackingTemplate = {
  kind: 'press',
  fields: [
    text('distribution_service', 'Distribution service'),
    count('outlets_reached', 'Outlets reached'),
    count('pickups', 'Media pickups'),
    count('coverage_items', 'Coverage items'),
    money('cost', 'Distribution cost'),
  ],
  reachKey: 'outlets_reached',
  conversionKey: 'coverage_items',
  costKeys: ['cost'],
};
const B2B_ONLY_KINDS: readonly string[] = ['partner', 'webinar'];
const TEMPLATES_OF: Partial<Record<DemoPackId, readonly TrackingTemplate[]>> = {
  cpg: [
    ...TRACKING_TEMPLATES.filter((t) => !B2B_ONLY_KINDS.includes(t.kind)).map((t) => (t.kind === 'event' ? CPG_EVENT_TEMPLATE : t)),
    PRESS_TEMPLATE,
  ],
};

/** The tracking templates a company uses. */
export const trackingTemplates = (pack: DemoPackId = activeDemoPackId()): readonly TrackingTemplate[] =>
  TEMPLATES_OF[pack] ?? TRACKING_TEMPLATES;

export const templateFor = (kind: string, pack: DemoPackId = activeDemoPackId()): TrackingTemplate | undefined =>
  trackingTemplates(pack).find((t) => t.kind === kind);

export const resultFields = (template: TrackingTemplate): TrackingField[] => template.fields.filter((f) => !f.setupOnly);

/** SC-09 through the register's own tag, so a B2B-only brand gets no retail connector. */
export function connectorChannels(
  channels: readonly ChannelRegisterEntry[],
  model?: BusinessModel,
  pack: DemoPackId = activeDemoPackId(),
): ChannelRegisterEntry[] {
  return registerRows(channels, model).filter((c) => templateFor(c.kind, pack) !== undefined);
}

const toNumber = (raw: string): number => Number(raw.replace(/[,\s]/g, ''));

/** What is wrong with one value, read the same way on the setup form and on a result row. */
export function fieldError(field: TrackingField, raw: string, opts: { positive?: boolean } = {}): string | undefined {
  const value = (raw ?? '').trim();
  if (value === '') return field.required ? `${field.label} is required.` : undefined;
  if (field.type === 'text') return undefined;
  const parsed = toNumber(value);
  if (!Number.isFinite(parsed) || parsed < 0) return `${field.label} must be a number, 0 or more.`;
  if (field.type === 'integer' && !Number.isInteger(parsed)) return `${field.label} must be a whole number.`;
  if (opts.positive && field.required && parsed === 0) return `${field.label} must be more than 0.`;
  return undefined;
}

export type SetupStatus = 'Draft' | 'Live' | 'Paused';

/** One channel tracked for one brand and product. An empty product covers the whole brand. */
export interface ConnectorSetup {
  id: string;
  brandId: string;
  productId: string;
  /** ChannelRegisterEntry id. */
  channelId: string;
  status: SetupStatus;
  /** Planned value per tracking field, by field key. */
  values: Record<string, string>;
  /** ISO date. Empty until the connector first goes live. */
  liveSince: string;
}

/** A tracking field counts as set only when it holds a usable value. */
export function missingTrackingFields(template: TrackingTemplate, values: Record<string, string>): TrackingField[] {
  return template.fields.filter((f) => f.required && fieldError(f, values[f.key] ?? '', { positive: true }));
}

/** FR-5.3.01. What stops this channel being marked live. Empty means it can be. */
export function liveBlockers(
  setup: Pick<ConnectorSetup, 'values'>,
  channel: Pick<ChannelRegisterEntry, 'kind' | 'peso'>,
): string[] {
  const template = templateFor(channel.kind);
  if (!template) return ['This channel has no tracking template.'];
  const blockers = missingTrackingFields(template, setup.values).map((f) => `Set ${f.label.toLowerCase()}.`);
  if (!canUseInPlan(channel)) blockers.push('Give this channel a PESO class in the register.');
  return blockers;
}

export function canMarkLive(setup: Pick<ConnectorSetup, 'values'>, channel: Pick<ChannelRegisterEntry, 'kind' | 'peso'>): boolean {
  return liveBlockers(setup, channel).length === 0;
}

export type SetupDraft = Pick<ConnectorSetup, 'brandId' | 'productId' | 'channelId' | 'values'>;

export function validateSetupDraft(
  draft: SetupDraft,
  ctx: {
    setups: readonly ConnectorSetup[];
    channels: readonly ChannelRegisterEntry[];
    modelOf: (brandId: string) => BusinessModel;
    setupId?: string;
    /** A live connector keeps every required field. */
    live?: boolean;
  },
): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.brandId) errors.brandId = 'Choose a brand.';
  if (!draft.channelId) errors.channelId = 'Choose a channel.';
  const channel = ctx.channels.find((c) => c.id === draft.channelId);
  if (channel && draft.brandId && !connectorChannels([channel], ctx.modelOf(draft.brandId)).length) {
    errors.channelId = 'This channel does not apply to this brand.';
  }
  const clash = ctx.setups.some(
    (s) =>
      s.id !== ctx.setupId &&
      s.brandId === draft.brandId &&
      s.productId === draft.productId &&
      s.channelId === draft.channelId,
  );
  if (clash) errors.channelId = 'This brand and product already have a connector on this channel.';

  const template = channel && templateFor(channel.kind);
  for (const field of template?.fields ?? []) {
    const raw = draft.values[field.key] ?? '';
    const check = ctx.live ? field : { ...field, required: false };
    errors[field.key] = fieldError(check, raw, { positive: ctx.live });
  }
  return errors;
}

/* ------------------------------------------------------------------ */
/* Dates and scope                                                     */
/* ------------------------------------------------------------------ */

const DAY_MS = 86_400_000;

export const plusDays = (iso: string, days: number): string =>
  new Date(Date.parse(iso) + days * DAY_MS).toISOString().slice(0, 10);

const isIsoDate = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) &&
  new Date(Date.parse(value)).toISOString().slice(0, 10) === value;

/** The Monday of a date's week, which is how metric results are keyed. */
export function mondayOf(iso: string): string {
  const day = new Date(Date.parse(iso)).getUTCDay();
  return plusDays(iso, -((day + 6) % 7));
}

/** The latest full week. The clock never moves, so a feed runs out here. */
export const LAST_FEED_WEEK = plusDays(mondayOf(TODAY), -7);

const periodRanges = new Map<string, { start: string; end: string }>();

export function periodRange(periodId: string): { start: string; end: string } {
  const known = periodRanges.get(periodId);
  if (known) return known;
  const [year, quarter] = periodId.split('-Q').map(Number);
  const firstMonth = (quarter - 1) * 3;
  const start = new Date(Date.UTC(year, firstMonth, 1)).toISOString().slice(0, 10);
  const end = new Date(Date.UTC(year, firstMonth + 3, 0)).toISOString().slice(0, 10);
  periodRanges.set(periodId, { start, end });
  return { start, end };
}

export function inPeriod(date: string, periodId: string): boolean {
  const { start, end } = periodRange(periodId);
  const day = date.slice(0, 10);
  return day >= start && day <= end;
}

type ScopedCampaign = Pick<Campaign, 'id' | 'brandId' | 'businessUnitId' | 'regionIds'>;

/** Every list here narrows through this: held brands, the scope switcher, then agency scope. */
export function visibleCampaigns<T extends ScopedCampaign>(
  campaigns: readonly T[],
  heldBrandIds: readonly string[],
  scope: ChannelScope,
  assigned: ReadonlySet<string> | null,
): T[] {
  const { brandId, businessUnitId, regionId } = scope;
  return campaigns.filter(
    (c) =>
      heldBrandIds.includes(c.brandId) &&
      (!brandId || c.brandId === brandId) &&
      (!businessUnitId || c.businessUnitId === businessUnitId) &&
      (!regionId || c.regionIds.includes(regionId)) &&
      (!assigned || assigned.has(c.id)),
  );
}

export const inCampaignWindow = (on: string, campaign: Pick<Campaign, 'startDate' | 'endDate'>): boolean =>
  on >= campaign.startDate && on <= campaign.endDate;

/* ------------------------------------------------------------------ */
/* FR-5.3.02 Codes and links                                           */
/* ------------------------------------------------------------------ */

export const CODE_KINDS = ['Promo code', 'Redirect link'] as const;
export type CodeKind = (typeof CODE_KINDS)[number];

/** Simulated, so nothing resolves. The domain is reserved for examples. */
export const REDIRECT_BASE = 'https://go.example.com/';

export interface CodeUse {
  /** ISO date */
  on: string;
  count: number;
}

export interface TrackingCode {
  id: string;
  kind: CodeKind;
  /** The promo code, or the path of the redirect link. */
  value: string;
  brandId: string;
  /** ChannelRegisterEntry id. */
  channelId: string;
  campaignId: string;
  /** Empty covers the whole brand. */
  productId: string;
  /** Empty covers every persona. */
  personaId: string;
  /** Where a redirect link lands. Empty on a promo code. */
  destination: string;
  paused: boolean;
  uses: CodeUse[];
}

export const normaliseCode = (kind: CodeKind, value: string): string =>
  kind === 'Promo code' ? value.trim().toUpperCase() : value.trim().toLowerCase();

export const codeAddress = (code: Pick<TrackingCode, 'kind' | 'value'>): string =>
  code.kind === 'Redirect link' ? `${REDIRECT_BASE}${code.value}` : code.value;

export const usageCount = (code: Pick<TrackingCode, 'uses'>): number => code.uses.reduce((total, use) => total + use.count, 0);

/** Across every brand: a code resolves to one campaign, whoever issued it. */
export function isDuplicateCode(
  kind: CodeKind,
  value: string,
  codes: readonly Pick<TrackingCode, 'id' | 'kind' | 'value'>[],
  codeId?: string,
): boolean {
  const wanted = normaliseCode(kind, value);
  return codes.some((c) => c.id !== codeId && c.kind === kind && normaliseCode(c.kind, c.value) === wanted);
}

export interface CodeDraft {
  kind: CodeKind;
  value: string;
  brandId: string;
  channelId: string;
  campaignId: string;
  productId: string;
  personaId: string;
  destination: string;
}

export function emptyCodeDraft(brandId: string): CodeDraft {
  return { kind: 'Promo code', value: '', brandId, channelId: '', campaignId: '', productId: '', personaId: '', destination: '' };
}

export function validateCodeDraft(draft: CodeDraft, codes: readonly TrackingCode[]): DraftErrors {
  const errors: DraftErrors = {};
  const value = normaliseCode(draft.kind, draft.value);
  const promo = draft.kind === 'Promo code';
  if (!draft.brandId) errors.brandId = 'Choose a brand.';
  if (!draft.channelId) errors.channelId = 'Choose a channel.';
  if (!draft.campaignId) errors.campaignId = 'Choose a campaign.';
  if (!value) errors.value = promo ? 'Enter a code.' : 'Enter a link path.';
  else if (promo && !/^[A-Z0-9-]{4,24}$/.test(value)) errors.value = 'Use 4 to 24 letters, digits or hyphens.';
  else if (!promo && !/^[a-z0-9-]{3,40}$/.test(value)) errors.value = 'Use 3 to 40 letters, digits or hyphens.';
  else if (isDuplicateCode(draft.kind, value, codes)) {
    errors.value = `This ${promo ? 'code' : 'link'} already exists, so it cannot be issued twice.`;
  }
  if (!promo && !/^https:\/\/\S+\.\S+/.test(draft.destination.trim())) {
    errors.destination = 'Enter a full https address for the link to land on.';
  }
  return errors;
}

export function codeFromDraft(draft: CodeDraft, id: string): TrackingCode {
  return {
    ...draft,
    id,
    value: normaliseCode(draft.kind, draft.value),
    destination: draft.kind === 'Redirect link' ? draft.destination.trim() : '',
    paused: false,
    uses: [],
  };
}

const initials = (name: string): string => name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'CH';

/** A free code for this channel and campaign, so nobody has to invent one. */
export function suggestCode(
  kind: CodeKind,
  parts: { brandName: string; channelName: string; campaignId: string },
  codes: readonly Pick<TrackingCode, 'id' | 'kind' | 'value'>[],
): string {
  const digits = parts.campaignId.replace(/\D/g, '');
  const stem = `${initials(parts.brandName)}-${initials(parts.channelName)}-${digits}`;
  let attempt = 1;
  let code = normaliseCode(kind, `${stem}-${attempt}`);
  while (isDuplicateCode(kind, code, codes)) {
    attempt += 1;
    code = normaliseCode(kind, `${stem}-${attempt}`);
  }
  return code;
}

export type CodeState = 'Scheduled' | 'Live' | 'Ended' | 'Paused';

export function codeState(
  code: Pick<TrackingCode, 'paused'>,
  campaign: Pick<Campaign, 'startDate' | 'endDate'> | undefined,
  today: string = TODAY,
): CodeState {
  if (code.paused) return 'Paused';
  if (!campaign || today > campaign.endDate) return 'Ended';
  return today < campaign.startDate ? 'Scheduled' : 'Live';
}

/** FR-5.3.02. The uses that fell outside the campaign window. Any of them flags the code. */
export function outsideWindowUses(
  code: Pick<TrackingCode, 'uses'>,
  campaign: Pick<Campaign, 'startDate' | 'endDate'> | undefined,
): CodeUse[] {
  return campaign ? code.uses.filter((use) => !inCampaignWindow(use.on, campaign)) : [];
}

export function validateUseDraft(on: string, countText: string, today: string = TODAY): DraftErrors {
  const errors: DraftErrors = {};
  const uses = Number(countText);
  if (!isIsoDate(on)) errors.on = 'Enter a date.';
  else if (on > today) errors.on = 'A use cannot be dated after today.';
  if (!Number.isInteger(uses) || uses < 1) errors.count = 'Enter a whole number, 1 or more.';
  return errors;
}

/* ------------------------------------------------------------------ */
/* FR-5.3.03 Results import                                            */
/* ------------------------------------------------------------------ */

export type BatchSource = 'CSV upload' | 'API feed (simulated)' | 'Portal pull (simulated)' | 'Weekly export';
export type BatchStatus = 'Imported' | 'Imported with rejections' | 'Rejected';

export interface ImportBatch {
  id: string;
  /** ConnectorSetup id. Empty for a retail source. */
  setupId: string;
  brandId: string;
  channelId: string;
  source: BatchSource;
  fileName: string;
  importedBy: string;
  /** ISO timestamp */
  importedAt: string;
  status: BatchStatus;
  accepted: number;
  rejected: number;
  /** Why a whole file was refused, with the row numbers. */
  fileError: string;
}

export type ResultStatus = 'Accepted' | 'Rejected';

/** One week of one campaign on one connector. Only accepted rows reach the totals. */
export interface ResultRow {
  id: string;
  batchId: string;
  setupId: string;
  brandId: string;
  channelId: string;
  productId: string;
  /** The row's line number in its file. */
  rowNumber: number;
  campaignId: string;
  /** ISO date in the week reported. */
  week: string;
  /** Tracking field values, by field key. */
  values: Record<string, string>;
  status: ResultStatus;
  /** Why it was rejected. Empty once accepted. */
  reason: string;
}

/** A row on its way in: `cells` holds `campaign_id`, `week` and every field key. */
export interface StagedRow {
  row: number;
  cells: Record<string, string>;
  error?: string;
}

export interface ImportContext {
  template: TrackingTemplate;
  setupId: string;
  brandId: string;
  campaigns: readonly Pick<Campaign, 'id' | 'brandId'>[];
  /** The agency's campaigns. Null when the person is not agency-restricted. */
  assigned: ReadonlySet<string> | null;
  existing: readonly Pick<ResultRow, 'id' | 'setupId' | 'campaignId' | 'week' | 'status'>[];
  today?: string;
}

export interface ResultsPreview {
  fileError?: string;
  rows: StagedRow[];
}

export const resultColumns = (template: TrackingTemplate): string[] => [
  'campaign_id',
  'week',
  ...resultFields(template).map((f) => f.key),
];

/** One CSV line into cells, keeping any comma inside quotes. */
export function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted && char === '"' && line[i + 1] === '"') {
      cell += '"';
      i += 1;
    } else if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) {
      cells.push(cell);
      cell = '';
    } else cell += char;
  }
  cells.push(cell);
  return cells.map((c) => c.trim());
}

interface CsvTable {
  header: string[];
  records: { row: number; read: (column: string) => string }[];
}

/** Row numbers stay the file's own, so a blank line does not shift what the reader is told. */
function readCsv(textIn: string): CsvTable | null {
  const lines = textIn
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line, index) => ({ line, row: index + 1 }))
    .filter(({ line }) => line.replace(/[,\s]/g, '') !== '');
  if (lines.length === 0) return null;
  const header = splitCsvLine(lines[0].line).map((cell) => cell.toLowerCase().replace(/\s+/g, '_'));
  const records = lines.slice(1).map(({ line, row }) => {
    const cells = splitCsvLine(line);
    return { row, read: (column: string) => cells[header.indexOf(column)] ?? '' };
  });
  return { header, records };
}

const normaliseCampaignId = (value: string): string => value.trim().toUpperCase();

export const resultKey = (setupId: string, campaignId: string, week: string): string =>
  `${setupId}|${campaignId}|${isIsoDate(week) ? mondayOf(week) : week}`;

function weekError(week: string, today: string): string | undefined {
  if (!week) return 'week is missing.';
  if (!isIsoDate(week)) return `week "${week}" is not a date. Use YYYY-MM-DD.`;
  return week > today ? `week ${week} is in the future.` : undefined;
}

/** Every check a row must pass, in the order a reader would fix them. */
export function validateRow(staged: Pick<StagedRow, 'row' | 'cells'>, ctx: ImportContext): string | undefined {
  const { row, cells } = staged;
  const campaignId = normaliseCampaignId(cells.campaign_id ?? '');
  if (!campaignId) return `Row ${row}: campaign ID is missing.`;
  /* SC-04: another brand's campaign reads as unknown, so the message reveals nothing. */
  if (!ctx.campaigns.some((c) => c.id === campaignId && c.brandId === ctx.brandId)) {
    return `Row ${row}: unknown campaign "${campaignId}" for this brand.`;
  }
  if (ctx.assigned && !ctx.assigned.has(campaignId)) {
    return `Row ${row}: campaign ${campaignId} is not assigned to your agency.`;
  }
  const week = weekError((cells.week ?? '').trim(), ctx.today ?? TODAY);
  if (week) return `Row ${row}: ${week}`;
  for (const field of resultFields(ctx.template)) {
    const problem = fieldError(field, cells[field.key] ?? '');
    if (problem) return `Row ${row}: ${problem}`;
  }
  return undefined;
}

/** Validates the whole set, so a week repeated in a file or already imported is refused. */
export function checkRows(rows: readonly StagedRow[], ctx: ImportContext): StagedRow[] {
  const taken = new Set(
    ctx.existing.filter((r) => r.status === 'Accepted').map((r) => resultKey(r.setupId, r.campaignId, r.week)),
  );
  return rows.map((staged) => {
    const error = validateRow(staged, ctx);
    if (error) return { ...staged, error };
    const key = resultKey(ctx.setupId, normaliseCampaignId(staged.cells.campaign_id), staged.cells.week.trim());
    if (taken.has(key)) {
      return { ...staged, error: `Row ${staged.row}: this campaign and week is already imported.` };
    }
    taken.add(key);
    return { row: staged.row, cells: staged.cells };
  });
}

export const missingCampaignRows = (rows: readonly StagedRow[]): number[] =>
  rows.filter((r) => !(r.cells.campaign_id ?? '').trim()).map((r) => r.row);

function missingCampaignError(rows: readonly StagedRow[]): string | undefined {
  const missing = missingCampaignRows(rows);
  if (missing.length === 0) return undefined;
  return `File rejected: campaign ID is missing on ${missing.length === 1 ? 'row' : 'rows'} ${missing.join(', ')}.`;
}

/** Re-reads rows after an inline correction. Fix the last missing ID and the file is released. */
export function previewRows(rows: readonly StagedRow[], ctx: ImportContext): ResultsPreview {
  return { rows: checkRows(rows, ctx), fileError: missingCampaignError(rows) };
}

/**
 * FR-5.3.03. Reads a results file against its template. A file with any row missing its
 * campaign ID is rejected whole, with the row numbers, and a missing `campaign_id`
 * column means every row is. Other bad rows are rejected on their own.
 */
export function parseResultsCsv(textIn: string, ctx: ImportContext): ResultsPreview {
  const table = readCsv(textIn);
  if (!table) return { fileError: 'The file is empty.', rows: [] };

  const needed = resultFields(ctx.template).filter((f) => f.required).map((f) => f.key);
  const absent = ['week', ...needed].filter((column) => !table.header.includes(column));
  if (absent.length > 0) return { fileError: `Missing column: ${absent.join(', ')}.`, rows: [] };
  if (table.records.length === 0) return { fileError: 'The file has a header and no rows.', rows: [] };

  const columns = resultColumns(ctx.template);
  return previewRows(
    table.records.map(({ row, read }) => ({
      row,
      cells: Object.fromEntries(columns.map((column) => [column, read(column)])),
    })),
    ctx,
  );
}

const fieldValues = (template: TrackingTemplate, cells: Record<string, string>): Record<string, string> =>
  Object.fromEntries(resultFields(template).map((f) => [f.key, (cells[f.key] ?? '').trim()]));

export const cellsOf = (row: Pick<ResultRow, 'campaignId' | 'week' | 'values'>): Record<string, string> => ({
  campaign_id: row.campaignId,
  week: row.week,
  ...row.values,
});

export function batchStatus(accepted: number, rejected: number): BatchStatus {
  if (accepted === 0) return 'Rejected';
  return rejected > 0 ? 'Imported with rejections' : 'Imported';
}

export function buildImport(input: {
  rows: readonly StagedRow[];
  setup: Pick<ConnectorSetup, 'id' | 'brandId' | 'channelId' | 'productId'>;
  template: TrackingTemplate;
  source: BatchSource;
  fileName: string;
  actorId: string;
  batchId: string;
  rowId: (index: number) => string;
  at?: string;
}): { batch: ImportBatch; rows: ResultRow[] } {
  const { rows, setup, template, source, fileName, actorId, batchId, rowId, at = DEMO_NOW_ISO } = input;
  const records = rows.map((staged, index): ResultRow => ({
    id: rowId(index),
    batchId,
    setupId: setup.id,
    brandId: setup.brandId,
    channelId: setup.channelId,
    productId: setup.productId,
    rowNumber: staged.row,
    campaignId: normaliseCampaignId(staged.cells.campaign_id ?? ''),
    week: (staged.cells.week ?? '').trim(),
    values: fieldValues(template, staged.cells),
    status: staged.error ? 'Rejected' : 'Accepted',
    reason: staged.error ?? '',
  }));
  const accepted = records.filter((r) => r.status === 'Accepted').length;
  const rejected = records.length - accepted;
  return {
    batch: {
      id: batchId,
      setupId: setup.id,
      brandId: setup.brandId,
      channelId: setup.channelId,
      source,
      fileName,
      importedBy: actorId,
      importedAt: at,
      status: batchStatus(accepted, rejected),
      accepted,
      rejected,
      fileError: '',
    },
    rows: records,
  };
}

/** A refused file writes its history line and no rows. */
export function rejectedFile(input: {
  fileError: string;
  rowCount: number;
  setup: Pick<ConnectorSetup, 'id' | 'brandId' | 'channelId'>;
  fileName: string;
  actorId: string;
  batchId: string;
  at?: string;
}): ImportBatch {
  const { fileError, rowCount, setup, fileName, actorId, batchId, at = DEMO_NOW_ISO } = input;
  return {
    id: batchId,
    setupId: setup.id,
    brandId: setup.brandId,
    channelId: setup.channelId,
    source: 'CSV upload',
    fileName,
    importedBy: actorId,
    importedAt: at,
    status: 'Rejected',
    accepted: 0,
    rejected: rowCount,
    fileError,
  };
}

/** FR-5.3.03. An inline correction: the row is accepted, or keeps what was typed and its new reason. */
export function correctRow(
  row: ResultRow,
  cells: Record<string, string>,
  ctx: ImportContext,
): Pick<ResultRow, 'campaignId' | 'week' | 'values' | 'status' | 'reason'> {
  const others = ctx.existing.filter((r) => r.id !== row.id);
  const [checked] = checkRows([{ row: row.rowNumber, cells }], { ...ctx, existing: others });
  return {
    campaignId: normaliseCampaignId(cells.campaign_id ?? ''),
    week: (cells.week ?? '').trim(),
    values: fieldValues(ctx.template, cells),
    status: checked.error ? 'Rejected' : 'Accepted',
    reason: checked.error ?? '',
  };
}

/** A batch's counts, read back from its rows after a correction. */
export function batchCounts(batchId: string, rows: readonly Pick<ResultRow, 'batchId' | 'status'>[]): Pick<ImportBatch, 'accepted' | 'rejected' | 'status'> {
  const own = rows.filter((r) => r.batchId === batchId);
  const accepted = own.filter((r) => r.status === 'Accepted').length;
  const rejected = own.length - accepted;
  return { accepted, rejected, status: batchStatus(accepted, rejected) };
}

/** The week a feed brings next, or null when it has caught up with the fixed clock. */
export function nextFeedWeek(
  weeks: readonly string[],
  last: string = LAST_FEED_WEEK,
): string | null {
  if (weeks.length === 0) return last;
  const latest = weeks.reduce((top, week) => (week > top ? week : top), '');
  const next = plusDays(mondayOf(latest), 7);
  return next > last ? null : next;
}

const roundTo = (value: number, step: number): number => Math.round(value / step) * step;

/** Illustrative figures, stable for a key, in proportion to what each field measures. */
export function sampleCells(template: TrackingTemplate, key: string): Record<string, string> {
  const cell = (field: TrackingField): string => {
    const fraction = stableFraction(`${key}-${field.key}`);
    if (field.key === 'cost_per_trial') return (1.2 + 2.3 * fraction).toFixed(2);
    if (field.type === 'money') return String(roundTo(1800 + 9000 * fraction, 50));
    if (field.key === template.reachKey) return String(roundTo(24_000 + 90_000 * fraction, 100));
    if (field.key === template.conversionKey) return String(roundTo(220 + 1400 * fraction, 5));
    return String(roundTo(600 + 4000 * fraction, 10));
  };
  return Object.fromEntries(resultFields(template).map((f) => [f.key, cell(f)]));
}

/** Rows a simulated feed returns for one week, one per campaign running that week. */
export function simulatedFeedRows(
  setup: Pick<ConnectorSetup, 'id'>,
  template: TrackingTemplate,
  campaigns: readonly Pick<Campaign, 'id' | 'startDate' | 'endDate'>[],
  week: string,
): StagedRow[] {
  return campaigns
    .filter((c) => inCampaignWindow(week, c))
    .map((c, index) => ({
      row: index + 1,
      cells: { campaign_id: c.id, week, ...sampleCells(template, `${setup.id}-${c.id}-${week}`) },
    }));
}

/** Weeks the seed leaves free, so a sample file imports cleanly: six and five weeks before this one. */
const SAMPLE_WEEKS = [demoWeek(-6), demoWeek(-5)];

/** A file to try, with or without the fault FR-5.3.03's check turns on. */
export function sampleResultsCsv(template: TrackingTemplate, campaignId: string, opts: { missingCampaign?: boolean } = {}): string {
  const columns = resultColumns(template);
  const line = (cells: Record<string, string>) => columns.map((column) => cells[column] ?? '').join(',');
  const rows = [...SAMPLE_WEEKS, plusDays(SAMPLE_WEEKS[0], -21)].map((week, index) =>
    line({
      ...sampleCells(template, `sample-${template.kind}-${week}`),
      campaign_id: opts.missingCampaign && index > 0 ? '' : campaignId,
      week,
    }),
  );
  return [columns.join(','), ...rows].join('\n');
}

/* ------------------------------------------------------------------ */
/* FR-5.3.04 Retail media feed                                         */
/* ------------------------------------------------------------------ */

export type RetailMode = 'Portal' | 'Weekly export';
export type RetailSourceStatus = 'Connected' | 'Failed' | 'Awaiting export';

/** A retailer's feed for one brand. A portal is simulated; an export is a file someone uploads. */
export interface RetailSource {
  id: string;
  brandId: string;
  retailer: string;
  mode: RetailMode;
  status: RetailSourceStatus;
  /** ISO timestamp of the last good sync. */
  lastSuccessAt: string;
  failure: string;
  /** Report R59. The retailer's market, where the pack names one. */
  regionId?: string;
}

export type MatchedBy = 'Code' | 'Manual' | '';

/** One retailer line. An unmatched row stays here with an empty `campaignId`, it is never dropped. */
export interface RetailRow {
  id: string;
  sourceId: string;
  brandId: string;
  week: string;
  /** What the retailer sent, kept as sent. */
  campaignCode: string;
  impressions: number;
  sales: number;
  cost: number;
  campaignId: string;
  matchedBy: MatchedBy;
}

export const RETAIL_COLUMNS = ['week', 'campaign_code', 'impressions', 'sales', 'cost'] as const;

const compactCode = (code: string): string => code.toUpperCase().replace(/[\s_-]/g, '');

/**
 * FR-5.3.04. A row's campaign, by its campaign code: the campaign's own id, or a promo
 * code issued for it. Within the brand only, so a code cannot land on another brand.
 */
export function resolveCampaignCode(
  code: string,
  brandId: string,
  campaigns: readonly Pick<Campaign, 'id' | 'brandId'>[],
  codes: readonly Pick<TrackingCode, 'kind' | 'value' | 'brandId' | 'campaignId'>[],
): string {
  const wanted = compactCode(code);
  if (!wanted) return '';
  const direct = campaigns.find((c) => c.brandId === brandId && compactCode(c.id) === wanted);
  if (direct) return direct.id;
  const issued = codes.find((k) => k.brandId === brandId && k.kind === 'Promo code' && compactCode(k.value) === wanted);
  return issued?.campaignId ?? '';
}

export interface RetailMeasures {
  rows: number;
  impressions: number;
  sales: number;
  cost: number;
}

const addRetail = (rows: readonly RetailRow[]): RetailMeasures => ({
  rows: rows.length,
  impressions: rows.reduce((total, r) => total + r.impressions, 0),
  sales: rows.reduce((total, r) => total + r.sales, 0),
  cost: rows.reduce((total, r) => total + r.cost, 0),
});

/** Matched and unmatched always add up to everything received, because nothing is dropped. */
export function retailTotals(rows: readonly RetailRow[]): { matched: RetailMeasures; unmatched: RetailMeasures; all: RetailMeasures } {
  return {
    matched: addRetail(rows.filter((r) => r.campaignId !== '')),
    unmatched: addRetail(rows.filter((r) => r.campaignId === '')),
    all: addRetail(rows),
  };
}

export const manualMatch = (campaignId: string): Pick<RetailRow, 'campaignId' | 'matchedBy'> => ({ campaignId, matchedBy: 'Manual' });
export const CLEARED_MATCH: Pick<RetailRow, 'campaignId' | 'matchedBy'> = { campaignId: '', matchedBy: '' };

const RETAIL_MEASURES = (templateFor('retail-media') as TrackingTemplate).fields.filter((f) => !f.setupOnly);

export interface RetailContext {
  sourceId: string;
  brandId: string;
  campaigns: readonly Pick<Campaign, 'id' | 'brandId'>[];
  codes: readonly TrackingCode[];
  assigned: ReadonlySet<string> | null;
  existing: readonly Pick<RetailRow, 'sourceId' | 'week' | 'campaignCode'>[];
  today?: string;
}

const retailKey = (sourceId: string, week: string, code: string): string =>
  `${sourceId}|${isIsoDate(week) ? mondayOf(week) : week}|${compactCode(code)}`;

/** A blank or unknown code is not an error: that row waits for manual mapping. */
export function checkRetailRows(rows: readonly StagedRow[], ctx: RetailContext): StagedRow[] {
  const taken = new Set(ctx.existing.map((r) => retailKey(r.sourceId, r.week, r.campaignCode)));
  return rows.map((staged) => {
    const { row, cells } = staged;
    const week = weekError((cells.week ?? '').trim(), ctx.today ?? TODAY);
    if (week) return { ...staged, error: `Row ${row}: ${week}` };
    for (const field of RETAIL_MEASURES) {
      const problem = fieldError(field, cells[field.key] ?? '');
      if (problem) return { ...staged, error: `Row ${row}: ${problem}` };
    }
    const code = cells.campaign_code ?? '';
    const campaignId = resolveCampaignCode(code, ctx.brandId, ctx.campaigns, ctx.codes);
    if (ctx.assigned && campaignId && !ctx.assigned.has(campaignId)) {
      return { ...staged, error: `Row ${row}: campaign ${campaignId} is not assigned to your agency.` };
    }
    const key = retailKey(ctx.sourceId, cells.week.trim(), code);
    if (taken.has(key)) return { ...staged, error: `Row ${row}: this code and week is already imported.` };
    taken.add(key);
    return { row, cells };
  });
}

export function parseRetailCsv(textIn: string, ctx: RetailContext): ResultsPreview {
  const table = readCsv(textIn);
  if (!table) return { fileError: 'The file is empty.', rows: [] };
  const absent = RETAIL_COLUMNS.filter((column) => column !== 'campaign_code' && !table.header.includes(column));
  if (absent.length > 0) return { fileError: `Missing column: ${absent.join(', ')}.`, rows: [] };
  if (table.records.length === 0) return { fileError: 'The file has a header and no rows.', rows: [] };
  return {
    rows: checkRetailRows(
      table.records.map(({ row, read }) => ({
        row,
        cells: Object.fromEntries(RETAIL_COLUMNS.map((column) => [column, read(column)])),
      })),
      ctx,
    ),
  };
}

export function retailRowFrom(
  cells: Record<string, string>,
  source: Pick<RetailSource, 'id' | 'brandId'>,
  id: string,
  ctx: Pick<RetailContext, 'campaigns' | 'codes'>,
): RetailRow {
  const campaignCode = (cells.campaign_code ?? '').trim();
  const campaignId = resolveCampaignCode(campaignCode, source.brandId, ctx.campaigns, ctx.codes);
  return {
    id,
    sourceId: source.id,
    brandId: source.brandId,
    week: cells.week.trim(),
    campaignCode,
    impressions: toNumber(cells.impressions),
    sales: toNumber(cells.sales),
    cost: toNumber(cells.cost),
    campaignId,
    matchedBy: campaignId ? 'Code' : '',
  };
}

/** What a portal returns for one week: a line per running campaign and one code it cannot place. */
export function simulatedPortalCells(
  source: Pick<RetailSource, 'id'>,
  campaigns: readonly Pick<Campaign, 'id' | 'startDate' | 'endDate'>[],
  week: string,
): Record<string, string>[] {
  const template = templateFor('retail-media') as TrackingTemplate;
  const line = (code: string) => ({ week, campaign_code: code, ...sampleCells(template, `${source.id}-${code}-${week}`) });
  const stray = `RM-${String(Math.floor(stableFraction(`${source.id}-${week}`) * 9000) + 1000)}`;
  return [...campaigns.filter((c) => inCampaignWindow(week, c)).map((c) => line(c.id)), line(stray)];
}

export function sampleRetailCsv(campaignId: string): string {
  const template = templateFor('retail-media') as TrackingTemplate;
  const week = SAMPLE_WEEKS[0];
  const line = (code: string) => {
    const cells = sampleCells(template, `sample-retail-${code}`);
    return [week, code, cells.impressions, cells.sales, cells.cost].join(',');
  };
  return [RETAIL_COLUMNS.join(','), line(campaignId), line('SHELF-UNKNOWN-7')].join('\n');
}

/* ------------------------------------------------------------------ */
/* FR-5.3.05 Channel view                                              */
/* ------------------------------------------------------------------ */

/**
 * X1 holds consent for email, SMS and ads. A channel that reaches a named person reads
 * the nearest of those. A channel that reaches nobody by name has no consent to cover.
 */
const CONSENT_CHANNEL_BY_KIND: Record<string, ConsentChannel> = {
  email: 'email',
  SMS: 'SMS',
  ads: 'ads',
  social: 'ads',
  abm: 'ads',
  'retail-media': 'ads',
  affiliate: 'ads',
  influencer: 'ads',
  'direct-mail': 'email',
  sampling: 'email',
  event: 'email',
  webinar: 'email',
  'trade-show': 'email',
  partner: 'email',
  loyalty: 'email',
  subscription: 'email',
};

export const consentChannelOf = (kind: string): ConsentChannel | null => CONSENT_CHANNEL_BY_KIND[kind] ?? null;

export interface ConsentCoverage {
  consentChannel: ConsentChannel | null;
  people: number;
  allowed: number;
  /** Null when there is nobody to cover, or the channel reaches nobody by name. */
  pct: number | null;
  reasons: { reason: string; count: number }[];
}

/** Who a brand can address: its live relationships, in the active region. */
export function brandPeople(
  individuals: readonly Individual[],
  relationships: readonly BrandRelationship[],
  brandId: string,
  regionId?: string,
): Individual[] {
  const ids = new Set(relationships.filter((r) => r.brandId === brandId).map((r) => r.individualId));
  return individuals.filter((p) => ids.has(p.id) && !p.anonymised && (!regionId || p.regionId === regionId));
}

/** The share of a brand's people this channel may reach. The decision is `filterByConsent`'s. */
export function consentCoverage(input: {
  kind: string;
  brandId: string;
  people: readonly Individual[];
  consent: readonly ConsentRecord[];
  notices: readonly ConsentNotice[];
  relationships: readonly BrandRelationship[];
}): ConsentCoverage {
  const { kind, brandId, people, consent, notices, relationships } = input;
  const consentChannel = consentChannelOf(kind);
  if (!consentChannel) return { consentChannel, people: people.length, allowed: 0, pct: null, reasons: [] };
  const { allowed, removed } = filterByConsent(people, brandId, consentChannel, consent, notices, relationships);
  const tally = new Map<string, number>();
  for (const { reason } of removed) tally.set(reason, (tally.get(reason) ?? 0) + 1);
  return {
    consentChannel,
    people: people.length,
    allowed: allowed.length,
    pct: people.length > 0 ? (allowed.length / people.length) * 100 : null,
    reasons: [...tally].map(([reason, total]) => ({ reason, count: total })).sort((a, b) => b.count - a.count),
  };
}

export interface ExecutionRow {
  id: string;
  campaignId: string;
  label: string;
  /** ISO date or timestamp */
  at: string;
  status: string;
  source: 'Delivery' | 'Connector';
}

/** The seed's deliveries on a channel, dated the way `deriveTouchpoints` dates them. */
export function deliveryExecutions(
  db: Pick<SeedDB, 'campaignActivities' | 'communications' | 'channelExecutions'>,
  seedChannelId: string,
  campaignIds: readonly string[],
  periodId: string,
): ExecutionRow[] {
  const activities = new Map(
    db.campaignActivities.filter((a) => campaignIds.includes(a.campaignId)).map((a) => [a.id, a.campaignId]),
  );
  const communications = new Map(
    db.communications.filter((c) => c.campaignActivityId && activities.has(c.campaignActivityId)).map((c) => [c.id, c]),
  );
  return db.channelExecutions.flatMap((execution): ExecutionRow[] => {
    const communication = communications.get(execution.communicationId);
    if (execution.channelId !== seedChannelId || !communication) return [];
    const at = execution.scheduledAt ?? communication.scheduledAt ?? execution.createdAt;
    if (!inPeriod(at, periodId)) return [];
    return [{
      id: execution.id,
      campaignId: activities.get(communication.campaignActivityId ?? '') ?? '',
      label: communication.subject,
      at,
      status: execution.status,
      source: 'Delivery',
    }];
  });
}

export interface AttributionCampaignRow {
  campaignId: string;
  touches: number;
  /** Everything credited to the channel: the three figures below added up. */
  credited: number;
  /** Seed conversions, spread by the chosen model. */
  deliveryCredited: number;
  connectorRows: number;
  connectorCredited: number;
  adtechCredited: number;
  viewThrough: number;
}

export interface AttributionTotals {
  touches: number;
  credited: number;
  deliveryCredited: number;
  connectorRows: number;
  connectorCredited: number;
  adtechCredited: number;
  /** Of `adtechCredited`, those with no matching click, kept labelled (FR-7.3.05). */
  viewThrough: number;
  campaigns: AttributionCampaignRow[];
}

export type AttributionSource = 'Delivery' | 'Connector' | 'AdTech';

/** What can feed attribution for a register channel. Empty means nothing can yet. */
export function attributionSources(
  channel: Pick<ChannelRegisterEntry, 'id' | 'kind' | 'channelId'>,
  conversions: readonly Pick<ConversionRecord, 'channelId'>[],
): AttributionSource[] {
  return [
    ...(channel.channelId ? (['Delivery'] as const) : []),
    ...(templateFor(channel.kind) ? (['Connector'] as const) : []),
    ...(conversions.some((c) => c.channelId === channel.id) ? (['AdTech'] as const) : []),
  ];
}

export interface AttributionInput {
  db: SeedDB;
  channel: Pick<ChannelRegisterEntry, 'id' | 'kind' | 'channelId'>;
  campaignIds: readonly string[];
  periodId: string;
  modelKey: AttributionModelKey;
  results: readonly ResultRow[];
  retailRows: readonly RetailRow[];
  conversions: readonly ConversionRecord[];
}

/**
 * THE shared definition of a channel's attribution totals for a period. The channel view
 * and M8.1 both read it rather than add up their own.
 *
 * Seed conversions are those recorded in the period, credited by `attributeCampaign` across
 * the campaign's whole touch sequence, so a conversion can credit a touch from an earlier
 * period. Touches are the campaign's touchpoints on the channel dated in the period.
 *
 * Connector results and AdTech conversions arrive already tied to one channel with no touch
 * sequence behind them, so every model credits them whole to that channel. Only accepted
 * rows, matched retail lines and conversions on the campaigns asked for count.
 */
export function attributionTotals(input: AttributionInput): AttributionTotals {
  const { db, channel, campaignIds, periodId, modelKey, results, retailRows, conversions } = input;
  const seedChannelId = channel.channelId ?? null;
  const period = { ...db, metricResults: db.metricResults.filter((m) => inPeriod(m.period, periodId)) };
  const lines = connectorLines({ channel, periodId, results, retailRows });
  const returned = conversions.filter((c) => c.channelId === channel.id && inPeriod(c.at, periodId));

  const campaigns = campaignIds.map((campaignId): AttributionCampaignRow => {
    const run = seedChannelId ? attributeCampaign(period, campaignId, modelKey) : null;
    const own = lines.filter((l) => l.campaignId === campaignId);
    const ownReturned = returned.filter((c) => c.campaignId === campaignId);
    const deliveryCredited = run?.allocations.find((a) => a.channelId === seedChannelId)?.value ?? 0;
    const connectorCredited = own.reduce((total, l) => total + l.conversions, 0);
    return {
      campaignId,
      touches: run?.touchpoints.filter((t) => t.channelId === seedChannelId && inPeriod(t.at, periodId)).length ?? 0,
      credited: deliveryCredited + connectorCredited + ownReturned.length,
      deliveryCredited,
      connectorRows: own.length,
      connectorCredited,
      adtechCredited: ownReturned.length,
      viewThrough: ownReturned.filter((c) => c.kind === 'View-through').length,
    };
  });
  const add = (pick: (row: AttributionCampaignRow) => number): number => campaigns.reduce((total, c) => total + pick(c), 0);
  return {
    touches: add((c) => c.touches),
    credited: add((c) => c.credited),
    deliveryCredited: add((c) => c.deliveryCredited),
    connectorRows: add((c) => c.connectorRows),
    connectorCredited: add((c) => c.connectorCredited),
    adtechCredited: add((c) => c.adtechCredited),
    viewThrough: add((c) => c.viewThrough),
    campaigns,
  };
}

export const rowCost = (template: TrackingTemplate, values: Record<string, string>): number =>
  template.costKeys.reduce((product, key) => product * (toNumber(values[key] ?? '') || 0), 1);

export interface ChannelCampaignRow {
  id: string;
  touches: number;
  /** Delivery credit, connector conversions and AdTech conversions added up. */
  credited: number;
  deliveryCredited: number;
  connectorRows: number;
  reach: number;
  conversions: number;
  cost: number;
  adtechConversions: number;
  viewThrough: number;
}

export interface ChannelTotals {
  channelId: string;
  brandId: string;
  periodId: string;
  /** The seed channel attribution reads, when this register channel has one. */
  seedChannelId: string | null;
  /** False when no delivery, connector or AdTech route reaches this channel. */
  covered: boolean;
  budgetPlanned: number;
  budgetApproved: number;
  /** M5.1's period fact, for the whole brand. */
  spend: number;
  reach: number;
  /** Deliveries that did not fail, which is what attribution counts as touchpoints. */
  touches: number;
  failedExecutions: number;
  credited: number;
  deliveryCredited: number;
  connectorRows: number;
  connectorReach: number;
  connectorConversions: number;
  connectorCost: number;
  adtechConversions: number;
  viewThrough: number;
  campaigns: ChannelCampaignRow[];
  executions: ExecutionRow[];
}

export interface ChannelTotalsInput {
  db: SeedDB;
  channel: Pick<ChannelRegisterEntry, 'id' | 'kind' | 'channelId'>;
  brandId: string;
  periodId: string;
  modelKey: AttributionModelKey;
  /** The brand's campaigns in the active scope. */
  campaignIds: readonly string[];
  lines: readonly ChannelLine[];
  facts: readonly ChannelPeriodFact[];
  results: readonly ResultRow[];
  retailRows: readonly RetailRow[];
  /** AdTech's returned conversions (FR-7.3.05). Leave out only where none apply. */
  conversions?: readonly ConversionRecord[];
}

interface ConnectorLine {
  id: string;
  campaignId: string;
  week: string;
  reach: number;
  conversions: number;
  cost: number;
}

/** Accepted rows and matched retail lines for one channel and period, in one shape. No brand means every brand. */
function connectorLines(input: Pick<ChannelTotalsInput, 'channel' | 'periodId' | 'results' | 'retailRows'> & { brandId?: string }): ConnectorLine[] {
  const { channel, brandId, periodId, results, retailRows } = input;
  const template = templateFor(channel.kind);
  if (!template) return [];
  const ownBrand = (id: string): boolean => !brandId || id === brandId;
  const accepted = results
    .filter((r) => r.status === 'Accepted' && ownBrand(r.brandId) && r.channelId === channel.id && inPeriod(r.week, periodId))
    .map((r): ConnectorLine => ({
      id: r.id,
      campaignId: r.campaignId,
      week: r.week,
      reach: toNumber(r.values[template.reachKey] ?? '') || 0,
      conversions: toNumber(r.values[template.conversionKey] ?? '') || 0,
      cost: rowCost(template, r.values),
    }));
  if (channel.kind !== 'retail-media') return accepted;
  const retail = retailRows
    .filter((r) => r.campaignId !== '' && ownBrand(r.brandId) && inPeriod(r.week, periodId))
    .map((r): ConnectorLine => ({
      id: r.id,
      campaignId: r.campaignId,
      week: r.week,
      reach: r.impressions,
      conversions: r.sales,
      cost: r.cost,
    }));
  return [...accepted, ...retail];
}

/** Everything the channel view shows for one channel and period, in one pass. */
export function channelTotals(input: ChannelTotalsInput): ChannelTotals {
  const { db, channel, brandId, periodId, modelKey, campaignIds, lines, facts, results, retailRows, conversions = [] } = input;
  const seedChannelId = channel.channelId ?? null;
  const attribution = attributionTotals({ db, channel, campaignIds, periodId, modelKey, results, retailRows, conversions });
  const deliveries = seedChannelId ? deliveryExecutions(db, seedChannelId, campaignIds, periodId) : [];
  const delivered = deliveries.filter((e) => e.status !== 'failed');
  const connector = connectorLines(input).filter((l) => campaignIds.includes(l.campaignId));
  const returned = conversions.filter(
    (c) => c.brandId === brandId && c.channelId === channel.id && campaignIds.includes(c.campaignId) && inPeriod(c.at, periodId),
  );
  const fact = facts.find((f) => f.brandId === brandId && f.channelId === channel.id && f.periodId === periodId);

  const campaigns = campaignIds.flatMap((id): ChannelCampaignRow[] => {
    const own = connector.filter((l) => l.campaignId === id);
    const ownReturned = returned.filter((c) => c.campaignId === id);
    const deliveryCredited = attribution.campaigns.find((c) => c.campaignId === id)?.deliveryCredited ?? 0;
    const conversionsReported = own.reduce((total, l) => total + l.conversions, 0);
    const row: ChannelCampaignRow = {
      id,
      touches: delivered.filter((e) => e.campaignId === id).length,
      credited: deliveryCredited + conversionsReported + ownReturned.length,
      deliveryCredited,
      connectorRows: own.length,
      reach: own.reduce((total, l) => total + l.reach, 0),
      conversions: conversionsReported,
      cost: own.reduce((total, l) => total + l.cost, 0),
      adtechConversions: ownReturned.length,
      viewThrough: ownReturned.filter((c) => c.kind === 'View-through').length,
    };
    return row.touches > 0 || row.credited > 0 || row.connectorRows > 0 ? [row] : [];
  });
  const add = (pick: (row: ChannelCampaignRow) => number): number => campaigns.reduce((total, row) => total + pick(row), 0);

  return {
    channelId: channel.id,
    brandId,
    periodId,
    seedChannelId,
    covered: attributionSources(channel, conversions).length > 0,
    budgetPlanned: lines.filter((l) => l.brandId === brandId && l.channelId === channel.id).reduce((total, l) => total + l.budget, 0),
    budgetApproved: approvedMaximum(lines, brandId, channel.id),
    spend: fact?.spend ?? 0,
    reach: fact?.reach ?? 0,
    touches: add((row) => row.touches),
    failedExecutions: deliveries.length - delivered.length,
    credited: add((row) => row.credited),
    deliveryCredited: add((row) => row.deliveryCredited),
    connectorRows: add((row) => row.connectorRows),
    connectorReach: add((row) => row.reach),
    connectorConversions: add((row) => row.conversions),
    connectorCost: add((row) => row.cost),
    adtechConversions: add((row) => row.adtechConversions),
    viewThrough: add((row) => row.viewThrough),
    campaigns,
    executions: [
      ...deliveries,
      ...connector.map((l): ExecutionRow => ({
        id: l.id,
        campaignId: l.campaignId,
        label: 'Weekly result',
        at: l.week,
        status: 'Reported',
        source: 'Connector',
      })),
    ].sort((a, b) => b.at.localeCompare(a.at, DEFAULT_LOCALE)),
  };
}

export interface AttributionCheckRow {
  measure: string;
  page: number;
  attribution: number;
  matches: boolean;
}

export interface AttributionCheck {
  covered: boolean;
  matches: boolean;
  rows: AttributionCheckRow[];
  /** What the comparison leaves out, in words for the page. */
  notCompared: string[];
}

const NO_SOURCE =
  'Nothing feeds attribution for this channel: it has no seed channel, no tracking template and no AdTech conversions, so M8.1 has no total to compare.';

const SINGLE_CHANNEL_NOTE =
  'Connector results and AdTech conversions are reported against this one channel, so every attribution model credits them whole to it.';

/**
 * FR-5.3.05. The page's totals against M8.1's for the same channel and period. Touches
 * arrive by two routes, the page walking the executions and the service deriving
 * touchpoints. Credited conversions are the page's campaign rows added up.
 */
export function compareWithAttribution(totals: ChannelTotals, attribution: AttributionTotals | null): AttributionCheck {
  if (!totals.covered || !attribution) {
    return { covered: false, matches: false, rows: [], notCompared: [NO_SOURCE] };
  }
  const row = (measure: string, page: number, service: number): AttributionCheckRow => ({
    measure,
    page,
    attribution: service,
    matches: Math.abs(page - service) < 1e-6,
  });
  const reported = totals.connectorConversions > 0 || attribution.connectorCredited > 0;
  const returned = totals.adtechConversions > 0 || attribution.adtechCredited > 0;
  const rows = [
    row('Touches in the period', totals.touches, attribution.touches),
    row('Conversions credited', totals.credited, attribution.credited),
    ...(reported ? [row('Of which connector results', totals.connectorConversions, attribution.connectorCredited)] : []),
    ...(returned ? [row('Of which AdTech conversions', totals.adtechConversions, attribution.adtechCredited)] : []),
  ];
  return {
    covered: true,
    matches: rows.every((r) => r.matches),
    rows,
    notCompared: [
      ...(reported || returned ? [SINGLE_CHANNEL_NOTE] : []),
      'Budget, spend and consent coverage are not attribution measures, so they are not compared.',
    ],
  };
}

/** The cost finance reviews: the whole brand, whatever the scope switcher shows. */
export function reviewableCost(input: Pick<ChannelTotalsInput, 'channel' | 'brandId' | 'periodId' | 'results' | 'retailRows'>): number {
  return connectorLines(input).reduce((total, l) => total + l.cost, 0);
}

/** One channel's cost for one brand and period, signed off by finance. */
export interface CostReview {
  id: string;
  brandId: string;
  channelId: string;
  periodId: string;
  reviewedAmount: number;
  reviewerStakeholderId: string;
  reviewedOn: string;
}

export function costReviewState(amount: number, review?: Pick<CostReview, 'reviewedAmount'>): ReviewState {
  return reviewState(amount, review);
}

export const periodLabel = (periodId: string): string => MIX_PERIODS.find((p) => p.id === periodId)?.label ?? periodId;

const plainCount = (value: number): string => Math.round(value).toLocaleString(DEFAULT_LOCALE);

/** FR-5.3.05's six tiles. Masked for anyone without budget and KPI visibility. */
export function channelTiles(input: {
  totals: ChannelTotals;
  coverage: ConsentCoverage;
  currency: string;
  masked: boolean;
  /** Closes the two money tiles only, for a role that may read results but not budget. */
  moneyMasked?: boolean;
  conversionLabel: string;
}): GovernedTileView[] {
  const { totals, coverage, currency, masked, moneyMasked = masked, conversionLabel } = input;
  const base = {
    version: 1,
    status: 'No target' as const,
    trend: null,
    periodLabel: periodLabel(totals.periodId),
    lastRefreshAt: DEMO_NOW_ISO,
    stale: false,
  };
  const amount = (value: number) => ({ valueText: fmtMoney(value, currency), valueHint: moneyMasked ? undefined : moneyHint(value, currency) });
  const hiddenAmount = { valueText: MASK, valueHint: undefined };
  return [
    {
      ...base,
      ...(moneyMasked && !masked ? hiddenAmount : amount(totals.budgetPlanned)),
      name: 'Budget',
      definition: 'The brand\'s plan lines on this channel. Approved lines are the fixed maximum.',
      formula: 'Sum of channel line budgets',
      unitLabel: moneyMasked && !masked ? currency : `${currency}, ${fmtMoney(totals.budgetApproved, currency)} approved`,
      confidence: 'Judgement',
      periodLabel: 'Current plan',
      sourceLabel: 'Live channel lines',
      masked: moneyMasked,
    },
    {
      ...base,
      ...(moneyMasked && !masked ? hiddenAmount : amount(totals.spend)),
      name: 'Spend',
      definition: 'What the channel spent for this brand in the period, from the mix planner\'s period facts.',
      formula: 'Period fact spend',
      unitLabel: currency,
      confidence: 'Modelled',
      sourceLabel: 'Seeded period facts',
      masked: moneyMasked,
    },
    {
      ...base,
      name: 'Consent coverage',
      definition: coverage.consentChannel
        ? `The brand's people this channel may reach, read through the consent rule for ${coverage.consentChannel}.`
        : 'This channel reaches nobody by name, so there is no consent to cover.',
      formula: 'Allowed / people with a brand relationship',
      unitLabel: coverage.consentChannel ? `of ${coverage.people} individuals` : 'no named contact',
      valueText: coverage.pct === null ? 'Not applicable' : fmtShare(coverage.pct),
      confidence: 'Modelled',
      sourceLabel: 'Consent records through filterByConsent; seeded data',
      masked,
    },
    {
      ...base,
      name: 'Executions',
      definition: 'Deliveries attribution counts, which is all but the failed ones, plus weekly results from a connector.',
      formula: 'Touches + connector rows',
      unitLabel: `${totals.touches} touches, ${totals.connectorRows} connector rows`,
      valueText: plainCount(totals.touches + totals.connectorRows),
      confidence: 'Judgement',
      sourceLabel: 'Seed executions and imported results',
    },
    {
      ...base,
      name: 'Conversions credited',
      definition: 'Conversions in the period credited to this channel: seed conversions by the model chosen above, plus connector results and AdTech conversions.',
      formula: 'Delivery credit + connector conversions + AdTech conversions',
      unitLabel: totals.viewThrough > 0 ? `conversions, ${totals.viewThrough} view-through` : 'conversions',
      valueText: totals.covered ? plainCount(totals.credited) : 'No attribution source',
      confidence: 'Modelled',
      sourceLabel: 'attributionTotals on seed metrics, connector results and AdTech conversions',
      masked,
    },
    {
      ...base,
      name: 'Connector results',
      definition: 'What connectors reported for the period: accepted rows and matched retail lines only.',
      formula: 'Sum of the template conversion field',
      unitLabel: conversionLabel,
      valueText: plainCount(totals.connectorConversions),
      confidence: 'Judgement',
      sourceLabel: 'Imported results; simulated',
      masked,
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface ConnectorsSeed {
  setups: ConnectorSetup[];
  codes: TrackingCode[];
  batches: ImportBatch[];
  results: ResultRow[];
  retailSources: RetailSource[];
  retailRows: RetailRow[];
  costReviews: CostReview[];
}

/** Invented retailers, in each pack's trade: a live portal, a failed one, and one with no portal. */
const RETAILERS: Record<DemoPackId, readonly [string, string, string]> = {
  default: ['Fernhill Stores', 'Harbour Vale Electronics', 'Cityline Market'],
  renewable: ['Homestead Supply', 'Greenhollow DIY', 'Harbour Vale Home'],
  cloud: ['Fernhill Business Direct', 'Cityline Tech Market', 'Harbour Vale Online'],
  lifesciences: ['Wellbrook Pharmacy', 'Fernhill Health', 'Cityline Care'],
  /* Meridian: three of the data set's five retailers (RT-IN-001, RT-GB-001, RT-US-001). */
  cpg: ['Bazaar Square', 'Daily Fresh Grocers', 'Costwise Club'],
  /* Harbourline's third-party booking channels (RT-): the OTA with a live partner portal, the OTA whose portal sync fails, and the GDS reported by weekly export. */
  hospitality: ['Stellar Booking Hub', 'Wayfinder Travel', 'Meridian GDS Connect'],
  /* Halvern: the data set's retail partner (RT-04) and its two distributors (DS-01, DS-02), which stand in for retailers in IT services. */
  itservices: ['Thames Retail Group Ltd', 'Brightpath Distribution GmbH', 'Rivage Channel SARL'],
};

/**
 * Report R59. The market each retailer sells in, where the data set names it (Master Data:
 * RT-IN-001 Bazaar Square in India, RT-GB-001 Daily Fresh Grocers in the UK, RT-US-001
 * Costwise Club in the US). A pack with no market for its retailers leaves them region-free.
 */
const RETAILER_REGIONS: Partial<Record<DemoPackId, Readonly<Record<string, string>>>> = {
  cpg: { 'Bazaar Square': 'REG-IN', 'Daily Fresh Grocers': 'REG-GB', 'Costwise Club': 'REG-US' },
};

/**
 * Report R59. Whether a retailer feed sits in the reader's markets: a region-free feed, or a
 * reader held to no region, passes; an India role does not see or work the UK retailer's feed.
 */
export function retailSourceInRegions(source: Pick<RetailSource, 'regionId'>, regionIds: readonly string[] | null): boolean {
  return !source.regionId || regionIds === null || regionIds.includes(source.regionId);
}

/** Clear of `SAMPLE_WEEKS` and the feed's next week, so both import cleanly on a fresh seed. */
const SEED_WEEKS = [demoWeek(-7), demoWeek(-3), demoWeek(-2)];
/** Weeks the seeded rejected rows use, so correcting one cannot collide with anything. */
const REJECTED_WEEKS = [demoWeek(-9), demoWeek(-8)];
const BATCH_WEEK = demoWeek(-4);

/** Week of the year as an agency names its file: weeks start on Monday, the first Monday starts week 1. */
function fileWeek(week: string): number {
  const year = Number(week.slice(0, 4));
  const jan1 = Date.UTC(year, 0, 1);
  const firstMonday = jan1 + ((8 - new Date(jan1).getUTCDay()) % 7) * DAY_MS;
  return Math.floor((Date.parse(week) - firstMonday) / (7 * DAY_MS)) + 1;
}

const pad = (value: number, width = 3): string => String(value).padStart(width, '0');

const seededAt = (week: string): string => `${plusDays(week, 7)}T07:30:00Z`;

function setupValues(template: TrackingTemplate, brandName: string, retailer: string, key: string): Record<string, string> {
  const cells = sampleCells(template, key);
  const labels = template.fields
    .filter((f) => f.setupOnly)
    .map((f) => [f.key, f.key === 'retailer_account' ? retailer : `${brandName} ${f.label.toLowerCase()}`]);
  return { ...cells, ...Object.fromEntries(labels) };
}

function usesInWindow(campaign: Pick<Campaign, 'startDate' | 'endDate'>, key: string): CodeUse[] {
  if (campaign.startDate > TODAY) return [];
  const last = campaign.endDate < TODAY ? campaign.endDate : TODAY;
  const span = Math.round((Date.parse(last) - Date.parse(campaign.startDate)) / DAY_MS);
  return [0.15, 0.5, 0.9].map((share, index) => ({
    on: plusDays(campaign.startDate, Math.round(span * share)),
    count: 8 + Math.floor(stableFraction(`${key}-${index}`) * 60),
  }));
}

/** Before launch for a running or future campaign, after the end of a finished one. Never after today. */
function dateOutsideWindow(campaign: Pick<Campaign, 'startDate' | 'endDate'>): string {
  if (campaign.endDate < TODAY) {
    const after = plusDays(campaign.endDate, 4);
    return after < TODAY ? after : TODAY;
  }
  const before = plusDays(campaign.startDate, -6);
  return before < TODAY ? before : TODAY;
}

interface BrandContext {
  brandId: string;
  brandName: string;
  campaigns: Campaign[];
  ownerId: string;
  /** Who uploads for the agency, and the campaigns it may upload for on this brand. */
  agencyUserId: string;
  agencyCampaigns: Campaign[];
}

function seedResults(seed: ConnectorsSeed, setup: ConnectorSetup, template: TrackingTemplate, ctx: BrandContext, index: number): void {
  const staged = SEED_WEEKS.flatMap((week) =>
    ctx.campaigns
      .filter((c) => inCampaignWindow(week, c))
      .slice(0, 2)
      .map((c) => ({ campaign_id: c.id, week, ...sampleCells(template, `${setup.id}-${c.id}-${week}`) })),
  ).map((cells, row): StagedRow => ({ row: row + 2, cells }));
  if (staged.length === 0) return;

  const first = seed.results.length;
  const { batch, rows } = buildImport({
    rows: staged,
    setup,
    template,
    source: index % 2 === 0 ? 'CSV upload' : 'API feed (simulated)',
    fileName: index % 2 === 0 ? `${setup.id.toLowerCase()}-results.csv` : 'Partner feed',
    actorId: ctx.ownerId,
    batchId: `IMB-${pad(seed.batches.length + 1)}`,
    rowId: (i) => `RES-${pad(first + i + 1, 4)}`,
    at: seededAt(SEED_WEEKS[SEED_WEEKS.length - 1]),
  });
  seed.batches.push(batch);
  seed.results.push(...rows);
}

/** One good row and two to correct inline, then a file refused for missing campaign IDs. */
function seedRejections(seed: ConnectorsSeed, setup: ConnectorSetup, template: TrackingTemplate, ctx: BrandContext): void {
  /* The agency uploads only where it holds a campaign running that week. */
  const agencyCampaign = ctx.agencyCampaigns.find((c) => inCampaignWindow(BATCH_WEEK, c));
  const campaign = agencyCampaign ?? ctx.campaigns.find((c) => inCampaignWindow(BATCH_WEEK, c)) ?? ctx.campaigns[0];
  if (!campaign) return;
  const uploaderId = agencyCampaign ? ctx.agencyUserId : ctx.ownerId;
  const importCtx: ImportContext = {
    template,
    setupId: setup.id,
    brandId: ctx.brandId,
    campaigns: ctx.campaigns,
    assigned: null,
    existing: seed.results,
  };
  const cellsFor = (week: string) => ({ campaign_id: campaign.id, week, ...sampleCells(template, `${setup.id}-rejected-${week}`) });
  const staged = checkRows(
    [
      { row: 2, cells: cellsFor(BATCH_WEEK) },
      { row: 3, cells: { ...cellsFor(REJECTED_WEEKS[0]), [template.reachKey]: 'n/a' } },
      { row: 4, cells: { ...cellsFor(REJECTED_WEEKS[1]), campaign_id: 'CMP-999' } },
    ],
    importCtx,
  );
  const first = seed.results.length;
  const { batch, rows } = buildImport({
    rows: staged,
    setup,
    template,
    source: 'CSV upload',
    fileName: `${setup.id.toLowerCase()}-agency-week${fileWeek(BATCH_WEEK)}.csv`,
    actorId: uploaderId,
    batchId: `IMB-${pad(seed.batches.length + 1)}`,
    rowId: (i) => `RES-${pad(first + i + 1, 4)}`,
    at: seededAt(BATCH_WEEK),
  });
  seed.batches.push(batch);
  seed.results.push(...rows);

  const refused = [2, 3, 4, 5].map((row): StagedRow => ({ row, cells: { campaign_id: row % 2 === 0 ? campaign.id : '' } }));
  seed.batches.push(
    rejectedFile({
      fileError: missingCampaignError(refused) ?? '',
      rowCount: refused.length,
      setup,
      fileName: `${setup.id.toLowerCase()}-agency-week${fileWeek(SEED_WEEKS[1])}.csv`,
      actorId: uploaderId,
      batchId: `IMB-${pad(seed.batches.length + 1)}`,
      at: seededAt(SEED_WEEKS[1]),
    }),
  );
}

function seedCodes(seed: ConnectorsSeed, live: ConnectorSetup[], ctx: BrandContext, personaIds: string[], channels: readonly ChannelRegisterEntry[]): void {
  const running = ctx.campaigns.filter((c) => inCampaignWindow(TODAY, c));
  const home = running[0] ?? ctx.campaigns[0];
  const other = ctx.campaigns.find((c) => c.id !== home?.id) ?? home;
  if (!home || live.length === 0) return;

  const issue = (kind: CodeKind, setup: ConnectorSetup, campaign: Campaign, extra: Partial<TrackingCode> = {}) => {
    const id = `TRC-${pad(seed.codes.length + 1)}`;
    const channelName = channels.find((c) => c.id === setup.channelId)?.name ?? '';
    const value = suggestCode(kind, { brandName: `${ctx.brandName}${ctx.brandId.slice(-1)}`, channelName, campaignId: campaign.id }, seed.codes);
    seed.codes.push({
      id,
      kind,
      value,
      brandId: ctx.brandId,
      channelId: setup.channelId,
      campaignId: campaign.id,
      productId: setup.productId,
      personaId: '',
      destination: kind === 'Redirect link' ? `https://www.example.com/${value}` : '',
      paused: false,
      uses: usesInWindow(campaign, id),
      ...extra,
    });
  };

  const [first, second = first, third = first] = live;
  issue('Promo code', first, home);
  issue('Promo code', second, home, { personaId: personaIds[0] ?? '' });
  issue('Redirect link', third, home, { personaId: personaIds[1] ?? personaIds[0] ?? '' });
  issue('Redirect link', first, other, { paused: true });
  /* FR-5.3.02's seeded case: a use outside the window, on a code otherwise in order. */
  issue('Promo code', second, other, {
    uses: [...usesInWindow(other, `${ctx.brandId}-flagged`), { on: dateOutsideWindow(other), count: 14 }],
  });
}

function seedRetail(seed: ConnectorsSeed, ctx: BrandContext, retailers: readonly string[], retailChannel: ChannelRegisterEntry, setup: ConnectorSetup | undefined): void {
  const source = (index: number, patch: Partial<RetailSource>): RetailSource => ({
    id: `RTS-${pad(seed.retailSources.length + index + 1)}`,
    brandId: ctx.brandId,
    retailer: retailers[index],
    mode: 'Portal',
    status: 'Connected',
    lastSuccessAt: `${SEED_WEEKS[2]}T06:00:00Z`,
    failure: '',
    ...patch,
  });
  const sources = [
    source(0, {}),
    source(1, { status: 'Failed', lastSuccessAt: `${SEED_WEEKS[1]}T06:00:00Z`, failure: 'The retailer portal refused the last two syncs.' }),
    source(2, { mode: 'Weekly export', status: 'Awaiting export', lastSuccessAt: `${SEED_WEEKS[2]}T09:15:00Z` }),
  ];
  seed.retailSources.push(...sources);

  /* A promo code on the retail channel, so a row can match through a code as well as an id. */
  const running = ctx.campaigns.find((c) => inCampaignWindow(SEED_WEEKS[2], c));
  if (running && setup) {
    seed.codes.push({
      id: `TRC-${pad(seed.codes.length + 1)}`,
      kind: 'Promo code',
      value: suggestCode('Promo code', { brandName: `${ctx.brandName}${ctx.brandId.slice(-1)}`, channelName: retailChannel.name, campaignId: running.id }, seed.codes),
      brandId: ctx.brandId,
      channelId: retailChannel.id,
      campaignId: running.id,
      productId: setup.productId,
      personaId: '',
      destination: '',
      paused: false,
      uses: usesInWindow(running, `${ctx.brandId}-retail`),
    });
  }
  const issued = running && setup ? seed.codes[seed.codes.length - 1] : undefined;

  const template = templateFor('retail-media') as TrackingTemplate;
  const add = (from: RetailSource, week: string, code: string) => {
    const cells = { week, campaign_code: code, ...sampleCells(template, `${from.id}-${code}-${week}`) };
    seed.retailRows.push(retailRowFrom(cells, from, `RTR-${pad(seed.retailRows.length + 1)}`, { campaigns: ctx.campaigns, codes: seed.codes }));
  };
  sources.forEach((from, index) => {
    for (const week of from.status === 'Failed' ? SEED_WEEKS.slice(0, 2) : SEED_WEEKS) {
      ctx.campaigns.filter((c) => inCampaignWindow(week, c)).slice(0, 2).forEach((c) => add(from, week, c.id));
    }
    if (index === 0 && issued) add(from, SEED_WEEKS[2], issued.value);
  });
  /* FR-5.3.04's seeded case: a code nobody recognises and a line with none at all. */
  add(sources[0], SEED_WEEKS[2], `SHELF-${ctx.brandId.slice(-3)}-41`);
  add(sources[2], SEED_WEEKS[1], '');
}

function build(pack: DemoPackId): ConnectorsSeed {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const { channels } = getChannelCreativeSeed(pack);
  const { personas } = getBrandMarketSeed(pack);
  const ownerId = channels[0].ownerStakeholderId;
  const agencyUser = db.stakeholders.find((s) => s.role === AGENCY_MANAGER_ROLE);
  const agency = agencyScopeForRole(db, AGENCY_MANAGER_ROLE);

  const seed: ConnectorsSeed = { setups: [], codes: [], batches: [], results: [], retailSources: [], retailRows: [], costReviews: [] };

  db.brands.forEach((brand) => {
    const model = businessModelOf(brand.id, edb);
    const eligible = connectorChannels(channels, model, pack).filter((c) => !LATE_SEEDED_KINDS.includes(c.kind));
    const products = edb.products.filter((p) => p.brandId === brand.id);
    const ctx: BrandContext = {
      brandId: brand.id,
      brandName: brand.name,
      campaigns: db.campaigns.filter((c) => c.brandId === brand.id),
      ownerId,
      agencyUserId: agencyUser?.id ?? ownerId,
      agencyCampaigns: agencyUser?.brandIds.includes(brand.id)
        ? db.campaigns.filter((c) => c.brandId === brand.id && agency?.campaignIds.has(c.id))
        : [],
    };

    const setups = eligible.map((channel, index): ConnectorSetup => {
      const template = templateFor(channel.kind, pack) as TrackingTemplate;
      const id = `CSU-${pad(seed.setups.length + index + 1)}`;
      const values = setupValues(template, brand.name, RETAILERS[pack][0], id);
      /* FR-5.3.01's seeded case: everything but one required field, so it cannot go live. */
      const withheld = ['sampling', 'webinar'].includes(channel.kind);
      if (withheld) values[template.fields.filter((f) => f.required).slice(-1)[0].key] = '';
      const live = canMarkLive({ values }, channel);
      const status: SetupStatus = !live ? 'Draft' : index % 5 === 4 ? 'Paused' : 'Live';
      return {
        id,
        brandId: brand.id,
        productId: products.length > 0 ? products[index % products.length].id : '',
        channelId: channel.id,
        status,
        values,
        liveSince: status === 'Draft' ? '' : plusDays(SEED_WEEKS[0], -14),
      };
    });
    seed.setups.push(...setups);

    const reporting = setups.filter((s) => s.status !== 'Draft' && channels.find((c) => c.id === s.channelId)?.kind !== 'retail-media');
    reporting.forEach((setup, index) => {
      const channel = channels.find((c) => c.id === setup.channelId) as ChannelRegisterEntry;
      seedResults(seed, setup, templateFor(channel.kind, pack) as TrackingTemplate, ctx, index);
    });
    const firstLive = reporting.find((s) => s.status === 'Live');
    if (firstLive) {
      const channel = channels.find((c) => c.id === firstLive.channelId) as ChannelRegisterEntry;
      const template = templateFor(channel.kind, pack) as TrackingTemplate;
      seedRejections(seed, firstLive, template, ctx);

      /* Finance has signed the first channel's quarter, so the review shows both states. */
      const amount = reviewableCost({ channel, brandId: brand.id, periodId: MIX_PERIODS[0].id, results: seed.results, retailRows: [] });
      if (amount > 0) {
        seed.costReviews.push({
          id: `CRV-${pad(seed.costReviews.length + 1)}`,
          brandId: brand.id,
          channelId: channel.id,
          periodId: MIX_PERIODS[0].id,
          reviewedAmount: amount,
          reviewerStakeholderId: db.stakeholders.find((s) => s.role === FINANCE_ROLE)?.id ?? ownerId,
          reviewedOn: plusDays(SEED_WEEKS[2], 9),
        });
      }
    }

    seedCodes(
      seed,
      setups.filter((s) => s.status === 'Live'),
      ctx,
      personasFor(model, personas).map((p) => p.id),
      channels,
    );

    const retailChannel = eligible.find((c) => c.kind === 'retail-media');
    if (retailChannel) {
      const from = seed.retailSources.length;
      seedRetail(seed, ctx, RETAILERS[pack], retailChannel, setups.find((s) => s.channelId === retailChannel.id));
      /* Report R59: a retailer's feed is in the retailer's market. */
      for (let i = from; i < seed.retailSources.length; i += 1) {
        const regionId = RETAILER_REGIONS[pack]?.[seed.retailSources[i].retailer];
        if (regionId) seed.retailSources[i] = { ...seed.retailSources[i], regionId };
      }
    }
  });

  /* CONN-001: the press connectors come after every other, one per brand, so the ids and
     seeded results of the connectors before them do not move. They carry no results yet. */
  db.brands.forEach((brand) => {
    const late = connectorChannels(channels, businessModelOf(brand.id, edb), pack).filter((c) => LATE_SEEDED_KINDS.includes(c.kind));
    const products = edb.products.filter((p) => p.brandId === brand.id);
    for (const channel of late) {
      const template = templateFor(channel.kind, pack) as TrackingTemplate;
      const id = `CSU-${pad(seed.setups.length + 1)}`;
      const values = setupValues(template, brand.name, RETAILERS[pack][0], id);
      seed.setups.push({
        id,
        brandId: brand.id,
        productId: products[0]?.id ?? '',
        channelId: channel.id,
        status: canMarkLive({ values }, channel) ? 'Live' : 'Draft',
        values,
        liveSince: plusDays(SEED_WEEKS[0], -14),
      });
    }
  });
  return seed;
}

/** CONN-001. Kinds whose connectors are seeded after the rest, so earlier ids stay put. */
const LATE_SEEDED_KINDS: readonly string[] = ['press'];

const cache = new Map<DemoPackId, ConnectorsSeed>();

export function getConnectorsSeed(pack: DemoPackId = activeDemoPackId()): ConnectorsSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const built = build(pack);
  cache.set(pack, built);
  return built;
}

/** Every link in this module's seed. Empty means healthy. */
export function assertConnectorLinks(
  seed: ConnectorsSeed,
  db: Pick<SeedDB, 'brands' | 'campaigns' | 'customerPersonas' | 'stakeholders'>,
  channels: readonly ChannelRegisterEntry[],
  productIds: readonly string[],
): string[] {
  const problems: string[] = [];
  const has = (rows: readonly { id: string }[], id: string) => rows.some((row) => row.id === id);
  const check = (ok: boolean, what: string) => {
    if (!ok) problems.push(what);
  };
  for (const setup of seed.setups) {
    check(has(db.brands, setup.brandId), `${setup.id} -> brand`);
    check(has(channels, setup.channelId), `${setup.id} -> channel`);
    check(!setup.productId || productIds.includes(setup.productId), `${setup.id} -> product`);
  }
  for (const code of seed.codes) {
    check(has(db.campaigns, code.campaignId), `${code.id} -> campaign`);
    check(has(channels, code.channelId), `${code.id} -> channel`);
    check(!code.personaId || has(db.customerPersonas, code.personaId), `${code.id} -> persona`);
    check(db.campaigns.find((c) => c.id === code.campaignId)?.brandId === code.brandId, `${code.id} -> brand`);
  }
  for (const batch of seed.batches) {
    check(has(seed.setups, batch.setupId), `${batch.id} -> setup`);
    check(has(db.stakeholders, batch.importedBy), `${batch.id} -> importer`);
  }
  for (const row of seed.results) {
    check(has(seed.batches, row.batchId), `${row.id} -> batch`);
    check(row.status === 'Rejected' || has(db.campaigns, row.campaignId), `${row.id} -> campaign`);
  }
  for (const row of seed.retailRows) {
    check(has(seed.retailSources, row.sourceId), `${row.id} -> source`);
    check(row.campaignId === '' || has(db.campaigns, row.campaignId), `${row.id} -> campaign`);
  }
  return problems;
}

/**
 * The retailer's "sales" column is a count, not money: the template declares it a count
 * (`count('sales', 'Sales')`) beside the money column "Media cost", and the feed does not
 * say whether a sale is a unit or an order. So the tiles say "sales (a count, not money)".
 */
export const RETAIL_SALES_UNIT = 'sales (a count, not money)';

/**
 * FR-5.3.04's three tiles. Matched and unmatched always add up to what was received.
 * CONN-007: each tile names its unit and the scope it counts ("Your scope: ..."), so two
 * roles reading different totals can see why.
 */
export function retailTiles(rows: readonly RetailRow[], scopeLabel?: string): GovernedTileView[] {
  const { matched, unmatched, all } = retailTotals(rows);
  const base = {
    version: 1,
    status: 'No target' as const,
    trend: null,
    confidence: 'Judgement' as const,
    periodLabel: 'All weeks received',
    lastRefreshAt: DEMO_NOW_ISO,
    sourceLabel: 'Retailer feeds; simulated',
    stale: false,
  };
  const scope = scopeLabel ? ` · Your scope: ${scopeLabel}` : '';
  const unit = (m: RetailMeasures) => `${RETAIL_SALES_UNIT}, ${m.rows} rows, ${plainCount(m.impressions)} impressions${scope}`;
  return [
    { ...base, name: 'Matched retailer sales', definition: 'Sales counted on rows matched to a campaign by code or by hand. These reach the channel totals. A count of sales as the retailer sends it, not money.', unitLabel: unit(matched), valueText: plainCount(matched.sales) },
    { ...base, name: 'Unmatched retailer sales', definition: 'Sales counted on rows no campaign code matched. They wait here for manual mapping and are not in any total.', unitLabel: unit(unmatched), valueText: plainCount(unmatched.sales) },
    { ...base, name: 'Received retailer sales', definition: 'Every retail row received: matched and unmatched together. Nothing is dropped.', formula: 'Matched + unmatched', unitLabel: unit(all), valueText: plainCount(all.sales) },
  ];
}

export interface RetailerWeekSales {
  retailer: string;
  week: string;
  sales: number;
  rows: number;
}

/** CONN-007: sales by retailer and week, for the VP of Retail. Same count as the tiles. */
export function retailSalesByRetailerWeek(
  rows: readonly RetailRow[],
  retailerOf: (row: RetailRow) => string,
): RetailerWeekSales[] {
  const byKey = new Map<string, RetailerWeekSales>();
  for (const row of rows) {
    const retailer = retailerOf(row);
    const key = `${retailer}|${row.week}`;
    const entry = byKey.get(key) ?? { retailer, week: row.week, sales: 0, rows: 0 };
    entry.sales += row.sales;
    entry.rows += 1;
    byKey.set(key, entry);
  }
  return [...byKey.values()].sort((a, b) =>
    a.retailer === b.retailer ? (a.week < b.week ? -1 : a.week > b.week ? 1 : 0) : a.retailer < b.retailer ? -1 : 1,
  );
}
