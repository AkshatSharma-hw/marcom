/**
 * M7.2 Lifecycle and Marketing Automation: triggers, lead routing, the MQL
 * response SLA, lifecycle stages and the velocity report.
 *
 * Every rule and every acceptance check lives here as a pure function, so a test
 * can prove it and the page only calls it. Consent is never decided here: a
 * triggered message goes through `filterByConsent`, the one rule in
 * `customerData.ts`.
 *
 * Nothing leaves the browser. A trigger run, a Salesforce response and a clock
 * advance all write local records and the page labels them as simulated.
 *
 * Seeded states exist so each acceptance check has something to show:
 *   - one overlapping pair of territory rules (FR-7.2.02)
 *   - one breached MQL, one inside its target, the rest answered (FR-7.2.03)
 *   - a stage history for every person, so velocity is computed (FR-7.2.05)
 *   - a segment below the minimum record count (FR-7.2.05)
 *   - triggers on a failed feed and a delayed feed, so their state shows
 *
 * Determinism: `stableFraction` hashes record keys and every date counts back
 * from the demo clock, so a pack always seeds the same records.
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS } from '@/data/selectors/campaignSelectors';
import type { Notification, SeedDB } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { withOrgRights } from '@/lib/orgRoles';
import type { AppRole } from '@/lib/rbac';
import { getAccountsSeed, sizeBand, type Account } from './accounts';
import { personaOf, personaServesBrand } from './customers';
import {
  LIFECYCLE_STAGES,
  canSeePii,
  filterByConsent,
  getCustomerDataSeed,
  maskEmail,
  maskPhone,
  type BrandRelationship,
  type ConsentChannel,
  type ConsentNotice,
  type ConsentRecord,
  type Connector,
  type CustomerDataSeed,
  type EnforcementLogEntry,
  type Individual,
  type LifecycleStageName,
  type RelationshipKind,
} from './customerData';
import {
  businessModelOf,
  getEnterpriseDB,
  showsAccounts,
  showsHouseholds,
  type BusinessModel,
  type EnterpriseDB,
} from './index';
import type { GovernedTileView } from './scorecard';
import { stableFraction } from './strategy';

/* ------------------------------------------------------------------ */
/* Collections, roles and constants                                    */
/* ------------------------------------------------------------------ */

export const AUTOMATION_COLLECTIONS = {
  triggers: 'automation.triggers',
  runs: 'automation.runs',
  rules: 'automation.rules',
  leads: 'automation.leads',
  slaPolicies: 'automation.slaPolicies',
  stageLog: 'automation.stageLog',
  clock: 'automation.clock',
} as const;

/** FR-7.2.03. The spec's sales roles do not exist, so these stand in. */
export const SALES_OWNER_ROLE: AppRole = 'Campaign Manager';
export const SALES_MANAGER_ROLE: AppRole = 'CMO';
/** Lifecycle marketer: edits triggers and moves stages. */
export const LIFECYCLE_MARKETER_ROLES: readonly AppRole[] = ['Campaign Manager', 'CMO'];
/** CRM admin: configures routing. */
export const CRM_ADMIN_ROLES: readonly AppRole[] = ['Platform Admin', 'CMO'];
/** Sales operations: sets the SLA. */
export const SALES_OPS_ROLES: readonly AppRole[] = ['CMO', 'Platform Admin'];
/** Who can log the simulated response: the owner and the manager. XC-020: not the Platform Admin. */
export const SALES_RESPONSE_ROLES: readonly AppRole[] = [SALES_OWNER_ROLE, SALES_MANAGER_ROLE];

/**
 * M7.2: the MarTech specialist configures all three, and a VP approves what it changes.
 * XC-020, AUTO-004: the Platform Admin configures triggers, routing and the SLA too, and its
 * changes are held for a VP the same way (`holdsForVp`). Moving a lead's stage and logging a
 * response are business work, so it reads those.
 */
const TRIGGER_ROLES: readonly AppRole[] = withOrgRights<AppRole>([...LIFECYCLE_MARKETER_ROLES, 'Platform Admin'], 'automation', 'M');
const ROUTING_ROLES: readonly AppRole[] = withOrgRights<AppRole>(CRM_ADMIN_ROLES, 'automation', 'M');
const SLA_ROLES: readonly AppRole[] = withOrgRights<AppRole>(SALES_OPS_ROLES, 'automation', 'M');

export const canEditTriggers = (role: AppRole): boolean => TRIGGER_ROLES.includes(role);
export const canConfigureRouting = (role: AppRole): boolean => ROUTING_ROLES.includes(role);
export const canSetSla = (role: AppRole): boolean => SLA_ROLES.includes(role);
export const canLogResponse = (role: AppRole): boolean => SALES_RESPONSE_ROLES.includes(role);
export const canChangeStage = (role: AppRole): boolean => LIFECYCLE_MARKETER_ROLES.includes(role);

export const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
export const ROUTING_WINDOW_DAYS = 30;
/** Below this a lead cannot become an MQL. */
export const MQL_SCORE_THRESHOLD = 60;
export const DEFAULT_SLA_HOURS = 24;
/** FR-7.2.05. Fewer records than this shows no averages. Sized to the seeded book. */
export const MIN_SEGMENT_RECORDS = 3;

export type DraftErrors = Record<string, string | undefined>;

export const hasErrors = (errors: DraftErrors): boolean => Object.values(errors).some(Boolean);

/** Percentages show one decimal place. */
export const fmtShare = (fraction: number): string => `${(fraction * 100).toFixed(1)}%`;
export const fmtHours = (ms: number): string => `${(ms / HOUR_MS).toFixed(1)} h`;
export const fmtDays = (days: number): string => `${days.toFixed(1)} days`;

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

export const TRIGGER_FAMILIES = ['Lifecycle', 'Subscription', 'Win-back', 'MQL routing'] as const;
export type TriggerFamily = (typeof TRIGGER_FAMILIES)[number];
export type MessageChannel = Extract<ConsentChannel, 'email' | 'SMS'>;
export const MESSAGE_CHANNELS: readonly MessageChannel[] = ['email', 'SMS'];

export interface TriggerType {
  id: string;
  name: string;
  family: TriggerFamily;
  /** Who this event can happen to. */
  kinds: readonly RelationshipKind[];
  /** Set when only people at this stage match. */
  stage?: LifecycleStageName;
  /** The connector system that usually carries the event, for seeding. */
  sourceSystem: string;
  message: string;
  /** AUTO-001. Set on the consumer lifecycle's own events, offered only where that lifecycle runs. */
  consumer?: true;
}

