/**
 * M5.2 Journey and Cross-Channel Orchestration: the journey builder, entry rules,
 * frequency caps, the consent gate, holdouts, simulated runs and the journey report.
 *
 * Every rule and acceptance check lives here as a pure function, so a test can
 * prove it and the page only calls it. Consent is never decided here: each send
 * goes through `consentDecision`, reading `graphConsent`, so a withdrawal on a
 * merged profile still stops its survivor. Channels and assets come only from
 * `selectableChannels` and `pickableAssets`.
 *
 * Nothing leaves the browser. No message is ever sent: a simulated day writes a
 * local ledger row for each decision and the page labels it as simulated. The
 * demo clock does not move, so each run keeps a simulated day counted from it, and
 * a brand's active journeys step together. A cap counts a profile's messages across
 * journeys, so decisions have to happen in date order for it to hold.
 *
 * These journeys are a new collection. The `/journeys` page and its seed stay as
 * they are: this module copies `db.journeys` into its own step model and adds a
 * short consumer journey, a long account journey and a draft above its daily limit.
 *
 * Seeded states exist so each acceptance check has something to show:
 *   - a draft with a step missing its channel and a step missing its asset (FR-5.2.01)
 *   - a draft whose entry rule goes over its daily limit (FR-5.2.02)
 *   - a short journey with more messages than the cap allows (FR-5.2.03)
 *   - profiles with withdrawn consent inside running journeys (FR-5.2.04)
 *   - launched journeys, whose holdout is locked (FR-5.2.05)
 *   - events that match no profile in the journey (FR-5.2.06)
 *   - accounts held at a procurement step, and accounts past it (SC-08)
 *
 * Determinism: `stableFraction` hashes record keys and every date counts back from
 * the demo clock. Seeded history comes from the same simulation as a live run, so
 * the seed cannot show a row the gates would have stopped.
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import type { Journey, JourneyNode, Notification, SeedDB } from '@/data/types';
import { narrowestHolder } from '@/data/enterprise/orgApproval';
import { fmtDate } from '@/lib/format';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import type { AppRole } from '@/lib/rbac';
import { getAccountsSeed } from './accounts';
import {
  getChannelCreativeSeed,
  pickableAssets,
  selectableChannels,
  type ChannelRegisterEntry,
  type ManagedAsset,
} from './channelCreative';
import {
  EVENT_WINDOW_DAYS,
  audienceMembers,
  eventTimeline,
  getCustomersSeed,
  graphConsent,
  personaOf,
  survivorOfMerged,
  type AudienceContext,
  type CdpAudience,
  type MergeRecord,
} from './customers';
import {
  consentDecision,
  getCustomerDataSeed,
  type ConsentChannel,
  type ConsentRecord,
  type EnforcementLogEntry,
  type Individual,
} from './customerData';
import { businessModelOf, getEnterpriseDB, showsAccounts, showsHouseholds } from './index';
import { testResult, type TestArm, type TestResult } from './loop';
import { eventLabel, getPersonasSeed, type PersonaEventSeries, type TrackingPlanEntry } from './personas';
import type { GovernedTileView } from './scorecard';
import { stableFraction } from './strategy';
import type { BusinessModel, EnterpriseDB, MeasureUnit } from './types';
import { brandLabel } from '@/data/enterprise/accessUsers';
import { freezeRefusal, type FreezeIncident } from '@/lib/crisisFreeze';

/* ------------------------------------------------------------------ */
/* Collections, roles and constants                                    */
/* ------------------------------------------------------------------ */

export const ORCHESTRATION_COLLECTIONS = {
  journeys: 'orchestration.journeys',
  runs: 'orchestration.runs',
  ledger: 'orchestration.sendLedger',
  accountEvents: 'orchestration.accountEvents',
  capPolicies: 'orchestration.capPolicies',
} as const;

/** The spec's lifecycle marketing manager. */
export const LIFECYCLE_MANAGER_ROLE: AppRole = 'Campaign Manager';
/** The spec's journey designer. */
export const JOURNEY_DESIGNER_ROLES: readonly AppRole[] = ['Campaign Manager', 'Internal Comms Manager'];
/** The spec's legal reviewer, who reviews consent rules. */
export const LEGAL_REVIEW_ROLE: AppRole = 'Legal/Compliance Reviewer';

/**
 * Whether the role edits any journey at all. A per-record right sits under it: ORCH-001,
 * the Internal Comms Manager edits employee journeys only (`journeyEditRefusal`).
 */
export const canEditJourneys = (role: AppRole): boolean =>
  role === LIFECYCLE_MANAGER_ROLE || JOURNEY_DESIGNER_ROLES.includes(role);

/* ------------------------------------------------------------------ */
/* ORCH-001. Whose journeys each designer may change                   */
/* ------------------------------------------------------------------ */

const EMPLOYEE_DESIGNER_ROLE: AppRole = 'Internal Comms Manager';
const BRAND_MANAGER_ROLE: AppRole = 'Brand Manager';

type JourneyDirectory = Pick<SeedDB, 'journeys' | 'audiences'>;

/**
 * An employee journey: one copied from a pack journey whose audience is the people
 * directory (an employee audience). A journey built here enters from a CDP audience, which
 * holds consumers, so it is a consumer brand's journey.
 */
export function isEmployeeJourney(journey: Pick<OrchestrationJourney, 'sourceJourneyId'>, db: JourneyDirectory): boolean {
  const source = db.journeys.find((j) => j.id === journey.sourceJourneyId);
  return Boolean(source) && db.audiences.find((a) => a.id === source?.audienceId)?.audienceKind === 'employee';
}

export const JOURNEY_EMPLOYEE_ONLY_REFUSAL =
  "Consumer brands' journeys are created, edited, capped and deleted by the Campaign Manager; the Internal Communications Manager edits employee journeys only.";
export const journeyReadOnlyRefusal = (role: string): string => `The ${role} reads journeys only.`;

/** Why this role may not edit, version, run or delete this journey, or `null`. */
export function journeyEditRefusal(
  role: AppRole,
  journey: Pick<OrchestrationJourney, 'sourceJourneyId'>,
  db: JourneyDirectory,
): string | null {
  if (role === LIFECYCLE_MANAGER_ROLE) return null;
  if (role === EMPLOYEE_DESIGNER_ROLE) return isEmployeeJourney(journey, db) ? null : JOURNEY_EMPLOYEE_ONLY_REFUSAL;
  return journeyReadOnlyRefusal(role);
}

export const canEditJourney = (
  role: AppRole,
  journey: Pick<OrchestrationJourney, 'sourceJourneyId'>,
  db: JourneyDirectory,
): boolean => journeyEditRefusal(role, journey, db) === null;

/** "New journey" enters from a CDP audience, which holds consumers: the lifecycle manager's. */
export const canCreateJourneys = (role: AppRole): boolean => role === LIFECYCLE_MANAGER_ROLE;

/**
 * A brand's frequency cap governs every journey of that brand, so only someone who may edit
 * all of them saves it: the lifecycle manager, or the Internal Comms Manager on a brand
 * whose journeys are all employee journeys.
 */
export function capEditRefusal(
  role: AppRole,
  brandId: string,
  journeys: readonly Pick<OrchestrationJourney, 'brandId' | 'sourceJourneyId'>[],
  db: JourneyDirectory,
): string | null {
  if (role === LIFECYCLE_MANAGER_ROLE) return null;
  if (role !== EMPLOYEE_DESIGNER_ROLE) return journeyReadOnlyRefusal(role);
  const own = journeys.filter((j) => j.brandId === brandId);
  return own.length > 0 && own.every((j) => isEmployeeJourney(j, db)) ? null : JOURNEY_EMPLOYEE_ONLY_REFUSAL;
}

export const JOURNEY_DELETE_LAUNCHED_REFUSAL = 'Only a draft that has never launched can be deleted.';

/** Why this role may not delete this journey, or `null`. */
export function journeyDeleteRefusal(
  role: AppRole,
  journey: Pick<OrchestrationJourney, 'sourceJourneyId' | 'status' | 'launchedAt'>,
  db: JourneyDirectory,
): string | null {
  return (
    journeyEditRefusal(role, journey, db) ??
    (journey.status !== 'Draft' || journey.launchedAt !== '' ? JOURNEY_DELETE_LAUNCHED_REFUSAL : null)
  );
}

/** "<person> deleted the draft journey Refill pouch pre-launch, UK on Oct 31, 2026." */
export const journeyDeletedMessage = (actorName: string, journey: Pick<OrchestrationJourney, 'name'>, at: string): string =>
  `${actorName} deleted the draft journey ${journey.name} on ${fmtDate(at)}.`;

/**
 * One bell item each for the journey's owner and its brand's own Brand Manager. `seq` keeps
 * ids apart when a reused journey id is deleted again; the page passes the notification count.
 */
export function journeyDeletedNotices(input: {
  journey: Pick<OrchestrationJourney, 'id' | 'name' | 'brandId' | 'ownerStakeholderId'>;
  actorName: string;
  people: readonly { id: string; role: string; brandIds: readonly string[] }[];
  at: string;
  seq: number;
}): Notification[] {
  const { journey, actorName, people, at, seq } = input;
  const brandManager = narrowestHolder(
    people.filter((p) => p.role === BRAND_MANAGER_ROLE && p.brandIds.includes(journey.brandId)),
  );
  const recipients = [...new Set([journey.ownerStakeholderId, brandManager?.id].filter((id): id is string => Boolean(id)))];
  const message = journeyDeletedMessage(actorName, journey, at);
  return recipients.map((recipientStakeholderId) => ({
    id: `NTF-ORCH-${journey.id}-${seq}-${recipientStakeholderId}`,
    recipientStakeholderId,
    notifKind: 'assignment',
    subjectEntity: 'Journey',
    subjectId: journey.id,
    message,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  }));
}
export const canReviewConsent = (role: AppRole): boolean => role === LEGAL_REVIEW_ROLE;

const DAY_MS = 86_400_000;
export const DEFAULT_DAILY_LIMIT = 25;
export const MAX_HOLDOUT_PCT = 50;
/** SC-08. A journey this long or longer, or one that waits on an account, is a long cycle. */
export const LONG_CYCLE_DAYS = 30;
export const SIMULATE_DAY_OPTIONS = [1, 7, 30] as const;
/** Simulated goal rates. A profile that received nothing converts at the holdout rate. */
export const GOAL_RATE = { journey: 0.6, holdout: 0.3 } as const;

export type DraftErrors = Record<string, string | undefined>;
export const hasErrors = (errors: DraftErrors): boolean => Object.values(errors).some(Boolean);

/** Percentages show one decimal place. */
export const fmtPercent = (percent: number): string => `${percent.toFixed(1)}%`;
export const fmtDays = (days: number): string => `${days.toFixed(1)} days`;

/** An integer day counted from the demo clock. Zero is now, negative is history. */
export const msOfDay = (day: number): number => DEMO_NOW_MS + day * DAY_MS;
export const isoOfDay = (day: number): string => new Date(msOfDay(day)).toISOString();
export const dateOfDay = (day: number): string => isoOfDay(day).slice(0, 10);

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

export type StepKind = 'stage' | 'message' | 'wait' | 'event-wait' | 'split' | 'exit';
export type WaitUnit = 'days' | 'weeks' | 'months';

export const WAIT_UNITS: readonly WaitUnit[] = ['days', 'weeks', 'months'];
const WAIT_UNIT_DAYS: Record<WaitUnit, number> = { days: 1, weeks: 7, months: 30 };

export const STEP_KINDS: readonly { kind: StepKind; label: string; hint: string }[] = [
  { kind: 'stage', label: 'Stage', hint: 'Starts a new stage on the canvas.' },
  { kind: 'message', label: 'Message', hint: 'Sends one asset on one channel.' },
  { kind: 'wait', label: 'Wait', hint: 'Holds a profile for days, weeks or months.' },
  { kind: 'event-wait', label: 'Event wait', hint: 'Pauses until an account-level event is recorded.' },
  { kind: 'split', label: 'Decision split', hint: 'Sends the rest down another path.' },
  { kind: 'exit', label: 'Exit point', hint: 'Ends the journey for a profile.' },
];

