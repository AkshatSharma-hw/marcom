/**
 * X7 Integrations and data connectors: the registry rules, field mapping and its
 * type checks, run monitoring against thresholds, retry and replay, and change
 * control. `Connector` itself lives in customerData.ts because M2.2 reads it, and
 * this module owns the writes to it.
 *
 * Nothing here calls out. A run, a retry, a replay and a deployment each write a
 * local record, and the page labels them simulated.
 *
 * Target rows are modelled by natural key, at sample scale: each scheduled run
 * holds a handful of keyed rows, so a replay can prove it created no duplicates
 * rather than claim it. `Connector.rowCount` stays the feed's full size.
 *
 * Seeded states exist so each acceptance check has something to show:
 *   - the unowned survey connector cannot be enabled (FR-X7.01)
 *   - the loyalty feed's source type drifted, so its mapping fails the type check
 *     and cannot be saved until corrected (FR-X7.02)
 *   - the failed feed has failures above its threshold, the delayed one below it,
 *     and two healthy feeds breach latency and row count (FR-X7.03)
 *   - a failed run left a partial load, so a retry skips real duplicates (FR-X7.04)
 *   - changes waiting on an owner, one raised by the owner, one deployed and one
 *     rejected (FR-X7.05)
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import type { Notification, Stakeholder } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { notify, type DecisionEvent } from '@/lib/notifyItem';
import { withOrgRights } from '@/lib/orgRoles';
import { CONFIG_APPROVER_ROLES, OWN_DECISION_REFUSAL, needsVpApproval } from './orgApproval';
import { fmtCompact, fmtDate, fmtDateShort, fmtStamp, plural } from '@/lib/format';
import { canSeeNav, type AppRole } from '@/lib/rbac';
import {
  connectorAlertId,
  connectorAlertPrefix,
  getCustomerDataSeed,
  type Connector,
  type ConnectorCategory,
  type ConnectorStatus,
} from './customerData';
import type { GovernedTileView } from './scorecard';
import { stableFraction } from './strategy';

export const INTEGRATION_COLLECTIONS = {
  mappings: 'integrations.mappings',
  runs: 'integrations.runs',
  targets: 'integrations.targets',
  changes: 'integrations.changes',
} as const;

/* The spec's X7 roles do not exist, so these stand in. A system owner is not a
   role at all: it is whoever a connector's `ownerStakeholderId` names. */
export const INTEGRATION_ENGINEER_ROLE: AppRole = 'Platform Admin';
export const DATA_ENGINEER_ROLE: AppRole = 'Platform Admin';
export const SECURITY_REVIEW_ROLE: AppRole = 'Legal/Compliance Reviewer';
/** X7: the MarTech specialist configures, as the integration engineer does. */
const CONFIGURE_ROLES: readonly AppRole[] = withOrgRights<AppRole>([INTEGRATION_ENGINEER_ROLE], 'integrations', 'M');

export type DraftErrors = Record<string, string | undefined>;

export type FieldType = 'string' | 'integer' | 'decimal' | 'boolean' | 'date' | 'timestamp';

export interface FieldDef {
  name: string;
  type: FieldType;
}

export interface MappingRow {
  id: string;
  sourceField: string;
  targetField: string;
}

export interface ConnectorMapping {
  id: string;
  connectorId: string;
  /** The source field a target row is identified by. */
  naturalKeyField: string;
  keyPrefix: string;
  sourceFields: FieldDef[];
  targetFields: FieldDef[];
  /** The live mapping. Only an approved change writes this. */
  rows: MappingRow[];
  version: number;
  /** ISO timestamp */
  deployedAt: string;
}

export interface ConnectorThreshold {
  id: string;
  connectorId: string;
  /** Above this, the connector is Failed and its owner is alerted. */
  maxConsecutiveFailures: number;
  maxLatencySeconds: number;
  minRowsPerRun: number;
}

export type RunKind = 'Scheduled' | 'Simulated failure' | 'Retry' | 'Replay';
export type RunOutcome = 'Succeeded' | 'Failed';

export interface ConnectorRun {
  id: string;
  connectorId: string;
  kind: RunKind;
  outcome: RunOutcome;
  /** ISO timestamp */
  startedAt: string;
  latencySeconds: number;
  rowsRead: number;
  /** New rows in the target. */
  rowsWritten: number;
  rowsSkipped: number;
  error?: string;
  /** ISO dates, set on a replay. */
  windowFrom?: string;
  windowTo?: string;
  actorStakeholderId?: string;
}

export interface TargetRow {
  naturalKey: string;
  /** The run that first wrote it. A replay never rewrites this. */
  loadedByRunId: string;
}

export interface TargetTable {
  id: string;
  connectorId: string;
  rows: TargetRow[];
}

export type ChangeKind = 'Mapping' | 'Schedule';
export type ChangeStatus = 'Pending approval' | 'Deployed' | 'Rejected' | 'Withdrawn';
export type ChangePayload = { kind: 'Schedule'; schedule: string } | { kind: 'Mapping'; rows: MappingRow[] };
export type ChangeAction = 'Raised' | 'Approved' | 'Deployed' | 'Rejected' | 'Withdrawn' | 'Security reviewed';

export interface ChangeEvent {
  /** ISO timestamp */
  at: string;
  actorStakeholderId: string;
  action: ChangeAction;
  note?: string;
}

export interface ChangeRequest {
  id: string;
  connectorId: string;
  kind: ChangeKind;
  status: ChangeStatus;
  reason: string;
  raisedBy: string;
  /** ISO timestamp */
  raisedAt: string;
  before: ChangePayload;
  proposed: ChangePayload;
  decidedBy?: string;
  decidedAt?: string;
  securityReviewedBy?: string;
  /** Raised by the MarTech specialist, so a VP decides it rather than the system owner. */
  needsVpApproval?: boolean;
  /** FR-X7.05: the log. It rides on the record so the two cannot disagree. */
  history: ChangeEvent[];
}

export interface IntegrationsSeed {
  mappings: ConnectorMapping[];
  thresholds: ConnectorThreshold[];
  runs: ConnectorRun[];
  targets: TargetTable[];
  changes: ChangeRequest[];
}

export const SCHEDULE_OPTIONS = ['Every 15 minutes', 'Hourly', 'Every 6 hours', 'Daily', 'Weekly'] as const;

const SCHEDULE_MINUTES: Record<string, number> = {
  'Every 15 minutes': 15,
  Hourly: 60,
  'Every 6 hours': 360,
  Daily: 1440,
  Weekly: 10_080,
};

/** Long enough to reach past the failed feed's last success at its true spacing. */
export const RUN_LOG_LENGTH = 36;
const SIMULATED_ROWS = 5;
const SIMULATED_ERROR = 'Simulated failure: the source did not respond before the timeout.';
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

const pad = (n: number, width: number): string => String(n).padStart(width, '0');
const sequenceOf = (id: string): number => Number(/(\d+)$/.exec(id)?.[1] ?? 0);

/* ------------------------------------------------------------------ */
/* Who may do what                                                     */
/* ------------------------------------------------------------------ */

/** The same join `DEMO_USERS` in rbac.ts makes: the first stakeholder in the role. */
export function stakeholderForRole(role: AppRole, stakeholders: readonly Pick<Stakeholder, 'id' | 'role'>[]): string {
  return stakeholders.find((s) => s.role === role)?.id ?? '';
}

export function isSystemOwner(actorId: string, connector: Pick<Connector, 'ownerStakeholderId'>): boolean {
  return actorId !== '' && connector.ownerStakeholderId === actorId;
}

export function canConfigure(role: AppRole): boolean {
  return CONFIGURE_ROLES.includes(role);
}