export const TRIGGER_TYPES: readonly TriggerType[] = [
  { id: 'sign-up', name: 'Sign-up', family: 'Lifecycle', kinds: ['subscriber'], sourceSystem: 'Tag manager', message: 'Welcome series' },
  { id: 'trial-start', name: 'Trial start', family: 'Lifecycle', kinds: ['subscriber', 'customer'], sourceSystem: 'Tag manager', message: 'Trial onboarding' },
  { id: 'purchase', name: 'Purchase', family: 'Lifecycle', kinds: ['customer'], sourceSystem: 'Storefront', message: 'Post-purchase care' },
  { id: 'renewal-due', name: 'Subscription renewal due', family: 'Subscription', kinds: ['customer'], sourceSystem: 'Loyalty platform', message: 'Renewal reminder' },
  { id: 'subscription-cancelled', name: 'Subscription cancelled', family: 'Subscription', kinds: ['customer'], sourceSystem: 'Loyalty platform', message: 'Cancellation follow-up' },
  { id: 'inactivity', name: 'Inactivity', family: 'Win-back', kinds: ['customer', 'subscriber'], sourceSystem: 'Tag manager', message: 'Come back offer' },
  { id: 'lapsed-purchase', name: 'Lapsed purchase', family: 'Win-back', kinds: ['customer'], sourceSystem: 'Storefront', message: 'Win-back offer' },
  { id: 'mql-reached', name: 'MQL reached', family: 'MQL routing', kinds: ['account-contact'], stage: 'MQL', sourceSystem: 'Salesforce', message: 'Sales introduction' },
  { id: 'score-threshold', name: 'Score threshold crossed', family: 'MQL routing', kinds: ['account-contact'], sourceSystem: 'Salesforce', message: 'Nurture handover' },
  { id: 'demo-request', name: 'Demo request', family: 'MQL routing', kinds: ['account-contact'], sourceSystem: 'Tag manager', message: 'Demo confirmation' },
  /* AUTO-001. A consumer-goods company's lifecycle events (Meridian). */
  { id: 'loyalty-sign-up', name: 'Loyalty sign-up', family: 'Lifecycle', kinds: ['subscriber', 'customer'], sourceSystem: 'Loyalty platform', message: 'Loyalty welcome', consumer: true },
  { id: 'first-purchase', name: 'First purchase', family: 'Lifecycle', kinds: ['customer'], sourceSystem: 'Storefront', message: 'Thank-you and usage tips', consumer: true },
  { id: 'refill-due', name: 'Refill due', family: 'Subscription', kinds: ['customer'], sourceSystem: 'Loyalty platform', message: 'Refill reminder', consumer: true },
  { id: 'lapsed-60', name: 'Lapsed 60 days', family: 'Win-back', kinds: ['customer'], sourceSystem: 'Storefront', message: 'Win-back offer', consumer: true },
  { id: 'sample-request', name: 'Sample request', family: 'Lifecycle', kinds: ['subscriber'], sourceSystem: 'Tag manager', message: 'Sample on its way', consumer: true },
];

/**
 * AUTO-001. A company that sells through retailers runs a consumer lifecycle: shoppers and
 * loyalty members, with no lead routing, sales SLA or pipeline velocity (the fixed B2B
 * decision). Read from the pack profile, so only Meridian today.
 */
export const runsConsumerLifecycle = (edb: Pick<EnterpriseDB, 'tradeAccounts'> = getEnterpriseDB()): boolean =>
  Boolean(edb.tradeAccounts);

/** AUTO-003. The products a "Refill due" trigger may target. */
export const refillProductIds = (edb: Pick<EnterpriseDB, 'tradeAccounts'> = getEnterpriseDB()): readonly string[] =>
  edb.tradeAccounts?.refillProductIds ?? [];

export type TriggerStatus = 'Active' | 'Paused';

export interface Trigger {
  id: string;
  name: string;
  brandId: string;
  /** Empty means every product of the brand. */
  productId: string;
  personaId: string;
  typeId: string;
  /** Connector id. A trigger without one cannot be saved (FR-7.2.01). */
  eventSource: string;
  channel: MessageChannel;
  message: string;
  status: TriggerStatus;
}

/** One simulated run. Nothing is sent. */
export interface TriggerRun {
  id: string;
  triggerId: string;
  brandId: string;
  channel: MessageChannel;
  /** ISO timestamp on the demo clock */
  at: string;
  matched: number;
  received: number;
  skipped: number;
}

/** A person who came in through an account, on their way to sales. */
export interface Lead {
  id: string;
  individualId: string;
  relationshipId: string;
  accountId: string;
  brandId: string;
  businessUnitId: string;
  /** The account's region. */
  regionId: string;
  /** Empty when no product interest is known. */
  productId: string;
  /** The country of the account's headquarters. */
  territory: string;
  score: number;
  source: string;
  /** ISO timestamps. Null until it happens. */
  mqlAt: string | null;
  routedAt: string | null;
  respondedAt: string | null;
  responseSource: string;
  /** Empty until a rule routes it. */
  ruleId: string;
  ownerStakeholderId: string;
}

export interface RoutingRule {
  id: string;
  name: string;
  brandId: string;
  /** Empty means every product of the brand. */
  productId: string;
  /** Empty means this rule does not route by territory. */
  territories: string[];
  /** Empty means any account. */
  accountId: string;
  minScore: number;
  maxScore: number;
  /** The lowest number wins when two rules match one lead. */
  priority: number;
  ownerStakeholderId: string;
  enabled: boolean;
}

export interface SlaPolicy {
  id: string;
  brandId: string;
  targetHours: number;
}

/** FR-7.2.04. One row per stage move, seeded or made on the page. */
export interface StageChange {
  id: string;
  individualId: string;
  /** Null for the row that records entry. */
  from: LifecycleStageName | null;
  to: LifecycleStageName;
  /** ISO timestamp */
  at: string;
  /** Empty for a forward move. */
  reasonCode: string;
  actorStakeholderId: string;
  origin: 'Seeded history' | 'Stage change';
}

/** The clock never moves, so elapsed time is advanced by hand and labelled. */
export interface SimulatedClock {
  id: string;
  advancedHours: number;
}

export interface AutomationSeed {
  triggers: Trigger[];
  runs: TriggerRun[];
  rules: RoutingRule[];
  leads: Lead[];
  slaPolicies: SlaPolicy[];
  stageLog: StageChange[];
  clock: SimulatedClock[];
}

export function simulatedNowMs(clock: readonly SimulatedClock[]): number {
  return DEMO_NOW_MS + (clock[0]?.advancedHours ?? 0) * HOUR_MS;
}

/* ------------------------------------------------------------------ */
/* Scope and masking                                                   */
/* ------------------------------------------------------------------ */

export interface AutomationScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

export type BrandUnits = ReadonlyMap<string, ReadonlySet<string>>;

/** A brand has no business unit of its own, so campaigns and accounts say which. */
export function brandBusinessUnits(
  campaigns: readonly { brandId: string; businessUnitId: string }[],
  accounts: readonly Pick<Account, 'brandIds' | 'businessUnitId'>[],
): BrandUnits {
  const units = new Map<string, Set<string>>();
  const add = (brandId: string, unit: string) => units.set(brandId, (units.get(brandId) ?? new Set()).add(unit));
  campaigns.forEach((c) => add(c.brandId, c.businessUnitId));
  accounts.forEach((a) => a.brandIds.forEach((brandId) => add(brandId, a.businessUnitId)));
  return units;
}

export function brandInScope(brandId: string, scope: AutomationScope, units: BrandUnits): boolean {
  if (scope.brandId && brandId !== scope.brandId) return false;
  return !scope.businessUnitId || Boolean(units.get(brandId)?.has(scope.businessUnitId));
}

export function leadInScope(lead: Lead, scope: AutomationScope): boolean {
  return (
    (!scope.brandId || lead.brandId === scope.brandId) &&
    (!scope.businessUnitId || lead.businessUnitId === scope.businessUnitId) &&
    (!scope.regionId || lead.regionId === scope.regionId)
  );
}

export function ruleInScope(
  rule: RoutingRule,
  scope: AutomationScope,
  units: BrandUnits,
  leads: readonly Lead[],
): boolean {
  if (!brandInScope(rule.brandId, scope, units)) return false;
  if (!scope.regionId || rule.territories.length === 0) return true;
  return leads.some((l) => l.regionId === scope.regionId && rule.territories.includes(l.territory));
}

/* ------------------------------------------------------------------ */
/* AUTO-002 Who the funnel holds                                       */
/* ------------------------------------------------------------------ */

/**
 * AUTO-002. The model a brand's lifecycle funnel runs on. On a pack that sells through
 * retailers, a mixed brand's accounts are trade accounts, so its funnel is B2C: lead
 * routing, the MQL SLA and velocity are for brands whose accounts are prospects.
 */
export function funnelModelOf(brandId: string, edb: EnterpriseDB = getEnterpriseDB()): BusinessModel {
  const model = businessModelOf(brandId, edb);
  return edb.tradeAccounts && model === 'mixed' ? 'B2C' : model;
}

/**
 * AUTO-002. Whether a person belongs in the lifecycle funnel. A retailer buyer holds an
 * account-contact row on a trade account: they stay on the trade-account pages, and do
 * not reach a consumer list or a consumer send, even when they also buy a product.
 */