/** SC-08. Account events exist only where accounts do. */
export function stepKindsFor(model: BusinessModel): typeof STEP_KINDS {
  return STEP_KINDS.filter((k) => k.kind !== 'event-wait' || showsAccounts(model));
}

export const stepKindLabel = (kind: StepKind): string => STEP_KINDS.find((k) => k.kind === kind)?.label ?? kind;

/** One shape for every kind, so a step can be stored and edited without a union. */
export interface JourneyStep {
  id: string;
  kind: StepKind;
  label: string;
  /** Message: a channel register id. Empty blocks activation (FR-5.2.01). */
  channelId: string;
  /** Message: a managed asset id. Empty blocks activation (FR-5.2.01). */
  assetId: string;
  /** Wait */
  waitAmount: number;
  waitUnit: WaitUnit;
  /** Event wait: an `ACCOUNT_EVENT_TYPES` id. */
  eventTypeId: string;
  /** Split: what the decision asks. */
  condition: string;
  /** Split: share of profiles staying on the main path, in percent. */
  splitPct: number;
  /** Split: where the rest go. Must be a later step. */
  branchStepId: string;
}

export type EntryKind = 'audience' | 'event';
export type EntryEventSource = 'M2.2' | 'M3.3';

/** FR-5.2.02 and M5.2 scenario coverage: entry is per persona where one is named. */
export interface EntryRule {
  kind: EntryKind;
  audienceId: string;
  eventSource: EntryEventSource;
  eventName: string;
  /** Empty means every persona. */
  personaIds: string[];
  dailyLimit: number;
  /** Audience entry: members are admitted over this many days. */
  admitOverDays: number;
}

export type JourneyStatus = 'Draft' | 'Active' | 'Paused' | 'Completed';
export type JourneyOrigin = 'Pack journey' | 'Added for this module' | 'Created here';

export interface OverLimitConfirmation {
  byStakeholderId: string;
  /** ISO timestamp */
  at: string;
  perDay: number;
  limit: number;
}

export interface ConsentReview {
  byStakeholderId: string;
  /** ISO timestamp */
  at: string;
}

export interface OrchestrationJourney {
  id: string;
  name: string;
  /** A journey is owned by one brand. It may use an audience shared with that brand. */
  brandId: string;
  /** Region ids. Empty means every region. */
  regionIds: string[];
  ownerStakeholderId: string;
  version: number;
  status: JourneyStatus;
  origin: JourneyOrigin;
  /** The `db.journeys` record this was copied from, when it was. */
  sourceJourneyId: string;
  steps: JourneyStep[];
  entry: EntryRule;
  /** FR-5.2.05. Set before launch and kept unchanged. */
  holdoutPct: number;
  /** ISO timestamp. Empty until launch, and never cleared. */
  launchedAt: string;
  overLimit: OverLimitConfirmation | null;
  consentReview: ConsentReview | null;
}

/** A CDP audience has no owner scope, so a share with other brands is held here. */
export interface AudienceShare {
  id: string;
  audienceId: string;
  brandIds: string[];
}

export interface CapLimit {
  maxMessages: number;
  windowDays: number;
}

/** FR-5.2.03. One per brand, because a profile's fatigue does not stop at a journey. */
export interface CapPolicy {
  id: string;
  brandId: string;
  perChannel: CapLimit;
  acrossChannels: CapLimit;
}

export const DEFAULT_CAP: Pick<CapPolicy, 'perChannel' | 'acrossChannels'> = {
  perChannel: { maxMessages: 2, windowDays: 7 },
  acrossChannels: { maxMessages: 3, windowDays: 7 },
};

export const SENT = 'Simulated send';
export const SKIPPED_CONSENT = 'Skipped: consent';
export const SKIPPED_CAP = 'Skipped: frequency cap';
export type LedgerOutcome = typeof SENT | typeof SKIPPED_CONSENT | typeof SKIPPED_CAP;

/** One send decision for one profile. Nothing was sent, whatever the outcome says. */
export interface LedgerEntry {
  id: string;
  /** ISO timestamp on the simulated date */
  at: string;
  journeyId: string;
  stepId: string;
  stepLabel: string;
  brandId: string;
  regionId: string;
  individualId: string;
  channelId: string;
  /** The consent channel the gate read. */
  channel: ConsentChannel;
  assetId: string;
  outcome: LedgerOutcome;
  reason: string;
}

/**
 * The rows one simulate click wrote. Stored together because the audit trail holds
 * 500 records and one row per decision would push everything else out of it.
 */
export interface SendBatch {
  id: string;
  journeyId: string;
  brandId: string;
  /** ISO timestamp on the simulated date */
  at: string;
  entries: LedgerEntry[];
}

export const flattenLedger = (batches: readonly SendBatch[]): LedgerEntry[] => batches.flatMap((b) => b.entries);

export type JourneyArm = 'Journey' | 'Holdout';
export type PositionState = 'In step' | 'Waiting on event' | 'Completed' | 'Dropped' | 'Held out';
export type VisitOutcome = 'next' | 'branch' | 'exit' | 'dropped';

export interface StepVisit {
  stepId: string;
  inDay: number;
  /** Null while the profile is still in the step. */
  outDay: number | null;
  outcome: VisitOutcome | null;
}

/** Where one profile is in one journey. */
export interface JourneyPosition {
  individualId: string;
  /** Empty for a profile with no account. */
  accountId: string;
  regionId: string;
  personaId: string;
  arm: JourneyArm;
  /** Order of entry inside the arm, by unit, so contacts at one account share it. */
  armIndex: number;
  state: PositionState;
  /** Empty for a holdout profile, which never enters a step. */
  stepId: string;
  enteredDay: number;
  visits: StepVisit[];
  sends: number;
  reason: string;
}

/** An event seen for a journey. It counts only if it matches a profile that entered. */
export interface JourneyEvent {
  id: string;
  label: string;
  /** Empty when no key resolved the event to a profile. */
  individualId: string;
  day: number;
}

/** One journey's simulated run. `id` is the journey id. */
export interface JourneyRun {
  id: string;
  journeyId: string;
  brandId: string;
  /** Simulated day the run has reached. */
  day: number;
  positions: JourneyPosition[];
  events: JourneyEvent[];
}

/** SC-08. Account-level events a long journey can pause on. */
export const ACCOUNT_EVENT_TYPES: readonly { id: string; label: string }[] = [
  { id: 'rfp-issued', label: 'Procurement: RFP issued' },
  { id: 'security-review-passed', label: 'Procurement: security review passed' },
  { id: 'procurement-approved', label: 'Procurement: approved' },
  { id: 'contract-signed', label: 'Procurement: contract signed' },
];

export const accountEventLabel = (id: string): string =>
  ACCOUNT_EVENT_TYPES.find((t) => t.id === id)?.label ?? 'No event chosen';

export interface AccountEvent {
  id: string;
  accountId: string;
  brandId: string;
  eventTypeId: string;
  /** ISO timestamp on the simulated date */
  at: string;
  recordedByStakeholderId: string;
}

export interface OrchestrationSeed {
  journeys: OrchestrationJourney[];
  runs: JourneyRun[];
  ledger: SendBatch[];
  accountEvents: AccountEvent[];
  capPolicies: CapPolicy[];
  shares: AudienceShare[];
}

/* ------------------------------------------------------------------ */
/* Context and scope                                                   */
/* ------------------------------------------------------------------ */

/** Everything a rule reads. `consent` is the graph view: build this with `orchestrationContext`. */
export interface OrchestrationContext extends AudienceContext {
  edb: EnterpriseDB;
  audiences: readonly CdpAudience[];
  shares: readonly AudienceShare[];
  series: readonly PersonaEventSeries[];
  trackingPlan: readonly TrackingPlanEntry[];
  channels: readonly ChannelRegisterEntry[];
  assets: readonly ManagedAsset[];
  merges: readonly MergeRecord[];
  accountEvents: readonly AccountEvent[];
  capPolicies: readonly CapPolicy[];
  ledger: readonly LedgerEntry[];
  /** Report R42: the live incidents, whose freeze holds a journey of their brand and market. */
  incidents?: readonly FreezeIncident[];
}

export type ContextParts = Omit<OrchestrationContext, 'consent'> & { consent: readonly ConsentRecord[] };

/** The one way to build a context, so no caller can skip the identity graph. */
export function orchestrationContext(parts: ContextParts): OrchestrationContext {
  return { ...parts, consent: graphConsent(parts.consent, parts.merges) };
}

export function journeyInScope(
  journey: Pick<OrchestrationJourney, 'brandId' | 'regionIds'>,
  brandIds: readonly string[],
  regionId?: string,
): boolean {
  return (
    brandIds.includes(journey.brandId) &&
    (!regionId || journey.regionIds.length === 0 || journey.regionIds.includes(regionId))
  );
}

/* ------------------------------------------------------------------ */
/* FR-5.2.01 Journey canvas                                            */
/* ------------------------------------------------------------------ */

export function newStep(kind: StepKind, id: string, label?: string): JourneyStep {
  return {
    id,
    kind,
    label: label ?? stepKindLabel(kind),
    channelId: '',
    assetId: '',
    waitAmount: kind === 'wait' ? 1 : 0,
    waitUnit: 'days',
    eventTypeId: '',
    condition: '',
    splitPct: kind === 'split' ? 50 : 0,
    branchStepId: '',
  };
}

export function nextStepId(steps: readonly Pick<JourneyStep, 'id'>[]): string {
  const highest = steps.reduce((max, s) => Math.max(max, Number(s.id.replace(/\D/g, '')) || 0), 0);
  return `STP-${String(highest + 1).padStart(2, '0')}`;
}

/** Where a new step lands: after the selected one, or before the closing exits. */
export function insertionIndex(steps: readonly JourneyStep[], selectedId?: string): number {
  const selected = steps.findIndex((s) => s.id === selectedId);
  if (selected >= 0) return selected + 1;
  let index = steps.length;
  while (index > 0 && steps[index - 1].kind === 'exit') index -= 1;
  return index;
}

export function insertStep(steps: readonly JourneyStep[], step: JourneyStep, index: number): JourneyStep[] {
  return [...steps.slice(0, index), step, ...steps.slice(index)];
}

/** `slot` is the gap a step is dropped into, counted on the list before the move. */
export function moveStep(steps: readonly JourneyStep[], stepId: string, slot: number): JourneyStep[] {
  const from = steps.findIndex((s) => s.id === stepId);
  if (from < 0) return [...steps];
  const rest = steps.filter((s) => s.id !== stepId);
  const to = Math.max(0, Math.min(rest.length, slot > from ? slot - 1 : slot));
  return insertStep(rest, steps[from], to);
}

/** A split that pointed at the removed step loses its target, which then blocks activation. */
export function removeStep(steps: readonly JourneyStep[], stepId: string): JourneyStep[] {
  return steps
    .filter((s) => s.id !== stepId)
    .map((s) => (s.branchStepId === stepId ? { ...s, branchStepId: '' } : s));
}

export function patchStep(steps: readonly JourneyStep[], stepId: string, patch: Partial<JourneyStep>): JourneyStep[] {
  return steps.map((s) => (s.id === stepId ? { ...s, ...patch } : s));
}

export interface StepLane {
  id: string;
  title: string;
  /** Flat index of the lane's first step. */
  start: number;
  steps: JourneyStep[];
}

/** Stages divide the canvas: each one opens a lane holding the steps up to the next. */
export function stepLanes(steps: readonly JourneyStep[]): StepLane[] {
  const lanes: StepLane[] = [];
  steps.forEach((step, index) => {
    if (step.kind === 'stage' || lanes.length === 0) {
      lanes.push({ id: step.id, title: step.kind === 'stage' ? step.label : 'Before the first stage', start: index, steps: [] });
    }
    lanes[lanes.length - 1].steps.push(step);
  });
  return lanes;
}

/** What a picker may offer for this brand: FR-5.1.01 and SC-09 through the shared rule. */
export function channelOptions(
  brandId: string,
  ctx: Pick<OrchestrationContext, 'channels' | 'edb'>,
): ChannelRegisterEntry[] {
  return selectableChannels(ctx.channels, businessModelOf(brandId, ctx.edb));
}

/** FR-6.3.02. Expired, held and other brands' assets are never offered. */
export function assetOptions(
  brandId: string,
  ctx: Pick<OrchestrationContext, 'assets'>,
  today: string = TODAY,
): ManagedAsset[] {
  return pickableAssets(ctx.assets, brandId, today);
}