/** INTEG-002, CUST-004: the Marketing Automation Specialist, who monitors the connectors and data feeds, also retries and replays them. */
const OPERATE_ROLES: readonly AppRole[] = [DATA_ENGINEER_ROLE, 'MarTech / Marketing Automation Specialist'];

export function canOperate(role: AppRole, actorId: string, connector: Pick<Connector, 'ownerStakeholderId'>): boolean {
  return OPERATE_ROLES.includes(role) || isSystemOwner(actorId, connector);
}

/** An engineer proposes, and so does any system owner, so every connector has a second person. */
export function canRaiseChange(
  role: AppRole,
  actorId: string,
  connectors: readonly Pick<Connector, 'ownerStakeholderId'>[],
): boolean {
  return canConfigure(role) || connectors.some((c) => isSystemOwner(actorId, c));
}

export function roleNote(role: AppRole): string {
  if (needsVpApproval(role)) return 'You configure connectors. Each change waits for a VP. A change the system owner raises goes to the VP of Digital Marketing.';
  if (canConfigure(role)) {
    return 'You stand in for the integration engineer and data engineer: configure, retry, replay and propose changes.';
  }
  if (role === SECURITY_REVIEW_ROLE) {
    return 'You stand in for security review: read access, and a review mark on any change.';
  }
  return 'You act as system owner on the connectors you own: approve changes, retry and replay. The rest is read only.';
}

/* ------------------------------------------------------------------ */
/* FR-X7.01 Connector registry                                         */
/* ------------------------------------------------------------------ */

export interface IntegrationScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

/** An empty `brandIds` means every brand, so it shows under any brand scope. */
export function connectorInScope(connector: Pick<Connector, 'brandIds'>, scope: IntegrationScope): boolean {
  return !scope.brandId || connector.brandIds.length === 0 || connector.brandIds.includes(scope.brandId);
}

export function coverageLabel(connector: Pick<Connector, 'brandIds'>, brandName: (id: string) => string): string {
  return connector.brandIds.length === 0 ? 'All brands' : connector.brandIds.map(brandName).join(', ');
}

/** X7 scenario coverage: identity connectors run across brands. */
export function coverageBlockers(connector: Pick<Connector, 'category'>, brandIds: readonly string[]): string[] {
  return connector.category === 'Identity' && brandIds.length > 0
    ? ['An identity connector runs across brands, so it cannot be narrowed to some of them.']
    : [];
}

export type ConnectorFocus = 'B2B' | 'B2C' | 'B2B and B2C';

/** X7 scenario coverage: B2B is CRM and marketing automation; B2C is commerce, loyalty and CDP. */
export function connectorFocus(connector: Pick<Connector, 'category' | 'feedsCdp'>): ConnectorFocus {
  const b2b: ConnectorCategory[] = ['CRM', 'Marketing automation'];
  if (b2b.includes(connector.category)) return 'B2B';
  return connector.category === 'Commerce' || connector.feedsCdp ? 'B2C' : 'B2B and B2C';
}

/** FR-X7.01. Empty means the connector can be enabled. */
export function enableBlockers(connector: Pick<Connector, 'ownerStakeholderId'>): string[] {
  return connector.ownerStakeholderId === '' ? ['Assign an owner before enabling this connector.'] : [];
}

/**
 * People who could really hold a connector: reachable through a sign-in, and able
 * to open this page. Anyone else could never approve a change to it.
 */
export function ownerCandidates<T extends Pick<Stakeholder, 'id' | 'role'>>(stakeholders: readonly T[]): T[] {
  return stakeholders.filter(
    (s) => stakeholderForRole(s.role, stakeholders) === s.id && canSeeNav(s.role, 'integrations'),
  );
}

/** An owner can be moved but not cleared: that would leave an enabled connector unowned. */
export function ownerBlockers(ownerId: string, candidates: readonly Pick<Stakeholder, 'id'>[]): string[] {
  if (ownerId === '') return ['Choose an owner.'];
  return candidates.some((s) => s.id === ownerId) ? [] : ['This person cannot open Integrations, so cannot own a connector.'];
}

/* ------------------------------------------------------------------ */
/* FR-X7.02 Field mapping                                              */
/* ------------------------------------------------------------------ */

const SAFE_WIDENING: Partial<Record<FieldType, readonly FieldType[]>> = {
  integer: ['decimal'],
  date: ['timestamp'],
};

export const TYPE_RULE = 'Types must match, or widen safely: integer to decimal, date to timestamp.';

export function typesCompatible(source: FieldType, target: FieldType): boolean {
  return source === target || (SAFE_WIDENING[source]?.includes(target) ?? false);
}

export interface MappingIssue {
  /** Empty for a problem with the mapping as a whole. */
  rowId: string;
  message: string;
}

type FieldCatalogue = Pick<ConnectorMapping, 'sourceFields' | 'targetFields' | 'naturalKeyField'>;

export function mappingIssues(rows: readonly MappingRow[], mapping: FieldCatalogue): MappingIssue[] {
  const issues: MappingIssue[] = [];
  const targetCounts = new Map<string, number>();
  for (const row of rows) targetCounts.set(row.targetField, (targetCounts.get(row.targetField) ?? 0) + 1);

  for (const row of rows) {
    const source = mapping.sourceFields.find((f) => f.name === row.sourceField);
    const target = mapping.targetFields.find((f) => f.name === row.targetField);
    if (!source || !target) {
      issues.push({ rowId: row.id, message: 'Choose a source and a target field.' });
    } else if (!typesCompatible(source.type, target.type)) {
      issues.push({
        rowId: row.id,
        message: `Type mismatch: ${source.name} is ${source.type}, ${target.name} is ${target.type}.`,
      });
    } else if ((targetCounts.get(row.targetField) ?? 0) > 1) {
      issues.push({ rowId: row.id, message: `${target.name} is mapped more than once.` });
    }
  }
  if (!rows.some((r) => r.sourceField === mapping.naturalKeyField)) {
    issues.push({ rowId: '', message: `Map the natural key, ${mapping.naturalKeyField}, or a replay cannot check for duplicates.` });
  }
  return issues;
}

export function typeMismatches(rows: readonly MappingRow[], mapping: FieldCatalogue): MappingIssue[] {
  return mappingIssues(rows, mapping).filter((i) => i.message.startsWith('Type mismatch'));
}

export function nextMappingRowId(rows: readonly MappingRow[]): string {
  return `MR-${Math.max(0, ...rows.map((r) => sequenceOf(r.id))) + 1}`;
}

const sameRow = (a: MappingRow, b: MappingRow): boolean =>
  a.sourceField === b.sourceField && a.targetField === b.targetField;

export interface MappingDiffRow {
  id: string;
  change: 'Added' | 'Removed' | 'Changed';
  text: string;
}

export function mappingDiff(before: readonly MappingRow[], after: readonly MappingRow[]): MappingDiffRow[] {
  const arrow = (r: MappingRow): string => `${r.sourceField} to ${r.targetField}`;
  const diff: MappingDiffRow[] = [];
  for (const row of after) {
    const was = before.find((r) => r.id === row.id);
    if (!was) diff.push({ id: row.id, change: 'Added', text: arrow(row) });
    else if (!sameRow(was, row)) diff.push({ id: row.id, change: 'Changed', text: `${arrow(was)} becomes ${arrow(row)}` });
  }
  for (const row of before) {
    if (!after.some((r) => r.id === row.id)) diff.push({ id: row.id, change: 'Removed', text: arrow(row) });
  }
  return diff;
}

/* ------------------------------------------------------------------ */
/* FR-X7.03 Monitoring                                                 */
/* ------------------------------------------------------------------ */