export function inFunnel(
  personId: string,
  relationships: readonly Pick<BrandRelationship, 'individualId' | 'kind'>[],
  edb: Pick<EnterpriseDB, 'tradeAccounts'> = getEnterpriseDB(),
): boolean {
  return !edb.tradeAccounts || !relationships.some((r) => r.individualId === personId && r.kind === 'account-contact');
}

export function personInScope(
  person: Individual,
  relationships: readonly BrandRelationship[],
  scope: AutomationScope,
  units: BrandUnits,
): boolean {
  if (person.anonymised) return false;
  if (scope.regionId && person.regionId !== scope.regionId) return false;
  if (!scope.brandId && !scope.businessUnitId) return true;
  return relationships.some((r) => r.individualId === person.id && brandInScope(r.brandId, scope, units));
}

export interface ContactView {
  email: string;
  phone: string;
  masked: boolean;
  /** Masked fields are left out, so a search cannot find them. */
  searchText: string;
}

/** FR-X4.04. Everything the page shows, searches or exports comes through here. */
export function contactView(person: Pick<Individual, 'name' | 'email' | 'phone'>, role: AppRole): ContactView {
  if (canSeePii(role)) {
    return {
      email: person.email,
      phone: person.phone,
      masked: false,
      searchText: `${person.name} ${person.email} ${person.phone}`,
    };
  }
  return { email: maskEmail(person.email), phone: maskPhone(person.phone), masked: true, searchText: person.name };
}

/* ------------------------------------------------------------------ */
/* FR-7.2.01 Trigger library                                           */
/* ------------------------------------------------------------------ */

const B2C_FAMILIES: readonly TriggerFamily[] = ['Lifecycle', 'Subscription', 'Win-back'];
const B2B_FAMILIES: readonly TriggerFamily[] = ['MQL routing'];

/** Scenario coverage: B2C gets lifecycle, subscription and win-back, B2B gets MQL routing. */
export function triggerFamiliesFor(model: BusinessModel): TriggerFamily[] {
  return [...(showsHouseholds(model) ? B2C_FAMILIES : []), ...(showsAccounts(model) ? B2B_FAMILIES : [])];
}

export function triggerTypesFor(model: BusinessModel, edb: Pick<EnterpriseDB, 'tradeAccounts'> = getEnterpriseDB()): TriggerType[] {
  /* AUTO-001: the consumer lifecycle offers its own five events and nothing else. */
  if (runsConsumerLifecycle(edb)) return TRIGGER_TYPES.filter((t) => t.consumer);
  const families = triggerFamiliesFor(model);
  return TRIGGER_TYPES.filter((t) => !t.consumer && families.includes(t.family));
}

export function triggerTypeOf(typeId: string): TriggerType | undefined {
  return TRIGGER_TYPES.find((t) => t.id === typeId);
}

/** The feeds an event can arrive on. */
export function eventSourceOptions(connectors: readonly Connector[]): Connector[] {
  return connectors.filter((c) => c.enabled && c.feedsCdp);
}

export type TriggerDraft = Omit<Trigger, 'id'>;

export function emptyTriggerDraft(brandId = ''): TriggerDraft {
  return {
    name: '',
    brandId,
    productId: '',
    personaId: '',
    typeId: '',
    eventSource: '',
    channel: 'email',
    message: '',
    status: 'Active',
  };
}

export function validateTriggerDraft(
  draft: TriggerDraft,
  model: BusinessModel | null,
  connectors: readonly Connector[],
): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.name.trim()) errors.name = 'Name the trigger.';
  /* AUTO-005: said beside each empty field, in the words the fix list asks for. */
  if (!draft.brandId) errors.brandId = 'Choose a brand.';
  if (!draft.personaId) errors.personaId = 'Choose a persona.';
  if (!draft.message.trim()) errors.message = 'Name the message this trigger sends.';
  if (!draft.typeId) errors.typeId = 'Choose the trigger type.';
  else if (model && !triggerTypesFor(model).some((t) => t.id === draft.typeId)) {
    errors.typeId = `This trigger type does not apply to a ${model} brand.`;
  }
  if (!draft.eventSource.trim()) {
    errors.eventSource = 'Choose an event source. A trigger with no event source cannot be saved.';
  } else if (!eventSourceOptions(connectors).some((c) => c.id === draft.eventSource)) {
    errors.eventSource = 'This event source is not available. Choose another.';
  }
  return errors;
}

export interface TriggerContext {
  individuals: readonly Individual[];
  relationships: readonly BrandRelationship[];
  consent: readonly ConsentRecord[];
  notices: readonly ConsentNotice[];
  leads: readonly Pick<Lead, 'individualId' | 'productId'>[];
  pack: DemoPackId;
}

/**
 * The personas a trigger can target on a brand, read through M2.2's `personaOf`
 * so a trigger and the customer profile always agree. A contact counts only
 * when a buying role gave them a persona; a consumer's may be a suggestion.
 */
export function personaIdsFor(
  brandId: string,
  typeId: string,
  ctx: Pick<TriggerContext, 'relationships' | 'pack'>,
): string[] {
  const kinds = triggerTypeOf(typeId)?.kinds;
  const ids = ctx.relationships
    .filter((r) => r.brandId === brandId && (!kinds || kinds.includes(r.kind)))
    .filter((r) => r.kind !== 'account-contact' || r.personaId)
    .map((r) => personaOf(r, ctx.pack).personaId)
    /* AUTO-003: never another brand's persona. */
    .filter((id) => personaServesBrand(id, brandId, ctx.pack));
  return [...new Set(ids)];
}

/** Everyone the trigger's event, brand, persona and product select. */
export function matchTriggerPeople(
  trigger: Pick<Trigger, 'brandId' | 'productId' | 'personaId' | 'typeId'>,
  ctx: TriggerContext,
  regionId?: string,
): Individual[] {
  const type = triggerTypeOf(trigger.typeId);
  if (!type) return [];
  const matched = new Map<string, Individual>();
  for (const relationship of ctx.relationships) {
    if (relationship.brandId !== trigger.brandId || !type.kinds.includes(relationship.kind)) continue;
    if (personaOf(relationship, ctx.pack).personaId !== trigger.personaId) continue;
    const person = ctx.individuals.find((p) => p.id === relationship.individualId);
    if (!person || person.anonymised) continue;
    if (!inFunnel(person.id, ctx.relationships, getEnterpriseDB(ctx.pack))) continue;
    if (type.stage && person.lifecycleStage !== type.stage) continue;
    if (regionId && person.regionId !== regionId) continue;
    if (trigger.productId) {
      const leadProduct = ctx.leads.find((l) => l.individualId === person.id)?.productId;
      if (relationship.productId !== trigger.productId && leadProduct !== trigger.productId) continue;
    }
    matched.set(person.id, person);
  }
  return [...matched.values()];
}

export interface TriggerPreview {
  matched: number;
  receive: number;
  skipped: number;
  /** Why people were skipped, most common first. */
  reasons: { reason: string; count: number }[];
}

/** How many of the matching people pass the consent rule and how many do not. */
export function previewTrigger(
  trigger: Pick<Trigger, 'brandId' | 'productId' | 'personaId' | 'typeId' | 'channel'>,
  ctx: TriggerContext,
  regionId?: string,
): TriggerPreview {
  const people = matchTriggerPeople(trigger, ctx, regionId);
  const { allowed, removed } = filterByConsent(
    people,
    trigger.brandId,
    trigger.channel,
    ctx.consent,
    ctx.notices,
    ctx.relationships,
  );
  const counts = new Map<string, number>();
  removed.forEach((r) => counts.set(r.reason, (counts.get(r.reason) ?? 0) + 1));
  return {
    matched: people.length,
    receive: allowed.length,
    skipped: removed.length,
    reasons: [...counts].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
  };
}