const AD_CHANNEL_KINDS: ReadonlySet<string> = new Set([
  'social', 'abm', 'retail-media', 'affiliate', 'podcast', 'influencer', 'out-of-home', 'partner',
]);

/**
 * X1 holds consent for email, SMS and ads. Paid reach reads ads and SMS reads SMS.
 * Every other channel reaches a named person directly, so it reads the email
 * permission rather than going ungated.
 */
export function consentChannelFor(kind: string): ConsentChannel {
  if (kind === 'sms') return 'SMS';
  return AD_CHANNEL_KINDS.has(kind) ? 'ads' : 'email';
}

export const waitDaysOf = (step: Pick<JourneyStep, 'waitAmount' | 'waitUnit'>): number =>
  step.waitAmount * WAIT_UNIT_DAYS[step.waitUnit];

/** SC-08. The waits a profile sits through. Event waits have no length of their own. */
export function journeyLengthDays(steps: readonly JourneyStep[]): number {
  return steps.reduce((days, s) => days + (s.kind === 'wait' ? waitDaysOf(s) : 0), 0);
}

export type JourneyCycle = 'Short' | 'Long';

export function journeyCycle(steps: readonly JourneyStep[]): JourneyCycle {
  const long = steps.some((s) => s.kind === 'event-wait') || journeyLengthDays(steps) >= LONG_CYCLE_DAYS;
  return long ? 'Long' : 'Short';
}

/** Short cycles read in days and long ones in months. */
export function cycleText(steps: readonly JourneyStep[]): string {
  const days = journeyLengthDays(steps);
  const pauses = steps.filter((s) => s.kind === 'event-wait').length;
  const months = Math.round(days / WAIT_UNIT_DAYS.months);
  const span = journeyCycle(steps) === 'Long' ? `${months} ${months === 1 ? 'month' : 'months'}` : `${days} ${days === 1 ? 'day' : 'days'}`;
  return pauses > 0 ? `${span} plus ${pauses} account ${pauses === 1 ? 'event' : 'events'}` : span;
}

export interface StepProblem {
  stepId: string;
  /** Position on the canvas, from 1. */
  position: number;
  label: string;
  problems: string[];
}

function reachableIds(steps: readonly JourneyStep[]): Set<string> {
  const seen = new Set<string>();
  const queue = steps.slice(0, 1).map((s) => s.id);
  while (queue.length > 0) {
    const id = queue.pop() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    const index = steps.findIndex((s) => s.id === id);
    const step = steps[index];
    if (!step || step.kind === 'exit') continue;
    if (steps[index + 1]) queue.push(steps[index + 1].id);
    if (step.kind === 'split' && step.branchStepId) queue.push(step.branchStepId);
  }
  return seen;
}

/** What stops one step going live. A channel or asset must still be pickable today. */
export function stepProblemsOf(
  step: JourneyStep,
  index: number,
  journey: Pick<OrchestrationJourney, 'brandId' | 'steps'>,
  ctx: Pick<OrchestrationContext, 'channels' | 'assets' | 'edb'>,
  today: string = TODAY,
): string[] {
  const problems: string[] = [];
  if (step.kind === 'message') {
    if (step.channelId === '') problems.push('No channel');
    else if (!channelOptions(journey.brandId, ctx).some((c) => c.id === step.channelId)) {
      problems.push('Channel is not available to this brand');
    }
    if (step.assetId === '') problems.push('No message asset');
    else if (!assetOptions(journey.brandId, ctx, today).some((a) => a.id === step.assetId)) {
      problems.push('Asset is expired, held or owned by another brand');
    }
  }
  if (step.kind === 'wait' && !(step.waitAmount > 0)) problems.push('Set how long to wait');
  if (step.kind === 'event-wait') {
    if (step.eventTypeId === '') problems.push('No account event chosen');
    if (!showsAccounts(businessModelOf(journey.brandId, ctx.edb))) problems.push('This brand has no accounts');
  }
  if (step.kind === 'split') {
    const target = journey.steps.findIndex((s) => s.id === step.branchStepId);
    if (target < 0) problems.push('No path for the rest of the split');
    else if (target <= index) problems.push('The split must lead to a later step');
  }
  return problems;
}

export function journeyStepProblems(
  journey: Pick<OrchestrationJourney, 'brandId' | 'steps'>,
  ctx: Pick<OrchestrationContext, 'channels' | 'assets' | 'edb'>,
  today: string = TODAY,
): StepProblem[] {
  const reachable = reachableIds(journey.steps);
  return journey.steps.flatMap((step, index) => {
    const problems = stepProblemsOf(step, index, journey, ctx, today);
    if (!reachable.has(step.id)) problems.push('No path reaches this step');
    return problems.length > 0 ? [{ stepId: step.id, position: index + 1, label: step.label, problems }] : [];
  });
}

/** Problems with the journey as a whole, which no one step owns. */
export function journeyShapeProblems(steps: readonly JourneyStep[]): string[] {
  const problems: string[] = [];
  if (!steps.some((s) => s.kind === 'message')) problems.push('Add at least one message.');
  if (steps[steps.length - 1]?.kind !== 'exit') problems.push('End the journey with an exit point.');
  return problems;
}

/* ------------------------------------------------------------------ */
/* FR-5.2.02 Entry rules                                               */
/* ------------------------------------------------------------------ */

export const entryAudience = (
  rule: Pick<EntryRule, 'audienceId'>,
  ctx: Pick<OrchestrationContext, 'audiences'>,
): CdpAudience | undefined => ctx.audiences.find((a) => a.id === rule.audienceId);

export function isSharedWith(audienceId: string, brandId: string, shares: readonly AudienceShare[]): boolean {
  return shares.some((s) => s.audienceId === audienceId && s.brandIds.includes(brandId));
}

/** SC-04: a brand's own active audiences, and the ones shared with it. */
export function usableAudiences(
  brandId: string,
  ctx: Pick<OrchestrationContext, 'audiences' | 'shares'>,
): CdpAudience[] {
  return ctx.audiences.filter(
    (a) => a.status === 'Active' && (a.brandId === brandId || isSharedWith(a.id, brandId, ctx.shares)),
  );
}

export interface EntryEventOption {
  key: string;
  source: EntryEventSource;
  name: string;
  label: string;
}

const brandRelationships = (brandId: string, ctx: Pick<OrchestrationContext, 'relationships'>) =>
  ctx.relationships.filter((r) => r.brandId === brandId);

/** Real events only: M2.2's profile timeline and M3.3's tracked events for this brand. */
export function entryEventOptions(
  brandId: string,
  ctx: Pick<OrchestrationContext, 'relationships' | 'series' | 'trackingPlan' | 'pack'>,
): EntryEventOption[] {
  const timeline = eventTimeline(brandRelationships(brandId, ctx), ctx.pack);
  const cdp = [...new Set(timeline.map((e) => e.label))].sort((a, b) => a.localeCompare(b, DEFAULT_LOCALE));
  const tracked = [...new Set(ctx.series.filter((s) => s.brandId === brandId).map((s) => s.eventName))].sort((a, b) =>
    a.localeCompare(b, DEFAULT_LOCALE),
  );
  return [
    ...cdp.map((name): EntryEventOption => ({ key: `M2.2|${name}`, source: 'M2.2', name, label: `${name} (M2.2 profile event)` })),
    ...tracked.map((name): EntryEventOption => ({
      key: `M3.3|${name}`,
      source: 'M3.3',
      name,
      label: `${eventLabel(name, ctx.trackingPlan)} (M3.3 tracked event)`,
    })),
  ];
}

/** Entry rules are per persona: persona is held on the brand relationship. */
function personaFor(individualId: string, brandId: string, ctx: Pick<OrchestrationContext, 'relationships' | 'pack'>): string {
  const row = ctx.relationships.find((r) => r.individualId === individualId && r.brandId === brandId);
  return row ? personaOf(row, ctx.pack).personaId : '';
}

/** The personas this brand's profiles carry, so a rule cannot name one that matches nobody. */
export function brandPersonaIds(brandId: string, ctx: Pick<OrchestrationContext, 'relationships' | 'pack'>): string[] {
  return [...new Set(brandRelationships(brandId, ctx).map((r) => personaOf(r, ctx.pack).personaId))];
}

/** What the entry rules read: a brand, the rule itself and the regions the journey runs in. */
export type EntrySubject = Pick<OrchestrationJourney, 'brandId' | 'entry' | 'regionIds'>;

function eventEntrants(journey: EntrySubject, ctx: OrchestrationContext): Individual[] {
  const { entry, brandId } = journey;
  const rows = brandRelationships(brandId, ctx);
  const ids = new Set(
    entry.eventSource === 'M2.2'
      ? rows.filter((r) => eventTimeline([r], ctx.pack).some((e) => e.label === entry.eventName)).map((r) => r.individualId)
      : rows
          .filter((r) =>
            ctx.series.some(
              (s) => s.brandId === brandId && s.eventName === entry.eventName && s.personaId === personaOf(r, ctx.pack).personaId,
            ),
          )
          .map((r) => r.individualId),
  );
  return ctx.individuals.filter((p) => ids.has(p.id) && !p.anonymised);
}

/** Who the rule admits. Membership reads the journey's brand, so a shared audience stays in it. */
export function entrants(journey: EntrySubject, ctx: OrchestrationContext): Individual[] {
  const { entry, brandId, regionIds } = journey;
  const audience = entryAudience(entry, ctx);
  const people =
    entry.kind === 'audience' ? (audience ? audienceMembers(audience.rule, brandId, ctx) : []) : eventEntrants(journey, ctx);
  return people.filter(
    (p) =>
      (regionIds.length === 0 || regionIds.includes(p.regionId)) &&
      (entry.personaIds.length === 0 || entry.personaIds.includes(personaFor(p.id, brandId, ctx))),
  );
}

export interface VolumeCheck {
  perDay: number;
  entrants: number;
  /** How the figure was reached, in words. */
  basis: string;
  limit: number;
  overLimit: boolean;
  message: string;
}

function eventsPerDay(journey: EntrySubject, ctx: OrchestrationContext): { perDay: number; basis: string } {
  const { entry, brandId, regionIds } = journey;
  if (entry.eventSource === 'M2.2') {
    const inRegion = new Set(
      ctx.individuals.filter((p) => regionIds.length === 0 || regionIds.includes(p.regionId)).map((p) => p.id),
    );
    const rows = brandRelationships(brandId, ctx).filter(
      (r) =>
        inRegion.has(r.individualId) &&
        (entry.personaIds.length === 0 || entry.personaIds.includes(personaOf(r, ctx.pack).personaId)),
    );
    const count = eventTimeline(rows, ctx.pack).filter((e) => e.label === entry.eventName).length;
    return { perDay: count / EVENT_WINDOW_DAYS, basis: `${count} events in the last ${EVENT_WINDOW_DAYS} days` };
  }
  const weekly = ctx.series
    .filter(
      (s) =>
        s.brandId === brandId &&
        s.eventName === entry.eventName &&
        (entry.personaIds.length === 0 || entry.personaIds.includes(s.personaId)),
    )
    .reduce((sum, s) => sum + (s.weekly[s.weekly.length - 1] ?? 0), 0);
  return { perDay: weekly / 7, basis: `${weekly} tracked events in the latest week` };
}

/** FR-5.2.02. The expected daily volume, and whether it goes over the limit. */
export function volumeCheck(journey: EntrySubject, ctx: OrchestrationContext): VolumeCheck {
  const { entry } = journey;
  const count = entrants(journey, ctx).length;
  const over = Math.max(1, entry.admitOverDays);
  const { perDay, basis } =
    entry.kind === 'audience'
      ? { perDay: count / over, basis: `${count} members admitted over ${over} ${over === 1 ? 'day' : 'days'}` }
      : eventsPerDay(journey, ctx);
  const overLimit = perDay > entry.dailyLimit;
  return {
    perDay,
    entrants: count,
    basis,
    limit: entry.dailyLimit,
    overLimit,
    message: overLimit
      ? `This rule would enter about ${perDay.toFixed(1)} profiles a day, above the daily limit of ${entry.dailyLimit}.`
      : `About ${perDay.toFixed(1)} profiles a day, inside the daily limit of ${entry.dailyLimit}.`,
  };
}