/** Newest first. Runtime runs share the fixed clock, so the id breaks the tie. */
export function runsOf(connectorId: string, runs: readonly ConnectorRun[]): ConnectorRun[] {
  return runs
    .filter((r) => r.connectorId === connectorId)
    .sort((a, b) => {
      if (a.startedAt !== b.startedAt) return a.startedAt < b.startedAt ? 1 : -1;
      return sequenceOf(b.id) - sequenceOf(a.id);
    });
}

/** A replay re-reads history, so it says nothing about whether the feed is working. */
const syncRuns = (runs: readonly ConnectorRun[]): ConnectorRun[] => runs.filter((r) => r.kind !== 'Replay');

/** The failed runs since the last success, newest first. */
export function failedRunsSinceSuccess(newestFirst: readonly ConnectorRun[]): ConnectorRun[] {
  const synced = syncRuns(newestFirst);
  const stop = synced.findIndex((r) => r.outcome === 'Succeeded');
  return stop === -1 ? synced : synced.slice(0, stop);
}

export function consecutiveFailures(newestFirst: readonly ConnectorRun[]): number {
  return failedRunsSinceSuccess(newestFirst).length;
}

/**
 * Failed is reached only above the threshold, because `connectorAlertsDue` alerts
 * on Failed: this is what makes "a failure above the threshold creates one alert".
 */
export function statusFromFailures(failures: number, threshold: Pick<ConnectorThreshold, 'maxConsecutiveFailures'>): ConnectorStatus {
  if (failures > threshold.maxConsecutiveFailures) return 'Failed';
  return failures > 0 ? 'Delayed' : 'Healthy';
}

export function needsRecovery(connector: Pick<Connector, 'status'>, newestFirst: readonly ConnectorRun[]): boolean {
  return connector.status !== 'Healthy' || consecutiveFailures(newestFirst) > 0;
}

/** The connector's own error, or the failed run's when it recorded none. */
export function lastErrorOf(connector: Pick<Connector, 'lastError'>, newestFirst: readonly ConnectorRun[]): string | undefined {
  return connector.lastError ?? failedRunsSinceSuccess(newestFirst)[0]?.error;
}

export interface ThresholdReading {
  metric: 'Consecutive failures' | 'Latency' | 'Rows per run';
  value: number | null;
  limitText: string;
  valueText: string;
  breached: boolean;
}

export function thresholdReadings(newestFirst: readonly ConnectorRun[], threshold: ConnectorThreshold): ThresholdReading[] {
  const synced = syncRuns(newestFirst);
  const failures = consecutiveFailures(newestFirst);
  const latency = synced[0]?.latencySeconds ?? null;
  const rows = synced.find((r) => r.outcome === 'Succeeded')?.rowsRead ?? null;
  return [
    {
      metric: 'Consecutive failures',
      value: failures,
      valueText: String(failures),
      limitText: `No more than ${threshold.maxConsecutiveFailures}`,
      breached: failures > threshold.maxConsecutiveFailures,
    },
    {
      metric: 'Latency',
      value: latency,
      valueText: latency === null ? 'No runs' : `${latency}s`,
      limitText: `No more than ${threshold.maxLatencySeconds}s`,
      breached: latency !== null && latency > threshold.maxLatencySeconds,
    },
    {
      metric: 'Rows per run',
      value: rows,
      valueText: rows === null ? 'No runs' : String(rows),
      limitText: `At least ${threshold.minRowsPerRun}`,
      breached: rows !== null && rows < threshold.minRowsPerRun,
    },
  ];
}

export interface RunTrendPoint {
  id: string;
  at: string;
  latencySeconds: number;
  rows: number;
  failed: boolean;
}

export interface RunTrend {
  points: RunTrendPoint[];
  failuresRecent: number;
  failuresEarlier: number;
  direction: 'Failures rising' | 'Failures falling' | 'Failures steady';
  text: string;
}

/** Newer half of the log against the older half. */
export function runTrend(newestFirst: readonly ConnectorRun[]): RunTrend {
  const synced = syncRuns(newestFirst);
  const half = Math.floor(synced.length / 2);
  const failed = (list: ConnectorRun[]): number => list.filter((r) => r.outcome === 'Failed').length;
  const failuresRecent = failed(synced.slice(0, half));
  const failuresEarlier = failed(synced.slice(half, half * 2));
  const direction =
    failuresRecent > failuresEarlier ? 'Failures rising' : failuresRecent < failuresEarlier ? 'Failures falling' : 'Failures steady';
  return {
    points: [...synced].reverse().map((r) => ({
      id: r.id,
      at: r.startedAt,
      latencySeconds: r.latencySeconds,
      rows: r.rowsWritten + r.rowsSkipped,
      failed: r.outcome === 'Failed',
    })),
    failuresRecent,
    failuresEarlier,
    direction,
    text: `${direction}: ${failuresRecent} of the newest ${half} runs failed, against ${failuresEarlier} of the ${half} before them.`,
  };
}

export type AlertState = 'Not raised' | 'No owner to alert' | 'Due' | 'Sent' | 'Read';

export interface ConnectorAlertView {
  state: AlertState;
  detail: string;
  /** How many alerts exist for this connector. FR-X7.03 holds this at one. */
  count: number;
}

/** Reads the alert `ConnectorAlertWatcher` raised. Nothing here raises one. */
export function connectorAlertView(
  connector: Pick<Connector, 'id' | 'status' | 'ownerStakeholderId' | 'lastSuccessAt'>,
  notifications: readonly Pick<Notification, 'id' | 'read' | 'at' | 'recipientStakeholderId'>[],
  nameOf: (id: string) => string,
): ConnectorAlertView {
  /* While it is failing, only this outage's alert counts. Once it has recovered
     the last alert still explains what happened. */
  const alerts = notifications.filter((n) =>
    connector.status === 'Failed'
      ? n.id === connectorAlertId(connector)
      : n.id.startsWith(connectorAlertPrefix(connector.id)),
  );
  const [alert] = [...alerts].sort((a, b) => b.at.localeCompare(a.at, DEFAULT_LOCALE));
  if (alert) {
    const sent = `Sent to ${nameOf(alert.recipientStakeholderId)} on ${fmtStamp(alert.at)} UTC.`;
    return {
      state: alert.read ? 'Read' : 'Sent',
      detail: connector.status === 'Failed' ? sent : `${sent} The connector has since recovered.`,
      count: alerts.length,
    };
  }
  if (connector.status !== 'Failed') {
    return { state: 'Not raised', detail: 'No failure above the threshold.', count: 0 };
  }
  return connector.ownerStakeholderId === ''
    ? { state: 'No owner to alert', detail: 'Assign an owner so this failure can reach someone.', count: 0 }
    : { state: 'Due', detail: 'The app shell raises this alert once.', count: 0 };
}

/** The clock is fixed, so every simulated failure is the same window. */
export function simulateFailedRun(input: {
  connector: Connector;
  runs: readonly ConnectorRun[];
  threshold: ConnectorThreshold;
  actorId: string;
}): { run: ConnectorRun; connectorPatch: Partial<Connector> } {
  const { connector, runs, threshold, actorId } = input;
  const run: ConnectorRun = {
    id: nextRunId(runs),
    connectorId: connector.id,
    kind: 'Simulated failure',
    outcome: 'Failed',
    startedAt: DEMO_NOW_ISO,
    latencySeconds: threshold.maxLatencySeconds,
    rowsRead: SIMULATED_ROWS,
    rowsWritten: 0,
    rowsSkipped: 0,
    error: SIMULATED_ERROR,
    actorStakeholderId: actorId,
  };
  const failures = consecutiveFailures(runsOf(connector.id, [run, ...runs]));
  return {
    run,
    connectorPatch: {
      status: statusFromFailures(failures, threshold),
      lastRunAt: DEMO_NOW_ISO,
      lastError: SIMULATED_ERROR,
    },
  };
}