export function runBlockers(trigger: Trigger, connectors: readonly Connector[]): string[] {
  const blockers: string[] = [];
  if (trigger.status !== 'Active') blockers.push('This trigger is paused.');
  const source = connectors.find((c) => c.id === trigger.eventSource);
  if (!source) blockers.push('Its event source no longer exists.');
  else if (source.status === 'Failed') blockers.push(`${source.name} has failed, so no events are arriving.`);
  else if (!source.enabled) blockers.push(`${source.name} is switched off.`);
  return blockers;
}

/** The two rows a simulated run writes: its own, and the consent gate's. */
export function simulateTriggerRun(
  trigger: Trigger,
  ctx: TriggerContext,
  at: string,
  regionId?: string,
): {
  preview: TriggerPreview;
  run: Omit<TriggerRun, 'id'>;
  enforcement: Omit<EnforcementLogEntry, 'id'>;
} {
  const preview = previewTrigger(trigger, ctx, regionId);
  return {
    preview,
    run: {
      triggerId: trigger.id,
      brandId: trigger.brandId,
      channel: trigger.channel,
      at,
      matched: preview.matched,
      received: preview.receive,
      skipped: preview.skipped,
    },
    enforcement: {
      gate: 'Lifecycle message',
      at,
      brandId: trigger.brandId,
      channel: trigger.channel,
      subject: trigger.name,
      checked: preview.matched,
      removed: preview.skipped,
    },
  };
}

/* ------------------------------------------------------------------ */
/* FR-7.2.02 Lead routing                                              */
/* ------------------------------------------------------------------ */

export function ruleMatches(rule: RoutingRule, lead: Lead): boolean {
  return (
    rule.brandId === lead.brandId &&
    (!rule.productId || rule.productId === lead.productId) &&
    (rule.territories.length === 0 || rule.territories.includes(lead.territory)) &&
    (!rule.accountId || rule.accountId === lead.accountId) &&
    lead.score >= rule.minScore &&
    lead.score <= rule.maxScore
  );
}

/** The enabled rule that takes a lead: the lowest priority number that matches. */
export function routeLead(lead: Lead, rules: readonly RoutingRule[]): RoutingRule | undefined {
  return rules
    .filter((r) => r.enabled && ruleMatches(r, lead))
    .sort((a, b) => a.priority - b.priority)[0];
}

/** A lead routes when it becomes an MQL, so the window reads that date. */
export function inRoutingWindow(lead: Pick<Lead, 'mqlAt'>, nowMs: number): boolean {
  if (!lead.mqlAt) return false;
  const at = Date.parse(lead.mqlAt);
  return at <= nowMs && at > nowMs - ROUTING_WINDOW_DAYS * DAY_MS;
}

/** On the rule's own criteria, whichever rule actually took the lead. */
export function wouldHaveRouted(rule: RoutingRule, leads: readonly Lead[], nowMs: number): number {
  return leads.filter((l) => inRoutingWindow(l, nowMs) && ruleMatches(rule, l)).length;
}

export interface RuleOverlap {
  territories: string[];
  scoreFrom: number;
  scoreTo: number;
}

/** Null when one lead could never match both on a shared territory. */
export function territoryOverlap(a: RoutingRule, b: RoutingRule): RuleOverlap | null {
  if (a.id === b.id || a.brandId !== b.brandId || !a.enabled || !b.enabled) return null;
  if (a.productId && b.productId && a.productId !== b.productId) return null;
  if (a.accountId && b.accountId && a.accountId !== b.accountId) return null;
  const territories = a.territories.filter((t) => b.territories.includes(t));
  const scoreFrom = Math.max(a.minScore, b.minScore);
  const scoreTo = Math.min(a.maxScore, b.maxScore);
  return territories.length === 0 || scoreFrom > scoreTo ? null : { territories, scoreFrom, scoreTo };
}

export interface RuleConflict extends RuleOverlap {
  id: string;
  /** Lowest priority number first: this one takes the shared leads. */
  ruleIds: [string, string];
  sharedLeads: number;
}

export function ruleConflicts(rules: readonly RoutingRule[], leads: readonly Lead[], nowMs: number): RuleConflict[] {
  const conflicts: RuleConflict[] = [];
  rules.forEach((a, index) => {
    rules.slice(index + 1).forEach((b) => {
      const overlap = territoryOverlap(a, b);
      if (!overlap) return;
      const [first, second] = a.priority <= b.priority ? [a, b] : [b, a];
      conflicts.push({
        ...overlap,
        id: `${first.id}|${second.id}`,
        ruleIds: [first.id, second.id],
        sharedLeads: leads.filter((l) => inRoutingWindow(l, nowMs) && ruleMatches(a, l) && ruleMatches(b, l)).length,
      });
    });
  });
  return conflicts;
}

export interface RuleDraft {
  name: string;
  brandId: string;
  productId: string;
  territories: string[];
  accountId: string;
  minScore: string;
  maxScore: string;
  priority: string;
  enabled: boolean;
}

export function emptyRuleDraft(brandId = '', priority = 1): RuleDraft {
  return {
    name: '',
    brandId,
    productId: '',
    territories: [],
    accountId: '',
    minScore: String(MQL_SCORE_THRESHOLD),
    maxScore: '100',
    priority: String(priority),
    enabled: true,
  };
}

export function draftFromRule(rule: RoutingRule): RuleDraft {
  return {
    ...rule,
    minScore: String(rule.minScore),
    maxScore: String(rule.maxScore),
    priority: String(rule.priority),
  };
}

const isScore = (value: string): boolean => {
  const n = Number(value);
  return value.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= 100;
};

export function validateRuleDraft(draft: RuleDraft): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.name.trim()) errors.name = 'Name the rule.';
  if (!draft.brandId) errors.brandId = 'Choose the brand.';
  if (draft.territories.length === 0 && !draft.accountId) {
    errors.territories = 'Choose at least one territory, or an account.';
  }
  if (!isScore(draft.minScore)) errors.minScore = 'Enter a whole score from 0 to 100.';
  if (!isScore(draft.maxScore)) errors.maxScore = 'Enter a whole score from 0 to 100.';
  else if (isScore(draft.minScore) && Number(draft.minScore) > Number(draft.maxScore)) {
    errors.maxScore = 'The highest score cannot be below the lowest.';
  }
  const priority = Number(draft.priority);
  if (!Number.isInteger(priority) || priority < 1) errors.priority = 'Enter a whole number from 1.';
  return errors;
}

export function ruleFromDraft(draft: RuleDraft, id: string, ownerStakeholderId: string): RoutingRule {
  return {
    id,
    name: draft.name.trim(),
    brandId: draft.brandId,
    productId: draft.productId,
    territories: draft.territories,
    accountId: draft.accountId,
    minScore: Number(draft.minScore),
    maxScore: Number(draft.maxScore),
    priority: Number(draft.priority),
    ownerStakeholderId,
    enabled: draft.enabled,
  };
}

/** Sorted, for the rule form's choices. */
export function territoriesOf(leads: readonly Lead[], brandId: string): string[] {
  const found = new Set(leads.filter((l) => l.brandId === brandId).map((l) => l.territory));
  return [...found].sort((a, b) => a.localeCompare(b, DEFAULT_LOCALE));
}

/* ------------------------------------------------------------------ */
/* FR-7.2.03 SLA tracking                                              */
/* ------------------------------------------------------------------ */

export type SlaState = 'Not routed' | 'Inside target' | 'Breached' | 'Answered' | 'Answered late';

export interface SlaStatus {
  state: SlaState;
  /** False once a response stops the timer. */
  running: boolean;
  elapsedMs: number;
  /** Negative once past the target. */
  remainingMs: number;
}

export function slaTargetHours(brandId: string, policies: readonly SlaPolicy[]): number {
  return policies.find((p) => p.brandId === brandId)?.targetHours ?? DEFAULT_SLA_HOURS;
}