export function entryProblems(journey: EntrySubject, ctx: OrchestrationContext): string[] {
  const { entry, brandId } = journey;
  const problems: string[] = [];
  if (entry.kind === 'audience') {
    if (entry.audienceId === '') problems.push('Choose an entry audience.');
    else if (!usableAudiences(brandId, ctx).some((a) => a.id === entry.audienceId)) {
      problems.push('The entry audience is not active or not shared with this brand.');
    }
  } else if (entry.eventName === '') problems.push('Choose an entry event.');
  if (!(entry.dailyLimit > 0)) problems.push('Set a daily limit above zero.');
  if (problems.length === 0 && entrants(journey, ctx).length === 0) problems.push('No profile matches this entry rule.');
  return problems;
}

export function validateWholeNumber(text: string, label: string, min: number, max: number): string | undefined {
  const value = Number(text);
  if (text.trim() === '' || !Number.isInteger(value)) return `Enter ${label} as a whole number.`;
  if (value < min || value > max) return `${label[0].toUpperCase()}${label.slice(1)} must be between ${min} and ${max}.`;
  return undefined;
}

export interface EntryDraft {
  kind: EntryKind;
  audienceId: string;
  /** `source|name`, as `entryEventOptions` keys it. */
  eventKey: string;
  personaIds: string[];
  dailyLimit: string;
  admitOverDays: string;
  holdout: string;
}

export function entryDraftOf(journey: Pick<OrchestrationJourney, 'entry' | 'holdoutPct'>): EntryDraft {
  const { entry } = journey;
  return {
    kind: entry.kind,
    audienceId: entry.audienceId,
    eventKey: entry.eventName ? `${entry.eventSource}|${entry.eventName}` : '',
    personaIds: entry.personaIds,
    dailyLimit: String(entry.dailyLimit),
    admitOverDays: String(entry.admitOverDays),
    holdout: String(journey.holdoutPct),
  };
}

export function entryRuleFromDraft(draft: EntryDraft): EntryRule {
  const [source, ...name] = draft.eventKey.split('|');
  return {
    kind: draft.kind,
    audienceId: draft.kind === 'audience' ? draft.audienceId : '',
    eventSource: source === 'M3.3' ? 'M3.3' : 'M2.2',
    eventName: draft.kind === 'event' ? name.join('|') : '',
    personaIds: draft.personaIds,
    dailyLimit: Number(draft.dailyLimit),
    admitOverDays: Number(draft.admitOverDays),
  };
}

export function validateEntryDraft(draft: EntryDraft): DraftErrors {
  return {
    audienceId: draft.kind === 'audience' && draft.audienceId === '' ? 'Choose the entry audience.' : undefined,
    eventKey: draft.kind === 'event' && draft.eventKey === '' ? 'Choose the entry event.' : undefined,
    dailyLimit: validateWholeNumber(draft.dailyLimit, 'the daily limit', 1, 100_000),
    admitOverDays: validateWholeNumber(draft.admitOverDays, 'the admission period', 1, 90),
    holdout: validateHoldout(draft.holdout),
  };
}

/* ------------------------------------------------------------------ */
/* Activation and FR-5.2.05 holdout                                    */
/* ------------------------------------------------------------------ */

export interface ActivationReport {
  stepProblems: StepProblem[];
  shapeProblems: string[];
  entryProblems: string[];
  /** Report R42: a crisis freeze on the journey's brand and market. */
  freezeProblems: string[];
  volume: VolumeCheck;
  blocked: boolean;
  /** The rule goes over its daily limit, so activation asks first. */
  needsConfirmation: boolean;
}

export function activationReport(journey: OrchestrationJourney, ctx: OrchestrationContext, today: string = TODAY): ActivationReport {
  const stepProblems = journeyStepProblems(journey, ctx, today);
  const shapeProblems = journeyShapeProblems(journey.steps);
  const entry = entryProblems(journey, ctx);
  const volume = volumeCheck(journey, ctx);
  const frozen = journeyFreezeRefusal(journey, ctx);
  const freezeProblems = frozen ? [frozen] : [];
  return {
    stepProblems,
    shapeProblems,
    entryProblems: entry,
    freezeProblems,
    volume,
    blocked: stepProblems.length + shapeProblems.length + entry.length + freezeProblems.length > 0,
    needsConfirmation: volume.overLimit,
  };
}

export interface ActivationStamp {
  /** The simulated day of launch, which the run starts from. */
  day: number;
  byStakeholderId: string;
}

export type ActivationPlan =
  | { ok: true; patch: Partial<OrchestrationJourney>; run: JourneyRun }
  | { ok: false; report: ActivationReport };

export function newRun(journey: Pick<OrchestrationJourney, 'id' | 'brandId'>, day = 0): JourneyRun {
  return { id: journey.id, journeyId: journey.id, brandId: journey.brandId, day, positions: [], events: [] };
}

/** FR-5.2.01 and FR-5.2.02. The page writes only what this returns, so a block is a block. */
export function planActivation(
  journey: OrchestrationJourney,
  ctx: OrchestrationContext,
  stamp: ActivationStamp,
  confirmedOverLimit: boolean,
): ActivationPlan {
  const report = activationReport(journey, ctx);
  if (journey.status !== 'Draft' || report.blocked || (report.needsConfirmation && !confirmedOverLimit)) {
    return { ok: false, report };
  }
  const at = isoOfDay(stamp.day);
  return {
    ok: true,
    patch: {
      status: 'Active',
      launchedAt: at,
      overLimit: report.needsConfirmation
        ? { byStakeholderId: stamp.byStakeholderId, at, perDay: report.volume.perDay, limit: report.volume.limit }
        : null,
    },
    run: newRun(journey, stamp.day),
  };
}

/**
 * Report R42. Why a crisis freeze holds this journey (no activate, no resume), or null: the
 * one rule in src/lib/crisisFreeze.ts, read against the journey's brand, markets, name and steps.
 */
export function journeyFreezeRefusal(
  journey: Pick<OrchestrationJourney, 'name' | 'brandId' | 'regionIds' | 'steps'>,
  ctx: Pick<OrchestrationContext, 'incidents'>,
): string | null {
  return freezeRefusal(
    ctx.incidents ?? [],
    { brandId: journey.brandId, regionIds: journey.regionIds, texts: [journey.name, ...journey.steps.map((s) => s.label)] },
    journey.name,
  );
}

/** A paused journey meets the same step check again: an asset may have expired meanwhile. */
export function resumeProblems(journey: OrchestrationJourney, ctx: OrchestrationContext, today: string = TODAY): StepProblem[] {
  return journey.status === 'Paused' ? journeyStepProblems(journey, ctx, today) : [];
}

export const isEditable = (journey: Pick<OrchestrationJourney, 'status'>): boolean => journey.status === 'Draft';

/** FR-5.2.05. Launch is the line, and it never moves back: pausing does not reopen the size. */
export const holdoutLocked = (journey: Pick<OrchestrationJourney, 'launchedAt'>): boolean => journey.launchedAt !== '';

export function validateHoldout(text: string): string | undefined {
  return validateWholeNumber(text, 'the holdout size', 0, MAX_HOLDOUT_PCT);
}

export type HoldoutPlan = { ok: true; patch: Pick<OrchestrationJourney, 'holdoutPct'> } | { ok: false; error: string };

export function planHoldoutChange(journey: Pick<OrchestrationJourney, 'launchedAt'>, text: string): HoldoutPlan {
  if (holdoutLocked(journey)) return { ok: false, error: 'The holdout cannot be resized after launch.' };
  const error = validateHoldout(text);
  return error ? { ok: false, error } : { ok: true, patch: { holdoutPct: Number(text) } };
}

/** SC-07: holdouts are per account for B2B, per individual for B2C. */
export function holdoutUnit(
  journey: Pick<OrchestrationJourney, 'brandId' | 'steps'>,
  ctx: Pick<OrchestrationContext, 'edb'>,
): MeasureUnit {
  const accountLevel = businessModelOf(journey.brandId, ctx.edb) === 'B2B' || journey.steps.some((s) => s.kind === 'event-wait');
  return accountLevel ? 'account' : 'individual';
}

const unitKeyOf = (position: Pick<JourneyPosition, 'accountId' | 'individualId'>, unit: MeasureUnit): string =>
  unit === 'account' && position.accountId ? position.accountId : position.individualId;

/** A unit keeps its arm for good, and each new unit keeps the holdout at its set share. */
export function assignArm(unitKey: string, holdoutPct: number, arms: ReadonlyMap<string, JourneyArm>): JourneyArm {
  const known = arms.get(unitKey);
  if (known) return known;
  const held = [...arms.values()].filter((arm) => arm === 'Holdout').length;
  return Math.round(((arms.size + 1) * holdoutPct) / 100) > held ? 'Holdout' : 'Journey';
}

/* ------------------------------------------------------------------ */
/* FR-5.2.03 Frequency cap                                             */
/* ------------------------------------------------------------------ */

export function capPolicyFor(brandId: string, policies: readonly CapPolicy[]): CapPolicy {
  return policies.find((p) => p.brandId === brandId) ?? { id: `CAP-${brandId}`, brandId, ...DEFAULT_CAP };
}

export interface CapDraft {
  perChannelMax: string;
  perChannelDays: string;
  acrossMax: string;
  acrossDays: string;
}

export const capDraftOf = (policy: CapPolicy): CapDraft => ({
  perChannelMax: String(policy.perChannel.maxMessages),
  perChannelDays: String(policy.perChannel.windowDays),
  acrossMax: String(policy.acrossChannels.maxMessages),
  acrossDays: String(policy.acrossChannels.windowDays),
});

export function validateCapDraft(draft: CapDraft): DraftErrors {
  const errors: DraftErrors = {
    perChannelMax: validateWholeNumber(draft.perChannelMax, 'the per-channel limit', 1, 50),
    perChannelDays: validateWholeNumber(draft.perChannelDays, 'the per-channel window', 1, 90),
    acrossMax: validateWholeNumber(draft.acrossMax, 'the across-channel limit', 1, 50),
    acrossDays: validateWholeNumber(draft.acrossDays, 'the across-channel window', 1, 90),
  };
  if (!hasErrors(errors) && Number(draft.acrossMax) < Number(draft.perChannelMax)) {
    errors.acrossMax = 'The across-channel limit cannot be below the per-channel limit.';
  }
  return errors;
}

export const capPatchOf = (draft: CapDraft): Pick<CapPolicy, 'perChannel' | 'acrossChannels'> => ({
  perChannel: { maxMessages: Number(draft.perChannelMax), windowDays: Number(draft.perChannelDays) },
  acrossChannels: { maxMessages: Number(draft.acrossMax), windowDays: Number(draft.acrossDays) },
});

export interface CapQuery {
  brandId: string;
  channelId: string;
  atMs: number;
}

export interface CapDecision {
  allowed: boolean;
  reason: string;
}

function sentInWindow(history: readonly LedgerEntry[], query: CapQuery, windowDays: number): LedgerEntry[] {
  const from = query.atMs - windowDays * DAY_MS;
  return history.filter((row) => {
    const at = Date.parse(row.at);
    return row.outcome === SENT && row.brandId === query.brandId && at > from && at <= query.atMs;
  });
}

/** FR-5.2.03. `history` is one profile's ledger. Only messages that passed count towards the cap. */
export function capDecision(query: CapQuery, history: readonly LedgerEntry[], policy: CapPolicy): CapDecision {
  const { perChannel, acrossChannels } = policy;
  const across = sentInWindow(history, query, acrossChannels.windowDays).length;
  if (across >= acrossChannels.maxMessages) {
    return {
      allowed: false,
      reason: `At the cap: ${across} of ${acrossChannels.maxMessages} messages across channels in ${acrossChannels.windowDays} days.`,
    };
  }
  const same = sentInWindow(history, query, perChannel.windowDays).filter((row) => row.channelId === query.channelId).length;
  if (same >= perChannel.maxMessages) {
    return {
      allowed: false,
      reason: `At the cap: ${same} of ${perChannel.maxMessages} messages on this channel in ${perChannel.windowDays} days.`,
    };
  }
  return { allowed: true, reason: 'Under the cap.' };
}