const MONITOR_DEFINITIONS = {
  healthy: 'Share of connectors in scope whose latest sync worked.',
  failed: 'Failed scheduled and retry runs in the period, across connectors in scope.',
  latency: 'Average run time in the period, across connectors in scope.',
  rows: 'New rows written to targets in the period. A sample of each feed, not its full size.',
};

/** Global KPI convention: definition, period, last refresh and a source label. */
export function integrationTiles(connectors: readonly Connector[], runs: readonly ConnectorRun[]): GovernedTileView[] {
  const ids = new Set(connectors.map((c) => c.id));
  const scoped = syncRuns(runs.filter((r) => ids.has(r.connectorId)));
  const recent = scoped.filter((r) => Date.parse(r.startedAt) > DEMO_NOW_MS - DAY_MS);
  const healthy = connectors.filter((c) => c.status === 'Healthy').length;
  const failed = recent.filter((r) => r.outcome === 'Failed').length;
  const latency = recent.length === 0 ? 0 : recent.reduce((sum, r) => sum + r.latencySeconds, 0) / recent.length;
  const written = recent.reduce((sum, r) => sum + r.rowsWritten, 0);
  const newest = scoped.reduce<string | null>((max, r) => (max === null || r.startedAt > max ? r.startedAt : max), null);
  const shared = {
    trend: null,
    confidence: 'Modelled',
    periodLabel: `24 hours to ${fmtDateShort(TODAY)}`,
    lastRefreshAt: newest,
    sourceLabel: 'Simulated run log',
    stale: false,
  } as const;
  const pct = connectors.length === 0 ? 0 : (healthy / connectors.length) * 100;
  return [
    {
      ...shared,
      name: 'Healthy connectors',
      definition: MONITOR_DEFINITIONS.healthy,
      unitLabel: `${healthy} of ${plural(connectors.length, 'connector')}`,
      valueText: `${pct.toFixed(1)}%`,
      targetText: '100.0%',
      status: connectors.some((c) => c.status === 'Failed') ? 'Off track' : 'On track',
    },
    {
      ...shared,
      name: 'Failed runs',
      definition: MONITOR_DEFINITIONS.failed,
      unitLabel: 'runs',
      valueText: String(failed),
      targetText: '0',
      status: failed > 0 ? 'Off track' : 'On track',
    },
    {
      ...shared,
      name: 'Average latency',
      definition: MONITOR_DEFINITIONS.latency,
      unitLabel: 'seconds per run',
      valueText: `${latency.toFixed(1)}s`,
      status: 'No target',
    },
    {
      ...shared,
      name: 'Rows written',
      definition: MONITOR_DEFINITIONS.rows,
      unitLabel: 'sampled rows',
      valueText: fmtCompact(written),
      status: 'No target',
    },
  ];
}

/* ------------------------------------------------------------------ */
/* FR-X7.04 Retry and replay                                           */
/* ------------------------------------------------------------------ */

export function nextRunId(runs: readonly ConnectorRun[]): string {
  return `RUN-${pad(Math.max(0, ...runs.map((r) => sequenceOf(r.id))) + 1, 4)}`;
}

/** Only these runs have a window of source rows of their own. */
const hasWindow = (run: ConnectorRun): boolean => run.kind === 'Scheduled' || run.kind === 'Simulated failure';

/** The natural keys the source held for a run's window, derived so nothing need be stored. */
export function naturalKeysOf(run: ConnectorRun, keyPrefix: string): string[] {
  if (!hasWindow(run)) return [];
  // The hyphen sits last in the character class deliberately. With it first,
  // the bracketed literal reads to Tailwind's content scanner as an
  // arbitrary-property candidate, and Tailwind emits an invalid rule with an
  // empty property name into every CSS bundle. Order is irrelevant to the
  // regex -- a trailing hyphen is literal -- so this matches the same three
  // characters. Do not spell the old form out here either: the scanner is
  // plain-text and reads comments too.
  const stamp = run.startedAt.slice(0, 16).replace(/[:T-]/g, '');
  return Array.from({ length: run.rowsRead }, (_, i) => `${keyPrefix}-${stamp}-${pad(i + 1, 2)}`);
}

export interface LoadResult {
  read: number;
  inserted: number;
  skipped: number;
  rows: TargetRow[];
}

/** The duplicate check. A key already in the target is skipped, never rewritten. */
export function loadRows(existing: readonly TargetRow[], keys: readonly string[], runId: string): LoadResult {
  const held = new Set(existing.map((r) => r.naturalKey));
  const incoming = [...new Set(keys)];
  const fresh = incoming.filter((key) => !held.has(key));
  return {
    read: incoming.length,
    inserted: fresh.length,
    skipped: incoming.length - fresh.length,
    rows: [...existing, ...fresh.map((naturalKey) => ({ naturalKey, loadedByRunId: runId }))],
  };
}

export function targetIntegrity(rows: readonly TargetRow[]): { rows: number; uniqueKeys: number; duplicates: number } {
  const uniqueKeys = new Set(rows.map((r) => r.naturalKey)).size;
  return { rows: rows.length, uniqueKeys, duplicates: rows.length - uniqueKeys };
}

/** Empty means this person can run the connector now. */
/** CMRC-002: names the owner where the caller knows them, so every Retry reads the same. */
export function operateBlockers(
  role: AppRole,
  actorId: string,
  connector: Pick<Connector, 'ownerStakeholderId' | 'enabled'>,
  ownerName = '',
): string[] {
  if (!canOperate(role, actorId, connector)) {
    return [`Only the connector owner${ownerName ? ` (${ownerName})` : ''} or a Platform Admin can run this.`];
  }
  return connector.enabled ? [] : ['Enable the connector first.'];
}

export function retryBlockers(
  role: AppRole,
  actorId: string,
  connector: Pick<Connector, 'ownerStakeholderId' | 'enabled'>,
  newestFirst: readonly ConnectorRun[],
  ownerName = '',
): string[] {
  const blockers = operateBlockers(role, actorId, connector, ownerName);
  return consecutiveFailures(newestFirst) > 0 ? blockers : [...blockers, 'The latest run did not fail, so there is nothing to retry.'];
}

export interface RecoveryInput {
  connector: Connector;
  runs: readonly ConnectorRun[];
  mapping: Pick<ConnectorMapping, 'keyPrefix'>;
  table: Pick<TargetTable, 'rows'>;
  actorId: string;
}

export interface RecoveryResult {
  run: ConnectorRun;
  rows: TargetRow[];
  connectorPatch: Partial<Connector>;
}

const recoveryLatency = (id: string): number => 20 + Math.round(stableFraction(`latency-${id}`) * 40);

/** Resumes from the last success, so it reads every window the failures left behind. */
export function runRetry({ connector, runs, mapping, table, actorId }: RecoveryInput): RecoveryResult {
  const id = nextRunId(runs);
  const failed = failedRunsSinceSuccess(runsOf(connector.id, runs));
  const load = loadRows(table.rows, failed.flatMap((r) => naturalKeysOf(r, mapping.keyPrefix)), id);
  return {
    run: {
      id,
      connectorId: connector.id,
      kind: 'Retry',
      outcome: 'Succeeded',
      startedAt: DEMO_NOW_ISO,
      latencySeconds: recoveryLatency(id),
      rowsRead: load.read,
      rowsWritten: load.inserted,
      rowsSkipped: load.skipped,
      actorStakeholderId: actorId,
    },
    rows: load.rows,
    connectorPatch: {
      status: 'Healthy',
      lastError: undefined,
      lastRunAt: DEMO_NOW_ISO,
      lastSuccessAt: DEMO_NOW_ISO,
      rowCount: connector.rowCount + load.inserted,
    },
  };
}