/** The timer runs from routing and stops at a response, whatever the clock does next. */
export function slaStatus(
  lead: Pick<Lead, 'routedAt' | 'respondedAt'>,
  targetHours: number,
  nowMs: number,
): SlaStatus {
  const targetMs = targetHours * HOUR_MS;
  if (!lead.routedAt) return { state: 'Not routed', running: false, elapsedMs: 0, remainingMs: targetMs };
  const end = lead.respondedAt ? Date.parse(lead.respondedAt) : nowMs;
  const elapsedMs = Math.max(0, end - Date.parse(lead.routedAt));
  const late = elapsedMs > targetMs;
  const remainingMs = targetMs - elapsedMs;
  if (lead.respondedAt) {
    return { state: late ? 'Answered late' : 'Answered', running: false, elapsedMs, remainingMs };
  }
  return { state: late ? 'Breached' : 'Inside target', running: true, elapsedMs, remainingMs };
}

export interface SlaRow {
  id: string;
  lead: Lead;
  person: Individual;
  targetHours: number;
  status: SlaStatus;
}

const SLA_ORDER: readonly SlaState[] = ['Breached', 'Not routed', 'Inside target', 'Answered late', 'Answered'];

/** Each current MQL and its timer, breaches first. */
export function slaRows(
  leads: readonly Lead[],
  individuals: readonly Individual[],
  policies: readonly SlaPolicy[],
  nowMs: number,
): SlaRow[] {
  const rows: SlaRow[] = [];
  for (const lead of leads) {
    const person = individuals.find((p) => p.id === lead.individualId);
    if (!person || person.anonymised || person.lifecycleStage !== 'MQL') continue;
    const targetHours = slaTargetHours(lead.brandId, policies);
    rows.push({ id: lead.id, lead, person, targetHours, status: slaStatus(lead, targetHours, nowMs) });
  }
  return rows.sort((a, b) => SLA_ORDER.indexOf(a.status.state) - SLA_ORDER.indexOf(b.status.state));
}

export type SlaRecipient = 'owner' | 'manager';

/** The routing stamp is in the id, so a lead routed again gets a fresh timer's alert. */
export function slaAlertId(lead: Pick<Lead, 'id' | 'routedAt'>, recipient: SlaRecipient): string {
  return `NTF-SLA-${lead.id}-${Date.parse(lead.routedAt ?? '')}-${recipient}`;
}

/**
 * FR-7.2.03. Two alerts per breach, one to the sales owner and one to the
 * manager, however many renders or reloads see it. Same shape as
 * `connectorAlertsDue`: the id is the idempotency key.
 */
export function slaAlertsDue(
  rows: readonly SlaRow[],
  notifications: readonly Pick<Notification, 'id'>[],
  managerStakeholderId: string,
): Notification[] {
  const sent = new Set(notifications.map((n) => n.id));
  const due: Notification[] = [];
  for (const { lead, person, targetHours, status } of rows) {
    if (status.state !== 'Breached' || !lead.routedAt) continue;
    const at = new Date(Date.parse(lead.routedAt) + targetHours * HOUR_MS).toISOString();
    const recipients: [SlaRecipient, string][] = [
      ['owner', lead.ownerStakeholderId],
      ['manager', managerStakeholderId],
    ];
    for (const [recipient, stakeholderId] of recipients) {
      const id = slaAlertId(lead, recipient);
      if (!stakeholderId || sent.has(id)) continue;
      due.push({
        id,
        recipientStakeholderId: stakeholderId,
        notifKind: 'sla-breach',
        subjectEntity: 'LifecycleStage',
        subjectId: lead.id,
        message: `${person.name}: the ${targetHours} hour MQL response target is breached.`,
        read: false,
        at,
        createdAt: at,
        updatedAt: at,
      });
    }
  }
  return due;
}

/** Only a response logged in Salesforce stops the timer, and this one is simulated. */
export function salesforceResponsePatch(at: string): Pick<Lead, 'respondedAt' | 'responseSource'> {
  return { respondedAt: at, responseSource: 'Salesforce (simulated)' };
}

export function crmConnector(connectors: readonly Connector[]): Connector | undefined {
  return connectors.find((c) => c.system === 'Salesforce');
}

export function validateSlaHours(value: string): string | undefined {
  const hours = Number(value);
  if (value.trim() === '' || !Number.isFinite(hours) || hours <= 0 || hours > 168) {
    return 'Enter a target from 1 to 168 hours.';
  }
  return undefined;
}

/* ------------------------------------------------------------------ */
/* FR-7.2.04 Lifecycle stages                                          */
/* ------------------------------------------------------------------ */

export const STAGE_REASON_CODES = [
  'Sales rejected',
  'Data correction',
  'Contract ended',
  'No budget this year',
  'Re-engagement reset',
] as const;

/** A consumer skips the sales stages. */
const CONSUMER_PATH: readonly LifecycleStageName[] = ['Subscriber', 'Customer', 'Advocate'];

export function stagePath(isContact: boolean): readonly LifecycleStageName[] {
  return isContact ? LIFECYCLE_STAGES : CONSUMER_PATH;
}

export function isBackwardMove(from: LifecycleStageName, to: LifecycleStageName): boolean {
  return LIFECYCLE_STAGES.indexOf(to) < LIFECYCLE_STAGES.indexOf(from);
}

/** The next stage on the path, then every earlier one. */
export function stageTargets(from: LifecycleStageName, isContact: boolean): LifecycleStageName[] {
  const path = stagePath(isContact);
  const next = path[path.indexOf(from) + 1];
  return [...(next ? [next] : []), ...path.filter((stage) => isBackwardMove(from, stage))];
}

export interface StageMove {
  from: LifecycleStageName;
  to: LifecycleStageName | '';
  reasonCode: string;
  isContact: boolean;
  /** Null for a person with no lead. */
  score: number | null;
  responded: boolean;
}

/** FR-7.2.04. The rules a move must follow, reported next to the field. */
export function validateStageMove(move: StageMove): DraftErrors {
  const { from, to, reasonCode, isContact, score, responded } = move;
  if (!to) return { to: 'Choose the new stage.' };
  if (to === from) return { to: 'The contact is already at this stage.' };
  if (!stageTargets(from, isContact).includes(to)) {
    return { to: `A move forward goes one stage at a time, so ${to} cannot follow ${from}.` };
  }
  if (isBackwardMove(from, to)) {
    return reasonCode ? {} : { reasonCode: 'A stage cannot move backward without a reason code.' };
  }
  if (to === 'MQL' && (score ?? 0) < MQL_SCORE_THRESHOLD) {
    return { to: `A lead needs a score of ${MQL_SCORE_THRESHOLD} to become an MQL. This one has ${score ?? 0}.` };
  }
  if (to === 'SQL' && !responded) {
    return { to: 'An MQL needs a logged sales response before it can become an SQL.' };
  }
  return {};
}

/** What a move writes. A person reaching MQL is routed, which starts a fresh timer. */
export function planStageMove(
  input: {
    person: Pick<Individual, 'id' | 'lifecycleStage'>;
    to: LifecycleStageName;
    reasonCode: string;
    actorStakeholderId: string;
    lead?: Lead;
    rules: readonly RoutingRule[];
  },
  at: string,
): { log: Omit<StageChange, 'id'>; leadPatch: Partial<Lead> | null } {
  const { person, to, reasonCode, actorStakeholderId, lead, rules } = input;
  const backward = isBackwardMove(person.lifecycleStage, to);
  const log: Omit<StageChange, 'id'> = {
    individualId: person.id,
    from: person.lifecycleStage,
    to,
    at,
    reasonCode: backward ? reasonCode : '',
    actorStakeholderId,
    origin: 'Stage change',
  };
  if (!lead || to !== 'MQL') return { log, leadPatch: null };
  const rule = routeLead(lead, rules);
  return {
    log,
    leadPatch: {
      mqlAt: at,
      routedAt: rule ? at : null,
      respondedAt: null,
      responseSource: '',
      ruleId: rule?.id ?? '',
      ownerStakeholderId: rule?.ownerStakeholderId ?? '',
    },
  };
}