/** One ledger per profile. A merged profile's rows count towards its survivor. */
export function ledgerByProfile(ledger: readonly LedgerEntry[], merges: readonly MergeRecord[]): Map<string, LedgerEntry[]> {
  const byProfile = new Map<string, LedgerEntry[]>();
  for (const row of ledger) {
    const id = survivorOfMerged(row.individualId, merges) ?? row.individualId;
    byProfile.set(id, [...(byProfile.get(id) ?? []), row]);
  }
  return byProfile;
}

export interface ProfileCapStatus {
  across: number;
  /** The busiest channel in its window. */
  busiestChannel: number;
  atCap: boolean;
}

/** Where one profile stands against the brand's cap on a given date, for any channel. */
export function profileCapStatus(
  history: readonly LedgerEntry[],
  brandId: string,
  atMs: number,
  policy: CapPolicy,
): ProfileCapStatus {
  const query = { brandId, channelId: '', atMs };
  const across = sentInWindow(history, query, policy.acrossChannels.windowDays).length;
  const counts = new Map<string, number>();
  for (const row of sentInWindow(history, query, policy.perChannel.windowDays)) {
    counts.set(row.channelId, (counts.get(row.channelId) ?? 0) + 1);
  }
  const busiestChannel = Math.max(0, ...counts.values());
  return { across, busiestChannel, atCap: across >= policy.acrossChannels.maxMessages || busiestChannel >= policy.perChannel.maxMessages };
}

/* ------------------------------------------------------------------ */
/* FR-5.2.04 Consent gate                                              */
/* ------------------------------------------------------------------ */

export interface SendQuery extends CapQuery {
  individualId: string;
  regionId: string;
}

export interface SendVerdict {
  outcome: LedgerOutcome;
  reason: string;
  channel: ConsentChannel;
}

/**
 * The gate every send passes, in this order: consent, then the frequency cap.
 * `ctx.consent` is the graph view, so a withdrawal on a merged profile still counts.
 */
export function sendDecision(query: SendQuery, ctx: OrchestrationContext, history: readonly LedgerEntry[]): SendVerdict {
  const channel = consentChannelFor(ctx.channels.find((c) => c.id === query.channelId)?.kind ?? '');
  const individualId = survivorOfMerged(query.individualId, ctx.merges) ?? query.individualId;
  const consent = consentDecision(
    { individualId, brandId: query.brandId, channel, market: query.regionId },
    ctx.consent,
    ctx.notices,
    ctx.relationships,
  );
  if (!consent.allowed) return { outcome: SKIPPED_CONSENT, reason: consent.reason, channel };
  const cap = capDecision(query, history, capPolicyFor(query.brandId, ctx.capPolicies));
  if (!cap.allowed) return { outcome: SKIPPED_CAP, reason: cap.reason, channel };
  return { outcome: SENT, reason: 'Passed consent and the frequency cap. Nothing was sent.', channel };
}

/* ------------------------------------------------------------------ */
/* Simulated runs and SC-08                                            */
/* ------------------------------------------------------------------ */

export type SendGate = (step: JourneyStep, position: JourneyPosition) => LedgerOutcome;

/** SC-08. An event counts once its date arrives, on this brand, for this account. */
export function accountEventRecorded(
  accountId: string,
  brandId: string,
  eventTypeId: string,
  events: readonly AccountEvent[],
  atMs: number,
): boolean {
  return events.some(
    (e) => e.accountId === accountId && e.brandId === brandId && e.eventTypeId === eventTypeId && Date.parse(e.at) <= atMs,
  );
}

function closeVisit(visits: readonly StepVisit[], day: number, outcome: VisitOutcome): StepVisit[] {
  return visits.map((v, index) => (index === visits.length - 1 ? { ...v, outDay: day, outcome } : v));
}

function leaveStep(
  position: JourneyPosition,
  steps: readonly JourneyStep[],
  day: number,
  outcome: VisitOutcome,
  targetId?: string,
): JourneyPosition {
  const index = steps.findIndex((s) => s.id === position.stepId);
  const nextId = targetId ?? steps[index + 1]?.id;
  if (!nextId) return { ...position, state: 'Completed', visits: closeVisit(position.visits, day, 'exit') };
  return {
    ...position,
    stepId: nextId,
    state: 'In step',
    visits: [...closeVisit(position.visits, day, outcome), { stepId: nextId, inDay: day, outDay: null, outcome: null }],
  };
}

const dropAt = (position: JourneyPosition, day: number, reason: string): JourneyPosition => ({
  ...position,
  state: 'Dropped',
  reason,
  visits: closeVisit(position.visits, day, 'dropped'),
});

/** Simulated engagement: the same profile always takes the same path at the same split. */
export function staysOnMainPath(journeyId: string, step: Pick<JourneyStep, 'id' | 'splitPct'>, individualId: string): boolean {
  return stableFraction(`split-${journeyId}-${step.id}-${individualId}`) * 100 < step.splitPct;
}

/**
 * Moves one profile as far as it can go on one day. It stops at a wait that has not
 * run out, at a second message (one a day, so a sequence spreads out) and at an event
 * wait, where SC-08's rule lives: time alone never moves a profile past it. Only a
 * recorded account event does.
 */
export function advancePosition(
  position: JourneyPosition,
  journey: Pick<OrchestrationJourney, 'id' | 'brandId' | 'steps'>,
  day: number,
  gate: SendGate,
  accountEvents: readonly AccountEvent[],
): JourneyPosition {
  const { steps } = journey;
  let current = position;
  let messaged = false;
  for (let hops = 0; hops <= steps.length; hops += 1) {
    if (current.state !== 'In step' && current.state !== 'Waiting on event') return current;
    const stepId = current.stepId;
    const step = steps.find((s) => s.id === stepId);
    if (!step) return dropAt(current, day, 'Its step is no longer in the journey.');
    const inDay = current.visits[current.visits.length - 1]?.inDay ?? day;
    if (step.kind === 'exit') return { ...current, state: 'Completed', visits: closeVisit(current.visits, day, 'exit') };
    if (step.kind === 'wait') {
      if (day - inDay < waitDaysOf(step)) return current;
      current = leaveStep(current, steps, day, 'next');
    } else if (step.kind === 'event-wait') {
      if (!current.accountId) return dropAt(current, day, 'No account, so the account event cannot arrive.');
      if (!accountEventRecorded(current.accountId, journey.brandId, step.eventTypeId, accountEvents, msOfDay(day))) {
        return { ...current, state: 'Waiting on event' };
      }
      current = leaveStep(current, steps, day, 'next');
    } else if (step.kind === 'split') {
      const main = staysOnMainPath(journey.id, step, current.individualId);
      current = leaveStep(current, steps, day, main ? 'next' : 'branch', main ? undefined : step.branchStepId);
    } else if (step.kind === 'message') {
      if (messaged) return current;
      messaged = true;
      const sent = gate(step, current) === SENT;
      current = leaveStep({ ...current, sends: current.sends + (sent ? 1 : 0) }, steps, day, 'next');
    } else {
      current = leaveStep(current, steps, day, 'next');
    }
  }
  return current;
}

export interface SimulationResult {
  run: JourneyRun;
  entries: LedgerEntry[];
  enforcement: Omit<EnforcementLogEntry, 'id'>[];
}

interface GateRows {
  index: Map<string, LedgerEntry[]>;
  entries: LedgerEntry[];
  enforcement: Map<string, Omit<EnforcementLogEntry, 'id'>>;
}

function gateRows(ctx: OrchestrationContext): GateRows {
  return { index: ledgerByProfile(ctx.ledger, ctx.merges), entries: [], enforcement: new Map() };
}

/** The gate for one simulated day. Each decision lands in the ledger, so the next one sees it. */
function gateFor(
  journey: Pick<OrchestrationJourney, 'id' | 'name' | 'brandId'>,
  day: number,
  ctx: OrchestrationContext,
  rows: GateRows,
): SendGate {
  return (step, position) => {
    const id = survivorOfMerged(position.individualId, ctx.merges) ?? position.individualId;
    const verdict = sendDecision(
      { individualId: id, regionId: position.regionId, brandId: journey.brandId, channelId: step.channelId, atMs: msOfDay(day) },
      ctx,
      rows.index.get(id) ?? [],
    );
    const entry: LedgerEntry = {
      id: `LED-${journey.id}-${step.id}-${position.individualId}`,
      at: isoOfDay(day),
      journeyId: journey.id,
      stepId: step.id,
      stepLabel: step.label,
      brandId: journey.brandId,
      regionId: position.regionId,
      individualId: position.individualId,
      channelId: step.channelId,
      channel: verdict.channel,
      assetId: step.assetId,
      outcome: verdict.outcome,
      reason: verdict.reason,
    };
    rows.entries.push(entry);
    rows.index.set(id, [...(rows.index.get(id) ?? []), entry]);
    const key = `${journey.id}|${step.id}`;
    const log = rows.enforcement.get(key) ?? {
      gate: 'Journey send' as const,
      at: entry.at,
      brandId: journey.brandId,
      channel: verdict.channel,
      subject: `${journey.name}: ${step.label}`,
      checked: 0,
      removed: 0,
    };
    rows.enforcement.set(key, {
      ...log,
      at: entry.at,
      checked: log.checked + 1,
      removed: log.removed + (verdict.outcome === SKIPPED_CONSENT ? 1 : 0),
    });
    return verdict.outcome;
  };
}

function admit(
  positions: readonly JourneyPosition[],
  journey: OrchestrationJourney,
  candidates: readonly Individual[],
  limit: number,
  day: number,
  unit: MeasureUnit,
  ctx: OrchestrationContext,
): JourneyPosition[] {
  const entered = new Set(positions.map((p) => survivorOfMerged(p.individualId, ctx.merges) ?? p.individualId));
  const incoming = candidates.filter((p) => !entered.has(p.id)).slice(0, limit);
  const arms = new Map(positions.map((p) => [unitKeyOf(p, unit), p.arm]));
  const unitOrder = new Map(positions.map((p) => [unitKeyOf(p, unit), p.armIndex]));
  const next = [...positions];
  for (const person of incoming) {
    const rows = ctx.relationships.filter((r) => r.individualId === person.id && r.brandId === journey.brandId);
    const accountId = rows.find((r) => r.accountId)?.accountId ?? '';
    const key = unitKeyOf({ accountId, individualId: person.id }, unit);
    const arm = assignArm(key, journey.holdoutPct, arms);
    arms.set(key, arm);
    const armIndex = unitOrder.get(key) ?? [...arms.values()].filter((a) => a === arm).length - 1;
    unitOrder.set(key, armIndex);
    const first = journey.steps[0];
    next.push({
      individualId: person.id,
      accountId,
      regionId: person.regionId,
      personaId: rows[0] ? personaOf(rows[0], ctx.pack).personaId : '',
      arm,
      armIndex,
      state: arm === 'Holdout' ? 'Held out' : 'In step',
      stepId: arm === 'Holdout' ? '' : first.id,
      enteredDay: day,
      visits: arm === 'Holdout' ? [] : [{ stepId: first.id, inDay: day, outDay: null, outcome: null }],
      sends: 0,
      reason: '',
    });
  }
  return next;
}

export const goalLabel = (unit: MeasureUnit): string => (unit === 'account' ? 'Opportunity created' : 'Purchase');

/** Spaced evenly rather than hashed, so a small arm still shows its rate. */
const convertsAt = (index: number, rate: number): boolean =>
  Math.round((index + 1) * rate) > Math.round(index * rate);

function goalEvent(journey: OrchestrationJourney, position: JourneyPosition, day: number, unit: MeasureUnit): JourneyEvent | null {
  const span = Math.max(1, journeyLengthDays(journey.steps));
  const delay = 1 + Math.floor(stableFraction(`goal-${journey.id}-${position.individualId}`) * span);
  if (day !== position.enteredDay + delay) return null;
  const rate = position.arm === 'Journey' && position.sends > 0 ? GOAL_RATE.journey : GOAL_RATE.holdout;
  if (!convertsAt(position.armIndex, rate)) return null;
  return { id: `JEV-${journey.id}-${position.individualId}`, label: goalLabel(unit), individualId: position.individualId, day };
}

