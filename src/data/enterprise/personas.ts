/**
 * M3.3 Behaviour Analytics and Personas: persona cards, event definitions, the
 * behaviour timeline, drift alerts and lead scoring rules (FR-3.3.01 to 05, SC-06).
 *
 * `PersonaProfile` in `brandMarket.ts` is the shared record and this module owns
 * its writes. Everything here is a pure function, so a test can prove each rule
 * and the page only calls it.
 *
 * Behaviour is always per persona per brand. A persona is defined once, but no
 * figure on this page is ever summed across the brands that use it.
 *
 * Drift is modelled as crossings, not as a state on the persona. A crossing is one
 * unbroken run of weeks beyond the threshold, and the owner's decision is attached
 * to that run. So an acknowledged alert stays quiet for as long as the run lasts,
 * and only a new run, which needs the metric to come back first, can fire again.
 *
 * Nothing here changes how M7.2 scores a lead. `Lead.score` stays as it is. The
 * published rule set is held ready, and `ruleSetApplying` names the one a later
 * wave would apply.
 *
 * Seeded states exist so each acceptance check has something to show:
 *   - a persona with no event data, so its behaviour is typed (FR-3.3.01)
 *   - a draft event that is not in the tracking plan (FR-3.3.02)
 *   - a persona drifting on one of its two brands, with an earlier crossing already
 *     acknowledged, so the re-fire is visible on first load (FR-3.3.04)
 *   - a persona one week beyond its threshold, which must not alert yet (FR-3.3.04)
 *   - a draft rule set with no approval record, which cannot publish (FR-3.3.05)
 *
 * Determinism: `stableFraction` hashes record keys and every date counts back from
 * the demo clock, so a pack always seeds the same records.
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import type { CustomerPersona, SeedDB } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDate } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import type { AppRole } from '@/lib/rbac';
import { ACCOUNT_TIERS, getAccountsSeed, sizeBand, type AccountTier } from './accounts';
import {
  CRM_ADMIN_ROLES,
  MQL_SCORE_THRESHOLD,
  brandInScope,
  getAutomationSeed,
  type AutomationScope,
  type BrandUnits,
  type DraftErrors,
  type Lead,
} from './automation';
import {
  PERSONA_ROLE_TYPES,
  getBrandMarketSeed,
  type PersonaBrandBehaviour,
  type PersonaProfile,
  type PersonaRoleType,
} from './brandMarket';
import { getCustomerDataSeed } from './customerData';
import { personaOf } from './customers';
import type { GovernedTileView } from './scorecard';
import { stableFraction } from './strategy';
import type { MeasureUnit } from './types';

/* ------------------------------------------------------------------ */
/* Collections, roles and constants                                    */
/* ------------------------------------------------------------------ */

export const PERSONA_COLLECTIONS = {
  events: 'personas.events',
  series: 'personas.eventSeries',
  typed: 'personas.typedBehaviour',
  decisions: 'personas.driftDecisions',
  ruleSets: 'personas.scoringRuleSets',
  approvals: 'personas.scoringApprovals',
} as const;

/** Spec role: marketing analyst, who edits events and scoring. */
export const MARKETING_ANALYST_ROLE: AppRole = 'Campaign Manager';

/** Spec role: CRM admin. One list with M7.2, so the two modules cannot disagree. */
export { CRM_ADMIN_ROLES };

/** Shown on screen where it matters, because these spec roles do not exist here. */
export const ROLE_NOTE =
  'Marketing analyst is the Campaign Manager role. CRM admin is the Platform Admin role, and the CMO as in lifecycle automation. Persona owner is the person named on the profile.';

export const canEditEvents = (role: AppRole): boolean => role === MARKETING_ANALYST_ROLE;
export const canEditScoring = (role: AppRole): boolean => role === MARKETING_ANALYST_ROLE;
export const canApproveScoring = (role: AppRole): boolean => CRM_ADMIN_ROLES.includes(role);

/** The persona owner is a person, not a role: the one the profile names. */
export const isPersonaOwner = (profile: Pick<PersonaProfile, 'ownerStakeholderId'>, actorId: string): boolean =>
  actorId !== '' && profile.ownerStakeholderId === actorId;

/** The clock never moves, so someone has to add a week by hand. */
export const canSimulateWeek = (role: AppRole): boolean => canEditEvents(role) || canApproveScoring(role);

export const SERIES_WEEKS = 26;
/** Fixed at the start of a series, so a new week can never redraw an old crossing. */
export const DRIFT_BASELINE_WEEKS = 12;
/** FR-3.3.04. Weeks beyond the threshold, in a row, before an alert fires. */
export const DRIFT_CONFIRM_WEEKS = 2;
/** The window the persona card's computed fields read. */
export const BEHAVIOUR_PERIOD_ID = '4w';
/** The tracking plan event behind `PersonaBrandBehaviour.engagementTrend`. */
export const ENGAGEMENT_EVENT = 'engaged_session';
export const MAX_THRESHOLD_PCT = 100;
export const MAX_SCORE = 100;
export const MIN_POINTS = -50;
export const MAX_POINTS = 100;
export const MAX_HALF_LIFE_DAYS = 365;

const DAY_MS = 86_400_000;

/* Percentages show one decimal place. These figures are held as percents, not fractions. */
export const fmtRate = (percent: number): string => `${percent.toFixed(1)}%`;
export const fmtChange = (percent: number): string => `${percent > 0 ? '+' : ''}${percent.toFixed(1)}%`;
export const fmtCount = (value: number): string => Math.round(value).toLocaleString(DEFAULT_LOCALE);

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const addDays = (iso: string, days: number): string =>
  new Date(Date.parse(iso) + days * DAY_MS).toISOString().slice(0, 10);

/** Weeks end on a Sunday, so a series never holds a part week. */
export function lastFullWeekEnding(today: string = TODAY): string {
  const ms = Date.parse(today);
  return addDays(today, -new Date(ms).getUTCDay());
}

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

export interface TrackingPlanEntry {
  id: string;
  /** The name the event is sent under. Matching is exact, as it is in a pipeline. */
  name: string;
  label: string;
  applies: 'B2B' | 'B2C' | 'both';
  properties: string[];
}