export interface ReplayDraft {
  from: string;
  to: string;
}

/** The dates the run log can replay. Null when it holds no windows. */
export function replayBounds(newestFirst: readonly ConnectorRun[]): ReplayDraft | null {
  const days = newestFirst.filter(hasWindow).map((r) => r.startedAt.slice(0, 10));
  return days.length === 0 ? null : { from: days[days.length - 1], to: days[0] };
}

export function replayKeys(newestFirst: readonly ConnectorRun[], keyPrefix: string, draft: ReplayDraft): string[] {
  return newestFirst
    .filter((r) => {
      const day = r.startedAt.slice(0, 10);
      return hasWindow(r) && day >= draft.from && day <= draft.to;
    })
    .flatMap((r) => naturalKeysOf(r, keyPrefix));
}

export function validateReplay(draft: ReplayDraft, newestFirst: readonly ConnectorRun[]): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.from) errors.from = 'Choose a start date.';
  if (!draft.to) errors.to = 'Choose an end date.';
  if (draft.from && draft.to && draft.from > draft.to) errors.to = 'The end date is before the start date.';
  else if (draft.to > TODAY) errors.to = 'The end date is in the future.';
  if (Object.keys(errors).length > 0) return errors;
  if (!newestFirst.some((r) => hasWindow(r) && r.startedAt.slice(0, 10) >= draft.from && r.startedAt.slice(0, 10) <= draft.to)) {
    const bounds = replayBounds(newestFirst);
    errors.from = bounds
      ? `No runs in this range. The log holds ${fmtDate(bounds.from)} to ${fmtDate(bounds.to)}.`
      : 'This connector has no runs to replay.';
  }
  return errors;
}

/** What a replay would do, before it does it. */
export function previewReplay(
  newestFirst: readonly ConnectorRun[],
  mapping: Pick<ConnectorMapping, 'keyPrefix'>,
  table: Pick<TargetTable, 'rows'>,
  draft: ReplayDraft,
): Omit<LoadResult, 'rows'> {
  const { read, inserted, skipped } = loadRows(table.rows, replayKeys(newestFirst, mapping.keyPrefix, draft), '');
  return { read, inserted, skipped };
}

/** Status stays as it is: re-reading history does not show the feed is working again. */
export function runReplay(input: RecoveryInput & { draft: ReplayDraft }): RecoveryResult {
  const { connector, runs, mapping, table, actorId, draft } = input;
  const id = nextRunId(runs);
  const load = loadRows(table.rows, replayKeys(runsOf(connector.id, runs), mapping.keyPrefix, draft), id);
  return {
    run: {
      id,
      connectorId: connector.id,
      kind: 'Replay',
      outcome: 'Succeeded',
      startedAt: DEMO_NOW_ISO,
      latencySeconds: recoveryLatency(id),
      rowsRead: load.read,
      rowsWritten: load.inserted,
      rowsSkipped: load.skipped,
      windowFrom: draft.from,
      windowTo: draft.to,
      actorStakeholderId: actorId,
    },
    rows: load.rows,
    connectorPatch: { rowCount: connector.rowCount + load.inserted },
  };
}

/* ------------------------------------------------------------------ */
/* FR-X7.05 Change control                                             */
/* ------------------------------------------------------------------ */

export interface ChangeDraft {
  reason: string;
  proposed: ChangePayload;
}

export function openChangeOf(connectorId: string, kind: ChangeKind, changes: readonly ChangeRequest[]): ChangeRequest | undefined {
  return changes.find((c) => c.connectorId === connectorId && c.kind === kind && c.status === 'Pending approval');
}

/** One open change per connector and kind, so an approval never deploys over a stale base. */
export function validateChangeDraft(
  draft: ChangeDraft,
  connector: Pick<Connector, 'id' | 'ownerStakeholderId' | 'schedule'>,
  mapping: ConnectorMapping,
  changes: readonly ChangeRequest[],
): DraftErrors {
  const errors: DraftErrors = {};
  if (draft.reason.trim() === '') errors.reason = 'Say why this change is needed.';
  if (connector.ownerStakeholderId === '') errors.connector = 'Assign an owner first: no one could approve this change.';
  const open = openChangeOf(connector.id, draft.proposed.kind, changes);
  if (open) errors.connector = `${open.id} is already waiting on this connector. Decide it or withdraw it first.`;

  if (draft.proposed.kind === 'Schedule') {
    if (draft.proposed.schedule === '') errors.schedule = 'Choose a schedule.';
    else if (draft.proposed.schedule === connector.schedule) errors.schedule = 'This is already the live schedule.';
    return errors;
  }

  const { rows } = draft.proposed;
  const issues = mappingIssues(rows, mapping);
  if (issues.length > 0) errors.mapping = issues.map((i) => i.message).join(' ');
  else if (mappingDiff(mapping.rows, rows).length === 0) errors.mapping = 'Nothing has changed from the live mapping.';
  return errors;
}

export function nextChangeId(changes: readonly ChangeRequest[]): string {
  return `CHG-${pad(Math.max(0, ...changes.map((c) => sequenceOf(c.id))) + 1, 3)}`;
}

/** Writes a request only. The live mapping and schedule do not move until approval. */
export function raiseChange(
  draft: ChangeDraft,
  connector: Pick<Connector, 'id' | 'schedule'>,
  mapping: Pick<ConnectorMapping, 'rows'>,
  changes: readonly ChangeRequest[],
  actorId: string,
  actorRole?: AppRole,
): ChangeRequest {
  return {
    ...(actorRole && needsVpApproval(actorRole) ? { needsVpApproval: true } : {}),
    id: nextChangeId(changes),
    connectorId: connector.id,
    kind: draft.proposed.kind,
    status: 'Pending approval',
    reason: draft.reason.trim(),
    raisedBy: actorId,
    raisedAt: DEMO_NOW_ISO,
    before: draft.proposed.kind === 'Schedule' ? { kind: 'Schedule', schedule: connector.schedule } : { kind: 'Mapping', rows: mapping.rows },
    proposed: draft.proposed,
    history: [{ at: DEMO_NOW_ISO, actorStakeholderId: actorId, action: 'Raised', note: draft.reason.trim() }],
  };
}

/** INTEG-001: a change the connector's own system owner raised goes one level up. */
export const OWNER_CHANGE_APPROVER_ROLE: AppRole = 'VP of Digital Marketing';

/**
 * INTEG-001, XC-002. Who decides a change: the system owner; a VP where the raiser's role
 * needs one; and the VP of Digital Marketing when the owner raised it, so a change is
 * never stuck with nobody able to decide it.
 */
export function changeApprover(
  change: Pick<ChangeRequest, 'raisedBy' | 'needsVpApproval'>,
  connector: Pick<Connector, 'ownerStakeholderId'>,
): { kind: 'vp' } | { kind: 'owner-raised' } | { kind: 'owner'; stakeholderId: string } | { kind: 'none' } {
  if (change.needsVpApproval) return { kind: 'vp' };
  if (connector.ownerStakeholderId === '') return { kind: 'none' };
  if (change.raisedBy !== '' && change.raisedBy === connector.ownerStakeholderId) return { kind: 'owner-raised' };
  return { kind: 'owner', stakeholderId: connector.ownerStakeholderId };
}

/** The approver as the change list and its route name them. */
export function changeApproverName(
  change: Pick<ChangeRequest, 'raisedBy' | 'needsVpApproval'>,
  connector: Pick<Connector, 'ownerStakeholderId'>,
  nameOf: (id: string) => string,
  peopleOfRole: (role: AppRole) => string | undefined = () => undefined,
): string {
  const route = changeApprover(change, connector);
  if (route.kind === 'vp') return 'A VP';
  if (route.kind === 'none') return 'No owner';
  if (route.kind === 'owner-raised') return peopleOfRole(OWNER_CHANGE_APPROVER_ROLE) ?? `the ${OWNER_CHANGE_APPROVER_ROLE}`;
  return nameOf(route.stakeholderId);
}