interface RunPlan {
  candidates: Individual[];
  perDay: number;
  unit: MeasureUnit;
  people: ReadonlyMap<string, Individual>;
}

function planRun(journey: OrchestrationJourney, ctx: OrchestrationContext): RunPlan {
  const order = (id: string): number => stableFraction(`entry-${journey.id}-${id}`);
  return {
    candidates: [...entrants(journey, ctx)].sort((a, b) => order(a.id) - order(b.id)),
    perDay: Math.max(1, Math.ceil(volumeCheck(journey, ctx).perDay)),
    unit: holdoutUnit(journey, ctx),
    people: new Map(ctx.individuals.map((p) => [p.id, p])),
  };
}

function stepDay(
  journey: OrchestrationJourney,
  run: JourneyRun,
  day: number,
  ctx: OrchestrationContext,
  plan: RunPlan,
  rows: GateRows,
): JourneyRun {
  const gate = gateFor(journey, day, ctx, rows);
  const positions = admit(run.positions, journey, plan.candidates, plan.perDay, day, plan.unit, ctx).map((position) => {
    if (position.state === 'Held out') return position;
    if (plan.people.get(position.individualId)?.anonymised && position.state !== 'Completed' && position.state !== 'Dropped') {
      return dropAt(position, day, 'Profile erased.');
    }
    return advancePosition(position, journey, day, gate, ctx.accountEvents);
  });
  const goals = positions.flatMap((p) => goalEvent(journey, p, day, plan.unit) ?? []);
  return { ...run, day, positions, events: [...run.events, ...goals] };
}

/**
 * Steps runs forward over real profiles, up to `toDay`. Each day visits every journey
 * in turn before the next day starts, so a cap sees a profile's messages in date order
 * whichever journey wrote them. A run joins on the day after its own `day`.
 *
 * No message is sent: each message step asks the gate and writes a ledger row. Consent
 * and the cap are read at each decision, so a withdrawal that lands stops the next
 * day's messages, inside the 24-hour sync window.
 */
export function advanceClock(
  journeys: readonly OrchestrationJourney[],
  runs: readonly JourneyRun[],
  ctx: OrchestrationContext,
  toDay: number,
): SimulationResult[] {
  const rows = gateRows(ctx);
  const plans = new Map(journeys.map((j) => [j.id, planRun(j, ctx)]));
  const current = new Map(runs.map((r) => [r.journeyId, r]));
  for (let day = Math.min(...runs.map((r) => r.day)) + 1; day <= toDay; day += 1) {
    for (const journey of journeys) {
      const run = current.get(journey.id);
      if (run && run.day < day) current.set(journey.id, stepDay(journey, run, day, ctx, plans.get(journey.id) as RunPlan, rows));
    }
  }
  return journeys.flatMap((journey) => {
    const run = current.get(journey.id);
    if (!run) return [];
    return [{
      run,
      entries: rows.entries.filter((e) => e.journeyId === journey.id),
      enforcement: [...rows.enforcement].filter(([key]) => key.startsWith(`${journey.id}|`)).map(([, row]) => row),
    }];
  });
}

/** One journey on its own, for a brand with nothing else running. */
export function simulateDays(
  journey: OrchestrationJourney,
  run: JourneyRun,
  ctx: OrchestrationContext,
  days: number,
): SimulationResult {
  return advanceClock([journey], [run], ctx, run.day + days)[0];
}

/** The simulated day a brand has reached. A launch or a resume joins it there. */
export function brandClockDay(brandId: string, runs: readonly Pick<JourneyRun, 'brandId' | 'day'>[]): number {
  return runs.filter((r) => r.brandId === brandId).reduce((latest, r) => Math.max(latest, r.day), 0);
}

/** SC-08. A recorded event resumes the profiles held on it straight away, through the same gates. */
export function resumeOnEvent(journey: OrchestrationJourney, run: JourneyRun, ctx: OrchestrationContext): SimulationResult {
  const rows = gateRows(ctx);
  const gate = gateFor(journey, run.day, ctx, rows);
  const positions = run.positions.map((p) =>
    p.state === 'Waiting on event' ? advancePosition(p, journey, run.day, gate, ctx.accountEvents) : p,
  );
  return { run: { ...run, positions }, entries: rows.entries, enforcement: [...rows.enforcement.values()] };
}

export function simulateBlockers(journey: Pick<OrchestrationJourney, 'status'>): string[] {
  return journey.status === 'Active' ? [] : [`Only an active journey can be simulated. This one is ${journey.status.toLowerCase()}.`];
}

/** `ENF-LIVE-007`, then the next `count - 1`, for writes that land in one tick. */
export function sequentialIds(firstId: string, count: number): string[] {
  const match = /^(.*?)(\d+)$/.exec(firstId);
  if (!match) return Array.from({ length: count }, (_, index) => `${firstId}${index + 1}`);
  const [, prefix, digits] = match;
  return Array.from({ length: count }, (_, index) => `${prefix}${String(Number(digits) + index).padStart(digits.length, '0')}`);
}

export function sendBatchOf(journey: Pick<OrchestrationJourney, 'id' | 'brandId'>, result: SimulationResult): Omit<SendBatch, 'id'> {
  return { journeyId: journey.id, brandId: journey.brandId, at: isoOfDay(result.run.day), entries: result.entries };
}

export interface WaitingAccount {
  id: string;
  accountId: string;
  stepId: string;
  stepLabel: string;
  eventTypeId: string;
  /** Simulated day the first profile reached the step. */
  sinceDay: number;
  profiles: number;
}

/** SC-08. What a long journey is holding, one row per account and step. */
export function waitingAccounts(
  journey: Pick<OrchestrationJourney, 'steps'>,
  positions: readonly JourneyPosition[],
): WaitingAccount[] {
  const rows = new Map<string, WaitingAccount>();
  for (const position of positions.filter((p) => p.state === 'Waiting on event')) {
    const step = journey.steps.find((s) => s.id === position.stepId);
    if (!step) continue;
    const id = `${position.accountId}|${step.id}`;
    const sinceDay = position.visits[position.visits.length - 1]?.inDay ?? 0;
    const known = rows.get(id);
    rows.set(id, {
      id,
      accountId: position.accountId,
      stepId: step.id,
      stepLabel: step.label,
      eventTypeId: step.eventTypeId,
      sinceDay: known ? Math.min(known.sinceDay, sinceDay) : sinceDay,
      profiles: (known?.profiles ?? 0) + 1,
    });
  }
  return [...rows.values()];
}

/* ------------------------------------------------------------------ */
/* FR-5.2.06 Journey report                                            */
/* ------------------------------------------------------------------ */

export interface StepReportRow {
  stepId: string;
  label: string;
  kind: StepKind;
  reached: number;
  continued: number;
  /** Left the main path: took a split's other path, or dropped out here. */
  droppedOff: number;
  stillHere: number;
  finishedHere: number;
  /** Where every profile is right now. These are the totals that add up. */
  nowHere: number;
  /** Null at an exit, or before anyone arrives. */
  conversionPct: number | null;
  dropOffPct: number | null;
  avgDaysInStep: number | null;
}

export interface HoldoutLift {
  unit: MeasureUnit;
  control: TestArm;
  treatment: TestArm;
  /** Null until the holdout has a conversion to compare against. */
  result: TestResult | null;
}

export interface UnmatchedEvent extends JourneyEvent {
  reason: string;
}

export interface JourneyReport {
  entryTotal: number;
  journeyArm: number;
  holdout: number;
  rows: StepReportRow[];
  stepTotal: number;
  /** FR-5.2.06. Step totals plus the holdout equal the entry total. */
  reconciles: boolean;
  matchedEvents: number;
  unmatched: UnmatchedEvent[];
  lift: HoldoutLift;
}

export function holdoutLift(positions: readonly JourneyPosition[], events: readonly JourneyEvent[], unit: MeasureUnit): HoldoutLift {
  const converted = new Set(events.map((e) => e.individualId));
  const arm = (name: JourneyArm): TestArm => {
    const members = positions.filter((p) => p.arm === name);
    return {
      exposed: new Set(members.map((p) => unitKeyOf(p, unit))).size,
      conversions: new Set(members.filter((p) => converted.has(p.individualId)).map((p) => unitKeyOf(p, unit))).size,
    };
  };
  const control = arm('Holdout');
  const treatment = arm('Journey');
  return { unit, control, treatment, result: testResult({ control, treatment }) };
}

const pct = (part: number, whole: number): number | null => (whole > 0 ? (part / whole) * 100 : null);

function stepRow(step: JourneyStep, positions: readonly JourneyPosition[], today: number): StepReportRow {
  const visits = positions.flatMap((p) => p.visits.filter((v) => v.stepId === step.id));
  const here = positions.filter((p) => p.stepId === step.id);
  const continued = visits.filter((v) => v.outcome === 'next').length;
  const droppedOff = visits.filter((v) => v.outcome === 'branch' || v.outcome === 'dropped').length;
  const days = visits.reduce((sum, v) => sum + ((v.outDay ?? today) - v.inDay), 0);
  return {
    stepId: step.id,
    label: step.label,
    kind: step.kind,
    reached: visits.length,
    continued,
    droppedOff,
    stillHere: here.filter((p) => p.state === 'In step' || p.state === 'Waiting on event').length,
    finishedHere: here.filter((p) => p.state === 'Completed').length,
    nowHere: here.length,
    conversionPct: step.kind === 'exit' ? null : pct(continued, visits.length),
    dropOffPct: step.kind === 'exit' ? null : pct(droppedOff, visits.length),
    avgDaysInStep: visits.length > 0 ? days / visits.length : null,
  };
}

/**
 * FR-5.2.06. Every profile that entered sits in exactly one step or in the holdout,
 * so the totals add up by construction and `reconciles` proves it on the live rows.
 * An event matching no profile stays out of the totals and is listed on its own.
 */
export function journeyReport(
  journey: Pick<OrchestrationJourney, 'steps' | 'brandId'>,
  run: Pick<JourneyRun, 'day' | 'positions' | 'events'>,
  unit: MeasureUnit,
  regionId?: string,
): JourneyReport {
  const positions = regionId ? run.positions.filter((p) => p.regionId === regionId) : run.positions;
  const inArm = positions.filter((p) => p.arm === 'Journey');
  const rows = journey.steps.map((step) => stepRow(step, inArm, run.day));
  const stepTotal = rows.reduce((sum, row) => sum + row.nowHere, 0);
  const holdout = positions.length - inArm.length;
  const everyone = new Set(run.positions.map((p) => p.individualId));
  const inView = new Set(positions.map((p) => p.individualId));
  const matched = run.events.filter((e) => inView.has(e.individualId));
  const unmatched = run.events
    .filter((e) => !everyone.has(e.individualId))
    .map((e) => ({ ...e, reason: e.individualId === '' ? 'No key resolved this event to a profile.' : 'This profile did not enter the journey.' }));
  return {
    entryTotal: positions.length,
    journeyArm: inArm.length,
    holdout,
    rows,
    stepTotal,
    reconciles: stepTotal + holdout === positions.length,
    matchedEvents: matched.length,
    unmatched,
    lift: holdoutLift(positions, matched, unit),
  };
}

export interface StepGateRow {
  stepId: string;
  label: string;
  channel: string;
  sent: number;
  consentSkips: number;
  capSkips: number;
}

/** What the gates did at each message step, from the ledger. */
export function stepGateRows(
  journey: Pick<OrchestrationJourney, 'id' | 'steps'>,
  ledger: readonly LedgerEntry[],
  channels: readonly Pick<ChannelRegisterEntry, 'id' | 'name'>[],
): StepGateRow[] {
  return journey.steps
    .filter((s) => s.kind === 'message')
    .map((step) => {
      const rows = ledger.filter((r) => r.journeyId === journey.id && r.stepId === step.id);
      const count = (outcome: LedgerOutcome): number => rows.filter((r) => r.outcome === outcome).length;
      return {
        stepId: step.id,
        label: step.label,
        channel: channels.find((c) => c.id === step.channelId)?.name ?? 'No channel',
        sent: count(SENT),
        consentSkips: count(SKIPPED_CONSENT),
        capSkips: count(SKIPPED_CAP),
      };
    });
}