export const EVENT_STATUSES = ['Draft', 'Active'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

/** FR-3.3.02. An active event is also a drift metric, so its threshold has a job. */
export interface EventDefinition {
  id: string;
  personaId: string;
  name: string;
  property: string;
  /** Percent move from the baseline that counts as beyond the threshold. */
  threshold: number;
  status: EventStatus;
}

/** One event's weekly count for one persona on one brand. */
export interface PersonaEventSeries {
  id: string;
  personaId: string;
  brandId: string;
  eventName: string;
  /** Oldest first. Week i ends `firstWeekEnding` plus 7i days. */
  weekly: number[];
  /** ISO date */
  firstWeekEnding: string;
  /** How many weeks at the end of `weekly` were added by the simulate control. */
  simulatedWeeks: number;
}

export const TYPED_FIELDS = [
  { id: 'summary', label: 'Behaviour summary' },
  { id: 'weeklyEvents', label: 'Key events per week' },
  { id: 'topEvent', label: 'Most frequent event' },
  { id: 'change', label: 'Change on the previous 4 weeks' },
] as const;
export type TypedFieldId = (typeof TYPED_FIELDS)[number]['id'];

/** FR-3.3.01. Only ever shown where event data does not exist. */
export interface TypedBehaviour {
  id: string;
  personaId: string;
  brandId: string;
  values: Partial<Record<TypedFieldId, string>>;
  enteredByStakeholderId: string;
  /** ISO date */
  enteredOn: string;
}

export type DriftAction = 'Acknowledged' | 'Review opened';
export const REVIEW_OUTCOMES = ['Definition still holds', 'Persona re-cut needed'] as const;
export type ReviewOutcome = (typeof REVIEW_OUTCOMES)[number];

/** The owner's answer to one crossing. It says nothing about any later crossing. */
export interface DriftDecision {
  id: string;
  /** `DriftCase.id` */
  crossingKey: string;
  personaId: string;
  brandId: string;
  eventName: string;
  action: DriftAction;
  actorStakeholderId: string;
  /** ISO timestamp */
  at: string;
  note: string;
  /** Empty until the review is closed. */
  outcome: ReviewOutcome | '';
  closedAt: string | null;
}

export const PROFILE_ATTRIBUTES = ['Role type', 'Company size', 'Account tier'] as const;
export type ProfileAttribute = (typeof PROFILE_ATTRIBUTES)[number];

export interface BehaviourRule {
  eventName: string;
  points: number;
}

export interface ProfileRule {
  attribute: ProfileAttribute;
  value: string;
  points: number;
}

export type RuleSetStatus = 'Draft' | 'Awaiting approval' | 'Approved' | 'Published' | 'Superseded';

export interface ScoringRules {
  /** Empty means every brand. A brand's own published set wins over this. */
  brandId: string;
  behaviourRules: BehaviourRule[];
  profileRules: ProfileRule[];
  scoreCap: number;
  /** An event is worth half its points after this many days. */
  halfLifeDays: number;
}

/** FR-3.3.05. `revision` moves on every edit, so an approval cannot outlive its content. */
export interface ScoringRuleSet extends ScoringRules {
  id: string;
  name: string;
  status: RuleSetStatus;
  revision: number;
  authorStakeholderId: string;
  /** ISO timestamp */
  updatedAt: string;
  publishedAt: string | null;
  publishedByStakeholderId: string;
}

export interface PreviewCounts {
  leads: number;
  atOrAbove: number;
  crossing: number;
  fallingBelow: number;
}

/** The approval record. A rule set cannot publish without one for its revision. */
export interface ScoringApproval {
  id: string;
  ruleSetId: string;
  revision: number;
  decision: 'Approved' | 'Rejected';
  approverStakeholderId: string;
  approverRole: AppRole;
  /** ISO timestamp */
  at: string;
  note: string;
  /** What the approver saw when deciding. */
  preview: PreviewCounts;
}

export interface LeadActivity {
  eventName: string;
  /** ISO timestamp */
  at: string;
}

/** What a rule can read about a lead. M7.2's `Lead` holds neither, so it sits here. */
export interface LeadFacts {
  id: string;
  personaId: string;
  sizeBand: string;
  accountTier: AccountTier | '';
  activity: LeadActivity[];
}

/** Where each seeded state sits, so a test can find it without knowing a pack. */
export interface PersonaSeedCases {
  driftingPersonaId: string;
  driftingBrandId: string;
  quietBrandId: string;
  driftingEvent: string;
  /** The earlier crossing, already acknowledged. */
  acknowledgedKey: string;
  watchingPersonaId: string;
  noDataPersonaId: string;
  undefinedEventId: string;
  publishedRuleSetId: string;
  draftRuleSetId: string;
}

export interface PersonasSeed {
  trackingPlan: TrackingPlanEntry[];
  events: EventDefinition[];
  series: PersonaEventSeries[];
  typed: TypedBehaviour[];
  decisions: DriftDecision[];
  ruleSets: ScoringRuleSet[];
  approvals: ScoringApproval[];
  leadFacts: LeadFacts[];
  cases: PersonaSeedCases;
}

/* ------------------------------------------------------------------ */
/* Scope                                                               */
/* ------------------------------------------------------------------ */

/** The brands a user may see this persona's behaviour on. Region is not on a persona. */
export function brandsInScope(
  profile: Pick<PersonaProfile, 'behaviour'>,
  scope: AutomationScope,
  units: BrandUnits,
): PersonaBrandBehaviour[] {
  return profile.behaviour.filter((b) => brandInScope(b.brandId, scope, units));
}

/** SC-07. B2B rolls up to the account, B2C to the individual or the household. */
export function behaviourUnit(profile: Pick<PersonaProfile, 'businessModel' | 'roleType'>): MeasureUnit {
  if (profile.businessModel === 'B2B') return 'account';
  return profile.roleType === 'Household member' ? 'household' : 'individual';
}

/* ------------------------------------------------------------------ */
/* SC-06 Persona profile                                               */
/* ------------------------------------------------------------------ */

export interface ProfileDraft {
  businessModel: 'B2B' | 'B2C';
  roleType: string;
  ownerStakeholderId: string;
}

export const draftFromProfile = (profile: PersonaProfile): ProfileDraft => ({
  businessModel: profile.businessModel,
  roleType: profile.roleType,
  ownerStakeholderId: profile.ownerStakeholderId,
});

export function roleTypesFor(model: 'B2B' | 'B2C'): readonly PersonaRoleType[] {
  return PERSONA_ROLE_TYPES[model];
}

/** SC-06. A role type belongs to one business model. */
export function validateProfileDraft(draft: ProfileDraft): DraftErrors {
  return {
    roleType: roleTypesFor(draft.businessModel).some((r) => r === draft.roleType)
      ? undefined
      : `Choose a ${draft.businessModel} role type.`,
    ownerStakeholderId: draft.ownerStakeholderId ? undefined : 'Name the persona owner.',
  };
}

/**
 * The owner changes their own persona. XC-020: the Platform Admin reads it; a persona whose
 * owner has left moves to a named owner from Roles & access, not by editing the profile.
 */
export const canEditProfile = (profile: PersonaProfile, actorId: string, _role: AppRole): boolean =>
  isPersonaOwner(profile, actorId);

/* ------------------------------------------------------------------ */
/* FR-3.3.02 Event definitions                                         */
/* ------------------------------------------------------------------ */

export const planEntry = (name: string, plan: readonly TrackingPlanEntry[]): TrackingPlanEntry | undefined =>
  plan.find((entry) => entry.name === name.trim());

export const eventLabel = (name: string, plan: readonly TrackingPlanEntry[]): string =>
  planEntry(name, plan)?.label ?? name;

export interface PlanCheck {
  inPlan: boolean;
  propertyInPlan: boolean;
  /** Empty when the definition matches the plan. */
  warning: string;
}

/** The one check, used by the list, the form and the save. */
export function checkAgainstPlan(
  definition: Pick<EventDefinition, 'name' | 'property'>,
  plan: readonly TrackingPlanEntry[],
): PlanCheck {
  const entry = planEntry(definition.name, plan);
  if (!entry) {
    const near = plan.find((e) => e.name.toLowerCase() === definition.name.trim().toLowerCase());
    return {
      inPlan: false,
      propertyInPlan: false,
      warning: `${definition.name.trim() || 'This event'} is not in the tracking plan.${near ? ` Did you mean ${near.name}?` : ''}`,
    };
  }
  const propertyInPlan = entry.properties.includes(definition.property.trim());
  return {
    inPlan: true,
    propertyInPlan,
    warning: propertyInPlan ? '' : `${entry.name} does not carry the property ${definition.property.trim() || '(none)'}.`,
  };
}

/** Why a definition cannot be active. Empty means it can. */
export function activationBlockers(
  definition: Pick<EventDefinition, 'name' | 'property'>,
  plan: readonly TrackingPlanEntry[],
): string[] {
  const check = checkAgainstPlan(definition, plan);
  return check.warning ? [`${check.warning} It cannot be saved as active.`] : [];
}

export interface EventDraft {
  personaId: string;
  name: string;
  property: string;
  threshold: string;
  status: EventStatus;
}

export const emptyEventDraft = (personaId = ''): EventDraft => ({
  personaId,
  name: '',
  property: '',
  threshold: '25',
  status: 'Active',
});

export const draftFromEvent = (definition: EventDefinition): EventDraft => ({
  personaId: definition.personaId,
  name: definition.name,
  property: definition.property,
  threshold: String(definition.threshold),
  status: definition.status,
});

export function validateEventDraft(
  draft: EventDraft,
  plan: readonly TrackingPlanEntry[],
  others: readonly EventDefinition[],
  editingId?: string,
): DraftErrors {
  const name = draft.name.trim();
  const property = draft.property.trim();
  const threshold = Number(draft.threshold);
  const repeated = others.some(
    (e) => e.id !== editingId && e.personaId === draft.personaId && e.name === name && e.property === property,
  );
  const check = checkAgainstPlan(draft, plan);
  const active = draft.status === 'Active';
  return {
    personaId: draft.personaId ? undefined : 'Choose a persona.',
    name: !name
      ? 'Enter the event name.'
      : active && !check.inPlan
        ? `${name} is not in the tracking plan, so it cannot be saved as active. Save it as a draft, or use a planned event.`
        : undefined,
    property: !property
      ? 'Enter the property.'
      : repeated
        ? 'This persona already has a definition for this event and property.'
        : active && check.inPlan && !check.propertyInPlan
          ? check.warning
          : undefined,
    threshold:
      draft.threshold.trim() === '' || !Number.isFinite(threshold) || threshold <= 0 || threshold > MAX_THRESHOLD_PCT
        ? `Enter a threshold above 0 and up to ${MAX_THRESHOLD_PCT}.`
        : undefined,
  };
}

export const eventFromDraft = (draft: EventDraft): Omit<EventDefinition, 'id'> => ({
  personaId: draft.personaId,
  name: draft.name.trim(),
  property: draft.property.trim(),
  threshold: Number(draft.threshold),
  status: draft.status,
});

/** Only an active definition feeds a behaviour field, the timeline or drift. */
export const activeEvents = (personaId: string, events: readonly EventDefinition[]): EventDefinition[] =>
  events.filter((e) => e.personaId === personaId && e.status === 'Active');

/* ------------------------------------------------------------------ */
/* FR-3.3.03 Behaviour timeline                                        */
/* ------------------------------------------------------------------ */

export const TIMELINE_PERIODS = [
  { id: '4w', label: 'Last 4 weeks', weeks: 4 },
  { id: '8w', label: 'Last 8 weeks', weeks: 8 },
  { id: '13w', label: 'Last 13 weeks', weeks: 13 },
] as const;
export type TimelinePeriodId = (typeof TIMELINE_PERIODS)[number]['id'];

export interface TimelinePoint {
  /** ISO date */
  weekEnding: string;
  current: number;
  /** The same position in the period before. Null when the series is too short. */
  previous: number | null;
  simulated: boolean;
}

export interface EventTotal {
  eventName: string;
  current: number;
  previous: number | null;
}

export interface TimelineTotals {
  current: number;
  previous: number | null;
  changePct: number | null;
  weeklyAverage: number;
  byEvent: EventTotal[];
}

export interface BehaviourTimeline {
  periodId: TimelinePeriodId;
  weeks: number;
  points: TimelinePoint[];
  totals: TimelineTotals;
  window: string;
  previousWindow: string;
}

const weekEndingAt = (firstWeekEnding: string, week: number): string => addDays(firstWeekEnding, week * 7);

function windowText(firstWeekEnding: string, fromWeek: number, toWeek: number, simulated = 0): string {
  const weeks = toWeek - fromWeek + 1;
  const from = addDays(weekEndingAt(firstWeekEnding, fromWeek), -6);
  const note = simulated > 0 ? `, ${simulated} simulated` : '';
  return `${fmtDate(from)} to ${fmtDate(weekEndingAt(firstWeekEnding, toWeek))} (${weeks} weeks${note})`;
}

/** The line and the summary totals both come from here, so they cannot disagree. */
export function behaviourTimeline(
  series: readonly PersonaEventSeries[],
  periodId: TimelinePeriodId,
): BehaviourTimeline {
  const weeks = TIMELINE_PERIODS.find((p) => p.id === periodId)?.weeks ?? TIMELINE_PERIODS[0].weeks;
  const length = Math.max(0, ...series.map((s) => s.weekly.length));
  const first = series[0]?.firstWeekEnding ?? lastFullWeekEnding();
  const simulatedFrom = length - Math.max(0, ...series.map((s) => s.simulatedWeeks));
  const start = Math.max(0, length - weeks);
  const weekTotal = (week: number): number => sum(series.map((s) => s.weekly[week] ?? 0));
  const indexes = Array.from({ length: length - start }, (_, i) => start + i);

  const points: TimelinePoint[] = indexes.map((week) => ({
    weekEnding: weekEndingAt(first, week),
    current: weekTotal(week),
    previous: week - weeks >= 0 ? weekTotal(week - weeks) : null,
    simulated: week >= simulatedFrom,
  }));

  const hasPrevious = points.length > 0 && points.every((p) => p.previous !== null);
  const current = sum(points.map((p) => p.current));
  const previous = hasPrevious ? sum(points.map((p) => p.previous ?? 0)) : null;
  const byEvent = series.map((s) => ({
    eventName: s.eventName,
    current: sum(indexes.map((week) => s.weekly[week] ?? 0)),
    previous: hasPrevious ? sum(indexes.map((week) => s.weekly[week - weeks] ?? 0)) : null,
  }));

  return {
    periodId,
    weeks,
    points,
    totals: {
      current,
      previous,
      changePct: previous ? ((current - previous) / previous) * 100 : null,
      weeklyAverage: points.length > 0 ? current / points.length : 0,
      byEvent,
    },
    window:
      points.length > 0 ? windowText(first, start, length - 1, points.filter((p) => p.simulated).length) : 'No weeks yet',
    previousWindow: hasPrevious ? windowText(first, start - weeks, start - 1) : 'Not enough history',
  };
}

/* ------------------------------------------------------------------ */
/* FR-3.3.01 Persona card                                              */
/* ------------------------------------------------------------------ */

export interface BehaviourContext {
  events: readonly EventDefinition[];
  series: readonly PersonaEventSeries[];
  typed: readonly TypedBehaviour[];
  plan: readonly TrackingPlanEntry[];
}

/** One persona's weekly data on one brand, from its active definitions only. */
export function liveSeries(
  personaId: string,
  brandId: string,
  ctx: Pick<BehaviourContext, 'events' | 'series'>,
): PersonaEventSeries[] {
  const names = new Set(activeEvents(personaId, ctx.events).map((e) => e.name));
  return ctx.series.filter(
    (s) => s.personaId === personaId && s.brandId === brandId && names.has(s.eventName) && sum(s.weekly) > 0,
  );
}

export const hasEventData = (
  personaId: string,
  brandId: string,
  ctx: Pick<BehaviourContext, 'events' | 'series'>,
): boolean => liveSeries(personaId, brandId, ctx).length > 0;

export type FieldOrigin = 'Computed' | 'Typed' | 'Not set';

export interface BehaviourField {
  id: TypedFieldId | 'engagement';
  label: string;
  value: string;
  origin: FieldOrigin;
  /** Tracking plan names. Empty unless the field is computed. */
  sourceEvents: string[];
  /** Empty unless the field is computed. */
  window: string;
}

function engagementField(behaviour: PersonaBrandBehaviour): BehaviourField {
  const weeks = behaviour.engagementTrend.length;
  const latest = behaviour.engagementTrend[weeks - 1] ?? 0;
  return {
    id: 'engagement',
    label: 'Engagement rate',
    value: fmtRate(latest),
    origin: 'Computed',
    sourceEvents: [ENGAGEMENT_EVENT],
    window: `${fmtDate(addDays(behaviour.measuredOn, 1 - weeks * 7))} to ${fmtDate(behaviour.measuredOn)} (${weeks} weeks)`,
  };
}

/**
 * FR-3.3.01. Computed where event data exists, typed only where it does not. A
 * typed record left behind on a brand that now has data is ignored, not merged.
 */
export function behaviourFields(
  personaId: string,
  behaviour: PersonaBrandBehaviour,
  ctx: BehaviourContext,
): BehaviourField[] {
  const series = liveSeries(personaId, behaviour.brandId, ctx);
  if (series.length === 0) {
    const typed = ctx.typed.find((t) => t.personaId === personaId && t.brandId === behaviour.brandId);
    const fields = TYPED_FIELDS.map<BehaviourField>((field) => {
      const value = typed?.values[field.id]?.trim() ?? '';
      return {
        id: field.id,
        label: field.label,
        value: value || 'Not set',
        origin: value ? 'Typed' : 'Not set',
        sourceEvents: [],
        window: '',
      };
    });
    return [...fields, engagementField(behaviour)];
  }

  const { totals, window } = behaviourTimeline(series, BEHAVIOUR_PERIOD_ID);
  const names = series.map((s) => s.eventName);
  const top = [...totals.byEvent].sort((a, b) => b.current - a.current)[0];
  const topLabel = eventLabel(top.eventName, ctx.plan);
  const topShare = totals.current > 0 ? (top.current / totals.current) * 100 : 0;
  const change = totals.changePct === null ? 'No earlier period' : fmtChange(totals.changePct);
  const computed = (id: TypedFieldId, value: string, sources: string[]): BehaviourField => ({
    id,
    label: TYPED_FIELDS.find((f) => f.id === id)?.label ?? id,
    value,
    origin: 'Computed',
    sourceEvents: sources,
    window,
  });
  return [
    computed(
      'summary',
      `${fmtCount(totals.weeklyAverage)} key events a week, ${change} on the previous 4 weeks. ${topLabel} leads at ${fmtRate(topShare)}.`,
      names,
    ),
    computed('weeklyEvents', fmtCount(totals.weeklyAverage), names),
    computed('topEvent', topLabel, [top.eventName]),
    computed('change', change, names),
    engagementField(behaviour),
  ];
}

export const typedRecordId = (personaId: string, brandId: string): string => `TYP-${personaId}-${brandId}`;

/** Typing is refused where event data exists, whatever the form was given. */
export function typedEntryBlockers(
  personaId: string,
  brandId: string,
  ctx: Pick<BehaviourContext, 'events' | 'series'>,
): string[] {
  return hasEventData(personaId, brandId, ctx)
    ? ['This brand has event data, so these fields are computed and cannot be typed.']
    : [];
}

export const canTypeBehaviour = (profile: PersonaProfile, actorId: string, role: AppRole): boolean =>
  canEditEvents(role) || isPersonaOwner(profile, actorId);

/* ------------------------------------------------------------------ */
/* FR-3.3.04 Drift                                                     */
/* ------------------------------------------------------------------ */

export type DriftDirection = 'up' | 'down';

/** One unbroken run of weeks beyond the threshold, on the same side of it. */
export interface Crossing {
  startWeek: number;
  endWeek: number;
  direction: DriftDirection;
  weeksBeyond: number;
  /** Reached the weeks needed to alert. */
  fired: boolean;
  /** Still beyond the threshold in the latest week. */
  ongoing: boolean;
}

export function baselineOf(weekly: readonly number[]): number {
  const window = weekly.slice(0, DRIFT_BASELINE_WEEKS);
  return window.length > 0 ? sum(window) / window.length : 0;
}

const changeOn = (value: number, baseline: number): number => (baseline > 0 ? ((value - baseline) / baseline) * 100 : 0);

/** Exactly on the threshold is not beyond it. */
function sideOf(value: number, baseline: number, thresholdPct: number): DriftDirection | null {
  const change = changeOn(value, baseline);
  if (Math.abs(change) <= thresholdPct) return null;
  return change > 0 ? 'up' : 'down';
}

export function crossingsOf(weekly: readonly number[], thresholdPct: number): Crossing[] {
  const baseline = baselineOf(weekly);
  if (baseline <= 0) return [];
  const runs: Pick<Crossing, 'startWeek' | 'endWeek' | 'direction'>[] = [];
  let run: (typeof runs)[number] | null = null;
  for (let week = DRIFT_BASELINE_WEEKS; week < weekly.length; week += 1) {
    const side = sideOf(weekly[week], baseline, thresholdPct);
    if (side === null) {
      run = null;
    } else if (run?.direction === side) {
      run.endWeek = week;
    } else {
      run = { startWeek: week, endWeek: week, direction: side };
      runs.push(run);
    }
  }
  return runs.map((r) => {
    const weeksBeyond = r.endWeek - r.startWeek + 1;
    return {
      ...r,
      weeksBeyond,
      fired: weeksBeyond >= DRIFT_CONFIRM_WEEKS,
      ongoing: r.endWeek === weekly.length - 1,
    };
  });
}

export type DriftState = 'Watching' | 'Open' | 'Acknowledged' | 'In review' | 'Review closed' | 'Superseded';

export interface DriftCase {
  /** Series and start week, which a later week can never change. */
  id: string;
  seriesId: string;
  personaId: string;
  brandId: string;
  eventName: string;
  thresholdPct: number;
  baseline: number;
  /** The newest week of the run. */
  value: number;
  changePct: number;
  direction: DriftDirection;
  weeksBeyond: number;
  ongoing: boolean;
  /** ISO dates */
  firstWeekEnding: string;
  lastWeekEnding: string;
  state: DriftState;
  decision: DriftDecision | null;
}

export interface DriftContext extends Pick<BehaviourContext, 'events' | 'series'> {
  decisions: readonly DriftDecision[];
}

export const crossingKey = (seriesId: string, startWeek: number): string => `${seriesId}@${startWeek}`;

function stateOf(crossing: Crossing, isLatestFired: boolean, decision: DriftDecision | null): DriftState {
  if (decision?.action === 'Acknowledged') return 'Acknowledged';
  if (decision) return decision.closedAt ? 'Review closed' : 'In review';
  if (!crossing.fired) return 'Watching';
  return isLatestFired ? 'Open' : 'Superseded';
}

/**
 * Every crossing worth showing, per persona per brand. A one-week blip that ended
 * is dropped. An older crossing nobody answered gives way to the newest one, so a
 * card never carries two alerts for one metric.
 */
export function driftCases(ctx: DriftContext): DriftCase[] {
  return ctx.series.flatMap((series) => {
    const definition = activeEvents(series.personaId, ctx.events).find((e) => e.name === series.eventName);
    if (!definition) return [];
    const crossings = crossingsOf(series.weekly, definition.threshold);
    const fired = crossings.filter((c) => c.fired);
    const latestFired = fired[fired.length - 1];
    const baseline = baselineOf(series.weekly);
    return crossings
      .filter((c) => c.fired || c.ongoing)
      .map<DriftCase>((crossing) => {
        const id = crossingKey(series.id, crossing.startWeek);
        const decision = ctx.decisions.find((d) => d.crossingKey === id) ?? null;
        const value = series.weekly[crossing.endWeek];
        return {
          id,
          seriesId: series.id,
          personaId: series.personaId,
          brandId: series.brandId,
          eventName: series.eventName,
          thresholdPct: definition.threshold,
          baseline,
          value,
          changePct: changeOn(value, baseline),
          direction: crossing.direction,
          weeksBeyond: crossing.weeksBeyond,
          ongoing: crossing.ongoing,
          firstWeekEnding: weekEndingAt(series.firstWeekEnding, crossing.startWeek),
          lastWeekEnding: weekEndingAt(series.firstWeekEnding, crossing.endWeek),
          state: stateOf(crossing, crossing === latestFired, decision),
          decision,
        };
      });
  });
}

/** What the card shows: alerts still waiting on the owner. */
export const openAlerts = (cases: readonly DriftCase[], personaId?: string, brandId?: string): DriftCase[] =>
  cases.filter(
    (c) =>
      c.state === 'Open' && (!personaId || c.personaId === personaId) && (!brandId || c.brandId === brandId),
  );

export function suggestedAction(
  kase: Pick<DriftCase, 'direction'>,
  metric: string,
  personaName: string,
  brandName: string,
): string {
  return kase.direction === 'down'
    ? `${metric} has fallen for ${personaName} on ${brandName}. Check what changed in that journey, then open a review if the definition no longer fits.`
    : `${metric} has risen for ${personaName} on ${brandName}. Check whether the persona is moving away from its definition before the next brief relies on it.`;
}

/** Why this actor cannot answer this alert. Empty means they can. */
export function driftActionBlockers(
  kase: Pick<DriftCase, 'state'>,
  profile: Pick<PersonaProfile, 'ownerStakeholderId'>,
  actorId: string,
): string[] {
  const blockers: string[] = [];
  if (!isPersonaOwner(profile, actorId)) blockers.push('Only the persona owner can answer this alert.');
  if (kase.state !== 'Open') blockers.push('This alert is not waiting on an answer.');
  return blockers;
}

export function driftDecision(
  kase: Pick<DriftCase, 'id' | 'personaId' | 'brandId' | 'eventName'>,
  action: DriftAction,
  actorStakeholderId: string,
  note = '',
  at: string = DEMO_NOW_ISO,
): Omit<DriftDecision, 'id'> {
  return {
    crossingKey: kase.id,
    personaId: kase.personaId,
    brandId: kase.brandId,
    eventName: kase.eventName,
    action,
    actorStakeholderId,
    at,
    note: note.trim(),
    outcome: '',
    closedAt: null,
  };
}

export function closeReviewBlockers(
  decision: Pick<DriftDecision, 'action' | 'closedAt'>,
  profile: Pick<PersonaProfile, 'ownerStakeholderId'>,
  actorId: string,
  outcome: string,
): string[] {
  const blockers: string[] = [];
  if (!isPersonaOwner(profile, actorId)) blockers.push('Only the persona owner can close this review.');
  if (decision.action !== 'Review opened' || decision.closedAt) blockers.push('There is no open review to close.');
  if (!REVIEW_OUTCOMES.some((o) => o === outcome)) blockers.push('Choose an outcome.');
  return blockers;
}

export type SimulatedWeek = 'beyond' | 'within';

export interface SeriesPatch {
  id: string;
  patch: Pick<PersonaEventSeries, 'weekly' | 'simulatedWeeks'>;
}

/**
 * The simulate control. It adds one week to every series of the persona on that
 * brand, so their weeks stay aligned, and only the target can leave the baseline.
 */
export function simulateWeek(
  series: readonly PersonaEventSeries[],
  targetId: string,
  outcome: SimulatedWeek,
  thresholdPct: number,
  direction: DriftDirection = 'down',
): SeriesPatch[] {
  const move = (thresholdPct + 10) / 100;
  const factor = direction === 'down' && move < 1 ? 1 - move : 1 + move;
  return series.map((row) => {
    const baseline = baselineOf(row.weekly);
    const value = row.id === targetId && outcome === 'beyond' ? baseline * factor : baseline;
    return {
      id: row.id,
      patch: { weekly: [...row.weekly, Math.round(value)], simulatedWeeks: row.simulatedWeeks + 1 },
    };
  });
}

/* ------------------------------------------------------------------ */
/* FR-3.3.05 Lead scoring rules                                        */
/* ------------------------------------------------------------------ */

/** Half-life decay: an event keeps half its points after `halfLifeDays`. */
export const decayFactor = (ageDays: number, halfLifeDays: number): number =>
  ageDays <= 0 ? 1 : 0.5 ** (ageDays / halfLifeDays);

export interface LeadScore {
  behaviour: number;
  profile: number;
  score: number;
  capped: boolean;
}

function profileValue(attribute: ProfileAttribute, facts: LeadFacts, roleType: string): string {
  if (attribute === 'Role type') return roleType;
  return attribute === 'Company size' ? facts.sizeBand : facts.accountTier;
}

/** Behaviour decays and profile does not. The cap is the last step, so it always holds. */
export function scoreLead(
  facts: LeadFacts,
  roleType: string,
  rules: Pick<ScoringRules, 'behaviourRules' | 'profileRules' | 'scoreCap' | 'halfLifeDays'>,
  nowMs: number = DEMO_NOW_MS,
): LeadScore {
  const behaviour = sum(
    facts.activity.flatMap((activity) => {
      const rule = rules.behaviourRules.find((r) => r.eventName === activity.eventName);
      if (!rule) return [];
      return [rule.points * decayFactor((nowMs - Date.parse(activity.at)) / DAY_MS, rules.halfLifeDays)];
    }),
  );
  const profile = sum(
    rules.profileRules.filter((r) => r.value === profileValue(r.attribute, facts, roleType)).map((r) => r.points),
  );
  const total = Math.max(0, Math.round(behaviour + profile));
  return { behaviour, profile, score: Math.min(total, rules.scoreCap), capped: total > rules.scoreCap };
}

export type PreviewMove = 'Crosses' | 'Stays above' | 'Falls below' | 'Stays below';

export interface PreviewRow {
  id: string;
  lead: Lead;
  current: number;
  next: number;
  capped: boolean;
  move: PreviewMove;
}

export interface ScoringPreview extends PreviewCounts {
  threshold: number;
  atOrAboveNow: number;
  capped: number;
  rows: PreviewRow[];
}

export interface ScoringInputs {
  leads: readonly Lead[];
  facts: readonly LeadFacts[];
  profiles: readonly Pick<PersonaProfile, 'id' | 'roleType'>[];
}

function moveOf(current: number, next: number, threshold: number): PreviewMove {
  const before = current >= threshold;
  const after = next >= threshold;
  if (after) return before ? 'Stays above' : 'Crosses';
  return before ? 'Falls below' : 'Stays below';
}

/**
 * FR-3.3.05. Scores every lead the rules cover, against the score M7.2 holds today.
 * `crossing` counts a lead below the MQL threshold today that this rule set would
 * lift to it. Nothing here writes a score back.
 */
export function previewRuleSet(
  rules: ScoringRules,
  inputs: ScoringInputs,
  threshold: number = MQL_SCORE_THRESHOLD,
  nowMs: number = DEMO_NOW_MS,
): ScoringPreview {
  const covered = inputs.leads.filter((lead) => !rules.brandId || lead.brandId === rules.brandId);
  const rows = covered.map<PreviewRow>((lead) => {
    const facts: LeadFacts = inputs.facts.find((f) => f.id === lead.id) ?? {
      id: lead.id,
      personaId: '',
      sizeBand: '',
      accountTier: '',
      activity: [],
    };
    const roleType = inputs.profiles.find((p) => p.id === facts.personaId)?.roleType ?? '';
    const { score, capped } = scoreLead(facts, roleType, rules, nowMs);
    return { id: lead.id, lead, current: lead.score, next: score, capped, move: moveOf(lead.score, score, threshold) };
  });
  const count = (move: PreviewMove): number => rows.filter((r) => r.move === move).length;
  return {
    threshold,
    leads: rows.length,
    atOrAboveNow: rows.filter((r) => r.current >= threshold).length,
    atOrAbove: count('Crosses') + count('Stays above'),
    crossing: count('Crosses'),
    fallingBelow: count('Falls below'),
    capped: rows.filter((r) => r.capped).length,
    rows,
  };
}

export const previewCounts = (preview: ScoringPreview): PreviewCounts => ({
  leads: preview.leads,
  atOrAbove: preview.atOrAbove,
  crossing: preview.crossing,
  fallingBelow: preview.fallingBelow,
});

/** The rule set a later wave would apply to this brand's leads. A brand's own set wins. */
export function ruleSetApplying(ruleSets: readonly ScoringRuleSet[], brandId: string): ScoringRuleSet | undefined {
  const published = ruleSets.filter((r) => r.status === 'Published');
  return published.find((r) => r.brandId === brandId) ?? published.find((r) => r.brandId === '');
}

export interface BehaviourRuleDraft {
  eventName: string;
  points: string;
}

export interface ProfileRuleDraft {
  attribute: ProfileAttribute;
  value: string;
  points: string;
}

export interface RuleSetDraft {
  name: string;
  brandId: string;
  behaviourRules: BehaviourRuleDraft[];
  profileRules: ProfileRuleDraft[];
  scoreCap: string;
  halfLifeDays: string;
}

export function profileValues(attribute: ProfileAttribute): readonly string[] {
  if (attribute === 'Role type') return PERSONA_ROLE_TYPES.B2B;
  return attribute === 'Company size' ? ['Enterprise', 'Large', 'Mid-market'] : ACCOUNT_TIERS;
}

export const emptyRuleSetDraft = (brandId = ''): RuleSetDraft => ({
  name: '',
  brandId,
  behaviourRules: [{ eventName: '', points: '10' }],
  profileRules: [{ attribute: 'Role type', value: PERSONA_ROLE_TYPES.B2B[0], points: '10' }],
  scoreCap: String(MAX_SCORE),
  halfLifeDays: '30',
});

export const draftFromRuleSet = (set: ScoringRuleSet): RuleSetDraft => ({
  name: set.name,
  brandId: set.brandId,
  behaviourRules: set.behaviourRules.map((r) => ({ eventName: r.eventName, points: String(r.points) })),
  profileRules: set.profileRules.map((r) => ({ attribute: r.attribute, value: r.value, points: String(r.points) })),
  scoreCap: String(set.scoreCap),
  halfLifeDays: String(set.halfLifeDays),
});

function pointsError(value: string): string | undefined {
  const points = Number(value);
  return value.trim() === '' || !Number.isInteger(points) || points === 0 || points < MIN_POINTS || points > MAX_POINTS
    ? `Enter whole points from ${MIN_POINTS} to ${MAX_POINTS}, not 0.`
    : undefined;
}

export function validateRuleSetDraft(draft: RuleSetDraft, plan: readonly TrackingPlanEntry[]): DraftErrors {
  const cap = Number(draft.scoreCap);
  const halfLife = Number(draft.halfLifeDays);
  const errors: DraftErrors = {
    name: draft.name.trim() ? undefined : 'Name this rule set.',
    behaviour: draft.behaviourRules.length > 0 ? undefined : 'Add at least one behaviour rule.',
    profile: draft.profileRules.length > 0 ? undefined : 'Add at least one profile rule.',
    /* A cap under the threshold would stop every lead reaching MQL. */
    scoreCap:
      draft.scoreCap.trim() === '' || !Number.isInteger(cap) || cap < MQL_SCORE_THRESHOLD || cap > MAX_SCORE
        ? `Set a whole score cap from ${MQL_SCORE_THRESHOLD}, the MQL threshold, to ${MAX_SCORE}.`
        : undefined,
    halfLifeDays:
      draft.halfLifeDays.trim() === '' || !Number.isInteger(halfLife) || halfLife < 1 || halfLife > MAX_HALF_LIFE_DAYS
        ? `Set a half-life from 1 to ${MAX_HALF_LIFE_DAYS} days.`
        : undefined,
  };
  draft.behaviourRules.forEach((rule, index) => {
    const repeated = draft.behaviourRules.findIndex((r) => r.eventName === rule.eventName) !== index;
    errors[`behaviour-${index}`] = !planEntry(rule.eventName, plan)
      ? `Behaviour rule ${index + 1}: choose an event from the tracking plan.`
      : repeated
        ? `Behaviour rule ${index + 1}: this event already has points.`
        : pointsError(rule.points) && `Behaviour rule ${index + 1}: ${pointsError(rule.points)}`;
  });
  draft.profileRules.forEach((rule, index) => {
    const repeated =
      draft.profileRules.findIndex((r) => r.attribute === rule.attribute && r.value === rule.value) !== index;
    errors[`profile-${index}`] = !profileValues(rule.attribute).includes(rule.value)
      ? `Profile rule ${index + 1}: choose a value.`
      : repeated
        ? `Profile rule ${index + 1}: this value already has points.`
        : pointsError(rule.points) && `Profile rule ${index + 1}: ${pointsError(rule.points)}`;
  });
  return errors;
}

export const rulesFromDraft = (draft: RuleSetDraft): ScoringRules => ({
  brandId: draft.brandId,
  behaviourRules: draft.behaviourRules.map((r) => ({ eventName: r.eventName, points: Number(r.points) })),
  profileRules: draft.profileRules.map((r) => ({ attribute: r.attribute, value: r.value, points: Number(r.points) })),
  scoreCap: Number(draft.scoreCap),
  halfLifeDays: Number(draft.halfLifeDays),
});

export function newRuleSet(
  draft: RuleSetDraft,
  authorStakeholderId: string,
  at: string = DEMO_NOW_ISO,
): Omit<ScoringRuleSet, 'id'> {
  return {
    ...rulesFromDraft(draft),
    name: draft.name.trim(),
    status: 'Draft',
    revision: 1,
    authorStakeholderId,
    updatedAt: at,
    publishedAt: null,
    publishedByStakeholderId: '',
  };
}

export const isRuleSetEditable = (set: Pick<ScoringRuleSet, 'status'>): boolean =>
  set.status !== 'Published' && set.status !== 'Superseded';

/** Any edit is a new revision back at Draft, so an earlier approval stops counting. */
export function editPatch(
  set: ScoringRuleSet,
  draft: RuleSetDraft,
  at: string = DEMO_NOW_ISO,
): Partial<ScoringRuleSet> {
  return { ...rulesFromDraft(draft), name: draft.name.trim(), status: 'Draft', revision: set.revision + 1, updatedAt: at };
}

const ruleProblems = (set: ScoringRuleSet, plan: readonly TrackingPlanEntry[]): string[] =>
  Object.values(validateRuleSetDraft(draftFromRuleSet(set), plan)).filter((e): e is string => Boolean(e));

export function submitBlockers(set: ScoringRuleSet, role: AppRole, plan: readonly TrackingPlanEntry[]): string[] {
  const blockers: string[] = [];
  if (!canEditScoring(role)) blockers.push('Only a marketing analyst can send a rule set for approval.');
  if (set.status !== 'Draft') blockers.push('Only a draft can be sent for approval.');
  return [...blockers, ...ruleProblems(set, plan)];
}

export function approvalBlockers(set: ScoringRuleSet, role: AppRole): string[] {
  const blockers: string[] = [];
  if (!canApproveScoring(role)) blockers.push('Only a CRM admin can decide on a rule set.');
  if (set.status !== 'Awaiting approval') blockers.push('This rule set has not been sent for approval.');
  return blockers;
}

export function approvalRecord(
  set: Pick<ScoringRuleSet, 'id' | 'revision'>,
  decision: ScoringApproval['decision'],
  approverStakeholderId: string,
  approverRole: AppRole,
  note: string,
  preview: PreviewCounts,
  at: string = DEMO_NOW_ISO,
): Omit<ScoringApproval, 'id'> {
  return { ruleSetId: set.id, revision: set.revision, decision, approverStakeholderId, approverRole, at, note: note.trim(), preview };
}

/** The approval that counts: for this revision, by a CRM admin, and not a rejection. */
export function approvalFor(
  set: Pick<ScoringRuleSet, 'id' | 'revision'>,
  approvals: readonly ScoringApproval[],
): ScoringApproval | undefined {
  return approvals.find(
    (a) =>
      a.ruleSetId === set.id &&
      a.revision === set.revision &&
      a.decision === 'Approved' &&
      CRM_ADMIN_ROLES.includes(a.approverRole),
  );
}

/** FR-3.3.05. Empty means it can publish. No approval record, no publish. */
export function publishBlockers(
  set: ScoringRuleSet,
  approvals: readonly ScoringApproval[],
  role: AppRole,
  plan: readonly TrackingPlanEntry[],
): string[] {
  if (!isRuleSetEditable(set)) return ['This rule set has already been published.'];
  const blockers: string[] = [];
  if (!canApproveScoring(role)) blockers.push('Only a CRM admin can publish a rule set.');
  if (!approvalFor(set, approvals)) {
    blockers.push(`No approval record for revision ${set.revision}. A CRM admin must approve it first.`);
  }
  return [...blockers, ...ruleProblems(set, plan)];
}

export function publishPatch(
  publisherStakeholderId: string,
  at: string = DEMO_NOW_ISO,
): Pick<ScoringRuleSet, 'status' | 'publishedAt' | 'publishedByStakeholderId'> {
  return { status: 'Published', publishedAt: at, publishedByStakeholderId: publisherStakeholderId };
}

/** Publishing replaces whatever covered the same brands before. */
export const replacedBy = (set: ScoringRuleSet, ruleSets: readonly ScoringRuleSet[]): ScoringRuleSet[] =>
  ruleSets.filter((r) => r.id !== set.id && r.status === 'Published' && r.brandId === set.brandId);

/* ------------------------------------------------------------------ */
/* Views for the page                                                  */
/* ------------------------------------------------------------------ */

export interface PersonaBrandView {
  brandId: string;
  behaviour: PersonaBrandBehaviour;
  computed: boolean;
  fields: BehaviourField[];
  alerts: DriftCase[];
  /** Beyond the threshold, but not yet for two weeks in a row. */
  watching: DriftCase[];
  /** Answered, and the metric is still beyond the threshold. */
  answered: DriftCase[];
}

export interface PersonaView {
  id: string;
  persona: CustomerPersona;
  profile: PersonaProfile;
  unit: MeasureUnit;
  brands: PersonaBrandView[];
  alertCount: number;
}

export function personaViews(
  profiles: readonly PersonaProfile[],
  personas: readonly CustomerPersona[],
  scope: AutomationScope,
  units: BrandUnits,
  ctx: BehaviourContext,
  cases: readonly DriftCase[],
): PersonaView[] {
  return profiles.flatMap((profile) => {
    const persona = personas.find((p) => p.id === profile.id);
    const inScope = brandsInScope(profile, scope, units);
    if (!persona || inScope.length === 0) return [];
    const brands = inScope.map<PersonaBrandView>((behaviour) => {
      const own = cases.filter((c) => c.personaId === profile.id && c.brandId === behaviour.brandId);
      return {
        brandId: behaviour.brandId,
        behaviour,
        computed: hasEventData(profile.id, behaviour.brandId, ctx),
        fields: behaviourFields(profile.id, behaviour, ctx),
        alerts: openAlerts(own),
        watching: own.filter((c) => c.state === 'Watching'),
        answered: own.filter((c) => c.ongoing && (c.state === 'Acknowledged' || c.state === 'In review')),
      };
    });
    return [
      {
        id: profile.id,
        persona,
        profile,
        unit: behaviourUnit(profile),
        brands,
        alertCount: sum(brands.map((b) => b.alerts.length)),
      },
    ];
  });
}

export interface ApplyingRow {
  id: string;
  brandId: string;
  ruleSet: ScoringRuleSet;
  leads: number;
  atOrAbove: number;
}

export interface PublishedPosition {
  rows: ApplyingRow[];
  leads: number;
  atOrAbove: number;
}

/** Brand by brand, the rule set a later wave would apply and where it puts those leads. */
export function publishedPosition(ruleSets: readonly ScoringRuleSet[], inputs: ScoringInputs): PublishedPosition {
  const rows = [...new Set(inputs.leads.map((lead) => lead.brandId))].flatMap<ApplyingRow>((brandId) => {
    const ruleSet = ruleSetApplying(ruleSets, brandId);
    if (!ruleSet) return [];
    const preview = previewRuleSet({ ...ruleSet, brandId }, inputs);
    return [{ id: brandId, brandId, ruleSet, leads: preview.leads, atOrAbove: preview.atOrAbove }];
  });
  return { rows, leads: sum(rows.map((r) => r.leads)), atOrAbove: sum(rows.map((r) => r.atOrAbove)) };
}

export const PERSONA_SORTS = [
  { id: 'name', label: 'Name' },
  { id: 'alerts', label: 'Open alerts' },
  { id: 'consent', label: 'Consent rate' },
  { id: 'readiness', label: 'Data readiness' },
  { id: 'confidence', label: 'Confidence' },
  { id: 'refresh', label: 'Last refresh' },
] as const;
export type PersonaSortKey = (typeof PERSONA_SORTS)[number]['id'];

export interface PersonaListView {
  search: string;
  model: '' | 'B2B' | 'B2C';
  alertsOnly: boolean;
  sortKey: PersonaSortKey;
  descending: boolean;
  /** Field ids the column chooser has switched off. */
  hidden: string[];
}

export const BLANK_PERSONA_VIEW: PersonaListView = {
  search: '',
  model: '',
  alertsOnly: false,
  sortKey: 'name',
  descending: false,
  hidden: [],
};

function sortValue(view: PersonaView, key: PersonaSortKey): number {
  if (key === 'alerts') return view.alertCount;
  if (key === 'consent') return view.persona.consentedPct;
  if (key === 'readiness') return view.persona.dataReadiness;
  if (key === 'confidence') return view.persona.confidence;
  return Date.parse(view.persona.lastRefreshedAt);
}

export function filterPersonaViews(views: readonly PersonaView[], list: PersonaListView): PersonaView[] {
  const needle = list.search.trim().toLowerCase();
  const filtered = views.filter((view) => {
    const text = `${view.persona.name} ${view.profile.roleType} ${view.persona.demographics}`.toLowerCase();
    return (
      (!needle || text.includes(needle)) &&
      (!list.model || view.profile.businessModel === list.model) &&
      (!list.alertsOnly || view.alertCount > 0)
    );
  });
  const order = (a: PersonaView, b: PersonaView): number => {
    if (list.sortKey !== 'name') return sortValue(a, list.sortKey) - sortValue(b, list.sortKey);
    const [left, right] = [a.persona.name, b.persona.name];
    return left.localeCompare(right, DEFAULT_LOCALE);
  };
  return [...filtered].sort((a, b) => (list.descending ? order(b, a) : order(a, b)));
}

/** The fields a card can show or leave out, and so the column chooser's list. */
export const PERSONA_FIELDS = [
  { id: 'description', label: 'Description' },
  { id: 'consent', label: 'Consent rate' },
  { id: 'readiness', label: 'Data readiness' },
  { id: 'confidence', label: 'Confidence' },
  { id: 'version', label: 'Version' },
  { id: 'refresh', label: 'Last refresh' },
] as const;
export type PersonaFieldId = (typeof PERSONA_FIELDS)[number]['id'];

export const personaDescription = (persona: Pick<CustomerPersona, 'demographics' | 'transactional'>): string =>
  `${persona.demographics} ${persona.transactional}`;

/** One row per persona per brand, because behaviour never rolls up across brands. */
export function personaExportRows(
  views: readonly PersonaView[],
  brandName: (id: string) => string,
  hidden: readonly string[],
): Record<string, string>[] {
  return views.flatMap((view) =>
    view.brands.map((brand) => {
      const { persona, profile } = view;
      const optional: Record<PersonaFieldId, string> = {
        description: personaDescription(persona),
        consent: fmtRate(persona.consentedPct),
        readiness: fmtRate(persona.dataReadiness),
        confidence: fmtRate(persona.confidence * 100),
        version: `v${persona.version}`,
        refresh: fmtDate(persona.lastRefreshedAt),
      };
      const shown = PERSONA_FIELDS.filter((f) => !hidden.includes(f.id)).map((f) => [f.label, optional[f.id]]);
      return {
        Persona: persona.name,
        'Business model': profile.businessModel,
        'Role type': profile.roleType,
        Unit: view.unit,
        ...Object.fromEntries(shown),
        Brand: brandName(brand.brandId),
        ...Object.fromEntries(brand.fields.map((f) => [f.label, f.value])),
        'Behaviour origin': brand.computed ? 'Computed' : 'Typed',
        'Drift alerts': String(brand.alerts.length),
      };
    }),
  );
}

const weightedRate = (personas: readonly CustomerPersona[], read: (p: CustomerPersona) => number): number | null => {
  const cohort = sum(personas.map((p) => p.cohortSize));
  return cohort > 0 ? sum(personas.map((p) => read(p) * p.cohortSize)) / cohort : null;
};

const tile = (
  fields: Pick<GovernedTileView, 'name' | 'definition' | 'unitLabel' | 'valueText' | 'status' | 'periodLabel' | 'lastRefreshAt'>,
): GovernedTileView => ({
  ...fields,
  trend: null,
  confidence: 'Modelled',
  sourceLabel: 'Seeded data and simulated weeks',
  stale: false,
});

export function personaTiles(input: {
  personas: readonly CustomerPersona[];
  alerts: number;
  position: PublishedPosition;
}): GovernedTileView[] {
  const { personas, alerts, position } = input;
  const covered = position.rows.length > 0;
  const consent = weightedRate(personas, (p) => p.consentedPct);
  const readiness = weightedRate(personas, (p) => p.dataReadiness);
  const refreshed = personas.map((p) => p.lastRefreshedAt).sort().pop() ?? null;
  const periodLabel = 'Latest cohort refresh';
  return [
    tile({
      name: 'Persona consent rate',
      definition: 'Share of the persona cohorts in scope with active marketing consent, weighted by cohort size.',
      unitLabel: 'per individual',
      valueText: consent === null ? 'No figure' : fmtRate(consent),
      status: consent === null ? 'No data yet' : 'No target',
      periodLabel,
      lastRefreshAt: refreshed,
    }),
    tile({
      name: 'Data readiness',
      definition: 'How complete and usable the profile data behind the persona cohorts is, weighted by cohort size.',
      unitLabel: 'per individual',
      valueText: readiness === null ? 'No figure' : fmtRate(readiness),
      status: readiness === null ? 'No data yet' : 'No target',
      periodLabel,
      lastRefreshAt: refreshed,
    }),
    tile({
      name: 'Drift alerts waiting',
      definition: `Metrics beyond their threshold for ${DRIFT_CONFIRM_WEEKS} weeks in a row, per persona per brand, that the owner has not answered.`,
      unitLabel: 'per persona per brand',
      valueText: fmtCount(alerts),
      status: alerts > 0 ? 'At risk' : 'On track',
      periodLabel: `Weeks to ${fmtDate(lastFullWeekEnding())}`,
      lastRefreshAt: DEMO_NOW_ISO,
    }),
    tile({
      name: 'Leads at the MQL threshold',
      definition: `Leads in scope at ${MQL_SCORE_THRESHOLD} or more under the published rule set for their brand. Lifecycle automation keeps its own scores until a later wave applies these rules.`,
      unitLabel: 'per individual',
      valueText: covered ? `${fmtCount(position.atOrAbove)} of ${fmtCount(position.leads)}` : 'No figure',
      status: covered ? 'No target' : 'No data yet',
      periodLabel: 'Current book of leads',
      lastRefreshAt: DEMO_NOW_ISO,
    }),
  ];
}

/** FR-3.3.03. The summary totals, as tiles. They read the timeline the line draws. */
export function timelineTiles(
  timeline: BehaviourTimeline,
  unit: MeasureUnit,
  overlay: boolean,
  refreshedAt: string,
): GovernedTileView[] {
  const { totals } = timeline;
  const shared = { unitLabel: `per ${unit}`, status: 'No target' as const, periodLabel: timeline.window, lastRefreshAt: refreshedAt };
  const tiles = [
    tile({
      ...shared,
      name: 'Key events in the period',
      definition: 'Every key event counted for this persona on this brand across the period.',
      valueText: fmtCount(totals.current),
    }),
    tile({
      ...shared,
      name: 'Key events per week',
      definition: 'The period total divided by the weeks in the period.',
      valueText: fmtCount(totals.weeklyAverage),
    }),
  ];
  if (!overlay) return tiles;
  return [
    ...tiles,
    tile({
      ...shared,
      name: 'Previous period',
      definition: 'The same number of weeks immediately before this period.',
      valueText: totals.previous === null ? 'No figure' : fmtCount(totals.previous),
      periodLabel: timeline.previousWindow,
    }),
    tile({
      ...shared,
      name: 'Change on the previous period',
      definition: 'This period against the previous period, as a percent of the previous period.',
      valueText: totals.changePct === null ? 'No figure' : fmtChange(totals.changePct),
    }),
  ];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

type PlanRow = readonly [name: string, label: string, properties: readonly string[]];

/** Each pack's events, in its own language. `unplanned` is deliberately not in the plan. */
const PLAN_VOCABULARY: Record<DemoPackId, { B2B: PlanRow[]; B2C: PlanRow[]; unplanned: string }> = {
  default: {
    B2B: [
      ['analyst_report_downloaded', 'Analyst report downloaded', ['report_id', 'job_role']],
      ['security_webinar_attended', 'Security webinar attended', ['minutes_watched', 'webinar_id']],
      ['trial_environment_started', 'Trial environment started', ['plan', 'region']],
      ['solution_engineer_requested', 'Solution engineer requested', ['topic', 'company_size']],
    ],
    B2C: [
      ['spec_comparison_viewed', 'Spec comparison viewed', ['dwell_seconds', 'product_id']],
      ['trade_in_quote_started', 'Trade-in quote started', ['quote_value', 'device_model']],
      ['newsletter_opened', 'Newsletter opened', ['open_hour', 'edition']],
      ['seasonal_offer_redeemed', 'Seasonal offer redeemed', ['basket_value', 'offer_id']],
    ],
    unplanned: 'loyalty_tier_changed',
  },
  renewable: {
    B2B: [
      ['test_report_downloaded', 'Test report downloaded', ['report_id', 'standard']],
      ['tender_pack_requested', 'Tender pack requested', ['programme', 'company_size']],
      ['reference_site_viewed', 'Reference installation viewed', ['dwell_seconds', 'site_id']],
      ['site_visit_booked', 'Site visit booked', ['site_id', 'attendees']],
    ],
    B2C: [
      ['savings_calculator_completed', 'Savings calculator completed', ['monthly_saving', 'roof_size']],
      ['installer_quote_requested', 'Installer quote requested', ['quote_value', 'postcode_area']],
      ['assurance_statement_viewed', 'Assurance statement viewed', ['dwell_seconds', 'document_id']],
      ['finance_option_compared', 'Finance option compared', ['term_months', 'deposit_value']],
    ],
    unplanned: 'outage_alert_subscribed',
  },
  cloud: {
    B2B: [
      ['docs_reference_viewed', 'Reference docs viewed', ['dwell_seconds', 'api_version']],
      ['pricing_calculator_used', 'Pricing calculator used', ['estimate_value', 'workload']],
      ['certification_scope_downloaded', 'Certification scope downloaded', ['standard', 'region']],
      ['migration_assessment_requested', 'Migration assessment requested', ['estate_size', 'company_size']],
    ],
    B2C: [
      ['free_tier_signed_up', 'Free tier signed up', ['referrer', 'plan']],
      ['quickstart_completed', 'Quickstart completed', ['minutes_taken', 'language']],
      ['credits_redeemed', 'Credits redeemed', ['credit_value', 'programme']],
      ['usage_alert_opened', 'Usage alert opened', ['spend_value', 'alert_id']],
    ],
    unplanned: 'credit_expiry_warned',
  },
  lifesciences: {
    B2B: [
      ['congress_abstract_viewed', 'Congress abstract viewed', ['dwell_seconds', 'abstract_id']],
      ['medical_information_requested', 'Medical information requested', ['topic', 'response_hours']],
      ['hta_dossier_downloaded', 'HTA dossier downloaded', ['dossier_id', 'market']],
      ['formulary_pack_requested', 'Formulary pack requested', ['committee', 'company_size']],
    ],
    B2C: [
      ['counter_guide_downloaded', 'Counter guide downloaded', ['guide_id', 'store_type']],
      ['patient_leaflet_viewed', 'Patient leaflet viewed', ['dwell_seconds', 'leaflet_id']],
      ['safety_update_opened', 'Safety update opened', ['update_id', 'open_hour']],
      ['side_effect_route_opened', 'Side effect route opened', ['route', 'referrer']],
    ],
    unplanned: 'pathway_board_referred',
  },
  /* Meridian: retailer trade accounts (B2B) and shoppers (B2C), with the data set's own key names as properties. Behaviour is typed in the data set because there is no event feed yet. */
  cpg: {
    B2B: [
      ['promotion_calendar_confirmed', 'Promotion calendar confirmed', ['promo_id', 'retailer_id']],
      ['listing_proposal_viewed', 'Listing proposal viewed', ['sku_code', 'retailer_id']],
      ['planogram_downloaded', 'Planogram downloaded', ['store_id', 'category']],
      ['trade_portal_order_placed', 'Trade portal order placed', ['units_shipped', 'partner_id']],
    ],
    B2C: [
      ['add_to_cart', 'Added to cart', ['sku_code', 'basket_value']],
      ['promo_code_redeemed', 'Promo code redeemed', ['promo_code', 'retailer_id']],
      ['sample_requested', 'Sample requested', ['store_id', 'sku_code']],
      ['routine_content_viewed', 'Routine content viewed', ['dwell_seconds', 'content_id']],
    ],
    unplanned: 'refill_reminder_opened',
  },
  /* Harbourline: booking and venue events for guests (B2C) and corporate and event buyers (B2B). */
  hospitality: {
    B2B: [
      ['venue_capability_viewed', 'Venue capability viewed', ['dwell_seconds', 'venue_id']],
      ['quote_request_submitted', 'Quote request submitted', ['delegates', 'event_date']],
      ['site_visit_requested', 'Site visit requested', ['venue_id', 'attendees']],
      ['corporate_rate_enquiry_sent', 'Corporate rate enquiry sent', ['nights', 'company_size']],
    ],
    B2C: [
      ['rate_calendar_viewed', 'Rate calendar viewed', ['dwell_seconds', 'property_id']],
      ['booking_started', 'Booking started', ['nights', 'room_type']],
      ['loyalty_signup_completed', 'Loyalty sign-up completed', ['referrer', 'market']],
      ['package_addon_selected', 'Package add-on selected', ['addon_value', 'package_id']],
    ],
    unplanned: 'mobile_key_activated',
  },
  /* Halvern: events from the data set's services and the consumer journey JRN-02. */
  itservices: {
    B2B: [
      ['service_review_booked', 'Service review booked', ['account_tier', 'brand']],
      ['assessment_requested', 'Cloud Migration Assessment requested', ['estate_size', 'market']],
      ['compliance_sheet_downloaded', 'ISO 27001 compliance sheet downloaded', ['sector', 'market']],
      ['webinar_registered', 'Webinar registered', ['topic', 'language']],
    ],
    B2C: [
      ['trial_started', 'Home Connect Plus trial started', ['channel', 'postcode_area']],
      ['plan_upgraded', 'Plan upgraded', ['from_plan', 'to_plan']],
      ['preferences_updated', 'Marketing preferences updated', ['brand', 'channel']],
      ['connection_check_run', 'Connection check run', ['result', 'device']],
    ],
    unplanned: 'router_reboot_requested',
  },
};

function buildTrackingPlan(pack: DemoPackId): TrackingPlanEntry[] {
  const vocabulary = PLAN_VOCABULARY[pack];
  const rows = (applies: 'B2B' | 'B2C', list: PlanRow[]): Omit<TrackingPlanEntry, 'id'>[] =>
    list.map(([name, label, properties]) => ({ name, label, applies, properties: [...properties] }));
  return [
    { name: ENGAGEMENT_EVENT, label: 'Engaged session', applies: 'both' as const, properties: ['session_seconds', 'channel'] },
    ...rows('B2B', vocabulary.B2B),
    ...rows('B2C', vocabulary.B2C),
  ].map((entry, index) => ({ ...entry, id: `TRK-${String(index + 1).padStart(3, '0')}` }));
}

/* Each persona's first event carries the seeded drift, so its threshold is fixed. */
const SEED_THRESHOLDS = [25, 20, 30] as const;
const EVENTS_PER_PERSONA = 3;
const seriesId = (personaId: string, brandId: string, eventName: string): string =>
  `SER-${personaId}-${brandId}-${eventName}`;

function buildEvents(profiles: readonly PersonaProfile[], plan: readonly TrackingPlanEntry[]): EventDefinition[] {
  return profiles.flatMap((profile, index) => {
    const pool = plan.filter((entry) => entry.applies === profile.businessModel);
    return SEED_THRESHOLDS.slice(0, EVENTS_PER_PERSONA).map((threshold, offset) => {
      const entry = pool[(index + offset) % pool.length];
      return {
        id: `EVD-${String(index * EVENTS_PER_PERSONA + offset + 1).padStart(3, '0')}`,
        personaId: profile.id,
        name: entry.name,
        property: entry.properties[0],
        threshold,
        status: 'Active' as const,
      };
    });
  });
}

/** Seasonal, noisy and gently trending, but never near a seeded threshold on its own. */
function weeklyCounts(key: string, shape: (week: number) => number = () => 1): number[] {
  const base = 60 + stableFraction(key) * 340;
  const phase = stableFraction(`${key}-phase`) * Math.PI * 2;
  const slope = (stableFraction(`${key}-slope`) - 0.5) * 0.004;
  return Array.from({ length: SERIES_WEEKS }, (_, week) => {
    const seasonal = 1 + 0.05 * Math.sin(week / 3 + phase);
    const noise = 1 + (stableFraction(`${key}-${week}`) - 0.5) * 0.08;
    return Math.round(base * seasonal * noise * (1 + slope * week) * shape(week));
  });
}

/* Two runs with a recovery between them: the first is acknowledged, the second is the
   alert, so a re-fire is on screen from first load. All weeks sit after the baseline. */
const driftShape = (week: number): number => {
  if (week >= 16 && week <= 18) return 0.62;
  return week >= SERIES_WEEKS - 3 ? 0.6 : 1;
};
/* One week beyond the threshold, which must not alert. */
const watchShape = (week: number): number => (week === SERIES_WEEKS - 1 ? 1.5 : 1);

function buildSeries(
  profiles: readonly PersonaProfile[],
  events: readonly EventDefinition[],
  picks: { noDataId: string; driftingId: string; driftingBrandId: string; watchingId: string },
): PersonaEventSeries[] {
  const firstWeekEnding = addDays(lastFullWeekEnding(), -(SERIES_WEEKS - 1) * 7);
  return profiles
    .filter((profile) => profile.id !== picks.noDataId)
    .flatMap((profile) => {
      const own = activeEvents(profile.id, events);
      return profile.behaviour.flatMap((behaviour, brandIndex) =>
        own.map((event, eventIndex) => {
          const first = eventIndex === 0;
          const drifting = first && profile.id === picks.driftingId && behaviour.brandId === picks.driftingBrandId;
          const watching = first && brandIndex === 0 && profile.id === picks.watchingId;
          const id = seriesId(profile.id, behaviour.brandId, event.name);
          return {
            id,
            personaId: profile.id,
            brandId: behaviour.brandId,
            eventName: event.name,
            weekly: weeklyCounts(id, drifting ? driftShape : watching ? watchShape : undefined),
            firstWeekEnding,
            simulatedWeeks: 0,
          };
        }),
      );
    });
}

function buildLeadFacts(pack: DemoPackId, plan: readonly TrackingPlanEntry[]): LeadFacts[] {
  const { accounts } = getAccountsSeed(pack);
  const { relationships } = getCustomerDataSeed(pack);
  const pool = plan.filter((entry) => entry.applies === 'B2B');
  return getAutomationSeed(pack).leads.map((lead) => {
    const relationship = relationships.find((r) => r.id === lead.relationshipId);
    const account = accounts.find((a) => a.id === lead.accountId);
    /* A busier lead has more events, so the rule sets land near M7.2's scores. */
    const count = 2 + Math.round((lead.score / 100) * 4 + stableFraction(`${lead.id}-n`) * 2);
    return {
      id: lead.id,
      personaId: relationship ? personaOf(relationship, pack).personaId : '',
      sizeBand: account ? sizeBand(account.employees) : '',
      accountTier: account?.tier ?? '',
      activity: Array.from({ length: count }, (_, index) => {
        const key = `${lead.id}-act-${index}`;
        const ageDays = 1 + stableFraction(`${key}-age`) * 60;
        return {
          eventName: pool[Math.floor(stableFraction(key) * pool.length)].name,
          at: new Date(DEMO_NOW_MS - ageDays * DAY_MS).toISOString(),
        };
      }),
    };
  });
}

const ROLE_POINTS: ProfileRule[] = [
  { attribute: 'Role type', value: 'Buyer', points: 18 },
  { attribute: 'Role type', value: 'Champion', points: 14 },
  { attribute: 'Role type', value: 'Technical evaluator', points: 12 },
  { attribute: 'Role type', value: 'End user', points: 6 },
];
const SIZE_POINTS: ProfileRule[] = [
  { attribute: 'Company size', value: 'Enterprise', points: 14 },
  { attribute: 'Company size', value: 'Large', points: 10 },
  { attribute: 'Company size', value: 'Mid-market', points: 6 },
];

function buildRuleSets(
  plan: readonly TrackingPlanEntry[],
  inputs: ScoringInputs,
  analystId: string,
  adminId: string,
): Pick<PersonasSeed, 'ruleSets' | 'approvals'> {
  const events = plan.filter((entry) => entry.applies === 'B2B').map((entry) => entry.name);
  const published: ScoringRuleSet = {
    id: 'RST-001',
    name: 'Core lead score',
    brandId: '',
    status: 'Published',
    revision: 3,
    behaviourRules: events.map((eventName, index) => ({ eventName, points: 9 + index * 4 })),
    profileRules: [...ROLE_POINTS, ...SIZE_POINTS],
    scoreCap: MAX_SCORE,
    halfLifeDays: 45,
    authorStakeholderId: analystId,
    updatedAt: isoDaysAgo(24),
    publishedAt: isoDaysAgo(19),
    publishedByStakeholderId: adminId,
  };
  /* Weighted towards the late events, so leads move both ways. No approval record on purpose. */
  const draft: ScoringRuleSet = {
    ...published,
    id: 'RST-002',
    name: 'Core lead score, intent weighted',
    status: 'Draft',
    revision: 1,
    behaviourRules: events.map((eventName, index) => ({ eventName, points: 5 + index * 7 })),
    profileRules: [...ROLE_POINTS, ...SIZE_POINTS, { attribute: 'Account tier', value: 'Tier 1', points: 6 }],
    scoreCap: 95,
    halfLifeDays: 45,
    updatedAt: isoDaysAgo(2),
    publishedAt: null,
    publishedByStakeholderId: '',
  };
  return {
    ruleSets: [published, draft],
    approvals: [
      {
        id: 'RSA-001',
        ruleSetId: published.id,
        revision: published.revision,
        decision: 'Approved',
        approverStakeholderId: adminId,
        approverRole: 'Platform Admin',
        at: isoDaysAgo(20),
        note: 'Reviewed against the preview. Keep the cap at 100.',
        preview: previewCounts(previewRuleSet(published, inputs)),
      },
    ],
  };
}

function isoDaysAgo(days: number): string {
  return new Date(DEMO_NOW_MS - days * DAY_MS).toISOString();
}

function stakeholderOf(db: SeedDB, role: AppRole): string {
  return db.stakeholders.find((s) => s.role === role)?.id ?? db.stakeholders[0].id;
}

const cache = new Map<DemoPackId, PersonasSeed>();

export function getPersonasSeed(pack: DemoPackId = activeDemoPackId()): PersonasSeed {
  const cached = cache.get(pack);
  if (cached) return cached;

  const db = getPackDB(pack);
  const profiles = getBrandMarketSeed(pack).personas;
  const trackingPlan = buildTrackingPlan(pack);
  const analystId = stakeholderOf(db, MARKETING_ANALYST_ROLE);
  const adminId = stakeholderOf(db, 'Platform Admin');

  /* The picks follow each pack's own drift notes, with no name or id assumed. */
  const noData = profiles[profiles.length - 1];
  const rest = profiles.filter((p) => p.id !== noData.id);
  const noted = new Set(db.customerPersonas.filter((p) => p.driftSignal).map((p) => p.id));
  const drifting = rest.find((p) => noted.has(p.id)) ?? rest[0];
  const watching = rest.find((p) => p.id !== drifting.id) ?? rest[0];
  const driftingBrandId = drifting.behaviour[0].brandId;
  const quietBrandId = drifting.behaviour[1]?.brandId ?? driftingBrandId;

  const baseEvents = buildEvents(profiles, trackingPlan);
  const series = buildSeries(profiles, baseEvents, {
    noDataId: noData.id,
    driftingId: drifting.id,
    driftingBrandId,
    watchingId: watching.id,
  });

  const undefinedEvent: EventDefinition = {
    id: `EVD-${String(baseEvents.length + 1).padStart(3, '0')}`,
    personaId: drifting.id,
    name: PLAN_VOCABULARY[pack].unplanned,
    property: 'source_channel',
    threshold: 25,
    status: 'Draft',
  };

  const driftingEvent = activeEvents(drifting.id, baseEvents)[0];
  const driftingSeries = series.find(
    (s) => s.personaId === drifting.id && s.brandId === driftingBrandId && s.eventName === driftingEvent.name,
  );
  const firstCrossing = crossingsOf(driftingSeries?.weekly ?? [], driftingEvent.threshold)[0];
  const acknowledgedKey = crossingKey(driftingSeries?.id ?? '', firstCrossing?.startWeek ?? 0);
  const decisions: DriftDecision[] = [
    {
      id: 'DRD-001',
      ...driftDecision(
        { id: acknowledgedKey, personaId: drifting.id, brandId: driftingBrandId, eventName: driftingEvent.name },
        'Acknowledged',
        drifting.ownerStakeholderId,
        'Short dip around a campaign pause. No change to the definition.',
        isoDaysAgo(40),
      ),
    },
  ];

  const noDataBrandId = noData.behaviour[0].brandId;
  const typed: TypedBehaviour[] = [
    {
      id: typedRecordId(noData.id, noDataBrandId),
      personaId: noData.id,
      brandId: noDataBrandId,
      values: { summary: db.customerPersonas.find((p) => p.id === noData.id)?.behavioral ?? '' },
      enteredByStakeholderId: analystId,
      enteredOn: isoDaysAgo(30).slice(0, 10),
    },
  ];

  const leadFacts = buildLeadFacts(pack, trackingPlan);
  const inputs: ScoringInputs = { leads: getAutomationSeed(pack).leads, facts: leadFacts, profiles };
  const { ruleSets, approvals } = buildRuleSets(trackingPlan, inputs, analystId, adminId);

  const built: PersonasSeed = {
    trackingPlan,
    events: [...baseEvents, undefinedEvent],
    series,
    typed,
    decisions,
    ruleSets,
    approvals,
    leadFacts,
    cases: {
      driftingPersonaId: drifting.id,
      driftingBrandId,
      quietBrandId,
      driftingEvent: driftingEvent.name,
      acknowledgedKey,
      watchingPersonaId: watching.id,
      noDataPersonaId: noData.id,
      undefinedEventId: undefinedEvent.id,
      publishedRuleSetId: ruleSets[0].id,
      draftRuleSetId: ruleSets[1].id,
    },
  };
  cache.set(pack, built);
  return built;
}

/** Every link in the module's seed. Empty means healthy. */
export function assertPersonaLinks(seed: PersonasSeed, db: SeedDB): string[] {
  const problems: string[] = [];
  const personaIds = new Set(db.customerPersonas.map((p) => p.id));
  const brandIds = new Set(db.brands.map((b) => b.id));
  const stakeholderIds = new Set(db.stakeholders.map((s) => s.id));
  for (const event of seed.events) {
    if (!personaIds.has(event.personaId)) problems.push(`${event.id} -> persona`);
  }
  for (const row of seed.series) {
    if (!personaIds.has(row.personaId)) problems.push(`${row.id} -> persona`);
    if (!brandIds.has(row.brandId)) problems.push(`${row.id} -> brand`);
  }
  for (const decision of seed.decisions) {
    if (!stakeholderIds.has(decision.actorStakeholderId)) problems.push(`${decision.id} -> actor`);
  }
  for (const set of seed.ruleSets) {
    if (set.brandId && !brandIds.has(set.brandId)) problems.push(`${set.id} -> brand`);
    if (!stakeholderIds.has(set.authorStakeholderId)) problems.push(`${set.id} -> author`);
    for (const rule of set.behaviourRules) {
      if (!planEntry(rule.eventName, seed.trackingPlan)) problems.push(`${set.id} -> ${rule.eventName}`);
    }
  }
  for (const approval of seed.approvals) {
    if (!seed.ruleSets.some((r) => r.id === approval.ruleSetId)) problems.push(`${approval.id} -> rule set`);
  }
  return problems;
}