/** Oldest first. */
export function stageHistoryOf(individualId: string, log: readonly StageChange[]): StageChange[] {
  return log
    .filter((row) => row.individualId === individualId)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/* ------------------------------------------------------------------ */
/* FR-7.2.05 Velocity                                                  */
/* ------------------------------------------------------------------ */

export const VELOCITY_INTERVALS = [
  { id: 'entryToMql', label: 'Entry to MQL', to: 'MQL' },
  { id: 'mqlToOpportunity', label: 'MQL to opportunity', from: 'MQL', to: 'SQL' },
  { id: 'opportunityToClose', label: 'Opportunity to close', from: 'SQL', to: 'Customer' },
] as const satisfies readonly { id: string; label: string; from?: LifecycleStageName; to: LifecycleStageName }[];

export type VelocityIntervalId = (typeof VELOCITY_INTERVALS)[number]['id'];

export const VELOCITY_DIMENSIONS = [
  { id: 'source', label: 'Lead source' },
  { id: 'size', label: 'Company size' },
  { id: 'tier', label: 'Account tier' },
  { id: 'region', label: 'Region' },
] as const;

export type VelocityDimension = (typeof VELOCITY_DIMENSIONS)[number]['id'];

export function segmentOf(
  lead: Pick<Lead, 'accountId' | 'regionId' | 'source'>,
  dimension: VelocityDimension,
  accounts: readonly Pick<Account, 'id' | 'tier' | 'employees'>[],
  regions: readonly { id: string; name: string }[],
): string {
  if (dimension === 'source') return lead.source;
  if (dimension === 'region') return regions.find((r) => r.id === lead.regionId)?.name ?? lead.regionId;
  const account = accounts.find((a) => a.id === lead.accountId);
  if (!account) return 'Unknown';
  return dimension === 'tier' ? account.tier : sizeBand(account.employees);
}

/** Days for each interval a person has finished, from their stage history. */
export function personIntervals(history: readonly StageChange[]): Partial<Record<VelocityIntervalId, number>> {
  const entry = history[0];
  const reached = (stage: LifecycleStageName): number | undefined => {
    const row = history.find((r) => r.to === stage);
    return row ? Date.parse(row.at) : undefined;
  };
  const intervals: Partial<Record<VelocityIntervalId, number>> = {};
  if (!entry) return intervals;
  for (const interval of VELOCITY_INTERVALS) {
    const start = 'from' in interval ? reached(interval.from) : Date.parse(entry.at);
    const end = reached(interval.to);
    if (start !== undefined && end !== undefined && end >= start) intervals[interval.id] = (end - start) / DAY_MS;
  }
  return intervals;
}

export interface VelocityRow {
  id: string;
  segment: string;
  /** People who have reached MQL, so have at least one finished interval. */
  records: number;
  belowMinimum: boolean;
  /** Null shows no average. */
  averages: Record<VelocityIntervalId, number | null>;
  samples: Record<VelocityIntervalId, number>;
}

const mean = (values: readonly number[]): number => values.reduce((sum, v) => sum + v, 0) / values.length;

/** Every lead in `leads` as one row. */
export function velocityTotal(
  id: string,
  leads: readonly Lead[],
  log: readonly StageChange[],
  minimum = MIN_SEGMENT_RECORDS,
): VelocityRow {
  const intervals = leads.map((lead) => personIntervals(stageHistoryOf(lead.individualId, log)));
  const records = intervals.filter((i) => i.entryToMql !== undefined).length;
  const belowMinimum = records < minimum;
  const averages = {} as VelocityRow['averages'];
  const samples = {} as VelocityRow['samples'];
  for (const { id: key } of VELOCITY_INTERVALS) {
    const values = intervals.flatMap((i) => (i[key] === undefined ? [] : [i[key] as number]));
    samples[key] = values.length;
    averages[key] = belowMinimum || values.length < minimum ? null : mean(values);
  }
  return { id, segment: id, records, belowMinimum, averages, samples };
}

/**
 * FR-7.2.05. A segment below the minimum shows no averages at all, and a single
 * interval with too few records stays blank even in a larger segment.
 */
export function velocityBySegment(
  leads: readonly Lead[],
  log: readonly StageChange[],
  segment: (lead: Lead) => string,
  minimum = MIN_SEGMENT_RECORDS,
): VelocityRow[] {
  const groups = new Map<string, Lead[]>();
  leads.forEach((lead) => {
    const key = segment(lead);
    groups.set(key, [...(groups.get(key) ?? []), lead]);
  });
  return [...groups]
    .map(([key, members]) => velocityTotal(key, members, log, minimum))
    .sort((a, b) => a.segment.localeCompare(b.segment, DEFAULT_LOCALE));
}

/* ------------------------------------------------------------------ */
/* KPI tiles                                                           */
/* ------------------------------------------------------------------ */

export const automationTile = (
  fields: Pick<GovernedTileView, 'name' | 'definition' | 'unitLabel' | 'valueText' | 'status' | 'periodLabel'>,
): GovernedTileView => ({
  ...fields,
  trend: null,
  confidence: 'Modelled',
  lastRefreshAt: DEMO_NOW_ISO,
  sourceLabel: 'Seeded data and simulated runs',
  stale: false,
});

export function automationTiles(input: {
  previews: readonly TriggerPreview[];
  leads: readonly Lead[];
  rows: readonly SlaRow[];
  nowMs: number;
  showsLeads: boolean;
}): GovernedTileView[] {
  const { previews, leads, rows, nowMs, showsLeads } = input;
  const matched = previews.reduce((sum, p) => sum + p.matched, 0);
  const receive = previews.reduce((sum, p) => sum + p.receive, 0);
  const consent = automationTile({
    name: 'Consent pass rate',
    definition: 'Of the people matching an active trigger, the share who pass the consent rule and would receive it.',
    unitLabel: 'per individual',
    valueText: matched > 0 ? fmtShare(receive / matched) : 'No matches',
    status: matched > 0 ? 'No target' : 'No data yet',
    periodLabel: 'Current',
  });
  if (!showsLeads) return [consent];

  const breached = rows.filter((r) => r.status.state === 'Breached').length;
  const answered = rows.filter((r) => r.status.state === 'Answered' || r.status.state === 'Answered late');
  const onTime = answered.filter((r) => r.status.state === 'Answered').length;
  return [
    consent,
    automationTile({
      name: 'Leads routed',
      definition: 'Leads that became an MQL and were routed to a sales owner in the last 30 days.',
      unitLabel: 'per lead',
      valueText: String(leads.filter((l) => l.routedAt && inRoutingWindow(l, nowMs)).length),
      status: 'No target',
      periodLabel: `Last ${ROUTING_WINDOW_DAYS} days`,
    }),
    automationTile({
      name: 'Open SLA breaches',
      definition: 'Current MQLs past their response target with no response logged in Salesforce.',
      unitLabel: 'per lead',
      valueText: String(breached),
      status: breached > 0 ? 'Off track' : 'On track',
      periodLabel: 'Current',
    }),
    automationTile({
      name: 'MQLs answered in target',
      definition: 'Of the current MQLs with a logged response, the share answered inside the target.',
      unitLabel: 'per lead',
      valueText: answered.length > 0 ? fmtShare(onTime / answered.length) : 'No responses',
      status: answered.length > 0 ? 'No target' : 'No data yet',
      periodLabel: 'Current',
    }),
  ];
}

export function velocityTiles(total: VelocityRow, periodLabel: string): GovernedTileView[] {
  return VELOCITY_INTERVALS.map((interval) => {
    const average = total.averages[interval.id];
    return automationTile({
      name: interval.label,
      definition: `Average days for this step across the ${total.samples[interval.id]} records in scope, read from stage history. Fewer than ${MIN_SEGMENT_RECORDS} records shows no average.`,
      unitLabel: 'per lead',
      valueText: average === null ? 'No average' : fmtDays(average),
      status: average === null ? 'No data yet' : 'No target',
      periodLabel,
    });
  });
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

const LEAD_SOURCES = ['Web form', 'Webinar', 'Event badge scan', 'Paid search'];
/** FR-7.2.05: seeded on too few leads to average, so the minimum has a case. */
const SMALL_LEAD_SOURCE = 'Partner referral';
const TIER_PACE: Record<string, number> = { 'Tier 1': 0.7, 'Tier 2': 1, 'Tier 3': 1.4 };
const SEEDED_TYPES_B2C = ['sign-up', 'trial-start', 'purchase', 'renewal-due', 'inactivity'];
const SEEDED_TYPES_B2B = ['mql-reached', 'score-threshold', 'demo-request'];
/** AUTO-001. The consumer lifecycle's seeded events, one trigger each per brand where they apply. */
const SEEDED_TYPES_CONSUMER = ['loyalty-sign-up', 'first-purchase', 'refill-due', 'lapsed-60', 'sample-request'];

const idOf = (prefix: string, n: number, width = 3): string => `${prefix}-${String(n).padStart(width, '0')}`;
const iso = (ms: number): string => new Date(ms).toISOString();
const between = (key: string, low: number, high: number): number => low + stableFraction(key) * (high - low);

function headquartersOf(account: Account): string {
  const site = account.sites.find((s) => s.kind === 'Headquarters') ?? account.sites[0];
  return site?.country ?? account.regionId;
}

interface LeadTimeline {
  enteredMs: number;
  mqlMs: number | null;
  sqlMs: number | null;
  customerMs: number | null;
}

/** Counts back from the last move, so nothing lands after the demo clock. */
function timelineFor(key: string, stage: LifecycleStageName, tier: string, mqlMs?: number): LeadTimeline {
  const pace = TIER_PACE[tier] ?? 1;
  const toMql = between(`${key}-a`, 10, 40) * pace * DAY_MS;
  const toSql = between(`${key}-b`, 5, 20) * pace * DAY_MS;
  const toClose = between(`${key}-c`, 20, 60) * pace * DAY_MS;
  if (stage === 'Lead') {
    return { enteredMs: DEMO_NOW_MS - between(`${key}-l`, 2, 40) * DAY_MS, mqlMs: null, sqlMs: null, customerMs: null };
  }
  if (stage === 'MQL') {
    const mql = mqlMs ?? DEMO_NOW_MS - between(`${key}-m`, 3, 25) * DAY_MS;
    return { enteredMs: mql - toMql, mqlMs: mql, sqlMs: null, customerMs: null };
  }
  if (stage === 'SQL') {
    const sql = DEMO_NOW_MS - between(`${key}-s`, 1, 45) * DAY_MS;
    return { enteredMs: sql - toSql - toMql, mqlMs: sql - toSql, sqlMs: sql, customerMs: null };
  }
  const customer = DEMO_NOW_MS - between(`${key}-w`, 3, 200) * DAY_MS;
  const sql = customer - toClose;
  return { enteredMs: sql - toSql - toMql, mqlMs: sql - toSql, sqlMs: sql, customerMs: customer };
}

function buildRules(db: SeedDB, leads: readonly Lead[], accounts: readonly Account[], ownerId: string, nowMs: number): RoutingRule[] {
  const rules: RoutingRule[] = [];
  const add = (fields: Pick<RoutingRule, 'name' | 'brandId'> & Partial<RoutingRule>): void => {
    const n = rules.length + 1;
    rules.push({
      id: idOf('RTE', n),
      productId: '',
      territories: [],
      accountId: '',
      minScore: MQL_SCORE_THRESHOLD,
      maxScore: 100,
      priority: n,
      ownerStakeholderId: ownerId,
      enabled: true,
      ...fields,
    });
  };

  const brands = db.brands.filter((b) => leads.some((l) => l.brandId === b.id));
  for (const brand of brands) {
    const own = leads.filter((l) => l.brandId === brand.id);
    const top = accounts
      .filter((a) => own.some((l) => l.accountId === a.id))
      .sort((a, b) => b.fitScore - a.fitScore)[0];
    if (top) add({ name: `Named account: ${top.name}`, brandId: brand.id, accountId: top.id, minScore: 0 });
    for (const region of db.regions) {
      const territories = [...new Set(own.filter((l) => l.regionId === region.id).map((l) => l.territory))];
      if (territories.length > 0) add({ name: `${brand.name} ${region.name}`, brandId: brand.id, territories });
    }
  }

  /* FR-7.2.02: the seeded overlap. It sits behind its regional rule, so the
     shared leads never reach it, which is what the warning is for. */
  const biggest = [...brands].sort(
    (a, b) => leads.filter((l) => l.brandId === b.id).length - leads.filter((l) => l.brandId === a.id).length,
  )[0];
  const high = leads.filter((l) => l.brandId === biggest?.id && l.score >= 75 && inRoutingWindow(l, nowMs));
  const counts = new Map<string, number>();
  high.forEach((l) => counts.set(l.territory, (counts.get(l.territory) ?? 0) + 1));
  const [territory] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (biggest && territory) {
    add({ name: `${biggest.name} ${territory} high score`, brandId: biggest.id, territories: [territory], minScore: 75 });
  }
  return rules;
}

function buildLeads(db: SeedDB, edb: EnterpriseDB, customer: CustomerDataSeed, accounts: readonly Account[]) {
  const ownerId = db.stakeholders.find((s) => s.role === SALES_OWNER_ROLE)?.id ?? '';
  /* AUTO-002: a trade account's contacts are retailer buyers, not leads. */
  const contacts = edb.tradeAccounts ? [] : customer.relationships.filter((r) => r.kind === 'account-contact');
  const stageOf = (r: BrandRelationship): LifecycleStageName | undefined =>
    customer.individuals.find((p) => p.id === r.individualId)?.lifecycleStage;

  /* FR-7.2.03: the three demo timers sit on one brand, so one scope shows them all. */
  const mqls = contacts.filter((r) => stageOf(r) === 'MQL');
  const mqlBrand = [...new Set(mqls.map((r) => r.brandId))].sort(
    (a, b) => mqls.filter((r) => r.brandId === b).length - mqls.filter((r) => r.brandId === a).length,
  )[0];
  const [breached, inside, answered] = mqls.filter((r) => r.brandId === mqlBrand);
  const demoMql = new Map<string | undefined, number>([
    [breached?.id, DEMO_NOW_MS - 31 * HOUR_MS],
    [inside?.id, DEMO_NOW_MS - 5 * HOUR_MS],
    [answered?.id, DEMO_NOW_MS - 50 * HOUR_MS],
  ]);

  const smallSource = new Set(
    [
      ...contacts.filter((r) => stageOf(r) !== 'Lead').slice(-(MIN_SEGMENT_RECORDS - 1)),
      ...contacts.filter((r) => stageOf(r) === 'Lead').slice(-1),
    ].map((r) => r.id),
  );

  const timelines = new Map<string, LeadTimeline>();
  const leads: Lead[] = [];
  contacts.forEach((relationship, index) => {
    const account = accounts.find((a) => a.id === relationship.accountId);
    const stage = stageOf(relationship);
    if (!account || !stage) return;
    const id = idOf('LEAD', index + 1);
    const timeline = timelineFor(id, stage, account.tier, demoMql.get(relationship.id));
    const products = edb.products.filter((p) => p.brandId === relationship.brandId);
    timelines.set(id, timeline);
    leads.push({
      id,
      individualId: relationship.individualId,
      relationshipId: relationship.id,
      accountId: account.id,
      brandId: relationship.brandId,
      businessUnitId: account.businessUnitId,
      regionId: account.regionId,
      productId: products[Math.floor(stableFraction(`${id}-p`) * products.length)]?.id ?? '',
      territory: headquartersOf(account),
      score: Math.floor(stage === 'Lead' ? between(`${id}-score`, 35, 75) : between(`${id}-score`, 60, 99)),
      source: smallSource.has(relationship.id) ? SMALL_LEAD_SOURCE : LEAD_SOURCES[index % LEAD_SOURCES.length],
      mqlAt: timeline.mqlMs === null ? null : iso(timeline.mqlMs),
      routedAt: null,
      respondedAt: null,
      responseSource: '',
      ruleId: '',
      ownerStakeholderId: '',
    });
  });

  const rules = buildRules(db, leads, accounts, ownerId, DEMO_NOW_MS);
  const routed = leads.map((lead) => {
    const mqlMs = timelines.get(lead.id)?.mqlMs;
    const rule = routeLead(lead, rules);
    if (mqlMs == null || !rule) return lead;
    const routedMs = mqlMs + 15 * 60_000;
    const open = lead.relationshipId === breached?.id || lead.relationshipId === inside?.id;
    return {
      ...lead,
      routedAt: iso(routedMs),
      respondedAt: open ? null : iso(routedMs + between(`${lead.id}-r`, 1, 20) * HOUR_MS),
      responseSource: open ? '' : 'Salesforce',
      ruleId: rule.id,
      ownerStakeholderId: rule.ownerStakeholderId,
    };
  });
  return { leads: routed, rules, timelines };
}

function buildStageLog(
  customer: CustomerDataSeed,
  edb: EnterpriseDB,
  leads: readonly Lead[],
  timelines: ReadonlyMap<string, LeadTimeline>,
): StageChange[] {
  const log: StageChange[] = [];
  const add = (individualId: string, from: LifecycleStageName | null, to: LifecycleStageName, ms: number): void => {
    log.push({
      id: idOf('STG', log.length + 1, 4),
      individualId,
      from,
      to,
      at: iso(ms),
      reasonCode: '',
      actorStakeholderId: '',
      origin: 'Seeded history',
    });
  };

  for (const lead of leads) {
    const timeline = timelines.get(lead.id);
    if (!timeline) continue;
    add(lead.individualId, null, 'Lead', timeline.enteredMs);
    if (timeline.mqlMs !== null) add(lead.individualId, 'Lead', 'MQL', timeline.mqlMs);
    if (timeline.sqlMs !== null) add(lead.individualId, 'MQL', 'SQL', timeline.sqlMs);
    if (timeline.customerMs !== null) add(lead.individualId, 'SQL', 'Customer', timeline.customerMs);
  }

  const contactIds = new Set(leads.map((l) => l.individualId));
  for (const person of customer.individuals) {
    if (contactIds.has(person.id) || !inFunnel(person.id, customer.relationships, edb)) continue;
    const entered = Date.parse(person.firstSeen);
    add(person.id, null, 'Subscriber', entered);
    if (person.lifecycleStage === 'Subscriber') continue;
    const customerMs = Math.min(entered + between(`${person.id}-c`, 10, 50) * DAY_MS, DEMO_NOW_MS - 2 * DAY_MS);
    add(person.id, 'Subscriber', 'Customer', customerMs);
    if (person.lifecycleStage === 'Advocate') {
      const advocateMs = Math.min(customerMs + between(`${person.id}-v`, 30, 120) * DAY_MS, DEMO_NOW_MS - DAY_MS);
      add(person.id, 'Customer', 'Advocate', advocateMs);
    }
  }
  return log;
}

function buildTriggers(db: SeedDB, edb: EnterpriseDB, ctx: TriggerContext, connectors: readonly Connector[]): Trigger[] {
  const triggers: Trigger[] = [];
  for (const brand of db.brands) {
    const model = funnelModelOf(brand.id, edb);
    const consumer = runsConsumerLifecycle(edb);
    /* AUTO-003: a refill reminder only where the brand sells a refill product. */
    const refills = edb.products.filter((p) => p.brandId === brand.id && refillProductIds(edb).includes(p.id));
    const typeIds = consumer
      ? SEEDED_TYPES_CONSUMER.filter((id) => id !== 'refill-due' || refills.length > 0)
      : [
          ...(showsHouseholds(model) ? SEEDED_TYPES_B2C : []),
          ...(showsAccounts(model) ? SEEDED_TYPES_B2B : []),
        ];
    for (const typeId of typeIds) {
      const type = triggerTypeOf(typeId);
      const source = connectors.find((c) => c.system === type?.sourceSystem);
      if (!type || !source) continue;
      const refill = typeId === 'refill-due' ? refills[0]?.id ?? '' : '';
      const sized = personaIdsFor(brand.id, typeId, ctx)
        .map((personaId) => ({
          personaId,
          size: matchTriggerPeople({ brandId: brand.id, productId: '', personaId, typeId }, ctx).length,
        }))
        .sort((a, b) => b.size - a.size)[0];
      if (!sized || sized.size === 0) continue;
      const product = refill
        ? edb.products.find((p) => p.id === refill)
        : edb.products.find(
            (p) =>
              p.brandId === brand.id &&
              typeId === 'renewal-due' &&
              matchTriggerPeople({ brandId: brand.id, productId: p.id, personaId: sized.personaId, typeId }, ctx).length > 0,
          );
      const n = triggers.length + 1;
      triggers.push({
        id: idOf('TRG', n),
        name: `${brand.name}: ${type.name}`,
        brandId: brand.id,
        productId: product?.id ?? '',
        personaId: sized.personaId,
        typeId,
        eventSource: source.id,
        channel: typeId === 'renewal-due' || typeId === 'refill-due' ? 'SMS' : 'email',
        message: type.message,
        status: n % 7 === 0 ? 'Paused' : 'Active',
      });
    }
  }
  return triggers;
}

const cache = new Map<DemoPackId, AutomationSeed>();

export function getAutomationSeed(pack: DemoPackId = activeDemoPackId()): AutomationSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const customer = getCustomerDataSeed(pack);
  const { accounts } = getAccountsSeed(pack);
  const { leads, rules, timelines } = buildLeads(db, edb, customer, accounts);
  const built: AutomationSeed = {
    triggers: buildTriggers(db, edb, { ...customer, leads, pack }, customer.connectors),
    runs: [],
    rules,
    leads,
    slaPolicies: [...new Set(leads.map((l) => l.brandId))].map((brandId) => ({
      id: `SLA-${brandId}`,
      brandId,
      targetHours: DEFAULT_SLA_HOURS,
    })),
    stageLog: buildStageLog(customer, edb, leads, timelines),
    clock: [{ id: 'SIM-CLOCK', advancedHours: 0 }],
  };
  cache.set(pack, built);
  return built;
}

/** Every link in the module's seed. Empty means healthy. */
export function assertAutomationLinks(seed: AutomationSeed, customer: CustomerDataSeed, db: SeedDB): string[] {
  const problems: string[] = [];
  const people = new Set(customer.individuals.map((p) => p.id));
  const brands = new Set(db.brands.map((b) => b.id));
  const connectors = new Set(customer.connectors.map((c) => c.id));
  const rules = new Set(seed.rules.map((r) => r.id));
  for (const lead of seed.leads) {
    if (!people.has(lead.individualId)) problems.push(`${lead.id} -> person`);
    if (!brands.has(lead.brandId)) problems.push(`${lead.id} -> brand`);
    if (lead.ruleId && !rules.has(lead.ruleId)) problems.push(`${lead.id} -> rule`);
  }
  for (const trigger of seed.triggers) {
    if (!brands.has(trigger.brandId)) problems.push(`${trigger.id} -> brand`);
    if (!connectors.has(trigger.eventSource)) problems.push(`${trigger.id} -> event source`);
  }
  for (const row of seed.stageLog) {
    if (!people.has(row.individualId)) problems.push(`${row.id} -> person`);
  }
  return problems;
}