function tile(fields: Pick<GovernedTileView, 'name' | 'definition' | 'unitLabel' | 'valueText' | 'status'> & { periodLabel?: string }): GovernedTileView {
  return {
    trend: null,
    confidence: 'Modelled',
    periodLabel: 'To date',
    lastRefreshAt: DEMO_NOW_ISO,
    sourceLabel: 'Simulated send ledger, seeded data',
    stale: false,
    ...fields,
  };
}

/** KPI tiles for the page header, from the rows in scope. */
export function orchestrationTiles(
  journeys: readonly Pick<OrchestrationJourney, 'status'>[],
  runs: readonly Pick<JourneyRun, 'positions'>[],
  ledger: readonly LedgerEntry[],
): GovernedTileView[] {
  const active = journeys.filter((j) => j.status === 'Active').length;
  const inJourneys = runs.reduce((sum, r) => sum + r.positions.length, 0);
  const consent = ledger.filter((r) => r.outcome === SKIPPED_CONSENT).length;
  const capped = ledger.filter((r) => r.outcome === SKIPPED_CAP).length;
  const share = (part: number): string => (ledger.length > 0 ? fmtPercent((part / ledger.length) * 100) : 'No decisions');
  return [
    tile({
      name: 'Active journeys',
      definition: 'Journeys in scope that are live and admitting profiles.',
      unitLabel: 'per journey',
      valueText: String(active),
      status: 'No target',
      periodLabel: 'Current',
    }),
    tile({
      name: 'Profiles entered',
      definition: 'Profiles that have entered a journey in scope, holdout included.',
      unitLabel: 'per individual',
      valueText: String(inJourneys),
      status: inJourneys > 0 ? 'No target' : 'No data yet',
    }),
    tile({
      name: 'Consent skips',
      definition: 'Share of send decisions the consent gate stopped. Each one is recorded in the ledger.',
      unitLabel: 'per send decision',
      valueText: share(consent),
      status: ledger.length > 0 ? 'No target' : 'No data yet',
    }),
    tile({
      name: 'Frequency cap skips',
      definition: 'Share of send decisions stopped because the profile had reached its cap.',
      unitLabel: 'per send decision',
      valueText: share(capped),
      status: ledger.length > 0 ? 'No target' : 'No data yet',
    }),
  ];
}

/* ------------------------------------------------------------------ */
/* New journeys and new versions                                       */
/* ------------------------------------------------------------------ */

export const JOURNEY_PATTERNS: readonly { id: JourneyCycle; label: string }[] = [
  { id: 'Short', label: 'Short cycle, in days' },
  { id: 'Long', label: 'Long cycle, in months' },
];

export interface JourneyDraft {
  name: string;
  brandId: string;
  pattern: JourneyCycle;
}

export const emptyJourneyDraft = (brandId = ''): JourneyDraft => ({ name: '', brandId, pattern: 'Short' });

export function validateJourneyDraft(draft: JourneyDraft, journeys: readonly Pick<OrchestrationJourney, 'name'>[]): DraftErrors {
  const name = draft.name.trim().toLowerCase();
  return {
    name:
      name === ''
        ? 'Enter a journey name.'
        : journeys.some((j) => j.name.trim().toLowerCase() === name)
          ? 'A journey with this name already exists.'
          : undefined,
    brandId: draft.brandId === '' ? 'Choose the brand that owns this journey.' : undefined,
  };
}

const withIds = (steps: readonly JourneyStep[]): JourneyStep[] =>
  steps.map((step, index) => ({ ...step, id: `STP-${String(index + 1).padStart(2, '0')}` }));

function patternSteps(pattern: JourneyCycle, hasAccounts: boolean): JourneyStep[] {
  const wait = (amount: number, unit: WaitUnit): JourneyStep => ({ ...newStep('wait', '', `Wait ${amount} ${unit}`), waitAmount: amount, waitUnit: unit });
  const eventWait = hasAccounts && pattern === 'Long' ? [newStep('event-wait', '', 'Wait for procurement')] : [];
  return withIds([
    newStep('stage', '', 'First stage'),
    newStep('message', '', 'First message'),
    pattern === 'Long' ? wait(1, 'months') : wait(2, 'days'),
    ...eventWait,
    newStep('message', '', 'Second message'),
    newStep('exit', '', 'Exit'),
  ]);
}

const blankEntry = (): EntryRule => ({
  kind: 'audience',
  audienceId: '',
  eventSource: 'M2.2',
  eventName: '',
  personaIds: [],
  dailyLimit: DEFAULT_DAILY_LIMIT,
  admitOverDays: 1,
});

export function journeyFromDraft(
  draft: JourneyDraft,
  id: string,
  ownerStakeholderId: string,
  regionIds: string[],
  ctx: Pick<OrchestrationContext, 'edb'>,
): OrchestrationJourney {
  return {
    id,
    name: draft.name.trim(),
    brandId: draft.brandId,
    regionIds,
    ownerStakeholderId,
    version: 1,
    status: 'Draft',
    origin: 'Created here',
    sourceJourneyId: '',
    steps: patternSteps(draft.pattern, showsAccounts(businessModelOf(draft.brandId, ctx.edb))),
    entry: blankEntry(),
    holdoutPct: 10,
    launchedAt: '',
    overLimit: null,
    consentReview: null,
  };
}