/** Empty means this person can approve or reject. */
export function decisionBlockers(
  change: Pick<ChangeRequest, 'status' | 'raisedBy' | 'needsVpApproval'>,
  connector: Pick<Connector, 'ownerStakeholderId'>,
  actorId: string,
  nameOf: (id: string) => string,
  actorRole?: AppRole,
): string[] {
  if (change.status !== 'Pending approval') return ['This change has already been closed.'];
  if (change.needsVpApproval) {
    if (actorId !== '' && change.raisedBy === actorId) return [OWN_DECISION_REFUSAL];
    return actorRole && CONFIG_APPROVER_ROLES.includes(actorRole) ? [] : [`A configuration change needs the ${CONFIG_APPROVER_ROLES.join(', the ')}.`];
  }
  if (connector.ownerStakeholderId === '') return ['This connector has no owner, so no one can approve yet.'];
  if (changeApprover(change, connector).kind === 'owner-raised') {
    if (actorId !== '' && change.raisedBy === actorId) return [`You raised this, so the ${OWNER_CHANGE_APPROVER_ROLE} decides it.`];
    return actorRole === OWNER_CHANGE_APPROVER_ROLE
      ? []
      : [`Routed to the ${OWNER_CHANGE_APPROVER_ROLE} because ${nameOf(change.raisedBy)}, the system owner, raised it.`];
  }
  if (actorId !== '' && change.raisedBy === actorId) return ['You raised this change, so you cannot approve it.'];
  return isSystemOwner(actorId, connector) ? [] : [`Only the system owner, ${nameOf(connector.ownerStakeholderId)}, can decide this.`];
}

export interface ChangeOutcome {
  change: Partial<ChangeRequest>;
  connector?: Partial<Connector>;
  mapping?: Partial<ConnectorMapping>;
  /** XC-001: the decided-change row; its bell item goes to whoever raised the change. */
  event: DecisionEvent;
}

/** XC-001. The bell item a decided connector change raises, read by the routing table. */
export const CHANGE_DECIDED_NOTICE_PREFIX = 'NTF-ICR-';

const decidedEvent = (change: Pick<ChangeRequest, 'id'>, actorId: string, outcome: 'Approved' | 'Rejected'): DecisionEvent =>
  ({ notice: CHANGE_DECIDED_NOTICE_PREFIX, kind: 'decided', subjectId: change.id, actorId, outcome });

/**
 * XC-001. "CHG-004 (schedule on Retail POS feed) was approved and deployed by <name>." or
 * "… was rejected by <name>: <note>." To the person who raised it, never to the decider.
 * The item names the connector, so it opens that connector's page.
 */
export function changeDecidedNotice(input: {
  change: Pick<ChangeRequest, 'id' | 'connectorId' | 'raisedBy' | 'kind'>;
  connectorName: string;
  event: DecisionEvent;
  deciderName: string;
  note: string;
  at?: string;
}): Notification | null {
  const { change, connectorName, event, deciderName } = input;
  const to = change.raisedBy !== event.actorId ? change.raisedBy : '';
  if (!to) return null;
  const what = `${change.id} (${change.kind.toLowerCase()} on ${connectorName})`;
  const note = input.note.trim();
  const message = event.outcome === 'Approved'
    ? `${what} was approved and deployed by ${deciderName}.`
    : `${what} was rejected by ${deciderName}${note ? `: ${note.replace(/[.!?]$/, '')}` : ''}.`;
  return notify({
    id: `${CHANGE_DECIDED_NOTICE_PREFIX}${change.id}-${to}`,
    to,
    subjectEntity: 'Channel',
    subjectId: change.connectorId,
    message,
    at: input.at,
  });
}

/** The only writer of a live mapping or schedule. Callers check `decisionBlockers` first. */
export function approveChange(
  change: ChangeRequest,
  mapping: Pick<ConnectorMapping, 'version'>,
  actorId: string,
  note: string,
): ChangeOutcome {
  const event = (action: ChangeAction, text?: string): ChangeEvent => ({
    at: DEMO_NOW_ISO,
    actorStakeholderId: actorId,
    action,
    note: text,
  });
  const outcome: ChangeOutcome = {
    change: {
      status: 'Deployed',
      decidedBy: actorId,
      decidedAt: DEMO_NOW_ISO,
      history: [...change.history, event('Approved', note.trim() || undefined), event('Deployed', 'Simulated deployment.')],
    },
    event: decidedEvent(change, actorId, 'Approved'),
  };
  if (change.proposed.kind === 'Schedule') outcome.connector = { schedule: change.proposed.schedule };
  else outcome.mapping = { rows: change.proposed.rows, version: mapping.version + 1, deployedAt: DEMO_NOW_ISO };
  return outcome;
}

export function validateRejection(note: string): DraftErrors {
  return note.trim() === '' ? { note: 'Say why this change is rejected.' } : {};
}

/** Nothing live changes; XC-001, the person who raised it is told why (`changeDecidedNotice`). */
export function rejectChange(change: ChangeRequest, actorId: string, note: string): ChangeOutcome {
  return {
    change: {
      status: 'Rejected',
      decidedBy: actorId,
      decidedAt: DEMO_NOW_ISO,
      history: [...change.history, { at: DEMO_NOW_ISO, actorStakeholderId: actorId, action: 'Rejected', note: note.trim() }],
    },
    event: decidedEvent(change, actorId, 'Rejected'),
  };
}

export function canWithdraw(change: Pick<ChangeRequest, 'status' | 'raisedBy'>, actorId: string): boolean {
  return change.status === 'Pending approval' && actorId !== '' && change.raisedBy === actorId;
}

export function withdrawChange(change: ChangeRequest, actorId: string): Partial<ChangeRequest> {
  return {
    status: 'Withdrawn',
    history: [...change.history, { at: DEMO_NOW_ISO, actorStakeholderId: actorId, action: 'Withdrawn' }],
  };
}

export function canReviewSecurity(role: AppRole, change: Pick<ChangeRequest, 'securityReviewedBy'>): boolean {
  return role === SECURITY_REVIEW_ROLE && !change.securityReviewedBy;
}

/** A mark on the record. The spec gives security review no veto, so it gates nothing. */
export function markSecurityReviewed(change: ChangeRequest, actorId: string): Partial<ChangeRequest> {
  return {
    securityReviewedBy: actorId,
    history: [...change.history, { at: DEMO_NOW_ISO, actorStakeholderId: actorId, action: 'Security reviewed' }],
  };
}

export function describeChange(change: Pick<ChangeRequest, 'before' | 'proposed'>): string {
  const { before, proposed } = change;
  if (before.kind === 'Schedule' && proposed.kind === 'Schedule') return `${before.schedule} to ${proposed.schedule}`;
  if (before.kind === 'Mapping' && proposed.kind === 'Mapping') {
    return `${plural(mappingDiff(before.rows, proposed.rows).length, 'mapping row')} changed`;
  }
  return 'Changed';
}

export interface ChangeLogRow extends ChangeEvent {
  id: string;
  changeId: string;
  connectorId: string;
  kind: ChangeKind;
  summary: string;
}

/** FR-X7.05: every step of every change, newest first. */
export function changeLog(changes: readonly ChangeRequest[]): ChangeLogRow[] {
  return changes
    .flatMap((change) =>
      change.history.map((event, index) => ({
        ...event,
        id: `${change.id}-${index + 1}`,
        changeId: change.id,
        connectorId: change.connectorId,
        kind: change.kind,
        summary: describeChange(change),
      })),
    )
    .sort((a, b) => {
      if (a.at !== b.at) return a.at < b.at ? 1 : -1;
      return b.id < a.id ? -1 : 1;
    });
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

interface FieldTemplate {
  keyField: string;
  keyPrefix: string;
  source: string;
  target: string;
  /** source>target pairs. A pair left out stays free for a change to add. */
  rows: string;
}

const CATEGORY_FIELDS: Record<ConnectorCategory, FieldTemplate> = {
  CRM: {
    keyField: 'contact_id',
    keyPrefix: 'CRM',
    source: 'contact_id:string account_id:string lifecycle_stage:string last_activity:timestamp account_value:decimal employee_count:integer region_code:string',
    target: 'contact_key:string account_key:string stage:string last_seen_at:timestamp lifetime_value:decimal company_size:integer region:string',
    rows: 'contact_id>contact_key account_id>account_key lifecycle_stage>stage last_activity>last_seen_at account_value>lifetime_value employee_count>company_size',
  },
  'Marketing automation': {
    keyField: 'profile_id',
    keyPrefix: 'JRN',
    source: 'profile_id:string segment_code:string journey_ready:boolean propensity:decimal updated_at:timestamp language:string',
    target: 'recipient_key:string segment:string eligible:boolean score:decimal synced_at:timestamp locale:string',
    rows: 'profile_id>recipient_key segment_code>segment journey_ready>eligible propensity>score updated_at>synced_at',
  },
  'Ad platform': {
    keyField: 'audience_member_id',
    keyPrefix: 'AUD',
    source: 'audience_member_id:string audience_id:string added_on:date match_rate:decimal campaign_code:string',
    target: 'member_key:string audience_key:string joined_at:timestamp match_score:decimal campaign_ref:string',
    rows: 'audience_member_id>member_key audience_id>audience_key added_on>joined_at match_rate>match_score',
  },
  Warehouse: {
    keyField: 'record_id',
    keyPrefix: 'WHS',
    source: 'record_id:string entity_type:string schema_version:integer exported_at:timestamp row_hash:string',
    target: 'record_key:string entity:string schema_ver:integer loaded_at:timestamp checksum:string',
    rows: 'record_id>record_key entity_type>entity schema_version>schema_ver exported_at>loaded_at',
  },
  Commerce: {
    keyField: 'order_id',
    keyPrefix: 'ORD',
    source: 'order_id:string customer_id:string order_total:decimal currency:string placed_at:timestamp item_count:integer repeat_buyer:boolean',
    target: 'order_key:string customer_key:string revenue:decimal currency_code:string ordered_at:timestamp units:decimal is_repeat:boolean',
    rows: 'order_id>order_key customer_id>customer_key order_total>revenue currency>currency_code placed_at>ordered_at item_count>units',
  },
  Finance: {
    keyField: 'posting_id',
    keyPrefix: 'FIN',
    source: 'posting_id:string cost_centre:string amount:decimal currency:string posted_on:date fiscal_period:integer',
    target: 'posting_key:string cost_centre_code:string actual_amount:decimal currency_code:string posting_date:date period:integer',
    rows: 'posting_id>posting_key cost_centre>cost_centre_code amount>actual_amount currency>currency_code posted_on>posting_date',
  },
  Research: {
    keyField: 'response_id',
    keyPrefix: 'SRV',
    source: 'response_id:string survey_id:string score:integer completed_at:timestamp segment:string',
    target: 'response_key:string study_key:string rating:decimal answered_at:timestamp segment_name:string',
    rows: 'response_id>response_key survey_id>study_key score>rating completed_at>answered_at',
  },
  Identity: {
    keyField: 'event_id',
    keyPrefix: 'EVT',
    source: 'event_id:string visitor_id:string event_type:string occurred_at:timestamp session_seconds:integer page_path:string',
    target: 'event_key:string visitor_key:string event_name:string event_at:timestamp session_length:decimal url_path:string',
    rows: 'event_id>event_key visitor_id>visitor_key event_type>event_name occurred_at>event_at session_seconds>session_length',
  },
};

/* Two categories hold connectors with different shapes. `points_balance` is the
   drift: the source sends it as text now, and `points_total` is the correction. */
const SYSTEM_FIELDS: Record<string, FieldTemplate> = {
  'Loyalty platform': {
    keyField: 'member_id',
    keyPrefix: 'LOY',
    source: 'member_id:string tier:string points_balance:string points_total:integer renewal_date:date join_date:date',
    target: 'member_key:string tier_name:string points:integer renews_on:date member_since:timestamp',
    rows: 'member_id>member_key tier>tier_name points_balance>points renewal_date>renews_on',
  },
  'Consent platform': {
    keyField: 'consent_id',
    keyPrefix: 'CNT',
    source: 'consent_id:string person_id:string channel:string consent_status:string captured_at:timestamp notice_version:integer',
    target: 'consent_key:string person_key:string channel_name:string status:string captured_on:timestamp notice_ver:integer',
    rows: 'consent_id>consent_key person_id>person_key channel>channel_name consent_status>status captured_at>captured_on',
  },
};

const parseFields = (spec: string): FieldDef[] =>
  spec.split(' ').map((pair) => {
    const [name, type] = pair.split(':');
    return { name, type: type as FieldType };
  });

const isoAt = (ms: number): string => new Date(ms).toISOString();

function buildMapping(connector: Connector, index: number): ConnectorMapping {
  const template = SYSTEM_FIELDS[connector.system] ?? CATEGORY_FIELDS[connector.category];
  return {
    id: `MAP-${connector.id}`,
    connectorId: connector.id,
    naturalKeyField: template.keyField,
    keyPrefix: template.keyPrefix,
    sourceFields: parseFields(template.source),
    targetFields: parseFields(template.target),
    rows: template.rows.split(' ').map((pair, i) => {
      const [sourceField, targetField] = pair.split('>');
      return { id: `MR-${i + 1}`, sourceField, targetField };
    }),
    version: 1,
    deployedAt: isoAt(DEMO_NOW_MS - (40 + index * 9) * DAY_MS),
  };
}

function buildThreshold(connector: Connector): ConnectorThreshold {
  const minutes = SCHEDULE_MINUTES[connector.schedule] ?? 1440;
  return {
    id: `THR-${connector.id}`,
    connectorId: connector.id,
    maxConsecutiveFailures: minutes <= 15 ? 4 : minutes <= 60 ? 3 : 1,
    maxLatencySeconds: minutes <= 15 ? 60 : minutes <= 60 ? 180 : 900,
    minRowsPerRun: 3,
  };
}

/**
 * Failures run from the connector's last run back to its last success, at its
 * true spacing, so the log agrees with `lastRunAt` and `lastSuccessAt`. The oldest
 * failure wrote two rows first: the partial load a retry has to skip.
 */
function buildRuns(
  connector: Connector,
  threshold: ConnectorThreshold,
  breach: 'latency' | 'rows' | null,
  firstId: number,
): ConnectorRun[] {
  const step = (SCHEDULE_MINUTES[connector.schedule] ?? 1440) * 60_000;
  const lastSuccess = Date.parse(connector.lastSuccessAt);
  const failed: number[] = [];
  for (let t = Date.parse(connector.lastRunAt); t > lastSuccess; t -= step) failed.push(t);
  const times = [...failed];
  for (let i = 0; times.length < RUN_LOG_LENGTH; i += 1) times.push(lastSuccess - i * step);

  return times.map((time, index) => {
    const key = `${connector.id}-${index}`;
    const isFailed = index < failed.length;
    const rowsRead = breach === 'rows' && index === 0 ? 1 : 3 + Math.floor(stableFraction(`rows-${key}`) * 6);
    const usual = threshold.maxLatencySeconds * (0.3 + stableFraction(`latency-${key}`) * 0.4);
    const run: ConnectorRun = {
      id: `RUN-${pad(firstId + index, 4)}`,
      connectorId: connector.id,
      kind: 'Scheduled',
      outcome: isFailed ? 'Failed' : 'Succeeded',
      startedAt: isoAt(time),
      latencySeconds: Math.round(isFailed ? usual / 3 : breach === 'latency' && index === 0 ? threshold.maxLatencySeconds * 1.4 : usual),
      rowsRead,
      rowsWritten: isFailed ? (index === failed.length - 1 ? 2 : 0) : rowsRead,
      rowsSkipped: 0,
    };
    return isFailed ? { ...run, error: connector.lastError ?? 'The source did not respond before the timeout.' } : run;
  });
}

function buildTarget(connector: Connector, runs: ConnectorRun[], mapping: ConnectorMapping): TargetTable {
  return {
    id: `TGT-${connector.id}`,
    connectorId: connector.id,
    rows: runs.flatMap((run) =>
      naturalKeysOf(run, mapping.keyPrefix)
        .slice(0, run.rowsWritten)
        .map((naturalKey) => ({ naturalKey, loadedByRunId: run.id })),
    ),
  };
}

/** The first free source and target pair the types allow. */
function spareRow(mapping: ConnectorMapping): MappingRow | null {
  for (const source of mapping.sourceFields) {
    if (mapping.rows.some((r) => r.sourceField === source.name)) continue;
    for (const target of mapping.targetFields) {
      if (mapping.rows.some((r) => r.targetField === target.name)) continue;
      if (typesCompatible(source.type, target.type)) {
        return { id: nextMappingRowId(mapping.rows), sourceField: source.name, targetField: target.name };
      }
    }
  }
  return null;
}

function buildChanges(connectors: Connector[], mappings: ConnectorMapping[], adminId: string, managerId: string): ChangeRequest[] {
  const healthy = (ownerId: string): Connector[] =>
    connectors.filter((c) => c.ownerStakeholderId === ownerId && c.status === 'Healthy');
  const [waiting, deployed, rejected] = healthy(managerId);
  const [selfRaised] = healthy(adminId);
  const daysAgo = (days: number): string => isoAt(DEMO_NOW_MS - days * DAY_MS);
  const withSpare = (connector: Connector): { before: ChangePayload; proposed: ChangePayload } => {
    const mapping = mappings.find((m) => m.connectorId === connector.id) as ConnectorMapping;
    const spare = spareRow(mapping);
    return {
      before: { kind: 'Mapping', rows: mapping.rows },
      proposed: { kind: 'Mapping', rows: spare ? [...mapping.rows, spare] : mapping.rows },
    };
  };
  const raised = (reason: string, at: string): ChangeEvent => ({ at, actorStakeholderId: adminId, action: 'Raised', note: reason });

  const waitingReason = 'Journeys need this field to pick the right message version.';
  const selfReason = 'Sales wants fewer refreshes during the working day.';
  const deployedReason = 'Audiences only change once a day, so hourly runs added cost and no value.';
  const rejectedReason = 'Add the campaign reference to the audience sync.';
  const rejectedNote = 'Hold until the next ad platform review.';
  return [
    {
      id: 'CHG-001',
      connectorId: waiting.id,
      kind: 'Mapping',
      status: 'Pending approval',
      reason: waitingReason,
      raisedBy: adminId,
      raisedAt: daysAgo(2),
      ...withSpare(waiting),
      history: [raised(waitingReason, daysAgo(2))],
    },
    {
      id: 'CHG-002',
      connectorId: selfRaised.id,
      kind: 'Schedule',
      status: 'Pending approval',
      reason: selfReason,
      raisedBy: adminId,
      raisedAt: daysAgo(1),
      before: { kind: 'Schedule', schedule: selfRaised.schedule },
      proposed: { kind: 'Schedule', schedule: 'Every 6 hours' },
      history: [raised(selfReason, daysAgo(1))],
    },
    {
      id: 'CHG-003',
      connectorId: deployed.id,
      kind: 'Schedule',
      status: 'Deployed',
      reason: deployedReason,
      raisedBy: adminId,
      raisedAt: daysAgo(21),
      before: { kind: 'Schedule', schedule: 'Hourly' },
      proposed: { kind: 'Schedule', schedule: deployed.schedule },
      decidedBy: managerId,
      decidedAt: daysAgo(20),
      history: [
        raised(deployedReason, daysAgo(21)),
        { at: daysAgo(20), actorStakeholderId: managerId, action: 'Approved' },
        { at: daysAgo(20), actorStakeholderId: managerId, action: 'Deployed', note: 'Simulated deployment.' },
      ],
    },
    {
      id: 'CHG-004',
      connectorId: rejected.id,
      kind: 'Mapping',
      status: 'Rejected',
      reason: rejectedReason,
      raisedBy: adminId,
      raisedAt: daysAgo(12),
      ...withSpare(rejected),
      decidedBy: managerId,
      decidedAt: daysAgo(11),
      history: [
        raised(rejectedReason, daysAgo(12)),
        { at: daysAgo(11), actorStakeholderId: managerId, action: 'Rejected', note: rejectedNote },
      ],
    },
  ];
}

/** One replay already on record, so the log opens with a duplicate check to read. */
function seededReplay(connector: Connector, runs: ConnectorRun[], firstId: number, actorId: string): ConnectorRun {
  const [newest, previous] = runsOf(connector.id, runs);
  const rows = newest.rowsRead + previous.rowsRead;
  return {
    id: `RUN-${pad(firstId, 4)}`,
    connectorId: connector.id,
    kind: 'Replay',
    outcome: 'Succeeded',
    startedAt: isoAt(Date.parse(newest.startedAt) + 2 * HOUR_MS),
    latencySeconds: recoveryLatency(connector.id),
    rowsRead: rows,
    rowsWritten: 0,
    rowsSkipped: rows,
    windowFrom: previous.startedAt.slice(0, 10),
    windowTo: newest.startedAt.slice(0, 10),
    actorStakeholderId: actorId,
  };
}

const cache = new Map<DemoPackId, IntegrationsSeed>();

export function getIntegrationsSeed(pack: DemoPackId = activeDemoPackId()): IntegrationsSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const { connectors } = getCustomerDataSeed(pack);

  const mappings = connectors.map(buildMapping);
  const thresholds = connectors.map(buildThreshold);
  const slowest = connectors.find((c) => c.category === 'Warehouse' && c.status === 'Healthy');
  const thinnest = connectors.find((c) => c.category === 'Ad platform' && c.status === 'Healthy');

  const runs: ConnectorRun[] = [];
  const targets: TargetTable[] = [];
  connectors.forEach((connector, index) => {
    const breach = connector === slowest ? 'latency' : connector === thinnest ? 'rows' : null;
    const own = buildRuns(connector, thresholds[index], breach, runs.length + 1);
    runs.push(...own);
    targets.push(buildTarget(connector, own, mappings[index]));
  });
  const adminId = stakeholderForRole(INTEGRATION_ENGINEER_ROLE, db.stakeholders);
  const finance = connectors.find((c) => c.category === 'Finance' && c.status === 'Healthy');
  if (finance) runs.push(seededReplay(finance, runs, runs.length + 1, adminId));

  const built: IntegrationsSeed = {
    mappings,
    thresholds,
    runs,
    targets,
    changes: buildChanges(
      connectors,
      mappings,
      adminId,
      stakeholderForRole('Campaign Manager', db.stakeholders),
    ),
  };
  cache.set(pack, built);
  return built;
}