/** A launched journey is locked, so a change to it starts as a new version in draft. */
export function nextVersionOf(journey: OrchestrationJourney, id: string): OrchestrationJourney {
  return {
    ...journey,
    id,
    name: `${journey.name} v${journey.version + 1}`,
    version: journey.version + 1,
    status: 'Draft',
    origin: 'Created here',
    launchedAt: '',
    overLimit: null,
    consentReview: null,
  };
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

function stepsFromNodes(nodes: readonly JourneyNode[]): JourneyStep[] {
  const steps: JourneyStep[] = [newStep('stage', '', 'Engage')];
  for (const node of nodes) {
    const last = steps[steps.length - 1];
    if (node.type === 'send') steps.push(newStep('message', '', node.label));
    if (node.type === 'wait') {
      const firstWait = !steps.some((s) => s.kind === 'wait');
      steps.push({ ...newStep('wait', '', node.label), waitAmount: node.config?.waitDays ?? 1 });
      if (firstWait) steps.push(newStep('stage', '', 'Follow up'));
    }
    if (node.type === 'condition') {
      steps.push({ ...newStep('split', '', node.label), condition: node.config?.condition ?? node.label, splitPct: 60 });
    }
    if (node.type === 'branch') {
      if (last.kind === 'split') last.splitPct = node.config?.splitPct ?? last.splitPct;
      else steps.push({ ...newStep('split', '', node.label), condition: node.label, splitPct: node.config?.splitPct ?? 50 });
    }
    if (node.type === 'exit') steps.push(newStep('exit', '', node.label));
  }
  const ided = withIds(steps);
  const exit = ided[ided.length - 1];
  return ided.map((s) => (s.kind === 'split' ? { ...s, branchStepId: exit.id } : s));
}

function brandOfPackJourney(journey: Journey, db: SeedDB, index: number): string {
  for (const node of journey.nodes) {
    const communication = db.communications.find((c) => c.id === node.config?.communicationId);
    const activity = db.campaignActivities.find((a) => a.id === communication?.campaignActivityId);
    const campaign = db.campaigns.find((c) => c.id === activity?.campaignId);
    if (campaign) return campaign.brandId;
  }
  return db.brands[index % db.brands.length].id;
}

const CHANNEL_HINTS: readonly { pattern: RegExp; kinds: readonly string[] }[] = [
  { pattern: /social|burst|retarget/i, kinds: ['social'] },
  { pattern: /webinar|session|symposium|briefing/i, kinds: ['webinar', 'event'] },
];

function linkMessages(steps: readonly JourneyStep[], brandId: string, ctx: OrchestrationContext): JourneyStep[] {
  const channels = channelOptions(brandId, ctx);
  const assets = assetOptions(brandId, ctx);
  const email = channels.find((c) => c.kind === 'email') ?? channels[0];
  return steps.map((step, index) => {
    if (step.kind !== 'message') return step;
    const hint = CHANNEL_HINTS.find((h) => h.pattern.test(step.label));
    const channel = channels.find((c) => hint?.kinds.includes(c.kind)) ?? email;
    return { ...step, channelId: channel.id, assetId: assets[index % assets.length].id };
  });
}

/** FR-5.2.01's seeded block: one step loses its channel and another its asset. */
function withMissingLinks(steps: readonly JourneyStep[]): JourneyStep[] {
  const messages = steps.filter((s) => s.kind === 'message');
  const noChannel = messages[0]?.id;
  const noAsset = messages[messages.length - 1]?.id;
  return steps.map((s) => ({
    ...s,
    channelId: s.id === noChannel ? '' : s.channelId,
    assetId: s.id === noAsset ? '' : s.assetId,
  }));
}

function shortSteps(brandName: string, productName: string): JourneyStep[] {
  const steps = withIds([
    newStep('stage', '', 'First week'),
    newStep('message', '', `Welcome to ${brandName}`),
    { ...newStep('wait', '', 'Wait 1 day'), waitAmount: 1 },
    newStep('message', '', `Getting started with ${productName}`),
    { ...newStep('wait', '', 'Wait 1 day'), waitAmount: 1 },
    { ...newStep('split', '', 'Opened the guide?'), condition: 'Opened the getting started message', splitPct: 80 },
    newStep('stage', '', 'Offer'),
    newStep('message', '', `${productName} social offer`),
    { ...newStep('wait', '', 'Wait 1 day'), waitAmount: 1 },
    newStep('message', '', `${productName} last reminder`),
    newStep('exit', '', 'Finished the welcome'),
    newStep('exit', '', 'Not engaged'),
  ]);
  const notEngaged = steps[steps.length - 1];
  return steps.map((s) => (s.kind === 'split' ? { ...s, branchStepId: notEngaged.id } : s));
}

const PROCUREMENT_EVENT = 'procurement-approved';
const CONTRACT_EVENT = 'contract-signed';

function longSteps(brandName: string): JourneyStep[] {
  return withIds([
    newStep('stage', '', 'Evaluate'),
    newStep('message', '', `${brandName} buying guide`),
    { ...newStep('wait', '', 'Wait 1 month'), waitAmount: 1, waitUnit: 'months' },
    newStep('message', '', 'Security and compliance briefing'),
    newStep('stage', '', 'Procurement'),
    { ...newStep('event-wait', '', 'Wait for procurement approval'), eventTypeId: PROCUREMENT_EVENT },
    newStep('message', '', 'Implementation planning pack'),
    { ...newStep('wait', '', 'Wait 2 months'), waitAmount: 2, waitUnit: 'months' },
    { ...newStep('event-wait', '', 'Wait for contract signature'), eventTypeId: CONTRACT_EVENT },
    newStep('message', '', `Welcome to ${brandName}`),
    newStep('exit', '', 'Contract signed'),
  ]);
}

const PROCUREMENT_RECORDED_DAY = -90;
const CONTRACT_RECORDED_DAY = -4;

/** Every third account is past procurement and every sixth has signed. The rest stay held. */
function seedAccountEvents(accountIds: readonly string[], brandId: string, ownerId: string): AccountEvent[] {
  const event = (accountId: string, eventTypeId: string, day: number): AccountEvent => ({
    id: `AEV-${accountId}-${eventTypeId}`,
    accountId,
    brandId,
    eventTypeId,
    at: isoOfDay(day),
    recordedByStakeholderId: ownerId,
  });
  return [...accountIds]
    .sort((a, b) => a.localeCompare(b, DEFAULT_LOCALE))
    .flatMap((accountId, index) => [
      ...(index % 3 === 0 ? [event(accountId, PROCUREMENT_EVENT, PROCUREMENT_RECORDED_DAY)] : []),
      ...(index % 6 === 0 ? [event(accountId, CONTRACT_EVENT, CONTRACT_RECORDED_DAY)] : []),
    ]);
}

function shares(audiences: readonly CdpAudience[], db: SeedDB, edb: EnterpriseDB): AudienceShare[] {
  const [consumer, business] = audiences.filter((a) => a.status === 'Active');
  const model = (id: string): BusinessModel => businessModelOf(id, edb);
  const others = (owner: CdpAudience, fits: (m: BusinessModel) => boolean): string[] =>
    db.brands.filter((b) => b.id !== owner.brandId && fits(model(b.id))).map((b) => b.id);
  return [
    { id: 'ASH-001', audienceId: consumer.id, brandIds: others(consumer, showsHouseholds) },
    { id: 'ASH-002', audienceId: business.id, brandIds: others(business, showsAccounts) },
  ];
}

/** The largest pure consumer brand, or the mixed brand a pack with no B2C brand has. */
function consumerBrandOf(db: SeedDB, edb: EnterpriseDB, ctx: OrchestrationContext, fallback: string): string {
  const reach = (id: string): number => ctx.relationships.filter((r) => r.brandId === id).length;
  const consumer = db.brands
    .filter((b) => businessModelOf(b.id, edb) === 'B2C')
    .sort((a, b) => reach(b.id) - reach(a.id));
  return consumer[0]?.id ?? fallback;
}

const ownerOf = (db: SeedDB): string =>
  db.stakeholders.find((s) => s.role === LIFECYCLE_MANAGER_ROLE)?.id ?? db.stakeholders[0].id;

function seedPackJourneys(db: SeedDB, ctx: OrchestrationContext): OrchestrationJourney[] {
  let draftsBroken = 0;
  return db.journeys.map((source, index) => {
    const brandId = brandOfPackJourney(source, db, index);
    const usable = usableAudiences(brandId, ctx);
    const own = usable.find((a) => a.brandId === brandId) ?? usable[0];
    const event = entryEventOptions(brandId, ctx).find((o) => o.source === 'M2.2');
    const live = source.status !== 'Draft';
    /* Every other live journey enters on an M2.2 event, so both kinds of rule run. */
    const byEvent = live && index % 2 === 1 && event !== undefined;
    let steps = linkMessages(stepsFromNodes(source.nodes), brandId, ctx);
    if (source.status === 'Draft' && draftsBroken === 0) {
      steps = withMissingLinks(steps);
      draftsBroken = 1;
    }
    const audience = db.audiences.find((a) => a.id === source.audienceId);
    return {
      id: `JNY-${String(index + 1).padStart(3, '0')}`,
      name: source.name,
      brandId,
      regionIds: audience?.regionIds ?? [],
      ownerStakeholderId: ownerOf(db),
      version: source.version,
      status: source.status,
      origin: 'Pack journey',
      sourceJourneyId: source.id,
      steps,
      entry: {
        ...blankEntry(),
        kind: byEvent ? 'event' : 'audience',
        audienceId: byEvent ? '' : own.id,
        eventName: byEvent ? event.name : '',
      },
      holdoutPct: live ? 20 : 10,
      launchedAt: '',
      overLimit: null,
      consentReview: null,
    };
  });
}

function seedAddedJourneys(
  db: SeedDB,
  edb: EnterpriseDB,
  ctx: OrchestrationContext,
  startIndex: number,
  consumerBrandId: string,
  businessBrandId: string,
): OrchestrationJourney[] {
  const nameOf = (id: string): string => brandLabel(db.brands, id);
  const productOf = (id: string): string => edb.products.find((p) => p.brandId === id)?.name ?? nameOf(id);
  const consumerAudience = usableAudiences(consumerBrandId, ctx)[0];
  const businessAudience = usableAudiences(businessBrandId, ctx).find((a) => a.brandId === businessBrandId) ?? usableAudiences(businessBrandId, ctx)[0];
  const base = (offset: number): Pick<OrchestrationJourney, 'id' | 'regionIds' | 'ownerStakeholderId' | 'version' | 'origin' | 'sourceJourneyId' | 'launchedAt' | 'overLimit' | 'consentReview'> => ({
    id: `JNY-${String(startIndex + offset).padStart(3, '0')}`,
    regionIds: [],
    ownerStakeholderId: ownerOf(db),
    version: 1,
    origin: 'Added for this module',
    sourceJourneyId: '',
    launchedAt: '',
    overLimit: null,
    consentReview: null,
  });
  const short: OrchestrationJourney = {
    ...base(1),
    name: `${nameOf(consumerBrandId)} first-week welcome`,
    brandId: consumerBrandId,
    status: 'Active',
    steps: linkMessages(shortSteps(nameOf(consumerBrandId), productOf(consumerBrandId)), consumerBrandId, ctx),
    entry: { ...blankEntry(), audienceId: consumerAudience.id },
    holdoutPct: 20,
  };
  const long: OrchestrationJourney = {
    ...base(2),
    name: `${nameOf(businessBrandId)} procurement journey`,
    brandId: businessBrandId,
    status: 'Active',
    steps: linkMessages(longSteps(nameOf(businessBrandId)), businessBrandId, ctx),
    entry: { ...blankEntry(), audienceId: businessAudience.id },
    holdoutPct: 20,
  };
  const overLimitBase: OrchestrationJourney = {
    ...base(3),
    name: `${nameOf(consumerBrandId)} seasonal reminder`,
    brandId: consumerBrandId,
    status: 'Draft',
    steps: linkMessages(shortSteps(nameOf(consumerBrandId), productOf(consumerBrandId)), consumerBrandId, ctx),
    entry: { ...blankEntry(), audienceId: consumerAudience.id },
    holdoutPct: 10,
  };
  /* Half the audience as a limit, so the rule goes over it on any pack. */
  const members = entrants(overLimitBase, ctx).length;
  const overLimit = { ...overLimitBase, entry: { ...overLimitBase.entry, dailyLimit: Math.max(1, Math.floor(members / 2)) } };
  return [short, long, overLimit];
}

const SHORT_LAUNCH_DAY = -21;
const LONG_LAUNCH_DAY = -210;
/**
 * The first active journey launched recently, so it has people part way through
 * and the Simulate tab has someone to move on first load. The rest ran long ago,
 * so the report has finished journeys to show.
 */
const packLaunchDay = (index: number, journey: Pick<OrchestrationJourney, 'steps'>, inFlight: boolean): number =>
  inFlight ? -Math.max(1, Math.floor(journeyLengthDays(journey.steps) / 2)) : -(28 + index * 9);

/** A few events per run that match nobody, so FR-5.2.06's separate list has rows. */
function unmatchedEvents(journey: OrchestrationJourney, run: JourneyRun, ctx: OrchestrationContext, unit: MeasureUnit): JourneyEvent[] {
  const entered = new Set(run.positions.map((p) => p.individualId));
  const outsider = ctx.individuals.find((p) => !entered.has(p.id));
  const event = (suffix: string, individualId: string, day: number): JourneyEvent => ({
    id: `JEV-${journey.id}-X${suffix}`,
    label: goalLabel(unit),
    individualId,
    day,
  });
  return [event('1', '', -3), ...(outsider ? [event('2', outsider.id, -2)] : [])];
}

function buildSeed(pack: DemoPackId): OrchestrationSeed {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const customer = getCustomerDataSeed(pack);
  const customers = getCustomersSeed(pack);
  const accounts = getAccountsSeed(pack);
  const creative = getChannelCreativeSeed(pack);
  const personas = getPersonasSeed(pack);
  const capPolicies: CapPolicy[] = db.brands.map((b) => ({ id: `CAP-${b.id}`, brandId: b.id, ...DEFAULT_CAP }));
  const audienceShares = shares(customers.audiences, db, edb);

  const base = orchestrationContext({
    pack,
    edb,
    individuals: customer.individuals,
    relationships: customer.relationships,
    consent: customer.consent,
    notices: customer.notices,
    accounts: accounts.accounts,
    contacts: accounts.contacts,
    audiences: customers.audiences,
    shares: audienceShares,
    series: personas.series,
    trackingPlan: personas.trackingPlan,
    channels: creative.channels,
    assets: creative.assets,
    merges: customers.merges,
    accountEvents: [],
    capPolicies,
    ledger: [],
  });

  const [firstAudience, secondAudience] = customers.audiences.filter((a) => a.status === 'Active');
  const consumerBrandId = consumerBrandOf(db, edb, base, firstAudience.brandId);
  const businessBrandId = secondAudience.brandId;
  const packJourneys = seedPackJourneys(db, base);
  const added = seedAddedJourneys(db, edb, base, packJourneys.length, consumerBrandId, businessBrandId);
  const [, long] = added;

  const accountIds = [...new Set(entrants(long, base).flatMap((p) =>
    base.relationships.filter((r) => r.individualId === p.id && r.brandId === long.brandId && r.accountId).map((r) => r.accountId as string),
  ))];
  const accountEvents = seedAccountEvents(accountIds, long.brandId, ownerOf(db));

  const firstActive = packJourneys.find((j) => j.status === 'Active');
  const launchDays = new Map<string, number>([
    ...packJourneys.map((j, index): [string, number] => [j.id, packLaunchDay(index, j, j === firstActive)]),
    [added[0].id, SHORT_LAUNCH_DAY],
    [long.id, LONG_LAUNCH_DAY],
  ]);

  const all = [...packJourneys, ...added];
  const seeded = all.filter((j) => j.status !== 'Draft');
  const launchDay = (id: string): number => launchDays.get(id) as number;
  /* A paused journey ran up to now, so it replays as active and keeps its status. */
  const running = seeded.map((j) => ({ ...j, status: 'Active' as const, launchedAt: isoOfDay(launchDay(j.id)) }));
  const ctx: OrchestrationContext = { ...base, accountEvents };
  const results = advanceClock(running, running.map((j) => newRun(j, launchDay(j.id) - 1)), ctx, 0);

  const runs = results.map((result, index) => {
    const journey = running[index];
    const extras = unmatchedEvents(journey, result.run, ctx, holdoutUnit(journey, ctx));
    return { ...result.run, events: [...result.run.events, ...extras] };
  });
  const ledger: SendBatch[] = results.map((result, index) => ({
    id: `LDG-${String(index + 1).padStart(3, '0')}`,
    ...sendBatchOf(running[index], result),
  }));
  const journeys = all.map((j) => {
    const launched = running.find((r) => r.id === j.id);
    return launched ? { ...launched, status: j.status } : j;
  });
  return { journeys, runs, ledger, accountEvents, capPolicies, shares: audienceShares };
}

const cache = new Map<DemoPackId, OrchestrationSeed>();

export function getOrchestrationSeed(pack: DemoPackId = activeDemoPackId()): OrchestrationSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const built = buildSeed(pack);
  cache.set(pack, built);
  return built;
}

/** Every link in the module. Empty means healthy. */
export function assertOrchestrationLinks(seed: OrchestrationSeed, ctx: OrchestrationContext, db: SeedDB): string[] {
  const problems: string[] = [];
  const brands = new Set(db.brands.map((b) => b.id));
  const people = new Set(ctx.individuals.map((p) => p.id));
  const journeys = new Map(seed.journeys.map((j) => [j.id, j]));
  for (const journey of seed.journeys) {
    if (!brands.has(journey.brandId)) problems.push(`${journey.id} -> brand`);
    if (journey.sourceJourneyId && !db.journeys.some((j) => j.id === journey.sourceJourneyId)) problems.push(`${journey.id} -> source`);
    if (journey.entry.audienceId && !ctx.audiences.some((a) => a.id === journey.entry.audienceId)) problems.push(`${journey.id} -> audience`);
    for (const step of journey.steps) {
      if (step.channelId && !ctx.channels.some((c) => c.id === step.channelId)) problems.push(`${step.id} -> channel`);
      if (step.assetId && !ctx.assets.some((a) => a.id === step.assetId)) problems.push(`${step.id} -> asset`);
    }
  }
  for (const run of seed.runs) {
    const journey = journeys.get(run.journeyId);
    if (!journey) problems.push(`${run.id} -> journey`);
    for (const position of run.positions) {
      if (!people.has(position.individualId)) problems.push(`${run.id} -> ${position.individualId}`);
      if (position.arm === 'Journey' && !journey?.steps.some((s) => s.id === position.stepId)) problems.push(`${run.id} -> step ${position.stepId}`);
    }
  }
  for (const row of flattenLedger(seed.ledger)) {
    if (!journeys.has(row.journeyId)) problems.push(`${row.id} -> journey`);
    if (!people.has(row.individualId)) problems.push(`${row.id} -> person`);
  }
  for (const event of seed.accountEvents) {
    if (!ctx.accounts.some((a) => a.id === event.accountId)) problems.push(`${event.id} -> account`);
  }
  return problems;
}
